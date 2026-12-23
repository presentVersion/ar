import * as THREE from 'three';
import { easings } from './easing.js';

/**
 * Scrapbook & Y2K Floating Decor System
 * - Shares ONE WebP texture atlas (assets/decor/atlas.webp)
 * - Enforces per-tier caps: 18/12/6 decor items, 40/24/12 quads, 120/60/24 glitter
 * - Sine-based floating (0.1-0.4 Hz, 2-6 deg wobble, 0.02 parallax)
 * - easeOutBack appear on cue + synchronized bounce on finale
 */
export class DecorSystem {
  constructor(parentGroup, decorConfig, budgetMgr) {
    this.parentGroup = parentGroup;
    this.config = decorConfig || { atlas: 'assets/decor/atlas.webp', grid: 4, items: [] };
    this.budgetMgr = budgetMgr;

    this.group = new THREE.Group();
    this.parentGroup.add(this.group);

    this._atlasTex = null;
    this._items = [];
    this._glitterMesh = null;
    this._glitterData = [];
    this._bounceAge = -1;
    this._lastT = 0;

    this._dummy = new THREE.Object3D();
    this._parallax = new THREE.Vector2(0, 0);
  }

  async load(cues = {}) {
    const loader = new THREE.TextureLoader();
    try {
      this._atlasTex = await new Promise((resolve, reject) => {
        loader.load(
          this.config.atlas,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            resolve(tex);
          },
          undefined,
          reject
        );
      });
      this.budgetMgr.trackResource(this._atlasTex);
    } catch (err) {
      console.warn('Decor atlas failed to load:', err);
      return;
    }

    const grid = this.config.grid || 4;
    const step = 1 / grid;

    // Sort by priority ascending so higher-priority items survive low-tier caps
    const sorted = [...(this.config.items || [])].sort(
      (a, b) => (a.priority || 1) - (b.priority || 1)
    );

    const baseGeo = new THREE.PlaneGeometry(1, 1);
    this.budgetMgr.trackResource(baseGeo);

    for (const cfg of sorted) {
      const mat = new THREE.MeshBasicMaterial({
        map: this._createCellTexture(cfg.cell, grid, step),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.budgetMgr.trackResource(mat);

      const mesh = new THREE.Mesh(baseGeo, mat);
      const [w, h] = cfg.size || [0.25, 0.25];
      mesh.scale.set(w, h, 1);
      mesh.position.set(...(cfg.pos || [0, 0, 0]));
      mesh.visible = false;
      this.group.add(mesh);

      let altTex = null;
      if (cfg.cellAlt != null) {
        altTex = this._createCellTexture(cfg.cellAlt, grid, step);
        this.budgetMgr.trackResource(altTex);
      }

      this._items.push({
        cfg,
        mesh,
        mat,
        mainTex: mat.map,
        altTex,
        baseW: w,
        baseH: h,
        basePos: new THREE.Vector3(...(cfg.pos || [0, 0, 0])),
        appearTime: cues[cfg.cue] ?? 1.0,
        priority: cfg.priority || 1,
      });
    }

    this._initGlitter();
    this.applyCaps();
  }

  _createCellTexture(cellIdx, grid, step) {
    const tex = this._atlasTex.clone();
    tex.needsUpdate = true;
    const col = cellIdx % grid;
    const row = Math.floor(cellIdx / grid);
    tex.repeat.set(step, step);
    tex.offset.set(col * step, 1 - (row + 1) * step);
    return tex;
  }

  _initGlitter() {
    const maxCap = 120;
    const geo = new THREE.PlaneGeometry(0.028, 0.028);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.budgetMgr.trackResource(geo);
    this.budgetMgr.trackResource(mat);

    this._glitterMesh = new THREE.InstancedMesh(geo, mat, maxCap);
    this._glitterMesh.visible = false;
    this.group.add(this._glitterMesh);

    const palette = [new THREE.Color(0xff3ea5), new THREE.Color(0xb8ff3b), new THREE.Color(0x38e8ff)];
    for (let i = 0; i < maxCap; i++) {
      this._glitterData.push({
        x: (Math.random() - 0.5) * 1.9,
        y: (Math.random() - 0.5) * 1.5,
        z: (Math.random() - 0.5) * 0.5,
        hz: 0.15 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2,
      });
      this._glitterMesh.setColorAt(i, palette[i % palette.length]);
    }
    if (this._glitterMesh.instanceColor) this._glitterMesh.instanceColor.needsUpdate = true;
  }

  setParallax(px, py) {
    this._parallax.set(px * 0.02, py * 0.02);
  }

  triggerFinaleBounce() {
    this._bounceAge = 0;
  }

  reset() {
    this._bounceAge = -1;
    for (const item of this._items) {
      item.mesh.visible = false;
    }
    if (this._glitterMesh) this._glitterMesh.visible = false;
  }

  applyCaps() {
    const caps = this.budgetMgr.getCaps();
    let visibleCount = 0;
    for (let i = 0; i < this._items.length; i++) {
      const allowed = i < caps.decorItems;
      this._items[i].allowed = allowed;
      if (!allowed) this._items[i].mesh.visible = false;
      else visibleCount++;
    }
    if (this._glitterMesh) {
      this._glitterMesh.count = caps.glitter;
    }
    this.budgetMgr.setCounts({
      decorItems: visibleCount,
      glitter: caps.glitter,
      quads: visibleCount + 2,
    });
  }

  update(t, isIdle, dt) {
    if (isIdle || this._items.length === 0) return;
    this._lastT = t;

    let bounceScale = 1;
    if (this._bounceAge >= 0) {
      this._bounceAge += dt;
      if (this._bounceAge < 0.45) {
        bounceScale = 1 + Math.sin((this._bounceAge / 0.45) * Math.PI) * 0.18;
      } else {
        this._bounceAge = -1;
      }
    }

    let activeQuads = 0;
    for (const item of this._items) {
      if (!item.allowed || t < item.appearTime) {
        item.mesh.visible = false;
        continue;
      }

      const age = t - item.appearTime;
      const enterP = Math.min(1, age / 0.5);
      const easeScale = enterP < 1 ? 0.6 + 0.4 * easings.easeOutBack(enterP, 1.45) : 1;

      const { amp = 0.03, hz = 0.2, phase = 0, rotDeg = 4 } = item.cfg;
      const bob = Math.sin(t * Math.PI * 2 * hz + phase) * amp;
      const wob = Math.sin(t * Math.PI * 2 * (hz * 0.8) + phase) * THREE.MathUtils.degToRad(rotDeg);

      item.mesh.visible = true;
      item.mesh.position.set(
        item.basePos.x + this._parallax.x,
        item.basePos.y + bob + this._parallax.y,
        item.basePos.z
      );
      item.mesh.rotation.z = wob;
      const s = easeScale * bounceScale;
      item.mesh.scale.set(item.baseW * s, item.baseH * s, 1);

      // 2-frame butterfly flap
      if (item.altTex) {
        const frame = Math.floor(t * 5) % 2;
        item.mat.map = frame === 0 ? item.mainTex : item.altTex;
      }

      activeQuads++;
    }

    // Glitter InstancedMesh
    if (this._glitterMesh) {
      const showGlitter = t >= 2.2 && this._glitterMesh.count > 0;
      this._glitterMesh.visible = showGlitter;
      if (showGlitter) {
        for (let i = 0; i < this._glitterMesh.count; i++) {
          const g = this._glitterData[i];
          const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * g.hz + g.phase);
          this._dummy.position.set(g.x, g.y + Math.sin(t + g.phase) * 0.04, g.z);
          this._dummy.rotation.z = t * 0.6 + g.phase;
          this._dummy.scale.setScalar(0.4 + pulse * 0.9);
          this._dummy.updateMatrix();
          this._glitterMesh.setMatrixAt(i, this._dummy.matrix);
        }
        this._glitterMesh.instanceMatrix.needsUpdate = true;
      }
    }

    this.budgetMgr.setCounts({ quads: activeQuads + 2 });
  }
}

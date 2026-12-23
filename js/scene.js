import * as THREE from 'three';

/**
 * Scene Manager
 * - Single WebGLRenderer + Scene + PerspectiveCamera
 * - Demand-driven single requestAnimationFrame loop (pauses when document.hidden)
 * - Contact shadow (baked radial texture) + soft floor glow ring
 * - WebGL context loss / restore handling + debounced resize
 */
export class SceneManager {
  constructor(canvas, perfMgr) {
    this.canvas = canvas;
    this.perfMgr = perfMgr;
    this.onFrame = null;

    this._dirty = true;
    this._activeAnimations = 0;
    this._rafId = null;
    this._lastTime = performance.now();
    this._resizeTimer = null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      52,
      (window.innerWidth || 1) / (window.innerHeight || 1),
      0.05,
      30
    );
    this.camera.position.set(0, 0.25, 0);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    // Lighting
    const hemi = new THREE.HemisphereLight(0xfff5ff, 0x1a102b, 1.35);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(1.5, 3.0, 2.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38e8ff, 0.95);
    rim.position.set(-2.0, 1.4, -1.5);
    this.scene.add(rim);

    // Stage hierarchy (models stay put at stageRoot; camera orbits around target)
    this.stageBasePos = new THREE.Vector3(0, -0.08, -2.1);
    this.stageRoot = new THREE.Group();
    this.stageRoot.position.copy(this.stageBasePos);
    this.scene.add(this.stageRoot);

    this.parallaxGroup = new THREE.Group();
    this.stageRoot.add(this.parallaxGroup);

    this.contentGroup = new THREE.Group();
    this.parallaxGroup.add(this.contentGroup);

    // Model-viewer style camera orbit state (used in non-WebXR mode)
    this.orbit = {
      azimuth: 0,
      polar: Math.PI / 2 - 0.12,
      radius: 2.15,
      targetAzimuth: 0,
      targetPolar: Math.PI / 2 - 0.12,
      targetRadius: 2.15,
    };
    this._orbitEnabled = true;

    // Baked contact shadow + floor glow ring
    this.contactShadow = this._createContactShadow();
    this.contactShadow.position.set(0, -0.68, 0);
    this.parallaxGroup.add(this.contactShadow);

    this.floorGlow = this._createFloorGlow();
    this.floorGlow.position.set(0, -0.675, 0);
    this.parallaxGroup.add(this.floorGlow);

    this._bindEvents();
  }

  _createContactShadow() {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
    grad.addColorSpace = undefined;
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1.5, 1.5);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    return new THREE.Mesh(geo, mat);
  }

  _createFloorGlow() {
    const geo = new THREE.RingGeometry(0.48, 0.54, 48);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    return new THREE.Mesh(geo, mat);
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => this.handleResize(), 120);
    });

    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.handleResize(), 180);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.stopLoop();
      } else {
        this._lastTime = performance.now();
        this.markDirty();
        this.startLoop();
      }
    });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.stopLoop();
    });

    this.canvas.addEventListener('webglcontextrestored', () => {
      this.markDirty();
      this.startLoop();
    });
  }

  handleResize() {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.markDirty();
  }

  setAnimating(isAnimating) {
    this._activeAnimations = isAnimating ? 1 : 0;
    if (isAnimating) this.markDirty();
  }

  markDirty() {
    this._dirty = true;
  }

  applyQualitySettings() {
    const showShadow = this.perfMgr.allowContactShadow();
    this.contactShadow.visible = showShadow;
    this.floorGlow.visible = showShadow;
  }

  startLoop() {
    if (this._rafId !== null) return;
    const tick = (now, xrFrame) => {
      if (document.hidden) {
        this._rafId = null;
        return;
      }

      const dtMs = Math.min(now - this._lastTime, 100);
      const dt = dtMs / 1000;
      this._lastTime = now;

      let keepRunning = this._activeAnimations > 0;
      if (this.onFrame) {
        const frameNeedsRender = this.onFrame(dt, dtMs, xrFrame);
        if (frameNeedsRender) keepRunning = true;
      }

      if (this._dirty || keepRunning) {
        this._updateOrbit(dt);
        this.applyQualitySettings();
        this.renderer.render(this.scene, this.camera);
        this.perfMgr.recordFrame(dtMs);
        this._dirty = false;
      }

      if (!this.renderer.xr.isPresenting) {
        this._rafId = requestAnimationFrame((t) => tick(t, null));
      }
    };

    if (this.renderer.xr.isPresenting) {
      this.renderer.setAnimationLoop((t, frame) => tick(t, frame));
    } else {
      this._rafId = requestAnimationFrame((t) => tick(t, null));
    }
  }

  stopLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _updateOrbit(dt) {
    if (!this._orbitEnabled || this.renderer.xr.isPresenting) return;
    const lerp = 1 - Math.exp(-Math.max(dt, 0.001) * 10);
    this.orbit.azimuth = THREE.MathUtils.lerp(this.orbit.azimuth, this.orbit.targetAzimuth, lerp);
    this.orbit.polar = THREE.MathUtils.lerp(this.orbit.polar, this.orbit.targetPolar, lerp);
    this.orbit.radius = THREE.MathUtils.lerp(this.orbit.radius, this.orbit.targetRadius, lerp);

    const t = this.stageRoot.position;
    const sinP = Math.sin(this.orbit.polar);
    this.camera.position.set(
      t.x + this.orbit.radius * sinP * Math.sin(this.orbit.azimuth),
      t.y + this.orbit.radius * Math.cos(this.orbit.polar),
      t.z + this.orbit.radius * sinP * Math.cos(this.orbit.azimuth)
    );
    this.camera.lookAt(t.x, t.y + 0.04, t.z);
  }

  resetTransform() {
    this.stageRoot.position.copy(this.stageBasePos);
    this.contentGroup.position.set(0, 0, 0);
    this.contentGroup.rotation.set(0, 0, 0);
    this.contentGroup.scale.setScalar(1);
    this.orbit.targetAzimuth = 0;
    this.orbit.targetPolar = Math.PI / 2 - 0.12;
    this.orbit.targetRadius = 2.15;
    this.markDirty();
  }
}

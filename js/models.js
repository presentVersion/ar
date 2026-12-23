import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { easings } from './easing.js';

/**
 * 3D Models Manager
 * - Uses GLTFLoader + DRACOLoader + KTX2Loader
 * - Rises from y - 0.4 with easeOutCubic (0.9s), staggered by 0.25s, 360-deg Y spin
 * - Idle: AnimationMixer clip or gentle 0.15 Hz bob
 */
export class ModelsManager {
  constructor(parentGroup, renderer, modelConfigs = []) {
    this.parentGroup = parentGroup;
    this.configs = (modelConfigs || []).slice(0, 4);
    this.items = [];

    this._loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    this._loader.setDRACOLoader(draco);

    const ktx2 = new KTX2Loader();
    ktx2.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/basis/');
    ktx2.detectSupport(renderer);
    this._loader.setKTX2Loader(ktx2);

    this._elapsed = 0;
    this._revealed = false;
    this._revealTime = 0;
  }

  async loadAll(onProgress) {
    const total = Math.max(1, this.configs.length);
    let done = 0;

    await Promise.all(
      this.configs.map(async (cfg, idx) => {
        try {
          const gltf = await this._loader.loadAsync(cfg.file);
          const root = gltf.scene;
          const baseScale = cfg.scale ?? 1;
          const targetPos = new THREE.Vector3(...(cfg.position || [0, 0, 0]));
          const targetRot = new THREE.Euler(...(cfg.rotation || [0, 0, 0]));

          root.position.copy(targetPos);
          root.rotation.copy(targetRot);
          root.scale.setScalar(0.001);
          root.visible = false;
          this.parentGroup.add(root);

          let mixer = null;
          if (cfg.animation !== 'none' && gltf.animations && gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(root);
            const clip =
              gltf.animations.find((c) => c.name === cfg.animation) || gltf.animations[0];
            mixer.clipAction(clip).play();
          }

          this.items.push({
            cfg,
            root,
            mixer,
            baseScale,
            targetPos,
            targetRot,
            delaySec: idx * 0.25,
          });
        } catch (err) {
          console.warn(`Failed to load model ${cfg.file}:`, err);
        } finally {
          done++;
          if (onProgress) onProgress(done / total);
        }
      })
    );
  }

  startReveal() {
    this._revealed = true;
    this._revealTime = 0;
    for (const item of this.items) {
      item.root.visible = false;
      item.root.scale.setScalar(0.001);
    }
  }

  completeReveal() {
    this._revealed = true;
    this._revealTime = 10;
    for (const item of this.items) {
      item.root.visible = true;
      item.root.scale.setScalar(item.baseScale);
      item.root.position.copy(item.targetPos);
      item.root.rotation.copy(item.targetRot);
    }
  }

  hideAll() {
    this._revealed = false;
    for (const item of this.items) {
      item.root.visible = false;
    }
  }

  update(dt, reducedMotion = false) {
    if (!this._revealed || this.items.length === 0) return false;
    this._elapsed += dt;
    this._revealTime += dt;

    for (const item of this.items) {
      const localT = this._revealTime - item.delaySec;
      if (localT <= 0) continue;

      item.root.visible = true;
      const enterP = Math.min(1, localT / 0.9);
      const eased = easings.easeOutCubic(enterP);

      item.root.scale.setScalar(item.baseScale * Math.max(0.001, eased));

      if (enterP < 1) {
        item.root.position.y = item.targetPos.y - 0.4 * (1 - eased);
        item.root.rotation.y = item.targetRot.y + Math.PI * 2 * eased;
      } else {
        item.root.position.y = item.targetPos.y;
        item.root.rotation.y = item.targetRot.y;
      }

      if (!reducedMotion) {
        if (item.mixer) {
          item.mixer.update(dt);
        } else {
          // Gentle 0.15 Hz bob fallback
          item.root.position.y =
            item.targetPos.y + Math.sin(this._elapsed * Math.PI * 2 * 0.15 + item.delaySec) * 0.025;
        }
      }
    }
    return true;
  }
}

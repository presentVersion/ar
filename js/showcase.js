import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  createHolographicMaterial,
  createLiquidMetalMaterial,
  createRippleFloorMaterial,
} from './shaders.js';

/**
 * Interactive 3D Exhibition Showcase (Three.js + OrbitControls + Raycaster + GLSL Shaders)
 * Separate from <model-viewer> so mesh-level raycasting, shaders, and multi-model animation
 * run cleanly in a scene we fully control.
 */
export class ShowcaseUniverse {
  constructor(canvas, eventConfig, soundFX, callbacks = {}) {
    this.canvas = canvas;
    this.config = eventConfig;
    this.soundFX = soundFX;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 50);
    this.camera.position.set(0, 1.45, 5.2);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(0, 0.85, 0);
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 10.0;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    // Lights (switchable presets)
    this.hemi = new THREE.HemisphereLight(0xeef2ff, 0x160d2e, 1.35);
    this.key = new THREE.DirectionalLight(0xffffff, 2.2);
    this.key.position.set(2.5, 4.5, 3.2);
    this.rimA = new THREE.DirectionalLight(0x60cfff, 1.6);
    this.rimA.position.set(-3.0, 2.2, -1.8);
    this.rimB = new THREE.DirectionalLight(0xe879f9, 1.2);
    this.rimB.position.set(2.8, 1.6, -2.5);
    this.scene.add(this.hemi, this.key, this.rimA, this.rimB);

    // Custom GLSL Ripple Floor
    this.rippleMat = createRippleFloorMaterial();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 6.5, 48, 48), this.rippleMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.005;
    this.scene.add(floor);

    // Shared custom shader materials
    this.holoMat = createHolographicMaterial();
    this.liquidMat = createLiquidMetalMaterial();
    this.chromeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5ff,
      metalness: 0.96,
      roughness: 0.1,
    });

    // Particle burst (InstancedMesh)
    this.burstCount = 120;
    const pGeo = new THREE.OctahedronGeometry(0.024, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0x60cfff });
    this.burstMesh = new THREE.InstancedMesh(pGeo, pMat, this.burstCount);
    this.burstMesh.visible = false;
    this.scene.add(this.burstMesh);
    this._burstPos = new Float32Array(this.burstCount * 3);
    this._burstVel = new Float32Array(this.burstCount * 3);
    this._burstAge = 99;
    this._dummy = new THREE.Object3D();

    // Models & AnimationMixers
    this.loader = new GLTFLoader();
    this.models = {};
    this.mixers = [];
    this.actions = {};
    this.originalMats = new WeakMap();
    this.clickableMeshes = [];
    this.loaded = false;
    this.playing = true;
    this.speed = 1.0;

    // Raycaster
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this._running = false;
    this._lastT = performance.now();
    this._elapsed = 0;

    this._bindEvents();
  }

  _bindEvents() {
    let downPos = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!downPos) return;
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (dist < 6) this._handleRayClick(e);
    });
    window.addEventListener('resize', () => {
      if (this._running) this.resize();
    });
  }

  async loadAll() {
    if (this.loaded) return;
    const entries = [
      { key: 'stage', file: 'assets/models/event-stage.glb', pos: [0, 0, -0.2], scale: 0.92, rot: [0, 0, 0] },
      { key: 'logo', file: 'assets/models/unveil-logo.glb', pos: [0, 1.62, -0.18], scale: 0.68, rot: [0, 0, 0] },
      { key: 'mascot', file: 'assets/models/mascot.glb', pos: [-0.78, 0, 0.62], scale: 0.88, rot: [0, 0.48, 0] },
      { key: 'core', file: 'assets/models/energy-core.glb', pos: [0.78, 0.08, 0.56], scale: 0.82, rot: [0, -0.4, 0] },
      { key: 'decor', file: 'assets/models/decorative-objects.glb', pos: [0, 0.95, 0.12], scale: 0.95, rot: [0, 0, 0] },
    ];

    await Promise.all(
      entries.map(async (entry) => {
        try {
          const gltf = await this.loader.loadAsync(entry.file);
          const root = gltf.scene;
          root.position.set(...entry.pos);
          root.rotation.set(...entry.rot);
          root.scale.setScalar(entry.scale);
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.userData.modelKey = entry.key;
              this.originalMats.set(obj, obj.material);
              this.clickableMeshes.push(obj);
            }
          });
          this.scene.add(root);
          this.models[entry.key] = root;

          if (gltf.animations && gltf.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(root);
            this.mixers.push(mixer);
            gltf.animations.forEach((clip) => {
              const action = mixer.clipAction(clip);
              this.actions[`${entry.key}:${clip.name}`] = action;
            });
            // Play idle clip by default
            const firstClip = gltf.animations[0];
            this.actions[`${entry.key}:${firstClip.name}`].play();
          }
        } catch (err) {
          console.warn(`Showcase failed to load ${entry.file}:`, err);
        }
      })
    );

    this.loaded = true;
    this.triggerRipple();
  }

  _handleRayClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
    if (hits.length === 0) return;
    const hit = hits[0];
    const name = hit.object.name || hit.object.parent?.name || '';
    const modelKey = hit.object.userData.modelKey;

    if (name === 'head') {
      this.playClip('mascot:Celebrate', true);
      this.triggerBurst(hit.point);
      this.soundFX?.playWave();
      this.callbacks.onInspect?.('Mascot Head tapped → Celebrate animation!');
    } else if (name === 'chest_core' || modelKey === 'core') {
      this.triggerRipple();
      this.soundFX?.playSelect();
      this.callbacks.onInspect?.('Energy Core activated → GLSL spatial ripple!');
    } else if (name === 'hand_left' || name === 'hand_right') {
      this.playClip('mascot:Wave', true);
      this.soundFX?.playWave();
      this.callbacks.onInspect?.('Mascot Hand tapped → Wave animation!');
    } else if (name === 'foot_left' || name === 'foot_right') {
      this.triggerBurst(hit.point);
      this.soundFX?.playBurst();
      this.callbacks.onInspect?.('Mascot Foot tapped → Particle burst!');
    } else if (name === 'stage_button' || modelKey === 'stage') {
      this.playStageReveal();
      this.callbacks.onInspect?.('Stage Reveal triggered!');
    } else {
      this.triggerRipple();
      this.soundFX?.playSelect();
      this.callbacks.onInspect?.(`Selected ${modelKey} (${name || 'mesh'})`);
    }
  }

  playClip(fullName, once = false) {
    const action = this.actions[fullName];
    if (!action) return;
    const [prefix] = fullName.split(':');
    Object.entries(this.actions).forEach(([k, act]) => {
      if (k.startsWith(prefix + ':') && k !== fullName) act.fadeOut(0.2);
    });
    action.reset();
    if (once) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    action.fadeIn(0.2).play();
  }

  playStageReveal() {
    this.playClip('stage:StageReveal', true);
    this.triggerRipple();
    this.triggerBurst(new THREE.Vector3(0, 0.75, 0.1));
    this.soundFX?.playReveal();
  }

  triggerRipple() {
    this.rippleMat.uniforms.uRippleTime.value = 0;
  }

  triggerBurst(origin = new THREE.Vector3(0, 0.6, 0)) {
    this._burstAge = 0;
    this.burstMesh.visible = true;
    for (let i = 0; i < this.burstCount; i++) {
      const i3 = i * 3;
      this._burstPos[i3] = origin.x;
      this._burstPos[i3 + 1] = origin.y;
      this._burstPos[i3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2;
      const sp = 0.6 + Math.random() * 1.4;
      this._burstVel[i3] = Math.cos(a) * sp;
      this._burstVel[i3 + 1] = 0.8 + Math.random() * 1.6;
      this._burstVel[i3 + 2] = Math.sin(a) * sp;
    }
  }

  setMaterialMode(mode) {
    Object.values(this.models).forEach((root) => {
      root.traverse((obj) => {
        if (!obj.isMesh) return;
        if (mode === 'original') {
          const orig = this.originalMats.get(obj);
          if (orig) obj.material = orig;
        } else if (mode === 'chrome') {
          obj.material = this.chromeMat;
        } else if (mode === 'holographic') {
          obj.material = this.holoMat;
        } else if (mode === 'liquid') {
          obj.material = this.liquidMat;
        }
      });
    });
    this.soundFX?.playSelect();
  }

  setLightingPreset(preset) {
    if (preset === 'violet') {
      this.hemi.color.setHex(0xeef2ff);
      this.rimA.color.setHex(0x60cfff);
      this.rimB.color.setHex(0xe879f9);
    } else if (preset === 'chrome') {
      this.hemi.color.setHex(0xffffff);
      this.rimA.color.setHex(0xdbeafe);
      this.rimB.color.setHex(0xc4b5fd);
    } else if (preset === 'neon') {
      this.hemi.color.setHex(0xf5d0fe);
      this.rimA.color.setHex(0x38bdf8);
      this.rimB.color.setHex(0xf472b6);
    }
    this.soundFX?.playSelect();
  }

  setPlaying(p) {
    this.playing = Boolean(p);
  }

  setSpeed(s) {
    this.speed = Number(s) || 1.0;
  }

  toggleObject(key) {
    const obj = this.models[key];
    if (!obj) return;
    obj.visible = !obj.visible;
    this.soundFX?.playSelect();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth || 1;
    const h = this.canvas.clientHeight || window.innerHeight || 1;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (!this._framedOnce) {
      this._framedOnce = true;
      // Pull camera back cleanly on portrait phones so all 5 models stay fully in frame
      this.camera.position.set(0, aspect < 0.75 ? 1.55 : 1.35, aspect < 0.75 ? 5.6 : 3.9);
      this.controls.target.set(0, 0.82, 0);
      this.controls.update();
    }
  }

  start() {
    if (this._running) return;
    this._running = true;
    this.resize();
    this._lastT = performance.now();

    this.renderer.setAnimationLoop((now) => {
      if (!this._running || document.hidden) return;
      const dt = Math.min((now - this._lastT) / 1000, 0.08);
      this._lastT = now;
      this._elapsed += dt;

      this.controls.update();
      this.rippleMat.uniforms.uTime.value = this._elapsed;
      this.rippleMat.uniforms.uRippleTime.value += dt;
      this.holoMat.uniforms.uTime.value = this._elapsed;
      this.liquidMat.uniforms.uTime.value = this._elapsed;

      if (this.playing) {
        this.mixers.forEach((m) => m.update(dt * this.speed));
      }

      if (this._burstAge < 1.5) {
        this._burstAge += dt;
        const p = this._burstAge / 1.5;
        const scale = Math.max(0.001, 1 - p);
        for (let i = 0; i < this.burstCount; i++) {
          const i3 = i * 3;
          this._burstVel[i3 + 1] -= 2.6 * dt;
          this._burstPos[i3] += this._burstVel[i3] * dt;
          this._burstPos[i3 + 1] += this._burstVel[i3 + 1] * dt;
          this._burstPos[i3 + 2] += this._burstVel[i3 + 2] * dt;
          this._dummy.position.set(this._burstPos[i3], this._burstPos[i3 + 1], this._burstPos[i3 + 2]);
          this._dummy.scale.setScalar(scale);
          this._dummy.updateMatrix();
          this.burstMesh.setMatrixAt(i, this._dummy.matrix);
        }
        this.burstMesh.instanceMatrix.needsUpdate = true;
      } else {
        this.burstMesh.visible = false;
      }

      this.renderer.render(this.scene, this.camera);
    });
  }

  stop() {
    this._running = false;
    this.renderer.setAnimationLoop(null);
  }
}

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHolographicMaterial, createRippleFloorMaterial } from './shaders.js';

/**
 * Pure Three.js Interactive 3D + Real WebXR AR Engine (no <model-viewer> lock-in).
 * - In normal 3D mode: OrbitControls + Raycaster mesh interaction + GLSL shaders + particles.
 * - In WebXR immersive-ar (Android Chrome over HTTPS + ARCore):
 *     * Real floor hit-test reticle
 *     * Tap (select) to drop & XRAnchor-lock unveil-master.glb on the real floor
 *     * Raycaster interaction + GLSL Holo shader + Ripple + Reveal + Particle burst LIVE inside AR!
 * - Does NOT fake AR when WebXR is unavailable.
 */
export class ThreeAREngine {
  constructor(canvas, soundFX, callbacks = {}) {
    this.canvas = canvas;
    this.soundFX = soundFX;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, 1, 0.05, 40);
    this.camera.position.set(0, 1.35, 4.4);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(0, 0.85, 0);
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 9.0;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    // Lighting
    this.scene.add(new THREE.HemisphereLight(0xf1f5ff, 0x1a1033, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2.5, 4.5, 3.0);
    this.scene.add(key);
    const rimA = new THREE.DirectionalLight(0x60cfff, 1.4);
    rimA.position.set(-2.5, 2.0, -2.0);
    this.scene.add(rimA);
    const rimB = new THREE.DirectionalLight(0xe879f9, 1.2);
    rimB.position.set(2.5, 1.5, -2.5);
    this.scene.add(rimB);

    // Stage container (anchored at floor y = 0)
    this.stageRoot = new THREE.Group();
    this.scene.add(this.stageRoot);

    // Custom GLSL Ripple Floor attached to stageRoot
    this.rippleMat = createRippleFloorMaterial();
    const rippleFloor = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6, 40, 40), this.rippleMat);
    rippleFloor.rotation.x = -Math.PI / 2;
    rippleFloor.position.y = 0.002;
    this.stageRoot.add(rippleFloor);

    // Shared custom materials
    this.holoMat = createHolographicMaterial();
    this.chromeMat = new THREE.MeshStandardMaterial({ color: 0xf4f7ff, metalness: 0.98, roughness: 0.06 });
    this.originalMats = new WeakMap();
    this.clickableMeshes = [];

    // Particle burst (InstancedMesh)
    this.burstCount = 120;
    this.burstMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.022, 0),
      new THREE.MeshBasicMaterial({ color: 0x60cfff }),
      this.burstCount
    );
    this.burstMesh.visible = false;
    this.stageRoot.add(this.burstMesh);
    this._bPos = new Float32Array(this.burstCount * 3);
    this._bVel = new Float32Array(this.burstCount * 3);
    this._bAge = 99;
    this._dummy = new THREE.Object3D();

    // Real WebXR Floor Reticle
    this.reticle = this._createReticle();
    this.reticle.visible = false;
    this.scene.add(this.reticle);

    // XR state
    this.xrSession = null;
    this.xrRefSpace = null;
    this.xrHitTestSource = null;
    this.xrAnchor = null;
    this._lastHit = null;
    this.hasPlaced = false;
    this.inAR = false;
    this.scale = 1.0;

    // Model + Animations
    this.loader = new GLTFLoader();
    this.modelRoot = null;
    this.mixer = null;
    this.actions = {};
    this.playing = true;
    this.isHolo = false;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._lastT = performance.now();
    this._elapsed = 0;

    this._bindEvents();
  }

  _createReticle() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.18, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x60cfff, side: THREE.DoubleSide })
    );
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.03, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xe879f9, side: THREE.DoubleSide })
    );
    g.add(ring, dot);
    g.matrixAutoUpdate = false;
    return g;
  }

  _bindEvents() {
    let down = null;
    this.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved < 8) this._onCanvasTap(e);
    });
    window.addEventListener('resize', () => this.resize());
  }

  async loadModel(url = 'assets/models/unveil-master.glb') {
    const gltf = await this.loader.loadAsync(url);
    this.modelRoot = gltf.scene;
    this.modelRoot.traverse((obj) => {
      if (obj.isMesh) {
        this.originalMats.set(obj, obj.material);
        this.clickableMeshes.push(obj);
      }
    });
    this.stageRoot.add(this.modelRoot);

    if (gltf.animations?.length) {
      this.mixer = new THREE.AnimationMixer(this.modelRoot);
      gltf.animations.forEach((clip) => {
        this.actions[clip.name] = this.mixer.clipAction(clip);
      });
      if (this.actions.MasterFloat) this.actions.MasterFloat.play();
      else this.mixer.clipAction(gltf.animations[0]).play();
    }
    this.triggerRipple();
    this.callbacks.onLoaded?.();
  }

  async checkARSupport() {
    if (!window.isSecureContext || !navigator.xr?.isSessionSupported) return false;
    try {
      return await navigator.xr.isSessionSupported('immersive-ar');
    } catch {
      return false;
    }
  }

  async startAR() {
    if (!navigator.xr) return { ok: false, reason: 'WebXR unavailable on this browser.' };
    try {
      const overlayRoot = document.getElementById('app');
      let session;
      try {
        session = await navigator.xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['dom-overlay', 'anchors'],
          domOverlay: { root: overlayRoot },
        });
      } catch {
        session = await navigator.xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['anchors'],
        });
      }

      this.xrSession = session;
      this.inAR = true;
      this.hasPlaced = false;
      this.xrAnchor = null;
      this.controls.enabled = false;
      this.stageRoot.visible = false;
      this.renderer.setClearColor(0x000000, 0);

      await this.renderer.xr.setSession(session);
      this.xrRefSpace =
        this.renderer.xr.getReferenceSpace() ||
        (await session.requestReferenceSpace('local-floor').catch(() => session.requestReferenceSpace('local')));

      const viewerSpace = await session.requestReferenceSpace('viewer');
      this.xrHitTestSource = await session.requestHitTestSource({ space: viewerSpace });

      session.addEventListener('select', () => this._onXRSelect());
      session.addEventListener('end', () => this._onAREnded());

      this.callbacks.onARState?.('scanning');
      return { ok: true };
    } catch (err) {
      console.warn('WebXR start failed:', err);
      return { ok: false, reason: err?.message || 'Could not start WebXR AR session.' };
    }
  }

  async stopAR() {
    if (this.xrSession) {
      await this.xrSession.end().catch(() => {});
    }
  }

  _onAREnded() {
    this.xrSession = null;
    this.xrHitTestSource = null;
    this.xrAnchor = null;
    this.inAR = false;
    this.hasPlaced = false;
    this.reticle.visible = false;
    this.controls.enabled = true;
    this.stageRoot.visible = true;
    this.stageRoot.position.set(0, 0, 0);
    this.stageRoot.scale.setScalar(1);
    this.callbacks.onARState?.('ended');
  }

  async _onXRSelect() {
    if (!this.hasPlaced && this._lastHit && this.xrRefSpace) {
      await this._anchorToHit(this._lastHit);
      this.triggerReveal();
      this.callbacks.onARState?.('placed');
      return;
    }

    // Already placed: raycast from center of phone onto the anchored 3D scene for live AR interaction!
    if (this.hasPlaced && this.modelRoot) {
      this.raycaster.setFromCamera({ x: 0, y: 0 }, this.renderer.xr.getCamera());
      const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
      if (hits.length > 0) {
        this.triggerReveal();
        this.triggerBurst(new THREE.Vector3(0, 0.7, 0));
        this.callbacks.onStatus?.('Interacted with 3D model in AR! → Reveal + Burst');
      }
    }
  }

  async _anchorToHit(hit) {
    const pose = hit.getPose(this.xrRefSpace);
    if (!pose) return;
    this.stageRoot.visible = true;
    this.stageRoot.position.set(
      pose.transform.position.x,
      pose.transform.position.y,
      pose.transform.position.z
    );
    this.stageRoot.scale.setScalar(this.scale * 0.55); // Real-world tabletop/floor scale in meters
    this.hasPlaced = true;
    this.reticle.visible = false;

    if (typeof hit.createAnchor === 'function') {
      try {
        if (this.xrAnchor) this.xrAnchor.delete();
        this.xrAnchor = await hit.createAnchor();
      } catch {
        this.xrAnchor = null;
      }
    }
  }

  resetPlacement() {
    this.hasPlaced = false;
    this.xrAnchor = null;
    if (this.inAR) {
      this.stageRoot.visible = false;
      this.callbacks.onARState?.('scanning');
    } else {
      this.scale = 1.0;
      this.stageRoot.scale.setScalar(1);
      this.camera.position.set(0, 1.35, 4.4);
      this.controls.target.set(0, 0.85, 0);
      this.controls.update();
    }
  }

  setScale(next) {
    this.scale = THREE.MathUtils.clamp(next, 0.4, 2.2);
    this.stageRoot.scale.setScalar(this.inAR ? this.scale * 0.55 : this.scale);
  }

  _onCanvasTap(e) {
    if (this.inAR || !this.modelRoot) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.clickableMeshes, false);
    if (hits.length > 0) {
      const localPt = this.stageRoot.worldToLocal(hits[0].point.clone());
      this.triggerReveal();
      this.triggerBurst(localPt);
      this.callbacks.onStatus?.(`Tapped ${hits[0].object.name || '3D scene'} → Reveal + Ripple!`);
    }
  }

  triggerReveal() {
    this.soundFX?.playReveal();
    this.triggerRipple();
    this.triggerBurst(new THREE.Vector3(0, 0.75, 0));
    const rev = this.actions.GrandReveal;
    const flt = this.actions.MasterFloat;
    if (rev) {
      if (flt) flt.fadeOut(0.2);
      rev.reset().setLoop(THREE.LoopOnce, 1);
      rev.clampWhenFinished = false;
      rev.fadeIn(0.15).play();
      clearTimeout(this._revTimer);
      this._revTimer = setTimeout(() => {
        rev.fadeOut(0.3);
        if (flt) flt.reset().fadeIn(0.3).play();
      }, 2400);
    }
  }

  toggleHoloShader() {
    this.isHolo = !this.isHolo;
    this.modelRoot?.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.material = this.isHolo ? this.holoMat : (this.originalMats.get(obj) || obj.material);
    });
    this.soundFX?.playSelect();
    return this.isHolo;
  }

  togglePlay() {
    this.playing = !this.playing;
    this.soundFX?.playSelect();
    return this.playing;
  }

  triggerRipple() {
    this.rippleMat.uniforms.uRippleTime.value = 0;
  }

  triggerBurst(origin = new THREE.Vector3(0, 0.7, 0)) {
    this._bAge = 0;
    this.burstMesh.visible = true;
    for (let i = 0; i < this.burstCount; i++) {
      const i3 = i * 3;
      this._bPos[i3] = origin.x;
      this._bPos[i3 + 1] = origin.y;
      this._bPos[i3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2;
      const sp = 0.4 + Math.random() * 1.1;
      this._bVel[i3] = Math.cos(a) * sp;
      this._bVel[i3 + 1] = 0.5 + Math.random() * 1.2;
      this._bVel[i3 + 2] = Math.sin(a) * sp;
    }
  }

  resize() {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  start() {
    this.resize();
    this.renderer.setAnimationLoop((now, frame) => {
      if (document.hidden) return;
      const dt = Math.min((now - this._lastT) / 1000, 0.08);
      this._lastT = now;
      this._elapsed += dt;

      if (this.inAR && frame && this.xrHitTestSource && this.xrRefSpace) {
        if (this.xrAnchor) {
          const ap = frame.getPose(this.xrAnchor.anchorSpace, this.xrRefSpace);
          if (ap) {
            this.stageRoot.position.set(ap.transform.position.x, ap.transform.position.y, ap.transform.position.z);
          }
        }
        if (!this.hasPlaced) {
          const hits = frame.getHitTestResults(this.xrHitTestSource);
          if (hits.length > 0) {
            this._lastHit = hits[0];
            const pose = hits[0].getPose(this.xrRefSpace);
            if (pose) {
              this.reticle.visible = true;
              this.reticle.matrix.fromArray(pose.transform.matrix);
            }
          } else {
            this.reticle.visible = false;
          }
        }
      } else {
        this.controls.update();
      }

      this.rippleMat.uniforms.uTime.value = this._elapsed;
      this.rippleMat.uniforms.uRippleTime.value += dt;
      this.holoMat.uniforms.uTime.value = this._elapsed;

      if (this.playing && this.mixer) this.mixer.update(dt);

      if (this._bAge < 1.4) {
        this._bAge += dt;
        const sc = Math.max(0.001, 1 - this._bAge / 1.4);
        for (let i = 0; i < this.burstCount; i++) {
          const i3 = i * 3;
          this._bVel[i3 + 1] -= 2.2 * dt;
          this._bPos[i3] += this._bVel[i3] * dt;
          this._bPos[i3 + 1] += this._bVel[i3 + 1] * dt;
          this._bPos[i3 + 2] += this._bVel[i3 + 2] * dt;
          this._dummy.position.set(this._bPos[i3], this._bPos[i3 + 1], this._bPos[i3 + 2]);
          this._dummy.scale.setScalar(sc);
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
}

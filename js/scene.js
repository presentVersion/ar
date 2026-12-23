import * as THREE from 'three';

/**
 * Intro Stage Scene Manager (strictly for the on-page cinematic intro — NOT AR).
 * Real AR is handled exclusively by Google <model-viewer> (WebXR / Scene Viewer / Quick Look).
 */
export class SceneManager {
  constructor(canvas, perfMgr) {
    this.canvas = canvas;
    this.perfMgr = perfMgr;
    this.onFrame = null;

    this._dirty = true;
    this._activeAnimations = 0;
    this._loopRunning = false;
    this._lastTime = performance.now();
    this._resizeTimer = null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      50,
      (window.innerWidth || 1) / (window.innerHeight || 1),
      0.05,
      30
    );
    this.camera.position.set(0, 0.72, 2.35);
    this.camera.lookAt(0, 0.65, 0);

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

    // Studio lighting for intro stage
    this.scene.add(new THREE.HemisphereLight(0xfff5ff, 0x1a102b, 1.35));

    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(1.5, 3.0, 2.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38e8ff, 0.95);
    rim.position.set(-2.0, 1.4, -1.5);
    this.scene.add(rim);

    // Stage group (origin at floor y = 0)
    this.contentGroup = new THREE.Group();
    this.scene.add(this.contentGroup);

    this.contactShadow = this._createContactShadow();
    this.contactShadow.position.set(0, 0.002, 0);
    this.contentGroup.add(this.contactShadow);

    this.floorGlow = this._createFloorGlow();
    this.floorGlow.position.set(0, 0.004, 0);
    this.contentGroup.add(this.floorGlow);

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
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1.5, 1.5);
    geo.rotateX(-Math.PI / 2);
    return new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
    );
  }

  _createFloorGlow() {
    const geo = new THREE.RingGeometry(0.48, 0.54, 48);
    geo.rotateX(-Math.PI / 2);
    return new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => this.handleResize(), 120);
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
    if (this._loopRunning) return;
    this._loopRunning = true;

    this.renderer.setAnimationLoop((now) => {
      if (document.hidden) return;
      const dtMs = Math.min(now - this._lastTime, 100);
      const dt = dtMs / 1000;
      this._lastTime = now;

      let keepRunning = this._activeAnimations > 0;
      if (this.onFrame) {
        const frameNeedsRender = this.onFrame(dt, dtMs);
        if (frameNeedsRender) keepRunning = true;
      }

      if (this._dirty || keepRunning) {
        this.applyQualitySettings();
        this.renderer.render(this.scene, this.camera);
        this.perfMgr.recordFrame(dtMs);
        this._dirty = false;
      }
    });
  }

  stopLoop() {
    this._loopRunning = false;
    this.renderer.setAnimationLoop(null);
  }
}

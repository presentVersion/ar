import * as THREE from 'three';

/**
 * Space Sensing Manager
 * Tier 1: WebXR 'immersive-ar' with 'hit-test' + 'dom-overlay' (Android Chrome)
 * Tier 2: Sticky placement + DeviceOrientation parallax (iOS Safari / Desktop fallback)
 */
export class SensingManager {
  constructor(sceneMgr, perfMgr) {
    this.sceneMgr = sceneMgr;
    this.perfMgr = perfMgr;
    this.tier = 'sticky'; // 'webxr' | 'sticky'
    this.xrSession = null;
    this.xrRefSpace = null;
    this.xrHitTestSource = null;
    this.xrAnchor = null;
    this.hasPlaced = false;

    // Reticle for WebXR hit-test
    this.reticle = this._createReticle();
    this.reticle.visible = false;
    this.sceneMgr.scene.add(this.reticle);

    // Sticky placement state
    this._baseOrientation = null;
    this._targetOffset = new THREE.Vector3(0, 0, 0);
    this._currentOffset = new THREE.Vector3(0, 0, 0);
    this._targetRotY = 0;
    this._currentRotY = 0;
    this._orientationEnabled = false;
    this._onDeviceOrientation = this._onDeviceOrientation.bind(this);

    // Reusable temporaries (no per-frame allocations)
    this._tmpMat = new THREE.Matrix4();
    this._tmpVec = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpScale = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 2.1);
  }

  _createReticle() {
    const group = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.11, 0.14, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xb8ff3b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    group.add(ring);

    const dotGeo = new THREE.CircleGeometry(0.022, 16);
    dotGeo.rotateX(-Math.PI / 2);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xff3ea5, side: THREE.DoubleSide });
    group.add(new THREE.Mesh(dotGeo, dotMat));

    group.matrixAutoUpdate = false;
    return group;
  }

  async initAfterUserTap() {
    // Try Tier 1: WebXR immersive-ar
    if (navigator.xr && typeof navigator.xr.isSessionSupported === 'function') {
      try {
        const supported = await navigator.xr.isSessionSupported('immersive-ar');
        if (supported) {
          const started = await this._startWebXR();
          if (started) {
            this.tier = 'webxr';
            this.perfMgr.setSensingLabel('WebXR AR');
            return { tier: 'webxr', label: 'WEBXR AR' };
          }
        }
      } catch {
        // Fall through to sticky placement
      }
    }

    // Tier 2: Sticky placement + DeviceOrientation
    this.tier = 'sticky';
    await this._requestDeviceOrientation();
    this.perfMgr.setSensingLabel(this._orientationEnabled ? 'Sticky + Gyro' : 'Sticky Touch');
    return {
      tier: 'sticky',
      label: this._orientationEnabled ? 'STICKY AR' : 'TOUCH AR',
    };
  }

  async _startWebXR() {
    try {
      const overlayRoot = document.getElementById('app');
      const session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['dom-overlay', 'anchors', 'plane-detection'],
        domOverlay: { root: overlayRoot },
      });

      this.xrSession = session;
      this.sceneMgr.renderer.xr.enabled = true;
      this.sceneMgr.renderer.setClearColor(0x000000, 0);
      await this.sceneMgr.renderer.xr.setSession(session);
      document.getElementById('app')?.classList.add('xr-presenting');
      this.sceneMgr._orbitEnabled = false;
      this.sceneMgr.stageRoot.position.set(0, -0.22, -1.65);

      this.xrRefSpace = await session.requestReferenceSpace('local');
      const viewerSpace = await session.requestReferenceSpace('viewer');
      this.xrHitTestSource = await session.requestHitTestSource({ space: viewerSpace });

      session.addEventListener('end', () => {
        this.xrHitTestSource = null;
        this.xrSession = null;
        this.reticle.visible = false;
        this.tier = 'sticky';
        this.sceneMgr._orbitEnabled = true;
        document.getElementById('app')?.classList.remove('xr-presenting');
        this.perfMgr.setSensingLabel('Sticky Touch');
      });

      return true;
    } catch {
      return false;
    }
  }

  async _requestDeviceOrientation() {
    if (typeof DeviceOrientationEvent === 'undefined') return;
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') return;
      }
      window.addEventListener('deviceorientation', this._onDeviceOrientation, { passive: true });
      this._orientationEnabled = true;
    } catch {
      this._orientationEnabled = false;
    }
  }

  _onDeviceOrientation(e) {
    if (e.beta == null || e.gamma == null) return;
    if (!this._baseOrientation) {
      this._baseOrientation = { alpha: e.alpha || 0, beta: e.beta, gamma: e.gamma };
    }
    const dGamma = THREE.MathUtils.clamp((e.gamma - this._baseOrientation.gamma) * 0.012, -0.45, 0.45);
    const dBeta = THREE.MathUtils.clamp((e.beta - this._baseOrientation.beta) * 0.008, -0.25, 0.25);
    this._targetOffset.set(-dGamma, dBeta, 0);
    // Keep model anchored; subtly orbit camera perspective with phone tilt
    this.sceneMgr.orbit.targetAzimuth = THREE.MathUtils.clamp(
      this.sceneMgr.orbit.targetAzimuth * 0.96 + dGamma * 0.08,
      -1.35,
      1.35
    );
    this.sceneMgr.markDirty();
  }

  placeAtScreenPoint(clientX, clientY) {
    if (this.tier === 'webxr' && this.reticle.visible) {
      this.reticle.matrix.decompose(this._tmpVec, this._tmpQuat, this._tmpScale);
      this.sceneMgr.stageRoot.position.copy(this._tmpVec);
      this.hasPlaced = true;
      this.sceneMgr.markDirty();
      return this._tmpVec.clone();
    }

    // Sticky placement: project tap onto a plane at z = -2.1 in front of camera
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this._ndc.set((clientX / w) * 2 - 1, -(clientY / h) * 2 + 1);
    this._raycaster.setFromCamera(this._ndc, this.sceneMgr.camera);
    this._plane.constant = 2.1;

    if (this._raycaster.ray.intersectPlane(this._plane, this._tmpVec)) {
      this._tmpVec.x = THREE.MathUtils.clamp(this._tmpVec.x, -1.1, 1.1);
      this._tmpVec.y = THREE.MathUtils.clamp(this._tmpVec.y, -0.9, 0.7);
      this.sceneMgr.stageBasePos.copy(this._tmpVec);
      this.sceneMgr.stageRoot.position.copy(this._tmpVec);
      this.hasPlaced = true;
      this.sceneMgr.markDirty();
      return this._tmpVec.clone();
    }
    return null;
  }

  update(frame, dt) {
    if (this.tier === 'webxr' && frame && this.xrHitTestSource && this.xrRefSpace) {
      const results = frame.getHitTestResults(this.xrHitTestSource);
      if (results.length > 0) {
        const pose = results[0].getPose(this.xrRefSpace);
        if (pose) {
          this.reticle.visible = !this.hasPlaced;
          this.reticle.matrix.fromArray(pose.transform.matrix);
        }
      } else {
        this.reticle.visible = false;
      }
      return;
    }

    // Smooth parallax damping for decor/camera perspective while model stays put
    if (this._orientationEnabled) {
      const lerp = 1 - Math.exp(-dt * 8);
      this._currentOffset.lerp(this._targetOffset, lerp);
    }
  }
}

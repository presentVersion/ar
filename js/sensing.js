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
    // Horizontal ground plane at y = -0.68 for real Z-axis depth placement in non-WebXR
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.68);
    this._lastHitResult = null;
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
      let session;
      try {
        session = await navigator.xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['dom-overlay', 'anchors', 'plane-detection'],
          domOverlay: { root: overlayRoot },
        });
      } catch {
        session = await navigator.xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['anchors'],
        });
      }

      this.xrSession = session;
      this.sceneMgr.renderer.xr.enabled = true;
      this.sceneMgr.renderer.setClearColor(0x000000, 0);
      await this.sceneMgr.renderer.xr.setSession(session);
      document.getElementById('app')?.classList.add('xr-presenting');
      this.sceneMgr._orbitEnabled = false;
      this.hasPlaced = false;
      this.xrAnchor = null;
      this.sceneMgr.stageRoot.visible = false;

      // Use the exact referenceSpace Three.js WebXRManager renders with
      this.xrRefSpace =
        this.sceneMgr.renderer.xr.getReferenceSpace() ||
        (await session.requestReferenceSpace('local-floor').catch(() => session.requestReferenceSpace('local')));

      const viewerSpace = await session.requestReferenceSpace('viewer');
      this.xrHitTestSource = await session.requestHitTestSource({ space: viewerSpace });

      session.addEventListener('select', () => {
        if (this._lastHitResult) {
          this._anchorToHitResult(this._lastHitResult);
        }
      });

      session.addEventListener('end', () => {
        this.xrHitTestSource = null;
        this.xrSession = null;
        this.reticle.visible = false;
        this.tier = 'sticky';
        this.sceneMgr._orbitEnabled = true;
        this.sceneMgr.stageRoot.visible = true;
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
    const alpha = e.alpha ?? 0;
    if (!this._baseOrientation) {
      this._baseOrientation = { alpha, beta: e.beta, gamma: e.gamma };
    }

    // Wrap-safe yaw delta in degrees (-180..180)
    let dAlpha = alpha - this._baseOrientation.alpha;
    if (dAlpha > 180) dAlpha -= 360;
    if (dAlpha < -180) dAlpha += 360;
    const dBeta = e.beta - this._baseOrientation.beta;

    // 1:1 angular world-locking so turning the phone keeps the 3D scene anchored in space
    this.sceneMgr.orbit.targetAzimuth = THREE.MathUtils.degToRad(-dAlpha);
    this.sceneMgr.orbit.targetPolar = THREE.MathUtils.clamp(
      Math.PI / 2 - 0.14 + THREE.MathUtils.degToRad(-dBeta * 0.65),
      0.45,
      Math.PI * 0.65
    );
    this._targetOffset.set(
      THREE.MathUtils.clamp(dAlpha * 0.008, -0.45, 0.45),
      THREE.MathUtils.clamp(dBeta * 0.006, -0.25, 0.25),
      0
    );
    this.sceneMgr.markDirty();
  }

  async _anchorToHitResult(hitResult) {
    if (!hitResult || !this.xrRefSpace) return;
    const pose = hitResult.getPose(this.xrRefSpace);
    if (!pose) return;
    this.sceneMgr.stageRoot.visible = true;
    this.sceneMgr.stageRoot.position.set(
      pose.transform.position.x,
      pose.transform.position.y,
      pose.transform.position.z
    );
    this.hasPlaced = true;

    if (typeof hitResult.createAnchor === 'function') {
      try {
        if (this.xrAnchor) this.xrAnchor.delete();
        this.xrAnchor = await hitResult.createAnchor();
      } catch {
        this.xrAnchor = null;
      }
    }
  }

  placeAtScreenPoint(clientX, clientY) {
    if (this.tier === 'webxr') {
      if (this._lastHitResult) {
        this._anchorToHitResult(this._lastHitResult);
        this.sceneMgr.markDirty();
        return this.sceneMgr.stageRoot.position.clone();
      }
      return null;
    }

    // Non-WebXR: raycast onto horizontal ground plane (y = -0.68) for real Z-axis depth placement
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this._ndc.set((clientX / w) * 2 - 1, -(clientY / h) * 2 + 1);
    this._raycaster.setFromCamera(this._ndc, this.sceneMgr.camera);

    if (this._raycaster.ray.intersectPlane(this._groundPlane, this._tmpVec)) {
      this._tmpVec.x = THREE.MathUtils.clamp(this._tmpVec.x, -1.6, 1.6);
      this._tmpVec.z = THREE.MathUtils.clamp(this._tmpVec.z, -4.0, -1.1);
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
      // Keep scene world-locked to XRAnchor if available
      if (this.xrAnchor) {
        const anchorPose = frame.getPose(this.xrAnchor.anchorSpace, this.xrRefSpace);
        if (anchorPose) {
          this.sceneMgr.stageRoot.position.set(
            anchorPose.transform.position.x,
            anchorPose.transform.position.y,
            anchorPose.transform.position.z
          );
        }
      }

      const results = frame.getHitTestResults(this.xrHitTestSource);
      if (results.length > 0) {
        this._lastHitResult = results[0];
        const pose = results[0].getPose(this.xrRefSpace);
        if (pose) {
          this.reticle.visible = true;
          this.reticle.matrix.fromArray(pose.transform.matrix);
          // Auto-ground on first real surface detection so reveal sits on the floor
          if (!this.hasPlaced) {
            this._anchorToHitResult(results[0]);
          }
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

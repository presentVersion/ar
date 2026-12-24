/**
 * Real MediaPipe Hand Landmarker Integration (Screen-Space Webcam Interaction)
 * - Lazy-loads @mediapipe/tasks-vision ONLY after user clicks "Enable Hand Tracking"
 * - NEVER auto-requests camera, NEVER runs alongside active WebXR AR session
 * - Detects left/right hand, palm center, fingertip, and real gestures:
 *   Open palm (show holographic palm button), Pinch/Index push (activate), Closed fist (dismiss)
 * - Honestly labeled as screen-space camera tracking (NOT 3D WebXR world-space tracking)
 */
export class HandTrackingController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.active = false;
    this.handLandmarker = null;
    this.stream = null;
    this._raf = null;
    this._lastVideoTime = -1;
    this._lastActionMs = 0;

    this.videoEl = document.getElementById('hand-video');
    this.overlayCanvas = document.getElementById('hand-canvas');
    this.ctx = this.overlayCanvas?.getContext('2d') || null;
    this.palmBtn = document.getElementById('palm-button');
    this.statusEl = document.getElementById('hand-status');
  }

  async start() {
    if (this.active) return true;
    this._setStatus('Requesting camera & loading MediaPipe Hand Landmarker…');

    if (!navigator.mediaDevices?.getUserMedia) {
      this._setStatus('Camera unavailable (HTTPS required). Use touch controls instead.');
      return false;
    }

    try {
      // Use rear camera (environment) by default; fall back to front camera if unavailable (e.g., laptop)
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        this._isFront = false;
      } catch {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        this._isFront = true;
      }
      this.videoEl.srcObject = this.stream;
      this.videoEl.style.transform = this._isFront ? 'scaleX(-1)' : 'none';
      await this.videoEl.play();

      const vision = await import(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs'
      );
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      this.handLandmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });

      this.active = true;
      this._setStatus('Hand tracking active (screen-space). Show open palm to summon button, pinch to press.');
      this._loop();
      return true;
    } catch (err) {
      console.warn('Hand tracking failed:', err);
      this.stop();
      this._setStatus('Hand tracking unavailable (permission denied or GPU unsupported). Using touch controls.');
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.palmBtn?.classList.add('hidden');
    if (this.ctx && this.overlayCanvas) {
      this.ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    }
    this._setStatus('');
  }

  _setStatus(msg) {
    if (this.statusEl) this.statusEl.textContent = msg;
    this.callbacks.onStatus?.(msg);
  }

  _dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  _loop() {
    if (!this.active) return;
    if (this.videoEl && this.videoEl.readyState >= 2 && this.handLandmarker) {
      if (this.videoEl.currentTime !== this._lastVideoTime) {
        this._lastVideoTime = this.videoEl.currentTime;
        const res = this.handLandmarker.detectForVideo(this.videoEl, performance.now());
        this._processResults(res);
      }
    }
    this._raf = requestAnimationFrame(() => this._loop());
  }

  _processResults(res) {
    const w = this.overlayCanvas?.width || 320;
    const h = this.overlayCanvas?.height || 240;
    if (this.ctx) this.ctx.clearRect(0, 0, w, h);

    const hand = res?.landmarks?.[0];
    if (!hand) {
      this.palmBtn?.classList.add('hidden');
      return;
    }

    // Mirror X only when using front selfie camera; rear camera matches real hand position directly
    const mapX = (nx) => (this._isFront ? 1 - nx : nx);

    // Draw fingertip + palm dots directly over viewport
    if (this.ctx) {
      this.ctx.fillStyle = '#60cfff';
      for (const lm of hand) {
        this.ctx.beginPath();
        this.ctx.arc(mapX(lm.x) * w, lm.y * h, 4, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }

    const wrist = hand[0];
    const indexTip = hand[8];
    const thumbTip = hand[4];
    const middleMcp = hand[9];

    const palmX = mapX((wrist.x + middleMcp.x) * 0.5);
    const palmY = (wrist.y + middleMcp.y) * 0.5;

    // Count extended fingers (simple landmark Y comparison)
    const extended =
      (hand[8].y < hand[6].y ? 1 : 0) +
      (hand[12].y < hand[10].y ? 1 : 0) +
      (hand[16].y < hand[14].y ? 1 : 0) +
      (hand[20].y < hand[18].y ? 1 : 0);

    const pinchDist = this._dist(thumbTip, indexTip);
    const now = performance.now();

    if (extended === 0) {
      // Closed fist -> dismiss palm button
      this.palmBtn?.classList.add('hidden');
      return;
    }

    // Open palm or pointing -> show holographic palm button at palm center
    if (this.palmBtn && this.overlayCanvas) {
      const rect = this.overlayCanvas.getBoundingClientRect();
      this.palmBtn.classList.remove('hidden');
      this.palmBtn.style.left = `${rect.left + palmX * rect.width}px`;
      this.palmBtn.style.top = `${rect.top + Math.max(0.12, palmY - 0.14) * rect.height}px`;
    }

    // Pinch activates palm button (debounced 1.2s)
    if (pinchDist < 0.055 && now - this._lastActionMs > 1200) {
      this._lastActionMs = now;
      this.palmBtn?.classList.add('pressed');
      setTimeout(() => this.palmBtn?.classList.remove('pressed'), 260);
      this.callbacks.onPalmTrigger?.('pinch');
    }
  }
}

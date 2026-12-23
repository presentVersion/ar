import * as THREE from 'three';

/**
 * Unified Pointer Gesture Handler (touch-action: none on canvas only)
 * - Tap during reveal: jumps audio + timeline to next cue
 * - Tap in FINALE: place / re-place scene
 * - Single-finger drag: move placed object
 * - Two-finger pinch: scale (clamped 0.45..2.2)
 * - Two-finger rotate: rotate on Y
 * - Double-tap: reset to default size and position
 */
export class InputController {
  constructor(canvas, sceneMgr, sensingMgr, timeline, audioClock, callbacks = {}) {
    this.canvas = canvas;
    this.sceneMgr = sceneMgr;
    this.sensingMgr = sensingMgr;
    this.timeline = timeline;
    this.audioClock = audioClock;
    this.callbacks = callbacks;

    this._pointers = new Map();
    this._gestureStart = null;
    this._moved = false;
    this._lastTapTime = 0;

    this._bind();
  }

  _bind() {
    this.canvas.addEventListener('pointerdown', (e) => this._onDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._onMove(e));
    this.canvas.addEventListener('pointerup', (e) => this._onUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this._onUp(e));
  }

  _onDown(e) {
    this.canvas.setPointerCapture?.(e.pointerId);
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this._moved = false;

    if (this._pointers.size === 1) {
      this._gestureStart = {
        x: e.clientX,
        y: e.clientY,
        azimuth: this.sceneMgr.orbit.targetAzimuth,
        polar: this.sceneMgr.orbit.targetPolar,
      };
    } else if (this._pointers.size === 2) {
      const pts = Array.from(this._pointers.values());
      this._gestureStart = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1,
        angle: Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x),
        radius: this.sceneMgr.orbit.targetRadius,
        scale: this.sceneMgr.contentGroup.scale.x,
        rotY: this.sceneMgr.contentGroup.rotation.y,
      };
    }
  }

  _onMove(e) {
    if (!this._pointers.has(e.pointerId)) return;
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this._pointers.size === 1 && this._gestureStart) {
      const dx = e.clientX - this._gestureStart.x;
      const dy = e.clientY - this._gestureStart.y;
      if (Math.hypot(dx, dy) > 8) this._moved = true;

      if (this._moved && !this.timeline.isPlayingSequence() && !this.timeline.isIdle()) {
        // Model-viewer style: model stays put, camera orbits around it
        this.sceneMgr.orbit.targetAzimuth = this._gestureStart.azimuth - dx * 0.008;
        this.sceneMgr.orbit.targetPolar = THREE.MathUtils.clamp(
          this._gestureStart.polar - dy * 0.006,
          0.45,
          Math.PI * 0.62
        );
        this.sceneMgr.markDirty();
      }
    } else if (this._pointers.size === 2 && this._gestureStart) {
      this._moved = true;
      const pts = Array.from(this._pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);

      const ratio = dist / this._gestureStart.dist;
      if (this.sensingMgr.tier === 'webxr') {
        this.sceneMgr.contentGroup.scale.setScalar(
          THREE.MathUtils.clamp(this._gestureStart.scale * ratio, 0.35, 2.5)
        );
      } else {
        // Pinch zooms camera along Z-axis around the anchored 3D scene
        this.sceneMgr.orbit.targetRadius = THREE.MathUtils.clamp(
          this._gestureStart.radius / ratio,
          1.15,
          4.2
        );
      }

      const dAngle = angle - this._gestureStart.angle;
      this.sceneMgr.contentGroup.rotation.y = this._gestureStart.rotY + dAngle;
      this.sceneMgr.markDirty();
    }
  }

  _onUp(e) {
    this._pointers.delete(e.pointerId);

    if (!this._moved && this._pointers.size === 0) {
      if (this.timeline.state.phase === 'AWAITING_DROP') {
        const placed = this.sensingMgr.placeAtScreenPoint(e.clientX, e.clientY);
        if (placed || this.sensingMgr.tier !== 'webxr') {
          this.callbacks.onDropPlaced?.();
        } else {
          this.callbacks.onPrompt?.('Point at floor/table until ring appears, then tap');
        }
        return;
      }

      if (this.timeline.isPlayingSequence()) {
        const nextT = this.timeline.getNextCueTime(this.audioClock.t);
        if (nextT !== null) {
          this.audioClock.seekTo(nextT);
          this.timeline.update(nextT);
          this.sceneMgr.markDirty();
        }
        return;
      }

      if (this.timeline.state.phase === 'FINALE') {
        const now = performance.now();
        if (now - this._lastTapTime < 300) {
          this._lastTapTime = 0;
          this.sceneMgr.resetTransform();
          this.callbacks.onPrompt?.('Reset size & position');
        } else {
          this._lastTapTime = now;
          this.sensingMgr.placeAtScreenPoint(e.clientX, e.clientY);
          this.callbacks.onPrompt?.('Moved! Walk around or pinch to resize');
        }
      }
    }
  }
}

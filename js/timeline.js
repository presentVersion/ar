import { getEasing } from './easing.js';

/**
 * Keyframe & Musical-Cue Master Timeline
 * - Driven by master clock t (seconds)
 * - Evaluates config/timeline.json keyframes into a shared state object
 * - Computes current beat number & active cue name for Sync Debug
 */
export class RevealTimeline {
  constructor(timelineConfig, reducedMotion, handlers) {
    this.cfg = timelineConfig || {};
    this.cues = this.cfg.cues || {
      idle: 0,
      cameraOn: 1.0,
      scan: 2.2,
      countdownStart: 4.0,
      hit3: 4.0,
      hit2: 4.5,
      hit1: 5.0,
      veilBreak: 6.0,
      posterIn: 7.0,
      modelsIn: 8.0,
      titleIn: 9.5,
      drop: 11.0,
      finale: 12.5,
    };
    this.keyframes = this.cfg.keyframes || [];
    this.bpm = this.cfg.bpm || 120;
    this.offsetSec = this.cfg.offsetSec ?? 1.0;
    this.reducedMotion = reducedMotion;
    this.handlers = handlers;

    this.state = {
      phase: 'IDLE',
      cameraOpacity: 0,
      scanProgress: 0,
      floorSweep: 0,
      veilSplit: 0,
      posterScale: 0.7,
      posterBlur: 12,
      posterStreak: 0,
      modelsRise: 0,
      dropImpact: 0,
      finaleGlow: 0,
    };

    this._triggered = new Set();
    this._orderedCues = Object.entries(this.cues)
      .filter(([name]) => name !== 'idle')
      .sort((a, b) => a[1] - b[1]);
  }

  getStartOffset() {
    return this.cues.cameraOn ?? 1.0;
  }

  getSpeedMultiplier() {
    return this.reducedMotion ? 1.8 : 1.0;
  }

  isIdle() {
    return this.state.phase === 'IDLE';
  }

  isPlayingSequence() {
    return (
      this.state.phase !== 'IDLE' &&
      this.state.phase !== 'AWAITING_DROP' &&
      this.state.phase !== 'FINALE'
    );
  }

  start() {
    this._triggered.clear();
    this.state.phase = 'CAMERA_ON';
    this._triggerCue('cameraOn');
  }

  replay() {
    this._triggered.clear();
    this.handlers.onResetVisuals?.();
    this.state.phase = 'CAMERA_ON';
    this._triggerCue('cameraOn');
  }

  getNextCueTime(t) {
    for (const [, cueTime] of this._orderedCues) {
      if (cueTime > t + 0.08) return cueTime;
    }
    return null;
  }

  getDebugInfo(t) {
    const beat = Math.max(0, Math.floor(((t - this.offsetSec) * this.bpm) / 60) + 1);
    let activeCue = 'idle';
    for (const [name, cueTime] of this._orderedCues) {
      if (t >= cueTime) activeCue = name;
    }
    return { t, beat, activeCue, phase: this.state.phase };
  }

  _triggerCue(name) {
    if (this._triggered.has(name)) return;
    this._triggered.add(name);

    switch (name) {
      case 'cameraOn':
        this.state.phase = 'CAMERA_ON';
        this.handlers.onEnterCamera?.();
        break;
      case 'scan':
        this.state.phase = 'SCAN';
        this.handlers.onEnterScan?.();
        break;
      case 'hit3':
        this.state.phase = 'COUNTDOWN';
        this.handlers.onCountdownHit?.(3);
        break;
      case 'hit2':
        this.state.phase = 'COUNTDOWN';
        this.handlers.onCountdownHit?.(2);
        break;
      case 'hit1':
        this.state.phase = 'COUNTDOWN';
        this.handlers.onCountdownHit?.(1);
        break;
      case 'veilBreak':
        this.state.phase = 'VEIL';
        this.handlers.onExitCountdown?.();
        this.handlers.onEnterVeil?.();
        break;
      case 'posterIn':
        this.state.phase = 'POSTER';
        this.handlers.onExitVeil?.();
        this.handlers.onEnterPoster?.();
        break;
      case 'modelsIn':
        this.state.phase = 'MODELS';
        this.handlers.onEnterModels?.();
        break;
      case 'titleIn':
        this.state.phase = 'TEXT';
        this.handlers.onEnterText?.();
        break;
      case 'drop':
        this.state.phase = 'DROP';
        this.handlers.onEnterDrop?.();
        break;
      case 'finale':
        this.state.phase = 'FINALE';
        this.handlers.onEnterFinale?.();
        break;
    }
  }

  update(t) {
    if (this.state.phase === 'IDLE' || this.state.phase === 'AWAITING_DROP') return;

    // Trigger any cues reached at time t
    for (const [name, cueTime] of this._orderedCues) {
      if (t >= cueTime) {
        this._triggerCue(name);
      }
    }

    // Evaluate all keyframes into shared state object
    for (const kf of this.keyframes) {
      const end = kf.start + kf.duration;
      if (t < kf.start) {
        this.state[kf.path] = kf.from;
      } else if (t >= end) {
        this.state[kf.path] = kf.to;
      } else {
        const p = (t - kf.start) / Math.max(0.001, kf.duration);
        const ease = getEasing(kf.easing);
        this.state[kf.path] = kf.from + (kf.to - kf.from) * ease(p);
      }
    }

    this.handlers.onStateTick?.(this.state, t);
  }
}

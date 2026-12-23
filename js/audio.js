/**
 * Master Audio Clock
 * - Uses HTMLAudioElement as master clock (t in seconds)
 * - Falls back to performance.now() if audio is unavailable ("no audio" note)
 * - Drift correction: snaps t if |t - audio.currentTime| > 80ms
 * - Supports mute/unmute, pause/resume on tab hide, seek, and replay
 */
export class AudioClock {
  constructor(audioConfig = {}) {
    this.src = audioConfig.src || 'assets/audio/track.m4a';
    this.fallbackSrc = audioConfig.fallback || 'assets/audio/track.ogg';

    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.playsInline = true;

    const sourceMain = document.createElement('source');
    sourceMain.src = this.src;
    sourceMain.type = 'audio/mp4';
    this.audio.appendChild(sourceMain);

    if (this.fallbackSrc) {
      const sourceAlt = document.createElement('source');
      sourceAlt.src = this.fallbackSrc;
      sourceAlt.type = 'audio/ogg';
      this.audio.appendChild(sourceAlt);
    }

    this.t = 0;
    this.running = false;
    this.muted = false;
    this.usingFallback = false;
    this._lastWallMs = 0;
    this._lastAudioT = -1;
    this._seekTarget = null;
    this._onNoAudio = null;
  }

  onNoAudio(cb) {
    this._onNoAudio = cb;
  }

  async startFromTap(startOffsetSec = 1.0) {
    this.t = startOffsetSec;
    this._lastWallMs = performance.now();
    this.running = true;

    try {
      this.audio.currentTime = startOffsetSec;
      await this.audio.play();
      this.usingFallback = false;
    } catch {
      this.usingFallback = true;
      this._onNoAudio?.('no audio');
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.audio.muted = this.muted;
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  pause() {
    if (!this.running) return;
    this.running = false;
    if (!this.usingFallback && !this.audio.paused) {
      this.audio.pause();
    }
  }

  async resume() {
    if (this.running) return;
    this.running = true;
    this._lastWallMs = performance.now();
    if (!this.usingFallback) {
      try {
        this.audio.currentTime = this.t;
        await this.audio.play();
      } catch {
        this.usingFallback = true;
      }
    }
  }

  seekTo(targetSec) {
    this.t = Math.max(0, targetSec);
    this._seekTarget = this.t;
    this._lastWallMs = performance.now();
    if (!this.usingFallback) {
      try {
        if (this.audio.readyState >= 1) {
          this.audio.currentTime = this.t;
          this._lastAudioT = this.audio.currentTime;
        }
      } catch {
        // Ignore seek errors if not yet loaded
      }
    }
  }

  async restart(startOffsetSec = 1.0) {
    this.seekTo(startOffsetSec);
    this.running = true;
    if (!this.usingFallback) {
      try {
        await this.audio.play();
      } catch {
        this.usingFallback = true;
      }
    }
  }

  update(speedMultiplier = 1) {
    if (!this.running) return this.t;
    const now = performance.now();
    const dt = Math.min((now - this._lastWallMs) / 1000, 0.1);
    this._lastWallMs = now;

    if (!this.usingFallback && !this.audio.paused && !this.audio.ended && this.audio.readyState >= 2) {
      const audioT = this.audio.currentTime;
      if (this._seekTarget !== null) {
        if (Math.abs(audioT - this._seekTarget) < 0.25) {
          this._seekTarget = null;
        } else {
          this.t += dt * speedMultiplier;
          return this.t;
        }
      }
      const audioAdvanced = Math.abs(audioT - this._lastAudioT) > 0.001;
      this._lastAudioT = audioT;
      if (audioAdvanced && (Math.abs(this.t - audioT) > 0.08 || this.t > audioT)) {
        this.t = audioT;
      } else {
        this.t += dt * speedMultiplier;
      }
    } else {
      this.t += dt * speedMultiplier;
    }

    return this.t;
  }
}

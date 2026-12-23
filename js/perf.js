/**
 * Performance & Sync Debug Manager
 * - Auto-samples frame time to pick 'low' | 'medium' | 'high'
 * - Respects prefers-reduced-motion
 * - Powers hidden 5-tap Sync Debug overlay (FPS, tier, t, beat, cue, counts)
 */
export class PerfManager {
  constructor() {
    this.tier = 'high';
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.debugVisible = false;
    this.fps = 60;

    this._frameCount = 0;
    this._lastFpsTime = performance.now();
    this._sampleFrames = [];
    this._samplingDone = false;
    this._tapCount = 0;
    this._lastTapTime = 0;
    this._sensingLabel = '--';
    this._syncInfo = { t: 0, beat: 0, activeCue: 'idle' };
    this._counts = { decorItems: 0, quads: 0, panels: 0 };

    this._overlayEl = document.getElementById('debug-overlay');
    this._fpsEl = document.getElementById('debug-fps');
    this._tierEl = document.getElementById('debug-tier');
    this._sensingEl = document.getElementById('debug-sensing');
    this._syncEl = document.getElementById('debug-sync');
    this._countsEl = document.getElementById('debug-counts');

    const tapZone = document.getElementById('fps-tap-zone');
    if (tapZone) {
      tapZone.addEventListener('click', () => this._onDebugTap());
    }

    const mem = navigator.deviceMemory || 4;
    const cores = navigator.hardwareConcurrency || 4;
    if (mem <= 2 || cores <= 4) {
      this.tier = 'medium';
    }
    this._updateDebugText();
  }

  _onDebugTap() {
    const now = performance.now();
    if (now - this._lastTapTime > 1200) {
      this._tapCount = 0;
    }
    this._lastTapTime = now;
    this._tapCount++;
    if (this._tapCount >= 5) {
      this._tapCount = 0;
      this.debugVisible = !this.debugVisible;
      this._overlayEl?.classList.toggle('hidden', !this.debugVisible);
      this._updateDebugText();
    }
  }

  setSensingLabel(label) {
    this._sensingLabel = label;
    this._updateDebugText();
  }

  setSyncDebug(syncInfo, counts) {
    if (syncInfo) this._syncInfo = syncInfo;
    if (counts) this._counts = counts;
    if (this.debugVisible) this._updateDebugText();
  }

  recordFrame(dtMs) {
    this._frameCount++;
    const now = performance.now();

    if (!this._samplingDone && dtMs > 0 && dtMs < 250) {
      this._sampleFrames.push(dtMs);
      if (this._sampleFrames.length >= 24) {
        const avg = this._sampleFrames.reduce((a, b) => a + b, 0) / this._sampleFrames.length;
        if (avg > 34) this.tier = 'low';
        else if (avg > 21) this.tier = 'medium';
        else this.tier = 'high';
        this._samplingDone = true;
        this._updateDebugText();
      }
    }

    if (now - this._lastFpsTime >= 500) {
      this.fps = Math.round((this._frameCount * 1000) / (now - this._lastFpsTime));
      this._frameCount = 0;
      this._lastFpsTime = now;
      if (this.debugVisible) this._updateDebugText();
    }
  }

  getMaxTextureSize() {
    return this.tier === 'low' ? 512 : 1024;
  }

  allowParticles() {
    return this.tier !== 'low' && !this.reducedMotion;
  }

  allowContactShadow() {
    return this.tier !== 'low';
  }

  _updateDebugText() {
    if (!this._overlayEl) return;
    if (this._fpsEl) this._fpsEl.textContent = `FPS: ${this.fps}`;
    if (this._tierEl) this._tierEl.textContent = `Quality: ${this.tier}${this.reducedMotion ? ' (reduced)' : ''}`;
    if (this._sensingEl) this._sensingEl.textContent = `Sensing: ${this._sensingLabel}`;
    if (this._syncEl) {
      const { t = 0, beat = 0, activeCue = 'idle' } = this._syncInfo;
      this._syncEl.textContent = `t=${t.toFixed(2)}s | Beat ${beat} | ${activeCue}`;
    }
    if (this._countsEl) {
      const { decorItems = 0, quads = 0, panels = 0 } = this._counts;
      this._countsEl.textContent = `Decor:${decorItems} Quads:${quads} UI:${panels}`;
    }
  }
}

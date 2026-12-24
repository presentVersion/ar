/**
 * Web Audio API Interaction Sound Synthesizer (no external audio files needed)
 */
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setMuted(m) {
    this.muted = Boolean(m);
  }

  playTone(freq = 520, endFreq = 880, dur = 0.14, gainAmt = 0.08, type = 'sine') {
    const ctx = this._ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), ctx.currentTime + dur);
    gain.gain.setValueAtTime(gainAmt, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  playSelect() {
    this.playTone(460, 920, 0.12, 0.07, 'triangle');
  }

  playWave() {
    this.playTone(580, 1140, 0.18, 0.07, 'sine');
  }

  playReveal() {
    this.playTone(220, 660, 0.35, 0.09, 'sawtooth');
    setTimeout(() => this.playTone(440, 880, 0.3, 0.07, 'triangle'), 90);
  }

  playBurst() {
    this.playTone(320, 120, 0.25, 0.1, 'triangle');
  }

  playPalmPress() {
    this.playTone(620, 1280, 0.2, 0.09, 'sine');
  }
}

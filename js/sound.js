/**
 * Web Audio API Cinematic Interaction Sound Synthesizer
 * (zero external audio files needed — works offline & instantly on iOS/Android after tap)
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

  unlock() {
    this._ensure();
  }

  setMuted(m) {
    this.muted = Boolean(m);
  }

  playTone(freq = 520, endFreq = 880, dur = 0.14, gainAmt = 0.07, type = 'sine', delay = 0) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(36, endFreq), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainAmt, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  playNoiseSweep(fStart = 600, fEnd = 2800, dur = 0.45, gainAmt = 0.05) {
    const ctx = this._ensure();
    if (!ctx) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(fStart, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(fEnd, ctx.currentTime + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(gainAmt, ctx.currentTime + dur * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  /** Crisp magnetic latch click + soft sub thump when the watch cuffs snap onto the wrist */
  playWristLock() {
    this.playTone(180, 62, 0.14, 0.11, 'triangle');
    this.playTone(1480, 920, 0.06, 0.05, 'sine', 0.03);
  }

  /** Ethereal hologram projector ignition + silky curtain shimmer */
  playHologramOpen() {
    this.playNoiseSweep(420, 3200, 0.62, 0.055);
    this.playTone(220, 520, 0.55, 0.06, 'sine', 0.0);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.playTone(f, f * 1.02, 0.48, 0.038, 'triangle', 0.08 + i * 0.065);
    });
  }

  /** Fairy sparkle chime arpeggio for Butterfly_Flight */
  playFairySparkle() {
    [1046.5, 1318.5, 1568.0, 2093.0, 2637.0].forEach((f, i) => {
      this.playTone(f, f * 1.04, 0.24, 0.035, 'sine', i * 0.045);
    });
  }

  /** Silky curtain veil reveal whoosh + soft chord */
  playCurtainReveal() {
    this.playNoiseSweep(360, 2200, 0.7, 0.06);
    this.playTone(392, 523.25, 0.55, 0.045, 'triangle', 0.12);
    this.playTone(587.33, 783.99, 0.55, 0.035, 'sine', 0.18);
  }

  /** Warm crystalline heartbeat pulse */
  playHeartbeat() {
    this.playTone(110, 52, 0.18, 0.12, 'sine', 0);
    this.playTone(135, 58, 0.20, 0.09, 'sine', 0.24);
    this.playTone(698.46, 1046.5, 0.28, 0.035, 'triangle', 0.12);
  }

  /** Orbital metallic chime for Planet / Ribbon / Pedestal */
  playSelect() { this.playTone(480, 960, 0.14, 0.055, 'triangle'); }
  playWave() { this.playTone(620, 1240, 0.22, 0.055, 'sine'); }
  playReveal() { this.playHologramOpen(); }
  playBurst() { this.playTone(260, 88, 0.28, 0.09, 'triangle'); }
  playPalmPress() { this.playTone(640, 1320, 0.2, 0.06, 'sine'); }

  playForClip(clipName) {
    switch (clipName) {
      case 'Awakening': this.playHologramOpen(); break;
      case 'Banner_Reveal': this.playCurtainReveal(); break;
      case 'Butterfly_Flight': this.playFairySparkle(); break;
      case 'Heart_Reaction': this.playHeartbeat(); break;
      case 'Planetary_Alignment': this.playWave(); break;
      case 'Pedestal_Pulse': this.playBurst(); break;
      default: this.playSelect(); break;
    }
  }
}

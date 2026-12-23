/**
 * Text & Countdown Overlay Controller
 * - Countdown numerals: scale 1.6 -> 1.0 (easeOutExpo, 0.35s), blur-to-sharp (0.12s), beat flash
 * - Title: letter-by-letter slide-up + opacity (35ms stagger, easeOutCubic)
 * - Tagline, date, venue, highlights: line-masked slide-up (0.5s each, 0.2s apart)
 */
export class TextController {
  constructor(eventConfig, countdownConfig) {
    this.event = eventConfig || {};
    this.countdown = countdownConfig || { from: 3, targetISO: null };

    this.countdownWrap = document.getElementById('countdown-display');
    this.countdownNum = document.getElementById('countdown-num');

    this.overlay = document.getElementById('event-text-overlay');
    this._lines = Array.from(this.overlay?.querySelectorAll('.text-line') || []);
    this._titleLetters = [];
    this._lastBeatNum = null;

    this._populate();
  }

  _populate() {
    const org = document.getElementById('reveal-organizer');
    const title = document.getElementById('reveal-title');
    const tagline = document.getElementById('reveal-tagline');
    const meta = document.getElementById('reveal-meta');
    const highlights = document.getElementById('reveal-highlights');
    const cta = document.getElementById('reveal-cta');

    if (org) org.textContent = this.event.organizer || "Coders' Club, GPREC";

    // Build letter-by-letter spans for event title
    if (title) {
      const name = this.event.name || 'UNVEIL';
      title.innerHTML = '';
      this._titleLetters = [...name].map((ch) => {
        const span = document.createElement('span');
        span.className = 'title-char';
        span.textContent = ch === ' ' ? '\u00A0' : ch;
        title.appendChild(span);
        return span;
      });
    }

    if (tagline) tagline.textContent = this.event.description || this.event.tagline || '';

    if (meta) {
      meta.innerHTML = '';
      const chips = [
        this.event.date ? `📅 ${this.event.date}` : null,
        this.event.time ? `⏰ ${this.event.time}` : null,
        this.event.venue ? `📍 ${this.event.venue}` : null,
      ].filter(Boolean);

      for (const text of chips) {
        const span = document.createElement('span');
        span.className = 'meta-chip';
        span.textContent = text;
        meta.appendChild(span);
      }
    }

    if (highlights) {
      highlights.innerHTML = '';
      for (const item of this.event.highlights || []) {
        const li = document.createElement('li');
        li.textContent = item;
        highlights.appendChild(li);
      }
    }

    if (cta && this.event.ctaLabel) {
      cta.textContent = this.event.ctaLabel;
      cta.href = this.event.ctaUrl || '#';
      cta.classList.remove('hidden');
    }
  }

  getCountdownTotal() {
    if (this.countdown.targetISO) {
      const targetMs = Date.parse(this.countdown.targetISO);
      if (!Number.isNaN(targetMs)) {
        const diffSec = Math.ceil((targetMs - Date.now()) / 1000);
        if (diffSec > 0 && diffSec <= 10) return diffSec;
      }
    }
    return Math.max(1, Number(this.countdown.from) || 3);
  }

  showCountdownStep(stepValue) {
    if (!this.countdownWrap || !this.countdownNum) return;
    this.countdownWrap.classList.remove('hidden');
    if (this._lastBeatNum !== stepValue) {
      this._lastBeatNum = stepValue;
      this.countdownNum.textContent = String(stepValue);
      this.countdownNum.classList.remove('pop');
      void this.countdownNum.offsetWidth;
      this.countdownNum.classList.add('pop');
    }
  }

  hideCountdown() {
    this._lastBeatNum = null;
    this.countdownWrap?.classList.add('hidden');
  }

  showEventText(stagger = true) {
    if (!this.overlay) return;
    this.overlay.classList.remove('hidden');

    // Letter-by-letter 35ms stagger on title
    this._titleLetters.forEach((span, i) => {
      if (stagger) {
        setTimeout(() => span.classList.add('in'), i * 35);
      } else {
        span.classList.add('in');
      }
    });

    // Line-masked slide-up (0.2s apart)
    this._lines.forEach((el, idx) => {
      if (stagger) {
        setTimeout(() => el.classList.add('in'), idx * 200);
      } else {
        el.classList.add('in');
      }
    });
  }

  hideEventText() {
    if (!this.overlay) return;
    this.overlay.classList.add('hidden');
    for (const span of this._titleLetters) span.classList.remove('in');
    for (const el of this._lines) el.classList.remove('in');
  }
}

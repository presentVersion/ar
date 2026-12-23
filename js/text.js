/**
 * Text, Countdown & On-Demand Event Details Bottom Sheet Controller
 */
export class TextController {
  constructor(eventConfig, countdownConfig) {
    this.event = eventConfig || {};
    this.countdown = countdownConfig || { from: 3, targetISO: null };

    this.countdownWrap = document.getElementById('countdown-display');
    this.countdownNum = document.getElementById('countdown-num');

    this.sheet = document.getElementById('details-sheet');
    this.backdrop = document.getElementById('details-backdrop');
    this._lastBeatNum = null;

    this._populateSheet();
    document.getElementById('sheet-close')?.addEventListener('click', () => this.closeSheet());
    this.backdrop?.addEventListener('click', () => this.closeSheet());
  }

  _populateSheet() {
    const org = document.getElementById('sheet-organizer');
    const title = document.getElementById('sheet-title');
    const tagline = document.getElementById('sheet-tagline');
    const meta = document.getElementById('sheet-meta');
    const highlights = document.getElementById('sheet-highlights');
    const cta = document.getElementById('sheet-cta');

    if (org) org.textContent = this.event.organizer || "Coders' Club, GPREC";
    if (title) title.textContent = this.event.name || 'UNVEIL';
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

  openSheet() {
    this.sheet?.classList.remove('hidden');
    this.backdrop?.classList.remove('hidden');
  }

  closeSheet() {
    this.sheet?.classList.add('hidden');
    this.backdrop?.classList.add('hidden');
  }

  toggleSheet() {
    if (this.sheet?.classList.contains('hidden')) this.openSheet();
    else this.closeSheet();
  }
}

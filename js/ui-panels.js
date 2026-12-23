import { easings } from './easing.js';

/**
 * Floating Y2K Laptop-Style UI Panels
 * - Pooled DOM windows capped at 4 (high) / 3 (medium) / 2 (low)
 * - CSS transform positioning (translate3d, rotate, scale)
 * - Pixel cursor glides between visible panels every ~4.5s
 * - Tapping a panel plays a crisp 0.97 -> 1.0 click animation
 */
export class FloatingUIPanels {
  constructor(containerEl, uiConfig, eventConfig, budgetMgr) {
    this.container = containerEl;
    this.uiConfig = uiConfig || { panels: [] };
    this.eventConfig = eventConfig || {};
    this.budgetMgr = budgetMgr;

    this._panels = [];
    this._cursorEl = null;
    this._dimmed = false;

    this._buildPool();
  }

  _formatCopy(str = '') {
    const ev = this.eventConfig.event || {};
    return str
      .replace('{EVENT_NAME}', ev.name || 'UNVEIL')
      .replace('{DATE}', ev.date || '30-02-2027')
      .replace('{VENUE}', ev.venue || 'Heaven');
  }

  _buildPool() {
    if (!this.container) return;
    this.container.innerHTML = '';

    for (const cfg of this.uiConfig.panels || []) {
      const el = document.createElement('div');
      el.className = `y2k-panel y2k-panel-${cfg.type || 'system'} hidden`;

      const bar = document.createElement('div');
      bar.className = 'y2k-panel-bar';
      bar.innerHTML = `<span class="y2k-panel-title">${cfg.title || 'APP.EXE'}</span><span class="y2k-panel-dots"><i></i><i></i><i></i></span>`;
      el.appendChild(bar);

      const body = document.createElement('div');
      body.className = 'y2k-panel-body';

      if (cfg.type === 'system') {
        body.innerHTML = `
          <div>${this._formatCopy(cfg.body)}</div>
          <div class="y2k-prog-track"><div class="y2k-prog-fill" style="width:${cfg.progress || 80}%"></div></div>
        `;
      } else if (cfg.type === 'browser') {
        body.innerHTML = `
          <div class="y2k-url-bar">${cfg.url || 'https://unveil.gprec.club'}</div>
          <div>${this._formatCopy(cfg.body)}</div>
        `;
      } else if (cfg.type === 'code') {
        body.innerHTML = `<code>${this._formatCopy(cfg.body)}<span class="y2k-cursor-blink">_</span></code>`;
      } else if (cfg.type === 'swatch') {
        const dots = (cfg.swatches || ['#ff3ea5', '#b8ff3b', '#38e8ff'])
          .map((c) => `<span class="y2k-swatch" style="background:${c}"></span>`)
          .join('');
        body.innerHTML = `<div class="y2k-swatch-row">${dots}</div>`;
      }

      el.appendChild(body);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        el.classList.remove('clicked');
        void el.offsetWidth;
        el.classList.add('clicked');
      });

      this.container.appendChild(el);
      this._panels.push({ cfg, el, active: false });
    }

    // Pixel cursor arrow
    this._cursorEl = document.createElement('div');
    this._cursorEl.className = 'y2k-pixel-cursor hidden';
    this._cursorEl.textContent = '➤';
    this.container.appendChild(this._cursorEl);

    this.applyCaps();
  }

  applyCaps() {
    const caps = this.budgetMgr.getCaps();
    let count = 0;
    this._panels.forEach((p, idx) => {
      p.allowed = idx < caps.panels;
      if (!p.allowed) p.el.classList.add('hidden');
      else count++;
    });
    this.budgetMgr.setCounts({ panels: count });
  }

  setDimmed(dim) {
    this._dimmed = dim;
    this.container?.classList.toggle('dimmed', dim);
  }

  reset() {
    this.setDimmed(false);
    for (const p of this._panels) {
      p.el.classList.add('hidden');
      p.el.style.willChange = 'auto';
    }
    this._cursorEl?.classList.add('hidden');
  }

  update(t, isIdle, cues = {}) {
    if (!this.container) return;
    if (isIdle) {
      this.container.classList.add('hidden');
      return;
    }
    this.container.classList.remove('hidden');

    const visiblePanels = [];
    const vw = window.innerWidth || 400;

    for (const p of this._panels) {
      const appearT = cues[p.cfg.cue] ?? 1.0;
      if (!p.allowed || t < appearT) {
        p.el.classList.add('hidden');
        p.el.style.willChange = 'auto';
        continue;
      }

      p.el.classList.remove('hidden');
      p.el.style.willChange = 'transform, opacity';

      const age = t - appearT;
      const enterP = Math.min(1, age / 0.5);
      const scale = enterP < 1 ? 0.6 + 0.4 * easings.easeOutBack(enterP, 1.4) : 1;

      const xPx = ((p.cfg.pos?.x ?? 12) / 100) * vw;
      const yBase = p.cfg.pos?.y ?? 100;
      const bob = Math.sin(t * Math.PI * 2 * (p.cfg.hz || 0.2) + (p.cfg.phase || 0)) * (p.cfg.amp || 5);
      const rot = (p.cfg.rotDeg || 0) + Math.sin(t * 1.1 + (p.cfg.phase || 0)) * 1.5;

      p.el.style.opacity = String(Math.min(1, age / 0.25));
      p.el.style.transform = `translate3d(${xPx.toFixed(1)}px, ${(yBase + bob).toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      visiblePanels.push({ x: xPx + 40, y: yBase + bob + 24 });
    }

    // Pixel cursor hops between visible panels every 4.5s
    if (this._cursorEl && visiblePanels.length >= 2) {
      this._cursorEl.classList.remove('hidden');
      const idx = Math.floor(t / 4.5) % visiblePanels.length;
      const target = visiblePanels[idx];
      this._cursorEl.style.transform = `translate3d(${target.x.toFixed(1)}px, ${target.y.toFixed(1)}px, 0)`;
    } else {
      this._cursorEl?.classList.add('hidden');
    }
  }
}

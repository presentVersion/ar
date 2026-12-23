/**
 * Budget Manager (Anti-Crash Guardrails)
 * - Tracks rolling frame time; if avg > 22ms for 2s, steps down one quality tier permanently
 * - Enforces per-tier caps for decor, textured quads, glitter particles, and UI panels
 * - Tracks GPU resources for disposal when beats finish
 */
export const TIER_CAPS = {
  high:   { decorItems: 18, quads: 40, glitter: 120, panels: 4, particles: 300 },
  medium: { decorItems: 12, quads: 24, glitter: 60,  panels: 3, particles: 160 },
  low:    { decorItems: 6,  quads: 12, glitter: 24,  panels: 2, particles: 0 },
};

export class BudgetManager {
  constructor(perfMgr) {
    this.perfMgr = perfMgr;
    this._overBudgetMs = 0;
    this._onTierDowngrade = null;
    this._resources = new Set();
    this.counts = {
      decorItems: 0,
      quads: 0,
      glitter: 0,
      panels: 0,
    };
  }

  onDowngrade(cb) {
    this._onTierDowngrade = cb;
  }

  getCaps() {
    return TIER_CAPS[this.perfMgr.tier] || TIER_CAPS.medium;
  }

  recordFrame(dtMs) {
    if (dtMs <= 0 || dtMs > 250) return;

    if (dtMs > 22) {
      this._overBudgetMs += dtMs;
      if (this._overBudgetMs >= 2000) {
        this._overBudgetMs = 0;
        this._stepDown();
      }
    } else {
      this._overBudgetMs = Math.max(0, this._overBudgetMs - dtMs * 0.5);
    }
  }

  _stepDown() {
    const current = this.perfMgr.tier;
    let next = current;
    if (current === 'high') next = 'medium';
    else if (current === 'medium') next = 'low';

    if (next !== current) {
      this.perfMgr.tier = next;
      this.perfMgr._updateDebugText?.();
      this._onTierDowngrade?.(next, this.getCaps());
    }
  }

  setCounts(partial) {
    Object.assign(this.counts, partial);
  }

  trackResource(res) {
    if (res && typeof res.dispose === 'function') {
      this._resources.add(res);
    }
    return res;
  }

  disposeResource(res) {
    if (res && typeof res.dispose === 'function') {
      res.dispose();
      this._resources.delete(res);
    }
  }

  disposeAll() {
    for (const res of this._resources) {
      res.dispose();
    }
    this._resources.clear();
  }
}

/**
 * Easing Functions & Cubic-Bezier Helper
 */
export const easings = {
  linear: (t) => t,

  easeInQuad: (t) => t * t,

  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),

  easeInOutCubic: (t) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,

  easeOutExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),

  easeOutBack: (t, overshoot = 1.55) => {
    const c1 = Math.max(1.2, Math.min(1.7, overshoot));
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },

  easeOutElastic: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
};

export function cubicBezier(x1, y1, x2, y2) {
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // Newton-Raphson solve for u given x(u) = t
    let u = t;
    for (let i = 0; i < 6; i++) {
      const inv = 1 - u;
      const x = 3 * inv * inv * u * x1 + 3 * inv * u * u * x2 + u * u * u;
      const dx =
        3 * inv * inv * x1 +
        6 * inv * u * (x2 - x1) +
        3 * u * u * (1 - x2);
      if (Math.abs(dx) < 1e-5) break;
      u = Math.max(0, Math.min(1, u - (x - t) / dx));
    }
    const inv = 1 - u;
    return 3 * inv * inv * u * y1 + 3 * inv * u * u * y2 + u * u * u;
  };
}

export function getEasing(name) {
  if (!name) return easings.linear;
  if (easings[name]) return easings[name];
  const match = /^cubic-bezier\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(name);
  if (match) {
    return cubicBezier(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]));
  }
  return easings.linear;
}

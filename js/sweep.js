/**
 * Vanilla sweepPage-inspired 4-color liquid glass radial wave transition.
 * Inspired by https://liquidglass.onemorethink.dev/docs/sweep
 * - Expands a blurred 4-color ring from (x, y) (the closed palm's coordinates)
 * - Respects prefers-reduced-motion (falls back to immediate navigation)
 */
const DEFAULT_COLORS = ['#4c1d95', '#8b5cf6', '#60cfff', '#f5d0fe'];

export function sweepNavigate({ x, y, url, colors = DEFAULT_COLORS, durationMs = 950 }) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    window.location.href = url;
    return false;
  }

  const cx = Number.isFinite(x) ? x : window.innerWidth / 2;
  const cy = Number.isFinite(y) ? y : window.innerHeight / 2;
  const maxR = Math.hypot(
    Math.max(cx, window.innerWidth - cx),
    Math.max(cy, window.innerHeight - cy)
  );
  const size = maxR * 2.3;

  const overlay = document.createElement('div');
  overlay.className = 'sweep-overlay';
  overlay.style.setProperty('--sx', `${cx}px`);
  overlay.style.setProperty('--sy', `${cy}px`);
  overlay.style.setProperty('--sr', `${size}px`);
  overlay.style.setProperty('--c0', colors[0]);
  overlay.style.setProperty('--c1', colors[1]);
  overlay.style.setProperty('--c2', colors[2]);
  overlay.style.setProperty('--c3', colors[3]);
  overlay.style.setProperty('--sdur', `${durationMs}ms`);

  const ring = document.createElement('div');
  ring.className = 'sweep-ring';
  overlay.appendChild(ring);

  const core = document.createElement('div');
  core.className = 'sweep-core';
  overlay.appendChild(core);

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('active'));

  setTimeout(() => {
    const targetUrl = new URL(url, window.location.href).href;
    window.location.assign(targetUrl);
  }, durationMs - 140);

  return true;
}

import { HandTrackingController } from './hand-tracking.js';
import { SoundFX } from './sound.js';

async function loadConfig() {
  const res = await fetch('config/event.json');
  if (!res.ok) throw new Error(`Failed to load config/event.json (${res.status})`);
  return res.json();
}

function populateSheet(event = {}) {
  const org = document.getElementById('sheet-organizer');
  const title = document.getElementById('sheet-title');
  const tagline = document.getElementById('sheet-tagline');
  const meta = document.getElementById('sheet-meta');
  const highlights = document.getElementById('sheet-highlights');
  const cta = document.getElementById('sheet-cta');

  if (org) org.textContent = event.organizer || "Coders' Club, GPREC";
  if (title) title.textContent = event.name || 'UNVEIL';
  if (tagline) tagline.textContent = event.tagline || 'Everyone starts as a draft.';

  if (meta) {
    meta.innerHTML = '';
    [
      event.date ? `📅 ${event.date}` : null,
      event.time ? `⏰ ${event.time}` : null,
      event.venue ? `📍 ${event.venue}` : null,
    ].filter(Boolean).forEach((t) => {
      const chip = document.createElement('span');
      chip.className = 'meta-chip';
      chip.textContent = t;
      meta.appendChild(chip);
    });
  }

  if (highlights) {
    highlights.innerHTML = '';
    (event.highlights || []).forEach((h) => {
      const li = document.createElement('li');
      li.textContent = h;
      highlights.appendChild(li);
    });
  }

  if (cta && event.ctaLabel) {
    cta.textContent = event.ctaLabel;
    cta.href = event.ctaUrl || '#';
    cta.classList.remove('hidden');
  }
}

async function bootstrap() {
  let config;
  try {
    config = await loadConfig();
  } catch (err) {
    console.error(err);
    return;
  }

  populateSheet(config.event);

  const mv = document.getElementById('mv');
  const mvArBtn = document.getElementById('mv-ar-btn');
  const arStatusPill = document.getElementById('ar-status-pill');
  const arOverlay = document.getElementById('ar-dom-overlay');
  const bottomBar = document.getElementById('bottom-bar');
  const sheet = document.getElementById('details-sheet');
  const backdrop = document.getElementById('details-backdrop');
  const handPanel = document.getElementById('hand-panel');
  const playBtn = document.getElementById('btn-play');
  const muteBtn = document.getElementById('mute-btn');

  const soundFX = new SoundFX();

  const openSheet = () => { sheet?.classList.remove('hidden'); backdrop?.classList.remove('hidden'); };
  const closeSheet = () => { sheet?.classList.add('hidden'); backdrop?.classList.add('hidden'); };
  const toggleSheet = () => (sheet?.classList.contains('hidden') ? openSheet() : closeSheet());

  document.getElementById('btn-details')?.addEventListener('click', openSheet);
  document.getElementById('ar-details')?.addEventListener('click', toggleSheet);
  document.getElementById('sheet-close')?.addEventListener('click', closeSheet);
  backdrop?.addEventListener('click', closeSheet);

  // Trigger GrandReveal clip then smoothly return to MasterFloat loop
  let revealTimer = null;
  function playGrandReveal() {
    if (!mv) return;
    soundFX.playReveal();
    clearTimeout(revealTimer);
    mv.animationName = 'GrandReveal';
    mv.currentTime = 0;
    mv.play({ repetitions: 1 });
    revealTimer = setTimeout(() => {
      mv.animationName = 'MasterFloat';
      mv.play();
    }, 2400);
  }

  document.getElementById('btn-reveal')?.addEventListener('click', playGrandReveal);

  let isPlaying = true;
  playBtn?.addEventListener('click', () => {
    if (!mv) return;
    isPlaying = !isPlaying;
    if (isPlaying) mv.play();
    else mv.pause();
    playBtn.textContent = isPlaying ? 'Pause' : 'Play';
    soundFX.playSelect();
  });

  muteBtn?.addEventListener('click', () => {
    const next = !soundFX.muted;
    soundFX.setMuted(next);
    muteBtn.textContent = next ? '🔇' : '🔊';
  });

  // Real MediaPipe Hand Tracking (opt-in webcam, stops automatically when AR starts)
  const handTracker = new HandTrackingController({
    onPalmTrigger: () => {
      soundFX.playPalmPress();
      playGrandReveal();
    },
  });

  document.getElementById('btn-hand-toggle')?.addEventListener('click', async () => {
    if (handTracker.active) {
      handTracker.stop();
      handPanel?.classList.add('hidden');
    } else {
      handPanel?.classList.remove('hidden');
      await handTracker.start();
    }
  });
  document.getElementById('hand-close')?.addEventListener('click', () => {
    handTracker.stop();
    handPanel?.classList.add('hidden');
  });
  document.getElementById('palm-button')?.addEventListener('click', playGrandReveal);

  // Honest AR support check (never prematurely locks out mobile WebXR / Scene Viewer / Quick Look)
  function updateARState() {
    if (!mv) return;
    const isSecure = window.isSecureContext;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isAndroid = /Android/i.test(navigator.userAgent);

    if (mv.canActivateAR) {
      arStatusPill?.classList.add('hidden');
      if (mvArBtn) { mvArBtn.disabled = false; mvArBtn.innerHTML = '<span>⌖</span> View in AR'; }
      return;
    }

    if (!isSecure) {
      if (arStatusPill) {
        arStatusPill.textContent = 'AR camera requires HTTPS (open your Vercel/Netlify link on phone).';
        arStatusPill.classList.remove('hidden');
      }
      if (mvArBtn) { mvArBtn.disabled = false; mvArBtn.innerHTML = '<span>⌖</span> View in AR (HTTPS)'; }
    } else if (isIOS || isAndroid) {
      arStatusPill?.classList.add('hidden');
      if (mvArBtn) {
        mvArBtn.disabled = false;
        mvArBtn.innerHTML = isIOS ? '<span>⌖</span> Open Quick Look AR' : '<span>⌖</span> View in AR';
      }
    } else {
      if (arStatusPill) {
        arStatusPill.textContent = 'AR not supported on this device — showing interactive 3D view.';
        arStatusPill.classList.remove('hidden');
      }
      if (mvArBtn) { mvArBtn.disabled = true; mvArBtn.textContent = 'AR not supported on this device'; }
    }
  }

  customElements.whenDefined('model-viewer').then(() => {
    mv?.addEventListener('load', () => {
      updateARState();
      setTimeout(updateARState, 250);
    });
    setTimeout(updateARState, 300);
    updateARState();
  });

  mvArBtn?.addEventListener('click', () => {
    handTracker.stop();
    handPanel?.classList.add('hidden');
    if (mv && typeof mv.activateAR === 'function') mv.activateAR();
  });

  mv?.addEventListener('ar-status', (ev) => {
    const s = ev.detail?.status;
    const inAR = s === 'session-started' || s === 'object-placed';
    arOverlay?.classList.toggle('hidden', !inAR);
    bottomBar?.classList.toggle('hidden', inAR);
    if (inAR) {
      handTracker.stop();
      handPanel?.classList.add('hidden');
    }
  });

  let scale = 1.0;
  const applyScale = (n) => {
    scale = Math.max(0.35, Math.min(2.5, n));
    if (mv) mv.scale = `${scale} ${scale} ${scale}`;
  };
  document.getElementById('ar-bigger')?.addEventListener('click', () => applyScale(scale + 0.2));
  document.getElementById('ar-smaller')?.addEventListener('click', () => applyScale(scale - 0.2));
  document.getElementById('ar-reset')?.addEventListener('click', () => {
    scale = 1.0;
    if (mv) {
      mv.scale = '1 1 1';
      mv.cameraOrbit = '0deg 78deg 4.2m';
      if (mv.canActivateAR && typeof mv.activateAR === 'function') mv.activateAR();
    }
  });
}

bootstrap();

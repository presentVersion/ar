import { ThreeAREngine } from './three-ar.js';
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

  const canvas = document.getElementById('ar-canvas');
  const bgWrap = document.getElementById('bg-wrap');
  const statusPill = document.getElementById('ar-status-pill');
  const arBtn = document.getElementById('btn-ar');
  const iosArLink = document.getElementById('ios-ar-link');
  const bottomBar = document.getElementById('bottom-bar');
  const arOverlay = document.getElementById('ar-dom-overlay');
  const handPanel = document.getElementById('hand-panel');
  const handToggle = document.getElementById('btn-hand-toggle');
  const sheet = document.getElementById('details-sheet');
  const backdrop = document.getElementById('details-backdrop');
  const playBtn = document.getElementById('btn-play');
  const muteBtn = document.getElementById('mute-btn');
  const holoBtn = document.getElementById('btn-holo');

  const soundFX = new SoundFX();

  function showStatus(msg, ms = 3200) {
    if (!statusPill) return;
    statusPill.textContent = msg;
    statusPill.classList.remove('hidden');
    if (ms > 0) setTimeout(() => statusPill.classList.add('hidden'), ms);
  }

  const openSheet = () => { sheet?.classList.remove('hidden'); backdrop?.classList.remove('hidden'); };
  const closeSheet = () => { sheet?.classList.add('hidden'); backdrop?.classList.add('hidden'); };
  const toggleSheet = () => (sheet?.classList.contains('hidden') ? openSheet() : closeSheet());

  document.getElementById('btn-details')?.addEventListener('click', openSheet);
  document.getElementById('ar-details')?.addEventListener('click', toggleSheet);
  document.getElementById('sheet-close')?.addEventListener('click', closeSheet);
  backdrop?.addEventListener('click', closeSheet);

  const engine = new ThreeAREngine(canvas, soundFX, {
    onLoaded: () => showStatus('Tap the 3D model to interact!', 2800),
    onStatus: (msg) => showStatus(msg, 2400),
    onARState: (state) => {
      if (state === 'scanning') {
        bgWrap?.classList.add('hidden');
        arBtn?.classList.add('hidden');
        bottomBar?.classList.add('hidden');
        arOverlay?.classList.remove('hidden');
        handToggle?.classList.add('hidden');
        showStatus('Move phone to scan floor, then tap reticle to place', 0);
      } else if (state === 'placed') {
        showStatus('Anchored! Walk around or tap model to trigger Reveal!', 3200);
      } else if (state === 'ended') {
        bgWrap?.classList.remove('hidden');
        arBtn?.classList.remove('hidden');
        bottomBar?.classList.remove('hidden');
        arOverlay?.classList.add('hidden');
        handToggle?.classList.remove('hidden');
        statusPill?.classList.add('hidden');
      }
    },
  });

  engine.start();
  await engine.loadModel('assets/models/unveil-master.glb');

  // Check real platform AR support
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const xrSupported = await engine.checkARSupport();

  if (isIOS) {
    arBtn?.classList.add('hidden');
    iosArLink?.classList.remove('hidden');
  } else if (!xrSupported) {
    if (arBtn) {
      arBtn.disabled = true;
      arBtn.textContent = 'AR not supported on this device';
    }
    showStatus('Interactive 3D mode (WebXR AR requires Android Chrome + HTTPS + ARCore)', 0);
  }

  // Real MediaPipe Hand Tracking (rear camera over 3D viewport, paused during WebXR AR)
  const handTracker = new HandTrackingController({
    onPalmTrigger: () => {
      soundFX.playPalmPress();
      engine.triggerReveal();
      showStatus('Hand pinch detected → GrandReveal!', 2400);
    },
  });

  handToggle?.addEventListener('click', async () => {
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
  document.getElementById('palm-button')?.addEventListener('click', () => engine.triggerReveal());

  // Enter Real WebXR AR
  arBtn?.addEventListener('click', async () => {
    handTracker.stop();
    handPanel?.classList.add('hidden');
    const res = await engine.startAR();
    if (!res.ok) showStatus(res.reason, 4200);
  });

  // Live AR dom-overlay controls (work INSIDE the active WebXR AR session!)
  document.getElementById('ar-back')?.addEventListener('click', () => engine.stopAR());
  document.getElementById('ar-reset')?.addEventListener('click', () => engine.resetPlacement());
  document.getElementById('ar-reveal')?.addEventListener('click', () => engine.triggerReveal());
  document.getElementById('ar-holo')?.addEventListener('click', () => engine.toggleHoloShader());
  document.getElementById('ar-bigger')?.addEventListener('click', () => engine.setScale(engine.scale + 0.2));
  document.getElementById('ar-smaller')?.addEventListener('click', () => engine.setScale(engine.scale - 0.2));

  // Normal 3D dock controls
  document.getElementById('btn-reveal')?.addEventListener('click', () => engine.triggerReveal());
  holoBtn?.addEventListener('click', () => {
    const active = engine.toggleHoloShader();
    holoBtn.textContent = active ? 'Original' : 'Holo GLSL';
  });
  playBtn?.addEventListener('click', () => {
    const playing = engine.togglePlay();
    playBtn.textContent = playing ? 'Pause' : 'Play';
  });
  muteBtn?.addEventListener('click', () => {
    const next = !soundFX.muted;
    soundFX.setMuted(next);
    muteBtn.textContent = next ? '🔇' : '🔊';
  });
}

bootstrap();

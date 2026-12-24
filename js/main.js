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

function launchSceneViewer(glbRelativeUrl) {
  const absoluteGlb = new URL(glbRelativeUrl, window.location.href).href;
  const fallback = encodeURIComponent(window.location.href);
  const title = encodeURIComponent('UNVEIL Exhibition Scene');
  const intentUrl =
    `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(absoluteGlb)}` +
    `&mode=ar_only&title=${title}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;` +
    `action=android.intent.action.VIEW;S.browser_fallback_url=${fallback};end;`;
  window.location.href = intentUrl;
}

async function bootstrap() {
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

  function showStatus(msg, ms = 3600) {
    if (!statusPill) return;
    statusPill.textContent = msg;
    statusPill.classList.remove('hidden');
    if (ms > 0) setTimeout(() => statusPill.classList.add('hidden'), ms);
  }

  const openSheet = () => { sheet?.classList.remove('hidden'); backdrop?.classList.remove('hidden'); };
  const closeSheet = () => { sheet?.classList.add('hidden'); backdrop?.classList.add('hidden'); };
  const toggleSheet = () => (sheet?.classList.contains('hidden') ? openSheet() : closeSheet());

  // 1. Attach UI & AR listeners IMMEDIATELY (never wait for 3.3 MB GLB download!)
  document.getElementById('btn-details')?.addEventListener('click', openSheet);
  document.getElementById('ar-details')?.addEventListener('click', toggleSheet);
  document.getElementById('sheet-close')?.addEventListener('click', closeSheet);
  backdrop?.addEventListener('click', closeSheet);

  const engine = new ThreeAREngine(canvas, soundFX, {
    onLoaded: () => showStatus('3D scene ready! Tap to interact or Enter Real AR.', 2800),
    onStatus: (msg) => showStatus(msg, 2400),
    onARState: (state) => {
      if (state === 'scanning') {
        bgWrap?.classList.add('hidden');
        arBtn?.classList.add('hidden');
        bottomBar?.classList.add('hidden');
        arOverlay?.classList.remove('hidden');
        handToggle?.classList.add('hidden');
        showStatus('Move phone slowly to scan floor, then tap reticle to place', 0);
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

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isAndroid = /Android/i.test(navigator.userAgent);

  // AR Button: tries WebXR first, falls back to Google Scene Viewer on Android
  arBtn?.addEventListener('click', async () => {
    handTracker.stop();
    handPanel?.classList.add('hidden');

    if (!window.isSecureContext) {
      showStatus('AR camera requires HTTPS — open the Vercel/Netlify HTTPS link.', 4500);
      return;
    }

    const xrOk = await engine.checkARSupport();
    if (xrOk) {
      const res = await engine.startAR();
      if (res.ok) return;
      if (isAndroid) {
        showStatus('Opening Google Scene Viewer AR…', 2500);
        launchSceneViewer('assets/models/unveil-master.glb');
        return;
      }
      showStatus(res.reason, 4200);
      return;
    }

    if (isAndroid) {
      showStatus('Opening Google Scene Viewer AR…', 2500);
      launchSceneViewer('assets/models/unveil-master.glb');
    } else {
      showStatus('AR not supported on this device (use Android Chrome or iPhone Safari).', 4000);
    }
  });

  // Live AR dom-overlay controls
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

  // Set iOS Quick Look / desktop status immediately
  if (isIOS) {
    arBtn?.classList.add('hidden');
    iosArLink?.classList.remove('hidden');
  } else if (!isAndroid) {
    engine.checkARSupport().then((ok) => {
      if (!ok && arBtn) {
        arBtn.disabled = true;
        arBtn.textContent = 'AR not supported on this device';
      }
    });
  }

  // Start render loop & load config + GLB asynchronously
  engine.start();
  showStatus('Loading 3D scene…', 0);
  try {
    const config = await loadConfig();
    populateSheet(config.event);
  } catch (err) {
    console.error(err);
  }
  try {
    await engine.loadModel('assets/models/unveil-master.glb');
  } catch (err) {
    console.error(err);
    showStatus('Failed to load 3D model.', 5000);
  }
}

bootstrap();

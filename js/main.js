import { PerfManager } from './perf.js';
import { BudgetManager } from './budget.js';
import { AudioClock } from './audio.js';
import { SceneManager } from './scene.js';
import { DotGridEffect } from './dots.js';
import { VeilReveal } from './veil.js';
import { PosterDisplay } from './poster.js';
import { ModelsManager } from './models.js';
import { ParticleBurst } from './particles.js';
import { DecorSystem } from './decor.js';
import { FloatingUIPanels } from './ui-panels.js';
import { TextController } from './text.js';
import { RevealTimeline } from './timeline.js';
import { ShowcaseUniverse } from './showcase.js';
import { HandTrackingController } from './hand-tracking.js';
import { SoundFX } from './sound.js';

async function loadJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return res.json();
}

function isWebGLAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

async function bootstrap() {
  let eventConfig, timelineConfig, decorConfig, uiConfig;
  try {
    [eventConfig, timelineConfig, decorConfig, uiConfig] = await Promise.all([
      loadJSON('config/event.json'),
      loadJSON('config/timeline.json'),
      loadJSON('config/decor.json'),
      loadJSON('config/ui.json'),
    ]);
  } catch (err) {
    console.error(err);
    return;
  }

  if (!isWebGLAvailable()) {
    document.getElementById('webgl-fallback')?.classList.remove('hidden');
    return;
  }

  // Views
  const introView = document.getElementById('intro-view');
  const showcaseView = document.getElementById('showcase-view');
  const arView = document.getElementById('ar-view');

  const introCanvas = document.getElementById('intro-canvas');
  const showcaseCanvas = document.getElementById('showcase-canvas');
  const idleScreen = document.getElementById('idle-screen');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const introActions = document.getElementById('intro-actions');
  const skipHint = document.getElementById('skip-hint');
  const statusToast = document.getElementById('status-toast');
  const scToast = document.getElementById('sc-toast');
  const shockwaveEl = document.getElementById('impact-shockwave');
  const floatingUiEl = document.getElementById('floating-ui-layer');
  const preloadWrap = document.getElementById('preload-bar-wrap');
  const preloadFill = document.getElementById('preload-fill');
  const preloadLabel = document.getElementById('preload-label');

  // <model-viewer> real AR elements
  const mv = document.getElementById('mv');
  const mvArBtn = document.getElementById('mv-ar-btn');
  const arModeBadge = document.getElementById('ar-mode-badge');
  const arDomOverlay = document.getElementById('ar-dom-overlay');
  const arUnsupportedBanner = document.getElementById('ar-unsupported-banner');
  const viewerFooter = document.getElementById('viewer-footer');

  // Hand tracking
  const handPanel = document.getElementById('hand-panel');

  const soundFX = new SoundFX();
  const perfMgr = new PerfManager();
  const budgetMgr = new BudgetManager(perfMgr);
  const audioClock = new AudioClock(timelineConfig.audio);
  const sceneMgr = new SceneManager(introCanvas, perfMgr);
  const textCtrl = new TextController(eventConfig.event, eventConfig.countdown);

  let scToastTimer = null;
  function showScToast(msg) {
    if (!scToast) return;
    scToast.textContent = msg;
    scToast.classList.remove('hidden');
    clearTimeout(scToastTimer);
    scToastTimer = setTimeout(() => scToast.classList.add('hidden'), 2600);
  }

  function showToast(msg, ms = 3600) {
    if (!statusToast) return;
    statusToast.textContent = msg;
    statusToast.classList.remove('hidden');
    setTimeout(() => statusToast.classList.add('hidden'), ms);
  }

  audioClock.onNoAudio((note) => showToast(`Audio fallback (${note}) — running on wall clock.`));

  // Intro 3D stage
  const dots = new DotGridEffect(sceneMgr.contentGroup);
  const veil = new VeilReveal(sceneMgr.contentGroup, eventConfig.palette);
  const poster = new PosterDisplay(sceneMgr.contentGroup, eventConfig.poster);
  const models = new ModelsManager(sceneMgr.contentGroup, sceneMgr.renderer, eventConfig.models);
  const particles = new ParticleBurst(sceneMgr.contentGroup, eventConfig.palette);
  const decor = new DecorSystem(sceneMgr.contentGroup, decorConfig, budgetMgr);
  const uiPanels = new FloatingUIPanels(floatingUiEl, uiConfig, eventConfig, budgetMgr);

  // Interactive 3D Exhibition Universe (lazy-loaded on enter)
  const showcase = new ShowcaseUniverse(showcaseCanvas, eventConfig, soundFX, {
    onInspect: (msg) => showScToast(msg),
  });

  // Real MediaPipe Hand Landmarker (opt-in webcam interaction, never runs in WebXR AR)
  const handTracker = new HandTrackingController({
    onPalmTrigger: (gesture) => {
      soundFX.playPalmPress();
      showcase.playStageReveal();
      showScToast(`Hand gesture (${gesture}) → Stage Reveal!`);
    },
  });

  budgetMgr.onDowngrade(() => {
    decor.applyCaps();
    uiPanels.applyCaps();
  });

  // Preload intro assets only (lazy-load showcase GLBs on open)
  let posterProg = 0, modelsProg = 0, decorProg = 0;
  const updatePreload = () => {
    const pct = Math.round((posterProg * 0.25 + modelsProg * 0.55 + decorProg * 0.2) * 100);
    if (preloadFill) preloadFill.style.width = `${pct}%`;
    if (preloadLabel) preloadLabel.textContent = pct >= 100 ? 'Ready!' : `Loading exhibition… ${pct}%`;
    if (pct >= 100) setTimeout(() => preloadWrap?.classList.add('done'), 400);
  };

  Promise.all([
    poster.load((p) => { posterProg = p; updatePreload(); }),
    models.loadAll((p) => { modelsProg = p; updatePreload(); }),
    decor.load(timelineConfig.cues).then(() => { decorProg = 1; updatePreload(); }),
  ]).then(() => sceneMgr.markDirty());

  const timeline = new RevealTimeline(timelineConfig, perfMgr.reducedMotion, {
    onResetVisuals: () => {
      dots.hide(); veil.hide(); poster.hide(); models.hideAll(); particles.hide();
      decor.reset(); uiPanels.reset(); textCtrl.hideCountdown();
      shockwaveEl?.classList.add('hidden');
      introActions?.classList.add('hidden');
      skipHint?.classList.remove('hidden');
    },
    onEnterIntro: () => {
      idleScreen?.classList.add('hidden');
      skipHint?.classList.remove('hidden');
    },
    onEnterScan: () => dots.start(),
    onCountdownHit: (num) => { dots.hide(); textCtrl.showCountdownStep(num); },
    onExitCountdown: () => textCtrl.hideCountdown(),
    onEnterVeil: () => { poster.setRevealProgress(0.25); veil.start(); },
    onExitVeil: () => veil.hide(),
    onEnterPoster: () => poster.show(),
    onEnterModels: () => { poster.setRevealProgress(1); models.startReveal(); },
    onEnterDrop: () => {
      if (!perfMgr.reducedMotion && shockwaveEl) {
        shockwaveEl.classList.remove('hidden');
        setTimeout(() => shockwaveEl.classList.add('hidden'), 460);
      }
    },
    onEnterFinale: () => {
      skipHint?.classList.add('hidden');
      introActions?.classList.remove('hidden');
      decor.triggerFinaleBounce();
      uiPanels.setDimmed(true);
      if (perfMgr.allowParticles()) particles.trigger(1.6);
    },
    onStateTick: (state, t) => {
      if (state.phase === 'SCAN') dots.setProgress(state.scanProgress);
      if (state.phase === 'VEIL') veil.update(state.veilSplit, t);
      if (state.phase === 'POSTER') poster.setRevealProgress(state.posterScale);
    },
  });

  introCanvas?.addEventListener('click', () => {
    if (timeline.isPlayingSequence()) {
      const nextT = timeline.getNextCueTime(audioClock.t);
      if (nextT !== null) {
        audioClock.seekTo(nextT);
        timeline.update(nextT);
        sceneMgr.markDirty();
      }
    }
  });

  sceneMgr.onFrame = (dt, dtMs) => {
    budgetMgr.recordFrame(dtMs);
    const t = audioClock.update(timeline.getSpeedMultiplier());
    timeline.update(t);
    decor.update(t, timeline.isIdle(), dt);
    uiPanels.update(t, timeline.isIdle(), timeline.cues);
    const pA = poster.update(dt);
    const mA = models.update(dt, perfMgr.reducedMotion);
    const ptA = particles.update(dt);
    perfMgr.setSyncDebug(timeline.getDebugInfo(t), budgetMgr.counts);
    return !timeline.isIdle() || pA || mA || ptA;
  };
  sceneMgr.startLoop();

  // ---- View Switching ----
  function showIntro() {
    handTracker.stop();
    handPanel?.classList.add('hidden');
    showcase.stop();
    showcaseView?.classList.add('hidden');
    arView?.classList.add('hidden');
    introView?.classList.remove('hidden');
    sceneMgr.startLoop();
  }

  async function openShowcase() {
    audioClock.pause();
    sceneMgr.stopLoop();
    introView?.classList.add('hidden');
    arView?.classList.add('hidden');
    showcaseView?.classList.remove('hidden');
    showcase.start();
    if (!showcase.loaded) {
      showScToast('Loading interactive 3D exhibition…');
      await showcase.loadAll();
      showScToast('Tap mascot parts or stage button to interact!');
    }
  }

  function openARView() {
    handTracker.stop();
    handPanel?.classList.add('hidden');
    audioClock.pause();
    sceneMgr.stopLoop();
    showcase.stop();
    introView?.classList.add('hidden');
    showcaseView?.classList.add('hidden');
    arView?.classList.remove('hidden');
    updateARSupportState();
    setTimeout(updateARSupportState, 300);
  }

  function updateARSupportState() {
    if (!mv) return;
    const isSecure = window.isSecureContext;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isAndroid = /Android/i.test(navigator.userAgent);

    if (mv.canActivateAR) {
      arUnsupportedBanner?.classList.add('hidden');
      if (mvArBtn) { mvArBtn.disabled = false; mvArBtn.textContent = 'View in AR'; }
      if (arModeBadge) arModeBadge.textContent = isIOS ? 'QUICK LOOK AR' : 'WEBXR AR READY';
      return;
    }

    if (!isSecure) {
      arUnsupportedBanner?.classList.remove('hidden');
      const s = arUnsupportedBanner?.querySelector('span');
      if (s) s.textContent = 'AR camera requires HTTPS (open the Vercel/Netlify/HTTPS link).';
      if (mvArBtn) { mvArBtn.disabled = false; mvArBtn.textContent = 'Open AR (Needs HTTPS)'; }
      if (arModeBadge) arModeBadge.textContent = 'HTTPS REQUIRED';
    } else if (isIOS || isAndroid) {
      arUnsupportedBanner?.classList.add('hidden');
      if (mvArBtn) {
        mvArBtn.disabled = false;
        mvArBtn.textContent = isIOS ? 'Open Quick Look AR' : 'Open AR Camera';
      }
      if (arModeBadge) arModeBadge.textContent = isIOS ? 'IOS QUICK LOOK' : 'ANDROID AR';
    } else {
      arUnsupportedBanner?.classList.remove('hidden');
      if (mvArBtn) { mvArBtn.disabled = true; mvArBtn.textContent = 'AR not supported on this device'; }
      if (arModeBadge) arModeBadge.textContent = '3D ORBIT ONLY';
    }
  }

  customElements.whenDefined('model-viewer').then(() => {
    mv?.addEventListener('load', () => { updateARSupportState(); setTimeout(updateARSupportState, 250); });
    setTimeout(updateARSupportState, 300);
    updateARSupportState();
  });

  mvArBtn?.addEventListener('click', () => {
    if (mv && typeof mv.activateAR === 'function') mv.activateAR();
  });

  mv?.addEventListener('ar-status', (ev) => {
    const status = ev.detail?.status;
    const inAR = status === 'session-started' || status === 'object-placed';
    arDomOverlay?.classList.toggle('hidden', !inAR);
    viewerFooter?.classList.toggle('hidden', inAR);
    if (arModeBadge) {
      if (status === 'object-placed') arModeBadge.textContent = 'ANCHORED IN AR';
      else if (status === 'session-started') arModeBadge.textContent = 'SCANNING FLOOR';
      else updateARSupportState();
    }
  });

  let currentScale = 1.0;
  function applyScale(next) {
    currentScale = Math.max(0.35, Math.min(2.5, next));
    if (mv) mv.scale = `${currentScale} ${currentScale} ${currentScale}`;
  }

  document.getElementById('ar-back')?.addEventListener('click', openShowcase);
  document.getElementById('ar-reset')?.addEventListener('click', () => {
    currentScale = 1.0;
    if (mv) {
      mv.scale = '1 1 1';
      mv.cameraOrbit = 'auto auto auto';
      if (mv.canActivateAR && typeof mv.activateAR === 'function') mv.activateAR();
    }
  });
  document.getElementById('ar-bigger')?.addEventListener('click', () => applyScale(currentScale + 0.2));
  document.getElementById('ar-smaller')?.addEventListener('click', () => applyScale(currentScale - 0.2));
  document.getElementById('ar-details')?.addEventListener('click', () => textCtrl.toggleSheet());

  // Navigation buttons
  startBtn?.addEventListener('click', async () => {
    startBtn.disabled = true;
    await audioClock.startFromTap(timeline.getStartOffset());
    timeline.start();
    sceneMgr.setAnimating(true);
    sceneMgr.markDirty();
  });
  muteBtn?.addEventListener('click', () => {
    const muted = audioClock.toggleMute();
    soundFX.setMuted(muted);
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-skip-intro')?.addEventListener('click', openShowcase);
  document.getElementById('idle-direct-3d')?.addEventListener('click', openShowcase);
  document.getElementById('btn-go-showcase')?.addEventListener('click', openShowcase);
  document.getElementById('btn-sc-back')?.addEventListener('click', showIntro);
  document.getElementById('idle-direct-ar')?.addEventListener('click', openARView);
  document.getElementById('btn-go-ar')?.addEventListener('click', openARView);
  document.getElementById('btn-sc-ar')?.addEventListener('click', openARView);
  document.getElementById('btn-back-showcase')?.addEventListener('click', openShowcase);

  document.getElementById('btn-intro-replay')?.addEventListener('click', async () => {
    timeline.replay();
    await audioClock.restart(timeline.getStartOffset());
    sceneMgr.markDirty();
  });

  // On-demand Event Details Bottom Sheet buttons
  document.getElementById('btn-intro-details')?.addEventListener('click', () => textCtrl.openSheet());
  document.getElementById('btn-sc-details')?.addEventListener('click', () => textCtrl.openSheet());
  document.getElementById('btn-viewer-details')?.addEventListener('click', () => textCtrl.openSheet());

  // Interactive 3D Showcase toolbar controls
  document.querySelectorAll('[data-mat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mat]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      showcase.setMaterialMode(btn.dataset.mat);
    });
  });

  document.getElementById('sc-reveal-btn')?.addEventListener('click', () => showcase.playStageReveal());
  document.getElementById('sc-wave-btn')?.addEventListener('click', () => {
    showcase.playClip('mascot:Wave', true);
    soundFX.playWave();
  });
  document.getElementById('sc-ripple-btn')?.addEventListener('click', () => {
    showcase.triggerRipple();
    soundFX.playSelect();
  });
  const playBtn = document.getElementById('sc-play-btn');
  playBtn?.addEventListener('click', () => {
    showcase.setPlaying(!showcase.playing);
    playBtn.textContent = showcase.playing ? 'Pause' : 'Play';
  });

  // Hand Tracking opt-in toggle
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
  document.getElementById('palm-button')?.addEventListener('click', () => {
    soundFX.playPalmPress();
    showcase.playStageReveal();
  });
}

bootstrap();

import { PerfManager } from './perf.js';
import { BudgetManager } from './budget.js';
import { AudioClock } from './audio.js';
import { CameraManager } from './camera.js';
import { SceneManager } from './scene.js';
import { SensingManager } from './sensing.js';
import { DotGridEffect } from './dots.js';
import { VeilReveal } from './veil.js';
import { PosterDisplay } from './poster.js';
import { ModelsManager } from './models.js';
import { ParticleBurst } from './particles.js';
import { DecorSystem } from './decor.js';
import { FloatingUIPanels } from './ui-panels.js';
import { TextController } from './text.js';
import { RevealTimeline } from './timeline.js';
import { InputController } from './input.js';

async function loadJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return res.json();
}

function applyTheme(config) {
  const root = document.documentElement.style;
  const p = config.palette || {};
  if (p.bg) root.setProperty('--bg', p.bg);
  if (p.accent) root.setProperty('--accent', p.accent);
  if (p.accentAlt) root.setProperty('--accent-alt', p.accentAlt);
  if (p.cyan) root.setProperty('--cyan', p.cyan);
  if (p.text) root.setProperty('--text', p.text);
  if (p.veil) root.setProperty('--veil', p.veil);

  const f = config.fonts || {};
  if (f.display) root.setProperty('--font-display', f.display);
  if (f.body) root.setProperty('--font-body', f.body);

  const hudOrg = document.getElementById('hud-organizer');
  if (hudOrg && config.event?.organizer) hudOrg.textContent = config.event.organizer.toUpperCase();

  const idleTitle = document.getElementById('idle-title');
  if (idleTitle && config.event?.name) idleTitle.textContent = config.event.name;

  const idleSub = document.getElementById('idle-sub');
  if (idleSub && config.event?.description) {
    idleSub.textContent = `${config.event.organizer || ''} • ${config.event.description}`;
  }
}

function showWebGLFallback(config) {
  const wrap = document.getElementById('webgl-fallback');
  const img = document.getElementById('fallback-poster-img');
  const meta = document.getElementById('fallback-event-meta');
  if (img && config.poster?.front) img.src = config.poster.front;
  if (meta && config.event) {
    meta.innerHTML = `
      <strong>${config.event.name}</strong> — ${config.event.organizer || ''}<br/>
      ${config.event.description || ''}<br/>
      📅 ${config.event.date || ''} &nbsp;|&nbsp; ⏰ ${config.event.time || ''} &nbsp;|&nbsp; 📍 ${config.event.venue || ''}
    `;
  }
  wrap?.classList.remove('hidden');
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

  applyTheme(eventConfig);

  if (!isWebGLAvailable()) {
    showWebGLFallback(eventConfig);
    return;
  }

  const canvas = document.getElementById('ar-canvas');
  const videoEl = document.getElementById('camera-feed');
  const idleScreen = document.getElementById('idle-screen');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const controlsBar = document.getElementById('controls-bar');
  const skipHint = document.getElementById('skip-hint');
  const sensingBadge = document.getElementById('sensing-badge');
  const statusToast = document.getElementById('status-toast');
  const promptPill = document.getElementById('prompt-pill');
  const shockwaveEl = document.getElementById('impact-shockwave');
  const floatingUiEl = document.getElementById('floating-ui-layer');
  const preloadWrap = document.getElementById('preload-bar-wrap');
  const preloadFill = document.getElementById('preload-fill');
  const preloadLabel = document.getElementById('preload-label');

  let promptTimer = null;
  function showPrompt(msg, ms = 2600) {
    if (!promptPill) return;
    promptPill.textContent = msg;
    promptPill.classList.remove('hidden');
    clearTimeout(promptTimer);
    promptTimer = setTimeout(() => promptPill.classList.add('hidden'), ms);
  }

  function showToast(msg, ms = 4200) {
    if (!statusToast) return;
    statusToast.textContent = msg;
    statusToast.classList.remove('hidden');
    setTimeout(() => statusToast.classList.add('hidden'), ms);
  }

  const perfMgr = new PerfManager();
  const budgetMgr = new BudgetManager(perfMgr);
  const audioClock = new AudioClock(timelineConfig.audio);
  const cameraMgr = new CameraManager(videoEl);
  const sceneMgr = new SceneManager(canvas, perfMgr);
  const sensingMgr = new SensingManager(sceneMgr, perfMgr);

  audioClock.onNoAudio((note) => showToast(`Audio fallback (${note}) — running on wall clock.`));

  const dots = new DotGridEffect(sceneMgr.contentGroup);
  const veil = new VeilReveal(sceneMgr.contentGroup, eventConfig.palette);
  const poster = new PosterDisplay(sceneMgr.contentGroup, eventConfig.poster);
  const models = new ModelsManager(sceneMgr.contentGroup, sceneMgr.renderer, eventConfig.models);
  const particles = new ParticleBurst(sceneMgr.contentGroup, eventConfig.palette);
  const decor = new DecorSystem(sceneMgr.contentGroup, decorConfig, budgetMgr);
  const uiPanels = new FloatingUIPanels(floatingUiEl, uiConfig, eventConfig, budgetMgr);
  const textCtrl = new TextController(eventConfig.event, eventConfig.countdown);

  budgetMgr.onDowngrade(() => {
    decor.applyCaps();
    uiPanels.applyCaps();
  });

  // Non-blocking asset preload with progress bar
  let posterProg = 0;
  let modelsProg = 0;
  let decorProg = 0;
  const updatePreload = () => {
    const pct = Math.round((posterProg * 0.25 + modelsProg * 0.55 + decorProg * 0.2) * 100);
    if (preloadFill) preloadFill.style.width = `${pct}%`;
    if (preloadLabel) preloadLabel.textContent = pct >= 100 ? 'Assets ready!' : `Loading 3D assets… ${pct}%`;
    if (pct >= 100) setTimeout(() => preloadWrap?.classList.add('done'), 500);
  };

  Promise.all([
    poster.load((p) => { posterProg = p; updatePreload(); }),
    models.loadAll((p) => { modelsProg = p; updatePreload(); }),
    decor.load(timelineConfig.cues).then(() => { decorProg = 1; updatePreload(); }),
  ]).then(() => sceneMgr.markDirty());

  const timeline = new RevealTimeline(timelineConfig, perfMgr.reducedMotion, {
    onResetVisuals: () => {
      dots.hide();
      veil.hide();
      poster.hide();
      models.hideAll();
      particles.hide();
      decor.reset();
      uiPanels.reset();
      textCtrl.hideCountdown();
      textCtrl.hideEventText();
      shockwaveEl?.classList.add('hidden');
      controlsBar?.classList.add('hidden');
      skipHint?.classList.remove('hidden');
    },
    onEnterCamera: () => {
      idleScreen?.classList.add('hidden');
      skipHint?.classList.remove('hidden');
      showPrompt('Move your phone slowly', 2000);
    },
    onEnterScan: () => {
      dots.start();
      showPrompt('Scanning space… Tap anywhere to skip', 2000);
    },
    onCountdownHit: (num) => {
      dots.hide();
      textCtrl.showCountdownStep(num);
    },
    onExitCountdown: () => {
      textCtrl.hideCountdown();
    },
    onEnterVeil: () => {
      poster.setRevealProgress(0.25);
      veil.start();
    },
    onExitVeil: () => {
      veil.hide();
    },
    onEnterPoster: () => {
      poster.show();
    },
    onEnterModels: () => {
      poster.setRevealProgress(1);
      models.startReveal();
    },
    onEnterText: () => {
      // Event details are now opened on demand via the Info button
    },
    onEnterDrop: () => {
      if (!perfMgr.reducedMotion && shockwaveEl) {
        shockwaveEl.classList.remove('hidden');
        setTimeout(() => shockwaveEl.classList.add('hidden'), 460);
      }
    },
    onEnterFinale: () => {
      skipHint?.classList.add('hidden');
      controlsBar?.classList.remove('hidden');
      decor.triggerFinaleBounce();
      uiPanels.setDimmed(true);
      if (perfMgr.allowParticles()) {
        particles.trigger(1.6);
      }
      showPrompt('Tap to place • Drag to move • Pinch to resize', 3500);
    },
    onStateTick: (state, t) => {
      if (videoEl) videoEl.style.opacity = String(state.cameraOpacity);
      if (state.phase === 'SCAN') dots.setProgress(state.scanProgress);
      if (state.phase === 'VEIL') veil.update(state.veilSplit, t);
      if (state.phase === 'POSTER') {
        poster.setRevealProgress(state.posterScale);
      }
    },
  });

  function beginRevealAfterDrop() {
    if (timeline.state.phase !== 'AWAITING_DROP') return;
    sceneMgr.stageRoot.visible = true;
    audioClock.startFromTap(timeline.getStartOffset());
    timeline.start();
    sceneMgr.setAnimating(true);
    sceneMgr.markDirty();
  }

  sensingMgr.onSelectPlace = () => {
    if (timeline.state.phase === 'AWAITING_DROP') {
      beginRevealAfterDrop();
    }
  };

  new InputController(canvas, sceneMgr, sensingMgr, timeline, audioClock, {
    onPrompt: (msg) => showPrompt(msg, 2200),
    onDropPlaced: () => beginRevealAfterDrop(),
  });

  // Pause audio & timeline when tab is hidden, resume in sync
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      audioClock.pause();
    } else if (!timeline.isIdle()) {
      audioClock.resume();
    }
  });

  // WebGL context lost / restore pauses & resumes audio
  canvas.addEventListener('webglcontextlost', () => audioClock.pause());
  canvas.addEventListener('webglcontextrestored', () => {
    if (!timeline.isIdle()) audioClock.resume();
  });

  // Main render loop driven by master clock t
  sceneMgr.onFrame = (dt, dtMs, xrFrame) => {
    sensingMgr.update(xrFrame, dt);
    budgetMgr.recordFrame(dtMs);

    const t = audioClock.update(timeline.getSpeedMultiplier());
    timeline.update(t);

    const isWaiting = timeline.isIdle() || timeline.state.phase === 'AWAITING_DROP';
    decor.setParallax(sensingMgr._currentOffset.x * 10, sensingMgr._currentOffset.y * 10);
    decor.update(t, isWaiting, dt);
    uiPanels.update(t, isWaiting, timeline.cues);

    const posterAnim = poster.update(dt);
    const modelsAnim = models.update(dt, perfMgr.reducedMotion);
    const particlesAnim = particles.update(dt);

    perfMgr.setSyncDebug(timeline.getDebugInfo(t), budgetMgr.counts);
    return !timeline.isIdle() || posterAnim || modelsAnim || particlesAnim;
  };
  sceneMgr.startLoop();

  // Single user tap unlocks WebXR / camera, audio, and DeviceOrientation, then enters SCAN & DROP
  startBtn?.addEventListener('click', async () => {
    startBtn.disabled = true;
    idleScreen?.classList.add('hidden');

    // 1. Try WebXR immersive-ar FIRST (do not lock rear camera with getUserMedia if WebXR is active)
    const senseRes = await sensingMgr.initAfterUserTap();
    if (sensingBadge) sensingBadge.textContent = senseRes.label;

    if (senseRes.tier !== 'webxr') {
      const camRes = await cameraMgr.start();
      if (camRes.ok) {
        document.getElementById('app')?.classList.add('camera-active');
      } else {
        showToast(camRes.reason);
      }
    }

    // Wait for user to scan floor/room and tap to drop before starting the reveal
    timeline.state.phase = 'AWAITING_DROP';
    sceneMgr.stageRoot.visible = false;
    sceneMgr.setAnimating(true);
    sceneMgr.markDirty();
    showPrompt(
      senseRes.tier === 'webxr'
        ? 'Scan floor until ring appears • Tap to drop 3D stage'
        : 'Point at floor & tap where you want to drop the 3D stage',
      5000
    );
  });

  // Mute / Unmute button
  muteBtn?.addEventListener('click', () => {
    const muted = audioClock.toggleMute();
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  // Bottom thumb-reachable buttons
  let isBig = false;
  const btnScaleLabel = document.getElementById('btn-scale-label');
  document.getElementById('btn-scale')?.addEventListener('click', () => {
    isBig = !isBig;
    sceneMgr.contentGroup.scale.setScalar(isBig ? 1.4 : 0.85);
    if (btnScaleLabel) btnScaleLabel.textContent = isBig ? 'Small' : 'Big';
    sceneMgr.markDirty();
  });

  document.getElementById('btn-rotate')?.addEventListener('click', () => {
    sceneMgr.contentGroup.rotation.y += Math.PI / 4;
    sceneMgr.markDirty();
  });

  const btnPosterLabel = document.getElementById('btn-poster-label');
  document.getElementById('btn-poster')?.addEventListener('click', () => {
    const next = !poster.userVisible;
    poster.setUserVisible(next);
    if (btnPosterLabel) btnPosterLabel.textContent = next ? 'Hide Poster' : 'Show Poster';
    sceneMgr.markDirty();
  });

  document.getElementById('btn-flip')?.addEventListener('click', () => {
    poster.toggleFlip();
    sceneMgr.markDirty();
  });

  let infoOpen = false;
  document.getElementById('btn-info')?.addEventListener('click', () => {
    infoOpen = !infoOpen;
    if (infoOpen) textCtrl.showEventText(!perfMgr.reducedMotion);
    else textCtrl.hideEventText();
  });

  document.getElementById('btn-replay')?.addEventListener('click', async () => {
    infoOpen = false;
    isBig = false;
    if (btnScaleLabel) btnScaleLabel.textContent = 'Big';
    sceneMgr.resetTransform();
    timeline.replay();
    await audioClock.restart(timeline.getStartOffset());
    sceneMgr.markDirty();
  });

  const mvModal = document.getElementById('mv-modal');
  document.getElementById('btn-native-ar')?.addEventListener('click', () => {
    mvModal?.classList.remove('hidden');
  });
  document.getElementById('mv-close')?.addEventListener('click', () => {
    mvModal?.classList.add('hidden');
  });
}

bootstrap();

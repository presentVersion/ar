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

  // View containers
  const introView = document.getElementById('intro-view');
  const arView = document.getElementById('ar-view');
  const introCanvas = document.getElementById('intro-canvas');
  const idleScreen = document.getElementById('idle-screen');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const introActions = document.getElementById('intro-actions');
  const skipHint = document.getElementById('skip-hint');
  const statusToast = document.getElementById('status-toast');
  const shockwaveEl = document.getElementById('impact-shockwave');
  const floatingUiEl = document.getElementById('floating-ui-layer');
  const preloadWrap = document.getElementById('preload-bar-wrap');
  const preloadFill = document.getElementById('preload-fill');
  const preloadLabel = document.getElementById('preload-label');

  // Real <model-viewer> elements
  const mv = document.getElementById('mv');
  const mvArBtn = document.getElementById('mv-ar-btn');
  const arModeBadge = document.getElementById('ar-mode-badge');
  const arDomOverlay = document.getElementById('ar-dom-overlay');
  const arUnsupportedBanner = document.getElementById('ar-unsupported-banner');
  const viewerFooter = document.getElementById('viewer-footer');
  const modelPicker = document.getElementById('model-picker');

  function showToast(msg, ms = 3800) {
    if (!statusToast) return;
    statusToast.textContent = msg;
    statusToast.classList.remove('hidden');
    setTimeout(() => statusToast.classList.add('hidden'), ms);
  }

  const perfMgr = new PerfManager();
  const budgetMgr = new BudgetManager(perfMgr);
  const audioClock = new AudioClock(timelineConfig.audio);
  const sceneMgr = new SceneManager(introCanvas, perfMgr);
  const textCtrl = new TextController(eventConfig.event, eventConfig.countdown);

  audioClock.onNoAudio((note) => showToast(`Audio fallback (${note}) — running on wall clock.`));

  const dots = new DotGridEffect(sceneMgr.contentGroup);
  const veil = new VeilReveal(sceneMgr.contentGroup, eventConfig.palette);
  const poster = new PosterDisplay(sceneMgr.contentGroup, eventConfig.poster);
  const models = new ModelsManager(sceneMgr.contentGroup, sceneMgr.renderer, eventConfig.models);
  const particles = new ParticleBurst(sceneMgr.contentGroup, eventConfig.palette);
  const decor = new DecorSystem(sceneMgr.contentGroup, decorConfig, budgetMgr);
  const uiPanels = new FloatingUIPanels(floatingUiEl, uiConfig, eventConfig, budgetMgr);

  budgetMgr.onDowngrade(() => {
    decor.applyCaps();
    uiPanels.applyCaps();
  });

  // Preload intro assets
  let posterProg = 0;
  let modelsProg = 0;
  let decorProg = 0;
  const updatePreload = () => {
    const pct = Math.round((posterProg * 0.25 + modelsProg * 0.55 + decorProg * 0.2) * 100);
    if (preloadFill) preloadFill.style.width = `${pct}%`;
    if (preloadLabel) preloadLabel.textContent = pct >= 100 ? 'Intro ready!' : `Loading intro assets… ${pct}%`;
    if (pct >= 100) setTimeout(() => preloadWrap?.classList.add('done'), 450);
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
      shockwaveEl?.classList.add('hidden');
      introActions?.classList.add('hidden');
      skipHint?.classList.remove('hidden');
    },
    onEnterIntro: () => {
      idleScreen?.classList.add('hidden');
      skipHint?.classList.remove('hidden');
    },
    onEnterScan: () => {
      dots.start();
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

  // Tap on intro canvas advances to next cue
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

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audioClock.pause();
    else if (!timeline.isIdle() && !introView?.classList.contains('hidden')) audioClock.resume();
  });

  sceneMgr.onFrame = (dt, dtMs) => {
    budgetMgr.recordFrame(dtMs);
    const t = audioClock.update(timeline.getSpeedMultiplier());
    timeline.update(t);
    decor.update(t, timeline.isIdle(), dt);
    uiPanels.update(t, timeline.isIdle(), timeline.cues);
    const posterAnim = poster.update(dt);
    const modelsAnim = models.update(dt, perfMgr.reducedMotion);
    const particlesAnim = particles.update(dt);
    perfMgr.setSyncDebug(timeline.getDebugInfo(t), budgetMgr.counts);
    return !timeline.isIdle() || posterAnim || modelsAnim || particlesAnim;
  };
  sceneMgr.startLoop();

  // Switch between Intro Page and Real <model-viewer> AR View
  function openARView() {
    audioClock.pause();
    sceneMgr.stopLoop();
    introView?.classList.add('hidden');
    arView?.classList.remove('hidden');
    updateARSupportState();
    setTimeout(updateARSupportState, 300);
  }

  function backToIntro() {
    arView?.classList.add('hidden');
    introView?.classList.remove('hidden');
    sceneMgr.startLoop();
  }

  function updateARSupportState() {
    if (!mv) return;
    const isSecure = window.isSecureContext;
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isAndroid = /Android/i.test(navigator.userAgent);
    const supported = Boolean(mv.canActivateAR);

    if (supported) {
      arUnsupportedBanner?.classList.add('hidden');
      if (mvArBtn) {
        mvArBtn.disabled = false;
        mvArBtn.innerHTML = '<span>⌖</span> View in AR';
      }
      if (arModeBadge) {
        arModeBadge.textContent = isIOS ? 'QUICK LOOK AR' : 'WEBXR AR READY';
      }
      return;
    }

    // Never permanently lock out mobile Scene Viewer / Quick Look before async check finishes
    if (!isSecure) {
      arUnsupportedBanner?.classList.remove('hidden');
      const span = arUnsupportedBanner?.querySelector('span');
      if (span) span.textContent = 'AR camera requires HTTPS (open the Vercel/Netlify/HTTPS link on your phone).';
      if (mvArBtn) {
        mvArBtn.disabled = false;
        mvArBtn.innerHTML = '<span>⌖</span> Open AR (Needs HTTPS)';
      }
      if (arModeBadge) arModeBadge.textContent = 'HTTPS REQUIRED';
    } else if (isIOS || isAndroid) {
      arUnsupportedBanner?.classList.add('hidden');
      if (mvArBtn) {
        mvArBtn.disabled = false;
        mvArBtn.innerHTML = isIOS ? '<span>⌖</span> Open Quick Look AR' : '<span>⌖</span> Open AR Camera';
      }
      if (arModeBadge) arModeBadge.textContent = isIOS ? 'IOS QUICK LOOK' : 'ANDROID AR';
    } else {
      arUnsupportedBanner?.classList.remove('hidden');
      if (mvArBtn) {
        mvArBtn.disabled = true;
        mvArBtn.textContent = 'AR not supported on this device';
      }
      if (arModeBadge) arModeBadge.textContent = '3D ORBIT ONLY';
    }
  }

  // Wait for <model-viewer> custom element & async WebXR capability check
  customElements.whenDefined('model-viewer').then(() => {
    mv?.addEventListener('load', () => {
      updateARSupportState();
      setTimeout(updateARSupportState, 250);
    });
    setTimeout(updateARSupportState, 300);
    updateARSupportState();
  });

  // Explicit click handler on View in AR slot button for reliable activation
  mvArBtn?.addEventListener('click', () => {
    if (mv && typeof mv.activateAR === 'function') {
      mv.activateAR();
    }
  });

  // Listen for real WebXR AR session state changes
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

  // Minimal AR overlay bar controls (inside WebXR dom-overlay)
  let currentScale = 1.0;
  function applyScale(next) {
    currentScale = Math.max(0.35, Math.min(2.5, next));
    if (mv) mv.scale = `${currentScale} ${currentScale} ${currentScale}`;
  }

  document.getElementById('ar-back')?.addEventListener('click', () => {
    backToIntro();
  });

  document.getElementById('ar-reset')?.addEventListener('click', () => {
    currentScale = 1.0;
    if (mv) {
      mv.scale = '1 1 1';
      mv.cameraOrbit = 'auto auto auto';
      if (typeof mv.activateAR === 'function' && mv.canActivateAR) {
        mv.activateAR();
      }
    }
  });

  document.getElementById('ar-bigger')?.addEventListener('click', () => {
    applyScale(currentScale + 0.2);
  });

  document.getElementById('ar-smaller')?.addEventListener('click', () => {
    applyScale(currentScale - 0.2);
  });

  document.getElementById('ar-details')?.addEventListener('click', () => textCtrl.toggleSheet());

  // Build model picker chips (each swaps both .glb for Android and .usdz for iPhone!)
  if (modelPicker && mv) {
    const allModels = [
      {
        name: eventConfig.arHero?.name || 'Full Stage',
        glb: eventConfig.arHero?.glb || 'assets/models/unveil-stage.glb',
        usdz: eventConfig.arHero?.usdz || 'assets/models/unveil-stage.usdz',
      },
      ...(eventConfig.models || []).map((m) => ({
        name: m.name,
        glb: m.file,
        usdz: m.usdz || m.file.replace(/\.glb$/i, '.usdz'),
      })),
    ];

    allModels.forEach((m, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `model-chip${idx === 0 ? ' active' : ''}`;
      btn.textContent = m.name;
      btn.addEventListener('click', () => {
        modelPicker.querySelectorAll('.model-chip').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        currentScale = 1.0;
        mv.scale = '1 1 1';
        mv.src = m.glb;
        mv.iosSrc = m.usdz;
      });
      modelPicker.appendChild(btn);
    });
  }

  // Intro buttons
  startBtn?.addEventListener('click', async () => {
    startBtn.disabled = true;
    await audioClock.startFromTap(timeline.getStartOffset());
    timeline.start();
    sceneMgr.setAnimating(true);
    sceneMgr.markDirty();
  });

  muteBtn?.addEventListener('click', () => {
    const muted = audioClock.toggleMute();
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-skip-intro')?.addEventListener('click', openARView);
  document.getElementById('idle-direct-ar')?.addEventListener('click', openARView);
  document.getElementById('btn-go-ar')?.addEventListener('click', openARView);
  document.getElementById('btn-back-intro')?.addEventListener('click', backToIntro);

  document.getElementById('btn-intro-replay')?.addEventListener('click', async () => {
    timeline.replay();
    await audioClock.restart(timeline.getStartOffset());
    sceneMgr.markDirty();
  });

  document.getElementById('btn-intro-details')?.addEventListener('click', () => textCtrl.openSheet());
  document.getElementById('btn-viewer-details')?.addEventListener('click', () => textCtrl.openSheet());
}

bootstrap();

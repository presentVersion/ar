import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * UNVEIL — Realistic 3D Spatial Wrist Projector
 * True parent-child Three.js scene graph:
 *   Scene
 *   └── wristAnchor (driven by MediaPipe multi-landmark pose: #0, #5, #9, #17)
 *       └── watchRoot (physical 3D watch body + wraparound curved strap + crown + lugs + projector lens)
 *           └── hologramAnchor (origin = projector lens, local Y = normal above watch face)
 *               ├── projectionBeam (volumetric cyan-violet cone)
 *               ├── emitterRings (subtle concentric optical rings)
 *               └── unveil-sculpture.glb (REAL GLB with AnimationMixer + Raycaster mesh interaction!)
 */
export class WristProjector {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 30);
    this.camera.position.set(0, 0, 2.2);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;

    // Realistic studio reflections for polished chrome watch & sculpture
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.scene.add(new THREE.HemisphereLight(0xf5f3ff, 0x160d2e, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x60cfff, 1.4);
    rim.position.set(-2, 1, -2);
    this.scene.add(rim);

    // ---- Scene Graph Hierarchy ----
    this.wristAnchor = new THREE.Group();
    this.wristAnchor.name = 'WristAnchor';
    this.wristAnchor.visible = false;
    this.scene.add(this.wristAnchor);

    this.watchRoot = new THREE.Group();
    this.watchRoot.name = 'WatchRoot';
    this.wristAnchor.add(this.watchRoot);

    this._buildPhysicalWatch();

    this.hologramAnchor = new THREE.Group();
    this.hologramAnchor.name = 'HologramAnchor';
    // Origin directly at the optical projector lens on the watch face
    this.hologramAnchor.position.set(0, 0.058, 0);
    this.hologramAnchor.visible = false;
    this.hologramAnchor.scale.setScalar(0.01);
    this.watchRoot.add(this.hologramAnchor);

    this._emitterRings = [];
    this._pulseT = 0;

    this._buildProjectionOptics();

    // Actual UNVEIL GLB loaded into hologramAnchor
    this.sculptureRoot = null;
    this.mixer = null;
    this.actions = {};
    this.interactiveMeshes = [];
    this.holoOpen = false;
    this.holoProgress = 0;

    // Smoothing & tracking-loss state
    this._targetPos = new THREE.Vector3(0, -0.15, 0);
    this._targetQuat = new THREE.Quaternion();
    this._targetScale = 1.0;
    this._lostFrames = 0;
    this._returnTimer = null;

    // Reusable temporaries (zero per-frame GC allocation)
    this._tmpX = new THREE.Vector3();
    this._tmpY = new THREE.Vector3();
    this._tmpZ = new THREE.Vector3();
    this._tmpOrthoX = new THREE.Vector3();
    this._tmpMat = new THREE.Matrix4();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._lastT = performance.now();
    this._running = false;

    this._loadSculpture();
    this._bindEvents();
  }

  _buildPhysicalWatch() {
    const chrome = new THREE.MeshStandardMaterial({ color: 0xeaf0ff, metalness: 0.97, roughness: 0.09 });
    const obsidian = new THREE.MeshStandardMaterial({ color: 0x100b22, metalness: 0.85, roughness: 0.25 });
    const ledMat = new THREE.MeshStandardMaterial({ color: 0xc4b5fd, emissive: 0x8b5cf6, emissiveIntensity: 1.4, metalness: 0.3, roughness: 0.15 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x60cfff, metalness: 0.25, roughness: 0.06, transparent: true, opacity: 0.32 });
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x60cfff, emissive: 0x60cfff, emissiveIntensity: 1.8, metalness: 0.4, roughness: 0.1 });

    // Subtle octagonal chamfered metallic case
    const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.052, 8), chrome);
    caseMesh.position.y = 0.026;
    this.watchRoot.add(caseMesh);

    // Dark obsidian-violet inner bezel
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.126, 0.055, 40), obsidian);
    inner.position.y = 0.027;
    this.watchRoot.add(inner);

    // Subtle illuminated violet LED ring inside face
    const led = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.006, 12, 48), ledMat);
    led.rotation.x = Math.PI / 2;
    led.position.y = 0.054;
    this.watchRoot.add(led);
    this._watchLed = led;

    // Central optical projector lens
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.012, 28), lensMat);
    lens.position.y = 0.056;
    this.watchRoot.add(lens);
    this._lens = lens;

    // Sapphire glass dome cover
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.122, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.28), glassMat);
    dome.position.y = -0.022;
    dome.scale.y = 0.65;
    this.watchRoot.add(dome);

    // Side crown & 2 precision machined side buttons
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.032, 16), chrome);
    crown.rotation.z = Math.PI / 2;
    crown.position.set(0.155, 0.028, 0);
    this.watchRoot.add(crown);

    const btnA = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, 0.028), obsidian);
    btnA.position.set(0.148, 0.028, 0.058);
    this.watchRoot.add(btnA);
    const btnB = btnA.clone();
    btnB.position.z = -0.058;
    this.watchRoot.add(btnB);

    // 4 precision lugs
    for (const [lx, lz] of [[-0.088, 0.132], [0.088, 0.132], [-0.088, -0.132], [0.088, -0.132]]) {
      const lug = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.03, 0.045), chrome);
      lug.position.set(lx, 0.022, lz);
      this.watchRoot.add(lug);
    }

    // Wraparound curved 3D watch strap following wrist curvature
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, 0.14),
      new THREE.Vector3(0, -0.04, 0.22),
      new THREE.Vector3(0, -0.17, 0.21),
      new THREE.Vector3(0, -0.27, 0.09),
      new THREE.Vector3(0, -0.29, -0.09),
      new THREE.Vector3(0, -0.17, -0.21),
      new THREE.Vector3(0, -0.04, -0.22),
      new THREE.Vector3(0, 0.02, -0.14),
    ]);
    const strapGeo = new THREE.TubeGeometry(strapCurve, 56, 0.042, 12, false);
    const sp = strapGeo.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      sp.setX(i, sp.getX(i) * 1.9); // Wide watch band profile
    }
    strapGeo.computeVertexNormals();
    const strap = new THREE.Mesh(strapGeo, obsidian);
    this.watchRoot.add(strap);

    // Magnetic chrome clasp at underside
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 0.07), chrome);
    clasp.position.set(0, -0.29, 0);
    this.watchRoot.add(clasp);
  }

  _buildProjectionOptics() {
    // Narrow volumetric projection cone emerging from lens
    const coneGeo = new THREE.ConeGeometry(0.24, 0.50, 36, 1, true);
    coneGeo.rotateX(Math.PI);
    coneGeo.translate(0, 0.25, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x60cfff,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.hologramAnchor.add(new THREE.Mesh(coneGeo, coneMat));

    // Subtle concentric optical rings above lens
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const [y, r] of [[0.03, 0.08], [0.10, 0.16]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.008, 40).rotateX(-Math.PI / 2), rMat);
      ring.position.y = y;
      this._emitterRings.push(ring);
      this.hologramAnchor.add(ring);
    }
  }

  async _loadSculpture() {
    try {
      const gltf = await new GLTFLoader().loadAsync('assets/models/unveil-sculpture.glb');
      this.sculptureRoot = gltf.scene;
      // Scale to miniature physical hologram size sitting neatly above the watch lens
      this.sculptureRoot.scale.setScalar(0.17);
      this.sculptureRoot.position.set(0, 0.18, 0);
      this.sculptureRoot.traverse((obj) => {
        if (obj.isMesh) {
          this.interactiveMeshes.push(obj);
        }
      });
      this.hologramAnchor.add(this.sculptureRoot);

      if (gltf.animations?.length) {
        this.mixer = new THREE.AnimationMixer(this.sculptureRoot);
        gltf.animations.forEach((clip) => {
          this.actions[clip.name] = this.mixer.clipAction(clip);
        });
        this.actions.Celestial_Waltz?.play();
      }
    } catch (err) {
      console.warn('Failed to load sculpture GLB into wrist projector:', err);
    }
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.holoOpen || !this.sculptureRoot) return;
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
      if (hits.length === 0) return;

      const name = hits[0].object.name || '';
      if (/wing|butterfly/i.test(name)) this.playClip('Butterfly_Flight');
      else if (/heart/i.test(name)) this.playClip('Heart_Reaction');
      else if (/planet/i.test(name)) this.playClip('Planetary_Alignment');
      else if (/ribbon/i.test(name)) this.playClip('Ribbon_Dance');
      else if (/pedestal/i.test(name)) this.playClip('Pedestal_Pulse');
      else if (/banner|typography/i.test(name)) this.playClip('Banner_Reveal');
      else this.callbacks.onHologramTap?.();
    });
    window.addEventListener('resize', () => this.resize());
  }

  playClip(clipName) {
    const act = this.actions[clipName];
    if (!act) return;
    clearTimeout(this._returnTimer);
    Object.values(this.actions).forEach((a) => a !== act && a.fadeOut(0.2));
    act.reset().setLoop(THREE.LoopOnce, 1);
    act.fadeIn(0.18).play();
    this.callbacks.onClip?.(clipName);
    this._returnTimer = setTimeout(() => {
      act.fadeOut(0.3);
      this.actions.Celestial_Waltz?.reset().fadeIn(0.3).play();
    }, 3600);
  }

  openHologram() {
    this.holoOpen = true;
    this.hologramAnchor.visible = true;
    this.playClip('Awakening');
  }

  closeHologram() {
    this.holoOpen = false;
  }

  /**
   * Update wrist 3D pose from MediaPipe landmarks (#0 wrist, #5 indexMcp, #9 middleMcp, #17 pinkyMcp).
   * Proper multi-landmark orientation frame (wrist X across knuckles, Y normal above watch face).
   */
  updateFromLandmarks(hand, isFront = false) {
    if (!hand) {
      this._lostFrames++;
      // Graceful occlusion handling: hide after 10 missed frames (never leave stale hologram!)
      if (this._lostFrames > 10) {
        this.wristAnchor.visible = false;
      }
      return;
    }

    this._lostFrames = 0;
    this.wristAnchor.visible = true;

    const mapX = (nx) => (isFront ? 1 - nx : nx);
    const wrist = hand[0];
    const indexMcp = hand[5];
    const middleMcp = hand[9];
    const pinkyMcp = hand[17];

    // Normalized screen -> camera-space world offset
    const nx = mapX(wrist.x) * 2 - 1;
    const ny = -(wrist.y * 2 - 1);
    const span = Math.hypot(pinkyMcp.x - indexMcp.x, pinkyMcp.y - indexMcp.y);
    const scale = THREE.MathUtils.clamp(span * 5.2, 0.55, 1.85);
    const zDepth = THREE.MathUtils.lerp(-0.9, 0.75, THREE.MathUtils.clamp((scale - 0.55) / 1.3, 0, 1));

    this._targetPos.set(nx * 0.95, ny * 0.9, zDepth);
    this._targetScale = scale;

    // Wrist-local basis vectors from multiple landmarks (no per-frame allocation)
    this._tmpX.set(
      mapX(pinkyMcp.x) - mapX(indexMcp.x),
      -(pinkyMcp.y - indexMcp.y),
      -(pinkyMcp.z - indexMcp.z)
    ).normalize();
    this._tmpZ.set(
      mapX(middleMcp.x) - mapX(wrist.x),
      -(middleMcp.y - wrist.y),
      -(middleMcp.z - wrist.z)
    ).normalize();
    if (isFront) {
      this._tmpY.crossVectors(this._tmpX, this._tmpZ).normalize();
    } else {
      this._tmpY.crossVectors(this._tmpZ, this._tmpX).normalize();
    }
    this._tmpOrthoX.crossVectors(this._tmpY, this._tmpZ).normalize();

    this._tmpMat.makeBasis(this._tmpOrthoX, this._tmpY, this._tmpZ);
    this._targetQuat.setFromRotationMatrix(this._tmpMat);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth || 1;
    const h = this.canvas.clientHeight || window.innerHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  start() {
    if (this._running) return;
    this._running = true;
    this.resize();
    this._lastT = performance.now();

    this.renderer.setAnimationLoop((now) => {
      if (!this._running || document.hidden) return;
      const dt = Math.min((now - this._lastT) / 1000, 0.06);
      this._lastT = now;

      // Temporal smoothing without sluggish lag
      const lerp = 1 - Math.exp(-dt * 14);
      this.wristAnchor.position.lerp(this._targetPos, lerp);
      this.wristAnchor.quaternion.slerp(this._targetQuat, lerp);
      const s = THREE.MathUtils.lerp(this.wristAnchor.scale.x, this._targetScale, lerp);
      this.wristAnchor.scale.setScalar(s);

      // Animate hologram projector opening/closing & emitter glow
      this._pulseT += dt;
      const targetHolo = this.holoOpen ? 1 : 0;
      this.holoProgress = THREE.MathUtils.lerp(this.holoProgress, targetHolo, 1 - Math.exp(-dt * 8));
      this.hologramAnchor.visible = this.holoProgress > 0.02;
      this.hologramAnchor.scale.setScalar(Math.max(0.01, this.holoProgress));

      const glowBase = this.holoOpen ? 2.1 : 1.1;
      const glowPulse = Math.sin(this._pulseT * 3.2) * 0.35;
      if (this._watchLed?.material) this._watchLed.material.emissiveIntensity = glowBase + glowPulse;
      if (this._lens?.material) this._lens.material.emissiveIntensity = (this.holoOpen ? 2.6 : 1.4) + glowPulse;
      this._emitterRings.forEach((ring, i) => {
        ring.rotation.y += dt * (i === 0 ? 0.9 : -0.6);
      });

      if (this.mixer && this.hologramAnchor.visible) {
        this.mixer.update(dt);
      }

      this.renderer.render(this.scene, this.camera);
    });
  }

  stop() {
    this._running = false;
    this.renderer.setAnimationLoop(null);
  }
}

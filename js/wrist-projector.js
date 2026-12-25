import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * UNVEIL — Realistic Open-Arch 3D Spatial Wrist Projector
 * - NO clunky full bottom strap donut: two articulated chrome/obsidian cuff wings
 *   hinge open on entry and SNAP inward to lock cleanly around the sides of the wrist.
 * - Projects the ACTUAL unveil-sculpture.glb rendered with a custom transparent
 *   emerald-green GLSL hologram shader (Fresnel rim + scrolling scanlines + micro-glitch),
 *   volumetric green emitter cone, rotating aperture rings, and rising holo-motes.
 */
export class WristProjector {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, 1, 0.05, 30);
    this.camera.position.set(0, 0, 2.25);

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

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.scene.add(new THREE.HemisphereLight(0xe6fff5, 0x091614, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(2, 3, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x2effa4, 1.6);
    rim.position.set(-2.5, 1.2, -1.8);
    this.scene.add(rim);

    // ---- Scene Graph Hierarchy ----
    this.wristAnchor = new THREE.Group();
    this.wristAnchor.name = 'WristAnchor';
    this.wristAnchor.visible = false;
    this.scene.add(this.wristAnchor);

    this.watchRoot = new THREE.Group();
    this.watchRoot.name = 'WatchRoot';
    this.wristAnchor.add(this.watchRoot);

    this._emitterRings = [];
    this._holoUniforms = {
      uTime: { value: 0 },
      uGlitch: { value: 0 },
      uColorCore: { value: new THREE.Color(0x00e68a) },
      uColorRim: { value: new THREE.Color(0xb8ffdf) },
    };
    this._holoMaterials = [];
    this._cuffLock = 0; // 0 = swung open, 1 = snapped locked onto wrist
    this._cuffTarget = 0;
    this._glitchBurst = 0;
    this._pulseT = 0;

    this._buildPhysicalWatch();

    this.hologramAnchor = new THREE.Group();
    this.hologramAnchor.name = 'HologramAnchor';
    this.hologramAnchor.position.set(0, 0.058, 0);
    this.hologramAnchor.visible = false;
    this.hologramAnchor.scale.setScalar(0.01);
    this.watchRoot.add(this.hologramAnchor);

    this._buildProjectionOptics();

    // Actual UNVEIL GLB loaded inside hologramAnchor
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

    // Pre-allocated math temporaries (zero per-frame GC allocation)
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
    const chrome = new THREE.MeshStandardMaterial({ color: 0xeaf2ff, metalness: 0.98, roughness: 0.09 });
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.92, roughness: 0.22 });
    const obsidian = new THREE.MeshStandardMaterial({ color: 0x090f12, metalness: 0.85, roughness: 0.25 });
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: 0x00ff99,
      emissiveIntensity: 1.5,
      metalness: 0.3,
      roughness: 0.14,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x6effc1,
      metalness: 0.2,
      roughness: 0.05,
      transparent: true,
      opacity: 0.24,
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: 0xa7f3d0,
      emissive: 0x00ff9c,
      emissiveIntensity: 2.2,
      metalness: 0.4,
      roughness: 0.08,
    });

    // Sleek low-profile octagonal chamfered metallic case
    const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.168, 0.044, 8), chrome);
    caseMesh.position.y = 0.022;
    this.watchRoot.add(caseMesh);

    // Brushed gunmetal inner ring bevel
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.012, 12, 8), gunmetal);
    bezel.rotation.x = Math.PI / 2;
    bezel.rotation.z = Math.PI / 8;
    bezel.position.y = 0.044;
    this.watchRoot.add(bezel);

    // Dark obsidian recessed dial
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.132, 0.046, 40), obsidian);
    inner.position.y = 0.022;
    this.watchRoot.add(inner);

    // 12 precision machined hour/azimuth tick marks inside the dial
    const tickGeo = new THREE.BoxGeometry(0.006, 0.004, 0.018);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, i % 3 === 0 ? ledMat : chrome);
      tick.position.set(Math.sin(a) * 0.112, 0.046, Math.cos(a) * 0.112);
      tick.rotation.y = a;
      this.watchRoot.add(tick);
    }

    // Glowing emerald LED aperture ring
    const led = new THREE.Mesh(new THREE.TorusGeometry(0.094, 0.0055, 12, 48), ledMat);
    led.rotation.x = Math.PI / 2;
    led.position.y = 0.048;
    this.watchRoot.add(led);
    this._watchLed = led;

    // Central optical projector emitter lens
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.040, 0.048, 0.012, 32), lensMat);
    lens.position.y = 0.050;
    this.watchRoot.add(lens);
    this._lens = lens;

    // Sapphire glass dome cover
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.26),
      glassMat
    );
    dome.position.y = -0.022;
    dome.scale.y = 0.62;
    this.watchRoot.add(dome);

    // Knurled side crown + dual precision pushers
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.032, 16), chrome);
    crown.rotation.z = Math.PI / 2;
    crown.position.set(0.166, 0.022, 0);
    this.watchRoot.add(crown);

    const btnGeo = new THREE.BoxGeometry(0.022, 0.013, 0.028);
    const btnA = new THREE.Mesh(btnGeo, gunmetal);
    btnA.position.set(0.158, 0.022, 0.056);
    const btnB = btnA.clone();
    btnB.position.z = -0.056;
    this.watchRoot.add(btnA, btnB);

    // 4 machined lugs connecting the open-arch cuff wings
    for (const [lx, lz] of [[-0.088, 0.136], [0.088, 0.136], [-0.088, -0.136], [0.088, -0.136]]) {
      const lug = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.046), chrome);
      lug.position.set(lx, 0.019, lz);
      this.watchRoot.add(lug);
    }

    // ---- Open-Arch Articulated Wing Cuff Bands (NO ugly full bottom donut!) ----
    // Pivots sit right at z = ±0.145 so the curved side cuffs smoothly snap inward around the wrist sides
    const buildCuffWing = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.018, side * 0.148);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -0.012, side * 0.075),
        new THREE.Vector3(0, -0.068, side * 0.118),
        new THREE.Vector3(0, -0.135, side * 0.105),
      ]);
      const geo = new THREE.TubeGeometry(curve, 24, 0.026, 10, false);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setX(i, pos.getX(i) * 2.9); // Wide sleek cuff profile
      }
      geo.computeVertexNormals();
      pivot.add(new THREE.Mesh(geo, gunmetal));

      // Chrome trim inlay bar along the cuff edge
      const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.010, 0.036), chrome);
      inlay.position.set(0, -0.008, side * 0.055);
      inlay.rotation.x = side * 0.35;
      pivot.add(inlay);

      // Subtle glowing clasp tip at end of open cuff
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.014, 0.016), ledMat);
      tip.position.set(0, -0.135, side * 0.105);
      pivot.add(tip);

      return pivot;
    };

    this._cuffFront = buildCuffWing(1);
    this._cuffBack = buildCuffWing(-1);
    this.watchRoot.add(this._cuffFront, this._cuffBack);
  }

  _buildProjectionOptics() {
    // Narrow volumetric emerald-green projection cone emerging from lens
    const coneGeo = new THREE.ConeGeometry(0.27, 0.56, 36, 1, true);
    coneGeo.rotateX(Math.PI);
    coneGeo.translate(0, 0.28, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x00ff9c,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.hologramAnchor.add(new THREE.Mesh(coneGeo, coneMat));

    // Counter-rotating concentric emerald optical aperture rings
    const rMat = new THREE.MeshBasicMaterial({
      color: 0x6effc1,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (const [y, r] of [[0.025, 0.078], [0.095, 0.165], [0.165, 0.215]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.007, 48).rotateX(-Math.PI / 2), rMat);
      ring.position.y = y;
      this._emitterRings.push(ring);
      this.hologramAnchor.add(ring);
    }

    // Rising emerald hologram data motes inside the projection beam
    const count = 48;
    const pts = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 0.04 + Math.random() * 0.20;
      const a = Math.random() * Math.PI * 2;
      pts[i * 3] = Math.cos(a) * r;
      pts[i * 3 + 1] = Math.random() * 0.56;
      pts[i * 3 + 2] = Math.sin(a) * r;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0x7effc8,
      size: 0.012,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._holoMotes = new THREE.Points(pGeo, pMat);
    this.hologramAnchor.add(this._holoMotes);
  }

  _makeGreenHoloShader(baseOpacity = 0.52) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this._holoUniforms.uTime,
        uGlitch: this._holoUniforms.uGlitch,
        uColorCore: this._holoUniforms.uColorCore,
        uColorRim: this._holoUniforms.uColorRim,
        uBaseOpacity: { value: baseOpacity },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlitch;
        varying vec3 vNormalW;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec3 p = position;
          // Subtle holographic horizontal glitch slice on activation / clip triggers
          float slice = step(0.86, sin(p.y * 28.0 + uTime * 22.0));
          p.x += slice * uGlitch * sin(uTime * 60.0) * 0.045;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vViewPos = -mv.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColorCore;
        uniform vec3 uColorRim;
        uniform float uBaseOpacity;
        varying vec3 vNormalW;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec3 n = normalize(vNormalW);
          vec3 v = normalize(vViewPos);
          // Crisp Fresnel rim so every bevel, ribbon twist & star edge glows
          float fresnel = pow(1.0 - abs(dot(n, v)), 2.1);
          // Scrolling fine + broad holographic scanlines
          float scanFine = 0.72 + 0.28 * sin(vWorldPos.y * 190.0 - uTime * 7.5);
          float scanBand = smoothstep(0.62, 1.0, sin(vWorldPos.y * 18.0 - uTime * 3.8));
          vec3 col = mix(uColorCore, uColorRim, clamp(fresnel * 1.15 + scanBand * 0.55, 0.0, 1.0));
          float alpha = clamp((uBaseOpacity * 0.55 + fresnel * 0.85 + scanBand * 0.25) * scanFine, 0.08, 0.92);
          gl_FragColor = vec4(col * (0.95 + scanBand * 0.5), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this._holoMaterials.push(mat);
    return mat;
  }

  _applyGreenHologramMaterials(root) {
    const bodyHolo = this._makeGreenHoloShader(0.46);
    const accentHolo = this._makeGreenHoloShader(0.64);
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      this.interactiveMeshes.push(obj);
      const isTextFace = obj.name === 'BannerTypography' || (obj.parent && /Panel(Left|Right)/.test(obj.parent.name) && obj.material?.map);
      if (isTextFace && obj.material?.map) {
        // Preserve crisp UNVEIL / panel typography tinted strictly emerald-green (low blue channel!)
        obj.material = new THREE.MeshBasicMaterial({
          map: obj.material.map,
          color: 0x16ff92,
          transparent: true,
          opacity: 0.86,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
      } else if (/Ribbon|Star|Wing|Planet|Heart/.test(obj.name)) {
        obj.material = accentHolo;
      } else {
        obj.material = bodyHolo;
      }
    });
  }

  async _loadSculpture() {
    try {
      const gltf = await new GLTFLoader().loadAsync('assets/models/unveil-sculpture.glb');
      this.sculptureRoot = gltf.scene;
      this.sculptureRoot.scale.setScalar(0.19);
      this.sculptureRoot.position.set(0, 0.17, 0);
      this._applyGreenHologramMaterials(this.sculptureRoot);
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
    this._glitchBurst = 1.0; // Brief crisp hologram glitch on every clip trigger!
    clearTimeout(this._returnTimer);
    Object.values(this.actions).forEach((a) => a !== act && a.fadeOut(0.18));
    act.reset().setLoop(THREE.LoopOnce, 1);
    act.fadeIn(0.14).play();
    this.callbacks.onClip?.(clipName);
    this._returnTimer = setTimeout(() => {
      act.fadeOut(0.28);
      this.actions.Celestial_Waltz?.reset().fadeIn(0.28).play();
    }, 3200);
  }

  openHologram() {
    this.holoOpen = true;
    this.hologramAnchor.visible = true;
    this._glitchBurst = 1.0;
    this._cuffTarget = 1; // Ensure cuff snaps tightly locked on activation
    this.playClip('Awakening');
  }

  closeHologram() {
    this.holoOpen = false;
  }

  updateFromLandmarks(hand, isFront = false) {
    if (!hand) {
      this._lostFrames++;
      if (this._lostFrames > 10) {
        this.wristAnchor.visible = false;
        this._cuffTarget = 0; // Reset cuff open so it snaps shut again on reacquisition!
      }
      return;
    }

    if (!this.wristAnchor.visible) {
      this._cuffLock = 0; // Replay snappy cuff-lock animation on fresh wrist detection
    }
    this._lostFrames = 0;
    this.wristAnchor.visible = true;
    this._cuffTarget = 1;

    const mapX = (nx) => (isFront ? 1 - nx : nx);
    const wrist = hand[0];
    const indexMcp = hand[5];
    const middleMcp = hand[9];
    const pinkyMcp = hand[17];

    const nx = mapX(wrist.x) * 2 - 1;
    const ny = -(wrist.y * 2 - 1);
    const span = Math.hypot(pinkyMcp.x - indexMcp.x, pinkyMcp.y - indexMcp.y);
    const scale = THREE.MathUtils.clamp(span * 5.2, 0.55, 1.85);
    const zDepth = THREE.MathUtils.lerp(-0.9, 0.75, THREE.MathUtils.clamp((scale - 0.55) / 1.3, 0, 1));

    this._targetPos.set(nx * 0.95, ny * 0.9, zDepth);
    this._targetScale = scale;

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
      this._pulseT += dt;

      // Temporal smoothing for wrist pose
      const lerp = 1 - Math.exp(-dt * 14);
      this.wristAnchor.position.lerp(this._targetPos, lerp);
      this.wristAnchor.quaternion.slerp(this._targetQuat, lerp);
      const s = THREE.MathUtils.lerp(this.wristAnchor.scale.x, this._targetScale, lerp);
      this.wristAnchor.scale.setScalar(s);

      // Animate open-arch cuff wings snapping inward to lock around the wrist!
      this._cuffLock = THREE.MathUtils.lerp(this._cuffLock, this._cuffTarget, 1 - Math.exp(-dt * 10));
      const openAngle = (1 - this._cuffLock) * 0.85;
      this._cuffFront.rotation.x = -openAngle;
      this._cuffBack.rotation.x = openAngle;

      // Animate hologram projector opening/closing + green shader time/glitch
      const targetHolo = this.holoOpen ? 1 : 0;
      this.holoProgress = THREE.MathUtils.lerp(this.holoProgress, targetHolo, 1 - Math.exp(-dt * 9));
      this.hologramAnchor.visible = this.holoProgress > 0.02;
      this.hologramAnchor.scale.setScalar(Math.max(0.01, this.holoProgress));

      this._holoUniforms.uTime.value = this._pulseT;
      this._glitchBurst = Math.max(0, this._glitchBurst - dt * 2.4);
      this._holoUniforms.uGlitch.value = this._glitchBurst;

      const glowBase = this.holoOpen ? 2.4 : 1.3;
      const glowPulse = Math.sin(this._pulseT * 4.2) * 0.4;
      if (this._watchLed?.material) this._watchLed.material.emissiveIntensity = glowBase + glowPulse;
      if (this._lens?.material) this._lens.material.emissiveIntensity = (this.holoOpen ? 3.0 : 1.6) + glowPulse;

      this._emitterRings.forEach((ring, i) => {
        ring.rotation.y += dt * (i % 2 === 0 ? 1.8 : -1.3);
      });

      if (this._holoMotes && this.hologramAnchor.visible) {
        const pos = this._holoMotes.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) + dt * (0.22 + (i % 5) * 0.05);
          if (y > 0.56) y = 0.02;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }

      if (this.mixer && this.hologramAnchor.visible) {
        this.mixer.update(dt * 1.15); // Crisp, energetic playback speed
      }

      this.renderer.render(this.scene, this.camera);
    });
  }

  stop() {
    this._running = false;
    this.renderer.setAnimationLoop(null);
  }
}

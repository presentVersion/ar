import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * UNVEIL — Realistic 3D Spatial Wrist Projector (v3)
 * - Open-arch cuff wings wrap VERTICALLY across the wrist (local X), perpendicular to forearm (local Z).
 * - Handedness-aware normal stabilization: left/right hand swaps never invert or flip the watch.
 * - Outline-only Fresnel rim hologram shader matching the real UNVEIL palette (amethyst, cyan, rose, mint),
 *   keeping interiors crystal clear and typography razor-sharp.
 * - Continuous seamless Celestial_Waltz loop with automatic 'finished' crossfade back from any triggered clip.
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

    this.scene.add(new THREE.HemisphereLight(0xf5f3ff, 0x0c081c, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    key.position.set(2, 3, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.5);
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
    };
    this._cuffLock = 0;
    this._cuffTarget = 0;
    this._wasVisible = false;
    this._glitchBurst = 0;
    this._pulseT = 0;

    this._buildPhysicalWatch();

    this.hologramAnchor = new THREE.Group();
    this.hologramAnchor.name = 'HologramAnchor';
    this.hologramAnchor.position.set(0, 0.056, 0);
    this.hologramAnchor.visible = false;
    this.hologramAnchor.scale.setScalar(0.01);
    this.watchRoot.add(this.hologramAnchor);

    this._buildProjectionOptics();

    this.sculptureRoot = null;
    this.mixer = null;
    this.actions = {};
    this.interactiveMeshes = [];
    this.holoOpen = false;
    this.holoProgress = 0;
    this._activeOneShot = null;

    this._targetPos = new THREE.Vector3(0, -0.15, 0);
    this._targetQuat = new THREE.Quaternion();
    this._targetScale = 1.0;
    this._lostFrames = 0;

    // Pre-allocated math temporaries (zero per-frame GC allocation)
    this._tmpKnuckle = new THREE.Vector3();
    this._tmpForearm = new THREE.Vector3();
    this._tmpNormal = new THREE.Vector3();
    this._tmpCuffAxis = new THREE.Vector3();
    this._tmpMat = new THREE.Matrix4();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._lastT = performance.now();
    this._running = false;

    this._loadSculpture();
    this._bindEvents();
  }

  _buildPhysicalWatch() {
    const chrome = new THREE.MeshStandardMaterial({ color: 0xf1f5ff, metalness: 0.98, roughness: 0.08 });
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x1e2030, metalness: 0.92, roughness: 0.22 });
    const obsidian = new THREE.MeshStandardMaterial({ color: 0x0b0818, metalness: 0.85, roughness: 0.25 });
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xc4b5fd,
      emissive: 0x8b5cf6,
      emissiveIntensity: 1.5,
      metalness: 0.3,
      roughness: 0.14,
    });
    const cyanMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.8,
      metalness: 0.35,
      roughness: 0.12,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      metalness: 0.2,
      roughness: 0.05,
      transparent: true,
      opacity: 0.22,
    });

    // Sleek octagonal chamfered metallic case
    const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.164, 0.044, 8), chrome);
    caseMesh.position.y = 0.022;
    this.watchRoot.add(caseMesh);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.136, 0.011, 12, 8), gunmetal);
    bezel.rotation.x = Math.PI / 2;
    bezel.rotation.z = Math.PI / 8;
    bezel.position.y = 0.044;
    this.watchRoot.add(bezel);

    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.130, 0.046, 40), obsidian);
    inner.position.y = 0.022;
    this.watchRoot.add(inner);

    // 12 precision machined radial ticks
    const tickGeo = new THREE.BoxGeometry(0.006, 0.004, 0.018);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, i % 3 === 0 ? cyanMat : chrome);
      tick.position.set(Math.sin(a) * 0.110, 0.046, Math.cos(a) * 0.110);
      tick.rotation.y = a;
      this.watchRoot.add(tick);
    }

    const led = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.005, 12, 48), ledMat);
    led.rotation.x = Math.PI / 2;
    led.position.y = 0.048;
    this.watchRoot.add(led);
    this._watchLed = led;

    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 0.012, 32), cyanMat);
    lens.position.y = 0.050;
    this.watchRoot.add(lens);
    this._lens = lens;

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.126, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.25),
      glassMat
    );
    dome.position.y = -0.022;
    dome.scale.y = 0.62;
    this.watchRoot.add(dome);

    // Crown & pushers along the hand-side (+Z facing middle fingers)
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.030, 16), chrome);
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.022, 0.164);
    this.watchRoot.add(crown);

    const btnGeo = new THREE.BoxGeometry(0.026, 0.013, 0.022);
    const btnA = new THREE.Mesh(btnGeo, gunmetal);
    btnA.position.set(0.054, 0.022, 0.156);
    const btnB = btnA.clone();
    btnB.position.x = -0.054;
    this.watchRoot.add(btnA, btnB);

    // ---- Open-Arch Cuff Wings along LOCAL X (VERTICAL wrap around a horizontal forearm!) ----
    for (const [lx, lz] of [[0.136, -0.084], [0.136, 0.084], [-0.136, -0.084], [-0.136, 0.084]]) {
      const lug = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.026, 0.026), chrome);
      lug.position.set(lx, 0.019, lz);
      this.watchRoot.add(lug);
    }

    const buildCuffWing = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.146, 0.018, 0);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 0.072, -0.014, 0),
        new THREE.Vector3(side * 0.114, -0.068, 0),
        new THREE.Vector3(side * 0.100, -0.132, 0),
      ]);
      const geo = new THREE.TubeGeometry(curve, 24, 0.024, 10, false);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setZ(i, pos.getZ(i) * 2.8); // Wide band along forearm Z, wraps around X!
      }
      geo.computeVertexNormals();
      pivot.add(new THREE.Mesh(geo, gunmetal));

      const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.010, 0.145), chrome);
      inlay.position.set(side * 0.054, -0.008, 0);
      inlay.rotation.z = -side * 0.35;
      pivot.add(inlay);

      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.014, 0.112), cyanMat);
      tip.position.set(side * 0.100, -0.132, 0);
      pivot.add(tip);

      return pivot;
    };

    this._cuffPosX = buildCuffWing(1);
    this._cuffNegX = buildCuffWing(-1);
    this.watchRoot.add(this._cuffPosX, this._cuffNegX);
  }

  _buildProjectionOptics() {
    // Subtle iridescent vertical-gradient projection cone (violet base -> cyan edge -> fade out)
    const coneGeo = new THREE.ConeGeometry(0.28, 0.56, 36, 1, true);
    coneGeo.rotateX(Math.PI);
    coneGeo.translate(0, 0.28, 0);
    const coneMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this._holoUniforms.uTime },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float h = vUv.y;
          float fade = (1.0 - smoothstep(0.0, 1.0, h)) * 0.18;
          float pulse = 0.8 + 0.2 * sin(h * 22.0 - uTime * 5.0);
          vec3 col = mix(vec3(0.55, 0.36, 0.96), vec3(0.32, 0.86, 1.0), h);
          gl_FragColor = vec4(col, fade * pulse);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.hologramAnchor.add(new THREE.Mesh(coneGeo, coneMat));

    // Two delicate counter-rotating aperture rings
    const rMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (const [y, r] of [[0.025, 0.08], [0.095, 0.17]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.005, 48).rotateX(-Math.PI / 2), rMat);
      ring.position.y = y;
      this._emitterRings.push(ring);
      this.hologramAnchor.add(ring);
    }
  }

  /**
   * Outline-Only Fresnel Rim Hologram Shader:
   * - Interior faces remain crystal-clear with only a whisper of tint (NEVER paints every pixel solid!)
   * - Only silhouette edges & sharp bevels shine crisply in the matched UNVEIL color palette!
   */
  _makeOutlineHoloShader(rimHex, innerHex, baseAlpha = 0.06, rimPower = 2.9) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: this._holoUniforms.uTime,
        uGlitch: this._holoUniforms.uGlitch,
        uRim: { value: new THREE.Color(rimHex) },
        uInner: { value: new THREE.Color(innerHex) },
        uBaseAlpha: { value: baseAlpha },
        uRimPower: { value: rimPower },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uGlitch;
        varying vec3 vNormalW;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec3 p = position;
          float slice = step(0.88, sin(p.y * 30.0 + uTime * 22.0));
          p.x += slice * uGlitch * sin(uTime * 64.0) * 0.036;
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
        uniform vec3 uRim;
        uniform vec3 uInner;
        uniform float uBaseAlpha;
        uniform float uRimPower;
        varying vec3 vNormalW;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec3 n = normalize(vNormalW);
          vec3 v = normalize(vViewPos);
          // Crisp silhouette outline glow only (interiors stay see-through!)
          float edge = pow(1.0 - abs(dot(n, v)), uRimPower);
          float scan = 0.85 + 0.15 * sin(vWorldPos.y * 210.0 - uTime * 6.5);
          float wave = smoothstep(0.92, 1.0, sin(vWorldPos.y * 12.0 - uTime * 2.8));
          vec3 col = mix(uInner, uRim, clamp(edge * 1.45 + wave * 0.45, 0.0, 1.0));
          float alpha = clamp((uBaseAlpha + edge * 0.96 + wave * 0.16) * scan, 0.02, 0.95);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
  }

  _applyPaletteOutlineHologram(root) {
    const violetRim = this._makeOutlineHoloShader(0xc4b5fd, 0x3b0764, 0.07, 2.7);
    const curtainRim = this._makeOutlineHoloShader(0xf0abfc, 0x581c87, 0.16, 2.0);
    const cyanRim = this._makeOutlineHoloShader(0x67e8f9, 0x083344, 0.06, 2.6);
    const roseRim = this._makeOutlineHoloShader(0xf9a8d4, 0x500724, 0.09, 2.3);
    const mintRim = this._makeOutlineHoloShader(0x6ee7b7, 0x064e3b, 0.08, 2.5);
    const trailGlow = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    root.traverse((obj) => {
      if (!obj.isMesh) return;
      this.interactiveMeshes.push(obj);
      const name = obj.name || '';
      const pName = obj.parent?.name || '';

      // Crisp readable typography faces (NormalBlending keeps letters razor sharp!)
      const isTextFace = name === 'BannerTypography' || (/Panel(Left|Right)/.test(pName) && obj.material?.map);
      if (isTextFace && obj.material?.map) {
        obj.material = new THREE.MeshBasicMaterial({
          map: obj.material.map,
          color: 0xffffff,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          side: THREE.FrontSide,
        });
        return;
      }

      if (/CurtainVeil/.test(name)) obj.material = curtainRim;
      else if (/FairyTrail/.test(name)) obj.material = trailGlow;
      else if (/Heart/.test(name) || /ButterflyRose/.test(pName) || /ButterflyRose/.test(name)) obj.material = roseRim;
      else if (/Planet|ButterflyCyan|PedestalRipple1|PedestalRipple3/.test(name) || /ButterflyCyan/.test(pName)) obj.material = mintRim;
      else if (/Star|Ribbon|HoloCD|PedestalLED2/.test(name) || /HoloCD/.test(pName)) obj.material = cyanRim;
      else obj.material = violetRim;
    });
  }

  async _loadSculpture() {
    try {
      const gltf = await new GLTFLoader().loadAsync('assets/models/unveil-sculpture.glb');
      this.sculptureRoot = gltf.scene;
      this.sculptureRoot.scale.setScalar(0.19);
      this.sculptureRoot.position.set(0, 0.17, 0);
      this._applyPaletteOutlineHologram(this.sculptureRoot);
      this.hologramAnchor.add(this.sculptureRoot);

      if (gltf.animations?.length) {
        this.mixer = new THREE.AnimationMixer(this.sculptureRoot);
        gltf.animations.forEach((clip) => {
          const action = this.mixer.clipAction(clip);
          this.actions[clip.name] = action;
        });

        // ALWAYS return seamlessly to continuous looping Celestial_Waltz after any one-shot finishes!
        this.mixer.addEventListener('finished', () => {
          if (this._activeOneShot) {
            this._activeOneShot.fadeOut(0.32);
            this._activeOneShot = null;
          }
          const idle = this.actions.Celestial_Waltz;
          if (idle) idle.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.32).play();
        });

        this.actions.Celestial_Waltz?.setLoop(THREE.LoopRepeat, Infinity).play();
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
      const pName = hits[0].object.parent?.name || '';
      if (/wing|butterfly/i.test(name + pName)) this.playClip('Butterfly_Flight');
      else if (/heart/i.test(name + pName)) this.playClip('Heart_Reaction');
      else if (/planet/i.test(name + pName)) this.playClip('Planetary_Alignment');
      else if (/ribbon/i.test(name + pName)) this.playClip('Ribbon_Dance');
      else if (/pedestal/i.test(name + pName)) this.playClip('Pedestal_Pulse');
      else if (/curtain|banner|typography/i.test(name + pName)) this.playClip('Banner_Reveal');
      else this.callbacks.onHologramTap?.();
    });
    window.addEventListener('resize', () => this.resize());
  }

  playClip(clipName) {
    const act = this.actions[clipName];
    if (!act) return;
    this._glitchBurst = 0.85;
    if (clipName === 'Celestial_Waltz') {
      Object.values(this.actions).forEach((a) => a !== act && a.fadeOut(0.25));
      this._activeOneShot = null;
      act.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.25).play();
      this.callbacks.onClip?.(clipName);
      return;
    }
    Object.values(this.actions).forEach((a) => a !== act && a.fadeOut(0.18));
    act.reset().setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.fadeIn(0.16).play();
    this._activeOneShot = act;
    this.callbacks.onClip?.(clipName);
  }

  openHologram() {
    this.holoOpen = true;
    this.hologramAnchor.visible = true;
    this._glitchBurst = 1.0;
    this._cuffTarget = 1;
    this.playClip('Awakening');
  }

  closeHologram() {
    this.holoOpen = false;
  }

  /**
   * Accurate Wrist Pose from MediaPipe Landmarks + Handedness ('Left' | 'Right'):
   * - Forearm axis (wrist #0 -> middleMcp #9) maps to Watch local Z.
   * - Wrist outward normal maps to Watch local Y (projector lens points UP out of wrist).
   * - Watch open-arch cuff wings wrap along local X (VERTICAL around a horizontal wrist!).
   * - Enforces outward camera-facing normal so swapping left <-> right hands never inverts the watch.
   */
  updateFromLandmarks(hand, handedness = 'Right', isFront = false) {
    if (!hand) {
      this._lostFrames++;
      if (this._lostFrames > 10) {
        this.wristAnchor.visible = false;
        this._wasVisible = false;
        this._cuffTarget = 0;
      }
      return;
    }

    if (!this._wasVisible) {
      this._wasVisible = true;
      this._cuffLock = 0; // Trigger crisp cuff snap-lock animation + SFX!
      this.callbacks.onWristLock?.();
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
    const scale = THREE.MathUtils.clamp(span * 5.2, 0.58, 1.85);
    const zDepth = THREE.MathUtils.lerp(-0.85, 0.72, THREE.MathUtils.clamp((scale - 0.58) / 1.27, 0, 1));

    this._targetPos.set(nx * 0.92, ny * 0.88, zDepth);
    this._targetScale = scale;

    // 1. Forearm axis (wrist -> middle MCP) = Watch local Z
    this._tmpForearm.set(
      mapX(middleMcp.x) - mapX(wrist.x),
      -(middleMcp.y - wrist.y),
      -(middleMcp.z - wrist.z)
    ).normalize();

    // 2. Knuckle axis (index MCP -> pinky MCP)
    this._tmpKnuckle.set(
      mapX(pinkyMcp.x) - mapX(indexMcp.x),
      -(pinkyMcp.y - indexMcp.y),
      -(pinkyMcp.z - indexMcp.z)
    ).normalize();

    // 3. Handedness-consistent wrist outward normal = Watch local Y
    const isLeft = String(handedness).toLowerCase() === 'left';
    const flipSign = (isLeft ? -1 : 1) * (isFront ? -1 : 1);
    this._tmpNormal.crossVectors(this._tmpForearm, this._tmpKnuckle).multiplyScalar(flipSign).normalize();

    // Prevent watch from inverting upside-down when viewing opposite hand/back-of-wrist angle
    if (this._tmpNormal.z < -0.15) {
      this._tmpNormal.negate();
    }

    // 4. Orthogonal cuff-wrap axis = Watch local X (ALWAYS vertical across a horizontal wrist!)
    this._tmpCuffAxis.crossVectors(this._tmpNormal, this._tmpForearm).normalize();

    this._tmpMat.makeBasis(this._tmpCuffAxis, this._tmpNormal, this._tmpForearm);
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

      const lerp = 1 - Math.exp(-dt * 14);
      this.wristAnchor.position.lerp(this._targetPos, lerp);
      this.wristAnchor.quaternion.slerp(this._targetQuat, lerp);
      const s = THREE.MathUtils.lerp(this.wristAnchor.scale.x, this._targetScale, lerp);
      this.wristAnchor.scale.setScalar(s);

      // Animate open-arch cuffs snapping inward AROUND local X (vertical wrap on horizontal arm!)
      this._cuffLock = THREE.MathUtils.lerp(this._cuffLock, this._cuffTarget, 1 - Math.exp(-dt * 10));
      const openAngle = (1 - this._cuffLock) * 0.85;
      this._cuffPosX.rotation.z = openAngle;
      this._cuffNegX.rotation.z = -openAngle;

      const targetHolo = this.holoOpen ? 1 : 0;
      this.holoProgress = THREE.MathUtils.lerp(this.holoProgress, targetHolo, 1 - Math.exp(-dt * 9));
      this.hologramAnchor.visible = this.holoProgress > 0.02;
      this.hologramAnchor.scale.setScalar(Math.max(0.01, this.holoProgress));

      this._holoUniforms.uTime.value = this._pulseT;
      this._glitchBurst = Math.max(0, this._glitchBurst - dt * 2.2);
      this._holoUniforms.uGlitch.value = this._glitchBurst;

      const glowBase = this.holoOpen ? 2.1 : 1.2;
      const glowPulse = Math.sin(this._pulseT * 3.8) * 0.35;
      if (this._watchLed?.material) this._watchLed.material.emissiveIntensity = glowBase + glowPulse;
      if (this._lens?.material) this._lens.material.emissiveIntensity = (this.holoOpen ? 2.4 : 1.4) + glowPulse;

      this._emitterRings.forEach((ring, i) => {
        ring.rotation.y += dt * (i % 2 === 0 ? 1.4 : -1.0);
      });

      // Continuous lively looping playback even when idle
      if (this.mixer && this.hologramAnchor.visible) {
        this.mixer.update(dt * 1.12);
      }

      this.renderer.render(this.scene, this.camera);
    });
  }

  stop() {
    this._running = false;
    this.renderer.setAnimationLoop(null);
  }
}

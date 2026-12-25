# UNVEIL — Everyone Starts as a Draft

**Portfolio creation, UI/UX & web-development experience by Coders' Club, GPREC.**

A multi-view, zero-build-step interactive 3D exhibition and real Augmented Reality web experience featuring:
1. **Cinematic On-Page Intro** (Three.js + synced audio + transparent Y2K assets)
2. **Interactive 3D Exhibition Universe** (5 independent animated `.glb` models, `OrbitControls`, `THREE.Raycaster` mesh-level selection, custom GLSL holographic/liquid/ripple shaders, particle bursts, Web Audio API sounds, opt-in MediaPipe screen-space hand tracking & palm button)
3. **Real Augmented Reality** (Google **`<model-viewer>` v4.0.0** — Android WebXR `immersive-ar` / Scene Viewer + iPhone Apple AR Quick Look `.usdz` — zero fake AR)

---

## Non-Negotiable Architecture Rules
- **Zero simulated AR:** No `getUserMedia` camera-behind-canvas, no sticky placement, no CSS anchoring, no fake floor scanning.
- **No automatic event-details HUD:** Event details appear **only** inside a closable bottom sheet when the user taps **Event details**.
- **Two clean, non-competing engines:**
  - `Three.js` (`0.170.0`) controls the Intro and Interactive 3D Exhibition (`Raycaster` mesh clicks, custom GLSL shaders, multi-model animations).
  - `<model-viewer>` (`4.0.0`) controls standard real AR (`ar-modes="webxr scene-viewer quick-look"`, `ar-placement="floor"`).

---

## Technology Stack
- **Three.js `0.170.0`** (via jsDelivr import map)
- **Google `<model-viewer>` `4.0.0`** (via `ajax.googleapis.com` ES module)
- **MediaPipe Hand Landmarker `@mediapipe/tasks-vision@0.10.18`** (lazy-loaded on user tap ONLY)
- **GLSL Shaders** (`js/shaders.js`: holographic Fresnel, liquid metal, interactive ripple floor)
- **Web Audio API** (`js/sound.js`: synthesized interaction SFX)
- **Vanilla HTML / CSS / ES Modules** (zero bundler or `npm install` required)

---

## Asset Directory
```text
assets/
  models/
    event-stage.glb / event-stage.usdz
    unveil-logo.glb / unveil-logo.usdz
    mascot.glb / mascot.usdz
    energy-core.glb / energy-core.usdz
    decorative-objects.glb / decorative-objects.usdz
  images/
    poster-front.webp
    poster-back.webp
    transparent/
      stars/ hearts/ butterflies/ ribbons/ frames/ stickers/ icons/
  audio/
    track.m4a
    track.ogg
```

---

## Mesh-Level Interaction (`js/showcase.js`)
Uses `THREE.Raycaster` inside the Three.js exhibition scene:
- **Mascot `head`** → `Celebrate` clip + particle burst
- **Mascot `hand_left` / `hand_right`** → `Wave` clip
- **Mascot `chest_core` / `energy-core`** → GLSL spatial ripple
- **Mascot `foot_left` / `foot_right`** → Particle burst
- **Event Stage `stage_button`** → `StageReveal` unfolding animation

---

## Hand Tracking (`js/hand-tracking.js`)
- Lazy-loads **MediaPipe Hand Landmarker** only when the user clicks **Hand Track** inside the Interactive 3D Exhibition.
- Detects real left/right hand landmarks, palm center, fingertip, and gestures:
  - **Open palm** → reveals holographic **UNVEIL** palm button
  - **Pinch** → activates button & triggers `StageReveal`
  - **Closed fist** → dismisses palm button
- **Honest Coordinate-System Boundary:** MediaPipe runs in **screen-space webcam mode** on the webpage and is stopped automatically before entering WebXR AR so it never competes for the camera.

---

## Real AR Compatibility & Device Matrix
| Platform / Browser | AR Mode | Capabilities |
| :--- | :--- | :--- |
| **Android Chrome (ARCore, HTTPS)** | WebXR `immersive-ar` (or Scene Viewer) | Real floor reticle, tap-to-place, drag, pinch-to-scale, rotate, world-locked anchor. WebXR `dom-overlay` shows minimal controls (`Back`, `Reset`, `Bigger`, `Smaller`, `Details`). |
| **iPhone Safari (iOS)** | Apple AR Quick Look (`.usdz`) | Native Apple ARKit floor scanning & placement. Custom website JS/MediaPipe cannot run inside Apple's external Quick Look viewer. |
| **Desktop / Unsupported** | 3D Orbit Viewer Only | Displays **`AR not supported on this device`**. Zero fake AR. |

---

## Realistic 3D Spatial Wrist Projector (`js/wrist-projector.js`)
Integrated directly into `index.html` (no middle 3D preview page):
- **Scene graph:** `Scene -> WristAnchor -> WatchRoot (octagonal chrome case, obsidian-violet bezel, sapphire dome, side crown, 2 buttons, 4 lugs, curved wraparound 3D strap + clasp, central projector lens) -> HologramAnchor (volumetric beam, rotating optical rings, actual unveil-sculpture.glb)`.
- **Tracking:** Driven by MediaPipe Hand Landmarker landmarks `#0` (wrist), `#5` (index MCP), `#9` (middle MCP), and `#17` (pinky MCP) with temporal smoothing, zero per-frame allocations, and automatic hide after 10 missed frames (no stale floating hologram).
- **Verified GLB Clips (`assets/models/unveil-sculpture.glb` / `.usdz`):** `Celestial_Waltz`, `Awakening`, `Banner_Reveal`, `Ribbon_Dance`, `Butterfly_Flight`, `Planetary_Alignment`, `Heart_Reaction`, `Pedestal_Pulse`, `Touch_Reaction`, `Cosmic_Reconstruction` (plus real morph targets on `ChromeRibbon` and `HeartShell`).
- **Mesh-Level Raycasting:** Tapping the butterfly, heart, planet, ribbon, pedestal, or banner triggers its corresponding GLB animation clip via `THREE.Raycaster`.
- **Platform Reality:** In standard browser camera mode, MediaPipe provides wrist-relative 3D estimation — not world-space ARCore/ARKit tracking. Tapping **Enter Real AR** stops the hand camera cleanly and launches WebXR `immersive-ar` inside Android Chrome (`ar-modes="webxr quick-look"`, no Scene Viewer Google App redirect) or Apple AR Quick Look (`.usdz`) on iPhone Safari.

---

## GLB to USDZ Conversion
Every `.glb` in `assets/models/` has a matching `.usdz` generated with Three.js `USDZExporter` (`three/examples/jsm/exporters/USDZExporter.js`). You can also convert updated `.glb` assets with Apple Reality Converter on macOS or Blender.

---

## Local Testing & HTTPS Deployment
```bash
npx serve unveil-ar-reveal -l 3000
```
Deploy `unveil-ar-reveal/` as a static directory to **Vercel**, **Netlify**, or **GitHub Pages**. Real AR and webcam hand tracking require **HTTPS**.

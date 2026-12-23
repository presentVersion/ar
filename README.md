# UNVEIL — Cinematic Intro & Real AR Experience

A mobile-first, zero-build-step web experience for **UNVEIL** by **Coders' Club, GPREC** (Frontend UI/UX Workshop & Portfolio Creation Competition).

> **Zero fake AR:** All simulated placement, sticky placement, `getUserMedia` camera-behind-canvas, and orientation-locked placement have been completely removed. Real AR is powered exclusively by Google's open-source **`<model-viewer>` v4.0.0** (`webxr scene-viewer quick-look`).

---

## Architecture (Two Distinct Phases)
1. **On-Page Cinematic Intro (NOT AR):**
   - Runs over a dark Y2K backdrop with Three.js `0.170.0` (dot-grid intro, countdown, center-split veil, poster reveal, 4 `.glb` models, floating scrapbook decor/UI panels, particle burst, synced to `assets/audio/track.m4a`).
   - Ends with a **"View in AR"** button (and intro-only **Replay**).
2. **Real 3D & AR Viewer (`<model-viewer>`):**
   - Configured with `ar`, `ar-modes="webxr scene-viewer quick-look"`, `ar-placement="floor"`, `camera-controls`, `autoplay`, and `shadow-intensity="1"`.
   - Event details never pop up automatically — tap **Event details** to open the closable bottom sheet.

---

## Which Device Uses Which AR Mode
| Platform / Browser | AR Mode | Notes |
| :--- | :--- | :--- |
| **Android Chrome (ARCore)** | **WebXR `immersive-ar`** (or Scene Viewer fallback) | Real floor scanning reticle, tap to place, drag across floor, pinch to resize, two-finger rotate, world-locked anchor as you walk around. Uses WebXR `dom-overlay` for the minimal control bar (`Back`, `Reset`, `Big`, `Small`, `Details`). |
| **iPhone Safari (iOS)** | **Apple AR Quick Look** (`.usdz`) | Launches Apple's native ARKit floor-scanning viewer with real `.usdz` models. |
| **Desktop / Unsupported** | **3D Orbit Only** | Displays **`AR not supported on this device`** honestly and offers `<model-viewer>` orbit controls only. |

---

## 3D Model Pairs (`.glb` for Android + `.usdz` for iPhone)
All files live in `assets/models/` with matching base names:
- `unveil-stage.glb` / `unveil-stage.usdz` (hero combined Y2K scrapbook stage)
- `polaroid-frame.glb` / `polaroid-frame.usdz`
- `y2k-chrome-star.glb` / `y2k-chrome-star.usdz`
- `scrapbook-laptop.glb` / `scrapbook-laptop.usdz`
- `pixel-trophy.glb` / `pixel-trophy.usdz`

### Converting `.glb` to `.usdz`
- **Programmatic (Three.js):** Use `USDZExporter` from `three/examples/jsm/exporters/USDZExporter.js` (used to generate the `.usdz` files in this repo).
- **GUI (macOS):** Use **Apple Reality Converter** or **Blender** (glTF export → Reality Converter → `.usdz`).
- **CLI (Blender / usd_from_gltf):** Convert with Y-up, real-world meters, origin at base center (`y = 0`).

---

## Deploy & Test Over HTTPS
Serve `unveil-ar-reveal/` as a static site (no build step) on **Vercel**, **Netlify**, or **GitHub Pages**.
Local quick test:
```bash
npx serve unveil-ar-reveal -l 3000
```
For WebXR AR testing on a real Android device, always open over **HTTPS** (e.g., deployed URL or Cloudflare Tunnel).

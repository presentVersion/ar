# UNVEIL — Interactive AR Event Promo Reveal

A mobile-first, zero-build-step Web AR reveal experience for **UNVEIL** by **Coders' Club, GPREC** (Frontend UI/UX Workshop & Portfolio Creation Competition).

## Quick Start (Local & Deploy)
No `npm install` or bundler is required. Serve the `unveil-ar-reveal/` directory over HTTPS (or `localhost` for testing):

```bash
npx serve unveil-ar-reveal
```

Deploy directly to **Vercel** or **Netlify** as a static directory (`unveil-ar-reveal/`). Camera (`getUserMedia`) and WebXR require **HTTPS** in production.

---

## Three.js Version
- **Pinned Version:** `0.170.0` via `cdn.jsdelivr.net` ES module import map in [index.html](index.html).
- **To upgrade:** Update the version string `three@0.170.0` in the `<script type="importmap">` in `index.html` and the `KTX2Loader` transcoder path in [js/models.js](js/models.js).

---

## Space Sensing Tiers (Android vs iPhone)
1. **Tier 1 — WebXR AR (`immersive-ar`):** Active on **Android Chrome** (ARCore-supported devices). Uses `hit-test`, `dom-overlay`, and optional `anchors` / `plane-detection` to show a floor reticle and anchor the reveal in 3D space.
2. **Tier 2 — Sticky Placement + Gyro Parallax:** Active on **iPhone Safari** and desktop/non-WebXR browsers. **Why iPhone uses the fallback:** iOS Safari does not currently expose the WebXR `immersive-ar` API. Instead, tapping places the scene at an estimated depth over the rear camera feed, requests `DeviceOrientationEvent.requestPermission()` after the user tap for smooth gyro parallax, and grounds the scene with a baked radial contact shadow and soft floor glow ring.

---

## Customizing Event Details (`config/event.json`)
All event text, countdown settings, poster paths, 3D model placements, colors, and beat timings live in [config/event.json](config/event.json):
- `event`: `name`, `organizer`, `tagline`, `description`, `highlights`, `date`, `time`, `venue`, `city`, `ctaLabel`, `ctaUrl`
- `countdown`: `from` (e.g. `3` or `5`) and optional `targetISO` (`"YYYY-MM-DDTHH:MM:SS+05:30"`)
- `poster`: `front` (`assets/images/poster-front.webp`), `back` (`assets/images/poster-back.webp` or `null`), `aspect`
- `models`: up to 4 `.glb` entries (`name`, `file`, `scale`, `position`, `rotation`, `animation`, `delay`)
- `palette`, `fonts`, `timeline` (durations in ms & easing names)

---

## Asset Format Guidelines
- **Images (`assets/images/`):** `.webp` format, `1080px–1440px` tall (max texture size `1024px` on medium/high, `512px` on low quality tier).
- **3D Models (`assets/models/`):** `.glb` (binary glTF 2.0), **Y-up**, real-world **meters**, origin at **base center**, under **4 MB** each, with at most **1 animation clip** per model (or `"bob"` / `"none"` in `event.json`). Draco and KTX2 compressed `.glb` files are supported out of the box via `DRACOLoader` and `KTX2Loader`.

### Image-to-3D Workflow Note
1. Generate or prepare a clean, well-lit image of the object on a plain background.
2. Convert it to `.glb` using an image-to-3D tool (e.g., Tripo3D, Meshy, or Blender).
3. In Blender: set scale to real-world meters (~0.3–0.6 m), ensure **Y-up** on glTF export, place the **origin at base center** (`Z=0, X=0, Y=min`), keep at most 1 animation clip, and export as `.glb` with Draco compression.
4. Verify in [gltf-viewer.donmccurdy.com](https://gltf-viewer.donmccurdy.com/) before dropping into `assets/models/` and referencing in `config/event.json`.

---

## Master Clock, Audio & Musical Cues (`config/timeline.json`)
The experience is driven by a single master clock `t` (seconds) read from `HTMLAudioElement.currentTime` (`assets/audio/track.m4a` with `track.ogg` fallback), with automatic `performance.now()` fallback if audio is unavailable and `>80 ms` drift correction.
- **Audio Licensing Note:** The included `track.m4a` / `track.ogg` is a synthesized placeholder. If you replace it with a commercial or custom track, ensure it is properly licensed for your event.

| Cue Name | Time (`t` sec) | Musical Beat (120 BPM) | Visual Action |
| :--- | :---: | :---: | :--- |
| `idle` | `0.0` | — | Dark vignette, pulsing "Tap to begin" |
| `cameraOn` | `1.0` | Beat 1 | Camera fade-in, first scrapbook & UI panels rise |
| `scan` | `2.2` | Beat 3.4 | `InstancedMesh` dot-grid ripple + floor sweep |
| `hit3` | `4.0` | Beat 7 | Countdown `3` (`easeOutExpo`, blur-to-sharp) |
| `hit2` | `4.5` | Beat 8 | Countdown `2` |
| `hit1` | `5.0` | Beat 9 | Countdown `1` |
| `veilBreak` | `6.0` | Beat 11 | Cloth veil splits down center with glowing accent edge |
| `posterIn` | `7.0` | Beat 13 | Poster scales `0.7 → 1.0` (`easeOutBack`) + light streak |
| `modelsIn` | `8.0` | Beat 15 | 4 `.glb` models rise & spin in (0.25s stagger) |
| `titleIn` | `9.5` | Beat 18 | Letter-by-letter title + masked tagline/date/venue |
| `drop` | `11.0` | Beat 21 | Shockwave ring impact |
| `finale` | `12.5` | Beat 24 | Particle burst, scrapbook bounce, Replay & controls |

---

## Performance Tiers & Budget Caps (`js/budget.js`)
If average frame time exceeds `22 ms` for `2 seconds`, `BudgetManager` permanently steps down one quality tier for the session:
- **High:** 18 decor items, 40 textured quads, 120 glitter particles, 4 floating UI panels, 300 finale particles.
- **Medium:** 12 decor items, 24 textured quads, 60 glitter particles, 3 floating UI panels, 160 finale particles.
- **Low:** 6 decor items, 12 textured quads, 24 glitter particles, 2 floating UI panels, 0 finale particles/shadows.

---

## Controls & Debug
- **During reveal:** Tap anywhere on the canvas to skip the current beat.
- **After reveal:** Tap to place, 1-finger drag to move, 2-finger pinch to scale, 2-finger twist to rotate, double-tap to reset.
- **Bottom bar:** `Big/Small`, `Rotate`, `Hide/Show Poster`, `Flip`, `Replay`.
- **Debug FPS overlay:** Tap the top-right corner badge **5 times** quickly.

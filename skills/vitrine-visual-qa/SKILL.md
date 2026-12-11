---
name: vitrine-visual-qa
description: 'Visual QA, lens optics, and deterministic 60 fps capture for real-time 3D scenes: Gate #0 0.5-second perceptual critique, Chrome CDP perf/remount audits, Stage Protocol, and BT.709 video mastering. Use when verifying live visuals or mastering showcase video.'
---

# Visual QA & Cinematography

Inspect real rendered frames before calling anything done. Automated scripts catch technical
regressions, never aesthetic dishonesty—perceptual truth comes first, backed by deterministic CDP
audits and frame-exact video mastering.

## Gate #0 — 0.5-Second Perceptual Critique & Ruthless Subtraction

Passing console, mesh, and histogram scripts does **not** prove a scene looks convincing. Before
signing off any live build:

1. **Capture 3–5 targeted live views** (disable Depth of Field so blur never masks seams/aliasing):
   - **Hero with HUD** (`1920×1080`) — default landing view.
   - **Wide/short HUD** (`1440×700`) — verifies comfortable framing and zero HUD overlap.
   - **Primary User POV / Alternate angle** — embodied FP/operator view, reverse orbit, or key sightline.
   - **Macro Hero close-up** — contact seating, texture resolution, bevels, and water/glass optics.
2. **Compare directly beside 1–2 real reference images** (photo, architectural plate, film still, or
   art-direction target). Isolated screenshot review causes rapid adaptation to plastic shading,
   wispy volumetrics, and awkward proportions.
3. **Ask brutally:** _"What looks fake, plastic, thin, or uncanny in the first 0.5 seconds?"_
   Uncanny procedural anatomy, translucent single-scatter clouds, uniform roughness, low-res hero
   textures, floating contacts, or unnatural POV fail Gate #0 immediately—fix at the root
   (`vitrine-blender` / `vitrine-threejs-webgpu`) and re-capture.
4. **Ruthless subtraction:** if any secondary effect, mode, or gimmick still looks unconvincing after
   tuning, **delete it 100%** instead of shipping it dialed down to 70%.

## Automated Technical Backstops

Replace `skills/vitrine-visual-qa/` with `<skill-dir>/` when installed externally:

```bash
# 1. Targeted lossless PNGs + console/GPU check + WebGPU p95 + 3x remount leak probe
node skills/vitrine-visual-qa/scripts/capture_stage.mjs \
  --url http://localhost:5173/scenes/<slug> --out /tmp/qa --shots hud,wide-hud,1,2,3 --perf --remount

# 2. Pixel hygiene (add --allow-black-backdrop for deep space / intentional dark-void studios)
python3 skills/vitrine-visual-qa/scripts/image_audit.py /tmp/qa/shot_1.png

# 3. Optional temporal flicker scan when shimmer, shadow acne, or z-fighting is suspected
node skills/vitrine-visual-qa/scripts/capture_stage.mjs \
  --url http://localhost:5173/scenes/<slug> --out /tmp/qa --shots 1 --temporal 60 --hide-particles
python3 skills/vitrine-visual-qa/scripts/image_audit.py /tmp/qa/shot_1.png \
  --temporal-dir /tmp/qa/temporal --ignore-isolated-pixels --heatmap /tmp/qa/flicker.png
```

| Backstop                    | Pass bar                                                                                    | Notes                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Console / GPU errors**    | `0` errors; `isWebGPU: true` on WebGPU targets                                              | Silent WebGL fallback is a blocker                                       |
| **Frame pacing (`--perf`)** | `p95 <= 16.7 ms` (60 fps target)                                                            | Checks rAF p95, `resolveTimestampsAsync('render')` GPU p95, draws & tris |
| **Pixel & banding**         | `<= 0.5%` clip, darkest corner `>= 3` (unless allowed), smooth-gradient banding `<= 0.35`   | `image_audit.py` flags `INSUFFICIENT_SAMPLE` if no smooth lines exist    |
| **Temporal stability**      | Oscillating flicker `<= 0.25%` outside excluded ROIs                                        | Hide snow/rain/sparks via `setParticlesVisible(false)`                   |
| **Disposal (`--remount`)**  | `geometries` & `textures` return to baseline across `3×` mount/unmount                      | Zero upward trend in GPU memory or JS heap                               |
| **Audio (when shipped)**    | True peak `<= -1.0 dBTP`, zero clicks (`ffmpeg -i mix.wav -af ebur128=peak=true -f null -`) | Ambient `-24` to `-18 LUFS`; music/social `-14 LUFS`                     |

**No-browser fallback:** if live rendering is unavailable, state clearly that live visuals are
**unverified**, run static checks (`lint`, `typecheck`, `build`, asset audits, `image_audit.py` on
provided frames), and give the exact `capture_stage.mjs` command for the user.

## Lens Optics, Framing & Judder-Safe Motion

- **Vertical FOV math:** Three.js `PerspectiveCamera.fov` is vertical. Map to full-frame (`24 mm`
  height) via `vFOV = 2 · atan(12 / f)`, `hFOV = 2 · atan(tan(vFOV / 2) · aspect)`. Set `camera.fov`
  directly (`setFocalLength()` assumes `35 mm` gauge).
- **Subject-driven lenses:** embodied FP/interiors `35°–46°` (`≈ 28–38 mm`) at true eye height;
  expansive worlds `30°–50°` (`≈ 24–42 mm`, low `0°–8°` elevation for scale); vehicles/tabletop
  `24°–32°` (`≈ 42–57 mm`, reserve "telephoto" for `<= 20°` / `>= 68 mm`); macro inserts `13°–16°`
  (`85–105 mm`).
- **Dolly-back & framing:** preserve subject size across FOV changes via
  `d₂ = d₁ · tan(v₁ / 2) / tan(v₂ / 2)`. Keep `far / near <= 10 000` (or `reversedDepthBuffer`),
  `8–15%` headroom, `1.5–2×` lead-room, and HUD-free margins at `1440×700`.
- **Judder ceiling:** screen-space drift `Δpx/frame ≈ (ω_deg / fps) · (W / hFOV_deg)` must stay
  **`<= 2–3 px/frame`** without motion blur (`3.5°–6°/s` typical on normal lenses; smoothstep peak
  `1.5 · Θ / T`), or use 180° shutter linear-HDR sub-frame accumulation (`N = 8–16`).

## Deterministic Capture & 60 fps Video Mastering

Step simulations deterministically through `window.__STAGE__`—never wall-clock screen recording:

1. Open `?clean=1` at exact output pixels (`deviceScaleFactor = 1`), wait for `window.__STAGE__` +
   `≈ 1.4 s` settle, then `setManualLoop(true)` → `await reset()` → `6–12` warm-up `stepFrame(1 / fps)`.
2. Advance strictly from `stepFrame`'s `dt` (`elapsed += dt · timeScale`) with zero wall-clock reads
   (`performance.now()`, `Date.now()`, built-in shader `time`) and seeded PRNG. Frame 0 must already
   be finished Shot 1, with an opening beat within `0.15–3.0 s`.

| Deliverable        | Spec                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Showcase 16:9**  | `1920×1080`, **60 fps CFR**, H.264 **High@4.2**, `yuv420p`, **TV range BT.709** (`setparams` + tags), CRF `16`, `16M/32M`, GOP `2 s`, `+faststart` |
| **Vertical 9:16**  | `1080×1920`, **60 fps CFR**, same H.264/BT.709 profile — **reframe natively in 3D**, never blind center-crop                                       |
| **With audio**     | Mux offline WAV: `-c:v copy -c:a aac -b:a 256k -ar 48000 -ac 2 -shortest`                                                                          |
| **Hover / poster** | VP9 WebM (`960×600`, `30 fps`, `lanczos`, CRF `34`, silent, `<= 1.5 MB`) + WebP poster (`q 90`) — never GIF                                        |

```bash
python3 skills/vitrine-visual-qa/scripts/contact_sheet.py master.mp4 -o /tmp/sheet.png --expect-fps 60 --expect-size 1920x1080
```

Run `ffmpeg -f framemd5` on two takes only as an opt-in debug check when non-determinism is observed.

## When to Read Which Reference

Read only the reference(s) matching your current task; do not preload unrelated files.

| Need                                                                                                | Read / Run                                                         |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Gate #0 perceptual failure patterns, lens tables, DoF, judder math, 180° shutter blur               | `references/perceptual-qa-and-lenses.md`                           |
| `StageController` contract, Vanilla / R3F / rAF adapters, JSON cue plans, FFmpeg recorder           | `references/stage-protocol.md`                                     |
| Exact FFmpeg 7+ BT.709 commands, 9:16 reframing, audio mux, VP9/WebP, `ffprobe` & opt-in `framemd5` | `references/ffmpeg-mastering.md`                                   |
| Zero-dependency live CDP screenshot, console/GPU, p95 perf & 3× remount probe                       | `node skills/vitrine-visual-qa/scripts/capture_stage.mjs --help`   |
| Clipping, `#000000` void, smooth-gradient banding & temporal flicker heatmap                        | `python3 skills/vitrine-visual-qa/scripts/image_audit.py --help`   |
| Mastered MP4 `ffprobe` spec audit & timestamped 4×2 contact sheet                                   | `python3 skills/vitrine-visual-qa/scripts/contact_sheet.py --help` |

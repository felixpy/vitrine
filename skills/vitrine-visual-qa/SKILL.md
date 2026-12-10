---
name: vitrine-visual-qa
description: 'Visual QA, lens optics, and deterministic 60fps capture for real-time 3D scenes. Enforces Gate #0 (0.5-second reference-anchored perceptual critique + ruthless subtraction), automated Chrome CDP screenshot/perf/memory backstops (capture_stage.mjs, image_audit.py), subject-driven framing and judder-safe camera motion, Stage Protocol (window.__STAGE__), and locked 60fps BT.709 video mastering (contact_sheet.py). Use when: verifying a live WebGPU/WebGL scene, diagnosing fake/uncanny visuals, choosing lenses or camera moves, wiring window.__STAGE__, or encoding/auditing showcase videos and hover previews. Not for: concept ideation (vitrine-director), Blender modeling (vitrine-blender), shader/LookDev authoring (vitrine-threejs-webgpu), audio synthesis (vitrine-soundscape), or live-streaming OBS setups.'
---

# Visual QA & Cinematography

Inspect real rendered frames before calling anything done. Automated pixel and mesh scripts catch
technical regressions, never aesthetic dishonesty — so perceptual truth always comes first, backed
by fast zero-ceremony automated audits and frame-exact video mastering.

## Gate #0 — 0.5-Second Perceptual Critique & Ruthless Subtraction

Passing console, mesh, and histogram scripts does **not** mean a scene looks convincing. Before
signing off any live build:

1. **Capture 3–5 targeted live views** covering the real experience (disable Depth of Field so blur
   cannot mask seams or aliasing):
   - **Hero with HUD** (`1920×1080`) — default landing view.
   - **Wide/short HUD** (`1440×700`) — verifies comfortable framing and zero HUD overlap.
   - **Primary User POV / Alternate angle** — embodied first-person/operator view, reverse orbit, or
     key interior sightline.
   - **Macro Hero close-up** — contact seating, material texture resolution, edge bevels, and water
     or glass optics.
2. **Compare directly alongside 1–2 real reference images** (photograph, architectural plate, film
   still, or art-direction target). Isolated screenshot review induces rapid visual adaptation to
   plastic shading, wispy volumetrics, and awkward proportions.
3. **Ask brutally:** _"What looks fake, plastic, thin, or uncanny in the first 0.5 seconds?"_
   - Uncanny procedural anatomy/limbs, translucent single-scatter clouds/fog, uniform plastic
     roughness, low-res hero textures, floating contacts, or unnatural camera POV fail Gate #0
     immediately — fix them at the root (`vitrine-blender` or `vitrine-threejs-webgpu`) and
     re-capture fresh frames.
4. **Ruthless subtraction:** if any secondary effect, showcase mode, or decorative gimmick still
   reads as unconvincing after tuning, **delete it 100%**. Never ship a weak effect dialed down to
   70% — removing a fake detail raises the credibility of the entire scene.

## Automated Technical Backstops

Run fast deterministic checks alongside visual inspection — no multi-round scorecard paperwork
(paths below are relative to the repo root; replace `skills/vitrine-visual-qa/` with `<skill-dir>/`
when installed externally):

```bash
# 1. Capture targeted lossless PNG views + console/GPU check + WebGPU p95 + 3x in-SPA remount probe
node skills/vitrine-visual-qa/scripts/capture_stage.mjs \
  --url http://localhost:5173/scenes/<slug> \
  --out /tmp/qa --shots hud,wide-hud,1,2,3 --perf --remount

# 2. Pixel hygiene: clipping <= 0.5%, accidental #000000 void, smooth-gradient banding <= 0.35
python3 skills/vitrine-visual-qa/scripts/image_audit.py /tmp/qa/shot_1.png
# Add --allow-black-backdrop for deep space or intentional dark-void studios

# 3. Optional temporal flicker scan (when shimmers, shadow acne, or z-fighting are suspected)
node skills/vitrine-visual-qa/scripts/capture_stage.mjs \
  --url http://localhost:5173/scenes/<slug> \
  --out /tmp/qa --shots 1 --temporal 60 --hide-particles
python3 skills/vitrine-visual-qa/scripts/image_audit.py /tmp/qa/shot_1.png \
  --temporal-dir /tmp/qa/temporal --ignore-isolated-pixels --heatmap /tmp/qa/flicker.png
```

| Backstop                       | Pass bar                                                                                    | Notes                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Console, page & GPU errors** | `0` errors                                                                                  | Verify `isWebGPU: true` on WebGPU targets (silent WebGL fallback is a blocker)      |
| **Frame pacing (`--perf`)**    | Smooth interactive FPS (`p95 <= 16.7 ms` target for 60 fps showcase)                        | Checks rAF frame-time p95, `resolveTimestampsAsync('render')` GPU p95, draws & tris |
| **Pixel & gradient hygiene**   | `<= 0.5%` clip, darkest corner `>= 3` (unless `--allow-black-backdrop`), banding `<= 0.35`  | `image_audit.py` flags `INSUFFICIENT_SAMPLE` if no smooth gradient lines exist      |
| **Temporal stability**         | Oscillating flicker `<= 0.25%` outside excluded ROIs                                        | Hide transient snow/rain/sparks via `setParticlesVisible(false)` during capture     |
| **Disposal (`--remount`)**     | `geometries` and `textures` return to baseline across 3× mount/unmount                      | Zero upward trend in renderer memory or JS heap                                     |
| **Audio (when shipped)**       | True peak `<= -1.0 dBTP`, zero clicks (`ffmpeg -i mix.wav -af ebur128=peak=true -f null -`) | Ambient beds `-24` to `-18 LUFS`; music/social masters `-14 LUFS`                   |

**No-browser fallback:** if live rendering is unavailable, state clearly that live visuals were not
inspected, run static checks (lint, typecheck, build, Blender asset scripts, `image_audit.py` on
any user-provided frames), mark live visual QA **unverified**, and provide the exact
`capture_stage.mjs` command for the user to run.

## Lens Optics, Framing & Camera Motion

Let the subject dictate lens and vantage — never default every scene to a tabletop diorama lens:

- **Vertical FOV math:** Three.js `PerspectiveCamera.fov` is vertical. Map to full-frame (`24 mm`
  sensor height) with `vFOV = 2 · atan(12 / f)` and `hFOV = 2 · atan(tan(vFOV / 2) · aspect)`. Set
  `camera.fov` directly (`setFocalLength()` uses a `35 mm` gauge and diverges).
- **Subject-driven lenses:**
  - **Embodied first-person / operator / interiors:** `35°–46°` vFOV (`≈ 28–38 mm`), authentic
    physical eye height and seating position.
  - **Expansive worlds / wide horizons:** `30°–50°` vFOV (`≈ 24–42 mm`); low elevation (`0°–8°`)
    conveys monumental scale.
  - **Contained objects / vehicles / tabletop scenes:** `24°–32°` vFOV (`≈ 42–57 mm`, normal to
    short-tele — reserve "telephoto" strictly for `<= 20°` vFOV / `>= 68 mm`).
  - **Macro detail inserts:** `13°–16°` vFOV (`85–105 mm`), focal point on a rule-of-thirds node.
- **Dolly-back on FOV change:** preserve subject size with
  `d₂ = d₁ · tan(v₁ / 2) / tan(v₂ / 2)`. Keep `far / near <= 10 000` (or `reversedDepthBuffer` for
  planetary scales), `8–15%` headroom, `1.5–2×` lead-room, and HUD-free margins at `1440×700`.
- **Judder-safe motion:** screen-space edge drift `Δpx/frame ≈ (ω_deg / fps) · (W / hFOV_deg)` must
  stay **`<= 2–3 px/frame`** without motion blur (`3.5°–6°/s` typical on normal lenses; tighter on
  telephoto). Ease moves with smoothstep (`peak = 1.5 · Θ / T`), or use 180° shutter linear-HDR
  sub-frame accumulation (`N = 8–16`) for fast motion.

## Deterministic Capture & 60fps Video Mastering

For showcase videos and gallery previews, never rely on wall-clock screen recording — step the
simulation deterministically through the Stage Protocol (`window.__STAGE__`):

1. Open the scene with `?clean=1` at exact output dimensions (`deviceScaleFactor = 1`), wait for
   `window.__STAGE__` readiness + `≈ 1.4 s` pipeline settle, then call `setManualLoop(true)` →
   `await reset()` → `6–12` warm-up `stepFrame(1 / fps)` calls.
2. Inside the scene, advance strictly from `stepFrame`'s `dt` (`elapsed += dt · timeScale`) with
   zero wall-clock reads (`performance.now()`, `Date.now()`, built-in shader `time`) and seeded
   randomness.
3. Frame 0 must already be finished Shot 1, with one concept-fit opening beat within `0.15–3.0 s`.
4. Encode and audit against platform-safe specs:

| Deliverable                | Spec                                                                                                                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Showcase 16:9**          | `1920×1080`, locked **60 fps CFR**, H.264 **High@4.2**, `yuv420p`, **TV range**, explicit **BT.709** (`setparams` + output tags), CRF `16`, `maxrate 16M` / `bufsize 32M`, GOP `2 s`, `+faststart` |
| **Vertical 9:16**          | `1080×1920`, locked **60 fps CFR**, same H.264/BT.709 profile — **reframe natively in 3D**, never blind center-crop 16:9                                                                           |
| **With audio**             | Mux offline-rendered WAV with `-c:v copy -c:a aac -b:a 256k -ar 48000 -ac 2 -shortest`                                                                                                             |
| **Hover preview & poster** | VP9 WebM (`960×600`, `30 fps`, `lanczos`, CRF `34`, silent, `<= 1.5 MB`) + WebP poster (`q 90`) — never GIF                                                                                        |

Audit every exported MP4 and inspect pacing on one contact sheet:

```bash
python3 skills/vitrine-visual-qa/scripts/contact_sheet.py master.mp4 -o /tmp/sheet.png --expect-fps 60 --expect-size 1920x1080
```

Run `ffmpeg -f framemd5` on two takes **only** as an opt-in debug check when non-determinism
(drifting cues, inconsistent takes, or suspected wall-clock leaks) is observed.

## When to Read Which Reference

Read only the reference(s) matching your current task; do not preload unrelated files.

| Need                                                                                                | Read / run                                                         |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Gate #0 perceptual failure patterns, lens tables, DoF, judder math, 180° shutter blur               | `references/perceptual-qa-and-lenses.md`                           |
| `StageController` contract, Vanilla / R3F / rAF adapters, JSON cue plans, FFmpeg recorder           | `references/stage-protocol.md`                                     |
| Exact FFmpeg 7+ BT.709 commands, 9:16 reframing, audio mux, VP9/WebP, `ffprobe` & opt-in `framemd5` | `references/ffmpeg-mastering.md`                                   |
| Zero-dependency live CDP screenshot, console/GPU, p95 perf & 3× remount probe                       | `node skills/vitrine-visual-qa/scripts/capture_stage.mjs --help`   |
| Clipping, `#000000` void, smooth-gradient banding & temporal flicker heatmap                        | `python3 skills/vitrine-visual-qa/scripts/image_audit.py --help`   |
| Mastered MP4 `ffprobe` spec audit & timestamped 4×2 contact sheet                                   | `python3 skills/vitrine-visual-qa/scripts/contact_sheet.py --help` |

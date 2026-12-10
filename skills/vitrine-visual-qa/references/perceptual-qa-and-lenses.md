# Perceptual QA, Lens Optics & Camera Motion

Purpose: high-leverage visual judgment and camera craft for real-time 3D scenes — catching what
reads as fake in the first 0.5 seconds, framing any subject with intentional optics, and keeping
camera movement free of judder.

## Contents

1. Gate #0: 0.5-second perceptual failure patterns
2. Lens optics & subject-driven framing
3. Depth of field
4. Camera movement, judder limits & counter-rotation
5. First-3-seconds hook & 180° shutter motion blur

---

## 1. Gate #0: 0.5-Second Perceptual Failure Patterns

Automated mesh, grounding, and pixel checks confirm hygiene, not believability. Always view live
captures directly alongside 1–2 real reference images (photograph, architectural plate, film still,
or art-direction reference) to defeat visual adaptation, then veto any of these immediately:

| Failure pattern                                | What the human eye catches in 0.5 s                                                                                                                                                                 | Fix or ruthless cut                                                                                                                                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Uncanny procedural anatomy**                 | Tubular limbs, balloon torsos, stiff mannequin silhouettes, or smooth-clay faces assembled from code primitives                                                                                     | **Stop polishing primitives.** Pivot modality: import/retarget a sculpted mesh, reframe around an achievable hard-surface/first-person anchor, or commit explicitly to a deliberate stylized idiom.   |
| **Thin, wispy, or noisy volumetrics**          | Translucent single-scatter clouds, smoke, or fog that read as cotton fuzz instead of dense lit mass                                                                                                 | Raise extinction so cores reach true opacity (`T -> 0`), add multi-scattering energy conservation and temporal accumulation, or remove the layer if it cannot hold solid volume.                      |
| **Flat, toy-like, or plastic surfaces**        | Uniform roughness across distinct materials, uncalibrated albedo/F0, missing macro-to-micro detail breakup, blurry low-res textures on close-up hero surfaces                                       | Author multi-scale roughness/albedo variation (`vitrine-threejs-webgpu`), upgrade hero texture resolution for macro viewing distances, and verify lighting contrast ratio instead of flat `1:1` fill. |
| **Awkward or ungrounded camera POV**           | Wrong eye height, unnatural symmetry (e.g., dead-center POV where a real observer sits off-center or framed by foreground structure), fish-eye edge stretch, or HUD covering the hero at `1440×700` | Match lens and eye coordinates to real physical vantage points; check HUD margins across both `1920×1080` and wide/short `1440×700` viewports.                                                        |
| **Half-baked secondary gimmicks & weak modes** | Unconvincing procedural flashes, repetitive particle loops, or thin showcase presets that drag down the main work                                                                                   | **Ruthless subtraction — delete 100%.** Never dial an unconvincing effect down to 70% and ship it; a leaner scene with zero weak elements reads dramatically stronger.                                |
| **Broken physical causality & contact**        | Floating props, detached shadows, glowing cutaway edges, rain falling under shelter, or conflicting wind directions                                                                                 | Fix contact/embedding at the source (`vitrine-blender`), unify wind/occlusion drivers (`vitrine-threejs-webgpu`), and inspect grazing/macro angles inside reachable camera bounds.                    |

**Debug-camera rule:** defects visible _only_ from debug angles outside the user's reachable camera
bounds are secondary polish — prioritize anything visible in default framing, reachable orbits, or
primary operator/walkthrough sightlines.

---

## 2. Lens Optics & Subject-Driven Framing

Most real-time engines (Three.js `PerspectiveCamera.fov`, R3F, Babylon vertical `fovMode`) take
**vertical** FOV in degrees. Map to 35 mm full-frame (`36 × 24 mm`, 24 mm sensor height):

- `vFOV = 2 · atan(12 / f)` and `f = 12 / tan(vFOV / 2)`
- `hFOV = 2 · atan(tan(vFOV / 2) · aspect)` (`16:9` → `1.778`; `9:16` → `0.5625`)

| Focal (mm) | Class             | vFOV  | hFOV @16:9 | Best fit                                                                                      |
| ---------- | ----------------- | ----- | ---------- | --------------------------------------------------------------------------------------------- |
| 18         | Ultra-wide        | 67.4° | 99.7°      | Deliberate vast/cramped perspective; avoid as an accidental default (stretches corners)       |
| 24         | Wide              | 53.1° | 83.3°      | Vast open landscapes, sweeping horizons, tight interiors                                      |
| 35         | Wide-normal       | 37.8° | 62.7°      | Natural human-eye wide; first-person walkthroughs, embodied operator views, full-bleed worlds |
| 50         | Normal            | 27.0° | 46.2°      | Neutral perspective; hero objects, vehicles, grounded human-scale subjects                    |
| 57         | Short-tele        | 23.8° | 41.0°      | Clean silhouette compression for contained objects, products, and dioramas                    |
| 85         | Telephoto         | 16.1° | 28.2°      | Portrait / detail compression (reserve "telephoto" strictly for `vFOV <= 20°` / `f >= 68 mm`) |
| 100        | Telephoto / macro | 13.7° | 24.1°      | Macro detail inserts (`90–105 mm` eq., `13°–15°` vFOV)                                        |
| 135        | Long telephoto    | 10.2° | 18.0°      | Strong depth-plane compression; requires long dolly and tight near/far                        |

### Choosing framing by subject (no single-archetype default)

- **Embodied first-person / operator / interior walk-throughs:** `35°–46°` vFOV (`≈ 28–38 mm` eq.,
  `~38°` balanced default). Place the camera at authentic human eye height (`~1.65 m` standing, or
  true seated/operator coordinates) with unobstructed primary sightlines.
- **Open horizons / vast worlds / architectural scale:** `30°–50°` vFOV (`≈ 24–42 mm` eq.). Drop
  camera elevation to `0°–8°` when you want monumental weight.
- **Contained objects / vehicles / tabletop scenes:** `24°–32°` vFOV (`≈ 42–57 mm` eq., normal to
  short-tele) to avoid wide-angle phone-photo distortion; target `55–70%` frame height with
  `8–15%` headroom and clear margins around HUD overlays.
- **Macro / detail inserts:** `13°–16°` vFOV (`85–105 mm` eq.), placing the focal detail on a
  rule-of-thirds intersection.

### Distance & precision math

- Narrowing FOV while preserving apparent subject height requires dollying back by:
  `d₂ = d₁ · tan(v₁ / 2) / tan(v₂ / 2)`
- Tighten `camera.near` and keep `far / near <= 10 000` (or enable `reversedDepthBuffer` for
  planetary/vast worlds) to prevent depth-buffer z-fighting.
- Three.js `camera.setFocalLength()` uses `filmGauge` (`35 mm`) across the wider side, which
  diverges from the vertical table above; set `camera.fov` directly from `2 · atan(12 / f)`.
- **Headroom & lead-room:** leave `8–15%` breathing room above the top silhouette, and give facing
  or moving subjects `1.5–2×` more open space ahead of their gaze/travel direction than behind.

---

## 3. Depth of Field

- Use DoF selectively to separate a focal subject from a busy background in close-up or detail
  shots. Set focus distance to `camera -> hero bounding-sphere center`, not the orbit pivot when
  they differ.
- Full-frame feel: `f/1.4–2.8` signals miniature/macro scale (use intentionally); `f/4–8` reads
  natural; `>= f/11` keeps deep focus.
- **Focal-length scaling:** `CoC ∝ f²` at **fixed subject distance**; at **matched subject size**
  (dollying back proportionally as `f` rises), background blur scales approximately linearly with
  `f` (`CoC ∝ f / N` for distant backgrounds).
- **Disable DoF in QA stills** so blur cannot mask contact gaps, seams, or aliasing.
- Drive rack-focus pulls strictly from stepped `elapsed`, never wall-clock lerps.

---

## 4. Camera Movement, Judder Limits & Counter-Rotation

Match the camera verb to the subject instead of orbiting everything:

- **Locked-off (static):** tripod stillness that lets subject motion, weather, or light lead.
- **Slow orbit:** smooth arc around a focal pivot, bounded by judder math below.
- **Push-in (dolly-in):** slow travel along the sightline to build intimacy or enter detail.
- **Crane / jib reveal:** vertical rise or drop past foreground occlusion to reveal scale.
- **Lateral truck (parallax):** sideways translation perpendicular to the lens axis to separate
  foreground, midground, and background depth planes.
- **Subtle handheld drift:** low-frequency seeded-noise drift (`<= 0.2°–0.5°` RMS at `0.2–0.6 Hz`)
  for documentary presence; never unmotivated camera shake.

### Screen-space judder limit

On high-contrast edges moving across the frame without motion blur:

```text
Δpx/frame ≈ (ω_deg / fps) · (W / hFOV_deg)
```

For a feature at offset `δ` from the orbit pivot at distance `r`, scale by `|δ| / r`; distant
backgrounds traverse at full `ω_deg`. Target **`<= 2–3 px/frame`** without motion blur:

- `1920 px`, `60 fps`, `50 mm` (`hFOV = 46.2°`) → `3 px/frame` caps `ω <= 4.3°/s`.
- `1920 px`, `60 fps`, `135 mm` (`hFOV = 18.0°`) → `3 px/frame` tightens the cap to `ω <= 1.7°/s`.
- Baseline azimuth speed on normal/short-tele lenses: **`3.5°–6°/s`** (hard cap `<= 10°/s` on
  wide/normal lenses without motion blur).
- Ease moves with `smoothstep(u) = u²(3 − 2u)` (peak speed `1.5 · Θ / T`) or smootherstep
  (`1.875 · Θ / T`), requiring `T >= 1.5 · Θ / ω_max` (a `30°` eased orbit at `6°/s` peak needs
  `>= 7.5 s`). Keep polar drift `<= 1/4` of azimuth travel.
- Pointer-drag orbit conversion: `Δθ_deg = 360 · Δpx · rotateSpeed / H`, so
  `Δpx = Δθ_deg · H / (360 · rotateSpeed)`.

### Counter-rotation for rotating subjects

When the focal subject itself rotates (turntable, wheel, planet), viewers perceive relative angular
rate `ω_rel = ω_subject − ω_camera`:

- Hold the read: `ω_camera = ω_subject`.
- Slow reveal: `ω_camera = ω_subject ∓ 5°/s` so `|ω_rel|` sits in `3.5°–6°/s`, while keeping
  `|ω_camera|` within the screen-space judder limit so the background stays calm.

---

## 5. First-3-Seconds Hook & 180° Shutter Motion Blur

### Opening hook budget (for showcase videos & hover previews)

| Window       | Target                                                                                |
| ------------ | ------------------------------------------------------------------------------------- |
| `0.0–0.5 s`  | Frame 0 is already finished Shot 1 (no loader, no black frame, no fade-in)            |
| `0.15–3.0 s` | **One** concept-fit beat (`motion event`, `light shift`, or `camera reveal`)          |
| `3.0–5.0 s`  | First structural shift (cut to detail shot, start camera move, or settle into action) |

Cut on action (never mid-ease-in), alternate beats and rest every `2–4 s`, and return cleanly to
Shot 1 when exporting a seamless loop.

### 180° shutter accumulation

Film shutters expose for half the frame interval (`shutter = 0.5 / fps`, i.e. `1/120 s` at
`60 fps`). For fast subjects or camera moves exceeding `3 px/frame`, accumulate `N = 8–16` evenly
spaced sub-frames inside `stepFrame(dt)` across `[t, t + 0.5 · dt]` (`dt_sub = 0.5 · dt / N`, then
advance the dark-shutter half `0.5 · dt` without accumulating). Average samples in **linear HDR**
before tone mapping and output encoding — averaging sRGB turns bright specular highlights gray.
Disable accumulation for QA stills and fast drafts.

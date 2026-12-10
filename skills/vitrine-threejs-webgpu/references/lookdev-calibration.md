# LookDev Calibration & Visual Diagnostics

Realism — and believable stylization — is internal consistency: scale, light, material, and motion
agree with the scene's creative intent, and anything unconvincing is subtracted rather than masked.
Calibrate against live rendered pixels; do not treat these tables as pre-code paperwork.

## Contents

1. Metric scale, grounding & contact occlusion
2. Color pipeline, EV exposure, practical lamps & white balance
3. PBR albedo, metalness, roughness breakup & special classes
4. Weathering, double-darkening & specular anti-aliasing
5. Motivated lighting ratios & backdrop separation
6. Causality, foliage mips & ruthless subtraction
7. Symptom → diagnosis & fix table

---

## 1. Metric Scale, Grounding & Contact Occlusion

1 world unit = 1 meter across modeling, physics (`g = 9.81 m/s²`), fog, light falloff, and audio
distances. Model at true size and move the camera — never uniformly scale a scene to fit a viewport.
Convert Blender Z-up to glTF/Three.js Y-up once at export.

### Reference dimensions (meters)

| Category              | Reference dimensions                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Architecture**      | Stair riser `0.15–0.18`, tread `0.28–0.30` (`2R + T ≈ 0.63`); handrail `0.86–1.0`; door `0.85 × 2.05` (trim `0.06–0.09`); ceiling `2.4–3.0` residential / `3.5–6` hall; window sill `0.8–1.1`; counter `0.9`, table `0.74`, chair seat `0.45`; curb `0.10–0.18`; lane `3.0–3.7`; street lamp `4–6` residential / `8–12` arterial; brick `0.215 × 0.102 × 0.065`; plank `0.1–0.2` wide × `20 mm` thick |
| **Figures & objects** | Adult human `1.6–1.85` (eye height `1.55–1.70`, default `1.65`); hand span `~0.2`; mug `0.10 × 0.08`; bicycle `1.7` long (wheel `0.7`); car `4.2–4.9 × 1.8 × 1.45`; skiff `3–6 × 1.2–1.8`                                                                                                                                                                                                             |
| **Nature**            | Conifer `15–40` (trunk `0.3–1.0`); grass `0.05–0.6` (clumped); pebbles `4–64 mm`, cobbles `64–256 mm`, boulders `> 256 mm`; raindrop `0.5–4 mm` (`~9 m/s`); snowflake `2–5 mm` (`0.5–1.5 m/s`); gravel/sand repose `30°–35°`                                                                                                                                                                          |

### Contact & grounding rules (for grounded subjects)

- **Zero visible gap at macro range:** feet, hulls, bases, and plinths rest cleanly on their
  support. Architecture meets ground via footings, curbs, or skirting.
- **Embed natural mass:** sink boulders/rocks `10–30%` into soil or sand; flare tree roots into
  ground; surround large rocks with scree. Heavy objects deform soft supports (snow/sand collars).
- **Contact occlusion:** pair baked multi-ray AO (`0.3–1.0 m` props, `1–3 m` buildings; indirect
  only) with tight directional shadow bias (prevent peter-panning) and optional screen-space GTAO
  as a supplement (never the sole contact cue).
- **Waterlines:** darken porous solids `20–50%` and drop roughness to `0.05–0.20` in a `2–15 cm`
  wetting band above the waterline; share the exact wave height function across surface and any
  cutaway wall meniscus (see `optical-water-and-caustics.md`).
- **Scale cues:** place a familiar ergonomic cue near the hero, match texture texel density and
  motion period to size (large trees sway over `2–6 s`), and avoid heavy tilt-shift DoF unless
  miniature scale is intentional.

---

## 2. Color Pipeline, EV Exposure, Practical Lamps & White Balance

Linear HDR workflow → exposure (EV) → linear lens bloom (`1–4%` mix) → single filmic tone mapper →
display OETF (`renderOutput()`) → post-OETF display-space TPDF `±1 LSB` dither (see
`post-and-shadows.md` §1–§3 for the canonical Three.js WebGPU `RenderPipeline` implementation).

### Texture color-space contract

| Map type                                                          | Color space             | Failure tell if wrong                                                  |
| ----------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| Base color / albedo / emissive / UI                               | `SRGBColorSpace`        | Linear-tagged albedo washes out pastel                                 |
| Normal / roughness / metalness / AO / ARM / height / masks / HDRI | `NoColorSpace` (linear) | sRGB-tagged normals shade lopsided; sRGB roughness reads overly glossy |

Hex literals parsed by `THREE.Color('#5b4a3a')` decode from sRGB to linear automatically — never
pre-darken hex values manually.

### Tone mapping & 18% gray calibration

| Operator                    | Character                                                     | Where `0.18` linear gray lands (sRGB)     | Use when                                                |
| --------------------------- | ------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------- |
| **`AgXToneMapping`**        | Wide latitude, clean highlight desaturation, minimal hue skew | `~0.46–0.49`                              | Default for naturalistic and practical-lit night scenes |
| **`ACESFilmicToneMapping`** | Punchy contrast, deeper toe; bright blues/reds skew slightly  | `~0.46–0.50` (Three.js `1/0.6` pre-scale) | Commercial punch, bright daylight hero frames           |
| **`NeutralToneMapping`**    | Faithful base-color hue and saturation                        | `~0.46`                                   | Product swatches and material inspection                |

Every `+1 EV` doubles linear luminance (`2^EV`). Lock exposure during QA/capture (avoid auto-exposure
pumping). Stay either in physical units across all lights or in consistent relative units — never mix.

### Practical light intensities & color temperature

In Three.js physical lights mode, `PointLight`/`SpotLight.intensity` is in **candela** (`.power`
sets **lumens**, `cd = lm / (4π)` isotropic or `lm / Ω` for spot cones) and `DirectionalLight.intensity`
is in **lux** (`lm/m²`). Direct sun `~100,000 lux`, overcast sky `1,000–10,000 lux`, home interior
`100–500 lux`, full moonlight `0.1–0.3 lux`.

| Practical source        | Real output           | Engine scale (physical) | Typical color temp             |
| ----------------------- | --------------------- | ----------------------- | ------------------------------ |
| Wax candle / match      | `~1 cd` (`12.5 lm`)   | Point `~1 cd`           | `1800–1900 K`                  |
| Oil / camp lantern      | `10–60 lm` (`1–5 cd`) | Point `1–5 cd`          | `1900–2200 K`                  |
| 60 W-eq. LED bulb       | `~800 lm` (`64 cd`)   | Point `~64 cd`          | `2700–3200 K`                  |
| Desk / reading lamp     | `300–600 lm` (cone)   | Spot `150–350 cd` axial | `2700–3500 K`                  |
| Street lamp (HPS / LED) | `5,000–30,000 lm`     | Spot `1,500–8,000 cd`   | `2000–2200 K` (HPS) / `4000 K` |
| Car low-beam (each)     | `1,200–3,000 lm`      | Tight spot `10,000+ cd` | `3200–5500 K`                  |
| Screen / lit shop sign  | `300–2,000 cd/m²`     | Emissive scaled to EV   | Scene-motivated                |

Reference daylight/sky temperatures: golden-hour sun `3000–4000 K`, midday sun `5200–5800 K`,
overcast sky `6500–7500 K`, clear blue sky fill `8000–12000 K`. Full moonlight is physically
`~4100 K` but typically grades cool (`7000–9000 K`) to match human Purkinje night perception.

### Black levels & backdrops

No lit terrestrial surface renders `#000000`. Keep darkest meaningful output values `>= ~2–4%`
(`sRGB 5–10 / 255`) and pair studio/diorama scenes with a designed radial gradient backdrop
(`#1c2533 → #0b0f16` + post-OETF TPDF dither). **Valid `#000000` exceptions:** orbital/deep-space
scenes and deliberate high-contrast dark-void studio/abstract lighting.

---

## 3. PBR Albedo, Metalness, Roughness Breakup & Special Classes

### Linear diffuse albedo (unlit reflectance; distinct from dielectric F0)

Natural diffuse surfaces span `~0.02–0.90` linear (most everyday surfaces `0.05–0.50`). Keep natural
HSV saturation moderate (`<= ~60%` sRGB unless painted/dyed) and delight photographic textures.

| Material                             | Linear diffuse albedo | Notes                                        |
| ------------------------------------ | --------------------- | -------------------------------------------- |
| Fresh snow                           | `0.80–0.90`           | Brightest natural diffuse                    |
| White paint / plaster                | `0.70–0.85`           | Never `1.0`                                  |
| Dry concrete / granite               | `0.20–0.45`           | Wet concrete drops `×0.5–0.7`                |
| Dry soil / sand / weathered wood     | `0.12–0.40`           | Wet soil drops `×0.4–0.6`                    |
| Aged asphalt / green foliage / grass | `0.05–0.20`           | Fresh asphalt `0.04–0.06`; avoid neon greens |
| Charcoal / soot                      | `0.02–0.04`           | Darkest natural diffuse                      |
| Human skin                           | `0.15–0.60`           | Requires subsurface scattering               |

### Metalness

Binary (`0` dielectric, `1` conductor), with intermediate values only at AA transitions or partial
dust/oxide films. Conductors have zero diffuse; base color stores **F0 specular tint** (iron
`~0.56`, aluminum `~0.91`, gold `(1.0, 0.77, 0.34)`, copper `(0.95, 0.64, 0.54)`). Rust, paint, oil,
and grime on metal are dielectrics (`metalness = 0`). Metals require a matched PMREM/HDRI environment
or render black.

### Roughness & surface craft

| Surface                      | Perceptual roughness |
| ---------------------------- | -------------------- |
| Still water, polished glass  | `0.00–0.05`          |
| Wet surfaces, gloss varnish  | `0.05–0.20`          |
| Polished metal, gloss paint  | `0.10–0.30`          |
| Satin paint, worn metal      | `0.30–0.50`          |
| Matte plastic, skin          | `0.40–0.60`          |
| Concrete, stone, raw wood    | `0.60–0.90`          |
| Woven fabric, dry soil, snow | `0.80–1.00`          |

A single flat scalar roughness immediately reads as CG. For lived-in worlds, layer **macro**
(meters, `±0.1–0.2` moisture/wear), **meso** (centimeters, grain/brush/scratches), and **micro**
(millimeters, normals + roughness AA), correlated with albedo and height (puddles darker & smoother;
dust lighter & rougher; handled edges smoother). For **luxury products, optics, or minimalist
ArchViz**, do not force grime — sell craft through clean chamfers (`2–10 mm` bevels), anisotropic
brushing, thin-film coatings, and specular precision.

### Special PBR material classes

| Parameter              | Physical values                                                                                           | Calibration rule                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **Dielectric `F0`**    | Ice `0.018`, water `0.02`, glass/plastic `0.04`, quartz `0.046`, gems up to `0.17`                        | `F0 = ((n - 1)/(n + 1))²`; never leave water at default `0.04` |
| **`IOR`**              | Air `1.00`, ice `1.31`, water `1.333`, acrylic `1.49`, glass `1.50–1.52`, sapphire `1.77`, diamond `2.42` | Drives both Fresnel and refraction                             |
| **Transmission**       | Thin-walled (`thickness = 0`, panes/bubbles) vs. solid (`thickness > 0` + Beer–Lambert attenuation)       | Solid glass/water needs real thickness/absorption              |
| **Subsurface (SSS)**   | Skin (`1–3 cm` red scatter), wax/marble (`2–10 cm`), thin leaves (backlit wrap)                           | Prevents opaque clay look under backlight                      |
| **Clearcoat**          | Car paint, varnish, wet asphalt (`ior ~1.5`, `clearcoatRoughness 0.02–0.10`)                              | Crisp top specular over rough/metallic base                    |
| **Sheen**              | Velvet, wool, moss, suede (`sheenRoughness 0.4–0.8`)                                                      | Grazing retro-reflection without gloss                         |
| **Anisotropy**         | Brushed metal, silk, vinyl grooves, hair                                                                  | Align tangents to machining/fiber direction                    |
| **Specular occlusion** | `clamp(pow(ndotv + ao, exp2(-16 * r - 1)) - 1 + ao, 0, 1)`                                                | Stops deep crevices from reflecting bright sky IBL             |

---

## 4. Weathering, Double-Darkening & Specular Anti-Aliasing

### Physics-driven weathering

Drive masks from world normal, baked AO/cavity, curvature, and height — never tile flat grunge:

- **Gravity / water:** dark vertical streaks & mineral stains below sills, bolts, eaves.
- **Dust / snow:** up-facing (`normalWorld.y > 0.6`), lighter, rougher, desaturated.
- **Moisture:** ground/waterline proximity and shaded faces — darker albedo, lower roughness, moss.
- **Wear / corrosion:** convex edges polish smooth or chip to base layer; ferrous crevices rust matte.

### Avoid double-darkening

Dark albedo × dark tint × baked AO in albedo × runtime AO × shadow = black mud. Assign **one owner
per darkening term**: albedo stores unlit reflectance only; AO modulates **indirect** light only;
normalize color tints by luminance (`tint / luma(tint)`) when shifting hue without darkening.

### Specular highlight compression & Toksvig normal-variance AA

- **Bounded HDR compression:** never use `s / (1 + s)` (asymptotically caps at `1.0`, killing valid
  HDR glints). Compress extreme specular fireflies before bloom with **`s_comp = (M * s) / (M + s)`**
  (`M ≈ 8–16`), preserving HDR peaks above `1.0` while eliminating `100+` pulsing pixels.
- **Screen-space normal-variance AA (Toksvig):** widen perceptual roughness where normals vary
  sharply across a pixel quad:

```ts
// TSL / GLSL conceptual formula (apply to perceptual roughness before lighting):
// dndu = dFdx(N); dndv = dFdy(N);
// variance = clamp(0.25 * (dot(dndu, dndu) + dot(dndv, dndv)), 0.0, 0.18);
// roughnessAA = sqrt(clamp(roughness * roughness + variance, 0.0, 1.0));
```

---

## 5. Motivated Lighting Ratios & Backdrop Separation

Every light needs a visible emitter or clear off-screen sky/sun geometry. Limit distinct light hues
to at most three (one key, one contrasting accent, neutral/sky fill). Always distinguish per-light
intensity from measured **`(lit : shadow)` luminance ratio** on a mid-gray card:

| Mood                      | Measured `(lit : shadow)` ratio | Setup notes                                                    |
| ------------------------- | ------------------------------- | -------------------------------------------------------------- |
| High-key / product        | `2:1 – 3:1`                     | Softbox key + large wrap fill + subtle edge rim                |
| Naturalistic daylight     | `3:1 – 6:1`                     | Sun key `30°–60°` off axis, `15°–45°` elev + matched sky PMREM |
| Dramatic / golden hour    | `6:1 – 8:1`                     | Low warm key + cool sky bounce + rim separation                |
| Nocturne / practical noir | `8:1 – 16:1+`                   | Inverse-square practicals (`decay = 2`) + cool fill            |

Align PMREM environment cards/sky with the primary key light so reflections and cast shadows agree.
Separate hero silhouettes from the background using at least two of: value contrast (`1–2` stops),
temperature contrast, rim light, atmospheric perspective, or focus. Verify readability at `10%`
grayscale thumbnail size.

---

## 6. Causality, Foliage Mips & Ruthless Subtraction

### Physical & signal causality

Every dynamic element must answer **what causes it**, **what forces/signals shape it**, and **what
it affects**:

- **Shared wind field:** drive trees, grass, flags, smoke, rain slant, and water chop from one
  global wind vector + gust function.
- **Real motion periods & inertia:** large trees `2–6 s`, grass `0.5–2 s`, cloth flutter `2–6 Hz`,
  pendulum `T = 2π√(L/g)`, gravity `9.81 m/s²`, large birds `2–4 Hz` / songbirds `10–20 Hz`, smooth
  camera orbit `3.5°–6°/s`. Combine incommensurate ratios (`1 : √2 : φ`) so loops never repeat
  visibly. Use springs/acceleration — rigid mass never starts or stops instantaneously.
- **Water ripples:** true capillary ripples (`λ < 1.73 cm`) move at `>= 0.23 m/s` (droplet packets
  `~0.23–0.35 m/s`, `λ ≈ 1–5 cm`); short gravity wind chop (`λ ≈ 0.1–1 m`) moves at `c = √(gλ/2π)`.
- **Volumetric beams & flicker:** beams require a bright source + occluder/aperture + particulate
  air. Couple flame/lamp light intensity, emissive core, and audio from one driver.
- **Signal/data causality (abstract / audio-reactive):** map distinct FFT bands (sub/mid/high) with
  asymmetric attack/release (`20 ms / 180 ms`) to distinct visual channels (see
  `specialized-worlds-and-products.md` §1).

### Alpha-tested foliage & mipmap erosion

| Symptom                         | Fix                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------ |
| Distant canopies thin or vanish | Coverage-preserving mipmaps (rescale mip alpha to match mip-0 coverage)        |
| Shimmering cutout edges         | `alphaToCoverage` + MSAA, or distance-adjusted alpha cutoff                    |
| Dark/white cutout halos         | RGB edge dilation into `alpha = 0` pixels before mip/WebP encoding (`-exact`)  |
| Flat card lighting              | Intersect varied card angles; transfer smooth radial normals from a proxy hull |

### Ruthless subtraction

If a secondary effect, prop, particle layer, or lens FX looks unconvincing next to real reference,
**delete it 100%** instead of dialing opacity down to 70%. Half-baked effects drag down the perceived
realism of everything around them. Keep one focal hierarchy per frame: one brightest zone, one
sharpest detail, one hero accent.

---

## 7. Symptom → Diagnosis & Fix Table

Always interpret symptoms against the scene's creative intent (e.g., cosmic space legitimately uses
`#000000`; luxury watches intentionally omit grime; stylized NPR uses stepped ramps).

| Symptom (0.5 s tell)                                                    | Likely root cause                                                                   | Concrete fix                                                                                                                                                                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Uncanny procedural organic anatomy** (balloon/tube animals or humans) | Pure-code geometry cannot hit photographic biological anatomy                       | Do **not** ship plastic placeholders — source a reference-grade sculpted/external asset, shift to an iconic silhouette/camera framing, or commit cleanly to an intentional stylized look              |
| **Wispy translucent single-scatter clouds**                             | Low extinction + single-scatter Beer law makes clouds read like gray smoke          | Raise physical extinction so cumulus cores reach true opacity (`T -> 0`), add 2–3 octave multi-scattering + Beer–Powder + multi-scale Perlin–Worley erosion (`clouds-atmosphere-and-particles.md` §4) |
| **Half-baked gimmick FX** (cheap glare, CA, lens dirt, weak trails)     | Secondary effect below hero craft bar left in at partial opacity                    | **Delete 100%** rather than turning it down to 70%                                                                                                                                                    |
| **"Looks like a toy"**                                                  | Wrong metric ratios, over-wide FOV, or unintended shallow DoF                       | Check §1 reference dimensions; match lens to subject (`24°–30°` diorama, `35°–46°` FP); remove miniaturizing DoF                                                                                      |
| **"Looks plastic / flat"**                                              | Single scalar roughness, missing Fresnel, over-strong normals, or `1:1` light ratio | Add 3-tier roughness breakup, physical `F0`, scale normals (`0.4–1.0`), establish `3:1–8:1` day / `8:1–16:1` night light ratio                                                                        |
| **"Things float" or clip**                                              | Missing contact AO, peter-panning shadow bias, unembedded rocks, z-fighting         | Seat flush (`0 mm` macro gap), embed natural rocks `10–30%`, tighten shadow frustum/bias, lift decals `1–5 mm` + `polygonOffset`                                                                      |
| **Washed out / crushed / double-dark mud**                              | Wrong texture `colorSpace`, double tone-map, or stacked darkening terms             | `SRGBColorSpace` on albedo/emissive only, linear on data; single `renderOutput()`; one owner per darkening term; AO on indirect only                                                                  |
| **Banding or coarse dark grain**                                        | 8-bit quantization, or dither applied in linear space (`~10×` sRGB slope)           | Half-float HDR passes + TPDF `±1 LSB` dither **once after `renderOutput()`** (`post-and-shadows.md` §2)                                                                                               |
| **Cheap halo glow**                                                     | Pre-exposure low-threshold bloom glowing diffuse midtones                           | Energy-conserving threshold-free bloom (`1–4%` mix) or post-exposure soft-knee `>= 1.0`                                                                                                               |
| **Shimmering in motion**                                                | Unfiltered high-freq normals, unbounded glints, or mip alpha erosion                | Toksvig normal-variance roughness AA + `M·s/(M+s)` compression; coverage-preserving foliage mips                                                                                                      |
| **Milky water / hard shore seam / fake sine caustics**                  | Alpha-blended plane without refraction, `F0 > 0.08`, 1D shore formula, sine blobs   | `viewportSharedTexture` refraction + true-depth Beer–Lambert + `F0 = 0.02` + Voronoi `F2 - F1` caustics (`optical-water-and-caustics.md`)                                                             |
| **Black metals / disconnected reflections**                             | Missing or mismatched environment map                                               | Supply matched HDRI or procedural PMREM aligned with key light direction                                                                                                                              |
| **Unoccluded sky beams / rain under roofs**                             | Missing aperture/haze or missing top-down occlusion check                           | Cut unmotivated beams; sample top-down height map (`textureLevel(..., 0)`) in precipitation compute (`clouds-atmosphere-and-particles.md` §6)                                                         |
| **Conflicting wind / visible loop seam**                                | Separate wind vectors or short rational periods                                     | Share one global wind/gust driver; use irrational ratios (`1 : √2 : φ`)                                                                                                                               |
| **Over-fast camera / nervous shake**                                    | Turntable speed `> 6°/s` or unmotivated jitter                                      | Hold `3.5°–6°/s` eased motion; reserve bounded shake (`<= 1–2°`) for visible physical impacts                                                                                                         |

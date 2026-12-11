# LookDev Calibration & Visual Diagnostics

Calibrate scale, light, material, and motion live against rendered pixels (not pre-code paperwork).

## 1. Metric Scale (`1 unit = 1 m`) & Grounding

Model at true size and move the camera—never rescale a scene to fit a viewport.

| Category              | Reference dimensions (meters)                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Architecture**      | Stair riser `0.15–0.18`, tread `0.28–0.30` (`2R + T ≈ 0.63`); handrail `0.86–1.0`; door `0.85 × 2.05` (trim `0.06–0.09`); ceiling `2.4–3.0` res / `3.5–6` hall; sill `0.8–1.1`; counter `0.9`, table `0.74`, seat `0.45`; curb `0.10–0.18`; lane `3.0–3.7`; street lamp `4–6` res / `8–12` arterial; brick `0.215 × 0.102 × 0.065`; plank `0.1–0.2 × 0.02` |
| **Figures & objects** | Adult `1.6–1.85` (eye `1.55–1.70`, default `1.65`); hand `~0.2`; mug `0.10 × 0.08`; bicycle `1.7` (wheel `0.7`); car `4.2–4.9 × 1.8 × 1.45`; skiff `3–6 × 1.2–1.8`                                                                                                                                                                                         |
| **Nature**            | Conifer `15–40` (trunk `0.3–1.0`); grass `0.05–0.6`; pebbles `4–64 mm`, cobbles `64–256 mm`, boulders `> 256 mm`; rain `0.5–4 mm` (`~9 m/s`); snow `2–5 mm` (`0.5–1.5 m/s`); repose `30°–35°`                                                                                                                                                              |

- **Grounding:** zero visible gap at macro range; embed natural rocks `10–30%` with scree collars;
  pair baked multi-ray AO (`0.3–1 m` props, `1–3 m` buildings, indirect only) with tight shadow bias;
  darken porous solids `20–50%` & drop roughness to `0.05–0.20` in a `2–15 cm` waterline band;
  match motion periods to scale (`2–6 s` large trees).

## 2. Color Pipeline, Exposure, Practical Lamps & Black Levels

Linear HDR → EV exposure (`+1 EV = 2×` luminance; lock during QA) → linear bloom (`1–4%`) → single
`renderOutput()` → post-OETF TPDF `±1 LSB` dither (`references/post-and-shadows.md` §1–§2).
`SRGBColorSpace` on albedo/emissive only (`THREE.Color('#hex')` decodes sRGB → linear automatically);
`NoColorSpace` on normal, roughness, metalness, AO, ARM, height, masks, and HDRIs.

| Tone mapper                 | `0.18` linear gray → sRGB  | Use when                                                |
| --------------------------- | -------------------------- | ------------------------------------------------------- |
| **`AgXToneMapping`**        | `~0.46–0.49`               | Default for naturalistic and practical-lit night scenes |
| **`ACESFilmicToneMapping`** | `~0.46–0.50` (`1/0.6` pre) | Commercial punch, bright daylight hero frames           |
| **`NeutralToneMapping`**    | `~0.46`                    | Product swatches and faithful hue inspection            |

**Physical light units:** `PointLight`/`SpotLight.intensity` = **candela** (`.power` = lumens,
`cd = lm / 4π` isotropic); `DirectionalLight.intensity` = **lux** (`sun ~100k`, overcast `1k–10k`,
interior `100–500`, full moon `0.1–0.3`). Stay consistent—never mix physical and arbitrary scales.

| Practical source       | Real output             | Physical engine scale           | Color temp                        |
| ---------------------- | ----------------------- | ------------------------------- | --------------------------------- |
| Candle / oil lantern   | `~1 cd` / `10–60 lm`    | Point `1` / `1–5 cd`            | `1800–1900 K` / `1900–2200 K`     |
| 60 W LED / desk lamp   | `~800` / `300–600 lm`   | Point `~64` / Spot `150–350 cd` | `2700–3200 K` / `2700–3500 K`     |
| Street lamp / car beam | `5k–30k` / `1.2k–3k lm` | Spot `1.5k–8k` / `10k+ cd`      | `2000–2200 K` HPS / `3200–5500 K` |
| Screen / shop sign     | `300–2,000 cd/m²`       | Emissive scaled to EV           | Scene-motivated                   |

Sky/sun temps: golden hour `3000–4000 K`, midday `5200–5800 K`, overcast `6500–7500 K`, clear sky
fill `8000–12000 K`, moonlight `~4100 K` physical (often graded `7000–9000 K` for Purkinje vision).
No lit terrestrial surface renders `#000000` (keep darkest meaningful tones `>= sRGB 5–10 / 255`;
radial backdrop `#1c2533 → #0b0f16` + post-OETF dither). Valid `#000000` exceptions: space and
deliberate dark-void studios.

## 3. PBR Albedo, Metalness, Roughness & Special Classes

Keep natural diffuse albedos in `0.02–0.90` linear (`0.05–0.50` typical, HSV sat `<= 60%` sRGB):
fresh snow `0.80–0.90`, white paint `0.70–0.85` (never `1.0`), dry concrete/granite `0.20–0.45`
(wet `×0.5–0.7`), dry soil/sand/wood `0.12–0.40` (wet `×0.4–0.6`), aged asphalt/foliage `0.05–0.20`
(fresh asphalt `0.04–0.06`), charcoal `0.02–0.04`, skin `0.15–0.60` (needs SSS).

- **Metalness:** binary (`0`/`1`; conductors store `F0` in base color: Fe `0.56`, Al `0.91`, Au
  `(1.0, 0.77, 0.34)`, Cu `(0.95, 0.64, 0.54)`). Rust/paint/grime on metal is dielectric (`0`).
  Metals turn black without a matched PMREM/HDRI.
- **Roughness:** still water/glass `0.00–0.05`, wet/gloss `0.05–0.20`, polished metal/paint
  `0.10–0.30`, satin/worn metal `0.30–0.50`, matte plastic/skin `0.40–0.60`, concrete/stone/wood
  `0.60–0.90`, fabric/soil/snow `0.80–1.00`. Layer macro/meso/micro breakup on lived-in worlds; sell
  luxury products via clean `2–10 mm` bevels, anisotropy, and thin-film precision.
- **Special classes:** Dielectric `F0 = ((n-1)/(n+1))²` (ice `0.018`, water `0.02`, glass/plastic
  `0.04`, sapphire `IOR 1.77`, diamond `2.42`); solid transmission needs real `thickness > 0` +
  Beer-Lambert; SSS (`1–3 cm` skin, `2–10 cm` wax/marble); clearcoat (`ior ~1.5`, `r 0.02–0.10`);
  sheen (`r 0.4–0.8` velvet/moss); specular occlusion `clamp(pow(ndv + ao, exp2(-16*r - 1)) - 1 + ao, 0, 1)`.

## 4. Weathering, Specular AA, Lighting Ratios & Causality

- **No double-darkening:** one owner per term (albedo = unlit reflectance; AO = indirect only;
  luminance-normalize hue tints `tint / luma(tint)`).
- **Specular firefly compression & Toksvig AA:** never use `s / (1 + s)` (caps at `1.0`); compress
  HDR fireflies with **`(M * s) / (M + s)`** (`M ≈ 8–16`). Widen roughness where normals vary across
  a quad: `var = clamp(0.25 * (dot(dFdx(N), dFdx(N)) + dot(dFdy(N), dFdy(N))), 0, 0.18)`,
  `roughnessAA = sqrt(clamp(r * r + var, 0, 1))`.
- **Measured `(lit : shadow)` ratios on mid-gray (`<= 3` light hues):** high-key/product `2:1–3:1`,
  daylight `3:1–6:1` (sun `30°–60°` off-axis, `15°–45°` elev), golden hour `6:1–8:1`, nocturne
  `8:1–16:1+` (`decay = 2`). Separate silhouettes via 2+ of value, temperature, rim, atmosphere, or
  focus; check at `10%` grayscale thumbnail.
- **Causality & foliage mips:** share one wind/gust vector across trees/water/particles with
  irrational period ratios (`1 : √2 : φ`); preserve distant canopy density with coverage-preserving
  mips, `alphaToCoverage`, RGB edge dilation (`cwebp -exact`), and proxy-hull radial normals. Apply
  `vitrine-visual-qa` Gate #0 ruthless subtraction (delete fake secondary FX 100%).

## 5. Symptom → Diagnosis & Fix Table

| Symptom (0.5 s tell)                      | Likely root cause                                             | Concrete fix                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Uncanny procedural organic anatomy**    | Pure-code geometry cannot hit photoreal biological anatomy    | Import sculpted/rigged glTF, reframe around hard-surface/FP anchor, or commit to explicit stylization                 |
| **Wispy single-scatter clouds**           | Low extinction + single-scatter Beer law                      | High extinction (`T -> 0` cores) + 3-oct multi-scattering + Beer–Powder (`clouds-atmosphere-and-particles.md`)        |
| **Half-baked gimmick FX**                 | Secondary FX below hero craft bar left at partial opacity     | **Delete 100%** instead of toning down to 70%                                                                         |
| **"Looks like a toy"**                    | Wrong metric ratios, over-wide FOV, or unintended shallow DoF | Check §1 dimensions; match lens to subject (`24°–30°` diorama, `35°–46°` FP); cut miniaturizing DoF                   |
| **"Looks plastic / flat"**                | Single scalar roughness, missing `F0`, or `1:1` light ratio   | 3-tier roughness breakup, physical `F0`, normal scale `0.4–1.0`, `3:1–8:1` day / `8:1–16:1` night ratio               |
| **"Things float" or clip**                | Missing contact AO, peter-panning bias, unembedded rocks      | Seat flush (`0 mm` macro), embed rocks `10–30%`, tighten shadow frustum/bias, lift decals `1–5 mm` + offset           |
| **Washed out / double-dark mud**          | Wrong `colorSpace`, double tone-map, stacked darkening        | `SRGBColorSpace` on albedo/emissive only, single `renderOutput()`, AO on indirect only                                |
| **Banding or coarse dark grain**          | 8-bit quantization or linear-space dither (`~10×` sRGB slope) | Half-float HDR + post-OETF TPDF `±1 LSB` dither once after `renderOutput()` (`post-and-shadows.md` §1–§2)             |
| **Cheap halo glow / motion shimmer**      | Low-threshold bloom; unfiltered normals / mip alpha erosion   | Energy-conserving bloom (`1–4%`); Toksvig AA + `M·s/(M+s)` compression; coverage-preserving foliage mips              |
| **Milky water / sine caustics**           | Alpha plane without refraction, `F0 > 0.08`, sine blobs       | `viewportSharedTexture` refraction + Beer–Lambert + `F0 = 0.02` + Voronoi `F2 - F1` (`optical-water-and-caustics.md`) |
| **Black metals / rain under roofs**       | Missing/mismatched PMREM; missing top-down occlusion          | Match PMREM to key light; sample top-down height map (`textureLevel(..., 0)`) in precipitation compute                |
| **Conflicting wind / fast nervous orbit** | Separate wind drivers; orbit `> 6°/s` or unmotivated shake    | One shared wind/gust driver (`1 : √2 : φ`); hold `3.5°–6°/s` eased orbit; bound impact shake `<= 1–2°`                |

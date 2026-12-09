# Optical Water and Refractive Media

Purpose: build physically grounded water across ponds, rivers, waterfalls, rain, oceans, and
cutaway basins — refraction, Beer-Lambert absorption, reflections, caustics, Snell's window, and
waves — using TSL node materials with explicitly ordered layers.

Contents

1. Layer model and render order
2. Shared wave height (pond/lake swells + short gravity chop)
3. Normals by finite differences
4. Fresnel
5. Beer-Lambert absorption & volume inscatter
6. Real refraction (`viewportSharedTexture`) & underwater Snell's window (TIR)
7. Planar reflection with `reflector()` (and the `flipX` gotcha)
8. Caustics: Voronoi F2−F1, domain warp, albedo modulation
9. Interactive ripples & procedural rain-on-water
10. Shoreline foam, cutaway walls, and underwater god rays
11. Ocean (Gerstner / FFT-JONSWAP), river flow maps, and waterfalls
12. Assembling the surface material & performance knobs

Drive every animated expression from one shared `uElapsed = uniform(0)` (never built-in `time`).
Keep every `smoothstep(low, high, x)` strictly `low < high` (invert with `.oneMinus()`).

## 1. Layer model and render order

Water composites multiple transparent passes back to front. Set explicit `renderOrder` values —
default distance sorting of large transparent meshes pops while orbiting.

| Layer                      | Material                         | Blend    | `depthWrite` | `renderOrder` |
| -------------------------- | -------------------------------- | -------- | ------------ | ------------- |
| Bed, rocks (with caustics) | Standard + albedo-scaled caustic | opaque   | true         | 0             |
| Underwater god rays        | Basic                            | additive | false        | 3             |
| Water surface              | Basic (optical shader)           | normal   | false        | 4             |
| Cutaway walls / glass      | Basic, `DoubleSide`              | normal   | false        | 6             |
| Spray, mist, foam sprites  | Sprite                           | normal   | false        | 8             |

`depthWrite: false` on every transparent layer so submerged geometry and later passes are never
depth-rejected by the water surface.

## 2. Shared wave height

Share one evaluator between the surface vertex shader, fragment normals, and any cutaway wall top
edge so the meniscus stays locked to the waves.

```ts
import { cos, sin } from 'three/tsl';
import type * as THREE from 'three/webgpu';

// Three directional swells with non-commensurate frequencies (no visible repeat period).
export function swellHeight(
  xz: THREE.Node<'vec2'>,
  t: THREE.Node<'float'>, // uElapsed.mul(uWaveSpeed)
  amp: THREE.Node<'float'>, // meters; pond 0.01–0.03, lake 0.05–0.2
  freq: number, // rad/m; 1.0–1.5 for pond-scale swell
): THREE.Node<'float'> {
  const w1 = sin(
    xz.x
      .mul(freq * 1.15)
      .add(xz.y.mul(freq * 0.55))
      .add(t.mul(1.45)),
  ).mul(0.52);
  const w2 = cos(
    xz.x
      .mul(freq * -0.82)
      .add(xz.y.mul(freq * 1.28))
      .sub(t.mul(1.12)),
  ).mul(0.32);
  const w3 = sin(
    xz.x
      .mul(freq * 2.1)
      .sub(xz.y.mul(freq * 1.85))
      .add(t.mul(2.15)),
  ).mul(0.16);
  return w1.add(w2).add(w3).mul(amp);
}
```

- Dispersion regimes: deep-water gravity waves move at `c = sqrt(g / k)` (`g = 9.81`, `k = 2π/λ`):
  a `1 m` swell travels `~1.25 m/s`; a `10 cm` **short gravity / wind-chop** wave travels `~0.40 m/s`.
  True **capillary** waves are surface-tension dominated only below `λ < 1.7 cm`, where minimum
  phase speed is `~0.23 m/s` (and rises slightly for sub-centimeter ripples). Match animation speeds
  to wavelength or water reads as syrup or buzz.
- Keep coordinate spaces identical between vertex and fragment stages (`positionWorld.xz` in both, or
  origin-placed geometry with local XZ). Subdivide pond planes to `~10 cm` vertex spacing (`96×96`
  for `10 m`); finer wind chop belongs in fragment normals only.
- **Fragment ALU budget (critical on HiDPI viewports):** evaluating `3 + 2` octaves of 3D
  `mx_fractal_noise_float` across 3 finite-difference taps (§3) runs **15 octaves of 3D gradient
  noise per pixel** and quickly becomes the dominant fragment bottleneck. For large water planes,
  replace 3D fractal chop with **irrational-ratio multi-wave analytic harmonics** (4–7 crossed
  directional `sin`/`cos` octaves with non-commensurate wavevectors and dispersion-matched speeds,
  giving rich multi-scale micro-chop at ~10× lower ALU cost) — or compute analytic partial
  derivatives `(∂h/∂x, ∂h/∂z)` directly in one pass instead of 3 finite-difference taps. Also
  branch-skip shoreline foam noise at JS graph-build time whenever `foamIntensity === 0`.

```ts
// Fast irrational-ratio analytic micro-chop (zero 3D noise taps; scales cleanly to HiDPI screens).
// Scales strictly with `amp` so `amp = 0` yields a dead-calm mirror pond (add a tiny floor only if
// constant breeze shimmer is desired even at zero swell).
function analyticWindChop(p: THREE.Node<'vec2'>, t: THREE.Node<'float'>, amp: THREE.Node<'float'>) {
  const c1 = sin(p.x.mul(3.17).add(p.y.mul(1.93)).add(t.mul(1.82))).mul(0.36);
  const c2 = cos(p.x.mul(-4.61).add(p.y.mul(3.37)).sub(t.mul(2.14))).mul(0.24);
  const c3 = sin(p.x.mul(6.89).sub(p.y.mul(5.23)).add(t.mul(2.91))).mul(0.18);
  const c4 = cos(p.x.mul(-9.43).sub(p.y.mul(7.71)).sub(t.mul(3.47))).mul(0.13);
  const c5 = sin(p.x.mul(13.27).add(p.y.mul(11.13)).add(t.mul(4.19))).mul(0.09);
  return c1.add(c2).add(c3).add(c4).add(c5).mul(amp.mul(0.55));
}
```

## 3. Normals by finite differences

```ts
const height = (q: THREE.Node<'vec2'>) =>
  swellHeight(q, t, amp, freq).add(analyticWindChop(q, t, amp));
const eps = float(0.024); // ~2.4 cm: smaller aliases, larger blurs micro-chop
const p2 = vec2(positionWorld.x, positionWorld.z);
const hC = height(p2);
const gx = height(p2.add(vec2(eps, 0)))
  .sub(hC)
  .div(eps);
const gz = height(p2.add(vec2(0, eps)))
  .sub(hC)
  .div(eps);
const nWater = normalize(vec3(gx.mul(-0.42), float(1), gz.mul(-0.42))); // world space
```

## 4. Fresnel

```ts
const viewDir = normalize(cameraPosition.sub(positionWorld));
const ndv = clamp(dot(nWater, viewDir), float(0.04), float(1));
const fresnel = mix(float(0.02), float(0.96), pow(float(1).sub(ndv), float(5.0))); // Schlick F0 = 0.02 (IOR 1.333)
```

Pure water has `IOR = 1.333` → `F0 = ((n−1)/(n+1))² ≈ 0.02`. Raise the floor slightly (`0.04–0.08`)
only when subtle overhead sky bounce is absent; above `0.10` overhead water turns metallic.

## 5. Beer-Lambert absorption & volume inscatter

Spectral transmittance over path length `d` is `T = exp(-σ · d)`. In clear water, red (`~650 nm`,
`σ_r ≈ 0.45 /m`) attenuates **`22.5×`** faster than blue (`~470 nm`, `σ_b ≈ 0.02 /m`), with green
intermediate (`σ_g ≈ 0.07 /m`). Multiply `σ` by turbidity (`1` clear pool, `4–6` river, `10+` murky).

```ts
const depth = max(waterY.sub(bedHeight(positionWorld)), float(0.02)); // water column in meters
const sigma = vec3(0.45, 0.07, 0.02).mul(uTurbidity); // red attenuates 22.5x faster than blue
const T = exp(sigma.negate().mul(depth)); // per-channel transmittance in (0, 1]
// Physical single-scatter composition: transmitted bed attenuates by T; deep volume inscatter
// fills in by (1 - T), so infinitely deep water converges to uInscatterColor rather than pure black.
const body = refractedBed.mul(T).add(uInscatterColor.mul(vec3(1).sub(T)));
```

- Never write `mix(deep, shallow, T.g).mul(T)` — multiplying the deep color by `T` collapses deep
  water to `#000000` black. `bed · T + inscatter · (1 − T)` is both physical and tone-map friendly.
- Compute `depth` from an analytic/baked bed height or scene depth (`linearDepth`), clamped `≥ 0.02`.

## 6. Real refraction & underwater Snell's window (TIR)

### Above-water screen-space refraction

`viewportSharedTexture()` captures the opaque scene already rendered behind transparent water.
Perturb `screenUV` by surface normal XZ, scaled by shallow-depth fade so shoreline edges never bleed
above-water silhouettes:

```ts
import { clamp, screenUV, smoothstep, vec2, viewportSharedTexture } from 'three/tsl';

const depthFade = smoothstep(float(0.0), float(0.6), depth); // 0 right at shoreline
const refractUV = clamp(
  screenUV.add(nWater.xz.mul(uRefractStrength).mul(depthFade)), // uRefractStrength ~0.02–0.04
  vec2(0.002),
  vec2(0.998),
);
const refractedBed = viewportSharedTexture(refractUV).rgb;
```

Because `refractedBed` already contains the lit opaque bed, rocks, and submerged caustics, plug it
directly into §5 (`refractedBed.mul(T).add(uInscatterColor.mul(vec3(1).sub(T)))`) and set water
opacity to `1.0` (or near `1.0` with shoreline alpha feathering) so the refracted image replaces the
unrefracted background cleanly.

### Underwater camera: Snell's window & Total Internal Reflection (TIR)

When viewing the underside of the surface (`cameraPosition.y < waterY`, `DoubleSide` water mesh),
rays travel from water (`n₁ = 1.333`) to air (`n₂ = 1.0`). The critical angle is
`θ_c = arcsin(1 / 1.333) ≈ 48.6°` (`cos θ_c ≈ 0.661`):

```ts
// Inside the 48.6 deg cone (cosTheta > 0.661): entire 180 deg sky compresses into Snell's window.
// Outside 48.6 deg (cosTheta < 0.661): 100% total internal reflection of the dark underwater bed.
const cosTheta = clamp(dot(nWater.negate(), viewDir), float(0), float(1)); // viewDir points to cam
const snellWindow = smoothstep(float(0.62), float(0.7), cosTheta); // strictly low < high
const underwaterSurface = mix(tirBedColor, refractedSkyColor, snellWindow);
```

## 7. Planar reflection with `reflector()`

```ts
import { clamp, reflector, screenUV, smoothstep, vec2 } from 'three/tsl';

const refl = reflector({ resolutionScale: 0.6, bounces: false }); // r180+: resolutionScale
waterMesh.add(refl.target); // PlaneGeometry in XY rotated -PI/2 on X aligns target automatically
// For geometry authored in XZ: refl.target.rotation.x = -Math.PI / 2 before waterMesh.add(refl.target).

const distAtten = smoothstep(float(4), float(40), camDist).oneMinus(); // strictly low < high
const warp = vec2(gx, gz).mul(0.011).mul(distAtten);
refl.uvNode = clamp(screenUV.flipX().add(warp), vec2(0.002), vec2(0.998));
const reflected = refl.rgb.mul(uReflectionGain);
// Teardown: refl.dispose()
```

- Default UV is `screenUV.flipX()`. Overriding `uvNode` without `.flipX()` mirrors reflections
  left-to-right. Clamp to `[0.002, 0.998]` to avoid border-smear seams.

## 8. Caustics: Voronoi F2−F1, domain warp, albedo modulation

`mx_worley_noise_vec3` returns `(F1, F2, F3)`. `F2 − F1` hits zero on cell ridges; sharpen
exponentially across two counter-drifting rotated layers:

```ts
import { clamp, cos, exp, float, max, mx_worley_noise_vec3, sin, vec3 } from 'three/tsl';

function causticPattern(px, pz, t, scale: number, sharp: number) {
  const wx = px.add(
    sin(pz.mul(scale * 1.35).add(t.mul(1.05)))
      .mul(0.085)
      .add(cos(px.mul(scale * 0.92).sub(t.mul(0.82))).mul(0.055)),
  );
  const wz = pz.add(
    cos(px.mul(scale * 1.28).sub(t.mul(0.98)))
      .mul(0.085)
      .add(sin(pz.mul(scale * 0.95).add(t.mul(0.88))).mul(0.055)),
  );
  const a = mx_worley_noise_vec3(
    vec3(
      wx
        .mul(scale)
        .add(wz.mul(scale * 0.32))
        .add(t.mul(0.24)),
      wz
        .mul(scale)
        .sub(wx.mul(scale * 0.32))
        .sub(t.mul(0.18)),
      t.mul(0.46),
    ),
    0.94,
    0,
  );
  const b = mx_worley_noise_vec3(
    vec3(
      wx
        .mul(scale * 1.58)
        .sub(wz.mul(scale * 0.46))
        .sub(t.mul(0.2)),
      wz
        .mul(scale * 1.58)
        .add(wx.mul(scale * 0.46))
        .add(t.mul(0.24)),
      t.mul(-0.42).add(4.3),
    ),
    0.94,
    0,
  );
  const eA = max(a.y.sub(a.x), float(0));
  const eB = max(b.y.sub(b.x), float(0));
  const fA = exp(eA.mul(-sharp * 3.8))
    .mul(0.82)
    .add(exp(eA.mul(-sharp * 1.45)).mul(0.18));
  const fB = exp(eB.mul(-sharp * 4.1))
    .mul(0.72)
    .add(exp(eB.mul(-sharp * 1.5)).mul(0.14));
  return clamp(fA.mul(0.68).add(fB.mul(0.54)).add(fA.mul(fB).mul(1.65)), float(0), float(1.45));
}
```

Physical attenuation and **albedo modulation** (caustics are focused irradiance — dark basalt
reflects far less caustic light than bright limestone sand):

```ts
const depth = waterY.sub(positionWorld.y);
const submerged = smoothstep(float(0), float(0.05), depth); // zero above water
const depthFade = exp(max(depth, float(0)).negate().div(float(3.4)));
const shift = max(depth, float(0)).mul(0.22); // refracted ray slant
const incidence = smoothstep(float(0.06), float(0.68), dot(normalWorld, refractedLightDir));
const normalMask = mix(float(0.1), float(1), incidence); // prevents vertical-cliff streaking
const c = causticPattern(
  positionWorld.x.add(shift),
  positionWorld.z.sub(shift.mul(0.72)),
  uElapsed.mul(0.55),
  1.65,
  5,
)
  .mul(submerged)
  .mul(depthFade)
  .mul(normalMask);
// Multiply by surface diffuse albedo — never raw albedo-independent additive emissive.
bedMat.emissiveNode = bedAlbedo.mul(uCausticColor).mul(c).mul(uSunIntensity);
```

Chromatic split (optional on hero shallow beds): evaluate 3× with ±`0.012–0.018 m` dispersion shift
for R/B (3× caustic cost). Kill caustics on overcast/unlit scenes — caustics require a directional
light source.

### Fast 2D cellular Voronoi (`F2 − F1`) for 60 fps budgets

When 3D `mx_worley_noise_vec3` (27 neighbor cells) exceeds your fragment budget, **never** downgrade
to soft sine waves — use a 2D `3×3` cellular Voronoi (`9` neighbor checks, ~3× faster) with animated
per-cell orbital jitter. Two counter-drifting layers keep identical razor-sharp `F2 − F1` caustic
filaments over deep dark cell pockets:

```ts
import { Fn, cos, float, floor, fract, hash, length, max, min, sin, vec2 } from 'three/tsl';

const voronoi2DEdge = Fn(
  ([p_immutable, t_immutable]: [THREE.Node<'vec2'>, THREE.Node<'float'>]) => {
    const n = floor(p_immutable);
    const f = fract(p_immutable);
    const f1 = float(8.0).toVar();
    const f2 = float(8.0).toVar();
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        const g = vec2(x, y);
        const cell = n.add(g);
        const seed = cell.x.mul(127.1).add(cell.y.mul(311.7));
        const h = vec2(hash(seed), hash(seed.add(41.3)));
        const o = vec2(
          sin(t_immutable.add(h.x.mul(6.2831))),
          cos(t_immutable.mul(0.87).add(h.y.mul(6.2831))),
        )
          .mul(0.36)
          .add(0.5);
        const d = length(g.add(o).sub(f));
        const nextF1 = min(f1, d);
        f2.assign(min(f2, max(f1, d)));
        f1.assign(nextF1);
      }
    }
    return max(f2.sub(f1), float(0.0));
  },
);
```

## 9. Interactive ripples & procedural rain-on-water

### Interactive capillary-gravity rings (impact slots)

True 2–5 cm ripple rings travel at **`0.25–0.35 m/s`** (capillary-gravity transition), with
wavenumber `k = 2π / λ ≈ 160–210 rad/m` (`λ ≈ 3–4 cm`) and rapid viscous damping:

```ts
const slots = Array.from({ length: 4 }, () => uniform(new THREE.Vector4(0, 0, -999, 0)));
for (const s of slots) {
  const age = max(uElapsed.sub(s.z), float(0));
  const d = length(p2.sub(vec2(s.x, s.y)));
  const front = age.mul(0.28); // 0.28 m/s capillary-gravity wavefront speed
  const band = exp(pow(d.sub(front), float(2)).mul(-180.0)); // tight ~2-crest gaussian packet
  const fade = exp(age.mul(-2.2)).mul(s.w); // viscous decay + radial spreading
  h = h.add(sin(d.sub(front).mul(190.0)).mul(band).mul(fade).mul(0.004)); // λ ≈ 3.3 cm, 4 mm peak
}
// spawn: slots[i].value.set(x, z, elapsedSeconds, strength) — same clock as uElapsed
```

### Rain-on-water ripples (O(1) tiled rings, zero slot limit)

For rain, evaluate expanding rings on a tiled 2D grid (2 offset grids avoid cell-border clipping):

```ts
import { floor, fract, hash } from 'three/tsl';

function rainRipples(p2: THREE.Node<'vec2'>, t: THREE.Node<'float'>, cellSize = 0.35) {
  const g = p2.div(cellSize);
  const cell = floor(g);
  const local = fract(g);
  const seed = cell.x.mul(127.1).add(cell.y.mul(311.7));
  const phase = fract(t.mul(0.95).add(hash(seed))); // 0..1 life per drop (~1 s)
  const center = vec2(hash(seed.add(11)), hash(seed.add(23)))
    .mul(0.5)
    .add(0.25); // stay inside cell
  const d = length(local.sub(center));
  const front = phase.mul(0.42);
  const env = exp(pow(d.sub(front), float(2)).mul(-90.0)).mul(phase.oneMinus());
  return sin(d.sub(front).mul(70.0)).mul(env).mul(0.0025);
}
```

## 10. Shoreline foam, cutaway walls, and underwater god rays

- **Shoreline foam**: drive from analytic SDF, baked distance texture, or `depth.mul(0.85)`, and
  skip building the 3D noise graph whenever `foamIntensity === 0`:

```ts
if (foamIntensity > 0) {
  const foamN = mx_fractal_noise_float(
    vec3(
      p2.x.mul(5.2).add(uElapsed.mul(0.22)),
      p2.y.mul(5.2).sub(uElapsed.mul(0.18)),
      uElapsed.mul(0.12),
    ),
    3,
    2.1,
    0.5,
  )
    .mul(0.5)
    .add(0.5);
  const band = smoothstep(float(0.02), float(0.36), shoreDist).oneMinus(); // ~36 cm shore band
  const lace = smoothstep(float(0.36), float(0.78), foamN.add(band.mul(0.65))).mul(band);
  surface = mix(surface, uFoamColor, clamp(lace.mul(uFoamIntensity), float(0), float(1)));
}
```

- **Cutaway walls** (aquarium/basin cross-section): vertical strip mesh from bed (`uv.y = 0`) to rest
  level (`uv.y = 1`, `≥ 48` segments/edge) using the **same** `swellHeight` multiplied by `uv().y`
  on `positionNode`, dark subtle vertical Beer-Lambert tint, hair-thin `smoothstep(0.992, 0.998, uv().y)`
  meniscus, ultra-clear optical `opacity 0.08–0.15` (never bright milky acrylic), `renderOrder = 6`.
- **Underwater god rays**: 5–7 crossed sheets slanted along refracted sun direction, `AdditiveBlending`,
  `depthWrite: false`, `renderOrder = 3`, view-angle fade `pow(abs(dot(normalView, viewDir)), 1.3)`
  so edge-on planes dissolve cleanly.

## 11. Ocean, river flow maps, and waterfalls

### Ocean: Gerstner waves + Jacobian whitecaps (and FFT/JONSWAP)

Simple sine height fields look too symmetric on open water. Sum 4–8 directional **Gerstner** waves
for sharp crests, broad troughs, horizontal orbital motion, and analytic crest-folding whitecaps:

```ts
// Each wave: dir (unit xz), k = 2*PI/lambda, amp A, steepness Q (keep sum(Q_i*k_i*A_i) <= 0.85)
const phase = dot(dir, xz)
  .mul(k)
  .sub(uElapsed.mul(Math.sqrt(9.81 * k)));
const c = cos(phase),
  s = sin(phase);
const disp = vec3(dir.x.mul(Q * A).mul(c), float(A).mul(s), dir.y.mul(Q * A).mul(c));
// Accumulate 2x2 horizontal Jacobian determinant J = (1 - sum(Q*k*A*dx^2*s))*(1 - sum(Q*k*A*dz^2*s)) - ...
// Where J < 0.25, crests pinch -> spawn whitecap foam + wind streaks.
const whitecap = smoothstep(float(0.05), float(0.35), jacobian).oneMinus();
```

For full open-ocean horizons (multiple square km, wind-speed Beaufort scaling), move wave synthesis
into a WebGPU compute **IFFT + JONSWAP spectrum** (256² or 512² RGBA16F displacement + normal/Jacobian
cascades at 2–3 tile scales, e.g. `17 m`, `67 m`, `230 m`, to break tiling).

### River flow maps

Scrolling UVs along curved river banks stretches textures. Store normalized `(flowX, flowZ)` in a
flow-map RG texture and crossfade two half-cycle phases with a triangle wave so advection never snaps:

```ts
const flow = texture(flowMap, riverUV).rg.mul(2).sub(1).mul(uFlowStrength);
const p0 = fract(uElapsed.mul(uFlowRate));
const p1 = fract(uElapsed.mul(uFlowRate).add(0.5));
const blend = abs(p0.mul(2).sub(1)); // 0 at p0=0.5, 1 at p0=0/1 -> hides reset seams
const n0 = texture(normalTex, riverUV.sub(flow.mul(p0))).rgb;
const n1 = texture(normalTex, riverUV.sub(flow.mul(p1))).rgb;
const riverN = mix(n0, n1, blend);
```

### Waterfalls

Layer three elements: (1) falling sheet mesh with fast downward-scrolling vertically stretched noise
(`vec2(u * 6, v * 0.8 - uElapsed * 2.4)`), thickening into aerated white foam (`#e2eff5`, roughness
`0.85`) as fall velocity rises; (2) plunge-pool churn ring (constant radial ripples + bright foam
collar); (3) rising soft-particle mist sprites (`depthWrite: false`, `renderOrder = 8`) grounded at
the impact line.

## 12. Assembling the surface & performance knobs

```ts
const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
let col = mix(body, reflected, fresnel);
const halfV = normalize(keyDir.add(viewDir));
const ndh = max(dot(nWater, halfV), float(0));
col = col.add(
  uKeySpec.mul(
    pow(ndh, float(42))
      .mul(0.36)
      .add(pow(ndh, float(240)).mul(1.85)),
  ),
);
col = mix(col, uFoamColor, foam);
mat.colorNode = col;
mat.opacityNode = smoothstep(float(0.0), float(0.06), depth); // crisp feathered shore seam
mesh.renderOrder = 4;
```

| Knob                          | Range               | Impact                                                                                    |
| ----------------------------- | ------------------- | ----------------------------------------------------------------------------------------- |
| `reflector` `resolutionScale` | 0.48–0.75           | `0.60–0.75` on mirror-calm hero macro water; `0.48–0.50` on choppy/rippled water & mobile |
| Wind-chop / normals           | Analytic waves / 3× | Prefer irrational-ratio analytic chop (or analytic gradients) over 3D fractal noise taps  |
| Caustic layers                | 2 (fast 2D or 3D)   | Use 2D 3×3 Voronoi before cutting sharpness                                               |
| Chromatic caustics            | off by default      | 3× caustic cost                                                                           |
| Interactive ripple slots      | 4–6                 | Use tiled rain ripples for mass impacts                                                   |
| Surface segments              | 64²–128²            | Keep `~10 cm` vertex spacing on ponds                                                     |

**Never-downgrade optical rule:** When profiling for 60 fps, cut invisible waste first (see
`post-and-shadows.md` §8 Perf Triage Ladder). Never trade away screen-space refraction
(`viewportSharedTexture`), `F0 ≈ 0.02` Fresnel, Voronoi caustic filament sharpness, or mirror-calm
hero close-up reflection resolution `< 0.60` just to shave milliseconds.

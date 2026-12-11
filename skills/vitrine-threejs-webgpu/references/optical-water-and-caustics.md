# Optical Water and Refractive Media

Physically grounded water for ponds, rivers, waterfalls, rain, oceans, and cutaway basins in TSL
(`three@0.187.0`). Drive animations from shared `uElapsed = uniform(0)` (never `time`), and enforce
strictly `low < high` on every `smoothstep` (invert with `.oneMinus()`).

## 1. Layer Model & Explicit Render Order

Set explicit `renderOrder` and `depthWrite: false` on every transparent layer so orbiting never pops:

| Layer                      | Material                         | Blend    | `depthWrite` | `renderOrder` |
| -------------------------- | -------------------------------- | -------- | ------------ | ------------- |
| Bed, rocks (with caustics) | Standard + albedo-scaled caustic | opaque   | true         | 0             |
| Underwater god rays        | Basic                            | additive | false        | 3             |
| Water surface              | Basic (optical shader)           | normal   | false        | 4             |
| Cutaway walls / glass      | Basic, `DoubleSide`              | normal   | false        | 6             |
| Spray, mist, foam sprites  | Sprite                           | normal   | false        | 8             |

## 2. Shared Wave Height, Analytic Micro-Chop & Finite-Diff Normals

Share one height evaluator across surface vertices, fragment normals, and any cutaway wall top edge
(`positionWorld.xz` in both stages; `~10 cm` vertex spacing on ponds, finer chop in fragment only).

- **Dispersion:** deep-water gravity speed `c = sqrt(g / k)` (`1 m` swell `~1.25 m/s`, `10 cm` short
  gravity chop `~0.40 m/s`); true capillary ripples (`λ < 1.7 cm`) have minimum phase speed `~0.23 m/s`.
- **Fragment ALU budget (critical on HiDPI):** never evaluate 3D `mx_fractal_noise_float` across 3
  finite-difference taps (15 octaves of 3D noise/pixel). Use **irrational-ratio multi-wave analytic
  harmonics** (or analytic partial derivatives `(∂h/∂x, ∂h/∂z)`) and skip shoreline foam graph nodes
  at JS build time whenever `foamIntensity === 0`.

```ts
import { cos, float, normalize, positionWorld, sin, vec2, vec3 } from 'three/tsl';

// 3 directional non-commensurate swells (pond amp 0.01–0.03 m, lake 0.05–0.2 m, freq 1.0–1.5 rad/m)
export function swellHeight(
  xz: THREE.Node<'vec2'>,
  t: THREE.Node<'float'>,
  amp: THREE.Node<'float'>,
  freq: number,
) {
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

// Fast 5-harmonic analytic wind chop (zero 3D noise taps; scales strictly with amp -> dead-calm at 0)
function analyticWindChop(p: THREE.Node<'vec2'>, t: THREE.Node<'float'>, amp: THREE.Node<'float'>) {
  return sin(p.x.mul(3.17).add(p.y.mul(1.93)).add(t.mul(1.82)))
    .mul(0.36)
    .add(cos(p.x.mul(-4.61).add(p.y.mul(3.37)).sub(t.mul(2.14))).mul(0.24))
    .add(sin(p.x.mul(6.89).sub(p.y.mul(5.23)).add(t.mul(2.91))).mul(0.18))
    .add(cos(p.x.mul(-9.43).sub(p.y.mul(7.71)).sub(t.mul(3.47))).mul(0.13))
    .add(sin(p.x.mul(13.27).add(p.y.mul(11.13)).add(t.mul(4.19))).mul(0.09))
    .mul(amp.mul(0.55));
}

// Finite-difference world normal (eps = 0.024 m: smaller aliases, larger blurs chop)
const height = (q: THREE.Node<'vec2'>) =>
  swellHeight(q, t, amp, freq).add(analyticWindChop(q, t, amp));
const eps = float(0.024),
  p2 = vec2(positionWorld.x, positionWorld.z),
  hC = height(p2);
const gx = height(p2.add(vec2(eps, 0)))
  .sub(hC)
  .div(eps);
const gz = height(p2.add(vec2(0, eps)))
  .sub(hC)
  .div(eps);
const nWater = normalize(vec3(gx.mul(-0.42), float(1), gz.mul(-0.42)));
```

## 3. Fresnel, Beer-Lambert Absorption & Screen-Space Refraction

- **Fresnel (`IOR = 1.333` → `F0 = 0.02`):** `fresnel = mix(0.02, 0.96, pow(1 - clamp(dot(nWater, viewDir), 0.04, 1), 5))`.
  Never raise `F0 > 0.10` or overhead water turns metallic.
- **Beer-Lambert absorption (`T = exp(-σ · depth)`):** red (`σ_r ≈ 0.45 /m`) attenuates **`22.5×`**
  faster than blue (`σ_b ≈ 0.02 /m`), green `σ_g ≈ 0.07 /m`; scale by turbidity (`1` pool, `4–6`
  river, `10+` murky). Clamp `depth = max(waterY - bedY, 0.02)`.
- **Physical single-scatter composite (never `mix(deep, shallow, T.g) * T` which collapses to black):**
  `body = refractedBed.mul(T).add(uInscatterColor.mul(vec3(1).sub(T)))`.
- **Above-water refraction (`viewportSharedTexture`):** scale normal offset by shallow-depth fade so
  shorelines never bleed above-water silhouettes:

```ts
const depthFade = smoothstep(float(0.0), float(0.6), depth);
const refractUV = clamp(
  screenUV.add(nWater.xz.mul(uRefractStrength).mul(depthFade)),
  vec2(0.002),
  vec2(0.998),
); // ~0.02–0.04
const refractedBed = viewportSharedTexture(refractUV).rgb;
const body = refractedBed.mul(T).add(uInscatterColor.mul(vec3(1).sub(T)));
```

- **Underwater Snell's window & TIR (`cameraPosition.y < waterY`, `DoubleSide`):** critical angle
  `θ_c = arcsin(1 / 1.333) ≈ 48.6°` (`cos θ_c ≈ 0.661`).
  `snellWindow = smoothstep(0.62, 0.70, clamp(dot(nWater.negate(), viewDir), 0, 1))`;
  `underwaterSurface = mix(tirBedColor, refractedSkyColor, snellWindow)`.

## 4. Planar Reflection (`reflector()` & `flipX` Gotcha)

```ts
const refl = reflector({ resolutionScale: 0.6, bounces: false }); // r180+: resolutionScale
waterMesh.add(refl.target); // for XZ-authored geometry set refl.target.rotation.x = -Math.PI / 2 first
const distAtten = smoothstep(float(4), float(40), camDist).oneMinus();
refl.uvNode = clamp(
  screenUV.flipX().add(vec2(gx, gz).mul(0.011).mul(distAtten)),
  vec2(0.002),
  vec2(0.998),
);
const reflected = refl.rgb.mul(uReflectionGain); // teardown: refl.dispose()
```

Overriding `refl.uvNode` without `.flipX()` mirrors reflections left-to-right; clamping to `[0.002, 0.998]`
prevents border-smear seams.

## 5. Caustics: Voronoi `F2 − F1`, Fast 2D Cellular & Albedo Modulation

Never downgrade Voronoi caustics to soft sine blobs. Compute `F2 − F1` cell ridges across two
counter-drifting rotated layers (using 2D `3×3` cellular Voronoi — `9` cells, `~3×` faster than 3D
`mx_worley_noise_vec3`'s 27 cells — whenever fragment budget is tight):

```ts
const voronoi2DEdge = Fn(([p, t]: [THREE.Node<'vec2'>, THREE.Node<'float'>]) => {
  const n = floor(p),
    f = fract(p),
    f1 = float(8).toVar(),
    f2 = float(8).toVar();
  for (let y = -1; y <= 1; y++)
    for (let x = -1; x <= 1; x++) {
      const g = vec2(x, y),
        cell = n.add(g),
        s = cell.x.mul(127.1).add(cell.y.mul(311.7));
      const h = vec2(hash(s), hash(s.add(41.3)));
      const o = vec2(sin(t.add(h.x.mul(6.2831))), cos(t.mul(0.87).add(h.y.mul(6.2831))))
        .mul(0.36)
        .add(0.5);
      const d = length(g.add(o).sub(f)),
        nextF1 = min(f1, d);
      f2.assign(min(f2, max(f1, d)));
      f1.assign(nextF1);
    }
  return max(f2.sub(f1), float(0));
});
// Sharpen: fA = exp(-eA * sharp * 3.8) * 0.82 + exp(-eA * sharp * 1.45) * 0.18; combine two rotated scales + cross-term fA*fB*1.65
```

**Physical attenuation & albedo modulation:** caustics are focused irradiance (kill them on overcast
scenes; multiply by surface diffuse albedo, never raw additive emissive):

- `submerged = smoothstep(0, 0.05, depth)`, `depthFade = exp(-max(depth, 0) / 3.4)`,
  `shift = max(depth, 0) * 0.22` (refracted slant),
  `normalMask = mix(0.1, 1.0, smoothstep(0.06, 0.68, dot(normalWorld, refractedLightDir)))`.
- `bedMat.emissiveNode = bedAlbedo.mul(uCausticColor).mul(c).mul(uSunIntensity)`.
- Optional shallow-bed chromatic split: 3 taps with `±0.012–0.018 m` R/B shift (`3×` cost).

## 6. Interactive Ripples, Rain, Foam & Cutaway Walls

- **Interactive capillary-gravity slots (`4–6` `Vector4(x, z, spawnTime, strength)`):**
  `age = max(uElapsed - s.z, 0)`, `front = age * 0.28` (`0.25–0.35 m/s`),
  `band = exp(-180 * (d - front)²)`, `fade = exp(-2.2 * age) * s.w`,
  `h += sin((d - front) * 190) * band * fade * 0.004` (`λ ≈ 3.3 cm`).
- **O(1) tiled rain ripples (2 offset grids avoid cell-border clipping):** tile `g = p2 / 0.35`,
  `phase = fract(t * 0.95 + hash(cellSeed))`, `front = phase * 0.42`,
  `env = exp(-90 * (d - front)²) * (1 - phase)`, `sin((d - front) * 70) * env * 0.0025`.
- **Shoreline foam:** guard graph construction behind `if (foamIntensity > 0)`; modulate shore band
  `smoothstep(0.02, 0.36, shoreDist).oneMinus()` with 3-octave drifting fractal noise.
- **Cutaway walls:** vertical strip (`>= 48` segs/edge) driven by `swellHeight * uv().y` on
  `positionNode`, hair-thin `smoothstep(0.992, 0.998, uv().y)` meniscus, clear `opacity 0.08–0.15`
  (never milky), `renderOrder = 6`.
- **Underwater god rays:** 5–7 crossed slanted sheets, `AdditiveBlending`, `depthWrite: false`,
  `renderOrder = 3`, edge-on dissolve `pow(abs(dot(normalView, viewDir)), 1.3)`.

## 7. Ocean, Rivers, Waterfalls & Surface Assembly

- **Ocean (Gerstner + Jacobian whitecaps):** sum 4–8 directional waves (`phase = dot(dir, xz)*k - uElapsed*sqrt(9.81*k)`,
  keep `sum(Q_i*k_i*A_i) <= 0.85`); `disp = (dir.x*Q*A*cos, A*sin, dir.y*Q*A*cos)`; pinch whitecaps
  where 2×2 horizontal Jacobian `J < 0.25` (`smoothstep(0.05, 0.35, J).oneMinus()`). For multi-km
  horizons, run WebGPU compute **IFFT + JONSWAP** (`256²–512²` RGBA16F at 2–3 cascade tiles: `17 m`, `67 m`, `230 m`).
- **River flow maps:** sample RG flow `(flowX, flowZ)` (`* 2 - 1`), advect two half-cycle phases
  `p0 = fract(t * rate)`, `p1 = fract(t * rate + 0.5)`, crossfade by triangle wave `abs(p0 * 2 - 1)`.
- **Waterfalls:** vertically stretched scrolling foam sheet (`#e2eff5`, `r 0.85`) + plunge-pool churn
  collar + rising mist sprites (`depthWrite: false`, `renderOrder = 8`).
- **Surface assembly:** `MeshBasicNodeMaterial({ transparent: true, depthWrite: false })`,
  `col = mix(body, reflected, fresnel) + uKeySpec * (pow(ndh, 42)*0.36 + pow(ndh, 240)*1.85)`,
  mix foam, `opacityNode = smoothstep(0, 0.06, depth)`, `renderOrder = 4`.

**Performance & never-downgrade rule:** scale `reflector` `0.60–0.75` for mirror-calm hero water
(`0.48–0.50` choppy/mobile), prefer analytic chop + 2D `3×3` Voronoi caustics, and never downgrade
real refraction, `F0 = 0.02`, or Voronoi filaments to alpha film / sine blobs.

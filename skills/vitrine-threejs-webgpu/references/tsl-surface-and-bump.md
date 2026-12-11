# TSL Surfaces: Procedural Bump, Weathering & Decals

Make procedural and baked surfaces hold up at macro range in Three.js r187 (`three/tsl`,
`three/webgpu`) without z-fighting or shader recompiles.

## 1. Why `bumpMap()` Fails & `proceduralBumpNormal` (Mikkelsen 2010)

Built-in `bumpMap(heightNode, scale)` estimates slope by offsetting **texture UVs**—feed it noise
from `positionWorld` / `positionLocal` and the gradient is silently zero (flat). Differentiate any
scalar field per 2×2 pixel quad via `dFdx`/`dFdy` instead:

```ts
import {
  abs,
  cross,
  dFdx,
  dFdy,
  dot,
  faceDirection,
  float,
  length,
  max,
  min,
  normalize,
  normalView,
  positionView,
  sign,
} from 'three/tsl';

/** Perturbed VIEW-space normal for material.normalNode. reliefMeters = real meters (plaster 0.0005, brick 0.003, bark 0.008, rock 0.012, stone 0.02). */
export function proceduralBumpNormal(
  heightNode: THREE.Node<'float'>,
  reliefMeters: number | THREE.Node<'float'> = 0.012,
) {
  const scale = typeof reliefMeters === 'number' ? float(reliefMeters) : reliefMeters;
  const dPx = dFdx(positionView),
    dPy = dFdy(positionView),
    vN = normalize(normalView);
  const r1 = cross(dPy, vN),
    r2 = cross(vN, dPx);
  const fDet = dot(dPx, r1).mul(faceDirection); // keeps back faces correct
  const denom = max(abs(fDet), float(1e-7)); // never divide by zero at silhouettes
  const vGrad = sign(fDet).mul(
    r1.mul(dFdx(heightNode).mul(scale)).add(r2.mul(dFdy(heightNode).mul(scale))),
  );
  const rawSlope = vGrad.div(denom),
    slopeLen = length(rawSlope);
  const clamped = rawSlope.mul(min(slopeLen, float(1.1)).div(max(slopeLen, float(1e-6)))); // stops grazing NaN sparkles
  return normalize(vN.sub(clamped));
}
```

- **Honest units & self-filtering:** `dFdx(positionView)` is meters/pixel, so `reliefMeters` holds
  from `0.3 m` macro to `30 m` and averages out at distance (still fade high octaves past `3–12 m`:
  `microFade = smoothstep(3, 12, camDist).oneMinus()`). Soften sharp steps with `smoothstep` to avoid
  2×2 quad blockiness.
- **No circular `normalWorld`:** inside `normalNode`, read `normalView`/`normalLocal` (never
  `normalWorld`, which depends on `normalNode`). To layer over a tangent normal map, replace
  `normalView` inside `proceduralBumpNormal` with the mapped view normal.
- **Coordinate space:** use `positionWorld` on static meshes, `positionLocal` on moving meshes so
  patterns never swim.

| Surface        | Height field (TSL)                                                                           | Relief (m)         |
| -------------- | -------------------------------------------------------------------------------------------- | ------------------ |
| Rough plaster  | `mx_fractal_noise_float(p.mul(60), 4, 2.1, 0.5)`                                             | `0.0006`           |
| Weathered rock | `mx_fractal_noise_float(p.mul(3), 5, 2.0, 0.55)` + `mx_worley_noise_float(p.mul(8))` × `0.3` | `0.015`            |
| Brick / mortar | rectangular SDF → `smoothstep(0.0, 0.006, d)` (recessed mortar)                              | `0.004`            |
| Bark / metal   | stretched `vec3(30, 3, 30)` fBm / smoothed `mx_worley_noise_float(p.mul(40))`                | `0.008` / `0.0004` |

## 2. Triplanar Projection

Built-in: `triplanarTexture(texX, texY, texZ, scale, positionNode, normalNode)`. For custom weights:
`w = pow(abs(normalWorld), vec3(sharpness))` (`sharpness 4–8` crisp; `1–2` mushy), normalize
`wn = w / (w.x + w.y + w.z)`, blend `p.zy`, `p.xz`, `p.xy`. Break repeats on surfaces `> 4×` tile
size by blending `1×` and `0.37×` (rotated `30°`) weighted by low-frequency noise. Prefer
`proceduralBumpNormal` over triplanar normal maps when no tangent frame is needed.

## 3. World-Space Weathering Masks & Roughness Breakup

Drive every mask from gravity, exposure, or baked AO (`normalWorld.y` = `up`, 3-oct noise `n ∈ [0,1]`):

- **Dust / snow settle:** `settle = smoothstep(0.55, 0.85, up + (n - 0.5) * 0.3)` (snow albedo
  `#ece9e2`, `~0.8–0.9` linear).
- **Moss / dampness:** `settle * smoothstep(0.1, 1.2, positionWorld.y).oneMinus() * smoothstep(0.45, 0.7, n)`.
- **Cavity grime:** `smoothstep(0.35, 0.85, ao).oneMinus() * mix(0.6, 1.0, n)` (`ao = attribute('ao', 'float')`
  or `texture(aoMap, uv(1)).r`); darken `mix(base, base.mul(0.55), grime)`, never pure black.
- **Rain streaks:** vertical faces `smoothstep(0, 0.25, abs(up)).oneMinus()` × stretched
  `positionWorld * vec3(18, 0.8, 18)` noise.
- **Edge wear:** best from baked curvature (`smoothstep(0.6, 0.9, c)`); exact for SDF boxes (`< 4 mm`);
  `length(fwidth(normalView))` fallback shimmers in motion. Polish worn metal roughness (`0.25` vs `0.6`).
- **3-tier roughness breakup:** combine base roughness + macro noise (`p * 0.6`, `±0.08`) + micro
  noise (`p * 25`, `±0.05`) + `grime * 0.1` − `uWetness * 0.5`, clamped `[0.04, 1.0]`. Wetness
  darkens porous albedo `×0.6–0.75` and drops roughness toward `0.1`; non-porous (metal/glass) drops
  roughness only.

## 4. Ephemeral Surface Decals (Ring-Buffer Uniforms)

Evaluate puddles, scorches, footprints, and splashes **inside the receiver material** via a fixed
slot ring buffer (`SLOTS = 6`, `Vector4(x, z, radius, spawnTime)` initialized to `spawnTime = -1e4`)
driven strictly by shared `uElapsed` (zero extra geometry, zero z-fighting, zero shader recompiles):

```ts
let mask: THREE.Node<'float'> = float(0);
for (const s of slots) {
  const age = uElapsed.sub(s.w);
  const life = smoothstep(float(0), float(0.25), age).mul(
    smoothstep(float(6.25), float(10.25), age).oneMinus(),
  );
  const r = max(s.z, float(1e-4)); // guards unused s.z = 0 so smoothstep(low, high) never violates low < high
  const edgeN = mx_fractal_noise_float(positionWorld.mul(9.0), 2, 2.0, 0.5).mul(0.25);
  const d = length(vec2(positionWorld.x, positionWorld.z).sub(vec2(s.x, s.y)));
  const shape = smoothstep(r.mul(0.55), r, d.add(edgeN.mul(r)))
    .oneMinus()
    .mul(step(float(1e-4), s.z));
  mask = max(mask, shape.mul(life));
}
```

| Decal      | Albedo                   | Roughness       | Normal                      | Extra                                        |
| ---------- | ------------------------ | --------------- | --------------------------- | -------------------------------------------- |
| Puddle     | `×0.6` edge, `×0.8` core | `→ 0.03–0.08`   | flatten `mix(n, vN, mask)`  | env reflection + rain rings                  |
| Scorch     | `→ #1a1612` soot/char    | `→ 0.95`        | slight crater bump          | emissive ember core decays first (`0.5–2 s`) |
| Footprint  | `×0.85` compressed       | `−0.1` snow/mud | depressed heel/toe SDF bump | fills with snow over `~30 s`                 |
| Wet splash | `×0.7`                   | `→ 0.15`        | none                        | dries from edge inward                       |

## 5. Decal Meshes, Z-Fighting & Fragment Cost

- **Separate decal meshes (e.g. `DecalGeometry` on curved/skinned receivers):** use `transparent: true`,
  `depthWrite: false`, `polygonOffset: true`, `polygonOffsetFactor: -2`, `polygonOffsetUnits: -2`,
  `renderOrder = 1`, **and** lift `1–5 mm` along `surfaceNormal`. Keep `camera.near` as large as the
  shot allows (`0.05–0.1 m`). Permanent coplanar trim/posters must be modeled with real thickness.
- **Cost & reuse:** `proceduralBumpNormal` is low cost (2 pos + 2 height derivatives); `mx_worley_noise_*`
  searches 27 cells in 3D (avoid `> 2`/pixel); keep decal slots `<= 8`. Build any noise height node
  **once** (`.toVar()` inside `Fn`) and feed it to bump, color, and roughness together so distinct
  call sites do not re-evaluate the noise.

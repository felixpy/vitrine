# TSL Surfaces: Procedural Bump, Weathering, Decals

Purpose: make procedural and baked surfaces read as physical material at macro range — correct
micro-relief, gravity-driven weathering, and short-lived surface events — without z-fighting or
recompiles.

Contents

1. Why `bumpMap()` fails on procedural height
2. `proceduralBumpNormal` (screen-space derivative bump)
3. Height fields worth bumping
4. Triplanar projection (textures and procedural)
5. World-space weathering masks (dust, snow, moss, grime, edge wear)
6. Roughness breakup
7. Ephemeral surface decals (spawn → hold → fade)
8. Z-fighting, depth bias, and decal meshes
9. Cost table

All code imports from `three/tsl` and `three/webgpu` (verified against `three@0.187.0`).

## 1. Why `bumpMap()` fails on procedural height

The built-in `bumpMap(heightNode, scale)` estimates slope by re-sampling a _texture_ at offset UVs.
Feed it a height computed from `positionWorld` / `positionLocal` noise and the "offset sample" is the
same expression with nothing to offset: the gradient is zero and the surface renders perfectly flat,
silently. Use screen-space derivatives instead: `dFdx`/`dFdy` differentiate _any_ expression per 2×2
pixel quad, so they work for noise, SDFs, and texture lookups alike (Mikkelsen 2010, "Bump Mapping
Unparametrized Surfaces on the GPU").

## 2. `proceduralBumpNormal`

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
import type * as THREE from 'three/webgpu';

/**
 * Returns a perturbed VIEW-space normal for `material.normalNode`.
 * heightNode: scalar field in 0..1 (or meters if reliefMeters = 1).
 * reliefMeters: physical relief amplitude. Typical: plaster 0.0005, brick 0.003,
 * bark 0.008, rock 0.012, eroded stone 0.02.
 */
export function proceduralBumpNormal(
  heightNode: THREE.Node<'float'>,
  reliefMeters: number | THREE.Node<'float'> = 0.012,
): THREE.Node<'vec3'> {
  const scale = typeof reliefMeters === 'number' ? float(reliefMeters) : reliefMeters;
  const dPx = dFdx(positionView); // view-space position change per pixel (meters)
  const dPy = dFdy(positionView);
  const vN = normalize(normalView);

  const r1 = cross(dPy, vN);
  const r2 = cross(vN, dPx);
  const fDet = dot(dPx, r1).mul(faceDirection); // faceDirection keeps back faces correct
  const denom = max(abs(fDet), float(1e-7)); // never divide by zero at silhouettes

  const dHdx = dFdx(heightNode).mul(scale);
  const dHdy = dFdy(heightNode).mul(scale);
  const vGrad = sign(fDet).mul(r1.mul(dHdx).add(r2.mul(dHdy)));

  // Clamp slope magnitude: grazing angles otherwise yield inverted normals and NaN sparkles.
  const rawSlope = vGrad.div(denom);
  const slopeLen = length(rawSlope);
  const clamped = rawSlope.mul(min(slopeLen, float(1.1)).div(max(slopeLen, float(1e-6))));
  return normalize(vN.sub(clamped));
}
```

Why it holds up:

- Units are honest: `dFdx(positionView)` is meters per pixel, so `reliefMeters` means real relief.
  The same material looks right at 0.3 m macro and at 30 m.
- It self-filters with distance: as features shrink below a pixel, derivatives average out instead
  of aliasing into shimmer (still add distance fade for very high-frequency fields, §3).
- Derivatives are evaluated per 2×2 quad: expect faint 2-pixel blockiness on extreme close-ups of
  very sharp fields. Soften the field (smoothstep instead of step) rather than fighting it.

Usage and composition:

```ts
const mat = new THREE.MeshStandardNodeMaterial();
mat.normalNode = proceduralBumpNormal(heightNode, 0.006);
// Combine with a tangent-space normal map: perturb on top of the mapped normal by
// replacing normalView inside the function with your mapped view normal (pass it as a param).
```

Do not reference `normalWorld` inside a graph assigned to `normalNode` (it is derived from the normal
you are defining). Read `normalView`/`normalLocal` there; use `normalWorld` freely in color/roughness.

## 3. Height fields worth bumping

| Surface        | Field (TSL)                                                                                | Relief |
| -------------- | ------------------------------------------------------------------------------------------ | ------ |
| Rough plaster  | `mx_fractal_noise_float(p.mul(60), 4, 2.1, 0.5)`                                           | 0.0006 |
| Weathered rock | `mx_fractal_noise_float(p.mul(3), 5, 2.0, 0.55)` + `mx_worley_noise_float(p.mul(8))` × 0.3 | 0.015  |
| Brick/mortar   | rectangular SDF → `smoothstep(0.0, 0.006, d)` (mortar recessed)                            | 0.004  |
| Bark           | `mx_fractal_noise_float(vec3(p.x.mul(30), p.y.mul(3), p.z.mul(30)))` (stretched)           | 0.008  |
| Hammered metal | `mx_worley_noise_float(p.mul(40))` smoothed                                                | 0.0004 |

Use world or object-space position (`positionWorld` for static meshes, `positionLocal` for moving
ones — otherwise the pattern swims as the object moves). Fade high octaves with distance:

```ts
const camDist = length(cameraPosition.sub(positionWorld));
const microFade = smoothstep(float(3), float(12), camDist).oneMinus(); // detail only within ~3–12 m
const h = macro.add(micro.mul(microFade));
```

## 4. Triplanar projection

Built-in for textures: `triplanarTexture(texX, texY, texZ, scale, positionNode, normalNode)`.
For procedural fields or custom blending, write it explicitly — the blend sharpness is the
look-defining parameter:

```ts
import { abs, Fn, normalWorld, pow, positionWorld, texture, vec3 } from 'three/tsl';

const triplanar = Fn(([tex, scale, sharpness]) => {
  const w = pow(abs(normalWorld), vec3(sharpness)); // sharpness 4–8: crisp seams; 1–2: mushy
  const wn = w.div(w.x.add(w.y).add(w.z));
  const p = positionWorld.mul(scale);
  const x = texture(tex, p.zy).rgb;
  const y = texture(tex, p.xz).rgb;
  const z = texture(tex, p.xy).rgb;
  return x.mul(wn.x).add(y.mul(wn.y)).add(z.mul(wn.z));
});
```

- Scale in texels per meter: a 2048² rock set covering 2 m gives ~10 px/cm — enough for macro.
- Break tiling: blend two samples at scales 1× and 0.37× rotated 30°, weighted by low-frequency
  noise. Never ship visible repeats on surfaces larger than 4× the tile size.
- Triplanar normal maps need per-axis swizzle (whiteout blend); for procedural relief prefer
  `proceduralBumpNormal`, which needs no tangent frame at all.

## 5. World-space weathering masks

Weathering obeys gravity, exposure, and contact. Drive every mask from a physical cause:

```ts
import {
  abs,
  attribute,
  color,
  float,
  mix,
  mx_fractal_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  vec3,
} from 'three/tsl';

const up = normalWorld.y; // 1 = faces sky, 0 = vertical, -1 = overhang
const n = mx_fractal_noise_float(positionWorld.mul(1.7), 3, 2.0, 0.5).mul(0.5).add(0.5);

// Dust / snow / sand settle on up-facing surfaces; noise breaks the threshold line.
const settle = smoothstep(float(0.55), float(0.85), up.add(n.sub(0.5).mul(0.3)));

// Moss/lichen: up-facing AND shaded AND low (damp). Height band in meters.
const damp = smoothstep(float(0.1), float(1.2), positionWorld.y).oneMinus();
const moss = settle.mul(damp).mul(smoothstep(float(0.45), float(0.7), n));

// Cavity grime from baked AO (vertex attribute or uv1 AO map). AO 1 = open, 0 = occluded.
const ao = attribute('ao', 'float'); // or texture(aoMap, uv(1)).r
const grime = smoothstep(float(0.35), float(0.85), ao)
  .oneMinus()
  .mul(mix(float(0.6), float(1.0), n));

// Rain streaks: vertical faces, long in Y, short in XZ.
const streakN = mx_fractal_noise_float(positionWorld.mul(vec3(18, 0.8, 18)), 2, 2.0, 0.5);
const streaks = smoothstep(float(0.0), float(0.25), abs(up))
  .oneMinus()
  .mul(smoothstep(float(0.1), float(0.5), streakN));

const base = albedoNode;
let col = mix(base, base.mul(0.55), grime); // grime darkens, never pure black
col = mix(col, color('#4f5a2a'), moss.mul(0.85));
col = mix(col, color('#ece9e2'), settle.mul(uSnowAmount)); // snow albedo ~0.8–0.9 linear
```

Edge wear (paint chipped off convex edges, metal polished on handles):

| Source of curvature        | How                                                                            | Quality  |
| -------------------------- | ------------------------------------------------------------------------------ | -------- |
| Baked curvature attribute  | Bake convexity in the DCC to vertex color / uv1 map; `smoothstep(0.6, 0.9, c)` | Best     |
| Screen-space normal change | `length(fwidth(normalView))` — cheap, view-dependent, shimmers in motion       | Fallback |
| SDF bevel distance         | For procedural boxes: distance to nearest edge `< 0.004 m`                     | Exact    |

Threshold wear with noise (`wear = smoothstep(0.55, 0.75, curvature + (n - 0.5) * 0.4)`), reveal the
underlayer color, and lower roughness on worn metal (handled surfaces polish: 0.25 vs 0.6).

## 6. Roughness breakup

Uniform roughness is the fastest tell of CG. Layer three scales:

```ts
const macroR = mx_fractal_noise_float(positionWorld.mul(0.6), 2, 2.0, 0.5).mul(0.08);
const microR = mx_fractal_noise_float(positionWorld.mul(25), 3, 2.0, 0.5).mul(0.05);
const rough = clamp(
  float(0.62)
    .add(macroR)
    .add(microR)
    .add(grime.mul(0.1)) // grime is rougher
    .sub(uWetness.mul(0.5)),
  float(0.04),
  float(1.0),
);
mat.roughnessNode = rough;
```

Reference ranges: wet asphalt 0.05–0.15, dry concrete 0.85–0.95, varnished wood 0.3–0.45,
brushed steel 0.3–0.4, polished chrome 0.02–0.08, skin 0.45–0.6, snow 0.6–0.8. Wetness: darken
albedo ×0.6–0.75 (porous) and drop roughness toward 0.1; non-porous (metal, glass) only loses
roughness.

## 7. Ephemeral surface decals (spawn → hold → fade)

Puddles, scorch marks, footprints, impact craters, splashes: evaluate them _inside the receiving
surface's material_ as world-space masks. Zero extra geometry, zero z-fighting, and they inherit the
surface's lighting exactly.

Slot pattern — a fixed ring buffer of `vec4` uniforms (`x, z, radius, spawnTime`), unrolled in JS.
Fixed count = one compile; writing a slot is a uniform update, never a recompile.

```ts
import * as THREE from 'three/webgpu';
import {
  float,
  length,
  max,
  mx_fractal_noise_float,
  positionWorld,
  smoothstep,
  step,
  uniform,
  vec2,
} from 'three/tsl';

const uElapsed = uniform(0); // shared scene/stage clock updated every frame (never built-in `time`)
const SLOTS = 6;
const slots = Array.from({ length: SLOTS }, () => uniform(new THREE.Vector4(0, 0, 0, -1e4)));

// Lifecycle: spawn ramp → hold → fade (seconds). Smoothstep both ends: strictly low < high.
const SPAWN = 0.25,
  HOLD = 6.0,
  FADE = 4.0;
let scorch: THREE.Node<'float'> = float(0);
for (const s of slots) {
  const age = uElapsed.sub(s.w);
  const life = smoothstep(float(0), float(SPAWN), age).mul(
    smoothstep(float(SPAWN + HOLD), float(SPAWN + HOLD + FADE), age).oneMinus(),
  );
  const d = length(vec2(positionWorld.x, positionWorld.z).sub(vec2(s.x, s.y)));
  const edgeN = mx_fractal_noise_float(positionWorld.mul(9.0), 2, 2.0, 0.5).mul(0.25);
  const r = max(s.z, float(1e-4)); // guard unused slots (s.z = 0) so smoothstep low < high always holds
  const active = step(float(1e-4), s.z);
  const shape = smoothstep(r.mul(0.55), r, d.add(edgeN.mul(r)))
    .oneMinus()
    .mul(active); // ragged edge
  scorch = max(scorch, shape.mul(life));
}

let next = 0;
export function spawnDecal(x: number, z: number, radius: number, nowSeconds: number) {
  slots[next].value.set(x, z, radius, nowSeconds); // stamp from the same clock that feeds uElapsed
  next = (next + 1) % SLOTS;
}
```

Apply per decal type (each is a physical change, not a sticker):

| Decal      | Albedo                      | Roughness      | Normal                      | Extra                                              |
| ---------- | --------------------------- | -------------- | --------------------------- | -------------------------------------------------- |
| Puddle     | ×0.6 at edge, ×0.8 center   | → 0.03–0.08    | flatten: `mix(n, vN, mask)` | env reflection does the rest; ripple rings in rain |
| Scorch     | → `#1a1612` soot, char core | → 0.95         | slight crater bump          | emissive ember core decays first (0.5–2 s)         |
| Footprint  | ×0.85 compressed            | snow/mud: −0.1 | depressed heel/toe SDF bump | fill with snow over ~30 s                          |
| Wet splash | ×0.7                        | → 0.15         | none                        | dries from edge inward                             |

Always drive decals from the shared `uElapsed` uniform and stamp `spawnTime` from that same clock so
decals freeze cleanly when paused and stay deterministic during stepped video capture.

## 8. Z-fighting, depth bias, and decal meshes

When a decal must be separate geometry (projected onto skinned/complex meshes, or shared by many
materials):

```ts
const decalMat = new THREE.MeshStandardNodeMaterial({
  transparent: true,
  depthWrite: false, // never occlude what sits on top of it
  polygonOffset: true,
  polygonOffsetFactor: -2, // pull toward camera in depth (slope-scaled)
  polygonOffsetUnits: -2,
});
decalMesh.renderOrder = 1; // after the opaque receiver
decalMesh.position.addScaledVector(surfaceNormal, 0.002); // 2 mm physical lift as well
```

- Lift 1–5 mm _and_ use polygonOffset: offset alone fails at grazing angles with a far near/far
  ratio; lift alone shows parallax gaps at macro range. Keep `camera.near` as large as the shot
  allows (0.05–0.1 m) — depth precision is dominated by near.
- Use `DecalGeometry` (three/addons) for projected decals on curved meshes; cap its polygon count.
- Coplanar co-authored geometry (trim on a wall, a poster on a board) must be modeled with a real
  gap or thickness; never rely on depth bias for permanent layers.

## 9. Cost table (fragment, approximate ALU per pixel)

| Feature                         | Relative cost | Notes                                        |
| ------------------------------- | ------------- | -------------------------------------------- |
| `proceduralBumpNormal`          | low           | 2 derivatives of position + 2 of height      |
| `mx_fractal_noise_float`, 3 oct | medium        | Each octave ≈ one 3D gradient noise          |
| `mx_worley_noise_*`             | high          | 27-cell search in 3D; avoid > 2 per pixel    |
| Triplanar texture               | 3× samples    | Skip axes with weight < 0.01 via sharp blend |
| 6 decal slots                   | low–medium    | Early-out impossible; keep slots ≤ 8         |

Derivatives come free from the 2×2 pixel quad, but each _distinct_ call site re-runs the noise.
Build the height node once and feed that same node to the bump and to color/roughness masks
(`.toVar()` when it sits inside an `Fn`).

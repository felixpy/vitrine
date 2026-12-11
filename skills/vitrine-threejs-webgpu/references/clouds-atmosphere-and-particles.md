# Clouds, Atmosphere, and Particles

Physically grounded skies, PMREM environments, studio backdrops, fog, multi-scatter volumetric
clouds, light shafts, and GPU compute particles with precipitation occlusion in TSL (`three@0.187.0`).
Drive animations from shared `uElapsed = uniform(0)` (never `time`), and keep `smoothstep(low, high, x)`
strictly `low < high` (invert via `.oneMinus()`).

## 1. Physical Sky (`SkyMesh`) & Procedural PMREM Environments

```ts
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';

const sky = new SkyMesh();
sky.scale.setScalar(10000);
sky.turbidity.value = 3.5;
sky.rayleigh.value = 1.8;
sky.mieCoefficient.value = 0.005;
sky.mieDirectionalG.value = 0.82;
sky.cloudCoverage.value = 0; // disable built-in clouds when using deterministic custom clouds
sky.sunPosition.value.setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - 14),
  THREE.MathUtils.degToRad(135),
);

// Bake PMREM in an isolated env scene with sun disc hidden (prevents ringing), then reparent sky:
const skyEnv = new THREE.Scene();
skyEnv.add(sky);
sky.showSunDisc.value = 0;
const pmrem = new THREE.PMREMGenerator(renderer); // requires await renderer.init() first
const envTarget = pmrem.fromScene(skyEnv, 0.02); // caller disposes envTarget
pmrem.dispose();
sky.showSunDisc.value = 1;
scene.add(sky);
scene.environment = envTarget.texture;
```

- **Night skies:** dome zenith `#060d1c` → horizon airglow `#14243b`, sparse hash starfield masked
  above horizon, sharp moon disc (`~0.52°` angular diameter), plus cool-key PMREM.
- **0 KB procedural studio/mood PMREM:** build a temporary `env` scene with a vertex-colored `BackSide`
  sphere (`y >= 0`: `lerp(horizon, zenith, y^0.58)`; `y < 0`: `lerp(horizon, nadir, (-y)^0.45)`) plus
  double-ring HDR emissive softbox circles per light card (soft halo `[1.9× size, 0.35× gain]` + hot
  core `[1.0×, 1.0×]` for smooth specular lobe falloff), bake via `pmrem.fromScene(env, sigma ?? 0.035)`,
  and immediately dispose the temporary scene's geometries/materials and `pmrem`.
- **sRGB hex anchors** (`THREE.Color` parses hex as sRGB → linear): low-sun day `#2c4c7a → #e8b982`;
  dusk `#131b36 → #8d4c5c`; night `#07111f → #16273c`; studio `#1b212c → #2d3544`. Align card
  directions with scene lights so reflections and shadows agree.

## 2. Atmospheric Radial Backdrop & Fog

Never leave non-space scenes at flat `#000000`. Use an elliptical screen-space radial gradient on
`scene.backgroundNode` (`#1b2330` inner → `#0b0f16` outer, `r = clamp(length(vec2((uv.x-0.5)*1.12, uv.y-0.48)) / 0.92, 0, 1)`,
`pow(smoothstep(0, 1, r), 1.15)`). **Never add dither inside linear `scene.backgroundNode`**—apply
display-space TPDF `±1 LSB` dither once after `renderOutput()` (`references/post-and-shadows.md` §1–§2).

- **Height fog:** `scene.fogNode = fog(fogCol, max(densityFogFactor(0.012), exponentialHeightFogFactor(0.08, 1.2)))`
  (match `fogCol` to horizon). Respect Koschmieder visibility (`V = 3.912 / σ`): real clear-air aerial
  perspective uses `σ ≈ 1e-5..1e-4 /m` (`40–400 km`); dramatized valley mist/diorama haze uses
  `σ ≈ 0.01–0.02 /m` (`~200–390 m`).
- **Ground mist cards:** merge `10–16` tilted quads into 1 `BufferGeometry` (`depthWrite: false`,
  `NormalBlending`), drifting 3-oct fBm × radial UV mask (`peak opacity ~0.2`), optional point-flash
  inscatter `exp(-dist / 4.5) * uFlashIntensity`.

## 3. Multi-Scatter Volumetric Clouds (Solid Cumulus, Never Wispy Smoke)

| Approach            | Cost                                        | Use when                                       |
| ------------------- | ------------------------------------------- | ---------------------------------------------- |
| Layered cards       | 1 draw, `10–16` quads                       | Background cloud banks, mist, smoke masses     |
| Impostor billboards | 1 instanced draw                            | Many distant cumulus                           |
| Raymarched volume   | Frame-time budgeted + temporal reprojection | Hero clouds camera approaches or flies through |

1. **Multi-scale 3D density:** shape macro Perlin–Worley volume by coverage + altitude profile (flat
   condensation base, rounded tops), then erode outer edges with fine 3D Worley detail:
   `density = clamp(macro * heightProfile - fineWorley * (1 - macro) * erosion, 0, 1)`.
2. **High extinction + 3-octave multi-scattering (Wrenninge/Oz):** set `σ_t` high enough that dense
   cores reach `T -> 0` (opaque mass, never translucent smoke). Sum 3 scattering octaves decaying
   amplitude, attenuation, and phase eccentricity by `0.5^n` with dual-lobe Henyey–Greenstein
   (`g_fwd = 0.72`, `g_back = -0.25`, mix `0.25`) + Beer–Powder crease `mix(0.65, 1.0, 1 - exp(-2·σ·od))`,
   plus altitude-graded sky ambient (cool underside → luminous crown).
3. **Jittered temporal reprojection in capped HDR RT:** render into `HalfFloatType` RT (`<= 1280 px`
   long edge, `0.5×` scale) with frame-rotating IGN ray jitter, reproject previous frame via previous
   view-projection (clamp/reject on disocclusion), size primary/light steps to real GPU frame budget,
   and `Break()` once `T < 0.01`.

```ts
const HG = (cosT, g) =>
  float(1 - g * g).div(
    float(1 + g * g)
      .sub(cosT.mul(2 * g))
      .pow(1.5)
      .mul(4 * Math.PI),
  );

const multiScatter = (od, cosT, sigma) => {
  const sum = float(0).toVar();
  for (let n = 0, a = 1; n < 3; n++, a *= 0.5) {
    const phase = mix(HG(cosT, 0.72 * a), HG(cosT, -0.25 * a), 0.25);
    sum.addAssign(
      exp(od.mul(-sigma * a))
        .mul(phase)
        .mul(a),
    );
  }
  return sum.mul(mix(float(0.65), float(1.0), float(1).sub(exp(od.mul(-2.0 * sigma)))));
};
// Energy-conserving march step: dT = exp(-dens * stepLen * SIGMA); L += T * Ls * (1 - dT); T *= dT;
```

## 4. Light Shafts

Only add shafts with a real occluder/aperture (window, canopy gap, headlamp, lens), aligned to key
light. Open cone (`CylinderGeometry(top, bot, len, 32, 1, true)`, apex at origin) or 4–6 crossed
sheets, `AdditiveBlending`, `depthWrite: false`, `DoubleSide`:

- `angular = pow(clamp(abs(dot(normalize(normalView), normalize(-positionView))), 0, 1), 2.2)`
- `axial = smoothstep(0.86, 1.0, uv().y).oneMinus().mul(pow(uv().y, 1.55))`
- Modulate by drifting 3-oct `positionWorld` wisps; assign `colorNode = uShaftColor.mul(a)`, `opacityNode = a`.

## 5. GPU Compute Particles + Top-Down Precipitation Occlusion

Gate storage buffers + `compute()` behind `backend.isWebGPUBackend` (provide reduced CPU/instanced
fallback for WebGL2). Never let rain or snow fall through roofs/bridges: render static occluders
once from a top-down `OrthographicCamera` into `HalfFloatType` `occlHeightTex` (writing
`vec4(positionWorld.y, 0, 0, 1)`, cleared to `-1e4`) and sample in compute via explicit LOD
**`textureLevel(occlHeightTex, occUV, float(0)).r`** (WGSL compute forbids implicit derivatives):

```ts
const pos = instancedArray(COUNT, 'vec3'),
  vel = instancedArray(COUNT, 'vec3');
const update = Fn(() => {
  const i = instanceIndex,
    p = pos.element(i),
    v = vel.element(i);
  const terminal = vec3(0, -1.0, 0).add(uWind); // snow ~-1 m/s; rain ~-9; embers ~+1.5
  v.assign(mix(v, terminal.add(flutter(p)), float(1).sub(uDt.div(0.5).negate().exp())));
  p.addAssign(v.mul(uDt));
  // Wrap XZ safely for negative wind via fract()
  p.x.assign(fract(p.x.add(BOX.half).div(BOX.span)).mul(BOX.span).sub(BOX.half));
  p.z.assign(fract(p.z.add(BOX.half).div(BOX.span)).mul(BOX.span).sub(BOX.half));
  const occlY = textureLevel(
    occlHeightTex,
    vec2(p.x.add(BOX.half).div(BOX.span), p.z.add(BOX.half).div(BOX.span)),
    float(0),
  ).r;
  If(p.y.lessThan(BOX.floor).or(p.y.lessThanEqual(occlY)), () => {
    // Respawn BOTH X and Z with large prime stride so frame k never correlates with frame k-1
    p.y.assign(BOX.top);
    p.x.assign(
      hash(i.toFloat().add(uSeed.mul(100003)))
        .sub(0.5)
        .mul(BOX.span),
    );
    p.z.assign(
      hash(i.toFloat().add(uSeed.mul(100019)).add(37))
        .sub(0.5)
        .mul(BOX.span),
    );
  });
})().compute(COUNT);
// Call sync renderer.compute(init) once post-init; per frame: uDt.value = min(dt, 0.1); uSeed.value += 1; renderer.compute(update);
```

- **Rendering:** `SpriteNodeMaterial({ transparent: true, depthWrite: false })`, `positionNode = pos.toAttribute()`,
  `sprites = new THREE.Sprite(mat); sprites.count = COUNT; sprites.frustumCulled = false`. Rain uses
  velocity-stretched `InstancedMesh` quads (`alpha 0.15–0.3`). Use `AdditiveBlending` for emissives
  only (smoke/snow/dust MUST use `NormalBlending`).
- **Soft particles (eliminate hard geometry intersection seams):**
  `sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).x, cameraNear, cameraFar)`;
  `softFade = clamp(positionView.z.sub(sceneZ).div(0.25), 0, 1)`.

| Particle             | Terminal v                            | Size                               | Motion                                            |
| -------------------- | ------------------------------------- | ---------------------------------- | ------------------------------------------------- |
| Rain / Snow          | `6–9` / `0.8–1.5 m/s` down            | `1–3` / `2–10 mm`                  | `2–5 cm` streaks / `0.2–0.5 m` flutter `0.5–1 Hz` |
| Dust / Ember / Smoke | `0.01–0.05` / `0.5–2` up / `0.3–1` up | `10–100 µm` / `1–3 mm` / `0.1→2 m` | Brownian / cools red `1–3 s` / expands & fades    |

## 6. Blackbody Fire/Smoke & Budgets

Planckian sRGB anchors: `1000 K #ff3800` (coal), `1900 K #ff8300` (ember), `2500 K #ffa148` (wood
flame), `3200 K #ffbb78` (core), `5500 K #ffecdf` (sun), `6500 K #fff9fb` (arc). Scale HDR fire
emissive `6 → 0.2` across `age01`, transition to `#3a3530` `NormalBlending` smoke (`alpha 0.1–0.3`,
grow `4–10×`) after `age01 ≈ 0.6`, and pair with a `uElapsed`-flickered practical `PointLight`
(`1–2 m`, `±15%`).

**Budgets:** PMREM once/mood (`5–20 ms`); mist `<= 16` merged quads (`<= 8` mob.); clouds capped HDR
RT (`<= 1280 px` desktop, `<= 720 px` mob.); shafts `<= 4` (`<= 2` mob.); compute particles `<= 1 M`
(`<= 100 k` mob.); overdraw `<= 8` layers (`<= 4` mob.). Fade particles within `1 m` of camera.

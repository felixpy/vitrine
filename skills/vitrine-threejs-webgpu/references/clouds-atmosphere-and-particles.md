# Clouds, Atmosphere, and Particles

Purpose: physically grounded air — physical sky, PMREM environments, studio backdrops, fog, clouds,
light shafts, and GPU particles with precipitation occlusion — built in TSL with strict budgets.

Contents

1. Physical sky (`SkyMesh`, night sky) and procedural PMREM environments
2. Atmospheric radial backdrop (never `#000000`, dither post-output)
3. Height fog, real aerial perspective vs diorama haze, and ground mist
4. Volumetric clouds: layered cards vs raymarch
5. Light shafts (only with an occluder/aperture)
6. GPU compute particles + precipitation occlusion
7. Rendering particles: sprites, instanced quads, soft depth fade
8. Fire and smoke blackbody color temperature
9. Budgets

Drive every animated shader from one shared `uElapsed = uniform(0)` (never built-in `time`).
Keep every `smoothstep(low, high, x)` strictly `low < high` (invert with `.oneMinus()`).

## 1. Physical sky and procedural PMREM environments

### Physical daylight sky (`SkyMesh`) & night sky

For full-bleed exterior daylight/dusk scenes, use Three.js's WebGPU Preetham Rayleigh + Mie sky:

```ts
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';

const sky = new SkyMesh();
sky.scale.setScalar(10000);
sky.turbidity.value = 3.5; // atmospheric haze (2 crisp, 8 hazy)
sky.rayleigh.value = 1.8; // blue molecular scatter
sky.mieCoefficient.value = 0.005; // aerosol forward scatter halo around sun
sky.mieDirectionalG.value = 0.82; // sun halo tightness (0.75–0.92)
sky.cloudCoverage.value = 0; // disable built-in clouds when using deterministic custom clouds
const sunDir = new THREE.Vector3().setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - 14), // 14 deg elevation
  THREE.MathUtils.degToRad(135),
);
sky.sunPosition.value.copy(sunDir);

// Bake PMREM from SkyMesh in an isolated env scene with the sun disc hidden (prevents ringing).
const skyEnvScene = new THREE.Scene();
skyEnvScene.add(sky);
sky.showSunDisc.value = 0;
const pmrem = new THREE.PMREMGenerator(renderer); // requires await renderer.init() first
const envTarget = pmrem.fromScene(skyEnvScene, 0.02); // caller disposes envTarget
pmrem.dispose();
sky.showSunDisc.value = 1;
scene.add(sky); // reparents sky from skyEnvScene into the main scene
scene.environment = envTarget.texture;
```

For night skies (where Preetham goes black), render a dome with deep zenith (`#060d1c`) → faint
horizon airglow (`#14243b`), a sparse hash starfield masked above the horizon, and a sharp moon disc
(`~0.52°` angular diameter) paired with a cool-key PMREM below.

### Procedural studio / custom PMREM environments (0 KB)

Generate rich IBL reflections from a temporary scene (vertex-graded dome + emissive HDR softbox
cards for key, warm bounce, and cool rim), filter once with `PMREMGenerator`, and dispose the env
scene immediately:

```ts
export function proceduralEnvironment(
  renderer: THREE.WebGPURenderer,
  p: {
    zenith: string; // sRGB hex (THREE.Color converts hex -> linear working space)
    horizon: string;
    nadir: string;
    cards: { dir: [number, number, number]; color: string; intensity: number; size: number }[];
    sigma?: number;
  },
): THREE.RenderTarget {
  const R = 20;
  const env = new THREE.Scene();
  const dome = new THREE.SphereGeometry(R, 32, 24);
  const pos = dome.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const z = new THREE.Color(p.zenith),
    h = new THREE.Color(p.horizon),
    n = new THREE.Color(p.nadir);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / R;
    if (y >= 0) c.copy(h).lerp(z, Math.pow(y, 0.58));
    else c.copy(h).lerp(n, Math.pow(-y, 0.45));
    c.toArray(cols, i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  env.add(
    new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })),
  );
  for (const card of p.cards) {
    const dir = new THREE.Vector3(...card.dir).normalize();
    for (const [scale, gain, dist] of [
      [1.9, 0.35, 0.92],
      [1.0, 1.0, 0.88],
    ] as const) {
      const m = new THREE.Mesh(
        new THREE.CircleGeometry(card.size * scale, 24),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(card.color).multiplyScalar(card.intensity * gain), // HDR > 1
          side: THREE.DoubleSide,
        }),
      );
      m.position.copy(dir).multiplyScalar(R * dist);
      m.lookAt(0, 0, 0);
      env.add(m); // soft halo + hot core = realistic specular lobe falloff
    }
  }
  const pmrem = new THREE.PMREMGenerator(renderer); // requires await renderer.init() first
  try {
    return pmrem.fromScene(env, p.sigma ?? 0.035); // caller disposes returned RenderTarget
  } finally {
    env.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    pmrem.dispose();
  }
}
```

sRGB hex anchors (`THREE.Color` parses hex as sRGB and converts to linear): low-sun day zenith
`#2c4c7a` → horizon `#e8b982`; dusk `#131b36` → `#8d4c5c`; night `#07111f` → `#16273c`; studio
`#1b212c` → `#2d3544`. Match card directions to scene lights so reflections and shadows agree.

## 2. Atmospheric radial backdrop

A flat `#000000` background clips shadows and kills spatial depth. Use a smooth screen-space radial
gradient on `scene.backgroundNode` whose darkest outer tone stays above pure black (e.g. `#0b0f16`):

```ts
import { clamp, float, length, mix, pow, screenUV, smoothstep, uniform, vec2 } from 'three/tsl';

const inner = uniform(new THREE.Color('#1b2330')); // sRGB hex -> linear
const outer = uniform(new THREE.Color('#0b0f16')); // never #000000
const d = vec2(screenUV.x.sub(0.5).mul(1.12), screenUV.y.sub(0.48)); // widescreen ellipse
const r = clamp(length(d).div(0.92), float(0), float(1));
const v = pow(smoothstep(float(0), float(1), r), float(1.15));
scene.backgroundNode = mix(inner, outer, v);
```

**Do NOT add dither inside linear `scene.backgroundNode`.** Apply display-encoded TPDF `±1 LSB`
dither once after `renderOutput()` (see `references/post-and-shadows.md` §1–§2).

## 3. Height fog, aerial perspective, and ground mist

Built-in nodes: `scene.fogNode = fog(color, factor)` with `rangeFogFactor(near, far)`,
`densityFogFactor(density)`, or `exponentialHeightFogFactor(density, height)` (below `height`).

```ts
import { color, densityFogFactor, exponentialHeightFogFactor, fog, max } from 'three/tsl';

const fogCol = color('#8fa3b8'); // match horizon color so fog never reads as a grey veil
scene.fogNode = fog(fogCol, max(densityFogFactor(0.012), exponentialHeightFogFactor(0.08, 1.2)));
```

Be honest about physical extinction `σ` (`Koschmieder visibility = 3.912 / σ`):

- **Real clear-air aerial perspective**: `σ ≈ 1e-5` to `1e-4 /m` (visibility `40–400 km`). Use this
  scale on true multi-kilometer terrain/flight worlds.
- **Dramatized diorama haze / valley mist**: `σ ≈ 0.01–0.02 /m` (visibility `~200–390 m`). Valid
  for misty valleys, harbors, or stylized tabletop compression — never mislabel it as clear air.

Ground mist as geometry: merge 10–16 tilted layered quads into one `BufferGeometry` (1 draw call),
alpha from drifting fBm × radial UV mask, `depthWrite: false`, normal blending:

```ts
const drift = vec3(uElapsed.mul(0.16), uElapsed.mul(0.06), uElapsed.mul(0.1));
const n1 = mx_fractal_noise_float(positionWorld.mul(0.72).sub(drift), 3, 2.05, 0.5)
  .mul(0.5)
  .add(0.5);
const billow = smoothstep(float(0.24), float(0.84), n1);
const radial = smoothstep(float(0.14), float(0.49), length(uv().sub(0.5))).oneMinus();
mistMat.opacityNode = clamp(radial.mul(billow).mul(uOpacity), float(0), float(0.95)); // peak ~0.2
const scatter = exp(length(positionWorld.sub(uFlashPos)).negate().div(4.5)).mul(uFlashIntensity);
mistMat.colorNode = uMistColor.mul(mix(float(0.72), float(1.12), n1)).add(uFlashColor.mul(scatter));
```

## 4. Volumetric clouds

| Approach            | Cost                                        | Use when                                        |
| ------------------- | ------------------------------------------- | ----------------------------------------------- |
| Layered cards       | 1 draw, ~10–16 quads                        | Background cloud banks, mist, smoke masses      |
| Impostor billboards | 1 instanced draw                            | Many distant cumulus; bake or generate textures |
| Raymarched volume   | Frame-time budgeted + temporal reprojection | Hero clouds the camera approaches or moves near |

### Optical cloud physics (solid cumulus mass, never wispy gray smoke)

Real cumulus clouds look bright, solid, and sculpted because they combine **high optical
extinction** (`σ_t`) with **multi-scattering**:

1. **Multi-scale 3D density hierarchy:** shape a low-frequency 3D Perlin–Worley macro volume by
   coverage and altitude profile (flat condensation base, rounded billowing tops), then **erode**
   only the outer shell with fine 3D Worley detail noise (`base - detail * (1 - base) * erosion`).
   Avoid pure low-frequency fBm blobs or uniform density sheets.
2. **Opaque cores + multi-scattering energy conservation:** set extinction `σ_t` high enough that
   dense cloud interiors reach true opacity (`T -> 0`) rather than reading as translucent vapor.
   Single-scatter Beer's law (`exp(-σ·od)`) turns dense clouds dark gray; approximate 2–3 octaves
   of internal multiple scattering by summing progressively softer attenuation, luminance, and phase
   eccentricity (`a^n`, `b^n`, `c^n`, e.g. `a = 0.5, b = 0.5, c = 0.5`) with a dual-lobe
   Henyey–Greenstein phase (forward silver-lining `g ≈ 0.72` + gentle back-scatter `g ≈ -0.25`) and
   a subtle Beer–Powder self-shadow crease term (`1 - exp(-2·σ·od)`). Modulate sky ambient with
   normalized cloud altitude so sunlit tops stay luminous while undersides remain cool and grounded.
3. **Jittered temporal reprojection in a capped offscreen HDR RT:** render volumetric clouds into a
   capped `HalfFloatType` offscreen target (`<= 1280 px` long edge, typically `0.5×` scale) using
   frame-rotating blue-noise / IGN ray jitter, then reproject the previous frame's cloud buffer via
   previous view-projection matrices (clamping / rejecting on disocclusion or motion delta). Size
   primary and light-march step counts to your real GPU frame-time budget rather than an arbitrary
   fixed step cap, and early-out as soon as `T < 0.01`.

```ts
import { Break, clamp, exp, float, Fn, If, Loop, mix, vec3, vec4 } from 'three/tsl';

const HG = (cosT, g) => {
  const g2 = g * g;
  return float(1 - g2).div(
    float(1 + g2)
      .sub(cosT.mul(2 * g))
      .pow(1.5)
      .mul(4 * Math.PI),
  );
};

// 3-octave multi-scattering approximation (Wrenninge / Oz): keeps dense cores bright and sculpted.
const multiScatter = (od, cosT, sigma) => {
  const sum = float(0).toVar();
  let amp = 1.0; // luminance octave weight (b^n)
  let atten = 1.0; // optical-depth falloff (a^n)
  let ecc = 1.0; // phase eccentricity decay (c^n)
  for (let n = 0; n < 3; n++) {
    const phase = mix(HG(cosT, 0.72 * ecc), HG(cosT, -0.25 * ecc), 0.25);
    sum.addAssign(
      exp(od.mul(-sigma * atten))
        .mul(phase)
        .mul(amp),
    );
    amp *= 0.5;
    atten *= 0.5;
    ecc *= 0.5;
  }
  const powder = mix(float(0.65), float(1.0), float(1).sub(exp(od.mul(-2.0 * sigma))));
  return sum.mul(powder);
};

// Base macro Perlin-Worley volume eroded at edges by fine 3D Worley detail (pseudo-interface):
// density(p) = clamp((macroShape(p) * heightProfile(p) - fineWorley(p) * edgeErosion), 0, 1)
const march = Fn(([ro, rd, tStart, stepLen, jitter]) => {
  const T = float(1).toVar();
  const L = vec3(0).toVar();
  const t = tStart.add(jitter.mul(stepLen)).toVar(); // temporal IGN jitter
  const cosT = rd.dot(sunDir);
  Loop(PRIMARY_STEPS, () => {
    const p = ro.add(rd.mul(t));
    const dens = cloudDensity(p); // multi-scale Perlin-Worley eroded volume
    If(dens.greaterThan(0.001), () => {
      const od = lightOpticalDepth(p); // exponentially spaced sun-march taps
      const scatter = multiScatter(od, cosT, SIGMA);
      const hFrac = clamp(p.y.sub(CLOUD_BASE).div(CLOUD_THICKNESS), float(0), float(1));
      const ambient = mix(ambientBase, ambientTop, hFrac); // cool base -> bright sunlit crown
      const Ls = sunColor.mul(scatter).add(ambient);
      const dT = exp(dens.mul(stepLen).mul(-SIGMA));
      L.addAssign(T.mul(Ls).mul(float(1).sub(dT))); // energy-conserving integration
      T.mulAssign(dT);
    });
    t.addAssign(stepLen);
    If(T.lessThan(0.01), () => {
      Break();
    });
  });
  return vec4(L, float(1).sub(T));
});
```

## 5. Light shafts

Only add volumetric shafts where an occluder/aperture justifies them (window, canopy gap, headlamp,
lighthouse lens) and align them to the key light and cast shadows:

```ts
const facing = abs(dot(normalize(normalView), normalize(positionView.negate())));
const angular = pow(clamp(facing, float(0), float(1)), float(2.2)); // Fresnel edge dissolve
const axial = smoothstep(float(0.86), float(1.0), uv().y)
  .oneMinus()
  .mul(pow(uv().y, float(1.55)));
const wisps = mx_fractal_noise_float(
  positionWorld.mul(1.25).add(vec3(0, uElapsed.mul(0.24), 0)),
  3,
  2,
  0.5,
);
const a = clamp(
  axial
    .mul(angular)
    .mul(mix(float(1), wisps.mul(0.67).add(0.67), 0.48))
    .mul(uI),
  float(0),
  float(1),
);
shaftMat.colorNode = uShaftColor.mul(a);
shaftMat.opacityNode = a;
// MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide })
```

Geometry: open cone (`CylinderGeometry(top, bottom, len, 32, 1, true)` translated so the apex sits
at local origin) or 4–6 crossed sheets; aim via `quaternion.setFromUnitVectors(down, dir)`.

## 6. GPU compute particles + precipitation occlusion

Storage buffers + compute run on WebGPU only — gate on `backend.isWebGPUBackend` and provide a
reduced CPU or instanced fallback for WebGL2.

### Top-down precipitation occlusion map

Never let snow or rain pass through roofs, bridges, or eaves (`references/lookdev-calibration.md`
§6). Render a
one-shot (or on-layout-change) top-down `OrthographicCamera` covering `[-BOX.half, BOX.half]` in XZ
into a `FloatType`/`HalfFloatType` height map `occlHeightTex` (override material writing
`vec4(positionWorld.y, 0, 0, 1)`, cleared to `-1e4`). Sample it inside compute with explicit LOD
`textureLevel(occlHeightTex, occUV, float(0)).r` (WGSL compute shaders forbid implicit derivatives):

```ts
import {
  cos,
  float,
  Fn,
  fract,
  hash,
  If,
  instancedArray,
  instanceIndex,
  mix,
  sin,
  textureLevel,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';

const COUNT = 100_000;
const pos = instancedArray(COUNT, 'vec3');
const vel = instancedArray(COUNT, 'vec3');
const uDt = uniform(0);
const uElapsed = uniform(0);
const uSeed = uniform(0); // increment per simulation step: uSeed.value += 1
const uWind = uniform(new THREE.Vector3(0.6, 0, 0.2));
const BOX = { half: 15, span: 30, top: 12, floor: 0 };

const flutter = (p) =>
  vec3(
    sin(p.y.mul(3.1).add(uElapsed.mul(4.2))).mul(0.3),
    0,
    cos(p.y.mul(2.7).add(uElapsed.mul(3.6))).mul(0.3),
  );

const init = Fn(() => {
  const i = instanceIndex;
  pos
    .element(i)
    .assign(
      vec3(
        hash(i.toFloat()).sub(0.5).mul(BOX.span),
        hash(i.toFloat().add(7)).mul(BOX.top),
        hash(i.toFloat().add(13)).sub(0.5).mul(BOX.span),
      ),
    );
  vel.element(i).assign(vec3(0, -1.0, 0));
})().compute(COUNT);

const update = Fn(() => {
  const i = instanceIndex;
  const p = pos.element(i);
  const v = vel.element(i);
  const terminal = vec3(0, -1.0, 0).add(uWind); // snow ~1 m/s; rain ~-9; embers ~+1.5 (buoyant)
  const tau = float(0.5); // drag relaxation constant (s)
  v.assign(mix(v, terminal.add(flutter(p)), float(1).sub(uDt.div(tau).negate().exp())));
  p.addAssign(v.mul(uDt));

  // Wrap XZ laterally inside [-BOX.half, BOX.half] using fract() (safe for negative wind in WGSL).
  p.x.assign(fract(p.x.add(BOX.half).div(BOX.span)).mul(BOX.span).sub(BOX.half));
  p.z.assign(fract(p.z.add(BOX.half).div(BOX.span)).mul(BOX.span).sub(BOX.half));

  // Sample top-down roof/canopy height (explicit level 0 required in WGSL compute stage).
  const occUV = vec2(p.x.add(BOX.half).div(BOX.span), p.z.add(BOX.half).div(BOX.span));
  const occlY = textureLevel(occlHeightTex, occUV, float(0)).r;

  If(p.y.lessThan(BOX.floor).or(p.y.lessThanEqual(occlY)), () => {
    // Respawn BOTH X and Z with large prime stride so frame k never correlates with frame k-1.
    const seedX = i.toFloat().add(uSeed.mul(100003));
    const seedZ = i.toFloat().add(uSeed.mul(100019)).add(37);
    p.y.assign(BOX.top);
    p.x.assign(hash(seedX).sub(0.5).mul(BOX.span));
    p.z.assign(hash(seedZ).sub(0.5).mul(BOX.span));
  });
})().compute(COUNT);

renderer.compute(init); // sync call once AFTER await renderer.init()
// Per frame: uDt.value = Math.min(dt, 0.1); uSeed.value += 1; renderer.compute(update);
```

Physics reference (drag-dominated terminal speeds):

| Particle    | Terminal v       | Size          | Motion                                        |
| ----------- | ---------------- | ------------- | --------------------------------------------- |
| Rain        | 6–9 m/s down     | 1–3 mm        | Streaks 2–5 cm long (velocity-aligned quads)  |
| Snow        | 0.8–1.5 m/s down | 2–10 mm       | Flutter 0.2–0.5 m lateral, 0.5–1 Hz           |
| Dust motes  | ~0.01–0.05 m/s   | 10–100 µm     | Brownian + room drafts; visible only in light |
| Embers      | 0.5–2 m/s up     | 1–3 mm        | Buoyant, cools red over 1–3 s                 |
| Smoke puffs | 0.3–1 m/s up     | grows 0.1→2 m | Expands, slows, fades with age                |

## 7. Rendering particles

```ts
const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
mat.positionNode = pos.toAttribute(); // per-instance read of storage buffer
mat.scaleNode = float(0.006); // metric diameter in meters
const r = uv().sub(0.5).length();
mat.opacityNode = smoothstep(float(0.2), float(0.5), r).oneMinus().mul(softFade);
const sprites = new THREE.Sprite(mat);
sprites.count = COUNT; // single instanced draw call
sprites.frustumCulled = false;
scene.add(sprites);
```

- Rain: stretch thin quads along velocity (`InstancedMesh`), alpha `0.15–0.3`. Use `AdditiveBlending`
  only for emissives (embers/sparks); smoke, snow, and dust MUST use `NormalBlending`.
- Soft particles (eliminates hard intersection seams against opaque geometry):

```ts
import {
  cameraFar,
  cameraNear,
  clamp,
  perspectiveDepthToViewZ,
  positionView,
  screenUV,
  viewportDepthTexture,
} from 'three/tsl';

const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).x, cameraNear, cameraFar);
const softFade = clamp(positionView.z.sub(sceneZ).div(0.25), float(0), float(1)); // 25 cm feather
```

## 8. Fire and smoke blackbody color temperature

`THREE.Color` parses hex strings as **sRGB** and converts them to linear working space. Use accurate
Planckian blackbody chromaticities:

| Temperature | sRGB hex  | Physical reference              |
| ----------- | --------- | ------------------------------- |
| 1000 K      | `#ff3800` | Glowing coal, dying ember core  |
| 1900 K      | `#ff8300` | Candle edge, cooling ember tips |
| 2500 K      | `#ffa148` | Wood fire body, candle flame    |
| 3200 K      | `#ffbb78` | Flame core, warm tungsten       |
| 5500 K      | `#ffecdf` | Direct sun, intense fuel core   |
| 6500 K      | `#fff9fb` | Overcast daylight, welding arc  |

```ts
const age01 = clamp(age.div(lifetime), float(0), float(1));
const fireCol = mix(
  mix(color('#ffbb78'), color('#ffa148'), smoothstep(float(0), float(0.35), age01)),
  mix(color('#ff8300'), color('#ff3800'), smoothstep(float(0.55), float(0.95), age01)),
  smoothstep(float(0.3), float(0.65), age01),
);
const emissive = fireCol.mul(mix(float(6), float(0.2), age01)); // HDR: core 4–8, dying tips < 1
// Smoke: after ~0.6 of flame life, transition to #3a3530, NormalBlending, alpha 0.1–0.3, grow 4–10x.
```

Pair fire with a flickering practical point light (`1–2 m` range, `±15%` intensity modulation driven
by `uElapsed`) so flames visibly illuminate nearby surfaces.

## 9. Budgets

| Element           | Desktop                                                                               | Mobile                                               |
| ----------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| PMREM generation  | once per mood, ~5–20 ms                                                               | same, lower dome res                                 |
| Mist cards        | ≤ 16 merged, ≤ 3 masses                                                               | ≤ 8                                                  |
| Volumetric clouds | Frame-time budgeted + temporal reprojection in capped HDR RT (`<= 1280 px` long edge) | Half/quarter-res temporal accumulation (`<= 720 px`) |
| Light shafts      | ≤ 4 cones/sheet groups                                                                | ≤ 2                                                  |
| Compute particles | ≤ 1 M simple                                                                          | ≤ 100 k (or CPU 5 k)                                 |
| Particle overdraw | ≤ 8 layers at any pixel                                                               | ≤ 4                                                  |

Clamp sprite screen size or fade particles within `1 m` of the camera — a handful of huge smoke
quads filling the viewport costs more than 100k crisp snowflakes.

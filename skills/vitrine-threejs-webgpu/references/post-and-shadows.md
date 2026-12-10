# Post-Processing, Shadows, and Scene Systems

Purpose: assemble a physically ordered `RenderPipeline` (MRT, bloom, GTAO, SSR, DoF, AA, LUT,
display-space TPDF dither), artifact-free WebGPU shadows (including CSM), offline asset loading,
LODs, GPU-animated instancing, and skeletal animation in Three.js r187.

Contents

1. `RenderPipeline`, `pass()`, `mrt()`, and `renderOutput()` order
2. Display-encoded TPDF ±1 LSB dither (kill 8-bit banding cleanly)
3. Bloom: energy-conserving lens scatter vs thresholded/selective
4. Display nodes catalog (verified `three@0.187.0` imports)
5. Shadows and `CSMShadowNode`
6. Offline asset loading (GLTF, Draco, KTX2, Meshopt)
7. `LOD`, impostors, `InstancedMesh` wind, and `AnimationMixer`
8. Disposal and budgets

All code uses `three/webgpu`, `three/tsl`, and `three/addons/...` (verified against `three@0.187.0`).
Drive every animation uniform from one shared `uElapsed = uniform(0)`, never built-in `time`.

## 1. `RenderPipeline`, `pass()`, `mrt()`, and `renderOutput()` order

Place every linear-light effect **before** `renderOutput()` (tone mapping + sRGB encoding), and
every display-space effect (creative `.cube` LUT, FXAA, final TPDF dither) **after**
`renderOutput()`. Set `renderPipeline.outputColorTransform = false` whenever anything runs after
`renderOutput()`, or Three.js will tone-map and sRGB-encode twice.

```ts
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  float,
  interleavedGradientNoise,
  max,
  metalness,
  mix,
  mrt,
  normalView,
  output,
  pass,
  renderOutput,
  roughness,
  screenCoordinate,
  sign,
  sqrt,
  vec2,
  vec3,
  vec4,
  velocity,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';

// Disable MSAA on the scene pass when using TRAA (hardware MSAA conflicts with temporal resolve).
const scenePass = pass(scene, camera, { samples: 0 });
scenePass.setMRT(
  mrt({
    output,
    normal: normalView,
    velocity,
    metalrough: vec2(metalness, roughness), // pack 2 scalars into one attachment for SSR
  }),
);

const beauty = scenePass.getTextureNode('output');
const depth = scenePass.getTextureNode('depth');
const normal = scenePass.getTextureNode('normal');
const vel = scenePass.getTextureNode('velocity');

// 1. Linear HDR effects (before tone mapping)
// Single-pass AO shortcut (for strict indirect-only PBR AO, run a depth/normal pre-pass and wire
// `scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r)`).
const aoPass = ao(depth, normal, camera);
const lit = vec4(beauty.rgb.mul(aoPass.r), beauty.a);
const aaLinear = traa(lit, depth, vel, camera);

// Threshold-free energy-conserving lens bloom (5 mip weights sum to 3.0 -> strength = 1/3 is unit gain)
const bloomPass = bloom(aaLinear, 1 / 3, 0.45, 0);
const hdr = vec4(mix(aaLinear.rgb, bloomPass.rgb, float(0.03)), aaLinear.a);

// 2. Tone map + sRGB display encoding (happens ONCE)
const display = renderOutput(hdr);

// 3. Display-space TPDF ±1 LSB dither (last operation before 8-bit quantization)
const u = interleavedGradientNoise(screenCoordinate.xy).mul(2).sub(1); // [-1, 1]
const tpdf = sign(u).mul(float(1).sub(sqrt(max(float(1).sub(abs(u)), float(0))))); // triangular [-1, 1]
const dithered = clamp(display.rgb.add(vec3(tpdf.mul(1 / 255))), float(0), float(1));

const renderPipeline = new THREE.RenderPipeline(renderer);
renderPipeline.outputColorTransform = false; // we ran renderOutput() explicitly above
renderPipeline.outputNode = vec4(dithered, display.a);

// In the frame loop, call renderPipeline.render() instead of renderer.render(scene, camera).
```

## 2. Display-encoded TPDF ±1 LSB dither

Why dither **after** `renderOutput()`, never inside a linear `scene.backgroundNode`:

- Near dark studio values like `#0b0f16` (linear `~0.003`), the sRGB transfer curve has a slope of
  `~10×`. Adding `±0.7/255` in linear space gets stretched by tone mapping + sRGB into `±7` output
  LSB of coarse visible grain.
- Applying **TPDF (Triangular Probability Density Function) ±1 LSB** in display-encoded sRGB right
  before 8-bit framebuffer quantization eliminates Mach banding across dark gradients, fog, and
  skies without raising noise floor or shifting mean luminance.
- The single-sample remap `sign(u) · (1 − sqrt(1 − |u|))` preserves interleaved gradient noise's
  high-frequency blue-noise-like spatial spectrum while producing an exact triangular distribution
  on `[-1, +1]`.

## 3. Bloom: energy-conserving vs thresholded

- **Default (physical lens scatter)**: every real lens scatters a tiny fraction of _all_ incoming
  light, not just pixels above `1.0`. Because `BloomNode` sums 5 Gaussian mip levels with total
  weight `3.0`, `bloom(input, 1 / 3, 0.45, 0)` returns a unit-gain blurred image; blending
  `mix(input.rgb, bloomPass.rgb, 0.01..0.04)` conserves energy and gives natural halation around
  bright speculars and practical lamps without artificial threshold cutoffs.
- **Optional post-exposure soft-knee threshold** (stylized glow or intense practicals): apply
  exposure before extraction and widen the knee so highlights roll smoothly into bloom:

```ts
const exposed = aaLinear.rgb.mul(uExposure);
const bloomPass = bloom(vec4(exposed, aaLinear.a), 0.25, 0.4, 1.0);
bloomPass.smoothWidth.value = 0.25; // soft knee (default 0.01 is razor-hard)
```

- **Selective emissive bloom**: include `emissive` in `mrt({ output, emissive })`, feed
  `scenePass.getTextureNode('emissive')` into `bloom(...)`, and add to `beauty.rgb`.

## 4. Display nodes catalog (`three@0.187.0`)

| Effect         | Import path (`three/addons/tsl/display/...`) | Signature & key notes                                                                      | Stage             |
| -------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------- |
| Bloom          | `BloomNode.js` → `bloom`                     | `bloom(node, strength, radius, threshold)`; `smoothWidth` uniform; `setResolutionScale()`  | Linear HDR        |
| GTAO           | `GTAONode.js` → `ao`                         | `ao(depthNode, normalNode, camera)`; tune `radius`, `distanceExponent`, `scale`            | Linear HDR        |
| SSR            | `SSRNode.js` → `ssr`                         | `ssr(color, depth, normal, { metalnessNode, roughnessNode, camera, stochastic })`          | Linear HDR        |
| Depth of Field | `DepthOfFieldNode.js` → `dof`                | `dof(color, scenePass.getViewZNode(), focusDist, focalLen, bokehScale)`                    | Linear HDR        |
| Motion Blur    | `MotionBlur.js` → `motionBlur`               | `motionBlur(color, velocityNode, int(16))`; needs `velocity` MRT                           | Linear HDR        |
| TRAA           | `TRAANode.js` → `traa`                       | `traa(color, depth, velocity, camera)`; disable MSAA (`samples: 0`), needs `velocity` MRT  | Linear HDR        |
| SMAA           | `SMAANode.js` → `smaa`                       | `smaa(colorNode)`; crisp edges without temporal ghosting; disable MSAA on pass             | Linear (pre-sRGB) |
| FXAA           | `FXAANode.js` → `fxaa`                       | `fxaa(displayNode)`; cheap fallback AA — requires sRGB input after `renderOutput()`        | Display sRGB      |
| 3D LUT         | `Lut3DNode.js` → `lut3D`                     | `lut3D(displayNode, texture3D(lutTex), size, intensity)`; load `.cube` via `LUTCubeLoader` | Display sRGB      |

```ts
// Example: SSR + DoF + 3D LUT + FXAA
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { lut3D } from 'three/addons/tsl/display/Lut3DNode.js';
import { LUTCubeLoader } from 'three/addons/loaders/LUTCubeLoader.js';
import { blendColor, float, texture3D } from 'three/tsl';

const mr = scenePass.getTextureNode('metalrough');
const ssrPass = ssr(beauty, depth, normal, {
  metalnessNode: mr.r,
  roughnessNode: mr.g,
  camera,
  stochastic: false, // set true only with a temporal/spatial denoiser downstream
});
const withSsr = blendColor(beauty, ssrPass); // composite reflection alpha over beauty
const dofPass = dof(withSsr, scenePass.getViewZNode(), float(6.0), float(0.05), float(2.5));
const lutResult = await new LUTCubeLoader().loadAsync('/luts/film.cube'); // dispose lutResult.texture3D
const graded = lut3D(
  renderOutput(dofPass),
  texture3D(lutResult.texture3D),
  lutResult.size,
  float(0.8),
);
const finalNode = fxaa(graded); // then apply TPDF ±1 LSB dither last
```

## 5. Shadows and `CSMShadowNode`

Enable shadows on the renderer: `renderer.shadowMap.enabled = true;`.

| Map type               | Behavior in `WebGPURenderer` (r187)                                    | Use when                                        |
| ---------------------- | ---------------------------------------------------------------------- | ----------------------------------------------- |
| `THREE.PCFShadowMap`   | Hardware percentage-closer filtering; soften via `shadow.radius` (1–4) | Default for most scenes                         |
| `THREE.VSMShadowMap`   | Two-pass separable blur (`shadow.radius`, `blurSamples`); very soft    | Soft studio/overcast shadows; watch light bleed |
| `THREE.BasicShadowMap` | Hard single tap, fastest                                               | Stylized pixel shadows / debug                  |

`PCFSoftShadowMap` was removed from the WebGPU `ShadowNode` filter library — always use
`PCFShadowMap` + `light.shadow.radius` instead.

### Shadow pass discipline (never use `PointLight` shadows by default)

- **Avoid `PointLight.castShadow = true`**: every shadow-casting `PointLight` renders a **6-face
  cube shadow map** — adding **6 full-scene rasterization passes per frame**, which regularly
  halves frame rate even on high-end desktop GPUs. Cast shadows from one tight `DirectionalLight`
  (or `CSMShadowNode`) and keep local practical lights (lamps, fires, neon spills) non-shadowing,
  or substitute a single tightly scoped `SpotLight` (1 pass) when directional interior shadows are
  essential.
- Disable `castShadow` on alpha-tested foliage cards, distant background silhouettes, and tiny
  scatter debris that contribute no readable shadow mass.

### Tight frustum & bias discipline

Every wasted meter of orthographic shadow frustum wastes texels and forces larger bias (which causes
floating "Peter-Panning" contact shadows):

```ts
const sun = new THREE.DirectionalLight('#fff2dc', 3.2);
sun.position.set(14, 22, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); // 1024 for small props, 2048 hero, rarely 4096
const d = 10; // fit tightly around the hero shadow casters in meters
sun.shadow.camera.left = -d;
sun.shadow.camera.right = d;
sun.shadow.camera.top = d;
sun.shadow.camera.bottom = -d;
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 60;
sun.shadow.normalBias = 0.02; // meters: primary acne fix without detaching ground contact
sun.shadow.bias = -0.0002; // tiny negative bias only if grazing acne remains
sun.shadow.radius = 2.0;
```

### Cascaded Shadow Maps (`CSMShadowNode`) for large outdoor worlds

When camera range exceeds ~30 m, a single directional frustum cannot stay sharp up close and still
cover the horizon. Attach `CSMShadowNode` directly to `sun.shadow.shadowNode`:

```ts
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

const csm = new CSMShadowNode(sun, {
  cascades: 3, // 3 for most exteriors, 4 for 200+ m views
  maxFar: 120,
  mode: 'practical', // blends logarithmic (near detail) and uniform splits
});
csm.fade = true; // smooth transition between cascade boundaries
sun.shadow.shadowNode = csm;
// Call csm.updateFrustums() whenever camera fov, aspect, near, or far changes.
```

## 6. Offline asset loading, cold-start pipeline & zero-freeze startup

Host all decoders locally under `<project>/public/` (e.g. `/draco/`, `/basis/`) so scenes load
offline and never fail on CDN blocks. **Critical order**: `ktx2Loader.detectSupport(renderer)`
calls `renderer.hasFeature(...)` synchronously on `WebGPURenderer` and MUST run **after**
`await renderer.init()`.

```ts
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Reuse one singleton DRACOLoader worker pool across route/scene switches so WASM decoders
// never tear down and cold-boot on every navigation (dispose only on full app teardown).
let sharedDraco: DRACOLoader | null = null;
function getSharedDraco(): DRACOLoader {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader().setDecoderPath('/draco/');
    sharedDraco.setWorkerLimit(Math.min(4, navigator.hardwareConcurrency || 2));
  }
  return sharedDraco;
}

export function createAssetLoader(renderer: THREE.WebGPURenderer) {
  const draco = getSharedDraco();
  const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer); // post-init()
  const gltf = new GLTFLoader()
    .setDRACOLoader(draco)
    .setKTX2Loader(ktx2)
    .setMeshoptDecoder(MeshoptDecoder);

  return {
    gltf,
    dispose() {
      // Keep sharedDraco warm across route changes; dispose per-renderer KTX2 transcoder.
      ktx2.dispose();
    },
  };
}
```

### Cold-start & asset delivery architecture (eliminate post-load stalls)

1. **Overlap network I/O with GPU setup**: kick off GLB + texture fetches _before_ synchronous
   `PMREMGenerator` / sky baking so downloads complete while the GPU builds the environment map.
2. **Decode WebP/PNG off the main thread (`createImageBitmap` gotchas)**: fetch texture blobs and
   decode with `createImageBitmap(blob, { imageOrientation: flipY ? 'flipY' : 'from-image',
   premultiplyAlpha: 'none', colorSpaceConversion: 'none' })` into `const tex = new THREE.Texture(bitmap)`.
   Because WebGL2 ignores `texture.flipY` on `ImageBitmap` while WebGPU applies it, **always** bake
   orientation via `imageOrientation` and set `tex.flipY = false` on the bitmap path (apply
   `tex.flipY = flipY` only on the `TextureLoader` fallback). Set `tex.colorSpace` (`SRGBColorSpace`
   for albedo/emissive, `NoColorSpace` for normal/ARM), **set `tex.needsUpdate = true`** (without
   it `version === 0` skips GPU upload), and register `bitmap.close()` in your disposable bag
   (`texture.dispose()` does not release `ImageBitmap` backing memory).
3. **Cap synchronous main-thread JS startup noise textures at `≤ 256²`**: generating `1024²` JS
   noise maps synchronously on the main thread evaluates 16× more pixels and freezes startup for
   seconds; pre-bake larger detail maps offline as WebP/KTX2 or generate them asynchronously/on GPU.
4. **Sequential async WGSL precompilation per render target**: yield a frame between heavy
   assembly stages so the loader UI stays responsive, then run `await renderer.compileAsync(scene,
   camera)` mapped truthfully across the final 20–30% of the progress bar. **Never** run
   `Promise.all([renderer.compileAsync(...), ...])` concurrently on one `WebGPURenderer` instance
   (`compileAsync` mutates single-slot internal precompilation state and already parallelizes
   up to 16 pipeline compiles internally). For offscreen/portal scenes, compile sequentially with
   the destination `RenderTarget` bound (`renderer.setRenderTarget(rt); try { await
   renderer.compileAsync(destScene, destCam); } finally { renderer.setRenderTarget(null); }`) so
   pipelines match the target's HDR format and sample count.
5. **Direct edge-CDN delivery & intent prefetching**: serve large immutable binaries (`.glb`,
   `.webp`, `.ktx2`, `.wasm`) directly from an edge CDN with `Cache-Control: public, max-age=31536000,
   immutable`, `Access-Control-Allow-Origin: *`, and `Cross-Origin-Resource-Policy: cross-origin`
   (plus `<link rel="preconnect" href="https://cdn.example.com" crossorigin>` so CORS fetches reuse
   the preconnected socket) to avoid reverse-proxy double-hop cache misses. In multi-scene
   galleries, prefetch the target route chunk, WASM decoder, and primary `.glb` at low priority
   after ~120–150 ms card hover/focus while keeping the gallery entry bundle free of Three.js code.
6. **Post-load hygiene**: keep total scene assets appropriate to scene scale (see `vitrine-blender`
   tiered budgets). Walk `gltf.scene` to verify `castShadow`/`receiveShadow`, confirm
   albedo/emissive textures have `SRGBColorSpace` and data maps have `NoColorSpace`, and register
   every geometry, material, texture, and `ImageBitmap.close()` with your disposable bag.

## 7. `LOD`, impostors, `InstancedMesh` wind, and `AnimationMixer`

### `LOD` & billboard impostors

```ts
const lod = new THREE.LOD();
lod.addLevel(heroMesh, 0); // 0–18 m: full detail
lod.addLevel(midMesh, 18); // 18–50 m: ~35% triangles
lod.addLevel(impostorCard, 50); // 50+ m: alpha-tested billboard / octahedral impostor
scene.add(lod);
```

Keep silhouette continuity across switch distances (set thresholds where the mesh spans ~120 px and
~35 px vertically).

### `InstancedMesh` per-instance wind & variation in TSL

Never recompute thousands of instance matrices on the CPU every frame. Write static base transforms
once, attach an `InstancedBufferAttribute` for per-instance parameters (phase, stiffness, tint), and
displace vertices on the GPU using `uElapsed`:

```ts
import {
  float,
  hash,
  instancedBufferAttribute,
  instanceIndex,
  positionLocal,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl';

const phases = new Float32Array(count).map((_, i) => (i * 1.61803) % 6.28318);
const phaseAttr = new THREE.InstancedBufferAttribute(phases, 1);
foliageGeo.setAttribute('aPhase', phaseAttr);

const phase = instancedBufferAttribute(phaseAttr); // or hash(instanceIndex.toFloat()).mul(6.283)
const heightMask = smoothstep(float(0.05), float(0.85), positionLocal.y); // roots stay pinned
const gust = sin(uElapsed.mul(1.8).add(phase)).mul(0.06).mul(heightMask);
foliageMat.positionNode = positionLocal.add(vec3(gust, float(0), gust.mul(0.45)));
```

### `AnimationMixer` & skinning

```ts
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Always use SkeletonUtils.clone() for rigged/skinned GLTFs; Object3D.clone() breaks bone bindings.
const actor = SkeletonUtils.clone(gltf.scene);
const mixer = new THREE.AnimationMixer(actor);
const action = mixer.clipAction(gltf.animations[0]);
action.play();

// Frame loop (with clamped dt <= 0.1 and deterministic stage stepping):
mixer.update(dt);

// Teardown:
mixer.stopAllAction();
mixer.uncacheRoot(actor);
```

## 8. Disposal and budgets

Dispose every pass and node you created before `renderer.dispose()`:
`renderPipeline.dispose()`, `scenePass.dispose()`, `bloomPass.dispose()`, `aoPass.dispose()`,
`ssrPass.dispose()`, `dofPass.dispose()`, `traaPass.dispose()`, `lutResult.texture3D.dispose()`,
`ktx2.dispose()`, `csm.dispose()` (owned via light disposal), and `bitmap.close()` for any
off-thread `ImageBitmap` textures. Call `draco.dispose()` **only** for per-scene `DRACOLoader`
instances — never dispose an app-wide singleton `sharedDraco` on route teardown (it revokes its
worker blob URL without clearing `decoderPending`, breaking subsequent loads).

| Feature               | Desktop budget                               | Mobile / fallback guidance             |
| --------------------- | -------------------------------------------- | -------------------------------------- |
| MRT attachments       | ≤ 3 (`output`, `normal`, `vel`)              | Drop `ssr` & `velocity`; use SMAA/FXAA |
| `BloomNode`           | 1–4% mix, `setResolutionScale(0.5)`          | `setResolutionScale(0.25)`             |
| `GTAONode`            | half-res (`aoPass.resolutionScale = 0.5`)    | Disable or rely on baked AO            |
| `SSRNode`             | `stochastic: false`, `resolutionScale = 0.5` | Replace with PMREM + planar reflector  |
| Shadow maps           | 1 × 2048² or 3 × 1024² CSM                   | 1 × 1024² `PCFShadowMap`               |
| `InstancedMesh` draws | 1 draw per species/material                  | Cap total visible instances by frustum |

### Performance triage ladder (cut invisible waste first)

When a scene misses its frame budget (`16.7 ms` @ 60 fps), optimize strictly top-down so craft never
quietly regresses:

| Priority                                             | Action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Visual impact   |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| **Tier 1 (cut first)**                               | Remove `PointLight.castShadow = true` (6 cube passes/frame); replace `computeAsync()` in frame loops with sync `compute()` after `init()`; deduplicate WGSL pipelines (use `uniform()`/`InstancedMesh` instead of literal seeds in loops); bound DPR via pixel budget (`~3.8M px`) and cap offscreen HDR RT long edge (`≤ 1280 px`); replace multi-octave 3D `mx_fractal_noise_float` in finite-difference surface/water normals with irrational-ratio analytic waves and skip zero-weight branches (`foamIntensity === 0`); throttle per-frame `Raycaster` and Web Audio `AudioParam` ramps (`setTargetAtTime`/`linearRampToValueAtTime`, `≤ 20 Hz`, dirty-checked); replace large-radius CSS `backdrop-filter: blur(...)` on always-on HUD overlays with `≤ 4–8 px` blur or none; cull discarded compute particles; disable `castShadow` on distant/alpha foliage; batch repeats via instancing; drop far/secondary textures to `512 px`; replace 3D Worley caustics with 2D `3×3` Voronoi | Zero            |
| **Tier 2 (bounded)**                                 | Trim secondary-light shadow resolution (`1024²`); scale planar `reflector` to `0.48–0.50` on choppy water or rough wet pavement (keep `≥ 0.60` for mirror-calm hero water/architectural glass); reduce volumetric raymarch steps with blue-noise jitter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Minimal         |
| **Tier 3 (forbidden silent downgrades in Flagship)** | Never downgrade real screen-space refractive water to alpha-blended film, drop mirror-calm hero `reflector` `< 0.60`, replace Voronoi caustics with soft sine blobs, strip multi-scale water micro-chop to 2–3 flat low-freq sines, or flatten hero bevels/silhouettes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Breaks Flagship |

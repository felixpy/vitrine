# Post-Processing, Shadows, Asset Loading & Perf Triage

Verified against `three@0.187.0` (`three/webgpu`, `three/tsl`, `three/addons/...`). Drive animations
from shared `uElapsed = uniform(0)`, never built-in `time`.

## 1. `RenderPipeline`, `pass()`, `mrt()` & Post-OETF TPDF Dither

Run every linear HDR effect **before** `renderOutput()`, and every display-space effect (3D LUT,
FXAA, TPDF dither) **after** `renderOutput()`. Set `renderPipeline.outputColorTransform = false`
whenever anything runs after `renderOutput()`, or Three.js tone-maps and sRGB-encodes twice.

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

const scenePass = pass(scene, camera, { samples: 0 }); // disable MSAA when using TRAA/SMAA
scenePass.setMRT(
  mrt({ output, normal: normalView, velocity, metalrough: vec2(metalness, roughness) }),
);
const beauty = scenePass.getTextureNode('output');
const depth = scenePass.getTextureNode('depth');
const normal = scenePass.getTextureNode('normal');
const vel = scenePass.getTextureNode('velocity');

// 1. Linear HDR: AO -> TRAA -> threshold-free energy-conserving lens bloom (5 mip weights sum to 3.0)
const aoPass = ao(depth, normal, camera);
const aaLinear = traa(vec4(beauty.rgb.mul(aoPass.r), beauty.a), depth, vel, camera);
const bloomPass = bloom(aaLinear, 1 / 3, 0.45, 0);
const hdr = vec4(mix(aaLinear.rgb, bloomPass.rgb, float(0.03)), aaLinear.a);

// 2. Tone map + sRGB OETF (ONCE) -> 3. Display-space TPDF ±1 LSB dither
const display = renderOutput(hdr);
const u = interleavedGradientNoise(screenCoordinate.xy).mul(2).sub(1);
const tpdf = sign(u).mul(float(1).sub(sqrt(max(float(1).sub(abs(u)), float(0)))));
const dithered = clamp(display.rgb.add(vec3(tpdf.mul(1 / 255))), float(0), float(1));

const renderPipeline = new THREE.RenderPipeline(renderer);
renderPipeline.outputColorTransform = false;
renderPipeline.outputNode = vec4(dithered, display.a);
```

- **Why post-OETF TPDF dither:** near `#0b0f16` (linear `~0.003`), the sRGB slope is `~10×`; linear
  dither in `scene.backgroundNode` inflates into coarse grain. Single-sample triangular remap
  `sign(u)·(1 − sqrt(1 − |u|))` preserves IGN blue-noise spectrum while killing 8-bit Mach banding.
- **Bloom modes:** default threshold-free lens scatter (`strength = 1/3`, `mix 0.01..0.04`). For
  post-exposure thresholded glow, scale by `uExposure`, set `threshold = 1.0`, and widen
  `bloomPass.smoothWidth.value = 0.25` (default `0.01` is hard). For selective emissive bloom, add
  `emissive` to `mrt()` and bloom `scenePass.getTextureNode('emissive')`.
- **Indirect-only AO:** for strict indirect-only PBR AO, run a depth/normal pre-pass and wire
  `scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r)`.

## 2. Display Nodes Catalog (`three@0.187.0`)

| Effect         | Import (`three/addons/tsl/display/...`) | Signature & key notes                                                                                                                  | Stage             |
| -------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Bloom          | `BloomNode.js` → `bloom`                | `bloom(node, strength, radius, threshold)`; `smoothWidth`; `setResolutionScale()`                                                      | Linear HDR        |
| GTAO           | `GTAONode.js` → `ao`                    | `ao(depthNode, normalNode, camera)`; `radius`, `distanceExponent`, `scale`                                                             | Linear HDR        |
| SSR            | `SSRNode.js` → `ssr`                    | `ssr(color, depth, normal, { metalnessNode, roughnessNode, camera, stochastic: false })`; composite with `blendColor(beauty, ssrPass)` | Linear HDR        |
| Depth of Field | `DepthOfFieldNode.js` → `dof`           | `dof(color, scenePass.getViewZNode(), focusDist, focalLen, bokehScale)`                                                                | Linear HDR        |
| Motion Blur    | `MotionBlur.js` → `motionBlur`          | `motionBlur(color, velocityNode, int(16))`; requires `velocity` MRT                                                                    | Linear HDR        |
| TRAA           | `TRAANode.js` → `traa`                  | `traa(color, depth, velocity, camera)`; `samples: 0`, requires `velocity` MRT                                                          | Linear HDR        |
| SMAA           | `SMAANode.js` → `smaa`                  | `smaa(colorNode)`; crisp edges, zero temporal ghosting; `samples: 0`                                                                   | Linear (pre-sRGB) |
| FXAA           | `FXAANode.js` → `fxaa`                  | `fxaa(displayNode)`; cheap fallback — requires sRGB after `renderOutput()`                                                             | Display sRGB      |
| 3D LUT         | `Lut3DNode.js` → `lut3D`                | `lut3D(displayNode, texture3D(lut.texture3D), lut.size, intensity)` (`LUTCubeLoader`)                                                  | Display sRGB      |

## 3. Shadows & `CSMShadowNode`

Enable `renderer.shadowMap.enabled = true`. `PCFSoftShadowMap` was removed from WebGPU `ShadowNode`—use
`THREE.PCFShadowMap` + `light.shadow.radius` (`1–4`); `VSMShadowMap` gives very soft shadows (watch
light bleed); `BasicShadowMap` is hard/fastest.

- **Never use `PointLight.castShadow = true`:** renders 6 cube shadow passes/frame. Cast shadows from
  one tight `DirectionalLight` (or `CSMShadowNode`, or 1 tightly scoped `SpotLight`). Disable
  `castShadow` on alpha-tested foliage cards, distant silhouettes, and tiny debris.
- **Tight frustum & bias:** fit orthographic bounds `[-d, d]` tightly around hero casters (`near`/`far`
  tight, `mapSize 2048²` hero / `1024²` prop), `shadow.normalBias = 0.02` (primary acne fix without
  peter-panning), `shadow.bias = -0.0002`, `shadow.radius = 2.0`.
- **Large outdoor worlds (`> 30 m`):** attach `CSMShadowNode` (`three/addons/csm/CSMShadowNode.js`):
  `const csm = new CSMShadowNode(sun, { cascades: 3, maxFar: 120, mode: 'practical' }); csm.fade = true; sun.shadow.shadowNode = csm;`
  and call `csm.updateFrustums()` whenever camera `fov`, `aspect`, `near`, or `far` changes.

## 4. Offline Asset Loading & Cold-Start Pipeline (`three@0.187.0`)

**Draco in `three@0.187.0` (Vite-bundled, zero manual `public/draco/`):** `DRACOLoader` exports
`DRACO_GLTF_CONFIG` (`three/addons/loaders/DRACOLoader.js`) referencing Three.js's built-in Vite-hashed
glTF WASM + wrapper assets (`~192 kB` WASM, JS fallback when `typeof WebAssembly !== 'object'`).
Do **not** copy duplicate decoder files into `public/draco/` or call `setDecoderPath('/draco/')` when
bundling with Vite/Three r187+. Host Basis transcoders locally (`/basis/`) if using KTX2, and call
`ktx2.detectSupport(renderer)` strictly **after** `await renderer.init()`.

```ts
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader, DRACO_GLTF_CONFIG } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

let sharedDraco: DRACOLoader | null = null;
function getSharedDraco(): DRACOLoader {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    if (typeof WebAssembly === 'object') sharedDraco.setDecoderConfig(DRACO_GLTF_CONFIG);
    sharedDraco.setWorkerLimit(
      Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2))),
    );
  }
  return sharedDraco; // app singleton: call preload() on hover; never dispose on route teardown
}

export function createAssetLoader(renderer: THREE.WebGPURenderer) {
  const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer); // post-init()
  const gltf = new GLTFLoader()
    .setDRACOLoader(getSharedDraco())
    .setKTX2Loader(ktx2)
    .setMeshoptDecoder(MeshoptDecoder);
  return { gltf, dispose: () => ktx2.dispose() };
}
```

### Zero-freeze cold-start checklist

1. **Overlap I/O with GPU setup:** start GLB/texture fetches before synchronous `PMREMGenerator` bakes.
2. **Off-thread `createImageBitmap` gotchas:** decode with `{ imageOrientation: flipY ? 'flipY' : 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }`,
   set `tex.flipY = false` on the bitmap path (WebGL2 ignores `texture.flipY` on `ImageBitmap` while
   WebGPU applies it; apply `tex.flipY = flipY` only on `TextureLoader` fallback), set `tex.colorSpace`,
   set **`tex.needsUpdate = true`**, and register `bitmap.close()` in your disposable bag
   (`texture.dispose()` does not release `ImageBitmap` memory).
3. **Sync JS startup noise `<= 256²`:** larger maps belong offline as WebP/KTX2 or on GPU.
4. **Sequential `compileAsync` per target:** yield between heavy stages, then run `await renderer.compileAsync(scene, camera)`.
   **Never** `Promise.all([renderer.compileAsync(...), ...])` on one renderer (single-slot state;
   already parallelizes up to 16 pipelines internally). For offscreen/portal scenes, bind the target first:
   `renderer.setRenderTarget(rt); try { await renderer.compileAsync(destScene, destCam); } finally { renderer.setRenderTarget(null); }`.
5. **Edge caching & hover prefetch:** serve content-hashed Vite build assets (`/assets/<name>-<hash>.<ext>`)
   as `public, max-age=31536000, immutable`, and unhashed public scene assets (`/assets/<slug>/...`,
   `/previews/...`) with `public, max-age=300, stale-while-revalidate=86400` plus CORS (`ACAO: *`,
   `CORP: cross-origin`). Prefetch on card hover after `120–150 ms` without pulling Three.js into the
   gallery entry chunk.

## 5. `LOD`, GPU `InstancedMesh` Wind & `AnimationMixer`

- **`LOD`:** `lod.addLevel(hero, 0)` (`0–18 m`), `mid` (`~35%` tris, `~120 px` span), `impostorCard`
  (`~35 px` span).
- **GPU-animated instancing:** write base matrices once, attach `InstancedBufferAttribute` (or use
  `hash(instanceIndex.toFloat())`), and displace in `positionNode` via `uElapsed` masked by
  `smoothstep(0.05, 0.85, positionLocal.y)` so roots stay pinned.
- **Skinned GLTFs:** always clone with `SkeletonUtils.clone(gltf.scene)` (never `Object3D.clone()`),
  advance `mixer.update(dt)` with clamped stepped `dt`, and tear down with `stopAllAction()` +
  `uncacheClip()` + `uncacheRoot()` + `skeleton.dispose()`.

## 6. Disposal, Pass Budgets & Perf Triage Ladder

Dispose `renderPipeline`, `scenePass`, effect nodes, `lut.texture3D`, `ktx2`, `csm` (via light), and
every `bitmap.close()` before `renderer.dispose()`. Call `draco.dispose()` **only** on per-scene
`DRACOLoader` instances—disposing a singleton `sharedDraco` revokes its worker blob URL without
clearing `decoderPending`, breaking subsequent loads.

| Feature            | Desktop budget                                         | Mobile / fallback guidance                |
| ------------------ | ------------------------------------------------------ | ----------------------------------------- |
| MRT / Bloom / GTAO | `<= 3` MRTs; Bloom `0.5` scale; GTAO `0.5`             | Drop SSR/velocity; Bloom `0.25`; baked AO |
| SSR / Shadows      | `stochastic: false`, `0.5`; 1×`2048²` or 3×`1024²` CSM | PMREM + planar reflector; 1×`1024²` PCF   |

### Performance triage ladder (optimize strictly top-down)

- **Tier 1 (zero visual cost — cut first):** kill `PointLight.castShadow`; replace frame-loop
  `computeAsync()` with sync `compute()`; eliminate literal-seed WGSL shader duplicates; bound DPR
  (`~3.8 M px`) & offscreen HDR RT long edge (`<= 1280 px`); replace 3D fractal noise finite-diff
  water normals with analytic irrational waves & skip `foamIntensity === 0` branches; throttle
  `Raycaster` & Web Audio ramps (`<= 20 Hz`, dirty-checked); drop heavy always-on HUD CSS
  `backdrop-filter: blur()` (`<= 4–8 px` or none); disable `castShadow` on alpha/far foliage; batch
  repeats via instancing; use 2D `3×3` Voronoi caustics instead of 3D Worley.
- **Tier 2 (minimal impact):** trim secondary shadow maps (`1024²`); scale choppy/rough `reflector`
  to `0.48–0.50` (keep `>= 0.60` on mirror-calm hero water/glass); reduce volumetric steps with
  blue-noise temporal jitter.
- **Tier 3 (forbidden silent downgrades):** never swap screen-space refractive water for alpha film,
  drop mirror-calm hero `reflector < 0.60`, replace Voronoi caustics with sine blobs, strip water
  micro-chop to 2–3 flat sines, or flatten hero silhouettes/bevels.

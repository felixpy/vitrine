---
name: vitrine-threejs-webgpu
description: 'Builds, calibrates, and debugs real-time Three.js scenes on WebGPURenderer with TSL node materials and physically grounded LookDev — renderer bootstrap, color/AgX/TPDF pipeline, calibrated PBR materials and lighting ratios, NodeMaterial graphs, post-processing, shadows, asset loading, GPU disposal, performance budgets, API-drift guardrails, procedural bump, optical water, volumetric atmosphere/clouds, compute particles, NPR/toon outlines, audio-FFT, cosmic precision, ArchViz, Rapier physics, and character retargeting/IK. Use when: writing or fixing three/webgpu or three/tsl code, shaders, materials, lighting/lookdev calibration, post-processing, physics, skeletal animation, or render passes. Not for: creative direction, Blender authoring, ambient/diegetic soundscape synthesis, or post-build QA/video capture.'
---

# Three.js WebGPU + TSL & LookDev

Write standalone code against `three/webgpu` (classes) and `three/tsl` (node functions), and
calibrate scale, color, light, and material live against rendered pixels. Measure on the GPU, not in
your head: every pass ships with a cost and a disposal obligation.

## 1. Renderer bootstrap & deterministic clock

```ts
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

// Resolution-independent pixel-budget DPR: crisp native 2x on standard/windowed viewports,
// bounded fillrate across HiDPI 2x/3x, ultrawide, and high-res displays (floored at min(nativeDpr, 1)
// to preserve 1:1 CSS crispness on 1x displays; lower floor to 0.75 if strict sub-1x scaling is needed).
export function computePixelBudgetDpr(
  cssW: number,
  cssH: number,
  maxDpr = 2,
  pixelBudget = 3_800_000, // ~QHD+ desktop budget (~1.5M on mobile); manual override can still unlock full maxDpr
) {
  const nativeDpr =
    typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  const area = Math.max(1, cssW || 1) * Math.max(1, cssH || 1);
  const budgetDpr = Math.sqrt(pixelBudget / area);
  const floorDpr = Math.min(nativeDpr, 1);
  return Math.max(floorDpr, Math.min(nativeDpr, maxDpr, budgetDpr));
}

export async function createRenderer(
  host: HTMLElement,
  opts: {
    forceWebGL?: boolean;
    trackTimestamp?: boolean;
    maxDpr?: number;
    pixelBudget?: number;
  } = {},
) {
  const maxDpr = opts.maxDpr ?? 2;
  const pixelBudget = opts.pixelBudget ?? 3_800_000;
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
    forceWebGL: opts.forceWebGL ?? false, // optional switch when WebGL2 fallback is explicitly required
    trackTimestamp: opts.trackTimestamp ?? false, // enable GPU timestamp queries in profiling/QA
  });
  const dpr = computePixelBudgetDpr(host.clientWidth, host.clientHeight, maxDpr, pixelBudget);
  renderer.setDrawingBufferSize(host.clientWidth, host.clientHeight, dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping; // or ACESFilmicToneMapping / NeutralToneMapping
  renderer.toneMappingExposure = 1.0;
  await renderer.init(); // REQUIRED before render(), compute(), hasFeature(), initTexture(), KTX2.detectSupport()
  const isWebGPU = Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend);
  renderer.onDeviceLost = (info) => {
    console.error(`[gpu] ${info.api} device lost: ${info.message}`);
    // Tear down, then rebuild renderer + all GPU resources; never keep rendering a lost device.
  };
  host.appendChild(renderer.domElement);
  return { renderer, isWebGPU };
}
```

- `navigator.gpu` missing → WebGPURenderer silently falls back to WebGL2. Detect the _actual_ backend
  after `init()` via `backend.isWebGPUBackend`; never trust `'gpu' in navigator` alone (adapter
  request can still fail). Gate compute shaders/storage buffers behind `isWebGPU` with a fallback.
  Only run a separate `forceWebGL: true` verification pass when WebGL2 fallback is explicitly in scope.
- `init()` is async: guard unmount with a `cancelled` flag, chain teardown with
  `initPromise.finally(teardown)`, and call `renderer.dispose()` only if `init()` resolved.
- `renderAsync()`, `hasFeatureAsync()`, `initTextureAsync()` are deprecated since r181: `await init()`
  once, then call **sync** `render()`, `compute()`, `hasFeature()`, `initTexture()`. Avoid
  `computeAsync()` inside frame loops: pre-init calls queue overlapping bursts, `await`ing it yields
  a microtask before `render()`, and post-init it merely wraps sync `compute()` in an extra Promise.

### Frame loop & shared clock (hard rule)

```ts
export const uElapsed = uniform(0); // ONE shared clock for every animated shader in the scene
const timer = new THREE.Timer();
let elapsed = 0;

renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1); // clamp: tab-switch spikes must not explode sims
  elapsed += dt;
  uElapsed.value = elapsed;
  update(dt, elapsed);
  renderer.render(scene, camera); // or renderPipeline.render()
});
```

**Hard rule: never use built-in `time` in shipped or capturable shaders.** Built-in `time` follows
the renderer's wall clock, ignoring pause, time-scale, reset, and manual frame stepping. Drive every
animation from `uElapsed`.

Resize with a `ResizeObserver` on the host (not `window.resize`): update `camera.aspect`,
`updateProjectionMatrix()`, recompute `dpr = computePixelBudgetDpr(w, h, maxDpr, pixelBudget)`,
call atomic `renderer.setDrawingBufferSize(w, h, dpr)` (avoids the double resize of
`setPixelRatio` + `setSize`), then resize every offscreen `RenderTarget` at its capped scale. Pause
updates when `document.visibilityState !== 'visible'`.

## 2. Color pipeline & calibrated LookDev

Single source of truth for linear HDR color and live look-development:

| Setting / principle                  | Default & physical calibration                                                                                                                                                                                    | Why                                                                                                                             |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Metric scale**                     | `1 unit = 1 m` across geometry, physics, fog, light falloff, audio                                                                                                                                                | Prevents toy scale, slow-mo gravity, and broken DoF/falloff                                                                     |
| **Texture color spaces**             | Albedo/emissive `SRGBColorSpace`; normal/ARM/data `NoColorSpace`                                                                                                                                                  | sRGB color decodes to linear; scalar/vector data stays linear                                                                   |
| **Linear HDR → single output**       | Offscreen RTs `HalfFloatType` linear; single `renderOutput()` (`AgXToneMapping` default, `outputColorSpace = SRGBColorSpace`, `toneMappingExposure` tuned in EV)                                                  | Never tone-map or OETF-encode twice; `renderPipeline.outputColorTransform = false` when running anything after `renderOutput()` |
| **Anti-banding dither**              | Post-OETF display-space **TPDF `±1 LSB`** dither once after `renderOutput()`                                                                                                                                      | Dithering in linear space (`scene.backgroundNode`) inflates `~10×` near `#0b0f16` into coarse grain                             |
| **Albedo `≠ F0`**                    | Linear diffuse `~0.02–0.90` (typical `0.05–0.50`); dielectric `F0` separate (`0.02` water, `0.04` glass/plastic); binary metalness (`0`/`1`) with matched PMREM                                                   | Prevents washed/chalky diffuses, metallic overhead water, and black conductors                                                  |
| **Roughness breakup**                | Multi-tier macro/meso/micro roughness + geometry-driven weathering for lived-in worlds; crisp bevels, anisotropy, and clean micro-finish for luxury products/ArchViz                                              | Single scalar roughness reads instantly as plastic CG                                                                           |
| **Motivated light ratios**           | One dominant key; measured `(lit : shadow)` on mid-gray `3:1–8:1` day, `8:1–16:1` night; inverse-square practicals (`decay = 2`); `<= 3` light hues                                                               | Deliberate contrast ratios beat flat `1:1` multi-light mush                                                                     |
| **Causality & Ruthless Subtraction** | Every motion, beam, particle, and decal has a visible physical cause (or clear FFT/data driver in abstract works). **If a secondary effect looks unconvincing, delete it 100% instead of dialing it down to 70%** | Half-baked FX drags down the perceived realism of the entire frame                                                              |

For full metric tables, practical lamp lumens/candela, special PBR classes (SSS, transmission,
clearcoat, sheen, Toksvig roughness AA, `M·s/(M+s)` specular compression), and symptom diagnosis,
read `references/lookdev-calibration.md`.

## 3. NodeMaterial basics & pipeline sharing

```ts
import { color, float, mix, mx_fractal_noise_float, positionLocal, uniform, vec3 } from 'three/tsl';

const uWet = uniform(0.0); // update via uWet.value = 0.8 (zero shader recompile)
const mat = new THREE.MeshStandardNodeMaterial();
mat.colorNode = mix(color('#6b5a48'), color('#2e261e'), uWet); // hex parsed as sRGB -> linear
mat.roughnessNode = mix(float(0.85), float(0.18), uWet);
mat.metalnessNode = float(0);
const height = mx_fractal_noise_float(positionLocal.mul(40.0), 3, 2.0, 0.5);
mat.normalNode = proceduralBumpNormal(height, 0.004); // Mikkelsen view-space normal (see surface ref)
// Vertex sway: read positionLocal (geometry input), never positionWorld, inside positionNode.
const sway = positionLocal.x.add(uElapsed).sin().mul(0.02).mul(positionLocal.y);
mat.positionNode = positionLocal.add(vec3(sway, 0, 0));
mat.opacityNode = float(1); // requires transparent: true
mat.emissiveNode = color('#ff8a3c').mul(2.5); // linear HDR > 1 before tone mapping
```

- `Fn(([a, b]) => ...)` builds reusable typed shader functions; call `.toVar()` to cache expensive
  intermediates. Changing node graph structure triggers a pipeline recompile — build once, animate
  via `uniform()`.
- **Pipeline sharing (hard rule):** never bake per-object seeds, phases, or indices as TSL
  `float(seed)` literals inside a loop — each distinct literal forces a separate WGSL pipeline
  compilation, causing multi-second cold-start freezes. Share one `NodeMaterial` across repeats via
  `InstancedMesh` + `instanceIndex` / `instancedBufferAttribute`, or bind per-instance `uniform()`.
- Material choice: `MeshBasicNodeMaterial` for unlit FX, `MeshStandardNodeMaterial` for PBR,
  `MeshPhysicalNodeMaterial` only when you need clearcoat / transmission / sheen / anisotropy /
  iridescence, `SpriteNodeMaterial` for particles.
- `scene.backgroundNode` takes a TSL linear color node (apply TPDF dither post-`renderOutput()`,
  never here). `scene.environment` takes a PMREM texture. `scene.fogNode = fog(color, factor)`.

## 4. Strict GPU, `ImageBitmap`, mixer & Rapier disposal

Run on unmount/route change in exact order (stop producers first, then free GPU/WASM memory):

1. `renderer.setAnimationLoop(null)`; cancel pending rAF/timers; set `cancelled = true`.
2. Disconnect `ResizeObserver`; remove DOM/window/document listeners.
3. Dispose post/offscreen/compute/sim owners: `renderPipeline.dispose()`, `scenePass.dispose()`,
   effect nodes (`bloomPass.dispose()`, `aoPass.dispose()`, `ssrPass.dispose()`, `dofPass.dispose()`,
   `traaPass.dispose()`), `reflector.dispose()`, `RenderTarget.dispose()`, `pmremTarget.dispose()`,
   `ktx2Loader.dispose()` (and per-scene `dracoLoader.dispose()` unless pooled as an app singleton),
   `mixer.stopAllAction()` + `uncacheClip()` + `uncacheRoot()` + `skinnedMesh.skeleton.dispose()`,
   Rapier controllers + `world.free()`, audio contexts, storage buffer references.
4. Traverse the scene: `geometry.dispose()`; dispose every `Texture`-valued property on every
   material (handling material arrays) and call `bitmap.close()` for any off-thread `ImageBitmap`
   backing store (`texture.dispose()` does not close `ImageBitmap`s), then `material.dispose()`.
5. Dispose `scene.environment` / `scene.background` textures you created; `scene.clear()`.
6. `renderer.dispose()` (only if `init()` resolved); remove the canvas from the DOM.

Track every allocation at creation time with a disposable bag. Verify `renderer.info.memory.geometries`
/ `.textures` return to baseline across `3×` remounts.

## 5. Performance budgets

| Metric                       | Desktop target                                                                                                              | Mobile target                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Frame time                   | `<= 16.7 ms` @ 60 fps (aim `12 ms` GPU, 0 jank `> 20 ms`)                                                                   | `<= 33 ms` @ 30 fps                            |
| Draw calls                   | `<= 300`                                                                                                                    | `<= 150`                                       |
| Triangles / frame            | `<= 1.5 M`                                                                                                                  | `<= 300 k`                                     |
| Shadow-casting light         | 1 directional (or CSM); **never** `PointLight.castShadow`                                                                   | 1 directional (`1024²`)                        |
| Offscreen HDR passes         | `<= 2` (HDR RT long edge **`<= 1280 px`**)                                                                                  | `<= 1` (`<= 0.5` scale, long edge `<= 720 px`) |
| DPR                          | `computePixelBudgetDpr` (`~3.8 M px`, `maxDpr = 2`)                                                                         | `~1.5 M px`, `maxDpr = 1.5`                    |
| Texture VRAM / startup noise | `<= 256 MB` VRAM; **synchronous main-thread JS startup noise `<= 256²`**                                                    | `<= 96 MB` VRAM (`<= 256²`)                    |
| Volumetric raymarch          | Governed by real frame-time budget via jittered temporal accumulation in a capped offscreen HDR RT (`<= 1280 px` long edge) | Half/quarter-res temporal accumulation         |
| Compute particles            | `<= 1 M` (simple), sync `renderer.compute()` per frame                                                                      | `<= 100 k`                                     |

- VRAM math: `w × h × bytesPerPixel × 1.33` (mips). 2048² RGBA8 `≈ 21 MB`; RGBA16F `≈ 43 MB`; full
  PBR set at 2048² `≈ 64 MB`. KTX2/Basis cuts this 4–8×.
- Measure real GPU time with `{ trackTimestamp: true }` and
  `await renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER)` (writes
  `renderer.info.render.timestamp` in ms), plus `renderer.info.render.drawCalls` / `.triangles` and
  `renderer.info.memory.*`.
- Merge static meshes; use `InstancedMesh` / `BatchedMesh` for repeats; keep stacked transparent
  overdraw `<= 6` layers deep at any pixel.

## 6. Version pinning, static checks & TSL API drift (`three@0.187.0`)

Pin exact versions (`"three": "0.187.0"` + matching `@types/three`, no caret), and import classes
from `three/webgpu` and nodes from `three/tsl` (never mix with `three` WebGL). Run the bundled
zero-dependency static checker to catch deprecated r180–r187 APIs, `PointLight.castShadow`, inverted
WGSL `smoothstep` bounds, procedural `bumpMap()` traps, and Web Audio `exponentialRamp(0)` errors
automatically:

```bash
node skills/vitrine-threejs-webgpu/scripts/check_webgpu.mjs src --strict
```

Only run a targeted `node -e "import('three/tsl').then(...)"` check when reaching for an unfamiliar
or experimental symbol not already covered here.

| Old / remembered                        | Current (`r180–r187`)                                      | Approx. ver |
| --------------------------------------- | ---------------------------------------------------------- | ----------- |
| `tslFn`                                 | `Fn`                                                       | r168        |
| `timerLocal()`, `timerGlobal()`         | `time` (exists, but prefer `uElapsed` for determinism)     | r170        |
| `uniforms([...])`                       | `uniformArray([...])`                                      | r170        |
| `storageObject` / manual StorageBuffer  | `instancedArray(count, 'vec3')`                            | r171        |
| `reflector({ resolution })`             | `reflector({ resolutionScale })`                           | r180        |
| `renderAsync`, `hasFeatureAsync`        | `await init()` then sync `render`, `hasFeature`, `compute` | r181        |
| `PostProcessing`                        | `RenderPipeline` (old name warns)                          | r183        |
| `directionToFaceDirection`              | `negateOnBackSide`                                         | r185        |
| `directionToColor` / `colorToDirection` | `packNormalToRGB` / `unpackRGBToNormal`                    | r185        |
| `PCFSoftShadowMap` (WebGPU)             | `PCFShadowMap` + `shadow.radius` (PCFSoft removed)         | r180+       |

## 7. Common pitfalls

| Symptom                                                          | Cause                                                                                                             | Fix                                                                                                                                                                                   |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WGSL shader compile error / `GPUValidationError` on `smoothstep` | `smoothstep(low, high, x)` with `low >= high` (raw WGSL UB on runtime args)                                       | Always enforce `low < high`; invert via `.oneMinus()`                                                                                                                                 |
| Procedural bump renders flat                                     | `bumpMap()` only offsets texture UVs; zero gradient on `positionWorld`                                            | Screen-space Mikkelsen `dFdx`/`dFdy` `proceduralBumpNormal` (`references/tsl-surface-and-bump.md`)                                                                                    |
| Washed-out / crushed textures                                    | Wrong `texture.colorSpace`                                                                                        | `SRGBColorSpace` for albedo/emissive only                                                                                                                                             |
| Transparent layers pop while orbiting                            | Per-object distance sort                                                                                          | Explicit `renderOrder`, `depthWrite: false`, avoid intersecting sheets                                                                                                                |
| Reflection mirrored left-right                                   | Custom `reflector.uvNode` dropped `flipX()`                                                                       | Start from `screenUV.flipX()`                                                                                                                                                         |
| Banding in dark gradients (or coarse grain)                      | 8-bit quantization, or dithering in linear space (`~10×` sRGB slope)                                              | Display-encoded TPDF `±1 LSB` dither once after `renderOutput()`                                                                                                                      |
| Animation drifts / breaks stepped capture                        | Used built-in `time` node instead of stage clock                                                                  | Drive every shader from shared `uElapsed = uniform(0)`                                                                                                                                |
| `KTX2Loader` fails or drops GPU formats                          | `detectSupport(renderer)` called before `await renderer.init()`                                                   | Always call `detectSupport(renderer)` after `init()` resolves                                                                                                                         |
| Post-load / first-frame stalls for seconds                       | Synchronous WGSL compile, duplicate shaders from literal seeds in a loop, or `1024²` synchronous JS startup noise | Share 1 material via `uniform()` / `instanceIndex`, cap sync JS startup noise `<= 256²`, overlap fetches with PMREM, run sequential `await renderer.compileAsync()` per render target |
| Frame-pacing jank despite low draw calls                         | `PointLight.castShadow = true` (+6 cube passes/frame) or pre-init / awaited `computeAsync()` in frame loop        | Cast shadows from directional/spot lights only; `await init()` once, then call sync `renderer.compute()`                                                                              |
| Fillrate collapses on HiDPI / ultrawide                          | Unbounded `min(dpr, 2)` framebuffer + uncapped offscreen HDR RTs                                                  | Use `computePixelBudgetDpr` and cap offscreen HDR RT long edge (`<= 1280 px`)                                                                                                         |
| Fragment bottleneck on large water/terrain                       | High-octave 3D `mx_fractal_noise_float` evaluated 3× per pixel for finite-diff normals                            | Use irrational-ratio analytic waves (or analytic gradients) and skip zero-weight branches (`foamIntensity === 0`)                                                                     |
| Micro-stutter despite healthy GPU timestamps                     | Per-frame `Raycaster`, 60 Hz Web Audio `AudioParam` ramps, or heavy CSS `backdrop-filter: blur()`                 | Throttle raycasts & `AudioParam` ramps (`<= 20 Hz`, dirty-checked); keep always-on HUD blur lightweight (`<= 4–8 px` or none)                                                         |
| Sim explodes after tab switch                                    | Unclamped `dt`                                                                                                    | `Math.min(dt, 0.1)`                                                                                                                                                                   |
| Memory climbs across route changes                               | Missing GPU, `ImageBitmap`, mixer, or Rapier disposal                                                             | Checklist §4; verify `renderer.info.memory` returns to baseline                                                                                                                       |

## When to read which reference

Read only the 1–2 reference(s) matching your current task; do not preload unrelated files.

| Task                                                                                                                    | Read                                            |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **LookDev calibration:** metric tables, practical lamps, PBR albedo/roughness/F0, Toksvig AA, light ratios, symptom→fix | `references/lookdev-calibration.md`             |
| `RenderPipeline`, MRT, bloom, GTAO, AA, DoF, SSR, LUT, TPDF dither, shadows/CSM, loaders, LOD, **Perf Triage Ladder**   | `references/post-and-shadows.md`                |
| Procedural bump (`proceduralBumpNormal`), triplanar, dust/snow/moss masks, edge wear, decals, z-fighting                | `references/tsl-surface-and-bump.md`            |
| Water surfaces, refraction, Snell's window, caustics, ocean/river/rain, ripples, cutaways                               | `references/optical-water-and-caustics.md`      |
| Physical sky (`SkyMesh`), PMREM, backdrops, fog, multi-scatter volumetric clouds, shafts, compute particles + occlusion | `references/clouds-atmosphere-and-particles.md` |
| MRT/offscreen render targets, mirrors, security monitors, scopes, portals, recursion                                    | `references/multipass-and-offscreen.md`         |
| **NPR & stylized:** toon ramps, shadow hue shift, `toonOutlinePass`/hull/edge, hatching                                 | `references/npr-and-stylized.md`                |
| **Specialized:** audio-FFT (+ offline JSON), cosmic/planetary reversed-Z & floating origin, FP ArchViz, watches         | `references/specialized-worlds-and-products.md` |
| **Physics (Rapier3D WASM):** fixed-step accumulator, colliders, CCD, character ctrl, `world.free()`                     | `references/physics-rapier.md`                  |
| **Character animation:** deterministic mixer, FSM, additive, `SkeletonUtils` retarget, 2-bone IK                        | `references/character-animation-retargeting.md` |

## Hand-offs

- Concept direction, creative scope, and production architecture: `vitrine-director`.
- Source meshes, baked AO, compressed GLB/WebP/KTX2 assets: `vitrine-blender`.
- Diegetic environmental soundscapes, foley, and hybrid audio streams: `vitrine-soundscape`.
- Live visual verification, perceptual audit, deterministic stepping, and video capture: `vitrine-visual-qa`.

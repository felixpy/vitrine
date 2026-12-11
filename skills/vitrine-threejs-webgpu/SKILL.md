---
name: vitrine-threejs-webgpu
description: 'Three.js r187 WebGPURenderer, TSL node materials, and calibrated PBR/NPR LookDev: color/AgX/TPDF, post-processing, shadows, water, volumetric atmosphere, particles, Rapier physics, and skeletal IK. Use when writing or debugging three/webgpu or three/tsl.'
---

# Three.js WebGPU + TSL & LookDev

Write standalone code against `three/webgpu` (classes) and `three/tsl` (node functions), and
calibrate scale, color, light, and material live against rendered pixels. Measure on the GPU, not in
your head: every pass ships with a cost and a disposal obligation.

## 1. Renderer, Clock & Pipeline Invariants

Full `computePixelBudgetDpr`, `createRenderer`, `ResizeObserver`, shared clock, and `NodeMaterial`
starter live in `references/renderer-bootstrap.md`. Core rules:

- **Async `init()` & backend check:** `await renderer.init()` before `render()`, `compute()`,
  `hasFeature()`, `initTexture()`, or `ktx2Loader.detectSupport(renderer)`. Detect WebGPU via
  `backend.isWebGPUBackend` (never `'gpu' in navigator`). Guard unmount with `cancelled`, chain
  `initPromise.finally(teardown)`, and call `renderer.dispose()` only if `init()` resolved.
- **Sync post-init calls:** `renderAsync()`, `hasFeatureAsync()`, `initTextureAsync()` are deprecated
  since r181. Never call `computeAsync()` in frame loops; `await init()` once, then sync `render()` / `compute()`.
- **Deterministic clock (hard rule):** never use built-in `time` in shipped/capturable shaders—drive
  all animation from shared `uElapsed = uniform(0)` advanced by `Math.min(dt, 0.1)`.
- **Atomic resize:** use `ResizeObserver` + `renderer.setDrawingBufferSize(w, h, computePixelBudgetDpr(...))`
  (never `setPixelRatio` + `setSize`), resize RTs in place, and pause when `document.hidden`.
- **WGSL pipeline sharing (hard rule):** never bake per-object seeds as TSL `float(seed)` literals
  in loops (compiles separate pipelines, freezes cold start). Share one `NodeMaterial` via
  `InstancedMesh` + `instanceIndex` / `instancedBufferAttribute` or `uniform()`. Read `positionLocal`
  (never `positionWorld`) inside `positionNode`.

## 2. Color Pipeline & Calibrated LookDev

- **Metric & color spaces:** `1 unit = 1 m`. `SRGBColorSpace` for albedo/emissive only; `NoColorSpace`
  for normal/ARM/data.
- **Single HDR → display + TPDF dither:** offscreen RTs stay `HalfFloatType` linear; run `renderOutput()`
  once (`AgXToneMapping`, `SRGBColorSpace`; set `renderPipeline.outputColorTransform = false` when
  running anything after it), then apply display-space TPDF `±1 LSB` dither once (linear dither in
  `scene.backgroundNode` inflates `~10×` near `#0b0f16`).
- **Albedo `≠ F0` & roughness:** linear diffuse `0.02–0.90` (`0.05–0.50` typical), separate dielectric
  `F0` (`0.02` water, `0.04` glass/plastic), binary metalness (`0`/`1`) + matched PMREM, multi-tier
  roughness breakup (or clean bevels/anisotropy for luxury products).
- **Lights & subtraction:** one key (`3:1–8:1` day, `8:1–16:1` night on mid-gray), `decay = 2`
  practicals, `<= 3` hues. Follow `vitrine-visual-qa` Gate #0: delete weak secondary FX 100%.

## 3. Strict Disposal & Performance Budgets

Unmount order (verify `renderer.info.memory` returns to baseline across `3×` remounts):

1. `setAnimationLoop(null)`, cancel timers/rAF, `cancelled = true`, disconnect `ResizeObserver`/listeners.
2. Dispose `renderPipeline`, `scenePass`, effect nodes, `reflector`, `RenderTarget`s, `pmremTarget`,
   `ktx2Loader` (and per-scene `dracoLoader` unless singleton-pooled), `mixer.stopAllAction()` +
   `uncacheClip` + `uncacheRoot` + `skeleton.dispose()`, Rapier controllers + `world.free()`, audio, storage buffers.
3. Traverse scene: dispose geometries, every `Texture` property + `bitmap.close()` (`texture.dispose()`
   does not close `ImageBitmap`), materials, owned `environment`/`background`; `scene.clear()`.
4. `renderer.dispose()` (only if `init()` resolved) and remove canvas.

| Metric                       | Desktop target                                                      | Mobile target                     |
| ---------------------------- | ------------------------------------------------------------------- | --------------------------------- |
| Frame time / draws / tris    | `<= 16.7 ms` (aim `12 ms` GPU), `<= 300` draws, `<= 1.5 M` tris     | `<= 33 ms`, `<= 150`, `<= 300 k`  |
| Shadow-casting light         | 1 directional (or CSM); **never** `PointLight.castShadow`           | 1 directional (`1024²`)           |
| Offscreen HDR / DPR          | `<= 2` HDR RTs (`<= 1280 px` long edge); `~3.8 M px` (`maxDpr = 2`) | `<= 1` (`<= 720 px`); `~1.5 M px` |
| Texture VRAM / startup noise | `<= 256 MB` VRAM; sync JS startup noise `<= 256²`                   | `<= 96 MB` VRAM (`<= 256²`)       |
| Compute particles / overdraw | `<= 1 M` (sync `compute()`); transparent overdraw `<= 6` layers     | `<= 100 k`; overdraw `<= 4`       |

Measure real GPU ms with `{ trackTimestamp: true }` +
`await renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER)` → `renderer.info.render.timestamp`.

## 4. Version Pinning, Static Check & TSL API Drift (`three@0.187.0`)

Pin `"three": "0.187.0"` + matching `@types/three`, import from `three/webgpu` & `three/tsl` only,
and run the bundled static checker:

```bash
node skills/vitrine-threejs-webgpu/scripts/check_webgpu.mjs src --strict
```

| Old / remembered                        | Current (`r180–r187`)                                      |
| --------------------------------------- | ---------------------------------------------------------- |
| `tslFn` / `uniforms([...])`             | `Fn` / `uniformArray([...])`                               |
| `timerLocal()`, `timerGlobal()`         | `time` (exists, but prefer `uElapsed` for determinism)     |
| `storageObject` / manual StorageBuffer  | `instancedArray(count, 'vec3')`                            |
| `reflector({ resolution })`             | `reflector({ resolutionScale })`                           |
| `renderAsync`, `hasFeatureAsync`        | `await init()` then sync `render`, `hasFeature`, `compute` |
| `PostProcessing` / `PCFSoftShadowMap`   | `RenderPipeline` / `PCFShadowMap` + `shadow.radius`        |
| `directionToFaceDirection`              | `negateOnBackSide`                                         |
| `directionToColor` / `colorToDirection` | `packNormalToRGB` / `unpackRGBToNormal`                    |

### High-Impact Pitfalls

- **WGSL `smoothstep(low, high, x)` UB:** strictly enforce `low < high`; invert with `.oneMinus()`.
- **Flat procedural bump:** `bumpMap()` only offsets texture UVs; use Mikkelsen `dFdx`/`dFdy`
  `proceduralBumpNormal` (`references/tsl-surface-and-bump.md`).
- **Mirrored reflections:** custom `reflector.uvNode` must start from `screenUV.flipX()`.
- **Cold-start stalls:** share materials (no literal seeds in loops), cap sync JS noise `<= 256²`,
  overlap fetches with PMREM, and run sequential `await renderer.compileAsync()` per target (never
  `Promise.all`).
- **Fragment & main-thread jank:** replace 3D fractal noise finite-diff water normals with analytic
  irrational waves, skip zero-weight foam branches, throttle raycasts & Web Audio ramps `<= 20 Hz`,
  and keep always-on HUD CSS `backdrop-filter: blur()` lightweight (`<= 4–8 px` or none).

## When to Read Which Reference

Read only the 1–2 reference(s) matching your current task:

| Task                                                                                            | Read                                            |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Renderer bootstrap (`computePixelBudgetDpr`, `createRenderer`, clock, `NodeMaterial`)           | `references/renderer-bootstrap.md`              |
| LookDev calibration (metric/lamp/PBR tables, Toksvig AA, light ratios, symptom→fix)             | `references/lookdev-calibration.md`             |
| `RenderPipeline`, MRT, bloom, GTAO, AA, DoF, SSR, LUT, TPDF, shadows/CSM, loaders, Perf Triage  | `references/post-and-shadows.md`                |
| Procedural bump (`proceduralBumpNormal`), triplanar, weathering masks, decals, z-fighting       | `references/tsl-surface-and-bump.md`            |
| Water refraction, Snell's window, Voronoi caustics, ocean/river/rain, ripples, cutaways         | `references/optical-water-and-caustics.md`      |
| `SkyMesh`, PMREM, backdrops, fog, multi-scatter clouds, shafts, compute particles + occlusion   | `references/clouds-atmosphere-and-particles.md` |
| MRT/offscreen RTs, mirrors, monitors, scopes, portals, oblique clip, recursion                  | `references/multipass-and-offscreen.md`         |
| NPR & stylized (toon ramps, hue-shifted cel, `toonOutlinePass`/hull/edge, hatching)             | `references/npr-and-stylized.md`                |
| Specialized: audio-FFT (+ offline JSON), cosmic reversed-Z/floating origin, FP ArchViz, watches | `references/specialized-worlds-and-products.md` |
| Physics (Rapier3D WASM): fixed-step, colliders, CCD, character ctrl, `world.free()`             | `references/physics-rapier.md`                  |
| Character animation: deterministic mixer, FSM, additive, `SkeletonUtils` retarget, 2-bone IK    | `references/character-animation-retargeting.md` |

## Hand-offs

Direction: `vitrine-director`. Source assets & GLBs: `vitrine-blender`. Soundscapes:
`vitrine-soundscape`. Perceptual QA & 60 fps capture: `vitrine-visual-qa`.

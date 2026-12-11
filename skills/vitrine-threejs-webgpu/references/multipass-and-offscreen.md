# Multipass and Offscreen Rendering

Structure multi-pass WebGPU rendering (`three@0.187.0`)—MRT post-processing, auxiliary data passes,
planar mirrors, secondary cameras, and portals—with clean UV orientation, linear HDR flow, recursion
safety, and bounded VRAM.

## 1. MRT Post-Processing vs. Separate Passes

Start with **`pass()` + `mrt()`** inside `RenderPipeline` (`references/post-and-shadows.md` §1) so
GTAO, SSR, TRAA, motion blur, and selective bloom share one G-buffer (`output`, `normalView`,
`velocity`, `vec2(metalness, roughness)`, optional `emissive`). Add a separate pass only when needed:

- **Depth/normal pre-pass for indirect-only GTAO:** `prePass = pass(scene, camera)` with
  `mrt({ output: normalView })` → inject `scenePass.contextNode = builtinAOContext(aoTex.sample(screenUV).r)`.
- **Half-res volumetric pass:** `pass.setResolutionScale(0.5)` + depth-aware composite over beauty.
- **Auxiliary camera passes:** top-down height/occlusion maps, planar mirrors, monitors/scopes, portals.

## 2. Cost Model, Capped `RenderTarget` Sizing & Resize

Skip any secondary pass when its receiving mesh is outside the main frustum or back-facing
(`dot(surfaceNormal, camToSurface) < 0`).

| Pass type                   | Resolution scale & cap                                  | Update rate          | Typical cost |
| --------------------------- | ------------------------------------------------------- | -------------------- | ------------ |
| MRT attachments (same pass) | `1.0` (shared raster)                                   | every frame          | `+10–25%` BW |
| Half-res volumetric / post  | `0.5`                                                   | every frame          | `0.25×` frag |
| Top-down height / occlusion | `512²–1024²`                                            | once / on change     | `~0 ms`      |
| Planar mirror (`reflector`) | `0.48–0.50` rough/rippled; `0.60–0.75` mirror-calm\*    | every frame          | `0.25–0.6×`  |
| Security monitor / scope    | `0.25–0.5` (long edge `<= 720 px`)                      | `10–30 Hz` throttled | `0.1–0.3×`   |
| Portal / window-to-world    | `0.70–0.85`, **long edge `<= 1280 px`** (`<= 720` mob.) | every frame          | `0.3–0.6×`   |
| Env cube (`CubeCamera`)     | `128–256` per face                                      | on change only       | `6` renders  |

\*`reflector({ resolutionScale })` multiplies the live drawing buffer with no built-in cap—clamp
dynamically via `Math.min(targetScale, maxLongEdge / Math.max(drawW, drawH))` on large HiDPI screens.

```ts
// Cap offscreen HalfFloatType RTs to MAX_LONG_EDGE (1280 desktop, 720 mobile):
// RGBA16F = 8 B/px -> 1280x720 = ~7.4 MB (~11 MB w/ depth) vs ~85 MB uncapped at 1440p DPR-2.
const rtSize = (cssW: number, cssH: number, dpr: number, scale = 0.75, maxEdge = 1280) => {
  let w = Math.max(64, Math.round(Math.max(1, cssW) * dpr * scale));
  let h = Math.max(64, Math.round(Math.max(1, cssH) * dpr * scale));
  const long = Math.max(w, h);
  if (long > maxEdge) {
    const k = maxEdge / long;
    w = Math.max(64, Math.round(w * k));
    h = Math.max(64, Math.round(h * k));
  }
  return [w, h] as const;
};
const rt = new THREE.RenderTarget(w, h, {
  type: THREE.HalfFloatType,
  samples: 0,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: true,
});
// On ResizeObserver: rt.setSize(nw, nh) in place (never recreate). Teardown: rt.dispose().
```

## 3. Sampling, UV Orientation, Single Tone-Map & Pass Order

- **View-aligned window/mirror/portal:** sample with `texture(rt.texture, screenUV)` (aspect = main cam).
- **Physical display/data map (monitor, scope, height):** sample with `texture(rt.texture, uv())`.
- **UV orientation:** TSL `texture()` compensates WebGPU top-down vs WebGL2 bottom-up automatically—never
  add a manual `flipY()` for RTs sampled in TSL.
- **Single tone mapping:** offscreen `RenderTarget`s stay linear HDR (`NoToneMapping`); never run
  `renderOutput()` inside an offscreen pass sampled back into the main scene.
- **Frame order:** (1) advance all simulation/matrices & `uElapsed` → (2) throttled monitors (every
  3–4 frames) → (3) visible portal passes → (4) `renderer.setRenderTarget(null)` → (5) `renderPipeline.render()`.
- **Read/write hazard:** always hide the receiving mesh (`mesh.visible = false`) during its own pass
  and restore afterward; use `THREE.Layers` to exclude HUD/FP arms from secondary cameras.

## 4. Planar Mirrors, Secondary Cameras & Top-Down Occlusion

- **Planar mirrors:** prefer `reflector({ resolutionScale: 0.6, bounces: false })` (`optical-water-and-caustics.md` §4);
  always start custom `uvNode` from `screenUV.flipX()`. For manual mirrors, reflect `camPos`/`target`
  across `THREE.Plane`, reflect `up`, copy `camera.projectionMatrix` with `elements[8] *= -1`, apply
  oblique clipping (§5), and sample with `screenUV.flipX()`.
- **Monitors / scopes:** throttle security feeds to `15–20 Hz`, use narrow `2°–8°` FOV for scopes,
  keep monitor emissive `<= 1–2×` white.
- **Top-down orthographic height/occlusion pass** (precipitation occlusion in
  `clouds-atmosphere-and-particles.md` §5): `OrthographicCamera(-half, half, half, -half, 0.1, 60)`
  at `(0, 30, 0)` with `up.set(0, 0, -1)` looking at origin, override material writing
  `vec4(positionWorld.y, 0, 0, 1)` into `512²` `HalfFloatType` RT cleared to `-1e4` (render once).

## 5. Portals (Virtual Camera, Oblique Clipping & Sequential Compile)

Map main camera pose through `entry → exit`:
`virtualWorld = exit.matrixWorld · inverse(entry.matrixWorld) · camera.matrixWorld` (insert `rotY(π)`
between `exit` and `inverse(entry)` if both frames face `+Z`). Copy `fov`/`aspect`/`near`/`far` from
main camera so `texture(rt.texture, screenUV)` aligns pixel-for-pixel.

```ts
// Lengyel oblique near-plane clip (discards geometry between portalCam and exitPlane for free):
export function applyObliqueClip(
  cam: THREE.PerspectiveCamera,
  worldPlane: THREE.Plane,
  renderer: THREE.WebGPURenderer,
) {
  const vp = _viewPlane.copy(worldPlane).applyMatrix4(cam.matrixWorldInverse);
  const clip = _clip.set(vp.normal.x, vp.normal.y, vp.normal.z, vp.constant);
  const m = cam.projectionMatrix.elements;
  _q.set(
    (Math.sign(clip.x) + m[8]) / m[0],
    (Math.sign(clip.y) + m[9]) / m[5],
    -1,
    (1 + m[10]) / m[14],
  );
  clip.multiplyScalar(1 / clip.dot(_q));
  m[2] = clip.x;
  m[6] = clip.y;
  m[10] = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem ? clip.z : clip.z + 1; // 0..1 vs -1..1
  m[14] = clip.w;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}
```

- **Isolation & recursion:** place each destination world in its own `THREE.Scene` (independent
  lights/PMREM/fog/background); cap recursion at depth 1 (hide return portals); at extreme grazing
  angles where oblique clip loses precision, wrap destination meshes in `THREE.ClippingGroup` instead.
- **Sequential startup precompilation (`compileAsync` is NOT re-entrant):** compile `mainScene`
  first, then compile each visible `destScene` sequentially with its `portalRT` bound
  (`renderer.setRenderTarget(portalRT); try { await renderer.compileAsync(destScene, portalCam); } finally { renderer.setRenderTarget(null); }`)
  so cached WGSL pipelines match the RT's HDR format and sample count.

## 6. Disposal & Budget Checklist

- Dispose every `RenderTarget`, `PassNode`, `RenderPipeline`, and `reflector` on teardown.
- Resize view-aligned RTs in place (`rt.setSize(w, h)`); restore `setRenderTarget(null)` after every pass.
- Hide receiving surfaces during their own pass; skip off-screen/back-facing passes; sum total RT VRAM.

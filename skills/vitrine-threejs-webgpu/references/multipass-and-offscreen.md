# Multipass and Offscreen Rendering

Purpose: structure multi-pass WebGPU rendering — MRT post-processing pipelines, auxiliary data
passes (top-down occlusion/trail maps), planar mirrors, secondary cameras, and portals — with clean
UV orientation, linear HDR color flow, recursion safety, and an explicit per-frame budget.

Contents

1. Post-processing & MRT multi-pass architecture
2. Cost model, `RenderTarget` setup, and resize
3. Sampling, UV orientation, and single tone mapping
4. Per-frame pass order & recursion hygiene
5. Planar mirrors (`reflector()` and manual reflection)
6. Fixed secondary cameras & top-down data passes
7. Portals (virtual camera, clipping, scene isolation)
8. Disposal and budget checklist

## 1. Post-processing & MRT multi-pass architecture

Most multi-pass rendering in Three.js WebGPU starts with **`pass()` + `mrt()`** inside
`RenderPipeline` rather than re-rendering the scene multiple times. Multiple Render Targets (MRT)
pack geometry attributes in **one** rasterization pass so downstream effects (GTAO, SSR, TRAA,
motion blur, selective bloom) reuse the same G-buffer without extra draw calls:

```ts
import * as THREE from 'three/webgpu';
import {
  emissive,
  metalness,
  mrt,
  normalView,
  output,
  pass,
  roughness,
  vec2,
  velocity,
} from 'three/tsl';

// One geometry pass outputs beauty + depth + 3 packed auxiliary attachments.
const scenePass = pass(scene, camera, { samples: 0 }); // disable MSAA if feeding TRAA
scenePass.setMRT(
  mrt({
    output, // linear HDR beauty (RGBA16F)
    normal: normalView, // view-space normals for GTAO / SSR
    velocity, // screen-space motion vectors for TRAA / motion blur
    metalrough: vec2(metalness, roughness), // pack 2 scalars to save an attachment slot
    emissive, // optional: isolated emissive buffer for selective bloom
  }),
);
const beauty = scenePass.getTextureNode('output');
const depth = scenePass.getTextureNode('depth');
const normal = scenePass.getTextureNode('normal');
const vel = scenePass.getTextureNode('velocity');
// Feed into bloom / ao / ssr / dof / traa -> renderOutput() -> TPDF dither (see post-and-shadows.md).
```

When a separate pass _is_ justified in a post-processing graph:

- **Depth/normal pre-pass for indirect-only GTAO**: run a lightweight `prePass = pass(scene, camera)`
  with `mrt({ output: normalView })`, evaluate `ao(preDepth, preNormal, camera)`, and inject into the
  main `scenePass.contextNode = builtinAOContext(aoTex.sample(screenUV).r)` so AO darkens indirect
  ambient light only (never direct sunlight).
- **Half-resolution volumetric pass**: render expensive raymarched clouds or fog at `0.5` scale
  (`pass.setResolutionScale(0.5)`), then composite over full-res beauty using depth-aware upsampling.
- **Auxiliary offscreen camera passes**: top-down orthographic maps (precipitation roof occlusion,
  snow/mud deformation trails), planar reflections, security monitors, scopes, or portals (§5–§7).

## 2. Cost model, `RenderTarget` setup, and resize

Every full-scene offscreen camera pass re-runs culling, draw submission, and shading for everything
it sees. Budget passes before writing them:

| Pass type                   | Resolution scale & cap                              | Update rate          | Typical cost (vs main) |
| --------------------------- | --------------------------------------------------- | -------------------- | ---------------------- |
| MRT attachments (same pass) | 1.0 (shared raster)                                 | every frame          | +10–25% bandwidth      |
| Half-res volumetric / post  | 0.5                                                 | every frame          | 0.25× fragment cost    |
| Top-down height / occlusion | 512²–1024²                                          | once / on change     | ~0 ms amortized        |
| Planar mirror (`reflector`) | 0.48–0.50 rough/rippled; 0.60–0.75 mirror-calm\*    | every frame          | 0.25–0.6×              |
| Security monitor / scope    | 0.25–0.5 (long edge `≤ 720 px`)                     | 10–30 Hz (throttled) | 0.1–0.3×               |
| Portal / window-to-world    | 0.70–0.85, **long edge `≤ 1280 px`** (`≤ 720` mob.) | every frame          | 0.3–0.6×               |
| Env cube (`CubeCamera`)     | 128–256 per face                                    | on change only       | 6 renders              |

\*`reflector({ resolutionScale })` multiplies the live drawing buffer directly with no built-in pixel
cap — on large HiDPI canvases, clamp `resolutionScale` dynamically with
`Math.min(targetScale, maxLongEdge / Math.max(drawW, drawH))` when reflection fillrate exceeds budget.

Skip any secondary camera pass when its receiving surface is outside the main camera frustum or
back-facing (`dot(surfaceNormal, camToSurface) < 0`).

```ts
import * as THREE from 'three/webgpu';

// Pair proportional scale with a resolution-independent maxLongEdge cap: on large HiDPI viewports,
// uncapped `css * dpr * 0.75` balloons each HalfFloatType RT to 2880x1620+ and wastes ~80%+
// fillrate & VRAM for zero perceptual gain inside a portal/mirror.
const SCALE = 0.75;
const MAX_LONG_EDGE = 1280; // 1280 desktop portals; 720 mobile or secondary views
const rtSize = (cssW: number, cssH: number, dpr: number) => {
  const safeW = Math.max(1, cssW);
  const safeH = Math.max(1, cssH);
  let w = Math.max(64, Math.round(safeW * dpr * SCALE));
  let h = Math.max(64, Math.round(safeH * dpr * SCALE));
  const longEdge = Math.max(w, h);
  if (longEdge > MAX_LONG_EDGE) {
    const k = MAX_LONG_EDGE / longEdge;
    w = Math.max(64, Math.round(w * k)); // small floor preserves aspect ratio on ultrawide/short viewports
    h = Math.max(64, Math.round(h * k));
  }
  return [w, h] as const;
};

const [w, h] = rtSize(canvas.clientWidth, canvas.clientHeight, renderer.getPixelRatio());
const rt = new THREE.RenderTarget(w, h, {
  type: THREE.HalfFloatType, // linear HDR preserves highlights > 1 until final tone mapping
  samples: 0, // MSAA on RTs multiplies memory by samples; keep 0 unless hero edges demand 4
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: true,
});

function onResize(cssW: number, cssH: number, dpr: number) {
  const [nw, nh] = rtSize(cssW, cssH, dpr);
  rt.setSize(nw, nh); // resize in place; never recreate on resize
}
// Teardown: rt.dispose()
```

- View-aligned passes (mirrors, portals): size from the canvas, camera aspect = main camera aspect.
- Physical displays (monitors, scopes): size from the screen aspect (e.g. `512×288` for 16:9).
- Memory math: RGBA16F = `8 B/px`. An **uncapped** `0.85`-scale 1440p DPR-2 target consumes `~85 MB`
  per RT, whereas capping the long edge to `1280 px` (`1280×720`) holds color VRAM to `~7.4 MB`
  (`~11 MB` with depth). Drop to `0.5` scale or `UnsignedByteType` for LDR security screens.

## 3. Sampling, UV orientation, and single tone mapping

| Surface represents                                   | Sample with                     | Why                                                                         |
| ---------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------- |
| View-aligned window / reflection (mirror, portal)    | `texture(rt.texture, screenUV)` | Pixel-exact registration with main view; perspective comes from virtual cam |
| Physical display / data map (monitor, scope, height) | `texture(rt.texture, uv())`     | Image belongs to the surface and foreshortens with it                       |

- **UV orientation**: WebGPU textures are top-down; WebGL's are bottom-up. TSL's `texture()` node
  automatically compensates for render-target textures on the WebGL2 fallback, so
  `texture(rt.texture, screenUV)` works identically on both backends. Never add a manual `flipY()`
  for RTs sampled in TSL or you will invert one backend. Verify both WebGPU and `forceWebGL: true`.
- **Single tone mapping**: `WebGPURenderer` renders into user `RenderTarget`s in linear working
  space with `NoToneMapping` and applies tone mapping + sRGB encoding only at final output (or via
  `renderOutput()`). Never run `renderOutput()` inside an offscreen pass that gets sampled into the
  main scene — double tone mapping flattens highlights and crushes contrast.

## 4. Per-frame pass order & recursion hygiene

```ts
renderer.setAnimationLoop((now) => {
  updateSimulationAndMatrices(dt); // 1. Advance all transforms & uElapsed BEFORE any pass
  if (frame % 3 === 0) renderMonitor(); // 2. Throttled secondary feeds
  renderPortalIfVisible(); // 3. Offscreen camera passes consumed by main pass
  renderer.setRenderTarget(null); // 4. Always restore default target before final render
  renderPipeline.render(); // 5. Main MRT + post pass (reflector() renders automatically here)
});
```

- **Read/write hazard & feedback**: sampling an RT on a mesh visible inside the same RT's render
  pass triggers a WebGPU validation error or feedback smear. Always hide the receiving mesh
  (`mesh.visible = false`) during its own render pass and restore it afterward.
- Use `THREE.Layers` to exclude HUD, debug helpers, or first-person arms from secondary cameras
  (`secCam.layers.disable(LAYER_FP)`).
- Always call `renderer.setRenderTarget(null)` (and restore `autoClear`) immediately after each
  offscreen pass.

## 5. Planar mirrors (`reflector()` and manual reflection)

Prefer TSL's `reflector({ resolutionScale: 0.6, bounces: false })` (see
`references/optical-water-and-caustics.md` §7): it builds the reflected virtual camera, Lengyel
oblique clipping, and RT automatically. Because `lookAt` avoids a negative-determinant reflection
matrix (which would invert winding and break backface culling), the image is mirrored horizontally
and defaults to `screenUV.flipX()` — always start custom `uvNode` overrides from `screenUV.flipX()`.

For a manual planar mirror (custom update schedule or non-standard frustum):

```ts
const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, mirrorPos);
const camPos = camera.getWorldPosition(new THREE.Vector3());
const target = camPos.clone().add(camera.getWorldDirection(new THREE.Vector3()));
const rPos = camPos.clone().sub(n.clone().multiplyScalar(2 * plane.distanceToPoint(camPos)));
const rTgt = target.clone().sub(n.clone().multiplyScalar(2 * plane.distanceToPoint(target)));
mirrorCam.position.copy(rPos);
mirrorCam.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(n);
mirrorCam.lookAt(rTgt);
mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
mirrorCam.projectionMatrix.elements[8] *= -1;
mirrorCam.updateMatrixWorld();
applyObliqueClip(mirrorCam, plane, renderer); // §7 helper; sample with screenUV.flipX()
```

## 6. Fixed secondary cameras & top-down data passes

### Security monitors, scopes, and rear-view feeds

```ts
const secCam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 80); // aspect matches screen mesh
secCam.position.set(4, 2.6, -3);
secCam.lookAt(0, 1, 0);
const monRT = new THREE.RenderTarget(512, 288, { type: THREE.HalfFloatType });
monitorMat.colorNode = texture(monRT.texture, uv()).rgb.mul(0.85); // emissive display (1–2x white max)

function renderMonitor() {
  monitorMesh.visible = false;
  renderer.setRenderTarget(monRT);
  renderer.render(scene, secCam);
  renderer.setRenderTarget(null);
  monitorMesh.visible = true;
}
```

- Scopes: narrow FOV (`2°–8°`), RT sized to the lens aperture, main camera FOV untouched.
- Throttle security screens to `15–20 Hz` (every 3rd–4th frame) — cuts cost 3–4× and looks authentic.

### Top-down orthographic height / occlusion pass

Used for precipitation roof occlusion (`references/clouds-atmosphere-and-particles.md` §6), contact
masks, and minimaps. Render once on load (or when static occluders move):

```ts
const half = 15;
const ortho = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 60);
ortho.position.set(0, 30, 0);
ortho.up.set(0, 0, -1); // align texture +V with +Z (check UV sign against your compute lookup)
ortho.lookAt(0, 0, 0);
const heightMat = new THREE.MeshBasicNodeMaterial();
heightMat.colorNode = vec4(positionWorld.y, float(0), float(0), float(1)); // world Y in R
const occlRT = new THREE.RenderTarget(512, 512, { type: THREE.HalfFloatType });
// Temporarily set scene.overrideMaterial = heightMat, clear to -1e4, render occluders into occlRT, restore.
```

## 7. Portals (virtual camera, clipping, scene isolation)

A portal maps the main camera's pose relative to `entry` into `exit`'s frame:
`virtualWorld = exit.matrixWorld · inverse(entry.matrixWorld) · camera.matrixWorld` (insert
`rotY(π)` between `exit` and `inverse(entry)` if both doorway frames face `+Z`). Keep projection
identical (`fov`, `aspect`, `near`, `far`) so `texture(rt.texture, screenUV)` aligns pixel-for-pixel.

```ts
const invEntry = new THREE.Matrix4();
const virtualWorld = new THREE.Matrix4();
const q = new THREE.Vector4();
const clip = new THREE.Vector4();
const viewPlane = new THREE.Plane();

// Lengyel oblique near-plane clip: discards geometry between virtualCam and exitPlane for free.
export function applyObliqueClip(
  cam: THREE.PerspectiveCamera,
  worldPlane: THREE.Plane, // normal pointing toward the visible side
  renderer: THREE.WebGPURenderer,
) {
  viewPlane.copy(worldPlane).applyMatrix4(cam.matrixWorldInverse);
  clip.set(viewPlane.normal.x, viewPlane.normal.y, viewPlane.normal.z, viewPlane.constant);
  const m = cam.projectionMatrix.elements;
  q.x = (Math.sign(clip.x) + m[8]) / m[0];
  q.y = (Math.sign(clip.y) + m[9]) / m[5];
  q.z = -1;
  q.w = (1 + m[10]) / m[14];
  clip.multiplyScalar(1 / clip.dot(q));
  m[2] = clip.x;
  m[6] = clip.y;
  m[10] = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem ? clip.z : clip.z + 1; // 0..1 vs -1..1
  m[14] = clip.w;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}

function renderPortal(
  destScene: THREE.Scene,
  rt: THREE.RenderTarget,
  entry: THREE.Object3D,
  exit: THREE.Object3D,
  hideOnRender: THREE.Object3D[],
) {
  entry.updateMatrixWorld(true);
  exit.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  invEntry.copy(entry.matrixWorld).invert();
  virtualWorld.copy(exit.matrixWorld).multiply(invEntry).multiply(camera.matrixWorld);

  portalCam.fov = camera.fov;
  portalCam.aspect = camera.aspect;
  portalCam.near = camera.near;
  portalCam.far = camera.far;
  portalCam.updateProjectionMatrix();
  virtualWorld.decompose(portalCam.position, portalCam.quaternion, portalCam.scale);
  portalCam.updateMatrixWorld(true);
  applyObliqueClip(portalCam, exitPlaneWorld(exit), renderer); // or wrap dest in THREE.ClippingGroup

  for (const o of hideOnRender) o.visible = false; // portal quad + any return portals
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(destScene, portalCam);
  renderer.setRenderTarget(null);
  for (const o of hideOnRender) o.visible = true;
}
```

- **Scene isolation & recursion**: put distinct destination worlds in separate `THREE.Scene` instances
  so each keeps its own lights, `environment`, `fogNode`, and `backgroundNode` (shared geometries/
  materials are disposed once). Cap recursion at depth 1 (hide return portals or swap them to a
  static frame); never mutate `exit.matrixWorld` in place.
- **Sequential startup precompilation with target binding**: compile the main scene first, then
  compile each initially visible destination scene sequentially with its `RenderTarget` bound so
  cached WGSL pipelines match the portal RT's `HalfFloatType` format and sample count (`compileAsync`
  is not re-entrant on one renderer instance — never wrap multiple calls in `Promise.all`):
  ```ts
  await renderer.compileAsync(mainScene, camera);
  renderer.setRenderTarget(portalRT);
  try {
    await renderer.compileAsync(visibleDestScene, portalCam);
  } finally {
    renderer.setRenderTarget(null);
  }
  ```
- At extreme grazing angles where oblique clipping degrades depth precision, wrap destination meshes
  in `THREE.ClippingGroup` with `clippingPlanes = [exitPlane]` instead.

## 8. Disposal and budget checklist

- [ ] Every `RenderTarget`, `PassNode`, `RenderPipeline`, and `reflector` disposed on teardown.
- [ ] View-aligned RTs resized via `rt.setSize(w, h)` inside `ResizeObserver` (never recreated).
- [ ] `setRenderTarget(null)` restored after every offscreen pass; offscreen RTs stay linear HDR.
- [ ] Receiving surface hidden during its own pass; off-screen/back-facing passes skipped.
- [ ] Total RT VRAM summed (`w × h × bytesPerPixel`) and inside budget; verified on WebGPU and
      `forceWebGL: true`.

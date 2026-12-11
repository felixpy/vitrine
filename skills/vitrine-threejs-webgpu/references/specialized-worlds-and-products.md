# Specialized Worlds & Products in WebGPU + TSL

Verified Three.js r187 recipes (`three/webgpu`, `three/tsl`, `three/addons/...`) for four domains
beyond grounded dioramas: **audio-reactive sculptures**, **vast/cosmic scales**, **first-person
ArchViz interiors**, and **luxury products / mechanical watches**. Drive animations from shared
`uElapsed = uniform(0)`, and enforce strictly `low < high` on every `smoothstep`.

## 1. Audio-Reactive & Data-Driven Causality

### Live `AnalyserNode` + deterministic offline FFT JSON

Set `analyser.smoothingTimeConstant = 0` and apply frame-rate-independent asymmetric exponential
smoothing (`tau = target > cur ? 0.02 : 0.18`, `k = 1 - exp(-dt / tau)`) into `uBands = uniform(Vector3)`
so 60 Hz, 120 Hz, and stepped capture react identically:

- **Bin resolution & DC exclusion:** at `48 kHz`, `fftSize = 1024` gives `46.875 Hz/bin` (use `>= 4096`
  for `11.7 Hz/bin` tight sub-bass separation). Always clamp start bin to **`Math.max(1, ...)`** to
  exclude DC bin `0` (`0 Hz`) from the `20–90 Hz` sub-bass band; average `20–90` (sub), `250–2000`
  (mid), and `4000–12000 Hz` (high) normalized by `255`.
- **100% `framemd5`-deterministic offline FFT (`fft-track.json`):** mirror W3C
  `AnalyserNode.getByteFrequencyData()` exactly at `1/60 s` steps:
  1. Apply W3C **Blackman window** `w[n] = 0.42 - 0.5·cos(2πn / N) + 0.08·cos(4πn / N)` (denominator
     `N`, **not** `N - 1`, and not Hann).
  2. `mag = |rfft(frame * w)| / N` → `db = 20·log10(max(mag, 1e-12))` → linear map `[-100, -30] dB`
     to `[0, 1]` (`clamp((db + 100) / 70, 0, 1)`) → **quantize to uint8** (`floor(v * 255) / 255`).
  3. Average the exact same bands (starting at bin 1) and run the `20 ms / 180 ms` smoother into
     `{ "fps": 60, "bands": [[sub, mid, high], ...] }`.
  4. During `window.__STAGE__` stepped capture, lerp adjacent frames at `elapsed * track.fps` into
     `uBands`, and mux the original audio track via FFmpeg (`vitrine-visual-qa`).
- **Readable signal-to-form coupling:** map distinct registers to distinct visual channels—e.g.
  `uBands.x` (sub) → radial `normalLocal` breathing, `uBands.y` (mid) → `mx_fractal_noise_float`
  curl displacement, `uBands.z` (high) → crisp `emissiveNode` glint (`color('#68d8ff').mul(high.mul(3.2))`).

## 2. Vast & Cosmic Scale (Reversed-Z, Floating Origin & Space)

- **Preferred on WebGPU (`three@0.187.0`):** `new THREE.WebGPURenderer({ antialias: true, reversedDepthBuffer: true })`
  allocates 32-bit `FloatType` depth (`near → 1, far → 0`), giving uniform precision across
  `near = 0.5 m` to `far = 5e7 m` **without** disabling hardware early-Z (`logarithmicDepthBuffer` is
  a fallback only and is ignored when `reversedDepthBuffer: true`).
- **Floating-origin recentering:** 32-bit GPU floats jitter `~1 m` at `10,000 km`. Store true
  world positions in 64-bit JS doubles and recenter `origin` to `camWorld` whenever
  `|camWorld - origin| > 2000 m`, setting every object/camera position to `worldPos - origin`:

```ts
export class FloatingOrigin {
  readonly origin = new THREE.Vector3();
  private bodies: { obj: THREE.Object3D; worldPos: [number, number, number] }[] = [];
  register(obj: THREE.Object3D, x: number, y: number, z: number) {
    this.bodies.push({ obj, worldPos: [x, y, z] });
  }
  sync(camera: THREE.PerspectiveCamera, cam: [number, number, number], threshold = 2000) {
    const dx = cam[0] - this.origin.x,
      dy = cam[1] - this.origin.y,
      dz = cam[2] - this.origin.z;
    if (dx * dx + dy * dy + dz * dz > threshold * threshold)
      this.origin.set(cam[0], cam[1], cam[2]);
    camera.position.set(cam[0] - this.origin.x, cam[1] - this.origin.y, cam[2] - this.origin.z);
    for (const b of this.bodies)
      b.obj.position.set(
        b.worldPos[0] - this.origin.x,
        b.worldPos[1] - this.origin.y,
        b.worldPos[2] - this.origin.z,
      );
  }
}
```

- **Planetary streaming:** pair `reversedDepthBuffer` + `FloatingOrigin` with LOD elevation/imagery
  tiles projected into camera-relative meters before upload, bounded by frame time and graceful
  offline fallback.
- **Deep space & limb halo:** use true `#000000` (`--allow-black-backdrop` in `image_audit.py`),
  one razor-sharp solar `DirectionalLight` + subtle cool earthshine `HemisphereLight('#4f84c4', '#060910', 0.14)`.
  For an additive Rayleigh limb shell at `1.018 × R_planet`:
  `fresnel = pow(1 - max(dot(normalize(normalView), normalize(positionViewDirection)), 0), 3.8)`,
  `daySide = smoothstep(-0.2, 0.55, dot(normalize(normalWorld), normalize(uSunDir)))`,
  `limbMat.colorNode = color('#4da3ff').mul(fresnel.mul(daySide).mul(2.4))` (`AdditiveBlending`, `depthWrite: false`).

## 3. First-Person & ArchViz Interiors

- **Eye-level & axis-separated wall sliding:** human eye height **`1.65 m`** (`1.55–1.70 m`),
  `35°–46°` vFOV (`38°` / `≈ 35 mm` default). Pair `PointerLockControls` (`three/addons/controls/PointerLockControls.js`)
  with a non-locked drag-look fallback (touch/trackpad) and named `window.__STAGE__` shots. Sweep
  `camera.position.x` and `.z` independently against AABB `WallBox`es (`radius = 0.35 m`, `speed = 3.2 m/s`)
  so diagonal movement slides cleanly without snagging; always remove listeners and call
  `controls.dispose()` on teardown.
- **Baked `lightMap` (`UV2`) & `LightProbe`:**
  - Bake Cycles indirect irradiance onto non-overlapping **`UV2` (`TEXCOORD_1`)**—never tiled `UV0`.
  - Explicitly set **`lightMap.channel = 1`** (`Texture.channel` defaults to `0`), with
    `SRGBColorSpace` (8-bit WebP/PNG) or `NoColorSpace` (linear HDR KTX2; treat `.exr` strictly as
    a Cycles baking intermediate).
  - Add a **`LightProbe`** (`LightProbeGenerator.fromCubeTexture(roomCubeTex)` from
    `three/addons/lights/LightProbeGenerator.js`) so movable props receive matching room bounce.
  - Budget: multi-room lightmapped ArchViz legitimately uses `8–15 MB` (`--preset world`).

## 4. Luxury Products & Hero Mechanicals

### Brushed anisotropic metal (`three@0.187.0` `vec2` contract)

`MeshPhysicalNodeMaterial.anisotropyNode` takes a tangent-space **`vec2`** whose direction is brush
orientation and length (`[0, 1]`) is anisotropy strength. Always call `geometry.computeTangents()`.

```ts
// Radial sunburst watch dial (tangent perpendicular to UV radius)
const radial = normalize(uv().sub(vec2(0.5, 0.5)).add(vec2(1e-5, 0)));
dialMat.anisotropyNode = vec2(radial.y.negate(), radial.x).mul(float(0.85));
// Linear brushed titanium lug:
caseMat.anisotropyNode = vec2(1, 0).mul(float(0.75));
```

### Thin-film AR iridescence & sapphire crystal dispersion

Use `iridescenceThicknessMinimum` / `iridescenceThicknessMaximum` (`iridescenceThicknessRange` is
deprecated in `three@0.187.0`):

```ts
const sapphireMat = new THREE.MeshPhysicalNodeMaterial({
  color: '#ffffff',
  transmission: 1.0,
  ior: 1.77,
  thickness: 0.0025,
  roughness: 0.015,
  dispersion: 0.018,
  iridescence: 0.35,
  iridescenceIOR: 1.38, // MgF2 AR coating
  iridescenceThicknessMinimum: 110,
  iridescenceThicknessMaximum: 160, // blue-violet AR glint (nm)
});
```

### Compound gear trains, escapement tick, tourbillon & exploded view

Never integrate gears with `+= omega * dt` (drift causes tooth interpenetration). Derive every gear
from **one master phase** using pre-multiplied compound ratios (`ratio = Π(-z_driver / z_driven)`):

```ts
export function stepWatchMovement(
  elapsed: number,
  explode: number,
  gears: GearSpec[],
  parts: ExplodePart[],
  tourbillon?: TourbillonRefs,
) {
  // 28,800 vph = 8 Hz discrete beats (22% advance, 78% lock rest)
  const rawBeat = elapsed * 8;
  const stepped = Math.floor(rawBeat) + smooth(0, 0.22, rawBeat - Math.floor(rawBeat));
  const secAngle = -(stepped / (8 * 60)) * Math.PI * 2; // stepped 1 rpm master phase
  for (const g of gears) g.mesh.rotation.z = secAngle * g.ratio + (g.phaseRad ?? 0);
  if (tourbillon) {
    tourbillon.cage.rotation.z = secAngle; // 1 rpm carrier
    tourbillon.balanceWheel.rotation.z = Math.sin(elapsed * Math.PI * 8) * (Math.PI * 1.5); // 4 Hz continuous
    // Willis epicyclic relation (fixed 4th wheel sun, cage parent -> local escapeWheel rotation):
    tourbillon.escapeWheel.rotation.z =
      secAngle * (tourbillon.fixedFourthTeeth / tourbillon.escapePinionTeeth);
  }
  for (const p of parts) p.mesh.position.y = p.restY + p.liftM * smooth(p.t0, p.t1, explode);
}
```

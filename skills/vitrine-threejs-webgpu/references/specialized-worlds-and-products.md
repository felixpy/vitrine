# Specialized Worlds & Products in WebGPU + TSL

Purpose: verified Three.js r187 recipes for four major creative domains outside grounded terrestrial
dioramas — **audio-reactive / data-driven sculptures**, **vast / cosmic orbital scenes**,
**first-person ArchViz interiors**, and **luxury products / mechanical watches**.

Contents

1. Audio-reactive & data-driven causality (live `AnalyserNode` + deterministic offline FFT JSON)
2. Vast & cosmic scale (reversed-Z depth, floating origin, deep-space backdrop & limb halo)
3. First-person & ArchViz interiors (eye-level controls, wall sliding, baked `lightMap` & `LightProbe`)
4. Luxury products & hero mechanicals (anisotropic metal, iridescence, sapphire dispersion, gears)

All symbols are verified against `three@0.187.0` (`three/webgpu`, `three/tsl`, `three/addons/...`).
Drive animations from shared `uElapsed = uniform(0)` (never built-in `time`), and enforce strictly
`low < high` on every `smoothstep`.

---

## 1. Audio-Reactive & Data-Driven Causality

### Live browser path (`AnalyserNode` with explicit `dt` attack/release smoothing)

Set `analyser.smoothingTimeConstant = 0` and apply frame-rate-independent exponential smoothing
yourself so reactivity behaves identically at 60 Hz, 120 Hz, and stepped capture:

```ts
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

export interface AudioBands {
  sub: number; // 20-90 Hz
  mid: number; // 250-2000 Hz
  high: number; // 4-12 kHz
}

export class AudioReactivityDriver {
  readonly uBands = uniform(new THREE.Vector3(0, 0, 0));
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleRate = 48000;
  private smoothed = new THREE.Vector3();

  attachAnalyser(analyser: AnalyserNode, sampleRate: number, fftSize = 1024) {
    // At 48 kHz, fftSize = 1024 gives 46.875 Hz/bin (~2 non-DC bins in 20-90 Hz);
    // pass fftSize >= 4096 (11.7 Hz/bin) when tight sub-bass separation is needed.
    analyser.fftSize = fftSize;
    analyser.smoothingTimeConstant = 0; // we smooth explicitly with dt
    this.analyser = analyser;
    this.sampleRate = sampleRate;
    this.bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }

  private bandAvg(loHz: number, hiHz: number): number {
    if (!this.analyser || !this.bins) return 0;
    const nyquist = this.sampleRate * 0.5;
    const n = this.bins.length;
    // Start at bin 1 to exclude DC bin 0 (0 Hz) from the 20-90 Hz sub band
    const i0 = Math.max(1, Math.floor((loHz / nyquist) * n));
    const i1 = Math.max(i0, Math.min(n - 1, Math.ceil((hiHz / nyquist) * n)));
    let sum = 0;
    for (let i = i0; i <= i1; i++) sum += this.bins[i];
    return sum / (Math.max(1, i1 - i0 + 1) * 255);
  }

  /** Live mode: read AnalyserNode and smooth with fast attack (20 ms) / slower release (180 ms). */
  updateLive(dt: number) {
    if (!this.analyser || !this.bins) return;
    this.analyser.getByteFrequencyData(this.bins);
    this.applySmoothed(
      this.bandAvg(20, 90),
      this.bandAvg(250, 2000),
      this.bandAvg(4000, 12000),
      dt,
    );
  }

  /** Deterministic capture mode: read pre-analyzed offline FFT JSON indexed by stepped elapsed. */
  updateFromOfflineTrack(
    track: { fps: number; bands: [number, number, number][] },
    elapsed: number,
  ) {
    const f = Math.max(0, elapsed * track.fps);
    const i0 = Math.min(track.bands.length - 1, Math.floor(f));
    const i1 = Math.min(track.bands.length - 1, i0 + 1);
    const t = f - Math.floor(f);
    const a = track.bands[i0];
    const b = track.bands[i1];
    this.uBands.value.set(
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    );
  }

  private applySmoothed(sub: number, mid: number, high: number, dt: number) {
    const step = (cur: number, target: number) => {
      const tau = target > cur ? 0.02 : 0.18;
      return cur + (target - cur) * (1 - Math.exp(-dt / tau));
    };
    this.smoothed.set(
      step(this.smoothed.x, sub),
      step(this.smoothed.y, mid),
      step(this.smoothed.z, high),
    );
    this.uBands.value.copy(this.smoothed);
  }
}
```

### Offline FFT pre-analysis for 100% `framemd5`-deterministic video mastering

Live `AnalyserNode` depends on the audio hardware clock and breaks `framemd5` determinism. To make
live Web Audio preview and offline video mastering match **identically**, mirror the W3C
`AnalyserNode.getByteFrequencyData()` spec exactly:

1. Step through the WAV/MP3 at exact `1/60 s` intervals using the same `fftSize` as live playback
   (`1024` default, or `>= 4096` for tight `20–90 Hz` sub-bass resolution at 48 kHz) with the
   W3C-spec **Blackman window** (`w[n] = 0.42 - 0.5·cos(2πn / N) + 0.08·cos(4πn / N)` — note
   denominator `N`, not `N - 1`, per W3C Web Audio `AnalyserNode` spec, and not Hann, which has
   wider sidelobes and shifts band energy).
2. Compute `mag = |rfft(frame * w)| / N`, convert to decibels `db = 20·log10(max(mag, 1e-12))`, map
   `[minDecibels, maxDecibels]` = **`[-100, -30] dB`** linearly to `[0, 1]`
   (`v = clamp((db + 100) / 70, 0, 1)`), and **quantize each bin to uint8**
   (`Math.floor(v * 255) / 255`) to faithfully mirror W3C Web Audio and Chromium
   `getByteFrequencyData()`. Average the same `20–90` (starting at bin 1 to exclude DC bin 0),
   `250–2000`, and `4000–12000 Hz` bins and apply the same `20 ms / 180 ms` attack/release smoother
   into `fft-track.json` (`{ "fps": 60, "bands": [[sub, mid, high], ...] }`).
3. During Stage Protocol `stepFrame(1 / 60)` (`window.__STAGE__`), call
   `driver.updateFromOfflineTrack(track, elapsed)` instead of `updateLive(dt)`.
4. Mux the original audio track into the H.264 master with FFmpeg (`vitrine-visual-qa`).
   Two renders produce byte-identical stepped frames tightly locked to the music.

### TSL signal-to-form coupling (readable, never noisy)

```ts
import { color, float, mx_fractal_noise_float, normalLocal, positionLocal, vec3 } from 'three/tsl';

// Map distinct musical registers to distinct visual channels:
// x (sub) -> radial breathing, y (mid) -> surface curl twist, z (high) -> crisp emissive glint
const sub = driver.uBands.x;
const mid = driver.uBands.y;
const high = driver.uBands.z;

const disp = mx_fractal_noise_float(
  positionLocal.mul(2.2).add(vec3(0, uElapsed.mul(0.35), 0)),
  3,
  2.0,
  0.5,
).mul(float(0.08).add(mid.mul(0.28)));
mat.positionNode = positionLocal.add(normalLocal.mul(sub.mul(0.22).add(disp)));
mat.emissiveNode = color('#68d8ff').mul(high.mul(3.2));
```

---

## 2. Vast & Cosmic Scale (Precision Depth, Floating Origin & Space)

### Reversed-Z vs. Logarithmic Depth (`three@0.187.0`)

At kilometer-to-orbital scales (`near = 0.5 m`, `far = 5e7 m`), standard `[0, 1]` perspective depth
collapses into z-fighting past a few kilometers.

- **Preferred on WebGPU — `reversedDepthBuffer: true`:** allocates a 32-bit `FloatType` depth
  buffer mapping near→1 and far→0, yielding uniform relative precision across extreme ranges
  **without** writing `gl_FragDepth` (so early-Z hardware rejection stays intact):
  ```ts
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    reversedDepthBuffer: true, // verified in three@0.187.0; best precision + keeps early-Z
  });
  ```
- **Fallback — `logarithmicDepthBuffer: true`:** useful only when reversed-Z is unavailable (Three.js
  automatically ignores `logarithmicDepthBuffer` whenever `reversedDepthBuffer: true`).

### Floating-Origin Camera-Relative Recentering

GPU vertex transforms run in 32-bit float (`~7` decimal digits): `10,000 km` from origin gives
`~1 m` vertex jitter. Keep true coordinates in JS 64-bit `number` (`double`), and recenter the
world around the camera whenever `|cameraWorld| > 2000 m`:

```ts
export class FloatingOrigin {
  readonly origin = new THREE.Vector3(); // 64-bit JS doubles
  private readonly bodies: Array<{ obj: THREE.Object3D; worldPos: [number, number, number] }> = [];

  register(obj: THREE.Object3D, x: number, y: number, z: number) {
    this.bodies.push({ obj, worldPos: [x, y, z] });
  }

  /** Call once per frame after advancing 64-bit cameraWorld position. */
  sync(camera: THREE.PerspectiveCamera, camWorld: [number, number, number], threshold = 2000) {
    const dx = camWorld[0] - this.origin.x;
    const dy = camWorld[1] - this.origin.y;
    const dz = camWorld[2] - this.origin.z;
    if (dx * dx + dy * dy + dz * dz > threshold * threshold) {
      this.origin.set(camWorld[0], camWorld[1], camWorld[2]);
    }
    camera.position.set(
      camWorld[0] - this.origin.x,
      camWorld[1] - this.origin.y,
      camWorld[2] - this.origin.z,
    );
    for (const b of this.bodies) {
      b.obj.position.set(
        b.worldPos[0] - this.origin.x,
        b.worldPos[1] - this.origin.y,
        b.worldPos[2] - this.origin.z,
      );
    }
  }
}
```

### Planetary & Real-World Macro Scales

When a scene spans tens of kilometers to planetary horizons and real-world geographic authenticity
calls for real topography or surface imagery, `reversedDepthBuffer: true` + `FloatingOrigin` pair
cleanly with tiled elevation and imagery streaming (caching tiles at level-of-detail rings around
the moving 64-bit origin and projecting vertices into camera-relative meters before upload). Keep
streaming optional and bounded by frame time and network/offline graceful degradation — procedural
terrain remains great whenever authored or imaginary worlds fit better.

### Deep-Space Backdrop, Solar Lighting & Planetary Limb Scattering

- **True black space (`#000000`):** set `scene.background = new THREE.Color(0x000000)` and pass
  `--allow-black-backdrop` to `image_audit.py` during `vitrine-visual-qa`.
- **Lighting:** one razor-sharp solar `DirectionalLight` (tight shadow frustum focused on the hero
  spacecraft/station) + subtle cool-blue earthshine `HemisphereLight('#4f84c4', '#060910', 0.14)`
  oriented toward the sunlit planet below (zero flat ambient fill).
- **Planetary Rayleigh limb halo (additive shell at `1.018 × R_planet`):**
  ```ts
  import {
    color,
    dot,
    float,
    max,
    normalView,
    normalWorld,
    normalize,
    positionViewDirection,
    pow,
    smoothstep,
  } from 'three/tsl';

  // View space for Fresnel (normalView · positionViewDirection); world space for solar terminator
  const ndv = max(dot(normalize(normalView), normalize(positionViewDirection)), float(0));
  const fresnel = pow(float(1).sub(ndv), float(3.8));
  const daySide = smoothstep(
    float(-0.2),
    float(0.55),
    dot(normalize(normalWorld), normalize(uSunDir)),
  ); // low < high
  const limbMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  limbMat.colorNode = color('#4da3ff').mul(fresnel.mul(daySide).mul(2.4));
  ```

---

## 3. First-Person & ArchViz Interiors

### Eye-Level Camera, Pointer Lock & Axis-Separated Wall Sliding

True human eye height is **`1.65 m`** (standing interior range `1.55–1.70 m`) with `35°–46°` vFOV
(`≈ 28–38 mm` eq.; **`38°` / `≈ 35 mm`** is the standard balanced interior walkthrough default).
Separate X and Z collision sweeps so walking diagonally into a wall slides smoothly instead of
snagging:

```ts
import * as THREE from 'three/webgpu';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

export interface WallBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function createFirstPersonWalker(
  camera: THREE.PerspectiveCamera,
  dom: HTMLElement,
  walls: WallBox[],
  opts = { eyeHeight: 1.65, radius: 0.35, speed: 3.2 },
) {
  const controls = new PointerLockControls(camera, dom);
  const onClick = () => controls.lock();
  dom.addEventListener('click', onClick);
  const keys = new Set<string>();
  const onDown = (e: KeyboardEvent) => keys.add(e.code);
  const onUp = (e: KeyboardEvent) => keys.delete(e.code);
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);

  camera.position.y = opts.eyeHeight;
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();

  const blocked = (x: number, z: number) =>
    walls.some(
      (b) =>
        x + opts.radius > b.minX &&
        x - opts.radius < b.maxX &&
        z + opts.radius > b.minZ &&
        z - opts.radius < b.maxZ,
    );

  const update = (dt: number) => {
    const fwd =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const strafe =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    if (!fwd && !strafe) return;
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    right.crossVectors(forward, camera.up).normalize();
    move.set(0, 0, 0).addScaledVector(forward, fwd).addScaledVector(right, strafe).normalize();
    const step = opts.speed * Math.min(dt, 0.1);
    const nx = camera.position.x + move.x * step;
    if (!blocked(nx, camera.position.z)) camera.position.x = nx;
    const nz = camera.position.z + move.z * step;
    if (!blocked(camera.position.x, nz)) camera.position.z = nz;
    camera.position.y = opts.eyeHeight;
  };

  const dispose = () => {
    dom.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onDown);
    window.removeEventListener('keyup', onUp);
    controls.dispose();
  };
  return { controls, update, dispose };
}
```

> Always pair `PointerLockControls` with a non-locked drag-look fallback (for touch/trackpad users)
> and deterministic named viewpoints via the Stage Protocol `call('setShot', n)` (default
> `window.__STAGE__`) for Visual QA.

### Baked `lightMap` (`UV2` / `channel = 1`) & `LightProbe`

Real-time interiors die without bounced indirect illumination:

- Bake indirect irradiance in Blender Cycles onto **non-overlapping `UV2` (`TEXCOORD_1`)** (never
  share tiled `UV0`).
- Explicitly set **`lightMap.channel = 1`** in Three.js (`Texture.channel` defaults to `0`), and
  keep `lightMap.colorSpace = THREE.SRGBColorSpace` (for 8-bit sRGB WebP/PNG) or
  `THREE.NoColorSpace` (for linear HDR KTX2; treat `.exr` strictly as a Cycles baking/authoring
  intermediate and transcode runtime lightmaps to WebP/KTX2 per `check_glb_budget.py`).
- Add a **`LightProbe`** (`LightProbeGenerator.fromCubeTexture(roomCubeTex)` from
  `three/addons/lights/LightProbeGenerator.js`) so dynamic movable objects (chairs, sculptures,
  doors) receive matching directional room bounce without needing static lightmaps.
- **Asset budget note:** multi-room lightmapped ArchViz scenes legitimately require **`8–15 MB`**
  (see `vitrine-blender` tiered budgets); reuse tiled PBR surface sets and pack lightmaps with KTX2
  UASTC or WebP.

---

## 4. Luxury Products & Hero Mechanicals

### Brushed Anisotropic Metal (`anisotropyNode` `vec2` contract in `three@0.187.0`)

In `three@0.187.0`, `MeshPhysicalNodeMaterial.anisotropyNode` takes a **`vec2`** in tangent space
whose **direction** is the brush orientation and **length (`[0, 1]`)** is anisotropy strength.
Always call `geometry.computeTangents()` on geometries using anisotropy.

```ts
import * as THREE from 'three/webgpu';
import { float, normalize, uv, vec2 } from 'three/tsl';

// Radial sunburst watch dial (tangent brush circles around UV center 0.5, 0.5)
const dialMat = new THREE.MeshPhysicalNodeMaterial({
  color: '#1b2b44',
  metalness: 0.92,
  roughness: 0.24,
});
const radial = normalize(uv().sub(vec2(0.5, 0.5)).add(vec2(1e-5, 0)));
// Tangent vector perpendicular to radius -> circular lathe/sunburst highlight sweep
dialMat.anisotropyNode = vec2(radial.y.negate(), radial.x).mul(float(0.85));

// Linear brushed titanium watch case lug
const caseMat = new THREE.MeshPhysicalNodeMaterial({
  color: '#c9ccd1',
  metalness: 0.96,
  roughness: 0.22,
});
caseMat.anisotropyNode = vec2(1, 0).mul(float(0.75));
```

### Thin-Film AR Iridescence & Sapphire Crystal Dispersion

Use `iridescenceThicknessMinimum` and `iridescenceThicknessMaximum` (note:
`iridescenceThicknessRange` is deprecated in `three@0.187.0`):

```ts
const sapphireMat = new THREE.MeshPhysicalNodeMaterial({
  color: '#ffffff',
  transmission: 1.0,
  ior: 1.77, // real corundum / synthetic sapphire crystal
  thickness: 0.0025, // 2.5 mm watch crystal thickness
  roughness: 0.015,
  dispersion: 0.018, // subtle prismatic edge dispersion (avoid rainbow overkill)
  iridescence: 0.35, // anti-reflective (AR) lens coating glint
  iridescenceIOR: 1.38, // MgF2 thin-film coating
  iridescenceThicknessMinimum: 110, // nm -> crisp blue-violet AR reflection
  iridescenceThicknessMaximum: 160,
});
```

### Exploded-View, Compound Gear Trains, Escapement Tick & Tourbillon Cage

Never integrate gears independently with `+= omega * dt` (rounding drift makes teeth interpenetrate
across long loops). Derive every wheel from **one master phase** using pre-multiplied compound train
ratios (`ratio = Π(-z_driver / z_driven)` along the shaft chain), step mechanical escapements at
discrete beats (e.g. **28,800 vph = 8 Hz** with a crisp lock/impulse ease), and superpose the
**1 rpm tourbillon carrier** onto epicyclic escapement wheels mounted inside the cage:

```ts
export interface GearSpec {
  mesh: THREE.Object3D;
  /** Signed cumulative ratio from master shaft (pre-multiplied across compound stages). */
  ratio: number;
  phaseRad?: number;
}
export interface ExplodePart {
  mesh: THREE.Object3D;
  restY: number;
  liftM: number;
  t0: number;
  t1: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-5, b - a)));
  return t * t * (3 - 2 * t);
};

export function stepWatchMovement(
  elapsed: number,
  explodeFactor: number, // 0 = assembled, 1 = exploded
  gears: GearSpec[],
  parts: ExplodePart[],
  tourbillon?: {
    cage: THREE.Object3D; // 1 rpm carrier (child-mounted escapeWheel & balanceWheel)
    balanceWheel: THREE.Object3D; // 4 Hz sinusoidal oscillation (28,800 vph = 8 half-beats/s)
    escapeWheel: THREE.Object3D; // epicyclic wheel parented inside cage
    fixedFourthTeeth: number; // stationary fourth wheel teeth (e.g. 96 for 16:1 @ 28,800 vph)
    escapePinionTeeth: number; // escape pinion teeth (e.g. 6 -> 16 rev/min on 15-tooth wheel)
  },
) {
  // 28,800 vph = 8 Hz discrete impulse beats (short 22% mechanical advance, 78% lock rest)
  const beatHz = 8;
  const rawBeat = elapsed * beatHz;
  const steppedBeat = Math.floor(rawBeat) + smooth(0, 0.22, rawBeat - Math.floor(rawBeat));
  const secondsAngle = -(steppedBeat / (beatHz * 60)) * Math.PI * 2; // stepped 1 rpm master phase

  for (const g of gears) {
    g.mesh.rotation.z = secondsAngle * g.ratio + (g.phaseRad ?? 0);
  }

  if (tourbillon) {
    // 1 rpm tourbillon cage steps on the escapement beats; balance wheel oscillates continuously
    tourbillon.cage.rotation.z = secondsAngle;
    tourbillon.balanceWheel.rotation.z = Math.sin(elapsed * Math.PI * 8) * (Math.PI * 1.5);
    // Willis epicyclic relation (fixed sun = 4th wheel, parent = cage):
    // local rotation inside cage = cageAngle * (Z_fixed / Z_pinion) -> world = cage * (1 + ratio)
    tourbillon.escapeWheel.rotation.z =
      secondsAngle * (tourbillon.fixedFourthTeeth / tourbillon.escapePinionTeeth);
  }

  for (const p of parts) {
    p.mesh.position.y = p.restY + p.liftM * smooth(p.t0, p.t1, explodeFactor);
  }
}
```

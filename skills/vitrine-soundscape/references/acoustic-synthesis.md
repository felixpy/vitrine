# Acoustic Synthesis & Hybrid Routing Recipes

Copy-ready Web Audio code written against `BaseAudioContext` so live playback and offline
`OfflineAudioContext` mastering produce the same mix.

## Contents

1. Seeded PRNG, envelopes & shared `buildMasterChain`
2. Seamless 12 s noise beds (white / pink / brown)
3. Space-calibrated stereo impulse response (`outdoorIR`)
4. Irrational-ratio chaotic modulation (wind, rain, water, fire)
5. Physical foley, biophony & anthropophony recipes
6. Spatialization, Firefox listener fallback, air absorption & occlusion
7. `SoundscapeController` & hybrid external clip/stream layer
8. Offline render, WAV export & FFmpeg `ebur128` mastering

---

## 1. Seeded PRNG, envelopes & shared `buildMasterChain`

```ts
export type Rng = () => number; // [0, 1)
export const PHI = (1 + Math.sqrt(5)) / 2;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const jitter = (rng: Rng, v: number, pct: number) => v * (1 + (rng() * 2 - 1) * pct);

/** One-shot envelope: floor 0.0001 -> peak -> exponential decay to 0.0001. */
export function envelope(
  ctx: BaseAudioContext,
  t: number,
  peak: number,
  attack: number,
  decay: number,
) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

/** tanh soft-clip curve for heavy impacts and thunder. */
export function softClipCurve(drive = 2.6, n = 512) {
  const c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) c[i] = Math.tanh(((i * 2) / (n - 1) - 1) * drive);
  return c;
}

export interface MasterChain {
  bus: DynamicsCompressorNode;
  verb: ConvolverNode;
  trim: GainNode;
  master: GainNode;
  dispose: () => void;
}

// Exact W3C hard-knee (knee = 0) auto makeup gain in dB: -0.6 * threshold * (1 - 1 / ratio).
function hardKneeAutoMakeupDb(threshold: number, ratio: number): number {
  return -0.6 * (threshold * (1 - 1 / ratio));
}

/**
 * Shared live + offline master bus:
 * glue (-14 dB, knee 18, ratio 3.2) -> air high-shelf (-4.5 dB @ 6.2 kHz)
 * -> peakProtect (-1.5 dB, knee 0, ratio 20) -> trim (~-2.5 dB / 0.75) -> master -> destination.
 * See SKILL.md §3 for W3C DynamicsCompressorNode auto-makeup compensation details.
 */
export function buildMasterChain(
  ctx: BaseAudioContext,
  opts: { initialGain?: number; reverbReturn?: number; ir?: IROptions; rng?: Rng } = {},
): MasterChain {
  const bus = new DynamicsCompressorNode(ctx, {
    threshold: -14,
    knee: 18,
    ratio: 3.2,
    attack: 0.008,
    release: 0.22,
  });
  const shelf = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 6200, gain: -4.5 });
  const peakProtect = new DynamicsCompressorNode(ctx, {
    threshold: -1.5,
    knee: 0,
    ratio: 20,
    attack: 0.001,
    release: 0.05,
  });
  const trimDb = -(hardKneeAutoMakeupDb(-1.5, 20) + 1.65); // +0.86 dB makeup + 1.65 dB margin
  const trim = new GainNode(ctx, { gain: Math.pow(10, trimDb / 20) }); // ≈ 0.75
  const master = new GainNode(ctx, { gain: opts.initialGain ?? 0.7 });
  const verb = new ConvolverNode(ctx, { buffer: outdoorIR(ctx, opts.ir, opts.rng) });
  const verbReturn = new GainNode(ctx, { gain: opts.reverbReturn ?? 0.22 });

  bus.connect(shelf).connect(peakProtect).connect(trim).connect(master).connect(ctx.destination);
  verb.connect(verbReturn).connect(bus);

  return {
    bus,
    verb,
    trim,
    master,
    dispose: () => {
      for (const node of [verb, verbReturn, bus, shelf, peakProtect, trim, master]) {
        try {
          node.disconnect();
        } catch {}
      }
    },
  };
}
```

Pass `rng` everywhere a render must be reproducible; use `Math.random` only in live-only paths.

---

## 2. Seamless 12 s noise beds

12 s loops + random start offsets + modulation eliminate audible periodicity; equal-power
(`sin`/`cos`) tail-to-head crossfade prevents the `≈ 3 dB` linear-fade dip on uncorrelated noise.

```ts
export type NoiseColor = 'white' | 'pink' | 'brown';

export function seamlessNoise(
  ctx: BaseAudioContext,
  color: NoiseColor,
  seconds = 12,
  rng: Rng = Math.random,
) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const fade = Math.min(Math.floor(sr * 0.6), Math.floor(len * 0.15));
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(len + fade);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0,
      brown = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = rng() * 2 - 1;
      if (color === 'white') raw[i] = w * 0.55;
      else if (color === 'pink') {
        // Paul Kellet's refined pink filter (-3 dB/oct, ±0.05 dB above 9 Hz)
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.075;
        b6 = w * 0.115926;
      } else {
        brown = (brown + 0.018 * w) / 1.018; // leaky integrator: -6 dB/oct, zero DC drift
        raw[i] = brown * 2.6;
      }
    }
    const out = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      if (i < fade) {
        const t = (i / fade) * Math.PI * 0.5;
        out[i] = raw[i] * Math.sin(t) + raw[len + i] * Math.cos(t);
      } else out[i] = raw[i];
    }
  }
  return buf;
}
```

| Color | Spectrum    | Use                                                   |
| ----- | ----------- | ----------------------------------------------------- |
| White | flat        | Sprays, sizzles, short transients (always band-limit) |
| Pink  | `−3 dB/oct` | Rain sheets, leaves, surf, mid-band textures          |
| Brown | `−6 dB/oct` | Wind body, river current, distant traffic, rumble     |

---

## 3. Space-calibrated stereo impulse response (`outdoorIR`)

Keep buffer `seconds >= 1.1–1.2× RT60` (`RT60 ≈ 6.91 / k`) so the tail drops below `−60 dB` before
the `(1 − i / len)` end-taper closes the buffer. Fresh snow and open fields are the driest spaces.

```ts
export interface IROptions {
  seconds?: number;
  decay?: number; // k in exp(-k * t); RT60 ≈ 6.91 / k
  preDelay?: number; // seconds
  damping?: number; // < 1 absorbs more highs (e.g. 0.60 for snow)
}

export function outdoorIR(ctx: BaseAudioContext, opts: IROptions = {}, rng: Rng = Math.random) {
  const seconds = opts.seconds ?? 1.0;
  const k = opts.decay ?? 5.5;
  const preDelay = Math.max(0.002, opts.preDelay ?? 0.015);
  const damping = opts.damping ?? 1.0;
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp1 = 0,
      lp2 = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const pre = Math.min(1, t / preDelay);
      const decay = Math.exp(-t * k) * (1 - i / len);
      const n = (rng() * 2 - 1) * pre * decay;
      const alpha = Math.min(0.9, (0.04 + 0.24 * Math.exp(-t * 2.6)) * damping);
      lp1 += (n - lp1) * alpha;
      lp2 += (lp1 - lp2) * alpha * 0.85;
      d[i] = lp2 * 1.4;
    }
  }
  return ir;
}
```

| Space                    | Target RT60   | Buffer length | Decay `k`  | Pre-delay  | Damping | Return gain |
| ------------------------ | ------------- | ------------- | ---------- | ---------- | ------- | ----------- |
| Fresh snow (driest)      | `0.15–0.30 s` | `0.25–0.40 s` | `23–46`    | `4–8 ms`   | `0.60`  | `0.05–0.10` |
| Open field               | `0.25–0.50 s` | `0.40–0.65 s` | `14–28`    | `8–15 ms`  | `0.80`  | `0.08–0.15` |
| Forest                   | `0.8–1.4 s`   | `1.0–1.7 s`   | `5.0–8.6`  | `15–25 ms` | `0.70`  | `0.18–0.28` |
| Stone courtyard / street | `1.2–2.2 s`   | `1.5–2.6 s`   | `3.1–5.8`  | `15–30 ms` | `1.00`  | `0.30–0.42` |
| Canyon / quarry          | `2.2–4.0 s`   | `2.6–4.8 s`   | `1.7–3.1`  | `40–80 ms` | `0.95`  | `0.40–0.55` |
| Cave / vaulted hall      | `3.0–6.0 s`   | `3.6–7.0 s`   | `1.15–2.3` | `20–40 ms` | `0.90`  | `0.45–0.65` |
| Small room               | `0.3–0.7 s`   | `0.45–0.85 s` | `10–23`    | `3–8 ms`   | `0.85`  | `0.20–0.30` |

---

## 4. Irrational-ratio chaotic modulation

Derive LFO frequencies from irrational ratios (`f₀`, `f₀ · √2`, `f₀ · φ`) so filter motion never
realigns into an audible loop (or verify `LCM(1/f₁, 1/f₂) > 300 s`).

```ts
export function chaoticNoise(
  ctx: BaseAudioContext,
  buf: AudioBuffer,
  dest: AudioNode,
  opts: { type: BiquadFilterType; hz: number; q: number; gain: number; mods: [number, number][] },
  rng: Rng = Math.random,
) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = opts.type;
  f.frequency.value = opts.hz;
  f.Q.value = opts.q;
  const g = ctx.createGain();
  g.gain.value = opts.gain;
  src.connect(f).connect(g).connect(dest);
  const lfos = opts.mods.map(([rate, depth]) => {
    const o = ctx.createOscillator();
    const d = ctx.createGain();
    o.frequency.value = rate;
    d.gain.value = depth;
    o.connect(d).connect(f.frequency);
    o.start();
    return [o, d] as const;
  });
  src.start(ctx.currentTime, rng() * (buf.duration - 0.5));
  return () => {
    for (const [o, d] of lfos) {
      try {
        o.stop();
      } catch {}
      o.disconnect();
      d.disconnect();
    }
    try {
      src.stop();
    } catch {}
    src.disconnect();
    f.disconnect();
    g.disconnect();
  };
}
```

| Bed        | Layers (`color, type, Hz, Q, gain, [rate Hz, depth Hz]…` using `√2` & `φ`)                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Cold wind  | brown lp 180 0.55 0.72 `[0.065,38][0.065·φ,22]` · pink bp 340 0.72 0.34 `[0.088,95][0.088·√2,52]` · pink hp 2400 0.5 0.045 `[0.071,380]` |
| Dry breeze | brown lp 210 0.6 0.52 `[0.073,45][0.073·φ,25]` · pink bp 920 0.85 0.24 `[0.11,260][0.11·√2,140]`                                         |
| Rain       | brown lp 420 0.6 0.48 `[0.083,60]` · pink bp 1650 0.42 0.42 `[0.113,210][0.113·φ,110]` + droplets (§5)                                   |
| River      | brown lp 210 0.65 0.56 `[0.097,36][0.097·√2,22]` + laps every 1.6–4.2 s (bandpass glide 360→720→280 Hz over 0.72 s)                      |
| Surf       | brown lp 300 0.5 0.6, gain LFOs `0.08` & `0.08·√2` Hz depth 0.22 (9–14 s swells) · pink hp 1800 on crests                                |
| Fire bed   | brown lp 380 0.7 0.5 `[0.21,60][0.21·φ,35]` + crackle (§5)                                                                               |

Stochastic events: uniform `min + rng() · (max − min)` or Poisson `−ln(1 − rng()) / rate` (natural
clustering); track every timeout ID for disposal.

---

## 5. Physical foley, biophony & anthropophony recipes

All one-shot recipes take `(ctx, out, t, energy, rng)`, guard `energy <= 0`, route into a panned
output with reverb send, and disconnect every allocated node in `onended`.

**Water drop / splash (Minnaert resonance):** entrained air bubble rings at `f ≈ 3.26 / r` Hz (`r`
in meters: `1 mm → 3.26 kHz`, `3 mm → 1.09 kHz`) and glides upward as it rises. Splash = 1 pink
bandpass burst (`800–2500 Hz`, `80–150 ms`) + 3–12 drops over `50–300 ms`.

```ts
export function drop(ctx: BaseAudioContext, out: AudioNode, t: number, energy: number, rng: Rng) {
  if (energy <= 0) return;
  const r = 0.0008 + rng() * 0.0025; // 0.8–3.3 mm
  const f = 3.26 / r;
  const decay = 0.05 + r * 20;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * (1.3 + rng() * 0.6), t + 0.06);
  const env = envelope(ctx, t, 0.25 * energy, 0.001, decay);
  o.connect(env).connect(out);
  o.onended = () => {
    o.disconnect();
    env.disconnect();
  };
  o.start(t);
  o.stop(t + decay + 0.02);
}
```

- **Footsteps:** heel then toe `40–90 ms` apart. Gravel: 6–12 white grains (`2–8 ms`, bp `1.5–5 kHz`,
  Q `1.5–3`) over `80–140 ms`. Snow: brown lp `900–1400 Hz` (`120–200 ms`) + 3–6 squeak grains
  (bp `600–1200 Hz`, Q 6). Wood floor: thump (lp `180 Hz`, `30 ms`) + board bp `220–400 Hz` (Q 8, `120 ms`).
- **Wood creak (stick-slip):** `20–120 Hz` impulse train (`±30%` jitter) into 2–3 resonant bandpass
  filters (`300–900 Hz`, Q `8–20`), gliding rate/cutoff with force for `0.3–1.2 s`.
- **Fire crackle:** bed (§4) + Poisson snaps `3–12 /s` (`2–8 ms` white, hp `2–6 kHz`, peak
  `0.05–0.2`) + pops `1–2 /s` (lp `300 Hz`, `20–40 ms`). Ember bursts: 5–20 snaps in `150 ms`.
- **Thunder / impact:** delay `d / 343` s; lp cutoff drops with distance (`~8 kHz` @ 100 m, `~1 kHz`
  @ 1 km, `~300 Hz` @ 3 km). White burst → `WaveShaper(softClipCurve(2.6))` → lp `2 kHz → 120 Hz`
  over `1–3 s` + brown rumble (lp `90–160 Hz`, `0.5–3 Hz` flutter).
- **Wingbeats:** bp `200–600 Hz` (Q 1.2) `40–80 ms` noise bursts: large birds `2–4 Hz`, pigeons
  `5–8 Hz`, songbirds `12–20 Hz`, insects `100–600 Hz` (AM noise).
- **Modal glass / bell / ceramic:** sum decaying sines at inharmonic mode ratios (`τ_k ≈ τ₁ / ratio_k^0.7`,
  per-hit detune `±0.5%`):

| Resonator             | Mode ratios                                           | `τ₁`         |
| --------------------- | ----------------------------------------------------- | ------------ |
| Free bar (chime, rod) | `1, 2.756, 5.404, 8.933`                              | `1.5–4 s`    |
| Tuned bell            | `0.5, 1, 1.183, 1.506, 2, 2.514, 2.662, 3.011, 4.166` | `3–8 s`      |
| Wine glass            | `1, 2.32, 4.25, 6.63`                                 | `1–2.5 s`    |
| Ceramic / clay pot    | `1, 1.58, 2.24, 2.92` (heavily damped)                | `0.05–0.2 s` |

- **Biophony:** FM birdsong (`birdNote` below, 2–5 syllables `80–200 ms` apart, pause `2–12 s`);
  crickets (`4.0–4.8 kHz` sine AM'd at `35–55 Hz`, 3–4 pulses per `120–200 ms` chirp); frogs
  (`80–220 Hz` sawtooth through two parallel bp formants `500–900 Hz` & `1.4–2.2 kHz`, Q `6–12`).
- **Anthropophony:** sodium/fluorescent `ballastHum` below (`2 × mains` = `100/120 Hz` + harmonics);
  distant traffic (brown lp `220–380 Hz` + irrational LFOs + `350 → 180 Hz` Doppler sweeps); HVAC
  (brown lp `140 Hz` + mains hum + pink airflow bp `500–1200 Hz`).

```ts
export function birdNote(ctx: BaseAudioContext, out: AudioNode, t: number, gain: number, rng: Rng) {
  if (gain <= 0) return;
  const f0 = 2400 + rng() * 2400;
  const dur = 0.07 + rng() * 0.1;
  const car = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const depth = ctx.createGain();
  car.frequency.setValueAtTime(f0, t);
  car.frequency.exponentialRampToValueAtTime(f0 * (0.75 + rng() * 0.65), t + dur);
  mod.frequency.value = 18 + rng() * 65;
  depth.gain.value = 80 + rng() * 260;
  const env = envelope(ctx, t, gain, 0.008, dur);
  mod.connect(depth).connect(car.frequency);
  car.connect(env).connect(out);
  car.onended = () => {
    car.disconnect();
    mod.disconnect();
    depth.disconnect();
    env.disconnect();
  };
  mod.start(t);
  car.start(t);
  mod.stop(t + dur + 0.03);
  car.stop(t + dur + 0.03);
}

export function ballastHum(ctx: BaseAudioContext, dest: AudioNode, mainsHz: 50 | 60 = 60) {
  const base = mainsHz * 2;
  const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 420, Q: 0.9 });
  const g = new GainNode(ctx, { gain: 0.04 });
  bp.connect(g).connect(dest);
  const oscs = [1, 2, 3, 4].map((h, i) => {
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: base * h });
    const hg = new GainNode(ctx, { gain: Math.pow(0.5, i) });
    o.connect(hg).connect(bp);
    o.start();
    return [o, hg] as const;
  });
  return () => {
    for (const [o, hg] of oscs) {
      try {
        o.stop();
      } catch {}
      o.disconnect();
      hg.disconnect();
    }
    bp.disconnect();
    g.disconnect();
  };
}
```

---

## 6. Spatialization, Firefox listener fallback, air absorption & occlusion

Throttle listener, occlusion, and view-angle crossfades to **`<= 20 Hz`** (dirty-checked) with
`τ = 0.05–0.10 s`; cap simultaneous HRTF `PannerNode`s at `<= 8` and use `StereoPannerNode` for
granular textures. Prefer `distanceModel: 'inverse'` (or `'exponential'` for quiet small sources;
avoid `'linear'` hard cutoffs).

```ts
type V3 = { x: number; y: number; z: number };

export function pointSource(ctx: AudioContext, size: number) {
  return new PannerNode(ctx, {
    panningModel: 'HRTF',
    distanceModel: 'inverse',
    refDistance: Math.max(1, size),
    rolloffFactor: 1,
    maxDistance: 500,
  });
}

/** Syncs AudioListener to camera; falls back to legacy methods when positionX is absent (Firefox). */
export function syncListener(ctx: AudioContext, cam: { position: V3; forward: V3; up: V3 }) {
  const l = ctx.listener,
    t = ctx.currentTime,
    k = 0.05;
  if (l.positionX) {
    l.positionX.setTargetAtTime(cam.position.x, t, k);
    l.positionY.setTargetAtTime(cam.position.y, t, k);
    l.positionZ.setTargetAtTime(cam.position.z, t, k);
    l.forwardX.setTargetAtTime(cam.forward.x, t, k);
    l.forwardY.setTargetAtTime(cam.forward.y, t, k);
    l.forwardZ.setTargetAtTime(cam.forward.z, t, k);
    l.upX.setTargetAtTime(cam.up.x, t, k);
    l.upY.setTargetAtTime(cam.up.y, t, k);
    l.upZ.setTargetAtTime(cam.up.z, t, k);
  } else {
    l.setPosition(cam.position.x, cam.position.y, cam.position.z);
    l.setOrientation(cam.forward.x, cam.forward.y, cam.forward.z, cam.up.x, cam.up.y, cam.up.z);
  }
}

/**
 * Per-source distance air absorption + obstacle occlusion low-pass.
 * Route: source -> lpFilter -> panner -> directGain -> bus (and panner -> sendGain -> verb).
 */
export function applyAirAndOcclusion(
  ctx: AudioContext,
  lp: BiquadFilterNode,
  directGain: GainNode,
  sendGain: GainNode,
  distanceM: number,
  occluded: boolean,
  opts: { baseGain?: number; baseSend?: number; dAir?: number; occludedHz?: number } = {},
) {
  const t = ctx.currentTime,
    k = 0.06;
  const airHz = Math.max(350, Math.min(20000, 20000 * Math.exp(-distanceM / (opts.dAir ?? 450))));
  const targetHz = occluded ? Math.min(airHz, opts.occludedHz ?? 650) : airHz;
  const baseGain = opts.baseGain ?? 1.0;
  const baseSend = opts.baseSend ?? 0.22;
  lp.frequency.cancelScheduledValues(t);
  lp.frequency.setTargetAtTime(targetHz, t, k);
  directGain.gain.cancelScheduledValues(t);
  directGain.gain.setTargetAtTime(occluded ? baseGain * 0.35 : baseGain, t, k);
  sendGain.gain.cancelScheduledValues(t);
  sendGain.gain.setTargetAtTime(occluded ? Math.min(0.6, baseSend * 1.35) : baseSend, t, k);
}
```

Equal-power view-angle crossfade (e.g. facing water vs. trees):
`const x = clamp((1 - dot(camForward, toSourceA)) / 2, 0, 1);` →
`gainA = baseA * cos(x * π / 2)`, `gainB = baseB * sin(x * π / 2)`.

---

## 7. `SoundscapeController` & hybrid external clip/stream layer

```ts
type LayerFactory = (
  ctx: BaseAudioContext,
  dest: AudioNode,
  noise: (c: NoiseColor) => AudioBuffer,
) => () => void;

export class SoundscapeController {
  private ctx: AudioContext | null = null;
  private chain: MasterChain | null = null;
  private noise = new Map<NoiseColor, AudioBuffer>();
  private specs = new Map<string, { make: LayerFactory; gain: number }>();
  private live = new Map<string, { gain: GainNode; stop: () => void }>();
  private timers = new Set<number>();
  private disposed = false;
  muted = true;
  volume = 0.7;

  constructor(private readonly masterOpts: { reverbReturn?: number; ir?: IROptions } = {}) {}

  addLayer(id: string, make: LayerFactory, gain = 0.35) {
    if (this.disposed) return;
    this.removeLayer(id);
    this.specs.set(id, { make, gain });
    if (this.ctx?.state === 'running') this.start(id);
  }

  removeLayer(id: string) {
    this.specs.delete(id);
    const l = this.live.get(id);
    if (!l || !this.ctx) return;
    const now = this.ctx.currentTime;
    l.gain.gain.cancelScheduledValues(now);
    l.gain.gain.setTargetAtTime(0.0001, now, 0.05);
    this.later(() => {
      l.stop();
      l.gain.disconnect();
    }, 300);
    this.live.delete(id);
  }

  setLayerGain(id: string, g: number, ramp = 0.2) {
    const spec = this.specs.get(id);
    if (spec) spec.gain = g; // preserve updates made before unlock
    const l = this.live.get(id);
    if (!l || !this.ctx) return;
    const now = this.ctx.currentTime;
    l.gain.gain.cancelScheduledValues(now);
    l.gain.gain.setTargetAtTime(Math.max(0.0001, g), now, Math.max(0.02, ramp / 3));
  }

  /** Call from a user-gesture handler (synchronous ctx.resume() before await for iOS). */
  async unlock(): Promise<boolean> {
    if (this.disposed) return false;
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      void ctx.resume();
      this.chain = buildMasterChain(ctx, { initialGain: 0.0001, ...this.masterOpts });
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (this.disposed || !this.ctx) return false;
    for (const id of this.specs.keys()) if (!this.live.has(id)) this.start(id);
    return this.ctx.state === 'running';
  }

  async setMuted(m: boolean) {
    if (this.disposed) return;
    if (!m && !(await this.unlock())) return;
    if (this.disposed || !this.ctx || !this.chain) return;
    this.muted = m;
    const now = this.ctx.currentTime;
    this.chain.master.gain.cancelScheduledValues(now);
    this.chain.master.gain.setTargetAtTime(m ? 0.0001 : this.volume, now, m ? 0.08 : 0.16);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of this.timers) clearTimeout(id);
    for (const l of this.live.values()) {
      l.stop();
      l.gain.disconnect();
    }
    this.chain?.dispose();
    this.timers.clear();
    this.live.clear();
    this.specs.clear();
    this.noise.clear();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.chain = null;
  }

  private start(id: string) {
    const spec = this.specs.get(id);
    if (!spec || !this.ctx || !this.chain) return;
    const now = this.ctx.currentTime;
    const gain = new GainNode(this.ctx, { gain: 0.0001 });
    gain.gain.setTargetAtTime(Math.max(0.0001, spec.gain), now, 0.08);
    const send = new GainNode(this.ctx, { gain: 0.22 });
    gain.connect(this.chain.bus);
    gain.connect(send).connect(this.chain.verb);
    const stop = spec.make(this.ctx, gain, (c) => this.noiseBuf(c));
    this.live.set(id, {
      gain,
      stop: () => {
        stop();
        send.disconnect();
      },
    });
  }

  private noiseBuf(c: NoiseColor) {
    if (!this.noise.has(c)) this.noise.set(c, seamlessNoise(this.ctx!, c));
    return this.noise.get(c)!;
  }

  private later(fn: () => void, ms: number) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
  }
}
```

### Routing an optional external audio clip or live HTTPS stream

Attach external audio as a regular `LayerFactory` so it automatically shares the master bus, reverb
send, mute ramps, and disposal — with graceful silent/procedural fallback on offline/CORS errors:

```ts
export function mediaStreamLayer(
  url: string,
  opts: { loop?: boolean; bandpassHz?: number; onFallback?: () => void } = {},
): LayerFactory {
  return (ctx, dest) => {
    if (!(ctx instanceof AudioContext)) return () => {}; // skip live network streams in OfflineAudioContext
    const el = new Audio();
    el.crossOrigin = 'anonymous';
    el.loop = opts.loop ?? false;
    el.preload = 'none';
    el.src = url;
    const src = ctx.createMediaElementSource(el);
    let tail: AudioNode = src;
    let filter: BiquadFilterNode | null = null;
    if (opts.bandpassHz) {
      filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: opts.bandpassHz, Q: 0.9 });
      src.connect(filter);
      tail = filter;
    }
    tail.connect(dest);
    const onError = () => opts.onFallback?.();
    el.addEventListener('error', onError);
    void el.play().catch(onError);
    return () => {
      el.removeEventListener('error', onError);
      el.pause();
      el.removeAttribute('src');
      el.load();
      src.disconnect();
      filter?.disconnect();
    };
  };
}
```

---

## 8. Offline render, WAV export & FFmpeg `ebur128` mastering

Precompute stochastic event times with `rng` and schedule via `start(t)` (never `setTimeout`).

```ts
export async function renderSoundtrack(
  seconds: number,
  seed: number,
  build: (ctx: OfflineAudioContext, chain: MasterChain, rng: Rng) => void,
  masterOpts: { initialGain?: number; reverbReturn?: number; ir?: IROptions } = {},
): Promise<Blob> {
  const ctx = new OfflineAudioContext(2, Math.ceil(48000 * seconds), 48000);
  const rng = mulberry32(seed);
  const chain = buildMasterChain(ctx, { initialGain: 0.7, ...masterOpts, rng });
  build(ctx, chain, rng);
  const rendered = await ctx.startRendering();
  chain.dispose();
  return toWav(rendered);
}

export function toWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels,
    n = buf.length,
    bytes = n * ch * 2;
  const v = new DataView(new ArrayBuffer(44 + bytes));
  const s = (o: number, str: string) =>
    [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF');
  v.setUint32(4, 36 + bytes, true);
  s(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  s(36, 'data');
  v.setUint32(40, bytes, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  for (let i = 0, o = 44; i < n; i++)
    for (let c = 0; c < ch; c++, o += 2) {
      const x = Math.max(-1, Math.min(1, data[c][i]));
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
  return new Blob([v.buffer], { type: 'audio/wav' });
}
```

Enforce **`<= −1.0 dBTP`** true-peak compliance in FFmpeg before muxing and verify with `ebur128`
(target integrated loudness `−24 to −18 LUFS` for ambient beds, `−18 to −14 LUFS` for hero foley):

```bash
# Option A: transparent 4x-oversampled brickwall ceiling at -1.0 dBTP (level=false disables auto-boost)
ffmpeg -y -i mix.wav \
  -af "aresample=192000,alimiter=limit=-1.0dB:attack=1:release=50:level=false:asc=false,aresample=48000" \
  -c:a pcm_s16le mix-master.wav

# Option B: true two-pass linear EBU R128 loudness normalization + -1.0 dBTP ceiling
ffmpeg -i mix.wav -af "loudnorm=I=-18:TP=-1.0:LRA=11:print_format=json" -f null -
ffmpeg -y -i mix.wav \
  -af "loudnorm=I=-18:TP=-1.0:LRA=11:measured_I=<input_i>:measured_LRA=<input_lra>:measured_TP=<input_tp>:measured_thresh=<input_thresh>:offset=<target_offset>:linear=true" \
  -ar 48000 -c:a pcm_s16le mix-master.wav

# Audit integrated loudness and true peak (must report True peak <= -1.0 dBFS)
ffmpeg -i mix-master.wav -af ebur128=peak=true -f null -
```

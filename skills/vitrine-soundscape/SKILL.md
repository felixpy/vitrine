---
name: vitrine-soundscape
description: 'Hybrid diegetic Web Audio for browser 3D scenes: zero-asset physical synthesis, space-calibrated IR reverb, optional clips/streams, W3C compressor makeup trim, click-free ramps, and offline WAV mastering. Use when adding or fixing scene ambience or foley.'
---

# Hybrid Diegetic Soundscape

Make a 3D scene sound like a physical place (`excitation → resonator → space → listener`), never an
arcade menu. Pure oscillators skip that chain and read as "beep".

## 1. Hybrid Modality & Scope

- **Zero-asset physical synthesis (default):** wind, water, rain, fire, engines/rotors, hums,
  footsteps, splashes, and impacts continuously coupled to scene physics, velocity, or camera angle.
- **Optional external clips or live HTTPS streams:** diegetic radios, field recordings, or complex
  textures synthesis cannot match. Route through the same master bus (`AudioBufferSourceNode` or
  `MediaElementAudioSourceNode` with `crossOrigin = 'anonymous'`), honor default-muted unlock, and
  degrade cleanly to silence or procedural fallback if offline/CORS-blocked.
- **Scope note:** for music/stream `AnalyserNode` FFT driving 3D shaders or particles (plus offline
  FFT JSON for deterministic video), route to sibling skill `vitrine-threejs-webgpu` (specialized
  worlds & products reference).

## 2. Physical Replacements & Sound Causality

| Arcade habit                   | Physical replacement                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| Sine/square beep for an impact | `2–8 ms` filtered noise transient + resonant body (bandpass Q `4–20` or modal modes) |
| Short 1 s noise loop           | `12 s` equal-power crossfaded noise buffer, random start offset per source           |
| Static wind filter             | Cutoff modulated by 2–3 LFOs at irrational ratios (`f₀`, `f₀·√2`, `f₀·φ`)            |
| `setInterval` rain / same step | Stochastic scheduling; per-hit detune `±3–8%`, gain `±2 dB`, filter `±10%`           |
| Dry output / hard clip         | Space-calibrated stereo convolution IR send; `WaveShaperNode` tanh (`drive ≈ 2.6`)   |

**Causality:** trigger foley from the same event emitter as the visuals (`emit('splash', pos, energy)`),
never a drifting parallel timer. Scale gain `∝ √energy`, raise filter cutoff with velocity, lower
pitch with object size (`f ∝ 1/size`), and delay distant events by `d / 343` s. Beds track visible
state (wind matches sway; rain runs only while raining; ballast hum only under lit fixtures).

## 3. Master Bus & W3C Compressor Makeup Compensation

```text
sources (synth / clips / streams) → layer gain → panner ─┬──────────────────→ glue compressor
                                                         └→ send → convolver → verb return ─┘
glue (−14 dB, knee 18, ratio 3.2, 8 ms / 220 ms) → high-shelf −4.5 dB @ 6.2 kHz
  → peakProtect (−1.5 dB, knee 0, ratio 20, 1 ms / 50 ms) → trim (−2.5 dB ≈ 0.75) → master → dest
```

- One `AudioContext`, one shared `buildMasterChain(ctx)` used identically live and offline; layers
  never connect directly to `destination`. Cache noise buffers per color; keep voice budget `<= ~150`
  live nodes with voice stealing.
- **W3C `DynamicsCompressorNode` non-disableable auto makeup:** applies `(1 / fullRangeGain)^0.6`.
  On the soft-knee glue stage, `0 dBFS` sits inside the `18 dB` knee (`≈ +1.9 dB`). On the hard-knee
  peak stage (`−1.5 dB`, `ratio 20`), exact `+0.86 dB` makeup lifts `0 dBFS` to `≈ −0.57 dBFS`. Place
  calibrated `trim` (`−2.5 dB ≈ 0.75`, compensating `+0.86 dB` + `1.65 dB` transient margin) **before**
  `master` so `master = 1.0` stays under `−1 dBFS`.
- **Live vs. offline peak ceiling:** Web Audio's compressor (`1 ms` attack, no oversampling) is
  approximate live peak protection, not a brickwall true-peak limiter. Enforce **`<= −1.0 dBTP`** in
  offline FFmpeg mastering (`alimiter` / `loudnorm` + `ebur128`).

## 4. Autoplay Unlock, Click-Free Ramps & `<= 20 Hz` Throttling

- **Default-muted & iOS unlock:** start muted with one persistent toggle (`aria-pressed`, shortcut
  `M`) acting as the unlock gesture. Create `AudioContext` and call `ctx.resume()` **synchronously**
  inside the gesture handler **before any `await`**. Keep `unlock()` idempotent, check
  `if (disposed || !ctx) return false;` after `await`, and start pending layers registered pre-unlock
  (preserving pre-unlock `setLayerGain` updates). Suspend on `visibilitychange` when hidden; resume
  when visible (if unmuted) and from iOS `interrupted` state on the next gesture.
- **Click-free ramps:** never assign `.value` on a sounding `AudioParam` or `stop()` above floor.
  Always cancel and ramp toward `0.0001`:

```ts
const now = ctx.currentTime;
gain.gain.cancelScheduledValues(now);
gain.gain.setTargetAtTime(Math.max(0.0001, target), now, rampSeconds / 3); // ≈ 95% at 3τ
```

- Mute `0.0001` (`τ = 0.08 s`), unmute `volume` (`τ = 0.16 s`). New layers fade up from `0.0001`;
  removed layers ramp to `0.0001` before `stop()`. One-shots: `setValueAtTime(0.0001, t)` →
  `linearRampToValueAtTime(peak, t + attack)` → `exponentialRampToValueAtTime(0.0001, t + decay)`.
- **Throttle continuous param updates to `<= 20 Hz`** (dirty-checked against an epsilon, `τ = 0.05–0.10 s`)—never
  schedule `AudioParam` ramps on every 60–120 Hz render frame (prevents main-thread micro-stutter).

## 5. Loudness Hierarchy, Spatialization & Disposal

| Role                   | Level target                                    | Typical gain                       |
| ---------------------- | ----------------------------------------------- | ---------------------------------- |
| Ambient bed            | `−24 to −18 LUFS` steady (sum `<= 0.8` pre-bus) | `0.25–0.50` per layer              |
| Secondary texture      | `6–10 dB` under bed                             | `0.03–0.15`                        |
| Foley / diegetic clips | `6–12 dB` above bed, `<= −6 dBFS`               | `0.30–0.90 × energy`               |
| Hero event / Master    | Brief `−3 dBFS` soft-clipped; `< −1 dBFS` live  | glue + peakProtect + trim (`0.75`) |

- **Reverb return by space:** fresh snow `0.05–0.10` (driest), open field `0.08–0.15`, forest
  `0.18–0.28`, stone courtyard `0.30–0.42`, canyon/hall `0.40–0.65`.
- **Spatial & occlusion:** `StereoPannerNode` for granular beds; `PannerNode` (`HRTF`, `inverse`,
  `refDistance ≈ size`, `<= 8` active) for point sources; sync `AudioListener` with Firefox
  `setPosition`/`setOrientation` fallback. Air absorption: `fc(d) = clamp(20000·e^(−d/d_air), 350, 20000)`.
  Occluded raycast: drop cutoff (`450–900 Hz`), direct gain `−6 to −12 dB`, lift reverb send.
- **Strict unmount disposal:** set `disposed = true` first → `clearTimeout` all tracked timers →
  pause/detach `HTMLAudioElement` streams (`pause`, `removeAttribute('src')`, `load`) → `stop()` &
  `disconnect()` every source/LFO/layer/master node → clear maps/caches & remove listeners →
  `await ctx.close()`. Verify `3×` remounts clean.

## 6. Offline Deterministic Capture & References

Capture video muted, render audio offline via `OfflineAudioContext(2, Math.ceil(48000 * duration), 48000)`
using the same `buildMasterChain(ctx)`, seeded `mulberry32`, and context-agnostic `(ctx: BaseAudioContext, dest, t, rng)`
synths (mix static clips via `decodeAudioData`; omit live streams). Enforce `<= −1.0 dBTP` via FFmpeg
`alimiter`/`loudnorm`, audit with `ffmpeg -i mix-master.wav -af ebur128=peak=true -f null -`, and
mux (`-c:v copy -c:a aac -b:a 256k -ar 48000 -shortest`).

| Need                                                                                                                            | Read / Route to                    |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `buildMasterChain`, 12 s noise, `outdoorIR`, chaotic beds, foley/modal/biophony, spatial/occlusion, controller, WAV & `ebur128` | `references/acoustic-synthesis.md` |
| Audio-reactive FFT driving 3D shaders/particles (+ deterministic offline FFT JSON)                                              | `vitrine-threejs-webgpu`           |
| Muxing mastered WAV into 60 fps BT.709 video & verifying audio causality                                                        | `vitrine-visual-qa`                |

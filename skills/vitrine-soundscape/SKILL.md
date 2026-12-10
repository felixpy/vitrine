---
name: vitrine-soundscape
description: 'Hybrid diegetic audio for real-time 3D browser works with the Web Audio API — combining zero-asset physical acoustic synthesis (noise beds, space-calibrated convolution IR, irrational-ratio modulation, foley, biophony, anthropophony) with optional external audio clips or live HTTPS audio streams routed through one master bus. Covers sound-to-visual causality, autoplay unlock, default-muted UX, click-free ramps, <= 20 Hz param throttling, loudness hierarchy with W3C makeup-compensated peak protection, spatial panning/occlusion, strict disposal, and offline rendering for deterministic video. Use when: adding ambience, foley, or diegetic audio streams to a browser scene, fixing clicks/hiss/autoplay errors, building a SoundscapeController, or rendering a soundtrack to mux. Not for: DAW music composition, speech/TTS, native game-engine audio middleware, or audio-reactive FFT visualizers (use vitrine-threejs-webgpu).'
---

# Hybrid Diegetic Soundscape

Make a 3D scene sound like a real place, not a game menu. Real-world sound is energy exciting a
resonator inside a space (`excitation → resonator → space → listener`). Pure oscillators skip that
chain, which is why they read as "beep".

## Hybrid Diegetic Audio (Synthesis + Optional Clips / Streams)

Choose the cleanest source for each sonic role rather than forcing a dogmatic zero-file rule:

- **Zero-asset Web Audio synthesis (default for physical beds & reactive foley):** wind, water,
  rain, fire, mechanical hum, engines/rotors, footsteps, splashes, and impacts that couple
  continuously to scene physics, velocity, camera angle, or event energy.
- **External audio clips or live HTTPS streams (when scene authenticity benefits):** diegetic
  in-world broadcasts, ambient music players, field recordings, or complex acoustic textures that
  synthesis cannot credibly match. Always route them into the same master bus (via
  `AudioBufferSourceNode` or `MediaElementAudioSourceNode` with `crossOrigin = 'anonymous'`), honor
  the default-muted unlock contract, and fail gracefully to silence or a procedural fallback if
  offline, blocked by CORS, or muted.

> **Scope note — diegetic soundscape vs. audio-reactive FFT visualizers:** This skill designs
> diegetic environmental audio where scene state drives sound. If an external music track or live
> stream **drives 3D shaders/particles** via `AnalyserNode` FFT bands (and offline pre-analyzed FFT
> JSON for deterministic video capture), see `vitrine-threejs-webgpu`
> (`references/specialized-worlds-and-products.md`).

## When to read which reference

| Need                                                                                                                                                                                       | Read                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Noise beds, space-calibrated IR, irrational LFOs, foley/biophony/anthropophony, occlusion, `SoundscapeController`, hybrid clip/stream routing, `buildMasterChain`, offline WAV + `ebur128` | `references/acoustic-synthesis.md`                                         |
| Driving 3D shaders/compute particles from music or `AnalyserNode` FFT (+ deterministic offline FFT JSON)                                                                                   | `vitrine-threejs-webgpu` (`references/specialized-worlds-and-products.md`) |
| Muxing the rendered soundtrack into a video master & verifying audio causality                                                                                                             | `vitrine-visual-qa`                                                        |

## 1. From arcade oscillators to acoustic synthesis

| Arcade habit                   | Physical replacement                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| Sine/square beep for an impact | 2–8 ms filtered noise transient + resonant body (bandpass Q 4–20 or modal partials)                 |
| Looping a 1 s noise buffer     | 12 s seamless equal-power crossfaded buffer, random start offset per source                         |
| Static filter on wind          | Cutoff modulated by 2–3 LFOs at irrational ratios (`f₀`, `f₀·√2`, `f₀·φ`)                           |
| `setInterval` rain ticks       | Stochastic scheduling: random intervals, random pan, per-drop pitch/gain jitter                     |
| Same sample every footstep     | Per-trigger micro-detune `±3–8%`, gain `±2 dB`, filter `±10%`                                       |
| Dry signal straight to output  | Shared stereo convolution reverb send calibrated to the space (driest on snow/open field)           |
| Hard clip on loud events       | `WaveShaperNode` tanh soft-clip (drive `≈ 2.6`) before glue compressor + calibrated peak protection |

Native nodes: `AudioBufferSourceNode` (noise / decoded clips), `MediaElementAudioSourceNode`
(optional live/streamed audio), `BiquadFilterNode` (resonance, air absorption, occlusion),
`OscillatorNode` (LFOs, modal partials, FM biophony, mains hum), `GainNode` (envelopes,
post-compressor trim), `ConvolverNode` (space), `WaveShaperNode` (saturation),
`StereoPannerNode`/`PannerNode` (place), `DynamicsCompressorNode` (glue + approximate peak protection).

## 2. Sound causality

Every diegetic sound must map to a visible or on-screen-established physical source (or a visible
in-world speaker/radio/broadcast emitter for external streams/clips):

- Trigger foley from the same event function that drives the visual (one `emit('splash', pos,
  energy)` feeds particles, ripples, and audio) — never a parallel timer that drifts.
- Scale with physical energy: gain `∝ √energy`, brightness (filter cutoff) rises with impact
  velocity, larger objects resonate lower (`f ∝ 1/size`). Delay distant events (`d / 343` s for
  thunder after flash).
- Beds track visible state: wind follows foliage/wave sway; rain bed runs only while rain renders;
  fire bed follows flame height; ballast hum only under lit fixtures.

## 3. Graph architecture & W3C compressor makeup compensation

```text
layer sources (synth / clips / streams) → layer gain → panner ─┬─────────────────────→ glue compressor
                                                               └→ send → convolver → verb return ──┘
glue compressor (−14 dB, knee 18, ratio 3.2, attack 8 ms, release 220 ms)
  → high-shelf −4.5 dB @ 6.2 kHz (tames digital hiss)
  → peak-protection compressor (−1.5 dB, knee 0, ratio 20, attack 1 ms, release 50 ms)
  → post-compressor trim gain (−2.5 dB ≈ 0.75, compensates W3C auto makeup gain)
  → master gain → destination
```

- One `AudioContext`, one shared `buildMasterChain(ctx)`; layers never connect directly to
  `destination`. Both live playback and offline video rendering call the **exact same**
  `buildMasterChain(ctx)`.
- **W3C `DynamicsCompressorNode` non-disableable automatic makeup gain:** every
  `DynamicsCompressorNode` applies `(1 / fullRangeGain)^0.6`. On the soft-knee glue stage (`−14 dB`,
  `knee 18`, `ratio 3.2`), `0 dBFS` falls inside the `18 dB` knee (`[−14, +4] dBFS`), yielding
  **`≈ +1.9 dB`** (`+5.8 dB` is only the hard-knee approximation). On the hard-knee peak stage
  (`−1.5 dB`, `knee 0`, `ratio 20`), the exact `+0.86 dB` makeup lifts `0 dBFS` to `≈ −0.57 dBFS`.
  The calibrated post-compressor `trim` (`−2.5 dB ≈ 0.75`) sits **before** `master` to compensate
  `+0.86 dB` plus `~1.65 dB` transient margin so `master = 1.0` stays cleanly under `−1 dBFS`.
- **Honest live vs. offline peak ceiling:** Web Audio's `DynamicsCompressorNode` (`1 ms` attack, no
  oversampling) provides approximate peak protection live — not a brickwall true-peak limiter.
  Enforce **`<= −1.0 dBTP`** in offline FFmpeg mastering (`alimiter` / `loudnorm` + `ebur128`).
- Cache noise buffers per color (white/pink/brown); keep voice budget `<= ~150` live nodes with
  per-type voice stealing.

## 4. Autoplay unlock, default-muted UX & click-free ramps

- **Default-muted:** start muted so scenes read cleanly silent and respect browser autoplay policy.
  Provide one persistent mute toggle (`aria-pressed`, shortcut such as `M`) whose first click is the
  unlock gesture. Remember user preference (`localStorage`) but still wait for a gesture.
- **iOS synchronous unlock:** create or call `ctx.resume()` **synchronously** inside a user-gesture
  handler (`pointerup`, `click`, `keydown`) **before any `await`**. Keep `unlock()` idempotent,
  guard `if (disposed || !ctx) return false;` after `await`, then start all pending layers
  registered pre-unlock (preserve `setLayerGain` updates on pending specs).
- **Tab visibility & iOS interruptions:** suspend on `visibilitychange` when hidden, resume on
  visible only if unmuted, and resume from iOS `interrupted` state on the next gesture.
- **Click-free gain ramps:** never assign `.value` on a sounding `AudioParam` and never `stop()` a
  source above the floor. Always cancel and ramp toward a non-zero exponential floor (`0.0001`):

```ts
const now = ctx.currentTime;
gain.gain.cancelScheduledValues(now);
gain.gain.setTargetAtTime(target, now, rampSeconds / 3); // ≈ 95% at 3τ
```

- Mute: target `0.0001`, `τ = 0.08 s`. Unmute: target `volume`, `τ = 0.16 s`. New layers start at
  `0.0001` and ramp up; removed layers ramp to `0.0001` before stopping.
- One-shots: `setValueAtTime(0.0001, t)` → `linearRampToValueAtTime(peak, t + attack)` →
  `exponentialRampToValueAtTime(0.0001, t + decay)`.
- **Parameter update throttling (`<= 20 Hz`):** never schedule `setTargetAtTime` /
  `linearRampToValueAtTime` on every 60–120 Hz animation frame — throttle continuous camera,
  velocity, occlusion, and spatial param updates to **`<= 20 Hz`** (dirty-checked against an
  epsilon) with `τ = 0.05–0.10 s` to prevent main-thread audio-automation micro-stutter and zipper
  noise.

## 5. Loudness hierarchy & spatialization

| Role                             | Level target                                         | Typical gain                       |
| -------------------------------- | ---------------------------------------------------- | ---------------------------------- |
| Ambient bed (wind, water)        | `≈ −24 to −18 LUFS` short-term, steady               | `0.25–0.50` per layer              |
| Secondary texture (hiss, leaves) | `6–10 dB` under bed                                  | `0.03–0.15`                        |
| Foley one-shots / diegetic clips | Peaks `6–12 dB` above bed, `<= −6 dBFS`              | `0.30–0.90 × energy`               |
| Hero event (thunder, impact)     | Brief peaks to `−3 dBFS` into glue + peak protection | soft-clipped                       |
| Master                           | Live `< −1 dBFS` @ vol `1.0`; offline `<= −1.0 dBTP` | glue + peakProtect + trim (`0.75`) |

- Keep sum of steady beds `<= 0.8` before the compressor; calibrate reverb return to physical space:
  **fresh snow `0.05–0.10`** (driest), **open field `0.08–0.15`**, **forest `0.18–0.28`**,
  **stone courtyard/street `0.30–0.42`**, **canyon/hall `0.40–0.65`**. Keep the high shelf (`−4.5 dB
  @ 6.2 kHz`) to prevent ear fatigue.
- **2D / 3D placement:** `StereoPannerNode` for granular beds; `PannerNode` (`panningModel: 'HRTF'`,
  `distanceModel: 'inverse'`, `refDistance ≈ object size`, `rolloffFactor: 1`, cap `<= 8` active
  HRTF panners). Sync `AudioListener` via `setTargetAtTime` with `setPosition`/`setOrientation`
  fallback for Firefox.
- **Air absorption & obstacle occlusion:** roll off distance highs with
  `fc(d) = clamp(20000 · e^(−d / d_air), 350, 20000)`. When raycast camera→source is occluded, drop
  cutoff (`450–900 Hz`) and direct gain (`−6 to −12 dB`) while lifting reverb send slightly. Use
  equal-power view crossfades (`cos(x·π/2)`, `sin(x·π/2)`).

## 6. Strict disposal (on unmount)

1. Set `disposed = true` first; every timer callback and post-`await` continuation checks it.
2. `clearTimeout` every tracked stochastic/cleanup timer (`Set<number>`).
3. Pause and detach any `HTMLAudioElement` streams (`el.pause(); el.removeAttribute('src'); el.load()`).
4. `stop()` every looping source and LFO (`try/catch`), then `disconnect()` all layer nodes,
   one-shot `onended` nodes, and every master-chain node (`bus`, `shelf`, `peakProtect`, `trim`,
   `verb`, `verbReturn`, `master`).
5. Clear layer maps, pending specs, and noise-buffer caches; remove `visibilitychange` and gesture
   listeners.
6. `await ctx.close()`; null every node and context reference. Verify `3×` remounts stay clean with
   zero leaked threads, crackles, or warnings.

## 7. Offline deterministic capture & FFmpeg mastering

Web Audio runs on its own hardware clock and cannot be frame-stepped with video:

- Capture video muted, then render the procedural soundtrack offline with
  `OfflineAudioContext(2, Math.ceil(48000 · duration), 48000)` using the **same**
  `buildMasterChain(ctx)` and seeded PRNG (`mulberry32`), scheduling cues at plan time `at` (keep
  synth functions context-agnostic: `(ctx: BaseAudioContext, dest, t, rng) => void`). Mix any
  static external clips via `decodeAudioData` inside the same offline graph (live network streams
  are omitted or replaced with a local clip during deterministic offline renders).
- Enforce strict **`<= −1.0 dBTP`** via FFmpeg (`alimiter` or two-pass `loudnorm`), verify with
  `ffmpeg -i mix-master.wav -af ebur128=peak=true -f null -`, and mux with
  `-c:v copy -c:a aac -b:a 256k -ar 48000 -shortest` (see `vitrine-visual-qa`).

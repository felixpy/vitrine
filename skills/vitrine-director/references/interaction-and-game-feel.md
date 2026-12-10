# Interaction, Simulation UX & Game Feel

Design and engineering principles for responsive, grounded interactive 3D—from contemplative ambient
works and tactile toys to continuous open-world simulations and focused games.

## Contents

1. Interaction modes & UX boundaries
2. Continuous simulation & embodied operator UX
3. Latency and feedback budget
4. Feedback layering
5. Camera feel and spring math
6. Hitstop, easing, and impact
7. Input mapping and hit areas
8. Simulation loop and determinism
9. Restraint and accessibility
10. Practical feel verification

---

## 1. Interaction Modes & UX Boundaries

Pick the interaction posture that matches the experience—never shrink an open simulation into a
mini-game toy, and never bloat an ambient study with unnecessary widgets.

| Mode                                   | Viewer role         | Core verbs                                                       | UI & spatial footprint                                                              |
| -------------------------------------- | ------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Ambient / Contemplative**            | Witness             | Orbit, zoom, inspect, optional layer/mood toggles                | Minimal unobtrusive HUD; world carries a readable living cycle with zero input      |
| **Tactile Toy / Instrument**           | Hand                | 1–3 direct physical verbs (poke, drag, pour, ring, tune)         | Optional one-line hint; ephemeral response with zero fail pressure                  |
| **Continuous Simulation / Open World** | Operator / Explorer | Piloting, driving, walking, camera switching, live system tuning | Clean diegetic readouts + compact collapsible instrument docks; no session time cap |
| **Focused Game Loop**                  | Player              | Core verbs with clear stakes, win/fail feedback, instant restart | Crisp readable state/objective HUD; diegetic indicators wherever clarity allows     |

---

## 2. Continuous Simulation & Embodied Operator UX

Sustained simulations, vehicles, cockpits, and walkable worlds live or die by operator comfort and
unambiguous controls:

- **Authentic embodied operator POV:** anchor the default camera at the real human eye position for
  the seat, helm, or stance (e.g., seated cockpit eyepoint or `1.65 m` standing eye height) with a
  natural horizontal sightline clear of structural obstructions and HUD overlays. Keep exterior
  chase/orbit views available as explicit camera modes rather than the only way to see the work.
- **Orbit-drag vs. click disambiguation:** whenever the same canvas supports both camera look/orbit
  and clicking interactive controls (switches, doors, waypoints, diegetic panels), measure pointer
  travel and elapsed duration between `pointerdown` and `pointerup`. Treat movement `< 6–8 px` and
  `< 200 ms` as a click/act; once travel crosses the threshold, lock into camera drag and suppress
  the click on release.
- **Clean instrument docks & diegetic telemetry:** put high-frequency physical readouts (speed,
  heading, altitude, gauges, indicator LEDs) inside the 3D cockpit/console when visible, and group
  secondary flight/simulation controls into a compact, non-blocking dock or folded Studio Inspector
  so the viewport stays visually clean (especially at wide/short desktop ratios like `1440×700`).
- **Camera mode switching:** blend smoothly across interior POV, exterior orbit, and preset
  inspection shots with critically damped transitions (or crisp cuts when crossing occluding walls),
  preserving user look offsets without fighting input.
- **Physical authority over arcade snap:** drive vehicles, vessels, and walkable cameras through
  continuous velocity/inertia and bounded turn/pitch rates rather than raw teleporting transforms.

---

## 3. Latency and Feedback Budget

| Stage                         | Budget                                                                 |
| ----------------------------- | ---------------------------------------------------------------------- |
| Input → first visible change  | ≤ 100 ms hard cap; target **≤ 33 ms (1–2 frames at 60 fps)**           |
| Input → audio onset           | ≤ 50 ms after visual (schedule on `ctx.currentTime`, not `setTimeout`) |
| Hover / press affordance      | **Next rendered frame** after the pointer event                        |
| Long consequence (wave, fall) | Starts ≤ 33 ms; unfolds over seconds                                   |

- Mutate simulation state inside the pointer or key handler so the very next rendered frame shows
  the response. Never block first feedback on async asset loads or physics settles.
- Pre-warm shaders and pipelines for interactive FX during initial load (`precompileSceneAsync` /
  `compileAsync` or a zero-intensity warm-up frame) to eliminate 100–500 ms first-use compile stalls.
- Use `pointerdown`/`pointermove`/`pointerup` and `getCoalescedEvents()` for high-rate drag input.

---

## 4. Feedback Layering

A satisfying interaction answers through multiple physically caused channels at once:

| Layer              | Example for "tap the water"                                                |
| ------------------ | -------------------------------------------------------------------------- |
| Primary visual     | Expanding capillary-gravity ripple ring at the exact raycast hit point     |
| Secondary visual   | Caustics on the bed distort; floating debris bobs                          |
| Audio              | Filtered-noise splash + brief damped droplet cavity (`vitrine-soundscape`) |
| Camera (sparingly) | None for a light tap; bounded trauma shake only on heavy physical impacts  |
| World memory       | Ripple decays over 2–4 s; surface returns smoothly to equilibrium          |

Vary every repetition by ±5–10% in scale, timing, and pitch so repeated triggers never feel canned.

---

## 5. Camera Feel and Spring Math

- **Exponential smoothing** (simple, framerate-independent, first-order):
  `x += (target - x) * (1 - Math.exp(-k * dt))` with `k ∈ [6, 12]` for snappy-yet-weighted orbit
  damping. Note: exponential smoothing is first-order (starts moving at peak speed), not a
  second-order spring.
- **Critically damped spring (`ζ = 1`)** (true second-order inertia, zero overshoot, smooth
  acceleration from rest — ideal for camera target tracking, head bob damping, and tactile props):

  ```ts
  function stepCriticallyDamped(x: number, v: number, target: number, omega: number, dt: number) {
    // Analytical solution to x'' + 2*omega*x' + omega^2*(x - target) = 0
    const d = x - target;
    const e = Math.exp(-omega * dt);
    const nextX = target + (d + (v + omega * d) * dt) * e;
    const nextV = (v - (v + omega * d) * omega * dt) * e;
    return [nextX, nextV] as const;
  }
  ```

- **Orbit & zoom limits:** clamp polar angles and near/far distances to prevent clipping through
  geometry, floors, or backdrop seams; in open worlds, prevent camera penetration below terrain or
  inside opaque hulls.
- **Look-ahead (vehicles & games):** offset camera target 10–20% along velocity or turn rate via a
  critically damped spring.
- **Trauma shake:** `trauma ∈ [0, 1]` decays linearly (~1.5/s); offset =
  `maxOffset · trauma² · smoothNoise(t · freq)` (never white random per frame). Cap rotational shake
  at `<= 1–2°`. Reserve for genuine physical impacts, turbulence, or recoil.
- **Auto-orbit in Ambient:** `3.5°–6°/s` (or locked-off `0°/s`), pauses immediately on user input,
  and eases back in smoothly after 4–8 s idle.

---

## 6. Hitstop, Easing, and Impact

- **Hitstop:** pause or slow simulation time (never rendering) for 40–120 ms on heavy contact,
  scaled by impact energy; keep audio running so the pause reads as mass, not a dropped frame.
- **Anticipation → action → follow-through:** 60–150 ms wind-up for heavy triggered actions; 5–15%
  underdamped overshoot (`ζ ≈ 0.65–0.8`) for elastic settles.
- **Material honesty:** rigid stone/metal chips, dusts, or rings — never squashes. Reserve squash
  and stretch for genuinely deformable materials (cloth, rubber, liquid).

---

## 7. Input Mapping and Hit Areas

| Input    | Mapping guidance                                                                            |
| -------- | ------------------------------------------------------------------------------------------- |
| Mouse    | Left drag orbit/look, wheel zoom/throttle, short click (`< 6–8 px`, `< 200 ms`) to act      |
| Touch    | One finger orbit/look, pinch zoom, tap (`< 8 px`, `< 200 ms`) to act                        |
| Keyboard | Standard navigation (`WASD`/arrows) for embodied/sim modes; Space/Enter mirror primary verb |
| Gamepad  | Optional analog axes for vehicles, flight, and games designed around continuous control     |

- Raycast against invisible simplified hit proxies enlarged 10–30% beyond slender meshes (ropes,
  switches, stems, knobs).
- Hit-test on `pointerdown`; commit destructive or state-changing clicks on `pointerup` only when
  drag distance stayed below threshold.
- Show hover affordance (cursor change, subtle highlight) strictly on interactive targets.

---

## 8. Simulation Loop and Determinism

- Step physics and simulation on a fixed timestep (`1/60` or `1/120` s) with an accumulator; clamp
  frame delta (`<= 0.1` s) after tab switches.
- Seed all randomness (`mulberry32(seed)`) so QA and showcase captures are reproducible.
- Expose interactive verbs and camera/mode switches as named actions on `window.__STAGE__`
  (`vitrine-visual-qa`) so scripted QA and captures can trigger states on exact frames.
- Drive every animation and shader uniform from stepped `elapsed`, never from `performance.now()`.

---

## 9. Restraint and Accessibility

- One refined, physically grounded interaction loop beats five half-baked gimmicks.
- Respect `prefers-reduced-motion`: disable trauma shake and auto-orbit, tone down camera sway and
  particle bursts.
- Start audio muted until a user gesture; never require sound to understand simulation state.
- Keep interaction visuals diegetic or cleanly styled — no debug gizmos or raw browser focus rings
  over the canvas.

---

## 10. Practical Feel Verification

- Every interactive verb delivers visible feedback within `<= 33 ms` (hard cap `<= 100 ms`) across
  at least two physical channels (visual + secondary reaction/audio).
- Orbit/look drags never accidentally fire click actions on release, and quick clicks never jerk the
  camera.
- Embodied POV and instrument docks keep forward sightlines unobstructed across desktop ratios
  including `1440×700`, and `?clean=1` cleanly hides HUD overlays.
- Repeated or rapid inputs settle cleanly without runaway state, permanent clutter, or frame-time
  spikes.

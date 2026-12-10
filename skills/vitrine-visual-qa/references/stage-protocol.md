# Stage Protocol

Purpose: a portable contract (`window.__STAGE__` by default) that lets any headless driver
frame-step, direct, audit, and deterministically record a real-time 3D scene independent of engine
or framework.

> **Quick QA stills, perf & remount audits:** run `node skills/vitrine-visual-qa/scripts/capture_stage.mjs`
> (or `<skill-dir>/scripts/capture_stage.mjs` when installed externally) directly instead of
> hand-writing CDP scripts. Use the driver in §9 when piping a multi-cue stepped video directly into
> FFmpeg.

## Contents

1. Contract (`StageController` TypeScript interface)
2. Method semantics
3. Readiness handshake & clean mode
4. Director actions & shots
5. JSON cue plan schema
6. Adapter: vanilla Three.js
7. Adapter: React Three Fiber
8. Adapter: custom engine / generic rAF loop
9. Headless video recording driver (Puppeteer + CDP + FFmpeg)

---

## 1. Contract

```ts
// stage-protocol.ts — copy into any project; zero dependencies.
export type DirectorAction = (...args: unknown[]) => unknown;

export interface StageController {
  /** Stable id of the mounted scene; drivers verify it before capturing. */
  readonly sceneId: string;
  /** The canvas actually presented (drivers check its backing size). */
  getCanvas(): HTMLCanvasElement | null;
  /** Optional: return the engine renderer (e.g. THREE.WebGPURenderer) for GPU timestamp p95 & memory leak audits. */
  getRenderer?(): unknown;
  /** true: stop the engine's own rAF loop; frames advance only via stepFrame. */
  setManualLoop(enabled: boolean): void;
  /** Advance simulation by exactly dtSeconds, render once, resolve after presentation. */
  stepFrame(dtSeconds?: number): Promise<void>;
  /** Multiplies dt for simulation (slow motion < 1 < fast forward). */
  setTimeScale(scale: number): void;
  /** Freeze simulation time while still rendering (dt = 0). */
  setPaused(paused: boolean): void;
  /** Show or hide every DOM overlay drawn above the canvas. */
  setHudVisible(visible: boolean): void;
  /** Optional: show or hide transient particles (snow, rain, sparks) so temporal flicker audits isolate z-fighting/shadow acne. */
  setParticlesVisible?(visible: boolean): void;
  /** Restore initial state: Shot 1, elapsed 0, PRNG reseeded, transient effects cleared. */
  reset(): void | Promise<void>;
  /** Invoke a named director action; unknown names return undefined, never throw. */
  call(action: string, ...args: unknown[]): unknown;
  /** Names accepted by call(), for discovery and plan validation. */
  actions(): string[];
}

declare global {
  interface Window {
    __STAGE__?: StageController;
    [key: string]: unknown;
  }
}

export function installStage(stage: StageController, globalKey = '__STAGE__'): () => void {
  (window as unknown as Record<string, unknown>)[globalKey] = stage;
  return () => {
    const w = window as unknown as Record<string, unknown>;
    if (w[globalKey] === stage) delete w[globalKey];
  };
}
```

---

## 2. Method Semantics

| Method                    | Must                                                                                                                                                       | Must not                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `getRenderer?()`          | Return the live renderer instance (e.g. `WebGPURenderer`) for `trackTimestamp` p95 & `renderer.info.memory` audits                                         | Allocate a new renderer or mutate render state            |
| `setManualLoop(true)`     | Cancel the rAF / `setAnimationLoop` callback; keep all state                                                                                               | Reset elapsed time or reallocate resources                |
| `setManualLoop(false)`    | Reset wall-clock reference (`last = performance.now()`) then restart the loop                                                                              | Apply the whole paused gap as one huge `dt`               |
| `stepFrame(dt)`           | Clamp `dt` to `[0, 0.1]`, run `update(dt · timeScale)` then `render()`, then await one rAF (WebGPU: optionally `await device.queue.onSubmittedWorkDone()`) | Read wall-clock time; skip rendering when paused          |
| `setTimeScale(s)`         | Scale simulation `dt` only                                                                                                                                 | Scale camera director tracks driven by the capture script |
| `setPaused(p)`            | Pass `dt = 0` to simulation, still render                                                                                                                  | Stop rendering (screenshots would go stale)               |
| `setParticlesVisible?(v)` | Toggle transient particle layers (snow, rain, sparks) for clean temporal flicker scans                                                                     | Dispose GPU particle buffers or alter lights              |
| `reset()`                 | Return to the exact state of frame 0 after load (elapsed = 0, PRNG reseeded, Shot 1)                                                                       | Re-download assets                                        |
| `call(name, ...args)`     | Route to the scene's action map; ignore unknown names                                                                                                      | Throw on unknown names (plans must stay portable)         |

**Why await one rAF after rendering:** `Page.captureScreenshot` captures the composited surface;
resolving before presentation captures the previous frame and shifts every cue by one frame.

---

## 3. Readiness Handshake & Clean Mode

Poll `window[STAGE_GLOBAL]` (default `'__STAGE__'`, every `250 ms`, `<= 20 s`) until all hold:

```js
const stage = window[STAGE_GLOBAL];
Boolean(
  stage &&
  stage.sceneId === EXPECTED_ID &&
  typeof stage.stepFrame === 'function' &&
  stage.getCanvas()?.width >= TARGET_WIDTH,
);
```

Then settle `≈ 1.4 s` real time (shader compilation, PMREM prefiltering, texture uploads), switch to
manual loop (`setManualLoop(true)`), **immediately call `await stage.reset()`** (and
`call('setShot', initialShot)` if `initialShot !== 1`) so load-time wall clock never contaminates
`elapsed`, and discard `6–12` deterministic warm-up `stepFrame` calls. Install `window.__STAGE__`
only after initial assets load so its presence means "content ready".

**Clean mode (`?clean=1`):** hide every DOM overlay (HUD, inspector, hints, toasts) from the first
paint — not after a timeout — so frame 0 is clean. Support optional `&shot=N` for direct shot
entry; `setHudVisible(false)` is the runtime equivalent.

---

## 4. Director Actions & Shots

- Required action: `setShot(n)` — snaps camera position, target, and FOV to the named shot and
  zeros orbit damping velocity so inertia cannot drift the first frames.
- Recommended: `orbitBy(dAzimuthDeg, dPolarDeg, seconds)` (eased internally from stepped time), plus
  scene-specific causal actions (`setWeather`, `triggerGust`, `openGate`) named as clear verbs.
- Determinism inside the scene: advance solely by `stepFrame`'s `dt` (`elapsed += dt · timeScale`);
  zero wall-clock reads (`performance.now()`, `Date.now()`, `Clock.getDelta()`, built-in shader
  `time` nodes); reset seeded PRNG (e.g. mulberry32) and fixed-step physics accumulators in
  `reset()`; for audio-reactive scenes, read an offline pre-analyzed FFT JSON curve during stepped
  capture.

---

## 5. JSON Cue Plan Schema

```json
{
  "initialShot": 1,
  "duration": 15,
  "cues": [
    { "at": 0.2, "call": "triggerGust" },
    { "at": 4.5, "shot": 2 },
    { "at": 6.3, "duration": 4.0, "orbit": [45, -6], "easing": "smoothstep" },
    { "at": 9.0, "timeScale": 0.5 },
    { "at": 10.6, "shot": 1 },
    { "at": 10.6, "timeScale": 1.0 }
  ]
}
```

| Field              | Type                       | Meaning                                                                 |
| ------------------ | -------------------------- | ----------------------------------------------------------------------- |
| `initialShot`      | int                        | Shot applied before warm-up                                             |
| `duration`         | seconds                    | `totalFrames = round(duration · fps)`                                   |
| `cues[].at`        | seconds                    | Fires on frame `round(at · fps)`, before that frame's step              |
| `cues[].shot`      | int                        | `call('setShot', n)`                                                    |
| `cues[].call/args` | string, array              | `call(name, ...args)`; JSON `null` stands for "use default"             |
| `cues[].timeScale` | number                     | `setTimeScale(n)`                                                       |
| `cues[].orbit`     | `[dx, dy]` px + `duration` | Pointer drag from canvas center, eased per frame; release on last frame |
| `cues[].easing`    | `smoothstep` \| `linear`   | Orbit easing (default `smoothstep`)                                     |

Validate before recording: every `call` exists in `actions()`, `at < duration`, peak eased orbit
speed `1.5 · Δθ_deg / duration <= 6°/s`, and screen-space drift
`(ω_deg / fps) · (W / hFOV_deg) <= 2–3 px/frame` without motion blur.

---

## 6. Adapter: Vanilla Three.js

```ts
import * as THREE from 'three/webgpu'; // or 'three' with WebGLRenderer
import { installStage } from './stage-protocol';

export function mountStage(opts: {
  id: string;
  renderer: THREE.WebGPURenderer;
  update: (dt: number, elapsed: number) => void;
  render: () => void;
  actions: Record<string, (...a: unknown[]) => unknown>;
  hud: HTMLElement;
  onReset: () => void;
  onParticlesVisible?: (visible: boolean) => void;
}) {
  let elapsed = 0,
    last = performance.now(),
    timeScale = 1,
    paused = false;
  const step = (dt: number) => {
    const sim = paused ? 0 : Math.min(Math.max(dt, 0), 0.1) * timeScale;
    elapsed += sim;
    opts.update(sim, elapsed);
    opts.render();
  };
  const tick = (now: number) => {
    step((now - last) / 1000);
    last = now;
  };
  opts.renderer.setAnimationLoop(tick);
  return installStage({
    sceneId: opts.id,
    getCanvas: () => opts.renderer.domElement,
    getRenderer: () => opts.renderer,
    setManualLoop: (on) => {
      if (!on) last = performance.now();
      opts.renderer.setAnimationLoop(on ? null : tick);
    },
    stepFrame: async (dt = 1 / 60) => {
      step(dt);
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    },
    setTimeScale: (s) => (timeScale = s),
    setPaused: (p) => (paused = p),
    setHudVisible: (v) => (opts.hud.style.display = v ? '' : 'none'),
    setParticlesVisible: opts.onParticlesVisible,
    reset: () => {
      elapsed = 0;
      opts.onReset();
    },
    call: (name, ...args) => opts.actions[name]?.(...args),
    actions: () => Object.keys(opts.actions),
  });
}
```

---

## 7. Adapter: React Three Fiber

With `frameloop="never"`, `advance(timestamp)` renders one frame with `state.clock.elapsedTime` set
to `timestamp` (seconds) and passes the matching delta to `useFrame`.

```tsx
import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { installStage } from './stage-protocol';

export function StageBridge(props: {
  id: string;
  actions: Record<string, (...a: unknown[]) => unknown>;
  onHud: (visible: boolean) => void;
  onReset: () => void;
  onParticlesVisible?: (visible: boolean) => void;
}) {
  const { gl, advance, setFrameloop, clock } = useThree();
  const stateRef = useRef({ elapsed: 0, timeScale: 1, paused: false });
  const cbRef = useRef(props);
  cbRef.current = props;

  useEffect(() => {
    const s = stateRef.current;
    return installStage({
      sceneId: props.id,
      getCanvas: () => gl.domElement,
      getRenderer: () => gl,
      setManualLoop: (on) => {
        const prev = clock.elapsedTime;
        setFrameloop(on ? 'never' : 'always');
        // setFrameloop resets clock.elapsedTime to 0; restore so there is no delta spike.
        clock.elapsedTime = prev;
        if (on) clock.oldTime = prev;
        s.elapsed = prev;
      },
      stepFrame: async (dt = 1 / 60) => {
        s.elapsed += s.paused ? 0 : Math.min(Math.max(dt, 0), 0.1) * s.timeScale;
        advance(s.elapsed);
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      },
      setTimeScale: (v) => (s.timeScale = v),
      setPaused: (p) => (s.paused = p),
      setHudVisible: (v) => cbRef.current.onHud(v),
      setParticlesVisible: (v) => cbRef.current.onParticlesVisible?.(v),
      reset: () => {
        s.elapsed = 0;
        clock.elapsedTime = 0;
        clock.oldTime = 0;
        if (clock.running) clock.start();
        cbRef.current.onReset();
      },
      call: (name, ...args) => cbRef.current.actions[name]?.(...args),
      actions: () => Object.keys(cbRef.current.actions),
    });
  }, [gl, advance, setFrameloop, clock, props.id]);
  return null;
}
```

In `useFrame((state, delta) => ...)`, read only `delta` / `state.clock.elapsedTime`; never call
`performance.now()`.

---

## 8. Adapter: Custom Engine / Generic rAF Loop

```ts
import { installStage, type StageController } from './stage-protocol';

export function createLoop(
  id: string,
  canvas: HTMLCanvasElement,
  frame: (dt: number) => void,
  actions: Record<string, (...a: unknown[]) => unknown> = {},
): StageController {
  let raf = 0,
    last = 0,
    manual = false,
    timeScale = 1,
    paused = false;
  const advance = (dt: number) => frame(paused ? 0 : Math.min(Math.max(dt, 0), 0.1) * timeScale);
  const tick = (now: number) => {
    if (manual) return;
    raf = requestAnimationFrame(tick);
    advance(last ? (now - last) / 1000 : 0);
    last = now;
  };
  raf = requestAnimationFrame(tick);
  const stage: StageController = {
    sceneId: id,
    getCanvas: () => canvas,
    setManualLoop: (on) => {
      if (on === manual) return;
      manual = on;
      if (on) cancelAnimationFrame(raf);
      else {
        last = 0; // first resumed frame uses dt = 0 instead of the paused gap
        raf = requestAnimationFrame(tick);
      }
    },
    stepFrame: (dt = 1 / 60) => {
      advance(dt);
      return new Promise((r) => requestAnimationFrame(() => r()));
    },
    setTimeScale: (s) => (timeScale = s),
    setPaused: (p) => (paused = p),
    setHudVisible: (v) => document.body.classList.toggle('hud-hidden', !v),
    reset: () => actions.reset?.(),
    call: (name, ...args) => actions[name]?.(...args),
    actions: () => Object.keys(actions),
  };
  installStage(stage);
  return stage;
}
```

---

## 9. Headless Video Recording Driver (Puppeteer + CDP + FFmpeg)

For stepped 60 fps MP4 capture driven by a JSON cue plan (for quick QA stills, perf, and remount
checks use `skills/vitrine-visual-qa/scripts/capture_stage.mjs` — or `<skill-dir>/scripts/capture_stage.mjs`
when installed externally — instead):

```js
// record.mjs — node record.mjs <url> <sceneId> plan.json out.mp4
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer';

const [url, sceneId, planPath, out] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const STAGE_KEY = plan.stageGlobal ?? process.env.STAGE_GLOBAL ?? '__STAGE__';
const W = plan.width ?? 1920,
  H = plan.height ?? 1080,
  FPS = 60,
  frames = Math.round(plan.duration * FPS);

const browser = await puppeteer.launch({
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    '--mute-audio',
    `--window-size=${W},${H}`,
  ],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
const target = new URL(url);
target.searchParams.set('clean', '1');
target.searchParams.set('shot', String(plan.initialShot ?? 1));
await page.goto(target.toString());
await page.waitForFunction(
  (k, id, w) => window[k]?.sceneId === id && window[k].getCanvas()?.width >= w,
  { timeout: 20000 },
  STAGE_KEY,
  sceneId,
  W,
);
await new Promise((r) => setTimeout(r, 1400));
const stage = (fn, ...a) => page.evaluate(fn, ...a);
await stage((k) => window[k].setManualLoop(true), STAGE_KEY);
await stage(async (k) => {
  await window[k].reset();
}, STAGE_KEY);
if (plan.initialShot !== undefined)
  await stage((k, n) => window[k].call('setShot', n), STAGE_KEY, plan.initialShot);
for (let i = 0; i < 12; i++) await stage((k, dt) => window[k].stepFrame(dt), STAGE_KEY, 1 / FPS);

const ff = spawn(
  'ffmpeg',
  [
    '-y',
    '-f',
    'image2pipe',
    '-framerate',
    String(FPS),
    '-i',
    '-',
    '-vf',
    'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,' +
      'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-level:v',
    '4.2',
    '-preset',
    'slow',
    '-crf',
    '16',
    '-maxrate',
    '16M',
    '-bufsize',
    '32M',
    '-g',
    String(FPS * 2),
    '-pix_fmt',
    'yuv420p',
    '-color_range',
    'tv',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    '-movflags',
    '+faststart',
    out,
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
);

const cdp = await page.createCDPSession();
const byFrame = new Map();
const orbitTracks = [];
for (const c of plan.cues) {
  const f = Math.round(c.at * FPS);
  if (c.orbit) {
    const durFrames = Math.max(1, Math.round((c.duration ?? 1) * FPS));
    orbitTracks.push({
      startFrame: f,
      durFrames,
      endFrame: f + durFrames,
      dx: c.orbit[0],
      dy: c.orbit[1],
      easing: c.easing === 'linear' ? 'linear' : 'smoothstep',
    });
  } else {
    byFrame.set(f, [...(byFrame.get(f) ?? []), c]);
  }
}

const cx = W / 2,
  cy = H / 2;
for (let f = 0; f < frames; f++) {
  for (const c of byFrame.get(f) ?? []) {
    if (c.shot !== undefined)
      await stage((k, n) => window[k].call('setShot', n), STAGE_KEY, c.shot);
    if (c.call) await stage((k, n, a) => window[k].call(n, ...a), STAGE_KEY, c.call, c.args ?? []);
    if (c.timeScale !== undefined)
      await stage((k, s) => window[k].setTimeScale(s), STAGE_KEY, c.timeScale);
  }
  for (const t of orbitTracks) {
    if (f === t.startFrame) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: cx,
        y: cy,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
    } else if (f > t.startFrame && f <= t.endFrame) {
      const u = Math.min(1, (f - t.startFrame) / t.durFrames);
      const ease = t.easing === 'linear' ? u : u * u * (3 - 2 * u);
      const x = cx + t.dx * ease;
      const y = cy + t.dy * ease;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        button: 'left',
        buttons: 1,
      });
      if (f === t.endFrame || f === frames - 1) {
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x,
          y,
          button: 'left',
          buttons: 0,
          clickCount: 1,
        });
      }
    }
  }
  await stage((k, dt) => window[k].stepFrame(dt), STAGE_KEY, 1 / FPS);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  if (!ff.stdin.write(Buffer.from(data, 'base64')))
    await new Promise((r) => ff.stdin.once('drain', r));
}
ff.stdin.end();
await new Promise((r, j) =>
  ff.on('close', (code) => (code === 0 ? r() : j(new Error(`ffmpeg ${code}`)))),
);
await browser.close();
```

Notes:

- Prefer an `orbitBy` director action over pointer-drag tracks when available (independent of
  pointer sensitivity).
- Playwright uses `const cdp = await page.context().newCDPSession(page)`; the rest is identical.
- Drafts: `format: 'jpeg', quality: 98` is ≈ 4× faster; keep PNG for final showcase masters.

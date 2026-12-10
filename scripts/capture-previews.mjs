#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'public/previews');
const tmpDir = '/tmp/vitrine-preview-capture';

const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE_URL = process.env.PREVIEW_BASE_URL || 'http://localhost:5173';
const CDP_PORT = 9238;
const VIEWPORT_W = 960;
const VIEWPORT_H = 600;

const SCENE_SCRIPTS = [
  {
    id: 'three-snowy-river',
    durationMs: 7200,
    posterDelayMs: 600,
    timeline: [
      { atMs: 0, js: `window.__STAGE__?.call('setShot', 1)` },
      {
        atMs: 500,
        js: `window.__STAGE__?.call('launchHeron'); window.__STAGE__?.call('triggerTreeSnowfall', 2); window.__STAGE__?.call('triggerRipple')`,
      },
      { atMs: 2500, js: `window.__STAGE__?.call('setShot', 2)` },
      { atMs: 3800, js: `window.__STAGE__?.call('triggerRipple')` },
      { atMs: 5300, js: `window.__STAGE__?.call('setShot', 1)` },
    ],
  },
  {
    id: 'three-impossible-portals',
    durationMs: 9200,
    posterDelayMs: 500,
    timeline: [
      // Full seamless 360° doorway revolution (~2π rad at 0.32 rad/s × 2.13 timeScale over 9.2s):
      // Midnight Tokyo Crossing → razor-thin brass edge → Sunlit Kyoto Autumn Shrine → back to Tokyo!
      {
        atMs: 0,
        js: `window.__STAGE__?.call('setShot', 1); window.__STAGE__?.call('setDoorYaw', -0.82); window.__STAGE__?.setTimeScale(2.13)`,
      },
      { atMs: 9000, js: `window.__STAGE__?.setTimeScale(1.0)` },
    ],
  },
  {
    id: 'three-leopard-battlefield',
    durationMs: 7500,
    posterDelayMs: 500,
    timeline: [
      { atMs: 0, js: `window.__STAGE__?.call('setShot', 1)` },
      { atMs: 450, js: `window.__STAGE__?.call('triggerTracerBurst', 5)` },
      { atMs: 1400, js: `window.__STAGE__?.call('fireMainGun')` },
      { atMs: 2650, js: `window.__STAGE__?.call('setShot', 2)` },
      { atMs: 3350, js: `window.__STAGE__?.call('triggerApRicochet')` },
      { atMs: 4450, js: `window.__STAGE__?.call('setShot', 1)` },
      { atMs: 5150, js: `window.__STAGE__?.call('triggerArtilleryStrike')` },
    ],
  },
  {
    id: 'three-cirrus-flight',
    durationMs: 8400,
    posterDelayMs: 1200,
    readyCheckJs: `(() => { const m = window.__STAGE__?.call?.('getMetrics'); return Boolean(m && m.tileStats && m.tileStats.baseTilesLoaded > 0 && m.tileStats.detailTilesPending === 0); })()`,
    timeline: [
      { atMs: 0, js: `window.__STAGE__?.call('setShot', 1)` },
      { atMs: 2200, js: `window.__STAGE__?.call('setShot', 2)` },
      { atMs: 4200, js: `window.__STAGE__?.call('setShot', 4)` },
      {
        atMs: 5600,
        js: `window.__STAGE__?.call('setShot', 1); window.__STAGE__?.call('setWeather', 'thunderstorm')`,
      },
      { atMs: 7300, js: `window.__STAGE__?.call('setWeather', 'golden-cumulus')` },
    ],
  },
];

function sleep(ms) {
  return new Promise((resolveFn) => setTimeout(resolveFn, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject: rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          res(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const fn of handlers) fn(msg.params);
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Runtime error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }
}

async function connectCDP(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const tabs = await res.json();
      const page = tabs.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resOpen, rejOpen) => {
          ws.addEventListener('open', resOpen, { once: true });
          ws.addEventListener('error', rejOpen, { once: true });
        });
        return new CDPClient(ws);
      }
    } catch {
      // Retry until Chrome CDP is ready
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for Chrome CDP');
}

function runFfmpeg(args) {
  const result = spawnSync('ffmpeg', ['-y', ...args], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`ffmpeg failed:\n${result.stderr}`);
  }
}

async function captureScene(cdp, spec) {
  const sceneTmp = resolve(tmpDir, spec.id);
  mkdirSync(sceneTmp, { recursive: true });

  const url = `${BASE_URL}/scenes/${spec.id}?clean=1`;
  console.log(`\n[capture] Navigating to ${url}`);
  await cdp.send('Page.navigate', { url });

  // Wait for window.__STAGE__, a live canvas, and optional scene-specific asset/tile readiness
  for (let i = 0; i < 160; i++) {
    const ready = await cdp.eval(`
      Boolean(
        window.__STAGE__ &&
        window.__STAGE__.sceneId === ${JSON.stringify(spec.id)} &&
        window.__STAGE__.getCanvas() &&
        window.__STAGE__.getCanvas().width > 0 &&
        (${spec.readyCheckJs ?? 'true'})
      )
    `);
    if (ready) break;
    await sleep(250);
  }

  // Let WebGPU pipelines, PMREM, and compute shaders settle cleanly
  await sleep(3000);

  // Trigger initial timeline event (atMs === 0) before poster capture
  for (const ev of spec.timeline) {
    if (ev.atMs === 0) {
      await cdp.eval(ev.js);
    }
  }
  await sleep(spec.posterDelayMs);

  // Capture crisp poster WebP directly via Chrome's native encoder
  const posterShot = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 90 });
  const posterWebpPath = resolve(outDir, `${spec.id}.webp`);
  writeFileSync(posterWebpPath, Buffer.from(posterShot.data, 'base64'));
  console.log(
    `[capture] Saved poster ${posterWebpPath} (${Math.round(statSync(posterWebpPath).size / 1024)} KB)`,
  );

  // Capture live composited WebGPU frames using Page.startScreencast
  const frames = [];
  let recording = true;
  const unsub = cdp.on('Page.screencastFrame', (params) => {
    void cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
    if (!recording) return;
    const idx = frames.length;
    const filePath = resolve(sceneTmp, `frame_${String(idx).padStart(4, '0')}.jpg`);
    writeFileSync(filePath, Buffer.from(params.data, 'base64'));
    frames.push({
      filePath,
      ts:
        typeof params.metadata?.timestamp === 'number'
          ? params.metadata.timestamp
          : Date.now() / 1000,
    });
  });

  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 92,
    maxWidth: VIEWPORT_W,
    maxHeight: VIEWPORT_H,
    everyNthFrame: 1,
  });

  const startTime = Date.now();
  const scheduled = spec.timeline.filter((ev) => ev.atMs > 0);
  const fired = new Set();

  while (Date.now() - startTime < spec.durationMs) {
    const elapsed = Date.now() - startTime;
    for (let i = 0; i < scheduled.length; i++) {
      if (!fired.has(i) && elapsed >= scheduled[i].atMs) {
        fired.add(i);
        await cdp.eval(scheduled[i].js);
      }
    }
    await sleep(40);
  }

  recording = false;
  await cdp.send('Page.stopScreencast');
  unsub();

  console.log(`[capture] Screencast captured ${frames.length} frames in ${spec.durationMs}ms`);
  if (frames.length < 10) {
    throw new Error(`Too few frames captured for ${spec.id}: ${frames.length}`);
  }

  // Build exact-timing concat manifest for ffmpeg
  const lines = [];
  for (let i = 0; i < frames.length; i++) {
    const cur = frames[i];
    const next = frames[i + 1];
    const rawDur = next ? next.ts - cur.ts : 1 / 30;
    const dur = Math.max(0.015, Math.min(0.25, rawDur));
    lines.push(`file '${cur.filePath}'`);
    lines.push(`duration ${dur.toFixed(4)}`);
  }
  lines.push(`file '${frames[frames.length - 1].filePath}'`);

  const manifestPath = resolve(sceneTmp, 'frames.txt');
  writeFileSync(manifestPath, `${lines.join('\n')}\n`, 'utf8');

  const finalWebmPath = resolve(outDir, `${spec.id}.webm`);
  runFfmpeg([
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    manifestPath,
    '-an',
    '-vf',
    `fps=30,scale=${VIEWPORT_W}:${VIEWPORT_H}:flags=lanczos`,
    '-c:v',
    'libvpx-vp9',
    '-crf',
    '34',
    '-b:v',
    '1400k',
    '-maxrate',
    '1900k',
    '-bufsize',
    '2800k',
    '-deadline',
    'good',
    '-cpu-used',
    '2',
    '-row-mt',
    '1',
    '-pix_fmt',
    'yuv420p',
    finalWebmPath,
  ]);
  const finalKb = Math.round(statSync(finalWebmPath).size / 1024);
  console.log(`[capture] Saved optimized ${finalWebmPath} (${finalKb} KB)`);

  // Extract 3 inspection frames (start, mid, late) to tmpDir for visual QA
  for (const [idx, sec] of ['0.4', '3.6', '6.6'].entries()) {
    const inspectPath = resolve(tmpDir, `${spec.id}-check-${idx + 1}.png`);
    runFfmpeg(['-ss', sec, '-i', finalWebmPath, '-frames:v', '1', inspectPath]);
  }
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  const profileDir = resolve(tmpDir, 'chrome-profile');
  const chromeProc = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--enable-unsafe-webgpu',
      '--use-gl=angle',
      '--use-angle=metal',
      '--ignore-gpu-blocklist',
      '--force-device-scale-factor=1',
      `--window-size=${VIEWPORT_W},${VIEWPORT_H}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    const cdp = await connectCDP(CDP_PORT);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT_W,
      height: VIEWPORT_H,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const filterId = process.argv[2];
    const targets = filterId ? SCENE_SCRIPTS.filter((s) => s.id === filterId) : SCENE_SCRIPTS;

    for (const spec of targets) {
      await captureScene(cdp, spec);
    }
    console.log('\n[capture] All previews generated cleanly!');
  } finally {
    chromeProc.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

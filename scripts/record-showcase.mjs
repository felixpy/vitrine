#!/usr/bin/env node
/**
 * Universal deterministic frame-by-frame showcase video recorder for Vitrine scenes.
 *
 * Drives ThreeWebGPUViewport via `window.__STAGE__.setManualLoop(true)` and
 * `window.__STAGE__.stepFrame(1 / fps)` so every frame advances by an exact
 * fixed timestep (zero frame drops, zero VFR judder), piping lossless PNG
 * frames straight into FFmpeg (H.264 High@L4.2, yuv420p TV-range BT.709, +faststart).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const DEFAULT_CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CHROME_BIN = process.env.CHROME_BIN || DEFAULT_CHROME_BIN;
const CDP_PORT = Number(process.env.SHOWCASE_CDP_PORT || 9246);

const SCENE_PRESETS = {
  'three-snowy-river': {
    initialShot: 1,
    duration: 15,
    cues: [
      { at: 0.17, call: 'launchHeron' },
      { at: 0.17, call: 'pulseLantern' },
      { at: 2.2, call: 'triggerRipple', args: [undefined, undefined, 1.55] },
      { at: 4.5, shot: 2 },
      { at: 5.83, call: 'triggerRipple', args: [undefined, undefined, 1.6] },
      { at: 6.33, duration: 3.5, orbit: [165, -12] },
      { at: 8.25, call: 'triggerRipple', args: [undefined, undefined, 1.5] },
      { at: 10.6, shot: 1 },
      { at: 12.33, call: 'triggerRipple', args: [undefined, undefined, 1.55] },
    ],
  },
  'three-impossible-portals': {
    initialShot: 1,
    duration: 15,
    cues: [
      { at: 0, call: 'setDoorYaw', args: [-0.82] },
      { at: 0, timeScale: 1.31 },
      { at: 5.0, duration: 5.0, orbit: [140, -10] },
      { at: 10.5, shot: 1 },
      { at: 14.8, timeScale: 1.0 },
    ],
  },
  'three-leopard-battlefield': {
    initialShot: 1,
    duration: 15,
    cues: [
      { at: 0.5, call: 'triggerTracerBurst', args: [5] },
      { at: 2.1, call: 'fireMainGun' },
      { at: 4.4, shot: 2 },
      { at: 5.6, call: 'triggerApRicochet' },
      { at: 6.2, duration: 3.6, orbit: [150, -10] },
      { at: 10.2, shot: 1 },
      { at: 11.4, call: 'triggerArtilleryStrike' },
    ],
  },
  'three-cirrus-flight': {
    initialShot: 1,
    duration: 15,
    cues: [
      { at: 0.0, call: 'setRegion', args: ['swiss-alps'] },
      { at: 0.0, call: 'setWeather', args: ['golden-cumulus'] },
      { at: 2.8, shot: 2 },
      { at: 5.4, shot: 4 },
      { at: 7.4, shot: 1 },
      { at: 7.4, call: 'setWeather', args: ['thunderstorm'] },
      { at: 10.0, shot: 2 },
      { at: 10.0, call: 'setWeather', args: ['imc-storm'] },
      { at: 12.4, shot: 1 },
      { at: 12.4, call: 'setRegion', args: ['sf-bay'] },
      { at: 12.4, call: 'setWeather', args: ['golden-cumulus'] },
      { at: 12.4, call: 'setTimeOfDay', args: [11, 248] },
    ],
  },
};

function printHelp() {
  console.log(`Usage:
  pnpm record:showcase <scene-slug> [options]

Options:
  --duration <sec>             Video duration in seconds (default: preset or 15)
  --fps <num>                  Locked output frame rate (default: 60)
  --size <WxH>                 Output resolution (default: 1920x1080)
  --shots <list>               Comma-separated camera shots, e.g. 1,2,1 or 1,3,2,1
  --orbit <dx,dy>              Smoothstep OrbitControls drag arc in pixels, e.g. 165,-12
  --orbit-window <start,end>   Start/end seconds for --orbit (default: middle third)
  --zoom <deltaY>              Smooth mouse-wheel zoom applied over --orbit-window
  --plan <file.json>           Custom JSON director timeline (cues with at/shot/call/orbit/zoom)
  --handle <@name>             Optional X watermark handle (e.g. @gofelixpy)
  --watermark-pos <pos>        Watermark corner: tr | br | tl | bl (default: tr)
  --fast                       Use JPEG q=98 pipe instead of lossless PNG (~4x faster draft)
  --out <path>                 Output MP4 path (default: exports/<slug>-1080p.mp4)
  --base-url <url>             Running dev/preview server URL (default: http://localhost:5173)
  -h, --help                   Show this help

Examples:
  pnpm record:showcase three-snowy-river --handle @gofelixpy
  pnpm record:showcase three-leopard-battlefield --shots 1,2,3,1 --orbit 180,-12 --duration 14
  pnpm record:showcase three-impossible-portals --plan ./my-plan.json --handle @gofelixpy

Custom JSON plan schema:
  {
    "initialShot": 1,
    "duration": 15,
    "cues": [
      { "at": 0.2, "call": "launchHeron" },
      { "at": 4.5, "shot": 2 },
      { "at": 6.3, "duration": 3.5, "orbit": [165, -12] },
      { "at": 10.6, "shot": 1 }
    ]
  }`);
}

function parsePair(raw, flagName) {
  const parts = String(raw).split(',').map(Number);
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid ${flagName} value "${raw}". Expected two numbers like "165,-12".`);
  }
  return [parts[0], parts[1]];
}

function parseArgs(argv) {
  const opts = {
    slug: '',
    duration: null,
    fps: 60,
    width: 1920,
    height: 1080,
    shots: null,
    orbit: null,
    orbitWindow: null,
    zoom: null,
    planPath: null,
    handle: '',
    watermarkPos: 'tr',
    fast: false,
    outPath: '',
    baseUrl: process.env.PREVIEW_BASE_URL || 'http://localhost:5173',
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      return opts;
    }
    if (arg === '--fast') {
      opts.fast = true;
      continue;
    }
    if (!arg.startsWith('--') && !opts.slug) {
      opts.slug = arg;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined) {
      throw new Error(`Missing value for flag ${arg}`);
    }
    i += 1;
    switch (arg) {
      case '--duration':
        opts.duration = Number(next);
        break;
      case '--fps':
        opts.fps = Number(next);
        break;
      case '--size': {
        const match = /^(\d+)x(\d+)$/i.exec(next);
        if (!match) throw new Error(`Invalid --size "${next}". Expected WxH (e.g. 1920x1080).`);
        opts.width = Number(match[1]);
        opts.height = Number(match[2]);
        break;
      }
      case '--shots':
        opts.shots = next
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n >= 1);
        break;
      case '--orbit':
        opts.orbit = parsePair(next, '--orbit');
        break;
      case '--orbit-window':
        opts.orbitWindow = parsePair(next, '--orbit-window');
        break;
      case '--zoom':
        opts.zoom = Number(next);
        break;
      case '--plan':
        opts.planPath = resolve(process.cwd(), next);
        break;
      case '--handle':
        opts.handle = next.trim();
        break;
      case '--watermark-pos':
        if (!['tr', 'br', 'tl', 'bl'].includes(next)) {
          throw new Error(`Invalid --watermark-pos "${next}". Expected tr, br, tl, or bl.`);
        }
        opts.watermarkPos = next;
        break;
      case '--out':
        opts.outPath = resolve(process.cwd(), next);
        break;
      case '--base-url':
        opts.baseUrl = next.replace(/\/$/, '');
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

function buildPlan(opts) {
  if (opts.planPath) {
    const parsed = JSON.parse(readFileSync(opts.planPath, 'utf8'));
    return {
      initialShot: Number(parsed.initialShot ?? 1),
      duration: Number(opts.duration ?? parsed.duration ?? 15),
      cues: Array.isArray(parsed.cues) ? parsed.cues : [],
    };
  }

  const hasCustomCamera = Boolean(opts.shots?.length || opts.orbit || opts.zoom !== null);
  if (hasCustomCamera) {
    const duration = Number(opts.duration ?? 15);
    const shots = opts.shots?.length ? opts.shots : [1];
    const cues = [];

    if (shots.length > 1) {
      const segment = duration / shots.length;
      for (let i = 1; i < shots.length; i++) {
        cues.push({ at: Number((segment * i).toFixed(3)), shot: shots[i] });
      }
    }

    const [winStart, winEnd] = opts.orbitWindow ?? [
      Number((duration * 0.34).toFixed(3)),
      Number((duration * 0.66).toFixed(3)),
    ];
    const winDur = Math.max(0.5, winEnd - winStart);

    if (opts.orbit) {
      cues.push({ at: winStart, duration: winDur, orbit: opts.orbit });
    }
    if (opts.zoom !== null && Number.isFinite(opts.zoom)) {
      cues.push({ at: winStart, duration: winDur, zoom: opts.zoom });
    }

    return { initialShot: shots[0] ?? 1, duration, cues };
  }

  const preset = SCENE_PRESETS[opts.slug];
  if (preset) {
    return {
      initialShot: preset.initialShot,
      duration: Number(opts.duration ?? preset.duration),
      cues: preset.cues,
    };
  }

  const duration = Number(opts.duration ?? 15);
  return {
    initialShot: 1,
    duration,
    cues: [
      { at: duration * 0.25, duration: duration * 0.45, orbit: [180, -10] },
      { at: duration * 0.76, shot: 1 },
    ],
  };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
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
      }
    });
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
      // Retry until Chrome CDP is listening
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for Chrome CDP');
}

async function renderWatermarkPng(cdp, outputPath, width, height, handle, pos) {
  const posCss = {
    tr: 'top: 38px; right: 44px;',
    br: 'bottom: 44px; right: 44px;',
    tl: 'top: 38px; left: 44px;',
    bl: 'bottom: 44px; left: 44px;',
  }[pos];

  const escapedHandle = handle
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    background: transparent !important;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }
  .wm {
    position: fixed;
    ${posCss}
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 10px 20px 10px 16px;
    border-radius: 999px;
    background: rgba(8, 12, 18, 0.58);
    border: 1px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }
  .wm svg {
    width: 19px;
    height: 19px;
    display: block;
    fill: rgba(255, 255, 255, 0.94);
    flex-shrink: 0;
  }
  .wm span {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Helvetica Neue", sans-serif;
    font-size: 19px;
    font-weight: 500;
    letter-spacing: 0.015em;
    color: rgba(255, 255, 255, 0.94);
    line-height: 1;
    transform: translateY(-0.5px);
  }
</style>
</head>
<body>
  <div class="wm">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
    <span>${escapedHandle}</span>
  </div>
</body>
</html>`;

  await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
    color: { r: 0, g: 0, b: 0, a: 0 },
  });
  await cdp.send('Page.navigate', {
    url: `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
  });
  await sleep(350);
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
  });
  writeFileSync(outputPath, Buffer.from(shot.data, 'base64'));
  await cdp.send('Emulation.setDefaultBackgroundColorOverride');
}

function writePipe(stream, buffer) {
  return new Promise((res, rej) => {
    const ok = stream.write(buffer, (err) => {
      if (err) rej(err);
    });
    if (ok) {
      res();
    } else {
      stream.once('drain', res);
    }
  });
}

function serializeArg(value) {
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.slug) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const plan = buildPlan(opts);
  const fps = Math.max(15, Math.min(120, Math.round(opts.fps)));
  const totalFrames = Math.max(1, Math.round(plan.duration * fps));
  const outMp4 = opts.outPath || resolve(rootDir, 'exports', `${opts.slug}-${opts.height}p.mp4`);
  const tmpDir = `/tmp/vitrine-showcase-${opts.slug}`;

  mkdirSync(dirname(outMp4), { recursive: true });
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });

  // Pre-compile frame-indexed triggers & continuous camera motion tracks
  const instantByFrame = new Map();
  const orbitTracks = [];
  const zoomTracks = [];

  for (const cue of plan.cues) {
    const startFrame = Math.max(0, Math.min(totalFrames - 1, Math.round((cue.at ?? 0) * fps)));
    if (cue.orbit) {
      const spanFrames = Math.max(2, Math.round((cue.duration ?? 2.5) * fps));
      orbitTracks.push({
        startFrame,
        endFrame: Math.min(totalFrames - 1, startFrame + spanFrames),
        dx: Number(cue.orbit[0]),
        dy: Number(cue.orbit[1]),
        easing: cue.easing === 'linear' ? 'linear' : 'smoothstep',
      });
    }
    if (typeof cue.zoom === 'number' && Number.isFinite(cue.zoom)) {
      const spanFrames = Math.max(2, Math.round((cue.duration ?? 1.5) * fps));
      zoomTracks.push({
        startFrame,
        endFrame: Math.min(totalFrames - 1, startFrame + spanFrames),
        deltaY: cue.zoom,
      });
    }
    if (
      cue.shot !== undefined ||
      cue.call !== undefined ||
      cue.timeScale !== undefined ||
      cue.js !== undefined
    ) {
      const list = instantByFrame.get(startFrame) ?? [];
      list.push(cue);
      instantByFrame.set(startFrame, list);
    }
  }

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
      `--window-size=${opts.width},${opts.height}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let ffmpegProc = null;

  try {
    const cdp = await connectCDP(CDP_PORT);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const watermarkPath = opts.handle ? resolve(tmpDir, 'watermark.png') : null;
    if (watermarkPath) {
      await renderWatermarkPng(
        cdp,
        watermarkPath,
        opts.width,
        opts.height,
        opts.handle,
        opts.watermarkPos,
      );
      console.log(`[watermark] Rendered ${opts.handle} (${opts.watermarkPos})`);
    }

    const url = `${opts.baseUrl}/scenes/${opts.slug}?clean=1&shot=${plan.initialShot}`;
    console.log(
      `[record] ${opts.slug} -> ${opts.width}x${opts.height} @ ${fps}fps (${plan.duration}s = ${totalFrames} frames)`,
    );
    await cdp.send('Page.navigate', { url });

    for (let i = 0; i < 80; i++) {
      const ready = await cdp.eval(`
        Boolean(
          window.__STAGE__ &&
          window.__STAGE__.sceneId === ${JSON.stringify(opts.slug)} &&
          typeof window.__STAGE__.stepFrame === 'function' &&
          window.__STAGE__.getCanvas() &&
          window.__STAGE__.getCanvas().width >= ${opts.width}
        )
      `);
      if (ready) break;
      await sleep(250);
    }

    // Let WebGPU pipelines and PMREM settle, then switch to deterministic manual stepping
    await sleep(1400);
    await cdp.eval(`window.__STAGE__.setManualLoop(true)`);
    for (let w = 0; w < 12; w++) {
      await cdp.eval(`window.__STAGE__.stepFrame(${1 / fps})`);
    }

    const inputCodec = opts.fast ? 'mjpeg' : 'png';
    const captureFormat = opts.fast ? { format: 'jpeg', quality: 98 } : { format: 'png' };

    const ffmpegArgs = [
      '-y',
      '-f',
      'image2pipe',
      '-vcodec',
      inputCodec,
      '-framerate',
      String(fps),
      '-i',
      '-',
    ];

    const bt709FilterTail =
      'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,' +
      'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';

    if (watermarkPath) {
      ffmpegArgs.push(
        '-i',
        watermarkPath,
        '-filter_complex',
        `[0:v]format=rgba[base];[base][1:v]overlay=0:0:format=auto,${bt709FilterTail}[out]`,
        '-map',
        '[out]',
      );
    } else {
      ffmpegArgs.push('-vf', bt709FilterTail);
    }

    ffmpegArgs.push(
      '-an',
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
      String(fps * 2),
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
      outMp4,
    );

    ffmpegProc = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffmpegStderr = '';
    ffmpegProc.stderr.on('data', (chunk) => {
      ffmpegStderr += chunk.toString();
    });
    const ffmpegDone = new Promise((res, rej) => {
      ffmpegProc.on('close', (code) => {
        if (code === 0) res();
        else rej(new Error(`ffmpeg exited with code ${code}:\n${ffmpegStderr}`));
      });
    });

    const centerX = opts.width * 0.5;
    const centerY = opts.height * 0.5;
    const tStart = Date.now();

    for (let f = 0; f < totalFrames; f++) {
      // 1. Fire instant director cues for this exact frame
      const cues = instantByFrame.get(f);
      if (cues) {
        for (const cue of cues) {
          if (cue.shot !== undefined) {
            await cdp.eval(`window.__STAGE__.call('setShot', ${Number(cue.shot)})`);
          }
          if (cue.call !== undefined) {
            const argExpr = Array.isArray(cue.args)
              ? `, ${cue.args.map(serializeArg).join(', ')}`
              : '';
            await cdp.eval(`window.__STAGE__.call(${JSON.stringify(cue.call)}${argExpr})`);
          }
          if (typeof cue.timeScale === 'number') {
            await cdp.eval(`window.__STAGE__.setTimeScale(${cue.timeScale})`);
          }
          if (typeof cue.js === 'string' && cue.js.trim()) {
            await cdp.eval(cue.js);
          }
        }
      }

      // 2. Apply frame-locked smoothstep OrbitControls gimbal tracks
      for (const track of orbitTracks) {
        if (f === track.startFrame) {
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: centerX,
            y: centerY,
            button: 'left',
            buttons: 1,
            clickCount: 1,
          });
        } else if (f > track.startFrame && f <= track.endFrame) {
          const u = (f - track.startFrame) / (track.endFrame - track.startFrame);
          const ease = track.easing === 'linear' ? u : u * u * (3 - 2 * u);
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: centerX + track.dx * ease,
            y: centerY + track.dy * ease,
            button: 'left',
            buttons: 1,
          });
          if (f === track.endFrame) {
            await cdp.send('Input.dispatchMouseEvent', {
              type: 'mouseReleased',
              x: centerX + track.dx,
              y: centerY + track.dy,
              button: 'left',
              buttons: 0,
              clickCount: 1,
            });
          }
        }
      }

      // 3. Apply frame-locked smooth wheel zoom tracks
      for (const track of zoomTracks) {
        if (f >= track.startFrame && f < track.endFrame) {
          const stepDelta = track.deltaY / (track.endFrame - track.startFrame);
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x: centerX,
            y: centerY,
            deltaX: 0,
            deltaY: stepDelta,
          });
        }
      }

      // 4. Advance exact 1/fps timestep and pipe frame directly to FFmpeg
      await cdp.eval(`window.__STAGE__.stepFrame(${1 / fps})`);
      const shot = await cdp.send('Page.captureScreenshot', {
        ...captureFormat,
        fromSurface: true,
      });
      await writePipe(ffmpegProc.stdin, Buffer.from(shot.data, 'base64'));

      if ((f + 1) % (fps * 3) === 0 || f + 1 === totalFrames) {
        const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
        console.log(`[render] ${f + 1}/${totalFrames} frames (${elapsedSec}s elapsed)`);
      }
    }

    ffmpegProc.stdin.end();
    await ffmpegDone;

    const sizeMb = (statSync(outMp4).size / (1024 * 1024)).toFixed(2);
    console.log(`[done] Saved ${outMp4} (${sizeMb} MB, ${totalFrames} frames @ ${fps}fps)`);
  } finally {
    if (ffmpegProc && !ffmpegProc.killed) {
      ffmpegProc.kill('SIGKILL');
    }
    chromeProc.kill('SIGKILL');
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

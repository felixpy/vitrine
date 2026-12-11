import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

export const DEFAULT_CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const CHROME_BIN = process.env.CHROME_BIN || DEFAULT_CHROME_BIN;
export const CDP_PORT = Number(process.env.SHOWCASE_CDP_PORT || 9246);

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export class CDPClient {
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

export function launchChrome({
  chromeBin = CHROME_BIN,
  cdpPort = CDP_PORT,
  profileDir,
  width,
  height,
}) {
  return spawn(
    chromeBin,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--enable-unsafe-webgpu',
      '--use-gl=angle',
      '--use-angle=metal',
      '--ignore-gpu-blocklist',
      '--force-device-scale-factor=1',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
}

export async function connectCDP(port) {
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

export async function renderWatermarkPng(cdp, outputPath, width, height, handle, pos) {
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

export async function waitForStageReady(cdp, slug, width) {
  for (let i = 0; i < 80; i++) {
    const ready = await cdp.eval(`
      Boolean(
        window.__STAGE__ &&
        window.__STAGE__.sceneId === ${JSON.stringify(slug)} &&
        typeof window.__STAGE__.stepFrame === 'function' &&
        window.__STAGE__.getCanvas() &&
        window.__STAGE__.getCanvas().width >= ${width}
      )
    `);
    if (ready) break;
    await sleep(250);
  }
}

function serializeArg(value) {
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

export async function applyFrameDirector(
  cdp,
  { frame, instantByFrame, orbitTracks, zoomTracks, centerX, centerY },
) {
  const cues = instantByFrame.get(frame);
  if (cues) {
    for (const cue of cues) {
      if (cue.shot !== undefined) {
        await cdp.eval(`window.__STAGE__.call('setShot', ${Number(cue.shot)})`);
      }
      if (cue.call !== undefined) {
        const argExpr = Array.isArray(cue.args) ? `, ${cue.args.map(serializeArg).join(', ')}` : '';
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

  for (const track of orbitTracks) {
    if (frame === track.startFrame) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: centerX,
        y: centerY,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
    } else if (frame > track.startFrame && frame <= track.endFrame) {
      const u = (frame - track.startFrame) / (track.endFrame - track.startFrame);
      const ease = track.easing === 'linear' ? u : u * u * (3 - 2 * u);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: centerX + track.dx * ease,
        y: centerY + track.dy * ease,
        button: 'left',
        buttons: 1,
      });
      if (frame === track.endFrame) {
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

  for (const track of zoomTracks) {
    if (frame >= track.startFrame && frame < track.endFrame) {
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
}

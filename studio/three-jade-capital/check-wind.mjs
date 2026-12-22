import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  connectCDP,
  launchChrome,
  sleep,
  waitForStageReady,
} from '../../scripts/record-showcase/browser-recorder.mjs';

const slug = 'three-jade-capital';
const width = 1440,
  height = 810;
const base = process.env.PREVIEW_BASE_URL ?? 'http://localhost:5173';
const profileDir = await mkdtemp(join(tmpdir(), 'jade-capital-wind-'));
const chrome = launchChrome({ cdpPort: 0, profileDir, width, height });
const stopped = once(chrome, 'exit');
let cdp;
try {
  // Use the port chosen for this temporary profile, even during another capture.
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    const message = await readFile(join(profileDir, 'DevToolsActivePort'), 'utf8').catch(() => '');
    port = Number.parseInt(message, 10);
    if (!port) await sleep(100);
  }
  assert(port, 'Chrome did not start');
  cdp = await connectCDP(port);
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (e) => errors.push(e.exceptionDetails.text));
  cdp.on('Runtime.consoleAPICalled', (e) => {
    if (e.type === 'error') errors.push(e.args[0]?.value ?? e.type);
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    mobile: false,
    deviceScaleFactor: 1,
  });
  await cdp.send('Page.navigate', { url: base + '/scenes/' + slug + '?clean=1' });
  await waitForStageReady(cdp, slug, 640, 360);
  await cdp.eval('window.__STAGE__.setManualLoop(true)');
  await cdp.eval('window.__STAGE__.reset()');
  const advance = (n, step) =>
    cdp.eval(`(async()=>{
     for(let i=0;i<${n};i++)await window.__STAGE__.stepFrame(${step});
  })()`);
  // Clear of water, rooftops and visitors. Compare lossless captures from the
  // same GPU so the test needs neither a platform-specific reference nor a tolerance.
  for (const [shot, x, y] of [
    [1, 94, 449],
    [2, 75, 505],
    [3, 578, 589],
    [4, 214, 598],
    [5, 420, 635],
    [6, 78, 461],
    [7, 1001, 35],
    [8, 842, 615],
    [9, 80, 44],
    [10, 1042, 421],
    [11, 973, 0],
  ]) {
    assert(await cdp.eval(`window.__STAGE__.call('setShot',${shot})`));
    const patch = async () =>
      (
        await cdp.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          clip: { x, y, width: 208, height: 118, scale: 1 },
        })
      ).data;
    await advance(12, 0);
    const reference = await patch();
    for (let i = 0; i < 8; i++) {
      await advance(1, 0);
      assert(reference === (await patch()), `Shot ${shot} flickers at phase ${i}`);
    }
    await advance(30, 0.1);
    assert(reference !== (await patch()), `No visible wind in shot ${shot}`);
    console.log('Stable at rest and moving with wind in shot', shot);
  }
  assert.deepEqual(errors, []);
} finally {
  cdp?.ws.close();
  if (chrome.exitCode === null) chrome.kill('SIGTERM');
  await stopped;
  await rm(profileDir, { recursive: true, force: true, maxRetries: 3 });
}

import { DisposableBag } from '@engine/core/disposable';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { procession, projectedGuest } from '@scenes/three-jade-capital/walkers';
import { frameView, shotKey, shots } from '@scenes/three-jade-capital/framing';
import {
  axisPoint,
  districts,
  depthScale,
  heightScale,
  landingDepth,
  stairLength,
} from '@scenes/three-jade-capital/layout';
import { startOptions } from '@scenes/three-jade-capital/options';
import { planeReflection } from '@scenes/three-jade-capital/polish';
import { viewResolution } from '@scenes/three-jade-capital/resolution';
import { worldToImage } from '@scenes/three-jade-capital/temporal';
import { viewpoints, holdSeconds } from '@scenes/three-jade-capital/viewpoints';
import { Matrix3, PerspectiveCamera, Scene, Vector3 } from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';

class Canvas extends EventTarget {
  style = { cursor: '' };
  clientHeight = 720;
  captured: number | null = null;
  setPointerCapture(id: number) {
    this.captured = id;
  }
  hasPointerCapture(id: number) {
    return this.captured === id;
  }
  releasePointerCapture(id: number) {
    if (this.hasPointerCapture(id)) this.captured = null;
  }
  closest() {
    return null;
  }
}

afterEach(() => vi.unstubAllGlobals());

function prepare() {
  const keys = new EventTarget(),
    canvas = new Canvas();
  vi.stubGlobal('window', keys);
  vi.stubGlobal('HTMLElement', Canvas);
  const camera = new PerspectiveCamera(55, 16 / 9, 0.12, 36000);
  const disposables = new DisposableBag();
  const options = { ...startOptions };
  const cut = vi.fn(),
    changed = vi.fn();
  const views = viewpoints(
    { camera, canvas, disposables } as unknown as ThreeWebGPUContext,
    options,
    changed,
    cut,
  );
  views.setShot(1);
  const press = (code: string, mods: Record<string, boolean> = {}) =>
    keys.dispatchEvent(
      Object.assign(new Event('keydown', { cancelable: true }), { code, ...mods }),
    );
  const pointer = (type: string, x: number, y = 100, pointerType = 'touch') =>
    canvas.dispatchEvent(
      Object.assign(new Event('pointer' + type), {
        clientX: x,
        clientY: y,
        isPrimary: true,
        pointerType,
        button: 0,
        buttons: type === 'down' || (type === 'move' && canvas.captured === 1) ? 1 : 0,
        pointerId: 1,
      }),
    );
  const mouse = (type: string, x: number, y: number) => pointer(type, x, y, 'mouse');
  return { views, options, press, cut, changed, pointer, mouse, camera, disposables, canvas };
}

it('keeps the Taiwei roof in frame from the gallery, stair and pine terrace at every aspect', () => {
  const { views, camera, disposables } = prepare();
  const hall = districts[0];
  const at = stairLength + landingDepth;
  const run = hall.span * depthScale.throne;
  const ridge = axisPoint(0, at + run * 0.5, hall.y + hall.span * heightScale.throne);
  const eaves = [-1, 1].flatMap((side) =>
    [0, run].map((d) => axisPoint(side * hall.span * 0.5, at + d, hall.y + hall.span * 0.114)),
  );
  try {
    for (const ratio of [1440 / 700, 16 / 9, 1.58, 1.42, 4 / 3, 1.28, 0.54, 0.48, 0.38]) {
      camera.aspect = ratio;
      for (const shot of [1, 2, 5, 6, 9, 10, 11]) {
        views.setShot(shot);
        const points = [ridge, ...eaves].map((p) => new Vector3(...p).project(camera));
        const label = shots[shot - 1]!.name + ' at ' + ratio;
        if (shot === 6 && ratio <= 1.3) {
          expect(Math.max(...points.map((p) => p.x)), label).toBeLessThan(-1);
          continue;
        }
        expect(
          Math.max(...points.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))),
          label,
        ).toBeLessThan(0.964);
        expect(Math.min(...points.map((p) => p.z)), label).toBeGreaterThan(0);
      }
    }
  } finally {
    disposables.dispose();
  }
});

it('holds each framing, including the stair procession, until a deliberate cut', () => {
  const { views, options, press, disposables } = prepare();
  try {
    expect(shots.slice(0, 4).map((s) => s.name)).toEqual([
      'Colonnade',
      'Ascent',
      'Wangyue',
      'Falls',
    ]);
    expect(shots.map((_, i) => shotKey(i)).join('')).toBe('1234567890P');
    press('Numpad0');
    expect(views.getCamera().shot).toBe(10);
    press('KeyP', { ctrlKey: true });
    expect(views.getCamera().shot).toBe(10);
    for (const [i, frame] of shots.entries()) {
      const shortcut = shotKey(i);
      press((shortcut === 'P' ? 'Key' : 'Digit') + shortcut);
      const view = views.getCamera();
      expect(view.shot).toBe(i + 1);
      expect(view.eye).toEqual(frame.eye);
      expect(view.aim).toEqual(frame.aim);
      for (const key of ['KeyW', 'ShiftLeft', 'ArrowUp', 'Space', 'KeyQ']) press(key);
      views.update(3600);
      expect(views.getCamera()).toEqual(view);
    }
    expect(options.sequence).toBe(false);
    press('ArrowRight');
    expect(views.getCamera().shot).toBe(1);
    press('ArrowLeft');
    expect(views.getCamera().shot).toBe(shots.length);
    press('Digit3', { metaKey: true });
    expect(views.getCamera().shot).toBe(shots.length);
  } finally {
    disposables.dispose();
  }
});

it('turns only during a left drag and holds the exact angle on release', () => {
  const { views, camera, mouse, cut, canvas, press, disposables } = prepare();
  try {
    const home = views.getCamera();
    const initial = camera.quaternion.clone();
    mouse('move', 1160, 200);
    expect(views.update(0)).toBe(false);
    expect(views.update(1 / 60)).toBe(false);
    expect(views.getCamera()).toEqual(home);
    mouse('leave', 1280, 160);
    views.update(2);
    expect(views.getCamera()).toEqual(home);
    mouse('down', 100, 500);
    mouse('move', 1200, 80);
    views.update(1);
    const stop = initial.angleTo(camera.quaternion);
    expect(stop).toBeLessThan(0.34);
    expect(stop).toBeGreaterThan(0.25);
    mouse('move', 1110, 140);
    expect(views.update(1 / 60)).toBe(true);
    const atRelease = views.getCamera();
    mouse('up', 1110, 140);
    mouse('move', 110, 470);
    expect(views.update(1 / 60)).toBe(false);
    expect(views.getCamera()).toEqual(atRelease);
    expect(canvas.captured).toBeNull();
    views.update(2);
    const pinned = views.getCamera();
    expect(initial.angleTo(camera.quaternion)).toBeLessThan(stop);
    expect(pinned.aim).not.toEqual(home.aim);
    expect(pinned.eye).toEqual(home.eye);
    mouse('leave', 1281, 360);
    views.update(2);
    expect(views.getCamera()).toEqual(pinned);
    expect(cut).toHaveBeenCalledTimes(1);
    press('Digit1');
    expect(views.getCamera()).toEqual(home);
  } finally {
    disposables.dispose();
  }
  expect(canvas.style.cursor).toBe('');
  mouse('move', 60, 40);
  expect(views.update(1)).toBe(false);
});

it('ignores hover during playback, handles cancelled drags and respects custom framing', () => {
  const { views, press, mouse, options, canvas, disposables } = prepare();
  try {
    press('KeyT');
    for (const [i, shot] of shots.entries()) {
      expect(views.getCamera().aim).toEqual(shot.aim);
      mouse('move', 1230, 120);
      views.update(holdSeconds);
      expect(views.getCamera().shot).toBe(((i + 1) % shots.length) + 1);
    }
    const first = views.getCamera();
    mouse('down', 640, 360);
    mouse('move', 642, 361);
    expect(options.sequence).toBe(true);
    mouse('move', 832, 416);
    expect(options.sequence).toBe(false);
    views.update(0.2);
    const atCancel = views.getCamera();
    expect(atCancel.aim).not.toEqual(first.aim);
    mouse('cancel', 880, 440);
    mouse('move', 140, 20);
    views.update(2);
    expect(canvas.captured).toBeNull();
    expect(views.getCamera()).toEqual(atCancel);
    mouse('down', 600, 500);
    press('Digit2');
    expect(canvas.captured).toBeNull();
    mouse('up', 360, 410);
    expect(views.getCamera().aim).toEqual(shots[1]!.aim);
    views.setCamera([1, 2, 3], [9, 8, 7], 40);
    mouse('move', 25, 23);
    mouse('down', 444, 11);
    mouse('up', 44, 299);
    expect(views.update(1)).toBe(false);
    expect(views.getCamera().aim).toEqual([9, 8, 7]);
  } finally {
    disposables.dispose();
  }
});

it('ignores stray moves, secondary buttons and drag events after losing focus', () => {
  const { views, mouse, canvas, disposables } = prepare();
  const send = (type: string, button: number, buttons: number, pointerId = 1) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        clientX: 998,
        clientY: 48,
        isPrimary: true,
        pointerType: 'mouse',
        button,
        buttons,
        pointerId,
      }),
    );
  try {
    send('pointermove', -1, 1);
    send('pointerdown', 2, 2);
    send('pointermove', -1, 2);
    expect(canvas.captured).toBeNull();
    expect(views.update(1)).toBe(false);
    mouse('down', 640, 400);
    send('pointermove', -1, 1, 2);
    expect(views.update(1)).toBe(false);
    mouse('move', 770, 306);
    expect(views.update(1 / 60)).toBe(true);
    const held = views.getCamera();
    for (const cause of ['blur', 'lostpointercapture', 'no-button']) {
      mouse('down', 770, 306);
      if (cause === 'blur') window.dispatchEvent(new Event('blur'));
      else send(cause === 'no-button' ? 'pointermove' : cause, -1, 0);
      expect(canvas.captured).toBeNull();
      send('pointermove', -1, 1);
      mouse('up', 110, 45);
      expect(views.update(1)).toBe(false);
      expect(views.getCamera()).toEqual(held);
    }
  } finally {
    disposables.dispose();
  }
});

it('reprojects cloud and roof samples along the same ray across a turn without baking in jitter', () => {
  const { camera, views, mouse, disposables } = prepare();
  const lens = new Matrix3();
  const project = (p: Vector3) => {
    const v = p.clone().project(camera);
    return new Vector3(v.x * 0.5 + 0.5, 0.5 - 0.5 * v.y, 1);
  };
  try {
    for (const i of [1, 3, 7, 8, 10]) {
      views.setShot(i);
      const previous = worldToImage(camera, new Matrix3(), lens);
      const rays = [0.8, 89, 6300].map((d, k) =>
        new Vector3(k * 0.42 - 0.39, k * 0.19 - 0.1, -1)
          .multiplyScalar(d)
          .applyMatrix4(camera.matrixWorld),
      );
      const initial = rays.map(project);
      mouse('down', 640, 360);
      mouse('up', 490, 280);
      views.update(1);
      const current = rays.map(project);
      camera.projectionMatrix.elements[8] = 0.001;
      camera.projectionMatrix.elements[9] = -0.0007;
      const backward = previous.multiply(worldToImage(camera, new Matrix3(), lens).invert());
      for (const [k, uv] of current.entries()) {
        uv.applyMatrix3(backward);
        expect(uv.divideScalar(uv.z).distanceTo(initial[k]!)).toBeLessThan(1e-8);
      }
    }
  } finally {
    disposables.dispose();
  }
});

it('reframes for aspect changes, validates camera input and drops history exactly on cuts', () => {
  const { views, camera, disposables, cut } = prepare();
  try {
    views.resize();
    expect(cut).toHaveBeenCalledTimes(1);
    expect(views.setCamera([0, 0, 0], [0, 0, 0])).toBe(false);
    expect(views.setCamera([0, 0, NaN], [0, 0, 1])).toBe(false);
    expect(views.setShot(1.5)).toBe(false);
    expect(views.setShot(shots.length + 1)).toBe(false);
    camera.aspect = 0.48;
    views.resize();
    expect(views.getCamera().eye).toEqual(frameView(1, 0.48)!.eye);
    expect(cut).toHaveBeenCalledTimes(2);
    expect(views.setCamera([1, 2, 3], [0, 2, 4], 23)).toBe(true);
    camera.aspect = 2;
    views.resize();
    expect(views.getCamera().eye).toEqual([1, 2, 3]);
    expect(cut).toHaveBeenCalledTimes(4);
  } finally {
    disposables.dispose();
  }
});

it('preserves the selected lens when the viewport reapplies a pixel budget', () => {
  const { views, camera, disposables, cut } = prepare();
  try {
    for (const aspect of [16 / 9, 0.46]) {
      camera.aspect = aspect;
      views.resize();
      for (const i of shots.keys()) {
        views.setShot(i + 1);
        const view = views.getCamera();
        const projection = camera.projectionMatrix.clone();
        cut.mockClear();
        camera.fov = 55;
        camera.updateProjectionMatrix();
        views.resize();
        expect(views.getCamera()).toEqual(view);
        expect(camera.projectionMatrix.equals(projection)).toBe(true);
        expect(cut).not.toHaveBeenCalled();
      }
    }
  } finally {
    disposables.dispose();
  }
});

it('advances only at hold boundaries and yields to direct input', () => {
  const { views, options, press, disposables, pointer, canvas, cut } = prepare();
  try {
    press('KeyT');
    views.update(holdSeconds - 0.01);
    expect(views.getCamera().shot).toBe(1);
    views.update(0.011);
    expect(views.getCamera().shot).toBe(2);
    views.update(holdSeconds * shots.length);
    expect(views.getCamera().shot).toBe(2);
    pointer('down', 402);
    pointer('cancel', 200);
    pointer('up', 200);
    expect(options.sequence).toBe(true);
    pointer('down', 570);
    pointer('up', 233);
    expect(options.sequence).toBe(false);
    expect(views.getCamera().shot).toBe(3);
    pointer('down', 100);
    pointer('up', 101);
    expect(views.getCamera().shot).toBe(3);
    canvas.dispatchEvent(new Event('dblclick'));
    expect(cut).toHaveBeenLastCalledWith(4);
    pointer('down', 101);
    pointer('up', 264);
    expect(views.getCamera().shot).toBe(3);
    pointer('down', 402);
    pointer('up', 460, 516);
    expect(views.getCamera().shot).toBe(3);
  } finally {
    disposables.dispose();
  }
  press('ArrowRight');
  canvas.dispatchEvent(new Event('dblclick'));
  expect(views.getCamera().shot).toBe(3);
});

it('reuses a reflected view for small turns and refreshes it at the border or on a cut', () => {
  const { camera, disposables, mouse, views } = prepare();
  const renderer = {
    getClearColor: vi.fn(),
    getClearAlpha: () => 1,
    setClearColor: vi.fn(),
    setRenderTarget: vi.fn(),
    render: vi.fn(),
  };
  const ctx = {
    camera,
    disposables,
    scene: new Scene(),
    renderer,
  } as unknown as ThreeWebGPUContext;
  const mirror = planeReflection(ctx, 158, 2, 992);
  const render = () => mirror.render(worldToImage(camera, new Matrix3(), new Matrix3()).invert());
  try {
    expect(render()).toBe(true);
    const basis = mirror.projection.value.clone();
    mouse('down', 1001, 310);
    mouse('move', 1010, 315);
    mouse('up', 1010, 315);
    expect(views.update(1)).toBe(true);
    expect(render()).toBe(false);
    expect(mirror.projection.value.equals(basis)).toBe(true);
    mouse('down', 400, 300);
    mouse('up', 900, 350);
    views.update(1);
    expect(render()).toBe(true);
    expect(mirror.projection.value.equals(basis)).toBe(false);
    expect(render()).toBe(false);
    mirror.invalidate();
    expect(render()).toBe(true);
    mirror.resize(1440, 700, 0.516);
    expect(render()).toBe(true);
    expect(renderer.render).toHaveBeenCalledTimes(4);
  } finally {
    disposables.dispose();
  }
});

it('uses cloud sampling before reallocating the presentation buffers and ignores short hitches', () => {
  const budgets: number[] = [];
  const resolution = viewResolution((n) => budgets.push(n));
  const load = (count: number, ms: number) => {
    for (let i = 0; i < count; i++) resolution.observe(ms);
  };
  load(2, 34);
  load(64, 16.667);
  expect(resolution.tier()).toBe(0);
  expect(resolution.draft()).toBe(false);
  load(28, 40);
  expect(resolution.draft()).toBe(true);
  expect(budgets).toEqual([]);
  load(56, 40);
  expect(budgets).toEqual([1474560, 921600]);
  load(3450, 16.667);
  expect(resolution.tier()).toEqual(0);
  expect(budgets).toEqual([1474560, 921600, 1474560, 2073600]);
});

it('allows returning pairs to pass in the gallery, on the stairs and in the covered bridges', () => {
  const { advance, citizens } = procession();
  let closest = Infinity;
  for (let t = 0; t < 3600; t += 7.75) {
    advance(t);
    for (const [i, a] of citizens.entries()) {
      for (let j = i + 1; j < citizens.length; j++) {
        const b = citizens[j]!;
        if (a.path === b.path)
          closest = Math.min(closest, a.location.distanceToSquared(b.location));
      }
    }
  }
  expect(Math.sqrt(closest)).toBeGreaterThan(0.8);
});

it('keeps the distant figures small and turned away throughout each composition', () => {
  const { camera, views, disposables } = prepare();
  const { citizens, advance } = procession();
  const head = new Vector3(),
    foot = new Vector3();
  let largest = 0,
    rear = 1;
  try {
    for (const aspect of [0.38, 0.48, 0.67, 0.88, 1, 1.23, 1.51, 1.62, 16 / 9, 1440 / 700, 2.4]) {
      camera.aspect = aspect;
      for (const i of shots.keys()) {
        views.setShot(i + 1);
        let peak = 0;
        for (let t = 0; t <= 3600; t += 19.75) {
          advance(t);
          for (const visitor of citizens) {
            const p = visitor.location;
            if (camera.position.distanceTo(p) > 1180 || !projectedGuest(visitor, camera)) continue;
            head.copy(p);
            head.y += visitor.height;
            head.project(camera);
            foot.copy(p).project(camera);
            if (Math.abs(head.x) > 1 || Math.abs(head.y) > 1 || Math.abs(head.z) > 1) continue;
            const dx = p.x - camera.position.x;
            const dz = p.z - camera.position.z;
            const facing = dx * Math.sin(visitor.facing) + dz * Math.cos(visitor.facing);
            rear = Math.min(rear, facing / Math.hypot(dx, dz));
            const height = Math.abs(foot.y - head.y) * 0.5;
            largest = Math.max(largest, height);
            if (t === 0) peak = Math.max(peak, height);
          }
        }
        if ([1, 2, 6].includes(i + 1)) expect(peak).toBeGreaterThan(0.002);
      }
    }
    expect(largest).toBeLessThan(0.02);
    expect(rear).toBeGreaterThanOrEqual(Math.cos(Math.PI / 6));
  } finally {
    disposables.dispose();
  }
});

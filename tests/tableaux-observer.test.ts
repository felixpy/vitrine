import { DisposableBag } from '@engine/core/disposable';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { observer } from '@scenes/three-tableaux/splats/observer';
import { gardenTrack } from '@scenes/three-tableaux/works/where-heaven-rests/observer';
import { Matrix4, Vector2, Vector4 } from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

function fixture(fixed = false, detail?: { x: number; y: number; zoom: number }) {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: '' },
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ left: 40, top: 80, width: 512, height: 512 }),
  });
  const disposables = new DisposableBag();
  const travel = vi.fn();
  const touch = vi.fn(() => true);
  const lens = new Vector4(0, 0, 1, 0),
    frame = new Vector4(1024, 1024, 1, 0);
  const eye = observer(
    { canvas, disposables } as unknown as ThreeWebGPUContext,
    {
      lens,
      frame,
      turn: new Vector2(),
      scope: new Vector4(),
      impacts: new Matrix4(),
    } as Parameters<typeof observer>[1],
    vi.fn(),
    travel,
    touch,
    detail,
    fixed ? undefined : gardenTrack,
  );
  const sample = (time: number, dt = 0) => {
    frame.w = time;
    eye.update(dt);
    return lens.clone();
  };
  const send = (type: string, x: number, y = 300, pointerType = 'mouse', pointerId = 1) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), { pointerId, button: 0, pointerType, x, y }),
    );
  return { eye, sample, send, travel, touch, disposables, canvas };
}

it('keeps automatic parallax independent of hover, mouse down and hand tremor', () => {
  const { sample, send, touch, disposables, canvas } = fixture();
  expect(canvas.style.cursor).toBe('zoom-in');
  const start = sample(0);
  const next = sample(2);
  expect(next.x).not.toBe(start.x);
  send('pointermove', 510, 120);
  expect(sample(2)).toEqual(next);
  send('pointerdown', 510, 120);
  send('pointermove', 508, 121);
  expect(sample(2)).toEqual(next);
  send('pointerup', 508, 121);
  expect(touch).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), true);
  disposables.dispose();
  expect(canvas.style.cursor).toBe('');
});

it('adds relative drag to the running camera and returns without a click or a gallery change', () => {
  const { sample, send, touch, travel, disposables } = fixture();
  const base = sample(2);
  send('pointerdown', 490);
  send('pointermove', 421);
  const held = sample(2);
  expect(held.x).toBeLessThan(base.x);
  send('pointerup', 421);
  const easing = sample(2, 1 / 60);
  expect(easing.x).toBeGreaterThan(held.x);
  expect(easing.x).toBeLessThan(base.x);
  expect(sample(2)).toEqual(base);
  send('pointerdown', 140);
  send('pointermove', 71);
  expect(sample(2)).toEqual(held);
  send('pointermove', 140);
  send('pointerup', 140);
  expect(sample(2)).toEqual(base);
  expect(touch).not.toHaveBeenCalled();
  expect(travel).not.toHaveBeenCalled();
  send('pointerdown', 150, 270, 'touch');
  send('pointermove', 60, 270, 'touch');
  send('pointerup', 60, 270, 'touch');
  expect(travel).toHaveBeenCalledWith(1);
  disposables.dispose();
});

it('drops a captured drag on cancellation and leaves the point cloud directly rotatable', () => {
  const { eye, sample, send, travel, touch, disposables } = fixture();
  const base = sample(4);
  send('pointerdown', 130);
  send('pointermove', 246, 224);
  expect(sample(4)).not.toEqual(base);
  send('lostpointercapture', 246, 224);
  expect(sample(4)).toEqual(base);
  expect(travel).not.toHaveBeenCalled();
  expect(touch).not.toHaveBeenCalled();
  eye.setView('Point cloud');
  const angle = sample(4).w;
  send('pointermove', 142);
  expect(sample(4).w).toEqual(angle);
  send('pointerdown', 142);
  send('pointermove', 228);
  send('pointerup', 228);
  expect(sample(4).w).toBeGreaterThan(angle);
  disposables.dispose();
});

it('leaves the camera absolutely still between gestures when the painting has no camera track', () => {
  const { sample, send, touch, disposables } = fixture(true);
  const start = sample(0);
  expect(sample(5)).toEqual(start);
  send('pointerdown', 296, 336);
  send('pointerup', 296, 336);
  expect(touch).toHaveBeenCalledWith(512, 512, true);
  send('pointerdown', 300, 320);
  send('pointermove', 360, 320);
  expect(sample(7).x).toBeGreaterThan(0);
  send('pointerup', 360, 320);
  expect(sample(9)).toEqual(start);
  disposables.dispose();
});

it('distinguishes a tap on the sitter from a stroke and hits the same place at detail scale', () => {
  const { sample, send, touch, disposables } = fixture(true, { x: 520, y: 800, zoom: 3.45 });
  send('pointerdown', 300, 480, 'touch');
  send('pointerup', 300, 480, 'touch');
  expect(sample(0).z).toBeCloseTo(3.45);
  expect(touch).not.toHaveBeenCalled();
  send('pointerdown', 296, 336, 'touch');
  send('pointerup', 296, 336, 'touch');
  expect(touch).toHaveBeenCalledWith(520, 800, true);
  expect(sample(1).z).toBeCloseTo(3.45);
  disposables.dispose();
});

it('never turns a pinch into a wind impulse, ripple or swipe', () => {
  const { sample, send, touch, travel, disposables } = fixture(true);
  send('pointerdown', 210, 310, 'touch', 1);
  send('pointerdown', 390, 310, 'touch', 2);
  send('pointermove', 108, 310, 'touch', 1);
  send('pointermove', 482, 310, 'touch', 2);
  send('pointerup', 108, 310, 'touch', 1);
  send('pointerup', 482, 310, 'touch', 2);
  expect(sample(1).z).toBeGreaterThan(2);
  expect(touch).not.toHaveBeenCalled();
  expect(travel).not.toHaveBeenCalled();
  disposables.dispose();
});

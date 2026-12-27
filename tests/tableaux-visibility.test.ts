import { scatter } from '@scenes/three-tableaux/splats/pigment';
import { copyVisible, visiblePigments } from '@scenes/three-tableaux/splats/visibility';
import { expect, it, vi } from 'vitest';

function plate() {
  const width = 96,
    height = 72,
    n = width * height;
  const atlas = new Uint8Array(n * 2);
  const pixels = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    atlas[i] = i % width < 35 ? 17 : i % width < 44 ? 215 : 80;
    pixels[4 * i] = i & 255;
  }
  return scatter(width, height, pixels, atlas);
}

it('keeps exactly the visible records in their original blend order, including overlaps and ties', () => {
  const batch = plate();
  expect(batch.count).toBeGreaterThan(batch.width * batch.height);
  const out = new Uint32Array(batch.points.length);
  for (const [left, top, right, bottom] of [
    [-4, 0, 121, 72],
    [34, 12, 46, 58],
    [44, 40, 45, 41],
    [95, 71, 97, 72],
    [0, 80, 30, 92],
  ] as const) {
    const expected = [];
    for (let i = 0; i < batch.points.length; i += 4) {
      const xy = batch.points[i]!;
      const x = xy & 65535,
        y = xy >>> 16;
      if (x >= left && x < right && y >= top && y < bottom)
        expected.push(...batch.points.subarray(i, i + 4));
    }
    const count = copyVisible(batch, { left, top, right, bottom }, out);
    expect(count * 4).toBe(expected.length);
    expect(out.subarray(0, count * 4)).toEqual(new Uint32Array(expected));
  }
  expect(copyVisible(batch, { left: 0, top: 0, right: 1, bottom: 2 }, new Uint32Array(7))).toBe(-1);
});

it('reuses a padded window, replaces it after a pan and draws everything for side views and fast motion', () => {
  const batch = plate();
  const visible = visiblePigments(batch, 112);
  const { select, full } = visible;
  expect(select(0, 0, 1, 0)).toBe(full);
  select(0, 0, 4, 0);
  const window = select(0, 0, 4, 0);
  expect(window).not.toBe(full);
  expect(window.instanceCount).toBeLessThan(batch.count / 2);
  const attr = window.getAttribute('pigment');
  if (!('version' in attr)) throw new Error('Expected non-interleaved pigment data');
  const version = attr.version;
  expect(select(4, -5, 4, 0)).toBe(window);
  expect(attr.version).toBe(version);
  expect(select(4, -5, 4, 0.001)).toBe(full);
  expect(select(380, 380, 4, 0)).toBe(full);
  expect(select(380, 380, 4, 0)).toBe(window);
  expect(attr.version).toBeGreaterThan(version);
  expect(attr.updateRanges).toEqual([{ start: 0, count: 4 * window.instanceCount }]);
  for (let i = 0; i < window.instanceCount; i++) {
    const xy = attr.getX(i);
    if ((xy & 65535) > 40 || xy >>> 16 > 30) throw new Error('Stale record in the top-left view');
  }
  expect(select(0, 0, 2, 0)).toBe(full);
  expect(select(0, 0, 2, 0)).toBe(full);
  const dispose = vi.fn();
  for (const geo of [full, window]) geo.addEventListener('dispose', dispose);
  visible.dispose();
  expect(dispose).toHaveBeenCalledTimes(2);
});

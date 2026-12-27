import { Medium } from '../../src/scenes/three-tableaux/splats/relief.ts';
import { side as W } from './source.mjs';

const neighbors = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];

// Split a tuft at the dark valleys between strokes. Grow down from the
// strongest ridges first, along rather than across the local brush tangent.
export function separateStrokes({ tone, kind, gold, luma, attach }) {
  const n = tone.length;
  const eligible = new Uint8Array(n),
    claimed = new Uint8Array(n);
  const seeds = Array.from({ length: 256 }, () => []);
  for (let i = 0; i < n; i++) {
    if (kind[i] !== Medium.foliage) continue;
    const x = i % W,
      y = Math.floor(i / W);
    const near = tone[i] - luma(x, y, 3);
    const wide = tone[i] - luma(x, y, 10);
    const score = 0.58 * near + 0.42 * wide;
    if ((score < 5 && !gold[i]) || tone[i] < 41) continue;
    eligible[i] = 1;
    if (score > 21 || gold[i]) seeds[gold[i] ? 255 : Math.min(254, Math.round(score))].push(i);
  }
  const list = [];
  const totals = { tufts: 0, flowers: 0 };
  for (const row of seeds.toReversed())
    for (const seed of row) {
      if (claimed[seed]) continue;
      const flower = gold[seed] !== 0;
      const sx = seed % W,
        sy = Math.floor(seed / W);
      let a = 0,
        b = 0,
        c = 0;
      for (let y = Math.max(1, sy - 3); y <= Math.min(W - 2, sy + 3); y++)
        for (let x = Math.max(1, sx - 3); x <= Math.min(W - 2, sx + 3); x++) {
          const i = y * W + x,
            h = tone[i + 1] - tone[i - 1],
            v = tone[i + W] - tone[i - W];
          a += h * h;
          b += h * v;
          c += v * v;
        }
      const angle = 0.5 * Math.atan2(-2 * b, c - a);
      const u = Math.cos(angle),
        v = Math.sin(angle);
      const far = sy / W;
      const radius = flower ? 6 + 6 * far : 10 + 15 * far;
      const width = flower ? radius : 2.2 + 1.5 * far;
      list.length = 0;
      list.push(seed);
      claimed[seed] = 1;
      let mx = 0,
        my = 0;
      for (let j = 0; j < list.length; j++) {
        const i = list[j];
        mx += i % W;
        my += Math.floor(i / W);
        for (const step of neighbors) {
          const k = i + step;
          if (!eligible[k] || claimed[k] || gold[k] !== gold[seed]) continue;
          const dx = (k % W) - sx,
            dy = Math.floor(k / W) - sy;
          if (Math.abs(dx * u + dy * v) > radius || Math.abs(dy * u - dx * v) > width) continue;
          claimed[k] = 1;
          list.push(k);
        }
      }
      if (list.length < (flower ? 2 : 6)) continue;
      const variation = (Math.imul(seed, 0x9e3779b9) >>> 16) / 65536;
      // Leave interleaved strokes on the bank. Their dark edges still
      // need a drawn blade to describe when a neighbouring tuft lifts.
      if (!flower && (Math.imul(seed, 0x85ebca6b) >>> 16) / 65536 < 0.27) continue;
      // A short fleck at the top of a blade is supported by its unseen stem.
      // Follow the painted lean, but never hinge a mark above its own tip.
      const extent = Math.min(1, Math.sqrt(list.length) * 0.126);
      const height =
        (16 + 24 * far) * (flower ? 1.25 : 0.62 + 0.46 * extent) * (0.75 + 0.5 * variation);
      const lean = flower ? 0.6 * (variation - 0.5) : 0.61 * u * v * 2;
      const rx = mx / list.length + lean * height;
      const ry = my / list.length + height;
      for (const i of list) attach(i, rx, ry, flower);
      if (flower) totals.flowers++;
      else totals.tufts++;
    }
  return totals;
}

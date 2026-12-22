import { armillary } from './armillary';
import { pagodaCrown } from './insignia';
import type { Point } from './layout';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';
import { plinth } from './vaults';

const halfSide = Math.tan(Math.PI / 8);
const intervals = [28.8, 24.6, 23.2, 22.2, 21.3, 20.3, 31.4];
const spanAt = (i: number) => 45.8 - 3.087 * i;

function roofFace(b: Masonry, r: number, y: number, h: number, inner: number, detail: Detail) {
  const end = inner === 0;
  const rows = detail === 2 ? 9 : detail === 1 ? 4 : 2;
  const columns = detail === 2 ? 14 : detail === 1 ? 6 : 4;
  const lift = Math.min(3.73, r * 0.081);
  const outer = halfSide * r;
  const depth = r - inner;
  const pos = (u: number, v: number): Point => {
    const x = u * 2 - 1;
    const z = r - v * depth;
    const height = y + v * h * (0.317 + 0.683 * v) + lift * x ** 6 * (1 - v) ** 3;
    return [z * halfSide * x, height, z];
  };
  b.sheet(columns, rows, s.tile, pos, 0.841, 1, 1, false, (u, v) => [
    (outer + (r - v * depth) * halfSide * (2 * u - 1)) / 2.64,
    (depth * v) / 1.97,
  ]);
  b.sheet(
    columns,
    1,
    s.bronze,
    (u, v) => {
      const [x, yy, z] = pos(u, 0);
      return [x, yy - (1 - v) * 0.681, z];
    },
    1.328,
  );
  b.sheet(
    columns,
    2,
    s.enamel,
    (u, v) => {
      const [x, yy, z] = pos(u, 0);
      const k = 1 - v * 0.371;
      return [x * k, yy - 0.681 - (yy - y + 0.351) * v, z * k];
    },
    0.756,
    outer * 2,
    r * 0.386,
    true,
  );
  if (end)
    b.sheet(
      1,
      1,
      s.enamel,
      (u, v) => [(2 * u - 1) * outer * 0.63 * (1 - v), y - 1.032, r * 0.63 * (1 - v)],
      1.213,
      outer * 1.26,
      r * 0.63,
      true,
    );
  if (!detail) return;
  const hip = (v: number) => pos(0, v);
  const flared = (off: number) =>
    Array.from({ length: columns + 1 }, (_, i) => {
      const [x, yy, z] = pos(i / columns, 0);
      return [x, yy + off, z + 0.052] as Point;
    });
  b.sweep(flared(0), 0.168, s.edge, 6, 1.6);
  b.sweep(flared(-0.628), 0.122, s.leaf, 5);
  b.sweep(
    Array.from({ length: rows + 1 }, (_, i) => hip(i / rows)),
    0.291,
    s.leaf,
    7,
    1.419,
  );
  const [xx, yy, zz] = hip(0);
  b.sweep(
    [
      [xx + 0.348, yy - 0.224, zz - 0.86],
      [xx, yy + 0.356, zz],
      [xx - 0.424, yy + 1.116, zz + 0.951],
    ],
    [0.616, 0.361, 0.016],
    s.edge,
    7,
    1.637,
  );
  if (detail !== 2) return;
  const beams = end ? 24 : 19;
  for (let i = 0; i < beams; i++) {
    const u = (i + 0.5) / beams;
    const [x, h2] = pos(u, 0);
    const accent = i % 4 === 1;
    b.sweep(
      [
        [x * 0.64, y - 1.257, r * 0.64],
        [x, h2 - 0.812, r + 0.12],
      ],
      0.176,
      accent ? s.leaf : s.wood,
      5,
    );
    b.sweep(
      [
        [x, h2 - 0.391, r],
        [x, h2 - 0.391, r + 0.266],
        [x, h2 - 0.391, r + 0.338],
      ],
      [0.148, 0.231, 0.008],
      s.gilt,
      5,
      1.64,
    );
    if (i % 2 === 0)
      b.sweep(
        Array.from({ length: rows + 1 }, (_, j) => pos(u, j / rows)),
        0.084,
        accent ? s.leaf : s.ridge,
        5,
      );
  }
  b.turned(
    xx + 0.42,
    zz - 0.61,
    [
      [yy - 3.66, 0.036, s.edge],
      [yy - 2.691, 0.128, s.bronze],
      [yy - 2.641, 0.629, s.leaf],
      [yy - 2.47, 0.668, s.edge],
      [yy - 2.31, 0.515, s.bronze],
      [yy - 1.617, 0.368, s.gilt],
      [yy - 1.463, 0.113, s.edge],
      [yy - 0.58, 0.081, s.bronze],
    ],
    12,
  );
}

function deckFace(b: Masonry, r: number, floor: number, detail: Detail) {
  const w = r * halfSide * 2;
  const tread = (u: number, v: number): Point => [(u - 0.5) * w * (1 - v), floor, r * (1 - v)];
  b.sheet(1, 1, s.jade, tread, 0.926, w, r);
  b.sheet(1, 1, s.bronze, (u, v) => [(u - 0.5) * w, floor - 1.063 + 1.063 * v, r]);
  if (!detail) return;
  b.block(0, floor - 0.238, r, w + 0.22, 0.218, 0.431, s.leaf);
  b.block(0, floor - 1.042, r - 0.039, w + 0.137, 0.184, 0.338, s.edge);
  b.block(0, floor + 1.066, r - 0.619, w - 0.54, 0.196, 0.374, s.jade, 1.327);
  b.block(0, floor + 0.326, r - 0.619, w - 0.59, 0.528, 0.134, s.crane);
  const n = detail === 2 ? 7 : 3;
  for (let i = 0; i < n; i++) {
    const x = (i / n - 0.5) * (w - 0.51);
    const main = i === 0;
    b.block(x, floor + 0.636, r - 0.619, 0.252, 1.46, 0.291, s.alabaster);
    if (detail === 2 || main)
      b.turned(
        x,
        r - 0.619,
        [
          [floor + 1.31, 0.176, s.jade],
          [floor + 1.502, main ? 0.361 : 0.194, s.bronze],
          [floor + (main ? 2.192 : 1.789), 0, s.edge],
        ],
        7,
      );
  }
}

export function observatory(b: Masonry, quality: Detail) {
  plinth(b, 97, 97, quality === 2 ? 1 : quality);
  let floor = 0;
  intervals.forEach((interval, i) => {
    const detail = quality === 2 && i < 4 ? 1 : quality;
    const r = spanAt(i);
    const top = i === intervals.length - 1;
    const h = top ? interval : interval * 0.706;
    const deck = spanAt(i + 1) * 0.845;
    for (let side = 0; side < 8; side++) {
      b.place(0, 0, 0, (side * Math.PI) / 4, () => {
        if (!top) shaft(b, r * 0.497, r * 0.668, floor, h, detail);
        portico(b, r * 0.668, floor, h, detail);
        roofFace(
          b,
          r,
          floor + h,
          top ? 23.31 : interval - h - 0.898,
          top ? 0 : deck - 0.34,
          detail,
        );
        if (!top) deckFace(b, deck, floor + interval, detail);
      });
    }
    if (top) {
      armillary(b, floor, detail);
      pagodaCrown(b, floor + h + 23.31, detail);
    }
    floor += interval;
  });
}

function shaft(b: Masonry, r: number, line: number, y: number, h: number, detail: Detail) {
  const width = 2 * r * halfSide;
  const wall = (u: number, v: number): Point => [(u - 0.5) * width, y + v * h, r];
  b.sheet(1, 1, s.door, wall, 1, width, h);
  if (!detail) return;
  const step = width / 4;
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * step;
    b.block(x, y + 0.493 * h, r, step * 0.882, h * 0.739, 0.166, s.screen, 0.851);
    if (detail === 2) {
      b.block(x, y + h * 0.145, r + 0.106, step * 0.854, h * 0.211, 0.169, s.gilt, 0.781);
      b.block(x + step * 0.476, y + h * 0.433, r + 0.157, 0.112, h * 0.84, 0.234, s.leaf);
      b.block(x, y + h * 0.281, r + 0.224, step, 0.131, 0.183, s.edge);
    }
  }
  b.block(0, y + h * 0.755, line - 1.2, line * halfSide * 2.012, h * 0.082, 2.9, s.enamel, 1.523);
}

function portico(b: Masonry, col: number, floor: number, h: number, detail: Detail) {
  const w = halfSide * 2 * col;
  const p = col * 0.0235;
  const top = floor + h;
  b.block(0, top - 1.7, col, w, 1.607, p * 3.02, s.enamel, 1.603);
  for (let k = 0; k < (detail ? 3 : 1); k++) {
    const x = w * (k / 3 - 0.5);
    const tall = h > 30 ? 1.36 : 1;
    b.drum(
      x,
      col,
      floor,
      h - 1.47,
      p * tall,
      s.cinnabar,
      detail === 2 ? 22 : 8,
      p * 0.924 * tall,
      1.275,
    );
    if (!detail) continue;
    b.drum(x, col, floor, 1.28, p * 1.422 * tall, s.gilt, 16, p * 1.213 * tall, 1.394);
    b.drum(x, col, top - 3.726, 1.361, p * 1.348 * tall, s.gilt, 16, p * 1.5 * tall, 1.677);
    b.block(x, top - 2.578, col + 1.204, 2.143, 0.571, 3.918, s.azurite);
    b.block(x, top - 1.983, col + 1.749, 3.893, 0.478, 4.924, s.leaf);
    b.block(x, top - 1.52, col + 2.371, 4.621, 0.469, 4.81, s.gilt, 1.637);
    if (detail === 2) {
      b.block(x, top - 2.289, col + 3.331, 1.239, 1.183, 1.426, s.enamel, 1.673);
      b.block(x, top - 1.672, col + 4.478, 1.79, 0.558, 1.564, s.bronze);
      b.block(x, top - 1.326, col + 4.947, 0.911, 0.756, 1.211, s.gilt);
      for (const a of [-1, 1]) {
        b.sweep(
          [
            [x, top - 4.161, col],
            [x + a * 1.246, top - 2.848, col + 0.849],
            [x + a * 2.411, top - 2.534, col + 1.532],
          ],
          [0.17, 0.21, 0.091],
          s.leaf,
          6,
        );
        b.block(x + a * 1.475, top - 1.912, col + 4.198, 0.537, 0.753, 1.231, s.edge);
      }
      b.turned(
        x,
        col,
        [
          [floor, p * 1.789 * tall, s.jade],
          [floor + 0.316, p * 1.788 * tall, s.alabaster],
          [floor + 0.425, p * 1.416 * tall, s.edge],
          [floor + 1.381, p * 1.107 * tall, s.leaf],
          [floor + 1.577, p * tall, s.bronze],
        ],
        16,
      );
    }
  }
  if (detail) {
    b.block(0, top - 2.569, col + 0.079, w + 0.19, 0.132, p * 3.47, s.leaf);
    b.block(0, top - 1.18, col + 2.156, w + 1.961, 0.394, 2.049, s.enamel, 1.562);
  }
}

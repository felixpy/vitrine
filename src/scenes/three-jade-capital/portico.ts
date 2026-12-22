import { goldCollar, screenJoinery } from './lacquer';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

// A single bracket set tied to the column diameter, with the arms projecting in three steps.
export function bracket(b: Masonry, x: number, y: number, z: number, r: number, rank: number) {
  const paint = [s.enamel, s.azurite, s.gilt, s.enamel];
  const scale = rank === 0 ? 1 : 0.72;
  for (let i = 0; i < 4; i++) {
    const yy = y + (0.68 + 0.987 * i) * r;
    const arm = (1.81 + i * 1.38) * r * scale;
    const offset = (i * 0.903 + 0.073) * r;
    const face = z + offset;
    b.block(x, yy, face, arm, r * 0.781, r * 1.386, paint[i]!);
    b.block(
      x,
      yy - r * 0.39,
      face,
      arm + 0.18 * r,
      r * 0.166,
      r * 1.522,
      i === 1 ? s.leaf : s.edge,
      1.36,
    );
    b.block(
      x,
      yy + r * 0.424,
      z + offset * 0.59,
      r * 0.764,
      r * 0.279,
      offset * 1.25 + 2.19 * r,
      s.cinnabar,
    );
    for (const sign of [-1, 1]) {
      const end = x + sign * arm * 0.422;
      b.block(end, yy + 0.455 * r, face + 0.25 * r, r * 0.81, r * 0.364, 1.17 * r, s.bronze);
      if (rank === 0) {
        b.block(end, yy, face + r * 0.845, 0.614 * r, 0.669 * r, 0.482 * r, s.gilt, 1.33);
        b.block(end, yy - 0.287 * r, face + r * 0.858, 0.71 * r, 0.16 * r, 0.573 * r, s.leaf, 1.5);
      }
    }
  }
  if (rank === 0) {
    b.block(x, y + 0.377 * r, z + 3.14 * r, 1.05 * r, r * 0.924, r * 1.749, s.gilt);
    b.sweep(
      [
        [x, y + 0.39 * r, z + 4.02 * r],
        [x, y + 0.986 * r, z + 3.131 * r],
        [x, y + 4.17 * r, z + 1.984 * r],
      ],
      r * 0.287,
      s.edge,
      6,
    );
  }
}

function lanternWindows(b: Masonry, x: number, z: number, w: number, h: number, style: number) {
  const r = w * 0.014;
  const count = style === 1 ? 4 : 6;
  const pitch = (w * 0.836) / count;
  b.block(x, 0.503 * h, z + r, w * 0.887, h * 0.842, r * 0.78, s.gilt, 1.749);
  b.block(x, 0.502 * h, z + r * 1.514, w * 0.848, h * 0.806, r * 0.735, s.door, 1.24);
  const sill = style === 1 ? 0.231 : 0.314;
  for (let i = 0; i < count; i++) {
    const mid = x + pitch * (i + 0.5 - count * 0.5);
    b.block(
      mid,
      h * (0.891 + sill) * 0.5,
      z + 1.946 * r,
      pitch * 0.913,
      h * (0.883 - sill),
      r * 0.388,
      style === 1 ? s.lamp : s.screen,
      0.906,
    );
    b.block(
      mid,
      h * (0.091 + sill) * 0.5,
      z + 1.937 * r,
      pitch * 0.891,
      h * (sill - 0.109),
      r * 0.341,
      style === 1 ? s.cinnabar : s.gilt,
      1.23,
    );
    b.block(
      mid + pitch * 0.477,
      h * 0.5,
      z + 2.18 * r,
      pitch * 0.102,
      h * 0.811,
      r * 0.616,
      s.cinnabar,
    );
  }
  b.block(x, h * sill, z + 2.193 * r, w * 0.848, r * 1.236, r * 0.931, s.edge);
  b.block(x, h * 0.811, z + 2.15 * r, w * 0.849, r * 1.424, r * 0.94, s.wood);
  b.block(x, h * 0.822, z + 2.31 * r, w * 0.858, r * 0.247, r * 1.043, s.leaf);
}

function screens(
  b: Masonry,
  x: number,
  z: number,
  w: number,
  h: number,
  detail: Detail,
  upper: boolean,
  imperial: boolean,
) {
  const bevel = w * 0.014,
    base = h * 0.086,
    top = h * 0.954;
  b.block(x, h * 0.471, z, w * 0.996, h * 0.954, bevel * 1.94, upper ? s.enamel : s.door, 0.795);
  if (detail !== 2) return;
  const panels = w / h > 1.1 ? 6 : 4;
  const stride = w / panels;
  b.block(x, base, z + bevel, w, bevel * 2.34, bevel * 1.15, s.leaf);
  b.block(x, top, z + bevel, w, bevel * 2.74, bevel * 1.77, s.gilt);
  if (upper) {
    const style = Math.round(Math.abs(x / w)) % 4;
    if (imperial && style !== 0) {
      lanternWindows(b, x, z, w, h, style === 2 ? 2 : 1);
      return;
    }
    b.block(x, h * 0.512, z + bevel, w * 0.852, h * 0.801, bevel * 0.436, s.gilt, 1.875);
    b.block(x, h * 0.512, z + bevel * 1.33, w * 0.792, h * 0.732, bevel * 0.431, s.enamel, 1.026);
    if (imperial) {
      b.block(x, h * 0.506, z + bevel * 1.514, w * 0.58, h * 0.601, bevel * 0.533, s.gilt, 1.757);
      b.block(
        x,
        h * 0.506,
        z + bevel * 1.887,
        w * 0.477,
        h * 0.515,
        bevel * 0.292,
        s.enamel,
        1.163,
      );
      for (const k of [-1, 1]) {
        b.block(
          x + w * 0.429 * k,
          h * 0.506,
          z + bevel * 1.532,
          bevel * 1.992,
          h * 0.88,
          bevel * 1.514,
          s.leaf,
          1.463,
        );
        b.block(
          x,
          h * (0.506 + k * 0.385),
          z + bevel * 1.52,
          w * 0.898,
          h * 0.029,
          bevel * 1.523,
          s.edge,
          1.276,
        );
        for (const a of [-1, 1]) {
          const xx = x + k * w * 0.374;
          const yy = h * (0.506 + a * 0.341);
          b.sweep(
            [
              [xx, yy - h * 0.165 * a, z + bevel * 1.756],
              [xx - k * 0.091 * w, yy - a * h * 0.067, z + bevel * 2.114],
              [xx - k * w * 0.213, yy, z + bevel * 1.867],
            ],
            [bevel * 0.871, bevel * 1.832, bevel * 0.573],
            s.leaf,
            5,
            1.625,
          );
        }
      }
    }
    return;
  }
  if (imperial) screenJoinery(b, x, z, w, h, panels);
  for (let i = 0; i < panels; i++) {
    const mid = x + (i + 0.5 - panels * 0.5) * stride;
    b.block(
      mid,
      0.638 * h,
      z + bevel,
      stride * 0.895,
      0.557 * h,
      bevel * 0.32,
      imperial && Math.round(Math.abs(x / w)) % 3 === 1 ? s.lamp : s.screen,
      0.93,
    );
    b.block(mid, 0.217 * h, z + bevel, stride * 0.885, 0.242 * h, bevel * 0.33, s.gilt, 0.44);
    b.block(mid + stride * 0.48, 0.493 * h, z + bevel, bevel, 0.918 * h, bevel, s.cinnabar);
    b.block(mid, 0.334 * h, z + bevel, stride, bevel * 0.684, bevel, s.edge);
  }
}

export function colonnade(
  b: Masonry,
  w: number,
  d: number,
  y: number,
  h: number,
  count: number,
  detail: Detail,
  upper = false,
  passage: number | 'cross' = 0,
  imperial = false,
) {
  const ratio = upper ? 0.914 : 0.804;
  if (passage === 'cross') {
    const gap = 4.78;
    const a = (w * ratio - gap) * 0.5,
      c = (d * ratio - gap) * 0.5;
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        b.block(
          i * (a + gap) * 0.5,
          y + h * 0.438,
          j * (c + gap) * 0.5,
          a,
          h * 0.876,
          c,
          s.recess,
          0.56,
        );
    b.block(
      0,
      y + (h * 0.876 + 6.69) * 0.5,
      0,
      w * ratio,
      h * 0.876 - 6.69,
      d * ratio,
      s.recess,
      0.61,
    );
  } else if (passage > 0) {
    for (const k of [-1, 1]) {
      const side = (w * ratio - passage) * 0.5;
      b.block(
        k * (passage + side) * 0.5,
        y + h * 0.438,
        0,
        side,
        h * 0.876,
        d * ratio,
        s.recess,
        0.56,
      );
    }
  } else b.block(0, y + h * 0.438, 0, w * ratio, h * 0.876, d * ratio, s.recess, 0.56);
  if (!detail) {
    b.block(0, y + h * 0.88, 0, w, h * 0.237, d, s.azurite);
    b.block(0, y + h * 0.719, 0, w * 1.016, h * 0.046, d * 1.016, s.leaf);
    for (const side of [-1, 1]) {
      const n = Math.min(9, count);
      for (let i = 0; i <= n; i++)
        b.block(
          w * (i / n - 0.5),
          y + h * 0.402,
          side * d * 0.5,
          h * 0.101,
          h * 0.816,
          h * 0.101,
          s.cinnabar,
        );
    }
    return;
  }
  b.block(0, y + h * 0.884, 0, w * 0.994, h * 0.228, d * 0.994, s.wood);
  for (let side = 0; side < 4; side++) {
    const span = side % 2 ? d : w;
    const depth = side % 2 ? w : d;
    const n = side % 2 ? Math.max(3, Math.round((count * d) / w)) : count;
    const pitch = span / n;
    const r = Math.min(h * (imperial ? 0.058 : 0.049), pitch * 0.115);
    const start = h - 5.487 * r,
      edge = depth * 0.5;
    b.place(0, y, 0, side * Math.PI * 0.5, () => {
      b.block(0, start + 0.117 * r, edge, span + r * 3.16, r * 1.246, r * 2.4, s.enamel, 1.28);
      b.block(0, start - 0.562 * r, edge, span + r * 3.71, r * 0.183, r * 2.67, s.edge, 1.18);
      b.block(
        0,
        start + r * 2.191,
        edge + r * 0.576,
        span + r * 4.68,
        r * 3.05,
        r * 2.45,
        s.enamel,
        1.366,
      );
      b.block(
        0,
        start + r * 3.905,
        edge + r * 2.674,
        span + r * 7.62,
        r * 0.774,
        r * 2.67,
        s.bronze,
      );
      b.block(
        0,
        start + r * 4.317,
        edge + r * 2.854,
        span + r * 7.82,
        r * 0.215,
        r * 2.671,
        s.edge,
        1.21,
      );
      for (let i = 0; i < n; i++) {
        const x = pitch * (i - n * 0.5);
        const center = x + pitch * 0.5;
        b.drum(x, edge, 0, start, r, s.cinnabar, detail === 2 ? 20 : 9, r * 0.921, 1.26);
        b.drum(x, edge, start - r * 1.61, r * 1.216, r * 1.069, s.gilt, 12);
        b.drum(x, edge, 0, r * 1.701, r * 1.173, s.bronze, 12);
        if (passage === 'cross' && Math.abs(center) < 2.39) {
          const z = edge * ratio;
          b.place(center, 6.71, 0, 0, () =>
            screens(b, 0, z, pitch, start - 6.71, detail, upper, imperial),
          );
          b.block(0, 6.932, z + 0.149, pitch, 0.583, 0.513, s.enamel, 1.34);
          b.block(0, 6.637, z + 0.161, pitch, 0.109, 0.542, s.leaf);
          for (const sign of [-1, 1]) {
            b.block(2.516 * sign, 3.34, z, 0.369, 6.68, 0.475, s.cinnabar, 1.58);
            b.block(2.422 * sign, 3.34, z + 0.252, 0.064, 6.68, 0.071, s.edge);
            b.block(2.516 * sign, 0.38, z, 0.64, 0.76, 0.88, s.jade);
          }
        } else if (!(
          passage !== 'cross' &&
          passage > 0 &&
          side % 2 === 0 &&
          Math.abs(center) < passage * 0.5
        )) {
          screens(b, center, edge * ratio, pitch, start, detail, upper, imperial);
        }
        if (detail === 2) {
          b.turned(
            x,
            edge,
            [
              [0, r * 1.56, s.jade],
              [r * 0.26, r * 1.68, s.alabaster],
              [r * 0.52, r * 1.67, s.crane],
              [r * 0.637, r * 1.27, s.jade],
              [r * 0.72, r * 1.33, s.edge],
              [r * 1.741, r * 1.239, s.gilt],
              [r * 1.85, r * 1.221, s.leaf],
              [r * 2, r, s.edge],
            ],
            18,
          );
          b.turned(
            x,
            edge,
            [
              [start - r * 1.87, r * 0.927, s.cinnabar],
              [start - r * 1.591, r * 1.14, s.leaf],
              [start - r * 1.471, r * 1.097, s.edge],
              [start - r * 0.47, r * 1.127, s.gilt],
              [start - r * 0.27, r * 1.419, s.leaf],
            ],
            16,
          );
          if (imperial) goldCollar(b, x, start, edge, r);
          bracket(b, x, start, edge, r, 0);
          if (count > 9) bracket(b, center, start, edge, r, 1);
          b.block(
            x,
            start - 0.602 * r,
            edge + r * 0.384,
            r * 2.537,
            r * 0.67,
            r * 2.737,
            s.gilt,
            1.375,
          );
          for (const sign of [-1, 1]) {
            b.sweep(
              [
                [x + sign * r, start - 2.43 * r, edge],
                [x + sign * 1.814 * r, start - 1.127 * r, edge],
                [x + sign * r * 3.3, start - 0.51 * r, edge],
              ],
              [r * 0.209, r * 0.37, r * 0.183],
              s.leaf,
              5,
            );
          }
        } else {
          b.block(
            x,
            start + 1.41 * r,
            edge + 1.522 * r,
            r * 3.88,
            2.35 * r,
            3.61 * r,
            s.gilt,
            1.36,
          );
          b.block(x, start + 2.837 * r, edge + 1.351 * r, r * 5.291, 0.518 * r, 4.55 * r, s.edge);
        }
      }
    });
  }
}

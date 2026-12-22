import { stoneGrade } from './layout';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

const half = 44;
const inset = 50 - half;
const span = 100;
const deck = 12;
const floor = (z: number, covered: boolean) => (covered ? 0 : -stoneGrade * z);
const vault = (cosine: number) => -18.7 + 29.7 * (Math.sqrt(Math.max(0, 1 - cosine * cosine)) - 1);

function crossPassage(
  b: Masonry,
  width: number,
  top: number,
  center: number,
  side: number,
  detail: Detail,
) {
  const spring = top - 60.08,
    cap = top - 50.08;
  const halfOpen = 5.971;
  const n = detail === 2 ? 24 : detail ? 12 : 6;
  b.block(0, top - 25.04, center, 2 * width, 50.08, inset, s.weathered, 0.77);
  for (const k of [-1, 1]) {
    b.block(
      k * (halfOpen + width) * 0.5,
      cap - 465,
      center,
      width - halfOpen,
      930,
      inset,
      s.weathered,
      0.791,
    );
    if (detail)
      b.block(
        k * (halfOpen + width) * 0.5,
        spring,
        center,
        width - halfOpen + 0.763,
        1.662,
        inset,
        s.jade,
      );
  }
  const arch = (u: number) => spring + halfOpen * Math.sin(u * Math.PI);
  const offset = (u: number) => -halfOpen * Math.cos(u * Math.PI);
  b.sheet(
    n,
    1,
    s.weathered,
    (u, v) => [offset(u), arch(u), center + inset * (v - 0.5)],
    0.541,
    halfOpen * 2,
    inset,
  );
  for (const k of [-1, 1]) {
    const z = center + k * inset * 0.5;
    b.sheet(
      n,
      1,
      s.jade,
      (u, v) => [offset(u), arch(u) * (1 - v) + cap * v, z],
      0.947,
      halfOpen * 2,
      10,
      k < 0,
    );
    if (!detail || k !== side) continue;
    b.sheet(
      n,
      1,
      s.alabaster,
      (u, v) => [
        offset(u) * (1 + 0.23 * v),
        spring + (arch(u) - spring) * (1 + 0.23 * v),
        z + 0.023 * k,
      ],
      1.104,
      halfOpen * 2,
      1.42,
      k < 0,
    );
    b.block(0, cap - 2.216, z, 1.917, 4.088, 0.546, s.crane);
  }
}

function truss(b: Masonry, covered: boolean, detail: Detail) {
  const n = detail === 2 ? 42 : detail ? 18 : 6;
  const z = (u: number) => 50 - half * Math.cos(Math.PI * u);
  const y = (u: number) => vault(Math.cos(Math.PI * u)) + floor(z(u), covered);
  const level = (u: number) => floor(z(u), covered) - 4.7;
  const w = 9.8;
  b.sheet(n, 1, s.weathered, (u, v) => [w * (1 - 2 * v), y(u), z(u)], 0.57, 2 * half, w * 2);
  for (const k of [-1, 1]) {
    b.sheet(
      n,
      1,
      s.jade,
      (u, v) => [k * w, y(u) + (level(u) - y(u)) * v, z(u)],
      (_u, v) => 0.993 - 0.389 * v,
      half * 2,
      23,
      k === 1,
    );
    if (detail) {
      b.sheet(
        n,
        1,
        s.alabaster,
        (u, v) => [
          k * (w + 0.142),
          y(u) + v * 0.113 * 29.7 * Math.sin(u * Math.PI),
          z(u) - (50 - z(u)) * v * 0.113,
        ],
        1.15,
        100,
        4,
        k === 1,
      );
      b.block(k * (w + 0.315), y(0.5) + 3.4, 50, 0.864, 8.06, 3.71, s.crane);
      b.block(k * (w + 0.374), y(0.5) + 7.24, 50, 1.15, 1.1, 4.23, s.alabaster);
      if (detail === 2)
        for (const extra of [0, 0.113]) {
          b.sweep(
            Array.from({ length: n + 1 }, (_, i) => {
              const u = i / n;
              return [
                k * (w + 0.192),
                y(u) + extra * 29.7 * Math.sin(u * Math.PI),
                z(u) - (50 - z(u)) * extra,
              ];
            }),
            0.264,
            extra ? s.bronze : s.jade,
            6,
          );
        }
    }
  }
  for (const end of [0, 1]) {
    const top = floor(end * span, covered) - 2.21;
    const center = inset * 0.5 + end * (100 - inset);
    if (covered) crossPassage(b, w, top, center, end === 0 ? 1 : -1, detail);
    else b.block(0, top - 490, center, 2 * w, 980, inset, s.weathered, 0.77);
    b.block(0, top - 5, center, 2 * w + 2, 5.8, inset + 0.1, s.crane);
    b.block(0, top - 49, center, 2 * w + 1.3, 2.18, inset, s.jade);
    if (detail) {
      for (const k of [-1, 1]) {
        b.block(k * w, top - 490, center, 1.34, 979, 3.89, s.jade);
        b.block(k * w, top - 8.1, center, 2.393, 1.37, 5.321, s.bronze);
        b.block(k * w, top - 10.5, center, 1.85, 3.6, 4.56, s.crane);
      }
    }
  }
}

function promenade(b: Masonry, detail: Detail) {
  const c = 10,
    h = 17;
  const n = detail === 2 ? 14 : 5;
  b.block(0, h - 0.57, 50, 25, 1.96, 100, s.wood);
  b.block(0, h - 1.567, 50, 24.91, 0.61, 100, s.enamel, 1.42);
  for (const k of [-1, 1]) {
    const at = (t: number) => h + 5.97 * t * (0.24 + 0.76 * t);
    b.sheet(1, n, s.tile, (u, v) => [k * (1 - v) * 15.7, at(v), u * span], 1.07, 36, 7.5, k === 1);
    b.block(14.17 * k, h - 0.653, 50, 3.06, 1.306, 100, s.bronze);
    b.block(15.52 * k, h - 0.082, 50, 0.58, 0.52, 100, s.edge);
    b.block(11.513 * k, 14.94, 50, 1.4, 1.12, 100, s.gilt);
    if (!detail) continue;
    for (let i = 0; i < 6; i++) {
      const z = ((i + 0.5) * span) / 6;
      b.drum(k * c, z, 0, 14.8, 0.816, s.cinnabar, detail === 2 ? 22 : 8, 0.72);
      b.drum(k * c, z, 0, 1.382, 0.962, s.gilt, 12);
      b.drum(k * c, z, 11.85, 1.467, 0.831, s.gilt, 12);
      b.block(k * c, 13.45, z, 2.3, 1.15, 2.15, s.enamel);
      b.block(k * (c + 0.73), 14.237, z, 3.41, 0.72, 4.13, s.leaf);
      b.block(k * (c + 1.64), 14.872, z, 4.24, 0.73, 5.76, s.enamel, 1.39);
      if (detail === 2) {
        b.block(k * (c + 2.31), 15.244, z, 5.32, 0.48, 6.47, s.gilt);
        b.block(k * (c + 3), 15.599, z, 5.04, 0.364, 7.32, s.edge);
        b.turned(
          k * c,
          z,
          [
            [0, 1.4, s.jade],
            [0.36, 1.31, s.jade],
            [0.47, 1.36, s.alabaster],
            [0.56, 1.047, s.leaf],
            [1.425, 0.966, s.gilt],
            [1.535, 0.864, s.edge],
          ],
          18,
        );
      }
    }
    if (detail === 2)
      for (let i = 0; i < 84; i++) {
        const z = ((i + 0.5) * span) / 84;
        b.sweep(
          [
            [k * 12.1, 15.93, z],
            [k * 15.72, 16.128, z],
          ],
          0.306,
          i % 4 === 0 ? s.leaf : s.azurite,
          6,
        );
      }
  }
  b.block(0, 23.14, 50, 1.23, 0.864, 100, s.bronze);
  b.block(0, 23.67, 50, 1.15, 0.23, 100, s.leaf);
}

export function walkwayGeometry(covered: boolean, detail: Detail) {
  const b = new Masonry();
  truss(b, covered, detail);
  const down = covered ? 0 : span * stoneGrade;
  for (const k of [-1, 1]) {
    b.sheet(
      1,
      1,
      s.crane,
      (u, v) => [k * deck, -down * u - 5.24 * v, span * u],
      1,
      100,
      5.24,
      k < 0,
    );
    for (const [height, width, paint] of [
      [-0.16, 0.57, s.alabaster],
      [-1.08, 0.32, s.bronze],
      [-5.016, 0.761, s.jade],
      [1.315, 0.272, s.alabaster],
    ] as const) {
      b.sweep(
        [
          [k * deck, height, 0],
          [k * deck, height - down, 100],
        ],
        width,
        paint,
        6,
      );
    }
    if (!detail) continue;
    const n = detail === 2 ? 38 : 14;
    for (let i = 0; i < n; i++) {
      const z = ((i + 0.5) * span) / n,
        y = floor(z, covered);
      b.block(k * deck, y + 0.756, z, 0.34, 1.78, 0.34, s.jade);
      if (detail === 2) {
        b.block(k * deck, y + 1.62, z, 0.473, 0.438, 0.473, s.crane);
        b.turned(
          k * deck,
          z,
          [
            [y + 1.83, 0.22, s.jade],
            [y + 2, 0.249, s.jade],
            [y + 2.27, 0.003, s.edge],
          ],
          7,
        );
      }
    }
  }
  b.sheet(
    1,
    1,
    s.weathered,
    (u, v) => [deck * (2 * u - 1), -down * v - 5.21, v * span],
    0.56,
    deck * 2,
    span,
  );
  if (covered || detail !== 2)
    b.sheet(
      10,
      8,
      s.paving,
      (u, v) => [deck * (2 * u - 1), -down * v, v * span],
      1,
      deck * 2,
      span,
      true,
    );
  else
    for (let i = 0; i < 96; i++)
      b.block(
        0,
        (-(i + 0.5) * down) / 96 - 0.23,
        ((i + 0.5) * span) / 96,
        deck * 2,
        0.46,
        span / 96,
        s.paving,
      );
  if (covered) promenade(b, detail);
  return b.finish();
}

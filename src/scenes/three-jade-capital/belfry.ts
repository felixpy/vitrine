import { seal } from './insignia';
import { Masonry, surface as s } from './masonry';
import { bracket } from './portico';
import { roof, type Detail } from './roofs';

function casting(b: Masonry, detail: Detail) {
  const count = detail === 2 ? 96 : detail === 1 ? 48 : 24;
  const profile = [
    [6.55, 0, 0, s.bronze],
    [6.31, 1.414, 0, s.bronze],
    [5.83, 1.537, 0, s.bronze],
    [2.56, 1.856, 0, s.bronze],
    [1.85, 2.15, 0.151, s.bronze],
    [1.44, 2.291, 0.226, s.bronze],
    [1.437, 2.562, 0.226, s.bronze],
    [1.486, 2.612, 0.226, s.edge],
    [1.63, 2.594, 0.217, s.leaf],
    [1.673, 2.513, 0.211, s.bronze],
    [2.185, 2.231, 0.133, s.gilt],
    [2.334, 2.207, 0.104, s.leaf],
    [2.72, 2.121, 0, s.bronze],
    [2.84, 2.099, 0, s.leaf],
    [4.343, 1.926, 0, s.bronze],
    [4.614, 1.931, 0, s.gilt],
    [5.911, 1.823, 0, s.bronze],
    [6.122, 1.783, 0, s.leaf],
    [6.377, 1.623, 0, s.gilt],
    [6.541, 1.407, 0, s.bronze],
    [6.688, 0.948, 0, s.gilt],
    [6.74, 0, 0, s.bronze],
  ] as const;
  // The lower six lobes diminish into the straight section of the bell.
  for (let i = 1; i < profile.length; i++) {
    const [a, r, low] = profile[i - 1]!;
    const [y, rim, high, kind] = profile[i]!;
    b.sheet(
      count,
      1,
      kind,
      (u, v) => {
        const t = u * Math.PI * 2;
        const radius = r + (rim - r) * v;
        return [
          Math.sin(t) * radius,
          a + (y - a) * v + Math.cos(t * 6) * (low + (high - low) * v),
          Math.cos(t) * radius,
        ];
      },
      i <= 5 ? 0.384 : kind === s.bronze ? 0.692 : 1.324,
      2 * Math.PI * r,
      y - a,
    );
  }
  b.sweep(
    Array.from({ length: count / 2 + 1 }, (_, i) => {
      const t = (i * Math.PI * 2) / count;
      return [0.773 * Math.cos(t), 6.702 + Math.sin(t) * 0.872, 0];
    }),
    0.161,
    s.leaf,
    detail === 2 ? 16 : 8,
  );
  if (!detail) return;
  b.turned(
    0,
    0,
    [
      [6.49, 0.94, s.bronze],
      [6.76, 1.148, s.bronze],
      [6.813, 1.021, s.leaf],
    ],
    count,
  );
  for (const [level, radius] of [
    [2.838, 2.107],
    [4.346, 1.948],
    [4.614, 1.938],
    [5.916, 1.826],
    [6.273, 1.706],
  ] as const) {
    b.ring(0, level, 0, radius, 0.047, 0, s.leaf, count, 6);
  }
  for (let i = 0; i < 12; i++)
    b.place(0, 0, 0, (i * Math.PI) / 6, () => {
      if (i % 2 === 0) {
        seal(b, 0, 3.543, 2.043, 0.619, detail);
      } else {
        b.sweep(
          [
            [0, 2.832, 2.095],
            [0, 4.31, 1.938],
          ],
          0.048,
          s.leaf,
          6,
        );
        if (detail === 2)
          for (const sign of [-1, 1]) {
            b.sweep(
              [
                [sign * 0.151, 2.832, 2.095],
                [sign * 0.151, 4.314, 1.938],
              ],
              0.019,
              s.edge,
              6,
            );
          }
      }
      b.sweep(
        [
          [0, 4.603, 1.937],
          [0, 5.902, 1.821],
        ],
        0.038,
        s.leaf,
        6,
      );
      for (let row = 0; row < 3; row++)
        for (let j = 0; j < 3; j++) {
          const y = 4.88 + row * 0.388;
          const z = 1.912 - 0.033 * row;
          b.place(0, 0, 0, ((j + 0.5) * Math.PI) / 18, () => {
            b.sweep(
              [
                [0, y, z - 0.069],
                [0, y, z + 0.041],
                [0, y, z + 0.143],
                [0, y, z + 0.169],
              ],
              [0.113, 0.123, 0.081, 0.001],
              s.leaf,
              detail === 2 ? 11 : 5,
              1.37,
            );
          });
        }
      if (detail !== 2) return;
      const loop: [number, number, number][] = [];
      for (let j = 0; j <= 20; j++) {
        const a = (Math.PI * j) / 120;
        loop.push([2.323 * Math.sin(a), 2.047 + 0.165 * Math.cos(a * 6), 2.323 * Math.cos(a)]);
      }
      b.sweep(loop, 0.026, s.edge);
      b.sweep(
        [
          [0, 6.439, 1.472],
          [0, 6.799, 0.921],
          [0, 6.865, 0.427],
        ],
        [0.077, 0.094, 0.031],
        s.bronze,
        7,
      );
    });
}

function yoke(b: Masonry, detail: Detail) {
  b.block(0, 7.545, 0, 19.401, 0.654, 0.961, s.wood);
  b.block(0, 7.873, 0, 19.271, 0.247, 1.078, s.gilt);
  for (const k of [-1, 1]) {
    b.block(k * 0.731, 7.409, 0, 0.263, 0.628, 1.006, s.bronze);
    b.block(k * 5.742, 7.306, 0, 0.91, 0.932, 7.966, s.enamel);
    b.block(k * 5.742, 6.849, 0, 1.093, 0.169, 7.97, s.leaf);
    if (detail)
      for (const sign of [-1, 1]) {
        b.sweep(
          [
            [k * 0.403, 6.651, sign * 0.312],
            [k * 1.17, 6.856, sign * 0.126],
            [k * 1.14, 7.823, sign * 0.396],
          ],
          [0.14, 0.119, 0.066],
          s.leaf,
          8,
        );
        b.sweep(
          [
            [k * 5.739, 5.25, sign * 2.38],
            [k * 5.739, 6.066, sign * 1.92],
            [k * 5.739, 6.968, sign * 0.085],
          ],
          [0.256, 0.158, 0.362],
          s.cinnabar,
          7,
        );
      }
  }
}

function columns(b: Masonry, detail: Detail) {
  for (const side of [-1, 1])
    b.place(0, 0, 0, side === 1 ? 0 : Math.PI, () => {
      const z = 2.28;
      const line = 6.685;
      for (const x of [-9.69, -5.742, 5.742, 9.69]) {
        b.drum(x, z, 0, line, 0.411, s.cinnabar, detail === 2 ? 28 : 10, 0.394, 1.247);
        b.drum(x, z, 0, 0.691, 0.737, s.alabaster, 16, 0.591);
        b.drum(x, z, 0.628, 0.51, 0.578, s.gilt, 16, 0.497);
        b.drum(x, z, 5.846, 1, 0.473, s.gilt, 16, 0.592);
        if (detail) {
          b.turned(
            x,
            z,
            [
              [0, 0.886, s.jade],
              [0.247, 0.89, s.jade],
              [0.324, 0.796, s.leaf],
              [0.472, 0.693, s.alabaster],
              [0.603, 0.781, s.jade],
              [0.684, 0.648, s.leaf],
              [0.743, 0.587, s.bronze],
            ],
            24,
          );
          b.drum(x, z, 1.086, 0.127, 0.541, s.leaf, 16);
          b.drum(x, z, 6.344, 0.225, 0.643, s.bronze, 16, 0.804);
          if (detail === 2) bracket(b, x, line, z, 0.416, 0);
        }
      }
      b.block(0, line, z, 21.28, 0.692, 1.027, s.enamel, 1.39);
      b.block(0, line - 0.356, z, 21.616, 0.094, 1.29, s.leaf, 1.59);
      b.block(0, 7.529, z + 0.371, 22.37, 1.227, 1.092, s.azurite, 1.073);
      b.block(0, 8.523, z + 0.848, 24.107, 0.791, 2.203, s.enamel, 1.427);
      b.block(0, 8.222, z + 1.694, 24.381, 0.18, 1.221, s.leaf);
      b.block(0, 8.885, z + 0.228, 23.658, 0.251, 5.016, s.wood);
      if (!detail) return;
      b.block(0, 7.539, z + 1.33, 4.633, 1.749, 0.286, s.gilt, 1.415);
      b.block(0, 7.531, z + 1.48, 4.396, 1.543, 0.127, s.azurite);
      seal(b, 0, 7.567, z + 1.602, 0.8, detail);
      for (const k of [-1, 1]) {
        seal(b, k * 1.469, 7.567, z + 1.566, 0.491, detail);
        b.sweep(
          [
            [k * 5.725, 4.718, z],
            [k * 5.222, 5.818, z],
            [k * 4.408, 6.277, z],
            [k * 2.497, 6.47, z],
          ],
          [0.269, 0.319, 0.333, 0.144],
          s.bronze,
          8,
        );
        for (let i = 0; i < 8; i++) {
          const x = k * (2.842 + i * 1.143);
          b.block(x, 7.436, z + 1.032, 1.036, 0.943, 0.874, s.gilt, 1.518);
          b.block(x, 7.762, z + 1.047, 1.192, 0.143, 1.147, s.edge);
          b.block(x, 7.947, z + 1.23, 0.67, 0.427, 1.105, s.enamel, 1.218);
        }
      }
    });
}

function apron(b: Masonry, detail: Detail) {
  const n = detail === 2 ? 112 : 32;
  const post = (u: number, v: number) => {
    const x = Math.abs((u - 0.5) * 22.04),
      z = Math.abs((v - 0.5) * 6.759);
    const gap = Math.hypot(Math.min(Math.abs(x - 5.742), Math.abs(x - 9.69)), z - 2.28);
    const shade = Math.exp(-Math.max(0, gap - 0.741) * 2.348);
    return (0.789 + 0.17 * Math.min(1, x * 0.103 + z * 0.1)) * (1 - 0.466 * shade);
  };
  b.sheet(n, n / 2, s.court, (u, v) => [(u - 0.5) * 22.04, 0.006, (0.5 - v) * 6.759], post, 22, 7);
  for (const side of [-1, 1]) {
    b.block(side * 11.02, 0, 0, 0.107, 0.026, 6.74, s.bronze);
  }
  b.block(0, 0.001, 3.375, 22.185, 0.035, 0.09, s.bronze);
  b.block(0, -0.128, 3.412, 22.176, 0.249, 0.229, s.crane);
  b.block(0, -0.265, 3.386, 22.186, 0.066, 0.187, s.edge);
}

export function belfry(detail: Detail) {
  const b = new Masonry();
  if (detail) apron(b, detail);
  columns(b, detail);
  yoke(b, detail);
  casting(b, detail);
  roof(b, 26.92, 12.674, 9.396, 3.921, detail);
  return b.finish();
}

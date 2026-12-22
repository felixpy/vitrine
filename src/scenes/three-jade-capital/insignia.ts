import { type Point } from './layout';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

// The seal is deliberately a carved flower, so the panel still reads at an oblique angle.
export function seal(b: Masonry, x: number, y: number, z: number, r: number, detail: Detail) {
  const n = detail === 2 ? 56 : 24;
  const circle = Math.PI * 2;
  b.sheet(n, 1, s.leaf, (u, v) => {
    const t = circle * u,
      rad = r * (1.09 - v * 0.138);
    return [x + rad * Math.cos(t), y + rad * Math.sin(t), z + r * v * 0.177];
  });
  b.sheet(
    n,
    1,
    s.azurite,
    (u, v) => {
      const t = circle * u;
      return [
        x + r * (1 - v) * Math.cos(t),
        y + r * (1 - v) * Math.sin(t),
        z + r * (0.166 - 0.089 * v),
      ];
    },
    0.636,
  );
  const petals = (count: number, outer: number, inside: number, up: number, paint: number) => {
    for (let j = 0; j < count; j++) {
      const a = (j * circle) / count;
      const petal = (u: number, v: number): Point => {
        const t = a + (((u - 0.5) * 0.76 * circle) / count) * Math.sin(Math.PI * v);
        const d = r * ((outer - inside) * v + inside);
        const h = up + 0.196 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
        return [x + d * Math.cos(t), y + d * Math.sin(t), z + r * h];
      };
      b.sheet(detail === 2 ? 5 : 2, detail === 2 ? 7 : 3, paint, petal, 1.45, 1, 1, true);
    }
  };
  petals(12, 0.916, 0.163, 0.172, s.leaf);
  if (detail === 2) petals(8, 0.523, 0.03, 0.32, s.edge);
  b.sheet(
    n,
    4,
    s.leaf,
    (u, v) => {
      const t = circle * u,
        rad = r * 0.236 * (1 - v);
      return [
        x + rad * Math.cos(t),
        y + rad * Math.sin(t),
        z + r * (0.314 + 0.27 * Math.sin(1.57 * v)),
      ];
    },
    1.47,
  );
}

export function tablet(b: Masonry, y: number, z: number, r: number, detail: Detail) {
  b.place(
    0,
    y,
    z,
    0,
    () => {
      b.block(0, 0, 0, 2.67, 3.98, 0.552, s.bronze);
      b.block(0, 0, 0.227, 2.481, 3.827, 0.244, s.gilt, 1.44);
      b.block(0, 0, 0.354, 2.113, 3.307, 0.127, s.recess, 0.53);
      b.block(0, 0, 0.393, 1.967, 3.171, 0.097, s.enamel, 1.47);
      seal(b, 0, 0.13, 0.45, 0.865, detail);
      for (const k of [-1, 1]) {
        b.block(0, k * 1.467, 0.46, 2.079, 0.123, 0.112, s.edge);
        b.block(1.272 * k, 0, 0.381, 0.192, 3.964, 0.212, s.edge);
        if (detail === 2)
          for (let i = 0; i < 8; i++) {
            b.block(1.34 * k, i * 0.472 - 1.672, 0.367, 0.215, 0.214, 0.239, s.gilt);
          }
        b.sweep(
          [
            [1.31 * k, 1.833, 0.344],
            [1.804 * k, 2.29, 0.316],
            [2.26 * k, 2.143, 0.29],
            [2.55 * k, 2.38, 0.26],
          ],
          [0.23, 0.195, 0.12, 0.002],
          s.leaf,
        );
        b.sweep(
          [
            [1.26 * k, -1.93, 0.291],
            [1.626 * k, -1.782, 0.28],
            [1.969 * k, -1.57, 0.21],
            [1.796 * k, -1.215, 0.22],
          ],
          [0.138, 0.172, 0.116, 0.005],
          s.leaf,
        );
      }
    },
    r,
  );
}

export function lintel(b: Masonry, detail: Detail) {
  b.block(0, 21.39, 0, 87, 0.46, 20.3, s.enamel, 1.3);
  for (const face of [0, Math.PI])
    b.place(0, 0, 0, face, () => {
      b.block(0, 23.784, 9.62, 83.1, 3.57, 0.423, s.enamel, 1.44);
      b.block(0, 25.428, 10.085, 86.3, 0.564, 0.74, s.gilt, 1.31);
      b.block(0, 22.418, 10.261, 84, 0.362, 0.565, s.edge);
      b.block(0, 21.613, 10.302, 87.6, 0.591, 0.447, s.gilt);
      if (!detail) return;
      for (let i = -6; i <= 6; i++) {
        const x = i * 2.673;
        b.block(x, 23.75, 9.83, 2.55, 2.067, 0.29, s.gilt, 0.83);
        b.block(x, 23.75, 9.994, 2.218, 1.75, 0.13, s.enamel, 1.46);
        if (detail === 2 && Math.abs(i) > 1) seal(b, x, 23.75, 10.04, 0.766, detail);
      }
      tablet(b, 23.88, 10.437, 1.441, detail);
      for (const sign of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
          const x = sign * (14.122 + j * 2.653);
          b.block(x, 21.746, 10.476, 1.17, 1.975, 2.379, s.enamel, 1.64);
          b.block(x, 22.551, 11.016, 2.369, 0.548, 2.76, s.leaf);
          b.block(x, 23.086, 11.887, 2.613, 0.479, 3.17, s.azurite);
          b.block(x, 23.562, 12.475, 2.72, 0.318, 4.229, s.gilt);
          b.block(x, 24.427, 13.127, 2.372, 1.429, 2.837, s.enamel);
          b.block(x, 25.139, 14.337, 2.43, 0.209, 2.616, s.edge);
        }
        for (const u of [0, 1]) {
          const z = 9.341 + u * 1.461;
          b.sweep(
            [
              [sign * 18.89, 13.49, z],
              [sign * 17.4, 17.469, z],
              [sign * 15.494, 19.566, z],
              [sign * 12.54, 20.863, z],
              [sign * 6.442, 21.656, z],
            ],
            [1.06, 0.863, 0.938, 0.811, 0.24],
            u === 0 ? s.cinnabar : s.leaf,
            8,
          );
        }
      }
    });
}

export function pagodaCrown(b: Masonry, top: number, detail: Detail) {
  const n = detail === 2 ? 32 : detail ? 16 : 9;
  b.turned(
    0,
    0,
    [
      [top - 2.51, 3.47, s.bronze],
      [top, 2.718, s.bronze],
      [top + 1.29, 3.314, s.edge],
      [top + 2.445, 1.764, s.leaf],
      [top + 9.131, 0.873, s.leaf],
      [top + 10.378, 1.511, s.edge],
      [top + 11.285, 0.56, s.bronze],
      [top + 14.45, 0.001, s.edge],
    ],
    n,
  );
  if (!detail) return;
  for (let i = 0; i < 6; i++) {
    const r = 2.414 - i * 0.214,
      y = top + 2.482 + i * 1.159;
    b.turned(
      0,
      0,
      [
        [y, 1.032, s.bronze],
        [y + 0.181, r, s.bronze],
        [y + 0.339, r, s.edge],
        [y + 0.873, 1.219, s.leaf],
      ],
      n,
    );
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const path: Point[] = Array.from({ length: 13 }, (_, j) => {
      const t = j / 12;
      return [17 * t * Math.cos(a), top + 7.311 - 32.384 * t + 6.881 * t * t, 17 * t * Math.sin(a)];
    });
    b.sweep(path, 0.147, s.leaf);
  }
}

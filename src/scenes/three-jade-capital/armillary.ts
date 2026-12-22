import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

const circle = Math.PI * 2;

export function armillary(b: Masonry, floor: number, detail: Detail) {
  const center = floor + 13.641;
  const count = detail === 2 ? 112 : detail === 1 ? 40 : 16;
  b.turned(
    0,
    0,
    [
      [floor, 11.484, s.weathered],
      [floor + 0.821, 11.487, s.alabaster],
      [floor + 0.955, 10.416, s.bronze],
      [floor + 1.426, 10.484, s.gilt],
      [floor + 1.658, 0.001, s.jade],
    ],
    count,
  );
  for (let j = 0; j < 4; j++) {
    const angle = (j * Math.PI) / 2;
    b.place(0, 0, 0, angle, () => {
      b.sweep(
        [
          [0, floor + 1.356, 8.172],
          [0, floor + 3.426, 7.119],
          [0, floor + 6.413, 8.263],
          [0, floor + 9.112, 10.437],
          [0, center, 10.918],
        ],
        [1.396, 1.037, 0.593, 0.67, 0.511],
        s.bronze,
        10,
      );
      if (!detail) return;
      for (const k of [-1, 1]) {
        b.sweep(
          [
            [0, floor + 2.222, 7.119],
            [k * 1.233, floor + 4.661, 8.24],
            [k * 1.976, floor + 6.987, 9.651],
            [k * 2.261, floor + 10.668, 10.64],
            [k * 1.172, center, 10.915],
          ],
          [0.369, 0.276, 0.171, 0.31, 0.177],
          s.leaf,
          8,
        );
      }
      b.turned(
        0,
        7.636,
        [
          [floor + 1.454, 1.7, s.gilt],
          [floor + 2.18, 1.697, s.leaf],
          [floor + 2.99, 1.391, s.bronze],
        ],
        11,
      );
    });
  }
  const ring = (a: number, pitch: number, r: number, tube: number, kind: number) => {
    b.place(0, center, 0, a, () => {
      b.ring(0, 0, 0, r, tube, pitch, kind, count, detail === 2 ? 16 : 7, 1.737);
      if (detail === 2 && r > 9) {
        for (const k of [-1, 1])
          b.ring(
            0,
            k * tube * 0.814 * Math.cos(pitch),
            -k * tube * 0.814 * Math.sin(pitch),
            r + tube * 0.338,
            0.057,
            pitch,
            s.edge,
            count,
            6,
            1.467,
          );
      }
    });
  };
  ring(0, 0, 10.976, 0.489, s.bronze);
  ring(0, Math.PI * 0.5, 10.138, 0.324, s.leaf);
  ring(1.571, Math.PI * 0.5, 9.083, 0.383, s.bronze);
  ring(0.826, 0.47, 8.243, 0.379, s.edge);
  if (!detail) return;
  for (const a of [-0.36, 0.42]) ring(a, Math.PI * 0.5, 7.413, 0.121, s.leaf);
  ring(0.82, 0.47, 7.741, 0.143, s.bronze);
  if (detail === 2) {
    zodiac(b, center);
    compass(b, floor);
    for (const face of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
      b.place(0, floor, 0, face, () => {
        b.turned(
          0,
          7.636,
          [
            [1.728, 1.731, s.leaf],
            [1.876, 1.821, s.edge],
            [1.972, 1.797, s.bronze],
            [2.116, 1.738, s.gilt],
          ],
          24,
        );
        b.turned(
          0,
          10.912,
          [
            [12.18, 0.636, s.bronze],
            [12.276, 0.801, s.leaf],
            [12.54, 0.817, s.gilt],
            [12.641, 0.799, s.bronze],
            [12.719, 0.736, s.leaf],
            [13.61, 0.537, s.edge],
          ],
          18,
        );
        for (const k of [-1, 1]) {
          b.sweep(
            [
              [k * 0.527, 2.319, 8.619],
              [k * 0.629, 3.432, 8.084],
              [k * 0.449, 4.531, 8.084],
              [k * 0.476, 6.07, 8.823],
              [k * 0.317, 7.347, 9.45],
              [k * 0.293, 8.816, 10.876],
              [k * 0.213, 10.39, 11.085],
              [k * 0.268, 12.429, 11.392],
            ],
            [0.16, 0.183, 0.124, 0.096, 0.16, 0.118, 0.09, 0.24],
            s.leaf,
            8,
            1.422,
          );
        }
      });
    }
  }
  b.turned(
    0,
    0,
    Array.from({ length: 13 }, (_, i) => {
      const y = (i * Math.PI) / 12;
      return [center - 1.731 * Math.cos(y), 1.731 * Math.sin(y), s.leaf] as [
        number,
        number,
        number,
      ];
    }),
    24,
  );
  b.drum(0, 0, floor + 1.572, 22.186, 0.174, s.bronze);
  b.turned(
    0,
    0,
    [
      [center + 9.939, 0.41, s.edge],
      [center + 10.636, 0.472, s.bronze],
      [center + 12.298, 0.001, s.leaf],
    ],
    16,
  );
}

function zodiac(b: Masonry, y: number) {
  const mid = 10.976;
  b.turned(
    0,
    0,
    [
      [y - 0.764, mid - 0.393, s.bronze],
      [y - 0.587, mid + 0.694, s.leaf],
      [y + 0.565, mid + 0.694, s.gilt],
      [y + 0.762, mid - 0.382, s.edge],
    ],
    144,
  );
  for (const sign of [-1, 1]) {
    b.ring(0, y + 0.594 * sign, 0, mid + 0.694, 0.12, 0, s.edge, 128, 8, 1.35);
    b.ring(0, y + 0.404 * sign, 0, mid + 0.676, 0.07, 0, s.bronze, 128, 8, 1.41);
  }
  for (let i = 0; i < 144; i++) {
    const a = (i * circle) / 144;
    const primary = i % 12 === 0;
    b.place(0, y, 0, a, () => {
      b.block(
        0,
        0,
        mid + 0.708,
        primary ? 0.619 : 0.05,
        primary ? 0.841 : i % 3 === 0 ? 0.532 : 0.237,
        0.085,
        primary ? s.enamel : s.bronze,
      );
      if (primary) {
        b.ring(0, 0, mid + 0.761, 0.248, 0.061, Math.PI / 2, s.edge, 17, 5, 1.54);
        b.turned(
          0,
          mid + 0.799,
          [
            [-0.117, 0, s.leaf],
            [0, 0.119, s.leaf],
            [0.117, 0.018, s.edge],
          ],
          10,
        );
      }
    });
  }
  for (const spin of [0, 0.82]) {
    b.place(0, y, 0, spin, () => {
      const h = spin ? 8.243 : 10.138;
      const pitch = spin ? 0.47 : Math.PI / 2;
      for (let i = 0; i < 72; i++) {
        const angle = (i * circle) / 72;
        const wide = i % 6 === 0;
        const r = h + (wide ? 0.698 : 0.512);
        const a = Math.cos(angle),
          v = Math.sin(angle);
        b.sweep(
          [
            [h * a, h * v * Math.sin(pitch), h * v * Math.cos(pitch)],
            [r * a, r * v * Math.sin(pitch), r * v * Math.cos(pitch)],
          ],
          wide ? 0.106 : 0.049,
          wide ? s.edge : s.bronze,
          6,
        );
      }
    });
  }
}
function compass(b: Masonry, floor: number) {
  for (const r of [1.742, 2.035, 4.136, 6.79, 7.124, 9.917, 11.627, 12.294, 14.486, 14.687]) {
    const high = r > 11 ? floor : floor + 1.654;
    b.ring(0, high, 0, r, r > 11 ? 0.036 : 0.05, 0, s.bronze, 84, 6);
  }
  for (let j = 0; j < 24; j++) {
    b.place(0, floor + 1.664, 0, (j * circle) / 24, () => {
      const reach = j % 3 === 0 ? 6.616 : 4.36;
      const radius = j % 3 === 0 ? 0.382 : 0.222;
      for (const k of [-1, 1]) {
        b.sheet(
          2,
          8,
          k > 0 ? s.bronze : s.leaf,
          (u, v) => [
            u * k * radius * Math.sin(Math.PI * v) ** 3,
            0.006 * (1 - u),
            2.029 + v * (reach - 2.029),
          ],
          1.223,
          1,
          4,
          k > 0,
        );
      }
    });
  }
}

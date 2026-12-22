import { gildedRidge, hipCrest } from './crest';
import { coverRoof, type Glaze } from './roof-tiles';
import type { Point } from './layout';
import { Masonry, surface as s } from './masonry';

export type Detail = 0 | 1 | 2;
function points(count: number, sample: (t: number) => Point): Point[] {
  return Array.from({ length: count + 1 }, (_, i) => sample(i / count));
}

function crown(b: Masonry, side: number, x: number, y: number, r: number, detail: Detail) {
  b.place(x * side, y, 0, side === 1 ? 0 : Math.PI, () => {
    const curve = points(12, (t) => [
      r * (0.156 + 0.603 * t + 0.383 * Math.sin(4.9 * t)),
      r * (0.08 + 1.872 * t),
      0,
    ]);
    b.sweep(
      curve,
      curve.map((_, i) => r * (0.42 - 0.394 * (i / 12) ** 1.72)),
      s.leaf,
      9,
    );
    b.sweep(
      [
        [0.317 * r, 0.558 * r, 0],
        [-0.258 * r, 0.555 * r, 0],
        [-0.478 * r, 0.273 * r, 0],
        [-0.696 * r, 0.284 * r, 0],
      ],
      [0.445 * r, 0.374 * r, 0.24 * r, 0.148 * r],
      s.bronze,
      8,
    );
    if (detail < 2) return;
    for (const k of [-1, 1]) {
      b.sweep(
        points(10, (t) => [
          r * (-0.45 + 0.83 * t),
          r * (0.475 + 1.12 * t - 0.185 * Math.sin(t * Math.PI * 2)),
          k * r * (0.12 + 0.177 * Math.sin(t * Math.PI)),
        ]),
        0.074 * r,
        s.edge,
      );
      b.sweep(
        points(13, (t) => [
          r * (0.666 + Math.sin(t * Math.PI * 1.91) * 0.434),
          r * (1.33 - t * 0.83),
          k * r * 0.29,
        ]),
        0.066 * r,
        s.edge,
      );
      b.sweep(
        points(7, (t) => [
          r * (-0.089 + 0.096 * t + 0.21 * Math.sin(t * Math.PI)),
          r * (0.696 + 0.832 * t),
          k * r * (0.287 + 0.111 * t),
        ]),
        [0.137, 0.134, 0.156, 0.129, 0.119, 0.102, 0.048, 0.001].map((a) => a * r),
        s.leaf,
      );
      b.turned(
        -r * 0.232,
        k * r * 0.328,
        [
          [r * 0.449, 0.05 * r, s.bronze],
          [r * 0.533, 0.091 * r, s.bronze],
          [r * 0.615, 0.002, s.edge],
        ],
        7,
      );
    }
    for (let j = 0; j < 5; j++) {
      const t = j / 5;
      b.sweep(
        [
          [r * (0.869 - t * 0.27), r * (0.43 + t * 0.72), 0],
          [r * (1.233 - t * 0.397), r * (0.741 + t * 0.991), 0],
          [r * (1.11 - t * 0.49), r * (1.07 + t * 0.994), 0],
        ],
        [0.146 * r, 0.083 * r, 0.001],
        s.leaf,
      );
    }
  });
}

// Each plane follows the curve of the raised corner into a continuous hip.
export function roof(
  b: Masonry,
  width: number,
  depth: number,
  eave: number,
  rise: number,
  detail: Detail,
  imperial = false,
  paint: Glaze = imperial ? s.amber : s.tile,
) {
  const w = width * 0.5,
    d = depth * 0.5,
    ridge = Math.max(0.001, (w - d) * 0.86);
  const edgeLift = rise * 0.182;
  const cols = [6, 14, 34][detail]!,
    rows = [3, 6, 11][detail]!;
  const lip = width * 0.0031;
  const curve = (u: number, v: number, end: boolean): Point => {
    const span = (end ? d : w) * (1 - v) + (end ? 0 : ridge) * v;
    const x = (u * 2 - 1) * span;
    const z = (end ? w : d) * (1 - v) + (end ? ridge : 0) * v;
    const turn = Math.abs(2 * u - 1) ** (end ? 3.8 : 7.4);
    const y = eave + rise * v * (0.374 + 0.626 * v) + edgeLift * (1 - v) ** 3 * turn;
    return [x, y, z];
  };
  for (let face = 0; face < 4; face++) {
    const end = face % 2 === 1;
    const span = end ? depth : width;
    b.place(0, 0, 0, face * Math.PI * 0.5, () => {
      const pt = (u: number, v: number) => curve(u, v, end);
      const monument = width >= 84 || (paint === s.tile && width >= 50);
      const raised = detail === 2 && (monument || paint !== s.tile);
      // The fine courses lie between the modelled barrel tiles. A plane standing
      // in for both needs the pitch of the barrels themselves in its UVs.
      const pitch = monument ? Math.max(0.74, width / 98) : 0.413;
      coverRoof(
        b,
        paint,
        pt,
        span,
        end ? 0 : ridge,
        cols,
        rows,
        raised,
        pitch,
        monument && raised ? 3 : 1,
      );
      b.sheet(
        cols,
        1,
        s.bronze,
        (u, v) => {
          const [x, y, z] = pt(u, 0);
          return [x, y - (1 - v) * lip * 2.36, z];
        },
        0.87,
        span,
        lip * 2.36,
      );
      b.sheet(
        cols,
        2,
        s.wood,
        (u, v) => {
          const [x, y, z] = pt(u, 0);
          return [
            x * (1 - 0.25 * v),
            y - lip * 2.36 - v * (rise * 0.047 + (y - eave)),
            z * (1 - 0.25 * v),
          ];
        },
        (_u, v) => 0.95 - 0.71 * v,
        span,
        depth * 0.12,
        true,
      );
      b.sheet(
        1,
        1,
        s.wood,
        (u, v) => [
          (u - 0.5) * span * 0.75 * (1 - v),
          eave - lip * 2.36 - rise * 0.047,
          (end ? w : d) * 0.75 * (1 - v),
        ],
        0.36,
        span,
        depth * 0.4,
        true,
      );
      if (detail >= 1) {
        b.sweep(
          points(cols, (u) => {
            const [x, y, z] = pt(u, 0);
            return [x, y - (raised ? 0.897 : 0.375) * lip, z];
          }),
          lip * (raised ? 0.293 : 0.523),
          s.edge,
          6,
          1.36,
        );
        b.sweep(
          points(cols, (u) => {
            const [x, y, z] = pt(u, 0);
            return [x, y - 2.03 * lip, z];
          }),
          lip * 0.408,
          s.leaf,
          5,
          1.44,
        );
        b.sweep(
          points(rows + 3, (v) => pt(0, v)),
          lip * 1.15,
          s.bronze,
        );
        if (imperial) hipCrest(b, (t) => pt(0, t), lip, detail);
        const [x, y, z] = pt(0, 0);
        b.sweep(
          [
            [x + lip * 4, y - lip, z - lip * 3],
            [x, y + lip, z],
            [x - lip * 3, y + lip * 4, z + lip * 3],
          ],
          [lip * 1.4, lip, lip * 0.07],
          s.leaf,
        );
        if (detail === 2) {
          b.turned(
            x + lip * 1.13,
            z - lip * 1.13,
            [
              [y - lip * 7.51, 0.043 * lip, s.edge],
              [y - lip * 6.62, 0.317 * lip, s.bronze],
              [y - lip * 6.26, 0.14 * lip, s.leaf],
              [y - lip * 6.13, 1.145 * lip, s.edge],
              [y - lip * 5.89, 1.192 * lip, s.bronze],
              [y - lip * 4.249, 0.793 * lip, s.leaf],
              [y - lip * 3.941, 0.136 * lip, s.edge],
              [y - lip * 1.42, 0.103 * lip, s.bronze],
            ],
            12,
          );
          if (!imperial)
            for (let i = 0; i < 7; i++) {
              const [a, c, g] = pt(0, 0.035 + 0.036 * i);
              const r = lip * (1.26 - 0.067 * i);
              b.turned(
                a,
                g,
                [
                  [c, r, s.bronze],
                  [c + lip * 1.74, r * 0.81, s.leaf],
                  [c + lip * 2.17, r * 1.2, s.edge],
                  [c + lip * 3, r * 0.54, s.bronze],
                  [c + lip * (4.64 + 1.24 * Math.cos(i * 2.309)), 0.001, s.leaf],
                ],
                6,
              );
            }
          const n = Math.floor(span / (width * 0.0127));
          for (let i = 0; i < n; i++) {
            const u = (i + 0.5) / n;
            const [a, c, g] = pt(u, 0);
            b.sweep(
              [
                [a * 0.8, eave - rise * 0.056 - lip * 2.62, g * 0.8],
                [a, c - lip * 2.8, g],
              ],
              [lip * 0.49, lip * 0.67],
              i % 3 === 0 ? s.leaf : s.azurite,
              4,
            );
            b.sweep(
              [
                [a, c - lip * 1.28, g - 0.14 * lip],
                [a, c - lip * 1.28, g + 0.614 * lip],
                [a, c - lip * 1.28, g + lip * 0.751],
              ],
              [lip * 0.566, lip * 0.764, 0.001],
              i % 3 === 0 ? s.edge : s.gilt,
              6,
              1.46,
            );
          }
        }
      }
    });
  }
  const top = eave + rise;
  if (imperial && detail) {
    gildedRidge(b, top, ridge, lip * 6.961, detail);
    return;
  }
  b.block(0, top, 0, ridge * 2 + lip * 2, lip * 2.2, lip * 3.2, s.bronze);
  if (detail) {
    b.block(0, top + lip * 1.36, 0, ridge * 2 + lip * 2, lip * 0.54, lip * 3.76, s.leaf);
    if (ridge > 0.01)
      for (const sign of [-1, 1]) crown(b, sign, ridge * 0.974, top, lip * 7.08, detail);
    else
      b.turned(
        0,
        0,
        [
          [top, lip * 5, s.leaf],
          [top + lip * 5, lip * 1.4, s.leaf],
          [top + lip * 8, lip * 3, s.bronze],
          [top + lip * 13, lip * 1, s.leaf],
          [top + lip * 27, 0, s.edge],
        ],
        9,
      );
  }
}

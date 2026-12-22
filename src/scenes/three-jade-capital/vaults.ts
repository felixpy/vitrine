import { lowerTerrace } from './balcony';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

function foundation(width: number, depth: number) {
  const n = width < 35 ? 1 : depth > 75 ? 3 : 5;
  const between = (width * 0.842) / n;
  const half = between * 0.367;
  const rise = half * 0.981;
  const floor = -5.47;
  const apex = floor - 0.49 * rise;
  const wall = depth * 0.406;
  return { n, between, half, rise, apex, wall, floor };
}

function undercroft(
  b: Masonry,
  width: number,
  reach: number,
  cap: number,
  floor: number,
  outside: number,
  detail: Detail,
) {
  const count = reach > 16 ? 3 : 1;
  const span = (2 * reach) / (count + 0.296);
  const post = span * 0.296;
  const half = (span - post) * 0.5;
  const rise = half * 0.92;
  const spring = cap - 1.28 * rise;
  const steps = detail === 2 ? 24 : detail === 1 ? 12 : 6;
  b.block(0, (floor + cap) / 2, 0, 2 * reach, floor - cap, width, s.weathered, 0.768);
  if (detail && outside) {
    const z = outside * width * 0.5;
    const y = (floor + cap) / 2;
    b.block(0, cap + 0.41, z, 2 * reach, 0.79, 0.375, s.jade);
    b.block(0, cap + 0.67, z, 2 * reach + 0.1, 0.128, 0.586, s.bronze);
    for (let i = 0; i < count; i++) {
      const x = span * (i - (count - 1) / 2);
      b.block(x, y, z, span * 0.726, (floor - cap) * 0.71, 0.25, s.crane);
      for (const side of [-1, 1]) {
        b.block(x + side * span * 0.353, y, z, 0.32, (floor - cap) * 0.746, 0.453, s.jade);
        b.block(x, y + side * (floor - cap) * 0.352, z, span * 0.697, 0.225, 0.432, s.alabaster);
      }
    }
  }
  for (let i = 0; i <= count; i++) {
    const x = span * (i - count / 2);
    b.block(x, cap - 480, 0, post, 960, width, s.weathered, 0.861);
    if (detail) {
      b.block(x, spring + 0.36, 0, post * 1.083, 0.914, width + 0.397, s.jade);
      b.block(x, spring - 0.22, 0, post * 1.105, 0.214, width + 0.64, s.bronze);
      if (outside) {
        const z = width * 0.5 * outside;
        for (const k of [-1, 1])
          b.block(x + k * post * 0.339, spring - 456, z, post * 0.242, 912, 0.714, s.jade);
        b.block(x, (spring + floor) / 2, z, post * 0.812, floor - spring, 0.496, s.jade);
        b.block(x, floor - 0.88, z, post, 1.835, 1.067, s.crane);
      }
    }
    if (i === count) break;
    const axis = x + span / 2;
    const lateral = (u: number) => -Math.cos(Math.PI * u) * half;
    const arc = (u: number) => Math.sin(Math.PI * u) * rise;
    b.sheet(
      steps,
      1,
      s.weathered,
      (u, v) => [axis + lateral(u), spring + arc(u), (v - 0.5) * width],
      0.647,
      span,
      width,
    );
    for (const sign of [-1, 1]) {
      const z = sign * width * 0.5;
      b.sheet(
        steps,
        1,
        s.jade,
        (u, v) => [axis + lateral(u), (spring + arc(u)) * (1 - v) + cap * v, z],
        0.872,
        span,
        cap - spring,
        sign < 0,
      );
      if (!detail || sign !== outside) continue;
      b.sheet(
        steps,
        1,
        s.alabaster,
        (u, v) => [
          axis + lateral(u) * (1 + 0.206 * v),
          spring + arc(u) * (1 + 0.206 * v),
          z + 0.057 * sign,
        ],
        1,
        span,
        1.21,
        sign < 0,
      );
      b.block(axis, cap - 0.645, z, 1.156, 1.274, 0.673, s.crane);
      if (detail === 2) {
        b.sweep(
          Array.from({ length: steps + 1 }, (_, j) => [
            axis + 1.207 * lateral(j / steps),
            spring + 1.207 * arc(j / steps),
            z + sign * 0.086,
          ]),
          0.121,
          s.bronze,
          6,
        );
      }
    }
  }
}

function arcade(b: Masonry, w: number, d: number, detail: Detail) {
  const { n, between, half, rise, apex, wall, floor } = foundation(w, d);
  const pier = between - 2 * half;
  const segments = detail === 0 ? 5 : detail === 1 ? 12 : 32;
  const x = (u: number) => -half * Math.cos(Math.PI * u);
  const y = (u: number) => apex - rise * (1 - Math.sin(Math.PI * u));
  for (let i = 0; i <= n; i++) {
    const mid = (i - n * 0.5) * between;
    const outside = i === 0 ? -1 : i === n ? 1 : 0;
    b.place(mid, 0, 0, Math.PI * 0.5, () =>
      undercroft(b, pier, wall, apex - rise + 0.088, floor, outside, detail),
    );
    if (detail) {
      for (const sign of [-1, 1]) {
        const edge = sign * wall;
        const third = pier * 0.31;
        b.block(mid, floor - 1.02, edge, pier * 1.26, 2.13, 1.9, s.alabaster);
        b.block(mid, floor - 2.28, edge, pier * 1.17, 0.41, 1.7, s.bronze);
        b.block(mid, apex - rise + 0.72, edge, pier * 1.124, 2.17, 1.7, s.crane);
        b.block(mid, apex - rise - 0.78, edge, pier * 1.04, 0.82, 1.54, s.jade);
        for (const k of [-1, 1]) {
          b.block(mid + third * k, apex - rise - 461, edge, pier * 0.29, 921, 1.29, s.jade);
          b.block(
            mid + third * k,
            floor - 2.1 - rise * 0.42,
            edge,
            0.33 * pier,
            rise * 0.89,
            1.25,
            s.jade,
          );
        }
      }
    }
    if (i === n) break;
    const center = mid + between * 0.5;
    b.sheet(
      segments,
      1,
      s.weathered,
      (u, v) => [center + x(u), y(u), (v - 0.5) * wall * 2],
      0.512,
      between,
      wall * 2,
    );
    for (const k of [-1, 1]) {
      const face = k * wall;
      b.sheet(
        segments,
        1,
        s.jade,
        (u, v) => [center + x(u), y(u) * (1 - v) + floor * v, face],
        (_u, v) => 0.91 - 0.42 * v,
        between,
        rise,
        k < 0,
      );
      if (!detail) continue;
      b.sheet(
        segments,
        1,
        s.alabaster,
        (u, v) => [
          center + x(u) * (1 + v * 0.214),
          y(u) + v * rise * 0.214 * Math.sin(u * Math.PI),
          face + k * 0.167,
        ],
        1.05,
        between,
        1.322,
        k < 0,
      );
      b.block(center, apex + 0.692, face + k * 0.331, 1.272, 2.625, 0.65, s.crane);
      b.block(center, apex + 1.973, face + k * 0.428, 1.51, 0.284, 0.86, s.alabaster);
      if (detail === 2)
        for (const ring of [1, 1.217]) {
          b.sweep(
            Array.from({ length: segments + 1 }, (_, j) => {
              const a = j / segments;
              return [
                center + x(a) * ring,
                y(a) + (ring - 1) * rise * Math.sin(a * Math.PI),
                face + 0.186 * k,
              ];
            }),
            0.117,
            ring === 1 ? s.jade : s.bronze,
            5,
          );
        }
    }
  }
}

function terrace(b: Masonry, span: number, edge: number, lateral: boolean, detail: Detail) {
  if (!lateral) lowerTerrace(b, span, edge, detail);
  const n = lateral ? 12 : 18;
  const k = (span * 0.964) / n;
  const face = edge * (lateral ? 0.976 : 0.96) + 0.068;
  for (let i = -n * 0.5; i <= n * 0.5; i++) {
    const x = k * i;
    b.block(x, -2.26, face, 0.508, 2.182, 0.982, s.jade);
    b.block(x, -1.412, face + 0.094, 0.848, 0.417, 0.996, s.alabaster);
    b.block(x, -3.162, face, 0.762, 0.558, 1.103, s.weathered);
    if (detail === 2) {
      b.block(x, -2.254, face + 0.483, 0.319, 1.244, 0.094, s.crane, 1.612);
      b.block(x, -1.704, face + 0.08, 0.614, 0.181, 0.959, s.bronze);
      b.block(x, -2.941, face + 0.055, 0.773, 0.117, 1.125, s.edge);
      for (const a of [-1, 1])
        b.block(x + a * 0.261, -2.309, face + 0.429, 0.105, 1.47, 0.206, s.jade);
    }
    if (Math.abs(x) < 16 && !lateral) continue;
    if (i === 0 && lateral) continue;
    b.block(x, 0.696, edge - 0.245, 0.664, 1.391, 0.731, s.alabaster);
    b.block(x, 1.378, edge - 0.245, 0.727, 0.123, 0.815, s.bronze);
    b.block(x, 0.117, edge - 0.245, 0.835, 0.236, 0.916, s.jade);
    b.turned(
      x,
      edge - 0.245,
      [
        [1.434, 0.302, s.jade],
        [1.717, 0.281, s.crane],
        [1.828, 0.321, s.jade],
        [1.898, 0.218, s.leaf],
        [2.09, 0.254, s.gilt],
        [2.218, 0.119, s.alabaster],
        [2.41, 0.006, s.edge],
      ],
      detail === 2 ? 13 : 7,
    );
    if (detail === 2) {
      b.block(x, 0.82, edge + 0.127, 0.517, 0.856, 0.074, s.bronze);
      b.block(x, 0.82, edge + 0.143, 0.452, 0.765, 0.093, s.crane, 1.13);
      b.block(x, 0.833, edge - 0.62, 0.531, 0.816, 0.076, s.crane);
      b.block(x, 1.441, edge - 0.245, 0.781, 0.057, 0.866, s.edge, 1.142);
      b.block(x, 1.264, edge - 0.245, 0.735, 0.112, 0.827, s.jade);
      b.block(x, 0.318, edge - 0.245, 0.781, 0.127, 0.811, s.weathered);
    }
  }
  b.block(0, -0.141, edge - 0.049, span, 0.282, 0.211, s.crane, 1.612);
  b.block(0, -0.347, edge + 0.058, span, 0.078, 0.103, s.leaf);
  b.block(0, -0.452, edge + 0.019, span, 0.108, 0.179, s.alabaster);
  b.block(0, -0.937, edge - 0.153, span - 0.157, 0.053, 0.451, s.bronze);
}

export function plinth(b: Masonry, w: number, d: number, detail: Detail, imperial = false) {
  const band = (y: number, h: number, x: number, z: number, kind: number) =>
    b.block(0, y - h * 0.5, 0, x, h, z, kind);
  band(0, 1.17, w, d, s.jade);
  band(-1.12, 2.6, w * 0.976, d * 0.96, s.weathered);
  band(-3.71, 0.58, w * 0.989, d * 0.982, s.alabaster);
  band(-4.25, 1.26, w * 0.94, d * 0.905, s.jade);
  arcade(b, w, d, detail);
  if (!detail) return;
  band(-0.818, 0.191, w + 0.13, d + 0.13, s.alabaster);
  band(-1.233, 0.22, w * 0.984, d * 0.969, s.bronze);
  band(-3.432, 0.31, w * 0.988, d * 0.978, s.jade);
  const r = w < 35 ? 0.52 : 1;
  for (let side = 0; side < 4; side++) {
    const span = side % 2 ? d : w;
    const edge = side % 2 ? w * 0.5 : d * 0.5;
    const vertical = side % 2 ? 0.976 : 0.96;
    b.place(0, 0, 0, (side * Math.PI) / 2, () => {
      if (imperial) terrace(b, span, edge, side % 2 === 1, detail);
      const n = Math.ceil(span / (detail === 2 ? 2.693 : 5.67));
      const stride = (span - 0.91) / n;
      for (let i = 0; i < n; i++) {
        const x = stride * (i - n * 0.5);
        const gap =
          Math.abs(x + 0.5 * stride) <
          Math.max(span * (side % 2 ? 0.046 : 0.145), w < 35 ? 1.7 : 2.692);
        if (detail === 2) {
          b.block(
            (x + 0.5 * stride) * 0.965,
            -2.43,
            edge * vertical + 0.02,
            stride * 0.95,
            1.89,
            0.11,
            s.crane,
          );
          b.block(x * 0.965, -2.39, edge * vertical + 0.019, 0.12, 1.97, 0.22, s.alabaster);
        }
        if (gap) continue;
        b.block(x, 0.554 * r, edge - 0.484, 0.279 * r, 1.108 * r, 0.28 * r, s.alabaster);
        b.block(x + stride * 0.5, 0.77 * r, edge - 0.484, stride, 0.161 * r, 0.198 * r, s.jade);
        if (detail === 2) {
          b.block(x, 0.954 * r, edge - 0.484, 0.32 * r, 0.124 * r, 0.345 * r, s.weathered);
          b.block(x, 0.148 * r, edge - 0.484, 0.39 * r, 0.294 * r, 0.431 * r, s.jade);
          b.block(x + 0.5 * stride, 0.371 * r, edge - 0.484, stride, 0.351 * r, 0.092 * r, s.crane);
          b.turned(
            x,
            edge - 0.484,
            [
              [1.01 * r, 0.132 * r, s.jade],
              [1.21 * r, 0.22 * r, s.jade],
              [1.344 * r, 0.087 * r, s.alabaster],
              [1.49 * r, 0.001, s.leaf],
            ],
            6,
          );
        }
      }
      if (w > 35) {
        for (const sign of [-1, 1]) {
          b.place(sign * span * 0.399, 0, edge - 1.14, 0, () => {
            b.block(0, 0.737, 0, 0.964, 1.47, 0.962, s.crane);
            b.block(0, 1.501, 0, 1.074, 0.212, 1.074, s.alabaster);
            b.turned(
              0,
              0,
              [
                [1.58, 0.45, s.jade],
                [1.94, 0.36, s.bronze],
                [2.069, 0.45, s.edge],
                [2.428, 0.123, s.bronze],
                [2.883, 0.003, s.leaf],
              ],
              8,
            );
          });
        }
      }
    });
  }
}

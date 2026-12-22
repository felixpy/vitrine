import { guard, marker } from './carving';
import { Masonry, surface as s } from './masonry';
import {
  canalCrown,
  waterCourt,
  riseHeight,
  riseLength,
  riseLanding,
  riseSteps,
  riseTread,
  sideWidth,
} from './layout';
import { type Detail, roof } from './roofs';
import { bracket } from './portico';

const length = waterCourt.channel;
export const crossingWidth = (x: number) => (x === 0 ? 15.2 : 9.6);

export function stoneBridge(detail: Detail) {
  const b = new Masonry();
  const half = crossingWidth(1) * 0.5;
  const n = detail === 2 ? 48 : detail ? 26 : 12;
  const curve = (t: number) => -6.31 + 5.14 * Math.sin(Math.PI * t);
  const z = (t: number) => 0.5 * length - 17.56 * Math.cos(Math.PI * t);
  const rise = (d: number) => canalCrown(d / length);
  b.sheet(
    6,
    n,
    s.court,
    (u, v) => [(u - 0.5) * 2 * half, 0, v * length],
    1,
    2 * half,
    length,
    true,
  );
  b.sheet(
    n,
    1,
    s.weathered,
    (u, v) => [(v - 0.5) * 2 * half, curve(u), z(u)],
    0.71,
    length,
    2 * half,
    true,
  );
  for (const k of [-1, 1]) {
    const x = half * k;
    b.sheet(n, 2, s.jade, (u, v) => [x, curve(u) * (1 - v), z(u)], 1, length, 4, k === 1);
    guard(b, x - 0.27 * k, 0, 0, length, 21, detail);
    for (let i = 0; i <= 1; i++) {
      const edge = length * i;
      const d = i === 0 ? 1 : -1;
      if (detail) marker(b, x - 0.27 * k, edge + d * 0.021, 0, 0.84, 1);
      if (k === 1) b.block(0, -5.7, edge + d * 2.22, 2 * half, 11.4, 4.44, s.weathered);
      if (detail) {
        b.block(x, -3.54, edge + d * 1.94, 0.414, 6.94, 3.96, s.jade);
        b.block(x, -2.31, edge + d * 2.23, 0.442, 3.572, 3.42, s.crane);
      }
    }
    if (detail) {
      const arc = Array.from(
        { length: n + 1 },
        (_, i) => [x, curve(i / n) + 0.17, z(i / n)] as [number, number, number],
      );
      b.sweep(arc, 0.216, s.alabaster, 7);
      b.sweep(
        arc.map(([a, y, c]) => [a, y + 0.216, c]),
        0.053,
        s.bronze,
        5,
      );
      b.sheet(
        n,
        1,
        s.alabaster,
        (u, v) => [x * 1.019, -0.436 * v, u * length],
        1,
        length,
        0.436,
        k === -1,
      );
      b.sheet(
        n,
        1,
        s.bronze,
        (u, v) => [x * 1.023, -0.34 - 0.073 * v, u * length],
        1,
        length,
        0.073,
        k === -1,
      );
      b.sheet(
        n,
        1,
        s.crane,
        (u, v) => [x * 1.027, -0.04 - 0.273 * v, u * length],
        1,
        1,
        1,
        k === -1,
      );
      for (let i = 1; i < 18; i++) {
        const t = i / 18;
        const end = curve(t) + 0.38;
        if (end < -0.5)
          b.sweep(
            [
              [x, end, z(t)],
              [x, -0.467, z(t)],
            ],
            0.027,
            s.weathered,
            4,
          );
      }
    }
  }
  const g = b.finish();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + rise(pos.getZ(i)));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function sideStairs(detail: Detail) {
  const b = new Masonry(),
    w = sideWidth * 0.5;
  const pitch = riseHeight / (riseLength - 2 * riseLanding);
  const step = riseHeight / riseSteps;
  const run = riseTread * riseSteps;
  const panel = (a: number, c: number, y: number, h: number) => {
    b.sheet(
      detail ? 5 : 1,
      1,
      s.flight,
      (u, v) => [(u - 0.5) * sideWidth, y + v * (h - y), a + v * (c - a)],
      1,
      sideWidth,
      c - a,
      true,
    );
  };
  panel(0, riseLanding, 0, 0);
  panel(riseLength - riseLanding, riseLength, riseHeight, riseHeight);
  if (!detail) panel(riseLanding, riseLength - riseLanding, 0, riseHeight);
  else
    for (let i = 0; i < riseSteps; i++) {
      const z = riseLanding + riseTread * i,
        y = step * (i + 1);
      panel(z, z + riseTread, y, y);
      b.sheet(
        1,
        1,
        s.riser,
        (u, v) => [(u - 0.5) * sideWidth, y - step * v, z],
        1,
        sideWidth,
        step,
      );
    }
  b.sheet(
    1,
    1,
    s.weathered,
    (u, v) => [(u - 0.5) * sideWidth, riseHeight * v - 4.31, riseLength * v],
    0.61,
    sideWidth,
    riseLength,
  );
  for (const k of [-1, 1]) {
    const x = k * w;
    guard(b, x - 0.28 * k, 0, 0, riseLanding, 1, detail ? 1 : 0);
    guard(b, x - 0.28 * k, 0.067, riseLanding, run, 10, detail ? 1 : 0, pitch);
    guard(b, x - 0.28 * k, riseHeight, riseLength - riseLanding, riseLanding, 1, detail ? 1 : 0);
    const face = (lo: number, hi: number, y: number, top: number) => {
      b.sheet(
        1,
        1,
        s.jade,
        (u, v) => {
          const z = lo + u * (hi - lo);
          const floor = (riseHeight * z) / riseLength - 4.31;
          return [x, floor + (y + (top - y) * u - floor) * v, z];
        },
        1,
        hi - lo,
        3.6,
        k > 0,
      );
    };
    face(0, riseLanding, 0, 0);
    face(riseLanding, riseLength - riseLanding, 0.101, riseHeight + 0.101);
    face(riseLength - riseLanding, riseLength, riseHeight, riseHeight);
    b.sweep(
      [
        [x, -3.95, 0],
        [x, riseHeight - 3.95, riseLength],
      ],
      0.24,
      s.weathered,
      5,
    );
    if (detail) {
      b.sweep(
        [
          [x, -3.61, 0],
          [x, riseHeight - 3.61, riseLength],
        ],
        0.072,
        s.bronze,
        5,
      );
      b.sweep(
        [
          [x, 0, riseLanding],
          [x, riseHeight, riseLength - riseLanding],
        ],
        0.194,
        s.alabaster,
        7,
      );
      for (let i = 0; i < 5; i++) {
        const u = (i + 0.5) / 5;
        b.block(x, riseHeight * u - 2.14, riseLength * u, 0.182, 1.576, 4.359, s.crane);
      }
    }
  }
  const piers = 4.82,
    halfSpan = (riseLength - piers) * 0.5;
  const axis = (u: number) => riseLength * 0.5 - halfSpan * Math.cos(Math.PI * u);
  const grade = (z: number) => (riseHeight * z) / riseLength;
  const crown = (u: number) => grade(axis(u)) - 17.84 + 12.66 * Math.sin(Math.PI * u);
  const span = w - 0.49;
  const n = detail === 2 ? 28 : detail ? 15 : 6;
  b.sheet(
    n,
    2,
    s.weathered,
    (u, v) => [(v * 2 - 1) * span, crown(u), axis(u)],
    0.64,
    31,
    2 * span,
    true,
  );
  for (const k of [-1, 1]) {
    const x = span * k;
    b.sheet(
      n,
      2,
      s.jade,
      (u, v) => [x, crown(u) + (grade(axis(u)) - 4.09 - crown(u)) * v, axis(u)],
      0.936,
      26,
      11,
      k > 0,
    );
    b.block(k * (w - 1.4), -117.45, 0, 2.09, 218.32, piers + 0.32, s.jade);
    if (!detail) continue;
    const lip = (at: number, by: number) =>
      Array.from(
        { length: n + 1 },
        (_, i) => [x + k * at, crown(i / n) + by, axis(i / n)] as [number, number, number],
      );
    b.sweep(lip(0.068, 0.035), 0.372, s.alabaster, 7);
    b.sweep(lip(0.21, 0.488), 0.127, s.bronze, 6);
    for (let i = 1; i < 13; i++) {
      const u = i / 13;
      b.sweep(
        [
          [x, crown(u) + 0.462, axis(u)],
          [x, grade(axis(u)) - 4.48, axis(u)],
        ],
        0.042,
        s.weathered,
        4,
      );
    }
    b.block(k * (w - 0.417), -14.32, 0, 0.544, 12.317, 4.976, s.alabaster);
    b.block(k * (w - 0.128), -14.318, 0, 0.081, 11.879, 3.852, s.crane);
    b.block(k * (w - 0.445), -22.123, 0, 1.074, 2.884, 5.29, s.jade);
    for (const side of [-1, 1]) {
      b.block(k * (w - 0.363), -118.21, side * 2.126, 0.734, 188.726, 1.043, s.alabaster);
      b.block(k * (w - 0.747), -7.38, side * 2.552, 1.597, 1.566, 0.876, s.relief);
    }
  }
  b.block(0, -109.989, 0, sideWidth - 1.21, 212.33, piers, s.weathered);
  b.block(0, -4.18, 0, sideWidth + 0.515, 1.576, 6.838, s.alabaster);
  b.block(0, -5.061, 0, sideWidth + 0.327, 0.191, 6.532, s.bronze);
  b.block(0, -5.832, 0, sideWidth + 0.318, 1.386, 5.715, s.crane);
  b.block(0, -7.013, 0, sideWidth - 0.29, 1.103, 5.35, s.jade);
  b.block(0, -7.886, 0, sideWidth + 0.328, 0.715, 5.848, s.alabaster);
  b.block(0, -20.85, 0, sideWidth + 0.183, 0.907, 5.898, s.weathered);
  b.block(0, -21.342, 0, sideWidth + 0.054, 0.127, 5.743, s.bronze);
  b.block(0, -23.521, 0, sideWidth - 0.21, 0.556, 5.719, s.jade);
  return b.finish();
}

export function riverGate(detail: Detail) {
  const b = new Masonry();
  const half = waterCourt.channel * 0.5,
    dz = 7.464;
  const n = detail === 2 ? 24 : detail ? 14 : 6;
  function channel(x: number, r: number, height: number) {
    const arch = (u: number) => -4.691 + height * Math.sin(Math.PI * u);
    const along = (u: number) => x - r * Math.cos(Math.PI * u);
    b.sheet(
      n,
      2,
      s.weathered,
      (u, v) => [along(u), arch(u), dz * (2 * v - 1)],
      0.618,
      2.68 * r,
      2 * dz,
    );
    for (const k of [-1, 1]) {
      const z = dz * k;
      b.sheet(
        n,
        1,
        s.jade,
        (u, v) => [along(u), arch(u) * (1 - v) - 0.39 * v, z],
        1,
        2 * r,
        4.22,
        k < 0,
      );
      if (detail) {
        const rim = Array.from(
          { length: n + 1 },
          (_, j) => [along(j / n), arch(j / n) + 0.109, z] as [number, number, number],
        );
        b.sweep(rim, 0.268, s.alabaster, 8);
        b.sweep(
          rim.map(([a, h, c]) => [a, h + 0.279, c + k * 0.12]),
          0.045,
          s.bronze,
          5,
        );
      }
    }
    // Timber sluice rack behind the vaulted openings.
    b.block(x, -4.56, -6.96, r * 2, 7.606, 0.254, s.recess, 0.19);
    if (detail) {
      for (let j = -6; j <= 6; j++)
        b.block(x + (r * j) / 7, -3.229, -6.434, 0.167, 5.218, 0.284, s.bronze, 0.72);
      for (const y of [-1.863, -3.713]) b.block(x, y, -6.13, r * 2, 0.171, 0.216, s.wood);
    }
  }
  channel(0, 6.21, 3.609);
  for (const k of [-1, 1]) {
    channel(k * 13.24, 4.66, 3.227);
    for (const [x, w] of [
      [7.395, 2.37],
      [19.95, 4.1],
    ] as const) {
      b.block(k * x, -5.5, 0, w, 10.26, 2 * dz, s.jade);
      for (const sign of [-1, 1]) {
        const face = sign * dz;
        b.block(x * k, -2.653, face, w - 0.369, 4.818, 1.086, s.jade);
        if (detail) {
          b.block(x * k, -1.359, face, w - 0.183, 0.363, 1.239, s.weathered);
          b.block(x * k, -1.529, face, w - 0.167, 0.077, 1.333, s.bronze);
          b.block(x * k, -2.761, face + sign * 0.576, w - 0.55, 2.211, 0.121, s.crane);
          b.block(x * k, -3.925, face, w - 0.35, 0.39, 1.352, s.weathered);
        }
      }
    }
  }
  b.block(0, -0.315, 0, half * 2, 0.645, 2 * dz + 0.29, s.polished);
  for (const k of [-1, 1]) {
    b.place(0, 0, 0, k > 0 ? 0 : Math.PI, () => {
      b.block(0, -0.412, dz, half * 2, 0.293, 1.021, s.alabaster);
      b.block(0, -0.231, dz, half * 2, 0.079, 1.119, s.bronze);
      b.place(-half, 0.012, 7.021, Math.PI * 0.5, () =>
        guard(b, 0, 0, 0, 2 * half, 18, detail ? 1 : 0),
      );
      for (const x of [-19.95, -13.24, -7.395, 0, 7.395, 13.24, 19.95]) {
        b.drum(x, 5.386, 0, 7.872, 0.417, s.cinnabar, detail ? 16 : 8, 0.387, 1.373);
        b.drum(x, 5.386, 0, 0.364, 0.59, s.jade, 10);
        if (!detail) continue;
        b.drum(x, 5.386, 0.356, 0.202, 0.477, s.bronze);
        b.drum(x, 5.386, 6.725, 0.331, 0.436, s.gilt);
        if (detail === 2) bracket(b, x, 7.11, 5.386, 0.368, 0);
        else b.block(x, 7.827, 6.13, 1.786, 1.811, 1.697, s.enamel);
        b.block(x, 7.496, 0, 0.615, 0.871, 11.39, s.enamel);
      }
      b.block(0, 7.262, 5.39, 41.719, 0.607, 0.924, s.enamel);
      b.block(0, 6.937, 5.39, 41.751, 0.087, 1.037, s.edge);
      b.block(0, 8.43, 6.7, 41.803, 0.799, 1.128, s.azurite);
      b.block(0, 8.315, 7.136, 42.002, 0.42, 0.253, s.gilt);
      b.block(0, 8.796, 7.418, 42.18, 0.37, 0.831, s.enamel);
    });
  }
  b.block(0, 8.581, 0, 41.703, 0.899, 14.263, s.wood);
  roof(b, 45.88, 19.968, 9.37, 4.82, detail, false, s.peacock);
  return b.finish();
}

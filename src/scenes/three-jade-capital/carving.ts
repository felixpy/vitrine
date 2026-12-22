import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

// Three offset whorls meet a short central flame. The petal's point
// rises above the seam with its neighbours, catching a separate rim.
function lotus(b: Masonry, x: number, z: number, h: number, r: number) {
  const profile = [
    [0.0, 0.45, 0.54],
    [0.194, 0.708, 0.876],
    [0.411, 0.793, 1.046],
    [0.621, 0.764, 1.016],
    [0.766, 0.714, 0.943],
    [0.81, 0.502, 0.654],
  ] as const;
  for (let j = 0; j < 3; j++) {
    const count = j === 2 ? 5 : 6;
    const rad = r * (1 - 0.087 * j * j);
    const material = j === 0 ? s.weathered : j === 1 ? s.jade : s.alabaster;
    const turn = j * 2.742;
    b.sheet(
      count * 4,
      profile.length - 1,
      material,
      (u, v) => {
        const [t, low, high] = profile[Math.round(v * (profile.length - 1))]!;
        const a = u * Math.PI * 2;
        const tip = 1 - Math.abs(u * count - Math.round(u * count)) * 2;
        const radius = rad * (low + (high - low) * Math.pow(tip, 0.78));
        const dy = t + 0.468 * j + (0.628 - 0.095 * j) * Math.pow(tip, 1.74) * v;
        const angle = a + turn + 0.164 * v;
        return [x + radius * Math.sin(angle), h + r * dy, z + radius * Math.cos(angle)];
      },
      (u, v) => 0.604 + 0.46 * v + 0.293 * Math.cos(u * count * 2 * Math.PI),
    );
  }
  b.turned(
    x,
    z,
    [
      [h + 1.393 * r, 0.534 * r, s.jade],
      [h + 1.847 * r, 0.459 * r, s.weathered],
      [h + 2.011 * r, 0.268 * r, s.alabaster],
      [h + 2.243 * r, 0.009 * r, s.alabaster],
    ],
    10,
  );
}

// The two rows of overlapping lotus petals are cut into the stone drum.
export function lotusCollar(b: Masonry, radius: number) {
  const count = 24;
  // Both edges of a leaf disappear into the drum. A second, shallower
  // whorl sits behind the points so the relief reads in grazing light.
  for (const rear of [true, false]) {
    const edge = (u: number) => 2 * Math.abs(u * count - Math.floor(u * count) - 0.5);
    b.sheet(
      count * 10,
      9,
      s.moulding,
      (u, v) => {
        const turn = u * 2 * Math.PI + (rear ? Math.PI / count : 0);
        const a = edge(u);
        const tip = (1 - a ** 1.58) ** 1.36;
        const h = rear ? 1.24 + v * (0.411 + 0.272 * tip) : 1.069 + v * (0.383 + 0.432 * tip);
        const shoulder = Math.sin(Math.PI * v) ** 0.604;
        const curl = shoulder * (1.2 - v * 0.29);
        const flute = Math.exp(-(((a - 0.6) * 6.4) ** 2));
        const rib = Math.exp(-((a * 8) ** 2));
        const width = 1 - a ** 3.6;
        const relief = width * (0.858 + 0.195 * tip + 0.132 * rib - 0.246 * flute);
        const dist = radius - 0.022 + (rear ? 0.104 : 0.186) * curl * relief;
        return [Math.sin(turn) * dist, h, Math.cos(turn) * dist];
      },
      (u, v) => (rear ? 0.73 : 0.89) + 0.12 * v + 0.083 * (1 - edge(u)),
    );
  }
}

export function coping(b: Masonry, x: number, z: number, floor: number, detail: Detail) {
  if (detail === 2) b.dressed(x, floor + 0.564, z, 0.256, 1.128, 0.256, 0.014, s.alabaster);
  else b.block(x, floor + 0.564, z, 0.256, 1.128, 0.256, s.alabaster);
  if (!detail) return;
  b.block(x, floor + 0.091, z, 0.314, 0.182, 0.314, s.weathered);
  if (detail === 2) b.dressed(x, floor + 1.087, z, 0.308, 0.096, 0.308, 0.018, s.jade);
  else b.block(x, floor + 1.087, z, 0.308, 0.096, 0.308, s.jade);
  if (detail !== 2) return;
  for (const k of [-1, 1]) {
    b.block(x + k * 0.13, floor + 0.585, z, 0.018, 0.736, 0.162, s.weathered);
    b.block(x + k * 0.14, floor + 0.585, z, 0.01, 0.692, 0.121, s.relief);
  }
  b.turned(
    x,
    z,
    [
      [floor + 1.13, 0.176, s.weathered],
      [floor + 1.153, 0.146, s.alabaster],
      [floor + 1.162, 0.111, s.jade],
      [floor + 1.177, 0.089, s.weathered],
      [floor + 1.202, 0.083, s.alabaster],
    ],
    12,
  );
  lotus(b, x, z, floor + 1.188, 0.118);
}

export function guard(
  b: Masonry,
  x: number,
  y: number,
  z: number,
  length: number,
  n: number,
  detail: Detail,
  slope = 0,
) {
  const course = (height: number, h: number, w: number, kind: number) => {
    const y0 = y + height,
      y1 = y0 + h;
    if (!slope)
      b.block(
        x,
        y0 + h * 0.5,
        z + length * 0.5,
        w,
        h,
        length,
        kind,
        1,
        detail ? Math.ceil(length / 2.5) : 1,
      );
    else {
      for (const k of [-1, 1])
        b.sheet(
          1,
          1,
          kind,
          (u, v) => [x + k * w * 0.5, y0 + h * v + length * slope * u, z + length * u],
          1,
          length,
          h,
          k === 1,
        );
      b.sheet(
        1,
        1,
        kind,
        (u, v) => [x + (u - 0.5) * w, y1 + length * slope * v, z + length * v],
        1,
        w,
        length,
        true,
      );
    }
  };
  course(0.01, 0.145, 0.236, s.weathered);
  course(0.19, 0.53, 0.1, s.relief);
  course(0.686, 0.113, 0.168, s.jade);
  course(0.842, 0.098, 0.168, s.alabaster);
  if (detail === 2) course(0.812, 0.032, 0.153, s.weathered);
  if (!detail) return;
  if (detail === 2 && !slope) {
    for (let i = 0; i < n; i++)
      b.block(x, y + 0.433, z + ((i + 0.5) * length) / n, 0.136, 0.52, length / n - 0.196, s.crane);
  }
  for (let i = 0; i < n; i++)
    coping(b, x, z + (length * i) / n, y + (length * slope * i) / n, detail);
}

export function panel(
  b: Masonry,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  detail: Detail,
) {
  b.block(x, y, z, 0.074, h, w, s.crane, 1.07);
  if (!detail) return;
  for (const k of [-1, 1]) {
    b.block(x, y + h * 0.458 * k, z, 0.146, h * 0.068, w, s.jade);
    b.block(x, y, z + w * 0.483 * k, 0.146, h, w * 0.036, s.jade);
  }
  if (detail < 2) return;
  for (const k of [-1, 1]) {
    b.block(x, y + h * 0.389 * k, z, 0.096, h * 0.018, w * 0.93, s.weathered);
    b.block(x, y, z + w * 0.447 * k, 0.096, h * 0.84, w * 0.012, s.weathered);
  }
}

export function marker(
  b: Masonry,
  x: number,
  z: number,
  height: number,
  r: number,
  detail: Detail,
) {
  b.block(x, height + r * 1.49, z, r * 1.51, 3 * r, r * 1.51, s.jade);
  b.block(x, height + 2.93 * r, z, 1.75 * r, 0.36 * r, 1.75 * r, s.weathered);
  b.block(x, height + 0.11 * r, z, 1.85 * r, 0.22 * r, 1.85 * r, s.alabaster);
  b.turned(
    x,
    z,
    [
      [height + r * 3, r * 0.68, s.jade],
      [height + r * 3.43, r * 0.87, s.alabaster],
      [height + 3.7 * r, r * 0.43, s.jade],
      [height + r * 4.3, r * 0.1, s.weathered],
    ],
    detail === 2 ? 12 : 7,
  );
  if (detail !== 2) return;
  lotus(b, x, z, height + 3.73 * r, 0.71 * r);
  b.place(
    x,
    height,
    z,
    0,
    () => {
      b.block(0, 0.383, 0, 1.622, 0.35, 1.622, s.marble);
      b.block(0, 0.594, 0, 1.648, 0.067, 1.648, s.weathered);
      b.block(0, 2.695, 0, 1.721, 0.123, 1.721, s.alabaster);
      b.block(0, 2.497, 0, 1.589, 0.313, 1.589, s.relief, 1.23);
      b.block(0, 3.124, 0, 1.814, 0.073, 1.814, s.jade);
      for (let i = 0; i < 4; i++) {
        b.place(0, 0, 0, i * Math.PI * 0.5, () => {
          b.block(0, 1.491, 0.741, 1.013, 1.512, 0.098, s.relief, 1.022);
          b.block(0, 1.491, 0.792, 0.847, 1.354, 0.069, s.crane, 1.16);
          for (const k of [-1, 1])
            b.block(0.583 * k, 1.471, 0.748, 0.087, 1.737, 0.088, s.alabaster);
        });
      }
    },
    r,
  );
}

export function flowerStandard(b: Masonry, x: number, z: number, detail: Detail) {
  b.dressed(x, 0.698, z, 0.518, 1.396, 0.518, 0.032, s.jade);
  b.block(x, 0.187, z, 0.64, 0.374, 0.64, s.weathered);
  b.block(x, 1.282, z, 0.572, 0.245, 0.572, s.crane);
  b.dressed(x, 1.406, z, 0.669, 0.154, 0.669, 0.027, s.alabaster);
  if (!detail) return;
  b.turned(
    x,
    z,
    [
      [1.483, 0.223, s.jade],
      [1.584, 0.179, s.weathered],
      [1.629, 0.263, s.alabaster],
      [1.671, 0.248, s.jade],
      [1.707, 0.142, s.jade],
      [1.802, 0.237, s.alabaster],
      [1.944, 0.145, s.jade],
      [2.162, 0.001, s.alabaster],
    ],
    18,
  );
  if (detail !== 2) return;
  for (const k of [-1, 1]) {
    b.block(x + k * 0.259, 0.78, z, 0.026, 0.642, 0.369, s.crane);
    b.block(x, 0.781, z + k * 0.259, 0.37, 0.623, 0.023, s.relief);
  }
  lotus(b, x, z, 1.649, 0.232);
}

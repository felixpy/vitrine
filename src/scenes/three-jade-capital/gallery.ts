import { coverRoof } from './roof-tiles';
import { flowerStandard, guard, lotusCollar, panel } from './carving';
import { bayLength, colonnadeWidth, columnHeight, columnRadius, galleryDepth } from './layout';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

function post(b: Masonry, detail: Detail) {
  const r = columnRadius,
    segments = detail === 2 ? 74 : detail === 1 ? 26 : 10;
  b.drum(0, 0, 0, columnHeight, r, s.marble, segments, r * 0.948);
  for (const sign of [-1, 1]) {
    const y = (t: number) => (sign < 0 ? columnHeight - t : t);
    const profile: [number, number, number][] = [
      [0, 0.443, s.moulding],
      [0.041, 0.467, s.moulding],
      [0.082, 0.512, s.moulding],
      [0.111, 0.523, s.moulding],
      [0.291, 0.523, s.alabaster],
      [0.313, 0.517, s.alabaster],
      [0.343, 0.494, s.moulding],
      [0.379, 0.417, s.moulding],
      [0.418, 0.386, s.moulding],
      [0.479, 0.366, s.moulding],
      [0.542, 0.351, s.jade],
      [0.574, 0.39, s.jade],
      [0.611, 0.399, s.alabaster],
      [0.644, 0.388, s.moulding],
      [0.719, 0.327, s.moulding],
      [0.804, 0.331, s.moulding],
      [0.881, 0.379, s.jade],
      [0.949, 0.413, s.jade],
      [0.994, 0.419, s.alabaster],
      [1.012, 0.409, s.moulding],
      [1.06, 0.397, s.bronze],
      [1.082, 0.34, s.moulding],
      [1.915, 0.34, sign > 0 ? s.moulding : s.relief],
      [1.93, 0.395, s.moulding],
      [1.975, 0.399, s.bronze],
      [1.992, 0.387, s.alabaster],
      [2.051, 0.354, s.alabaster],
      [2.078, 0.328, s.jade],
      [2.138, 0.321, s.jade],
      [2.173, 0.303, s.jade],
      [2.223, 0.228, s.moulding],
      [2.303, 0.207, s.moulding],
      [2.384, 0.215, s.moulding],
      [2.455, 0.253, s.alabaster],
      [2.49, 0.256, s.alabaster],
      [2.521, 0.249, s.bronze],
      [2.604, 0.139, s.alabaster],
      [2.704, 0.053, s.jade],
      [2.788, 0.016, s.jade],
      [2.835, -0.038, s.jade],
    ];
    if (!detail) {
      b.drum(0, 0, sign < 0 ? columnHeight - 2.2 : 0, 2.2, r + 0.36, s.moulding, segments);
      continue;
    }
    const base = sign < 0 ? r * 0.945 : r;
    const shape = profile.map(([t, dr, k]) => [y(t), base + dr, k] as [number, number, number]);
    if (sign < 0) {
      for (let i = 0; i < shape.length - 1; i++) shape[i]![2] = shape[i + 1]![2];
      shape.reverse();
    }
    b.turned(0, 0, shape, segments);
    if (detail === 2 && sign > 0) lotusCollar(b, base + 0.34);
  }
  b.block(0, columnHeight, 0, 6.52, 1.3, 6.74, s.enamel);
  if (!detail) return;
  for (let i = 0; i < 5; i++) {
    const w = 1.2 + i * 0.275;
    const h = columnHeight + 0.73 + 0.73 * i;
    for (const k of [-1, 1]) {
      b.block(0, h, k * 2.1, w * 6, 0.62, 1, i % 2 ? s.azurite : s.wood);
      b.block(k * 2.11, h + 0.327, 0, 0.92, 0.61, w * 5.15, s.wood);
      b.block(k * 2.96 * w, h, k * 2.1, 0.33, 0.58, 1.11, s.leaf);
      if (detail === 2) {
        for (const side of [-1, 1]) {
          b.block(side * w * 2.6, h + 0.33, k * 2.1, 1.04, 0.33, 1.23, s.bronze);
          b.block(side * w * 1.8, h - 0.364, k * 2.1, 1.52, 0.18, 1.13, s.leaf);
        }
      }
    }
  }
}

function corbel(b: Masonry, z: number, top: number, detail: Detail) {
  const tip = z === 0 ? 1 : 0.79;
  for (let j = 0; j < 4; j++) {
    const edge = 3.767 - 1.69 * j * tip;
    const y = top - 3.132 + j * 0.621;
    const reach = 5.57 - edge;
    b.block(edge + 0.5 * reach, y, z, reach, 0.577, 0.514, j % 2 ? s.azurite : s.cinnabar);
    b.block(edge - 0.158, y - 0.062, z, 0.421, 0.423, 0.565, s.gilt, 1.37);
    b.block(edge + 0.156, y + 0.218, z, 0.837, 0.184, 1.44 + j * 0.396, s.enamel);
    if (detail < 2) continue;
    b.block(edge - 0.39, y - 0.053, z, 0.064, 0.229, 0.282, s.enamel, 1.35);
    b.block(edge - 0.244, y - 0.288, z, 0.583, 0.079, 0.62, s.edge, 1.58);
    for (const k of [-1, 1]) {
      const end = z + k * (0.591 + j * 0.189);
      b.block(edge + 0.141, y + 0.286, end, 0.676, 0.391, 0.337, s.bronze);
      b.block(edge - 0.211, y + 0.267, end, 0.087, 0.316, 0.334, s.gilt, 1.42);
      b.sweep(
        [
          [edge - 0.063, y - 0.161, z + 0.167 * k],
          [edge - 0.16, y - 0.102, z + 0.413 * k],
          [edge - 0.167, y + 0.213, end],
        ],
        [0.105, 0.153, 0.077],
        s.leaf,
        6,
        1.3,
      );
    }
  }
}

function lintel(b: Masonry, top: number, detail: Detail) {
  const l = bayLength;
  const y = columnHeight;
  b.block(4.364, y, 0, 0.114, 2.696, l, s.enamel, 1.16);
  b.block(7.208, y - 1.412, 0, 5.692, 0.115, l, s.enamel);
  for (const k of [-1, 1]) {
    b.block(4.236, y + k * 1.297, 0, 0.383, 0.165, l, s.leaf);
    b.block(4.219, y + k * 0.967, 0, 0.194, 0.231, l, s.gilt);
    b.block(4.263, y + k * 0.711, 0, 0.163, 0.114, l, s.bronze);
    b.block(6.989 + k * 2.291, y - 1.516, 0, 0.154, 0.145, l, s.gilt);
    for (let j = 0; j < 3; j++) {
      const z = k * (1.47 + j * 2.267);
      b.block(4.139, y, z, 0.366, 1.751, 0.332, s.gilt);
      b.block(3.953, y, z, 0.129, 1.344, 0.231, s.azurite);
    }
  }
  for (let i = -2; i <= 2; i++) corbel(b, i * 2.8, top, detail);
  if (detail !== 2) return;
  for (const k of [-1, 1]) {
    for (const a of [-1, 1]) {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const v = i / 9;
        return [
          4.24 + 1.33 * (1 - v) ** 3 + a * 0.125,
          y - 1.315 - 1.987 * (1 - v) ** 2,
          k * (1.156 + 3.59 * v),
        ] as [number, number, number];
      });
      b.sweep(
        pts,
        pts.map((_, i) => 0.217 - (0.128 * i) / 9),
        a < 0 ? s.leaf : s.bronze,
        7,
      );
    }
  }
}

function eave(b: Masonry, detail: Detail) {
  const l = bayLength;
  const top = columnHeight + 4.15;
  for (const k of [-1, 1]) {
    b.place(k < 0 ? 0 : galleryDepth, 0, 0, k < 0 ? 0 : Math.PI, () => {
      b.block(colonnadeWidth, columnHeight, 0, 5.64, 2.76, l, s.wood);
      b.block(colonnadeWidth, columnHeight + 1.75, 0, 6.16, 0.8, l, s.enamel);
      b.block(colonnadeWidth, columnHeight + 2.33, 0, 6.67, 0.42, l, s.leaf);
      b.block(9.66, top - 0.82, 0, 14.5, 1.37, l, s.wood);
      const xAt = (v: number) => -4 + (galleryDepth * 0.5 + 4) * v;
      const yAt = (v: number) => top + v * (3.11 + v * 8.4);
      b.place(0, 0, 0, -Math.PI * 0.5, () =>
        coverRoof(
          b,
          s.peacock,
          (u, v) => [(u - 0.5) * l, yAt(v), -xAt(v)],
          l,
          l * 0.5,
          4,
          13,
          detail > 0,
          0.414,
        ),
      );
      b.sheet(1, 1, s.enamel, (u, v) => [xAt(0), top - 0.79 + v * 0.79, (u - 0.5) * l], 1, l, 0.79);
      b.sheet(1, 4, s.wood, (u, v) => [xAt(v), yAt(v) - 0.79, (u - 0.5) * l], 0.65, l, 21, true);
      b.block(-4.02, top - 0.166, 0, 0.21, 0.19, l, s.leaf);
      if (detail) {
        lintel(b, top, detail);
        for (let i = 0; i < 6; i++) {
          b.block(
            -3.36 + 2.25 * i,
            top - 1.051 + i * 0.281,
            0,
            0.53,
            0.53,
            l,
            i % 2 ? s.azurite : s.bronze,
          );
        }
        const n = detail === 2 ? 34 : 16;
        for (let i = 0; i < n; i++) {
          const z = ((i + 0.5) / n - 0.5) * l;
          const kind = i % 2 === 0 ? s.leaf : s.bronze;
          b.sweep(
            [
              [9, top + 0.37, z],
              [-4.31, top - 0.91, z],
            ],
            0.156,
            s.wood,
            6,
          );
          b.block(-4.31, top - 0.91, z, 0.16, 0.32, 0.29, kind);
        }
      }
    });
  }
  b.block(galleryDepth * 0.5, top + 11.67, 0, 1.08, 0.78, l, s.leaf);
  b.block(galleryDepth * 0.5, columnHeight + 1, 0, 15.6, 3.12, l, s.azurite);
  if (detail) {
    for (let i = 0; i < 3; i++) {
      const w = 14 - i * 1.1;
      b.block(galleryDepth * 0.5, columnHeight - 0.69 - i * 0.184, 0, 0.26, 0.365, w, s.bronze);
      b.block(galleryDepth * 0.5, columnHeight - 0.69 - i * 0.184, 0, w, 0.365, 0.26, s.bronze);
    }
  }
}

export function galleryBay(detail: Detail, galleryRadius: number) {
  const b = new Masonry();
  const l = bayLength,
    d = galleryDepth;
  b.block(d * 0.5, -0.38, 0, d + 0.32, 0.76, l, s.polished, 1, detail ? 7 : 1);
  b.block(d * 0.5, -2.485, 0, d, 3.73, l, s.jade, 1, detail ? 7 : 1);
  b.block(d * 0.5, -4.54, 0, d + 0.3, 0.53, l, s.weathered, 1, detail ? 7 : 1);
  b.block(d * 0.5, -5, 0, d + 0.4, 0.39, l, s.alabaster, 1, detail ? 7 : 1);
  b.block(d * 0.5, -5.84, 0, d - 1.24, 1.43, l, s.jade, 1, detail ? 7 : 1);
  b.block(d * 0.5, -9.5, 0, d - 2.2, 6.11, l, s.weathered, 1, detail ? 7 : 1);
  for (const side of [-1, 1]) {
    const x = side < 0 ? colonnadeWidth : d - colonnadeWidth;
    b.place(x, 0, 0, 0, () => post(b, detail));
    b.place(side < 0 ? 0 : d, 0, 0, side < 0 ? 0 : Math.PI, () => {
      guard(b, 0.21, 0, -l * 0.5, l, 7, detail);
      if (detail) {
        for (let i = 0; i < 4; i++) {
          const z = (i - 1.5) * 3.5;
          panel(b, -0.037, -2.51, z, 3.46, 3, detail);
          panel(b, 1.053, -10.685, z, 3.441, 3.012, detail);
          b.block(1.036, -10.685, z - 1.749, 0.344, 3.426, 0.212, s.alabaster);
          if (detail === 2) {
            b.dressed(0.95, -9.281, z - 1.749, 0.378, 0.472, 0.451, 0.046, s.jade);
            b.block(0.791, -9.496, z - 1.749, 0.089, 0.093, 0.359, s.gilt);
          }
        }
        for (const edge of [-8.966, -12.33]) {
          b.block(0.979, edge, 0, 0.504, 0.308, l, s.alabaster, 1, 7);
          b.block(0.732, edge, 0, 0.075, 0.086, l, s.bronze, 1, 7);
        }
        b.block(-0.12, -0.79, 0, 0.28, 0.13, l, s.bronze);
        b.block(0.08, -4.213, 0, 0.47, 0.157, l, s.leaf);
        b.block(0.29, -6.15, 0, 0.98, 0.33, l, s.relief);
        for (let i = 0; i < 4; i++) {
          b.block(1.226 + i * 0.202, -6.81 - i * 0.53, 0, 1.134, 0.574, l, s.jade, 1, 7);
        }
      }
    });
  }
  eave(b, detail);
  const g = b.finish();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getZ(i) / galleryRadius;
    const r = galleryRadius - pos.getX(i);
    pos.setXYZ(i, galleryRadius - r * Math.cos(a), pos.getY(i), r * Math.sin(a));
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function standardGeometry(detail: Detail) {
  const b = new Masonry();
  flowerStandard(b, 0, 0, detail);
  return b.finish();
}

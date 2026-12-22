import { flowerStandard, guard, marker } from './carving';
import {
  bridgeWidth,
  flightLength,
  halfLanding,
  prows,
  stairRise,
  stepHeight,
  stepRun,
  steps,
  tread,
} from './layout';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

const slab = 5.2;
const pierRadius = 10.6;
const grade = stairRise / flightLength;
const span = flightLength;
const half = bridgeWidth * 0.5;
const archRise = 29;

function arch(b: Masonry, detail: Detail) {
  const segments = detail === 2 ? 56 : detail ? 24 : 12;
  const w = half - 0.6;
  const at = (t: number) =>
    pierRadius + (span - pierRadius * 2) * (0.5 - 0.5 * Math.cos(t * Math.PI));
  const height = (t: number) => grade * at(t) - slab - 4.3 - archRise * (1 - Math.sin(t * Math.PI));
  b.sheet(
    1,
    segments,
    s.weathered,
    (u, v) => [(2 * u - 1) * w, height(v), at(v)],
    (u, v) => 0.32 + 0.38 * Math.abs(u - 0.5) + 0.17 * Math.sin(Math.PI * v),
    2 * w,
    span,
  );
  for (const k of [-1, 1]) {
    b.sheet(
      segments,
      1,
      s.weathered,
      (u, v) => [k * w, height(u) + (at(u) * grade - slab - height(u)) * v, at(u)],
      (_u, v) => 1.08 - 0.26 * v * v,
      span,
      archRise,
      k === 1,
    );
    if (!detail) continue;
    b.sheet(
      segments,
      2,
      s.alabaster,
      (u, v) => {
        const z = at(u) - v * Math.cos(u * Math.PI) * 2.7;
        return [k * (w + 0.25), height(u) + Math.sin(u * Math.PI) * v * 2.7, z];
      },
      (u, v) => 0.92 + 0.071 * Math.cos(2 * Math.PI * u * 19) + 0.074 * v,
      span,
      3,
      k === 1,
    );
    b.sweep(
      Array.from({ length: segments + 1 }, (_, i) => [
        k * (w + 0.24),
        height(i / segments),
        at(i / segments),
      ]),
      0.31,
      s.jade,
    );
    if (detail === 2) {
      b.sweep(
        Array.from({ length: segments + 1 }, (_, i) => [
          k * (w + 0.24),
          height(i / segments) + 2.6 * Math.sin((i / segments) * Math.PI),
          at(i / segments) - Math.cos((i / segments) * Math.PI) * 2.6,
        ]),
        0.23,
        s.bronze,
      );
      for (let i = 1; i < 29; i++) {
        const u = i / 29;
        b.sweep(
          [
            [k * (w + 0.27), height(u), at(u)],
            [
              k * (w + 0.27),
              height(u) + 2.53 * Math.sin(u * Math.PI),
              at(u) - 2.53 * Math.cos(u * Math.PI),
            ],
          ],
          0.057,
          s.weathered,
          4,
        );
      }
    }
    b.block(k * (w + 0.37), grade * span * 0.5 - 8.49, span * 0.5, 0.94, 4.48, 2.79, s.jade);
    b.block(k * (w + 0.84), grade * span * 0.5 - 8.29, span * 0.5, 0.11, 3, 1.4, s.bronze);
  }
}

export function pier(b: Masonry, detail: Detail) {
  b.block(0, -303, 0, bridgeWidth - 1.4, 594, 2 * pierRadius, s.weathered, 0.75);
  b.block(0, -6.2, 0, bridgeWidth + 2, 7.6, 2 * pierRadius + 2, s.jade);
  b.block(0, -10.29, 0, bridgeWidth + 2.6, 0.89, 2 * pierRadius + 3, s.weathered);
  for (const side of [-1, 1]) {
    for (const j of [-1, 1]) {
      const x = side * (half - 0.75),
        z = j * (pierRadius - 1.85);
      b.block(x, -284, z, 4.5, 565, 4.5, s.jade);
      b.block(x, -4.57, z, 5.37, 6.24, 5.37, s.alabaster);
      if (!detail) continue;
      b.block(x, -7.47, z, 5.74, 0.9, 5.74, s.relief);
      b.block(x, -10.85, z, 5.11, 4.85, 5.11, s.weathered);
      b.block(x, -13.24, z, 5.31, 0.42, 5.31, s.leaf);
      b.block(x, -11.2, z, 5.68, 0.65, 5.63, s.alabaster);
      for (let i = -1; i <= 1; i++)
        b.block(x + side * 2.24, -295, z + i * 1.12, 0.26, 562, 0.43, s.alabaster);
    }
    for (let i = -1; i <= 1; i++)
      b.block(side * (half - 0.74), -283, i * 4, 1.32, 545, 1.35, s.jade);
  }
}

function imperialWay(b: Masonry, detail: Detail) {
  const y = (z: number) => (z / stepRun) * stairRise;
  const count = detail ? 12 : 1;
  for (let i = 0; i < count; i++) {
    const start = (i * stepRun) / count;
    const z = (v: number) => start + (v * stepRun) / count;
    b.sheet(
      detail ? 4 : 1,
      detail ? 6 : 1,
      s.crane,
      (u, v) => [(u - 0.5) * 3.96, y(z(v)) + 0.214, halfLanding + z(v)],
      0.88,
      1,
      1,
      true,
    );
    if (detail) {
      const edge = halfLanding + start;
      b.block(0, y(start) + 0.166, edge, 4.28, 0.122, 0.131, i % 3 === 0 ? s.bronze : s.jade);
    }
  }
  for (const k of [-1, 1]) {
    b.sheet(
      1,
      1,
      s.weathered,
      (u, v) => [2.038 * k, y(stepRun * u) + 0.31 * v - 0.05, halfLanding + stepRun * u],
      0.84,
      stepRun,
      0.28,
      k === 1,
    );
    b.sheet(
      1,
      1,
      s.alabaster,
      (u, v) => [k * (1.911 + 0.273 * u), stairRise * v + 0.26, halfLanding + stepRun * v],
      1,
      0.273,
      stepRun,
      k > 0,
    );
    if (detail) {
      b.sweep(
        [
          [k * 1.926, 0.268, halfLanding],
          [k * 1.926, stairRise + 0.268, halfLanding + stepRun],
        ],
        0.033,
        s.leaf,
        6,
      );
      b.sweep(
        [
          [k * 2.117, 0.257, halfLanding],
          [k * 2.117, stairRise + 0.257, halfLanding + stepRun],
        ],
        0.071,
        s.jade,
        8,
      );
    }
  }
  for (const end of [0, 1]) {
    b.sheet(
      1,
      1,
      s.gilt,
      (u, v) => [(u - 0.5) * 4.293, stairRise * end + 0.23 * v, halfLanding + stepRun * end],
      1,
      4.293,
      0.23,
      !end,
    );
  }
}

export function stairUnit(detail: Detail) {
  const b = new Masonry();
  const n = steps / prows;
  const length = flightLength;
  const pitch = stepHeight / tread;
  for (const k of [-1, 1])
    b.sheet(
      1,
      1,
      s.jade,
      (u, v) => {
        const z = halfLanding + u * stepRun;
        const top = pitch * u * stepRun + (detail ? 0 : 0.081);
        return [k * half, (grade * z - slab) * (1 - v) + top * v, z];
      },
      (_u, v) => 0.64 + 0.28 * v,
      stepRun,
      slab,
      k === 1,
    );
  b.sheet(
    1,
    1,
    s.slate,
    (u, v) => [(u - 0.5) * bridgeWidth, v * length * grade - slab, v * length],
    1,
    bridgeWidth,
    length,
  );
  imperialWay(b, detail);
  if (detail) {
    const slabs = detail === 2 ? 10 : 3;
    for (let i = 0; i < n; i++) {
      const h = (i + 1) * stepHeight;
      const z = halfLanding + i * tread;
      b.sheet(
        slabs,
        detail === 2 ? 2 : 1,
        s.flight,
        (u, v) => [(u - 0.5) * bridgeWidth, h, z + v * tread - 0.016 * (1 - v)],
        1,
        bridgeWidth,
        tread,
        true,
      );
      b.sheet(
        slabs,
        1,
        s.riser,
        (u, v) => [(u - 0.5) * bridgeWidth, h - stepHeight * (1 - v) - 0.021 * v, z],
        (_u, v) => 0.824 + 0.176 * v,
        bridgeWidth,
        stepHeight,
        true,
      );
      b.sheet(
        slabs,
        1,
        s.nosing,
        (u, v) => [(u - 0.5) * bridgeWidth, h - 0.021 * (1 - v), z - 0.016 * v],
        1,
        bridgeWidth,
        0.027,
        true,
      );
      for (const k of [-1, 1])
        b.sheet(
          1,
          1,
          s.jade,
          (u, v) => [k * half, h + stepHeight * (u - 1) * (1 - v), z + u * tread],
          1,
          tread,
          stepHeight,
          k === 1,
        );
    }
  } else {
    // Average the risers once they project to less than a pixel and alias against each other.
    b.sheet(
      12,
      1,
      s.flight,
      (u, v) => [(u - 0.5) * bridgeWidth, v * stairRise + 0.081, halfLanding + v * stepRun],
      1,
      bridgeWidth,
      n,
      true,
    );
  }
  for (const k of [0, 1]) {
    const z = k * (length - halfLanding);
    b.block(
      0,
      k * stairRise - 2.66,
      z + halfLanding * 0.5,
      bridgeWidth + 0.106,
      5.32,
      halfLanding,
      s.jade,
    );
    b.sheet(
      12,
      3,
      s.paving,
      (u, v) => [(u - 0.5) * bridgeWidth, k * stairRise + 0.014, z + v * halfLanding],
      1,
      bridgeWidth,
      halfLanding,
      true,
    );
  }
  for (const k of [-1, 1]) {
    const x = k * (half - 0.35);
    guard(b, x, 0.046, halfLanding, stepRun, n / 4, detail, pitch);
    guard(b, x, 0.018, 0, halfLanding, 3, detail);
    guard(b, x, stairRise + 0.018, length - halfLanding, halfLanding, 3, detail);
    b.sweep(
      [
        [x, 0.018, halfLanding],
        [x, stairRise + 0.018, length - halfLanding],
      ],
      0.453,
      s.jade,
      4,
    );
    b.sweep(
      [
        [x, 0.18, halfLanding],
        [x, stairRise + 0.18, length - halfLanding],
      ],
      0.234,
      s.weathered,
      4,
    );
    if (detail) {
      for (let i = 0; i < 10; i++) {
        const mid = ((i + 0.5) * stepRun) / 10;
        const z = halfLanding + mid;
        const y = mid * pitch;
        b.block(x, y + 0.343, z, 0.644, 0.704, 0.644, s.weathered);
        b.block(x, y + 0.647, z, 0.697, 0.084, 0.697, s.alabaster);
        b.place(x, y + 0.686, z, 0, () => flowerStandard(b, 0, 0, detail), 0.87);
      }
      const start = halfLanding + 0.23;
      const frieze = stepRun - 0.46;
      b.sheet(
        12,
        1,
        s.relief,
        (u, v) => {
          const z = start + u * frieze;
          return [k * (half + 0.018), grade * z - 3.51 + 1.683 * v, z];
        },
        1.086,
        frieze,
        1.683,
        k === 1,
      );
      for (const dy of [-1.67, -3.65]) {
        b.sweep(
          [
            [k * half, dy, 0],
            [k * half, dy + length * grade, length],
          ],
          0.25,
          s.alabaster,
        );
      }
    }
  }
  arch(b, detail);
  return b.finish();
}

export function stairPier(detail: Detail) {
  const b = new Masonry();
  pier(b, detail);
  for (const k of [-1, 1]) {
    b.block(k * (half + 1.59), -1.895, 0, 4.52, 3.76, 8.48, s.jade);
    b.block(k * (half + 1.59), -3.847, 0, 4.94, 0.56, 8.91, s.relief);
    const edge = k * (half + 1.74);
    b.block(edge, -1.554, 0, 5.66, 3.177, 17.5, s.alabaster);
    b.block(edge, -3.26, 0, 6.21, 0.58, 18.43, s.weathered);
    b.block(edge, -3.02, 0, 6.38, 0.327, 18.62, s.bronze);
    b.block(edge, -4.88, 0, 5.28, 2.63, 15.49, s.jade);
    for (const sign of [-1, 1]) {
      const z = sign * 6.84;
      b.block(edge, -9.48, z, 4.24, 13.9, 4.72, s.jade);
      b.block(edge, -4.86, z, 5.1, 0.513, 5.23, s.crane);
      marker(b, edge, z, 0.05, 1.33, detail);
      if (detail) {
        b.block(edge, -286, z, 3.75, 551, 3.824, s.alabaster);
        b.block(edge, -12.2, z, 4.43, 4.49, 4.996, s.crane);
        b.block(edge, -14.913, z, 4.52, 1.053, 5.437, s.bronze);
        b.block(edge, -15.78, z, 4.84, 0.6, 5.72, s.jade);
      }
    }
    guard(b, edge + 2.42 * k, 0.03, -6.71, 13.42, 5, detail);
    if (detail) {
      b.block(edge + k * 2.71, -1.68, 0, 0.39, 2.07, 8.93, s.crane);
      for (const j of [-1, 0, 1])
        b.block(edge + k * 2.916, -1.5, j * 3.2, 0.12, 2.215, 3.18, s.crane);
    }
  }
  return b.finish();
}

export function threshold() {
  const b = new Masonry();
  const width = 56,
    depth = 29;
  b.block(0, -8.14, 0, width, 15.72, depth, s.jade);
  b.block(0, -0.23, 0, width + 0.21, 0.46, depth + 0.21, s.paving);
  b.block(0, -3, 0, width + 1.21, 0.46, depth + 1.21, s.alabaster);
  b.block(0, -12, 0, width + 1.33, 0.83, depth + 1.33, s.weathered);
  b.block(0, -288, 0, width - 4, 550, depth - 4, s.jade, 0.82);
  for (const k of [-1, 1]) {
    const edge = k * (width * 0.5 - 0.34);
    guard(b, edge, 0, -depth * 0.5, depth, 14, 2);
    marker(b, edge, 0, 0, 1.28, 2);
    for (const j of [-1, 1]) {
      marker(b, edge, j * (depth * 0.5 - 0.93), 0, 0.95, 2);
      b.block(edge, -256, j * (depth * 0.5 - 2), 4.86, 512, 5.19, s.jade);
    }
  }
  for (const side of [-1, 1]) {
    b.place(0, 0, side * depth * 0.5, side === 1 ? 0 : Math.PI, () => {
      for (let i = -4; i <= 4; i++) {
        const x = width * 0.104 * i;
        b.block(x, -7.25, 0.21, width * 0.098, 7.57, 0.59, s.crane);
        b.block(x, -256, -1.15, 2.96, 485, 2.447, s.alabaster);
        b.block(x, -14.69, 0.11, 3.03, 3.6, 1.295, s.weathered);
      }
    });
  }
  return b.finish();
}

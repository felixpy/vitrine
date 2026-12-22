import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const size = 1024;
const output = fileURLToPath(
  new URL('../../public/assets/three-jade-capital/cloud-scroll.webp', import.meta.url),
);
const high = new Float32Array(size * size);
const facet = new Float32Array(high.length);
const outside = new Float32Array(high.length).fill(64);
const wrap = (x) => (x + size) % size;
const S = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// A cubic carries its own taper. Keep the edge of the chisel below the
// crest and wrap each stroke before computing the slope across the seam.
function stroke(z, begin, ...arcs) {
  let [ax, ay, ar] = begin;
  for (const [bx, by, cx, cy, dx, dy, dr] of arcs) {
    const length =
      Math.hypot(ax - bx, ay - by) + Math.hypot(bx - cx, by - cy) + Math.hypot(cx - dx, cy - dy);
    const count = Math.ceil(length * 0.89);
    for (let i = 0; i <= count; i++) {
      const t = i / count,
        s = 1 - t;
      const x = s * s * s * ax + 3 * s * s * t * bx + 3 * s * t * t * cx + t * t * t * dx;
      const y = s * s * s * ay + 3 * s * s * t * by + 3 * s * t * t * cy + t * t * t * dy;
      const r = ar + (dr - ar) * t;
      const pad = r + 14;
      for (let v = Math.max(0, Math.floor(y - pad)); v <= Math.min(size - 1, y + pad); v++) {
        for (let u = Math.floor(x - pad); u <= x + pad; u++) {
          const d = Math.sqrt((x - u) ** 2 + (y - v) ** 2);
          const k = v * size + wrap(u);
          if (d - r < outside[k]) outside[k] = d - r;
          if (d >= r) continue;
          const w = (r - d) / r;
          const peak = Math.sqrt(Math.max(0, w * (2 - w)));
          const level = z * (Math.min(1, r / 29) * 4 + Math.min(r, 69) * 0.12);
          const h = (0.34 * S(0, 0.16, w) + 0.66 * peak) * level;
          if (h > high[k]) {
            high[k] = h;
            facet[k] =
              S(9, 31, r) *
              (1.69 * Math.exp(-(((w - 0.274) * 16) ** 2)) +
                0.84 * Math.exp(-(((w - 0.455) * 21) ** 2)));
          }
        }
      }
    }
    ax = dx;
    ay = dy;
    ar = dr;
  }
}
function cloud(x, y, scale, sign = 1) {
  const point = ([a, b, r]) => [x + a * sign * scale, y + b * scale, r * scale];
  const cut = (depth, first, ...arcs) =>
    stroke(
      depth,
      point(first),
      ...arcs.map(([a, b, c, d, e, f, r]) => [
        x + a * sign * scale,
        y + b * scale,
        x + c * sign * scale,
        y + d * scale,
        ...point([e, f, r]),
      ]),
    );
  cut(
    1,
    [4, 6, 13],
    [57, 10, 53, -68, -16, -52, 22],
    [-112, -26, -56, 130, 49, 83, 30],
    [137, 45, 103, -88, 22, -132, 38],
    [-92, -194, -283, -141, -388, -270, 1],
  );
  cut(
    0.86,
    [-13, -115, 12],
    [-118, -148, -213, -99, -241, -35, 19],
    [-273, 39, -183, 107, -130, 54, 24],
    [-91, 15, -135, -28, -164, -9, 9],
  );
  cut(
    0.88,
    [-126, 63, 14],
    [-134, 110, -78, 154, -30, 131, 19],
    [-18, 218, 132, 223, 139, 114, 29],
    [146, 44, 100, 40, 86, 54, 10],
  );
  cut(0.84, [119, 73, 13], [212, 108, 267, 14, 217, -36, 28], [182, -72, 127, -50, 146, -14, 10]);
  cut(
    0.99,
    [30, -128, 16],
    [131, -98, 95, -183, 216, -142, 26],
    [295, -115, 295, -42, 247, -20, 7],
  );
  cut(0.61, [-30, 130, 11], [-5, 87, 19, 94, 49, 87, 1]);
  cut(0.72, [18, 125, 8], [104, 262, 245, 91, 332, 211, 0.2]);
  cut(0.71, [-224, 21, 12], [-256, 122, -363, 66, -372, 4, 0.1]);
  cut(0.61, [188, -158, 12], [96, -219, 63, -147, -95, -205, 1]);
  cut(0.66, [-311, -187, 0.1], [-251, -95, -234, -214, -146, -93, 0.1]);
  cut(0.65, [-113, 107, 1], [-114, 188, -43, 173, 3, 251, 1]);
}
cloud(364, 548, 0.88);
cloud(849, 294, 0.78, -1);
cloud(177, 193, 0.5);
stroke(
  0.98,
  [-137, 84, 2],
  [90, 37, 101, 88, 286, 143, 23],
  [425, 185, 477, 328, 582, 281, 24],
  [659, 246, 575, 184, 544, 217, 9],
);
stroke(0.79, [190, 95, 0.2], [368, 78, 382, 232, 535, 137, 25], [591, 104, 696, 129, 728, 196, 1]);
stroke(0.75, [524, 91, 1], [355, 115, 450, 47, 664, 79, 16], [740, 91, 724, 195, 808, 175, 4]);
stroke(
  0.82,
  [746, 450, 0.2],
  [611, 395, 676, 303, 550, 379, 21],
  [486, 417, 557, 473, 583, 442, 7],
);
stroke(0.69, [53, 431, 1], [62, 528, 187, 538, 96, 726, 19], [48, 823, 123, 872, 205, 897, 1]);
stroke(
  0.84,
  [808, 543, 1],
  [823, 480, 906, 522, 973, 600, 12],
  [1036, 673, 1076, 595, 1024, 575, 6],
);
stroke(0.69, [571, 886, 1], [438, 795, 582, 641, 667, 670, 21], [737, 698, 695, 772, 662, 739, 10]);
stroke(0.64, [385, 756, 2], [454, 842, 553, 690, 529, 626, 10]);
stroke(0.49, [589, 647, 0.2], [646, 552, 766, 632, 778, 773, 1]);

stroke(
  0.71,
  [824, 555, 0.2],
  [880, 639, 819, 735, 913, 781, 13],
  [1046, 846, 964, 938, 919, 896, 0.5],
);
stroke(
  0.72,
  [105, 738, 0.2],
  [169, 671, 217, 753, 275, 777, 15],
  [349, 810, 354, 897, 303, 891, 7],
);
stroke(0.63, [810, 577, 0.2], [824, 694, 740, 830, 901, 848, 0.3]);
stroke(0.78, [29, 399, 0.2], [64, 337, 137, 441, 165, 391, 10], [197, 335, 139, 337, 141, 353, 4]);
stroke(0.59, [16, 360, 0.2], [75, 333, 68, 305, 151, 316, 7], [184, 321, 248, 338, 270, 301, 0.2]);
stroke(0.66, [487, 885, 0.2], [539, 852, 590, 902, 610, 942, 0.1]);
stroke(0.61, [599, 637, 0.2], [666, 475, 720, 517, 804, 581, 0.2]);
const field = high.map((v, i) => {
  const edge = outside[i];
  const y = Math.floor(i / size);
  return (
    v -
    facet[i] -
    1.73 * Math.exp(-(((edge - 3) / 3.62) ** 2)) +
    1.89 * S(31, 35, y) * (1 - S(37, 43, y)) +
    1.12 * S(51, 54, y) * (1 - S(56, 60, y))
  );
});
const data = Buffer.alloc(size * size * 3);
const height = (x, y) => field[wrap(y) * size + wrap(x)];
const byte = (v) => Math.round(Math.min(255, Math.max(0, v)));
for (let i = 0; i < field.length; i++) {
  const x = i % size,
    y = Math.floor(i / size);
  const slope = (a, b) =>
    0.75 * (height(x - a, y - b) - height(x + a, y + b)) * 0.5 +
    0.25 * (height(x - 2 * a, y - 2 * b) - height(x + 2 * a, y + 2 * b)) * 0.25;
  let occlusion = 0;
  for (let k = 0; k < 12; k++) {
    let horizon = 0;
    for (const r of [4, 9, 18, 32, 53]) {
      const t = (k * Math.PI) / 6;
      const raised =
        height(x + Math.round(Math.cos(t) * r), y + Math.round(Math.sin(t) * r)) - field[i];
      horizon = Math.max(horizon, raised / r);
    }
    occlusion += horizon / Math.sqrt(1 + horizon * horizon);
  }
  data[3 * i] = byte(128 + 107 * slope(1, 0));
  data[3 * i + 1] = byte(225 - (172 * occlusion) / 12 + Math.min(21, 1.59 * field[i]));
  data[3 * i + 2] = byte(128 + 107 * slope(0, 1));
}
execFileSync(
  'magick',
  [
    '-size',
    size + 'x' + size,
    '-depth',
    '8',
    'rgb:-',
    '-flip',
    '-strip',
    '-define',
    'webp:method=6',
    '-define',
    'webp:use-sharp-yuv=true',
    '-quality',
    '96',
    output,
  ],
  { input: data },
);

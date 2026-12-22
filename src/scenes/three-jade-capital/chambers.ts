import { seal } from './insignia';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

function boss(b: Masonry, x: number, y: number, z: number, r: number) {
  b.sheet(
    12,
    4,
    s.leaf,
    (u, v) => {
      const t = 2 * Math.PI * u;
      const rad = r * Math.cos(1.57 * v);
      return [x + rad * Math.cos(t), y + rad * Math.sin(t), z + r * 0.916 * Math.sin(v * 1.57)];
    },
    1.65,
  );
}

function knocker(b: Masonry, x: number, y: number, z: number) {
  const loop = (dx: number, dy: number, dz: number, r: number, thickness: number, lean: number) => {
    b.ring(x + dx, y + dy, z + dz, r, thickness, Math.PI * 0.5 + lean / r, s.leaf, 56, 13, 1.689);
  };
  seal(b, x, y, z, 0.263, 2);
  for (const k of [-1, 1]) {
    b.sweep(
      [
        [x, y + 0.182 * k, z],
        [x, y + 0.333 * k, z + 0.014],
        [x, y + 0.401 * k, z + 0.067],
      ],
      [0.112, 0.083, 0.001],
      s.bronze,
      9,
    );
    b.sweep(
      [
        [x + 0.214 * k, y + 0.048, z],
        [x + 0.296 * k, y + 0.276, z + 0.039],
        [x + 0.389 * k, y + 0.263, z + 0.076],
        [x + 0.354 * k, y + 0.184, z + 0.065],
      ],
      [0.073, 0.056, 0.049, 0.002],
      s.edge,
      7,
    );
  }
  b.sweep(
    [
      [x, y, z + 0.084],
      [x, y - 0.052, z + 0.174],
      [x, y - 0.131, z + 0.147],
      [x, y - 0.107, z + 0.087],
    ],
    0.044,
    s.edge,
    9,
  );
  loop(0, -0.328, 0.138, 0.239, 0.034, 0.021);
  loop(0, -0.328, 0.139, 0.239, 0.012, 0.049);
}

function leaf(b: Masonry, k: number, level: Detail) {
  const mid = k * 1.132;
  b.block(mid, 2.396, 2.678, 2.245, 4.674, 0.122, s.cinnabar, 1.167);
  for (const side of [-1, 1]) {
    const x = mid + 1.064 * side;
    const y = 2.396 + 2.251 * side;
    b.block(x, 2.393, 2.747, 0.102, 4.686, 0.043, s.bronze);
    b.block(mid, y, 2.749, 2.032, 0.172, 0.048, s.gilt);
    if (level === 2) {
      b.block(x - 0.072 * side, 2.396, 2.768, 0.027, 4.307, 0.026, s.leaf);
      b.block(mid, y - 0.116 * side, 2.768, 2.021, 0.029, 0.026, s.leaf);
      b.block(mid, y - 0.281 * side, 2.743, 1.921, 0.249, 0.028, s.enamel, 1.68);
      b.block(mid, y - 0.429 * side, 2.752, 1.949, 0.034, 0.029, s.edge);
    }
  }
  if (level < 2) return;
  const x = k * 0.447;
  const y = 2.371;
  for (let row = -4; row <= 4; row++) {
    const yy = y + 0.398 * row;
    b.block(mid, yy, 2.735, 1.947, 0.039, 0.018, s.bronze, 0.738);
    for (let col = -4; col <= 4; col++) {
      const xx = mid + 0.218 * col;
      if (Math.abs(xx - x) < 0.393 && row >= -1 && row <= 1) continue;
      boss(b, xx, yy, 2.741, 0.063);
    }
  }
  knocker(b, x, y, 2.755);
}

export function greatDoors(b: Masonry, level: Detail) {
  b.block(0, 5.786, 3.033, 6.442, 1.297, 0.981, s.wood);
  for (const k of [-1, 1]) {
    b.block(k * 2.549, 5.153, 3.057, 0.457, 0.571, 1.331, s.bronze);
    b.block(k * 2.546, 6.581, 3.154, 0.621, 0.439, 1.822, s.gilt);
    b.block(k * 2.548, 6.771, 3.148, 0.739, 0.154, 1.797, s.edge);
  }
  b.block(0, 5.774, 3.519, 6.911, 1.436, 0.419, s.gilt, 1.78);
  b.block(0, 5.774, 3.732, 6.61, 1.241, 0.146, s.enamel, 1.509);
  b.block(0, 4.912, 2.689, 5.537, 0.231, 0.56, s.gilt, 1.68);
  b.block(0, 0.005, 2.849, 5.192, 0.01, 0.574, s.bronze);
  for (const k of [-1, 1]) {
    b.place(k * 2.254, 0, 2.678, -k * 1.378, () => {
      b.place(-k * 2.254, 0, -2.678, 0, () => leaf(b, k, level));
    });
    b.block(k * 2.386, 2.412, 2.701, 0.271, 4.829, 0.384, s.gilt, 1.72);
    b.block(k * 2.383, 2.416, 2.901, 0.136, 4.83, 0.056, s.enamel, 1.318);
    b.block(k * 2.431, 0.381, 2.681, 0.496, 0.762, 0.607, s.bronze);
    b.block(k * 2.431, 0.788, 2.681, 0.551, 0.115, 0.691, s.leaf);
    b.block(k * 2.473, 5.793, 3.779, 1.61, 0.891, 0.116, s.gilt, 1.539);
    b.block(k * 2.476, 5.779, 3.842, 1.477, 0.814, 0.061, s.enamel);
    if (level === 2) {
      seal(b, 2.476 * k, 5.779, 3.861, 0.341, 1);
      b.block(k * 2.431, 0.37, 3.003, 0.411, 0.482, 0.079, s.gilt);
      b.block(k * 2.522, 4.644, 2.846, 0.53, 0.383, 0.304, s.enamel);
      b.block(k * 2.392, 4.412, 2.796, 0.413, 0.127, 0.334, s.edge);
      b.sweep(
        [
          [2.479 * k, 4.24, 2.886],
          [2.239 * k, 4.541, 2.974],
          [1.862 * k, 4.781, 2.923],
        ],
        [0.034, 0.096, 0.029],
        s.leaf,
        7,
      );
    }
  }
  b.block(0, 5.77, 3.796, 2.695, 1.192, 0.155, s.bronze);
  b.block(0, 5.77, 3.877, 2.57, 1.081, 0.077, s.enamel, 1.34);
  seal(b, 0, 5.789, 3.904, 0.471, level);
  for (const k of [-1, 1]) {
    b.block(0, 5.778 + k * 0.716, 3.714, 7.07, 0.079, 0.246, s.edge, 1.47);
    b.block(0, 5.78 + k * 0.615, 3.823, 6.61, 0.079, 0.104, s.leaf);
    b.block(0, 4.926 + k * 0.122, 2.856, 5.748, 0.061, 0.387, s.edge);
  }
}

function lantern(b: Masonry, x: number, z: number) {
  b.turned(
    x,
    z,
    [
      [2.326, 0.014, s.edge],
      [2.684, 0.054, s.cinnabar],
      [2.746, 0.054, s.leaf],
      [2.829, 0.155, s.wood],
      [2.863, 0.19, s.edge],
      [2.935, 0.26, s.bronze],
      [3.002, 0.237, s.leaf],
      [3.66, 0.237, s.lantern],
      [3.709, 0.294, s.leaf],
      [3.816, 0.196, s.bronze],
      [3.889, 0.027, s.leaf],
      [4.752, 0.019, s.bronze],
    ],
    8,
  );
  for (let j = 0; j < 8; j++) {
    const a = j * Math.PI * 0.25;
    b.drum(x + 0.234 * Math.cos(a), z + 0.234 * Math.sin(a), 2.952, 0.746, 0.015, s.bronze, 5);
  }
}

function audience(b: Masonry, level: Detail) {
  b.block(0, 2.412, 5.459, 4.78, 4.817, 0.314, s.wood);
  b.block(0, 2.652, 5.657, 3.97, 3.865, 0.129, s.cinnabar, 1.66);
  b.block(0, 2.59, 5.746, 2.127, 3.35, 0.116, s.gilt, 1.87);
  if (!level) return;
  b.block(0, 0.0018, 16.69, 4.69, 0.0056, 22.26, s.slate, 0.66);
  b.block(0, 0.0038, 19.77, 1.417, 0.0035, 20.56, s.cinnabar, 1.39);
  for (const k of [-1, 1]) {
    b.block(k * 0.672, 0.00535, 19.77, 0.023, 0.0017, 20.56, s.leaf);
    b.block(k * 0.608, 0.00535, 19.77, 0.009, 0.0017, 20.56, s.edge);
    b.block(k * 1.568, 2.571, 5.754, 0.747, 3.251, 0.119, s.enamel, 1.48);
    b.block(k * 1.146, 2.591, 5.853, 0.116, 3.684, 0.135, s.leaf);
    b.block(0, 2.55 + 1.795 * k, 5.859, 3.965, 0.149, 0.175, s.leaf);
    b.drum(k * 1.966, 6.31, 0.016, 4.811, 0.162, s.cinnabar, 12);
    b.drum(k * 1.966, 6.31, 3.91, 0.466, 0.171, s.gilt, 12);
  }
  b.block(0, 0.254, 6.847, 3.098, 0.498, 2.452, s.wood);
  b.block(0, 0.499, 6.847, 3.26, 0.063, 2.487, s.gilt);
  b.block(0, 0.591, 6.847, 3.243, 0.121, 2.438, s.cinnabar);
  const count = level === 2 ? 42 : 7;
  const run = 1.47 / count;
  for (let i = 0; i < count; i++) {
    const h = 0.005 + (0.646 * (i + 1)) / count;
    const z = 9.538 - i * run;
    b.block(0, h * 0.5, z - run * 0.5, 1.728, h, run + 0.0003, s.slate);
    b.block(0, h - 0.002, z, 1.749, 0.004, 0.004, s.leaf);
  }
  seal(b, 0, 2.981, 5.811, 0.795, 1);
  b.block(0, 0.74, 6.691, 1.33, 0.226, 0.761, s.bronze);
  b.block(0, 0.905, 6.697, 1.455, 0.121, 0.789, s.gilt, 1.73);
  b.block(0, 1.439, 6.333, 1.31, 0.935, 0.126, s.gilt, 1.91);
  b.block(0, 1.458, 6.411, 1.113, 0.769, 0.037, s.cinnabar, 1.418);
  for (const k of [-1, 1]) {
    b.block(k * 0.624, 1.076, 6.724, 0.08, 0.266, 0.609, s.gilt);
    b.block(k * 0.624, 1.228, 6.724, 0.14, 0.074, 0.637, s.leaf);
    b.drum(k * 0.649, 6.323, 0.893, 1.116, 0.066, s.leaf);
    b.drum(k * 0.649, 6.323, 2, 0.116, 0.096, s.edge, 9, 0.006);
  }
  b.block(0, 4.849, 12, 4.87, 0.228, 13.051, s.wood);
  for (let i = 0; i < 5; i++) {
    const z = 7.16 + i * 2.577;
    b.block(0, 4.652, z, 4.706, 0.233, 0.367, s.enamel, 1.558);
    b.block(0, 4.525, z, 4.714, 0.039, 0.391, s.leaf);
    for (const k of [-1, 1]) {
      const x = k * 2.128;
      b.drum(x, z, 0.004, 4.58, 0.159, s.cinnabar, 12, 0.147, 1.43);
      b.drum(x, z, 0.004, 0.204, 0.208, s.bronze, 12, 0.168);
      b.drum(x, z, 4.03, 0.314, 0.164, s.gilt, 12);
      b.block(x, 4.411, z, 0.849, 0.241, 0.458, s.gilt);
      b.block(k * 2.297, 2.081, z + 1.288, 0.101, 3.869, 2.24, s.screen, 1.23);
      if (level === 2 && i % 2 === 0) lantern(b, k * 1.416, z);
    }
  }
}

export function throneRoom(b: Masonry, level: Detail) {
  audience(b, level);
  b.place(0, 0, 0, Math.PI, () => audience(b, level ? 1 : 0));
}

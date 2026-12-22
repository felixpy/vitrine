import { Masonry, surface as s } from './masonry';
import { bracket, colonnade } from './portico';
import { type Detail, roof } from './roofs';
import { coverRoof } from './roof-tiles';
import { tablet } from './insignia';

export function courtGate(detail: Detail) {
  const b = new Masonry();
  const bays = [-17.8, -13.6, -6.75, -4.2, 4.2, 6.75, 13.6, 17.8];
  for (const k of [-1, 1]) {
    for (const [x, width] of [
      [5.475, 2.55],
      [15.7, 4.2],
    ] as const) {
      b.block(k * x, 4.33, 0, width, 8.66, 8.732, s.cinnabar, 0.893);
      b.block(k * x, 0.71, 0, width + 0.07, 1.42, 8.776, s.jade);
      b.block(k * x, 1.391, 0, width + 0.16, 0.133, 8.86, s.bronze);
    }
    b.place(0, 0, 0, k > 0 ? 0 : Math.PI, () => {
      for (const x of bays) {
        const r = Math.abs(x) < 5 ? 0.49 : 0.423;
        b.drum(x, 5, 0, 8.114, r, s.cinnabar, detail === 2 ? 22 : 10, r * 0.926, 1.43);
        b.drum(x, 5, 0, 0.445, r * 1.51, s.jade, 12);
        if (detail) {
          b.drum(x, 5, 0.43, 0.18, r * 1.312, s.crane, 12);
          b.drum(x, 5, 0.603, 0.254, r * 1.071, s.bronze);
          b.drum(x, 5, 7.136, 0.576, r * 1.097, s.gilt);
          if (detail === 2) bracket(b, x, 7.56, 5, 0.426, 0);
          else b.block(x, 8.487, 5.569, 1.76, 1.64, 1.871, s.gilt);
        }
      }
      b.block(0, 7.831, 5.11, 37.979, 0.654, 1.26, s.enamel, 1.271);
      b.block(0, 7.523, 5.216, 37.239, 0.114, 1.281, s.edge);
      b.block(0, 9.32, 5.264, 38.194, 0.612, 3.182, s.azurite);
      if (detail) {
        b.block(0, 9.127, 6.823, 38.393, 0.208, 0.121, s.gilt);
        b.block(0, 9.544, 6.915, 39.413, 0.236, 0.315, s.enamel);
        tablet(b, 8.171, 6.852, 0.783, detail);
        for (const sign of [-1, 1]) {
          const cx = sign * 10.175;
          if (k === 1) b.block(cx, 6.487, 0, 6.841, 0.725, 9.93, s.wood);
          b.block(cx, 6.439, 5.091, 6.87, 0.579, 0.386, s.enamel);
          b.block(cx, 6.112, 5.032, 6.943, 0.088, 0.431, s.gilt);
        }
      }
    });
  }
  for (const x of [-10.175, 0, 10.175]) {
    const width = x === 0 ? 7.93 : 6.39;
    const height = x === 0 ? 7.38 : 6.146;
    for (const k of [-1, 1]) {
      const axis = x + k * width * 0.5;
      b.block(axis, height * 0.5, 0, 0.26, height, 1.08, s.wood);
      b.block(
        axis,
        height * 0.504,
        k * width * 0.23,
        0.206,
        height * 0.991,
        width * 0.46,
        s.cinnabar,
        1.229,
      );
      if (detail) {
        for (let i = 0; i < 4; i++)
          b.block(
            axis,
            height * (0.061 + 0.289 * i),
            k * width * 0.23,
            0.246,
            0.151,
            width * 0.46,
            s.bronze,
          );
        b.block(axis, 0.463, 0, 0.42, 0.926, 1.23, s.weathered);
      }
    }
  }
  b.block(0, 8.716, 0, 36.775, 2.519, 11.28, s.wood, 0.861);
  b.block(0, 9.428, 0, 38.691, 0.943, 13.933, s.enamel);
  const tier = detail === 2 ? 1 : detail;
  roof(b, 45, 18.9, 9.817, 2.38, detail, false, s.amber);
  colonnade(b, 30.773, 9.736, 10.38, 5.491, 7, tier, true);
  roof(b, 37.84, 14.314, 15.871, 4.135, detail, false, s.amber);
  return b.finish();
}

// Each span has a covered walk in front of the painted masonry.
export function cloisterBay(detail: Detail) {
  const b = new Masonry();
  // Recessed grilles can be seen from either court.
  b.block(0, 1.017, -3.89, 12, 2.034, 0.731, s.cinnabar);
  b.block(0, 8.337, -3.89, 12, 2.217, 0.76, s.cinnabar);
  for (const side of [-1, 1]) {
    b.block(0, 7.517, -3.89 + side * 0.383, 12, 0.484, 0.224, s.enamel);
    b.block(0, 7.185, -3.89 + side * 0.431, 12, 0.144, 0.213, s.leaf);
    b.block(0, 2.094, -3.89 + side * 0.372, 12, 0.289, 0.254, s.jade);
    if (detail) {
      b.block(0, 8.173, -3.89 + side * 0.414, 12, 0.319, 0.218, s.azurite);
      b.block(0, 8.563, -3.89 + side * 0.332, 12, 0.346, 0.379, s.gilt);
    }
  }
  for (const x of [-5.711, 0, 5.711]) {
    b.block(x, 4.627, -3.89, x === 0 ? 1.193 : 0.58, 5.423, 0.741, s.cinnabar, 1.337);
    b.block(x, 4.418, -4.311, x === 0 ? 0.871 : 0.293, 5.389, 0.317, s.wood, 1.51);
  }
  b.block(0, 0.762, -3.87, 12, 1.524, 0.816, s.jade);
  b.block(0, 1.482, -3.88, 12, 0.167, 0.923, s.leaf);
  for (const x of [-3, 3]) {
    b.drum(x, 3.059, 0, 8.363, 0.328, s.cinnabar, detail === 2 ? 16 : 8, 0.306, 1.416);
    b.drum(x, 3.059, 0, 0.563, 0.491, s.jade, 10);
    b.block(x, 4.657, -3.89, 5.293, 5.158, 0.125, s.screen, 0.973);
    if (!detail) continue;
    b.drum(x, 3.059, 0.51, 0.263, 0.389, s.bronze);
    b.drum(x, 3.059, 7.033, 0.416, 0.368, s.gilt);
    for (const sign of [-1, 1]) {
      const face = -3.89 + sign * 0.144;
      for (let i = -4; i <= 4; i++) {
        b.block(
          x + 0.612 * i,
          4.654,
          face,
          i % 2 === 0 ? 0.153 : 0.079,
          4.988,
          0.209,
          s.wood,
          1.328,
        );
      }
      for (const j of [-1, 1]) {
        b.block(x, 4.652 + j * 1.814, face, 4.961, 0.171, 0.238, s.lattice);
        b.block(x, 4.652 + j * 1.663, face, 4.968, 0.067, 0.244, s.leaf);
        b.block(x, 4.652 + j * 2.391, face, 4.961, 0.156, 0.238, s.gilt);
      }
      b.block(x, 1.773, face + sign * 0.27, 4.827, 0.417, 0.128, s.crane);
    }
    b.drum(x, -4.126, 0, 8.8, 0.294, s.cinnabar, detail === 2 ? 16 : 9, 0.274, 1.134);
    b.drum(x, -4.126, 0, 0.481, 0.429, s.alabaster, 10);
    b.drum(x, -4.126, 7.863, 0.415, 0.341, s.gilt, 10);
    b.block(x, 7.936, 0, 0.502, 0.546, 9.911, s.enamel);
    b.block(x, 8.625, 3.636, 1.769, 1.113, 1.911, s.enamel);
    b.block(x, 8.899, 4.481, 2.331, 0.481, 0.677, s.gilt);
  }
  b.block(0, 9.19, 0, 12, 0.71, 10.412, s.wood);
  b.block(0, 7.893, 3.1, 12, 0.781, 1.048, s.enamel, 1.163);
  b.block(0, 7.497, 3.179, 12, 0.119, 1.227, s.edge);
  for (const side of [-1, 1]) {
    b.place(0, 0, 0, side < 0 ? Math.PI : 0, () =>
      coverRoof(
        b,
        s.peacock,
        (u, v) => [(u - 0.5) * 12, 9.478 + v * (1.202 + v * 1.472), 6.024 * (1 - v)],
        12,
        6,
        4,
        7,
        detail === 2,
        0.373,
      ),
    );
    b.block(0, 9.342, side * 5.588, 12, 0.322, 0.89, s.bronze);
    b.block(0, 9.307, side * 6.012, 12, 0.097, 0.156, s.edge);
  }
  b.block(0, 12.131, 0, 12, 0.525, 0.68, s.ridge);
  b.block(0, 12.432, 0, 12, 0.135, 0.71, s.leaf);
  return b.finish();
}

export function cornerTower(detail: Detail) {
  const b = new Masonry();
  for (let i = 0; i < 4; i++) {
    b.place(0, 0, 0, i * Math.PI * 0.5, () => {
      for (const x of [-6, -3.436, 3.436]) {
        b.drum(x, 6, 0, 11.131, 0.518, s.cinnabar, detail ? 18 : 8, 0.448, 1.318);
        b.drum(x, 6, 0, 0.522, 0.665, s.jade, 10);
        if (!detail) continue;
        b.drum(x, 6, 0.51, 0.34, 0.547, s.bronze, 10);
        b.drum(x, 6, 9.067, 0.53, 0.525, s.gilt, 12);
        if (detail === 2) bracket(b, x, 9.727, 6, 0.47, 0);
        else b.block(x, 10.475, 6.691, 2.437, 2.153, 1.861, s.enamel);
      }
      b.block(0, 10.195, 6.047, 13.83, 1.318, 1.122, s.enamel);
      b.block(0, 9.579, 6.041, 13.86, 0.11, 1.247, s.leaf);
      b.block(0, 11.523, 7.312, 15.427, 0.477, 0.852, s.azurite);
      b.block(0, 11.849, 7.654, 15.977, 0.274, 0.316, s.gilt);
    });
  }
  b.block(0, 11.822, 0, 15.952, 1.041, 15.952, s.wood);
  roof(b, 21.3, 21.3, 12.55, 6.44, detail, false, s.peacock);
  return b.finish();
}

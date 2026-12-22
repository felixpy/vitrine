import { guard, marker } from './carving';
import { colonnade } from './portico';
import { Masonry, surface as s } from './masonry';
import { roof, type Detail } from './roofs';

export function crossing(detail: Detail) {
  const b = new Masonry();
  b.block(0, 26.638, 0, 45.828, 3.802, 23.994, s.azurite, 0.839);
  b.block(0, 27.636, 0, 49.764, 2.571, 31.781, s.enamel, 1.49);
  b.block(0, 29.081, 0, 53.302, 1.097, 39.853, s.bronze);
  b.block(0, 32.508, 0, 54.383, 3.602, 40.641, s.enamel);
  b.block(0, 34.145, 0, 54.594, 0.243, 40.876, s.leaf);
  b.block(0, 34.438, 0, 54.79, 0.36, 41.083, s.jade);
  if (detail) {
    for (const k of [-1, 1]) {
      b.place(0, 0, 0, k < 0 ? Math.PI : 0, () => {
        b.block(0, 29.258, 20.941, 58.19, 0.484, 3.673, s.leaf);
        b.block(0, 28.354, 19.231, 56.75, 1.342, 2.718, s.enamel, 1.216);
        for (let i = -3; i <= 3; i++) {
          const x = i * 7.17;
          b.block(x, 27.191, 17.08, 1.764, 0.911, 7.617, s.gilt, 1.612);
          b.block(x, 27.896, 19.127, 1.971, 0.751, 6.861, s.azurite);
          b.block(x, 28.664, 21.137, 1.862, 0.783, 6.418, s.leaf);
          if (detail === 2) {
            b.block(x, 28.018, 22.561, 1.447, 1.053, 0.296, s.gilt);
            for (const j of [-1, 1])
              b.sweep(
                [
                  [x, 26.819, 17.377],
                  [x + 2.693 * j, 28.186, 19.47],
                  [x + 3.129 * j, 29.11, 23.768],
                ],
                [0.411, 0.314, 0.192],
                s.bronze,
              );
          }
        }
      });
    }
  }
  roof(b, 77.3, 62.7, 30.86, 9.72, detail);
  colonnade(b, 51.714, 38.114, 34.618, 10.213, 7, detail, true);
  roof(b, 63.9, 51.3, 44.831, 14.46, detail);
  return b.finish();
}

export function galleryGate(detail: Detail) {
  const b = new Masonry();
  b.block(0, -0.446, 7, 33.32, 0.892, 14, s.polished, 1, detail ? 6 : 1);
  b.block(0, -2.752, 7, 35.764, 3.804, 14, s.jade);
  b.block(0, -4.899, 7, 36.178, 0.598, 14.424, s.crane);
  b.block(0, -5.591, 7, 36.441, 0.947, 14.761, s.alabaster);
  b.block(0, -9.158, 7, 34.183, 6.257, 14.241, s.weathered);
  b.block(0, -12.674, 7, 34.461, 0.959, 14.476, s.jade);
  for (const k of [-1, 1]) {
    const x = k * 9.3;
    b.block(k * 17.33, -0.446, 7, 1.34, 0.892, 14, s.jade);
    b.block(x, -126, 7, 9.63, 231, 11.384, s.jade, 0.941);
    b.block(x, -14.236, 7, 11.087, 2.616, 13.123, s.crane);
    b.block(x, -15.827, 7, 11.391, 0.592, 13.221, s.leaf);
    b.block(x, -17.343, 7, 10.478, 2.674, 12.318, s.jade);
    b.drum(x, 6.364, 0, 25.16, 2.68, s.marble, detail === 2 ? 52 : 16, 2.532);
    b.turned(
      x,
      6.364,
      [
        [0.0, 3.27, s.weathered],
        [0.466, 3.271, s.jade],
        [0.64, 3.131, s.bronze],
        [2.04, 3.13, s.gilt],
        [2.234, 3.143, s.leaf],
        [2.547, 2.658, s.alabaster],
      ],
      detail === 2 ? 42 : 14,
    );
    b.block(x, 24.816, 6.363, 7.251, 3.191, 7.518, s.enamel, 1.691);
    b.block(x, 23.226, 6.363, 7.614, 0.278, 7.927, s.leaf);
    guard(b, k * 17.723, 0, 0, 13.76, 7, detail);
    marker(b, k * 17.58, 13.527, 0, 0.858, detail);
    if (detail) {
      b.turned(
        x,
        6.364,
        [
          [20.981, 2.543, s.leaf],
          [21.416, 2.916, s.edge],
          [22.913, 2.966, s.gilt],
          [23.217, 3.159, s.leaf],
        ],
        detail === 2 ? 46 : 14,
      );
      for (const side of [-1, 1]) {
        b.block(x + side * 3.291, -130.16, 12.637, 1.533, 227, 1.347, s.alabaster);
        b.block(x + side * 3.291, -17.372, 12.701, 2.147, 2.241, 1.971, s.crane);
      }
    }
  }
  for (const k of [-1, 1]) {
    b.place(k * 9.116, 0, 13.738, k * Math.PI * 0.5, () => guard(b, 0, 0, 0, 8.414, 4, detail));
  }
  b.block(0, 25.731, 7.227, 26.718, 2.471, 5.732, s.enamel);
  b.block(0, 24.489, 7.369, 27.123, 0.236, 5.974, s.leaf);
  b.block(0, 27.972, 7.472, 34.001, 2.057, 6.276, s.azurite);
  b.block(0, 29.34, 5.376, 37.165, 0.863, 11.347, s.gilt);
  if (detail)
    for (let j = -5; j <= 5; j++) {
      b.block(j * 3.078, 27.659, 10.241, 1.213, 1.357, 2.764, s.enamel);
      b.block(j * 3.078, 28.186, 11.277, 1.671, 0.761, 2.494, s.leaf);
      b.block(j * 3.078, 28.866, 12.479, 2.914, 0.627, 2.713, s.gilt);
    }
  return b.finish();
}

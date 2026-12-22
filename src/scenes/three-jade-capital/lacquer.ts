import { Masonry, surface as s } from './masonry';

export function screenJoinery(
  b: Masonry,
  x: number,
  z: number,
  w: number,
  h: number,
  count: number,
) {
  const bay = w / count;
  const r = w * 0.014;
  const style = Math.round(Math.abs(x / w)) % 3;
  for (let i = 0; i < count; i++) {
    const mid = x + (i + 0.5 - count / 2) * bay;
    b.block(mid, h * 0.203, z + r * 1.387, bay * 0.795, h * 0.178, r * 0.593, s.wood, 1.113);
    b.block(
      mid,
      h * 0.203,
      z + r * 1.622,
      bay * 0.704,
      h * 0.161,
      r * 0.38,
      style === 1 ? s.gilt : s.enamel,
      style === 2 ? 0.615 : 0.842,
    );
    b.block(mid, h * 0.368, z + r * 1.342, bay * 0.951, h * 0.057, r * 0.785, s.gilt, 1.583);
    b.block(
      mid + bay * 0.451,
      h * 0.501,
      z + r * 1.479,
      r * 0.472,
      h * 0.883,
      r * 0.506,
      s.leaf,
      1.239,
    );
    if (style === 2)
      b.block(mid, h * 0.784, z + r * 1.362, bay * 0.962, r * 1.051, r * 0.787, s.cinnabar);
  }
  b.block(x, h * 0.033, z + r * 1.12, w, h * 0.067, r * 2.48, s.bronze, 1.32);
  b.block(x, h * 0.058, z + r * 1.18, w, h * 0.017, r * 3.182, s.edge);
  b.block(x, h * 0.412, z + r * 1.68, w, h * 0.012, r * 1.17, s.edge);
  b.block(x, h * 0.931, z + r * 1.338, w, h * 0.069, r * 1.806, s.gilt, 1.649);
  b.block(x - w * 0.498, h * 0.499, z + r * 1.773, r * 1.788, h, r * 2.3, s.cinnabar);
}

export function goldCollar(b: Masonry, x: number, y: number, z: number, r: number) {
  b.place(
    x,
    y,
    z,
    0,
    () => {
      b.turned(
        0,
        0,
        [
          [-1.96, 0.903, s.cinnabar],
          [-1.843, 1.085, s.bronze],
          [-1.746, 1.131, s.edge],
          [-1.596, 1.073, s.leaf],
        ],
        25,
      );
      for (const k of [-1, 1]) {
        b.block(2.469 * k, -0.469, 0.439, 2.478, 0.707, 1.412, s.enamel, 1.248);
        b.block(2.97 * k, -0.861, 0.439, 1.442, 0.217, 1.543, s.edge, 1.71);
        b.sweep(
          [
            [k * 0.773, -2.731, 0.257],
            [k * 1.094, -2.336, 0.423],
            [k * 1.163, -1.818, 0.606],
            [k * 1.73, -1.291, 0.86],
            [k * 2.262, -1.308, 0.874],
            [k * 2.321, -1.591, 0.737],
            [k * 2.052, -1.683, 0.741],
            [k * 1.928, -1.498, 0.75],
          ],
          [0.264, 0.218, 0.264, 0.372, 0.271, 0.194, 0.124, 0.002],
          s.edge,
          9,
          1.724,
        );
      }
      b.block(0, -0.811, 1.483, 1.546, 1.002, 0.459, s.enamel, 1.45);
      b.block(0, -0.884, 1.728, 1.04, 0.916, 0.169, s.gilt, 1.451);
      b.block(0, -1.352, 1.721, 1.172, 0.181, 0.246, s.leaf, 1.44);
    },
    r,
  );
}

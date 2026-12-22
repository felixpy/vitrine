import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

function cornice(b: Masonry, span: number, edge: number, detail: Detail) {
  const count = 18,
    step = span / count;
  b.block(0, -0.266, edge - 1.933, span + 0.559, 0.532, 4.266, s.alabaster);
  b.block(0, -0.624, edge - 2.343, span + 0.439, 0.209, 4.886, s.crane);
  b.block(0, -0.865, edge - 2.691, span + 0.269, 0.281, 5.287, s.jade);
  b.block(0, -1.09, edge - 2.8, span - 0.214, 0.268, 4.652, s.weathered);
  b.block(0, 0.378, edge, span, 0.523, 0.112, s.crane, 1.31);
  b.block(0, 0.689, edge, span, 0.13, 0.246, s.alabaster, 1.17);
  b.block(0, 0.08, edge, span, 0.173, 0.327, s.jade);
  if (detail === 2) {
    b.block(0, -0.147, edge + 0.191, span + 0.611, 0.051, 0.107, s.edge, 1.35);
    b.block(0, -0.513, edge + 0.116, span + 0.476, 0.072, 0.264, s.bronze);
    b.block(0, 0.529, edge + 0.072, span, 0.041, 0.096, s.bronze);
    for (const side of [-1, 1]) {
      const end = side * span * 0.5;
      b.block(end, 0.303, edge - 1.553, 0.133, 0.613, 3.149, s.relief);
      b.block(end, 0.693, edge - 1.554, 0.279, 0.191, 3.193, s.alabaster);
    }
  }
  for (let i = 0; i <= count; i++) {
    const x = (i - count / 2) * step;
    const peg = i % 3 === 0;
    if (detail === 1 && !peg) continue;
    const w = peg ? 0.419 : 0.29;
    b.block(x, 0.45, edge, w, 0.921, w * 1.087, s.alabaster);
    b.block(x, 0.855, edge, w * 1.194, 0.093, w * 1.217, s.weathered);
    if (peg) {
      b.block(x, -0.823, edge - 1.29, 1.223, 0.471, 2.974, s.jade);
      b.block(x, -1.136, edge - 1.846, 1.064, 0.316, 3.55, s.crane, 1.135);
      b.block(x, -1.374, edge - 2.317, 0.921, 0.315, 3.615, s.alabaster);
      b.block(x, -1.653, edge - 2.953, 0.752, 0.298, 3.291, s.bronze);
      b.block(x, -1.819, edge - 3.171, 0.901, 0.282, 3.411, s.jade);
    }
    if (detail < 2) continue;
    b.block(x, 0.137, edge, w * 1.318, 0.274, w * 1.369, s.weathered);
    b.turned(
      x,
      edge,
      [
        [0.879, 0.467 * w, s.leaf],
        [0.956, 0.471 * w, s.jade],
        [1.024, 0.625 * w, s.crane],
        [1.213, 0.335 * w, s.alabaster],
        [1.382, 0.001, peg ? s.leaf : s.jade],
      ],
      8,
    );
    if (peg) b.block(x, 0.525, edge + w * 0.591, w * 0.772, 0.492, 0.083, s.crane, 1.31);
    if (i < count)
      b.block(x + 0.5 * step, -0.319, edge + 0.206, step - 0.13, 0.273, 0.057, s.relief);
  }
}

export function lowerTerrace(b: Masonry, span: number, edge: number, detail: Detail) {
  const gap = 6.89;
  const width = span * 0.489 - gap;
  for (const k of [-1, 1]) {
    b.place(k * (gap + width * 0.5), -3.31, edge, 0, () => cornice(b, width, 2.144, detail));
  }
}

import { guard, marker } from './carving';
import { arrival, stairHead, bridgeWidth, landingDepth } from './layout';
import { Masonry, surface as s } from './masonry';

const half = 156;
const head = Math.hypot(arrival[0] - stairHead[0], arrival[2] - stairHead[2]);
const back = head - landingDepth;

export function highLanding() {
  const b = new Masonry();
  const mid = (head + back) * 0.5;
  const length = head - back;
  function terrace(extra: number, top: number, bottom: number) {
    const span = 2 * (half + extra);
    const z = mid + 0.5 * extra;
    b.block(0, top - 0.46, z, span, 0.92, length + extra, s.paving);
    b.block(0, top - 1.039, z, span + 0.81, 0.26, length + extra + 0.78, s.alabaster);
    b.block(0, top - 1.271, z, span + 0.421, 0.212, length + extra + 0.411, s.bronze);
    b.block(
      0,
      (top + bottom) * 0.5 - 0.546,
      z,
      span - 1.13,
      top - bottom - 1.092,
      length + extra - 1.126,
      s.jade,
    );
    b.block(0, bottom + 0.848, z, span - 0.34, 1.276, length + extra - 0.348, s.weathered);
    b.block(0, bottom + 0.342, z, span + 0.489, 0.684, length + extra + 0.481, s.alabaster);
    for (const k of [-1, 1]) {
      const x = half + extra - 0.31,
        edge = head + extra - 0.31;
      guard(b, k * x, top, back, length + extra - 0.32, Math.ceil((length + extra) / 3.8), 1);
      const opening = extra ? 0 : bridgeWidth * 0.5;
      const run = x - opening;
      b.place(k * opening, top, back + 0.29, k * Math.PI * 0.5, () => {
        guard(b, 0, 0, 0, run, Math.ceil(run / 3.7), 1);
      });
      const inner = bridgeWidth * 0.5 + 1.76 + extra * 0.167;
      const w = x - inner;
      b.place(k * inner, top, edge, k * Math.PI * 0.5, () => {
        guard(b, 0, 0, 0, w, Math.ceil(w / 3.3), 1);
        marker(b, 0, 0.04, 0, 1.54, 2);
        marker(b, 0, w, 0, 1.19, 1);
      });
      for (let j = 0; j < 12; j++) {
        const pitch = (x - inner) / 12;
        const u = k * (inner + (j + 0.5) * pitch);
        b.block(u, top - 5.327, edge - 0.241, pitch - 0.816, 7.27, 0.298, s.crane);
        b.block(u + k * 0.5 * pitch, top - 5.55, edge - 0.069, 0.834, 8.782, 0.842, s.alabaster);
      }
    }
  }
  terrace(0, 0, -11.57);
  terrace(6.83, -11.57, -23.14);
  terrace(13.66, -23.14, -34.71);
  b.block(0, -303.9, mid + 6.83, 2 * half + 24, 539, length + 11.61, s.jade);
  for (let j = -8; j <= 8; j++) {
    const x = j * 19.46;
    b.block(x, -275, head + 12.691, 3.1, 484, 2.811, s.alabaster);
    b.block(x, -37.218, head + 13.61, 4.71, 5.1, 2.734, s.weathered);
  }
  b.sheet(
    24,
    12,
    s.court,
    (u, v) => [(u - 0.5) * 2 * half, 0.007, back + v * length],
    1,
    2 * half,
    length,
    true,
  );
  for (const k of [-1, 1]) {
    b.block(k * 18.1, 0.008, mid, 0.29, 0.024, length, s.bronze);
    b.block(k * 18.65, 0.009, mid, 0.114, 0.024, length, s.leaf);
  }
  return b.finish();
}

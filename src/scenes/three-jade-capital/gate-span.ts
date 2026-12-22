import { districts } from './layout';
import { Masonry, surface as s } from './masonry';
import { guard, marker } from './carving';

// Only the two towers at Yingxiao span open air. The gate of the south court
// already has a paved court beneath it and must stay open along its axis.
export function gateSpan() {
  const b = new Masonry();
  const half = districts[3].span * 0.175;
  const width = 31.8;
  const count = 72;
  const x = (t: number) => -half * Math.cos(Math.PI * t);
  const height = (t: number) => -109 + 93 * Math.sin(Math.PI * t);
  b.sheet(
    count,
    4,
    s.weathered,
    (u, v) => [x(u), height(u), (2 * v - 1) * width],
    0.74,
    2 * half,
    2 * width,
  );
  b.block(0, -1.7, 0, half * 2, 3.4, (width + 1.34) * 2, s.paving);
  b.block(0, -3.492, 0, half * 2, 0.712, (width + 1.491) * 2, s.alabaster);
  for (const k of [-1, 1]) {
    const z = k * width;
    b.sheet(
      count,
      3,
      s.jade,
      (u, v) => [x(u), height(u) * (1 - v) - 3.4 * v, z],
      (_u, v) => 0.92 + 0.147 * Math.sin(v * 4),
      2 * half,
      81,
      k < 0,
    );
    b.sheet(
      count,
      2,
      s.weathered,
      (u, v) => [
        x(u) - Math.cos(Math.PI * u) * v * 2.14,
        height(u) + Math.sin(Math.PI * u) * v * 5.19,
        z + k * 0.145,
      ],
      (u, v) => 0.92 + 0.047 * Math.cos(Math.PI * u * 54) + 0.069 * v,
      2 * half,
      6,
      k < 0,
    );
    for (const off of [0.09, 5.1, 6.67]) {
      const rim = Array.from(
        { length: count + 1 },
        (_, i) =>
          [x(i / count), height(i / count) + off, z + k * 0.529] as [number, number, number],
      );
      b.sweep(rim, off === 5.1 ? 0.47 : 0.823, off === 5.1 ? s.bronze : s.alabaster, 8);
    }
    b.block(0, -4.079, k * (width + 0.697), half * 2, 0.473, 1.769, s.bronze);
    b.block(0, -10, z + k * 0.921, 5.78, 13.64, 2.24, s.alabaster);
    b.block(0, -10, z + k * 2.053, 5.06, 11.826, 0.513, s.crane);
    b.place(-half, 0, z, Math.PI / 2, () => guard(b, 0, 0, 0, 2 * half, 128, 1));
    for (let n = -7; n <= 7; n++) marker(b, (n * half) / 8, z, 0, 0.86, 1);
  }
  return b.finish();
}

import type { Point } from './layout';
import { Masonry, surface as s } from './masonry';

export type Glaze = typeof s.tile | typeof s.amber | typeof s.peacock;
type Course = (u: number, v: number) => Point;

function capSurface(k: Glaze) {
  if (k === s.amber) return s.amberCap;
  if (k === s.peacock) return s.peacockCap;
  return s.blueCap;
}

// Project parallel courses up the pitch, stopping each roll at the hip.
// The broad roofs also carry smaller courses in the glaze normal.
export function coverRoof(
  b: Masonry,
  surface: Glaze,
  sample: Course,
  width: number,
  ridge: number,
  cols: number,
  rows: number,
  raised: boolean,
  pitch: number,
  tilesPerRoll = 1,
) {
  const n = 2 * Math.ceil(width / (2 * pitch));
  const spacing = width / n;
  const diameter = spacing * (tilesPerRoll > 1 ? 0.405 : 0.466);
  const radius = diameter * 0.5;
  const [, , toe] = sample(0.5, 0);
  const [, , crest] = sample(0.5, 1);
  const count = ((toe - crest) * tilesPerRoll) / (spacing * 0.746);
  const half = width * 0.5;
  const spanAt = (v: number) => half + v * (ridge - half);
  b.sheet(
    cols,
    rows,
    surface,
    sample,
    (_u, v) => 0.981 + 0.124 * Math.cos(4.7 * v),
    1,
    1,
    false,
    (u, v) => [
      (n * 0.5 + ((2 * u - 1) * spanAt(v)) / spacing) * tilesPerRoll * 0.25,
      v * count * 0.25,
    ],
  );
  if (!raised) return;
  const material = capSurface(surface);
  const endCap =
    surface === s.amber ? s.amberDisc : surface === s.peacock ? s.peacockDisc : s.blueDisc;
  const location = (x: number, v: number) => {
    const u = 0.5 + (0.5 * x) / Math.max(0.000001, spanAt(v));
    return sample(u, v);
  };
  const last = (x: number) =>
    Math.min(0.998, (half - Math.abs(x)) / Math.max(0.000001, half - ridge));
  const depth = toe - crest;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * spacing - half;
    const end = last(x);
    const steps = Math.max(2, Math.ceil(rows * end));
    const front = (-0.97 * radius) / depth;
    const laps = ((end - front) * depth) / (spacing * 0.706);
    b.sheet(
      tilesPerRoll > 1 ? 4 : 7,
      steps,
      material,
      (u, v) => {
        const a = (u - 0.5) * Math.PI;
        const offset = radius * Math.sin(a);
        const t = front + (Math.min(end, last(x + offset)) - front) * v;
        const [px, y, z] = location(x + offset, t);
        return [px, y + radius * (0.053 + 1.163 * Math.cos(a)), z];
      },
      (u) =>
        (0.857 + 0.321 * Math.sin(Math.PI * u)) * (0.919 + 0.119 * Math.sin(17.484 * i + width)),
      1,
      laps,
      false,
      (u, v) => [i + u, v * laps],
    );
    const [cx, cy, cz] = location(x, front);
    b.sheet(
      tilesPerRoll > 1 ? 8 : 14,
      2,
      endCap,
      (u, v) => {
        const a = u * Math.PI * 2;
        const r = radius * (v === 0 ? 1.061 : v === 0.5 ? 1.146 : 0);
        return [
          cx + r * Math.cos(a),
          cy + 0.097 * radius + r * Math.sin(a),
          cz + radius * (v === 0 ? -0.457 : 0.261 + 0.043 * v),
        ];
      },
      (_, v) => (v === 0.5 ? 1.397 : 1.135),
      1,
      1,
      false,
      (u, v) => {
        const r = v === 1 ? 0 : 0.5;
        return [0.5 + r * Math.cos(Math.PI * 2 * u), 0.5 + r * Math.sin(Math.PI * 2 * u)];
      },
      true,
    );
    if (i === n - 1) continue;
    const drip = x + spacing * 0.5;
    b.sheet(
      4,
      1,
      material,
      (u, v) => {
        const tip = 1 - Math.abs(2 * u - 1);
        const [px, y, z] = location(drip + (u - 0.5) * spacing * 0.68, front * 0.667);
        return [
          px,
          y + radius * (0.147 - v * (0.491 + 1.057 * tip)),
          z + radius * (0.36 * tip + 0.169 * v),
        ];
      },
      (_u, v) => 1.262 - 0.366 * v,
      1,
      1,
      true,
      (u, v) => [i + u, v],
    );
  }
}

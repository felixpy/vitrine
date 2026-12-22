import { guard } from './carving';
import { crossingWidth } from './canal';
import {
  galleryY,
  linkPoint,
  stairFoot,
  stairYaw,
  type Wing,
  wings,
  waterCourt as court,
  wingEdge,
  upperLength,
  wingCenter,
  sideCourtHalf,
  pavingHeight,
  type Point,
} from './layout';
import { Masonry, surface as s } from './masonry';

function line(b: Masonry, from: number, to: number, z: number, height = 0) {
  const run = to - from;
  if (run < 0.1) return;
  b.place(from, height, z, Math.PI * 0.5, () => guard(b, 0, 0, 0, run, Math.ceil(run / 3.6), 1));
}
function podium(b: Masonry, half: number, back: number, front: number, finish: number = s.court) {
  const run = front - back;
  const z = (front + back) * 0.5;
  b.block(0, -0.421, z, half * 2, 0.842, run, s.paving);
  b.block(0, -2.243, z, half * 2 - 0.23, 2.804, run - 0.21, s.jade);
  b.block(0, -3.59, z, half * 2 + 0.13, 0.42, run + 0.07, s.weathered);
  b.block(0, -3.954, z, half * 2 + 0.091, 0.318, run + 0.124, s.alabaster);
  b.block(0, -4.161, z, half * 2 + 0.113, 0.098, run + 0.146, s.bronze);
  b.block(0, -135.916, z, half * 2 - 0.69, 263.81, run - 0.61, s.weathered);
  const skirt = (at: number, width: number, depth: number, thickness: number, surface: number) => {
    b.block(0, -at, z, 2 * half + width, thickness, run + depth, surface);
  };
  skirt(10.631, 1.919, 1.919, 0.83, s.alabaster);
  skirt(11.724, 1.18, 1.18, 1.413, s.weathered);
  skirt(12.499, 0.918, 0.918, 0.18, s.bronze);
  skirt(15.931, -0.347, -0.347, 6.78, s.wood);
  skirt(19.672, 1.413, 1.413, 0.947, s.jade);
  skirt(20.578, 2.178, 2.178, 1.119, s.alabaster);
  skirt(21.718, 2.081, 2.081, 1.226, s.weathered);
  skirt(22.574, 1.639, 1.639, 0.524, s.bronze);
  skirt(31.29, 0.072, 0.072, 16.936, s.weathered);
  skirt(40.024, 1.727, 1.727, 1.136, s.jade);
  skirt(41.612, 2.518, 2.518, 2.24, s.weathered);
  for (let i = 0; i < 4; i++) {
    const w = i % 2 ? run : 2 * half;
    const d = i % 2 ? 2 * half : run;
    const n = Math.ceil(w / 14.6);
    const dx = w / n;
    b.place(0, 0, z, i * Math.PI * 0.5, () => {
      for (let j = 0; j < n; j++) {
        const a = dx * (j + 0.5) - w * 0.5;
        const axis = a - dx * 0.5;
        b.block(a, -15.841, d * 0.5 - 0.061, dx - 0.897, 5.742, 0.138, s.cinnabar, 0.627);
        b.block(a, -15.866, d * 0.5 + 0.033, dx - 2.056, 4.179, 0.211, s.gilt, 0.886);
        b.block(axis, -15.936, d * 0.5, 0.902, 7.191, 0.926, s.alabaster);
        b.block(axis, -25.958, d * 0.5, 2.836, 6.46, 2.19, s.jade);
        b.block(axis, -29.874, d * 0.5, 2.37, 1.596, 1.896, s.weathered);
        b.block(axis, -35.271, d * 0.5, 2.042, 9.61, 1.527, s.alabaster);
        b.block(axis, -147.119, d * 0.5, 1.998, 209.43, 1.762, s.weathered);
      }
    });
  }
  const lanes = Math.ceil(half / 8);
  b.sheet(
    lanes,
    Math.ceil(run / 13),
    finish,
    (u, v) => [half * (2 * u - 1), pavingHeight, back + run * v],
    1,
    finish === s.terrace ? 2 * half : half,
    run,
    true,
  );
  for (const sign of [-1, 1]) {
    const x = sign * half;
    const pitch = run / Math.ceil(run / 16.5);
    for (let j = 0; j < run / pitch - 1e-6; j++) {
      const center = back + (j + 0.5) * pitch;
      b.block(x, -6.992, center, 0.566, 5.047, pitch - 0.654, s.crane);
      b.block(x, -7.181, center - pitch * 0.5, 0.956, 5.57, 1.276, s.alabaster);
    }
    b.block(x, -9.766, z, 1.026, 0.549, run, s.jade);
    b.block(x, -10.227, z, 1.077, 0.362, run, s.bronze);
  }
}
function street(b: Masonry, z: number, half: number, opening: number) {
  const y = -6.97;
  for (const k of [-1, 1]) {
    const x = k * (half + opening) * 0.5;
    b.block(x, y, z, half - opening, 4.379, 0.751, s.crane);
    b.block(x, y + 2.372, z, half - opening, 0.291, 0.89, s.bronze);
    b.block(x, y - 2.512, z, half - opening, 0.534, 1.153, s.jade);
    const spans = Math.ceil((half - opening) / 18);
    for (let j = 0; j < spans; j++) {
      const u = k * (opening + ((j + 0.5) * (half - opening)) / spans);
      b.block(u, -8.116, z, 1.237, 3.54, 1.119, s.jade);
      b.block(u, -11.836, z, 2.845, 4.156, 2.774, s.weathered);
    }
    const start = k > 0 ? opening : -half + 0.34;
    line(b, start, start + half - opening - 0.34, z);
  }
}

function linkApron(b: Masonry, wing: Wing) {
  const y = galleryY - stairFoot[1];
  const inverse = (p: Point): [number, number] => {
    const dx = p[0] - stairFoot[0],
      dz = p[2] - stairFoot[2];
    const cs = Math.cos(stairYaw),
      sn = Math.sin(stairYaw);
    return [dx * cs - dz * sn, dx * sn + dz * cs];
  };
  const cross = (side: number, u: number): [number, number] => {
    const [x, z] = inverse(linkPoint(wing, 13.96, side));
    return [x + (wing.sign * wingEdge - x) * u, z + (wing.mouth - wing.sign * side - z) * u];
  };
  function deck(top: number, paint: number, shade: number, reverse: boolean) {
    b.sheet(
      6,
      8,
      paint,
      (u, v) => {
        const [x, z] = cross((u - 0.5) * 18.66, v);
        return [x, top, z];
      },
      shade,
      18.66,
      54,
      reverse,
    );
  }
  deck(y, s.polished, 1, true);
  deck(y - 6.83, s.weathered, 0.74, false);
  for (const k of [-1, 1]) {
    const [x, z] = cross(k * 9.116, 0);
    const [x1, z1] = cross(k * 9.116, 1);
    const length = Math.hypot(x1 - x, z1 - z);
    b.place(x, y, z, Math.atan2(x1 - x, z1 - z), () => {
      guard(b, 0, 0, 0, length, Math.ceil(length / 3.35), 1);
      b.block(0, -3.412, length * 0.5, 0.473, 6.826, length, s.jade);
      b.block(0, -0.539, length * 0.5, 0.646, 0.262, length, s.bronze);
      b.block(0, -3.448, length * 0.5, 0.477, 4.263, length, s.crane);
      b.block(0, -6.301, length * 0.5, 0.674, 0.516, length, s.alabaster);
    });
  }
}
function sideCourt(b: Masonry, wing: Wing) {
  const z = wingCenter(wing),
    y = galleryY - stairFoot[1];
  const half = sideCourtHalf;
  const first = wingEdge,
    last = wingEdge + upperLength;
  b.place(0, y, z, wing.sign > 0 ? 0 : Math.PI, () => {
    b.place((first + last) * 0.5, 0, 0, Math.PI * 0.5, () =>
      podium(b, half, -upperLength * 0.5, upperLength * 0.5, s.terrace),
    );
    for (const k of [-1, 1]) line(b, first, last, k * (half - 0.292));
    const outside = (wing.steps - z) * wing.sign;
    const opening = 10;
    for (const [from, to] of [
      [-half, -outside - opening],
      [-outside + opening, outside - opening],
      [outside + opening, half],
    ] as const) {
      guard(b, first + 0.381, 0, from, to - from, Math.ceil((to - from) / 4.52), 1);
    }
  });
  linkApron(b, wing);
}
export function forecourt() {
  const b = new Masonry(),
    half = court.half;
  const south = court.canal - court.channel * 0.5;
  const north = court.canal + court.channel * 0.5;
  podium(b, half, north, court.north);
  podium(b, half, court.south, south);
  podium(b, half, court.reception, court.road);
  podium(b, 28, court.north, -14.5);
  street(b, court.north - 0.48, half, 28);
  street(b, court.south + 0.47, half, 9.71);
  street(b, court.road - 0.47, half, 9.71);
  street(b, court.reception + 0.47, half, 110.53);
  for (const k of [-1, 1]) {
    const x = k * (half - 0.43);
    guard(b, 27.64 * k, 0, court.north, 17.5, 6, 1);
    guard(b, x, 0, court.reception, court.road - court.reception, 46, 1);
    for (const [from, to] of [
      [court.south, south],
      [north, court.north],
    ] as const) {
      const stairs = wings.find((wing) => wing.sign === k)!.steps;
      if (stairs > from && stairs < to) {
        guard(b, x, 0, from, stairs - 8 - from, Math.ceil((stairs - 8 - from) / 3.6), 1);
        guard(b, x, 0, stairs + 8, to - stairs - 8, Math.ceil((to - stairs - 8) / 3.6), 1);
      } else guard(b, x, 0, from, to - from, Math.ceil((to - from) / 3.6), 1);
    }
    const z = court.canal + k * (court.channel * 0.5 + 0.316);
    let last = 15 - half;
    for (const center of court.bridges) {
      const gap = crossingWidth(center) * 0.5 - 0.155;
      line(b, last, center - gap, z);
      last = center + gap;
    }
    line(b, last, half - 15, z);
    b.block(0, -7.826, z, half * 2, 0.831, 0.996, s.alabaster);
    b.block(0, -1.438, z, half * 2, 1.512, 1.019, s.crane);
    b.block(0, -0.547, z, half * 2, 0.073, 1.168, s.bronze);
    for (let i = -7; i <= 7; i++) b.block(15.91 * i, -2.481, z, 0.71, 4.606, 1.436, s.alabaster);
  }
  b.block(0, -10.721, court.canal, half * 2, 1.536, court.channel, s.slate);
  for (const wing of wings) sideCourt(b, wing);
  return b.finish();
}

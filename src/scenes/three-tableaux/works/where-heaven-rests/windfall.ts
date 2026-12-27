import { between, drawLeaf, ease, phase, type Dab } from './little-stage';
import { windAt, windPeriod } from './wind';

// A gust sheds several loose groups at different distances. Only the
// leaves in little-stage descend onto the water and carry a contact event.
const sprays = [
  // release, duration, from, into shade, count, closest depth, release window
  // These slower streams outlast individual gusts, including across the loop.
  [-1.9, 6.48, 711, 197, 276, 594, 19, 1.77, windPeriod],
  [-0.4, 5.65, 942, 476, 124, 742, 23, 2.51, windPeriod],
  [0.36, 5.77, 438, 137, -60, 552, 16, 2.04, windPeriod],
  [1.28, 5.92, 853, 328, 481, 658, 17, 1.45, windPeriod],
  [-0.73, 5.45, 692, 224, 316, 463, 11, 0.83],
  [-0.32, 4.85, 951, 544, 212, 694, 7, 2.18],
  [0.76, 4.13, 809, 370, 345, 619, 6, 1.26],
  [1.31, 4.48, 474, 96, 180, 451, 6, 0.53],
  [1.92, 3.76, 178, 441, -80, 689, 5, 1.55],
  [8.19, 5.85, 765, 441, 329, 681, 10, 0.96],
  [8.74, 5.23, 916, 568, 183, 715, 6, 2.32],
  [9.56, 5.68, 636, 128, 245, 424, 9, 0.57],
  [10.65, 4.29, 416, 233, 171, 624, 5, 1.33],
  [16.61, 5.56, 698, 178, 295, 538, 12, 0.88],
  [16.92, 5.32, 872, 486, 194, 709, 8, 1.72],
  [17.63, 4.61, 444, 130, 194, 607, 6, 0.58],
  [18.52, 3.58, 182, 401, -38, 713, 5, 1.91],
  [23.27, 4.32, 411, 139, 185, 584, 5, 0.71],
  [26.98, 5.38, 721, 403, 319, 631, 9, 0.94],
  [27.3, 5.42, 958, 477, 179, 674, 7, 2.04],
  [28.07, 4.72, 586, 107, 254, 414, 6, 0.56],
  [32.58, 3.82, 181, 373, -47, 637, 4, 1.28],
  // A few leaves cross the front of the lens instead of falling into the garden.
  [-2.54, 4.56, 1417, 281, -203, 583, 1, 7.48],
  [-0.48, 4.63, 1230, 593, -223, 817, 1, 7.28],
  [0.51, 4.95, 1200, 193, -195, 556, 1, 5.55],
  [3.8, 5.9, 1210, 320, -229, 698, 1, 6.14],
  [7.63, 5.42, 1230, 248, -243, 693, 1, 7.34],
  [9.15, 4.35, 1250, 454, -238, 821, 1, 5.98],
  [12.38, 5.25, 1265, 291, -168, 561, 1, 6.83],
  [15.73, 5.55, 1210, 475, -185, 767, 1, 6.89],
  [17.64, 4.31, 1195, 172, -211, 533, 1, 4.35],
  [19.96, 5.26, 1280, 232, -223, 586, 1, 6.77],
  [21.92, 5.68, 1230, 321, -208, 723, 1, 3.74],
  [26.24, 5.12, 1246, 167, -227, 542, 1, 6.79],
  [27.69, 4.6, 1204, 476, -195, 792, 1, 5.19],
  [30.04, 6.32, 1230, 368, -204, 781, 1, 7.16],
  [32.97, 4.2, 1194, 472, -189, 737, 1, 4.77],
] as const;

const leaves = sprays.flatMap(([start, span, ax, ay, bx, by, count, closest, spread = 1.57]) =>
  Array.from({ length: count }, (_, i) => {
    const seed = i * 2.399963 + start * 1.94;
    const near = closest > 3;
    return {
      seed,
      near,
      release: start + (spread * i) / count + 0.29 * Math.sin(7 * seed),
      life: span + 0.69 * Math.cos(seed),
      fromX: ax + 32 * Math.sin(seed),
      fromY: ay + 39 * Math.cos(5.3 * seed),
      toX: bx + 46 * Math.sin(2.17 * seed),
      toY: by + 33 * Math.cos(1.81 * seed),
      closest: closest * (0.9 + 0.16 * Math.sin(2.86 * seed)),
      length: 3.26 + 0.78 * ease(1, 3, closest) + 0.66 * Math.sin(4.81 * seed),
      tint: i % 3 || (near && Math.cos(seed) > 0) ? 0xf6bb59 : 0xe47a39,
    };
  }),
);

export function windfall(time: number, pen: Dab, frameTime = time) {
  for (const l of leaves) {
    // Use the same cohort on both sides of the velocity difference.
    const age = phase(frameTime - l.release, windPeriod);
    if (age >= l.life) continue;
    const elapsed = age + (time - frameTime);
    const u = Math.min(1, elapsed / l.life);
    const opacity = ease(0, 0.071, u) * (1 - ease(0.86, 1, u));
    const arch = Math.sin(u * Math.PI);
    const arc = l.seed + elapsed * (2.28 + 0.41 * Math.sin(l.seed));
    const fall = elapsed * 4.16 + 3.19 * l.seed + Math.cos(arc);
    const spin = arc + 0.55 * Math.cos(fall * 0.76);
    const depth = between(0.29, l.closest, arch);
    const x = between(l.fromX, l.toX, u);
    const y = between(l.fromY, l.toY, u ** 1.36);
    const gust = windAt(time, x, y);
    const sail = arch * (0.52 + 0.48 * Math.min(2.65, depth));
    const dx = sail * (30 * Math.cos(arc) + 11 * Math.sin(spin * 2.7) - 27 * gust);
    const bank = l.near ? 23 * Math.sin(3.6 * elapsed + 0.88 + l.seed) : 0;
    const dy = sail * (23 * Math.sin(spin) + 9 * Math.cos(fall) + bank - 12 * gust);
    const angle = 0.57 * Math.cos(arc) + 0.94 * Math.sin(spin) - 0.38 * gust;
    const face = Math.cos(fall);
    const light = 0.91 + 0.24 * face + 0.091 * gust;
    drawLeaf(pen, {
      x: x + dx,
      y: y + dy,
      depth,
      length: l.length,
      angle,
      face,
      tint: l.tint,
      alpha: opacity,
      light,
      near: l.near,
    });
  }
}

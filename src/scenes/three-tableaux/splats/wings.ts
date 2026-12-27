import type { Dab } from './dabs';
import { wingRadii, type copperWing } from './wing-ink';

const between = (a: number, b: number, u: number) => a + (b - a) * u;
export type WingSide = -1 | 1;

interface WingPose {
  x: number;
  y: number;
  depth: number;
  size: number;
  perched: number;
  pass: number;
  beat: number;
}

export function paintWings(
  t: number,
  f: WingPose,
  yaw: number,
  gliding: number,
  wings: typeof copperWing,
  pen: Dab,
  first?: WingSide,
): WingSide {
  const spread = 0.5 + 0.5 * Math.cos(3.08 * t + 0.43 * Math.sin(3.7 * t));
  const size = f.size;
  const flap = 27.9 * f.beat * t + 0.89 * Math.sin(8.4 * t) + Math.sin(3 * t * f.beat);
  const free = 0.41 + 0.88 * Math.sin(flap) * (1 - 0.91 * gliding) - 0.32 * gliding;
  const angle = between(free, 0.54 + 0.69 * spread, f.perched);
  const roll = between(0.32 * Math.cos(6.15 * t) + 0.19 * Math.sin(2.91 * t), 0.091, f.perched);
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const tilt = between(0.65 + 0.14 * f.pass + 0.079 * Math.sin(2.31 * t), 0.51, f.perched);
  const up = Math.sqrt(1 - tilt * tilt);
  const axis = Math.atan2(tilt * s, c);
  const dark = 0x301a14;
  function daub(
    u: number,
    v: number,
    h: number,
    hue: number,
    width: number,
    height: number,
    value: number,
    rotation = 0,
  ) {
    const x = (c * u - s * v) * size;
    const y = ((s * u + c * v) * tilt - h * up) * size;
    pen(f.x + x, f.y + y, f.depth, hue, width * size, height * size, rotation, 1, value);
  }
  // Composite the wing that turns towards the viewer last. Fore- and
  // hindwing have separate hinges and a little flex at the tips.
  const far = first ?? (c > 0 ? -1 : 1);
  for (const side of [far, -far]) {
    for (let b = 0; b < 2; b++) {
      const radius = wingRadii[b]!;
      const pitch = angle + roll * side + (b === 1 ? 0.064 : -0.15);
      const twist = 0.23 * between(Math.cos(flap), 0.42, f.perched);
      const face = 0.873 - 0.206 * side * Math.sin(pitch) + 0.159 * Math.cos(pitch);
      const inclination = Math.atan2(tilt * c, -s);
      for (const mark of wings[b]!) {
        const r = mark.radius / radius;
        const bend = pitch - twist * r * r;
        const v = mark.radius * side * Math.cos(bend);
        const h = mark.radius * Math.sin(bend) + 0.69 - 0.079 * mark.chord;
        daub(
          mark.chord,
          v,
          h,
          mark.color,
          mark.size * (1.21 + 0.51 * f.perched),
          mark.size * (1 + 0.46 * f.perched),
          face * mark.tone,
          inclination,
        );
      }
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const v = i / 6;
      daub(
        -1.51 - 2.3 * v,
        side * (0.18 + 0.72 * v * v),
        0.72 + 0.46 * v,
        dark,
        0.27,
        0.095,
        0.84,
        axis - side * 0.18,
      );
    }
    for (let j = 0; j < 3; j++) {
      const u = (j - 1) * 0.86;
      daub(u + 0.06, 0.64 * side, 0.17, dark, 0.49, 0.084, 0.87, axis + side * 0.66);
    }
  }
  daub(0.59, 0, 0.49, dark, 1.71, 0.38, 1, axis);
  daub(-0.77, 0, 0.53, 0x48281a, 0.79, 0.57, 1, axis);
  daub(-1.58, 0, 0.61, 0x241810, 0.52, 0.49, 1);
  daub(0.37, 0, 0.85, 0xf4ab46, 1.26, 0.17, 0.92, axis);
  return far;
}

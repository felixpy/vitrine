import type { Dab } from '../../splats/dabs';
import { windAt } from './wind';
import { inverseDistance } from '../../splats/view';

export type Spot = { x: number; y: number };
export type Pigment = { x: number; y: number; color: number };
export type { Dab } from '../../splats/dabs';

export const ease = (a: number, b: number, t: number) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
export const between = (a: number, b: number, u: number) => a + (b - a) * u;

export const phase = (t: number, period: number) => t - Math.floor(t / period) * period;
const hold = (t: number, a: number, b: number, c: number, d: number) =>
  ease(a, b, t) * (1 - ease(c, d, t));

// The gaze follows the departure. Let the empty hand linger before the
// gesture folds back against the heart. No cut or camera cue marks the beat.
export function gesture(time: number) {
  const t = phase(time, 24);
  const reach = hold(t, 1.92, 4.25, 8.58, 11.28);
  const wrist = hold(t, 2.36, 4.47, 8.26, 10.83);
  const glance = hold(t, 0.65, 2.74, 6.58, 9.03);
  const breath = 0.23 * Math.sin(1.42 * time + 0.33 * Math.sin(0.53 * time));
  const watching = hold(t, 6.67, 7.52, 9.62, 11.87);
  const inward = hold(t, 9.87, 12.15, 13.1, 15.91);
  const release = hold(t, 6.58, 7.03, 7.29, 8.72);
  const tilt =
    0.034 + 0.29 * glance - 0.28 * watching + 0.19 * inward + 0.057 * Math.sin(time * 0.61);
  const sway = 1.04 * reach + 0.24 * Math.sin(0.89 * time) + 0.23 * glance - 0.34 * inward;
  const rise = breath - 0.54 * reach + 0.25 * inward;
  const shoulder = { x: 513.13 + sway, y: 906.84 + rise };
  const elbowAngle = 1.61 - 1.14 * reach - 0.049 * release;
  const elbow = {
    x: shoulder.x + 7.24 * Math.cos(elbowAngle),
    y: shoulder.y + 7.24 * Math.sin(elbowAngle),
  };
  const foreAngle =
    -1.28 + 0.83 * wrist + 0.31 * (reach - wrist) - 0.051 * release + 0.025 * Math.sin(time * 1.91);
  const cuff = { x: elbow.x + 6.33 * Math.cos(foreAngle), y: elbow.y + 6.33 * Math.sin(foreAngle) };
  const palmAngle = -1.17 + 0.98 * wrist - 0.17 * release + 0.045 * Math.sin(time * 1.76);
  const finger = { x: cuff.x + 2.94 * Math.cos(palmAngle), y: cuff.y + 2.94 * Math.sin(palmAngle) };
  return { sway, rise, reach, tilt, shoulder, elbow, cuff, finger };
}

function sleeve(a: Spot, b: Spot, upper: boolean, strength: number, pen: Dab) {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const dx = Math.sin(angle),
    dy = -Math.cos(angle);
  for (let k = 0; k <= 11; k++) {
    const u = k / 11;
    const bell = Math.sin(u * Math.PI);
    const x = between(a.x, b.x, u),
      y = between(a.y, b.y, u) + 0.23 * bell;
    const radius = upper
      ? 2.22 - 0.49 * u + 0.21 * bell
      : 1.73 - 0.72 * u + 0.23 * Math.cos(u * 5.91);
    const blend = upper ? 0.31 + 0.69 * ease(0, 0.46, u) : 1;
    const fold = upper
      ? 0.9 + 0.14 * Math.cos(5 * u) + 0.057 * Math.sin(14 * u)
      : 0.94 - 0.12 * Math.cos(11 * u + 0.2) + 0.06 * Math.sin(5 * u);
    const alpha = strength * blend;
    pen(
      x - dx * radius * 0.43,
      y - dy * radius * 0.45,
      0.782,
      0x60251d,
      0.82,
      radius * 0.65,
      angle,
      alpha * 0.92,
      fold,
    );
    pen(
      x + dx * 0.11,
      y + dy * 0.11,
      0.783,
      0x983322,
      0.81,
      radius * 0.62,
      angle,
      alpha * 0.9,
      fold,
    );
  }
  for (let k = 0; k < 6; k++) {
    const u = (k + 0.45) / 6;
    const off = (upper ? 1.53 : 1.08) - 0.49 * u;
    const x = between(a.x, b.x, u) + dx * off;
    const y = between(a.y, b.y, u) + dy * off;
    pen(
      x,
      y,
      0.784,
      k === 3 ? 0xe77a48 : 0xbf4b2e,
      0.81,
      0.39,
      angle + 0.26 * Math.sin(k * 4),
      strength * (upper ? 0.57 : 0.7),
    );
  }
  if (!upper) pen(b.x, b.y, 0.784, 0x823320, 1.31, 0.46, angle - 1.65, strength);
}

function curls(time: number, pose: ReturnType<typeof gesture>, wind: number, pen: Dab) {
  const a = pose.tilt;
  const ox = 512 + pose.sway - 2.14 * Math.cos(a) + 2.36 * Math.sin(a);
  const oy = 904.3 + pose.rise - 2.14 * Math.sin(a) - 2.36 * Math.cos(a);
  for (let k = 0; k < 2; k++) {
    for (let j = 0; j < 14; j++) {
      const u = j / 13;
      const lag = time - u * 0.23;
      const lift = 0.56 * Math.sin(5.8 * lag + k) + 0.27 * Math.sin(8.4 * lag + u * 3);
      const x = ox - (2.8 + 4.9 * wind - 0.63 * k) * u + 0.34 * Math.sin(u * 7) * u;
      const y = oy + (3.39 - wind * 4.48 - 0.96 * k) * u + u * lift + Math.sin(u * 4.96 + k) * 0.48;
      pen(
        x,
        y,
        0.778,
        k ? 0x572113 : 0x301310,
        0.43,
        0.29 - 0.21 * u,
        0.45 - wind * 0.87,
        0.88 - 0.59 * u,
      );
    }
  }
}

// Retain the pigment of the original silhouette as the fabric turns.
export function visitor(time: number, body: readonly Pigment[], pen: Dab) {
  const pose = gesture(time);
  const { sway, rise, reach, tilt, shoulder, elbow, cuff, finger } = pose;
  const flounce = windAt(time - 0.16, 512, 921);
  const back = windAt(time - 0.42, 512, 921);
  for (const { x, y, color } of body) {
    const top = 1 - ease(906, 935, y);
    const head = 1 - ease(902.4, 906, y);
    const neckY = y - 904.3,
      neckX = x - 512;
    const turn = tilt * head;
    const hem = ease(910, 931, y) * (1 - ease(932, 935, y));
    const tail = (1 - ease(503, 518, x)) * hem;
    const lift =
      tail *
      (5.51 * back + 1.1 * Math.sin(0.32 * y + 2.76 * time) + 0.41 * Math.sin(6 * time - x * 0.35));
    const dx =
      top * sway +
      (Math.cos(turn) - 1) * neckX -
      Math.sin(turn) * neckY -
      lift -
      hem * 0.52 * flounce;
    const dy =
      top * rise +
      Math.sin(turn) * neckX +
      (Math.cos(turn) - 1) * neckY -
      lift * 0.29 +
      0.28 * hem * Math.sin(x * 0.43 + time * 2.1);
    const ridge = 1.54 * x - 0.18 * y + 1.2 * Math.sin(0.24 * y - time * 1.7 + flounce);
    const fold =
      1 + hem * (0.078 * Math.sin(ridge) + 0.078 * flounce * Math.sin(0.94 * x - 3.6 * time));
    pen(
      x + dx,
      y + dy,
      0.779,
      color,
      0.56 + 0.036 * head + tail * back * 0.32,
      0.596,
      turn,
      1,
      fold,
    );
    if (hem > 0.04 && color >> 16 > 91) {
      const fiber = Math.sin(x * 37 + y * 9.73);
      pen(
        x + dx + 0.14 * fiber,
        y + dy - 0.21,
        0.78,
        fiber > 0.03 ? 0xed8745 : 0x581612,
        0.72,
        0.152,
        1.55 + tail * back * 0.41,
        0.141 * hem * (0.72 + 0.28 * Math.sin(ridge)),
      );
    }
  }
  curls(time, pose, flounce, pen);
  const strength = ease(0.01, 0.22, reach);
  sleeve(shoulder, elbow, true, strength, pen);
  sleeve(elbow, cuff, false, strength, pen);
  const angle = Math.atan2(finger.y - cuff.y, finger.x - cuff.x);
  for (let k = 0; k < 5; k++) {
    const u = k / 4;
    const x = between(cuff.x, finger.x, u);
    const y = between(cuff.y, finger.y, u);
    pen(x, y + 0.28, 0.784, 0x652d1c, 0.53, 0.43 - 0.082 * u, angle, strength);
    pen(x, y - 0.22, 0.785, 0xe3a367, 0.51, 0.38 - 0.15 * u, angle, strength);
  }
  pen(cuff.x + 0.86, cuff.y - 0.68, 0.785, 0xc77f50, 0.68, 0.23, -0.89, strength);
  return pose;
}

export interface Landing {
  x: number;
  y: number;
  at: number;
  strength: number;
}
export const shed = [
  { x: 749, y: 482, intoX: 636, intoY: 808, at: 3.28, life: 4.69, size: 1.03, color: 0xc48d35 },
  { x: 148, y: 432, intoX: 246, intoY: 843, at: 11.6, life: 5.56, size: 0.94, color: 0xcd6030 },
  { x: 639, y: 362, intoX: 482, intoY: 784, at: 18.34, life: 7.1, size: 0.66, color: 0xe4b654 },
  { x: 791, y: 562, intoX: 712, intoY: 856, at: 27.84, life: 4.74, size: 1.1, color: 0xc18431 },
  { x: 357, y: 546, intoX: 301, intoY: 800, at: 34.47, life: 4.23, size: 0.73, color: 0xb07d38 },
] as const;

export function nearestLeaf(t: number): Landing | undefined {
  for (const l of shed) {
    const age = phase(t - l.at, 39);
    if (age < 4.7) return { x: l.intoX, y: l.intoY, at: t - age, strength: 1.82 * l.size };
  }
}

// Depth controls the projected length. Detail stays fixed across a flight
// so the same mark can be tracked in the velocity pass even as the leaf turns.
interface Leaf extends Spot {
  depth: number;
  length: number;
  angle: number;
  face: number;
  tint: number;
  alpha: number;
  light: number;
  settled?: number;
  near?: boolean;
}

export function drawLeaf(pen: Dab, leaf: Leaf) {
  const { x, y, depth, length, angle, face, tint, alpha, light, settled = 0, near = false } = leaf;
  const scale = (length * inverseDistance(depth)) / 6;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const tilt = 1 - 0.65 * settled;
  const side = 0.23 + 0.77 * Math.abs(face);
  const spine = (u: number) => face * (0.049 * u * u + 0.117 * u + 0.049 * Math.sin(1.71 * u));
  const halfWidth = (u: number) => side * (1 - 0.105 * u * u) * (0.85 - 0.076 * u);
  const stroke = (
    u: number,
    v: number,
    color: number,
    w: number,
    h: number,
    opacity: number,
    value: number,
    slant = 0,
  ) => {
    pen(
      x + (c * u - s * v) * scale,
      y + (s * u + c * v) * scale * tilt,
      depth,
      color,
      w * scale,
      h * scale,
      angle + slant,
      alpha * opacity,
      light * value,
    );
  };

  if (!near) {
    for (let i = -3; i <= 3; i++) {
      const curl = i * i * 0.054 * face;
      const v = (1 - 0.087 * i * i) * side;
      const sy = 0.63 * v + 0.18;
      stroke(i, curl + v, 0xa45123, 0.69, sy, 1, 1);
      stroke(i, curl - v, tint, 0.69, sy, 1, 1.18);
      stroke(i, curl, 0x8a421a, 0.69, 0.19, i ? 0.68 : 1, 1);
    }
    stroke(-3.7, 0.55 * face, 0x68391d, 0.76, 0.24, 1, 1);
    return;
  }

  for (let i = 0; i < 5; i++) {
    const u = -3.9 + i * 0.26;
    stroke(u, spine(u), 0x743a1d, 0.24, 0.072 + 0.01 * i, 0.92, 1, -0.22 * face);
  }
  for (let i = -9; i <= 9; i++) {
    const u = i / 3,
      mid = spine(u);
    const v = halfWidth(u) * (0.96 + 0.054 * Math.cos(i * 8.73));
    const grain = 1 + 0.076 * Math.sin(i * 8.62) - 0.044 * u;
    const slope = (0.11 + 0.098 * u) * face;
    stroke(u, mid, 0xca7331, 0.31, 0.68 * v + 0.085, 1, grain, slope);
    stroke(
      u,
      mid + v * 0.79,
      0xb26028,
      0.266,
      0.48 * v + 0.078,
      1,
      grain * (0.98 - 0.14 * face),
      slope,
    );
    stroke(u, mid - v * 0.83, tint, 0.28, 0.46 * v + 0.069, 1, grain * (0.92 + 0.14 * face), slope);
    stroke(u, mid - v * 1.46, 0xffdb86, 0.23, 0.071, 0.61 * side, grain, slope);
  }
  // The veins twist and narrow with the blade, including the grazing highlight.
  for (const flank of [-1, 1]) {
    for (let rib = 0; rib < 6; rib++) {
      const variation = Math.sin(2.52 * rib + flank * 1.3);
      const root = -2.36 + rib * 0.772 + flank * 0.121 + 0.108 * variation;
      for (let j = 1; j <= 4; j++) {
        const f = j / 4;
        const u = root + f * (0.63 + 0.19 * f - 0.12 * variation);
        const v = spine(u) + flank * halfWidth(u) * f * 1.23;
        const slant = Math.atan2(flank * halfWidth(u), 0.87);
        stroke(
          u,
          v,
          flank === 1 ? 0xffca6a : 0x8c431c,
          0.218,
          0.056,
          (0.32 - 0.14 * f + 0.063 * variation) * side,
          1,
          slant,
        );
      }
    }
  }
  for (let i = -9; i <= 9; i++) {
    const u = i / 3;
    stroke(u, spine(u), 0x793416, 0.26, 0.088 - 0.012 * u, 0.74, 0.98, (0.11 + 0.098 * u) * face);
    stroke(
      u,
      spine(u) - 0.124 * side,
      0xffde8e,
      0.254,
      0.06,
      0.65 * side,
      1,
      (0.11 + 0.098 * u) * face,
    );
  }
}

export function fallingLeaves(t: number, pen: Dab) {
  for (const l of shed) {
    const age = phase(t - l.at + l.life, 39) - l.life;
    // Keep the slot order fixed for the forward velocity sample.
    const life = Math.min(age, 7);
    const u = ease(-l.life, -l.life + 0.27, life) * (1 - ease(4.3, 7, life));
    const q = 1 + Math.min(0, age) / l.life;
    const k = l.x * 0.26;
    const flight = Math.sin(q * Math.PI);
    const drift = Math.max(0, life);
    const flick = 4.6 * age + k + Math.cos(2.36 * age);
    const yaw = 0.42 + 1.8 * Math.sin(flick * 0.68) * flight - 0.17 * drift;
    const x =
      between(l.x, l.intoX, q) +
      flight * (31 * Math.sin(2.67 * age + k) + 15 * Math.sin(5.2 * age)) -
      6 * drift;
    const y =
      between(l.y, l.intoY, q ** 1.14) +
      flight * (9 * Math.sin(flick + 0.42) + 3 * Math.sin(8.1 * age)) +
      Math.sin(drift * 1.83) * drift * 0.19 +
      1.26 * drift;
    const depth = between(0.31, 0.3 + (y - 731) * 0.00228, q) + 0.4 * flight;
    const settled = ease(-0.12, 0.32, age);
    const roll = between(Math.sin(flick), 0.35, settled);
    const light = (1 - 0.43 * settled) * (0.94 + 0.2 * roll);
    drawLeaf(pen, {
      x,
      y,
      depth,
      length: 3.65 * l.size,
      angle: yaw,
      face: roll,
      tint: l.color,
      alpha: u,
      light,
      settled,
    });
  }
}

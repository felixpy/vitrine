import type { Dab } from '../../splats/dabs';
import { motionStep, pressure } from './wind';

export const petal = { x: 295, y: 449, at: 3.46, period: 13.2 };
const clamp = (x: number) => Math.max(0, Math.min(1, x));

// A fleck of gold follows the air until contact and the stream thereafter.
// Keep the same launch for both motion samples, even at a cycle boundary.
export function drift(time: number, row: 0 | 1, gusts: ArrayLike<number>, stamp: Dab) {
  const dt = row * motionStep;
  const t = time + dt;
  const age = (time % petal.period) + dt - petal.at;
  const flight = clamp(1 + age / 3.12);
  const afloat = Math.max(0, age);
  const loose = 1 - flight;
  const x = petal.x - loose * (148 - 14 * Math.sin(10 * flight)) + afloat * (0.7 + 2.61 * afloat);
  const y =
    petal.y -
    93 * (1 - flight * flight) -
    46 * Math.sin(Math.PI * flight) +
    loose * 13 * Math.sin(15 * flight) +
    afloat * 26;
  const height = loose * (11 + 47 * Math.sin(Math.PI * flight));
  const z = (19 + 0.196 * y + height) / 255;
  const a = -0.23 + loose * (9 + 2 * Math.cos(10 * flight)) + 0.32 * Math.sin(3 * afloat);
  const alpha = clamp(8 * flight) * clamp((7.5 - age) / 1.63);
  const face = 0.37 + 0.4 * Math.abs(Math.cos(10 * flight));
  stamp(
    x + 1,
    y + height * 1.3 + 2,
    z,
    0x354822,
    2,
    0.58,
    0,
    0.58 * alpha * clamp(1 - height / 22),
  );
  stamp(x, y, z, 0xd99114, 1.85, face, a, alpha);
  stamp(
    x + 0.87 * Math.cos(a),
    y + 0.87 * Math.sin(a) - 0.54,
    z,
    0xffdf52,
    1.33,
    0.49,
    a - 0.31,
    alpha,
  );
  stamp(
    x + 1.93 * Math.cos(a),
    y + 1.93 * Math.sin(a) - 0.83,
    z,
    0xfff3ad,
    0.58,
    0.38,
    a,
    0.94 * alpha,
  );

  for (let i = 0; i < 10; i++) {
    const period = 5.2 + ((i * 1.69) % 3.9);
    const u = (((time + 17.37 * i) % period) + dt) / period;
    const py = 184 + ((i * 233) % 678);
    const px = ((i * 379) % 934) - 131 + u * (208 + py * 0.11);
    const wind = pressure(px, py, t, gusts);
    const h = py + 27 * Math.sin(5 * u + i * 3.7) - 13 * wind;
    const w = px + 13 * wind + 7 * Math.cos(2.1 * t + 0.03 * py);
    const depth = 0.26 + py * 0.00085 + 0.21 * Math.sin(i * 2.53);
    const flutter = Math.sin(t * 3.57 + i * 0.79);
    const opacity = clamp(6 * u) * clamp(6 - 6 * u) * (0.71 + 0.2 * flutter);
    const size = (0.48 + 0.62 * depth) * (0.88 + 0.23 * Math.cos(4.76 * i));
    stamp(w, h, depth, 0xfff7d7, size, size * (0.57 + 0.22 * flutter), -1 + flutter, opacity);
  }
  for (const [i, route] of strands.entries()) {
    const [duration, offset, y0, rise, depth] = route;
    const u = (((time + offset) % duration) + dt) / duration;
    const px = -60 + 1154 * u + 19 * Math.sin(u * 15 + i);
    const py = y0 - rise * u + 35 * Math.sin(9 * u + i * 5.3);
    const wind = pressure(px, py, t, gusts);
    const sway = Math.sin(2.64 * t + i * 7.13);
    const tilt = 0.23 + 0.22 * wind + 0.35 * sway;
    const radius = depth * (2.3 + 0.26 * Math.cos(t + i));
    const bright = clamp(11 * u) * clamp(11 * (1 - u)) * (0.86 + 0.1 * Math.cos(t * 2.78 + i));
    pappus(stamp, px + 12 * wind, py - 16 * wind + 5 * sway, depth, radius, tilt, bright, t + i);
  }
}

// Flight duration, phase, crossing height, lift and inverse depth.
const strands = [
  [17.3, 2.5, 337, 166, 1.44],
  [13.9, 8.9, 510, 117, 1.86],
  [16.4, 6.7, 634, 106, 1.29],
  [21.7, 12.1, 261, -9, 1.07],
  [14.8, 13.1, 682, 66, 1.74],
  [18.4, 10.3, 916, 38, 1.31],
  [12.9, 2.1, 523, 229, 3.46],
  [10.8, 6.9, 978, 58, 3.95],
] as const;

function pappus(
  stamp: Dab,
  x: number,
  y: number,
  z: number,
  r: number,
  tilt: number,
  alpha: number,
  t: number,
) {
  const c = Math.cos(tilt),
    s = Math.sin(tilt);
  const filament = (
    u: number,
    v: number,
    w: number,
    h: number,
    angle: number,
    color: number,
    opacity: number,
  ) => {
    stamp(
      x + r * (c * u - s * v),
      y + r * (s * u + c * v),
      z,
      color,
      r * w,
      r * h,
      angle + tilt,
      alpha * opacity,
    );
  };
  // The seed hangs below its crown on a nearly weightless beak.
  const lean = 0.085 * Math.sin(t * 1.6 + z * 5);
  filament(lean * 0.48, 0.43, 0.35, 0.017, Math.PI / 2 - lean, 0xffedc5, 0.72);
  filament(lean, 1.04, 0.17, 0.047, Math.PI / 2 - lean, 0x73461d, 0.9);
  filament(lean - 0.03, 0.98, 0.11, 0.031, Math.PI / 2 - lean, 0xeab466, 0.76);
  filament(0, 0, 0.103, 0.068, -0.15, 0xfffee1, 0.95);
  const count = z > 2 ? 31 : 12;
  for (let i = 0; i < count; i++) {
    const theta = i * 2.39996 + t * 0.38 + 0.16 * Math.sin(i * 11.72 + z);
    const span = 0.85 + 0.15 * Math.cos(3.48 * i) + 0.094 * Math.sin(i * 17.3);
    const u = span * Math.cos(theta);
    const v =
      -0.57 +
      (0.32 + 0.18 * Math.sin(t * 1.67)) * Math.sin(theta) +
      0.094 * Math.sin(i * 6.93 + 2 * z) -
      0.13 * (1 - Math.abs(u));
    const angle = Math.atan2(v, u);
    const shine = 0.66 + 0.29 * Math.cos(i * 6.73 + t);
    filament(u * 0.48, v * 0.48, 0.346 * Math.hypot(u, v), 0.016, angle, 0xfff6d9, 0.52 * shine);
    filament(u * 0.94, v * 0.94, 0.148, 0.031, angle - 0.26 * u, 0xfffee9, 0.81 * shine);
    filament(u * 1.03, v * 1.03, 0.096, 0.082, angle + 0.45, 0xfffefa, 0.38 * shine);
  }
}

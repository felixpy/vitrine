import * as THREE from 'three/webgpu';
import { filament } from './sculpt';
import { cloth, type Textile } from './textile';

const { abs, cos, exp, max, min, sin } = Math;
const { smoothstep, lerp } = THREE.MathUtils;
const bell = (d: number) => exp(-d * d);
const ellipse = (x: number, y: number) => exp(-x * x - y * y);

// Each pinched fold gets a narrow valley and a softer roll on its loaded side.
function pleat(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  depth: number,
  bow: number,
) {
  const dx = x1 - x0,
    dy = y1 - y0;
  const scale = Math.hypot(dx, dy);
  return (x: number, y: number) => {
    const qx = x - x0,
      qy = y - y0;
    const t = (dx * qx + dy * qy) / (scale * scale);
    if (t < 0 || t > 1) return 0;
    const w = t * (1 - t) * 4;
    const v = ((dy * qx - dx * qy) / scale - w * bow) / (width * (0.5 + w * 0.5));
    if (v > 5 || v < -4) return 0;
    return w * w * depth * (0.44 * bell((v - 1.62) * 0.64) - bell(v));
  };
}

const tucks = [
  pleat(0.54, 0.69, 0.25, 0.43, 0.018, 0.043, -0.012),
  pleat(0.46, 0.8, 0.28, 0.51, 0.012, 0.026, 0.014),
  pleat(0.26, 0.85, 0.17, 0.49, 0.019, 0.031, -0.015),
  pleat(0.11, 0.87, 0.09, 0.62, 0.01, 0.014, 0.015),
  pleat(-0.08, 0.89, 0.03, 0.39, 0.028, 0.021, -0.019),
  pleat(-0.38, 0.83, -0.18, 0.5, 0.011, 0.019, 0.018),
  pleat(-0.6, 0.65, -0.28, 0.38, 0.024, 0.021, 0.037),
  pleat(-0.53, -0.04, -0.13, 0.23, 0.021, 0.037, -0.019),
  pleat(-0.42, -0.09, -0.21, 0.28, 0.012, 0.025, -0.017),
  pleat(-0.54, 0.27, -0.25, 0.37, 0.015, 0.025, 0.019),
  pleat(0.48, -0.05, 0.11, 0.32, 0.027, 0.037, 0.028),
  pleat(0.5, 0.07, 0.12, 0.31, 0.017, 0.039, -0.009),
  pleat(0.55, 0.24, 0.18, 0.34, 0.013, 0.034, -0.007),
  pleat(0.48, 0.3, 0.24, 0.37, 0.013, 0.025, 0.013),
  pleat(0.49, 0.49, 0.28, 0.42, 0.01, 0.024, -0.009),
  pleat(0.6, 0.54, 0.19, 0.41, 0.023, 0.031, 0.032),
];

function bolster(u: number, v: number, back = false) {
  const a = 2 * u - 1,
    b = 2 * v - 1;
  const x = -0.189 + 0.68 * a + 0.032 * b + a * (0.044 * b * b + 0.005 * sin(14 * b));
  const y =
    0.413 + 0.428 * b - 0.047 * a + b * (0.048 * a * a + 0.012 * sin(6 * a) + 0.006 * cos(13 * a));
  const seam =
    -0.297 - 0.122 * b - 0.034 * a + 0.012 * cos(7 * a + 2 * b) + 0.013 * sin(8 * b + 2 * a);
  const edge = max(0, (1 - a * a) * (1 - b * b));
  const bulk = edge ** 0.46;
  if (back) {
    return { x, y, z: lerp(seam, -0.501, edge ** 0.31), ao: 0.74, dent: 0, rise: 0 };
  }
  let crease = 0;
  for (const tuck of tucks) crease += tuck(x * (x > 0 ? 0.93 : 0.592), y * 0.955);
  const seat = ellipse(x / 0.255, (y - 0.27) / 0.22);
  const rim = 1 - smoothstep(edge, 0, 0.22);
  const wrinkles =
    0.0034 * sin(39 * a + 9 * b) * sin(32 * b - 2 * a) + 0.0025 * cos(55 * a + 13 * b);
  const z =
    seam +
    bulk * (0.217 + crease * 1.47 + wrinkles * (0.43 + rim) - 0.055 * seat) -
    0.014 * bell((edge - 0.048) / 0.036) +
    0.055 * ellipse(x / 0.281, (y - 0.426) / 0.354);
  // The back of the head rolls up the cushion, leaving an asymmetric impression around the crown.
  const pressure = (backZ: number) =>
    0.5 * (z - backZ + Math.hypot(z - backZ, 0.096)) * smoothstep(edge, 0, 0.27);
  const upright =
    -0.271 +
    0.063 * smoothstep(y, 0.16, 0.61) +
    3.1 * max(y - 0.565, 0) ** 2 +
    1.92 * (x - 0.032 * y) ** 2;
  const reclined =
    -0.452 +
    0.118 * smoothstep(y, 0.466, 0.819) +
    0.153 * smoothstep(0.455 - y, 0.024, 0.341) +
    1.92 * (x - min(0.089, y * 0.244 - 0.016)) ** 2;
  const resting = z - pressure(upright);
  const dent = z - pressure(reclined) - resting;
  const ao =
    (1.09 - 0.18 * rim - 0.33 * seat + 8 * min(0, crease)) *
    (0.53 + 0.47 * smoothstep(y, 0.003, 0.32));
  return { x, y, z: resting, ao, dent, rise: 0.0022 * seat };
}

const gathers = [
  pleat(0.4, 0.2, -0.36, 0.48, 0.024, 0.031, -0.034),
  pleat(0.06, 0.23, -0.57, 0.39, 0.015, 0.037, 0.016),
  pleat(0.13, 0.32, -0.46, 0.52, 0.012, 0.017, 0.022),
  pleat(-0.03, 0.27, -0.42, 0.55, 0.018, 0.028, 0.022),
  pleat(-0.3, 0.12, -0.78, 0.61, 0.019, 0.036, -0.035),
  pleat(-0.61, 0.11, -0.88, 0.57, 0.022, 0.026, -0.028),
  pleat(-0.48, 0.44, -0.91, 0.71, 0.024, 0.039, -0.027),
  pleat(-0.29, 0.41, 0.07, 0.66, 0.028, 0.038, 0.015),
  pleat(-0.28, 0.48, -0.06, 0.85, 0.015, 0.016, -0.014),
  pleat(-0.1, 0.59, 0.37, 0.81, 0.024, 0.024, 0.032),
  pleat(0.29, 0.35, 0.71, 0.63, 0.025, 0.046, -0.039),
  pleat(0.24, 0.4, 0.63, 0.75, 0.017, 0.03, -0.016),
  pleat(0.01, 0.72, 0.54, 1.02, 0.025, 0.042, 0.04),
  pleat(-0.25, 0.66, 0.48, 1.12, 0.033, 0.037, -0.061),
  pleat(-0.68, 0.66, -0.19, 1.18, 0.028, 0.025, 0.018),
  pleat(-1.04, 1.43, -0.25, 0.74, 0.034, 0.045, -0.075),
  pleat(-0.81, 1.58, -0.22, 1.18, 0.036, 0.04, -0.036),
  pleat(-0.75, 1.38, 0.14, 1.65, 0.031, 0.038, 0.025),
  pleat(0.02, 1.19, 0.48, 1.53, 0.026, 0.032, -0.039),
  pleat(0.23, 0.97, 0.73, 1.38, 0.018, 0.023, -0.028),
  pleat(0.59, 1.58, -0.19, 1.01, 0.024, 0.031, 0.027),
];

export const pullDistance = 0.214;

function duvet(u: number, v: number) {
  const s = u * 1.86 - 1.13;
  const t = 1.5 * (1 - v);
  const roll =
    0.037 +
    0.217 * bell(s / 0.276) +
    0.201 * smoothstep(abs(s), 0.339, 0.61) +
    0.009 * sin(11 * s) +
    0.009 * cos(21 * s) +
    0.005 * cos(44 * s);
  const w = t - 0.1;
  const edge = smoothstep(t, 0, 0.098);
  const depth =
    roll + (w < 0 ? 0.039 * (1 - edge) + 0.014 * sin(33 * w) : (w * (1.608 - roll)) / 1.4);
  const dx = max(0, abs(s + 0.205) - 0.646);
  const dz = max(0, depth - 1.41);
  const corner = Math.hypot(dx, dz);
  const ripple = 0.011 * sin(38 * depth + 4 * s) + 0.005 * sin(75 * depth + 10 * s);
  const fall = (d: number) => (0.092 + ripple) * (1 - exp(-d / 0.065));
  const x = s - Math.sign(s + 0.205) * (dx - fall(dx));
  const z = depth - dz + fall(dz);
  const phone = 1 - smoothstep(Math.hypot((s - 0.226) * 0.9, z - 0.781), 0.148, 0.227);
  const contact = ellipse((s + 0.03) / 0.33, (z - 0.44) / 0.15);
  let crease = 0;
  for (const gather of gathers) crease += gather(s, depth);
  const legs = max(
    ellipse((s + 0.187) / 0.166, (z - 0.532) / 0.224),
    ellipse((s - 0.187) / 0.166, (z - 0.532) / 0.224),
  );
  const billow =
    0.019 * cos(13 * s + 4 * depth + sin(19 * depth)) +
    0.009 * sin(21 * depth - 5 * s) +
    0.018 * ellipse((s + 0.14) / 0.38, (z - 1.17) / 0.23);
  const piping = 0.0055 * bell((w - 0.069) / 0.008) - 0.006 * bell((w - 0.085) / 0.01);
  const turn = 0.029 * bell((w - 0.034) / 0.044) + piping;
  const drape = 0.061 + 0.094 * legs + billow + crease + turn;
  const feet = 0.128 * legs + 0.062 * bell((z - 0.532) / 0.23) * bell(s / 0.39) + 0.019 * turn;
  const lift =
    0.5 * (drape + feet + Math.hypot(drape - feet, 0.029)) +
    0.55 * turn +
    0.39 * billow +
    0.5 * crease;
  const base =
    lerp(0.006 + 0.37 * feet, max(0.029, lift), edge) -
    (corner - 0.048 * (1 - exp(-corner / 0.048)));
  const nest = 0.17 + 0.66 * crease + 0.62 * billow;
  const draped = lerp(base, nest, phone * edge);
  // The cuff sits on top of the thighs, including the underside of its turned-over edge.
  const knee = bell((abs(s) - 0.182) / 0.116);
  const outside = max(0, abs(s + 0.014 * sin(17 * z)) - 0.189) / 0.241;
  const overToe = max(0, z - 0.337 + 0.017 * cos(17 * s - 0.7)) / 0.415;
  const lap = 1 - smoothstep(Math.hypot(outside, overToe), 0.542, 1.061);
  const hollow = ellipse((s - 0.026 * sin(z * 19)) / 0.096, (z - 0.559) / 0.183);
  const toe = ellipse((abs(s) - 0.262) / 0.085, (z - 0.575) / 0.081);
  const arch =
    0.017 * toe +
    lap *
      (0.168 +
        0.034 * knee +
        0.009 * bell((z - 0.344) / 0.081) +
        0.005 * cos(42 * s) * cos(25 * z) +
        0.53 * turn +
        0.49 * crease +
        0.235 * billow -
        0.011 * (1 - edge) -
        0.047 * hollow);
  const elbows =
    0.0047 * ellipse((s - 0.262) / 0.087, (z - 0.172) / 0.079) +
    0.002 * ellipse((s + 0.219) / 0.07, (z - 0.347) / 0.089);
  const y = draped + 0.5 * (arch - draped + Math.hypot(draped - arch, 0.016)) - elbows;
  const flat = 0.152 + 0.012 * (s - 0.226) - 0.056 * (z - 0.781);
  const cuff = 1 - smoothstep(w, 0.067, 0.085);
  const ao =
    (1 + 3.8 * min(crease, 0) + cuff * 0.28 - 0.13 * bell((w - 0.087) / 0.012)) *
    (0.58 + 0.42 * edge);
  const rise = contact * 0.008 * (1 - phone) * edge;
  const dent = (flat - y) * phone * smoothstep(z, 0.593, 0.635);
  const release = Math.max(0, (0.645 - depth) / (0.645 - roll));
  const shift =
    pullDistance * (1 - smoothstep(depth, 0.93, 1.405)) +
    release * (0.262 + 0.283 * bell(s / 0.46) - roll);
  const fold =
    (1 - phone) *
    (0.016 + 0.076 * edge - y) *
    (1 - smoothstep(t, 0.158, 0.32)) *
    (1 - smoothstep(dx, 0, 0.06));
  const grip =
    -0.073 * ellipse((s - 0.339) / 0.079, (z - 0.67) / 0.066) * smoothstep(z, 0.602, 0.643);
  return {
    x,
    y,
    z,
    ao,
    dent,
    rise,
    kick: (0.017 * legs + 0.037 * lap * (0.65 + 0.35 * knee)) * (1 - phone),
    shift,
    fold,
    grip,
  };
}

export function createBedding(scene: THREE.Scene, textile: Textile) {
  const pillowcase = textile(0x41373a, 0.835, true);
  pillowcase.normalScale.setScalar(0.41);
  const cord = new THREE.MeshStandardMaterial({ color: 0x604435, roughness: 0.73 });
  filament(
    scene,
    cord,
    0.0067,
    (t) => {
      const u = Math.max(0, Math.min(1, 4 * t, 3 - 4 * t));
      const v = Math.max(0, Math.min(1, 4 * t - 1, 4 - 4 * t));
      const { x, y, z } = bolster(u, v);
      return new THREE.Vector3(x, y, z);
    },
    272,
    true,
  );
  const cushion = cloth(pillowcase, 206, 128, 1.36, 1.3, 'z', bolster);
  const reverse = cloth(pillowcase, 103, 64, 1.36, 1.3, 'z', (u, v) => bolster(1 - u, v, true));
  const cover = textile(0x514b54, 0.89, true);
  cover.side = THREE.DoubleSide;
  const throwOver = cloth(cover, 206, 164, 1.86, 1.5, 'y', duvet);
  scene.add(cushion, reverse, throwOver);

  return {
    update(
      sleep: number,
      breath: number,
      impact: number,
      kick: number,
      pulled: number,
      pinch: number,
    ) {
      const pressure = cushion.morphTargetInfluences!;
      pressure[0] = sleep + 0.29 * sleep * (1 - sleep);
      pressure[1] = breath;
      const drape = throwOver.morphTargetInfluences!;
      drape[0] = impact;
      drape[1] = breath;
      drape[2] = kick * (1 - smoothstep(pulled, 0.83, 0.978));
      drape[3] = smoothstep(pulled, 0.821, 1);
      drape[4] = pulled;
      drape[5] = pinch;
    },
  };
}

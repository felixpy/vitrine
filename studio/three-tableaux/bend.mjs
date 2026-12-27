// node studio/three-tableaux/bend.mjs painting.png relief.bin [diagnostic-directory]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  encodeRelief,
  Medium,
  motionByte,
  strengthMask,
  strengthBits,
} from '../../src/scenes/three-tableaux/splats/relief.ts';
import {
  blossomBit,
  pitchX,
  pitchY,
  rootBias,
  headingBias,
  headingStep,
} from '../../src/scenes/three-tableaux/works/a-bend-in-june/roots.ts';
import { checkOutputs, readPainting, side as W } from './source.mjs';
import { banks, blades, figure, front, irises, sand, shade } from './banks.mjs';
import { separateStrokes } from './brushwork.mjs';

const [painting, out, folder] = process.argv.slice(2);
if (!painting || !out)
  throw new Error('Usage: node bend.mjs painting.png relief.bin [diagnostic-directory]');
const files = folder ? ['depth.u8', 'media.rgb', 'rig.rgb'].map((p) => join(folder, p)) : [];
checkOutputs([painting], [out, ...files]);
const rgb = readPainting(painting);
const N = W * W;
const tone = new Float32Array(N);
const depth = new Uint8Array(N),
  motion = new Uint8Array(N),
  groups = new Uint8Array(N);
const kind = new Uint8Array(N),
  gold = new Uint8Array(N);
const lift = new Float32Array(N);
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
for (let i = 0; i < N; i++)
  tone[i] = rgb[3 * i] * 0.3 + rgb[3 * i + 1] * 0.6 + rgb[3 * i + 2] * 0.1;

function integral(signal) {
  const stride = W + 1;
  const sums = new Float64Array(stride * stride);
  for (let y = 0; y < W; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      const i = (y + 1) * stride + x + 1;
      row += signal(y * W + x);
      sums[i] = sums[i - stride] + row;
    }
  }
  return (x, y, r) => {
    const a = Math.max(0, x - r),
      b = Math.min(W, x + r + 1),
      c = Math.max(0, y - r) * stride,
      d = Math.min(W, y + r + 1) * stride;
    return ((sums[d + b] + sums[c + a] - sums[c + b] - sums[d + a]) * stride) / ((b - a) * (d - c));
  };
}
const luma = integral((i) => tone[i]);
const detail = integral(
  (i) =>
    Math.abs(tone[i] - (tone[i + 1] ?? tone[i])) + Math.abs(tone[i] - (tone[i + W] ?? tone[i])),
);
const green = integral((i) => rgb[i * 3 + 1] - rgb[i * 3 + 2]);

for (let y = 0; y < W; y++) {
  const [left, right] = banks[y],
    [lo, hi] = sand[y],
    [a, b] = figure[y];
  for (let x = 0; x < W; x++) {
    const i = y * W + x,
      r = rgb[3 * i],
      g = rgb[3 * i + 1],
      blue = rgb[3 * i + 2];
    const east = Math.max(right - x, y - shade[x]);
    const edge = Math.min(x - left, east, front[x] - y, y - 125);
    if (y >= 766 && y <= 835 && x >= a - 1 && x <= b + 1) {
      kind[i] = Medium.subject;
      continue;
    }
    const lightSand = y > 765 && y < 910 && x > lo - 23 && x < hi + 20 && r >= g && blue > 96;
    const shadow = y > 824 && y < 837 && x > 456 && x < 536 && tone[i] < 114;
    if (lightSand || shadow || (y > 773 && y < 903 && x >= lo + 4 && x <= hi - 5)) {
      kind[i] = Medium.still;
      continue;
    }
    const flower = r > 114 && g > 74 && g > blue * 1.55 && r >= g * 1.012;
    const texture = detail(x, y, 3);
    // The water reflects both banks. Dark green is only a reliable cue
    // together with stroke frequency and distance to the surveyed edge.
    const fringe = edge < 30 && (flower || (texture > 31 && g > blue * 1.61 && g > 53));
    const near = y > 855 && x > 418;
    const tip =
      near &&
      (flower || (front[x] - y < 58 && green(x, y, 7) > 36 && (g - blue > 39 || blue < 78)));
    const corridor = y < 328 || (x > 428 && y > 379 && east < 75);
    const pad =
      corridor &&
      edge >= -6 &&
      y < 790 &&
      r > 61 &&
      blue > 38 &&
      g > blue * 1.17 &&
      g >= r &&
      g > luma(x, y, 7) + 24 &&
      texture > 20 &&
      Math.abs(tone[i + 1] - tone[i - 1]) < 82;
    if (
      pad ||
      (edge > -14 && !tip && !fringe && (edge > 0 || texture < 17 || (near && blue > 105)))
    ) {
      kind[i] = pad ? Medium.pad : Medium.water;
    } else {
      kind[i] = Medium.foliage;
      gold[i] = flower ? 1 : 0;
    }
  }
}

// Reserve the lifted ink. A single joint can be shared by a whole cluster
// of petals. Clipping a joint per pixel would split a blossom during a gust.
function attach(i, rx, ry, heavy) {
  const x = i % W,
    y = Math.floor(i / W);
  const u = Math.round(rx / pitchX) - Math.floor(x / pitchX) + rootBias;
  const v = Math.round(ry / pitchY) - Math.floor(y / pitchY);
  if (u < 0 || u >= blossomBit || v < 0 || v > strengthMask) return false;
  kind[i] = Medium.stroke;
  groups[i] = u | (heavy ? blossomBit : 0);
  motion[i] = (Medium.stroke << strengthBits) | v;
  lift[i] = Math.hypot(x - rx, y - ry);
  return true;
}

for (const [cx, cy, r, rx, ry] of irises) {
  const foot = ry - cy;
  for (let y = cy - r; y <= Math.min(ry, W - 1); y++) {
    const s = clamp((y - cy) / foot),
      spine = cx + (rx - cx) * s;
    for (let x = Math.max(0, Math.floor(spine - r - 2)); x <= Math.min(W - 1, spine + r + 2); x++) {
      const i = y * W + x;
      if (kind[i] === Medium.stroke) continue;
      const leaf = rgb[i * 3 + 1] - rgb[i * 3 + 2];
      const beyond = y > 886 && front[x] - y > 8;
      const petals =
        Math.hypot((x - cx) * 0.87, y - cy) < r + 1.4 &&
        leaf > 22 &&
        (rgb[3 * i] > rgb[3 * i + 1] * 0.83 || (beyond && rgb[3 * i + 2] < 85));
      const stem =
        Math.abs(x - spine) < 1.25 + 0.024 * foot &&
        leaf > 19 &&
        (tone[i] > 36 || beyond) &&
        y > cy;
      if (petals || stem) attach(i, rx, ry, true);
    }
  }
}
for (const [x0, y0, rx, ry, w] of blades) {
  for (let y = y0; y < Math.min(W, ry); y++) {
    const f = (y - y0) / (ry - y0);
    const center = x0 + (rx - x0) * f;
    const width = w * (0.26 + 0.74 * Math.sin(2.85 * f));
    for (let x = Math.ceil(center - width); x <= Math.min(W - 1, center + width); x++) {
      const i = y * W + x;
      if (kind[i] !== Medium.stroke && rgb[3 * i + 2] < 97 && rgb[3 * i + 1] - rgb[3 * i + 2] > 22)
        attach(i, rx, ry, false);
    }
  }
}
const stats = separateStrokes({ tone, kind, gold, luma, attach });

// Chamfer distance to the actual shoreline. Pads and leaning flowers
// float above the current, so neither should dam the water beneath them.
const distance = new Float32Array(N);
const wet = (m) => m === Medium.water || m === Medium.pad;
for (let i = 0; i < N; i++) distance[i] = wet(kind[i]) || kind[i] === Medium.stroke ? 32 : 0;
for (const dir of [1, -1]) {
  for (let y = 1; y < W - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = dir > 0 ? y * W + x : N - 1 - y * W - x;
      distance[i] = Math.min(
        distance[i],
        1 + distance[i - dir],
        1 + distance[i - W * dir],
        1.414 + distance[i - (W + 1) * dir],
        1.414 + distance[i - (W - 1) * dir],
      );
    }
}

const histogram = {};
for (let i = 0; i < N; i++) {
  const x = i % W,
    y = Math.floor(i / W);
  const medium = kind[i];
  const water = wet(medium);
  const z = 19 + 0.196 * y;
  const [l, r, heading] = banks[y];
  const field = clamp(-Math.min(x - l, r - x, front[x] - y) / 137);
  const ridge = clamp(0.15 + luma(x, y, 22) / 164);
  const bank = 5 + field * (5 + 13 * ridge) + 0.064 * (luma(x, y, 8) - 74);
  let depthAt = z;
  if (water) {
    const boundary = clamp((distance[i] - 1) / 12);
    motion[i] = motionByte(medium, boundary);
    groups[i] = Math.round((heading * Math.PI) / 180 / headingStep + headingBias);
    if (medium === Medium.pad) depthAt += 2;
  } else if (medium === Medium.subject) {
    depthAt = 187 + (832 - y) * 0.075;
    groups[i] = 127;
    motion[i] = motionByte(medium, 0);
  } else if (medium === Medium.stroke) {
    depthAt += bank + 4 + lift[i] * 0.13;
  } else {
    if (medium === Medium.foliage) depthAt += bank;
    motion[i] = motionByte(medium, 0);
  }
  depth[i] = clamp(Math.round(depthAt), 1, 254);
  histogram[medium] = (histogram[medium] ?? 0) + 1;
}
const atlas = deflateSync(encodeRelief(W, W, depth, motion, groups), { level: 9 });
writeFileSync(out, atlas);
console.log({ bytes: atlas.length, histogram, ...stats });
if (folder) {
  mkdirSync(folder, { recursive: true });
  const media = new Uint8Array(3 * N),
    rig = new Uint8Array(3 * N);
  for (let i = 0; i < N; i++) {
    const type = kind[i],
      height = motion[i] & strengthMask;
    const bloom = type === Medium.stroke && groups[i] & blossomBit;
    const color =
      type === Medium.water
        ? [12, 98, 205]
        : type === Medium.pad
          ? [61, 224, 255]
          : type === Medium.foliage
            ? [39, 57, 31]
            : type === Medium.stroke
              ? bloom
                ? [253, 174, 18]
                : [121, 242, 112]
              : type === Medium.subject
                ? [236, 48, 82]
                : [244, 235, 201];
    for (let c = 0; c < 3; c++) {
      media[3 * i + c] = Math.min(255, color[c] * (0.59 + tone[i] / 300));
      rig[3 * i + c] =
        type === Medium.stroke ? color[c] * clamp(0.3 + height * 0.038) : rgb[3 * i + c] * 0.38;
    }
  }
  writeFileSync(files[0], depth);
  writeFileSync(files[1], media);
  writeFileSync(files[2], rig);
}

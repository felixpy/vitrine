// node garden.mjs painting.png depth.u8 relief.bin [diagnostic-directory]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  encodeRelief,
  Medium,
  motionByte,
  groupMask,
} from '../../src/scenes/three-tableaux/splats/relief.ts';
import { markStars } from './starlight.mjs';
import { assignBranches } from './canopy.mjs';
import { checkOutputs, readPainting, side as W } from './source.mjs';

const [painting, depthPath, dest, diagnostics] = process.argv.slice(2);
if (!painting || !depthPath || !dest)
  throw new Error('Usage: node garden.mjs painting.png depth.u8 relief.bin [diagnostic-directory]');
const extra = diagnostics
  ? ['motion.bin', 'grove.bin', 'relief.depth.u8'].map((name) => join(diagnostics, name))
  : [];
checkOutputs([painting, depthPath], [dest, ...extra]);
const seed = readFileSync(depthPath);
const N = W * W;
if (seed.length !== N)
  throw new Error('Expected a 1024 × 1024 inverse depth field in unsigned bytes');
const rgb = readPainting(painting);
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
function inside(coords) {
  const p = coords
    .trim()
    .split(/\s+/)
    .map((s) => s.split(',').map(Number));
  return (x, y) => {
    let hit = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [a, b] = p[i],
        [c, d] = p[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
    }
    return hit;
  };
}
// Ground contacts have priority over the relative depth model's soft boundaries.
const water = inside(`
346,748 357,740 364,737 394,736 405,746 417,750 437,748 446,740 448,734 468,734 482,729 508,730 526,738 561,738 606,741 652,746 692,750
746,756 772,769 798,772 818,773 856,785 874,794 891,794 917,805 933,811 929,822 943,828 939,844 931,850 900,852 862,866 851,878
831,885 794,890 739,907 690,916 666,915 645,921 586,926 532,927 458,927 387,924 321,917 269,910 241,895 218,892 205,885 166,883 140,876
108,864 85,852 88,839 113,834 140,834 152,827 140,818 112,816 103,822 80,823 94,810 129,796 159,793 169,807 192,808 213,804 198,794 168,788
180,778 210,775 225,773 255,758 298,759 311,755`);
const line = inside(
  '503,929 505,915 508,906 509,902 510,898 514,897 515,904 517,909 515,914 518,932 514,936 514,944 508,943 509,933',
);
const walk = inside(
  '380,918 455,911 605,922 713,914 615,956 551,965 550,976 600,1011 620,1024 394,1024 444,1008 479,971 415,955',
);
const clouds = inside(
  '387,505 442,451 465,475 477,418 461,383 524,350 538,302 592,246 632,286 649,341 653,454 705,563 632,637 681,721 498,732 363,727 389,652',
);
const vault = inside(
  '175,682 173,415 192,310 202,241 234,177 282,123 350,76 430,42 520,32 611,43 704,85 771,151 799,209 841,266 846,568 901,751 530,731 256,758',
);
const carpet = inside(
  '0,676 46,699 85,717 167,724 238,695 329,708 367,749 265,757 221,764 163,799 105,800 59,823 73,865 167,872 520,934 724,901 935,849 959,806 1003,769 1024,750 1024,1024 0,1024',
);
const cutaway = inside('290,0 199,0 150,116 246,83 321,92 370,0');
const bough = inside(
  '821,721 848,642 841,578 861,546 877,493 924,444 972,418 988,478 1024,496 1024,696 971,759',
);
const skirt = inside(
  '215,336 314,404 354,389 317,306 358,335 428,309 506,158 620,161 593,283 454,508 377,546 348,483',
);
const farMeadow = inside(
  '0,660 44,679 61,692 127,711 190,721 225,699 268,688 312,696 326,710 364,712 404,728 370,755 254,763 165,799 0,800',
);
const islets = inside('442,726 548,725 521,740 496,740 479,735 444,738');
const pigment = new Uint8Array(N);
const rel = new Uint8Array(N);
const medium = new Uint8Array(N);
const strength = new Float32Array(N);
const paint = (i, id, k = 1) => {
  medium[i] = id;
  strength[i] = clamp(k);
};
for (let i = 0; i < N; i++) {
  const x = i % W,
    y = i >> 10,
    z = seed[i],
    r = rgb[i * 3],
    g = rgb[i * 3 + 1],
    b = rgb[i * 3 + 2];
  const light = 0.3 * r + 0.6 * g + 0.1 * b;
  const insideArch = vault(x, y);
  const person =
    (line(x, y) || (x >= 502 && x <= 519 && y >= 897 && y <= 938)) &&
    ((r - g > 36 && g < 118) || (g < 85 && b < 64 && x >= 508 && x <= 516 && y >= 897 && y <= 943));
  const garden = carpet(x, y);
  const paving = walk(x, y) && y >= 925 && r >= g + 4 && g > b + 9;
  const track = paving || (y >= 927 && y <= 950 && x >= 488 && x <= 533);
  const inPool = y >= 729 && y < 930 && water(x, y) && !person && !islets(x, y);
  const ochre = r - g;
  let d = 0.073 + 0.8 * Math.pow(z / 255, 0.72);
  if (inPool) {
    // On a level water surface reciprocal depth is affine in scanline.
    d = 0.293 + 0.00228 * (y - 731);
    const lily =
      (x < 347 || x > 702 || (y > 874 && x > 591)) &&
      g - b > 27 &&
      (g > r + 1 || r > b + 44) &&
      (g > 79 || r > 100);
    const bank = clamp((1 - Math.hypot((x - 509) / 445, (y - 828) / 105)) * 9);
    paint(i, lily ? Medium.pad : Medium.water, 0.32 + 0.68 * bank);
    if (lily) d += 0.007;
  } else if (person || track) {
    d = person ? 0.779 : 0.755 + clamp((y - 926) / 98) * 0.234;
    if (person) paint(i, Medium.subject, 1);
  } else if (y >= 737 || (garden && y > 690) || (y > 646 && farMeadow(x, y))) {
    const bankDepth = 0.291 + 0.00228 * (y - 730);
    d =
      bankDepth +
      (0.073 + 0.8 * Math.pow(z / 255, 0.72) - bankDepth) * (1 - ease(684, 770, y)) +
      0.013 * ease(748, 824, y);
    if (y > 922) d = 0.755 + clamp((y - 926) / 98) * 0.234;
    const edge = ease(420, 470, Math.abs(x - 515));
    d += 0.033 * ease(733, 814, y) * edge * (1 - ease(853, 882, y));
    const herb = g - b > 9 && (r < g + 6 || (r > g + 38 && b < 120)) && light > 25;
    const nearBank = 1 - ease(741, 797, y) + ease(835, 902, y);
    if (garden || farMeadow(x, y) || herb) {
      const bloom = (r - g > 38 && g < 158) || (r > 183 && g > 116 && b < g - 22);
      const stone = r - g < 32 && r >= g + 4 && b > g - 35 && light > 83;
      const slope = clamp(edge + nearBank);
      const bed = herb || bloom ? 1 : stone ? 0.09 : 0.32;
      paint(
        i,
        bloom ? Medium.flower : Medium.foliage,
        (bloom ? 0.96 : 0.56) * bed * slope * (0.56 + 0.44 * ease(680, 1000, y)),
      );
    }
  } else if (
    insideArch &&
    clouds(x, y) &&
    r > 92 &&
    ochre >= -1 &&
    g >= b + 2 &&
    g / r > 0.72 &&
    b / g > 0.68 &&
    (z <= 23 || (z < 30 && light > 160)) &&
    (y > 270 || x > 563) &&
    y < 724
  ) {
    d =
      0.052 +
      0.075 * ease(274, 729, y) +
      (0.018 * (light - 120)) / 136 +
      0.009 * Math.sin(0.037 * x + 0.035 * y);
    paint(i, Medium.cloud, 0.95);
  } else if (
    insideArch &&
    (z < 8 ||
      (z < 18 && ((b > g - 14 && r < g + 9) || Math.hypot(x - 512, y - 240) < 16)) ||
      (skirt(x, y) && g >= r && b > g - 15 && z < 23))
  ) {
    const orb = Math.hypot(x - 512, y - 240);
    d = orb < 15 ? 0.014 + 0.008 * Math.sqrt(1 - (orb / 15) ** 2) : 0.003;
  } else if (y > 178 && y < 460 && x > 779 && x < 793 && light > 144 && r - b < 68) {
    // The narrow band lit between crowns is a tree trunk.
    paint(i, Medium.still, 0);
  } else {
    const red = x > 51 && x < 178 && y > 109 && y < 636 && r > 85 && r - g > 28;
    const leaf = g - r > 1 || (g - b > 12 && r < g + 6 && g > 34);
    const canopy =
      insideArch || ((cutaway(x, y) || bough(x, y)) && (leaf || (g - b > 16 && r < g + 13)));
    const vein = !canopy && leaf;
    if (red || vein || canopy) {
      const twig = light < 36 || (ochre > 8 && g - b < 25) || (x > 839 && y < 560 && !leaf);
      const value = red ? 0.96 : vein ? 0.29 : twig ? 0.07 : 0.49 + 0.37 * ease(42, 163, light);
      paint(i, Medium.foliage, value);
    }
  }
  rel[i] = Math.round(255 * clamp(d));
}
// Let the open edge of the cloud rise freely. At branches we run out of
// unseen cloud, so taper its speed by the distance to a solid occluder.
const distance = new Uint16Array(N).fill(255);
for (let i = W + 1; i < N - W - 1; i++) {
  if (i % W === 0 || i % W === W - 1) continue;
  if (rel[i] > 42 && rel[i - 1] > 42 && rel[i + 1] > 42 && rel[i - W] > 42 && rel[i + W] > 42)
    distance[i] = 0;
  else
    distance[i] = Math.min(
      distance[i - 1] + 3,
      distance[i - W] + 3,
      distance[i - W - 1] + 4,
      distance[i - W + 1] + 4,
      255,
    );
}
for (let i = N - W - 2; i > W; i--) {
  if (i % W === 0 || i % W === W - 1) continue;
  const r = (distance[i] = Math.min(
    distance[i],
    distance[i + 1] + 3,
    distance[i + W] + 3,
    distance[i + W + 1] + 4,
    distance[i + W - 1] + 4,
  ));
  if (medium[i] === Medium.cloud) strength[i] *= 0.17 + 0.83 * ease(3, 112, r);
}
// A shared neighbourhood around each cluster keeps the stems connected to the crowns.
const buffer = new Float32Array(N);
for (let j = 0; j < 3; j++) {
  const step = [1, 1024, 1][j];
  for (let i = 0; i < N; i++) {
    const type = medium[i];
    let k = strength[i];
    if (
      type === Medium.foliage ||
      type === Medium.flower ||
      type === Medium.water ||
      type === Medium.pad
    ) {
      let sum = 0,
        n = 0;
      for (let v = -3; v <= 3; v++) {
        const at = i + v * step;
        if (at < 0 || at >= N || (step === 1 && at >> 10 !== i >> 10)) continue;
        sum += strength[at];
        n++;
      }
      k = 0.21 * k + (0.79 * sum) / n;
    }
    buffer[i] = k;
  }
  strength.set(buffer);
}
const groups = assignBranches(rel, medium, strength, rgb);
// Mixed edge pixels still contain red even where they mostly describe
// water. Keep this collar only in the original view, away from both layers.
for (let y = 896; y <= 936; y++) {
  let left = Infinity,
    right = -Infinity;
  for (let v = y - 2; v <= y + 2; v++) {
    for (let x = 501; x <= 521; x++) {
      const i = v * W + x;
      if (medium[i] === Medium.subject && groups[i] !== groupMask) {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  for (let x = left - 2; x <= right + 2; x++) {
    const i = y * W + x;
    if (medium[i] === Medium.subject) continue;
    paint(i, Medium.subject, 0);
    groups[i] = groupMask;
    rel[i] = 199;
  }
}
markStars(rgb, rel, medium, strength, groups);
for (let i = 0; i < N; i++) pigment[i] = motionByte(medium[i], strength[i]);
const data = encodeRelief(W, W, rel, pigment, groups);
writeFileSync(dest, deflateSync(data, { level: 9 }));
if (diagnostics) {
  mkdirSync(diagnostics, { recursive: true });
  const visual = new Uint8Array(3 * N);
  const colors = [
    [24, 25, 34],
    [47, 150, 245],
    [255, 200, 31],
    [240, 250, 255],
    [63, 229, 103],
    [255, 84, 127],
    [61, 200, 244],
    [255, 0, 0],
  ];
  for (let i = 0; i < N; i++)
    for (let c = 0; c < 3; c++)
      visual[i * 3 + c] = colors[medium[i]][c] * (medium[i] ? strength[i] * 0.8 + 0.2 : 1);
  writeFileSync(extra[0], visual);
  for (let i = 0; i < N; i++) {
    const id = groups[i];
    for (let c = 0; c < 3; c++)
      visual[i * 3 + c] = id
        ? (133 + 119 * Math.cos(2.1 * c + 2.4 * id)) * (0.23 + 0.77 * strength[i])
        : 12 + rgb[i * 3 + c] * 0.14;
  }
  writeFileSync(extra[1], visual);
  writeFileSync(extra[2], rel);
}

import * as THREE from 'three/webgpu';

// Adapted from Cloud Lab by Lovis Odin. See studio/three-jade-capital/cloud-lab-LICENSE.txt.
export type Weather = 'sea' | 'cumulus';
export const lightVoxels = [128, 96, 128] as const;
export const weather = {
  sea: { extent: [24, 7, 24], center: 1.3, extinction: 21, packed: false },
  cumulus: { extent: [11.6, 7.5, 11.6], center: 2, extinction: 36, packed: true },
} as const;

function source(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let a = Math.imul(state ^ (state >>> 15), 1 | state);
    a ^= a + Math.imul(a ^ (a >>> 7), 61 | a);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
}

const seed = 18;
const dice = source(seed);
export const noiseShift = [dice(), dice(), dice()];

// Only the lattice sites cross the CPU/GPU boundary. The 96³ volume is expanded on the GPU.
export function latticeSites() {
  const width = 256,
    height = 147;
  const data = new Uint16Array(width * height * 4);
  let state = 773134;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return THREE.DataUtils.toHalfFloat(state / 4294967296);
  };
  for (let i = 0; i < 4 ** 3 + 8 ** 3 + 16 ** 3 + 32 ** 3; i++) data[4 * i] = random();
  for (let i = 0; i < 5 ** 3 + 11 ** 3 + 23 ** 3; i++) {
    for (let j = 1; j <= 3; j++) data[4 * i + j] = random();
  }
  const sites = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  sites.needsUpdate = true;
  return sites;
}

export function cloudForm(kind: Weather) {
  const { extent, center } = weather[kind];
  const nx = 112,
    ny = 80,
    nz = 112;
  const data = new Uint8Array(nx * ny * nz);
  const [sx, sy, sz] = [nx / extent[0], ny / extent[1], nz / extent[2]];
  const random = source(seed);
  for (let i = 0; i < 3; i++) random();
  const vary = (amplitude: number) => amplitude * (2 * random() - 1);

  let origin = kind === 'sea' ? 0 : -extent[2] / 4;
  function stamp(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    blend = 0.095,
  ) {
    const radius = Math.min(rx, ry, rz);
    const falloff = 1 + Math.min(0.86, 0.49 / radius);
    const u = x * sx + (nx - 1) * 0.5;
    const v = (y - center) * sy + (ny - 1) * 0.5;
    const w = (origin + z) * sz + (nz - 1) * 0.5;
    const dx = rx * sx,
      dy = ry * sy,
      dz = rz * sz;
    const lo = Math.max(0, Math.floor(u - falloff * dx));
    const hi = Math.min(nx, Math.ceil(u + falloff * dx) + 1);
    const top = Math.min(ny, Math.ceil(v + falloff * dy) + 1);
    const end = Math.min(origin < 0 ? nz / 2 : nz, Math.ceil(w + falloff * dz) + 1);
    const gain = 127.5 / 0.84,
      width = gain * blend;
    for (let k = Math.max(origin > 0 ? nz / 2 : 0, Math.floor(w - falloff * dz)); k < end; k++) {
      const depth = ((k - w) / dz) ** 2;
      for (let j = Math.max(0, Math.floor(v - falloff * dy)); j < top; j++) {
        const offset = depth + ((j - v) / dy) ** 2;
        if (offset > falloff * falloff) continue;
        let index = lo + nx * (j + ny * k);
        for (let i = lo; i < hi; i++, index++) {
          const r2 = offset + ((i - u) / dx) ** 2;
          if (r2 > falloff * falloff) continue;
          const signed = 127.5 + gain * radius * (1 - Math.sqrt(r2));
          const first = data[index]!;
          const t = Math.max(0, width - Math.abs(first - signed));
          data[index] = Math.min(255, Math.max(first, signed) + (0.25 * t * t) / width + 0.5);
        }
      }
    }
  }

  // The water vapour and its light must repeat in the same direction. A
  // mirrored atlas turns the sun around on every other tile.
  function lobe(...args: Parameters<typeof stamp>) {
    stamp(...args);
    if (kind !== 'sea') return;
    const [x, y, z, rx, ry, rz, blend] = args;
    const wrapX = Math.abs(x) + rx * 1.86 > extent[0] / 2;
    const wrapZ = Math.abs(z) + rz * 1.86 > extent[2] / 2;
    const u = x - Math.sign(x) * extent[0];
    const w = z - Math.sign(z) * extent[2];
    if (wrapX) stamp(u, y, z, rx, ry, rz, blend);
    if (wrapZ) stamp(x, y, w, rx, ry, rz, blend);
    if (wrapX && wrapZ) stamp(u, y, w, rx, ry, rz, blend);
  }

  if (kind === 'sea') {
    const crest = source(177);
    for (let i = 0; i < 138; i++) {
      const x = vary(12),
        z = vary(12),
        r = 0.34 + random() * 1.42;
      const h = 0.52 + random() ** 3 * 1.74;
      lobe(x, 1.05, z, r, h, r, 0.21);
      lobe(x + 0.59, 1.08 + h * 0.35, z + 0.34, r * 0.61, h * 0.59, r * 0.6);
      for (let j = 0; j < 10; j++) {
        const theta = crest() * Math.PI * 2;
        const top = 0.15 + crest() * 0.82;
        const ring = r * Math.sqrt(1 - top * top);
        const size = (0.24 + 0.28 * crest()) * Math.min(1.28, r);
        lobe(
          x + ring * Math.cos(theta),
          1.03 + h * top,
          z + ring * Math.sin(theta),
          size,
          size * (0.78 + crest() * 0.67),
          size * 0.9,
          0.107,
        );
      }
    }
    for (let i = 0; i < 84; i++) {
      const x = vary(12),
        z = vary(12);
      const h = random() ** 2 * 0.92 + 0.18;
      for (let j = 0; j < 5; j++) {
        const r = 0.26 + random() * 0.49;
        lobe(
          x + j * 0.39,
          1.06 + h * random(),
          z + j * 0.17 + vary(0.34),
          r * 1.4,
          r,
          r * 0.93,
          0.132,
        );
      }
    }
  } else {
    const lean = vary(0.17),
      crown = vary(0.42);
    lobe(0, 0.48, 0.05, 2.9, 0.63, 1.63);
    for (let i = 0; i < 23; i++) {
      const x = vary(3.12),
        r = 0.38 + random() * 0.65;
      const z = vary(1.35) * Math.sqrt(1 - (x / 3.5) ** 2);
      lobe(x, 0.32 + random() * 0.28, z, r * 1.33, 0.36 + r * 0.25, r * 0.96);
    }
    // Two independent profiles share the Z halves of the bank atlas.
    // The tall convection column and the wind-sheared cloud street have
    // opposite centres of mass and catch light at different heights.
    function column([x, y, z, r, h, d, count]: readonly [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ]) {
      const scale = 1 + vary(0.135);
      const u = x + vary(0.23) + y * lean,
        v = y + vary(0.15) + Math.max(0, y - 1) * crown * 0.5,
        w = z + vary(0.26);
      const rx = r * scale,
        ry = h * scale,
        rz = d * scale;
      lobe(u, v, w, rx, ry, rz);
      for (let i = 0; i < count; i++) {
        const angle = random() * Math.PI * 2,
          t = random() * 1.44 - 0.52;
        const size = 0.19 + random() * 0.34;
        const a = 1 - size * 0.67 + random() * 0.23;
        const b = rx * size;
        const span = Math.sqrt(1 - t * t) * a;
        lobe(
          u + rx * span * Math.cos(angle),
          v + ry * t * a,
          w + rz * Math.sin(angle) * span,
          b,
          b * (0.78 + random() * 0.51),
          b * (0.84 + random() * 0.3),
          0.063,
        );
      }
    }
    for (const cluster of [
      [-2.47, 0.84, 0.07, 0.83, 0.68, 0.83, 13],
      [-1.84, 1.27, 0.35, 0.85, 0.84, 0.89, 12],
      [-1.25, 1.18, -0.61, 0.77, 0.9, 0.83, 13],
      [-0.72, 1.87, 0.11, 1.16, 1.46, 1.15, 19],
      [-0.58, 3, 0.22, 1.02, 1.12, 0.97, 18],
      [0.47, 1.85, 0.43, 1.27, 1.54, 1.34, 18],
      [0.75, 2.78, 0.53, 0.86, 0.91, 0.98, 15],
      [0.17, 1.21, -1.03, 1.03, 1.14, 0.89, 17],
      [1.51, 1.5, -0.44, 1.06, 1.11, 0.96, 17],
      [2.3, 1, 0.3, 0.88, 0.89, 0.72, 14],
      [3.1, 0.6, 0.25, 0.62, 0.48, 0.57, 8],
    ] as const)
      column(cluster);
    for (let i = 0; i < 26; i++) {
      const a = random() * Math.PI * 2;
      const b = 0.16 + 0.43 * random();
      lobe(
        3.57 * Math.cos(a) + vary(0.46),
        random() * 0.76,
        1.92 * Math.sin(a) + vary(0.32),
        b,
        0.47 * b,
        b * 0.7,
      );
    }
    origin = extent[2] / 4;
    for (let i = 0; i < 34; i++) {
      const x = vary(3.81);
      const z = x * 0.243 + vary(0.89);
      const r = 0.37 + random() * 0.55;
      lobe(x, 0.2 + random() * 0.53, z, r * 1.29, r * 0.65, r * 0.85);
    }
    for (const cluster of [
      [-3.15, 0.72, -0.69, 0.89, 0.74, 0.74, 11],
      [-2.58, 1.28, -0.92, 0.85, 0.95, 0.72, 11],
      [-1.85, 1.91, -0.3, 1.17, 1.34, 1.04, 20],
      [-1.63, 3.01, -0.35, 0.89, 1.03, 0.91, 18],
      [-1.28, 2.38, -0.98, 0.85, 0.97, 0.74, 15],
      [-0.76, 1.36, -0.83, 0.94, 1.04, 0.81, 14],
      [-0.49, 1.54, 0.21, 0.88, 1.39, 0.96, 15],
      [0.52, 0.91, 0.17, 1.32, 0.92, 0.96, 19],
      [1.48, 1.31, 0.37, 0.89, 0.83, 0.73, 17],
      [2.14, 0.88, 0.35, 0.78, 0.91, 0.95, 16],
      [3.27, 0.49, 0.91, 0.93, 0.61, 0.62, 9],
    ] as const)
      column(cluster);
  }
  const volume = new THREE.Data3DTexture(data, nx, ny, nz);
  if (kind === 'sea') volume.wrapS = volume.wrapR = THREE.RepeatWrapping;
  volume.format = THREE.RedFormat;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  return volume;
}

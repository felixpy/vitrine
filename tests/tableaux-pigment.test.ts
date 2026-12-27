import {
  decodeRelief,
  samplingGrid,
  sampleRelief,
  encodeRelief,
  groupMask,
  Medium,
  mediumOf,
  motionByte,
  strengthMask,
} from '@scenes/three-tableaux/splats/relief';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { asset, collection } from '@scenes/three-tableaux/catalog';
import { scatter } from '@scenes/three-tableaux/splats/pigment';
import { inverseDistance, maxTravel } from '@scenes/three-tableaux/splats/view';

const original = collection.find((p) => p.id === 'where-heaven-rests')!;

describe('Relief planes', () => {
  it('checks the format, shape and spare layer bit before use', () => {
    const depth = Uint8Array.of(1, 2, 3, 4);
    const flow = Uint8Array.of(0, motionByte(Medium.water, 0.5), motionByte(Medium.cloud, 1), 0);
    const groups = Uint8Array.of(0, 2, 3, groupMask);
    const bytes = encodeRelief(2, 2, depth, flow, groups);
    expect(decodeRelief(bytes, 2, 2, 3)).toEqual(Uint8Array.of(...depth, ...flow, ...groups));
    expect(decodeRelief(encodeRelief(2, 2, depth, flow), 2, 2, 2)).toHaveLength(8);
    expect(() => decodeRelief(bytes, 1, 4, 3)).toThrow();
    expect(() => decodeRelief(bytes, 2, 2, 2)).toThrow();
    expect(() => decodeRelief(bytes.subarray(0, -1), 2, 2, 3)).toThrow();
    bytes[3] = 0;
    expect(() => decodeRelief(bytes, 2, 2, 3)).toThrow();
    groups[1] = groupMask + 1;
    expect(() => encodeRelief(2, 2, depth, flow, groups)).toThrow();
    expect(() =>
      scatter(2, 2, new Uint8ClampedArray(16), Uint8Array.of(...depth, ...flow, ...groups)),
    ).toThrow();
  });

  it('scales continuously at the sample budget and never interpolates labels', () => {
    const budget = 1_100_000;
    for (const n of [1024, 1048, 1049, 4096]) {
      const size = Math.min(n, 1048);
      expect(samplingGrid(n, n, budget)).toEqual({ width: size, height: size });
    }
    const planes = Uint8Array.from({ length: 4 * 2 * 3 }, (_, i) => i);
    expect(sampleRelief(planes, 4, 2, samplingGrid(4, 2, 8))).toBe(planes);
    expect(sampleRelief(planes, 4, 2, samplingGrid(4, 2, 2))).toEqual(
      Uint8Array.of(5, 7, 13, 15, 21, 23),
    );
    expect(sampleRelief(planes.subarray(0, 16), 4, 2, { width: 2, height: 2 })).toEqual(
      Uint8Array.of(1, 3, 5, 7, 9, 11, 13, 15),
    );
  });
});

describe('Single-view splat reconstruction', () => {
  it('groups painted highlights in the distant sky without pulsing the moon', () => {
    const atlas = decodeRelief(
      inflateSync(readFileSync('public' + asset(original, 'relief.bin'))),
      original.width,
      original.height,
      3,
    );
    const n = original.width * original.height;
    const phases = new Set<number>();
    let misplaced = 0;
    for (let i = 0; i < n; i++) {
      const flow = atlas[n + i]!;
      const group = atlas[2 * n + i]!;
      if (mediumOf(flow) !== Medium.still || !group) continue;
      const x = i % original.width,
        y = Math.floor(i / original.width);
      if (atlas[i] !== 1 || Math.hypot(x - 512, y - 240) < 17 || !(flow & strengthMask))
        misplaced++;
      phases.add(group);
    }
    expect(misplaced).toBe(0);
    expect(phases.size).toBeGreaterThan(1);
  });
  it('isolates the moving figure in front of the water, lilies, cloud and trees', () => {
    const atlas = decodeRelief(
      inflateSync(readFileSync('public' + asset(original, 'relief.bin'))),
      original.width,
      original.height,
      3,
    );
    const sample = (x: number, y: number) => {
      const i = y * original.width + x;
      const value = atlas[original.width * original.height + i]!;
      return { depth: atlas[i]!, kind: value >> 5, strength: value & 31 };
    };
    const sky = sample(482, 172),
      cloud = sample(520, 515),
      pool = sample(485, 820),
      figure = sample(513, 916),
      flowers = sample(840, 978);
    expect(
      [sky, cloud, pool, figure, flowers, sample(834, 836), sample(752, 275)].map((p) => p.kind),
    ).toEqual([0, 3, 1, 7, 5, 2, 4]);
    expect(figure.strength).toBe(31);
    expect(sample(508, 940).kind).toBe(0);
    expect(sample(782, 401).kind).toBe(0);
    expect(sky.strength).toBe(0);
    for (const p of [cloud, pool, flowers]) expect(p.strength).toBeGreaterThan(15);
    expect(sky.depth).toBeLessThan(cloud.depth);
    expect(cloud.depth).toBeLessThan(pool.depth);
    expect(pool.depth).toBeLessThan(figure.depth);
    expect(figure.depth).toBeLessThan(flowers.depth);
    expect(sample(485, 820).depth).toBe(sample(557, 820).depth);
  });

  it('preserves the original print under a lifted subject without animating a mixed-colour collar', () => {
    const n = 64;
    const atlas = new Uint8Array(n * 3);
    const color = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const subject = i === 27,
        collar = i === 28;
      const near = subject || collar;
      atlas[i] = near ? 198 : 153;
      atlas[n + i] = near ? 7 * 32 : 1 * 32 + 30;
      atlas[n * 2 + i] = collar ? 127 : 0;
      color.set(near ? [172, 36, 18, 255] : [27, 62, 46, 255], 4 * i);
    }
    const { points, subject } = scatter(8, 8, color, atlas);
    expect(subject).toHaveLength(2);
    expect(subject[0]).toBe((3 << 16) | 3);
    const lifted = [];
    for (let i = 0; i < points.length; i += 4) {
      if (points[i] !== ((3 << 16) | 4)) continue;
      lifted.push([points[i + 1]! & 255, (points[i + 3]! >> 8) & 255]);
    }
    expect(lifted).toEqual([
      [27, 128],
      [172, 127],
    ]);
  });

  it('draws stationary pigment underneath a moving crown at the same quantized depth', () => {
    const width = 28,
      height = 12,
      n = width * height;
    const atlas = new Uint8Array(3 * n);
    const color = new Uint8ClampedArray(4 * n);
    for (let i = 0; i < n; i++) {
      const crown = i % width >= 10;
      atlas[i] = 92;
      atlas[n + i] = crown ? 4 * 32 + 21 : 0;
      atlas[2 * n + i] = crown ? 5 : 0;
      color.set(crown ? [60, 90, 20, 255] : [204, 187, 161, 255], 4 * i);
    }
    const { points } = scatter(width, height, color, atlas);
    const layers = (x: number) => {
      const samples = [];
      for (let i = 0; i < points.length; i += 4) {
        if (points[i] === ((6 << 16) | x))
          samples.push([points[i + 1]! & 255, (points[i + 3]! >> 8) & 255]);
      }
      return samples;
    };
    expect(layers(14)).toEqual([
      [204, 128],
      [60, 5],
    ]);
    expect(layers(24)).toEqual([[60, 5]]);
  });

  it('covers the joint between equally deep crowns with pigment from the other moving group', () => {
    const width = 32,
      height = 16,
      n = width * height;
    const atlas = new Uint8Array(n * 3);
    atlas.fill(102, 0, n);
    atlas.fill(4 * 32 + 28, n, n * 2);
    for (let i = 0; i < n; i++) atlas[n * 2 + i] = i % width < 16 ? 1 : 2;
    const { points } = scatter(width, height, new Uint8ClampedArray(4 * n), atlas);
    const sources = new Set<number>();
    for (let i = 0; i < points.length; i += 4) {
      const flags = (points[i + 3]! >>> 8) & 255;
      if (flags & 128) {
        const x = points[i]! & 65535;
        sources.add(flags & 127);
        expect(flags & 127).toBe(x < 16 ? 2 : 1);
      }
    }
    expect(sources.size).toBe(2);
  });

  it('rejects dimensions that cannot be represented by packed coordinates', () => {
    for (const [w, h] of [
      [0, 0],
      [-1, -1],
      [0.5, 2],
      [1, 65537],
      [65537, 1],
    ] as const) {
      const n = w * h;
      expect(() => scatter(w, h, new Uint8ClampedArray(4 * n), new Uint8Array(2 * n))).toThrow();
    }
  });

  it('keeps reflected water underneath a bank even when its depth estimate crosses the bank', () => {
    const width = 16,
      height = 8,
      n = width * height;
    const atlas = new Uint8Array(2 * n);
    const colors = new Uint8ClampedArray(4 * n);
    for (let i = 0; i < n; i++) {
      const water = i % width < 8;
      atlas[i] = water ? 100 : 98;
      atlas[n + i] = water ? 32 + 28 : 0;
      colors.set(water ? [32, 65, 98, 255] : [233, 219, 190, 255], 4 * i);
    }
    const { points } = scatter(width, height, colors, atlas);
    const bank = [];
    for (let i = 0; i < points.length; i += 4) {
      if (points[i] === ((4 << 16) | 8))
        bank.push([points[i + 1]! & 255, points[i + 1]! >>> 24, points[i + 3]! & 255]);
    }
    expect(bank).toEqual([
      [32, 98, 60],
      [233, 98, 0],
    ]);
  });

  it('composites the entire underpainting before its corresponding front samples', () => {
    const { width, height } = original;
    const n = width * height;
    const atlas = decodeRelief(
      inflateSync(readFileSync('public' + asset(original, 'relief.bin'))),
      original.width,
      original.height,
      3,
    );
    const { points } = scatter(width, height, new Uint8ClampedArray(4 * n), atlas);
    let last = -1,
      visible = 0,
      inverted = 0;
    for (let j = 0; j < points.length; j += 4) {
      const xy = points[j]!,
        i = (xy >>> 16) * width + (xy & 65535);
      const depth = points[j + 1]! >>> 24,
        under = (points[j + 3]! >>> 15) & 1;
      const key = depth * 2 + 1 - under;
      if (key < last || depth > atlas[i]!) inverted++;
      if (!under) visible++;
      last = key;
    }
    expect(visible).toBe(n);
    expect(inverted).toBe(0);
  });

  it('extends a diagonal silhouette across the combined horizontal and vertical disparity', () => {
    const width = 1024,
      height = 512,
      n = width * height;
    const atlas = new Uint8Array(2 * n);
    const colors = new Uint8ClampedArray(4 * n);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) atlas[y * width + x] = x + y < 720 ? 45 : 250;
    const { points } = scatter(width, height, colors, atlas);
    const gap =
      (maxTravel.x + (maxTravel.y * height) / 1024) *
      (inverseDistance(250 / 255) - inverseDistance(45 / 255));
    const reach = 2 * Math.floor(gap / 2);
    const xy = (220 << 16) | (500 + reach);
    let filled = false;
    for (let j = 0; j < points.length; j += 4)
      if (points[j] === xy && points[j + 3]! & 0x8000 && points[j + 1]! >>> 24 === 45)
        filled = true;
    expect(filled).toBe(true);
  });

  it('retains both background surfaces where their parallax overlaps behind a narrow post', () => {
    const w = 1024,
      h = 48,
      n = w * h;
    const atlas = new Uint8Array(2 * n);
    const colors = new Uint8ClampedArray(4 * n);
    for (let i = 0; i < n; i++) {
      const x = i % w;
      atlas[i] = x < 440 ? 10 : x < 473 ? 250 : 118;
      colors[4 * i + (x < 440 ? 2 : x < 473 ? 0 : 1)] = 255;
    }
    const { points } = scatter(w, h, colors, atlas);
    const ray = [];
    for (let i = 0; i < points.length; i += 4) {
      if (points[i] !== ((24 << 16) | 460)) continue;
      const rgba = points[i + 1]!,
        hidden = (points[i + 3]! & 0x8000) !== 0;
      ray.push([rgba >>> 24, rgba & 0xffffff, hidden, hidden && points[i + 2]! >>> 31 === 1]);
    }
    expect(ray).toEqual([
      [10, 0xff0000, true, false],
      [118, 0x00ff00, true, true],
      [250, 0x0000ff, false, false],
    ]);
  });

  it('sorts by inverse depth and continues background colour behind a hard edge', () => {
    const w = 24,
      h = 8,
      n = w * h;
    const atlas = new Uint8Array(n * 2),
      colors = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const near = i % w >= 10;
      atlas[i] = near ? 205 : 20;
      atlas[n + i] = near ? 0 : 3 * 32 + 31;
      colors.set(near ? [235, 12, 46, 255] : [23, 51, 89, 255], 4 * i);
    }
    const { count, points } = scatter(w, h, colors, atlas);
    expect(count).toBeGreaterThan(n);
    expect(points.byteLength).toBe(count * 16);
    let last = 0,
      primary = 0;
    for (let i = 0; i < count; i++) {
      const z = points[i * 4 + 1]! >>> 24;
      expect(z).toBeGreaterThanOrEqual(last);
      last = z;
      const hidden = (points[i * 4 + 3]! >>> 8) & 255;
      if (!hidden) {
        primary++;
        continue;
      }
      expect(points[i * 4]! & 65535).toBeGreaterThanOrEqual(10);
      expect(z).toBe(20);
      expect(points[i * 4 + 1]! & 255).toBe(23);
      expect(points[i * 4 + 3]! & 255).toBe(3 * 32 + 31);
    }
    expect(primary).toBe(n);
    expect(samplingGrid(w, h, n / 4)).toEqual({ width: w / 2, height: h / 2 });
    expect(() => scatter(w, h, colors, atlas.subarray(1))).toThrow();
    expect(() => samplingGrid(w, h, 0)).toThrow();
  });
});

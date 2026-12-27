import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { asset, collection, findPaintings } from '@scenes/three-tableaux/catalog';
import {
  decodeRelief,
  hiddenBit,
  Medium,
  mediumOf,
  motionByte,
  strengthMask,
} from '@scenes/three-tableaux/splats/relief';
import { scatter } from '@scenes/three-tableaux/splats/pigment';
import { jointAt, headingBias } from '@scenes/three-tableaux/works/a-bend-in-june/roots';
import { drift, petal } from '@scenes/three-tableaux/works/a-bend-in-june/drift';
import { koiPose } from '@scenes/three-tableaux/works/a-bend-in-june/shoal';
import { butterflyPose, flights } from '@scenes/three-tableaux/works/a-bend-in-june/butterflies';
import {
  makeWind,
  motionStep,
  pressure,
  windSize,
} from '@scenes/three-tableaux/works/a-bend-in-june/wind';

const work = collection.find((p) => p.id === 'a-bend-in-june')!;
const area = work.width * work.height;
const atlas = decodeRelief(
  inflateSync(readFileSync('public' + asset(work, 'relief.bin'))),
  work.width,
  work.height,
  3,
);
const mark = (x: number, y: number) => {
  const i = Math.floor(y) * work.width + Math.floor(x);
  const traits = atlas[i + area]!,
    group = atlas[i + area * 2]!;
  const kind = mediumOf(traits);
  return {
    kind,
    group,
    strength: traits & strengthMask,
    joint: kind === Medium.stroke ? jointAt(x, y, group, traits & strengthMask) : undefined,
  };
};

describe('A Bend in June', () => {
  it('opens the same print by number, title and subject', () => {
    for (const q of ['#2', '六月溪畔', 'irises pixel splats', '锦鲤', 'koi']) {
      expect(findPaintings(collection, q, 'curated')).toContain(work);
    }
  });

  it('keeps the sitter, shadow and sand out of the wind and current', () => {
    for (const [x, y] of [
      [514, 777],
      [505, 807],
      [554, 830],
    ] as const)
      expect(mark(x, y)).toMatchObject({ kind: Medium.subject, strength: 0 });
    for (const [x, y] of [
      [470, 810],
      [464, 830],
      [440, 873],
    ] as const)
      expect(mark(x, y)).toMatchObject({ kind: Medium.still, strength: 0 });
    expect(mark(822, 700).kind).toBe(Medium.pad);
    expect(mark(320, 410).group).toBeLessThan(headingBias);
    expect(mark(640, 840).group).toBeGreaterThan(headingBias);
    expect(mark(301, 650).strength).toBeLessThan(mark(320, 410).strength);
  });

  it('shares one pivot across the iris, with independent joints on adjacent flowers and grass', () => {
    const root = mark(950, 898).joint;
    expect(root?.flower).toBe(true);
    expect(root!.y).toBeGreaterThan(898);
    for (const [x, y] of [
      [953, 899],
      [949, 903],
      [951, 896],
    ] as const)
      expect(mark(x, y).joint).toEqual(root);
    expect(mark(778, 940).joint).not.toEqual(root);
    expect(mark(120, 749).joint?.flower).toBe(false);
    expect(mark(164, 740).joint).not.toEqual(mark(120, 749).joint);
  });

  it('paints a stationary support under short marks, even within the same depth bin', () => {
    const w = 7,
      n = w * w,
      center = 3 * w + 3;
    const planes = new Uint8Array(3 * n);
    planes.fill(120, 0, n);
    planes.fill(motionByte(Medium.foliage, 0), n, 2 * n);
    planes[n + center] = motionByte(Medium.stroke, 1 / strengthMask);
    const { points } = scatter(w, w, new Uint8ClampedArray(n * 4), planes);
    const layers = [];
    for (let i = 0; i < points.length; i += 4) {
      if (points[i] !== ((3 << 16) | 3)) continue;
      const data = points[i + 3]!;
      layers.push([mediumOf(data & 255), Boolean(data & (hiddenBit << 8))]);
    }
    expect(layers).toEqual([
      [Medium.foliage, true],
      [Medium.stroke, false],
    ]);
  });

  it('sends a gust across the banks in order, with local and short-lived interaction', () => {
    const force = (x: number, t: number) => pressure(x, 620, t, []);
    expect(force(119, 0.6)).toBeGreaterThan(force(730, 0.6) + 0.5);
    expect(force(730, 2.4)).toBeGreaterThan(force(119, 2.4) + 0.3);
    const hit = [119, 620, 1.8, 1];
    expect(pressure(119, 620, 2, hit)).toBeGreaterThan(force(119, 2) + 0.6);
    expect(pressure(730, 620, 2, hit)).toEqual(force(730, 2));
    expect(pressure(119, 620, 1.7, hit)).toEqual(force(119, 1.7));
    expect(pressure(119, 620, 4.2, hit)).toEqual(force(119, 4.2));
  });

  it('samples the future wind for Motion with the same delay and recoil used for the print', () => {
    const field = makeWind(),
      offset = windSize * windSize * 4;
    const hits = [119, 620, 1.8, 1];
    field.write(2, hits, true);
    const second = field.pixels.slice(offset);
    field.write(2 + motionStep, hits, false);
    expect(second.every((v, i) => v === field.pixels[i])).toBe(true);
    expect(second[0]).not.toEqual(second[1]);
  });

  it('sets the petal down on water and carries it around the bend without crossing the bank', () => {
    function path(time: number) {
      const marks: number[][] = [];
      drift(time, 0, [], (x, y, z) => marks.push([x, y, z]));
      return marks[1]!;
    }
    for (const t of [petal.at, petal.at + petal.period]) {
      const [x, y] = path(t);
      expect(x).toBeCloseTo(petal.x);
      expect(y).toBeCloseTo(petal.y);
      for (let i = 1; i <= 88; i++) {
        const [a, b] = path(t + i / 12);
        expect(b).toBeGreaterThan(petal.y);
        expect(mark(a!, b!).kind).toBe(Medium.water);
      }
    }
  });

  it('keeps the koi swimming head first around the bend and inside the channel', () => {
    let outside = 0,
      visible = 0,
      leastAdvance = Infinity;
    for (let tick = 0; tick < 30 * 30; tick++) {
      for (let i = 0; i < 3; i++) {
        const { x, y, yaw, visibility } = koiPose(tick / 30, i, []);
        if (!Number.isFinite(x + y + yaw + visibility)) throw new Error('Invalid fish pose');
        if (visibility <= 0.1) continue;
        const { kind } = mark(x, y);
        if (kind !== Medium.water && kind !== Medium.pad) outside++;
        const next = koiPose((tick + 1) / 30, i, []);
        const advance = (next.x - x) * Math.cos(yaw) + (next.y - y) * Math.sin(yaw);
        leastAdvance = Math.min(leastAdvance, advance);
        visible++;
      }
    }
    expect(visible).toBeGreaterThan(0);
    expect(outside).toBe(0);
    expect(leastAdvance).toBeGreaterThan(0);
  });

  it('startles a nearby koi and lets it return to its path', () => {
    const { x, y } = koiPose(0, 0, []);
    const hit = [x - 16, y, 0, 1];
    expect(koiPose(0, 0, hit)).toEqual(koiPose(0, 0, []));
    expect(koiPose(0.32, 0, hit).x).toBeGreaterThan(koiPose(0.32, 0, []).x + 10);
    expect(koiPose(2, 0, hit)).toEqual(koiPose(2, 0, []));
    expect(koiPose(0.32, 0, [295, 449, 0, 1]).x).toBeCloseTo(koiPose(0.32, 0, []).x, 3);
  });

  it('lands both butterflies on the actual moving iris pivots, including in the next motion sample', () => {
    const field = makeWind();
    for (const flight of flights) {
      const [x, y] = flight.bloom,
        [rx, ry] = flight.root;
      expect(mark(x, y).joint).toEqual({ x: rx, y: ry, flower: true });
      const time = flight.period - flight.offset + 0.5;
      field.write(time, [rx, ry, time - 0.24, 1], true);
      for (const row of [0, 1] as const) {
        const pose = butterflyPose(time, row, field.pixels, flight);
        const cell =
          Math.floor((rx * windSize) / 1024) +
          (Math.floor((ry * windSize) / 1024) + row * windSize) * windSize;
        const a = field.pixels[4 * cell + 2]!;
        expect(pose.perched).toBe(1);
        expect(pose.x).toBeCloseTo(rx + (x - rx) * Math.cos(a) - (y - ry) * Math.sin(a));
        expect(pose.y + 2.4).toBeCloseTo(ry + (x - rx) * Math.sin(a) + (y - ry) * Math.cos(a));
      }
    }
  });

  it('keeps airborne marks clear of the sitter and pairs their motion samples through wraps', () => {
    let clearance = Infinity;
    for (let i = 0; i < 500; i++) {
      const count = [0, 0];
      for (const row of [0, 1] as const) {
        drift(i / 10, row, [], (x, y, z, _color, w, h, _angle, alpha = 1) => {
          if (!Number.isFinite(x + y + z + w + h + alpha) || w <= 0 || h <= 0)
            throw new Error('Invalid mark');
          if (alpha > 0.2) clearance = Math.min(clearance, Math.hypot(x - 517, y - 804));
          count[row] = count[row]! + 1;
        });
      }
      if (count[0] !== count[1]) throw new Error('Mismatched motion samples');
    }
    expect(clearance).toBeGreaterThan(38);
  });
});

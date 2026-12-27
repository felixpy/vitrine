import { decodeRelief } from '@scenes/three-tableaux/splats/relief';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { NodeMaterial } from 'three/webgpu';
import { miniatures } from '@scenes/three-tableaux/works/where-heaven-rests/miniatures';
import {
  asset,
  collection,
  findPaintings,
  windowRows,
  type Painting,
} from '@scenes/three-tableaux/catalog';
import { crowns, daisies, flowerBase } from '@scenes/three-tableaux/works/where-heaven-rests/grove';
import {
  writeWind,
  windWidth,
  windAt,
  windPeriod,
} from '@scenes/three-tableaux/works/where-heaven-rests/wind';
import {
  visitor,
  drawLeaf,
  gesture,
  fallingLeaves,
  nearestLeaf,
  shed,
} from '@scenes/three-tableaux/works/where-heaven-rests/little-stage';
import {
  butterfly,
  flight,
  meadow,
  meadowFlight,
  meadowButterfly,
} from '@scenes/three-tableaux/works/where-heaven-rests/wings';
import { inverseDistance } from '@scenes/three-tableaux/splats/view';
import { wingRadii } from '@scenes/three-tableaux/splats/wing-ink';
import { windfall } from '@scenes/three-tableaux/works/where-heaven-rests/windfall';

const original = collection.find((p) => p.id === 'where-heaven-rests')!;
const works: Painting[] = Array.from({ length: 500 }, (_, id) => ({
  ...original,
  title: 'Étude ' + (id + 1),
  id: 'work-' + (id + 1),
  tags: id % 2 === 0 ? ['lilies', '水池'] : ['cliff'],
  year: 2020 + (id % 7),
}));

describe('Tableaux catalogue', () => {
  it('uses stable numbers and filters the whole collection before windowing', () => {
    const saved = new Set(['work-1', 'work-7', 'work-500']);
    expect(findPaintings(works, '#500', 'newest', saved)).toEqual([works[499]]);
    expect(findPaintings(works, '  etude   水池  ', 'newest', saved)).toEqual([works[6], works[0]]);
    expect(findPaintings(works, 'CLIFF', 'curated')).toHaveLength(250);
    expect(findPaintings(works, '#0', 'curated')).toEqual([]);
    expect(findPaintings(works, '', 'title', saved)).toEqual([works[0], works[6], works[499]]);
    expect(findPaintings(works, '2020', 'curated', saved)).toEqual([works[0]]);
    expect(works[0]?.id).toBe('work-1');
  });

  it.each([0, 1, 200, 499, 500])(
    'keeps visible rows complete for %i prints across layout changes',
    (count) => {
      for (const [columns, pitch, height] of [
        [2, 185, 662],
        [4, 248, 690],
        [3, 222, 293],
      ] as const) {
        const full = Math.ceil(count / columns) * pitch;
        for (const top of [-60, 0, 166, 3112, full - height, full + 500]) {
          const segment = windowRows(count, columns, pitch, top, height);
          const at = Math.max(0, Math.min(top, full - height));
          expect(segment.start).toBeLessThanOrEqual(Math.floor(at / pitch) * columns);
          expect(segment.end).toBeGreaterThanOrEqual(
            Math.min(count, Math.ceil((at + height) / pitch) * columns),
          );
          expect(segment.end).toBeLessThanOrEqual(count);
          expect(segment.end - segment.start).toBeLessThanOrEqual(
            columns * (Math.ceil(height / pitch) + 4),
          );
          expect(segment.offset).toBe((segment.start / columns) * pitch);
          expect(segment.height).toBe(full);
        }
      }
    },
  );

  it('pairs each print with its full-resolution fallback and an independent loader', () => {
    expect(new Set(collection.map((p) => p.id)).size).toBe(collection.length);
    for (const p of collection) {
      const load = (file: Parameters<typeof asset>[1]) => readFileSync('public' + asset(p, file));
      const png = load('painting.png');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([p.width, p.height]);
      expect(load('print.webp').toString('ascii', 8, 12)).toBe('WEBP');
      expect(typeof p.load).toBe('function');
    }
  });
});

describe('The garden in motion', () => {
  it('moves each articulated crown and flower relative to a shared travelling gust', () => {
    const field = new Float32Array(windWidth * 3 * 4);
    const future = field.slice();
    const at = 1.38;
    writeWind(field, at, true);
    writeWind(future, at + 1 / 12, false);
    expect(windAt(0.68, 946, 938)).toBeGreaterThan(windAt(0.68, 130, 938));
    expect(crowns.length).toBeLessThan(flowerBase);
    expect(flowerBase + daisies.length).toBeLessThan(windWidth);
    const branches = crowns.map((_, i) => i + 1);
    const flowers = daisies.map((_, i) => i + flowerBase);
    const groups = branches.concat(flowers);
    const atlas = decodeRelief(
      inflateSync(readFileSync('public' + asset(original, 'relief.bin'))),
      original.width,
      original.height,
      3,
    );
    const ids = new Set(atlas.subarray(2 * original.width * original.height));
    for (const id of groups) {
      expect(ids.has(id)).toBe(true);
      const j = (id + windWidth) * 4;
      expect(field.slice(j, j + 4)).toEqual(future.slice(4 * id, 4 * id + 4));
    }
    expect(new Set(groups.map((id) => field[id * 4])).size).toBe(groups.length);
    const before = field.slice();
    writeWind(field, 83, true);
    writeWind(field, at, true);
    expect(field).toEqual(before);
  });

  it('keeps the canopy moving through lulls between gusts', () => {
    const field = new Float32Array(windWidth * 3 * 4);
    const next = field.slice();
    let quietest = Infinity;
    for (let t = 0; t < windPeriod; t += 0.25) {
      writeWind(field, t, false);
      writeWind(next, t + 0.32, false);
      let travel = 0;
      for (let id = 1; id <= crowns.length; id++) {
        const i = 4 * id;
        travel += Math.hypot(next[i]! - field[i]!, next[i + 1]! - field[i + 1]!);
      }
      quietest = Math.min(quietest, travel / crowns.length);
    }
    expect(quietest).toBeGreaterThan(0.5);
  });

  it('anchors the shoes, keeps the visitor on the bank, and lets the hand linger', () => {
    const body = [{ x: 512.5, y: 940.5, color: 0x140d09 }];
    const land = { x: 840, y: 979 };
    for (const t of [0, 2.8, 4.53, 5.07, 5.66, 6.68, 7.94, 12, 29.4, 232.93]) {
      let shoe: number[] | undefined;
      const pose = visitor(t, body, (x, y) => {
        shoe ??= [x, y];
      });
      expect(shoe).toEqual([512.5, 940.5]);
      const guest = flight(t, pose.finger, land, true);
      if (t % 24 >= 4.53 && t % 24 <= 6.68) {
        expect(guest.palm).toBe(1);
        expect(guest.x).toBeCloseTo(pose.finger.x, 6);
        expect(guest.y + guest.size).toBeCloseTo(pose.finger.y, 6);
        const palm = Math.hypot(pose.finger.x - pose.cuff.x, pose.finger.y - pose.cuff.y);
        const span = 2 * wingRadii[1] * guest.size;
        expect(span).toBeGreaterThan(palm * 0.85);
        expect(span).toBeLessThan(palm * 1.35);
      }
    }
    const held = gesture(7.94);
    expect(held.reach).toBe(1);
    expect(flight(7.94, held.finger, land, true).palm).toBe(0);
    expect(gesture(12).reach).toBe(0);
    const bloom = { x: 837.4, y: 979.32 };
    const resting = flight(16, gesture(16).finger, bloom, true);
    expect(resting.x).toEqual(bloom.x);
    expect(resting.y + resting.size).toBeCloseTo(bloom.y, 6);
  });

  it('keeps the flyby continuous across the loop and settles at the depth of the hand', () => {
    const at = (t: number) => flight(t, gesture(t).finger, { x: 840, y: 979 }, true);
    const before = at(24 - 0.001),
      after = at(24 + 0.001);
    expect(Math.hypot(before.x - after.x, before.y - after.y)).toBeLessThan(1);
    expect(before.depth).toBeCloseTo(after.depth, 4);
    expect(before.depth).toBeGreaterThan(at(1.5).depth);
    expect(at(1.5).depth).toBeGreaterThan(at(5).depth);
    expect(at(5).depth).toBeCloseTo(0.785, 3);
    expect(at(5).palm).toBe(1);
  });

  it('projects the same physical wing and leaf lengths at different distances', () => {
    const land = { x: 840, y: 979 };
    const leafLength = (depth: number) => {
      const samples: number[] = [];
      drawLeaf((x) => samples.push(x), {
        x: 0,
        y: 0,
        depth,
        length: 3,
        angle: 0,
        face: 1,
        tint: 0xb47238,
        alpha: 1,
        light: 1,
      });
      return Math.max(...samples) - Math.min(...samples);
    };
    const resting = flight(5, gesture(5).finger, land, true);
    for (const t of [0, 1.7, 5, 8.3, 10.28, 16]) {
      for (const near of [true, false]) {
        const guest = flight(t, gesture(t).finger, land, near);
        const ratio = inverseDistance(guest.depth) / inverseDistance(resting.depth);
        expect(guest.size / resting.size).toBeCloseTo(ratio, 6);
        expect(leafLength(guest.depth) / leafLength(resting.depth)).toBeCloseTo(ratio, 6);
      }
    }
    expect(leafLength(0.26)).toBeLessThan(leafLength(0.78));
    expect(leafLength(0.78)).toBeLessThan(leafLength(1.9));
  });

  it('keeps butterflies on both banks at the same physical scale as the one on the hand', () => {
    const resting = flight(5, gesture(5).finger, { x: 840, y: 979 }, true);
    const scale = resting.size / inverseDistance(resting.depth);
    const banks = new Set<number>();
    for (const route of meadow) {
      const side = Math.sign(route.x - 512);
      banks.add(side);
      let previous = meadowFlight(0, route);
      let clearance = Infinity;
      let worstTurn = 0;
      let sizeError = 0;
      for (let i = 1; i <= windPeriod * 30; i++) {
        const pose = meadowFlight(i / 30, route);
        clearance = Math.min(clearance, (pose.x - 512) * side);
        worstTurn = Math.max(worstTurn, 1 - Math.cos(pose.yaw - previous.yaw));
        sizeError = Math.max(sizeError, Math.abs(pose.size / inverseDistance(pose.depth) - scale));
        previous = pose;
      }
      expect(clearance).toBeGreaterThan(0);
      expect(worstTurn).toBeLessThan(1);
      expect(sizeError).toBeCloseTo(0, 6);
    }
    expect(banks).toEqual(new Set([-1, 1]));
  });

  it('keeps leaves in flight without crowding the foreground or obscuring the hand', () => {
    let maximum = 0;
    let minimum = Infinity;
    for (let i = 0; i < windPeriod * 12; i++) {
      const close = new Set<number>();
      const airborne = new Set<number>();
      let obscured = false;
      windfall(i / 12, (x, y, z, _color, _w, _h, _r, a = 1) => {
        if (a < 0.1 || x < 0 || x >= 1024) return;
        if (z > 2.7) close.add(z);
        if (a > 0.55 && z > 1.2 && x > 34 && x < 990 && y > 26 && y < 980) airborne.add(z);
        if (x > 500 && x < 540 && y > 890 && y < 945) obscured = true;
      });
      maximum = Math.max(maximum, close.size);
      minimum = Math.min(minimum, airborne.size);
      expect(obscured).toBe(false);
    }
    expect(minimum).toBeGreaterThan(1);
    expect(maximum).toBeGreaterThan(0);
    expect(maximum).toBeLessThanOrEqual(2);
  });

  it('keeps both motion samples aligned when a larger subject outgrows the initial buffer', () => {
    const material = new NodeMaterial();
    const wind = new Float32Array(windWidth * 3 * 4);
    const body = new Uint32Array(5000 * 2);
    for (let i = 0; i < body.length; i += 2) {
      body[i] = (918 << 16) | 512;
      body[i + 1] = 0xc8341a8c;
    }
    const batch = miniatures(material, body);
    const initial = batch.mesh.geometry;
    writeWind(wind, 1.35, true);
    batch.update(1.35, 4, wind);
    const geom = batch.mesh.geometry;
    expect(geom).not.toBe(initial);
    expect(geom.instanceCount).toBeGreaterThan(body.length / 2);
    for (const name of ['atPigment', 'shapePigment', 'colorPigment']) {
      const attribute = geom.getAttribute(name);
      expect(attribute.count).toBeGreaterThanOrEqual(geom.instanceCount);
      if (!('updateRanges' in attribute)) throw new Error('Expected a standalone dab buffer');
      expect(attribute.updateRanges).toEqual([{ start: 0, count: geom.instanceCount * 4 }]);
      expect(attribute.array.every(Number.isFinite)).toBe(true);
    }
    batch.update(1.35, 0, wind);
    expect(batch.mesh.geometry).toBe(geom);
    batch.update(1.35, 1, wind);
    expect(batch.mesh.visible).toBe(false);
    geom.dispose();
    material.dispose();
  });

  it('tracks the same wing marks when a butterfly turns between motion samples', () => {
    const sample = (t: number, order?: -1 | 1) => {
      const marks: number[][] = [];
      const first = butterfly(
        t,
        gesture(t).finger,
        { x: 840, y: 979 },
        true,
        (x, y) => marks.push([x, y]),
        order,
      );
      return { first, marks };
    };
    const at = 1.35;
    const current = sample(at);
    const next = sample(at + 1 / 12);
    expect(next.first).not.toBe(current.first);
    const paired = sample(at + 1 / 12, current.first);
    expect(paired.first).toBe(current.first);
    expect(paired.marks[0]).not.toEqual(next.marks[0]);
    const material = new NodeMaterial();
    const batch = miniatures(material, new Uint32Array());
    const wind = new Float32Array(windWidth * 3 * 4);
    writeWind(wind, at, true);
    batch.update(at, 4, wind);
    const geom = batch.mesh.geometry;
    const styles = geom.getAttribute('shapePigment');
    const slot = geom.instanceCount - current.marks.length;
    const start = current.marks[0]!,
      end = paired.marks[0]!;
    expect(styles.getZ(slot)).toBeCloseTo((end[0]! - start[0]!) * 12, 2);
    expect(styles.getW(slot)).toBeCloseTo((end[1]! - start[1]!) * 12, 2);
    geom.dispose();
    material.dispose();
  });

  it('samples the same airborne brush marks on both sides of a velocity difference', () => {
    const pose = (t: number, frameTime = t) => {
      let count = 0,
        visible = 0;
      const stamp = (
        x: number,
        y: number,
        z: number,
        _color: number,
        w: number,
        h: number,
        _angle = 0,
        alpha = 1,
      ) => {
        if (
          !Number.isFinite(x + y + z + w + h + alpha) ||
          w <= 0 ||
          h <= 0 ||
          alpha < 0 ||
          alpha > 1
        )
          throw new Error('Invalid projected mark');
        count++;
        if (alpha > 0.05) visible++;
      };
      windfall(t, stamp, frameTime);
      const leaves = visible;
      for (const near of [false, true])
        butterfly(t, gesture(t).finger, { x: 840, y: 979 }, near, stamp);
      for (const route of meadow) meadowButterfly(t, route, stamp);
      return { count, leaves };
    };
    const calm = pose(7.8);
    const burst = pose(2.2);
    expect(burst.leaves).toBeGreaterThan(calm.leaves);
    for (const t of [0, 0.8, 3.5, 5.6, 8.31, 16.9, 23.97, 37.05, 113.41]) {
      expect(pose(t + 1 / 12, t).count).toBe(pose(t).count);
    }
  });

  it('generates a ripple at each leaf contact, never before, including across the time wrap', () => {
    const n = original.width * original.height;
    const atlas = decodeRelief(
      inflateSync(readFileSync('public' + asset(original, 'relief.bin'))),
      original.width,
      original.height,
      3,
    );
    for (const leaf of shed) {
      const t = 39 + leaf.at;
      const i = leaf.intoY * original.width + leaf.intoX;
      expect(atlas[n + i]! >> 5).toBe(1);
      expect(nearestLeaf(t - 0.01)).toBeUndefined();
      const landing = nearestLeaf(t + 0.01)!;
      expect(landing.at).toBeCloseTo(t, 6);
      expect(landing.x).toBe(leaf.intoX);
      expect(landing.y).toBe(leaf.intoY);
      const dabs: number[][] = [];
      fallingLeaves(t, (x, y, z, _, _w, _h, _a, opacity = 1) => {
        if (opacity > 0.98) dabs.push([x, y, z]);
      });
      expect(dabs.some(([x, y]) => Math.hypot(x! - landing.x, y! - landing.y) < 0.001)).toBe(true);
    }
  });
});

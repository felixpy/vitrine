import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DisposableBag } from '@engine/core/disposable';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { frameView, shots } from '@scenes/three-jade-capital/framing';
import { solidCity } from './jade-capital-geometry';
import { placeCapital } from '@scenes/three-jade-capital/sites';
import { buildCapital } from '@scenes/three-jade-capital/capital';
import { pineSites } from '@scenes/three-jade-capital/pine-sites';
import {
  arcadeStart,
  axisPoint,
  bridgeDeck,
  waterCourt,
  wingStep,
  wingCenter,
  linkPoint,
  upperLength,
  wingEdge,
  wings,
  galleryY,
  riseLength,
  riseSteps,
  riseLanding,
  riseTread,
  rises,
  arcadeBays,
  bayLength,
  bridgePoint,
  bridgeWidth,
  depthScale,
  districts,
  flightLength,
  galleryDepth,
  galleryLocal,
  galleryPoint,
  galleryTurn,
  halfLanding,
  prows,
  tread,
  inCloudValley,
  lunarTurn,
  makePlan,
  precinctRadius,
  routes,
  stairFoot,
  stairHead,
  stairLength,
  stairPoint,
  steps as stepCount,
  stepHeight,
  stoneGrade,
  terraceYaw,
  landingDepth,
  type Hall,
  type Point,
} from '@scenes/three-jade-capital/layout';
import { readShade } from '@scenes/three-jade-capital/shade';
import { coverRoof } from '@scenes/three-jade-capital/roof-tiles';
import { Masonry, surface } from '@scenes/three-jade-capital/masonry';
import { parts, part, levelsFor, type Part } from '@scenes/three-jade-capital/parts';
import {
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector3,
} from 'three/webgpu';
import { expect, it } from 'vitest';

function inspectRoutes(solids: ReturnType<typeof solidCity>) {
  const center = new Vector3();
  const faults: Record<string, { at: number; point: Point; type: string; failures: number }> = {};
  function probe(id: string, step: number, p: Point) {
    const [x, y, z] = p;
    solids.near(center.fromArray(p));
    const missing = !solids.blocked(x, y, z, 0.069);
    // Allow the lead foot to clear the next riser while the body passes above it.
    const collision =
      solids.blocked(x, y + 0.32, z, 0.117) ||
      solids.blocked(x, y + 0.55, z, 0.349) ||
      solids.blocked(x, y + 1.109, z, 0.349) ||
      solids.blocked(x, y + 1.665, z, 0.273);
    if (!missing && !collision) return;
    const error = (faults[id] ??= {
      at: step,
      point: p,
      type: missing ? 'missing deck' : 'obstructed',
      failures: 0,
    });
    error.failures++;
  }
  function walk(id: string, p: Point, q: Point) {
    const steps = Math.ceil(center.fromArray(p).distanceTo(new Vector3(...q)) / 0.243);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      probe(id, i, [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])]);
    }
  }
  for (const { foot, scale } of pineSites) {
    const [x, y, z] = foot;
    solids.near(center.fromArray(foot));
    // The whole root flare and lower trunk must clear the masonry beyond the rim.
    for (const h of [-3, 0, 2, 4]) {
      expect(solids.blocked(x, y + h * scale, z, 2.65 * scale)).toBe(false);
    }
  }
  const { canal, channel, reception } = waterCourt;
  const south = canal - channel / 2,
    north = canal + channel / 2;
  walk('outer court', axisPoint(0, reception - 4), axisPoint(0, south));
  walk('southern bank', axisPoint(-55, south - 6), axisPoint(55, south - 6));
  walk('northern bank', axisPoint(-55, north + 8), axisPoint(55, north + 8));
  for (const x of waterCourt.bridges) {
    for (let i = 0; i <= 220; i++) probe('stone bridge ' + x, i, bridgeDeck(x, i / 220));
    walk('south ' + x, axisPoint(x, south - 6), axisPoint(x, south));
    walk('north ' + x, axisPoint(x, north), axisPoint(x, north + 8));
    if (Math.abs(x) <= 27) walk('gate ' + x, axisPoint(x, north + 8), axisPoint(x, -44));
  }
  for (const k of [-1, 1]) {
    const x = k * (waterCourt.half - 7.5);
    walk('sluice ' + k, axisPoint(x, south - 1), axisPoint(x, north + 1));
  }
  walk('inner court', axisPoint(-27, -43.5), axisPoint(27, -43.5));
  for (const x of [-5, 5]) {
    walk('stair foot ' + x, axisPoint(x, -43.5), axisPoint(x, halfLanding - 0.1));
    walk(
      'stair crest ' + x,
      axisPoint(x, stairLength - halfLanding + 0.1, stairHead[1]),
      axisPoint(x, stairLength + 58, stairHead[1]),
    );
  }
  const threshold = axisPoint(0, stairLength + landingDepth, stairHead[1]);
  walk('upper terrace', stairHead, threshold);
  walk('open doors', threshold, axisPoint(0, stairLength + landingDepth + 204, stairHead[1]));
  for (let i = 0; i <= 2912; i++)
    probe('gallery', i, galleryPoint(wings[0].along + i * 0.25, galleryDepth * 0.5));
  for (const wing of wings) {
    const { sign, mouth, steps } = wing;
    const at = (x: number, z: number) => axisPoint(sign * x, z, galleryY);
    const x = wingEdge + upperLength * 0.5;
    const middle = wingCenter(wing);
    walk('balcony ' + sign, linkPoint(wing, 0), linkPoint(wing, 14));
    walk('apron ' + sign, linkPoint(wing, 14), at(wingEdge, mouth));
    walk('through gate ' + sign, at(wingEdge, mouth), at(x, mouth));
    walk('garden ' + sign, at(x, mouth), at(x, steps));
    walk('hall ' + sign, at(x, middle), at(wingEdge + upperLength + 9, middle));
    walk('stair portal ' + sign, at(x, steps), at(wingEdge, steps));
    for (let n = 0; n < rises; n++) {
      for (let i = 0; i < riseSteps; i++) {
        const d = riseLength * n + riseLanding + riseTread * (i + 0.5);
        probe('side steps ' + sign, n * riseSteps + i, wingStep(wing, d));
      }
      for (const d of [0, riseLength - riseLanding * 0.5])
        probe('side landing ' + sign, n, wingStep(wing, riseLength * n + d));
    }
    walk('side gate ' + sign, axisPoint(sign * waterCourt.half, steps), axisPoint(0, steps));
  }
  for (const [i, route] of routes.entries()) {
    const a = bridgePoint(route, 0),
      b = bridgePoint(route, route.extent);
    const head = bridgePoint(route, -12),
      tail = bridgePoint(route, route.extent + 12);
    head[1] = a[1];
    tail[1] = b[1];
    walk('start ' + i, head, a);
    walk('avenue ' + i, a, b);
    walk('end ' + i, b, tail);
  }
  const gate = districts[3];
  const at = (x: number, z: number): Point => [
    gate.x + x * gate.span,
    gate.y,
    gate.z + z * gate.span,
  ];
  walk('gate span', at(-0.425, 0), at(0.425, 0));
  for (const k of [-1, 1]) walk('gate entry ' + k, at(0.3 * k, 0.145), at(0.3 * k, 0));
  expect(faults).toEqual({});
}

const plan = makePlan();
function extent(h: Hall, yaw: number) {
  const width = ['throne', 'moon', 'pavilion'].includes(h.form) ? 1.05 : 1;
  const depth =
    h.form === 'moon'
      ? 0.44
      : depthScale[h.form] + (h.form === 'throne' || h.form === 'pavilion' ? 0.07 : 0);
  return (
    (Math.abs(Math.cos(h.yaw - yaw)) * width + Math.abs(Math.sin(h.yaw - yaw)) * depth) *
    h.span *
    0.5
  );
}
function overlap(a: Hall, b: Hall) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > a.span + b.span) return false;
  return [a.yaw, b.yaw, a.yaw + Math.PI / 2, b.yaw + Math.PI / 2].every((yaw) => {
    const distance = Math.abs((a.x - b.x) * Math.cos(yaw) - (a.z - b.z) * Math.sin(yaw));
    return distance < extent(a, yaw) + extent(b, yaw);
  });
}

it('leaves just three accents between the gallery and the upper stairs', () => {
  expect(plan).toEqual(makePlan());
  expect(precinctRadius * 2).toBe(36000);
  expect(districts.map((_, i) => plan.filter((h) => h.precinct === i).length)).toEqual([
    168, 78, 78, 78, 78,
  ]);
  const hall = districts[0];
  const center = axisPoint(
    0,
    stairLength + landingDepth + hall.span * (depthScale.throne + 0.07) * 0.5,
    stairHead[1],
  );
  expect([hall.x, hall.y, hall.z]).toEqual(center);
  const principal = plan.filter((h) => h.precinct === 0 && h.span >= hall.span);
  expect(principal).toMatchObject([
    { form: 'throne', x: hall.x, y: hall.y, z: hall.z, span: hall.span },
  ]);
  const silhouettes = plan.filter(
    (h) => h.z > stairHead[2] && h.z < -500 && inCloudValley(h.x, h.z, h.span),
  );
  expect(silhouettes.map((h) => [Math.sign(h.x), h.form])).toEqual([
    [-1, 'pavilion'],
    [1, 'pavilion'],
    [1, 'watch'],
  ]);
  const clashes = [];
  for (const [i, h] of plan.entries()) {
    expect(Math.hypot(h.x, h.z) + h.span * 0.5).toBeLessThan(precinctRadius);
    for (let j = 0; j < i; j++) if (overlap(h, plan[j]!)) clashes.push([h, plan[j]]);
  }
  expect(clashes).toEqual([]);
});

it('keeps the gallery continuous at the reversal in curvature', () => {
  const low = arcadeStart - bayLength * 0.5,
    high = low + arcadeBays * bayLength;
  for (const s of [low, -14, 0, galleryTurn - 0.01, galleryTurn, galleryTurn + 0.01, high]) {
    for (const lateral of [-2, 0, 7.2, galleryDepth]) {
      const [x, , z] = galleryPoint(s, lateral);
      const { across, along } = galleryLocal(x, z);
      expect(across).toBeCloseTo(lateral, 7);
      expect(along).toBeCloseTo(s, 7);
    }
  }
  expect(stairPoint(0)).toEqual(stairFoot);
  expect(stairPoint(stairLength)).toEqual(stairHead);
  expect(stepHeight * stepCount).toBeCloseTo(223, 8);
});

it('joins both kinds of crossing to a terrace at each end, including rotated precincts', () => {
  expect(routes).toHaveLength(16);
  expect(routes.reduce((total, r) => total + r.count, 0)).toBe(72);
  expect(routes.reduce((total, r) => total + r.extent, 0)).toBeCloseTo(6818.66);
  for (const route of routes) {
    const end = bridgePoint(route, route.extent);
    expect(route.from[1] - end[1]).toBeCloseTo(route.covered ? 0 : route.extent * stoneGrade, 6);
    for (const [x, y, z] of [route.from, end]) {
      const contact = plan.some((h) => {
        if (h.precinct !== route.precinct || Math.abs(y - h.y) > 0.001) return false;
        const dx = Math.abs((x - h.x) * Math.cos(h.yaw) - (z - h.z) * Math.sin(h.yaw));
        const dz = Math.abs((x - h.x) * Math.sin(h.yaw) + (z - h.z) * Math.cos(h.yaw));
        const edge =
          h.form === 'gate' ? 0.425 : h.form === 'watch' || h.form === 'pagoda' ? 0.485 : 0.525;
        const half =
          h.form === 'gate'
            ? 0.145
            : h.form === 'pavilion'
              ? (depthScale.pavilion + 0.07) * 0.5
              : 0.405;
        return (
          (Math.abs(dx - h.span * edge) < 0.01 && dz < 0.01) ||
          (Math.abs(dz - h.span * half) < 0.01 && dx < h.span * edge)
        );
      });
      expect(contact).toBe(true);
    }
  }
});

// Building every detail level and probing the full city can exceed five seconds on shared runners.
it('checks sight lines, step heights and headroom on the lit high-detail meshes', () => {
  const raw = gunzipSync(readFileSync('public/assets/three-jade-capital/shade.bin'));
  const tables = readShade(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const scene = new Scene(),
    disposables = new DisposableBag();
  const camera = new PerspectiveCamera(55, 16 / 9, 0.12, 36000);
  const m = new MeshBasicMaterial();
  const city = buildCapital({ scene, camera, disposables } as ThreeWebGPUContext, m, m, tables);
  const solids = solidCity();
  const geometry = (name: Part) => {
    const mesh = scene.getObjectByName(name + '-' + levelsFor(name).at(-1));
    if (!(mesh instanceof Mesh)) throw new Error('Missing ' + name);
    return mesh.geometry;
  };
  placeCapital(
    (name, sites) => {
      const shape = geometry(name);
      for (const site of sites) solids.add(shape, site.matrix);
    },
    (name) => solids.add(geometry(name), scene.getObjectByName(name + '-2')!.matrix),
  );
  const center = new Vector3();
  function hit(p: Point) {
    solids.near(center.fromArray(p));
    return solids.blocked(...p);
  }
  const below = (p: Point, h: number): Point => [p[0], p[1] - h, p[2]];
  try {
    inspectRoutes(solids);
    const inputs = new Map(tables);
    for (const robe of ['vermilion', 'indigo', 'pearl']) {
      const id = 'robe-' + robe;
      expect(inputs.get(id)?.length).toBe(robe === 'pearl' ? 14514 : 15179);
      inputs.delete(id);
    }
    expect(inputs.size).toBe(parts.flatMap(levelsFor).filter((l) => l > 0).length);
    let bytes = 0;
    for (const mesh of scene.children) {
      if (!(mesh instanceof Mesh)) continue;
      const g = mesh.geometry;
      const entry = mesh.name;
      if (entry && !entry.endsWith('-0')) {
        const mask = inputs.get(entry)!;
        expect(mask.filter((v) => v !== 255).length, entry).toBe(g.getAttribute('position').count);
        expect(
          mask.every((v) => v === 255 || v <= 63),
          entry,
        ).toBe(true);
        inputs.delete(entry);
      }
      bytes += g.index.array.byteLength;
      for (const key of Object.keys(g.attributes)) bytes += g.getAttribute(key).array.byteLength;
    }
    expect(inputs.size).toBe(0);
    expect(bytes).toBeLessThan(100 * 1024 * 1024);
    const view = shots.find((s) => s.name === 'Yingxiao')!;
    camera.position.fromArray(view.eye);
    camera.lookAt(...view.aim);
    camera.fov = view.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    city.update();
    const foreground = scene.getObjectByName('throne-2');
    expect(foreground instanceof InstancedMesh && foreground.count > 0).toBe(true);
    for (const [name, roll, disc] of [
      ['throne', surface.amberCap, surface.amberDisc],
      ['pavilion', surface.peacockCap, surface.peacockDisc],
      ['gate', surface.blueCap, surface.blueDisc],
      ['moon', surface.blueCap, surface.blueDisc],
    ] as const) {
      const inlay = geometry(name).getAttribute('inlay').array;
      const materials = new Set<number>();
      for (let i = 3; i < inlay.length; i += 4) materials.add(inlay[i]!);
      expect(materials.has(roll) && materials.has(disc), name).toBe(true);
    }
    for (let aspect = 0.36; aspect < 1.78; aspect += 0.02) {
      for (const i of shots.keys()) {
        expect(hit(frameView(i + 1, aspect)!.eye), `${shots[i]!.name} at ${aspect}`).toBe(false);
      }
    }
    for (let h = 8; h <= 58; h += 0.5) {
      expect(
        hit(axisPoint(0, waterCourt.gate, stairFoot[1] + h)),
        'south court skyline at ' + h,
      ).toBe(false);
    }
    expect(hit(galleryPoint(7, 2, 0.03))).toBe(true);
    expect(hit(galleryPoint(7, 2, 1.57))).toBe(false);
    expect(hit(galleryPoint(14, 7.2 + 2.67, 6))).toBe(true);
    expect(hit(below(stairPoint(4.5 * flightLength), 24))).toBe(false);
    expect(hit(below(stairPoint(4 * flightLength, 19.92), 24))).toBe(true);
    expect(hit(stairPoint(4.5 * flightLength))).toBe(true);
    // The landings are level, but the underside runs at a single grade between piers.
    for (const side of [-1, 1]) {
      for (const t of [0.23, 0.47, 0.73, 0.81]) {
        const along = t * flightLength;
        const [x, , z] = stairPoint(along, side * bridgeWidth * 0.5);
        solids.near(center.set(x, stairFoot[1], z));
        const y = stairFoot[1] + (along * (stairHead[1] - stairFoot[1])) / stairLength;
        for (const drop of [2.4, 4.96]) {
          expect(solids.blocked(x, y - drop, z, 0.042), `fascia at ${along}`).toBe(true);
        }
      }
    }
    const obstructed = [];
    for (let flight = 0; flight < prows; flight++) {
      const start = flight * flightLength;
      solids.near(center.fromArray(stairPoint(start + flightLength / 2)));
      for (let i = 0; i < stepCount / prows; i++) {
        const along = start + halfLanding + (i + 0.5) * tread;
        for (const lane of [-17, -5, 5, 17]) {
          const [x, y, z] = stairPoint(along, lane);
          if (
            !solids.blocked(x, y, z, 0.025) ||
            solids.blocked(x, y + 0.48, z, 0.38) ||
            solids.blocked(x, y + 1.24, z, 0.38)
          )
            obstructed.push([flight, i, lane]);
        }
      }
    }
    expect(obstructed.slice(0, 5)).toEqual([]);
    const crossPass = [];
    const tunnels = [
      [0, 691, 223, terraceYaw],
      [1, 1280, 241, 0],
      [2, 771, 195, 0],
      [3, 1370, 249, 0],
      [4, 1320, 264, lunarTurn],
    ] as const;
    for (const [i, span, drop, yaw] of tunnels) {
      const { x, y, z } = districts[i];
      for (let dx = -span; dx <= span; dx += 0.5) {
        if (hit([x + dx * Math.cos(yaw), y - drop, z - dx * Math.sin(yaw)]))
          crossPass.push([i, dx]);
      }
    }
    expect(crossPass.slice(0, 5)).toEqual([]);
    const west = districts[4];
    const ring = (x: number): Point => [
      west.x + x * Math.cos(lunarTurn),
      west.y + 21.3 * west.span * 0.01,
      west.z - x * Math.sin(lunarTurn),
    ];
    expect(hit(ring(0))).toBe(false);
    expect(hit(ring(17.85 * west.span * 0.01))).toBe(true);
    for (const path of routes) {
      expect(hit(bridgePoint(path, path.extent * 0.5))).toBe(true);
      expect(hit(below(bridgePoint(path, path.extent * 0.5), -2))).toBe(false);
    }
  } finally {
    disposables.dispose();
    m.dispose();
  }
}, 15_000);

it('faces the four painted bands toward the open passage at Wangyue', () => {
  const geometry = part('moon', 1);
  const material = new MeshBasicMaterial();
  try {
    const wall = new Mesh(geometry, material);
    const ray = new Raycaster();
    const finish = geometry.getAttribute('finish');
    for (const z of [-5.85, -2.54, 2.54, 5.85]) {
      ray.set(new Vector3(0, 21.3, z), new Vector3(1, 0, 0));
      const first = ray.intersectObject(wall, false)[0]!;
      expect(finish.getX(first.face!.a)).toBe(surface.enamel);
    }
  } finally {
    geometry.dispose();
    material.dispose();
  }
});

it('keeps each row parallel up the pitch and stops at the sloping hip', () => {
  const b = new Masonry();
  coverRoof(
    b,
    surface.peacock,
    (u, v) => [(u * 2 - 1) * (8 - 5 * v), v * (1 + v), 5 * (1 - v)],
    16,
    3,
    12,
    8,
    true,
    0.4,
  );
  const clay = b.finish();
  try {
    const pos = clay.getAttribute('position');
    const wash = clay.getAttribute('finish');
    const uv = clay.getAttribute('uv');
    const top = clay.getAttribute('normal');
    const rollIds = new Set<number>();
    let highest = 0,
      ends = 0,
      rolls = 0,
      excess = -Infinity,
      alignment = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i);
      if (wash.getX(i) === surface.peacock) {
        alignment = Math.max(alignment, Math.abs(x / 0.4 + 20 - uv.getX(i) * 4));
        continue;
      }
      if (wash.getX(i) === surface.peacockCap && uv.getX(i) % 1 > 0.01)
        rollIds.add(Math.floor(uv.getX(i)));
      if (z > 5 && top.getZ(i) > 0.67) ends++;
      if (z < 2.5 && top.getY(i) > 0.5) rolls++;
      excess = Math.max(excess, Math.abs(x) - (3 + z));
      highest = Math.max(highest, pos.getY(i));
    }
    expect(alignment).toBeLessThan(0.00001);
    expect(rollIds.size).toBe(40);
    expect(rolls).toBeGreaterThan(160);
    expect(ends).toBeGreaterThan(240);
    expect(highest).toBeGreaterThan(2.09);
    expect(excess).toBeLessThan(0.001);
  } finally {
    clay.dispose();
  }
});

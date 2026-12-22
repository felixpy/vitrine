import * as THREE from 'three/webgpu';
import {
  arcadeBays,
  axisPoint,
  wingEdge,
  waterCourt,
  wings,
  rises,
  riseLength,
  galleryY,
  wingStep,
  arcadeStart,
  arrival,
  bayLength,
  belfryDeck,
  districts,
  bridgePoint,
  routes,
  flightLength,
  galleryAngle,
  galleryPoint,
  galleryTurn,
  heightScale,
  makePlan,
  type Point,
  prows,
  stairFoot,
  stairPoint,
  stairYaw,
  terraceYaw,
} from './layout';
import { crossingWidth } from './canal';
import { forms, type Part } from './parts';
import type { Detail } from './roofs';

export interface Site {
  matrix: THREE.Matrix4;
  center: THREE.Vector3;
  sphere: THREE.Sphere;
  span: number;
  level: Detail;
}

function site(
  [x, y, z]: Point,
  angle: number,
  size: number,
  radius: number,
  h = 0,
  scale = 1,
): Site {
  const matrix = new THREE.Matrix4().makeRotationY(angle).setPosition(x, y, z);
  if (scale !== 1) matrix.scale(new THREE.Vector3(scale, scale, scale));
  const center = new THREE.Vector3(x, y + h, z);
  return { matrix, center, sphere: new THREE.Sphere(center, radius), span: size, level: 0 };
}

type Batch = (name: Part, sites: Site[], near: number, mid: number, limit: number) => void;
type Fixed = (name: Part, point: Point, yaw: number) => void;

// Camera distance in hall widths. Keep the relief while individual runs
// of tile and the windows under the eaves still resolve in silhouette.
const hallRange = {
  throne: 2.98,
  pavilion: 2.98,
  gate: 2.38,
  watch: 2.12,
  pagoda: 4.78,
  moon: 2.12,
};

export function placeCapital(batch: Batch, fixed: Fixed, halls = makePlan()) {
  for (const form of forms) {
    const sites = halls
      .filter((p) => p.form === form)
      .map((p) => {
        const h = heightScale[p.form] * p.span;
        return site(
          [p.x, p.y, p.z],
          p.yaw,
          p.span,
          Math.hypot(p.span * 0.75, h * 0.56 + Math.max(p.y + 36, p.span * 0.16)),
          h * 0.42,
          p.span * 0.01,
        );
      });
    batch(form, sites, hallRange[form], 10.32, 9800);
  }
  const scale = districts[1].span * 0.01;
  batch('belfry', [site(belfryDeck, 0, 27 * scale, 17 * scale, 6 * scale, scale)], 2.35, 11, 7900);
  for (const roofed of [true, false]) {
    const links = routes
      .filter((r) => r.covered === roofed)
      .flatMap((route) => {
        const stride = route.extent / route.count;
        return Array.from({ length: route.count }, (_, i) => {
          const link = site(
            bridgePoint(route, i * stride),
            route.yaw,
            stride,
            stride * 1.901,
            0,
            stride * 0.01,
          );
          link.center.set(...bridgePoint(route, (i + 0.5) * stride));
          link.sphere.center.y -= stride * 1.36;
          return link;
        });
      });
    if (roofed) {
      const stride = (waterCourt.south - waterCourt.road) / 4;
      for (let i = 0; i < 4; i++) {
        const start = waterCourt.road + i * stride;
        links.push(site(axisPoint(0, start), stairYaw, stride, stride * 1.745, -38, stride / 100));
      }
    }
    batch(roofed ? 'covered' : 'skywalk', links, 2.6, 12, 8500);
  }
  const arc = Array.from({ length: arcadeBays }, (_, i) => {
    const s = arcadeStart + i * bayLength;
    const bay = site(galleryPoint(s), -galleryAngle(s), bayLength, 38, 11);
    bay.sphere.center = new THREE.Vector3(...galleryPoint(s, 16, 11));
    return bay;
  });
  const split = Math.ceil((galleryTurn - arcadeStart) / bayLength);
  batch('arcade', arc.slice(0, split), 4.4, 21.5, 8300);
  batch('curve', arc.slice(split), 4.4, 21.5, 8300);
  const start = arcadeStart - bayLength / 2,
    end = start + arcadeBays * bayLength;
  const towers = [start + 14, 336, end - 14].map((d) =>
    site(galleryPoint(d, 16.5), Math.PI * 0.5 - galleryAngle(d), 77, 63, 41),
  );
  const balconies = [start, end].map((d) =>
    site(galleryPoint(d, 16.5), -galleryAngle(d) + (d === end ? Math.PI : 0), 36, 63),
  );
  batch('crossing', towers, 2.45, 14.2, 7700);
  batch('galleryGate', balconies, 2.54, 17.74, 6800);
  const standards = Array.from({ length: arcadeBays / 2 }, (_, i) => {
    const along = arcadeStart + 2 * i * bayLength + 1;
    return site(galleryPoint(along, 0.21), -galleryAngle(along), 2.3, 1.43, 1.148);
  });
  batch('standard', standards, 24, 108, 1200);
  const piers = Array.from({ length: prows + 1 }, (_, i) =>
    site(stairPoint(flightLength * i), stairYaw, flightLength, 154, -48),
  );
  const stairs = piers.slice(0, -1).map((_, i) => {
    const s = site(stairPoint(flightLength * i), stairYaw, flightLength, 64);
    s.center.set(...stairPoint(flightLength * (i + 0.5)));
    return s;
  });
  batch('stair', stairs, 1.76, 16, 7000);
  batch('pier', piers, 2, 16, 7000);
  const steps: Site[] = [],
    gates: Site[] = [],
    wingside: Site[] = [];
  const { half, gate, channel, canal, bridges } = waterCourt;
  for (const wing of wings) {
    const { sign } = wing;
    const turn = stairYaw + (sign * Math.PI) / 2;
    for (let j = 0; j < rises; j++)
      steps.push(site(wingStep(wing, j * riseLength), turn, riseLength, 122, -92));
    gates.push(site(axisPoint(sign * (half - 13.5), wing.steps), turn, 39.6, 28.5, 8, 0.88));
    for (const z of [wing.mouth, wing.steps]) {
      gates.push(site(axisPoint(sign * (wingEdge + 10), z, galleryY), turn, 38.25, 29, 9, 0.85));
    }
    for (const [a, count] of [
      [-258, 4],
      [-154, 6],
    ] as const) {
      for (let i = 0; i < count; i++) {
        const z = a + 12 * i;
        if (Math.abs(z - wing.steps) < 25 || Math.abs(z - gate) < 15) continue;
        wingside.push(site(axisPoint(sign * 126, z), turn + Math.PI, 12, 13.5, 6.5));
      }
    }
    for (let i = 0; i < 13; i++) {
      wingside.push(
        site(
          axisPoint(sign * 126, waterCourt.reception + 12 * i + 13),
          turn + Math.PI,
          12,
          13.5,
          6.5,
        ),
      );
    }
  }
  const smallBridges = bridges.map((x) => {
    const link = site(axisPoint(x, canal - channel * 0.5), stairYaw, channel, 28.1);
    link.sphere.center = new THREE.Vector3(...axisPoint(x, canal));
    link.matrix.scale(new THREE.Vector3(crossingWidth(x) / crossingWidth(1), 1, 1));
    return link;
  });
  batch('cornerTower', [site(axisPoint(124.73, gate), stairYaw, 21.3, 20, 8.25)], 5, 18, 4400);
  batch(
    'riverGate',
    wings.map(({ sign }) =>
      site(axisPoint(sign * (half - 7.5), canal), stairYaw - sign * Math.PI * 0.5, 46, 30, 3),
    ),
    2.8,
    15,
    5200,
  );
  batch('courtGate', gates, 2.2, 13, 6200);
  batch('cloister', wingside, 6.1, 29.8, 5500);
  batch('stoneBridge', smallBridges, 2.84, 17, 5200);
  batch('sideStairs', steps, 4.9, 24, 5300);
  const gateCourt = districts[3];
  fixed('gateSpan', [gateCourt.x, gateCourt.y, gateCourt.z], 0);
  fixed('forecourt', stairFoot, stairYaw);
  fixed('entry', stairFoot, stairYaw);
  fixed('arrival', [arrival[0], arrival[1] - 0.007, arrival[2]], terraceYaw);
  return halls;
}

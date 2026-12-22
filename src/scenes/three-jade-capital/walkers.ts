import { type PerspectiveCamera, Vector3 } from 'three/webgpu';
import { canalHeight, landingStride, strideLength, walkingLevel } from './gait';
import { lead, pace, promenade } from './procession';
import type { Attention } from './silk';
import {
  arrival,
  axisPoint,
  waterCourt,
  wings,
  galleryDepth,
  galleryY,
  linkAngle,
  linkPoint,
  wingEdge,
  type Wing,
  bridgePoint,
  guest,
  galleryAngle,
  galleryPoint,
  routes,
  terraceYaw,
  type Point,
  stairLength,
  stairPoint,
  stairFoot,
  stairYaw,
} from './layout';
import type { Visitor } from './costumes';

export interface Walker {
  robe: Visitor;
  start: number;
  offset: number;
  speed: number;
  yaw: number;
  path: 'arc' | 'stair' | 'terrace' | 'canal';
  origin?: Point;
  distance?: number;
  height: number;
  seed: number;
  gaze: Attention;
  location: Vector3;
  facing: number;
  alongStair: number;
  forwardSign: number;
  turning: number | undefined;
}

// Use the actual eye, including off-axis compositions and planar reflections.
export function fromBehind(visitor: Walker, eye: Pick<Vector3, 'x' | 'z'>) {
  const dx = visitor.location.x - eye.x,
    dz = visitor.location.z - eye.z;
  return (
    dx * Math.sin(visitor.facing) + dz * Math.cos(visitor.facing) >
    Math.cos(Math.PI / 6) * Math.hypot(dx, dz)
  );
}

// Perspective varies with the crop. Use the nearer end of the standing segment
// so a view tilted over the stairs cannot bring a guest into the foreground.
export function projectedGuest(visitor: Walker, camera: PerspectiveCamera) {
  if (!fromBehind(visitor, camera.position)) return 0;
  const { x, y, z } = visitor.location;
  const m = camera.matrixWorldInverse.elements;
  const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]) + Math.min(0, -m[6] * visitor.height);
  const coverage = (visitor.height * camera.projectionMatrix.elements[5] * 0.5) / depth;
  return coverage > 0 && coverage <= 0.0189 ? coverage : 0;
}

export const people: Visitor[] = ['vermilion', 'pearl', 'indigo'];
// Continue through each gate and across the splayed bridge into its upper court.
function wingTrail(wing: Wing) {
  const { sign, along, mouth } = wing;
  const start = linkPoint(wing, 14);
  const end = axisPoint(sign * wingEdge, mouth, galleryY);
  const run = Math.hypot(end[0] - start[0], end[2] - start[2]);
  const enter = linkAngle(wing),
    exit = stairYaw + sign * Math.PI * 0.5;
  const span = 14 + run;
  function pose(d: number, side: number) {
    const offset = sign * side;
    let point: Point, angle: number;
    if (d <= 14) {
      point = linkPoint(wing, d, offset);
      angle = enter;
    } else if (d >= span) {
      point = axisPoint(sign * (wingEdge + d - span), mouth - sign * offset, galleryY);
      angle = exit;
    } else {
      const u = (d - 14) / run;
      const a = 1 - u;
      const left = linkPoint(wing, 14, offset);
      const right = axisPoint(sign * wingEdge, mouth - sign * offset, galleryY);
      const interpolate = (i: 0 | 2, fn: (v: number) => number) =>
        left[i] +
        u * u * (3 - 2 * u) * (right[i] - left[i]) +
        u * a * run * (a * fn(enter) - u * fn(exit));
      const tangent = (i: 0 | 2, fn: (v: number) => number) =>
        (6 * u * a * (right[i] - left[i])) / run +
        a * (1 - 3 * u) * fn(enter) +
        u * (3 * u - 2) * fn(exit);
      point = [interpolate(0, Math.sin), galleryY, interpolate(2, Math.cos)];
      angle = Math.atan2(tangent(0, Math.sin), tangent(2, Math.cos));
    }
    point[1] += 0.004;
    return { point, angle: angle + (sign === 1 ? Math.PI : 0) };
  }
  return { end: along - sign * (span + 28), pose };
}
const west = wingTrail(wings[0]),
  east = wingTrail(wings[1]);
function walkGallery(along: number, offset: number) {
  if (along < wings[0].along) return west.pose(wings[0].along - along, offset - galleryDepth * 0.5);
  if (along > wings[1].along) return east.pose(along - wings[1].along, offset - galleryDepth * 0.5);
  return { point: galleryPoint(along, offset, 0.004), angle: Math.PI - galleryAngle(along) };
}

export const approach = 56 * landingStride;
export const stairTrail = stairLength + approach + 84 * landingStride;

export function procession() {
  const line: Walker[] = [];
  function add(
    path: Walker['path'],
    start: number,
    offset: number,
    speed: number,
    kind: number,
    yaw = 0,
    origin?: Point,
    distance?: number,
  ) {
    const i = line.length;
    const robe = people[kind]!;
    line.push({
      path,
      gaze: { turn: 0, incline: 0, interest: 0 },
      location: new Vector3(),
      facing: 0,
      alongStair: 0,
      forwardSign: 1,
      turning: undefined,
      start,
      offset,
      speed,
      robe,
      yaw,
      origin,
      distance,
      height: (robe === 'pearl' ? 1.86 : 1.73) + Math.cos(i * 5.697) * 0.043,
      seed: (i * 1.269 + 0.359) % 6.28,
    });
  }
  add('arc', guest.along, guest.offset, 0, 0, guest.yaw);
  add('arc', guest.along + 2.204, 3.341, 0, 1, -0.037);
  add('arc', 47.47, 3.53, 0, 0, 0.042);
  add('arc', 248.31, 1.37, 0, 2, 0.043);
  add('arc', 433.14, 1.31, 0, 0, 0.072);
  for (const [i, d] of [320, 567, 628].entries()) add('arc', d, 15.6 + 2.68 * (i % 2), 0.91, i % 3);

  const turns = 2 * landingStride;
  const circuit = 2 * promenade(0, stairTrail, turns).half;
  const parties = 13;
  for (let i = 0; i < parties; i++) {
    const at = lead - (i * circuit) / parties + 13.17 * Math.sin(i * 1.628);
    const count = i === 0 ? 3 : i % 3 === 2 ? 2 : 1;
    const side = i % 2 ? -1 : 1;
    for (let j = 0; j < count; j++) {
      const d = at + 3.24 * j + 1.73 * Math.sin(i * 1.04 + j * 2.226);
      add(
        'stair',
        d,
        side * (10.81 - 1.257 * j + 0.189 * Math.cos(i * 2.34)),
        pace,
        (i * 7 + j) % 3,
      );
    }
  }
  for (const [i, x] of waterCourt.bridges.entries()) {
    if (i % 2) continue;
    const stride = [0.817, -0.835, 0.894, 0.823, -0.791][i]!;
    const distance = Math.abs(x) > 30 ? 132 : 204;
    const offset = x === 0 ? 2.861 : 1.473;
    for (const [k, d] of [42 + Math.sin(i * 4.7) * 11.12, 152 + i * 1.042].entries()) {
      if (d > distance - 4) continue;
      const kind = (k * 2 + i) % 3;
      add('canal', d, offset, stride, kind, 0, [x, 0, 0], distance);
      if ((i + k) % 3 === 0)
        add('canal', d - 0.219, offset - 1.104, stride, (kind + 1) % 3, 0, [x, 0, 0], distance);
    }
  }
  for (const side of [-1, 1]) {
    const group = axisPoint(
      side * (waterCourt.half - 7.5),
      waterCourt.canal - waterCourt.channel * 0.5,
      stairFoot[1] + 0.012,
    );
    add('terrace', 18, 0.882, 0.73 * side, 0, stairYaw, group, 44);
  }
  for (const [i, route] of routes.entries()) {
    if (!route.covered) continue;
    const base = bridgePoint(route, 3);
    const d = route.extent * (0.523 + 0.243 * Math.sin(1.78 * i));
    const stride = i % 4 === 0 ? 0.909 : -0.828;
    add('terrace', d, -3.29, stride, i % 3, route.yaw, base, route.extent - 6);
    add('terrace', d - 0.164, -2.199, stride, (i + 1) % 3, route.yaw, base, route.extent - 6);
  }
  add('terrace', 0, 23, 0, 1, terraceYaw, arrival);
  add('terrace', 1.73, 24, 0, 2, terraceYaw, arrival);

  function advance(t: number) {
    for (const visitor of line) {
      const start = visitor.start + visitor.speed * t;
      let point: Point,
        yaw: number,
        alongStair = 0,
        forwardSign = 1,
        turning: number | undefined;
      if (visitor.path === 'terrace') {
        const [x, y, z] = visitor.origin!;
        const route = visitor.distance ? promenade(start, visitor.distance, strideLength) : null;
        const c = Math.cos(visitor.yaw),
          s = Math.sin(visitor.yaw);
        const along = route?.distance ?? start;
        const lateral = visitor.offset + (route?.across ?? 0);
        point = [x + s * along + c * lateral, y + 0.005, z + c * along - s * lateral];
        yaw = visitor.yaw - (route?.angle ?? 0) + (visitor.speed < 0 ? Math.PI : 0);
      } else if (visitor.path === 'arc') {
        const route = visitor.speed
          ? promenade(start - west.end, east.end - west.end, strideLength)
          : null;
        const along = route ? route.distance + west.end : start;
        const pose = walkGallery(along, visitor.offset + (route?.across ?? 0));
        point = pose.point;
        yaw = pose.angle + visitor.yaw + (route?.angle ?? 0) + (visitor.speed < 0 ? Math.PI : 0);
      } else if (visitor.path === 'canal') {
        const route = visitor.distance
          ? promenade(start, visitor.distance, strideLength * 2)
          : null;
        const z = (route?.distance ?? start) - 252;
        const x = visitor.origin![0] + visitor.offset + (route?.across ?? 0);
        alongStair = z - waterCourt.canal + waterCourt.channel * 0.5;
        forwardSign = (route?.returning ? -1 : 1) * Math.sign(visitor.speed);
        if (route && route.u < route.arc) turning = route.u * Math.sign(visitor.speed);
        point = axisPoint(x, z, stairFoot[1] + canalHeight(alongStair));
        yaw = stairYaw + visitor.yaw - (route?.angle ?? 0) + (visitor.speed < 0 ? Math.PI : 0);
      } else {
        const path = promenade(start + approach, stairTrail, turns);
        const side = Math.sign(visitor.offset);
        alongStair = path.distance - approach;
        forwardSign = (path.returning ? -1 : 1) * Math.sign(visitor.speed);
        if (path.u < path.arc) turning = path.u * Math.sign(visitor.speed);
        point = stairPoint(alongStair, visitor.offset + path.across * side);
        point[1] = stairFoot[1] + walkingLevel(alongStair);
        yaw = stairYaw + visitor.yaw - path.angle * side + (visitor.speed < 0 ? Math.PI : 0);
      }

      visitor.location.fromArray(point);
      visitor.facing = yaw;
      visitor.alongStair = alongStair;
      visitor.forwardSign = forwardSign;
      visitor.turning = turning;
    }
  }
  return { citizens: line, advance };
}

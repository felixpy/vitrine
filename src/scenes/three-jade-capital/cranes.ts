import * as THREE from 'three/webgpu';
import { plumage } from './plumage';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';

type Course = readonly [
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  phase: number,
];
interface Crossing {
  view: number;
  period: number;
  routes: readonly Course[];
}

const flights: Crossing[] = [
  {
    view: 3,
    period: 51,
    routes: [
      [-10.708, 0.889, -3.778, 0.209, 0.494, -2.824, 4.48],
      [-23.47, 1.749, -18.349, 2.187, 0.35, -3.506, 1.72],
      [-23.188, 7.168, -8.388, 1.121, 0.628, -3.386, -1.713],
    ],
  },
  {
    view: 4,
    period: 64,
    routes: [
      [-48.822, -7.365, -37.313, 4.118, 0.077, -3.199, 2.74],
      [-55.563, -6.789, -54.397, 5.076, 0.103, -4.126, 5.92],
    ],
  },
  { view: 6, period: 73, routes: [[-10, 2.861, -39.144, -4.672, 0.262, -2.394, 3.28]] },
];

const { smoothstep } = THREE.MathUtils;

// The closest crane peels away before it reaches the disc. Its neighbours
// hold their line, so only a distant silhouette grazes the lower rim.
function wingbeat(point: THREE.Vector3, route: Course, turn: boolean, t: number) {
  const [x, y, z, dx, dy, dz, offset] = route;
  const heading = Math.atan2(dx, dz);
  const speed = Math.hypot(dx, dz);
  const rate = 0.727;
  const bank = turn ? Math.max(0, Math.min(t, 2.42)) : 0;
  const straight = t - bank;
  const a = heading + bank * rate;
  const phase = t * (4.27 + 0.19 * Math.sin(offset)) + offset;
  const strength =
    0.122 + 0.854 * smoothstep(Math.cos(t * 1.22 + 0.43 * offset - 1.58), -0.53, 0.563);
  const rise = 0.096 * Math.cos(phase) * strength;
  const soaring = turn ? 0.234 * bank : 0;
  point.set(
    x + speed * (Math.sin(a) * straight + (Math.cos(heading) - Math.cos(a)) / rate),
    y + Math.min(4, t) * dy + rise - soaring + 0.128 * Math.sin(0.92 * t + offset),
    z + speed * (Math.cos(a) * straight + (Math.sin(a) - Math.sin(heading)) / rate),
  );
  const pitch =
    Math.atan2(dy, speed) * (0.87 - 0.54 * smoothstep(t, 2, 5)) + 0.012 * Math.cos(phase);
  const roll =
    0.127 * Math.sin(0.923 * t + offset) -
    (turn ? 0.358 * smoothstep(t, -0.487, 0.877) * (1 - smoothstep(t, 1.64, 3.43)) : 0);
  return { heading: a, pitch, roll, phase, strength };
}

export function cranes(
  { scene, camera }: ThreeWebGPUContext,
  sculpt: THREE.BufferGeometry,
  sun: THREE.Node<'vec3'>,
) {
  const geometry = new THREE.InstancedBufferGeometry();
  const capacity = Math.max(...flights.map((flight) => flight.routes.length));
  const origin = new THREE.InstancedBufferAttribute(new Float32Array(4 * capacity), 4);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(4 * capacity), 4);
  for (const name of ['position', 'normal', 'color'])
    geometry.setAttribute(name, sculpt.getAttribute(name));
  geometry.setIndex(sculpt.index);
  geometry.setAttribute('arrival', origin);
  geometry.setAttribute('attitude', pose);
  const flock = new THREE.Mesh(geometry, plumage(sun));
  flock.name = 'Red-crowned cranes';
  flock.frustumCulled = false;
  scene.add(flock);
  const departures = new Map<number, { time: number; eye: THREE.Vector3 }>();
  const projected = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const point = new THREE.Vector3();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 1.23);

  function visit(view: number | null, time: number) {
    if (!view || !flights.some((f) => f.view === view)) return;
    const previous = departures.get(view);
    if (previous) previous.eye.copy(camera.position);
    else departures.set(view, { time, eye: camera.position.clone() });
  }
  function update(time: number) {
    flock.visible = false;
    geometry.instanceCount = 0;
    for (const flight of flights) {
      const start = departures.get(flight.view);
      if (start === undefined) continue;
      const t = ((time - start.time + 14) % flight.period) - 20;
      if (t > 27) continue;
      flock.position.copy(start.eye);
      if (flock.position.distanceToSquared(camera.position) > 340 ** 2) continue;
      projected.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(
        projected,
        THREE.WebGPUCoordinateSystem,
        camera.reversedDepth,
      );
      let count = 0;
      for (const [i, route] of flight.routes.entries()) {
        const { heading, pitch, roll, phase, strength } = wingbeat(
          point,
          route,
          flight.view === 3 && i === 0,
          t,
        );
        bounds.center.copy(point).add(flock.position);
        if (!frustum.intersectsSphere(bounds)) continue;
        origin.setXYZW(count, point.x, point.y, point.z, phase);
        pose.setXYZW(count, heading, pitch, roll, strength);
        count++;
      }
      if (!count) continue;
      origin.needsUpdate = pose.needsUpdate = true;
      geometry.instanceCount = count;
      flock.visible = true;
      break;
    }
  }
  return { visit, update, reset: () => departures.clear(), count: () => geometry.instanceCount };
}

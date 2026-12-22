import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { computeResponsiveFov, type ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { frameView } from '@scenes/three-jade-capital/framing';
import {
  axisPoint,
  cloudDatum,
  districts,
  landingDepth,
  stairLength,
} from '@scenes/three-jade-capital/layout';
import { cycle, kunLength, passageClock, swim } from '@scenes/three-jade-capital/passage';
import { cranes } from '@scenes/three-jade-capital/cranes';
import { disturb } from '@scenes/three-jade-capital/wake';

it('leads into the first visit without restarting the passage on cuts or resizes', () => {
  const clock = passageClock();
  clock.visit(1, 0);
  expect(swim(clock.time(0), 0)).toBeUndefined();
  clock.visit(2, 2);
  const onStair = clock.time(2);
  expect(swim(onStair, 0)!.y).toBeLessThan(0);
  clock.visit(10, 3);
  clock.visit(2, 3.5);
  expect(clock.time(4)).toBe(onStair + 2);
  expect(swim(clock.time(7), 0)!.pitch).toBeGreaterThan(0);
  clock.reset();
  clock.visit(10, 0);
  expect(swim(clock.time(0), 0)!.pitch).toBeLessThan(-0.7);
  clock.reset();
  clock.visit(2, 10);
  clock.visit(10, 90);
  expect(clock.time(90)).toBe(90);
  expect(swim(cycle, 0)).toBeUndefined();
});

it('keeps the belly in the deck at both tide limits and separates the head and tail sightings', () => {
  const halfDepth = 0.1 * kunLength;
  let clearance = -Infinity,
    lowEnd = -Infinity,
    highestHead = -Infinity,
    highestTail = -Infinity;
  for (const sea of [-76, 0, 65]) {
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < cycle * 5; i++) {
        const pose = swim(i / 5 + k * cycle, sea);
        if (!pose) continue;
        const { x, y, z, yaw, pitch } = pose;
        const overDeck = (s: number) => {
          const d = s * kunLength * Math.cos(pitch);
          return (
            y +
            s * kunLength * Math.sin(pitch) -
            sea -
            cloudDatum(x + d * Math.sin(yaw), z + d * Math.cos(yaw))
          );
        };
        const nose = overDeck(0.475);
        const stock = overDeck(-0.39);
        clearance = Math.max(clearance, overDeck(0) - halfDepth);
        lowEnd = Math.max(lowEnd, Math.min(nose, stock));
        highestHead = Math.max(highestHead, nose);
        highestTail = Math.max(highestTail, stock);
      }
    }
  }
  expect(clearance).toBeLessThan(-25);
  expect(lowEnd).toBeLessThan(0);
  expect(highestHead).toBeGreaterThan(100);
  expect(highestTail).toBeGreaterThan(200);
});

it('frames the rising Kun beside the eaves with the eye and near flipper above the bank', () => {
  const hall = districts[0];
  const eave = axisPoint(hall.span / 2, stairLength + landingDepth, hall.y + hall.span * 0.114);
  for (const aspect of [1440 / 700, 16 / 9, 1.52, 4 / 3, 1, 390 / 844, 0.38]) {
    const frame = frameView(2, aspect)!;
    const camera = new THREE.PerspectiveCamera(
      computeResponsiveFov(frame.fov, aspect),
      aspect,
      0.12,
      36000,
    );
    camera.position.set(...frame.eye);
    camera.lookAt(...frame.aim);
    camera.updateMatrixWorld();
    const roof = new THREE.Vector3(...eave).project(camera);
    for (const sea of [-76, 0, 65]) {
      for (const time of [11.5, 12.5, 14, cycle + 12.5, cycle * 2 + 12.5]) {
        const pose = swim(time, sea)!;
        const rotation = new THREE.Euler(-pose.pitch, pose.yaw, pose.roll, 'YXZ');
        const landmark = (x: number, y: number, z: number) =>
          new THREE.Vector3(x, y, z).multiplyScalar(kunLength).applyEuler(rotation).add(pose);
        // Bind-pose landmarks precede the moving part of the pectoral fin.
        const shoulder = landmark(-0.107, -0.028, 0.187);
        const eye = landmark(-0.092, 0.0196, 0.302);
        const nose = landmark(0, 0.026, 0.484);
        expect(shoulder.y - cloudDatum(shoulder.x, shoulder.z) - sea).toBeGreaterThan(50);
        expect(eye.y - cloudDatum(eye.x, eye.z) - sea).toBeGreaterThan(120);
        expect(shoulder.project(camera).x).toBeGreaterThan(-0.96);
        expect(eye.project(camera).x).toBeGreaterThan(shoulder.x);
        expect(nose.project(camera).x).toBeLessThan(roof.x - 0.04);
      }
    }
  }
});

it('lets the displaced cloud bank settle without leaving a stale shadow between visits', () => {
  const fields = {
    wake: uniform(new THREE.Vector4()),
    shadow: uniform(new THREE.Vector4()),
    axis: uniform(new THREE.Vector3()),
  };
  function tide(t: number) {
    disturb(fields, t, swim(t, 0));
    return [fields.wake.value.w, fields.shadow.value.w];
  }
  const crest = tide(12);
  expect(crest[0]).toBeGreaterThan(0);
  expect(crest[1]).toBe(1);
  expect(fields.axis.value.length()).toBeCloseTo(1);
  expect(tide(51)).toEqual([0, 0]);
  expect(tide(92)[0]).toBeGreaterThan(0);
  expect(tide(cycle)).toEqual([0, 0]);
});

it('uses one flock mesh and culls inactive flybys without moving their paths with the lens', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
  const sculpt = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color'])
    sculpt.setAttribute(name, new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const birds = cranes(
    { scene, camera } as ThreeWebGPUContext,
    sculpt,
    uniform(new THREE.Vector3(0, 1, 0)),
  );
  const cut = (shot: number, time: number, aspect = 16 / 9) => {
    const frame = frameView(shot, aspect)!;
    camera.position.set(...frame.eye);
    camera.lookAt(...frame.aim);
    camera.aspect = aspect;
    camera.far = 36000;
    camera.fov = computeResponsiveFov(frame.fov, aspect);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    birds.visit(shot, time);
  };
  cut(3, 0);
  birds.update(6);
  expect(birds.count()).toBe(3);
  expect(scene.children).toHaveLength(1);
  const flock = scene.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>;
  expect(flock.geometry.isInstancedBufferGeometry).toBe(true);
  const arrival = flock.geometry.getAttribute('arrival');
  expect(new Set([arrival.getW(0), arrival.getW(1), arrival.getW(2)]).size).toBe(3);
  const first = arrival.getX(0);
  cut(1, 6);
  birds.update(6);
  expect(birds.count()).toBe(0);
  cut(3, 6);
  birds.update(6);
  expect(arrival.getX(0)).toBeCloseTo(first);
  expect(birds.count()).toBe(3);
  birds.update(57);
  expect(arrival.getX(0)).toBeCloseTo(first);
  cut(4, 60, 390 / 844);
  birds.update(66);
  expect(birds.count()).toBeGreaterThan(0);
  birds.reset();
  birds.update(66);
  expect(birds.count()).toBe(0);
});

it('ships a single compressed copy of each animal with the sculpt credit and skin masks', () => {
  const file = readFileSync('public/assets/three-jade-capital/migration.glb');
  expect(file.length).toBeLessThan(350 * 1024);
  const glb = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  expect(glb.meshes).toHaveLength(2);
  for (const [name, limit] of [
    ['Kun', 45000],
    ['Crane', 6000],
  ] as const) {
    const node = glb.nodes.find((n: { name: string }) => n.name === name);
    expect(node.extras.credit).toContain(name === 'Kun' ? 'CC BY 4.0' : 'CC0');
    const primitives = glb.meshes[node.mesh].primitives;
    expect(primitives).toHaveLength(1);
    const primitive = primitives[0];
    expect(primitive.extensions.KHR_draco_mesh_compression).toBeDefined();
    expect(primitive.attributes.COLOR_0).toBeDefined();
    expect(glb.accessors[primitive.indices].count / 3).toBeLessThan(limit);
  }
  expect(glb.images[0].mimeType).toBe('image/webp');
});

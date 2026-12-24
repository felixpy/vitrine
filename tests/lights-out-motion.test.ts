import * as THREE from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import { Bedtime, END, PUNCH, REBOUND } from '@scenes/three-lights-out/clock';
import { armSpan, armSteps } from '@scenes/three-lights-out/rig';
import { createPerformance } from '@scenes/three-lights-out/performance';

vi.mock('@scenes/three-lights-out/room', () => ({
  createRoom: () => ({ cutaway() {}, update() {} }),
}));
vi.mock('@scenes/three-lights-out/machine', () => ({
  createMachine: () => ({ update() {} }),
}));
vi.mock('@scenes/three-lights-out/phone', () => ({
  createPhone(scene: THREE.Scene) {
    const root = new THREE.Group();
    root.name = 'Handset';
    scene.add(root);
    return { root, update() {} };
  },
}));

it('keeps every joint continuous and the fingers outside the handset through a whole loop', async () => {
  const scene = new THREE.Scene();
  const play = await createPerformance(scene, new THREE.PerspectiveCamera());
  const clock = new Bedtime();
  const body = scene.getObjectByName('Body') as THREE.SkinnedMesh;
  const phone = scene.getObjectByName('Handset')!;
  const { bones } = body.skeleton;
  const previous = bones.map(() => new THREE.Quaternion());
  const direction = new THREE.Quaternion(),
    inverse = new THREE.Matrix4();
  const point = new THREE.Vector3();
  const ids = body.geometry.getAttribute('skinIndex');
  const samples: number[] = [];
  for (let i = 0; i < ids.count; i += 13) {
    if (bones[ids.getX(i)]!.name.startsWith('Palm.')) samples.push(i);
  }
  expect(samples.length).toBeGreaterThan(0);

  const arms = ['.L', '.R'].map((suffix) => {
    const palm = body.skeleton.getBoneByName('Palm' + suffix)!;
    const chain = [palm.parent!];
    for (let j = 0; j < armSteps; j++) chain.push(chain[j]!.parent!);
    expect(chain[armSteps]!.name).toBe('Shoulder' + suffix);
    return { palm, chain, centers: chain.map(() => new THREE.Vector3()) };
  });
  const forearm = new THREE.Vector3();
  let maxRotation = 0,
    maxStretch = 0,
    maxBend = 0,
    lostContact = 0,
    intrusion = -Infinity;
  for (let frame = 0; frame <= END * 60; frame++) {
    play(clock, 0);
    scene.updateMatrixWorld(true);
    for (const [i, bone] of bones.entries()) {
      direction.setFromRotationMatrix(inverse.extractRotation(bone.matrixWorld)).normalize();
      if (frame) maxRotation = Math.max(maxRotation, previous[i]!.angleTo(direction));
      previous[i]!.copy(direction);
    }
    for (const { chain, palm, centers } of arms) {
      let span = 0;
      for (const [i, joint] of chain.entries()) {
        const center = centers[i]!.setFromMatrixPosition(joint.matrixWorld);
        if (i) span += center.distanceTo(centers[i - 1]!);
      }
      maxStretch = Math.max(maxStretch, Math.abs(span / armSpan - 1));
      const wrist = centers[0]!;
      forearm.subVectors(wrist, centers[armSteps / 2]!);
      const hand = point.setFromMatrixPosition(palm.matrixWorld).sub(wrist);
      maxBend = Math.max(maxBend, forearm.angleTo(hand));
    }
    if (clock.time < REBOUND || clock.time > 8) {
      let contact = -Infinity;
      inverse.copy(phone.matrixWorld).invert();
      for (const i of samples) {
        body.getVertexPosition(i, point).applyMatrix4(inverse);
        const depth = Math.min(
          0.075 - Math.abs(point.x),
          0.127 - Math.abs(point.y),
          0.008 - Math.abs(point.z),
        );
        contact = Math.max(contact, depth);
      }
      intrusion = Math.max(intrusion, contact);
      if (clock.time <= PUNCH || clock.time >= 8.51) {
        lostContact = Math.max(lostContact, -contact);
      }
    }
    clock.advance(1 / 60);
  }
  play.dispose();
  expect(maxRotation).toBeLessThan(Math.PI / 6);
  expect(maxStretch).toBeLessThan(0.05);
  expect(maxBend).toBeLessThan(Math.PI / 3);
  expect(lostContact).toBeLessThan(0.001);
  expect(intrusion).toBeLessThan(0.0001);
});

it('joins the final grip and the repeated punch without a pose change', async () => {
  const scene = new THREE.Scene();
  const play = await createPerformance(scene, new THREE.PerspectiveCamera());
  const clock = new Bedtime();
  const body = scene.getObjectByName('Body') as THREE.SkinnedMesh;
  const phone = scene.getObjectByName('Handset')!;
  const pose = (time: number, drop: number) => {
    clock.time = time;
    clock.drop = drop;
    play(clock, 0);
    scene.updateMatrixWorld(true);
    return [...body.skeleton.bones, phone].flatMap((part) => part.matrixWorld.toArray());
  };
  const difference = (start: number[], end: number[]) =>
    Math.max(...start.map((x, i) => Math.abs(x - end[i]!)));
  expect(difference(pose(END, END - PUNCH), pose(0, -1))).toBeLessThan(1e-6);
  expect(difference(pose(REBOUND, 1.3), pose(PUNCH, 1.3))).toBeLessThan(1e-6);
  play.dispose();
});

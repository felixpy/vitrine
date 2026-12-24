import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createNaiwa } from '@scenes/three-lights-out/naiwa';
import { createBedding } from '@scenes/three-lights-out/bedding';
import { cloth } from '@scenes/three-lights-out/textile';
import { createLegs } from '@scenes/three-lights-out/legs';
import { createRig } from '@scenes/three-lights-out/rig';
import { createSkin } from '@scenes/three-lights-out/skin';
import { createPaws } from '@scenes/three-lights-out/paws';
import { screenGeometry } from '@scenes/three-lights-out/phone';
import { createLauncher } from '@scenes/three-lights-out/launcher';
import { machineFinishes } from '@scenes/three-lights-out/machine-parts';

function visibleSurface(root: THREE.Object3D, from: THREE.Vector3, direction: THREE.Vector3) {
  root.updateMatrixWorld(true);
  const visible: THREE.Mesh[] = [];
  root.traverseVisible((part) => {
    if (part instanceof THREE.Mesh) visible.push(part);
  });
  const ray = new THREE.Raycaster(from, direction);
  return ray.intersectObjects(visible, false)[0]!.object as THREE.Mesh;
}

describe('Lights Out model', () => {
  it('matches Three.js normals on the resting and displaced folds', () => {
    const { geometry } = cloth(new THREE.MeshStandardMaterial(), 8, 5, 1, 1, 'y', (u, v) => ({
      x: u,
      y: u * v,
      z: v,
      ao: 1,
      dent: -u * v * 0.1,
      rise: u * u,
      kick: v,
      shift: u - v,
    }));
    const reference = new THREE.BufferGeometry();
    reference.setIndex(geometry.index);
    const base = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    reference.setAttribute('position', base);
    reference.computeVertexNormals();
    expect(normal.array).toEqual(reference.getAttribute('normal').array);
    for (const [i, delta] of geometry.morphAttributes.position!.entries()) {
      const moved = base.clone();
      for (let j = 0; j < moved.array.length; j++)
        moved.array[j] = base.array[j]! + delta.array[j]!;
      reference.setAttribute('position', moved);
      reference.computeVertexNormals();
      const expected = reference.getAttribute('normal').array;
      const change = geometry.morphAttributes.normal![i]!.array;
      for (let j = 0; j < expected.length; j++) {
        expect(normal.array[j]! + change[j]!).toBeCloseTo(expected[j]!, 6);
      }
    }
  });

  it('covers both edges of the scrolling feed all the way to the rounded phone corners', () => {
    const glass = new THREE.Mesh(screenGeometry());
    const ray = new THREE.Raycaster();
    for (const x of [-68.99, -42, 0, 42, 68.99]) {
      for (const y of [100.99, 101.01, 105, 109.99, -107.99, -108.01, -109, -109.99]) {
        ray.set(new THREE.Vector3(x, y, -20), new THREE.Vector3(0, 0, 1));
        const hits = ray.intersectObject(glass);
        expect(hits.length, `screen at ${x}, ${y}`).toBeGreaterThan(0);
        const row = (121 - y) * 3 + (y < -108 ? 270 : 0);
        for (const hit of hits) expect(hit.uv!.y).toBeCloseTo(1 - row / 996, 5);
      }
    }
  });

  it('covers both eyes with the same cushion, then reveals both of them again', () => {
    const { rig, face, mask, skin } = createNaiwa(new THREE.Scene());
    face(0, 0, -1, 0.65);
    const eyes = () =>
      [-1, 1].map((side) =>
        visibleSurface(
          rig.root,
          new THREE.Vector3(side * 0.114, 0.545, 1),
          new THREE.Vector3(0, 0, -1),
        ),
      );
    mask.update(0);
    const open = eyes();
    expect(open[0]).not.toBe(open[1]);
    for (const pupil of open) expect(pupil.material).not.toBe(skin);
    mask.update(1);
    const shut = eyes();
    expect(shut[0]).toBe(shut[1]);
    expect(shut[0]!.material).not.toBe(skin);
    mask.update(0);
    eyes().forEach((eye, i) => expect(eye).toBe(open[i]));
  });

  it('slides the thumb on the glass without moving the fingertips off the back', () => {
    const { rig, trunk } = createNaiwa(new THREE.Scene());
    const move = createPaws(rig)[1]!;
    const indices = trunk.geometry.getAttribute('skinIndex');
    const palm = rig.skeleton.bones.indexOf(rig.sides[1]!.palm);
    const v = new THREE.Vector3();
    const contacts = (swipe: number) => {
      move({
        position: new THREE.Vector3(0.116, 0.313, 0.419),
        rotation: new THREE.Quaternion(),
        pole: new THREE.Vector3(1, -0.465, 0.044),
        close: 1,
        swipe,
      });
      rig.root.updateMatrixWorld(true);
      let thumb = -Infinity,
        back = Infinity,
        intrusion = -Infinity;
      for (let i = 0; i < indices.count; i++) {
        if (indices.getX(i) !== palm) continue;
        trunk.getVertexPosition(i, v);
        const z = v.z - 0.419;
        intrusion = Math.max(intrusion, Math.min(0.075 - v.x, 0.008 - Math.abs(z)));
        if (v.x > 0.073) continue;
        if (z < 0 && z > -0.009) thumb = Math.max(thumb, v.y - 0.313);
        if (z > 0) back = Math.min(back, z);
      }
      expect(intrusion).toBeLessThan(0.0001);
      return { thumb, back };
    };
    const initial = contacts(0);
    const mid = contacts(0.5);
    const scrolled = contacts(1);
    expect(initial.thumb).toBeGreaterThan(0);
    expect(scrolled.thumb).toBeGreaterThan(initial.thumb + 0.015);
    expect(initial.back).toBeCloseTo(0.008, 3);
    expect(mid.back).toBeCloseTo(initial.back, 6);
    expect(scrolled.back).toBeCloseTo(initial.back, 6);
  });

  it('skins the shoulders, wrists, hands and legs on the same skeleton', () => {
    const { rig, trunk } = createNaiwa(new THREE.Scene());
    const bodies = rig.root.children.filter((object) => object instanceof THREE.SkinnedMesh);
    expect(bodies.length).toBe(5);
    for (const body of bodies) {
      expect(body.skeleton).toBe(rig.skeleton);
      const weights = body.geometry.getAttribute('skinWeight');
      let error = 0;
      for (let i = 0; i < weights.count; i++) {
        const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
        error = Math.max(error, Math.abs(sum - 1));
      }
      expect(error).toBeLessThan(1e-6);
    }
    for (const limb of rig.sides) {
      expect(limb.ankle.parent).toBe(limb.knee);
      expect(limb.knee.parent).toBe(limb.hip);
      expect(limb.thumb.parent).toBe(limb.palm);
      expect(limb.palm.parent).toBe(limb.arm.at(-1));
    }
    const used = new Set(trunk.geometry.index!.array);
    const count = trunk.geometry.getAttribute('position').count;
    const ids = trunk.geometry.getAttribute('skinIndex');
    const seen = new Set<number>();
    for (let i = 0; i < count; i++) {
      if (used.has(i)) seen.add(ids.getX(i));
    }
    for (const limb of rig.sides) {
      for (const bone of [limb.arm[0]!, limb.arm[Math.floor(limb.arm.length / 2)]!, limb.palm]) {
        expect(seen.has(rig.skeleton.bones.indexOf(bone))).toBe(true);
      }
    }
  });

  it('shares a closed, consistently wound surface from the torso to both sets of fingertips', () => {
    const { trunk } = createNaiwa(new THREE.Scene());
    const index = trunk.geometry.index!.array;
    const n = trunk.geometry.getAttribute('position').count;
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const root = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]!]!;
        i = parent[i]!;
      }
      return i;
    };
    const edges = new Set<number>();
    for (let i = 0; i < index.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = index[i + j]!,
          b = index[i + ((j + 1) % 3)]!;
        if (a === b || edges.has(a * n + b)) throw new Error('Degenerate or repeated edge');
        edges.add(a * n + b);
        parent[root(a)] = root(b);
      }
    }
    for (const key of edges) {
      if (!edges.has((key % n) * n + Math.floor(key / n))) throw new Error('Open seam');
    }
    expect(new Set(Array.from(index, root)).size).toBe(1);
  });

  it('folds the glove inside the bore before stowing the cartridge', () => {
    const scene = new THREE.Scene();
    const face = new THREE.Group();
    const launch = createLauncher(scene, machineFinishes(), face);
    const muzzle = scene.getObjectByName('Muzzle')!;
    const glove = scene.getObjectByName('Glove')!;
    const point = new THREE.Vector3();
    for (const extension of [0, 0.09, 0.164, 0.255, 0.33, 0.504, 1, 1.15, 0.24, 0]) {
      launch(extension > 0 ? 1 : 0, extension);
      scene.updateMatrixWorld(true);
      let radius = 0;
      let nose = Infinity;
      const local = muzzle.matrixWorld.clone().invert().multiply(glove.matrixWorld);
      for (const panel of glove.children.slice(0, 3)) {
        const attr = (panel as THREE.Mesh).geometry.getAttribute('position');
        for (let i = 0; i < attr.count; i++) {
          point.fromBufferAttribute(attr, i).applyMatrix4(local);
          if (point.x >= 0) radius = Math.max(radius, Math.hypot(point.y, point.z));
          nose = Math.min(nose, point.x);
        }
      }
      expect(radius).toBeLessThan(0.0224);
      if (extension === 0) expect(nose).toBeGreaterThan(0);
      if (extension >= 1) expect(nose).toBeLessThan(-0.416);
    }
  });

  it('keeps both feet beneath the duvet even during a kick and exposes them when pulled back', () => {
    const scene = new THREE.Scene();
    const skin = createSkin();
    const legs = createLegs(createRig(scene), skin);
    const bedding = createBedding(scene, () => new THREE.MeshPhysicalMaterial());
    for (const kick of [0, 1]) {
      legs(0, kick, 0, 0);
      for (const pulled of [0, 1]) {
        bedding.update(0, 0, 0, kick, pulled, 0);
        for (const side of [-1, 1]) {
          for (const z of [0.34, 0.57]) {
            const top = visibleSurface(
              scene,
              new THREE.Vector3(side * 0.2, 1, z),
              new THREE.Vector3(0, -1, 0),
            );
            expect(top.material === skin).toBe(pulled === 1);
          }
        }
      }
    }
  });
});

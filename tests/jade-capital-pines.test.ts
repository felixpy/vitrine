import { readFileSync } from 'node:fs';
import { DisposableBag } from '@engine/core/disposable';
import type { LoadedGLB } from '@engine/three/asset-loader';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { shots } from '@scenes/three-jade-capital/framing';
import { pineSites } from '@scenes/three-jade-capital/pine-sites';
import { terracePines } from '@scenes/three-jade-capital/pines';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';

it('keeps the two pines inside their local cloud volumes', () => {
  expect(pineSites).toHaveLength(2);
  for (const {
    mist: [dx, dy, dz, radius],
  } of pineSites) {
    expect(Math.hypot(dx, dz)).toBeLessThan(1.8 * radius);
    expect(-dy).toBeGreaterThan(0);
    expect(-dy).toBeLessThan(2 * radius);
  }
});

it('instances one needle spray and packs the distant pine into one draw', () => {
  const file = readFileSync('public/assets/three-jade-capital/pine.glb');
  const glb = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  const node = (name: string) => glb.nodes.find((n: { name: string }) => n.name === name);
  expect(node('StoneWell')).toBeUndefined();
  const primitive = (name: string) => {
    const parts = glb.meshes[node(name).mesh].primitives;
    expect(parts).toHaveLength(1);
    expect(parts[0].extensions.KHR_draco_mesh_compression).toBeDefined();
    return parts[0];
  };
  for (const name of ['Leader', 'Distant']) {
    const positions = glb.accessors[primitive(name).attributes.POSITION];
    expect(positions.min[1]).toBeLessThan(-3);
  }
  const instances = node('Crown').extensions.EXT_mesh_gpu_instancing.attributes;
  const sprays = glb.accessors[instances.TRANSLATION].count;
  expect(sprays).toBeGreaterThan(1000);
  expect(glb.accessors[instances.ROTATION].count).toBe(sprays);
  expect(glb.accessors[instances.SCALE].count).toBe(sprays);
  const triangles = (name: string) => glb.accessors[primitive(name).indices].count / 3;
  expect(triangles('Crown') * sprays).toBeLessThan(300000);
  expect(triangles('Distant')).toBeLessThan(8000);
  const bark = glb.materials[primitive('Leader').material];
  expect(bark.normalTexture).toBeDefined();
  expect(bark.pbrMetallicRoughness.metallicRoughnessTexture).toBeDefined();
  expect(file.length).toBeLessThan(1.25 * 1024 * 1024);
});

it('keeps the detailed tree and its shadow out of distant views after a cut', () => {
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene(),
    disposables = new DisposableBag();
  const source = new THREE.Group();
  const distant = new THREE.Mesh();
  distant.name = 'Distant';
  const wood = new THREE.Mesh();
  wood.name = 'Leader';
  source.add(wood, distant);
  const pine = {
    scene: source,
    getNode: (name: string) => source.getObjectByName(name),
  } as LoadedGLB;
  const update = terracePines({ camera, scene, disposables } as ThreeWebGPUContext, pine);
  const visible = (shot: number) => {
    camera.position.fromArray(shots[shot - 1]!.eye);
    camera.updateMatrixWorld();
    update(0);
    const meshes: string[] = [];
    scene.traverseVisible((part) => {
      if (part instanceof THREE.Mesh) meshes.push(part.name);
    });
    return meshes;
  };
  try {
    expect(visible(11)).toEqual(['Leader']);
    expect(visible(3)).toEqual(['Distant']);
    expect(visible(7)).toEqual([]);
    expect(visible(11)).toEqual(['Leader']);
  } finally {
    disposables.dispose();
    wood.geometry.dispose();
    wood.material.dispose();
    distant.geometry.dispose();
    distant.material.dispose();
  }
});

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three/webgpu';
import { fwidth, length, mx_noise_float, positionLocal, smoothstep } from 'three/tsl';
import { proceduralBumpNormal } from '@engine/three/procedural-bump';

export function finish(color: number, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export function machineFinishes() {
  const shell = new THREE.MeshStandardNodeMaterial({ color: 0xfff3e0, metalness: 0.055 });
  const detail = smoothstep(0.00045, 0.0027, length(fwidth(positionLocal))).oneMinus();
  const grain = mx_noise_float(positionLocal.mul(470)).mul(detail);
  shell.roughnessNode = grain.mul(0.093).add(0.332);
  shell.normalNode = proceduralBumpNormal(grain, 0.000083);
  return {
    shell,
    gasket: finish(0x302c32, 0.49, 0.12),
    silver: finish(0xd0c7c0, 0.26, 0.71),
    steel: finish(0x8b7c73, 0.24, 0.75),
    red: finish(0xc62123, 0.36, 0.13),
    grip: finish(0x811322, 0.58),
  };
}
export type Finishes = ReturnType<typeof machineFinishes>;

export function group(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const root = new THREE.Group();
  root.position.set(x, y, z);
  parent.add(root);
  return root;
}

export function part(
  parent: THREE.Object3D,
  material: THREE.Material,
  geometry: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function plate(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  r: number,
  x = 0,
  y = 0,
  z = 0,
) {
  return part(parent, material, new RoundedBoxGeometry(w, h, d, r > 0.01 ? 3 : 2, r), x, y, z);
}

export function shaft(
  parent: THREE.Object3D,
  material: THREE.Material,
  r: number,
  h: number,
  x = 0,
  y = 0,
  z = 0,
) {
  return part(parent, material, new THREE.CylinderGeometry(r, r, h, r > 0.015 ? 32 : 16), x, y, z);
}

// Only fixed pieces at the same hinge can share a draw.
export function weld(parent: THREE.Group) {
  const piles = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const mesh of parent.children.slice()) {
    if (!(mesh instanceof THREE.Mesh)) continue;
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    mesh.updateMatrix();
    geometry.applyMatrix4(mesh.matrix);
    const pile = piles.get(mesh.material) ?? [];
    pile.push(geometry);
    piles.set(mesh.material, pile);
    parent.remove(mesh);
  }
  for (const [material, pile] of piles) part(parent, material, mergeGeometries(pile));
}

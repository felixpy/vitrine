import * as THREE from 'three/webgpu';
import { smooth } from '../clock';
import { prepareEffect } from '../impact';
import { turn } from './workshop';

export function shower(
  parent: THREE.Group,
  shape: THREE.BufferGeometry,
  colors: number[],
  count: number,
  origin: THREE.Vector3,
) {
  const material = new THREE.MeshStandardMaterial({
    metalness: 0.35,
    roughness: 0.335,
    side: THREE.DoubleSide,
  });
  const group = new THREE.InstancedMesh(shape, material, count);
  parent.add(group);
  group.geometry.addEventListener('dispose', () => group.dispose());
  const setCount = prepareEffect(group);
  const piece = new THREE.Object3D();
  for (let i = 0; i < count; i++) group.setColorAt(i, new THREE.Color(colors[i % colors.length]!));
  return (elapsed: number) => {
    const active = elapsed > 0 && elapsed < 1.94;
    setCount(active ? count : 0);
    if (!active) return;
    for (let i = 0; i < count; i++) {
      const a = turn * i * 0.618;
      const t = Math.max(0, elapsed - 0.011 * i - 0.064);
      const loft = 1.21 + 0.18 * Math.sin(i * 8.22);
      const d = 0.18 * (1 - Math.exp(-3 * t)) * (0.64 + 0.32 * Math.sin(i * 4.16));
      const height = t * (loft - 1.18 * t);
      piece.position.set(d * Math.cos(a), height, d * (0.56 + 0.43 * Math.sin(a))).add(origin);
      piece.rotation.set(i + t * 8, 4.1 * i + 5 * t, 3.3 * i + 3 * t);
      const fade = (1 - smooth(0.76 * loft, 0.846 * loft, t)) * smooth(0, 0.06, t);
      piece.scale.setScalar(fade * (0.83 + 0.21 * Math.sin(i * 3.8)));
      piece.updateMatrix();
      group.setMatrixAt(i, piece.matrix);
    }
    group.instanceMatrix.needsUpdate = true;
  };
}

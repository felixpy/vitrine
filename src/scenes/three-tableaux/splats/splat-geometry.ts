import * as THREE from 'three/webgpu';

export function splatGeometry() {
  const geom = new THREE.InstancedBufferGeometry();
  geom.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geom.setIndex([0, 2, 1, 0, 3, 2]);
  return geom;
}

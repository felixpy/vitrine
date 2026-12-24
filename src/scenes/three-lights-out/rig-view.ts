import * as THREE from 'three/webgpu';
import type { Rig } from './rig';

export function createRigView(scene: THREE.Scene, rig: Rig) {
  const { bones } = rig.skeleton;
  const material = new THREE.MeshBasicMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.94,
  });
  const joints = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 12, 8),
    material,
    bones.length,
  );
  const links = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.8, 1, 1, 8),
    material,
    bones.length - 1,
  );
  for (const mesh of [links, joints]) {
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
  }
  links.renderOrder = 50;
  joints.renderOrder = 51;
  const controls = bones.map((bone, i) => {
    const { name } = bone;
    const bend = name.startsWith('Bend');
    const digit = /^(Thumb|Index|Middle|Ring)/.test(name);
    const radius = bend ? 0.0032 : digit ? 0.0058 : 0.011;
    const color = new THREE.Color(
      name.endsWith('.L') ? 0x37eff7 : name.endsWith('.R') ? 0xff6091 : 0xb297ff,
    );
    const index = i - 1;
    if (index >= 0) links.setColorAt(index, color);
    joints.setColorAt(i, bend ? color : new THREE.Color(0xfff9d8));
    return { bone, radius, index, width: digit ? 0.0023 : 0.0036 };
  });

  const axis = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3(),
    direction = new THREE.Vector3();
  const transform = new THREE.Object3D();
  return (visible: boolean) => {
    joints.visible = links.visible = visible;
    if (!visible) return;
    rig.root.updateMatrixWorld(true);
    for (const [i, { bone, radius, index, width }] of controls.entries()) {
      position.setFromMatrixPosition(bone.matrixWorld);
      transform.position.copy(position);
      transform.scale.setScalar(radius);
      transform.quaternion.identity();
      transform.updateMatrix();
      joints.setMatrixAt(i, transform.matrix);
      if (index < 0) continue;
      direction.setFromMatrixPosition(bone.parent!.matrixWorld).sub(position);
      transform.position.addScaledVector(direction, 0.5);
      transform.scale.set(width, direction.length(), width);
      transform.quaternion.setFromUnitVectors(axis, direction.normalize());
      transform.updateMatrix();
      links.setMatrixAt(index, transform.matrix);
    }
    links.instanceMatrix.needsUpdate = joints.instanceMatrix.needsUpdate = true;
  };
}

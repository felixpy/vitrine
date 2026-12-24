import * as THREE from 'three/webgpu';

const V = THREE.Vector3;
export const armSteps = 16;
export const armSpan = 0.343;
export const shoulderPoint = (side: number) => new V(0.25 * side, 0.341, 0.128);
export const wristOffset = 0.043;
export const shoulderBasis = (side: number) => {
  const normal = new V(0.819 * side, -0.162, 0.553).normalize();
  const tangent = new V(normal.z, 0, -normal.x).normalize();
  return new THREE.Matrix4()
    .makeBasis(tangent, new V().crossVectors(normal, tangent), normal)
    .setPosition(shoulderPoint(side));
};
export const hipHeight = 0.094;
export const ankleHeight = 0.061;
export const hipOffset = 0.132;
export const headPivot = 0.397;
const spinePivot = 0.251;
const unit = new V(1, 1, 1);

// Solve a target in stage space, keeping the bone local to the preceding joint.
const relative = new THREE.Matrix4();
export function aim(
  bone: THREE.Bone,
  target: THREE.Vector3,
  direction: THREE.Quaternion,
  scale = unit,
) {
  const parent = bone.parent!;
  relative.copy(parent.matrixWorld).invert();
  bone.matrixWorld.compose(target, direction, scale);
  bone.matrix.multiplyMatrices(relative, bone.matrixWorld);
  bone.matrix.decompose(bone.position, bone.quaternion, bone.scale);
}

export function createRig(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.name = 'Naiwa';
  scene.add(root);
  const bones: THREE.Bone[] = [];
  const joint = (parent: THREE.Object3D, name: string, x: number, y: number, z: number) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    bones.push(bone);
    parent.add(bone);
    return bone;
  };

  const pelvis = joint(root, 'Pelvis', 0, hipHeight, 0);
  const spine = joint(pelvis, 'Spine', 0, spinePivot - hipHeight, 0);
  const head = joint(spine, 'Head', 0, headPivot - spinePivot, 0);
  const face = new THREE.Group();
  face.position.y = -headPivot;
  head.add(face);

  const sides = ([-1, 1] as const).map((side) => {
    const suffix = side < 0 ? '.L' : '.R';
    const hip = joint(pelvis, 'Hip' + suffix, hipOffset * side, 0, 0.009 * side);
    const knee = joint(hip, 'Knee' + suffix, 0, 0, 0.349);
    const ankle = joint(knee, 'Ankle' + suffix, 0, ankleHeight - hipHeight, 0.174);
    const toe = joint(ankle, 'Toe' + suffix, 0, 0.065, 0.026);
    const shoulder = joint(spine, 'Shoulder' + suffix, 0, 0, 0);
    const basis = shoulderBasis(side);
    shoulder.position.setFromMatrixPosition(basis);
    shoulder.position.y -= spinePivot;
    shoulder.quaternion.setFromRotationMatrix(basis);
    const arm = [shoulder];
    for (let j = 1; j <= armSteps; j++) {
      const name = j === armSteps / 2 ? 'Elbow' : j === armSteps ? 'Wrist' : 'Bend' + j;
      arm.push(joint(arm[j - 1]!, name + suffix, 0, 0, armSpan / armSteps));
    }
    const palm = joint(arm[armSteps]!, 'Palm' + suffix, 0, 0, wristOffset);
    const thumb = joint(palm, 'Thumb' + suffix, -0.019 * side, 0.017, 0.004);
    const fingers = ['Ring', 'Middle', 'Index'].map((name, i) =>
      joint(palm, name + suffix, 0.02 * side, -0.003 + (i - 1) * 0.023, 0.024),
    );
    return { side, hip, knee, ankle, toe, arm, palm, thumb, fingers };
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  // The meshes share one bind space. A fractional joint index interpolates adjacent influences.
  function paint(
    geometry: THREE.BufferGeometry,
    chain: THREE.Bone[],
    weight: (point: THREE.Vector3, index: number) => number,
  ) {
    const positions = geometry.getAttribute('position');
    const indices = new THREE.Uint16BufferAttribute(new Uint16Array(positions.count * 4), 4);
    const weights = new THREE.Float32BufferAttribute(new Float32Array(positions.count * 4), 4);
    const ids = chain.map((bone) => bones.indexOf(bone));
    const point = new V();
    for (let i = 0; i < positions.count; i++) {
      const position = weight(point.fromBufferAttribute(positions, i), i);
      const j = Math.min(chain.length - 2, Math.floor(position));
      const t = position - j;
      if (chain.length > 3) {
        // Cubic weights soften the inside of the elbow without rounding off the grip.
        const a = j > 0 ? (1 - t) ** 3 / 6 : 0,
          b = j + 2 < ids.length ? t ** 3 / 6 : 0;
        indices.setXYZW(i, ids[j - 1] ?? ids[j]!, ids[j]!, ids[j + 1]!, ids[j + 2] ?? ids[j + 1]!);
        weights.setXYZW(i, a, 1 - t - 2 * a + b, t + a - 2 * b, b);
      } else {
        indices.setXY(i, ids[j]!, ids[j + 1]!);
        weights.setXY(i, 1 - t, t);
      }
    }
    geometry.setAttribute('skinIndex', indices);
    geometry.setAttribute('skinWeight', weights);
  }

  function dress(name: string, geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    return mesh;
  }

  function bind(
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    chain: THREE.Bone[],
    weight: (point: THREE.Vector3, index: number) => number,
  ) {
    paint(geometry, chain, weight);
    return dress(name, geometry, material);
  }

  const position = new V();
  const neutral = new V();
  const rotation = new THREE.Quaternion();
  const pose = new THREE.Object3D();
  function bend(struggle: number, sleep: number, reach: number, rock: number) {
    pose.updateMatrix();
    pelvis.position.set(
      0.021 * struggle + 0.029 * reach - 0.008 * rock,
      hipHeight - 0.003 * sleep,
      0.012 * sleep,
    );
    pelvis.rotation.set(-0.022 * sleep, 0.08 * struggle + 0.055 * reach - 0.025 * rock, 0);
    pelvis.updateWorldMatrix(true, false);
    neutral.set(0, spinePivot - hipHeight, 0).applyMatrix4(pelvis.matrixWorld);
    position.set(0, spinePivot, 0).applyMatrix4(pose.matrix).lerp(neutral, 0.28);
    rotation.copy(pelvis.quaternion).slerp(pose.quaternion, 0.72);
    aim(spine, position, rotation);
    position.set(0, headPivot, 0).applyMatrix4(pose.matrix);
    aim(head, position, pose.quaternion, pose.scale);
    face.updateWorldMatrix(false, false);
  }
  return { root, pose, skeleton, pelvis, spine, head, face, sides, bind, paint, dress, bend };
}

export type Rig = ReturnType<typeof createRig>;
export type Limb = Rig['sides'][number];

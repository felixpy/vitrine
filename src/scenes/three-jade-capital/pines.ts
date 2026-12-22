import { pineSites } from './pine-sites';
import type { LoadedGLB } from '@engine/three/asset-loader';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import {
  diffuseColor,
  normalWorld,
  positionGeometry,
  positionLocal,
  sin,
  uniform,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

// The light hitting the pale terrace reaches under the crown. Keep the warm
// return directional so the ridges in the scanned bark still cast relief.
function canopy(source: THREE.MeshStandardMaterial, needles: boolean, breeze: THREE.Node<'float'>) {
  const finish = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    map: source.map,
    normalMap: source.normalMap,
    roughnessMap: source.roughnessMap,
    roughness: source.roughness,
    side: source.side,
    metalness: 0,
  });
  finish.normalScale.copy(source.normalScale);
  const stone = normalWorld.dot(vec3(0.891, -0.437, 0.123)).max(0);
  if (needles) {
    finish.color.setRGB(1.52, 1.283, 1.12);
    const gust = positionLocal.dot(vec3(0.84, 0.721, 0.35)).sub(breeze.mul(1.456));
    const ripple = sin(gust)
      .mul(0.044)
      .add(sin(gust.mul(2.23).add(breeze.mul(0.81))).mul(0.014));
    finish.positionNode = positionLocal.add(
      vec3(0.98, -0.28, 0.027).mul(ripple).mul(positionGeometry.y.max(0)),
    );
    const wrap = normalWorld.y.add(1).mul(0.135);
    finish.emissiveNode = diffuseColor.rgb
      .mul(vec3(0.855, 0.614, 0.396))
      .mul(stone.mul(0.45).add(wrap));
  } else {
    finish.color.setRGB(1.768, 1.58, 1.347);
    finish.emissiveNode = diffuseColor.rgb
      .mul(vec3(0.941, 0.812, 0.61))
      .mul(stone.pow(1.6).mul(1.95).add(0.101));
  }
  return finish;
}

export function terracePines({ scene, camera, disposables }: ThreeWebGPUContext, model: LoadedGLB) {
  const breeze = uniform(0);
  const distant = model.getNode<THREE.Mesh>('Distant');
  if (!distant) throw new Error('Missing distant pine mesh');
  for (const part of model.scene.children) {
    if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshStandardMaterial))
      continue;
    if (part.name === 'Leader' || part instanceof THREE.InstancedMesh) {
      const finish = canopy(part.material, part instanceof THREE.InstancedMesh, breeze);
      part.material.dispose();
      part.material = finish;
    }
  }
  const trees = pineSites.map(({ foot, yaw, scale }) => {
    const tree = new THREE.LOD();
    const close = new THREE.Group();
    tree.position.fromArray(foot);
    tree.rotation.y = yaw;
    tree.scale.setScalar(scale);
    // Shadow and mirror cameras must use the same silhouette as the eye.
    tree.autoUpdate = false;
    tree.updateMatrixWorld();
    for (const source of model.scene.children) {
      if (source === distant) continue;
      const part = source.clone();
      part.layers.enable(2);
      part.castShadow = true;
      part.receiveShadow = true;
      if (part instanceof THREE.InstancedMesh) disposables.track(part);
      close.add(part);
    }
    tree.addLevel(close, 0);
    tree.addLevel(distant.clone(), 180, 0.085);
    tree.addLevel(new THREE.Group(), 720, 0.09);
    scene.add(tree);
    return tree;
  });
  return (time: number) => {
    breeze.value = time;
    for (const tree of trees) tree.update(camera);
  };
}

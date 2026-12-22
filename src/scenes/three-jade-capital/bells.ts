import { packStone } from './shade';
import * as THREE from 'three/webgpu';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { galleryAngle, galleryPoint, type Point } from './layout';
import { Masonry, surface as s } from './masonry';

function castBronze() {
  const b = new Masonry();
  b.turned(
    0,
    0,
    [
      [-0.965, 0.097, s.bronze],
      [-0.93, 0.341, s.bronze],
      [-0.927, 0.357, s.leaf],
      [-0.876, 0.358, s.bronze],
      [-0.839, 0.31, s.edge],
      [-0.747, 0.268, s.bronze],
      [-0.629, 0.248, s.gilt],
      [-0.532, 0.164, s.bronze],
      [-0.505, 0.147, s.leaf],
      [-0.466, 0.068, s.bronze],
      [-0.388, 0.038, s.edge],
      [-0.125, 0.038, s.bronze],
      [-0.117, 0.106, s.leaf],
      [-0.014, 0.122, s.gilt],
      [0.134, 0.129, s.bronze],
    ],
    32,
  );
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    b.turned(
      0.237 * Math.cos(a),
      0.237 * Math.sin(a),
      [
        [-0.748, 0.041, s.leaf],
        [-0.695, 0.057, s.gilt],
        [-0.602, 0.008, s.bronze],
      ],
      7,
    );
  }
  return packStone(b.finish());
}
function clapper() {
  const b = new Masonry();
  b.turned(
    0,
    0,
    [
      [-1.26, 0.001, s.leaf],
      [-1.094, 0.054, s.leaf],
      [-0.72, 0.026, s.bronze],
      [-0.588, 0.044, s.bronze],
      [-0.511, 0.101, s.edge],
      [-0.404, 0.098, s.leaf],
      [-0.341, 0.035, s.bronze],
      [0, 0.029, s.bronze],
    ],
    12,
  );
  b.sheet(6, 12, s.gilt, (u, v) => {
    const x = (2 * u - 1) * Math.sin(Math.PI * v) ** 0.83;
    return [0.123 * x, -0.637 - 0.58 * v, -0.038 * Math.sin(v * Math.PI)];
  });
  return packStone(b.finish());
}

export function eaveBells({ scene, disposables }: ThreeWebGPUContext, stone: THREE.Material) {
  const placements = Array.from({ length: 13 }, (_, i) => {
    const along = -140 + i * 56;
    return {
      at: galleryPoint(along, -3.88, 27.423),
      yaw: -galleryAngle(along),
      phase: i * 1.831,
      last: 0,
    };
  });
  function make(geometry: THREE.BufferGeometry) {
    const group = disposables.track(new THREE.InstancedMesh(geometry, stone, placements.length));
    group.receiveShadow = true;
    group.frustumCulled = false;
    scene.add(group);
    return group;
  }
  const bells = make(castBronze()),
    tongues = make(clapper());
  const m = new THREE.Matrix4(),
    swing = new THREE.Matrix4();
  for (const [i, { at, yaw }] of placements.entries()) {
    bells.setMatrixAt(i, m.makeRotationY(yaw).setPosition(...at));
  }
  return (weather: number, dt: number, ring: (at: Point, pitch: number) => void) => {
    for (const [i, bell] of placements.entries()) {
      const { phase, yaw, at } = bell;
      const gust =
        0.436 +
        0.239 * Math.sin(weather * 0.377 + phase) +
        0.303 * Math.cos(weather * 0.637 - phase * 0.71);
      const arc = gust * Math.sin(weather * 4.63 + phase) * 0.731;
      if (dt > 0 && dt < 0.15 && Math.abs(bell.last) < 0.487 && Math.abs(arc) >= 0.487)
        ring(at, 0.442 + 0.131 * Math.sin(i * 2.41));
      bell.last = arc;
      m.makeRotationY(yaw).setPosition(at[0], at[1] - 0.491, at[2]);
      tongues.setMatrixAt(i, m.multiply(swing.makeRotationZ(arc)));
    }
    tongues.instanceMatrix.needsUpdate = true;
  };
}

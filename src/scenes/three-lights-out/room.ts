import * as THREE from 'three/webgpu';
import { createBedding } from './bedding';
import { createCasework } from './casework';
import { createTextiles } from './textile';
import { finish, group, plate, weld } from './machine-parts';

export function createRoom(scene: THREE.Scene) {
  const headWall = group(scene);
  const grain = createCasework(scene, headWall);
  const textile = createTextiles();
  const room = group(scene);
  const leftWall = group(scene);
  const floor = new THREE.MeshStandardMaterial({ map: grain, color: 0x986347, roughness: 0.72 });
  const oak = new THREE.MeshStandardMaterial({ map: grain, color: 0x744436, roughness: 0.56 });
  const trim = new THREE.MeshStandardMaterial({ map: grain, color: 0x502e29, roughness: 0.55 });
  const board = textile(0x392a2d, 0.78);
  const welt = textile(0x574245, 0.65);
  const mattress = textile(0x4a4345, 0.83);
  const plaster = finish(0xb88a70, 0.98);

  plate(room, trim, 2.6, 0.086, 2.36, 0.024, 0.025, -0.494, 0.44);
  for (let i = 0; i < 12; i++) {
    plate(room, floor, 2.574, 0.022, 0.194, 0.002, 0.025, -0.441, -0.629 + 0.1945 * i);
  }
  plate(headWall, plaster, 2.574, 1.79, 0.089, 0.014, 0.025, 0.465, -0.6745);
  plate(headWall, oak, 2.574, 0.101, 0.032, 0.006, 0.025, -0.38, -0.616);
  plate(headWall, oak, 2.574, 0.016, 0.041, 0.005, 0.025, -0.328, -0.61);
  plate(headWall, oak, 2.585, 0.027, 0.098, 0.008, 0.025, 1.372, -0.6745);

  const plasterShade = finish(0x80584c, 0.94);
  plate(leftWall, plasterShade, 0.089, 1.79, 2.236, 0.013, -1.217, 0.465, 0.488);
  plate(leftWall, oak, 0.032, 0.101, 2.236, 0.006, -1.157, -0.38, 0.488);
  plate(leftWall, oak, 0.041, 0.016, 2.236, 0.005, -1.151, -0.328, 0.488);
  plate(leftWall, oak, 0.098, 0.027, 2.238, 0.007, -1.217, 1.372, 0.488);
  plate(leftWall, oak, 0.093, 1.786, 0.026, 0.006, -1.217, 0.463, 1.604);
  weld(headWall);
  weld(leftWall);
  for (const x of [-0.803, 0.393]) {
    for (const z of [-0.427, 1.327]) {
      plate(room, trim, 0.099, 0.146, 0.099, 0.009, x, -0.357, z);
    }
  }
  plate(room, oak, 1.407, 0.164, 2.063, 0.022, -0.205, -0.222, 0.446);
  plate(room, trim, 1.408, 0.015, 2.064, 0.005, -0.205, -0.281, 0.446);
  plate(room, board, 1.418, 1.144, 0.12, 0.044, -0.205, 0.27, -0.556);
  plate(room, welt, 1.39, 1.132, 0.119, 0.046, -0.205, 0.268, -0.548);
  plate(room, board, 1.373, 1.12, 0.113, 0.043, -0.205, 0.267, -0.54);
  plate(room, mattress, 1.39, 0.18, 1.958, 0.044, -0.205, -0.09, 0.478);
  plate(room, welt, 1.392, 0.024, 1.96, 0.011, -0.205, -0.088, 0.478);
  for (const part of room.children) {
    if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshPhysicalMaterial))
      continue;
    const uv = part.geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 8);
  }
  weld(room);
  const bedding = createBedding(scene, textile);
  return {
    ...bedding,
    cutaway(camera: THREE.Camera) {
      leftWall.visible = camera.position.x > -1.15;
      headWall.visible = camera.position.z > -0.625;
    },
  };
}

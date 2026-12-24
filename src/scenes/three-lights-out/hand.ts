import * as THREE from 'three/webgpu';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth } from './clock';

function union(a: number, b: number, width: number) {
  const t = Math.max(0, width - Math.abs(a - b));
  return Math.min(a, b) - (t * t) / (4 * width);
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

// Neutral grasp in millimetres. Positive z faces the camera island and negative z faces the glass.
function grip(x: number, y: number, z: number) {
  const u = -x;
  const wrist = smooth(0, 43, x);
  const taper = smooth(0, 49, u);
  const side = Math.max(0, u - 3);
  const palm =
    Math.sqrt(
      (side * 0.96) ** 2 +
        ((y + 0.8 * (1 - wrist)) / (1.086 - 0.086 * wrist)) ** 2 +
        ((z - taper * 8) / (0.871 + 0.129 * wrist)) ** 2,
    ) - 40;
  const thumb = clamp((u + 5) / 67);
  const pinch =
    Math.hypot(
      u + 5 - 67 * thumb,
      y - 17 - 19 * thumb,
      z + 13 + 7.2 * thumb + 11 * Math.sin(Math.PI * thumb),
    ) -
    20.5 +
    6.5 * thumb;
  let fingers = 100;
  for (let n = -1; n <= 1; n++) {
    const span = 51 - 5 * n * n + 2.9 * n;
    const t = clamp((u - 15) / span);
    const dx = u - 15 - span * t;
    const dy = y + 3 - n * (19 + 10.5 * t) + 2.8 * Math.sin(t * Math.PI);
    const dz = z - 12 - 9.1 * t - 11 * Math.sin(Math.PI * t);
    const finger = Math.sqrt(dx * dx + dy * dy + dz * dz) - 18 + 4.6 * t;
    fingers = union(fingers, finger, 2.2);
  }
  const hand = union(union(palm, pinch, 16), fingers, 14);
  const phone = Math.max(41 - u, Math.abs(z) - 8.1);
  return -union(-hand, phone, 4.8);
}

export function sculptHand(skin: THREE.Material) {
  // Leave a full open ring for the forearm rather than capping the wrist under the palm.
  const size = 72;
  const volume = new MarchingCubes(size, skin, false, false, 48000);
  volume.isolation = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        volume.setCell(x, y, z, -grip(2 * x - 97, 2 * y - 72, 2 * z - 72));
      }
    }
  }
  volume.update();
  const surface = new THREE.BufferGeometry();
  surface.setAttribute(
    'position',
    new THREE.BufferAttribute(volume.positionArray.slice(0, 3 * volume.count), 3),
  );
  volume.geometry.dispose();
  surface.scale(0.072, 0.072, 0.072).translate(-0.025, 0, 0);
  const hand = mergeVertices(surface, 0.0000001);
  surface.dispose();
  hand.computeBoundingBox();
  return hand;
}

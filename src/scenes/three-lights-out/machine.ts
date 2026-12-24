import * as THREE from 'three/webgpu';
import { createArm } from './arm';
import { createLauncher } from './launcher';
import { machineFinishes } from './machine-parts';
import { enclosure, type Display } from './alarm';
interface Mechanism {
  tip: THREE.Vector3;
  rotation: THREE.Quaternion;
  open: number;
  extension: number;
  deploy: number;
  tap: number;
  display: Display;
}

export function createMachine(scene: THREE.Scene, face: THREE.Group) {
  const f = machineFinishes();
  const display = enclosure(scene, f);
  const arm = createArm(scene, f);
  const launch = createLauncher(scene, f, face);
  return {
    update(pose: Mechanism) {
      arm(pose.tip, pose.rotation, pose.open);
      launch(pose.deploy, pose.extension);
      display(pose.display, pose.tap);
    },
  };
}

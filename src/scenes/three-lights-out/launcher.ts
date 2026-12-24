import * as THREE from 'three/webgpu';
import { frontY, roundedPanel } from './alarm';
import { createGlove } from './glove';
import { finish, group, part, plate, shaft, weld, type Finishes } from './machine-parts';
import { cheekClearance } from './naiwa';
import { smooth } from './clock';

const half = Math.PI / 2;
const casingRadius = 0.023;
const lip = 0.081;
const folded = 0.174;
const stowed = 0.063;

function cartridge(scene: THREE.Scene, f: Finishes) {
  const piston = group(scene, 0.742, 0.17 + frontY, 0.051);
  const slide = group(piston);
  shaft(slide, f.silver, 0.026, 1, 0, 0.5);
  shaft(slide, f.steel, 0.035, 0.682, 0, 0.341);
  shaft(slide, f.gasket, 0.0365, 0.072, 0, 0.651);
  shaft(slide, f.silver, 0.0365, 0.031, 0, 0.709);
  shaft(slide, f.steel, 0.029, 0.106, 0, 0.941);
  weld(slide);
  const axis = new THREE.Vector3(0, 1, 0);
  const bearing = new THREE.Vector3();
  const mount = group(piston);
  shaft(mount, f.gasket, 0.036, 0.006, 0, 0, -0.032).rotation.x = half;
  shaft(mount, f.silver, 0.032, 0.004, 0, 0, -0.035).rotation.x = half;
  const jacket = group(mount);
  const section = roundedPanel(0.059, 0.09, 0.012);
  const hole = new THREE.Path();
  hole.absarc(0, 0, casingRadius, 0, Math.PI * 2);
  section.holes.push(hole);
  const housing = new THREE.ExtrudeGeometry(section, {
    depth: 0.15,
    bevelSize: 0.0015,
    bevelThickness: 0.0015,
    bevelSegments: 3,
    curveSegments: 24,
  });
  part(jacket, f.shell, housing.rotateY(half), -0.075);
  const bore = new THREE.CylinderGeometry(casingRadius, casingRadius, 0.155, 56, 1, true);
  part(jacket, f.gasket, bore.scale(-0.97, 1, 0.97).rotateZ(half));
  shaft(jacket, f.steel, 0.024, 0.004, 0.075).rotation.z = half;
  for (const [x, r, w, mat] of [
    [-0.076, 0.027, 0.0026, f.steel],
    [-0.079, 0.0245, 0.0021, f.silver],
  ] as const) {
    part(jacket, mat, new THREE.TorusGeometry(r, w, 12, 64).rotateY(half), x);
  }

  const vents = roundedPanel(0.165, 0.0965, 0.012);
  for (let i = -3; i <= 3; i++) {
    const vent = new THREE.Path();
    const x = i * 0.015;
    const height = 0.026 - 0.0015 * Math.abs(i);
    vent.absarc(x, height, 0.0049, 0, Math.PI);
    vent.absarc(x, -height, 0.0049, Math.PI, 2 * Math.PI);
    vent.closePath();
    vents.holes.push(vent);
  }
  plate(jacket, f.gasket, 0.16, 0.092, 0.003, 0.001, 0, 0, 0.031);
  const front = new THREE.ExtrudeGeometry(vents, {
    depth: 0.0045,
    bevelSize: 0.0014,
    bevelThickness: 0.0014,
    bevelSegments: 4,
    curveSegments: 10,
  });
  part(jacket, f.shell, front, 0, 0, 0.032);
  weld(jacket);

  return {
    mount,
    present(amount: number) {
      const out = smooth(0, 0.78, amount);
      const turn = smooth(0.53, 1, amount);
      mount.position.y = 0.012 * turn;
      mount.position.z = 0.031 + 0.125 * out;
      mount.rotation.set(0, -0.154 * turn, -0.46 * turn, 'YXZ');
      slide.visible = mount.position.z > 0.036;
      if (slide.visible) {
        bearing.set(0, 0, -0.032).applyQuaternion(mount.quaternion).add(mount.position);
        slide.scale.y = bearing.length();
        slide.quaternion.setFromUnitVectors(axis, bearing.normalize());
      }
    },
  };
}

function spring(parent: THREE.Group) {
  const turns = 8;
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: turns * 32 + 1 }, (_, i) => {
      const a = (i * Math.PI) / 16,
        t = i / (turns * 32);
      const r = 0.015 + 0.0155 * smooth(0.03, 0.19, t);
      return new THREE.Vector3(-0.252 * t, r * Math.cos(a), r * Math.sin(a));
    }),
  );
  const coil = part(
    parent,
    finish(0xece6d8, 0.28, 0.69),
    new THREE.TubeGeometry(curve, 288, 0.0054, 12),
    0.004,
  );
  return (travel: number) => {
    coil.visible = travel > 0;
    const diameter = 0.46 + 0.54 * smooth(0.015, 0.113, travel);
    coil.scale.set(Math.max(0.001, travel + 0.004) / 0.252, diameter, diameter);
  };
}

export function createLauncher(scene: THREE.Scene, f: Finishes, face: THREE.Group) {
  const { mount, present } = cartridge(scene, f);
  const port = group(mount, -lip);
  port.name = 'Muzzle';
  const extend = spring(port);
  const hub = group(port);
  shaft(hub, f.steel, 0.046, 0.018).rotation.z = half;
  shaft(hub, f.silver, 0.039, 0.008, -0.01).rotation.z = half;
  const glove = createGlove();
  glove.name = 'Glove';
  port.add(glove);
  const stop = cheekClearance(glove, face);

  return (amount: number, extension: number) => {
    present(amount);
    const open = Math.min(1, extension);
    const pressure = smooth(1, 1.15, extension);
    const width = folded + (0.951 - folded) * smooth(0.268, 0.799, open);
    glove.scale.set(
      width * (1 - 0.092 * pressure),
      width * (1 + 0.042 * pressure),
      width * (1 + 0.04 * pressure),
    );
    glove.rotation.x = 0.174 + 0.347 * extension;
    const limit = 0.249 + 0.108 * pressure;
    let travel = (limit + stowed) * open - stowed;
    if (open > 0.73) travel = stop(port, travel, 0.013 * width);
    extend(travel);
    glove.position.x = -travel - 0.013 * width;
    hub.position.x = -travel;
    hub.scale.setScalar(width);
  };
}

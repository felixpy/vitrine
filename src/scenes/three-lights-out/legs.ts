import * as THREE from 'three/webgpu';
import { surface } from './sculpt';
import { ankleHeight, hipHeight, hipOffset, type Rig } from './rig';
import { tips, yellow } from './skin';
import { smooth } from './clock';

function hindleg() {
  // Cross sections through the hip, bent knee, calf and heel. The underside flattens under load.
  const cuts = [
    [-0.047, 0.102, 0, 0],
    [0.021, 0.108, 0.073, 0.09],
    [0.107, 0.115, 0.104, 0.116],
    [0.191, 0.093, 0.109, 0.106],
    [0.267, 0.091, 0.11, 0.092],
    [0.353, 0.115, 0.099, 0.109],
    [0.401, 0.111, 0.098, 0.095],
    [0.454, 0.077, 0.081, 0.078],
    [0.481, 0.061, 0.067, 0.062],
    [0.519, 0.058, 0.066, 0.057],
    [0.562, 0.051, 0.059, 0.052],
    [0.578, 0.052, 0, 0],
  ] as const;
  const axis = new THREE.CatmullRomCurve3(cuts.map(([z, y]) => new THREE.Vector3(0, y, z)));
  const radii = new THREE.CatmullRomCurve3(cuts.map(([, , a, b]) => new THREE.Vector3(a, b, 0)));
  const geometry = surface(72, 58, (u, v) => {
    const centre = axis.getPoint(v);
    const r = radii.getPoint(v);
    const a = 2 * Math.PI * u;
    const x = -0.92 * r.x * Math.sin(a);
    const y = (centre.y + r.y * Math.cos(a)) * (0.8 + 0.18 * smooth(0.384, 0.49, centre.z));
    return new THREE.Vector3(x, Math.max(-0.003, y), centre.z);
  });
  const p = geometry.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  const tint = new THREE.Color();
  const paw = new THREE.Color(tips);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i),
      z = p.getZ(i);
    const shade = (0.34 + 0.66 * smooth(0, 0.143, y)) * (1 - 0.22 * smooth(0.39, 0.47, z));
    tint
      .set(yellow)
      .lerp(paw, smooth(0.425, 0.518, z))
      .multiplyScalar(shade);
    colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
  geometry.setAttribute('color', colors);
  return geometry;
}

function makeFoot() {
  const bell = (v: number) => Math.exp(-v * v);
  const geometry = surface(112, 64, (u, v) => {
    const a = (u - 0.5) * Math.PI * 2;
    const b = (v - 0.5) * Math.PI;
    const width = Math.cos(b) ** 0.86;
    const t = Math.sin(b);
    const x = 0.081 * Math.sin(a) * width * (1 + 0.078 * t);
    const toe = 0.99 * bell(x / 0.0235) + 0.82 * bell((Math.abs(x) - 0.045) / 0.021);
    const groove = bell((Math.abs(x) - 0.0238) / 0.007);
    const curl = smooth(0.15, 0.866, t);
    const height = 0.089 * t + 0.019 + curl * (0.012 * toe - 0.012 * groove);
    const sole = Math.cos(a);
    const pad = (0.02 * toe - 0.007 * groove) * bell((t - 0.62) / 0.397) * Math.max(0, sole);
    const z =
      0.021 + 0.061 * width * sole + pad - 0.008 * bell((t - 0.306) / 0.091) * Math.max(0, sole);
    return new THREE.Vector3(x, height, z);
  });
  const p = geometry.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3 * p.count), 3);
  const sole = new THREE.Color('#a48d62'),
    tint = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const groove = bell((Math.abs(x) - 0.0238) / 0.008) * smooth(0.039, 0.089, y);
    const shade = (0.63 + 0.37 * smooth(-0.054, 0.018, y)) * (1 - 0.23 * groove);
    tint
      .set(tips)
      .lerp(sole, smooth(0.052, 0.084, z))
      .multiplyScalar(shade);
    colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
  geometry.setAttribute('color', colors);
  return geometry;
}

export function createLegs(rig: Rig, skin: THREE.Material) {
  for (const { side, hip, knee, ankle, toe } of rig.sides) {
    const x = side * hipOffset,
      z = side * 0.009;
    const leg = hindleg().translate(x, 0, z);
    rig.bind(
      'Leg' + side,
      leg,
      skin,
      [hip, knee, ankle],
      (point) => smooth(0.254, 0.417, point.z - z) + smooth(0.453, 0.576, point.z - z),
    );
    const foot = makeFoot().translate(x, ankleHeight, 0.523 + z);
    rig.bind('Foot' + side, foot, skin, [ankle, toe], (point) =>
      smooth(0.028, 0.104, point.y - ankleHeight),
    );
  }

  return (shift: number, kick: number, sleep: number, reach: number) => {
    for (const { side, hip, knee, ankle, toe } of rig.sides) {
      const flex = kick * (side === 1 ? 0.78 : 1);
      const turn = rig.pelvis.rotation.y;
      hip.rotation.set(
        -0.036 * flex - 0.008 * sleep,
        side * (0.117 + 0.014 * sleep + 0.031 * flex) - turn - 0.039 * reach,
        0,
      );
      hip.position.y = hipHeight - rig.pelvis.position.y;
      knee.rotation.x = 0.012 * shift - 0.043 * flex;
      ankle.rotation.set(
        0.522 + 0.17 * sleep - 0.239 * flex,
        side * 0.045,
        side * (-0.133 - 0.114 * sleep),
      );
      toe.rotation.x = -0.165 * flex + 0.067 * sleep;
    }
  };
}

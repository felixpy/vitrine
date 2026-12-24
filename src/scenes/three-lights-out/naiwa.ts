import * as THREE from 'three/webgpu';
import { createSkin, yellow } from './skin';
import { smooth } from './clock';
import { createEye, createMouth } from './expression';
import { createLegs } from './legs';
import { createMask } from './mask';
import { surface } from './sculpt';
import { createRig } from './rig';
import { bindCharacter, socketCoordinates } from './anatomy';

const { sin, cos, PI, exp, sqrt } = Math;
const bell = (d: number) => exp(-d * d);

// A single continuous profile from haunches to crown. The front surface also locates the lip crease.
const outline = [
  [0, -0.043, 0.018],
  [0.148, -0.024, 0.015],
  [0.22, 0.058, 0.012],
  [0.268, 0.167, 0.009],
  [0.259, 0.253, 0.002],
  [0.234, 0.33, -0.003],
  [0.221, 0.382, -0.006],
  [0.218, 0.456, -0.004],
  [0.212, 0.533, -0.002],
  [0.205, 0.61, -0.003],
  [0.183, 0.684, -0.005],
  [0.132, 0.743, -0.008],
  [0.067, 0.773, -0.01],
  [0, 0.781, -0.011],
] as const;
const profile = new THREE.CatmullRomCurve3(outline.map(([r, y, z]) => new THREE.Vector3(r, y, z)));
const levels = Array.from({ length: 512 }, (_, i) => profile.getPoint(i / 511));

function depth(x: number, y: number, r: number, centre: number, f: number) {
  const cheek = bell((Math.abs(x) - 0.13) / 0.063) * bell((y - 0.477) / 0.053);
  const muzzle = bell(x / 0.125) * bell((y - 0.465) / 0.061);
  const chest = bell((y - 0.181) / 0.153);
  const socket = Math.hypot(Math.abs(x) - 0.114, y - 0.545);
  const eye = -0.007 * bell(socket / 0.047) + 0.0024 * bell((socket - 0.049) / 0.012);
  const flank = 0.958 + 0.046 * chest;
  return (
    centre + f * r * flank + Math.max(0, f) * (0.016 * cheek + 0.048 * muzzle + 0.033 * chest + eye)
  );
}

function lipZ(x: number, y: number) {
  const k = levels.findIndex((p) => p.y >= y);
  const a = levels[k - 1]!,
    b = levels[k]!;
  const t = (y - a.y) / (b.y - a.y);
  const r = a.x + (b.x - a.x) * t;
  return depth(x, y, r, a.z + (b.z - a.z) * t, sqrt(1 - (x / r) ** 2));
}

function cheekGap(p: THREE.Vector3) {
  let lo = 0;
  let hi = levels.length - 1;
  while (lo + 1 < hi) {
    const mid = (hi + lo) >> 1;
    if (levels[mid]!.y < p.y) lo = mid;
    else hi = mid;
  }
  const a = levels[lo]!,
    b = levels[hi]!;
  const t = (p.y - a.y) / (b.y - a.y);
  const r = a.x + (b.x - a.x) * t;
  const z = a.z + (b.z - a.z) * t;
  const halfDepth = depth(p.x, p.y, r, z, 1) - z;
  return Math.hypot(p.x, ((p.z - z) * r) / halfDepth) - r;
}

// Intersect the leather's leading edge with the same cross-sections that sculpt the cheek.
export function cheekClearance(glove: THREE.Group, face: THREE.Group) {
  const samples: THREE.Vector3[] = [];
  const mitt = glove.children[0] as THREE.Mesh;
  const vertices = mitt.geometry.getAttribute('position');
  for (let i = 0; i < vertices.count; i += 2) {
    if (vertices.getX(i) < -0.209)
      samples.push(new THREE.Vector3().fromBufferAttribute(vertices, i));
  }
  const transform = new THREE.Matrix4();
  const direction = new THREE.Vector3();
  const point = new THREE.Vector3();
  const test = new THREE.Vector3();
  return (port: THREE.Group, stroke: number, cuff: number) => {
    port.updateWorldMatrix(true, false);
    transform.copy(face.matrixWorld).invert().multiply(port.matrixWorld);
    direction.set(-1, 0, 0).applyMatrix4(transform).sub(point.setFromMatrixPosition(transform));
    for (const sample of samples) {
      point.copy(sample).multiply(glove.scale).applyQuaternion(glove.quaternion);
      point.x -= cuff;
      point.applyMatrix4(transform);
      const gap = (d: number) => cheekGap(test.copy(point).addScaledVector(direction, d));
      if (gap(stroke) >= 0.00065) continue;
      let lo = 0,
        hi = stroke;
      for (let i = 0; i < 12; i++) {
        const mid = (hi + lo) / 2;
        if (gap(mid) > 0.00065) lo = mid;
        else hi = mid;
      }
      stroke = lo;
    }
    return stroke;
  };
}

function torso() {
  const geometry = surface(200, 156, (u, v) => {
    const { rx, ry } = socketCoordinates(u, v);
    const { x: r, y, z } = profile.getPoint(ry);
    const a = (rx - 0.5) * 2 * PI;
    const x = r * sin(a);
    return new THREE.Vector3(x, y, depth(x, y, r, z, cos(a)));
  });
  const p = geometry.getAttribute('position');
  const tint = new THREE.BufferAttribute(new Float32Array(3 * p.count), 3);
  const gold = new THREE.Color(yellow);
  const cream = new THREE.Color('#ffe8bc');
  const blush = new THREE.Color('#fa745d');
  const color = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const edge = (x / 0.185) ** 2 + ((y - 0.116) / 0.231) ** 2;
    const patch = z > 0 ? 1 - smooth(0.869, 1.063, edge) : 0;
    const cheek = bell((Math.abs(x) - 0.141) / 0.041) * bell((y - 0.478) / 0.029);
    const socket = Math.hypot(Math.abs(x) - 0.114, y - 0.545);
    color
      .copy(gold)
      .lerp(cream, patch)
      .lerp(blush, z > 0 ? 0.66 * cheek : 0);
    const neck = bell((y - 0.392) / 0.053) * bell(x / 0.157);
    const arm = bell((Math.abs(x) - 0.208) / 0.084) * bell((y - 0.269) / 0.145);
    const shade =
      1 -
      (0.088 * neck + 0.36 * bell(socket / 0.052)) * smooth(0.05, 0.16, z) -
      0.09 * arm * smooth(-0.105, 0.042, z);
    color.multiplyScalar((0.59 + 0.41 * smooth(0, 0.18, y)) * shade);
    tint.setXYZ(i, color.r, color.g, color.b);
  }
  geometry.setAttribute('color', tint);
  return geometry;
}

export function createNaiwa(scene: THREE.Scene) {
  const rig = createRig(scene);
  const body = rig.face;
  const skin = createSkin();
  const { trunk, relaxShoulders } = bindCharacter(rig, torso(), skin);
  const legs = createLegs(rig, skin);
  const left = createEye(body, -1, skin);
  const right = createEye(body, 1, skin);
  const mouth = createMouth(body, lipZ);
  const mask = createMask(body);
  return {
    rig,
    trunk,
    relaxShoulders,
    skin,
    mask,
    legs,
    face(blink: number, look: number, level: number, smile: number, dizzy = 0) {
      left(blink, look + 0.42 * dizzy, level + dizzy);
      right(blink, look - 0.42 * dizzy, level - 0.59 * dizzy);
      mouth(smile);
    },
  };
}

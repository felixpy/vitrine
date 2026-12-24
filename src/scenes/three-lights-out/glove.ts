import { fwidth, length, mx_noise_float, positionLocal, smoothstep } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { proceduralBumpNormal } from '@engine/three/procedural-bump';

// Transverse cuts in millimetres, from the striking surface back to the spring mount.
type Cut = [x: number, top: number, bottom: number, back: number, palm: number];
type Panel = (u: number, angle: number) => THREE.Vector3;
const turn = Math.PI * 2;
const bell = (d: number) => Math.exp(-d * d);

function panel(cuts: Cut[], gather = false): Panel {
  const centres = new THREE.CatmullRomCurve3(
    cuts.map(([x, t, b, f, p]) => new THREE.Vector3(x, (t + b) / 2, (f + p) / 2)),
    false,
    'catmullrom',
  );
  const radii = new THREE.CatmullRomCurve3(
    cuts.map(([, t, b, f, p]) => new THREE.Vector3(0, (t - b) / 2, (f - p) / 2)),
    false,
    'catmullrom',
  );
  return (u, angle) => {
    const point = centres.getPoint(u);
    const radius = radii.getPoint(u);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    point.y += radius.y * c;
    point.z += radius.z * s;
    if (gather) {
      const { x, y } = point;
      const knuckles = bell((x + 158 - 0.003 * y * y) / 10);
      point.z += 17 * knuckles * Math.max(0, -s) ** 3;
      const tension = bell((x + 69 + 8 * c) / 26);
      point.z +=
        tension *
        (1.2 * Math.sin(10 * angle + x * 0.08) + 0.68 * Math.cos(19 * angle - 0.05 * x)) *
        s;
    }
    return point.multiplyScalar(0.001);
  };
}

function shell(sample: Panel, sections: number, sides: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= sections; i++) {
    const pole = i === 0 || i === sections;
    for (let j = 0; j < (pole ? 1 : sides); j++) {
      const point = sample(i / sections, (turn * j) / sides);
      positions.push(point.x, point.y, point.z);
    }
  }
  for (let i = 0; i < sections; i++) {
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      const left = 1 + (i - 1) * sides;
      const right = left + sides;
      if (i > 0) indices.push(left + j, left + k, right + (i === sections - 1 ? 0 : j));
      if (i < sections - 1) indices.push(i === 0 ? 0 : left + k, right + k, right + j);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createGlove(): THREE.Group {
  const group = new THREE.Group();
  const leather = new THREE.MeshStandardNodeMaterial({ color: 0xe41a27 });
  const footprint = length(fwidth(positionLocal));
  const grain = mx_noise_float(positionLocal.mul(630)).mul(
    smoothstep(0.00045, 0.002, footprint).oneMinus(),
  );
  leather.normalNode = proceduralBumpNormal(grain, 0.00016);
  leather.roughnessNode = grain.mul(0.1).add(0.38);
  const binding = new THREE.MeshStandardMaterial({ color: 0x9d111d, roughness: 0.45 });
  const thread = new THREE.MeshStandardMaterial({ color: 0xff7262, roughness: 0.65 });
  function attach(geo: THREE.BufferGeometry, mat: THREE.Material) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
  }

  const mitt = panel(
    [
      [-263, 3, 3, -3, -3],
      [-260, 36, -28, 24, -29],
      [-246, 68, -58, 56, -59],
      [-219, 94, -77, 79, -82],
      [-184, 109, -87, 92, -90],
      [-150, 111, -85, 95, -81],
      [-116, 103, -79, 88, -70],
      [-86, 86, -66, 74, -58],
      [-58, 60, -53, 54, -51],
      [-33, 52, -49, 46, -49],
      [-26, 0, 0, 0, 0],
    ],
    true,
  );
  const thumb = panel([
    [-220, -54, -54, -27, -27],
    [-215, -37, -74, -6, -46],
    [-196, -22, -96, 20, -60],
    [-164, -20, -108, 34, -65],
    [-131, -26, -105, 37, -69],
    [-102, -26, -88, 33, -65],
    [-76, -13, -66, 25, -54],
    [-40, -29, -29, -6, -6],
  ]);
  const cuff = panel([
    [-63, 0, 0, 0, 0],
    [-62, 55, -55, 50, -50],
    [-59, 62, -62, 54, -54],
    [-52, 65, -65, 58, -58],
    [-30, 66, -66, 60, -60],
    [-10, 65, -65, 59, -59],
    [-3, 61, -61, 55, -55],
    [0, 53, -53, 48, -48],
    [0, 0, 0, 0, 0],
  ]);
  attach(shell(mitt, 72, 60), leather);
  attach(shell(thumb, 32, 32), leather);
  attach(shell(cuff, 32, 48), leather);
  const stitches: THREE.Matrix4[] = [];
  const axis = new THREE.Vector3(0, 1, 0);
  function seam(curve: (t: number) => THREE.Vector3, closed: boolean, sewn: boolean) {
    const path = new THREE.CatmullRomCurve3(
      Array.from({ length: closed ? 48 : 49 }, (_, i) => curve(i / 48)),
      closed,
    );
    attach(new THREE.TubeGeometry(path, 72, 0.00155, 6, closed), binding);
    if (!sewn) return;
    const n = Math.floor(path.getLength() / 0.006);
    for (let j = 0; j < n; j++) {
      const a = path.getPointAt(j / n);
      const b = path.getPointAt((j + 0.64) / n);
      const direction = b.clone().sub(a);
      stitches.push(
        new THREE.Matrix4().compose(
          a.lerp(b, 0.5),
          new THREE.Quaternion().setFromUnitVectors(axis, direction.clone().normalize()),
          new THREE.Vector3(1, direction.length(), 1),
        ),
      );
    }
  }
  seam((t) => mitt(t * 0.8, 0.14 + t * 0.17), false, true);
  seam((t) => mitt(t * 0.8, Math.PI + t * 0.23), false, false);
  seam((t) => thumb(t * 0.87, 2.25), false, false);
  for (const u of [0.35, 0.66]) seam((t) => cuff(u, t * turn), true, true);
  const sewing = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.00168, 0.00168, 1, 6, 1, true),
    thread,
    stitches.length,
  );
  stitches.forEach((matrix, i) => sewing.setMatrixAt(i, matrix));
  sewing.receiveShadow = true;
  group.add(sewing);
  return group;
}

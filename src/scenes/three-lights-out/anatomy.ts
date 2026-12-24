import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth } from './clock';
import { sculptHand } from './hand';
import { createShoulder, capRows } from './shoulder';
import {
  armSpan,
  armSteps,
  headPivot,
  shoulderBasis,
  wristOffset,
  type Limb,
  type Rig,
} from './rig';
import { tips, yellow } from './skin';

const rows = 156,
  cols = 200;
const shoulder = 35,
  level = 94,
  halfWidth = 13,
  halfHeight = 16;
const circumference = 2 * Math.PI;
const pigmentation = (distance: number) => smooth(0.826, 1.105, distance / armSpan);
type Ring = { index: number; angle: number }[];

// Round the four corners of a grid patch before cutting it from the torso.
export function socketCoordinates(u: number, v: number) {
  const side = u < 0.5 ? -1 : 1;
  const x = ((u - 0.5) * cols - shoulder * side) / halfWidth;
  const y = ((v - 1) * rows + level) / halfHeight;
  const d = Math.max(Math.abs(x), Math.abs(y));
  if (!d || d > 1.84) return { rx: u, ry: v };
  const k = (d / Math.hypot(x, y) - 1) * (1 - smooth(1, 1.84, d));
  return { rx: u + (k * x * halfWidth) / cols, ry: v + (k * y * halfHeight) / rows };
}

function socket(side: number) {
  const ring = [];
  for (let j = -halfHeight; j <= halfHeight; j++) {
    for (let i = -halfWidth; i <= halfWidth; i++) {
      if (Math.abs(i) < halfWidth && Math.abs(j) < halfHeight) continue;
      const index = (level - j) * (cols + 1) + cols / 2 + shoulder * side + i;
      const angle = Math.atan2(j / halfHeight, i / halfWidth);
      const dx = Math.abs(i) === halfWidth ? Math.sign(i) : 0;
      const dy = Math.abs(j) === halfHeight ? Math.sign(j) : 0;
      ring.push({ index, angle, outer: index + dx - (cols + 1) * dy });
    }
  }
  return ring.toSorted((a, b) => a.angle - b.angle);
}

function triangle(faces: number[], a: number, b: number, c: number) {
  if (a !== b && b !== c && a !== c) faces.push(a, b, c);
}

function cutSockets(body: THREE.BufferGeometry) {
  const vertex = (row: number, column: number) =>
    row * (cols + 1) + (row === 0 || row === rows ? 0 : column % cols);
  const faces: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (
        Math.abs(j + 0.5 - level) < halfHeight &&
        Math.abs(Math.abs(i + 0.5 - cols / 2) - shoulder) < halfWidth
      )
        continue;
      const a = vertex(j, i),
        b = vertex(j + 1, i);
      const c = vertex(j + 1, i + 1),
        d = vertex(j, i + 1);
      triangle(faces, a, b, d);
      triangle(faces, b, c, d);
    }
  }
  body.setIndex(faces);
  body.deleteAttribute('uv');
  body.deleteAttribute('normal');
}

// Zip contours of different resolutions by polar angle, sharing the actual boundary vertices.
function bridge(faces: number[], a: Ring, b: Ring) {
  const next = (ring: Ring, i: number) =>
    ring[i % ring.length]!.angle + (i >= ring.length ? circumference : 0);
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const ai = a[i % a.length]!.index;
    const bj = b[j % b.length]!.index;
    if (j === b.length || (i < a.length && next(a, i + 1) < next(b, j + 1))) {
      faces.push(ai, a[++i % a.length]!.index, bj);
    } else {
      faces.push(ai, b[++j % b.length]!.index, bj);
    }
  }
}

function forearm(rig: Rig, limb: Limb, body: THREE.BufferGeometry, base: number, faces: number[]) {
  const { side, arm } = limb;
  const bind = shoulderBasis(side);
  const rim = socket(side);
  const sections = armSteps * 4;
  const count = (sections + 1) * rim.length;
  const positions = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
  const point = new THREE.Vector3();
  const elbow = new THREE.Color(yellow);
  const brown = new THREE.Color(tips);
  const color = new THREE.Color();
  const geometry = new THREE.BufferGeometry();
  let prev: Ring = rim;
  for (let j = 0; j <= sections; j++) {
    const t = j / sections;
    const radius =
      0.069 -
      0.009 * smooth(0, 0.45, t) +
      0.0025 * Math.exp(-(((t - 0.62) / 0.18) ** 2)) -
      0.02 * smooth(0.605, 1.046, t);
    color.copy(elbow).lerp(brown, pigmentation(t * (armSpan - 0.013)));
    const next = rim.map(({ angle }, i) => {
      const k = j * rim.length + i;
      point
        .set(Math.cos(angle) * radius, Math.sin(angle) * radius, t * (armSpan - 0.013))
        .applyMatrix4(bind);
      positions.setXYZ(k, point.x, point.y, point.z);
      if (j < capRows)
        color
          .fromBufferAttribute(body.getAttribute('color'), rim[i]!.index)
          .lerp(elbow, smooth(0, capRows, j + 1));
      colors.setXYZ(k, color.r, color.g, color.b);
      return { angle, index: k + base };
    });
    bridge(faces, prev, next);
    prev = next;
  }
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', colors);
  rig.paint(geometry, arm, (_, i) =>
    i < capRows * rim.length ? 0 : Math.floor(i / rim.length) / 4,
  );
  return {
    geometry,
    wrist: prev,
    offset: base + count,
    shoulder: (mesh: THREE.SkinnedMesh) => createShoulder(mesh, arm[0]!, base, rim),
  };
}

function palmPatch(
  rig: Rig,
  limb: Limb,
  shape: THREE.BufferGeometry,
  base: number,
  faces: number[],
  wrist: Ring,
) {
  const hand = shape.clone();
  const { side, palm, thumb, fingers } = limb;
  const bind = shoulderBasis(side);
  const p = hand.getAttribute('position');
  const colors = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3);
  const ids = new THREE.Uint16BufferAttribute(new Uint16Array(p.count * 4), 4);
  const weights = new THREE.Float32BufferAttribute(new Float32Array(p.count * 4), 4);
  const tint = new THREE.Color();
  const gold = new THREE.Color(yellow);
  const brown = new THREE.Color(tips);
  const point = new THREE.Vector3();
  const ring: Ring = [];
  const palmId = rig.skeleton.bones.indexOf(palm);
  const wristId = rig.skeleton.bones.indexOf(limb.arm[armSteps]!);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const isThumb = z < 0;
    const finger = isThumb ? thumb : fingers[y < -0.014 ? 0 : y < 0.009 ? 1 : 2]!;
    const weight = isThumb
      ? smooth(0, 0.039, -x) * smooth(0.004, 0.011, -z) * smooth(-0.003, 0.018, y)
      : smooth(0.017, 0.046, -x);
    const heel = smooth(-0.008, wristOffset, x);
    ids.setXYZ(i, palmId, rig.skeleton.bones.indexOf(finger), wristId);
    weights.setXYZ(i, 1 - weight - heel, weight, heel);
    tint.copy(gold).lerp(brown, pigmentation(armSpan + wristOffset - x));
    colors.setXYZ(i, tint.r, tint.g, tint.b);
    if (x > wristOffset - 0.00001)
      ring.push({ angle: Math.atan2(y + 0.001, side * z), index: i + base });
    point.set(side * z, y, armSpan + wristOffset - x).applyMatrix4(bind);
    p.setXYZ(i, point.x, point.y, point.z);
  }
  const tri = hand.index!;
  for (let i = 0; i < tri.count; i += 3) {
    triangle(
      faces,
      base + tri.getX(i),
      base + tri.getX(i + (side > 0 ? 1 : 2)),
      base + tri.getX(i + (side > 0 ? 2 : 1)),
    );
  }
  bridge(
    faces,
    wrist,
    ring.toSorted((a, b) => a.angle - b.angle),
  );
  hand.setIndex(null);
  hand.setAttribute('color', colors);
  hand.setAttribute('skinIndex', ids);
  hand.setAttribute('skinWeight', weights);
  return hand;
}

export function bindCharacter(rig: Rig, body: THREE.BufferGeometry, material: THREE.Material) {
  cutSockets(body);
  rig.paint(
    body,
    [rig.pelvis, rig.spine, rig.head],
    ({ y }) => smooth(0.053, 0.248, y) + smooth(0.248, headPivot, y),
  );
  const patches = [body];
  const caps = [];
  const faces = Array.from(body.index!.array);
  body.setIndex(null);
  let base = body.getAttribute('position').count;
  const hand = sculptHand(material);
  for (const limb of rig.sides) {
    const arm = forearm(rig, limb, body, base, faces);
    const palm = palmPatch(rig, limb, hand, arm.offset, faces, arm.wrist);
    caps.push(arm.shoulder);
    patches.push(arm.geometry, palm);
    base = arm.offset + palm.getAttribute('position').count;
  }
  const geometry = mergeGeometries(patches);
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  hand.dispose();
  for (const piece of patches) piece.dispose();
  const trunk = rig.dress('Body', geometry, material);
  const shoulders = caps.map((make) => make(trunk));
  const relaxShoulders = () => {
    for (const name of ['position', 'normal'])
      (geometry.getAttribute(name) as THREE.BufferAttribute).clearUpdateRanges();
    for (const deform of shoulders) deform();
  };
  relaxShoulders();
  geometry.computeVertexNormals();
  return { trunk, relaxShoulders };
}

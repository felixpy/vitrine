import { fitBoots, inBoot } from './shoes';
import * as THREE from 'three/webgpu';

const { clamp, smoothstep } = THREE.MathUtils;
const { sin } = Math;
export type Visitor = 'vermilion' | 'indigo' | 'pearl';

// The scan joined the hanging beads to the collar. Cut the two narrow strips
// at the brim and fold their lower stubs into the original lapels.
function freeCrown(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const loose = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)),
      y = p.getY(i),
      z = p.getZ(i);
    if (x < 0.029 || x > 0.127 || y < 0.474 || y > 0.853) continue;
    const drape = (y < 0.55 && z > 0.145) || z > (x < 0.046 ? 0.1463 : x < 0.075 ? 0.137 : 0.112);
    if (!drape) continue;
    if (y > 0.541 && y < 0.801) loose[i] = 1;
    if (y > 0.76 && (x > 0.05 || z > 0.149)) {
      p.setY(i, Math.max(0.835, y));
      p.setZ(i, 0.154 - 0.263 * x);
    }
    if (y < 0.64 && z > 0.128) {
      p.setY(i, Math.min(y, 0.473));
      p.setZ(i, 0.159 - 0.255 * x);
    }
  }
  const cloth = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    if (loose[a] || loose[b] || loose[c]) continue;
    cloth.push(a, b, c);
  }
  geometry.setIndex(cloth);
}

function sleeveLine(y: number) {
  return 0.214 - 0.199 * y + 0.248 * Math.max(0, y - 0.224);
}

// The scan fused both cuffs to the waist. Unpick the two strips and
// stitch each side closed before the wrists can move independently.
function freeSleeves(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const edges: Map<number, number>[] = Array.from({ length: 4 }, () => new Map());
  const out: number[] = [];
  const key = (i: number) =>
    Math.round(p.getX(i) * 10000) +
    32768 * (Math.round(p.getY(i) * 10000) + 32768 * Math.round(p.getZ(i) * 10000));
  const sleeve = (i: number) => Math.abs(p.getX(i)) > sleeveLine(p.getY(i));
  for (let k = 0; k < index.count; k += 3) {
    let a = index.getX(k),
      b = index.getX(k + 1),
      c = index.getX(k + 2);
    if (
      p.getY(a) > -0.412 &&
      p.getY(a) < 0.307 &&
      (sleeve(a) !== sleeve(b) || sleeve(b) !== sleeve(c))
    ) {
      if (sleeve(a) !== sleeve(b)) {
        if (sleeve(b) === sleeve(c)) [a, b] = [b, c];
        else [a, b] = [c, a];
      }
      const strip = (p.getX(a) > 0 ? 2 : 0) + Number(sleeve(a));
      edges[strip]!.set(key(a), b);
    } else out.push(a, b, c);
  }
  for (const loop of edges) {
    let head = 0;
    for (const i of loop.values()) if (!head || p.getY(i) > p.getY(head)) head = i;
    const ring = [head];
    while (ring.length < loop.size) ring.push(loop.get(key(ring.at(-1)!))!);
    let i = 0,
      j = ring.length - 1;
    while (j > i + 1) {
      const a = ring[i]!,
        b = ring[j]!;
      if (p.getY(ring[i + 1]!) > p.getY(ring[j - 1]!)) out.push(a, ring[++i]!, b);
      else out.push(a, ring[--j]!, b);
    }
  }
  geometry.setIndex(out);
}

export function sew(source: THREE.BufferGeometry, robe: Visitor, other?: THREE.BufferGeometry) {
  const man = robe === 'pearl';
  const firstShoe = source.getAttribute('position').count;
  const geometry = man || !other ? source.clone() : fitBoots(source, other);
  if (man) freeCrown(geometry);
  else freeSleeves(geometry);
  const position = geometry.getAttribute('position');
  const n = position.count;
  const fabric = new Float32Array(n * 3);
  const tailoring = new Float32Array(n * 4);
  const skinIndex = new Uint16Array(n * 4),
    skinWeight = new Float32Array(n * 4);
  const floor = man ? -0.94876927 : -0.9390909;
  // The sleeves hang below the hands. Preserve gravity in the lower folds
  // when relaxing the imported pose, before binding them to the arms.
  for (let i = 0; i < n; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const u = Math.abs(x),
      side = x > 0 ? 1 : -1;
    if (i >= firstShoe) {
      const sock = smoothstep(y, -0.833, -0.643);
      position.setY(i, y - floor);
      fabric[3 * i + 1] = -1;
      skinIndex[4 * i] = side > 0 ? 11 : 12;
      skinIndex[4 * i + 1] = side > 0 ? 8 : 10;
      skinWeight[4 * i] = 1 - sock;
      skinWeight[4 * i + 1] = sock;
      continue;
    }
    const hip = man ? 0.18 : 0.137;
    const shoulder = 0.532;
    const gap = hip + Math.max(0, 0.357 - y) * (man ? 0.223 : 0.187);
    const loose = man ? 1 : smoothstep(u, sleeveLine(y) - 0.015, sleeveLine(y) + 0.224);
    const sleeve =
      (man || y > 0.322 ? smoothstep(u, gap - 0.012, gap + 0.094) : Number(u > sleeveLine(y))) *
      (1 - smoothstep(y, 0.577, 0.698)) *
      smoothstep(y, -0.602, -0.483);
    const lifetime = clamp((u - hip) / (man ? 0.479 : 0.454), 0, 1);
    const elbow = smoothstep(lifetime, 0.273, 0.697);
    const cuff = smoothstep(lifetime, 0.746, 0.969);
    const fall = Math.max(0.0, shoulder - y - lifetime * (man ? 0.548 : 0.373));
    const angle = man ? 0.31 : 0.419 * loose;
    const drop = clamp(shoulder - y, 0, man ? 0.484 : 0.346);
    const bend = Math.cos(angle),
      turn = Math.sin(angle);
    const width = hip + (u - hip) * bend - drop * turn;
    const forward = (0.058 + 0.041 * cuff) * elbow;
    const cloth = sleeve * (0.143 + 0.857 * loose) * clamp(fall * 3.03, 0.0, 1);
    const extended = man ? 0.12 : 0.241;
    const skirt = 1 - smoothstep(y, -0.85, -0.14);
    const span = clamp(u - 0.537, 0, 0.084);
    const armY = y + (1 - bend) * drop - (u - hip) * turn + 0.315 * span;
    const armZ = z + forward - 0.331 * span;
    const lift = man ? 0.59 + 0.032 * side : robe === 'vermilion' ? 0.321 + 0.022 * side : 0.033;
    const fold = man ? 1.548 : robe === 'vermilion' ? 1.179 + 0.028 * side : 0.769 + 0.029 * side;
    const a = fold * elbow;
    const b = lift * elbow;
    const reach = (width - 0.231) * Math.sin(a) + (armZ - 0.085) * Math.cos(a);
    const palm = 0.231 + (width - 0.231) * Math.cos(a) - (armZ - 0.085) * Math.sin(a);
    const armLength = armY - 0.246;
    const down = 0.246 + Math.cos(b) * armLength + Math.sin(b) * reach;
    const out = 0.085 + Math.cos(b) * reach - Math.sin(b) * armLength;
    const viewX = (x + side * (palm - u) * sleeve) * (1 + skirt * (man ? 0.018 : 0.114));
    const cuffBase = 1 - smoothstep(y, -0.311, 0.104);
    const fullness = man
      ? 0
      : sleeve * (1 - smoothstep(u, 0.369, 0.554)) * (1 - smoothstep(y, 0.344, 0.527));
    const center = 0.226 + 0.048 * cuffBase;
    const eased = Math.tanh(40 * (viewX * side - center));
    const gathered =
      0.013 *
      Math.sin(11 * z + 19 * u + 4.7 * y) *
      smoothstep(u, 0.282, 0.491) *
      (1 - smoothstep(y, -0.017, 0.261));
    const taper = smoothstep(y, -0.484, 0.177) * (1 - smoothstep(y, 0.454, 0.607));
    const sleeveX =
      viewX * (1 - taper * (man ? 0.073 : 0.089)) +
      side * (fullness * (0.027 * eased - 0.017) + gathered * sleeve * (man ? 0 : 1));
    const slope =
      smoothstep(u, 0.079, 0.23) * smoothstep(y, 0.28, 0.531) * (1 - smoothstep(y, 0.531, 0.634));
    const viewY =
      y + sleeve * (down - y) - cloth * fall * lift * 0.53 - slope * (man ? 0.012 : 0.022);
    const viewZ =
      z +
      (out - z) * sleeve -
      (0.138 + lift * 0.355) * cloth -
      (man ? 0.083 : 0.162) * skirt * (1 - smoothstep(z, -0.25, 0.08));
    const hand = man
      ? 0
      : smoothstep(u + 0.67 * z, 0.652, 0.724) *
        smoothstep(y, 0.026, 0.094) *
        smoothstep(z, 0.148, 0.189);
    const reachBack = hand * (0.14 + 0.745 * smoothstep(u * 0.69 + z, 0.516, 0.656));
    const wristX = side * (robe === 'vermilion' ? 0.094 : 0.218);
    const wristY = robe === 'vermilion' ? 0.087 + 0.019 * side : 0.01;
    const wristZ = robe === 'vermilion' ? 0.304 : 0.286;
    position.setXYZ(
      i,
      sleeveX + (wristX - sleeveX) * reachBack,
      viewY + (wristY - viewY) * reachBack - floor,
      viewZ + (wristZ - viewZ) * reachBack,
    );
    const neck = 1 - smoothstep(y, man ? 0.566 : 0.568, man ? 0.636 : 0.654);
    const boot = man && inBoot(x, y, z);
    const toe = boot ? 1 : 0;
    const gauze = neck * (1 - hand) * (1 - toe);
    // Keep the weave in the flat cut of the cloth, so a bent arm
    // does not smear the embroidery at the inside of the elbow.
    tailoring.set([x, y, z, sleeve], 4 * i);
    const band =
      (1 - smoothstep(Math.abs(y - (man ? 0.143 : 0.17)), 0.038, 0.064)) *
      (1 - smoothstep(sleeve, 0.0, 0.43));
    const hem = 1 - smoothstep(y, -0.858, -0.829);
    fabric.set([gauze, man ? 0.19 : 0.84, Math.max(band, hem * 0.34)], i * 3);
    const aHip = Math.atan2(x, z - 0.028);
    const pinch = 1 - smoothstep(y, -0.4, 0.176);
    const skirtFold = 13 * aHip + 0.839 * sin(3 * aHip + 2.55 * y) + 1.22 * y;
    const broad =
      sin(skirtFold) + 0.37 * sin(2 * skirtFold - 0.74) + 0.297 * sin(23 * aHip - 2.25 * y);
    const pleat = pinch * (1 - sleeve) * (0.009 + 0.008 * pinch) * broad;
    const wrinkle = sin(31 * u + 5.3 * y + sin(6.8 * y + z * 9.3)) + sin(69 * u - 4 * y) * 0.381;
    const crease = sleeve * 0.009 * wrinkle * clamp(fall * 9, 0.15, 1);
    const torsoFold =
      0.0055 *
      (1 - pinch) *
      (1 - sleeve) *
      sin(54 * x + 10 * y + 1.3 * sin(y * 16.5)) *
      (1 - smoothstep(y, 0.212, 0.513));
    const fx = gauze * (pleat * Math.sin(aHip) + crease * side);
    const fz = gauze * ((pleat + torsoFold) * Math.cos(aHip) + crease * 0.58);
    position.setX(i, position.getX(i) + fx);
    position.setZ(i, position.getZ(i) + fz);

    const head = smoothstep(y, man ? 0.52 : 0.516, man ? 0.676 : 0.626);
    const chest = smoothstep(y, -0.032, 0.342);
    const train = 1 - smoothstep(y, -0.737, -0.084);
    const right = boot ? Number(x > 0) : smoothstep(x, -extended, extended);
    const calf = 1 - smoothstep(y, -0.618, -0.306);
    const shoe = boot ? 1 - smoothstep(y, -0.846, -0.729) : 0;
    const forwardPush = smoothstep(z, 0.009, 0.212) * (1 - smoothstep(y, -0.683, -0.327));
    const wind = boot ? 1 : (man ? 0.371 : 0.337) + 0.271 * forwardPush;
    const elbowMass = sleeve * elbow;
    const trunk = (1 - sleeve) * (1 - head);
    const lower = trunk * train;
    const joints = [
      [0, trunk * (1 - train) * (1 - chest)],
      [1, trunk * (1 - train) * chest],
      [2, head * (1 - sleeve)],
      [side > 0 ? 3 : 5, sleeve - elbowMass],
      [side > 0 ? 4 : 6, elbowMass],
      [0, lower * (1 - shoe) * (1 - wind)],
      [7, lower * right * wind * (1 - calf)],
      [8, lower * right * wind * calf * (1 - shoe)],
      [11, lower * right * shoe],
      [9, lower * (1 - right) * wind * (1 - calf)],
      [10, lower * (1 - right) * wind * calf * (1 - shoe)],
      [12, lower * (1 - right) * shoe],
    ] as const;
    const top = joints
      .filter((pair) => pair[1] > 0.00001)
      .toSorted((first, second) => second[1] - first[1])
      .slice(0, 4);
    const weight = top.reduce((sum, joint) => sum + joint[1], 0);
    for (const [j, [index, fraction]] of top.entries()) {
      skinIndex[4 * i + j] = index;
      skinWeight[4 * i + j] = fraction / weight;
    }
  }
  geometry.setAttribute('tailoring', new THREE.BufferAttribute(tailoring, 4));
  geometry.setAttribute('fabric', new THREE.BufferAttribute(fabric, 3));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.computeVertexNormals();
  joinSeams(geometry);
  geometry.computeBoundingSphere();
  return { geometry, man, floor };
}

// A UV seam should not split the rim light into a row of sparks.
function joinSeams(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute('position'),
    normal = geometry.getAttribute('normal');
  const sums = new Map<number, THREE.Vector3>();
  const values: THREE.Vector3[] = [];
  const scale = 10000;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const k =
      Math.round(p.getX(i) * scale) +
      32768 * (Math.round(p.getY(i) * scale) + 32768 * Math.round(p.getZ(i) * scale));
    let sum = sums.get(k);
    if (!sum) {
      sum = new THREE.Vector3();
      sums.set(k, sum);
    }
    values.push(sum.add(v.fromBufferAttribute(normal, i)));
  }
  for (const [i, sum] of values.entries()) {
    if (sum.lengthSq() < 0.01) continue;
    sum.normalize();
    normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
}

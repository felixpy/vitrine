import * as THREE from 'three/webgpu';
import type { Decoration } from '../seasons';
import type { Occasion } from '../holidays';
import { group, part, plate, shaft } from '../machine-parts';
import { shower } from './shower';
import { starGeometry } from '../impact';
import { smooth } from '../clock';
import {
  bake,
  bead,
  hangingLoop,
  paint,
  ring,
  seal,
  ornaments,
  turn,
  turned,
  wire,
} from './workshop';

const { sin, cos, PI, sqrt } = Math;

// Each overlapping spray is cambered across its width, with a rolled underside and a turned-up tip.
function spray(span: number, height: number, width: number, bend: number) {
  const geo = new THREE.BufferGeometry();
  const xyz: number[] = [],
    indices: number[] = [];
  const steps = 16,
    sides = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const profile = sqrt(sin(PI * t) + 0.00001) * (0.75 + 0.56 * t);
    for (let j = 0; j < sides; j++) {
      const a = (turn * j) / sides;
      const x = profile * sin(a);
      const lobe = 0.928 + 0.072 * cos(2 * PI * (3.3 * t + 0.13));
      const radius = span * (0.022 + 0.978 * t - 0.076 * x * x);
      const lift = height * ((1 - t) ** 1.7 + 0.119 * t ** 7);
      xyz.push(
        width * (x * lobe + bend * t * t),
        lift + profile * (0.015 * cos(a) - 0.012 * sin(a) ** 2),
        radius,
      );
      if (i === steps) continue;
      const k = i * sides + j,
        next = i * sides + ((j + 1) % sides);
      indices.push(k, k + sides, next, k + sides, next + sides, next);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function evergreen(
  tree: THREE.Group,
  gold: THREE.Material,
  red: THREE.Material,
  lights: THREE.Material,
) {
  turned(tree, paint(0x84332b, 'glaze'), [
    [0, 0],
    [0.055, 0],
    [0.059, 0.004],
    [0.061, 0.014],
    [0.07, 0.065],
    [0.073, 0.071],
    [0.072, 0.079],
    [0, 0.079],
  ]);
  for (const [h, r] of [
    [0.007, 0.059],
    [0.06, 0.069],
    [0.076, 0.072],
  ] as const)
    ring(tree, gold, r, 0.0025, 0, h, 0).rotation.x = PI / 2;
  shaft(tree, paint(0x70402b), 0.014, 0.27, 0, 0.206);
  for (let i = 0; i < 16; i++) {
    const a = (turn * i) / 16;
    const rhombus = group(tree, 0.065 * sin(a), 0.034, 0.065 * cos(a));
    rhombus.rotation.y = a;
    part(rhombus, gold, new THREE.OctahedronGeometry(0.007)).scale.set(1, 1.8, 0.52);
  }

  const leaves = [0x155d44, 0x1d744e, 0x236e51, 0x104f42, 0x248458].map((c) => paint(c));
  for (let level = 0; level < 7; level++) {
    const radius = 0.132 - level * 0.0157;
    const count = 14 - level;
    const height = 0.105 + 0.045 * level;
    for (let j = 0; j < count; j++) {
      const a = (turn * j) / count + level * 1.97;
      const drape = 0.01 * sin(j * 5.6 + level);
      const branch = part(
        tree,
        leaves[(j + level + Math.round(1 + sin(a * 4))) % leaves.length]!,
        spray(
          radius + 0.006 * cos(j * 3.76 + level),
          0.089 - 0.0025 * level,
          (radius * 4.3) / count,
          0.111 * sin(a * 3.74),
        ),
        0,
        height + 0.005 * sin(a * 5),
        0,
      );
      branch.rotation.set(drape, a, 0, 'YXZ');
    }
  }
  const ivory = paint(0xfff7df, 'glaze'),
    azure = paint(0x42bbc2, 'metal');
  const baubles = [gold, red, ivory, red, azure, red, gold];
  for (let i = 0; i < 23; i++) {
    const level = Math.floor(i / 5);
    const a = 2.477 * i + 0.14;
    const radius = 0.124 - 0.0154 * level;
    const bauble = group(
      tree,
      radius * sin(a),
      0.111 + level * 0.045 + 0.007 * sin(i * 1.3),
      radius * cos(a),
    );
    const r = 0.011 + 0.0035 * cos(i * 3.03);
    bead(bauble, baubles[i % baubles.length]!, r);
    shaft(bauble, gold, r * 0.36, 0.005, 0, r + 0.0014);
    bauble.rotation.y = a;
    wire(
      bauble,
      gold,
      0.00069,
      [
        [0, r, 0],
        [0, r + 0.008, 0],
        [0, r + 0.008, -0.008],
        [0, r + 0.012, -0.017],
      ],
      6,
    );
  }
  function loop(t: number): [number, number, number] {
    const a = turn * 3.7 * t + 0.27;
    const r = 0.122 - 0.086 * t;
    return [r * sin(a), 0.137 + 0.245 * t - 0.01 * cos(a * 2), r * cos(a)];
  }
  wire(
    tree,
    paint(0x997333, 'metal'),
    0.00136,
    Array.from({ length: 92 }, (_, i) => loop(i / 91)),
    162,
  );
  for (let i = 0; i < 45; i++) bead(tree, lights, 0.0047, ...loop((i + 0.5) / 45));
  shaft(tree, gold, 0.005, 0.059, 0, 0.452);
  part(tree, gold, starGeometry(0.054), 0, 0.478).rotation.y = 0.263;
  part(tree, lights, starGeometry(0.034), 0.0018, 0.478, 0.0062).rotation.y = 0.263;
}

function stocking(
  root: THREE.Group,
  red: THREE.Material,
  white: THREE.Material,
  gold: THREE.Material,
) {
  hangingLoop(root, red);
  const sock = group(root, -0.018, -0.05, 0.023);
  sock.rotation.z = 0.269;
  const outline = new THREE.Shape();
  outline.moveTo(0.031, 0);
  outline.lineTo(0.032, -0.077);
  outline.bezierCurveTo(0.038, -0.138, -0.041, -0.139, -0.077, -0.128);
  outline.bezierCurveTo(-0.113, -0.112, -0.105, -0.067, -0.067, -0.066);
  outline.quadraticCurveTo(-0.037, -0.072, -0.033, -0.053);
  outline.lineTo(-0.032, 0);
  outline.closePath();
  part(
    sock,
    red,
    new THREE.ExtrudeGeometry(outline, {
      depth: 0.009,
      bevelSize: 0.008,
      bevelThickness: 0.01,
      bevelSegments: 5,
    }),
    0,
    0,
    -0.0045,
  );
  plate(sock, white, 0.092, 0.042, 0.042, 0.012, 0, -0.005);
  for (let i = -4; i < 5; i++) bead(sock, white, 0.0089, i * 0.009, -0.019, 0.012);
  part(sock, gold, starGeometry(0.023), 0, -0.058, 0.015);
  for (let i = 0; i < 10; i++) {
    const a = -0.53 + i * 0.109;
    bead(sock, white, 0.0018, -0.059 - 0.012 * cos(2 * a), -0.098 + 0.052 * sin(a), 0.014);
  }
}

function bow(parent: THREE.Group, mat: THREE.Material) {
  for (const d of [-1, 1]) {
    const ear = group(parent);
    ear.rotation.y = 0.21 * d;
    seal(
      ear,
      mat,
      [
        [0, 0.005, 0],
        [d * 0.017, 0.018, 0],
        [d * 0.032, 0.02, 0],
        [d * 0.034, 0.009, 0],
        [d * 0.021, 0.004, 0],
        [0, 0.005, 0],
      ],
      0.013,
      0.0028,
    );
    seal(
      ear,
      mat,
      [
        [0, 0.005, 0.002],
        [d * 0.017, 0.004, 0.014],
        [d * 0.026, 0.004, 0.03],
        [d * 0.023, 0.002, 0.046],
      ],
      0.011,
      0.002,
    );
  }
  plate(parent, mat, 0.014, 0.014, 0.018, 0.004, 0, 0.008);
}

function parcel(base: THREE.Group, box: THREE.Material, satin: THREE.Material, open = false) {
  const boxTop = 0.076;
  if (open) {
    plate(base, box, 0.098, 0.008, 0.098, 0.003, 0, 0.004);
    for (const d of [-1, 1]) {
      plate(base, box, 0.098, boxTop, 0.006, 0.002, 0, boxTop / 2, d * 0.046);
      plate(base, box, 0.006, boxTop, 0.088, 0.002, d * 0.046, boxTop / 2);
    }
  } else plate(base, box, 0.098, boxTop, 0.098, 0.004, 0, boxTop / 2);
  for (const d of [-1, 1]) {
    plate(base, satin, 0.014, boxTop, 0.002, 0.0007, 0, boxTop / 2, d * 0.049);
    plate(base, satin, 0.002, boxTop, 0.014, 0.0007, d * 0.049, boxTop / 2);
  }
  const lid = group(base, 0, boxTop, -0.049);
  const top = group(lid, 0, 0.008, 0.049);
  plate(top, box, 0.106, 0.018, 0.106, 0.003);
  plate(top, satin, 0.107, 0.0191, 0.015, 0.0017);
  plate(top, satin, 0.015, 0.0197, 0.107, 0.0017);
  if (open) {
    const lining = group(top, 0, -0.0106);
    plate(lining, paint(0x801524), 0.101, 0.0023, 0.101, 0.001);
    const frost = paint(0xffdfac);
    for (let i = 0; i < 6; i++) {
      const spoke = group(lining);
      spoke.rotation.y = (turn * i) / 6;
      plate(spoke, frost, 0.0022, 0.0006, 0.038, 0.00025, 0, -0.0014, 0.019);
      for (const d of [-1, 1])
        plate(spoke, frost, 0.0018, 0.00065, 0.013, 0.00028, 0.005 * d, -0.0014, 0.024).rotation.y =
          d * 0.872;
    }
  }
  bow(group(top, 0, 0.01), satin);
  return lid;
}

export function decorate(occasion: Occasion, lamp: THREE.PointLight): Decoration {
  const { root, table, gold, lacquer, brass, vanilla, light, drawer, assemble } = ornaments(
    occasion,
    lamp,
  );
  const tree = group(table, 0.016, 0, -0.112);
  evergreen(tree, gold, lacquer, light);
  if (occasion.daysUntil <= 2) stocking(drawer, lacquer, vanilla, gold);
  if (occasion.daysUntil <= 1) {
    const small = group(table, 0.072, 0, 0.077);
    small.rotation.y = 0.249;
    small.scale.setScalar(0.764);
    parcel(small, vanilla, lacquer);
  }
  const present = group(table, -0.035, 0, 0.144);
  present.rotation.y = -0.128;
  const lid = parcel(present, lacquer, gold, true);
  present.remove(lid);
  const animate = assemble();
  const hinge = group(root, 1.023 - 0.035, 0.17, 0.144);
  hinge.rotation.y = -0.128;
  hinge.add(lid);
  bake(lid);
  const pop = group(hinge);
  part(pop, gold, starGeometry(0.046));
  part(pop, paint(0xffd12e, 'light'), starGeometry(0.039), 0, 0, 0.002);
  const ink = paint(0x3c1010, 'glaze');
  for (const side of [-1, 1]) {
    bead(pop, ink, 0.0036, side * 0.01, 0.002, 0.0083).scale.y = 1.37;
    bead(pop, vanilla, 0.00121, side * 0.01 - 0.001, 0.0041, 0.0112);
    bead(pop, paint(0xec5e31), 0.0045, side * 0.016, -0.004, 0.0088).scale.set(1, 0.62, 0.27);
  }
  wire(
    pop,
    ink,
    0.00128,
    [
      [-0.005, -0.005, 0.009],
      [0, -0.008, 0.009],
      [0.005, -0.005, 0.009],
    ],
    9,
  );
  const face = bake(pop);
  face?.color.setScalar(1.42);
  const spring = group(hinge, 0, 0.008);
  wire(
    spring,
    brass,
    0.00139,
    Array.from({ length: 84 }, (_, i) => {
      const t = i / 83;
      return [0.009 * cos(6 * turn * t), 0.168 * t, 0.009 * sin(6 * turn * t)];
    }),
    124,
  );
  bake(spring);
  const frost = new THREE.Shape();
  for (let i = 0; i < 12; i++) {
    const a = (i * PI) / 6;
    const r = i % 2 ? 0.0031 : 0.013;
    if (i) frost.lineTo(r * sin(a), r * cos(a));
    else frost.moveTo(0, r);
  }
  frost.closePath();
  const snow = shower(
    root,
    new THREE.ExtrudeGeometry(frost, { depth: 0.001, bevelEnabled: false }),
    [0xffe485, 0xf4fffe, 0xfff1ef, 0xade9ff],
    17,
    new THREE.Vector3(0.988, 0.266, 0.144),
  );
  return {
    root,
    update(...args) {
      const { strike, party, close } = animate(...args);
      const open = smooth(0, 0.17, party) - smooth(1.48, 1.71, close);
      lid.rotation.x = -1.93 * open - 0.068 * strike * (1 - open);
      const t = party - 0.102;
      const reveal = smooth(0, 0.29, t) - smooth(1.035, 1.386, close - 0.102);
      pop.visible = spring.visible = reveal > 0;
      if (pop.visible) {
        const bounce = Math.sin(14 * t) * Math.exp(-2.8 * t);
        const size = 0.62 + 0.38 * reveal;
        pop.scale.setScalar(size);
        pop.position.y = 0.042 + (0.183 - 0.083 * bounce) * reveal;
        spring.scale.y = (pop.position.y - 0.008 - 0.026 * size) / 0.168;
        pop.rotation.set(-0.21, 0.481 + 0.179 * sin(6 * t), 0.221 * sin(8 * t));
      }
      snow(party - 0.064);
    },
  };
}

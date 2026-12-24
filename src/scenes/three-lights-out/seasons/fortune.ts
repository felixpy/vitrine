import * as THREE from 'three/webgpu';
import { surface } from '../sculpt';
import { part, group, shaft } from '../machine-parts';
import { ring, wire, bead, paint, turn, V } from './workshop';

const { cos, sin, PI } = Math;

// Outlines rather than a platform font keep the cut-paper character identical in every locale.
function fortune(stamp: CanvasRenderingContext2D['fill']) {
  stamp(
    new Path2D(
      'M11 3 Q24 5 27 12 Q28 16 22 20 Q17 12 11 3Z ' +
        'M3 24 Q14 26 27 20 L35 26 Q26 43 18 51 L25 53 L25 87 Q24 99 19 97 Q15 94 16 80 L17 53 Q10 61 1 62 Q17 46 23 29 L9 33 Z ' +
        'M24 45 Q37 48 38 55 Q38 59 32 60 Q29 53 24 45Z ' +
        'M36 9 Q65 10 87 5 L96 11 Q97 15 88 15 L42 18Z ' +
        'M42 22 L53 24 L79 20 L89 25 L85 41 L80 45 L77 43 L52 45 L49 48 L44 44Z ' +
        'M53 30 L53 38 L76 36 L77 28 Z ' +
        'M36 50 L47 52 L84 48 L95 54 Q92 66 91 89 Q85 98 81 90 L47 92 Q44 100 40 95Z ' +
        'M47 59 L47 69 L60 68 L59 58 Z M69 57 L69 68 L82 66 L83 56 Z ' +
        'M47 75 L47 85 L60 84 L60 74 Z M69 74 L69 84 L82 83 L82 73 Z',
    ),
    'nonzero',
  );
}

export function vermilion() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;
  const red = ctx.createLinearGradient(0, 0, 0, 640);
  for (const [t, color] of [
    [0, '#711120'],
    [0.18, '#b30c1b'],
    [0.49, '#ee2b1c'],
    [0.76, '#c21415'],
    [1, '#700d19'],
  ] as const)
    red.addColorStop(t, color);
  ctx.fillStyle = red;
  ctx.fillRect(0, 0, 2048, 640);
  for (let i = 0; i < 128; i++) {
    ctx.fillStyle = 'rgba(91,14,21,0.09)';
    ctx.fillRect(0, i * 5, 2048, 1);
  }
  const foil = ctx.createLinearGradient(0, 120, 0, 526);
  foil.addColorStop(0, '#ffc358');
  foil.addColorStop(0.39, '#ffec9c');
  foil.addColorStop(0.71, '#ffbf46');
  foil.addColorStop(1, '#d77a1b');
  const stamp = ctx.fill.bind(ctx);
  ctx.fillStyle = ctx.strokeStyle = foil;
  for (const y of [104, 173, 467, 536]) {
    ctx.fillRect(0, y - 3.5, 2048, 7);
  }
  for (let i = 0; i < 32; i++) {
    for (const d of [-1, 1]) {
      ctx.save();
      ctx.translate(i * 64, 320 + 213 * d);
      ctx.scale(1, -d);
      ctx.lineWidth = 6;
      ctx.stroke(new Path2D('M0 58 V9 H48 V42 H20 V27 H32 M10 56 H64'));
      ctx.restore();
    }
  }
  // The fourth seal crosses the back seam, so its two halves sit at opposite UV edges.
  for (let i = 0; i <= 4; i++) {
    ctx.save();
    ctx.translate(i * 512, 320);
    for (const r of [133, 143]) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.128, r, 0, 0, turn);
      ctx.lineWidth = r === 133 ? 3 : 7;
      ctx.stroke();
    }
    ctx.scale(2.2, 1.91);
    ctx.translate(-49, -49);
    fortune(stamp);
    ctx.restore();
    const cloud = new Path2D(
      'M-46 0 Q-30 -15 -13 -9 C-5 -38 35 -29 35 -7 C64 -10 60 22 42 21 L-33 21 Q-54 17 -46 0 Z M-10 5 Q-1 -17 22 -6 Q13 -10 11 5 Z',
    );
    for (const d of [-1, 1]) {
      ctx.save();
      ctx.translate(i * 512 + 256, 320 + 52 * d);
      ctx.scale(d * 0.97, 0.97);
      stamp(cloud, 'evenodd');
      ctx.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function canopy(a: number, t: number) {
  const r = 0.116 * (1 - 0.019 * (1 - cos(24 * a))) * (1 - 0.838 * (2 * t - 1) ** 2) ** 0.482;
  return new V(r * sin(a), 0.18 * t, r * cos(a));
}

export function silk(parent: THREE.Group, mat: THREE.Material) {
  const paper = new THREE.Mesh(
    surface(288, 64, (u, v) => canopy((u - 0.5) * turn, v)),
    mat,
  );
  const rib = paint(0xa8111c, 'glaze');
  for (let i = 0; i < 24; i++) {
    const a = (turn * (i + 0.5)) / 24;
    wire(
      parent,
      rib,
      0.00064,
      Array.from({ length: 14 }, (_, j) => canopy(a, j / 13).toArray()),
      30,
    );
  }
  return paper;
}

export function coinGeometry(r: number) {
  const disk = new THREE.Shape();
  disk.absarc(0, 0, r, 0, turn);
  const hole = new THREE.Path();
  const l = r * 0.287;
  hole.moveTo(l, l);
  hole.lineTo(-l, l);
  hole.lineTo(-l, -l);
  hole.lineTo(l, -l);
  hole.closePath();
  disk.holes.push(hole);
  return new THREE.ExtrudeGeometry(disk, {
    depth: 0.121 * r,
    bevelThickness: 0.033 * r,
    bevelSize: 0.031 * r,
    bevelSegments: 2,
    curveSegments: 20,
  }).translate(0, 0, -0.0605 * r);
}

export function coin(root: THREE.Group, mat: THREE.Material, r: number) {
  part(root, mat, coinGeometry(r));
  for (const d of [-1, 1]) {
    ring(root, mat, r * 0.91, r * 0.045, 0, 0, r * 0.089 * d);
    for (let i = 0; i < 4; i++) {
      const stamp = group(root);
      stamp.rotation.z = (i * PI) / 2;
      for (let j = -1; j < 2; j++)
        shaft(
          stamp,
          mat,
          r * 0.032,
          (j ? 0.183 : 0.296) * r,
          j * r * 0.118,
          r * 0.6,
          d * r * 0.093,
        ).rotation.z = j * 0.31;
    }
  }
}

export function tassel(parent: THREE.Group, gold: THREE.Material, red: THREE.Material) {
  wire(
    parent,
    red,
    0.0023,
    [
      [0, 0, 0],
      [0, -0.019, 0],
      [0, -0.032, 0],
    ],
    5,
  );
  bead(parent, paint(0x44785b, 'glaze'), 0.009, 0, -0.015);
  bead(parent, gold, 0.0075, 0, -0.023);
  part(parent, red, new THREE.CylinderGeometry(0.008, 0.014, 0.059, 28), 0, -0.056);
  for (let i = 0; i < 32; i++) {
    const a = (turn * i) / 32;
    wire(
      parent,
      i % 4 ? red : paint(0xe13a22),
      0.00112,
      [
        [0.005 * sin(a), -0.026, 0.005 * cos(a)],
        [0.009 * sin(a), -0.044, 0.009 * cos(a)],
        [0.0138 * sin(a), -0.086 - 0.0023 * sin(i * 2.3), 0.0138 * cos(a)],
      ],
      7,
    );
  }
  shaft(parent, gold, 0.01, 0.009, 0, -0.031);
}

export function luckySlip() {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 440;
  const c = canvas.getContext('2d')!;
  const gold = c.createLinearGradient(0, 0, 558, 440);
  gold.addColorStop(0, '#ffa723');
  gold.addColorStop(0.46, '#fff1a2');
  gold.addColorStop(0.66, '#ffdc6b');
  gold.addColorStop(1, '#e7891b');
  c.fillStyle = gold;
  c.fillRect(0, 0, 768, 440);
  c.fillStyle = c.strokeStyle = '#a40f17';
  c.lineWidth = 9;
  c.strokeRect(23, 19, 722, 398);
  c.lineWidth = 3;
  c.strokeRect(34, 30, 700, 376);
  for (const x of [61, 707]) {
    for (const y of [55, 379]) {
      c.beginPath();
      c.arc(x, y, 13, 0, turn);
      c.stroke();
    }
  }
  const stamp = c.fill.bind(c);
  c.translate(70, 45);
  c.scale(3.07, 3.07);
  stamp(
    new Path2D(
      'M6 34 Q31 37 84 27 L96 35 Q90 40 71 39 L47 42 L15 47Z M39 3 Q52 4 57 11 L53 29 C49 69 30 87 3 97 Q40 70 42 26 Q44 10 39 3Z M51 41 Q66 69 99 82 L82 92 Q60 73 49 47Z',
    ),
  );
  c.translate(104, 0);
  stamp(
    new Path2D(
      'M8 20 Q49 19 85 14 L96 20 L90 24 L13 29 Z M39 4 L54 5 L57 9 L53 43 L42 45 L43 15 Z M17 42 Q48 40 76 36 L85 41 L81 45 L23 50 Z M17 56 L31 59 L74 54 L85 61 L79 93 L68 93 L68 89 L34 92 L32 97 L22 94 Z M32 66 L34 84 L68 81 L71 63 Z',
    ),
    'nonzero',
  );
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffbe41,
    emissiveMap: map,
    emissiveIntensity: 0.32,
    roughness: 0.423,
    metalness: 0.173,
  });
}

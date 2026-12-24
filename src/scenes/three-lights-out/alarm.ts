import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WAKE } from './clock';
import { finish, group, part, plate, shaft, weld, type Finishes } from './machine-parts';

export type TimeOfDay = `${string}:${string}`;
export type Display = TimeOfDay | 'sleep';

const segments = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];

export function alarmTime(now: Date | null): TimeOfDay {
  if (!now || (now.getHours() >= 5 && now.getHours() < 22)) return '02:17';
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function clockDisplay(t: number, time: TimeOfDay): Display {
  return t >= 5.646 && t < WAKE + 0.588 ? 'sleep' : time;
}

function digits(ctx: CanvasRenderingContext2D, time: string) {
  const horizontal = new Path2D('M 0 5 L 5 0 H 46 L 51 5 L 46 10 H 5 Z');
  const vertical = new Path2D('M 5 0 L 10 5 V 48 L 5 53 L 0 48 V 5 Z');
  const elements = [
    [horizontal, 6, 0],
    [vertical, 53, 6],
    [vertical, 53, 61],
    [horizontal, 6, 110],
    [vertical, 0, 61],
    [vertical, 0, 6],
    [horizontal, 6, 55],
  ] as const;
  for (const [i, digit] of [...time.replace(':', '')].entries()) {
    const mask = segments[Number(digit)]!;
    for (const [j, [path, x, y]] of elements.entries()) {
      ctx.save();
      ctx.transform(1, 0, -0.083, 1, 74 + i * 91 + (i > 1 ? 34 : 0) + x, 20 + y);
      ctx.globalAlpha = mask & (1 << j) ? 1 : 0.054;
      ctx.fill(path);
      ctx.restore();
    }
  }
  for (const y of [56, 103]) {
    ctx.beginPath();
    ctx.arc(251, y, 6, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function clockFace(box: THREE.Group, f: Finishes) {
  const face = group(box, 0, 0.196, 0.144);
  plate(face, f.silver, 0.239, 0.087, 0.017, 0.008);
  plate(face, f.gasket, 0.234, 0.083, 0.017, 0.008, 0, 0, 0.0015);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x140d15,
    roughness: 0.25,
    metalness: 0.25,
    clearcoat: 0.37,
  });
  plate(face, glass, 0.226, 0.079, 0.016, 0.0079, 0, 0, 0.0038);
  weld(face);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const leds = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  const label = part(face, leds, new THREE.PlaneGeometry(0.214, 0.064), 0, 0, 0.0122);
  label.castShadow = label.receiveShadow = false;
  let state = '';
  return (mode: Display, gain: number) => {
    if (state !== mode) {
      state = mode;
      ctx.clearRect(0, 0, 512, 160);
      const asleep = mode === 'sleep';
      ctx.fillStyle = asleep ? '#cbe2ff' : '#ff5031';
      ctx.shadowColor = asleep ? '#87c0ff' : '#ff291f';
      ctx.shadowBlur = 8;
      if (!asleep) digits(ctx, mode);
      if (asleep) {
        for (let i = 0; i < 3; i++) {
          ctx.font = 'bold ' + (102 - i * 16) + 'px monospace';
          ctx.fillText('Z', 146 + i * 85, 123 - i * 18);
        }
      }
      texture.needsUpdate = true;
    }
    leds.color.setScalar((mode === 'sleep' ? 1.15 : 2.07) + gain * 2);
  };
}

function slotShape() {
  const hole = new THREE.Path();
  hole.moveTo(0.076, -0.041);
  hole.lineTo(-0.076, -0.041);
  hole.absarc(-0.076, -0.05, 0.009, Math.PI / 2, Math.PI);
  hole.absarc(-0.076, -0.07, 0.009, Math.PI, Math.PI * 1.5);
  hole.absarc(0.076, -0.07, 0.009, -Math.PI / 2, 0);
  hole.absarc(0.076, -0.05, 0.009, 0, Math.PI / 2);
  return hole;
}

export const frontY = 0.089;
export function roundedPanel(w: number, h: number, r: number, y = 0) {
  const shape = new THREE.Shape();
  const half = Math.PI / 2;
  const x = w / 2 - r;
  const dy = h / 2 - r;
  shape.absarc(x, y + dy, r, 0, half);
  shape.absarc(-x, y + dy, r, half, 2 * half);
  shape.absarc(-x, y - dy, r, 2 * half, 3 * half);
  shape.absarc(x, y - dy, r, 3 * half, 4 * half);
  shape.closePath();
  return shape;
}

const opening = () => roundedPanel(0.177, 0.108, 0.013, frontY);

function moldedShell() {
  const outer = new RoundedBoxGeometry(0.29, 0.274, 0.29, 5, 0.024);
  const p = outer.getAttribute('position');
  const triangles = [];
  for (let i = 0; i < p.count; i += 3) {
    if (
      Math.min(p.getY(i), p.getY(i + 1), p.getY(i + 2)) < 0.136999 &&
      Math.min(p.getZ(i), p.getZ(i + 1), p.getZ(i + 2)) < 0.144999
    )
      triangles.push(i, i + 1, i + 2);
  }
  outer.setIndex(triangles);
  const cap = new THREE.Shape();
  cap.moveTo(-0.121, -0.121);
  cap.lineTo(-0.121, 0.121);
  cap.lineTo(0.121, 0.121);
  cap.lineTo(0.121, -0.121);
  cap.closePath();
  cap.holes.push(slotShape());
  const roof = new THREE.ShapeGeometry(cap, 12).rotateX(-Math.PI / 2).translate(0, 0.137, 0);
  const front = new THREE.Shape();
  front.moveTo(-0.121, 0.034);
  front.lineTo(0.121, 0.034);
  front.lineTo(0.121, 0.26);
  front.lineTo(-0.121, 0.26);
  front.closePath();
  front.holes.push(opening());
  const face = new THREE.ShapeGeometry(front, 12).translate(0, 0, 0.145);
  return mergeGeometries([outer.translate(0, 0.147, 0), roof.translate(0, 0.147, 0), face]);
}

function grille() {
  const panel = roundedPanel(0.254, 0.242, 0.016, 0.147);
  panel.holes.push(roundedPanel(0.24, 0.088, 0.016, 0.196), opening());
  return new THREE.ExtrudeGeometry(panel, {
    depth: 0.0065,
    curveSegments: 8,
    bevelSize: 0.00185,
    bevelThickness: 0.0019,
    bevelSegments: 4,
  });
}

export function enclosure(scene: THREE.Scene, f: Finishes) {
  const box = group(scene, 0.742, 0.17, -0.035);
  const shell = group(box);
  part(shell, f.shell, moldedShell());
  const recess = finish(0x181319, 0.82);
  const slot = slotShape();
  const rim = Array.from({ length: 160 }, (_, i) => {
    const p = slot.getPointAt(i / 160);
    return new THREE.Vector3(p.x, 0.284, -p.y);
  });
  part(
    shell,
    f.silver,
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 164, 0.0022, 9, true),
  );
  const well = new THREE.Shape(slotShape().getPoints(16));
  const pocket = new THREE.ExtrudeGeometry(well, { depth: 0.267, bevelEnabled: false });
  // The cavity has an open top and inward-facing walls.
  pocket.setDrawRange(pocket.groups[1]!.start, pocket.groups[1]!.count);
  recess.side = THREE.BackSide;
  part(box, recess, pocket.rotateX(-Math.PI / 2), 0, 0.016);
  plate(shell, f.gasket, 0.185, 0.009, 0.053, 0.003, 0, 0.016, 0.06);
  const gasket = roundedPanel(0.251, 0.235, 0.014, 0.147);
  gasket.holes.push(opening());
  part(shell, f.gasket, new THREE.ShapeGeometry(gasket), 0, 0, 0.1456);
  part(shell, f.shell, grille(), 0, 0, 0.146);
  const cavity = new THREE.ExtrudeGeometry(opening(), { depth: 0.065, bevelEnabled: false });
  cavity.setDrawRange(cavity.groups[1]!.start, cavity.groups[1]!.count);
  part(box, recess, cavity, 0, 0, 0.083);
  plate(shell, f.gasket, 0.18, 0.111, 0.003, 0.001, 0, frontY, 0.083);
  for (const sign of [-1, 1]) {
    for (const d of [-1, 1]) shaft(shell, f.gasket, 0.018, 0.012, sign * 0.111, 0.006, d * 0.107);
    for (const y of [0.042, 0.253]) {
      const x = sign * 0.112;
      shaft(shell, f.steel, 0.0081, 0.005, x, y, 0.153).rotation.x = Math.PI / 2;
      part(
        shell,
        f.silver,
        new THREE.SphereGeometry(0.0069, 24, 14).scale(1, 1, 0.41),
        x,
        y,
        0.155,
      );
      plate(shell, f.steel, 0.009, 0.0017, 0.001, 0.0005, x, y, 0.1577).rotation.z = sign * 0.64;
      shaft(shell, f.silver, 0.006, 0.004, x, y, -0.145).rotation.x = Math.PI / 2;
    }
  }
  weld(shell);
  return clockFace(box, f);
}

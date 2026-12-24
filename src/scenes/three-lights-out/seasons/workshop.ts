import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three/webgpu';
import { group, part, shaft } from '../machine-parts';
import { pulse } from '../clock';
import type { Occasion } from '../holidays';

const { sin, cos, PI } = Math;
export const turn = 2 * PI;
export const V = THREE.Vector3;
type Point = [number, number, number];
type Finish = 'matte' | 'glaze' | 'metal' | 'light';
export function paint(color: number, finish: Finish = 'matte') {
  const mat = new THREE.MeshBasicMaterial({ color });
  mat.name = finish;
  return mat;
}

// Bake the tiny stationary fittings at each hinge. Shared finishes keep the draw count independent of ornament count.
export function bake(root: THREE.Group) {
  const bins = new Map<string, THREE.BufferGeometry[]>();
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const geo: THREE.BufferGeometry = mesh.geometry;
    const material: THREE.MeshBasicMaterial = mesh.material;
    const n = geo.getAttribute('position').count;
    if (!geo.index) geo.setIndex(Array.from({ length: n }, (_, i) => i));
    geo.deleteAttribute('uv');
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) material.color.toArray(colors, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const bin = bins.get(material.name) ?? [];
    bin.push(geo);
    bins.set(material.name, bin);
  });
  root.clear();
  let glow: THREE.MeshBasicMaterial | undefined;
  for (const [finish, pieces] of bins) {
    const light = finish === 'light';
    const metal = finish === 'metal';
    const material = light
      ? (glow = new THREE.MeshBasicMaterial({ vertexColors: true }))
      : new THREE.MeshStandardMaterial({
          vertexColors: true,
          metalness: metal ? 0.61 : 0,
          roughness: metal ? 0.258 : finish === 'glaze' ? 0.286 : 0.66,
        });
    const mesh = part(root, material, mergeGeometries(pieces));
    mesh.castShadow = mesh.receiveShadow = !light;
    for (const geo of pieces) geo.dispose();
  }
  return glow;
}

export function bead(root: THREE.Group, mat: THREE.Material, r: number, x = 0, y = 0, z = 0) {
  return part(
    root,
    mat,
    new THREE.SphereGeometry(r, r >= 0.007 ? 18 : 10, r >= 0.007 ? 12 : 7),
    x,
    y,
    z,
  );
}

export function ring(
  root: THREE.Group,
  mat: THREE.Material,
  r: number,
  thickness: number,
  x: number,
  y: number,
  z: number,
) {
  return part(root, mat, new THREE.TorusGeometry(r, thickness, 8, r > 0.04 ? 64 : 28), x, y, z);
}

export function wire(
  root: THREE.Group,
  mat: THREE.Material,
  r: number,
  points: Point[],
  steps = 28,
  loop = false,
) {
  const path = new THREE.CatmullRomCurve3(
    points.map((p) => new V(...p)),
    loop,
  );
  return part(root, mat, new THREE.TubeGeometry(path, steps, r, 7, loop));
}

export function turned(root: THREE.Group, mat: THREE.Material, points: [number, number][]) {
  return part(
    root,
    mat,
    new THREE.LatheGeometry(
      points.map((p) => new THREE.Vector2(...p)),
      56,
    ),
  );
}

export function seal(
  root: THREE.Group,
  mat: THREE.Material,
  points: Point[],
  width: number,
  thickness: number,
) {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new V(...p)));
  const outline = new THREE.Shape();
  outline.moveTo(-width / 2, 0);
  outline.quadraticCurveTo(0, thickness, width / 2, 0);
  outline.quadraticCurveTo(0, -thickness, -width / 2, 0);
  return part(
    root,
    mat,
    new THREE.ExtrudeGeometry(outline, {
      steps: 32,
      curveSegments: 4,
      extrudePath: path,
      bevelEnabled: false,
    }),
  );
}

export function hangingLoop(root: THREE.Group, mat: THREE.Material) {
  wire(
    root,
    mat,
    0.00185,
    [
      [-0.002, -0.04, 0.022],
      [-0.013, 0, 0],
      [-0.01, 0.01, 0],
      [0, 0.014, 0],
      [0.01, 0.01, 0],
      [0.013, 0, 0],
      [0.002, -0.04, 0.022],
    ],
    30,
  );
}

function lightString(root: THREE.Group, occasion: Occasion, gold: THREE.Material) {
  const line = group(root, 0, 0, -0.603);
  const copper = paint(0x633721, 'metal');
  const shades =
    occasion.id === 'spring'
      ? [0xff6523, 0xffc858, 0xff5522]
      : occasion.id === 'christmas'
        ? [0xffdf89, 0xfb4936, 0xffce56, 0x65edb2]
        : [0xffd368, 0xdbf6ff, 0xffeb9c];
  const left = -1.036,
    right = 0.684;
  const at = (u: number): Point => [
    left + (right - left) * u,
    1.228 - 0.244 * (1 - (2 * u - 1) ** 2),
    0,
  ];
  wire(
    line,
    copper,
    0.0025,
    Array.from({ length: 15 }, (_, i) => at(i / 14)),
    64,
  );
  for (const x of [left, right]) {
    shaft(line, gold, 0.008, 0.032, x, 1.228, -0.012).rotation.x = PI / 2;
    bead(line, gold, 0.013, x, 1.228, 0);
  }
  for (let i = 0; i < 17; i++) {
    const [x, y] = at((i + 0.6) / 17.2);
    const bulb = group(line, x, y, 0);
    bulb.rotation.z = 0.224 * sin(i * 2.4);
    shaft(bulb, copper, 0.0043, 0.014, 0, -0.004);
    shaft(bulb, gold, 0.0069, 0.006, 0, -0.012);
    bead(bulb, paint(shades[i % shades.length]!, 'light'), 0.009, 0, -0.026).scale.y = 1.46;
  }
  return line;
}

export function ornaments(occasion: Occasion) {
  const root = new THREE.Group();
  root.name = occasion.id;
  const table = group(root, 1.023, 0.17, 0);
  const gold = paint(0xffbd45, 'metal');
  const brass = paint(0xd38b32, 'metal');
  const lacquer = paint(0xb71729, 'glaze');
  const vanilla = paint(0xffefce);
  const light = paint(0xffd175, 'light');
  const drawer = group(table, -0.179, -0.166, 0.253);
  const string = occasion.daysUntil <= 2 ? lightString(root, occasion, gold) : undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lamp = new THREE.PointLight(occasion.id === 'spring' ? 0xff4821 : 0xffb056, 0, 0.41);
  lamp.position.set(1.034, 0.399, 0.042);
  if (occasion.id === 'spring') lamp.position.set(1.039, 0.417, -0.071);
  if (occasion.id === 'new-year') lamp.position.set(1.015, 0.536, -0.08);
  root.add(lamp);
  function assemble() {
    const bulbs = string ? bake(string) : undefined;
    const glow = bake(table);
    return (time: number, sinceHit: number, celebration: number, wall: boolean) => {
      const strike = reduced.matches ? 0 : pulse(-0.02, 0.062, 0.411, sinceHit);
      const party = reduced.matches ? (celebration < 2.6 ? 0.602 : Infinity) : celebration;
      const flash = 1.38 + 0.69 * strike + 1.22 * pulse(0, 0.125, 0.89, party);
      const power = occasion.id === 'spring' ? 0.016 : occasion.id === 'new-year' ? 0.003 : 0.005;
      lamp.intensity = power * (0.8 + 0.54 * strike + 1.72 * pulse(0.043, 0.317, 1.43, party));
      glow?.color.setScalar(1.3 * flash);
      bulbs?.color.setScalar(flash * 1.16 + 0.113 * cos((time * Math.PI) / 2.45));
      if (string) string.visible = wall;
      // Leave the toy open while the greeting settles, without slowing the initial pop or particles.
      return { strike, party, close: party - 0.96, flash };
    };
  }
  return { root, table, gold, brass, lacquer, vanilla, light, drawer, assemble };
}

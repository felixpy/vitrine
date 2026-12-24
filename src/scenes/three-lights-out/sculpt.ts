import * as THREE from 'three/webgpu';

export function mesh<G extends THREE.BufferGeometry, M extends THREE.Material>(
  parent: THREE.Object3D,
  shape: G,
  material: M,
) {
  const part = new THREE.Mesh(shape, material);
  part.castShadow = part.receiveShadow = true;
  parent.add(part);
  return part;
}

export function tintSurface(geometry: THREE.BufferGeometry, color: number) {
  const tint = new THREE.Color(color);
  const count = geometry.getAttribute('position').count;
  const shade = new THREE.BufferAttribute(new Float32Array(3 * count), 3);
  for (let i = 0; i < count; i++) shade.setXYZ(i, tint.r, tint.g, tint.b);
  geometry.setAttribute('color', shade);
}

export function surface(
  columns: number,
  rows: number,
  sculpt: (u: number, v: number) => THREE.Vector3,
) {
  const geom = new THREE.PlaneGeometry(1, 1, columns, rows);
  const p = geom.getAttribute('position');
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const point = sculpt(i / columns, 1 - j / rows);
      p.setXYZ(j * (columns + 1) + i, point.x, point.y, point.z);
    }
  }
  geom.computeVertexNormals();
  return geom;
}

export function filament(
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  evaluate: (t: number) => THREE.Vector3,
  steps = 64,
  closed = false,
) {
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: steps + (closed ? 0 : 1) }, (_, i) => evaluate(i / steps)),
    closed,
  );
  return mesh(parent, new THREE.TubeGeometry(curve, steps, radius, 8, closed), material);
}

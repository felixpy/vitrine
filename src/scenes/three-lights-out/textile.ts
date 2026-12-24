import * as THREE from 'three/webgpu';

function tile(data: Uint8Array, size: number) {
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function createTextiles() {
  const size = 256;
  const dye = new Uint8Array(size * size * 4);
  const relief = new Uint8Array(size * size * 4);
  let seed = 3931;
  const variation = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const yarn = Array.from({ length: size / 2 }, variation);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (x + size * y) * 4;
      const warp = Math.floor(y / 4),
        weft = Math.floor(x / 4);
      const over = (warp + (weft % 16 < 8 ? weft : 15 - weft)) % 4 < 2;
      const tx = Math.PI * 0.5 * ((over ? y : x) + 0.5);
      const thread = yarn[over ? warp : 64 + weft]!;
      const check = warp % 16 === 0 || weft % 16 === 0 ? 25 : 0;
      const light = 193 + 31 * Math.cos(tx - Math.PI) + variation() * 55 + 49 * thread + check;
      dye[offset] = dye[offset + 1] = dye[offset + 2] = Math.min(light, 255);
      dye[offset + 3] = 255;
      const dx = (over ? 0 : 0.47 * Math.sin(tx)) + 0.32 * variation();
      const dy = (over ? 0.47 * Math.sin(tx) : 0) + 0.32 * variation();
      const inverse = 127 / Math.sqrt(1 + dx * dx + dy * dy);
      relief[offset] = 128 - dx * inverse;
      relief[offset + 1] = 128 - dy * inverse;
      relief[offset + 2] = 128 + inverse;
      relief[offset + 3] = 255;
    }
  }

  const map = tile(dye, size);
  const normalMap = tile(relief, size);
  return (color: number, roughness: number, vertexColors = false) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness,
      map,
      normalMap,
      vertexColors,
      sheen: 0.148,
      sheenRoughness: 0.696,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xbfb5ad), 0.4),
    });
}

export type Textile = ReturnType<typeof createTextiles>;

interface ClothSample {
  x: number;
  y: number;
  z: number;
  ao: number;
  dent: number;
  rise: number;
  kick?: number;
  fold?: number;
  shift?: number;
  grip?: number;
}

// All cloth poses share one indexed grid. Accumulate area-weighted normals directly in
// its packed buffers so each fold can skip a temporary geometry and per-vertex accessors.
function clothNormals(index: THREE.TypedArray, p: THREE.TypedArray) {
  const normals = new Float32Array(p.length);
  const add = (i: number, x: number, y: number, z: number) => {
    normals[i] = normals[i]! + x;
    normals[i + 1] = normals[i + 1]! + y;
    normals[i + 2] = normals[i + 2]! + z;
  };
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3;
    const b = index[i + 1]! * 3;
    const c = index[i + 2]! * 3;
    const ax = p[a]! - p[b]!,
      ay = p[a + 1]! - p[b + 1]!,
      az = p[a + 2]! - p[b + 2]!;
    const cx = p[c]! - p[b]!,
      cy = p[c + 1]! - p[b + 1]!,
      cz = p[c + 2]! - p[b + 2]!;
    const x = cy * az - cz * ay,
      y = cz * ax - cx * az,
      z = cx * ay - cy * ax;
    add(a, x, y, z);
    add(b, x, y, z);
    add(c, x, y, z);
  }
  const n = new THREE.Vector3();
  for (let i = 0; i < normals.length; i += 3)
    n.fromArray(normals, i).normalize().toArray(normals, i);
  return new THREE.BufferAttribute(normals, 3);
}

/** Keep the normals on displaced folds in step with the positions, including in shadow passes. */
export function cloth(
  material: THREE.Material,
  across: number,
  along: number,
  width: number,
  length: number,
  axis: 'y' | 'z',
  sample: (u: number, v: number) => ClothSample,
) {
  const geometry = new THREE.PlaneGeometry(width, length, across, along);
  const uv = geometry.getAttribute('uv');
  const position = geometry.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(3 * position.count), 3);
  const offsets = Array.from(
    { length: axis === 'y' ? 6 : 2 },
    () => new Float32Array(position.count),
  );
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    const { x, y, z, ao, dent, rise, kick, fold, shift, grip } = sample(u, v);
    position.setXYZ(i, x, y, z);
    colors.setXYZ(i, ao, ao, ao);
    offsets[0]![i] = dent;
    offsets[1]![i] = rise;
    if (kick !== undefined) {
      offsets[2]![i] = kick;
      offsets[3]![i] = fold ?? 0;
      offsets[4]![i] = shift ?? 0;
      offsets[5]![i] = grip ?? 0;
    }
    uv.setXY(i, (u * width) / 0.152, (v * length) / 0.152);
  }
  geometry.setAttribute('color', colors);
  const index = geometry.index!.array;
  const normal = clothNormals(index, position.array);
  geometry.setAttribute('normal', normal);
  geometry.morphAttributes.position = [];
  geometry.morphAttributes.normal = [];
  for (const [k, offset] of offsets.entries()) {
    const displaced = position.clone();
    const channel = axis === 'y' && k !== 4 ? 1 : 2;
    for (let i = 0; i < position.count; i++) {
      displaced.setComponent(i, channel, position.getComponent(i, channel) + offset[i]!);
    }
    const directions = clothNormals(index, displaced.array);
    for (let i = 0; i < displaced.array.length; i++) {
      displaced.array[i] = displaced.array[i]! - position.array[i]!;
      directions.array[i] = directions.array[i]! - normal.array[i]!;
    }
    geometry.morphAttributes.position.push(displaced);
    geometry.morphAttributes.normal.push(directions);
  }
  geometry.morphTargetsRelative = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

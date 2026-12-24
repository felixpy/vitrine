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
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  geometry.morphAttributes.position = [];
  geometry.morphAttributes.normal = [];
  for (const [k, offset] of offsets.entries()) {
    const target = new THREE.BufferGeometry();
    target.setIndex(geometry.index);
    const displaced = position.clone();
    const channel = axis === 'y' && k !== 4 ? 1 : 2;
    for (let i = 0; i < position.count; i++) {
      displaced.setComponent(i, channel, position.getComponent(i, channel) + offset[i]!);
    }
    target.setAttribute('position', displaced);
    target.computeVertexNormals();
    const directions = target.getAttribute('normal');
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

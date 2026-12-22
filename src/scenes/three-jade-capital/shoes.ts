import * as THREE from 'three/webgpu';

// The long dress has no feet under its lining. Extract the paired court
// boots below the official's hem and re-fit the last to the other skeleton.
export function fitBoots(dress: THREE.BufferGeometry, official: THREE.BufferGeometry) {
  const garment = dress.clone();
  const positions = official.getAttribute('position');
  const first = garment.getAttribute('position').count;
  const source = official.index!;
  const lookup = new Int32Array(positions.count).fill(-1);
  const xyz: number[] = [];
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i),
      z = positions.getZ(i);
    if (!inBoot(x, y, z)) continue;
    const center = 0.16 * Math.sign(x);
    const shaft = THREE.MathUtils.smoothstep(y, -0.839, -0.724);
    lookup[i] = first + xyz.length / 3;
    xyz.push(
      center + 0.834 * (x - center),
      -0.9390909 + 0.88 * (y + 0.94876927) + 0.171 * shaft,
      0.036 + 0.838 * (z - 0.036),
    );
  }
  const index = Array.from(garment.index!.array);
  for (let i = 0; i < source.count; i += 3) {
    const a = lookup[source.getX(i)]!,
      b = lookup[source.getX(i + 1)]!,
      c = lookup[source.getX(i + 2)]!;
    if (a >= 0 && b >= 0 && c >= 0) index.push(a, b, c);
  }
  const position = new Float32Array(first * 3 + xyz.length);
  position.set(garment.getAttribute('position').array);
  position.set(xyz, first * 3);
  garment.setAttribute('position', new THREE.BufferAttribute(position, 3));
  garment.deleteAttribute('normal');
  const uv = garment.getAttribute('uv');
  if (uv) {
    const coords = new Float32Array((2 * position.length) / 3);
    coords.set(uv.array);
    coords.fill(0.5, first * 2);
    garment.setAttribute('uv', new THREE.BufferAttribute(coords, 2));
  }
  garment.setIndex(index);
  return garment;
}

export function inBoot(x: number, y: number, z: number) {
  return (
    y < -0.832 || (y < -0.724 && Math.abs(Math.abs(x) - 0.14) < 0.079 && z < 0.061 && z > -0.113)
  );
}

import * as THREE from 'three/webgpu';

const V = THREE.Vector3;
export const capRows = 16;

// A pose-space corrective for the shoulder. The outer edge takes its tangent
// from the bent arm. The inner edge follows the animated chest opening.
export function createShoulder(
  mesh: THREE.SkinnedMesh,
  root: THREE.Bone,
  offset: number,
  rim: { index: number; outer: number }[],
) {
  const { geometry, skeleton } = mesh;
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const toBind = skeleton.boneInverses[skeleton.bones.indexOf(root)]!.clone().invert();
  const matrix = new THREE.Matrix4();
  const count = rim.length;
  const start = rim.map(() => new V());
  const end = rim.map(() => new V());
  const crest = rim.map((_, i) => new V().fromBufferAttribute(position, offset + i));
  const base = new V().setFromMatrixPosition(toBind);
  const centre = new V(),
    delta = new V(),
    point = new V(),
    across = new V(),
    down = new V();
  const a = new V(),
    b = new V(),
    c = new V();
  const rows = Array.from({ length: capRows }, (_, j) => {
    const t = (j + 1) / (capRows + 1),
      u = 1 - t;
    return [u ** 4, 4 * t * u ** 3, 6 * t * t * u * u, 4 * t ** 3 * u, t ** 4] as const;
  });
  const patch = (j: number, i: number, target: THREE.Vector3) => {
    if (j < 0) return target.copy(start[i]!);
    if (j >= capRows) return target.copy(end[i]!);
    return target.fromBufferAttribute(position, offset + j * count + i);
  };
  return () => {
    matrix.copy(root.matrixWorld).invert().premultiply(toBind);
    centre.setScalar(0);
    for (let i = 0; i < count; i++) {
      const p = mesh.getVertexPosition(rim[i]!.index, start[i]!).applyMatrix4(matrix);
      centre.add(p);
    }
    centre.divideScalar(count);
    for (let i = 0; i < count; i++) {
      const idx = offset + capRows * count + i;
      const p = start[i]!;
      const q = mesh.getVertexPosition(idx, end[i]!).applyMatrix4(matrix);
      const arc = p.distanceTo(q);
      const neighbour = mesh.getVertexPosition(rim[i]!.outer, delta).applyMatrix4(matrix);
      across.subVectors(start[(i + 1) % count]!, start[(i + count - 1) % count]!);
      down.subVectors(p, neighbour);
      point.crossVectors(across, down).normalize();
      a.subVectors(centre, p)
        .projectOnPlane(point)
        .setLength(Math.min(0.024, arc * 0.32))
        .add(p);
      b.copy(crest[i]!).sub(base).multiplyScalar(1.258).add(base);
      mesh
        .getVertexPosition(idx + count, delta)
        .applyMatrix4(matrix)
        .sub(q)
        .normalize();
      c.copy(q).addScaledVector(delta, -Math.min(0.046, arc * 0.34));
      b.lerp(point.copy(a).lerp(c, 0.5), 1 - 0.84 * THREE.MathUtils.smoothstep(arc, 0.015, 0.116));
      for (let j = 0; j < capRows; j++) {
        const w = rows[j]!;
        point
          .copy(p)
          .multiplyScalar(w[0])
          .addScaledVector(a, w[1])
          .addScaledVector(b, w[2])
          .addScaledVector(c, w[3])
          .addScaledVector(q, w[4]);
        position.setXYZ(offset + j * count + i, point.x, point.y, point.z);
      }
    }
    for (let j = 0; j < capRows; j++)
      for (let i = 0; i < count; i++) {
        across.subVectors(patch(j, (i + 1) % count, a), patch(j, (i + count - 1) % count, b));
        down.subVectors(patch(j + 1, i, a), patch(j - 1, i, b));
        point.crossVectors(across, down).normalize();
        normal.setXYZ(offset + j * count + i, point.x, point.y, point.z);
      }
    for (const attribute of [position, normal]) {
      attribute.addUpdateRange(offset * 3, capRows * count * 3);
      attribute.needsUpdate = true;
    }
  };
}

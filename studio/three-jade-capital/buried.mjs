import { Box3, Matrix4, Vector3 } from 'three/webgpu';

// The front and back sheets of each solid expose its eight oriented corners.
// Reject boundary contacts even when two copings are nominally coplanar.
function solid(position, first) {
  const point = (k) => new Vector3().fromBufferAttribute(position, first + k);
  const box = new Box3();
  for (let i = 0; i < 8; i++) box.expandByPoint(point(i));
  const origin = point(0);
  const x = point(1).sub(origin),
    y = point(2).sub(origin),
    z = point(5).sub(origin);
  // Curving a length of gallery after construction also bends its blocks.
  // Only an affine image of the original box is a valid containment proof.
  if (
    point(4).sub(point(5)).distanceToSquared(x) > 1e-10 ||
    point(7).sub(point(2)).distanceToSquared(z) > 1e-10 ||
    point(6).sub(point(3)).distanceToSquared(z) > 1e-10
  )
    return;
  const matrix = new Matrix4().makeBasis(x, y, z).setPosition(origin);
  if (Math.abs(matrix.determinant()) < 1e-12) return;
  const inset = new Vector3(0.00012 / x.length(), 0.00012 / y.length(), 0.00012 / z.length());
  const inverse = matrix.invert();
  const q = new Vector3();
  function inside(p) {
    q.copy(p).applyMatrix4(inverse);
    return (
      q.x > inset.x &&
      q.x < 1 - inset.x &&
      q.y > inset.y &&
      q.y < 1 - inset.y &&
      q.z > inset.z &&
      q.z < 1 - inset.z
    );
  }
  return { box, contains: (a, b, c) => inside(a) && inside(b) && inside(c) };
}

function spatialIndex(items) {
  const box = new Box3();
  for (const item of items) box.union(item.box);
  if (items.length <= 7) return { box, items };
  const span = box.getSize(new Vector3());
  const axis = span.x >= span.z && span.x >= span.y ? 'x' : span.z >= span.y ? 'z' : 'y';
  const middle = (item) => item.box.min[axis] + item.box.max[axis];
  items.sort((a, b) => middle(a) - middle(b));
  const n = items.length >> 1;
  return { box, left: spatialIndex(items.slice(0, n)), right: spatialIndex(items.slice(n)) };
}

export function buried(shape) {
  const p = shape.getAttribute('position');
  const mask = new Uint8Array(p.count);
  const starts = shape.userData.blocks;
  if (!starts?.length) return mask;
  const tree = spatialIndex(starts.map((i) => solid(p, i)).filter(Boolean));
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  const bounds = new Box3();
  function hidden(node) {
    if (!node.box.containsBox(bounds)) return false;
    if (!node.items) return hidden(node.left) || hidden(node.right);
    for (const volume of node.items) {
      if (volume.box.containsBox(bounds) && volume.contains(a, b, c)) return true;
    }
    return false;
  }
  // A vertex is dispensable only when *every* incident triangle is inside
  // a convex solid. Neither AO samples nor camera visibility enter the test.
  const faces = shape.index.array;
  mask.fill(255);
  for (let j = 0; j < faces.length; j += 3) {
    const u = faces[j],
      v = faces[j + 1],
      w = faces[j + 2];
    if (!mask[u] && !mask[v] && !mask[w]) continue;
    a.fromBufferAttribute(p, u);
    b.fromBufferAttribute(p, v);
    c.fromBufferAttribute(p, w);
    bounds.min.copy(a).min(b).min(c);
    bounds.max.copy(a).max(b).max(c);
    if (!hidden(tree)) mask[u] = mask[v] = mask[w] = 0;
  }
  return mask;
}

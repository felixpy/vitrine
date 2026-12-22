import * as THREE from 'three/webgpu';

const leafSize = 36;
const clearance = 0.38;

// Keep the triangles in their existing order. Masonry lays out each surface
// contiguously, so a bottom-up tree needs neither a sort nor a second index.
function collisionTree(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position');
  const index = geometry.index?.array;
  const count = index?.length ?? position.count;
  const leaves = Math.ceil(count / leafSize);
  const bounds = new Float32Array(leaves * 12);
  const stack = new Uint32Array(48);
  const triangle = new THREE.Triangle();
  const closest = new THREE.Vector3();
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let j = 0; j < leaves; j++) {
    const end = Math.min(count, (j + 1) * leafSize);
    box.makeEmpty();
    for (let i = j * leafSize; i < end; i++) {
      box.expandByPoint(point.fromBufferAttribute(position, index?.[i] ?? i));
    }
    box.min.toArray(bounds, 6 * (leaves + j));
    box.max.toArray(bounds, 6 * (leaves + j) + 3);
  }
  for (let i = leaves - 1; i > 0; i--) {
    const child = i * 12;
    for (let axis = 0; axis < 3; axis++) {
      const k = child + axis;
      bounds[i * 6 + axis] = Math.min(bounds[k]!, bounds[k + 6]!);
      bounds[i * 6 + axis + 3] = Math.max(bounds[k + 3]!, bounds[k + 9]!);
    }
  }
  box.min.fromArray(bounds, 6);
  box.max.fromArray(bounds, 9);

  function intersects(center: THREE.Vector3, radius: number) {
    const { x, y, z } = center;
    const limit = radius * radius;
    let top = 1;
    stack[0] = 1;
    while (top) {
      const i = stack[--top]!,
        k = i * 6;
      if (
        x + radius < bounds[k]! ||
        x - radius > bounds[k + 3]! ||
        y + radius < bounds[k + 1]! ||
        y - radius > bounds[k + 4]! ||
        z + radius < bounds[k + 2]! ||
        z - radius > bounds[k + 5]!
      )
        continue;
      if (i < leaves) {
        stack[top++] = i * 2;
        stack[top++] = i * 2 + 1;
        continue;
      }
      const begin = (i - leaves) * leafSize;
      const end = Math.min(count, begin + leafSize);
      for (let j = begin; j < end; j += 3) {
        triangle.a.fromBufferAttribute(position, index?.[j] ?? j);
        triangle.b.fromBufferAttribute(position, index?.[j + 1] ?? j + 1);
        triangle.c.fromBufferAttribute(position, index?.[j + 2] ?? j + 2);
        triangle.closestPointToPoint(center, closest);
        const d2 = closest.distanceToSquared(center);
        if (d2 < limit) return true;
      }
    }
    return false;
  }
  return { box, intersects };
}

type Shape = ReturnType<typeof collisionTree>;
interface Instance {
  shape: Shape;
  inverse: THREE.Matrix4;
  scale: number;
  bounds: THREE.Box3;
}

export function solidCity() {
  const trees = new WeakMap<THREE.BufferGeometry, Shape>();
  const sites: Instance[] = [],
    nearby: Instance[] = [];
  const center = new THREE.Vector3();
  function prepare(geometry: THREE.BufferGeometry) {
    let shape = trees.get(geometry);
    if (!shape) {
      shape = collisionTree(geometry);
      trees.set(geometry, shape);
    }
    return shape;
  }
  function add(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
    const shape = prepare(geometry);
    const world = matrix.clone();
    const inverse = world.clone().invert();
    const scale = 1 / world.getMaxScaleOnAxis();
    const bounds = shape.box.clone().applyMatrix4(world);
    sites.push({ inverse, scale, shape, bounds });
  }
  function near(origin: THREE.Vector3) {
    nearby.length = 0;
    for (const site of sites) if (site.bounds.distanceToPoint(origin) < 72) nearby.push(site);
  }
  function blocked(x: number, y: number, z: number, r = clearance) {
    for (const site of nearby) {
      const { min, max } = site.bounds;
      if (
        x + r < min.x ||
        x - r > max.x ||
        y + r < min.y ||
        y - r > max.y ||
        z + r < min.z ||
        z - r > max.z
      )
        continue;
      center.set(x, y, z).applyMatrix4(site.inverse);
      if (site.shape.intersects(center, r * site.scale)) return true;
    }
    return false;
  }
  return { add, near, blocked };
}

import * as THREE from 'three/webgpu';
import type { Pigments } from './pigment';
import { splatGeometry } from './splat-geometry';

interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// Counting sort already produced a scanline index for each depth. Traversing the
// original bins preserves the blend order, including ties between hidden surfaces.
export function copyVisible(batch: Pigments, rect: Bounds, target: Uint32Array) {
  const { points, ends } = batch;
  const lowerBound = (start: number, end: number, y: number) => {
    while (start < end) {
      const mid = (start + end) >>> 1;
      if (points[mid * 4]! >>> 16 < y) start = mid + 1;
      else end = mid;
    }
    return start;
  };
  let start = 0,
    out = 0;
  for (const end of ends) {
    if (end === start) continue;
    const from = lowerBound(start, end, rect.top);
    const to = lowerBound(from, end, rect.bottom);
    start = end;
    for (let k = from * 4; k < to * 4; k += 4) {
      const xy = points[k]!;
      const x = xy & 65535;
      if (x < rect.left || x >= rect.right) continue;
      if (out + 4 > target.length) return -1;
      target[out++] = xy;
      target[out++] = points[k + 1]!;
      target[out++] = points[k + 2]!;
      target[out++] = points[k + 3]!;
    }
  }
  return out / 4;
}

function buffer(points: Uint32Array) {
  const geometry = splatGeometry();
  const attribute = new THREE.InstancedBufferAttribute(points, 4);
  attribute.gpuType = THREE.IntType;
  geometry.setAttribute('pigment', attribute);
  geometry.instanceCount = points.length / 4;
  return { geometry, attribute, points };
}

/** Front-facing views only. Padding covers motion and the projected kernel in plate units. */
export function visiblePigments(batch: Pigments, padding: number) {
  const { width, height } = batch;
  const full = buffer(batch.points).geometry;
  const capacity = Math.floor(batch.count / 2);
  let compact: ReturnType<typeof buffer> | undefined;
  let resident: { x: number; y: number; radius: number; geometry: typeof full } | undefined;
  const reserve = 48;
  let lastX = 0,
    lastY = 0,
    lastSize = 0;
  function select(panX: number, panY: number, zoom: number, tilt: number) {
    const x = 512 - panX,
      y = 512 - panY;
    const size = 512 / zoom + padding;
    const moving =
      Math.max(Math.abs(lastX - x), Math.abs(lastY - y), Math.abs(lastSize - size)) > reserve / 4;
    lastX = x;
    lastY = y;
    lastSize = size;
    if (tilt !== 0 || zoom < 2) return full;
    const covered =
      resident &&
      Math.max(Math.abs(x - resident.x), Math.abs(y - resident.y)) + size <= resident.radius;
    if (resident && covered && (moving || resident.radius - size < 2 * reserve))
      return resident.geometry;
    // During a fling use the complete plate until a single reusable window can cover the view.
    if (moving) return full;
    const radius = size + reserve;
    const bounds = {
      left: Math.floor(((x - radius) * width) / 1024) - 1,
      right: Math.ceil(((x + radius) * width) / 1024),
      top: Math.floor(((y - radius) * height) / 1024) - 1,
      bottom: Math.ceil(((y + radius) * height) / 1024),
    };
    // There is always one primary sample per texel before the hidden layers.
    const area =
      (Math.min(bounds.right, width) - Math.max(0, bounds.left)) *
      (Math.min(bounds.bottom, height) - Math.max(0, bounds.top));
    if (area > capacity) {
      resident = { x, y, radius, geometry: full };
      return full;
    }
    compact ??= buffer(new Uint32Array(capacity * 4));
    const count = copyVisible(batch, bounds, compact.points);
    if (count > 0) {
      compact.geometry.instanceCount = count;
      compact.attribute.clearUpdateRanges();
      compact.attribute.addUpdateRange(0, count * 4);
      compact.attribute.needsUpdate = true;
    }
    // A very dense window is cheaper to draw from the already resident full buffer.
    resident = { x, y, radius, geometry: count > 0 ? compact.geometry : full };
    return resident.geometry;
  }
  return {
    full,
    select,
    dispose() {
      full.dispose();
      compact?.geometry.dispose();
    },
  };
}

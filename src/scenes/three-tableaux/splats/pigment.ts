import { groupMask, hiddenBit, Medium, mediumOf, strengthMask } from './relief';
import { inverseDistance, maxTravel } from './view';

// Far to near in the rest pose. Off-axis translation preserves this order.
// The side inspection view and local motion reuse it as an approximation.
export interface Pigments {
  /** Four words per splat: XY, RGB + inverse depth, normal + brush, motion + group + luminance. */
  points: Uint32Array;
  /** Exclusive ends of the depth bins. Packed XY is ascending inside each bin. */
  ends: Uint32Array;
  subject: Uint32Array;
  width: number;
  height: number;
  count: number;
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const pack = (r: number, g: number, b: number, a: number) => r | (g << 8) | (b << 16) | (a << 24);

// Continue the far surface a short distance *behind* an occluder. The extra
// samples stay at the far depth and inherit its motion, including at cloud edges.
function hiddenPigment(
  width: number,
  height: number,
  depth: Uint8Array,
  flow: Uint8Array,
  groups: Uint8Array,
) {
  const n = width * height,
    source = new Int32Array(n).fill(-1),
    queue = new Int32Array(n);
  let head = 0,
    tail = 0;
  const neighbors = [-width, width, 1, -1];
  const discontinuity = 16;
  const adjacent = (i: number, j: number) =>
    j >= 0 && j < n && Math.abs((i % width) - (j % width)) <= 1;
  const distance = (i: number, j: number) =>
    Math.abs((i % width) - (j % width)) + Math.abs(Math.floor(i / width) - Math.floor(j / width));
  // Four-connected growth measures Manhattan distance in source texels. A
  // diagonal edge can uncover both components of the camera disparity at once.
  const level = (inverseDistance(1) - inverseDistance(0)) / 255;
  const disparityPerLevel = ((maxTravel.x * width + maxTravel.y * height) / 1024) * level;
  const reach = (jump: number) => 2 + jump * disparityPerLevel;
  // Adjacent estimates within one projected plate pixel can represent one surface.
  const tolerance = Math.floor(1 / ((maxTravel.x + maxTravel.y) * level));
  const behind = (a: number, b: number) => depth[a]! <= depth[b]! + tolerance;
  const separates = (far: number, near: number) => {
    const a = mediumOf(flow[far]!),
      b = mediumOf(flow[near]!);
    if (a === Medium.subject) return false;
    if (b === Medium.subject || depth[near]! - depth[far]! > discontinuity) return true;
    if (a === b) return false;
    if (a === Medium.water || a === Medium.pad)
      return b !== Medium.water && b !== Medium.pad && behind(far, near);
    return (
      (a === Medium.cloud && b === Medium.foliage) ||
      (a === Medium.still && depth[far]! < 9 && b !== Medium.still)
    );
  };
  const extend = (crosses: (far: number, near: number) => boolean, band = 0) => {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        // Stroke height is a joint offset, not an amplitude. Even a short
        // fleck can uncover the bank when it turns about a side pivot.
        if (
          source[i] !== -1 ||
          (band && mediumOf(flow[i]!) !== Medium.stroke && (flow[i]! & strengthMask) < 6)
        )
          continue;
        for (const delta of neighbors) {
          const j = i + delta;
          if (!crosses(j, i)) continue;
          if (source[i] === -1) queue[tail++] = i;
          if (source[i] === -1 || depth[j]! < depth[source[i]!]!) source[i] = j;
        }
      }
    }
    while (head < tail) {
      const i = queue[head++]!,
        at = source[i]!;
      const d = depth[at]!;
      const jump = Math.max(0, depth[i]! - d);
      const margin =
        mediumOf(flow[i]!) === Medium.subject
          ? 22
          : d < 12
            ? 42
            : d < 42
              ? 32
              : Math.min(24, 7 + jump * 0.19);
      const range = band || Math.max(margin, reach(jump));
      if (distance(i, at) >= range) continue;
      for (const delta of neighbors) {
        const j = i + delta;
        if (!adjacent(i, j) || source[j] !== -1 || !crosses(at, j)) continue;
        source[j] = at;
        queue[tail++] = j;
      }
    }
  };
  extend(separates);

  // Opposite edges of a narrow occluder can hide two unrelated backgrounds.
  // Continue only the farther one through their overlap, within camera reach.
  const extra = new Map<number, number>();
  const continueFarther = (i: number, far: number) => {
    for (const delta of neighbors) {
      const j = i + delta;
      if (!adjacent(i, j)) continue;
      const mid = source[j]!;
      if (
        mid < 0 ||
        depth[mid]! - depth[far]! <= discontinuity ||
        depth[j]! - depth[mid]! <= discontinuity ||
        extra.has(j)
      )
        continue;
      if (distance(j, far) <= reach(depth[j]! - depth[far]!)) extra.set(j, far);
    }
  };
  for (let k = 0; k < tail; k++) {
    const i = queue[k]!;
    continueFarther(i, source[i]!);
  }
  // Map iterators visit new entries in insertion order, so each ray is queued once.
  for (const [i, far] of extra) continueFarther(i, far);

  // Equally deep crowns can pull apart. Reserve true depth edges first.
  if (groups.length)
    extend((a, b) => {
      const from = mediumOf(flow[a]!),
        kind = mediumOf(flow[b]!);
      // A lifted brushstroke uncovers its support, never another moving tip.
      if (kind === Medium.stroke) return from === Medium.foliage && behind(a, b);
      if ((kind !== Medium.foliage && kind !== Medium.flower) || !behind(a, b)) return false;
      return (
        from === Medium.still ||
        ((from === Medium.foliage || from === Medium.flower) && groups[a] !== groups[b])
      );
    }, 9);
  // Reflect a few pixels across the silhouette. Copying its first visible
  // pixel everywhere leaves long, dark streaks of mixed foreground pigment.
  for (let j = 0; j < tail; j++) {
    const i = queue[j]!,
      a = source[i]!;
    const x = a % width,
      y = Math.floor(a / width);
    const dx = x - (i % width),
      dy = y - Math.floor(i / width);
    const radius = Math.min(1.65, 12 / Math.max(1, Math.hypot(dx, dy)));
    const shade = depth[a]!,
      plane = mediumOf(flow[a]!);
    let seed = Math.imul(i ^ 0xaca5, 0x854863);
    for (let k = 0; k < 7; k++) {
      seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
      const offset = radius * (1 - k * 0.124);
      const u = Math.round(x + dx * offset) + ((seed >>> 22) % 5) - 2;
      const v = Math.round(y + dy * offset) + ((seed >>> 14) % 5) - 2;
      if (u < 0 || u >= width || v < 0 || v >= height) continue;
      const dest = v * width + u;
      if (mediumOf(flow[dest]!) !== plane || Math.abs(depth[dest]! - shade) > 10) continue;
      if ((plane !== Medium.still && groups[dest] !== groups[a]) || !behind(dest, i)) continue;
      source[i] = dest;
      break;
    }
  }
  return { source, extra };
}

// Separate the fixed colour of the reflected garden from the painted
// high-frequency highlights. Samples stop at pads, banks and the subject.
function waterTone(tone: Uint8Array, flow: Uint8Array, width: number, x: number, y: number) {
  const i = y * width + x;
  let total = tone[i]! * 2,
    count = 2;
  const radius = Math.min(12, x, width - 1 - x);
  for (let v = -6; v <= 6; v += 3) {
    const row = i + width * v;
    for (let u = -radius; u <= radius; u += 4) {
      const j = row + u;
      if (mediumOf(flow[j] ?? 0) !== Medium.water) continue;
      total += tone[j]!;
      count++;
    }
  }
  return total / count;
}

export function scatter(
  width: number,
  height: number,
  colors: Uint8ClampedArray,
  atlas: Uint8Array,
): Pigments {
  const n = width * height;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 65536 ||
    height > 65536 ||
    colors.length !== 4 * n ||
    (atlas.length !== n * 2 && atlas.length !== n * 3)
  )
    throw new Error('Mismatched pigment and depth samples');
  const depth = atlas.subarray(0, n),
    flow = atlas.subarray(n, 2 * n),
    groups = atlas.subarray(2 * n);
  const { source: behind, extra } = hiddenPigment(width, height, depth, flow, groups);
  const tone = new Uint8Array(n),
    offsets = new Uint32Array(512);
  for (let i = 0; i < n; i++) {
    if (groups.length && groups[i]! > groupMask)
      throw new Error('Group ID overlaps the hidden layer bit');
    tone[i] = (colors[4 * i]! * 3 + colors[4 * i + 1]! * 6 + colors[4 * i + 2]!) * 0.1;
  }
  const samples = (
    visit: (
      position: number,
      source: number,
      z: number,
      under: boolean,
      coversFar?: boolean,
    ) => void,
  ) => {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        visit(i, i, depth[i]!, false);
        const back = behind[i]!;
        if (back < 0 || (mediumOf(flow[i]!) !== Medium.subject && ((x + y) & 1) !== 0)) continue;
        // Shorelines and lifted subjects can disagree with the depth estimate.
        // Borrow the background's ink and motion, never a closer depth.
        const far = extra.get(i);
        visit(i, back, Math.min(depth[i]!, depth[back]!), true, far !== undefined);
        if (far !== undefined) visit(i, far, depth[far]!, true);
      }
  };
  // The underpainting must draw first even where the depth is quantized to the same bin.
  const order = (z: number, under: boolean) => 2 * z + (under ? 0 : 1);
  samples((_, _i, z, under) => {
    const bin = order(z, under);
    offsets[bin] = offsets[bin]! + 1;
  });
  let count = 0;
  for (let i = 0; i < offsets.length; i++) {
    const total = offsets[i]!;
    offsets[i] = count;
    count += total;
  }
  const points = new Uint32Array(count * 4);
  const figure: number[] = [];
  samples((p, i, z, under, coversFar) => {
    const x = i % width,
      y = Math.floor(i / width);
    const bin = order(z, under);
    const j = offsets[bin]! * 4;
    offsets[bin] = offsets[bin]! + 1;
    const dx = Math.min(2, x, width - 1 - x),
      dy = Math.min(2, y, height - 1 - y) * width;
    const h = tone[i + dx]! - tone[i - dx]!,
      v = tone[i + dy]! - tone[i - dy]!;
    const mean =
      mediumOf(flow[i]!) === Medium.water
        ? waterTone(tone, flow, width, x, y)
        : (tone[i + dx]! + tone[i - dx]! + tone[i + dy]! + tone[i - dy]! + tone[i]!) * 0.2;
    const tangent = byte((Math.atan2(h, -v) / Math.PI + 1) * 127.5);
    const edge = byte((Math.abs(h) + Math.abs(v)) * 1.8);
    // A larger stencil stabilises low-relief normals without flattening the ink.
    const u = Math.min(5, x, width - 1 - x),
      w = Math.min(5, y, height - 1 - y) * width;
    const nx = byte(128 + 9 * (depth[i + u]! - depth[i - u]!) + 0.45 * h);
    const ny = byte(128 + 9 * (depth[i + w]! - depth[i - w]!) + 0.45 * v);
    points[j] = (p % width) | (Math.floor(p / width) << 16);
    points[j + 1] = pack(colors[i * 4]!, colors[i * 4 + 1]!, colors[i * 4 + 2]!, z);
    if (!under && mediumOf(flow[i]!) === Medium.subject && groups[i] !== groupMask)
      figure.push(points[j]!, points[j + 1]!);
    // Underpainting uses seven bits of brush contrast. Its high bit marks
    // the nearer of two hidden surfaces, which must occlude the farther ink.
    const contrast = under ? (edge >>> 1) | (coversFar ? hiddenBit : 0) : edge;
    points[j + 2] = pack(nx, ny, tangent, contrast);
    const group = (groups[i] ?? 0) & groupMask;
    points[j + 3] = pack(flow[i]!, group | (under ? hiddenBit : 0), byte(mean), tone[i]!);
  });
  return { points, ends: offsets, subject: Uint32Array.from(figure), width, height, count };
}

// The low byte holds a three-bit medium and five-bit strength. The group
// byte reserves its high bit for the hidden layer when uploaded to the GPU.
export const Medium = {
  still: 0,
  water: 1,
  pad: 2,
  cloud: 3,
  foliage: 4,
  flower: 5,
  stroke: 6,
  subject: 7,
} as const;
export const strengthBits = 5;
export const strengthMask = (1 << strengthBits) - 1;
export const hiddenBit = 1 << 7;
export const groupMask = hiddenBit - 1;
export const mediumOf = (byte: number) => byte >>> strengthBits;
export const motionByte = (medium: number, strength: number) =>
  (medium << strengthBits) | Math.round(strengthMask * Math.max(0, Math.min(strength, 1)));

const version = 0x54414231; // TAB1
const header = 12;

/** Decompressed layout: TAB1, width, height (big endian), then byte planes in raster order. */
export function encodeRelief(
  width: number,
  height: number,
  depth: Uint8Array,
  motion: Uint8Array,
  groups?: Uint8Array,
) {
  const planes = groups ? [depth, motion, groups] : [depth, motion];
  const n = width * height;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    planes.some((a) => a.length !== n) ||
    groups?.some((g) => g > groupMask)
  )
    throw new Error('Invalid relief planes');
  const bytes = new Uint8Array(header + n * planes.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, version);
  view.setUint32(4, width);
  view.setUint32(8, height);
  planes.forEach((plane, i) => bytes.set(plane, header + i * n));
  return bytes;
}

export function decodeRelief(bytes: Uint8Array, width: number, height: number, planes: 2 | 3) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.length !== header + width * height * planes ||
    view.getUint32(0) !== version ||
    view.getUint32(4) !== width ||
    view.getUint32(8) !== height
  )
    throw new Error('Unexpected relief format or dimensions');
  return bytes.subarray(header);
}

/** Preserve native sampling until the budget is exhausted, then scale both axes together. */
export function samplingGrid(width: number, height: number, budget: number) {
  if (![width, height, budget].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error('Invalid sampling grid');
  const scale = Math.min(1, Math.sqrt(budget / (width * height)));
  return {
    width: Math.min(budget, Math.max(1, Math.floor(width * scale))),
    height: Math.min(budget, Math.max(1, Math.floor(height * scale))),
  };
}

// Averages would blend two group IDs into a third one. Keep the depth, motion
// and group of the same source sample at the centre of each filtered footprint.
export function sampleRelief(
  atlas: Uint8Array,
  width: number,
  height: number,
  grid: { width: number; height: number },
) {
  if (width === grid.width && height === grid.height) return atlas;
  const src = width * height,
    dst = grid.width * grid.height;
  const sampled = new Uint8Array(dst * (atlas.length / src));
  for (let y = 0; y < grid.height; y++) {
    const row = Math.floor(((y + 0.5) * height) / grid.height) * width;
    for (let x = 0; x < grid.width; x++) {
      const i = row + Math.floor(((x + 0.5) * width) / grid.width);
      const j = y * grid.width + x;
      sampled[j] = atlas[i]!;
      sampled[j + dst] = atlas[i + src]!;
      if (atlas.length > 2 * src) sampled[j + 2 * dst] = atlas[i + 2 * src]!;
    }
  }
  return sampled;
}

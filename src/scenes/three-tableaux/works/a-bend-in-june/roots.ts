// Store a joint relative to each painted pixel. Absolute 2 × 4 quantization
// keeps every sample of a head on exactly the same pivot, including the fringe.
export const blossomBit = 64;
export const rootBias = blossomBit / 2;
export const pitchX = 2;
export const pitchY = 4;
export const headingBias = 63;
export const headingStep = Math.PI / 162;

export function jointAt(x: number, y: number, group: number, height: number) {
  return {
    x: (Math.floor(x / pitchX) + (group & (blossomBit - 1)) - rootBias) * pitchX,
    y: (Math.floor(y / pitchY) + height) * pitchY,
    flower: (group & blossomBit) !== 0,
  };
}

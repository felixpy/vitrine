// Continue the smoother edge of the two meeting at the upper-left corner.
function predict(left: number, above: number, corner: number) {
  return Math.abs(above - corner) < Math.abs(left - corner) ? left : above;
}

// The first four bytes hold the dimensions. One mask byte covers eight vertical
// samples, followed by the nonzero residuals in scanline order.
const payloadStart = (width: number, rows: number) => 4 + Math.ceil(rows / 8) * width;

export function encodeDepth(pixels: Uint16Array, width: number, rows: number) {
  if (pixels.length !== width * rows) throw new Error('Wrong solar depth dimensions');
  let cursor = payloadStart(width, rows);
  const data = new Uint8Array(cursor + 3 * pixels.length);
  const view = new DataView(data.buffer);
  view.setUint16(0, width);
  view.setUint16(2, rows);
  for (let y = 0; y < rows; y++) {
    const mask = 4 + (y >> 3) * width;
    const bit = 1 << (y & 7);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const left = x ? pixels[i - 1]! : 0;
      const above = y ? pixels[i - width]! : 0;
      const corner = x && y ? pixels[i - width - 1]! : 0;
      // Wrap in signed 16-bit space before zigzag encoding, including at silhouettes.
      const delta = ((pixels[i]! - predict(left, above, corner)) << 16) >> 16;
      if (!delta) continue;
      data[mask + x] = data[mask + x]! | bit;
      const code = (delta << 1) ^ (delta >> 15);
      if (code <= 255) data[cursor++] = code - 1;
      else {
        data[cursor++] = 255;
        view.setUint16(cursor, code, true);
        cursor += 2;
      }
    }
  }
  return data.subarray(0, cursor);
}

export function decodeDepth(data: Uint8Array, width: number, rows: number) {
  let cursor = payloadStart(width, rows);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < cursor || view.getUint16(0) !== width || view.getUint16(2) !== rows) {
    throw new Error('Invalid solar depth atlas');
  }
  // The shader samples RG8 with the high byte in red. Keep just one decoded copy.
  const rg = new Uint8Array(width * rows * 2);
  const stride = width * 2;
  for (let y = 0; y < rows; y++) {
    const mask = 4 + (y >> 3) * width;
    const bit = 1 << (y & 7);
    let left = 0;
    let corner = 0;
    for (let x = 0, i = y * stride; x < width; x++, i += 2) {
      const above = y ? (rg[i - stride]! << 8) | rg[i - stride + 1]! : 0;
      let depth = predict(left, above, corner);
      if (data[mask + x]! & bit) {
        let code = view.getUint8(cursor++) + 1;
        if (code === 256) {
          code = view.getUint16(cursor, true);
          cursor += 2;
        }
        depth = (depth + ((code >>> 1) ^ -(code & 1))) & 65535;
      }
      rg[i] = depth >>> 8;
      rg[i + 1] = depth;
      corner = above;
      left = depth;
    }
  }
  if (cursor !== data.length) throw new Error('Unexpected solar depth payload length');
  return rg;
}

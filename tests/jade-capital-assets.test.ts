import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decodeSun, readShade, splitShade } from '@scenes/three-jade-capital/shade';
import { decodeDepth, encodeDepth } from '@scenes/three-jade-capital/sun-depth';
import { expect, it } from 'vitest';
import { readCourtModel } from '../studio/three-jade-capital/garment.mjs';

const assets = 'public/assets/three-jade-capital/';

// Fingerprint the inputs to the shaders and tailoring, independent of the storage codec.
// The index stream is widened back to the original uint32 format for the comparison.
it.each([
  ['official', 'e77c6364f828ee880d84ad76287f53fe0876922589dc84eb513fcb6a824941e1'],
  ['lady', '64de1d2c875ac1a114256173cf07bb44946289ea077ef4230c22bd8c78a28a53'],
])('preserves the %s mesh, winding, UVs and both sampled JPEGs', async (name, digest) => {
  const { geometry, images } = await readCourtModel(
    readFileSync(assets + 'court-' + name + '.glb'),
  );
  const hash = createHash('sha256');
  hash.update(geometry.getAttribute('position').array);
  hash.update(geometry.getAttribute('uv').array);
  hash.update(Uint32Array.from(geometry.getIndex().array));
  for (const image of images) hash.update(image);
  expect(hash.digest('hex')).toBe(digest);
});

it('restores the original shadow atlas byte for byte in shader RG order', () => {
  const data = gunzipSync(readFileSync(assets + 'sunlight.bin'));
  const rg = decodeSun(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  expect(createHash('sha256').update(rg).digest('hex')).toBe(
    'a4038b20e6333a00d3f8d27b5965bbe092697e10148a2374a4615af4f47448d1',
  );
});

it('transfers the entire masonry bake without detaching the costume tables', () => {
  const raw = gunzipSync(readFileSync(assets + 'shade.bin'));
  const expected = readShade(Uint8Array.from(raw).buffer);
  const { data, masonry, robes } = splitShade(Uint8Array.from(raw).buffer);
  const worker = structuredClone(masonry, { transfer: [data] });
  expect(data.byteLength).toBe(0);
  expect(robes.size).toBe(3);
  expect(worker.size + robes.size).toBe(expected.size);
  for (const [name, original] of expected) {
    const table = (name.startsWith('robe-') ? robes : worker).get(name)!;
    expect(Buffer.compare(table, original), name).toBe(0);
    if (name.startsWith('robe-')) expect(table.buffer.byteLength).toBe(table.byteLength);
  }
});

it('round-trips every 16-bit depth and partial rows of the residual mask', () => {
  const width = 257,
    rows = 257;
  const values = Uint16Array.from({ length: width * rows }, (_, i) =>
    i < 65536 ? i * 7919 : [0, 65535, 0, 32768, 128, 127, 255, 256, 0][i % 9]!,
  );
  const bytes = encodeDepth(values, width, rows);
  const expected = Buffer.alloc(2 * values.length);
  values.forEach((value, i) => expected.writeUInt16BE(value, i * 2));
  const padded = Buffer.concat([Buffer.alloc(3), bytes]);
  expect(expected.equals(decodeDepth(padded.subarray(3), width, rows))).toBe(true);
});

it('rejects wrong dimensions, truncation and trailing data', () => {
  const bytes = encodeDepth(new Uint16Array([0, 32768]), 2, 1);
  expect(() => decodeDepth(bytes, 1, 2)).toThrow();
  expect(() => decodeDepth(bytes.subarray(0, -1), 2, 1)).toThrow();
  expect(() => decodeDepth(new Uint8Array([...bytes, 0]), 2, 1)).toThrow();
});

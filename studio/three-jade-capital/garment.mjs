import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const directory = fileURLToPath(
  new URL('../../public/assets/three-jade-capital/', import.meta.url),
);
const extension = 'EXT_meshopt_compression';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(() => ({
  name: 'geometry-only',
  // The bake runs without a DOM. Copy the original JPEG streams without decoding them.
  loadTexture: () => Promise.resolve(null),
}));

export async function readCourtModel(bytes) {
  const { scene, parser } = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
  const { json } = parser;
  assert.equal(scene.children.length, 1);
  const geometry = scene.children[0].geometry;
  const material = json.materials[json.meshes[0].primitives[0].material];
  const images = await Promise.all(
    [material.pbrMetallicRoughness.baseColorTexture, material.normalTexture].map(async (ref) => {
      const image = json.images[json.textures[ref.index].source];
      assert.equal(image.mimeType, 'image/jpeg');
      return Buffer.from(await parser.getDependency('bufferView', image.bufferView));
    }),
  );
  return { geometry, images, json };
}

export async function garment(source) {
  const model = await readCourtModel(readFileSync(join(directory, 'court-' + source + '.glb')));
  return model.geometry;
}

function pack({ geometry, images, json }, encoder) {
  const { position, uv } = geometry.attributes;
  assert(position.count < 65536 && uv.count === position.count);
  assert(geometry.index.array.every((value) => value < position.count));
  const indices = Uint16Array.from(geometry.index.array);
  assert(position.array instanceof Float32Array && uv.array instanceof Float32Array);
  const chunks = [];
  let length = 0;
  function append(bytes) {
    const offset = length;
    const pad = -bytes.byteLength & 3;
    chunks.push(bytes, Buffer.alloc(pad));
    length += bytes.byteLength + pad;
    return { buffer: 0, byteOffset: offset, byteLength: bytes.byteLength };
  }

  // sew() recomputes normals after altering the sleeves and boots. Preserve index order
  // for the fitted costumes and their baked visibility, including the first corner of each face.
  let decoded = 0;
  const accessors = [];
  const views = [];
  function stream(values, count, type, bounds) {
    const index = type === 'SCALAR';
    const stride = values.byteLength / count;
    const mode = index ? 'INDICES' : 'ATTRIBUTES';
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    const compressed = encoder.encodeGltfBuffer(bytes, count, stride, mode);
    accessors.push({
      bufferView: views.length,
      componentType: index ? 5123 : 5126,
      count,
      type,
      ...bounds,
    });
    views.push({
      buffer: 1,
      byteOffset: decoded,
      byteLength: bytes.length,
      target: index ? 34963 : 34962,
      extensions: { [extension]: { ...append(compressed), byteStride: stride, count, mode } },
    });
    decoded += bytes.length;
  }
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  stream(position.array, position.count, 'VEC3', { min: min.toArray(), max: max.toArray() });
  stream(uv.array, uv.count, 'VEC2');
  stream(indices, indices.length, 'SCALAR');
  const photos = images.map((image) => {
    const bufferView = views.length;
    views.push(append(image));
    return { bufferView, mimeType: 'image/jpeg' };
  });
  const metadata = Buffer.from(
    JSON.stringify({
      asset: json.asset,
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] },
      ],
      materials: [
        { pbrMetallicRoughness: { baseColorTexture: { index: 0 } }, normalTexture: { index: 1 } },
      ],
      images: photos,
      textures: [{ source: 0 }, { source: 1 }],
      accessors,
      bufferViews: views,
      buffers: [
        { byteLength: length },
        { byteLength: decoded, extensions: { [extension]: { fallback: true } } },
      ],
      extensionsUsed: [extension],
      extensionsRequired: [extension],
    }),
  );
  const padding = Buffer.alloc(-metadata.length & 3, 32);
  const jsonLength = metadata.length + padding.length;
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + jsonLength + length, 8);
  header.writeUInt32LE(jsonLength, 12);
  header.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(length);
  bin.write('BIN', 4);
  return Buffer.concat([header, metadata, padding, bin, ...chunks]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { MeshoptEncoder } = await import('meshoptimizer/encoder');
  await MeshoptEncoder.ready;
  const [, , source, output = directory] = process.argv;
  if (!source) throw new Error('Pass the directory containing the two original court GLBs');
  for (const [file, name] of [
    ['woman.glb', 'court-lady.glb'],
    ['man.glb', 'court-official.glb'],
  ]) {
    const input = await readCourtModel(readFileSync(join(source, file)));
    const bytes = pack(input, MeshoptEncoder);
    const model = await readCourtModel(bytes);
    for (const key of ['position', 'uv'])
      assert.deepEqual(model.geometry.attributes[key].array, input.geometry.attributes[key].array);
    assert.deepEqual(
      Uint32Array.from(model.geometry.index.array),
      Uint32Array.from(input.geometry.index.array),
    );
    assert.deepEqual(model.images, input.images);
    writeFileSync(join(output, name), bytes);
    console.log(name, bytes.length, 'bytes');
  }
}

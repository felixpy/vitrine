// node estimate.mjs /path/to/onnx/model.onnx painting.png depth.u8
// Optional authoring step. Tested with onnxruntime-node 1.22.0 beside the
// onnx-community/depth-anything-v2-small FP32 export (revision 4472b736).
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { checkOutputs, readPainting, side } from './source.mjs';
import { writeFileSync } from 'node:fs';

const [weights, painting, output] = process.argv.slice(2);
if (!weights || !painting || !output)
  throw new Error('Usage: node estimate.mjs model.onnx painting.png depth.u8');
checkOutputs([weights, painting], [output]);
const ort = createRequire(resolve(weights))('onnxruntime-node');
const model = await ort.InferenceSession.create(weights, { intraOpNumThreads: 5 });
const field = new Float32Array(side * side);
try {
  for (const size of [518, 770]) {
    const rgb = readPainting(painting, size);
    const tensor = new Float32Array(3 * size * size);
    const mean = [0.485, 0.456, 0.406],
      std = [0.229, 0.224, 0.225];
    for (const flip of [false, true]) {
      for (let c = 0; c < 3; c++)
        for (let i = 0; i < size * size; i++) {
          const j = flip ? i + size - 1 - 2 * (i % size) : i;
          tensor[c * size * size + i] = (rgb[3 * j + c] / 255 - mean[c]) / std[c];
        }
      const result = await model.run({
        pixel_values: new ort.Tensor('float32', tensor, [1, 3, size, size]),
      });
      const z = result.predicted_depth?.data;
      if (!(z instanceof Float32Array) || z.length !== size * size || !z.every(Number.isFinite))
        throw new Error('Expected a full-size, finite predicted_depth tensor');
      const ranks = z.toSorted();
      const near = ranks[Math.floor(size * size * 0.9995)],
        far = ranks[Math.floor(size * size * 0.002)];
      if (near <= far) throw new Error('The model returned an empty depth range');
      const read = (x, y) =>
        z[Math.max(0, Math.min(size - 1, y)) * size + Math.max(0, Math.min(size - 1, x))];
      for (let i = 0; i < field.length; i++) {
        const x = (((flip ? side - 1 - (i % side) : i % side) + 0.5) * size) / side - 0.5;
        const y = ((Math.floor(i / side) + 0.5) * size) / side - 0.5;
        const u = Math.floor(x),
          v = Math.floor(y),
          a = x - u,
          b = y - v;
        const value =
          (1 - b) * ((1 - a) * read(u, v) + a * read(u + 1, v)) +
          b * ((1 - a) * read(u, v + 1) + a * read(u + 1, v + 1));
        field[i] +=
          Math.min(1, Math.max(0, (value - far) / (near - far))) * (size === 518 ? 0.19 : 0.31);
      }
    }
  }
  writeFileSync(
    output,
    Uint8Array.from(field, (v) => Math.round(v * 255)),
  );
} finally {
  await model.release();
}

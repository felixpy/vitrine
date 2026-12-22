import { buried } from './buried.mjs';
import { closeSync, openSync, writeSync } from 'node:fs';
import { garment } from './garment.mjs';
import { root } from './modules.mjs';
const { parts, part, levelsFor } = await import(new URL('parts.ts', root));
const out = process.argv[2] ? openSync(process.argv[2], 'w') : undefined;
let vertices = 0,
  triangles = 0;
function writePart(tag, shape) {
  const position = shape.getAttribute('position');
  const normal = shape.getAttribute('normal');
  const index = new Uint32Array(shape.index.array);
  const mask = buried(shape);
  if (out !== undefined) {
    const header = Buffer.alloc(32);
    header.write(tag, 0, 24);
    header.writeUInt32LE(position.count, 24);
    header.writeUInt32LE(index.length / 3, 28);
    writeSync(out, header);
    for (const a of [position.array, normal.array, index, mask])
      writeSync(out, new Uint8Array(a.buffer));
  }
  console.log(tag, position.count, index.length / 3, mask.filter(Boolean).length);
  vertices += position.count;
  triangles += index.length / 3;
  shape.dispose();
}

for (const name of parts) {
  for (const detail of levelsFor(name).filter((level) => level > 0))
    writePart(name + '-' + detail, part(name, detail));
}

const { sew } = await import(new URL('costumes.ts', root));
const [boots, dress] = await Promise.all([garment('official'), garment('lady')]);
for (const robe of ['vermilion', 'pearl', 'indigo']) {
  const shape = robe === 'pearl' ? boots : dress;
  writePart('robe-' + robe, sew(shape, robe, boots).geometry);
}
boots.dispose();
dress.dispose();
if (out !== undefined) closeSync(out);
console.log({ vertices, triangles });

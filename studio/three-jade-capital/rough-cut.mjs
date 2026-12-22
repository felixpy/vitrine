import { writeFileSync } from 'node:fs';
import { dragon } from './dragon.ts';

const mesh = dragon(6);
const vertices = mesh.getAttribute('position');
const xyz = new Float32Array(vertices.count * 3);
for (let i = 0; i < vertices.count; i++) {
  xyz[i * 3] = vertices.getX(i);
  xyz[i * 3 + 1] = -vertices.getZ(i);
  xyz[i * 3 + 2] = vertices.getY(i);
}
const tris = new Uint32Array(mesh.index.array);
const header = new Uint32Array([vertices.count, tris.length / 3]);
writeFileSync(
  process.argv[2],
  Buffer.concat([
    new Uint8Array(header.buffer),
    new Uint8Array(xyz.buffer),
    new Uint8Array(tris.buffer),
  ]),
);
console.log({ vertices: vertices.count, triangles: tris.length / 3 });

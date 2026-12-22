import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three/webgpu';
import { root } from './modules.mjs';

const { sunlightBasis, sunWidth, sunRows, sunlightRange, cascades } = await import(
  new URL('solar.ts', root)
);
const { placeCapital } = await import(new URL('sites.ts', root));
const { part } = await import(new URL('parts.ts', root));
const { encodeDepth } = await import(new URL('sun-depth.ts', root));
const pixels = new Uint16Array(sunWidth * sunRows);

// A depth atlas of the static skyline lets even off-screen buildings cast through the fog.
function raster(a, b, c, row, end) {
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
    x1 = Math.min(sunWidth - 1, Math.floor(Math.max(a.x, b.x, c.x)));
  const y0 = Math.max(row, Math.ceil(Math.min(a.y, b.y, c.y))),
    y1 = Math.min(end, Math.floor(Math.max(a.y, b.y, c.y)));
  if (x1 < x0 || y1 < y0) return;
  const bx = b.x - a.x,
    by = b.y - a.y,
    cx = c.x - a.x,
    cy = c.y - a.y;
  const area = bx * cy - by * cx;
  if (Math.abs(area) < 1e-9) return;
  const iz = 65535 / sunlightRange;
  const z0 = 32767.5 + a.z * iz,
    dz1 = (b.z - a.z) * iz,
    dz2 = (c.z - a.z) * iz;
  for (let y = y0; y <= y1; y++) {
    const idx = y * sunWidth;
    const dy = y - a.y;
    for (let x = x0; x <= x1; x++) {
      const dx = x - a.x;
      const u = (dx * cy - cx * dy) / area,
        v = (bx * dy - dx * by) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const z = Math.round(z0 + dz1 * u + dz2 * v);
      if (z > pixels[idx + x]) pixels[idx + x] = Math.min(65535, z);
    }
  }
}

function stamp(name, sites) {
  if (name === 'standard') return;
  const g = part(name, 1),
    index = g.index.array;
  const p = g.getAttribute('position');
  const transformed = Array.from({ length: p.count }, () => new THREE.Vector3());
  for (const { matrix } of sites) {
    const view = new THREE.Matrix4().multiplyMatrices(sunlightBasis, matrix);
    for (const { order, step, bottom, height } of cascades) {
      const proj = new THREE.Matrix4().makeScale(1 / step, 1 / step, 1);
      proj.setPosition(sunWidth / 2 - 0.5, order - bottom / step - 0.5, 0);
      proj.multiply(view);
      for (let i = 0; i < p.count; i++) {
        const v = transformed[i].fromBufferAttribute(p, i);
        v.y = Math.max(v.y, (-186 - matrix.elements[13]) / matrix.elements[5]);
        v.applyMatrix4(proj);
      }
      for (let j = 0; j < index.length; j += 3)
        raster(
          transformed[index[j]],
          transformed[index[j + 1]],
          transformed[index[j + 2]],
          order,
          order + height - 1,
        );
    }
  }
  g.dispose();
}

placeCapital(stamp, (name, pt, angle) =>
  stamp(name, [{ matrix: new THREE.Matrix4().makeRotationY(angle).setPosition(...pt) }]),
);
const out =
  process.argv[2] ??
  new URL('../../public/assets/three-jade-capital/sunlight.bin', import.meta.url);
const packed = gzipSync(encodeDepth(pixels, sunWidth, sunRows), { level: 9 });
writeFileSync(out, packed);
console.log(sunWidth, sunRows, packed.length, 'bytes');

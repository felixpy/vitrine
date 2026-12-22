import * as THREE from 'three/webgpu';
import { withBaseUrl } from '@app/paths';
import { sunRows, sunWidth } from './solar';
import { decodeDepth } from './sun-depth';
import { surface } from './masonry';
import { type Part, part } from './parts';
import type { Detail } from './roofs';

export function readShade(data: ArrayBuffer) {
  const tables = new Map<string, Uint8Array>();
  const header = new DataView(data);
  const ascii = new TextDecoder();
  for (let i = 0; i < data.byteLength;) {
    const tag = ascii.decode(new Uint8Array(data, i, 24)).split('\0')[0]!;
    const size = header.getUint32(i + 24, true);
    tables.set(tag, new Uint8Array(data, i + 32, size));
    i += 32 + size;
  }
  return tables;
}

async function inflate(file: string) {
  const response = await fetch(withBaseUrl('/assets/three-jade-capital/' + file));
  if (!response.ok || !response.body) throw new Error('Could not read architectural lighting');
  const decompressed = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(decompressed).arrayBuffer();
}

export function splitShade(data: ArrayBuffer) {
  const masonry = readShade(data);
  const robes = new Map<string, Uint8Array>();
  // The worker takes ownership of the shared bake. Only the three costumes stay on the main thread.
  for (const [name, values] of masonry) {
    if (!name.startsWith('robe-')) continue;
    robes.set(name, values.slice());
    masonry.delete(name);
  }
  return { data, masonry, robes };
}

export async function loadShade() {
  return splitShade(await inflate('shade.bin'));
}

export function decodeSun(data: ArrayBuffer) {
  return decodeDepth(new Uint8Array(data), sunWidth, sunRows);
}

export async function loadSun() {
  const bytes = decodeSun(await inflate('sunlight.bin?v=2'));
  const atlas = new THREE.DataTexture(bytes, sunWidth, sunRows, THREE.RGFormat);
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}

export function litPart(name: Part, level: Detail, tables: ReturnType<typeof readShade>) {
  const geometry = part(name, level);
  const rgb = geometry.getAttribute('color');
  const finishes = geometry.getAttribute('finish');
  const shade = tables.get(name + '-' + level);
  if (shade?.length !== rgb.count) return packStone(geometry);
  // A clear patch of sky is cooler than light reflected from the sunlit stone.
  let count = 0;
  const remap = new Int32Array(rgb.count);
  for (let i = 0; i < rgb.count; i++) {
    if (shade[i] === 255) {
      remap[i] = -1;
      continue;
    }
    remap[i] = count++;
    const visibility = shade[i]! / 63;
    const kind = finishes.getX(i);
    const value =
      kind === surface.riser ||
      kind === surface.flight ||
      kind === surface.paving ||
      kind === surface.court ||
      kind === surface.terrace ||
      kind === surface.polished
        ? 0.683 + 0.399 * visibility
        : 0.194 + visibility * (0.491 + 0.391 * visibility);
    const blue = 0.087 * (1 - visibility);
    rgb.setXYZ(
      i,
      rgb.getX(i) * value,
      rgb.getY(i) * (value + blue * 0.38),
      rgb.getZ(i) * (value + blue),
    );
  }
  return packStone(geometry, count < rgb.count ? { count, remap } : undefined);
}

// A vertex may be dropped only when the bake proved that all of its
// incident faces lie inside solid masonry. Keep the other indices in order.
function exposedFaces(geometry: THREE.BufferGeometry, count: number, remap: Int32Array) {
  const indices = geometry.index!.array;
  let end = 0;
  for (let j = 0; j < indices.length; j += 3) {
    const a = remap[indices[j]!]!,
      b = remap[indices[j + 1]!]!,
      c = remap[indices[j + 2]!]!;
    if ((a | b | c) < 0) continue;
    indices[end++] = a;
    indices[end++] = b;
    indices[end++] = c;
  }
  const Index = count < 65535 ? Uint16Array : Uint32Array;
  geometry.setIndex(new THREE.BufferAttribute(new Index(indices.subarray(0, end)), 1));
  const p = geometry.getAttribute('position');
  const xyz = new Float32Array(count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = remap[i]!;
    if (k < 0) continue;
    xyz[k * 3] = p.getX(i);
    xyz[k * 3 + 1] = p.getY(i);
    xyz[k * 3 + 2] = p.getZ(i);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
}

export const uvExtent = 65535 / 256;

// The only runs above 255 units are the submerged pier sides, shaded in world space.
// The last byte of the colour holds the surface ID shared by all three corners.
export function packStone(
  geometry: THREE.BufferGeometry,
  compact?: { count: number; remap: Int32Array },
) {
  delete geometry.userData.blocks;
  const n = geometry.getAttribute('normal');
  const colors = geometry.getAttribute('color');
  const kind = geometry.getAttribute('finish');
  const uv = geometry.getAttribute('uv');
  if (compact) exposedFaces(geometry, compact.count, compact.remap);
  const count = compact?.count ?? n.count;
  const coords = new Uint16Array(count * 2);
  const normals = new Int8Array(4 * count);
  const inlay = new Uint8Array(4 * count);
  const fixed = (v: number) => Math.max(0, Math.min(65535, Math.round(v * 256)));
  const encode = (v: number) => Math.round(255 * Math.sqrt(Math.min(1, v * 0.5)));
  for (let i = 0; i < n.count; i++) {
    const vertex = compact?.remap[i] ?? i;
    if (vertex < 0) continue;
    coords[2 * vertex] = fixed(uv.getX(i));
    coords[2 * vertex + 1] = fixed(uv.getY(i));
    const j = 4 * vertex;
    normals[j] = Math.round(127 * n.getX(i));
    normals[j + 1] = Math.round(127 * n.getY(i));
    normals[j + 2] = Math.round(127 * n.getZ(i));
    inlay[j] = encode(colors.getX(i));
    inlay[j + 1] = encode(colors.getY(i));
    inlay[j + 2] = encode(colors.getZ(i));
    inlay[j + 3] = kind.getX(i);
  }
  geometry.deleteAttribute('color');
  geometry.deleteAttribute('finish');
  geometry.setAttribute('inlay', new THREE.BufferAttribute(inlay, 4, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(coords, 2, true));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
  return geometry;
}

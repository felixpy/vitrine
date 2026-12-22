import * as THREE from 'three/webgpu';
import type { Point } from './layout';

// The three glaze families start from the Palace Museum's measured Lab
// references. Ridge caps and eaves get the same body colour as the pans.
const palette = [
  0xd8d4c9, 0xbcb8aa, 0xe9e7da, 0x786347, 0xad8958, 0xcaaf7b, 0x3b4160, 0x243739, 0x362826,
  0x712f23, 0x2c504d, 0x1a2430, 0x474347, 0xcec6ba, 0x58443a, 0x1f272b, 0x302837, 0xe7d8bd,
  0xc0a98a, 0xece7dd, 0xc8bba0, 0x1d282a, 0xcec6ba, 0xd8cab8, 0xe8dcc8, 0xede5da, 0xada692,
  0xede1d7, 0xe3d8c6, 0x263645, 0xb07d42, 0x577253, 0x3b4160, 0xb07d42, 0x577253, 0x3b4160,
  0xb07d42, 0x577253, 0x9b461d, 0xc8c4b9, 0xc1c1b7,
].map((hex) => new THREE.Color(hex));

export const surface = {
  jade: 0,
  weathered: 1,
  alabaster: 2,
  bronze: 3,
  leaf: 4,
  edge: 5,
  tile: 6,
  ridge: 7,
  wood: 8,
  cinnabar: 9,
  azurite: 10,
  recess: 11,
  slate: 12,
  paving: 13,
  lattice: 14,
  shadow: 15,
  door: 16,
  relief: 17,
  gilt: 18,
  crane: 19,
  enamel: 20,
  screen: 21,
  flight: 22,
  riser: 23,
  nosing: 24,
  marble: 25,
  polished: 26,
  sculpture: 27,
  court: 28,
  lamp: 29,
  amber: 30,
  peacock: 31,
  blueCap: 32,
  amberCap: 33,
  peacockCap: 34,
  blueDisc: 35,
  amberDisc: 36,
  peacockDisc: 37,
  lantern: 38,
  moulding: 39,
  terrace: 40,
} as const;

type Sample = (u: number, v: number) => Point;
type Paint = number | ((u: number, v: number) => number);

export class Masonry {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly surfaces: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[] = [];
  private readonly blocks: number[] = [];
  private transform = new THREE.Matrix4();
  private readonly vertex = new THREE.Vector3();

  place(x: number, y: number, z: number, angle: number, build: () => void, scale = 1) {
    const saved = this.transform;
    const local = new THREE.Matrix4().makeRotationY(angle).setPosition(x, y, z);
    if (scale !== 1) local.scale(new THREE.Vector3(scale, scale, scale));
    this.transform = saved.clone().multiply(local);
    build();
    this.transform = saved;
  }

  sheet(
    cols: number,
    rows: number,
    kind: number,
    fn: Sample,
    shade: Paint = 1,
    repeatU = 1,
    repeatV = 1,
    reverse = false,
    project?: (u: number, v: number) => [number, number],
    apex = false,
  ) {
    const base = this.positions.length / 3;
    const rgb = palette[kind]!;
    if (kind === surface.crane) {
      repeatU = 1;
      repeatV = 1;
    }
    if (kind === surface.gilt || kind === surface.enamel) {
      repeatU = Math.max(
        1,
        Math.round(repeatU / (Math.abs(repeatV) * (kind === surface.gilt ? 1.48 : 1.61))),
      );
      repeatV = 1;
    }
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const last = apex && j === rows ? 0 : cols;
      for (let i = 0; i <= last; i++) {
        const u = i / cols;
        const p = this.vertex.fromArray(fn(u, v)).applyMatrix4(this.transform);
        this.positions.push(p.x, p.y, p.z);
        const ao = typeof shade === 'number' ? shade : shade(u, v);
        this.colors.push(rgb.r * ao, rgb.g * ao, rgb.b * ao);
        this.surfaces.push(kind);
        if (project) this.uvs.push(...project(u, v));
        else this.uvs.push(u * repeatU, v * repeatV);
        if (i === cols || j === rows) continue;
        const k = base + j * (cols + 1) + i;
        if (apex && j === rows - 1) {
          const tip = base + rows * (cols + 1);
          if (reverse) this.indices.push(k, tip, k + 1);
          else this.indices.push(k, k + 1, tip);
          continue;
        }
        const l = k + cols + 1;
        if (reverse) this.indices.push(k, l, k + 1, k + 1, l, l + 1);
        else this.indices.push(k, k + 1, l, k + 1, l + 1, l);
      }
    }
  }

  block(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    kind: number,
    shade = 1,
    along = 1,
  ) {
    this.blocks.push(this.positions.length / 3);
    const x0 = x - width * 0.5,
      x1 = x + width * 0.5;
    const y0 = y - height * 0.5,
      y1 = y + height * 0.5;
    const z0 = z - depth * 0.5,
      z1 = z + depth * 0.5;
    this.sheet(1, 1, kind, (u, v) => [x0 + u * width, y0 + v * height, z1], shade, width, height);
    this.sheet(1, 1, kind, (u, v) => [x1 - u * width, y0 + v * height, z0], shade, width, height);
    this.sheet(
      along,
      1,
      kind,
      (u, v) => [x0, y0 + v * height, z0 + u * depth],
      shade,
      depth,
      height,
    );
    this.sheet(
      along,
      1,
      kind,
      (u, v) => [x1, y0 + v * height, z1 - u * depth],
      shade,
      depth,
      height,
    );
    const slab = width > 12 && depth > 12 && kind <= surface.alabaster;
    const paving = (kind === surface.paving || kind === surface.polished) && depth > 4 && width > 3;
    this.sheet(
      slab ? 20 : paving ? 7 : 1,
      Math.max(along, slab ? 12 : paving ? 4 : 1),
      kind,
      (u, v) => [x0 + u * width, y1, z1 - v * depth],
      shade,
      width,
      depth,
    );
    this.sheet(
      1,
      along,
      kind,
      (u, v) => [x0 + u * width, y0, z0 + v * depth],
      shade * 0.69,
      width,
      depth,
    );
  }

  dressed(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    r: number,
    kind: number,
  ) {
    const center: Point = [x, y, z];
    const run: Point = [width * 0.5 - r, height * 0.5 - r, depth * 0.5 - r];
    const table = [-1, 0, 0, 1];
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3,
        c = (a + 2) % 3;
      for (const sign of [-1, 1]) {
        this.sheet(
          3,
          3,
          kind,
          (u, v) => {
            const dx = table[Math.round(u * 3)]!,
              dy = table[Math.round(v * 3)]!;
            const bevel = r / Math.sqrt(1 + dx * dx + dy * dy);
            const p: Point = [0, 0, 0];
            p[a] = center[a]! + run[a]! * (u > 0.5 ? 1 : -1) + dx * bevel;
            p[b] = center[b]! + run[b]! * (v > 0.5 ? 1 : -1) + dy * bevel;
            p[c] = center[c]! + (run[c]! + bevel) * sign;
            return p;
          },
          1,
          run[a]! * 2,
          run[b]! * 2,
          sign < 0,
        );
      }
    }
  }

  drum(
    x: number,
    z: number,
    y: number,
    h: number,
    r: number,
    kind: number,
    n = 12,
    top = r,
    shade = 1,
  ) {
    this.sheet(
      n,
      Math.abs(h) > r * 6 ? 6 : 1,
      kind,
      (u, v) => {
        const t = Math.PI * 2 * u,
          radius = r + (top - r) * v;
        return [x + Math.sin(t) * radius, y + v * h, z + Math.cos(t) * radius];
      },
      shade,
      2 * Math.PI * r,
      h,
    );
  }

  // Profile coordinates are (height above the deck, distance from the axis).
  turned(x: number, z: number, profile: readonly [number, number, number][], sides = 24) {
    for (let i = 1; i < profile.length; i++) {
      const [y, r] = profile[i - 1]!,
        [y2, r2, k] = profile[i]!;
      this.drum(x, z, y, y2 - y, r, k, sides, r2);
    }
  }

  ring(
    x: number,
    y: number,
    z: number,
    r: number,
    rod: number,
    pitch: number,
    kind: number,
    count = 48,
    faces = 10,
    shade = 1,
  ) {
    const sn = Math.sin(pitch),
      cs = Math.cos(pitch);
    this.sheet(
      count,
      faces,
      kind,
      (u, v) => {
        const a = u * Math.PI * 2,
          t = v * Math.PI * 2;
        const radius = r + rod * Math.cos(t);
        const along = radius * Math.sin(a);
        const rise = rod * Math.sin(t);
        return [x + radius * Math.cos(a), y + sn * along - cs * rise, z + cs * along + sn * rise];
      },
      shade,
      Math.round((r * Math.PI) / rod) * 0.618,
      1.25,
    );
  }

  // Parallel-transport the cross section to avoid a twist on a steep finial.
  sweep(points: Point[], radii: number[] | number, kind: number, sides = 6, shade = 1) {
    const tangent = new THREE.Vector3(),
      normal = new THREE.Vector3(0, 1, 0);
    const binormal = new THREE.Vector3(),
      offset = new THREE.Vector3();
    this.sheet(
      sides,
      points.length - 1,
      kind,
      (u, v) => {
        const i = Math.round(v * (points.length - 1));
        const p = points[i]!;
        if (u === 0) {
          tangent
            .fromArray(points[Math.min(i + 1, points.length - 1)]!)
            .sub(offset.fromArray(points[Math.max(i - 1, 0)]!))
            .normalize();
          if (Math.abs(normal.dot(tangent)) > 0.999) normal.set(1, 0, 0);
          binormal.crossVectors(tangent, normal).normalize();
          normal.crossVectors(binormal, tangent).normalize();
        }
        const radius = typeof radii === 'number' ? radii : radii[i]!;
        const angle = Math.PI * 2 * u;
        offset
          .copy(normal)
          .multiplyScalar(Math.cos(angle) * radius)
          .addScaledVector(binormal, Math.sin(angle) * radius);
        return [p[0] + offset.x, p[1] + offset.y, p[2] + offset.z];
      },
      shade,
    );
  }

  finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('finish', new THREE.Float32BufferAttribute(this.surfaces, 1));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    geometry.userData.blocks = this.blocks;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

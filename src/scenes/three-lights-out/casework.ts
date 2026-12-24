import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three/webgpu';

export const lampPosition = new THREE.Vector3(0.996, 1.134, -0.351);

function walnut() {
  const size = 512;
  const pixels = new Uint8ClampedArray(size * size * 4);
  let seed = 717;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const rings = Float32Array.from({ length: size }, random);
  function layer(t: number, period = size) {
    const i = Math.floor(t);
    const f = t - i;
    const mask = period - 1;
    return THREE.MathUtils.lerp(rings[i & mask]!, rings[(i + 1) & mask]!, f);
  }
  const tau = Math.PI * 2;
  for (let x = 0; x < size; x++) {
    const u = (tau * x) / size;
    const curl = 2.8 * Math.sin(u) + 0.7 * Math.sin(u * 3 + 0.4);
    for (let y = 0; y < size; y++) {
      const v = (tau * y) / size;
      const warp = 11 * Math.sin(v + u) + 3.6 * Math.sin(4 * v - 2 * u);
      const t = y + warp + curl + 0.26 * Math.sin(7 * u + 12 * v);
      const pore = layer(t + 0.65 * layer(x * 0.25 + y * 2, 128));
      const value =
        196 +
        44 * layer(t / 32, 16) +
        43 * layer(t / 8, 64) +
        27 * layer(t / 2, 256) +
        54 * pore -
        Math.max(0, pore - 0.17) * 222 +
        34 * random();
      const offset = (size * y + x) * 4;
      pixels[offset] = value;
      pixels[offset + 1] = value;
      pixels[offset + 2] = value;
      pixels[offset + 3] = 255;
    }
  }
  const grain = new THREE.DataTexture(new Uint8Array(pixels.buffer), size, size);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.magFilter = THREE.LinearFilter;
  grain.anisotropy = 4;
  grain.needsUpdate = true;
  return grain;
}

function tinted(geometry: THREE.BufferGeometry, tint: number) {
  const color = new THREE.Color(tint);
  const n = geometry.getAttribute('position').count;
  const colors = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function carcass() {
  const boards: THREE.BufferGeometry[] = [];
  const panel = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    tint: number,
  ) => {
    const box = new RoundedBoxGeometry(w, h, d, 4, 0.009);
    const uv = box.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor((i * 6) / uv.count);
      const width = face < 2 ? d : w;
      const height = face === 2 || face === 3 ? d : h;
      const u = uv.getX(i) * width;
      const v = uv.getY(i) * height;
      // Run the veneer along the tall stiles, across the drawer and around the lid.
      const vertical = h > w;
      uv.setXY(i, (vertical ? v : u) * 1.3, (vertical ? u : v) * 2 + boards.length * 0.23);
    }
    boards.push(tinted(box, tint).translate(x, y, z));
  };
  panel(0.658, 0.03, 0.655, 0.844, 0.155, -0.0725, 0xac7552);
  panel(0.608, 0.064, 0.575, 0.844, -0.398, -0.075, 0x56372c);
  panel(0.636, 0.026, 0.63, 0.844, -0.353, -0.074, 0x805037);
  for (const x of [0.538, 1.15]) panel(0.024, 0.48, 0.63, x, -0.1, -0.074, 0x9e694a);
  panel(0.588, 0.48, 0.018, 0.844, -0.1, -0.38, 0x65402f);
  panel(0.588, 0.02, 0.61, 0.844, -0.136, -0.066, 0x87583d);
  panel(0.588, 0.266, 0.57, 0.844, 0.007, -0.086, 0x492a21);
  panel(0.579, 0.246, 0.03, 0.844, 0.003, 0.225, 0x8d5539);
  return mergeGeometries(boards);
}

function books() {
  const stack: THREE.BufferGeometry[] = [];
  function clothbound(
    x: number,
    y: number,
    z: number,
    width: number,
    depth: number,
    angle: number,
    color: number,
  ) {
    function part(
      w: number,
      h: number,
      d: number,
      dx: number,
      dy: number,
      dz: number,
      tint: number,
    ) {
      const box = new RoundedBoxGeometry(w, h, d, 1, 0.002);
      stack.push(tinted(box, tint).translate(dx, dy, dz).rotateY(angle).translate(x, y, z));
    }
    const edge = depth / 2;
    for (const dy of [0.002, 0.039]) part(width, 0.004, depth, 0, dy, 0, color);
    part(width - 0.01, 0.033, depth - 0.01, 0, 0.0205, -0.001, 0xa58c6b);
    part(width, 0.037, 0.009, 0, 0.0205, edge - 0.002, color);
    for (const sign of [-1, 1]) {
      part(0.003, 0.034, 0.001, sign * (width / 2 - 0.034), 0.0205, edge + 0.003, 0xbd9455);
    }
  }
  clothbound(0.784, -0.34, 0.081, 0.306, 0.229, 0.013, 0x354447);
  clothbound(0.771, -0.299, 0.106, 0.242, 0.169, -0.12, 0x854431);
  return mergeGeometries(stack);
}

function lamp() {
  const stand = new THREE.LatheGeometry(
    [
      [0, 0.422],
      [0.014, 0.425],
      [0.014, 0.431],
      [0.011, 0.433],
      [0.014, 0.438],
      [0.014, 0.457],
      [0.018, 0.462],
      [0.021, 0.47],
      [0.021, 0.516],
      [0, 0.516],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    48,
  );
  const bracket = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.54, -0.251),
    new THREE.Vector3(0, 0.514, -0.189),
    new THREE.Vector3(0, 0.286, 0),
    new THREE.Vector3(0, 0.43, 0),
  );
  const frame = [
    stand,
    new THREE.TubeGeometry(bracket, 44, 0.0096, 16),
    new THREE.CylinderGeometry(0.067, 0.072, 0.016, 48)
      .rotateX(Math.PI / 2)
      .translate(0, 0.54, -0.271),
    new THREE.CylinderGeometry(0.042, 0.054, 0.014, 48)
      .rotateX(Math.PI / 2)
      .translate(0, 0.54, -0.256),
    new THREE.TorusGeometry(0.063, 0.003, 10, 48).translate(0, 0.54, -0.263),
  ];
  for (let i = 0; i < 3; i++) {
    const start = new THREE.Vector3(0, 0.494, 0);
    const end = new THREE.Vector3(0.106, 0.473, 0);
    const spoke = new THREE.TubeGeometry(new THREE.LineCurve3(start, end), 1, 0.0014, 6);
    frame.push(spoke.rotateY((i * Math.PI * 2) / 3));
  }
  for (const [r, y] of [
    [0.106, 0.473],
    [0.073, 0.667],
  ] as const) {
    frame.push(new THREE.TorusGeometry(r, 0.002, 8, 100).rotateX(Math.PI / 2).translate(0, y, 0));
  }
  return mergeGeometries(frame);
}

function pleatedShade() {
  const shade = new THREE.CylinderGeometry(0.073, 0.106, 0.2, 112, 16, true);
  const pos = shade.getAttribute('position');
  const light = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ridge = (i % 113) % 2;
    const u = (pos.getY(i) + 0.007) / 0.1;
    const gain = (1.8 - 0.35 * ridge) / (1 + 1.35 * u * u);
    light.setRGB(1, 0.48 + gain * 0.08, 0.14 + gain * 0.06).multiplyScalar(gain);
    light.toArray(colors, i * 3);
    const r = Math.abs(pos.getY(i)) > 0.099 ? 1 : ridge ? 0.979 : 1.021;
    pos.setXYZ(i, pos.getX(i) * r, pos.getY(i), pos.getZ(i) * r);
  }
  shade.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return shade.translate(0, 0.57, 0);
}

export function createCasework(scene: THREE.Scene, wall: THREE.Group): THREE.DataTexture {
  const grain = walnut();
  const cabinet = new THREE.Mesh(
    carcass(),
    new THREE.MeshPhysicalMaterial({
      clearcoat: 0.36,
      clearcoatRoughness: 0.31,
      vertexColors: true,
      map: grain,
      roughness: 0.429,
      bumpMap: grain,
      bumpScale: 0.00127,
      roughnessMap: grain,
    }),
  );
  const accessories = new THREE.Mesh(
    books(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }),
  );
  const brass = new THREE.Mesh(
    lamp(),
    new THREE.MeshStandardMaterial({ color: 0xbc834d, metalness: 0.69, roughness: 0.35 }),
  );
  const pull = new THREE.Mesh(
    mergeGeometries([
      new THREE.CylinderGeometry(0.024, 0.024, 0.006, 48)
        .rotateX(Math.PI / 2)
        .translate(0.844, 0.004, 0.242),
      new THREE.CylinderGeometry(0.009, 0.012, 0.02, 32)
        .rotateX(Math.PI / 2)
        .translate(0.844, 0.004, 0.252),
      new THREE.SphereGeometry(0.025, 48, 24).scale(1, 1, 0.46).translate(0.844, 0.004, 0.267),
      new THREE.TorusGeometry(0.021, 0.0018, 12, 48).translate(0.844, 0.004, 0.245),
    ]),
    brass.material,
  );
  for (const mesh of [cabinet, accessories, pull]) {
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
  const diffuser = new THREE.Mesh(
    pleatedShade(),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 28, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.86) }),
  );
  bulb.scale.y = 1.42;
  bulb.position.set(0, 0.563, 0);
  const light = new THREE.Group();
  light.position.copy(lampPosition);
  light.position.y -= 0.563;
  light.add(diffuser, bulb, brass);
  wall.add(light);
  return grain;
}

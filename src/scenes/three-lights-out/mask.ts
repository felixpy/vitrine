import * as THREE from 'three/webgpu';
import { smooth } from './clock';
import { filament, mesh, surface } from './sculpt';

const { sin, cos, sqrt, PI, exp } = Math;
const tau = 2 * PI;

function pad(s: number, f: number, loft: number) {
  const x = 0.18 * s;
  const y =
    0.007 +
    (0.077 + 0.017 * s * s) * f -
    0.02 * s * s +
    0.048 * exp(-6.16 * s * s) * Math.max(0, -f) ** 2;
  const z = sqrt(0.213 ** 2 - 0.976 * x * x - 0.97 * y * y) + loft;
  return new THREE.Vector3(x, y, z);
}

function shell(s: number, f: number) {
  const r = Math.min(1, s * s + f * f);
  const dimples = 0.0022 * exp(-38 * s * s);
  const wrinkle = 0.0012 * sin(42 * Math.atan2(f, s) + r * 6) * r ** 4;
  return pad(s, f, 0.016 + (0.022 - dimples) * sqrt(1 - r) + wrinkle);
}

function position(mask: THREE.Group, down: number) {
  mask.rotation.x = -0.787 * (1 - down) + -0.021 * down;
  mask.rotation.z = -0.022 + 0.055 * down;
  mask.position.set(0, 0.552, 0.005 + 0.015 * down + 0.005 * sin(down * PI));
  mask.updateMatrix();
}

function elastic(body: THREE.Group, mask: THREE.Group) {
  const band = new THREE.MeshStandardMaterial({ color: 0xb66e63, roughness: 0.68 });
  const stops = (down: number) => {
    position(mask, down);
    const left = pad(-0.952, 0, 0.009).applyMatrix4(mask.matrix);
    const right = pad(0.952, 0, 0.009).applyMatrix4(mask.matrix);
    return surface(480, 18, (u, v) => {
      const start = u < 0.5 ? right : left;
      const a = 0.866 + (tau - 1.732) * u;
      const f = cos(a);
      const b = (v - 0.5) * tau;
      const y = 0.528 + 0.021 * f + 0.124 * (1 - down) * (0.46 + 0.54 * f);
      const ridge = 0.0014 * cos(a * 115) * Math.max(0, cos(b));
      const radius = 0.214 + 0.006 + ridge - 0.99 * Math.max(0, y - 0.547) ** 2;
      const centre = new THREE.Vector3(radius * sin(a), y, 0.957 * radius * f - 0.002);
      centre.lerp(start, 1 - smooth(0, 0.032, Math.min(u, 1 - u)));
      const dy = 0.0145 * Math.sign(sin(b)) * Math.abs(sin(b)) ** 0.64;
      const thickness = 0.0033 * Math.sign(cos(b)) * Math.abs(cos(b)) ** 0.45;
      centre.y += dy;
      centre.x += sin(a) * thickness;
      centre.z += cos(a) * thickness;
      return centre;
    });
  };
  const geometry = stops(1);
  const raised = stops(0);
  geometry.morphAttributes.position = [raised.getAttribute('position')];
  geometry.morphAttributes.normal = [raised.getAttribute('normal')];
  const strap = mesh(body, geometry, band);
  return (down: number) => {
    strap.morphTargetInfluences![0] = 1 - down;
  };
}

export function createMask(body: THREE.Group) {
  const mask = new THREE.Group();
  body.add(mask);
  const strap = elastic(body, mask);
  const cloth = new THREE.MeshPhysicalMaterial({ color: 0xffb9aa, roughness: 0.588, ior: 1.39 });
  const satin = new THREE.MeshPhysicalMaterial({
    color: '#e89685',
    roughness: 0.42,
    ior: 1.418,
  });
  const welt = new THREE.MeshStandardMaterial({ color: '#ffc6ae', roughness: 0.61 });
  const floss = new THREE.MeshStandardMaterial({ color: '#ad594f', roughness: 0.69 });
  const cushion = surface(136, 50, (u, v) => {
    const a = u * tau,
      b = PI * (v - 0.5);
    const s = cos(b) * cos(a),
      f = cos(b) * sin(a);
    return b >= 0 ? shell(s, f) : pad(s, f, 0.016 + 0.041 * sin(b));
  });
  mesh(mask, cushion, cloth);
  filament(mask, satin, 0.0064, (u) => pad(cos(u * tau), sin(u * tau), 0.016), 160, true);
  const seam = new THREE.CatmullRomCurve3(
    Array.from({ length: 216 }, (_, i) => {
      const angle = (i * tau) / 216;
      const p = shell(cos(angle) * 0.942, sin(angle) * 0.929);
      p.z += 0.00055;
      return p;
    }),
    true,
  );
  const count = Math.floor(seam.getLength() / 0.0074);
  const thread = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), welt, count);
  const needle = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    needle.position.copy(seam.getPointAt(i / count));
    needle.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), seam.getTangentAt(i / count));
    needle.scale.set(0.00258, 0.00064, 0.00075);
    needle.updateMatrix();
    thread.setMatrixAt(i, needle.matrix);
  }
  thread.receiveShadow = true;
  mask.add(thread);
  for (const side of [-1, 1]) {
    filament(mask, satin, 0.0075, (u) => pad(side * 0.985, -0.177 + 0.364 * u, 0.017), 26);
    const eyebrow = (u: number) => {
      const t = u * 2 - 1;
      return shell(side * 0.567 + 0.196 * t, 0.098 - 0.15 * t * t);
    };
    filament(mask, floss, 0.00307, eyebrow, 32);
    filament(mask, satin, 0.00088, (u) => eyebrow(u).add(new THREE.Vector3(0, 0.002, 0.002)), 32);
  }
  return {
    update(down: number) {
      position(mask, down);
      strap(down);
    },
    orientation: () => mask.getWorldQuaternion(new THREE.Quaternion()).normalize(),
    edge: () => mask.localToWorld(pad(1, -0.012, 0.024).add(new THREE.Vector3(0.008, 0, 0))),
  };
}

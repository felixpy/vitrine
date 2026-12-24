import * as THREE from 'three/webgpu';
import { group, part, weld } from './machine-parts';
import { surface } from './sculpt';
import { pulse, smooth } from './clock';

const { sin, cos, PI } = Math;

// Roll a cut sheet into a coronet and fold the upper edge back over a thin wire.
function coronet(face: THREE.Group) {
  const root = group(face, -0.078, 0.768, -0.011);
  const gold = new THREE.MeshStandardMaterial({
    color: 0xffbe28,
    roughness: 0.216,
    metalness: 0.565,
    emissive: 0xff7a03,
    emissiveIntensity: 0.165,
  });
  const ruby = new THREE.MeshStandardMaterial({
    color: 0xee103b,
    roughness: 0.171,
    metalness: 0.196,
  });
  const tips = 6;
  const angle = (u: number) => u * 2 * PI;
  const radius = (h: number) => 0.065 + 0.019 * (h / 0.074) ** 1.75;
  const rim = (a: number) => 0.034 + 0.041 * (1 - Math.abs(sin(tips * a * 0.5))) ** 1.5;
  function point(a: number, y: number, thickness = 0) {
    const r = radius(y) + thickness;
    return new THREE.Vector3(r * sin(a), y, r * cos(a));
  }
  for (const side of [-1, 1]) {
    part(
      root,
      gold,
      surface(156, 9, (u, v) => {
        const a = side * angle(u);
        return point(a, v * rim(a), 0.0015 * side);
      }),
    );
  }
  const outline = new THREE.CatmullRomCurve3(
    Array.from({ length: 144 }, (_, i) => {
      const a = angle(i / 144);
      return point(a, rim(a));
    }),
    true,
  );
  part(root, gold, new THREE.TubeGeometry(outline, 192, 0.0023, 7, true));
  for (const [y, r] of [
    [0.003, 0.0042],
    [0.019, 0.0027],
  ] as const)
    part(root, gold, new THREE.TorusGeometry(radius(y), r, 10, 96).rotateX(PI / 2), 0, y);
  for (let i = 0; i < tips; i++) {
    const a = angle(i / tips);
    part(root, gold, new THREE.SphereGeometry(0.0089, 20, 14)).position.copy(point(a, 0.075));
    const mount = part(root, gold, new THREE.TorusGeometry(0.0126, 0.0023, 8, 24));
    mount.position.copy(point(a, 0.036, 0.004));
    mount.rotation.set(-0.27, a, 0, 'YXZ');
    const gem = part(root, ruby, new THREE.IcosahedronGeometry(0.0124, 1));
    gem.scale.z = 0.689;
    gem.position.copy(mount.position);
    gem.quaternion.copy(mount.quaternion);
    part(root, gold, new THREE.SphereGeometry(0.0039, 12, 8)).position.copy(
      point(a + PI / tips, 0.011, 0.002),
    );
  }
  weld(root);
  return root;
}

export function crownAtHundred(face: THREE.Group) {
  let crown: THREE.Group | undefined;
  return (age: number, reduced: boolean) => {
    if (age < 0 || age >= 2.34) {
      if (crown) crown.visible = false;
      return;
    }
    crown ??= coronet(face);
    crown.visible = true;
    const rise = smooth(0, 0.164, age) - smooth(1.95, 2.34, age);
    const bounce = reduced
      ? 0
      : pulse(0.08, 0.156, 0.259, age) - 0.28 * pulse(0.25, 0.38, 0.53, age);
    crown.scale.setScalar(reduced ? 1 : rise * (1 + 0.119 * bounce));
    crown.position.y = 0.768 + (reduced ? 0 : 0.029 * (1 - rise) + 0.0058 * bounce);
    crown.rotation.set(-0.053, 0.321 + 0.137 * bounce, 0.273 - 0.077 * bounce, 'ZXY');
  };
}

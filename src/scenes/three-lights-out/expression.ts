import * as THREE from 'three/webgpu';
import { color, dot, mix, normalLocal, smoothstep, uniform, vec3 } from 'three/tsl';
import { filament, mesh, surface, tintSurface } from './sculpt';
import { yellow } from './skin';
import { smooth } from './clock';

const { PI, sin, cos } = Math;

export function createEye(body: THREE.Group, side: number, skin: THREE.Material) {
  const base = new THREE.Group();
  base.position.set(0.114 * side, 0.545, 0.16);
  base.rotation.y = side * 0.488;
  base.scale.set(0.975, 1.066, 0.943);
  body.add(base);
  const gaze = uniform(new THREE.Vector3());
  const eye = new THREE.MeshPhysicalNodeMaterial({
    roughness: 0.375,
    specularIntensity: 0.35,
    ior: 1.31,
    clearcoat: 0.063,
    clearcoatRoughness: 0.211,
  });
  const iris = mix(color(0x587147), color(0xb4d690), smoothstep(0.14, 0.838, normalLocal.z));
  eye.colorNode = mix(iris, color(0x0a0b0c), smoothstep(0.837, 0.854, dot(normalLocal, gaze)));
  const glint = dot(normalLocal, gaze.add(vec3(-0.211, 0.326, 0)).normalize());
  eye.emissiveNode = color(0xffedc9).mul(smoothstep(0.993, 0.999, glint).pow(2).mul(0.4));
  const globe = mesh(base, new THREE.SphereGeometry(1, 64, 48), eye);
  globe.scale.set(0.049, 0.049, 0.035);
  const lining = new THREE.MeshStandardMaterial({ color: 0x663518, roughness: 0.77 });
  const lids = new THREE.Group();
  base.add(lids);
  function lidPoint(longitude: number, latitude: number, offset = 0) {
    const c = cos(longitude);
    return new THREE.Vector3(
      0.0505 * sin(longitude),
      0.0505 * c * sin(latitude),
      (0.0505 + offset) * c * cos(latitude),
    );
  }
  const top = new THREE.Group();
  const bottom = new THREE.Group();
  lids.add(top, bottom);
  for (const [i, pivot] of [top, bottom].entries()) {
    const upper = i === 0;
    const geometry = surface(52, 18, (u, v) =>
      lidPoint((u - 0.5) * PI, (upper ? v : v - 1) * PI * 0.54),
    );
    tintSurface(geometry, yellow);
    mesh(pivot, geometry, skin);
  }
  const eyelash = filament(top, lining, 0.00198, (u) => lidPoint((u - 0.5) * PI, 0, 0.001), 40);
  const shut = filament(
    base,
    lining,
    0.0023,
    (u) => {
      const a = 2 * u - 1;
      return new THREE.Vector3(0.042 * a, -0.009 + 0.008 * a * a, 0.0165 - 0.004 * a * a);
    },
    40,
  );
  return (blink: number, look: number, level: number) => {
    gaze.value.set(-side * 0.252 + look * 0.585, level * 0.112, 1).normalize();
    const closed = blink >= 0.955;
    globe.visible = !closed;
    globe.scale.z = 0.035 - 0.0215 * blink * blink;
    top.rotation.x = -1.55 + 1.74 * blink;
    bottom.rotation.x = 1.47 - 1.28 * blink;
    // Rotate the lids on a sphere first, then project both shells onto the same ellipsoid.
    lids.scale.z = (globe.scale.z + 0.0007) / globe.scale.y;
    lids.visible = blink > 0.04 && !closed;
    eyelash.visible = blink > 0.25;
    shut.visible = closed;
  };
}

export function createMouth(body: THREE.Group, zAt: (x: number, y: number) => number) {
  const crease = new THREE.MeshStandardMaterial({ color: 0x471807, roughness: 0.76 });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xfff1df, roughness: 0.44 });
  const outline = surface(60, 2, () => new THREE.Vector3());
  const inner = outline.clone();
  const teeth = mesh(body, inner, ivory);
  mesh(body, outline, crease);
  let previous = Infinity;
  return (smile: number) => {
    if (smile === previous) return;
    previous = smile;
    const white = smooth(0.19, 0.85, smile);
    teeth.visible = white > 0.01;
    for (const geo of [outline, inner]) {
      const isTooth = geo === inner;
      const p = geo.getAttribute('position');
      const uv = geo.getAttribute('uv');
      for (let i = 0; i < p.count; i++) {
        const u = 2 * uv.getX(i) - 1;
        const x = u * (isTooth ? 0.045 : 0.074);
        const spread = (x / 0.074) ** 2;
        const height = (1 - u * u) * (isTooth ? 0.00159 * white : 0.00247 + 0.00163 * white);
        const y =
          0.457 +
          (spread - 0.62) * smile * 0.023 +
          (uv.getY(i) * 2 - 1) * height +
          (isTooth ? 0.00042 : 0);
        p.setXYZ(i, x, y, zAt(x, y) + (isTooth ? 0.00194 : 0.00142));
      }
      p.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }
  };
}

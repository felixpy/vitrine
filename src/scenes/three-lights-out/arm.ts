import * as THREE from 'three/webgpu';
import { surface } from './sculpt';
import { type Finishes, group, part, plate, shaft, weld } from './machine-parts';

const HALF_PI = Math.PI / 2;
const LINK = 0.199;
const PIVOT = 0.064;
const FINGER = 0.103;
const INSET = 0.01685;

// Turned end caps let the metal pick up a fine highlight on both sides of the hinge.
function hinge(node: THREE.Group, f: Finishes, radius: number) {
  const hub = group(node);
  const profile = [
    [0, -0.041],
    [0.71, -0.041],
    [0.87, -0.04],
    [0.96, -0.037],
    [1, -0.031],
    [1, 0.031],
    [0.96, 0.037],
    [0.87, 0.04],
    [0.71, 0.041],
    [0, 0.041],
  ] as const;
  const cap = new THREE.LatheGeometry(
    profile.map(([r, z]) => new THREE.Vector2(r * radius, z)),
    56,
  );
  part(hub, f.shell, cap.rotateX(HALF_PI));
  shaft(hub, f.gasket, radius * 0.39, 0.083).rotation.x = HALF_PI;
  shaft(hub, f.silver, radius * 0.345, 0.087).rotation.x = HALF_PI;
  for (const side of [-1, 1]) {
    const head = new THREE.SphereGeometry(radius * 0.293, 32, 18).scale(1, 1, 0.28);
    part(hub, f.steel, head, 0, 0, side * 0.0435);
    plate(
      hub,
      f.gasket,
      0.012,
      0.0013,
      0.002,
      0.0006,
      0,
      0,
      side * (0.0435 + 0.081 * radius),
    ).rotation.z = 0.73;
  }
  weld(hub);
}

function link(parent: THREE.Group, f: Finishes, wired: boolean) {
  const pivot = group(parent);
  hinge(pivot, f, wired ? 0.045 : 0.05);
  const slider = group(pivot);
  shaft(slider, f.silver, 0.022, LINK - 0.036, LINK * 0.5).rotation.z = HALF_PI;
  const sleeve = group(pivot);
  plate(sleeve, f.shell, 0.119, 0.064, 0.061, 0.025, 0.077);
  shaft(sleeve, f.steel, 0.029, 0.013, 0.133).rotation.z = HALF_PI;
  shaft(sleeve, f.shell, 0.0295, 0.006, 0.138).rotation.z = HALF_PI;
  const ferrule = group(pivot);
  plate(ferrule, f.shell, 0.053, 0.057, 0.055, 0.023, -0.027);
  shaft(ferrule, f.gasket, 0.025, 0.009, -0.052).rotation.z = HALF_PI;
  weld(sleeve);
  if (wired) {
    const loom = new THREE.CubicBezierCurve3(
      new THREE.Vector3(0, 0.032, 0),
      new THREE.Vector3(0.005, 0.133, 0),
      new THREE.Vector3(0.188, 0.133, 0),
      new THREE.Vector3(LINK, 0.04, 0),
    );
    part(slider, f.shell, new THREE.TubeGeometry(loom, 24, 0.0068, 9));
  }
  return {
    pivot,
    setLength(length: number) {
      slider.scale.x = length / LINK;
      sleeve.scale.x = 1 + ((length - LINK) / LINK) * 0.47;
      ferrule.position.x = length;
    },
  };
}

function fingerShape() {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0.007, 0, -0.001),
    new THREE.Vector3(-0.031, 0, 0.046),
    new THREE.Vector3(-0.085, 0, 0.044),
    new THREE.Vector3(-FINGER, 0, -0.0086),
  );
  return surface(36, 45, (u, v) => {
    const a = u * Math.PI * 2;
    const t = Math.min(1, v * 1.125);
    const cap = Math.max(0, v * 9 - 8) * HALF_PI;
    const tangent = curve.getTangent(t);
    const section = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const size = (0.0082 + 0.011 * (1 - t ** 1.43)) * Math.cos(cap);
    const span = (0.0106 + 0.008 * (1 - t)) * Math.cos(cap);
    const p = curve.getPoint(t).addScaledVector(tangent, 0.0082 * Math.sin(cap));
    p.y += span * Math.cos(a);
    return p.addScaledVector(section, size * Math.sin(a));
  });
}

function pincer(scene: THREE.Scene, f: Finishes) {
  const hand = group(scene);
  const casing = group(hand);
  part(casing, f.shell, new THREE.SphereGeometry(0.036, 40, 28)).scale.set(1.06, 1, 1.03);
  shaft(casing, f.steel, 0.033, 0.026, -0.026).rotation.z = HALF_PI;
  plate(casing, f.shell, 0.045, 0.055, 0.084, 0.017, -0.05);
  plate(casing, f.gasket, 0.01, 0.036, 0.068, 0.004, -0.071);
  const fingers = [1, -1].map((side) => {
    const axle = group(hand, -PIVOT, 0, side * 0.025);
    if (side < 0) axle.rotation.x = Math.PI;
    const jaw = group(axle);
    part(jaw, f.red, fingerShape());
    shaft(jaw, f.red, 0.017, 0.037);
    shaft(jaw, f.steel, 0.009, 0.038);
    shaft(jaw, f.silver, 0.007, 0.039);
    const pad = new THREE.SphereGeometry(1, 24, 14).scale(0.0078, 0.0085, 0.0031);
    part(jaw, f.grip, pad, -FINGER + 0.001, 0, -INSET + 0.0031);
    weld(jaw);
    return jaw;
  });
  weld(casing);

  return (tip: THREE.Vector3, rotation: THREE.Quaternion, open: number) => {
    const angle = 0.53 * open;
    // Measure along the pivot arc so closing the jaws never drags the contact point.
    const span = PIVOT + FINGER * Math.cos(angle) + INSET * Math.sin(angle);
    hand.quaternion.copy(rotation);
    hand.position.copy(tip);
    hand.translateX(span);
    for (const jaw of fingers) jaw.rotation.y = angle;
    return hand.position;
  };
}

export function createArm(scene: THREE.Scene, f: Finishes) {
  const base = group(scene, 0.76, 0.511, -0.097);
  shaft(base, f.steel, 0.059, 0.011, 0, -0.054);
  shaft(base, f.shell, 0.055, 0.025, 0, -0.043);
  shaft(base, f.gasket, 0.048, 0.005, 0, -0.03);
  plate(base, f.shell, 0.094, 0.055, 0.082, 0.015, 0, -0.013);
  weld(base);
  const upper = link(base, f, true);
  const lower = link(base, f, false);
  const grasp = pincer(scene, f);
  const reach = new THREE.Vector3();

  return (tip: THREE.Vector3, rotation: THREE.Quaternion, open: number) => {
    reach.subVectors(grasp(tip, rotation, open), base.position);
    const horizontal = Math.hypot(reach.x, reach.z);
    const distance = reach.length();
    const length = Math.max(LINK, distance * 0.553);
    const offset = Math.min(0.051, 0.167 * distance);
    const upperLength = length - offset;
    const lowerLength = length + offset;
    const slope = Math.atan2(reach.y, horizontal);
    const projected = (distance * distance - 4 * length * offset) / (2 * Math.max(distance, 1e-7));
    const angle = slope + Math.acos(THREE.MathUtils.clamp(projected / upperLength, -1, 1));
    const ex = upperLength * Math.cos(angle);
    const ey = upperLength * Math.sin(angle);

    base.rotation.y = Math.atan2(-reach.z, reach.x);
    upper.pivot.rotation.z = angle;
    lower.pivot.rotation.z = Math.atan2(reach.y - ey, horizontal - ex);
    lower.pivot.position.set(ex, ey, 0);
    upper.setLength(upperLength);
    lower.setLength(lowerLength);
  };
}

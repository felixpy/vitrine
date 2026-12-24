import * as THREE from 'three/webgpu';
import { smooth } from './clock';
import { aim, armSpan, armSteps, shoulderBasis, wristOffset, type Limb, type Rig } from './rig';

const V = THREE.Vector3;
const Q = THREE.Quaternion;
const spinePivot = new V(0, 0.251, 0);
const forward = new V(0, 0, 1);

interface PawPose {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  pole: THREE.Vector3;
  close: number;
  swipe?: number;
  shoulderOffset?: THREE.Vector3;
}

// Two straight links meet a round elbow. Solve for the bend that preserves arc
// length so each cross section keeps its place when the wrist moves inward.
function elbowArc() {
  const along = new V();
  const out = new V();
  const positions = Array.from({ length: armSteps + 1 }, () => new V());
  const tangents = positions.map(() => new V());
  function solve(shoulder: THREE.Vector3, wrist: THREE.Vector3, pole: THREE.Vector3) {
    const length = along.subVectors(wrist, shoulder).length();
    along.normalize();
    out.copy(pole).addScaledVector(along, -along.dot(pole)).normalize();
    const radius = Math.min(0.405 * length, 0.074 + 0.025 * smooth(0.201, 0.335, length));
    const extension = length - armSpan;
    const span = armSpan + 0.5 * (extension + Math.hypot(extension, 0.032));
    let lo = 0,
      hi = 1.249;
    for (let i = 0; i < 16; i++) {
      const a = (lo + hi) / 2;
      const d = (span - 2 * radius * a) * Math.cos(a) + 2 * radius * Math.sin(a);
      if (d > length) lo = a;
      else hi = a;
    }
    const bend = (lo + hi) / 2;
    const line = (length / 2 - radius * Math.sin(bend)) / Math.cos(bend);
    const mid = line + radius * bend;
    const rise = line * Math.sin(bend);
    const base = Math.cos(bend);
    for (let i = 0; i <= armSteps; i++) {
      const t = (2 * i) / armSteps - 1;
      const arc = Math.min(bend, (Math.abs(t) * mid) / radius);
      const straight = Math.max(0, Math.abs(t) * mid - radius * bend);
      const s = Math.sin(arc),
        c = Math.cos(arc);
      const x = length / 2 + Math.sign(t) * (radius * s + straight * c);
      const y = rise + radius * (c - base) - straight * s;
      positions[i]!.copy(shoulder).addScaledVector(along, x).addScaledVector(out, y);
      tangents[i]!.copy(along)
        .multiplyScalar(c)
        .addScaledVector(out, -Math.sign(t) * s);
    }
  }
  return { solve, positions, tangents };
}

function makeArm(rig: Rig, limb: Limb) {
  const { side, arm, palm, fingers, thumb } = limb;
  const bind = shoulderBasis(side);
  const origin = new V().setFromMatrixPosition(bind);
  const shoulder = new V(),
    wrist = new V(),
    center = new V(),
    last = new V();
  const turn = new Q(),
    frame = new Q(),
    initial = new Q(),
    hand = new Q();
  const join = new Q().setFromAxisAngle(new V(0, 1, 0), (-side * Math.PI) / 2);
  const axes = arm.map(() => new Q());
  const direction = new V(),
    heel = new Q(),
    axisZ = new V();
  const { solve, positions, tangents } = elbowArc();

  return ({ position, rotation, pole, close, swipe = 0, shoulderOffset }: PawPose) => {
    hand.copy(rotation).multiply(join);
    direction.copy(forward).applyQuaternion(hand);
    wrist.copy(position).addScaledVector(direction, -wristOffset);
    shoulder
      .copy(origin)
      .applyMatrix4(rig.pose.matrix)
      .lerp(center.copy(origin).sub(spinePivot).applyMatrix4(rig.spine.matrixWorld), 0.38);
    if (shoulderOffset) shoulder.add(shoulderOffset);
    solve(shoulder, wrist, pole);
    // Let the heel of the hand share the bend with the wrist while the
    // fingers stay locked to their contact points.
    turn.setFromUnitVectors(direction, tangents[armSteps]!);
    const fraction = Math.min(
      0.62,
      0.78 / Math.max(0.01, 2 * Math.acos(Math.min(1, Math.abs(turn.w)))),
    );
    heel.identity().slerp(turn, fraction);
    axisZ.copy(direction).applyQuaternion(heel);
    wrist.copy(position).addScaledVector(axisZ.add(direction).normalize(), -wristOffset);
    heel.multiply(hand);
    solve(shoulder, wrist, pole);
    initial.setFromRotationMatrix(bind).premultiply(rig.pose.quaternion);
    last.copy(forward).applyQuaternion(initial);
    frame.copy(initial);
    // Transport a single cross-section along the arm. Only the twist about
    // the forearm is shared with the fingers, starting below the shoulder.
    for (let j = 0; j <= armSteps; j++) {
      const axis = tangents[j]!;
      frame.premultiply(turn.setFromUnitVectors(last, axis));
      axes[j]!.copy(frame);
      last.copy(axis);
    }
    turn.copy(axes[armSteps]!).invert().multiply(heel);
    const roll = 2 * Math.atan2(turn.z, turn.w);
    const angle = Math.atan2(Math.sin(roll), Math.cos(roll));
    for (const [j, bone] of arm.entries()) {
      const v = j / armSteps;
      frame.copy(axes[j]!).multiply(turn.setFromAxisAngle(forward, angle * smooth(0.14, 1, v)));
      frame.slerp(initial, 0.8 * (1 - smooth(0, 0.48, v)));
      frame.slerp(heel, smooth(0.7, 1, v));
      aim(bone, positions[j]!, frame);
    }
    aim(palm, position, hand);
    const relax = 1 - close;
    thumb.rotation.set(-0.402 * swipe, side * 0.24 * relax, 0);
    fingers.forEach((bone, i) => {
      bone.rotation.set((1 - i) * 0.037 * relax, -side * (0.264 - 0.054 * i) * relax, 0);
    });
  };
}

export function createPaws(rig: Rig) {
  return rig.sides.map((limb) => makeArm(rig, limb));
}

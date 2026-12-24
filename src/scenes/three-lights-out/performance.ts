import * as THREE from 'three/webgpu';
import { yieldToMain } from '@engine/three/asset-loader';
import {
  type Bedtime,
  END,
  PILLOW,
  PUNCH,
  REACH,
  REBOUND,
  SLEEP,
  WAKE,
  pulse,
  smooth,
} from './clock';
import { createNaiwa } from './naiwa';
import { alarmTime, clockDisplay, type TimeOfDay } from './alarm';
import { createRigView } from './rig-view';
import { createPaws } from './paws';
import { createPhone } from './phone';
import { tiers } from './combo';
import { createMachine } from './machine';
import { createRoom } from './room';
import { pullDistance } from './bedding';

const V = THREE.Vector3;
const { lerp, clamp } = THREE.MathUtils;
const half = Math.PI / 2;
const landingZ = 0.781;
const lap = new V(0.003, 0.309, 0.393);
const tilt = 0.552;
const gripX = 0.116;
const gripY = -0.025;
const dock = new V(0.742, 0.319, 0.025);
const home = new V(0.505, 0.5, 0.071);
const arc = (yaw: number, roll: number, pitch: number) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'ZYX'));
const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(half + 0.056, 0.012, -2.27));
const upright = new THREE.Quaternion();
const idleWrist = arc(0, 0.589, -1.01);
const standby = new V(0.669, 0.55, 0.072);

function performPhone(
  phone: ReturnType<typeof createPhone>,
  clock: Bedtime,
  tug: number,
  pressure: number,
  pulled: number,
  time: TimeOfDay,
) {
  const { time: t, drop } = clock;
  const { position, rotation } = phone.root;
  const landed = new V(0.226, 0.1624, landingZ + pullDistance * pulled);
  const swipe = pulse(0.08, 0.32, 0.59, t);
  position.set(lap.x + 0.125 * tug, lap.y + 0.058 * tug + 0.008 * swipe, lap.z - 0.023 * tug);
  rotation.set(tilt - 0.276 * tug, -0.017 * tug, -0.083 * tug);
  if (drop >= 0) {
    const flight = smooth(0.117, 0.391, drop);
    position.lerp(landed, flight);
    position.y +=
      (0.124 + 0.064 * pulled) * Math.sin(Math.PI * flight) +
      0.015 * pulse(0.39, 0.45, 0.53, drop) -
      0.0021 * pressure;
    phone.root.quaternion.slerp(flat, flight);
  }
  if (t > 3.969) {
    const lift = smooth(3.969, 4.39, t);
    const carry = smooth(4.22, 4.675, t);
    const insert = smooth(4.69, 4.978, t);
    position.copy(landed).lerp(new V(0.44, 0.48, 0.398), lift);
    position.z += pullDistance * pulled * lift * (1 - smooth(0.08, 0.42, lift));
    position.lerp(new V(dock.x, 0.601, dock.z), carry);
    position.lerp(dock, insert);
    position.y += 0.086 * Math.sin(lift * Math.PI) + 0.071 * Math.sin(carry * Math.PI);
    phone.root.quaternion.slerpQuaternions(flat, upright, smooth(4.025, 4.526, t));
  }
  if (t > 8.14) {
    const lift = Math.min(1, (t - 8.14) / 0.198);
    const flight = clamp(t - 8.338, 0, 0.142);
    const drift = clamp((t - 8.338) / 0.18, 0, 1);
    const clear = drift + drift * drift * (1 - drift);
    const draw = smooth(8.54, 9.167, t);
    const settle = smooth(9.088, 9.666, t);
    position.copy(dock);
    // Match the exit velocity of the spring to the free flight above the slot.
    position.y += 0.277 * lift * lift * (2 - lift) + flight * (0.277 / 0.198 - 4.905 * flight);
    position.y -= 0.014 * smooth(8.48, 8.559, t);
    position.x -= 0.111 * clear;
    position.z += 0.051 * clear;
    position.lerp(new V(0.082, 0.465, 0.407), draw);
    position.z += 0.027 * Math.sin(Math.PI * draw);
    position.y -= 0.019 * Math.sin(Math.PI * draw);
    position.lerp(lap, settle);
    rotation.set(
      0.23 * draw + (tilt - 0.23) * settle,
      0.167 * Math.sin(Math.PI * draw),
      -0.138 * clear * (1 - draw),
    );
  }
  const screen = 1 - smooth(4, 4.287, t) + smooth(9.06, 9.32, t);
  phone.update(screen, smooth(0.22, 0.53, t) * (1 - smooth(5, 6, t)), time);
  return swipe;
}

function followPhone(phone: THREE.Group, x: number, y: number, z = 0) {
  return new V(x, y, z).applyQuaternion(phone.quaternion).add(phone.position);
}

function performMachine(
  machine: ReturnType<typeof createMachine>,
  clock: Bedtime,
  phone: THREE.Group,
  edge: THREE.Vector3,
  time: TimeOfDay,
) {
  const { time: t, extension } = clock;
  const tip = home.clone();
  const rotation = idleWrist.clone();
  let open = 0.73;
  if (t < PUNCH) {
    const grab = smooth(REACH, 1.327, t) * (1 - smooth(2.328, 2.574, t));
    tip.lerp(followPhone(phone, 0.063, 0.08), grab);
    tip.y += 0.066 * Math.sin(Math.PI * grab) + 0.082 * smooth(2.36, PUNCH, t);
    rotation.slerp(phone.quaternion, grab);
    open += 0.27 * grab - smooth(1.283, 1.379, t) + smooth(2.265, 2.35, t);
  } else if (t < 3.572) {
    tip.y += 0.082;
  } else if (t < 5.094) {
    const reach = smooth(3.572, 3.926, t);
    const slip = smooth(4.898, 5.094, t);
    const pinch = followPhone(phone, 0.039, 0.112);
    pinch.y = Math.max(pinch.y, 0.484 * smooth(4.58, 4.81, t));
    tip.y += 0.082;
    tip.lerp(pinch, reach);
    // Get over the phone before descending, even when it travelled with the duvet.
    tip.z += Math.max(0, phone.position.z - landingZ) * (1 - reach) * smooth(0.36, 0.83, reach);
    tip.y += 0.099 * Math.sin(Math.PI * reach);
    tip.lerp(standby, slip);
    tip.z += 0.133 * Math.sin(Math.PI * slip);
    const pivot = smooth(4.038, 4.54, t);
    const grip = phone.quaternion.clone().multiply(arc(0, 2.112 - 1.702 * pivot, 0));
    rotation.slerp(grip, reach).slerp(idleWrist, slip);
    open +=
      0.27 * reach -
      0.57 * smooth(3.721, 3.861, t) -
      0.43 * smooth(3.875, 3.969, t) +
      0.73 * smooth(4.8, 4.873, t);
  } else if (t < SLEEP) {
    const reach = smooth(5.094, 5.307, t);
    const back = smooth(5.703, SLEEP, t);
    tip.copy(standby).lerp(edge, reach).lerp(home, back);
    tip.y += 0.059 * Math.sin(Math.PI * reach) + 0.049 * Math.sin(Math.PI * back);
    rotation.slerp(arc(-0.065, 0.12, -0.14), reach * (1 - back));
    open -= 0.62 * (smooth(5.271, 5.368, t) - smooth(5.631, 5.732, t));
  } else {
    const clear = smooth(6.882, 7.317, t) * (1 - smooth(9.21, 9.61, t));
    tip.lerp(new V(0.518, 0.573, -0.222), clear);
    rotation.slerp(arc(0.69, 0.444, -1.04), clear);
  }
  const tap = Math.max(1 - smooth(0, 0.23, clock.sinceTap), pulse(0.15, 0.23, 0.52, clock.stroke));
  tip.y += 0.011 * tap * (1 - smooth(0, 0.32, 1 - open));
  machine.update({
    tip,
    rotation,
    open,
    extension,
    deploy: smooth(2.315, 2.571, t) * (1 - smooth(3.14, 3.51, t)),
    tap,
    display: clockDisplay(t, time),
  });
}

function catchFromBelow(
  phone: THREE.Group,
  t: number,
  receive: number,
  target: THREE.Vector3,
  palm: THREE.Quaternion,
) {
  const alignment = smooth(8.38, 8.506, t);
  const slide = smooth(8.568, 9.052, t);
  const curl = smooth(9.052, 9.25, t);
  // Follow the bottom edge until the opposite hand bears the weight.
  const turn = half * (curl - 1);
  const x = Math.cos(turn),
    y = Math.sin(turn);
  const radius = 0.041 + 0.002 * Math.abs(x * y);
  const hook = followPhone(
    phone,
    lerp(-0.054, 0.075, slide) + radius * x,
    -0.127 + (0.127 + gripY) * smooth(9.25, 9.449, t) + radius * y,
  );
  target.lerp(new V(0.495, 0.523, 0.107), receive);
  target.z = lerp(target.z, hook.z, smooth(8.26, 8.375, t));
  target.lerp(hook, alignment);
  palm.slerp(phone.quaternion.clone().multiply(arc(0, turn, 0)), smooth(0, 0.64, receive));
}

function catchLeftEdge(phone: THREE.Group, t: number, catching: number, target: THREE.Vector3) {
  const approach = Math.sin(Math.PI * catching);
  target.set(
    -0.17 + 0.142 * catching,
    0.249 + 0.212 * catching,
    0.49 - 0.091 * catching + 0.031 * approach,
  );
  // Square the thumb with the glass while the case is still out of reach.
  const lineUp = smooth(8.83, 9.006, t);
  target.sub(phone.position).applyQuaternion(phone.quaternion.clone().invert());
  target.y = lerp(target.y, gripY, lineUp);
  target.z *= 1 - lineUp;
  target.x = lerp(target.x, -gripX, smooth(8.96, 9.068, t));
  target.applyQuaternion(phone.quaternion).add(phone.position);
}

interface Gesture {
  breath: number;
  hit: number;
  rock: number;
  kick: number;
  settle: number;
  sleep: number;
  swipe: number;
}

function performHands(
  paws: ReturnType<typeof createPaws>,
  mask: ReturnType<typeof createNaiwa>['mask'],
  edge: THREE.Vector3,
  phone: THREE.Group,
  { time: t, drop }: Bedtime,
  { breath, hit, rock, kick, settle, sleep, swipe }: Gesture,
) {
  const release = smooth(0.105, 0.294, drop);
  const reachMask = smooth(6.741, 7.165, t);
  const waiting = smooth(7.571, 8.033, t);
  const receive = smooth(8.052, 8.513, t);
  const catching = smooth(8.62, 9.068, t);
  const brace = smooth(7.491, 8.159, t);
  const recoil = rock * smooth(0.116, 0.24, drop);
  for (const [i, arm] of paws.entries()) {
    const right = i === 1;
    const side = right ? 1 : -1;
    const gripPole = new V(
      side,
      right ? -0.631 : -0.259 - 0.224 * pulse(8.829, 9.075, 9.48, t),
      0.096,
    );
    const target = new V(
      side * (0.144 + 0.034 * hit) + 0.018 - 0.057 * recoil,
      0.268 + 0.049 * kick + 0.019 * hit - side * 0.006,
      0.366 + 0.013 * hit + side * 0.03 * recoil,
    );
    const rest = new V(
      right ? 0.181 : -0.103,
      (right ? 0.257 : 0.28) + 0.004 * breath,
      (right ? 0.365 : 0.2964 + 0.0022 * breath) - 0.013 * settle,
    );
    target.lerp(rest, sleep);
    const palm = arc(side * 0.588, side * 0.282, -0.378);
    palm.slerp(arc(side * (right ? 0.746 : 0.392), side * (right ? 0.314 : 0.186), -0.475), sleep);
    const pole = new V(side, -0.378 + 0.38 * kick + (right ? 0.36 : 0.0) * sleep, 0.048);
    let close = 1 - release;
    if (!right) {
      target.lerp(
        new V(-0.17, 0.249 + 0.082 * kick + 0.0024 * pulse(7.768, 7.872, 8.032, t), 0.49),
        brace,
      );
      palm.slerp(arc(-1.63, -0.06, -0.98), brace);
      pole.lerp(new V(-1, -0.06, -0.197), brace);
    } else if (reachMask) {
      const temple = mask.orientation();
      const grip = edge.clone().add(new V(0.025, -0.0434, 0.0533).applyQuaternion(temple));
      const pinch = temple.multiply(arc(-0.3837, -0.6929, -0.1575));
      const raise = Math.sin(Math.PI * reachMask);
      target.lerp(grip, reachMask);
      target.x += 0.112 * raise;
      target.y += 0.117 * raise;
      target.z += 0.038 * raise;
      palm.slerp(arc(0.087, -1.189, -1.78), smooth(6.748, 7.064, t));
      palm.slerp(pinch, smooth(6.943, 7.16, t));
      pole.lerp(new V(1.28, -0.065, 0.994), reachMask);
      pole.lerp(new V(0.905, -0.215, 1.435), smooth(6.979, 7.235, t));
      close += smooth(0.68, 1, reachMask) * (1 - smooth(7.587, 7.83, t));
      if (t > 7.537) {
        const peel = pulse(7.547, 7.747, 8.026, t);
        target.lerp(new V(0.471, 0.462, 0.158), waiting);
        target.x += 0.09 * peel;
        target.z += 0.099 * peel;
        palm.slerp(arc(0.263, -1.372, -1.41), smooth(7.57, 7.872, t));
        palm.slerp(arc(0.183, -1.781, 0.136), waiting);
        pole.lerp(new V(0.24, -1, 0.947), waiting);
      }
    }
    if (right && receive) {
      catchFromBelow(phone, t, receive, target, palm);
      pole.lerp(gripPole, smooth(8.528, 8.97, t));
      close = smooth(0.45, 0.826, receive);
    } else {
      const hold = right ? 1 - release : 1 - release + catching;
      const slip = 0.07 * pulse(0.07, 0.164, 0.284, drop);
      // Once the phone is falling, let go relative to its last held pose.
      const lettingGo = drop >= 0 && drop < 0.35;
      const x = side * (gripX + slip);
      const grip = lettingGo
        ? new V(lap.x + x, lap.y + gripY * Math.cos(tilt), lap.z + gripY * Math.sin(tilt))
        : followPhone(phone, x, gripY);
      target.lerp(grip, hold);
      target.x += side * 0.039 * pulse(0.14, 0.217, 0.348, drop);
      if (!right && catching > 0 && catching < 1) {
        catchLeftEdge(phone, t, catching, target);
      }
      palm.slerp(
        lettingGo ? arc(0, 0, tilt) : phone.quaternion,
        smooth(0, catching ? 0.785 : 0.88, hold),
      );
      pole.lerp(gripPole, hold);
      if (!right) close = smooth(0, catching ? 0.82 : 0.9, hold);
    }
    const shoulderOffset = right
      ? new V(-0.042, -0.004, 0.076).multiplyScalar(
          smooth(6.946, 7.139, t) * (1 - smooth(7.248, 7.481, t)) +
            0.213 * pulse(8.76, 9.18, 9.471, t),
        )
      : new V(-0.042, -0.002, 0.061).multiplyScalar(0.24 * sleep);
    arm({
      position: target,
      rotation: palm,
      pole,
      close,
      swipe: right ? swipe : 0,
      shoulderOffset,
    });
  }
}

export async function createPerformance(scene: THREE.Scene, camera: THREE.Camera) {
  const bed = createRoom(scene);
  await yieldToMain();
  const { rig, mask, face, legs, relaxShoulders } = createNaiwa(scene);
  await yieldToMain();
  const body = rig.face;
  const pose = rig.pose;
  const paws = createPaws(rig);
  const phone = createPhone(scene);
  const machine = createMachine(scene, body);

  let skeleton: ReturnType<typeof createRigView> | undefined;
  const play = (clock: Bedtime, pulled: number, showRig = false, combo = 0) => {
    bed.cutaway(camera);
    const { time: t, drop } = clock;
    const tug =
      smooth(1.372, 1.536, t) -
      smooth(1.736, 1.955, t) +
      smooth(2.008, 2.134, t) -
      smooth(2.228, 2.481, t);
    const struggle =
      smooth(1.38, 1.603, t) -
      smooth(1.754, 2, t) +
      smooth(2.033, 2.195, t) -
      smooth(2.23, 2.542, t);
    const pressure = pulse(0.36, 0.406, 0.542, drop);
    const breathTime = Math.min(t, PUNCH) + Math.max(0, t - REBOUND);
    const breath = Math.sin((breathTime * Math.PI * 6) / (END - REBOUND + PUNCH));
    const fall = smooth(REBOUND, PILLOW, t);
    const sleep = fall * (1 - smooth(7.632, 8.09, t));
    const settle = pulse(3.38, 3.598, 3.811, t);
    const peek = smooth(7.526, 7.998, t) * (1 - smooth(8.77, 9.43, t));
    const stretch = smooth(8.001, 8.426, t) * (1 - smooth(8.787, 9.258, t));
    const p = clock.stroke;
    const hit = pulse(0.17, 0.341, 0.658, p);
    const rock = pulse(0.213, 0.53, 0.916, p) - 0.15 * pulse(0.755, 0.917, 1, p);
    const dazed = smooth(0.088, 0.178, drop) * (1 - smooth(7.12, 7.75, t));
    const sway = pulse(REBOUND, 3.275, 3.467, t);

    const kick = pulse(0.213, 0.502, 0.945, p) + 0.47 * pulse(7.82, 8.059, 8.46, t);
    const weight = smooth(0.322, 0.389, drop) * (1 - smooth(3.99, 4.197, t));
    bed.update(
      sleep,
      breath,
      weight + 0.16 * pressure,
      kick,
      pulled,
      smooth(3.841, 3.899, t + 0.025 * pulled) * (1 - smooth(3.982, 4.085, t - 0.021 * pulled)),
    );
    pose.rotation.set(
      0.038 -
        0.075 * struggle -
        0.586 * sleep -
        0.039 * settle -
        0.12 * rock -
        0.065 * dazed +
        0.033 * stretch,
      0.128 + 0.105 * struggle - 0.239 * rock + 0.49 * peek - 0.16 * sleep,
      -0.044 - 0.094 * struggle + 0.212 * rock - 0.202 * sleep - 0.149 * stretch + 0.094 * sway,
      'ZXY',
    );
    pose.position.set(
      0.049 * struggle - 0.036 * rock + 0.06 * stretch - 0.026 * sleep,
      -0.007 - 0.026 * sleep - 0.012 * hit + 0.005 * breath + 0.025 * stretch,
      -0.025 + 0.123 * sleep - 0.024 * settle,
    );
    pose.scale.set(
      1.089 - 0.098 * hit + 0.024 * settle,
      1 + 0.028 * hit - 0.03 * settle + 0.008 * breath,
      1 + 0.035 * hit + 0.011 * breath,
    );
    rig.bend(struggle, sleep, stretch, rock);
    legs(struggle, kick, sleep, stretch);
    const blindfold = smooth(5.364, 5.646, t) * (1 - smooth(WAKE + 0.17, 7.588, t));
    mask.update(blindfold);
    const edge = mask.edge();
    const blink = Math.max(
      pulse(0.275, 0.349, 0.433, t),
      pulse(1.253, 1.365, 1.485, t),
      smooth(0.144, 0.223, p) * (1 - smooth(0.318, 0.443, p)),
      smooth(REBOUND, 3.284, t) * (1 - smooth(7.365, 7.629, t)),
      pulse(8.042, 8.116, 8.201, t),
      pulse(9.354, 9.436, 9.524, t),
    );
    const watch = peek * (1 - smooth(8.62, 8.978, t));
    face(
      blink,
      watch - 0.315 * pulse(8.79, 9.043, 9.401, t) + struggle * 0.39 - rock,
      -1.47 + 1.47 * dazed + 0.588 * watch + 3.13 * pulse(8.235, 8.484, 8.912, t),
      0.665 -
        1.05 * dazed +
        0.306 * smooth(3.578, 5.64, t) * (1 - smooth(7.07, 7.557, t)) +
        0.33 * pulse(2.26, 2.473, PUNCH, t),
      combo >= tiers.orbit ? pulse(0.27, 0.548, 1.02, p) * (combo >= tiers.dizzy ? 1 : 0.62) : 0,
    );
    const time = alarmTime(clock.liveClock ? new Date() : null);
    const swipe = performPhone(phone, clock, tug, pressure, pulled, time);
    performHands(paws, mask, edge, phone.root, clock, {
      breath,
      hit,
      rock,
      kick,
      settle,
      sleep,
      swipe,
    });
    relaxShoulders();
    performMachine(machine, clock, phone.root, edge, time);
    if (showRig) skeleton ??= createRigView(scene, rig);
    skeleton?.(showRig);
  };
  return Object.assign(play, { face: body, dispose: () => rig.skeleton.dispose() });
}

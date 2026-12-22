import {
  onBridge,
  landingStride,
  onLevel,
  onStairs,
  pavingHeight,
  walkingLevel,
  type Gait,
} from '@scenes/three-jade-capital/gait';
import {
  bridgeDeck,
  stairFoot,
  waterCourt,
  flightLength,
  fountains,
  halfLanding,
  stepHeight,
  stairRise,
  stairLength,
} from '@scenes/three-jade-capital/layout';
import { approach, stairTrail } from '@scenes/three-jade-capital/walkers';
import { pace, promenade } from '@scenes/three-jade-capital/procession';
import { waterAt } from '@scenes/three-jade-capital/sound';
import { Vector3 } from 'three/webgpu';
import { expect, it } from 'vitest';

function error(gait: Gait, scale: number) {
  const plant = gait.index % 2 === 0 ? gait.left : gait.right;
  const swing = gait.index % 2 === 0 ? gait.right : gait.left;
  let deviation = 0;
  for (const [foot, pose] of [
    [gait.standing, plant],
    [gait.swinging, swing],
  ] as const) {
    const { pitch, bend } = pose;
    const z = -scale * (0.493 * Math.sin(pitch) + 0.406 * Math.sin(pitch + bend));
    const y =
      gait.root + scale * (0.899 - 0.493 * Math.cos(pitch) - 0.406 * Math.cos(pitch + bend));
    deviation = Math.max(deviation, Math.abs(y - foot.y), Math.abs(z - foot.z));
  }
  return deviation;
}

it('keeps the support leg fixed across a whole flight, both landings and the next riser', () => {
  for (const dir of [-1, 1]) {
    for (const scale of [0.88, 1, 1.045]) {
      let index = 0,
        station = 0,
        slip = 0,
        reachError = 0,
        clearance = Infinity;
      let previous = 0,
        verticalRate = 0,
        lowest = 0;
      for (let j = 0; j < 5100; j++) {
        const d = flightLength + halfLanding + dir * (j * 0.024 - 58);
        const gait = onStairs(d, dir, scale);
        if (j) verticalRate = Math.max(verticalRate, Math.abs(gait.root - previous) / 0.024);
        previous = gait.root;
        lowest = Math.min(lowest, gait.root - walkingLevel(d));
        const pin = d + gait.standing.z * dir;
        if (gait.index !== index) {
          index = gait.index;
          station = pin;
        }
        slip = Math.max(
          slip,
          Math.abs(pin - station),
          Math.abs(gait.standing.y - pavingHeight(pin)),
        );
        reachError = Math.max(reachError, error(gait, scale));
        const { z, y } = gait.swinging;
        const ankle = d + z * dir;
        clearance = Math.min(clearance, y - pavingHeight(ankle));
      }
      expect(verticalRate).toBeLessThan(0.46);
      expect(lowest).toBeGreaterThan(-0.125);
      expect(slip).toBeLessThan(1e-7);
      expect(reachError).toBeLessThan(1e-7);
      expect(clearance).toBeGreaterThanOrEqual(-0.00001);
    }
  }
  expect(walkingLevel(flightLength)).toBeCloseTo(stairRise);
  expect(walkingLevel(flightLength + halfLanding)).toBeCloseTo(stairRise + stepHeight * 0.5);
});

it('uses the gallery deck instead of the stair datum when solving flat strides', () => {
  for (let i = 0; i <= 50; i++) {
    const pose = onLevel(75 + i * 0.04, 158, 0.97);
    expect(pose.standing.y).toBe(158);
    expect(pose.swinging.y).toBeGreaterThanOrEqual(158);
    expect(error(pose, 0.97)).toBeLessThan(1e-7);
  }
});

it('positions waterfall audio in the listener frame and attenuates it inside the gallery', () => {
  const [spring] = fountains;
  const spout = new Vector3().fromArray(spring!.at);
  const flow = new Vector3(Math.sin(spring!.yaw), 0, Math.cos(spring!.yaw));
  const right = new Vector3(flow.z, 0, -flow.x);
  const open = spout.clone().addScaledVector(flow, 18).addScaledVector(right, -8);
  const wet = waterAt(open, right);
  const turn = waterAt(open, right.clone().negate());
  const behind = waterAt(spout.clone().addScaledVector(flow, -18), right);
  expect(wet.wash).toBeGreaterThan(behind.wash);
  expect(wet.spray).toBeGreaterThan(behind.spray);
  expect(wet.pan).toBeGreaterThan(0.1);
  expect(turn.pan).toBeCloseTo(-wet.pan, 6);
  expect(waterAt(new Vector3(0, 5000, 0), right)).toEqual({ wash: 0, spray: 0, pan: 0 });
});

it('keeps returning walkers on their landing through both turns at a steady pace', () => {
  const { half, arc } = promenade(0, stairTrail, landingStride);
  let reserve = Infinity,
    deviation = 0;
  for (const mid of [half, 2 * half]) {
    let last = promenade(mid - 6, stairTrail, landingStride);
    for (let j = 0; j < 1200; j++) {
      const d = mid - 6 + (j * pace) / 60;
      const path = promenade(d, stairTrail, landingStride);
      if (path.u < arc) {
        reserve = Math.min(reserve, path.distance, stairTrail - path.distance);
        expect(Math.min(path.distance, stairTrail - path.distance)).toBeLessThan(halfLanding);
        const along = path.distance - approach;
        expect(along < 0 || along > stairLength).toBe(true);
      }
      if (j)
        deviation = Math.max(
          deviation,
          Math.abs(
            Math.hypot(path.distance - last.distance, path.across - last.across) - pace / 60,
          ),
        );
      last = path;
    }
  }
  expect(reserve).toBeGreaterThan(1.5 * landingStride);
  expect(deviation).toBeLessThan(0.000001);
});

it('plants each foot on the arched bridge, including both transitions to paving', () => {
  for (const sign of [-1, 1]) {
    for (const scale of [0.88, 1.045]) {
      let miss = 0,
        slip = 0,
        reachError = 0;
      let last = onBridge(-3, sign, scale),
        pin = -3 + last.standing.z * sign;
      for (let i = 1; i <= 2500; i++) {
        const d = -3 + ((waterCourt.channel + 6) * i) / 2500;
        const gait = onBridge(d, sign, scale);
        const at = d + sign * gait.standing.z;
        if (gait.index === last.index) slip = Math.max(slip, Math.abs(pin - at));
        pin = at;
        const deck =
          at < 0 || at > waterCourt.channel
            ? 0.008
            : bridgeDeck(0, at / waterCourt.channel)[1] - stairFoot[1];
        miss = Math.max(miss, Math.abs(gait.standing.y - deck));
        reachError = Math.max(reachError, error(gait, scale));
        last = gait;
      }
      expect(slip).toBeLessThan(1e-6);
      expect(miss).toBeLessThan(1e-6);
      expect(reachError).toBeLessThan(1e-6);
    }
  }
});

import {
  canalCrown,
  stairLength,
  waterCourt,
  flightLength,
  halfLanding,
  prows,
  stairLevel,
  stepRun,
  steps,
  tread,
} from './layout';

const treads = steps / prows;
const flatSteps = Math.round(halfLanding / tread);
export const landingStride = halfLanding / flatSteps;
const cycle = treads + flatSteps * 2;

function coordinate(d: number) {
  if (d < 0) return d / landingStride;
  if (d > stairLength) return prows * cycle + (d - stairLength) / landingStride;
  const i = Math.floor(d / flightLength);
  const x = d - i * flightLength;
  const step =
    x < halfLanding
      ? (x / halfLanding) * flatSteps
      : x < halfLanding + stepRun
        ? flatSteps + (x - halfLanding) / tread
        : cycle - ((flightLength - x) * flatSteps) / halfLanding;
  return i * cycle + step;
}

function anchor(step: number) {
  if (step < 0) return step * landingStride;
  if (step > cycle * prows) return stairLength + (step - cycle * prows) * landingStride;
  const i = Math.floor(step / cycle);
  const x = step - i * cycle;
  const d =
    x < flatSteps
      ? (halfLanding * x) / flatSteps
      : x < flatSteps + treads
        ? halfLanding + tread * (x - flatSteps)
        : flightLength - (halfLanding * (cycle - x)) / flatSteps;
  return i * flightLength + d;
}

export function walkingLevel(d: number) {
  const unit = coordinate(d) - 0.5,
    i = Math.floor(unit);
  const a = stairLevel(anchor(i + 0.5));
  return a + (stairLevel(anchor(i + 1.5)) - a) * (unit - i);
}

interface Foot {
  z: number;
  y: number;
}
const thigh = 0.493,
  calf = 0.406;
const length = thigh + calf;
function reachable({ z, y }: Foot, scale: number) {
  const leg = length * scale;
  return y + Math.sqrt(Math.max(0.001, leg * leg - z * z)) - leg;
}

function knee(foot: Foot, root: number, scale: number, flex = 0) {
  const z = foot.z / scale;
  const y = length + (root - foot.y) / scale;
  const angle = (y * y + z * z - thigh * thigh - calf * calf) / (2 * thigh * calf);
  const bend = Math.acos(Math.max(-1, Math.min(1, angle)));
  const pitch =
    -Math.atan2(z, y) - Math.atan2(calf * Math.sin(bend), thigh + calf * Math.cos(bend));
  return { pitch, bend, flex };
}

export function pavingHeight(d: number) {
  if (d < 0 || d > stairLength) return stairLevel(d) + (d < -14.5 ? 0.008 : 0.001);
  const across = d - flightLength * Math.floor(d / flightLength);
  return stairLevel(d) + (across < halfLanding || across > flightLength - halfLanding ? 0.014 : 0);
}

// A planted foot stays in world space for an entire step, including the flat landings.
export function onStairs(distance: number, forward: number, scale: number) {
  return gait(coordinate(distance) * forward, distance, forward, anchor, pavingHeight, scale);
}
export const strideLength = 0.591;
export function onLevel(distance: number, elevation: number, scale: number, stride = strideLength) {
  return gait(
    distance / stride,
    distance,
    1,
    (step) => step * stride,
    () => elevation,
    scale,
  );
}
export function canalHeight(d: number) {
  return d < 0 || d > waterCourt.channel ? 0.008 : canalCrown(d / waterCourt.channel);
}
export function onBridge(d: number, forward: number, scale: number) {
  return gait(
    (d * forward) / strideLength,
    d,
    forward,
    (i) => i * strideLength,
    canalHeight,
    scale,
  );
}
function gait(
  beat: number,
  distance: number,
  forward: number,
  where: (i: number) => number,
  floor: (d: number) => number,
  scale: number,
) {
  // At heel strike, place the hips over the perpendicular bisector of
  // the two ankle targets. On stairs this happens before the halfway mark.
  function transfer(i: number) {
    const a = where((i - 0.5) * forward),
      b = where((i + 0.5) * forward);
    const dy = floor(b) - floor(a);
    const span = Math.hypot(b - a, dy);
    const midpoint = Math.sqrt(Math.max(0, (length * scale) ** 2 - 0.25 * span * span));
    return 0.5 * (a + b) * forward - (dy * midpoint) / span;
  }
  let i = Math.floor(beat);
  const at = distance * forward;
  if (at < transfer(i)) i--;
  else if (at >= transfer(i + 1)) i++;
  const start = transfer(i);
  const t = (at - start) / (transfer(i + 1) - start);
  const stance = where((i + 0.5) * forward);
  const from = where((i - 0.5) * forward);
  const to = where((i + 1.5) * forward);
  const previous = floor(from);
  const next = floor(to);
  const up = next - previous;
  const u = t - 0.118 * up * Math.sin(Math.PI * t);
  const travel = u * u * (3 - 2 * u);
  const z = from + (to - from) * travel;
  const mid = Math.sin(Math.PI * t);
  const standing = { z: (stance - distance) * forward, y: floor(stance) };
  const riser = Math.max(Math.abs(standing.y - previous), Math.abs(next - standing.y));
  const rise = (0.073 + 0.935 * riser) * mid ** 1.62 * (1 + 0.462 * (1 - mid * mid));
  const swinging = { z: (z - distance) * forward, y: previous + rise + travel * up };
  const a = reachable(standing, scale),
    b = reachable(swinging, scale);
  const reach = 0.5 * (a + b - Math.hypot(a - b, 0.018));
  function sharedHeight(d: number, y: number) {
    const run = Math.abs(stance - d);
    const chord = Math.hypot(run, y - standing.y);
    const leg = length * scale;
    const lift = Math.sqrt(Math.max(0.001, leg * leg - 0.25 * chord * chord));
    return 0.5 * (y + standing.y) + (lift * run) / chord - leg;
  }
  const low = sharedHeight(from, previous),
    high = sharedHeight(to, next);
  const rest = low + t * (high - low) - 0.013 + 0.048 * mid * mid;
  const root = 0.5 * (reach + rest - Math.hypot(reach - rest, 0.014));
  const plant = knee(standing, root, scale),
    swing = knee(swinging, root, scale, 0.217 * mid * mid * (1 - 1.33 * travel));
  const left = i % 2 === 0;
  return {
    root,
    index: i,
    left: left ? plant : swing,
    right: left ? swing : plant,
    phase: Math.PI * (beat + 0.5),
    standing,
    swinging,
  };
}

export type Gait = ReturnType<typeof onStairs>;

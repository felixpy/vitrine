import { MathUtils } from 'three/webgpu';
import { axisPoint } from './layout';

const { smoothstep } = MathUtils;
export const cycle = 100;

export const kunLength = 1000;
export const diveSite = { x: -1040, z: -444 } as const;

// A direct visit to the stair or the cloud sea gives the first
// encounter a lead-in. Subsequent cuts preserve the world clock.
export function passageClock() {
  let lead = 0;
  let met = false;

  function visit(shot: number | null, seconds: number) {
    if (met || seconds >= 6 || (shot !== 2 && shot !== 10)) return;
    lead = (shot === 2 ? 6 : 88) - seconds;
    met = true;
  }
  return {
    visit,
    time: (seconds: number) => seconds + lead,
    reset() {
      lead = 0;
      met = false;
    },
  };
}

const ramp = (t: number) => Math.log1p(Math.exp(t));

export function swim(time: number, sea: number) {
  const t = time % cycle;
  const turn = Math.sin(Math.floor(time / cycle) * 2.4);
  if (t >= 3 && t < 28) {
    // The head parts the high bank beside the stair. The spine follows
    // below its crest, with the trailing edge the last to slip away.
    const u = t - 11.5;
    const across = 995 - 19 * u + 13 * ramp(u - 2) + 16 * turn;
    const lane = 954 + 194 * smoothstep(t, 3, 14);
    const [x, , z] = axisPoint(across, lane);
    const turnIn = smoothstep(t, 10.6, 16.7);
    const lift = smoothstep(t, 9, 15);
    const sink = smoothstep(t, 16, 23);
    const y =
      298 - 92 * ramp((10 - t) / 1.04) - 72 * ramp((t - 15.78) / 1.02) - 62 * ramp((t - 22) / 1.45);
    return {
      x,
      y: y + sea * 0.97 + 6 * turn + 5 * Math.sin(0.52 * u),
      z,
      pitch: 0.267 + 0.064 * lift - 0.34 * smoothstep(t, 13.5, 18.2) - 0.38 * sink,
      yaw: 2.044 - 0.296 * turnIn + 0.16 * sink,
      roll: 0.114 + 0.082 * lift + 0.043 * Math.cos(0.384 * u + 1.96),
      beat: 0.611 * u + 2.56 + turn * 0.47,
      recovery: smoothstep(t, 7, 15.7),
      sounding: 0,
      strength: smoothstep(t, 3, 7) * (1 - smoothstep(t, 22, 28)),
    };
  }
  if (t < 75 || t >= 99) return;
  const a = t - 91;
  const sweep = 36 * a + 29 * ramp(-a) + 23 * turn;
  const plunge = smoothstep(a, -7, -1.8);
  return {
    x: diveSite.x - sweep + 161 * plunge,
    y: 43 - 4.91 * (a + 2.27) ** 2 + sea * 0.94,
    z: diveSite.z - 0.58 * sweep + 175 * plunge,
    pitch: -0.387 - 0.874 * smoothstep(a, -10, 0) + 0.292 * plunge,
    yaw: -1.428 - plunge * (0.35 + 0.063 * Math.sin(0.382 * a)),
    roll: 0.347 + 0.319 * Math.cos(0.424 * a + 0.245),
    beat: a * 0.79 + 2.36,
    recovery: 0,
    sounding: plunge,
    strength: smoothstep(t, 75, 81) * (1 - smoothstep(t, 96, 99)),
  };
}

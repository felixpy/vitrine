import type { Dab } from '../../splats/dabs';
import { inverseDistance } from '../../splats/view';
import { paintWings, type WingSide } from '../../splats/wings';
import { primroseWing, copperWing, wingRadii } from '../../splats/wing-ink';
import { smooth, track } from './path';
import { motionStep, windSize } from './wind';

const pearl = primroseWing.map((wing) =>
  wing.map((mark) => ({
    ...mark,
    color:
      mark.color === 0x925728
        ? 0x756450
        : mark.color === 0x986231
          ? 0x574937
          : mark.color === 0xd69342
            ? 0xe8cea0
            : 0xfffdeb,
  })),
);

export const flights = [
  {
    bloom: [753.5, 618.5],
    root: [742, 676],
    depth: 0.66,
    period: 16.3,
    offset: 11.34,
    rest: 2.57,
    perchAngle: 0.74,
    wings: pearl,
    path: [
      [21, 19],
      [0, 0],
      [-61, -91],
      [-168, -62],
      [-253, -126],
      [-158, -178],
      [-54, -253],
      [113, -216],
      [173, -109],
      [120, -135],
      [41, -84],
      [0, 0],
      [-27, 34],
    ],
  },
  {
    bloom: [359.5, 748.5],
    root: [352, 776],
    depth: 0.72,
    period: 14.17,
    offset: 2.38,
    rest: 1.91,
    perchAngle: -0.46,
    wings: copperWing,
    path: [
      [19, 27],
      [0, 0],
      [-85, -35],
      [-189, 65],
      [-243, 19],
      [-177, -83],
      [-259, -174],
      [-167, -264],
      [-119, -157],
      [14, -89],
      [0, 0],
      [-26, 51],
    ],
  },
] as const;

export function butterflyPose(
  time: number,
  row: 0 | 1,
  field: Float32Array,
  flight: (typeof flights)[number],
) {
  const {
    root: [rx, ry],
    bloom: [x, y],
    period,
    offset,
    rest,
    perchAngle,
    path,
  } = flight;
  const t = time + row * motionStep;
  const phase = (t + offset) % period;
  const u = Math.max(0, (phase - rest) / (period - rest));
  const flying = smooth(Math.min(phase - rest, period - phase) / 0.8);
  const k = 1 + u * (path.length - 3);
  const dx = track(path, k - 0.034, 0) - track(path, k + 0.034, 0);
  const dy = track(path, k - 0.034, 1) - track(path, k + 0.034, 1);
  const aim = Math.atan2(dy / 0.69, dx) - perchAngle;
  const yaw =
    perchAngle + flying * (Math.atan2(Math.sin(aim), Math.cos(aim)) + 0.18 * Math.sin(3.6 * t));
  const cell =
    Math.floor((rx * windSize) / 1024) +
    windSize * (Math.floor((ry * windSize) / 1024) + row * windSize);
  const angle = field[cell * 4 + 2]!;
  const abscissa = rx + Math.cos(angle) * (x - rx) - Math.sin(angle) * (y - ry);
  const ordinate = ry + Math.sin(angle) * (x - rx) + Math.cos(angle) * (y - ry);
  const pass = flying * (0.5 + 0.5 * Math.sin(2 * Math.PI * u + offset));
  const depth = flight.depth + flying * (0.32 + 1.39 * pass);
  const size = (7.35 * inverseDistance(depth)) / (2 * wingRadii[1]);
  return {
    x:
      abscissa +
      flying * (x - abscissa + track(path, k, 0) + 6 * Math.sin(t * 5.31) + 2 * Math.sin(t * 9.13)),
    y:
      ordinate -
      2.4 +
      flying *
        (y - ordinate + track(path, k, 1) + 7 * Math.cos(t * 4.82) + 2.6 * Math.sin(t * 8.13)),
    size,
    depth,
    pass,
    perched: 1 - flying,
    yaw,
    gliding: flying * smooth((Math.cos(2.7 * t + offset) - 0.24) * 1.8),
    beat: flight === flights[0] ? 1.14 : 1.32,
  };
}

export function butterflies() {
  const order: WingSide[] = [];
  return (time: number, row: 0 | 1, field: Float32Array, stamp: Dab) => {
    for (const [i, flight] of flights.entries()) {
      const f = butterflyPose(time, row, field, flight);
      stamp(f.x + 1.45, f.y + 3.4, f.depth, 0x433813, 1.88, 0.78, -0.2, 0.34 * f.perched);
      order[i] = paintWings(
        time + row * motionStep + flight.offset,
        f,
        f.yaw,
        f.gliding,
        flight.wings,
        stamp,
        row ? order[i] : undefined,
      );
    }
  };
}

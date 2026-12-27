import { inverseDistance } from '../../splats/view';
import { copperWing, distantWing, primroseWing, wingRadii } from '../../splats/wing-ink';
import { paintWings, type WingSide } from '../../splats/wings';
import { windAt } from './wind';
import { between, ease, phase, type Dab, type Spot } from './little-stage';

const handDepth = 0.785;
// At the visitor's distance the open wings span just over one painted hand.
const wingScale = 3.6 / (2 * wingRadii[1] * inverseDistance(handDepth));

type Key = readonly [t: number, x: number, y: number];
const crossing: readonly Key[] = [
  [0, 884, 833],
  [0.49, 753, 754],
  [1.06, 646, 773],
  [1.64, 662, 820],
  [2.08, 699, 805],
  [2.58, 639, 816],
  [3.11, 574, 864],
  [3.64, 551, 850],
  [4.12, 530, 881],
  [4.53, 530, 903],
  [6.68, 530, 903],
  [7.36, 562, 830],
  [8.02, 626, 800],
  [8.82, 683, 752],
  [9.45, 740, 782],
  [10.53, 805, 838],
  [11.5, 751, 864],
  [12.64, 787, 920],
  [13.6, 836, 953],
  [14.1, 840, 978],
  [17.85, 840, 978],
  [18.7, 850, 944],
  [19.87, 812, 899],
  [21.21, 742, 911],
  [22.25, 844, 865],
  [23.13, 959, 917],
  [23.7, 946, 886],
  [24, 884, 833],
];
const bank: readonly Key[] = [
  [0, 119, 747],
  [1.82, 119, 747],
  [3.72, 158, 716],
  [5.12, 154, 711],
  [6.6, 199, 708],
  [8.85, 254, 743],
  [10.72, 282, 719],
  [12.26, 306, 725],
  [13.7, 295, 701],
  [15.5, 255, 675],
  [17.13, 209, 703],
  [18.97, 175, 685],
  [20.54, 145, 696],
  [22.54, 119, 747],
  [26.7, 119, 747],
];

function path(keys: readonly Key[], t: number) {
  const i = Math.max(
    1,
    keys.findIndex((k) => k[0] > t),
  );
  const a = keys[i - 1]!,
    b = keys[i]!,
    prev = keys[i - 2] ?? keys[keys.length - 2]!,
    after = keys[i + 1] ?? keys[1]!;
  const u = (t - a[0]) / (b[0] - a[0]);
  const k = (n: 1 | 2) =>
    between(a[n], b[n], u * u * (3 - 2 * u)) +
    ((b[n] - prev[n]) * (1 - u) - (after[n] - a[n]) * u) * 0.5 * u * (1 - u);
  return { x: k(1), y: k(2) };
}

function approach(t: number, start: number, end: number, lead: number, exit: number) {
  return ease(start - lead, start, t) * (1 - ease(end, end + exit, t));
}

// The same point is used for the fingertip and the butterfly's feet during
// contact. There is no second approximation of the hand's path.
export function flight(time: number, finger: Spot, flower: Spot, near: boolean) {
  const keys = near ? crossing : bank;
  const t = phase(time, keys[keys.length - 1]![0]);
  const palm = near ? approach(t, 4.53, 6.68, 0.71, 0.37) : 0;
  const bloom = near
    ? approach(t, 14.1, 17.85, 0.62, 0.56)
    : Math.max(1 - ease(1.82, 2.66, t), ease(21.87, 22.54, t));
  const perched = palm + bloom;
  const p = path(keys, t);
  const f = near ? 1 : 1.32;
  const x =
    p.x + (2.9 * Math.sin(time * 6.8 * f) + 0.82 * Math.sin(time * 17.3 * f)) * (1 - perched);
  const y =
    p.y +
    (3.2 * Math.cos(time * 7.6 * f) +
      2.1 * Math.sin(time * 11 * f) +
      0.96 * Math.sin(33.5 * time * f)) *
      (1 - perched);
  // Reciprocal distance drives both apparent size and camera parallax.
  const arc = phase(t + 1.89, 24) - 1.89;
  const pass = near ? approach(arc, -0.15, 0.04, 1.74, 3.39) : 0;
  const turn = near ? approach(t, 9.7, 10.53, 2.97, 3.41) : 0;
  const flowerX = near ? flower.x : 119,
    flowerY = near ? flower.y : 747;
  const depth = near
    ? between(handDepth, 0.882, bloom) + 7.56 * pass + 1.86 * turn
    : between(0.41, 0.349, bloom);
  const size = wingScale * inverseDistance(depth);
  return {
    x: between(between(x, flowerX, bloom), finger.x, palm),
    y: between(between(y, flowerY, bloom), finger.y, palm) - size * perched,
    size,
    perched,
    palm,
    depth,
    pass,
    turn,
    beat: f,
  };
}

export function butterfly(
  t: number,
  finger: Spot,
  flower: Spot,
  near: boolean,
  pen: Dab,
  first?: WingSide,
): WingSide {
  const f = flight(t, finger, flower, near);
  const time = phase(t, 24);
  const gliding = near
    ? Math.max(
        approach(phase(t + 1, 24) - 1, 0.09, 0.37, 0.14, 0.3),
        approach(time, 8.45, 8.68, 0.28, 0.3),
      )
    : 0;
  const turn = near ? approach(time, 7.61, 18.6, 1.06, 1.6) : 0;
  const sweep = near ? approach(phase(time + 1.25, 24) - 1.25, -0.4, 0.4, 0.75, 0.69) : 0;
  const pivot = near ? approach(time, 1.68, 1.91, 0.48, 0.53) : 0;
  const yaw =
    between(
      -0.79 + 0.29 * Math.sin(t * 2.85 * f.beat) + 0.32 * Math.cos(t * 5.11),
      -1.15 + 0.09 * Math.cos(t * 1.31) + 2.26 * f.palm,
      f.perched,
    ) +
    1.58 * sweep -
    1.63 * pivot -
    1.83 * turn;
  return paintWings(t, f, yaw, gliding, near ? copperWing : distantWing, pen, first);
}

// A broad pass above each bank and a smaller one near the flower heads.
export const meadow = [
  {
    x: 268,
    y: 850,
    span: 65,
    lift: 55,
    closest: 8.18,
    speed: 0.89,
    offset: 0.58,
    wings: primroseWing,
  },
  {
    x: 205,
    y: 823,
    span: 52,
    lift: 59,
    closest: 5.4,
    speed: 1.18,
    offset: -1.64,
    wings: distantWing,
  },
  {
    x: 787,
    y: 853,
    span: 65,
    lift: 58,
    closest: 8.2,
    speed: 1.07,
    offset: 4.86,
    wings: primroseWing,
  },
  {
    x: 836,
    y: 813,
    span: 44,
    lift: 61,
    closest: 5.6,
    speed: 1.29,
    offset: 2.37,
    wings: distantWing,
  },
];

type Route = (typeof meadow)[number];

export function meadowFlight(t: number, route: Route) {
  const { x, y, span, lift, speed, offset, closest } = route;
  const u = t * speed + offset;
  const sweep = u + 0.2 * Math.sin(1.41 * u + offset) + 0.085 * Math.sin(2.41 * u);
  const turn = 2 * sweep + 0.46 * Math.sin(0.61 * u + offset);
  const rise = 0.5 + 0.5 * Math.sin(turn);
  const pass = 0.5 + 0.5 * Math.cos(0.85 * u - 0.34 * offset);
  const depth = 1.16 + (closest - 1.16) * (0.32 * rise + 0.68 * (1 - (1 - pass) ** 2));
  const dx = 0.83 * Math.sin(sweep) + 0.17 * Math.sin(u * 2.38 + offset);
  // Steer along the broad arc, ignoring wingbeat bob and crosswind drift.
  const heading = Math.atan2(1.54 * lift * Math.cos(turn), -span * Math.cos(sweep));
  return {
    x: x + span * dx - 12 * windAt(t, x, y) + 3.65 * Math.sin(5.75 * u),
    y:
      y +
      lift * (1 - 2 * rise) +
      7.8 * Math.cos(3.76 * u) +
      3.35 * Math.sin(7.23 * u) +
      1.3 * Math.cos(21 * u),
    yaw: heading + 0.18 * Math.sin(u * 4.25),
    gliding: Math.max(ease(0.6, 0.96, rise), 0.61 * ease(0.83, 1, Math.abs(Math.sin(sweep)))),
    depth,
    size: wingScale * inverseDistance(depth),
    pass,
    perched: 0,
    beat: 0.95 + 0.23 * speed,
  };
}

export function meadowButterfly(t: number, route: Route, pen: Dab, first?: WingSide) {
  const f = meadowFlight(t, route);
  return paintWings(t + route.offset, f, f.yaw, f.gliding, route.wings, pen, first);
}

export type Point = [number, number, number];
export type Form = 'throne' | 'pavilion' | 'watch' | 'gate' | 'pagoda' | 'moon';
export interface Hall {
  x: number;
  y: number;
  z: number;
  yaw: number;
  span: number;
  form: Form;
  precinct: number;
}
export const depthScale = {
  throne: 0.55,
  pavilion: 0.596,
  watch: 0.844,
  gate: 0.355,
  pagoda: 1,
  moon: 0.377,
};
export const galleryY = 158;
export const guest = { along: 126.67, offset: 1.47, yaw: 0.083 } as const;
export const galleryTurn = 189;
export const galleryRadius = (s: number) => (s < galleryTurn ? -377 : 329);
const start = 0.504;
const initialRadius = galleryRadius(0);
const turn = start + galleryTurn / initialRadius;
const outbound = galleryRadius(galleryTurn);
const x0 = 5 + initialRadius * Math.cos(start);
const z0 = initialRadius * Math.sin(start);
const x1 = x0 + (outbound - initialRadius) * Math.cos(turn);
const z1 = z0 + (outbound - initialRadius) * Math.sin(turn);
export function galleryAngle(s: number) {
  return s < galleryTurn ? start + s / initialRadius : turn + (s - galleryTurn) / outbound;
}
export function galleryPoint(s: number, inward = 0, height = 0): Point {
  const a = galleryAngle(s),
    r = galleryRadius(s) - inward;
  return [
    (s < galleryTurn ? x0 : x1) - r * Math.cos(a),
    galleryY + height,
    (s < galleryTurn ? z0 : z1) - r * Math.sin(a),
  ];
}
export function galleryLocal(x: number, z: number) {
  const first = (x - x1) * Math.sin(turn) - (z - z1) * Math.cos(turn) < 0;
  const ox = first ? x0 : x1,
    oz = first ? z0 : z1;
  const r = first ? initialRadius : outbound;
  const sign = Math.sign(r);
  const angle = Math.atan2((oz - z) * sign, (ox - x) * sign);
  return {
    along: first ? (angle - start) * r : galleryTurn + (angle - turn) * r,
    across: r - sign * Math.hypot(ox - x, oz - z),
  };
}

export const lunarTurn = 0.738;
export const stairFoot: Point = [19, 69, -267];
export const terraceYaw = Math.atan2(750, 1453);
export const stairYaw = terraceYaw - Math.PI;
export const stairLength = 1239.148;
export const stairHead = axisPoint(0, stairLength, 292);
export const arrival = axisPoint(0, stairLength + 41, stairHead[1]);
export function axisPoint(x: number, along: number, y: number = stairFoot[1]): Point {
  const sn = Math.sin(stairYaw),
    cs = Math.cos(stairYaw);
  return [stairFoot[0] + x * cs + along * sn, y, stairFoot[2] - x * sn + along * cs];
}

export const landingDepth = 76.7;
const palaceWidth = 1030;
const [throneX, throneY, throneZ] = axisPoint(
  0,
  stairLength + landingDepth + palaceWidth * (depthScale.throne + 0.07) * 0.5,
  stairHead[1],
);
export const districts = [
  { name: 'Taiwei', x: throneX, y: throneY, z: throneZ, span: palaceWidth, form: 'throne' },
  { name: 'Mingquan', x: 11150, y: 510, z: 2500, span: 1060, form: 'pavilion' },
  { name: 'Cangxing', x: -1850, y: 850, z: -12400, span: 630, form: 'pagoda' },
  { name: 'Yingxiao', x: 990, y: 267, z: 10920, span: 1220, form: 'gate' },
  { name: 'Wangyue', x: -11600, y: 380, z: -2650, span: 1220, form: 'moon' },
] as const;
export const steps = 1440;
export const stepHeight = (stairHead[1] - stairFoot[1]) / steps;
export const prows = 12;
export const flightLength = stairLength / prows;
export const halfLanding = 7.65;
export const stepRun = flightLength - 2 * halfLanding;
export const stairRise = (stairHead[1] - stairFoot[1]) / prows;
export const tread = (stepRun * prows) / steps;
export function stairProgress(d: number) {
  const length = Math.min(stairLength, Math.max(0, d));
  const i = Math.floor(length / flightLength);
  const run = Math.max(0, Math.min(stepRun, length - i * flightLength - halfLanding));
  return i * (steps / prows) + run / tread;
}
export const stairLevel = (d: number) => Math.ceil(stairProgress(d) - 1e-8) * stepHeight;
export function stairPoint(d: number, offset = 0): Point {
  const f = d / stairLength;
  return [
    stairFoot[0] + f * (stairHead[0] - stairFoot[0]) + offset * Math.cos(stairYaw),
    stairFoot[1] + stairLevel(d),
    stairFoot[2] + f * (stairHead[2] - stairFoot[2]) - offset * Math.sin(stairYaw),
  ];
}

export function guestPoint(x: number, y: number, z: number): Point {
  const [a, b, c] = galleryPoint(guest.along, guest.offset);
  const yaw = Math.PI - galleryAngle(guest.along) + guest.yaw;
  return [
    a + x * Math.cos(yaw) + z * Math.sin(yaw),
    b + y,
    c + z * Math.cos(yaw) - x * Math.sin(yaw),
  ];
}

export const arcadeBays = 52;
export const arcadeStart = -154;
export const bayLength = 14;
export const galleryDepth = 33;
export const colonnadeWidth = 7.2;
export const columnRadius = 2.68;
export const columnHeight = 24;
export const spouts = [56, 322, 392, 532, -98];
const springCourt = districts[1];
export const belfryDeck: Point = [
  springCourt.x,
  springCourt.y,
  springCourt.z + springCourt.span * 0.299,
];
export const waterfalls = Array.from({ length: 6 }, (_, i) => {
  const offset = ((i - 2.5) * springCourt.span * 1.05 * 0.842) / 5;
  const scale = 4.96 - Math.abs(i - 2.5) * 0.659;
  const at: Point = [
    springCourt.x + offset,
    springCourt.y - 6.45 * scale,
    springCourt.z + springCourt.span * 0.333,
  ];
  return { at, scale, yaw: 0, gallery: false };
});
export const fountains = [
  ...spouts.map((along) => ({
    at: galleryPoint(along, -0.19, -6.45),
    yaw: -galleryAngle(along) - Math.PI * 0.5,
    scale: 1,
    gallery: true,
  })),
  ...waterfalls,
];
export const bridgeWidth = 41;
export const precinctRadius = 18000;
function ease(low: number, high: number, x: number) {
  const v = Math.max(0, Math.min(1, (x - low) / (high - low)));
  return v * v * (3 - 2 * v);
}

export function cloudDatum(x: number, z: number) {
  const r = Math.hypot(x, z);
  const eastBank = 1 - ease(0, 1, Math.hypot((x - 559) / 1617, (z + 5130) / 1912));
  return (
    -41 +
    389 * eastBank +
    159 * ease(30, 1350, r) +
    115 * ease(1030, 1540, r) +
    421 * ease(6800, 12100, -z) +
    121 * ease(8100, 11600, x)
  );
}

export const courtEave = { throne: 9.13, pavilion: 10 };
export const heightScale = {
  throne: 0.339,
  pavilion: 0.321,
  watch: 0.88,
  gate: 0.458,
  pagoda: 2.14,
  moon: 0.653,
};

export interface Walkway {
  precinct: number;
  from: Point;
  yaw: number;
  extent: number;
  count: number;
  covered: boolean;
}

export const stoneGrade = 0.16;
export function bridgePoint(route: Walkway, along: number, across = 0): Point {
  const [x, y, z] = route.from;
  const cosine = Math.cos(route.yaw),
    sine = Math.sin(route.yaw);
  return [
    x + along * sine + across * cosine,
    y - (route.covered ? 0 : stoneGrade * along),
    z + along * cosine - across * sine,
  ];
}

// The ends of every span meet the edges of the adjoining halls' stone terraces.
function avenues() {
  const routes: Walkway[] = [],
    annexes: Hall[] = [];
  function connect(precinct: number, from: Point, yaw: number, extent: number, covered: boolean) {
    const link = {
      precinct,
      from,
      yaw,
      extent,
      covered,
      count: Math.max(3, Math.round(extent / (covered ? 88 : 98))),
    };
    routes.push(link);
    return bridgePoint(link, extent);
  }
  for (const [precinct, district] of districts.entries()) {
    if (!precinct) continue;
    const { x, y, z, span, form } = district;
    const edge = span * (form === 'gate' ? 0.425 : form === 'pagoda' ? 0.485 : 0.525);
    const tower = span * (form === 'pagoda' ? 0.342 : 0.278);
    for (const side of [-1, 1]) {
      const [tip] = connect(
        precinct,
        [x + side * edge, y, z],
        side * Math.PI * 0.5,
        span * (form === 'moon' ? 0.262 : 0.364),
        true,
      );
      const wing = tip + side * tower * 0.485;
      annexes.push({ precinct, x: wing, y, z, span: tower, yaw: 0, form: 'watch' });
      const launch: Point =
        form === 'gate'
          ? [x + side * 0.3 * span, y, z + 0.145 * span]
          : [wing, y, z + tower * 0.405];
      const [u, v, w] = connect(
        precinct,
        launch,
        0,
        span * (form === 'gate' ? 0.517 : 0.481),
        false,
      );
      const house = span * (form === 'moon' ? 0.272 : 0.347);
      annexes.push({
        precinct,
        x: u,
        y: v,
        z: w + house * (depthScale.pavilion + 0.07) * 0.5,
        span: house,
        yaw: 0,
        form: 'pavilion',
      });
    }
  }
  const west = districts[4],
    c = Math.cos(lunarTurn),
    s = Math.sin(lunarTurn);
  function rotate(u: number, v: number) {
    const x = u - west.x,
      z = v - west.z;
    return [west.x + x * c + z * s, west.z + z * c - x * s] as const;
  }
  for (const h of annexes)
    if (h.precinct === 4) {
      [h.x, h.z] = rotate(h.x, h.z);
      h.yaw += lunarTurn;
    }
  for (const path of routes)
    if (path.precinct === 4) {
      [path.from[0], path.from[2]] = rotate(path.from[0], path.from[2]);
      path.yaw += lunarTurn;
    }
  return { routes, annexes };
}
const { routes, annexes } = avenues();
export { routes };

type Building = [number, number, number, number, Form, number?];
function axialHall(
  x: number,
  z: number,
  y: number,
  width: number,
  kind: Form,
  rotation = 0,
): Building {
  const [u, , v] = axisPoint(x, z, y);
  return [u, y, v, width, kind, stairYaw + rotation];
}

export const waterCourt = {
  half: 136,
  north: -32,
  south: -272,
  canal: -184,
  channel: 44,
  level: stairFoot[1] - 4.18,
  bridges: [-54, -27, 0, 27, 54],
  gate: -78,
  road: -584,
  entrance: -645,
  reception: -766,
} as const;

export const sideWidth = 15.6;
export const rises = 9;
export const riseLength = 24;
export const riseHeight = (galleryY - stairFoot[1]) / rises;
export const wingEdge = waterCourt.half + rises * riseLength;
export const upperLength = 64;
export const sideCourtHalf = 82;
export const pavingHeight = 0.008;
export const wingSpan = 156;
export const wings = [
  { sign: 1, along: arcadeStart - bayLength / 2, mouth: -315, steps: -240 },
  { sign: -1, along: arcadeStart + (arcadeBays - 0.5) * bayLength, mouth: 66, steps: -60 },
] as const;
export type Wing = (typeof wings)[number];
export const wingCenter = (wing: Wing) => (wing.mouth + wing.steps) / 2;
export function canalCrown(t: number) {
  return 1.49 * Math.sin(Math.PI * t) ** 2;
}
export function bridgeDeck(x: number, t: number): Point {
  return axisPoint(
    x,
    waterCourt.canal + (t - 0.5) * waterCourt.channel,
    stairFoot[1] + canalCrown(t),
  );
}
export function linkPoint(wing: Wing, distance: number, side = 0): Point {
  const [x, y, z] = galleryPoint(wing.along, galleryDepth / 2);
  const yaw = linkAngle(wing);
  return [
    x + distance * Math.sin(yaw) + side * Math.cos(yaw),
    y,
    z + distance * Math.cos(yaw) - side * Math.sin(yaw),
  ];
}
export function linkAngle(wing: Wing) {
  return -galleryAngle(wing.along) + (wing.sign < 0 ? Math.PI : 0);
}
export const riseSteps = 60,
  riseTread = 0.34,
  riseLanding = (riseLength - riseSteps * riseTread) / 2;
export function wingStep(wing: Wing, distance: number): Point {
  const d = Math.min(Math.max(distance, 0), riseLength * rises);
  const flights = Math.floor(d / riseLength);
  const risers = Math.min(
    riseSteps,
    Math.max(0, Math.ceil(((d % riseLength) - riseLanding) / riseTread - 1e-8)),
  );
  return axisPoint(
    wing.sign * (waterCourt.half + distance),
    wing.steps,
    stairFoot[1] + (flights + risers / riseSteps) * riseHeight,
  );
}

// The first sky court is laid out from the bridge, leaving its landings and axis open.
const surroundings: Building[] = [
  [-357, 61, -526, 92, 'pavilion', 0.117],
  [44, 121, -1073, 92, 'pavilion', -0.12],
  [141, 151, -1185, 55, 'watch', -0.07],
  ...wings.map((wing) =>
    axialHall(
      wing.sign * (wingEdge + upperLength + (wingSpan * (depthScale.pavilion + 0.07)) / 2),
      wingCenter(wing),
      galleryY,
      wingSpan,
      'pavilion',
      -wing.sign * Math.PI * 0.5,
    ),
  ),
  [-745, 94, 453, 179, 'watch', 0.14],
  axialHall(0, waterCourt.entrance, stairFoot[1], 248, 'gate'),
  axialHall(
    0,
    waterCourt.reception - (216 * (depthScale.pavilion + 0.07)) / 2,
    stairFoot[1],
    216,
    'pavilion',
  ),
  [51, 171, 705, 379, 'throne'],
  [771, 158, 145, 366, 'pavilion', -1.57],
  [-564, 280, 864, 309, 'pavilion'],
  [-1250, 182, 178, 427, 'gate', 0.7],
  [-1892, 165, -647, 356, 'pavilion', 0.38],
  [-1937, 276, -1020, 147, 'watch'],
  [1950, 220, -3870, 612, 'pavilion'],
  [1528, 242, -4104, 142, 'watch'],
  [2438, 178, -4012, 265, 'gate'],
  [598, 596, -5260, 145, 'pagoda', -0.164],
  [311, 611, -5090, 158, 'watch', -0.13],
  [857, 632, -5180, 148, 'watch', -0.109],
];

// Preserve a continuous cloud valley between the two inhabited banks.
export function inCloudValley(x: number, z: number, r: number) {
  return z - r < 0 && Math.abs(x) < -z * 1.12 + r + 120;
}
export function makePlan(): Hall[] {
  const halls: Hall[] = [];
  const add = (precinct: number, [x, y, z, span, form, yaw = 0]: Building) =>
    halls.push({ x, y, z, span, form, yaw, precinct });
  let seed = 4047;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (const [i, center] of districts.entries()) {
    const { x, y, z, span, form } = center;
    const limit = halls.length + (i === 0 ? 168 : 78);
    add(i, [x, y, z, span, form, i === 0 ? terraceYaw : i === 4 ? lunarTurn : 0]);
    if (i === 0) for (const entry of surroundings) add(i, entry);
    else halls.push(...annexes.filter((h) => h.precinct === i));
    // Each ring has its own orientation and datum, with a larger central interval for bridges.
    for (let ring = 1; halls.length < limit && ring <= 14; ring++) {
      const n = 8 + ring * 5;
      const radius = (i === 0 ? 1780 : 1210) + ring * (i === 0 ? 476 : 410);
      const rotation = i * 0.157 + ring * 0.41;
      for (let j = 0; j < n && halls.length < limit; j++) {
        const a = rotation + (2 * Math.PI * (j + 0.1 * random())) / n;
        const r = radius + (random() - 0.5) * 375;
        const u = x + Math.cos(a) * r,
          v = z + Math.sin(a) * r;
        const kind: Form =
          j % 11 === 3
            ? 'pagoda'
            : j % 5 === 1
              ? 'watch'
              : j % 6 === 2
                ? 'gate'
                : j % 7 === 0
                  ? 'throne'
                  : 'pavilion';
        const w =
          (kind === 'pagoda' ? 126 : kind === 'watch' ? 170 : kind === 'throne' ? 446 : 283) *
          (0.68 + 0.68 * random());
        if (i === 0 && (Math.hypot(u, v) < 1300 || inCloudValley(u, v, w))) continue;
        if (Math.hypot(u, v) + w > precinctRadius) continue;
        if (halls.some((h) => Math.hypot(u - h.x, v - h.z) < 0.67 * (w + h.span) + 37)) continue;
        const ridge = 49 * Math.sin(a * 3 + i + ring) + 28 * Math.sin(ring * 2.418 + a);
        const tier = Math.round(
          cloudDatum(u, v) + Math.min(109, w * 0.206) + ridge + (random() - 0.5) * 87,
        );
        add(i, [u, tier, v, w, kind, Math.round(a / (Math.PI / 2)) * (Math.PI / 2) - Math.PI / 2]);
      }
    }
  }
  return halls;
}

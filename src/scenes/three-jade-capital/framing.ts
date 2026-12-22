import { MathUtils } from 'three/webgpu';
import { axisPoint, districts, galleryPoint, type Point } from './layout';

interface Frame {
  eye: Point;
  aim: Point;
  fov: number;
}
interface Shot extends Frame {
  name: string;
  shortcut?: string;
  turn: readonly [yaw: number, pitch: number];
  narrow: Frame;
  margin?: number;
  tall?: boolean;
  rail?: Pick<Frame, 'aim' | 'fov'>;
}

export const shots: readonly Shot[] = [
  {
    name: 'Colonnade',
    turn: [16, 9],
    eye: galleryPoint(1.87, 2.09, 3.13),
    aim: galleryPoint(110.1, -74.22, 11.1),
    fov: 52,
    narrow: { eye: galleryPoint(28.3, 2.56, 3.38), aim: [-9.84, 169.21, -122.1], fov: 74 },
    margin: 5.9,
    tall: true,
  },
  {
    name: 'Ascent',
    turn: [17, 9],
    eye: axisPoint(86, 101, 153),
    aim: axisPoint(133, 501, 209),
    fov: 46.7,
    narrow: { eye: axisPoint(37, 12, 162), aim: axisPoint(95, 437, 113), fov: 88 },
    tall: true,
  },
  {
    name: districts[4].name,
    turn: [21, 12],
    eye: [-10137, 380, -1274],
    aim: [-11728, 607, -2514],
    fov: 46,
    narrow: { eye: [-10137, 380, -1274], aim: [-11600, 599, -2650], fov: 61 },
  },
  {
    name: 'Falls',
    turn: [22, 11],
    eye: [11918, 689, 4169],
    aim: [10877, 444, 2331],
    fov: 45,
    narrow: { eye: [11825, 701, 3946], aim: [11147, 406, 2467], fov: 64 },
  },
  {
    name: 'High court',
    turn: [18, 9],
    eye: axisPoint(310, 531, 547),
    aim: axisPoint(103, 1485, 359),
    fov: 50,
    narrow: { eye: axisPoint(256, 236, 640), aim: axisPoint(64, 1635, 314), fov: 79 },
    margin: 5,
    tall: true,
  },
  {
    name: 'Gallery',
    turn: [17, 10],
    eye: galleryPoint(-111.81, 3.56, 2.19),
    aim: galleryPoint(45.48, -116.44, 7.25),
    fov: 60,
    narrow: { eye: galleryPoint(-111.81, 3.39, 2.19), aim: galleryPoint(59, -2, 5.1), fov: 52 },
    rail: { aim: galleryPoint(61, -103, 4.9), fov: 62 },
  },
  {
    name: districts[2].name,
    turn: [16, 10],
    eye: [-258, 1549, -10583],
    aim: [-1400, 1303, -12614],
    fov: 52,
    narrow: { eye: [-456, 1545, -10967], aim: [-1726, 1295, -12514], fov: 56 },
  },
  {
    name: districts[3].name,
    turn: [18, 10],
    eye: [2663, 415, 12709],
    aim: [794, 473, 10679],
    fov: 49,
    narrow: { eye: [1798, 489, 12910], aim: [920, 445, 10976], fov: 58 },
  },
  {
    name: 'South court',
    turn: [21, 10],
    eye: axisPoint(-740, -629, 354),
    aim: axisPoint(14, 329, 259),
    fov: 48,
    narrow: { eye: axisPoint(-443, -921, 469), aim: axisPoint(0, 379, 301), fov: 61 },
    margin: 2.5,
    tall: true,
  },
  {
    name: 'Cloud sea',
    turn: [24, 13],
    eye: axisPoint(-363, -1217, 841),
    aim: axisPoint(152, 413, 236),
    fov: 46,
    narrow: { eye: axisPoint(-13, -1074, 1009), aim: axisPoint(250, 638, 241), fov: 69 },
    tall: true,
  },
  {
    name: 'Pine terrace',
    shortcut: 'P',
    turn: [13, 7],
    eye: axisPoint(385, -240, 162.95),
    aim: axisPoint(308, 1324, 344),
    fov: 35.63,
    narrow: { eye: axisPoint(388.04, -228.39, 164.29), aim: axisPoint(188, 1324, 520), fov: 67 },
    margin: 4.45,
    tall: true,
  },
];

export const shotKey = (i: number) => shots[i]!.shortcut ?? String((i + 1) % 10);

export function frameView(index: number, aspect: number) {
  const desktop = shots[index - 1];
  if (!desktop) return;
  // A narrow gallery view follows the colonnade. Cut to the outer rail
  // when the whole sweep of Taiwei's eaves fits beside it.
  const phone =
    desktop.rail && aspect > 1.3 ? { eye: desktop.eye, ...desktop.rail } : desktop.narrow;
  const t = 1 - MathUtils.smoothstep(aspect, desktop.rail ? 1.3 : 0.554, 1.62);
  const margin = (desktop.margin ?? 0) * (1 - MathUtils.smoothstep(aspect, 1.48, 1.758));
  if (!t && !margin) return desktop;
  const extra = desktop.tall ? 13.2 * (1 - MathUtils.smoothstep(aspect, 0.355, 0.482)) : 0;
  const mix = (x: number, y: number) => x + (y - x) * t;
  const point = (a: Point, b: Point): Point => [mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2])];
  return {
    eye: point(desktop.eye, phone.eye),
    aim: point(desktop.aim, phone.aim),
    fov: mix(desktop.fov + margin, phone.fov + extra),
  };
}

import {
  axisPoint,
  galleryY,
  type Point,
  sideCourtHalf,
  terraceYaw,
  upperLength,
  wingCenter,
  wingEdge,
  wings,
} from './layout';

interface PineSite {
  foot: Point;
  yaw: number;
  scale: number;
  mist: [number, number, number, number];
}

const terrace = axisPoint(
  wingEdge + upperLength - 2.3,
  wingCenter(wings[0]) + sideCourtHalf + 28.5,
  galleryY - 6,
);

export const pineSites: readonly PineSite[] = [
  {
    foot: terrace,
    yaw: terraceYaw - 0.393,
    scale: 2.62,
    mist: [5.02, -12.65, 8.39, 7.9],
  },
  {
    foot: [-10320, 346, -1532],
    yaw: Math.PI * 1.5 - 0.548,
    scale: 1.93,
    mist: [6, -19, 10, 12.6],
  },
];

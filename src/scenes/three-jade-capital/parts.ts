import { gateSpan } from './gate-span';
import { belfry } from './belfry';
import { highLanding } from './landing';
import { forecourt } from './forecourt';
import { stoneBridge, sideStairs, riverGate } from './canal';
import { courtGate, cornerTower, cloisterBay } from './gates';
import { crossing, galleryGate } from './waystations';
import { stairPier, stairUnit, threshold } from './causeway';
import { galleryBay, standardGeometry } from './gallery';
import { hallGeometry } from './halls';
import { galleryRadius, galleryTurn, type Form } from './layout';
import type { Detail } from './roofs';
import { walkwayGeometry } from './walkways';

export const forms: Form[] = ['pavilion', 'throne', 'pagoda', 'watch', 'gate', 'moon'];
export type Part = Form | keyof typeof street;
const street = {
  belfry,
  gateSpan,
  crossing,
  galleryGate,
  forecourt,
  courtGate,
  cornerTower,
  cloister: cloisterBay,
  stoneBridge,
  riverGate,
  sideStairs,
  arcade: (d: Detail) => galleryBay(d, galleryRadius(0)),
  curve: (d: Detail) => galleryBay(d, galleryRadius(galleryTurn)),
  covered: (d: Detail) => walkwayGeometry(true, d),
  skywalk: (d: Detail) => walkwayGeometry(false, d),
  standard: standardGeometry,
  stair: stairUnit,
  pier: stairPier,
  entry: threshold,
  arrival: highLanding,
};

export function part(name: Part, detail: Detail) {
  return name in street
    ? street[name as keyof typeof street](detail)
    : hallGeometry(name as Form, detail);
}

export const parts: Part[] = [...forms, ...(Object.keys(street) as (keyof typeof street)[])];

export function levelsFor(name: Part): readonly Detail[] {
  if (name === 'watch' || name === 'skywalk' || name === 'crossing') return [0, 1];
  return name === 'gateSpan' || name === 'arrival' || name === 'entry' || name === 'forecourt'
    ? [2]
    : [0, 1, 2];
}

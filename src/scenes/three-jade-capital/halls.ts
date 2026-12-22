import { greatDoors, throneRoom } from './chambers';
import { observatory } from './observatory';
import { lintel, tablet } from './insignia';
import { moonGate } from './moon';
import { courtEave, depthScale, type Form } from './layout';
import { Masonry, surface as s } from './masonry';
import { type Detail, roof } from './roofs';

import { plinth } from './vaults';

import { colonnade } from './portico';

function court(b: Masonry, throne: boolean, level: Detail) {
  const depth = 100 * (throne ? depthScale.throne : depthScale.pavilion);
  plinth(b, 105, depth + 7, level, throne);
  const low = throne ? courtEave.throne : courtEave.pavilion;
  const upper = throne ? 17.27 : 18.49;
  colonnade(b, 87, depth * 0.79, 0, low, 11, level, false, throne ? 4.73 : 0, throne);
  roof(b, 100, depth, low, throne ? 4.62 : 6.9, level, false, throne ? s.amber : s.peacock);
  colonnade(b, 77, depth * 0.62, low + 0.669, upper - low - 0.669, 11, level, true, 0, throne);
  roof(
    b,
    90,
    depth * 0.784,
    upper,
    throne ? 10.92 : 11.54,
    level,
    throne,
    throne ? s.amber : s.peacock,
  );
  if (throne) throneRoom(b, level);
  if (level && throne) {
    for (const sign of [-1, 1]) {
      const d = depth * 0.5 * sign;
      b.place(0, 0, d, sign < 0 ? Math.PI : 0, () => {
        colonnade(b, 16.69, 6.22, 0, 8.16, 3, level, false, 4.674);
        const back = -depth * 0.148;
        tablet(b, 13.384, back, 1.735, level);
        for (const k of [-1, 1]) {
          b.block(0, 13.42 + k * 2.81, back - 2.64, 6.127, 0.418, 4.769, s.wood);
          b.block(0, 13.37 + k * 2.628, back - 1.279, 5.614, 0.134, 2.21, s.gilt);
          b.block(k * 1.983, 13.451, back - 0.656, 0.385, 6.742, 0.672, s.bronze);
          b.sweep(
            [
              [k * 1.946, 11.13, back - 0.663],
              [k * 2.119, 11.581, back - 2.342],
              [k * 2.251, 13.135, back - 3.089],
            ],
            [0.147, 0.248, 0.126],
            s.leaf,
            7,
          );
        }
        roof(b, 21.5, 10.07, 8.16, 2.61, level, false, s.amber);
        greatDoors(b, sign < 0 ? 1 : level);
      });
    }
  }
}

function portal(b: Masonry, detail: Detail) {
  for (const k of [-1, 1]) {
    b.place(k * 30, 0, 0, 0, () => {
      plinth(b, 25, 29, detail);
      colonnade(b, 21.4, 21.4, 0, 26, 3, detail, false, 'cross');
    });
  }
  b.block(0, 23.93, 0, 82, 4.2, 19, s.cinnabar);
  b.block(0, 22, 0, 87, 1.28, 20, s.leaf);
  lintel(b, detail);
  roof(b, 100, 35.5, 26, 7, detail);
  colonnade(b, 65, 17, 28, 6, 9, detail);
  roof(b, 75, 29, 34, 10.4, detail);
}

function watchtower(b: Masonry, detail: Detail) {
  plinth(b, 97, 81, detail);
  const stories = 3;
  const interval = 19;
  for (let i = 0; i < stories; i++) {
    const w = 100 - i * 9;
    const y = i * interval;
    const depth = 0.844 * w;
    const h = i === 0 ? 23 : interval * 1.17;
    colonnade(b, w * 0.77, depth * 0.77, y, h, 7, detail);
    roof(b, w, depth, y + h, i === stories - 1 ? 21 : w * 0.164, detail);
    if (detail) b.block(0, y + h * 0.122, 0, w * 0.85, h * 0.08, depth * 0.85, s.jade);
  }
}

export function hallGeometry(form: Form, level: Detail) {
  const b = new Masonry();
  if (form === 'throne' || form === 'pavilion') court(b, form === 'throne', level);
  else if (form === 'gate') portal(b, level);
  else if (form === 'moon') moonGate(b, level);
  else if (form === 'pagoda') observatory(b, level);
  else watchtower(b, level);
  return b.finish();
}

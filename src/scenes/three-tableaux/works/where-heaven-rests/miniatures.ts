import type * as THREE from 'three/webgpu';
import { fallingLeaves, nearestLeaf, visitor, type Dab, type Pigment } from './little-stage';
import { windfall } from './windfall';
import { butterfly, meadow, meadowButterfly } from './wings';
import type { WingSide } from '../../splats/wings';
import { daisies, flowerBase } from './grove';
import { windWidth } from './wind';
import { movingDabs } from '../../splats/dabs';

export function miniatures(material: THREE.NodeMaterial, points: Uint32Array) {
  const { mesh, draw } = movingDabs(material, 8192);
  const visitorDabs: Pigment[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const xy = points[i]!,
      rgba = points[i + 1]!;
    visitorDabs.push({
      x: (xy & 65535) + 0.5,
      y: (xy >>> 16) + 0.5,
      color: ((rgba & 255) << 16) | (rgba & 65280) | ((rgba >> 16) & 255),
    });
  }

  const daisy = daisies.findIndex(([x, y]) => x === 840 && y === 979);
  const order: WingSide[] = [];
  function pose(time: number, wind: Float32Array, row: number, stamp: Dab) {
    const t = time + row / 12;

    windfall(t, stamp, time);
    fallingLeaves(t, stamp);
    const { finger } = visitor(t, visitorDabs, stamp);
    const f = (row * windWidth + flowerBase + daisy) * 4;
    const site = { x: 840 + wind[f]!, y: 979 + wind[f + 1]! };
    // The two poses must agree on brush identity even when the nearer wing changes.
    order[0] = butterfly(t, finger, site, false, stamp, row ? order[0] : undefined);
    for (let j = 0; j < meadow.length; j++) {
      order[j + 1] = meadowButterfly(t, meadow[j]!, stamp, row ? order[j + 1] : undefined);
    }
    const hero = meadow.length + 1;
    order[hero] = butterfly(t, finger, site, true, stamp, row ? order[hero] : undefined);
  }
  function update(t: number, view: number, wind: Float32Array) {
    const landing = nearestLeaf(t);
    const i = (3 * windWidth - 1) * 4;
    if (landing) wind.set([landing.x, landing.y, landing.at, landing.strength], i);
    else wind.fill(0, i);

    draw(view, (stamp, row) => pose(t, wind, row, stamp));
  }
  return { mesh, update };
}

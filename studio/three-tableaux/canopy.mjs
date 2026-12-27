import { Medium } from '../../src/scenes/three-tableaux/splats/relief.ts';
import {
  crowns,
  daisies,
  flowerBase,
} from '../../src/scenes/three-tableaux/works/where-heaven-rests/grove.ts';

// Grow each influence from its crown with a soft elliptical prior. The last
// few pixels of a join follow the colour and light of the existing strokes.
export function assignBranches(rel, medium, strength, rgb) {
  const w = 1024,
    n = w * w;
  const groups = new Uint8Array(n);
  const cost = new Float32Array(n).fill(1.43);
  const reach = new Float32Array(n);
  const saturate = (x) => Math.min(1, Math.max(0, x));
  const visit = (cx, cy, rx, ry, fn) => {
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(w - 1, cy + ry); y++)
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(w - 1, cx + rx); x++)
        fn(y * w + x, x, y);
  };
  for (const [key, [cx, cy, rx, ry, bx, by]] of crowns.entries()) {
    const length = Math.hypot(bx - cx, by - cy);
    const trunkX = (cx - bx) / length,
      trunkY = (cy - by) / length;
    visit(cx, cy, rx * 1.24, ry * 1.24, (i, x, y) => {
      if (medium[i] !== Medium.foliage || rel[i] < 32 || y > 748) return;
      const h = (x - cx) / rx,
        v = (y - cy) / ry;
      const g = rgb[i * 3 + 1];
      const r =
        h * h +
        v * v +
        0.055 * Math.sin(0.22 * x + 0.075 * y + key) +
        0.033 * Math.sin(0.33 * y + 2 * h + key * 0.4) +
        0.041 * (g / 128 - 0.5);
      if (r > cost[i]) return;
      const progress = ((x - bx) * trunkX + (y - by) * trunkY) / length;
      const lateral = Math.abs((y - by) * trunkX - (x - bx) * trunkY);
      const thin = saturate(lateral / (rx * 0.86));
      const bend = saturate(0.76 * progress + thin * 0.34);
      const bark =
        progress < 0.62 &&
        (g < 33 || (rgb[i * 3] > g + 8 && rgb[i * 3 + 2] > g - 32)) &&
        lateral < Math.max(3, 0.14 * rx);
      cost[i] = r;
      groups[i] = key + 1;
      reach[i] = bend * (0.48 + 0.52 * bend) * (bark ? 0.1 : 1);
    });
  }
  for (let i = 0; i < n; i++) {
    if (medium[i] !== Medium.foliage && medium[i] !== Medium.flower) continue;
    const y = i >> 10,
      x = i % w;
    if (groups[i] !== 0) {
      const flex = reach[i];
      strength[i] = Math.min(1, flex * (0.12 + 1.14 * strength[i]));
      // Thin stone columns and tree trunks have no independent wind response.
      if (
        strength[i] < 0.046 ||
        x < 47 ||
        (x > 864 && y < 524 && rgb[i * 3 + 1] < rgb[i * 3] - 1) ||
        (x >= 95 && x <= 118 && y > 270 && y < 630 && rgb[i * 3] < rgb[i * 3 + 1] + 21)
      )
        strength[i] = 0;
    } else if (y > 676) {
      groups[i] = 48;
      if (medium[i] === Medium.flower && rgb[i * 3] > rgb[i * 3 + 1] + 35) groups[i] = 49;
      strength[i] *= medium[i] === Medium.flower ? 0.92 : 0.67;
    } else {
      strength[i] = 0;
    }
    if (strength[i] < 0.03) {
      medium[i] = Medium.still;
      groups[i] = 0;
      strength[i] = 0;
    }
  }
  for (const [k, [cx, cy]] of daisies.entries()) {
    const rx = 10.5 + (cy - 907) * 0.052;
    visit(cx, cy, rx, rx * 2.2, (i, x, y) => {
      if (medium[i] === Medium.water || medium[i] === Medium.pad || medium[i] === Medium.subject)
        return;
      const petal = rgb[i * 3] > 144 && rgb[i * 3 + 1] > 92 && rgb[i * 3] > rgb[i * 3 + 2] + 13;
      const stem = y > cy && Math.abs(x - cx - 0.09 * (y - cy)) < 2.6;
      const weight = ((x - cx) / rx) ** 2 + (((y - cy) * 1.55) / rx) ** 2;
      if ((weight > cost[i] && !stem) || (!petal && !stem)) return;
      if (!petal && groups[i] >= flowerBase) return;
      cost[i] = weight;
      groups[i] = flowerBase + k;
      medium[i] = Medium.flower;
      strength[i] = petal && weight < 1.36 ? 0.97 : 0.87 * saturate(1 - (y - cy) / (rx * 2.1)) ** 2;
    });
  }
  return groups;
}

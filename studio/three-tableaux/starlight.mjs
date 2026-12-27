import { Medium, groupMask } from '../../src/scenes/three-tableaux/splats/relief.ts';
import { side } from './source.mjs';

// The plate's paper grain contains many bright flecks. Only isolated maxima
// surrounded by open sky get a phase, shared by the whole painted highlight.
export function markStars(rgb, depth, medium, strength, groups) {
  const luma = (i) => rgb[3 * i] * 0.3 + rgb[3 * i + 1] * 0.6 + rgb[3 * i + 2] * 0.1;
  const sky = (i) => depth[i] === 1 && medium[i] === Medium.still;
  const stars = [];
  for (let y = 16; y < side - 16; y++) {
    pixel: for (let x = 16; x < side - 16; x++) {
      const i = y * side + x;
      if (!sky(i) || Math.hypot(x - 512, y - 240) < 24) continue;
      const peak = luma(i);
      if (peak < 171) continue;
      let space = 0,
        area = 0;
      for (let v = -5; v <= 5; v++) {
        for (let u = -5; u <= 5; u++) {
          const j = i + u + v * side;
          const light = luma(j);
          if (light > peak || (light === peak && j < i)) continue pixel;
          if (sky(j)) space++;
          if (light > 128) area++;
        }
      }
      if (space >= 113) stars.push({ x, y, area, peak });
    }
  }
  stars.sort((a, b) => b.peak - a.peak);
  for (const [index, { x, y, area, peak }] of stars.entries()) {
    const radius = Math.min(16, 1.65 + Math.sqrt(area) * 1.28);
    const margin = Math.ceil(radius);
    for (let v = -margin; v <= margin; v++) {
      for (let u = -margin; u <= margin; u++) {
        const j = (y + v) * side + x + u;
        if (!sky(j)) continue;
        const distance = Math.hypot(u, v) / radius;
        if (distance >= 1) continue;
        const light = Math.max(0, (luma(j) - 40) / (peak - 40));
        const falloff = 1 - distance * distance * (3 - 2 * distance);
        const weight = ((0.28 + 0.72 * light) * falloff * peak) / 255;
        if (weight <= Math.max(strength[j], 0.02)) continue;
        strength[j] = weight;
        groups[j] = 1 + (index % (groupMask - 1));
      }
    }
  }
}

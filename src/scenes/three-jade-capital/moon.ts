import { Masonry, surface as s } from './masonry';
import { colonnade } from './portico';
import { roof, type Detail } from './roofs';
import { plinth } from './vaults';

const moonRadius = 17.85;
const moonCenter = 21.3;
const moonWall = 8.78;
const orbit = 2 * Math.PI;

function roundels(b: Masonry, detail: Detail) {
  const count = detail === 2 ? 48 : 24;
  for (let i = 0; i < 24; i++) {
    const angle = (orbit * i) / 24;
    const c = Math.cos(angle),
      sA = Math.sin(angle);
    function boss(
      outer: number,
      inner: number,
      base: number,
      rise: number,
      finish: number,
      petals = 0,
    ) {
      b.sheet(
        count,
        petals ? 5 : 2,
        finish,
        (u, v) => {
          const a = u * orbit;
          const lobe = Math.cos(8 * a);
          const size = (outer + (inner - outer) * v) * (1 + petals * lobe);
          const relief = Math.sin(v * Math.PI) * (petals ? 0.072 + 0.046 * lobe : 0.037);
          const r = moonRadius - base - (rise - base) * v - relief;
          const x = size * Math.cos(a);
          return [r * c - x * sA, moonCenter + r * sA + x * c, -size * Math.sin(a)];
        },
        1.11,
        1,
        1,
      );
    }
    boss(0.878, 0.792, -0.063, 0.141, s.bronze);
    boss(0.792, 0.726, 0.141, 0.144, s.edge);
    boss(0.726, 0.02, 0.144, 0.072, s.azurite);
    boss(0.571, 0.151, 0.133, 0.286, s.leaf, 0.169);
    boss(0.191, 0.002, 0.227, 0.377, s.edge);
  }
}

function reveal(b: Masonry, detail: Detail) {
  const n = [40, 96, 192][detail]!;
  const r = moonRadius;
  const h = moonCenter;
  const d = moonWall;
  b.sheet(
    n,
    detail === 2 ? 20 : 5,
    s.jade,
    (u, v) => [Math.cos(orbit * u) * r, h + Math.sin(orbit * u) * r, (v * 2 - 1) * d],
    (u) => 0.743 - 0.237 * Math.sin(orbit * u),
    orbit * r,
    d * 2,
    true,
  );
  if (detail) roundels(b, detail);
  for (const face of [-1, 1]) {
    const cornice = (
      inner: number,
      outer: number,
      z: number,
      toZ: number,
      finish: number,
      shade = 1,
    ) => {
      b.sheet(
        n,
        1,
        finish,
        (u, v) => {
          const angle = orbit * u;
          const radius = inner + (outer - inner) * v;
          return [
            radius * Math.cos(angle),
            h + radius * Math.sin(angle),
            (z + (toZ - z) * v) * face,
          ];
        },
        shade,
        orbit * 0.5 * (inner + outer),
        Math.hypot(outer - inner, z - toZ),
        face === 1,
      );
    };
    b.sheet(
      n,
      1,
      s.jade,
      (u, v) => {
        const angle = orbit * u,
          c = Math.cos(angle),
          sn = Math.sin(angle);
        const radius = r + v * (h / Math.max(Math.abs(c), Math.abs(sn)) - r);
        return [radius * c, h + radius * sn, d * face];
      },
      (_u, v) => 0.796 + 0.216 * v,
      h * 3,
      h * 0.75,
      face === 1,
    );
    cornice(r - 0.1, r + 0.424, d - 0.21, d + 0.62, s.leaf);
    cornice(r + 0.424, r + 2.072, d + 0.62, d + 0.581, s.enamel, 1.31);
    cornice(r + 2.072, r + 2.449, d + 0.581, d + 0.823, s.edge);
    cornice(r + 2.449, r + 2.73, d + 0.823, d - 0.018, s.bronze);
    if (!detail) continue;
    cornice(r + 0.374, r + 0.613, d + 0.696, d + 0.713, s.edge);
    cornice(r + 1.843, r + 2.08, d + 0.693, d + 0.713, s.leaf);
    cornice(r - 0.097, r - 0.099, d - 1.396, d - 0.201, s.gilt, 0.786);
    cornice(r + 0.013, r - 0.098, d - 1.448, d - 1.395, s.edge);
    for (const band of [d * 0.774, d * 0.398]) {
      cornice(r + 0.018, r - 0.19, band - 1.927, band - 1.79, s.bronze);
      cornice(r - 0.19, r - 0.211, band - 1.79, band - 1.69, s.edge);
      cornice(r - 0.211, r - 0.103, band - 1.69, band - 1.634, s.leaf);
      cornice(r - 0.103, r - 0.103, band - 1.634, band - 0.263, s.enamel, 1.035);
      cornice(r - 0.103, r - 0.193, band - 0.263, band - 0.176, s.bronze);
      cornice(r - 0.193, r - 0.19, band - 0.176, band - 0.087, s.edge);
      cornice(r - 0.19, r + 0.013, band - 0.087, band, s.leaf);
    }
    const petals = 48;
    for (let i = 0; i < petals; i++) {
      const a = (orbit * i) / petals;
      const x = (r + 1.25) * Math.cos(a),
        y = h + (r + 1.25) * Math.sin(a);
      const star = i % 6 === 0;
      const count = star ? 24 : 8;
      const size = star ? 1.113 : 0.494;
      b.sheet(
        count,
        3,
        s.leaf,
        (u, v) => {
          const t = orbit * u;
          const distance = size * (0.79 + 0.19 * Math.cos(t * (star ? 8 : 4))) * (1 - v);
          return [
            x + distance * Math.cos(t),
            y + distance * Math.sin(t),
            face * (d + 0.558 + 0.425 * Math.sin(v * 1.57)),
          ];
        },
        1.24,
        1,
        1,
        face === -1,
      );
      if (detail < 2 || !star) continue;
      b.sheet(
        40,
        1,
        s.gilt,
        (u, v) => {
          const t = orbit * u;
          const distance = 1.067 - 0.183 * v;
          return [
            x + distance * Math.cos(t),
            y + distance * Math.sin(t),
            face * (d + 0.68 + 0.025 * v),
          ];
        },
        1.42,
        orbit,
        1,
        face === -1,
      );
    }
  }
}

export function moonGate(b: Masonry, detail: Detail) {
  plinth(b, 105, 44, detail);
  b.block(0, 0.837, 0, 95, 1.674, 23, s.crane);
  b.block(0, 1.704, 0, 93, 0.387, 23.39, s.alabaster);
  reveal(b, detail);
  if (detail)
    for (const face of [0, Math.PI]) {
      b.place(0, moonCenter, 0, face, () => {
        for (const k of [-1, 1])
          for (const up of [-1, 1]) {
            const mx = k * 17.17,
              my = up * 15.82;
            b.block(mx, my, moonWall + 0.038, 5.382, 5.15, 0.116, s.crane);
            for (const offset of [-1, 1]) {
              b.block(mx + offset * 2.73, my, moonWall + 0.11, 0.193, 5.57, 0.217, s.alabaster);
              b.block(mx, my + offset * 2.67, moonWall + 0.105, 5.59, 0.18, 0.217, s.alabaster);
            }
          }
      });
    }
  for (const k of [-1, 1]) {
    b.block(k * 31.03, 21.27, 0, 19.5, 42.54, moonWall * 2, s.jade);
    b.place(k * 33.27, 0, 0, 0, () => {
      colonnade(b, 21.46, 22.6, 1.872, 25.3, 3, detail);
      roof(b, 29, 31, 27.172, 6.9, detail);
      colonnade(b, 17.08, 20.9, 29.26, 8.917, 3, detail, true);
      roof(b, 25, 27.43, 38.177, 6.52, detail);
    });
  }
  b.block(0, 41.875, 0, 87.5, 2.74, 19.71, s.cinnabar);
  b.block(0, 40.682, 0, 89.1, 0.74, 20.35, s.gilt);
  b.block(0, 42.359, 0, 88.4, 2, 20.3, s.enamel, 1.31);
  roof(b, 100, 37.7, 43.36, 7.79, detail);
  colonnade(b, 40.36, 19.72, 46.43, 8.41, 7, detail, true);
  roof(b, 55, 28.14, 54.84, 8.25, detail);
}

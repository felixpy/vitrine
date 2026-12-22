import { CatmullRomCurve3, Vector3 } from 'three/webgpu';
import { seal } from './insignia';
import type { Point } from './layout';
import { Masonry, surface as s } from './masonry';
import type { Detail } from './roofs';

type Profile = [number, number, number];
type Brush = [number, number, number, number];

function line(path: Point[]) {
  return new CatmullRomCurve3(
    path.map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    'catmullrom',
    0.37,
  );
}

function stroke(b: Masonry, path: Brush[], paint: number, segments: number, bilateral = false) {
  const [, height, , diameter] = path[0]!;
  const root = shell.getPoint(Math.min(1, (height - 0.229) / 2.164));
  const start = path[0]!;
  const anchor: Brush = [
    root.x + 0.17 * (start[0] - root.x),
    height - 0.129,
    0.116 * start[2],
    0.649 * diameter,
  ];
  const knots = [anchor, ...path];
  const curve = line(knots.map(([x, y, z]) => [x, y, z]));
  const thickness = line(knots.map(([, , , r], i) => [r, i, 0]));
  const binormal = new Vector3(),
    normal = new Vector3();
  const tau = Math.PI * 2;
  for (const sign of bilateral ? [-1, 1] : [1]) {
    let p = new Vector3();
    const offset = new Vector3();
    let r = 0;
    b.sheet(
      24,
      segments + 6,
      paint,
      (u, v) => {
        if (u === 0) {
          const axis = curve.getTangent(v);
          normal.set(axis.y, -axis.x, 0).normalize();
          binormal.crossVectors(axis, normal).normalize();
          p = curve.getPoint(v);
          r = v === 1 ? 0 : thickness.getPoint(v).x;
        }
        const a = u * tau;
        const flute = Math.cos(a * 6 + 1.2 * v);
        const width = r * (0.762 + 0.134 * flute);
        offset
          .copy(p)
          .addScaledVector(normal, width * Math.cos(a))
          .addScaledVector(binormal, width * 0.74 * Math.sin(a));
        return [offset.x, offset.y, offset.z * sign];
      },
      (u, v) => 1.38 + 0.425 * Math.cos(tau * u * 6 + 1.2 * v) + 0.115 * v,
      2,
      3,
      sign < 0,
    );
  }
}

// A tapered shell in cross sections. The scales and flutes follow the same surface.
const sections: Profile[] = [
  [0.051, 0.519, 0.367],
  [0.058, 0.58, 0.434],
  [0.111, 0.618, 0.407],
  [0.233, 0.574, 0.389],
  [0.288, 0.513, 0.372],
  [0.284, 0.471, 0.302],
  [0.191, 0.419, 0.253],
  [0.021, 0.343, 0.196],
  [-0.151, 0.266, 0.148],
  [-0.313, 0.148, 0.087],
  [-0.336, 0.003, 0.002],
];
const shell = line(sections);
function coat(angle: number, v: number, out = 0): Point {
  const { x, y: radius, z: depth } = shell.getPoint(v);
  return [x + (radius + out) * Math.sin(angle), 0.229 + v * 2.164, (depth + out) * Math.cos(angle)];
}
function scales(b: Masonry) {
  for (const k of [-1, 1])
    for (let row = 0; row < 8; row++) {
      for (let j = -2; j < 3; j++) {
        const mid = (j + (row % 2 ? 0.25 : -0.25)) * 0.39;
        b.sheet(
          6,
          3,
          s.leaf,
          (u, v) => {
            const a = (u - 0.5) * Math.PI;
            const arc = 0.032 * Math.cos(a);
            const h = 0.154 + 0.073 * row + arc + 0.039 * v;
            const [x, y, z] = coat(
              mid + a * 0.151,
              h,
              -0.019 + 0.069 * Math.sin(v * Math.PI) * Math.cos(a),
            );
            return [x, y, k * z];
          },
          1.126,
          1,
          1,
          k < 0,
        );
      }
    }
}
function relief(b: Masonry) {
  scales(b);
  for (const k of [-1, 1]) {
    stroke(
      b,
      [
        [-0.416, 0.671, 0.073 * k, 0.143],
        [-0.643, 0.763, 0.214 * k, 0.132],
        [-0.843, 0.682, 0.228 * k, 0.096],
        [-0.82, 0.531, 0.214 * k, 0.064],
        [-0.718, 0.572, 0.227 * k, 0.024],
      ],
      s.leaf,
      12,
    );
    stroke(
      b,
      [
        [-0.114, 0.96, 0.278 * k, 0.098],
        [-0.372, 1.096, 0.247 * k, 0.106],
        [-0.58, 1.11, 0.158 * k, 0.064],
        [-0.714, 1.239, 0.171 * k, 0.008],
      ],
      s.edge,
      11,
    );
    stroke(
      b,
      [
        [0.051, 1.73, 0.157 * k, 0.129],
        [0.013, 1.868, 0.246 * k, 0.108],
        [0.171, 2.018, 0.304 * k, 0.119],
        [0.183, 2.233, 0.204 * k, 0.059],
        [0.103, 2.309, 0.11 * k, 0.004],
      ],
      s.leaf,
      12,
    );
  }
  stroke(
    b,
    [
      [0.327, 1.642, 0.147, 0.134],
      [0.448, 1.794, 0.141, 0.133],
      [0.56, 1.942, 0.138, 0.124],
      [0.573, 2.094, 0.098, 0.094],
      [0.528, 2.194, 0.078, 0.045],
      [0.437, 2.228, 0.058, 0.001],
    ],
    s.edge,
    14,
    true,
  );
  stroke(
    b,
    [
      [-0.176, 1.995, 0.014, 0.153],
      [-0.42, 2.049, 0, 0.156],
      [-0.653, 2.144, 0, 0.128],
      [-0.718, 2.346, 0, 0.089],
      [-0.639, 2.518, 0, 0.014],
    ],
    s.leaf,
    14,
  );
  stroke(
    b,
    [
      [-0.034, 2.076, 0.063, 0.186],
      [-0.162, 2.309, 0.036, 0.126],
      [-0.136, 2.541, 0, 0.105],
      [-0.017, 2.718, 0.021, 0.081],
      [-0.046, 2.843, 0, 0.005],
    ],
    s.bronze,
    15,
  );
  stroke(
    b,
    [
      [-0.039, 2.064, 0.137, 0.091],
      [-0.341, 2.215, 0.152, 0.075],
      [-0.401, 2.395, 0.047, 0.049],
      [-0.348, 2.545, 0, 0.004],
    ],
    s.edge,
    11,
    true,
  );
  for (const k of [-1, 1]) {
    for (const i of [0, 1]) {
      b.sheet(
        9,
        37,
        i ? s.edge : s.bronze,
        (u, v) => {
          const amp = Math.sin(Math.PI * v);
          const h = 0.18 + 0.724 * v;
          const t = -1.068 + 0.412 * Math.sin(v * 5.977) + 0.162 * i + (u - 0.5) * 0.339 * amp;
          const [x, y, z] = coat(t, h, -0.026 + (0.108 + 0.019 * i) * Math.sin(Math.PI * u) * amp);
          return [x, y, k * z];
        },
        1.57,
        1,
        4,
        k < 0,
      );
    }
  }
  stroke(
    b,
    [
      [0.549, 0.469, 0.137, 0.118],
      [0.917, 0.532, 0.06, 0.092],
      [1.184, 0.331, 0.018, 0.089],
      [1.243, 0.137, 0.021, 0.023],
      [1.373, 0.053, 0.02, 0.001],
    ],
    s.leaf,
    12,
    true,
  );
  stroke(
    b,
    [
      [0.382, 0.631, 0.312, 0.067],
      [0.579, 0.691, 0.243, 0.077],
      [0.728, 0.808, 0.195, 0.059],
      [0.941, 0.816, 0.109, 0.048],
      [1.047, 0.931, 0.056, 0.005],
    ],
    s.edge,
    13,
    true,
  );
  stroke(
    b,
    [
      [-0.242, 1.283, 0.113, 0.129],
      [-0.464, 1.418, 0.123, 0.097],
      [-0.565, 1.602, 0.143, 0.074],
      [-0.501, 1.717, 0.093, 0.056],
      [-0.399, 1.681, 0.091, 0.003],
    ],
    s.leaf,
    12,
    true,
  );
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    const [x, y] = coat(1.184, 0.185 + 0.57 * t);
    const sweep = 0.424 - 0.152 * t;
    stroke(
      b,
      [
        [x - 0.118, y - 0.071, 0.053, 0.128],
        [x + sweep * 0.561, y + 0.083, 0.067, 0.079],
        [x + sweep * 0.872, y + 0.276, 0.064, 0.057],
        [x + sweep, y + 0.41, 0.011, 0.004],
      ],
      i % 2 === 0 ? s.leaf : s.bronze,
      7,
    );
  }
}

function chiwen(b: Masonry, detail: Detail) {
  const fine = detail === 2;
  b.block(0, 0.102, 0, 1.268, 0.489, 0.825, s.gilt, 1.433);
  b.block(0.018, 0.344, 0, 1.327, 0.083, 0.872, s.edge, 1.629);
  b.block(0.04, -0.123, 0, 1.401, 0.109, 0.906, s.bronze, 1.33);
  b.sheet(fine ? 42 : 15, fine ? 40 : 11, s.gilt, (u, v) => coat(Math.PI * 2 * u, v), 1.204, 4, 2);
  if (!fine) return;
  for (const k of [-1, 1]) {
    b.place(0, 0, 0, k === 1 ? 0 : Math.PI, () => {
      b.block(0, 0.104, 0.423, 1.117, 0.342, 0.063, s.enamel, 1.209);
      for (let i = -1; i <= 1; i++) seal(b, i * 0.357, 0.103, 0.439, 0.147, 1);
    });
  }
  relief(b);
}

function finial(b: Masonry, rank: number) {
  b.block(0, 0.011, 0, 1.68, 0.719, 1.147, s.bronze);
  b.block(0, 0.331, 0, 1.814, 0.149, 1.217, s.edge, 1.197);
  b.block(0, 0.434, 0, 1.564, 0.123, 1.116, s.gilt);
  b.turned(
    0,
    0,
    [
      [0.436, 0.592, s.leaf],
      [0.536, 0.626, s.leaf],
      [0.62, 0.466, s.edge],
      [0.886, 0.548, s.bronze],
      [1.32, 0.432, s.gilt],
      [1.417, 0.296, s.edge],
    ],
    14,
  );
  for (let leaf = 0; leaf < 6; leaf++) {
    const a = ((leaf + 0.5) * Math.PI) / 3;
    const height = 1.142 + 0.253 * Math.cos(2 * a);
    b.sheet(
      8,
      6,
      leaf % 3 === 1 ? s.edge : s.leaf,
      (u, v) => {
        const t = 2 * Math.PI * u;
        const blade = Math.pow(Math.sin(v * Math.PI), 0.65);
        const flare = Math.sin(3.84 * v);
        const r =
          0.446 +
          0.165 * flare +
          v * 0.241 +
          blade * (0.107 * Math.cos(t) + 0.042 * Math.cos(t * 3));
        const across = 0.334 * blade * Math.sin(t);
        return [
          r * Math.sin(a) + across * Math.cos(a),
          0.567 + v * height,
          r * Math.cos(a) - across * Math.sin(a),
        ];
      },
      1.313,
    );
  }
  b.sheet(
    24,
    15,
    s.leaf,
    (u, v) => {
      const t = u * Math.PI * 2;
      const width = 0.486 * Math.sin((v * 0.748 + 0.252) * Math.PI) ** 1.12 * (1 - 0.509 * v);
      const r = width * (0.917 + 0.083 * Math.cos(t * 6 + v * 6.284));
      const lean = v * (0.284 * Math.sin(v * 5) + 0.061 * rank - 0.175);
      return [
        lean + r * Math.sin(t),
        1.118 + v * (1.586 + 0.18 * Math.cos(rank * 0.97)),
        r * Math.cos(t),
      ];
    },
    1.347,
  );
}

export function hipCrest(b: Masonry, at: (v: number) => Point, lip: number, detail: Detail) {
  const [a, , c] = at(0);
  const [end, , back] = at(1);
  const yaw = Math.atan2(c - back, end - a);
  const along = (t: number, rise: number, build: () => void, size: number) => {
    const [x, y, z] = at(t);
    b.place(x, y + rise * lip, z, yaw, build, size);
  };
  const spine = Array.from({ length: 25 }, (_, i) => {
    const [x, y, z] = at(i / 24);
    return [x, y + 1.268 * lip, z] as Point;
  });
  b.sweep(spine, lip * 0.534, s.leaf, 7, 1.64);
  along(
    0.326,
    1.71,
    () => {
      chiwen(b, 1);
      if (detail < 2) return;
      scales(b);
      for (const sign of [-1, 1]) {
        const z = sign * 0.307;
        stroke(
          b,
          [
            [0.447, 0.604, z, 0.223],
            [0.521, 0.828, z * 1.4, 0.163],
            [0.405, 1.108, z * 1.44, 0.136],
            [0.077, 1.213, z * 1.396, 0.107],
            [-0.21, 1.391, z, 0.009],
          ],
          s.edge,
          11,
        );
        stroke(
          b,
          [
            [0.541, 0.785, z * 0.35, 0.201],
            [0.879, 1.076, z * 0.61, 0.178],
            [0.941, 1.356, z * 0.523, 0.127],
            [0.842, 1.613, z * 0.271, 0.018],
          ],
          s.leaf,
          9,
        );
        stroke(
          b,
          [
            [0.255, 1.38, z * 0.56, 0.163],
            [0.592, 1.626, z * 0.934, 0.154],
            [0.697, 1.966, z * 0.961, 0.124],
            [0.561, 2.202, z * 0.486, 0.004],
          ],
          s.edge,
          10,
        );
      }
      stroke(
        b,
        [
          [-0.216, 1.93, 0, 0.158],
          [-0.436, 2.21, 0, 0.157],
          [-0.647, 2.37, 0, 0.091],
          [-0.571, 2.656, 0, 0.003],
        ],
        s.edge,
        12,
      );
      stroke(
        b,
        [
          [-0.041, 1.953, 0, 0.221],
          [0.111, 2.331, 0, 0.158],
          [0.064, 2.587, 0, 0.149],
          [-0.118, 2.862, 0, 0.008],
        ],
        s.leaf,
        11,
      );
    },
    4.542 * lip,
  );
  if (detail < 2) return;
  for (let i = 0; i < 7; i++) {
    along(0.032 + i * 0.034, 1.17, () => finial(b, i), lip * (1.443 - 0.067 * i));
  }
}

export function gildedRidge(b: Masonry, top: number, ridge: number, r: number, detail: Detail) {
  const span = 2 * ridge;
  b.block(0, top + 0.148 * r, 0, span, r * 0.482, r * 0.723, s.gilt, 1.635);
  b.block(0, top + 0.407 * r, 0, span, r * 0.093, r * 0.781, s.edge, 1.741);
  b.block(0, top + 0.486 * r, 0, span, r * 0.078, r * 0.682, s.bronze, 1.429);
  b.block(0, top - 0.079 * r, 0, span, r * 0.074, r * 0.793, s.leaf, 1.662);
  for (const k of [-1, 1]) {
    b.place(ridge * k, top, 0, k === 1 ? 0 : Math.PI, () => chiwen(b, detail), r);
    if (detail === 2)
      b.place(0, top, 0, k === 1 ? 0 : Math.PI, () => {
        const n = 25,
          pitch = span / n;
        for (let i = 1; i < n - 1; i++) {
          const x = (i - (n - 1) / 2) * pitch;
          b.block(
            x,
            r * 0.156,
            r * 0.371,
            pitch - 0.079 * r,
            r * 0.367,
            r * 0.071,
            i % 2 === 0 ? s.gilt : s.enamel,
            1.371,
          );
          b.block(
            x - pitch * 0.5,
            r * 0.153,
            r * 0.403,
            r * 0.061,
            r * 0.438,
            r * 0.081,
            s.edge,
            1.617,
          );
        }
      });
  }
}

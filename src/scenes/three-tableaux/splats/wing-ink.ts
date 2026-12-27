// Chord limits in body coordinates, from the hinge to the wingtip.
const fore = [
  [-1.68, 0.58],
  [-2.61, 0.74],
  [-3.6, 0.91],
  [-4.63, 0.88],
  [-5.46, 0.64],
  [-6.05, 0.16],
  [-6.27, -0.44],
  [-6.36, -1.42],
  [-6.26, -2.19],
  [-6.01, -3.18],
  [-5.81, -4.32],
  [-5.32, -5.15],
];
const hind = [
  [-1.1, 1.2],
  [-0.7, 2.28],
  [-0.41, 3.33],
  [-0.16, 4.02],
  [-0.1, 4.25],
  [0.21, 4.17],
  [0.2, 4.38],
  [0.32, 4.23],
  [0.35, 4.05],
  [0.24, 3.88],
  [0.29, 3.65],
  [0.41, 3.16],
  [0.58, 2.14],
  [1.07, 1.49],
];

interface Mark {
  chord: number;
  radius: number;
  size: number;
  color: number;
  tone: number;
}
export const wingRadii = [6.53, 9.38] as const;
function makeWing(front: boolean, broad: boolean, pale = false) {
  const outline = front ? fore : hind;
  const reach = wingRadii[front ? 1 : 0];
  const rows = broad ? (front ? 32 : 24) : front ? 12 : 9;
  const marks: Mark[] = [];
  for (let j = 0; j < rows; j++) {
    const r = (j + 0.6) / rows;
    const f = r * (outline.length - 1);
    const i = Math.floor(f);
    const u = f - i;
    const start = outline[i]![0]! * (1 - u) + outline[i + 1]![0]! * u;
    const end = outline[i]![1]! * (1 - u) + outline[i + 1]![1]! * u;
    const cols = broad ? Math.ceil((end - start) * 3.28) + 1 : 7;
    for (let h = 0; h < cols; h++) {
      const a = h / (cols - 1);
      const chord = start + (end - start) * a;
      const radius = r * reach;
      const cell = (a + 0.06 * Math.sin(a * 3.2) - 0.135 * (1 - r)) * (front ? 5.1 : 6.4);
      const vein = Math.abs(cell - Math.round(cell));
      const border = front
        ? r > 0.92 || a < 0.056 || a > 0.96 || (r > 0.72 && a < 0.48 + (r - 0.72) * 1.52)
        : r > 0.84 || a > 0.87 || a < 0.096;
      const cream = front
        ? (r - 0.773) ** 2 + (0.57 * (a - 0.26)) ** 2 < 0.0022 ||
          (r - 0.838) ** 2 + (0.43 * (a - 0.46)) ** 2 < 0.0015
        : r > 0.88 && r < 0.954 && vein > 0.28 && a < 0.87;
      const dot = front
        ? r > 0.54 && r < 0.68 && (a < 0.32 || (a > 0.74 && a < 0.92)) && vein > 0.14
        : r > 0.65 && r < 0.79 && a > 0.66 && vein > 0.17;
      const dark = border || (vein < 0.065 && r > 0.38) || r < 0.12;
      const bright = front && a > 0.32 && r > 0.47 && a < 0.84 && r < 0.76 && vein > 0.15;
      let color: number;
      if (pale && border) color = 0x925728;
      else if (cream || (pale && bright)) color = pale ? 0xfffce2 : 0xffefbf;
      else if (dot) color = pale ? 0x986231 : 0x57291b;
      else if (dark) color = pale ? 0xd69342 : 0x483225;
      else if (bright) color = 0xffce74;
      else if (a + r > 1.03) color = pale ? 0xfff8cc : 0xe88d42;
      else color = pale ? 0xffe693 : 0xbd5c2b;
      const tone =
        (0.67 + 0.48 * Math.min(1, r * 1.35) + 0.163 * Math.cos(j * 7 + h * 17.1)) *
        (0.84 + 0.44 * vein);
      marks.push({ chord, radius, size: broad ? 0.171 : 0.417, color, tone });
    }
  }
  return marks;
}

export const copperWing = [makeWing(false, true), makeWing(true, true)];
export const distantWing = [makeWing(false, false), makeWing(true, false)];
export const primroseWing = [makeWing(false, true, true), makeWing(true, true, true)];

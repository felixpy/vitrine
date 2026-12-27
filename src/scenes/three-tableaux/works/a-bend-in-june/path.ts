export type Path = readonly (readonly [number, number])[];

// The points beyond both ends set entry and exit tangents.
export function track(path: Path, s: number, axis: 0 | 1) {
  const i = Math.max(1, Math.min(path.length - 3, Math.floor(s)));
  const a = path[i - 1]![axis],
    b = path[i]![axis],
    c = path[i + 1]![axis],
    d = path[i + 2]![axis];
  const u = s - i;
  return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) - a + d)));
}
export function smooth(x: number) {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
}

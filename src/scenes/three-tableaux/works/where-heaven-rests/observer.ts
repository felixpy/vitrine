export function gardenTrack(t: number) {
  const drift = ((t + 1.82) % 32) - 1.82;
  const glide = (a: number, b: number) => {
    const u = Math.min(1, Math.max(0, (drift - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const first = glide(-1.82, 5.68),
    second = glide(7.12, 17),
    back = glide(18.9, 30.18);
  const track = -32 + 56 * first - 45 * second - 11 * back;
  const lift = -6 + 13 * first - 16 * second + 3 * back;
  const push = 0.015 + 0.054 * first - 0.052 * second - 0.002 * back;

  return { x: track, y: lift, zoom: 1.021 + push };
}

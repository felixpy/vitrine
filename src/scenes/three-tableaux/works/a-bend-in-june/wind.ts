// The field carries pressure, not position. Marks at the same stem sample
// the same air, even when their tips cross a different part of the bank.
export const windSize = 128;
export const motionStep = 1 / 12;

export function arrival(x: number, y: number) {
  return (
    0.00246 * x +
    0.00178 * y +
    0.21 * Math.sin(0.0088 * y - 0.004 * x + 0.62) +
    0.103 * Math.sin(x * 0.013 + y * 0.0071) +
    0.046 * Math.cos(y * 0.029 - x * 0.005)
  );
}

function swell(phase: number) {
  const a = 0.5 + 0.5 * Math.cos(phase);
  return a * a * a;
}

export function pressure(
  x: number,
  y: number,
  t: number,
  gusts: ArrayLike<number>,
  delay = arrival(x, y),
) {
  const u = t + 0.78 - delay;
  const v = x * 0.0048 - y * 0.0086;
  const phase = 1.91 * u + 0.55 * Math.sin(u * 0.61 + 0.32 * v) + 0.16 * Math.sin(2.65 * u + v);
  const envelope =
    0.88 + 0.21 * Math.sin(0.89 * u + 0.56 * v) + 0.17 * Math.sin(1.73 * v - 0.37 * u);
  const pulse = swell(phase);
  const back = swell(phase - 1.77);
  const eddy = Math.sin(3.89 * u + v + 0.97 * Math.cos(x * 0.019 + y * 0.017 - 1.6 * u));
  const flutter = Math.sin(6.53 * u - 1.23 * v + 0.83 * Math.sin(0.032 * y + 0.019 * x - 1.6 * u));
  let force = envelope * (pulse - 0.34 * back) + 0.16 * eddy + 0.086 * flutter;
  for (let i = 0; i < gusts.length; i += 4) {
    if (!gusts[i + 3]) continue;
    const age = t - gusts[i + 2]!;
    if (age < 0 || age > 2.25) continue;
    const dx = x - gusts[i]! - age * 141,
      dy = y - gusts[i + 1]! - age * 45;
    const r = (dx * dx + dy * dy * 1.68) / (58 + age * 70) ** 2;
    if (r < 8)
      force +=
        1.89 *
        Math.exp(-r - 1.27 * age) *
        Math.min(1, age * 8) *
        Math.cos(3.22 * age - 0.77) *
        (1 - age / 2.25);
  }
  return Math.min(1.56, Math.max(-0.94, force));
}

export function makeWind() {
  const area = windSize * windSize;
  const pixels = new Float32Array(4 * area * 2);
  const stride = 1024 / windSize;
  const delays = Float32Array.from({ length: area }, (_, i) =>
    arrival(((i % windSize) + 0.5) * stride, (Math.floor(i / windSize) + 0.5) * stride),
  );
  function write(time: number, gusts: ArrayLike<number>, motion: boolean) {
    for (let row = 0; row <= (motion ? 1 : 0); row++) {
      const t = time + row * motionStep;
      for (let i = 0; i < area; i++) {
        const x = ((i % windSize) + 0.5) * stride;
        const y = (Math.floor(i / windSize) + 0.5) * stride;
        const d = delays[i]!;
        const k = (row * area + i) * 4;
        const blade = pressure(x, y, t, gusts, d);
        const head = pressure(x, y, t - 0.155, gusts, d);
        pixels[k] = blade;
        pixels[k + 1] = head;
        const flutter = Math.sin(t * 5.04 - x * 0.036 + y * 0.023 + 1.38 * blade);
        // One rotation drives both the flower splats and a butterfly's feet.
        pixels[k + 2] =
          0.833 * ((head - 0.2 * (blade - head)) * (0.25 + (0.119 * y) / 1024) + 0.031 * flutter);
        pixels[k + 3] = flutter;
      }
    }
  }
  return { pixels, write };
}

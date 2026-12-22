export const lead = 296.25;
export const pace = 0.78;

// Four full steps in a semicircle keep the same support foot at each tangent.
export function promenade(start: number, extent: number, stride: number) {
  const arc = 4 * stride;
  const half = extent - arc;
  const phase = ((start % (half * 2)) + half * 2) % (half * 2);
  const returning = phase >= half;
  const u = returning ? phase - half : phase;
  const angle = Math.PI * ((returning ? 0 : -1) + Math.min(1, u / arc));
  const radius = arc / Math.PI;
  const edge = returning ? half : arc;
  const distance = u < arc ? edge + radius * Math.sin(angle) : returning ? extent - u : u;
  const across = radius * (Math.cos(angle) - 1);
  return { distance, across, angle, returning, u, arc, half };
}

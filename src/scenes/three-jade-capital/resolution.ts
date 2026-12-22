const budgets = [2073600, 2073600, 1474560, 921600] as const;
type SetPixels = (count: number) => void;

// Short stalls on a camera cut must not cause a second stall by reallocating the frame buffers.
export function viewResolution(apply: SetPixels) {
  let tier = 0,
    over = 0,
    headroom = 0,
    elapsed = 0,
    samples = 0;
  function change(next: number) {
    const previous = budgets[tier];
    tier = next;
    if (budgets[tier] !== previous) apply(budgets[tier]!);
  }
  function observe(ms: number) {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 235) return;
    elapsed += ms;
    samples++;
    if (ms > 23) over++;
    if (elapsed < 1090) return;
    const load = over / samples;
    if (load > 0.123 || elapsed / samples > 23) {
      headroom = 0;
      if (tier < budgets.length - 1) change(tier + 1);
    } else if (load < 0.016 && elapsed / samples < 17.32) {
      headroom++;
      if (tier && headroom >= (tier === 1 ? 12 : 18)) {
        change(tier - 1);
        headroom = 0;
      }
    } else headroom = 0;
    elapsed = samples = over = 0;
  }
  return {
    observe,
    draft: () => tier > 0,
    quality: () => 1 - 0.177 * tier,
    pixels: () => budgets[tier]!,
    tier: () => tier,
  };
}
export type ViewResolution = ReturnType<typeof viewResolution>;

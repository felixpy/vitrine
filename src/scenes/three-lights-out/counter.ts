import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { MathUtils, Vector3 } from 'three/webgpu';
import { pulse, smooth, type Bedtime } from './clock';
import { milestone, tiers, type Combo } from './combo';

// Rounded single-stroke numerals with a common cap height and tabular advances.
const glyphs = [
  'M0 -19 C-19 -19 -19 19 0 19 C19 19 19 -19 0 -19Z',
  'M-9 -10 L2 -18 V18 M-8 18 H12',
  'M-13 -11 C-6 -26 22 -18 10 -2 Q6 3 -13 18 H14',
  'M-12 -13 C-5 -23 14 -20 12 -10 Q11 -2 -2 -1 C19 -3 18 19 0 19 Q-8 19 -13 14',
  'M9 19 V-19 H4 L-16 8 H16',
  'M11 -18 H-9 L-12 0 C18 -17 23 29 -12 16',
  'M9 -17 C-9 -25 -21 13 -5 18 C15 25 21 -8 0 -4 Q-7 -3 -12 4',
  'M-14 -18 H14 Q2 -4 -5 19',
  'M0 0 C-16 -2 -15 -19 0 -19 C15 -19 16 -2 0 0 C-17 0 -19 19 0 19 C19 19 17 0 0 0Z',
  'M-10 18 C9 25 19 -12 6 -18 C-16 -26 -23 10 0 4 Q7 3 12 -4',
];

const bronze = '#45201d';
function stroke(
  ctx: CanvasRenderingContext2D,
  p: Path2D,
  color: string | CanvasGradient,
  width: number,
  y: number,
) {
  ctx.save();
  ctx.translate(0, y);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke(p);
  ctx.restore();
}

export function drawComboNumber(ctx: CanvasRenderingContext2D, value: number) {
  const text = String(value);
  const span = 43 * text.length;
  const path = new Path2D();
  for (let i = 0; i < text.length; i++) {
    path.addPath(
      new Path2D(glyphs[Number(text[i])]!),
      new DOMMatrix([1, 0, -0.12, 1, 37 + 43 * i - span / 2, -5]),
    );
  }
  const cross = -2 - span / 2;
  const mark = new Path2D();
  mark.moveTo(cross - 7.5, -9);
  mark.lineTo(cross + 7.5, 8);
  mark.moveTo(cross + 9, -9);
  mark.lineTo(cross - 9, 8);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const base =
    value < tiers.orbit
      ? '#ffb135'
      : value < tiers.dizzy
        ? '#ff8e12'
        : value < tiers.fiveStars
          ? '#f44b18'
          : value < tiers.crown
            ? '#c967fa'
            : '#24dfec';
  const glaze = ctx.createLinearGradient(0, -31, 0, 21);
  glaze.addColorStop(0, '#fffef2');
  glaze.addColorStop(0.4, value < tiers.orbit ? '#fff6c3' : '#fff3a1');
  glaze.addColorStop(0.88, base);
  glaze.addColorStop(1, value >= tiers.fiveStars ? '#fff9d6' : '#ffbb46');
  const width = 10.8;
  ctx.save();
  ctx.translate(-6, -3);
  ctx.shadowColor = 'rgba(28,8,9,0.32)';
  ctx.shadowBlur = 21;
  ctx.shadowOffsetY = 12;
  for (const [p, w] of [
    [mark, 7.1],
    [path, width],
  ] as const) {
    stroke(ctx, p, bronze, w + 9, 3.2);
    ctx.shadowColor = 'transparent';
    stroke(ctx, p, bronze, w + 9, 0);
    stroke(ctx, p, '#a93914', w + 1.8, 2.9);
    stroke(ctx, p, '#fffcdc', w + 1.1, -0.995);
    stroke(ctx, p, glaze, w, 0);
  }
  ctx.restore();

  return span;
}
function enamel(ctx: CanvasRenderingContext2D, value: number, record: boolean, settled: boolean) {
  const span = drawComboNumber(ctx, value);
  const gold = '#ffd261';
  const fill = ctx.fill.bind(ctx);
  const best = record && settled;
  const ribbon = new Path2D();
  const w = best ? 96 : 71;
  ribbon.roundRect(-w / 2, 22, w, 21, 10.5);
  ctx.fillStyle = best ? gold : bronze;
  fill(ribbon);
  stroke(ctx, ribbon, bronze, 3, 0);
  ctx.font = '900 12.3px Arial, sans-serif';
  ctx.letterSpacing = '1.45px';
  ctx.textAlign = 'center';
  ctx.fillStyle = best ? bronze : '#fff1c8';
  ctx.fillText(best ? 'NEW BEST' : 'COMBO', 1, 37);
  if (record || value >= tiers.crown) {
    ctx.save();
    ctx.translate(span / 2 + 11, -37);
    ctx.rotate(0.28);
    const crown = new Path2D('M-12 3 L-16 -11 L-6 -5 L0 -16 L6 -5 L16 -11 L12 3 Z M-11 8 H11');
    stroke(ctx, crown, bronze, 7, 0);
    ctx.fillStyle = gold;
    fill(crown);
    stroke(ctx, crown, gold, 2.5, 0);
    ctx.restore();
  }
  if (value >= tiers.orbit) {
    for (const direction of [-1, 1]) {
      ctx.save();
      ctx.translate(direction * (span / 2 + 42), direction * 8 - 4);
      ctx.scale(0.84, 1.08);
      const glint = new Path2D('M0 -12 Q2 -2 11 0 Q2 2 0 12 Q-2 2 -11 0 Q-2 -2 0 -12Z');
      stroke(ctx, glint, bronze, 4, 0);
      ctx.fillStyle = '#fff3a1';
      fill(glint);
      ctx.restore();
    }
  }
}

export function createCounter({ container, camera, disposables, getSize }: ThreeWebGPUContext) {
  const card = document.createElement('canvas');
  card.className = 'pointer-events-none absolute left-0 top-0 select-none';
  card.setAttribute('role', 'status');
  card.hidden = true;
  const ctx = card.getContext('2d')!;
  container.appendChild(card);
  disposables.add(() => card.remove());
  const anchor = new Vector3();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let drawn = '';
  return (clock: Bedtime, combo: Combo) => {
    const n = combo.count || combo.result;
    const since = clock.elapsed - combo.lastHit;
    const settled = combo.count ? -1 : clock.elapsed - combo.landed;
    if (n < 2 || settled > 1.52) {
      if (!card.hidden) card.hidden = true;
      return;
    }
    const { width, height } = getSize();
    const scale = MathUtils.clamp(Math.min(width / 1040, height / 775), 0.585, 1.58);
    const size = Math.max(210, 124 + String(n).length * 43);
    const key = [n, combo.brokeRecord, !!combo.count].join('-');
    if (drawn !== key) {
      card.width = size * 3;
      card.height = 140 * 3;
      ctx.setTransform(3, 0, 0, 3, card.width / 2, card.height / 2 + 12);
      enamel(ctx, n, combo.brokeRecord, !combo.count);
      card.setAttribute(
        'aria-label',
        n + ' hit combo' + (!combo.count && combo.brokeRecord ? ', new best' : ''),
      );
      drawn = key;
    }
    card.hidden = false;
    camera.updateMatrixWorld();
    const distant = smooth(5, 10, camera.position.length());
    anchor
      .set(0.404, 0.805 + (camera.aspect < 1.2 ? 0.1 : 0) + 0.62 * distant, 0.006)
      .project(camera);
    const fade = smooth(1, 1.52, settled);
    const bounce = reduced.matches
      ? 0
      : pulse(0, 0.074, 0.19, since) - 0.24 * pulse(0.15, 0.207, 0.32, since);
    const kick = reduced.matches ? 0 : pulse(0, 0.096, 0.38, settled);
    const bump = 1 + (milestone(n) ? 0.24 : 0.145) * bounce + 0.12 * kick;
    const s = Math.min(scale * bump, width / (size + 12));
    const margin = (size * s) / 2;
    const top = Math.min(height * 0.35, 69 + 62 * scale);
    const closeup = anchor.y > 1 && camera.aspect > 1.54;
    const x = closeup
      ? width - margin - 8
      : MathUtils.clamp(((1 + anchor.x) * width) / 2, margin, width - margin);
    const y =
      MathUtils.clamp((closeup ? 0.24 : (1 - anchor.y) / 2) * height, top, height * 0.56) -
      (reduced.matches ? 0 : fade * 26 + kick * 8 + bounce * 5) * s;
    const angle = reduced.matches ? 0 : -0.082 + bounce * (n % 2 ? 0.065 : -0.052);
    card.style.width = size + 'px';
    card.style.height = '140px';
    card.style.opacity = String((1 - fade) * (n === 2 ? smooth(0, 0.048, since) : 1));
    card.style.transform =
      'translate3d(' +
      (x - size / 2) +
      'px,' +
      (y - 70) +
      'px,0) rotate(' +
      angle +
      'rad) scale(' +
      s +
      ')';
  };
}

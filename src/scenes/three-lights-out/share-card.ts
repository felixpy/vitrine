import { withBaseUrl } from '@app/paths';
import { tiers } from './combo';
import { drawComboNumber } from './counter';

export function portrait(best: number, moment: boolean) {
  if (!moment) return 'bedside';
  if (best >= tiers.crown) return 'crown';
  if (best >= tiers.fiveStars) return 'flurry';
  if (best >= tiers.dizzy) return 'dizzy';
  if (best >= tiers.orbit) return 'stars';
  return 'punch';
}

export function totalLabel(hits: number) {
  return hits.toLocaleString('en-US') + (hits === 1 ? ' total hit' : ' total hits');
}

export function recordLabel(best: number, hits?: number) {
  return (
    'Lights Out · Best combo ×' +
    best.toLocaleString('en-US') +
    (hits === undefined ? '' : ' · ' + totalLabel(hits))
  );
}

export function supportsImages(file: File, nav: Pick<Navigator, 'share' | 'canShare'>) {
  try {
    return typeof nav.share === 'function' && !!nav.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

function paint(c: CanvasRenderingContext2D, img: HTMLImageElement, best: number, hits?: number) {
  const warm = '#fff5dd',
    gold = '#ffdaa0';
  const fill = c.fill.bind(c);

  const round = '"Arial Rounded MT Bold","Avenir Next",Arial,sans-serif',
    sans = '"Avenir Next",Arial,sans-serif';
  function label(
    text: string,
    x: number,
    y: number,
    font: string,
    color: string,
    align: CanvasTextAlign = 'center',
    spacing = 0,
  ) {
    c.save();
    c.fillStyle = color;
    c.font = font;
    c.textAlign = align;
    c.letterSpacing = spacing + 'px';
    c.fillText(text, x, y);
    c.restore();
  }
  function spark(x: number, y: number, r: number, color = '#ffeca6') {
    c.save();
    c.translate(x, y);
    c.scale(r * 0.76, r);
    c.fillStyle = color;
    fill(new Path2D('M0-1 Q.09-.16 1 0 Q.09.16 0 1 Q-.09.16-1 0 Q-.09-.16 0-1Z'));
    c.restore();
  }
  function shade(start: number, end: number, colors: [number, string][]) {
    const g = c.createLinearGradient(0, start, 0, end);
    for (const [k, tint] of colors) g.addColorStop(k, tint);
    c.fillStyle = g;
    c.fillRect(0, start, 1080, end - start);
  }
  function moon() {
    c.save();
    c.translate(92, 92);
    c.rotate(-0.195);
    c.fillStyle = '#ffda80';
    fill(new Path2D('M-1 -36A36 36 0 1 0 35 10C8 18 -10 -11 -1 -36Z'));
    spark(23, -18, 15);
    spark(42, -31, 6.5);
    c.restore();
  }
  function brand(x: number, y: number) {
    c.save();
    c.translate(x, y);
    c.scale(2.22, 2.22);
    c.lineWidth = 1.45;
    c.strokeStyle = warm;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.beginPath();
    c.roundRect(1.75, 1.75, 14.5, 14.5, 2.5);
    c.stroke();
    c.stroke(new Path2D('M5.25 11.75L9 9.5L12.75 11.75M9 5.5V9.5'));
    c.restore();
    label('Vitrine', x + 51, y + 33, '650 36px ' + sans, warm, 'left', -1);
  }

  c.save();
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, 1080, 1350);
  shade(0, 305, [
    [0, '#220e1cb0'],
    [0.62, '#270e1132'],
    [1, '#20111f00'],
  ]);
  shade(699, 1350, [
    [0, '#1c0d1c00'],
    [0.24, '#23101d41'],
    [0.48, '#1a0d1de9'],
    [0.83, '#170e1af9'],
    [1, '#120c17'],
  ]);
  c.save();
  c.shadowColor = '#3419099c';
  c.shadowOffsetY = 4;
  c.shadowBlur = 12;
  moon();
  label('Lights Out', 153, 116, 'bold 71px ' + round, warm, 'left', -2.2);
  brand(866, 73);
  c.restore();
  const include = hits !== undefined;
  const base = include ? 977 : 1000;
  c.save();
  c.shadowColor = '#220513';
  c.shadowBlur = 16;
  label('BEST COMBO', 544, base, '700 38px ' + sans, gold, 'center', 7);
  for (const side of [-1, 1]) {
    const l = c.createLinearGradient(540 + side * 212, 0, 540 + side * 354, 0);
    l.addColorStop(0, '#ffdc95df');
    l.addColorStop(1, '#ffdc9500');
    c.fillStyle = l;
    c.fillRect(540 + side * 212, base - 16, side * 146, 2.5);
    spark(540 + side * 192, base - 15, 11, gold);
  }
  c.restore();
  const size = String(best).length;
  const scale = Math.min(include ? 3.8 : 4.28, 800 / (43 * size + 60));
  c.save();
  c.translate(540, base + (include ? 142 : 156));
  c.rotate(-0.045);
  c.scale(scale, scale);
  c.translate(5.7, 8);
  drawComboNumber(c, best);
  c.restore();
  if (include) label(totalLabel(hits), 540, 1295, '600 38px ' + sans, '#f7e8da', 'center', 0.4);

  c.restore();
}

export async function createShareFile(best: number, moment: boolean, hits?: number) {
  if (
    !Number.isSafeInteger(best) ||
    best < 1 ||
    (hits !== undefined && (!Number.isSafeInteger(hits) || hits < best))
  )
    throw new Error('Missing punch record');
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = withBaseUrl('/assets/three-lights-out/cards/' + portrait(best, moment) + '.avif');
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas unavailable');
  try {
    paint(context, img, best, hits);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image export failed');
    return new File([blob], 'Lights-Out-x' + best + '.png', { type: blob.type });
  } finally {
    canvas.width = 0;
  }
}

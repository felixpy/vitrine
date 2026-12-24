import { MathUtils, Vector3, type PerspectiveCamera } from 'three/webgpu';
import { smooth } from '../clock';
import type { Holiday } from '../holidays';

const messages = {
  christmas: 'Merry Christmas',
  'new-year': 'Happy New Year',
  spring: 'Happy Lunar New Year',
};

function ornament(ink: CanvasRenderingContext2D, id: Holiday) {
  const petals = id === 'christmas' ? 6 : id === 'spring' ? 5 : 12;
  ink.save();
  ink.lineWidth = 2;
  ink.lineCap = 'round';
  ink.strokeStyle = '#ffda87';
  ink.fillStyle = '#ffe3a2';
  for (let i = 0; i < petals; i++) {
    ink.rotate((Math.PI * 2) / petals);
    if (id === 'christmas') {
      ink.stroke(new Path2D('M0 0V-16 M-4 -11L0 -7L4 -11'));
    } else if (id === 'spring') {
      ink.fillStyle = '#cb3025';
      ink.beginPath();
      ink.moveTo(0, 0);
      ink.bezierCurveTo(-15, -11, -4, -20, 0, -15);
      ink.bezierCurveTo(4, -20, 15, -11, 0, 0);
      ink.fill();
      ink.stroke();
    } else {
      ink.fillStyle = i % 2 ? '#ffda87' : '#fff5d3';
      ink.beginPath();
      ink.ellipse(0, i % 2 ? 9 : 13, 1.34, i % 2 ? 3 : 5, 0, 0, Math.PI * 2);
      ink.fill();
    }
  }
  ink.fillStyle = '#ffedac';
  ink.beginPath();
  ink.arc(0, 0, 3.5, 0, Math.PI * 2);
  ink.fill();
  ink.restore();
}

function letter(canvas: HTMLCanvasElement, id: Holiday) {
  const words = messages[id];
  canvas.width = 1500;
  canvas.height = 400;
  const ink = canvas.getContext('2d')!;
  ink.setTransform(2.5, 0, 0, 2.5, 750, 200);
  ink.save();
  ink.scale(1, 0.264);
  const shade = ink.createRadialGradient(0, 0, 0, 0, 0, 300);
  shade.addColorStop(0, '#210e15ac');
  shade.addColorStop(0.62, '#210e1584');
  shade.addColorStop(1, '#210e1500');
  ink.fillStyle = shade;
  ink.fillRect(-300, -300, 600, 600);
  ink.restore();

  ink.font =
    'bold 72px "Snell Roundhand", "Segoe Script", "Brush Script MT", "URW Chancery L", cursive';
  const metrics = ink.measureText(words);
  const width = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
  const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
  const scale = Math.min(420 / width, 78 / height);
  const x = (metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2;
  const y = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
  ink.shadowColor = '#1c080ee0';
  ink.shadowBlur = 15;
  ink.shadowOffsetY = 5;
  ink.save();
  ink.scale(scale, scale);
  ink.lineJoin = 'round';
  ink.lineWidth = 3.3;
  ink.strokeStyle = '#582718';
  ink.strokeText(words, x, y + 1.2);
  const gold = ink.createLinearGradient(0, -height / 2, 0, height / 2);
  gold.addColorStop(0, '#fff3bd');
  gold.addColorStop(0.36, '#ffffee');
  gold.addColorStop(0.77, '#ffd175');
  gold.addColorStop(1, '#ffa642');
  ink.shadowColor = '#ffae4955';
  ink.shadowOffsetY = 0;
  ink.shadowBlur = 16;
  ink.fillStyle = ink.strokeStyle = gold;
  ink.lineWidth = 0.72;
  ink.strokeText(words, x, y);
  ink.fillText(words, x, y);
  ink.restore();
  for (const side of [-1, 1]) {
    ink.save();
    ink.translate(side * (width * scale * 0.5 + 38), 2);
    ink.rotate(side * 0.21);
    ornament(ink, id);
    ink.restore();
  }
}

export function createGreeting(container: HTMLElement, id: Holiday) {
  const canvas = document.createElement('canvas');
  canvas.className = 'pointer-events-none absolute select-none';
  canvas.setAttribute('role', 'status');
  canvas.setAttribute('aria-label', messages[id]);
  canvas.hidden = true;
  canvas.style.width = 'min(98%, clamp(min(42%, 304px), 66vh, 760px))';
  canvas.style.bottom =
    'max(clamp(9%, 24% - 12vw, 14%), min(70px, 16%), calc(26px + env(safe-area-inset-bottom)))';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gap = new Vector3();
  letter(canvas, id);
  container.appendChild(canvas);
  return {
    update(age: number, camera: PerspectiveCamera) {
      if (age <= 0.14 || age >= 3.52) {
        if (!canvas.hidden) canvas.hidden = true;
        return;
      }
      const enter = smooth(0.14, 0.48, age);
      const exit = smooth(2.94, 3.52, age);
      const rise = reduced.matches ? 0 : 10 * (1 - enter) - 6 * exit;
      // On wide shots, follow the empty space between the fallen phone and the parcels.
      camera.updateMatrixWorld();
      gap.set(0.665, 0.16, 0.534).project(camera);
      const offset = MathUtils.clamp(gap.x * 50, -8, 8) * smooth(1.25, 1.7, camera.aspect);
      canvas.hidden = false;
      canvas.style.left = 50 + offset + '%';
      canvas.style.opacity = String(enter - exit);
      canvas.style.transform = 'translate3d(-50%, calc(50% + ' + rise + 'px), 0)';
    },
    dispose: () => canvas.remove(),
  };
}

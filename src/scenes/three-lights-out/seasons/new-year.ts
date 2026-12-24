import * as THREE from 'three/webgpu';
import type { Decoration } from '../seasons';
import type { Occasion } from '../holidays';
import { group, part, plate, shaft } from '../machine-parts';
import { starGeometry } from '../impact';
import { pulse, smooth } from '../clock';
import { bead, hangingLoop, paint, ring, ornaments, turn, V } from './workshop';
import { shower } from './shower';

const { cos, sin, PI } = Math;
const navy = 0x162c52;
const slope = -0.301;
const width = 0.221;
const height = 0.254;

function print(year: number, page: 'day' | 'greeting' | 'midnight') {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 884;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = page !== 'day' ? '#142343' : '#fff5d6';
  ctx.fillRect(0, 0, 768, 884);
  const red = '#b91f26',
    gold = '#e8ae46';
  const fireworks = (x: number, y: number, r: number, tint: string) => {
    ctx.fillStyle = tint;
    for (let i = 0; i < 12; i++) {
      const a = (i * turn) / 12;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, r * 0.575, r * 0.047, r * (i % 2 ? 0.23 : 0.34), 0, 0, turn);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, r * (i % 2 ? 0.955 : 1.093), r * 0.049, 0, turn);
      ctx.fill();
      ctx.restore();
    }
  };
  ctx.strokeStyle = gold;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(29, 36, 710, 811, 23);
  ctx.stroke();
  ctx.textAlign = 'center';
  if (page === 'midnight') {
    fireworks(130, 251, 73, '#de7452');
    fireworks(639, 294, 67, '#f5a96c');
    fireworks(602, 656, 49, gold);
    fireworks(163, 678, 41, '#d17c5a');
    for (let j = 0; j < 48; j++) {
      ctx.fillStyle = j % 2 ? '#fdd99a' : '#ffedd7';
      ctx.beginPath();
      ctx.arc(72 + ((j * 773) % 615), 82 + ((j * 113) % 701), 2.2 + 1.43 * sin(j * 4), 0, turn);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(384, 433);
    for (const r of [198, 211]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, turn);
      ctx.stroke();
    }
    for (let i = 0; i < 60; i++) {
      ctx.rotate(turn / 60);
      ctx.fillStyle = i % 5 ? gold : '#ffe5b1';
      const w = i % 5 ? 3.2 : 8;
      ctx.fillRect(-w / 2, -186, w, i % 5 ? 9 : 26);
    }
    ctx.fillStyle = '#ffda78';
    ctx.font = 'bold 55px Georgia, serif';
    ctx.fillText('12', 0, -102);
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, turn);
    ctx.fill();
    ctx.fillRect(-5, -89, 10, 121);
    ctx.rotate(-0.146);
    ctx.fillRect(-4, -144, 8, 164);
    ctx.restore();
    fireworks(375, 133, 56, '#ffdc86');
  } else if (page === 'greeting') {
    fireworks(152, 235, 101, '#ffde75');
    fireworks(575, 244, 131, '#ed9159');
    fireworks(327, 158, 61, '#f8a6a0');
    ctx.fillStyle = '#ffdb80';
    ctx.font = 'bold italic 126px Georgia, serif';
    ctx.fillText('Happy', 384, 445);
    ctx.letterSpacing = '6px';
    ctx.fillStyle = '#fff1cf';
    ctx.font = '900 93px Arial, sans-serif';
    ctx.fillText('NEW YEAR', 384, 555);
    ctx.fillStyle = '#ffdb80';
    ctx.font = 'bold 169px Georgia, serif';
    ctx.fillText(String(year), 384, 757);
  } else {
    ctx.fillStyle = red;
    ctx.fillRect(0, 0, 768, 233);
    ctx.fillStyle = '#ffdb80';
    ctx.fillRect(0, 231, 768, 9);
    ctx.fillStyle = '#fff2ce';
    ctx.font = 'bold 114px Arial, sans-serif';
    ctx.letterSpacing = '18px';
    ctx.fillText('JAN', 393, 190);
    ctx.letterSpacing = '-22px';
    ctx.font = 'bold 514px Arial, sans-serif';
    ctx.fillStyle = '#182745';
    ctx.fillText('01', 364, 638);
    ctx.font = 'bold 112px Arial, sans-serif';
    ctx.fillStyle = red;
    ctx.letterSpacing = '13px';
    ctx.fillText(String(year), 390, 784);
    fireworks(102, 147, 45, '#ffdf8c');
    fireworks(654, 147, 45, '#ffdf8c');
    fireworks(124, 745, 50, gold);
    fireworks(639, 745, 50, gold);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.657 });
}

function sparkler(parent: THREE.Group, mat: THREE.Material, light: THREE.Material, length: number) {
  shaft(parent, mat, 0.0025, length, 0, length / 2);
  const centre = group(parent, 0, length);
  for (let i = 0; i < 16; i++) {
    const spark = group(centre);
    spark.rotation.z = (i * turn) / 16;
    const extent = i % 2 ? 0.041 : 0.072;
    shaft(spark, mat, 0.00165, extent, 0, extent * 0.5);
    bead(spark, i % 2 ? mat : light, 0.004, 0, extent);
  }
  part(centre, mat, starGeometry(0.027), 0, 0, 0.005);
}

function streamer(parent: THREE.Group, mat: THREE.Material, r: number) {
  const geo = new THREE.BoxGeometry(1, 1, 0.00092, 83, 1, 1);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getX(i) + 0.5;
    const a = 3.7 * turn * t;
    const radius = r + pos.getZ(i);
    pos.setXYZ(
      i,
      0.119 * t + pos.getY(i) * 0.012,
      r + 0.0005 - radius * cos(a),
      radius * sin(a) - 0.029 * t,
    );
  }
  geo.computeVertexNormals();
  part(parent, mat, geo);
}

export function decorate(occasion: Occasion, lamp: THREE.PointLight): Decoration {
  const { root, table, drawer, gold, brass, light, lacquer, vanilla, assemble } = ornaments(
    occasion,
    lamp,
  );
  const blue = paint(navy, 'glaze');
  const calendar = group(table, 0, 0, -0.052);
  calendar.rotation.y = 0.141;
  plate(calendar, blue, 0.235, 0.014, 0.174, 0.006, 0, 0.007);
  plate(calendar, gold, 0.236, 0.003, 0.175, 0.001, 0, 0.008);
  for (const d of [-1, 1]) {
    const panel = group(calendar, 0, 0.266);
    panel.rotation.x = slope * d;
    if (d === -1) {
      const cover = group(panel, 0, -0.118, -0.019);
      cover.rotation.y = PI;
      plate(cover, blue, 0.224, 0.255, 0.004, 0.0018);
      for (const side of [-1, 1]) {
        plate(cover, brass, 0.204, 0.0011, 0.0008, 0.0003, 0, side * 0.114, 0.002);
        plate(cover, brass, 0.0011, 0.229, 0.0008, 0.0003, side * 0.1015, 0, 0.002);
      }
      ring(cover, brass, 0.047, 0.0017, 0, 0, 0.0023);
      part(cover, gold, starGeometry(0.037), 0, 0, 0.003);
    }
    plate(panel, blue, 0.232, 0.271, 0.009, 0.004, 0, -0.13, 0);
    plate(panel, brass, 0.225, 0.004, 0.01, 0.001, 0, -0.244, 0);
    for (let j = 0; j < 8; j++)
      plate(
        panel,
        j % 2 ? vanilla : paint(0xe5c594),
        width,
        height,
        0.0018,
        0.0008,
        0,
        -0.118,
        d * (0.005 + j * 0.00157),
      );
  }
  for (let i = -3; i <= 3; i++) {
    const x = 0.029 * i;
    ring(calendar, gold, 0.026, 0.0027, x, 0.269, 0).rotation.y = PI / 2;
    for (const side of [-1, 1]) {
      ring(calendar, brass, 0.0053, 0.0013, x, 0.263, side * 0.0177);
      bead(calendar, blue, 0.0048, x, 0.263, side * 0.0177).scale.z = 0.25;
    }
  }
  plate(calendar, blue, 0.178, 0.012, 0.052, 0.005, 0, 0.006, -0.108);
  plate(calendar, brass, 0.179, 0.003, 0.0525, 0.001, 0, 0.0066, -0.108);
  const stars = group(calendar, 0, 0.019, -0.113);
  for (const x of [-0.044, 0.059]) {
    shaft(stars, brass, 0.0098, 0.014, x, 0);
    shaft(stars, gold, 0.0072, 0.016, x, 0.007);
  }
  sparkler(group(stars, -0.044), gold, light, 0.364);
  const small = group(stars, 0.059);
  small.rotation.y = 0.174;
  small.scale.set(0.71, 0.71, 0.71);
  sparkler(small, brass, light, 0.464);
  if (occasion.daysUntil <= 2) {
    hangingLoop(drawer, blue);
    ring(drawer, gold, 0.009, 0.002, 0, -0.041, 0.021);
    part(drawer, gold, starGeometry(0.051), 0, -0.09, 0.021);
    part(drawer, blue, starGeometry(0.035), 0, -0.09, 0.026);
    part(drawer, gold, starGeometry(0.017), 0, -0.09, 0.031);
  }
  if (occasion.daysUntil <= 1) {
    const spool = group(table, -0.006, 0, 0.113);
    shaft(spool, gold, 0.035, 0.024, 0, 0.012);
    shaft(spool, blue, 0.032, 0.026, 0, 0.013);
    shaft(spool, brass, 0.024, 0.027, 0, 0.0135);
    ring(spool, gold, 0.026, 0.0025, 0, 0.026, 0).rotation.x = PI / 2;
    part(spool, gold, starGeometry(0.018), 0, 0.028).rotation.x = -PI / 2;
    streamer(group(spool, -0.002, 0, 0.063), gold, 0.022);
    const curl = group(spool, 0.009, 0, 0.083);
    curl.rotation.y = PI;
    streamer(curl, lacquer, 0.014);
  }
  const animate = assemble();
  const book = group(root, 1.023, 0.436, -0.052);
  book.rotation.y = 0.141;
  const under = part(
    book,
    print(occasion.year, 'greeting'),
    new THREE.PlaneGeometry(width, height),
  );
  const sheet = group(book);
  function leaf(back: boolean) {
    const geo = new THREE.PlaneGeometry(width, height, 2, 30);
    const face = part(
      sheet,
      print(occasion.year, back ? 'midnight' : 'day'),
      geo,
      0,
      -0.118,
      0.0184 + (back ? -0.00023 : 0),
    );
    if (back) face.rotation.x = PI;
    const pos = geo.getAttribute('position');
    return (bend: number) => {
      for (let i = 0; i < pos.count; i++) {
        const d = back ? -1 : 1;
        const u = (height * 0.5 - d * pos.getY(i)) / height;
        pos.setZ(i, bend * d * u * u * (1 + pos.getX(i)));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    };
  }
  const front = leaf(false),
    back = leaf(true);
  under.position.set(0, -0.118, 0.0176).applyAxisAngle(new V(1, 0, 0), slope);
  under.rotation.x = slope;
  let lastBend = 0;
  const confetti = shower(
    root,
    new THREE.BoxGeometry(0.011, 0.021, 0.0008),
    [0xf77d3a, 0xffce44, 0x56d6cc, 0xed2c41, 0xfff1af],
    42,
    new V(1.017, 0.214, 0.113),
  );
  return {
    root,
    update(...args) {
      const { strike, party, close } = animate(...args);
      const flip = smooth(0, 0.321, party) - smooth(1.44, 1.79, close);
      sheet.rotation.x =
        slope -
        flip * 2.63 -
        0.068 * strike * (1 - flip) -
        0.09 * pulse(0.288, 0.388, 0.516, party);
      const bend = 0.047 * (pulse(1.41, 1.616, 1.79, close) - pulse(0.008, 0.151, 0.34, party));
      if (bend !== lastBend) {
        front(bend);
        back(bend);
        lastBend = bend;
      }
      confetti(party - 0.096);
    },
  };
}

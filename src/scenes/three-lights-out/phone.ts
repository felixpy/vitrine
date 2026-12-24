import * as THREE from 'three/webgpu';
import type { TimeOfDay } from './alarm';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function feed() {
  const canvas = document.createElement('canvas');
  canvas.width = 414;
  canvas.height = 996;
  const ink = canvas.getContext('2d')!;
  const navy = '#263249';
  const paper = '#f7fbff';
  function rect(x: number, y: number, w: number, h: number, r: number, color: string) {
    ink.beginPath();
    ink.roundRect(x, y, w, h, r);
    ink.fillStyle = color;
    ink.fill();
  }
  function text(words: string, x: number, y: number, font: string, color = navy) {
    ink.font = font;
    ink.fillStyle = color;
    ink.fillText(words, x, y);
  }
  rect(0, 0, 414, 996, 0, paper);
  rect(155, 12, 104, 30, 15, '#080b11');
  rect(234, 21, 12, 12, 6, '#182334');
  for (let i = 0; i < 4; i++) rect(319 + 6 * i, 32 - i * 3, 4, 4 + i * 3, 1, navy);
  rect(349, 22, 29, 15, 4, navy);
  rect(351, 24, 25, 11, 2, paper);
  rect(353, 26, 7, 7, 1, '#ee545e');
  rect(379, 26, 2, 6, 1, navy);
  text('Night owls', 20, 102, 'bold 32px Georgia');
  text('Following', 299, 100, 'bold 16px Arial', '#607499');
  rect(20, 123, 374, 1, 0, '#d1dce8');

  function post(y: number, dawn: boolean, title: string, caption: string) {
    ink.save();
    ink.translate(20, y);
    const accent = dawn ? '#ff9666' : '#657fcd';
    rect(0, 0, 40, 40, 20, accent);
    rect(8, 8, 24, 24, 12, '#fff3c3');
    if (!dawn) rect(15, 4, 23, 23, 12, accent);
    text(title, 52, 17, 'bold 17px Arial');
    text(dawn ? '7 h ago' : '12 min ago', 52, 37, '14px Arial', '#79899e');
    for (let i = 0; i < 3; i++) rect(347 + 9 * i, 16, 5, 5, 2.5, navy);
    ink.save();
    ink.beginPath();
    ink.roundRect(0, 55, 374, 238, 16);
    ink.clip();
    const sky = ink.createLinearGradient(0, 55, 0, 255);
    sky.addColorStop(0, dawn ? '#88bee8' : '#28439d');
    sky.addColorStop(0.72, dawn ? '#ffbd89' : '#afa5f4');
    sky.addColorStop(1, '#ffd6b3');
    ink.fillStyle = sky;
    ink.fillRect(0, 55, 374, 238);
    const moonX = dawn ? 118 : 249;
    if (!dawn) {
      for (let i = 1; i <= 83; i++) {
        const r = 0.6 + (i % 4) * 0.4;
        rect((i * 47) % 374, 56 + ((i * 83) % 126), r, r, 1, '#fffaff');
      }
    }
    rect(moonX - 34, 106, 68, 68, 34, '#fff2c6');
    ink.fillStyle = dawn ? '#ecae8e' : '#687bd7';
    ink.fillRect(0, 218, 374, 75);
    for (let i = 0; i < 54; i++) {
      const x = moonX + Math.cos(73 * i) * (5 + i * 0.6);
      rect(x - 14, 218 + 1.5 * i, 16 + (i % 11), 1, 1, '#ffebc9aa');
    }
    for (let side = -1; side <= 1; side += 2) {
      ink.save();
      if (side > 0) {
        ink.translate(374, 0);
        ink.scale(-1, 1);
      }
      const shore = side < 0 === dawn ? 126 : 248;
      for (let k = 0; k < 3; k++) {
        const end = shore - k * 41;
        ink.beginPath();
        ink.moveTo(0, 218 + k * 20);
        for (let x = 0; x <= end; x += 2) {
          const hill = 86 + 17 * Math.cos(0.048 * x + 6 * side + 4 * k) + 3 * Math.sin(4 * x);
          ink.lineTo(x, 218 + k * 20 - hill * (1 - x / end));
        }
        ink.closePath();
        ink.fillStyle = k === 0 ? '#6563a0' : k === 1 ? '#384783' : '#182c55';
        ink.fill();
      }
      ink.restore();
    }
    ink.restore();
    text(caption, 0, 327, 'bold 19px Arial');
    text('♥', 0, 363, '24px Arial', '#fa5374');
    text(dawn ? '862' : '318', 26, 361, 'bold 16px Arial');
    text('View comments', 75, 361, '16px Arial', '#7a879b');
    rect(0, 384, 374, 1, 0, '#d1dce8');
    ink.restore();
  }
  post(147, false, 'Lake watch', 'Just one more night under the stars.');
  post(552, true, 'Early risers', 'Up before sunrise.');
  rect(137, 973, 140, 6, 3, navy);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  let displayed: TimeOfDay | undefined;
  function setTime(time: TimeOfDay) {
    if (displayed === time) return;
    displayed = time;
    rect(29, 17, 67, 25, 0, paper);
    text(time, 33, 36, 'bold 17px Arial');
    texture.needsUpdate = true;
  }
  return { texture, setTime };
}

// Model the case in millimetres. The silhouette radius is independent of the edge bevel.
function shell(w: number, h: number, d: number, r: number, bevel: number) {
  const shape = new THREE.Shape();
  const x = w / 2 - r;
  const y = h / 2 - r;
  const a = Math.PI * 0.5;
  shape.absarc(x, y, r - bevel, 0, a);
  shape.absarc(-x, y, r - bevel, a, a * 2);
  shape.absarc(-x, -y, r - bevel, a * 2, a * 3);
  shape.absarc(x, -y, r - bevel, a * 3, a * 4);
  return new THREE.ExtrudeGeometry(shape, {
    depth: d - 2 * bevel,
    bevelSegments: 3,
    curveSegments: 5,
    bevelSize: bevel,
    bevelThickness: bevel,
  }).translate(0, 0, bevel - d / 2);
}

export function screenGeometry() {
  // Only the four centre UVs scroll. The status bar and home indicator stay put.
  const top = new THREE.Shape();
  top.absarc(58, 110, 11, 0, Math.PI / 2);
  top.absarc(-58, 110, 11, Math.PI / 2, Math.PI);
  // An initial moveTo is not a curve. Each cap needs the full straight edge of the feed.
  top.lineTo(-69, 101);
  top.lineTo(69, 101);
  const bottom = new THREE.Shape();
  bottom.absarc(-58, -110, 11, Math.PI, 1.5 * Math.PI);
  bottom.absarc(58, -110, 11, 1.5 * Math.PI, 2 * Math.PI);
  bottom.lineTo(69, -108);
  bottom.lineTo(-69, -108);
  const glass = mergeGeometries([
    new THREE.PlaneGeometry(138, 209).translate(0, -3.5, 0),
    new THREE.ShapeGeometry(top),
    new THREE.ShapeGeometry(bottom),
  ]);
  const pos = glass.getAttribute('position');
  const uv = glass.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const row = (121 - y) * 3 + (i >= 4 && y <= -108 ? 270 : 0);
    uv.setXY(i, 0.5 + pos.getX(i) / 138, 1 - row / 996);
  }
  return glass.rotateY(Math.PI).translate(0, 0, -8.23);
}

export function createPhone(scene: THREE.Scene) {
  const root = new THREE.Group();
  scene.add(root);
  const part = (material: THREE.Material, ...pieces: THREE.BufferGeometry[]) => {
    const geometry = pieces.length === 1 ? pieces[0]! : mergeGeometries(pieces);
    const mesh = new THREE.Mesh(geometry.scale(0.001, 0.001, 0.001), material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  };
  const finish = (color: number, metalness: number, roughness: number) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const disc = (radius: number, x: number, y: number, z: number) =>
    new THREE.CircleGeometry(radius, 32).toNonIndexed().translate(x, y, z);
  const lens = (radius: number, height: number, z: number, y = 103) =>
    new THREE.CylinderGeometry(radius, radius, height, 36)
      .toNonIndexed()
      .rotateX(Math.PI / 2)
      .translate(-51, y, z);
  const ports: THREE.BufferGeometry[] = [
    shell(17, 5, 1, 2.4, 0.3)
      .rotateX(Math.PI / 2)
      .translate(0, -127, 0),
  ];
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      ports.push(
        new THREE.CircleGeometry(1.35, 12)
          .toNonIndexed()
          .rotateX(Math.PI / 2)
          .translate(sign * (20 + i * 5), -127.1, 0),
      );
    }
  }
  part(finish(0x565762, 0.76, 0.27), shell(150, 254, 13.6, 17, 1.8));
  part(finish(0x34343f, 0.17, 0.43), shell(146, 250, 2, 15, 0.75).translate(0, 0, 6.95));
  part(
    finish(0x99969a, 0.78, 0.18),
    shell(5, 32, 2, 2.45, 0.7)
      .rotateY(Math.PI / 2)
      .translate(-75, 31, 0),
    shell(5, 46, 2, 2.45, 0.7)
      .rotateY(Math.PI / 2)
      .translate(75, 44, 0),
    lens(12.4, 2.35, 8.1),
    lens(12.4, 2.35, 8.1, 74),
  );
  part(
    finish(0x0d0f19, 0.19, 0.16),
    shell(146, 250, 1.8, 15, 0.7).translate(0, 0, -7),
    lens(10.9, 1, 8.92),
    lens(10.9, 1, 8.92, 74),
    disc(4, -51, 103, 9.81),
    disc(4, -51, 74, 9.81),
    ...ports,
  );
  part(finish(0x425177, 0.38, 0.09), disc(7.7, -51, 103, 9.6), disc(7.7, -51, 74, 9.6));
  part(
    finish(0xe4d8b5, 0.1, 0.35),
    disc(4.4, -29, 103, 8.15),
    disc(1.67, -54, 107, 9.96),
    disc(1.67, -54, 78, 9.96),
  );
  const display = finish(0x090b11, 0.18, 0.16);
  display.emissive.set(0xeaf4ff);
  const { texture, setTime } = feed();
  display.emissiveMap = texture;
  const glass = screenGeometry();
  part(display, glass);
  const uv = glass.getAttribute('uv');
  const glow = new THREE.PointLight(0x8b9bff, 0.119, 0.411, 2);
  glow.position.set(0, 0.041, -0.02);
  root.add(glow);
  let lastScroll = -1;
  return {
    root,
    update(brightness: number, scroll: number, time: TimeOfDay) {
      setTime(time);
      glow.intensity = 0.119 * brightness;
      display.emissiveIntensity = 2.3 * brightness;
      if (scroll === lastScroll) return;
      lastScroll = scroll;
      for (let i = 0; i < 4; i++) {
        uv.setY(i, 1 - ((i < 2 ? 60 : 687) + 270 * scroll) / 996);
      }
      uv.needsUpdate = true;
    },
  };
}

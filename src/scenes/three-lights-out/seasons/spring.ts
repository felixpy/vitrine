import * as THREE from 'three/webgpu';
import type { Decoration } from '../seasons';
import type { Occasion } from '../holidays';
import { group, part, plate, shaft } from '../machine-parts';
import { pulse, smooth } from '../clock';
import { prepareEffect } from '../impact';
import { bake, bead, hangingLoop, paint, ring, ornaments, turn, turned, V, wire } from './workshop';
import { coin, coinGeometry, luckySlip, silk, tassel, vermilion } from './fortune';
import { shower } from './shower';

const { sin, cos, PI } = Math;

function mount(
  table: THREE.Group,
  wood: THREE.Material,
  gold: THREE.Material,
  brass: THREE.Material,
) {
  turned(table, wood, [
    [0, 0],
    [0.098, 0],
    [0.105, 0.004],
    [0.106, 0.012],
    [0.098, 0.016],
    [0.091, 0.018],
    [0.09, 0.024],
    [0.086, 0.028],
    [0, 0.028],
  ]);
  for (const [r, h] of [
    [0.105, 0.009],
    [0.09, 0.022],
    [0.075, 0.028],
  ] as const)
    ring(table, gold, r, 0.0017, 0, h, 0).rotation.x = PI / 2;
  const stand = group(table);
  stand.rotation.y = -0.473;
  wire(
    stand,
    brass,
    0.0069,
    [
      [0, 0.016, -0.078],
      [0, 0.05, -0.117],
      [0, 0.137, -0.15],
      [0, 0.304, -0.15],
      [0, 0.391, -0.135],
      [0, 0.446, -0.082],
      [0, 0.449, -0.019],
      [0, 0.429, 0],
      [0, 0.423, -0.011],
    ],
    62,
  );
  wire(
    stand,
    gold,
    0.0026,
    [
      [0, 0.288, -0.15],
      [0, 0.366, -0.169],
      [0, 0.431, -0.133],
      [0, 0.431, -0.084],
      [0, 0.404, -0.074],
      [0, 0.389, -0.093],
      [0, 0.402, -0.102],
    ],
    40,
  );
  for (const y of [0.158, 0.166, 0.278, 0.286]) shaft(stand, gold, 0.009, 0.004, 0, y, -0.15);
}

function redPacket(parent: THREE.Group, red: THREE.Material, gold: THREE.Material, pocket = false) {
  if (pocket) {
    for (const d of [-1, 1]) {
      plate(parent, red, 0.151, 0.0015, 0.091, 0.00067, 0, 0.00225 * d);
      plate(parent, red, 0.004, 0.0058, 0.091, 0.001, 0.0735 * d);
    }
    plate(parent, red, 0.149, 0.0058, 0.003, 0.001, 0, 0, 0.044);
  } else plate(parent, red, 0.151, 0.006, 0.091, 0.0028);
  for (const side of [-1, 1]) {
    plate(parent, gold, 0.14, 0.0005, 0.0017, 0.0002, 0, 0.003, side * 0.04);
    plate(parent, gold, 0.0017, 0.0005, 0.082, 0.0002, side * 0.069, 0.003);
    wire(
      parent,
      gold,
      0.00065,
      [
        [0.034, 0.003, 0],
        [0.037, 0.003, side * 0.025],
        [0.047, 0.003, side * 0.044],
      ],
      12,
    );
  }
  const stamp = group(parent, 0.034, 0.0036);
  stamp.rotation.x = -PI / 2;
  ring(stamp, gold, 0.014, 0.0014, 0, 0, 0);
  part(stamp, gold, new THREE.OctahedronGeometry(0.011)).scale.z = 0.076;
}

function openEnvelope(root: THREE.Group, red: THREE.Material, gold: THREE.Material) {
  const hinge = group(root, 1.028, 0.179, 0.191);
  const pocket = group(hinge, 0, 0, -0.0455);
  redPacket(pocket, red, gold, true);
  const medallion = group(pocket, -0.028, 0.0069, -0.002);
  medallion.rotation.set(-PI / 2, 0, -0.327);
  coin(medallion, gold, 0.023);
  bake(pocket);
  const slip = group(hinge);
  const card = plate(
    slip,
    new THREE.MeshStandardMaterial({ color: 0xffc840, metalness: 0.38, roughness: 0.36 }),
    0.139,
    0.0015,
    0.085,
    0.0007,
  );
  const print = part(slip, luckySlip(), new THREE.PlaneGeometry(0.138, 0.079), 0, 0.0009, -0.0025);
  print.rotation.x = -PI / 2;
  const setPrintCount = prepareEffect(print);
  return (t: number, close: number) => {
    const reveal = smooth(0, 0.2, t) - smooth(1.48, 1.79, close);
    const draw = smooth(0.18, 0.431, t) - smooth(1.23, 1.515, close);
    hinge.position.y = 0.179 - 0.006 * reveal;
    hinge.rotation.set(
      1.174 * reveal + 0.078 * pulse(0.149, 0.258, 0.399, t),
      -0.121 + 0.302 * reveal,
      0,
      'YXZ',
    );
    slip.position.z = -0.0455 - 0.085 * draw;
    card.visible = draw > 0;
    setPrintCount(draw > 0 ? 1 : 0);
  };
}

function knot(drawer: THREE.Group, red: THREE.Material, gold: THREE.Material) {
  hangingLoop(drawer, red);
  const base = group(drawer, 0, -0.089, 0.022);
  for (let i = 0; i < 4; i++) {
    const segment = group(base);
    segment.rotation.z = (i * PI) / 2;
    wire(
      segment,
      red,
      0.0034,
      [
        [-0.009, 0, 0],
        [-0.026, 0.021, 0.003],
        [-0.021, 0.032, 0.003],
        [-0.006, 0.033, -0.005],
        [0, 0.048, 0],
        [0.008, 0.041, 0.002],
        [0.004, 0.026, 0],
        [0.029, 0.015, 0.003],
        [0.021, 0.009, 0.007],
        [0, 0.019, 0],
      ],
      35,
    );
  }
  coin(group(base, 0, 0, 0.008), gold, 0.021);
  tassel(group(base, 0, -0.043, 0.003), gold, red);
}

export function decorate(occasion: Occasion, lamp: THREE.PointLight): Decoration {
  const { root, table, drawer, gold, brass, lacquer, assemble } = ornaments(occasion, lamp);
  const red = paint(0xd31b19);
  const wood = paint(0x481c18, 'glaze');
  mount(group(table, 0.016, 0, -0.071), wood, gold, brass);
  if (occasion.daysUntil <= 2) knot(drawer, red, gold);
  const open = openEnvelope(root, lacquer, gold);
  if (occasion.daysUntil <= 1) {
    const stack = group(table, 0, 0, 0.131);
    const packet = group(stack, 0.032, 0.003, -0.01);
    packet.rotation.y = 0.251;
    redPacket(packet, paint(0xac101b), gold);
    for (let i = 0; i < 3; i++) {
      const round = group(stack, -0.091, 0.0028 + i * 0.0058, 0.025 - 0.002 * i);
      round.rotation.set(-PI / 2, 0, 1.734 * i);
      coin(round, i === 1 ? brass : gold, 0.021);
    }
  }
  const animate = assemble();
  const pivot = group(root, 1.039, 0.599, -0.071);
  const lantern = group(pivot, 0, -0.267);
  lantern.rotation.y = 0.186;
  ring(lantern, gold, 0.012, 0.0029, 0, 0.255, 0);
  wire(
    lantern,
    red,
    0.0025,
    [
      [0, 0.246, 0],
      [0, 0.231, 0],
      [0, 0.201, 0],
    ],
    6,
  );
  bead(lantern, gold, 0.0095, 0, 0.231);
  bead(lantern, red, 0.012, 0, 0.214);
  for (const d of [-1, 1]) {
    const cap = group(lantern, 0, d === 1 ? 0.18 : 0, 0);
    if (d === -1) cap.rotation.x = PI;
    turned(cap, wood, [
      [0, -0.003],
      [0.054, -0.003],
      [0.055, 0.003],
      [0.049, 0.006],
      [0.044, 0.018],
      [0.032, 0.02],
      [0, 0.02],
    ]);
    for (const [y, r] of [
      [0.002, 0.055],
      [0.006, 0.05],
      [0.018, 0.044],
    ] as const)
      ring(cap, gold, r, 0.0022, 0, y, 0).rotation.x = PI / 2;
    for (let i = 0; i < 20; i++)
      bead(cap, brass, 0.0032, 0.047 * sin((turn * i) / 20), 0.012, 0.047 * cos((turn * i) / 20));
  }
  const print = vermilion();
  const glow = new THREE.MeshStandardMaterial({
    map: print,
    emissiveMap: print,
    emissive: 0xff9962,
    roughness: 0.71,
  });
  const paper = silk(lantern, glow);
  const tail = group(pivot, 0, -0.287);
  tassel(tail, gold, red);
  bake(lantern);
  bake(tail);
  lantern.add(paper);
  const coins = shower(
    root,
    coinGeometry(0.0174),
    [0xffbc22, 0xffe579, 0xffbf41],
    18,
    new V(1.024, 0.262, 0.146),
  );
  return {
    root,
    update(...args) {
      const { strike, party, close, flash } = animate(...args);
      const dance = party < 1.82 ? Math.sin(11 * party) * pulse(0, 0.238, 1.82, party) : 0;
      pivot.rotation.z = 0.037 * strike + 0.114 * dance;
      tail.rotation.z = -0.12 * strike - 0.297 * dance;
      glow.emissiveIntensity = 0.262 * flash + 0.52 * pulse(0.073, 0.27, 1.56, party);
      open(party, close);
      coins(party - 0.109);
    },
  };
}

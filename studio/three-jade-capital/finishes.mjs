import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const [from, to] = process.argv.slice(2);
if (!from || !to)
  throw new Error('Usage: node finishes.mjs <source JPG directory> <output directory>');
const input = resolve(from);
const target = resolve(to);
mkdirSync(target, { recursive: true });
const marble = (map) => join(input, 'Marble026_2K-JPG_' + map + '.jpg');
const wood = (map) => join(input, 'lacquered_cherry_wood_' + map + '_1k.jpg');
const gold = join(input, 'Metal048C_1K-JPG_Roughness.jpg');

function pack(file, quality, ...channels) {
  const args =
    channels.length === 1
      ? channels[0]
      : [...channels.flatMap((c) => ['(', ...c, ')']), '-combine', '-set', 'colorspace', 'sRGB'];
  execFileSync(
    'magick',
    [
      ...args,
      '-strip',
      '-define',
      'webp:method=6',
      '-define',
      'webp:use-sharp-yuv=true',
      '-quality',
      String(quality),
      join(target, file + '.webp'),
    ],
    { stdio: 'inherit' },
  );
}

// Expand the narrow range around the flat normal before chroma subsampling.
// The reciprocal scaling in mineral.ts also applies to the generated mip levels.
const normal = (axis) => [
  marble('NormalGL'),
  '-channel',
  axis,
  '-separate',
  '+channel',
  '-level',
  '38%,62%',
];
pack('quarry', 85, [marble('Color')]);
pack('mineral', 77, normal('R'), [marble('Roughness'), '-level', '14%,66%'], normal('G'));
pack(
  'lacquer',
  90,
  [wood('diff'), '-colorspace', 'Gray', '-level', '3%,24%'],
  [gold, '-level', '5%,67%'],
  [wood('rough'), '-level', '11%,41%'],
);

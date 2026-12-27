import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const side = 1024;

export function checkOutputs(inputs, outputs) {
  const paths = new Set(inputs.map((p) => resolve(p)));
  for (const p of outputs) {
    const path = resolve(p);
    if (paths.has(path)) throw new Error('Output path conflicts with another file: ' + p);
    paths.add(path);
  }
}

export function readPainting(file, size = side) {
  const png = readFileSync(file);
  if (
    png.length < 24 ||
    png.readUInt32BE(0) !== 0x89504e47 ||
    png.readUInt32BE(16) !== side ||
    png.readUInt32BE(20) !== side
  )
    throw new Error('This rig requires a 1024 × 1024 PNG');
  const scale = size === side ? [] : ['-vf', 'scale=' + size + ':' + size + ':flags=lanczos'];
  const { stdout, status, error, stderr } = spawnSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-i',
      file,
      ...scale,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 4 * size * size },
  );
  if (error) throw error;
  if (status !== 0 || stdout.length !== 3 * size * size)
    throw new Error('Cannot decode the painting: ' + stderr.toString().trim());
  return stdout;
}

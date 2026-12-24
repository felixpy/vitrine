import { CONTACT, END, PILLOW, PUNCH, REBOUND, type Bedtime } from './clock';
import type { Sound } from './foley';

export const locations = {
  dock: [0.74, 0.36, 0.04],
  arm: [0.56, 0.56, 0.08],
  cheek: [0.16, 0.51, 0.16],
  pillow: [-0.06, 0.44, -0.1],
  lap: [0, 0.31, 0.39],
  blanket: [0.226, 0.162, 0.781],
  palm: [0.63, 0.68, 0.08],
} as const;
export type Place = keyof typeof locations;
type Cue = [at: number, sound: Sound, volume: number, from: Place, pitch: number, to?: Place];
type Play = (...cue: Cue) => void;

const beats: Cue[] = [
  [0.115, 'swipe', 0.038, 'lap', 1.45],
  [0.331, 'tap', 0.123, 'lap', 1.57],
  [0.884, 'motor', 0.138, 'arm', 1.52, 'lap'],
  [1.228, 'close', 0.353, 'lap', 1.17],
  [1.34, 'grip', 0.179, 'lap', 1.2],
  [1.38, 'servo', 0.124, 'lap', 1.58, 'arm'],
  [1.523, 'rumple', 0.132, 'lap', 1.56],
  [1.979, 'strain', 0.119, 'lap', 1.67, 'arm'],
  [2.175, 'release', 0.258, 'lap', 1.17],
  [2.281, 'load', 0.253, 'dock', 1.68],
  [2.492, 'bolt', 0.32, 'dock', 0.82],
  [PUNCH + 0.002, 'launch', 0.212, 'dock', 1.63, 'cheek'],
  [PUNCH + 0.008, 'jet', 0.179, 'dock', 1.15, 'cheek'],
  [CONTACT, 'punch', 0.749, 'cheek', 1],
  [PUNCH + 0.11, 'snap', 0.268, 'cheek', 1.05],
  [PUNCH + 0.15, 'spring', 0.199, 'cheek', 1.16, 'arm'],
  [PUNCH + 0.3, 'return', 0.079, 'cheek', 1.52, 'dock'],
  [0.351, 'phone', 0.417, 'blanket', 1.15],
  [PUNCH + 0.483, 'bolt', 0.158, 'dock', 0.98],
  [3.167, 'quilt', 0.154, 'lap', 1.72, 'pillow'],
  [3.223, 'load', 0.117, 'dock', 1.34],
  [3.465, 'bolt', 0.231, 'dock', 0.84],
  [PILLOW, 'cushion', 0.392, 'pillow', 1.02],
  [PILLOW, 'pillow', 0.214, 'pillow', 1.06],
  [3.599, 'servo', 0.098, 'arm', 1.36, 'blanket'],
  [3.806, 'close', 0.317, 'blanket', 1.09],
  [3.982, 'motor', 0.124, 'blanket', 0.974, 'dock'],
  [4.032, 'lift', 0.104, 'blanket', 1.41, 'arm'],
  [4.736, 'case', 0.236, 'dock', 0.816],
  [4.812, 'lock', 0.4, 'dock', 0.97],
  [5.095, 'chime', 0.086, 'dock', 0.77],
  [5.111, 'servo', 0.07, 'arm', 1.8, 'cheek'],
  [5.299, 'bolt', 0.128, 'cheek', 1.39],
  [5.337, 'mask', 0.106, 'cheek', 1.85, 'pillow'],
  [5.665, 'tap', 0.103, 'pillow', 1.05],
  [5.69, 'strain', 0.052, 'cheek', 1.76, 'arm'],
  [5.991, 'doze', 0.108, 'pillow', 1.26],
  [6.888, 'stretch', 0.076, 'lap', 1.48, 'pillow'],
  [7.123, 'mask', 0.134, 'pillow', 1.54, 'cheek'],
  [7.559, 'twang', 0.087, 'cheek', 1.81],
  [7.634, 'rumple', 0.167, 'pillow', 1.43, 'lap'],
  [7.845, 'sniff', 0.054, 'cheek', 1.31],
  [8.115, 'bolt', 0.269, 'dock', 1.09],
  [8.146, 'bounce', 0.149, 'dock', 1.11, 'palm'],
  [8.207, 'spring', 0.094, 'dock', 1.64, 'palm'],
  [8.386, 'grip', 0.267, 'palm', 1.11],
  [8.7, 'stretch', 0.102, 'palm', 1.54, 'lap'],
  [8.873, 'tap', 0.141, 'lap', 1.14],
  [9.222, 'bell', 0.048, 'lap', 1.1],
  [9.238, 'case', 0.134, 'lap', 0.94],
];

export function createScore(play: Play) {
  return ({ time, elapsed, strikes, drop }: Bedtime, dt: number, speed: number) => {
    const end = time + dt * speed;
    for (const [at, sound, volume, from, pitch, to] of beats) {
      // The phone is in free flight even when the glove is rewinding.
      if (sound === 'phone') {
        if (drop >= 0 && drop < at && drop + dt >= at)
          play(elapsed + at - drop, sound, volume, from, pitch);
        continue;
      }
      if (at <= time || at > end) continue;
      // Preserve the important contacts when skipping ahead. Don't squeeze every rustle into a chirp.
      if (speed > 2 && volume < 0.21) continue;
      const when = elapsed + (at - time) / speed;
      const combo = at > PUNCH && at < REBOUND && strikes > 1;
      if (combo) {
        if (sound === 'jet' || (sound === 'spring' && strikes % 4 !== 1)) continue;
        if (sound === 'return' && strikes % 2 === 0) continue;
        if (sound === 'bolt' && strikes % 3 === 2) continue;
      }
      const accent = combo ? Math.sin(2.31 * strikes) : 0;
      const level = combo ? 0.83 + 0.087 * accent : speed > 2 ? 0.66 : 1;
      const rate = pitch * (1 + 0.046 * accent) * Math.min(sound === 'punch' ? 1 : 1.26, speed);
      if (sound === 'launch' && combo && strikes % 2 === 0) {
        play(when, 'whip', volume * level * 0.74, from, rate * 0.75, to);
      } else if (sound === 'doze' && Math.floor(when / END) % 2 === 1) {
        play(when, 'sigh', volume * 0.83, from, rate * 0.96);
      } else {
        play(when, sound, volume * level, from, rate, to);
      }
    }
  };
}

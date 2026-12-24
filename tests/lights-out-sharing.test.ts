import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  createShareFile,
  portrait,
  recordLabel,
  supportsImages,
} from '@scenes/three-lights-out/share-card';

describe('Lights Out record card', () => {
  it('keeps the bedside view as the default and pairs each milestone with its own still', () => {
    const expected = [
      [1, 'punch'],
      [4, 'punch'],
      [5, 'stars'],
      [9, 'stars'],
      [10, 'dizzy'],
      [24, 'dizzy'],
      [25, 'flurry'],
      [99, 'flurry'],
      [100, 'crown'],
      [201, 'crown'],
    ] as const;
    for (const [best, name] of expected) {
      expect(portrait(best, false)).toBe('bedside');
      expect(portrait(best, true)).toBe(name);
    }
    for (const name of new Set(['bedside', ...expected.map(([, asset]) => asset)])) {
      const file = readFileSync('public/assets/three-lights-out/cards/' + name + '.avif');
      expect(file.toString('ascii', 4, 12)).toBe('ftypavif');
    }
  });

  it('omits cumulative hits unless explicitly included', () => {
    expect(recordLabel(25)).toBe('Lights Out · Best combo ×25');
    expect(recordLabel(1, 1)).toBe('Lights Out · Best combo ×1 · 1 total hit');
    expect(recordLabel(100, 1345)).toBe('Lights Out · Best combo ×100 · 1,345 total hits');
  });

  it('rejects empty and impossible scores before requesting any artwork', async () => {
    for (const best of [0, -1, 1.5, NaN, Infinity]) {
      await expect(createShareFile(best, false)).rejects.toThrow('Missing punch record');
    }
    await expect(createShareFile(25, true, 24)).rejects.toThrow('Missing punch record');
  });

  it('tests the actual PNG without opening a share sheet or sharing any other data', () => {
    const file = new File(['card'], 'Lights-Out-x5.png', { type: 'image/png' });
    const share = vi.fn();
    const canShare = vi.fn(() => true);
    expect(supportsImages(file, { share, canShare })).toBe(true);
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
    expect(supportsImages(file, { share, canShare: () => false })).toBe(false);
    expect(
      supportsImages(file, {
        share,
        canShare: () => {
          throw new Error('Denied');
        },
      }),
    ).toBe(false);
    expect(share).not.toHaveBeenCalled();
  });
});

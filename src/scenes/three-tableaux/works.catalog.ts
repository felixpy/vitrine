import type { ArtworkModule } from './stage';

export interface Painting {
  readonly id: string;
  readonly title: string;
  readonly year: number;
  readonly alt: string;
  readonly tags: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly load: () => Promise<ArtworkModule>;
}

export const collection: readonly Painting[] = [
  {
    id: 'where-heaven-rests',
    title: 'Where Heaven Rests',
    year: 2026,
    alt: 'A lone figure in red stands at a reflecting pool beneath a stone arch. Beyond the trees, a sunlit cloud rises into a field of stars.',
    tags: [
      'water',
      'garden',
      'clouds',
      'forest',
      'stars',
      'garden pond',
      'butterfly',
      '蝴蝶',
      '花园',
      '星空',
      '池塘',
      '云海',
    ],
    width: 1024,
    height: 1024,
    load: () => import('./works/where-heaven-rests/artwork'),
  },
  {
    id: 'a-bend-in-june',
    title: 'A Bend in June',
    year: 2026,
    alt: 'A barefoot figure in a straw hat sits on a sliver of sand where a green brook bends between banks of yellow irises.',
    tags: [
      'brook',
      'creek',
      'water',
      'stream',
      'wind',
      'grass',
      'yellow irises',
      'fish',
      'koi',
      'butterfly',
      'dandelion',
      'straw hat',
      'summer',
      'pixel splats',
      '六月溪畔',
      '溪流',
      '水',
      '风',
      '花草',
      '黄菖蒲',
      '鱼',
      '锦鲤',
      '蝴蝶',
      '蒲公英',
      '鸢尾',
      '草帽',
      '夏天',
    ],
    width: 1024,
    height: 1024,
    load: () => import('./works/a-bend-in-june/artwork'),
  },
];

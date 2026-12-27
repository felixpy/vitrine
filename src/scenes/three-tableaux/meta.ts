import type { SceneMeta } from '@app/scene-types';

export const meta: SceneMeta = {
  id: 'three-tableaux',
  title: 'Tableaux',
  category: 'Living gallery',
  subtitle: 'Step inside paintings that stir with water, wind and light.',
  backdropColor: '#080808',
  controlsHint: 'G collection · B save · F fullscreen',
  compactControlsHint: 'Open Collection to browse paintings',
  engine: 'three',
  integration: 'imperative',
  backend: 'webgpu',
  status: 'stable',
  previewVideo: '/previews/three-tableaux.webm',
  previewPoster: '/previews/three-tableaux.webp',
  createdAt: '2026-12-25',
  tags: ['Gaussian splats', 'Pixel splats', 'WebGPU'],
  prompt:
    'Build a quiet black gallery of living paintings. In Where Heaven Rests, project the painted surface into depth-sorted anisotropic splats. Let individual stars brighten and fade around a steady moon. Animate the pool, clouds and trees independently under the arch. Let a butterfly settle on an outstretched hand and leave the figure looking after it. In A Bend in June, gather the pixel splats into rooted brushstrokes. Keep the sitter still as a gust lifts dandelion seeds and bends the irises beneath two butterflies. Let koi swim upstream under broken reflections. Let visitors touch the water or the grass, turn the painting to see its depth and browse the collection.',
};

import type { SceneMeta } from '@app/scene-types';

export const meta: SceneMeta = {
  id: 'three-jade-capital',
  title: 'Jade Capital',
  siteName: 'Felix Yang',
  category: 'Heavenly city',
  subtitle: 'Follow a marble stair through the clouds to Taiwei Palace.',
  backdropColor: '#788ca3',
  engine: 'three',
  integration: 'imperative',
  backend: 'webgpu',
  status: 'stable',
  previewVideo: '/previews/three-jade-capital.webm',
  previewPoster: '/previews/three-jade-capital.webp',
  createdAt: '2026-12-19',
  inspectorDefaultOpen: false,
  tags: ['Architecture', 'Clouds', 'WebGPU'],
  controlsHint: 'Drag to look around · Double-click or ← → to switch · T auto advance',
  compactControlsHint: 'Double-tap or swipe to change views',
  prompt:
    'Compose a Chinese celestial capital at daybreak in eleven fixed wide shots. Open on a curved marble gallery with waterfalls spilling from carved dragon mouths. Follow tiny robed figures from behind as the stair vanishes into sunlit mist below the double eaves of Taiwei. Frame Taiwei between the reaching boughs of a wind-shaped pine. Let the Kun lift its head and sweep one long flipper through the sunlit clouds. Send red-crowned cranes across the moon gate.',
  notes:
    'The 1,440 steps rise 223 metres to Taiwei Palace. Press R then 2 to watch the Kun rise beside the stair, 3 for cranes at the moon gate, or R then 0 to catch the dive. Press P to look out from the pine terrace. Hold the left mouse button and drag to look around. Release to hold the view. Select the current view to recenter. Press T to advance every ten seconds. The Kun adapts Humpback Whale by Gerrymax (CC BY 4.0).',
};

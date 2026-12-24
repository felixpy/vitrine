import type { SceneMeta } from '@app/scene-types';

export const meta: SceneMeta = {
  id: 'three-lights-out',
  title: 'Lights Out',
  category: 'Mechanical diorama',
  subtitle: 'One more scroll. One very determined alarm clock.',
  backdropColor: '#383036',
  engine: 'three',
  integration: 'imperative',
  backend: 'webgpu',
  status: 'stable',
  previewVideo: '/previews/three-lights-out.webm',
  previewPoster: '/previews/three-lights-out.webp',
  openingPoster: {
    wide: '/previews/three-lights-out-wide.webp',
    tall: '/previews/three-lights-out-tall.webp',
  },
  createdAt: '2026-12-23',
  inspectorDefaultOpen: false,
  tags: ['Animation', 'Diorama', 'WebGPU'],
  controlsHint:
    'Tap to punch · Keep tapping for a combo · Drag to orbit · Scroll to zoom · M for sound',
  compactControlsHint: 'Tap for combos · Drag to orbit · Pinch to zoom',
  prompt:
    'Build a looping WebGPU bedroom diorama where a mechanical alarm clock tries to put Naiwa to bed. Give Naiwa smooth yellow skin, green eyes, a cream belly and dark fingertips. In warm lamplight, animate two tugs over a glowing phone, a spring-loaded boxing glove, a soft fall into the pillow and a claw that docks the phone and lowers a pink sleep mask. Have Naiwa peek out and steal the phone back. Bind the props to moving grips and use the tap cadence to drive complete punches until the viewer lets Naiwa fall asleep. Leave the clock lit during each flurry. Count actual hits, circle Naiwa with stars at five and save records in the browser. While holiday decorations are up, reveal a bedside surprise and greeting on the third hit of each combo.',
  notes:
    'Tap the scene or press Enter to punch. With holiday decorations up, land three hits in a row for a greeting. Reach five to see stars. Stop tapping to tuck Naiwa in. Open the trophy to check total hits or share your best combo from this browser. Press M for sound or C for the skeleton, duvet and holiday previews. The clock shows local time from 22:00 through 04:59.',
};

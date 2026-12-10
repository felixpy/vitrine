import type { SceneMeta } from '@app/scene-types';

export const meta: SceneMeta = {
  id: 'three-cirrus-flight',
  title: 'Cirrus SR22T G7 — Real-Earth Flight',
  category: 'Flight simulator',
  backdropColor: '#102038',
  subtitle: 'High-altitude 12 km real-Earth Alps, Fjords & SF Bay volumetric flight.',
  previewVideo: '/previews/three-cirrus-flight.webm',
  previewPoster: '/previews/three-cirrus-flight.webp',
  engine: 'three',
  integration: 'imperative',
  backend: 'webgpu',
  status: 'stable',
  createdAt: '2026-12-10',
  inspectorDefaultOpen: false,
  tags: ['WebGPU', 'TSL', 'Flight Sim', 'Real Earth', 'Volumetric Clouds', 'Cockpit'],
  prompt:
    'Build a flagship real-time Three.js r187 WebGPU + TSL stratospheric real-Earth flight simulator cruising at 12,000 m (FL394), starring a museum-grade subdivision-surfaced Cirrus SR22T G7 with 4K/2K PBR livery, articulated control surfaces, and a full dual-screen Garmin Perspective Touch+ (G1000 NXi) virtual cockpit featuring a live 25 NM real-satellite moving map. Stream live real-world AWS Terrarium DEM elevation and ESRI World Imagery orthoimagery into 4K satellite and 1536² DEM atlases with GPU unsharp-mask sharpening, seamlessly stitching the Swiss Alps (Jungfrau & Lake Brienz), Norwegian Fjords (Geirangerfjord), San Francisco Bay (Golden Gate & Marin Headlands), and 50 iconic ocean islands surrounded by a 325 km endless optical ocean. Pair with temporally reprojected 3D volumetric cloud seas (dense cumulus, 15.2 km cirrus veils, towering supercell thunderstorm anvils, and 360° zero-visibility IMC Blind storm penetration with rushing vapor shreds, localized wingtip strobe scatter, and depth-gated windshield airflow streaks), curved-Earth Rayleigh/Mie stratospheric sky with Dawn/Midday/Sunset/Dusk presets, level-cruise banking flight dynamics, 5 cinematic cameras, hover-expand aviation quick-deck, and cockpit-isolated procedural aviation Web Audio.',
  controlsHint: 'A/D bank · W/S speed · 1–5 views · Drag look',
  notes:
    'Real-time Three.js r187 WebGPU + TSL high-altitude (12,000 m / FL394) real-Earth flight simulation featuring a subdivision-surfaced Cirrus SR22T G7 with 4K/2K PBR textures and live dual 14-inch Garmin G1000 PFD/MFD displays with real satellite moving map, live AWS Terrarium DEM + ESRI World Imagery 4K/1536² streaming with GPU unsharp-mask sharpening across stitched Swiss Alps, Norwegian Fjords, San Francisco Bay, 50 iconic ocean islands, and 325 km endless optical ocean, temporally reprojected 3D volumetric clouds, towering thunderstorm supercells, and 360° zero-visibility IMC Blind storm penetration with rushing vapor shreds and localized wingtip strobe scatter, level-cruise banking dynamics, hover-expand external flight quick-deck, and spatial procedural aviation Web Audio.',
};

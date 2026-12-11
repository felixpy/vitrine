import type {
  GrandTourWaypoint,
  RealEarthLandRegionId,
  RealEarthRegionSpec,
  RegionPreset,
  RegionSpawnSpec,
} from '../types';

export const REAL_EARTH_REGIONS: Record<RealEarthLandRegionId, RealEarthRegionSpec> = {
  'swiss-alps': {
    id: 'swiss-alps',
    label: 'Swiss Alps',
    icao: 'LSZS',
    waypointName: 'JUNGFRAU',
    worldCenter: { x: 0, z: -12000 },
    sizeMeters: 42000,
    geoCenter: { lat: 46.58, lon: 7.98 },
    description: 'Jungfrau / Eiger / Interlaken / Lake Brienz (4,158 m peaks)',
  },
  'norwegian-fjords': {
    id: 'norwegian-fjords',
    label: 'Norway Fjords',
    icao: 'ENAL',
    waypointName: 'GEIRANGER',
    worldCenter: { x: -36000, z: -12000 },
    sizeMeters: 42000,
    geoCenter: { lat: 62.12, lon: 7.05 },
    description: 'Geirangerfjord / Sunnmøre Alps plunging into deep fjords',
  },
  'sf-bay': {
    id: 'sf-bay',
    label: 'SF Bay',
    icao: 'KSFO',
    waypointName: 'GOLDENGATE',
    worldCenter: { x: 12000, z: 36000 },
    sizeMeters: 42000,
    geoCenter: { lat: 37.82, lon: -122.46 },
    description: 'San Francisco Bay / Marin Headlands / Golden Gate Coast',
  },
} as const;

/** Shared alpine ridge overlap band between Swiss Alps and Norwegian Fjords. */
export const ALPINE_FJORD_BLEND_X = {
  min: -19000,
  max: -15000,
} as const;

/** Shared world bounding box for the stitched 3-region base DEM & satellite atlas (112 km × 112 km). */
export const WORLD_ATLAS_BOUNDS = {
  minX: -66000,
  maxX: 46000,
  minZ: -44000,
  maxZ: 68000,
  sizeMeters: 112000,
  centerX: -10000,
  centerZ: 12000,
  oceanRadiusMeters: 320000,
} as const;

export const REGION_SPAWNS: Record<RegionPreset, RegionSpawnSpec> = {
  'swiss-alps': {
    id: 'swiss-alps',
    label: 'Swiss Alps',
    shortLabel: 'Alps',
    icao: 'LSZS',
    waypointName: 'JUNGFRAU',
    x: 4200,
    z: 1800,
    yaw: 0.34,
    flaps: 0,
  },
  'norwegian-fjords': {
    id: 'norwegian-fjords',
    label: 'Norway Fjords',
    shortLabel: 'Fjords',
    icao: 'ENAL',
    waypointName: 'GEIRANGER',
    x: -29500,
    z: -5500,
    yaw: 0.72,
    flaps: 0,
  },
  'sf-bay': {
    id: 'sf-bay',
    label: 'SF Bay',
    shortLabel: 'SF Bay',
    icao: 'KSFO',
    waypointName: 'GOLDENGATE',
    x: 2500,
    z: 45500,
    yaw: -0.76,
    flaps: 0,
  },
  'open-ocean': {
    id: 'open-ocean',
    label: 'Open Ocean',
    shortLabel: 'Ocean',
    icao: 'KOCN',
    waypointName: 'PACIFIC',
    x: -44000,
    z: 38000,
    yaw: -0.45,
    flaps: 0,
  },
} as const;

export const GRAND_TOUR_WAYPOINTS: readonly GrandTourWaypoint[] = [
  { name: 'JUNGFRAU', icao: 'LSZS', region: 'swiss-alps', x: 0, z: -12000 },
  { name: 'ALP-RIDGE', icao: 'ENAL', region: 'norwegian-fjords', x: -17500, z: -13500 },
  { name: 'GEIRANGER', icao: 'ENAL', region: 'norwegian-fjords', x: -36000, z: -12000 },
  { name: 'PACIFIC', icao: 'KOCN', region: 'open-ocean', x: -44000, z: 38000 },
  { name: 'GOLDENGATE', icao: 'KSFO', region: 'sf-bay', x: 12000, z: 36000 },
  { name: 'STRAIT', icao: 'LSZS', region: 'swiss-alps', x: 11500, z: 12500 },
] as const;

export const SCENIC_TOUR_WAYPOINTS = GRAND_TOUR_WAYPOINTS;

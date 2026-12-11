import { WORLD_ATLAS_BOUNDS } from '../config/regions.catalog';
import type { RealEarthLandRegionId } from '../types';

export const EARTH_CIRCUMFERENCE_M = 40_075_016.685_578_49;
export const DEG2RAD = Math.PI / 180;
export const TILE_PX = 256;

export const TERRARIUM_DEM_URL = (z: number, x: number, y: number): string =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

export const ESRI_IMAGERY_URL = (z: number, x: number, y: number): string =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

export const EOX_FALLBACK_IMAGERY_URL = (z: number, x: number, y: number): string =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`;

export const BASE_DEM_SIZE = 1024;
export const BASE_COLOR_SIZE = 2048;
export const DETAIL_DEM_SIZE = 1536;
export const DETAIL_COLOR_SIZE = 4096;
export const DETAIL_WINDOW_METERS = 22_000;
export const DETAIL_FORWARD_BIAS_M = 5_600;
export const DETAIL_RECENTER_THRESHOLD_M = 3_600;
export const DETAIL_SNAP_METERS = 500;
export const DETAIL_DEM_ROWS_PER_STEP = 256;
export const ARCHIPELAGO_MASK_SIZE = 512;

export const ISLAND_GRID_CELL_M = 19_000;
export const ISLAND_BASE_ZOOM = 11;
export const ISLAND_MID_ZOOM = 12;
export const ISLAND_DETAIL_ZOOM = 13;

export const MAX_CONCURRENT_REQUESTS = 24;
export const TILE_CACHE_MAX_ENTRIES = 480;
export const BASE_FETCH_TIMEOUT_MS = 6_000;
export const DETAIL_FETCH_TIMEOUT_MS = 6_500;
export const READY_RACE_TIMEOUT_MS = 2_400;

export const CLIPMAP_NUM_RINGS = 8;
export const CLIPMAP_HALF_CELLS = 72;
export const CLIPMAP_HOLE_HALF = 36;
export const CLIPMAP_BASE_CELL = 18.5;
export const CLIPMAP_FORWARD_BIAS_M = 5_000;

export const OCEAN_RADIUS = Math.max(WORLD_ATLAS_BOUNDS.oceanRadiusMeters, 325_000);
export const OPEN_OCEAN_BED_Y = -46.0;

export const LAND_REGION_IDS: readonly RealEarthLandRegionId[] = [
  'swiss-alps',
  'norwegian-fjords',
  'sf-bay',
];

export const BASE_ZOOM_BY_REGION: Record<RealEarthLandRegionId, number> = {
  'swiss-alps': 10,
  'norwegian-fjords': 10,
  'sf-bay': 10,
};

export const MID_ZOOM_BY_REGION: Record<RealEarthLandRegionId, number> = {
  'swiss-alps': 12,
  'norwegian-fjords': 12,
  'sf-bay': 12,
};

export const DETAIL_ZOOM_BY_REGION: Record<RealEarthLandRegionId, number> = {
  'swiss-alps': 13,
  'norwegian-fjords': 13,
  'sf-bay': 13,
};

export const REGION_BASE_ZOOMS: Record<RealEarthLandRegionId, readonly number[]> = {
  'swiss-alps': [BASE_ZOOM_BY_REGION['swiss-alps']],
  'norwegian-fjords': [BASE_ZOOM_BY_REGION['norwegian-fjords']],
  'sf-bay': [BASE_ZOOM_BY_REGION['sf-bay']],
};

export const REGION_DETAIL_ZOOMS: Record<RealEarthLandRegionId, readonly number[]> = {
  'swiss-alps': [
    DETAIL_ZOOM_BY_REGION['swiss-alps'],
    MID_ZOOM_BY_REGION['swiss-alps'],
    BASE_ZOOM_BY_REGION['swiss-alps'],
  ],
  'norwegian-fjords': [
    DETAIL_ZOOM_BY_REGION['norwegian-fjords'],
    MID_ZOOM_BY_REGION['norwegian-fjords'],
    BASE_ZOOM_BY_REGION['norwegian-fjords'],
  ],
  'sf-bay': [
    DETAIL_ZOOM_BY_REGION['sf-bay'],
    MID_ZOOM_BY_REGION['sf-bay'],
    BASE_ZOOM_BY_REGION['sf-bay'],
  ],
};

export const ISLAND_ZOOMS_DETAIL_FIRST: readonly number[] = [
  ISLAND_DETAIL_ZOOM,
  ISLAND_MID_ZOOM,
  ISLAND_BASE_ZOOM,
];

export const ISLAND_ZOOMS_BASE_FIRST: readonly number[] = [
  ISLAND_MID_ZOOM,
  ISLAND_BASE_ZOOM,
  ISLAND_DETAIL_ZOOM,
];

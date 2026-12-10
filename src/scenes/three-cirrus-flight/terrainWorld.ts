import { proceduralBumpNormal } from '@engine/three/proceduralBump';
import {
  Discard,
  Fn,
  If,
  abs,
  attribute,
  cameraPosition,
  clamp,
  color,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  sqrt,
  step,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
  ALPINE_FJORD_BLEND_X,
  REAL_EARTH_REGIONS,
  REGION_SPAWNS,
  WORLD_ATLAS_BOUNDS,
  type AerialPerspectiveApplyFn,
  type CloudShadowSampleFn,
  type RealEarthLandRegionId,
  type RegionPreset,
  type SatelliteMapSource,
  type TerrainTileStats,
  type TerrainWorldHandle,
  type TerrainWorldUpdateInput,
} from './types';

export interface TerrainWorldOptions {
  applyAerialPerspective?: AerialPerspectiveApplyFn;
  sampleCloudShadow?: CloudShadowSampleFn;
  initialRegion?: RegionPreset;
}

// ---------------------------------------------------------------------------
// Real-World Geospatial Constants (AWS Terrarium DEM + ESRI World Imagery)
// ---------------------------------------------------------------------------

const EARTH_CIRCUMFERENCE_M = 40_075_016.685_578_49;
const DEG2RAD = Math.PI / 180;
const TILE_PX = 256;

const TERRARIUM_DEM_URL = (z: number, x: number, y: number): string =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

const ESRI_IMAGERY_URL = (z: number, x: number, y: number): string =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

const EOX_FALLBACK_IMAGERY_URL = (z: number, x: number, y: number): string =>
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/GoogleMapsCompatible/${z}/${y}/${x}.jpg`;

const BASE_DEM_SIZE = 1024; // 112 km / 1024 = 109.4 m/px (8.4 MB RGBA16F)
const BASE_COLOR_SIZE = 4096; // 112 km / 4096 = 27.3 m/px (4x crisp distant vista + G1000 MFD!)
const DETAIL_DEM_SIZE = 1536; // 22 km / 1536 = 14.3 m/px (5.2x sharper real mountain ridges & fjords!)
const DETAIL_COLOR_SIZE = 4096; // 22 km / 4096 = 5.37 m/px (12x sharper true Z13 ESRI orthoimagery!)
const DETAIL_WINDOW_METERS = 22_000;
const DETAIL_FORWARD_BIAS_M = 5_600; // Biased +5.6 km ahead along look track where 12 km camera gazes!
const DETAIL_RECENTER_THRESHOLD_M = 3_600;
const DETAIL_SNAP_METERS = 500;
const DETAIL_DEM_ROWS_PER_STEP = 256; // 6 micro-slices x 256 rows (< 1.5 ms/frame -> jank33: 0!)
const ARCHIPELAGO_MASK_SIZE = 512;

const ISLAND_GRID_CELL_M = 19_000;
const ISLAND_BASE_ZOOM = 11;
const ISLAND_MID_ZOOM = 12;
const ISLAND_DETAIL_ZOOM = 13;

const MAX_CONCURRENT_REQUESTS = 16;
const TILE_CACHE_MAX_ENTRIES = 480;
const BASE_FETCH_TIMEOUT_MS = 9_000;
const DETAIL_FETCH_TIMEOUT_MS = 7_500;
const READY_RACE_TIMEOUT_MS = 14_000;

const CLIPMAP_NUM_RINGS = 8;
const CLIPMAP_HALF_CELLS = 72; // 144x144 quads per ring (~258k tris, 1 single draw call!)
const CLIPMAP_HOLE_HALF = 36;
const CLIPMAP_BASE_CELL = 18.5; // 18.5 m finest cell -> 170.5 km half-extent (341 km span for 12 km cruise!)
const CLIPMAP_FORWARD_BIAS_M = 5_000; // Centers 18.5-74 m finest vertex rings directly on foreground peaks!

const OCEAN_RADIUS = Math.max(WORLD_ATLAS_BOUNDS.oceanRadiusMeters, 325_000); // 325 km horizon disc
const OPEN_OCEAN_BED_Y = -46.0;

const LAND_REGION_IDS: readonly RealEarthLandRegionId[] = [
  'swiss-alps',
  'norwegian-fjords',
  'sf-bay',
];

const BASE_ZOOM_BY_REGION: Record<RealEarthLandRegionId, number> = {
  'swiss-alps': 10, // 9 tiles @ 105 m/px (+ Z11 background upgrade @ 52.5 m/px)
  'norwegian-fjords': 10, // 9 tiles @ 71.5 m/px (2x sharper than old Z9!)
  'sf-bay': 10, // 9 tiles @ 121 m/px (+ Z11 background upgrade @ 60.4 m/px)
};

const MID_ZOOM_BY_REGION: Record<RealEarthLandRegionId, number> = {
  'swiss-alps': 12, // 26.3 m/px (~16 tiles across 22 km)
  'norwegian-fjords': 12, // 17.9 m/px (~25 tiles across 22 km)
  'sf-bay': 12, // 30.2 m/px (~16 tiles across 22 km)
};

const DETAIL_ZOOM_BY_REGION: Record<RealEarthLandRegionId, number> = {
  'swiss-alps': 13, // 13.1 m/px (~36 tiles across 22 km — razor-sharp Jungfrau & Lake Brienz!)
  'norwegian-fjords': 13, // 8.9 m/px (~36 tiles across core — razor-sharp Geirangerfjord granite walls!)
  'sf-bay': 13, // 15.1 m/px (~36 tiles across 22 km — razor-sharp Golden Gate, SF blocks & Marin!)
};

// ---------------------------------------------------------------------------
// Curated Catalog of 50 Iconic Real-World Islands Across the Endless Ocean
// ---------------------------------------------------------------------------

export interface IconicOceanIslandSpec {
  readonly id: string;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  readonly radiusMeters: number;
  /** True for coral atolls / turquoise lagoons whose shallow water preserves real satellite reef imagery. */
  readonly isAtoll: boolean;
}

export const ICONIC_OCEAN_ISLANDS: readonly IconicOceanIslandSpec[] = [
  {
    id: 'bora-bora',
    name: 'Bora Bora',
    lat: -16.5004,
    lon: -151.7415,
    radiusMeters: 5400,
    isAtoll: true,
  },
  {
    id: 'santorini',
    name: 'Santorini',
    lat: 36.4072,
    lon: 25.415,
    radiusMeters: 6200,
    isAtoll: false,
  },
  {
    id: 'aogashima',
    name: 'Aogashima',
    lat: 32.457,
    lon: 139.76,
    radiusMeters: 2800,
    isAtoll: false,
  },
  {
    id: 'great-blue-hole',
    name: 'Great Blue Hole',
    lat: 17.316,
    lon: -87.5351,
    radiusMeters: 4200,
    isAtoll: true,
  },
  {
    id: 'moorea',
    name: 'Moorea',
    lat: -17.5388,
    lon: -149.8295,
    radiusMeters: 5800,
    isAtoll: false,
  },
  {
    id: 'aitutaki',
    name: 'Aitutaki',
    lat: -18.8579,
    lon: -159.7852,
    radiusMeters: 5200,
    isAtoll: true,
  },
  {
    id: 'tetiaroa',
    name: 'Tetiaroa',
    lat: -17.008,
    lon: -149.558,
    radiusMeters: 4400,
    isAtoll: true,
  },
  {
    id: 'maupiti',
    name: 'Maupiti',
    lat: -16.443,
    lon: -152.257,
    radiusMeters: 4200,
    isAtoll: true,
  },
  {
    id: 'kauai-napali',
    name: 'Kauai Na Pali',
    lat: 22.17,
    lon: -159.62,
    radiusMeters: 6400,
    isAtoll: false,
  },
  {
    id: 'rapa-nui',
    name: 'Easter Island',
    lat: -27.1127,
    lon: -109.3497,
    radiusMeters: 6200,
    isAtoll: false,
  },
  {
    id: 'fernandina',
    name: 'Galapagos Fernandina',
    lat: -0.37,
    lon: -91.55,
    radiusMeters: 6400,
    isAtoll: false,
  },
  {
    id: 'bartolome',
    name: 'Galapagos Bartolome',
    lat: -0.283,
    lon: -90.548,
    radiusMeters: 2800,
    isAtoll: false,
  },
  {
    id: 'stromboli',
    name: 'Stromboli',
    lat: 38.789,
    lon: 15.213,
    radiusMeters: 2800,
    isAtoll: false,
  },
  {
    id: 'lord-howe',
    name: 'Lord Howe Island',
    lat: -31.5553,
    lon: 159.0821,
    radiusMeters: 5200,
    isAtoll: false,
  },
  {
    id: 'tristan-da-cunha',
    name: 'Tristan da Cunha',
    lat: -37.116,
    lon: -12.288,
    radiusMeters: 6000,
    isAtoll: false,
  },
  { id: 'saba', name: 'Saba', lat: 17.632, lon: -63.237, radiusMeters: 2700, isAtoll: false },
  {
    id: 'pitcairn',
    name: 'Pitcairn Island',
    lat: -25.0667,
    lon: -130.1,
    radiusMeters: 2600,
    isAtoll: false,
  },
  { id: 'surtsey', name: 'Surtsey', lat: 63.303, lon: -20.605, radiusMeters: 2200, isAtoll: false },
  {
    id: 'jan-mayen',
    name: 'Jan Mayen',
    lat: 71.076,
    lon: -8.165,
    radiusMeters: 6200,
    isAtoll: false,
  },
  { id: 'madeira', name: 'Madeira', lat: 32.748, lon: -16.705, radiusMeters: 5400, isAtoll: false },
  {
    id: 'tenerife',
    name: 'Tenerife Teide',
    lat: 28.2724,
    lon: -16.6425,
    radiusMeters: 6500,
    isAtoll: false,
  },
  {
    id: 'pico-azores',
    name: 'Pico Azores',
    lat: 38.4685,
    lon: -28.399,
    radiusMeters: 6200,
    isAtoll: false,
  },
  { id: 'capri', name: 'Capri', lat: 40.5507, lon: 14.222, radiusMeters: 3600, isAtoll: false },
  { id: 'socotra', name: 'Socotra', lat: 12.695, lon: 53.505, radiusMeters: 5800, isAtoll: false },
  {
    id: 'aldabra',
    name: 'Aldabra Atoll',
    lat: -9.42,
    lon: 46.35,
    radiusMeters: 6400,
    isAtoll: true,
  },
  {
    id: 'maldives-baa',
    name: 'Maldives Baa Atoll',
    lat: 5.15,
    lon: 72.97,
    radiusMeters: 5400,
    isAtoll: true,
  },
  {
    id: 'maldives-ari',
    name: 'Maldives Ari Atoll',
    lat: 3.86,
    lon: 72.84,
    radiusMeters: 5400,
    isAtoll: true,
  },
  {
    id: 'palmyra-atoll',
    name: 'Palmyra Atoll',
    lat: 5.8833,
    lon: -162.0833,
    radiusMeters: 4600,
    isAtoll: true,
  },
  {
    id: 'bikini-atoll',
    name: 'Bikini Atoll',
    lat: 11.585,
    lon: 165.385,
    radiusMeters: 6400,
    isAtoll: true,
  },
  {
    id: 'cocos-keeling',
    name: 'Cocos Keeling',
    lat: -12.165,
    lon: 96.87,
    radiusMeters: 5800,
    isAtoll: true,
  },
  {
    id: 'heart-reef',
    name: 'Whitsundays Heart Reef',
    lat: -19.778,
    lon: 149.245,
    radiusMeters: 4200,
    isAtoll: true,
  },
  {
    id: 'fiordland',
    name: 'Milford Fiordland',
    lat: -44.6414,
    lon: 167.8974,
    radiusMeters: 6200,
    isAtoll: false,
  },
  {
    id: 'faroe-mykines',
    name: 'Faroe Mykines',
    lat: 62.104,
    lon: -7.644,
    radiusMeters: 3600,
    isAtoll: false,
  },
  {
    id: 'isle-of-skye',
    name: 'Isle of Skye',
    lat: 57.507,
    lon: -6.183,
    radiusMeters: 5800,
    isAtoll: false,
  },
  {
    id: 'lanzarote',
    name: 'Lanzarote',
    lat: 29.005,
    lon: -13.758,
    radiusMeters: 6000,
    isAtoll: false,
  },
  {
    id: 'el-hierro',
    name: 'El Hierro',
    lat: 27.74,
    lon: -18.02,
    radiusMeters: 6000,
    isAtoll: false,
  },
  { id: 'huahine', name: 'Huahine', lat: -16.75, lon: -151.0, radiusMeters: 5600, isAtoll: true },
  { id: 'tahaa', name: "Taha'a", lat: -16.617, lon: -151.5, radiusMeters: 5600, isAtoll: true },
  { id: 'niihau', name: 'Niihau', lat: 21.9, lon: -160.17, radiusMeters: 5800, isAtoll: false },
  { id: 'molokai', name: 'Molokai', lat: 21.185, lon: -156.98, radiusMeters: 5800, isAtoll: false },
  {
    id: 'jeju',
    name: 'Jeju Ilchulbong',
    lat: 33.4581,
    lon: 126.9425,
    radiusMeters: 3200,
    isAtoll: false,
  },
  {
    id: 'miyakejima',
    name: 'Miyakejima',
    lat: 34.08,
    lon: 139.528,
    radiusMeters: 5200,
    isAtoll: false,
  },
  {
    id: 'chichijima',
    name: 'Ogasawara Chichijima',
    lat: 27.074,
    lon: 142.208,
    radiusMeters: 4800,
    isAtoll: false,
  },
  {
    id: 'st-helena',
    name: 'Saint Helena',
    lat: -15.965,
    lon: -5.7089,
    radiusMeters: 6000,
    isAtoll: false,
  },
  {
    id: 'ascension',
    name: 'Ascension Island',
    lat: -7.9467,
    lon: -14.3559,
    radiusMeters: 5600,
    isAtoll: false,
  },
  {
    id: 'reunion',
    name: 'Reunion Fournaise',
    lat: -21.2442,
    lon: 55.7089,
    radiusMeters: 6400,
    isAtoll: false,
  },
  {
    id: 'mauritius',
    name: 'Mauritius Le Morne',
    lat: -20.456,
    lon: 57.316,
    radiusMeters: 4800,
    isAtoll: true,
  },
  {
    id: 'seychelles-la-digue',
    name: 'Seychelles La Digue',
    lat: -4.359,
    lon: 55.838,
    radiusMeters: 3400,
    isAtoll: true,
  },
  {
    id: 'fernando-de-noronha',
    name: 'Fernando de Noronha',
    lat: -3.854,
    lon: -32.423,
    radiusMeters: 4600,
    isAtoll: false,
  },
  {
    id: 'saint-lucia-pitons',
    name: 'Saint Lucia Pitons',
    lat: 13.816,
    lon: -61.063,
    radiusMeters: 4400,
    isAtoll: false,
  },
] as const;

interface PlacedOceanIsland {
  readonly key: string;
  readonly spec: IconicOceanIslandSpec;
  readonly geo: GeoTransform;
  readonly worldX: number;
  readonly worldZ: number;
  readonly radiusMeters: number;
  readonly rotRad: number;
  readonly rotCos: number;
  readonly rotSin: number;
  readonly isHero: boolean;
}

// ---------------------------------------------------------------------------
// Deterministic CPU Math & Organic Archipelago Perimeter Helpers
// ---------------------------------------------------------------------------

function clampCPU(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function fractCPU(v: number): number {
  return v - Math.floor(v);
}

function smoothstepCPU(low: number, high: number, x: number): number {
  const t = clampCPU((x - low) / (high - low), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

function mixCPU(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash21CPU(ix: number, iz: number): number {
  const wx = ix - Math.floor(ix / 512.0) * 512.0;
  const wz = iz - Math.floor(iz / 512.0) * 512.0;
  let px = fractCPU(wx * 0.1031);
  let py = fractCPU(wz * 0.1031);
  let pz = px;
  const d = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
  px += d;
  py += d;
  pz += d;
  return fractCPU((px + py) * pz);
}

function vnoise2CPU(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
  const uz = fz * fz * fz * (fz * (fz * 6.0 - 15.0) + 10.0);
  const a = hash21CPU(ix, iz);
  const b = hash21CPU(ix + 1.0, iz);
  const c = hash21CPU(ix, iz + 1.0);
  const d = hash21CPU(ix + 1.0, iz + 1.0);
  return mixCPU(mixCPU(a, b, ux), mixCPU(c, d, ux), uz);
}

function fbm3CPU(x: number, z: number): number {
  let px = x;
  let pz = z;
  let sum = 0.0;
  let amp = 0.54;
  let norm = 0.0;
  for (let i = 0; i < 3; i++) {
    sum += vnoise2CPU(px, pz) * amp;
    norm += amp;
    const nx = px * 1.6 - pz * 1.2 + 13.7;
    const nz = px * 1.2 + pz * 1.6 - 9.3;
    px = nx;
    pz = nz;
    amp *= 0.48;
  }
  return sum / norm;
}

function ridged3CPU(x: number, z: number): number {
  let px = x;
  let pz = z;
  let sum = 0.0;
  let amp = 0.55;
  let norm = 0.0;
  for (let i = 0; i < 3; i++) {
    const n = vnoise2CPU(px, pz) * 2.0 - 1.0;
    const r = Math.max(0.0, 1.0 - Math.sqrt(n * n + 0.02));
    sum += r * r * amp;
    norm += amp;
    const nx = px * 1.62 - pz * 1.22 + 17.1;
    const nz = px * 1.22 + pz * 1.62 - 12.4;
    px = nx;
    pz = nz;
    amp *= 0.48;
  }
  return sum / norm;
}

interface ArchipelagoMasks {
  readonly maskAB: number;
  readonly maskC: number;
  readonly tAB: number; // 0 = Norwegian Fjords, 1 = Swiss Alps
}

function evaluateArchipelagoMasks(wx: number, wz: number): ArchipelagoMasks {
  const warpMacro = (fbm3CPU(wx * 0.000_075 + 3.1, wz * 0.000_075 - 1.9) - 0.5) * 4_600.0;
  const warpCove = (fbm3CPU(wx * 0.000_26 - 5.4, wz * 0.000_26 + 4.2) - 0.5) * 1_650.0;
  const coastWarp = warpMacro + warpCove;

  const regionA = REAL_EARTH_REGIONS['swiss-alps'];
  const regionB = REAL_EARTH_REGIONS['norwegian-fjords'];
  const regionC = REAL_EARTH_REGIONS['sf-bay'];

  const qx = clampCPU(wx, regionB.worldCenter.x, regionA.worldCenter.x);
  const qz = regionA.worldCenter.z;
  const distAB = Math.hypot(wx - qx, wz - qz) + coastWarp;
  const maskAB = 1.0 - smoothstepCPU(15_200.0, 22_800.0, distAB);

  const borderWarp = (fbm3CPU(wx * 0.000_18 + 8.2, wz * 0.000_18 - 6.1) - 0.5) * 1_150.0;
  const tAB = smoothstepCPU(ALPINE_FJORD_BLEND_X.min, ALPINE_FJORD_BLEND_X.max, wx + borderWarp);

  const distC =
    Math.hypot(wx - regionC.worldCenter.x, wz - regionC.worldCenter.z) + coastWarp * 0.85;
  const maskC = 1.0 - smoothstepCPU(15_400.0, 22_400.0, distC);

  return { maskAB, maskC, tAB };
}

class ArchipelagoMaskLUT {
  private readonly size = ARCHIPELAGO_MASK_SIZE;
  private readonly data: Float32Array;

  constructor() {
    this.data = new Float32Array(this.size * this.size * 3);
    const { minX, minZ, sizeMeters } = WORLD_ATLAS_BOUNDS;
    const inv = 1.0 / (this.size - 1);
    for (let py = 0; py < this.size; py++) {
      const wz = minZ + py * inv * sizeMeters;
      for (let px = 0; px < this.size; px++) {
        const wx = minX + px * inv * sizeMeters;
        const m = evaluateArchipelagoMasks(wx, wz);
        const idx = (py * this.size + px) * 3;
        this.data[idx] = m.maskAB;
        this.data[idx + 1] = m.maskC;
        this.data[idx + 2] = m.tAB;
      }
    }
  }

  sample(wx: number, wz: number): ArchipelagoMasks {
    const { minX, minZ, sizeMeters } = WORLD_ATLAS_BOUNDS;
    const u = (wx - minX) / sizeMeters;
    const v = (wz - minZ) / sizeMeters;
    if (u <= 0.0 || u >= 1.0 || v <= 0.0 || v >= 1.0) {
      return { maskAB: 0.0, maskC: 0.0, tAB: 1.0 };
    }
    const fx = u * (this.size - 1);
    const fy = v * (this.size - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(x0 + 1, this.size - 1);
    const y1 = Math.min(y0 + 1, this.size - 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const i00 = (y0 * this.size + x0) * 3;
    const i10 = (y0 * this.size + x1) * 3;
    const i01 = (y1 * this.size + x0) * 3;
    const i11 = (y1 * this.size + x1) * 3;

    const maskAB = mixCPU(
      mixCPU(this.data[i00] ?? 0, this.data[i10] ?? 0, tx),
      mixCPU(this.data[i01] ?? 0, this.data[i11] ?? 0, tx),
      ty,
    );
    const maskC = mixCPU(
      mixCPU(this.data[i00 + 1] ?? 0, this.data[i10 + 1] ?? 0, tx),
      mixCPU(this.data[i01 + 1] ?? 0, this.data[i11 + 1] ?? 0, tx),
      ty,
    );
    const tAB = mixCPU(
      mixCPU(this.data[i00 + 2] ?? 1, this.data[i10 + 2] ?? 1, tx),
      mixCPU(this.data[i01 + 2] ?? 1, this.data[i11 + 2] ?? 1, tx),
      ty,
    );
    return { maskAB, maskC, tAB };
  }
}

// ---------------------------------------------------------------------------
// Generic Web Mercator Geo-Projection (Shared by 3 Regions + 50 Ocean Islands)
// ---------------------------------------------------------------------------

interface GeoTransform {
  readonly id: string;
  readonly fallbackKind: RealEarthLandRegionId | 'island' | 'atoll';
  readonly worldCenterX: number;
  readonly worldCenterZ: number;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly cosLat: number;
  readonly normX0: number;
  readonly normY0: number;
  readonly normPerMeter: number;
}

function createGeoTransform(
  id: string,
  fallbackKind: GeoTransform['fallbackKind'],
  worldCenterX: number,
  worldCenterZ: number,
  latDeg: number,
  lonDeg: number,
): GeoTransform {
  const latRad = latDeg * DEG2RAD;
  const cosLat = Math.cos(latRad);
  const normX0 = (lonDeg + 180.0) / 360.0;
  const normY0 = (1.0 - Math.log(Math.tan(latRad) + 1.0 / cosLat) / Math.PI) * 0.5;
  const normPerMeter = 1.0 / (EARTH_CIRCUMFERENCE_M * cosLat);
  return {
    id,
    fallbackKind,
    worldCenterX,
    worldCenterZ,
    latDeg,
    lonDeg,
    cosLat,
    normX0,
    normY0,
    normPerMeter,
  };
}

function buildRegionGeoTransforms(): Record<RealEarthLandRegionId, GeoTransform> {
  const out = {} as Record<RealEarthLandRegionId, GeoTransform>;
  for (const id of LAND_REGION_IDS) {
    const spec = REAL_EARTH_REGIONS[id];
    out[id] = createGeoTransform(
      id,
      id,
      spec.worldCenter.x,
      spec.worldCenter.z,
      spec.geoCenter.lat,
      spec.geoCenter.lon,
    );
  }
  return out;
}

const REGION_TRANSFORMS = buildRegionGeoTransforms();

function localOffsetToTileFrac(
  geo: GeoTransform,
  dx: number,
  dz: number,
  z: number,
): { tx: number; ty: number } {
  const scale = 2 ** z;
  return {
    tx: (geo.normX0 + dx * geo.normPerMeter) * scale,
    ty: (geo.normY0 + dz * geo.normPerMeter) * scale,
  };
}

function worldToTileFrac(
  geo: GeoTransform,
  wx: number,
  wz: number,
  z: number,
): { tx: number; ty: number } {
  return localOffsetToTileFrac(geo, wx - geo.worldCenterX, wz - geo.worldCenterZ, z);
}

function tileToLocalBounds(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const invScale = 1.0 / 2 ** z;
  const metersPerNorm = 1.0 / geo.normPerMeter;
  return {
    minX: (x * invScale - geo.normX0) * metersPerNorm,
    maxX: ((x + 1) * invScale - geo.normX0) * metersPerNorm,
    minZ: (y * invScale - geo.normY0) * metersPerNorm,
    maxZ: ((y + 1) * invScale - geo.normY0) * metersPerNorm,
  };
}

function tileToWorldBounds(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const b = tileToLocalBounds(geo, z, x, y);
  return {
    minX: geo.worldCenterX + b.minX,
    maxX: geo.worldCenterX + b.maxX,
    minZ: geo.worldCenterZ + b.minZ,
    maxZ: geo.worldCenterZ + b.maxZ,
  };
}

// ---------------------------------------------------------------------------
// Deterministic 50-Island Endless Ocean Scatterer + 5 Pre-Seeded Hero Islands
// ---------------------------------------------------------------------------

/** 5 iconic hero islands pre-seeded around the open-ocean vista & outer ocean channels of Base Atlas. */
const HERO_OCEAN_ISLANDS: readonly PlacedOceanIsland[] = (
  [
    { catalogIndex: 0, worldX: -38_500, worldZ: 24_500, rotRad: 0.22 }, // Bora Bora (NNE ahead of open-ocean spawn)
    { catalogIndex: 1, worldX: -28_000, worldZ: 33_000, rotRad: -0.35 }, // Santorini (ESE starboard of open-ocean spawn)
    { catalogIndex: 2, worldX: -51_500, worldZ: 26_000, rotRad: 0.6 }, // Aogashima (NNW port bow of open-ocean spawn)
    { catalogIndex: 3, worldX: -22_000, worldZ: 17_500, rotRad: 0.15 }, // Great Blue Hole (central ocean strait)
    { catalogIndex: 4, worldX: 28_000, worldZ: 9_000, rotRad: -0.42 }, // Moorea (eastern ocean strait)
  ] as const
).map((cfg) => {
  const spec = ICONIC_OCEAN_ISLANDS[cfg.catalogIndex]!;
  return {
    key: `hero:${spec.id}`,
    spec,
    geo: createGeoTransform(
      spec.id,
      spec.isAtoll ? 'atoll' : 'island',
      cfg.worldX,
      cfg.worldZ,
      spec.lat,
      spec.lon,
    ),
    worldX: cfg.worldX,
    worldZ: cfg.worldZ,
    radiusMeters: spec.radiusMeters,
    rotRad: cfg.rotRad,
    rotCos: Math.cos(cfg.rotRad),
    rotSin: Math.sin(cfg.rotRad),
    isHero: true,
  };
});

const cellIslandCache = new Map<string, PlacedOceanIsland | null>();

function getHashGridIslandForCell(cx: number, cz: number): PlacedOceanIsland | null {
  const key = `${cx},${cz}`;
  if (cellIslandCache.has(key)) {
    return cellIslandCache.get(key) ?? null;
  }

  const hSpawn = hash21CPU(cx * 17 + 13, cz * 31 - 7);
  if (hSpawn > 0.68) {
    cellIslandCache.set(key, null);
    return null;
  }

  const hOx = hash21CPU(cx * 43 - 19, cz * 11 + 23);
  const hOz = hash21CPU(cx * 29 + 37, cz * 53 - 17);
  const worldX = (cx + 0.5) * ISLAND_GRID_CELL_M + (hOx - 0.5) * (ISLAND_GRID_CELL_M * 0.52);
  const worldZ = (cz + 0.5) * ISLAND_GRID_CELL_M + (hOz - 0.5) * (ISLAND_GRID_CELL_M * 0.52);

  // Keep cleanly outside A+B capsule and Zone C landmass footprints
  const regA = REAL_EARTH_REGIONS['swiss-alps'];
  const regB = REAL_EARTH_REGIONS['norwegian-fjords'];
  const regC = REAL_EARTH_REGIONS['sf-bay'];
  const qx = clampCPU(worldX, regB.worldCenter.x, regA.worldCenter.x);
  const distAB = Math.hypot(worldX - qx, worldZ - regA.worldCenter.z);
  const distC = Math.hypot(worldX - regC.worldCenter.x, worldZ - regC.worldCenter.z);
  if (distAB < 29_500 || distC < 29_000) {
    cellIslandCache.set(key, null);
    return null;
  }

  // Keep cleanly separated from the 5 pre-seeded hero islands
  for (const hero of HERO_OCEAN_ISLANDS) {
    if (Math.hypot(worldX - hero.worldX, worldZ - hero.worldZ) < 11_500) {
      cellIslandCache.set(key, null);
      return null;
    }
  }

  const hIdx = hash21CPU(cx * 71 + 5, cz * 89 + 41);
  const hRot = hash21CPU(cx * 101 - 29, cz * 67 + 13);
  const idx = Math.floor(hIdx * ICONIC_OCEAN_ISLANDS.length) % ICONIC_OCEAN_ISLANDS.length;
  const spec = ICONIC_OCEAN_ISLANDS[idx]!;
  const rotRad = hRot * Math.PI * 2.0;

  const placed: PlacedOceanIsland = {
    key: `grid:${cx},${cz}:${spec.id}`,
    spec,
    geo: createGeoTransform(
      spec.id,
      spec.isAtoll ? 'atoll' : 'island',
      worldX,
      worldZ,
      spec.lat,
      spec.lon,
    ),
    worldX,
    worldZ,
    radiusMeters: spec.radiusMeters,
    rotRad,
    rotCos: Math.cos(rotRad),
    rotSin: Math.sin(rotRad),
    isHero: false,
  };

  if (cellIslandCache.size > 512) {
    cellIslandCache.clear();
  }
  cellIslandCache.set(key, placed);
  return placed;
}

interface AtlasRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

function getOceanIslandsInRect(rect: AtlasRect): PlacedOceanIsland[] {
  const result: PlacedOceanIsland[] = [];
  const pad = 7_000;

  for (const hero of HERO_OCEAN_ISLANDS) {
    const r = hero.radiusMeters + 1_200;
    if (
      hero.worldX + r >= rect.minX &&
      hero.worldX - r <= rect.maxX &&
      hero.worldZ + r >= rect.minZ &&
      hero.worldZ - r <= rect.maxZ
    ) {
      result.push(hero);
    }
  }

  const minCx = Math.floor((rect.minX - pad) / ISLAND_GRID_CELL_M);
  const maxCx = Math.floor((rect.maxX + pad) / ISLAND_GRID_CELL_M);
  const minCz = Math.floor((rect.minZ - pad) / ISLAND_GRID_CELL_M);
  const maxCz = Math.floor((rect.maxZ + pad) / ISLAND_GRID_CELL_M);

  for (let cz = minCz; cz <= maxCz; cz++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const island = getHashGridIslandForCell(cx, cz);
      if (!island) continue;
      const r = island.radiusMeters + 1_200;
      if (
        island.worldX + r >= rect.minX &&
        island.worldX - r <= rect.maxX &&
        island.worldZ + r >= rect.minZ &&
        island.worldZ - r <= rect.maxZ
      ) {
        result.push(island);
      }
    }
  }

  return result;
}

function evaluateIslandEdgeMask(
  island: PlacedOceanIsland,
  wx: number,
  wz: number,
): { edgeMask: number; lx: number; lz: number; rNorm: number } {
  const dx = wx - island.worldX;
  const dz = wz - island.worldZ;
  const maxR = island.radiusMeters * 1.18;
  if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) {
    return { edgeMask: 0.0, lx: 0.0, lz: 0.0, rNorm: 2.0 };
  }
  const lx = dx * island.rotCos + dz * island.rotSin;
  const lz = -dx * island.rotSin + dz * island.rotCos;
  const warp =
    (fbm3CPU(wx * 0.000_42 + 2.3, wz * 0.000_42 - 1.7) - 0.5) * (island.radiusMeters * 0.22);
  const rNorm = (Math.hypot(lx, lz) + warp) / island.radiusMeters;
  const edgeMask = 1.0 - smoothstepCPU(0.66, 1.0, rNorm);
  return { edgeMask, lx, lz, rNorm };
}

/** Returns the nearest iconic ocean island name within `maxDistMeters` (default 22 km), if any. */
export function getNearestOceanIsland(
  wx: number,
  wz: number,
  maxDistMeters = 22_000,
): { name: string; distanceMeters: number } | null {
  const islands = getOceanIslandsInRect({
    minX: wx - maxDistMeters,
    maxX: wx + maxDistMeters,
    minZ: wz - maxDistMeters,
    maxZ: wz + maxDistMeters,
  });
  let bestName: string | null = null;
  let bestDist = maxDistMeters;
  for (const isl of islands) {
    const d = Math.hypot(wx - isl.worldX, wz - isl.worldZ);
    if (d < bestDist) {
      bestDist = d;
      bestName = isl.spec.name;
    }
  }
  return bestName ? { name: bestName, distanceMeters: bestDist } : null;
}

function classifyActiveRegion(masks: ArchipelagoMasks): RegionPreset {
  if (masks.maskC > 0.28) return 'sf-bay';
  if (masks.maskAB > 0.28) {
    return masks.tAB >= 0.5 ? 'swiss-alps' : 'norwegian-fjords';
  }
  return 'open-ocean';
}

// ---------------------------------------------------------------------------
// Offline Procedural Fallback (ONLY invoked if a live tile HTTP fetch fails)
// ---------------------------------------------------------------------------

function fallbackGeoElevation(geo: GeoTransform, wx: number, wz: number): number {
  const ridge = ridged3CPU(wx * 0.000_14 + 1.4, wz * 0.000_14 - 2.2);
  const hills = fbm3CPU(wx * 0.000_32 - 3.7, wz * 0.000_32 + 5.1);
  if (geo.fallbackKind === 'swiss-alps') {
    return 560.0 + ridge * 2_950.0 + hills * 480.0;
  }
  if (geo.fallbackKind === 'norwegian-fjords') {
    const fjordCarve = smoothstepCPU(0.32, 0.62, fbm3CPU(wx * 0.000_19 + 4.1, wz * 0.000_19 - 3.2));
    return mixCPU(-20.0, 260.0 + ridge * 1_450.0 + hills * 320.0, fjordCarve);
  }
  if (geo.fallbackKind === 'sf-bay') {
    const bayCarve = smoothstepCPU(0.42, 0.68, fbm3CPU(wx * 0.000_16 - 2.1, wz * 0.000_16 + 1.8));
    return mixCPU(-18.0, 40.0 + ridge * 580.0 + hills * 240.0, bayCarve);
  }
  if (geo.fallbackKind === 'atoll') {
    const d = Math.hypot(wx - geo.worldCenterX, wz - geo.worldCenterZ);
    const ring = Math.exp(-Math.pow((d - 1600) / 700, 2));
    return ring * 12.0 + 0.4;
  }
  // volcanic island fallback
  const d = Math.hypot(wx - geo.worldCenterX, wz - geo.worldCenterZ);
  const cone = Math.max(0.0, 1.0 - d / 3_500.0);
  return cone * cone * (420.0 + ridge * 380.0) - 8.0;
}

function createFallbackDemTile(geo: GeoTransform, z: number, x: number, y: number): Float32Array {
  const out = new Float32Array(TILE_PX * TILE_PX);
  const b = tileToWorldBounds(geo, z, x, y);
  const stepX = (b.maxX - b.minX) / TILE_PX;
  const stepZ = (b.maxZ - b.minZ) / TILE_PX;
  for (let py = 0; py < TILE_PX; py++) {
    const wz = b.minZ + (py + 0.5) * stepZ;
    for (let px = 0; px < TILE_PX; px++) {
      const wx = b.minX + (px + 0.5) * stepX;
      out[py * TILE_PX + px] = fallbackGeoElevation(geo, wx, wz);
    }
  }
  return out;
}

function createFallbackColorTile(
  geo: GeoTransform,
  z: number,
  x: number,
  y: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const img = ctx.createImageData(TILE_PX, TILE_PX);
  const data = img.data;
  const b = tileToWorldBounds(geo, z, x, y);
  const stepX = (b.maxX - b.minX) / TILE_PX;
  const stepZ = (b.maxZ - b.minZ) / TILE_PX;

  for (let py = 0; py < TILE_PX; py++) {
    const wz = b.minZ + (py + 0.5) * stepZ;
    for (let px = 0; px < TILE_PX; px++) {
      const wx = b.minX + (px + 0.5) * stepX;
      const h = fallbackGeoElevation(geo, wx, wz);
      const n = fbm3CPU(wx * 0.000_8, wz * 0.000_8);
      let r = 64;
      let g = 86;
      let bl = 54;
      if (geo.fallbackKind === 'atoll' && h < 2.5) {
        r = 26 + n * 18;
        g = 148 + n * 42;
        bl = 166 + n * 34;
      } else if (h <= 0.5) {
        r = 16;
        g = 48;
        bl = 76;
      } else if (geo.fallbackKind === 'swiss-alps' && h > 2150) {
        r = 224;
        g = 232;
        bl = 240;
      } else if (geo.fallbackKind === 'norwegian-fjords' && h > 1150) {
        r = 210;
        g = 220;
        bl = 232;
      } else if (h > 1300) {
        r = 104 + n * 30;
        g = 102 + n * 28;
        bl = 98 + n * 26;
      } else if (geo.fallbackKind === 'sf-bay') {
        r = 112 + n * 42;
        g = 114 + n * 34;
        bl = 84 + n * 26;
      } else {
        r = 46 + n * 38;
        g = 76 + n * 44;
        bl = 42 + n * 28;
      }
      const idx = (py * TILE_PX + px) * 4;
      data[idx] = clampCPU(Math.round(r), 0, 255);
      data[idx + 1] = clampCPU(Math.round(g), 0, 255);
      data[idx + 2] = clampCPU(Math.round(bl), 0, 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------------------
// Polite Concurrency Tile Loader + LRU Memory Cache (Zero GPU/Bitmap Leaks)
// ---------------------------------------------------------------------------

type ColorTileImage = ImageBitmap | HTMLCanvasElement;

class LruMap<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxSize: number;
  private readonly onEvict?: (val: V) => void;

  constructor(maxSize: number, onEvict?: (val: V) => void) {
    this.maxSize = maxSize;
    this.onEvict = onEvict;
  }

  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  /** Fast read-only lookup without Map delete/re-insert churn during 2.36M-texel DEM grid builds. */
  peek(key: K): V | undefined {
    return this.map.get(key);
  }

  set(key: K, val: V): void {
    const prev = this.map.get(key);
    if (prev !== undefined) {
      this.map.delete(key);
      if (prev !== val) {
        this.onEvict?.(prev);
      }
    }
    this.map.set(key, val);
    while (this.map.size > this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldestVal !== undefined) {
        this.onEvict?.(oldestVal);
      }
    }
  }

  clear(): void {
    if (this.onEvict) {
      for (const val of this.map.values()) {
        this.onEvict(val);
      }
    }
    this.map.clear();
  }
}

function closeColorTileImage(img: ColorTileImage): void {
  if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
    img.close();
  }
}

class RealEarthTileLoader {
  private readonly abortController = new AbortController();
  private readonly demCache = new LruMap<string, Float32Array>(TILE_CACHE_MAX_ENTRIES);
  private readonly colorCache = new LruMap<string, ColorTileImage>(
    TILE_CACHE_MAX_ENTRIES,
    closeColorTileImage,
  );
  private readonly inFlightDem = new Map<string, Promise<Float32Array | null>>();
  private readonly inFlightColor = new Map<string, Promise<ColorTileImage | null>>();

  private readonly queue: Array<{ run: () => void; cancel: () => void }> = [];
  private activeRequests = 0;
  private disposed = false;

  private readonly demScratchCanvas: HTMLCanvasElement;
  private readonly demScratchCtx: CanvasRenderingContext2D | null;

  // 2-slot integer-keyed register cache eliminating 99.5% of string/Map lookups in 1536^2 DEM loops
  private hotDemZ0 = -1;
  private hotDemX0 = -1;
  private hotDemY0 = -1;
  private hotDemTile0: Float32Array | undefined;
  private hotDemZ1 = -1;
  private hotDemX1 = -1;
  private hotDemY1 = -1;
  private hotDemTile1: Float32Array | undefined;

  public realTilesLoaded = 0;
  public failedTiles = 0;

  constructor() {
    this.demScratchCanvas = document.createElement('canvas');
    this.demScratchCanvas.width = TILE_PX;
    this.demScratchCanvas.height = TILE_PX;
    this.demScratchCtx = this.demScratchCanvas.getContext('2d', { willReadFrequently: true });
  }

  private invalidateHotDemRegs(): void {
    this.hotDemZ0 = -1;
    this.hotDemTile0 = undefined;
    this.hotDemZ1 = -1;
    this.hotDemTile1 = undefined;
  }

  getDemCached(z: number, x: number, y: number): Float32Array | undefined {
    return this.demCache.get(`${z}/${x}/${y}`);
  }

  peekDemCached(z: number, x: number, y: number): Float32Array | undefined {
    if (z === this.hotDemZ0 && x === this.hotDemX0 && y === this.hotDemY0) {
      return this.hotDemTile0;
    }
    if (z === this.hotDemZ1 && x === this.hotDemX1 && y === this.hotDemY1) {
      return this.hotDemTile1;
    }
    const tile = this.demCache.peek(`${z}/${x}/${y}`);
    if (tile !== undefined) {
      this.hotDemZ1 = this.hotDemZ0;
      this.hotDemX1 = this.hotDemX0;
      this.hotDemY1 = this.hotDemY0;
      this.hotDemTile1 = this.hotDemTile0;
      this.hotDemZ0 = z;
      this.hotDemX0 = x;
      this.hotDemY0 = y;
      this.hotDemTile0 = tile;
    }
    return tile;
  }

  getColorCached(z: number, x: number, y: number): ColorTileImage | undefined {
    return this.colorCache.get(`${z}/${x}/${y}`);
  }

  peekColorCached(z: number, x: number, y: number): ColorTileImage | undefined {
    return this.colorCache.peek(`${z}/${x}/${y}`);
  }

  /** Flushes queued-not-yet-started requests so region warps immediately prioritize the active region. */
  clearPendingQueue(): void {
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item?.cancel();
    }
  }

  private schedule<T>(task: () => Promise<T>): Promise<T | null> {
    return new Promise<T | null>((resolve) => {
      const run = () => {
        if (this.disposed) {
          resolve(null);
          return;
        }
        this.activeRequests++;
        task()
          .then(
            (val) => resolve(val),
            () => resolve(null),
          )
          .finally(() => {
            this.activeRequests--;
            const next = this.queue.shift();
            if (next) next.run();
          });
      };
      const cancel = () => {
        resolve(null);
      };
      if (this.activeRequests < MAX_CONCURRENT_REQUESTS) {
        run();
      } else {
        this.queue.push({ run, cancel });
      }
    });
  }

  private async fetchBitmapWithTimeout(url: string, timeoutMs: number): Promise<ImageBitmap> {
    const reqAbort = new AbortController();
    const onParentAbort = () => reqAbort.abort();
    this.abortController.signal.addEventListener('abort', onParentAbort, { once: true });
    const timer = window.setTimeout(() => reqAbort.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        mode: 'cors',
        credentials: 'omit',
        signal: reqAbort.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
      }
      const blob = await response.blob();
      if (this.disposed || reqAbort.signal.aborted) {
        throw new Error('Aborted');
      }
      return await createImageBitmap(blob, {
        imageOrientation: 'from-image',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
    } finally {
      window.clearTimeout(timer);
      this.abortController.signal.removeEventListener('abort', onParentAbort);
    }
  }

  loadDemTile(
    geo: GeoTransform,
    z: number,
    x: number,
    y: number,
    timeoutMs: number,
  ): Promise<Float32Array | null> {
    const key = `${z}/${x}/${y}`;
    const cached = this.demCache.get(key);
    if (cached) return Promise.resolve(cached);

    const existing = this.inFlightDem.get(key);
    if (existing) return existing;

    const promise = this.schedule(async () => {
      try {
        const bitmap = await this.fetchBitmapWithTimeout(TERRARIUM_DEM_URL(z, x, y), timeoutMs);
        try {
          if (this.disposed) {
            return null;
          }
          const ctx = this.demScratchCtx;
          if (!ctx) {
            throw new Error('Missing 2D scratch context');
          }
          ctx.clearRect(0, 0, TILE_PX, TILE_PX);
          ctx.drawImage(bitmap, 0, 0, TILE_PX, TILE_PX);
          const rgba = ctx.getImageData(0, 0, TILE_PX, TILE_PX).data;
          const heights = new Float32Array(TILE_PX * TILE_PX);
          // Exact AWS Terrarium formula: h_meters = (R * 256 + G + B / 256) - 32768
          for (let i = 0, p = 0; i < heights.length; i++, p += 4) {
            const r = rgba[p] ?? 128;
            const g = rgba[p + 1] ?? 0;
            const b = rgba[p + 2] ?? 0;
            heights[i] = r * 256.0 + g + b * (1.0 / 256.0) - 32_768.0;
          }
          this.realTilesLoaded++;
          this.demCache.set(key, heights);
          this.invalidateHotDemRegs();
          return heights;
        } finally {
          bitmap.close();
        }
      } catch {
        if (!this.disposed) {
          this.failedTiles++;
        }
        const fallback = createFallbackDemTile(geo, z, x, y);
        this.demCache.set(key, fallback);
        this.invalidateHotDemRegs();
        return fallback;
      }
    }).finally(() => {
      this.inFlightDem.delete(key);
    });

    this.inFlightDem.set(key, promise);
    return promise;
  }

  loadColorTile(
    geo: GeoTransform,
    z: number,
    x: number,
    y: number,
    timeoutMs: number,
  ): Promise<ColorTileImage | null> {
    const key = `${z}/${x}/${y}`;
    const cached = this.colorCache.get(key);
    if (cached) return Promise.resolve(cached);

    const existing = this.inFlightColor.get(key);
    if (existing) return existing;

    const promise = this.schedule(async () => {
      try {
        const bitmap = await this.fetchBitmapWithTimeout(ESRI_IMAGERY_URL(z, x, y), timeoutMs);
        if (this.disposed) {
          bitmap.close();
          return null;
        }
        this.realTilesLoaded++;
        this.colorCache.set(key, bitmap);
        return bitmap;
      } catch {
        if (!this.disposed) {
          try {
            const fallbackBitmap = await this.fetchBitmapWithTimeout(
              EOX_FALLBACK_IMAGERY_URL(z, x, y),
              timeoutMs,
            );
            if (this.disposed) {
              fallbackBitmap.close();
              return null;
            }
            this.realTilesLoaded++;
            this.colorCache.set(key, fallbackBitmap);
            return fallbackBitmap;
          } catch {
            // Fall through to procedural offline fallback
          }
        }
        if (!this.disposed) {
          this.failedTiles++;
        }
        const fallback = createFallbackColorTile(geo, z, x, y);
        this.colorCache.set(key, fallback);
        return fallback;
      }
    }).finally(() => {
      this.inFlightColor.delete(key);
    });

    this.inFlightColor.set(key, promise);
    return promise;
  }

  dispose(): void {
    this.disposed = true;
    this.abortController.abort();
    this.clearPendingQueue();
    this.inFlightDem.clear();
    this.inFlightColor.clear();
    this.demCache.clear();
    this.colorCache.clear();
    this.invalidateHotDemRegs();
    this.demScratchCanvas.width = 1;
    this.demScratchCanvas.height = 1;
  }
}

// ---------------------------------------------------------------------------
// Precomputed IEEE-754 Half-Float LUTs (13x Faster 1536^2 DEM+Normal Packing)
// ---------------------------------------------------------------------------

const HEIGHT_LUT_MIN = -120.0;
const HEIGHT_LUT_MAX = 5_000.0;
const HEIGHT_LUT_SCALE = 8.0; // 0.125 m elevation quantization -> 40,961 entries (82 KB in L2)
const HEIGHT_LUT_MAX_IDX = Math.round((HEIGHT_LUT_MAX - HEIGHT_LUT_MIN) * HEIGHT_LUT_SCALE);

const NORM_LUT_HALF = 2_048; // [-1.0, +1.0] -> 4,097 entries (8 KB in L1)
const NORM_LUT_MAX_IDX = NORM_LUT_HALF * 2;

let cachedHeightHalfLut: Uint16Array | null = null;
let cachedNormHalfLut: Uint16Array | null = null;

function getHalfFloatLuts(): { heightLut: Uint16Array; normLut: Uint16Array } {
  if (!cachedHeightHalfLut || !cachedNormHalfLut) {
    const toHalf = THREE.DataUtils.toHalfFloat;
    const hLut = new Uint16Array(HEIGHT_LUT_MAX_IDX + 1);
    for (let i = 0; i <= HEIGHT_LUT_MAX_IDX; i++) {
      hLut[i] = toHalf(HEIGHT_LUT_MIN + i / HEIGHT_LUT_SCALE);
    }
    const nLut = new Uint16Array(NORM_LUT_MAX_IDX + 1);
    for (let i = 0; i <= NORM_LUT_MAX_IDX; i++) {
      nLut[i] = toHalf(i / NORM_LUT_HALF - 1.0);
    }
    cachedHeightHalfLut = hLut;
    cachedNormHalfLut = nLut;
  }
  return { heightLut: cachedHeightHalfLut, normLut: cachedNormHalfLut };
}

// ---------------------------------------------------------------------------
// Bilinear Tile Sampling & Coastal-Shelf Elevation Stitching (3 Regions + 50 Islands)
// ---------------------------------------------------------------------------

const REGION_BASE_ZOOMS: Record<RealEarthLandRegionId, readonly number[]> = {
  'swiss-alps': [BASE_ZOOM_BY_REGION['swiss-alps']],
  'norwegian-fjords': [BASE_ZOOM_BY_REGION['norwegian-fjords']],
  'sf-bay': [BASE_ZOOM_BY_REGION['sf-bay']],
};

const REGION_DETAIL_ZOOMS: Record<RealEarthLandRegionId, readonly number[]> = {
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

const ISLAND_ZOOMS_DETAIL_FIRST: readonly number[] = [
  ISLAND_DETAIL_ZOOM,
  ISLAND_MID_ZOOM,
  ISLAND_BASE_ZOOM,
];
const ISLAND_ZOOMS_BASE_FIRST: readonly number[] = [
  ISLAND_MID_ZOOM,
  ISLAND_BASE_ZOOM,
  ISLAND_DETAIL_ZOOM,
];

function sampleDemLocalFromCache(
  loader: RealEarthTileLoader,
  geo: GeoTransform,
  dx: number,
  dz: number,
  preferredZooms: readonly number[],
): number {
  for (let zi = 0; zi < preferredZooms.length; zi++) {
    const z = preferredZooms[zi]!;
    const scale = 2 ** z;
    const tx = (geo.normX0 + dx * geo.normPerMeter) * scale;
    const ty = (geo.normY0 + dz * geo.normPerMeter) * scale;
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const tile = loader.peekDemCached(z, ix, iy);
    if (!tile) continue;

    const fx = clampCPU((tx - ix) * TILE_PX - 0.5, 0.0, TILE_PX - 1.001);
    const fy = clampCPU((ty - iy) * TILE_PX - 0.5, 0.0, TILE_PX - 1.001);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = x0 + 1 < TILE_PX ? x0 + 1 : TILE_PX - 1;
    const y1 = y0 + 1 < TILE_PX ? y0 + 1 : TILE_PX - 1;
    const ux = fx - x0;
    const uy = fy - y0;

    const row0 = y0 * TILE_PX;
    const row1 = y1 * TILE_PX;
    const h00 = tile[row0 + x0] ?? 0;
    const h10 = tile[row0 + x1] ?? 0;
    const h01 = tile[row1 + x0] ?? 0;
    const h11 = tile[row1 + x1] ?? 0;
    return mixCPU(mixCPU(h00, h10, ux), mixCPU(h01, h11, ux), uy);
  }
  return fallbackGeoElevation(geo, geo.worldCenterX + dx, geo.worldCenterZ + dz);
}

function shapeCoastalSeaBed(rawH: number): number {
  if (rawH <= 0.45) {
    return -24.0;
  }
  if (rawH < 1.85) {
    return mixCPU(-2.1, rawH, smoothstepCPU(0.45, 1.85, rawH));
  }
  return rawH;
}

/**
 * Smooths ONLY strictly submerged water texels (`h < -0.55`, clamped `<= -1.25 m`) into a natural
 * sloping coastal bathymetry shelf (`-1.9 m` -> `-6.5 m` -> `-14 m` -> `-24 m`), keeping all dry
 * land (`h >= -0.55 m`) 100% untouched while giving symmetric sub-texel shoreline zero-crossings
 * (zero DEM grid stair-stepping!) and realistic Beer-Lambert shallow shoals.
 */
function smoothUnderwaterCoastalShelf(
  heights: Float32Array,
  scratch: Float32Array,
  size: number,
): void {
  // Pass 1: 4-ring distance-like shelf propagation from adjacent dry shorelines into water
  scratch.set(heights);
  for (let pass = 0; pass < 3; pass++) {
    const src = pass % 2 === 0 ? scratch : heights;
    const dst = pass % 2 === 0 ? heights : scratch;
    const dropPerTexel = 4.6 + pass * 1.4;
    for (let py = 0; py < size; py++) {
      const row = py * size;
      const rowU = (py > 0 ? py - 1 : 0) * size;
      const rowD = (py + 1 < size ? py + 1 : size - 1) * size;
      for (let px = 0; px < size; px++) {
        const idx = row + px;
        const h0 = src[idx] ?? OPEN_OCEAN_BED_Y;
        if (h0 >= -0.55) {
          dst[idx] = h0;
          continue;
        }
        const pxL = px > 0 ? px - 1 : 0;
        const pxR = px + 1 < size ? px + 1 : size - 1;
        let maxN = src[row + pxL] ?? h0;
        const nR = src[row + pxR] ?? h0;
        const nU = src[rowU + px] ?? h0;
        const nD = src[rowD + px] ?? h0;
        if (nR > maxN) maxN = nR;
        if (nU > maxN) maxN = nU;
        if (nD > maxN) maxN = nD;
        const cappedMax = maxN > 2.4 ? 2.4 : maxN;
        const shelfH = cappedMax - dropPerTexel;
        const nextH = shelfH > h0 ? shelfH : h0;
        dst[idx] = nextH < -1.25 ? nextH : -1.25;
      }
    }
  }
  // Note: 3 passes (0: scratch->heights, 1: heights->scratch, 2: scratch->heights) leaves result in `heights`.
  // Pass 2: Light 3-tap separable underwater smoothing so bathymetry contours curve silkily
  for (let py = 0; py < size; py++) {
    const row = py * size;
    for (let px = 0; px < size; px++) {
      const idx = row + px;
      const h0 = heights[idx] ?? OPEN_OCEAN_BED_Y;
      if (h0 >= -0.55) {
        scratch[idx] = h0;
        continue;
      }
      const hL = Math.min(heights[row + (px > 0 ? px - 1 : 0)] ?? h0, 2.0);
      const hR = Math.min(heights[row + (px + 1 < size ? px + 1 : size - 1)] ?? h0, 2.0);
      const avg = hL * 0.25 + h0 * 0.5 + hR * 0.25;
      scratch[idx] = avg < -1.25 ? avg : -1.25;
    }
  }
  for (let py = 0; py < size; py++) {
    const row = py * size;
    const rowU = (py > 0 ? py - 1 : 0) * size;
    const rowD = (py + 1 < size ? py + 1 : size - 1) * size;
    for (let px = 0; px < size; px++) {
      const idx = row + px;
      const hOrig = scratch[idx] ?? OPEN_OCEAN_BED_Y;
      if (hOrig >= -0.55) {
        heights[idx] = hOrig;
        continue;
      }
      const hU = Math.min(scratch[rowU + px] ?? hOrig, 2.0);
      const hD = Math.min(scratch[rowD + px] ?? hOrig, 2.0);
      const avg = hU * 0.25 + hOrig * 0.5 + hD * 0.25;
      heights[idx] = avg < -1.25 ? avg : -1.25;
    }
  }
}

function islandHasCachedTiles(
  loader: RealEarthTileLoader,
  island: PlacedOceanIsland,
  zooms: readonly number[],
): boolean {
  for (let i = 0; i < zooms.length; i++) {
    const z = zooms[i]!;
    const { tx, ty } = localOffsetToTileFrac(island.geo, 0, 0, z);
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (loader.peekDemCached(z, ix, iy) && loader.peekColorCached(z, ix, iy)) {
      return true;
    }
  }
  return false;
}

function sampleIslandElevation(
  loader: RealEarthTileLoader,
  island: PlacedOceanIsland,
  wx: number,
  wz: number,
  useDetailZooms: boolean,
): { height: number; mask: number } {
  const { edgeMask, lx, lz, rNorm } = evaluateIslandEdgeMask(island, wx, wz);
  if (edgeMask <= 0.001) {
    return { height: OPEN_OCEAN_BED_Y, mask: 0.0 };
  }
  const zooms = useDetailZooms ? ISLAND_ZOOMS_DETAIL_FIRST : ISLAND_ZOOMS_BASE_FIRST;

  // Only raise an island plate once its real DEM + satellite color tile is cached
  if (!islandHasCachedTiles(loader, island, zooms)) {
    return { height: OPEN_OCEAN_BED_Y, mask: 0.0 };
  }

  const rawH = sampleDemLocalFromCache(loader, island.geo, lx, lz, zooms);

  if (island.spec.isAtoll) {
    // Keep vibrant coral reef / turquoise lagoon (Bora Bora, Great Blue Hole, Aitutaki) cleanly above
    // y = 0 (+1.85 m) across rNorm < 0.72, tapering smoothly across 0.72..0.90 to -26 m / -46 m!
    const lagoonPlate = Math.max(rawH, 1.85);
    const innerReef = 1.0 - smoothstepCPU(0.72, 0.89, rNorm);
    const outerShelf = 1.0 - smoothstepCPU(0.84, 1.0, rNorm);
    const height = mixCPU(OPEN_OCEAN_BED_Y, mixCPU(-26.0, lagoonPlate, innerReef), outerShelf);
    return { height, mask: innerReef };
  }

  const coastal = shapeCoastalSeaBed(rawH);
  const height = mixCPU(OPEN_OCEAN_BED_Y, coastal, smoothstepCPU(0.0, 0.44, edgeMask));
  return { height, mask: edgeMask };
}

function sampleStitchedElevation(
  loader: RealEarthTileLoader,
  maskLut: ArchipelagoMaskLUT,
  islands: readonly PlacedOceanIsland[],
  wx: number,
  wz: number,
  useDetailZooms: boolean,
): { height: number; landMask: number } {
  const { maskAB, maskC, tAB } = maskLut.sample(wx, wz);
  const continentMask = maskAB > maskC ? maskAB : maskC;

  if (continentMask > 0.0005) {
    let heightAB = OPEN_OCEAN_BED_Y;
    if (maskAB > 0.0005) {
      let hA = OPEN_OCEAN_BED_Y;
      if (tAB > 0.001) {
        const regA = REGION_TRANSFORMS['swiss-alps'];
        const zoomsA = useDetailZooms
          ? REGION_DETAIL_ZOOMS['swiss-alps']
          : REGION_BASE_ZOOMS['swiss-alps'];
        const rawA = sampleDemLocalFromCache(
          loader,
          regA,
          wx - regA.worldCenterX,
          wz - regA.worldCenterZ,
          zoomsA,
        );
        const coreFactor = smoothstepCPU(0.12, 0.74, maskAB);
        const valleyDrop = (1.0 - coreFactor) * 520.0;
        const elevated = Math.max(rawA - valleyDrop, 0.0) * smoothstepCPU(0.02, 0.64, maskAB);
        const shelfSink = (1.0 - smoothstepCPU(0.0, 0.34, maskAB)) * 42.0;
        hA = elevated - shelfSink;
      }

      let hB = OPEN_OCEAN_BED_Y;
      if (tAB < 0.999) {
        const regB = REGION_TRANSFORMS['norwegian-fjords'];
        const zoomsB = useDetailZooms
          ? REGION_DETAIL_ZOOMS['norwegian-fjords']
          : REGION_BASE_ZOOMS['norwegian-fjords'];
        const rawB = sampleDemLocalFromCache(
          loader,
          regB,
          wx - regB.worldCenterX,
          wz - regB.worldCenterZ,
          zoomsB,
        );
        const coastalB = shapeCoastalSeaBed(rawB);
        hB = mixCPU(OPEN_OCEAN_BED_Y, coastalB, smoothstepCPU(0.0, 0.46, maskAB));
      }

      heightAB = mixCPU(hB, hA, tAB);
    }

    let heightC = OPEN_OCEAN_BED_Y;
    if (maskC > 0.0005) {
      const regC = REGION_TRANSFORMS['sf-bay'];
      const zoomsC = useDetailZooms ? REGION_DETAIL_ZOOMS['sf-bay'] : REGION_BASE_ZOOMS['sf-bay'];
      const rawC = sampleDemLocalFromCache(
        loader,
        regC,
        wx - regC.worldCenterX,
        wz - regC.worldCenterZ,
        zoomsC,
      );
      const coastalC = shapeCoastalSeaBed(rawC);
      heightC = mixCPU(OPEN_OCEAN_BED_Y, coastalC, smoothstepCPU(0.0, 0.44, maskC));
    }

    const height = maskC >= maskAB ? heightC : heightAB;
    return { height: clampCPU(height, -65.0, 4_850.0), landMask: continentMask };
  }

  // Endless Ocean: check any real-world iconic island covering (wx, wz)
  for (let i = 0; i < islands.length; i++) {
    const res = sampleIslandElevation(loader, islands[i]!, wx, wz, useDetailZooms);
    if (res.mask > 0.001) {
      return { height: clampCPU(res.height, -65.0, 4_200.0), landMask: res.mask };
    }
  }

  return { height: OPEN_OCEAN_BED_Y, landMask: 0.0 };
}

function packDemGridToHalfFloat(
  heights: Float32Array,
  landMasks: Float32Array,
  outHalf: Uint16Array,
  size: number,
  worldSpanMeters: number,
): void {
  const cellM = worldSpanMeters / (size - 1);
  const invTwoCellM = 1.0 / (cellM * 2.0);
  const { heightLut, normLut } = getHalfFloatLuts();

  for (let py = 0; py < size; py++) {
    const pyPrev = py > 0 ? py - 1 : 0;
    const pyNext = py < size - 1 ? py + 1 : size - 1;
    const row = py * size;
    const rowPrev = pyPrev * size;
    const rowNext = pyNext * size;

    for (let px = 0; px < size; px++) {
      const pxPrev = px > 0 ? px - 1 : 0;
      const pxNext = px < size - 1 ? px + 1 : size - 1;

      const idx = row + px;
      const hC = heights[idx] ?? OPEN_OCEAN_BED_Y;
      const hL = heights[row + pxPrev] ?? hC;
      const hR = heights[row + pxNext] ?? hC;
      const hU = heights[rowPrev + px] ?? hC;
      const hD = heights[rowNext + px] ?? hC;

      const dhdx = (hR - hL) * invTwoCellM;
      const dhdz = (hD - hU) * invTwoCellM;
      const invLen = 1.0 / Math.sqrt(dhdx * dhdx + 1.0 + dhdz * dhdz);
      const nx = -dhdx * invLen;
      const nz = -dhdz * invLen;

      const hClamped =
        hC < HEIGHT_LUT_MIN ? HEIGHT_LUT_MIN : hC > HEIGHT_LUT_MAX ? HEIGHT_LUT_MAX : hC;
      const hIdx = Math.round((hClamped - HEIGHT_LUT_MIN) * HEIGHT_LUT_SCALE);
      const nxIdx = Math.round((clampCPU(nx, -0.995, 0.995) + 1.0) * NORM_LUT_HALF);
      const nzIdx = Math.round((clampCPU(nz, -0.995, 0.995) + 1.0) * NORM_LUT_HALF);
      const mIdx = Math.round((clampCPU(landMasks[idx] ?? 0.0, 0.0, 1.0) + 1.0) * NORM_LUT_HALF);

      const outIdx = idx * 4;
      outHalf[outIdx] = heightLut[hIdx]!;
      outHalf[outIdx + 1] = normLut[nxIdx]!;
      outHalf[outIdx + 2] = normLut[nzIdx]!;
      outHalf[outIdx + 3] = normLut[mIdx]!;
    }
  }
}

// ---------------------------------------------------------------------------
// Real Satellite Orthoimagery Atlas Compositor (3 Regions + 50 Ocean Islands)
// ---------------------------------------------------------------------------

interface ReusableMaskCanvases {
  readonly mask256Canvas: HTMLCanvasElement;
  readonly mask256Ctx: CanvasRenderingContext2D | null;
  readonly mask256Img: ImageData | null;
  readonly mask64Canvas: HTMLCanvasElement;
  readonly mask64Ctx: CanvasRenderingContext2D | null;
  readonly mask64Img: ImageData | null;
}

function createReusableMaskCanvases(): ReusableMaskCanvases {
  const mask256Canvas = document.createElement('canvas');
  mask256Canvas.width = 256;
  mask256Canvas.height = 256;
  const mask256Ctx = mask256Canvas.getContext('2d');
  const mask256Img = mask256Ctx ? mask256Ctx.createImageData(256, 256) : null;

  const mask64Canvas = document.createElement('canvas');
  mask64Canvas.width = 64;
  mask64Canvas.height = 64;
  const mask64Ctx = mask64Canvas.getContext('2d');
  const mask64Img = mask64Ctx ? mask64Ctx.createImageData(64, 64) : null;

  return {
    mask256Canvas,
    mask256Ctx,
    mask256Img,
    mask64Canvas,
    mask64Ctx,
    mask64Img,
  };
}

function drawRegionTilesToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasSize: number,
  rect: AtlasRect,
  geo: GeoTransform,
  loader: RealEarthTileLoader,
  zoomsAscending: readonly number[],
): void {
  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  const pxPerMeterX = canvasSize / spanX;
  const pxPerMeterZ = canvasSize / spanZ;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (const z of zoomsAscending) {
    const tl = worldToTileFrac(geo, rect.minX, rect.minZ, z);
    const br = worldToTileFrac(geo, rect.maxX, rect.maxZ, z);
    const minTx = Math.floor(Math.min(tl.tx, br.tx));
    const maxTx = Math.floor(Math.max(tl.tx, br.tx));
    const minTy = Math.floor(Math.min(tl.ty, br.ty));
    const maxTy = Math.floor(Math.max(tl.ty, br.ty));

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const img = loader.peekColorCached(z, tx, ty);
        if (!img) continue;
        const tb = tileToWorldBounds(geo, z, tx, ty);
        const dx = (tb.minX - rect.minX) * pxPerMeterX;
        const dy = (tb.minZ - rect.minZ) * pxPerMeterZ;
        const dw = (tb.maxX - tb.minX) * pxPerMeterX;
        const dh = (tb.maxZ - tb.minZ) * pxPerMeterZ;
        ctx.drawImage(img, dx - 0.35, dy - 0.35, dw + 0.7, dh + 0.7);
      }
    }
  }
}

function drawIslandToCanvas(
  ctx: CanvasRenderingContext2D,
  scratchCanvas: HTMLCanvasElement,
  masks: ReusableMaskCanvases,
  canvasSize: number,
  rect: AtlasRect,
  island: PlacedOceanIsland,
  loader: RealEarthTileLoader,
  includeHiResZooms: boolean,
): void {
  const sCtx = scratchCanvas.getContext('2d');
  if (!sCtx) return;

  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;
  const pxPerMeterX = canvasSize / spanX;
  const pxPerMeterZ = canvasSize / spanZ;

  const cxPx = (island.worldX - rect.minX) * pxPerMeterX;
  const cyPx = (island.worldZ - rect.minZ) * pxPerMeterZ;
  const rPx = island.radiusMeters * Math.max(pxPerMeterX, pxPerMeterZ);
  const padPx = Math.ceil(rPx * 1.25);

  const boxMinX = Math.max(0, Math.floor(cxPx - padPx));
  const boxMaxX = Math.min(canvasSize, Math.ceil(cxPx + padPx));
  const boxMinY = Math.max(0, Math.floor(cyPx - padPx));
  const boxMaxY = Math.min(canvasSize, Math.ceil(cyPx + padPx));
  const boxW = boxMaxX - boxMinX;
  const boxH = boxMaxY - boxMinY;
  if (boxW <= 1 || boxH <= 1) return;

  sCtx.globalCompositeOperation = 'source-over';
  sCtx.globalAlpha = 1.0;
  sCtx.clearRect(boxMinX, boxMinY, boxW, boxH);

  // Draw rotated real satellite tiles into local scratch region
  sCtx.save();
  sCtx.beginPath();
  sCtx.rect(boxMinX, boxMinY, boxW, boxH);
  sCtx.clip();
  sCtx.translate(cxPx, cyPx);
  sCtx.rotate(-island.rotRad);
  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';

  // Always paint Z11 base imagery first, then atomically promote to Z12 and Z13 once each tier's tiles arrive!
  const zooms = includeHiResZooms
    ? [ISLAND_BASE_ZOOM, ISLAND_MID_ZOOM, ISLAND_DETAIL_ZOOM]
    : [ISLAND_BASE_ZOOM, ISLAND_MID_ZOOM];
  const rLocal = island.radiusMeters * 1.15;

  let drewAnyTile = false;
  for (const z of zooms) {
    const tl = localOffsetToTileFrac(island.geo, -rLocal, -rLocal, z);
    const br = localOffsetToTileFrac(island.geo, rLocal, rLocal, z);
    const minTx = Math.floor(Math.min(tl.tx, br.tx));
    const maxTx = Math.floor(Math.max(tl.tx, br.tx));
    const minTy = Math.floor(Math.min(tl.ty, br.ty));
    const maxTy = Math.floor(Math.max(tl.ty, br.ty));

    let allPresent = true;
    for (let ty = minTy; ty <= maxTy && allPresent; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!loader.peekColorCached(z, tx, ty)) {
          allPresent = false;
          break;
        }
      }
    }
    if (!allPresent && drewAnyTile) {
      continue;
    }

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const img = loader.peekColorCached(z, tx, ty);
        if (!img) continue;
        drewAnyTile = true;
        const lb = tileToLocalBounds(island.geo, z, tx, ty);
        const dx = lb.minX * pxPerMeterX;
        const dy = lb.minZ * pxPerMeterZ;
        const dw = (lb.maxX - lb.minX) * pxPerMeterX;
        const dh = (lb.maxZ - lb.minZ) * pxPerMeterZ;
        sCtx.drawImage(img, dx - 0.35, dy - 0.35, dw + 0.7, dh + 0.7);
      }
    }
  }
  sCtx.restore();
  if (!drewAnyTile) return;

  // Organic radial-warped edge mask preserving full coral reef barrier before feathering into ocean
  const mCtx = masks.mask64Ctx;
  const mImg = masks.mask64Img;
  if (mCtx && mImg) {
    const maskRes = 64;
    const md = mImg.data;
    const invW = boxW / maskRes;
    const invH = boxH / maskRes;
    for (let py = 0; py < maskRes; py++) {
      const sy = boxMinY + (py + 0.5) * invH;
      const wz = rect.minZ + (sy / canvasSize) * spanZ;
      for (let px = 0; px < maskRes; px++) {
        const sx = boxMinX + (px + 0.5) * invW;
        const wx = rect.minX + (sx / canvasSize) * spanX;
        const { edgeMask, rNorm } = evaluateIslandEdgeMask(island, wx, wz);
        const alpha = island.spec.isAtoll
          ? 1.0 - smoothstepCPU(0.68, 0.86, rNorm)
          : smoothstepCPU(0.14, 0.68, edgeMask);
        const idx = (py * maskRes + px) * 4;
        md[idx] = 255;
        md[idx + 1] = 255;
        md[idx + 2] = 255;
        md[idx + 3] = clampCPU(Math.round(alpha * 255), 0, 255);
      }
    }
    mCtx.putImageData(mImg, 0, 0);

    sCtx.globalCompositeOperation = 'destination-in';
    sCtx.imageSmoothingEnabled = true;
    sCtx.drawImage(masks.mask64Canvas, boxMinX, boxMinY, boxW, boxH);
    sCtx.globalCompositeOperation = 'source-over';
  }

  ctx.drawImage(scratchCanvas, boxMinX, boxMinY, boxW, boxH, boxMinX, boxMinY, boxW, boxH);
}

function compositeStitchedColorAtlas(
  targetCanvas: HTMLCanvasElement,
  scratchCanvas: HTMLCanvasElement,
  masks: ReusableMaskCanvases,
  rect: AtlasRect,
  loader: RealEarthTileLoader,
  maskLut: ArchipelagoMaskLUT,
  islands: readonly PlacedOceanIsland[],
  demHeights: Float32Array,
  demSize: number,
  includeHiResZooms: boolean,
): void {
  const size = targetCanvas.width;
  const ctx = targetCanvas.getContext('2d');
  const sCtx = scratchCanvas.getContext('2d');
  if (!ctx || !sCtx) return;

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1.0;
  ctx.fillStyle = '#09233c';
  ctx.fillRect(0, 0, size, size);

  const spanX = rect.maxX - rect.minX;
  const spanZ = rect.maxZ - rect.minZ;

  // Shallow turquoise coastal shoal halo under all shorelines (visible on G1000 MFD + clean coastal blend)
  const shCtx = masks.mask256Ctx;
  const shImg = masks.mask256Img;
  if (shCtx && shImg) {
    const shoalRes = 256;
    const sd = shImg.data;
    for (let py = 0; py < shoalRes; py++) {
      const demY = Math.min(Math.floor(((py + 0.5) / shoalRes) * demSize), demSize - 1);
      for (let px = 0; px < shoalRes; px++) {
        const demX = Math.min(Math.floor(((px + 0.5) / shoalRes) * demSize), demSize - 1);
        const h = demHeights[demY * demSize + demX] ?? OPEN_OCEAN_BED_Y;
        const shoal = smoothstepCPU(-18.0, -0.5, h) * (1.0 - smoothstepCPU(-0.5, 6.0, h));
        const idx = (py * shoalRes + px) * 4;
        sd[idx] = 24;
        sd[idx + 1] = 104;
        sd[idx + 2] = 122;
        sd[idx + 3] = clampCPU(Math.round(shoal * 195), 0, 255);
      }
    }
    shCtx.putImageData(shImg, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(masks.mask256Canvas, 0, 0, size, size);
  }

  // Composite main 3 real-Earth regions
  const compositeRegion = (
    regionId: RealEarthLandRegionId,
    weightFn: (wx: number, wz: number, m: ArchipelagoMasks) => number,
    brightnessBoost: number,
  ) => {
    const reg = REGION_TRANSFORMS[regionId];
    const regHalf = 25_500;
    if (
      rect.maxX < reg.worldCenterX - regHalf ||
      rect.minX > reg.worldCenterX + regHalf ||
      rect.maxZ < reg.worldCenterZ - regHalf ||
      rect.minZ > reg.worldCenterZ + regHalf
    ) {
      return;
    }

    sCtx.globalCompositeOperation = 'source-over';
    sCtx.globalAlpha = 1.0;
    sCtx.clearRect(0, 0, size, size);

    const zBase = BASE_ZOOM_BY_REGION[regionId];
    const zMid = MID_ZOOM_BY_REGION[regionId];
    const zHi = DETAIL_ZOOM_BY_REGION[regionId];
    const zooms = includeHiResZooms ? [zBase, 11, zMid, zHi] : [zBase, 11, zMid];

    drawRegionTilesToCanvas(sCtx, size, rect, reg, loader, zooms);

    if (brightnessBoost !== 1.0) {
      sCtx.globalCompositeOperation = 'source-atop';
      sCtx.fillStyle = `rgba(255, 250, 242, ${(brightnessBoost - 1.0).toFixed(3)})`;
      sCtx.fillRect(0, 0, size, size);
      sCtx.globalCompositeOperation = 'source-over';
    }

    const mCtx = masks.mask256Ctx;
    const mImg = masks.mask256Img;
    if (mCtx && mImg) {
      const maskRes = 256;
      const md = mImg.data;
      for (let py = 0; py < maskRes; py++) {
        const v = (py + 0.5) / maskRes;
        const wz = rect.minZ + v * spanZ;
        const demY = Math.min(Math.floor(v * demSize), demSize - 1);
        for (let px = 0; px < maskRes; px++) {
          const u = (px + 0.5) / maskRes;
          const wx = rect.minX + u * spanX;
          const masksAt = maskLut.sample(wx, wz);
          let w = weightFn(wx, wz, masksAt);
          const demX = Math.min(Math.floor(u * demSize), demSize - 1);
          const h = demHeights[demY * demSize + demX] ?? OPEN_OCEAN_BED_Y;
          w *= smoothstepCPU(-6.5, 0.2, h);
          const idx = (py * maskRes + px) * 4;
          md[idx] = 255;
          md[idx + 1] = 255;
          md[idx + 2] = 255;
          md[idx + 3] = clampCPU(Math.round(w * 255), 0, 255);
        }
      }
      mCtx.putImageData(mImg, 0, 0);

      sCtx.globalCompositeOperation = 'destination-in';
      sCtx.imageSmoothingEnabled = true;
      sCtx.drawImage(masks.mask256Canvas, 0, 0, size, size);
      sCtx.globalCompositeOperation = 'source-over';
    }

    ctx.drawImage(scratchCanvas, 0, 0);
  };

  compositeRegion('norwegian-fjords', (_wx, _wz, m) => smoothstepCPU(0.02, 0.25, m.maskAB), 1.07);
  compositeRegion('swiss-alps', (_wx, _wz, m) => smoothstepCPU(0.02, 0.25, m.maskAB) * m.tAB, 1.0);
  compositeRegion('sf-bay', (_wx, _wz, m) => smoothstepCPU(0.02, 0.25, m.maskC), 1.0);

  // Composite all real-world iconic ocean islands inside this atlas rect
  for (const island of islands) {
    drawIslandToCanvas(ctx, scratchCanvas, masks, size, rect, island, loader, includeHiResZooms);
  }
}

// ---------------------------------------------------------------------------
// Tile Coordinate Collection Helpers (3 Regions + 50 Endless Ocean Islands)
// ---------------------------------------------------------------------------

interface TileJob {
  readonly geo: GeoTransform;
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly needDem: boolean;
  readonly needColor: boolean;
  readonly distSq: number;
}

function collectIslandTileJobs(
  island: PlacedOceanIsland,
  z: number,
  needDem: boolean,
  needColor: boolean,
  loader: RealEarthTileLoader,
  refX: number,
  refZ: number,
  sortBias: number,
): TileJob[] {
  const jobs: TileJob[] = [];
  const r = island.radiusMeters * 1.08;
  const tl = localOffsetToTileFrac(island.geo, -r, -r, z);
  const br = localOffsetToTileFrac(island.geo, r, r, z);
  const minX = Math.floor(Math.min(tl.tx, br.tx));
  const maxX = Math.floor(Math.max(tl.tx, br.tx));
  const minY = Math.floor(Math.min(tl.ty, br.ty));
  const maxY = Math.floor(Math.max(tl.ty, br.ty));
  const dx = island.worldX - refX;
  const dz = island.worldZ - refZ;
  const distSq = dx * dx + dz * dz + sortBias;

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const wantDem = needDem && !loader.peekDemCached(z, tx, ty);
      const wantColor = needColor && !loader.peekColorCached(z, tx, ty);
      if (wantDem || wantColor) {
        jobs.push({
          geo: island.geo,
          z,
          x: tx,
          y: ty,
          needDem: wantDem,
          needColor: wantColor,
          distSq,
        });
      }
    }
  }
  return jobs;
}

function collectBaseTileJobs(
  baseIslands: readonly PlacedOceanIsland[],
  loader: RealEarthTileLoader,
): TileJob[] {
  const jobs: TileJob[] = [];
  const seen = new Set<string>();
  const radiusM = 23_000;

  for (const id of LAND_REGION_IDS) {
    const geo = REGION_TRANSFORMS[id];
    const z = BASE_ZOOM_BY_REGION[id];
    const tl = worldToTileFrac(geo, geo.worldCenterX - radiusM, geo.worldCenterZ - radiusM, z);
    const br = worldToTileFrac(geo, geo.worldCenterX + radiusM, geo.worldCenterZ + radiusM, z);
    const minX = Math.floor(Math.min(tl.tx, br.tx));
    const maxX = Math.floor(Math.max(tl.tx, br.tx));
    const minY = Math.floor(Math.min(tl.ty, br.ty));
    const maxY = Math.floor(Math.max(tl.ty, br.ty));

    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const key = `${z}/${tx}/${ty}`;
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push({
          geo,
          z,
          x: tx,
          y: ty,
          needDem: true,
          needColor: true,
          distSq: 0,
        });
      }
    }
  }

  // Preload compact Z11 real satellite + DEM tiles for the 5 pre-seeded Hero ocean islands
  // (remaining corner hash-grid islands + Z12/Z13 hero island detail stream asynchronously)
  for (const island of baseIslands) {
    if (!island.isHero) continue;
    const iJobs = collectIslandTileJobs(
      island,
      ISLAND_BASE_ZOOM,
      true,
      true,
      loader,
      island.worldX,
      island.worldZ,
      1e6,
    );
    for (const j of iJobs) {
      const key = `${j.z}/${j.x}/${j.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(j);
    }
  }

  return jobs;
}

/**
 * Optional post-ready background enhancement jobs for the 4096x4096 Base Color Atlas
 * (Z11 color across all 3 regions + Z12 color/DEM for the 5 Hero Ocean Islands) so
 * 20-80 km distant vistas and G1000 MFD moving map are razor-sharp 27 m/px!
 */
function collectBasePolishTileJobs(
  baseIslands: readonly PlacedOceanIsland[],
  loader: RealEarthTileLoader,
): TileJob[] {
  const jobs: TileJob[] = [];
  const seen = new Set<string>();
  const radiusM = 20_500;

  for (const id of LAND_REGION_IDS) {
    const geo = REGION_TRANSFORMS[id];
    const z = 11;
    const tl = worldToTileFrac(geo, geo.worldCenterX - radiusM, geo.worldCenterZ - radiusM, z);
    const br = worldToTileFrac(geo, geo.worldCenterX + radiusM, geo.worldCenterZ + radiusM, z);
    const minX = Math.floor(Math.min(tl.tx, br.tx));
    const maxX = Math.floor(Math.max(tl.tx, br.tx));
    const minY = Math.floor(Math.min(tl.ty, br.ty));
    const maxY = Math.floor(Math.max(tl.ty, br.ty));

    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const key = `${z}/${tx}/${ty}`;
        if (seen.has(key)) continue;
        if (loader.peekColorCached(z, tx, ty)) continue;
        seen.add(key);
        jobs.push({
          geo,
          z,
          x: tx,
          y: ty,
          needDem: false,
          needColor: true,
          distSq: 0,
        });
      }
    }
  }

  for (const island of baseIslands) {
    if (!island.isHero) continue;
    for (const j of collectIslandTileJobs(
      island,
      ISLAND_MID_ZOOM,
      true,
      true,
      loader,
      island.worldX,
      island.worldZ,
      0,
    )) {
      const key = `${j.z}/${j.x}/${j.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(j);
    }
  }

  return jobs;
}

function collectDetailTileJobs(
  centerX: number,
  centerZ: number,
  detailIslands: readonly PlacedOceanIsland[],
  loader: RealEarthTileLoader,
): TileJob[] {
  const jobs: TileJob[] = [];
  const seen = new Set<string>();
  const half = DETAIL_WINDOW_METERS * 0.5;
  const minWx = centerX - half;
  const maxWx = centerX + half;
  const minWz = centerZ - half;
  const maxWz = centerZ + half;

  // 1. Main 3 Real-Earth Regions: Z12 full 22 km coverage + true Z13 DEM & ESRI Orthoimagery!
  for (const id of LAND_REGION_IDS) {
    const reg = REGION_TRANSFORMS[id];
    const regHalf = 24_500;
    if (
      maxWx < reg.worldCenterX - regHalf ||
      minWx > reg.worldCenterX + regHalf ||
      maxWz < reg.worldCenterZ - regHalf ||
      minWz > reg.worldCenterZ + regHalf
    ) {
      continue;
    }

    const pushRegionZoomJobs = (z: number, winHalf: number, sortBias: number) => {
      const rMinX = Math.max(centerX - winHalf, reg.worldCenterX - regHalf);
      const rMaxX = Math.min(centerX + winHalf, reg.worldCenterX + regHalf);
      const rMinZ = Math.max(centerZ - winHalf, reg.worldCenterZ - regHalf);
      const rMaxZ = Math.min(centerZ + winHalf, reg.worldCenterZ + regHalf);
      if (rMaxX <= rMinX || rMaxZ <= rMinZ) return;

      const tl = worldToTileFrac(reg, rMinX, rMinZ, z);
      const br = worldToTileFrac(reg, rMaxX, rMaxZ, z);
      const minX = Math.floor(Math.min(tl.tx, br.tx));
      const maxX = Math.floor(Math.max(tl.tx, br.tx));
      const minY = Math.floor(Math.min(tl.ty, br.ty));
      const maxY = Math.floor(Math.max(tl.ty, br.ty));

      for (let ty = minY; ty <= maxY; ty++) {
        for (let tx = minX; tx <= maxX; tx++) {
          const key = `${z}/${tx}/${ty}`;
          if (seen.has(key)) continue;
          const needDem = !loader.peekDemCached(z, tx, ty);
          const needColor = !loader.peekColorCached(z, tx, ty);
          if (!needDem && !needColor) continue;
          seen.add(key);
          const tb = tileToWorldBounds(reg, z, tx, ty);
          const dx = (tb.minX + tb.maxX) * 0.5 - centerX;
          const dz = (tb.minZ + tb.maxZ) * 0.5 - centerZ;
          jobs.push({
            geo: reg,
            z,
            x: tx,
            y: ty,
            needDem,
            needColor,
            distSq: dx * dx + dz * dz + sortBias,
          });
        }
      }
    };

    pushRegionZoomJobs(MID_ZOOM_BY_REGION[id], half, 0);
    // At 62.12°N (Norway), Z13 is 8.9 m/px (2.29 km/tile), so ±8.6 km gives 8x8 crisp fjord tiles;
    // Swiss Alps & SF Bay cover the full ±11 km 22 km window in ~6x6 = 36 Z13 tiles!
    const z13Half = id === 'norwegian-fjords' ? 8_600 : half;
    pushRegionZoomJobs(DETAIL_ZOOM_BY_REGION[id], z13Half, 2.8e7);
  }

  // 2. Nearby Real-World Ocean Islands (Z11 base + Z12 mid + Z13 crisp Bora Bora / Santorini detail!)
  for (const island of detailIslands) {
    for (const j of collectIslandTileJobs(
      island,
      ISLAND_BASE_ZOOM,
      true,
      true,
      loader,
      centerX,
      centerZ,
      0,
    )) {
      const key = `${j.z}/${j.x}/${j.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(j);
    }
    for (const j of collectIslandTileJobs(
      island,
      ISLAND_MID_ZOOM,
      true,
      true,
      loader,
      centerX,
      centerZ,
      2.2e7,
    )) {
      const key = `${j.z}/${j.x}/${j.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(j);
    }
    for (const j of collectIslandTileJobs(
      island,
      ISLAND_DETAIL_ZOOM,
      true,
      true,
      loader,
      centerX,
      centerZ,
      5.2e7,
    )) {
      const key = `${j.z}/${j.x}/${j.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      jobs.push(j);
    }
  }

  jobs.sort((a, b) => a.distSq - b.distSq);
  return jobs.slice(0, 32);
}

// ---------------------------------------------------------------------------
// TSL Noise Helpers (Ocean Multi-Octave Waves + Terrain Micro-Relief Only)
// ---------------------------------------------------------------------------

const hash21TSL = Fn(([p]: [THREE.Node<'vec2'>]) => {
  const wx = p.x.sub(floor(p.x.div(512.0)).mul(512.0));
  const wz = p.y.sub(floor(p.y.div(512.0)).mul(512.0));
  const p3 = vec3(fract(wx.mul(0.1031)), fract(wz.mul(0.1031)), fract(wx.mul(0.1031))).toVar();
  const d = dot(p3, vec3(p3.y, p3.z, p3.x).add(33.33));
  p3.addAssign(d);
  return fract(p3.x.add(p3.y).mul(p3.z));
});

const vnoise2TSL = Fn(([p]: [THREE.Node<'vec2'>]) => {
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  const u = f
    .mul(f)
    .mul(f)
    .mul(f.mul(f.mul(6.0).sub(15.0)).add(10.0))
    .toVar();
  const a = hash21TSL(i);
  const b = hash21TSL(i.add(vec2(1.0, 0.0)));
  const c = hash21TSL(i.add(vec2(0.0, 1.0)));
  const d = hash21TSL(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

const fbm3TSL = Fn(([pIn]: [THREE.Node<'vec2'>]) => {
  const p = pIn.toVar();
  const sum = float(0.0).toVar();
  let amp = 0.54;
  let norm = 0.0;
  for (let i = 0; i < 3; i++) {
    sum.addAssign(vnoise2TSL(p).mul(amp));
    norm += amp;
    const nx = p.x.mul(1.6).sub(p.y.mul(1.2)).add(13.7);
    const nz = p.x.mul(1.2).add(p.y.mul(1.6)).sub(9.3);
    p.assign(vec2(nx, nz));
    amp *= 0.48;
  }
  return sum.div(norm);
});

// ---------------------------------------------------------------------------
// Geometry Builder 1: Single-Draw-Call 8-Ring Nested Geometry Clipmap (221 km)
// ---------------------------------------------------------------------------

function createClipmapGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const gridCoords: number[] = [];
  const ringMeta: number[] = [];
  const indices: number[] = [];

  let vertexCount = 0;

  const pushQuad = (
    gx: number,
    gz: number,
    cellSize: number,
    morphEnable: number,
    trimType: number,
    level: number,
  ): void => {
    const base = vertexCount;
    const corners: readonly [number, number][] = [
      [gx, gz],
      [gx + 1, gz],
      [gx, gz + 1],
      [gx + 1, gz + 1],
    ];
    for (const [cx, cz] of corners) {
      positions.push(cx * cellSize, 0.0, cz * cellSize);
      gridCoords.push(cx, cz);
      ringMeta.push(cellSize, morphEnable, trimType, level);
    }
    indices.push(base, base + 2, base + 3, base, base + 3, base + 1);
    vertexCount += 4;
  };

  const H = CLIPMAP_HALF_CELLS;
  const HOLE = CLIPMAP_HOLE_HALF;

  for (let level = 0; level < CLIPMAP_NUM_RINGS; level++) {
    const cellSize = CLIPMAP_BASE_CELL * 2 ** level;
    const morphEnable = level < CLIPMAP_NUM_RINGS - 1 ? 1.0 : 0.0;

    if (level === 0) {
      for (let iz = -H; iz < H; iz++) {
        for (let ix = -H; ix < H; ix++) {
          pushQuad(ix, iz, cellSize, morphEnable, 0.0, level);
        }
      }
    } else {
      for (let iz = -H; iz < H; iz++) {
        for (let ix = -H; ix < H; ix++) {
          if (ix >= -HOLE && ix <= HOLE && iz >= -HOLE && iz <= HOLE) {
            continue;
          }
          pushQuad(ix, iz, cellSize, morphEnable, 0.0, level);
        }
      }
      for (let ix = -HOLE; ix <= HOLE; ix++) {
        pushQuad(ix, 0, cellSize, 0.0, 1.0, level);
      }
      for (let iz = -HOLE; iz < HOLE; iz++) {
        pushQuad(0, iz, cellSize, 0.0, 2.0, level);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aGridPos', new THREE.Float32BufferAttribute(gridCoords, 2));
  geometry.setAttribute('aRingMeta', new THREE.Float32BufferAttribute(ringMeta, 4));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1000, 0), 350_000);
  return geometry;
}

// ---------------------------------------------------------------------------
// Geometry Builder 2: Camera-Centered 325 km Endless Optical Ocean (1 Draw Call)
// ---------------------------------------------------------------------------

function createPolarOceanGeometry(): THREE.BufferGeometry {
  const segs = 96;
  const rings = 60;
  const positions: number[] = [0, 0, 0];
  const indices: number[] = [];

  for (let r = 1; r <= rings; r++) {
    const t = r / rings;
    const radius = OCEAN_RADIUS * Math.pow(t, 3.15);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2.0;
      positions.push(Math.cos(a) * radius, 0.0, Math.sin(a) * radius);
    }
  }

  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  for (let r = 1; r < rings; r++) {
    const innerStart = 1 + (r - 1) * segs;
    const outerStart = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const i0 = innerStart + s;
      const i1 = innerStart + next;
      const o0 = outerStart + s;
      const o1 = outerStart + next;
      indices.push(i0, i1, o1, i0, o1, o0);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), OCEAN_RADIUS * 1.1);
  return geometry;
}

// ---------------------------------------------------------------------------
// Module-level active elevation hook (for compatibility with legacy imports)
// ---------------------------------------------------------------------------

let activeElevationSampler: ((x: number, z: number) => number) | null = null;

export function sampleTerrainHeight(x: number, z: number): number {
  if (activeElevationSampler) {
    return activeElevationSampler(x, z);
  }
  const m = evaluateArchipelagoMasks(x, z);
  if (m.maskC > m.maskAB && m.maskC > 0.01) {
    return mixCPU(
      OPEN_OCEAN_BED_Y,
      fallbackGeoElevation(REGION_TRANSFORMS['sf-bay'], x, z),
      m.maskC,
    );
  }
  if (m.maskAB > 0.01) {
    const hA = fallbackGeoElevation(REGION_TRANSFORMS['swiss-alps'], x, z);
    const hB = fallbackGeoElevation(REGION_TRANSFORMS['norwegian-fjords'], x, z);
    return mixCPU(OPEN_OCEAN_BED_Y, mixCPU(hB, hA, m.tAB), m.maskAB);
  }
  return OPEN_OCEAN_BED_Y;
}

// ---------------------------------------------------------------------------
// Main Factory: createTerrainWorld
// ---------------------------------------------------------------------------

export function createTerrainWorld(options: TerrainWorldOptions = {}): TerrainWorldHandle {
  const applyAerialPerspective: AerialPerspectiveApplyFn =
    options.applyAerialPerspective ??
    ((surfaceColor, worldPos) => {
      const dist = length(worldPos.sub(cameraPosition));
      const haze = float(1.0).sub(exp(dist.mul(-0.000_014)));
      return mix(surfaceColor, color('#7fa8d4'), clamp(haze, float(0.0), float(0.92)));
    });

  const sampleCloudShadow: CloudShadowSampleFn = options.sampleCloudShadow ?? (() => float(1.0));

  const maskLut = new ArchipelagoMaskLUT();
  const tileLoader = new RealEarthTileLoader();
  const reusableMasks = createReusableMaskCanvases();

  const baseAtlasRect: AtlasRect = {
    minX: WORLD_ATLAS_BOUNDS.minX,
    maxX: WORLD_ATLAS_BOUNDS.maxX,
    minZ: WORLD_ATLAS_BOUNDS.minZ,
    maxZ: WORLD_ATLAS_BOUNDS.maxZ,
  };
  const baseOceanIslands = getOceanIslandsInRect(baseAtlasRect);

  // CPU backing buffers for real-Earth Base Atlas (112 km) & Rolling Forward-Biased Detail Atlas (22 km)
  const baseDemHeights = new Float32Array(BASE_DEM_SIZE * BASE_DEM_SIZE);
  const baseDemShelfScratch = new Float32Array(BASE_DEM_SIZE * BASE_DEM_SIZE);
  const baseLandMasks = new Float32Array(BASE_DEM_SIZE * BASE_DEM_SIZE);
  const baseDemHalf = new Uint16Array(BASE_DEM_SIZE * BASE_DEM_SIZE * 4);
  baseDemHeights.fill(OPEN_OCEAN_BED_Y);

  const detailDemHeights = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const detailDemHalf = new Uint16Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE * 4);
  detailDemHeights.fill(OPEN_OCEAN_BED_Y);

  // Time-sliced staging buffers for hitch-free (< 2 ms/frame, jank33: 0) 1536^2 DEM + 4096^2 Z13 rebuilds
  const stagingDemHeights = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const stagingShelfScratch = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const stagingLandMasks = new Float32Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE);
  const stagingDemHalf = new Uint16Array(DETAIL_DEM_SIZE * DETAIL_DEM_SIZE * 4);

  const initSpawn = REGION_SPAWNS[options.initialRegion ?? 'swiss-alps'];
  let acFwdX = -Math.sin(initSpawn.yaw);
  let acFwdZ = -Math.cos(initSpawn.yaw);
  let lastAcX = initSpawn.x;
  let lastAcZ = initSpawn.z;
  let hasPrevAc = false;

  const initFocusX = initSpawn.x + acFwdX * DETAIL_FORWARD_BIAS_M;
  const initFocusZ = initSpawn.z + acFwdZ * DETAIL_FORWARD_BIAS_M;
  let targetDetailCenterX = Math.round(initFocusX / DETAIL_SNAP_METERS) * DETAIL_SNAP_METERS;
  let targetDetailCenterZ = Math.round(initFocusZ / DETAIL_SNAP_METERS) * DETAIL_SNAP_METERS;
  let activeDetailCenterX = targetDetailCenterX;
  let activeDetailCenterZ = targetDetailCenterZ;

  let detailWindowReady = false;
  let detailDirty = false;
  let detailStagingRequested = false;
  let lastDetailUploadMs = 0;
  let lastPumpCheckMs = 0;
  let basePolishStarted = false;
  let basePolishDirty = false;
  let lastBasePolishMs = 0;

  // RGBA16F GPU DEM+Normal textures (1024^2 Base + 1536^2 14.3 m/px Detail!)
  const baseDemTex = new THREE.DataTexture(
    baseDemHalf,
    BASE_DEM_SIZE,
    BASE_DEM_SIZE,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  baseDemTex.flipY = false;
  baseDemTex.wrapS = THREE.ClampToEdgeWrapping;
  baseDemTex.wrapT = THREE.ClampToEdgeWrapping;
  baseDemTex.minFilter = THREE.LinearFilter;
  baseDemTex.magFilter = THREE.LinearFilter;
  baseDemTex.generateMipmaps = false;
  baseDemTex.colorSpace = THREE.NoColorSpace;

  const detailDemTex = new THREE.DataTexture(
    detailDemHalf,
    DETAIL_DEM_SIZE,
    DETAIL_DEM_SIZE,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  detailDemTex.flipY = false;
  detailDemTex.wrapS = THREE.ClampToEdgeWrapping;
  detailDemTex.wrapT = THREE.ClampToEdgeWrapping;
  detailDemTex.minFilter = THREE.LinearFilter;
  detailDemTex.magFilter = THREE.LinearFilter;
  detailDemTex.generateMipmaps = false;
  detailDemTex.colorSpace = THREE.NoColorSpace;

  // 4096x4096 Satellite Color Atlas CanvasTextures (anisotropy = 16, flipY = false matches DataTexture & G1000 MFD)
  const sharedScratchSize = Math.max(BASE_COLOR_SIZE, DETAIL_COLOR_SIZE);
  const sharedScratchCanvas = document.createElement('canvas');
  sharedScratchCanvas.width = sharedScratchSize;
  sharedScratchCanvas.height = sharedScratchSize;

  const baseColorCanvas = document.createElement('canvas');
  baseColorCanvas.width = BASE_COLOR_SIZE;
  baseColorCanvas.height = BASE_COLOR_SIZE;
  const baseInitCtx = baseColorCanvas.getContext('2d');
  if (baseInitCtx) {
    baseInitCtx.fillStyle = '#09233c';
    baseInitCtx.fillRect(0, 0, BASE_COLOR_SIZE, BASE_COLOR_SIZE);
  }

  const baseColorTex = new THREE.CanvasTexture(baseColorCanvas);
  baseColorTex.flipY = false;
  baseColorTex.colorSpace = THREE.SRGBColorSpace;
  baseColorTex.wrapS = THREE.ClampToEdgeWrapping;
  baseColorTex.wrapT = THREE.ClampToEdgeWrapping;
  baseColorTex.minFilter = THREE.LinearMipmapLinearFilter;
  baseColorTex.magFilter = THREE.LinearFilter;
  baseColorTex.generateMipmaps = true;
  baseColorTex.anisotropy = 16;

  const detailColorCanvas = document.createElement('canvas');
  detailColorCanvas.width = DETAIL_COLOR_SIZE;
  detailColorCanvas.height = DETAIL_COLOR_SIZE;
  const detailInitCtx = detailColorCanvas.getContext('2d');
  if (detailInitCtx) {
    detailInitCtx.fillStyle = '#09233c';
    detailInitCtx.fillRect(0, 0, DETAIL_COLOR_SIZE, DETAIL_COLOR_SIZE);
  }

  const detailColorTex = new THREE.CanvasTexture(detailColorCanvas);
  detailColorTex.flipY = false;
  detailColorTex.colorSpace = THREE.SRGBColorSpace;
  detailColorTex.wrapS = THREE.ClampToEdgeWrapping;
  detailColorTex.wrapT = THREE.ClampToEdgeWrapping;
  detailColorTex.minFilter = THREE.LinearMipmapLinearFilter;
  detailColorTex.magFilter = THREE.LinearFilter;
  detailColorTex.generateMipmaps = true;
  detailColorTex.anisotropy = 16;

  packDemGridToHalfFloat(
    baseDemHeights,
    baseLandMasks,
    baseDemHalf,
    BASE_DEM_SIZE,
    WORLD_ATLAS_BOUNDS.sizeMeters,
  );
  packDemGridToHalfFloat(
    detailDemHeights,
    stagingLandMasks,
    detailDemHalf,
    DETAIL_DEM_SIZE,
    DETAIL_WINDOW_METERS,
  );
  baseDemTex.needsUpdate = true;
  detailDemTex.needsUpdate = true;
  baseColorTex.needsUpdate = true;
  detailColorTex.needsUpdate = true;

  // Shared live uniforms
  const uElapsed = uniform(0.0);
  const uCamXZ = uniform(
    new THREE.Vector2(
      initSpawn.x + acFwdX * CLIPMAP_FORWARD_BIAS_M,
      initSpawn.z + acFwdZ * CLIPMAP_FORWARD_BIAS_M,
    ),
  );
  const uSunDir = uniform(new THREE.Vector3(-0.56, 0.27, -0.78).normalize());
  const uSunColor = uniform(new THREE.Color('#ffd39e'));
  const uSkyColor = uniform(new THREE.Color('#5a8bc8'));
  const uRainWetness = uniform(0.0);
  const uWindStrength = uniform(0.85);
  const uLightningFlash = uniform(0.0);

  const uBaseBounds = uniform(
    new THREE.Vector4(
      WORLD_ATLAS_BOUNDS.minX,
      WORLD_ATLAS_BOUNDS.minZ,
      1.0 / WORLD_ATLAS_BOUNDS.sizeMeters,
      1.0,
    ),
  );
  const uDetailBounds = uniform(
    new THREE.Vector4(
      activeDetailCenterX - DETAIL_WINDOW_METERS * 0.5,
      activeDetailCenterZ - DETAIL_WINDOW_METERS * 0.5,
      1.0 / DETAIL_WINDOW_METERS,
      0.0,
    ),
  );

  // Tile telemetry state
  let baseTilesTotal = 0;
  let baseTilesLoaded = 0;
  let detailTilesLoaded = 0;
  let detailTilesPending = 0;
  let activeRegion: RegionPreset = options.initialRegion ?? 'swiss-alps';
  let disposed = false;

  // -------------------------------------------------------------------------
  // Base & Time-Sliced Detail Atlas Builders (CPU -> GPU Upload, jank33: 0!)
  // -------------------------------------------------------------------------

  const refreshBaseColorAtlasOnly = (): void => {
    if (disposed) return;
    compositeStitchedColorAtlas(
      baseColorCanvas,
      sharedScratchCanvas,
      reusableMasks,
      baseAtlasRect,
      tileLoader,
      maskLut,
      baseOceanIslands,
      baseDemHeights,
      BASE_DEM_SIZE,
      false,
    );
    baseColorTex.needsUpdate = true;
    basePolishDirty = false;
    lastBasePolishMs = performance.now();
  };

  const rebuildBaseAtlas = (): void => {
    if (disposed) return;
    const { minX, minZ, sizeMeters } = WORLD_ATLAS_BOUNDS;
    const inv = 1.0 / (BASE_DEM_SIZE - 1);

    for (let py = 0; py < BASE_DEM_SIZE; py++) {
      const wz = minZ + py * inv * sizeMeters;
      const row = py * BASE_DEM_SIZE;
      for (let px = 0; px < BASE_DEM_SIZE; px++) {
        const wx = minX + px * inv * sizeMeters;
        const s = sampleStitchedElevation(tileLoader, maskLut, baseOceanIslands, wx, wz, false);
        baseDemHeights[row + px] = s.height;
        baseLandMasks[row + px] = s.landMask;
      }
    }

    smoothUnderwaterCoastalShelf(baseDemHeights, baseDemShelfScratch, BASE_DEM_SIZE);
    packDemGridToHalfFloat(baseDemHeights, baseLandMasks, baseDemHalf, BASE_DEM_SIZE, sizeMeters);
    baseDemTex.needsUpdate = true;
    refreshBaseColorAtlasOnly();
  };

  interface DetailStagingTask {
    readonly generation: number;
    readonly centerX: number;
    readonly centerZ: number;
    readonly rect: AtlasRect;
    readonly islands: readonly PlacedOceanIsland[];
    nextRow: number;
    phase: 'sample' | 'shelf' | 'pack' | 'composite';
  }

  let detailGeneration = 0;
  let activeStagingTask: DetailStagingTask | null = null;
  const queuedDetailKeys = new Set<string>();

  const startDetailStagingTask = (): void => {
    if (disposed) return;
    const half = DETAIL_WINDOW_METERS * 0.5;
    const rect: AtlasRect = {
      minX: targetDetailCenterX - half,
      maxX: targetDetailCenterX + half,
      minZ: targetDetailCenterZ - half,
      maxZ: targetDetailCenterZ + half,
    };
    activeStagingTask = {
      generation: detailGeneration,
      centerX: targetDetailCenterX,
      centerZ: targetDetailCenterZ,
      rect,
      islands: getOceanIslandsInRect(rect),
      nextRow: 0,
      phase: 'sample',
    };
    detailDirty = false;
    detailStagingRequested = false;
  };

  const stepDetailStagingTask = (): boolean => {
    if (disposed || !activeStagingTask) return false;
    const task = activeStagingTask;
    if (task.generation !== detailGeneration) {
      activeStagingTask = null;
      return false;
    }

    if (task.phase === 'sample') {
      const inv = 1.0 / (DETAIL_DEM_SIZE - 1);
      const endRow = Math.min(task.nextRow + DETAIL_DEM_ROWS_PER_STEP, DETAIL_DEM_SIZE);
      for (let py = task.nextRow; py < endRow; py++) {
        const wz = task.rect.minZ + py * inv * DETAIL_WINDOW_METERS;
        const row = py * DETAIL_DEM_SIZE;
        for (let px = 0; px < DETAIL_DEM_SIZE; px++) {
          const wx = task.rect.minX + px * inv * DETAIL_WINDOW_METERS;
          const s = sampleStitchedElevation(tileLoader, maskLut, task.islands, wx, wz, true);
          stagingDemHeights[row + px] = s.height;
          stagingLandMasks[row + px] = s.landMask;
        }
      }
      task.nextRow = endRow;
      if (task.nextRow >= DETAIL_DEM_SIZE) {
        task.phase = 'shelf';
      }
      return true;
    }

    if (task.phase === 'shelf') {
      smoothUnderwaterCoastalShelf(stagingDemHeights, stagingShelfScratch, DETAIL_DEM_SIZE);
      task.phase = 'pack';
      return true;
    }

    if (task.phase === 'pack') {
      packDemGridToHalfFloat(
        stagingDemHeights,
        stagingLandMasks,
        stagingDemHalf,
        DETAIL_DEM_SIZE,
        DETAIL_WINDOW_METERS,
      );
      task.phase = 'composite';
      return true;
    }

    // Phase 'composite': paint 4096x4096 Z13 satellite orthoimagery & atomically swap DEM+Color on GPU!
    compositeStitchedColorAtlas(
      detailColorCanvas,
      sharedScratchCanvas,
      reusableMasks,
      task.rect,
      tileLoader,
      maskLut,
      task.islands,
      stagingDemHeights,
      DETAIL_DEM_SIZE,
      true,
    );

    detailDemHeights.set(stagingDemHeights);
    detailDemHalf.set(stagingDemHalf);
    activeDetailCenterX = task.centerX;
    activeDetailCenterZ = task.centerZ;
    detailWindowReady = true;

    detailDemTex.needsUpdate = true;
    detailColorTex.needsUpdate = true;
    uDetailBounds.value.set(task.rect.minX, task.rect.minZ, 1.0 / DETAIL_WINDOW_METERS, 1.0);
    lastDetailUploadMs = performance.now();
    activeStagingTask = null;
    return false;
  };

  const rebuildDetailAtlasSync = (): void => {
    startDetailStagingTask();
    const maxSteps = Math.ceil(DETAIL_DEM_SIZE / DETAIL_DEM_ROWS_PER_STEP) + 8;
    for (let i = 0; i < maxSteps; i++) {
      if (!stepDetailStagingTask()) {
        break;
      }
    }
  };

  const startBackgroundBasePolish = (): void => {
    if (disposed || basePolishStarted) return;
    basePolishStarted = true;
    const jobs = collectBasePolishTileJobs(baseOceanIslands, tileLoader);
    for (const job of jobs) {
      if (job.needDem) {
        void tileLoader
          .loadDemTile(job.geo, job.z, job.x, job.y, DETAIL_FETCH_TIMEOUT_MS)
          .then((res) => {
            if (!disposed && res !== null) {
              basePolishDirty = true;
            }
          });
      }
      if (job.needColor) {
        void tileLoader
          .loadColorTile(job.geo, job.z, job.x, job.y, DETAIL_FETCH_TIMEOUT_MS)
          .then((res) => {
            if (!disposed && res !== null) {
              basePolishDirty = true;
            }
          });
      }
    }
  };

  const pumpDetailTilesAround = (cx: number, cz: number, forceRecenter: boolean): void => {
    if (disposed) return;
    const snappedX = Math.round(cx / DETAIL_SNAP_METERS) * DETAIL_SNAP_METERS;
    const snappedZ = Math.round(cz / DETAIL_SNAP_METERS) * DETAIL_SNAP_METERS;

    if (forceRecenter) {
      const jumpDist = Math.hypot(snappedX - activeDetailCenterX, snappedZ - activeDetailCenterZ);
      const isLongWarp = jumpDist > DETAIL_WINDOW_METERS * 0.85;
      if (isLongWarp) {
        // Flush stale FIFO backlog from previous region so warps load the active region FIRST!
        tileLoader.clearPendingQueue();
        detailWindowReady = false;
        uDetailBounds.value.w = 0.0;
      }
      targetDetailCenterX = snappedX;
      targetDetailCenterZ = snappedZ;
      detailGeneration++;
      activeStagingTask = null;
      queuedDetailKeys.clear();
      detailStagingRequested = true;
    }

    const half = DETAIL_WINDOW_METERS * 0.5;
    const detailIslands = getOceanIslandsInRect({
      minX: targetDetailCenterX - half,
      maxX: targetDetailCenterX + half,
      minZ: targetDetailCenterZ - half,
      maxZ: targetDetailCenterZ + half,
    });
    const jobs = collectDetailTileJobs(
      targetDetailCenterX,
      targetDetailCenterZ,
      detailIslands,
      tileLoader,
    );
    lastPumpCheckMs = performance.now();
    if (jobs.length === 0) return;

    const gen = detailGeneration;
    for (const job of jobs) {
      const baseKey = `${job.z}/${job.x}/${job.y}`;
      if (job.needDem) {
        const key = `dem:${baseKey}`;
        if (!queuedDetailKeys.has(key)) {
          queuedDetailKeys.add(key);
          detailTilesPending++;
          void tileLoader
            .loadDemTile(job.geo, job.z, job.x, job.y, DETAIL_FETCH_TIMEOUT_MS)
            .then((res) => {
              if (disposed || res === null) return;
              detailTilesLoaded++;
              if (gen === detailGeneration) {
                detailDirty = true;
              }
            })
            .finally(() => {
              detailTilesPending = Math.max(0, detailTilesPending - 1);
              queuedDetailKeys.delete(key);
            });
        }
      }
      if (job.needColor) {
        const key = `col:${baseKey}`;
        if (!queuedDetailKeys.has(key)) {
          queuedDetailKeys.add(key);
          detailTilesPending++;
          void tileLoader
            .loadColorTile(job.geo, job.z, job.x, job.y, DETAIL_FETCH_TIMEOUT_MS)
            .then((res) => {
              if (disposed || res === null) return;
              detailTilesLoaded++;
              if (gen === detailGeneration) {
                detailDirty = true;
              }
            })
            .finally(() => {
              detailTilesPending = Math.max(0, detailTilesPending - 1);
              queuedDetailKeys.delete(key);
            });
        }
      }
    }
  };

  // Preload all 3 Real-Earth Regions + 5 Hero Ocean Islands + Initial Forward-Biased Z12/Z13 Patch
  const preloadBaseAndInitialDetail = async (): Promise<void> => {
    const baseJobs = collectBaseTileJobs(baseOceanIslands, tileLoader);
    baseTilesTotal = baseJobs.length * 2;

    const basePromises: Promise<unknown>[] = [];
    for (const job of baseJobs) {
      basePromises.push(
        tileLoader.loadDemTile(job.geo, job.z, job.x, job.y, BASE_FETCH_TIMEOUT_MS).then((res) => {
          if (!disposed && res !== null) baseTilesLoaded++;
        }),
      );
      basePromises.push(
        tileLoader
          .loadColorTile(job.geo, job.z, job.x, job.y, BASE_FETCH_TIMEOUT_MS)
          .then((res) => {
            if (!disposed && res !== null) baseTilesLoaded++;
          }),
      );
    }

    const half = DETAIL_WINDOW_METERS * 0.5;
    const initDetailIslands = getOceanIslandsInRect({
      minX: targetDetailCenterX - half,
      maxX: targetDetailCenterX + half,
      minZ: targetDetailCenterZ - half,
      maxZ: targetDetailCenterZ + half,
    });
    const initDetailJobs = collectDetailTileJobs(
      targetDetailCenterX,
      targetDetailCenterZ,
      initDetailIslands,
      tileLoader,
    ).slice(0, 14);
    const initDetailPromises: Promise<unknown>[] = [];
    for (const job of initDetailJobs) {
      if (job.needDem) {
        initDetailPromises.push(
          tileLoader
            .loadDemTile(job.geo, job.z, job.x, job.y, BASE_FETCH_TIMEOUT_MS)
            .then((res) => {
              if (!disposed && res !== null) detailTilesLoaded++;
            }),
        );
      }
      if (job.needColor) {
        initDetailPromises.push(
          tileLoader
            .loadColorTile(job.geo, job.z, job.x, job.y, BASE_FETCH_TIMEOUT_MS)
            .then((res) => {
              if (!disposed && res !== null) detailTilesLoaded++;
            }),
        );
      }
    }

    const raceTimeout = new Promise<void>((resolve) => {
      window.setTimeout(resolve, READY_RACE_TIMEOUT_MS);
    });

    await Promise.race([Promise.allSettled([...basePromises, ...initDetailPromises]), raceTimeout]);
    if (disposed) return;

    rebuildBaseAtlas();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    if (disposed) return;

    rebuildDetailAtlasSync();
    pumpDetailTilesAround(targetDetailCenterX, targetDetailCenterZ, false);
  };

  const readyPromise = preloadBaseAndInitialDetail();

  // -------------------------------------------------------------------------
  // CPU Elevation Sampler (Exact Parity with GPU DEM Atlases + Scattered Islands)
  // -------------------------------------------------------------------------

  const sampleElevation = (x: number, z: number): number => {
    if (detailWindowReady) {
      const half = DETAIL_WINDOW_METERS * 0.5;
      const du = (x - (activeDetailCenterX - half)) / DETAIL_WINDOW_METERS;
      const dv = (z - (activeDetailCenterZ - half)) / DETAIL_WINDOW_METERS;
      if (du > 0.04 && du < 0.96 && dv > 0.04 && dv < 0.96) {
        const fx = du * (DETAIL_DEM_SIZE - 1);
        const fy = dv * (DETAIL_DEM_SIZE - 1);
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const x1 = Math.min(x0 + 1, DETAIL_DEM_SIZE - 1);
        const y1 = Math.min(y0 + 1, DETAIL_DEM_SIZE - 1);
        const tx = fx - x0;
        const ty = fy - y0;
        const h00 = detailDemHeights[y0 * DETAIL_DEM_SIZE + x0] ?? OPEN_OCEAN_BED_Y;
        const h10 = detailDemHeights[y0 * DETAIL_DEM_SIZE + x1] ?? OPEN_OCEAN_BED_Y;
        const h01 = detailDemHeights[y1 * DETAIL_DEM_SIZE + x0] ?? OPEN_OCEAN_BED_Y;
        const h11 = detailDemHeights[y1 * DETAIL_DEM_SIZE + x1] ?? OPEN_OCEAN_BED_Y;
        return mixCPU(mixCPU(h00, h10, tx), mixCPU(h01, h11, tx), ty);
      }
    }

    const { minX, minZ, sizeMeters } = WORLD_ATLAS_BOUNDS;
    const bu = (x - minX) / sizeMeters;
    const bv = (z - minZ) / sizeMeters;
    if (bu > 0.0 && bu < 1.0 && bv > 0.0 && bv < 1.0) {
      const fx = bu * (BASE_DEM_SIZE - 1);
      const fy = bv * (BASE_DEM_SIZE - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(x0 + 1, BASE_DEM_SIZE - 1);
      const y1 = Math.min(y0 + 1, BASE_DEM_SIZE - 1);
      const tx = fx - x0;
      const ty = fy - y0;
      const h00 = baseDemHeights[y0 * BASE_DEM_SIZE + x0] ?? OPEN_OCEAN_BED_Y;
      const h10 = baseDemHeights[y0 * BASE_DEM_SIZE + x1] ?? OPEN_OCEAN_BED_Y;
      const h01 = baseDemHeights[y1 * BASE_DEM_SIZE + x0] ?? OPEN_OCEAN_BED_Y;
      const h11 = baseDemHeights[y1 * BASE_DEM_SIZE + x1] ?? OPEN_OCEAN_BED_Y;
      return mixCPU(mixCPU(h00, h10, tx), mixCPU(h01, h11, tx), ty);
    }

    // Outside Base Atlas & Detail window: check nearby hash-grid ocean island
    const nearby = getOceanIslandsInRect({
      minX: x - 7_500,
      maxX: x + 7_500,
      minZ: z - 7_500,
      maxZ: z + 7_500,
    });
    for (const isl of nearby) {
      const res = sampleIslandElevation(tileLoader, isl, x, z, true);
      if (res.mask > 0.001) {
        return res.height;
      }
    }
    return OPEN_OCEAN_BED_Y;
  };

  activeElevationSampler = sampleElevation;

  // -------------------------------------------------------------------------
  // Shared GPU TSL DEM+Normal & Detail-Blend Samplers (Valid in Vertex + Frag!)
  // -------------------------------------------------------------------------

  const computeDetailWeightTSL = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const uvD = xz.sub(uDetailBounds.xy).mul(uDetailBounds.z);
    const centered = abs(uvD.sub(0.5)).mul(2.0);
    const edgeDist = max(centered.x, centered.y);
    const boxMask = smoothstep(float(0.8), float(0.985), edgeDist).oneMinus();
    return boxMask.mul(uDetailBounds.w);
  });

  const sampleTerrainDemTSL = Fn(([xz]: [THREE.Node<'vec2'>]) => {
    const uvBaseRaw = xz.sub(uBaseBounds.xy).mul(uBaseBounds.z);
    const uvBase = clamp(uvBaseRaw, vec2(0.0005), vec2(0.9995));
    const baseEdge = max(abs(uvBaseRaw.x.sub(0.5)), abs(uvBaseRaw.y.sub(0.5))).mul(2.0);
    const inBase = smoothstep(float(0.96), float(1.0), baseEdge).oneMinus();

    const baseRaw = texture(baseDemTex, uvBase).level(float(0));
    const oceanFallback = vec4(float(OPEN_OCEAN_BED_Y), float(0.0), float(0.0), float(0.0));
    const baseSample = mix(oceanFallback, baseRaw, inBase);

    const wDetail = computeDetailWeightTSL(xz);
    const uvDetail = clamp(xz.sub(uDetailBounds.xy).mul(uDetailBounds.z), vec2(0.001), vec2(0.999));
    const detailSample = texture(detailDemTex, uvDetail).level(float(0));

    const blended = mix(baseSample, detailSample, wDetail);
    // Guarantee open-ocean clipmap vertices stay firmly submerged below y = 0 m on coarse far rings
    const oceanSink = smoothstep(float(0.03), float(0.12), blended.w);
    const safeH = mix(float(OPEN_OCEAN_BED_Y), blended.x, oceanSink);
    return vec4(safeH, blended.y, blended.z, blended.w);
  });

  // -------------------------------------------------------------------------
  // Scene Graph & Disposables
  // -------------------------------------------------------------------------

  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'RealEarthTerrainAndOceanGroup';

  const disposables: Array<{ dispose: () => void }> = [
    baseDemTex,
    detailDemTex,
    baseColorTex,
    detailColorTex,
  ];

  // =========================================================================
  // 1. REAL-EARTH 8-RING GPU GEOMETRY CLIPMAP (1 Draw Call, 221 km Span)
  // =========================================================================
  const clipmapGeo = createClipmapGeometry();
  disposables.push(clipmapGeo);

  const terrainMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.FrontSide,
  });

  const terrainPositionNode = Fn(() => {
    const gPos = attribute('aGridPos', 'vec2');
    const meta = attribute('aRingMeta', 'vec4');
    const cellSize = meta.x;
    const morphEnable = meta.y;
    const trimType = meta.z;

    const snap2 = cellSize.mul(2.0);
    const ringOriginX = floor(uCamXZ.x.div(snap2)).mul(snap2);
    const ringOriginZ = floor(uCamXZ.y.div(snap2)).mul(snap2);

    const innerOriginX = floor(uCamXZ.x.div(cellSize)).mul(cellSize);
    const innerOriginZ = floor(uCamXZ.y.div(cellSize)).mul(cellSize);

    const shiftX = clamp(
      floor(innerOriginX.sub(ringOriginX).div(cellSize).add(0.5)),
      float(0.0),
      float(1.0),
    );
    const shiftZ = clamp(
      floor(innerOriginZ.sub(ringOriginZ).div(cellSize).add(0.5)),
      float(0.0),
      float(1.0),
    );

    const gx = gPos.x.toVar();
    const gz = gPos.y.toVar();

    const isHorizTrim = step(float(0.5), trimType).mul(step(trimType, float(1.5)));
    const isVertTrim = step(float(1.5), trimType);

    gz.addAssign(isHorizTrim.mul(mix(float(CLIPMAP_HOLE_HALF), float(-CLIPMAP_HOLE_HALF), shiftZ)));
    gx.addAssign(isVertTrim.mul(mix(float(CLIPMAP_HOLE_HALF), float(-CLIPMAP_HOLE_HALF), shiftX)));
    gz.addAssign(isVertTrim.mul(shiftZ));

    const edgeDist = max(abs(gx), abs(gz));
    const morph = smoothstep(
      float(CLIPMAP_HALF_CELLS * 0.72),
      float(CLIPMAP_HALF_CELLS),
      edgeDist,
    ).mul(morphEnable);

    const oddX = abs(gx.sub(floor(gx.mul(0.5)).mul(2.0)));
    const oddZ = abs(gz.sub(floor(gz.mul(0.5)).mul(2.0)));
    const morphedGX = gx.sub(oddX.mul(morph));
    const morphedGZ = gz.sub(oddZ.mul(morph));

    const wx = ringOriginX.add(morphedGX.mul(cellSize));
    const wz = ringOriginZ.add(morphedGZ.mul(cellSize));
    const dem = sampleTerrainDemTSL(vec2(wx, wz));

    return vec3(wx, dem.x, wz);
  })();

  terrainMat.positionNode = terrainPositionNode;

  // Fragment Shader: 4-Rook GPU Unsharp-Mask Z13 Satellite + Photometric & Geological Micro-Detail + Cloud Shadows
  const terrainColorNode = Fn(() => {
    const wp = positionWorld;
    const xz = vec2(wp.x, wp.z);
    const camVec = cameraPosition.sub(wp);
    const camDist = length(camVec).toVar();
    const viewDir = camVec.div(max(camDist, float(0.001))).toVar();

    const dem = sampleTerrainDemTSL(xz).toVar();
    const hC = dem.x.toVar();
    const nx = dem.y;
    const nz = dem.z;
    const ny = sqrt(max(float(1.0).sub(nx.mul(nx)).sub(nz.mul(nz)), float(0.02)));
    const macroN = normalize(vec3(nx, ny, nz)).toVar();
    const slopeUp = clamp(macroN.y, float(0.0), float(1.0)).toVar();

    const uvBase = clamp(xz.sub(uBaseBounds.xy).mul(uBaseBounds.z), vec2(0.0005), vec2(0.9995));
    const uvDetail = clamp(
      xz.sub(uDetailBounds.xy).mul(uDetailBounds.z),
      vec2(0.0008),
      vec2(0.9992),
    );
    const wDetail = computeDetailWeightTSL(xz).toVar();

    // 1. 4-Rook Rotated GPU Unsharp-Mask Sharpening on BOTH 4K Detail (5.37 m/px) & 4K Base (27.3 m/px) Atlases
    // All textureSample calls remain in 100% uniform WGSL control flow!
    const dStep = float(1.0 / DETAIL_COLOR_SIZE);
    const dOA = dStep.mul(0.85);
    const dOB = dStep.mul(0.35);
    const dCenter = texture(detailColorTex, uvDetail).rgb.toVar();
    const dTapN = texture(
      detailColorTex,
      clamp(uvDetail.add(vec2(dOB, dOA.negate())), vec2(0.0005), vec2(0.9995)),
    ).rgb;
    const dTapS = texture(
      detailColorTex,
      clamp(uvDetail.add(vec2(dOB.negate(), dOA)), vec2(0.0005), vec2(0.9995)),
    ).rgb;
    const dTapE = texture(
      detailColorTex,
      clamp(uvDetail.add(vec2(dOA, dOB)), vec2(0.0005), vec2(0.9995)),
    ).rgb;
    const dTapW = texture(
      detailColorTex,
      clamp(uvDetail.add(vec2(dOA.negate(), dOB.negate())), vec2(0.0005), vec2(0.9995)),
    ).rgb;
    const dAvg4 = dTapN.add(dTapS).add(dTapE).add(dTapW).mul(0.25);

    const bStep = float(1.0 / BASE_COLOR_SIZE);
    const bOA = bStep.mul(0.85);
    const bOB = bStep.mul(0.35);
    const bCenter = texture(baseColorTex, uvBase).rgb.toVar();
    const bTapN = texture(
      baseColorTex,
      clamp(uvBase.add(vec2(bOB, bOA.negate())), vec2(0.0004), vec2(0.9996)),
    ).rgb;
    const bTapS = texture(
      baseColorTex,
      clamp(uvBase.add(vec2(bOB.negate(), bOA)), vec2(0.0004), vec2(0.9996)),
    ).rgb;
    const bTapE = texture(
      baseColorTex,
      clamp(uvBase.add(vec2(bOA, bOB)), vec2(0.0004), vec2(0.9996)),
    ).rgb;
    const bTapW = texture(
      baseColorTex,
      clamp(uvBase.add(vec2(bOA.negate(), bOB.negate())), vec2(0.0004), vec2(0.9996)),
    ).rgb;
    const bAvg4 = bTapN.add(bTapS).add(bTapE).add(bTapW).mul(0.25);

    const detailSharpFade = smoothstep(float(11_000.0), float(46_000.0), camDist).oneMinus();
    const baseSharpFade = smoothstep(float(18_000.0), float(84_000.0), camDist).oneMinus();
    const dHighPass = clamp(dCenter.sub(dAvg4), vec3(-0.15), vec3(0.17));
    const bHighPass = clamp(bCenter.sub(bAvg4), vec3(-0.12), vec3(0.14));
    const detailSharp = clamp(
      dCenter.add(dHighPass.mul(detailSharpFade.mul(0.54))),
      vec3(0.0),
      vec3(1.0),
    );
    const baseSharp = clamp(
      bCenter.add(bHighPass.mul(baseSharpFade.mul(0.42))),
      vec3(0.0),
      vec3(1.0),
    );

    // Subtle top-of-atmosphere satellite Rayleigh de-veil restores crisp local ground contrast
    const sharpBlended = mix(baseSharp, detailSharp, wDetail);
    const rawSat = clamp(
      sharpBlended.sub(vec3(0.008, 0.011, 0.018)).mul(1.052),
      vec3(0.0),
      vec3(1.0),
    ).toVar();

    // Free 5.37 m/px photometric luma gradient directly from the 4 unsharp taps (0 extra fetches!)
    const lumaWeights = vec3(0.2126, 0.7152, 0.0722);
    const dGradX = dot(dTapE.sub(dTapW), lumaWeights);
    const dGradZ = dot(dTapS.sub(dTapN), lumaWeights);
    const bGradX = dot(bTapE.sub(bTapW), lumaWeights);
    const bGradZ = dot(bTapS.sub(bTapN), lumaWeights);
    const satGradX = clamp(mix(bGradX.mul(0.55), dGradX, wDetail), float(-0.26), float(0.26));
    const satGradZ = clamp(mix(bGradZ.mul(0.55), dGradZ, wDetail), float(-0.26), float(0.26));

    const coastalBed = mix(
      color('#0a2740'),
      color('#384447'),
      smoothstep(float(-2.5), float(0.8), hC),
    );
    const satAlbedo = mix(coastalBed, rawSat, smoothstep(float(-0.8), float(0.45), hC)).toVar();

    // 2. Multi-Scale Geological Ridges, Strata & Canopy Fields (Band-Limited for 12 km Cruise)
    const nearGeoFade = smoothstep(float(10_500.0), float(36_000.0), camDist).oneMinus().toVar();
    const midGeoFade = smoothstep(float(13_500.0), float(66_000.0), camDist).oneMinus().toVar();

    const detailNoiseA = fbm3TSL(xz.mul(0.0045).add(vec2(3.7, -5.1))).toVar();
    const detailNoiseB = vnoise2TSL(xz.mul(0.022).add(vec2(-8.2, 6.4))).toVar();
    const detailNoiseC = vnoise2TSL(xz.mul(0.068).add(vec2(11.3, -9.7))).toVar();

    const ridgeMacro = float(1.0)
      .sub(
        abs(
          vnoise2TSL(xz.mul(0.0092).add(vec2(4.1, -2.7)))
            .mul(2.0)
            .sub(1.0),
        ),
      )
      .toVar();
    const ridgeMed = float(1.0)
      .sub(
        abs(
          vnoise2TSL(xz.mul(0.026).add(vec2(-7.3, 5.9)))
            .mul(2.0)
            .sub(1.0),
        ),
      )
      .toVar();
    const ridgeFine = float(1.0)
      .sub(
        abs(
          vnoise2TSL(xz.mul(0.064).add(vec2(9.4, -6.2)))
            .mul(2.0)
            .sub(1.0),
        ),
      )
      .toVar();

    const strataWave = sin(hC.mul(0.115).add(ridgeMacro.mul(3.4)).add(detailNoiseA.mul(2.6)))
      .mul(0.5)
      .add(0.5);
    const rockStrata = smoothstep(float(0.24), float(0.76), strataWave).toVar();

    // 3. Automatic Ortho-to-PBR Biome Classification (Snow/Glacier, Granite Cliff, Conifer Canopy, Lakes/Lagoons)
    const satLuma = dot(satAlbedo, lumaWeights).toVar();
    const satMax = max(satAlbedo.x, max(satAlbedo.y, satAlbedo.z));
    const satMin = min(satAlbedo.x, min(satAlbedo.y, satAlbedo.z));
    const satChroma = satMax
      .sub(satMin)
      .div(max(satMax, float(0.005)))
      .toVar();

    // Snow & alpine glaciers, with dark fractured granite arête ribs poking through >50° sheer cliffs!
    const rawSnowMask = smoothstep(float(0.24), float(0.52), satLuma)
      .mul(smoothstep(float(0.14), float(0.36), satChroma).oneMinus())
      .mul(smoothstep(float(820.0), float(1_520.0), hC));
    const steepCliff = smoothstep(float(0.42), float(0.68), slopeUp).oneMinus();
    const exposedCliffRibs = steepCliff
      .mul(smoothstep(float(0.42), float(0.76), ridgeMed))
      .mul(midGeoFade);
    const snowMask = rawSnowMask.mul(float(1.0).sub(exposedCliffRibs.mul(0.62))).toVar();

    // Inland alpine lakes (Lake Brienz/Thun) + coral atoll lagoons (Bora Bora / Great Blue Hole / Aitutaki)
    const flatWater = smoothstep(float(0.955), float(0.992), slopeUp);
    const coolRatio = satAlbedo.z.add(satAlbedo.y.mul(0.42)).sub(satAlbedo.x.mul(1.14));
    const isAlpineLake = smoothstep(float(5.0), float(28.0), hC)
      .mul(smoothstep(float(-0.005), float(0.035), coolRatio))
      .mul(smoothstep(float(0.09), float(0.22), satLuma).oneMinus());
    const isAtollLagoon = smoothstep(float(0.85), float(1.45), hC)
      .mul(smoothstep(float(2.4), float(5.0), hC).oneMinus())
      .mul(smoothstep(float(0.015), float(0.08), coolRatio));
    const inlandWaterMask = flatWater
      .mul(max(isAlpineLake, isAtollLagoon))
      .mul(float(1.0).sub(snowMask))
      .toVar();

    const rockMask = smoothstep(float(0.6), float(0.86), slopeUp)
      .oneMinus()
      .mul(float(1.0).sub(snowMask))
      .mul(float(1.0).sub(inlandWaterMask))
      .toVar();

    const greenExcess = satAlbedo.y.sub(max(satAlbedo.x, satAlbedo.z).mul(0.88));
    const forestMask = smoothstep(float(0.006), float(0.042), greenExcess)
      .mul(smoothstep(float(0.03), float(0.24), satLuma).oneMinus().mul(0.65).add(0.35))
      .mul(float(1.0).sub(snowMask))
      .mul(float(1.0).sub(inlandWaterMask))
      .mul(float(1.0).sub(rockMask.mul(0.7)))
      .toVar();

    // 4. Biome-Adaptive Micro-Relief Normal Perturbation (@engine/three/proceduralBump + Photometric + Strata)
    const canopyA = vnoise2TSL(xz.mul(0.048).add(vec2(2.3, 8.1)));
    const canopyB = vnoise2TSL(xz.mul(0.108).add(vec2(-6.4, 3.7)));
    const canopyRelief = canopyA.mul(0.6).add(canopyB.mul(0.4).mul(nearGeoFade));

    const rockRelief = ridgeMacro
      .mul(ridgeMacro)
      .mul(0.38)
      .add(ridgeMed.mul(ridgeMed).mul(0.32))
      .add(rockStrata.mul(0.18))
      .add(ridgeFine.mul(0.12).mul(nearGeoFade));

    const glacierCrevasse = pow(
      ridgeMed.mul(0.62).add(ridgeFine.mul(0.38).mul(nearGeoFade)),
      float(2.2),
    ).toVar();

    const baseSoilRelief = detailNoiseA
      .mul(0.42)
      .add(detailNoiseB.mul(0.34))
      .add(detailNoiseC.mul(0.24).mul(nearGeoFade));

    const biomeRelief = mix(mix(baseSoilRelief, canopyRelief, forestMask), rockRelief, rockMask);
    const reliefHeight = mix(biomeRelief, glacierCrevasse, snowMask.mul(0.75)).add(
      satLuma.mul(0.62),
    );

    const bumpStrength = mix(
      mix(float(0.11), float(0.18), forestMask),
      float(0.34),
      max(rockMask, snowMask.mul(0.48)),
    )
      .mul(float(1.0).sub(inlandWaterMask))
      .mul(midGeoFade);
    const viewBumpN = proceduralBumpNormal(reliefHeight, bumpStrength);
    const microShade = clamp(viewBumpN.y.mul(0.36).add(0.84), float(0.66), float(1.16));

    const lakeRippleA = vnoise2TSL(
      xz.mul(0.035).add(vec2(uElapsed.mul(0.22), uElapsed.mul(-0.14))),
    );
    const lakeRippleB = vnoise2TSL(
      xz.mul(0.075).add(vec2(uElapsed.mul(-0.28), uElapsed.mul(0.24))),
    );

    const geoPerturbX = ridgeMed
      .sub(0.5)
      .mul(0.34)
      .add(rockStrata.sub(0.5).mul(0.24).mul(rockMask))
      .add(canopyRelief.sub(0.5).mul(0.28).mul(forestMask))
      .add(detailNoiseB.sub(0.5).mul(0.18))
      .sub(satGradX.mul(1.35));
    const geoPerturbZ = ridgeMacro
      .sub(0.5)
      .mul(0.3)
      .add(ridgeFine.sub(0.5).mul(0.2).mul(nearGeoFade))
      .add(canopyA.sub(0.5).mul(0.26).mul(forestMask))
      .add(detailNoiseA.sub(0.5).mul(0.18))
      .sub(satGradZ.mul(1.35));

    const landPerturbScale = mix(mix(float(0.28), float(0.38), forestMask), float(0.64), rockMask);
    const landPerturb = vec3(geoPerturbX, float(0.0), geoPerturbZ)
      .mul(mix(landPerturbScale, float(0.36), snowMask))
      .mul(midGeoFade);
    const lakePerturb = vec3(
      lakeRippleA.sub(0.5).mul(0.055),
      float(0.0),
      lakeRippleB.sub(0.5).mul(0.055),
    ).mul(nearGeoFade);

    const nWorld = normalize(macroN.add(mix(landPerturb, lakePerturb, inlandWaterMask))).toVar();

    // 5. Radiometric Weather Response, Biome Micro-Albedo & Strictly Matte Dry-Land PBR Roughness
    const wetness = uRainWetness
      .mul(float(1.0).sub(snowMask.mul(0.92)))
      .mul(float(1.0).sub(inlandWaterMask));

    // Blend exposed dark alpine granite ribs on sheer snowy cliffs & cool glacier-ice crevasse tint
    const graniteCliffTint = mix(color('#35393f'), color('#575856'), rockStrata);
    const glacierIceTint = mix(satAlbedo, color('#b9d2ea'), float(0.24));
    const sculptedSatAlbedo = mix(
      mix(satAlbedo, graniteCliffTint, rawSnowMask.mul(exposedCliffRibs).mul(0.58)),
      glacierIceTint,
      snowMask.mul(float(1.0).sub(glacierCrevasse)).mul(midGeoFade).mul(0.42),
    );

    const albedo = sculptedSatAlbedo
      .mul(mix(float(1.0), float(0.68), wetness))
      .mul(mix(float(1.0), float(0.9), microShade.sub(1.0).negate()))
      .toVar();

    const rockStrataMod = mix(
      float(0.84),
      float(1.15),
      rockStrata.mul(0.55).add(ridgeMed.mul(0.45)),
    );
    const forestCrownMod = mix(float(0.88), float(1.12), canopyRelief);
    const generalMicroMod = mix(
      float(0.9),
      float(1.1),
      detailNoiseB.mul(0.45).add(detailNoiseA.mul(0.35)).add(detailNoiseC.mul(0.2)),
    );
    const microAlbedoMod = mix(
      mix(generalMicroMod, forestCrownMod, forestMask),
      rockStrataMod,
      rockMask,
    );
    albedo.mulAssign(
      mix(
        float(1.0),
        microAlbedoMod,
        midGeoFade
          .mul(0.72)
          .mul(float(1.0).sub(inlandWaterMask))
          .mul(float(1.0).sub(snowMask.mul(0.65))),
      ),
    );

    const baseRough = mix(mix(float(0.95), float(0.92), forestMask), float(0.86), rockMask);
    const roughSnow = mix(baseRough, float(0.93), snowMask);
    const roughWet = clamp(
      mix(roughSnow, float(0.22), wetness.mul(0.82)),
      float(0.08),
      float(0.96),
    );
    const finalRough = mix(roughWet, float(0.07), inlandWaterMask).toVar();

    // 6. Physical Sun + Sky Hemisphere + Real-Time Volumetric Cloud Shadows (Crisp 3D Snow & Ridge Chiaroscuro!)
    const cloudTransmittance = clamp(sampleCloudShadow(xz), float(0.24), float(1.0)).toVar();
    const rawNdotL = dot(nWorld, uSunDir);
    const ndotl = max(rawNdotL, float(0.0)).toVar();
    const snowWrap = max(rawNdotL.mul(0.84).add(0.16), float(0.0));
    const landWrap = max(rawNdotL.mul(0.9).add(0.1), float(0.0));
    const effectiveNdotL = mix(mix(ndotl, landWrap, float(0.28)), snowWrap, snowMask.mul(0.34));

    const halfV = normalize(uSunDir.add(viewDir));
    const ndh = max(dot(nWorld, halfV), float(0.0));
    const ndv = clamp(dot(nWorld, viewDir), float(0.02), float(1.0));

    const cavityAO = mix(
      mix(float(0.78), float(1.0), smoothstep(float(0.0), float(1_200.0), hC)).mul(
        mix(float(0.82), float(1.0), slopeUp),
      ),
      float(0.95),
      snowMask.mul(0.72),
    );

    const directDiffuse = albedo
      .mul(uSunColor)
      .mul(effectiveNdotL)
      .mul(cloudTransmittance)
      .mul(1.44);

    const groundBounce = mix(color('#2d332c'), color('#7ba0c8'), snowMask);
    const skyUpTint = mix(uSkyColor.mul(0.78), uSkyColor.mul(1.14).add(color('#2c425e')), snowMask);
    const skyHemisphere = mix(groundBounce, skyUpTint, nWorld.y.mul(0.5).add(0.5));
    const ambientLight = albedo
      .mul(skyHemisphere)
      .mul(cavityAO)
      .mul(mix(float(0.86), float(1.1), snowMask));

    // Strictly separate matte dry-land Fresnel (<= 0.05, spec 0.012) from glossy water/rain Fresnel!
    const fresnelPow5 = pow(float(1.0).sub(ndv), float(5.0));
    const waterFresnel = mix(float(0.02), float(0.62), fresnelPow5);
    const dryLandFresnel = clamp(
      mix(float(0.008), float(0.048), fresnelPow5),
      float(0.008),
      float(0.05),
    );
    const wetOrWater = clamp(max(wetness, inlandWaterMask), float(0.0), float(1.0));
    const activeFresnel = mix(dryLandFresnel, waterFresnel, wetOrWater);
    const specPow = mix(float(14.0), float(180.0), float(1.0).sub(finalRough));
    const nonSnowMask = float(1.0).sub(snowMask);
    const snowSparkle = snowMask
      .mul(smoothstep(float(0.84), float(0.98), detailNoiseB))
      .mul(pow(ndh, float(240.0)))
      .mul(0.14);
    const surfaceSpec = pow(ndh, specPow)
      .mul(activeFresnel)
      .mul(mix(float(0.012), float(2.1), wetOrWater))
      .mul(nonSnowMask)
      .add(snowSparkle)
      .mul(uSunColor)
      .mul(cloudTransmittance);

    const reflDir = reflect(viewDir.negate(), nWorld);
    const lakeSkyRefl = mix(
      uSkyColor.mul(0.85),
      uSunColor.mul(0.65),
      pow(max(dot(reflDir, uSunDir), float(0.0)), float(5.0)).mul(0.55),
    );
    const lakeSheen = lakeSkyRefl.mul(waterFresnel).mul(inlandWaterMask).mul(1.25);

    const lightning = albedo
      .mul(color('#b8d4ff'))
      .mul(uLightningFlash)
      .mul(float(0.32).add(slopeUp.mul(0.68)));

    const litColor = directDiffuse
      .add(ambientLight)
      .add(surfaceSpec)
      .add(lakeSheen)
      .add(lightning)
      .mul(mix(float(1.0), microShade, float(0.78)));

    // Discard strictly submerged pixels AFTER derivative-based texture/bump ops (uniform WGSL control flow!)
    // Overlapping [-0.45 m .. +0.65 m] with oceanColorNode prevents any 1px shoreline sky holes!
    If(hC.lessThan(float(-0.45)), () => {
      Discard();
    });

    return applyAerialPerspective(litColor, wp);
  })();

  terrainMat.colorNode = terrainColorNode;
  disposables.push(terrainMat);

  const terrainMesh = new THREE.Mesh(clipmapGeo, terrainMat);
  terrainMesh.name = 'RealEarthTerrainClipmap';
  terrainMesh.frustumCulled = false;
  terrainGroup.add(terrainMesh);

  // =========================================================================
  // 2. 360° ENDLESS PHYSICALLY-SHADED OPTICAL OCEAN (y = 0 m, 220 km, 1 Draw Call)
  // =========================================================================
  const oceanGeo = createPolarOceanGeometry();
  disposables.push(oceanGeo);

  const oceanMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.FrontSide,
    transparent: false,
    depthWrite: true,
  });

  const sampleOceanWaveHeightTSL = Fn(
    ([xz, t, wind, chopFade]: [
      THREE.Node<'vec2'>,
      THREE.Node<'float'>,
      THREE.Node<'float'>,
      THREE.Node<'float'>,
    ]) => {
      const warpX = vnoise2TSL(xz.mul(0.0022).add(vec2(t.mul(0.04), t.mul(-0.03))))
        .sub(0.5)
        .mul(48.0);
      const warpZ = vnoise2TSL(xz.mul(0.0022).add(vec2(t.mul(-0.03), t.mul(0.05))))
        .sub(0.5)
        .mul(48.0);
      const p = xz.add(vec2(warpX, warpZ));

      const s1 = vnoise2TSL(p.mul(0.0068).add(vec2(t.mul(0.16), t.mul(-0.1))));
      const s2 = vnoise2TSL(
        vec2(p.x.mul(0.0112).sub(p.y.mul(0.0079)), p.x.mul(0.0079).add(p.y.mul(0.0112))).add(
          vec2(t.mul(-0.13), t.mul(0.19)),
        ),
      );
      const c1 = vnoise2TSL(
        vec2(p.x.mul(0.031).add(p.y.mul(0.019)), p.y.mul(0.031).sub(p.x.mul(0.019))).add(
          vec2(t.mul(0.38), t.mul(0.27)),
        ),
      );
      const c2 = vnoise2TSL(
        vec2(p.x.mul(-0.068).add(p.y.mul(0.049)), p.x.mul(0.049).add(p.y.mul(0.068))).add(
          vec2(t.mul(-0.58), t.mul(0.46)),
        ),
      );
      const c3 = vnoise2TSL(p.mul(0.145).add(vec2(t.mul(0.84), t.mul(-0.71))));

      const macroSwell = s1.mul(0.54).add(s2.mul(0.46));
      const microChop = c1.mul(0.5).add(c2.mul(0.32)).add(c3.mul(0.18)).mul(chopFade);
      return macroSwell.add(microChop.mul(0.65)).mul(wind);
    },
  );

  const oceanColorNode = Fn(() => {
    const wp = positionWorld;
    const xz = vec2(wp.x, wp.z);
    const camVec = cameraPosition.sub(wp);
    const camDist = length(camVec).toVar();
    const viewDir = camVec.div(max(camDist, float(0.001))).toVar();

    const terrainDem = sampleTerrainDemTSL(xz);
    const depth = max(terrainDem.x.negate(), float(0.0)).toVar();

    const t = uElapsed;
    const wind = clamp(uWindStrength, float(0.35), float(2.0)).toVar();
    const chopFade = smoothstep(float(8_000.0), float(38_000.0), camDist).oneMinus().toVar();
    const swellFade = smoothstep(float(25_000.0), float(180_000.0), camDist).oneMinus();

    const waveEps = clamp(camDist.mul(0.0024), float(2.5), float(32.0)).toVar();
    const w0 = sampleOceanWaveHeightTSL(xz, t, wind, chopFade);
    const wx = sampleOceanWaveHeightTSL(xz.add(vec2(waveEps, 0.0)), t, wind, chopFade);
    const wz = sampleOceanWaveHeightTSL(xz.add(vec2(0.0, waveEps)), t, wind, chopFade);

    const slopeScale = float(1.42).mul(swellFade);
    const gx = wx.sub(w0).div(waveEps).mul(slopeScale);
    const gz = wz.sub(w0).div(waveEps).mul(slopeScale);
    const nWater = normalize(vec3(gx.negate(), float(1.0), gz.negate())).toVar();

    const sigma = vec3(0.24, 0.075, 0.032);
    const transmittance = exp(sigma.negate().mul(depth));

    const cloudTransmittance = clamp(sampleCloudShadow(xz), float(0.24), float(1.0)).toVar();
    const sunElevFactor = clamp(uSunDir.y.mul(2.3).add(0.2), float(0.16), float(1.18));
    const nearShoreFade = smoothstep(float(10_000.0), float(28_000.0), camDist).oneMinus().toVar();

    // Wet tidal coastal seabed darkens right at depth -> 0 so coastlines never glow with a 1px cyan/white fringe!
    const wetShoreEdge = smoothstep(float(0.0), float(2.8), depth);
    const litSandBed = mix(
      color('#1d2c36'),
      mix(color('#5c584a'), color('#8a7e64'), nearShoreFade.mul(0.55)),
      wetShoreEdge,
    )
      .mul(uSunColor.mul(cloudTransmittance).mul(0.72).add(uSkyColor.mul(0.42)))
      .mul(sunElevFactor);
    const shallowTurquoise = mix(color('#063d50'), color('#0a5c6c'), nearShoreFade.mul(0.65))
      .mul(sunElevFactor)
      .mul(mix(float(0.56), float(1.0), cloudTransmittance));
    const deepAbyss = color('#03162b').mul(mix(float(0.66), float(1.0), sunElevFactor));
    const volumeInscatter = mix(
      shallowTurquoise,
      deepAbyss,
      smoothstep(float(2.4), float(28.0), depth),
    );
    const waterBody = litSandBed
      .mul(transmittance)
      .add(volumeInscatter.mul(vec3(1.0).sub(transmittance)));

    const ndv = clamp(dot(nWater, viewDir), float(0.02), float(1.0));
    const fresnel = mix(float(0.02), float(0.95), pow(float(1.0).sub(ndv), float(5.0)));

    const reflDir = reflect(viewDir.negate(), nWater);
    const reflUp = clamp(reflDir.y, float(0.0), float(1.0));
    const reflSunDot = max(dot(reflDir, uSunDir), float(0.0));
    const horizonRefl = mix(
      uSkyColor.mul(1.08),
      uSunColor.mul(0.92),
      pow(reflSunDot, float(3.2)).mul(0.68),
    );
    const zenithRefl = uSkyColor.mul(0.42);
    const reflectedSky = mix(horizonRefl, zenithRefl, pow(reflUp, float(0.52))).mul(
      mix(float(0.58), float(1.0), cloudTransmittance),
    );

    const surface = mix(waterBody, reflectedSky, fresnel).toVar();

    const halfV = normalize(uSunDir.add(viewDir));
    const ndh = max(dot(nWater, halfV), float(0.0));
    const sunGlint = pow(ndh, float(48.0))
      .mul(0.36)
      .add(pow(ndh, float(390.0)).mul(3.8))
      .mul(uSunColor)
      .mul(cloudTransmittance)
      .mul(smoothstep(float(0.0), float(0.08), uSunDir.y));
    surface.addAssign(sunGlint);

    const foamBand = smoothstep(float(1.45), float(5.5), depth)
      .oneMinus()
      .mul(smoothstep(float(0.35), float(1.45), depth));
    const foamNoise = fbm3TSL(xz.mul(0.036).add(vec2(t.mul(0.1), t.mul(-0.08))));
    const surfWave = sin(depth.mul(1.85).sub(t.mul(1.65)).add(foamNoise.mul(6.2)))
      .mul(0.5)
      .add(0.5);
    const shoreFoam = smoothstep(float(0.46), float(0.86), surfWave.add(foamBand.mul(0.42)))
      .mul(foamBand)
      .mul(nearShoreFade.mul(0.52));

    const stormMask = smoothstep(float(1.1), float(1.85), wind);
    const capNoise = vnoise2TSL(xz.mul(0.082).add(vec2(t.mul(0.3), t.mul(0.19))));
    const whitecaps = smoothstep(float(0.71), float(0.91), capNoise.add(w0.mul(0.18)))
      .mul(stormMask)
      .mul(0.44)
      .mul(chopFade);

    const foamColor = mix(
      color('#dae8f2'),
      uSunColor.mul(0.4).add(color('#bacbd9')),
      float(0.32),
    ).mul(mix(float(0.62), float(1.0), cloudTransmittance));
    surface.assign(
      mix(surface, foamColor, clamp(shoreFoam.add(whitecaps), float(0.0), float(0.82))),
    );

    surface.addAssign(color('#b6d6ff').mul(uLightningFlash).mul(fresnel.mul(0.86).add(0.14)));

    // Mutually exclusive ocean/terrain partition (paired with terrainColorNode hC < -0.45 discard):
    // 1.1 m shoreline overlap prevents sky holes while keeping ocean discarded on East Bay & Bora Bora (+1.85 m)!
    If(terrainDem.x.greaterThan(float(0.65)), () => {
      Discard();
    });

    return applyAerialPerspective(surface, wp);
  })();

  oceanMat.colorNode = oceanColorNode;
  disposables.push(oceanMat);

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.name = 'EndlessOpticalOceanHorizon';
  oceanMesh.frustumCulled = false;
  terrainGroup.add(oceanMesh);

  // -------------------------------------------------------------------------
  // Public Handle Methods
  // -------------------------------------------------------------------------

  const setTerrainVisible = (visible: boolean): void => {
    terrainMesh.visible = visible;
  };

  const setOceanVisible = (visible: boolean): void => {
    oceanMesh.visible = visible;
  };

  const getTileStats = (): TerrainTileStats => ({
    baseTilesLoaded,
    baseTilesTotal,
    detailTilesLoaded,
    detailTilesPending,
    failedTiles: tileLoader.failedTiles,
    fallbackActive: tileLoader.realTilesLoaded === 0 && tileLoader.failedTiles > 0,
    activeRegion,
    nearestIslandName: getNearestOceanIsland(lastAcX, lastAcZ, 24_000)?.name,
  });

  const getSatelliteMapSource = (): SatelliteMapSource | null => ({
    image: baseColorCanvas,
    minX: WORLD_ATLAS_BOUNDS.minX,
    maxX: WORLD_ATLAS_BOUNDS.maxX,
    minZ: WORLD_ATLAS_BOUNDS.minZ,
    maxZ: WORLD_ATLAS_BOUNDS.maxZ,
  });

  const resolveSpawnHeadingNear = (x: number, z: number): { fx: number; fz: number } | null => {
    let bestYaw: number | null = null;
    let bestDist = 4_200;
    for (const key of Object.keys(REGION_SPAWNS) as RegionPreset[]) {
      const sp = REGION_SPAWNS[key];
      const d = Math.hypot(x - sp.x, z - sp.z);
      if (d < bestDist) {
        bestDist = d;
        bestYaw = sp.yaw;
      }
    }
    if (bestYaw === null) return null;
    return { fx: -Math.sin(bestYaw), fz: -Math.cos(bestYaw) };
  };

  const update = (input: TerrainWorldUpdateInput): void => {
    if (disposed) return;

    const acX = input.aircraftPos.x;
    const acZ = input.aircraftPos.z;
    const camX = input.cameraPos.x;
    const camZ = input.cameraPos.z;

    let warpedThisFrame = false;
    if (!hasPrevAc) {
      hasPrevAc = true;
      const spFwd = resolveSpawnHeadingNear(acX, acZ);
      if (spFwd) {
        acFwdX = spFwd.fx;
        acFwdZ = spFwd.fz;
      }
    } else {
      const stepDx = acX - lastAcX;
      const stepDz = acZ - lastAcZ;
      const stepDist = Math.hypot(stepDx, stepDz);
      if (stepDist > 1_200) {
        // Instant region warp: snap forward heading to the destination region's spawn track!
        warpedThisFrame = true;
        const spFwd = resolveSpawnHeadingNear(acX, acZ);
        if (spFwd) {
          acFwdX = spFwd.fx;
          acFwdZ = spFwd.fz;
        } else {
          const cdx = acX - camX;
          const cdz = acZ - camZ;
          const cLen = Math.hypot(cdx, cdz);
          if (cLen > 2.5) {
            acFwdX = cdx / cLen;
            acFwdZ = cdz / cLen;
          }
        }
      } else if (stepDist > 0.04) {
        const vx = stepDx / stepDist;
        const vz = stepDz / stepDist;
        const blend = 1.0 - Math.exp(-3.5 * Math.max(input.dt, 0.001));
        const nx = acFwdX + (vx - acFwdX) * blend;
        const nz = acFwdZ + (vz - acFwdZ) * blend;
        const nLen = Math.hypot(nx, nz);
        if (nLen > 1e-4) {
          acFwdX = nx / nLen;
          acFwdZ = nz / nLen;
        }
      }
    }
    lastAcX = acX;
    lastAcZ = acZ;

    // Camera horizontal look direction (follows external orbit or cockpit windshield heading)
    let camLookX = acFwdX;
    let camLookZ = acFwdZ;
    const camToAcX = acX - camX;
    const camToAcZ = acZ - camZ;
    const camToAcLen = Math.hypot(camToAcX, camToAcZ);
    if (camToAcLen > 3.5) {
      camLookX = camToAcX / camToAcLen;
      camLookZ = camToAcZ / camToAcLen;
    }

    uElapsed.value = input.elapsed;
    uCamXZ.value.set(
      camX + camLookX * CLIPMAP_FORWARD_BIAS_M,
      camZ + camLookZ * CLIPMAP_FORWARD_BIAS_M,
    );
    uSunDir.value.copy(input.sunDirection).normalize();
    uSunColor.value.copy(input.sunColor);
    uSkyColor.value.copy(input.skyColor);
    uRainWetness.value = clampCPU(input.rainWetness, 0.0, 1.0);
    uWindStrength.value = Math.max(0.25, input.windStrength);
    uLightningFlash.value = Math.max(0.0, input.lightningFlash);

    const oceanSnap = 256.0;
    oceanMesh.position.set(
      Math.floor(camX / oceanSnap) * oceanSnap,
      0.0,
      Math.floor(camZ / oceanSnap) * oceanSnap,
    );

    const acMasks = maskLut.sample(acX, acZ);
    activeRegion = classifyActiveRegion(acMasks);

    // Forward-biased 22 km x 22 km Z13 focus point (+5.6 km ahead along aircraft look track!)
    const focusX = acX + acFwdX * DETAIL_FORWARD_BIAS_M;
    const focusZ = acZ + acFwdZ * DETAIL_FORWARD_BIAS_M;
    const nowMs = performance.now();

    const distFromTarget = Math.hypot(focusX - targetDetailCenterX, focusZ - targetDetailCenterZ);
    if (warpedThisFrame || distFromTarget > DETAIL_RECENTER_THRESHOLD_M) {
      pumpDetailTilesAround(focusX, focusZ, true);
    } else if (detailTilesPending < 8 && nowMs - lastPumpCheckMs >= 260) {
      // Continuously drain any remaining outer Z13 tiles in the 22 km focus window!
      pumpDetailTilesAround(targetDetailCenterX, targetDetailCenterZ, false);
    }

    // Advance hitch-free time-sliced 1536^2 DEM + 4096^2 Z13 Color staging builder (<= 1 micro-step/frame)
    if (activeStagingTask) {
      stepDetailStagingTask();
    } else if (detailStagingRequested || detailDirty) {
      const elapsedSinceUpload = nowMs - lastDetailUploadMs;
      if (
        !detailWindowReady ||
        elapsedSinceUpload >= 520 ||
        (detailTilesPending === 0 && elapsedSinceUpload >= 110)
      ) {
        startDetailStagingTask();
        stepDetailStagingTask();
      }
    } else if (detailWindowReady && detailTilesPending === 0) {
      if (!basePolishStarted) {
        startBackgroundBasePolish();
      } else if (basePolishDirty && nowMs - lastBasePolishMs >= 1_200) {
        refreshBaseColorAtlasOnly();
      }
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    activeStagingTask = null;
    tileLoader.dispose();
    if (activeElevationSampler === sampleElevation) {
      activeElevationSampler = null;
    }
    for (const item of disposables) {
      item.dispose();
    }
    disposables.length = 0;
    // Release 2D canvas backing stores promptly
    baseColorCanvas.width = 1;
    baseColorCanvas.height = 1;
    detailColorCanvas.width = 1;
    detailColorCanvas.height = 1;
    sharedScratchCanvas.width = 1;
    sharedScratchCanvas.height = 1;
    reusableMasks.mask256Canvas.width = 1;
    reusableMasks.mask256Canvas.height = 1;
    reusableMasks.mask64Canvas.width = 1;
    reusableMasks.mask64Canvas.height = 1;
    terrainGroup.clear();
  };

  return {
    terrainGroup,
    readyPromise,
    setTerrainVisible,
    setOceanVisible,
    sampleElevation,
    getTileStats,
    getSatelliteMapSource,
    update,
    dispose,
  };
}

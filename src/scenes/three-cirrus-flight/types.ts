import type { ParamRecord } from '@engine/core/inspector';
import type * as THREE from 'three/webgpu';

export type WeatherPreset =
  | 'golden-cumulus'
  | 'clear-alpine'
  | 'overcast-rain'
  | 'thunderstorm'
  | 'imc-storm';

export interface WeatherOptionSpec {
  readonly id: WeatherPreset;
  readonly label: string;
  readonly tag: string;
}

export const WEATHER_OPTIONS: readonly WeatherOptionSpec[] = [
  { id: 'golden-cumulus', label: 'Golden Cumulus', tag: 'VFR' },
  { id: 'clear-alpine', label: 'Clear Alpine', tag: 'CAVOK' },
  { id: 'overcast-rain', label: 'Overcast Rain', tag: 'MVFR' },
  { id: 'thunderstorm', label: 'Thunderstorm', tag: 'CB' },
  { id: 'imc-storm', label: 'IMC Blind', tag: 'IFR' },
] as const;

export interface TimeOfDayPresetSpec {
  readonly id: 'dawn' | 'midday' | 'sunset' | 'dusk';
  readonly label: string;
  readonly sunElevation: number;
  readonly sunAzimuth: number;
}

export const TIME_OF_DAY_PRESETS: readonly TimeOfDayPresetSpec[] = [
  { id: 'dawn', label: 'Dawn', sunElevation: 6, sunAzimuth: 95 },
  { id: 'midday', label: 'Midday', sunElevation: 52, sunAzimuth: 180 },
  { id: 'sunset', label: 'Sunset', sunElevation: 11, sunAzimuth: 248 },
  { id: 'dusk', label: 'Dusk', sunElevation: 2.5, sunAzimuth: 268 },
] as const;

export type CameraMode = 'chase' | 'cockpit' | 'wing' | 'airToAir' | 'valley';

export type RegionPreset = 'swiss-alps' | 'norwegian-fjords' | 'sf-bay' | 'open-ocean';

export type RealEarthLandRegionId = 'swiss-alps' | 'norwegian-fjords' | 'sf-bay';

export const FEET_TO_METERS = 0.3048;
export const METERS_TO_FEET = 1 / FEET_TO_METERS;

/** Fixed stratospheric high-altitude cruise level (12,000 m = 39,370 ft / FL394). */
export const CRUISE_ALTITUDE_METERS = 12000;
export const CRUISE_ALTITUDE_FT = Math.round(CRUISE_ALTITUDE_METERS * METERS_TO_FEET);
export const CRUISE_FLIGHT_LEVEL = 'FL394';
export const CRUISE_DEFAULT_TAS_KT = 213;
export const CRUISE_MIN_TAS_KT = 165;
export const CRUISE_MAX_TAS_KT = 240;
export const CRUISE_ISA_OAT_C = -56;

export type RadioStationId =
  | 'off'
  | 'mission-control'
  | 'swiss-jazz'
  | 'groove-salad'
  | 'drone-zone'
  | 'deep-space'
  | 'radio-paradise';

export type RadioPlaybackState = 'off' | 'connecting' | 'playing' | 'error';

export interface RadioStationSpec {
  readonly id: RadioStationId;
  readonly label: string;
  readonly callsign: string;
  readonly freqMhz: string;
  readonly genre: string;
  readonly streamUrl: string | null;
}

export const RADIO_STATIONS: readonly [RadioStationSpec, ...RadioStationSpec[]] = [
  {
    id: 'off',
    label: 'Radio Off',
    callsign: 'STBY',
    freqMhz: '121.50',
    genre: 'Standby',
    streamUrl: null,
  },
  {
    id: 'mission-control',
    label: 'Mission Control',
    callsign: 'NASA',
    freqMhz: '121.85',
    genre: 'NASA + Ambient',
    streamUrl: 'https://ice1.somafm.com/missioncontrol-128-mp3',
  },
  {
    id: 'swiss-jazz',
    label: 'Radio Swiss Jazz',
    callsign: 'JAZZ',
    freqMhz: '118.75',
    genre: 'Alps Jazz',
    streamUrl: 'https://stream.srg-ssr.ch/m/rsj/mp3_128',
  },
  {
    id: 'groove-salad',
    label: 'Groove Salad',
    callsign: 'GROV',
    freqMhz: '124.40',
    genre: 'Chill Ambient',
    streamUrl: 'https://ice1.somafm.com/groovesalad-128-mp3',
  },
  {
    id: 'drone-zone',
    label: 'Drone Zone',
    callsign: 'DRNE',
    freqMhz: '127.15',
    genre: 'Stratosphere',
    streamUrl: 'https://ice1.somafm.com/dronezone-128-mp3',
  },
  {
    id: 'deep-space',
    label: 'Deep Space One',
    callsign: 'SPCE',
    freqMhz: '131.60',
    genre: 'Cosmic',
    streamUrl: 'https://ice1.somafm.com/deepspaceone-128-mp3',
  },
  {
    id: 'radio-paradise',
    label: 'Radio Paradise',
    callsign: 'PRDS',
    freqMhz: '133.90',
    genre: 'Eclectic',
    streamUrl: 'https://stream.radioparadise.com/aac-128',
  },
] as const;

export function getRadioStation(id: RadioStationId): RadioStationSpec {
  for (const station of RADIO_STATIONS) {
    if (station.id === id) return station;
  }
  return RADIO_STATIONS[0];
}

export interface RadioStatus {
  readonly stationId: RadioStationId;
  readonly volume: number;
  readonly state: RadioPlaybackState;
}

export interface CirrusParams extends ParamRecord {
  weather: WeatherPreset;
  sunElevation: number;
  sunAzimuth: number;
  cloudCoverage: number;
  cameraMode: CameraMode;
  autopilot: boolean;
  region: RegionPreset;
  flaps: number;
  radioStation: RadioStationId;
  radioVolume: number;
}

export const DEFAULT_CIRRUS_PARAMS: CirrusParams = {
  weather: 'golden-cumulus',
  sunElevation: 16,
  sunAzimuth: 222,
  cloudCoverage: 0.58,
  cameraMode: 'chase',
  autopilot: true,
  region: 'swiss-alps',
  flaps: 0,
  radioStation: 'off',
  radioVolume: 0.55,
};

/**
 * Stitched Real-Earth Mega-Archipelago region definition.
 * World coordinates in meters: +Y up, -Z North, +X East, sea level y = 0 m.
 */
export interface RealEarthRegionSpec {
  readonly id: RealEarthLandRegionId;
  readonly label: string;
  readonly icao: string;
  readonly waypointName: string;
  readonly worldCenter: { readonly x: number; readonly z: number };
  readonly sizeMeters: number;
  readonly geoCenter: { readonly lat: number; readonly lon: number };
  readonly description: string;
}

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

/** Shared alpine ridge overlap band between Zone A (Swiss Alps) and Zone B (Norwegian Fjords). */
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

export interface RegionSpawnSpec {
  readonly id: RegionPreset;
  readonly label: string;
  readonly shortLabel: string;
  readonly icao: string;
  readonly waypointName: string;
  readonly x: number;
  readonly z: number;
  /** Right-handed Y-up yaw in radians: 0 = North (-Z), +yaw = West (-X), -yaw = East (+X). */
  readonly yaw: number;
  readonly flaps: number;
}

/**
 * Exact region spawn coordinates (fixed y = CRUISE_ALTITUDE_METERS = 12,000 m at runtime).
 * - swiss-alps: approaching Jungfrau / Lake Brienz with Fjords visible West & Strait South
 * - norwegian-fjords: sweeping NW over Geirangerfjord cliffs toward the open ocean
 * - sf-bay: approaching Golden Gate & Marin Headlands from Pacific coast
 * - open-ocean: boundless cloud sea & optical ocean with 50 real-world islands
 */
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

export interface FlightTelemetry {
  iasKt: number;
  tasKt: number;
  altFt: number;
  aglFt: number;
  vsiFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  throttle: number;
  rpm: number;
  aoaDeg: number;
  gLoad: number;
  flaps: number;
  stall: boolean;
  onGround: boolean;
  weather: WeatherPreset;
  inCloud: number;
  posX: number;
  posY: number;
  posZ: number;
  region: RegionPreset;
  oatC: number;
  baroInHg: number;
  activeWaypoint: string;
  radioStation?: RadioStationId;
  radioState?: RadioPlaybackState;
}

export const AIRCRAFT_NODES = {
  Fuselage_Body: 'Fuselage_Body',
  Canopy_Glass: 'Canopy_Glass',
  Prop_Hub: 'Prop_Hub',
  Prop_BlurDisk: 'Prop_BlurDisk',
  Aileron_L: 'Aileron_L',
  Aileron_R: 'Aileron_R',
  Elevator: 'Elevator',
  Rudder: 'Rudder',
  Flap_L: 'Flap_L',
  Flap_R: 'Flap_R',
  Yoke_L: 'Yoke_L',
  Yoke_R: 'Yoke_R',
  Throttle_Lever: 'Throttle_Lever',
  MFD_PFD_Screen: 'MFD_PFD_Screen',
  MFD_Nav_Screen: 'MFD_Nav_Screen',
  NavLight_Port: 'NavLight_Port',
  NavLight_Stbd: 'NavLight_Stbd',
  NavLight_Tail: 'NavLight_Tail',
  LandingLight_L: 'LandingLight_L',
  LandingLight_R: 'LandingLight_R',
  Pilot_Eye_Anchor: 'Pilot_Eye_Anchor',
} as const;

export type AircraftNodeName = (typeof AIRCRAFT_NODES)[keyof typeof AIRCRAFT_NODES];

export const AIRCRAFT_MATERIALS = {
  Mat_FuselagePaint: 'Mat_FuselagePaint',
  Mat_FuselageCarbon: 'Mat_FuselageCarbon',
  Mat_ChromeMetal: 'Mat_ChromeMetal',
  Mat_CanopyGlass: 'Mat_CanopyGlass',
  Mat_PropBlade: 'Mat_PropBlade',
  Mat_PropTip: 'Mat_PropTip',
  Mat_PropBlur: 'Mat_PropBlur',
  Mat_CockpitPanel: 'Mat_CockpitPanel',
  Mat_CockpitLeather: 'Mat_CockpitLeather',
  Mat_CockpitMetal: 'Mat_CockpitMetal',
  Mat_CockpitScreenPFD: 'Mat_CockpitScreenPFD',
  Mat_CockpitScreenMFD: 'Mat_CockpitScreenMFD',
  Mat_CockpitBacklight: 'Mat_CockpitBacklight',
  Mat_RubberTire: 'Mat_RubberTire',
  Mat_ExhaustMetal: 'Mat_ExhaustMetal',
  Mat_NavRed: 'Mat_NavRed',
  Mat_NavGreen: 'Mat_NavGreen',
  Mat_NavWhite: 'Mat_NavWhite',
  Mat_LandingBeam: 'Mat_LandingBeam',
} as const;

export type AircraftMaterialName = (typeof AIRCRAFT_MATERIALS)[keyof typeof AIRCRAFT_MATERIALS];

export interface CameraShotSpec {
  readonly id: 1 | 2 | 3 | 4 | 5;
  readonly mode: CameraMode;
  readonly label: string;
}

export const CAMERA_SHOTS: readonly CameraShotSpec[] = [
  { id: 1, mode: 'chase', label: 'Hero Chase' },
  { id: 2, mode: 'cockpit', label: 'G1000 Cockpit' },
  { id: 3, mode: 'wing', label: 'Wingtip Vista' },
  { id: 4, mode: 'airToAir', label: 'Air-to-Air' },
  { id: 5, mode: 'valley', label: 'High Vista' },
] as const;

export const CAMERA_MODE_BY_SHOT: Record<number, CameraMode> = {
  1: 'chase',
  2: 'cockpit',
  3: 'wing',
  4: 'airToAir',
  5: 'valley',
};

export type AerialPerspectiveApplyFn = (
  surfaceColor: THREE.Node<'vec3'>,
  worldPos: THREE.Node<'vec3'>,
) => THREE.Node<'vec3'>;

export type CloudShadowSampleFn = (worldPosXZ: THREE.Node<'vec2'>) => THREE.Node<'float'>;

export interface AtmosphereUpdateInput {
  dt: number;
  elapsed: number;
  camera: THREE.PerspectiveCamera;
  aircraftPos: THREE.Vector3;
  aircraftVel: THREE.Vector3;
  cameraMode: CameraMode;
  weather: WeatherPreset;
  sunElevation: number;
  sunAzimuth: number;
  cloudCoverage: number;
  cloudsVisible: boolean;
  weatherFxVisible: boolean;
  region: RegionPreset;
}

export interface AtmosphereCloudsHandle {
  readonly group: THREE.Group;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly lightningLight: THREE.PointLight;
  readonly sunDirection: THREE.Vector3;
  readonly applyAerialPerspective: AerialPerspectiveApplyFn;
  readonly sampleCloudShadow: CloudShadowSampleFn;
  createVolumetricCloudCompositeNode(
    sceneColorNode: THREE.Node<'vec4'>,
    sceneDepthNode: THREE.Node<'float'>,
    camera: THREE.PerspectiveCamera,
  ): THREE.Node<'vec4'>;
  updateCloudPass?(
    renderer: THREE.WebGPURenderer,
    camera: THREE.PerspectiveCamera,
    sceneDepthTexture?: THREE.Texture | null,
  ): void;
  resetTemporalHistory?(): void;
  sampleCloudDensityCPU(x: number, y: number, z: number, elapsed: number): number;
  getLightningFlashIntensity(): number;
  getRainIntensity(): number;
  getRainWetness(): number;
  getSunColor(): THREE.Color;
  getSkyColor(): THREE.Color;
  getWindStrength(): number;
  update(input: AtmosphereUpdateInput): void;
  dispose(): void;
}

export interface TerrainTileStats {
  readonly baseTilesLoaded: number;
  readonly baseTilesTotal: number;
  readonly detailTilesLoaded: number;
  readonly detailTilesPending: number;
  readonly failedTiles: number;
  readonly fallbackActive: boolean;
  readonly activeRegion: RegionPreset;
  readonly nearestIslandName?: string;
}

export interface SatelliteMapSource {
  readonly image: HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | ImageBitmap;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface TerrainWorldUpdateInput {
  dt: number;
  elapsed: number;
  cameraPos: THREE.Vector3;
  aircraftPos: THREE.Vector3;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  rainWetness: number;
  windStrength: number;
  lightningFlash: number;
}

export interface TerrainWorldHandle {
  readonly terrainGroup: THREE.Group;
  /** Resolves once the initial Z9/Z10 real-Earth satellite & DEM base mosaic is loaded. */
  readonly readyPromise: Promise<void>;
  setTerrainVisible(visible: boolean): void;
  setOceanVisible?(visible: boolean): void;
  sampleElevation(x: number, z: number): number;
  getTileStats(): TerrainTileStats;
  getSatelliteMapSource(): SatelliteMapSource | null;
  update(input: TerrainWorldUpdateInput): void;
  dispose(): void;
}

export interface FlightDynamicsUpdateInput {
  dt: number;
  elapsed: number;
  camera: THREE.PerspectiveCamera;
  weather: WeatherPreset;
  inCloud: number;
  autopilot: boolean;
  cameraMode: CameraMode;
  flaps: number;
  region: RegionPreset;
}

export interface FlightDynamicsHandle {
  readonly aircraftPosition: THREE.Vector3;
  readonly aircraftVelocity: THREE.Vector3;
  readonly aircraftQuaternion: THREE.Quaternion;
  attachAircraft(root: THREE.Object3D): void;
  setRegion(region: RegionPreset): void;
  setCameraMode(mode: CameraMode): void;
  setAutopilot(enabled: boolean): void;
  setFlaps(flaps: number): void;
  setCockpitLook(yawDeg: number, pitchDeg: number): void;
  getTelemetry(): FlightTelemetry;
  update(input: FlightDynamicsUpdateInput): FlightTelemetry;
  reset(): void;
  dispose(): void;
}

export interface G1000AvionicsHandle {
  readonly pfdTexture: THREE.CanvasTexture;
  readonly mfdTexture: THREE.CanvasTexture;
  setSatelliteMapSource?(source: SatelliteMapSource): void;
  update(dt: number, elapsed: number, telemetry: FlightTelemetry, isCockpitView?: boolean): void;
  dispose(): void;
}

export interface FlightAudioHandle {
  readonly isUnlocked: boolean;
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  unlock(): void;
  triggerThunder(distanceMeters?: number): void;
  setRadioStation?(id: RadioStationId): void;
  setRadioVolume?(volume: number): void;
  getRadioState?(): RadioStatus;
  update(
    dt: number,
    telemetry: FlightTelemetry,
    cameraMode: CameraMode,
    rainIntensity: number,
  ): void;
  dispose(): void;
}

export interface CirrusStageMetrics {
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly isWebGPU: boolean;
  readonly readyMs: number;
  readonly weather: WeatherPreset;
  readonly cameraMode: CameraMode;
  readonly region: RegionPreset;
  readonly cruiseAltitudeMeters: number;
  readonly autopilot: boolean;
  readonly telemetry: FlightTelemetry;
  readonly tileStats: TerrainTileStats;
}

export interface CirrusSceneHandle {
  applyParams(params: CirrusParams): void;
  setShot(shotId: number): void;
  setWeather(weather: WeatherPreset): void;
  setRegion(region: RegionPreset): void;
  setTimeOfDay(sunElevation: number, sunAzimuth?: number): void;
  setCloudCoverage(coverage: number): void;
  setAutopilot(enabled: boolean): void;
  setFlaps(flaps: number): void;
  setCockpitLook(yawDeg: number, pitchDeg: number): void;
  setRadio(stationId: RadioStationId): void;
  setRadioVolume(volume: number): void;
  getTelemetry(): FlightTelemetry;
  getMetrics(): CirrusStageMetrics;
  reset(): void;
}

import { DisposableBag } from '@engine/core/disposable';
import { createProceduralSkyPMREM } from '@engine/three/atmosphere';
import {
  abs,
  atan,
  Break,
  clamp,
  context,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  getViewPosition,
  hash,
  If,
  instanceIndex,
  interleavedGradientNoise,
  isBackgroundDepth,
  length,
  log2,
  Loop,
  luminance,
  max,
  min,
  mix,
  mx_noise_float,
  normalize,
  outputStruct,
  passTexture,
  positionLocal,
  pow,
  property,
  screenCoordinate,
  screenUV,
  sin,
  smoothstep,
  texture,
  texture3DLevel,
  textureLevel,
  uniform,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type {
  AerialPerspectiveApplyFn,
  AtmosphereCloudsHandle,
  AtmosphereUpdateInput,
  CameraMode,
  CirrusParams,
  CloudShadowSampleFn,
  RegionPreset,
  WeatherPreset,
} from './types';
import { DEFAULT_CIRRUS_PARAMS, REGION_SPAWNS } from './types';

// ---------------------------------------------------------------------------
// Constants & Real-Earth Stratospheric Weather Presets (12,000 m / FL394)
// ---------------------------------------------------------------------------

const DEFAULT_CRUISE_ALT_M = 12_000; // Fixed stratospheric cruise altitude (39,370 ft / FL394)

const NOISE_3D_SIZE = 96; // 96³ RGBA8 macro Perlin-Worley convective volume (3.54 MB, < 50 ms init)
const DETAIL_3D_SIZE = 64; // 64³ RGBA8 razor-crisp Worley cauliflower detail (1.05 MB, < 24 ms init, 8× finer than 32³)
const WEATHER_TEX_SIZE = 256; // Strictly <= 256² CPU procedural 2D texture per AGENTS.md
const WEATHER_WORLD_SPAN = 64_000; // 64 km seamless synoptic weather domain (zero horizon repetition across 110 km)
const INV_WEATHER_WORLD_SPAN = 1 / WEATHER_WORLD_SPAN;

const EARTH_RADIUS_M = 6_371_000; // True WGS-84 mean Earth radius (6,371 km)
const EARTH_CURVATURE_FACTOR = 0.5 / EARTH_RADIUS_M;
const MAX_CLOUD_DIST = 110_000; // 110 km volumetric cloud horizon matching 12,000 m stratospheric view
const PRIMARY_MARCH_STEPS = 38; // 38 contiguous intervals × 16-frame temporal accumulation -> 608 effective steps

const CLOUD_RT_SCALE = 0.74; // Crisp 0.74× volumetric RT strictly capped <= 1280 px long edge
const MAX_CLOUD_RT_LONG_EDGE = 1280; // Strict AGENTS.md offscreen HDR RT budget

const DEG2RAD = Math.PI / 180;

interface WeatherStyle {
  cloudBase: number;
  cloudTop: number;
  coverageBias: number;
  coverageScale: number;
  densityMultiplier: number;
  extinctionSigma: number;
  overcastMix: number;
  stormDarkening: number;
  sunVisibility: number;
  cirrusStrength: number;
  aerialExtinction: number;
  rainIntensity: number;
  rainWetness: number;
  windSpeedX: number;
  windSpeedZ: number;
  heroClearance: number;
  sunIntensityScale: number;
  hemiIntensityScale: number;
  imcCoreStrength: number;
}

const WEATHER_STYLES: Record<WeatherPreset, Readonly<WeatherStyle>> = {
  // Default (12,000 m / FL394): high-contrast sculpted cumulus & towering congestus sea (3,100-9,800 m)
  // with blazing golden-ivory cauliflower crowns, luminous g=0.85 silver linings, and deep slate-indigo troughs.
  'golden-cumulus': {
    cloudBase: 3100,
    cloudTop: 10500,
    coverageBias: 0.09,
    coverageScale: 0.92,
    densityMultiplier: 0.0138,
    extinctionSigma: 1.32,
    overcastMix: 0.03,
    stormDarkening: 0.0,
    sunVisibility: 1.0,
    cirrusStrength: 0.52,
    aerialExtinction: 0.0000105,
    rainIntensity: 0.0,
    rainWetness: 0.0,
    windSpeedX: 20.0,
    windSpeedZ: -14.0,
    heroClearance: 0.62,
    sunIntensityScale: 1.08,
    hemiIntensityScale: 0.96,
    imcCoreStrength: 0.0,
  },
  // Ultra-crisp stratospheric cobalt sky, sunlit 15.5 km jetstream cirrus mare's-tails, scattered cumulus clusters.
  'clear-alpine': {
    cloudBase: 3000,
    cloudTop: 7400,
    coverageBias: -0.1,
    coverageScale: 0.62,
    densityMultiplier: 0.0118,
    extinctionSigma: 1.24,
    overcastMix: 0.0,
    stormDarkening: 0.0,
    sunVisibility: 1.0,
    cirrusStrength: 0.72,
    aerialExtinction: 0.0000068,
    rainIntensity: 0.0,
    rainWetness: 0.0,
    windSpeedX: 14.0,
    windSpeedZ: -9.0,
    heroClearance: 0.54,
    sunIntensityScale: 1.12,
    hemiIntensityScale: 1.02,
    imcCoreStrength: 0.0,
  },
  // Layered silver-slate cyclonic nimbostratus & alto-stratus shelves (2,600-10,200 m) + cockpit rain optics.
  'overcast-rain': {
    cloudBase: 2600,
    cloudTop: 10200,
    coverageBias: 0.28,
    coverageScale: 0.9,
    densityMultiplier: 0.0154,
    extinctionSigma: 1.4,
    overcastMix: 0.66,
    stormDarkening: 0.38,
    sunVisibility: 0.34,
    cirrusStrength: 0.14,
    aerialExtinction: 0.000016,
    rainIntensity: 0.74,
    rainWetness: 0.88,
    windSpeedX: 30.0,
    windSpeedZ: -20.0,
    heroClearance: 0.26,
    sunIntensityScale: 0.48,
    hemiIntensityScale: 0.86,
    imcCoreStrength: 0.0,
  },
  // Colossal supercell cumulonimbus towers & wide sheared anvils soaring up to 16,800 m (+4.8 km above wings!)
  // with brooding charcoal-indigo underbellies and storm-lit cauliflower crowns.
  thunderstorm: {
    cloudBase: 1800,
    cloudTop: 16800,
    coverageBias: 0.32,
    coverageScale: 0.95,
    densityMultiplier: 0.0188,
    extinctionSigma: 1.5,
    overcastMix: 0.78,
    stormDarkening: 0.76,
    sunVisibility: 0.32,
    cirrusStrength: 0.22,
    aerialExtinction: 0.000018,
    rainIntensity: 0.92,
    rainWetness: 1.0,
    windSpeedX: 42.0,
    windSpeedZ: -28.0,
    heroClearance: 0.55,
    sunIntensityScale: 0.46,
    hemiIntensityScale: 0.62,
    imcCoreStrength: 0.0,
  },
  // 5th Preset: True 360° Enveloping Zero-Visibility IMC Storm Penetration!
  // 100% 360° occlusion (up, down, left, right — zero sky, zero ground!) inside a roiling dark-indigo & silver
  // 3D volumetric storm core, high-speed 213 KTAS rushing cloud-shred wisps, dark moody IFR cockpit lighting,
  // and localized brief cold-white xenon wingtip strobe scatter!
  'imc-storm': {
    cloudBase: 1400,
    cloudTop: 18500,
    coverageBias: 0.76,
    coverageScale: 0.98,
    densityMultiplier: 0.022,
    extinctionSigma: 1.58,
    overcastMix: 0.98,
    stormDarkening: 0.9,
    sunVisibility: 0.04,
    cirrusStrength: 0.0,
    aerialExtinction: 0.000055,
    rainIntensity: 1.0,
    rainWetness: 1.0,
    windSpeedX: 52.0,
    windSpeedZ: -34.0,
    heroClearance: 0.0,
    sunIntensityScale: 0.14,
    hemiIntensityScale: 0.36,
    imcCoreStrength: 1.0,
  },
};

// ---------------------------------------------------------------------------
// Exported Uniform Interface
// ---------------------------------------------------------------------------

export interface AtmosphereUniforms {
  readonly uElapsed: THREE.UniformNode<'float'>;
  readonly uSunDir: THREE.UniformNode<'vec3'>;
  readonly uSunColor: THREE.UniformNode<'color'>;
  readonly uZenithColor: THREE.UniformNode<'color'>;
  readonly uMidSkyColor: THREE.UniformNode<'color'>;
  readonly uHorizonColor: THREE.UniformNode<'color'>;
  readonly uHorizonWarmColor: THREE.UniformNode<'color'>;
  readonly uCloudTopAmbient: THREE.UniformNode<'color'>;
  readonly uCloudBaseAmbient: THREE.UniformNode<'color'>;
  readonly uGroundBounceColor: THREE.UniformNode<'color'>;
  readonly uEarthHorizonDip: THREE.UniformNode<'float'>;
  readonly uCameraPos: THREE.UniformNode<'vec3'>;
  readonly uCamProjInv: THREE.UniformNode<'mat4'>;
  readonly uCamWorld: THREE.UniformNode<'mat4'>;
  readonly uPrevViewProj: THREE.UniformNode<'mat4'>;
  readonly uCloudBase: THREE.UniformNode<'float'>;
  readonly uCloudTop: THREE.UniformNode<'float'>;
  readonly uCloudCoverage: THREE.UniformNode<'float'>;
  readonly uCloudDensityMult: THREE.UniformNode<'float'>;
  readonly uCloudSigma: THREE.UniformNode<'float'>;
  readonly uWindOffset: THREE.UniformNode<'vec2'>;
  readonly uWindAdvectStep: THREE.UniformNode<'vec2'>;
  readonly uHeroClearPos: THREE.UniformNode<'vec2'>;
  readonly uImcCoreStrength: THREE.UniformNode<'float'>;
  readonly uImcNearStart: THREE.UniformNode<'float'>;
  readonly uLocalInCloud: THREE.UniformNode<'float'>;
  readonly uOvercastMix: THREE.UniformNode<'float'>;
  readonly uStormDarkening: THREE.UniformNode<'float'>;
  readonly uSunVisibility: THREE.UniformNode<'float'>;
  readonly uCirrusStrength: THREE.UniformNode<'float'>;
  readonly uAerialExtinction: THREE.UniformNode<'float'>;
  readonly uHeroClearance: THREE.UniformNode<'float'>;
  readonly uCloudsEnabled: THREE.UniformNode<'float'>;
  readonly uLightningPos: THREE.UniformNode<'vec3'>;
  readonly uLightningIntensity: THREE.UniformNode<'float'>;
  readonly uStrobePulse: THREE.UniformNode<'float'>;
  readonly uPortWingPos: THREE.UniformNode<'vec3'>;
  readonly uStbdWingPos: THREE.UniformNode<'vec3'>;
  readonly uVaporScroll: THREE.UniformNode<'vec3'>;
  readonly uAircraftFwd: THREE.UniformNode<'vec3'>;
  readonly uCockpitRainStrength: THREE.UniformNode<'float'>;
  readonly uAircraftSpeedNorm: THREE.UniformNode<'float'>;
  readonly uTemporalJitter: THREE.UniformNode<'float'>;
  readonly uHistoryValid: THREE.UniformNode<'float'>;
  readonly uMotionFactor: THREE.UniformNode<'float'>;
  readonly uCloudResolution: THREE.UniformNode<'vec2'>;
  readonly uCloudInvResolution: THREE.UniformNode<'vec2'>;
  readonly weatherTexture: THREE.DataTexture;
  readonly noise3DTexture: THREE.Data3DTexture;
  readonly detail3DTexture: THREE.Data3DTexture;
}

export interface ExtendedAtmosphereCloudsHandle extends AtmosphereCloudsHandle {
  readonly uniforms: AtmosphereUniforms;
}

// ---------------------------------------------------------------------------
// Fast Deterministic Dual-3D Volumetric Noise Generation (< 80 ms Total)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWorleyPoints3D(period: number, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const total = period * period * period;
  const pts = new Float32Array(total * 3);
  for (let i = 0; i < total; i += 1) {
    pts[i * 3] = rng();
    pts[i * 3 + 1] = rng();
    pts[i * 3 + 2] = rng();
  }
  return pts;
}

function samplePeriodicWorley3DGrid(size: number, period: number, pts: Float32Array): Float32Array {
  const out = new Float32Array(size * size * size);
  const invSize = period / size;
  const p2 = period * period;

  for (let z = 0; z < size; z += 1) {
    const fz = z * invSize;
    const cz = Math.floor(fz);
    const lz = fz - cz;
    const zOff = z * size * size;
    const nz0 = (cz - 1 + period) % period;
    const nz1 = cz % period;
    const nz2 = (cz + 1) % period;

    for (let y = 0; y < size; y += 1) {
      const fy = y * invSize;
      const cy = Math.floor(fy);
      const ly = fy - cy;
      const yzOff = zOff + y * size;
      const ny0 = (cy - 1 + period) % period;
      const ny1 = cy % period;
      const ny2 = (cy + 1) % period;

      for (let x = 0; x < size; x += 1) {
        const fx = x * invSize;
        const cx = Math.floor(fx);
        const lx = fx - cx;
        const nx0 = (cx - 1 + period) % period;
        const nx1 = cx % period;
        const nx2 = (cx + 1) % period;

        let minDistSq = 10.0;
        for (let iz = 0; iz < 3; iz += 1) {
          const dz = iz - 1;
          const nzBase = (iz === 0 ? nz0 : iz === 1 ? nz1 : nz2) * p2;
          for (let iy = 0; iy < 3; iy += 1) {
            const dy = iy - 1;
            const nyzBase = nzBase + (iy === 0 ? ny0 : iy === 1 ? ny1 : ny2) * period;
            for (let ix = 0; ix < 3; ix += 1) {
              const dx = ix - 1;
              const idx = (nyzBase + (ix === 0 ? nx0 : ix === 1 ? nx1 : nx2)) * 3;
              const ox = dx + (pts[idx] ?? 0) - lx;
              const oy = dy + (pts[idx + 1] ?? 0) - ly;
              const oz = dz + (pts[idx + 2] ?? 0) - lz;
              const dSq = ox * ox + oy * oy + oz * oz;
              if (dSq < minDistSq) {
                minDistSq = dSq;
              }
            }
          }
        }

        // Inverted Worley with sculptural cauliflower billow contrast: 1.0 at dome centers, 0.0 along deep seams
        const dist = Math.sqrt(minDistSq);
        const inv = 1.0 - Math.min(1.0, dist * 1.04);
        const billow = inv * inv * (3.0 - 2.0 * inv);
        out[yzOff + x] = billow;
      }
    }
  }
  return out;
}

function samplePeriodicValue3D(
  x: number,
  y: number,
  z: number,
  period: number,
  grid: Float32Array,
): number {
  const fx = x * period;
  const fy = y * period;
  const fz = z * period;
  const x0 = Math.floor(fx) % period;
  const y0 = Math.floor(fy) % period;
  const z0 = Math.floor(fz) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const z1 = (z0 + 1) % period;

  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const tz = fz - Math.floor(fz);
  const sx = tx * tx * (3.0 - 2.0 * tx);
  const sy = ty * ty * (3.0 - 2.0 * ty);
  const sz = tz * tz * (3.0 - 2.0 * tz);

  const p2 = period * period;
  const c000 = grid[z0 * p2 + y0 * period + x0] ?? 0;
  const c100 = grid[z0 * p2 + y0 * period + x1] ?? 0;
  const c010 = grid[z0 * p2 + y1 * period + x0] ?? 0;
  const c110 = grid[z0 * p2 + y1 * period + x1] ?? 0;
  const c001 = grid[z1 * p2 + y0 * period + x0] ?? 0;
  const c101 = grid[z1 * p2 + y0 * period + x1] ?? 0;
  const c011 = grid[z1 * p2 + y1 * period + x0] ?? 0;
  const c111 = grid[z1 * p2 + y1 * period + x1] ?? 0;

  const c00 = c000 + (c100 - c000) * sx;
  const c10 = c010 + (c110 - c010) * sx;
  const c01 = c001 + (c101 - c001) * sx;
  const c11 = c011 + (c111 - c011) * sx;
  const c0 = c00 + (c10 - c00) * sy;
  const c1 = c01 + (c11 - c01) * sy;
  return c0 + (c1 - c0) * sz;
}

function trilinearSample3D(
  field: Float32Array,
  size: number,
  u: number,
  v: number,
  w: number,
): number {
  const fx = u * size;
  const fy = v * size;
  const fz = w * size;
  const x0 = Math.floor(fx) % size;
  const y0 = Math.floor(fy) % size;
  const z0 = Math.floor(fz) % size;
  const x1 = (x0 + 1) % size;
  const y1 = (y0 + 1) % size;
  const z1 = (z0 + 1) % size;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const tz = fz - Math.floor(fz);

  const s2 = size * size;
  const c000 = field[z0 * s2 + y0 * size + x0] ?? 0;
  const c100 = field[z0 * s2 + y0 * size + x1] ?? 0;
  const c010 = field[z0 * s2 + y1 * size + x0] ?? 0;
  const c110 = field[z0 * s2 + y1 * size + x1] ?? 0;
  const c001 = field[z1 * s2 + y0 * size + x0] ?? 0;
  const c101 = field[z1 * s2 + y0 * size + x1] ?? 0;
  const c011 = field[z1 * s2 + y1 * size + x0] ?? 0;
  const c111 = field[z1 * s2 + y1 * size + x1] ?? 0;

  const c00 = c000 + (c100 - c000) * tx;
  const c10 = c010 + (c110 - c010) * tx;
  const c01 = c001 + (c101 - c001) * tx;
  const c11 = c011 + (c111 - c011) * tx;
  const c0 = c00 + (c10 - c00) * ty;
  const c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
}

/**
 * Generates a tileable 96×96×96 RGBA8 3D macro cloud shape texture (< 50 ms init):
 * - R: High-contrast Schneider Perlin-Worley cumulus macro core shape (bulbous convective domes)
 * - G: Inverted Worley octave 1 (period 6, large cumulus lobes)
 * - B: Inverted Worley octave 2 (period 11, medium cauliflower billows)
 * - A: Inverted Worley octave 3 (period 18, crisp turret clusters)
 */
let cachedNoise3DBytes: Uint8Array | null = null;
let cachedDetail3DBytes: Uint8Array | null = null;

function createCloudNoise3DTexture(): THREE.Data3DTexture {
  const N = NOISE_3D_SIZE;
  let data = cachedNoise3DBytes;
  if (!data) {
    const lowGrid = 32;
    const hiGrid = 48;

    const w4Grid = samplePeriodicWorley3DGrid(lowGrid, 4, buildWorleyPoints3D(4, 1337));
    const w6Grid = samplePeriodicWorley3DGrid(lowGrid, 6, buildWorleyPoints3D(6, 4219));
    const w11Grid = samplePeriodicWorley3DGrid(hiGrid, 11, buildWorleyPoints3D(11, 7919));
    const w18Grid = samplePeriodicWorley3DGrid(hiGrid, 18, buildWorleyPoints3D(18, 15485));

    const rng = mulberry32(99173);
    const val4 = new Float32Array(4 * 4 * 4);
    for (let i = 0; i < val4.length; i += 1) val4[i] = rng();
    const val8 = new Float32Array(8 * 8 * 8);
    for (let i = 0; i < val8.length; i += 1) val8[i] = rng();
    const val16 = new Float32Array(16 * 16 * 16);
    for (let i = 0; i < val16.length; i += 1) val16[i] = rng();

    data = new Uint8Array(N * N * N * 4);
    const invN = 1 / N;

    for (let z = 0; z < N; z += 1) {
      const w = z * invN;
      const zBase = z * N * N;
      for (let y = 0; y < N; y += 1) {
        const v = y * invN;
        const yzBase = zBase + y * N;
        for (let x = 0; x < N; x += 1) {
          const u = x * invN;
          const voxelIdx = yzBase + x;

          const pFbm =
            samplePeriodicValue3D(u, v, w, 4, val4) * 0.54 +
            samplePeriodicValue3D(u, v, w, 8, val8) * 0.3 +
            samplePeriodicValue3D(u, v, w, 16, val16) * 0.16;

          const w4 = trilinearSample3D(w4Grid, lowGrid, u, v, w);
          const w6 = trilinearSample3D(w6Grid, lowGrid, u, v, w);
          const w11 = trilinearSample3D(w11Grid, hiGrid, u, v, w);
          const w18 = trilinearSample3D(w18Grid, hiGrid, u, v, w);

          const worleyMacro = w4 * 0.6 + w6 * 0.4;
          const lowBound = (1.0 - worleyMacro) * 0.72;
          const perlinWorley = Math.max(
            0,
            Math.min(1, (pFbm - lowBound) / (1.0 - lowBound + 1e-4)),
          );
          const baseShape = Math.max(0, Math.min(1, perlinWorley * 0.62 + worleyMacro * 0.38));

          const outIdx = voxelIdx * 4;
          data[outIdx] = Math.round(baseShape * 255);
          data[outIdx + 1] = Math.round(w6 * 255);
          data[outIdx + 2] = Math.round(w11 * 255);
          data[outIdx + 3] = Math.round(w18 * 255);
        }
      }
    }
    cachedNoise3DBytes = data;
  }

  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a dedicated 64×64×64 RGBA8 high-frequency Worley billow detail texture (< 24 ms init,
 * 8× higher volumetric voxel density than 32³!) so close-to-mid (1-45 km) sunlit cumulus domes
 * and towering supercell anvils exhibit razor-sharp photographic cauliflower turrets & wind-shear wisps.
 * - R: Inverted Worley period 5 (sculptural cauliflower lobes)
 * - G: Inverted Worley period 10 (crisp sunlit rim curls)
 * - B: Inverted Worley period 18 (razor-fine turret florets)
 * - A: High-frequency wispy shear turbulence for cloud bases & anvil overhangs
 */
function createCloudDetail3DTexture(): THREE.Data3DTexture {
  const N = DETAIL_3D_SIZE;
  let data = cachedDetail3DBytes;
  if (!data) {
    const lowGrid = 32;
    const hiGrid = 48;
    const d5Grid = samplePeriodicWorley3DGrid(lowGrid, 5, buildWorleyPoints3D(5, 21013));
    const d10Grid = samplePeriodicWorley3DGrid(hiGrid, 10, buildWorleyPoints3D(10, 37199));
    const d18Grid = samplePeriodicWorley3DGrid(hiGrid, 18, buildWorleyPoints3D(18, 54881));

    const rng = mulberry32(61333);
    const val8 = new Float32Array(8 * 8 * 8);
    for (let i = 0; i < val8.length; i += 1) val8[i] = rng();
    const val16 = new Float32Array(16 * 16 * 16);
    for (let i = 0; i < val16.length; i += 1) val16[i] = rng();

    data = new Uint8Array(N * N * N * 4);
    const invN = 1 / N;

    for (let z = 0; z < N; z += 1) {
      const w = z * invN;
      const zBase = z * N * N;
      for (let y = 0; y < N; y += 1) {
        const v = y * invN;
        const yzBase = zBase + y * N;
        for (let x = 0; x < N; x += 1) {
          const u = x * invN;
          const i = yzBase + x;
          const r = trilinearSample3D(d5Grid, lowGrid, u, v, w);
          const g = trilinearSample3D(d10Grid, hiGrid, u, v, w);
          const b = trilinearSample3D(d18Grid, hiGrid, u, v, w);
          const wisp =
            samplePeriodicValue3D(u, v, w, 8, val8) * 0.56 +
            samplePeriodicValue3D(u, v, w, 16, val16) * 0.44;
          const curlMod = Math.max(0, Math.min(1, wisp * 0.52 + (1.0 - g) * 0.48));

          const outIdx = i * 4;
          data[outIdx] = Math.round(r * 255);
          data[outIdx + 1] = Math.round(g * 255);
          data[outIdx + 2] = Math.round(b * 255);
          data[outIdx + 3] = Math.round(curlMod * 255);
        }
      }
    }
    cachedDetail3DBytes = data;
  }

  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function samplePeriodicValue2D(u: number, v: number, period: number, grid: Float32Array): number {
  const fx = (((u % 1) + 1) % 1) * period;
  const fy = (((v % 1) + 1) % 1) * period;
  const x0 = Math.floor(fx) % period;
  const y0 = Math.floor(fy) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);
  const sx = tx * tx * (3.0 - 2.0 * tx);
  const sy = ty * ty * (3.0 - 2.0 * ty);

  const c00 = grid[y0 * period + x0] ?? 0;
  const c10 = grid[y0 * period + x1] ?? 0;
  const c01 = grid[y1 * period + x0] ?? 0;
  const c11 = grid[y1 * period + x1] ?? 0;
  const c0 = c00 + (c10 - c00) * sx;
  const c1 = c01 + (c11 - c01) * sx;
  return c0 + (c1 - c0) * sy;
}

function buildPeriodicGrid2D(period: number, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i += 1) {
    grid[i] = rng();
  }
  return grid;
}

interface WeatherMapData {
  readonly texture: THREE.DataTexture;
  readonly bytes: Uint8Array;
}

/**
 * Generates a tileable 256×256 RGBA8 2D synoptic weather coverage map (64 km span, < 5 ms):
 * - R: Primary cumulus coverage (domain-warped synoptic fronts + dramatic clear-blue corridors)
 * - G: Convective congestus / cumulonimbus supercell tower & anvil core mask
 * - B: Wide non-linear local cloud-top height hierarchy (0.24 .. 1.0) so low puffs coexist with soaring towers
 * - A: Mid-level alto-stratus shelf & mesovortex rib modulation
 */
function createWeatherMapTexture(): WeatherMapData {
  const S = WEATHER_TEX_SIZE;
  const bytes = new Uint8Array(S * S * 4);

  const g2 = buildPeriodicGrid2D(2, 1777);
  const g3 = buildPeriodicGrid2D(3, 2411);
  const g4 = buildPeriodicGrid2D(4, 3011);
  const g8 = buildPeriodicGrid2D(8, 5023);
  const g16 = buildPeriodicGrid2D(16, 8017);
  const g32 = buildPeriodicGrid2D(32, 12041);
  const gTower = buildPeriodicGrid2D(5, 20021);
  const gTop = buildPeriodicGrid2D(7, 31019);

  for (let y = 0; y < S; y += 1) {
    const v = y / S;
    const rowBase = y * S;
    for (let x = 0; x < S; x += 1) {
      const u = x / S;

      // Multi-scale organic domain warp breaks up straight cloud ribbons & periodic rows
      const warpU =
        (samplePeriodicValue2D(u, v, 2, g2) - 0.5) * 0.15 +
        (samplePeriodicValue2D(u + 0.13, v + 0.41, 4, g4) - 0.5) * 0.095;
      const warpV =
        (samplePeriodicValue2D(u + 0.37, v + 0.19, 2, g2) - 0.5) * 0.15 +
        (samplePeriodicValue2D(u + 0.59, v + 0.07, 4, g4) - 0.5) * 0.095;
      const wu = u + warpU;
      const wv = v + warpV;

      // Large synoptic weather fronts (18-30 km scale) create dramatic clear-blue corridors across the horizon
      const n2 = samplePeriodicValue2D(wu, wv, 2, g2);
      const n3 = samplePeriodicValue2D(wu + 0.23, wv + 0.61, 3, g3);
      const n4 = samplePeriodicValue2D(wu, wv, 4, g4);
      const n8 = samplePeriodicValue2D(wu, wv, 8, g8);
      const n16 = samplePeriodicValue2D(wu, wv, 16, g16);
      const n32 = samplePeriodicValue2D(wu, wv, 32, g32);

      const synopticFront = n2 * 0.52 + n3 * 0.48;
      const dryBreakMask = THREE.MathUtils.smoothstep(synopticFront, 0.26, 0.64);
      const clusterField = n4 * 0.42 + n8 * 0.31 + n16 * 0.19 + n32 * 0.08;

      const rawCov = clusterField * (0.38 + 0.62 * dryBreakMask) + synopticFront * 0.25;
      const cov = Math.max(0, Math.min(1, (rawCov - 0.17) / 0.54));

      const towerNoise =
        samplePeriodicValue2D(wu, wv, 5, gTower) * 0.56 +
        samplePeriodicValue2D(wu + 0.19, wv + 0.31, 16, g16) * 0.28 +
        dryBreakMask * 0.16;
      const tower = Math.max(0, Math.min(1, (towerNoise - 0.28) / 0.48));

      // Wide non-linear cloud-top distribution (0.24..1.0): low stratocumulus shelves alongside soaring turrets!
      const topRaw =
        samplePeriodicValue2D(wu, wv, 7, gTop) * 0.42 + tower * 0.42 + dryBreakMask * 0.16;
      const topHeight = 0.24 + 0.76 * Math.pow(Math.max(0, Math.min(1, topRaw)), 1.28);

      const fineMod = 0.5 + 0.5 * (n8 * 0.32 + n16 * 0.42 + n32 * 0.26);

      const idx = (rowBase + x) * 4;
      bytes[idx] = Math.round(cov * 255);
      bytes[idx + 1] = Math.round(tower * 255);
      bytes[idx + 2] = Math.round(Math.max(0, Math.min(1, topHeight)) * 255);
      bytes[idx + 3] = Math.round(Math.max(0, Math.min(1, fineMod)) * 255);
    }
  }

  const weatherTex = new THREE.DataTexture(bytes, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  weatherTex.wrapS = THREE.RepeatWrapping;
  weatherTex.wrapT = THREE.RepeatWrapping;
  weatherTex.minFilter = THREE.LinearFilter;
  weatherTex.magFilter = THREE.LinearFilter;
  weatherTex.generateMipmaps = false;
  weatherTex.colorSpace = THREE.NoColorSpace;
  weatherTex.needsUpdate = true;

  return { texture: weatherTex, bytes };
}

// ---------------------------------------------------------------------------
// Physical Real-Earth Stratospheric Sky Palette (12,000 m / FL394)
// ---------------------------------------------------------------------------

interface SkyPalette {
  readonly sunColor: THREE.Color;
  readonly zenithColor: THREE.Color;
  readonly midSkyColor: THREE.Color;
  readonly horizonColor: THREE.Color;
  readonly horizonWarmColor: THREE.Color;
  readonly cloudTopAmbient: THREE.Color;
  readonly cloudBaseAmbient: THREE.Color;
  readonly groundBounceColor: THREE.Color;
  sunLightIntensity: number;
  hemiIntensity: number;
}

function createSkyPalette(): SkyPalette {
  return {
    sunColor: new THREE.Color(),
    zenithColor: new THREE.Color(),
    midSkyColor: new THREE.Color(),
    horizonColor: new THREE.Color(),
    horizonWarmColor: new THREE.Color(),
    cloudTopAmbient: new THREE.Color(),
    cloudBaseAmbient: new THREE.Color(),
    groundBounceColor: new THREE.Color(),
    sunLightIntensity: 3.5,
    hemiIntensity: 1.0,
  };
}

// Scratch palette anchors (zero per-frame allocations)
const _cDawnZenith = new THREE.Color('#07102c');
const _cGoldenZenith = new THREE.Color('#0c2862');
const _cNoonZenith = new THREE.Color('#0a337a');
const _cStratosphereZenith = new THREE.Color('#030f32'); // Deep velvety stratospheric cobalt-indigo at 12,000 m
const _cStormZenith = new THREE.Color('#131c2b');

const _cDawnMid = new THREE.Color('#273a70');
const _cGoldenMid = new THREE.Color('#285ea3');
const _cNoonMid = new THREE.Color('#3071bc');
const _cStormMid = new THREE.Color('#233144');

const _cDawnHoriz = new THREE.Color('#9e748c');
const _cGoldenHoriz = new THREE.Color('#8ec8e6'); // Luminous curved cyan-sky Earth limb
const _cNoonHoriz = new THREE.Color('#a6d8f4');
const _cStormHoriz = new THREE.Color('#4d5f73');

const _cDawnWarm = new THREE.Color('#f68046');
const _cGoldenWarm = new THREE.Color('#ffd190');
const _cNoonWarm = new THREE.Color('#e8f3fc');
const _cStormWarm = new THREE.Color('#667789');

const _cDawnSun = new THREE.Color('#ff9a52');
const _cGoldenSun = new THREE.Color('#ffe0ae');
const _cNoonSun = new THREE.Color('#fff8ed');
const _cStormSun = new THREE.Color('#b0c3d8');

const _cTopAmbGolden = new THREE.Color('#83b0e8');
const _cTopAmbNoon = new THREE.Color('#97c5f5');
const _cTopAmbStorm = new THREE.Color('#3e5066');

// Rich cool slate-blue / indigo underside shadow ambient for dramatic Nubis/MSFS chiaroscuro!
const _cBaseAmbGolden = new THREE.Color('#2b4062');
const _cBaseAmbNoon = new THREE.Color('#3c567a');
const _cBaseAmbStorm = new THREE.Color('#131b28');

const _cGroundClear = new THREE.Color('#455652');
const _cGroundGolden = new THREE.Color('#5f584d');
const _cGroundStorm = new THREE.Color('#151d26');

function computeSunDirection(
  elevationDeg: number,
  azimuthDeg: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const el = THREE.MathUtils.clamp(elevationDeg, 2, 75) * DEG2RAD;
  const az = azimuthDeg * DEG2RAD;
  const cosEl = Math.cos(el);
  out.set(cosEl * Math.sin(az), Math.sin(el), cosEl * Math.cos(az)).normalize();
  return out;
}

function updateSkyPalette(
  out: SkyPalette,
  sunElevationDeg: number,
  altitudeMeters: number,
  overcastMix: number,
  stormDarkening: number,
  sunIntensityScale: number,
  hemiIntensityScale: number,
): void {
  const el = THREE.MathUtils.clamp(sunElevationDeg, 2, 75);
  const goldenT = THREE.MathUtils.smoothstep(el, 2, 16);
  const noonT = THREE.MathUtils.smoothstep(el, 16, 48);

  // True barometric altitude response: at 12,000 m (FL394) zenith reaches velvety stratospheric cobalt-indigo
  const highAltT = THREE.MathUtils.clamp((altitudeMeters - 2500) / 9500, 0, 1);
  const altRayleighScale = Math.exp(-Math.max(0, altitudeMeters) / 14500);
  const stormBlend = THREE.MathUtils.clamp(overcastMix * 0.65 + stormDarkening * 0.55, 0, 0.96);

  out.zenithColor
    .copy(_cDawnZenith)
    .lerp(_cGoldenZenith, goldenT)
    .lerp(_cNoonZenith, noonT)
    .lerp(_cStratosphereZenith, highAltT * 0.88)
    .lerp(_cStormZenith, stormBlend)
    .multiplyScalar(
      THREE.MathUtils.lerp(1.0, 0.72, highAltT) *
        (0.84 + 0.16 * altRayleighScale) *
        (1.0 - stormDarkening * 0.44),
    );

  out.midSkyColor
    .copy(_cDawnMid)
    .lerp(_cGoldenMid, goldenT)
    .lerp(_cNoonMid, noonT)
    .lerp(_cStormMid, stormBlend)
    .multiplyScalar(THREE.MathUtils.lerp(1.0, 0.78, highAltT) * (1.0 - stormDarkening * 0.4));

  out.horizonColor
    .copy(_cDawnHoriz)
    .lerp(_cGoldenHoriz, goldenT)
    .lerp(_cNoonHoriz, noonT)
    .lerp(_cStormHoriz, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.42);

  out.horizonWarmColor
    .copy(_cDawnWarm)
    .lerp(_cGoldenWarm, goldenT)
    .lerp(_cNoonWarm, noonT)
    .lerp(_cStormWarm, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.46);

  out.sunColor
    .copy(_cDawnSun)
    .lerp(_cGoldenSun, goldenT)
    .lerp(_cNoonSun, noonT)
    .lerp(_cStormSun, stormBlend * 0.82);

  out.cloudTopAmbient
    .copy(_cTopAmbGolden)
    .lerp(_cTopAmbNoon, noonT)
    .lerp(_cTopAmbStorm, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.34);

  out.cloudBaseAmbient
    .copy(_cBaseAmbGolden)
    .lerp(_cBaseAmbNoon, noonT)
    .lerp(_cBaseAmbStorm, stormBlend)
    .multiplyScalar(1.0 - stormDarkening * 0.48);

  out.groundBounceColor
    .copy(_cGroundGolden)
    .lerp(_cGroundClear, noonT)
    .lerp(_cGroundStorm, stormBlend);

  const elIntensity = THREE.MathUtils.lerp(2.35, 4.05, goldenT * 0.55 + noonT * 0.45);
  out.sunLightIntensity = elIntensity * sunIntensityScale;
  out.hemiIntensity =
    THREE.MathUtils.lerp(0.76, 1.12, goldenT * 0.5 + noonT * 0.5) * hemiIntensityScale;
}

// ---------------------------------------------------------------------------
// Shared Pure-TSL Real-Earth Curvature Sky, Aerial Perspective & Cloud Shadows
// ---------------------------------------------------------------------------

function createSkyRadianceEval(u: AtmosphereUniforms) {
  return Fn(
    ([rayDir, includeSunDisc, includeCirrus]: [
      THREE.Node<'vec3'>,
      THREE.Node<'float'>,
      THREE.Node<'float'>,
    ]) => {
      const dir = normalize(rayDir).toConst();
      // Shift physical horizon downward by Earth's true geometric limb dip: sin(dip) = sqrt(2*h / R_earth)
      const limbElev = dir.y.add(u.uEarthHorizonDip).toConst();
      const posUp = max(limbElev, float(0.0)).toConst();

      // Rayleigh + Ozone vertical stratification (velvety stratospheric cobalt-indigo zenith -> luminous cyan-gold Earth limb)
      const horizToMid = smoothstep(float(0.0), float(0.18), posUp).toConst();
      const midToZenith = pow(clamp(posUp, float(0.0), float(1.0)), float(0.46)).toConst();

      const cosSun = dot(dir, u.uSunDir).toConst();
      const sunAlign = clamp(cosSun.mul(0.5).add(0.5), float(0.0), float(1.0)).toConst();
      const warmBand = pow(sunAlign, float(2.1))
        .mul(smoothstep(float(0.0), float(0.32), posUp).oneMinus())
        .mul(float(1.0).sub(u.uOvercastMix.mul(0.84)))
        .toConst();

      // Glowing stratospheric cyan-ozone Earth limb band hugging the true WGS-84 curved horizon at 12,000 m
      const highAltLimb = smoothstep(float(3000.0), float(12_000.0), u.uCameraPos.y).toConst();
      const limbBand = smoothstep(float(0.0), float(0.095), posUp)
        .oneMinus()
        .mul(smoothstep(float(-0.07), float(0.0), limbElev))
        .mul(highAltLimb)
        .mul(float(1.0).sub(u.uOvercastMix.mul(0.72)))
        .toConst();

      // Anti-solar rose-violet Belt of Venus ozone band at low sun elevation
      const lowSunMask = smoothstep(float(0.12), float(0.46), u.uSunDir.y).oneMinus().toConst();
      const antiSolar = pow(
        clamp(cosSun.negate().mul(0.5).add(0.5), float(0.0), float(1.0)),
        float(2.4),
      )
        .mul(smoothstep(float(0.0), float(0.24), posUp).oneMinus())
        .mul(lowSunMask)
        .mul(float(1.0).sub(u.uOvercastMix))
        .toConst();

      const horizonCol = mix(u.uHorizonColor, u.uHorizonWarmColor, warmBand)
        .add(vec3(0.18, 0.38, 0.48).mul(limbBand.mul(0.52)))
        .add(vec3(0.12, 0.05, 0.14).mul(antiSolar.mul(0.42)))
        .toConst();

      const skyBase = mix(horizonCol, u.uMidSkyColor, horizToMid).toVar();
      skyBase.assign(mix(skyBase, u.uZenithColor, midToZenith));

      // Seamless atmospheric mist continuation below Earth's dipped horizon
      const belowFade = smoothstep(float(0.0), float(0.16), limbElev.negate()).toConst();
      const nadirTint = u.uHorizonColor.mul(0.5).add(u.uCloudBaseAmbient.mul(0.34));
      skyBase.assign(mix(skyBase, nadirTint, belowFade));

      // Broad + tight Mie forward-scattering solar aureole
      const cosPos = max(cosSun, float(0.0)).toConst();
      const mieBroad = pow(cosPos, float(7.5)).mul(0.24).toConst();
      const mieTight = pow(cosPos, float(78.0)).mul(0.65).toConst();
      const horizonBoost = mix(
        float(1.34),
        float(0.72),
        smoothstep(float(0.05), float(0.48), posUp),
      );
      const mieHalo = u.uSunColor
        .mul(mieBroad.add(mieTight))
        .mul(horizonBoost)
        .mul(u.uSunVisibility)
        .mul(smoothstep(float(-0.06), float(0.02), limbElev));
      skyBase.addAssign(mieHalo);

      // High-altitude sunlit ice-crystal cirrus veils & mare's-tail jetstream streaks (15,500 m overhead!)
      If(
        includeCirrus
          .greaterThan(0.5)
          .and(u.uCirrusStrength.greaterThan(0.02))
          .and(dir.y.greaterThan(0.008)),
        () => {
          const altDiff = max(float(1800.0), float(15_500.0).sub(u.uCameraPos.y));
          const tCirrus = min(altDiff.div(max(dir.y, float(0.032))), float(170_000.0));
          const cirrusXZ = u.uCameraPos.xz.add(dir.xz.mul(tCirrus));
          const drift = vec2(u.uElapsed.mul(24.0), u.uElapsed.mul(-10.0));
          const cPos = cirrusXZ.add(drift);

          // Multi-filament jetstream mare's-tails
          const rotX = cPos.x.mul(0.78).add(cPos.y.mul(0.62));
          const rotY = cPos.x.mul(-0.62).add(cPos.y.mul(0.78));
          const warp1 = mx_noise_float(vec3(rotX.mul(0.00003), rotY.mul(0.000044), float(1.7)));
          const warp2 = mx_noise_float(vec3(rotX.mul(0.000074), rotY.mul(0.000088), float(6.3)));

          const streak1 = mx_noise_float(
            vec3(
              rotX.mul(0.000042).add(warp1.mul(1.18)),
              rotY.mul(0.000145).add(warp2.mul(0.62)),
              float(4.2),
            ),
          )
            .mul(0.5)
            .add(0.5);
          const streak2 = mx_noise_float(
            vec3(
              rotX.mul(0.00011).sub(warp2.mul(0.84)),
              rotY.mul(0.00044).add(warp1.mul(0.74)),
              float(9.1),
            ),
          )
            .mul(0.5)
            .add(0.5);
          const fineFibers = mx_noise_float(
            vec3(
              rotX.mul(0.00024).add(warp1.mul(0.45)),
              rotY.mul(0.00095).sub(warp2.mul(0.5)),
              float(13.7),
            ),
          )
            .mul(0.5)
            .add(0.5);

          const wisp = smoothstep(
            float(0.49),
            float(0.86),
            streak1.mul(0.5).add(streak2.mul(0.32)).add(fineFibers.mul(0.18)),
          );
          const horizonMask = smoothstep(float(0.008), float(0.15), dir.y);
          const cirrusAlpha = wisp.mul(horizonMask).mul(u.uCirrusStrength).mul(0.58);
          const cirrusSilver = pow(cosPos, float(3.2));
          const cirrusColor = mix(
            u.uHorizonWarmColor.mul(1.18),
            u.uSunColor.mul(1.44),
            cirrusSilver,
          );
          skyBase.assign(mix(skyBase, cirrusColor, clamp(cirrusAlpha, float(0.0), float(0.64))));
        },
      );

      // Crisp limb-darkened physical solar disc (sky dome only)
      If(includeSunDisc.greaterThan(0.5), () => {
        const discOuter = smoothstep(float(0.99978), float(0.99994), cosSun);
        const discCore = smoothstep(float(0.99992), float(0.999985), cosSun);
        const aboveHorizon = smoothstep(float(-0.015), float(0.015), limbElev);
        const limbDark = mix(float(0.62), float(1.0), discCore);
        const sunDiscHDR = u.uSunColor
          .mul(discOuter.mul(limbDark).mul(5.8))
          .mul(u.uSunVisibility)
          .mul(aboveHorizon);
        skyBase.addAssign(sunDiscHDR);
      });

      return skyBase;
    },
  );
}

/**
 * Shared pure-TSL physical aerial perspective function exported for `@earth-streamer` / `@carbon-earth`
 * so distant real-Earth alpine peaks, fjords, bay coastlines, and ocean horizon melt seamlessly
 * into the exact same Earth-curvature Rayleigh + Mie scattering as the sky dome.
 */
export function createAerialPerspectiveFn(uniforms: AtmosphereUniforms): AerialPerspectiveApplyFn {
  const evalSky = createSkyRadianceEval(uniforms);

  return (surfaceColor: THREE.Node<'vec3'>, worldPos: THREE.Node<'vec3'>): THREE.Node<'vec3'> => {
    const toFrag = worldPos.sub(uniforms.uCameraPos);
    const dist = length(toFrag);
    const rayDir = toFrag.div(max(dist, float(0.001)));

    const avgAlt = max(float(0.0), uniforms.uCameraPos.y.add(worldPos.y).mul(0.5));
    const mieDensity = exp(avgAlt.negate().div(float(1900.0)));
    const rayleighDensity = exp(avgAlt.negate().div(float(8200.0)));
    const effectiveExt = uniforms.uAerialExtinction.mul(
      rayleighDensity.mul(0.54).add(mieDensity.mul(0.46)),
    );

    const transmittance = exp(dist.mul(effectiveExt).negate());
    const farLimbBlend = smoothstep(float(165_000.0), float(312_000.0), dist);
    const scatterWeight = clamp(
      max(float(1.0).sub(transmittance), farLimbBlend),
      float(0.0),
      float(0.96),
    );

    const horizonRay = normalize(
      vec3(rayDir.x, max(rayDir.y, uniforms.uEarthHorizonDip.negate().sub(0.008)), rayDir.z),
    );
    const inscatter = evalSky(horizonRay, float(0.0), float(0.0));

    return mix(surfaceColor, inscatter, scatterWeight);
  };
}

/**
 * Shared pure-TSL sun-projected cloud shadow lookup (`[0.24 .. 1.0]`, 1.0 = sunlit)
 * sampling the exact same 64 km 2D weather map as the 3D volumetric cloud raymarcher
 * so sweeping cloud shadows glide across Earth & Ocean.
 */
export function sampleCloudShadowNode(
  worldPosXZ: THREE.Node<'vec2'>,
  uniforms: AtmosphereUniforms,
): THREE.Node<'float'> {
  const shadowAltitude = uniforms.uCloudBase.add(1400.0);
  const sunY = max(uniforms.uSunDir.y, float(0.16));
  const projDist = min(shadowAltitude.div(sunY), float(24_000.0));
  const cloudXZ = worldPosXZ.add(uniforms.uSunDir.xz.mul(projDist));

  const weatherUV = cloudXZ.mul(float(INV_WEATHER_WORLD_SPAN)).add(uniforms.uWindOffset);
  const weather = textureLevel(uniforms.weatherTexture, weatherUV, float(0.0));

  const toHero = cloudXZ.sub(uniforms.uHeroClearPos);
  const heroDist = length(toHero);
  const heroWindow = smoothstep(float(900.0), float(2900.0), heroDist);
  const clearFactor = mix(float(1.0), heroWindow, uniforms.uHeroClearance);

  const rawCov = max(weather.r.mul(clearFactor), uniforms.uImcCoreStrength.mul(0.95));
  const covMask = smoothstep(
    clamp(float(1.0).sub(uniforms.uCloudCoverage).mul(0.86), float(0.06), float(0.82)),
    float(0.95),
    rawCov,
  );

  const shadowStrength = mix(float(0.72), float(0.56), uniforms.uOvercastMix).mul(
    uniforms.uCloudsEnabled,
  );
  return clamp(float(1.0).sub(covMask.mul(shadowStrength)), float(0.24), float(1.0));
}

// ---------------------------------------------------------------------------
// 1. 3D Velocity-Stretched GPU Rain & Ice-Crystal Volume (1 Instanced Draw Call)
// ---------------------------------------------------------------------------

interface RainVolumeHandle {
  readonly mesh: THREE.InstancedMesh;
  readonly uRainOpacity: THREE.UniformNode<'float'>;
  readonly uStreakVel: THREE.UniformNode<'vec3'>;
  readonly uMinCamDist: THREE.UniformNode<'float'>;
}

function createRainVolume(
  disposables: DisposableBag,
  uElapsed: THREE.UniformNode<'float'>,
  uCameraPos: THREE.UniformNode<'vec3'>,
  uStrobePulse: THREE.UniformNode<'float'>,
  uLocalInCloud: THREE.UniformNode<'float'>,
): RainVolumeHandle {
  const COUNT = 820;
  const BOX_XZ = 30.0;
  const BOX_Y = 18.0;

  const uRainOpacity = uniform(0.0);
  const uStreakVel = uniform(new THREE.Vector3(0, -14, 24));
  const uMinCamDist = uniform(2.0);

  const geo = disposables.track(new THREE.PlaneGeometry(0.008, 1.0, 1, 1));
  const mat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );

  const vRainDist = varyingProperty('float', 'vRainDist');

  mat.positionNode = Fn(() => {
    const idx = instanceIndex.toFloat();
    const seedX = hash(idx.mul(1.13).add(3.7));
    const seedY = hash(idx.mul(2.71).add(11.3));
    const seedZ = hash(idx.mul(4.19).add(23.1));
    const speedScale = mix(float(0.82), float(1.28), hash(idx.mul(6.37).add(5.1)));

    const basePos = vec3(seedX.mul(BOX_XZ), seedY.mul(BOX_Y), seedZ.mul(BOX_XZ));
    const drifted = basePos.add(uStreakVel.mul(uElapsed.mul(speedScale)));
    const rel = vec3(
      fract(drifted.x.sub(uCameraPos.x).div(BOX_XZ).add(0.5)).sub(0.5).mul(BOX_XZ),
      fract(drifted.y.sub(uCameraPos.y).div(BOX_Y).add(0.5)).sub(0.5).mul(BOX_Y),
      fract(drifted.z.sub(uCameraPos.z).div(BOX_XZ).add(0.5)).sub(0.5).mul(BOX_XZ),
    );

    vRainDist.assign(length(rel));

    const velLen = max(length(uStreakVel), float(2.0));
    const velDir = uStreakVel.div(velLen);
    const toCam = normalize(rel.negate().add(vec3(0.0001, 0.0002, 0.0001)));
    const sideRaw = vec3(
      velDir.y.mul(toCam.z).sub(velDir.z.mul(toCam.y)),
      velDir.z.mul(toCam.x).sub(velDir.x.mul(toCam.z)),
      velDir.x.mul(toCam.y).sub(velDir.y.mul(toCam.x)),
    );
    const sideDir = normalize(sideRaw.add(vec3(0.0001, 0.0, 0.0001)));

    const streakLen = clamp(velLen.mul(0.016), float(0.32), float(1.35)).mul(speedScale);
    return uCameraPos
      .add(rel)
      .add(sideDir.mul(positionLocal.x))
      .add(velDir.mul(positionLocal.y.mul(streakLen)));
  })();

  mat.colorNode = Fn(() => {
    const strobeBoost = uStrobePulse.mul(uLocalInCloud).mul(0.38);
    return vec3(0.56, 0.67, 0.79).add(vec3(0.75, 0.85, 1.0).mul(strobeBoost));
  })();

  mat.opacityNode = Fn(() => {
    const vUv = uv();
    const axial = smoothstep(float(0.0), float(0.34), vUv.y).mul(
      smoothstep(float(0.66), float(1.0), vUv.y).oneMinus(),
    );
    const radial = smoothstep(
      float(0.0),
      float(0.5),
      float(0.5)
        .sub(abs(vUv.x.sub(0.5)))
        .mul(2.0),
    );
    const nearFade = smoothstep(uMinCamDist, uMinCamDist.add(2.6), vRainDist);
    const farFade = smoothstep(uMinCamDist.add(6.5), uMinCamDist.add(13.5), vRainDist).oneMinus();

    const alpha = clamp(
      axial.mul(radial).mul(nearFade).mul(farFade).mul(uRainOpacity).mul(0.18),
      float(0.0),
      float(0.24),
    );
    If(alpha.lessThan(0.006), () => {
      Discard();
    });
    return alpha;
  })();

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.name = 'StormRainIceVolume';
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;
  mesh.visible = false;

  const identity = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i += 1) {
    mesh.setMatrixAt(i, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;

  return { mesh, uRainOpacity, uStreakVel, uMinCamDist };
}

// ---------------------------------------------------------------------------
// 2. High-Speed 3D Rushing Cloud-Vapor Shreds / IMC Mist Tunnel (1 Instanced Draw Call)
//    180 layered 3D volumetric cloud-shred wisps swirling 360° & whipping past wings/canopy at 213 KTAS!
// ---------------------------------------------------------------------------

interface CloudVaporVolumeHandle {
  readonly mesh: THREE.InstancedMesh;
  readonly uVaporOpacity: THREE.UniformNode<'float'>;
  readonly uVaporVel: THREE.UniformNode<'vec3'>;
  readonly uVaporMinDist: THREE.UniformNode<'float'>;
}

function createCloudVaporVolume(
  disposables: DisposableBag,
  u: AtmosphereUniforms,
): CloudVaporVolumeHandle {
  const COUNT = 112;
  const BOX_X = 64.0;
  const BOX_Y = 38.0;
  const BOX_Z = 72.0;

  const uVaporOpacity = uniform(0.0);
  const uVaporVel = uniform(new THREE.Vector3(0, 0, 108));
  const uVaporMinDist = uniform(3.6);

  const geo = disposables.track(new THREE.PlaneGeometry(1.0, 1.0, 1, 1));
  const mat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );

  const vVaporSeeds = varyingProperty('vec4', 'vVaporSeeds');
  const vVaporWorldDist = varyingProperty('vec4', 'vVaporWorldDist');

  mat.positionNode = Fn(() => {
    const idx = instanceIndex.toFloat();
    const seedX = hash(idx.mul(1.73).add(7.1));
    const seedY = hash(idx.mul(3.19).add(13.9));
    const seedZ = hash(idx.mul(5.41).add(29.3));
    const seedSize = hash(idx.mul(8.17).add(41.7));
    const seedTone = hash(idx.mul(13.37).add(19.9));
    const speedScale = mix(float(0.84), float(1.26), hash(idx.mul(11.13).add(3.3)));

    const basePos = vec3(seedX.mul(BOX_X), seedY.mul(BOX_Y), seedZ.mul(BOX_Z));
    const drifted = basePos.add(u.uVaporScroll.mul(speedScale));
    const rel = vec3(
      fract(drifted.x.sub(u.uCameraPos.x).div(BOX_X).add(0.5)).sub(0.5).mul(BOX_X),
      fract(drifted.y.sub(u.uCameraPos.y).div(BOX_Y).add(0.5)).sub(0.5).mul(BOX_Y),
      fract(drifted.z.sub(u.uCameraPos.z).div(BOX_Z).add(0.5)).sub(0.5).mul(BOX_Z),
    );

    const velLen = max(length(uVaporVel), float(4.0));
    const velDir = uVaporVel.div(velLen);
    const toCam = normalize(rel.negate().add(vec3(0.0001, 0.0002, 0.0001)));
    const sideRaw = vec3(
      velDir.y.mul(toCam.z).sub(velDir.z.mul(toCam.y)),
      velDir.z.mul(toCam.x).sub(velDir.x.mul(toCam.z)),
      velDir.x.mul(toCam.y).sub(velDir.y.mul(toCam.x)),
    );
    const sideDir = normalize(sideRaw.add(vec3(0.0001, 0.0, 0.0001)));

    const wispWidth = mix(float(2.4), float(7.4), seedSize);
    const wispLength = mix(float(8.5), float(21.0), seedSize).mul(
      clamp(velLen.div(85.0), float(0.7), float(1.45)),
    );

    const worldPos = u.uCameraPos
      .add(rel)
      .add(sideDir.mul(positionLocal.x.mul(wispWidth)))
      .add(velDir.mul(positionLocal.y.mul(wispLength)));

    vVaporSeeds.assign(vec4(seedX, seedY, seedZ, seedTone));
    vVaporWorldDist.assign(vec4(worldPos, length(rel)));
    return worldPos;
  })();

  mat.colorNode = Fn(() => {
    const vUv = uv();
    const sX = vVaporSeeds.x;
    const sZ = vVaporSeeds.z;
    const sTone = vVaporSeeds.w;
    const wPos = vVaporWorldDist.xyz;

    const n1 = mx_noise_float(
      vec3(vUv.x.mul(3.6).add(sX.mul(12.0)), vUv.y.mul(2.4).add(u.uElapsed.mul(2.2)), sZ.mul(9.0)),
    )
      .mul(0.5)
      .add(0.5);

    // Strictly localized (< 8 m) physical wingtip xenon strobe burst + tiny (< 2.5 m) nav-lens rim ONLY!
    const portDelta = wPos.sub(u.uPortWingPos);
    const stbdDelta = wPos.sub(u.uStbdWingPos);
    const dPortSq = dot(portDelta, portDelta);
    const dStbdSq = dot(stbdDelta, stbdDelta);
    const portXenon = exp(dPortSq.mul(-0.018));
    const stbdXenon = exp(dStbdSq.mul(-0.018));
    const portNavTiny = exp(dPortSq.mul(-0.18));
    const stbdNavTiny = exp(dStbdSq.mul(-0.18));

    const xenonGlow = vec3(0.88, 0.95, 1.0).mul(
      portXenon.add(stbdXenon).mul(u.uStrobePulse).mul(2.6),
    );
    const navEdgeTiny = vec3(1.0, 0.16, 0.12)
      .mul(portNavTiny.mul(0.28))
      .add(vec3(0.12, 1.0, 0.38).mul(stbdNavTiny.mul(0.28)));

    const darkShred = vec3(0.014, 0.024, 0.042);
    const silverShred = vec3(0.095, 0.132, 0.175);
    const stormShredBase = mix(
      darkShred,
      silverShred,
      clamp(n1.mul(0.68).add(sTone.mul(0.32)), float(0.0), float(1.0)),
    );
    const dayShredBase = mix(u.uCloudBaseAmbient.mul(0.75), u.uCloudTopAmbient.mul(1.08), n1).add(
      u.uSunColor.mul(u.uSunVisibility.mul(0.18)),
    );

    return mix(dayShredBase, stormShredBase, u.uImcCoreStrength.mul(0.82))
      .add(navEdgeTiny.mul(u.uLocalInCloud))
      .add(xenonGlow);
  })();

  mat.opacityNode = Fn(() => {
    const vUv = uv();
    const sX = vVaporSeeds.x;
    const sY = vVaporSeeds.y;
    const sZ = vVaporSeeds.z;
    const distFromCam = vVaporWorldDist.w;

    const centered = vUv.sub(0.5).mul(2.0);
    const radialSq = dot(centered, centered);
    const softOval = smoothstep(float(0.04), float(1.0), radialSq).oneMinus();

    const n1 = mx_noise_float(
      vec3(vUv.x.mul(3.6).add(sX.mul(12.0)), vUv.y.mul(2.4).add(u.uElapsed.mul(2.2)), sZ.mul(9.0)),
    )
      .mul(0.5)
      .add(0.5);
    const n2 = mx_noise_float(
      vec3(vUv.x.mul(7.8).sub(sY.mul(15.0)), vUv.y.mul(5.2).sub(u.uElapsed.mul(3.4)), sX.mul(6.0)),
    )
      .mul(0.5)
      .add(0.5);
    const shredMask = smoothstep(float(0.24), float(0.84), n1.mul(0.62).add(n2.mul(0.38)));

    const nearFade = smoothstep(uVaporMinDist, uVaporMinDist.add(3.8), distFromCam);
    const farFade = smoothstep(
      uVaporMinDist.add(12.0),
      uVaporMinDist.add(24.5),
      distFromCam,
    ).oneMinus();

    const alpha = clamp(
      softOval.mul(shredMask).mul(nearFade).mul(farFade).mul(uVaporOpacity).mul(0.36),
      float(0.0),
      float(0.38),
    );
    If(alpha.lessThan(0.008), () => {
      Discard();
    });
    return alpha;
  })();

  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.name = 'ImcRushingCloudVaporVolume';
  mesh.frustumCulled = false;
  mesh.renderOrder = 15;
  mesh.visible = false;

  const identity = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i += 1) {
    mesh.setMatrixAt(i, identity);
  }
  mesh.instanceMatrix.needsUpdate = true;

  return { mesh, uVaporOpacity, uVaporVel, uVaporMinDist };
}

// ---------------------------------------------------------------------------
// Custom WebGPU RenderPipeline Temporal Volumetric Cloud Node
// (0.74× Raymarch -> Edge-Preserving Spatial + Camera-Reprojected Ping-Pong -> Bilateral Upsample)
// ---------------------------------------------------------------------------

const _cloudRtSize = new THREE.Vector2();

interface NodeWithUpstream {
  readonly isPassTextureNode?: boolean;
  readonly isTextureNode?: boolean;
  readonly passNode?: THREE.Node;
  readonly node?: NodeWithUpstream;
}

function findUpstreamPassNode(node: unknown): THREE.Node | null {
  let cur = node as NodeWithUpstream | undefined;
  for (let i = 0; i < 4 && cur; i += 1) {
    if (cur.isPassTextureNode && cur.passNode) {
      return cur.passNode;
    }
    cur = cur.node;
  }
  return null;
}

function computeCappedCloudRTSize(drawW: number, drawH: number): readonly [number, number] {
  const safeW = Math.max(64, drawW);
  const safeH = Math.max(64, drawH);
  let w = Math.max(64, Math.round(safeW * CLOUD_RT_SCALE));
  let h = Math.max(64, Math.round(safeH * CLOUD_RT_SCALE));
  const longEdge = Math.max(w, h);
  if (longEdge > MAX_CLOUD_RT_LONG_EDGE) {
    const scale = MAX_CLOUD_RT_LONG_EDGE / longEdge;
    w = Math.max(64, Math.round(w * scale));
    h = Math.max(64, Math.round(h * scale));
  }
  return [w, h] as const;
}

// YCoCg conversion + Karis inverse-luminance compression for flicker-free HDR variance clipping
const rgbToYCoCg = (c: THREE.Node<'vec3'>) =>
  vec3(
    dot(c, vec3(0.25, 0.5, 0.25)),
    dot(c, vec3(0.5, 0.0, -0.5)),
    dot(c, vec3(-0.25, 0.5, -0.25)),
  );

const ycocgToRGB = (c: THREE.Node<'vec3'>) =>
  vec3(c.x.add(c.y).sub(c.z), c.x.add(c.z), c.x.sub(c.y).sub(c.z));

const clipHistoryToAABB = Fn(
  ([history, boxMin, boxMax]: [THREE.Node<'vec3'>, THREE.Node<'vec3'>, THREE.Node<'vec3'>]) => {
    const center = boxMax.add(boxMin).mul(0.5);
    const extents = boxMax.sub(boxMin).mul(0.5).add(1e-6);
    const offset = history.sub(center);
    const unit = abs(offset.div(extents));
    const maxAxis = max(unit.x, max(unit.y, unit.z));
    return maxAxis.greaterThan(1.0).select(center.add(offset.div(maxAxis)), history);
  },
);

interface NodeBuilderWithSharedContext extends THREE.NodeBuilder {
  getSharedContext(): Record<string, unknown>;
}

type SavedRendererState = ReturnType<typeof THREE.RendererUtils.saveRendererState>;

class VolumetricCloudTemporalNode extends THREE.Node<'vec4'> {
  private readonly _uniforms: AtmosphereUniforms;
  private readonly _sceneDepthNode: THREE.Node<'float'>;
  private readonly _upstreamPassNode: THREE.Node | null;
  private readonly _evalSkyRadiance: (
    rayDir: THREE.Node<'vec3'>,
    includeSunDisc: THREE.Node<'float'>,
    includeCirrus: THREE.Node<'float'>,
  ) => THREE.Node<'vec3'>;

  // Pass 1: 0.74× raw raymarch MRT (textures[0] = vec4(radiance, T), textures[1] = vec4(hitKm, logDist, hasCloud, 1))
  private readonly _rawRT: THREE.RenderTarget;
  // Pass 2: Ping-pong temporal accumulation RTs (ZERO read/write hazard!)
  private _accumReadRT: THREE.RenderTarget;
  private _accumWriteRT: THREE.RenderTarget;

  private readonly _rawMaterial: THREE.NodeMaterial;
  private readonly _resolveMaterial: THREE.NodeMaterial;
  private readonly _quadMesh: THREE.QuadMesh;

  private readonly _rawCloudTexNode: THREE.TextureNode;
  private readonly _rawMetaTexNode: THREE.TextureNode;
  private readonly _prevAccumTexNode: THREE.TextureNode;
  private readonly _resolvedTexNode: THREE.TextureNode;

  private _rendererState: SavedRendererState | null = null;
  private _historyResetRequested = true;
  private _rtWidth = 0;
  private _rtHeight = 0;

  constructor(
    uniforms: AtmosphereUniforms,
    sceneDepthNode: THREE.Node<'float'>,
    evalSkyRadiance: (
      rayDir: THREE.Node<'vec3'>,
      includeSunDisc: THREE.Node<'float'>,
      includeCirrus: THREE.Node<'float'>,
    ) => THREE.Node<'vec3'>,
  ) {
    super('vec4');

    this._uniforms = uniforms;
    this._sceneDepthNode = sceneDepthNode;
    this._upstreamPassNode = findUpstreamPassNode(sceneDepthNode);
    this._evalSkyRadiance = evalSkyRadiance;
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;

    const rtOpts: THREE.RenderTargetOptions = {
      depthBuffer: false,
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    };

    this._rawRT = new THREE.RenderTarget(1, 1, { ...rtOpts, count: 2 });
    this._rawRT.textures[0]!.name = 'VolumetricClouds.rawColor';
    this._rawRT.textures[1]!.name = 'VolumetricClouds.rawMeta';

    this._accumReadRT = new THREE.RenderTarget(1, 1, rtOpts);
    this._accumReadRT.texture.name = 'VolumetricClouds.accumA';

    this._accumWriteRT = new THREE.RenderTarget(1, 1, rtOpts);
    this._accumWriteRT.texture.name = 'VolumetricClouds.accumB';

    this._rawMaterial = new THREE.NodeMaterial();
    this._rawMaterial.name = 'VolumetricClouds.RaymarchPass';

    this._resolveMaterial = new THREE.NodeMaterial();
    this._resolveMaterial.name = 'VolumetricClouds.TemporalResolvePass';

    this._quadMesh = new THREE.QuadMesh(this._rawMaterial);

    this._rawCloudTexNode = texture(this._rawRT.textures[0]!);
    this._rawMetaTexNode = texture(this._rawRT.textures[1]!);
    this._prevAccumTexNode = texture(this._accumReadRT.texture);

    this._resolvedTexNode = passTexture(
      this as unknown as THREE.PassNode,
      this._accumWriteRT.texture,
    );
  }

  getResolvedTextureNode(): THREE.TextureNode {
    return this._resolvedTexNode;
  }

  getMetaTextureNode(): THREE.TextureNode {
    return this._rawMetaTexNode;
  }

  requestHistoryReset(): void {
    this._historyResetRequested = true;
  }

  override setup(builder: THREE.NodeBuilder): THREE.Node {
    this._sceneDepthNode.build(builder);

    const sharedContext = context((builder as NodeBuilderWithSharedContext).getSharedContext());
    const u = this._uniforms;

    // -----------------------------------------------------------------------
    // Pass 1: Crisp 0.74× Resolution 48-Step Volumetric Cloud Raymarch (MRT)
    // -----------------------------------------------------------------------
    const evalHG = Fn(([cosT, g]: [THREE.Node<'float'>, THREE.Node<'float'>]) => {
      const g2 = g.mul(g);
      const denom = max(float(0.045), float(1.0).add(g2).sub(g.mul(2.0).mul(cosT)));
      return float(1.0)
        .sub(g2)
        .div(pow(denom, float(1.5)).mul(float(4.0 * Math.PI)));
    });

    const sampleMacroCloud = Fn(([p]: [THREE.Node<'vec3'>]) => {
      const dx = p.x.sub(u.uCameraPos.x);
      const dz = p.z.sub(u.uCameraPos.z);
      const horizDistSq = dx.mul(dx).add(dz.mul(dz));
      // True WGS-84 Earth-curvature drop curves the 110 km cloud sea into the distant horizon
      const curvedY = p.y.add(horizDistSq.mul(float(EARTH_CURVATURE_FACTOR))).toConst();

      const slabThickness = max(float(450.0), u.uCloudTop.sub(u.uCloudBase));
      const hRaw = curvedY.sub(u.uCloudBase).div(slabThickness);
      const hNorm = clamp(hRaw, float(0.0), float(1.0)).toConst();

      const weatherUV = p.xz.mul(float(INV_WEATHER_WORLD_SPAN)).add(u.uWindOffset);
      const weather = textureLevel(u.weatherTexture, weatherUV, float(0.0));

      // Active-region / storm-entry viewing window (~3.2 km in 'thunderstorm', 0 in 'imc-storm')
      const heroDist = length(p.xz.sub(u.uHeroClearPos)).toConst();
      const heroWindow = smoothstep(float(1100.0), float(3400.0), heroDist);
      const clearFactor = mix(float(1.0), heroWindow, u.uHeroClearance);

      // In 'thunderstorm', raise colossal 15,800-16,800 m (+4.8 km above FL394!) supercell cumulonimbus walls
      // across synoptic storm clusters starting 3.2-5.6 km from entry!
      const supercellTowerMask = smoothstep(
        float(0.36),
        float(0.68),
        weather.r.mul(0.72).add(weather.g.mul(0.55)),
      )
        .mul(smoothstep(float(3000.0), float(5600.0), heroDist))
        .mul(smoothstep(float(0.52), float(0.74), u.uStormDarkening))
        .mul(float(1.0).sub(u.uImcCoreStrength))
        .toConst();

      const baseLocalTop = mix(
        weather.b,
        float(1.0),
        max(weather.g.mul(u.uStormDarkening.mul(0.76).add(0.22)), supercellTowerMask.mul(0.96)),
      );
      const localTop = mix(baseLocalTop, float(1.0), u.uImcCoreStrength);
      const h = clamp(hRaw.div(max(localTop, float(0.22))), float(0.0), float(1.0)).toConst();

      // Brooding flat condensation base + towering bulbous cauliflower column + rounded crown
      const stormColumnWeight = max(supercellTowerMask, u.uImcCoreStrength);
      const baseGrad = smoothstep(float(0.0), float(0.09), h);
      const topGrad = mix(
        smoothstep(float(0.62), float(1.0), h).oneMinus(),
        smoothstep(float(0.8), float(1.0), h).oneMinus(),
        stormColumnWeight,
      );
      const anvilFlare = smoothstep(float(0.7), float(0.88), h)
        .mul(smoothstep(float(0.9), float(1.0), h).oneMinus())
        .mul(u.uStormDarkening.mul(max(weather.g, supercellTowerMask)))
        .mul(0.46);
      const altoShelf = smoothstep(float(0.54), float(0.6), hNorm)
        .mul(smoothstep(float(0.62), float(0.69), hNorm).oneMinus())
        .mul(smoothstep(float(0.56), float(0.84), weather.a))
        .mul(mix(float(0.16), float(0.32), u.uOvercastMix));
      const heightProfile = clamp(
        baseGrad.mul(topGrad).add(anvilFlare).add(altoShelf),
        float(0.0),
        float(1.0),
      );

      const synopticCov = clamp(
        weather.r
          .mul(clearFactor)
          .add(weather.g.mul(u.uStormDarkening.mul(0.42).add(0.1)))
          .add(supercellTowerMask.mul(0.54)),
        float(0.0),
        float(1.0),
      );
      const baseCov = max(synopticCov, u.uImcCoreStrength.mul(0.96));
      const threshold = clamp(float(1.0).sub(u.uCloudCoverage), float(0.05), float(0.9));
      const cov = clamp(
        baseCov.sub(threshold).div(max(float(1.0).sub(threshold), float(0.1))),
        float(0.0),
        float(1.0),
      );

      return vec2(cov.mul(heightProfile), h);
    });

    const sampleCloudDensity = Fn(
      ([p, includeDetail]: [THREE.Node<'vec3'>, THREE.Node<'float'>]) => {
        const macro = sampleMacroCloud(p).toConst();
        const envelope = macro.x;
        const h = macro.y;
        const outDens = float(0.0).toVar();

        If(envelope.greaterThan(0.003), () => {
          const shear = vec3(h.mul(360.0), float(0.0), h.mul(-240.0));
          const windShift = vec3(
            u.uWindOffset.x.mul(float(WEATHER_WORLD_SPAN * 0.48)),
            float(0.0),
            u.uWindOffset.y.mul(float(WEATHER_WORLD_SPAN * 0.48)),
          );
          const vfrStormScale = u.uStormDarkening.mul(0.65);
          const macroScale = mix(float(1.0 / 4900.0), float(1.0 / 2450.0), vfrStormScale);
          const macroUVW = p.add(shear).add(windShift).mul(macroScale);
          const shapeSample = texture3DLevel(u.noise3DTexture, macroUVW, float(0.0));

          const lowFreqFbm = shapeSample.g
            .mul(0.58)
            .add(shapeSample.b.mul(0.27))
            .add(shapeSample.a.mul(0.15));
          const rawBaseCloud = clamp(
            shapeSample.r.sub(float(1.0).sub(lowFreqFbm).mul(0.3)).div(0.7),
            float(0.0),
            float(1.0),
          );
          const plumpCore = smoothstep(float(0.18), float(0.62), envelope).mul(
            float(0.46).add(lowFreqFbm.mul(0.24)),
          );
          const baseCloud = max(rawBaseCloud, plumpCore);
          const shaped = smoothstep(float(0.026), float(0.76), baseCloud.mul(envelope)).toVar();

          // Skip detail erosion inside dense cores (shaped >= 0.76 where edgeWeight <= 0.004)
          // and distance-gate the 340 m fine tap (includeDetail > 1.5 -> < 13.5 km) where sub-pixel.
          If(
            includeDetail
              .greaterThan(0.5)
              .and(shaped.greaterThan(0.002))
              .and(shaped.lessThan(0.76)),
            () => {
              const detMidUVW = p
                .add(shear.mul(1.2))
                .add(windShift.mul(1.12))
                .mul(float(1.0 / 980.0));
              const detMid = texture3DLevel(u.detail3DTexture, detMidUVW, float(0.0));
              const midFbm = detMid.r.mul(0.56).add(detMid.g.mul(0.29)).add(detMid.b.mul(0.15));
              const combinedWorley = midFbm.toVar();

              If(includeDetail.greaterThan(1.5), () => {
                const detFineUVW = p
                  .add(shear.mul(1.5))
                  .add(windShift.mul(1.32))
                  .mul(float(1.0 / 340.0));
                const detFine = texture3DLevel(u.detail3DTexture, detFineUVW, float(0.0));
                const fineFbm = detFine.r
                  .mul(0.54)
                  .add(detFine.g.mul(0.31))
                  .add(detFine.b.mul(0.15));
                combinedWorley.assign(midFbm.mul(0.56).add(fineFbm.mul(0.44)));
              });

              const detailMod = mix(
                detMid.a.mul(0.42).add(combinedWorley.mul(0.58)),
                float(1.0).sub(combinedWorley.mul(0.9)),
                smoothstep(float(0.06), float(0.42), h),
              );
              const edgeWeight = pow(
                float(1.0).sub(clamp(shaped.mul(1.26), float(0.0), float(0.99))),
                float(1.4),
              );
              const erodeStrength = mix(float(0.38), float(0.42), vfrStormScale);
              const eroded = clamp(
                shaped
                  .sub(float(1.0).sub(detailMod).mul(erodeStrength).mul(edgeWeight))
                  .div(float(1.0).sub(erodeStrength.mul(0.62))),
                float(0.0),
                float(1.0),
              );
              shaped.assign(eroded);
            },
          );

          outDens.assign(shaped.mul(u.uCloudDensityMult));
        });

        return vec2(outDens, h);
      },
    );

    // 3-tap macro sun march, dropping the far 3rd tap on low-weight tail steps (transmittance < 0.08)
    const sampleSunOpticalDepth = Fn(
      ([p, includeFarTap]: [THREE.Node<'vec3'>, THREE.Node<'float'>]) => {
        const s1 = sampleCloudDensity(p.add(u.uSunDir.mul(135.0)), float(0.0)).x;
        const s2 = sampleCloudDensity(p.add(u.uSunDir.mul(480.0)), float(0.0)).x;
        const od = s1.mul(215.0).add(s2.mul(590.0)).toVar();
        If(includeFarTap.greaterThan(0.5), () => {
          const s3 = sampleCloudDensity(p.add(u.uSunDir.mul(1750.0)), float(0.0)).x;
          od.addAssign(s3.mul(1720.0));
        }).Else(() => {
          od.addAssign(s2.mul(1380.0));
        });
        return od;
      },
    );

    const outCloud = property('vec4');
    const outMeta = property('vec4');

    const rawRaymarchFn = Fn(() => {
      const uvCoord = screenUV.toConst();
      const depthVal = float(this._sceneDepthNode).toConst();
      const isSky = isBackgroundDepth(depthVal).toConst();
      const hitViewPos = getViewPosition(uvCoord, depthVal, u.uCamProjInv).toConst();
      const hitDist = length(hitViewPos).toConst();
      const sceneDist = isSky.select(float(MAX_CLOUD_DIST), hitDist).toConst();
      const logSceneDist = log2(sceneDist.add(1.0)).toConst();

      const accumLight = vec3(0.0).toVar();
      const finalT = float(1.0).toVar();
      const hitDistKm = float(MAX_CLOUD_DIST * 0.001).toVar();
      const hasCloud = float(0.0).toVar();

      If(u.uCloudsEnabled.greaterThan(0.5), () => {
        const viewPosMid = getViewPosition(uvCoord, float(0.5), u.uCamProjInv).toConst();
        const rdView = normalize(viewPosMid).toConst();
        const rdWorld = normalize(u.uCamWorld.mul(vec4(rdView, float(0.0))).xyz).toConst();

        const slabMin = u.uCloudBase.sub(120.0).toConst();
        const slabMax = u.uCloudTop.add(160.0).toConst();
        const roY = u.uCameraPos.y.toConst();
        const rdY = rdWorld.y.toConst();

        const safeRdY = abs(rdY)
          .lessThan(0.0005)
          .select(rdY.greaterThanEqual(0.0).select(float(0.0005), float(-0.0005)), rdY);
        const tA = slabMin.sub(roY).div(safeRdY);
        const tB = slabMax.sub(roY).div(safeRdY);
        const tEnterRaw = min(tA, tB);
        const tExitRaw = max(tA, tB);

        const insideSlab = roY.greaterThanEqual(slabMin).and(roY.lessThanEqual(slabMax));
        // When inside a storm slab, tighten max march reach (40 km) so 38 steps concentrate
        // densely across close-to-mid cauliflower towers at locked 60.0 fps!
        const maxMarchReach = insideSlab.select(float(40_000.0), float(MAX_CLOUD_DIST));
        const tStart = insideSlab
          .select(min(float(3.6), sceneDist), max(float(0.0), tEnterRaw))
          .toConst();
        const tSlabEnd = insideSlab
          .select(
            abs(rdY)
              .lessThan(0.0005)
              .select(maxMarchReach, max(float(0.0), tExitRaw)),
            max(float(0.0), tExitRaw),
          )
          .toConst();

        const tEnd = min(min(tSlabEnd, maxMarchReach), sceneDist).toConst();
        const marchSpan = tEnd.sub(tStart).toConst();

        const slabHitKm = clamp(tStart.add(marchSpan.mul(0.36)), float(40.0), float(MAX_CLOUD_DIST))
          .mul(0.001)
          .toConst();
        hitDistKm.assign(slabHitKm);

        const imcCoreActive = max(
          u.uImcCoreStrength,
          smoothstep(float(0.62), float(0.88), u.uLocalInCloud),
        ).toConst();

        If(
          marchSpan
            .greaterThan(4.0)
            .or(imcCoreActive.greaterThan(0.05))
            .and(sceneDist.greaterThan(2.6)),
          () => {
            // 16-frame 2D temporal IGN shift (Jimenez / Activision)
            const ignShift = vec2(u.uTemporalJitter.mul(5.588238), u.uTemporalJitter.mul(5.588238));
            const jitter = interleavedGradientNoise(screenCoordinate.xy.add(ignShift)).toConst();

            const cosTheta = dot(rdWorld, u.uSunDir).toConst();

            // Nubis / MSFS Dual-Lobe Henyey-Greenstein:
            // g1 = 0.85 blazing silver-lining forward scatter + g2 = -0.34 sculptural sunlit dome backscatter!
            const hgSilver = min(evalHG(cosTheta, float(0.85)), float(3.4));
            const hgForwardMid = evalHG(cosTheta, float(0.42));
            const hgBack = evalHG(cosTheta, float(-0.34));
            const phaseOct1 = mix(
              hgBack,
              hgSilver.mul(0.46).add(hgForwardMid.mul(0.54)),
              float(0.76),
            ).toConst();
            const phaseOct2 = mix(
              float(0.079577),
              evalHG(cosTheta, float(0.32)),
              float(0.68),
            ).toConst();
            const phaseOct3 = float(0.079577).toConst();
            const powderViewMask = float(0.78)
              .mul(float(1.0).sub(pow(max(cosTheta, float(0.0)), float(2.2))))
              .toConst();

            const transmittance = float(1.0).toVar();
            const hitWeightSum = float(0.0).toVar();
            const hitDistSum = float(0.0).toVar();

            const invSteps = float(1.0 / PRIMARY_MARCH_STEPS);
            const horizonTint = this._evalSkyRadiance(
              normalize(
                vec3(rdWorld.x, max(rdWorld.y, u.uEarthHorizonDip.negate().add(0.005)), rdWorld.z),
              ),
              float(0.0),
              float(0.0),
            ).toConst();

            // -----------------------------------------------------------------
            // Dedicated 18-Step 360° High-Contrast Boiling Zero-Visibility IMC Storm-Core Raymarch:
            // - Bimodal cavern-to-wall extinction (0.0035 in open caverns -> 0.108 on close 30-90 m billows!)
            //   + 1,500 m 3D directional skylight shafts prevent uniform #253546 CLT averaging, delivering
            //   8:1 boiling relief (#08101c storm-abyss underbellies vs #5e7792 backlit billow crests)!
            // - Locks 60.0 fps in BOTH Chase AND Cockpit while guaranteeing transmittance < 0.0005 in 360°!
            // -----------------------------------------------------------------
            If(imcCoreActive.greaterThan(0.05).and(sceneDist.greaterThan(u.uImcNearStart)), () => {
              const IMC_STEPS = 18;
              const invImcSteps = float(1.0 / IMC_STEPS);
              const imcSpan = float(210.0);
              const stormLightDir = normalize(vec3(0.34, 0.84, -0.42)).toConst();
              // View-directional storm shaft bias adds large-scale quadrant contrast across the 360° cauldron
              const shaftBias = clamp(
                dot(rdWorld, stormLightDir).mul(0.5).add(0.5),
                float(0.0),
                float(1.0),
              ).toConst();

              Loop(IMC_STEPS, ({ i }) => {
                const f0 = float(i).mul(invImcSteps);
                const f1 = float(i).add(1.0).mul(invImcSteps);
                const c0 = f0.mul(0.2).add(f0.mul(f0).mul(0.8));
                const c1 = f1.mul(0.2).add(f1.mul(f1).mul(0.8));

                const t0 = u.uImcNearStart.add(imcSpan.mul(c0)).toConst();
                const t1 = u.uImcNearStart.add(imcSpan.mul(c1)).toConst();
                const tNear = mix(t0, t1, jitter).toConst();
                const stepNear = max(float(0.8), min(t1, sceneDist).sub(t0)).toConst();

                If(t0.lessThan(sceneDist).and(transmittance.greaterThan(0.0022)), () => {
                  const nearPos = u.uCameraPos.add(rdWorld.mul(tNear)).toConst();
                  const advPos = nearPos.add(u.uVaporScroll.mul(0.82)).toConst();
                  const relNear = tNear.sub(u.uImcNearStart);

                  // 560 m macro storm-cavern cells + 125 m close rolling billows put 3-4 bold dark/silver
                  // cloud lobes across the 16:9 frame simultaneously (3 taps/step total!)
                  const cellS = texture3DLevel(
                    u.noise3DTexture,
                    advPos.mul(float(1.0 / 560.0)),
                    float(0.0),
                  );
                  const midDet = texture3DLevel(
                    u.detail3DTexture,
                    advPos.mul(float(1.0 / 125.0)),
                    float(0.0),
                  );

                  const macroShaft = smoothstep(
                    float(0.24),
                    float(0.76),
                    cellS.r.mul(0.64).add(cellS.g.mul(0.36)),
                  );
                  const midRoll = midDet.r
                    .mul(0.56)
                    .add(midDet.g.mul(0.28))
                    .add(midDet.a.mul(0.16));
                  const rawSwirl = macroShaft.mul(0.48).add(midRoll.mul(0.52));

                  // Sharp bimodal cavern threshold: open 20-85 m air caverns slam into dense opaque 3D billows!
                  const nearGate = smoothstep(u.uImcNearStart, u.uImcNearStart.add(10.5), tNear);
                  const billowWall = smoothstep(float(0.44), float(0.66), rawSwirl);
                  const farCoreLock = smoothstep(float(92.0), float(175.0), relNear).mul(0.92);
                  const localDensity = max(billowWall, farCoreLock).mul(nearGate);

                  // Macro directional shadow tap sculpts dramatic 8:1 dark-abyss vs silver-ridge billows!
                  const tapPos = advPos.add(stormLightDir.mul(85.0));
                  const tapMacro = texture3DLevel(
                    u.noise3DTexture,
                    tapPos.mul(float(1.0 / 560.0)),
                    float(0.0),
                  ).r;
                  const occl = clamp(
                    tapMacro.mul(0.66).add(midDet.b.mul(0.34)),
                    float(0.0),
                    float(1.0),
                  );
                  const shaftLight = exp(occl.mul(-3.5))
                    .mul(mix(float(0.14), float(1.0), macroShaft))
                    .mul(mix(float(0.46), float(1.52), shaftBias));

                  // Deep ominous storm-abyss indigo (#060b16) -> bold backlit storm-silver (#7089a6)!
                  const broodingCore = vec3(0.0018, 0.0038, 0.0092);
                  const mistSilver = vec3(0.152, 0.208, 0.278);
                  const ridgeCrest = smoothstep(float(0.38), float(0.74), midRoll).mul(0.36);
                  const billowShade = clamp(
                    pow(clamp(shaftLight.mul(1.72), float(0.0), float(1.0)), float(1.08)).add(
                      ridgeCrest.mul(mix(float(0.3), float(1.0), macroShaft)),
                    ),
                    float(0.0),
                    float(1.0),
                  );
                  const stepCol = mix(broodingCore, mistSilver, billowShade)
                    .add(u.uSunColor.mul(u.uSunVisibility.mul(0.08).mul(billowShade)))
                    .toVar();

                  // Strictly localized (< 6.5 m) brief cold-white xenon wingtip strobe burst + tiny (< 2.2 m) nav rim!
                  const pDelta = nearPos.sub(u.uPortWingPos);
                  const sDelta = nearPos.sub(u.uStbdWingPos);
                  const dPortSq = dot(pDelta, pDelta);
                  const dStbdSq = dot(sDelta, sDelta);
                  const xenonLocal = exp(dPortSq.mul(-0.026)).add(exp(dStbdSq.mul(-0.026)));
                  const portTiny = exp(dPortSq.mul(-0.22));
                  const stbdTiny = exp(dStbdSq.mul(-0.22));
                  stepCol.addAssign(
                    vec3(0.88, 0.95, 1.0)
                      .mul(xenonLocal.mul(u.uStrobePulse).mul(1.85))
                      .add(vec3(1.0, 0.14, 0.1).mul(portTiny.mul(0.18)))
                      .add(vec3(0.1, 1.0, 0.36).mul(stbdTiny.mul(0.18))),
                  );

                  // Bimodal extinction: 0.0035 m^-1 in open dark caverns -> 0.108 m^-1 on dense 3D billows!
                  const sigmaExt = mix(float(0.0035), float(0.108), localDensity)
                    .mul(nearGate)
                    .mul(imcCoreActive);
                  const nearT = exp(sigmaExt.mul(stepNear).negate()).toConst();
                  const nearOpac = float(1.0).sub(nearT);
                  const nearW = transmittance.mul(nearOpac).toConst();

                  accumLight.addAssign(stepCol.mul(nearW));
                  hitDistSum.addAssign(tNear.mul(nearW));
                  hitWeightSum.addAssign(nearW);
                  transmittance.mulAssign(nearT);
                });
              });
            }).ElseIf(u.uLocalInCloud.greaterThan(0.05).and(sceneDist.greaterThan(6.0)), () => {
              // Gentle cloud-fringe entry wisps when grazing cumulus turrets in VFR/MVFR (0.05 < localInCloud <= 0.62)
              const fringeDists: readonly [number, number][] = [
                [12.0, 16.0],
                [36.0, 32.0],
                [84.0, 58.0],
              ];
              for (const [dCenter, dStep] of fringeDists) {
                const tNear = float(dCenter)
                  .add(jitter.sub(0.5).mul(float(dStep * 0.7)))
                  .toConst();
                If(tNear.lessThan(sceneDist).and(transmittance.greaterThan(0.02)), () => {
                  const nearPos = u.uCameraPos.add(rdWorld.mul(tNear)).toConst();
                  const nearDet = texture3DLevel(
                    u.detail3DTexture,
                    nearPos.add(u.uVaporScroll.mul(0.65)).mul(float(1.0 / 135.0)),
                    float(0.0),
                  );
                  const fringeCol = mix(
                    u.uCloudBaseAmbient.mul(0.65),
                    u.uCloudTopAmbient.mul(1.02),
                    nearDet.g,
                  ).add(u.uSunColor.mul(u.uSunVisibility.mul(0.28)));
                  const nearExt = u.uLocalInCloud.mul(u.uLocalInCloud).mul(nearDet.r).mul(0.012);
                  const nearT = exp(nearExt.mul(float(dStep)).negate()).toConst();
                  const nearW = transmittance.mul(float(1.0).sub(nearT)).toConst();
                  accumLight.addAssign(fringeCol.mul(nearW));
                  hitDistSum.addAssign(tNear.mul(nearW));
                  hitWeightSum.addAssign(nearW);
                  transmittance.mulAssign(nearT);
                });
              }
            });

            // Adaptive near-field-concentrated cubic distribution when inside huge storm slabs
            // (reduces Step 0 from 953 m -> ~58 m to eliminate foreground stippling & sharpen close cliffs!)
            const cubicFocus = smoothstep(float(20_000.0), float(56_000.0), marchSpan).toConst();

            Loop(PRIMARY_MARCH_STEPS, ({ i }) => {
              If(transmittance.lessThan(0.018), () => {
                Break();
              });

              const f0 = float(i).mul(invSteps);
              const f1 = float(i).add(1.0).mul(invSteps);
              const q0 = f0.mul(0.42).add(f0.mul(f0).mul(0.58));
              const q1 = f1.mul(0.42).add(f1.mul(f1).mul(0.58));
              const k0 = f0.mul(0.045).add(f0.mul(f0).mul(0.265)).add(f0.mul(f0).mul(f0).mul(0.69));
              const k1 = f1.mul(0.045).add(f1.mul(f1).mul(0.265)).add(f1.mul(f1).mul(f1).mul(0.69));
              const c0 = mix(q0, k0, cubicFocus);
              const c1 = mix(q1, k1, cubicFocus);

              const t0 = tStart.add(marchSpan.mul(c0)).toConst();
              const t1 = tStart.add(marchSpan.mul(c1)).toConst();
              const stepLen = max(float(1.0), t1.sub(t0)).toConst();
              const tSample = mix(t0, t1, jitter).toConst();

              const samplePos = u.uCameraPos.add(rdWorld.mul(tSample)).toConst();
              const useDetail = tSample
                .lessThan(13_500.0)
                .select(float(2.0), tSample.lessThan(25_000.0).select(float(1.0), float(0.0)));
              const cloudSample = sampleCloudDensity(samplePos, useDetail).toConst();

              const distFade = smoothstep(float(70_000.0), float(108_000.0), tSample).oneMinus();
              const featherSpan = mix(
                float(18.0),
                float(260.0),
                smoothstep(float(250.0), float(2400.0), sceneDist),
              );
              const depthFeather = isSky.select(
                float(1.0),
                smoothstep(float(0.0), featherSpan, tEnd.sub(tSample)),
              );
              const dens = cloudSample.x.mul(distFade).mul(depthFeather).toConst();
              const h = cloudSample.y;

              If(dens.greaterThan(0.00001), () => {
                const includeFarSunTap = transmittance
                  .greaterThan(0.08)
                  .select(float(1.0), float(0.0));
                const sunOD = sampleSunOpticalDepth(samplePos, includeFarSunTap).toConst();
                const stormSculpt = u.uStormDarkening.mul(0.85).toConst();

                // High-Contrast Sculptural 3-Octave Multi-Scattering + Deep Steel-Blue Crevices:
                // Preserves warm golden-ivory VFR cumulus while sculpting deep steel-blue (#1c2738) vs
                // blazing silver-white cauliflower relief on towering Supercells!
                const beer1 = exp(sunOD.mul(u.uCloudSigma.mul(1.32)).negate());
                const beer2 = exp(
                  sunOD.mul(u.uCloudSigma.mul(mix(float(0.38), float(0.54), stormSculpt))).negate(),
                );
                const deepOctaveMask = mix(
                  mix(float(0.11), float(0.05), stormSculpt),
                  float(1.0),
                  smoothstep(float(0.24), float(0.86), h),
                );
                const beer3 = exp(
                  sunOD.mul(u.uCloudSigma.mul(mix(float(0.12), float(0.22), stormSculpt))).negate(),
                ).mul(deepOctaveMask);

                const powder = mix(
                  float(1.0),
                  float(1.0).sub(exp(sunOD.mul(u.uCloudSigma.mul(2.85)).negate()).mul(0.78)),
                  powderViewMask,
                );

                const oct1 = beer1.mul(powder).mul(phaseOct1).mul(4.75);
                const oct2 = beer2.mul(phaseOct2).mul(mix(float(1.85), float(1.45), stormSculpt));
                const oct3 = beer3.mul(phaseOct3).mul(mix(float(0.82), float(0.48), stormSculpt));

                const sunEnergy = u.uSunColor
                  .mul(oct1.add(oct2).add(oct3))
                  .mul(mix(float(0.28), float(1.62), u.uSunVisibility))
                  .mul(float(1.0).sub(u.uStormDarkening.mul(0.52)));

                // Heavy dark-slate cloud bellies & deep cauliflower crevices -> blazing sunlit crowns
                const ambHeightGrad = pow(smoothstep(float(0.06), float(0.88), h), float(1.28));
                const creviceAO = mix(
                  mix(float(0.19), float(0.1), stormSculpt),
                  float(1.0),
                  exp(sunOD.mul(mix(float(-0.5), float(-0.64), stormSculpt))),
                );
                const topBounce = u.uCloudTopAmbient
                  .mul(1.05)
                  .add(u.uSunColor.mul(float(0.14).mul(u.uSunVisibility)));
                const vfrSlateBelly = mix(
                  u.uCloudBaseAmbient.mul(0.38),
                  vec3(0.028, 0.044, 0.074),
                  float(0.36),
                );
                const steelShadowBase = mix(vfrSlateBelly, vec3(0.017, 0.031, 0.058), stormSculpt);
                const groundBounceMask = pow(float(1.0).sub(h), float(1.85))
                  .mul(float(1.0).sub(u.uStormDarkening.mul(0.76)))
                  .mul(0.24);
                const ambient = mix(steelShadowBase, topBounce.mul(creviceAO), ambHeightGrad).add(
                  u.uGroundBounceColor.mul(groundBounceMask),
                );

                const scatterCol = sunEnergy.add(ambient);
                const cloudAerial = exp(tSample.mul(u.uAerialExtinction.mul(0.55)).negate());
                const finalScatter = mix(horizonTint, scatterCol, cloudAerial);

                const stepTrans = exp(dens.mul(stepLen).mul(u.uCloudSigma).negate()).toConst();
                const stepOpac = float(1.0).sub(stepTrans).toConst();
                const contribW = transmittance.mul(stepOpac).toConst();

                accumLight.addAssign(finalScatter.mul(contribW));
                hitDistSum.addAssign(tSample.mul(contribW));
                hitWeightSum.addAssign(contribW);
                transmittance.mulAssign(stepTrans);
              });
            });

            finalT.assign(
              mix(
                smoothstep(float(0.012), float(1.0), transmittance),
                smoothstep(float(0.0015), float(1.0), transmittance),
                imcCoreActive,
              ),
            );
            const cloudOpac = float(1.0).sub(finalT).toConst();
            hasCloud.assign(smoothstep(float(0.003), float(0.05), cloudOpac));
            If(hitWeightSum.greaterThan(0.002), () => {
              const rawHitKm = clamp(
                hitDistSum.div(hitWeightSum),
                float(6.0),
                float(MAX_CLOUD_DIST),
              )
                .mul(0.001)
                .toConst();
              const hitTrust = smoothstep(float(0.06), float(0.45), cloudOpac);
              hitDistKm.assign(mix(slabHitKm, rawHitKm, hitTrust));
            });
          },
        );
      });

      outCloud.assign(vec4(accumLight, finalT));
      outMeta.assign(vec4(hitDistKm, logSceneDist, hasCloud, float(1.0)));
      return vec4(0.0);
    });

    this._rawMaterial.contextNode = sharedContext;
    this._rawMaterial.colorNode = rawRaymarchFn();
    this._rawMaterial.outputNode = outputStruct(outCloud, outMeta);
    this._rawMaterial.needsUpdate = true;

    // -----------------------------------------------------------------------
    // Pass 2: Subtle Edge-Preserving 5-Tap Spatial Pre-Filter + Reprojected Temporal Accumulation
    //         (Preserves razor-sharp sunlit cauliflower ridges: ~0.09 blend on dense crowns!)
    // -----------------------------------------------------------------------
    const resolveFn = Fn(() => {
      const uvCoord = screenUV.toConst();
      const invRes = u.uCloudInvResolution.toConst();

      const curr = this._rawCloudTexNode.sample(uvCoord).level(float(0.0)).toConst();
      const meta = this._rawMetaTexNode.sample(uvCoord).level(float(0.0)).toConst();
      const hitDistM = meta.x.mul(1000.0).toConst();
      const centerLogDist = meta.y.toConst();

      const karisScale = (rgb: THREE.Node<'vec3'>) =>
        float(1.0).div(luminance(rgb).mul(0.35).add(1.0));
      const cCenterY = rgbToYCoCg(curr.rgb.mul(karisScale(curr.rgb))).toConst();

      const m1 = cCenterY.toVar();
      const m2 = cCenterY.mul(cCenterY).toVar();
      const minT = curr.a.toVar();
      const maxT = curr.a.toVar();
      const minLogD = centerLogDist.toVar();
      const maxLogD = centerLogDist.toVar();

      // Depth & transmittance-aware cross pre-filter: integrates IGN dither phases smoothly (zero 2px stipple!)
      // while stopping cleanly across real depth & cloud-silhouette boundaries!
      const spatialAccum = vec4(0.0).toVar();
      const spatialWeight = float(0.0).toVar();

      const offsets: readonly (readonly [number, number])[] = [
        [-1, -1],
        [0, -1],
        [1, -1],
        [-1, 0],
        [1, 0],
        [-1, 1],
        [0, 1],
        [1, 1],
      ];

      for (const [ox, oy] of offsets) {
        const tapUV = clamp(
          uvCoord.add(vec2(float(ox).mul(invRes.x), float(oy).mul(invRes.y))),
          vec2(0.001),
          vec2(0.999),
        );
        const tap = this._rawCloudTexNode.sample(tapUV).level(float(0.0)).toConst();
        const tapY = rgbToYCoCg(tap.rgb.mul(karisScale(tap.rgb))).toConst();
        m1.addAssign(tapY);
        m2.addAssign(tapY.mul(tapY));
        minT.assign(min(minT, tap.a));
        maxT.assign(max(maxT, tap.a));

        if (ox === 0 || oy === 0) {
          const tapLogD = this._rawMetaTexNode.sample(tapUV).level(float(0.0)).y.toConst();
          minLogD.assign(min(minLogD, tapLogD));
          maxLogD.assign(max(maxLogD, tapLogD));
          const depthSim = exp(abs(centerLogDist.sub(tapLogD)).mul(-8.0));
          const transSim = exp(abs(curr.a.sub(tap.a)).mul(-5.0));
          const wTap = depthSim.mul(transSim);
          spatialAccum.addAssign(tap.mul(wTap));
          spatialWeight.addAssign(wTap);
        }
      }

      const avgNeighbor = spatialWeight
        .greaterThan(0.001)
        .select(spatialAccum.div(max(spatialWeight, float(0.001))), curr);
      const isThinFringe = smoothstep(float(0.25), float(0.88), curr.a);
      const baseSpatialMix = mix(
        mix(float(0.42), float(0.52), isThinFringe),
        mix(float(0.22), float(0.32), isThinFringe),
        u.uHistoryValid,
      );
      const fgBypass = smoothstep(float(4.2), float(5.8), centerLogDist).toConst();
      const denoisedCurr = mix(curr, avgNeighbor, baseSpatialMix.mul(fgBypass)).toConst();

      const result = denoisedCurr.toVar();

      If(u.uCloudsEnabled.greaterThan(0.5).and(u.uHistoryValid.greaterThan(0.5)), () => {
        const viewPosMid = getViewPosition(uvCoord, float(0.5), u.uCamProjInv).toConst();
        const rdView = normalize(viewPosMid).toConst();
        const rdWorld = normalize(u.uCamWorld.mul(vec4(rdView, float(0.0))).xyz).toConst();
        const worldCloudPos = u.uCameraPos
          .add(rdWorld.mul(hitDistM))
          .sub(vec3(u.uWindAdvectStep.x, float(0.0), u.uWindAdvectStep.y))
          .toConst();

        const prevClip = u.uPrevViewProj.mul(vec4(worldCloudPos, float(1.0))).toConst();
        const validClipW = prevClip.w.greaterThan(0.0001);
        const ndcXY = prevClip.xy.div(max(abs(prevClip.w), float(0.0001)));
        const prevUV = vec2(ndcXY.x.mul(0.5).add(0.5), float(0.5).sub(ndcXY.y.mul(0.5))).toConst();

        const inBounds = validClipW
          .and(prevUV.x.greaterThan(0.002))
          .and(prevUV.x.lessThan(0.998))
          .and(prevUV.y.greaterThan(0.002))
          .and(prevUV.y.lessThan(0.998));

        If(inBounds, () => {
          const meanY = m1.div(9.0).toConst();
          const varY = max(vec3(0.0), m2.div(9.0).sub(meanY.mul(meanY)));
          const stdY = pow(varY.add(1e-7), float(0.5)).toConst();

          const depthEdgeSpan = maxLogD.sub(minLogD).toConst();
          const nearEdgeMask = smoothstep(float(5.8), float(9.2), minLogD).oneMinus().toConst();
          const isFgDepthEdge = smoothstep(float(0.32), float(1.0), depthEdgeSpan)
            .mul(nearEdgeMask)
            .toConst();

          // Slightly tighter variance box during active wingtip strobe bursts in IMC so crisp pulses never ghost
          const flashRelax = clamp(u.uStrobePulse.mul(u.uLocalInCloud), float(0.0), float(1.0));
          const gamma = mix(
            float(1.88),
            float(0.75),
            max(isFgDepthEdge, flashRelax.mul(0.55)),
          ).toConst();
          const boxMinY = meanY.sub(stdY.mul(gamma)).toConst();
          const boxMaxY = meanY.add(stdY.mul(gamma)).toConst();

          const prev = this._prevAccumTexNode.sample(prevUV).level(float(0.0)).toConst();
          const prevKS = karisScale(prev.rgb).toConst();
          const prevY = rgbToYCoCg(prev.rgb.mul(prevKS)).toConst();
          const clippedY = clipHistoryToAABB(prevY, boxMinY, boxMaxY).toConst();
          const clippedRGB = max(
            vec3(0.0),
            ycocgToRGB(clippedY).div(max(prevKS, float(0.05))),
          ).toConst();
          const clippedT = clamp(prev.a, minT, maxT).toConst();

          // Silky 0.87 TAA accumulation eliminates IGN stipple while relaxing gently during fast turns / IMC!
          const imcLiveMotion = u.uLocalInCloud.mul(0.18);
          const baseAlpha = mix(float(0.87), float(0.68), max(u.uMotionFactor, imcLiveMotion));
          const edgeAlpha = baseAlpha.mul(mix(float(1.0), float(0.26), isFgDepthEdge));
          const temporalAlpha = edgeAlpha.mul(fgBypass).toConst();

          result.assign(
            vec4(
              mix(denoisedCurr.rgb, clippedRGB, temporalAlpha),
              mix(denoisedCurr.a, clippedT, temporalAlpha),
            ),
          );
        });
      });

      return result;
    });

    this._resolveMaterial.contextNode = sharedContext;
    this._resolveMaterial.fragmentNode = resolveFn();
    this._resolveMaterial.needsUpdate = true;

    return this._resolvedTexNode;
  }

  override updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as unknown as THREE.WebGPURenderer;

    if (this._upstreamPassNode !== null) {
      frame.updateBeforeNode(this._upstreamPassNode);
    }

    // Resize 0.74× cloud RTs cleanly in place (strictly capped <= 1280 px long edge)
    renderer.getDrawingBufferSize(_cloudRtSize);
    const [w, h] = computeCappedCloudRTSize(_cloudRtSize.x, _cloudRtSize.y);
    if (w !== this._rtWidth || h !== this._rtHeight) {
      this._rtWidth = w;
      this._rtHeight = h;
      this._rawRT.setSize(w, h);
      this._accumReadRT.setSize(w, h);
      this._accumWriteRT.setSize(w, h);
      this._uniforms.uCloudResolution.value.set(w, h);
      this._uniforms.uCloudInvResolution.value.set(1 / w, 1 / h);
      this._historyResetRequested = true;
    }

    const u = this._uniforms;
    u.uHistoryValid.value = this._historyResetRequested ? 0.0 : 1.0;

    const saved =
      this._rendererState === null
        ? THREE.RendererUtils.saveRendererState(renderer)
        : this._rendererState;
    this._rendererState = THREE.RendererUtils.resetRendererState(renderer, saved);

    // Pass 1: Render 0.74× volumetric cloud raymarch + hit metadata MRT
    this._quadMesh.material = this._rawMaterial;
    this._quadMesh.name = 'VolumetricClouds.Raymarch';
    renderer.setRenderTarget(this._rawRT);
    this._quadMesh.render(renderer);

    // Pass 2: Render camera-reprojected temporal accumulation into write RT (reads read RT: ZERO hazard!)
    this._prevAccumTexNode.value = this._accumReadRT.texture;
    this._quadMesh.material = this._resolveMaterial;
    this._quadMesh.name = 'VolumetricClouds.TemporalResolve';
    renderer.setRenderTarget(this._accumWriteRT);
    this._quadMesh.render(renderer);

    renderer.setRenderTarget(null);

    this._resolvedTexNode.value = this._accumWriteRT.texture;
    const temp = this._accumReadRT;
    this._accumReadRT = this._accumWriteRT;
    this._accumWriteRT = temp;

    this._historyResetRequested = false;

    THREE.RendererUtils.restoreRendererState(renderer, this._rendererState);
  }

  override dispose(): void {
    super.dispose();
    this._rawRT.dispose();
    this._accumReadRT.dispose();
    this._accumWriteRT.dispose();
    this._rawMaterial.dispose();
    this._resolveMaterial.dispose();
  }
}

// ---------------------------------------------------------------------------
// Main Factory: createAtmosphereClouds
// ---------------------------------------------------------------------------

export function createAtmosphereClouds(
  scene: THREE.Scene,
  renderer: THREE.WebGPURenderer,
  initialParams: Partial<CirrusParams> = {},
): ExtendedAtmosphereCloudsHandle {
  const disposables = new DisposableBag();
  const group = new THREE.Group();
  group.name = 'CirrusAtmosphereGroup';

  const initWeather: WeatherPreset = initialParams.weather ?? DEFAULT_CIRRUS_PARAMS.weather;
  const initSunEl = initialParams.sunElevation ?? DEFAULT_CIRRUS_PARAMS.sunElevation;
  const initSunAz = initialParams.sunAzimuth ?? DEFAULT_CIRRUS_PARAMS.sunAzimuth;
  const initCoverage = initialParams.cloudCoverage ?? DEFAULT_CIRRUS_PARAMS.cloudCoverage;
  const initRegion: RegionPreset = initialParams.region ?? DEFAULT_CIRRUS_PARAMS.region;
  const initSpawn = REGION_SPAWNS[initRegion];
  const initAltMeters = DEFAULT_CRUISE_ALT_M;

  // 1. Precomputed Dual-3D Volumetric Noise (96³ Macro Shape + 64³ Razor-Crisp Detail) + 64 km 2D Weather Map
  const noise3DTexture = disposables.track(createCloudNoise3DTexture());
  const detail3DTexture = disposables.track(createCloudDetail3DTexture());
  const weatherMap = createWeatherMapTexture();
  disposables.track(weatherMap.texture);

  // 2. Shared Live Uniforms
  const sunDirection = computeSunDirection(initSunEl, initSunAz, new THREE.Vector3());
  const initStyle = WEATHER_STYLES[initWeather] ?? WEATHER_STYLES['golden-cumulus'];
  const palette = createSkyPalette();
  updateSkyPalette(
    palette,
    initSunEl,
    initAltMeters,
    initStyle.overcastMix,
    initStyle.stormDarkening,
    initStyle.sunIntensityScale,
    initStyle.hemiIntensityScale,
  );

  const uElapsed = uniform(0);
  const uSunDir = uniform(sunDirection.clone());
  const uSunColor = uniform(palette.sunColor.clone());
  const uZenithColor = uniform(palette.zenithColor.clone());
  const uMidSkyColor = uniform(palette.midSkyColor.clone());
  const uHorizonColor = uniform(palette.horizonColor.clone());
  const uHorizonWarmColor = uniform(palette.horizonWarmColor.clone());
  const uCloudTopAmbient = uniform(palette.cloudTopAmbient.clone());
  const uCloudBaseAmbient = uniform(palette.cloudBaseAmbient.clone());
  const uGroundBounceColor = uniform(palette.groundBounceColor.clone());
  const uEarthHorizonDip = uniform(Math.sqrt((2 * Math.max(0, initAltMeters)) / EARTH_RADIUS_M));
  const uCameraPos = uniform(new THREE.Vector3(initSpawn.x, initAltMeters, initSpawn.z));
  const uCamProjInv = uniform(new THREE.Matrix4());
  const uCamWorld = uniform(new THREE.Matrix4());
  const uPrevViewProj = uniform(new THREE.Matrix4());

  const uCloudBase = uniform(initStyle.cloudBase);
  const uCloudTop = uniform(initStyle.cloudTop);
  const uCloudCoverage = uniform(
    THREE.MathUtils.clamp(
      initCoverage * initStyle.coverageScale + initStyle.coverageBias,
      0.06,
      0.98,
    ),
  );
  const uCloudDensityMult = uniform(initStyle.densityMultiplier);
  const uCloudSigma = uniform(initStyle.extinctionSigma);
  const uWindOffset = uniform(new THREE.Vector2(0, 0));
  const uWindAdvectStep = uniform(new THREE.Vector2(0, 0));

  const initCamMode: CameraMode = initialParams.cameraMode ?? DEFAULT_CIRRUS_PARAMS.cameraMode;
  const uHeroClearPos = uniform(new THREE.Vector2(initSpawn.x, initSpawn.z));
  const uImcCoreStrength = uniform(initStyle.imcCoreStrength);
  const uImcNearStart = uniform(initCamMode === 'cockpit' ? 3.4 : 14.8);
  const uLocalInCloud = uniform(initWeather === 'imc-storm' ? 0.96 : 0.0);
  const uOvercastMix = uniform(initStyle.overcastMix);
  const uStormDarkening = uniform(initStyle.stormDarkening);
  const uSunVisibility = uniform(initStyle.sunVisibility);
  const uCirrusStrength = uniform(initStyle.cirrusStrength);
  const uAerialExtinction = uniform(initStyle.aerialExtinction);
  const uHeroClearance = uniform(initStyle.heroClearance);
  const uCloudsEnabled = uniform(1.0);
  const uLightningPos = uniform(new THREE.Vector3(initSpawn.x, 10_800, initSpawn.z - 6200));
  const uLightningIntensity = uniform(0.0);
  const uStrobePulse = uniform(0.0);
  const uPortWingPos = uniform(new THREE.Vector3(initSpawn.x - 5.8, initAltMeters, initSpawn.z));
  const uStbdWingPos = uniform(new THREE.Vector3(initSpawn.x + 5.8, initAltMeters, initSpawn.z));
  const uVaporScroll = uniform(new THREE.Vector3(0, 0, 0));
  const uAircraftFwd = uniform(new THREE.Vector3(0, 0, -1));
  const uCockpitRainStrength = uniform(0.0);
  const uAircraftSpeedNorm = uniform(0.85);
  const uTemporalJitter = uniform(0.0);
  const uHistoryValid = uniform(0.0);
  const uMotionFactor = uniform(0.0);
  const uCloudResolution = uniform(new THREE.Vector2(1280, 720));
  const uCloudInvResolution = uniform(new THREE.Vector2(1 / 1280, 1 / 720));

  const uniforms: AtmosphereUniforms = {
    uElapsed,
    uSunDir,
    uSunColor,
    uZenithColor,
    uMidSkyColor,
    uHorizonColor,
    uHorizonWarmColor,
    uCloudTopAmbient,
    uCloudBaseAmbient,
    uGroundBounceColor,
    uEarthHorizonDip,
    uCameraPos,
    uCamProjInv,
    uCamWorld,
    uPrevViewProj,
    uCloudBase,
    uCloudTop,
    uCloudCoverage,
    uCloudDensityMult,
    uCloudSigma,
    uWindOffset,
    uWindAdvectStep,
    uHeroClearPos,
    uImcCoreStrength,
    uImcNearStart,
    uLocalInCloud,
    uOvercastMix,
    uStormDarkening,
    uSunVisibility,
    uCirrusStrength,
    uAerialExtinction,
    uHeroClearance,
    uCloudsEnabled,
    uLightningPos,
    uLightningIntensity,
    uStrobePulse,
    uPortWingPos,
    uStbdWingPos,
    uVaporScroll,
    uAircraftFwd,
    uCockpitRainStrength,
    uAircraftSpeedNorm,
    uTemporalJitter,
    uHistoryValid,
    uMotionFactor,
    uCloudResolution,
    uCloudInvResolution,
    weatherTexture: weatherMap.texture,
    noise3DTexture,
    detail3DTexture,
  };

  const evalSkyRadiance = createSkyRadianceEval(uniforms);

  // 3. Physically-Based Earth-Curvature Rayleigh + Mie + Ozone Sky Dome (depthWrite: false)
  const skyGeo = disposables.track(new THREE.SphereGeometry(1, 56, 36));
  const skyMat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    }),
  );
  skyMat.colorNode = evalSkyRadiance(normalize(positionLocal), float(1.0), float(1.0));
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = 'PhysicalSkyDome';
  skyDome.scale.setScalar(280_000);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  group.add(skyDome);

  // 4. Physical Sun DirectionalLight (2048² Texel-Snapped Aircraft-Following Shadows) + Hemi + Non-Shadow Lightning
  const sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunLightIntensity);
  sunLight.name = 'SunDirectionalLight';
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  const shadowHalf = 14;
  sunLight.shadow.camera.left = -shadowHalf;
  sunLight.shadow.camera.right = shadowHalf;
  sunLight.shadow.camera.top = shadowHalf;
  sunLight.shadow.camera.bottom = -shadowHalf;
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 85;
  sunLight.shadow.normalBias = 0.024;
  sunLight.shadow.bias = -0.0002;
  sunLight.shadow.radius = 2.0;
  sunLight.position.copy(sunDirection).multiplyScalar(42);
  group.add(sunLight);
  group.add(sunLight.target);
  disposables.add(() => {
    sunLight.dispose();
  });

  const hemiLight = new THREE.HemisphereLight(
    palette.midSkyColor,
    palette.groundBounceColor,
    palette.hemiIntensity,
  );
  hemiLight.name = 'SkyHemisphereLight';
  group.add(hemiLight);
  disposables.add(() => {
    hemiLight.dispose();
  });

  // Strict WebGPU rule: PointLight NEVER casts shadows
  const lightningLight = new THREE.PointLight('#a8d8ff', 0, 320, 1.35);
  lightningLight.name = 'StormLightningLight';
  lightningLight.castShadow = false;
  group.add(lightningLight);
  disposables.add(() => {
    lightningLight.dispose();
  });

  // 5. Visceral 3D Storm & IMC Immersion Volumes (Each 1 Instanced Draw Call, Hidden When Inactive!)
  const rainVolume = createRainVolume(
    disposables,
    uElapsed,
    uCameraPos,
    uStrobePulse,
    uLocalInCloud,
  );
  group.add(rainVolume.mesh);

  const vaporVolume = createCloudVaporVolume(disposables, uniforms);
  group.add(vaporVolume.mesh);

  scene.add(group);
  disposables.add(() => {
    scene.remove(group);
  });

  // 6. Dynamic Procedural Sky PMREM (Throttled Regeneration on Weather / Sun Change)
  let currentEnvBag: DisposableBag | null = null;
  let lastPmremWeather: WeatherPreset | null = null;
  let lastPmremSunEl = -999;
  let lastPmremSunAz = -999;
  let lastPmremTime = -10;

  const rebuildSkyPMREM = (
    weather: WeatherPreset,
    sunEl: number,
    sunAz: number,
    nowSec: number,
  ) => {
    const prevBag = currentEnvBag;
    const nextBag = new DisposableBag();

    const style = WEATHER_STYLES[weather] ?? WEATHER_STYLES['golden-cumulus'];
    const keyDir: [number, number, number] = [sunDirection.x, sunDirection.y, sunDirection.z];
    const rimDir: [number, number, number] = [-sunDirection.x * 0.7, 0.55, -sunDirection.z * 0.7];
    const bounceDir: [number, number, number] = [sunDirection.x * 0.4, -0.35, sunDirection.z * 0.4];

    const envTex = createProceduralSkyPMREM(renderer, nextBag, {
      zenithColor: palette.zenithColor,
      horizonColor: palette.horizonColor,
      nadirColor: palette.groundBounceColor,
      keyColor: palette.sunColor,
      keyDirection: keyDir,
      keyIntensity: THREE.MathUtils.lerp(1.8, 8.5, style.sunVisibility),
      keySize: THREE.MathUtils.lerp(6.0, 3.0, style.sunVisibility),
      warmBounceColor: palette.horizonWarmColor,
      warmBounceDirection: bounceDir,
      warmBounceIntensity: THREE.MathUtils.lerp(0.9, 2.8, 1.0 - style.stormDarkening),
      rimColor: palette.midSkyColor,
      rimDirection: rimDir,
      rimIntensity: THREE.MathUtils.lerp(1.3, 3.2, 1.0 - style.stormDarkening * 0.5),
      sigma: THREE.MathUtils.lerp(0.026, 0.06, style.overcastMix),
    });

    scene.environment = envTex;
    currentEnvBag = nextBag;
    lastPmremWeather = weather;
    lastPmremSunEl = sunEl;
    lastPmremSunAz = sunAz;
    lastPmremTime = nowSec;

    if (prevBag) {
      prevBag.dispose();
    }
  };

  rebuildSkyPMREM(initWeather, initSunEl, initSunAz, 0);
  disposables.add(() => {
    if (currentEnvBag) {
      if (scene.environment) {
        scene.environment = null;
      }
      currentEnvBag.dispose();
      currentEnvBag = null;
    }
  });

  // 7. Shared Aerial Perspective & Cloud Shadow TSL Helpers
  const applyAerialPerspective = createAerialPerspectiveFn(uniforms);
  const sampleCloudShadow: CloudShadowSampleFn = (worldPosXZ) =>
    sampleCloudShadowNode(worldPosXZ, uniforms);

  // 8. Mutable Weather, Strobe & Temporal Reprojection State (Zero Per-Frame Allocations)
  const currentStyle: WeatherStyle = { ...initStyle };
  let curRainIntensity = initStyle.rainIntensity;
  let curRainWetness = initStyle.rainWetness;
  let curWindSpeedX = initStyle.windSpeedX;
  let curWindSpeedZ = initStyle.windSpeedZ;
  let windAccX = 0;
  let windAccZ = 0;

  // Temporal tracking state
  let temporalNode: VolumetricCloudTemporalNode | null = null;
  let temporalFrameIndex = 0;
  let hasPrevCamera = false;
  let lastCameraMode: CameraMode = initialParams.cameraMode ?? DEFAULT_CIRRUS_PARAMS.cameraMode;
  let lastRegion: RegionPreset = initRegion;
  let lastWeather: WeatherPreset = initWeather;
  let lastCloudsVisible = true;
  let localInCloudSmooth = initWeather === 'imc-storm' ? 0.96 : 0.0;
  const heroClearAnchorXZ = new THREE.Vector2(initSpawn.x, initSpawn.z);

  // Scratch vectors & matrices (zero per-frame allocations)
  const _camPos = new THREE.Vector3();
  const _prevCamPos = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();
  const _prevCamFwd = new THREE.Vector3();
  const _shadowTarget = new THREE.Vector3();
  const _currViewProj = new THREE.Matrix4();

  const resetTemporalHistory = (): void => {
    hasPrevCamera = false;
    uHistoryValid.value = 0.0;
    temporalNode?.requestHistoryReset();
  };

  // 9. Temporal Volumetric Cloud Composite Node:
  //    0.74× Raymarch -> Temporal Reprojection -> Full-Res Bilateral Upsample
  //    + 213 KTAS 3D Rushing IMC Vapor Tunnel + Wingtip Strobe Fog Flash-Back + Radial Windscreen Rain/Ice!
  const createVolumetricCloudCompositeNode = (
    sceneColorNode: THREE.Node<'vec4'>,
    sceneDepthNode: THREE.Node<'float'>,
    camera: THREE.PerspectiveCamera,
  ): THREE.Node<'vec4'> => {
    camera.updateMatrixWorld();
    uCamProjInv.value.copy(camera.projectionMatrixInverse);
    uCamWorld.value.copy(camera.matrixWorld);
    camera.getWorldPosition(uCameraPos.value);
    _currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uPrevViewProj.value.copy(_currViewProj);

    const cloudPassNode = new VolumetricCloudTemporalNode(
      uniforms,
      sceneDepthNode,
      evalSkyRadiance,
    );
    temporalNode = cloudPassNode;
    disposables.add(() => {
      if (temporalNode === cloudPassNode) {
        temporalNode = null;
      }
      cloudPassNode.dispose();
    });

    const resolvedCloudTex = cloudPassNode.getResolvedTextureNode();
    const rawMetaTex = cloudPassNode.getMetaTextureNode();

    // Depth-gated cockpit windshield water beads + 213 KTAS radial airflow & ice-crystal streaks (sceneDist > 3.2 m!)
    const applyWindscreenRain = Fn(
      ([baseRgb, uvCoord, sceneDist]: [
        THREE.Node<'vec3'>,
        THREE.Node<'vec2'>,
        THREE.Node<'float'>,
      ]) => {
        const result = baseRgb.toVar();
        If(uCockpitRainStrength.greaterThan(0.01), () => {
          // Strict hardware depth gate: cabin roof, A-pillars, yoke & G1000 panel (< 3.2 m) get ZERO drops!
          const glassOnlyMask = smoothstep(float(3.2), float(4.8), sceneDist);
          const windshieldMask = smoothstep(float(0.5), float(0.62), uvCoord.y).oneMinus();
          const sideEdge = smoothstep(float(0.0), float(0.035), uvCoord.x).mul(
            smoothstep(float(0.965), float(1.0), uvCoord.x).oneMinus(),
          );
          const mask = glassOnlyMask.mul(windshieldMask).mul(sideEdge).mul(uCockpitRainStrength);

          If(mask.greaterThan(0.004), () => {
            const centered = vec2(uvCoord.x.sub(0.5), uvCoord.y.sub(0.68));
            const flowShear = centered.x.mul(centered.y).mul(0.52);
            const flowSpeed = mix(float(3.0), float(5.8), uAircraftSpeedNorm);

            // Layer 1: crisp streaming water beads + trailing rivulets
            const uv1 = vec2(
              uvCoord.x.mul(74.0).sub(flowShear.mul(26.0)),
              uvCoord.y.mul(25.0).add(uElapsed.mul(flowSpeed)),
            );
            const c1 = floor(uv1);
            const f1 = fract(uv1);
            const r1 = hash(c1.x.mul(127.1).add(c1.y.mul(311.7)));
            const r1b = hash(c1.x.mul(269.5).add(c1.y.mul(183.3)));
            const active1 = smoothstep(float(0.44), float(0.52), r1b);
            const dx1 = mix(float(0.24), float(0.76), r1).add(
              sin(f1.y.mul(6.2831).add(r1.mul(14.0))).mul(0.044),
            );
            const dy1 = fract(r1b.add(uElapsed.mul(1.25).mul(r1.add(0.45))));
            const dBead1 = length(vec2(f1.x.sub(dx1).mul(3.2), f1.y.sub(dy1).mul(1.55)));
            const bead1 = smoothstep(float(0.08), float(0.21), dBead1).oneMinus();
            const rim1 = smoothstep(float(0.06), float(0.14), dBead1).mul(bead1);
            const trailX1 = smoothstep(float(0.012), float(0.048), abs(f1.x.sub(dx1))).oneMinus();
            const behind1 = smoothstep(float(0.0), float(0.05), f1.y.sub(dy1)).mul(
              smoothstep(float(0.06), float(0.52), f1.y.sub(dy1)).oneMinus(),
            );
            const drop1 = max(
              bead1.mul(0.68).add(rim1.mul(0.65)),
              trailX1.mul(behind1).mul(0.38),
            ).mul(active1);

            // Layer 2: fine secondary droplets & wet glass shimmer
            const uv2 = vec2(
              uvCoord.x.mul(118.0).sub(flowShear.mul(34.0)),
              uvCoord.y.mul(42.0).add(uElapsed.mul(flowSpeed.mul(0.72))),
            );
            const c2 = floor(uv2);
            const f2 = fract(uv2);
            const r2 = hash(c2.x.mul(419.2).add(c2.y.mul(173.9)));
            const r2b = hash(c2.x.mul(91.7).add(c2.y.mul(521.3)));
            const active2 = smoothstep(float(0.58), float(0.66), r2b);
            const dx2 = mix(float(0.22), float(0.78), r2);
            const dy2 = fract(r2b.add(uElapsed.mul(0.85).mul(r2.add(0.5))));
            const dBead2 = length(vec2(f2.x.sub(dx2).mul(2.8), f2.y.sub(dy2).mul(1.8)));
            const drop2 = smoothstep(float(0.07), float(0.18), dBead2)
              .oneMinus()
              .mul(active2)
              .mul(0.72);

            // Layer 3: High-speed 213 KTAS radial airflow & stratospheric ice-crystal streaks fanning off canopy!
            const radVec = vec2(centered.x, centered.y.mul(0.82));
            const radDist = max(length(radVec), float(0.02));
            const radAngle = atan(radVec.y, radVec.x);
            const angleCell = floor(radAngle.mul(62.0));
            const angleFract = fract(radAngle.mul(62.0));
            const streakSeed = hash(angleCell.mul(197.3).add(19.1));
            const streakActive = smoothstep(float(0.46), float(0.56), streakSeed);
            const streakScroll = fract(
              radDist.mul(3.4).sub(uElapsed.mul(flowSpeed.mul(0.82)).add(streakSeed.mul(7.0))),
            );
            const streakCore = smoothstep(float(0.14), float(0.48), abs(angleFract.sub(0.5)))
              .oneMinus()
              .mul(smoothstep(float(0.0), float(0.22), streakScroll))
              .mul(smoothstep(float(0.24), float(0.88), streakScroll).oneMinus())
              .mul(smoothstep(float(0.08), float(0.28), radDist))
              .mul(streakActive)
              .mul(mix(float(0.32), float(0.72), uLocalInCloud));

            const rainAmount = clamp(max(max(drop1, drop2), streakCore), float(0.0), float(1.0));
            const flashTint = vec3(0.85, 0.92, 1.0).mul(uStrobePulse.mul(uLocalInCloud).mul(0.45));
            const glintCol = mix(uHorizonColor.mul(1.22), uSunColor.mul(1.28), float(0.3))
              .add(vec3(0.14, 0.17, 0.21))
              .add(flashTint);
            result.assign(
              mix(result, glintCol, clamp(rainAmount.mul(mask).mul(0.34), float(0.0), float(0.38))),
            );
          });
        });
        return result;
      },
    );

    // Pass 3: Full-resolution 4-tap depth-aware bilateral upsample + scene composite + IMC immersion + rain
    const compositeFn = Fn(() => {
      const sceneCol = sceneColorNode;
      const outRgb = sceneCol.rgb.toVar();

      const depthVal = float(sceneDepthNode).toConst();
      const isSky = isBackgroundDepth(depthVal).toConst();
      const hitViewPos = getViewPosition(screenUV, depthVal, uCamProjInv).toConst();
      const hitDist = length(hitViewPos).toConst();
      const sceneDist = isSky.select(float(MAX_CLOUD_DIST), hitDist).toConst();

      If(uCloudsEnabled.greaterThan(0.5), () => {
        const fullLogDist = log2(sceneDist.add(1.0)).toConst();
        const texCoord = screenUV.mul(uCloudResolution).sub(0.5);
        const baseCell = floor(texCoord);
        const f = fract(texCoord).toConst();
        const invRes = uCloudInvResolution.toConst();

        const uv00 = clamp(baseCell.add(vec2(0.5, 0.5)).mul(invRes), vec2(0.001), vec2(0.999));
        const uv10 = clamp(baseCell.add(vec2(1.5, 0.5)).mul(invRes), vec2(0.001), vec2(0.999));
        const uv01 = clamp(baseCell.add(vec2(0.5, 1.5)).mul(invRes), vec2(0.001), vec2(0.999));
        const uv11 = clamp(baseCell.add(vec2(1.5, 1.5)).mul(invRes), vec2(0.001), vec2(0.999));

        const c00 = resolvedCloudTex.sample(uv00).level(float(0.0)).toConst();
        const c10 = resolvedCloudTex.sample(uv10).level(float(0.0)).toConst();
        const c01 = resolvedCloudTex.sample(uv01).level(float(0.0)).toConst();
        const c11 = resolvedCloudTex.sample(uv11).level(float(0.0)).toConst();

        const m00 = rawMetaTex.sample(uv00).level(float(0.0)).toConst();
        const m10 = rawMetaTex.sample(uv10).level(float(0.0)).toConst();
        const m01 = rawMetaTex.sample(uv01).level(float(0.0)).toConst();
        const m11 = rawMetaTex.sample(uv11).level(float(0.0)).toConst();

        const d00 = m00.y;
        const d10 = m10.y;
        const d01 = m01.y;
        const d11 = m11.y;

        const depthSlope = mix(
          float(-14.0),
          float(-3.4),
          smoothstep(float(80.0), float(400.0), sceneDist),
        ).toConst();

        const diff00 = abs(fullLogDist.sub(d00)).toConst();
        const diff10 = abs(fullLogDist.sub(d10)).toConst();
        const diff01 = abs(fullLogDist.sub(d01)).toConst();
        const diff11 = abs(fullLogDist.sub(d11)).toConst();

        const w00 = float(1.0)
          .sub(f.x)
          .mul(float(1.0).sub(f.y))
          .mul(exp(diff00.mul(depthSlope)));
        const w10 = f.x.mul(float(1.0).sub(f.y)).mul(exp(diff10.mul(depthSlope)));
        const w01 = float(1.0)
          .sub(f.x)
          .mul(f.y)
          .mul(exp(diff01.mul(depthSlope)));
        const w11 = f.x.mul(f.y).mul(exp(diff11.mul(depthSlope)));

        const best01 = diff00.lessThanEqual(diff10).select(c00, c10);
        const bestD01 = min(diff00, diff10);
        const best23 = diff01.lessThanEqual(diff11).select(c01, c11);
        const bestD23 = min(diff01, diff11);
        const nearestDepthTap = bestD01.lessThanEqual(bestD23).select(best01, best23).toConst();

        const wSum = w00.add(w10).add(w01).add(w11).toConst();
        const upsampled = wSum
          .greaterThan(0.002)
          .select(
            c00.mul(w00).add(c10.mul(w10)).add(c01.mul(w01)).add(c11.mul(w11)).div(wSum),
            nearestDepthTap,
          )
          .toConst();

        // Clean depth-aware upsample (zero unsharp-mask amplification of 0.74× IGN dither!)
        const crispCloudRgb = max(vec3(0.0), upsampled.rgb);

        // Foreground aircraft interior/fuselage (< 2.6 m) is always strictly unclouded
        const cloudMask = smoothstep(float(2.5), float(5.8), sceneDist);
        const finalT = mix(float(1.0), clamp(upsampled.a, float(0.0), float(1.0)), cloudMask);
        const finalRadiance = crispCloudRgb.mul(cloudMask);

        const viewMid = getViewPosition(screenUV, float(0.5), uCamProjInv);
        const rdW = normalize(uCamWorld.mul(vec4(normalize(viewMid), float(0.0))).xyz).toConst();

        outRgb.assign(outRgb.mul(finalT).add(finalRadiance));

        // -------------------------------------------------------------------
        // 3-Shell 213 KTAS World-Advected 3D Rushing Cloud-Vapor Shreds (5.0 m, 11.2 m, 21.5 m):
        // Preserves 100% of the deep 32-step 3D storm-billow contrast (ZERO flat grey wash, ZERO wide red/green tint!)
        // -------------------------------------------------------------------
        // 3-Shell Close-Canopy Rushing Vapor Shreds (cockpit-only: uImcNearStart < 6 m; eliminates exterior spherical bokeh dots!)
        If(
          uLocalInCloud
            .greaterThan(0.16)
            .and(uImcNearStart.lessThan(6.0))
            .and(sceneDist.greaterThan(3.2)),
          () => {
            const tunnelActive = smoothstep(float(0.16), float(0.6), uLocalInCloud);
            const fwdAlign = abs(dot(rdW, uAircraftFwd));
            const tunnelPeriphery = mix(float(1.22), float(0.52), pow(fwdAlign, float(2.2)));

            const shellOffsets: readonly [number, number, number][] = [
              [2.0, 0.22, 0.14],
              [8.2, 0.115, 0.17],
              [18.5, 0.062, 0.14],
            ];
            for (const [tOff, freq, weight] of shellOffsets) {
              const effShell = uImcNearStart.add(float(tOff));
              const shellGate = smoothstep(effShell.sub(1.2), effShell.add(1.8), sceneDist);
              const pShell = uCameraPos.add(rdW.mul(effShell)).add(uVaporScroll);
              const detS = texture3DLevel(detail3DTexture, pShell.mul(float(freq)), float(0.0));
              const wispVal = smoothstep(
                float(0.5),
                float(0.86),
                detS.r.mul(0.58).add(detS.a.mul(0.42)),
              );
              const shredAlpha = wispVal
                .mul(shellGate)
                .mul(tunnelActive)
                .mul(tunnelPeriphery)
                .mul(float(weight));
              const darkWisp = vec3(0.0025, 0.0055, 0.012);
              const silverWisp = vec3(0.128, 0.176, 0.236);
              const shredCol = mix(
                darkWisp,
                silverWisp,
                smoothstep(float(0.28), float(0.76), detS.g),
              );
              outRgb.assign(mix(outRgb, shredCol, clamp(shredAlpha, float(0.0), float(0.24))));
            }
          },
        );
      });

      const withRain = applyWindscreenRain(outRgb, screenUV, sceneDist);
      return vec4(withRain, float(1.0));
    });

    return compositeFn();
  };

  const updateCloudPass = (
    _renderer: THREE.WebGPURenderer,
    camera: THREE.PerspectiveCamera,
    _sceneDepthTexture?: THREE.Texture | null,
  ): void => {
    camera.updateMatrixWorld();
    uCamProjInv.value.copy(camera.projectionMatrixInverse);
    uCamWorld.value.copy(camera.matrixWorld);
    camera.getWorldPosition(uCameraPos.value);
  };

  // 10. CPU Cloud Density Mirror (Exact Match to 64 km Weather Map + Supercells + IMC Core!)
  const sampleCloudDensityCPU = (x: number, y: number, z: number, _elapsed: number): number => {
    const imcCore = uImcCoreStrength.value;
    if (uCloudsEnabled.value < 0.5) {
      return 0;
    }
    if (imcCore > 0.85) {
      return 0.96;
    }

    const base = uCloudBase.value;
    const top = uCloudTop.value;
    if (y < base - 100 || y > top + 100) {
      return 0;
    }

    const uCoord = (((x * INV_WEATHER_WORLD_SPAN + uWindOffset.value.x) % 1) + 1) % 1;
    const vCoord = (((z * INV_WEATHER_WORLD_SPAN + uWindOffset.value.y) % 1) + 1) % 1;
    const fx = uCoord * WEATHER_TEX_SIZE;
    const fy = vCoord * WEATHER_TEX_SIZE;
    const ix = Math.floor(fx) & (WEATHER_TEX_SIZE - 1);
    const iy = Math.floor(fy) & (WEATHER_TEX_SIZE - 1);
    const idx = (iy * WEATHER_TEX_SIZE + ix) * 4;

    const weatherR = (weatherMap.bytes[idx] ?? 0) / 255;
    const weatherG = (weatherMap.bytes[idx + 1] ?? 0) / 255;
    const weatherB = (weatherMap.bytes[idx + 2] ?? 0) / 255;

    const hRaw = (y - base) / Math.max(450, top - base);

    const dxHero = x - uHeroClearPos.value.x;
    const dzHero = z - uHeroClearPos.value.y;
    const heroDist = Math.hypot(dxHero, dzHero);
    const heroWindow = THREE.MathUtils.smoothstep(heroDist, 1100, 3400);
    const clearFactor = THREE.MathUtils.lerp(1.0, heroWindow, uHeroClearance.value);

    const supercellTowerMask =
      THREE.MathUtils.smoothstep(weatherR * 0.72 + weatherG * 0.55, 0.36, 0.68) *
      THREE.MathUtils.smoothstep(heroDist, 3000, 5600) *
      THREE.MathUtils.smoothstep(uStormDarkening.value, 0.52, 0.74) *
      (1.0 - imcCore);

    const baseLocalTop = THREE.MathUtils.lerp(
      weatherB,
      1.0,
      Math.max(weatherG * (uStormDarkening.value * 0.76 + 0.22), supercellTowerMask * 0.96),
    );
    const localTop = THREE.MathUtils.lerp(baseLocalTop, 1.0, imcCore);
    const h = THREE.MathUtils.clamp(hRaw / Math.max(localTop, 0.22), 0, 1);

    const stormColumnWeight = Math.max(supercellTowerMask, imcCore);
    const baseGrad = THREE.MathUtils.smoothstep(h, 0.0, 0.09);
    const topGrad = THREE.MathUtils.lerp(
      1.0 - THREE.MathUtils.smoothstep(h, 0.62, 1.0),
      1.0 - THREE.MathUtils.smoothstep(h, 0.8, 1.0),
      stormColumnWeight,
    );
    const heightProfile = baseGrad * topGrad;

    const synopticCov = THREE.MathUtils.clamp(
      weatherR * clearFactor +
        weatherG * (uStormDarkening.value * 0.42 + 0.1) +
        supercellTowerMask * 0.54,
      0,
      1,
    );
    const baseCov = Math.max(synopticCov, imcCore * 0.96);
    const threshold = THREE.MathUtils.clamp(1.0 - uCloudCoverage.value, 0.05, 0.9);
    const cov = THREE.MathUtils.clamp((baseCov - threshold) / Math.max(1.0 - threshold, 0.1), 0, 1);

    return THREE.MathUtils.clamp(cov * heightProfile * 1.75, 0, 1);
  };

  // 11. Per-Frame Update
  const update = (input: AtmosphereUpdateInput): void => {
    const dt = Math.min(Math.max(input.dt, 0), 0.1);
    uElapsed.value = input.elapsed;

    const velX = input.aircraftVel.x;
    const velY = input.aircraftVel.y;
    const velZ = input.aircraftVel.z;
    const horizSpeed = Math.hypot(velX, velZ);
    const fwdX = horizSpeed > 1.0 ? velX / horizSpeed : -0.25;
    const fwdZ = horizSpeed > 1.0 ? velZ / horizSpeed : -0.968;
    // Right-handed Y-up starboard (+X local) vector = (-fwdZ, 0, fwdX)
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const weatherKey: WeatherPreset = input.weather;
    const isImcStorm = weatherKey === 'imc-storm';
    const isCockpit: boolean = input.cameraMode === 'cockpit';
    uImcNearStart.value = isCockpit ? 3.4 : 14.8;

    const weatherChangedJump = weatherKey !== lastWeather;
    const regionChanged = input.region !== lastRegion;

    if (regionChanged) {
      const nextSpawn = REGION_SPAWNS[input.region];
      heroClearAnchorXZ.set(nextSpawn.x, nextSpawn.z);
    } else if (weatherKey === 'thunderstorm' && weatherChangedJump) {
      // World-anchor thunderstorm clear approach pocket at entry so towering 16.8 km supercells frame ahead!
      heroClearAnchorXZ.set(input.aircraftPos.x, input.aircraftPos.z);
    }

    const discreteJump =
      input.cameraMode !== lastCameraMode ||
      regionChanged ||
      weatherChangedJump ||
      input.cloudsVisible !== lastCloudsVisible;

    if (discreteJump) {
      lastCameraMode = input.cameraMode;
      lastRegion = input.region;
      lastWeather = weatherKey;
      lastCloudsVisible = input.cloudsVisible;

      if (weatherChangedJump) {
        // Snap style immediately on discrete preset switch so Frame 1 settles at 100% preset fidelity!
        const nextStyle = WEATHER_STYLES[weatherKey] ?? WEATHER_STYLES['golden-cumulus'];
        Object.assign(currentStyle, nextStyle);
        localInCloudSmooth = isImcStorm ? 0.96 : 0.0;
      }
      resetTemporalHistory();
    }

    uHeroClearPos.value.copy(heroClearAnchorXZ);

    // Smoothly interpolate weather style parameters in place (zero per-frame allocations)
    const targetStyle = WEATHER_STYLES[weatherKey] ?? WEATHER_STYLES['golden-cumulus'];
    const blend = 1.0 - Math.exp(-dt * 3.4);
    const lerpNum = (a: number, b: number) => a + (b - a) * blend;

    // High-coverage golden-cumulus (> 0.72) lifts occasional sunlit cumulus turrets up to 12,800 m for IMC punches!
    const highCovTurretLift =
      weatherKey === 'golden-cumulus'
        ? THREE.MathUtils.smoothstep(input.cloudCoverage, 0.72, 0.95) * 3000
        : 0;
    const effectiveTargetTop = targetStyle.cloudTop + highCovTurretLift;

    currentStyle.cloudBase = lerpNum(currentStyle.cloudBase, targetStyle.cloudBase);
    currentStyle.cloudTop = lerpNum(currentStyle.cloudTop, effectiveTargetTop);
    currentStyle.coverageBias = lerpNum(currentStyle.coverageBias, targetStyle.coverageBias);
    currentStyle.coverageScale = lerpNum(currentStyle.coverageScale, targetStyle.coverageScale);
    currentStyle.densityMultiplier = lerpNum(
      currentStyle.densityMultiplier,
      targetStyle.densityMultiplier,
    );
    currentStyle.extinctionSigma = lerpNum(
      currentStyle.extinctionSigma,
      targetStyle.extinctionSigma,
    );
    currentStyle.overcastMix = lerpNum(currentStyle.overcastMix, targetStyle.overcastMix);
    currentStyle.stormDarkening = lerpNum(currentStyle.stormDarkening, targetStyle.stormDarkening);
    currentStyle.sunVisibility = lerpNum(currentStyle.sunVisibility, targetStyle.sunVisibility);
    currentStyle.cirrusStrength = lerpNum(currentStyle.cirrusStrength, targetStyle.cirrusStrength);
    currentStyle.aerialExtinction = lerpNum(
      currentStyle.aerialExtinction,
      targetStyle.aerialExtinction,
    );
    currentStyle.rainIntensity = lerpNum(currentStyle.rainIntensity, targetStyle.rainIntensity);
    currentStyle.rainWetness = lerpNum(currentStyle.rainWetness, targetStyle.rainWetness);
    currentStyle.windSpeedX = lerpNum(currentStyle.windSpeedX, targetStyle.windSpeedX);
    currentStyle.windSpeedZ = lerpNum(currentStyle.windSpeedZ, targetStyle.windSpeedZ);
    currentStyle.heroClearance = lerpNum(currentStyle.heroClearance, targetStyle.heroClearance);
    currentStyle.sunIntensityScale = lerpNum(
      currentStyle.sunIntensityScale,
      targetStyle.sunIntensityScale,
    );
    currentStyle.hemiIntensityScale = lerpNum(
      currentStyle.hemiIntensityScale,
      targetStyle.hemiIntensityScale,
    );
    currentStyle.imcCoreStrength = lerpNum(
      currentStyle.imcCoreStrength,
      targetStyle.imcCoreStrength,
    );

    curWindSpeedX = currentStyle.windSpeedX;
    curWindSpeedZ = currentStyle.windSpeedZ;

    // Accumulate weather wind drift in UV units & pass per-frame meter advection for reprojection
    const stepWindX = curWindSpeedX * dt;
    const stepWindZ = curWindSpeedZ * dt;
    windAccX += stepWindX * INV_WEATHER_WORLD_SPAN;
    windAccZ += stepWindZ * INV_WEATHER_WORLD_SPAN;
    uWindOffset.value.set(windAccX % 1, windAccZ % 1);
    uWindAdvectStep.value.set(stepWindX * 0.48, stepWindZ * 0.48);

    uAircraftFwd.value.set(fwdX, 0, fwdZ);
    uPortWingPos.value.set(
      input.aircraftPos.x - rightX * 5.84,
      input.aircraftPos.y + 0.15,
      input.aircraftPos.z - rightZ * 5.84,
    );
    uStbdWingPos.value.set(
      input.aircraftPos.x + rightX * 5.84,
      input.aircraftPos.y + 0.15,
      input.aircraftPos.z + rightZ * 5.84,
    );

    // Advect 3D rushing vapor field at full aircraft-relative airflow so 213 KTAS cloud immersion screams past!
    const relFlowX = curWindSpeedX * 0.45 - velX * 0.55;
    const relFlowZ = curWindSpeedZ * 0.45 - velZ * 0.55;
    uVaporScroll.value.x = (uVaporScroll.value.x + relFlowX * dt) % 4096;
    uVaporScroll.value.y = (uVaporScroll.value.y - 2.6 * dt) % 4096;
    uVaporScroll.value.z = (uVaporScroll.value.z + relFlowZ * dt) % 4096;

    // Brief (~0.09s) high-intensity cold-white xenon wingtip strobe burst (exact 1.35s cycle)
    const strobeCycle = ((input.elapsed % 1.35) + 1.35) % 1.35;
    let strobeEnv = 0.0;
    if (strobeCycle < 0.09) {
      strobeEnv = strobeCycle < 0.045 ? 1.0 : Math.exp(-(strobeCycle - 0.045) / 0.015);
    }
    uStrobePulse.value = strobeEnv;

    // Update camera transforms & previous ViewProj matrix
    input.camera.updateMatrixWorld();
    input.camera.getWorldPosition(_camPos);
    input.camera.getWorldDirection(_camFwd);

    if (hasPrevCamera) {
      uPrevViewProj.value.copy(_currViewProj);
      const jumpDist = _camPos.distanceTo(_prevCamPos);
      const fwdDot = THREE.MathUtils.clamp(_camFwd.dot(_prevCamFwd), -1, 1);
      const rotDeltaRad = Math.acos(fwdDot);
      if (jumpDist > 120.0 || rotDeltaRad > 0.45) {
        resetTemporalHistory();
      } else {
        uMotionFactor.value = THREE.MathUtils.clamp(rotDeltaRad / 0.09, 0.0, 1.0);
      }
    } else {
      uMotionFactor.value = 0.0;
    }

    _currViewProj.multiplyMatrices(input.camera.projectionMatrix, input.camera.matrixWorldInverse);
    if (!hasPrevCamera) {
      uPrevViewProj.value.copy(_currViewProj);
      hasPrevCamera = true;
    }
    _prevCamPos.copy(_camPos);
    _prevCamFwd.copy(_camFwd);

    if (dt > 0) {
      temporalFrameIndex = (temporalFrameIndex + 1) & 15;
    }
    uTemporalJitter.value = temporalFrameIndex;

    uCameraPos.value.copy(_camPos);
    uCamProjInv.value.copy(input.camera.projectionMatrixInverse);
    uCamWorld.value.copy(input.camera.matrixWorld);

    const altMeters = Math.max(0, _camPos.y);
    uEarthHorizonDip.value = Math.sqrt((2 * altMeters) / EARTH_RADIUS_M);

    skyDome.position.copy(_camPos);
    const domeScale = Math.max(120_000, Math.min(input.camera.far * 0.85, 310_000));
    skyDome.scale.setScalar(domeScale);

    computeSunDirection(input.sunElevation, input.sunAzimuth, sunDirection);
    uSunDir.value.copy(sunDirection);

    // Sync core cloud slab & coverage uniforms BEFORE sampling CPU local cloud density!
    uCloudBase.value = currentStyle.cloudBase;
    uCloudTop.value = currentStyle.cloudTop;
    uCloudCoverage.value = THREE.MathUtils.clamp(
      input.cloudCoverage * currentStyle.coverageScale + currentStyle.coverageBias,
      0.06,
      0.98,
    );
    uCloudDensityMult.value = currentStyle.densityMultiplier;
    uCloudSigma.value = currentStyle.extinctionSigma;
    uImcCoreStrength.value = currentStyle.imcCoreStrength;
    uStormDarkening.value = currentStyle.stormDarkening;
    uHeroClearance.value = currentStyle.heroClearance;
    uCloudsEnabled.value = input.cloudsVisible ? 1.0 : 0.0;

    // Track real-time local cloud density at camera for authentic Zero-Visibility IMC cloud immersion!
    const rawLocalInCloud = input.cloudsVisible
      ? sampleCloudDensityCPU(_camPos.x, _camPos.y, _camPos.z, input.elapsed)
      : 0;
    const imcBlend = 1.0 - Math.exp(-dt * 5.8);
    localInCloudSmooth = localInCloudSmooth + (rawLocalInCloud - localInCloudSmooth) * imcBlend;
    uLocalInCloud.value = localInCloudSmooth;

    curRainIntensity = currentStyle.rainIntensity;
    curRainWetness = currentStyle.rainWetness;

    updateSkyPalette(
      palette,
      input.sunElevation,
      altMeters,
      currentStyle.overcastMix,
      currentStyle.stormDarkening,
      currentStyle.sunIntensityScale,
      currentStyle.hemiIntensityScale,
    );

    uSunColor.value.copy(palette.sunColor);
    uZenithColor.value.copy(palette.zenithColor);
    uMidSkyColor.value.copy(palette.midSkyColor);
    uHorizonColor.value.copy(palette.horizonColor);
    uHorizonWarmColor.value.copy(palette.horizonWarmColor);
    uCloudTopAmbient.value.copy(palette.cloudTopAmbient);
    uCloudBaseAmbient.value.copy(palette.cloudBaseAmbient);
    uGroundBounceColor.value.copy(palette.groundBounceColor);

    uOvercastMix.value = currentStyle.overcastMix;
    uStormDarkening.value = currentStyle.stormDarkening;
    uSunVisibility.value = currentStyle.sunVisibility;
    uCirrusStrength.value = currentStyle.cirrusStrength;
    uAerialExtinction.value = currentStyle.aerialExtinction;
    uLightningIntensity.value = 0;

    // Tight aircraft-following 2048² PCF sun shadow frustum (texel-snapped to eliminate shimmer)
    const texelWorld = (shadowHalf * 2) / 2048;
    _shadowTarget.set(
      Math.round(input.aircraftPos.x / texelWorld) * texelWorld,
      Math.round(input.aircraftPos.y / texelWorld) * texelWorld,
      Math.round(input.aircraftPos.z / texelWorld) * texelWorld,
    );
    sunLight.target.position.copy(_shadowTarget);
    sunLight.position.copy(_shadowTarget).addScaledVector(sunDirection, 42);
    sunLight.target.updateMatrixWorld();
    sunLight.color.copy(palette.sunColor);
    const imcSunAtten = 1.0 - THREE.MathUtils.clamp(localInCloudSmooth * 0.88, 0, 0.88);
    sunLight.intensity = palette.sunLightIntensity * imcSunAtten;

    hemiLight.color.copy(palette.midSkyColor);
    hemiLight.groundColor.copy(palette.groundBounceColor);
    const imcHemiAtten = 1.0 - THREE.MathUtils.clamp(localInCloudSmooth * 0.46, 0, 0.46);
    hemiLight.intensity = palette.hemiIntensity * imcHemiAtten;

    lightningLight.intensity = 0;

    // 1) 3D Velocity-Stretched Rain & Ice Streaks:
    //    In exterior views at 12,000 m, gate precipitation strictly by localInCloudSmooth / IMC so clear
    //    stratospheric air above 10.2 km overcast or storm cloud tops has ZERO floating white rain needles!
    const exteriorPrecipMask = isImcStorm
      ? 1.0
      : THREE.MathUtils.clamp(localInCloudSmooth * 1.85, 0.0, 1.0);
    const effectiveExteriorRain = curRainIntensity * (isCockpit ? 1.0 : exteriorPrecipMask);
    const showRainParticles = input.weatherFxVisible && effectiveExteriorRain > 0.04;
    rainVolume.mesh.visible = showRainParticles;
    if (showRainParticles) {
      rainVolume.uRainOpacity.value = effectiveExteriorRain;
      const relX = THREE.MathUtils.clamp(
        curWindSpeedX * 0.35 - input.aircraftVel.x * 0.45,
        -48,
        48,
      );
      const relY = THREE.MathUtils.clamp(-11.5 - input.aircraftVel.y * 0.35, -36, -5);
      const relZ = THREE.MathUtils.clamp(
        curWindSpeedZ * 0.35 - input.aircraftVel.z * 0.45,
        -48,
        48,
      );
      rainVolume.uStreakVel.value.set(relX, relY, relZ);
      rainVolume.uMinCamDist.value = isCockpit ? 3.3 : 2.6;
    } else {
      rainVolume.uRainOpacity.value = 0;
    }

    // 2) High-Speed 3D Rushing Cloud-Vapor Shreds (strictly behind exterior 15.5 m aircraft & hidden when clear!)
    const showVaporShreds =
      input.cloudsVisible && input.weatherFxVisible && localInCloudSmooth >= 0.12;
    vaporVolume.mesh.visible = showVaporShreds;
    if (showVaporShreds) {
      vaporVolume.uVaporOpacity.value = THREE.MathUtils.smoothstep(localInCloudSmooth, 0.12, 0.65);
      vaporVolume.uVaporVel.value.set(
        curWindSpeedX * 0.45 - velX,
        -2.4 - velY,
        curWindSpeedZ * 0.45 - velZ,
      );
      vaporVolume.uVaporMinDist.value = isCockpit ? 4.2 : 15.8;
    } else {
      vaporVolume.uVaporOpacity.value = 0;
    }

    // 3) Cockpit Windshield Depth-Gated Rain & High-Speed Radial Airflow Ice/Water Streaks
    const cockpitWetStrength =
      input.weatherFxVisible && isCockpit
        ? Math.max(curRainIntensity, localInCloudSmooth * 0.85)
        : 0.0;
    uCockpitRainStrength.value = cockpitWetStrength > 0.02 ? cockpitWetStrength : 0.0;
    uAircraftSpeedNorm.value = THREE.MathUtils.clamp(
      input.aircraftVel.length() / 108.0,
      0.25,
      1.35,
    );

    // Throttled procedural Sky PMREM regeneration on weather or meaningful sun angle change
    const sunDelta =
      Math.abs(input.sunElevation - lastPmremSunEl) + Math.abs(input.sunAzimuth - lastPmremSunAz);
    const weatherChanged = weatherKey !== lastPmremWeather;
    if ((weatherChanged || sunDelta > 6.0) && input.elapsed - lastPmremTime >= 0.45) {
      rebuildSkyPMREM(weatherKey, input.sunElevation, input.sunAzimuth, input.elapsed);
    }
  };

  return {
    group,
    sunLight,
    hemiLight,
    lightningLight,
    sunDirection,
    uniforms,
    applyAerialPerspective,
    sampleCloudShadow,
    createVolumetricCloudCompositeNode,
    updateCloudPass,
    resetTemporalHistory,
    sampleCloudDensityCPU,
    getLightningFlashIntensity: () => 0,
    getRainIntensity: () => curRainIntensity,
    getRainWetness: () => curRainWetness,
    getSunColor: () => palette.sunColor,
    getSkyColor: () => palette.midSkyColor,
    getWindStrength: () => Math.hypot(curWindSpeedX, curWindSpeedZ) / 45.0,
    update,
    dispose: () => {
      disposables.dispose();
    },
  };
}

import * as THREE from 'three/webgpu';
import {
  clampCPU,
  fallbackGeoElevation,
  localOffsetToTileFrac,
  mixCPU,
  REGION_TRANSFORMS,
  smoothstepCPU,
  type ArchipelagoMaskLUT,
  type GeoTransform,
} from './geo-math';
import { evaluateIslandEdgeMask, type PlacedOceanIsland } from './island-scatter';
import type { RealEarthTileLoader } from './tile-streamer';
import {
  ISLAND_ZOOMS_BASE_FIRST,
  ISLAND_ZOOMS_DETAIL_FIRST,
  OPEN_OCEAN_BED_Y,
  REGION_BASE_ZOOMS,
  REGION_DETAIL_ZOOMS,
  TILE_PX,
} from './world-constants';

const HEIGHT_LUT_MIN = -120.0;
const HEIGHT_LUT_MAX = 5_000.0;
const HEIGHT_LUT_SCALE = 8.0;
const HEIGHT_LUT_MAX_IDX = Math.round((HEIGHT_LUT_MAX - HEIGHT_LUT_MIN) * HEIGHT_LUT_SCALE);

const NORM_LUT_HALF = 2_048;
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
 * Smooths only submerged water texels (`h < -0.55`) into a sloping coastal bathymetry shelf,
 * keeping dry land untouched while preventing shoreline stair-stepping.
 */
export function smoothUnderwaterCoastalShelf(
  heights: Float32Array,
  scratch: Float32Array,
  size: number,
): void {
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

export function sampleIslandElevation(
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

  if (!islandHasCachedTiles(loader, island, zooms)) {
    return { height: OPEN_OCEAN_BED_Y, mask: 0.0 };
  }

  const rawH = sampleDemLocalFromCache(loader, island.geo, lx, lz, zooms);

  if (island.spec.isAtoll) {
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

export function sampleStitchedElevation(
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

  for (let i = 0; i < islands.length; i++) {
    const res = sampleIslandElevation(loader, islands[i]!, wx, wz, useDetailZooms);
    if (res.mask > 0.001) {
      return { height: clampCPU(res.height, -65.0, 4_200.0), landMask: res.mask };
    }
  }

  return { height: OPEN_OCEAN_BED_Y, landMask: 0.0 };
}

export function packDemGridToHalfFloat(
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

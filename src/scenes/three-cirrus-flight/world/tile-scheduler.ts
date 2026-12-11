import type { RealEarthLandRegionId } from '../types';
import {
  localOffsetToTileFrac,
  REGION_TRANSFORMS,
  tileToWorldBounds,
  worldToTileFrac,
  type GeoTransform,
} from './geo-math';
import type { PlacedOceanIsland } from './island-scatter';
import type { RealEarthTileLoader } from './tile-streamer';
import {
  BASE_ZOOM_BY_REGION,
  DETAIL_WINDOW_METERS,
  DETAIL_ZOOM_BY_REGION,
  ISLAND_BASE_ZOOM,
  ISLAND_DETAIL_ZOOM,
  ISLAND_MID_ZOOM,
  LAND_REGION_IDS,
  MID_ZOOM_BY_REGION,
} from './world-constants';

export interface TileJob {
  readonly geo: GeoTransform;
  readonly z: number;
  readonly x: number;
  readonly y: number;
  readonly needDem: boolean;
  readonly needColor: boolean;
  readonly distSq: number;
}

export function collectIslandTileJobs(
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

export function collectBaseTileJobs(
  baseIslands: readonly PlacedOceanIsland[],
  loader: RealEarthTileLoader,
  regionIds: readonly RealEarthLandRegionId[] = LAND_REGION_IDS,
  includeHeroIslands = true,
): TileJob[] {
  const jobs: TileJob[] = [];
  const seen = new Set<string>();
  const radiusM = 23_000;

  for (const id of regionIds) {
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

  if (!includeHeroIslands) return jobs;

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

export function collectBasePolishTileJobs(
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

export function collectDetailTileJobs(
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
    const z13Half = id === 'norwegian-fjords' ? 8_600 : half;
    pushRegionZoomJobs(DETAIL_ZOOM_BY_REGION[id], z13Half, 2.8e7);
  }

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

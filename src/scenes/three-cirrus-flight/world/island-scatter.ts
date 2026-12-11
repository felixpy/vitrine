import { ICONIC_OCEAN_ISLANDS } from '../config/islands.catalog';
import { REAL_EARTH_REGIONS } from '../config/regions.catalog';
import type { IconicOceanIslandSpec } from '../types';
import {
  clampCPU,
  createGeoTransform,
  fbm3CPU,
  hash21CPU,
  smoothstepCPU,
  type AtlasRect,
  type GeoTransform,
} from './geo-math';
import { ISLAND_GRID_CELL_M } from './world-constants';

export interface PlacedOceanIsland {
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

const HERO_OCEAN_ISLANDS: readonly PlacedOceanIsland[] = (
  [
    { catalogIndex: 0, worldX: -38_500, worldZ: 24_500, rotRad: 0.22 },
    { catalogIndex: 1, worldX: -28_000, worldZ: 33_000, rotRad: -0.35 },
    { catalogIndex: 2, worldX: -51_500, worldZ: 26_000, rotRad: 0.6 },
    { catalogIndex: 3, worldX: -22_000, worldZ: 17_500, rotRad: 0.15 },
    { catalogIndex: 4, worldX: 28_000, worldZ: 9_000, rotRad: -0.42 },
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

export function getOceanIslandsInRect(rect: AtlasRect): PlacedOceanIsland[] {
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

export function evaluateIslandEdgeMask(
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

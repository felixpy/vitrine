import type { RealEarthLandRegionId } from '../types';
import {
  clampCPU,
  localOffsetToTileFrac,
  REGION_TRANSFORMS,
  smoothstepCPU,
  tileToLocalBounds,
  tileToWorldBounds,
  worldToTileFrac,
  type ArchipelagoMaskLUT,
  type ArchipelagoMasks,
  type AtlasRect,
  type GeoTransform,
} from './geo-math';
import { evaluateIslandEdgeMask, type PlacedOceanIsland } from './island-scatter';
import type { RealEarthTileLoader } from './tile-streamer';
import {
  BASE_ZOOM_BY_REGION,
  DETAIL_ZOOM_BY_REGION,
  ISLAND_BASE_ZOOM,
  ISLAND_DETAIL_ZOOM,
  ISLAND_MID_ZOOM,
  MID_ZOOM_BY_REGION,
  OPEN_OCEAN_BED_Y,
} from './world-constants';

export interface ReusableMaskCanvases {
  readonly mask256Canvas: HTMLCanvasElement;
  readonly mask256Ctx: CanvasRenderingContext2D | null;
  readonly mask256Img: ImageData | null;
  readonly mask64Canvas: HTMLCanvasElement;
  readonly mask64Ctx: CanvasRenderingContext2D | null;
  readonly mask64Img: ImageData | null;
}

export function createReusableMaskCanvases(): ReusableMaskCanvases {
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

  sCtx.save();
  sCtx.beginPath();
  sCtx.rect(boxMinX, boxMinY, boxW, boxH);
  sCtx.clip();
  sCtx.translate(cxPx, cyPx);
  sCtx.rotate(-island.rotRad);
  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';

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

export function compositeStitchedColorAtlas(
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

  for (const island of islands) {
    drawIslandToCanvas(ctx, scratchCanvas, masks, size, rect, island, loader, includeHiResZooms);
  }
}

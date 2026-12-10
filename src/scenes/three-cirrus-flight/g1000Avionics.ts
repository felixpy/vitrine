import * as THREE from 'three/webgpu';
import { GRAND_TOUR_WAYPOINTS } from './flightDynamics';
import {
  CRUISE_FLIGHT_LEVEL,
  REAL_EARTH_REGIONS,
  REGION_SPAWNS,
  WORLD_ATLAS_BOUNDS,
  getRadioStation,
  type FlightTelemetry,
  type G1000AvionicsHandle,
  type RadioPlaybackState,
  type RadioStationId,
  type SatelliteMapSource,
} from './types';

export interface CreateG1000AvionicsOptions {
  /** Optional real-DEM height sampler used for fallback hypsometric topo before satellite atlas arrives. */
  sampleElevation?: (x: number, z: number) => number;
  /** Optional initial satellite base atlas source. */
  initialSatelliteMapSource?: SatelliteMapSource | null;
}

const SCREEN_W = 1024;
const SCREEN_H = 640;
const UPDATE_INTERVAL_SEC = 1 / 20; // 20 Hz throttled Canvas2D redraw

const FALLBACK_TOPO_SIZE = 256;
const NM_TO_METERS = 1852;
const DEG_TO_RAD = Math.PI / 180;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function pad3(n: number): string {
  const rounded = ((Math.round(n) % 360) + 360) % 360;
  const display = rounded === 0 ? 360 : rounded;
  return String(display).padStart(3, '0');
}

function createScreenCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('[g1000Avionics] Unable to acquire 2D canvas context.');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return { canvas, ctx, texture };
}

/**
 * Fallback aviation hypsometric elevation tile covering WORLD_ATLAS_BOUNDS (112 km × 112 km),
 * used only until live real-Earth satellite imagery is supplied via `setSatelliteMapSource`.
 */
function buildFallbackTopoCanvas(
  sampleElevation?: (x: number, z: number) => number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = FALLBACK_TOPO_SIZE;
  canvas.height = FALLBACK_TOPO_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (!sampleElevation) {
    ctx.fillStyle = '#082042';
    ctx.fillRect(0, 0, FALLBACK_TOPO_SIZE, FALLBACK_TOPO_SIZE);
    return canvas;
  }

  const img = ctx.createImageData(FALLBACK_TOPO_SIZE, FALLBACK_TOPO_SIZE);
  const data = img.data;
  const spanX = WORLD_ATLAS_BOUNDS.maxX - WORLD_ATLAS_BOUNDS.minX;
  const spanZ = WORLD_ATLAS_BOUNDS.maxZ - WORLD_ATLAS_BOUNDS.minZ;
  const stepX = spanX / FALLBACK_TOPO_SIZE;
  const stepZ = spanZ / FALLBACK_TOPO_SIZE;
  const heights = new Float32Array(FALLBACK_TOPO_SIZE * FALLBACK_TOPO_SIZE);

  for (let py = 0; py < FALLBACK_TOPO_SIZE; py += 1) {
    const wz = WORLD_ATLAS_BOUNDS.minZ + (py + 0.5) * stepZ;
    for (let px = 0; px < FALLBACK_TOPO_SIZE; px += 1) {
      const wx = WORLD_ATLAS_BOUNDS.minX + (px + 0.5) * stepX;
      heights[py * FALLBACK_TOPO_SIZE + px] = sampleElevation(wx, wz);
    }
  }

  for (let py = 0; py < FALLBACK_TOPO_SIZE; py += 1) {
    const py0 = Math.max(0, py - 1);
    const py1 = Math.min(FALLBACK_TOPO_SIZE - 1, py + 1);
    for (let px = 0; px < FALLBACK_TOPO_SIZE; px += 1) {
      const idx = py * FALLBACK_TOPO_SIZE + px;
      const h = heights[idx] ?? 0;

      const px0 = Math.max(0, px - 1);
      const px1 = Math.min(FALLBACK_TOPO_SIZE - 1, px + 1);
      const dhdx =
        ((heights[py * FALLBACK_TOPO_SIZE + px1] ?? h) -
          (heights[py * FALLBACK_TOPO_SIZE + px0] ?? h)) /
        (2 * stepX);
      const dhdz =
        ((heights[py1 * FALLBACK_TOPO_SIZE + px] ?? h) -
          (heights[py0 * FALLBACK_TOPO_SIZE + px] ?? h)) /
        (2 * stepZ);

      const nx = -dhdx * 2.4;
      const ny = 1.0;
      const nz = -dhdz * 2.4;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const shade = clamp(0.62 + (nx * -0.58 + ny * 0.64 + nz * -0.5) * invLen * 0.58, 0.42, 1.24);

      let r = 8;
      let g = 32;
      let b = 66;

      if (h <= 0.5) {
        const shoal = clamp(1 - Math.abs(h) / 30, 0, 1);
        r = 8 + shoal * 15;
        g = 32 + shoal * 48;
        b = 66 + shoal * 44;
      } else if (h < 350) {
        const t = h / 350;
        r = 36 + t * 24;
        g = 84 + t * 20;
        b = 46 - t * 6;
      } else if (h < 1400) {
        const t = (h - 350) / 1050;
        r = 60 + t * 48;
        g = 104 - t * 14;
        b = 40 + t * 8;
      } else if (h < 2500) {
        const t = (h - 1400) / 1100;
        r = 108 + t * 46;
        g = 90 + t * 36;
        b = 48 + t * 42;
      } else {
        const t = clamp((h - 2500) / 1600, 0, 1);
        r = 166 + t * 64;
        g = 178 + t * 58;
        b = 192 + t * 50;
      }

      const appliedShade = h <= 0.5 ? 1.0 : shade;
      const outIdx = idx * 4;
      data[outIdx] = clamp(Math.round(r * appliedShade), 0, 255);
      data[outIdx + 1] = clamp(Math.round(g * appliedShade), 0, 255);
      data[outIdx + 2] = clamp(Math.round(b * appliedShade), 0, 255);
      data[outIdx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

interface ActiveNavSolution {
  readonly waypointName: string;
  readonly icao: string;
  readonly distanceNm: number;
  readonly bearingDeg: number;
}

function computeActiveNavSolution(telemetry: FlightTelemetry): ActiveNavSolution {
  // Match activeWaypoint from telemetry first for exact synchronization with Grand Tour Autopilot
  let target = GRAND_TOUR_WAYPOINTS.find((wp) => wp.name === telemetry.activeWaypoint);

  if (!target) {
    const hdgRad = telemetry.headingDeg * DEG_TO_RAD;
    const fx = Math.sin(hdgRad);
    const fz = -Math.cos(hdgRad);

    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
      const wp = GRAND_TOUR_WAYPOINTS[i];
      if (!wp) continue;
      const dx = wp.x - telemetry.posX;
      const dz = wp.z - telemetry.posZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 1200) continue;
      const align = (dx * fx + dz * fz) / Math.max(1, dist);
      const score = dist * (1.45 - align * 0.65);
      if (score < bestScore) {
        bestScore = score;
        target = wp;
      }
    }
  }

  const chosen = target ?? GRAND_TOUR_WAYPOINTS[0]!;
  const dx = chosen.x - telemetry.posX;
  const dz = chosen.z - telemetry.posZ;
  const distM = Math.hypot(dx, dz);
  const brg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  return {
    waypointName: chosen.name,
    icao: chosen.icao,
    distanceNm: distM / NM_TO_METERS,
    bearingDeg: brg,
  };
}

function hasDrawableDimensions(
  image: SatelliteMapSource['image'],
): image is HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | ImageBitmap {
  return 'width' in image && 'height' in image && image.width > 0 && image.height > 0;
}

/**
 * Dual-screen 1024×640 Garmin Perspective Touch+ (G1000 NXi) PFD & Real-Satellite MFD engine.
 * - Left PFD: Synthetic Vision, accurate FL150/FL250 ISA OAT, KIAS tape + KTAS box,
 *   FL250 flight-level banner, STD 29.92 baro, VSI, and rotating HSI with GPS course pointer.
 * - Right MFD: Live TSIO-550-K 315 HP EIS + track-up REAL-EARTH SATELLITE MOVING MAP
 *   (Swiss Alps + Norwegian Fjords + SF Bay + Endless Ocean) with Grand Tour route, ICAO tags & NEXRAD.
 */
export function createG1000Avionics(options: CreateG1000AvionicsOptions = {}): G1000AvionicsHandle {
  const pfd = createScreenCanvas();
  const mfd = createScreenCanvas();
  let fallbackTopoCanvas: HTMLCanvasElement | null = null;
  const getFallbackTopoCanvas = (): HTMLCanvasElement => {
    if (!fallbackTopoCanvas) {
      fallbackTopoCanvas = buildFallbackTopoCanvas(options.sampleElevation);
    }
    return fallbackTopoCanvas;
  };

  let satelliteMapSource: SatelliteMapSource | null = options.initialSatelliteMapSource ?? null;
  let forceRedraw = true;
  let accumulator = 0;
  let hasRenderedOnce = false;
  let wasCockpitView = false;
  let disposed = false;

  let lastRadioStation: RadioStationId | undefined;
  let lastRadioState: RadioPlaybackState | undefined;

  function setSatelliteMapSource(source: SatelliteMapSource): void {
    if (disposed) return;
    satelliteMapSource = source;
    forceRedraw = true;
  }

  // =========================================================================
  // LEFT SCREEN: GARMIN G1000 NXi PRIMARY FLIGHT DISPLAY (PFD)
  // =========================================================================
  function renderPfd(elapsed: number, t: FlightTelemetry, nav: ActiveNavSolution): void {
    const ctx = pfd.ctx;
    const cx = SCREEN_W * 0.5;
    const horizonCy = 266;
    const pxPerDeg = 9.2;
    const isFlightLevel = t.altFt >= 18000;
    const regionMeta = REGION_SPAWNS[t.region];

    ctx.save();
    ctx.clearRect(0, 0, SCREEN_W, SCREEN_H);

    // --- 1. Synthetic Vision Artificial Horizon ---
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 54, SCREEN_W, 554);
    ctx.clip();

    ctx.translate(cx, horizonCy);
    ctx.rotate(-t.rollDeg * DEG_TO_RAD);
    const pitchOffset = clamp(t.pitchDeg, -32, 32) * pxPerDeg;
    ctx.translate(0, pitchOffset);

    // Sky hemisphere (deeper stratospheric cobalt at FL250)
    const skyGrad = ctx.createLinearGradient(0, -520, 0, 0);
    if (isFlightLevel) {
      skyGrad.addColorStop(0, '#041d4a');
      skyGrad.addColorStop(0.55, '#0f4a99');
      skyGrad.addColorStop(1, '#4c94d8');
    } else {
      skyGrad.addColorStop(0, '#083066');
      skyGrad.addColorStop(0.55, '#1962b8');
      skyGrad.addColorStop(1, '#58a3e0');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-820, -680, 1640, 680);

    // Ground hemisphere (ocean-tinted blue over open ocean, alpine-earth brown over land)
    const earthGrad = ctx.createLinearGradient(0, 0, 0, 520);
    if (t.region === 'open-ocean') {
      earthGrad.addColorStop(0, '#1e4b73');
      earthGrad.addColorStop(0.4, '#133454');
      earthGrad.addColorStop(1, '#091b30');
    } else {
      earthGrad.addColorStop(0, '#724c28');
      earthGrad.addColorStop(0.35, '#523418');
      earthGrad.addColorStop(1, '#2b190b');
    }
    ctx.fillStyle = earthGrad;
    ctx.fillRect(-820, 0, 1640, 680);

    // Synthetic Vision subtle wireframe perspective grid
    ctx.strokeStyle = 'rgba(180, 224, 255, 0.14)';
    ctx.lineWidth = 1.2;
    for (let gx = -640; gx <= 640; gx += 80) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx * 2.1, 360);
      ctx.stroke();
    }
    for (let gy = 26; gy <= 320; gy *= 1.48) {
      ctx.beginPath();
      ctx.moveTo(-760, gy);
      ctx.lineTo(760, gy);
      ctx.stroke();
    }

    // Crisp horizon line
    ctx.strokeStyle = '#edf5ff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-820, 0);
    ctx.lineTo(820, 0);
    ctx.stroke();

    // Pitch ladder (±5°, ±10°, ±15°, ±20°)
    ctx.strokeStyle = '#edf5ff';
    ctx.fillStyle = '#edf5ff';
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';

    for (let deg = -20; deg <= 20; deg += 5) {
      if (deg === 0) continue;
      const y = -deg * pxPerDeg;
      const isMajor = deg % 10 === 0;
      const halfW = isMajor ? 74 : 38;
      ctx.lineWidth = isMajor ? 2.4 : 1.8;

      ctx.beginPath();
      ctx.moveTo(-halfW, y);
      ctx.lineTo(halfW, y);
      ctx.stroke();

      if (isMajor) {
        const label = String(Math.abs(deg));
        ctx.textAlign = 'right';
        ctx.fillText(label, -halfW - 10, y);
        ctx.textAlign = 'left';
        ctx.fillText(label, halfW + 10, y);
      }
    }
    ctx.restore();

    // --- 2. Top Roll-Angle Arc & Pointer ---
    ctx.save();
    ctx.translate(cx, horizonCy);
    const rollArcR = 178;
    ctx.strokeStyle = '#e8f2ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, rollArcR, -Math.PI * 0.5 - 60 * DEG_TO_RAD, -Math.PI * 0.5 + 60 * DEG_TO_RAD);
    ctx.stroke();

    const rollTicks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
    for (let i = 0; i < rollTicks.length; i += 1) {
      const angleDeg = rollTicks[i] ?? 0;
      const rad = -Math.PI * 0.5 + angleDeg * DEG_TO_RAD;
      const len = angleDeg === 0 ? 0 : angleDeg % 30 === 0 ? 15 : 9;
      if (angleDeg === 0) {
        ctx.fillStyle = '#edf5ff';
        ctx.beginPath();
        ctx.moveTo(0, -rollArcR);
        ctx.lineTo(-9, -rollArcR - 14);
        ctx.lineTo(9, -rollArcR - 14);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(Math.cos(rad) * rollArcR, Math.sin(rad) * rollArcR);
        ctx.lineTo(Math.cos(rad) * (rollArcR + len), Math.sin(rad) * (rollArcR + len));
        ctx.stroke();
      }
    }

    ctx.save();
    ctx.rotate(-clamp(t.rollDeg, -60, 60) * DEG_TO_RAD);
    ctx.fillStyle = '#edf5ff';
    ctx.beginPath();
    ctx.moveTo(0, -rollArcR + 2);
    ctx.lineTo(-9, -rollArcR + 17);
    ctx.lineTo(9, -rollArcR + 17);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-10, -rollArcR + 20, 20, 5);
    ctx.restore();
    ctx.restore();

    // --- 3. Iconic Garmin Yellow Flight Director / Aircraft Chevron ---
    ctx.save();
    ctx.translate(cx, horizonCy);
    ctx.fillStyle = '#ffd426';
    ctx.strokeStyle = '#090e17';
    ctx.lineWidth = 2.4;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-68, 22);
    ctx.lineTo(-42, 22);
    ctx.lineTo(0, 9);
    ctx.lineTo(42, 22);
    ctx.lineTo(68, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillRect(-132, -3, 38, 8);
    ctx.strokeRect(-132, -3, 38, 8);
    ctx.fillRect(94, -3, 38, 8);
    ctx.strokeRect(94, -3, 38, 8);
    ctx.restore();

    // --- 4. Left Airspeed Tape (KIAS) + TAS Footer Box ---
    const spdX = 24;
    const spdY = 82;
    const spdW = 148;
    const spdH = 382;
    const spdCy = spdY + spdH * 0.5;
    const pxPerKt = 5.4;

    // IAS label header above airspeed tape
    ctx.fillStyle = '#070c14';
    ctx.fillRect(spdX, spdY - 26, spdW, 24);
    ctx.strokeStyle = 'rgba(200, 222, 255, 0.45)';
    ctx.strokeRect(spdX, spdY - 26, spdW, 24);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IAS KT', spdX + spdW * 0.5, spdY - 14);

    ctx.save();
    ctx.fillStyle = 'rgba(7, 12, 20, 0.76)';
    ctx.fillRect(spdX, spdY, spdW, spdH);
    ctx.strokeStyle = 'rgba(200, 222, 255, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(spdX, spdY, spdW, spdH);

    ctx.beginPath();
    ctx.rect(spdX, spdY, spdW, spdH);
    ctx.clip();

    // Color-coded Cirrus SR22T V-speed bar (KIAS)
    const barX = spdX + spdW - 11;
    const drawSpeedBand = (minKt: number, maxKt: number, color: string, width = 9) => {
      const yTop = spdCy - (maxKt - t.iasKt) * pxPerKt;
      const yBot = spdCy - (minKt - t.iasKt) * pxPerKt;
      ctx.fillStyle = color;
      ctx.fillRect(barX, yTop, width, Math.max(0, yBot - yTop));
    };
    drawSpeedBand(0, 62, '#d93838', 10);
    drawSpeedBand(62, 178, '#28c76f', 9);
    drawSpeedBand(178, 204, '#f5c33b', 9);
    drawSpeedBand(204, 260, '#e53935', 10);
    drawSpeedBand(56, 110, '#eef5ff', 4);

    const minVisibleKt = Math.max(20, Math.floor((t.iasKt - 45) / 10) * 10);
    const maxVisibleKt = Math.ceil((t.iasKt + 45) / 10) * 10;
    ctx.strokeStyle = '#e8f1ff';
    ctx.fillStyle = '#e8f1ff';
    ctx.font = '700 21px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let kt = minVisibleKt; kt <= maxVisibleKt; kt += 10) {
      const y = spdCy - (kt - t.iasKt) * pxPerKt;
      const major = kt % 20 === 0;
      ctx.lineWidth = major ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(barX - 2, y);
      ctx.lineTo(barX - (major ? 16 : 9), y);
      ctx.stroke();
      if (major) {
        ctx.fillText(String(kt), barX - 22, y);
      }
    }
    ctx.restore();

    // Airspeed digital rolling pointer box (KIAS)
    ctx.save();
    ctx.fillStyle = '#050910';
    ctx.strokeStyle = '#eef5ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(spdX + 4, spdCy - 24);
    ctx.lineTo(spdX + spdW - 22, spdCy - 24);
    ctx.lineTo(spdX + spdW - 6, spdCy);
    ctx.lineTo(spdX + spdW - 22, spdCy + 24);
    ctx.lineTo(spdX + 4, spdCy + 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = t.stall ? '#ff4d4f' : '#f2f7ff';
    ctx.font = '800 34px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(t.iasKt)), spdX + spdW - 28, spdCy + 1);
    ctx.restore();

    // TAS readout footer below speed tape (e.g. TAS 182KT at 15k ft / TAS 213KT at FL250)
    ctx.fillStyle = '#070c14';
    ctx.fillRect(spdX, spdY + spdH + 4, spdW, 34);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.strokeRect(spdX, spdY + spdH + 4, spdW, 34);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAS', spdX + 10, spdY + spdH + 21);
    ctx.fillStyle = '#f0f6ff';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(t.tasKt)}KT`, spdX + spdW - 10, spdY + spdH + 21);

    // --- 5. Right Altitude Tape (15,000 ft / FL250) & VSI ---
    const altX = 796;
    const altY = 82;
    const altW = 156;
    const altH = 382;
    const altCy = altY + altH * 0.5;
    const pxPer100Ft = 40;

    // Selected stratospheric flight level banner above tape (FL394)
    ctx.fillStyle = '#070c14';
    ctx.fillRect(altX, altY - 26, altW, 24);
    ctx.strokeStyle = isFlightLevel ? 'rgba(56, 189, 248, 0.85)' : 'rgba(56, 189, 248, 0.6)';
    ctx.strokeRect(altX, altY - 26, altW, 24);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const altBanner = isFlightLevel
      ? CRUISE_FLIGHT_LEVEL
      : `ALT ${Math.round(t.altFt / 100) * 100}`;
    ctx.fillText(altBanner, altX + altW * 0.5, altY - 14);

    ctx.save();
    ctx.fillStyle = 'rgba(7, 12, 20, 0.76)';
    ctx.fillRect(altX, altY, altW, altH);
    ctx.strokeStyle = 'rgba(200, 222, 255, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(altX, altY, altW, altH);

    ctx.beginPath();
    ctx.rect(altX, altY, altW, altH);
    ctx.clip();

    const minAltTick = Math.floor((t.altFt - 600) / 100) * 100;
    const maxAltTick = Math.ceil((t.altFt + 600) / 100) * 100;
    ctx.strokeStyle = '#e8f1ff';
    ctx.fillStyle = '#e8f1ff';
    ctx.font = '700 19px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (let ft = minAltTick; ft <= maxAltTick; ft += 100) {
      const y = altCy - ((ft - t.altFt) / 100) * pxPer100Ft;
      const major = ft % 200 === 0;
      ctx.lineWidth = major ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(altX, y);
      ctx.lineTo(altX + (major ? 16 : 9), y);
      ctx.stroke();
      if (major && ft >= 0) {
        ctx.fillText(String(ft), altX + 20, y);
      }
    }
    ctx.restore();

    // Altitude digital pointer box (sized cleanly for 5-digit altitudes 15000 / 25000)
    ctx.save();
    ctx.fillStyle = '#050910';
    ctx.strokeStyle = '#eef5ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(altX + altW - 4, altCy - 24);
    ctx.lineTo(altX + 20, altCy - 24);
    ctx.lineTo(altX + 5, altCy);
    ctx.lineTo(altX + 20, altCy + 24);
    ctx.lineTo(altX + altW - 4, altCy + 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f2f7ff';
    ctx.font = '800 28px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(t.altFt)), altX + altW - 10, altCy + 1);
    ctx.restore();

    // Standard barometric setting footer below altitude tape (STD 29.92)
    ctx.fillStyle = '#070c14';
    ctx.fillRect(altX, altY + altH + 4, altW, 34);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.strokeRect(altX, altY + altH + 4, altW, 34);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`STD ${t.baroInHg.toFixed(2)}`, altX + altW * 0.5, altY + altH + 21);

    // Vertical Speed Indicator (VSI ±2000 FPM)
    const vsiX = 958;
    const vsiW = 46;
    ctx.fillStyle = 'rgba(7, 12, 20, 0.78)';
    ctx.fillRect(vsiX, altY + 28, vsiW, altH - 56);
    ctx.strokeStyle = 'rgba(200, 222, 255, 0.42)';
    ctx.strokeRect(vsiX, altY + 28, vsiW, altH - 56);

    const vsiHalfH = (altH - 76) * 0.5;
    ctx.fillStyle = '#c8d8ee';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    for (const mark of [-2, -1, 0, 1, 2]) {
      const y = altCy - (mark / 2) * vsiHalfH;
      ctx.strokeStyle = '#d4e2f5';
      ctx.beginPath();
      ctx.moveTo(vsiX, y);
      ctx.lineTo(vsiX + 10, y);
      ctx.stroke();
      if (mark !== 0) {
        ctx.fillText(String(Math.abs(mark)), vsiX + 26, y);
      }
    }
    const vsiClamped = clamp(t.vsiFpm / 2000, -1, 1);
    const vsiPtrY = altCy - vsiClamped * vsiHalfH;
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.moveTo(vsiX + 2, vsiPtrY);
    ctx.lineTo(vsiX + 16, vsiPtrY - 7);
    ctx.lineTo(vsiX + 16, vsiPtrY + 7);
    ctx.closePath();
    ctx.fill();

    // --- 6. Bottom HSI Compass Rose ---
    const hsiCx = cx;
    const hsiCy = 496;
    const hsiR = 104;

    ctx.save();
    ctx.fillStyle = 'rgba(7, 12, 22, 0.86)';
    ctx.beginPath();
    ctx.arc(hsiCx, hsiCy, hsiR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(205, 226, 255, 0.56)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.translate(hsiCx, hsiCy);
    ctx.rotate(-t.headingDeg * DEG_TO_RAD);

    ctx.strokeStyle = '#dce8f8';
    ctx.fillStyle = '#edf5ff';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let deg = 0; deg < 360; deg += 10) {
      const rad = (deg - 90) * DEG_TO_RAD;
      const major = deg % 30 === 0;
      const rIn = major ? hsiR - 14 : hsiR - 8;
      ctx.lineWidth = major ? 2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(rad) * rIn, Math.sin(rad) * rIn);
      ctx.lineTo(Math.cos(rad) * (hsiR - 2), Math.sin(rad) * (hsiR - 2));
      ctx.stroke();

      if (major) {
        const label =
          deg === 0
            ? 'N'
            : deg === 90
              ? 'E'
              : deg === 180
                ? 'S'
                : deg === 270
                  ? 'W'
                  : String(deg / 10);
        ctx.save();
        ctx.rotate(deg * DEG_TO_RAD);
        ctx.fillText(label, 0, -(hsiR - 27));
        ctx.restore();
      }
    }

    // Magenta GPS Course Pointer Arrow
    ctx.save();
    ctx.rotate(nav.bearingDeg * DEG_TO_RAD);
    ctx.strokeStyle = '#e879f9';
    ctx.fillStyle = '#e879f9';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -(hsiR - 16));
    ctx.lineTo(0, -(hsiR - 58));
    ctx.moveTo(0, hsiR - 58);
    ctx.lineTo(0, hsiR - 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -(hsiR - 12));
    ctx.lineTo(-8, -(hsiR - 28));
    ctx.lineTo(8, -(hsiR - 28));
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(0, 34);
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    // Fixed center airplane symbol in HSI
    ctx.fillStyle = '#f0f6ff';
    ctx.beginPath();
    ctx.moveTo(hsiCx, hsiCy - 18);
    ctx.lineTo(hsiCx + 3, hsiCy - 5);
    ctx.lineTo(hsiCx + 19, hsiCy + 3);
    ctx.lineTo(hsiCx + 19, hsiCy + 7);
    ctx.lineTo(hsiCx + 3, hsiCy + 4);
    ctx.lineTo(hsiCx + 3, hsiCy + 14);
    ctx.lineTo(hsiCx + 9, hsiCy + 18);
    ctx.lineTo(hsiCx - 9, hsiCy + 18);
    ctx.lineTo(hsiCx - 3, hsiCy + 14);
    ctx.lineTo(hsiCx - 3, hsiCy + 4);
    ctx.lineTo(hsiCx - 19, hsiCy + 7);
    ctx.lineTo(hsiCx - 19, hsiCy + 3);
    ctx.lineTo(hsiCx - 3, hsiCy - 5);
    ctx.closePath();
    ctx.fill();

    // Top digital Heading box above HSI
    ctx.fillStyle = '#050910';
    ctx.strokeStyle = '#edf5ff';
    ctx.lineWidth = 2;
    ctx.fillRect(hsiCx - 44, hsiCy - hsiR - 24, 88, 30);
    ctx.strokeRect(hsiCx - 44, hsiCy - hsiR - 24, 88, 30);
    ctx.fillStyle = '#f2f7ff';
    ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${pad3(t.headingDeg)}°`, hsiCx, hsiCy - hsiR - 8);
    ctx.restore();

    // --- 7. Auxiliary Lower Corner Info Boxes (OAT/ISA, Flaps, Load, AGL, Region ICAO, WX) ---
    ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
    ctx.fillRect(24, 514, 206, 82);
    ctx.strokeStyle = 'rgba(180, 210, 245, 0.42)';
    ctx.strokeRect(24, 514, 206, 82);
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('OAT', 36, 536);
    ctx.fillStyle = '#eef5ff';
    ctx.textAlign = 'right';
    const roundedOat = Math.round(t.oatC);
    ctx.fillText(`${roundedOat >= 0 ? '+' : ''}${roundedOat}°C`, 216, 536);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('LOAD', 36, 560);
    ctx.fillStyle = '#eef5ff';
    ctx.textAlign = 'right';
    ctx.fillText(`${t.gLoad.toFixed(2)} G`, 216, 560);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('FLAPS', 36, 584);
    ctx.fillStyle = '#28c76f';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(t.flaps * 100)}%`, 216, 584);

    ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
    ctx.fillRect(796, 514, 208, 82);
    ctx.strokeStyle = 'rgba(180, 210, 245, 0.42)';
    ctx.strokeRect(796, 514, 208, 82);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('AGL', 808, 536);
    ctx.fillStyle = t.aglFt < 800 ? '#f59e0b' : '#28c76f';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(t.aglFt)} FT`, 992, 536);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('AREA', 808, 560);
    ctx.fillStyle = '#e879f9';
    ctx.textAlign = 'right';
    ctx.fillText(`${regionMeta.icao} ${regionMeta.shortLabel.toUpperCase()}`, 992, 560);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('WX', 808, 584);
    ctx.fillStyle = t.weather === 'imc-storm' ? '#f59e0b' : '#eef5ff';
    ctx.textAlign = 'right';
    const wxShort =
      t.weather === 'golden-cumulus'
        ? 'SCT CLD'
        : t.weather === 'clear-alpine'
          ? 'CAVOK'
          : t.weather === 'overcast-rain'
            ? 'OVC RA'
            : t.weather === 'imc-storm'
              ? 'IMC STORM'
              : 'TSRA';
    ctx.fillText(wxShort, 992, 584);

    // --- 8. Top Navigation & Autopilot Banner ---
    ctx.fillStyle = '#070c14';
    ctx.fillRect(0, 0, SCREEN_W, 54);
    ctx.strokeStyle = 'rgba(165, 198, 238, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 54);
    ctx.lineTo(SCREEN_W, 54);
    ctx.stroke();

    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`NAV1 ${regionMeta.icao}`, 18, 18);

    // Live tuned Cabin Radio frequency & callsign on COM1 bar
    const radioStation = getRadioStation(t.radioStation ?? 'off');
    const radioState = t.radioState ?? (radioStation.id === 'off' ? 'off' : 'playing');
    if (radioStation.id === 'off' || radioState === 'off') {
      ctx.fillStyle = '#64748b';
      ctx.fillText(`COM1 ${radioStation.freqMhz} STBY`, 18, 39);
    } else {
      const pulse = 0.6 + 0.4 * Math.sin(elapsed * 6.0);
      if (radioState === 'connecting') {
        ctx.fillStyle = `rgba(245, 158, 11, ${pulse.toFixed(2)})`;
        ctx.fillText(`COM1 ${radioStation.freqMhz} ${radioStation.callsign}`, 18, 39);
      } else if (radioState === 'error') {
        ctx.fillStyle = '#f87171';
        ctx.fillText(`COM1 ${radioStation.freqMhz} ERR`, 18, 39);
      } else {
        ctx.fillStyle = '#28c76f';
        ctx.beginPath();
        ctx.arc(10, 39, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(`COM1 ${radioStation.freqMhz} ${radioStation.callsign}`, 18, 39);
      }
    }

    ctx.fillStyle = '#e879f9';
    ctx.textAlign = 'center';
    ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      `GPS · ${nav.waypointName} · DIS ${nav.distanceNm.toFixed(1)} NM · GS ${Math.round(t.tasKt)} KT`,
      cx,
      19,
    );
    ctx.fillStyle = '#28c76f';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(
      isFlightLevel ? `AP   ${CRUISE_FLIGHT_LEVEL}   GPS   YD` : 'AP   ALT   GPS   YD',
      cx,
      40,
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`OAT ${roundedOat >= 0 ? '+' : ''}${roundedOat}°C`, SCREEN_W - 18, 18);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('SR22T G7', SCREEN_W - 18, 39);

    // --- 9. Flashing STALL / TERRAIN Annunciators ---
    const flashOn = Math.floor(elapsed * 4.5) % 2 === 0;
    if (t.stall && flashOn) {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(cx - 110, 68, 220, 40);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 110, 68, 220, 40);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 26px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('STALL', cx, 89);
    } else if (t.aglFt < 450 && !t.onGround && flashOn) {
      ctx.fillStyle = '#d97706';
      ctx.fillRect(cx - 125, 68, 250, 40);
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 125, 68, 250, 40);
      ctx.fillStyle = '#090d16';
      ctx.font = '900 24px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TERRAIN', cx, 89);
    } else if (t.weather === 'imc-storm') {
      ctx.fillStyle = flashOn ? 'rgba(217, 119, 6, 0.92)' : 'rgba(180, 83, 9, 0.78)';
      ctx.fillRect(cx - 138, 66, 276, 30);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(cx - 138, 66, 276, 30);
      ctx.fillStyle = '#090d16';
      ctx.font = '900 17px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('IMC STORM · FLY G1000', cx, 82);
    }

    // --- 10. Bottom Garmin Softkey Strip ---
    drawSoftkeyBar(ctx, [
      'INSET',
      'PFD',
      'OBS',
      'CDI',
      'DME',
      'XPDR',
      'IDENT',
      'TMR/REF',
      'NRST',
      'ALERTS',
    ]);

    ctx.restore();
    pfd.texture.needsUpdate = true;
  }

  // =========================================================================
  // RIGHT SCREEN: GARMIN G1000 NXi MULTI-FUNCTION DISPLAY (EIS + REAL SAT MAP)
  // =========================================================================
  function renderMfd(elapsed: number, t: FlightTelemetry, nav: ActiveNavSolution): void {
    const ctx = mfd.ctx;
    const hasSatMap = Boolean(
      satelliteMapSource && hasDrawableDimensions(satelliteMapSource.image),
    );

    ctx.save();
    ctx.fillStyle = '#060a11';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    // --- 1. Top MFD Status Bar ---
    ctx.fillStyle = '#070c14';
    ctx.fillRect(0, 0, SCREEN_W, 52);
    ctx.strokeStyle = 'rgba(165, 198, 238, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 52);
    ctx.lineTo(SCREEN_W, 52);
    ctx.stroke();

    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e879f9';
    ctx.fillText(`DTK ${pad3(nav.bearingDeg)}°`, 18, 26);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`DIS ${nav.distanceNm.toFixed(1)} NM`, 150, 26);
    ctx.fillStyle = '#28c76f';
    ctx.fillText(`GS ${Math.round(t.tasKt)} KT`, 312, 26);
    ctx.fillStyle = '#eef5ff';
    ctx.textAlign = 'center';
    ctx.font = '800 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(hasSatMap ? 'SAT MAP — REAL EARTH & NEXRAD' : 'TOPO MAP — GRAND TOUR', 636, 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('TSIO-550-K 315HP', SCREEN_W - 14, 26);

    // --- 2. Left Vertical EIS (Engine Indication System — TSIO-550-K 315 HP) ---
    const eisW = 248;
    ctx.fillStyle = '#090f1a';
    ctx.fillRect(0, 52, eisW, 556);
    ctx.strokeStyle = 'rgba(165, 198, 238, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(eisW, 52);
    ctx.lineTo(eisW, 608);
    ctx.stroke();

    // Circular Arc RPM Gauge
    const rpmFrac = clamp((t.rpm - 800) / 1900, 0, 1);
    drawArcGauge(ctx, 124, 128, 56, rpmFrac, 'RPM', `${Math.round(t.rpm)}`, '#28c76f', 0.88);

    // Circular Arc Turbo-Normalized Manifold Pressure Gauge (maintains up to 36.5 inHg at high altitude)
    const turboBoost = t.altFt >= 20000 ? 2.1 : 0.6;
    const manIn = clamp(16.5 + t.throttle * 19.2 + turboBoost, 16.0, 36.5);
    const manFrac = clamp((manIn - 12) / 26, 0, 1);
    drawArcGauge(ctx, 124, 248, 56, manFrac, 'MAN IN', manIn.toFixed(1), '#38bdf8', 0.92);

    // % PWR Digital Readout
    const pctPower = Math.round(clamp(t.throttle * 96, 28, 100));
    ctx.fillStyle = '#0d1626';
    ctx.fillRect(18, 306, eisW - 36, 36);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.strokeRect(18, 306, eisW - 36, 36);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('% PWR', 28, 325);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${pctPower}%`, eisW - 28, 325);

    // Horizontal EIS Bar Gauges: FFLOW, TIT (Turbo Inlet Temp), OIL PSI, OIL TEMP, FUEL L/R
    const fflowGph = 10.4 + t.throttle * 9.8;
    const titF = 1320 + t.throttle * 310 + (t.altFt >= 20000 ? 55 : 0);
    const oilPsi = 54 + t.throttle * 13;
    const oilTempF = 180 + t.throttle * 22;

    drawHorizontalBar(
      ctx,
      18,
      356,
      eisW - 36,
      'FFLOW GPH',
      fflowGph.toFixed(1),
      (fflowGph - 6) / 16,
      '#28c76f',
    );
    drawHorizontalBar(
      ctx,
      18,
      404,
      eisW - 36,
      'TIT °F',
      `${Math.round(titF)}`,
      (titF - 1100) / 650,
      '#f59e0b',
    );
    drawHorizontalBar(
      ctx,
      18,
      452,
      eisW - 36,
      'OIL PSI',
      `${Math.round(oilPsi)}`,
      (oilPsi - 20) / 70,
      '#28c76f',
    );
    drawHorizontalBar(
      ctx,
      18,
      500,
      eisW - 36,
      'OIL °F',
      `${Math.round(oilTempF)}`,
      (oilTempF - 120) / 120,
      '#28c76f',
    );
    drawHorizontalBar(ctx, 18, 548, eisW - 36, 'FUEL L/R GAL', '42 / 42', 0.88, '#38bdf8');

    // --- 3. Right Live Real-Earth Satellite Moving Map ---
    const mapX = eisW + 2;
    const mapY = 54;
    const mapW = SCREEN_W - mapX - 2;
    const mapH = 552;
    const mapCx = mapX + mapW * 0.5;
    const mapCy = mapY + mapH * 0.54;

    // Stratospheric overview map scale: 25 NM outer ring (46.3 km radius) frames Alps, Fjords, SF Bay & Islands
    const rangeRingR = 205;
    const rangeNm = 25;
    const pxPerMeter = rangeRingR / (rangeNm * NM_TO_METERS);

    ctx.save();
    ctx.beginPath();
    ctx.rect(mapX, mapY, mapW, mapH);
    ctx.clip();

    // Deep maritime ocean fill outside atlas footprint
    ctx.fillStyle = '#071d3a';
    ctx.fillRect(mapX, mapY, mapW, mapH);

    // Track-up rotating world transform centered on aircraft position
    ctx.save();
    ctx.translate(mapCx, mapCy);
    ctx.rotate(-t.headingDeg * DEG_TO_RAD);

    ctx.imageSmoothingEnabled = true;

    if (satelliteMapSource && hasDrawableDimensions(satelliteMapSource.image)) {
      const spanW = (satelliteMapSource.maxX - satelliteMapSource.minX) * pxPerMeter;
      const spanH = (satelliteMapSource.maxZ - satelliteMapSource.minZ) * pxPerMeter;
      const imgLeft = (satelliteMapSource.minX - t.posX) * pxPerMeter;
      const imgTop = (satelliteMapSource.minZ - t.posZ) * pxPerMeter;
      ctx.drawImage(satelliteMapSource.image, imgLeft, imgTop, spanW, spanH);
    } else {
      const spanW = (WORLD_ATLAS_BOUNDS.maxX - WORLD_ATLAS_BOUNDS.minX) * pxPerMeter;
      const spanH = (WORLD_ATLAS_BOUNDS.maxZ - WORLD_ATLAS_BOUNDS.minZ) * pxPerMeter;
      const imgLeft = (WORLD_ATLAS_BOUNDS.minX - t.posX) * pxPerMeter;
      const imgTop = (WORLD_ATLAS_BOUNDS.minZ - t.posZ) * pxPerMeter;
      ctx.drawImage(getFallbackTopoCanvas(), imgLeft, imgTop, spanW, spanH);
    }

    // Subtle aviation glass contrast tint over satellite imagery so magenta route & ICAO tags pop
    ctx.fillStyle = 'rgba(5, 12, 24, 0.16)';
    ctx.fillRect(-mapW, -mapH, mapW * 2, mapH * 2);

    const toMapX = (wx: number) => (wx - t.posX) * pxPerMeter;
    const toMapY = (wz: number) => (wz - t.posZ) * pxPerMeter;

    // Live NEXRAD Weather Radar Overlay (Supercell IMC Core & Regional Storm Cells)
    if (t.weather === 'imc-storm') {
      // Dense supercell NEXRAD wall engulfing the aircraft in zero-visibility IMC penetration
      const supercells = [
        { ox: 0, oy: -4200, r: 22500, coreR: 9800, magR: 5200 },
        { ox: -11500, oy: -8200, r: 17500, coreR: 7800, magR: 4100 },
        { ox: 10800, oy: -6500, r: 18500, coreR: 8400, magR: 4600 },
        { ox: -6800, oy: 9400, r: 16500, coreR: 7200, magR: 3600 },
        { ox: 8200, oy: 11200, r: 17200, coreR: 7600, magR: 3800 },
      ];
      for (let i = 0; i < supercells.length; i += 1) {
        const sc = supercells[i];
        if (!sc) continue;
        const wobX = Math.sin(elapsed * 0.14 + i * 1.9) * 1400;
        const wobY = Math.cos(elapsed * 0.11 + i * 2.3) * 1200;
        const cxm = (sc.ox + wobX) * pxPerMeter;
        const cym = (sc.oy + wobY) * pxPerMeter;

        ctx.fillStyle = 'rgba(34, 197, 94, 0.34)';
        ctx.beginPath();
        ctx.arc(cxm, cym, sc.r * pxPerMeter, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(234, 179, 8, 0.44)';
        ctx.beginPath();
        ctx.arc(cxm + 4, cym - 3, sc.r * 0.68 * pxPerMeter, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(239, 68, 68, 0.58)';
        ctx.beginPath();
        ctx.arc(cxm + 6, cym - 5, sc.coreR * pxPerMeter, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(232, 121, 249, 0.64)';
        ctx.beginPath();
        ctx.arc(cxm + 8, cym - 6, sc.magR * pxPerMeter, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (
      t.weather === 'overcast-rain' ||
      t.weather === 'thunderstorm' ||
      t.weather === 'golden-cumulus'
    ) {
      const intensity =
        t.weather === 'thunderstorm' ? 1.0 : t.weather === 'overcast-rain' ? 0.72 : 0.28;
      const driftX = (elapsed * 32) % 12000;
      const driftZ = (elapsed * 18) % 12000;
      const cells = [
        { wx: -4500, wz: -14500, r: 7800, sev: 0.96 }, // Swiss Alps ridge cell
        { wx: -34000, wz: -10500, r: 8400, sev: 0.88 }, // Norwegian Fjords squall
        { wx: 9500, wz: 34000, r: 7400, sev: 0.82 }, // SF Bay coastal cell
        { wx: -16000, wz: 14000, r: 9200, sev: 0.92 }, // Ocean Strait front
        { wx: -41000, wz: 34000, r: 8600, sev: 0.76 }, // Open Ocean convective cluster
      ];
      for (let i = 0; i < cells.length; i += 1) {
        const c = cells[i];
        if (!c) continue;
        const cxm = toMapX(c.wx + Math.sin(elapsed * 0.04 + i) * 1400 + driftX - 6000);
        const cym = toMapY(c.wz + Math.cos(elapsed * 0.035 + i * 1.4) * 1200 + driftZ - 6000);
        const radPx = c.r * pxPerMeter;

        ctx.fillStyle = `rgba(34, 197, 94, ${0.26 * intensity})`;
        ctx.beginPath();
        ctx.arc(cxm, cym, radPx, 0, Math.PI * 2);
        ctx.fill();

        if (intensity > 0.45) {
          ctx.fillStyle = `rgba(234, 179, 8, ${0.38 * intensity * c.sev})`;
          ctx.beginPath();
          ctx.arc(cxm + radPx * 0.12, cym - radPx * 0.08, radPx * 0.56, 0, Math.PI * 2);
          ctx.fill();
        }
        if (t.weather === 'thunderstorm' && c.sev > 0.78) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.58)';
          ctx.beginPath();
          ctx.arc(cxm + radPx * 0.16, cym - radPx * 0.1, radPx * 0.28, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Magenta Grand Tour Flight Plan Corridor
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
      const wp = GRAND_TOUR_WAYPOINTS[i];
      if (!wp) continue;
      const mx = toMapX(wp.x);
      const my = toMapY(wp.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.stroke();

    // Real ICAO Region Airport/Reference Markers (LSZS / ENAL / KSFO)
    const icaoAnchors = [
      {
        icao: REAL_EARTH_REGIONS['swiss-alps'].icao,
        x: REAL_EARTH_REGIONS['swiss-alps'].worldCenter.x + 2800,
        z: REAL_EARTH_REGIONS['swiss-alps'].worldCenter.z + 3200,
      },
      {
        icao: REAL_EARTH_REGIONS['norwegian-fjords'].icao,
        x: REAL_EARTH_REGIONS['norwegian-fjords'].worldCenter.x - 2400,
        z: REAL_EARTH_REGIONS['norwegian-fjords'].worldCenter.z + 3000,
      },
      {
        icao: REAL_EARTH_REGIONS['sf-bay'].icao,
        x: REAL_EARTH_REGIONS['sf-bay'].worldCenter.x + 2600,
        z: REAL_EARTH_REGIONS['sf-bay'].worldCenter.z + 3200,
      },
    ];

    for (let i = 0; i < icaoAnchors.length; i += 1) {
      const ap = icaoAnchors[i];
      if (!ap) continue;
      const ax = toMapX(ap.x);
      const ay = toMapY(ap.z);
      ctx.save();
      ctx.translate(ax, ay);
      ctx.fillStyle = '#0284c7';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(t.headingDeg * DEG_TO_RAD);
      ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
      ctx.fillRect(11, -9, 46, 18);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(ap.icao, 15, 0);
      ctx.restore();
    }

    // Grand Tour Waypoint Diamonds & Upright Labels (JUNGFRAU, GEIRANGER, GOLDENGATE, PACIFIC...)
    for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
      const wp = GRAND_TOUR_WAYPOINTS[i];
      if (!wp) continue;
      const mx = toMapX(wp.x);
      const my = toMapY(wp.z);
      const isActive = wp.name === nav.waypointName;

      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(t.headingDeg * DEG_TO_RAD);

      ctx.fillStyle = isActive ? '#f0abfc' : '#e879f9';
      ctx.strokeStyle = '#070c14';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 7);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const labelW = wp.name.length * 8.4 + 10;
      ctx.fillStyle = 'rgba(7, 12, 22, 0.78)';
      ctx.fillRect(10, -10, labelW, 20);
      ctx.fillStyle = isActive ? '#f5d0fe' : '#f8fafc';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(wp.name, 14, 0);
      ctx.restore();
    }

    ctx.restore(); // End track-up map world transform

    // Fixed Map Range Ring (25 NM) & 12.5 NM Inner Dashed Ring
    ctx.strokeStyle = 'rgba(226, 238, 255, 0.68)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(mapCx, mapCy, rangeRingR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(226, 238, 255, 0.34)';
    ctx.beginPath();
    ctx.arc(mapCx, mapCy, rangeRingR * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Range badge ("25 NM") on ring
    ctx.fillStyle = '#070c14';
    ctx.fillRect(mapCx - rangeRingR - 22, mapCy - 12, 60, 24);
    ctx.strokeStyle = 'rgba(200, 224, 255, 0.55)';
    ctx.strokeRect(mapCx - rangeRingR - 22, mapCy - 12, 60, 24);
    ctx.fillStyle = '#f0f6ff';
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('25 NM', mapCx - rangeRingR + 8, mapCy);

    // Crisp White Cirrus Airplane Symbol centered on map
    ctx.save();
    ctx.translate(mapCx, mapCy);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#070c14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(4, -6);
    ctx.lineTo(22, 3);
    ctx.lineTo(22, 8);
    ctx.lineTo(4, 5);
    ctx.lineTo(4, 15);
    ctx.lineTo(11, 20);
    ctx.lineTo(-11, 20);
    ctx.lineTo(-4, 15);
    ctx.lineTo(-4, 5);
    ctx.lineTo(-22, 8);
    ctx.lineTo(-22, 3);
    ctx.lineTo(-4, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Top-left & Top-right Map Overlays (TRK UP, SAT/TOPO badge, NEXRAD Legend)
    ctx.fillStyle = 'rgba(7, 12, 20, 0.84)';
    ctx.fillRect(mapX + 12, mapY + 10, 154, 28);
    ctx.strokeStyle = 'rgba(200, 224, 255, 0.45)';
    ctx.strokeRect(mapX + 12, mapY + 10, 154, 28);
    ctx.fillStyle = '#f0f6ff';
    ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(hasSatMap ? 'TRK UP · SAT' : 'TRK UP · TOPO', mapX + 89, mapY + 24);

    if (
      t.weather === 'overcast-rain' ||
      t.weather === 'thunderstorm' ||
      t.weather === 'imc-storm'
    ) {
      const hasMagenta = t.weather === 'imc-storm';
      const boxW = hasMagenta ? 168 : 144;
      ctx.fillStyle = 'rgba(7, 12, 20, 0.86)';
      ctx.fillRect(mapX + mapW - boxW - 12, mapY + 10, boxW, 30);
      ctx.strokeStyle = hasMagenta ? 'rgba(232, 121, 249, 0.65)' : 'rgba(56, 189, 248, 0.55)';
      ctx.strokeRect(mapX + mapW - boxW - 12, mapY + 10, boxW, 30);
      ctx.fillStyle = hasMagenta ? '#f0abfc' : '#38bdf8';
      ctx.textAlign = 'left';
      ctx.fillText('NEXRAD', mapX + mapW - boxW - 2, mapY + 25);
      const swatchStart = mapX + mapW - (hasMagenta ? 96 : 76);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(swatchStart, mapY + 18, 16, 14);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(swatchStart + 20, mapY + 18, 16, 14);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(swatchStart + 40, mapY + 18, 16, 14);
      if (hasMagenta) {
        ctx.fillStyle = '#e879f9';
        ctx.fillRect(swatchStart + 60, mapY + 18, 16, 14);
      }
    }

    ctx.restore(); // End map clip

    // --- 4. Bottom MFD Softkey Strip ---
    drawSoftkeyBar(ctx, [
      'ENGINE',
      'SAT MAP',
      'NEXRAD',
      'TOPO',
      'TRFC',
      'CHKLIST',
      'WPT',
      'PROC',
      'MENU',
      'BACK',
    ]);

    ctx.restore();
    mfd.texture.needsUpdate = true;
  }

  function update(
    dt: number,
    elapsed: number,
    telemetry: FlightTelemetry,
    isCockpitView = true,
  ): void {
    if (disposed) return;

    if (isCockpitView && !wasCockpitView) {
      forceRedraw = true;
    }
    wasCockpitView = isCockpitView;

    if (telemetry.radioStation !== lastRadioStation || telemetry.radioState !== lastRadioState) {
      lastRadioStation = telemetry.radioStation;
      lastRadioState = telemetry.radioState;
      forceRedraw = true;
    }

    const interval = isCockpitView ? UPDATE_INTERVAL_SEC : 1.0;
    accumulator += Math.max(0, dt);
    if (hasRenderedOnce && !forceRedraw && accumulator < interval) return;
    accumulator = accumulator % interval;
    hasRenderedOnce = true;
    forceRedraw = false;

    const nav = computeActiveNavSolution(telemetry);
    renderPfd(elapsed, telemetry, nav);
    renderMfd(elapsed, telemetry, nav);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    satelliteMapSource = null;
    pfd.texture.dispose();
    mfd.texture.dispose();
    pfd.canvas.width = 0;
    pfd.canvas.height = 0;
    mfd.canvas.width = 0;
    mfd.canvas.height = 0;
    if (fallbackTopoCanvas) {
      fallbackTopoCanvas.width = 0;
      fallbackTopoCanvas.height = 0;
      fallbackTopoCanvas = null;
    }
  }

  return {
    pfdTexture: pfd.texture,
    mfdTexture: mfd.texture,
    setSatelliteMapSource,
    update,
    dispose,
  };
}

function drawSoftkeyBar(ctx: CanvasRenderingContext2D, labels: readonly string[]): void {
  const y = 608;
  const h = 32;
  const keyW = SCREEN_W / labels.length;
  ctx.fillStyle = '#060a12';
  ctx.fillRect(0, y, SCREEN_W, h);
  ctx.strokeStyle = 'rgba(175, 206, 244, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(SCREEN_W, y);
  ctx.stroke();

  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < labels.length; i += 1) {
    const x = i * keyW;
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
      ctx.stroke();
    }
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(labels[i] ?? '', x + keyW * 0.5, y + h * 0.5 + 1);
  }
}

function drawArcGauge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  frac: number,
  title: string,
  valueText: string,
  accentColor: string,
  redlineFrac: number,
): void {
  const startAngle = Math.PI * 0.82;
  const sweepAngle = Math.PI * 1.36;
  const endAngle = startAngle + sweepAngle;
  const valAngle = startAngle + clamp(frac, 0, 1) * sweepAngle;

  ctx.lineWidth = 9;
  ctx.strokeStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle);
  ctx.stroke();

  ctx.strokeStyle = accentColor;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle + sweepAngle * 0.25, startAngle + sweepAngle * redlineFrac);
  ctx.stroke();

  ctx.strokeStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle + sweepAngle * redlineFrac, endAngle);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(valAngle);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(radius + 3, 0);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, cx, cy - 12);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(valueText, cx, cy + 18);
}

function drawHorizontalBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  valueText: string,
  frac: number,
  color: string,
): void {
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(label, x, y + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(valueText, x + w, y + 8);

  const barY = y + 20;
  const barH = 10;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(x, barY, w, barH);
  ctx.fillStyle = color;
  ctx.fillRect(x, barY, w * clamp(frac, 0.04, 1), barH);

  const pipX = x + w * clamp(frac, 0.04, 0.98);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(pipX - 2, barY - 2, 4, barH + 4);
}

import * as THREE from 'three/webgpu';
import {
  AIRCRAFT_MATERIALS,
  AIRCRAFT_NODES,
  CAMERA_MODE_BY_SHOT,
  CRUISE_ALTITUDE_FT,
  CRUISE_ALTITUDE_METERS,
  CRUISE_DEFAULT_TAS_KT,
  CRUISE_ISA_OAT_C,
  CRUISE_MAX_TAS_KT,
  CRUISE_MIN_TAS_KT,
  METERS_TO_FEET,
  REAL_EARTH_REGIONS,
  REGION_SPAWNS,
  WORLD_ATLAS_BOUNDS,
  type CameraMode,
  type FlightDynamicsHandle,
  type FlightDynamicsUpdateInput,
  type FlightTelemetry,
  type RegionPreset,
  type WeatherPreset,
} from './types';

export interface CreateFlightDynamicsOptions {
  domElement: HTMLElement;
  /** Real-DEM terrain height sampler in meters (y = 0 m sea level). */
  sampleElevation: (x: number, z: number) => number;
  initialRegion?: RegionPreset;
  initialCameraMode?: CameraMode;
  initialAutopilot?: boolean;
  onCameraModeChange?: (mode: CameraMode) => void;
  onAutopilotChange?: (enabled: boolean) => void;
  onFlapsChange?: (flaps: number) => void;
  onRegionChange?: (region: RegionPreset) => void;
}

export interface GrandTourWaypoint {
  readonly name: string;
  readonly icao: string;
  readonly region: RegionPreset;
  readonly x: number;
  readonly z: number;
}

/**
 * Continuous closed-loop Grand Tour across all 3 stitched real-Earth regions & ocean straits:
 * Swiss Alps (Jungfrau / Lake Brienz) -> Alpine-Fjord Ridge -> Norwegian Fjords (Geirangerfjord)
 * -> Open Ocean Cloud Sea -> San Francisco Bay (Golden Gate / Marin Headlands) -> Ocean Strait -> Swiss Alps.
 */
export const GRAND_TOUR_WAYPOINTS: readonly GrandTourWaypoint[] = [
  { name: 'JUNGFRAU', icao: 'LSZS', region: 'swiss-alps', x: 0, z: -12000 },
  { name: 'ALP-RIDGE', icao: 'ENAL', region: 'norwegian-fjords', x: -17500, z: -13500 },
  { name: 'GEIRANGER', icao: 'ENAL', region: 'norwegian-fjords', x: -36000, z: -12000 },
  { name: 'PACIFIC', icao: 'KOCN', region: 'open-ocean', x: -44000, z: 38000 },
  { name: 'GOLDENGATE', icao: 'KSFO', region: 'sf-bay', x: 12000, z: 36000 },
  { name: 'STRAIT', icao: 'LSZS', region: 'swiss-alps', x: 11500, z: 12500 },
] as const;

/** Back-compat alias for Grand Tour waypoints. */
export const SCENIC_TOUR_WAYPOINTS = GRAND_TOUR_WAYPOINTS;

const GRAVITY = 9.80665;
const GAS_CONSTANT_AIR = 287.05;
const MPS_TO_KT = 1.94384449;
const KT_TO_MPS = 1 / MPS_TO_KT;
const MPS_TO_FPM = 196.850394;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** ISA standard atmosphere constants (troposphere 0–11 km & lower stratosphere 11–20 km). */
const ISA_SEA_LEVEL_TEMP_K = 288.15;
const ISA_TROPOPAUSE_M = 11000;
const ISA_TROPOPAUSE_TEMP_K = 216.65; // -56.5°C
const ISA_LAPSE_K_PER_M = 0.0065;
const ISA_DENSITY_EXP = 4.25588;
const ISA_TROPOPAUSE_SIGMA = Math.pow(
  ISA_TROPOPAUSE_TEMP_K / ISA_SEA_LEVEL_TEMP_K,
  ISA_DENSITY_EXP,
);
const STD_BARO_INHG = 29.92;

/** Cirrus SR22T G7 coordinated banking envelope (strict level-altitude turning spec #224). */
const MAX_MANUAL_BANK_RAD = 38 * DEG_TO_RAD;
const MAX_AUTOPILOT_BANK_RAD = 24 * DEG_TO_RAD;
const TERRAIN_CLEARANCE_M = 220;
const HARD_TERRAIN_FLOOR_M = 65;

const CAMERA_FAR_CLIP = 360000; // Covers 325 km stratospheric curved-Earth ocean horizon cleanly
const DEFAULT_PILOT_EYE_LOCAL = new THREE.Vector3(-0.255, 0.46, -0.05);
const WORLD_UP = new THREE.Vector3(0, 1, 0);

interface ArticulatedNodeRef {
  readonly object: THREE.Object3D;
  readonly restRotation: THREE.Euler;
}

interface LightEmissiveRef {
  readonly material: THREE.MeshStandardMaterial;
  readonly baseEmissiveIntensity: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Exact ISA air-density ratio sigma = rho / rho0 and Outside Air Temperature (deg C)
 * across troposphere (0–11 km) and lower stratosphere (11–20 km).
 * At 12,000 m (39,370 ft / FL394): sqrt(sigma) ≈ 0.504 (213 KTAS -> ~107 KIAS), OAT = -56°C.
 */
function sampleIsaAtmosphere(altitudeMeters: number): { sigma: number; oatC: number } {
  const h = clamp(altitudeMeters, 0, 20000);
  if (h <= ISA_TROPOPAUSE_M) {
    const tempRatio = Math.max(0.5, 1 - (ISA_LAPSE_K_PER_M * h) / ISA_SEA_LEVEL_TEMP_K);
    const sigma = Math.pow(tempRatio, ISA_DENSITY_EXP);
    const oatC = 15 - (h * METERS_TO_FEET * 1.98) / 1000;
    return { sigma, oatC };
  }
  const dh = h - ISA_TROPOPAUSE_M;
  const sigma =
    ISA_TROPOPAUSE_SIGMA * Math.exp((-GRAVITY * dh) / (GAS_CONSTANT_AIR * ISA_TROPOPAUSE_TEMP_K));
  return { sigma, oatC: CRUISE_ISA_OAT_C };
}

function getWeatherTurbulenceScale(weather: WeatherPreset): number {
  switch (weather) {
    case 'clear-alpine':
      return 0.16;
    case 'golden-cumulus':
      return 0.32;
    case 'overcast-rain':
      return 0.68;
    case 'thunderstorm':
      return 1.18;
    case 'imc-storm':
      return 1.52;
  }
}

/**
 * Multi-frequency irrational-ratio atmospheric turbulence signal (deterministic, allocation-free).
 */
function sampleTurbulence(t: number, phase: number): number {
  return (
    Math.sin(t * 1.13 + phase) * 0.46 +
    Math.sin(t * 2.47 + phase * 1.71) * 0.31 +
    Math.sin(t * 4.91 + phase * 2.39) * 0.16 +
    Math.sin(t * 9.17 + phase * 0.63) * 0.07
  );
}

/**
 * Determines which stitched Real-Earth region the aircraft is currently flying over.
 */
function detectRegionAtPosition(x: number, z: number): RegionPreset {
  const landRegions = [
    REAL_EARTH_REGIONS['swiss-alps'],
    REAL_EARTH_REGIONS['norwegian-fjords'],
    REAL_EARTH_REGIONS['sf-bay'],
  ];

  let bestRegion: RegionPreset = 'open-ocean';
  let bestDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < landRegions.length; i += 1) {
    const reg = landRegions[i];
    if (!reg) continue;
    const half = reg.sizeMeters * 0.54;
    const dx = x - reg.worldCenter.x;
    const dz = z - reg.worldCenter.z;
    if (Math.abs(dx) <= half && Math.abs(dz) <= half) {
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist) {
        bestDist = dist;
        bestRegion = reg.id;
      }
    }
  }

  return bestRegion;
}

/**
 * 6-DoF Cirrus SR22T G7 fixed-altitude stratospheric (12,000 m / FL394) level-cruise aerodynamics,
 * articulated 21-node control-surface driver, and 5-camera cinematic director.
 */
export function createFlightDynamics(options: CreateFlightDynamicsOptions): FlightDynamicsHandle {
  const {
    domElement,
    sampleElevation,
    initialRegion = 'swiss-alps',
    initialCameraMode = 'chase',
    initialAutopilot = true,
    onCameraModeChange,
    onAutopilotChange,
    onFlapsChange,
    onRegionChange,
  } = options;

  // Aircraft spatial state (right-handed Y-up; nose -Z, starboard +X, up +Y)
  const aircraftPosition = new THREE.Vector3();
  const aircraftVelocity = new THREE.Vector3();
  const aircraftQuaternion = new THREE.Quaternion();
  const aircraftEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Core kinematic state (locked fixed level cruise at 12,000 m / FL394)
  let cameraMode: CameraMode = initialCameraMode;
  let autopilot = initialAutopilot;
  let currentRegion: RegionPreset = initialRegion;
  let lastSyncedRegionInput: RegionPreset = initialRegion;

  let yawRad = 0; // +yaw turns nose left (CCW from above); 0 = North (-Z)
  let bankRightRad = 0; // +bankRight drops starboard wing (+X) down & turns right
  let pitchRad = 0; // Held strictly level + subtle atmospheric micro-trim only
  let verticalSpeedMps = 0;

  let speedMps = CRUISE_DEFAULT_TAS_KT * KT_TO_MPS;
  let targetSpeedKt = CRUISE_DEFAULT_TAS_KT;
  let throttle = 0.78;
  let rpm = 2500;
  let flapsTarget = 0;
  let flapsActual = 0;

  let aileronDeflection = 0;
  let rudderDeflection = 0;
  let elevatorDeflection = 0;
  let propAngleRad = 0;
  let propBlurAngleRad = 0;
  let gLoadSmoothed = 1.0;

  // Grand Tour Autopilot state
  let activeWaypointIndex = 0;

  // Camera rig & interactive orbit / cockpit freelook state
  let orbitYawOffset = 0;
  let orbitPitchOffset = 0;
  let orbitZoomScale = 1.0;

  let cockpitYawRad = 0; // Authentic left captain seat looking straight ahead over PFD & side-yoke
  let cockpitPitchRad = -6.4 * DEG_TO_RAD;
  let cockpitTargetYawRad = cockpitYawRad;
  let cockpitTargetPitchRad = cockpitPitchRad;

  let smoothChaseYaw = 0;
  let smoothChaseBank = 0;
  let cameraInitialized = false;

  const smoothCamOffset = new THREE.Vector3();
  const smoothTargetOffset = new THREE.Vector3();
  const pilotEyeLocal = DEFAULT_PILOT_EYE_LOCAL.clone();
  const headInertiaLocal = new THREE.Vector3();

  // Attached aircraft hierarchy & cached articulated nodes
  let aircraftRoot: THREE.Object3D | null = null;
  const articulatedNodes = new Map<string, ArticulatedNodeRef>();
  let propBlurMaterial: THREE.MeshStandardMaterial | null = null;
  const propBladeMaterials: THREE.MeshStandardMaterial[] = [];
  const strobeMaterials: LightEmissiveRef[] = [];
  const navMaterials: LightEmissiveRef[] = [];
  const landingMaterials: LightEmissiveRef[] = [];

  // Input state
  const keysDown = new Set<string>();
  let isDragging = false;
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let disposed = false;

  // Reusable scratch math objects (zero per-frame heap allocations)
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpVecA = new THREE.Vector3();
  const tmpVecB = new THREE.Vector3();
  const tmpVecC = new THREE.Vector3();
  const tmpQuatA = new THREE.Quaternion();
  const tmpEulerA = new THREE.Euler(0, 0, 0, 'YXZ');

  // Latest telemetry snapshot
  const initialIsa = sampleIsaAtmosphere(CRUISE_ALTITUDE_METERS);
  const telemetry: FlightTelemetry = {
    iasKt: CRUISE_DEFAULT_TAS_KT * Math.sqrt(initialIsa.sigma),
    tasKt: CRUISE_DEFAULT_TAS_KT,
    altFt: CRUISE_ALTITUDE_FT,
    aglFt: CRUISE_ALTITUDE_FT - 2600,
    vsiFpm: 0,
    headingDeg: 340,
    pitchDeg: 0,
    rollDeg: 0,
    throttle,
    rpm: 2500,
    aoaDeg: 2.2,
    gLoad: 1.0,
    flaps: 0,
    stall: false,
    onGround: false,
    weather: 'golden-cumulus',
    inCloud: 0,
    posX: REGION_SPAWNS[initialRegion].x,
    posY: CRUISE_ALTITUDE_METERS,
    posZ: REGION_SPAWNS[initialRegion].z,
    region: initialRegion,
    oatC: initialIsa.oatC,
    baroInHg: STD_BARO_INHG,
    activeWaypoint: REGION_SPAWNS[initialRegion].waypointName,
  };

  function headingDegFromYaw(y: number): number {
    const deg = (-y * RAD_TO_DEG) % 360;
    return deg < 0 ? deg + 360 : deg;
  }

  function syncAircraftTransform(): void {
    aircraftEuler.set(pitchRad, yawRad, -bankRightRad, 'YXZ');
    aircraftQuaternion.setFromEuler(aircraftEuler);

    const fx = -Math.sin(yawRad);
    const fz = -Math.cos(yawRad);
    aircraftVelocity.set(fx * speedMps, verticalSpeedMps, fz * speedMps);

    if (aircraftRoot) {
      aircraftRoot.position.copy(aircraftPosition);
      aircraftRoot.quaternion.copy(aircraftQuaternion);
    }
  }

  function selectNearestTourWaypoint(): number {
    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    const fx = -Math.sin(yawRad);
    const fz = -Math.cos(yawRad);

    for (let i = 0; i < GRAND_TOUR_WAYPOINTS.length; i += 1) {
      const wp = GRAND_TOUR_WAYPOINTS[i];
      if (!wp) continue;
      const dx = wp.x - aircraftPosition.x;
      const dz = wp.z - aircraftPosition.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1800) continue;
      const dot = (dx * fx + dz * fz) / Math.max(1, dist);
      const score = dist * (1.48 - dot * 0.68);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function waypointIndexForRegion(region: RegionPreset): number {
    switch (region) {
      case 'swiss-alps':
        return 0; // JUNGFRAU
      case 'norwegian-fjords':
        return 2; // GEIRANGER
      case 'sf-bay':
        return 4; // GOLDENGATE
      case 'open-ocean':
        return 4; // Head from Pacific across Golden Gate & Strait
    }
  }

  function computeThrottleForTas(tasKt: number): number {
    const span = Math.max(1, CRUISE_MAX_TAS_KT - CRUISE_MIN_TAS_KT);
    return clamp(0.32 + ((tasKt - CRUISE_MIN_TAS_KT) / span) * 0.64, 0.24, 1.0);
  }

  function setRegion(region: RegionPreset): void {
    const spawn = REGION_SPAWNS[region] ?? REGION_SPAWNS['swiss-alps'];
    const changed = currentRegion !== spawn.id;
    currentRegion = spawn.id;
    lastSyncedRegionInput = spawn.id;

    const groundY = Math.max(0, sampleElevation(spawn.x, spawn.z));
    const safeY = Math.max(CRUISE_ALTITUDE_METERS, groundY + TERRAIN_CLEARANCE_M);

    aircraftPosition.set(spawn.x, safeY, spawn.z);
    yawRad = spawn.yaw;
    bankRightRad = 0;
    pitchRad = 0;
    verticalSpeedMps = 0;

    targetSpeedKt = CRUISE_DEFAULT_TAS_KT;
    speedMps = targetSpeedKt * KT_TO_MPS;
    throttle = computeThrottleForTas(targetSpeedKt);
    rpm = 2500;

    flapsTarget = spawn.flaps;
    flapsActual = spawn.flaps;
    aileronDeflection = 0;
    rudderDeflection = 0;
    elevatorDeflection = 0;
    gLoadSmoothed = 1.0;

    activeWaypointIndex = waypointIndexForRegion(spawn.id);

    smoothChaseYaw = yawRad;
    smoothChaseBank = 0;
    orbitYawOffset = 0;
    orbitPitchOffset = 0;
    orbitZoomScale = 1.0;
    cameraInitialized = false;

    syncAircraftTransform();
    onFlapsChange?.(flapsTarget);
    if (changed) {
      onRegionChange?.(spawn.id);
    }
  }

  function setCameraMode(mode: CameraMode): void {
    if (cameraMode === mode) return;
    cameraMode = mode;
    orbitYawOffset = 0;
    orbitPitchOffset = 0;
    orbitZoomScale = 1.0;
    if (mode === 'cockpit') {
      cockpitTargetYawRad = 0;
      cockpitTargetPitchRad = -6.4 * DEG_TO_RAD;
      cockpitYawRad = cockpitTargetYawRad;
      cockpitPitchRad = cockpitTargetPitchRad;
    }
    cameraInitialized = false;
    onCameraModeChange?.(mode);
  }

  function setAutopilot(enabled: boolean): void {
    if (autopilot === enabled) return;
    autopilot = enabled;
    if (enabled) {
      activeWaypointIndex = selectNearestTourWaypoint();
    }
    onAutopilotChange?.(enabled);
  }

  function setFlaps(flaps: number): void {
    const next = clamp(flaps, 0, 1);
    if (Math.abs(flapsTarget - next) < 0.001) return;
    flapsTarget = next;
    onFlapsChange?.(next);
  }

  function setCockpitLook(yawDeg: number, pitchDeg: number): void {
    cockpitTargetYawRad = clamp(yawDeg, -78, 78) * DEG_TO_RAD;
    cockpitTargetPitchRad = clamp(pitchDeg, -34, 38) * DEG_TO_RAD;
    cockpitYawRad = cockpitTargetYawRad;
    cockpitPitchRad = cockpitTargetPitchRad;
  }

  function attachAircraft(root: THREE.Object3D): void {
    aircraftRoot = root;
    articulatedNodes.clear();
    propBladeMaterials.length = 0;
    strobeMaterials.length = 0;
    navMaterials.length = 0;
    landingMaterials.length = 0;
    propBlurMaterial = null;
    pilotEyeLocal.copy(DEFAULT_PILOT_EYE_LOCAL);

    const trackedNodeNames = new Set<string>([
      AIRCRAFT_NODES.Prop_Hub,
      AIRCRAFT_NODES.Prop_BlurDisk,
      AIRCRAFT_NODES.Aileron_L,
      AIRCRAFT_NODES.Aileron_R,
      AIRCRAFT_NODES.Elevator,
      AIRCRAFT_NODES.Rudder,
      AIRCRAFT_NODES.Flap_L,
      AIRCRAFT_NODES.Flap_R,
      AIRCRAFT_NODES.Yoke_L,
      AIRCRAFT_NODES.Yoke_R,
      AIRCRAFT_NODES.Throttle_Lever,
      AIRCRAFT_NODES.NavLight_Port,
      AIRCRAFT_NODES.NavLight_Stbd,
      AIRCRAFT_NODES.NavLight_Tail,
      AIRCRAFT_NODES.LandingLight_L,
      AIRCRAFT_NODES.LandingLight_R,
      AIRCRAFT_NODES.Pilot_Eye_Anchor,
    ]);

    root.updateMatrixWorld(true);
    const rootInverse = root.matrixWorld.clone().invert();

    root.traverse((obj) => {
      if (trackedNodeNames.has(obj.name)) {
        articulatedNodes.set(obj.name, {
          object: obj,
          restRotation: obj.rotation.clone(),
        });
      }

      if (obj.name === AIRCRAFT_NODES.Pilot_Eye_Anchor) {
        const worldPos = new THREE.Vector3();
        obj.getWorldPosition(worldPos);
        pilotEyeLocal.copy(worldPos).applyMatrix4(rootInverse);
      }

      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!(mat instanceof THREE.MeshStandardMaterial)) continue;

          if (
            obj.name === AIRCRAFT_NODES.Prop_BlurDisk ||
            mat.name === AIRCRAFT_MATERIALS.Mat_PropBlur
          ) {
            propBlurMaterial = mat;
            mat.transparent = true;
            mat.depthWrite = false;
          } else if (
            mat.name === AIRCRAFT_MATERIALS.Mat_PropBlade ||
            mat.name === AIRCRAFT_MATERIALS.Mat_PropTip
          ) {
            mat.transparent = true;
            mat.depthWrite = false;
            if (!propBladeMaterials.includes(mat)) {
              propBladeMaterials.push(mat);
            }
          }

          if (
            obj.name === AIRCRAFT_NODES.NavLight_Tail ||
            mat.name === AIRCRAFT_MATERIALS.Mat_NavWhite
          ) {
            strobeMaterials.push({
              material: mat,
              baseEmissiveIntensity: Math.max(0.8, mat.emissiveIntensity || 1.2),
            });
          } else if (
            obj.name === AIRCRAFT_NODES.NavLight_Port ||
            obj.name === AIRCRAFT_NODES.NavLight_Stbd ||
            mat.name === AIRCRAFT_MATERIALS.Mat_NavRed ||
            mat.name === AIRCRAFT_MATERIALS.Mat_NavGreen
          ) {
            navMaterials.push({
              material: mat,
              baseEmissiveIntensity: Math.max(1.0, mat.emissiveIntensity || 1.5),
            });
          } else if (
            obj.name === AIRCRAFT_NODES.LandingLight_L ||
            obj.name === AIRCRAFT_NODES.LandingLight_R ||
            mat.name === AIRCRAFT_MATERIALS.Mat_LandingBeam
          ) {
            landingMaterials.push({
              material: mat,
              baseEmissiveIntensity: Math.max(1.0, mat.emissiveIntensity || 1.8),
            });
          }
        }
      }
    });

    syncAircraftTransform();
  }

  function updateArticulatedNodes(dt: number, elapsed: number, weather: WeatherPreset): void {
    // 1. Propeller hub + translucent radial motion-blur disk
    const propOmega = (rpm / 60) * Math.PI * 2;
    propAngleRad = (propAngleRad + propOmega * dt) % (Math.PI * 2);
    propBlurAngleRad = (propBlurAngleRad + propOmega * 0.21 * dt) % (Math.PI * 2);

    const propHub = articulatedNodes.get(AIRCRAFT_NODES.Prop_Hub);
    if (propHub) {
      propHub.object.rotation.set(
        propHub.restRotation.x,
        propHub.restRotation.y,
        propHub.restRotation.z + propAngleRad,
      );
    }

    const propBlur = articulatedNodes.get(AIRCRAFT_NODES.Prop_BlurDisk);
    const rpmNorm = clamp((rpm - 800) / 1750, 0, 1);

    // Fade solid 3D prop blades & tips to ~0.14 exterior / ~0.07 cockpit above 1,400 RPM while keeping chrome spinner solid
    const bladeFade = clamp((rpm - 900) / 650, 0, 1);
    const minBladeOpacity = cameraMode === 'cockpit' ? 0.07 : 0.14;
    const bladeOpacity = 1.0 - bladeFade * (1.0 - minBladeOpacity);
    for (let i = 0; i < propBladeMaterials.length; i += 1) {
      const mat = propBladeMaterials[i];
      if (mat) {
        mat.opacity = bladeOpacity;
      }
    }

    if (propBlur) {
      propBlur.object.rotation.set(
        propBlur.restRotation.x,
        propBlur.restRotation.y,
        propBlur.restRotation.z - propBlurAngleRad,
      );
      if (propBlurMaterial) {
        const maxOpacity = cameraMode === 'cockpit' ? 0.42 : 0.86;
        propBlurMaterial.opacity = 0.22 + rpmNorm * (maxOpacity - 0.22);
      }
    }

    // 2. Opposing Ailerons (+aileronDeflection = roll right)
    const aileronL = articulatedNodes.get(AIRCRAFT_NODES.Aileron_L);
    if (aileronL) {
      aileronL.object.rotation.x = aileronL.restRotation.x - aileronDeflection * 0.34;
    }
    const aileronR = articulatedNodes.get(AIRCRAFT_NODES.Aileron_R);
    if (aileronR) {
      aileronR.object.rotation.x = aileronR.restRotation.x + aileronDeflection * 0.34;
    }

    // 3. Elevator (subtle automatic altitude-hold trim)
    const elevator = articulatedNodes.get(AIRCRAFT_NODES.Elevator);
    if (elevator) {
      elevator.object.rotation.x = elevator.restRotation.x + elevatorDeflection * 0.18;
    }

    // 4. Rudder (auto-coordinated yaw + Q/E trim)
    const rudder = articulatedNodes.get(AIRCRAFT_NODES.Rudder);
    if (rudder) {
      rudder.object.rotation.y = rudder.restRotation.y - rudderDeflection * 0.32;
    }

    // 5. Slotted Flaps (0 -> 100% downward deflection)
    const flapAngle = flapsActual * 0.56;
    const flapL = articulatedNodes.get(AIRCRAFT_NODES.Flap_L);
    if (flapL) {
      flapL.object.rotation.x = flapL.restRotation.x - flapAngle;
    }
    const flapR = articulatedNodes.get(AIRCRAFT_NODES.Flap_R);
    if (flapR) {
      flapR.object.rotation.x = flapR.restRotation.x - flapAngle;
    }

    // 6. Dual Cirrus Side-Mounted Yokes
    const yokeRoll = -aileronDeflection * 0.42;
    const yokePitch = elevatorDeflection * 0.1;
    const yokeL = articulatedNodes.get(AIRCRAFT_NODES.Yoke_L);
    if (yokeL) {
      yokeL.object.rotation.set(
        yokeL.restRotation.x + yokePitch,
        yokeL.restRotation.y,
        yokeL.restRotation.z + yokeRoll,
      );
    }
    const yokeR = articulatedNodes.get(AIRCRAFT_NODES.Yoke_R);
    if (yokeR) {
      yokeR.object.rotation.set(
        yokeR.restRotation.x + yokePitch,
        yokeR.restRotation.y,
        yokeR.restRotation.z + yokeRoll,
      );
    }

    // 7. Center Console Throttle Lever (forward = higher throttle)
    const throttleLever = articulatedNodes.get(AIRCRAFT_NODES.Throttle_Lever);
    if (throttleLever) {
      throttleLever.object.rotation.x = throttleLever.restRotation.x - (throttle - 0.5) * 0.72;
    }

    // 8. Aviation LED Wingtip Strobes (authentic double-flash every 1.35s) & Nav/Landing Lights
    const cycle = elapsed % 1.35;
    const strobeOn = (cycle >= 0.0 && cycle < 0.055) || (cycle >= 0.12 && cycle < 0.175);
    const isImcCore = weather === 'imc-storm';
    const strobeBoost = strobeOn ? (isImcCore ? 6.2 : 4.8) : isImcCore ? 0.55 : 0.45;
    for (let i = 0; i < strobeMaterials.length; i += 1) {
      const ref = strobeMaterials[i];
      if (ref) {
        ref.material.emissiveIntensity = ref.baseEmissiveIntensity * strobeBoost;
      }
    }

    const navBoost = strobeOn ? (isImcCore ? 3.2 : 2.6) : isImcCore ? 1.35 : 1.15;
    for (let i = 0; i < navMaterials.length; i += 1) {
      const ref = navMaterials[i];
      if (ref) {
        ref.material.emissiveIntensity = ref.baseEmissiveIntensity * navBoost;
      }
    }

    const stormBoost = isImcCore
      ? 2.8
      : weather === 'thunderstorm' || weather === 'overcast-rain' || flapsActual > 0.1
        ? 2.2
        : 0.85;
    for (let i = 0; i < landingMaterials.length; i += 1) {
      const ref = landingMaterials[i];
      if (ref) {
        ref.material.emissiveIntensity = ref.baseEmissiveIntensity * stormBoost;
      }
    }
  }

  function updateCamera(
    camera: THREE.PerspectiveCamera,
    dt: number,
    elapsed: number,
    turbScale: number,
    inCloud: number,
  ): void {
    const snap = !cameraInitialized || dt <= 0;
    const dampRate = 6.5;

    tmpForward.set(0, 0, -1).applyQuaternion(aircraftQuaternion).normalize();
    tmpRight.set(1, 0, 0).applyQuaternion(aircraftQuaternion).normalize();
    tmpUp.set(0, 1, 0).applyQuaternion(aircraftQuaternion).normalize();

    if (cameraMode === 'cockpit') {
      // Shot 2: Pilot POV anchored to Pilot_Eye_Anchor with G-load & turbulence inertia + freelook
      cockpitYawRad = snap ? cockpitTargetYawRad : damp(cockpitYawRad, cockpitTargetYawRad, 14, dt);
      cockpitPitchRad = snap
        ? cockpitTargetPitchRad
        : damp(cockpitPitchRad, cockpitTargetPitchRad, 14, dt);

      const shakeAmp = (turbScale * 0.52 + inCloud * 0.44) * 0.0075;
      const gDip = clamp((gLoadSmoothed - 1.0) * -0.016, -0.022, 0.012);
      const targetHeadX = sampleTurbulence(elapsed * 2.1, 1.3) * shakeAmp;
      const targetHeadY = gDip + sampleTurbulence(elapsed * 2.4, 4.7) * shakeAmp;
      const targetHeadZ = clamp((throttle - 0.78) * 0.008, -0.008, 0.008);

      headInertiaLocal.x = snap ? targetHeadX : damp(headInertiaLocal.x, targetHeadX, 10, dt);
      headInertiaLocal.y = snap ? targetHeadY : damp(headInertiaLocal.y, targetHeadY, 10, dt);
      headInertiaLocal.z = snap ? targetHeadZ : damp(headInertiaLocal.z, targetHeadZ, 10, dt);

      tmpVecA.copy(pilotEyeLocal).add(headInertiaLocal).applyQuaternion(aircraftQuaternion);
      camera.position.copy(aircraftPosition).add(tmpVecA);

      tmpEulerA.set(cockpitPitchRad, -cockpitYawRad, 0, 'YXZ');
      tmpQuatA.setFromEuler(tmpEulerA);
      camera.quaternion.copy(aircraftQuaternion).multiply(tmpQuatA);

      if (
        Math.abs(camera.fov - 60) > 0.05 ||
        Math.abs(camera.near - 0.08) > 0.005 ||
        Math.abs(camera.far - CAMERA_FAR_CLIP) > 100
      ) {
        camera.fov = 60;
        camera.near = 0.08;
        camera.far = CAMERA_FAR_CLIP;
        camera.updateProjectionMatrix();
      }
      cameraInitialized = true;
      return;
    }

    // External camera modes — zero-lag aircraft-relative offsets for stratospheric 12 km flight
    let targetFov = 46;
    const desiredOffset = tmpVecA;
    const desiredTargetOffset = tmpVecB;

    if (cameraMode === 'chase') {
      // Shot 1: Hero 3/4 rear-port-slightly-above framing gracefully angled to showcase the SubD
      // Cirrus SR22T G7, stratospheric cobalt sky + cirrus veils, billowing volumetric clouds,
      // and razor-sharp photographic Alps/Fjords/Bay/Islands below (zero HUD overlap)
      targetFov = 46;
      if (snap) {
        smoothChaseYaw = yawRad;
        smoothChaseBank = bankRightRad;
      } else {
        const yawDiff = wrapAngleRad(yawRad - smoothChaseYaw);
        smoothChaseYaw = wrapAngleRad(smoothChaseYaw + yawDiff * (1 - Math.exp(-4.2 * dt)));
        smoothChaseBank = damp(smoothChaseBank, bankRightRad, 4.2, dt);
      }

      tmpEulerA.set(
        pitchRad * 0.3,
        smoothChaseYaw + orbitYawOffset,
        -smoothChaseBank * 0.26,
        'YXZ',
      );
      tmpQuatA.setFromEuler(tmpEulerA);

      const baseLen = Math.hypot(5.6, 3.05, 14.2);
      const baseDist = baseLen * orbitZoomScale;
      const baseAz = Math.atan2(-5.6, 14.2);
      const baseEl = clamp(Math.asin(3.05 / baseLen) + orbitPitchOffset, -0.35, 0.92);

      const cosEl = Math.cos(baseEl);
      desiredOffset
        .set(
          Math.sin(baseAz) * cosEl * baseDist,
          Math.sin(baseEl) * baseDist,
          Math.cos(baseAz) * cosEl * baseDist,
        )
        .applyQuaternion(tmpQuatA);

      // Gentle downward perspective balances stratospheric sky, cloud sea & photographic Earth
      desiredTargetOffset.set(0.8, -0.55, -5.2).applyQuaternion(tmpQuatA);
    } else if (cameraMode === 'wing') {
      // Shot 3: Sweeping port-wingtip shot across sculpted winglet, cabin windows, prop blur & Earth vista
      targetFov = 50;
      desiredOffset
        .set(-7.95 * orbitZoomScale, 1.32 + orbitPitchOffset * 2.2, 2.35 + orbitYawOffset * 2.6)
        .applyQuaternion(aircraftQuaternion);

      desiredTargetOffset.set(0.9, -0.15, -3.6).applyQuaternion(aircraftQuaternion);
    } else if (cameraMode === 'airToAir') {
      // Shot 4: Tight zero-lag starboard nose-quarter formation shot highlighting SubD cowling,
      // twin NACA scoops, chrome spinner, spinning prop disc, reflective glass canopy & G7 Xi livery
      targetFov = 34;
      const driftX = Math.sin(elapsed * 0.41) * 0.28;
      const driftY = Math.sin(elapsed * 0.57 + 1.1) * 0.16;
      const driftZ = Math.cos(elapsed * 0.33) * 0.24;

      tmpEulerA.set(0, yawRad + orbitYawOffset, 0, 'YXZ');
      tmpQuatA.setFromEuler(tmpEulerA);

      desiredOffset
        .set(
          (8.2 + driftX) * orbitZoomScale,
          (1.72 + driftY + orbitPitchOffset * 4.2) * orbitZoomScale,
          (-11.1 + driftZ) * orbitZoomScale,
        )
        .applyQuaternion(tmpQuatA);

      desiredTargetOffset.set(-0.12, 0.06, 0.25).applyQuaternion(aircraftQuaternion);
    } else {
      // Shot 5 ('valley' / High Vista): Wide stratospheric overview showcasing the Cirrus carving
      // across the immense stitched real-Earth archipelago, cloud sea & 325 km curved ocean horizon
      targetFov = 54;
      tmpEulerA.set(0, yawRad + orbitYawOffset, 0, 'YXZ');
      tmpQuatA.setFromEuler(tmpEulerA);

      desiredOffset
        .set(
          11.2 * orbitZoomScale,
          (4.9 + orbitPitchOffset * 6.5) * orbitZoomScale,
          20.6 * orbitZoomScale,
        )
        .applyQuaternion(tmpQuatA);

      desiredTargetOffset.set(-1.6, -4.6, -16.5).applyQuaternion(tmpQuatA);
    }

    if (snap) {
      smoothCamOffset.copy(desiredOffset);
      smoothTargetOffset.copy(desiredTargetOffset);
    } else {
      const offsetLambda = cameraMode === 'wing' || cameraMode === 'airToAir' ? 24 : dampRate * 1.4;
      const alpha = 1 - Math.exp(-offsetLambda * dt);
      smoothCamOffset.lerp(desiredOffset, alpha);
      smoothTargetOffset.lerp(desiredTargetOffset, alpha);
    }

    tmpVecC.copy(aircraftPosition).add(smoothCamOffset);
    const camGround = Math.max(0, sampleElevation(tmpVecC.x, tmpVecC.z));
    if (tmpVecC.y < camGround + 6.0) {
      tmpVecC.y = camGround + 6.0;
    }

    camera.position.copy(tmpVecC);
    if (cameraMode === 'wing') {
      camera.up.copy(WORLD_UP).lerp(tmpUp, 0.65).normalize();
    } else {
      camera.up.copy(WORLD_UP);
    }
    tmpVecC.copy(aircraftPosition).add(smoothTargetOffset);
    camera.lookAt(tmpVecC);

    if (
      Math.abs(camera.fov - targetFov) > 0.05 ||
      Math.abs(camera.near - 1.2) > 0.005 ||
      Math.abs(camera.far - CAMERA_FAR_CLIP) > 100
    ) {
      camera.fov = targetFov;
      camera.near = 1.2;
      camera.far = CAMERA_FAR_CLIP;
      camera.updateProjectionMatrix();
    }
    cameraInitialized = true;
  }

  function update(input: FlightDynamicsUpdateInput): FlightTelemetry {
    const dt = clamp(input.dt, 0, 0.08);
    const { elapsed, camera, weather, inCloud } = input;

    // Sync external parameter updates from Inspector / Director
    if (input.cameraMode !== cameraMode) {
      setCameraMode(input.cameraMode);
    }
    if (input.autopilot !== autopilot) {
      setAutopilot(input.autopilot);
    }
    if (Math.abs(input.flaps - flapsTarget) > 0.001) {
      flapsTarget = clamp(input.flaps, 0, 1);
    }
    if (input.region !== lastSyncedRegionInput) {
      setRegion(input.region);
    }

    // 1. Read keyboard inputs (strict level-altitude turning spec #224:
    //    A/D bank & turn, W/S throttle/airspeed — ZERO manual climb or dive!)
    const bankLeftInput = keysDown.has('KeyA') || keysDown.has('ArrowLeft');
    const bankRightInput = keysDown.has('KeyD') || keysDown.has('ArrowRight');
    const speedUpInput =
      keysDown.has('KeyW') ||
      keysDown.has('ArrowUp') ||
      keysDown.has('ShiftLeft') ||
      keysDown.has('ShiftRight') ||
      keysDown.has('KeyR');
    const speedDownInput =
      keysDown.has('KeyS') ||
      keysDown.has('ArrowDown') ||
      keysDown.has('ControlLeft') ||
      keysDown.has('ControlRight') ||
      keysDown.has('KeyF');
    const rudderLeftInput = keysDown.has('KeyQ');
    const rudderRightInput = keysDown.has('KeyE');

    const manualRollAxis = (bankRightInput ? 1 : 0) - (bankLeftInput ? 1 : 0);
    const manualThrottleAxis = (speedUpInput ? 1 : 0) - (speedDownInput ? 1 : 0);
    const manualRudderAxis = (rudderRightInput ? 1 : 0) - (rudderLeftInput ? 1 : 0);

    // Smooth manual takeover when user steers bank/turn keys
    if (manualRollAxis !== 0 && autopilot) {
      autopilot = false;
      onAutopilotChange?.(false);
    }

    // 2. Smooth Flaps Actuator
    flapsActual = damp(flapsActual, flapsTarget, 2.8, dt);

    // 3. Stratospheric Cruise Airspeed Envelope (165–240 KTAS, default 213 KTAS)
    const minSpeedKt = Math.max(135, CRUISE_MIN_TAS_KT - flapsActual * 22);
    const flapMaxSpeedKt = Math.max(minSpeedKt + 12, CRUISE_MAX_TAS_KT - flapsActual * 38);

    if (manualThrottleAxis !== 0) {
      throttle = clamp(throttle + manualThrottleAxis * 0.42 * dt, 0.24, 1.0);
      targetSpeedKt = clamp(
        minSpeedKt + ((throttle - 0.24) / 0.76) * (flapMaxSpeedKt - minSpeedKt),
        minSpeedKt,
        flapMaxSpeedKt,
      );
    } else if (autopilot) {
      const desiredApKt = clamp(
        CRUISE_DEFAULT_TAS_KT - flapsActual * 32,
        minSpeedKt,
        flapMaxSpeedKt,
      );
      targetSpeedKt = damp(targetSpeedKt, desiredApKt, 1.2, dt);
      const desiredThrottle = computeThrottleForTas(targetSpeedKt);
      throttle = damp(throttle, desiredThrottle, 2.0, dt);
    } else {
      targetSpeedKt = clamp(targetSpeedKt, minSpeedKt, flapMaxSpeedKt);
    }

    const bankCos = Math.max(0.55, Math.cos(bankRightRad));
    const loadFactorBase = 1 / bankCos;
    const inducedPenaltyKt = (loadFactorBase - 1) * 10 + flapsActual * 12;
    const equilibriumSpeedMps =
      clamp(targetSpeedKt - inducedPenaltyKt * 0.25, minSpeedKt, CRUISE_MAX_TAS_KT) * KT_TO_MPS;
    speedMps = damp(speedMps, equilibriumSpeedMps, 0.95, dt);

    // Constant-speed Hartzell 3-blade prop governor RPM (TSIO-550-K 315 HP)
    const targetRpm = clamp(
      1980 + throttle * 540 + (speedMps * MPS_TO_KT - 165) * 0.35,
      1950,
      2550,
    );
    rpm = damp(rpm, targetRpm, 3.8, dt);

    // 4. Lateral Banking & Coordinated Turn Rate
    const turbScale = getWeatherTurbulenceScale(weather);
    const cloudBuffet = inCloud * 0.58;
    const totalTurb = turbScale + cloudBuffet;

    let desiredBankRad = 0;
    const activeWp = GRAND_TOUR_WAYPOINTS[activeWaypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];

    if (autopilot && activeWp) {
      const dx = activeWp.x - aircraftPosition.x;
      const dz = activeWp.z - aircraftPosition.z;
      const distXZ = Math.hypot(dx, dz);
      if (distXZ < 2200) {
        activeWaypointIndex = (activeWaypointIndex + 1) % GRAND_TOUR_WAYPOINTS.length;
      }
      const desiredYaw = Math.atan2(-dx, -dz);
      const yawErr = wrapAngleRad(desiredYaw - yawRad);
      desiredBankRad = clamp(-yawErr * 0.85, -MAX_AUTOPILOT_BANK_RAD, MAX_AUTOPILOT_BANK_RAD);
    } else {
      desiredBankRad = manualRollAxis * MAX_MANUAL_BANK_RAD;
    }

    const rollTurbRad = sampleTurbulence(elapsed * 0.85, 0.7) * 1.05 * DEG_TO_RAD * totalTurb;
    const prevBankRad = bankRightRad;
    const rollRateLambda = autopilot ? 2.1 : manualRollAxis !== 0 ? 4.4 : 3.4;
    bankRightRad = damp(bankRightRad, desiredBankRad + rollTurbRad, rollRateLambda, dt);
    bankRightRad = clamp(bankRightRad, -42 * DEG_TO_RAD, 42 * DEG_TO_RAD);

    // Coordinated horizontal turn rate: omega = (g / V) * tan(bank)
    const turnRateRadPerSec = (GRAVITY / Math.max(45, speedMps)) * Math.tan(bankRightRad);
    const rudderYawRate = -manualRudderAxis * 0.14;
    yawRad = wrapAngleRad(yawRad - turnRateRadPerSec * dt + rudderYawRate * dt);

    // 5. Horizontal Translation
    const fwdX = -Math.sin(yawRad);
    const fwdZ = -Math.cos(yawRad);
    const rightX = Math.cos(yawRad);
    const rightZ = -Math.sin(yawRad);
    aircraftPosition.x += fwdX * speedMps * dt;
    aircraftPosition.z += fwdZ * speedMps * dt;

    // Gentle soft return well beyond the 112 km real-Earth atlas (~185 km from atlas center)
    const relX = aircraftPosition.x - WORLD_ATLAS_BOUNDS.centerX;
    const relZ = aircraftPosition.z - WORLD_ATLAS_BOUNDS.centerZ;
    if (Math.hypot(relX, relZ) > 185000 && !autopilot) {
      const toCenterYaw = Math.atan2(relX, relZ);
      const returnErr = wrapAngleRad(toCenterYaw - yawRad);
      yawRad = wrapAngleRad(yawRad + returnErr * 0.42 * dt);
    }

    // 6. Fixed 12,000 m Level-Altitude Hold + Real-DEM Terrain Safety Envelope (ZERO manual climb/dive)
    const hNow = Math.max(0, sampleElevation(aircraftPosition.x, aircraftPosition.z));
    const hAhead1 = Math.max(
      0,
      sampleElevation(aircraftPosition.x + fwdX * 600, aircraftPosition.z + fwdZ * 600),
    );
    const hAhead2 = Math.max(
      0,
      sampleElevation(aircraftPosition.x + fwdX * 1600, aircraftPosition.z + fwdZ * 1600),
    );
    const hWingL = Math.max(
      0,
      sampleElevation(
        aircraftPosition.x + fwdX * 900 - rightX * 300,
        aircraftPosition.z + fwdZ * 900 - rightZ * 300,
      ),
    );
    const hWingR = Math.max(
      0,
      sampleElevation(
        aircraftPosition.x + fwdX * 900 + rightX * 300,
        aircraftPosition.z + fwdZ * 900 + rightZ * 300,
      ),
    );
    const maxLookaheadTerrain = Math.max(hNow, hAhead1, hAhead2, hWingL, hWingR);
    const safeMinAltitude = maxLookaheadTerrain + TERRAIN_CLEARANCE_M;

    const effectiveTargetAlt = Math.max(CRUISE_ALTITUDE_METERS, safeMinAltitude);
    const altWaveHeave = sampleTurbulence(elapsed * 0.55, 2.9) * (0.35 + totalTurb * 0.65);
    const altError = effectiveTargetAlt + altWaveHeave - aircraftPosition.y;

    const desiredVs = clamp(altError * 0.48, -10.0, 15.0);
    verticalSpeedMps = damp(verticalSpeedMps, desiredVs, 2.6, dt);
    aircraftPosition.y += verticalSpeedMps * dt;

    const hardFloor = hNow + HARD_TERRAIN_FLOOR_M;
    if (aircraftPosition.y < hardFloor) {
      aircraftPosition.y = hardFloor;
      if (verticalSpeedMps < 0) verticalSpeedMps = 0;
    }

    // Subtle pitch micro-trim only (strictly level cruise attitude)
    const flightPathPitch = clamp(
      Math.atan2(verticalSpeedMps, Math.max(45, speedMps)),
      -0.04,
      0.08,
    );
    const pitchTurbRad = sampleTurbulence(elapsed * 0.92, 3.1) * 0.85 * DEG_TO_RAD * totalTurb;
    const desiredPitchRad = clamp(
      flightPathPitch + pitchTurbRad,
      -2.6 * DEG_TO_RAD,
      4.5 * DEG_TO_RAD,
    );
    pitchRad = damp(pitchRad, desiredPitchRad, 4.0, dt);

    // 7. Control Surface Deflections
    const bankRateCmd = clamp((desiredBankRad - prevBankRad) * 2.8, -1, 1);
    const rawAileron = manualRollAxis !== 0 ? manualRollAxis : bankRateCmd;
    aileronDeflection = damp(aileronDeflection, clamp(rawAileron, -1, 1), 9.0, dt);

    const coordRudder = clamp(
      rawAileron * 0.35 + bankRightRad * 0.25 + manualRudderAxis * 0.85,
      -1,
      1,
    );
    rudderDeflection = damp(rudderDeflection, coordRudder, 8.0, dt);

    const rawElevator = clamp(
      flightPathPitch * 2.6 + pitchTurbRad * 3.8 + (loadFactorBase - 1) * 0.45,
      -1,
      1,
    );
    elevatorDeflection = damp(elevatorDeflection, rawElevator, 7.5, dt);

    // 8. Sync World Transform, Articulated Nodes, and Active Camera
    syncAircraftTransform();
    updateArticulatedNodes(dt, elapsed, weather);
    updateCamera(camera, dt, elapsed, turbScale, inCloud);

    // 9. Populate Authentic FL394 (12,000 m) ISA Telemetry
    const { sigma, oatC } = sampleIsaAtmosphere(aircraftPosition.y);
    const tasKt = speedMps * MPS_TO_KT;
    const iasKt = tasKt * Math.sqrt(sigma);
    const altFt = aircraftPosition.y * METERS_TO_FEET;
    const aglFt = Math.max(0, (aircraftPosition.y - hNow) * METERS_TO_FEET);
    const vsiFpm = verticalSpeedMps * MPS_TO_FPM;

    const detectedRegion = detectRegionAtPosition(aircraftPosition.x, aircraftPosition.z);
    currentRegion = detectedRegion;

    const turbG = sampleTurbulence(elapsed * 2.3, 5.4) * 0.065 * totalTurb;
    const instantG = loadFactorBase + turbG;
    gLoadSmoothed = damp(gLoadSmoothed, instantG, 6.0, dt);

    const speedRatio = clamp(120 / Math.max(70, iasKt), 0.72, 2.2);
    const aoaDeg = clamp(1.8 * speedRatio * loadFactorBase - flapsActual * 1.4, 0.5, 11.5);
    const stallThresholdKt = 64 - flapsActual * 8;

    const currentTargetWp = GRAND_TOUR_WAYPOINTS[activeWaypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];

    telemetry.iasKt = iasKt;
    telemetry.tasKt = tasKt;
    telemetry.altFt = altFt;
    telemetry.aglFt = aglFt;
    telemetry.vsiFpm = vsiFpm;
    telemetry.headingDeg = headingDegFromYaw(yawRad);
    telemetry.pitchDeg = pitchRad * RAD_TO_DEG;
    telemetry.rollDeg = bankRightRad * RAD_TO_DEG;
    telemetry.throttle = throttle;
    telemetry.rpm = rpm;
    telemetry.aoaDeg = aoaDeg;
    telemetry.gLoad = gLoadSmoothed;
    telemetry.flaps = flapsActual;
    telemetry.stall = iasKt < stallThresholdKt;
    telemetry.onGround = false;
    telemetry.weather = weather;
    telemetry.inCloud = inCloud;
    telemetry.posX = aircraftPosition.x;
    telemetry.posY = aircraftPosition.y;
    telemetry.posZ = aircraftPosition.z;
    telemetry.region = currentRegion;
    telemetry.oatC = oatC;
    telemetry.baroInHg = STD_BARO_INHG;
    telemetry.activeWaypoint = currentTargetWp?.name ?? 'JUNGFRAU';

    return telemetry;
  }

  function getTelemetry(): FlightTelemetry {
    return telemetry;
  }

  function reset(): void {
    setRegion(initialRegion);
    setAutopilot(initialAutopilot);
    setCameraMode(initialCameraMode);
  }

  // --- Event Listeners (Keyboard + Mouse Orbit / Cockpit Freelook) ---
  function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disposed || isTypingTarget(event.target)) return;
    if (event.metaKey || event.altKey) return;

    const code = event.code;
    keysDown.add(code);

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      event.preventDefault();
    }

    if (event.repeat) return;

    // 1-5 Camera shortcuts
    if (code.startsWith('Digit')) {
      const digit = Number(code.slice(5));
      const mode = CAMERA_MODE_BY_SHOT[digit];
      if (mode) {
        setCameraMode(mode);
      }
      return;
    }

    // P: Toggle Grand Tour Autopilot
    if (code === 'KeyP') {
      setAutopilot(!autopilot);
      return;
    }

    // G: Cycle Flaps 0% -> 50% -> 100% -> 0%
    if (code === 'KeyG') {
      const nextFlaps = flapsTarget < 0.25 ? 0.5 : flapsTarget < 0.75 ? 1.0 : 0.0;
      setFlaps(nextFlaps);
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    keysDown.delete(event.code);
  };

  const onWindowBlur = (): void => {
    keysDown.clear();
    isDragging = false;
    activePointerId = null;
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (disposed || event.button !== 0) return;
    isDragging = true;
    activePointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    try {
      domElement.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (
      disposed ||
      !isDragging ||
      (activePointerId !== null && event.pointerId !== activePointerId)
    ) {
      return;
    }
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;

    if (cameraMode === 'cockpit') {
      cockpitTargetYawRad = clamp(
        cockpitTargetYawRad + dx * 0.0042,
        -78 * DEG_TO_RAD,
        78 * DEG_TO_RAD,
      );
      cockpitTargetPitchRad = clamp(
        cockpitTargetPitchRad - dy * 0.0036,
        -34 * DEG_TO_RAD,
        38 * DEG_TO_RAD,
      );
    } else {
      orbitYawOffset = wrapAngleRad(orbitYawOffset - dx * 0.0055);
      orbitPitchOffset = clamp(orbitPitchOffset + dy * 0.0042, -0.45, 0.85);
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    isDragging = false;
    activePointerId = null;
    try {
      domElement.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if not captured
    }
  };

  const onWheel = (event: WheelEvent): void => {
    if (disposed || cameraMode === 'cockpit') return;
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.0011);
    orbitZoomScale = clamp(orbitZoomScale * factor, 0.62, 2.15);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerUp);
  domElement.addEventListener('pointercancel', onPointerUp);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  // Initialize starting flight state at initialRegion & fixed 12,000 m (FL394)
  setRegion(initialRegion);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    keysDown.clear();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', onPointerUp);
    domElement.removeEventListener('pointercancel', onPointerUp);
    domElement.removeEventListener('wheel', onWheel);
    articulatedNodes.clear();
    propBladeMaterials.length = 0;
    strobeMaterials.length = 0;
    navMaterials.length = 0;
    landingMaterials.length = 0;
    propBlurMaterial = null;
    aircraftRoot = null;
  }

  return {
    aircraftPosition,
    aircraftVelocity,
    aircraftQuaternion,
    attachAircraft,
    setRegion,
    setCameraMode,
    setAutopilot,
    setFlaps,
    setCockpitLook,
    getTelemetry,
    update,
    reset,
    dispose,
  };
}

import * as THREE from 'three/webgpu';
import {
  CRUISE_ALTITUDE_METERS,
  CRUISE_DEFAULT_TAS_KT,
  CRUISE_MAX_TAS_KT,
  CRUISE_MIN_TAS_KT,
  METERS_TO_FEET,
} from '../config/constants';
import { GRAND_TOUR_WAYPOINTS, REGION_SPAWNS, WORLD_ATLAS_BOUNDS } from '../config/regions.catalog';
import type {
  CameraMode,
  FlightDynamicsHandle,
  FlightDynamicsUpdateInput,
  FlightTelemetry,
  RegionPreset,
} from '../types';
import { createAircraftRig } from './aircraft-rig';
import { createCameraRig } from './camera-rig';
import {
  clamp,
  computeThrottleForTas,
  createInitialTelemetry,
  damp,
  DEG_TO_RAD,
  detectRegionAtPosition,
  getWeatherTurbulenceScale,
  GRAVITY,
  headingDegFromYaw,
  KT_TO_MPS,
  MPS_TO_FPM,
  MPS_TO_KT,
  RAD_TO_DEG,
  sampleIsaAtmosphere,
  sampleTurbulence,
  selectNearestTourWaypoint,
  STD_BARO_INHG,
  waypointIndexForRegion,
  wrapAngleRad,
} from './flight-atmosphere';
import { bindFlightInputListeners } from './flight-input';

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

const MAX_MANUAL_BANK_RAD = 38 * DEG_TO_RAD;
const MAX_AUTOPILOT_BANK_RAD = 24 * DEG_TO_RAD;
const TERRAIN_CLEARANCE_M = 220;
const HARD_TERRAIN_FLOOR_M = 65;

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

  const aircraftPosition = new THREE.Vector3();
  const aircraftVelocity = new THREE.Vector3();
  const aircraftQuaternion = new THREE.Quaternion();
  const aircraftEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  const aircraftRig = createAircraftRig();
  const cameraRig = createCameraRig();

  let cameraMode: CameraMode = initialCameraMode;
  let autopilot = initialAutopilot;
  let currentRegion: RegionPreset = initialRegion;
  let lastSyncedRegionInput: RegionPreset = initialRegion;

  let yawRad = 0;
  let bankRightRad = 0;
  let pitchRad = 0;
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
  let gLoadSmoothed = 1.0;

  let activeWaypointIndex = 0;
  let disposed = false;

  const telemetry = createInitialTelemetry(initialRegion, throttle);

  function syncAircraftTransform(): void {
    aircraftEuler.set(pitchRad, yawRad, -bankRightRad, 'YXZ');
    aircraftQuaternion.setFromEuler(aircraftEuler);

    const fx = -Math.sin(yawRad);
    const fz = -Math.cos(yawRad);
    aircraftVelocity.set(fx * speedMps, verticalSpeedMps, fz * speedMps);
    aircraftRig.syncTransform(aircraftPosition, aircraftQuaternion);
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
    cameraRig.resetForRegion(yawRad);

    syncAircraftTransform();
    onFlapsChange?.(flapsTarget);
    if (changed) onRegionChange?.(spawn.id);
  }

  function setCameraMode(mode: CameraMode): void {
    if (cameraMode === mode) return;
    cameraMode = mode;
    cameraRig.onCameraModeChanged(mode);
    onCameraModeChange?.(mode);
  }

  function setAutopilot(enabled: boolean): void {
    if (autopilot === enabled) return;
    autopilot = enabled;
    if (enabled) {
      activeWaypointIndex = selectNearestTourWaypoint(
        aircraftPosition.x,
        aircraftPosition.z,
        yawRad,
      );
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
    cameraRig.setCockpitLook(yawDeg, pitchDeg);
  }

  function attachAircraft(root: THREE.Object3D): void {
    aircraftRig.attach(root);
    syncAircraftTransform();
  }

  const inputBindings = bindFlightInputListeners({
    domElement,
    isDisposed: () => disposed,
    getCameraMode: () => cameraMode,
    onSelectCameraMode: setCameraMode,
    onToggleAutopilot: () => setAutopilot(!autopilot),
    onCycleFlaps: () => {
      const nextFlaps = flapsTarget < 0.25 ? 0.5 : flapsTarget < 0.75 ? 1.0 : 0.0;
      setFlaps(nextFlaps);
    },
    onPointerDrag: (dx, dy) => cameraRig.applyPointerDrag(cameraMode, dx, dy),
    onWheelZoom: (deltaY) => cameraRig.applyWheelZoom(cameraMode, deltaY),
  });

  function update(input: FlightDynamicsUpdateInput): FlightTelemetry {
    const dt = clamp(input.dt, 0, 0.08);
    const { elapsed, camera, weather, inCloud } = input;

    if (input.cameraMode !== cameraMode) setCameraMode(input.cameraMode);
    if (input.autopilot !== autopilot) setAutopilot(input.autopilot);
    if (Math.abs(input.flaps - flapsTarget) > 0.001) flapsTarget = clamp(input.flaps, 0, 1);
    if (input.region !== lastSyncedRegionInput) setRegion(input.region);

    const keysDown = inputBindings.keysDown;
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

    if (manualRollAxis !== 0 && autopilot) {
      autopilot = false;
      onAutopilotChange?.(false);
    }

    flapsActual = damp(flapsActual, flapsTarget, 2.8, dt);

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
      throttle = damp(throttle, computeThrottleForTas(targetSpeedKt), 2.0, dt);
    } else {
      targetSpeedKt = clamp(targetSpeedKt, minSpeedKt, flapMaxSpeedKt);
    }

    const bankCos = Math.max(0.55, Math.cos(bankRightRad));
    const loadFactorBase = 1 / bankCos;
    const inducedPenaltyKt = (loadFactorBase - 1) * 10 + flapsActual * 12;
    const equilibriumSpeedMps =
      clamp(targetSpeedKt - inducedPenaltyKt * 0.25, minSpeedKt, CRUISE_MAX_TAS_KT) * KT_TO_MPS;
    speedMps = damp(speedMps, equilibriumSpeedMps, 0.95, dt);

    const targetRpm = clamp(
      1980 + throttle * 540 + (speedMps * MPS_TO_KT - 165) * 0.35,
      1950,
      2550,
    );
    rpm = damp(rpm, targetRpm, 3.8, dt);

    const turbScale = getWeatherTurbulenceScale(weather);
    const totalTurb = turbScale + inCloud * 0.58;

    let desiredBankRad = 0;
    const activeWp = GRAND_TOUR_WAYPOINTS[activeWaypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];

    if (autopilot && activeWp) {
      const dx = activeWp.x - aircraftPosition.x;
      const dz = activeWp.z - aircraftPosition.z;
      if (Math.hypot(dx, dz) < 2200) {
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
    bankRightRad = clamp(
      damp(bankRightRad, desiredBankRad + rollTurbRad, rollRateLambda, dt),
      -42 * DEG_TO_RAD,
      42 * DEG_TO_RAD,
    );

    const turnRateRadPerSec = (GRAVITY / Math.max(45, speedMps)) * Math.tan(bankRightRad);
    yawRad = wrapAngleRad(yawRad - turnRateRadPerSec * dt - manualRudderAxis * 0.14 * dt);

    const fwdX = -Math.sin(yawRad);
    const fwdZ = -Math.cos(yawRad);
    const rightX = Math.cos(yawRad);
    const rightZ = -Math.sin(yawRad);
    aircraftPosition.x += fwdX * speedMps * dt;
    aircraftPosition.z += fwdZ * speedMps * dt;

    const relX = aircraftPosition.x - WORLD_ATLAS_BOUNDS.centerX;
    const relZ = aircraftPosition.z - WORLD_ATLAS_BOUNDS.centerZ;
    if (Math.hypot(relX, relZ) > 185000 && !autopilot) {
      const returnErr = wrapAngleRad(Math.atan2(relX, relZ) - yawRad);
      yawRad = wrapAngleRad(yawRad + returnErr * 0.42 * dt);
    }

    const hNow = Math.max(0, sampleElevation(aircraftPosition.x, aircraftPosition.z));
    const maxLookaheadTerrain = Math.max(
      hNow,
      sampleElevation(aircraftPosition.x + fwdX * 600, aircraftPosition.z + fwdZ * 600),
      sampleElevation(aircraftPosition.x + fwdX * 1600, aircraftPosition.z + fwdZ * 1600),
      sampleElevation(
        aircraftPosition.x + fwdX * 900 - rightX * 300,
        aircraftPosition.z + fwdZ * 900 - rightZ * 300,
      ),
      sampleElevation(
        aircraftPosition.x + fwdX * 900 + rightX * 300,
        aircraftPosition.z + fwdZ * 900 + rightZ * 300,
      ),
    );
    const effectiveTargetAlt = Math.max(
      CRUISE_ALTITUDE_METERS,
      maxLookaheadTerrain + TERRAIN_CLEARANCE_M,
    );
    const altWaveHeave = sampleTurbulence(elapsed * 0.55, 2.9) * (0.35 + totalTurb * 0.65);
    const desiredVs = clamp(
      (effectiveTargetAlt + altWaveHeave - aircraftPosition.y) * 0.48,
      -10,
      15,
    );
    verticalSpeedMps = damp(verticalSpeedMps, desiredVs, 2.6, dt);
    aircraftPosition.y += verticalSpeedMps * dt;

    const hardFloor = hNow + HARD_TERRAIN_FLOOR_M;
    if (aircraftPosition.y < hardFloor) {
      aircraftPosition.y = hardFloor;
      if (verticalSpeedMps < 0) verticalSpeedMps = 0;
    }

    const flightPathPitch = clamp(
      Math.atan2(verticalSpeedMps, Math.max(45, speedMps)),
      -0.04,
      0.08,
    );
    const pitchTurbRad = sampleTurbulence(elapsed * 0.92, 3.1) * 0.85 * DEG_TO_RAD * totalTurb;
    pitchRad = damp(
      pitchRad,
      clamp(flightPathPitch + pitchTurbRad, -2.6 * DEG_TO_RAD, 4.5 * DEG_TO_RAD),
      4.0,
      dt,
    );

    const bankRateCmd = clamp((desiredBankRad - prevBankRad) * 2.8, -1, 1);
    const rawAileron = manualRollAxis !== 0 ? manualRollAxis : bankRateCmd;
    aileronDeflection = damp(aileronDeflection, clamp(rawAileron, -1, 1), 9.0, dt);
    rudderDeflection = damp(
      rudderDeflection,
      clamp(rawAileron * 0.35 + bankRightRad * 0.25 + manualRudderAxis * 0.85, -1, 1),
      8.0,
      dt,
    );
    elevatorDeflection = damp(
      elevatorDeflection,
      clamp(flightPathPitch * 2.6 + pitchTurbRad * 3.8 + (loadFactorBase - 1) * 0.45, -1, 1),
      7.5,
      dt,
    );

    syncAircraftTransform();
    aircraftRig.updateArticulated({
      dt,
      elapsed,
      weather,
      cameraMode,
      rpm,
      throttle,
      flapsActual,
      aileronDeflection,
      elevatorDeflection,
      rudderDeflection,
    });
    cameraRig.update({
      camera,
      cameraMode,
      dt,
      elapsed,
      turbScale,
      inCloud,
      aircraftPosition,
      aircraftQuaternion,
      pilotEyeLocal: aircraftRig.pilotEyeLocal,
      yawRad,
      pitchRad,
      bankRightRad,
      gLoadSmoothed,
      throttle,
      sampleTurbulence,
      sampleElevation,
    });

    const { sigma, oatC } = sampleIsaAtmosphere(aircraftPosition.y);
    const tasKt = speedMps * MPS_TO_KT;
    const iasKt = tasKt * Math.sqrt(sigma);
    currentRegion = detectRegionAtPosition(aircraftPosition.x, aircraftPosition.z);

    const turbG = sampleTurbulence(elapsed * 2.3, 5.4) * 0.065 * totalTurb;
    gLoadSmoothed = damp(gLoadSmoothed, loadFactorBase + turbG, 6.0, dt);

    const speedRatio = clamp(120 / Math.max(70, iasKt), 0.72, 2.2);
    const aoaDeg = clamp(1.8 * speedRatio * loadFactorBase - flapsActual * 1.4, 0.5, 11.5);
    const currentTargetWp = GRAND_TOUR_WAYPOINTS[activeWaypointIndex] ?? GRAND_TOUR_WAYPOINTS[0];

    telemetry.iasKt = iasKt;
    telemetry.tasKt = tasKt;
    telemetry.altFt = aircraftPosition.y * METERS_TO_FEET;
    telemetry.aglFt = Math.max(0, (aircraftPosition.y - hNow) * METERS_TO_FEET);
    telemetry.vsiFpm = verticalSpeedMps * MPS_TO_FPM;
    telemetry.headingDeg = headingDegFromYaw(yawRad);
    telemetry.pitchDeg = pitchRad * RAD_TO_DEG;
    telemetry.rollDeg = bankRightRad * RAD_TO_DEG;
    telemetry.throttle = throttle;
    telemetry.rpm = rpm;
    telemetry.aoaDeg = aoaDeg;
    telemetry.gLoad = gLoadSmoothed;
    telemetry.flaps = flapsActual;
    telemetry.stall = iasKt < 64 - flapsActual * 8;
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

  setRegion(initialRegion);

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
    getTelemetry: () => telemetry,
    update,
    reset: () => {
      setRegion(initialRegion);
      setAutopilot(initialAutopilot);
      setCameraMode(initialCameraMode);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      inputBindings.dispose();
      aircraftRig.dispose();
    },
  };
}

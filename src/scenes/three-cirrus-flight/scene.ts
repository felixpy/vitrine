import { withBaseUrl } from '@app/paths';
import type { DisposableBag } from '@engine/core/disposable';
import type { ViewportControlStore } from '@engine/core/viewport-controls';
import { loadCompressedGLB, precompileSceneAsync, yieldToMain } from '@engine/three/assetLoader';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { convertToTexture, pass } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { createAtmosphereClouds } from './atmosphereClouds';
import { createFlightAudio } from './flightAudio';
import { createFlightDynamics } from './flightDynamics';
import { createG1000Avionics } from './g1000Avionics';
import { createTerrainWorld } from './terrainWorld';
import {
  AIRCRAFT_MATERIALS,
  AIRCRAFT_NODES,
  CAMERA_MODE_BY_SHOT,
  CRUISE_ALTITUDE_METERS,
  DEFAULT_CIRRUS_PARAMS,
  getRadioStation,
  RADIO_STATIONS,
  REGION_SPAWNS,
  TIME_OF_DAY_PRESETS,
  WEATHER_OPTIONS,
  type CameraMode,
  type CirrusParams,
  type CirrusSceneHandle,
  type CirrusStageMetrics,
  type FlightTelemetry,
  type RadioStationId,
  type RegionPreset,
  type WeatherPreset,
} from './types';

export interface CirrusSceneInternalHandle extends CirrusSceneHandle {
  readonly controller: ThreeWebGPUController;
  cycleWeather(): void;
  cycleTimeOfDay(): void;
  cycleRadio(): void;
}

export interface CockpitToastEvent {
  readonly tag: string;
  readonly label: string;
  readonly detail?: string;
}

export interface CreateCirrusSceneCallbacks {
  onParamsSync?: (patch: Partial<CirrusParams>) => void;
  onTelemetry?: (telemetry: FlightTelemetry) => void;
  onCockpitToast?: (toast: CockpitToastEvent) => void;
}

const ASSET_BASE = '/assets/three-cirrus-flight';

const sharedFallbackTextureLoader = new THREE.TextureLoader();
sharedFallbackTextureLoader.setCrossOrigin('anonymous');

async function loadWebPTexture(
  url: string,
  colorSpace: THREE.ColorSpace,
  disposables: DisposableBag,
  options?: {
    wrapS?: THREE.Wrapping;
    wrapT?: THREE.Wrapping;
    anisotropy?: number;
  },
): Promise<THREE.Texture> {
  const fullUrl = withBaseUrl(url);
  let texture: THREE.Texture;
  let bitmap: ImageBitmap | undefined;

  if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    const response = await fetch(fullUrl, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} loading texture ${fullUrl}`);
    }
    const blob = await response.blob();
    bitmap = await createImageBitmap(blob, {
      imageOrientation: 'from-image',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    texture = new THREE.Texture(bitmap);
  } else {
    texture = await new Promise<THREE.Texture>((resolve, reject) => {
      sharedFallbackTextureLoader.load(
        fullUrl,
        (tex) => resolve(tex),
        undefined,
        (err) => reject(err),
      );
    });
  }

  texture.colorSpace = colorSpace;
  texture.flipY = false;
  texture.wrapS = options?.wrapS ?? THREE.ClampToEdgeWrapping;
  texture.wrapT = options?.wrapT ?? THREE.ClampToEdgeWrapping;
  texture.anisotropy = options?.anisotropy ?? 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  if (disposables.isDisposed) {
    texture.dispose();
    bitmap?.close();
  } else {
    disposables.add(() => {
      texture.dispose();
      bitmap?.close();
    });
  }

  return texture;
}

function isMeshStandard(
  mat: THREE.Material,
): mat is THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  return mat instanceof THREE.MeshStandardMaterial;
}

function isValidRegion(region: string): region is RegionPreset {
  return Object.prototype.hasOwnProperty.call(REGION_SPAWNS, region);
}

function isValidRadioStation(stationId: string): stationId is RadioStationId {
  return RADIO_STATIONS.some((s) => s.id === stationId);
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function configureAircraftMaterials(
  aircraftRoot: THREE.Object3D,
  textures: {
    fuselageColor: THREE.Texture;
    fuselageNormal: THREE.Texture;
    fuselageArm: THREE.Texture;
    cockpitColor?: THREE.Texture | null;
    cockpitNormal?: THREE.Texture | null;
    cockpitArm?: THREE.Texture | null;
    propBlur: THREE.Texture;
    pfdTexture: THREE.CanvasTexture;
    mfdTexture: THREE.CanvasTexture;
  },
): {
  canopyGlassMaterials: THREE.MeshStandardMaterial[];
  fuselagePaintMaterials: THREE.MeshStandardMaterial[];
  cockpitPbrMaterials: THREE.MeshStandardMaterial[];
} {
  const canopyGlassMaterials: THREE.MeshStandardMaterial[] = [];
  const fuselagePaintMaterials: THREE.MeshStandardMaterial[] = [];
  const cockpitPbrMaterials: THREE.MeshStandardMaterial[] = [];
  const processed = new Set<THREE.Material>();

  const noShadowNodes = new Set<string>([
    AIRCRAFT_NODES.Canopy_Glass,
    AIRCRAFT_NODES.Prop_Hub,
    AIRCRAFT_NODES.Prop_BlurDisk,
    AIRCRAFT_NODES.MFD_PFD_Screen,
    AIRCRAFT_NODES.MFD_Nav_Screen,
    AIRCRAFT_NODES.NavLight_Port,
    AIRCRAFT_NODES.NavLight_Stbd,
    AIRCRAFT_NODES.NavLight_Tail,
    AIRCRAFT_NODES.LandingLight_L,
    AIRCRAFT_NODES.LandingLight_R,
  ]);

  aircraftRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;

    const disableShadow = noShadowNodes.has(obj.name);
    obj.castShadow = !disableShadow;
    obj.receiveShadow = !disableShadow;

    if (obj.name === AIRCRAFT_NODES.Canopy_Glass) {
      obj.renderOrder = 12;
    } else if (obj.name === AIRCRAFT_NODES.Prop_BlurDisk) {
      obj.renderOrder = 11;
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || !isMeshStandard(mat) || processed.has(mat)) continue;
      processed.add(mat);

      const matName = mat.name;

      if (matName === AIRCRAFT_MATERIALS.Mat_FuselagePaint) {
        mat.color.setHex(0xffffff);
        mat.map = textures.fuselageColor;
        mat.normalMap = textures.fuselageNormal;
        mat.normalScale.set(0.75, 0.75);
        mat.aoMap = textures.fuselageArm;
        mat.aoMapIntensity = 0.65;
        mat.roughnessMap = textures.fuselageArm;
        mat.metalnessMap = textures.fuselageArm;
        mat.roughness = 1.0;
        mat.metalness = 1.0;
        mat.envMapIntensity = 1.22;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 0.74;
          mat.clearcoatRoughness = 0.13;
        }
        mat.needsUpdate = true;
        fuselagePaintMaterials.push(mat);
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_PropBlade ||
        matName === AIRCRAFT_MATERIALS.Mat_PropTip
      ) {
        // Support RPM-driven blade & tip fade in flightDynamics while keeping chrome spinner solid
        mat.transparent = true;
        mat.depthWrite = false;
        mat.opacity = 0.14;
        mat.envMapIntensity = 0.72;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_PropBlur ||
        obj.name === AIRCRAFT_NODES.Prop_BlurDisk
      ) {
        mat.color.setHex(0xd0d8e0);
        mat.map = textures.propBlur;
        mat.transparent = true;
        mat.depthWrite = false;
        mat.opacity = 0.84;
        mat.roughness = 0.25;
        mat.metalness = 0.08;
        mat.side = THREE.DoubleSide;
        mat.vertexColors = false;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_CanopyGlass ||
        obj.name === AIRCRAFT_NODES.Canopy_Glass
      ) {
        mat.color.setHex(0x1a2c3d);
        mat.transparent = true;
        mat.depthWrite = false;
        mat.opacity = 0.42;
        mat.roughness = 0.05;
        mat.metalness = 0.14;
        mat.envMapIntensity = 2.2;
        mat.side = THREE.DoubleSide;
        mat.vertexColors = false;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 1.0;
          mat.clearcoatRoughness = 0.04;
          mat.reflectivity = 0.96;
        }
        mat.needsUpdate = true;
        canopyGlassMaterials.push(mat);
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_CockpitScreenPFD ||
        obj.name === AIRCRAFT_NODES.MFD_PFD_Screen
      ) {
        // Anti-glare G1000 PFD glass: crisp live avionics strictly below bloom threshold (1.55)
        mat.color.setHex(0x04070b);
        mat.map = null;
        mat.emissive.setHex(0xffffff);
        mat.emissiveMap = textures.pfdTexture;
        mat.emissiveIntensity = 1.06;
        mat.roughness = 0.22;
        mat.metalness = 0.04;
        mat.envMapIntensity = 0.14;
        mat.vertexColors = false;
        mat.toneMapped = true;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_CockpitScreenMFD ||
        obj.name === AIRCRAFT_NODES.MFD_Nav_Screen
      ) {
        // Anti-glare G1000 MFD glass: crisp live real-satellite moving map & EIS
        mat.color.setHex(0x04070b);
        mat.map = null;
        mat.emissive.setHex(0xffffff);
        mat.emissiveMap = textures.mfdTexture;
        mat.emissiveIntensity = 1.06;
        mat.roughness = 0.22;
        mat.metalness = 0.04;
        mat.envMapIntensity = 0.14;
        mat.vertexColors = false;
        mat.toneMapped = true;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_CockpitPanel ||
        matName === AIRCRAFT_MATERIALS.Mat_CockpitLeather ||
        matName === AIRCRAFT_MATERIALS.Mat_CockpitMetal
      ) {
        if (textures.cockpitColor && textures.cockpitNormal && textures.cockpitArm) {
          mat.color.setHex(0xffffff);
          mat.map = textures.cockpitColor;
          mat.normalMap = textures.cockpitNormal;
          mat.normalScale.set(0.72, 0.72);
          mat.aoMap = textures.cockpitArm;
          mat.aoMapIntensity = 0.62;
          mat.roughnessMap = textures.cockpitArm;
          mat.metalnessMap = textures.cockpitArm;
          mat.roughness = 1.0;
          mat.metalness = 1.0;
        } else {
          // Neutral charcoal placeholder until background 2K cockpit PBR finishes streaming (~150 ms)
          mat.color.setHex(matName === AIRCRAFT_MATERIALS.Mat_CockpitMetal ? 0x3b4048 : 0x1d2026);
          mat.roughness = matName === AIRCRAFT_MATERIALS.Mat_CockpitMetal ? 0.36 : 0.72;
          mat.metalness = matName === AIRCRAFT_MATERIALS.Mat_CockpitMetal ? 0.78 : 0.08;
        }
        mat.envMapIntensity = matName === AIRCRAFT_MATERIALS.Mat_CockpitMetal ? 1.05 : 0.52;
        mat.needsUpdate = true;
        cockpitPbrMaterials.push(mat);
      } else if (matName === AIRCRAFT_MATERIALS.Mat_CockpitBacklight) {
        mat.emissiveIntensity = Math.min(0.42, mat.emissiveIntensity || 0.35);
        mat.envMapIntensity = 0.25;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_RubberTire) {
        mat.roughness = Math.max(0.82, mat.roughness || 0.88);
        mat.metalness = Math.min(0.05, mat.metalness || 0.0);
        mat.envMapIntensity = 0.32;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_ExhaustMetal) {
        mat.envMapIntensity = 1.25;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_ChromeMetal) {
        mat.envMapIntensity = 1.45;
        mat.needsUpdate = true;
      } else if (matName === AIRCRAFT_MATERIALS.Mat_FuselageCarbon) {
        mat.envMapIntensity = 0.98;
        mat.needsUpdate = true;
      } else if (
        matName === AIRCRAFT_MATERIALS.Mat_NavRed ||
        matName === AIRCRAFT_MATERIALS.Mat_NavGreen ||
        matName === AIRCRAFT_MATERIALS.Mat_NavWhite ||
        matName === AIRCRAFT_MATERIALS.Mat_LandingBeam
      ) {
        mat.emissiveIntensity = Math.max(1.4, mat.emissiveIntensity || 1.55);
        mat.needsUpdate = true;
      }
    }
  });

  return { canopyGlassMaterials, fuselagePaintMaterials, cockpitPbrMaterials };
}

export async function createCirrusFlightScene(
  ctx: ThreeWebGPUContext,
  params: CirrusParams,
  viewportControls: ViewportControlStore,
  callbacks?: CreateCirrusSceneCallbacks,
): Promise<CirrusSceneInternalHandle> {
  const setupStartMs = performance.now();
  const { renderer, scene, camera, canvas, disposables } = ctx;

  viewportControls.setLoadingProgress(0.05);

  // Configure renderer for physical HDR + PCF aircraft self-shadows + ACES Filmic tone mapping
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  // Overlap high-poly Cirrus GLB + 4K/2K PBR fetches with Sky PMREM & real-Earth Z9/Z10 mosaic streaming
  let aircraftLoadRatio = 0;
  let terrainReady = false;
  const updateFetchProgress = () => {
    const ratio = 0.08 + aircraftLoadRatio * 0.44 + (terrainReady ? 0.24 : 0.06);
    viewportControls.setLoadingProgress(Math.min(0.78, ratio));
  };

  // Critical-path assets only (1.35 MB): fuselage + GLB unblock Frame 1 immediately;
  // cockpit 2K PBR maps stream concurrently in background and bind seamlessly (~150 ms).
  const coreAssetsPromise = Promise.all([
    loadCompressedGLB(`${ASSET_BASE}/cirrus-sr22t.glb`, disposables, (r) => {
      aircraftLoadRatio = r;
      updateFetchProgress();
    }),
    loadWebPTexture(`${ASSET_BASE}/fuselage_color.webp`, THREE.SRGBColorSpace, disposables),
    loadWebPTexture(`${ASSET_BASE}/fuselage_normal.webp`, THREE.NoColorSpace, disposables),
    loadWebPTexture(`${ASSET_BASE}/fuselage_arm.webp`, THREE.NoColorSpace, disposables),
    loadWebPTexture(`${ASSET_BASE}/prop_blur.webp`, THREE.SRGBColorSpace, disposables),
  ]);

  const cockpitAssetsPromise = Promise.all([
    loadWebPTexture(`${ASSET_BASE}/cockpit_color.webp`, THREE.SRGBColorSpace, disposables),
    loadWebPTexture(`${ASSET_BASE}/cockpit_normal.webp`, THREE.NoColorSpace, disposables),
    loadWebPTexture(`${ASSET_BASE}/cockpit_arm.webp`, THREE.NoColorSpace, disposables),
  ]);

  // Build Stratospheric Atmosphere, Temporally-Reprojected Volumetric Clouds & Sky PMREM
  const atmosphere = createAtmosphereClouds(scene, renderer, params);
  disposables.add(() => atmosphere.dispose());

  await yieldToMain();
  if (disposables.isDisposed) {
    throw new Error('Scene disposed during atmosphere bootstrap');
  }

  // Build Real-Earth Stitched Mega-Archipelago (Swiss Alps + Norway Fjords + SF Bay + 50 Ocean Islands + 320 km Ocean)
  const terrain = createTerrainWorld({
    applyAerialPerspective: atmosphere.applyAerialPerspective,
    sampleCloudShadow: atmosphere.sampleCloudShadow,
    initialRegion: params.region,
  });
  scene.add(terrain.terrainGroup);
  disposables.add(() => terrain.dispose());

  const terrainReadyPromise = terrain.readyPromise.then(() => {
    terrainReady = true;
    updateFetchProgress();
  });

  // Build Dual-Screen Garmin G1000 NXi Canvas2D Avionics (glTF flipY = false convention)
  const avionics = createG1000Avionics({
    sampleElevation: (x, z) => terrain.sampleElevation(x, z),
  });
  avionics.pfdTexture.flipY = false;
  avionics.pfdTexture.needsUpdate = true;
  avionics.mfdTexture.flipY = false;
  avionics.mfdTexture.needsUpdate = true;
  disposables.add(() => avionics.dispose());

  // Build Procedural Spatial Aviation Web Audio & bind directly to top-right HUD mute button
  const audio = createFlightAudio();
  disposables.add(() => audio.dispose());
  disposables.add(viewportControls.registerSoundscape(audio));

  const tryUnlockAudio = () => {
    if (!audio.muted && !audio.isUnlocked) {
      audio.unlock();
    }
  };
  disposables.listen(canvas, 'pointerdown', tryUnlockAudio, { passive: true });
  disposables.listen(window, 'keydown', tryUnlockAudio, { passive: true });

  const [[aircraftGltf, fuselageColor, fuselageNormal, fuselageArm, propBlur]] = await Promise.all([
    coreAssetsPromise,
    terrainReadyPromise,
  ]);

  if (disposables.isDisposed) {
    throw new Error('Scene disposed during asset & real-Earth tile load');
  }
  viewportControls.setLoadingProgress(0.8);

  const satelliteMapSource = terrain.getSatelliteMapSource();
  if (satelliteMapSource) {
    avionics.setSatelliteMapSource?.(satelliteMapSource);
  }

  let initialCockpitMaps: readonly [THREE.Texture, THREE.Texture, THREE.Texture] | null = null;
  if (params.cameraMode === 'cockpit') {
    initialCockpitMaps = await cockpitAssetsPromise;
    if (disposables.isDisposed) {
      throw new Error('Scene disposed during cockpit texture load');
    }
  }

  const { canopyGlassMaterials, fuselagePaintMaterials, cockpitPbrMaterials } =
    configureAircraftMaterials(aircraftGltf.scene, {
      fuselageColor,
      fuselageNormal,
      fuselageArm,
      cockpitColor: initialCockpitMaps?.[0] ?? null,
      cockpitNormal: initialCockpitMaps?.[1] ?? null,
      cockpitArm: initialCockpitMaps?.[2] ?? null,
      propBlur,
      pfdTexture: avionics.pfdTexture,
      mfdTexture: avionics.mfdTexture,
    });

  if (!initialCockpitMaps) {
    void cockpitAssetsPromise
      .then(([cockpitColor, cockpitNormal, cockpitArm]) => {
        if (disposables.isDisposed) return;
        for (const mat of cockpitPbrMaterials) {
          mat.color.setHex(0xffffff);
          mat.map = cockpitColor;
          mat.normalMap = cockpitNormal;
          mat.normalScale.set(0.72, 0.72);
          mat.aoMap = cockpitArm;
          mat.aoMapIntensity = 0.62;
          mat.roughnessMap = cockpitArm;
          mat.metalnessMap = cockpitArm;
          mat.roughness = 1.0;
          mat.metalness = 1.0;
          mat.needsUpdate = true;
        }
      })
      .catch(() => {
        // Keep clean dark charcoal fallback materials if background fetch fails
      });
  }

  const aircraftGroup = new THREE.Group();
  aircraftGroup.name = 'CirrusAircraftLayer';
  aircraftGroup.add(aircraftGltf.scene);
  scene.add(aircraftGroup);

  // Layer visibility state
  let cloudsVisible = true;
  let weatherFxVisible = true;

  // Initialize Fixed 12,000 m (FL394) Level-Cruise Flight Dynamics & 5-Camera Director
  const flightDynamics = createFlightDynamics({
    domElement: canvas,
    sampleElevation: (x, z) => terrain.sampleElevation(x, z),
    initialRegion: params.region,
    initialCameraMode: params.cameraMode,
    initialAutopilot: params.autopilot,
    onCameraModeChange: (mode) => {
      if (params.cameraMode !== mode) {
        params.cameraMode = mode;
        callbacks?.onParamsSync?.({ cameraMode: mode });
      }
    },
    onAutopilotChange: (enabled) => {
      if (params.autopilot !== enabled) {
        params.autopilot = enabled;
        callbacks?.onParamsSync?.({ autopilot: enabled });
      }
    },
    onFlapsChange: (flaps) => {
      if (Math.abs(params.flaps - flaps) > 0.001) {
        params.flaps = flaps;
        callbacks?.onParamsSync?.({ flaps });
      }
    },
    onRegionChange: (region) => {
      if (params.region !== region) {
        params.region = region;
        callbacks?.onParamsSync?.({ region });
      }
    },
  });
  flightDynamics.attachAircraft(aircraftGltf.scene);
  disposables.add(() => flightDynamics.dispose());

  // Register Studio Inspector Layer Toggles (folded by default)
  disposables.add(
    viewportControls.registerLayerToggles([
      {
        id: 'aircraft',
        label: 'Aircraft',
        visible: true,
        onChange: (visible) => {
          aircraftGroup.visible = visible;
        },
      },
      {
        id: 'clouds',
        label: 'Volumetric Clouds',
        visible: true,
        onChange: (visible) => {
          cloudsVisible = visible;
          atmosphere.resetTemporalHistory?.();
        },
      },
      {
        id: 'terrain',
        label: 'Real-Earth Terrain',
        visible: true,
        onChange: (visible) => {
          terrain.setTerrainVisible(visible);
        },
      },
      {
        id: 'ocean',
        label: 'Endless Ocean',
        visible: true,
        onChange: (visible) => {
          terrain.setOceanVisible?.(visible);
        },
      },
      {
        id: 'weatherFx',
        label: 'Weather FX',
        visible: true,
        onChange: (visible) => {
          weatherFxVisible = visible;
        },
      },
    ]),
  );

  // Wire WebGPU RenderPipeline:
  // scenePass -> Temporally-Reprojected Volumetric Cloud Composite + Windshield Rain -> Restrained HDR Bloom -> ACES Filmic
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const scenePassDepth = scenePass.getTextureNode('depth');
  const cloudComposite = atmosphere.createVolumetricCloudCompositeNode(
    scenePassColor,
    scenePassDepth.r,
    camera,
  );
  // Cache volumetric cloud composite into a single HDR HalfFloat RTT so compositing executes once per frame
  const cloudTex = convertToTexture(cloudComposite);
  // Restrained HDR bloom: threshold 1.55, strength 0.14 keeps G1000 crisp & prevents wing/cloud specular flare
  const bloomPass = bloom(cloudTex, 0.14, 0.4, 1.55);
  renderPipeline.outputNode = cloudTex.add(bloomPass);

  disposables.add(() => {
    bloomPass.dispose();
    cloudTex.dispose();
    scenePass.dispose();
    renderPipeline.dispose();
  });

  // Track latest telemetry, region/radio transitions & rolling FPS for stage metrics
  let currentRegion: RegionPreset = params.region;
  let currentRadioStation: RadioStationId = params.radioStation;
  let currentRadioVolume: number = params.radioVolume;
  let lastElapsed = 0;
  let prevLightningFlash = 0;
  let emaFps = 60;
  let telemetryNotifyAccum = 0;
  let lastReportedTileCount = -1;
  let lastTelemetry: FlightTelemetry = flightDynamics.getTelemetry();

  // Initialize cabin radio volume (never auto-plays while default station is 'off')
  audio.setRadioVolume?.(currentRadioVolume);
  if (currentRadioStation !== 'off') {
    audio.setRadioStation?.(currentRadioStation);
  }

  const applyWetnessAndCanopyLook = (cameraMode: CameraMode, rainWetness: number) => {
    const canopyOpacity = cameraMode === 'cockpit' ? 0.08 : 0.42;
    for (const mat of canopyGlassMaterials) {
      if (Math.abs(mat.opacity - canopyOpacity) > 0.005) {
        mat.opacity = canopyOpacity;
      }
    }

    const fuselageRoughness = THREE.MathUtils.lerp(1.0, 0.72, rainWetness);
    for (const mat of fuselagePaintMaterials) {
      if (Math.abs(mat.roughness - fuselageRoughness) > 0.01) {
        mat.roughness = fuselageRoughness;
      }
    }
  };

  const stepSimulation = (dt: number, elapsed: number) => {
    lastElapsed = elapsed;
    if (dt > 0.0005) {
      const instFps = Math.min(240, 1 / dt);
      emaFps = emaFps * 0.9 + instFps * 0.1;
    }

    // Sync inspector-controlled flight parameters cleanly into flightDynamics
    flightDynamics.setCameraMode(params.cameraMode);
    flightDynamics.setAutopilot(params.autopilot);
    flightDynamics.setFlaps(params.flaps);

    if (params.region !== currentRegion) {
      currentRegion = params.region;
      flightDynamics.setRegion(currentRegion);
      atmosphere.resetTemporalHistory?.();
    }

    if (params.radioStation !== currentRadioStation) {
      currentRadioStation = params.radioStation;
      audio.setRadioStation?.(currentRadioStation);
    }

    if (Math.abs(params.radioVolume - currentRadioVolume) > 0.005) {
      currentRadioVolume = THREE.MathUtils.clamp(params.radioVolume, 0, 1);
      audio.setRadioVolume?.(currentRadioVolume);
    }

    const pos = flightDynamics.aircraftPosition;
    const inCloud = cloudsVisible
      ? atmosphere.sampleCloudDensityCPU(pos.x, pos.y, pos.z, elapsed)
      : 0;

    // 1. Update aircraft kinematics, articulated control surfaces & active camera
    lastTelemetry = flightDynamics.update({
      dt,
      elapsed,
      camera,
      weather: params.weather,
      inCloud,
      autopilot: params.autopilot,
      cameraMode: params.cameraMode,
      flaps: params.flaps,
      region: currentRegion,
    });

    // 2. Update 12 km stratospheric Rayleigh/Mie sky, temporal cloud uniforms, lightning, rain & sun shadows
    atmosphere.update({
      dt,
      elapsed,
      camera,
      aircraftPos: flightDynamics.aircraftPosition,
      aircraftVel: flightDynamics.aircraftVelocity,
      cameraMode: params.cameraMode,
      weather: params.weather,
      sunElevation: params.sunElevation,
      sunAzimuth: params.sunAzimuth,
      cloudCoverage: params.cloudCoverage,
      cloudsVisible,
      weatherFxVisible,
      region: currentRegion,
    });

    const lightningFlash = atmosphere.getLightningFlashIntensity();
    const rainIntensity = atmosphere.getRainIntensity();
    const rainWetness = atmosphere.getRainWetness();

    // Trigger speed-of-sound delayed thunder on each storm lightning flash onset
    if (prevLightningFlash < 0.25 && lightningFlash >= 0.25) {
      audio.triggerThunder(2400 + ((elapsed * 791.3) % 2600));
    }
    prevLightningFlash = lightningFlash;

    // 3. Update real-Earth GPU clipmap terrain, 50 ocean islands & 320 km endless optical ocean
    terrain.update({
      dt,
      elapsed,
      cameraPos: camera.position,
      aircraftPos: flightDynamics.aircraftPosition,
      sunDirection: atmosphere.sunDirection,
      sunColor: atmosphere.getSunColor(),
      skyColor: atmosphere.getSkyColor(),
      rainWetness,
      windStrength: atmosphere.getWindStrength(),
      lightningFlash,
    });

    // 4. Adjust cockpit canopy clarity & wet clearcoat sheen
    applyWetnessAndCanopyLook(params.cameraMode, rainWetness);

    // 5. Stamp live cabin radio status & redraw Garmin G1000 PFD + 25 NM real-satellite MFD
    const radioStatus = audio.getRadioState?.();
    lastTelemetry.radioStation = radioStatus?.stationId ?? currentRadioStation;
    lastTelemetry.radioState =
      radioStatus?.state ?? (currentRadioStation === 'off' ? 'off' : 'playing');
    avionics.update(dt, elapsed, lastTelemetry, params.cameraMode === 'cockpit');

    // 6. Update procedural spatial aviation audio (with cockpit acoustic isolation filter)
    audio.update(dt, lastTelemetry, params.cameraMode, weatherFxVisible ? rainIntensity : 0);

    // Notify inspector telemetry widget & live earth tile HUD counter at ~8 Hz
    telemetryNotifyAccum += dt;
    if (telemetryNotifyAccum >= 0.125) {
      telemetryNotifyAccum = 0;
      callbacks?.onTelemetry?.({ ...lastTelemetry });
      const stats = terrain.getTileStats();
      const totalTiles = stats.baseTilesLoaded + stats.detailTilesLoaded;
      if (totalTiles !== lastReportedTileCount) {
        lastReportedTileCount = totalTiles;
        ctx.setTelemetryExtra({
          entities: totalTiles,
          entityLabel: 'earth tiles',
        });
      }
    }
  };

  // Run one initial sync at t=0 so camera, clouds, real-Earth terrain, and G1000 are framed before precompile
  stepSimulation(1 / 60, 0);
  callbacks?.onTelemetry?.({ ...lastTelemetry });

  const initialTileStats = terrain.getTileStats();
  lastReportedTileCount = initialTileStats.baseTilesLoaded + initialTileStats.detailTilesLoaded;
  ctx.setTelemetryExtra({
    entities: lastReportedTileCount,
    entityLabel: 'earth tiles',
  });

  // Precompile scene & temporally-reprojected volumetric cloud WGSL pipelines before dismissing loader
  viewportControls.setLoadingProgress(0.9);
  await precompileSceneAsync(renderer, scene, camera, disposables);
  if (!disposables.isDisposed) {
    atmosphere.updateCloudPass?.(renderer, camera, null);
    renderPipeline.render();
  }
  const readyMs = Math.round(performance.now() - setupStartMs);
  viewportControls.setLoadingProgress(null);

  // Imperative scene & director API
  const syncParams = (patch: Partial<CirrusParams>) => {
    Object.assign(params, patch);
    callbacks?.onParamsSync?.(patch);
  };

  const setShot = (shotId: number) => {
    const mode = CAMERA_MODE_BY_SHOT[shotId];
    if (!mode) return;
    syncParams({ cameraMode: mode });
    flightDynamics.setCameraMode(mode);
    atmosphere.resetTemporalHistory?.();
    stepSimulation(0, lastElapsed);
  };

  const setWeather = (weather: WeatherPreset) => {
    syncParams({ weather });
    atmosphere.resetTemporalHistory?.();
    // Advance atmosphere blend cleanly when switched via director hook so captures settle rapidly
    for (let i = 0; i < 6; i += 1) {
      atmosphere.update({
        dt: 0.45,
        elapsed: lastElapsed,
        camera,
        aircraftPos: flightDynamics.aircraftPosition,
        aircraftVel: flightDynamics.aircraftVelocity,
        cameraMode: params.cameraMode,
        weather: params.weather,
        sunElevation: params.sunElevation,
        sunAzimuth: params.sunAzimuth,
        cloudCoverage: params.cloudCoverage,
        cloudsVisible,
        weatherFxVisible,
        region: currentRegion,
      });
    }
    stepSimulation(0, lastElapsed);
  };

  const setRegion = (region: RegionPreset) => {
    if (!isValidRegion(region)) return;
    currentRegion = region;
    syncParams({ region });
    flightDynamics.setRegion(region);
    atmosphere.resetTemporalHistory?.();
    stepSimulation(0, lastElapsed);
  };

  const setTimeOfDay = (sunElevation: number, sunAzimuth?: number) => {
    const patch: Partial<CirrusParams> = {
      sunElevation: THREE.MathUtils.clamp(sunElevation, 1.5, 65),
    };
    if (sunAzimuth !== undefined && Number.isFinite(sunAzimuth)) {
      patch.sunAzimuth = ((sunAzimuth % 360) + 360) % 360;
    }
    syncParams(patch);
    stepSimulation(0, lastElapsed);
  };

  const setCloudCoverage = (coverage: number) => {
    syncParams({ cloudCoverage: THREE.MathUtils.clamp(coverage, 0.05, 0.95) });
    stepSimulation(0, lastElapsed);
  };

  const setAutopilot = (enabled: boolean) => {
    syncParams({ autopilot: Boolean(enabled) });
    flightDynamics.setAutopilot(Boolean(enabled));
  };

  const setFlaps = (flaps: number) => {
    const clamped = THREE.MathUtils.clamp(flaps, 0, 1);
    syncParams({ flaps: clamped });
    flightDynamics.setFlaps(clamped);
  };

  const setCockpitLook = (yawDeg: number, pitchDeg: number) => {
    if (params.cameraMode !== 'cockpit') {
      syncParams({ cameraMode: 'cockpit' });
      flightDynamics.setCameraMode('cockpit');
      atmosphere.resetTemporalHistory?.();
    }
    flightDynamics.setCockpitLook(yawDeg, pitchDeg);
    stepSimulation(0, lastElapsed);
  };

  const setRadio = (stationId: RadioStationId) => {
    if (!isValidRadioStation(stationId)) return;
    currentRadioStation = stationId;
    syncParams({ radioStation: stationId });
    audio.setRadioStation?.(stationId);
  };

  const setRadioVolume = (volume: number) => {
    const clamped = THREE.MathUtils.clamp(volume, 0, 1);
    currentRadioVolume = clamped;
    syncParams({ radioVolume: clamped });
    audio.setRadioVolume?.(clamped);
  };

  const cycleWeatherWithToast = () => {
    const curIdx = WEATHER_OPTIONS.findIndex((opt) => opt.id === params.weather);
    const next = WEATHER_OPTIONS[(curIdx + 1) % WEATHER_OPTIONS.length] ?? WEATHER_OPTIONS[0];
    if (!next) return;
    setWeather(next.id);
    callbacks?.onCockpitToast?.({
      tag: 'WX',
      label: next.label,
      detail: next.tag,
    });
  };

  const cycleTimeOfDayWithToast = () => {
    let closestIdx = 0;
    let closestErr = Number.POSITIVE_INFINITY;
    for (let i = 0; i < TIME_OF_DAY_PRESETS.length; i += 1) {
      const preset = TIME_OF_DAY_PRESETS[i];
      if (!preset) continue;
      const err =
        Math.abs(params.sunElevation - preset.sunElevation) * 3 +
        Math.abs(params.sunAzimuth - preset.sunAzimuth) * 0.2;
      if (err < closestErr) {
        closestErr = err;
        closestIdx = i;
      }
    }
    const next =
      TIME_OF_DAY_PRESETS[(closestIdx + 1) % TIME_OF_DAY_PRESETS.length] ?? TIME_OF_DAY_PRESETS[0];
    if (!next) return;
    setTimeOfDay(next.sunElevation, next.sunAzimuth);
    callbacks?.onCockpitToast?.({
      tag: 'SKY',
      label: next.label,
      detail: `${next.sunElevation}° SUN`,
    });
  };

  const cycleRadioWithToast = () => {
    const curIdx = RADIO_STATIONS.findIndex((s) => s.id === currentRadioStation);
    const next = RADIO_STATIONS[(curIdx + 1) % RADIO_STATIONS.length] ?? RADIO_STATIONS[0];
    setRadio(next.id);
    const spec = getRadioStation(next.id);
    callbacks?.onCockpitToast?.({
      tag: `COM1 ${spec.freqMhz}`,
      label: spec.label,
      detail: spec.callsign,
    });
  };

  // Effortless in-cockpit & exterior hotkeys: M weather · T time of day · B cabin radio
  disposables.listen(window, 'keydown', (event: KeyboardEvent) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableEventTarget(event.target)) return;
    if (event.code === 'KeyM') {
      cycleWeatherWithToast();
    } else if (event.code === 'KeyT') {
      cycleTimeOfDayWithToast();
    } else if (event.code === 'KeyB') {
      cycleRadioWithToast();
    }
  });

  // Direct 3D Cockpit Instrument Click-Hotspots (active strictly in cockpit mode on crisp < 5 px click)
  const cockpitRaycaster = new THREE.Raycaster();
  const cockpitPointerNdc = new THREE.Vector2();
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownButton = -1;

  disposables.listen(
    canvas,
    'pointerdown',
    (event: PointerEvent) => {
      pointerDownX = event.clientX;
      pointerDownY = event.clientY;
      pointerDownButton = event.button;
    },
    { passive: true },
  );

  disposables.listen(
    canvas,
    'pointerup',
    (event: PointerEvent) => {
      if (params.cameraMode !== 'cockpit' || pointerDownButton !== 0) return;
      const dragDist = Math.hypot(event.clientX - pointerDownX, event.clientY - pointerDownY);
      if (dragDist >= 5) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      cockpitPointerNdc.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );

      cockpitRaycaster.setFromCamera(cockpitPointerNdc, camera);
      const hits = cockpitRaycaster.intersectObject(aircraftGroup, true);
      for (const hit of hits) {
        const obj = hit.object;
        const name = obj.name;
        if (
          name === AIRCRAFT_NODES.Canopy_Glass ||
          name === AIRCRAFT_NODES.Prop_BlurDisk ||
          name === AIRCRAFT_NODES.Prop_Hub
        ) {
          continue;
        }
        const parentName = obj.parent?.name ?? '';
        const combined = `${name} ${parentName}`;
        if (
          name === AIRCRAFT_NODES.MFD_Nav_Screen ||
          parentName === AIRCRAFT_NODES.MFD_Nav_Screen
        ) {
          cycleWeatherWithToast();
          return;
        }
        if (
          name === AIRCRAFT_NODES.MFD_PFD_Screen ||
          parentName === AIRCRAFT_NODES.MFD_PFD_Screen
        ) {
          cycleTimeOfDayWithToast();
          return;
        }
        if (
          name === AIRCRAFT_NODES.Throttle_Lever ||
          parentName === AIRCRAFT_NODES.Throttle_Lever ||
          /throttle|pedestal|bolster|radio|com|gtc|audio/i.test(combined)
        ) {
          cycleRadioWithToast();
          return;
        }
        // Stop on first opaque cockpit surface so clicking the glareshield or panel frame doesn't trigger through
        break;
      }
    },
    { passive: true },
  );

  const reset = () => {
    currentRegion = DEFAULT_CIRRUS_PARAMS.region;
    currentRadioStation = DEFAULT_CIRRUS_PARAMS.radioStation;
    currentRadioVolume = DEFAULT_CIRRUS_PARAMS.radioVolume;
    audio.setRadioStation?.(currentRadioStation);
    audio.setRadioVolume?.(currentRadioVolume);
    syncParams({ ...DEFAULT_CIRRUS_PARAMS });
    flightDynamics.reset();
    atmosphere.resetTemporalHistory?.();
    setWeather(DEFAULT_CIRRUS_PARAMS.weather);
  };

  const getMetrics = (): CirrusStageMetrics => {
    const tileStats = terrain.getTileStats();
    return {
      fps: Math.round(emaFps * 10) / 10,
      drawCalls: renderer.info.render.drawCalls ?? renderer.info.render.calls ?? 0,
      triangles: renderer.info.render.triangles ?? 0,
      isWebGPU: ctx.isWebGPU,
      readyMs,
      weather: params.weather,
      cameraMode: params.cameraMode,
      region: currentRegion,
      cruiseAltitudeMeters: CRUISE_ALTITUDE_METERS,
      autopilot: params.autopilot,
      telemetry: { ...lastTelemetry },
      tileStats,
    };
  };

  const controller: ThreeWebGPUController = {
    update: (dt, elapsed) => {
      stepSimulation(dt, elapsed);
    },
    render: () => {
      atmosphere.updateCloudPass?.(renderer, camera, null);
      renderPipeline.render();
    },
    resize: () => {
      atmosphere.resetTemporalHistory?.();
      stepSimulation(0, lastElapsed);
    },
    reset,
    dispose: () => {
      viewportControls.setLoadingProgress(null);
    },
  };

  return {
    controller,
    applyParams: (nextParams) => {
      Object.assign(params, nextParams);
      stepSimulation(0, lastElapsed);
    },
    setShot,
    setWeather,
    setRegion,
    setTimeOfDay,
    setCloudCoverage,
    setAutopilot,
    setFlaps,
    setCockpitLook,
    setRadio,
    setRadioVolume,
    cycleWeather: cycleWeatherWithToast,
    cycleTimeOfDay: cycleTimeOfDayWithToast,
    cycleRadio: cycleRadioWithToast,
    getTelemetry: () => ({ ...lastTelemetry }),
    getMetrics,
    reset,
  };
}

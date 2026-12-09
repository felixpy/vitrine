import type { ParamRecord } from '@engine/core/inspector';
import { SoundscapeController } from '@engine/core/soundscape';
import type { ViewportControlStore } from '@engine/core/viewport-controls';
import {
  loadCompressedGLB,
  loadPBRTextureSet,
  type PBRTextureSet,
  precompileSceneAsync,
  yieldToMain,
} from '@engine/three/assetLoader';
import {
  createAtmosphericBackdropNode,
  createProceduralSkyPMREM,
  createVolumetricLightShafts,
} from '@engine/three/atmosphere';
import { proceduralBumpNormal } from '@engine/three/proceduralBump';
import {
  computeResponsiveFov,
  type ThreeWebGPUContext,
  type ThreeWebGPUController,
} from '@engine/three/ThreeWebGPUViewport';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  dot,
  exp,
  Fn,
  float,
  floor,
  fract,
  hash,
  instancedArray,
  instanceIndex,
  length,
  max,
  mix,
  mx_fractal_noise_float,
  normalize,
  normalWorld,
  pass,
  positionLocal,
  positionWorld,
  pow,
  reflector,
  screenUV,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { buildDetailedStationCat } from './catBuilder';
import { buildKyotoRealm, buildTokyoRealm, type HeroGeometryMap, type HeroMeshId } from './realms';
import {
  createCorrugatedZincPBR,
  createCreosoteSleeperPBR,
  createExitSignTexture,
  createHazardStripesTexture,
  createMapleLeafTexture,
  createNewspaperTexture,
  createStationClockFaceTexture,
  createStationSignTexture,
  createTactileYellowPBR,
  createTimetableTexture,
  createWetFloorSignTexture,
} from './textures';

export type PortalRealmId = 'station' | 'tokyo' | 'kyoto';

export interface ThreeImpossiblePortalsParams extends ParamRecord {
  bloomIntensity: number;
  rainIntensity: number;
  frameAccent: number;
  realmMotion: number;
  doorSpin: boolean;
  doorSpinSpeed: number;
  turntable: boolean;
}

export const DEFAULT_PORTAL_PARAMS: ThreeImpossiblePortalsParams = {
  bloomIntensity: 0.28,
  rainIntensity: 1.0,
  frameAccent: 1.0,
  realmMotion: 1.0,
  doorSpin: true,
  doorSpinSpeed: 0.32,
  turntable: false,
};

export interface PortalShotSpec {
  id: number;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  turntable?: boolean;
}

export const PORTAL_SHOTS: readonly PortalShotSpec[] = [
  {
    id: 1,
    label: 'Tokyo Platform',
    position: [-19.0, 11.2, 21.2],
    target: [-0.15, 0.92, -0.15],
  },
  {
    id: 2,
    label: 'Edge Paradox',
    position: [3.35, 2.35, 11.4],
    target: [1.35, 1.95, 0.95],
  },
  {
    id: 3,
    label: 'Kyoto Rear',
    position: [15.4, 8.6, -11.2],
    target: [0.35, 1.15, 0.25],
  },
  {
    id: 4,
    label: '360° Showcase',
    position: [-20.0, 12.0, 21.0],
    target: [-0.1, 1.1, -0.1],
    turntable: true,
  },
];

export interface ThreeImpossiblePortalsHandle {
  controller: ThreeWebGPUController;
  setShot: (shotId: number) => void;
  setCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  setDoorYaw: (yaw: number) => void;
  setLoopPeriod: (periodSimSec: number, startDoorYaw?: number) => void;
  setParticlesVisible: (visible: boolean) => void;
  stepThroughPortal: (realm: PortalRealmId) => void;
  getActiveRealm: () => PortalRealmId;
}

const PORTAL_W = 2.66;
const PORTAL_H = 3.92;
const DOOR_POS = new THREE.Vector3(1.45, 0.0, 1.02);
const DOOR_YAW = -Math.PI * 0.34;
const RAIN_COUNT = 4096;

export async function createThreeImpossiblePortalsScene(
  ctx: ThreeWebGPUContext,
  params: ThreeImpossiblePortalsParams,
  viewportControls: ViewportControlStore,
): Promise<ThreeImpossiblePortalsHandle> {
  const { renderer, scene: stationScene, camera, canvas, disposables: bag } = ctx;

  // Enable real-time WebGPU shadows
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const disposables: (() => void)[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(() => item.dispose());
    return item;
  };

  // =========================================================================
  // 1. Load Draco-Compressed Blender 5.3 Studio GLB + WebP PBR Sets (start fetch IMMEDIATELY!)
  // =========================================================================
  viewportControls.setLoadingProgress(0.06);
  let glbProgress = 0;
  let texDone = 0;
  const totalTexSets = 5;
  const updateLoadRatio = () => {
    const ratio = 0.06 + glbProgress * 0.4 + (texDone / totalTexSets) * 0.2;
    viewportControls.setLoadingProgress(Math.min(0.68, ratio));
  };

  const bindArmUv0 = (pbr: PBRTextureSet): PBRTextureSet => {
    if (pbr.armMap) pbr.armMap.channel = 0;
    texDone += 1;
    updateLoadRatio();
    return pbr;
  };

  const assetBase = '/assets/three-impossible-portals';
  const assetsPromise = Promise.all([
    loadCompressedGLB(`${assetBase}/scene.glb`, bag, (ratio) => {
      glbProgress = ratio;
      updateLoadRatio();
    }),
    loadPBRTextureSet(`${assetBase}/textures/concrete`, bag, {
      repeat: [3, 3],
      hasArm: true,
      flipY: false,
    }).then(bindArmUv0),
    loadPBRTextureSet(`${assetBase}/textures/cedar`, bag, {
      repeat: [2, 2],
      hasArm: true,
      flipY: false,
    }).then(bindArmUv0),
    loadPBRTextureSet(`${assetBase}/textures/soil`, bag, {
      repeat: [2, 2],
      hasArm: true,
      flipY: false,
    }).then(bindArmUv0),
    loadPBRTextureSet(`${assetBase}/textures/ballast`, bag, {
      repeat: [3, 6],
      hasArm: true,
      flipY: false,
    }).then(bindArmUv0),
    loadPBRTextureSet(`${assetBase}/textures/bronze`, bag, {
      repeat: [2, 4],
      hasArm: true,
      flipY: false,
    }).then(bindArmUv0),
    loadPBRTextureSet(`${assetBase}/textures/fern_frond`, bag, {
      repeat: [1, 1],
      hasArm: false,
      flipY: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
    loadPBRTextureSet(`${assetBase}/textures/maple_spray`, bag, {
      repeat: [1, 1],
      hasArm: false,
      flipY: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
    loadPBRTextureSet(`${assetBase}/textures/pine_bough`, bag, {
      repeat: [1, 1],
      hasArm: false,
      flipY: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
  ]);

  // Directional nocturnal & autumn sky PMREM environments generated while assets stream in parallel
  const stationEnvMap = createProceduralSkyPMREM(renderer, bag, {
    preset: 'nocturnal',
    zenithColor: '#0c1626',
    horizonColor: '#1b2b42',
    nadirColor: '#05080f',
    keyColor: '#98c2f4',
    keyDirection: [-0.55, 0.72, 0.45],
    keyIntensity: 5.4,
    warmBounceColor: '#ffab54',
    warmBounceDirection: [0.58, 0.16, 0.48],
    warmBounceIntensity: 3.4,
    rimColor: '#6ca0e8',
    rimDirection: [0.52, 0.45, -0.72],
    rimIntensity: 3.1,
  });
  const kyotoEnvMap = createProceduralSkyPMREM(renderer, bag, {
    preset: 'autumn',
    keyDirection: [0.58, 0.68, -0.32],
  });

  // Rich midnight rainy slate-blue radial studio backdrop cleanly silhouetting dark steel canopy, rails & 220 dangling roots!
  stationScene.background = new THREE.Color('#152030');
  stationScene.backgroundNode = createAtmosphericBackdropNode('#202f42', '#0f1722', {
    center: [0.5, 0.47],
    radius: 0.96,
    exponent: 1.12,
  });
  stationScene.environment = stationEnvMap;
  stationScene.environmentIntensity = 0.36;

  const [
    loadedGlb,
    concretePBR,
    cedarPBR,
    soilPBR,
    ballastPBR,
    bronzePBR,
    fernPBR,
    mapleSprayPBR,
    cedarBoughPBR,
  ] = await assetsPromise;

  if (!bag.isDisposed) {
    viewportControls.setLoadingProgress(0.72);
    await yieldToMain();
  }

  const requireGlbGeometry = (nodeName: string): THREE.BufferGeometry => {
    const node = loadedGlb.getNode<THREE.Mesh>(nodeName);
    if (!node || !node.geometry) {
      throw new Error(`Missing required Blender studio mesh node "${nodeName}" in scene.glb`);
    }
    return node.geometry;
  };

  const glbPropNodeNames: Record<HeroMeshId, string> = {
    station_bench: 'Prop_StationBench',
    vintage_suitcase: 'Prop_VintageSuitcase',
    wet_floor_sign: 'Prop_WetFloorSign',
    station_clock: 'Prop_StationClock',
    canopy_lamp: 'Prop_CanopyLamp',
    alley_crate: 'Prop_AlleyCrate',
    tokyo_street_lamp: 'Prop_TokyoStreetLamp',
    postbox_showa: 'Prop_PostboxShowa',
    torii_vermilion: 'Prop_ToriiVermilion',
    torii_dark: 'Prop_ToriiDark',
    kyoto_lantern_stone: 'Prop_KyotoLantern',
    kyoto_stone_step: 'Prop_KyotoStoneStep',
    tokyo_vending: 'Prop_TokyoVending',
    izakaya_lantern: 'Prop_IzakayaLantern',
    umbrella_handle: 'Prop_UmbrellaHandle',
    umbrella_canopy: 'Prop_UmbrellaCanopy',
    kyoto_maple_trunk: 'Prop_KyotoMapleTrunk',
    kyoto_maple_leaves: 'Prop_KyotoMapleLeaves',
    kyoto_bamboo_stalks: 'Prop_KyotoBambooStalks',
    kyoto_bamboo_leaves: 'Prop_KyotoBambooLeaves',
  };

  const heroGeos = {} as HeroGeometryMap;
  for (const [id, nodeName] of Object.entries(glbPropNodeNames) as [HeroMeshId, string][]) {
    heroGeos[id] = requireGlbGeometry(nodeName);
  }

  const cutawayEmbankmentGeo = requireGlbGeometry('CutawayEmbankment');
  const cutawayCobblesGeo = requireGlbGeometry('CutawayCobbles');
  const cutawayPipesGeo = requireGlbGeometry('CutawayPipes');
  const tracksideFernsGeo = requireGlbGeometry('TracksideFerns');
  const tracksideMossGeo = requireGlbGeometry('TracksideMoss');
  const chippedCopingGeo = requireGlbGeometry('ChippedCoping');
  const canopyGutterGeo = requireGlbGeometry('CanopyGutterDownspout');
  const ornateDoorwayFrameGeo = requireGlbGeometry('OrnateDoorwayFrame');
  const ornateDoorwayBrassGeo = requireGlbGeometry('OrnateDoorwayBrass');

  // =========================================================================
  // 2. Dual Off-Axis HDR Portal RenderTargets + TSL Portal Materials
  //    Capped at 1280px long-edge (preserving exact viewport aspect ratio) because the
  //    doorway occupies <25% of the viewport — razor-sharp at >2x supersampling while
  //    cutting ~85% offscreen portal fillrate on 4K displays!
  // =========================================================================
  const computePortalRtSize = (w: number, h: number, dpr: number): [number, number] => {
    const rawW = Math.max(256, Math.round(w * dpr * 0.72));
    const rawH = Math.max(256, Math.round(h * dpr * 0.72));
    const maxLongEdge = 1280;
    const longest = Math.max(rawW, rawH);
    if (longest <= maxLongEdge) return [rawW, rawH];
    const scale = maxLongEdge / longest;
    return [Math.max(256, Math.round(rawW * scale)), Math.max(256, Math.round(rawH * scale))];
  };
  const initSize = ctx.getSize();
  const [initRtW, initRtH] = computePortalRtSize(initSize.width, initSize.height, initSize.dpr);
  const rtOpts = {
    type: THREE.HalfFloatType,
    samples: 0,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  };

  const rtTokyo = track(new THREE.RenderTarget(initRtW, initRtH, rtOpts));
  const rtKyoto = track(new THREE.RenderTarget(initRtW, initRtH, rtOpts));
  const rtReturnTokyo = track(new THREE.RenderTarget(initRtW, initRtH, rtOpts));
  const rtReturnKyoto = track(new THREE.RenderTarget(initRtW, initRtH, rtOpts));

  const makePortalMaterial = (rt: THREE.RenderTarget): THREE.MeshBasicNodeMaterial => {
    const mat = track(
      new THREE.MeshBasicNodeMaterial({
        side: THREE.FrontSide,
      }),
    );
    // Sample linear HDR portal texture in screen space (matches WebGPU RenderTarget top-down UV!)
    mat.colorNode = texture(rt.texture, screenUV).rgb;
    return mat;
  };

  const portalTokyoMat = makePortalMaterial(rtTokyo);
  const portalKyotoMat = makePortalMaterial(rtKyoto);
  const portalReturnTokyoMat = makePortalMaterial(rtReturnTokyo);
  const portalReturnKyotoMat = makePortalMaterial(rtReturnKyoto);

  // =========================================================================
  // 3. Build Completely Isolated Tokyo & Kyoto Full-Scale Portal Scenes
  // =========================================================================
  const tokyoRealm = buildTokyoRealm(
    heroGeos,
    PORTAL_W,
    PORTAL_H,
    portalReturnTokyoMat,
    stationEnvMap,
    track,
    bag,
  );
  const kyotoRealm = buildKyotoRealm(
    heroGeos,
    PORTAL_W,
    PORTAL_H,
    portalReturnKyotoMat,
    kyotoEnvMap,
    { mapleSpray: mapleSprayPBR, cedarBough: cedarBoughPBR },
    track,
    bag,
  );

  // =========================================================================
  // 4. Floating Midnight Japanese Rural Train Platform (`未知駅`)
  // =========================================================================
  const tactilePBR = track(createTactileYellowPBR());
  const sleeperPBR = track(createCreosoteSleeperPBR());
  const zincPBR = track(createCorrugatedZincPBR());

  const stationSignTex = track(createStationSignTexture());
  const timetableTex = track(createTimetableTexture());
  const clockFaceTex = track(createStationClockFaceTexture());
  const newspaperTex = track(createNewspaperTexture());
  const exitSignTex = track(createExitSignTexture());
  const wetFloorTex = track(createWetFloorSignTexture());
  const hazardTex = track(createHazardStripesTexture());
  const leafCrimsonTex = track(createMapleLeafTexture('crimson'));
  const leafGoldTex = track(createMapleLeafTexture('gold'));

  // Shared real-time station uniforms (hoisted so concreteMat, puddles, rain & ground splashes all share them)
  const uTime = uniform(0);
  const uRainStrength = uniform(params.rainIntensity);
  const uFrameAccent = uniform(params.frameAccent);
  const uTokyoSpillPos = uniform(new THREE.Vector3(0.45, 2.05, 1.55));
  const uKyotoSpillPos = uniform(new THREE.Vector3(2.45, 2.15, 0.55));

  // Reusable 3-layer procedural cellular raindrop ripple field (returns vec3(gradX, gradZ, ringHeight))
  // Produces dozens of crisp, organically staggered concentric raindrop impact rings per square meter!
  const evalCellularRainRipples = (p2: THREE.Node<'vec2'>) => {
    const evalLayer = (scale: number, timeScale: number, seedOff: number, ang: number) => {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rx = p2.x.mul(ca).sub(p2.y.mul(sa)).mul(scale);
      const rz = p2.x.mul(sa).add(p2.y.mul(ca)).mul(scale);
      const cellX = floor(rx);
      const cellZ = floor(rz);
      const locX = fract(rx);
      const locZ = fract(rz);

      const cellId = cellX.mul(127.1).add(cellZ.mul(311.7)).add(seedOff);
      const hx = hash(cellId);
      const hz = hash(cellId.add(73.13));
      const hPh = hash(cellId.add(191.77));
      const hSpd = hash(cellId.add(317.41)).mul(0.35).add(0.85);

      const dropX = hx.mul(0.56).add(0.22);
      const dropZ = hz.mul(0.56).add(0.22);
      const dx = locX.sub(dropX);
      const dz = locZ.sub(dropZ);
      const dist = length(vec2(dx, dz)).add(0.0001);

      const age = fract(uTime.mul(timeScale).mul(hSpd).add(hPh));
      const radius = age.mul(0.44);
      const delta = dist.sub(radius);
      const env = exp(delta.mul(delta).mul(-380.0))
        .mul(smoothstep(float(0.0), float(0.08), age))
        .mul(pow(clamp(float(1.0).sub(age), float(0), float(1)), float(1.75)))
        .mul(smoothstep(float(0.48), float(0.32), dist));

      const wave = sin(delta.mul(64.0)).mul(env);
      const dirX = dx.div(dist);
      const dirZ = dz.div(dist);
      const wgx = dirX.mul(ca).add(dirZ.mul(sa)).mul(wave);
      const wgz = dirZ.mul(ca).sub(dirX.mul(sa)).mul(wave);
      return vec3(wgx, wgz, wave);
    };

    const l1 = evalLayer(0.92, 0.78, 13.7, 0.0);
    const l2 = evalLayer(1.48, 1.08, 97.3, 0.74);
    const l3 = evalLayer(2.25, 1.42, 241.9, 1.48);
    return l1.mul(0.48).add(l2.mul(0.36)).add(l3.mul(0.26)).mul(uRainStrength);
  };

  // World-Space Non-Repeating Station Platform Concrete Slab Material (ZERO identical repeating tiles!)
  // Dry & matte under the sheltered cedar canopy roof, visibly rain-soaked & glistening everywhere outside!
  const concreteMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.05,
    }),
  );
  {
    const wp = positionWorld;
    const p2 = vec2(wp.x, wp.z);

    // 1.52m × 1.52m expansion joint grid + unique hash per individual concrete slab
    const slabCoord = p2.div(1.52);
    const slabId = floor(slabCoord);
    const slabFract = slabCoord.fract();
    const slabHash = hash(slabId.x.mul(127.1).add(slabId.y.mul(311.7)));

    const jointDist = abs(slabFract.x.sub(0.5)).max(abs(slabFract.y.sub(0.5)));
    const isJoint = smoothstep(float(0.478), float(0.496), jointDist);

    // Multi-scale irrational-frequency domain-warped world-space noise (ZERO tiling periodicity!)
    const warpX = mx_fractal_noise_float(
      vec3(wp.x.mul(0.31), wp.z.mul(0.29), float(1.4)),
      3,
      2.05,
      0.5,
    );
    const warpZ = mx_fractal_noise_float(
      vec3(wp.x.mul(0.27), wp.z.mul(0.33), float(4.8)),
      3,
      2.05,
      0.5,
    );
    const warpedP = vec3(wp.x.add(warpX.mul(1.15)), wp.z.add(warpZ.mul(1.15)), float(0.5));

    const macroWeather = mx_fractal_noise_float(warpedP.mul(0.42), 4, 2.08, 0.52).mul(0.5).add(0.5);
    const stainNoise = mx_fractal_noise_float(
      vec3(wp.x.mul(0.73).add(warpZ.mul(0.6)), wp.z.mul(0.69).sub(warpX.mul(0.6)), float(7.2)),
      4,
      2.12,
      0.54,
    )
      .mul(0.5)
      .add(0.5);
    const microGrit = mx_fractal_noise_float(
      vec3(wp.x.mul(11.5), wp.z.mul(11.5), float(2.3)),
      3,
      2.1,
      0.55,
    )
      .mul(0.5)
      .add(0.5);

    // Exact sheltered canopy roof dry footprint (`X ∈ [-2.68, 5.58]`, `Z ∈ [-4.64, -1.60]`)
    // with organic drip-line variation so ONLY under-canopy stays dry while all exposed concrete is rain-soaked!
    const dripJitter = warpX.mul(0.16);
    const dryCanX = smoothstep(float(-2.74), float(-2.36), wp.x.add(dripJitter)).mul(
      smoothstep(float(5.68), float(5.32), wp.x.sub(dripJitter)),
    );
    const dryCanZ = smoothstep(float(-1.46), float(-1.82), wp.z.add(dripJitter));
    const canopySheltered = dryCanX.mul(dryCanZ);
    const wetExposed = float(1.0).sub(canopySheltered);
    const rainSoak = clamp(
      wetExposed
        .mul(mix(float(0.84), float(1.0), stainNoise))
        .mul(clamp(uRainStrength, float(0.25), float(1.2))),
      float(0),
      float(1),
    );

    // Animated thin-film raindrop ripples shimmering across the wet exposed concrete!
    const concRip = evalCellularRainRipples(p2);

    // Dual irrational-scale world-space PBR concrete sampling (ZERO tiling repetition, crisp aggregate pitting!)
    const pbrUvA = vec2(wp.x.mul(0.43).add(warpX.mul(0.08)), wp.z.mul(0.43).add(warpZ.mul(0.08)));
    const pbrUvB = vec2(wp.x.mul(0.97).sub(warpZ.mul(0.06)), wp.z.mul(0.97).add(warpX.mul(0.06)));
    const pbrColA = texture(concretePBR.map, pbrUvA).rgb;
    const pbrColB = texture(concretePBR.map, pbrUvB).rgb;
    const pbrArmA = texture(concretePBR.armMap, pbrUvA).rgb;
    const pbrArmB = texture(concretePBR.armMap, pbrUvB).rgb;
    const pbrCol = mix(pbrColA, pbrColB, float(0.42));
    const pbrAo = mix(pbrArmA.r, pbrArmB.r, float(0.45));
    const pbrRgh = mix(pbrArmA.g, pbrArmB.g, float(0.45));

    // Hairline concrete expansion cracks & subtle aggregate wear
    const crackField = abs(
      mx_fractal_noise_float(vec3(wp.x.mul(1.65), wp.z.mul(1.65), float(9.1)), 4, 2.15, 0.52),
    );
    const hairlineCrack = smoothstep(float(0.042), float(0.007), crackField).mul(0.42);

    // Subtle per-slab tone variation + moss/grime near back fence (`z < -3.8`) + rust/water drip stain along canopy line (`z ~ -1.55`)!
    const slabTone = mix(float(0.84), float(1.1), slabHash);
    const baseGray = pbrCol
      .mul(vec3(0.56, 0.58, 0.61))
      .mul(slabTone)
      .mul(mix(float(0.74), float(1.12), pbrAo))
      .mul(mix(float(0.82), float(1.16), macroWeather))
      .mul(mix(float(0.86), float(1.14), microGrit))
      .mul(float(1.0).sub(hairlineCrack));

    // Grounded contact AO beneath canopy columns, bench, portal sill & back safety fence!
    const portalFootDist = length(vec2(wp.x.sub(1.45), wp.z.sub(1.02)).mul(vec2(0.75, 1.45)));
    const portalContactAO = smoothstep(float(1.65), float(0.35), portalFootDist).mul(0.24);
    const benchAO = smoothstep(
      float(1.35),
      float(0.35),
      length(vec2(wp.x.sub(0.35), wp.z.add(3.65))),
    ).mul(0.28);
    const fenceGrime = smoothstep(float(-3.4), float(-4.5), wp.z).mul(0.38);
    const dripStreak = exp(pow(wp.z.add(1.56), float(2)).mul(-14.0))
      .mul(smoothstep(float(-2.7), float(-2.3), wp.x))
      .mul(smoothstep(float(5.6), float(5.2), wp.x))
      .mul(stainNoise)
      .mul(0.34);
    let col = mix(baseGray, vec3(0.14, 0.165, 0.135), fenceGrime);
    col = mix(col, vec3(0.12, 0.11, 0.1), dripStreak);
    col = col.mul(float(1.0).sub(clamp(portalContactAO.add(benchAO), float(0), float(0.42))));
    // Darken rain-soaked exposed concrete realistically vs dry textured under-canopy concrete
    col = mix(col, col.mul(vec3(0.46, 0.5, 0.56)), rainSoak).mul(float(1.0).sub(isJoint.mul(0.68)));
    const filmRingGlint = max(concRip.z, float(0)).mul(rainSoak).mul(0.022);
    col = col.add(vec3(0.45, 0.66, 0.88).mul(filmRingGlint));

    concreteMat.colorNode = col;
    const dryConcreteRgh = clamp(
      pbrRgh.mul(0.55).add(mix(float(0.38), float(0.48), microGrit)),
      float(0.76),
      float(0.96),
    );
    const wetConcreteRgh = clamp(
      mix(float(0.42), float(0.18), stainNoise).add(pbrRgh.sub(0.5).mul(0.14)),
      float(0.16),
      float(0.54),
    );
    concreteMat.roughnessNode = clamp(
      mix(dryConcreteRgh, wetConcreteRgh, rainSoak)
        .add(isJoint.mul(0.22))
        .add(hairlineCrack.mul(0.18)),
      float(0.16),
      float(0.96),
    );
    concreteMat.normalNode = proceduralBumpNormal(
      microGrit
        .mul(mix(float(0.48), float(0.18), rainSoak))
        .add(pbrAo.mul(0.24))
        .add(macroWeather.mul(0.14))
        .sub(isJoint.mul(0.34))
        .sub(hairlineCrack.mul(0.38))
        .add(concRip.z.mul(rainSoak).mul(0.26)),
      0.0115,
    );
  }

  const concreteEdgeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#464d56',
      roughness: 0.84,
      metalness: 0.04,
      vertexColors: true,
    }),
  );
  concretePBR.applyTo(concreteEdgeMat, {
    normalScale: 0.55,
    aoMapIntensity: 0.75,
    roughness: 0.92,
    metalness: 0.08,
  });

  // Authentic 4-Layer Japanese Railway Civil-Engineering Foundation & Sub-Base Cross-Section!
  // Layer 1 (-0.45 -> -0.62): Concrete foundation footing / compacted grey track-ballast sub-base
  // Layer 2 (-0.62 -> -0.86): Pale crushed limestone gravel drainage bedding
  // Layer 3 (-0.86 -> -1.18): Warm earthy ochre-brown sandy clay engineering backfill around utility pipes
  // Layer 4 (-1.18 -> -1.52): Deep fractured dark basalt-slate subgrade bedrock!
  const strataMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.04,
    }),
  );
  {
    const wp = positionWorld;
    const nw = normalize(normalWorld);
    const uvSide = vec2(wp.x.add(wp.z).mul(0.42), wp.y.mul(0.85));
    const soilTex = texture(soilPBR.map, uvSide).rgb;
    const concTex = texture(concretePBR.map, uvSide.mul(1.2)).rgb;
    const ballTex = texture(ballastPBR.map, uvSide.mul(1.4)).rgb;

    const warp = mx_fractal_noise_float(
      vec3(wp.x.mul(0.55), wp.y.mul(0.45), wp.z.mul(0.55)),
      3,
      2.05,
      0.5,
    ).mul(0.065);
    const grain = mx_fractal_noise_float(wp.mul(8.5), 3, 2.15, 0.52).mul(0.5).add(0.5);
    const yEff = wp.y.add(warp);

    const underTrack = smoothstep(float(-3.2), float(-3.8), wp.x);
    const footingConc = concTex
      .mul(vec3(0.52, 0.54, 0.57))
      .mul(mix(float(0.84), float(1.14), grain));
    const trackBallastSub = ballTex
      .mul(vec3(0.72, 0.72, 0.74))
      .mul(mix(float(0.8), float(1.18), grain));
    const layer1Col = mix(footingConc, trackBallastSub, underTrack);
    const layer2Gravel = mix(concTex, ballTex, float(0.55))
      .mul(vec3(0.78, 0.74, 0.66))
      .mul(mix(float(0.8), float(1.18), grain));
    const layer3Clay = soilTex
      .mul(vec3(0.78, 0.58, 0.42))
      .mul(mix(float(0.76), float(1.18), grain));
    const layer4Bedrock = concTex
      .mul(vec3(0.24, 0.27, 0.32))
      .mul(mix(float(0.72), float(1.16), grain));

    const m2 = smoothstep(float(-0.58), float(-0.67), yEff);
    const m3 = smoothstep(float(-0.82), float(-0.92), yEff);
    const m4 = smoothstep(float(-1.14), float(-1.26), yEff);

    let sCol = mix(layer1Col, layer2Gravel, m2);
    sCol = mix(sCol, layer3Clay, m3);
    sCol = mix(sCol, layer4Bedrock, m4);
    const bottomShade = smoothstep(float(-0.35), float(-0.88), nw.y);
    sCol = mix(sCol, vec3(0.06, 0.07, 0.085), bottomShade);

    strataMat.colorNode = sCol;
    strataMat.roughnessNode = mix(float(0.92), float(0.78), m4);
    strataMat.normalNode = proceduralBumpNormal(grain, 0.018);
  }

  // Cohesive weathered basalt-granite retaining masonry matching the damp platform cutaway strata
  const cutawayCobbleMat = track(
    new THREE.MeshStandardNodeMaterial({
      normalMap: concretePBR.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      metalness: 0.04,
    }),
  );
  {
    const wp = positionWorld;
    const vAo = attribute('color', 'vec3').r;
    const stoneGrain = mx_fractal_noise_float(wp.mul(6.8), 3, 2.1, 0.54).mul(0.5).add(0.5);
    const moistureVar = mx_fractal_noise_float(
      vec3(wp.x.mul(1.9), wp.y.mul(3.4), wp.z.mul(1.9)),
      3,
      2.0,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    // Deep rain-dampened basalt/granite retaining masonry so dressed blocks integrate seamlessly into the dark wet platform cutaway
    const depthDarken = smoothstep(float(-0.55), float(-1.28), wp.y);
    const upperMasonry = mix(vec3(0.068, 0.074, 0.084), vec3(0.125, 0.132, 0.144), stoneGrain);
    const lowerBasalt = mix(vec3(0.036, 0.042, 0.05), vec3(0.072, 0.078, 0.088), stoneGrain);
    let col = mix(upperMasonry, lowerBasalt, depthDarken);
    col = col.mul(mix(float(0.76), float(1.08), moistureVar)).mul(mix(float(0.5), float(1.0), vAo));
    cutawayCobbleMat.colorNode = col;
    cutawayCobbleMat.roughnessNode = clamp(
      mix(float(0.72), float(0.9), stoneGrain).sub(depthDarken.mul(0.06)),
      float(0.64),
      float(0.94),
    );
    cutawayCobbleMat.normalNode = proceduralBumpNormal(stoneGrain, 0.015);
  }

  const cutawayPipeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#5d3e30',
      roughness: 0.62,
      metalness: 0.76,
      vertexColors: true,
    }),
  );
  bronzePBR.applyTo(cutawayPipeMat, {
    normalScale: 0.55,
    aoMapIntensity: 0.85,
    roughness: 0.74,
    metalness: 0.72,
  });
  cutawayPipeMat.color.set('#8f5d46');

  // (No subterranean tree roots under an urban Japanese concrete railway station!)

  // Delicate photographic trackside lacy woodland ferns & damp retaining-wall moss
  const tracksideFernMat = track(
    new THREE.MeshStandardNodeMaterial({
      normalMap: fernPBR.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: 0.64,
      metalness: 0.02,
      alphaTest: 0.3,
      side: THREE.DoubleSide,
    }),
  );
  {
    const wp = positionWorld;
    const fTex = texture(fernPBR.map, uv());
    const nV = mx_fractal_noise_float(wp.mul(3.8), 2, 2.0, 0.5).mul(0.5).add(0.5);
    tracksideFernMat.colorNode = fTex.rgb
      .mul(vec3(0.62, 0.78, 0.54))
      .mul(mix(float(0.58), float(0.96), nV));
    tracksideFernMat.opacityNode = fTex.a;
  }

  const tracksideMossMat = track(
    new THREE.MeshStandardNodeMaterial({
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  {
    const wp = positionWorld;
    const nM = mx_fractal_noise_float(wp.mul(8.5), 3, 2.1, 0.5).mul(0.5).add(0.5);
    tracksideMossMat.colorNode = mix(vec3(0.06, 0.16, 0.05), vec3(0.18, 0.34, 0.1), nM);
    tracksideMossMat.normalNode = proceduralBumpNormal(nM, 0.016);
  }

  const footingBasaltMat = track(
    new THREE.MeshStandardMaterial({
      color: '#101216',
      roughness: 0.94,
      metalness: 0.04,
    }),
  );

  const tactileMat = track(
    new THREE.MeshStandardMaterial({
      map: tactilePBR.map,
      normalMap: tactilePBR.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: tactilePBR.roughnessMap,
      roughness: 0.52,
      metalness: 0.04,
    }),
  );

  const ballastMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.05,
    }),
  );
  {
    const wp = positionWorld;
    const bUv = vec2(wp.x.mul(0.75), wp.z.mul(0.75));
    const bCol = texture(ballastPBR.map, bUv).rgb;
    const bArm = texture(ballastPBR.armMap, bUv).rgb;
    const bGrit = mx_fractal_noise_float(wp.mul(14.0), 3, 2.2, 0.55).mul(0.5).add(0.5);
    // Authentic dark oil/grease & iron-oxide brake-dust darkening right along the 1067mm railway center (`x ≈ -4.95`)!
    const railGrease = smoothstep(float(0.78), float(0.18), abs(wp.x.add(4.95))).mul(0.44);
    const dampRock = bCol
      .mul(vec3(0.66, 0.68, 0.72))
      .mul(mix(float(0.7), float(1.12), bArm.r))
      .mul(mix(float(0.82), float(1.16), bGrit));
    ballastMat.colorNode = mix(dampRock, vec3(0.09, 0.085, 0.08), railGrease);
    ballastMat.roughnessNode = clamp(
      bArm.g.mul(0.55).add(0.38).sub(railGrease.mul(0.2)),
      float(0.56),
      float(0.96),
    );
    ballastMat.normalNode = proceduralBumpNormal(bGrit.mul(0.65).add(bArm.r.mul(0.35)), 0.02);
  }

  const sleeperMat = track(
    new THREE.MeshStandardMaterial({
      map: sleeperPBR.map,
      normalMap: sleeperPBR.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: sleeperPBR.roughnessMap,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );

  const railSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#464d56',
      roughness: 0.42,
      metalness: 0.68,
      envMapIntensity: 0.4,
    }),
  );

  // Authentic rain-darkened railway rail head: rusted oxidized flanks + dark burnished gunmetal crown (zero white blowout)
  const railHeadMat = track(
    new THREE.MeshStandardNodeMaterial({
      envMapIntensity: 0.36,
    }),
  );
  {
    const wp = positionWorld;
    const isTopCrown = smoothstep(float(0.65), float(0.92), normalWorld.y);
    const wearStreak = mx_fractal_noise_float(
      vec3(wp.x.mul(36.0), wp.y.mul(8.0), wp.z.mul(1.8)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const rustPatch = mx_fractal_noise_float(
      vec3(wp.x.mul(9.0), wp.y.mul(14.0), wp.z.mul(4.5)),
      3,
      2.0,
      0.55,
    )
      .mul(0.5)
      .add(0.5);

    const rustFlank = mix(vec3(0.14, 0.085, 0.062), vec3(0.24, 0.145, 0.1), rustPatch);
    const burnishedCrown = mix(vec3(0.15, 0.165, 0.19), vec3(0.28, 0.31, 0.35), wearStreak);
    railHeadMat.colorNode = mix(rustFlank, burnishedCrown, isTopCrown);
    railHeadMat.roughnessNode = mix(
      mix(float(0.76), float(0.9), rustPatch),
      mix(float(0.36), float(0.52), wearStreak),
      isTopCrown,
    );
    railHeadMat.metalnessNode = mix(float(0.32), float(0.68), isTopCrown);
    railHeadMat.normalNode = proceduralBumpNormal(
      wearStreak.mul(0.5).add(rustPatch.mul(0.5)),
      0.0028,
    );
  }

  const railWebMat = track(
    new THREE.MeshStandardMaterial({
      color: '#524034',
      roughness: 0.68,
      metalness: 0.62,
    }),
  );

  // Weathered painted Japanese railway dark steel (subtle rain streaks, micro-rust & damp base patina!)
  const darkSteelMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.76,
    }),
  );
  {
    const wp = positionWorld;
    const rustN = mx_fractal_noise_float(
      vec3(wp.x.mul(5.2), wp.y.mul(1.8), wp.z.mul(5.2)),
      3,
      2.1,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const baseDamp = smoothstep(float(0.55), float(0.02), wp.y);
    const rustMask = smoothstep(float(0.62), float(0.86), rustN).mul(baseDamp.mul(0.65).add(0.25));
    const paintCol = vec3(0.11, 0.13, 0.16).mul(mix(float(0.82), float(1.16), rustN));
    const rustCol = vec3(0.26, 0.13, 0.075);
    darkSteelMat.colorNode = mix(paintCol, rustCol, rustMask.mul(0.55));
    darkSteelMat.roughnessNode = mix(float(0.42), float(0.82), rustMask);
    darkSteelMat.normalNode = proceduralBumpNormal(rustN, 0.005);
  }

  const galvPipeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#7c858e',
      roughness: 0.34,
      metalness: 0.84,
    }),
  );

  const cedarMat = track(
    new THREE.MeshStandardMaterial({
      color: '#b48a6a',
      roughness: 0.72,
      metalness: 0.04,
    }),
  );
  cedarPBR.applyTo(cedarMat, {
    normalScale: 0.55,
    aoMapIntensity: 0.8,
    roughness: 0.86,
    metalness: 0.04,
  });

  // Weathered rain-streaked corrugated galvanized zinc canopy roof (subtle oxidation & seam grime!)
  const zincRoofMat = track(
    new THREE.MeshStandardNodeMaterial({
      normalMap: zincPBR.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
    }),
  );
  {
    const wp = positionWorld;
    const zTex = texture(zincPBR.map, uv()).rgb;
    const zRgh = texture(zincPBR.roughnessMap, uv()).r;
    const streak = mx_fractal_noise_float(
      vec3(wp.x.mul(3.2), wp.y.mul(0.8), wp.z.mul(1.1)),
      3,
      2.1,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const rustOx = smoothstep(float(0.66), float(0.88), streak).mul(0.45);
    const eaveGrime = smoothstep(float(-2.4), float(-1.62), wp.z).mul(0.28);
    let col = zTex.mul(mix(float(0.76), float(1.08), streak)).mul(float(1.0).sub(eaveGrime));
    col = mix(col, vec3(0.24, 0.16, 0.11), rustOx.mul(0.55));
    zincRoofMat.colorNode = col;
    zincRoofMat.metalnessNode = mix(float(0.68), float(0.3), rustOx);
    zincRoofMat.roughnessNode = clamp(
      zRgh.mul(0.55).add(0.28).add(rustOx.mul(0.34)),
      float(0.36),
      float(0.88),
    );
  }

  // 4a. Sculpted Organic Fractured Cutaway Embankment, Embedded Granite Cobbles,
  //     Protruding Rusted Cast-Iron Drainage Pipes, Dangling Subsoil Root Tendrils & Chipped Concrete Coping!
  const embankment = new THREE.Mesh(cutawayEmbankmentGeo, strataMat);
  embankment.castShadow = true;
  embankment.receiveShadow = true;
  stationScene.add(embankment);

  const cutawayCobbles = new THREE.Mesh(cutawayCobblesGeo, cutawayCobbleMat);
  cutawayCobbles.castShadow = true;
  cutawayCobbles.receiveShadow = true;
  stationScene.add(cutawayCobbles);

  const cutawayPipes = new THREE.Mesh(cutawayPipesGeo, cutawayPipeMat);
  cutawayPipes.castShadow = true;
  cutawayPipes.receiveShadow = true;
  stationScene.add(cutawayPipes);

  const tracksideFerns = new THREE.Mesh(tracksideFernsGeo, tracksideFernMat);
  tracksideFerns.castShadow = true;
  tracksideFerns.receiveShadow = true;
  stationScene.add(tracksideFerns);

  const tracksideMoss = new THREE.Mesh(tracksideMossGeo, tracksideMossMat);
  tracksideMoss.castShadow = true;
  tracksideMoss.receiveShadow = true;
  stationScene.add(tracksideMoss);

  const platformSlab = new THREE.Mesh(track(new THREE.BoxGeometry(9.75, 0.45, 9.44)), [
    concreteEdgeMat,
    concreteEdgeMat,
    concreteMat,
    footingBasaltMat,
    concreteEdgeMat,
    concreteEdgeMat,
  ]);
  platformSlab.position.set(1.425, -0.225, 0);
  platformSlab.receiveShadow = true;
  stationScene.add(platformSlab);

  // Sculpted beveled individual concrete coping slabs along trackside edge (from Blender scene.glb!)
  const copingLip = new THREE.Mesh(chippedCopingGeo, concreteEdgeMat);
  copingLip.castShadow = true;
  copingLip.receiveShadow = true;
  stationScene.add(copingLip);

  const weepGeo = track(new THREE.BoxGeometry(0.06, 0.12, 0.18));
  for (let wz = -3.8; wz <= 3.8; wz += 1.52) {
    const weep = new THREE.Mesh(weepGeo, footingBasaltMat);
    weep.position.set(-3.46, -0.36, wz);
    stationScene.add(weep);
  }

  // Yellow tactile braille warning strip along platform edge (`X = -2.92`)
  const tactileStrip = new THREE.Mesh(track(new THREE.PlaneGeometry(0.36, 9.36)), tactileMat);
  tactileStrip.rotation.x = -Math.PI / 2;
  tactileStrip.position.set(-2.92, 0.003, 0);
  tactileStrip.receiveShadow = true;
  stationScene.add(tactileStrip);

  // =========================================================================
  // 4b. True 1:1 Real-Time `TSL reflector()` Wet Mirror Puddles & Full Exposed Rain Sheen
  //     with Dense 3-Layer Cellular Raindrop Ripples!
  // =========================================================================
  const puddleReflection = reflector({ resolutionScale: 0.48, bounces: false });
  disposables.push(() => puddleReflection.dispose());

  // Spans the full concrete platform surface (`X: [-3.41, 6.26]`, `Z: [-4.68, 4.68]`) with zero clipped rectangle edges!
  const puddleGeo = track(new THREE.PlaneGeometry(9.68, 9.36, 1, 1));
  const puddleMat = track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
    }),
  );
  {
    const wp = positionWorld;
    const p2 = vec2(wp.x, wp.z);
    const viewDir = normalize(cameraPosition.sub(wp));

    // Broad organic rainwater puddle pools across the ENTIRE exposed platform + wet mirror film everywhere rain falls!
    const basinNoise = mx_fractal_noise_float(
      vec3(p2.x.mul(0.34).add(1.4), p2.y.mul(0.34).sub(0.8), float(0.2)),
      3,
      2.05,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const heroPool1 = exp(length(p2.sub(vec2(0.05, 1.85))).mul(-0.3));
    const heroPool2 = exp(length(p2.sub(vec2(3.55, 0.35))).mul(-0.32));
    const heroPool3 = exp(length(p2.sub(vec2(-1.45, -0.15))).mul(-0.36));
    const heroPool4 = exp(length(p2.sub(vec2(2.65, 3.05))).mul(-0.34));
    const rawPool = max(
      basinNoise.mul(0.95),
      max(heroPool1, max(heroPool2, max(heroPool3, heroPool4))),
    );

    // Crisp natural dry/wet drip-line boundary right under the canopy eave (`X ∈ [-2.68, 5.58]`, `Z < -1.60`)
    const dripWarp = mx_fractal_noise_float(
      vec3(wp.x.mul(1.8), wp.z.mul(1.8), float(3.1)),
      2,
      2.0,
      0.5,
    ).mul(0.16);
    const dryCanopyX = smoothstep(float(-2.74), float(-2.36), wp.x.add(dripWarp)).mul(
      smoothstep(float(5.68), float(5.32), wp.x.sub(dripWarp)),
    );
    const dryCanopyZ = smoothstep(float(-1.46), float(-1.82), wp.z.add(dripWarp));
    const canopyExposedMask = float(1.0).sub(dryCanopyX.mul(dryCanopyZ));

    // Gentle edge feather only in the outermost 12cm of the cutaway slab (no clipped interior box!)
    const edgeMaskX = smoothstep(float(-3.4), float(-3.12), wp.x).mul(
      smoothstep(float(6.26), float(6.02), wp.x),
    );
    const edgeMaskZ = smoothstep(float(4.68), float(4.46), abs(wp.z));
    // Softly attenuate mirror opacity directly over the raised yellow tactile braille blocks so they stay readable
    const tactileAtten = float(1.0).sub(
      smoothstep(float(0.24), float(0.14), abs(wp.x.sub(-2.92))).mul(0.55),
    );

    const deepPuddle = smoothstep(float(0.46), float(0.74), rawPool);
    // Natural organic puddles with crisp damp concrete between them (ZERO neon mirror-rink flood!)
    const wetnessCoverage = mix(float(0.1), float(0.92), deepPuddle)
      .mul(canopyExposedMask)
      .mul(edgeMaskX)
      .mul(edgeMaskZ)
      .mul(tactileAtten);

    // Subtle physical normal-warped raindrop ripples across wet puddles (NO cartoon white bullseye rings!)
    const rip = evalCellularRainRipples(p2);
    const microCap = mx_fractal_noise_float(
      vec3(p2.x.mul(5.8), p2.y.mul(5.8), uTime.mul(0.75)),
      2,
      2.0,
      0.5,
    ).mul(0.0022);

    const uvOffset = vec2(rip.x.mul(0.022).add(microCap), rip.y.mul(0.022).sub(microCap));
    puddleReflection.uvNode = clamp(
      screenUV.flipX().add(uvOffset),
      vec2(0.002, 0.002),
      vec2(0.998, 0.998),
    );

    const ndotv = clamp(dot(vec3(0, 1, 0), viewDir), float(0.08), float(1.0));
    const fresnel = mix(float(0.32), float(0.92), pow(float(1.0).sub(ndotv), float(2.4)));

    const wetBase = vec3(0.018, 0.024, 0.036);
    // Soft Reinhard-style highlight compression on mirror reflections so overhead station clock/lamps
    // reflect naturally with warm tonal roll-off instead of stark clipped white blobs beside the Wet Floor sign!
    const reflRaw = max(puddleReflection.rgb, vec3(0, 0, 0)).mul(0.84);
    const reflRgb = reflRaw.div(vec3(1.0, 1.0, 1.0).add(reflRaw.mul(0.72)));
    const toTokyo = exp(length(p2.sub(vec2(uTokyoSpillPos.x, uTokyoSpillPos.z))).mul(-0.34));
    const toKyoto = exp(length(p2.sub(vec2(uKyotoSpillPos.x, uKyotoSpillPos.z))).mul(-0.34));
    const ringTint = vec3(0.55, 0.78, 1.0)
      .add(vec3(0.25, 0.72, 0.95).mul(toTokyo).mul(0.55))
      .add(vec3(1.0, 0.65, 0.25).mul(toKyoto).mul(0.65));
    // Whisper-subtle physical specular ring crest (0.065)
    const ringCrest = max(rip.z, float(0)).mul(0.065);
    const ringTrough = max(rip.z.negate(), float(0)).mul(0.12);

    puddleMat.colorNode = mix(wetBase, reflRgb, fresnel)
      .mul(float(1.0).sub(ringTrough))
      .add(ringTint.mul(ringCrest));
    puddleMat.opacityNode = clamp(
      wetnessCoverage
        .mul(mix(float(0.4), float(0.84), fresnel))
        .add(ringCrest.mul(canopyExposedMask).mul(edgeMaskX).mul(edgeMaskZ).mul(0.16)),
      float(0),
      float(0.88),
    );
  }

  const puddleMesh = new THREE.Mesh(puddleGeo, puddleMat);
  puddleMesh.rotation.x = -Math.PI / 2;
  puddleMesh.position.set(1.425, 0.0045, 0.0);
  puddleMesh.renderOrder = 1;
  puddleMesh.add(puddleReflection.target);
  stationScene.add(puddleMesh);

  // =========================================================================
  // 4c. Left Railway Track Bed (1067mm Cape Gauge) — Open Rainy Midnight Track
  //     (Steady calm green block signal aspect; foreground bare catenary pole removed)
  // =========================================================================
  const trackCenterX = -4.95;
  const railTopY = -0.294;
  const halfGauge = 0.54;

  // Ballast sits strictly on top of embankment (`Y: [-0.45, -0.42]`) & stops 2mm left of platformSlab (`X = -3.452`) — ZERO Z-fighting!
  const ballastBed = new THREE.Mesh(track(new THREE.BoxGeometry(2.998, 0.03, 9.44)), ballastMat);
  ballastBed.position.set(-4.951, -0.435, 0);
  ballastBed.receiveShadow = true;
  stationScene.add(ballastBed);

  // 180 Instanced 3D Crushed Granite Ballast Stones scattered across the trackbed for macro depth!
  const ballastStoneGeo = track(new THREE.DodecahedronGeometry(0.055, 1));
  const ballastStoneInst = new THREE.InstancedMesh(ballastStoneGeo, ballastMat, 180);
  const bDummy = new THREE.Object3D();
  for (let i = 0; i < 180; i++) {
    const h1 = Math.abs(Math.sin(i * 127.1 + 31.7) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin(i * 269.5 + 11.3) * 43758.5453) % 1;
    const h3 = Math.abs(Math.sin(i * 419.2 + 7.9) * 43758.5453) % 1;
    bDummy.position.set(trackCenterX + (h1 - 0.5) * 2.7, -0.415 + h3 * 0.02, (h2 - 0.5) * 9.1);
    bDummy.rotation.set(h1 * 6.2, h2 * 6.2, h3 * 6.2);
    bDummy.scale.set(0.75 + h1 * 0.7, 0.45 + h3 * 0.35, 0.75 + h2 * 0.65);
    bDummy.updateMatrix();
    ballastStoneInst.setMatrixAt(i, bDummy.matrix);
  }
  ballastStoneInst.instanceMatrix.needsUpdate = true;
  ballastStoneInst.receiveShadow = true;
  stationScene.add(ballastStoneInst);

  // 15 timber creosote sleepers with steel tie-plates & rail Pandrol clip bolts
  const sleeperGeo = track(new THREE.BoxGeometry(1.96, 0.11, 0.21));
  const clipGeo = track(new THREE.BoxGeometry(0.15, 0.025, 0.14));
  const boltGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 0.022, 8));
  for (let i = 0; i < 15; i++) {
    const sz = -4.34 + i * 0.62;
    const sl = new THREE.Mesh(sleeperGeo, sleeperMat);
    sl.position.set(trackCenterX, -0.43, sz);
    sl.receiveShadow = true;
    stationScene.add(sl);

    for (const side of [-1, 1]) {
      const rx = trackCenterX + side * halfGauge;
      const clip = new THREE.Mesh(clipGeo, darkSteelMat);
      clip.position.set(rx, -0.368, sz);
      stationScene.add(clip);
      for (const bx of [-0.055, 0.055]) {
        const bolt = new THREE.Mesh(boltGeo, railWebMat);
        bolt.position.set(rx + bx, -0.352, sz);
        stationScene.add(bolt);
      }
    }
  }

  // Twin I-profile steel rails (base, rusted web, polished running crown at `Y = -0.294`)
  const railBaseGeo = track(new THREE.BoxGeometry(0.1, 0.02, 9.44));
  const railWebGeo = track(new THREE.BoxGeometry(0.032, 0.058, 9.44));
  const railHeadGeo = track(new THREE.BoxGeometry(0.064, 0.034, 9.44));
  for (const side of [-1, 1]) {
    const rx = trackCenterX + side * halfGauge;
    const rBase = new THREE.Mesh(railBaseGeo, railWebMat);
    rBase.position.set(rx, -0.36, 0);
    stationScene.add(rBase);

    const rWeb = new THREE.Mesh(railWebGeo, railWebMat);
    rWeb.position.set(rx, -0.33, 0);
    stationScene.add(rWeb);

    const rHead = new THREE.Mesh(railHeadGeo, railHeadMat);
    rHead.position.set(rx, railTopY - 0.017, 0);
    stationScene.add(rHead);
  }

  // Trackside JR Block Signal Mast (`(-6.05, -0.45, -3.55)`) — CALM STEADY EMERALD ASPECT (ZERO FLASHING!)
  const signalGroup = new THREE.Group();
  signalGroup.position.set(-6.05, -0.45, -3.55);
  const sigMast = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.065, 0.078, 3.88, 18)),
    darkSteelMat,
  );
  sigMast.position.y = 1.94;
  sigMast.castShadow = true;
  signalGroup.add(sigMast);

  const stripeRingGeo = track(new THREE.CylinderGeometry(0.081, 0.081, 0.24, 18));
  const whitePaintMat = track(
    new THREE.MeshStandardMaterial({ color: '#d8dee6', roughness: 0.45 }),
  );
  for (const sy of [0.6, 1.12, 1.64, 2.16]) {
    const ring = new THREE.Mesh(stripeRingGeo, whitePaintMat);
    ring.position.y = sy;
    signalGroup.add(ring);
  }

  // Maintenance ladder rungs along signal mast
  const rungGeo = track(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 8));
  rungGeo.rotateZ(Math.PI / 2);
  for (let ry = 0.5; ry <= 3.1; ry += 0.32) {
    const rung = new THREE.Mesh(rungGeo, galvPipeMat);
    rung.position.set(-0.08, ry, -0.05);
    signalGroup.add(rung);
  }

  const sigHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.78, 0.28)), darkSteelMat);
  sigHead.position.set(0.14, 3.55, 0.06);
  sigHead.castShadow = true;
  signalGroup.add(sigHead);

  // Dark semicircular sun visors over both signal lenses
  const sigVisorGeo = track(
    new THREE.CylinderGeometry(0.098, 0.098, 0.16, 16, 1, true, 0, Math.PI),
  );
  sigVisorGeo.rotateZ(Math.PI / 2);
  sigVisorGeo.rotateY(Math.PI / 2);
  for (const vy of [3.36, 3.72]) {
    const visor = new THREE.Mesh(sigVisorGeo, darkSteelMat);
    visor.position.set(0.14, vy + 0.01, 0.24);
    signalGroup.add(visor);
  }

  const sigUnlitGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#1b1418',
      roughness: 0.16,
      metalness: 0.22,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }),
  );
  // Crisp alternating emerald-green (bottom) / crimson-red (top) railway signal aspects (switches every 2s)
  const sigGreenGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#34ec98',
      emissive: '#12d67c',
      emissiveIntensity: 1.72,
      roughness: 0.12,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
  );
  const sigRedGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#ff485c',
      emissive: '#e62238',
      emissiveIntensity: 1.78,
      roughness: 0.12,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
  );
  const sigLensDomeGeo = track(
    new THREE.SphereGeometry(0.086, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42),
  );
  sigLensDomeGeo.rotateX(Math.PI / 2);
  const sigBezelGeo = track(new THREE.TorusGeometry(0.088, 0.011, 10, 22));

  const sigBottomLens = new THREE.Mesh(sigLensDomeGeo, sigGreenGlassMat);
  sigBottomLens.position.set(0.14, 3.36, 0.195);
  signalGroup.add(sigBottomLens);
  const sigBottomBezel = new THREE.Mesh(sigBezelGeo, darkSteelMat);
  sigBottomBezel.position.set(0.14, 3.36, 0.206);
  signalGroup.add(sigBottomBezel);

  const sigTopLens = new THREE.Mesh(sigLensDomeGeo, sigUnlitGlassMat);
  sigTopLens.position.set(0.14, 3.72, 0.195);
  signalGroup.add(sigTopLens);
  const sigTopBezel = new THREE.Mesh(sigBezelGeo, darkSteelMat);
  sigTopBezel.position.set(0.14, 3.72, 0.206);
  signalGroup.add(sigTopBezel);

  // Subtle tight local fill so the sun visor & wet rails catch whichever signal aspect is active
  const sigAspectLight = new THREE.PointLight('#1ce688', 2.4, 3.6, 1.8);
  sigAspectLight.position.set(0.14, 3.36, 0.36);
  signalGroup.add(sigAspectLight);
  const sigGreenColor = new THREE.Color('#1ce688');
  const sigRedColor = new THREE.Color('#ff3448');
  let lastSignalIsGreen = true;
  stationScene.add(signalGroup);

  // Trackside detailed grey railway relay cabinet (louver vents, rain hood, latch) & concrete kilometer marker
  const relayGroup = new THREE.Group();
  relayGroup.position.set(-6.05, -0.42, 2.42);
  const relayPaintMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.28,
    }),
  );
  {
    const wp = positionWorld;
    const rStreak = mx_fractal_noise_float(
      vec3(wp.x.mul(7.5), wp.y.mul(1.6), wp.z.mul(7.5)),
      3,
      2.1,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const rGrit = mx_fractal_noise_float(wp.mul(16.0), 2, 2.0, 0.5).mul(0.5).add(0.5);
    const baseDirt = smoothstep(float(-0.08), float(-0.38), wp.y).mul(0.34);
    relayPaintMat.colorNode = vec3(0.26, 0.29, 0.33)
      .mul(mix(float(0.8), float(1.12), rStreak))
      .mul(mix(float(0.9), float(1.08), rGrit))
      .mul(float(1.0).sub(baseDirt));
    relayPaintMat.roughnessNode = clamp(
      mix(float(0.64), float(0.86), rGrit).add(baseDirt.mul(0.12)),
      float(0.58),
      float(0.92),
    );
    relayPaintMat.normalNode = proceduralBumpNormal(rStreak.mul(0.45).add(rGrit.mul(0.55)), 0.005);
  }
  const relayPlinth = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.58, 0.14, 0.5)),
    concreteEdgeMat,
  );
  relayPlinth.position.y = 0.07;
  relayGroup.add(relayPlinth);
  const relayBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.52, 0.92, 0.44)), relayPaintMat);
  relayBox.position.y = 0.6;
  relayBox.castShadow = true;
  relayGroup.add(relayBox);
  const relayRoof = new THREE.Mesh(track(new THREE.BoxGeometry(0.58, 0.045, 0.5)), darkSteelMat);
  relayRoof.position.y = 1.07;
  relayRoof.rotation.z = -0.06;
  relayGroup.add(relayRoof);
  const relayDoor = new THREE.Mesh(track(new THREE.BoxGeometry(0.02, 0.78, 0.36)), relayPaintMat);
  relayDoor.position.set(0.265, 0.6, 0);
  relayGroup.add(relayDoor);
  const relayLatch = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.09, 0.024)), galvPipeMat);
  relayLatch.position.set(0.28, 0.62, 0.12);
  relayGroup.add(relayLatch);
  for (let vi = 0; vi < 4; vi++) {
    const vent = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.018, 0.24)), darkSteelMat);
    vent.position.set(0.275, 0.28 + vi * 0.045, 0);
    relayGroup.add(vent);
  }
  stationScene.add(relayGroup);

  // Weathered matte concrete Japanese trackside kilometer post (`距離標`) with damp base grime & dark top cap
  const kmPostGroup = new THREE.Group();
  kmPostGroup.position.set(-3.72, -0.45, 1.95);
  const kmConcreteMat = track(
    new THREE.MeshStandardMaterial({
      color: '#6b7076',
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.22,
    }),
  );
  const kmGrimeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#3c4045',
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.18,
    }),
  );
  const kmBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.52, 0.075)), kmConcreteMat);
  kmBody.position.y = 0.26;
  kmBody.castShadow = true;
  kmBody.receiveShadow = true;
  kmPostGroup.add(kmBody);
  const kmBaseGrime = new THREE.Mesh(track(new THREE.BoxGeometry(0.114, 0.14, 0.079)), kmGrimeMat);
  kmBaseGrime.position.y = 0.07;
  kmPostGroup.add(kmBaseGrime);
  const kmCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.116, 0.045, 0.08)), darkSteelMat);
  kmCap.position.y = 0.54;
  kmPostGroup.add(kmCap);
  const kmBand = new THREE.Mesh(track(new THREE.BoxGeometry(0.114, 0.045, 0.079)), darkSteelMat);
  kmBand.position.y = 0.38;
  kmPostGroup.add(kmBand);
  stationScene.add(kmPostGroup);

  // =========================================================================
  // 4d. Open Steel-and-Cedar Platform Shelter Canopy (`未知駅`)
  // =========================================================================
  const canopyGroup = new THREE.Group();
  stationScene.add(canopyGroup);

  const hazardMat = track(
    new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.54,
      metalness: 0.16,
    }),
  );

  // H-Beam structural steel columns + yellow/black hazard base sleeves + anchor plates
  const colShaftGeo = track(new THREE.BoxGeometry(0.15, 3.45, 0.15));
  const colFlangeGeo = track(new THREE.BoxGeometry(0.19, 3.45, 0.032));
  const hazardSleeveGeo = track(new THREE.BoxGeometry(0.205, 0.88, 0.205));
  const colBaseGeo = track(new THREE.BoxGeometry(0.34, 0.04, 0.34));
  const braceGeo = track(new THREE.BoxGeometry(0.08, 0.08, 1.15));

  const colCoords: readonly [number, number][] = [
    [-2.18, -4.18],
    [1.58, -4.18],
    [5.05, -4.18],
    [-2.18, -2.05],
  ];

  for (const [cx, cz] of colCoords) {
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);
    const shaft = new THREE.Mesh(colShaftGeo, darkSteelMat);
    shaft.position.y = 1.725;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    cg.add(shaft);

    for (const fz of [-0.075, 0.075]) {
      const fl = new THREE.Mesh(colFlangeGeo, darkSteelMat);
      fl.position.set(0, 1.725, fz);
      cg.add(fl);
    }

    const sleeve = new THREE.Mesh(hazardSleeveGeo, hazardMat);
    sleeve.position.y = 0.46;
    cg.add(sleeve);

    const base = new THREE.Mesh(colBaseGeo, darkSteelMat);
    base.position.y = 0.02;
    cg.add(base);

    // Cantilever steel knee-brace on rear columns supporting the roof forward
    if (cz < -3.5) {
      const br = new THREE.Mesh(braceGeo, darkSteelMat);
      br.position.set(0, 2.98, 0.48);
      br.rotation.x = -0.58;
      cg.add(br);
    }

    canopyGroup.add(cg);
  }

  // Exposed galvanized electrical conduit pipes & ceiling cable tray
  const conduitVGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 3.3, 8));
  const conduitHGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 7.35, 8));
  const condV = new THREE.Mesh(conduitVGeo, galvPipeMat);
  condV.position.set(-2.06, 1.65, -4.08);
  canopyGroup.add(condV);

  const condH = new THREE.Mesh(conduitHGeo, galvPipeMat);
  condH.rotation.z = Math.PI / 2;
  condH.position.set(1.45, 3.26, -3.96);
  canopyGroup.add(condH);

  // Sloped Warm Cedar Soffit + Exposed Cedar Rafters + Dark Corrugated Zinc Roof
  const roofTilt = -0.095;
  const roofGroup = new THREE.Group();
  roofGroup.position.set(1.45, 3.48, -3.12);
  roofGroup.rotation.x = roofTilt;

  const cedarDeck = new THREE.Mesh(track(new THREE.BoxGeometry(8.15, 0.06, 2.92)), cedarMat);
  cedarDeck.position.y = -0.04;
  cedarDeck.castShadow = true;
  cedarDeck.receiveShadow = true;
  roofGroup.add(cedarDeck);

  const zincTop = new THREE.Mesh(track(new THREE.BoxGeometry(8.26, 0.065, 3.04)), zincRoofMat);
  zincTop.position.y = 0.025;
  zincTop.castShadow = true;
  zincTop.receiveShadow = true;
  roofGroup.add(zincTop);

  // Steel fascia trim & front rain gutter
  const fasciaF = new THREE.Mesh(track(new THREE.BoxGeometry(8.3, 0.14, 0.06)), darkSteelMat);
  fasciaF.position.set(0, -0.02, 1.52);
  roofGroup.add(fasciaF);
  const fasciaB = new THREE.Mesh(track(new THREE.BoxGeometry(8.3, 0.14, 0.06)), darkSteelMat);
  fasciaB.position.set(0, -0.02, -1.52);
  roofGroup.add(fasciaB);

  // Exposed warm cedar rafters across underside
  const rafterGeo = track(new THREE.BoxGeometry(0.085, 0.13, 2.86));
  for (let rx = -3.75; rx <= 3.76; rx += 0.94) {
    const raf = new THREE.Mesh(rafterGeo, cedarMat);
    raf.position.set(rx, -0.12, 0);
    roofGroup.add(raf);
  }
  canopyGroup.add(roofGroup);

  // Sculpted Blender half-round zinc roof rain gutters & gooseneck downspouts down rear H-beams!
  const gutterMat = track(
    new THREE.MeshStandardMaterial({
      color: '#5f6873',
      roughness: 0.4,
      metalness: 0.78,
      vertexColors: true,
    }),
  );
  const canopyGutterMesh = new THREE.Mesh(canopyGutterGeo, gutterMat);
  canopyGutterMesh.castShadow = true;
  canopyGutterMesh.receiveShadow = true;
  canopyGroup.add(canopyGutterMesh);

  // Open tubular back safety fence along `Z = -4.55`
  const fencePostGeo = track(new THREE.CylinderGeometry(0.028, 0.028, 1.06, 8));
  const fenceRailGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 9.2, 8));
  for (let fx = -3.15; fx <= 5.95; fx += 1.3) {
    const fp = new THREE.Mesh(fencePostGeo, darkSteelMat);
    fp.position.set(fx, 0.53, -4.55);
    stationScene.add(fp);
  }
  for (const fy of [0.98, 0.54]) {
    const fr = new THREE.Mesh(fenceRailGeo, darkSteelMat);
    fr.rotation.z = Math.PI / 2;
    fr.position.set(1.4, fy, -4.55);
    stationScene.add(fr);
  }

  // Hanging Backlit Station Nameplate (`未知駅 / みちえき · ← 東京 · 京都 →`) — crisp & below bloom blowout!
  const signFrameMat = darkSteelMat;
  const stationSignMat = track(
    new THREE.MeshStandardMaterial({
      color: '#aeb6bf',
      map: stationSignTex,
      emissiveMap: stationSignTex,
      emissive: '#dce4ee',
      emissiveIntensity: 0.46,
      roughness: 0.55,
      metalness: 0.0,
    }),
  );
  const signGroup = new THREE.Group();
  signGroup.position.set(0.45, 2.74, -2.55);
  const signBox = new THREE.Mesh(track(new THREE.BoxGeometry(2.38, 0.64, 0.1)), [
    signFrameMat,
    signFrameMat,
    signFrameMat,
    signFrameMat,
    stationSignMat,
    stationSignMat,
  ]);
  signGroup.add(signBox);
  const hangerGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.66, 8));
  for (const hx of [-0.95, 0.95]) {
    const rod = new THREE.Mesh(hangerGeo, darkSteelMat);
    rod.position.set(hx, 0.56, 0);
    signGroup.add(rod);
  }
  canopyGroup.add(signGroup);

  // Hanging Green `出口 · EXIT →` Backlit Sign
  const exitSignMat = track(
    new THREE.MeshStandardMaterial({
      color: '#b8d4c4',
      map: exitSignTex,
      emissiveMap: exitSignTex,
      emissive: '#d8ffe8',
      emissiveIntensity: 0.82,
      roughness: 0.42,
    }),
  );
  const exitGroup = new THREE.Group();
  exitGroup.position.set(3.88, 2.72, -2.52);
  const exitBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.96, 0.34, 0.08)), [
    signFrameMat,
    signFrameMat,
    signFrameMat,
    signFrameMat,
    exitSignMat,
    exitSignMat,
  ]);
  exitGroup.add(exitBox);
  for (const hx of [-0.36, 0.36]) {
    const rod = new THREE.Mesh(hangerGeo, darkSteelMat);
    rod.position.set(hx, 0.45, 0);
    exitGroup.add(rod);
  }
  canopyGroup.add(exitGroup);

  // Station Platform Acoustic PA Speaker Horn mounted neatly on front-left column (weathered grey aluminum, ZERO glowing snowball!)
  const speakerGroup = new THREE.Group();
  speakerGroup.position.set(-2.06, 2.52, -2.05);
  speakerGroup.rotation.y = 0.35;
  const spkBracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.08, 0.08)), darkSteelMat);
  speakerGroup.add(spkBracket);
  const spkHornMat = track(
    new THREE.MeshStandardMaterial({ color: '#6b7582', roughness: 0.56, metalness: 0.38 }),
  );
  const spkHorn = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.13, 0.045, 0.24, 18)),
    spkHornMat,
  );
  spkHorn.rotation.z = -Math.PI / 2 - 0.22;
  spkHorn.position.set(0.12, -0.04, 0.06);
  speakerGroup.add(spkHorn);
  canopyGroup.add(speakerGroup);

  // Real Poly Haven `station_clock` (`wall_clock`) with Crisp Dial + Sweeping Crimson Second Hand!
  const clockGroup = new THREE.Group();
  clockGroup.position.set(0.45, 2.08, -4.05);
  const clockCasing = new THREE.Mesh(
    heroGeos.station_clock,
    track(
      new THREE.MeshStandardMaterial({
        color: '#252a32',
        roughness: 0.34,
        metalness: 0.72,
        vertexColors: true,
      }),
    ),
  );
  clockCasing.scale.setScalar(0.68);
  clockGroup.add(clockCasing);

  const clockFace = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.18, 24)),
    track(
      new THREE.MeshStandardMaterial({
        map: clockFaceTex,
        color: '#b8b09e',
        emissiveMap: clockFaceTex,
        emissive: '#d6c6a2',
        emissiveIntensity: 0.18,
        roughness: 0.72,
      }),
    ),
  );
  clockFace.position.z = 0.032;
  clockGroup.add(clockFace);

  const handMat = track(new THREE.MeshStandardMaterial({ color: '#141820', roughness: 0.4 }));
  const secHandMat = track(
    new THREE.MeshStandardMaterial({
      color: '#d62828',
      emissive: '#641010',
      emissiveIntensity: 0.5,
    }),
  );
  const hourHand = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.095, 0.008)), handMat);
  hourHand.position.set(0, 0.035, 0.038);
  hourHand.rotation.z = 0.25;
  clockGroup.add(hourHand);

  const minHand = new THREE.Mesh(track(new THREE.BoxGeometry(0.01, 0.135, 0.008)), handMat);
  minHand.position.set(0, 0.055, 0.041);
  minHand.rotation.z = -0.35;
  clockGroup.add(minHand);

  const secPivot = new THREE.Group();
  secPivot.position.z = 0.044;
  const secHand = new THREE.Mesh(track(new THREE.BoxGeometry(0.006, 0.15, 0.006)), secHandMat);
  secHand.position.y = 0.058;
  secPivot.add(secHand);
  clockGroup.add(secPivot);

  // Twin steel ceiling suspension hanger rods + upper flange anchoring the station clock to the cedar canopy
  const clockRodGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 1.18, 12));
  for (const rx of [-0.075, 0.075]) {
    const rod = new THREE.Mesh(clockRodGeo, darkSteelMat);
    rod.position.set(rx, 0.72, -0.01);
    rod.castShadow = true;
    clockGroup.add(rod);
  }
  const clockMountPlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.032, 0.11)),
    darkSteelMat,
  );
  clockMountPlate.position.set(0, 1.3, -0.01);
  clockGroup.add(clockMountPlate);

  canopyGroup.add(clockGroup);

  // 3× Real Poly Haven `canopy_lamp` (`hanging_industrial_lamp`) Gently Swaying Under Cedar Ceiling!
  const lampShadeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#2c333c',
      roughness: 0.36,
      metalness: 0.78,
      vertexColors: true,
    }),
  );
  const lampFilamentMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffdfaa',
      emissive: '#ffbc62',
      emissiveIntensity: 1.48,
      roughness: 0.3,
    }),
  );
  const bulbGeo = track(new THREE.SphereGeometry(0.068, 12, 10));
  const swayingLamps: { group: THREE.Group; phase: number }[] = [];

  for (const [idx, lx] of [-0.95, 1.55, 3.75].entries()) {
    const lg = new THREE.Group();
    lg.position.set(lx, 3.4, -3.12);

    const fixture = new THREE.Mesh(heroGeos.canopy_lamp, lampShadeMat);
    fixture.scale.setScalar(0.82);
    fixture.castShadow = true;
    lg.add(fixture);

    const bulb = new THREE.Mesh(bulbGeo, lampFilamentMat);
    bulb.position.y = -0.86;
    lg.add(bulb);

    const pt = new THREE.PointLight('#ffcf86', idx === 1 ? 12.5 : 14.0, 9.0, 1.58);
    pt.position.y = -0.92;
    lg.add(pt);

    canopyGroup.add(lg);
    swayingLamps.push({ group: lg, phase: idx * 1.65 });
  }

  // =========================================================================
  // 4e. Studio Hero Props on Platform (100% Poly Haven / CAD, `vertexColors: true`!)
  // =========================================================================

  // 1. Real Poly Haven `station_bench` (`painted_wooden_bench`), raw seat plank Y = 0.692
  //    Scaled Y = 0.74 -> realistic 51.2cm Japanese station bench seat height (`SEAT_TOP_Y = 0.512`)!
  const SEAT_TOP_Y = 0.514;
  const benchMat = track(
    new THREE.MeshStandardMaterial({
      map: cedarPBR.map,
      normalMap: cedarPBR.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: '#9e704c',
      roughness: 0.66,
      metalness: 0.08,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
  );
  const benchMesh = new THREE.Mesh(heroGeos.station_bench, benchMat);
  benchMesh.position.set(0.35, 0.0, -3.55);
  benchMesh.rotation.y = Math.PI;
  benchMesh.scale.set(1.55, 0.74, 1.15);
  benchMesh.castShadow = true;
  benchMesh.receiveShadow = true;
  stationScene.add(benchMesh);

  // 2. Real Poly Haven `vintage_suitcase` seated 100% flush ON TOP of left bench slat (`Y = SEAT_TOP_Y`)
  const suitcaseMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.08,
    }),
  );
  {
    const wp = positionWorld;
    const vAo = attribute('color', 'vec3').r;
    const leatherGrain = mx_fractal_noise_float(wp.mul(28.0), 3, 2.2, 0.55).mul(0.5).add(0.5);
    const wearPatch = mx_fractal_noise_float(wp.mul(6.5), 3, 2.0, 0.5).mul(0.5).add(0.5);
    const baseLeather = mix(vec3(0.26, 0.13, 0.068), vec3(0.42, 0.23, 0.125), wearPatch);
    suitcaseMat.colorNode = baseLeather
      .mul(mix(float(0.86), float(1.1), leatherGrain))
      .mul(mix(float(0.58), float(1.0), vAo));
    suitcaseMat.roughnessNode = clamp(
      mix(float(0.48), float(0.76), leatherGrain).add(wearPatch.mul(0.08)),
      float(0.42),
      float(0.86),
    );
    suitcaseMat.normalNode = proceduralBumpNormal(leatherGrain, 0.0045);
  }
  const suitcaseMesh = new THREE.Mesh(heroGeos.vintage_suitcase, suitcaseMat);
  suitcaseMesh.position.set(-0.18, SEAT_TOP_Y, -3.52);
  suitcaseMesh.rotation.y = 0.16;
  suitcaseMesh.scale.setScalar(0.94);
  suitcaseMesh.castShadow = true;
  suitcaseMesh.receiveShadow = true;
  stationScene.add(suitcaseMesh);

  // 3. Folded `未知夕刊` Newspaper resting cleanly ON TOP of middle bench slat
  const newspaperMesh = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.28, 0.012, 0.2)),
    track(
      new THREE.MeshStandardMaterial({
        map: newspaperTex,
        roughness: 0.88,
        metalness: 0.0,
      }),
    ),
  );
  newspaperMesh.position.set(0.32, SEAT_TOP_Y + 0.008, -3.48);
  newspaperMesh.rotation.y = -0.24;
  newspaperMesh.castShadow = true;
  newspaperMesh.receiveShadow = true;
  stationScene.add(newspaperMesh);

  // 4. Museum-Grade 100% Watertight Sculpted Ginger-Tabby Station Cat (`駅長猫`) with Red Collar & Brass Bell!
  const catHandle = buildDetailedStationCat(track);
  catHandle.group.position.set(0.84, SEAT_TOP_Y, -3.47);
  catHandle.group.rotation.y = -0.28;
  catHandle.group.scale.setScalar(1.08);
  stationScene.add(catHandle.group);

  // 5. Smooth CAD `umbrella_handle` + 8-fluted translucent `umbrella_canopy` leaned OUTSIDE right armrest!
  const umbrellaGroup = new THREE.Group();
  umbrellaGroup.position.set(1.42, 0.0, -3.38);
  umbrellaGroup.rotation.set(0.06, -0.35, 0.13);
  const umbHandleMat = track(
    new THREE.MeshStandardMaterial({
      color: '#5a361e',
      roughness: 0.42,
      metalness: 0.1,
      vertexColors: true,
    }),
  );
  const umbCanopyMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#dce8f5',
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      transparent: true,
      opacity: 0.84,
      vertexColors: true,
    }),
  );
  const umbHandle = new THREE.Mesh(heroGeos.umbrella_handle, umbHandleMat);
  umbHandle.castShadow = true;
  umbrellaGroup.add(umbHandle);
  const umbCanopy = new THREE.Mesh(heroGeos.umbrella_canopy, umbCanopyMat);
  umbCanopy.castShadow = true;
  umbCanopy.renderOrder = 5;
  umbrellaGroup.add(umbCanopy);
  const umbShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.008, 0.008, 0.74, 8)),
    railSteelMat,
  );
  umbShaft.position.y = 0.37;
  umbrellaGroup.add(umbShaft);
  stationScene.add(umbrellaGroup);

  // 6. Real Poly Haven `wet_floor_sign` (`WetFloorSign_01`) beside the foreground mirror puddle
  //    (Clean high-vis safety-yellow molded plastic body — avoids UV-atlas miswrap black stripes on legs!)
  const wetSignMat = track(
    new THREE.MeshStandardMaterial({
      color: '#dfb21a',
      roughness: 0.42,
      metalness: 0.04,
      vertexColors: true,
    }),
  );
  const wetSignGroup = new THREE.Group();
  wetSignGroup.position.set(-1.92, 0.0, -0.32);
  wetSignGroup.rotation.y = 0.42;
  const wetSignMesh = new THREE.Mesh(heroGeos.wet_floor_sign, wetSignMat);
  wetSignMesh.scale.setScalar(1.12);
  wetSignMesh.castShadow = true;
  wetSignMesh.receiveShadow = true;
  wetSignGroup.add(wetSignMesh);
  // Crisp mounted front/back Japanese warning decals (`足元注意 / WET FLOOR`) matching the A-frame slope
  const wetDecalMat = track(
    new THREE.MeshStandardMaterial({
      map: wetFloorTex,
      roughness: 0.46,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const wetDecalGeo = track(new THREE.PlaneGeometry(0.21, 0.3));
  for (const side of [-1, 1] as const) {
    const decal = new THREE.Mesh(wetDecalGeo, wetDecalMat);
    decal.position.set(0, 0.33, side * 0.118);
    decal.rotation.y = side > 0 ? 0 : Math.PI;
    decal.rotation.x = side > 0 ? -0.22 : 0.22;
    wetSignGroup.add(decal);
  }
  stationScene.add(wetSignGroup);

  // 7. CAD Iconic Japanese Showa Crimson Postbox (`postbox_showa`, `〒`)
  //    Weathered painted cast-iron enamel (multi-scale matte wear, vertical rain streaks & dusty damp lower skirt; zero plastic sheen!)
  const postboxMat = track(
    new THREE.MeshStandardNodeMaterial({
      envMapIntensity: 0.85,
    }),
  );
  {
    const wp = positionWorld;
    const lp = positionLocal;
    const nw = normalize(normalWorld);
    const vAo = attribute('color', 'vec3').r;
    const paintWear = mx_fractal_noise_float(wp.mul(7.5), 3, 2.1, 0.52).mul(0.5).add(0.5);
    const rainStreak = mx_fractal_noise_float(
      vec3(wp.x.mul(16.0), wp.y.mul(2.4), wp.z.mul(16.0)),
      3,
      2.0,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const microChip = mx_fractal_noise_float(wp.mul(32.0), 2, 2.2, 0.55).mul(0.5).add(0.5);
    const baseSkirt = smoothstep(float(0.38), float(0.02), wp.y);
    const domeTop = smoothstep(float(0.35), float(0.85), nw.y);
    const chipMask = smoothstep(float(0.8), float(0.92), microChip).mul(
      baseSkirt.mul(0.6).add(0.25),
    );

    const crimsonBase = mix(vec3(0.32, 0.024, 0.02), vec3(0.48, 0.042, 0.032), paintWear);
    const dustySkirt = vec3(0.11, 0.045, 0.04);
    const ironChip = vec3(0.18, 0.14, 0.12);
    let col = mix(crimsonBase, dustySkirt, baseSkirt.mul(0.52));
    col = mix(col, ironChip, chipMask.mul(0.42));
    col = col.mul(mix(float(0.86), float(1.06), rainStreak)).mul(mix(float(0.52), float(1.0), vAo));
    // Subtle vertical height modulation near plinth seam
    const seamDark = smoothstep(float(0.09), float(0.01), abs(lp.y.sub(0.48))).mul(0.14);
    postboxMat.colorNode = col.mul(float(1.0).sub(seamDark));
    // Satin weathered cast-iron enamel on vertical faces (0.42-0.66), rain-dampened sheen on top dome & streak channels
    const dampGloss = domeTop
      .mul(0.14)
      .add(smoothstep(float(0.55), float(0.85), rainStreak).mul(0.09));
    postboxMat.roughnessNode = clamp(
      mix(float(0.42), float(0.66), paintWear).add(baseSkirt.mul(0.18)).sub(dampGloss),
      float(0.32),
      float(0.84),
    );
    postboxMat.metalnessNode = mix(float(0.18), float(0.48), chipMask).mul(
      float(1.0).sub(baseSkirt.mul(0.35)),
    );
    postboxMat.normalNode = proceduralBumpNormal(
      paintWear.mul(0.6).add(rainStreak.mul(0.4)),
      0.0042,
    );
  }
  const postboxGroup = new THREE.Group();
  postboxGroup.position.set(1.92, 0.0, -3.54);
  postboxGroup.rotation.y = -0.15;
  const postboxMesh = new THREE.Mesh(heroGeos.postbox_showa, postboxMat);
  postboxMesh.castShadow = true;
  postboxMesh.receiveShadow = true;
  postboxGroup.add(postboxMesh);
  stationScene.add(postboxGroup);

  // 8. Clean Sculpted Weathered Brushed-Stainless Japanese Station Recycling Bin (`ゴミ箱`)
  //    Anisotropic brush grain + vertical rain streaks + dusty lower skirt so it reads as aged sheet-metal, never smooth chrome plastic!
  const trashMat = track(
    new THREE.MeshStandardNodeMaterial({
      envMapIntensity: 0.95,
    }),
  );
  {
    const wp = positionWorld;
    const brushGrain = mx_fractal_noise_float(
      vec3(wp.x.mul(18.0), wp.y.mul(52.0), wp.z.mul(18.0)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const rainStreak = mx_fractal_noise_float(
      vec3(wp.x.mul(22.0), wp.y.mul(2.8), wp.z.mul(22.0)),
      3,
      2.0,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const scuff = mx_fractal_noise_float(wp.mul(9.5), 3, 2.0, 0.55).mul(0.5).add(0.5);
    const baseGrime = smoothstep(float(0.3), float(0.03), wp.y);
    const grimeMask = clamp(
      baseGrime.mul(0.65).add(smoothstep(float(0.64), float(0.88), scuff).mul(0.28)),
      float(0),
      float(1),
    );
    const steelCol = mix(vec3(0.36, 0.4, 0.45), vec3(0.56, 0.6, 0.66), brushGrain).mul(
      mix(float(0.86), float(1.06), rainStreak),
    );
    const grimeCol = vec3(0.18, 0.19, 0.21);
    trashMat.colorNode = mix(steelCol, grimeCol, grimeMask.mul(0.55));
    trashMat.roughnessNode = clamp(
      mix(float(0.38), float(0.64), scuff)
        .add(grimeMask.mul(0.22))
        .sub(smoothstep(float(0.6), float(0.9), rainStreak).mul(0.08)),
      float(0.34),
      float(0.86),
    );
    trashMat.metalnessNode = mix(float(0.78), float(0.36), grimeMask);
    trashMat.normalNode = proceduralBumpNormal(brushGrain.mul(0.65).add(scuff.mul(0.35)), 0.0038);
  }
  const trashGroup = new THREE.Group();
  trashGroup.position.set(2.58, 0.0, -3.68);
  trashGroup.rotation.y = -0.08;

  const trashRubberBase = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.245, 0.26, 0.055, 32)),
    darkSteelMat,
  );
  trashRubberBase.position.y = 0.0275;
  trashGroup.add(trashRubberBase);

  const trashBody = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.235, 0.228, 0.72, 36)),
    trashMat,
  );
  trashBody.position.y = 0.415;
  trashBody.castShadow = true;
  trashBody.receiveShadow = true;
  trashGroup.add(trashBody);

  // Subtle rolled stainless reinforcement bands + clean beveled lid rim + recessed dark interior drop opening
  for (const ry of [0.22, 0.56, 0.77]) {
    const band = new THREE.Mesh(track(new THREE.TorusGeometry(0.237, 0.008, 10, 36)), trashMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = ry;
    trashGroup.add(band);
  }
  const trashRim = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.242, 0.242, 0.06, 36, 1, true)),
    trashMat,
  );
  trashRim.position.y = 0.79;
  trashGroup.add(trashRim);

  const trashInterior = new THREE.Mesh(track(new THREE.CircleGeometry(0.22, 32)), footingBasaltMat);
  trashInterior.rotation.x = -Math.PI / 2;
  trashInterior.position.y = 0.775;
  trashGroup.add(trashInterior);

  // Clean domed stainless swing-hood top with dark recessed front deposit mouth
  const trashDome = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.238, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.46)),
    trashMat,
  );
  trashDome.position.y = 0.79;
  trashDome.castShadow = true;
  trashGroup.add(trashDome);

  const trashSlot = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.22, 0.11, 0.04)),
    footingBasaltMat,
  );
  trashSlot.position.set(0, 0.87, 0.205);
  trashSlot.rotation.x = -0.35;
  trashGroup.add(trashSlot);

  stationScene.add(trashGroup);

  // 9. Recessed Z-Fighting-Free Backlit `時刻表 TIMETABLE` Display Stand with Weather Hood & Bolts!
  const ttGroup = new THREE.Group();
  ttGroup.position.set(-1.55, 0.0, -3.58);
  ttGroup.rotation.y = 0.2;
  const ttLegGeo = track(new THREE.CylinderGeometry(0.026, 0.028, 1.88, 14));
  const ttFootGeo = track(new THREE.CylinderGeometry(0.068, 0.072, 0.025, 14));
  for (const lx of [-0.42, 0.42]) {
    const leg = new THREE.Mesh(ttLegGeo, darkSteelMat);
    leg.position.set(lx, 0.94, 0);
    leg.castShadow = true;
    ttGroup.add(leg);
    const foot = new THREE.Mesh(ttFootGeo, darkSteelMat);
    foot.position.set(lx, 0.012, 0);
    ttGroup.add(foot);
  }
  const ttCase = new THREE.Mesh(track(new THREE.BoxGeometry(0.96, 1.18, 0.11)), darkSteelMat);
  ttCase.position.set(0, 1.56, 0);
  ttCase.castShadow = true;
  ttGroup.add(ttCase);
  const ttHood = new THREE.Mesh(track(new THREE.BoxGeometry(1.02, 0.05, 0.24)), darkSteelMat);
  ttHood.position.set(0, 2.16, 0.05);
  ttHood.rotation.x = 0.12;
  ttGroup.add(ttHood);
  const ttPanel = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.84, 1.06)),
    track(
      new THREE.MeshStandardMaterial({
        color: '#b2b8c0',
        map: timetableTex,
        emissiveMap: timetableTex,
        emissive: '#e6dec8',
        emissiveIntensity: 0.4,
        roughness: 0.54,
      }),
    ),
  );
  ttPanel.position.set(0, 1.56, 0.062);
  ttGroup.add(ttPanel);
  stationScene.add(ttGroup);

  // 10. Detailed 3×3 Japanese Coin Lockers (`コインロッカー`) with Weathered Painted Sheet-Metal, Chamfered Frame Trim, Coin Slots & Vent Grille!
  const lockerGroup = new THREE.Group();
  lockerGroup.position.set(4.82, 0.0, -3.86);
  const lockerBodyMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.32,
    }),
  );
  {
    const wp = positionWorld;
    const nL = mx_fractal_noise_float(wp.mul(8.0), 3, 2.1, 0.5).mul(0.5).add(0.5);
    const lowDamp = smoothstep(float(0.35), float(0.02), wp.y);
    lockerBodyMat.colorNode = mix(vec3(0.18, 0.22, 0.27), vec3(0.26, 0.31, 0.37), nL).mul(
      float(1.0).sub(lowDamp.mul(0.28)),
    );
    lockerBodyMat.roughnessNode = clamp(
      mix(float(0.54), float(0.78), nL).add(lowDamp.mul(0.12)),
      float(0.48),
      float(0.88),
    );
    lockerBodyMat.normalNode = proceduralBumpNormal(nL, 0.0026);
  }
  const lockerDoorMat = track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.38,
    }),
  );
  {
    const wp = positionWorld;
    const nD = mx_fractal_noise_float(wp.mul(10.5), 3, 2.0, 0.5).mul(0.5).add(0.5);
    lockerDoorMat.colorNode = mix(vec3(0.28, 0.33, 0.4), vec3(0.38, 0.44, 0.52), nD);
    lockerDoorMat.roughnessNode = clamp(
      mix(float(0.46), float(0.68), nD),
      float(0.42),
      float(0.76),
    );
    lockerDoorMat.normalNode = proceduralBumpNormal(nD, 0.0022);
  }
  const lockerBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.22, 0.07, 0.56)), darkSteelMat);
  lockerBase.position.y = 0.035;
  lockerGroup.add(lockerBase);
  const lockerFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 1.66, 0.52)), lockerBodyMat);
  lockerFrame.position.y = 0.88;
  lockerFrame.castShadow = true;
  lockerFrame.receiveShadow = true;
  lockerGroup.add(lockerFrame);
  // Chamfered outer side corner trims & sloped rain hood on lockers so silhouette reads architectural in macro M9
  const lockerTrimGeo = track(new THREE.BoxGeometry(0.032, 1.72, 0.032));
  for (const sx of [-0.59, 0.59]) {
    for (const sz of [-0.26, 0.26]) {
      const tr = new THREE.Mesh(lockerTrimGeo, darkSteelMat);
      tr.position.set(sx, 0.9, sz);
      tr.rotation.y = Math.PI / 4;
      lockerGroup.add(tr);
    }
  }
  const lockerHeader = new THREE.Mesh(track(new THREE.BoxGeometry(1.22, 0.14, 0.56)), darkSteelMat);
  lockerHeader.position.y = 1.76;
  lockerGroup.add(lockerHeader);
  const doorCellGeo = track(new THREE.BoxGeometry(0.33, 0.48, 0.032));
  const handleGeo = track(new THREE.BoxGeometry(0.022, 0.088, 0.032));
  const lockCylGeo = track(new THREE.CylinderGeometry(0.013, 0.013, 0.026, 12));
  lockCylGeo.rotateX(Math.PI / 2);
  const coinBoxGeo = track(new THREE.BoxGeometry(0.06, 0.11, 0.024));
  const ventSlotGeo = track(new THREE.BoxGeometry(0.18, 0.012, 0.018));
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = -0.37 + col * 0.37;
      const cy = 0.35 + row * 0.52;
      const cell = new THREE.Mesh(doorCellGeo, lockerDoorMat);
      cell.position.set(cx, cy, 0.265);
      lockerGroup.add(cell);
      const h = new THREE.Mesh(handleGeo, darkSteelMat);
      h.position.set(cx + 0.115, cy - 0.04, 0.286);
      lockerGroup.add(h);
      const cBox = new THREE.Mesh(coinBoxGeo, darkSteelMat);
      cBox.position.set(cx + 0.11, cy + 0.09, 0.282);
      lockerGroup.add(cBox);
      const lock = new THREE.Mesh(lockCylGeo, galvPipeMat);
      lock.position.set(cx + 0.11, cy + 0.06, 0.295);
      lockerGroup.add(lock);
      for (const vy of [-0.17, -0.14]) {
        const vs = new THREE.Mesh(ventSlotGeo, darkSteelMat);
        vs.position.set(cx - 0.03, cy + vy, 0.278);
        lockerGroup.add(vs);
      }
    }
  }
  stationScene.add(lockerGroup);

  // 11. Detailed Brushed-Steel Japanese IC-Card Reader Stanchion (`Suica / PASMO IC`) positioned naturally
  //     at the sheltered platform canopy entrance (100% unobstructed from Shot 1 at every doorway rotation angle!)
  const icGroup = new THREE.Group();
  icGroup.position.set(-1.42, 0.0, -2.18);
  icGroup.rotation.y = 0.32;
  const icBase = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.045, 0.32)), darkSteelMat);
  icBase.position.y = 0.022;
  icGroup.add(icBase);
  const icBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.92, 0.2)), darkSteelMat);
  icBody.position.y = 0.48;
  icBody.castShadow = true;
  icGroup.add(icBody);
  const icSideTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.88, 0.06)), galvPipeMat);
  icSideTrim.position.set(0, 0.48, 0.02);
  icGroup.add(icSideTrim);
  const icHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.23, 0.12, 0.24)), galvPipeMat);
  icHead.position.set(0, 0.95, 0.02);
  icHead.rotation.x = 0.34;
  icGroup.add(icHead);
  const icBezel = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.072, 0.008, 10, 24)),
    darkSteelMat,
  );
  icBezel.position.set(0, 1.01, 0.035);
  icBezel.rotation.x = -Math.PI / 2 + 0.34;
  icGroup.add(icBezel);
  const icPad = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.068, 24)),
    track(
      new THREE.MeshStandardMaterial({
        color: '#88f2ff',
        emissive: '#22d4ff',
        emissiveIntensity: 2.2,
      }),
    ),
  );
  icPad.position.set(0, 1.012, 0.036);
  icPad.rotation.x = -Math.PI / 2 + 0.34;
  icGroup.add(icPad);
  stationScene.add(icGroup);

  // =========================================================================
  // 5. Monumental Sculpted Meiji Bronze-and-Brass Doorway (`3.16m × 4.36m × 0.16m`)
  // =========================================================================
  const doorGroup = new THREE.Group();
  doorGroup.position.copy(DOOR_POS);
  doorGroup.rotation.y = DOOR_YAW;
  stationScene.add(doorGroup);

  // Authentic Meiji antique brushed bronze: warm copper-bronze reflectance, calibrated metalness (0.76-0.84)
  // and subtle grazing Fresnel patina so columns read unmistakably as aged warm metal from every angle (never dead black!)
  const doorBronzeMat = track(
    new THREE.MeshStandardNodeMaterial({
      normalMap: bronzePBR.normalMap,
      normalScale: new THREE.Vector2(0.52, 0.52),
      envMapIntensity: 2.05,
    }),
  );
  {
    const wp = positionWorld;
    const nw = normalize(normalWorld);
    const viewDir = normalize(cameraPosition.sub(wp));
    const vAo = attribute('color', 'vec3').r;
    const bUv = uv().mul(1.35);
    const bCol = texture(bronzePBR.map, bUv).rgb;
    const bArm = texture(bronzePBR.armMap, bUv).rgb;
    const patinaN = mx_fractal_noise_float(wp.mul(4.5), 3, 2.05, 0.52).mul(0.5).add(0.5);
    const brushN = mx_fractal_noise_float(
      vec3(wp.x.mul(18.0), wp.y.mul(4.2), wp.z.mul(18.0)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const ndotv = clamp(abs(dot(nw, viewDir)), float(0.02), float(1.0));
    const grazingRim = pow(float(1.0).sub(ndotv), float(2.6));

    // Warm antique Meiji bronze body + subtle verdigris crease hints + warm brushed bevel lift
    const bronzeBody = bCol.mul(vec3(0.92, 0.72, 0.5)).mul(mix(float(0.84), float(1.16), brushN));
    const verdigris = vec3(0.22, 0.32, 0.27);
    const patinaMask = smoothstep(float(0.68), float(0.9), patinaN).mul(0.24);
    let col = mix(bronzeBody, verdigris, patinaMask);
    // Warm subtle metallic rim recovery on beveled edges so pilasters never crush to #000 under night skies
    col = col.add(vec3(0.14, 0.095, 0.055).mul(grazingRim));
    col = col.mul(mix(float(0.62), float(1.04), vAo.mul(0.6).add(bArm.r.mul(0.4))));
    doorBronzeMat.colorNode = col;
    doorBronzeMat.roughnessNode = clamp(
      mix(float(0.27), float(0.44), bArm.g.mul(0.65).add(patinaN.mul(0.35))),
      float(0.25),
      float(0.48),
    );
    doorBronzeMat.metalnessNode = clamp(
      mix(float(0.84), float(0.66), patinaMask.mul(2.0)),
      float(0.74),
      float(0.86),
    );
  }

  // Hand-rubbed warm brushed architectural brass for bolted splice collars, rivets, reveals & stepped cornice
  const doorBrassMat = track(
    new THREE.MeshStandardNodeMaterial({
      normalMap: bronzePBR.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      envMapIntensity: 2.35,
    }),
  );
  {
    const wp = positionWorld;
    const nw = normalize(normalWorld);
    const viewDir = normalize(cameraPosition.sub(wp));
    const vAo = attribute('color', 'vec3').r;
    const bUv = uv().mul(1.6);
    const bArm = texture(bronzePBR.armMap, bUv).rgb;
    const brush = mx_fractal_noise_float(
      vec3(wp.x.mul(24.0), wp.y.mul(8.0), wp.z.mul(24.0)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const ndotv = clamp(abs(dot(nw, viewDir)), float(0.02), float(1.0));
    const brassRim = pow(float(1.0).sub(ndotv), float(2.8));

    const brassBase = mix(vec3(0.62, 0.46, 0.22), vec3(0.88, 0.69, 0.36), brush);
    doorBrassMat.colorNode = brassBase
      .add(vec3(0.16, 0.12, 0.055).mul(brassRim))
      .mul(mix(float(0.66), float(1.06), vAo));
    doorBrassMat.roughnessNode = clamp(
      mix(float(0.24), float(0.38), bArm.g.mul(0.5).add(brush.mul(0.5))),
      float(0.22),
      float(0.42),
    );
    doorBrassMat.metalnessNode = float(0.84);
  }

  const tokyoCoveMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e8fbff',
      emissive: '#3ae4ff',
      emissiveIntensity: 2.2 * params.frameAccent,
      roughness: 0.2,
    }),
  );
  const kyotoCoveMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fff4dc',
      emissive: '#ffb248',
      emissiveIntensity: 2.2 * params.frameAccent,
      roughness: 0.2,
    }),
  );

  const frameDepth = 0.16;
  const thresholdH = 0.05;

  // Drop in Blender-sculpted fluted bronze pilasters, bolted brass splice collars w/ 24 rivets & ogee cornice!
  const ornateFrameMesh = new THREE.Mesh(ornateDoorwayFrameGeo, doorBronzeMat);
  ornateFrameMesh.castShadow = true;
  ornateFrameMesh.receiveShadow = true;
  doorGroup.add(ornateFrameMesh);

  const ornateBrassMesh = new THREE.Mesh(ornateDoorwayBrassGeo, doorBrassMat);
  ornateBrassMesh.castShadow = true;
  ornateBrassMesh.receiveShadow = true;
  doorGroup.add(ornateBrassMesh);

  const coveVGeo = track(new THREE.BoxGeometry(0.018, PORTAL_H - 0.04, 0.014));
  const coveHGeo = track(new THREE.BoxGeometry(PORTAL_W - 0.04, 0.018, 0.014));
  for (const side of [-1, 1]) {
    const coveT = new THREE.Mesh(coveVGeo, tokyoCoveMat);
    coveT.position.set(
      side * (PORTAL_W * 0.5 + 0.01),
      thresholdH + PORTAL_H * 0.5,
      frameDepth * 0.5 + 0.008,
    );
    doorGroup.add(coveT);

    const coveK = new THREE.Mesh(coveVGeo, kyotoCoveMat);
    coveK.position.set(
      side * (PORTAL_W * 0.5 + 0.01),
      thresholdH + PORTAL_H * 0.5,
      -(frameDepth * 0.5 + 0.008),
    );
    doorGroup.add(coveK);
  }

  const coveHT = new THREE.Mesh(coveHGeo, tokyoCoveMat);
  coveHT.position.set(0, thresholdH + PORTAL_H - 0.01, frameDepth * 0.5 + 0.008);
  doorGroup.add(coveHT);

  const coveHK = new THREE.Mesh(coveHGeo, kyotoCoveMat);
  coveHK.position.set(0, thresholdH + PORTAL_H - 0.01, -(frameDepth * 0.5 + 0.008));
  doorGroup.add(coveHK);

  // Dual Real-Time Off-Axis Portal Quads (`entryTokyo` faces +Z, `entryKyoto` faces -Z)
  const portalQuadGeo = track(new THREE.PlaneGeometry(PORTAL_W, PORTAL_H));
  const entryTokyo = new THREE.Mesh(portalQuadGeo, portalTokyoMat);
  entryTokyo.position.set(0, thresholdH + PORTAL_H * 0.5, 0.048);
  entryTokyo.name = 'portal-tokyo';
  doorGroup.add(entryTokyo);

  const entryKyoto = new THREE.Mesh(portalQuadGeo, portalKyotoMat);
  entryKyoto.position.set(0, thresholdH + PORTAL_H * 0.5, -0.048);
  entryKyoto.rotation.y = Math.PI;
  entryKyoto.name = 'portal-kyoto';
  doorGroup.add(entryKyoto);

  // Balanced portal directional spill spotlights (cinematic wet-puddle color spill without blowing out concrete!)
  const tokyoSpillLight = new THREE.SpotLight('#3ce2ff', 15, 10.5, Math.PI * 0.3, 0.85, 1.55);
  tokyoSpillLight.position.set(0, 2.25, 0.25);
  tokyoSpillLight.target.position.set(0, 0.0, 3.2);
  doorGroup.add(tokyoSpillLight, tokyoSpillLight.target);

  const kyotoSpillLight = new THREE.SpotLight('#ffb14c', 24, 11.5, Math.PI * 0.3, 0.85, 1.45);
  kyotoSpillLight.position.set(0, 2.25, -0.25);
  kyotoSpillLight.target.position.set(0, 0.0, -3.2);
  doorGroup.add(kyotoSpillLight, kyotoSpillLight.target);

  // Subtle upward grazing brass/bronze rim accents flanking the portal threshold so beveled bronze
  // pilasters, rivets, and stepped cornice gleam warmly from macro M9 and shot2!
  const frameWarmAccentBack = new THREE.PointLight('#ffd08a', 5.2, 5.2, 1.45);
  frameWarmAccentBack.position.set(0.0, 1.95, -0.82);
  doorGroup.add(frameWarmAccentBack);

  const frameWarmAccentFront = new THREE.PointLight('#ffe0b0', 4.6, 5.2, 1.45);
  frameWarmAccentFront.position.set(0.0, 1.95, 0.82);
  doorGroup.add(frameWarmAccentFront);

  // 850 Instanced 3D-Cupped Kyoto Maple Leaves (530 Crimson + 320 Autumn Gold — only 2 Draw Calls!)
  // Continuously spill from the live rotating Kyoto (-Z) doorway, flutter organically across the
  // rain-slicked midnight platform & trackside ballast, rest on the wet ground for 60 seconds,
  // then gracefully curl/fade away and respawn back at the portal!
  const stationLeafGeo = track(new THREE.PlaneGeometry(0.285, 0.285, 2, 2));
  {
    // Subtle 8mm organic saddle-cup curvature so every leaf catches wet moonlight & amber portal sheen
    const lPos = stationLeafGeo.attributes.position as THREE.BufferAttribute;
    for (let vi = 0; vi < lPos.count; vi++) {
      const lx = lPos.getX(vi);
      const ly = lPos.getY(vi);
      const curl = (lx * lx - ly * ly * 0.65) * 0.65;
      lPos.setZ(vi, curl);
    }
    lPos.needsUpdate = true;
    stationLeafGeo.computeVertexNormals();
  }
  const stLeafCrimsonMat = track(
    new THREE.MeshStandardMaterial({
      map: leafCrimsonTex,
      alphaTest: 0.32,
      roughness: 0.34,
      metalness: 0.04,
      emissive: new THREE.Color('#5a1408'),
      emissiveIntensity: 0.55,
      side: THREE.DoubleSide,
    }),
  );
  const stLeafGoldMat = track(
    new THREE.MeshStandardMaterial({
      map: leafGoldTex,
      alphaTest: 0.32,
      roughness: 0.32,
      metalness: 0.05,
      emissive: new THREE.Color('#663806'),
      emissiveIntensity: 0.52,
      side: THREE.DoubleSide,
    }),
  );

  const CRIMSON_LEAF_COUNT = 530;
  const GOLD_LEAF_COUNT = 320;
  const TOTAL_MAPLE_LEAVES = CRIMSON_LEAF_COUNT + GOLD_LEAF_COUNT;
  const LEAF_GROUND_LIFE = 60.0; // Every landed leaf stays on the wet ground for 60 seconds before vanishing
  const LEAF_FADE_OUT_SEC = 4.5;

  const crimsonLeavesInst = new THREE.InstancedMesh(
    stationLeafGeo,
    stLeafCrimsonMat,
    CRIMSON_LEAF_COUNT,
  );
  crimsonLeavesInst.frustumCulled = false;
  crimsonLeavesInst.renderOrder = 2;
  stationScene.add(crimsonLeavesInst);

  const goldLeavesInst = new THREE.InstancedMesh(stationLeafGeo, stLeafGoldMat, GOLD_LEAF_COUNT);
  goldLeavesInst.frustumCulled = false;
  goldLeavesInst.renderOrder = 2;
  stationScene.add(goldLeavesInst);
  disposables.push(() => {
    crimsonLeavesInst.dispose();
    goldLeavesInst.dispose();
  });

  const leafColorPaletteCrimson = [
    new THREE.Color('#c8261d'),
    new THREE.Color('#e63d24'),
    new THREE.Color('#f06422'),
    new THREE.Color('#b01f1b'),
    new THREE.Color('#dc4820'),
  ];
  const leafColorPaletteGold = [
    new THREE.Color('#f4b434'),
    new THREE.Color('#e88a24'),
    new THREE.Color('#f7cf54'),
    new THREE.Color('#d97120'),
  ];
  for (let i = 0; i < CRIMSON_LEAF_COUNT; i++) {
    crimsonLeavesInst.setColorAt(
      i,
      leafColorPaletteCrimson[i % leafColorPaletteCrimson.length] ?? leafColorPaletteCrimson[0]!,
    );
  }
  if (crimsonLeavesInst.instanceColor) crimsonLeavesInst.instanceColor.needsUpdate = true;
  for (let i = 0; i < GOLD_LEAF_COUNT; i++) {
    goldLeavesInst.setColorAt(
      i,
      leafColorPaletteGold[i % leafColorPaletteGold.length] ?? leafColorPaletteGold[0]!,
    );
  }
  if (goldLeavesInst.instanceColor) goldLeavesInst.instanceColor.needsUpdate = true;

  interface DynamicMapleLeaf {
    readonly isGold: boolean;
    readonly instIndex: number;
    state: 'airborne' | 'grounded';
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    vrx: number;
    vry: number;
    vrz: number;
    baseScale: number;
    flutterPhase: number;
    flutterFreq: number;
    flutterAmp: number;
    groundedAge: number;
    groundY: number;
    groundYaw: number;
    groundTiltX: number;
    groundTiltZ: number;
    layerOffset: number;
  }

  // Deterministic pseudo-random helper so opening scatter looks curated yet organic
  let leafRngState = 133791;
  const leafRand = () => {
    leafRngState = (leafRngState * 1664525 + 1013904223) >>> 0;
    return leafRngState / 4294967296;
  };

  // Avoid solid prop footprints on the platform (bench, postbox, trashcan, locker, wet floor sign)
  const isInsideStationProp = (x: number, z: number): boolean => {
    if (x > -0.68 && x < 1.38 && z > -3.98 && z < -3.12) return true; // wooden bench
    if (x > 3.92 && x < 5.75 && z > -4.45 && z < -3.28) return true; // coin locker
    if (Math.hypot(x - 1.92, z + 3.54) < 0.36) return true; // Showa postbox
    if (Math.hypot(x - 2.58, z + 3.68) < 0.36) return true; // trash bin
    if (Math.hypot(x + 1.92, z + 0.32) < 0.28) return true; // wet floor sign
    return false;
  };

  const sampleLeafGroundY = (x: number, z: number, layerOffset: number): number | null => {
    if (z >= -4.58 && z <= 4.58) {
      // Main concrete platform slab & wet puddles (Y = 0.0, puddles at 0.0045)
      if (x >= -3.36 && x <= 6.18) {
        if (isInsideStationProp(x, z)) return null;
        return 0.009 + layerOffset;
      }
      // Left 1067mm railway track ballast bed (Y = -0.42)
      if (x >= -6.22 && x <= -3.56) {
        return -0.398 + layerOffset;
      }
    }
    return null;
  };

  const spawnLeafAtKyotoDoor = (leaf: DynamicMapleLeaf, preflightSeconds = 0) => {
    const yaw = doorGroup.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    // Local Kyoto doorway face is -Z; world outward normal is (-sinY, 0, -cosY)
    const outX = -sinY;
    const outZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    const localX = (leafRand() - 0.5) * (PORTAL_W * 0.92);
    const localY = 0.38 + leafRand() * (PORTAL_H * 0.88);
    const localOut = 0.06 + leafRand() * 0.22;

    leaf.state = 'airborne';
    leaf.x = DOOR_POS.x + rightX * localX + outX * localOut;
    leaf.y = localY;
    leaf.z = DOOR_POS.z + rightZ * localX + outZ * localOut;

    // Gusty outward breeze from the sunlit Kyoto shrine carrying leaves wide across the platform & tracks
    const outSpeed = 0.65 + leafRand() * 1.95;
    const sideSpread = (leafRand() - 0.5) * 1.45;
    // Gentle station wind bias sweeping across open platform + toward tracks
    const ambientWindX = -0.32 + (leafRand() - 0.5) * 0.68;
    const ambientWindZ = 0.18 + (leafRand() - 0.5) * 0.86;
    leaf.vx = outX * outSpeed + rightX * sideSpread + ambientWindX;
    leaf.vz = outZ * outSpeed + rightZ * sideSpread + ambientWindZ;
    leaf.vy = -(0.24 + leafRand() * 0.38);

    leaf.rx = leafRand() * Math.PI * 2;
    leaf.ry = leafRand() * Math.PI * 2;
    leaf.rz = leafRand() * Math.PI * 2;
    leaf.vrx = (leafRand() - 0.5) * 3.2;
    leaf.vry = (leafRand() - 0.5) * 2.6;
    leaf.vrz = (leafRand() - 0.5) * 3.4;
    leaf.baseScale = 0.86 + leafRand() * 0.6;
    leaf.flutterPhase = leafRand() * Math.PI * 2;
    leaf.flutterFreq = 1.6 + leafRand() * 1.8;
    leaf.flutterAmp = 0.26 + leafRand() * 0.38;
    leaf.groundedAge = 0;

    if (preflightSeconds > 0) {
      leaf.x += leaf.vx * preflightSeconds;
      leaf.z += leaf.vz * preflightSeconds;
      leaf.y = Math.max(0.24, leaf.y + leaf.vy * preflightSeconds);
    }
  };

  const mapleLeaves: DynamicMapleLeaf[] = [];
  for (let i = 0; i < TOTAL_MAPLE_LEAVES; i++) {
    const isGold = i >= CRIMSON_LEAF_COUNT;
    const instIndex = isGold ? i - CRIMSON_LEAF_COUNT : i;
    mapleLeaves.push({
      isGold,
      instIndex,
      state: 'airborne',
      x: 0,
      y: 1,
      z: 0,
      vx: 0,
      vy: -0.4,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 1,
      vry: 1,
      vrz: 1,
      baseScale: 1,
      flutterPhase: 0,
      flutterFreq: 2,
      flutterAmp: 0.3,
      groundedAge: 0,
      groundY: 0.01,
      groundYaw: 0,
      groundTiltX: 0,
      groundTiltZ: 0,
      layerOffset: (i % 16) * 0.00045,
    });
  }

  const leafTmpMat = new THREE.Matrix4();
  const leafTmpPos = new THREE.Vector3();
  const leafTmpQuat = new THREE.Quaternion();
  const leafTmpEuler = new THREE.Euler();
  const leafTmpScale = new THREE.Vector3();

  const writeLeafInstanceMatrix = (leaf: DynamicMapleLeaf) => {
    let sc = leaf.baseScale;
    if (leaf.state === 'grounded') {
      const remaining = LEAF_GROUND_LIFE - leaf.groundedAge;
      if (remaining < LEAF_FADE_OUT_SEC) {
        const t = Math.max(0, remaining / LEAF_FADE_OUT_SEC);
        sc *= t * t;
      }
      leafTmpPos.set(leaf.x, leaf.groundY, leaf.z);
      leafTmpEuler.set(-Math.PI / 2 + leaf.groundTiltX, leaf.groundTiltZ, leaf.groundYaw, 'XYZ');
    } else {
      // Fade cleanly if drifting below cutaway edge outside the platform/track slab
      if (leaf.y < -0.45) {
        const edgeFade = Math.max(0, 1 - (-0.45 - leaf.y) / 1.35);
        sc *= edgeFade;
      }
      leafTmpPos.set(leaf.x, leaf.y, leaf.z);
      leafTmpEuler.set(leaf.rx, leaf.ry, leaf.rz, 'XYZ');
    }
    leafTmpQuat.setFromEuler(leafTmpEuler);
    leafTmpScale.setScalar(Math.max(0.0001, sc));
    leafTmpMat.compose(leafTmpPos, leafTmpQuat, leafTmpScale);
    if (leaf.isGold) {
      goldLeavesInst.setMatrixAt(leaf.instIndex, leafTmpMat);
    } else {
      crimsonLeavesInst.setMatrixAt(leaf.instIndex, leafTmpMat);
    }
  };

  // Pre-warm the leaf simulation so frame 1 already shows rich crimson & golden leaves carpeting
  // the rain-slicked platform + a lush swirling flurry actively pouring out of the Kyoto doorway!
  const seedInitialMapleLeaves = () => {
    leafRngState = 133791;
    const AIRBORNE_SEED_COUNT = 175;
    for (let i = 0; i < mapleLeaves.length; i++) {
      const leaf = mapleLeaves[i]!;
      if (i < AIRBORNE_SEED_COUNT) {
        spawnLeafAtKyotoDoor(leaf, leafRand() * 3.6);
      } else {
        // Scatter grounded leaves naturally across the ENTIRE station platform & track ballast,
        // lushly banking around the rotating doorway and open wet puddles while carpeting the whole station!
        let gx = 0;
        let gz = 0;
        let gy: number | null = null;
        for (let attempt = 0; attempt < 12 && gy === null; attempt++) {
          const clusterRoll = leafRand();
          if (clusterRoll < 0.42) {
            // Concentrated scatter around the rotating doorway & wet puddles
            const ang = leafRand() * Math.PI * 2;
            const rad = 0.65 + Math.pow(leafRand(), 0.72) * 4.1;
            gx = DOOR_POS.x + Math.cos(ang) * rad;
            gz = DOOR_POS.z + Math.sin(ang) * rad;
          } else if (clusterRoll < 0.84) {
            // Broad lush carpet across the entire concrete platform, tactile tiles & canopy edge
            gx = -3.3 + leafRand() * 9.42;
            gz = -4.46 + leafRand() * 8.92;
          } else {
            // Wind-blown leaves settled down onto the dark trackside gravel ballast & sleepers
            gx = -6.16 + leafRand() * 2.54;
            gz = -4.46 + leafRand() * 8.92;
          }
          gy = sampleLeafGroundY(gx, gz, leaf.layerOffset);
        }
        if (gy === null) {
          spawnLeafAtKyotoDoor(leaf, leafRand() * 1.8);
        } else {
          leaf.state = 'grounded';
          leaf.x = gx;
          leaf.y = gy;
          leaf.z = gz;
          leaf.groundY = gy;
          leaf.groundYaw = leafRand() * Math.PI * 2;
          leaf.groundTiltX = (leafRand() - 0.5) * 0.08;
          leaf.groundTiltZ = (leafRand() - 0.5) * 0.08;
          leaf.baseScale = 0.84 + leafRand() * 0.58;
          // Stagger initial grounded ages evenly across 0..60s for continuous steady respawn cadence
          leaf.groundedAge =
            ((i - AIRBORNE_SEED_COUNT) / (mapleLeaves.length - AIRBORNE_SEED_COUNT)) *
            LEAF_GROUND_LIFE;
        }
      }
      writeLeafInstanceMatrix(leaf);
    }
    crimsonLeavesInst.instanceMatrix.needsUpdate = true;
    goldLeavesInst.instanceMatrix.needsUpdate = true;
  };
  seedInitialMapleLeaves();

  // Optional recording-only deterministic periodic loop mode (activated strictly via
  // `window.__STAGE__.call('setLoopPeriod', periodSimSec, startDoorYaw)` so normal live
  // web interaction retains the exact real-time 60s random leaf drift with zero overhead).
  interface LoopLeafTrajectory {
    readonly isGold: boolean;
    readonly instIndex: number;
    readonly birthPhase: number;
    readonly baseScale: number;
    readonly samples: Float32Array;
    readonly sampleCount: number;
    readonly landed: boolean;
    readonly landAge: number;
    readonly fellOffEdge: boolean;
    readonly offEdgeAge: number;
    readonly groundX: number;
    readonly groundY: number;
    readonly groundZ: number;
    readonly groundYaw: number;
    readonly groundTiltX: number;
    readonly groundTiltZ: number;
  }

  interface LoopModeState {
    readonly period: number;
    readonly baseYaw: number;
    readonly stepDt: number;
    readonly trajectories: LoopLeafTrajectory[];
    phaseTime: number;
  }

  let loopMode: LoopModeState | null = null;

  const bakeLoopLeaves = (periodSimSec: number, baseYaw: number): LoopModeState => {
    const STEP_DT = 1 / 30;
    const DYNAMIC_CRIMSON = 230;
    const DYNAMIC_GOLD = 140;
    const DYNAMIC_TOTAL = DYNAMIC_CRIMSON + DYNAMIC_GOLD;
    let rng = 24681357;
    const rand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    const trajectories: LoopLeafTrajectory[] = [];
    const maxSteps = Math.ceil(periodSimSec / STEP_DT) + 1;
    const scratchBuf = new Float32Array(maxSteps * 6);

    for (let m = 0; m < DYNAMIC_TOTAL; m++) {
      const isGold = m >= DYNAMIC_CRIMSON;
      const instIndex = isGold ? m - DYNAMIC_CRIMSON : m;
      // Golden-ratio quasi-random stagger ensures uniform lush flow around all 360° of door rotation
      const birthFrac = (((m * 0.61803398875 + 0.137) % 1) + 1) % 1;
      const birthPhase = birthFrac * periodSimSec;
      const birthYaw = baseYaw + birthFrac * Math.PI * 2;
      const sinY = Math.sin(birthYaw);
      const cosY = Math.cos(birthYaw);
      const outX = -sinY;
      const outZ = -cosY;
      const rightX = cosY;
      const rightZ = -sinY;

      const localX = (rand() - 0.5) * (PORTAL_W * 0.92);
      const localY = 0.38 + rand() * (PORTAL_H * 0.88);
      const localOut = 0.06 + rand() * 0.22;

      let x = DOOR_POS.x + rightX * localX + outX * localOut;
      let y = localY;
      let z = DOOR_POS.z + rightZ * localX + outZ * localOut;

      const outSpeed = 0.65 + rand() * 1.95;
      const sideSpread = (rand() - 0.5) * 1.45;
      const ambientWindX = -0.32 + (rand() - 0.5) * 0.68;
      const ambientWindZ = 0.18 + (rand() - 0.5) * 0.86;
      let vx = outX * outSpeed + rightX * sideSpread + ambientWindX;
      let vz = outZ * outSpeed + rightZ * sideSpread + ambientWindZ;
      const vy = -(0.24 + rand() * 0.38);

      let rx = rand() * Math.PI * 2;
      let ry = rand() * Math.PI * 2;
      let rz = rand() * Math.PI * 2;
      const vrx = (rand() - 0.5) * 3.2;
      const vry = (rand() - 0.5) * 2.6;
      const vrz = (rand() - 0.5) * 3.4;
      const baseScale = 0.86 + rand() * 0.6;
      const flutterPhase = rand() * Math.PI * 2;
      const flutterFreq = 1.6 + rand() * 1.8;
      const flutterAmp = 0.26 + rand() * 0.38;
      const layerOffset = (m % 16) * 0.00045;

      let landed = false;
      let landAge = periodSimSec;
      let fellOffEdge = false;
      let offEdgeAge = periodSimSec;
      let groundX = x;
      let groundY = 0.01;
      let groundZ = z;
      let groundYaw = ry;
      let groundTiltX = 0;
      let groundTiltZ = 0;

      let sampleCount = 0;
      for (let step = 0; step < maxSteps; step++) {
        const off = step * 6;
        scratchBuf[off] = x;
        scratchBuf[off + 1] = y;
        scratchBuf[off + 2] = z;
        scratchBuf[off + 3] = rx;
        scratchBuf[off + 4] = ry;
        scratchBuf[off + 5] = rz;
        sampleCount = step + 1;

        const age = step * STEP_DT;
        const tWorld = birthPhase + age;
        const loopAng = (tWorld / periodSimSec) * Math.PI * 2;
        const breezeX = Math.sin(loopAng * 2) * 0.24 - 0.12;
        const breezeZ = Math.cos(loopAng * 2) * 0.22 + 0.06;

        const drag = Math.exp(-STEP_DT * 0.55);
        vx = vx * drag + breezeX * STEP_DT * 0.72;
        vz = vz * drag + breezeZ * STEP_DT * 0.72;
        const flutter = Math.sin(age * flutterFreq + flutterPhase);
        const crossFlutter = Math.cos(age * flutterFreq * 0.83 + flutterPhase);
        x += (vx + flutter * flutterAmp) * STEP_DT;
        z += (vz + crossFlutter * flutterAmp * 0.82) * STEP_DT;
        y += (vy + Math.abs(flutter) * 0.14) * STEP_DT;
        rx += vrx * STEP_DT;
        ry += vry * STEP_DT;
        rz += vrz * STEP_DT;

        const surfaceY = sampleLeafGroundY(x, z, layerOffset);
        if (surfaceY !== null && y <= surfaceY) {
          landed = true;
          landAge = (step + 1) * STEP_DT;
          groundX = x;
          groundY = surfaceY;
          groundZ = z;
          groundYaw = ry;
          groundTiltX = flutter * 0.04;
          groundTiltZ = crossFlutter * 0.04;
          if (step + 1 < maxSteps) {
            const nextOff = (step + 1) * 6;
            scratchBuf[nextOff] = groundX;
            scratchBuf[nextOff + 1] = groundY;
            scratchBuf[nextOff + 2] = groundZ;
            scratchBuf[nextOff + 3] = -Math.PI / 2 + groundTiltX;
            scratchBuf[nextOff + 4] = groundTiltZ;
            scratchBuf[nextOff + 5] = groundYaw;
            sampleCount = step + 2;
          }
          break;
        }
        if (y < -1.85) {
          fellOffEdge = true;
          offEdgeAge = (step + 1) * STEP_DT;
          break;
        }
      }

      trajectories.push({
        isGold,
        instIndex,
        birthPhase,
        baseScale,
        samples: scratchBuf.slice(0, sampleCount * 6),
        sampleCount,
        landed,
        landAge,
        fellOffEdge,
        offEdgeAge,
        groundX,
        groundY,
        groundZ,
        groundYaw,
        groundTiltX,
        groundTiltZ,
      });
    }

    // Remaining 480 leaves form the lush wet grounded carpet across the platform, puddles & track ballast
    // (wet leaves naturally adhere to rain-slicked concrete for 60s+, so they stay steady across a 10s loop).
    const writeCarpetSlot = (isGold: boolean, instIndex: number, slotOrder: number) => {
      const layerOffset = (slotOrder % 16) * 0.00045;
      let gx = 0;
      let gz = 0;
      let gy: number | null = null;
      for (let attempt = 0; attempt < 16 && gy === null; attempt++) {
        const clusterRoll = rand();
        if (clusterRoll < 0.42) {
          const ang = rand() * Math.PI * 2;
          const rad = 0.65 + Math.pow(rand(), 0.72) * 4.1;
          gx = DOOR_POS.x + Math.cos(ang) * rad;
          gz = DOOR_POS.z + Math.sin(ang) * rad;
        } else if (clusterRoll < 0.84) {
          gx = -3.3 + rand() * 9.42;
          gz = -4.46 + rand() * 8.92;
        } else {
          gx = -6.16 + rand() * 2.54;
          gz = -4.46 + rand() * 8.92;
        }
        gy = sampleLeafGroundY(gx, gz, layerOffset);
      }
      if (gy === null) {
        leafTmpPos.set(0, -10, 0);
        leafTmpEuler.set(0, 0, 0);
        leafTmpScale.setScalar(0.0001);
      } else {
        const yaw = rand() * Math.PI * 2;
        const tiltX = (rand() - 0.5) * 0.08;
        const tiltZ = (rand() - 0.5) * 0.08;
        const sc = 0.84 + rand() * 0.58;
        leafTmpPos.set(gx, gy, gz);
        leafTmpEuler.set(-Math.PI / 2 + tiltX, tiltZ, yaw, 'XYZ');
        leafTmpScale.setScalar(sc);
      }
      leafTmpQuat.setFromEuler(leafTmpEuler);
      leafTmpMat.compose(leafTmpPos, leafTmpQuat, leafTmpScale);
      if (isGold) {
        goldLeavesInst.setMatrixAt(instIndex, leafTmpMat);
      } else {
        crimsonLeavesInst.setMatrixAt(instIndex, leafTmpMat);
      }
    };

    let carpetOrder = 0;
    for (let idx = DYNAMIC_CRIMSON; idx < CRIMSON_LEAF_COUNT; idx++) {
      writeCarpetSlot(false, idx, carpetOrder++);
    }
    for (let idx = DYNAMIC_GOLD; idx < GOLD_LEAF_COUNT; idx++) {
      writeCarpetSlot(true, idx, carpetOrder++);
    }

    return {
      period: periodSimSec,
      baseYaw,
      stepDt: STEP_DT,
      trajectories,
      phaseTime: 0,
    };
  };

  const evaluateLoopLeaves = (lm: LoopModeState) => {
    const period = lm.period;
    const invStepDt = 1 / lm.stepDt;
    const BIRTH_FADE = 0.28;
    const END_FADE = Math.min(2.6, period * 0.22);

    for (let i = 0; i < lm.trajectories.length; i++) {
      const tr = lm.trajectories[i]!;
      const age = (((lm.phaseTime - tr.birthPhase) % period) + period) % period;
      let sc = tr.baseScale;

      if (age < BIRTH_FADE) {
        const u = age / BIRTH_FADE;
        sc *= u * u * (3 - 2 * u);
      }
      const remaining = period - age;
      if (remaining < END_FADE) {
        const u = Math.max(0, remaining / END_FADE);
        sc *= u * u;
      }

      if (tr.landed && age >= tr.landAge) {
        leafTmpPos.set(tr.groundX, tr.groundY, tr.groundZ);
        leafTmpEuler.set(-Math.PI / 2 + tr.groundTiltX, tr.groundTiltZ, tr.groundYaw, 'XYZ');
      } else if (tr.fellOffEdge && age >= tr.offEdgeAge) {
        leafTmpPos.set(0, -10, 0);
        leafTmpEuler.set(0, 0, 0);
        sc = 0;
      } else {
        const fStep = age * invStepDt;
        const idx0 = Math.min(tr.sampleCount - 1, Math.floor(fStep));
        const idx1 = Math.min(tr.sampleCount - 1, idx0 + 1);
        const frac = fStep - idx0;
        const o0 = idx0 * 6;
        const o1 = idx1 * 6;
        const s = tr.samples;
        const lx = s[o0]! + (s[o1]! - s[o0]!) * frac;
        const ly = s[o0 + 1]! + (s[o1 + 1]! - s[o0 + 1]!) * frac;
        const lz = s[o0 + 2]! + (s[o1 + 2]! - s[o0 + 2]!) * frac;
        const lrx = s[o0 + 3]! + (s[o1 + 3]! - s[o0 + 3]!) * frac;
        const lry = s[o0 + 4]! + (s[o1 + 4]! - s[o0 + 4]!) * frac;
        const lrz = s[o0 + 5]! + (s[o1 + 5]! - s[o0 + 5]!) * frac;
        if (ly < -0.45) {
          sc *= Math.max(0, 1 - (-0.45 - ly) / 1.35);
        }
        leafTmpPos.set(lx, ly, lz);
        leafTmpEuler.set(lrx, lry, lrz, 'XYZ');
      }

      leafTmpQuat.setFromEuler(leafTmpEuler);
      leafTmpScale.setScalar(Math.max(0.0001, sc));
      leafTmpMat.compose(leafTmpPos, leafTmpQuat, leafTmpScale);
      if (tr.isGold) {
        goldLeavesInst.setMatrixAt(tr.instIndex, leafTmpMat);
      } else {
        crimsonLeavesInst.setMatrixAt(tr.instIndex, leafTmpMat);
      }
    }
    crimsonLeavesInst.instanceMatrix.needsUpdate = true;
    goldLeavesInst.instanceMatrix.needsUpdate = true;
  };

  // =========================================================================
  // 6. Midnight Station Atmospheric Lighting Rig + Volumetric Canopy Lamp Cones
  // =========================================================================
  const stationHemi = new THREE.HemisphereLight('#476792', '#17202c', 0.92);
  stationScene.add(stationHemi);

  // Cool silver-blue midnight moon key casting crisp long shadows across platform & doorway
  const moonKey = new THREE.DirectionalLight('#b8d6fa', 2.25);
  moonKey.position.set(-10.5, 14.5, 8.5);
  moonKey.target.position.set(0.5, 0.0, -0.5);
  moonKey.castShadow = true;
  moonKey.shadow.mapSize.set(2048, 2048);
  moonKey.shadow.camera.near = 2;
  moonKey.shadow.camera.far = 36;
  moonKey.shadow.camera.left = -10.5;
  moonKey.shadow.camera.right = 10.5;
  moonKey.shadow.camera.top = 10.5;
  moonKey.shadow.camera.bottom = -10.5;
  moonKey.shadow.bias = -0.0005;
  stationScene.add(moonKey);
  stationScene.add(moonKey.target);

  // Cool-indigo back rim + gentle underside cutaway bounce so torn soil, iron pipes & 220 dangling roots read richly!
  const moonRim = new THREE.DirectionalLight('#648ec4', 0.95);
  moonRim.position.set(9.5, 7.5, -11.5);
  stationScene.add(moonRim);

  const cutawayBounce = new THREE.DirectionalLight('#9ab6d8', 1.24);
  cutawayBounce.position.set(-9.0, -3.2, 11.5);
  stationScene.add(cutawayBounce);

  // 3 Soft volumetric warm-tungsten rain cones descending from the swaying platform canopy lamps!
  const canopyShafts = [-0.95, 1.55, 3.75].map((lx) => {
    const cone = createVolumetricLightShafts(bag, {
      shape: 'cone',
      length: 3.05,
      topRadius: 0.14,
      bottomRadius: 1.42,
      color: '#ffcf86',
      intensity: 0.16,
      fresnelPower: 2.3,
      axialFade: 1.65,
      noiseScale: 1.25,
      noiseSpeed: 0.22,
      noiseStrength: 0.45,
    });
    cone.mesh.position.set(lx, 2.74, -3.12);
    stationScene.add(cone.mesh);
    return cone;
  });

  // =========================================================================
  // 7. 4,096 Soft-Feathered WebGPU Compute Nocturnal Raindrops (Dry Under Canopy!)
  // =========================================================================
  const rainPosBuf = instancedArray(RAIN_COUNT, 'vec3');
  const rainSeedBuf = instancedArray(RAIN_COUNT, 'vec4');
  const uRainDt = uniform(0.016);

  const computeRainInit = Fn(() => {
    const idx = float(instanceIndex);
    const rx = hash(idx.add(11.3)).mul(12.6).sub(6.35);
    const ry = hash(idx.add(73.1)).mul(7.4).add(0.05);
    const rz = hash(idx.add(197.7)).mul(9.2).sub(4.6);
    rainPosBuf.element(instanceIndex).assign(vec3(rx, ry, rz));

    const speed = hash(idx.add(311.9)).mul(3.4).add(7.4);
    const len = hash(idx.add(421.3)).mul(0.28).add(0.32);
    const wind = hash(idx.add(523.7)).mul(0.45).add(0.42);
    const alphaSeed = hash(idx.add(641.1)).mul(0.55).add(0.45);
    rainSeedBuf.element(instanceIndex).assign(vec4(speed, len, wind, alphaSeed));
  })().compute(RAIN_COUNT);

  const computeRainUpdate = Fn(() => {
    const pos = rainPosBuf.element(instanceIndex);
    const seed = rainSeedBuf.element(instanceIndex);
    const nextY = pos.y.sub(seed.x.mul(uRainDt));
    const nextX = pos.x.add(seed.z.mul(uRainDt));
    const wrappedX = nextX.add(6.35).mod(12.6).add(12.6).mod(12.6).sub(6.35);
    const wrappedY = nextY.mod(7.4).add(7.4).mod(7.4).add(0.04);
    pos.assign(vec3(wrappedX, wrappedY, pos.z));
  })().compute(RAIN_COUNT);

  const rainMat = track(
    new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  {
    const p = rainPosBuf.element(instanceIndex);
    const s = rainSeedBuf.element(instanceIndex);

    // Gossamer soft-feathered raindrop streak (fades smoothly to 0 at both ends & sides — ZERO rigid sticks!)
    const u = uv().x.sub(0.5).mul(2.0);
    const v = uv().y.sub(0.5).mul(2.0);
    const radialX = exp(u.mul(u).mul(-6.8));
    const taperY = pow(clamp(float(1.0).sub(abs(v)), float(0), float(1)), float(1.85));
    const streakShape = radialX.mul(taperY);

    // Keep sheltered canopy interior strictly DRY (`x ∈ [-2.55, 5.55]`, `z ∈ [-4.55, -1.72]`, `y < 3.42`)
    const inCanopyX = smoothstep(float(-2.7), float(-2.35), p.x).mul(
      smoothstep(float(5.65), float(5.3), p.x),
    );
    const inCanopyZ = smoothstep(float(-4.62), float(-4.3), p.z).mul(
      smoothstep(float(-1.58), float(-1.92), p.z),
    );
    const inCanopyY = smoothstep(float(3.55), float(3.22), p.y);
    const canopyDryMask = float(1.0).sub(inCanopyX.mul(inCanopyZ).mul(inCanopyY));

    // Soft outer perimeter fade so surrounding pure `#000000` void stays crisp & dark
    const edgeFadeX = smoothstep(float(6.3), float(5.15), abs(p.x.add(0.08)));
    const edgeFadeZ = smoothstep(float(4.65), float(3.8), abs(p.z));
    const edgeFadeY = smoothstep(float(0.06), float(0.42), p.y).mul(
      smoothstep(float(7.35), float(5.4), p.y),
    );
    const camNearFade = smoothstep(float(2.2), float(5.6), length(cameraPosition.sub(p)));

    // Dynamic color catch from rotating Tokyo cyan doorway, Kyoto golden doorway, & warm canopy lamps!
    const toTokyo = exp(length(p.sub(uTokyoSpillPos)).mul(-0.48));
    const toKyoto = exp(length(p.sub(uKyotoSpillPos)).mul(-0.48));
    const toCanopy = exp(length(p.sub(vec3(0.85, 2.3, -2.35))).mul(-0.44));

    const baseRain = vec3(0.44, 0.58, 0.78);
    const tinted = baseRain
      .add(vec3(0.28, 0.85, 1.0).mul(toTokyo).mul(0.85))
      .add(vec3(1.0, 0.68, 0.28).mul(toKyoto).mul(0.9))
      .add(vec3(1.0, 0.8, 0.48).mul(toCanopy).mul(0.65));

    rainMat.positionNode = p;
    rainMat.scaleNode = vec2(float(0.014), s.y);
    rainMat.colorNode = tinted;
    rainMat.opacityNode = streakShape
      .mul(s.w)
      .mul(0.2)
      .mul(uRainStrength)
      .mul(canopyDryMask)
      .mul(edgeFadeX)
      .mul(edgeFadeZ)
      .mul(edgeFadeY)
      .mul(camNearFade);
  }

  const rainSprites = new THREE.Sprite(rainMat);
  rainSprites.count = RAIN_COUNT;
  rainSprites.frustumCulled = false;
  rainSprites.renderOrder = 12;
  stationScene.add(rainSprites);

  // 7b. 280 Lively GPU Ground Raindrop Micro-Splashes & Canopy Eave Drip Crowns!
  //     (Strictly outside sheltered canopy roof + dripping along the front canopy gutter eave!)
  const SPLASH_COUNT = 280;
  const splashMat = track(
    new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  {
    const idx = float(instanceIndex);
    const h1 = hash(idx.mul(13.7).add(19.1));
    const h2 = hash(idx.mul(29.3).add(83.7));
    const h3 = hash(idx.mul(47.1).add(151.3));
    const h4 = hash(idx.mul(71.9).add(223.9));

    const speed = h3.mul(1.25).add(2.35);
    const cycleId = floor(uTime.mul(speed).add(h4.mul(12.0)));
    const phase = fract(uTime.mul(speed).add(h4.mul(12.0)));

    // Re-randomize splash XZ on every new impact cycle so splashes sparkle naturally everywhere!
    const rx = hash(cycleId.mul(17.3).add(idx.mul(5.1)))
      .mul(9.2)
      .sub(3.2);
    const rzRaw = hash(cycleId.mul(31.7).add(idx.mul(9.3)))
      .mul(8.9)
      .sub(4.45);
    // 22% of splashes fall right along the front canopy eave drip-line (`Z = -1.55 ± 0.14`)
    const isDripLine = h1.lessThan(float(0.22));
    const dripX = hash(cycleId.mul(23.1).add(idx.mul(3.7)))
      .mul(7.8)
      .sub(2.45);
    const dripZ = float(-1.55).add(h2.sub(0.5).mul(0.28));

    const sx = isDripLine.select(dripX, rx);
    const sz = isDripLine.select(dripZ, rzRaw);
    const sy = float(0.014).add(phase.mul(0.075)).sub(phase.mul(phase).mul(0.055));

    // Suppress any splash landing under the dry canopy roof (`X ∈ [-2.62, 5.56], Z < -1.62`)
    const inDryX = smoothstep(float(-2.68), float(-2.35), sx).mul(
      smoothstep(float(5.62), float(5.3), sx),
    );
    const inDryZ = smoothstep(float(-1.58), float(-1.82), sz);
    const exposedMask = float(1.0).sub(inDryX.mul(inDryZ));

    // Delicate physical upward micro-droplet splash mist (ZERO floating billboard O-rings!)
    const p = uv().sub(0.5).mul(2.0);
    const dropL = exp(length(p.sub(vec2(phase.mul(-0.36), phase.mul(0.46).sub(0.32)))).mul(-11.0));
    const dropR = exp(length(p.sub(vec2(phase.mul(0.38), phase.mul(0.4).sub(0.32)))).mul(-11.0));
    const dropC = exp(length(p.sub(vec2(float(0.0), phase.mul(0.62).sub(0.28)))).mul(-12.0));
    const mistBase = exp(
      p.x
        .mul(p.x)
        .mul(-4.5)
        .sub(p.y.add(0.45).mul(p.y.add(0.45)).mul(10.0)),
    ).mul(0.42);
    const splashShape = clamp(
      mistBase.add(dropL.add(dropR).add(dropC).mul(0.55)),
      float(0),
      float(1),
    );

    const lifeEnv = smoothstep(float(0.0), float(0.14), phase).mul(
      pow(clamp(float(1.0).sub(phase), float(0), float(1)), float(1.6)),
    );

    const sPos = vec3(sx, sy, sz);
    const toTokyo = exp(
      length(sPos.sub(vec3(uTokyoSpillPos.x, float(0.3), uTokyoSpillPos.z))).mul(-0.42),
    );
    const toKyoto = exp(
      length(sPos.sub(vec3(uKyotoSpillPos.x, float(0.3), uKyotoSpillPos.z))).mul(-0.42),
    );
    const splashCol = vec3(0.64, 0.8, 0.96)
      .add(vec3(0.28, 0.85, 1.0).mul(toTokyo).mul(0.65))
      .add(vec3(1.0, 0.7, 0.32).mul(toKyoto).mul(0.75));

    const size = h2
      .mul(0.032)
      .add(0.042)
      .mul(float(0.65).add(phase.mul(0.55)));
    splashMat.positionNode = sPos;
    splashMat.scaleNode = vec2(size.mul(1.05), size.mul(0.95));
    splashMat.colorNode = splashCol;
    splashMat.opacityNode = splashShape.mul(lifeEnv).mul(exposedMask).mul(uRainStrength).mul(0.32);
  }
  const splashSprites = new THREE.Sprite(splashMat);
  splashSprites.count = SPLASH_COUNT;
  splashSprites.frustumCulled = false;
  splashSprites.renderOrder = 10;
  stationScene.add(splashSprites);

  await renderer.computeAsync(computeRainInit).catch(() => {
    renderer.compute(computeRainInit);
  });

  // =========================================================================
  // 8. 3 Independent HDR `THREE.RenderPipeline`s (Station, Tokyo, Kyoto)
  // =========================================================================
  const bloomPasses: { pass: ReturnType<typeof bloom>; scale: number }[] = [];
  const createRealmPipeline = (
    targetScene: THREE.Scene,
    bloomScale = 1.0,
    threshold = 1.48,
  ): THREE.RenderPipeline => {
    const pipeline = new THREE.RenderPipeline(renderer);
    const sPass = pass(targetScene, camera);
    const sColor = sPass.getTextureNode('output');
    const bPass = bloom(sColor, params.bloomIntensity * bloomScale, 0.42, threshold);
    bloomPasses.push({ pass: bPass, scale: bloomScale });
    pipeline.outputNode = sColor.add(bPass);
    return pipeline;
  };

  const pipelines: Record<PortalRealmId, THREE.RenderPipeline> = {
    station: createRealmPipeline(stationScene, 1.0, 1.48),
    tokyo: createRealmPipeline(tokyoRealm.scene, 0.85, 1.42),
    kyoto: createRealmPipeline(kyotoRealm.scene, 0.48, 1.72),
  };

  // =========================================================================
  // 9. OrbitControls, Shot Camera Rig, Off-Axis Portal Camera & Traversal
  // =========================================================================
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 1.6;
  controls.maxDistance = 42.0;
  controls.maxPolarAngle = Math.PI * 0.495;
  disposables.push(() => controls.dispose());

  let activeRealm: PortalRealmId = 'station';
  let simTime = 0;

  // Smooth camera transition tween
  let camAnim: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    t: number;
    duration: number;
  } | null = null;

  const setCameraImmediate = (pos: [number, number, number], target: [number, number, number]) => {
    camAnim = null;
    camera.position.set(pos[0], pos[1], pos[2]);
    controls.target.set(target[0], target[1], target[2]);
    camera.lookAt(controls.target);
    controls.update();
  };

  const glideCameraTo = (
    pos: [number, number, number],
    target: [number, number, number],
    duration = 0.95,
  ) => {
    camAnim = {
      startPos: camera.position.clone(),
      endPos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      startTarget: controls.target.clone(),
      endTarget: new THREE.Vector3(target[0], target[1], target[2]),
      t: 0,
      duration,
    };
  };

  const getShotSpec = (shotId: number): PortalShotSpec =>
    PORTAL_SHOTS.find((s) => s.id === shotId) ??
    PORTAL_SHOTS[0] ?? {
      id: 1,
      label: 'Tokyo Platform',
      position: [-15.8, 9.6, 17.6],
      target: [-0.2, 1.05, -0.15],
    };

  const syncResponsiveFov = () => {
    const targetFov = computeResponsiveFov(26, camera.aspect);
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
  };

  const stepThroughPortal = (_realm: PortalRealmId) => {
    // Exterior diorama mode: keep camera strictly on the station platform (portal entry disabled!)
    activeRealm = 'station';
    syncResponsiveFov();
  };

  const setShot = (shotId: number) => {
    const shot = getShotSpec(shotId);
    activeRealm = 'station';
    syncResponsiveFov();
    params.turntable = Boolean(shot.turntable);
    setCameraImmediate(shot.position, shot.target);
  };

  // Initialize from `?shot=1..4` URL query param or default Shot 1
  const urlParams = new URLSearchParams(window.location.search);
  const initialShot = Number(urlParams.get('shot') || '1');
  setShot(Number.isFinite(initialShot) && initialShot >= 1 && initialShot <= 4 ? initialShot : 1);

  // Pointer interaction: cancel camera glide / turntable on drag (clicking portals does NOT enter them!)
  const onPointerDown = () => {
    camAnim = null;
    if (params.turntable) params.turntable = false;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
      const shot = getShotSpec(Number(e.key));
      activeRealm = 'station';
      syncResponsiveFov();
      params.turntable = Boolean(shot.turntable);
      glideCameraTo(shot.position, shot.target);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
  disposables.push(() => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
  });

  // Reusable virtual portal camera & matrix scratch objects (NEVER mutate entry/exit scene nodes!)
  const portalCam = new THREE.PerspectiveCamera(camera.fov, camera.aspect, camera.near, camera.far);
  const invEntryMat = new THREE.Matrix4();
  const exitWorldMat = new THREE.Matrix4();
  const horizonPitchMat = new THREE.Matrix4();
  const virtualWorldMat = new THREE.Matrix4();
  const doorNormalTmp = new THREE.Vector3();
  const doorCenterTmp = new THREE.Vector3();
  const camToDoorTmp = new THREE.Vector3();
  const localCamTmp = new THREE.Vector3();
  const upAxisY = new THREE.Vector3(0, 1, 0);

  const syncDoorSpillUniforms = () => {
    const yaw = doorGroup.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    uTokyoSpillPos.value.set(DOOR_POS.x + sinY * 1.15, 2.05, DOOR_POS.z + cosY * 1.15);
    uKyotoSpillPos.value.set(DOOR_POS.x - sinY * 1.25, 2.15, DOOR_POS.z - cosY * 1.25);
  };
  syncDoorSpillUniforms();

  const renderPortalPass = (
    destScene: THREE.Scene,
    rt: THREE.RenderTarget,
    entryObj: THREE.Object3D,
    exitObj: THREE.Object3D,
    hideOnRender?: THREE.Object3D[],
    horizonLevel = false,
  ) => {
    entryObj.updateMatrixWorld(true);
    exitObj.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    // Exact Horizon-Leveled Rigid Portal Transform computed purely via scratch matrices
    // (leaving `exitObj` untouched so return passes NEVER corrupt `entryTokyo`/`entryKyoto`!).
    // Attenuated smoothly by cos(azimuth) so oblique orbits stay free of crooked horizon roll!
    exitWorldMat.copy(exitObj.matrixWorld);
    if (horizonLevel) {
      localCamTmp.copy(camera.position);
      entryObj.worldToLocal(localCamTmp);
      const horizDist = Math.max(0.5, Math.hypot(localCamTmp.x, localCamTmp.z));
      const cosAzimuth = Math.max(0, localCamTmp.z / horizDist);
      const elevAngle = Math.atan2(localCamTmp.y, horizDist);
      const pitchComp = Math.max(0, Math.min(0.46, elevAngle * 0.92 * cosAzimuth));
      horizonPitchMat.makeRotationX(pitchComp);
      horizonPitchMat.elements[13] = -Math.sin(pitchComp) * 0.22;
      exitWorldMat.multiply(horizonPitchMat);
    }

    invEntryMat.copy(entryObj.matrixWorld).invert();
    virtualWorldMat.copy(exitWorldMat).multiply(invEntryMat).multiply(camera.matrixWorld);

    portalCam.fov = camera.fov;
    portalCam.aspect = camera.aspect;
    portalCam.near = camera.near;
    portalCam.far = camera.far;
    virtualWorldMat.decompose(portalCam.position, portalCam.quaternion, portalCam.scale);
    portalCam.updateMatrixWorld(true);
    portalCam.updateProjectionMatrix();

    if (hideOnRender) {
      for (const o of hideOnRender) o.visible = false;
    }
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(destScene, portalCam);
    renderer.setRenderTarget(null);
    if (hideOnRender) {
      for (const o of hideOnRender) o.visible = true;
    }
  };

  // =========================================================================
  // 9b. Portal-Angle-Reactive Web Audio Soundscape & Inspector Layer Toggles
  // =========================================================================
  const soundscape = new SoundscapeController();
  soundscape.addAmbientLayer('rain', 'rainHiss', { gain: 0.34, filterHz: 2400 });
  soundscape.addAmbientLayer('tokyoHum', 'urbanHum', { gain: 0.28, pan: -0.14 });
  soundscape.addAmbientLayer('kyotoWind', 'autumnWind', { gain: 0.02, pan: 0.18 });
  const unregisterSound = viewportControls.registerSoundscape(soundscape);
  disposables.push(() => {
    unregisterSound();
    soundscape.dispose();
  });

  let rainLayerEnabled = true;
  let leavesLayerEnabled = true;
  let particlesVisible = true;
  let lastKyotoMix = 0;
  let lastChimeTime = -10;

  const syncParticleVisibility = () => {
    const showRain = rainLayerEnabled && particlesVisible;
    const showLeaves = leavesLayerEnabled && particlesVisible;
    rainSprites.visible = showRain;
    splashSprites.visible = showRain;
    crimsonLeavesInst.visible = showLeaves;
    goldLeavesInst.visible = showLeaves;
  };

  const unregisterLayers = viewportControls.registerLayerToggles([
    {
      id: 'rain',
      label: 'Rain',
      visible: true,
      onChange: (visible) => {
        rainLayerEnabled = visible;
        syncParticleVisibility();
      },
    },
    {
      id: 'leaves',
      label: 'Maple Leaves',
      visible: true,
      onChange: (visible) => {
        leavesLayerEnabled = visible;
        syncParticleVisibility();
      },
    },
    {
      id: 'puddles',
      label: 'Puddles',
      visible: true,
      onChange: (visible) => {
        puddleMesh.visible = visible;
      },
    },
    {
      id: 'portal',
      label: 'Portal',
      visible: true,
      onChange: (visible) => {
        doorGroup.visible = visible;
      },
    },
    {
      id: 'signal',
      label: 'Signal',
      visible: true,
      onChange: (visible) => {
        signalGroup.visible = visible;
      },
    },
    {
      id: 'godRays',
      label: 'God Rays',
      visible: true,
      onChange: (visible) => {
        tokyoRealm.setGodRaysVisible(visible);
        kyotoRealm.setGodRaysVisible(visible);
      },
    },
  ]);
  disposables.push(unregisterLayers);

  // Sequentially precompile station + visible portal WGSL pipelines (binding `rtTokyo` so
  // portal pipelines match its HalfFloatType format & sample count) before dismissing loader
  if (!bag.isDisposed) {
    viewportControls.setLoadingProgress(0.86);
    await precompileSceneAsync(renderer, stationScene, camera, bag);
  }
  if (!bag.isDisposed) {
    viewportControls.setLoadingProgress(0.94);
    await precompileSceneAsync(renderer, tokyoRealm.scene, portalCam, bag, rtTokyo);
  }
  if (!bag.isDisposed) {
    viewportControls.setLoadingProgress(1);
    viewportControls.setLoadingProgress(null);
  }

  // =========================================================================
  // 10. Frame Update & Render Controller
  // =========================================================================
  const controller: ThreeWebGPUController = {
    reset() {
      loopMode = null;
      doorGroup.rotation.y = DOOR_YAW;
      syncDoorSpillUniforms();
      seedInitialMapleLeaves();
      setShot(1);
    },

    resize(width: number, height: number, dpr: number) {
      const [rtW, rtH] = computePortalRtSize(width, height, dpr);
      rtTokyo.setSize(rtW, rtH);
      rtKyoto.setSize(rtW, rtH);
      rtReturnTokyo.setSize(rtW, rtH);
      rtReturnKyoto.setSize(rtW, rtH);
    },

    update(dt: number) {
      const clampedDt = Math.min(dt, 0.05);
      const motionDt = clampedDt * params.realmMotion;
      simTime += motionDt;

      uTime.value = simTime;
      uRainStrength.value = params.rainIntensity;
      uFrameAccent.value = params.frameAccent;
      uRainDt.value = motionDt;

      // Sync Inspector controls
      for (const bp of bloomPasses) {
        bp.pass.strength.value = params.bloomIntensity * bp.scale;
      }
      tokyoCoveMat.emissiveIntensity = 2.0 * params.frameAccent;
      kyotoCoveMat.emissiveIntensity = 2.0 * params.frameAccent;
      tokyoSpillLight.intensity = 15 * params.frameAccent;
      kyotoSpillLight.intensity = 24 * params.frameAccent;
      for (const cone of canopyShafts) {
        cone.update(simTime);
      }

      // Camera smooth glide or 360° turntable showcase
      if (camAnim) {
        camAnim.t = Math.min(1, camAnim.t + clampedDt / camAnim.duration);
        const s = camAnim.t * camAnim.t * (3 - 2 * camAnim.t);
        camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, s);
        controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, s);
        if (camAnim.t >= 1) camAnim = null;
      } else if (params.turntable && activeRealm === 'station') {
        const offset = camera.position.clone().sub(controls.target);
        const angle = clampedDt * 0.28;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const nx = offset.x * cosA - offset.z * sinA;
        const nz = offset.x * sinA + offset.z * cosA;
        camera.position.set(controls.target.x + nx, camera.position.y, controls.target.z + nz);
      }

      controls.update();

      // 1. Live station clock sweeping red second hand + railway signal aspect toggle
      //    + swaying industrial lamps + lifelike tabby cat
      //    + slow graceful Y-axis rotation of the freestanding Impossible Doorway!
      if (loopMode) {
        loopMode.phaseTime = (loopMode.phaseTime + motionDt) % loopMode.period;
        const loopFrac = loopMode.phaseTime / loopMode.period;
        const loopAngle = loopFrac * Math.PI * 2;
        const signalIsGreen = Math.floor(loopFrac * 8) % 2 === 0;
        if (signalIsGreen !== lastSignalIsGreen) {
          lastSignalIsGreen = signalIsGreen;
          sigBottomLens.material = signalIsGreen ? sigGreenGlassMat : sigUnlitGlassMat;
          sigTopLens.material = signalIsGreen ? sigUnlitGlassMat : sigRedGlassMat;
          sigAspectLight.color.copy(signalIsGreen ? sigGreenColor : sigRedColor);
          sigAspectLight.position.y = signalIsGreen ? 3.36 : 3.72;
        }
        if (params.doorSpin && activeRealm === 'station') {
          doorGroup.rotation.y = loopMode.baseYaw + loopAngle;
          syncDoorSpillUniforms();
        }
        secPivot.rotation.z = -loopAngle;
        for (const l of swayingLamps) {
          l.group.rotation.z = Math.sin(loopAngle * 4 + l.phase) * 0.032;
          l.group.rotation.x = Math.cos(loopAngle * 3 + l.phase) * 0.018;
        }
        catHandle.update(Math.sin(loopAngle) * 4.2);

        if (leavesLayerEnabled && particlesVisible) {
          evaluateLoopLeaves(loopMode);
        }
      } else {
        const signalIsGreen = Math.floor(simTime / 2.0) % 2 === 0;
        if (signalIsGreen !== lastSignalIsGreen) {
          lastSignalIsGreen = signalIsGreen;
          sigBottomLens.material = signalIsGreen ? sigGreenGlassMat : sigUnlitGlassMat;
          sigTopLens.material = signalIsGreen ? sigUnlitGlassMat : sigRedGlassMat;
          sigAspectLight.color.copy(signalIsGreen ? sigGreenColor : sigRedColor);
          sigAspectLight.position.y = signalIsGreen ? 3.36 : 3.72;
        }
        if (params.doorSpin && activeRealm === 'station') {
          doorGroup.rotation.y += motionDt * params.doorSpinSpeed;
          syncDoorSpillUniforms();
        }
        secPivot.rotation.z = -(simTime * Math.PI * 2) / 60;
        for (const l of swayingLamps) {
          l.group.rotation.z = Math.sin(simTime * 1.15 + l.phase) * 0.032;
          l.group.rotation.x = Math.cos(simTime * 0.92 + l.phase) * 0.018;
        }
        catHandle.update(simTime);

        // 3. Physical Kyoto maple leaf drift, landing across the wet platform & 60s ground lifecycle
        if (motionDt > 0 && leavesLayerEnabled && particlesVisible) {
          const breezeX = Math.sin(simTime * 0.37) * 0.24 - 0.12;
          const breezeZ = Math.cos(simTime * 0.29) * 0.22 + 0.06;
          for (let i = 0; i < mapleLeaves.length; i++) {
            const leaf = mapleLeaves[i]!;
            if (leaf.state === 'grounded') {
              leaf.groundedAge += motionDt;
              if (leaf.groundedAge >= LEAF_GROUND_LIFE) {
                spawnLeafAtKyotoDoor(leaf);
              }
            } else {
              // Aerodynamic leaf flutter + gentle air drag + swirling midnight breeze
              const drag = Math.exp(-motionDt * 0.55);
              leaf.vx = leaf.vx * drag + breezeX * motionDt * 0.72;
              leaf.vz = leaf.vz * drag + breezeZ * motionDt * 0.72;
              const flutter = Math.sin(simTime * leaf.flutterFreq + leaf.flutterPhase);
              const crossFlutter = Math.cos(simTime * leaf.flutterFreq * 0.83 + leaf.flutterPhase);
              leaf.x += (leaf.vx + flutter * leaf.flutterAmp) * motionDt;
              leaf.z += (leaf.vz + crossFlutter * leaf.flutterAmp * 0.82) * motionDt;
              leaf.y += (leaf.vy + Math.abs(flutter) * 0.14) * motionDt;
              leaf.rx += leaf.vrx * motionDt;
              leaf.ry += leaf.vry * motionDt;
              leaf.rz += leaf.vrz * motionDt;

              const surfaceY = sampleLeafGroundY(leaf.x, leaf.z, leaf.layerOffset);
              if (surfaceY !== null && leaf.y <= surfaceY) {
                leaf.state = 'grounded';
                leaf.y = surfaceY;
                leaf.groundY = surfaceY;
                leaf.groundedAge = 0;
                leaf.groundYaw = leaf.ry;
                leaf.groundTiltX = flutter * 0.04;
                leaf.groundTiltZ = crossFlutter * 0.04;
              } else if (leaf.y < -1.85) {
                // Drifted past cutaway slab rim — respawn cleanly back at the Kyoto doorway
                spawnLeafAtKyotoDoor(leaf);
              }
            }
            writeLeafInstanceMatrix(leaf);
          }
          crimsonLeavesInst.instanceMatrix.needsUpdate = true;
          goldLeavesInst.instanceMatrix.needsUpdate = true;
        }
      }

      // 4. Advance GPU compute rain simulation when on station platform
      if (activeRealm === 'station' && motionDt > 0 && rainLayerEnabled && particlesVisible) {
        renderer.compute(computeRainUpdate);
      }

      // 4b. Portal-angle-reactive spatial audio crossfade (Midnight Rain + Tokyo Urban Hum <-> Kyoto Autumn Wind & Shrine Chime!)
      doorCenterTmp.set(DOOR_POS.x, PORTAL_H * 0.5, DOOR_POS.z);
      doorNormalTmp.set(0, 0, 1).applyAxisAngle(upAxisY, doorGroup.rotation.y);
      camToDoorTmp.copy(camera.position).sub(doorCenterTmp);
      const camDoorDist = Math.max(0.01, camToDoorTmp.length());
      const cosFacingTokyo = camToDoorTmp.dot(doorNormalTmp) / camDoorDist;
      // kyotoMix: 0 when facing Tokyo front, 1 when rotating open toward sunlit Kyoto shrine
      const kyotoMix = Math.max(0, Math.min(1, (-cosFacingTokyo + 0.15) / 0.85));
      const rainBase = rainLayerEnabled ? Math.min(1.4, params.rainIntensity) : 0;
      soundscape.setLayerGain('rain', rainBase * (0.36 - 0.12 * kyotoMix), 0.25);
      soundscape.setLayerGain('tokyoHum', 0.28 * (1 - kyotoMix * 0.88), 0.25);
      soundscape.setLayerGain('kyotoWind', 0.02 + 0.36 * kyotoMix, 0.25);
      if (kyotoMix > 0.65 && lastKyotoMix <= 0.65 && simTime - lastChimeTime > 6.5) {
        lastChimeTime = simTime;
        soundscape.playEffect('shrineChime', {
          gain: 0.34,
          pitch: 0.96 + (Math.sin(simTime * 1.7) * 0.5 + 0.5) * 0.12,
          pan: 0.15,
        });
      }
      lastKyotoMix = kyotoMix;

      // 5. Update Tokyo & Kyoto real-time animations
      if (loopMode) {
        const tokyoLoopTime = (loopMode.phaseTime / loopMode.period) * (26 / 1.35);
        tokyoRealm.update(tokyoLoopTime);
        kyotoRealm.update(loopMode.phaseTime);
      } else {
        tokyoRealm.update(simTime);
        kyotoRealm.update(simTime);
      }
    },

    render() {
      if (activeRealm === 'station') {
        // Only render the portal face(s) currently facing the main camera (uses live rotating door yaw!)
        doorGroup.updateMatrixWorld(true);
        doorCenterTmp.set(DOOR_POS.x, PORTAL_H * 0.5, DOOR_POS.z);
        doorNormalTmp.set(0, 0, 1).applyAxisAngle(upAxisY, doorGroup.rotation.y);
        camToDoorTmp.copy(camera.position).sub(doorCenterTmp);
        const sideDot = camToDoorTmp.dot(doorNormalTmp);

        if (sideDot >= -0.8) {
          renderPortalPass(
            tokyoRealm.scene,
            rtTokyo,
            entryTokyo,
            tokyoRealm.exitMarker,
            [tokyoRealm.returnPortalMesh, tokyoRealm.returnFrameGroup],
            true,
          );
        }
        if (sideDot <= 0.8) {
          renderPortalPass(
            kyotoRealm.scene,
            rtKyoto,
            entryKyoto,
            kyotoRealm.exitMarker,
            [kyotoRealm.returnPortalMesh, kyotoRealm.returnFrameGroup],
            true,
          );
        }
        pipelines.station.render();
      } else if (activeRealm === 'tokyo') {
        renderPortalPass(
          stationScene,
          rtReturnTokyo,
          tokyoRealm.exitMarker,
          entryTokyo,
          [entryTokyo, entryKyoto],
          false,
        );
        pipelines.tokyo.render();
      } else {
        renderPortalPass(
          stationScene,
          rtReturnKyoto,
          kyotoRealm.exitMarker,
          entryKyoto,
          [entryTokyo, entryKyoto],
          false,
        );
        pipelines.kyoto.render();
      }
    },

    dispose() {
      loopMode = null;
      for (let i = disposables.length - 1; i >= 0; i--) {
        disposables[i]?.();
      }
    },
  };

  return {
    controller,
    setShot,
    setCamera: (pos: [number, number, number], target: [number, number, number]) => {
      params.turntable = false;
      setCameraImmediate(pos, target);
    },
    setDoorYaw: (yaw: number) => {
      doorGroup.rotation.y = yaw;
      syncDoorSpillUniforms();
    },
    setLoopPeriod: (periodSimSec: number, startDoorYaw?: number) => {
      if (!Number.isFinite(periodSimSec) || periodSimSec <= 0) {
        loopMode = null;
        seedInitialMapleLeaves();
        return;
      }
      const baseYaw =
        typeof startDoorYaw === 'number' && Number.isFinite(startDoorYaw)
          ? startDoorYaw
          : doorGroup.rotation.y;
      simTime = 0;
      doorGroup.rotation.y = baseYaw;
      syncDoorSpillUniforms();
      loopMode = bakeLoopLeaves(periodSimSec, baseYaw);
      evaluateLoopLeaves(loopMode);
    },
    setParticlesVisible: (visible: boolean) => {
      particlesVisible = Boolean(visible);
      syncParticleVisibility();
    },
    stepThroughPortal,
    getActiveRealm: () => activeRealm,
  };
}

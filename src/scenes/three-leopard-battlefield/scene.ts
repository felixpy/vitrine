import type { ParamRecord } from '@engine/core/inspector';
import { SoundscapeController } from '@engine/core/soundscape';
import type { ViewportControlStore } from '@engine/core/viewport-controls';
import {
  type LoadedGLB,
  loadCompressedGLB,
  loadPBRTextureSet,
  precompileSceneAsync,
  yieldToMain,
} from '@engine/three/assetLoader';
import {
  createAtmosphericBackdropNode,
  createProceduralSkyPMREM,
  createVolumetricMistCloud,
} from '@engine/three/atmosphere';
import { proceduralBumpNormal } from '@engine/three/proceduralBump';
import {
  computeResponsiveFov,
  type ThreeWebGPUContext,
  type ThreeWebGPUController,
} from '@engine/three/ThreeWebGPUViewport';
import {
  createChromaticCausticsNode,
  createVolumetricWaterSurface,
} from '@engine/three/volumetricWater';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import {
  abs,
  atan,
  attribute,
  cameraPosition,
  clamp,
  cos,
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
  min,
  mix,
  mx_fractal_noise_float,
  normalize,
  normalView,
  normalWorld,
  pass,
  positionLocal,
  positionView,
  positionWorld,
  pow,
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
import {
  buildCutawayUndergroundDetails,
  buildRoadMarkings,
  createCraterPuddleGeometry,
  createUrbanCutawaySkirtGeometry,
  createUrbanStreetSurfaceGeometry,
  PUDDLE_Y,
  SHELL_CRATERS,
  SIDEWALK_Y,
  SLAB_HALF_X,
  SLAB_HALF_Z,
  sampleStreetHeight,
} from './geometry';
import { attachLeopard2A7VDetailKit, buildBattlefieldMicroDetails } from './tankDetailKit';

export interface LeopardBattlefieldParams extends ParamRecord {
  combatTempo: number;
  fireIntensity: number;
  moonlight: number;
  bloomStrength: number;
  autoCombat: boolean;
  autoOrbit: boolean;
}

export const DEFAULT_LEOPARD_PARAMS: LeopardBattlefieldParams = {
  combatTempo: 1.0,
  fireIntensity: 1.0,
  moonlight: 1.15,
  bloomStrength: 0.28,
  autoCombat: true,
  autoOrbit: false,
};

export const EMBER_PARTICLE_COUNT = 16_384;

export interface CameraShotSpec {
  readonly id: number;
  readonly label: string;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

export const CAMERA_SHOTS: readonly CameraShotSpec[] = [
  {
    id: 1,
    label: 'Isometric Vignette',
    // Narrow 26° telephoto isometric cutaway framing with generous safe margin on all desktop aspect ratios
    position: [22.2, 17.2, 24.2],
    target: [-0.25, 0.8, 0.15],
  },
  {
    id: 2,
    label: 'Arrowhead Macro',
    // Framed macro showcasing the Arrowhead composite cheeks, detailed gun mantlet, EMES-15, PERI R17 & full 120mm L/55 muzzle + fireball!
    position: [6.45, 3.22, 6.25],
    target: [0.32, 1.32, 0.68],
  },
  {
    id: 3,
    label: 'Crater Reflection',
    // Low street-level angle skimming across the 1:1 mirror crater puddle, burning drum & tank silhouette!
    position: [6.45, 2.08, 7.65],
    target: [0.35, 0.86, 0.72],
  },
  {
    id: 4,
    label: 'Tactical Cutaway',
    // High overhead diorama view framing the entire ruined corner building, crossroads & craters with generous margin
    position: [11.4, 31.2, 16.6],
    target: [-0.7, 0.45, -0.8],
  },
];

export interface LeopardBattlefieldHandle {
  readonly controller: ThreeWebGPUController;
  setShot: (shotId: number) => void;
  setParticlesVisible: (visible: boolean) => void;
  fireMainGun: (targetWorld?: THREE.Vector3) => void;
  triggerApRicochet: (hitPointWorld?: THREE.Vector3, hitNormalWorld?: THREE.Vector3) => void;
  triggerTracerBurst: (count?: number, hitPointWorld?: THREE.Vector3) => void;
  triggerArtilleryStrike: (impactWorld?: THREE.Vector3) => void;
  toggleBulletTime: () => void;
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  hotness: number;
}

interface ActiveTracer {
  active: boolean;
  heavy: boolean;
  allowScorch: boolean;
  phase: 'incoming' | 'ricochet' | 'outgoing';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  targetPos: THREE.Vector3;
  hitNormal: THREE.Vector3;
  onTurret: boolean;
  localHit: THREE.Vector3;
  localNormal: THREE.Vector3;
  life: number;
  maxLife: number;
  length: number;
  radius: number;
  mesh: THREE.Mesh;
}

interface ArmorScorch {
  active: boolean;
  age: number;
  maxLife: number;
  coolDuration: number;
  heavy: boolean;
  mesh: THREE.Mesh;
  uHeat: THREE.UniformNode<'float'>;
  uScarAlpha: THREE.UniformNode<'float'>;
  uSeed: THREE.UniformNode<'float'>;
}

interface MuzzleSmokePuff {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
  growRate: number;
  riseRate: number;
  peakOpacity: number;
  initWarmth: number;
  coolRate: number;
  sprite: THREE.Sprite;
  uOpacity: ReturnType<typeof uniform>;
  uWarmth: ReturnType<typeof uniform>;
  uDustMix: ReturnType<typeof uniform>;
}

interface ImpactLightSlot {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  peakIntensity: number;
}

function normalizeAngleRad(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function randomRange(minVal: number, maxVal: number): number {
  return minVal + Math.random() * (maxVal - minVal);
}

/**
 * Extracts a named mesh's BufferGeometry from the Blender 5.3 Draco GLB and unpacks its
 * baked `COLOR_0` vertex attribute (`R = 32-ray AO`, `G = chipped-metal edge-wear curvature`)
 * into `aAo`, `aWear`, and clean grayscale `color` so both TSL node shaders and standard
 * vertexColors PBR materials get crisp baked AO with zero unintended color tinting.
 */
function extractGlbGeometry(loaded: LoadedGLB, meshName: string): THREE.BufferGeometry {
  const obj = loaded.getNode<THREE.Mesh>(meshName);
  if (!obj?.geometry) {
    throw new Error(`[LeopardBattlefield] Missing mesh "${meshName}" in scene.glb`);
  }
  const geo = obj.geometry;
  const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
  const vCount = pos?.count ?? 0;
  const srcCol = geo.attributes.color as THREE.BufferAttribute | undefined;

  const aoArr = new Float32Array(vCount);
  const wearArr = new Float32Array(vCount);
  const grayCol = new Float32Array(vCount * 3);

  for (let i = 0; i < vCount; i++) {
    const ao = srcCol ? srcCol.getX(i) : 0.9;
    const wear = srcCol ? srcCol.getY(i) : 0.15;
    aoArr[i] = ao;
    wearArr[i] = wear;
    grayCol[i * 3] = ao;
    grayCol[i * 3 + 1] = ao;
    grayCol[i * 3 + 2] = ao;
  }

  geo.setAttribute('aAo', new THREE.BufferAttribute(aoArr, 1));
  geo.setAttribute('aWear', new THREE.BufferAttribute(wearArr, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(grayCol, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export async function createLeopardBattlefieldScene(
  ctx: ThreeWebGPUContext,
  params: LeopardBattlefieldParams,
  viewportControls?: ViewportControlStore,
): Promise<LeopardBattlefieldHandle> {
  const { renderer, scene, camera, canvas, disposables, setTelemetryExtra } = ctx;

  // =========================================================================
  // 0. Renderer, Atmospheric Storm-Slate Backdrop & Procedural Sky PMREM
  // =========================================================================
  scene.background = new THREE.Color('#1a2330');
  scene.backgroundNode = createAtmosphericBackdropNode('#2f3f54', '#151d29');
  scene.fog = null;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  // =========================================================================
  // 1. Progressive Blender 5.3 Draco GLB + WebP PBR Texture Sets (start fetch IMMEDIATELY!)
  // =========================================================================
  viewportControls?.setLoadingProgress(0.05);
  disposables.add(() => viewportControls?.setLoadingProgress(null));

  const ASSET_BASE = '/assets/three-leopard-battlefield';
  const assetsPromise = Promise.all([
    loadCompressedGLB(`${ASSET_BASE}/scene.glb`, disposables, (ratio) => {
      if (!disposables.isDisposed) {
        viewportControls?.setLoadingProgress(0.06 + ratio * 0.58);
      }
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/nato_armor`, disposables, {
      repeat: [1, 1],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/asphalt`, disposables, {
      repeat: [3, 3],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/masonry`, disposables, {
      repeat: [1.5, 1.5],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/concrete`, disposables, {
      repeat: [1, 1],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/strata`, disposables, {
      repeat: [2, 1],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/steel`, disposables, {
      repeat: [1, 1],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/burlap`, disposables, {
      repeat: [2, 2],
      hasArm: true,
      flipY: false,
    }),
    loadPBRTextureSet(`${ASSET_BASE}/textures/wild_grass`, disposables, {
      repeat: [1, 1],
      hasArm: false,
      flipY: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }),
  ]);

  // Directional nocturnal studio PMREM built while assets stream in parallel
  const envTex = createProceduralSkyPMREM(renderer, disposables, {
    preset: 'nocturnal',
    zenithColor: '#0c192c',
    horizonColor: '#20324a',
    nadirColor: '#060a10',
    keyColor: '#a8ccf8',
    keyDirection: [0.52, 0.74, 0.42],
    keyIntensity: 5.8,
    warmBounceColor: '#ff8e3a',
    warmBounceDirection: [0.48, 0.18, -0.32],
    warmBounceIntensity: 3.6,
    rimColor: '#6fa4e4',
    rimDirection: [-0.55, 0.56, -0.58],
    rimIntensity: 3.8,
  });
  scene.environment = envTex;
  scene.environmentIntensity = 0.52;
  disposables.add(() => {
    scene.environment = null;
  });

  const initialShot = CAMERA_SHOTS[0] ?? {
    id: 1,
    label: 'Isometric Vignette',
    position: [22.2, 17.2, 24.2] as const,
    target: [-0.25, 0.8, 0.15] as const,
  };
  camera.fov = computeResponsiveFov(26, camera.aspect);
  camera.near = 0.2;
  camera.far = 160;
  camera.position.set(...initialShot.position);
  camera.updateProjectionMatrix();

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.target.set(...initialShot.target);
  controls.minDistance = 4.4;
  controls.maxDistance = 46;
  // Strictly <= 0.485*PI (paired with per-frame Y floor clamp in update()) so camera can NEVER clip underground!
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minPolarAngle = 0.12;
  controls.update();
  disposables.add(() => controls.dispose());

  const [
    loadedGlb,
    natoArmorPBR,
    asphaltPBR,
    masonryPBR,
    concretePBR,
    strataPBR,
    rustedSteelPBR,
    burlapPBR,
    weedFernPBR,
  ] = await assetsPromise;

  if (!disposables.isDisposed) {
    viewportControls?.setLoadingProgress(0.72);
    await yieldToMain();
  }

  const uTime = uniform(0);
  const uDt = uniform(0.016);
  const uFirePos = uniform(new THREE.Vector3(2.45, 0.96, -0.78));
  const uRuinFirePos = uniform(new THREE.Vector3(-3.35, 0.55, -3.15));
  const uFireStrength = uniform(1.15);
  const uMuzzlePos = uniform(new THREE.Vector3(1.5, 1.45, 1.8));
  const uMuzzleFlash = uniform(0.0);
  const uExplPos = uniform(new THREE.Vector3(2.8, 0.35, 2.2));
  const uExplFlash = uniform(0.0);
  const uMuzzleBlastAlpha = uniform(0.0);

  // Interactive Procedural Web Audio Combat Soundscape (muted until visitor clicks top-right Sound button)
  const soundscape = new SoundscapeController();
  soundscape.addAmbientLayer('fire', 'fireCrackle', { gain: 0.28, pan: 0.16 });
  soundscape.addAmbientLayer('wind', 'urbanHum', { gain: 0.2, pan: -0.05 });
  disposables.add(() => soundscape.dispose());
  if (viewportControls) {
    disposables.add(viewportControls.registerSoundscape(soundscape));
  }

  // =========================================================================
  // 2. Sculpted Stormy-Twilight Nocturnal Battlefield Lighting (Crisp Hero Separation!)
  // =========================================================================
  // Crisp silver-blue moonlight carving the Leopard 2A7V Arrowhead wedges & shattered European masonry
  const moonLight = new THREE.DirectionalLight('#bedaff', 2.35);
  moonLight.position.set(12.0, 17.0, 9.5);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.near = 2;
  moonLight.shadow.camera.far = 46;
  const sBound = 9.4;
  moonLight.shadow.camera.left = -sBound;
  moonLight.shadow.camera.right = sBound;
  moonLight.shadow.camera.top = sBound;
  moonLight.shadow.camera.bottom = -sBound;
  moonLight.shadow.bias = -0.00045;
  moonLight.shadow.normalBias = 0.028;
  scene.add(moonLight);

  // Crisp cool-steel rim outlining the Leopard turret arrowhead wedge, bustle rack & 120mm L/55 barrel!
  const rimLight = new THREE.DirectionalLight('#7db0ee', 1.38);
  rimLight.position.set(-9.0, 11.5, -8.0);
  scene.add(rimLight);

  // Low-angle cutaway fill so concrete storm-sewer culverts, utility mains & 5-layer roadbed strata read crisply!
  const cutawayFill = new THREE.DirectionalLight('#a8c4e0', 1.55);
  cutawayFill.position.set(10.5, -2.4, 12.0);
  scene.add(cutawayFill);

  // Balanced nocturnal storm-sky hemisphere fill (lifts crushed dark shadows while keeping moody contrast)
  const hemiLight = new THREE.HemisphereLight('#5478a6', '#222b38', 0.88);
  scene.add(hemiLight);

  // Subtle motivated moonbreak hero key spotlight separating the Leopard 2A7V silhouette cleanly from the darker ruins!
  const heroTankSpot = new THREE.SpotLight('#cfe2ff', 6.5, 19.0, Math.PI * 0.18, 0.85, 1.35);
  heroTankSpot.position.set(4.8, 9.2, 5.4);
  heroTankSpot.target.position.set(-0.25, 1.28, 0.15);
  scene.add(heroTankSpot);
  scene.add(heroTankSpot.target);

  // Practical 1: Blazing Burning Oil Drum warm orange firelight (shadow-free to avoid 6-face per-frame cube shadow passes!)
  const drumFireLight = new THREE.PointLight('#ff7624', 9.2, 10.5, 1.8);
  drumFireLight.position.set(2.45, 1.36, -0.78);
  drumFireLight.castShadow = false;
  scene.add(drumFireLight);

  // Practical 2: Smoldering Ember Hearth inside the Ruined Corner Building (restrained so ruins frame, not outshine, tank)
  const ruinGlowLight = new THREE.PointLight('#ff5a16', 4.2, 7.6, 1.95);
  ruinGlowLight.position.set(-3.25, 0.88, -3.05);
  scene.add(ruinGlowLight);

  // Practical 3: Warm 2100K Amber Sodium Streetlamp — local diffuser glow + motivated SpotLight pool onto wet asphalt & tank flank!
  const streetlampLight = new THREE.PointLight('#ffa036', 4.2, 5.8, 1.85);
  streetlampLight.position.set(4.55, 2.25, -2.55);
  scene.add(streetlampLight);

  const streetlampSpot = new THREE.SpotLight('#ff942e', 28.0, 13.5, Math.PI * 0.3, 0.72, 1.45);
  streetlampSpot.position.set(4.55, 2.25, -2.55);
  streetlampSpot.target.position.set(2.65, 0.0, -1.05);
  scene.add(streetlampSpot);
  scene.add(streetlampSpot.target);

  // Practical 4: 120mm L/55 Main Gun Muzzle Flash Light (intense full-street blast illumination!)
  const muzzleLight = new THREE.PointLight('#ffc46e', 0, 28, 1.45);
  scene.add(muzzleLight);

  // Practical 4b: Incoming Bomb / Artillery Detonation Flash & Fireball Light (localized so dark wet asphalt keeps rich contrast!)
  const explosionLight = new THREE.PointLight('#ff7e24', 0, 15, 2.0);
  scene.add(explosionLight);

  // Practical 5: Pool of 3 sharp dynamic Ricochet Impact PointLights!
  const impactLights: ImpactLightSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const l = new THREE.PointLight('#ffae42', 0, 8.5, 1.75);
    scene.add(l);
    impactLights.push({ light: l, life: 0, maxLife: 0.16, peakIntensity: 18 });
  }
  let impactLightCursor = 0;

  const triggerImpactLight = (
    pos: THREE.Vector3,
    intensity: number,
    duration: number,
    hex = '#ffae42',
  ) => {
    const slot = impactLights[impactLightCursor % impactLights.length];
    if (!slot) return;
    impactLightCursor += 1;
    slot.light.position.copy(pos);
    slot.light.color.set(hex);
    slot.peakIntensity = intensity;
    slot.maxLife = duration;
    slot.life = duration;
    slot.light.intensity = intensity;
  };

  // =========================================================================
  // 3. Floating Urban Street Intersection, Layered Geological Cutaway & 1:1 Mirror Craters
  // =========================================================================
  const streetGeo = disposables.track(createUrbanStreetSurfaceGeometry(148, 144));
  const streetMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.02,
    }),
  );
  {
    const wp = positionWorld;
    const swAttr = attribute('aSidewalk', 'float');
    const crAttr = attribute('aCrater', 'float');
    const uvAsph = vec2(wp.x, wp.z).mul(0.58);
    const uvConc = vec2(wp.x, wp.z).mul(0.84);

    const asphCol = texture(asphaltPBR.map, uvAsph).rgb;
    const asphArm = texture(asphaltPBR.armMap, uvAsph).rgb;
    const concCol = texture(concretePBR.map, uvConc).rgb;
    const concArm = texture(concretePBR.armMap, uvConc).rgb;

    // Multi-scale crushed stone aggregate grit + sharp branching asphalt tarmac cracks!
    const tarmacMed = mx_fractal_noise_float(
      vec3(wp.x.mul(6.8), wp.z.mul(6.8), float(0.9)),
      3,
      2.2,
      0.54,
    )
      .mul(0.5)
      .add(0.5);
    const tarmacFine = mx_fractal_noise_float(
      vec3(wp.x.mul(22.0), wp.z.mul(22.0), float(4.3)),
      3,
      2.15,
      0.56,
    )
      .mul(0.5)
      .add(0.5);
    const patchNoise = mx_fractal_noise_float(
      vec3(wp.x.mul(0.62), wp.z.mul(0.62), float(2.1)),
      3,
      2.05,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const roadCrackField = abs(
      mx_fractal_noise_float(vec3(wp.x.mul(1.85), wp.z.mul(1.85), float(7.4)), 4, 2.15, 0.52),
    );
    const roadCrack = smoothstep(float(0.055), float(0.008), roadCrackField).mul(
      float(1.0).sub(swAttr),
    );
    const craterSoot = clamp(crAttr.mul(1.05), float(0), float(0.92));

    // Architectural European concrete sidewalk paving slab joints (1.15m x 1.15m flagstones) + subtle slab tone variation!
    const slabCoord = vec2(wp.x, wp.z).div(1.15);
    const slabCell = floor(slabCoord);
    const slabFrac = fract(slabCoord);
    const slabEdgeDist = min(
      min(slabFrac.x, float(1.0).sub(slabFrac.x)),
      min(slabFrac.y, float(1.0).sub(slabFrac.y)),
    );
    const slabJoint = float(1.0).sub(smoothstep(float(0.006), float(0.026), slabEdgeDist));
    const slabTone = sin(slabCell.x.mul(12.9898).add(slabCell.y.mul(78.233)))
      .mul(43758.5453)
      .fract()
      .mul(0.18)
      .add(0.91);

    // Chipped granite-concrete curb lip highlight + dark rain-washed gutter seam along sidewalk edge!
    const curbTransition = swAttr.mul(float(1.0).sub(swAttr)).mul(4.0);
    const gutterSeam = smoothstep(float(0.02), float(0.32), swAttr).mul(
      smoothstep(float(0.52), float(0.12), swAttr),
    );

    // Rich tactile European asphalt tarmac with crisp mineral grain & cracks + coarse jointed concrete sidewalk!
    const darkAsphalt = asphCol
      .mul(vec3(0.56, 0.6, 0.66))
      .mul(mix(float(0.74), float(1.24), tarmacFine.mul(0.55).add(tarmacMed.mul(0.45))))
      .mul(mix(float(0.8), float(1.14), patchNoise))
      .mul(mix(float(0.72), float(1.06), asphArm.r))
      .mul(float(1.0).sub(roadCrack.mul(0.58)));

    const darkSidewalk = concCol
      .mul(vec3(0.54, 0.55, 0.57))
      .mul(slabTone)
      .mul(mix(float(0.8), float(1.18), tarmacFine.mul(0.5).add(tarmacMed.mul(0.5))))
      .mul(mix(float(0.74), float(1.06), concArm.r))
      .mul(float(1.0).sub(slabJoint.mul(0.46)));

    let baseCol = mix(darkAsphalt, darkSidewalk, swAttr);
    // Subtle worn concrete edge bevel along curb top & dark rainwater gutter grime right at curb base
    baseCol = baseCol.add(vec3(0.055, 0.055, 0.052).mul(curbTransition).mul(tarmacMed));
    baseCol = baseCol.mul(float(1.0).sub(gutterSeam.mul(0.42)));

    // Twin parallel mud-rutted Leopard 2A7V Diehl 570FT track trails pressed across the wet tarmac behind the tank!
    // Tank sits at (-0.35, 0.05) with yaw = +0.58 rad (local +Z forward = (sin(0.58), cos(0.58)), local +X right = (cos(0.58), -sin(0.58)))
    const tDx = wp.x.add(0.35);
    const tDz = wp.z.sub(0.05);
    const tankLocalX = tDx.mul(0.83646).sub(tDz.mul(0.54802));
    const tankLocalZ = tDx.mul(0.54802).add(tDz.mul(0.83646));
    const trackBand = smoothstep(float(0.31), float(0.14), abs(abs(tankLocalX).sub(1.02)));
    const trackPath = smoothstep(float(2.35), float(1.75), tankLocalZ).mul(
      smoothstep(float(-6.8), float(-4.8), tankLocalZ),
    );
    const trackMask = trackBand.mul(trackPath).mul(float(1.0).sub(swAttr));
    // Rhythmic Diehl 570FT rubber-pad tread-lug imprints along the damp track ruts
    const treadLug = sin(tankLocalZ.mul(44.0)).mul(0.5).add(0.5);
    const mudTrailCol = mix(vec3(0.068, 0.06, 0.052), vec3(0.115, 0.1, 0.084), treadLug);
    baseCol = mix(baseCol, mudTrailCol, trackMask.mul(0.72));

    // Grounded underside contact AO shadow beneath the 65-ton Leopard 2A7V hull footprint + ruined building walls!
    const underTankX = smoothstep(float(1.62), float(0.95), abs(tankLocalX));
    const underTankZ = smoothstep(float(2.92), float(2.05), abs(tankLocalZ));
    const tankContactAO = underTankX.mul(underTankZ).mul(0.54);
    const ruinWallAO = smoothstep(float(0.95), float(0.05), abs(wp.x.add(5.35)))
      .mul(smoothstep(float(-0.2), float(-1.8), wp.z))
      .add(
        smoothstep(float(0.95), float(0.05), abs(wp.z.add(5.15))).mul(
          smoothstep(float(-0.2), float(-1.8), wp.x),
        ),
      )
      .clamp(0, 1)
      .mul(0.46);
    baseCol = baseCol.mul(
      float(1.0).sub(clamp(tankContactAO.add(ruinWallAO), float(0), float(0.62))),
    );

    // Subtle dark MTU engine-oil drip patch beneath rear tank deck
    const oilDist = length(vec2(tankLocalX, tankLocalZ.add(2.05)));
    const oilSlick = smoothstep(float(0.85), float(0.15), oilDist).mul(float(1.0).sub(swAttr));
    baseCol = mix(baseCol, vec3(0.022, 0.025, 0.03), oilSlick.mul(0.7));

    // Pulverized plaster & crushed brick dust halo spilling out from the NW ruined corner building across the sidewalk & curb
    const ruinDustDist = length(vec2(wp.x.add(3.6), wp.z.add(3.6)));
    const ruinDust = smoothstep(float(4.6), float(1.4), ruinDustDist)
      .mul(mix(float(0.42), float(1.0), patchNoise.mul(0.6).add(tarmacMed.mul(0.4))))
      .mul(0.36);
    baseCol = mix(baseCol, vec3(0.34, 0.28, 0.24), ruinDust);

    // Rain-dampened dark asphalt patches & scorched rough crater rims (ZERO icy-blue plastic specular halo!)
    const dampPatch = smoothstep(float(0.56), float(0.76), patchNoise)
      .mul(float(1.0).sub(swAttr))
      .mul(float(1.0).sub(ruinDust.mul(1.8)).clamp(0, 1));
    const craterWetRim = smoothstep(float(0.18), float(0.68), crAttr).mul(float(1.0).sub(swAttr));
    const wetTotal = clamp(dampPatch.mul(0.45), float(0), float(0.65));
    baseCol = mix(baseCol, baseCol.mul(0.62), wetTotal.mul(0.65));
    baseCol = mix(
      baseCol,
      vec3(0.032, 0.035, 0.04),
      clamp(craterSoot.add(craterWetRim.mul(0.45)), float(0), float(0.88)),
    );

    // Dynamic warm bounce glow from burning oil drum, ruined building hearth, main-gun flash & localized bomb blast!
    const warmDrum = exp(length(wp.sub(uFirePos)).mul(-0.48)).mul(uFireStrength);
    const warmRuin = exp(length(wp.sub(uRuinFirePos)).mul(-0.46)).mul(uFireStrength.mul(0.58));
    const warmMuzzle = exp(length(wp.sub(uMuzzlePos)).mul(-0.26)).mul(uMuzzleFlash);
    const warmExpl = exp(length(wp.sub(uExplPos)).mul(-0.56)).mul(uExplFlash);
    const fireTint = vec3(1.0, 0.42, 0.1)
      .mul(warmDrum.add(warmRuin).mul(0.11))
      .add(vec3(1.0, 0.72, 0.34).mul(warmMuzzle.mul(0.32)))
      .add(vec3(1.0, 0.44, 0.1).mul(warmExpl.mul(0.24)));

    streetMat.colorNode = baseCol.add(fireTint);
    // High-contrast tactile roughness: coarse gritty dry tarmac (0.82..0.96), damp patches (0.50), scorched crater lip (0.66), oil slick (0.28)
    const dryRoadRgh = clamp(
      asphArm.g
        .mul(0.55)
        .add(mix(float(0.36), float(0.46), tarmacFine))
        .add(craterSoot.mul(0.12)),
      float(0.76),
      float(0.96),
    );
    let roadRgh = mix(dryRoadRgh, float(0.54), trackMask.mul(0.7));
    roadRgh = mix(roadRgh, float(0.28), oilSlick.mul(0.84));
    roadRgh = mix(roadRgh, float(0.5), wetTotal.mul(0.72));
    roadRgh = mix(roadRgh, float(0.66), craterWetRim.mul(0.65));
    const sidewalkRgh = clamp(
      concArm.g
        .mul(0.45)
        .add(mix(float(0.44), float(0.54), tarmacFine))
        .add(slabJoint.mul(0.12)),
      float(0.76),
      float(0.96),
    );
    streetMat.roughnessNode = mix(roadRgh, sidewalkRgh, swAttr);

    // Crisp multi-scale mineral aggregate + tar cracks + sidewalk flagstone joint recesses + Diehl track lug relief!
    const roadBumpHeight = tarmacFine
      .mul(0.48)
      .add(tarmacMed.mul(0.34))
      .sub(roadCrack.mul(0.52))
      .add(treadLug.mul(trackMask).mul(0.32));
    const swBumpHeight = tarmacFine.mul(0.45).add(tarmacMed.mul(0.3)).sub(slabJoint.mul(0.55));
    const tarmacBumpAmp = mix(float(0.015), float(0.0085), wetTotal.mul(0.72));
    streetMat.normalNode = proceduralBumpNormal(
      mix(roadBumpHeight, swBumpHeight, swAttr),
      mix(tarmacBumpAmp, float(0.0115), swAttr),
    );
  }
  const streetMesh = new THREE.Mesh(streetGeo, streetMat);
  streetMesh.name = 'UrbanStreetSurface';
  streetMesh.receiveShadow = true;
  scene.add(streetMesh);

  // Faded European street lane markings & crosswalk stripes
  const roadMarkings = buildRoadMarkings(disposables);
  scene.add(roadMarkings);

  // Thick (~1.42m) layered urban geological cross-section cutaway block
  // Layers from top -> bottom: Asphalt/Concrete crust -> Compacted Gravel Sub-base -> Dark Soil & Brick Rubble -> Bedrock!
  const cutawayGeo = disposables.track(createUrbanCutawaySkirtGeometry());
  const cutawayMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.04,
      side: THREE.FrontSide,
    }),
  );
  {
    const wp = positionWorld;
    const nw = normalWorld;
    // Triplanar projection along the cutaway walls
    const uvSide = vec2(wp.x.add(wp.z).mul(0.34), wp.y.mul(0.68));
    const strataTex = texture(strataPBR.map, uvSide).rgb;
    const concTex = texture(concretePBR.map, uvSide.mul(1.2)).rgb;

    // Crisp 5-Layer European Municipal Civil-Engineering Cross-Section (ZERO tree roots!)
    const warp = mx_fractal_noise_float(
      vec3(wp.x.mul(0.5), wp.y.mul(0.4), wp.z.mul(0.5)),
      3,
      2.1,
      0.5,
    ).mul(0.065);
    // Engineered upper slabs stay level & architectural; deeper trench fill & bedrock undulate organically
    const depthUndul = smoothstep(float(-0.24), float(-0.62), wp.y);
    const yEff = wp.y.add(warp.mul(depthUndul));
    const grain = mx_fractal_noise_float(wp.mul(7.2), 3, 2.2, 0.52).mul(0.5).add(0.5);
    const aggGrain = mx_fractal_noise_float(wp.mul(18.0), 3, 2.2, 0.55).mul(0.5).add(0.5);

    // Layer 1 (y > -0.09): Dark cut asphalt wearing course + pale weathered sidewalk concrete curb crust
    const roadbedCol = mix(
      vec3(0.085, 0.095, 0.115),
      concTex.mul(vec3(0.58, 0.6, 0.62)),
      smoothstep(float(0.02), float(0.14), wp.y),
    );
    // Layer 2 (-0.09 -> -0.25): Pale cool-grey lean-mix concrete roadbed structural sub-slab
    const leanSlabCol = concTex
      .mul(vec3(0.92, 0.94, 0.96))
      .mul(mix(float(0.88), float(1.12), grain));
    // Layer 3 (-0.25 -> -0.54): Compacted warm-buff coarse crushed limestone gravel aggregate sub-base
    const gravelCol = strataTex
      .mul(vec3(1.18, 1.06, 0.88))
      .mul(mix(float(0.74), float(1.28), smoothstep(float(0.28), float(0.76), aggGrain)));
    // Layer 4 (-0.54 -> -1.04): Damp earthy reddish-ochre sandy-clay & brick-rubble utility trench backfill
    const soilCol = strataTex.mul(vec3(0.78, 0.52, 0.36)).mul(mix(float(0.76), float(1.2), grain));
    // Layer 5 (< -1.04): Deep fractured dark slate / charcoal municipal bedrock
    const bedCol = concTex.mul(vec3(0.22, 0.26, 0.32)).mul(mix(float(0.72), float(1.16), grain));

    const mLean = smoothstep(float(-0.07), float(-0.11), yEff);
    const mGravel = smoothstep(float(-0.23), float(-0.28), yEff);
    const mSoil = smoothstep(float(-0.5), float(-0.58), yEff);
    const mBed = smoothstep(float(-0.98), float(-1.09), yEff);

    // Subtle crisp dark joint/interface shadows between civil-engineering layers
    const joint1 = exp(pow(yEff.add(0.09), float(2)).mul(-650.0));
    const joint2 = exp(pow(yEff.add(0.255), float(2)).mul(-500.0));
    const joint3 = exp(pow(yEff.add(0.54), float(2)).mul(-240.0));
    const joint4 = exp(pow(yEff.add(1.03), float(2)).mul(-180.0));
    const layerJointAO = float(1.0).sub(
      clamp(joint1.add(joint2).add(joint3).add(joint4).mul(0.32), float(0), float(0.36)),
    );

    let col = mix(roadbedCol, leanSlabCol, mLean);
    col = mix(col, gravelCol, mGravel);
    col = mix(col, soilCol, mSoil);
    col = mix(col, bedCol, mBed);
    col = col.mul(layerJointAO);
    // Darken closed underside cleanly
    const underMask = smoothstep(float(-0.4), float(-0.9), nw.y);
    col = mix(col, vec3(0.04, 0.045, 0.052), underMask);

    cutawayMat.colorNode = col;
    cutawayMat.roughnessNode = mix(float(0.9), float(0.74), mBed);
    cutawayMat.normalNode = proceduralBumpNormal(
      grain.mul(0.55).add(aggGrain.mul(0.45)),
      mix(float(0.014), float(0.022), mGravel.sub(mBed).clamp(0, 1)),
    );
  }
  const cutawayMesh = new THREE.Mesh(cutawayGeo, cutawayMat);
  cutawayMesh.castShadow = true;
  cutawayMesh.receiveShadow = true;
  scene.add(cutawayMesh);

  // Weathered chipped reinforced concrete TSL material for Jersey barriers & photogrammetry concrete blocks!
  const concretePropMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.03,
    }),
  );
  {
    const wp = positionWorld;
    const nw = abs(normalWorld);
    const ao = attribute('aAo', 'float');
    const wear = attribute('aWear', 'float');
    const triSum = nw.x.add(nw.y).add(nw.z).add(0.0001);
    const wx = nw.x.div(triSum);
    const wy = nw.y.div(triSum);
    const wz = nw.z.div(triSum);
    const cX = texture(concretePBR.map, vec2(wp.z, wp.y).mul(0.9)).rgb;
    const cY = texture(concretePBR.map, vec2(wp.x, wp.z).mul(0.9)).rgb;
    const cZ = texture(concretePBR.map, vec2(wp.x, wp.y).mul(0.9)).rgb;
    const cTri = cX.mul(wx).add(cY.mul(wy)).add(cZ.mul(wz));
    const grit = mx_fractal_noise_float(wp.mul(16.0), 3, 2.2, 0.55).mul(0.5).add(0.5);
    const finePit = mx_fractal_noise_float(wp.mul(36.0), 2, 2.1, 0.54).mul(0.5).add(0.5);
    const rainStreak = mx_fractal_noise_float(
      vec3(wp.x.mul(7.5), wp.y.mul(1.2), wp.z.mul(7.5)),
      3,
      2.0,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    // Subtle cast-concrete horizontal formwork seam lines & damp ground-contact splash grime
    const formLine = smoothstep(float(0.055), float(0.01), abs(fract(wp.y.mul(2.8)).sub(0.5)));
    const baseGrime = smoothstep(float(0.42), float(0.0), wp.y).mul(0.48);
    const chippedEdge = smoothstep(float(0.42), float(0.82), wear).mul(0.24);
    let col = cTri
      .mul(vec3(0.66, 0.65, 0.62))
      .mul(mix(float(0.72), float(1.18), grit.mul(0.65).add(finePit.mul(0.35))))
      .mul(mix(float(0.8), float(1.06), rainStreak))
      .mul(float(1.0).sub(formLine.mul(0.18)))
      .mul(mix(float(0.34), float(1.08), ao))
      .mul(float(1.0).sub(baseGrime));
    col = mix(col, vec3(0.56, 0.55, 0.52), chippedEdge);
    concretePropMat.colorNode = col;
    concretePropMat.roughnessNode = clamp(
      mix(float(0.76), float(0.96), grit).sub(rainStreak.mul(0.08)).sub(baseGrime.mul(0.16)),
      float(0.62),
      float(0.97),
    );
    concretePropMat.normalNode = proceduralBumpNormal(
      grit.mul(0.5).add(finePit.mul(0.3)).add(rainStreak.mul(0.2)).sub(formLine.mul(0.32)),
      0.019,
    );
  }
  const concreteCutMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#888782',
    }),
  );
  concretePBR.applyTo(concreteCutMat, { normalScale: 1.25, roughness: 0.9, metalness: 0.04 });
  const rustedSteelMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#8e7a6c',
      vertexColors: true,
    }),
  );
  rustedSteelPBR.applyTo(rustedSteelMat, { normalScale: 0.9, roughness: 0.74, metalness: 0.56 });
  // Dedicated weathered steel I-beam material for Czech Hedgehogs (catches moonlight & firelight crisply!)
  const hedgehogSteelMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#9a8474',
    }),
  );
  rustedSteelPBR.applyTo(hedgehogSteelMat, { normalScale: 0.85, roughness: 0.64, metalness: 0.28 });
  const rustedPipeMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#7a5c4a',
    }),
  );
  rustedSteelPBR.applyTo(rustedPipeMat, { normalScale: 0.85, roughness: 0.75, metalness: 0.74 });
  const copperPipeMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#7c533c',
      roughness: 0.48,
      metalness: 0.74,
    }),
  );
  const darkVoidMat = disposables.track(new THREE.MeshBasicMaterial({ color: '#030405' }));

  const undergroundGroup = buildCutawayUndergroundDetails(
    {
      concrete: concreteCutMat,
      rustedSteel: rustedPipeMat,
      darkVoid: darkVoidMat,
      copperPipe: copperPipeMat,
    },
    disposables,
  );
  scene.add(undergroundGroup);

  // Cracked-Sidewalk Wild Dry Urban Grass Tufts (ZERO dangling tree roots under an urban intersection!)
  const urbanWeedGeo = extractGlbGeometry(loadedGlb, 'UrbanCrackedGrass');
  const urbanWeedMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({
      normalMap: weedFernPBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.8,
      metalness: 0.0,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
    }),
  );
  {
    const wp = positionWorld;
    const wTex = texture(weedFernPBR.map, uv());
    const nW = mx_fractal_noise_float(wp.mul(4.0), 2, 2.0, 0.5).mul(0.5).add(0.5);
    // Gritty dusty olive-ochre urban grass tufts growing out of cracked European sidewalks & rubble
    urbanWeedMat.colorNode = wTex.rgb
      .mul(vec3(0.62, 0.66, 0.44))
      .mul(mix(float(0.68), float(1.12), nW));
    urbanWeedMat.opacityNode = wTex.a;
  }
  const urbanWeedsMesh = new THREE.Mesh(urbanWeedGeo, urbanWeedMat);
  urbanWeedsMesh.castShadow = true;
  urbanWeedsMesh.receiveShadow = true;
  scene.add(urbanWeedsMesh);

  // =========================================================================
  // 4. DARK OILY REFLECTIVE RAINWATER SHELL CRATERS (`volumetricWater.ts`) + SUBMERGED DEBRIS!
  //    Dark absorbed bed + realistic grazing Fresnel sky/ruin/fire reflection + concentric ripples (NEVER frosted white!)
  // =========================================================================
  const craterWater = createVolumetricWaterSurface(disposables, {
    geometry: createCraterPuddleGeometry(),
    geometryOrientation: 'xy',
    waterY: PUDDLE_Y,
    bedY: PUDDLE_Y - 0.28,
    bedHeightNode: (wp) => {
      let bedY: THREE.Node<'float'> = float(PUDDLE_Y - 0.04);
      for (const c of SHELL_CRATERS) {
        const d2 = wp.x
          .sub(c.x)
          .mul(wp.x.sub(c.x))
          .add(wp.z.sub(c.z).mul(wp.z.sub(c.z)));
        const r2 = float(c.radius * c.radius);
        const bowl = exp(d2.div(r2).mul(-2.8)).mul(c.depth);
        bedY = bedY.sub(bowl);
      }
      return bedY;
    },
    shallowColor: '#070e14',
    deepColor: '#020508',
    absorptionDepth: 0.16,
    foamColor: '#0c141c',
    foamIntensity: 0.0,
    waveAmplitude: 0.0016,
    waveFrequency: 4.6,
    waveSpeed: 0.52,
    enableReflection: true,
    reflectionResolutionScale: 0.5,
    reflectionGain: 0.62,
    reflectionDistortion: 0.005,
    shallowOpacity: 0.62,
    deepOpacity: 0.92,
    keyLightDir: [0.52, 0.78, 0.38],
    keySpecularColor: '#6d8eb5',
    keySpecularIntensity: 0.14,
    rippleSlots: 4,
  });
  craterWater.mesh.name = 'RainwaterCraterMirror';
  craterWater.mesh.rotation.x = -Math.PI / 2;
  craterWater.mesh.position.y = PUDDLE_Y;
  craterWater.mesh.renderOrder = 2;
  scene.add(craterWater.mesh);

  // Submerged broken concrete slabs + realistically-scaled spent 120mm tarnished brass stubs!
  const submergedRubbleGeo = extractGlbGeometry(loadedGlb, 'CraterSubmergedRubble');
  const submergedCasingGeo = extractGlbGeometry(loadedGlb, 'CraterBrassCasings');

  const submergedRubbleMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({ roughness: 0.46, metalness: 0.06 }),
  );
  {
    const wp = positionWorld;
    const ao = attribute('aAo', 'float');
    const cTex = texture(concretePBR.map, vec2(wp.x, wp.z).mul(1.2)).rgb;
    const caustic = createChromaticCausticsNode(uTime, wp, PUDDLE_Y, {
      scale: 2.6,
      speed: 0.52,
      maxDepth: 0.85,
      sharpness: 5.2,
      dispersion: 0.006,
      verticalFloor: 0.08,
    });
    submergedRubbleMat.colorNode = cTex
      .mul(vec3(0.26, 0.3, 0.34))
      .mul(mix(float(0.42), float(1.04), ao))
      .add(caustic.mul(vec3(0.42, 0.72, 0.85)).mul(0.38));
  }

  const submergedBrassMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({ roughness: 0.36, metalness: 0.78 }),
  );
  {
    const wp = positionWorld;
    const ao = attribute('aAo', 'float');
    const caustic = createChromaticCausticsNode(uTime, wp, PUDDLE_Y, {
      scale: 2.8,
      speed: 0.52,
      maxDepth: 0.85,
      sharpness: 5.0,
      dispersion: 0.005,
      verticalFloor: 0.12,
    });
    submergedBrassMat.colorNode = vec3(0.56, 0.42, 0.16)
      .mul(mix(float(0.45), float(1.05), ao))
      .add(caustic.mul(vec3(0.75, 0.68, 0.42)).mul(0.34));
  }

  for (const [cx, cy, cz, ry, sc] of [
    [2.1, -0.24, 2.55, 0.35, 1.05],
    [-2.75, -0.2, 2.95, 1.85, 0.88],
  ] as const) {
    const rb = new THREE.Mesh(submergedRubbleGeo, submergedRubbleMat);
    rb.position.set(cx, cy, cz);
    rb.rotation.y = ry;
    rb.scale.setScalar(sc);
    rb.receiveShadow = true;
    scene.add(rb);

    const cs = new THREE.Mesh(submergedCasingGeo, submergedBrassMat);
    cs.position.set(cx, cy + 0.01, cz);
    cs.rotation.y = ry;
    cs.scale.setScalar(sc);
    scene.add(cs);
  }

  // =========================================================================
  // 5. GERMAN LEOPARD 2A7V MAIN BATTLE TANK (CAD-Detailed + Authentic NATO 3-Tone CARC PBR!)
  // =========================================================================
  // Shared Museum-Grade 3D Object-Space Bundeswehr NATO 3-Tone Flecktarn CARC Painted Steel TSL Builder
  // Used on Hull, Turret, AND 120mm Rh-120 L/55A1 Barrel so barrel & armor match 100% seamlessly!
  const createLeopardArmorNodeMaterial = (isBarrel: boolean) => {
    const mat = disposables.track(new THREE.MeshStandardNodeMaterial());
    const lp = positionLocal;
    const wp = positionWorld;
    const nw = normalize(normalWorld);
    const ao = attribute('aAo', 'float');
    const bakedWear = attribute('aWear', 'float');

    // Authentic Bundeswehr RAL 6031 Bronzegrün / RAL 8027 Lederbraun / RAL 9021 Teerschwarz Flecktarn!
    const camoScale = isBarrel ? float(0.95) : float(0.76);
    const nBrown = mx_fractal_noise_float(lp.mul(camoScale).add(vec3(1.7, 0.4, 3.1)), 3, 2.0, 0.5);
    const nBlack = mx_fractal_noise_float(
      lp.mul(camoScale.mul(1.22)).add(vec3(-4.2, 2.5, -1.9)),
      3,
      2.0,
      0.5,
    );
    const rhaGrain = mx_fractal_noise_float(lp.mul(18.5), 3, 2.18, 0.54).mul(0.5).add(0.5);
    const scratchNoise = mx_fractal_noise_float(
      vec3(lp.x.mul(36.0), lp.y.mul(14.0), lp.z.mul(36.0)),
      3,
      2.2,
      0.55,
    )
      .mul(0.5)
      .add(0.5);

    // Authentic deep Bundeswehr CARC NATO 3-tone Flecktarn (rich tactical matte — ZERO washed-out pastel mint!)
    const bronzeGreen = vec3(0.056, 0.088, 0.044); // RAL 6031 Bronzegrün
    const leatherBrown = vec3(0.114, 0.058, 0.028); // RAL 8027 Lederbraun
    const tarBlack = vec3(0.015, 0.018, 0.02); // RAL 9021 Teerschwarz

    const brownMask = smoothstep(float(0.01), float(0.085), nBrown);
    const blackMask = smoothstep(float(0.11), float(0.19), nBlack);

    let armorCol = mix(bronzeGreen, leatherBrown, brownMask);
    armorCol = mix(armorCol, tarBlack, blackMask);
    armorCol = armorCol.mul(mix(float(0.88), float(1.12), rhaGrain));

    // Exposed bare rolled-steel metallic edge wear & chipped paint tightly along beveled armor edges (`aWear`)!
    const edgeWear = clamp(
      smoothstep(float(0.46), float(0.86), bakedWear)
        .mul(mix(float(0.45), float(1.0), smoothstep(float(0.44), float(0.8), scratchNoise)))
        .mul(isBarrel ? 0.38 : 0.62),
      float(0),
      float(0.68),
    );
    const bareSteel = vec3(0.28, 0.31, 0.35);
    armorCol = mix(armorCol, bareSteel, edgeWear);

    // Baked 32-ray Blender AO cavity darkening + lower hull/skirt mud splatter + rear MTU engine-deck oil/soot streaks!
    const aoDark = mix(float(0.28), float(1.08), ao);
    const dustNoise = mx_fractal_noise_float(wp.mul(3.4), 3, 2.1, 0.5).mul(0.5).add(0.5);
    const splatterNoise = mx_fractal_noise_float(wp.mul(11.5), 3, 2.2, 0.54).mul(0.5).add(0.5);
    const mudSplatter = isBarrel
      ? float(0.0)
      : smoothstep(float(0.76), float(0.12), wp.y).mul(
          mix(float(0.24), float(0.72), dustNoise.mul(0.55).add(splatterNoise.mul(0.45))),
        );
    const oilStreakNoise = mx_fractal_noise_float(
      vec3(lp.x.mul(14.0), lp.y.mul(4.5), lp.z.mul(3.2)),
      3,
      2.1,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const engineSoot = isBarrel
      ? float(0.0)
      : smoothstep(float(-0.75), float(-2.35), lp.z)
          .mul(smoothstep(float(0.25), float(0.85), nw.y))
          .mul(mix(float(0.35), float(0.82), oilStreakNoise));

    let col = armorCol.mul(aoDark);
    col = mix(col, vec3(0.115, 0.096, 0.078), mudSplatter.mul(0.78));
    col = mix(col, vec3(0.022, 0.024, 0.026), engineSoot);

    // Propellant carbon & heat-soot streaking near the final 42cm of the 120mm L/55A1 muzzle!
    if (isBarrel) {
      const muzzleSoot = smoothstep(float(3.15), float(3.74), lp.z)
        .mul(mix(float(0.65), float(1.0), oilStreakNoise))
        .mul(0.72);
      col = mix(col, vec3(0.026, 0.028, 0.032), muzzleSoot);
    }

    // Dynamic firelight, blinding 120mm muzzle flash & nearby bomb detonation grazing illumination!
    const drumCatch = exp(length(wp.sub(uFirePos)).mul(-0.44))
      .mul(uFireStrength)
      .mul(0.16);
    const muzzleCatch = exp(length(wp.sub(uMuzzlePos)).mul(-0.26))
      .mul(uMuzzleFlash)
      .mul(0.42);
    const explCatch = exp(length(wp.sub(uExplPos)).mul(-0.46))
      .mul(uExplFlash)
      .mul(0.36);
    col = col
      .add(vec3(1.0, 0.44, 0.12).mul(drumCatch))
      .add(vec3(1.0, 0.76, 0.38).mul(muzzleCatch))
      .add(vec3(1.0, 0.48, 0.14).mul(explCatch));

    const topDamp = smoothstep(float(0.45), float(0.94), nw.y);
    mat.colorNode = col;
    mat.metalnessNode = mix(float(isBarrel ? 0.3 : 0.18), float(0.78), edgeWear);
    mat.roughnessNode = clamp(
      mix(float(isBarrel ? 0.58 : 0.72), float(0.5), topDamp.mul(0.48))
        .sub(edgeWear.mul(0.34))
        .sub(engineSoot.mul(0.18))
        .add(rhaGrain.sub(0.5).mul(0.08))
        .add(mudSplatter.mul(0.24)),
      float(0.26),
      float(0.94),
    );
    mat.normalNode = proceduralBumpNormal(
      rhaGrain.mul(0.78).add(scratchNoise.mul(0.22)),
      isBarrel ? 0.0022 : 0.0028,
    );
    return mat;
  };

  const tankArmorMat = createLeopardArmorNodeMaterial(false);
  const tankGunMat = createLeopardArmorNodeMaterial(true);

  // Dark gunmetal steel / rubber / exhaust louvers / smoke launchers / MG3 material (with baked Vertex AO!)
  const tankDarkMetalMat = disposables.track(
    new THREE.MeshStandardMaterial({
      map: rustedSteelPBR.map,
      normalMap: rustedSteelPBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: '#343a40',
      roughness: 0.44,
      metalness: 0.72,
      vertexColors: true,
    }),
  );

  // Heavy Diehl 570FT Rubber-Pad Steel Tracks material (mud-dusted treads with steel end-connectors!)
  const tankTrackMat = disposables.track(
    new THREE.MeshStandardMaterial({
      map: rustedSteelPBR.map,
      normalMap: rustedSteelPBR.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      color: '#3a3733',
      roughness: 0.76,
      metalness: 0.42,
      vertexColors: true,
    }),
  );

  // Roadwheel rubber & NATO steel hub material (clearly readable beneath the armored skirts!)
  const tankWheelMat = disposables.track(
    new THREE.MeshStandardMaterial({
      map: natoArmorPBR.map,
      normalMap: natoArmorPBR.normalMap,
      color: '#50584a',
      roughness: 0.6,
      metalness: 0.34,
      vertexColors: true,
    }),
  );

  const tankRoot = new THREE.Group();
  tankRoot.name = 'Leopard2A7V_Root';
  // Seated 1.5cm into muddy roadbed so articulated Diehl 570FT track pads press solidly into asphalt (ZERO floating!)
  tankRoot.position.set(-0.35, sampleStreetHeight(-0.35, 0.05) - 0.015, 0.05);
  tankRoot.rotation.y = 0.58; // Heroic combat diagonal facing front-right across intersection!
  scene.add(tankRoot);

  // Torsion-bar suspension pivot group (rocks naturally when firing 120mm gun or taking heavy AP ricochet!)
  const hullSuspGroup = new THREE.Group();
  hullSuspGroup.name = 'HullGroup';
  tankRoot.add(hullSuspGroup);

  const hullGeo = extractGlbGeometry(loadedGlb, 'LeopardHullArmor');
  const hullDarkGeo = extractGlbGeometry(loadedGlb, 'LeopardHullDark');
  const hullMesh = new THREE.Mesh(hullGeo, tankArmorMat);
  hullMesh.name = 'Leopard_HullArmor';
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullSuspGroup.add(hullMesh);

  const hullDarkMesh = new THREE.Mesh(hullDarkGeo, tankDarkMetalMat);
  hullDarkMesh.castShadow = true;
  hullDarkMesh.receiveShadow = true;
  hullSuspGroup.add(hullDarkMesh);

  // Subtle amber combat blackout marker headlights on front glacis corners!
  const markerGlowMat = disposables.track(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.35, 0.42) }),
  );
  const markerGeo = disposables.track(new THREE.SphereGeometry(0.038, 8, 8));
  for (const sx of [-1.06, 1.06]) {
    const hl = new THREE.Mesh(markerGeo, markerGlowMat);
    hl.position.set(sx, 0.89, 2.43);
    hullSuspGroup.add(hl);
  }

  // Complete L+R Running Gear compiled directly in Blender 5.3 GLB (continuous Diehl tracks, 14 bolted roadwheels, 2 sprockets!)
  const tracksMesh = new THREE.Mesh(extractGlbGeometry(loadedGlb, 'LeopardTracks'), tankTrackMat);
  tracksMesh.castShadow = true;
  tracksMesh.receiveShadow = true;
  tankRoot.add(tracksMesh);

  const wheelsMesh = new THREE.Mesh(
    extractGlbGeometry(loadedGlb, 'LeopardRoadwheels'),
    tankWheelMat,
  );
  wheelsMesh.castShadow = true;
  wheelsMesh.receiveShadow = true;
  tankRoot.add(wheelsMesh);

  const sprocketsMesh = new THREE.Mesh(
    extractGlbGeometry(loadedGlb, 'LeopardSprockets'),
    tankDarkMetalMat,
  );
  sprocketsMesh.castShadow = true;
  tankRoot.add(sprocketsMesh);

  // Articulated 360° Turret Ring Group (matches Blender `TurretPivot` at Three.js (0, 1.02, 0.16)!)
  const turretPivot = new THREE.Group();
  turretPivot.name = 'TurretPivot';
  turretPivot.position.set(0, 1.02, 0.16);
  hullSuspGroup.add(turretPivot);

  const turretArmorGeo = extractGlbGeometry(loadedGlb, 'LeopardTurretArmor');
  const turretAccGeo = extractGlbGeometry(loadedGlb, 'LeopardTurretAcc');
  const turretArmorMesh = new THREE.Mesh(turretArmorGeo, tankArmorMat);
  turretArmorMesh.name = 'Leopard_TurretArmor';
  turretArmorMesh.castShadow = true;
  turretArmorMesh.receiveShadow = true;
  turretPivot.add(turretArmorMesh);

  const turretAccMesh = new THREE.Mesh(turretAccGeo, tankDarkMetalMat);
  turretAccMesh.castShadow = true;
  turretAccMesh.receiveShadow = true;
  turretPivot.add(turretAccMesh);

  // Articulated Loader Roof-Mounted MG3 Pivot (`MG3Pivot` from Blender 5.3 GLB!)
  const mg3Pivot = new THREE.Group();
  mg3Pivot.name = 'MG3Pivot';
  mg3Pivot.position.set(0.54, 0.72, 0.2);
  turretPivot.add(mg3Pivot);
  const mg3Mesh = new THREE.Mesh(extractGlbGeometry(loadedGlb, 'LeopardMG3'), tankDarkMetalMat);
  mg3Mesh.castShadow = true;
  mg3Pivot.add(mg3Mesh);

  // Glowing thermal optic glass glint inside EMES-15 Gunner's Sight Doghouse!
  const opticGlassMat = disposables.track(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.28, 1.45, 0.85) }),
  );
  const emesLens = new THREE.Mesh(
    disposables.track(new THREE.PlaneGeometry(0.18, 0.085)),
    opticGlassMat,
  );
  // Blender starboard (+0.48, +1.12, +0.69) -> Three.js (-0.48, +0.69, +1.12)
  emesLens.position.set(-0.48, 0.69, 1.122);
  turretPivot.add(emesLens);

  // Crisp Crimson EMES-15 Laser Rangefinder Pulse Beam — unit-length along +Z, raycast-clamped onto real physical surfaces!
  const laserMat = disposables.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(4.8, 0.24, 0.16),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const laserGeo = disposables.track(new THREE.CylinderGeometry(0.006, 0.01, 1.0, 8));
  laserGeo.rotateX(Math.PI / 2);
  laserGeo.translate(0, 0, 0.5);
  const laserBeam = new THREE.Mesh(laserGeo, laserMat);
  laserBeam.position.set(-0.48, 0.69, 1.125);
  laserBeam.visible = false;
  laserBeam.renderOrder = 14;
  turretPivot.add(laserBeam);

  // Tiny crisp emissive laser impact dot terminating cleanly on real diorama target surfaces!
  const laserDotMat = disposables.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(6.8, 0.42, 0.22),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const laserDot = new THREE.Mesh(
    disposables.track(new THREE.SphereGeometry(0.036, 12, 10)),
    laserDotMat,
  );
  laserDot.visible = false;
  laserDot.renderOrder = 15;
  scene.add(laserDot);

  // Independent 360° Rotating Commander PERI R17A3 Panoramic Sight (`PeriSightPivot`)!
  const periPivot = new THREE.Group();
  periPivot.name = 'PeriSightPivot';
  periPivot.position.set(-0.42, 0.72, -0.18);
  turretPivot.add(periPivot);
  const periMesh = new THREE.Mesh(extractGlbGeometry(loadedGlb, 'LeopardPeriSight'), tankArmorMat);
  periMesh.castShadow = true;
  periPivot.add(periMesh);
  const periLens = new THREE.Mesh(
    disposables.track(new THREE.PlaneGeometry(0.1, 0.065)),
    opticGlassMat,
  );
  periLens.position.set(0, 0.23, 0.155);
  periPivot.add(periLens);

  // Articulated Rheinmetall 120mm L/55 Smoothbore Main Cannon (`GunBarrelPivot` — Elevation + Hydraulic Recoil!)
  const gunElevPivot = new THREE.Group();
  gunElevPivot.name = 'GunBarrelPivot';
  gunElevPivot.position.set(0, 0.39, 0.96);
  turretPivot.add(gunElevPivot);

  const gunRecoilGroup = new THREE.Group();
  gunElevPivot.add(gunRecoilGroup);

  const gunMesh = new THREE.Mesh(extractGlbGeometry(loadedGlb, 'LeopardGunBarrel'), tankGunMat);
  gunMesh.name = 'Leopard_120mm_L55';
  gunMesh.castShadow = true;
  gunMesh.receiveShadow = true;
  gunRecoilGroup.add(gunMesh);

  // Exact muzzle tip anchor for fireball, flash light, supersonic projectile & smoke puffs
  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0, 3.78);
  gunRecoilGroup.add(muzzleAnchor);

  // =========================================================================
  // 6. WAR-TORN EUROPEAN URBAN RUIN, POLY HAVEN BARRICADES, BURNING DRUM & STREETLAMP
  // =========================================================================
  // 6a. Battle-Damaged European Corner Building Ruin — 100% World-Space Triplanar TSL (ZERO UV stretch / bacon stripes!)
  const ruinMasonryMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({
      metalness: 0.03,
    }),
  );
  {
    const wp = positionWorld;
    const nw = normalWorld;
    const ao = attribute('aAo', 'float');
    const wear = attribute('aWear', 'float');

    // Triplanar blend weights from world normal
    const triW = abs(nw);
    const triSum = triW.x.add(triW.y).add(triW.z).add(0.0001);
    const wx = triW.x.div(triSum);
    const wy = triW.y.div(triSum);
    const wz = triW.z.div(triSum);

    // High-definition triplanar pure European red-brick masonry (1024px) & poured concrete plaster (zero UV stretch!)
    const masX = texture(masonryPBR.map, vec2(wp.z, wp.y).mul(0.56)).rgb;
    const masY = texture(concretePBR.map, vec2(wp.x, wp.z).mul(0.75)).rgb;
    const masZ = texture(masonryPBR.map, vec2(wp.x, wp.y).mul(0.56)).rgb;
    const masTri = masX.mul(wx).add(masY.mul(wy)).add(masZ.mul(wz));

    const concX = texture(concretePBR.map, vec2(wp.z, wp.y).mul(0.72)).rgb;
    const concZ = texture(concretePBR.map, vec2(wp.x, wp.y).mul(0.72)).rgb;
    const concTri = concX.mul(wx).add(masY.mul(wy)).add(concZ.mul(wz));

    const fineGrit = mx_fractal_noise_float(wp.mul(14.5), 3, 2.2, 0.56).mul(0.5).add(0.5);
    const medGrit = mx_fractal_noise_float(wp.mul(4.8), 3, 2.1, 0.52).mul(0.5).add(0.5);
    const macroPatch = mx_fractal_noise_float(wp.mul(0.72).add(vec3(1.3, 0.5, -2.1)), 3, 2.05, 0.5)
      .mul(0.5)
      .add(0.5);
    const rainStreaks = mx_fractal_noise_float(
      vec3(wp.x.mul(5.2), wp.y.mul(0.65), wp.z.mul(5.2)),
      3,
      2.05,
      0.52,
    )
      .mul(0.5)
      .add(0.5);

    // Analytical staggered running-bond brick courses & recessed mortar joints matching `masonryPBR` scale!
    const courseCoordY = wp.y.mul(17.92);
    const courseRow = floor(courseCoordY);
    const courseFracY = fract(courseCoordY);
    const horizCoord = wp.x.mul(wz).add(wp.z.mul(wx));
    const headCoord = horizCoord.mul(6.82).add(courseRow.mul(0.5));
    const headFrac = fract(headCoord);
    const bedMortar = float(1.0).sub(
      smoothstep(float(0.06), float(0.16), min(courseFracY, float(1.0).sub(courseFracY))),
    );
    const headMortar = float(1.0).sub(
      smoothstep(float(0.04), float(0.11), min(headFrac, float(1.0).sub(headFrac))),
    );
    const mortarRecess = clamp(bedMortar.add(headMortar.mul(0.85)), float(0), float(1)).mul(
      float(1.0).sub(wy),
    );

    // Sharp jagged chipped stucco plaster shell over exposed weathered red-brick core (NOT blurry smudges!)
    // Broken edges (high `wear`) and blast-damaged zones shed plaster cleanly, revealing bricks underneath!
    const plasterField = macroPatch
      .add(medGrit.sub(0.5).mul(0.28))
      .sub(smoothstep(float(0.38), float(0.8), wear).mul(0.32));
    const plasterMask = smoothstep(float(0.52), float(0.57), plasterField).mul(
      float(1.0).sub(wy.mul(0.82)),
    );
    const plasterEdgeLip = smoothstep(float(0.49), float(0.54), plasterField)
      .mul(float(1.0).sub(plasterMask))
      .mul(float(1.0).sub(wy));
    const exposedBrickMask = float(1.0)
      .sub(plasterMask)
      .mul(float(1.0).sub(wy.mul(0.92)));

    // Grounded weathered European brick & cracked lime-stucco plaster (kept deeper than Leopard hero for clear focal separation!)
    const brickCol = masTri
      .mul(vec3(0.66, 0.54, 0.48))
      .mul(mix(float(0.72), float(1.14), fineGrit))
      .mul(float(1.0).sub(mortarRecess.mul(0.42)));
    const plasterConcrete = concTri
      .mul(vec3(0.44, 0.44, 0.46))
      .mul(mix(float(0.76), float(1.14), fineGrit.mul(0.6).add(medGrit.mul(0.4))))
      .mul(mix(float(0.74), float(1.06), rainStreaks));
    const brokenSlabConcrete = concTri
      .mul(vec3(0.42, 0.43, 0.45))
      .mul(mix(float(0.78), float(1.14), fineGrit));

    let col = mix(brickCol, plasterConcrete, plasterMask);
    // Exposed pale sandy-lime undercoat rim right where stucco chipped off the brick wall
    col = mix(col, vec3(0.54, 0.51, 0.46), plasterEdgeLip.mul(0.75));
    // Horizontal concrete floor slabs & broken coping read distinctly from vertical brick walls
    col = mix(col, brokenSlabConcrete, smoothstep(float(0.62), float(0.88), wy));

    // Damp rising foundation grime, rainwater streaks, dark fire soot & deep 32-ray baked AO cavities
    const baseDamp = smoothstep(float(1.25), float(0.08), wp.y).mul(0.44);
    const fireSoot = exp(length(wp.sub(uRuinFirePos)).mul(-0.62)).mul(0.4);
    const rainDark = smoothstep(float(0.55), float(0.2), rainStreaks).mul(0.24);
    col = col
      .mul(mix(float(0.26), float(1.08), ao))
      .mul(float(1.0).sub(clamp(baseDamp.add(fireSoot).add(rainDark), float(0), float(0.6))));

    // Restrained warm hearth, muzzle flash & blast bounce (preserves crisp brick/plaster texture contrast!)
    const ruinGlow = exp(length(wp.sub(uRuinFirePos)).mul(-0.58)).mul(uFireStrength);
    const muzzleBounce = exp(length(wp.sub(uMuzzlePos)).mul(-0.28)).mul(uMuzzleFlash);
    const explBounce = exp(length(wp.sub(uExplPos)).mul(-0.48)).mul(uExplFlash);
    col = col
      .add(vec3(1.0, 0.4, 0.1).mul(ruinGlow.mul(0.11)))
      .add(vec3(1.0, 0.72, 0.34).mul(muzzleBounce.mul(0.24)))
      .add(vec3(1.0, 0.46, 0.12).mul(explBounce.mul(0.2)));

    ruinMasonryMat.colorNode = col;
    ruinMasonryMat.roughnessNode = clamp(
      mix(float(0.82), float(0.97), fineGrit).add(mortarRecess.mul(0.12)).sub(baseDamp.mul(0.18)),
      float(0.68),
      float(0.98),
    );
    // Crisp stepped relief: recessed mortar joints + protruding broken stucco plaster shell + coarse clay/concrete grit!
    const wallRelief = fineGrit
      .mul(0.34)
      .add(medGrit.mul(0.18))
      .sub(mortarRecess.mul(exposedBrickMask).mul(0.68))
      .add(plasterMask.mul(0.42));
    ruinMasonryMat.normalNode = proceduralBumpNormal(wallRelief, 0.028);
  }

  const ruinGroup = new THREE.Group();
  ruinGroup.name = 'RuinedCornerBuilding';
  // Placed solidly on NW raised corner sidewalk!
  // In Blender, corner is (0,0,0), Wing A extends +X (-> -X Three), Wing B extends +Y (-> +Z Three).
  // Rotating Y by -Math.PI/2 makes Wing A go +Z and Wing B go +X from the back-left (-5.85, -5.65) corner!
  ruinGroup.position.set(-5.85, SIDEWALK_Y - 0.02, -5.65);
  ruinGroup.rotation.y = Math.PI / 2;
  const ruinWallMesh = new THREE.Mesh(
    extractGlbGeometry(loadedGlb, 'RuinedBuildingWall'),
    ruinMasonryMat,
  );
  ruinWallMesh.castShadow = true;
  ruinWallMesh.receiveShadow = true;
  ruinGroup.add(ruinWallMesh);

  const ruinRebarMesh = new THREE.Mesh(
    extractGlbGeometry(loadedGlb, 'RuinedBuildingRebar'),
    rustedSteelMat,
  );
  ruinRebarMesh.castShadow = true;
  ruinGroup.add(ruinRebarMesh);
  scene.add(ruinGroup);

  // Realistic Dark Carbonized Charred Wood & Glowing Ember Cracks Hearth (ZERO flat white-orange pancake!)
  const emberBedMat = disposables.track(
    new THREE.MeshStandardNodeMaterial({
      roughness: 0.94,
      metalness: 0.04,
    }),
  );
  {
    const wp = positionWorld;
    const crackField = abs(
      mx_fractal_noise_float(vec3(wp.x.mul(9.5), wp.y.mul(8.0), wp.z.mul(9.5)), 3, 2.2, 0.55),
    );
    const emberCrevice = smoothstep(float(0.14), float(0.02), crackField);
    const pulse = sin(uTime.mul(4.8).add(wp.x.mul(7.0)))
      .mul(cos(uTime.mul(3.6).sub(wp.z.mul(6.5))))
      .mul(0.35)
      .add(0.65);
    const charBlack = vec3(0.032, 0.028, 0.026);
    const hotCrack = vec3(3.2, 0.65, 0.08).mul(emberCrevice).mul(pulse).mul(uFireStrength);
    emberBedMat.colorNode = charBlack;
    emberBedMat.emissiveNode = hotCrack;
  }
  const charredLogGeo = disposables.track(new THREE.CylinderGeometry(0.055, 0.068, 0.68, 12));
  const ruinHearthGrp = new THREE.Group();
  ruinHearthGrp.position.set(-3.45, SIDEWALK_Y + 0.04, -3.25);
  for (let li = 0; li < 6; li++) {
    const ang = (li / 6) * Math.PI * 2 + 0.3;
    const log = new THREE.Mesh(charredLogGeo, emberBedMat);
    log.position.set(Math.cos(ang) * 0.16, 0.06 + (li % 2) * 0.05, Math.sin(ang) * 0.16);
    log.rotation.set(Math.PI / 2 - 0.32 - (li % 3) * 0.1, ang, 0.25);
    log.castShadow = true;
    ruinHearthGrp.add(log);
  }
  scene.add(ruinHearthGrp);

  // 6b. REAL Poly Haven Chipped Concrete Jersey Barriers, Czech Hedgehogs, Sandbags, Crates & Rubble (from Blender GLB!)
  const jerseyGeo1 = extractGlbGeometry(loadedGlb, 'PropJerseyBarrierA');
  const jerseyGeo2 = extractGlbGeometry(loadedGlb, 'PropJerseyBarrierB');
  const hedgehogGeo = extractGlbGeometry(loadedGlb, 'PropCzechHedgehog');
  const sandbagGeo = extractGlbGeometry(loadedGlb, 'PropSandbagWall');
  const drumGeo = extractGlbGeometry(loadedGlb, 'PropBurningDrum');
  const crateGeo = extractGlbGeometry(loadedGlb, 'PropMilitaryCrate');
  const ammoGeo = extractGlbGeometry(loadedGlb, 'PropAmmoBox');
  const rubbleAGeo = extractGlbGeometry(loadedGlb, 'PropRubbleA');
  const rubbleBGeo = extractGlbGeometry(loadedGlb, 'PropRubbleB');

  const burlapMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#968870',
      vertexColors: true,
    }),
  );
  burlapPBR.applyTo(burlapMat, { normalScale: 1.48, roughness: 0.96, metalness: 0.02 });
  const crateWoodMat = disposables.track(
    new THREE.MeshStandardMaterial({
      map: burlapPBR.map,
      normalMap: burlapPBR.normalMap,
      color: '#525742',
      roughness: 0.82,
      metalness: 0.08,
      vertexColors: true,
    }),
  );
  const ammoSteelMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#3f4938',
      roughness: 0.56,
      metalness: 0.45,
      vertexColors: true,
    }),
  );
  const drumMat = disposables.track(
    new THREE.MeshStandardMaterial({
      map: rustedSteelPBR.map,
      normalMap: rustedSteelPBR.normalMap,
      color: '#543d32',
      roughness: 0.66,
      metalness: 0.54,
      vertexColors: true,
      side: THREE.DoubleSide,
    }),
  );

  const laserHitTargets: THREE.Object3D[] = [streetMesh, ruinWallMesh];
  const placeGrounded = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    z: number,
    rotY = 0,
    scale = 1,
    sink = 0.015,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, sampleStreetHeight(x, z) - sink, z);
    m.rotation.y = rotY;
    m.scale.setScalar(scale);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    laserHitTargets.push(m);
    return m;
  };

  // Chipped photogrammetry Concrete Jersey Barriers lining defensive choke points!
  placeGrounded(jerseyGeo1, concretePropMat, 3.85, 0.55, 1.28, 1.05);
  placeGrounded(jerseyGeo2, concretePropMat, 4.35, -0.95, 1.62, 1.02);
  placeGrounded(jerseyGeo2, concretePropMat, -4.15, 2.35, 0.42, 1.04);
  placeGrounded(jerseyGeo1, concretePropMat, -1.65, -4.45, 0.14, 1.0);

  // Welded Steel I-Beam Czech Hedgehog Anti-Tank Obstacles (weathered oxidized steel, NEVER pitch black!)
  placeGrounded(hedgehogGeo, hedgehogSteelMat, 3.65, 2.15, 0.45, 0.96, 0.03);
  placeGrounded(hedgehogGeo, hedgehogSteelMat, -3.95, 4.15, 1.15, 0.92, 0.03);
  placeGrounded(hedgehogGeo, hedgehogSteelMat, 1.15, -4.45, 0.82, 0.94, 0.03);

  // Organic Wrinkled Sandbag Defensive Emplacement + Military Crates & Steel Ammo Boxes!
  placeGrounded(sandbagGeo, burlapMat, -2.55, 0.65, 2.55, 1.05, 0.01);
  placeGrounded(sandbagGeo, burlapMat, 2.35, -3.55, -0.52, 0.98, 0.01);

  placeGrounded(crateGeo, crateWoodMat, -3.35, -0.35, 0.48, 1.0, 0.01);
  const crateTop = placeGrounded(ammoGeo, ammoSteelMat, -3.35, -0.35, 0.92, 1.0, 0.0);
  crateTop.position.y += 0.44;
  placeGrounded(crateGeo, crateWoodMat, 2.85, -1.65, -0.32, 0.92, 0.01);
  placeGrounded(ammoGeo, ammoSteelMat, 2.15, -1.45, 0.25, 0.98, 0.01);

  // Dedicated non-vertexColors dark cast-iron material for procedural micro-details (manholes, etc.)
  const darkMetalPlainMat = disposables.track(
    new THREE.MeshStandardMaterial({
      map: rustedSteelPBR.map,
      normalMap: rustedSteelPBR.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: '#343a40',
      roughness: 0.46,
      metalness: 0.72,
    }),
  );

  // Attach Museum-Grade Leopard 2A7V CAD Detail Kit (raycast-verified flush coordinates, ZERO black vertexColor bugs!)
  const leopardDetails = attachLeopard2A7VDetailKit(
    { tankRoot, hullSuspGroup, turretPivot, periPivot, gunElevPivot, gunRecoilGroup },
    {
      armorMat: tankArmorMat,
      gunBarrelMat: tankGunMat,
      rustedSteelPBR,
      burlapPBR,
    },
    disposables,
  );

  // Attach Urban Battlefield Micro-Detail Kit (uses ONLY non-vertexColors PBR materials so ZERO debris turns black!)
  const microDetails = buildBattlefieldMicroDetails(
    scene,
    {
      concreteMat: concreteCutMat,
      rustedSteelMat: rustedPipeMat,
      darkMetalMat: darkMetalPlainMat,
      masonryPBR,
    },
    disposables,
  );

  // Blazing Burning Oil Drum (`Barrel_01` with hollow open top!) positioned to cast dramatic firelight across Leopard 2A7V & crater puddle!
  const drumX = 2.45;
  const drumZ = -0.78;
  const drumY = sampleStreetHeight(drumX, drumZ);
  const drumMesh = placeGrounded(drumGeo, drumMat, drumX, drumZ, 0.6, 1.02, 0.01);
  // Keep hollow drum from casting a hard geometric dark circular coaster directly beneath its own internal fire PointLight!
  drumMesh.castShadow = false;

  // Crossed charred wood logs with glowing ember crevices tucked inside the open oil drum rim (ZERO flat glowing disc!)
  const drumLogGeo = disposables.track(new THREE.CylinderGeometry(0.042, 0.048, 0.44, 10));
  for (let dli = 0; dli < 4; dli++) {
    const dl = new THREE.Mesh(drumLogGeo, emberBedMat);
    dl.position.set(
      drumX + Math.cos(dli * 1.57) * 0.07,
      drumY + 0.78 + (dli % 2) * 0.04,
      drumZ + Math.sin(dli * 1.57) * 0.07,
    );
    dl.rotation.set(0.55 + dli * 0.14, dli * 1.2, 0.35);
    scene.add(dl);
  }

  // Procedural Volumetric Flickering TSL Fire Flames rising out of the Burning Oil Drum & Ruin Hearth!
  const flamePlanes: {
    mesh: THREE.Mesh;
    baseX: number;
    baseY: number;
    baseZ: number;
    phase: number;
    scale: number;
  }[] = [];
  const createFlameMat = (phaseOffset: number) => {
    const fMat = disposables.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    const vUv = uv();
    const xCentered = vUv.x.sub(0.5).mul(2.0);
    const yNorm = vUv.y;
    const t = uTime.mul(4.8).add(phaseOffset);
    const sway = sin(yNorm.mul(5.5).sub(t)).mul(0.24).mul(yNorm);
    const turb = mx_fractal_noise_float(
      vec3(vUv.x.mul(3.4).add(sway), vUv.y.mul(4.2).sub(uTime.mul(3.6)), float(phaseOffset)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);

    const taper = mix(float(0.85), float(0.08), pow(yNorm, float(0.85)));
    const shape = smoothstep(taper, float(0.0), abs(xCentered.add(sway)));
    const vertEnv = smoothstep(float(0.0), float(0.18), yNorm).mul(
      smoothstep(float(1.0), float(0.28), yNorm),
    );
    const intensity = clamp(shape.mul(vertEnv).mul(turb.mul(1.35).add(0.35)), float(0), float(1));

    const coreCol = mix(
      vec3(2.4, 0.42, 0.04),
      vec3(4.2, 2.5, 0.85),
      smoothstep(float(0.42), float(0.92), intensity.mul(float(1.0).sub(yNorm.mul(0.55)))),
    );
    fMat.colorNode = coreCol.mul(uFireStrength);
    fMat.opacityNode = intensity.mul(0.92);
    return fMat;
  };

  const flameGeo = disposables.track(new THREE.PlaneGeometry(0.62, 1.05, 1, 1));
  flameGeo.translate(0, 0.52, 0);
  // 4 crossed flame tongues inside the burning oil drum!
  for (let i = 0; i < 4; i++) {
    const fm = new THREE.Mesh(flameGeo, createFlameMat(i * 1.7 + 0.4));
    fm.position.set(drumX, drumY + 0.72, drumZ);
    fm.rotation.y = (i / 4) * Math.PI;
    fm.scale.setScalar(0.85 + (i % 2) * 0.22);
    fm.renderOrder = 12;
    scene.add(fm);
    flamePlanes.push({
      mesh: fm,
      baseX: drumX,
      baseY: drumY + 0.72,
      baseZ: drumZ,
      phase: i * 1.4,
      scale: 0.92,
    });
  }
  // 3 smaller flickering flames rising cleanly from the charred timber pile inside the ruined building corner!
  for (let i = 0; i < 3; i++) {
    const fm = new THREE.Mesh(flameGeo, createFlameMat(8.2 + i * 2.1));
    fm.position.set(-3.42, SIDEWALK_Y + 0.12, -3.22);
    fm.rotation.y = (i / 3) * Math.PI + 0.35;
    fm.scale.setScalar(0.82);
    fm.renderOrder = 12;
    scene.add(fm);
    flamePlanes.push({
      mesh: fm,
      baseX: -3.42,
      baseY: SIDEWALK_Y + 0.12,
      baseZ: -3.22,
      phase: 6 + i * 1.9,
      scale: 0.82,
    });
  }

  // Crisp Blast-Bent European Cast-Iron Sodium Streetlamp on NE Sidewalk (reads cleanly as a bent European lamp!)
  const lampX = 5.05;
  const lampZ = -2.65;
  const lampBaseY = sampleStreetHeight(lampX, lampZ) - 0.02;
  const bentLampGroup = new THREE.Group();
  bentLampGroup.name = 'BentStreetlamp';
  bentLampGroup.position.set(lampX, lampBaseY, lampZ);
  bentLampGroup.rotation.y = -2.35; // Gooseneck arm reaches cleanly out over the blasted crossroads!
  scene.add(bentLampGroup);

  const lampCastMat = disposables.track(
    new THREE.MeshStandardMaterial({
      color: '#2d333b',
      roughness: 0.48,
      metalness: 0.78,
    }),
  );
  // Octagonal cast-iron sidewalk pedestal base + tapered lower pole
  const lampPedestal = new THREE.Mesh(
    disposables.track(new THREE.CylinderGeometry(0.105, 0.155, 0.56, 8)),
    lampCastMat,
  );
  lampPedestal.position.y = 0.28;
  lampPedestal.castShadow = true;
  bentLampGroup.add(lampPedestal);

  const lampLowerPole = new THREE.Mesh(
    disposables.track(new THREE.CylinderGeometry(0.056, 0.078, 1.38, 14)),
    lampCastMat,
  );
  lampLowerPole.position.y = 1.22;
  lampLowerPole.castShadow = true;
  bentLampGroup.add(lampLowerPole);

  // Blast-kinked upper mast tilting ~17° forward toward the intersection + curved European gooseneck arm!
  const bentUpperGrp = new THREE.Group();
  bentUpperGrp.position.set(0, 1.88, 0);
  bentUpperGrp.rotation.z = -0.28;
  bentLampGroup.add(bentUpperGrp);

  const kinkCollar = new THREE.Mesh(
    disposables.track(new THREE.TorusGeometry(0.058, 0.012, 8, 16)),
    rustedPipeMat,
  );
  kinkCollar.rotation.x = Math.PI / 2;
  bentUpperGrp.add(kinkCollar);

  const gooseneckCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.0, 0),
    new THREE.Vector3(0.02, 1.25, 0),
    new THREE.Vector3(0.28, 1.82, 0),
    new THREE.Vector3(0.78, 1.98, 0),
    new THREE.Vector3(1.16, 1.88, 0),
  ]);
  const gooseneckMesh = new THREE.Mesh(
    disposables.track(new THREE.TubeGeometry(gooseneckCurve, 28, 0.04, 12, false)),
    lampCastMat,
  );
  gooseneckMesh.castShadow = true;
  bentUpperGrp.add(gooseneckMesh);

  // Hooded European Cobra-Head Luminaire Cowl + Reflective Under-Diffuser + Nestled Sodium-Vapor Bulb!
  const luminaireGrp = new THREE.Group();
  luminaireGrp.position.set(1.24, 1.84, 0);
  luminaireGrp.rotation.z = -0.14;
  bentUpperGrp.add(luminaireGrp);

  const cowlTop = new THREE.Mesh(
    disposables.track(new THREE.CylinderGeometry(0.11, 0.22, 0.14, 14)),
    lampCastMat,
  );
  cowlTop.scale.set(1.45, 0.72, 0.92);
  cowlTop.position.y = 0.04;
  cowlTop.castShadow = true;
  luminaireGrp.add(cowlTop);

  const lampBulbMat = disposables.track(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.4, 2.15, 0.52) }),
  );
  // Visible warm 2100K sodium-vapor prismatic diffuser dome nestled cleanly below the cobra-head cowl!
  const lampBulb = new THREE.Mesh(
    disposables.track(new THREE.SphereGeometry(0.088, 16, 12)),
    lampBulbMat,
  );
  lampBulb.scale.set(1.52, 0.72, 0.94);
  lampBulb.position.set(0.02, -0.048, 0);
  luminaireGrp.add(lampBulb);

  // Subtle warm atmospheric glare halo right around the sodium diffuser lens (readable from all isometric angles!)
  const uLampHaloIntensity = uniform(0.88);
  const lampHaloMat = disposables.track(
    new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  {
    const d = length(uv().sub(0.5)).mul(2.0);
    const radialClip = smoothstep(float(1.0), float(0.28), d);
    const core = exp(d.mul(d).mul(-6.8));
    const halo = exp(d.mul(d).mul(-2.2)).mul(0.3);
    const mask = clamp(core.add(halo), float(0), float(1)).mul(radialClip);
    lampHaloMat.colorNode = vec3(1.85, 0.96, 0.28).mul(uLampHaloIntensity);
    lampHaloMat.opacityNode = mask.mul(0.72).mul(uLampHaloIntensity);
  }
  const lampHaloSprite = new THREE.Sprite(lampHaloMat);
  lampHaloSprite.scale.set(0.95, 0.95, 1);
  lampHaloSprite.position.set(0.02, -0.075, 0);
  lampHaloSprite.renderOrder = 13;
  luminaireGrp.add(lampHaloSprite);

  bentLampGroup.updateMatrixWorld(true);
  lampBulb.getWorldPosition(streetlampLight.position);
  streetlampLight.position.y -= 0.08;
  streetlampSpot.position.copy(streetlampLight.position);
  const lampPoolTarget = new THREE.Vector3(
    streetlampLight.position.x - 1.55,
    0.0,
    streetlampLight.position.z + 1.35,
  );
  streetlampSpot.target.position.copy(lampPoolTarget);
  streetlampSpot.target.updateMatrixWorld(true);

  // Physically-bounded Dusty 2100K Sodium Volumetric Light Cone (feathered Fresnel dissolve, world-Y ground fade, subtle dusty mist!)
  const uConeIntensity = uniform(0.16);
  const coneLength = streetlampLight.position.distanceTo(lampPoolTarget) + 0.12;
  const coneGeo = disposables.track(
    new THREE.CylinderGeometry(0.12, 1.92, coneLength, 36, 1, true),
  );
  coneGeo.translate(0, -coneLength * 0.5, 0);
  const coneMat = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  {
    const vUv = uv();
    const wp = positionWorld;
    // Soft apex attachment & gentle axial dissipation toward wet asphalt
    const apexSoft = smoothstep(float(1.0), float(0.86), vUv.y);
    const axialFalloff = pow(clamp(vUv.y, float(0), float(1)), float(1.75));
    // Clean physical ground termination right above street surface (ZERO below-slab bleed!)
    const groundFade = smoothstep(float(0.04), float(0.82), wp.y);
    // Feathered high-exponent Fresnel edge dissolve so cone silhouette blends into night air seamlessly
    const viewDir = normalize(positionView.negate());
    const facing = abs(dot(normalize(normalView), viewDir));
    const edgeSoft = pow(clamp(facing, float(0), float(1)), float(2.85));
    // Subtle slow-drifting airborne dust & smoke wisps passing through the sodium shaft
    const dustNoise = mx_fractal_noise_float(
      vec3(
        wp.x.mul(1.25).add(uTime.mul(0.12)),
        wp.y.mul(0.95).sub(uTime.mul(0.16)),
        wp.z.mul(1.25),
      ),
      3,
      2.05,
      0.52,
    )
      .mul(0.5)
      .add(0.5);
    const dustMod = mix(float(0.62), float(1.32), dustNoise);
    const beamMask = clamp(
      apexSoft.mul(axialFalloff).mul(groundFade).mul(edgeSoft).mul(dustMod).mul(uConeIntensity),
      float(0),
      float(0.36),
    );
    // Warm 2100K amber sodium tint
    coneMat.colorNode = vec3(1.08, 0.54, 0.15).mul(mix(float(0.65), float(1.2), vUv.y));
    coneMat.opacityNode = beamMask;
  }
  const streetlampConeMesh = new THREE.Mesh(coneGeo, coneMat);
  streetlampConeMesh.position.copy(streetlampLight.position);
  {
    const aimDir = lampPoolTarget.clone().sub(streetlampLight.position).normalize();
    streetlampConeMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aimDir);
  }
  streetlampConeMesh.frustumCulled = false;
  streetlampConeMesh.renderOrder = 12;
  scene.add(streetlampConeMesh);

  // Volumetric Rising Smoke & Fire-Scatter Mist Cloud hovering above the burning drum & smoldering ruin!
  const fireSmokeCloud = createVolumetricMistCloud(disposables, {
    size: [5.4, 2.3, 4.8],
    layers: 12,
    color: '#232832',
    scatterColor: '#ff7d2e',
    scatterIntensity: 0.58,
    scatterOrigin: [drumX, drumY + 1.1, drumZ],
    scatterRadius: 4.5,
    opacity: 0.15,
    noiseScale: 0.82,
    drift: [0.22, 0.15, 0.08],
  });
  fireSmokeCloud.mesh.position.set(0.15, 1.85, -1.55);
  scene.add(fireSmokeCloud.mesh);

  // 10 Subtle Dark Translucent Rising Warfire Smoke Wisps over the Burning Oil Drum & Smoldering Ruin Hearth!
  interface FireSmokeWisp {
    sprite: THREE.Sprite;
    originX: number;
    originY: number;
    originZ: number;
    phase: number;
    uOp: ReturnType<typeof uniform>;
    uWarm: ReturnType<typeof uniform>;
  }
  const fireSmokeWisps: FireSmokeWisp[] = [];
  for (let i = 0; i < 10; i++) {
    const isDrumSmoke = i < 6;
    const uOp = uniform(0.2);
    const uWarm = uniform(0.3);
    const sMat = disposables.track(
      new THREE.SpriteNodeMaterial({
        transparent: true,
        depthWrite: false,
      }),
    );
    const d = length(uv().sub(0.5)).mul(2.0);
    const soft = pow(clamp(float(1.0).sub(d), float(0), float(1)), float(2.1));
    sMat.colorNode = mix(vec3(0.11, 0.12, 0.14), vec3(0.68, 0.28, 0.08), uWarm);
    sMat.opacityNode = soft.mul(uOp);
    const sp = new THREE.Sprite(sMat);
    sp.renderOrder = 10;
    scene.add(sp);
    fireSmokeWisps.push({
      sprite: sp,
      originX: isDrumSmoke ? drumX : -3.42,
      originY: isDrumSmoke ? drumY + 0.92 : SIDEWALK_Y + 0.35,
      originZ: isDrumSmoke ? drumZ : -3.22,
      phase: isDrumSmoke ? i / 6 : (i - 6) / 4,
      uOp,
      uWarm,
    });
  }

  // Fractured Poly Haven Photogrammetry Concrete/Masonry Rubble Chunks around building collapse & crater rims!
  const rubblePlacements: [number, number, number, number, boolean][] = [
    [-2.55, -2.25, 0.4, 1.12, true],
    [-1.45, -3.15, 1.8, 0.95, false],
    [-4.35, -0.95, 2.4, 1.05, true],
    [-3.75, -1.85, 0.9, 0.88, false],
    [-2.85, -4.55, 3.1, 1.08, false],
    [1.45, 3.65, 1.2, 0.72, true],
    [3.55, 3.45, 2.7, 0.84, false],
    [4.45, -3.85, 0.6, 0.96, true],
    [-2.05, 4.95, 2.1, 0.76, true],
    [2.95, 0.95, 0.2, 0.62, true],
    [-4.85, 0.85, 1.5, 0.88, false],
  ];
  for (const [rx, rz, rotY, sc, useA] of rubblePlacements) {
    placeGrounded(useA ? rubbleAGeo : rubbleBGeo, concretePropMat, rx, rz, rotY, sc, 0.04);
  }

  // =========================================================================
  // 7. DYNAMIC COMBAT VFX POOLS: TRACERS, HEAVY AP SHELLS, SPARKS, SCORCHES & MUZZLE BLAST!
  // =========================================================================
  // 7a. Pooled Glowing Tracer & Heavy AP Shell Streaks (16 simultaneous active streaks!)
  const TRACER_POOL = 16;
  const tracerCoreGeo = disposables.track(new THREE.CylinderGeometry(1, 1, 1, 8, 1, false));
  tracerCoreGeo.rotateX(Math.PI / 2); // aligned along +Z for clean lookAt(velocity)!
  const mgTracerMat = disposables.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(6.2, 2.2, 0.55),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const apShellMat = disposables.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(9.5, 4.4, 1.15),
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const mainRoundMat = disposables.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(11.0, 6.8, 2.1),
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const tracers: ActiveTracer[] = [];
  for (let i = 0; i < TRACER_POOL; i++) {
    const m = new THREE.Mesh(tracerCoreGeo, mgTracerMat);
    m.visible = false;
    m.frustumCulled = false;
    m.renderOrder = 14;
    scene.add(m);
    tracers.push({
      active: false,
      heavy: false,
      allowScorch: true,
      phase: 'incoming',
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
      hitNormal: new THREE.Vector3(0, 1, 0),
      onTurret: true,
      localHit: new THREE.Vector3(),
      localNormal: new THREE.Vector3(0, 1, 0),
      life: 0,
      maxLife: 1,
      length: 1.2,
      radius: 0.018,
      mesh: m,
    });
  }

  // 7b. 900 Razor-Sharp Velocity-Stretched Gravity-Arcing Incandescent Ricochet Spark Streaks!
  const SPARK_POOL = 900;
  const sparkGeo = disposables.track(new THREE.BoxGeometry(0.0072, 0.0072, 1.0));
  const sparkMat = disposables.track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(5.4, 2.35, 0.55),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_POOL);
  sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkInstanced.frustumCulled = false;
  sparkInstanced.renderOrder = 15;
  scene.add(sparkInstanced);

  const sparks: SparkParticle[] = [];
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < SPARK_POOL; i++) {
    sparkInstanced.setMatrixAt(i, zeroMatrix);
    sparkInstanced.setColorAt(i, new THREE.Color(1, 0.6, 0.18));
    sparks.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 0.6,
      size: 1,
      hotness: 1,
    });
  }
  sparkInstanced.instanceMatrix.needsUpdate = true;
  if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;
  let sparkCursor = 0;

  const spawnSparkShower = (
    origin: THREE.Vector3,
    normal: THREE.Vector3,
    ricochetDir: THREE.Vector3,
    count: number,
    speedScale: number,
    heavy: boolean,
  ) => {
    for (let i = 0; i < count; i++) {
      const s = sparks[sparkCursor % SPARK_POOL];
      if (!s) continue;
      sparkCursor += 1;
      s.active = true;
      s.pos.copy(origin).addScaledVector(normal, 0.03);
      // Mix reflected cone + wide hemispherical splash off the steel armor!
      const rx = (Math.random() - 0.5) * 2.0;
      const ry = Math.random() * 1.45 - 0.15;
      const rz = (Math.random() - 0.5) * 2.0;
      const bias = Math.random() < 0.55 ? 0.65 : 0.25;
      s.vel
        .set(
          ricochetDir.x * bias + normal.x * 0.55 + rx * 0.95,
          ricochetDir.y * bias + normal.y * 0.65 + ry * 0.95,
          ricochetDir.z * bias + normal.z * 0.55 + rz * 0.95,
        )
        .normalize()
        .multiplyScalar(randomRange(3.2, 11.8) * speedScale);
      s.maxLife = randomRange(heavy ? 0.48 : 0.28, heavy ? 1.18 : 0.72);
      s.life = s.maxLife;
      s.size = randomRange(heavy ? 1.15 : 0.72, heavy ? 2.15 : 1.38);
      s.hotness = randomRange(0.7, 1.35);
    }
  };

  // 7c. Pooled Dynamic Armor Impact Scars (Hot Molten Gouge -> Charred Scorched Crater -> Smooth Auto-Fade!)
  const SCORCH_POOL = 12;
  const scorchGeo = disposables.track(new THREE.PlaneGeometry(0.28, 0.28));
  const scorches: ArmorScorch[] = [];
  for (let i = 0; i < SCORCH_POOL; i++) {
    const uHeat = uniform(0.0);
    const uScarAlpha = uniform(0.0);
    const uSeed = uniform(i * 3.17 + 0.7);
    const mat = disposables.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        side: THREE.FrontSide,
      }),
    );
    const sp = uv().sub(0.5).mul(2.0);
    const r = length(sp);
    const ang = atan(sp.y, sp.x);
    const nEdge = mx_fractal_noise_float(
      vec3(sp.x.mul(4.6).add(uSeed), sp.y.mul(4.6).sub(uSeed), uSeed),
      3,
      2.15,
      0.54,
    )
      .mul(0.5)
      .add(0.5);
    const rayStreak = sin(ang.mul(8.0).add(uSeed.mul(2.1)))
      .mul(0.5)
      .add(0.5)
      .mul(sin(ang.mul(15.0).sub(uSeed)).mul(0.5).add(0.5));

    // Elongated oblique ballistic ricochet gouge trench + subtle ragged burnished steel fleck + jagged black soot halo!
    const gougeDist = length(vec2(sp.x.mul(0.64), sp.y.mul(1.52))).add(nEdge.sub(0.5).mul(0.18));
    const craterPit = smoothstep(float(0.32), float(0.06), gougeDist);
    const steelRim = smoothstep(float(0.42), float(0.24), gougeDist)
      .mul(smoothstep(float(0.14), float(0.26), gougeDist))
      .mul(smoothstep(float(0.42), float(0.76), nEdge));
    const sootRadius = r.add(nEdge.sub(0.5).mul(0.38)).sub(rayStreak.mul(0.18));
    const sootHalo = smoothstep(float(0.92), float(0.12), sootRadius).mul(
      smoothstep(float(0.98), float(0.72), r),
    );

    // Hot molten glowing crater core (white-gold -> deep cherry orange) cooling into charred blackened steel!
    const moltenCore = exp(gougeDist.mul(gougeDist).mul(-12.0));
    const moltenCol = mix(vec3(3.2, 0.54, 0.05), vec3(8.0, 4.1, 1.05), moltenCore).mul(uHeat);

    const charCol = mix(vec3(0.012, 0.013, 0.015), vec3(0.004, 0.004, 0.005), craterPit);
    const scrapedSteel = vec3(0.115, 0.125, 0.14);
    const coolScarCol = mix(charCol, scrapedSteel, steelRim.mul(0.48));

    mat.colorNode = coolScarCol.add(moltenCol);
    const scarMask = clamp(
      sootHalo.mul(0.74).add(craterPit.mul(0.94)).add(steelRim.mul(0.24)),
      float(0.0),
      float(0.94),
    );
    const heatMask = clamp(moltenCore.mul(uHeat).mul(0.9), float(0.0), float(0.95));
    mat.opacityNode = clamp(max(scarMask.mul(uScarAlpha), heatMask), float(0.0), float(0.95));

    const mesh = new THREE.Mesh(scorchGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    turretPivot.add(mesh);
    scorches.push({
      active: false,
      age: 0,
      maxLife: 8.5,
      coolDuration: 1.6,
      heavy: false,
      mesh,
      uHeat,
      uScarAlpha,
      uSeed,
    });
  }
  let scorchCursor = 0;
  const scorchTmpNorm = new THREE.Vector3();
  const scorchTmpQuat = new THREE.Quaternion();
  const scorchTmpRoll = new THREE.Quaternion();
  const scorchTmpTan = new THREE.Vector3();
  const scorchTmpLocalX = new THREE.Vector3();
  const scorchTmpLocalY = new THREE.Vector3();
  const scorchTmpNormalMat = new THREE.Matrix3();
  const scorchZAxis = new THREE.Vector3(0, 0, 1);

  const spawnArmorScorch = (
    onTurret: boolean,
    localPos: THREE.Vector3,
    localNormal: THREE.Vector3,
    heavy: boolean,
    localIncomingDir?: THREE.Vector3,
  ) => {
    const sc = scorches[scorchCursor % SCORCH_POOL];
    if (!sc) return;
    scorchCursor += 1;
    const parentObj = onTurret ? turretPivot : hullSuspGroup;
    if (sc.mesh.parent !== parentObj) {
      parentObj.add(sc.mesh);
    }
    sc.active = true;
    sc.heavy = heavy;
    sc.age = 0;
    sc.coolDuration = heavy ? 2.3 : 1.55;
    sc.maxLife = heavy ? 10.2 : 8.4;
    sc.uHeat.value = heavy ? 1.2 : 0.92;
    sc.uScarAlpha.value = 1.0;
    sc.uSeed.value = Math.random() * 24.0 + 0.5;
    sc.mesh.visible = layerState.tracers;

    scorchTmpNorm.copy(localNormal).normalize();
    sc.mesh.position.copy(localPos).addScaledVector(scorchTmpNorm, 0.008);
    // Align decal plane flush with exact parent-local armor normal (fixes world-space lookAt tilt bug!)
    scorchTmpQuat.setFromUnitVectors(scorchZAxis, scorchTmpNorm);
    // Align elongated gouge streak along tangential ricochet direction projected onto armor plane
    let rollAngle = Math.random() * Math.PI * 2;
    if (localIncomingDir) {
      scorchTmpTan
        .copy(localIncomingDir)
        .addScaledVector(scorchTmpNorm, -localIncomingDir.dot(scorchTmpNorm));
      if (scorchTmpTan.lengthSq() > 1e-4) {
        scorchTmpTan.normalize();
        scorchTmpLocalX.set(1, 0, 0).applyQuaternion(scorchTmpQuat);
        scorchTmpLocalY.set(0, 1, 0).applyQuaternion(scorchTmpQuat);
        rollAngle = Math.atan2(
          scorchTmpTan.dot(scorchTmpLocalY),
          scorchTmpTan.dot(scorchTmpLocalX),
        );
      }
    }
    scorchTmpRoll.setFromAxisAngle(scorchZAxis, rollAngle);
    sc.mesh.quaternion.copy(scorchTmpQuat).multiply(scorchTmpRoll);
    const sz = heavy ? randomRange(1.28, 1.52) : randomRange(0.72, 0.94);
    sc.mesh.scale.set(sz * 1.15, sz * 0.88, 1);
  };

  // 7d. Feathered Volumetric 120mm L/55 Fire-Lance Muzzle Blast (ZERO geometric sphere or circular ground ring!)
  const muzzleBlastGroup = new THREE.Group();
  muzzleBlastGroup.visible = false;
  muzzleAnchor.add(muzzleBlastGroup);

  const createMuzzleFlameMat = (isCore: boolean) => {
    const m = disposables.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    const vUv = uv();
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    // Soft Fresnel silhouette fade (ZERO hard oval edges!)
    const fresnelSoft = pow(abs(dot(normalWorld, viewDir)), float(isCore ? 1.55 : 2.15));
    const axial = smoothstep(float(0.0), float(0.18), vUv.y).mul(
      smoothstep(float(1.0), float(0.16), vUv.y),
    );
    const turb = mx_fractal_noise_float(
      vec3(vUv.x.mul(5.5), vUv.y.mul(4.5).sub(uTime.mul(18.0)), float(isCore ? 1.1 : 3.7)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);
    const heat = clamp(fresnelSoft.mul(axial).mul(turb.mul(0.85).add(0.45)), float(0), float(1));
    m.colorNode = isCore
      ? mix(vec3(4.8, 2.1, 0.45), vec3(9.2, 6.8, 3.2), heat)
      : mix(vec3(2.8, 0.72, 0.08), vec3(5.6, 2.4, 0.45), heat);
    m.opacityNode = heat.mul(uMuzzleBlastAlpha).mul(isCore ? 0.95 : 0.62);
    return m;
  };

  const fireballCoreMat = createMuzzleFlameMat(true);
  const fireballOuterMat = createMuzzleFlameMat(false);

  // Supersonic 120mm Mach-diamond axial fire-lance + ragged volumetric outer blast plume + radial cross-vents!
  const jetConeGeo = disposables.track(new THREE.ConeGeometry(0.36, 2.95, 20, 6, true));
  jetConeGeo.rotateX(Math.PI / 2);
  jetConeGeo.translate(0, 0, 1.42);
  const jetConeMesh = new THREE.Mesh(jetConeGeo, fireballCoreMat);
  jetConeMesh.renderOrder = 13;
  muzzleBlastGroup.add(jetConeMesh);

  const outerSheathGeo = disposables.track(new THREE.ConeGeometry(0.72, 3.5, 20, 6, true));
  outerSheathGeo.rotateX(Math.PI / 2);
  outerSheathGeo.translate(0, 0, 1.65);
  const outerSheathMesh = new THREE.Mesh(outerSheathGeo, fireballOuterMat);
  outerSheathMesh.renderOrder = 13;
  muzzleBlastGroup.add(outerSheathMesh);

  // Asymmetric turbulent radial cross-blast flame petals erupting sideways & diagonally at bore crown (ZERO sphere!)
  const baffleGeo = disposables.track(new THREE.PlaneGeometry(1.85, 0.68, 1, 1));
  for (let bi = 0; bi < 6; bi++) {
    const fin = new THREE.Mesh(baffleGeo, bi < 2 ? fireballCoreMat : fireballOuterMat);
    fin.position.set(0, 0, 0.24 + (bi % 2) * 0.14);
    fin.rotation.z = bi * (Math.PI / 3) + 0.18;
    fin.rotation.y = (bi % 2 === 0 ? 1 : -1) * 0.22;
    fin.renderOrder = 13;
    muzzleBlastGroup.add(fin);
  }

  // 7e. Pool of 104 Domain-Warped Torn-Silhouette Volumetric Military Fireball, Soot Smoke & Directional Ground Dust Plumes!
  //     (ZERO geometric spheres, bubbles, or circular ground rings — authentic HE blackbody fire core + dark soot rim!)
  const SMOKE_PUFF_COUNT = 104;
  const smokePuffs: MuzzleSmokePuff[] = [];
  for (let i = 0; i < SMOKE_PUFF_COUNT; i++) {
    const uOp = uniform(0.0);
    const uWarm = uniform(0.0);
    const uDust = uniform(0.0);
    const smMat = disposables.track(
      new THREE.SpriteNodeMaterial({
        transparent: true,
        depthWrite: false,
      }),
    );
    const spUv = uv();
    const seedF = float(i * 1.73 + 0.37);
    // Domain-warp sprite UVs with multi-octave FBM so EVERY puff has an organic, torn, cauliflower cloud edge!
    const warpX = mx_fractal_noise_float(
      vec3(spUv.x.mul(3.4).add(seedF), spUv.y.mul(3.4), uTime.mul(1.25).add(seedF)),
      3,
      2.15,
      0.55,
    );
    const warpY = mx_fractal_noise_float(
      vec3(spUv.x.mul(3.4), spUv.y.mul(3.4).sub(seedF), uTime.mul(1.15).sub(seedF)),
      3,
      2.15,
      0.55,
    );
    const pCentered = spUv.sub(0.5).mul(2.0).add(vec2(warpX, warpY).mul(0.36));
    const dWarp = length(pCentered);
    const billow = mx_fractal_noise_float(
      vec3(
        spUv.x.mul(5.8).add(warpX.mul(1.2)),
        spUv.y.mul(5.8).add(warpY.mul(1.2)),
        uTime.mul(1.6).add(seedF),
      ),
      3,
      2.1,
      0.55,
    )
      .mul(0.5)
      .add(0.5);

    const raggedEdge = smoothstep(float(1.04), float(0.18), dWarp.add(billow.sub(0.5).mul(0.46)));
    const density = clamp(
      pow(raggedEdge, float(1.25)).mul(billow.mul(0.65).add(0.55)),
      float(0),
      float(1),
    );

    // Real-world HE detonation shading: incandescent white-orange fire core burning INSIDE dark carbon soot rim!
    const coreMask = smoothstep(float(0.78), float(0.14), dWarp).mul(billow.mul(0.55).add(0.55));
    const localHeat = clamp(uWarm.mul(coreMask.mul(1.28).add(0.12)), float(0), float(1));

    const sootCol = mix(vec3(0.055, 0.058, 0.066), vec3(0.14, 0.145, 0.16), billow);
    const dustCol = mix(vec3(0.24, 0.22, 0.19), vec3(0.46, 0.41, 0.35), billow);
    const baseCloud = mix(sootCol, dustCol, uDust);

    const deepFlame = vec3(3.4, 0.72, 0.08);
    const brightFire = vec3(6.8, 2.95, 0.55);
    const whiteCore = vec3(10.2, 7.2, 2.8);

    const fireCol = mix(
      mix(baseCloud, deepFlame, smoothstep(float(0.14), float(0.48), localHeat)),
      mix(brightFire, whiteCore, smoothstep(float(0.74), float(0.98), localHeat)),
      smoothstep(float(0.44), float(0.84), localHeat),
    );
    smMat.colorNode = fireCol;
    smMat.opacityNode = clamp(density.mul(uOp), float(0), float(0.96));

    const sp = new THREE.Sprite(smMat);
    sp.visible = false;
    sp.renderOrder = 11;
    scene.add(sp);
    smokePuffs.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 1.8,
      baseScale: 0.7,
      growRate: 2.6,
      riseRate: 0.52,
      peakOpacity: 0.72,
      initWarmth: 0.8,
      coolRate: 2.4,
      sprite: sp,
      uOpacity: uOp,
      uWarmth: uWarm,
      uDustMix: uDust,
    });
  }
  let smokeCursor = 0;

  // 7f. INCOMING ARTILLERY / MORTAR BOMB EXPLOSION DEBRIS & TARGETING SYSTEM
  //     (100% non-geometric: ragged volumetric fireball billows -> thick dark soot mushroom plumes
  //      -> directional ground dust/ash jets -> 210 flying shrapnel sparks -> 36 bouncing 3D debris chunks!)

  // 40 Tumbling Bouncing 3D Angular Asphalt / Concrete / Brick Blast Debris Shards (ZERO smooth potato spheres!)
  const DEBRIS_POOL = 40;
  const debrisGeo = disposables.track(new THREE.DodecahedronGeometry(0.068, 0));
  const debrisInstanced = new THREE.InstancedMesh(debrisGeo, concreteCutMat, DEBRIS_POOL);
  debrisInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisInstanced.castShadow = true;
  debrisInstanced.frustumCulled = false;
  scene.add(debrisInstanced);

  interface FlyingDebris {
    active: boolean;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    rot: THREE.Euler;
    rotVel: THREE.Vector3;
    scale: THREE.Vector3;
    life: number;
    maxLife: number;
  }
  const debrisPool: FlyingDebris[] = [];
  for (let i = 0; i < DEBRIS_POOL; i++) {
    debrisInstanced.setMatrixAt(i, zeroMatrix);
    debrisPool.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      rotVel: new THREE.Vector3(),
      scale: new THREE.Vector3(1, 1, 1),
      life: 0,
      maxLife: 1.8,
    });
  }
  debrisInstanced.instanceMatrix.needsUpdate = true;
  let debrisCursor = 0;

  const spawnBlastDebris = (origin: THREE.Vector3, count: number, speedScale: number) => {
    for (let i = 0; i < count; i++) {
      const db = debrisPool[debrisCursor % DEBRIS_POOL];
      if (!db) continue;
      debrisCursor += 1;
      db.active = true;
      const ang = Math.random() * Math.PI * 2;
      const rad = randomRange(0.08, 0.52);
      db.pos.set(
        origin.x + Math.cos(ang) * rad,
        origin.y + randomRange(0.08, 0.25),
        origin.z + Math.sin(ang) * rad,
      );
      const horizSpd = randomRange(1.8, 6.2) * speedScale;
      db.vel.set(
        Math.cos(ang) * horizSpd,
        randomRange(4.4, 9.6) * speedScale,
        Math.sin(ang) * horizSpd,
      );
      db.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      db.rotVel.set(randomRange(-9, 9), randomRange(-9, 9), randomRange(-9, 9));
      db.scale.set(randomRange(0.55, 1.55), randomRange(0.4, 1.1), randomRange(0.55, 1.45));
      db.maxLife = randomRange(1.25, 2.35);
      db.life = db.maxLife;
    }
  };

  // Safe curated artillery impact coordinates surrounding the Leopard 2A7V (dramatic framing, zero hull clipping!)
  const ARTILLERY_ZONES: readonly [number, number][] = [
    [2.35, 2.65], // Hero foreground rainwater crater zone!
    [-2.85, 3.05], // Left-front flank crater & rubble line
    [3.65, -2.55], // Rear-right street crater beside bent streetlamp
    [3.85, 1.25], // Right flank near Jersey barriers
    [-3.65, -0.45], // Left flank near crates & ruined building edge
    [0.25, 4.25], // Front crossroads street approach
  ];

  interface IncomingBomb {
    active: boolean;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    target: THREE.Vector3;
    mesh: THREE.Mesh;
  }
  const bombShellMesh = new THREE.Mesh(tracerCoreGeo, apShellMat);
  bombShellMesh.visible = false;
  bombShellMesh.frustumCulled = false;
  scene.add(bombShellMesh);
  const activeBomb: IncomingBomb = {
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    target: new THREE.Vector3(),
    mesh: bombShellMesh,
  };

  let explosionLightTimer = 0;
  let nextArtilleryTimer = 3.2;
  let blastWind = 0;
  let camShakeAmp = 0;
  const camShakePrevOffset = new THREE.Vector3();

  // =========================================================================
  // 8. 16,384 BOUNDED WEBGPU COMPUTE FLOATING EMBERS, ASH & SMOKE!
  //    Strictly faded at the 12.6m × 12.2m cutaway perimeter so #000000 void stays spotless!
  // =========================================================================
  const emberPosBuffer = instancedArray(EMBER_PARTICLE_COUNT, 'vec4'); // xyz = pos, w = phase/kind (0..0.55 drum/ruin ember, 0.55..1 drifting ash)
  const emberSeedBuffer = instancedArray(EMBER_PARTICLE_COUNT, 'vec3'); // x = phase, y = speed, z = size

  const computeEmbersInit = Fn(() => {
    const pos = emberPosBuffer.element(instanceIndex);
    const seed = emberSeedBuffer.element(instanceIndex);
    const h1 = hash(instanceIndex);
    const h2 = hash(instanceIndex.add(91813));
    const h3 = hash(instanceIndex.add(213491));
    const h4 = hash(instanceIndex.add(374921));

    const isDrumEmber = h4.lessThan(float(0.32));
    const isRuinEmber = h4.greaterThanEqual(float(0.32)).and(h4.lessThan(float(0.58)));

    const spreadAngle = h1.mul(6.28318);
    const spreadRad = h2.mul(0.85);
    const drumX0 = float(drumX).add(cos(spreadAngle).mul(spreadRad));
    const drumZ0 = float(drumZ).add(sin(spreadAngle).mul(spreadRad));
    const ruinX0 = float(-3.42).add(cos(spreadAngle).mul(spreadRad.mul(1.8)));
    const ruinZ0 = float(-3.22).add(sin(spreadAngle).mul(spreadRad.mul(1.8)));

    const wideX = h1.sub(0.5).mul(11.4);
    const wideZ = h2.sub(0.5).mul(11.0);
    const y = h3.mul(5.2).add(0.15);

    const x = isDrumEmber.select(drumX0, isRuinEmber.select(ruinX0, wideX));
    const z = isDrumEmber.select(drumZ0, isRuinEmber.select(ruinZ0, wideZ));

    pos.assign(vec4(x, y, z, h4));
    seed.assign(
      vec3(h1.mul(6.28318), float(0.45).add(h2.mul(0.95)), float(0.48).add(h3.mul(0.88))),
    );
  })().compute(EMBER_PARTICLE_COUNT);

  const computeEmbersUpdate = Fn(() => {
    const pos = emberPosBuffer.element(instanceIndex);
    const seed = emberSeedBuffer.element(instanceIndex);
    const dt = uDt;
    const phase = seed.x;
    const spd = seed.y;
    const kind = pos.w;

    const isEmber = kind.lessThan(float(0.58));
    const riseVel = isEmber.select(float(0.76).mul(spd), float(0.22).mul(spd));
    // Organic wind-swept diagonal breeze drift across the urban street (not vertical glitter cones!)
    const windDriftX = float(0.74).add(pos.y.mul(0.22));
    const windDriftZ = float(0.26).sub(pos.y.mul(0.08));
    const swirlX = sin(uTime.mul(1.6).add(pos.y.mul(1.5)).add(phase))
      .mul(0.56)
      .add(windDriftX);
    const swirlZ = cos(uTime.mul(1.3).add(pos.x.mul(1.1)).add(phase.mul(1.4)))
      .mul(0.52)
      .add(windDriftZ);

    const nx = pos.x.add(swirlX.mul(dt));
    const ny = pos.y.add(riseVel.mul(dt));
    const nz = pos.z.add(swirlZ.mul(dt));

    // Wrap smoothly back to source when particle rises above cutaway airspace or drifts downwind
    const wrapped = ny.greaterThan(float(4.8)).or(abs(nx).greaterThan(float(SLAB_HALF_X - 0.3)));
    const h1 = sin(phase.mul(12.9898).add(uTime.mul(7.3)))
      .mul(0.5)
      .add(0.5);
    const h2 = cos(phase.mul(78.233).sub(uTime.mul(11.1)))
      .mul(0.5)
      .add(0.5);
    const a = h1.mul(6.28318);
    const r = h2.mul(0.38);

    const isDrum = kind.lessThan(float(0.32));
    const rx = isDrum.select(
      float(drumX).add(cos(a).mul(r)),
      isEmber.select(float(-3.42).add(cos(a).mul(r.mul(2.1))), h1.sub(0.5).mul(11.4)),
    );
    const rz = isDrum.select(
      float(drumZ).add(sin(a).mul(r)),
      isEmber.select(float(-3.22).add(sin(a).mul(r.mul(2.1))), h2.sub(0.5).mul(11.0)),
    );
    const ry = isDrum.select(float(0.86), float(0.24));

    const outX = wrapped.select(rx, nx);
    const outY = wrapped.select(ry, ny);
    const outZ = wrapped.select(rz, nz);
    pos.assign(vec4(outX, outY, outZ, kind));
  })().compute(EMBER_PARTICLE_COUNT);

  const emberMat = disposables.track(
    new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  {
    const p4 = emberPosBuffer.element(instanceIndex);
    const p = p4.xyz;
    const kind = p4.w;
    const s = emberSeedBuffer.element(instanceIndex);

    const radial = length(uv().sub(0.5)).mul(2.0);
    const disc = smoothstep(float(1.0), float(0.12), radial);
    const isEmber = kind.lessThan(float(0.58));

    // Strictly fade at outer cutaway boundary & top crown so the #000000 void stays velvet clean!
    const fadeX = smoothstep(float(SLAB_HALF_X - 0.2), float(SLAB_HALF_X - 1.9), abs(p.x));
    const fadeZ = smoothstep(float(SLAB_HALF_Z - 0.2), float(SLAB_HALF_Z - 1.9), abs(p.z));
    const fadeY = smoothstep(float(0.12), float(0.52), p.y).mul(
      smoothstep(float(5.35), float(2.85), p.y),
    );
    const camNearFade = smoothstep(float(1.6), float(4.2), length(cameraPosition.sub(p)));

    // Realistic sparse warfire embers (~70% fewer bright dots!) with orange->crimson height cooling!
    const visThresh = isEmber.select(float(0.942), float(0.948));
    const vis = smoothstep(visThresh, float(0.992), hash(instanceIndex.add(7321)));

    const heightCool = smoothstep(float(0.85), float(3.8), p.y);
    const flicker = sin(uTime.mul(8.5).add(s.x.mul(5.0)))
      .mul(0.32)
      .add(0.78);
    const hotEmber = vec3(4.2, 1.35, 0.16);
    const coolCrimson = vec3(1.85, 0.24, 0.04);
    const emberCol = mix(hotEmber, coolCrimson, heightCool).mul(flicker).mul(uFireStrength);
    const ashCol = vec3(0.32, 0.36, 0.42);

    emberMat.positionNode = p;
    emberMat.scaleNode = s.z.mul(isEmber.select(float(0.03), float(0.032)));
    emberMat.colorNode = isEmber.select(emberCol, ashCol);
    emberMat.opacityNode = disc
      .mul(fadeX)
      .mul(fadeZ)
      .mul(fadeY)
      .mul(camNearFade)
      .mul(vis)
      .mul(isEmber.select(float(0.88), float(0.24)));
  }
  const emberSprites = new THREE.Sprite(emberMat);
  emberSprites.count = EMBER_PARTICLE_COUNT;
  emberSprites.frustumCulled = false;
  emberSprites.renderOrder = 16;
  scene.add(emberSprites);

  await renderer.computeAsync(computeEmbersInit).catch(() => {
    renderer.compute(computeEmbersInit);
  });

  // =========================================================================
  // 9. TSL HDR RENDER PIPELINE WITH HIGH-THRESHOLD BLOOM!
  // =========================================================================
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, params.bloomStrength, 0.45, 1.15);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  // =========================================================================
  // 10. AUTONOMOUS TANK AI, BALLISTIC RICOCHET ENGINE & INTERACTIVE CONTROLS!
  // =========================================================================
  // Curated local hit zones on the Leopard 2A7V's sloped Arrowhead composite cheeks & front glacis!
  interface ArmorZoneSpec {
    readonly onTurret: boolean;
    readonly pos: readonly [number, number, number];
    readonly normal: readonly [number, number, number];
  }
  const ARMOR_HIT_ZONES: readonly ArmorZoneSpec[] = [
    // Right/Port Arrowhead upper sloped wedge face (prime ricochet showcase!)
    { onTurret: true, pos: [0.58, 0.48, 1.16], normal: [0.46, 0.52, 0.72] },
    { onTurret: true, pos: [0.76, 0.42, 0.94], normal: [0.64, 0.44, 0.63] },
    // Starboard Arrowhead upper sloped wedge face
    { onTurret: true, pos: [-0.58, 0.48, 1.16], normal: [-0.46, 0.52, 0.72] },
    { onTurret: true, pos: [-0.76, 0.42, 0.94], normal: [-0.64, 0.44, 0.63] },
    // Turret side appliqué composite armor modules
    { onTurret: true, pos: [1.06, 0.4, 0.15], normal: [0.96, 0.16, 0.22] },
    { onTurret: true, pos: [-1.06, 0.4, 0.15], normal: [-0.96, 0.16, 0.22] },
    // Sloped Front Upper Glacis composite plate (aligned flush with -14.8° glacis!)
    { onTurret: false, pos: [0.34, 0.92, 2.08], normal: [0.06, 0.96, 0.26] },
    { onTurret: false, pos: [-0.34, 0.92, 2.08], normal: [-0.06, 0.96, 0.26] },
    // Heavy front ballistic side skirt (Kettenblenden — exact flush surface at x = 1.356!)
    { onTurret: false, pos: [1.356, 0.64, 1.45], normal: [0.98, 0.08, 0.14] },
  ];

  // State machine for autonomous target acquisition, recoil, suspension & ricochets
  let elapsed = 0;
  let bulletTime = false;
  let bulletTimeBlend = 1.0;

  let turretYaw = -0.26; // relative to hull
  let turretTargetYaw = -0.26;
  let gunPitch = 0.04; // positive = barrel pitched upward (rotation.x = -gunPitch!)
  let gunTargetPitch = 0.04;

  let gunPhase: 'slewing' | 'locking' | 'cooldown' = 'slewing';
  let gunPhaseTimer = 1.4;
  let laserAlpha = 0;

  // Physical hydraulic barrel recoil & 65-ton torsion-bar hull rocking + bounce + shock tremor spring-damper
  let barrelRecoilZ = 0;
  let barrelRecoilVel = 0;
  let muzzleBlastTimer = 0;
  let hullPitchAngle = 0;
  let hullPitchVel = 0;
  let hullRollAngle = 0;
  let hullRollVel = 0;
  let hullBounceY = 0;
  let hullBounceVel = 0;
  let turretShockYaw = 0;
  let turretShockVel = 0;
  let particlesForcedOff = false;
  let nextAmbientRippleTimer = 1.4;
  const laserRaycaster = new THREE.Raycaster();
  const laserOriginWorld = new THREE.Vector3();
  const laserDirWorld = new THREE.Vector3();
  const laserAimWorld = new THREE.Vector3();

  // Timers for continuous incoming MG/autocannon ricochets & periodic heavy AP shell bounce!
  let nextTracerTimer = 0.35;
  let nextApRicochetTimer = 6.2;

  // Smooth camera shot transitions
  let camAnimT = 1;
  const camStartPos = new THREE.Vector3();
  const camEndPos = new THREE.Vector3();
  const camStartTarget = new THREE.Vector3();
  const camEndTarget = new THREE.Vector3();

  // Scratch vectors (zero per-frame GC churn!)
  const tmpPosA = new THREE.Vector3();
  const tmpPosB = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpRefl = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpMat4 = new THREE.Matrix4();
  const tmpScale = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);

  const allocTracer = (): ActiveTracer | null => {
    for (const t of tracers) {
      if (!t.active) return t;
    }
    return tracers[0] ?? null;
  };

  const armorSnapRaycaster = new THREE.Raycaster();

  /**
   * Launch an incoming MG/autocannon tracer or heavy APFSDS/AP tank shell that strikes the
   * Leopard 2A7V armor and physically ricochets off in a blazing shower of sparks!
   */
  const spawnIncomingRicochet = (
    heavy: boolean,
    explicitWorldHit?: THREE.Vector3,
    explicitWorldNormal?: THREE.Vector3,
    explicitOnTurret?: boolean,
    allowScorch = true,
  ) => {
    const tr = allocTracer();
    if (!tr) return;

    tankRoot.updateMatrixWorld(true);

    let onTurret = true;
    const localHit = new THREE.Vector3();
    const localNormal = new THREE.Vector3();
    const worldHit = new THREE.Vector3();
    const worldNormal = new THREE.Vector3();

    if (explicitWorldHit && explicitWorldNormal) {
      worldHit.copy(explicitWorldHit);
      worldNormal.copy(explicitWorldNormal).normalize();
      onTurret = explicitOnTurret ?? worldHit.y > 0.96;
      const parentObj = onTurret ? turretPivot : hullSuspGroup;
      localHit.copy(worldHit);
      parentObj.worldToLocal(localHit);
      const invMat = new THREE.Matrix3().getNormalMatrix(parentObj.matrixWorld).invert();
      localNormal.copy(worldNormal).applyMatrix3(invMat).normalize();
    } else {
      // Heavy AP shells always aim for the iconic sloped Arrowhead turret cheeks for max spectacle!
      const poolLen = heavy ? 4 : ARMOR_HIT_ZONES.length;
      const zone = ARMOR_HIT_ZONES[Math.floor(Math.random() * poolLen)] ?? ARMOR_HIT_ZONES[0];
      if (!zone) return;
      onTurret = zone.onTurret;
      localHit.set(
        zone.pos[0] + randomRange(-0.14, 0.14),
        zone.pos[1] + randomRange(-0.08, 0.08),
        zone.pos[2] + randomRange(-0.12, 0.12),
      );
      localNormal.set(zone.normal[0], zone.normal[1], zone.normal[2]).normalize();
      const parentObj = onTurret ? turretPivot : hullSuspGroup;
      worldHit.copy(localHit).applyMatrix4(parentObj.matrixWorld);
      worldNormal.copy(localNormal).transformDirection(parentObj.matrixWorld).normalize();

      // Raycast-snap onto the actual turret/hull armor triangle so every impact scar sits 100% razor-flush!
      const targetMesh = onTurret ? turretArmorMesh : hullMesh;
      const rayOrigin = worldHit.clone().addScaledVector(worldNormal, 0.45);
      const rayDir = worldNormal.clone().negate();
      armorSnapRaycaster.set(rayOrigin, rayDir);
      armorSnapRaycaster.far = 0.95;
      const snapHits = armorSnapRaycaster.intersectObject(targetMesh, false);
      const snap = snapHits[0];
      if (snap && snap.face) {
        worldHit.copy(snap.point);
        worldNormal.copy(snap.face.normal).transformDirection(targetMesh.matrixWorld).normalize();
        localHit.copy(worldHit);
        parentObj.worldToLocal(localHit);
        const invMat = new THREE.Matrix3().getNormalMatrix(parentObj.matrixWorld).invert();
        localNormal.copy(worldNormal).applyMatrix3(invMat).normalize();
      }
    }

    // Choose a dramatic oblique grazing incoming trajectory (~20°..42° off the armor plane!)
    const tangent = new THREE.Vector3().crossVectors(worldNormal, upAxis);
    if (tangent.lengthSq() < 0.01) tangent.set(1, 0, 0);
    tangent.normalize();
    const sideSign = Math.random() > 0.5 ? 1 : -1;
    const inFromDir = worldNormal
      .clone()
      .multiplyScalar(randomRange(0.36, 0.62))
      .addScaledVector(tangent, sideSign * randomRange(0.75, 1.05))
      .addScaledVector(upAxis, randomRange(0.02, 0.18))
      .normalize();

    const startDist = heavy ? 12.5 : 10.5;
    const speed = heavy ? 38.0 : 44.0;
    const startPos = worldHit.clone().addScaledVector(inFromDir, startDist);

    tr.active = true;
    tr.heavy = heavy;
    tr.allowScorch = allowScorch;
    tr.phase = 'incoming';
    tr.pos.copy(startPos);
    tr.targetPos.copy(worldHit);
    tr.hitNormal.copy(worldNormal);
    tr.onTurret = onTurret;
    tr.localHit.copy(localHit);
    tr.localNormal.copy(localNormal);
    tr.vel.copy(worldHit).sub(startPos).normalize().multiplyScalar(speed);
    tr.maxLife = startDist / speed + 0.04;
    tr.life = tr.maxLife;
    tr.length = heavy ? 2.45 : 1.25;
    tr.radius = heavy ? 0.036 : 0.017;
    tr.mesh.material = heavy ? apShellMat : mgTracerMat;
    tr.mesh.visible = true;
  };

  /**
   * Detonate an Incoming Artillery / Mortar Bomb around the Leopard 2A7V!
   * Authentic non-geometric real-world military HE blast: torn-silhouette incandescent fireball billows
   * cooling rapidly into thick churning black soot plumes, directional ground-skimming asphalt dust jets,
   * 210 flying hot shrapnel sparks, 36 tumbling 3D debris chunks, localized flash light, hull tremor & puddle ripples!
   */
  const detonateArtilleryBlast = (impactPos: THREE.Vector3) => {
    // 1. Dramatic Localized Explosion Firelight (keeps dark wet asphalt contrast rich across the intersection!)
    explosionLight.position.set(impactPos.x, impactPos.y + 0.95, impactPos.z);
    explosionLight.intensity = 62.0;
    explosionLightTimer = 0.58;
    uExplPos.value.copy(explosionLight.position);
    uExplFlash.value = 1.0;
    craterWater.triggerRipple(impactPos.x, impactPos.z, 1.45);
    soundscape.playEffect('artilleryThud', {
      gain: 0.78,
      pitch: randomRange(0.88, 1.12),
      pan: Math.max(-0.85, Math.min(0.85, impactPos.x / 6)),
    });

    // 2. Environmental Concussion & Tank Physical Shock Response!
    //    When a shell lands within 2-5m of the Leopard 2A7V: damped torsion-bar pitch/roll + vertical compression,
    //    turret micro-tremor, vigorous antenna whip, and fine dust & pebble shake-off around the hull/tracks!
    camShakeAmp = Math.min(0.28, camShakeAmp + 0.19);
    blastWind = Math.min(1.8, blastWind + 1.35);
    const awayX = tankRoot.position.x - impactPos.x;
    const awayZ = tankRoot.position.z - impactPos.z;
    const distToTank = Math.hypot(awayX, awayZ);
    const invD = 1 / Math.max(1.4, distToTank);
    const shockProximity = Math.max(0.25, Math.min(1.35, 4.6 / Math.max(1.8, distToTank)));
    hullPitchVel += awayZ * invD * 0.68 * shockProximity;
    hullRollVel -= awayX * invD * 0.76 * shockProximity;
    hullBounceVel -= 0.34 * shockProximity;
    turretShockVel += (awayX >= 0 ? 1 : -1) * 0.24 * shockProximity;
    leopardDetails.exciteAntennas(
      awayZ * invD * 3.4 * shockProximity,
      -awayX * invD * 3.4 * shockProximity,
    );

    // Fine chassis/skirt dust shake puffs + ground pebbles dislodged right around the Leopard's tracks!
    if (distToTank < 5.5) {
      for (let di = 0; di < 7; di++) {
        const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
        if (!puff) continue;
        smokeCursor += 1;
        puff.active = true;
        const tAng = (di / 7) * Math.PI * 2 + randomRange(-0.25, 0.25);
        const rx = tankRoot.position.x + Math.cos(tAng) * randomRange(1.15, 1.95);
        const rz = tankRoot.position.z + Math.sin(tAng) * randomRange(1.25, 2.25);
        puff.pos.set(rx, sampleStreetHeight(rx, rz) + randomRange(0.18, 0.78), rz);
        puff.vel.set(
          Math.cos(tAng) * randomRange(0.45, 1.35) + awayX * invD * 0.65,
          randomRange(0.32, 0.95),
          Math.sin(tAng) * randomRange(0.45, 1.35) + awayZ * invD * 0.65,
        );
        puff.maxLife = randomRange(0.95, 1.65);
        puff.life = puff.maxLife;
        puff.baseScale = randomRange(0.42, 0.78);
        puff.growRate = randomRange(1.6, 2.3);
        puff.riseRate = 0.26;
        puff.peakOpacity = randomRange(0.28, 0.44);
        puff.initWarmth = 0.08;
        puff.coolRate = 3.5;
        puff.uDustMix.value = 1.0;
        puff.sprite.visible = layerState.smoke && !particlesForcedOff;
        puff.sprite.position.copy(puff.pos);
      }
      spawnBlastDebris(
        new THREE.Vector3(tankRoot.position.x, tankRoot.position.y + 0.14, tankRoot.position.z),
        8,
        0.34,
      );
    }

    // 3. 210 Hot Shrapnel Sparks + 36 Tumbling Bouncing 3D Asphalt/Concrete Debris Chunks!
    spawnSparkShower(impactPos, upAxis, upAxis, 210, 1.58, true);
    spawnBlastDebris(impactPos, 36, 1.12);

    // 4. 16 Torn-Silhouette Incandescent HE Fireball Billows rapidly cooling into churning dark black soot!
    for (let i = 0; i < 16; i++) {
      const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
      if (!puff) continue;
      smokeCursor += 1;
      puff.active = true;
      const ang = Math.random() * Math.PI * 2;
      const rad = randomRange(0.04, 0.68);
      puff.pos.set(
        impactPos.x + Math.cos(ang) * rad,
        impactPos.y + randomRange(0.16, 0.92),
        impactPos.z + Math.sin(ang) * rad,
      );
      puff.vel.set(
        Math.cos(ang) * randomRange(0.45, 2.15),
        randomRange(2.4, 5.8),
        Math.sin(ang) * randomRange(0.45, 2.15),
      );
      puff.maxLife = randomRange(2.1, 3.4);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(1.05, 1.85);
      puff.growRate = randomRange(2.2, 3.2);
      puff.riseRate = randomRange(0.65, 1.15);
      puff.peakOpacity = randomRange(0.82, 0.94);
      puff.initWarmth = randomRange(0.95, 1.25);
      puff.coolRate = randomRange(2.8, 4.1);
      puff.uDustMix.value = 0.0;
      puff.sprite.visible = true;
      puff.sprite.visible = layerState.smoke;
      puff.sprite.position.copy(puff.pos);
    }

    // 5. 14 Thick Billowing Dark Charcoal Soot Plume Clouds crowning the rising explosion column!
    for (let i = 0; i < 14; i++) {
      const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
      if (!puff) continue;
      smokeCursor += 1;
      puff.active = true;
      const ang = Math.random() * Math.PI * 2;
      const rad = randomRange(0.18, 0.95);
      puff.pos.set(
        impactPos.x + Math.cos(ang) * rad,
        impactPos.y + randomRange(0.55, 1.45),
        impactPos.z + Math.sin(ang) * rad,
      );
      puff.vel.set(
        Math.cos(ang) * randomRange(0.6, 1.9),
        randomRange(1.8, 4.2),
        Math.sin(ang) * randomRange(0.6, 1.9),
      );
      puff.maxLife = randomRange(2.6, 4.1);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(1.1, 1.75);
      puff.growRate = randomRange(2.5, 3.5);
      puff.riseRate = randomRange(0.55, 0.95);
      puff.peakOpacity = randomRange(0.64, 0.82);
      puff.initWarmth = randomRange(0.22, 0.48);
      puff.coolRate = randomRange(3.2, 4.5);
      puff.uDustMix.value = 0.0;
      puff.sprite.visible = true;
      puff.sprite.visible = layerState.smoke;
      puff.sprite.position.copy(puff.pos);
    }

    // 6. 16 Asymmetric Directional Ground-Skimming Asphalt Dust & Ash Blast Jets (ZERO circular ring!)
    for (let i = 0; i < 16; i++) {
      const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
      if (!puff) continue;
      smokeCursor += 1;
      puff.active = true;
      // Irregular clustered azimuths mimicking real blast channeling around rubble & craters
      const ang = (i / 16) * Math.PI * 2 + randomRange(-0.38, 0.38);
      const speed = randomRange(2.4, 5.4);
      const rad = randomRange(0.25, 0.85);
      puff.pos.set(
        impactPos.x + Math.cos(ang) * rad,
        impactPos.y + randomRange(0.1, 0.34),
        impactPos.z + Math.sin(ang) * rad,
      );
      puff.vel.set(Math.cos(ang) * speed, randomRange(0.28, 1.05), Math.sin(ang) * speed);
      puff.maxLife = randomRange(1.25, 2.25);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(0.75, 1.38);
      puff.growRate = randomRange(2.1, 3.1);
      puff.riseRate = 0.24;
      puff.peakOpacity = randomRange(0.46, 0.64);
      puff.initWarmth = randomRange(0.18, 0.42);
      puff.coolRate = 3.8;
      puff.uDustMix.value = 1.0;
      puff.sprite.visible = true;
      puff.sprite.visible = layerState.smoke;
      puff.sprite.position.copy(puff.pos);
    }
  };

  /** Launch an incoming whistling artillery/mortar shell toward a safe zone around the tank! */
  const triggerArtilleryStrike = (explicitImpact?: THREE.Vector3) => {
    const zone = ARTILLERY_ZONES[Math.floor(Math.random() * ARTILLERY_ZONES.length)] ?? [
      2.35, 2.65,
    ];
    const tx = explicitImpact ? explicitImpact.x : zone[0] + randomRange(-0.45, 0.45);
    const tz = explicitImpact ? explicitImpact.z : zone[1] + randomRange(-0.45, 0.45);
    const ty = sampleStreetHeight(tx, tz) + 0.04;

    activeBomb.active = true;
    activeBomb.target.set(tx, ty, tz);
    // Steep descending whistling trajectory from high dark night sky (~0.32s drop!)
    activeBomb.pos.set(tx + randomRange(-4.2, 4.2), ty + 14.5, tz + randomRange(-4.2, 4.2));
    activeBomb.vel.copy(activeBomb.target).sub(activeBomb.pos).normalize().multiplyScalar(44.0);
    activeBomb.mesh.visible = layerState.tracers && !particlesForcedOff;
  };

  /**
   * Fire the Leopard 2A7V's 120mm Rh-120 L/55A1 Smoothbore Main Cannon!
   * Massive multi-stage muzzle flash, street-wide overexposure illumination, ground blast dust curtain,
   * violent recoil + suspension kickback + antenna whip + flame wind gust + camera concussion shake!
   */
  const executeMainGunFire = () => {
    tankRoot.updateMatrixWorld(true);
    muzzleAnchor.getWorldPosition(tmpPosA);
    muzzleAnchor.getWorldDirection(tmpDir);
    tmpDir.normalize();

    // 1. Violent hydraulic barrel recoil (-0.44m snap) + heavy 65-ton hull suspension kickback + whip antennas!
    barrelRecoilZ = -0.44;
    barrelRecoilVel = -1.25;
    hullPitchVel += Math.cos(turretYaw) * 0.92;
    hullRollVel += Math.sin(turretYaw) * 0.86;
    leopardDetails.exciteAntennas(Math.cos(turretYaw) * 4.4, Math.sin(turretYaw) * 4.2);

    // 2. Crisp Camera Concussion Micro-Shake + Environmental Blast Wind Gust!
    camShakeAmp = Math.min(0.28, camShakeAmp + 0.21);
    blastWind = Math.min(1.8, blastWind + 1.45);

    // 3. Blinding Multi-Stage Supersonic Fire-Lance + Full-Street Overexposure Flash Light!
    muzzleBlastTimer = 0.28;
    muzzleBlastGroup.visible = layerState.tracers && !particlesForcedOff;
    muzzleBlastGroup.rotation.z = Math.random() * Math.PI * 2;
    muzzleLight.position.copy(tmpPosA).addScaledVector(tmpDir, 0.85);
    muzzleLight.intensity = 158.0;
    uMuzzlePos.value.copy(muzzleLight.position);
    uMuzzleFlash.value = 1.0;
    uMuzzleBlastAlpha.value = 1.0;

    // 4. Deep Crater Water Overpressure Ripples + Thunderous 120mm L/55 Cannon Boom Audio!
    const shockX = tmpPosA.x + tmpDir.x * 1.45;
    const shockZ = tmpPosA.z + tmpDir.z * 1.45;
    const shockY = Math.max(0.05, sampleStreetHeight(shockX, shockZ) + 0.06);
    craterWater.triggerRipple(shockX, shockZ, 1.55);
    soundscape.playEffect('cannonBoom', {
      gain: 0.92,
      pitch: randomRange(0.94, 1.06),
      pan: Math.max(-0.6, Math.min(0.6, tmpDir.x * 0.45)),
    });

    // 5. Launch Blinding Supersonic 120mm APFSDS Dart + Separating Sabot Sparks!
    const tr = allocTracer();
    if (tr) {
      tr.active = true;
      tr.heavy = true;
      tr.phase = 'outgoing';
      tr.pos.copy(tmpPosA).addScaledVector(tmpDir, 0.55);
      tr.vel.copy(tmpDir).multiplyScalar(72.0);
      tr.life = 0.42;
      tr.maxLife = 0.42;
      tr.length = 4.2;
      tr.radius = 0.056;
      tr.mesh.material = mainRoundMat;
      tr.mesh.visible = true;
    }

    // 6. Massive Forward Muzzle Sparks + Street Debris + 40 Torn-Silhouette Propellant Smoke & Directional Dust Plumes!
    spawnSparkShower(tmpPosA, tmpDir, tmpDir, 140, 1.58, true);
    spawnBlastDebris(new THREE.Vector3(shockX, shockY, shockZ), 16, 0.68);

    // 22 turbulent forward-erupting firelit propellant smoke billows cooling into dark gunsmoke
    for (let i = 0; i < 22; i++) {
      const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
      if (!puff) continue;
      smokeCursor += 1;
      puff.active = true;
      const isCrown = i < 8;
      puff.pos
        .copy(tmpPosA)
        .addScaledVector(tmpDir, isCrown ? randomRange(0.15, 0.95) : randomRange(0.7, 2.4));
      puff.vel
        .copy(tmpDir)
        .multiplyScalar(isCrown ? randomRange(1.8, 4.6) : randomRange(3.2, 7.6))
        .add(
          new THREE.Vector3(
            randomRange(-2.4, 2.4),
            randomRange(0.25, 1.95),
            randomRange(-2.4, 2.4),
          ),
        );
      puff.maxLife = randomRange(1.55, 2.95);
      puff.life = puff.maxLife;
      puff.baseScale = isCrown ? randomRange(0.85, 1.45) : randomRange(0.78, 1.58);
      puff.growRate = randomRange(2.3, 3.2);
      puff.riseRate = 0.58;
      puff.peakOpacity = isCrown ? 0.82 : 0.64;
      puff.initWarmth = isCrown ? randomRange(0.85, 1.15) : randomRange(0.35, 0.68);
      puff.coolRate = randomRange(3.0, 4.2);
      puff.uDustMix.value = 0.0;
      puff.sprite.visible = true;
      puff.sprite.visible = layerState.smoke;
      puff.sprite.position.copy(puff.pos);
    }

    // 18 directional forward-biased ground-skimming asphalt dust & ash plumes blasted beneath the 120mm muzzle (ZERO circular ring!)
    const sideX = -tmpDir.z;
    const sideZ = tmpDir.x;
    for (let i = 0; i < 18; i++) {
      const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
      if (!puff) continue;
      smokeCursor += 1;
      puff.active = true;
      const lateral = randomRange(-1.15, 1.15);
      const fwd = randomRange(0.2, 1.65);
      puff.pos.set(
        shockX + tmpDir.x * fwd * 0.5 + sideX * lateral * 0.45,
        shockY + randomRange(0.08, 0.28),
        shockZ + tmpDir.z * fwd * 0.5 + sideZ * lateral * 0.45,
      );
      const blastSpd = randomRange(2.6, 5.8);
      puff.vel.set(
        (tmpDir.x * (0.72 + Math.random() * 0.45) + sideX * lateral * 0.92) * blastSpd,
        randomRange(0.24, 0.98),
        (tmpDir.z * (0.72 + Math.random() * 0.45) + sideZ * lateral * 0.92) * blastSpd,
      );
      puff.maxLife = randomRange(1.15, 2.15);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(0.75, 1.42);
      puff.growRate = randomRange(2.0, 2.9);
      puff.riseRate = 0.22;
      puff.peakOpacity = randomRange(0.45, 0.62);
      puff.initWarmth = randomRange(0.18, 0.45);
      puff.coolRate = 3.8;
      puff.uDustMix.value = 1.0;
      puff.sprite.visible = true;
      puff.sprite.visible = layerState.smoke;
      puff.sprite.position.copy(puff.pos);
    }
  };

  // Curated real physical threat surfaces inside the diorama (barriers, hedgehogs, sandbags, rubble)
  // so the EMES-15 laser rangefinder ALWAYS terminates cleanly onto a real physical surface with an impact dot!
  const THREAT_TARGETS_WORLD: readonly [number, number, number][] = [
    [3.85, 0.58, 0.55], // SE concrete Jersey barrier
    [4.35, 0.56, -0.95], // NE concrete Jersey barrier
    [3.65, 0.52, 2.15], // SE Czech hedgehog anti-tank obstacle
    [-4.15, 0.54, 2.35], // SW concrete Jersey barrier
    [-2.55, 0.42, 0.65], // West sandbag defensive wall
    [2.35, 0.36, -3.55], // North sandbag emplacement
    [3.55, 0.32, 3.45], // South-east fractured concrete rubble
  ];
  let lastThreatIdx = 0;

  const pickNextThreatTarget = () => {
    tankRoot.updateMatrixWorld(true);
    let idx = Math.floor(Math.random() * THREAT_TARGETS_WORLD.length);
    if (idx === lastThreatIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * 2)) % THREAT_TARGETS_WORLD.length;
    }
    lastThreatIdx = idx;
    const tgt = THREAT_TARGETS_WORLD[idx] ?? [3.85, 0.58, 0.55];
    const localTgt = new THREE.Vector3(tgt[0], tgt[1], tgt[2]);
    tankRoot.worldToLocal(localTgt);
    const dx = localTgt.x;
    const dz = localTgt.z - 0.16;
    turretTargetYaw = Math.atan2(dx, dz);
    const horiz = Math.max(1.8, Math.hypot(dx, dz));
    gunTargetPitch = Math.max(-0.14, Math.min(0.14, Math.atan2(localTgt.y - 1.41, horiz)));
    gunPhase = 'slewing';
  };

  const setShot = (shotId: number) => {
    const shot = CAMERA_SHOTS.find((s) => s.id === shotId);
    if (!shot) return;
    camStartPos.copy(camera.position);
    camEndPos.set(...shot.position);
    camStartTarget.copy(controls.target);
    camEndTarget.set(...shot.target);
    camAnimT = 0;
  };

  const fireMainGun = (targetWorld?: THREE.Vector3) => {
    if (targetWorld) {
      // Compute desired turret yaw & elevation toward clicked world point!
      const localTarget = targetWorld.clone();
      tankRoot.worldToLocal(localTarget);
      const dx = localTarget.x;
      const dz = localTarget.z - 0.16;
      turretTargetYaw = Math.atan2(dx, dz);
      const horiz = Math.max(1.5, Math.hypot(dx, dz));
      gunTargetPitch = Math.max(-0.06, Math.min(0.18, Math.atan2(localTarget.y - 1.41, horiz)));
      gunPhase = 'locking';
      gunPhaseTimer = 0.28;
    } else {
      executeMainGunFire();
      gunPhase = 'cooldown';
      gunPhaseTimer = randomRange(4.8, 6.8);
    }
  };

  const triggerApRicochet = (hitPointWorld?: THREE.Vector3, hitNormalWorld?: THREE.Vector3) => {
    spawnIncomingRicochet(true, hitPointWorld, hitNormalWorld);
  };

  const burstTimeouts = new Set<number>();
  disposables.add(() => {
    for (const id of burstTimeouts) window.clearTimeout(id);
    burstTimeouts.clear();
  });

  const triggerTracerBurst = (count = 4, hitPointWorld?: THREE.Vector3) => {
    for (let i = 0; i < count; i++) {
      const tid = window.setTimeout(() => {
        burstTimeouts.delete(tid);
        if (disposables.isDisposed) return;
        spawnIncomingRicochet(false, hitPointWorld);
      }, i * 115);
      burstTimeouts.add(tid);
    }
  };

  const toggleBulletTime = () => {
    bulletTime = !bulletTime;
  };

  const applyParticleVisibility = () => {
    const showFire = layerState.fire && !particlesForcedOff;
    const showTracers = layerState.tracers && !particlesForcedOff;
    const showSmoke = layerState.smoke && !particlesForcedOff;

    emberSprites.visible = showFire;
    for (const fp of flamePlanes) fp.mesh.visible = showFire;

    sparkInstanced.visible = showTracers;
    debrisInstanced.visible = !particlesForcedOff;
    for (const tr of tracers) {
      if (!showTracers) tr.mesh.visible = false;
    }
    for (const sc of scorches) {
      if (!showTracers) sc.mesh.visible = false;
    }
    if (!showTracers) {
      activeBomb.mesh.visible = false;
      muzzleBlastGroup.visible = false;
      laserBeam.visible = false;
      laserDot.visible = false;
    }

    fireSmokeCloud.mesh.visible = showSmoke;
    for (const sw of fireSmokeWisps) sw.sprite.visible = showSmoke;
    for (const puff of smokePuffs) {
      if (!showSmoke) puff.sprite.visible = false;
    }
  };

  const setParticlesVisible = (visible: boolean) => {
    particlesForcedOff = !visible;
    applyParticleVisibility();
  };

  // Direct-on-Canvas Interactions: Click Tank Armor -> Instant Ricochet! Click Street -> Slew & Fire!
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let downMs = 0;

  const onPointerDown = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
    downMs = performance.now();
  };

  const onPointerUp = (e: PointerEvent) => {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    const held = performance.now() - downMs;
    if (moved > 7 || held > 380) return;

    const rect = canvas.getBoundingClientRect();
    pointerNdc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointerNdc, camera);

    // 1. Check click on Leopard 2A7V armor -> instant dramatic ricochet / AP bounce!
    const tankHits = raycaster.intersectObjects([turretArmorMesh, hullMesh, gunMesh], false);
    const firstTankHit = tankHits[0];
    if (firstTankHit) {
      const worldN = firstTankHit.face
        ? firstTankHit.face.normal
            .clone()
            .transformDirection(firstTankHit.object.matrixWorld)
            .normalize()
        : new THREE.Vector3(0, 1, 0);
      const isGunBarrelHit = firstTankHit.object === gunMesh;
      spawnIncomingRicochet(
        e.shiftKey || Math.random() < 0.35,
        firstTankHit.point,
        worldN,
        firstTankHit.object !== hullMesh,
        !isGunBarrelHit,
      );
      return;
    }

    // 2. Check click on street -> command Leopard 2A7V turret to slew there and fire 120mm L/55!
    const streetHits = raycaster.intersectObject(streetMesh, false);
    const firstStreetHit = streetHits[0];
    if (firstStreetHit) {
      fireMainGun(firstStreetHit.point);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key >= '1' && e.key <= '4') {
      setShot(Number(e.key));
    } else if (e.key === 'e' || e.key === 'E') {
      fireMainGun();
    } else if (e.key === 'q' || e.key === 'Q') {
      triggerApRicochet();
    } else if (e.key === 'b' || e.key === 'B') {
      triggerArtilleryStrike();
    } else if (e.code === 'Space') {
      e.preventDefault();
      toggleBulletTime();
    }
  };

  disposables.listen(canvas, 'pointerdown', onPointerDown);
  disposables.listen(canvas, 'pointerup', onPointerUp);
  disposables.listen(window, 'keydown', onKeyDown);

  setTelemetryExtra({
    entities: EMBER_PARTICLE_COUNT + SPARK_POOL,
    entityLabel: 'embers + sparks',
  });

  // Register Studio Inspector `Show` Layer Toggles (`Fire`, `Tracers`, `Smoke`, `Craters`, `Light Cone`)
  const layerState = {
    fire: true,
    tracers: true,
    smoke: true,
    craters: true,
    lightCone: true,
  };
  if (viewportControls) {
    disposables.add(
      viewportControls.registerLayerToggles([
        {
          id: 'fire',
          label: 'Fire',
          visible: true,
          onChange: (visible) => {
            layerState.fire = visible;
            for (const fp of flamePlanes) fp.mesh.visible = visible;
            emberSprites.visible = visible;
            ruinHearthGrp.visible = visible;
            soundscape.setLayerGain('fire', visible ? 0.28 : 0.0, 0.22);
          },
        },
        {
          id: 'tracers',
          label: 'Tracers',
          visible: true,
          onChange: (visible) => {
            layerState.tracers = visible;
            sparkInstanced.visible = visible;
            for (const tr of tracers) {
              if (!visible) tr.mesh.visible = false;
            }
            for (const sc of scorches) {
              if (!visible) sc.mesh.visible = false;
            }
            if (!visible) activeBomb.mesh.visible = false;
          },
        },
        {
          id: 'smoke',
          label: 'Smoke',
          visible: true,
          onChange: (visible) => {
            layerState.smoke = visible;
            fireSmokeCloud.mesh.visible = visible;
            for (const sw of fireSmokeWisps) sw.sprite.visible = visible;
            for (const puff of smokePuffs) {
              if (!visible) puff.sprite.visible = false;
            }
          },
        },
        {
          id: 'craters',
          label: 'Craters',
          visible: true,
          onChange: (visible) => {
            layerState.craters = visible;
            craterWater.mesh.visible = visible;
          },
        },
        {
          id: 'light-cone',
          label: 'Light Cone',
          visible: true,
          onChange: (visible) => {
            layerState.lightCone = visible;
            streetlampConeMesh.visible = visible;
            lampHaloSprite.visible = visible;
          },
        },
      ]),
    );
  }

  if (!disposables.isDisposed) {
    viewportControls?.setLoadingProgress(0.86);
    await precompileSceneAsync(renderer, scene, camera, disposables);
  }
  if (!disposables.isDisposed) {
    viewportControls?.setLoadingProgress(1);
    viewportControls?.setLoadingProgress(null);
  }

  // Fire an immediate opening tracer burst on startup so the battlefield feels alive from frame 1!
  spawnIncomingRicochet(false);

  let laserRaycastCooldown = 0;
  let lastLaserDist = 0;
  const lastLaserDotPos = new THREE.Vector3();

  // =========================================================================
  // 11. MAIN REAL-TIME SIMULATION & WEBGPU RENDER LOOP
  // =========================================================================
  const update = (rawDt: number) => {
    // Smooth Bullet-Time freeze (Spacebar slows combat physics to 0.02x while orbit stays silky 60fps!)
    const targetScale = bulletTime ? 0.015 : 1.0;
    bulletTimeBlend += (targetScale - bulletTimeBlend) * Math.min(1, rawDt * 9.0);
    const dt = rawDt * bulletTimeBlend;
    elapsed += dt;

    uTime.value = elapsed;
    uDt.value = dt;
    uFireStrength.value = params.fireIntensity;
    moonLight.intensity = 2.35 * params.moonlight;
    heroTankSpot.intensity = 6.5 * Math.max(0.65, params.moonlight);
    bloomPass.strength.value = params.bloomStrength;

    // Remove previous frame's additive camera concussion offset before OrbitControls updates
    camera.position.sub(camShakePrevOffset);
    controls.target.sub(camShakePrevOffset);
    camShakePrevOffset.set(0, 0, 0);

    // Camera shot smooth cubic ease-out transition
    if (camAnimT < 1) {
      camAnimT = Math.min(1, camAnimT + rawDt * 1.55);
      const eT = 1 - (1 - camAnimT) ** 3;
      camera.position.lerpVectors(camStartPos, camEndPos, eT);
      controls.target.lerpVectors(camStartTarget, camEndTarget, eT);
    } else if (params.autoOrbit) {
      const ang = rawDt * 0.14;
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(upAxis, ang);
      camera.position.copy(controls.target).add(offset);
    }
    if (controls.target.y < 0.35) {
      controls.target.y = 0.35;
    }
    controls.update();

    // Strict per-frame camera Y floor above road/terrain height so NO drag+zoom can ever clip underground!
    const enforceCameraFloor = () => {
      const cx = Math.max(-SLAB_HALF_X, Math.min(SLAB_HALF_X, camera.position.x));
      const cz = Math.max(-SLAB_HALF_Z, Math.min(SLAB_HALF_Z, camera.position.z));
      const floorY = Math.max(0.0, sampleStreetHeight(cx, cz)) + 0.52;
      if (camera.position.y < floorY) {
        camera.position.y = floorY;
      }
    };
    enforceCameraFloor();

    // Apply crisp damped concussion micro-shake on 120mm cannon fire & nearby bomb blasts!
    if (camShakeAmp > 0.001) {
      camShakeAmp *= Math.exp(-rawDt * 8.5);
      camShakePrevOffset.set(
        Math.sin(elapsed * 58.0) * camShakeAmp,
        Math.cos(elapsed * 74.0) * camShakeAmp * 0.85,
        Math.sin(elapsed * 49.0 + 1.3) * camShakeAmp * 0.7,
      );
      camera.position.add(camShakePrevOffset);
      controls.target.add(camShakePrevOffset);
      enforceCameraFloor();
    }

    // Decay blast overpressure wind gust & update fluttering ruined-building tarp + whip antennas!
    blastWind = Math.max(0, blastWind - dt * 2.1);
    microDetails.update(elapsed, blastWind);
    leopardDetails.updateAntennas(dt, elapsed);

    // Practical Fire & Lit 2100K Amber Sodium Streetlamp + Physically-Bounded Volumetric Sodium Cone!
    const fireVisMul = layerState.fire && !particlesForcedOff ? 1.0 : 0.0;
    const f1 =
      Math.sin(elapsed * 11.3) * 0.16 +
      Math.cos(elapsed * 18.7) * 0.11 +
      Math.sin(elapsed * 5.2) * 0.09;
    drumFireLight.intensity = (10.5 + f1 * 3.4) * params.fireIntensity * fireVisMul;
    drumFireLight.position.x = drumX + Math.sin(elapsed * 9.2) * 0.05;
    drumFireLight.position.z = drumZ + Math.cos(elapsed * 7.8) * 0.05;

    const f2 = Math.sin(elapsed * 7.6 + 1.4) * 0.18 + Math.cos(elapsed * 13.1) * 0.12;
    ruinGlowLight.intensity = (4.4 + f2 * 1.8) * params.fireIntensity * fireVisMul;

    // Steady warm 2100K sodium vapor glow with subtle realistic ballast micro-hum (never dead dark!)
    const buzzGate = Math.sin(elapsed * 2.9) * Math.sin(elapsed * 19.5 + 0.8);
    const lampFlicker = buzzGate > 0.86 ? 0.68 : 0.94 + Math.sin(elapsed * 14.0) * 0.06;
    streetlampLight.intensity = 4.2 * lampFlicker;
    streetlampSpot.intensity = 28.0 * lampFlicker;
    lampBulbMat.color.setRGB(3.8 * lampFlicker, 1.85 * lampFlicker, 0.42 * lampFlicker);
    uLampHaloIntensity.value = 0.72 * lampFlicker;
    uConeIntensity.value = 0.16 * lampFlicker;

    // Periodic subtle ambient shock/raindrop ripples inside the dark rainwater craters!
    nextAmbientRippleTimer -= dt;
    if (nextAmbientRippleTimer <= 0) {
      const c = SHELL_CRATERS[Math.floor(Math.random() * SHELL_CRATERS.length)];
      if (c) {
        craterWater.triggerRipple(
          c.x + randomRange(-c.radius * 0.35, c.radius * 0.35),
          c.z + randomRange(-c.radius * 0.35, c.radius * 0.35),
          0.42,
        );
      }
      nextAmbientRippleTimer = randomRange(1.4, 2.5);
    }

    // Optical volumetric rainwater craters & rising fire-scattered smoke mist cloud!
    craterWater.update(elapsed);
    fireSmokeCloud.update(elapsed);
    const activeFlash = Math.max(uMuzzleFlash.value, uExplFlash.value);
    if (activeFlash > 0.04) {
      const flashOrigin =
        uMuzzleFlash.value >= uExplFlash.value ? uMuzzlePos.value : uExplPos.value;
      fireSmokeCloud.setScatterFlash(
        0.58 * params.fireIntensity * fireVisMul + activeFlash * 1.35,
        uMuzzleFlash.value >= uExplFlash.value ? '#ffc472' : '#ff7b2a',
        [flashOrigin.x, flashOrigin.y, flashOrigin.z],
      );
    } else {
      fireSmokeCloud.setScatterFlash(
        (0.54 + f1 * 0.18) * params.fireIntensity * fireVisMul,
        '#ff7d2e',
        [drumX, drumY + 1.1, drumZ],
      );
    }

    // Flame scale pulse + shockwave blast wind bending flames & surging smoke wisps!
    for (const fp of flamePlanes) {
      const flick = 0.88 + Math.sin(elapsed * 10.5 + fp.phase) * 0.14 + blastWind * 0.22;
      fp.mesh.scale.set(
        fp.scale * (0.94 + Math.cos(elapsed * 8.2 + fp.phase) * 0.08 + blastWind * 0.18),
        fp.scale * flick,
        1,
      );
      fp.mesh.rotation.z = Math.sin(elapsed * 9.0 + fp.phase) * 0.08 + blastWind * 0.34;
    }
    for (const sw of fireSmokeWisps) {
      const cycle = (elapsed * 0.28 + sw.phase) % 1;
      const lift = cycle * 2.85;
      const driftX = cycle * 1.25 + Math.sin(elapsed * 1.2 + sw.phase * 6.28) * 0.18;
      const driftZ = cycle * 0.42 + Math.cos(elapsed * 1.1 + sw.phase * 5.0) * 0.16;
      sw.sprite.position.set(sw.originX + driftX, sw.originY + lift, sw.originZ + driftZ);
      const sc = 0.48 + cycle * 1.45;
      sw.sprite.scale.set(sc, sc, 1);
      sw.uOp.value = Math.sin(cycle * Math.PI) * 0.26 * (1 - cycle * 0.35);
      sw.uWarm.value = Math.max(0, 1 - cycle * 2.4) * 0.52 * params.fireIntensity;
    }

    // Commander PERI R17A3 continuous 360° panoramic threat scanning + roof MG3 alert traverse!
    periPivot.rotation.y = Math.sin(elapsed * 0.72) * 1.85 + Math.cos(elapsed * 0.29) * 0.9;
    mg3Pivot.rotation.y = Math.sin(elapsed * 0.45 + 1.1) * 0.42;

    // Autonomous Leopard 2A7V Target-Acquisition & 120mm L/55 Main Gun Cycle!
    const tempo = Math.max(0.25, params.combatTempo);
    const yawDiff = normalizeAngleRad(turretTargetYaw - turretYaw);
    const maxSlew = 1.05 * dt * Math.min(1.6, 0.65 + tempo * 0.35);
    if (Math.abs(yawDiff) <= maxSlew) {
      turretYaw = turretTargetYaw;
    } else {
      turretYaw += Math.sign(yawDiff) * maxSlew;
    }
    // Physical damped turret shock tremor from nearby artillery concussions
    turretShockVel += (-42.0 * turretShockYaw - 8.5 * turretShockVel) * dt;
    turretShockYaw += turretShockVel * dt;
    turretPivot.rotation.y = turretYaw + turretShockYaw;

    const pitchDiff = gunTargetPitch - gunPitch;
    gunPitch += Math.sign(pitchDiff) * Math.min(Math.abs(pitchDiff), 0.38 * dt);
    gunElevPivot.rotation.x = -gunPitch;

    if (params.autoCombat) {
      if (gunPhase === 'slewing') {
        if (Math.abs(yawDiff) < 0.025 && Math.abs(pitchDiff) < 0.01) {
          gunPhase = 'locking';
          gunPhaseTimer = 0.52;
        }
      } else if (gunPhase === 'locking') {
        gunPhaseTimer -= dt;
        // Crisp crimson EMES-15 laser rangefinder double-pulse right before firing!
        laserAlpha = gunPhaseTimer > 0.06 ? (Math.sin(elapsed * 42.0) > -0.25 ? 0.92 : 0.25) : 0;
        if (gunPhaseTimer <= 0) {
          laserAlpha = 0;
          executeMainGunFire();
          gunPhase = 'cooldown';
          gunPhaseTimer = randomRange(4.8, 7.2) / tempo;
        }
      } else {
        gunPhaseTimer -= dt;
        if (gunPhaseTimer <= 0) {
          pickNextThreatTarget();
        }
      }
    } else if (gunPhase === 'locking') {
      // Allow manual clicked-street firing even when autoCombat is paused!
      gunPhaseTimer -= dt;
      laserAlpha = gunPhaseTimer > 0.05 ? 0.88 : 0;
      if (Math.abs(yawDiff) < 0.04 && gunPhaseTimer <= 0) {
        laserAlpha = 0;
        executeMainGunFire();
        gunPhase = 'cooldown';
        gunPhaseTimer = 2.0;
      }
    }

    // Raycast-terminate the EMES-15 laser beam cleanly on a REAL physical surface inside the diorama + impact dot!
    // Throttled to ~20Hz so high-poly Blender mesh raycasts never spike high-refresh frame pacing.
    if (laserAlpha > 0.01 && layerState.tracers && !particlesForcedOff) {
      laserBeam.rotation.x = -gunPitch;
      laserRaycastCooldown -= rawDt;
      if (laserRaycastCooldown <= 0 || lastLaserDist <= 0) {
        laserRaycastCooldown = 0.05;
        tankRoot.updateMatrixWorld(true);
        laserBeam.getWorldPosition(laserOriginWorld);
        laserAimWorld
          .set(0, 0, 1)
          .applyQuaternion(laserBeam.getWorldQuaternion(tmpQuat))
          .normalize();
        laserDirWorld.copy(laserAimWorld);
        laserRaycaster.set(laserOriginWorld, laserDirWorld);
        laserRaycaster.far = 11.5;
        const lHits = laserRaycaster.intersectObjects(laserHitTargets, false);
        const firstHit = lHits[0];
        if (firstHit && firstHit.distance > 0.35) {
          lastLaserDist = firstHit.distance;
          lastLaserDotPos.copy(firstHit.point).addScaledVector(laserDirWorld, -0.02);
        } else {
          lastLaserDist = 0;
        }
      }
      if (lastLaserDist > 0.35) {
        laserMat.opacity = laserAlpha;
        laserBeam.scale.set(1, 1, lastLaserDist);
        laserBeam.visible = true;
        laserDot.position.copy(lastLaserDotPos);
        laserDotMat.opacity = laserAlpha;
        laserDot.visible = true;
      } else {
        laserBeam.visible = false;
        laserDot.visible = false;
      }
    } else {
      laserRaycastCooldown = 0;
      lastLaserDist = 0;
      laserMat.opacity = 0;
      laserBeam.visible = false;
      laserDot.visible = false;
    }

    // Physical Hydraulic Gun Recoil Recovery (critically damped return to 0!)
    if (Math.abs(barrelRecoilZ) > 0.0005 || Math.abs(barrelRecoilVel) > 0.0005) {
      const springK = 36.0;
      const damp = 10.5;
      barrelRecoilVel += (-springK * barrelRecoilZ - damp * barrelRecoilVel) * dt;
      barrelRecoilZ = Math.max(-0.42, Math.min(0.02, barrelRecoilZ + barrelRecoilVel * dt));
      gunRecoilGroup.position.z = barrelRecoilZ;
    }

    // Physical 65-Ton Torsion-Bar Hull Suspension Rocking + Vertical Compression Bounce!
    const suspK = 22.0;
    const suspDamp = 4.8;
    hullPitchVel += (-suspK * hullPitchAngle - suspDamp * hullPitchVel) * dt;
    hullPitchAngle += hullPitchVel * dt;
    hullRollVel += (-suspK * hullRollAngle - suspDamp * hullRollVel) * dt;
    hullRollAngle += hullRollVel * dt;
    hullBounceVel += (-48.0 * hullBounceY - 8.2 * hullBounceVel) * dt;
    hullBounceY = Math.max(-0.07, Math.min(0.05, hullBounceY + hullBounceVel * dt));
    // Subtle heavy diesel MTU V12 engine idle micro-vibration!
    const engineVib = Math.sin(elapsed * 34.0) * 0.0009;
    hullSuspGroup.position.y = hullBounceY;
    hullSuspGroup.rotation.x = hullPitchAngle + engineVib;
    hullSuspGroup.rotation.z = hullRollAngle;

    // Feathered Volumetric 120mm Muzzle Fire-Lance & Full-Street Flash Light Decay
    if (muzzleBlastTimer > 0) {
      muzzleBlastTimer = Math.max(0, muzzleBlastTimer - dt);
      const frac = muzzleBlastTimer / 0.28;
      const expand = 0.68 + (1.0 - frac) * 0.85;
      muzzleBlastGroup.scale.set(expand * 0.92, expand * 0.92, expand * 1.18);
      uMuzzleBlastAlpha.value = frac * frac;
      muzzleLight.intensity = 158.0 * (frac * frac);
      uMuzzleFlash.value = frac * frac;
      if (muzzleBlastTimer <= 0) {
        muzzleBlastGroup.visible = false;
        muzzleLight.intensity = 0;
        uMuzzleFlash.value = 0;
        uMuzzleBlastAlpha.value = 0;
      }
    }

    // Incoming Artillery / Mortar Bomb Explosion Localized Flash Light Decay!
    if (explosionLightTimer > 0) {
      explosionLightTimer = Math.max(0, explosionLightTimer - dt);
      const ef = explosionLightTimer / 0.58;
      const flick = 0.82 + Math.sin(elapsed * 44.0) * 0.18;
      explosionLight.intensity = 62.0 * ef * ef * flick;
      uExplFlash.value = ef * ef;
      if (explosionLightTimer <= 0) {
        explosionLight.intensity = 0;
        uExplFlash.value = 0;
      }
    }

    // Autonomous Continuous Incoming MG/Autocannon Ricochets, Heavy AP Deflections & Periodic Bomb Strikes!
    if (params.autoCombat) {
      nextTracerTimer -= dt * tempo;
      if (nextTracerTimer <= 0) {
        spawnIncomingRicochet(false);
        nextTracerTimer = Math.random() < 0.34 ? randomRange(0.11, 0.22) : randomRange(0.36, 0.92);
      }

      nextApRicochetTimer -= dt * tempo;
      if (nextApRicochetTimer <= 0) {
        spawnIncomingRicochet(true);
        nextApRicochetTimer = randomRange(8.2, 11.8);
      }

      nextArtilleryTimer -= dt * tempo;
      if (nextArtilleryTimer <= 0 && !activeBomb.active) {
        triggerArtilleryStrike();
        nextArtilleryTimer = randomRange(4.8, 7.6);
      }
    }

    // Update Incoming Whistling Artillery Shell Descent -> Detonate on Ground Contact!
    if (activeBomb.active) {
      activeBomb.pos.addScaledVector(activeBomb.vel, dt);
      activeBomb.mesh.position.copy(activeBomb.pos);
      tmpDir.copy(activeBomb.vel).normalize();
      tmpQuat.setFromUnitVectors(zAxis, tmpDir);
      activeBomb.mesh.quaternion.copy(tmpQuat);
      activeBomb.mesh.scale.set(0.048, 0.048, 2.8);
      if (activeBomb.pos.y <= activeBomb.target.y + 0.15) {
        activeBomb.active = false;
        activeBomb.mesh.visible = false;
        detonateArtilleryBlast(activeBomb.target);
      }
    }

    // Update Active Tracers, Ricochet Reflections & Outgoing Main-Gun Rounds!
    for (const tr of tracers) {
      if (!tr.active) continue;
      tr.life -= dt;
      tr.pos.addScaledVector(tr.vel, dt);

      if (tr.phase === 'incoming') {
        if (tr.life <= 0.04) {
          // EXACT ARMOR IMPACT -> PHYSICAL DEFLECTION RICOCHET + SPARK FOUNTAIN + SCORCH!
          tankRoot.updateMatrixWorld(true);
          const parentObj = tr.onTurret ? turretPivot : hullSuspGroup;
          tmpPosB.copy(tr.localHit).applyMatrix4(parentObj.matrixWorld);
          tmpNorm.copy(tr.localNormal).transformDirection(parentObj.matrixWorld).normalize();
          tmpDir.copy(tr.vel).normalize();

          // True specular reflection vector R = I - 2(I·N)N + slight upward skyward deflection!
          tmpRefl.copy(tmpDir).reflect(tmpNorm);
          tmpRefl.y = Math.max(0.28, tmpRefl.y + (tr.heavy ? 0.42 : 0.22));
          tmpRefl.x += randomRange(-0.18, 0.18);
          tmpRefl.z += randomRange(-0.18, 0.18);
          tmpRefl.normalize();

          tr.phase = 'ricochet';
          tr.pos.copy(tmpPosB);
          tr.vel.copy(tmpRefl).multiplyScalar(tr.heavy ? 24.5 : 30.0);
          tr.maxLife = tr.heavy ? 0.56 : 0.36;
          tr.life = tr.maxLife;
          tr.length = tr.heavy ? 2.15 : 1.05;

          // Impact flash PointLight, glowing armor scorch & incandescent spark shower!
          triggerImpactLight(
            tmpPosB.clone().addScaledVector(tmpNorm, 0.18),
            tr.heavy ? 52.0 : 22.0,
            tr.heavy ? 0.26 : 0.13,
            tr.heavy ? '#ffd278' : '#ffab46',
          );
          if (tr.allowScorch) {
            scorchTmpNormalMat.getNormalMatrix(parentObj.matrixWorld).invert();
            scorchTmpTan.copy(tmpDir).applyMatrix3(scorchTmpNormalMat).normalize();
            spawnArmorScorch(tr.onTurret, tr.localHit, tr.localNormal, tr.heavy, scorchTmpTan);
          }
          spawnSparkShower(
            tmpPosB,
            tmpNorm,
            tmpRefl,
            tr.heavy ? 155 : 40,
            tr.heavy ? 1.28 : 0.92,
            tr.heavy,
          );

          // Heavy AP shell bounce jolts the Leopard's suspension, ripples crater water & plays metallic ricochet audio!
          soundscape.playEffect('metallicRicochet', {
            gain: tr.heavy ? 0.72 : 0.34,
            pitch: tr.heavy ? randomRange(0.68, 0.86) : randomRange(0.95, 1.32),
            pan: Math.max(-0.75, Math.min(0.75, tmpPosB.x / 5)),
          });
          if (tr.heavy) {
            hullRollVel += (Math.random() > 0.5 ? 1 : -1) * 0.32;
            hullPitchVel -= 0.22;
            craterWater.triggerRipple(tmpPosB.x, tmpPosB.z, 0.75);
          }
        }
      } else if (tr.phase === 'ricochet') {
        // Subtle gravity arc on spinning deflected AP shell!
        tr.vel.y -= (tr.heavy ? 11.5 : 6.0) * dt;
      }

      if (tr.life <= 0) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }

      tr.mesh.visible = layerState.tracers && !particlesForcedOff;
      tr.mesh.position.copy(tr.pos);
      tmpDir.copy(tr.vel).normalize();
      tmpQuat.setFromUnitVectors(zAxis, tmpDir);
      tr.mesh.quaternion.copy(tmpQuat);
      const fadeScale = tr.phase === 'incoming' ? 1.0 : Math.min(1.0, (tr.life / tr.maxLife) * 1.4);
      tr.mesh.scale.set(tr.radius * fadeScale, tr.radius * fadeScale, tr.length * fadeScale);
    }

    // Update Impact Flash PointLights
    for (const slot of impactLights) {
      if (slot.life > 0) {
        slot.life = Math.max(0, slot.life - dt);
        const f = slot.life / slot.maxLife;
        slot.light.intensity = slot.peakIntensity * f * f;
      } else {
        slot.light.intensity = 0;
      }
    }

    // Update Dynamic Armor Impact Scars: molten orange-white core cools over ~1.6-2.3s into charred gouge,
    // lingers clearly while moving with the slewing turret, then smoothly fades away to 0 opacity by ~8.4-10.2s!
    for (const sc of scorches) {
      if (!sc.active) continue;
      sc.age += dt;
      if (sc.age >= sc.maxLife) {
        sc.active = false;
        sc.mesh.visible = false;
        sc.uHeat.value = 0;
        sc.uScarAlpha.value = 0;
        continue;
      }
      const heatT = Math.max(0, 1 - sc.age / sc.coolDuration);
      sc.uHeat.value = (sc.heavy ? 1.25 : 0.92) * heatT * heatT;
      const fadeStart = sc.maxLife * 0.68;
      const scarAlpha =
        sc.age < fadeStart ? 1.0 : Math.max(0, 1 - (sc.age - fadeStart) / (sc.maxLife - fadeStart));
      sc.uScarAlpha.value = scarAlpha * scarAlpha * (3 - 2 * scarAlpha);
      sc.mesh.visible = layerState.tracers && !particlesForcedOff;
    }

    // Update 900 Gravity-Arcing Bouncing Incandescent Ricochet Sparks!
    let sparksDirty = false;
    for (let i = 0; i < SPARK_POOL; i++) {
      const s = sparks[i];
      if (!s?.active) continue;
      sparksDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        sparkInstanced.setMatrixAt(i, zeroMatrix);
        continue;
      }

      s.vel.y -= 14.8 * dt;
      s.vel.multiplyScalar(1 - 0.65 * dt);
      s.pos.addScaledVector(s.vel, dt);

      // Physical ground bounce off wet asphalt & craters!
      if (Math.abs(s.pos.x) < SLAB_HALF_X && Math.abs(s.pos.z) < SLAB_HALF_Z) {
        const gY = Math.max(PUDDLE_Y, sampleStreetHeight(s.pos.x, s.pos.z)) + 0.025;
        if (s.pos.y < gY && s.vel.y < 0) {
          s.pos.y = gY;
          s.vel.y = -s.vel.y * 0.42;
          s.vel.x *= 0.72;
          s.vel.z *= 0.72;
        }
      }

      const lifeFrac = s.life / s.maxLife;
      const spd = s.vel.length();
      tmpDir.copy(s.vel).divideScalar(Math.max(0.001, spd));
      tmpQuat.setFromUnitVectors(zAxis, tmpDir);
      const streakLen =
        Math.max(0.05, Math.min(0.48, spd * 0.032)) * s.size * (0.4 + lifeFrac * 0.6);
      const thick = (0.42 + lifeFrac * 0.44) * Math.min(1.2, s.size * 0.78);
      tmpScale.set(thick, thick, streakLen);
      tmpMat4.compose(s.pos, tmpQuat, tmpScale);
      sparkInstanced.setMatrixAt(i, tmpMat4);

      // White-hot core -> incandescent amber -> deep orange ember tail
      tmpColor.setRGB(
        1.0 * s.hotness,
        (0.28 + 0.72 * lifeFrac) * s.hotness,
        (0.05 + 0.68 * lifeFrac * lifeFrac) * s.hotness,
      );
      sparkInstanced.setColorAt(i, tmpColor);
    }
    if (sparksDirty) {
      sparkInstanced.instanceMatrix.needsUpdate = true;
      if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;
    }

    // Update Billowing Torn-Silhouette Fireball, Soot Smoke & Directional Ground Dust Plumes!
    for (const puff of smokePuffs) {
      if (!puff.active) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.active = false;
        puff.sprite.visible = false;
        continue;
      }
      const p = 1.0 - puff.life / puff.maxLife;
      puff.vel.multiplyScalar(1 - 1.45 * dt);
      puff.vel.y += puff.riseRate * dt;
      puff.vel.x += (0.32 + blastWind * 0.55) * dt;
      puff.pos.addScaledVector(puff.vel, dt);
      puff.sprite.visible = layerState.smoke && !particlesForcedOff;
      puff.sprite.position.copy(puff.pos);
      const sc = puff.baseScale * (0.62 + p * puff.growRate);
      puff.sprite.scale.set(sc, sc, 1);
      // Fast punchy ignition ramp-in + long rolling smoke fade-out
      const env = Math.min(1.0, p * 8.5) * (1.0 - p) ** 1.15;
      puff.uOpacity.value = env * puff.peakOpacity;
      puff.uWarmth.value = Math.max(0, puff.initWarmth - p * puff.coolRate);
    }

    // Update 40 Tumbling Bouncing 3D Artillery & Muzzle Blast Debris Chunks!
    let debrisDirty = false;
    for (let i = 0; i < DEBRIS_POOL; i++) {
      const db = debrisPool[i];
      if (!db?.active) continue;
      debrisDirty = true;
      db.life -= dt;
      if (db.life <= 0) {
        db.active = false;
        debrisInstanced.setMatrixAt(i, zeroMatrix);
        continue;
      }
      db.vel.y -= 15.8 * dt;
      db.pos.addScaledVector(db.vel, dt);
      db.rot.x += db.rotVel.x * dt;
      db.rot.y += db.rotVel.y * dt;
      db.rot.z += db.rotVel.z * dt;
      if (Math.abs(db.pos.x) < SLAB_HALF_X && Math.abs(db.pos.z) < SLAB_HALF_Z) {
        const gY = Math.max(PUDDLE_Y, sampleStreetHeight(db.pos.x, db.pos.z)) + 0.04;
        if (db.pos.y < gY && db.vel.y < 0) {
          db.pos.y = gY;
          db.vel.y = -db.vel.y * 0.36;
          db.vel.x *= 0.66;
          db.vel.z *= 0.66;
          db.rotVel.multiplyScalar(0.65);
        }
      }
      const fadeSc = Math.min(1, (db.life / db.maxLife) * 3.0);
      tmpQuat.setFromEuler(db.rot);
      tmpScale.copy(db.scale).multiplyScalar(fadeSc);
      tmpMat4.compose(db.pos, tmpQuat, tmpScale);
      debrisInstanced.setMatrixAt(i, tmpMat4);
    }
    if (debrisDirty) {
      debrisInstanced.instanceMatrix.needsUpdate = true;
    }

    if (dt > 0 && layerState.fire && !particlesForcedOff) {
      renderer.compute(computeEmbersUpdate);
    }
  };

  const render = () => {
    renderPipeline.render();
  };

  const reset = () => {
    bulletTime = false;
    bulletTimeBlend = 1.0;
    setShot(1);
    turretTargetYaw = -0.26;
    gunTargetPitch = 0.04;
    spawnIncomingRicochet(false);
  };

  const controller: ThreeWebGPUController = {
    update,
    render,
    reset,
    dispose: () => {
      renderPipeline.dispose();
    },
  };

  return {
    controller,
    setShot,
    setParticlesVisible,
    fireMainGun,
    triggerApRicochet,
    triggerTracerBurst,
    triggerArtilleryStrike,
    toggleBulletTime,
  };
}

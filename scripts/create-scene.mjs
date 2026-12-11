#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

function printUsage() {
  console.log(`
Usage:
  pnpm new:scene <scene-id> --engine=three|pixi [--backend=webgpu|webgl2] [--mode=imperative|declarative] [--preset=world|studio] [--title="Scene Title"]

Examples:
  pnpm new:scene three-webgpu-horizon --engine=three                       # Three.js WebGPU full-bleed world (default)
  pnpm new:scene three-webgpu-study   --engine=three --preset=studio       # Three.js WebGPU studio showcase backdrop
  pnpm new:scene three-shader-study   --engine=three --backend=webgl2      # Three.js WebGL2 + GLSL
  pnpm new:scene three-glass-stage    --engine=three --mode=declarative    # R3F v9 + Drei
  pnpm new:scene pixi-3d-sculpture    --engine=pixi                        # PixiJS v8 + @pixi/3d WebGPU (default)
  pnpm new:scene pixi-2d-canvas       --engine=pixi --mode=declarative     # @pixi/react v8
`);
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  printUsage();
  process.exit(0);
}

const id = args.find((arg) => !arg.startsWith('--'));
const flags = Object.fromEntries(
  args
    .filter((arg) => arg.startsWith('--'))
    .map((arg) => {
      const [key, ...rest] = arg.slice(2).split('=');
      return [key, rest.join('=') || 'true'];
    }),
);

if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
  console.error('Error: <scene-id> must be kebab-case (e.g. "three-webgpu-boids").');
  printUsage();
  process.exit(1);
}

const engine = flags.engine === 'pixi' ? 'pixi' : flags.engine === 'three' ? 'three' : null;
if (!engine) {
  console.error('Error: Please specify --engine=three or --engine=pixi.');
  printUsage();
  process.exit(1);
}

const mode = flags.mode === 'declarative' ? 'declarative' : 'imperative';
const backend =
  flags.backend === 'webgl2'
    ? 'webgl2'
    : mode === 'declarative' && engine === 'three'
      ? 'webgl2'
      : 'webgpu';
const preset = flags.preset ?? 'world';
if (preset !== 'world' && preset !== 'studio') {
  console.error('Error: --preset must be "world" or "studio".');
  printUsage();
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const title =
  flags.title ||
  id
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

const sceneDir = resolve(rootDir, 'src/scenes', id);
if (existsSync(sceneDir)) {
  console.error(`Error: Scene directory already exists: src/scenes/${id}`);
  process.exit(1);
}

mkdirSync(resolve(sceneDir, 'config'), { recursive: true });
mkdirSync(resolve(sceneDir, 'ui'), { recursive: true });

const metaContent = `import type { SceneMeta } from '@app/scene-types';

export const meta: SceneMeta = {
  id: '${id}',
  title: '${title}',
  subtitle: 'New ${engine === 'three' ? 'Three.js' : 'PixiJS 3D'} ${backend.toUpperCase()} experiment.',
  backdropColor: '${preset === 'world' && engine === 'three' && backend === 'webgpu' ? '#162436' : '#0e141e'}',
  engine: '${engine}',
  integration: '${mode}',
  backend: '${backend}',
  status: 'experimental',
  tags: ['${engine === 'three' ? 'Three.js' : '@pixi/3d'}', '${backend.toUpperCase()}', '${mode === 'imperative' ? 'Imperative' : 'Declarative'}'],
  createdAt: '${today}',
  controlsHint: 'Drag to orbit · Space pause · R reset · C inspector · H hide HUD',
  prompt: 'Describe the core visual concept, lighting mood, and interactive controls for ${title}.',
};
`;

writeFileSync(resolve(sceneDir, 'meta.ts'), metaContent, 'utf8');

if (engine === 'three' && mode === 'imperative' && backend === 'webgpu') {
  const constantsContent =
    preset === 'studio'
      ? `import type { ParamRecord } from '@engine/core/inspector';

export interface SceneParams extends ParamRecord {
  roughness: number;
  accentColor: string;
}

export const DEFAULT_PARAMS: SceneParams = {
  roughness: 0.24,
  accentColor: '#5ca4ff',
};
`
      : `import type { ParamRecord } from '@engine/core/inspector';

export interface SceneParams extends ParamRecord {
  sunElevation: number;
  fogDensity: number;
}

export const DEFAULT_PARAMS: SceneParams = {
  sunElevation: 24,
  fogDensity: 0.0045,
};
`;

  const sceneContent =
    preset === 'studio'
      ? `import {
  createAtmosphericBackdropNode,
  createProceduralSkyPMREM,
} from '@engine/three/atmosphere';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as THREE from 'three/webgpu';
import type { SceneParams } from './config/constants';

export function createScene(
  ctx: ThreeWebGPUContext,
  params: SceneParams,
): ThreeWebGPUController {
  const { scene, camera, canvas, renderer, disposables } = ctx;

  scene.backgroundNode = createAtmosphericBackdropNode('#16202e', '#0a0f18');
  scene.environment = createProceduralSkyPMREM(renderer, disposables, { preset: 'studio' });
  scene.environmentIntensity = 0.85;
  camera.position.set(0, 1.6, 5.2);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  disposables.track(controls);

  const keyLight = new THREE.DirectionalLight(0xdcebff, 2.8);
  keyLight.position.set(4, 6, 4);
  scene.add(keyLight, new THREE.HemisphereLight(0xaec8ea, 0x1a1e26, 0.45));

  const material = new THREE.MeshStandardNodeMaterial({
    color: params.accentColor,
    metalness: 0.55,
    roughness: params.roughness,
  });

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), material);
  mesh.position.y = 0.7;
  scene.add(mesh);

  return {
    reset() {
      camera.position.set(0, 1.6, 5.2);
      controls.target.set(0, 0.7, 0);
      controls.update();
    },
    update() {
      material.roughness = params.roughness;
      material.color.set(params.accentColor);
      controls.update();
    },
  };
}
`
      : `import { createProceduralSkyPMREM } from '@engine/three/atmosphere';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as THREE from 'three/webgpu';
import type { SceneParams } from './config/constants';

export function createScene(
  ctx: ThreeWebGPUContext,
  params: SceneParams,
): ThreeWebGPUController {
  const { scene, camera, canvas, renderer, disposables } = ctx;

  const fog = new THREE.FogExp2('#9fbcd6', params.fogDensity);
  scene.background = new THREE.Color('#8cb0d4');
  scene.fog = fog;
  scene.environment = createProceduralSkyPMREM(renderer, disposables, { preset: 'autumn' });
  scene.environmentIntensity = 0.75;

  camera.position.set(0, 1.65, 8);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 1.5, 0);
  controls.update();
  disposables.track(controls);

  const sun = new THREE.DirectionalLight(0xfff0d4, 3.0);
  const hemi = new THREE.HemisphereLight(0xb8d4f0, 0x3b3832, 0.55);
  scene.add(sun, hemi);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardNodeMaterial({ color: '#4d524c', roughness: 0.92, metalness: 0.0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const updateSun = (elevationDeg: number) => {
    const rad = THREE.MathUtils.degToRad(elevationDeg);
    sun.position.set(Math.cos(rad) * 28, Math.sin(rad) * 28, -18);
  };
  updateSun(params.sunElevation);

  return {
    reset() {
      camera.position.set(0, 1.65, 8);
      controls.target.set(0, 1.5, 0);
      controls.update();
    },
    update() {
      updateSun(params.sunElevation);
      fog.density = params.fogDensity;
      controls.update();
    },
  };
}
`;

  const indexContent =
    preset === 'studio'
      ? `import { useSceneInspector } from '@engine/core/inspector';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { useCallback } from 'react';
import { DEFAULT_PARAMS, type SceneParams } from './config/constants';
import { createScene } from './scene';

export default function ScenePage() {
  const params = useSceneInspector<SceneParams>({
    title: '${title}',
    defaults: DEFAULT_PARAMS,
    sections: [
      {
        id: 'surface',
        title: 'Surface',
        controls: [
          { type: 'slider', key: 'roughness', label: 'Roughness', min: 0.04, max: 1, step: 0.01 },
          { type: 'color', key: 'accentColor', label: 'Surface tint', swatches: ['#5ca4ff', '#6ee7b7', '#f28c63'] },
        ],
      },
    ],
  });

  const setup = useCallback((ctx: ThreeWebGPUContext) => createScene(ctx, params), [params]);

  return <ThreeWebGPUViewport setup={setup} />;
}
`
      : `import { useSceneInspector } from '@engine/core/inspector';
import { type ThreeWebGPUContext, ThreeWebGPUViewport } from '@engine/three/ThreeWebGPUViewport';
import { useCallback } from 'react';
import { DEFAULT_PARAMS, type SceneParams } from './config/constants';
import { createScene } from './scene';

export default function ScenePage() {
  const params = useSceneInspector<SceneParams>({
    title: '${title}',
    defaults: DEFAULT_PARAMS,
    sections: [
      {
        id: 'atmosphere',
        title: 'Atmosphere',
        controls: [
          { type: 'slider', key: 'sunElevation', label: 'Sun elevation', min: 4, max: 75, step: 1, unit: '°' },
          { type: 'slider', key: 'fogDensity', label: 'Horizon haze', min: 0, max: 0.02, step: 0.0005 },
        ],
      },
    ],
  });

  const setup = useCallback((ctx: ThreeWebGPUContext) => createScene(ctx, params), [params]);

  return <ThreeWebGPUViewport setup={setup} />;
}
`;

  writeFileSync(resolve(sceneDir, 'config/constants.ts'), constantsContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'scene.ts'), sceneContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'index.tsx'), indexContent, 'utf8');
} else if (engine === 'three' && mode === 'imperative') {
  const constantsContent = `import type { ParamRecord } from '@engine/core/inspector';

export interface SceneParams extends ParamRecord {
  rotationSpeed: number;
}

export const DEFAULT_PARAMS: SceneParams = {
  rotationSpeed: 0.6,
};
`;

  const sceneContent = `import type { ThreeSceneContext, ThreeSceneController } from '@engine/three/ThreeViewport';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SceneParams } from './config/constants';

export function createScene(ctx: ThreeSceneContext, params: SceneParams): ThreeSceneController {
  const { scene, camera, canvas, disposables } = ctx;

  scene.background = new THREE.Color('#0a0b0e');
  camera.position.set(0, 2.2, 5.5);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  disposables.track(controls);

  const keyLight = new THREE.DirectionalLight(0xd8e8ff, 2.2);
  keyLight.position.set(4, 6, 4);
  scene.add(keyLight, new THREE.AmbientLight(0xffffff, 0.35));

  const mesh = new THREE.Mesh(
    new THREE.TorusKnotGeometry(1.1, 0.32, 180, 32),
    new THREE.MeshStandardMaterial({ color: '#5ca4ff', metalness: 0.55, roughness: 0.2 }),
  );
  scene.add(mesh);

  return {
    reset() {
      camera.position.set(0, 2.2, 5.5);
      controls.target.set(0, 0, 0);
      controls.update();
    },
    update(dt) {
      mesh.rotation.y += dt * params.rotationSpeed;
      controls.update();
    },
  };
}
`;

  const indexContent = `import { useSceneInspector } from '@engine/core/inspector';
import { type ThreeSceneContext, ThreeViewport } from '@engine/three/ThreeViewport';
import { useCallback } from 'react';
import { DEFAULT_PARAMS, type SceneParams } from './config/constants';
import { createScene } from './scene';

export default function ScenePage() {
  const params = useSceneInspector<SceneParams>({
    title: '${title}',
    defaults: DEFAULT_PARAMS,
    sections: [
      {
        id: 'motion',
        title: 'Kinematics',
        controls: [
          { type: 'slider', key: 'rotationSpeed', label: 'Spin speed', min: 0, max: 3, step: 0.05, unit: '×' },
        ],
      },
    ],
  });

  const setup = useCallback((ctx: ThreeSceneContext) => createScene(ctx, params), [params]);

  return <ThreeViewport setup={setup} />;
}
`;

  writeFileSync(resolve(sceneDir, 'config/constants.ts'), constantsContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'scene.ts'), sceneContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'index.tsx'), indexContent, 'utf8');
} else if (engine === 'three' && mode === 'declarative') {
  const constantsContent = `import type { ParamRecord } from '@engine/core/inspector';

export interface SceneParams extends ParamRecord {
  rotationSpeed: number;
}

export const DEFAULT_PARAMS: SceneParams = {
  rotationSpeed: 0.6,
};
`;

  const indexContent = `import { useSceneInspector } from '@engine/core/inspector';
import { useSceneRuntime } from '@engine/core/SceneContext';
import { R3FViewport } from '@engine/three/R3FViewport';
import { OrbitControls } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import { DEFAULT_PARAMS, type SceneParams } from './config/constants';

function Subject({ params }: { params: SceneParams }) {
  const { viewportControls } = useSceneRuntime();
  const meshRef = useRef<THREE.Mesh | null>(null);

  useFrame((_, delta) => {
    const vp = viewportControls.state;
    const dt = vp.paused ? 0 : Math.min(delta, 0.1) * vp.timeScale;
    if (meshRef.current) {
      meshRef.current.rotation.y += dt * params.rotationSpeed;
    }
  });

  return (
    <>
      <color attach="background" args={['#0a0b0e']} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 6, 4]} intensity={2} />
      <mesh ref={meshRef}>
        <torusKnotGeometry args={[1.1, 0.32, 180, 32]} />
        <meshStandardMaterial color="#5ca4ff" metalness={0.55} roughness={0.2} />
      </mesh>
      <OrbitControls enableDamping />
    </>
  );
}

export default function ScenePage() {
  const params = useSceneInspector<SceneParams>({
    title: '${title}',
    defaults: DEFAULT_PARAMS,
    sections: [
      {
        id: 'motion',
        title: 'Kinematics',
        controls: [
          { type: 'slider', key: 'rotationSpeed', label: 'Spin speed', min: 0, max: 3, step: 0.05, unit: '×' },
        ],
      },
    ],
  });

  return (
    <R3FViewport camera={{ position: [0, 2, 5.5], fov: 45 }}>
      <Subject params={params} />
    </R3FViewport>
  );
}
`;

  writeFileSync(resolve(sceneDir, 'config/constants.ts'), constantsContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'index.tsx'), indexContent, 'utf8');
} else if (engine === 'pixi' && mode === 'imperative') {
  const constantsContent = `import type { ParamRecord } from '@engine/core/inspector';

export interface SceneParams extends ParamRecord {
  spinSpeed: number;
  roughness: number;
  bloomIntensity: number;
}

export const DEFAULT_PARAMS: SceneParams = {
  spinSpeed: 0.6,
  roughness: 0.18,
  bloomIntensity: 0.85,
};
`;

  const sceneContent = `import type { PixiSceneContext, PixiSceneController } from '@engine/pixi/PixiViewport';
import {
  AmbientLight,
  DirectionalLight,
  Material3D,
  Mesh3D,
  TorusKnotGeometry,
  View3D,
} from '@pixi/3d';
import { BloomEffect, OrbitCamera } from '@pixi/3d/extras';
import type { SceneParams } from './config/constants';

export function createScene(ctx: PixiSceneContext, params: SceneParams): PixiSceneController {
  const { app } = ctx;

  const bloom = new BloomEffect({ intensity: params.bloomIntensity, threshold: 0.8 });
  const view = new View3D({
    width: Math.max(app.screen.width, 1),
    height: Math.max(app.screen.height, 1),
    toneMapping: 'aces',
    environment: { skyColor: 0x8cc2ff, groundColor: 0x15131c },
    passes: [bloom],
  });
  view.camera.position.set(0, 1.4, 5.2);
  view.camera.lookAt({ x: 0, y: 0, z: 0 });

  const orbit = new OrbitCamera({ view, autoUpdate: false });
  app.stage.addChild(view);

  const sun = new DirectionalLight({ color: 0xf0f6ff, intensity: 3 });
  sun.position.set(4, 6, 4);
  sun.lookAt({ x: 0, y: 0, z: 0 });
  view.root.addChild(new AmbientLight({ intensity: 0.3 }), sun);

  const material = new Material3D({ baseColor: 0xf28c63, metallic: 0.85, roughness: params.roughness });
  const mesh = new Mesh3D({
    geometry: new TorusKnotGeometry({ radius: 1.0, tube: 0.3, tubularSegments: 160, radialSegments: 28 }),
    material,
  });
  view.root.addChild(mesh);

  return {
    resize(nextW, nextH) {
      view.setSize(Math.max(nextW, 1), Math.max(nextH, 1));
    },
    reset() {
      view.camera.position.set(0, 1.4, 5.2);
      view.camera.lookAt({ x: 0, y: 0, z: 0 });
    },
    update(dt) {
      orbit.update();
      mesh.rotation.y += dt * params.spinSpeed;
      material.roughness = params.roughness;
      bloom.intensity = params.bloomIntensity;
    },
    dispose() {
      orbit.destroy();
      app.stage.removeChild(view);
      view.destroy({ children: true });
    },
  };
}
`;

  const indexContent = `import { useSceneInspector } from '@engine/core/inspector';
import { type PixiSceneContext, PixiViewport } from '@engine/pixi/PixiViewport';
import { useCallback } from 'react';
import { DEFAULT_PARAMS, type SceneParams } from './config/constants';
import { createScene } from './scene';

export default function ScenePage() {
  const params = useSceneInspector<SceneParams>({
    title: '${title}',
    defaults: DEFAULT_PARAMS,
    sections: [
      {
        id: 'surface',
        title: 'PBR & Bloom',
        controls: [
          { type: 'slider', key: 'spinSpeed', label: 'Spin speed', min: 0, max: 3, step: 0.05, unit: '×' },
          { type: 'slider', key: 'roughness', label: 'Roughness', min: 0.05, max: 0.9, step: 0.01 },
          { type: 'slider', key: 'bloomIntensity', label: 'Bloom', min: 0, max: 2.2, step: 0.05 },
        ],
      },
    ],
  });

  const setup = useCallback((ctx: PixiSceneContext) => createScene(ctx, params), [params]);

  return <PixiViewport setup={setup} preference="webgpu" />;
}
`;

  writeFileSync(resolve(sceneDir, 'config/constants.ts'), constantsContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'scene.ts'), sceneContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'index.tsx'), indexContent, 'utf8');
} else {
  const constantsContent = `import type { ParamRecord } from '@engine/core/inspector';

export interface SceneParams extends ParamRecord {
  speed: number;
}

export const DEFAULT_PARAMS: SceneParams = {
  speed: 0.9,
};
`;

  const indexContent = `import { useSceneInspector } from '@engine/core/inspector';
import { PixiReactViewport } from '@engine/pixi/PixiReactViewport';
import { extend, useTick } from '@pixi/react';
import { Graphics } from 'pixi.js';
import { useCallback, useRef } from 'react';
import { DEFAULT_PARAMS, type SceneParams } from './config/constants';

extend({ Graphics });

function KineticRing({ params }: { params: SceneParams }) {
  const ringRef = useRef<Graphics | null>(null);

  const draw = useCallback((g: Graphics) => {
    g.clear();
    g.rect(-60, -60, 120, 120).stroke({ width: 2, color: 0xf28c63 });
  }, []);

  useTick((ticker) => {
    if (ringRef.current) {
      ringRef.current.rotation += (ticker.deltaMS / 1000) * params.speed;
      ringRef.current.x = window.innerWidth * 0.5;
      ringRef.current.y = window.innerHeight * 0.5;
    }
  });

  return <pixiGraphics ref={ringRef} draw={draw} />;
}

export default function ScenePage() {
  const params = useSceneInspector<SceneParams>({
    title: '${title}',
    defaults: DEFAULT_PARAMS,
    sections: [
      {
        id: 'motion',
        title: 'Motion',
        controls: [{ type: 'slider', key: 'speed', label: 'Rotation speed', min: 0, max: 4, step: 0.05 }],
      },
    ],
  });

  return (
    <PixiReactViewport>
      <KineticRing params={params} />
    </PixiReactViewport>
  );
}
`;

  writeFileSync(resolve(sceneDir, 'config/constants.ts'), constantsContent, 'utf8');
  writeFileSync(resolve(sceneDir, 'index.tsx'), indexContent, 'utf8');
}

console.log(`Created scene: src/scenes/${id}/`);
console.log(`Route:         /scenes/${id}`);
console.log(
  `Engine:        ${engine} (${mode}, ${backend}${engine === 'three' && mode === 'imperative' && backend === 'webgpu' ? `, preset=${preset}` : ''})`,
);

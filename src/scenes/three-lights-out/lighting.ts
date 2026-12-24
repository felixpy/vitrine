import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import {
  mrt,
  normalViewGeometry,
  output,
  pass,
  screenSize,
  screenUV,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import { lampPosition } from './casework';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';

export const defaults = { lamp: 1, wash: 1, exposure: 1, shadows: true, pulled: 0, rig: false };
export type LightSettings = typeof defaults;

export async function lightRoom(
  ctx: ThreeWebGPUContext,
  params: LightSettings,
  focus: () => number,
) {
  const { scene, camera, renderer, disposables } = ctx;
  scene.background = new THREE.Color('#383036');
  const studio = new RoomEnvironment();
  const generator = new THREE.PMREMGenerator(renderer);
  const environment = generator.fromScene(studio, 0.035);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.126;
  studio.dispose();
  generator.dispose();
  disposables.add(() => environment.dispose());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const lamp = new THREE.PointLight(0xffb268, 1.17, 2.2);
  lamp.position.copy(lampPosition);
  const key = new THREE.DirectionalLight(0xffdbad, 3.11);
  key.position.set(2.352, 3.63, -1.514);
  key.target.position.set(0.18, 0.18, 0.041);
  key.castShadow = true;
  const shadow = key.shadow;
  shadow.mapSize.set(1536, 1536);
  Object.assign(shadow.camera, {
    left: -1.55,
    right: 1.55,
    top: 1.64,
    bottom: -1.56,
    near: 0.5,
    far: 6,
  });
  shadow.camera.updateProjectionMatrix();
  shadow.normalBias = 0.0024;
  shadow.bias = -0.00024;
  shadow.radius = 7.5;
  shadow.intensity = 0.398;
  disposables.add(() => shadow.dispose());
  const rim = new THREE.SpotLight(0xffefce, 19.1, 2.96, 0.509, 0.95);
  rim.position.set(-1.122, 1.61, -0.549);
  rim.target.position.set(-0.129, 0.474, 0.103);
  scene.add(rim.target);
  const fill = new THREE.DirectionalLight(0xfff6eb, 1.026);
  fill.position.set(-1.56, 1.135, 2.48);
  scene.add(fill);
  const bounce = new THREE.HemisphereLight(0xfff2e8, 0xffbb90, 0.368);
  scene.add(lamp, key, key.target, rim, bounce);

  const view = pass(scene, camera, { samples: 0 });
  view.setMRT(mrt({ output, normal: normalViewGeometry }));
  const beauty = view.getTextureNode('output');
  const depth = view.getTextureNode('depth');
  const normal = view.getTextureNode('normal');
  const ambient = ao(depth, normal, camera);
  ambient.resolutionScale = 0.75;
  ambient.radius.value = 0.217;
  ambient.thickness.value = 0.23;
  ambient.scale.value = 1.56;
  ambient.samples.value = 24;
  const contact = denoise(ambient.getTextureNode(), depth, normal, camera);
  contact.radius.value = 3.6;
  contact.depthPhi.value = 0.027;
  contact.normalPhi.value = 6;
  // A small aperture around the focal plane keeps the moving hand and the eyes legible.
  const focalPlane = uniform(focus());
  const coc = view
    .getViewZNode()
    .negate()
    .sub(focalPlane)
    .abs()
    .div(focalPlane)
    .smoothstep(0.067, 0.312);
  const aperture = coc.mul(3.7).div(screenSize);
  let soft = beauty.rgb.mul(2);
  for (let i = 0; i < 8; i++) {
    const angle = 2.4 * i;
    const scale = Math.sqrt((i + 1) / 8);
    const sample = vec2(Math.cos(angle) * scale, Math.sin(angle) * scale);
    soft = soft.add(beauty.sample(screenUV.add(sample.mul(aperture))).rgb);
  }
  const occlusion = (contact as typeof contact & THREE.Node<'vec4'>).r;
  const grade = soft.mul(0.1).mul(occlusion.mul(0.882).add(0.118));
  const glow = bloom(beauty, 0.14, 0.61, 0.901);
  const vignette = screenUV.sub(0.5).length().smoothstep(0.21, 0.78).mul(-0.37).add(1);
  const antialias = smaa(vec4(grade.add(glow.rgb).mul(vignette), 1));
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = antialias;
  for (const resource of [view, ambient, contact, glow, antialias, pipeline])
    disposables.track(resource);

  if (ctx.isWebGPU) {
    const target = renderer.getRenderTarget();
    const previousMRT = renderer.getMRT();
    try {
      await view.compileAsync(renderer);
    } catch (error) {
      renderer.setRenderTarget(target);
      renderer.setMRT(previousMRT);
      console.warn('[Lights Out] Compiling remaining materials on first draw.', error);
    }
  }
  return () => {
    focalPlane.value = focus();
    lamp.intensity = 1.17 * params.lamp;
    key.intensity = 3.11 * params.wash;
    key.castShadow = params.shadows;
    renderer.toneMappingExposure = params.exposure;
    pipeline.render();
  };
}

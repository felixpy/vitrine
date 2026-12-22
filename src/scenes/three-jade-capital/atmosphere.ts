import type { ViewResolution } from './resolution';
import {
  createCappedHdrRenderTarget,
  type ThreeWebGPUContext,
} from '@engine/three/ThreeWebGPUViewport';
import {
  getViewPosition,
  length,
  normalize,
  sampler,
  screenCoordinate,
  screenUV,
  texture,
  uniform,
  vec4,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { contactShadow } from './contact';
import { palaceRiver } from './river';
import { galleryReflection } from './polish';
import { temporal } from './temporal';
import { bankCulling } from './cloud-banks';
import type { CloudFields } from './cloud-field';
import type { Spirit } from './spirit';
import type { Options } from './options';
import { seaOfClouds, sunAndSky } from './scattering';

// Trace one quadrant per cell. Each phase is reused twice in the shutter,
// with a different subpixel position and a different sample along the ray.
const cloudOffset = wgslFn(`
fn phaseOffset(frame:f32)->vec2f{
  let i=i32(frame);
  return vec2f(.25)+.5*vec2f(f32(i&1),f32((i^(i>>1u))&1));
}`);

const interpolate = wgslFn(`
fn resolveCloud(uv:vec2f,z:f32,shift:vec2f,layer:texture_2d<f32>,opaque:texture_depth_2d)->vec4f {
  let full=vec2i(textureDimensions(opaque,0));
  let size=vec2i(textureDimensions(layer,0));
  let q=uv*vec2f(size)-shift;
  let w=smoothstep(vec2f(.064),vec2f(.936),fract(q));
  let base=vec2i(floor(q));
  var result=vec4f(0.);
  var weight=0.;
  var best=1000000.;
  var nearest=vec4f(.0,.0,.0,1.);
  for(var k=0;k<4;k++){
    let off=vec2i(k&1,k>>1u);
    let point=clamp(base+off,vec2i(0),size-1);
    let center=vec2i((vec2f(point)+shift)*vec2f(full)/vec2f(size));
    let entry=textureLoad(opaque,center,0);
    let tap=textureLoad(layer,point,0);
    // Once both surfaces sit behind dense vapour their depth edge is invisible.
    let buried=(1.-smoothstep(.01,.063,tap.a))*(1.-smoothstep(.00172,.00349,max(entry,z)));
    let distance=abs(entry-z)/max(.000003,z)*(1.-buried);
    let opacity=1.-abs(vec2f(off)-w);
    let intensity=dot(tap.rgb,vec3f(.289,.621,.09))+.67*tap.a;
    let a=opacity.x*opacity.y/((1.+881.*distance*distance)*(1.14+min(4.5,intensity)*.57));
    if(distance<best){best=distance;nearest=tap;}
    weight+=a;
    result+=tap*a;
  }
  if(weight<.008){
    if(best>.36 && z>.000274){return vec4f(.0,.0,.0,1.);}
    return nearest;
  }
  return result/weight;
}`);

export function cityBuffer({ disposables }: ThreeWebGPUContext) {
  const depth = new THREE.DepthTexture(1, 1, THREE.FloatType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const opaque = disposables.track(
    createCappedHdrRenderTarget(1, 1, 2600, { depthTexture: depth }),
  );
  return { depth, opaque };
}

export function atmosphere(
  ctx: ThreeWebGPUContext,
  fields: CloudFields,
  params: Options,
  wisp: Spirit,
  { depth, opaque }: ReturnType<typeof cityBuffer>,
  waterScene: THREE.Scene,
  resolution: ViewResolution,
  sunMap: THREE.Texture,
  mineral: THREE.Texture,
) {
  const { renderer, camera, scene, disposables } = ctx;
  const {
    sun,
    air: noise,
    bank,
    deck: { light, body },
  } = fields;
  const clouds = disposables.track(createCappedHdrRenderTarget(1, 1, 1600, { depthBuffer: false }));
  const draft = disposables.track(createCappedHdrRenderTarget(1, 1, 1152, { depthBuffer: false }));
  const drops = disposables.track(createCappedHdrRenderTarget(1, 1, 2560, { depthBuffer: true }));
  const phase = uniform(0);
  const visible = uniform(0, 'uint');
  const visibleBanks = bankCulling(camera);
  const t = uniform(0),
    sea = uniform(0),
    quality = uniform(1);
  const eye = uniform(camera.position);
  const zTex = texture(depth, screenUV);
  const view = getViewPosition(screenUV, zTex.r, uniform(camera.projectionMatrixInverse));
  const line = uniform(camera.matrixWorld).mul(vec4(view, 0)).xyz;
  const ray = normalize(line);
  const distance = length(line);
  const layerSize = uniform(new THREE.Vector2());
  const shift = cloudOffset(phase) as THREE.Node<'vec2'>;
  const sampleUV = screenUV.mul(layerSize).floor().add(shift).div(layerSize);
  const subView = getViewPosition(
    sampleUV,
    texture(depth, sampleUV).r,
    uniform(camera.projectionMatrixInverse),
  );
  const subLine = uniform(camera.matrixWorld).mul(vec4(subView, 0)).xyz;
  const sky = disposables.track(new THREE.NodeMaterial());
  sky.depthWrite = false;
  sky.depthTest = false;
  const atlas = texture(sunMap);
  const { shelter } = fields;
  sky.fragmentNode = seaOfClouds(
    eye,
    normalize(subLine),
    length(subLine),
    screenCoordinate.xy,
    t,
    phase,
    sea,
    quality,
    sun,
    body,
    light,
    sampler(body),
    bank.body,
    bank.light,
    sampler(bank.body),
    noise,
    sampler(noise),
    atlas,
    sampler(atlas),
    shelter,
    sampler(shelter),
    fields.wake,
    fields.shadow,
    fields.axis,
    visible,
  );
  const quad = new THREE.QuadMesh(sky);
  const frame = texture(opaque.texture, screenUV);
  const cloudColor = texture(clouds.texture);
  const gather = (
    interpolate(screenUV, zTex.r, shift, cloudColor, zTex) as THREE.Node<'vec4'>
  ).toVar();
  const ao = contactShadow(
    screenUV,
    zTex,
    uniform(camera.projectionMatrixInverse),
    phase,
  ) as THREE.Node<'float'>;
  const river = palaceRiver(ctx, fields, sunMap);
  const stone = galleryReflection(ctx, mineral);
  const polished = stone.apply(eye, ray, distance, frame);
  const daylight = sunAndSky(
    ray,
    eye,
    distance,
    polished.mul(ao),
    gather,
    t,
    sea,
    sun,
    noise,
    sampler(noise),
    shelter,
    sampler(shelter),
    fields.wake,
  ) as THREE.Node<'vec3'>;
  const wet = texture(drops.texture, screenUV);
  const withWater = daylight.mul(wet.a.oneMinus()).add(wet.rgb);
  const sceneColor = wisp.composite(eye, ray, distance, withWater);
  const exposure = uniform(params.exposure);
  // Fast wings write a negative material tag in the unused half of the HDR alpha range.
  const motion = uniform(0);
  const reactive = sceneColor.a.max(wet.a.mul(0.56)).max(frame.a.negate()).mul(motion);
  const film = temporal(ctx, vec4(sceneColor.rgb, reactive), exposure);

  const buffer = new THREE.Vector2();
  function resize() {
    renderer.getDrawingBufferSize(buffer);
    const full = Math.min(1, 2560 / Math.max(buffer.x, buffer.y));
    const scale = Math.min(0.936, 1592 / Math.max(buffer.x, buffer.y));
    opaque.setSize(
      Math.max(1, Math.round(buffer.x * full)),
      Math.max(1, Math.round(buffer.y * full)),
    );
    film.resize(opaque.width, opaque.height);
    river.resize(opaque.width, opaque.height);
    stone.resize(opaque.width, opaque.height);
    drops.setSize(opaque.width, opaque.height);
    clouds.setSize(
      Math.max(1, Math.round(buffer.x * scale * 0.5)),
      Math.max(1, Math.round(buffer.y * scale * 0.5)),
    );
    const draftScale = Math.min(0.649, 1152 / Math.max(buffer.x, buffer.y));
    draft.setSize(
      Math.max(1, Math.round(buffer.x * draftScale * 0.5)),
      Math.max(1, Math.round(buffer.y * draftScale * 0.5)),
    );
  }
  resize();
  const clear = new THREE.Color();
  let previous = 0;
  function render(time: number, seconds: number) {
    motion.value = Math.min(1, Math.abs(seconds - previous) * 138);
    previous = seconds;
    t.value = time;
    phase.value = film.begin();
    sea.value = params.cloudHeight;
    visible.value = visibleBanks(sea.value);
    quality.value = resolution.quality();
    exposure.value = params.exposure;
    river.render(seconds, film.toWorld);
    renderer.setRenderTarget(opaque);
    renderer.render(scene, camera);
    stone.render(film.toWorld);
    const active = resolution.draft() ? draft : clouds;
    layerSize.value.set(active.width, active.height);
    cloudColor.value = active.texture;
    renderer.setRenderTarget(active);
    quad.render(renderer);
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    renderer.setRenderTarget(drops);
    renderer.setClearColor(0, 0);
    renderer.render(waterScene, camera);
    renderer.setClearColor(clear, alpha);
    film.end();
  }
  return {
    render,
    resize,
    invalidate() {
      film.invalidate();
      river.invalidate();
      stone.invalidate();
    },
  };
}

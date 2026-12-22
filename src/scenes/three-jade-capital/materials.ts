import { type Finishes, reflectedLight } from './mineral';
import { patina } from './finish';
import { edgePenumbra, sunPenumbra } from './penumbra';
import { uvExtent } from './shade';
import {
  stairFoot,
  stairYaw,
  stepHeight,
  tread,
  halfLanding,
  flightLength,
  stairRise,
} from './layout';
import type { Footfall } from './footfall';
import { withBaseUrl } from '@app/paths';
import { proceduralBumpNormal } from '@engine/three/procedural-bump';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import {
  attribute,
  cameraViewMatrix,
  cameraPosition,
  cameraProjectionMatrix,
  screenSize,
  mix,
  normalize,
  normalWorldGeometry,
  varying,
  output,
  vec3,
  vec4,
  positionWorld,
  shadow,
  sampler,
  texture,
  uv,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { type CloudFields } from './cloud-field';
import { longShadows, diffuseShadow, sunDirection } from './solar';

// Project the pitch of the stair onto the sensor. Where a single pixel
// spans several steps, use the integrated reflectance of the whole flight.
const stairFilter = wgslFn(`
fn stairFootprint(p:vec3f,eye:vec3f,lens:mat4x4f,pixels:f32,id:f32)->vec4f{
  if(id<21.5||id>24.5){return vec4f(0.);}
  let direction=vec2f(${Math.sin(stairYaw)},${Math.cos(stairYaw)});
  let pitch=vec3f(direction.x*${tread},${stepHeight},direction.y*${tread});
  let view=eye-p;
  let contour=vec3f(direction.y,0.,-direction.x);
  let spacing=abs(dot(view,cross(pitch,contour)))/max(.001,length(cross(view,contour)));
  let area=spacing*lens[1][1]*.5*pixels/max(.7,length(view));
  let fade=1.-smoothstep(2.143,4.641,area);
  let at=p.xz-vec2f(${stairFoot[0]}.,${stairFoot[2]}.);
  let s=dot(at,direction);
  let flight=floor(s/${flightLength});
  let local=s-${flightLength}*flight-${halfLanding};
  let level=p.y-${stairFoot[1]}.-${stairRise}*flight;
  let slope=dot(view.xz,direction);
  let height=max(.001,view.y*${tread}-slope*${stepHeight});
  let solid=clamp(-slope*${stepHeight}/height,.0,1.);
  let phase=(view.y*local-slope*level)/height;
  // The projected riser is a pulse of width solid. As the treads approach
  // the pixel grid only its mean and first harmonic survive the footprint.
  let resolve=smoothstep(.884,1.983,area);
  let detail=1.-.436*sin(3.14159265*solid)*cos(6.2831853*(phase-solid*.5))*resolve;
  let cuts=phase*.25;
  let joint=1.-smoothstep(.021,.236,abs(fract(cuts+.5)-.5));
  let bands=1.-.169*joint+.046*cos(3.14159*cuts);
  let wear=mix(.978,bands,smoothstep(.132,.647,area));
  let lane=abs(dot(at,vec2f(direction.y,-direction.x)));
  let gutter=smoothstep(17.,20.,lane);
  let grain=.974+.039*cos(lane*1.57)+.067*sin(dot(at,direction)*.671+floor(lane*.369)*2.643);
  let wide=dot(at,direction)*.031;
  let shade=.96+.043*sin(wide+lane*.24)+.056*sin(wide*.54+lane*.09);
  return vec4f(vec3f(.316,.31,.304)*grain*wear*detail*shade*(1.+.096*gutter),fade);
}`);

const lattice = wgslFn(`
fn jadeLamp(uv:vec2f,id:f32,p:vec3f)->vec3f{
  let q=uv*vec2f(4.25,2.751);
  let grad=fwidth(q);
  if(abs(id-38.)<.25){return vec3f(4.37,1.304,.138)*(.829+.171*sin(19.17*p.y));}
  if(abs(id-23.)<.25){return vec3f(.061,.062,.081);}
  if(abs(id-21.)>.25&&abs(id-29.)>.25){return vec3f(.0);}
  let h=abs(fract(q)-.5);
  let bar=min(h.x,h.y);
  let paper=smoothstep(.043,.107,bar);
  let resolve=1.-smoothstep(.187,1.,max(grad.x,grad.y));
  let distance=length(h);
  let petal=smoothstep(.024,.071,abs(distance-.336));
  let cone=clamp(.194+.23*sin(.02676*p.x+.03941*p.z)+.123*sin(.273*p.x-.133*p.z),.0,.584);
  let wash=select(.0,.249+.093*sin(.31*p.x+.128*p.y),id>28.5);
  let lantern=vec3f(1.182,.463,.093)*pow(cone+wash,2.56);
  return (lantern+vec3f(.021,.071,.119))*mix(.397,paper*petal,resolve);
}`);

const engraving = wgslFn(`
fn ornament(st:vec2f,p:vec3f,material:f32,map:texture_2d<f32>,s:sampler)->vec4f {
  let kind=i32(round(material));
  let scale=vec2f(.494,-.494);
  let deltaX=dpdx(st)*scale;
  let deltaY=dpdy(st)*scale;
  let spot=length(fwidth(p));
  if(kind==28){return courtStone(p,spot);}
  if(kind==26){
    let stripe=abs(min(st.x,33.32-st.x)-2.493)-1.623;
    let line=1.-smoothstep(.018,.026+length(deltaX)+length(deltaY),abs(abs(stripe)-.08));
    let stone=mix(vec3f(.512,.531,.636),vec3f(1.189,1.193,1.184),smoothstep(-.019,.019,stripe));
    return vec4f(mix(stone,vec3f(1.273,1.061,.729),line),.0);
  }
  if(kind<18||kind>20){return vec4f(1.,1.,1.,0.);}
  let base=vec2f(select(.003,.503,kind==19),select(.497,.997,kind==20));
  let repeat=abs(fract(st*.5)*2.-1.);
  let uv=base+select(fract(st),repeat,kind==18||kind==20)*scale;
  let texel=textureSampleGrad(map,s,uv,deltaX,deltaY).rgb;
  let lum=dot(texel,vec3f(.269,.644,.087));
  let polish=select(.0032,.0115,kind==19);
  let aged=mix(1.053,1.469,smoothstep(.038,.51,spot));
  let reflected=select(select(aged,1.384,kind==20),1.215,kind==19);
  let copper=select(vec3f(1.),vec3f(.965,.919,.887),kind==18);
  return vec4f(max(.038+texel*reflected*copper,vec3f(.032)),lum*polish);
}`);

export async function loadOrnament({ disposables }: ThreeWebGPUContext) {
  const tex = disposables.track(
    await new THREE.TextureLoader().loadAsync(
      withBaseUrl('/assets/three-jade-capital/carvings.webp'),
    ),
  );
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const lampBounce = wgslFn(reflectedLight);

export function surfaces(
  { noise }: CloudFields,
  ornament: THREE.Texture,
  feet: Footfall,
  finishes: Finishes,
) {
  const stone = new THREE.MeshStandardNodeMaterial();
  const inlay = attribute('inlay', 'vec4');
  const color = varying(inlay.rgb.mul(inlay.rgb).mul(2));
  const finish = inlay.a.mul(255);
  const coords = uv().mul(uvExtent);
  const profile = texture(finishes.profile);
  const finishMap = (
    patina(
      positionWorld,
      normalWorldGeometry,
      coords,
      finish,
      noise,
      sampler(noise),
      texture(finishes.colour),
      profile,
      texture(finishes.lacquer),
      texture(finishes.scroll),
      sampler(profile),
    ) as THREE.Node<'mat3'>
  ).toVar();
  const colour = finishMap.mul(vec3(1, 0, 0));
  const slope = cameraViewMatrix.mul(vec4(finishMap.mul(vec3(0, 1, 0)), 0)).xyz;
  const map = finishMap.mul(vec3(0, 0, 1));
  const atlas = texture(ornament);
  const engraved = (
    engraving(coords, positionWorld, finish, atlas, sampler(atlas)) as THREE.Node<'vec4'>
  ).toVar();
  const coarse = (
    stairFilter(
      positionWorld,
      cameraPosition,
      cameraProjectionMatrix,
      screenSize.y,
      finish,
    ) as THREE.Node<'vec4'>
  ).toVar();
  const brass = engraved.a.mul(finish.greaterThan(27.5).select(1, 0));
  const bump = proceduralBumpNormal(map.x.add(engraved.a.sub(brass.mul(0.996))), 1);
  const up = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const pigment = mix(color.mul(engraved.rgb).mul(colour), coarse.rgb, coarse.w).toVar();
  stone.colorNode = pigment;
  stone.emissiveNode = coarse.w
    .oneMinus()
    .mul(lattice(coords, finish, positionWorld) as THREE.Node<'vec3'>)
    .add(lampBounce(positionWorld, normalWorldGeometry, pigment, map.y) as THREE.Node<'vec3'>);
  stone.normalNode = normalize(mix(bump.add(slope), up, coarse.w));
  stone.metalnessNode = mix(map.y, 0.784, brass);
  stone.roughnessNode = mix(map.z, 0.884, coarse.w);
  // The opaque target has a spare channel. Carry the actual surface finish
  // into the planar reflection pass, including every joint and dry patch.
  const polished = finish.sub(26).abs().lessThan(0.5).or(finish.sub(40).abs().lessThan(0.5));
  const glossMask = polished.select(map.z, output.a);
  stone.outputNode = vec4(output.rgb.mul(feet.shade), glossMask);
  const skyline = new THREE.MeshStandardNodeMaterial({ roughness: 0.65, metalness: 0.094 });
  skyline.colorNode = color;
  return { stone, skyline };
}

const borrowedLight = wgslFn(`
fn citySun(p:vec3f,eye:vec3f,atlas:texture_2d<f32>,s:sampler)->vec2f{
  let range=length(eye-p);
  let d=dot(p,vec3f(${sunDirection.toArray()}));
  var castByCourt=.0;
  if(range>35.&&range<1720.){
    castByCourt=scatteredShadow(p,d,atlas,s);
  }else if(range>=1720.){
    castByCourt=courtShadow(p,d,atlas,s);
  }
  let shade=castByCourt*smoothstep(35.,89.,range);
  let edge=mix(1.,3.43,smoothstep(120.,379.,range));
  return vec2f(1.-.921*shade,edge);
}
${longShadows}
${diffuseShadow}`);

export function morning(
  { scene, camera, renderer, disposables }: ThreeWebGPUContext,
  atlas: THREE.DataTexture,
  feet: Footfall,
) {
  const key = disposables.track(new THREE.DirectionalLight(0xffce94, 10.87));
  const edge = disposables.track(new THREE.DirectionalLight(0xffe8c9, 0.538));
  const bounce = new THREE.Vector3(-0.92, 0.61, 0.431).normalize();
  edge.castShadow = true;
  edge.shadow.camera.layers.set(1);
  edge.shadow.mapSize.set(1536, 1536);
  Object.assign(edge.shadow.camera, {
    left: -32,
    right: 32,
    top: 32,
    bottom: -32,
    near: 1,
    far: 118,
  });
  edge.shadow.camera.updateProjectionMatrix();
  edge.shadow.bias = -0.00018;
  edge.shadow.normalBias = 0.014;

  const fill = new THREE.HemisphereLight(0xacd4fc, 0xfbe2bc, 0.331);
  key.castShadow = true;
  key.shadow.autoUpdate = edge.shadow.autoUpdate = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {
    left: -68,
    right: 68,
    top: 68,
    bottom: -68,
    near: 2,
    far: 480,
  });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.00013;
  key.shadow.normalBias = 0.067;

  const depth = texture(atlas);
  const mask = (
    borrowedLight(positionWorld, cameraPosition, depth, sampler(depth)) as THREE.Node<'vec2'>
  ).toVar();
  // Three resolves an untyped ShadowNode to the RGB light filter during setup.
  const mainShadow = disposables.track(shadow(key)) as unknown as THREE.Node<'vec3'>;
  const bounceShadow = disposables.track(shadow(edge)) as unknown as THREE.Node<'vec3'>;
  Object.assign(key.shadow, {
    filterNode: sunPenumbra,
    shadowNode: mainShadow.mul(mask.x).mul(feet.direct),
  });
  Object.assign(edge.shadow, { filterNode: edgePenumbra, shadowNode: bounceShadow.mul(mask.y) });
  scene.add(key, key.target, fill, edge, edge.target);

  const width = 256,
    height = 128;
  const data = new Float32Array(width * height * 4);
  const color = new THREE.Color(),
    v = new THREE.Vector3();
  const sky = new THREE.Color(0.192, 0.429, 0.623);
  const horizon = new THREE.Color(0.924, 0.873, 0.816);
  const ground = new THREE.Color(0.359, 0.398, 0.458);
  const sun = new THREE.Color(1, 0.723, 0.471);
  const bank = new THREE.Color(1.046, 0.833, 0.577);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const phi = ((j + 0.5) / height - 0.5) * Math.PI;
      const a = ((i + 0.5) / width - 0.5) * Math.PI * 2;
      v.set(Math.cos(a) * Math.cos(phi), Math.sin(phi), Math.sin(a) * Math.cos(phi));
      const mu = Math.max(0, v.dot(sunDirection));
      color.copy(v.y > 0 ? sky : ground).lerp(horizon, Math.exp(-Math.abs(v.y) * 5.53));
      const beam = 2.376 * mu ** 14 + 92 * mu ** 966;
      // The bright cloud edge below the sun is reflected in the underside of the eaves.
      const billow = 0.019 * Math.cos(a * 19) + 0.017 * Math.sin(a * 33 + v.y * 41);
      const glow = Math.exp(-Math.abs(v.y + 0.067 + billow) * 12.7);
      const facing = Math.max(0, v.z * 0.46 - v.x * 0.717 - 0.315 * v.y);
      const light = glow * (0.824 + 1.832 * mu) + 1.674 * facing ** 8;
      color.r += beam * sun.r + light * bank.r;
      color.g += beam * sun.g + light * bank.g;
      color.b += beam * sun.b + light * bank.b;
      const offset = (j * width + i) * 4;
      color.toArray(data, offset);
      data[offset + 3] = 1;
    }
  const env = disposables.track(
    new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType),
  );
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.needsUpdate = true;
  scene.environment = env;
  scene.environmentIntensity = 0.407;
  const target = new THREE.Vector3();
  return () => {
    key.shadow.needsUpdate = edge.shadow.needsUpdate = true;
    camera.getWorldDirection(target).multiplyScalar(29).add(camera.position);
    target.multiplyScalar(4).round().multiplyScalar(0.25);
    key.position.copy(target).addScaledVector(sunDirection, 285);
    key.target.position.copy(target);
    edge.target.position.copy(camera.position).lerp(target, 0.47);
    edge.position.copy(edge.target.position).addScaledVector(bounce, 61);
  };
}

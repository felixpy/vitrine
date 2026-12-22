import { packStone } from './shade';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { disposeObject3D } from '@engine/three/dispose';
import { vapor, visibility } from './vapor';
import { whitewater } from './impact';
import { mist } from './mist';
import {
  getViewPosition,
  modelScale,
  positionView,
  screenUV,
  texture,
  smoothstep,
  normalWorld,
  positionLocal,
  positionWorld,
  sampler,
  uniform,
  uv,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { CloudFields } from './cloud-field';
import type { LoadedGLB } from '@engine/three/asset-loader';
import { galleryDepth, fountains as outlets } from './layout';
import { Masonry, surface as s } from './masonry';

const translucence = wgslFn(visibility);

const accelerate = wgslFn(`
fn fountain(p:vec3f,st:vec2f,t:f32)->vec3f{
  let a=st.x*6.283185;
  let age=st.y*8.;
  let q=age-t;
  let bend=1.-exp(-2.5*age);
  let spread=(.057+.072*age+.011*age*age)*bend;
  let lobe=sin(5.*a+q*2.52)+sin(3.*a-1.04*q)+.511*cos(12.*a+q*5.42);
  let ripple=.43*sin(17.*a+q*9.83)+.24*cos(29.*a-q*14.31);
  let wobble=vec3f(sin(2.41*q),.333*cos(9.*q),.665*cos(2.123*q));
  let offset=(1.63*lobe+ripple)*vec3f(sin(a),.0,-cos(a));
  return p+spread*(wobble+offset)+.026*bend*vec3f(sin(37.*a-25.1*q),.0,cos(23.*a-17.5*q));
}`);

const thread = wgslFn(`
fn waterVeil(st:vec2f,t:f32,n:vec3f,point:vec3f,eye:vec3f,sun:vec3f,noise:texture_3d<f32>,s:sampler)->vec4f{
  let a=st.x*6.283185;
  let elapsed=st.y*8.;
  let flight=elapsed-t;
  let breakup=smoothstep(.229,1.93,elapsed);
  let arc=vec2f(sin(a),cos(a));
  let span=.627+.271*smoothstep(.0,.995,elapsed);
  // Attenuate filaments once a pixel spans a whole streamlet.
  let width=max(.00001,fwidth(a));
  let bands=textureSampleLevel(noise,s,vec3f(arc*span,.328*flight),0.);
  let loci=vec3f(arc*2.796,1.106*flight)+(.113+.115*breakup)*(bands.grb-.5);
  let rivulets=mix(textureSampleLevel(noise,s,loci,0.),vec4f(.5),smoothstep(.025,.163,width));
  let strands=vec3f(arc*7.614,4.316*flight)+(.317+.135*breakup)*(rivulets.bga-.5);
  let spatters=mix(textureSampleLevel(noise,s,strands,0.),vec4f(.5),smoothstep(.011,.082,width));
  let spray=vec3f(arc*14.306,8.267*flight)+(.296+.31*breakup)*(spatters.bgr-.5);
  let turbulence=mix(textureSampleLevel(noise,s,spray,0.),vec4f(.5),smoothstep(.006,.047,width));
  let lather=textureSampleLevel(noise,s,vec3f(arc*6.04,7.218*flight)+.416*(rivulets.gbr-.5)+.252*(bands.brg-.5),0.);
  let froth=(lather.g-.5)*(1.-smoothstep(.017,.088,width));
  let d=normalize(eye-point);
  let surface=normalize(n+.487*(spatters.grb-.5)+.628*(rivulets.rbg-.5)+(.289+.217*breakup)*(turbulence.grb-.5));
  let rim=pow(max(.0,1.-abs(dot(surface,d))),5.);
  let fresnel=.0204+.9796*rim;
  let reflection=reflect(-d,surface);
  let spec=pow(max(.0,dot(reflection,sun)),201.);
  let glint=pow(max(.0,(turbulence.r-.42)*2.),3.);
  let upward=clamp(.412+.623*reflection.y,0.,1.);
  let sky=mix(vec3f(.157,.279,.329),vec3f(.619,.786,1.066),upward)
    +vec3f(2.427,1.476,.528)*exp(-5.37*abs(reflection.y))*pow(max(0.,dot(sun,reflection)),4.);
  let penetration=smoothstep(.021,.532,elapsed);
  let current=rivulets.g*.33+spatters.b*.22+bands.r*.24+lather.b*.21;
  let entrained=.297*bands.g+.263*rivulets.r+.179*spatters.b+.261*turbulence.r+(.13+.167*breakup)*froth;
  let jet=smoothstep(.213,.754,entrained);
  let air=smoothstep(.21,.757,entrained+.116*breakup+.188*smoothstep(.217,.608,current)-.203*exp(-elapsed*1.639));
  let back=max(.0,dot(-d,sun));
  let scatter=.22+.52*smoothstep(-.446,.883,dot(surface,sun))+.55*pow(back,4.);
  let foam=vec3f(.479,.627,.773)+vec3f(1.499,1.012,.587)*scatter*(.325+jet);
  let core=vec3f(.068,.136,.178)+vec3f(.111,.228,.269)*(.34+.66*current);
  let body=mix(core,foam,air);
  let gloss=(1.-.57*air)*fresnel;
  let spark=(.031+gloss*1.26)*29.*spec+glint*1.58;
  let color=(mix(body,sky,gloss)+vec3f(1.,.77,.528)*spark)*(.263+.737*penetration);
  let sheets=smoothstep(.211,.691,rivulets.g*.789+spatters.r*.279);
  let tear=smoothstep(.567,3.241,elapsed);
  let curl=textureSampleLevel(noise,s,vec3f(arc*.464,1.493*flight)+.197*(bands.grb-.5),0.);
  let delta=current+(.113+.091*breakup)*froth+.26*(bands.r-.5)+.29*(curl.b-.5);
  let gap=smoothstep(.318,.719,delta);
  let cohesion=(1.-tear*(1.-gap)*.992)*mix(1.,.38+.62*sheets,breakup);
  let opacity=smoothstep(.041,.713,length(eye-point))*(.464+.494*air+.247*fresnel)*cohesion;
  let face=smoothstep(.169,.719,abs(dot(d,n)));
  let veil=mix(1.,face*(.133+.728*gap),smoothstep(.936,3.57,elapsed));
  return vec4f(color,clamp(opacity*veil,.0,.992));
}`);

function curtain() {
  const b = new Masonry();
  b.sheet(112, 185, s.jade, (u, v) => {
    const a = u * Math.PI * 2,
      age = v * 8;
    const z = 4.25 + 1.15 * age + 7.59 * (1 - Math.exp(-age * 2.124));
    const y = -1.061 - 4.905 * age * age;
    const tilt = Math.atan2(9.81 * age, 1.15 + 16.121 * Math.exp(-age * 2.124));
    const normal = Math.cos(a) * (1.18 + age * 0.521 + age * age * 0.061);
    const r = 1.705 + age * 0.451 + age * age * 0.112;
    return [Math.sin(a) * r, y - Math.cos(tilt) * normal, z - Math.sin(tilt) * normal];
  });
  return b.finish();
}

function pedestal() {
  const b = new Masonry();
  const d = galleryDepth;
  b.block(-d * 0.5, -15, 0, d - 2, 6.8, 12.42, s.jade);
  b.block(-d * 0.5, -18.3, 0, d - 3, 0.893, 11.91, s.relief);
  b.block(-d * 0.5, -20, 0, d - 4, 2.81, 11.13, s.alabaster);
  const throat = 8.775;
  const vault = (v: number) => -34 + 11.94 * Math.sin(Math.PI * v);
  const axis = (v: number) => -d * 0.5 - throat * Math.cos(Math.PI * v);
  b.sheet(36, 1, s.weathered, (u, v) => [axis(u), vault(u), (v - 0.5) * 9.75], 0.76, 28, 9.75);
  for (const side of [-1, 1]) {
    const face = side * 4.875;
    b.sheet(
      36,
      1,
      s.jade,
      (u, v) => [axis(u), vault(u) * (1 - v) - 21.126 * v, face],
      (_u, v) => 0.96 - 0.31 * v,
      28,
      12,
      side < 0,
    );
    b.sweep(
      Array.from({ length: 37 }, (_, j) => [axis(j / 36), vault(j / 36), face]),
      0.361,
      s.alabaster,
    );
    const x = -d * 0.5 + (throat + 2.35) * side;
    b.block(x, -142, 0, 4.7, 242, 9.75, s.alabaster);
    b.block(x, -21.77, 0, 7.47, 1.74, 12.13, s.crane);
    b.block(x, -22.771, 0, 6.957, 0.417, 11.172, s.leaf);
    b.block(x, -24.199, 0, 6.32, 2.461, 10.775, s.crane);
    b.block(x, -25.456, 0, 6.007, 0.487, 10.619, s.jade);
    for (const k of [-1, 1]) {
      b.block(x, -141, k * 4.814, 5.39, 230, 1.36, s.jade);
      for (let i = -1; i <= 1; i++)
        b.block(x + 1.792 * i, -141, k * 5.55, 0.54, 230, 0.41, s.alabaster);
      b.turned(
        x + side * 2.22,
        k * 4.264,
        [
          [-254, 0.791, s.jade],
          [-29, 0.791, s.jade],
          [-26.364, 1.33, s.relief],
          [-25, 1.357, s.alabaster],
        ],
        12,
      );
    }
  }
  return b.finish();
}

function relief(asset: LoadedGLB, name: string) {
  const node = asset.getNode<THREE.Mesh>(name);
  if (!node?.isMesh || !node.geometry.hasAttribute('color'))
    throw new Error('Missing carved relief: ' + name);
  node.updateWorldMatrix(true, false);
  const g = node.geometry.clone().applyMatrix4(node.matrixWorld);
  const count = g.getAttribute('position').count;
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  const coordinates = g.getAttribute('uv');
  const position = g.getAttribute('position');
  for (let i = 0; i < count; i++) {
    const y = position.getY(i),
      z = position.getZ(i),
      x = position.getX(i);
    coordinates.setXY(i, Math.hypot(x / 2.74, (y + 1.2) / 2.38), z);
  }
  g.setAttribute('finish', new THREE.BufferAttribute(new Float32Array(count).fill(s.sculpture), 1));
  return g;
}

export function springs(
  ctx: ThreeWebGPUContext,
  stone: THREE.Material,
  fields: CloudFields,
  depth: THREE.DepthTexture,
  asset: LoadedGLB,
) {
  const { scene, camera } = ctx;
  const {
    noise,
    sun,
    air,
    shelter,
    deck: { body: light },
  } = fields;
  const time = uniform(0);
  const waterScene = new THREE.Scene();
  const level = uniform(0);
  const depthAt = getViewPosition(
    screenUV,
    texture(depth, screenUV).r,
    uniform(camera.projectionMatrixInverse),
  );
  const sliver = smoothstep(0, 0.297, positionView.z.sub(depthAt.z));
  const weather = uniform(0);
  const clearance = translucence(
    positionWorld,
    uniform(camera.position),
    level,
    weather,
    light,
    sampler(light),
    shelter,
    sampler(shelter),
    air,
    sampler(air),
  ) as THREE.Node<'float'>;
  const fade = sliver.mul(clearance);
  const drops = mist();
  const splash = whitewater(time, fade, fields);
  waterScene.add(splash);
  drops.material.opacityNode = drops.alpha.mul(fade);
  ctx.disposables.add(() => disposeObject3D(waterScene));
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.forceSinglePass = true;
  const age = time.div(modelScale.y.sqrt());
  material.positionNode = accelerate(positionLocal, uv(), age);
  const water = (
    thread(
      uv(),
      age,
      normalWorld,
      positionWorld,
      uniform(camera.position),
      sun,
      noise,
      sampler(noise),
    ) as THREE.Node<'vec4'>
  ).toVar();
  material.colorNode = water.rgb;
  material.opacityNode = water.a.mul(fade);

  const cloud = vapor(fields, age, depthAt, level, weather);
  const high = packStone(relief(asset, 'Dragon')),
    distant = packStone(relief(asset, 'Distant'));
  const base = packStone(pedestal());
  const fall = curtain();
  const fountains = outlets.map(({ at, yaw, scale, gallery }) => {
    const group = new THREE.Group();
    group.name = 'Dragon spring';
    group.position.set(...at);
    group.rotation.y = yaw;
    group.scale.setScalar(scale);
    function carve(g: THREE.BufferGeometry) {
      const mesh = new THREE.Mesh(g, stone);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    }
    const hero = carve(high),
      far = carve(distant);
    hero.layers.enable(1);
    hero.layers.enable(3);
    far.layers.enable(3);
    hero.updateWorldMatrix(true, false);
    if (gallery) {
      const pier = carve(base);
      pier.layers.enable(3);
      pier.position.y = 6.45;
      pier.rotation.y = -Math.PI * 0.5;
      pier.updateWorldMatrix(true, false);
    }
    const stream = new THREE.Mesh(fall, material);
    const plume = new THREE.Mesh(drops.geometry, drops.material);
    const spray = new THREE.Mesh(cloud.geometry, cloud.material);
    spray.renderOrder = 2;
    plume.renderOrder = 1;
    for (const mesh of [stream, plume, spray]) {
      mesh.position.copy(group.position);
      mesh.quaternion.copy(group.quaternion);
      mesh.scale.copy(group.scale);
      waterScene.add(mesh);
    }
    scene.add(group);
    return { group, hero, far, stream, plume, spray };
  });
  function update(seconds: number, height: number, wind: number) {
    weather.value = wind;
    time.value = drops.time.value = seconds;
    level.value = height;
    splash.visible = splash.position.distanceToSquared(camera.position) < 320 * 320;
    for (const { group, hero, far, stream, plume, spray } of fountains) {
      const d = group.position.distanceTo(camera.position);
      group.visible = d < 6000;
      hero.visible = d < Math.min(246, 132 * group.scale.y);
      far.visible = !hero.visible;
      stream.visible = d < 3000;
      plume.visible = d < 236;
      spray.visible = d < 2550;
    }
  }
  return { update, waterScene };
}

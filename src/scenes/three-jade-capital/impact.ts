import { attribute, cameraWorldMatrix, positionWorld, sampler, uv, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { CloudFields } from './cloud-field';
import { throwWater, streamSeeds, fountainsPerCycle } from './breakers';
import { foamGeometry } from './mist';
import { axisPoint, fountains, stairYaw, waterCourt } from './layout';

const { canal, level } = waterCourt;
export const riverCenter = axisPoint(0, canal, level);
const spout = fountains[0]!;
const seconds = Math.sqrt(((spout.at[1] - level) / spout.scale - 1.061) / 4.905);
const reach = (4.25 + 1.15 * seconds + 7.59 * (1 - Math.exp(-2.124 * seconds))) * spout.scale;
const impact = new THREE.Vector3(
  spout.at[0] + Math.sin(spout.yaw) * reach,
  level,
  spout.at[2] + Math.cos(spout.yaw) * reach,
);
const x = impact.x - riverCenter[0],
  z = impact.z - riverCenter[2];
export const riverHit = new THREE.Vector2(
  x * Math.cos(stairYaw) - z * Math.sin(stairYaw),
  x * Math.sin(stairYaw) + z * Math.cos(stairYaw),
);

const burst = `
fn worldPath(point:vec3f)->vec3f{
  let ax=vec2f(${Math.cos(stairYaw)},${Math.sin(stairYaw)});
  return vec3f(dot(ax,point.xz),point.y,dot(vec2f(-ax.y,ax.x),point.xz));
}
${throwWater}`;
const scatter = wgslFn(`
fn eject(grain:vec3f,stream:vec3f,uv:vec2f,t:f32,basis:mat4x4f)->vec3f{
  let period=flightTime(stream);
  let beat=t/period+stream.x+.128*(grain.x-.5);
  let age=period*fract(beat);
  let spread=(grain.y-.5)*.382;
  let speed=(grain.x-.5)*4.916+.481*sin(grain.z*167.);
  let center=splashPath(stream,floor(beat),age,spread,speed);
  let next=splashPath(stream,floor(beat),age+.01,spread,speed);
  let rise=.774+.489*grain.y+.161*cos(grain.x*113.);
  let impulse=vec3f(1.,rise,1.);
  let velocity=worldPath((next-center)*impulse)*100.;
  let axes=mat2x3f(basis[0].xyz,basis[1].xyz);
  let drift=velocity*axes;
  let v=normalize(drift+vec2f(.0001,.0002));
  let fine=grain.z>.173;
  let size=select((.05+.584*grain.z)*(1.182-.613*fract(beat)),.007+.036*pow(grain.z,4.),fine);
  let stretch=select(.031,.008,fine)*length(drift);
  let offset=vec2f(-v.y,v.x)*(uv.x-.5)*size+v*(uv.y-.5)*(size+stretch);
  return worldPath(center*impulse)+axes*offset;
}
${burst}`);
const foam = wgslFn(`
fn froth(grain:vec3f,stream:vec3f,uv:vec2f,t:f32,p:vec3f,noise:texture_3d<f32>,s:sampler)->vec4f{
  let age=fract(t/flightTime(stream)+stream.x+.128*(grain.x-.5));
  let edge=uv*2.-1.;
  let r=dot(edge,edge);
  let fine=grain.z>.173;
  let fade=smoothstep(.0,.06,age)*(1.-smoothstep(.72,1.,age));
  let sheen=pow(.5+.5*sin(12.41*t+grain.x*451.),5.);
  let f=p*.42+t*vec3f(.17,-.394,.06);
  let spray=textureSampleLevel(noise,s,f,0.);
  let blob=.54*spray.g+.46*spray.b;
  let life=smoothstep(.19,.69,blob);
  let tint=vec3f(.641,.877,1.092)+vec3f(1.,.821,.612)*(.17+.74*stream.z+sheen+1.41*(blob-.477));
  let profile=max(.0,1.-r);
  let alpha=select(.362*life*profile,profile*(.442+.527*sheen),fine);
  return vec4f(tint,alpha*fade);
}
${throwWater}`);

const rim = wgslFn(`
fn breakSheet(stream:vec3f,uv:vec2f,t:f32)->vec3f{
  let period=flightTime(stream);
  let beat=t/period+stream.x;
  let life=fract(beat);
  let angle=2.*uv.x-1.;
  let edge=1.-.411*angle*angle;
  let finger=.864+.201*sin(11.3*angle+81.4*stream.x)+.095*cos(31.*angle+7.8*stream.y);
  let arc=life*uv.y*edge*finger;
  let speed=.324*sin(7.4*angle+stream.y*51.);
  let delta=angle*(.142+.086*stream.x+.105*arc);
  let point=splashPath(stream,floor(beat),period*arc,delta,speed);
  return worldPath(point);
}
${burst}`);
const fragment = wgslFn(`
fn thinningSheet(stream:vec3f,uv:vec2f,t:f32,p:vec3f,sun:vec3f,noise:texture_3d<f32>,s:sampler)->vec4f{
  let phase=fract(t/flightTime(stream)+stream.x);
  let age=phase*uv.y;
  let rim=1.-smoothstep(.32,1.,abs(uv.x*2.-1.));
  let seed=vec3f(uv*vec2f(.487,.774)+stream.xy,phase*.247+stream.z);
  let mask=textureSampleLevel(noise,s,seed,0.);
  let pock=textureSampleLevel(noise,s,seed*3.27+.143*(mask.gbr-.5),0.);
  let clots=mask.g*.427+mask.r*.169+pock.g*.291+.113*pock.b;
  let aerated=smoothstep(.206,.676,clots+.07*rim-.4*age*age-.302*phase);
  let peel=1.-smoothstep(.446,.995,uv.y+.43*(mask.g-.5));
  let fade=smoothstep(.0,.091,phase)*(1.-smoothstep(.32,.812,phase));
  let norm=normalize(cross(dpdy(p),dpdx(p))+vec3f(.0000001));
  let beam=abs(dot(norm,sun));
  let shade=vec3f(.476,.738,1.011)+vec3f(1.,.805,.478)*(.17+.571*beam+.481*clots);
  return vec4f(shade*(.33+1.23*clots),rim*fade*peel*aerated*.912);
}
${throwWater}`);

export function whitewater(
  time: THREE.Node<'float'>,
  fade: THREE.Node<'float'>,
  { noise, sun }: CloudFields,
) {
  const group = new THREE.Group();
  group.position.copy(impact);
  const stream = attribute('burstSeed', 'vec3');
  function layer(
    g: THREE.InstancedBufferGeometry,
    position: THREE.Node,
    water: THREE.Node<'vec4'>,
    order: number,
  ) {
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 21);
    const material = new THREE.MeshBasicNodeMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    material.forceSinglePass = true;
    material.positionNode = position;
    const color = water.toVar();
    material.colorNode = color.rgb;
    material.opacityNode = color.a.mul(fade);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'Whitewater';
    mesh.renderOrder = order;
    group.add(mesh);
  }
  const strips = new THREE.PlaneGeometry(1, 1, 12, 7);
  const sheet = new THREE.InstancedBufferGeometry();
  sheet.setIndex(strips.index);
  sheet.setAttribute('position', strips.getAttribute('position'));
  sheet.setAttribute('uv', strips.getAttribute('uv'));
  sheet.setAttribute('burstSeed', streamSeeds(1));
  sheet.instanceCount = fountainsPerCycle;
  layer(
    sheet,
    rim(stream, uv(), time),
    fragment(stream, uv(), time, positionWorld, sun, noise, sampler(noise)) as THREE.Node<'vec4'>,
    3,
  );
  const count = 96;
  const grains = foamGeometry(fountainsPerCycle * count);
  grains.setAttribute('burstSeed', streamSeeds(count));
  const seed = attribute('grain', 'vec3');
  layer(
    grains,
    scatter(seed, stream, uv(), time, cameraWorldMatrix),
    foam(seed, stream, uv(), time, positionWorld, noise, sampler(noise)) as THREE.Node<'vec4'>,
    4,
  );
  return group;
}

import {
  createCappedHdrRenderTarget,
  type ThreeWebGPUContext,
} from '@engine/three/ThreeWebGPUViewport';
import { attribute, positionLocal, texture, uv, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { foamGeometry } from './mist';

export const fountainsPerCycle = 224;
export const foamReach = 28;

// A launch, its sheet, droplets and returning foam all use the same clock and azimuth.
// The third component of the seed determines the ballistic flight time.
export const throwWater = `
fn flightTime(stream:vec3f)->f32{
  return .596+1.159*stream.z*stream.z;
}
fn splashPath(stream:vec3f,launch:f32,age:f32,delta:f32,impulse:f32)->vec3f{
  let period=flightTime(stream);
  let start=(launch-stream.x)*period;
  let angle=6.283185*fract(stream.y+.381966*launch)+delta;
  let heading=vec2f(cos(angle),sin(angle));
  let spread=4.26+.519*sin(3.*angle-2.34*start)+.693*cos(5.*angle+1.317*start);
  let speed=3.35+3.08*stream.x+1.29*cos(start*1.631+4.52*angle)+impulse;
  let velocity=vec2f(-.536,.137);
  let radial=spread+speed*age/(1.+.31*age);
  let xz=heading*radial+velocity*age;
  return vec3f(xz.x,4.905*age*(period-age)+.081,xz.y);
}
`;

export function streamSeeds(batch: number) {
  const seeds = new Float32Array(fountainsPerCycle * batch * 3);
  let h = 3851;
  const random = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
  for (let i = 0; i < fountainsPerCycle; i++) {
    const seed = [random(), random(), random()];
    for (let j = 0; j < batch; j++) seeds.set(seed, (i * batch + j) * 3);
  }
  return new THREE.InstancedBufferAttribute(seeds, 3);
}

const drift = wgslFn(`
fn returningWater(stream:vec3f,generation:f32,uv:vec2f,time:f32)->vec3f{
  let period=flightTime(stream);
  let beat=time/period+stream.x;
  let cycle=floor(beat)-1.-generation;
  let t=(fract(beat)+generation)*period;
  let hit=splashPath(stream,cycle,period,0.,0.);
  let radial=normalize(hit.xz);
  let turn=vec2f(-radial.y,radial.x);
  let churn=radial*(1.17+.592*stream.y)*t/(1.+.667*t);
  let travel=vec2f(-.481,.084*sin(hit.x*.86))*t+churn;
  let size=(.612+.591*t)*(.913+stream.z*.353);
  let spot=uv*2.-1.;
  let p=hit.xz+travel+(radial*spot.x+turn*spot.y*1.431)*size;
  return vec3f(p.x,-p.y,0.);
}
${throwWater}`);
const residue = wgslFn(`
fn residue(stream:vec3f,generation:f32,uv:vec2f,time:f32)->vec3f{
  let period=flightTime(stream);
  let age=(fract(time/period+stream.x)+generation)*period;
  let p=uv*2.-1.;
  let amount=smoothstep(.0,.139,age)*exp(-age*1.167)*(1.-smoothstep(1.84,3.92,age));
  let lobe=max(.0,1.-dot(p,p));
  let spread=pow(lobe,1.63)*amount*(.638+stream.z*.94);
  return vec3f(spread,spread*(1.-smoothstep(.0,.58,age)),0.);
}
${throwWater}`);

// Evaluate the last landings directly so a cut to the river has the right foam history.
export function foamField(
  { renderer, disposables }: ThreeWebGPUContext,
  time: THREE.Node<'float'>,
) {
  const generations = 6;
  const count = fountainsPerCycle * generations;
  const g = disposables.track(foamGeometry(count));
  g.setAttribute('burstSeed', streamSeeds(generations));
  g.setAttribute(
    'generation',
    new THREE.InstancedBufferAttribute(
      Float32Array.from({ length: count }, (_, i) => i % generations),
      1,
    ),
  );
  g.deleteAttribute('grain');
  const material = disposables.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const seed = attribute('burstSeed', 'vec3'),
    past = attribute('generation', 'float');
  material.forceSinglePass = true;
  material.positionNode = (drift(seed, past, uv(), time) as THREE.Node<'vec3'>).add(
    positionLocal.mul(0.000001),
  );
  material.colorNode = residue(seed, past, uv(), time) as THREE.Node<'vec3'>;
  const screen = disposables.track(
    createCappedHdrRenderTarget(384, 384, 384, { depthBuffer: false }),
  );
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-foamReach, foamReach, foamReach, -foamReach, 0, 2);
  camera.position.z = 1;
  const saved = new THREE.Color();
  function render() {
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(saved);
    renderer.setRenderTarget(screen);
    renderer.setClearColor(0, 0);
    renderer.render(scene, camera);
    renderer.setClearColor(saved, alpha);
  }
  return { render, foam: texture(screen.texture) };
}

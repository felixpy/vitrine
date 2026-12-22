import { attribute, modelScale, positionLocal, uniform, uv, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';

const arc = wgslFn(`
fn fallingMist(grain:vec3f,uv:vec2f,t:f32)->vec3f{
  let seed=grain.x;
  let stream=grain.z<.22;
  let a=grain.y*6.283185;
  let splash=grain.z>.761;
  let part=fract(t/select(5.91,1.361,splash)+seed);
  let width=select(.006+.022*grain.z,.063+.189*grain.z,stream);
  let streak=select(.003+.0016*grain.z,.021+grain.z*.06,stream);
  let age=select(.236+5.91*part,.166+1.361*part,splash)+(uv.y-.5)*streak;
  let rim=1.-exp(-age*2.05);
  let drift=select(2.61*pow(grain.z,3.)+.73*grain.z,3.88*(grain.z-.688),splash);
  let z=4.25+1.15*age+7.59*(1.-exp(-2.124*age));
  let y=-1.127-4.905*age*age;
  let angle=a+age*.096+.107*sin(seed*351.+age*3.17);
  let spread=(1.433+age*(.686+drift)+.049*age*age);
  let crossSection=vec3f(sin(angle),select(.083*rim,-cos(angle)*exp(-age*.72)+.131,splash),-cos(angle)*rim);
  let tangent=vec3f(cos(angle),.0,sin(angle));
  let turbulence=.41*age*rim*(sin(131.*seed+age*5.1)+cos(age*1.74+seed*19.4));
  return vec3f(0.,y,z)+crossSection*(spread+rim*turbulence)
         +tangent*(uv.x-.5)*width*(1.+.713*age)+vec3f(.0,0.,.139*age*sin(seed*81.));
}`);
const drop = wgslFn(`
fn glint(seed:vec3f,uv:vec2f,t:f32)->vec4f{
  let sheet=seed.z<.22;
  let phase=fract(t/select(5.91,1.361,seed.z>.761)+seed.x);
  let fade=smoothstep(.0,.053,phase)*(1.-smoothstep(.73,.996,phase));
  let delta=2.*uv-1.;
  let soft=pow(max(.0,1.-dot(delta,delta)),1.66);
  let sparkle=pow(.5+.5*sin(11.4*t+seed.y*515.),4.);
  let strength=soft*select(.262+.683*sparkle,.146,sheet);
  let color=vec3f(1.01,1.24,1.49)+vec3f(1.,.932,.817)*(1.387*sparkle+.47*sin(seed.y*7.));
  return vec4f(color,clamp(strength*fade,0.,1.));
}`);

export function foamGeometry(count = 13760) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3),
  );
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  const drops = new Float32Array(count * 3);
  let k = 30197;
  const random = () => {
    k = (Math.imul(k, 1664525) + 1013904223) >>> 0;
    return k / 4294967296;
  };
  for (let i = 0; i < count; i++) drops.set([random(), random(), random()], i * 3);
  g.setAttribute('grain', new THREE.InstancedBufferAttribute(drops, 3));
  g.instanceCount = count;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -90, 15), 115);
  return g;
}

export function mist() {
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const time = uniform(0);
  const seed = attribute('grain', 'vec3');
  const age = time.div(modelScale.y.sqrt());
  const sparkle = drop(seed, uv(), age) as THREE.Node<'vec4'>;
  material.forceSinglePass = true;
  material.positionNode = (arc(seed, uv(), age) as THREE.Node<'vec3'>).add(
    positionLocal.mul(0.00001),
  );
  material.colorNode = sparkle.rgb;
  return { geometry: foamGeometry(), material, time, alpha: sparkle.a };
}

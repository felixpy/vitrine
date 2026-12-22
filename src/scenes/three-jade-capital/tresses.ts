import {
  attribute,
  cameraPosition,
  modelWorldMatrix,
  normalWorld,
  positionLocal,
  positionWorld,
  uv,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Visitor } from './costumes';
import { sunDirection } from './solar';

const breeze = wgslFn(`
fn hairWind(p:vec3f,uv:vec2f,flow:vec2f,model:mat4x4f,time:f32)->vec3f{
  let q=uv.y;
  let f=flow.y;
  let clock=time+dot(model[3].xz,vec2f(.754,.959));
  let phase=clock*1.47-q*6.7+.29*f;
  let wind=sin(phase)+.36*sin(clock*3.21-q*9.5+.91*f);
  let wave=cos(clock*1.82-q*7.+.18*f);
  return p+vec3f(.063*wind+.095,.012*wave,-.035-.027*wave)*flow.x*q*q;
}`);

const ribbons = wgslFn(`
fn hairFiber(uv:vec2f,tint:vec2f)->vec4f{
  let x=uv.x;
  let y=uv.y;
  let v=tint.y;
  let strand=x+.035*sin(y*13.1+.5*v)+.047*y*sin(7.5*y+v);
  let pixel=fwidth(strand);
  let grain=.5+.5*sin(159.*strand+v+2.35*sin(68.*strand+v));
  let tuft=.5+.5*cos(46.*strand+.43*sin(y*18.)+v);
  let fiber=mix(.5,grain,1.-smoothstep(.007,.041,pixel));
  let gloss=sin(strand*12.5+31.*y+v)+.387*sin(strand*83.+27.*y);
  let fall=smoothstep(.61,.996,y);
  let fringe=1.-smoothstep(.63,1.,abs(2.*x-1.));
  let density=fringe*(.34+.41*tuft+.498*fiber)*(1.-.804*fall);
  let color=vec3f(.028,.016,.019)*(.382+.732*fiber+.381*tuft)+vec3f(.008,.007,.01)*gloss;
  return vec4f(color,density);
}`);

const rim = wgslFn(`
fn hairRim(p:vec3f,eye:vec3f,n:vec3f,strand:vec4f)->vec3f{
  let key=vec3f(${sunDirection.toArray()});
  let v=normalize(p-eye);
  let edge=pow(max(0.,1.-abs(dot(v,n))),2.3);
  let mu=pow(max(.0,dot(v,key)),4.);
  let halfV=normalize(key-v+.00001);
  let lobe=exp(-72.*pow(abs(halfV.y-.155*halfV.z-.048),2.));
  let glint=smoothstep(.013,.052,strand.r)*lobe;
  return vec3f(1.,.604,.274)*(.043*glint+mu*(.117*glint+.31*edge+.167*max(.0,.673-strand.w)));
}`);

// A groom of overlapping hair cards. The roots follow the knot,
// the middle follows the spine, and the loose tips lag over the robe.
export function tresses(
  robe: Exclude<Visitor, 'pearl'>,
  floor: number,
  clock: THREE.Node<'float'>,
) {
  const positions: number[] = [],
    coords: number[] = [],
    data: number[] = [],
    indices: number[] = [];
  const joints: number[] = [],
    weights: number[] = [];
  const { smoothstep } = THREE.MathUtils;
  const hand = robe === 'indigo' ? 1 : -1;
  const crown = 0.891;
  const ends = robe === 'indigo' ? 0.679 : 1.046;
  const sweep = hand * 0.038;
  const columns = 5,
    rows = 19;
  for (let card = 0; card < 23; card++) {
    const first = positions.length / 3;
    const seed = card * 2.39996;
    const part = Math.cos(seed);
    const front = Math.sin(seed);
    const flyaway = card > 12;
    const length = ends * (0.86 + 0.135 * Math.cos(11.93 * seed) + (flyaway ? 0.028 : 0.0));
    const scale = flyaway ? 0.004 + 0.005 * (1 + front) : 0.039 + 0.019 * front;
    const twist = 0.987 * front;
    for (let row = 0; row <= rows; row++) {
      const t = row / rows;
      const v = length * t;
      const y = crown - v;
      const narrow =
        0.078 + 0.897 * smoothstep(v, 0, 0.317) * (1 - 0.664 * smoothstep(t, 0.439, 0.976));
      const puff = flyaway ? smoothstep(v, 0.156, 0.587) * 0.062 : 0;
      const x =
        (0.052 * narrow + puff) * part +
        sweep * t +
        0.011 * narrow * Math.sin(8.7 * t + 0.87 * part) +
        0.017 * t * Math.cos(7 * t + seed);
      const drop = smoothstep(v, 0, 0.175);
      const neck = 0.093;
      const back = 0.129;
      const z =
        -neck -
        (back - neck) * drop -
        0.048 * t * t +
        front * (0.023 * narrow + puff * 0.51) -
        0.012 * Math.sin(12.7 * t + 0.61 * seed) * narrow;
      const angle = twist + 0.56 * Math.sin(4.77 * t + seed);
      const width = scale * (1 - 0.74 * smoothstep(t, 0.58, 1)) * (0.39 + 0.61 * drop);
      const a = 1 - smoothstep(v, 0.072, 0.355),
        b = smoothstep(v, 0.454, 0.846);
      for (let column = 0; column <= columns; column++) {
        const u = column / columns,
          du = 2 * u - 1;
        const offset = du * width;
        positions.push(
          x + offset * Math.cos(angle),
          y - floor + 0.047 * offset,
          z + offset * Math.sin(angle) + du * offset * 0.352,
        );
        coords.push(u, t);
        data.push(ends, seed);
        joints.push(2, 1, 0, 0);
        weights.push(a, 1 - a - b, b, 0);
        if (row > 0 && column > 0) {
          const j = first + row * (columns + 1) + column,
            i = j - columns - 1;
          indices.push(i - 1, i, j, i - 1, j, j - 1);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  geometry.setAttribute('groom', new THREE.Float32BufferAttribute(data, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.548,
    alphaTest: 0.342,
  });
  const flow = attribute('groom', 'vec2');
  const shade = (ribbons(uv(), flow) as THREE.Node<'vec4'>).toVar();
  material.positionNode = breeze(positionLocal, uv(), flow, modelWorldMatrix, clock);
  material.colorNode = shade.rgb;
  material.opacityNode = shade.a;
  material.emissiveNode = rim(positionWorld, cameraPosition, normalWorld, shade);
  return { geometry, material };
}

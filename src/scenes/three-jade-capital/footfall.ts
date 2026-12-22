import { attribute, positionWorld, uniform, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { sunDirection } from './solar';
import type { Gait } from './gait';

// The hem and both soles occlude different treads. Evaluate them on the
// paving itself, where screen-space occlusion loses the back of a step.
const fall = wgslFn(`
fn soleShadow(p:vec3f,id:f32,a:mat4x4f,b:mat4x4f,c:mat4x4f,d:mat4x4f,e:mat4x4f)->f32{
  if((abs(id-13.)>.25&&abs(id-22.)>.25&&abs(id-26.)>.25)||a[0].w<=0.){return 1.;}
  return occludeFoot(p,a)*occludeFoot(p,b)*occludeFoot(p,c)*occludeFoot(p,d)*occludeFoot(p,e);
}
fn occludeFoot(p:vec3f,pose:mat4x4f)->f32{
  let v=p-pose[0].xyz;
  if(dot(v,v)>1.83||pose[0].w<=0.){return 1.;}
  let a=pose[1].xy;
  let local=vec3f(dot(v.xz,a),v.y,dot(v.xz,vec2f(-a.y,a.x)));
  let hem=(local+vec3f(0.,.011,.065))*vec3f(2.28,3.17,2.07);
  var ao=.382*exp(-dot(hem,hem));
  for(var j=2;j<=3;j++){
    let off=(local-pose[j].xyz)*vec3f(8.45,12.67,5.14);
    ao+=.429*exp(-dot(off,off));
  }
  return 1.-min(.684,ao)*pose[0].w;
}`);

// A robe is only a few pixels across, below the sun atlas' texel pitch.
// Test visibility along the sun ray at each actual tread and landing.
const morningShadow = wgslFn(`
fn movingShade(p:vec3f,a:mat4x4f,b:mat4x4f,c:mat4x4f,d:mat4x4f,e:mat4x4f)->f32{
  if(a[0].w<=0.){return 1.;}
  return lightAt(p,a)*lightAt(p,b)*lightAt(p,c)*lightAt(p,d)*lightAt(p,e);
}
fn lightAt(p:vec3f,pose:mat4x4f)->f32{
  let v=p-pose[0].xyz;
  if(pose[0].w<=0.||dot(v,v)>729.){return 1.;}
  let sun=vec3f(${sunDirection.toArray()});
  let span=-dot(v.xz,sun.xz)/dot(sun.xz,sun.xz);
  let at=v+sun*span;
  let y=at.y/pose[1].z;
  if(span<.14||y< -.06||y>1.12){return 1.;}
  let half=.128+.214*(1.-smoothstep(.0,.55,y))+.131*smoothstep(.141,.764,y)*(1.-smoothstep(.77,.88,y));
  let penumbra=.029+span*.006;
  let coverage=1.-smoothstep(max(.0,half-penumbra),half+penumbra,length(at.xz));
  let falloff=smoothstep(.142,.473,span)*(1.-smoothstep(9.,26.,span));
  let silhouette=coverage*(1.-smoothstep(.912,1.04,y))*smoothstep(-.059,.012,y);
  return 1.-.907*silhouette*falloff*pose[0].w;
}`);

export function footfall() {
  const near = Array.from({ length: 5 }, () => ({ d: Infinity, pose: new THREE.Matrix4() }));
  const [a, b, c, d, e] = near.map((n) => uniform(n.pose));
  const shade = fall(
    positionWorld,
    attribute('inlay', 'vec4').a.mul(255),
    a!,
    b!,
    c!,
    d!,
    e!,
  ) as THREE.Node<'float'>;
  const direct = morningShadow(positionWorld, a!, b!, c!, d!, e!) as THREE.Node<'float'>;
  function clear() {
    for (const entry of near) {
      entry.d = Infinity;
      entry.pose.elements[3] = 0;
    }
  }
  function place(
    at: THREE.Vector3,
    yaw: number,
    distance: number,
    scale: number,
    height: number,
    gait?: Gait,
  ) {
    if (distance > 430 || distance >= near[near.length - 1]!.d) return;
    const i = near.findIndex((n) => n.d > distance);
    for (let k = near.length - 1; k > i; k--) {
      const next = near[k]!,
        last = near[k - 1]!;
      next.d = last.d;
      next.pose.copy(last.pose);
    }
    const entry = near[i]!;
    entry.d = distance;
    const feet = entry.pose.elements;
    at.toArray(feet);
    feet[3] = 1 - THREE.MathUtils.smoothstep(distance, 279, 430);
    feet[4] = Math.cos(yaw);
    feet[5] = -Math.sin(yaw);
    feet[6] = height;
    for (const side of [0, 1]) {
      const j = 8 + side * 4;
      const foot = gait && (Math.abs(gait.index % 2) === side ? gait.standing : gait.swinging);
      feet[j] = (side ? -0.16 : 0.16) * scale;
      feet[j + 1] = foot ? foot.y - gait.root - 0.001 : 0;
      feet[j + 2] = (foot?.z ?? 0) + 0.021 * scale;
    }
  }
  return { shade, direct, clear, place };
}
export type Footfall = ReturnType<typeof footfall>;

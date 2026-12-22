import * as THREE from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraPosition,
  normalGeometry,
  positionGeometry,
  positionWorld,
  varyingProperty,
  vec3,
  wgslFn,
} from 'three/tsl';

// Torsion travels from the radius to the tips. The primaries lag behind
// the wrist and rotate edge-on during recovery.
const flight = wgslFn(`
fn flight(p:vec3f,n:vec3f,body:vec4f,attitude:vec4f)->mat3x3f{
  let cycle=body.w;
  let force=attitude.w;
  let span=abs(p.x);
  let side=sign(p.x);
  let root=clamp(span-.101,0.,.471);
  let hand=clamp(span-.572,0.,.237);
  let tips=max(.0,span-.809);
  let spanwise=smoothstep(.241,1.21,span);
  let trailing=1.-smoothstep(-.39,.18,p.z);
  let lift=.122+.171*(1.-force)+.856*force*sin(cycle);
  let wrist=-.057+.89*force*sin(cycle-.58-.21*trailing);
  let feather=-.155+1.04*force*sin(cycle-1.06-.46*trailing);
  let pivot=vec2f(min(.101,span),0.)
    +spin(vec2f(root,0.),lift)+spin(vec2f(hand,0.),wrist)+spin(vec2f(tips,0.),feather);
  let angle=mix(lift,wrist,smoothstep(.43,.667,span))+smoothstep(.7,1.12,span)*(feather-wrist);
  let bend=smoothstep(.073,.167,span);
  let spread=angle*bend;
  let chord=.32*spanwise*force*cos(cycle-.408);
  let foil=spin(p.yz-vec2f(.026,.082),chord);
  let q=vec3f((pivot+spin(vec2f(0.,foil.x),spread))*vec2f(side,1.)+vec2f(.0,.026),
    foil.y+.082-.105*spanwise*force*max(.0,cos(cycle-.32)));
  let tilted=spin(n.yz,chord);
  let turning=spin(vec2f(n.x*side,tilted.x),spread);
  let normal=vec3f(side*turning.x,turning.y,tilted.y);
  return mat3x3f(bank(q,attitude)+body.xyz,bank(normal,attitude),vec3f(0.));
}
fn spin(p:vec2f,a:f32)->vec2f{
  return cos(a)*p+sin(a)*vec2f(-p.y,p.x);
}
fn bank(p:vec3f,r:vec4f)->vec3f{
  let roll=spin(p.xy,r.z);
  let up=spin(vec2f(p.z,roll.y),r.y);
  let yaw=spin(vec2f(up.x,roll.x),r.x);
  return vec3f(yaw.y,up.y,yaw.x);
}`);

const down = wgslFn(`
fn down(n:vec3f,v:vec3f,sun:vec3f,pigment:vec3f,p:vec3f)->vec4f{
  let eye=normalize(v);
  let normal=normalize(n);
  let edge=pow(1.-saturate(dot(normal,eye)),2.);
  let day=dot(sun,normal);
  let fill=.56+.44*normal.y;
  let rim=pow(saturate(dot(-eye,sun)),12.);
  let vane=smoothstep(.108,.69,abs(p.x));
  let airfoil=smoothstep(.625,1.152,abs(p.x));
  let light=vec3f(.183,.257,.389)*(.521+.86*fill)
    +vec3f(2.35,1.32,.626)*max(.0,day);
  let gauze=vec3f(2.83,1.763,.918)*(.27+.73*rim)
    *(.31+.69*max(.0,-day))*(.11+vane*.741+.28*airfoil);
  let silk=(.93+.133*sin(109.*abs(p.x)+31.*p.z)*vane);
  let scattered=vec3f(1.121,.691,.313)*rim*edge*(.083+.31*pigment.g);
  let fringes=pow(saturate(.52+.48*cos(96.*p.z-33.*abs(p.x))),4.);
  let tips=(.131+.837*airfoil)*(.164+.78*edge+.139*fringes);
  let glint=vec3f(2.711,1.511,.58)*(.244+rim)*tips;
  let feathers=pigment*silk*(light+gauze+glint)+scattered;
  return vec4f(feathers,-1.);
}`);

export function plumage(sun: THREE.Node<'vec3'>) {
  const material = new THREE.NodeMaterial();
  const facing = varyingProperty('vec3', 'wings');
  const origin = attribute('arrival', 'vec4');
  const pose = attribute('attitude', 'vec4');
  material.positionNode = Fn(() => {
    const air = (
      flight(positionGeometry, normalGeometry, origin, pose) as THREE.Node<'mat3'>
    ).toVar();
    facing.assign(air.mul(vec3(0, 1, 0)));
    return air.mul(vec3(1, 0, 0));
  })();
  material.fragmentNode = down(
    facing,
    cameraPosition.sub(positionWorld),
    sun,
    attribute('color', 'vec3'),
    positionGeometry,
  );
  return material;
}

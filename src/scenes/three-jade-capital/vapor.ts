import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  frameId,
  modelWorldMatrixInverse,
  positionLocal,
  positionView,
  positionWorld,
  sampler,
  screenCoordinate,
  vec4,
  wgslFn,
} from 'three/tsl';
import type { CloudFields } from './cloud-field';
import { marineLayer, currents } from './cloud-sky';
import { shelterField } from './shelter';

export const visibility = `
fn waterVisibility(point:vec3f,eye:vec3f,sea:f32,t:f32,field:texture_3d<f32>,s:sampler,
  courts:texture_2d<f32>,cs:sampler,air:texture_3d<f32>,asamp:sampler)->f32{
  let source=point-vec3f(0.,sea,0.);
  let delta=eye-point;
  let d=length(delta);
  let local=fieldHeight(source.xz,sea,courts,cs).y;
  let altitude=source.y-local;
  // The jet throws off a veil of spray before it meets the denser bank.
  let fade=mix(1.,smoothstep(-55.,91.,altitude),smoothstep(76.,496.,d));
  if(d<19.||fade<.005){return fade;}
  let wind=windField(t);
  var density=0.;
  let steps=select(18,6,d<156.);
  var start=.0;
  for(var i=0;i<steps;i++){
    // Most cloud crossings are inside the first few metres of spray.
    let u=f32(i+1)/f32(steps);
    let stop=mix(u,u*u*u,.946*smoothstep(119.,981.,d));
    let step=(stop-start)*d;
    let p=source+delta*(.5*(stop+start));
    start=stop;
    let world=p+vec3f(0.,sea,0.);
    let ground=fieldHeight(world.xz,sea,courts,cs);
    let walk=ground.x-world.y;
    if(walk< -43.){continue;}
    let cell=bankPoint(p,ground.y);
    let q=weatherWind(cell,seaUV(cell),wind,true,air,asamp);
    let cover=ceiling(world,walk,t,air,asamp);
    var rho=textureSampleLevel(field,s,seaUV(q),0.).r-.5-.823*cover;
    if(rho>-.203&&rho<.39){
      rho=edgeDensity(eddyPoint(p,cell,q),rho,erosionFlowAt(t),.017,false,air,asamp);
    }
    let fog=smoothstep(8.,101.,ground.y-p.y)*smoothstep(6.,46.,walk);
    let gathered=smoothstep(-.145,.067,rho)*.014+.106*condensate(rho);
    density+=(gathered+.034*fog)*step;
    if(density>5.74){return 0.;}
  }
  return fade*exp(-density-.000225*d);
}
${marineLayer}
${currents}
${shelterField}`;
const spread = 0.362,
  drop = 216;
function envelope() {
  const box = new THREE.BoxGeometry(2, 2, 2);
  const p = box.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = drop * (p.getY(i) - 1) * 0.5;
    const radius = 7 - spread * y;
    p.setXYZ(i, radius * p.getX(i), y, 14 + radius * p.getZ(i));
  }
  return box;
}

const integrate = wgslFn(`
fn litSpray(origin:vec3f,exit:vec3f,sceneDepth:f32,localTime:f32,ndc:vec2f,frame:u32,view:vec3f,
  sun:vec3f,eye:vec3f,sea:f32,windTime:f32,n:texture_3d<f32>,s:sampler,field:texture_3d<f32>,f:sampler,
  courts:texture_2d<f32>,cs:sampler,air:texture_3d<f32>,asamp:sampler)->vec4f{
  // Clip the segment from the eye to the back face against the six planes of the fall.
  let b0=spraySides(origin);
  let b1=spraySides(exit);
  let wall=max(vec4f(0.),-b0/max(vec4f(.00001),b1-b0));
  let start=max(max(max(wall.x,wall.y),max(wall.z,wall.w)),
    max(origin.y/max(.00001,origin.y-exit.y),(-${drop}.-origin.y)/max(.00001,exit.y-origin.y)));
  let reach=min(1.,sceneDepth)-start;
  if(reach<=.0){return vec4f(0.);}
  let entrance=mix(origin,exit,start);
  let count=select(14,29,distance(origin,entrance)<186.);
  let step=(exit-origin)*reach/f32(count);
  let grain=fract(52.982*fract(dot(floor(ndc),vec2f(.06711056,.00583715))));
  let jitter=.5+.638*(fract(grain+f32(frame%1024u)*.61803399)-.5);
  var fog=0.;
  var moment=0.;
  var core=0.;
  for(var i=0;i<count;i++){
    let lane=f32(i)+jitter;
    let p=entrance+step*lane;
    let y=max(0.,-p.y-1.061);
    let age=sqrt(y/4.905);
    let arc=4.25+1.15*age+7.59*(1.-exp(-age*2.124));
    let wind=sin(localTime*.863-age*.943);
    let axis=p.xz-vec2f((.59*wind+.43)*age,arc+.036*y);
    let width=1.71+.671*age+.134*y;
    let flow=vec3f(axis.x,age*8.78-localTime*5.99,axis.y);
    let curl=textureSampleLevel(n,s,flow*.0085,0.);
    let drops=textureSampleLevel(n,s,flow*.027+.076*(curl.rbg-.5),0.);
    let puff=smoothstep(.33,.693,.56*curl.g+.24*drops.r+.20*drops.b);
    let radial=length(axis+width*(1.249*(curl.br-.5)+.555*(drops.gr-.5)))/width;
    let soft=1.-smoothstep(.213,1.679,radial);
    let taper=smoothstep(.523,2.432,age)*(1.-smoothstep(146.,215.,y));
    let center=p.xz-vec2f(.31*sin((age-localTime)*2.41),arc+.26*cos((age-localTime)*2.123));
    let radius=vec2f(1.705,1.18)+age*(vec2f(.573,.521)+age*vec2f(.086,.061));
    let k=center/radius;
    var thread=0.;
    if(dot(k,k)<2.47&&taper>.001){
      let fray=vec3f(center*.039,(age-localTime)*.643);
      let layer=textureSampleLevel(n,s,fray+.126*(drops.gbr-.5),0.);
      let fibers=textureSampleLevel(n,s,fray*5.61+.091*(layer.gbr-.5),0.);
      let weave=length(k+.689*(drops.br-.5)+.692*(layer.rg-.5));
      let weight=smoothstep(.273,.714,.34*layer.g+.31*drops.r+.35*fibers.g);
      thread=(1.-smoothstep(.32,1.33,weave))*taper*(.082+2.59*weight*weight);
    }
    core+=thread;
    let sample=soft*taper*(.041+1.407*puff*puff)/sqrt(width)+thread;
    fog+=sample;
    moment+=sample*lane;
  }
  if(fog<.00001){return vec4f(0.);}
  let hit=eye+view*(start+reach*moment/(f32(count)*fog));
  let mist=waterVisibility(hit,eye,sea,windTime,field,f,courts,cs,air,asamp);
  let forward=clamp(dot(normalize(view),sun),0.,1.);
  let phase=.233+.448*forward+.316*pow(forward,8.);
  let sunlit=vec3f(.336,.567,.917)+vec3f(7.982,4.621,1.548)*phase;
  let fade=mist*(1.-smoothstep(411.,3421.,length(hit-eye)));
  let spray=fade*(1.-exp(-fog*length(step)*.0187));
  let current=vec3f(.511,.78,1.027)+vec3f(1.684,1.117,.507)*(.236+.565*forward+.163*exp(-core*.048*length(step)));
  return vec4f(mix(sunlit,current,core/fog),spray);
}
fn spraySides(p:vec3f)->vec4f{
  let q=p.xz-vec2f(0.,14.);
  return 7.-${spread}*p.y+vec4f(q,-q);
}
${visibility}`);

export function vapor(
  { noise, sun, air, shelter, deck: { body: light } }: CloudFields,
  age: THREE.Node<'float'>,
  depth: THREE.Node<'vec3'>,
  level: THREE.Node<'float'>,
  wind: THREE.Node<'float'>,
) {
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const glow = (
    integrate(
      eye,
      positionLocal,
      depth.z.div(positionView.z),
      age,
      screenCoordinate,
      frameId,
      positionWorld.sub(cameraPosition),
      sun,
      cameraPosition,
      level,
      wind,
      noise,
      sampler(noise),
      light,
      sampler(light),
      shelter,
      sampler(shelter),
      air,
      sampler(air),
    ) as THREE.Node<'vec4'>
  ).toVar();
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
  });
  material.colorNode = glow.rgb;
  material.opacityNode = glow.a;
  return { geometry: envelope(), material };
}

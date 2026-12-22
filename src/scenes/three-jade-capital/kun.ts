import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import {
  Fn,
  attribute,
  cameraPosition,
  getViewPosition,
  modelWorldMatrixInverse,
  normalGeometry,
  positionGeometry,
  positionLocal,
  positionView,
  positionWorld,
  sampler,
  screenUV,
  texture,
  uniform,
  varyingProperty,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl';
import type { CloudFields } from './cloud-field';
import { marineLayer, currents, stairMist } from './cloud-sky';
import { shelterField } from './shelter';
import { swell, disturb } from './wake';
import { starlight } from './starlight';
import { kunLength, swim } from './passage';

// Integrate unit tangents along the vertebrae. A displacement wave would
// stretch the flukes at the bottom of each stroke.
const stroke = wgslFn(`
fn stroke(p:vec3f,n:vec3f,mask:vec3f,beat:f32,dive:f32,recovery:f32)->mat3x3f{
  let fin=mask.r;
  let signX=select(1.,-1.,p.x<0.);
  let hinge=vec3f(signX*.107,-.028,.187);
  let bank=fin*smoothstep(0.,.15,recovery);
  let port=select(0.,bank,p.x<0.);
  let pivot=p-hinge;
  let twist=port*(-.47+.228*recovery)*smoothstep(.094,.183,abs(p.x));
  let arm=vec3f(pivot.x,flap(pivot.yz,twist));
  let surface=vec3f(n.x,flap(n.yz,twist));
  let span=smoothstep(.102,.333,abs(p.x));
  let sweep=fin*(-.062+.081*sin(beat*.64-.65*span+signX*.42)+dive*.433)+port*(.333-.196*recovery);
  let reach=flap(vec2f(signX*arm.x,arm.z),sweep);
  let spread=fin*(-.07+signX*.092+.121*sin(beat*.67-.42-.87*span+signX*.64)+.037*dive)
             +bank*select(.218,-.146,p.x<0.);
  let crossSection=flap(vec2f(reach.x,arm.y),spread);
  var q=hinge+vec3f(signX*crossSection.x,crossSection.y,reach.y);
  let leading=flap(vec2f(signX*surface.x,surface.z),sweep);
  let blade=flap(vec2f(leading.x,surface.y),spread);
  var norm=vec3f(signX*blade.x,blade.y,leading.y);

  let joint=.107;
  let lengthBack=max(0.,joint-q.z)*(1.-fin);
  let root=q.z+lengthBack;
  let ds=lengthBack*.25;
  var spine=vec2f(root,0.);
  for(var i=0;i<4;i++){
    let a=spineFlex(ds*(.5+f32(i)),beat,dive);
    spine-=ds*vec2f(cos(a),sin(a));
  }
  let angle=spineFlex(lengthBack,beat,dive);
  let bladeEnd=smoothstep(.30,.398,-p.z)*smoothstep(.024,.145,abs(q.x));
  let fold=bladeEnd*(.093+.171*cos(beat-.59)-dive*(.173+.241*smoothstep(.114,.205,abs(q.x))));
  let cant=smoothstep(.131,.361,-p.z)*(1.-dive)*(.105+.072*cos(beat-1.14));
  q=vec3f(flap(q.xy,cant),q.z);
  norm=vec3f(flap(norm.xy,cant),norm.z);
  let yz=spine+flap(vec2f(0.,q.y),angle);
  q=vec3f(q.x,yz.y+fold*abs(q.x),yz.x);
  let nyz=flap(norm.zy,angle);
  norm=vec3f(norm.x-signX*fold*nyz.y,nyz.y,nyz.x);
  let turn=smoothstep(.012,.37,-p.z)*(.254+.126*sin(beat*.64-2.82))*(1.-dive);
  let aft=flap(q.xz+vec2f(0.,.259),turn);
  q=vec3f(aft.x,q.y,aft.y-.259);
  let normalXZ=flap(norm.xz,turn);
  norm=vec3f(normalXZ.x,norm.y,normalXZ.y);
  return mat3x3f(q,normalize(norm),vec3f(0.));
}
fn flap(p:vec2f,a:f32)->vec2f{
  return cos(a)*p+sin(a)*vec2f(-p.y,p.x);
}
fn spineFlex(lengthBack:f32,beat:f32,dive:f32)->f32{
  let a=smoothstep(.0,.507,lengthBack);
  let fluke=smoothstep(.424,.573,lengthBack);
  let arc=.418*a*sin(beat-5.13*lengthBack)+.173*fluke*sin(beat-7.48*lengthBack);
  return arc*(.456-.126*dive)+.116*a+(.294*a-.79*fluke)*dive+.056*fluke;
}`);

// The sky pass has already integrated the whole column through the clear
// parts of the animal. Only trace extinction in front of its skin here.
const mantle = wgslFn(`
fn mantle(p:vec3f,mask:vec3f,normal:vec3f,eye:vec3f,local:vec3f,sun:vec3f,world:vec3f,
  origin:vec3f,clip:f32,level:f32,t:f32,seconds:f32,weight:f32,skin:vec3f,up:vec3f,glow:f32,translucency:f32,
  field:texture_3d<f32>,s:sampler,courts:texture_2d<f32>,cs:sampler,
  air:texture_3d<f32>,asamp:sampler,noise:texture_3d<f32>,nt:sampler,wake:vec4f)->vec4f{
  let dx=dpdx(p);
  let dy=dpdy(p);
  if(clip<=.0){return vec4f(0.);}
  let delta=world-origin;
  let path=length(delta);
  let ground=wakeHeight(world.xz,level,courts,cs,wake);
  let low=smoothstep(-92.,-5.,world.y-ground.y-level);
  if(low<.001){return vec4f(0.);}
  let wind=windField(t);
  // Anchor the sample planes at the eye. Starting on the moving flipper
  // drags distant cloud samples across its edge and produces contour stripes.
  let ray=delta/path;
  var distance=.0;
  var optical=.0;
  let erosionFlow=erosionFlowAt(t);
  for(var i=0; i<96 && distance<path; i++){
    let pos=origin+ray*distance;
    let h=wakeHeight(pos.xz,level,courts,cs,wake);
    let samplePos=pos-vec3f(0.,level,0.);
    let altitude=samplePos.y-h.y;
    let passage=nearStair(samplePos,level);
    if(altitude>144.&&!passage){
      distance+=max(22.,(altitude-137.)*.903);
      continue;
    }
    let step=9.5+distance*.015+16.*smoothstep(1080.,1850.,distance)+13.*smoothstep(62.,143.,altitude);
    let stride=min(path-distance,select(step,10.5,passage));
    distance+=stride;
    let hit=pos+ray*(.5*stride);
    if(passage){
      optical+=updraft(hit,wind,level,air,asamp).x*stairExtinction*stride/cloudScale;
      if(optical>6.){return vec4f(0.);}
      if(altitude>146.){continue;}
    }
    let height=wakeHeight(hit.xz,level,courts,cs,wake);
    let walk=height.x-hit.y;
    if(walk< -46.){continue;}
    let sample=hit-vec3f(0.,level,0.);
    let fog=smoothstep(8.,101.,height.y-sample.y)*smoothstep(6.,46.,walk);
    let cell=bankPoint(sample,height.y);
    let q=weatherWind(cell,seaUV(cell),wind,true,air,asamp);
    var rho=textureSampleLevel(field,s,seaUV(q),0.).r-.5;
    if(rho>-.21){
      rho-=.823*ceiling(hit,walk,t,air,asamp);
      rho=edgeDensity(eddyPoint(sample,cell,q),rho,erosionFlow,.017,false,air,asamp);
    }
    let mist=.014*smoothstep(-.148,.033,rho)+.0029*smoothstep(-74.,32.,height.y-sample.y)*smoothstep(-15.,41.,walk);
    optical+=(mist+.0334*fog+.3088*condensate(rho))*stride;
    if(optical>6.){return vec4f(0.);}
  }
  let light=starlight(p,mask,normalize(normal),normalize(eye-local),normalize(sun),normalize(up),skin,dx,dy,seconds,glow,translucency,noise,nt);
  let trans=low*weight*exp(-optical)*smoothstep(0.,.85,clip);
  let haze=1.-exp(-.000071*path);
  let glare=pow(saturate(-dot(normalize(sun),normalize(eye-local))),5.);
  let airLight=mix(vec3f(.449,.533,.754),vec3f(1.241,.934,.612),glare);
  let opacity=light.a*trans;
  return vec4f(mix(light.rgb,airLight,haze)*opacity,opacity);
}
${marineLayer}
${currents}
${stairMist}
${shelterField}
${swell}
${starlight}`);

export function kun(
  { camera }: ThreeWebGPUContext,
  layer: THREE.Scene,
  geometry: THREE.BufferGeometry,
  pigment: THREE.Texture,
  fields: CloudFields,
  depth: THREE.DepthTexture,
) {
  const {
    sun,
    noise,
    air,
    shelter,
    deck: { body },
  } = fields;
  const time = uniform(0);
  const weather = uniform(0);
  const lift = uniform(0);
  const strength = uniform(0);
  const glow = uniform(0);
  const translucency = uniform(0);
  const beat = uniform(0);
  const dive = uniform(0);
  const recovery = uniform(0);
  // Write the nearest layer of premultiplied skin exactly once. Alpha is
  // resolved over the clouds later, after the fins have occluded the belly.
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    blending: THREE.NoBlending,
    depthTest: true,
    depthWrite: true,
  });
  const mask = attribute('color', 'vec3');
  const normal = varyingProperty('vec3', 'mantleNormal');
  material.positionNode = Fn(() => {
    const pose = (
      stroke(positionGeometry, normalGeometry, mask, beat, dive, recovery) as THREE.Node<'mat3'>
    ).toVar();
    normal.assign(pose.mul(vec3(0, 1, 0)));
    return pose.mul(vec3(1, 0, 0));
  })();
  const behind = getViewPosition(
    screenUV,
    texture(depth, screenUV).r,
    uniform(camera.projectionMatrixInverse),
  );
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const beam = modelWorldMatrixInverse.mul(vec4(sun, 0)).xyz;
  const up = modelWorldMatrixInverse.mul(vec4(0, 1, 0, 0)).xyz;
  material.fragmentNode = mantle(
    positionGeometry,
    mask,
    normal,
    eye,
    positionLocal,
    beam,
    positionWorld,
    cameraPosition,
    positionView.z.sub(behind.z),
    lift,
    weather,
    time,
    strength,
    texture(pigment).rgb,
    up,
    glow,
    translucency,
    body,
    sampler(body),
    shelter,
    sampler(shelter),
    air,
    sampler(air),
    noise,
    sampler(noise),
    fields.wake,
  );
  // Keep both flexed tips inside the bound even at the crest of the stroke.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.645);
  const whale = new THREE.Mesh(geometry, material);
  whale.name = 'Kun';
  geometry.computeBoundingBox();
  const extent = geometry.boundingBox!;
  whale.scale.setScalar(kunLength / (extent.max.z - extent.min.z));
  whale.renderOrder = -2;
  layer.add(whale);
  function update(
    seconds: number,
    tide: number,
    wind: number,
    nebula: number,
    transmission: number,
  ) {
    const pose = swim(seconds, tide);
    disturb(fields, seconds, pose);
    whale.visible = false;
    if (!pose) return;
    whale.position.set(pose.x, pose.y, pose.z);
    if (whale.position.distanceToSquared(camera.position) > 4720 ** 2) return;
    whale.rotation.set(-pose.pitch, pose.yaw, pose.roll, 'YXZ');
    whale.visible = true;
    time.value = seconds;
    weather.value = wind;
    lift.value = tide;
    strength.value = pose.strength;
    glow.value =
      nebula *
      (1 + 0.42 * THREE.MathUtils.smoothstep(pose.recovery, 0, 0.2) - 0.47 * pose.sounding);
    translucency.value = transmission;
    beat.value = pose.beat;
    dive.value = pose.sounding;
    recovery.value = pose.recovery;
  }
  return { update, whale };
}

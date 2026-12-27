import { wgslFn } from 'three/tsl';
import { elements } from './elements';
import { canopy, windWidth } from './wind';
import { groupMask, Medium, strengthBits, strengthMask } from '../../splats/relief';
import { projectEllipse, toPlate } from '../../splats/view';

export const project = wgslFn(/* wgsl */ `
fn projectPigment(data:vec4u,corner:vec2f,frame:vec4f,lens:vec4f,scope:vec4f,turn:vec2f,impacts:mat4x4f,wind:texture_2d<f32>)->mat4x4f{
  let paper=frame.xy;
  let t=frame.w;
  let view=i32(scope.z);
  let samplePos=vec2f(f32(data.x&65535u),f32(data.x>>16u))+.5*frame.z;
  let p=samplePos/paper*1024.;
  let color=unpack4x8unorm(data.y);
  let shape=unpack4x8unorm(data.z);
  let traits=unpack4x8unorm(data.w);
  let kind=(data.w>>${strengthBits}u)&7u;
  let under=f32((data.w>>15u)&1u);
  let group=(data.w>>8u)&${groupMask}u;
  let force=f32(data.w&${strengthMask}u)/${strengthMask}.;
  let reveal=smoothstep(0.,1.,turn.x);
  let hash=(data.x^(data.x>>12u))*0x9e3779b9u;
  let jitter=unpack4x8unorm((hash^(hash>>16u))*0x7feb352du)-.5;
  let d=color.a+jitter.z*.0038*reveal;
  let disparity=inverseDistance(d);
  let z=1./disparity;
  let angle=shape.z*6.2831853-3.14159265;
  let tangent=vec2f(cos(angle),sin(angle));
  let grain=traits.w-traits.z;
  var ink=color.rgb;
  var n=normalize(vec3f((shape.xy-.502)*vec2f(1.64,-1.64),.68));
  var motion=vec3f(0.);
  var next=vec3f(0.);
  let later=t+.08333;
  if(kind==${Medium.water}u || kind==${Medium.pad}u){
    let water=kind==${Medium.water}u;
    let fall=textureLoad(wind,vec2i(${windWidth - 1},2),0);
    let s=surface(p,t,impacts,fall,water);
    n=normalize(vec3f(-s.y*1.95,1.,.234-s.z*1.7));
    motion=heave(s,water)*force;
    if(view==4){next=heave(surface(p,later,impacts,fall,water),water)*force;}
    if(water){
      ink=mix(ink,reflectInk(p,s,ink,traits.z,grain,t,gardenLight(p,t,d)),force);
    }else{
      ink*=1.+.26*(s.y-s.z)+.19*(gardenLight(p,t,d)-.57);
    }
  }else if(kind==${Medium.cloud}u){
    motion=billow(p,t,d)*force;
    if(view==4){next=billow(p,later,d)*force;}
    let light=dot(n,normalize(vec3f(-.36,.72,.41)));
    n=normalize(n+vec3f(.025*motion.x,-.016*motion.y,0.));
    ink+=vec3f(.99,.85,.67)*(.0058*motion.z-light*.0018*motion.y)*
      (1.-smoothstep(.85,.99,traits.w));
  }else if(kind==${Medium.foliage}u||kind==${Medium.flower}u){
    let branch=foliage(p,wind,group,0,t,force,kind);
    motion=branch.xyz;
    if(view==4){next=foliage(p,wind,group,1,later,force,kind).xyz;}
    n=normalize(n+vec3f(branch.z*.25,-branch.x*.083,0.));
    let sky=gardenLight(p,t,d)-.54;
    ink*=1.+branch.w+sky*vec3f(.48,.394,.245)*(.63+.38*force);
  }

  // Unproject from the plate. The ellipsoid's long axis follows the local
  // brush tangent. Its third axis accounts for thickness in an oblique view.
  let pixel=1024./paper;
  let ray=(p-512.+jitter.xy*pixel*.268)/1090.;
  let shifted=vec3f((ray+motion.xy/1090.)*z,z+motion.z*.0011);
  let zoom=lens.z;
  let center=toPlate(shifted,lens,scope,turn);
  let wet=kind==${Medium.water}u || kind==${Medium.pad}u;
  let edge=select(shape.w,f32((data.z>>24u)&${groupMask}u)/${groupMask}.,under>0.);
  let sx=frame.z*(.465+.306*edge+under*select(.693,.35,wet));
  let sy=frame.z*(.463-.078*edge+under*select(.638,.28,wet));
  let a=vec2f(tangent.x,tangent.y)*pixel*sx;
  let b=vec2f(-tangent.y,tangent.x)*pixel*sy;
  var offset=ellipseOffset(a,b,n,z,shifted,lens,scope,turn,reveal,corner);
  let underOpacity=select(select(.077,.548,wet),.878,(data.z>>31u)==1u);
  var opacity=select(mix(.998,underOpacity,under),0.,kind==${Medium.subject}u);
  if(view==2){
    ink=vec3f(.034+.956*pow(d,.72));
  }else if(view==3){
    ink=n*.5+.5;
  }else if(view==4){
    ink=motionTint((next.xy-motion.xy)*12.,traits.z);
  }
  opacity*=1.-under*reveal;
  offset*=1.-.31*reveal;
  ink*=1.+.2*reveal;
  let crisp=clamp(grain,-.23,.23)*select(.28,.06,kind==${Medium.water}u)*(1.-under);
  if(view==0 || view==5){ink+=vec3f(crisp*(1.-reveal));}
  if(kind==${Medium.still}u && group!=0u && view==0 && under==0.){
    // A white core has little headroom. Fade the painted rays into the sky
    // on the ebb and light their softer edges together on the crest.
    let phase=f32(group)*2.399963;
    let beat=t*(2.53+.62*sin(phase*3.71));
    let pulse=.72*sin(beat+phase)+.19*cos(1.71*beat-1.3*phase)+.09*sin(2.71*beat+.44*phase);
    let fade=.72*(1.-smoothstep(-.81,.08,pulse))*smoothstep(0.,.13,force);
    let gleam=.94*smoothstep(.08,.94,pulse)*force*(2.-force);
    let shade=max(ink-vec3f(.13,.16,.14),vec3f(0.))*fade;
    let light=max(vec3f(1.08,1.02,.95)-ink,vec3f(0.))*gleam;
    ink+=(light-shade)*smoothstep(0.,.4,t)*(1.-reveal);
  }
  var location=center+offset;
  if(view==1 && reveal==0.){
    location=(p-512.+scope.xy)*zoom+corner*pixel*.5*frame.z*zoom;
    opacity=1.-under;
    ink=color.rgb;
  }
  let clip=vec4f(location*vec2f(1.,-1.)/512.,.96-d*.92,1.);
  return mat4x4f(clip,vec4f(clamp(ink,vec3f(0.),vec3f(1.)),opacity),vec4f(corner,0.,0.),vec4f(0.));
}
${elements}
${canopy}
${toPlate}
${projectEllipse}
`);

import { wgslFn } from 'three/tsl';
import { splatMaterial } from '../../splats/material';
import { groupMask, Medium, strengthBits, strengthMask } from '../../splats/relief';
import { projectEllipse, toPlate } from '../../splats/view';
import { brook } from './brook';
import { shoal } from './shoal';
import { blossomBit, headingBias, headingStep, pitchX, pitchY, rootBias } from './roots';
import { motionStep, windSize } from './wind';

// A flat core keeps the mark under the sitter's brim and the small squares
// of sunlight intact. Only the fringe contributes fractional coverage.
const square = wgslFn(/* wgsl */ `
fn pixelInk(color:vec4f, q:vec2f, mode:f32, tilt:f32)->vec4f{
  if(mode==1. && tilt==0.){return color;}
  let edge=1.-smoothstep(vec2f(.24),vec2f(.78),abs(q));
  return vec4f(color.rgb,color.a*edge.x*edge.y);
}`);
export const pixelMaterial = splatMaterial(square);

const wind = /* wgsl */ `
fn pivot(p:vec2f,group:u32,h:u32)->vec2f{
  let spacing=vec2f(${pitchX}.,${pitchY}.);
  return (floor(p/spacing)+vec2f(f32(group&${blossomBit - 1}u)-${rootBias}.,f32(h)))*spacing;
}

fn bow(p:vec2f,root:vec2f,flower:bool,t:f32,air:texture_2d<f32>,row:i32)->vec4f{
  let cell=clamp(vec2i(root*(${windSize}./1024.)),vec2i(0),vec2i(${windSize - 1}));
  let wind=textureLoad(air,cell+vec2i(0,${windSize}*row),0);
  let v=p-root;
  let hash=u32(root.x+128.)*0x9e3779b9u+u32(root.y)*0x85ebca6bu;
  let variation=unpack4x8unorm((hash^(hash>>16u))*0x7feb352du);
  let phase=variation.x*6.283;
  let tip=sin(phase+(4.12+variation.y*1.3)*t+.46*wind.w);
  let recoil=wind.x-wind.y;
  let push=select(wind.x+.126*recoil,wind.y-.2*recoil,flower);
  let near=clamp(root.y/1024.,0.,1.);
  let lever=select(1.,.52+.48*smoothstep(0.,22.,-v.y),flower);
  let margin=smoothstep(0.,36.,min(root.x+12.,1036.-root.x));
  let turn=push*(.25+.119*near)+.031*wind.w+.022*tip;
  let angle=lever*margin*select((.90+.24*variation.z)*turn,wind.z,flower);
  let d=vec2f(cos(angle),sin(angle));
  let delta=vec2f(dot(v,vec2f(d.x,-d.y)),dot(v,d.yx))-v;
  let light=select(.23,.096,flower)*(.85*push+.66*recoil+.11*wind.w+.075*tip);
  return vec4f(delta,angle,light*margin-select(.115,.018,flower));
}
`;

export const projectBrook = wgslFn(/* wgsl */ `
fn projectBrook(data:vec4u,corner:vec2f,frame:vec4f,lens:vec4f,scope:vec4f,turn:vec2f,
  air:texture_2d<f32>,hits:mat4x4f,fish:mat4x4f,swimming:mat4x4f)->mat4x4f{
  let pixel=1024./frame.xy;
  let p=(vec2f(f32(data.x&65535u),f32(data.x>>16u))+.5*frame.z)*pixel;
  let color=unpack4x8unorm(data.y);
  let shape=unpack4x8unorm(data.z);
  let traits=unpack4x8unorm(data.w);
  let kind=(data.w>>${strengthBits}u)&7u;
  let under=(data.w & 32768u)!=0u;
  let group=(data.w>>8u)&${groupMask}u;
  let h=data.w&${strengthMask}u;
  let view=i32(scope.z);
  let t=frame.w;
  let reveal=smoothstep(0.,1.,turn.x);
  let d=color.a;
  if(view==1 && reveal==0.){
    let pos=(p-512.+scope.xy+corner*pixel*.5*frame.z)*lens.z;
    return mat4x4f(vec4f(pos*vec2f(1.,-1.)/512.,.96-d*.92,1.),vec4f(color.rgb,select(1.,0.,under)),vec4f(0.),vec4f(0.));
  }
  let wet=kind==${Medium.water}u||kind==${Medium.pad}u;
  let raised=kind==${Medium.stroke}u;
  let grain=clamp(traits.w-traits.z,-.25,.25);
  var ink=color.rgb;
  var motion=vec2f(0.);
  var next=vec2f(0.);
  var angle=0.;
  let relief=(shape.xy-.502)*vec2f(.78,-.78);
  var n=normalize(vec3f(relief+vec2f(0.,.23),1.));
  let later=t+${motionStep};
  if(raised && !under){
    let root=pivot(p,group,h);
    let heavy=(group&${blossomBit}u)!=0u;
    let pose=bow(p,root,heavy,t,air,0);
    motion=pose.xy;
    angle=pose.z;
    ink*=1.+pose.w*vec3f(1.17,1.,.76);
    let tip=p-root+motion;
    let lean=tip.x/max(9.,length(tip));
    n=normalize(vec3f(relief*.77+vec2f(lean*.63+angle,.22-abs(lean)*.34),.82));
    if(view==4){next=bow(p,root,heavy,later,air,1).xy;}
  }else if(kind==${Medium.foliage}u){
    // Low blades stay planted. Light reaches the edge of a painted mark
    // as taller blades turn away, without translating the ground.
    let cell=clamp(vec2i((p+relief*12.)*(${windSize}./1024.)),vec2i(0),vec2i(${windSize - 1}));
    let breeze=textureLoad(air,cell,0);
    let gap=.94*breeze.x+.47*(breeze.x-breeze.y)-.23;
    let catchLight=.048+.128*smoothstep(-.035,.118,grain);
    ink*=1.+catchLight*gap*vec3f(1.14,1.,.67);
    n=normalize(n+vec3f(.205,-.074,0.)*gap);
  }else if(wet){
    let heading=(f32(group)-${headingBias}.)*${headingStep};
    let dir=vec2f(sin(heading),cos(heading));
    let pad=kind==${Medium.pad}u;
    let strength=f32(h)/${strengthMask}.;
    let w=current(p,t,dir,hits,pad);
    motion=floatMark(w,dir,strength,pad);
    n=normalize(vec3f(-w.y*strength*1.92,1.,.57-w.z*strength*1.35));
    if(view==4){
      next=floatMark(current(p,later,dir,hits,pad),dir,strength,pad);
      ink=motionTint((next-motion)/${motionStep},traits.z);
      if(!pad){ink=beneath(p,t,w,d,ink,fish,swimming,view);}
    }else if(pad){
      ink*=1.+(.25*w.y-.44*w.z)*strength;
      angle=.12*w.x*strength;
    }else{
      let bed=beneath(p,t,w,d,ink,fish,swimming,view);
      ink=mix(ink,silver(w,bed,traits.z,grain,d),strength);
    }
  }
  let z=1./inverseDistance(d);
  let shifted=vec3f((p-512.+motion)*z/1090.,z);
  let center=toPlate(shifted,lens,scope,turn);
  let a=cos(angle);
  let b=sin(angle);
  let size=pixel*select(select(.417,.39,raised),.842,under);
  let ax=size*vec2f(a,b);
  let ay=size*vec2f(-b,a);
  let oriented=vec2f(dot(corner,vec2f(a,-b)),dot(corner,vec2f(b,a)));
  let offset=ellipseOffset(ax,ay,n,z,shifted,lens,scope,turn,reveal,oriented)*(1.-.36*reveal);
  let pos=center+offset;
  let opacity=select(1.,select(.86,0.,raised)*(1.-reveal),under);
  if(view==2){ink=vec3f(.034+.956*pow(d,.72));}
  else if(view==3){ink=n*.5+.5;}
  else if(view==4){if(!wet){ink=motionTint((next-motion)/${motionStep},traits.z);}}
  else if(!wet && !under){ink+=clamp(grain,-.19,.19)*select(.17,.42,raised);}
  let clip=vec4f(pos*vec2f(1.,-1.)/512.,.96-d*.92,1.);
  return mat4x4f(clip,vec4f(clamp(ink*(1.+.17*reveal),vec3f(0.),vec3f(1.)),opacity),vec4f(0.),vec4f(0.));
}
${wind}
${brook}
${shoal}
${toPlate}
${projectEllipse}
`);

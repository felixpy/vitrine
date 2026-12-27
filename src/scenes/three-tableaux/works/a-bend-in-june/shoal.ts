import { track } from './path';
import { motionStep } from './wind';

// Swimming upstream, the fish turn away from the exposed shelf before
// crossing the deep reflection. Interpolate the spine path, not its yaw.
const reach = [
  [1060, 876],
  [944, 842],
  [830, 851],
  [735, 829],
  [641, 804],
  [578, 767],
  [500, 728],
  [403, 666],
  [329, 560],
  [278, 471],
  [326, 393],
  [413, 335],
  [506, 288],
] as const;

const sat = (x: number) => Math.max(0, Math.min(1, x));

function swim(t: number, i: number) {
  const clock = (t + 5.37 - i * 1.16) % 19.5;
  const phase = clock * 1.57 + i * 2.2;
  const s =
    1 +
    Math.min(
      9.95,
      Math.max(0, 0.602 * clock + 0.095 * Math.sin(phase) + 0.016 * Math.sin(4.06 * clock - i)),
    );
  const lateral = (i === 0 ? -4 : i === 1 ? 27 : -26) + 11 * Math.sin(0.87 * clock + 3.2 * i);
  const dx = track(reach, s + 0.02, 0) - track(reach, s - 0.02, 0);
  const dy = track(reach, s + 0.02, 1) - track(reach, s - 0.02, 1);
  const yaw = Math.atan2(dy, dx);
  const x = track(reach, s, 0) - Math.sin(yaw) * lateral;
  const y = track(reach, s, 1) + Math.cos(yaw) * lateral;
  const fade = sat(clock / 1.9) * sat((16.45 - clock) / 2.1);
  const light = 0.84 + 0.11 * Math.sin(1.27 * clock + i) + 0.05 * Math.cos(0.76 * phase);
  return { x, y, yaw, visibility: fade * light };
}

export function koiPose(t: number, i: number, hits: ArrayLike<number>) {
  const fish = swim(t, i);
  let ax = 0,
    ay = 0;
  for (let j = 0; j < hits.length; j += 4) {
    const age = t - hits[j + 2]!;
    if (!hits[j + 3] || age < 0 || age >= 1.8) continue;
    // Choose the escape direction once. A fish passing the touch point
    // must not reverse its kick midway through the reaction.
    const start = swim(hits[j + 2]!, i);
    const a = start.x - hits[j]!,
      b = start.y - hits[j + 1]!;
    const fear =
      Math.exp(-(a * a + b * b) / 11700) * Math.sin((Math.PI * age) / 1.8) * (1 - age / 1.8) ** 2;
    const bearing = Math.hypot(a, b) < 4 ? start.yaw + (i === 1 ? -1 : 1) * 0.66 : Math.atan2(b, a);
    ax += fear * Math.cos(bearing);
    ay += fear * Math.sin(bearing);
  }
  const kick = Math.min(0.42, Math.hypot(ax, ay));
  const bearing = Math.atan2(ay, ax);
  fish.x += 64 * kick * Math.cos(bearing);
  fish.y += 64 * kick * Math.sin(bearing);
  fish.yaw += 1.67 * kick * Math.sin(bearing - fish.yaw);
  return fish;
}

export function school(t: number, hits: ArrayLike<number>, pose: number[]) {
  for (let i = 0; i < 3; i++) {
    const fish = koiPose(t, i, hits);
    pose[i * 4] = fish.x;
    pose[i * 4 + 1] = fish.y;
    pose[i * 4 + 2] = fish.yaw;
    pose[i * 4 + 3] = fish.visibility;
  }
}

// Pigment below the water. The same slopes that catch the sunlight
// displace the visible body, and the surface is developed over it last.
export const shoal = /* wgsl */ `
// Keep the islands of colour in the coordinates of the flexing spine.
fn koiPigment(i:i32,u:f32,v:f32,edge:f32)->vec3f{
  let ivory=vec3f(1.,.964,.854);
  let vermilion=vec3f(.993,.26,.074);
  if(i==1){
    let gold=mix(vec3f(.864,.423,.051),vec3f(1.,.772,.22),smoothstep(.08,.38,u));
    return mix(gold,ivory,.6*smoothstep(.036,.123,abs(v))+.3*smoothstep(.62,.82,u));
  }
  let s=u+.022*sin(35.*v+12.*u)+.013*cos(61.*v-21.*u);
  let crown=length(vec2f(s-.158,.95*v+.012))-.105;
  let saddle=length(vec2f(.9*(s-.423),v-.056))-.107;
  let spot=length(vec2f(s-.662,v+.043))-.078;
  let red=min(crown,min(saddle,spot));
  let base=mix(ivory,vermilion,1.-smoothstep(-edge,edge,red));
  if(i==0){return base;}
  let sumi=min(length(vec2f(s-.325,v+.077))-.081,length(vec2f(s-.575,v-.051))-.087);
  return mix(base,vec3f(.102,.116,.105),1.-smoothstep(-edge,edge,sumi));
}

fn beneath(p:vec2f,t:f32,w:vec4f,d:f32,ink:vec3f,school:mat4x4f,future:mat4x4f,view:i32)->vec3f{
  let refracted=p+vec2f(w.y*6.,w.z*4.5)+vec2f(.29,.22)*w.x;
  for(var i=0;i<3;i++){
    let f=school[i];
    let r=refracted-f.xy;
    if(f.w<=0.||dot(r,r)>1444.){continue;}
    let seed=f32(i);
    let span=(51.-seed*5.)*(.45+.81*d);
    let direction=vec2f(cos(f.z),sin(f.z));
    let side=vec2f(-direction.y,direction.x);
    let u=.39-dot(r,direction)/span;
    if(u<-.085||u>1.035){continue;}
    let beat=t*(8.26+seed*.94)+seed*3.7+.63*sin(3.7*t+seed);
    let bend=.109*u*u*u*sin(beat-u*5.23)+.009*sin(beat-u*3.72);
    let v=dot(r,side)/span-bend;
    let edge=.86/span;
    let hump=(u-.408)/.408;
    let radius=.019+.11*sqrt(max(0.,1.-hump*hump))*(1.36-1.39*u);
    let flank=1.-smoothstep(-edge,edge,max(abs(v)-radius,max(-u,u-.808)));
    let fork=max(abs(v)-.023-.426*(u-.748),max(.748-u,u-.919-.63*abs(v)));
    let tail=1.-smoothstep(-edge,edge,fork);
    let sweep=.79+.22*sin(beat*.56+sign(v)*.6);
    let fan=vec2f((u-.197-sweep*abs(v))/.064,(abs(v)-.141)/.073);
    let fin=1.-smoothstep(.62,1.38,dot(fan,fan));
    let mask=max(flank,max(.72*tail,.62*fin));
    if(view==4){
      if(mask<=0.){continue;}
      return mix(ink,motionTint((future[i].xy-f.xy)/${motionStep},.44),mask*min(1.,f.w*2.));
    }
    let shade=vec2f((u-.35+dot(direction,vec2f(.036,.068)))/.49,
                    (v-dot(side,vec2f(.036,.068)))/.172);
    let shadow=1.-smoothstep(.28,1.18,dot(shade,shade));
    if(max(mask,shadow)<=0.){continue;}
    let roll=.32*sin(2.56*t+seed+u*3.8);
    let rim=clamp(v/radius,-1.,1.);
    let light=1.-.32*rim*rim-.105*rim*side.y;
    let line=1.-smoothstep(.012,.43,abs(rim-roll));
    let eye=1.-smoothstep(.007,.031,length(vec2f(u-.108,abs(v)-.081)));
    let scale=crossgrain(vec2f(u+abs(v)*.63,v)*22.+seed)*smoothstep(.16,.26,u);
    let flash=vec3f(.167,.19,.162)*line*flank*(1.+1.7*scale);
    let enamel=koiPigment(i,u,v,edge)*(light+.115*scale)+flash;
    let silk=vec3f(.922,.874,.745)*(.93+.18*cos(87.*v+u*23.));
    let body=mix(silk,enamel,flank)*(1.-.77*eye);
    let bed=ink*(1.-.31*shadow*f.w);
    let veil=smoothstep(.012,.169,dot(w.yz,vec2f(-.63,.81)));
    let depthWash=.865-.35*smoothstep(.42,.79,ink.g)-.22*veil;
    return mix(bed,body,mask*f.w*depthWash);
  }
  return ink;
}
`;

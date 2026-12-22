import { withBaseUrl } from '@app/paths';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import { districts, terraceYaw, waterCourt } from './layout';

export async function loadFinishes({ disposables }: ThreeWebGPUContext) {
  const loader = new THREE.TextureLoader();
  const sample = async (name: string) => {
    const map = disposables.track(
      await loader.loadAsync(withBaseUrl('/assets/three-jade-capital/' + name + '.webp')),
    );
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    return map;
  };
  const [colour, profile, lacquer, scroll] = await Promise.all([
    sample('quarry'),
    sample('mineral'),
    sample('lacquer'),
    sample('cloud-scroll'),
  ]);
  colour.colorSpace = THREE.SRGBColorSpace;
  return { colour, profile, lacquer, scroll };
}

export type Finishes = Awaited<ReturnType<typeof loadFinishes>>;

export const stoneSize = 2.36;

// The green channel carries perceptual roughness. Red and blue store signed
// slopes on the axes of the projected sample, with the flat normal at mid-grey.
export const mineralDetail = `
fn quarry(p:vec3f,n:vec3f,dx:vec3f,dy:vec3f,base:texture_2d<f32>,profile:texture_2d<f32>,s:sampler)->mat3x3f{
  let power=n*n;
  let weight=power*power;
  let w=weight/max(.0001,weight.x+weight.y+weight.z);
  let center=vec3f(.503,.37,.498);
  var albedo=vec3f(.0);
  var slope=vec3f(.0);
  var polish=.0;
  if(w.x>.004){
    albedo+=w.x*textureSampleGrad(base,s,p.zy,dx.zy,dy.zy).rgb;
    let g=w.x*(textureSampleGrad(profile,s,p.zy,dx.zy,dy.zy).rgb-center);
    slope+=vec3f(0.,g.b,g.r);
    polish+=g.g;
  }
  if(w.y>.004){
    albedo+=w.y*textureSampleGrad(base,s,p.xz,dx.xz,dy.xz).rgb;
    let g=w.y*(textureSampleGrad(profile,s,p.xz,dx.xz,dy.xz).rgb-center);
    slope+=vec3f(g.r,0.,g.b);
    polish+=g.g;
  }
  if(w.z>.004){
    albedo+=w.z*textureSampleGrad(base,s,p.xy,dx.xy,dy.xy).rgb;
    let g=w.z*(textureSampleGrad(profile,s,p.xy,dx.xy,dy.xy).rgb-center);
    slope+=vec3f(g.r,g.b,0.);
    polish+=g.g;
  }
  let rock=albedo/vec3f(.551,.42,.251);
  let tint=mix(vec3f(dot(rock,vec3f(.275,.61,.115))),rock,.328);
  return mat3x3f(tint-1.,.48*(slope-n*dot(n,slope)),vec3f(.52*polish,.0,.0));
}
fn bankWetness(p:vec3f,fine:vec3f,m:vec3f)->f32{
  if(abs(p.x)>306.||abs(p.z)>365.||p.y>73.){return 0.;}
  let wash=p.y-${waterCourt.level}-1.17*(m.g-.5)-.471*(fine.r-.5);
  return 1.-smoothstep(.021,2.419,wash);
}
`;

const hall = districts[0];
const basis = [Math.sin(terraceYaw), Math.cos(terraceYaw)];

export const reflectedLight = `
fn lamplight(p:vec3f,n:vec3f,albedo:vec3f,metal:f32)->vec3f{
  let local=(p-vec3f(${hall.x},${hall.y},${hall.z}))/${hall.span * 0.01};
  let axis=vec2f(${basis});
  let side=vec2f(axis.y,-axis.x);
  let q=vec3f(dot(local.xz,side),local.y,dot(local.xz,axis));
  if(abs(q.x)>3.2||q.y>5.41||q.y<-.1||q.z<4.71||q.z>20.11){return vec3f(0.);}
  let face=vec3f(dot(n.xz,side),n.y,dot(n.xz,axis));
  var flux=.0;
  for(var i=0;i<3;i++){
    let lamp=vec3f(1.416,3.328,7.16+f32(i)*5.154);
    flux+=candle(lamp-q,face)+candle(lamp*vec3f(-1.,1.,1.)-q,face);
  }
  return flux*vec3f(1.64,.702,.193)*(.012+albedo*(.987+.519*metal));
}
fn candle(w:vec3f,n:vec3f)->f32{
  let d=max(.07,dot(w,w));
  let cosine=max(.0,dot(n,w)*inverseSqrt(d));
  return (.045+cosine)/(d+.19);
}
`;

import { wgslFn } from 'three/tsl';

// Reconstruct the visible face using the shorter depth difference on each axis.
// That keeps the ledge height out of the railing normal at a silhouette.
export const contactShadow = wgslFn(`
fn courtOcclusion(uv:vec2f,depth:texture_depth_2d,inv:mat4x4f,seed:f32)->f32{
  let size=vec2i(textureDimensions(depth,0));
  let px=vec2i(uv*vec2f(size));
  let hit=neighbor(px,depth,inv,size);
  if(hit.z< -2900.){return 1.;}
  let ex=vec2i(1,0);
  let dx0=neighbor(px+ex,depth,inv,size)-hit;
  let dx1=hit-neighbor(px-ex,depth,inv,size);
  let dy0=neighbor(px+ex.yx,depth,inv,size)-hit;
  let dy1=hit-neighbor(px-ex.yx,depth,inv,size);
  let dx=select(dx0,dx1,abs(dx1.z)<abs(dx0.z));
  let dy=select(dy0,dy1,abs(dy1.z)<abs(dy0.z));
  let axis=cross(dy,dx);
  if(dot(axis,axis)<1e-16){return 1.;}
  let normal=normalize(axis);
  let radius=min(31.,.37-.037*hit.z);
  let halfSize=.5*f32(size.y)/inv[1].y;
  let range=clamp(radius*halfSize/max(.12,-hit.z),4.,89.);
  let angle=6.283185*fract(.381966*seed+52.982*fract(dot(vec2f(px),vec2f(.06711056,.00583715))));
  var occ=0.;
  var dir=vec2f(cos(angle),sin(angle));
  let rotation=mat2x2f(vec2f(-.73737,.67549),vec2f(-.67549,-.73737));
  for(var j=0;j<12;j++){
    let t=(f32(j)+.67)/12.;
    let delta=vec2i(round((1.6+t*t*range)*dir));
    let point=neighbor(px+delta,depth,inv,size);
    let v=point-hit;
    let len=max(.0001,length(v));
    let mapped=max(.0,dot(v,normal)/len-.084);
    occ+=mapped*(1.-smoothstep(.0,radius*1.34,len));
    dir=rotation*dir;
  }
  return clamp(1.-occ*.193,.379,1.);
}
fn neighbor(px:vec2i,depth:texture_depth_2d,inv:mat4x4f,size:vec2i)->vec3f {
  let c=clamp(px,vec2i(0),size-1);
  let z=textureLoad(depth,c,0);
  let uv=(vec2f(c)+.5)/vec2f(size);
  let v=inv*vec4f((uv-.5)*vec2f(2.,-2.),z,1.);
  return v.xyz/v.w;
}`);

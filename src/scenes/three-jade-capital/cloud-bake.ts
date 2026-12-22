import { wgslFn } from 'three/tsl';
import { noiseShift, lightVoxels } from './cloud-form';

// WebGPU adaptation of Cloud Lab's seeded cells, density and cone lighting.
export const cells = wgslFn(`
fn cloudCells(id:vec3u,sites:texture_2d<f32>)->vec4f{
  let p=(vec3f(id)+.5)/96.;
  let red=.58*octave(p,sites,4,0)+.25*octave(p,sites,8,64)+.12*octave(p,sites,16,576)+.05*octave(p,sites,32,4672);
  return vec4f(red,worley(p,sites,5,0),worley(p,sites,11,125),worley(p,sites,23,1456));
}
fn site(c:vec3i,sites:texture_2d<f32>,n:i32,first:i32)->vec4f{
  let q=(c+n)%n;
  let i=first+q.x+n*(q.y+n*q.z);
  return textureLoad(sites,vec2i(i%256,i/256),0);
}
fn octave(p:vec3f,sites:texture_2d<f32>,n:i32,first:i32)->f32{
  let q=p*f32(n);
  let x=vec3i(floor(q));
  let f=fract(q);
  let w=f*f*(3.-2.*f);
  var sum=0.;
  for(var j=0;j<8;j++){
    let d=vec3i(j&1,(j>>1u)&1,j>>2u);
    let m=1.-abs(vec3f(d)-w);
    sum+=m.x*m.y*m.z*site(x+d,sites,n,first).r;
  }
  return sum;
}
fn worley(p:vec3f,sites:texture_2d<f32>,n:i32,first:i32)->f32{
  let q=p*f32(n);
  let x=vec3i(floor(q));
  var minimum=1.;
  for(var j=0;j<27;j++){
    let d=vec3i(j%3,j/3%3,j/9)-1;
    let r=vec3f(d)-fract(q)+site(x+d,sites,n,first).gba;
    minimum=min(minimum,dot(r,r));
  }
  return 1.-sqrt(minimum);
}`);

export const microphysics = `
const cellOffset=vec3f(${noiseShift.join(',')});
const erosion=1.38;
fn turbulence(p:vec3f,noise:texture_3d<f32>,s:sampler)->vec4f{
  return textureSampleLevel(noise,s,p+cellOffset,0.);
}
fn dropCell(a:vec4f)->f32{
  return dot(a.gba,vec3f(.64,.265,.095))-.485;
}
fn condensate(x:f32)->f32{
  return smoothstep(-.018,.181,x);
}`;

export const density = wgslFn(`
fn shapeClouds(id:vec3u,base:texture_3d<f32>,b:sampler,noise:texture_3d<f32>,s:sampler,span:vec3f,level:f32,packed:bool)->vec4f{
  let uv=(vec3f(id)+.5)/vec3f(160.,112.,160.);
  let flat=!packed;
  let origin=select(select(-.25,.25,uv.z>.5),0.,flat);
  let local=uv-vec3f(0.,0.,origin);
  let p=(local-.5)*span+vec3f(0.,level,0.);
  if(!flat&&textureSampleLevel(base,b,uv,0.).r<.136){return vec4f(0.);}
  // Whole horizontal periods preserve the light field at every join.
  let f=select(vec4f(.077,.147,.359,.782),vec4f(2.,4.,9.,19.)/span.x,flat);
  let m=turbulence(p*f.x,noise,s);
  let a=turbulence(f.y*p+.064*(m.brg-.5),noise,s);
  let b1=turbulence(f.z*p+.046*(a.rab-.5),noise,s);
  let c=turbulence(f.w*p+.041*(b1.rga-.5),noise,s);
  let q=uv+(.49*(a.rbg-.5)+.28*(m.gbr-.5))/span;
  var d=(textureSampleLevel(base,b,q,0.).r-.5)*1.68;
  if(flat){
    let deck=1.26+1.22*(m.r-.5)+.91*dropCell(a)-p.y;
    d=max(d,min(deck,p.y+.6));
  }
  d+=.58*(m.r-.5)+.52*dropCell(a)+.23*(a.r-.5)+erosion*(.43*dropCell(b1)+.275*dropCell(c)+.24*(b1.r-.5)-.045);
  var edge=abs(uv.y-.5);
  if(flat){
    d=min(d,p.y+.08+.14*(m.g-.5)+.15*dropCell(b1));
  }else{
    d=min(d,p.y+.095+.18*(m.g-.5)+.11*dropCell(b1));
    edge=max(edge,max(abs(uv.x-.5),2.*abs(local.z-.5)));
  }
  d=mix(d,-.5,smoothstep(.456,.498,edge));
  return vec4f(d+.5,condensate(d),0.,1.);
}
${microphysics}`);

// Storage3DTexture has no automatic mip generation on WebGPU. Each level averages
// a 2x2x2 footprint in one trilinear fetch, including the cone's unoccupied cells.
export const halve = wgslFn(`
fn reduceCloud(id:vec3u,source:texture_3d<f32>,s:sampler)->vec4f{
  let dims=vec3f(textureDimensions(source,0)/2u);
  return textureSampleLevel(source,s,(vec3f(id)+.5)/dims,0.);
}`);

export const irradiance = wgslFn(`
fn coneLight(id:vec3u,m0:texture_3d<f32>,m1:texture_3d<f32>,m2:texture_3d<f32>,m3:texture_3d<f32>,m4:texture_3d<f32>,s:sampler,sun:vec3f,span:vec3f,extinction:f32,packed:bool)->vec4f{
  let uv=(vec3f(id)+.5)/vec3f(${lightVoxels.join(',')});
  let dir=sun/span;
  // Only the first .079 atlas units depend on live erosion.
  let mid=select(.25,.75,uv.z>.5);
  let first=uv+.124*dir;
  var tau=select(.13*textureSampleLevel(m0,s,first,0.).g,0.,packed&&abs(first.z-mid)>=.25);
  var stride=.068;
  var t=.209;
  for(var i=0;i<15;i++){
    let q=uv+dir*(t+.49*stride);
    // A solar ray exits the bank at its own atlas boundary.
    if(packed&&abs(q.z-mid)>=.25){break;}
    let lod=max(0.,f32(i)*.28-.8);
    let f=fract(lod);
    var k=0.;
    if(lod<1.){
      k=mix(textureSampleLevel(m0,s,q,0.).g,textureSampleLevel(m1,s,q,0.).g,f);
    }else if(lod<2.){
      k=mix(textureSampleLevel(m1,s,q,0.).g,textureSampleLevel(m2,s,q,0.).g,f);
    }else if(lod<3.){
      k=mix(textureSampleLevel(m2,s,q,0.).g,textureSampleLevel(m3,s,q,0.).g,f);
    }else{
      k=mix(textureSampleLevel(m3,s,q,0.).g,textureSampleLevel(m4,s,q,0.).g,f);
    }
    tau+=stride*k;
    if(tau*extinction>85.){break;}
    t+=stride;
    stride*=1.304;
  }
  tau*=extinction;
  let up=vec3f(0.,1./span.y,0.);
  let cover=.31*textureSampleLevel(m1,s,uv+.11*up,0.).g+.30*textureSampleLevel(m2,s,uv+.32*up,0.).g
      +.23*textureSampleLevel(m3,s,uv+.74*up,0.).g+.16*textureSampleLevel(m4,s,uv+1.54*up,0.).g;
  let mass=textureSampleLevel(m1,s,uv,0.).g;
  let bulk=tau+.079*extinction*mass;
  let reflected=mass*(.67*exp(-.21*bulk)+.33*exp(-.047*bulk));
  let side=normalize(vec3f(sun.x,.001,sun.z))/span;
  let under=.26*textureSampleLevel(m1,s,uv-.12*up,0.).g+.28*textureSampleLevel(m2,s,uv-.29*up,0.).g
      +.24*textureSampleLevel(m2,s,uv+.38*side-.16*up,0.).g+.22*textureSampleLevel(m3,s,uv+.89*side-.3*up,0.).g;
  let canopy=textureSampleLevel(m0,s,uv+.108*up,0.).g;
  let aperture=exp(-1.9*cover)*(.97-.49*canopy);
  return vec4f(1./(1.+.24*tau),aperture,reflected,exp(-4.15*under));
}`);

export const diffuse = wgslFn(`
fn cloudBounce(id:vec3u,light:texture_3d<f32>,m2:texture_3d<f32>,m3:texture_3d<f32>,m4:texture_3d<f32>,s:sampler)->vec4f{
  let uv=(vec3f(id)+.5)/vec3f(${lightVoxels.join(',')});
  let value=textureSampleLevel(light,s,uv,0.);
  let local=textureSampleLevel(m2,s,uv,0.).b;
  let high=uv+vec3f(0.,.042,0.);
  let wide=mix(textureSampleLevel(m3,s,high,0.).b,textureSampleLevel(m4,s,high,0.).b,.6);
  return vec4f(value.rg,.31*local+.52*wide,value.a);
}`);

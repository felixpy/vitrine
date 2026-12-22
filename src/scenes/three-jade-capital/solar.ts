import * as THREE from 'three/webgpu';

export const sunDirection = new THREE.Vector3(-0.724, 0.149, -0.683).normalize();
const right = new THREE.Vector3(sunDirection.z, 0, -sunDirection.x).normalize();
const zenith = new THREE.Vector3().crossVectors(sunDirection, right);

export const sunWidth = 4096;
export const nearRows = 768;
export const worldRows = 832;
export const sunRows = nearRows + worldRows;
export const sunlightRange = 38400;
export const cascades = [
  { order: 0, step: 1.25, bottom: -311, height: nearRows },
  { order: nearRows, step: 9, bottom: -3344, height: worldRows },
] as const;
export const sunlightBasis = new THREE.Matrix4().makeBasis(right, zenith, sunDirection).transpose();

const projectSun = `
  let plane=vec2f(dot(p,vec3f(${right.toArray()})),dot(p,vec3f(${zenith.toArray()})));
  let close=abs(plane.x)<2548.&&plane.y>${cascades[0].bottom + 8}.&&plane.y<${cascades[0].bottom + nearRows * cascades[0].step - 8}.;
  let units=select(${cascades[1].step}.,${cascades[0].step},close);
  let rows=select(${nearRows}.,0.,close);
  let floorY=select(${cascades[1].bottom}.,${cascades[0].bottom}.,close);
  let coords=vec2f(${sunWidth / 2}.,rows)+(plane-vec2f(0.,floorY))/units;
  if(coords.x<.5||coords.x>4095.5||coords.y<rows+.5||coords.y>1599.5){return 0.;}
`;
export const longShadows = `
fn courtShadow(p:vec3f,d:f32,atlas:texture_2d<f32>,sa:sampler)->f32{
  ${projectSun}
  let cell=textureSampleLevel(atlas,sa,coords/vec2f(${sunWidth}.,${sunRows}.),0.);
  let top=(dot(cell.rg,vec2f(256.,1.))/257.-.5)*${sunlightRange}.;
  return smoothstep(2.1*units,13.*units,top-d);
}
`;

export const diffuseShadow = `
// Interpolate visibility after the comparison. Interpolating depths would put
// a false surface between a nearby tread and the arch behind it.
fn scatteredShadow(p:vec3f,d:f32,atlas:texture_2d<f32>,sa:sampler)->f32 {
  ${projectSun}
  let here=floor(coords-.5);
  let uv=fract(coords-.5);
  let h=shadowWeight(uv.x);
  let v=shadowWeight(uv.y);
  var occ=.0;
  for(var i=0;i<4;i++){
    let j=(i&1)*2;
    let k=(i>>1)*2;
    let tile=(here+vec2f(f32(j),f32(k)))/vec2f(${sunWidth}.,${sunRows}.);
    let hi=textureGather(0,atlas,sa,tile);
    let lo=textureGather(1,atlas,sa,tile);
    let a=vec4f(h[j],h[j+1],h[j+1],h[j]);
    let b=vec4f(v[k+1],v[k+1],v[k],v[k]);
    let top=((hi*256.+lo)/257.-.5)*${sunlightRange}.;
    let shaded=smoothstep(vec4f(1.7),vec4f(10.),(top-d)/units);
    occ+=dot(a*b,shaded);
  }
  return occ;
}
fn shadowWeight(x:f32)->vec4f {
  let x2=x*x;
  let x3=x2*x;
  return vec4f((1.-x)*(1.-x)*(1.-x),4.-6.*x2+3.*x3,1.+3.*x+3.*x2-3.*x3,x3)/6.;
}
`;

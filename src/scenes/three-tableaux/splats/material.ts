import { Fn, positionGeometry, varyingProperty, vec4, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';

const deposit = wgslFn(`
fn gaussianInk(color:vec4f,q:vec2f,mode:f32,tilt:f32)->vec4f{
  let r2=dot(q,q);
  if(mode==1. && tilt==0.){return color;}
  if(r2>1.){discard;}
  let density=exp(-3.2*r2);
  let wash=1.-exp(-5.6*density*density);
  return vec4f(color.rgb,color.a*mix(wash,density,tilt));
}`);

export const develop = wgslFn(`
fn resolveInk(plate:texture_2d<f32>,pos:vec2f,tilt:f32,zoom:f32)->vec4f{
  let p=vec2i(pos);
  var accum=textureLoad(plate,p,0);
  // Gather premultiplied pigment at the first occupied ring in uncovered pixels.
  if(accum.a<.065 && tilt==0.){
    let size=vec2i(textureDimensions(plate));
    let reach=max(3.,zoom*f32(size.x)*.014);
    var edge=vec4f(0.);
    for(var r=1;r<=128;r*=2){
      for(var i=0;i<8;i++){
        let step=array<vec2i,8>(vec2i(1,0),vec2i(-1,0),vec2i(0,1),vec2i(0,-1),
          vec2i(-1,-1),vec2i(-1,1),vec2i(1,-1),vec2i(1,1));
        let q=clamp(p+r*step[i],vec2i(0),size-vec2i(1));
        edge+=textureLoad(plate,q,0);
      }
      if(edge.a>.32 || f32(r)>=reach){break;}
    }
    accum+=edge*(1.-smoothstep(.008,.065,accum.a));
  }
  // Coverage normalisation avoids a mesh pattern where transmittance is high.
  let paper=vec3f(.032);
  let rgb=accum.rgb/max(.0002,accum.a);
  let exposed=mix(paper,rgb,smoothstep(.0,mix(.055,.72,tilt),accum.a));
  let linear=select(pow((exposed+.055)/1.055,vec3f(2.4)),exposed/12.92,exposed<vec3f(.04045));
  return vec4f(linear,1.);
}`);

/** The first two columns returned by the vertex function are clip position and RGBA. */
export type SplatMaterial = (
  project: () => THREE.Node<'mat4'>,
  mode: THREE.Node<'float'>,
  tilt: THREE.Node<'float'>,
) => THREE.NodeMaterial;

export function splatMaterial(shade: ReturnType<typeof wgslFn>): SplatMaterial {
  return (project, mode, tilt) => {
    const material = new THREE.NodeMaterial();
    const ink = varyingProperty('vec4', 'ink');
    const point = varyingProperty('vec2', 'corner');
    material.vertexNode = Fn(() => {
      const result = project().toVar();
      ink.assign(result.mul(vec4(0, 1, 0, 0)));
      point.assign(positionGeometry.xy);
      return result.mul(vec4(1, 0, 0, 0));
    })();
    material.fragmentNode = shade(ink, point, mode, tilt) as THREE.Node<'vec4'>;
    material.transparent = true;
    material.depthTest = material.depthWrite = material.fog = false;
    return material;
  };
}
export const gaussianMaterial = splatMaterial(deposit);

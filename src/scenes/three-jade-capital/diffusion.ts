import {
  createCappedHdrRenderTarget,
  type ThreeWebGPUContext,
} from '@engine/three/ThreeWebGPUViewport';
import { sampler, screenUV, texture, uniform, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';

const gather = wgslFn(`
fn jadeHalation(uv:vec2f,picture:texture_2d<f32>,s:sampler,radius:f32,knee:f32)->vec4f{
  let pixel=radius/vec2f(textureDimensions(picture,0));
  var sum=vec3f(0.);
  for(var i=0;i<9;i++){
    let xy=vec2f(f32(i%3)-1.,f32(i/3)-1.);
    let q=textureSampleLevel(picture,s,uv+xy*pixel,0.).rgb;
    let h=max(q.r,max(q.g,q.b));
    let contribution=mix(1.,smoothstep(.57,2.34,h)*(.432+min(h,13.)*.133),knee);
    let weights=vec2f(.5)-abs(xy)*.25;
    sum+=min(q,vec3f(10.))*weights.x*weights.y*contribution;
  }
  return vec4f(sum,1.);
}`);

export function diffusion({ renderer, disposables }: ThreeWebGPUContext, frame: THREE.Texture) {
  function level(source: THREE.Texture, r: number, threshold: number) {
    const target = disposables.track(
      createCappedHdrRenderTarget(1, 1, 896, { depthBuffer: false }),
    );
    const material = disposables.track(new THREE.NodeMaterial());
    material.depthTest = material.depthWrite = false;
    const tex = texture(source);
    material.fragmentNode = gather(screenUV, tex, sampler(tex), uniform(r), uniform(threshold));
    const blur = new THREE.QuadMesh(material);
    return { target, blur };
  }
  const fine = level(frame, 1.34, 1);
  const mid = level(fine.target.texture, 1.475, 0);
  const wide = level(mid.target.texture, 1.81, 0);
  const layers = [fine, mid, wide];
  function resize(w: number, h: number) {
    for (const { target } of layers) {
      w = Math.max(1, Math.ceil(w / 3));
      h = Math.max(1, Math.ceil(h / 3));
      target.setSize(w, h);
    }
  }
  function render() {
    for (const { target, blur } of layers) {
      renderer.setRenderTarget(target);
      blur.render(renderer);
    }
  }
  const light = texture(fine.target.texture, screenUV)
    .rgb.mul(0.045)
    .add(texture(mid.target.texture, screenUV).rgb.mul(0.036))
    .add(texture(wide.target.texture, screenUV).rgb.mul(0.043));
  return { light, resize, render };
}

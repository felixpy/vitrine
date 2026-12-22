import { diffusion } from './diffusion';
import {
  createCappedHdrRenderTarget,
  type ThreeWebGPUContext,
} from '@engine/three/ThreeWebGPUViewport';
import {
  Fn,
  float,
  mix,
  screenUV,
  smoothstep,
  texture,
  uniform,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

const develop = wgslFn(`
fn resolveExposure(uv:vec2f,frame:texture_2d<f32>,bloom:vec3f,exposure:f32)->vec4f{
  let size=vec2i(textureDimensions(frame,0));
  let i=vec2i(uv*vec2f(size));
  let center=textureLoad(frame,i,0);
  let x=vec2i(1,0);
  let a=textureLoad(frame,max(vec2i(0),i-x),0).rgb;
  let b=textureLoad(frame,min(size-1,i+x),0).rgb;
  let c=textureLoad(frame,max(vec2i(0),i-x.yx),0).rgb;
  let d=textureLoad(frame,min(size-1,i+x.yx),0).rgb;
  let stop=exp2(exposure)*(1.-.373*dot(uv-.5,uv-.5));
  let light=bloom*vec3f(1.,.975,.91);
  let p=emulsionCurve(center.rgb+light,stop);
  let blurred=emulsionCurve(.25*(a+b+c+d)+light,stop);
  let local=clamp(p-blurred,vec3f(-.079),vec3f(.079));
  let n=fract(52.982*fract(dot(vec2f(i),vec2f(.06711056,.00583715))))-.5;
  let grain=.012*n*sqrt(max(.001,p.g))*(1.-p.g);
  let resolved=mix(p+.204*local,mix(p,blurred,.201),smoothstep(.123,.599,center.a));
  return vec4f(sqrt(clamp(resolved+grain,vec3f(0.),vec3f(1.))),center.a);
}
fn emulsionCurve(irradiance:vec3f,stop:f32)->vec3f{
  let x=max(vec3f(.00002),irradiance*stop);
  let y=pow(x,vec3f(1.493));
  let film=y/(y+.736);
  let value=dot(film,vec3f(.249,.658,.093));
  let chroma=mix(vec3f(value),film,1.057-.231*smoothstep(.598,.955,value));
  let shadows=vec3f(.011,.014,.018)*(1.-value);
  return clamp(chroma+shadows-.004,vec3f(.0),vec3f(1.));
}`);

// No translation between cuts. One projective transform aligns every point
// on a ray, including the cloud layer, without guessing its depth.
export function worldToImage(
  camera: THREE.PerspectiveCamera,
  out: THREE.Matrix3,
  lens: THREE.Matrix3,
) {
  const p = camera.projectionMatrix.elements;
  lens.set(p[0] * 0.5, 0, -0.5, 0, -p[5] * 0.5, -0.5, 0, 0, -1);
  return out.setFromMatrix4(camera.matrixWorldInverse).premultiply(lens);
}

const previousPixel = wgslFn(`
fn previousImage(p:vec3f)->vec3f {
  let uv=p.xy/max(.0001,p.z);
  let border=min(uv,1.-uv);
  return vec3f(uv,select(0.,1.,p.z>.0001 && min(border.x,border.y)>=0.));
}`);

// Replacing the same phase each cycle keeps still clouds and subpixel
// eaves stationary, even at high contrast.
const samples = [
  [1, -3],
  [-1, 3],
  [-3, -5],
  [5, 1],
  [-5, 5],
  [7, -7],
  [3, 7],
  [-7, -1],
] as const;

export function temporal(
  ctx: ThreeWebGPUContext,
  image: THREE.Node,
  exposure: THREE.Node<'float'>,
) {
  const { renderer, disposables, camera } = ctx;
  const current = disposables.track(
    createCappedHdrRenderTarget(1, 1, 2560, { depthBuffer: false }),
  );
  const glass = diffusion(ctx, current.texture);
  const history = samples.map(() => {
    // Tone compression before storage leaves eight phases in 32 bytes per pixel.
    const frame = disposables.track(
      createCappedHdrRenderTarget(1, 1, 2560, { type: THREE.UnsignedByteType, depthBuffer: false }),
    );
    return {
      frame,
      color: texture(frame.texture),
      projection: new THREE.Matrix3(),
      reprojection: uniform(new THREE.Matrix3()),
      shutter: uniform(new THREE.Vector3()),
    };
  });

  function quad(node: THREE.Node) {
    const material = disposables.track(new THREE.NodeMaterial());
    material.depthWrite = material.depthTest = false;
    material.fragmentNode = node;
    return new THREE.QuadMesh(material);
  }
  const expose = quad(image);
  const developFrame = quad(develop(screenUV, texture(current.texture), glass.light, exposure));
  const grade = disposables.track(new THREE.RenderPipeline(renderer));
  grade.outputNode = Fn(() => {
    const sum = vec3(0).toVar();
    const near = vec3(0).toVar();
    const moving = float(0).toVar();
    const total = float(0).toVar();
    const short = float(0).toVar();
    const newest = vec4(0).toVar();
    for (const { color, shutter, reprojection } of history) {
      const sample = (
        previousPixel(reprojection.mul(vec3(screenUV, 1))) as THREE.Node<'vec3'>
      ).toVar();
      const value = color.sample(sample.xy).toVar();
      const radiance = value.rgb.mul(value.rgb).toVar();
      // Cut old samples of a passing silhouette, including pixels it just
      // uncovered. Never reject the current sample on the first frame of a cut.
      const keep = sample.z.mul(smoothstep(0.068, 0.405, value.a).oneMinus().max(shutter.z));
      const w = shutter.x.mul(keep);
      const r = shutter.y.mul(keep);
      newest.addAssign(vec4(radiance, value.a).mul(shutter.z));
      total.addAssign(w);
      short.addAssign(r);
      sum.addAssign(radiance.mul(w));
      near.addAssign(radiance.mul(r));
      moving.addAssign(value.a.mul(w));
    }
    const stable = mix(
      sum.div(total),
      near.div(short),
      smoothstep(0.035, 0.42, moving.div(total)).mul(0.79),
    );
    return vec4(mix(stable, newest.rgb, smoothstep(0.117, 0.512, newest.a).mul(0.954)), 1);
  })();
  const lens = new THREE.Matrix3();
  const toWorld = new THREE.Matrix3();
  let index = 0;
  function resize(w: number, h: number) {
    for (const { frame } of history) frame.setSize(w, h);
    current.setSize(w, h);
    glass.resize(w, h);
    index = 0;
  }
  function begin() {
    const phase = index % samples.length;
    const currentView = worldToImage(camera, history[phase]!.projection, lens);
    toWorld.copy(currentView).invert();
    for (const slot of history) {
      const offset = slot.reprojection.value;
      if (slot.projection.equals(currentView)) offset.identity();
      else offset.multiplyMatrices(slot.projection, toWorld);
    }
    const [x, y] = samples[phase]!;
    const m = camera.projectionMatrix;
    m.elements[8] = x / (8 * current.width);
    m.elements[9] = y / (8 * current.height);
    camera.projectionMatrixInverse.copy(m).invert();
    return phase;
  }
  function end() {
    const slot = index % history.length;
    const count = Math.min(history.length, index + 1);
    for (const [i, item] of history.entries()) {
      const age = (slot + history.length - i) % history.length;
      item.shutter.value.set(
        age < count ? 1 : 0,
        age < Math.min(count, 3) ? 1 : 0,
        age === 0 ? 1 : 0,
      );
    }
    renderer.setRenderTarget(current);
    expose.render(renderer);
    glass.render();
    renderer.setRenderTarget(history[slot]!.frame);
    developFrame.render(renderer);
    renderer.setRenderTarget(null);
    grade.render();
    index++;
    camera.updateProjectionMatrix();
  }
  return {
    begin,
    end,
    toWorld,
    resize,
    invalidate() {
      index = 0;
    },
  };
}

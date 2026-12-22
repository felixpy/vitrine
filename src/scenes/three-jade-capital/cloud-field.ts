import { DisposableBag } from '@engine/core/disposable';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import {
  Fn,
  bool,
  globalId,
  sampler,
  texture,
  texture3D,
  textureStore,
  uniform,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

import { cloudForm, type Weather, latticeSites, lightVoxels, weather } from './cloud-form';
import { cells, density, irradiance, halve, diffuse } from './cloud-bake';

import { type Hall, precinctRadius } from './layout';
import { cloudRelief, marineLayer } from './cloud-sky';
import { openCourts } from './shelter';
import { sunDirection } from './solar';
const noiseSize = 112;
const tile = wgslFn(`
fn noiseTile(cell:vec3u)->vec4f{
  let p=(vec3f(cell)+.5)/${noiseSize}.;
  let a=jadeLattice(p,5);
  let b=jadeLattice(p,10);
  let c=jadeLattice(p,20);
  let fine=jadeLattice(p,40);
  let lump=jadeCell(p,7);
  let bud=jadeCell(p,17);
  return clamp(vec4f(.5+.625*a+.301*b+.168*c+.097*fine,.5+.847*a,.81*lump+.19*bud,.78*bud+.22*(.5+.95*c)),vec4f(.0),vec4f(1.));
}
fn jadeSeed(c:vec3i,period:i32)->vec3f{
  let w=vec3u((c+period)%period);
  var h=(w*vec3u(19349663u,83492791u,73856093u)+41341u);
  h=(h.xzy^h.yxz)*1664525u+1013904223u;
  h=h+h.zxy*h.yzx;
  h=h^(h>>vec3u(16u));
  h=h+h.zxy*h.yzx;
  return vec3f(h&vec3u(0x00ffffffu))*(1./16777216.);
}
fn jadeLattice(p:vec3f,f:i32)->f32{
  let q=p*f32(f);
  let u=fract(q);
  let s=u*u*(3.-2.*u);
  var n=0.;
  for(var k=0;k<8;k++){
    let i=vec3i(k&1,(k>>1u)&1,(k>>2u)&1);
    let w=1.-abs(vec3f(i)-s);
    let g=normalize(jadeSeed(vec3i(floor(q))+i,f)-.5000001);
    n+=dot(u-vec3f(i),g)*w.x*w.y*w.z;
  }
  return n;
}
fn jadeCell(p:vec3f,f:i32)->f32{
  let q=p*f32(f);
  let o=vec3i(floor(q));
  var d=1.;
  for(var i=0;i<27;i++){
    let offset=vec3i(i%3,(i/3)%3,i/9)-1;
    let v=vec3f(offset)+.095+.81*jadeSeed(o+offset,f)-fract(q);
    d=min(d,dot(v,v));
  }
  return 1.-sqrt(d);
}`);

// Cache the city clearance and cloud bed in a single bilinear lookup.
// Two UNORM channels give the height sub-metre precision across the basin.
const upper = wgslFn(`
fn relief(cell:vec2u,plan:texture_2d<f32>,tile:texture_3d<f32>,s:sampler)->vec4f{
  let xz=((vec2f(cell)+.5)/vec2f(textureDimensions(plan,0))-.5)*${precinctRadius * 2}.;
  let sky=(bedHeight(xz,tile,s)+128.)*(255./1280.);
  return vec4f(textureLoad(plan,vec2i(cell),0).r,floor(sky)/255.,fract(sky),mooring(xz));
}
${marineLayer}
${cloudRelief}`);

export function cloudFields(ctx: ThreeWebGPUContext, halls: Hall[]) {
  const scratch = new DisposableBag();
  try {
    return bakeFields(ctx, halls, scratch);
  } finally {
    // WebGPU retains the submitted work. The scene only needs the finished volumes.
    scratch.dispose();
  }
}

function bakeFields(ctx: ThreeWebGPUContext, halls: Hall[], scratch: DisposableBag) {
  const { renderer, disposables } = ctx;
  const sun = uniform(sunDirection);
  const solar = uniform(sunDirection.clone().multiply(new THREE.Vector3(1, 1, -1)));
  function storage(owner: DisposableBag, x: number, y: number, z: number, repeat = false) {
    const map = owner.track(new THREE.Storage3DTexture(x, y, z));
    map.type = THREE.UnsignedByteType;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.wrapS = map.wrapR = THREE.RepeatWrapping;
    if (repeat) map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = false;
    return map;
  }
  function dispatch(map: THREE.Storage3DTexture, calculate: () => THREE.Node) {
    const kernel = scratch.track(
      Fn(() => {
        textureStore(map, globalId, calculate());
      })().computeKernel([4, 4, 4]),
    );
    const size = map.image as { width: number; height: number; depth: number };
    renderer.compute(kernel, [
      Math.ceil(size.width / 4),
      Math.ceil(size.height / 4),
      Math.ceil(size.depth / 4),
    ]);
  }
  const volume = storage(disposables, noiseSize, noiseSize, noiseSize, true);
  const sites = texture(scratch.track(latticeSites()));
  const atlas = storage(disposables, 96, 96, 96, true);
  const air = texture3D(atlas);
  dispatch(volume, () => tile(globalId));
  dispatch(atlas, () => cells(globalId, sites));

  function pyramid(x: number, y: number, z: number) {
    return [1, 2, 3, 4].map((i) => storage(scratch, x >> i, y >> i, z >> i));
  }
  const mass = pyramid(160, 112, 160);
  const light = pyramid(...lightVoxels);
  const cone = storage(scratch, ...lightVoxels);
  function build(kind: Weather) {
    const base = texture3D(scratch.track(cloudForm(kind)));
    const { extent, center, extinction, packed } = weather[kind];
    const span = uniform(new THREE.Vector3(...extent));
    const shape = storage(disposables, 160, 112, 160);
    const bounce = storage(disposables, ...lightVoxels);
    if (packed) {
      shape.wrapS = shape.wrapR = bounce.wrapS = bounce.wrapR = THREE.ClampToEdgeWrapping;
    }
    const full = texture3D(shape);
    const raw = texture3D(cone);
    function reduce(source: typeof full, chain: THREE.Storage3DTexture[]) {
      let parent = source;
      return chain.map((map) => {
        const input = parent;
        dispatch(map, () => halve(globalId, input, sampler(source)));
        parent = texture3D(map);
        return parent;
      });
    }
    dispatch(shape, () =>
      density(
        globalId,
        base,
        sampler(base),
        air,
        sampler(air),
        span,
        uniform(center),
        bool(packed),
      ),
    );
    const m = reduce(full, mass);
    dispatch(cone, () =>
      irradiance(
        globalId,
        full,
        m[0]!,
        m[1]!,
        m[2]!,
        m[3]!,
        sampler(full),
        solar,
        span,
        uniform(extinction),
        bool(packed),
      ),
    );
    const l = reduce(raw, light);
    dispatch(bounce, () => diffuse(globalId, raw, l[1]!, l[2]!, l[3]!, sampler(full)));
    return { body: full, light: texture3D(bounce) };
  }
  const textureNoise = texture3D(volume);
  const plan = texture(scratch.track(openCourts(halls)));
  const size = plan.value.width;
  const heights = disposables.track(new THREE.StorageTexture(size, size));
  heights.type = THREE.UnsignedByteType;
  heights.minFilter = heights.magFilter = THREE.LinearFilter;
  heights.generateMipmaps = false;
  const raise = scratch.track(
    Fn(() => {
      textureStore(
        heights,
        globalId.xy,
        upper(globalId.xy, plan, textureNoise, sampler(textureNoise)),
      );
    })().computeKernel([8, 8, 1]),
  );
  renderer.compute(raise, [Math.ceil(size / 8), Math.ceil(size / 8), 1]);
  const shelter = texture(heights);
  return {
    shelter,
    wake: uniform(new THREE.Vector4(0, 0, 0, 0)),
    shadow: uniform(new THREE.Vector4(0, 0, 0, 0)),
    axis: uniform(new THREE.Vector3()),
    noise: textureNoise,
    air,
    sun,
    deck: build('sea'),
    bank: build('cumulus'),
  };
}

export type CloudFields = ReturnType<typeof cloudFields>;

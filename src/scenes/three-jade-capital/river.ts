import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  positionLocal,
  positionWorld,
  sampler,
  texture,
  uniform,
  wgslFn,
} from 'three/tsl';
import type { CloudFields } from './cloud-field';
import { stairYaw, waterCourt } from './layout';
import { planeReflection, reflectionScale } from './polish';
import { riverHit, riverCenter as center } from './impact';
import { foamReach, foamField } from './breakers';
import { longShadows } from './solar';

const sn = Math.sin(stairYaw),
  cs = Math.cos(stairYaw);
const { level, channel, half } = waterCourt;

const waveField = `
fn train(p:vec2f,t:f32,k:vec2f,a:f32)->vec3f{
  let magnitude=length(k);
  let phase=dot(k,p)-sqrt(9.81*magnitude*tanh(5.8*magnitude))*t;
  return vec3f(sin(phase),cos(phase)*k)*a;
}
fn riverWaves(xz:vec2f,hit:vec2f,t:f32)->vec3f{
  let q=xz-hit;
  let r=length(q);
  let radial=q/max(.02,r);
  let p=xz+vec2f(.237*t,0.);
  let event=exp(-r*.061);
  let yaw=dot(radial,vec2f(.816,-.578));
  let petals=3.*dot(radial,vec2f(.864,-1.204));
  let drift=1.21*sin(13.79*yaw+.83*t)+.51*cos(q.x*.716-.63*q.y-1.17*t);
  let crest=sin(4.18*yaw-1.365*t+.242*r);
  let wave=vec2f(r*1.87-t*4.28+petals+.834*drift,r*3.784-t*6.093-.832*petals+.26*r*crest);
  let chop=smoothstep(1.2,5.3,r)*exp(-.117*max(0.,r-6.));
  let rings=(vec2f(.051,.027)*event+vec2f(.144,.082)*chop)*vec2f(1.+.481*crest,1.+.331*drift);
  let surge=vec3f(dot(sin(wave),rings),radial*dot(cos(wave),rings*vec2f(1.87,3.784)));
  return surge+chop*(train(q,t,vec2f(2.18,3.116),.068)
    +train(q,t,vec2f(-4.752,.58),.047)+train(q,t,vec2f(-.277,-5.118),.054))
    +train(p,t,vec2f(-.936,.227),.046)+train(p,t,vec2f(-1.712,-.781),.031)
    +train(p,t,vec2f(2.344,.253),.013)+train(p,t,vec2f(-2.115,2.051),.0077);
}`;
const surface = wgslFn(`
fn riverVertex(p:vec3f,hit:vec2f,t:f32)->vec3f{
  return p+vec3f(0.,riverWaves(p.xz,hit,t).x,0.);
}
${waveField}`);

const optics = wgslFn(`
fn riverOptics(p:vec3f,world:vec3f,eye:vec3f,sun:vec3f,basis:mat4x4f,hit:vec2f,t:f32,projection:mat3x3f,
  foam:texture_2d<f32>,fs:sampler,image:texture_2d<f32>,mirror:sampler,strength:f32,noise:texture_3d<f32>,s:sampler,
  atlas:texture_2d<f32>,sa:sampler)->vec3f{
  let r=length(world-eye);
  let v=normalize(eye-world);
  let q=p.xz-hit;
  let surge=exp(-length(q)*.059);
  let flow=p.xz+vec2f(.481*t,0.);
  let footprint=max(length(dpdx(p.xz)),length(dpdy(p.xz)));
  let tide=textureSampleLevel(noise,s,vec3f(flow*.028,.036*t),0.);
  let curl=textureSampleLevel(noise,s,vec3f(flow*.076+.11*(tide.gr-.5),-.037*t),0.);
  let eddy=textureSampleLevel(noise,s,vec3f(flow*.29+.071*(curl.gb-.5),.092*t),0.);
  let pores=textureSampleLevel(noise,s,vec3f(flow*1.34+(.23*eddy.rg),.166*t),0.);
  let micro=1.-smoothstep(.022,.27,footprint);
  let warp=1.174*(curl.rg-.5)+.349*(eddy.gr-.5);
  let foamUV=(q+warp)/${foamReach * 2}.+.5;
  let traces=textureSampleLevel(foam,fs,clamp(foamUV,vec2f(.0),vec2f(1.)),0.).rg*(1.-smoothstep(21.,27.,length(q)));
  let slope=(1.-.25*smoothstep(.12,1.08,traces.x))*riverWaves(p.xz,hit,t).yz
      +(.068+surge*.22)*(curl.rg-.5)
      +(.28+.72*micro)*(.113+surge*.34)*(eddy.gr-.5)+micro*(.126+.367*min(1.,traces.g))*(pores.br-.5);
  let tilt=vec2f(${cs}*slope.x + (${sn})*slope.y,${cs}*slope.y - (${sn})*slope.x);
  let normal=normalize(vec3f(-tilt.x,1.,-tilt.y));
  let c=clamp(dot(normal,v),.0,1.);
  let refl=reflect(-v,normal);
  let light=1.-courtShadow(world,dot(world,sun),atlas,sa);
  let f=.02037+.97963*pow(1.-c,5.);
  let sunward=max(.0,dot(refl,sun));
  let top=vec3f(.042,.172,.443);
  let low=vec3f(1.47,1.166,.856)+vec3f(2.96,1.362,.449)*pow(sunward,11.);
  let sky=mix(top,low,exp(-5.4*max(.0,refl.y)));
  let h=projection*(-v);
  let uv=h.xy/max(.0001,h.z);
  let reflected=vec2f(uv.x,1.-uv.y);
  let n=vec2f(dot(basis[0].xz,tilt),dot(basis[2].xz,tilt));
  let dv=vec2f(n.x*(.22+.37*c),n.y*.98)*(.75-.36*c);
  let coord=reflected+dv*${reflectionScale};
  let border=smoothstep(.0,.048,min(min(coord.x,coord.y),min(1.-coord.x,1.-coord.y)));
  let gate=textureSampleLevel(image,mirror,clamp(coord,vec2f(0.),vec2f(1.)),0.)*strength*border;
  let radial=normalize(vec2f(-q.x,-q.y)+vec2f(.0001));
  let ray=vec2f(${cs}*refl.x-(${sn})*refl.z,${cs}*refl.z+(${sn})*refl.x);
  let offset=length(normalize(ray+vec2f(.00001))-radial)*length(q);
  let column=(1.-smoothstep(2.,6.,offset+1.69*(curl.g-.5)))*smoothstep(-.1,.108,refl.y)*(1.-smoothstep(68.,109.,length(q)*refl.y/max(.01,length(ray))));
  let skyGate=mix(sky,min(gate.rgb,vec3f(5.31)),gate.a);
  let shimmer=mix(skyGate,vec3f(1.23,1.332,1.451)*(.5+.88*eddy.g),column);
  let fall=vec3f(1.,.784,.481)*(31.*pow(sunward,638.)+3.64*pow(sunward,73.))*light;
  let wall=22.-abs(p.z);
  let pier=abs(p.x-27.*clamp(round(p.x/27.),-2.,2.))-select(4.8,7.6,abs(p.x)<13.5);
  let stone=min(wall,max(wall-4.46,pier));
  let wet=smoothstep(.0,2.83,stone);
  let caustic=pow(clamp(1.81*(eddy.r+.28*curl.b-.143),.0,1.),6.)*micro;
  let refracted=refract(-v,normal,.7502);
  let distance=(3.1+wet*2.74)/max(.244,-refracted.y);
  let transmission=exp(-vec3f(.511,.198,.128)*distance);
  let bed=vec3f(.154,.187,.189)*(.27+.73*wet)*(.25+light*(.89+caustic*.72));
  let body=vec3f(.013,.102,.111)*(.61+light*.86+.53*surge);
  let water=mix(mix(body,bed,transmission),shimmer,f)+fall*(.14+f*.86);
  let drift=vec2f(q.x*mix(.546,.973,smoothstep(-13.,3.,q.x)),q.y);
  let rift=vec2f(curl.rg-.5)+.75*(tide.gb-.5);
  let bubbles=length(drift+6.82*rift+1.46*(eddy.br-.5));
  let wake=exp(-.079*max(.0,bubbles-5.));
  let strike=1.-smoothstep(3.44,9.35,length(q)+1.691*(curl.b-.5));
  let froth=1.-smoothstep(4.2,12.91,bubbles);
  let edge=1.-smoothstep(-.048,.451,stone+.38*(curl.g-.59));
  let advect=(.126+.078*sin(t*.67))*radial;
  let swirl=textureSampleLevel(noise,s,vec3f(flow*.181+rift*.118+advect,t*.071),0.);
  let cell=.625*swirl.r+.243*eddy.b+.132*pores.r;
  let poresAndRim=textureSampleLevel(noise,s,vec3f(flow*2.83+.71*(pores.rg-.5),t*.231),0.);
  let bubble=abs(poresAndRim.a-.398);
  let membrane=1.-smoothstep(.015,.094,bubble);
  let lace=smoothstep(.031,.136,abs(cell-.485))*.713+.287*membrane*micro;
  let churn=.24*curl.r+.218*eddy.g+.341*swirl.g+.201*pores.g;
  let mark=1.-exp(-1.85*traces.r);
  let foamAge=.097*mark+.073*traces.g;
  let residue=churn+.138*lace+.134*froth+.074*wake+.034*edge+foamAge;
  let layer=smoothstep(.608,.843,residue)*min(1.,.46*froth+.514*edge+.239*wake+1.426*mark);
  let fizz=max(layer,(.551+.361*swirl.g+.136*lace)*strike);
  let white=vec3f(.653,.904,1.163)+vec3f(1.,.837,.598)*(.344+.996*light+.241*strike);
  let tip=white*(.21+1.15*churn+.47*lace+.52*micro*(pores.b-.5)+.197*min(1.,traces.g));
  return mix(water,tip,fizz)*(1.-.24*(1.-wet))*(1.-.17*smoothstep(325.,1220.,r));
}
${waveField}
${longShadows}`);

export function palaceRiver(ctx: ThreeWebGPUContext, fields: CloudFields, sunMap: THREE.Texture) {
  const { disposables, scene, camera } = ctx;
  const clock = uniform(0);
  const prints = foamField(ctx, clock);
  const splash = uniform(riverHit);
  const atlas = texture(sunMap),
    strength = uniform(0);
  const mirror = planeReflection(ctx, level, 3, 1120);
  const basis = uniform(new THREE.Matrix4());
  const { noise, sun } = fields;
  const material = disposables.track(new THREE.MeshBasicNodeMaterial());
  material.positionNode = surface(positionLocal, splash, clock);
  material.colorNode = optics(
    positionLocal,
    positionWorld,
    cameraPosition,
    sun,
    basis,
    splash,
    clock,
    mirror.projection,
    prints.foam,
    sampler(prints.foam),
    mirror.frame,
    sampler(mirror.frame),
    strength,
    noise,
    sampler(noise),
    atlas,
    sampler(atlas),
  ) as THREE.Node<'vec3'>;
  const bed = disposables.track(new THREE.PlaneGeometry(2 * half, channel + 0.026, 482, 142));
  // Spend the extra vertices under the falling water, where the shortest waves break.
  const vertices = bed.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const t = vertices.getX(i) / (2 * half) + 0.5;
    const k = 0.522;
    const edge = riverHit.x - 30;
    const x =
      t < k
        ? THREE.MathUtils.lerp(-half, edge, t / k)
        : THREE.MathUtils.lerp(edge, half, (t - k) / (1 - k));
    vertices.setX(i, x);
  }
  bed.rotateX(-Math.PI * 0.5);
  const mesh = new THREE.Mesh(bed, material);
  mesh.name = 'Golden Water';
  mesh.position.set(...center);
  mesh.rotation.y = stairYaw;
  mesh.updateMatrixWorld();
  scene.add(mesh);
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Box3().setFromObject(mesh).expandByScalar(0.75);
  const foamBound = new THREE.Sphere(
    mesh.localToWorld(new THREE.Vector3(riverHit.x, 0, riverHit.y)),
    foamReach,
  );
  function render(t: number, toWorld: THREE.Matrix3) {
    clock.value = t;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection, THREE.WebGPUCoordinateSystem, camera.reversedDepth);
    const d = bounds.distanceToPoint(camera.position);
    mesh.visible = d < 2450 && camera.position.y > level && frustum.intersectsBox(bounds);
    strength.value = mesh.visible ? 1 - THREE.MathUtils.smoothstep(d, 147, 306) : 0;
    if (mesh.visible && frustum.intersectsSphere(foamBound)) prints.render();
    // Only the stone, timber and tiled roofs are in this layer. Wave normals distort the cached image every frame.
    if (strength.value > 0.001 && mirror.render(toWorld)) basis.value.copy(camera.matrixWorld);
  }
  return {
    render,
    resize(w: number, h: number) {
      mirror.resize(w, h, 0.738);
    },
    invalidate: mirror.invalidate,
  };
}

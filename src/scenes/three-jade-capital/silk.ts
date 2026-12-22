import { tresses } from './tresses';
import { sew, type Visitor } from './costumes';
import { sunDirection } from './solar';
import type { Gait } from './gait';
import {
  stairFoot,
  stairYaw,
  stairLength,
  flightLength,
  halfLanding,
  tread,
  stepHeight,
} from './layout';
import type { LoadedGLB } from '@engine/three/asset-loader';
import {
  attribute,
  cameraPosition,
  color,
  modelWorldMatrix,
  normalWorld,
  positionWorld,
  positionLocal,
  positionGeometry,
  mix,
  sampler,
  texture,
  uniform,
  uv,
  wgslFn,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

const silk = { vermilion: 0x913128, indigo: 0x2a4754, pearl: 0xddd1ba };
const hems = wgslFn(`
fn silkWind(p:vec3f,rest:vec3f,fabric:vec3f,m:mat4x4f,t:f32)->vec3f{
  let cloth=fabric.x;
  let phase=t+dot(m[3].xz,vec2f(.754,.959));
  let lower=1.-smoothstep(.04,.78,rest.y);
  let cuff=smoothstep(.172,.331,abs(rest.x))*smoothstep(.307,.588,rest.y)*(1.-smoothstep(.81,1.28,rest.y));
  let flare=.54+.27*sin(phase*1.471-rest.z*5.)+.19*sin(phase*2.48+2.68*rest.x);
  let fold=sin(rest.x*34.+rest.z*23.+rest.y*8.1+phase*3.13);
  let wave=sin(3.21*rest.y+phase*1.67)+.41*sin(21.7*rest.z+phase*3.61);
  let train=lower*lower*(1.-smoothstep(-.194,.13,rest.z));
  let edge=cloth*(train*1.36+.3*lower+.317*cuff);
  let dx=edge*(.035*wave+.014*fold+.113*flare);
  let dz=edge*(-.176*flare+.017*fold-.026*wave);
  // Keep the train outside a raised heel as the knee folds forward.
  let rear=(1.-smoothstep(.267,.625,rest.y))*(1.-smoothstep(-.211,-.057,rest.z));
  let coat=(1.-smoothstep(.315,.688,fabric.y))*cloth;
  let pull=clamp(.039+.618*(p.y-rest.y)+.544*(rest.z-p.z),.0,.164);
  let tuck=rear*coat;
  var point=p+vec3f(dx*(1.-.859*tuck),0.,dz-tuck*(pull+max(.0,dz)));
  let front=cloth*smoothstep(.012,.178,rest.z)*(1.-smoothstep(.245,.631,rest.y));
  let calf=coat*(1.-smoothstep(.323,.591,rest.y))*smoothstep(.086,.198,abs(rest.x));
  point.x+=calf*smoothstep(.014,.15,p.z-rest.z)*(.173*rest.x-dx);
  let knee=smoothstep(.016,.307,p.z-rest.z)*front;
  point.z+=knee*(.136-min(dz,.0));
  point.y+=knee*(.098-.04*smoothstep(.27,.59,fabric.y))*(1.-smoothstep(.166,.489,rest.y));
  if(rest.y<.416&&cloth>.01){
    let world=(m*vec4f(point,1.)).xyz;
    let grade=world.xz-vec2f(${stairFoot[0]}.,${stairFoot[2]}.);
    let axis=vec2f(${Math.sin(stairYaw)},${Math.cos(stairYaw)});
    let d=dot(grade,axis);
    let across=abs(dot(grade,vec2f(axis.y,-axis.x)));
    var height=round(m[3].y);
    var walking=.0;
    if(d>0.&&d<${stairLength}&&across<22.){
      walking=smoothstep(.27,.62,fabric.y);
      let j=floor(d/${flightLength});
      let run=clamp((d-j*${flightLength}-${halfLanding})/${tread},.0,120.);
      let lip=ceil(run*.99999);
      height=${stairFoot[1]}.+(120.*j+lip+smoothstep(.81,1.,fract(run))*.528)*${stepHeight};
    }
    let margin=world.y-height;
    let floorLift=max(.0,(.008+.055*train*flare-margin)/max(.2,length(m[1].xyz)));
    let lift=(.078+.038*train+.024*flare)*walking*(1.-smoothstep(.131,.44,rest.y));
    point.y+=max(lift,floorLift)*cloth*(1.-smoothstep(.308,.416,rest.y));
  }
  return point;
}`);

const transmission = wgslFn(`
fn silkRim(n:vec3f,p:vec3f,eye:vec3f,key:vec3f,mask:vec3f,visibility:f32,dye:vec3f,sleeve:f32)->vec3f{
  let v=normalize(p-eye);
  let cuff=smoothstep(.09,.67,sleeve);
  let edge=pow(max(.0,1.-abs(dot(v,n))),2.881+2.026*cuff);
  let grazing=pow(max(.0,dot(v,key)),3.72);
  let glow=clamp(.433+.846*dot(n,key),0.,1.);
  let golden=vec3f(1.,.682,.33);
  let thread=mix(golden,golden*(.119+.931*sqrt(max(dye,vec3f(0.)))),cuff*.934);
  let rim=edge*(.108+grazing*.813)*(.127+glow)*thread*(.716+mask.x*.46-.279*cuff);
  let veil=mask.x*(dye+.039)*(.109+grazing*.319)*golden*glow;
  let bounce=vec3f(1.,.751,.481)*(.362-.263*n.y)*(.274+.37*glow);
  return (rim+veil+dye*bounce)*smoothstep(.01,.791,visibility);
}`);

const dye = wgslFn(`
fn brocade(base:vec3f,mask:vec3f,fabric:vec3f,u:vec2f,p:vec3f,cut:vec4f,atlas:texture_2d<f32>,s:sampler)->vec4f{
  let l=dot(base,vec3f(.31,.57,.12));
  let pearl=1.-smoothstep(.26,.73,mask.g);
  let glint=smoothstep(.12,.51,abs(base.r-base.b))*smoothstep(.16,.48,l);
  let yarn=sin(u.x*1842.+2.3*sin(u.y*284.+u.x*171.));
  let thread=.007*max(.0,yarn)*(1.-smoothstep(.0,.0027,fwidth(u.x)));
  let clean=pearl*smoothstep(.344,.457,cut.y)*(1.-smoothstep(.481,.557,cut.y))*(1.-smoothstep(.142,.173,abs(cut.x)));
  let brightness=mix(l,.55,clean);
  let ink=fabric*clamp(pow(max(.0,brightness),.83)*1.54,.026,1.327);
  let trim=vec3f(.943,.55,.207)*(.462+.737*l);
  let cutUV=vec2f(cut.x+cut.z*.41,cut.y+.34*abs(cut.x));
  let back=vec2f(p.x+p.z*.32,p.y+.094*p.x);
  let woven=mix(back,cutUV,cut.a)*vec2f(1.717,-1.854);
  let filigree=textureSampleGrad(atlas,s,.503+.494*fract(woven),dpdx(woven)*.494,dpdy(woven)*.494);
  let gold=smoothstep(.044,.483,filigree.g);
  let binding=1.-smoothstep(.001,.004,abs(abs(cut.y-mix(.17,.143,pearl))-.046));
  let cuff=mix(.591,.64,pearl)-abs(cut.x);
  let edge=abs(cuff-.029);
  let ribbon=1.-smoothstep(.002,.005,min(edge,abs(edge-.019)));
  let sash=mask.b*(1.-cut.a);
  let cord=clamp(sash*.149+binding*sash*.96+ribbon+sash*gold,0.,1.);
  let plumage=1.-smoothstep(.061,.246,abs(abs(p.x)-.159+.137*sin(p.y*5.9+.412*p.z)));
  let weave=mix(.367,.78,plumage)*gold;
  let motif=smoothstep(.022,.044,abs(cut.z-.021));
  let stamp=clamp(gold*(.317+.33*cut.a)+.894*weave*motif,.0,1.);
  let pattern=clamp(glint*mask.g+.533*stamp+cord+.283*smoothstep(.0,.12,base.g-base.r),.0,.998);
  let silk=mix(ink,trim,pattern*.794)+thread;
  let darkness=mix(vec3f(.117,.184,.282),vec3f(.203,.31,.366),pearl);
  let girdle=mix(silk,darkness,(1.-cord)*smoothstep(.39,.76,sash)*.831);
  let edging=mix(girdle,trim*.72,stamp*.301);
  if(mask.g<-.5){
    let edgeStitch=1.-smoothstep(.001,.003,abs(p.y-.025));
    let sole=1.-smoothstep(.019,.023,p.y);
    let satin=vec3f(.037,.029,.026)+fabric*.38;
    return vec4f(mix(satin,vec3f(.57,.473,.349),sole)+trim*edgeStitch,.1+.36*edgeStitch);
  }
  var dye=mix(base,edging,mask.x);
  var glossy=mask.x*clamp(.79*stamp+.944*cord,.0,1.);
  if(cut.y>.226 && cut.y<.656 && cut.a<.53){
    let a=cut.x+.004;
    let height=cut.y-mix(.484,.487,pearl);
    let front=smoothstep(.017,.076,cut.z);
    let cross=height+1.316*a;
    let v=height-1.316*abs(a);
    let delta=cut.y-.626-v;
    let neckline=.5*(cut.y-.626+v+sqrt(delta*delta+.004));
    let around=mix(cut.y-.625,neckline,front);
    let taper=(1.-smoothstep(.081+.037*pearl,.126+.028*pearl,abs(a)))*(1.-smoothstep(.27,.47,cut.a));
    let diagonal=front*smoothstep(.231,.31,cut.y)*(1.-smoothstep(-.002,.002,cross))*(1.-smoothstep(-.043,.027,height));
    let lapel=mix(around,cross,diagonal);
    let seam=1.-smoothstep(.0011,.0032,abs(abs(lapel+.041)-.022));
    let trimDye=mix(fabric*.437,vec3f(.026,.072,.115),.398*pearl);
    let brocade=mix(trimDye,trim*.74,.063+.54*gold);
    let piping=mix(brocade,trim,seam);
    let liner=mix(vec3f(.68,.591,.513),vec3f(.113,.152,.185),pearl)+thread;
    let silkBand=mix(piping,liner,smoothstep(-.0185,-.015,lapel));
    let reveal=smoothstep(-.068,-.064,lapel)*taper;
    let satin=mix(edging,silkBand,reveal);
    let wear=1.-smoothstep(-.001,.002,around);
    let drape=1.-.319*exp(-abs(lapel)*289.)-.211*exp(-abs(lapel+.068)*177.);
    let natural=mix(base,vec3f(.684,.58,.41),pearl*(1.-smoothstep(.17,.48,base.b))*smoothstep(.228,.594,base.g));
    dye=mix(dye,mix(natural,satin*drape,wear),taper);
    glossy=mix(glossy,mix(glossy,.76*seam+.19*gold,reveal)*wear,taper);
  }
  if(pearl>.5&&cut.y>.607){
    let nape=smoothstep(.609,.679,cut.y)*(1.-smoothstep(.011,.048,cut.z));
    let cap=smoothstep(.769,.79,cut.y);
    let band=1.-smoothstep(.003,.007,abs(cut.y-.791));
    let horsehair=vec3f(.012,.011,.014)+thread+vec3f(.011,.007,.004)*band;
    dye=mix(dye,horsehair,max(nape,cap));
  }
  return vec4f(dye,glossy);
}`);

export function dress(
  source: LoadedGLB,
  robe: Visitor,
  ornament: THREE.Texture,
  shade?: Uint8Array,
  boots?: THREE.BufferGeometry,
) {
  let original: THREE.Mesh | undefined;
  source.scene.traverse((child) => {
    if (child instanceof THREE.Mesh) original = child;
  });
  if (
    !original ||
    !(original.material instanceof THREE.MeshStandardMaterial) ||
    !original.material.map
  )
    throw new Error('Missing court costume');
  const { geometry, man, floor } = sew(original.geometry, robe, boots);
  const vis = new Float32Array(geometry.getAttribute('position').count);
  const seams = geometry.getAttribute('tailoring');
  for (let i = 0; i < vis.length; i++) {
    const visibility = (shade?.[i] ?? 63) / 63;
    const sleeve = seams.getW(i);
    const fold =
      0.27 + 0.202 * sleeve + 0.201 * THREE.MathUtils.smoothstep(seams.getY(i), -0.181, 0.327);
    vis[i] = 1 - fold * (1 - visibility * visibility) * 0.773;
  }
  geometry.setAttribute('drape', new THREE.BufferAttribute(vis, 1));
  const material = new THREE.MeshPhysicalNodeMaterial();
  const seconds = uniform(0);
  const cloth = attribute('fabric', 'vec3'),
    light = attribute('drape', 'float');
  material.positionNode = hems(positionLocal, positionGeometry, cloth, modelWorldMatrix, seconds);
  const tex = original.material.map;
  tex.anisotropy = 4;
  const pattern = texture(ornament);
  const rest = attribute('tailoring', 'vec4');
  const woven = (
    dye(
      texture(tex).rgb,
      cloth,
      color(silk[robe]),
      uv(),
      positionGeometry,
      rest,
      pattern,
      sampler(pattern),
    ) as THREE.Node<'vec4'>
  ).toVar();
  material.colorNode = woven.rgb.mul(mix(0.76, 1, light));
  material.roughnessNode = mix(0.839, 0.671, woven.a);
  material.metalnessNode = woven.a.mul(0.094);
  material.sheenNode = woven.rgb.add(0.157).mul(0.157).mul(cloth.x);
  material.sheenRoughness = 0.764;
  material.aoNode = light;
  material.emissiveNode = transmission(
    normalWorld,
    positionWorld,
    cameraPosition,
    uniform(sunDirection),
    cloth,
    light,
    woven.rgb,
    rest.w,
  );
  material.normalMap = original.material.normalMap;
  material.normalScale.setScalar(0.457);
  return {
    geometry,
    material,
    man,
    floor,
    robe,
    seconds,
    hair: robe === 'pearl' ? null : tresses(robe, floor, seconds),
    tint: new THREE.Color(silk[robe]),
  };
}

type Costume = ReturnType<typeof dress>;
export interface Attention {
  turn: number;
  incline: number;
  interest: number;
}

export function rig(costume: Costume) {
  const { geometry, material, man, floor } = costume;
  const bones: THREE.Bone[] = [];
  function joint(name: string, parent: THREE.Bone | null, x: number, y: number, z: number) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y - floor, z);
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.worldToLocal(bone.position);
      parent.add(bone);
    }
    bones.push(bone);
    return bone;
  }
  const pelvis = joint('Pelvis', null, 0, 0.062, 0.057);
  const torso = joint('Spine', pelvis, 0, 0.187, 0.05);
  const head = joint('Head', torso, 0, 0.587, 0.045);
  const arms = [1, -1].map((sign) => {
    const upper = joint('Shoulder' + sign, torso, sign * (man ? 0.18 : 0.137), 0.532, 0.035);
    const lower = joint('Elbow' + sign, upper, sign * 0.231, 0.246, 0.085);
    return { upper, lower, sign };
  });
  const legBones = [1, -1].map((sign) => {
    const upper = joint('Hip' + sign, pelvis, sign * 0.111, 0.031, 0.036);
    const lower = joint('Knee' + sign, upper, sign * 0.114, -0.462, 0.036);
    return { upper, lower, sign };
  });
  const legs = legBones.map((leg) => ({
    ...leg,
    ankle: joint('Ankle' + leg.sign, leg.lower, leg.sign * 0.16, -0.868, 0.036),
  }));
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.add(pelvis);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  const hair = costume.hair && new THREE.SkinnedMesh(costume.hair.geometry, costume.hair.material);
  if (hair) {
    mesh.add(hair);
    hair.bind(skeleton, mesh.bindMatrix);
    hair.frustumCulled = false;
    hair.receiveShadow = true;
  }
  mesh.receiveShadow = true;
  mesh.boundingSphere = geometry.boundingSphere!.clone();
  mesh.boundingSphere.radius *= 1.53;
  const origin = pelvis.position.clone();
  const rest = torso.position.clone();
  function pose(t: number, walking: number, attention: number, gaze: Attention, gait?: Gait) {
    const beat = gait?.phase ?? 0;
    const step = Math.sin(beat) * walking;
    const stride = Math.cos(beat) * walking;
    const rise = gait ? 0 : walking * (1 - Math.cos(2 * beat)) * 0.014;
    const breathe = 0.0042 * Math.sin(t * 1.729);
    const sway = (1 - walking) * Math.cos(t * 0.815);
    pelvis.position.set(
      origin.x + (gait ? 0 : -0.014 * stride + 0.009 * sway),
      origin.y + rise,
      origin.z,
    );
    pelvis.rotation.set(
      gait ? 0 : walking * 0.021,
      gait ? 0 : 0.027 * step,
      gait ? 0 : -0.013 * stride,
    );
    torso.position.copy(rest);
    torso.position.x -= 0.024 * stride;
    torso.rotation.set(
      0.038 + walking * 0.091 + breathe * 2,
      -0.107 * step + 0.044 * Math.sin(t * 0.612) + 0.036 * sway,
      0.028 * stride - 0.037 * sway,
    );
    const aside = man ? 0.6 * Math.sin(t * 0.343) : costume.robe === 'indigo' ? 1 : -1;
    const glance = THREE.MathUtils.smoothstep(Math.cos(t * 0.792), -0.22, 0.874);
    head.rotation.set(
      -0.059 + 0.046 * Math.cos(t * 1.195) + 0.062 * glance,
      attention + 0.069 * Math.sin(t * 0.95) + 0.061 * step + aside * glance * 0.114,
      0.029 * Math.cos(t * 0.714) - 0.018 * stride,
    );
    const interest = gaze.interest;
    head.rotation.x += (gaze.incline - head.rotation.x - torso.rotation.x) * interest * 0.639;
    head.rotation.y += (gaze.turn - head.rotation.y - torso.rotation.y) * interest * 0.814;
    const spine = pelvis.rotation.y + torso.rotation.y;
    head.rotation.y = THREE.MathUtils.clamp(head.rotation.y, -0.217 - spine, 0.217 - spine);
    for (const { upper, lower, sign } of arms) {
      const folded = man || costume.robe === 'vermilion';
      const flex = man ? 0.22 : folded ? 0.416 : 0.819;
      upper.rotation.x =
        (folded ? 0.077 : 0.18) + flex * sign * step * 0.191 + 0.026 * Math.sin(1.133 * t + sign);
      upper.rotation.z = sign * (-0.022 + flex * 0.022 + 0.011 * Math.sin(t * 1.24 + sign));
      lower.rotation.x =
        -(folded ? 0.083 : 0.107) + flex * step * sign * 0.086 - 0.047 * Math.cos(t * 2.406);
      lower.rotation.y = sign * (-0.023 - 0.051 * Math.sin(t * 0.764));
      lower.rotation.z = 0.036 * Math.cos(t * 1.46 + sign) + 0.034 * step;
    }
    for (const { upper, lower, ankle, sign } of legs) {
      const moving = Math.max(0, stride * sign);
      const limb = sign === 1 ? gait?.left : gait?.right;
      const pitch = limb?.pitch ?? -step * sign * 0.256 - 0.113 * moving;
      const bend = limb?.bend ?? 0.279 * moving;
      upper.rotation.x = pitch;
      lower.rotation.x = bend;
      ankle.rotation.x = (limb?.flex ?? 0) - pitch - bend;
    }
  }
  return { mesh, pose, skeleton };
}

// Weld below-pixel folds on the relaxed garment. The crowd retains the
// silhouette of the full costume without carrying a skeleton per distant walker.
export function crowdMesh(costume: Costume, cells = 18) {
  const g = costume.geometry;
  const src = g.getAttribute('position');
  const mask = g.getAttribute('fabric');
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const table = new Map<number, number>();
  const remap = new Uint32Array(src.count);
  const skin = new THREE.Color(0xd29974),
    hair = new THREE.Color(0x241921);
  for (let i = 0; i < src.count; i++) {
    const x = src.getX(i),
      y = src.getY(i),
      z = src.getZ(i);
    const id =
      Math.round((x + 1) * cells) + Math.round(y * cells) * 64 + Math.round((z + 1) * cells) * 4096;
    let index = table.get(id);
    if (index === undefined) {
      index = vertices.length / 3;
      table.set(id, index);
      vertices.push(x, y, z);
      const tint = mask.getX(i) > 0.38 ? costume.tint : y > 1.736 || z < 0.067 ? hair : skin;
      colors.push(tint.r, tint.g, tint.b);
    }
    remap[i] = index;
  }
  const elements = g.index!;
  for (let i = 0; i < elements.count; i += 3) {
    const a = remap[elements.getX(i)]!,
      b = remap[elements.getX(i + 1)]!,
      c = remap[elements.getX(i + 2)]!;
    if (a !== b && b !== c && c !== a) indices.push(a, b, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

import { Box3, Frustum, Matrix4, type PerspectiveCamera, Vector3 } from 'three/webgpu';
import { pineSites } from './pine-sites';

const wisps = [
  [-85, 33, -248, 21.8],
  [229, 24, -264, 20.7],
  [-386, 74, -897, 35.4],
  [-137, 27, 216, 24.4],
  [-473, 127, -1227, 42.8],
  [-306, 51, -459, 26.68],
  [-175, 65, -713, 29.17],
  [-31, 66, -93, 32.7],
  [-267, 83, -898, 36.1],
  [9, 47, -203, 32.3],
] as const;

const overhangs = pineSites.map(
  ({ foot, mist: [x, y, z, radius] }) => [foot[0] + x, foot[1] + y, foot[2] + z, radius] as const,
);

// The last three values give the height, width and profile (column or cloud street).
const ridges = [
  [1526, 189, -4238, 282, 0.991, 1.235, 0],
  [3887, 114, -3841, 229, 0.81, 1.49, 1],
  [-5656, 135, 544, 389, 0.954, 1.485, 0],
  [-1359, 352, 3600, 421, 0.92, 1.72, 0],
  [4460, 150, 1826, 275, 0.69, 1.72, 1],
  [10607, 401, -2895, 469, 1.18, 1.66, 1],
  [14750, 532, 473, 394, 0.91, 1.12, 0],
  [-4787, 574, -13426, 368, 0.856, 1.62, 1],
  [-1625, 977, -16292, 537, 1.146, 1.474, 0],
  [2289, 163, 7863, 389, 1.036, 1.48, 0],
  [3921, 220, 8752, 297, 0.67, 1.44, 1],
  [-14868, 135, -1968, 395, 0.878, 1.49, 1],
  [-11367, 158, -6784, 369, 0.867, 1.53, 0],
  [-5618, 146, -2724, 389, 0.773, 1.44, 1],
  [-545, 85, -5352, 192, 0.735, 1.73, 1],
  [7166, 135, 1336, 312, 0.711, 1.48, 1],
  [-13774, 245, -3101, 206, 0.592, 1.21, 0],
  [-3163, 142, 11444, 367, 0.682, 1.644, 1],
] as const;
const placements = [...ridges, ...wisps, ...overhangs];
const trees = ridges.length + wisps.length;
const wispLift = 0.17;
const profiles = placements.map((_, i) => {
  // An independent seed keeps the wisps in place when adding distant ridges.
  const phase = 2.781 * (i < ridges.length ? i : 13 + i - ridges.length);
  const ridge = ridges[i];
  const width = ridge?.[5] ?? 1;
  const height = ridge?.[4] ?? 1 / (1.829 + 0.451 * Math.cos(phase + 1.56));
  return [width, height, ridge?.[6] ? 0.25 : -0.25, phase] as const;
});
function vector(row: readonly [number, number, number, number, ...number[]]) {
  return `vec4f(${row
    .slice(0, 4)
    .map((v) => v.toFixed(7))
    .join(',')})`;
}
const extent = [5.44, 3.32, 3.58] as const;

// Reject entire banks once per view, before every sky ray tests its own interval.
export function bankCulling(camera: PerspectiveCamera) {
  if (placements.length > 32) throw new RangeError('Cloud bank visibility exceeds a single word');
  const projection = new Matrix4();
  const frustum = new Frustum();
  const bounds = placements.map(([x, y, z, r], i) => {
    const [sx, sy] = profiles[i]!;
    const size = new Vector3(
      extent[0] * sx,
      extent[1] * sy,
      extent[2] * (0.67 + 0.33 * sx),
    ).multiplyScalar(2 * r);
    const center = new Vector3(x, y + 2 * r * sy, z);
    const box = new Box3().setFromCenterAndSize(center, size).expandByScalar(0.01);
    const { min, max } = box;
    return { box, lo: min.y, hi: max.y };
  });
  return (sea: number) => {
    const eye = camera.position;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
    let mask = 0;
    for (let i = 0; i < bounds.length; i++) {
      const { box, lo, hi } = bounds[i]!;
      if (i >= trees) {
        const [x, , z] = placements[i]!;
        if (Math.hypot(eye.x - x, eye.z - z) >= 840) continue;
      }
      const lift = i < ridges.length ? sea : i < trees ? wispLift * sea : 0;
      box.min.y = lo + lift;
      box.max.y = hi + lift;
      if (box.distanceToPoint(eye) < 8400 && frustum.intersectsBox(box)) mask |= 1 << i;
    }
    return mask >>> 0;
  };
}

export const stormFronts = `
const trees=${trees};
const highMask=${2 ** ridges.length - 1}u;
const fronts=array<vec4f,${placements.length}>(
  ${placements.map(vector).join(',\n  ')}
);
const profile=array<vec4f,${profiles.length}>(
  ${profiles.map(vector).join(',\n  ')}
);
fn frontLayer(low:bool,visible:u32,eye:vec3f,tide:f32,ray:vec3f,stop:f32,beam:vec3f,air:WindField,mu:f32,phase:f32,
    flow:vec3f,jitter:f32,quality:f32,cone:f32,
    field:texture_3d<f32>,light:texture_3d<f32>,f:sampler,n:texture_3d<f32>,s:sampler)->vec4f{
  var mask=visible&select(highMask,~highMask,low);
  if(mask==0u||(!low&&(stop<260. || (ray.y<-.32&&eye.y<435.)))){return vec4f(0.,0.,0.,1.);}
  let signRay=select(vec3f(-1.),vec3f(1.),ray>=vec3f(0.));
  let inv=signRay/max(vec3f(.0001),abs(ray));
  var result=vec3f(0.);
  var remaining=1.;
  var meanDepth=0.;
  let pathLight=vec3f(.452,.566,.757)+direct*(.039+.091*pow(max(.0,mu),6.));
  let mist=mix(atmospheric(ray,mu),pathLight,select(.377,.0,low));
  let span=vec3f(11.6,7.5,11.6);
  let centerAtlas=vec3f(0.,2.,0.);
  let lifted=eye-vec3f(0.,${wispLift}*tide,0.);
  while(mask!=0u){
    let j=i32(firstTrailingBit(mask));
    mask&=mask-1u;
    if(low&&j<trees&&stop<24.){continue;}
    let bank=fronts[j];
    let local=select(lifted,eye,j>=trees)-bank.xyz;
    let scale=profile[j];
    let reach=vec3f(scale.xy,.67+.33*scale.x)*bank.w;
    let center=local-vec3f(0.,2.,0.)*reach;
    let half=vec3f(${extent.join(',')})*reach;
    let t0=(-half-center)*inv;
    let t1=(half-center)*inv;
    let a=min(t0,t1);
    let b=max(t0,t1);
    let near=max(0.,max(a.x,max(a.y,a.z)));
    let far=min(min(b.x,min(b.y,b.z)),min(stop,8400.));
    if(near>=far){continue;}
    // A bounding box can be mostly clear air. Only occupied intervals may
    // obscure the next bank, even when several boxes overlap on the horizon.
    let feet=j>=trees;
    let stretch=vec3f(1.,1.,-1.)*bank.w/reach;
    let r=ray*stretch;
    let origin=local*stretch/bank.w;
    let angle=cone*.5*(near+far)/bank.w;
    let stride=mix(.045,select(.085,.112,low&&!feet),smoothstep(.0018,.008,angle));
    let step=max(mix(.146,stride,quality),(far-near)/(bank.w*276.));
    let offset=scale.w;
    let lean=select(.264,.097,low)*sin(offset+.78);
    let tile=scale.z;
    let finish=far/bank.w;
    var t=near/bank.w;
    var tr=1.;
    var sum=vec3f(0.);
    var moment=0.;
    for(var i=0;i<276;i++){
      if(t>=finish||tr<.006){break;}
      let ds=min(finish-t,step);
      let p=origin+r*(t+ds*jitter)+select(vec3f(0.),vec3f(0.,0.,.237),low);
      var shear=vec3f(lean*p.y,.083*sin(offset+p.x*1.7),.161*sin(offset+p.x*2.47)+lean*p.x*.33);
      if(!low){
        let storm=turbulence(.114*p+.397*offset,n,s);
        let swell=.61*(storm.r-.5)+.228*sin(.91*p.x+offset);
        shear+=vec3f(.45*(storm.b-.5),swell,.476*(storm.g-.5));
      }
      let uv=(p+shear-centerAtlas)/span+.5;
      let q=weatherWind(p+shear,uv,air,false,n,s);
      let cell=(q-centerAtlas)/span+.5+vec3f(0.,0.,tile);
      if(abs(q.z)>2.86){t+=step;continue;}
      let d=textureSampleLevel(field,f,cell,0.).r-.5;
      if(d>-.203){
        let k=condensate(edgeDensity(q,d,flow,t*cone,quality>.653,n,s)-select(.0,.061,low));
        if(k>.0003){
          let lightIn=inscatter(q,cell,beam,mu,k,phase,flow,false,0.,t*cone,SunPath(0.,0.,0.),field,light,f,n,s);
          let distance=t*bank.w;
          let horizon=1.-smoothstep(-.096,.214,ray.y);
          let skirt=(1.-smoothstep(.39,2.06,q.y))*smoothstep(2011.,5350.,distance);
          let airPath=distance*(.000053+.000021*horizon);
          let haze=1.-exp(-airPath)*(1.-.22*skirt)*(1.-smoothstep(5020.,8400.,distance));
          let sigma=select(36.,select(2.713,13.,feet),low);
          let fade=(1.-smoothstep(6350.,8400.,distance))*(1.-.41*skirt);
          let w=tr*(1.-exp(-k*sigma*ds*fade*fade));
          moment+=distance*w;
          let tint=select(lightIn,lightIn*.769+skyFill*.233,low);
          sum+=w*mix(tint,mist,haze);
          tr-=w;
        }
      }
      let skip=clamp(floor((-d-.173)*.751/step),0.,3.);
      t+=step*(1.+skip);
    }
    if(tr<1.){
      let d=moment/max(.00001,1.-tr);
      let behind=smoothstep(-.28*bank.w,.28*bank.w,d-meanDepth);
      let incoming=(1.-tr)*mix(1.,remaining,behind);
      result=mix(sum+tr*result,result+remaining*sum,behind);
      remaining*=tr;
      meanDepth=mix(meanDepth,d,incoming/max(.00001,1.-remaining));
    }
  }
  return vec4f(result,remaining);
}
`;

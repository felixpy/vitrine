import { wgslFn } from 'three/tsl';
import { swell, shadowOnVapour } from './wake';
import { stormFronts } from './cloud-banks';
import { shelterField } from './shelter';
import { longShadows } from './solar';
import { currents, illumination, marineLayer, stairMist } from './cloud-sky';
import { microphysics } from './cloud-bake';

export const seaOfClouds = wgslFn(`
fn cloudIntegral(eye:vec3f,ray:vec3f,stop:f32,coord:vec2f,seconds:f32,frame:f32,seaLevel:f32,quality:f32,sun:vec3f,
  field:texture_3d<f32>,light:texture_3d<f32>,f:sampler,
  bank:texture_3d<f32>,bankLight:texture_3d<f32>,b:sampler,n:texture_3d<f32>,s:sampler,atlas:texture_2d<f32>,sa:sampler,courts:texture_2d<f32>,cs:sampler,wake:vec4f,swimmer:vec4f,axis:vec3f,visible:u32)->vec4f{
  let start=eye-vec3f(0.,seaLevel,0.);
  let limit=min(76.,stop/cloudScale);
  let mu=clamp(dot(sun,ray),-1.,1.);
  let phase=miePhase(mu);
  let beam=sun*vec3f(1.,1.,-1.);
  let cone=.449*length(dpdx(ray));
  let id=vec2u(coord);
  var seed=(id.x*19349663u)^(id.y*73856093u);
  seed=(seed^(seed>>16u))*1664525u+1013904223u;
  let bits=(seed^(seed>>11u))*2246822519u;
  let shift=f32(bits&65535u)/65536.;
  // Spread the first three samples after a cut. Swapping strata on phases
  // 3 and 7 reduces flicker on moving rims while preserving all eight samples.
  let jitter=fract(shift+frame*.375+select(0.,.5,(i32(frame)&3)==3));
  let wind=windField(seconds);
  let flow=erosionFlowAt(seconds);
  var t=0.;
  var sum=vec3f(.0);
  var tr=1.;
  var moment=0.;
  var shadow=0.;
  let step=mix(.102,mix(.047,.058,smoothstep(.00046,.0011,cone)),quality);
  for(var i=0;i<286;i++){
    if(t>=limit||tr<.004){break;}
    let pos=start+ray*(t*cloudScale);
    let terrain=wakeHeight(pos.xz,seaLevel,courts,cs,wake);
    let elevation=pos.y-terrain.y;
    let passage=nearStair(pos,seaLevel);
    if(elevation>143.&&!passage){
      if(ray.y>.5||(pos.y>1020.&&ray.y>=0.)){break;}
      t+=max(.128,(elevation-138.)/(cloudScale*max(.173,.83-ray.y)));
      continue;
    }
    let stride=marchSpacing(t,step);
    let clearAir=smoothstep(68.,146.,elevation);
    let ds=min(limit-t,max(stride,.235*clearAir));
    let hit=pos+ray*(jitter*ds*cloudScale);
    let world=hit+vec3f(.0,seaLevel,.0);
    var vapour=vec2f(0.);
    if(passage){vapour=updraft(world,wind,seaLevel,n,s);}
    let veil=vapour.x;
    if(veil>.0003){
      let occ=courtShadow(world,dot(world,sun),atlas,sa);
      let scatter=exp(-6.7*veil);
      let gleam=(.47+.038*phase)*(.14+.86*scatter)*(1.-.84*occ);
      let fill=skyFill*(.226+.236*scatter+.22*vapour.y)+direct*(.02+(.129+.62*gleam)*vapour.y*vapour.y)+vec3f(.094,.061,.071);
      let w=tr*(1.-exp(-veil*stairExtinction*ds));
      moment+=t*w;
      sum+=fill*w;
      tr-=w;
    }
    if(elevation>146.){
      t+=ds;
      continue;
    }
    let heights=wakeHeight(hit.xz,seaLevel,courts,cs,wake);
    let walk=heights.x-world.y;
    if(walk< -46.){t+=ds;continue;}
    let bulk=bankPoint(hit,heights.y);
    let q=weatherWind(bulk,seaUV(bulk),wind,true,n,s);
    let uv=seaUV(q);
    let shape=textureSampleLevel(field,f,uv,0.).r-.5;
    let depth=heights.y-hit.y;
    if(depth>8.&&walk>6.){
      let fog=smoothstep(8.,101.,depth)*smoothstep(6.,46.,walk);
      let fill=skyFill*.376+direct*(.016+.011*mu*mu);
      let w=tr*(1.-exp(-fog*2.273*ds));
      sum+=w*fill;
      moment+=t*w;
      tr-=w;
    }
    var d=shape;
    if(d>-.21){d-=.823*ceiling(world,walk,seconds,n,s);}
    if(d>-.203){
      // Integrate a penumbra across the cloud rather than resolving each
      // individual pier as a sharp band in the mist.
      let disk=vec2f(jitter,fract(jitter*5.+t*4.382))-.5;
      let sampleAt=world+vec3f(disk.x,0.,disk.y)*(3.8+min(t,28.)*.496);
      let detail=eddyPoint(hit,bulk,q);
      var rho=d;
      if(rho<.39){rho=edgeDensity(detail,rho,flow,t*cone,quality>.653,n,s);}
      let k=condensate(rho);
      if(k>.0002){
        let eclipse=courtShadow(sampleAt,dot(sampleAt,sun),atlas,sa);
        // A carved edge sees more sky than the unbroken volume in the light cache.
        let upSun=wakeHeight(hit.xz+sun.xz*13.,seaLevel,courts,cs,wake);
        let bend=.039*(.428*sun.y+1.428*clamp((heights.y-upSun.y)/13.,-1.,1.));
        let slope=walk-(upSun.x-world.y-13.*sun.y);
        let cut=shape-d;
        let gap=smoothstep(0.,.422,cut)*smoothstep(-24.,24.,slope);
        let path=SunPath(bend,cut*clamp(.961+.009*slope,.48,1.22),gap);
        var source=inscatter(detail,uv,beam,mu,k,phase,flow,true,eclipse,t*cone,path,field,light,f,n,s);
        var local=k;
        if(t<1.4){
          let eddy=turbulence(q*.93-seconds*.001,n,s);
          let wet=smoothstep(.12,.84,.62*eddy.r+.38*eddy.b);
          let near=smoothstep(.18,1.29,t);
          local*=mix(.034+.11*wet,1.,near);
          source*=mix(.54+wet*.87,1.,near);
        }
        let w=tr*(1.-exp(-local*21.*ds));
        moment+=w*t;
        sum+=w*source;
        tr-=w;
      }
    }
    t+=ds;
    // A moving edge may change which empty intervals are skipped. The
    // next occupied sample must stay on the same ray lattice either way.
    if(!passage && shape<-.238 && !(depth>8. && walk>6.)){
      let empty=(-shape-.212)*.84;
      let startSkip=t;
      for(var j=0;j<5;j++){
        let skip=marchSpacing(t,step);
        if(t+skip>startSkip+empty){break;}
        t+=skip;
      }
    }
  }
  tr*=smoothstep(.004,.008,tr);
  let dist=moment/max(1.-tr,.0001);
  let center=eye+ray*(dist*cloudScale);
  if(tr<.999){
    let near=center+sun*209.;
    let far=center+sun*591.;
    let over=fieldHeight(near.xz,seaLevel,courts,cs).y+seaLevel-near.y;
    let distant=fieldHeight(far.xz,seaLevel,courts,cs).y+seaLevel-far.y;
    let shade=.68*smoothstep(-91.,68.,over)+.32*smoothstep(-138.,138.,distant);
    sum*=1.-vec3f(.347,.31,.168)*shade;
  }
  sum=sunThroughBack(sum,center,sun,swimmer,axis,1.-tr);
  let fog=1.-exp(-.0086*dist)*(1.-smoothstep(17.,73.,dist));
  let mist=atmospheric(ray,mu);
  var upper=vec4f(0.,0.,0.,1.);
  if(tr>.006){
    upper=frontLayer(false,visible,start,0.,ray,stop,beam,wind,mu,phase,flow,jitter,quality,cone,bank,bankLight,b,n,s);
  }
  let reach=mix(dist*cloudScale+39.,stop,smoothstep(.028,.536,tr));
  let wisps=frontLayer(true,visible,eye,seaLevel,ray,min(stop,reach),beam,
     wind,mu,phase,flow,jitter,quality,cone,bank,bankLight,b,n,s);
  let travel=min(29.,moment+tr*limit);
  if(travel>.01){
    let len=travel/11.;
    let offset=f32(bits>>16u)/65536.;
    for(var i=0;i<11;i++){
      let dither=fract(offset+.375*frame+.382*f32(i));
      let point=start+ray*(len*(f32(i)+dither)*cloudScale);
      let terrain=wakeHeight(point.xz,seaLevel,courts,cs,wake);
      let bp=bankPoint(point,terrain.y);
      // The broad shafts need only the motion of the cloud body.
      let sample=bp-downwind*wind.travel;
      let visc=textureSampleLevel(light,f,seaUV(sample),0.).r;
      let world=point+vec3f(0.,seaLevel,0.);
      let penumbra=vec2f(dither,fract(.042*len+.716*dither+.683*f32(i)))-.5;
      let shadedAt=world+vec3f(penumbra.x,penumbra.y,0.)*min(137.,.096*distance(world,eye));
      let eclipse=courtShadow(shadedAt,dot(shadedAt,sun),atlas,sa);
      let floorY=terrain.x;
      let unblocked=mix(visc*visc,1.,smoothstep(-36.,9.,world.y-floorY));
      shadow+=(1.-unblocked*(1.-eclipse))*len;
    }
  }
  let obscured=min(shadow,travel)*(1.-.839*smoothstep(.125,.418,ray.y));
  let forward=pow(max(.0,mu),8.);
  let dim=exp(-min(.46,.33*obscured*(.053+forward*.057)*(.74+.26*tr)));
  let shafts=direct*.614*(.00052+.0048*forward)*max(0.,travel-obscured)*exp(-.086*obscured)
    *(1.-smoothstep(.083,.351,ray.y));
  let background=vec4f((mix(sum,mist*(1.-tr),fog)+tr*upper.rgb+(1.-dim)*vec3f(.197,.276,.396))*dim+shafts,tr*dim*upper.a);
  return vec4f(wisps.rgb+wisps.a*background.rgb,wisps.a*background.a);
}
fn marchSpacing(t:f32,step:f32)->f32{
  return step*(.366+.634*smoothstep(.06,1.48,t)+.094*t)+max(0.,t-10.)*.016;
}
${swell}
${shadowOnVapour}
${currents}
${illumination}
${marineLayer}

${stairMist}

${stormFronts}
${shelterField}
${longShadows}`);

export const sunAndSky = wgslFn(`
fn daybreak(d:vec3f,eye:vec3f,distance:f32,base:vec3f,cloud:vec4f,t:f32,sea:f32,sun:vec3f,n:texture_3d<f32>,s:sampler,courts:texture_2d<f32>,cs:sampler,wake:vec4f)->vec3f {
  let mu=clamp(dot(sun,d),-1.,1.);
  let a=1.-mu;
  let air=atmospheric(d,mu);
  let aerial=mix(vec3f(.245,.404,.547),air,.303+.512*pow(max(.0,mu),3.));
  let fog=1.-exp(-distance*(.000072+.00000003*distance));
  var radiance=mix(base,aerial,fog);
  if(distance>216.&&distance<10700.){
    let p=eye+d*distance;
    let above=p.y-sea-wakeHeight(p.xz,sea,courts,cs,wake).y;
    let haze=1.-smoothstep(-11.,113.,above);
    let bank=skyFill*.619+air*.217+direct*(.036+.049*pow(max(.0,mu),4.));
    // The cloud integral converges to the sky colour at its far bound.
    // Let distant supports vanish into the same air below the cloud bed.
    let remote=smoothstep(2990.,cloudScale*73.,distance);
    let veil=haze*smoothstep(216.,2231.,distance);
    radiance=mix(radiance,bank,veil*(.478+.371*smoothstep(1210.,4040.,distance))*(1.-remote));
    radiance=mix(radiance,air,remote*(1.-smoothstep(2.,155.,above)));
  }
  if(distance>5300.){
    let sky=iceClouds(eye,d,t,sea,sun,mu,air,n,s);
    let glare=direct*halo*(.34*exp(-170.*a)+1.5*exp(-1470.*a)+7.*exp(-14500.*a));
    let disk=direct*42.*smoothstep(.99997,.999984,mu);
    radiance=mix(radiance,sky+glare+disk,smoothstep(5300.,10700.,distance));
  }
  return cloud.rgb+radiance*cloud.a;
}
${microphysics}
${illumination.split('fn mieLobe')[0]}
${swell}
${shelterField}
${marineLayer}

// These layers sit beyond the last cumulus banks. Curvature keeps their
// apparent motion and frequency bounded at grazing angles.
fn highAir(eye:vec3f,d:vec3f,sea:f32,h:f32,speed:f32,t:f32)->vec2f{
  let height=h+sea-eye.y;
  let range=2.*height/(sqrt(d.y*d.y+.00000126*height)+d.y);
  let xz=eye.xz+d.xz*range-breeze.xz*(speed*passageAt(t));
  return vec2f(dot(breeze.xz,xz),dot(vec2f(-breeze.z,breeze.x),xz));
}
fn iceClouds(eye:vec3f,d:vec3f,t:f32,sea:f32,sun:vec3f,mu:f32,sky:vec3f,n:texture_3d<f32>,s:sampler)->vec3f{
  if(d.y<.024){return sky;}
  let high=highAir(eye,d,sea,6310.,11.7,t)*.000029;
  let eddy=turbulence(vec3f(high,.173),n,s);
  let uv=high+vec2f(.057,.049)*(eddy.rg-.5);
  let fall=turbulence(vec3f(1.56*uv.x,4.38*uv.y,.41),n,s);
  let strand=uv+vec2f(.032,.018)*(fall.rg-.5);
  let curl=turbulence(vec3f(strand*vec2f(2.98,13.46),.627),n,s);
  let fine=turbulence(vec3f(strand*vec2f(5.36,32.5),.58)+.106*(curl.bga-.5),n,s);
  let plume=smoothstep(.422,.768,eddy.r*.582+fall.r*.418);
  let fibres=smoothstep(.366,.735,.429*fall.r+.353*curl.r+.218*fine.r+.092*dropCell(fine));
  let forward=exp(-5.1*(1.-mu));
  let glow=smoothstep(.024,.221,d.y);
  let crystals=glow*plume*(.057+.24*fibres);
  let upper=mix(sky,skyFill*.652+direct*(.14+.21*forward),crystals);

  let layer=highAir(eye,d,sea,3570.,5.98,t)*.000057;
  let pool=turbulence(vec3f(layer*vec2f(.68,1.2),.796),n,s);
  let wave=layer+vec2f(.049,.065)*(pool.rg-.5);
  let drift=turbulence(vec3f(wave*vec2f(2.07,2.87),.912),n,s);
  let band=vec3f(wave*vec2f(5.31,5.83),.204)+.116*(drift.rgb-.5);
  let swell=turbulence(band,n,s);
  let edge=turbulence(band*2.89+.108*(swell.gbr-.5),n,s);
  let chop=turbulence(band*7.35+.145*(edge.agr-.5),n,s);
  let cloud=.57*pool.r+.43*drift.r+.113*dropCell(drift)+.23*(swell.r-.5);
  let lobes=.32*dropCell(swell)+.23*dropCell(edge)+.143*dropCell(chop);
  let vapour=smoothstep(.495,.745,cloud+lobes);
  let depth=smoothstep(.47,.697,cloud+.128*dropCell(swell));
  let side=vec2f(dot(breeze.xz,sun.xz),dot(vec2f(-breeze.z,breeze.x),sun.xz));
  let toward=turbulence(band+vec3f(side*vec2f(.051,.084),.0),n,s);
  let shadow=depth*(.66+.45*toward.g);
  let beam=exp(-3.26*shadow);
  let veil=smoothstep(.046,.181,d.y)*(1.-.463*smoothstep(.461,.961,d.y));
  let reflected=vec3f(.192,.232,.347)+direct*vec3f( .279,.246,.227)*(.484+.94*forward)*(.128+.872*beam);
  return mix(upper,reflected,.65*veil*vapour);
}
`);

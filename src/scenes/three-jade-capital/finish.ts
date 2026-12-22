import { wgslFn } from 'three/tsl';
import {
  galleryY,
  columnHeight,
  bayLength,
  columnRadius,
  colonnadeWidth,
  galleryDepth,
  sideCourtHalf,
  upperLength,
} from './layout';
import { mineralDetail, stoneSize } from './mineral';
import { glazedCeramic, courtPattern } from './stonework';

// Columns carry diffuse tint, world-space tangent perturbation, and the
// height / metalness / roughness triplet. All three share the same samples.
export const patina = wgslFn(`
fn jadeFinish(p:vec3f,cutFace:vec3f,st:vec2f,material:f32,noise:texture_3d<f32>,s:sampler,albedo:texture_2d<f32>,profile:texture_2d<f32>,lacquer:texture_2d<f32>,scroll:texture_2d<f32>,tileSampler:sampler)->mat3x3f {
  let area=length(fwidth(p));
  let frequency=fwidth(st);
  let tag=i32(round(material));
  let terrace=tag==40;
  let base=select(tag,6,tag>=30&&tag<=37);
  let kind=select(select(base,13,tag==22||tag==26||tag==28||terrace),0,tag==24||tag==25||tag==27||tag==39);
  let m=textureSampleLevel(noise,s,p*.034,0.);
  let fine=textureSampleLevel(noise,s,p*.39+.071*m.bgr,0.);
  let grain=textureSampleLevel(noise,s,p*2.64,0.);
  let closeness=1.-smoothstep(.016,.29,area);
  let grit=closeness*(grain.r-.5);
  let dpX=dpdx(p);
  let dpY=dpdy(p);
  let stone=kind<3||kind==13||kind==17||kind==19||kind==23;
  let metal=(kind>=3&&kind<=5)||kind==18;
  let marble=tag==25||tag==27||tag==39;
  var pigment=vec3f(1.);
  var slope=vec3f(0.);
  var pores=.0;
  var surface=.0;
  let proximity=1.-smoothstep(.081,.531,area);
  if(stone&&proximity>.001){
    let period=${stoneSize};
    let q=p/period;
    let sample=quarry(q,cutFace,dpX/period,dpY/period,albedo,profile,tileSampler);
    let light=sample[0]*proximity;
    let luma=dot(light,vec3f(.291,.625,.084));
    let floorTile=tag==26||tag==28||terrace;
    let gain=select(select(1.137,.752,marble),1.217,floorTile);
    pigment+=gain*light;
    slope=sample[1]*proximity*select(select(1.946,1.11,marble),.583,floorTile);
    pores=max(.0,-luma);
    surface=sample[2].x*proximity;
  }
  let uvX=dpdx(st);
  let uvY=dpdy(st);
  var height=grit*.002;
  var value=.979+.149*(fine.b-.5)+grit*.1;
  var shine=0.;
  var rough=.53;
  if(kind==23){
    let top=smoothstep(.054,.142,st.y);
    let seam=smoothstep(.0,.029,abs(fract(st.x*.431+.5)-.5));
    value*=(.93+.14*top)*mix(.752,1.,seam);
    height+=.002*top;
    rough=.846+grit*.1;
  }else if(kind>=18){
    let gilt=kind==18;
    height=grit*.0012;
    value=1.016+grit*.096;
    rough=select(.717,.517,gilt)+grit*.163;
    shine=select(.008,.856,gilt);
  }else if(kind<3||kind==13||kind==17){
    let shade=.179*(m.g-.5)+.093*(fine.g-.5);
    let cloud=1.-smoothstep(.024,.191,abs(.52-m.r-.171*(fine.g-.5)));
    value*=.978+shade-.039*cloud;
    height+=.0008*fine.b-.00073*cloud;
    rough=.721+.161*(m.g-.5)+grit*.092;
    if(marble){
      let strata=textureSampleLevel(noise,s,p*vec3f(.081,.044,.083)+.127*m.brg,0.);
      let pale=1.-smoothstep(.017,.147,abs(strata.r-.491+.113*(m.r-.5)));
      let baseHeight=p.y-${galleryY}.;
      let nearFoot=1.-smoothstep(.074,.914,baseHeight+.351*(fine.r-.5)+.53*surface);
      let roots=1.-smoothstep(1.78,3.86,baseHeight);
      let drip=textureSampleLevel(noise,s,p*vec3f(.433,.031,.495)+.037*m.bgr,0.);
      let stain=clamp(.562+.872*(drip.r-.582)+1.38*pores,.0,1.);
      let film=nearFoot*stain;
      value*=1.024-.051*pale-.052*roots-.291*film;
      pigment*=mix(vec3f(.978,.996,1.023),vec3f(.775,.847,.891),film);
      height*=.38;
      rough=mix(.609+.162*(strata.g-.5)+.074*pale,.314,film);
      if(tag==25){
        value*=.563-.084*roots;
        rough+=.038;
        let upper=st.y>${columnHeight / 2}.;
        let distanceToEnd=select(st.y,${columnHeight}.-st.y,upper);
        let fade=smoothstep(2.72,2.94,distanceToEnd)*(1.-smoothstep(9.19,10.61,distanceToEnd))*proximity;
        if(fade>.001){
          let pitch=1./${columnRadius * Math.PI};
          let side=select(1.,-1.,upper);
          let grad=vec2f(pitch,.127*side);
          let coords=vec2f(st.x*pitch+select(.0,.31,upper),(distanceToEnd-2.68)*.127);
          let cut=textureSampleGrad(scroll,tileSampler,coords,uvX*grad,uvY*grad).rgb-vec3f(.502,.882,.502);
          let tangent=vec3f(cutFace.z,0.,-cutFace.x);
          let relief=cut.r*tangent+side*cut.b*cross(cutFace,tangent);
          slope+=relief*(1.434*fade);
          value*=1.+cut.g*fade*.916;
          rough-=cut.g*fade*.274;
        }
      }
      if(tag==39){
        value*=.93;
        rough+=.08;
      }
      if(tag==27){
        let stream=(1.-smoothstep(.91,1.57,st.x+.163*(fine.r-.5)))*smoothstep(1.77,5.63,st.y);
        value*=1.-.283*stream;
        rough=mix(rough,.206+.107*grit,stream);
        shine=.0;
      }
    }
    if(kind==1||kind==13){
      let coords=select(st,paving(p),tag==28);
      let course=select(vec2f(2.32,1.16),vec2f(2.775,1.75),tag==26||terrace);
      let u=coords/course;
      let checker=vec2f(u.x+.5*(floor(u.y)-floor(.5*u.y)*2.),u.y);
      let seam=abs(fract(checker+.5)-.5)*course;
      // The pixel footprint along a receding joint can be much longer than
      // across it. Integrate each edge on its own axis before taking the union.
      let span=select(frequency,vec2f(area),tag==28);
      let halfWidth=select(.008,.0064,tag==26);
      let spread=max(vec2f(.0017),span*.534);
      let coverage=clamp((halfWidth+spread-seam)/(2.*spread),vec2f(0.),min(vec2f(1.),halfWidth/spread));
      let gap=max(coverage.x,coverage.y);
      let core=coords+vec2f(0.,4.);
      let field=min(smoothstep(16.021,16.10,length(core)),smoothstep(.89,1.018,abs(max(abs(core.x)-18.1,abs(core.y)-24.3)+.765)));
      let mortar=select(1.,field,tag==28);
      let joint=gap*(1.-smoothstep(.03,.217,select(area,min(span.x,span.y),terrace)))*mortar;
      let paver=fract(63.467*fract(dot(floor(checker),vec2f(.62673,.1753))));
      value*=mix(1.,.931+.109*paver,mortar)*(1.-.469*joint);
      height-=select(.008,.0037,tag==26)*joint;
      rough+=.07;
      if(terrace){
        let damp=smoothstep(.195,.672,m.r+.23*(fine.g-.5)-.855*surface);
        let edge=min(min(st.x,${sideCourtHalf * 2}.-st.x),min(st.y,${upperLength}.-st.y));
        let sill=1.-smoothstep(.024,.086+.33*area,abs(edge-1.82));
        value*=(.826+.237*paver-.157*damp)*(1.-.45*joint-.38*sill);
        rough=.454-.201*damp+.091*(.5-paver)+.34*joint+.15*sill;
        height=height*.415-.003*sill;
        shine=.016+.263*sill;
      }
      if(tag==28){
        height*=.596;
        let detail=textureSampleLevel(noise,s,p*vec3f(.348,.055,.278)+.23*m.rgb,0.);
        let speck=abs(detail.g-.533+.253*(m.r-.5)+.123*(fine.b-.5)+.073*grit);
        let vein=1.-smoothstep(.004,.031+.024*area,speck);
        let moss=1.-smoothstep(.019,.132,speck);
        let tablet=1.-field;
        height-=.00043*vein+.00071*moss;
        value*=(1.-.175*joint)*(1.-(.126*vein+.056*moss+.046*detail.b)*(.463+.737*tablet));
        rough=.459+.126*m.r+.337*joint-.071*tablet;
        shine=.012;
      }
      if(tag==22){
        height*=.34;
        rough=.813+.093*m.g+.047*joint;
        let edge=smoothstep(.01,.072,st.y);
        value*=.929+.074*edge;
      }
      if(tag==26){
        let across=min(st.x,${galleryDepth + 0.32}-st.x);
        let border=abs(across-2.493)-1.623;
        let band=1.-smoothstep(.014,.042+area,abs(abs(border)-.08));
        let column=vec2f(across-${colonnadeWidth + 0.16},st.y-${bayLength * 0.5}.);
        let foot=length(column)-${columnRadius + 0.52};
        let contact=1.-smoothstep(.0,.74,foot);
        let rim=1.-smoothstep(.42,1.1,across);
        let splash=textureSampleLevel(noise,s,p*.106+.23*fine.bgr,0.);
        let film=smoothstep(.214,.727,splash.r+.154*(paver-.5)-surface*.94);
        let track=exp(-.234*(across-5.4)*(across-5.4));
        let chamfer=1.-smoothstep(.002,.019+min(.024,min(spread.x,spread.y)),min(seam.x,seam.y));
        height=mix(height*.066,height,.41*joint)-.00081*chamfer+.00088*band;
        value*=(1.-.28*joint)*(.768+.314*smoothstep(-.012,.012,border));
        value*=1.-.186*film-.413*contact-.296*rim;
        rough=.427-.176*film-.042*track+.064*(.5-paver)+.27*contact+.26*rim;
        rough+=.336*joint;
        shine=.009+.476*band;
      }
    }
    if(kind==17){
      let cloud=jadeScroll(st*2.37,frequency*2.37);
      height+=cloud*.016;
      value*=.783+.296*cloud;
    }
  }else if(kind>=3&&kind<=5){
    shine=.821+.147*m.r+.096*grit;
    rough=.421+.197*fine.r+.083*grit;
    let raised=jadeScroll(st*1.39,frequency*1.39);
    value*=.996+.194*raised+grit*.204;
    height=grit*.00062+.0012*raised+.00034*fine.a;
  }else if(kind==6){
    let pitch=sqrt(uvX*uvX+uvY*uvY);
    let spacing=clamp(area/max(.0001,length(pitch)*select(4.52,1.72,tag>=32)),.13,1.472);
    let tile=glaze(st,pitch,grit,tag,spacing);
    let du=cross(dpY,cutFace);
    let across=uvX.x*du+uvY.x*cross(cutFace,dpX);
    slope=across*(tile.z*sign(dot(dpX,du))/max(.00000001,length(across)));
    let kiln=textureSampleLevel(noise,s,p*.00739+.048*m.grb,0.);
    // Runoff follows the pitch. Widen the streaks as individual rolls
    // disappear into a single sample, preserving a broken glaze highlight.
    let scale=select(4.,1.,tag>=32);
    let flow=textureSampleLevel(noise,s,vec3f(st*scale*vec2f(.035,.0063),.005*p.y)+.041*kiln.grb,0.);
    let wash=(flow.r-.5)*(1.-smoothstep(1.38,4.19,scale*pitch.x));
    let glazeTone=clamp(.47*(kiln.r-.5)+.168*(m.g-.5)+.123*grit+.397*wash,-.267,.253);
    let ash=smoothstep(.457,.794,kiln.b+.28*(fine.r-.5)+.076*grit-.326*wash);
    let amber=tag==30||tag==33||tag==36;
    let green=tag==31||tag==34||tag==37;
    let dye=select(select(vec3f(.881,1.108,1.061),vec3f(.824,.965,1.192),green),vec3f(1.086,.981,.847),amber);
    pigment=dye*mix(vec3f(1.),vec3f(.752,.811,.865),ash);
    value*=tile.x*(1.+glazeTone);
    height+=tile.y+.00072*closeness*(grain.b-.5);
    shine=select(.0,.041,tag>=35);
    rough=clamp(tile.w+.157*ash-.321*glazeTone,.157,.787);
  }else if(kind==10||kind==14){
    let motif=jadeScroll(st*1.4,frequency*1.4);
    let fret=abs(fract(st*vec2f(3.,1.38))-.5);
    let wood=1.-smoothstep(.054,.091,min(fret.x,fret.y));
    value*=.39+1.28*max(motif*.68,wood);
    height+=.039*wood+.011*motif;
    rough=.446;
  }else{
    let fiber=textureSampleLevel(noise,s,p*vec3f(.847,.021,.847)+.061*(m.gbr-.5),0.);
    let varnish=(1.-smoothstep(.024,.143,area))*sin(st.x*57.+9.47*fiber.r+3.51*fine.g);
    let fade=clamp(.53+1.513*(fiber.r-.5)+.42*(m.r-.5)+.076*varnish,.0,1.);
    value*=(.764+.416*fade+.137*grit)*(.946+.097*fiber.g);
    height=.0019*fiber.r+.00022*varnish+.00077*grit;
    rough=.493+.237*fade+.072*m.g;
  }
  if(stone){
    let water=bankWetness(p,fine.rgb,m.rgb);
    value*=select(.951,.993,marble)*(1.-.402*water);
    rough=mix(rough+surface*select(1.04,1.457,tag==26)+.148*pores,.207,water);
    slope*=1.-.58*water;
  }
  if(metal){
    let side=abs(cutFace.x)>abs(cutFace.z);
    let u=select(p.x,p.z,side);
    let v=select(p.y,select(p.z,p.x,side),abs(cutFace.y)>.75);
    var wear=.0;
    if(proximity>.001){
      let a=select(dpX.xy,dpX.zy,side);
      let b=select(dpY.xy,dpY.zy,side);
      let top=abs(cutFace.y)>.75;
      let gradX=select(a,select(dpX.xz,dpX.zx,side),top);
      let gradY=select(b,select(dpY.xz,dpY.zx,side),top);
      wear=proximity*(textureSampleGrad(lacquer,tileSampler,vec2f(u,v)*.814,gradX*.814,gradY*.814).g-.373);
    }
    let age=clamp(.317+1.317*wear+.691*(m.r-.5)+.428*(fine.b-.5)-.123*grit,.0,1.);
    value*=1.071-.538*age;
    pigment=mix(vec3f(1.,.956,.881),vec3f(.614,.851,.976),age*age);
    height-=.00052*wear;
    shine-=.391*age*age;
    rough+=.249*age+.424*wear-.161;
  }
  if((kind==8||kind==9||kind==16)&&proximity>.001){
    let g=select(st,st.yx,kind==9);
    let ax=select(uvX,uvX.yx,kind==9);
    let ay=select(uvY,uvY.yx,kind==9);
    let texel=textureSampleGrad(lacquer,tileSampler,g*.82,ax*.82,ay*.82).rb-vec2f(.443,.461);
    value*=1.+.846*texel.x*proximity;
    height+=.00057*texel.x*proximity;
    rough+=(-.153+.476*texel.y)*proximity;
  }
  return mat3x3f(max(vec3f(.045),value*pigment),slope,vec3f(height,clamp(shine,.0,.997),clamp(rough,.174,.931)));
}
${mineralDetail}
${glazedCeramic}
${courtPattern}
fn jadeScroll(st:vec2f,f:vec2f)->f32{
  let a=abs(fract(st*.5)*2.-1.);
  let u=a-.5;
  let t=atan2(u.y,u.x+.0001);
  let d=length(u);
  let relief=abs(d-(.296+.112*cos(t*4.)));
  let petalLine=1.-smoothstep(.01,.046,relief);
  let curl=pow(.5+.5*cos(49.*d+3.*t),3.);
  let leaf=pow(.5+.5*cos(19.*a.x+9.*a.y+sin(t*5.)),2.);
  return mix(.412,max(petalLine,max(.78*curl,.6*leaf)),1.-smoothstep(.042,.38,length(f)));
}`);

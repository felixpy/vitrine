import { microphysics } from './cloud-bake';

// Cloud Lab's local coordinate system looks along +Z. Distances are kilometres
// inside the density atlas and metres in the city, including the depth buffer.
export const marineLayer = `
const cloudScale=68.;
const breeze=vec3f(.913,0.,-.408);
const downwind=breeze*vec3f(1.,1.,-1.);
fn passageAt(seconds:f32)->f32{
  return 1.53*seconds+1.72*sin(.113*seconds)+.58*sin(.243*seconds);
}
fn bankPoint(p:vec3f,bed:f32)->vec3f{
  let w=vec3f(p.x,p.y-bed,-p.z)/cloudScale;
  let x=w.xz;
  let bend=sin(x*.148+.053*x.yx+vec2f(1.291,-2.47))*smoothstep(10.,32.,length(x));
  return w+vec3f(1.873*bend.x,1.46+.428*w.y,-2.5+2.31*bend.y);
}
// Preserve the fine eddies' scale on steep faces, while carrying their motion with the bulk.
fn eddyPoint(p:vec3f,bulk:vec3f,q:vec3f)->vec3f{
  let air=p*vec3f(1.,1.,-1.)/cloudScale;
  return q+.812*(air-bulk);
}
fn seaUV(p:vec3f)->vec3f{
  return (p-vec3f(0.,1.3,0.))/vec3f(24.,7.,24.)+.5;
}`;

// The march, distant haze and passing wildlife all sample this relief.
export const cloudRelief = `
fn mooring(xz:vec2f)->f32{
  let arcade=1.-smoothstep(186.,637.,length(xz));
  let valley=(xz-vec2f(-1486.,-1657.))/vec2f(1397.,675.);
  let still=1.-smoothstep(.417,1.,length(valley));
  let headwind=(xz-vec2f(-309.,-409.))/vec2f(283.,282.);
  let lee=.774*(1.-smoothstep(.36,1.,length(headwind)));
  let westernCourt=(xz-vec2f(-192.,-201.))/vec2f(295.,237.);
  let inlet=.891*(1.-smoothstep(.31,1.,length(westernCourt)));
  let moon=1.-smoothstep(467.,1542.,length(xz-vec2f(-10681.,-1716.)));
  let arch=1.-smoothstep(604.,1706.,length(xz-vec2f(1802.,11816.)));
  return max(max(lee,inlet),max(max(.77*arcade,.818*still),max(.812*moon,.644*arch)));
}
fn bedHeight(xz:vec2f,tile:texture_3d<f32>,s:sampler)->f32 {
  let r=length(xz);
  let north=smoothstep(6800.,12100.,-xz.y);
  let east=smoothstep(8100.,11600.,xz.x);
  let basin=-41.+159.*smoothstep(30.,1350.,r)+115.*smoothstep(1030.,1540.,r);
  let bank=1.-smoothstep(0.,1.,length((xz-vec2f(559.,-5130.))/vec2f(1617.,1912.)));
  let foothold=(xz-vec2f(-61.,-190.))/vec2f(679.,394.);
  let saddle=(xz-vec2f(103.,-1046.))/vec2f(417.,417.);
  let near=(xz-vec2f(-90.,-168.))/vec2f(237.,245.);
  let west=(xz-vec2f(-94.,-247.))/vec2f(118.,123.);
  let drift=151.*(1.-smoothstep(.143,.992,length(foothold)))-47.*(1.-smoothstep(.14,1.,length(near)))
    -33.*(1.-smoothstep(.23,1.,length(west)));
  let high=28.*(1.-smoothstep(.08,1.,length(saddle)));
  let falls=(xz-vec2f(11018.,3286.))/vec2f(1217.,818.);
  let gorge=57.*(1.-smoothstep(.311,1.071,length(falls)));
  let route=xz-vec2f(19.,-267.);
  let d=dot(route,vec2f(-.45871,-.88858));
  let side=dot(route,vec2f(-.88858,.45871));
  let bankWidth=smoothstep(268.,930.,d)*(1.-smoothstep(1240.,1790.,d));
  let trough=bankWidth*exp(-side*side/128600.);
  let northWalk=(xz-vec2f(-1800.,-1632.))/vec2f(1195.,614.);
  let tide=65.*(1.-smoothstep(.164,1.,length(northWalk)));
  let shelf=1.-smoothstep(.071,1.,length((xz-vec2f(-379.,-528.))/vec2f(240.,202.)));
  let spill=1.-smoothstep(.093,1.,length((xz-vec2f(-183.,-509.))/vec2f(181.,151.)));
  let narrows=1.-smoothstep(.163,1.,length((xz-vec2f(-126.,-235.))/vec2f(131.,176.)));
  let lee=1.-smoothstep(.093,1.,length((xz-vec2f(-269.,-235.))/vec2f(157.,131.)));
  let inlet=xz-vec2f(2394.,12412.);
  let strait=exp(-dot(inlet,inlet)/443800.);
  let current=vec2f(dot(xz,breeze.xz),dot(xz,vec2f(-breeze.z,breeze.x)));
  let flow=textureSampleLevel(tile,s,vec3f(current*vec2f(.000239,.000413),.39),0.);
  let gust=textureSampleLevel(tile,s,vec3f(current*vec2f(.000763,.00133),.064)+.107*(flow.rgb-.5),0.);
  let cap=textureSampleLevel(tile,s,vec3f(current*vec2f(.00182,.00213),.424)+.071*(gust.brg-.5),0.);
  let rolls=113.*(flow.r-.5)+68.*(gust.r-.5)+32.*(cap.r-.5)+35.*(cap.b-.404);
  let kettle=textureSampleLevel(tile,s,vec3f(current*vec2f(.00346,.00455),.578)+.091*(cap.grb-.5),0.);
  let cascade=12.*(kettle.r-.5)+11.*(kettle.b-.405);
  let outflow=.411+.43*smoothstep(1678.,3257.,r)+.43*strait;
  let troughs=rolls*outflow-36.*strait+cascade;
  let ridge=1.-smoothstep(.28,1.,length((xz-vec2f(388.,21.))/vec2f(621.,329.)));
  let island=1.-smoothstep(.09,1.,length((xz-vec2f(-197.,259.))/vec2f(281.,254.)));
  let veil=smoothstep(2670.,4180.,r);
  let northWind=smoothstep(2600.,5800.,-xz.y);
  let reserve=(xz-vec2f(-1625.,-13833.))/vec2f(2416.,1243.);
  let sweep=veil*(36.+93.*northWind+21.*sin(xz.x*.0026-xz.y*.0034))-79.*exp(-dot(reserve,reserve));
  let channel=(xz-vec2f(2431.,12070.))/vec2f(1557.,1236.);
  return basin+tide-25.*trough+421.*north+121.*east+277.*bank+drift+high-gorge+sweep+
    73.*shelf+33.*spill-22.*narrows-46.*lee+troughs+106.*ridge+133.*island+
    36.*(1.-smoothstep(.1,1.,length(channel)));
}`;

export const currents = `
${microphysics}
struct WindField {
  seconds:f32,
  travel:f32,
  bank:f32,
  shear:f32,
  swirl:f32,
  lift:f32,
  bow:f32,
  curl:f32,
}
fn windField(seconds:f32)->WindField{
  let t=seconds*.018;
  let wind=passageAt(seconds)/cloudScale;
  return WindField(seconds,wind,.49*tanh(.82*wind)+.082*sin(1.6*t),.26*sin(t),
    .052*sin(t*.86),.22*sin(t*1.67),.286*sin(.635*t),.5-.5*cos(1.61*t));
}
fn weatherWind(p:vec3f,uv:vec3f,air:WindField,flat:bool,n:texture_3d<f32>,s:sampler)->vec3f{
  let h=uv.y;
  let time=air.seconds;
  let edge=abs(uv-.5);
  let wall=select(max(edge.x,max(edge.y,edge.z)),edge.y,flat);
  // The bed and shelter stay in city space. Carry density and light
  // together through them. Finite banks shed eddies within a fixed envelope.
  let wind=air.travel;
  let drift=select(air.bank,wind,flat);
  let base=p-downwind*drift;
  let shear=air.shear*(.1+h*h);
  let swirl=air.swirl*(.4+.7*h)/max(1.,length(p.xz)*.114);
  let xz=base.xz+swirl*vec2f(p.z,-p.x)-downwind.xz*shear;
  var q=vec3f(xz.x,p.y,xz.y);
  let w=turbulence(q*.126-downwind*wind*select(.177,.031,flat)-vec3f(0.,.00091*time,0.),n,s);
  let phi=dot(xz,vec2f(.54,.75));
  let lift=air.lift*(.5+w.r)+air.bow*cos(phi+.01143*time);
  q.y-=.55*lift*smoothstep(.05,.52,h);
  q+=(.174+select(.172,.083,flat)*air.curl)*(w.rgb-.5);
  q.x+=.09*sin(.017*time+.8*p.y);
  if(flat){
    let billow=turbulence(p*.286+vec3f(.073,.563,.131)-downwind*wind*.218-vec3f(0.,.0031*time,0.)+.148*w.gbr,n,s);
    let roll=.327*(billow.r-.5)+.248*dropCell(billow);
    q+=vec3f(.214*(billow.b-.5),roll+.34*sin(q.x*.43+q.z*.13+time*.002),.196*(billow.g-.5));
  }
  return mix(q,select(p,base,flat),smoothstep(.396,.499,wall));
}
fn erosionFlowAt(seconds:f32)->vec3f{
  return seconds*vec3f(-.0031,-.0018,-.00138);
}
fn edgeDensity(p:vec3f,d:f32,flow:vec3f,pixel:f32,fine:bool,n:texture_3d<f32>,s:sampler)->f32{
  // Filter erosion in cloud space so subpixel lobes do not flash as air passes.
  let a=turbulence(p*1.39+flow,n,s);
  let curl=a.gbr-.5;
  var r=(.257*dropCell(a)+.163*(a.r-.5))*(1.-.66*smoothstep(.014,.07,pixel));
  if(pixel<.041){
    let b=turbulence(p*3.57+.101*curl+flow*1.81,n,s);
    r+=(.164*dropCell(b)+.064*(b.r-.5))*(1.-smoothstep(.004,.041,pixel));
    if(fine && pixel<.016){
      let c=turbulence(p*9.17+.126*(b.rab-.5)+flow*3.12,n,s);
      r+=(.097*dropCell(c)+.054*(c.r-.5))*(1.-smoothstep(.001,.016,pixel));
      if(pixel<.0058){
        let d1=turbulence(p*21.5+.143*(c.brg-.5)+flow*5.83,n,s);
        r+=(.048*dropCell(d1)+.03*(d1.r-.5))*(1.-smoothstep(.00027,.0058,pixel));
      }
    }
  }
  return d+erosion*r*smoothstep(-.203,-.092,d);
}`;

export const stairMist = `
const stairExtinction=5.6;
fn nearStair(pos:vec3f,seaLevel:f32)->bool{
  let corridor=pos.xz-vec2f(19.,-267.);
  let cross=dot(corridor,vec2f(-.88858,.45871));
  let traverse=dot(corridor,vec2f(-.45871,-.88858));
  let altitude=pos.y-min(292.,69.+.18*traverse)+.79*seaLevel;
  return abs(cross)<254.&&traverse>47.&&traverse<1657.&&altitude> -168.&&altitude<111.;
}
// Condensation follows the rising deck and shears across it. Sample in metres
// so the first tendrils are narrow even when the main sea is kilometres deep.
fn updraft(p:vec3f,wind:WindField,sea:f32,n:texture_3d<f32>,s:sampler)->vec2f{
  let u=p.xz-vec2f(19.,-267.);
  let d=dot(u,vec2f(-.45871,-.88858));
  let a=dot(u,vec2f(-.88858,.45871));
  if(d<54.||d>1670.||abs(a)>249.){return vec2f(0.);}
  let h=p.y-min(292.,69.+d*.18)-.21*sea;
  let fetch=d-.47*a;
  let rise=smoothstep(174.,678.,fetch)*(1.-smoothstep(1007.,1450.,fetch));
  let reach=smoothstep(63.,355.,d)*(1.-smoothstep(1113.,1640.,d));
  let bank=1.-smoothstep(81.,247.,abs(a));
  let center=-72.+66.*rise-.079*a;
  if(abs(h-center)>112.){return vec2f(0.);}
  let time=wind.seconds;
  let w=vec3f(a+.813*wind.travel*cloudScale,h-.138*time,d+.079*time);
  let shear=turbulence(w*vec3f(.00154,.0036,.00287),n,s);
  let band=h-center+89.*(shear.r-.5);
  if(abs(band)>84.){return vec2f(0.);}
  let fine=turbulence(w*vec3f(.00423,.0137,.00874)+.262*(shear.brg-.5),n,s);
  let curl=turbulence(w*vec3f(.013,.033,.025)-.146*(fine.gbr-.5),n,s);
  let deck=band+38.*(fine.r-.5)+13.*(curl.r-.5);
  if(abs(deck)>66.){return vec2f(0.);}
  let spray=turbulence(w*vec3f(.027,.054,.041)+.136*(curl.brg-.5),n,s);
  let mass=.51*shear.r+.28*fine.r+.21*curl.r+.36*dropCell(fine)+.27*dropCell(curl)+.146*dropCell(spray);
  let spread=24.+11.*rise;
  let ribbon=smoothstep(.39,.62,mass-.147*abs(deck)/spread);
  let lace=exp(-.0048*deck*deck)*smoothstep(.306,.564,mass);
  let spatial=1.-smoothstep(11.,66.,abs(deck));
  let top=smoothstep(-21.,29.,deck+34.*(curl.g-.5)+16.*dropCell(spray));
  return vec2f((ribbon*.284+lace*.094)*spatial*bank*reach,top);
}`;

export const illumination = `
const zenith=vec3f(.05,.196,.405);
const horizon=vec3f(1.86,1.354,.917);
const below=vec3f(.173,.311,.481);
const direct=vec3f(6.151,3.491,1.439);
const skyFill=vec3f(.242,.522,.919);
const bounce=vec3f(.071,.123,.219);
const halo=.92;
fn atmospheric(ray:vec3f,mu:f32)->vec3f{
  let y=ray.y+.003;
  let fall=sqrt(.0009+y*y);
  let high=mix(zenith,horizon,exp(-12.947*fall));
  let low=mix(below,horizon,exp(-6.5*fall));
  let a=max(.0,1.-mu);
  return mix(low,high,smoothstep(-.09,.06,y))+direct*halo*(.012*exp(-8.67*a)+.107*exp(-32.*a));
}
fn mieLobe(mu:f32,g:f32)->f32{
  let d=1.+g*g-2.*g*mu;
  return (1.-g*g)/(d*sqrt(d));
}
fn miePhase(mu:f32)->f32{
  return .22+.335*mieLobe(mu,.64)+.043*mieLobe(mu,.89)+.13*mieLobe(mu,-.28);
}
struct SunPath {
  lift:f32,
  cleared:f32,
  opening:f32,
}
fn inscatter(p:vec3f,uv:vec3f,sun:vec3f,mu:f32,k:f32,phase:f32,flow:vec3f,flat:bool,eclipse:f32,pixel:f32,path:SunPath,
  field:texture_3d<f32>,light:texture_3d<f32>,f:sampler,n:texture_3d<f32>,s:sampler)->vec3f{
  let span=select(vec3f(11.6,7.5,11.6),vec3f(24.,7.,24.),flat);
  let dir=sun/span;
  let sigma=select(36.,21.,flat);
  var d=textureSampleLevel(field,f,uv+.039*dir+vec3f(.0,path.lift/span.y,.0),0.).r-.5-path.cleared;
  if(abs(d)<.31){d=edgeDensity(p+.039*sun,d,flow,pixel,false,n,s);}
  let k1=condensate(d);
  let aperture=textureSampleLevel(light,f,uv,0.);
  let depth=(1./max(.022,aperture.r)-1.)/.24;
  let tau=(.017*k+.062*k1)*sigma+depth*(1.-.763*path.opening);
  let h=clamp(((uv.y-.5)*span.y+select(2.22,1.52,flat))/select(4.4,2.86,flat),0.,1.);
  let open=mix(aperture.g,.816,path.opening);
  let gradient=clamp(k-k1,-.68,.68);
  let rim=exp(-tau);
  let escape=exp(-.284*tau);
  let deep=exp(-.065*tau);
  let forward=phase/(1.+.172*phase);
  let beam=(1.-.934*eclipse)*forward*rim;
  let broad=(.358+.11*mu)*escape+.156*deep+.053*exp(-.027*tau);
  let silver=vec3f(1.,.987,1.09)*beam;
  let powder=.76+.287*smoothstep(.042,.715,k);
  let directLight=direct*(silver+(.93-.72*eclipse)*broad*powder)*(1.+.945*gradient);
  let bounced=vec3f(5.86,3.02,1.54)*(aperture.b*(1.-.512*eclipse)+.029*deep);
  let sky=vec3f(.282,.464,.867)*(.042+.082*h+(.107+.598*h)*open);
  let fill=sky+bounce*(.128+.112*(1.-h))+aperture.a*vec3f(.089,.085,.122);
  let shoulder=mix(1.,.49*mix(.42,1.,open)+.06,smoothstep(.03,.91,-mu));
  return (directLight+bounced+fill)*shoulder;
}`;

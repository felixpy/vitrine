import { arrival, belfryDeck, terraceYaw } from './layout';

// Lay the court inlay in metres on the entrance landing and under the bell.
export const courtPattern = `
fn paving(p:vec3f)->vec2f {
  let chord=p.xz-vec2f(${belfryDeck[0]},${belfryDeck[2]});
  if (abs(chord.x)<122.&&abs(chord.y)<44.) {return chord-vec2f(0.,4.);}
  let at=p.xz-vec2f(${arrival[0]},${arrival[2]});
  let axis=vec2f(${Math.sin(terraceYaw)},${Math.cos(terraceYaw)});
  return vec2f(dot(at,vec2f(axis.y,-axis.x)),dot(at,axis));
}
fn border(d:f32,a:f32,halfWidth:f32)->f32{
  return 1.-smoothstep(max(0.,halfWidth-a*.447),halfWidth+a*.647+.007,abs(d));
}
fn courtStone(p:vec3f,area:f32)->vec4f{
  let a=min(.91,area);
  let q=paving(p)+vec2f(0.,4.);
  let edge=max(abs(q.x)-18.1,abs(q.y)-24.3);
  let tape=abs(edge+.765);
  var slate=border(tape,a,.721);
  var bronze=max(border(tape-.638,a,.044),border(tape-.804,a,.06));
  var cut=border(tape-.906,a,.027);
  let symmetry=select(q.x,q.y,abs(q.x)-18.1>abs(q.y)-24.3);
  let diamond=abs(fract(.5*symmetry+.5)-.5)*2.+tape;
  bronze=max(bronze,border(diamond-.509,a,.039)*border(tape,a,.527));
  var cloud=0.;
  let d=length(q);
  if(d<19.){
    let t=atan2(q.x,q.y+.0001);
    let spoke=abs(fract(t*11.459156+.5)-.5);
    let keystone=abs(fract(t*3.819718)-.5);
    let leaf=.5+.5*cos(t*12.);
    let lotus=.5+.5*cos(t*8.+3.141593);
    let outer=d-7.1-5.08*pow(leaf,.427);
    let petal=d-4.53-3.927*pow(lotus,.521);
    let inner=d-1.136-2.635*pow(leaf,.614);
    let vein=select(petal,inner,inner<.42);
    let outside=select(outer,vein,petal<.38);
    let ring=abs(d-14.2);
    let bed=border(d,a,15.97);
    let rail=max(border(ring-.917,a,.397),border(ring,a,.631));
    let arc=border(outside+.301,a,.077);
    let f=select(leaf,lotus,petal<.42 && inner>.42);
    let fold=abs(sin(t*select(6.,4.,petal<.42 && inner>.42)))*d*.166;
    let stem=border(fold,a,.029)*smoothstep(1.25,1.65,d)*border(outside,a,4.);
    let barb=border(outside+.768,a,.041)*(.46+.54*sqrt(f));
    let blade=1.-smoothstep(-.148-a,.065+a,outside);
    let flower=border(d-2.284,a,10.056)*(.539+.461*select(lotus,leaf,petal>.32||inner<.42));
    slate=max(slate,bed*(.694+.18*rail-blade*select(.395,.579,petal>.42||inner<.42)));
    slate+=barb*.256;
    let studs=border(length(vec2f(spoke*1.243,d-14.2)),a,.184);
    bronze=max(bronze,max(border(outside,a,.094),max(border(ring-1.62,a,.093),border(ring-.786,a,.049))));
    bronze=max(bronze,max(studs,border(d-1.228,a,.116)));
    cloud=.236*rail+.472*flower*blade+.174*arc;
    let joints=border(keystone*d*.262,a,.016);
    let frame=max(border(ring-1.92,a,.061),border(ring-.682,a,.054));
    cut=max(cut,max(frame,max(.39*stem+barb*.276,max(arc*.771,.668*joints*bed*max(0.,1.-blade)))));
  }
  let weather=1.-smoothstep(.084,1.37,area);
  bronze*=weather*(.941+.053*cos(q.x*4.71+sin(q.y*9.46)));
  let grate=border(abs(fract(symmetry*.25)-.5)*4.,a,.018);
  cut=max(cut,grate*border(tape,a,.876));
  cut*=weather;
  let rock=mix(vec3f(.921,.938,.973),vec3f(.214,.336,.364),slate);
  let colour=rock*(1.+.72*cloud-.481*cut);
  return vec4f(mix(colour,vec3f(1.489,.947,.382),bronze),bronze);
}`;

export const glazedCeramic = `
fn glaze(st:vec2f,frequency:vec2f,grain:f32,tag:i32,metric:f32)->vec4f{
  if(tag>=35){
    let p=2.*st-1.;
    let r=length(p);
    let a=atan2(p.y,p.x+.00001);
    let leaves=pow(.5+.5*cos(a*8.+.614*r),.696);
    let petals=smoothstep(.12,.25,r)*(1.-smoothstep(.56,.685,r))*leaves;
    let flute=1.-smoothstep(.017,.074,abs(r-.769));
    let ring=1.-smoothstep(.025,.087,abs(r-.946));
    let heart=1.-smoothstep(.134,.193,r);
    let wreath=1.-smoothstep(.026,.078,abs(r-.216));
    let bead=pow(.5+.5*cos(a*28.),3.)*(1.-smoothstep(.017,.059,abs(r-.852)));
    let boss=.64*flute+.733*ring+heart+.79*petals+.52*bead+.43*wreath;
    let resolve=1.-smoothstep(.026,.251,length(frequency));
    return vec4f(1.12+resolve*(.675*boss-.219),.012*boss*resolve,.041,.203+.117*(1.-resolve*boss));
  }
  let cap=tag>=32;
  let uv=select(st*4.,st,cap);
  let span=select(frequency*4.,frequency,cap);
  let width=span.x;
  let height=span.y;
  let at=fract(uv.x)-.5;
  let edge=abs(at);
  let radius=.225;
  let shoulder=1.-smoothstep(.184,.253,edge);
  let barrel=sqrt(max(0.,1.-at*at/(radius*radius)));
  let pan=pow(clamp((.5-edge)*3.45,.0,1.),2.);
  let ridged=select(shoulder,1.,cap);
  let tile=vec2f(uv.x,uv.y/(1.+.694*ridged)+.078*sin(floor(uv.x)*4.172));
  let row=fract(tile.y);
  let seam=1.-smoothstep(.009,.067+.129*min(height,.65),min(row,1.-row));
  let lip=smoothstep(.013,.053,row)*(1.-smoothstep(.054,.167,row));
  let face=1.-smoothstep(.132,.697,width);
  let course=1.-smoothstep(.139,.777,height);
  let resolve=select(min(face,course),course,cap);
  let rim=(.024*lip-.016*seam+.04*(1.-row))*resolve;
  let wave=6.283185*at;
  let valley=.5-.5*cos(wave);
  let soot=pow(max(.0,1.-abs(edge-.241)*11.7),1.42);
  let phase=fract(31.719*fract(dot(floor(tile),vec2f(.7821,.2637))));
  let stain=fract(67.571*fract(35.13*floor(uv.x)));
  let dirt=select(soot,smoothstep(.347,.494,edge),cap);
  let pool=select(.0,smoothstep(.26,.473,edge),cap);
  let body=select(.923+.34*shoulder+.263*barrel-.206*valley,1.128,cap);
  let bodyTone=select(.923,1.084,cap);
  let column=select(face,1.,cap);
  let shade=mix(bodyTone,body-.426*dirt,face)*mix(1.,.876+.248*stain,column);
  let kiln=mix(.976,.881+.271*phase+.318*lip-.552*seam,resolve);
  // Use the analytic derivative across a barrel. A screen-space height
  // difference would flatten the specular streak at oblique angles.
  let shoulderSlope=at/sqrt(max(.015,radius*radius-at*at));
  let profile=mix(.51*sin(wave),shoulder*shoulderSlope+.193*pan*sign(at),face);
  let slope=select(profile*face,.0,cap);
  let gloss=.259+.128*phase*resolve+.066*grain+.294*seam*resolve+.158*(1.-face);
  return vec4f(shade*kiln,metric*rim,slope,gloss+face*(.194*dirt-.057*pool)-.061*resolve*lip);
}`;

// Object-space layers follow the skin through each stroke. Moving the
// sampling plane along the eye ray gives the near dust parallax over the core.
export const starlight = `
fn starSeed(key:vec2f)->vec3f{
  var h=fract(key.xyx*vec3f(.1031,.103,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.xxy+h.yxx)*h.zyx);
}
// Map a projected star's radius back to screen space, even where the
// fin turns edge-on and would stretch a point into a streak.
fn starMetric(u:vec2f,v:vec2f,pixel:f32)->mat2x2f{
  let det=abs(u.x*v.y-u.y*v.x);
  return mat2x2f(vec2f(v.y,-u.y),vec2f(-v.x,u.x))*(pixel/max(det,.11*pixel*pixel));
}
fn dustChart(p:vec3f)->vec2f{return vec2f(p.z+.37*p.x,p.y-.63*p.x);}
fn sparkChart(p:vec3f)->vec2f{return vec2f(p.z-.33*p.y,p.y+.73*p.x);}
fn pinpricks(uv:vec2f,metric:mat2x2f,scale:f32,size:f32,pixel:f32,age:f32)->vec3f{
  let point=uv*scale;
  let seed=starSeed(floor(point));
  let d=metric*((fract(point)-.14-.72*seed.xy)/scale);
  let rr=dot(d,d);
  let radius=size*(.471+.71*seed.z);
  let variance=radius*radius+.39*pixel*pixel;
  let core=exp2(-1.64*rr/variance)*radius*radius/variance;
  let glow=exp2(-.088*rr/variance)*radius*radius/variance;
  let light=pow(seed.z,6.8)*(.85+.15*sin(1.567*age+26.*seed.y));
  let hue=mix(vec3f(.473,.737,1.27),vec3f(1.18,.86,.62),step(.756,seed.x));
  return hue*(13.61*core+.513*glow)*light;
}

fn nebula(p:vec3f,time:f32,noise:texture_3d<f32>,s:sampler)->vec4f{
  let scroll=time*vec3f(.00079,-.00153,.00249);
  let lane=p.y-.027*sin(p.z*13.+p.x*5.)-.065*p.z;
  let w=vec3f(p.x,.92*lane+.21*p.x,p.z-.15*lane)+vec3f(.133,.175,.343);
  let gas=textureSampleLevel(noise,s,w*vec3f(1.78,2.63,1.41)+scroll,0.);
  let bend=vec3f(gas.gb-.5,gas.r-.5);
  let q=w+vec3f(.063,.067,.09)*bend;
  let dust=textureSampleLevel(noise,s,q*vec3f(2.83,5.16,2.29)-scroll,0.);
  let stream=q+.032*(dust.rbg-.5);
  let curl=textureSampleLevel(noise,s,stream*vec3f(5.86,12.37,4.72)+scroll,0.);
  let grain=textureSampleLevel(noise,s,(stream+.0096*(curl.brg-.5))*vec3f(18.,31.,9.),0.);
  let plasma=.49*gas.r+.24*dust.r+.18*curl.r+.09*grain.r;
  let cloud=smoothstep(.378,.689,plasma);
  let violet=smoothstep(.432,.709,.62*gas.b+.38*dust.g);
  let knots=smoothstep(.47,.681,.534*dust.r+.233*gas.g+.153*curl.r+.08*grain.r);
  let sparks=smoothstep(.535,.711,.375*grain.g+.423*curl.g+.202*dust.a);
  let center=exp(-393.*lane*lane);
  let color=mix(vec3f(.056,.334,1.19),vec3f(.654,.301,.916),violet);
  let band=center*(.284+.716*cloud);
  let lit=color*(cloud*.18+band*(.173+1.72*knots))
    +vec3f(.639,.801,1.35)*(.073+1.06*band)*sparks;
  return vec4f(lit,cloud);
}

fn eyePlane(v:vec3f)->vec2f{
  return vec2f(v.z/.00794,(v.y-.063*v.z)/.00294);
}
fn cornealLight(p:vec3f,v:vec3f,sun:vec3f,dx:vec3f,dy:vec3f)->vec3f{
  let q=eyePlane(p-vec3f(0.,.01963,.30174));
  let offset=q-vec2f(.186,.291)-vec2f(.19,.39)*v.zy-vec2f(.13,.17)*sun.zy;
  // Integrate the catchlight over a pixel to keep it steady as the eye turns.
  let u=eyePlane(dx);
  let w=eyePlane(dy);
  let spot=vec2f(.0132,.0364);
  let spread=spot+(u*u+w*w)/6.;
  let pin=exp(-dot(offset,offset/spread))*sqrt(spot.x*spot.y/(spread.x*spread.y));
  let y=offset.y+.074+.532*offset.x*offset.x;
  let band=exp(-27.*y*y-2.08*offset.x*offset.x);
  let reflected=vec3f(.047,.113,.188)*band+vec3f(1.293,1.533,1.754)*pin
    +vec3f(.066,.119,.226)*smoothstep(.07,.74,q.y)
    +vec3f(.137,.092,.048)*smoothstep(.41,.89,-q.y)*smoothstep(.1,.81,abs(q.x+.17));
  return reflected*(1.-smoothstep(.772,1.04,length(q)));
}
fn starlight(p:vec3f,mask:vec3f,n0:vec3f,v:vec3f,sun:vec3f,up:vec3f,skin:vec3f,
  dx:vec3f,dy:vec3f,seconds:f32,glow:f32,translucency:f32,noise:texture_3d<f32>,s:sampler)->vec4f{
  let pixel=max(.000054,min(length(dx),length(dy)));
  let cornea=mask.g;
  let visibility=mask.b;
  let freckles=textureSampleLevel(noise,s,p*vec3f(9.,11.,7.),0.);
  let pores=textureSampleLevel(noise,s,p*vec3f(27.,41.,22.)+.037*freckles.gbr,0.);
  let textureGrain=1.-smoothstep(.0013,.0046,pixel);
  let n=normalize(n0+(.044*(freckles.gbr-.5)+.093*(pores.rgb-.5)*textureGrain)*(1.-cornea));
  let sky=.5+.5*dot(n,up);
  let facing=saturate(dot(n,v));
  let sideLight=dot(n,sun);
  let direct=saturate(sideLight*.94+.06)*smoothstep(.546,1.,visibility);
  let dawn=vec3f(2.653,1.765,.939);
  let vault=vec3f(1.326,1.71,2.404);
  let bounce=vec3f(.961,.893,.806);
  let diffuse=mix(bounce,vault,sky)*(.75+.25*abs(2.*sky-1.))+dawn*direct;
  let fresnel=pow(1.-facing,5.);
  let reflected=reflect(-v,n);
  let reflectedSky=.5+.5*dot(up,reflected);
  let rough=mix(.376,.14,cornea);
  let gloss=pow(saturate(dot(reflected,sun)),1.61/(rough*rough*rough));
  let blue=mix(skin,sqrt(skin)*.299,.709)*vec3f(.924,1.071,1.054);
  let tone=mix(blue*(.816+.242*freckles.g+.136*pores.r),vec3f(.003,.006,.009)+skin*.024,cornea);
  let spec=mix(bounce,vault,reflectedSky)*(.012+.033*reflectedSky+.208*fresnel)
           +dawn*gloss*(.21+fresnel*.89)*(1.-cornea);
  let selfShadow=.069+.931*visibility*visibility;
  var skinLight=(tone*diffuse+spec*(1.-.82*cornea)*smoothstep(.4,.928,visibility))*selfShadow;
  if(cornea>.001){skinLight+=cornea*cornealLight(p,v,sun,dx,dy);}
  let horizonSmooth=pow(1.-abs(dot(reflected,up)),8.)*.046+.015;
  let drowned=mix(skinLight,skinLight*vec3f(.79,.817,.836)+vec3f(.65,.79,1.)*horizonSmooth,sky*visibility*(1.-cornea));
  let fin=mask.r;
  let flukes=smoothstep(.283,.399,-p.z);
  let blade=max(fin,flukes);
  let head=smoothstep(.13,.31,p.z)*(1.-fin);
  let pleats=smoothstep(.036,.246,skin.r)*(1.-fin);
  let veil=1.-max(cornea,.839*head);
  let orbital=exp(-146.*(p.z-.302)*(p.z-.302)-848.*(p.y-.018)*(p.y-.018))*(1.-fin);
  let edge=1.-facing;
  let thickness=.818+.119*pleats-.212*flukes-.24*edge+.322*cornea+.203*head+.278*orbital+.188*(1.-visibility);
  let opacity=mix(1.,saturate(thickness),translucency);
  if(glow<.001){return vec4f(drowned,opacity);}
  let density=mix(.029,.114,smoothstep(-.423,.056,p.z))*(1.-.45*head)*(1.-.75*fin);
  let inner=p-v*density*(.154+.594*facing);
  let outer=p-v*density*(.047+.232*facing);
  let far=nebula(inner,seconds,noise,s);
  let mid=nebula(outer*1.213+vec3f(.366,.124,.159),seconds+6.,noise,s);
  let white=vec3f(.874,.958,1.169);
  let warm=vec3f(2.65,1.348,.521);
  let azure=vec3f(.074,.298,1.089);
  let back=pow(saturate(dot(-v,sun)),4.);
  let along=smoothstep(-.52,.456,sideLight);
  let amber=saturate(.081+.46*along+.34*pleats+.24*edge+.207*back);
  let pearl=mix(white,warm,amber);
  let focus=smoothstep(.438,.7,far.a*.84+.16*mid.a);
  let threadPoint=vec3f(p.x-.319*p.z,p.y-.125*p.z,p.z+.37*p.x)+vec3f(.111,.226,.219);
  let wave=textureSampleLevel(noise,s,threadPoint*vec3f(1.43,3.86,1.123),0.);
  let curl=textureSampleLevel(noise,s,threadPoint*vec3f(4.11,9.,3.04)+.284*(wave.brg-.5),0.);
  let fiber=textureSampleLevel(noise,s,threadPoint*vec3f(12.,26.,7.3)+.42*(wave.gbr-.5)+.293*(curl.rgb-.5),0.);
  let wisp=.48*wave.r+.316*curl.g+.164*fiber.b+.04*freckles.r;
  let filament=exp2(-88.*abs(wisp-.544))*(.17+1.85*smoothstep(.398,.794,curl.b));
  let fine=exp2(-115.*abs(.629*curl.r+.255*fiber.g+.116*freckles.b-.527));
  let broken=smoothstep(.263,.804,.42*fiber.r+.58*pores.g);
  let braid=filament+(.236+.41*broken)*fine;
  let annulus=pow(saturate(edge+.12*(fiber.r-.5)),2.476);
  let rim=annulus*(.143+.7*along+.33*back);
  let a=dustChart(inner);
  let b=sparkChart(outer);
  let dustM=starMetric(dustChart(dx),dustChart(dy),pixel);
  let sparkM=starMetric(sparkChart(dx),sparkChart(dy),pixel);
  let points=pinpricks(a,dustM,33.,.00159,pixel,seconds)
    +.907*pinpricks(b,sparkM,91.,.000846,pixel,seconds+1.61)
    +.642*pinpricks(a+.6,dustM,197.,.000512,pixel,seconds+2.33);
  let core=veil*(1.-.83*pleats);
  let cosmos=(.942*far.rgb+.611*mid.rgb)*(.572+.744*focus)
     +points*(.406+1.612*focus)*smoothstep(.045,.46,facing);
  let sunward=smoothstep(-.3,.47,sideLight);
  let straw=pow(saturate(.651*fiber.r+.349*pores.b),4.);
  let cloudshine=(.39+back*.43+.55*sunward)*(.13+annulus*2.56);
  let silk=exp2(-168.*abs(.463*wave.g+.423*curl.r+.114*fiber.r-.546));
  let luster=(.115+.312*blade+.358*pleats+2.113*annulus)*(.203+2.28*broken);
  let light=azure*(.144+.094*wave.g)*(.56+.44*veil)
    +core*cosmos
    +pearl*braid*(.071+.162*blade+.229*pleats+.349*annulus)*(.35+.65*max(veil,pleats))*(.31+broken)
    +pearl*rim*(.14+1.77*braid+1.221*broken)
    +warm*(straw*cloudshine*(.765+1.08*blade)+annulus*.17)*(.41+1.217*along)
    +mix(white,warm,.672)*(.067+.71*straw)*pleats
    +warm*(silk+.173*braid)*luster*(.19+.39*blade+.26*pleats+annulus)
    +pearl*pleats*(.041+.163*pow(fiber.r,2.));
  let throat=pleats*smoothstep(.116,.357,p.z)*(1.-smoothstep(.426,.504,p.z));
  let ribs=atan2(.029*smoothstep(.251,.505,p.z)-p.y,abs(p.x));
  let groove=.5+.5*cos(ribs*73.+9.1*sin(4.76*(p.z+.51))+1.73*wave.r+.916*curl.g+.456*fiber.b);
  let striae=throat*(1.-smoothstep(.00182,.0034,pixel))*(.41+.59*broken);
  let skinTint=drowned*(1.-glow*.329*core)*(1.-striae*.081*groove);
  let depth=mix(.031,1.,visibility*visibility)*(1.-cornea)*(1.-.833*orbital);
  let radiance=skinTint+glow*depth*(light*(1.-.21*throat-.078*striae*groove)
    +pearl*.061*striae*pow(1.-groove,2.));
  let grazing=smoothstep(.42,.91,edge);
  let shade=pleats*(1.-grazing);
  let throatLight=mix(vec3f(1.),vec3f(.553,.665,.816),shade)*(1.-.047*throat*groove);
  let flipperLight=mix(vec3f(.282,.398,.757),vec3f(.95,.98,1.12),.74*grazing+.26*focus);
  let reflectedLight=mix(throatLight,flipperLight,fin)*(1.-.13*orbital*(1.-cornea));
  return vec4f(radiance*mix(vec3f(1.),reflectedLight,saturate(glow)),opacity);
}
`;

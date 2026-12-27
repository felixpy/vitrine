// The noise is sampled in the painting or in the plane of the pond, so
// gusts and reflected highlights stay registered through a camera move.
export const elements = /* wgsl */ `
fn fieldSeed(cell:vec2i)->f32{
  let h=bitcast<u32>(cell.x)*0x9e3779b9u+bitcast<u32>(cell.y)*0x85ebca6bu;
  let u=(h^(h>>16u))*0x7feb352du;
  return f32((u^(u>>15u))&65535u)/32767.5-1.;
}

fn inkNoise(p:vec2f)->f32{
  let i=vec2i(floor(p));
  let u=fract(p);
  let w=u*u*(3.-2.*u);
  return mix(mix(fieldSeed(i),fieldSeed(i+vec2i(1,0)),w.x),
      mix(fieldSeed(i+vec2i(0,1)),fieldSeed(i+vec2i(1,1)),w.x),w.y);
}

fn pool(p:vec2f)->vec2f{
  return (p-vec2f(512.,829.))*vec2f(1.,3.05)/(1.+.00254*(p.y-829.));
}

// Height and both derivatives of a travelling wave, before foreshortening.
fn wave(p:vec2f,t:f32,dir:vec2f,k:f32,energy:f32)->vec3f{
  let a=dot(p,dir)*k-t*sqrt(k*(91.+169.*k*k));
  return vec3f(sin(a),k*cos(a)*dir)*energy;
}
fn impulse(q:vec2f,t:f32,hit:vec4f)->vec3f{
  let age=t-hit.z;
  if(age<=0.||age>=4.7||hit.w<=0.){return vec3f(0.);}
  let r=q-pool(hit.xy);
  let d=max(.01,length(r));
  let weight=smoothstep(1.1,3.,hit.w);
  let f=d-age*(49.+14.*weight);
  let width=10.4+11.*age;
  let envelope=exp(-f*f/(width*width))*smoothstep(0.,.115,age)*
      (1.-smoothstep(.55+weight*.44,2.36+1.25*weight,age))*hit.w/(1.+.024*d);
  let a=f*.335+age*3.35;
  return envelope*vec3f(sin(a),r/d*(.335*cos(a)-2.*f*sin(a)/(width*width)));
}

fn surface(p:vec2f,t:f32,impacts:mat4x4f,fall:vec4f,water:bool)->vec4f{
  let q=pool(p);
  let shear=inkNoise(q*.009+vec2f(.25*t,-.117*t));
  let fetch=inkNoise(q*.015+vec2f(.36*t,-.24*t)+vec2f(shear*.76,3.2));
  let reach=q+vec2f(shear*12.,fetch*6.);
  let swell=wave(reach,t,vec2f(-.58,.815),.027,1.07);
  let height=swell+wave(reach,t,vec2f(-.42,.907),.056,.85)+wave(q,t,vec2f(-.08,.997),.097,.32)
    +wave(reach,t,vec2f(-.94,-.342),.037,.54)+wave(q,t,vec2f(.49,.871),.129,.18);
  // Break up perfect circles by evaluating the rings in the surrounding swell.
  let displaced=q+height.yz*34.+height.x*vec2f(.64,1.78);
  var pulse=impulse(displaced,t,fall);
  for(var i=0;i<4;i++){pulse+=impulse(displaced,t,impacts[i]);}
  if(!water){
    // A pad integrates the shorter wavelengths over its whole surface.
    return vec4f(height+.42*pulse,0.);
  }
  let x=reach+height.yz*23.;
  let capillary=wave(x,t,vec2f(-.216,.976),.263,.19)+wave(x,t,vec2f(-.595,.804),.422,.104)
    +wave(x,t,vec2f(.181,.984),.633,.067)+wave(x,t,vec2f(-.86,.51),.391,.084);
  let train=.26+.82*smoothstep(-.79,.67,fetch+.56*shear);
  return vec4f(height+train*capillary+pulse,pulse.x);
}

fn heave(s:vec4f,water:bool)->vec3f{
  if(!water){return vec3f(.79*s.x+3.9*s.y,-.66*s.x,s.z*1.8);}
  return vec3f(.34*s.x+2.61*s.y,-.86*s.x+1.14*s.z,s.z*2.4);
}

// A broad moving penumbra passes across the crowns and the pool together.
// Keep the highlights warm. Cool only the skylight left in its shadow.
fn gardenLight(p:vec2f,t:f32,d:f32)->f32{
  let ray=vec2f(p.x+.39*(p.y-710.)-137.*d,p.y*.76+d*121.)+vec2f(115.,18.)*t;
  let shroud=inkNoise(ray*.0037+vec2f(-1.9,1.64));
  let edge=inkNoise(ray*.012+vec2f(1.37,.78));
  return smoothstep(-.47,.57,shroud+.29*edge);
}

fn reflectInk(p:vec2f,s:vec4f,ink:vec3f,mean:f32,grain:f32,t:f32,sun:f32)->vec3f{
  // The original light path limits the glints. Each facet sees that light
  // only when its slope bisects the view and the rising cloud.
  let streak=inkNoise(vec2f(.0114*p.y-.872*t,.027*p.y-.58*t));
  let x=p.x-511.-36.*streak-24.*sin(.76*t-.014*p.y);
  let path=exp(-.000033*x*x);
  let halfAngle=s.yz+vec2f(.00076*x,.00029*(p.y-833.));
  let facet=halfAngle+vec2f(.051,-.161)*grain;
  let spread=vec2f(.69*facet.x,facet.y);
  let glint=exp(-dot(spread,spread)*398.);
  let vertical=1.-.54*smoothstep(872.,924.,p.y);
  let light=(.082+.53*path)*vertical*(.64+.59*sun);
  let silver=light*((.74*glint+.54*glint*glint)*(.49+.88*mean+1.16*abs(grain))-.328);
  let pearl=vec3f(1.,.958,.817);
  let carry=clamp(.38+2.64*s.z+2.15*s.y+.29*glint,.12,1.14);
  let slope=.062*sin(18.*s.z+5.*s.y)+.041*sin(18.*s.y-7.*s.z);
  let crest=s.w/(1.+.92*abs(s.w));
  let ring=(.184+.095*glint+.069*mean)*crest+.148*crest*crest;
  let cloud=(sun-.58)*(.27+.27*path)*mean+.061*path*streak;
  return max(vec3f(.009),ink+pearl*(silver+(carry-1.)*grain+vertical*slope+ring+cloud));
}

// Parcels travel upwards and to the left. Their lift and shear vary across
// the bank, with much less turbulence close to the horizon.
fn billow(p:vec2f,t:f32,d:f32)->vec3f{
  let altitude=1.-smoothstep(382.,730.,p.y);
  let parcel=p+vec2f(13.7,19.8)*t;
  let lift=inkNoise(parcel*.0097);
  let roll=inkNoise(vec2f(parcel.y,-parcel.x)*.0172+vec2f(4.4,1.1)+lift*.51);
  let rim=inkNoise(parcel*.043+vec2f(roll,lift)*.6);
  let front=sin(.439*t-1.21+.003*(p.y-392.)+.0016*(p.x-540.));
  let expansion=cos(.72*t+.012*p.x-.008*p.y);
  let x=-8.7*front+5.9*roll+2.7*lift+.78*rim;
  let y=-12.3*front-7.62*lift-3.02*roll+1.1*rim-2.9*expansion;
  return vec3f(x,y,roll*6.9+lift*8.9+rim*2.7+expansion*3.)*(.36+.64*altitude)*(.92+.98*d);
}
`;

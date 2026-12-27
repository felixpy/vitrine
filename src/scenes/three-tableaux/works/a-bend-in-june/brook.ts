export const brook = /* wgsl */ `
// Only a touch disturbs the surface. The current carries a short packet
// of broken crests past the contact point, with a trailing trough.
fn touchWake(p:vec2f, dir:vec2f, age:f32, strength:f32)->vec3f{
  if(age<=0.||age>=1.63){return vec3f(0.);}
  let side=vec2f(-dir.y,dir.x);
  let q=vec2f(dot(p,dir)-32.*age,dot(p,side));
  let span=vec2f(13.+21.*age,10.+10.*age);
  let u=q/span;
  if(dot(u,u)>6.){return vec3f(0.);}
  let bend=.67*q.y/span.y;
  let crest=q.x+.5*bend*q.y;
  let phase=.422*crest-3.58*age;
  let fade=smoothstep(0.,.08,age)*(1.-smoothstep(.12,1.63,age));
  let amp=strength*fade*exp(-dot(u,u))/(1.+1.35*age);
  let slope=amp*(.422*cos(phase)*vec2f(1.,bend)-2.*u*sin(phase)/span);
  return vec3f(amp*sin(phase),slope.x*dir+slope.y*side);
}

fn train(q:vec2f,t:f32,k:vec2f,speed:f32,amp:f32)->vec3f{
  let a=dot(q,k)-t*speed;
  return vec3f(sin(a),cos(a)*k)*amp;
}

fn brookSalt(c:vec2i)->f32{
  let h=bitcast<u32>(c.x)*0x68e31da4u+bitcast<u32>(c.y)*0x1b56c4e9u;
  let j=(h^(h>>15u))*0x7feb352du;
  return f32((j^(j>>16u))&0xffffu)/32767.5-1.;
}
fn crossgrain(q:vec2f)->f32{
  let p=vec2i(floor(q));
  let v=fract(q);
  let u=v*v*(3.-2.*v);
  return mix(mix(brookSalt(p),brookSalt(p+vec2i(1,0)),u.x),
    mix(brookSalt(p+vec2i(0,1)),brookSalt(p+vec2i(1,1)),u.x),u.y);
}

// Height, two slopes, and a separate light response for wakes and glints.
fn current(p:vec2f,t:f32,dir:vec2f,hits:mat4x4f,pad:bool)->vec4f{
  let q=p-vec2f(301.,456.);
  // Advect through channel coordinates so a single patch of reflected sky
  // can round the bend. Changing the heading must not shear a moving phase.
  let tangent=q.y*mix(.011,.0054,smoothstep(-65.,65.,q.y));
  let across=q.x-.5*q.y*tangent;
  let along=q.y*sqrt(1.+.292*tangent*tangent);
  let arc=vec2f(across,along);
  let flow=arc-vec2f(1.4,32.)*t;
  let wake=crossgrain(flow*vec2f(.017,.014));
  let swirl=crossgrain(arc*vec2f(.0079,.021)-vec2f(.32,.34)*t+vec2f(wake,.43));
  let reach=q+vec2f(wake*17.,swirl*8.)+dir*(2.6*wake);
  let head=train(reach,t,vec2f(-.049,.139),2.41,.48)
          +train(reach,t,vec2f(-.068,.235),2.69,.23)
          +train(q,t,vec2f(.091,.087),1.57,.21);
  let warp=p+vec2f(head.y,head.z)*9.+vec2f(swirl,wake)*1.72;
  var pulse=vec3f(0.);
  for(var i=0;i<4;i++){
    if(hits[i].w>0.){pulse+=touchWake(warp-hits[i].xy,dir,t-hits[i].z,hits[i].w);}
  }
  if(pad){return vec4f(head+.41*pulse,0.);}
  let surface=reach+head.yz*21.;
  let streaks=train(surface,t,vec2f(.116,.447),4.43,.17)
    +train(surface,t,vec2f(-.214,.591),5.62,.14)
    +train(surface,t,vec2f(-.315,.308),3.7,.114);
  let fetch=.58+.36*swirl+.23*wake;
  // Short broken glints follow the current through the dark reach.
  // The much larger reflection of each bank stays anchored to that bank.
  let trail=flow+vec2f(7.*swirl,6.*wake)+head.yz*9.;
  let chip=crossgrain(vec2f(trail.x*.122,(trail.y+trail.x*.29)*.241));
  let glint=smoothstep(.47,.95,chip)*smoothstep(-.27,.63,wake+.21*swirl);
  return vec4f(head+streaks*fetch+pulse,pulse.x+.92*glint);
}

fn floatMark(w:vec4f,dir:vec2f,weight:f32,pad:bool)->vec2f{
  let bob=dir*w.x+vec2f(w.y*3.8,-w.z*1.73);
  return weight*select(bob*1.29,bob*.58,pad);
}

fn silver(w:vec4f,ink:vec3f,tone:f32,grain:f32,near:f32)->vec3f{
  let slope=w.yz+vec2f(.036,-.137)+grain*vec2f(.28,-.37);
  let lobe=exp(-dot(slope,slope)*300.);
  let fleck=smoothstep(.005,.109,grain+.021*lobe);
  let gleam=(.08+.28*tone+.046*near)*(lobe*(.21+1.62*fleck)-.085);
  let ripple=.195*w.w+.15*w.w*w.w;
  let flicker=(.011+.136*abs(grain))*sin(14.7*w.z+6.2*w.y);
  let broken=grain*clamp(.91+2.9*w.y+2.21*w.z,.21,1.52);
  return ink+vec3f(1.,.989,.913)*(gleam+flicker+ripple+broken-grain);
}
`;

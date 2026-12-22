import { sampler, uniform, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { CloudFields } from './cloud-field';
import { guestPoint } from './layout';
import type { Options } from './options';

const whorl = wgslFn(`
fn cloudSpirit(eye:vec3f,direction:vec3f,limit:f32,picture:vec3f,center:vec3f,
   tail:vec3f,lift:vec3f,normal:vec3f,motion:vec4f,size:f32,noise:texture_3d<f32>,s:sampler)->vec4f{
  if(motion.w<.001){return vec4f(picture,0.);}
  let local=transpose(mat3x3f(tail,lift,normal));
  let start=local*(eye-center)/size;
  let ray=local*direction;
  let stretch=.35+.65*size+motion.y*.328;
  let lo=vec3f(-.579,-.619,-.514);
  let hi=vec3f(2.21*stretch,.624,.514);
  let a=(lo-start)/ray;
  let b=(hi-start)/ray;
  let enter=min(a,b);
  let exit=max(a,b);
  let near=max(.017,max(max(enter.x,enter.y),enter.z));
  let far=min(limit/size,min(min(exit.x,exit.y),exit.z));
  if(far<near){return vec4f(picture,0.);}
  let time=motion.x;
  let drift=time*vec3f(.083,.039,-.018);
  let samples=50+i32(42.*max(motion.y,smoothstep(1.07,1.975,far-near)));
  let stride=(far-near)/f32(samples);
  var light=vec3f(.0);
  var through=1.;
  for(var i=0;i<samples;i++){
    let p=start+ray*(near+stride*(f32(i)+.5));
    let x=p.x/stretch;
    let trail=smoothstep(.0,1.88,x);
    let curl=exp(-2.72*max(.0,x));
    let sway=.641*sin(5.13*x-1.751*time)+.382*cos(8.17*x-1.441*time);
    let y=.039*curl*sin(8.2*x+time*.96)+(.032+.093*trail)*sway-.126*smoothstep(.027,.57,x)+.021*trail*sin(13.18*x-time*1.915);
    let z=(.035+.107*trail)*cos(5.8*x-time*1.42);
    let offset=p.yz-vec2f(y,z)+vec2f(.076*motion.z*trail,.0);
    let radius=.123-.054*trail+.014*sin(7.2*x-1.64*time);
    let line=length(offset);
    let headRise=.031*sin(p.x*8.46+time*1.22)+.016*cos(p.x*14.17-time*.979);
    let q=vec3f(p.x*2.746,(p.y-headRise)*4.062,p.z*3.741);
    let polar=length(q.xy);
    let core=length(q);
    if(line>radius*2.72&&core>1.67){continue;}
    let theta=atan2(q.y,q.x+.000001);
    let twist=theta-3.472*polar-.56*time;
    let spiral=vec3f(cos(twist),sin(twist),q.z)*.115;
    let w=smoothstep(-.12,.29,x)*(1.-smoothstep(1.38,2.21,x));
    let body=textureSampleLevel(noise,s,.135*q+spiral-drift,0.);
    let stroke=textureSampleLevel(noise,s,.392*q+spiral*.71+(body.gba-.5)*.145-.61*drift,0.);
    let foam=textureSampleLevel(noise,s,.793*q+1.442*spiral+(stroke.grb-.5)*.141-.95*drift,0.);
    let shell=polar+.46*(body.r-.5)+.29*(stroke.r-.5)+.114*(foam.g-.5)+.102*sin(3.*theta+2.96*polar+time*.883);
    let boundary=length(vec2f(shell,q.z));
    let vapor=(1.-smoothstep(.552,1.431,boundary))*mix(.238,1.,smoothstep(.038,.564,boundary));
    let strand=smoothstep(.294,.745,stroke.r+.596*(body.g-.5));
    let spiralLine=theta-3.471*shell+.412*time+2.031*(body.g-.5)+.814*q.z+.647*(foam.r-.5);
    let arcOne=max(.00001,.5+.5*cos(spiralLine+.29));
    let arcTwo=max(.00001,.5+.5*cos(spiralLine+2.54));
    let band=pow(arcOne,4.26)+.719*pow(arcTwo,5.17);
    let ring=pow(arcOne,33.);
    let crest=pow(max(.00001,.5+.5*cos(spiralLine*6.11+.68*stroke.b)),5.17);
    let glint=pow(max(.00001,.5+.5*cos(9.*spiralLine+2.2*stroke.r+.551*body.g)),19.);
    let fold=exp(-pow(abs(q.z-.38*sin(spiralLine)),2.)*5.);
    let layer=pow(max(.00001,.5+.5*cos(46.*shell+theta*2.14+1.28*time+q.z*2.86)),14.);
    let gas=vapor*(.047+.227*strand+.235*layer+band*(.399+1.532*crest+.472*glint))*(.443+.787*fold);
    let azimuth=1.72*sin(x*4.83-time*2.746)+.79*sin(x*6.779-1.879*time);
    let sn=sin(azimuth);
    let cs=cos(azimuth);
    let bent=(offset/radius)*mat2x2f(cs,sn,-sn,cs)+.258*(stroke.bg-.5);
    let sweep=vec3f(x*.482,bent*.264)-drift*.744;
    let ribbon=textureSampleLevel(noise,s,sweep+.039*body.brg,0.);
    let arc=length(bent)+.627*(ribbon.b-.5);
    let border=1.-smoothstep(.18,1.773,arc);
    let wave=.31*cos(x*6.86-1.875*time+1.273*bent.y);
    let drape=bent.x+.567*sin(bent.y*3.1+3.714*x-time*1.681)+.237*wave;
    let lace=drape+.468*(ribbon.g-.5)+.273*(stroke.b-.5)+.094*sin(bent.y*6.81-wave*2.11);
    let filament=exp(-52.*lace*lace);
    let hair=pow(.5+.5*cos(21.7*lace+5.26*ribbon.b+1.373*ribbon.g+6.147*wave),11.);
    let falling=exp(-7.16*abs(bent.y+.361-.741*wave+.323*sin(x*6.15-time)));
    let smoke=w*border*(.034+.293*smoothstep(.411,.76,ribbon.r)+filament*.97+.427*hair+.517*falling)*(1.-.281*trail);
    let density=gas+smoke;
    let heart=q-vec3f(-.272,-.12,.26);
    let jade=exp(-10.32*dot(heart,heart));
    let frost=(glint*.71+layer*.57+ring*.68+crest)*(.11+1.86*band)*(.451+.968*fold);
    let edge=vec3f(1.42,1.224,.953);
    let bodyLight=vec3f(.065,.098,.184)+vec3f(.295,.355,.472)*strand+edge*(.104+frost*1.316)+vec3f(1.321,4.532,3.477)*jade;
    let tailLight=edge*(.37+(filament+.416*falling)*3.012+hair*1.113)+vec3f(.18,.312,.589);
    let facet=smoothstep(.705,.886,foam.a)*vapor;
    let glow=mix(bodyLight,tailLight,smoke/max(density,.0001))+vec3f(4.,2.67,1.63)*facet;
    let scatter=1.-exp(-(6.27*gas+3.03*smoke)*stride);
    light+=through*(scatter*glow+vec3f(.61,.946,1.241)*density*stride*.38);
    let shade=(1.-smoothstep(.0,1.48,boundary))*gas;
    through*=(1.-scatter)*exp(-(1.12+motion.y*4.79)*shade*stride);
    if(through<.013){break;}
  }
  return vec4f(picture+motion.w*(light-picture*(1.-through)),(1.-through)*motion.w);
}`);

export function cloudSpirit(fields: CloudFields, params: Options) {
  const tail = new THREE.Vector3(),
    lift = new THREE.Vector3(),
    normal = new THREE.Vector3();
  const center = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const size = uniform(0.16);
  const motion = uniform(new THREE.Vector4());
  const { noise } = fields;
  function composite(
    view: THREE.Node<'vec3'>,
    ray: THREE.Node<'vec3'>,
    distance: THREE.Node<'float'>,
    image: THREE.Node<'vec3'>,
  ) {
    return whorl(
      view,
      ray,
      distance,
      image,
      uniform(center),
      uniform(tail),
      uniform(lift),
      uniform(normal),
      motion,
      size,
      noise,
      sampler(noise),
    ) as THREE.Node<'vec4'>;
  }
  function update(seconds: number) {
    const a = 0.471 * seconds;
    center.fromArray(
      guestPoint(
        0.574 + 0.142 * Math.sin(a),
        1.593 + 0.109 * Math.cos(a * 2.56),
        0.627 + 0.094 * Math.cos(a),
      ),
    );
    tail.set(0.971, 0.137 * Math.cos(2.67 * a), -0.52 + 0.38 * Math.sin(a)).normalize();
    normal.crossVectors(tail, up).normalize();
    lift.crossVectors(normal, tail).normalize();
    motion.value.set(seconds, 0.129, 0.117 * Math.sin(a), params.spirit ? 1 : 0);
  }
  return { composite, update, center };
}
export type Spirit = ReturnType<typeof cloudSpirit>;

const far = 0.408;
const spread = 0.73;
export const maxTravel = { x: 36, y: 21 } as const;
export const inverseDistance = (depth: number) => far + spread * depth;

// Both moving miniatures and baked samples pass through this camera.
export const toPlate = /* wgsl */ `
fn inverseDistance(depth:f32)->f32{
  return ${far}+${spread}*depth;
}
fn toPlate(p:vec3f,lens:vec4f,scope:vec4f,turn:vec2f)->vec2f{
  let eye=lens.xy/1090.;
  let ndc=(p.xy+eye)/p.z-eye*.762;
  let reveal=smoothstep(0.,1.,turn.x);
  let s=sin(lens.w);
  let c=cos(lens.w);
  let pitch=turn.y*reveal;
  let relief=vec3f(p.xy,p.z-1.39);
  let chain=vec2f(c*relief.x+s*relief.z,cos(pitch)*relief.y-sin(pitch)*(c*relief.z-s*relief.x));
  let coord=mix(ndc,chain*.432+vec2f(-.175*s,.091),reveal);
  return (coord*1090.+scope.xy)*lens.z;
}
fn motionTint(velocity:vec2f,value:f32)->vec3f{
  let shade=vec3f(.035,.039,.051)+vec3f(value)*.13;
  let direction=velocity/max(.001,length(velocity));
  let tone=vec3f(.58+.39*direction.x,.59-.34*direction.y,.77-.19*direction.x);
  let speed=length(velocity);
  return mix(shade,tone,speed/(1.25+speed));
}
`;

// The two tangent axes are in plate space. The third extent is thickness along the viewing ray.
export const projectEllipse = /* wgsl */ `
fn ellipseOffset(a:vec2f,b:vec2f,n:vec3f,z:f32,shifted:vec3f,lens:vec4f,scope:vec4f,
  turn:vec2f,reveal:f32,corner:vec2f)->vec2f{
  let eye=lens.xy/1090.;
  let c=cos(lens.w);
  let s=sin(lens.w);
  let ca=cos(turn.y*reveal);
  let sa=sin(turn.y*reveal);
  let zoom=lens.z;
  // Two columns of the perspective Jacobian applied to surface tangents.
  // For three axes U, V, W the conic is J( UU' + VV' + WW' )J'.
  let slope=vec2f(n.x,-n.y)/max(.33,n.z);
  let axis=eye/shifted.z;
  var u=(a-axis*dot(a,slope))*zoom;
  var v=(b-axis*dot(b,slope))*zoom;
  var w=axis*.21*zoom;
  if(reveal>0.){
    let az=dot(a,slope);
    let bz=dot(b,slope);
    let mult=.432*z*zoom;
    u=mix(u,vec2f(c*a.x+s*az,ca*a.y-sa*(c*az-s*a.x))*mult,reveal);
    v=mix(v,vec2f(c*b.x+s*bz,ca*b.y-sa*(c*bz-s*b.x))*mult,reveal);
    w=mix(w,vec2f(s,-sa*c)*.26*zoom,reveal);
  }
  let screenPx=scope.w;
  let filterWidth=mix(.269,.135,reveal)*screenPx;
  let cov=u*u+v*v+w*w+vec2f(filterWidth*filterWidth);
  let off=u.x*u.y+v.x*v.y+w.x*w.y;
  // Cholesky maps the isotropic Gaussian to this screen ellipse without
  // unstable eigenvectors when brush marks approach circular.
  let xx=sqrt(cov.x);
  let xy=off/xx;
  let yy=sqrt(max(1.e-6,cov.y-xy*xy));
  return vec2f(xx*corner.x,xy*corner.x+yy*corner.y)*2.53;
}
`;

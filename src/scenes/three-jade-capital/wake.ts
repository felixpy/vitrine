import { MathUtils } from 'three/webgpu';
import type { CloudFields } from './cloud-field';
import { cycle, diveSite, kunLength, type swim } from './passage';

const { smoothstep } = MathUtils;

// One expanding ring at the crossing with the deck. Keep it in world
// space so the vapour can settle long after the animal has passed.
export function disturb(
  { wake, shadow, axis }: Pick<CloudFields, 'wake' | 'shadow' | 'axis'>,
  seconds: number,
  pose: ReturnType<typeof swim>,
) {
  const t = seconds % cycle;
  shadow.value.w = 0;
  wake.value.w = 0;
  if (t >= 3 && t < 28) {
    const a = smoothstep(t, 3, 12);
    const b = smoothstep(t, 14, 28);
    wake.value.set(
      -1167 - 96 * a,
      -776 - 171 * a,
      81 + 44 * a + 154 * b,
      (26 * a + 6 * smoothstep(t, 4, 9)) * (1 - b),
    );
  } else if (t >= 85) {
    const a = smoothstep(t, 85, 92);
    const b = smoothstep(t, 92, cycle);
    wake.value.set(
      diveSite.x + 224 - 98 * a,
      diveSite.z + 162 - 33 * a,
      101 + 43 * a + 182 * b,
      149 * a * (1 - b),
    );
  }
  if (!pose) return;
  shadow.value.set(pose.x, pose.y, pose.z, pose.strength);
  const c = Math.cos(pose.pitch);
  axis.value.set(Math.sin(pose.yaw) * c, Math.sin(pose.pitch), Math.cos(pose.yaw) * c);
}

export const swell = `
fn wakeHeight(xz:vec2f,level:f32,courts:texture_2d<f32>,s:sampler,wake:vec4f)->vec2f{
  let bed=fieldHeight(xz,level,courts,s);
  if(wake.w<=.0){return bed;}
  let offset=xz-wake.xy;
  let r2=dot(offset,offset);
  if(r2>360000.){return bed;}
  let front=offset+vec2f(17.,13.)*sin(offset.yx*.027+vec2f(.0031,-.0049)*wake.z);
  let r=length(front*vec2f(.931,1.077));
  let crest=1.-smoothstep(.0,179.,abs(r-wake.z));
  let hollow=1.-smoothstep(.0,wake.z,r);
  return bed+vec2f(0.,wake.w*(crest-.26*hollow));
}
`;

export const shadowOnVapour = `
fn sunThroughBack(light:vec3f,p:vec3f,sun:vec3f,center:vec4f,axis:vec3f,cover:f32)->vec3f{
  if(center.w<.001||cover<.002){return light;}
  let delta=center.xyz-p;
  let span=${kunLength}.;
  let projectedAxis=axis-dot(axis,sun)*sun;
  let along=clamp(-dot(projectedAxis,delta)/max(.013,dot(projectedAxis,projectedAxis)),-.29*span,.352*span);
  let closest=delta+along*axis;
  let reach=dot(closest,sun);
  let radius=.111*span-.55*along*along/span;
  let cone=max(.0,reach)*.069;
  let d=length(closest-sun*reach);
  let penumbra=1.-smoothstep(radius*.41,1.55*radius+cone,d);
  let behind=smoothstep(-46.,94.,reach)*(1.-smoothstep(880.,2610.,reach));
  let side=length(delta-clamp(dot(axis,delta),-.352*span,.29*span)*axis);
  let bounce=1.-smoothstep(.084*span,.236*span,side);
  let shade=behind*penumbra*center.w;
  return light*(1.-vec3f(.36,.31,.18)*shade)
    +vec3f(.047,.089,.174)*bounce*cover*center.w;
}
`;

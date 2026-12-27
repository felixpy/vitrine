import { crowns, daisies, flowerBase } from './grove';

export const windPeriod = 37;
const gusts = [
  [0.04, 0.98, 1.57],
  [3.25, 0.56, 0.87],
  [8.04, 0.83, 1.31],
  [10.75, 0.23, 0.52],
  [16.2, 0.96, 1.7],
  [22.6, 0.37, 0.94],
  [26.5, 0.68, 1.3],
  [31, 0.27, 0.64],
] as const;

function pulse(time: number) {
  let speed = 0;
  for (const [peak, amplitude, duration] of gusts) {
    const dt = time - peak;
    const phase = dt - windPeriod * Math.round(dt / windPeriod);
    const u = phase / (duration * (phase > 0 ? 1.13 : 0.64));
    if (Math.abs(u) < 2.9) speed += amplitude * 1.26 * Math.exp(-u * u);
  }
  // The same moving air reaches each crown a little later. Let the slow
  // cross-currents fill lulls without adding displacement at the gust peaks.
  const breeze =
    0.39 +
    0.17 * Math.sin(2.31 * time + 0.59 * Math.sin(0.72 * time)) +
    0.14 * Math.cos(3.59 * time + 0.64);
  return 0.105 + speed + breeze * Math.max(0, 1 - speed * 0.79);
}

export function windAt(t: number, x: number, y: number) {
  const arrival = t - (1000 - x) * 0.00238 - (968 - y) * 0.00092;
  return pulse(arrival + 0.105 * Math.sin(0.021 * y + 0.012 * x));
}

// The damped response is sampled analytically so scrubbing, replay and
// stopping the gallery all give identical branch poses without warm-up.
function response(t: number, x: number, y: number, mass: number) {
  const u = t - 0.43 * mass;
  return (
    windAt(u, x, y) * 0.73 +
    windAt(u + 0.4 * mass, x, y) * 0.23 +
    windAt(u - 0.27 * mass, x, y) * 0.29 -
    windAt(u - 1.38 * mass, x, y) * 0.28
  );
}

export const windWidth = 128;
const meadowBase = 50;
const meadowSteps = 12;
export function writeWind(data: Float32Array, t: number, velocities: boolean) {
  for (let k = 0; k <= (velocities ? 1 : 0); k++) {
    const time = t + k / 12;
    for (let j = 0; j < crowns.length; j++) {
      const [cx, cy, rx, ry, , by, mass, sail] = crowns[j]!;
      const id = j + 1;
      const i = 4 * (k * windWidth + id),
        a = 4 * (2 * windWidth + id);
      const phase = id * 2.399963;
      const f = response(time, cx, cy, mass);
      const tremor =
        Math.sin(phase + time * (2.07 + 0.78 * Math.sin(id))) +
        0.43 * Math.cos(id + time * (3.8 + mass));
      const suspended = by < cy;
      const swing =
        sail *
        (-f * 5.18 +
          tremor * (0.91 + 0.45 * f) +
          1.02 * Math.cos(phase - time * (1.23 + mass * 0.61)));
      const droop = f * f * 1.17 + 0.86 * Math.sin(phase * 0.7 + time * 1.91) * (0.48 + f);
      data[i] = swing;
      data[i + 1] = (suspended ? -0.65 : 0.8) * droop + swing * 0.055 * Math.sin(phase);
      data[i + 2] = ((0.52 * swing) / Math.max(36, ry)) * (suspended ? -1 : 1);
      data[i + 3] = f;
      data[a] = cx;
      data[a + 1] = cy;
      data[a + 2] = 1 / Math.max(rx, ry);
      data[a + 3] = phase;
    }
    for (let j = 0; j < daisies.length; j++) {
      const [x, y] = daisies[j]!;
      const i = 4 * (k * windWidth + flowerBase + j),
        a = 4 * (2 * windWidth + flowerBase + j);
      const phase = j * 2.399963;
      const size = 0.6 + (0.4 * (y - 908)) / 120;
      const f = response(time, x, y, 0.26 + 0.14 * Math.sin(phase));
      const tip = Math.sin((5.4 + 1.4 * Math.cos(phase)) * time + phase + 0.82 * f);
      const spring = Math.sin(phase * 0.45 + time * 2.9);
      const dx =
        size * (-(7.8 + 1.64 * Math.cos(phase)) * f + tip * (0.42 + 0.66 * f) + spring * 0.81);
      data[i] = dx;
      data[i + 1] = 0.027 * dx * dx + tip * 0.45 + size * 0.62 * spring;
      data[i + 2] = dx * 0.033 + 0.039 * spring;
      data[i + 3] = f;
      data[a] = x;
      data[a + 1] = y;
      data[a + 2] = 0.06;
      data[a + 3] = phase;
    }
    for (let j = 0; j <= meadowSteps; j++) {
      const x = (1024 * j) / meadowSteps;
      const i = 4 * (k * windWidth + meadowBase + j);
      data[i] = response(time, x, 920, 0.18);
      data[i + 1] = response(time, x, 1012, 0.12);
    }
  }
}

export const canopy = /* wgsl */ `
fn foliage(p:vec2f,field:texture_2d<f32>,id:u32,row:i32,t:f32,w:f32,kind:u32)->vec4f{
  let j=i32(id);
  if(j==48 || j==49 || j==0){
    // Grass bends from the soil. A stem and its flower share the same phase.
    let column=p.x*${meadowSteps}./1024.;
    let low=${meadowBase}+i32(column);
    let left=textureLoad(field,vec2i(low,row),0).xy;
    let right=textureLoad(field,vec2i(low+1,row),0).xy;
    let at=mix(left,right,fract(column));
    let gust=mix(at.x,at.y,smoothstep(920.,1012.,p.y));
    let seed=inkNoise(p*vec2f(.057,.032));
    let blade=inkNoise(vec2f(.147*p.x,.045*p.y)+.43*seed);
    let nod=sin(3.7*t+3.6*seed+.92*blade+.68*sin(.97*t+2.52*seed));
    let tip=sin(5.1*t+3.13*blade+2.*seed+.64*cos(1.36*t-3.8*blade));
    let bend=(1.41*nod+.77*tip)*(.22+gust);
    let lean=(-(6.8+1.54*seed)*gust+bend)*w*select(.78,1.1,kind==5u);
    return vec4f(lean,.043*lean*lean+.43*bend*w,lean*.8,.102*bend*w);
  }
  let sw=textureLoad(field,vec2i(j,row),0);
  let pivot=textureLoad(field,vec2i(j,2),0);
  let local=p-pivot.xy;
  let swing=sw.xy+vec2f(-local.y,local.x)*sw.z;
  if(j>=64){
    return vec4f(swing*w,sw.z*4.*w,.38*sw.z*w);
  }
  // Branches move together. Small groups of leaves catch the light as they turn.
  let span=length(local)*pivot.z;
  let orientation=vec2f(cos(pivot.w),sin(pivot.w));
  let tree=vec2f(dot(orientation,local),dot(vec2f(-orientation.y,orientation.x),local));
  let curving=inkNoise(tree*vec2f(.022,.035)+pivot.w);
  let sprig=inkNoise(.137*tree+curving);
  let energy=abs(sw.w);
  let sway=sin(1.81*t+3.83*curving+pivot.w+.85*sw.w);
  let beat=sin((4.75+.56*sin(pivot.w))*t+pivot.w+sw.w+2.78*sprig+curving*3.06);
  let flutter=beat*(.26+.86*energy);
  let tip=sway*(.89+.71*span)*(.57+1.04*energy)+flutter*.65;
  let flicker=(.092*sway*(.25+energy)+.16*flutter)*w;
  let bend=vec2f(-1.12*tip,.49*tip+.71*flutter+.36*tip*sprig);
  return vec4f((swing+bend)*w,tip*w,flicker);
}
`;

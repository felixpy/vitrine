import * as THREE from 'three/webgpu';
import {
  type Point,
  waterCourt,
  axisPoint,
  wings,
  wingEdge,
  upperLength,
  riseHeight,
  riseLength,
  wingCenter,
  galleryY,
  type Hall,
  depthScale,
  districts,
  precinctRadius,
  routes,
  stairFoot,
  stairHead,
  stairYaw,
  stairPoint,
  stairLength,
  bridgeWidth,
  bridgePoint,
  stoneGrade,
  galleryPoint,
  galleryAngle,
  arcadeBays,
  arcadeStart,
  bayLength,
} from './layout';

const size = 2048;
const step = (2 * precinctRadius) / size;
const bottom = -128,
  range = 1280;

function clearance(form: Hall['form']) {
  if (form === 'gate') return 0.232;
  if (form === 'pagoda') return 0.338;
  return 0.272;
}

export function openCourts(halls: Hall[]) {
  const data = new Uint8Array(size * size).fill(255);
  // Blend the bank down over solid floors and let it roll around the masonry.
  function clear([x, y, z]: Point, yaw: number, w: number, d: number, grade = 0) {
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw);
    const extent = Math.hypot(w, d) + 205;
    const u0 = Math.max(0, Math.floor((x - extent) / step + size / 2));
    const v0 = Math.max(0, Math.floor((z - extent) / step + size / 2));
    const u1 = Math.min(size, Math.ceil((x + extent) / step + size / 2));
    const v1 = Math.min(size, Math.ceil((z + extent) / step + size / 2));
    for (let j = v0; j < v1; j++) {
      const b = (j + 0.5 - size / 2) * step - z;
      for (let i = u0; i < u1; i++) {
        const a = (i + 0.5 - size / 2) * step - x;
        const along = a * sn + b * cs;
        const across = a * cs - b * sn;
        const dx = Math.max(0, Math.abs(across) - w);
        const dz = Math.max(0, Math.abs(along) - d);
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance > 194) continue;
        const height = y - grade * along + Math.max(0, distance - 4) * 1.843;
        const code = Math.max(0, Math.round(((height - bottom) * 255) / range));
        const at = i + j * size;
        data[at] = Math.min(data[at]!, code);
      }
    }
  }
  for (const hall of halls) {
    // The low outlying roofs lie inside the high bank below Cangxing.
    // Cutting down to their floors leaves rectangular wells in the cloud top.
    if (hall.precinct === 2 && hall.y < districts[2].y - 72) continue;
    const inset = Math.max(0, 1 - hall.span / 218);
    const width = hall.span * (0.515 - 0.166 * inset);
    clear(
      [hall.x, hall.y + inset * 4, hall.z],
      hall.yaw,
      width,
      width * (depthScale[hall.form] + 0.042),
    );
    if (hall.span > 300) {
      clear(
        [hall.x, hall.y - hall.span * clearance(hall.form), hall.z],
        hall.yaw,
        hall.span * 0.558,
        hall.span * 0.062,
      );
    }
  }
  const springs = districts[1];
  clear([springs.x, springs.y - 63, springs.z + 663], 0, 809, 341);
  for (const route of routes) {
    clear(
      bridgePoint(route, route.extent * 0.5),
      route.yaw,
      12,
      route.extent * 0.5,
      route.covered ? 0 : stoneGrade,
    );
    if (!route.covered) continue;
    const district = districts[route.precinct]!;
    const cross = bridgePoint(route, route.extent * 0.5);
    cross[1] -= district.span * clearance(district.form);
    clear(cross, route.yaw, 33, route.extent * 0.5 + district.span * 0.283);
  }
  for (let i = 0; i < arcadeBays; i += 2) {
    const along = arcadeStart + (i + 0.5) * bayLength;
    clear(galleryPoint(along, 16), -galleryAngle(along), 16, bayLength);
  }
  clear(
    stairPoint(254),
    stairYaw,
    0.58 * bridgeWidth,
    254,
    (stairFoot[1] - stairHead[1]) / stairLength,
  );
  const { north, south, road, reception, half } = waterCourt;
  const courtY = waterCourt.level + 9;
  clear(axisPoint(0, (north + south) * 0.5, courtY), stairYaw, half, (north - south) * 0.5 + 7);
  clear(axisPoint(0, (south + road) * 0.5, courtY + 4), stairYaw, 14, (south - road) * 0.5);
  clear(axisPoint(0, (reception + road) * 0.5, courtY), stairYaw, half, (road - reception) * 0.5);
  for (const wing of wings) {
    clear(
      axisPoint(wing.sign * (wingEdge + upperLength * 0.5), wingCenter(wing), galleryY - 5),
      stairYaw,
      upperLength * 0.5 + 6,
      84,
    );
    clear(
      axisPoint(wing.sign * (half + wingEdge) * 0.5, wing.steps, (courtY + galleryY) * 0.5),
      stairYaw + wing.sign * Math.PI * 0.5,
      14,
      (wingEdge - half) * 0.5,
      -riseHeight / riseLength,
    );
    clear(axisPoint(wing.sign * (wingEdge - 36), wing.mouth, galleryY - 4), stairYaw, 39, 17);
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export const shelterField = `
fn fieldHeight(p:vec2f,sea:f32,courts:texture_2d<f32>,s:sampler)->vec2f{
  let q=textureSampleLevel(courts,s,p/${2 * precinctRadius}.+.5,0.);
  return vec2f(q.x,q.y+q.z/255.)*${range}.+${bottom}.-vec2f(0.,sea*q.w);
}
fn ceiling(p:vec3f,walk:f32,t:f32,n:texture_3d<f32>,s:sampler)->f32{
  if(walk>73.){return 0.;}
  if(walk< -46.){return 1.;}
  let bend=textureSampleLevel(n,s,p*.0039-(breeze*.00297+vec3f(0.,.00061,0.))*t,0.);
  let curls=textureSampleLevel(n,s,p*.011+.145*(bend.rgb-.5)-(breeze*.0082+vec3f(0.,.0012,0.))*t,0.);
  let eddy=textureSampleLevel(n,s,p*.027+.081*(curls.gbr-.5)-(breeze*.021+vec3f(0.,.0014,0.))*t,0.);
  let fray=54.*(bend.r-.5)+28.*(curls.g-.5)+17.*(eddy.r-.5)+10.*(eddy.g-.5);
  let surface=walk+fray*smoothstep(-46.,-12.,walk)*(1.-smoothstep(39.,73.,walk));
  return 1.-smoothstep(-24.,57.,surface);
}
`;

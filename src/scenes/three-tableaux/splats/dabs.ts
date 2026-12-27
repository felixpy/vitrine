import * as THREE from 'three/webgpu';
import { attribute, positionGeometry, wgslFn } from 'three/tsl';
import type { SplatMaterial } from './material';
import { toPlate } from './view';
import { splatGeometry } from './splat-geometry';

export type Dab = (
  x: number,
  y: number,
  depth: number,
  color: number,
  width: number,
  height: number,
  angle?: number,
  alpha?: number,
  value?: number,
) => void;

const lift = wgslFn(/* wgsl */ `
fn liftDab(at:vec4f,style:vec4f,ink:vec4f,corner:vec2f,lens:vec4f,scope:vec4f,turn:vec2f)->mat4x4f{
  let z=1./inverseDistance(at.z);
  let p=vec3f((at.xy-512.)*z/1090.,z);
  let reveal=smoothstep(0.,1.,turn.x);
  let center=toPlate(p,lens,scope,turn);
  let a=style.y;
  let u=vec2f(cos(a),sin(a));
  let sigma=vec2f(ink.w,style.x)*lens.z*mix(1.,z*.37,reveal);
  let width=scope.w*mix(.26,.11,reveal);
  let defocus=max(0.,at.z-1.)*.027*lens.z*(1.-reveal);
  let filtered=sqrt(sigma*sigma+width*width+defocus*defocus);
  // Fine marks share a pixel. Limit the accumulated opacity so
  // the dark outer contour does not paint over the copper cells underneath.
  let coverage=min(1.,2.32*sigma.x*sigma.y/(filtered.x*filtered.y));
  let q=corner*filtered*2.53;
  let offset=u*q.x+vec2f(-u.y,u.x)*q.y;
  let clip=vec4f((center+offset)*vec2f(1.,-1.)/512.,max(.01,.96-at.z*.92),1.);
  var hue=ink.rgb;
  if(scope.z==2.){hue=vec3f(.034+.956*pow(min(1.,at.z),.72));}
  if(scope.z==3.){hue=normalize(vec3f(u.y*.35,-u.x*.35,1.))*.5+.5;}
  if(scope.z==4.){hue=motionTint(style.zw,dot(hue,vec3f(.3,.6,.1)));}
  return mat4x4f(clip,vec4f(hue,at.w*coverage),vec4f(0.),vec4f(0.));
}
${toPlate}
`);

export function dabMaterial(
  make: SplatMaterial,
  lens: THREE.Node<'vec4'>,
  scope: THREE.Node<'vec4'>,
  turn: THREE.Node<'vec2'>,
) {
  return make(
    () =>
      lift(
        attribute('atPigment', 'vec4'),
        attribute('shapePigment', 'vec4'),
        attribute('colorPigment', 'vec4'),
        positionGeometry.xy,
        lens,
        scope,
        turn,
      ) as THREE.Node<'mat4'>,
    scope.z,
    turn.x,
  );
}

function dabBuffer(capacity: number) {
  const geom = splatGeometry();
  const field = (name: string) => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    attr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute(name, attr);
    return attr;
  };
  const centers = field('atPigment'),
    styles = field('shapePigment'),
    colors = field('colorPigment');
  return { geom, centers, styles, colors };
}

export function movingDabs(material: THREE.NodeMaterial, capacity: number) {
  let { geom, centers, styles, colors } = dabBuffer(capacity);
  const mesh = new THREE.Mesh(geom, material);
  function grow() {
    // Uploaded vertex buffers cannot be resized in place.
    const next = dabBuffer(centers.count * 2);
    next.centers.array.set(centers.array);
    next.styles.array.set(styles.array);
    next.colors.array.set(colors.array);
    mesh.geometry = next.geom;
    geom.dispose();
    ({ geom, centers, styles, colors } = next);
  }
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.visible = false;

  let slot = 0;
  const pen: Dab = (x, y, z, rgb, sx, sy, angle = 0, alpha = 1, brightness = 1) => {
    if (slot === centers.count) grow();
    centers.setXYZW(slot, x, y, z, alpha);
    styles.setXYZW(slot, sy, angle, 0, 0);
    const gain = brightness / 255;
    colors.setXYZW(
      slot,
      ((rgb >> 16) & 255) * gain,
      ((rgb >> 8) & 255) * gain,
      (rgb & 255) * gain,
      sx,
    );
    slot++;
  };
  const velocity: Dab = (x, y) => {
    styles.setZ(slot, (x - centers.getX(slot)) * 12);
    styles.setW(slot, (y - centers.getY(slot)) * 12);
    slot++;
  };

  // Motion pairs successive marks by index. Keep the stroke order stable between samples.
  function draw(view: number, pose: (stamp: Dab, row: 0 | 1) => void) {
    mesh.visible = view !== 1;
    if (!mesh.visible) return;
    slot = 0;
    pose(pen, 0);
    geom.instanceCount = slot;
    if (view === 4) {
      slot = 0;
      pose(velocity, 1);
    }
    for (const buffer of [centers, styles, colors]) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, geom.instanceCount * 4);
      buffer.needsUpdate = true;
    }
  }
  return { mesh, draw };
}

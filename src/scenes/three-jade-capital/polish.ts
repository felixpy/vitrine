import {
  createCappedHdrRenderTarget,
  type ThreeWebGPUContext,
} from '@engine/three/ThreeWebGPUViewport';
import { sampler, texture, uniform, wgslFn } from 'three/tsl';
import * as THREE from 'three/webgpu';
import {
  arcadeBays,
  arcadeStart,
  bayLength,
  galleryDepth,
  galleryLocal,
  galleryY,
  axisPoint,
  wings,
  wingCenter,
  wingEdge,
  upperLength,
  sideCourtHalf,
} from './layout';
import { stoneSize } from './mineral';

export const reflectionScale = 0.8;

const polish = wgslFn(`
fn jadeReflection(eye:vec3f,dir:vec3f,dist:f32,projection:mat3x3f,amount:f32,
  paint:texture_2d<f32>,s:sampler,stock:texture_2d<f32>,tile:sampler,lit:vec4f)->vec3f{
  let base=lit.rgb;
  let p=eye+dir*dist;
  if(lit.a>=.614||amount<=.0||dist>132.||dir.y>-.014||abs(p.y-${galleryY}.)>.012||length(p.xz)>711.){return base;}
  let freq=clamp(log2(max(.01,dist*.896)),.0,7.);
  let profile=textureSampleLevel(stock,tile,p.xz/${stoneSize},freq).rgb-vec3f(.503,.37,.498);
  let dust=smoothstep(.191,.607,lit.a);
  let texel=${reflectionScale}/vec2f(textureDimensions(paint,0));
  let shift=vec2f(profile.r,profile.b)*texel*vec2f(3.79,12.77);
  let step=vec2f(.74,1.86)*texel*(.816+2.671*dust);
  let h=projection*dir;
  let point=vec2f(h.x/h.z,1.-h.y/h.z)+shift;
  var value=.328*textureSampleLevel(paint,s,point,0.);
  value+=.168*(textureSampleLevel(paint,s,point+step,0.)+textureSampleLevel(paint,s,point-step,0.));
  let diag=step*vec2f(-1.,1.);
  value+=.168*(textureSampleLevel(paint,s,point+diag,0.)+textureSampleLevel(paint,s,point-diag,0.));
  let fresnel=(.041+.448*pow(1.+dir.y,4.85))*(1.-dust);
  let strength=amount*fresnel*(1.-smoothstep(46.,98.,dist));
  return base*(1.-strength*value.a)+min(value.rgb,vec3f(3.53))*strength;
}
`);

export function planeReflection(
  { camera, scene, renderer, disposables }: ThreeWebGPUContext,
  height: number,
  layer: number,
  cap: number,
) {
  const mirror = new THREE.PerspectiveCamera();
  mirror.layers.set(layer);
  mirror.matrixAutoUpdate = false;
  const screen = disposables.track(createCappedHdrRenderTarget(1, 1, cap));
  const frame = texture(screen.texture);
  const projection = uniform(new THREE.Matrix3());
  const corner = new THREE.Vector3();
  const remap = new THREE.Matrix3();
  const inset = (1 - reflectionScale) * 0.5;
  const pad = new THREE.Matrix3().set(
    reflectionScale,
    0,
    inset,
    0,
    reflectionScale,
    inset,
    0,
    0,
    1,
  );
  let dirty = true;
  const shadows: THREE.DirectionalLightShadow[] = [];
  const pending: boolean[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.Light) o.layers.enable(layer);
    if (o instanceof THREE.DirectionalLight && o.castShadow) shadows.push(o.shadow);
  });

  // Mirroring both camera Y and local up preserves the winding of the meshes.
  // Replace the reverse-Z near plane with the reflecting plane to clip
  // geometry below it in one pass.
  mirror.updateProjectionMatrix = () => {
    const c = mirror.matrixWorld.elements;
    const p = mirror.projectionMatrix.copy(camera.projectionMatrix).elements;
    p[0] *= reflectionScale;
    p[5] *= reflectionScale;
    p[8] = p[9] = 0;
    for (let i = 0; i < 16; i += 4)
      p[i + 2] = p[i + 3]! - 0.346 * (c[i + 1]! - (height + 0.002) * c[i + 3]!);
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  };
  const original = new THREE.Color();
  function render(toWorld: THREE.Matrix3) {
    if (!dirty && coversView(remap.multiplyMatrices(projection.value, toWorld), corner))
      return false;
    projection.value.copy(toWorld).invert().premultiply(pad);
    const y = camera.position.y;
    const m = mirror.matrix.copy(camera.matrixWorld).elements;
    m[1] *= -1;
    m[4] *= -1;
    m[6] *= -1;
    m[9] *= -1;
    m[13] = 2 * height - y;
    mirror.updateMatrixWorld(true);
    mirror.updateProjectionMatrix();
    for (const [i, shadow] of shadows.entries()) {
      pending[i] = shadow.needsUpdate;
      shadow.needsUpdate = false;
    }
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(original);
    renderer.setRenderTarget(screen);
    renderer.setClearColor(0, 0);
    try {
      renderer.render(scene, mirror);
    } finally {
      for (const [i, shadow] of shadows.entries()) shadow.needsUpdate = pending[i]!;
      renderer.setClearColor(original, alpha);
    }
    dirty = false;
    return true;
  }
  return {
    render,
    frame,
    projection,
    invalidate() {
      dirty = true;
    },
    resize(w: number, h: number, fraction: number) {
      dirty = true;
      const k = Math.min(fraction, cap / Math.max(w, h));
      screen.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    },
  };
}

// A turn about a fixed eye maps each screen corner into the original
// mirror. Reserve a border around those corners for the roughness filter.
function coversView(m: THREE.Matrix3, corner: THREE.Vector3) {
  for (let i = 0; i < 4; i++) {
    const { x, y, z } = corner.set(i & 1, i >> 1, 1).applyMatrix3(m);
    if (z <= 0 || Math.min(x, y, z - x, z - y) < 0.03 * z) return false;
  }
  return true;
}

export function galleryReflection(ctx: ThreeWebGPUContext, mineral: THREE.Texture) {
  const terraces = wings.map((wing) =>
    axisPoint(wing.sign * (wingEdge + upperLength * 0.5), wingCenter(wing), galleryY),
  );
  const stock = texture(mineral);
  const { camera } = ctx;
  const mirror = planeReflection(ctx, galleryY, 2, 992);
  const { frame } = mirror;
  const amount = uniform(0);
  function render(toWorld: THREE.Matrix3) {
    const { x, y, z } = camera.position;
    amount.value = 0;
    if (y <= galleryY || y > galleryY + 61 || Math.hypot(x, z) > 725) return;
    const { along, across } = galleryLocal(x, z);
    let gap = Math.max(
      -across,
      across - galleryDepth,
      arcadeStart - along,
      along - arcadeStart - bayLength * (arcadeBays - 1),
      0,
    );
    for (const terrace of terraces)
      gap = Math.min(gap, Math.max(0, Math.hypot(x - terrace[0], z - terrace[2]) - sideCourtHalf));
    if (gap >= 72) return;
    amount.value =
      (1 - THREE.MathUtils.smoothstep(gap, 24, 72)) *
      (1 - THREE.MathUtils.smoothstep(y - galleryY, 25, 61));

    mirror.render(toWorld);
  }
  return {
    render,
    invalidate: mirror.invalidate,
    resize(w: number, h: number) {
      mirror.resize(w, h, 0.516);
    },
    apply(eye: THREE.Node, ray: THREE.Node, distance: THREE.Node, color: THREE.Node) {
      return polish(
        eye,
        ray,
        distance,
        mirror.projection,
        amount,
        frame,
        sampler(frame),
        stock,
        sampler(stock),
        color,
      ) as THREE.Node<'vec3'>;
    },
  };
}

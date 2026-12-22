import type { LoadedGLB } from '@engine/three/asset-loader';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import type * as THREE from 'three/webgpu';
import type { CloudFields } from './cloud-field';
import { cranes } from './cranes';
import { kun } from './kun';
import type { Options } from './options';
import { passageClock } from './passage';

function sculpt(asset: LoadedGLB, name: string) {
  const mesh = asset.getNode<THREE.Mesh>(name);
  if (!mesh?.isMesh || !mesh.geometry.hasAttribute('color'))
    throw new Error('Missing flight data for ' + name);
  return mesh;
}

export function migration(
  ctx: ThreeWebGPUContext,
  fields: CloudFields,
  depth: THREE.DepthTexture,
  layer: THREE.Scene,
  asset: LoadedGLB,
) {
  const clock = passageClock();
  const model = sculpt(asset, 'Kun');
  const skin = (model.material as THREE.MeshStandardMaterial).map;
  if (!skin) throw new Error('Missing whale skin');
  const giant = kun(ctx, layer, model.geometry, skin, fields, depth);
  const birds = cranes(ctx, sculpt(asset, 'Crane').geometry, fields.sun);
  return {
    visit(view: number | null, time: number) {
      clock.visit(view, time);
      birds.visit(view, time);
    },
    reset() {
      clock.reset();
      birds.reset();
    },
    update(seconds: number, weather: number, { cloudHeight, nebula, translucency }: Options) {
      birds.update(seconds);
      giant.update(clock.time(seconds), cloudHeight, weather, nebula, translucency);
    },
    state: () => ({
      cranes: birds.count(),
      kun: giant.whale.visible ? giant.whale.position.toArray() : null,
    }),
  };
}

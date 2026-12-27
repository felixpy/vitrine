import { attribute, positionGeometry, screenCoordinate, texture, uniform } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { ArtworkContext } from '../stage';
import { visiblePigments } from './visibility';
import type { Pigments } from './pigment';
import { develop, gaussianMaterial, type SplatMaterial } from './material';

function createUniforms(batch: Pigments) {
  // Keep pitch as a uniform. Folding the half-texel offset into the projection
  // changes rounding at fine brush edges on Metal.
  const frame = uniform(new THREE.Vector4(batch.width, batch.height, 1, 0));
  const lens = uniform(new THREE.Vector4(0, 0, 1, 0));
  const scope = uniform(new THREE.Vector4(0, 0, 0, 1));
  const turn = uniform(new THREE.Vector2());
  const impacts = uniform(new THREE.Matrix4().multiplyScalar(0));

  return { frame, lens, scope, turn, impacts };
}

type Exposure = {
  project: (data: THREE.Node<'uvec4'>, corner: THREE.Node<'vec2'>) => THREE.Node<'mat4'>;
  material?: SplatMaterial;
  prepare?: (time: number, view: number) => void;
};

/** The painting supplies the deformation and optional foreground. The rest of the optical path is shared. */
export function exposePigments(
  ctx: ArtworkContext,
  batch: Pigments,
  padding: number,
  setup: (uniforms: ReturnType<typeof createUniforms>) => Exposure,
) {
  const { renderer, scene, camera, disposables } = ctx;
  const uniforms = createUniforms(batch);
  const { frame, lens, scope, turn, impacts } = uniforms;
  const { project, prepare, material: makeMaterial = gaussianMaterial } = setup(uniforms);
  const material = makeMaterial(
    () => project(attribute('pigment', 'uvec4'), positionGeometry.xy),
    scope.z,
    turn.x,
  );
  const visibility = visiblePigments(batch, padding);
  const glass = new THREE.Mesh(visibility.full, material);
  disposables.add(() => {
    scene.remove(glass);
    visibility.dispose();
    material.dispose();
  });
  glass.frustumCulled = false;
  scene.add(glass);

  const plate = disposables.track(
    new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }),
  );
  const finish = disposables.track(new THREE.NodeMaterial());
  finish.fragmentNode = develop(texture(plate.texture), screenCoordinate.xy, turn.x, lens.z);
  finish.depthWrite = finish.depthTest = false;
  const print = new THREE.QuadMesh(finish);
  const lastLens = new THREE.Vector4(),
    lastScope = new THREE.Vector4(),
    lastTurn = new THREE.Vector2();
  let lastTime = -1;
  ctx.setTelemetryExtra({ entities: batch.count, entityLabel: 'splats' });
  const size = new THREE.Vector2();
  const originalColor = renderer.getClearColor(new THREE.Color());
  const originalAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  disposables.add(() => {
    renderer.setClearColor(originalColor, originalAlpha);
  });
  function expose() {
    renderer.getDrawingBufferSize(size);
    scope.value.w = 1024 / size.x;
    // A paused painting can still be panned, inspected and captured. Keep the
    // last exposure until a pose or a pixel actually changes.
    const time = scope.value.z === 1 && turn.value.x === 0 ? 0 : frame.value.w;
    if (
      lastTime !== time ||
      !lens.value.equals(lastLens) ||
      !scope.value.equals(lastScope) ||
      !turn.value.equals(lastTurn) ||
      plate.height !== size.y ||
      plate.width !== size.x
    ) {
      glass.geometry = visibility.select(scope.value.x, scope.value.y, lens.value.z, turn.value.x);
      prepare?.(time, scope.value.z);
      plate.setSize(size.x, size.y);
      const previousTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(plate);
      try {
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(previousTarget);
      }
      lastTime = time;
      lastLens.copy(lens.value);
      lastScope.copy(scope.value);
      lastTurn.copy(turn.value);
    }
    print.render(renderer);
  }
  return {
    expose,
    submitted: () => glass.geometry.instanceCount,
    frame: frame.value,
    lens: lens.value,
    scope: scope.value,
    turn: turn.value,
    impacts: impacts.value,
  };
}

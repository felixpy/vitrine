import type { Stonework } from './workshop';
import { type Part, levelsFor } from './parts';
import { placeCapital, type Site } from './sites';
import { litPart, type readShade } from './shade';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import type { Point, Hall } from './layout';

export function buildCapital(
  ctx: ThreeWebGPUContext,
  finish: THREE.Material,
  far: THREE.Material,
  tables: ReturnType<typeof readShade>,
  create: Stonework = (name, level) => litPart(name, level, tables),
  plan?: Hall[],
) {
  const { scene, camera, disposables } = ctx;
  const viewProjection = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const batches: (() => number)[] = [];

  // Keep each LOD in one instanced draw and upload only changed rows.
  function batch(name: Part, sites: Site[], near: number, mid: number, limit: number) {
    const reflectsInCanal = [
      'courtGate',
      'cornerTower',
      'cloister',
      'arcade',
      'curve',
      'stoneBridge',
      'riverGate',
      'sideStairs',
      'covered',
      'galleryGate',
      'crossing',
    ].includes(name);
    const levels = levelsFor(name).map((l) => {
      const lit = l !== 0 || reflectsInCanal;
      const g = create(name, l);
      const mesh = disposables.track(new THREE.InstancedMesh(g, lit ? finish : far, sites.length));
      mesh.name = name + '-' + l;
      if (
        l > 0 &&
        (name === 'arcade' || name === 'curve' || name === 'standard' || name === 'galleryGate')
      )
        mesh.layers.enable(2);
      if (reflectsInCanal) mesh.layers.enable(3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = l === 2;
      mesh.receiveShadow = lit;
      scene.add(mesh);
      return { mesh, previous: [] as Site[], count: 0, dirty: false, casts: false };
    });
    const shape = levels.at(-1)!.mesh.geometry;
    shape.computeBoundingBox();
    const boxes = sites.map((site) =>
      shape.boundingBox!.clone().applyMatrix4(site.matrix).expandByScalar(0.29),
    );
    batches.push(() => {
      for (const level of levels) {
        level.count = 0;
        level.dirty = false;
        level.casts = false;
      }
      for (const [i, entry] of sites.entries()) {
        if (!frustum.intersectsSphere(entry.sphere) || !frustum.intersectsBox(boxes[i]!)) continue;
        const dist = camera.position.distanceTo(entry.center);
        if (dist > limit + entry.span) continue;
        const ratio = dist / entry.span;
        entry.level = levels.length === 3 && ratio < near ? 2 : ratio < mid ? 1 : 0;
        const level = levels[entry.level]!;
        if (entry.level === 2 && dist < 124 + entry.span * 0.784) level.casts = true;
        const index = level.count++;
        if (level.previous[index] !== entry) {
          level.dirty = true;
          level.previous[index] = entry;
          level.mesh.setMatrixAt(index, entry.matrix);
        }
      }
      let total = 0;
      for (const level of levels) {
        level.mesh.visible = level.count > 0;
        level.mesh.castShadow = level.casts;
        level.mesh.count = level.count;
        if (level.dirty) level.mesh.instanceMatrix.needsUpdate = true;
        total += level.count;
      }
      return total;
    });
  }
  function fixed(name: Part, point: Point, yaw: number) {
    const geometry = create(name, 2);
    const mesh = new THREE.Mesh(geometry, finish);
    mesh.position.set(...point);
    mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.updateMatrixWorld(true);
    mesh.name = name + '-2';
    if (name === 'entry' || name === 'forecourt') mesh.layers.enable(3);
    if (name === 'forecourt') mesh.layers.enable(2);
    mesh.matrixAutoUpdate = false;
    batches.push(() => {
      mesh.visible = mesh.position.distanceTo(camera.position) < 8000;
      return mesh.visible && frustum.intersectsObject(mesh) ? 1 : 0;
    });
    scene.add(mesh);
  }
  const halls = placeCapital(batch, fixed, plan);
  let visible = 0;
  const previous = new THREE.Matrix4();
  function update() {
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (previous.equals(viewProjection)) return;
    previous.copy(viewProjection);
    frustum.setFromProjectionMatrix(
      viewProjection,
      THREE.WebGPUCoordinateSystem,
      camera.reversedDepth,
    );
    visible = 0;
    for (const refresh of batches) visible += refresh();
  }
  return { update, halls, count: () => visible };
}

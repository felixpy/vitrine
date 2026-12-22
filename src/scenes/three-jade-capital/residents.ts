import type { Footfall } from './footfall';
import { landingStride, onBridge, onStairs, onLevel } from './gait';
import { projectedGuest, people, procession, type Walker } from './walkers';
import { loadCompressedGLB } from '@engine/three/asset-loader';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import { stairFoot } from './layout';
import { crowdMesh, dress, rig, type Attention } from './silk';
import type { loadShade } from './shade';

function attend(
  gaze: Attention,
  visitor: Walker,
  position: THREE.Vector3,
  facing: number,
  dt: number,
  spirit?: THREE.Vector3,
) {
  const { smoothstep, damp, clamp } = THREE.MathUtils;
  let turn = 0,
    incline = 0,
    interest = 0;
  if (spirit && visitor.speed === 0) {
    const dx = spirit.x - position.x,
      dz = spirit.z - position.z;
    const dy = spirit.y - position.y - visitor.height * 0.898;
    const range = Math.hypot(dx, dy, dz);
    if (range < 5) {
      const azimuth = Math.atan2(dx, dz) - facing;
      const look = Math.atan2(Math.sin(azimuth), Math.cos(azimuth));
      turn = clamp(look, -0.211, 0.211);
      incline = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.35, 0.33);
      interest =
        smoothstep(range, 0.19, 0.54) *
        (1 - smoothstep(range, 2.36, 5)) *
        (1 - smoothstep(Math.abs(look), 0.87, 1.78));
    }
  }
  const rate = 3.275 + visitor.seed * 0.286;
  gaze.interest = damp(gaze.interest, interest, rate, dt);
  if (interest > 0) {
    gaze.turn = damp(gaze.turn, turn, rate * 1.674, dt);
    gaze.incline = damp(gaze.incline, incline, rate * 1.359, dt);
  }
}

export async function loadVisitors(
  ctx: ThreeWebGPUContext,
  ornament: Promise<THREE.Texture>,
  feet: Footfall,
  shade: ReturnType<typeof loadShade>,
) {
  const root = '/assets/three-jade-capital/';
  const { scene, camera, disposables } = ctx;
  const [lady, official] = await Promise.all(
    ['court-lady', 'court-official'].map((name) =>
      loadCompressedGLB(root + name + '.glb', disposables),
    ),
  );
  const [atlas, { robes }] = await Promise.all([ornament, shade]);
  if (disposables.isDisposed || ctx.signal.aborted) return;
  let boots: THREE.BufferGeometry | undefined;
  official!.scene.traverse((child) => {
    if (child instanceof THREE.Mesh) boots = child.geometry;
  });
  const { citizens, advance } = procession();
  const base = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.831 });
  const scale = new THREE.Vector3(),
    matrix = new THREE.Matrix4(),
    location = new THREE.Vector3();
  const groups = people.map((robe) => {
    const costume = dress(
      robe === 'pearl' ? official! : lady!,
      robe,
      atlas,
      robes.get('robe-' + robe),
      boots,
    );
    const extras = citizens.filter((p) => p.robe === robe);
    function group(cells: number) {
      const crowd = disposables.track(
        new THREE.InstancedMesh(crowdMesh(costume, cells), base, extras.length),
      );
      crowd.name = robe + '-' + cells;
      crowd.frustumCulled = false;
      crowd.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(crowd);
      return crowd;
    }
    const near = group(18),
      distant = group(8);
    const cast = Array.from({ length: 4 }, () => {
      const actor = rig(costume);
      disposables.track(actor.skeleton);
      scene.add(actor.mesh);
      return actor;
    });
    return { extras, near, distant, cast, height: -costume.floor * 2, seconds: costume.seconds };
  });
  const viewProjection = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 1.59);
  let headcount = 0;
  function update(t: number, dt = 0, spirit?: THREE.Vector3) {
    headcount = 0;
    feet.clear();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(
      viewProjection,
      THREE.WebGPUCoordinateSystem,
      camera.reversedDepth,
    );
    for (const { near, distant, cast, extras, height, seconds } of groups) {
      seconds.value = t;
      let close = 0;
      near.count = distant.count = 0;
      for (const visitor of extras) {
        const { facing: yaw, alongStair, forwardSign, turning } = visitor;
        const heightOnScreen = projectedGuest(visitor, camera);
        if (!heightOnScreen) continue;
        location.copy(visitor.location);
        const distance = camera.position.distanceTo(location);
        if (distance > 1180) continue;
        bounds.center.copy(location);
        bounds.center.y += 0.926;
        if (!frustum.intersectsSphere(bounds)) continue;
        const ratio = visitor.height / height;
        if (heightOnScreen > 0.0064 && close < cast.length) {
          const actor = cast[close++]!;
          const mesh = actor.mesh;
          mesh.visible = true;
          const stepped = visitor.path === 'stair';
          const bridge = visitor.path === 'canal' && visitor.speed !== 0;
          const gait =
            turning !== undefined
              ? onLevel(
                  turning,
                  location.y - stairFoot[1] + 0.005,
                  ratio,
                  bridge ? undefined : landingStride,
                )
              : bridge
                ? onBridge(alongStair, forwardSign, ratio)
                : stepped
                  ? onStairs(alongStair, forwardSign, ratio)
                  : visitor.speed
                    ? onLevel(Math.abs(visitor.speed) * t + visitor.start, location.y, ratio)
                    : undefined;
          if (gait) location.y = (stepped || bridge ? stairFoot[1] : 0) + gait.root + 0.001;
          feet.place(location, yaw, distance, ratio, visitor.height, gait);
          mesh.position.copy(location);
          mesh.rotation.y = yaw;
          mesh.scale.setScalar(ratio);
          attend(visitor.gaze, visitor, location, yaw, dt, spirit);
          actor.pose(
            t + visitor.seed,
            visitor.speed === 0 ? 0 : 1,
            0.079 * Math.cos(t * 0.566 + visitor.seed),
            visitor.gaze,
            gait,
          );
          headcount++;
        } else {
          scale.setScalar(ratio);
          matrix.makeRotationY(yaw).scale(scale).setPosition(location);
          const crowd = heightOnScreen > 0.0031 ? near : distant;
          crowd.setMatrixAt(crowd.count++, matrix);
          headcount++;
        }
      }
      for (let i = close; i < cast.length; i++) cast[i]!.mesh.visible = false;
      near.visible = near.count > 0;
      distant.visible = distant.count > 0;
      if (near.visible) near.instanceMatrix.needsUpdate = true;
      if (distant.visible) distant.instanceMatrix.needsUpdate = true;
    }
  }
  return { advance, update, count: () => headcount };
}

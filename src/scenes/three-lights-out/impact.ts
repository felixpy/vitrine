import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import { pulse, smooth, type Bedtime } from './clock';
import { milestone, tiers, type Combo } from './combo';
import { crownAtHundred } from './crown';
import { createCounter } from './counter';

const { sin, cos, PI } = Math;
const turn = 2 * PI;

export function starGeometry(r = 1) {
  const star = new THREE.Shape();
  const vertices = Array.from({ length: 10 }, (_, i) => {
    const a = (i * PI) / 5;
    const length = i % 2 === 0 ? 0.974 : 0.472;
    return new THREE.Vector2(sin(a) * length, cos(a) * length);
  });
  for (const [i, point] of vertices.entries()) {
    const entry = point.clone().lerp(vertices[(i + 9) % 10]!, 0.14);
    const exit = point.clone().lerp(vertices[(i + 1) % 10]!, 0.14);
    if (!i) star.moveTo(entry.x, entry.y);
    else star.lineTo(entry.x, entry.y);
    star.quadraticCurveTo(point.x, point.y, exit.x, exit.y);
  }
  star.closePath();
  return new THREE.ExtrudeGeometry(star, {
    depth: 0.16,
    bevelThickness: 0.09,
    bevelSize: 0.069,
    bevelSegments: 3,
    curveSegments: 4,
  })
    .translate(0, 0, -0.08)
    .scale(r, r, r);
}

export function prepareEffect(mesh: THREE.Mesh) {
  // Let WebGPU build the pipeline with zero instances before the first hit.
  mesh.frustumCulled = false;
  mesh.count = 0;
  let prepared = false;
  mesh.onAfterRender = () => {
    prepared = true;
  };
  return (count: number) => {
    mesh.count = count;
    mesh.visible = count > 0 || !prepared;
  };
}

function pool(ctx: ThreeWebGPUContext, geometry: THREE.BufferGeometry, material: THREE.Material) {
  const mesh = new THREE.InstancedMesh(geometry, material, 48);
  const color = new THREE.Color();
  mesh.setColorAt(0, color);
  const setCount = prepareEffect(mesh);
  ctx.scene.add(mesh);
  ctx.disposables.add(() => mesh.dispose());
  let count = 0;
  return {
    add(pose: THREE.Object3D, tint: number) {
      pose.updateMatrix();
      mesh.setColorAt(count, color.set(tint));
      mesh.setMatrixAt(count++, pose.matrix);
    },
    commit() {
      setCount(count);
      if (count) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      count = 0;
    },
  };
}

export function createImpact(ctx: ThreeWebGPUContext, face: THREE.Group) {
  const counter = createCounter(ctx);
  const crown = crownAtHundred(face);
  const { camera } = ctx;
  const glove = ctx.scene.getObjectByName('Glove')!;
  const burst = pool(
    ctx,
    new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 2, 1.7) }),
  );
  const stars = pool(
    ctx,
    starGeometry(),
    new THREE.MeshStandardMaterial({
      roughness: 0.241,
      metalness: 0.24,
      emissive: 0xfa8721,
      emissiveIntensity: 0.41,
    }),
  );
  const hit = new THREE.Vector3();
  const here = new THREE.Vector3();
  const pose = new THREE.Object3D();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let last = -Infinity;
  let owner: Combo | undefined;

  function streaks(time: number, n: number) {
    const prominent = milestone(n);
    const size = (prominent ? 1.24 : 1) * (n >= tiers.orbit ? 1.14 : 1);
    const color =
      n >= tiers.crown
        ? 0x70fffc
        : n >= tiers.fiveStars
          ? 0xeca3ff
          : n >= tiers.dizzy
            ? 0xff8879
            : n >= tiers.orbit
              ? 0xff8d2c
              : 0xffca4b;
    const t = time / 0.182;
    const total = prominent ? 15 : n >= tiers.orbit ? 10 : 7;
    if (t <= 1) {
      const s = 1 - (1 - t) ** 2;
      for (let i = 0; i < total; i++) {
        const a = (i * turn) / total + n * 0.68 + 0.116 * sin(i * 4.3);
        const span = pulse(-0.19, 0.3, 1.02, t) * size * (i % 2 ? 0.75 : 1);
        const d = (0.049 + 0.125 * s) * size * (0.89 + 0.09 * sin(i * 3.8));
        pose.position
          .set(d * cos(a), d * sin(a), 0.057 + 0.024 * s)
          .applyQuaternion(camera.quaternion)
          .add(hit);
        pose.quaternion.copy(camera.quaternion);
        pose.rotateZ(a);
        pose.scale.set(0.057 * span, 0.009 * span, 0.009 * span);
        burst.add(pose, i % 3 ? color : 0xffefb7);
      }
    }

    const pieces = prominent ? 8 : n >= tiers.orbit ? 4 : n >= 2 ? 2 : 0;
    for (let i = 0; i < pieces; i++) {
      const age = (time - 0.025) / (0.35 + 0.051 * sin(i * 2.7));
      if (age <= 0 || age >= 1) continue;
      const a = 0.37 + (turn * i) / pieces + 0.337 * sin(n * 1.83 + i * 0.6);
      const distance = (0.108 + 0.131 * age) * size;
      pose.position
        .set(
          distance * cos(a),
          distance * sin(a) + 0.363 * age - 0.427 * age * age,
          0.079 + 0.094 * age,
        )
        .applyQuaternion(camera.quaternion)
        .add(hit);
      pose.quaternion.copy(camera.quaternion);
      pose.rotateY(0.71 * sin(age * 6 + i));
      pose.rotateZ(a + age * (i % 2 ? -3.1 : 3.5));
      pose.scale.setScalar(
        (i % 2 ? 0.018 : 0.025) * size * smooth(0, 0.123, age) * (1 - smooth(0.48, 1, age)),
      );
      stars.add(pose, i % 2 ? color : 0xffdc47);
    }
  }

  function halo(clock: Bedtime, combo: Combo) {
    const count = combo.count || combo.result;
    const age = clock.elapsed - combo.lastCelebration;
    if (age > 1.8) return;
    const t = reduced.matches ? 0.46 : age;
    const strength = smooth(0, 0.12, t) * (1 - smooth(1.11, 1.8, t));
    const total = count >= tiers.fiveStars ? 5 : 3;
    for (let i = 0; i < total; i++) {
      const a = (turn * i) / total + 4.98 * t;
      here.set(0.228 * cos(a), 0.801 + 0.025 * sin(2 * a + 0.35), 0.144 * sin(a));
      pose.position.copy(face.localToWorld(here));
      pose.quaternion.copy(camera.quaternion);
      pose.rotateY(0.51 * cos(3 * a));
      pose.rotateZ(0.73 * sin(a * 2.6));
      pose.scale.setScalar(strength * (0.029 + 0.006 * sin(a)));
      stars.add(pose, 0xffcc27);
      if (reduced.matches) continue;
      for (let j = 1; j <= 5; j++) {
        const b = a - 0.119 * j;
        here.set(0.228 * cos(b), 0.801 + 0.025 * sin(2 * b + 0.35), 0.144 * sin(b));
        pose.position.copy(face.localToWorld(here));
        pose.scale.setScalar(strength * (6 - j) * 0.00099);
        burst.add(pose, 0xffd573);
      }
    }
  }
  return (clock: Bedtime, combo: Combo) => {
    counter(clock, combo);
    const hundred = (combo.count || combo.result) >= tiers.crown;
    crown(hundred ? clock.elapsed - combo.lastCelebration : -1, reduced.matches);
    if (!reduced.matches) {
      const age = clock.elapsed - combo.lastHit;
      if (age >= 0 && age <= 0.45) {
        if (last !== combo.lastHit || owner !== combo) {
          glove.localToWorld(hit.set(-0.248, 0.009, 0.021));
          last = combo.lastHit;
          owner = combo;
        }
        streaks(age, combo.count || combo.result);
      }
    }
    halo(clock, combo);
    burst.commit();
    stars.commit();
  };
}

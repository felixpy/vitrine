import type { DisposableBag } from '@engine/core/disposable';
import {
  atan,
  clamp,
  exp,
  float,
  length,
  max,
  mix,
  mx_fractal_noise_float,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { randomRange } from '../config/math-utils';

const SCORCH_POOL = 12;

interface ArmorScorch {
  active: boolean;
  age: number;
  maxLife: number;
  coolDuration: number;
  heavy: boolean;
  mesh: THREE.Mesh;
  uHeat: THREE.UniformNode<'float'>;
  uScarAlpha: THREE.UniformNode<'float'>;
  uSeed: THREE.UniformNode<'float'>;
}

export interface ArmorScorchHandle {
  spawnArmorScorch: (
    onTurret: boolean,
    localPos: THREE.Vector3,
    localNormal: THREE.Vector3,
    heavy: boolean,
    visible: boolean,
    localIncomingDir?: THREE.Vector3,
  ) => void;
  hideAll: () => void;
  update: (dt: number, showTracers: boolean) => void;
}

export function createArmorScorchSystem(
  turretPivot: THREE.Group,
  hullSuspGroup: THREE.Group,
  disposables: DisposableBag,
): ArmorScorchHandle {
  const scorchGeo = disposables.track(new THREE.PlaneGeometry(0.28, 0.28));
  const scorches: ArmorScorch[] = [];

  for (let i = 0; i < SCORCH_POOL; i++) {
    const uHeat = uniform(0.0);
    const uScarAlpha = uniform(0.0);
    const uSeed = uniform(i * 3.17 + 0.7);
    const mat = disposables.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        blending: THREE.NormalBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        side: THREE.FrontSide,
      }),
    );
    const sp = uv().sub(0.5).mul(2.0);
    const r = length(sp);
    const ang = atan(sp.y, sp.x);
    const nEdge = mx_fractal_noise_float(
      vec3(sp.x.mul(4.6).add(uSeed), sp.y.mul(4.6).sub(uSeed), uSeed),
      3,
      2.15,
      0.54,
    )
      .mul(0.5)
      .add(0.5);
    const rayStreak = sin(ang.mul(8.0).add(uSeed.mul(2.1)))
      .mul(0.5)
      .add(0.5)
      .mul(sin(ang.mul(15.0).sub(uSeed)).mul(0.5).add(0.5));

    const gougeDist = length(vec2(sp.x.mul(0.64), sp.y.mul(1.52))).add(nEdge.sub(0.5).mul(0.18));
    const craterPit = smoothstep(float(0.06), float(0.32), gougeDist).oneMinus();
    const steelRim = smoothstep(float(0.24), float(0.42), gougeDist)
      .oneMinus()
      .mul(smoothstep(float(0.14), float(0.26), gougeDist))
      .mul(smoothstep(float(0.42), float(0.76), nEdge));
    const sootRadius = r.add(nEdge.sub(0.5).mul(0.38)).sub(rayStreak.mul(0.18));
    const sootHalo = smoothstep(float(0.12), float(0.92), sootRadius)
      .oneMinus()
      .mul(smoothstep(float(0.72), float(0.98), r).oneMinus());

    const moltenCore = exp(gougeDist.mul(gougeDist).mul(-12.0));
    const moltenCol = mix(vec3(3.2, 0.54, 0.05), vec3(8.0, 4.1, 1.05), moltenCore).mul(uHeat);

    const charCol = mix(vec3(0.012, 0.013, 0.015), vec3(0.004, 0.004, 0.005), craterPit);
    const scrapedSteel = vec3(0.115, 0.125, 0.14);
    const coolScarCol = mix(charCol, scrapedSteel, steelRim.mul(0.48));

    mat.colorNode = coolScarCol.add(moltenCol);
    const scarMask = clamp(
      sootHalo.mul(0.74).add(craterPit.mul(0.94)).add(steelRim.mul(0.24)),
      float(0.0),
      float(0.94),
    );
    const heatMask = clamp(moltenCore.mul(uHeat).mul(0.9), float(0.0), float(0.95));
    mat.opacityNode = clamp(max(scarMask.mul(uScarAlpha), heatMask), float(0.0), float(0.95));

    const mesh = new THREE.Mesh(scorchGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    turretPivot.add(mesh);
    scorches.push({
      active: false,
      age: 0,
      maxLife: 8.5,
      coolDuration: 1.6,
      heavy: false,
      mesh,
      uHeat,
      uScarAlpha,
      uSeed,
    });
  }

  let scorchCursor = 0;
  const scorchTmpNorm = new THREE.Vector3();
  const scorchTmpQuat = new THREE.Quaternion();
  const scorchTmpRoll = new THREE.Quaternion();
  const scorchTmpTan = new THREE.Vector3();
  const scorchTmpLocalX = new THREE.Vector3();
  const scorchTmpLocalY = new THREE.Vector3();
  const scorchZAxis = new THREE.Vector3(0, 0, 1);

  const spawnArmorScorch = (
    onTurret: boolean,
    localPos: THREE.Vector3,
    localNormal: THREE.Vector3,
    heavy: boolean,
    visible: boolean,
    localIncomingDir?: THREE.Vector3,
  ) => {
    const sc = scorches[scorchCursor % SCORCH_POOL];
    if (!sc) return;
    scorchCursor += 1;
    const parentObj = onTurret ? turretPivot : hullSuspGroup;
    if (sc.mesh.parent !== parentObj) {
      parentObj.add(sc.mesh);
    }
    sc.active = true;
    sc.heavy = heavy;
    sc.age = 0;
    sc.coolDuration = heavy ? 2.3 : 1.55;
    sc.maxLife = heavy ? 10.2 : 8.4;
    sc.uHeat.value = heavy ? 1.2 : 0.92;
    sc.uScarAlpha.value = 1.0;
    sc.uSeed.value = Math.random() * 24.0 + 0.5;
    sc.mesh.visible = visible;

    scorchTmpNorm.copy(localNormal).normalize();
    sc.mesh.position.copy(localPos).addScaledVector(scorchTmpNorm, 0.008);
    // Align decal plane flush with exact parent-local armor normal.
    scorchTmpQuat.setFromUnitVectors(scorchZAxis, scorchTmpNorm);
    let rollAngle = Math.random() * Math.PI * 2;
    if (localIncomingDir) {
      scorchTmpTan
        .copy(localIncomingDir)
        .addScaledVector(scorchTmpNorm, -localIncomingDir.dot(scorchTmpNorm));
      if (scorchTmpTan.lengthSq() > 1e-4) {
        scorchTmpTan.normalize();
        scorchTmpLocalX.set(1, 0, 0).applyQuaternion(scorchTmpQuat);
        scorchTmpLocalY.set(0, 1, 0).applyQuaternion(scorchTmpQuat);
        rollAngle = Math.atan2(
          scorchTmpTan.dot(scorchTmpLocalY),
          scorchTmpTan.dot(scorchTmpLocalX),
        );
      }
    }
    scorchTmpRoll.setFromAxisAngle(scorchZAxis, rollAngle);
    sc.mesh.quaternion.copy(scorchTmpQuat).multiply(scorchTmpRoll);
    const sz = heavy ? randomRange(1.28, 1.52) : randomRange(0.72, 0.94);
    sc.mesh.scale.set(sz * 1.15, sz * 0.88, 1);
  };

  const hideAll = () => {
    for (const sc of scorches) sc.mesh.visible = false;
  };

  const update = (dt: number, showTracers: boolean) => {
    for (const sc of scorches) {
      if (!sc.active) continue;
      sc.age += dt;
      if (sc.age >= sc.maxLife) {
        sc.active = false;
        sc.mesh.visible = false;
        sc.uHeat.value = 0;
        sc.uScarAlpha.value = 0;
        continue;
      }
      const heatT = Math.max(0, 1 - sc.age / sc.coolDuration);
      sc.uHeat.value = (sc.heavy ? 1.25 : 0.92) * heatT * heatT;
      const fadeStart = sc.maxLife * 0.68;
      const scarAlpha =
        sc.age < fadeStart ? 1.0 : Math.max(0, 1 - (sc.age - fadeStart) / (sc.maxLife - fadeStart));
      sc.uScarAlpha.value = scarAlpha * scarAlpha * (3 - 2 * scarAlpha);
      sc.mesh.visible = showTracers;
    }
  };

  return { spawnArmorScorch, hideAll, update };
}

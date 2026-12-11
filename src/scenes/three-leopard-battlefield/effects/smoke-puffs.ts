import type { DisposableBag } from '@engine/core/disposable';
import {
  clamp,
  float,
  length,
  mix,
  mx_fractal_noise_float,
  pow,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { sampleStreetHeight } from '../battlefield/terrain-geometry';
import { randomRange } from '../config/math-utils';
import type { SceneSharedUniforms } from '../types';

const SMOKE_PUFF_COUNT = 104;

interface MuzzleSmokePuff {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
  growRate: number;
  riseRate: number;
  peakOpacity: number;
  initWarmth: number;
  coolRate: number;
  sprite: THREE.Sprite;
  uOpacity: THREE.UniformNode<'float'>;
  uWarmth: THREE.UniformNode<'float'>;
  uDustMix: THREE.UniformNode<'float'>;
}

export interface SmokePuffsHandle {
  spawnTankShockDust: (
    tankPos: THREE.Vector3,
    awayX: number,
    awayZ: number,
    invD: number,
    showSmoke: boolean,
  ) => void;
  spawnArtilleryPlumes: (impactPos: THREE.Vector3, showSmoke: boolean) => void;
  spawnMuzzleSmokePlumes: (
    muzzlePos: THREE.Vector3,
    muzzleDir: THREE.Vector3,
    shockX: number,
    shockY: number,
    shockZ: number,
    showSmoke: boolean,
  ) => void;
  hideAll: () => void;
  update: (dt: number, blastWind: number, showSmoke: boolean) => void;
}

export function createSmokePuffsSystem(
  scene: THREE.Scene,
  uniforms: SceneSharedUniforms,
  disposables: DisposableBag,
): SmokePuffsHandle {
  const { uTime } = uniforms;
  const smokePuffs: MuzzleSmokePuff[] = [];

  for (let i = 0; i < SMOKE_PUFF_COUNT; i++) {
    const uOp = uniform(0.0);
    const uWarm = uniform(0.0);
    const uDust = uniform(0.0);
    const smMat = disposables.track(
      new THREE.SpriteNodeMaterial({
        transparent: true,
        depthWrite: false,
      }),
    );
    const spUv = uv();
    const seedF = float(i * 1.73 + 0.37);
    const warpX = mx_fractal_noise_float(
      vec3(spUv.x.mul(3.4).add(seedF), spUv.y.mul(3.4), uTime.mul(1.25).add(seedF)),
      3,
      2.15,
      0.55,
    );
    const warpY = mx_fractal_noise_float(
      vec3(spUv.x.mul(3.4), spUv.y.mul(3.4).sub(seedF), uTime.mul(1.15).sub(seedF)),
      3,
      2.15,
      0.55,
    );
    const pCentered = spUv.sub(0.5).mul(2.0).add(vec2(warpX, warpY).mul(0.36));
    const dWarp = length(pCentered);
    const billow = mx_fractal_noise_float(
      vec3(
        spUv.x.mul(5.8).add(warpX.mul(1.2)),
        spUv.y.mul(5.8).add(warpY.mul(1.2)),
        uTime.mul(1.6).add(seedF),
      ),
      3,
      2.1,
      0.55,
    )
      .mul(0.5)
      .add(0.5);

    const raggedEdge = smoothstep(
      float(0.18),
      float(1.04),
      dWarp.add(billow.sub(0.5).mul(0.46)),
    ).oneMinus();
    const density = clamp(
      pow(raggedEdge, float(1.25)).mul(billow.mul(0.65).add(0.55)),
      float(0),
      float(1),
    );

    const coreMask = smoothstep(float(0.14), float(0.78), dWarp)
      .oneMinus()
      .mul(billow.mul(0.55).add(0.55));
    const localHeat = clamp(uWarm.mul(coreMask.mul(1.28).add(0.12)), float(0), float(1));

    const sootCol = mix(vec3(0.055, 0.058, 0.066), vec3(0.14, 0.145, 0.16), billow);
    const dustCol = mix(vec3(0.24, 0.22, 0.19), vec3(0.46, 0.41, 0.35), billow);
    const baseCloud = mix(sootCol, dustCol, uDust);

    const deepFlame = vec3(3.4, 0.72, 0.08);
    const brightFire = vec3(6.8, 2.95, 0.55);
    const whiteCore = vec3(10.2, 7.2, 2.8);

    const fireCol = mix(
      mix(baseCloud, deepFlame, smoothstep(float(0.14), float(0.48), localHeat)),
      mix(brightFire, whiteCore, smoothstep(float(0.74), float(0.98), localHeat)),
      smoothstep(float(0.44), float(0.84), localHeat),
    );
    smMat.colorNode = fireCol;
    smMat.opacityNode = clamp(density.mul(uOp), float(0), float(0.96));

    const sp = new THREE.Sprite(smMat);
    sp.visible = false;
    sp.renderOrder = 11;
    scene.add(sp);
    smokePuffs.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 1.8,
      baseScale: 0.7,
      growRate: 2.6,
      riseRate: 0.52,
      peakOpacity: 0.72,
      initWarmth: 0.8,
      coolRate: 2.4,
      sprite: sp,
      uOpacity: uOp,
      uWarmth: uWarm,
      uDustMix: uDust,
    });
  }

  let smokeCursor = 0;

  const allocPuff = (): MuzzleSmokePuff | null => {
    const puff = smokePuffs[smokeCursor % SMOKE_PUFF_COUNT];
    if (!puff) return null;
    smokeCursor += 1;
    return puff;
  };

  const spawnTankShockDust = (
    tankPos: THREE.Vector3,
    awayX: number,
    awayZ: number,
    invD: number,
    showSmoke: boolean,
  ) => {
    for (let di = 0; di < 7; di++) {
      const puff = allocPuff();
      if (!puff) continue;
      puff.active = true;
      const tAng = (di / 7) * Math.PI * 2 + randomRange(-0.25, 0.25);
      const rx = tankPos.x + Math.cos(tAng) * randomRange(1.15, 1.95);
      const rz = tankPos.z + Math.sin(tAng) * randomRange(1.25, 2.25);
      puff.pos.set(rx, sampleStreetHeight(rx, rz) + randomRange(0.18, 0.78), rz);
      puff.vel.set(
        Math.cos(tAng) * randomRange(0.45, 1.35) + awayX * invD * 0.65,
        randomRange(0.32, 0.95),
        Math.sin(tAng) * randomRange(0.45, 1.35) + awayZ * invD * 0.65,
      );
      puff.maxLife = randomRange(0.95, 1.65);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(0.42, 0.78);
      puff.growRate = randomRange(1.6, 2.3);
      puff.riseRate = 0.26;
      puff.peakOpacity = randomRange(0.28, 0.44);
      puff.initWarmth = 0.08;
      puff.coolRate = 3.5;
      puff.uDustMix.value = 1.0;
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
    }
  };

  const spawnArtilleryPlumes = (impactPos: THREE.Vector3, showSmoke: boolean) => {
    for (let i = 0; i < 16; i++) {
      const puff = allocPuff();
      if (!puff) continue;
      puff.active = true;
      const ang = Math.random() * Math.PI * 2;
      const rad = randomRange(0.04, 0.68);
      puff.pos.set(
        impactPos.x + Math.cos(ang) * rad,
        impactPos.y + randomRange(0.16, 0.92),
        impactPos.z + Math.sin(ang) * rad,
      );
      puff.vel.set(
        Math.cos(ang) * randomRange(0.45, 2.15),
        randomRange(2.4, 5.8),
        Math.sin(ang) * randomRange(0.45, 2.15),
      );
      puff.maxLife = randomRange(2.1, 3.4);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(1.05, 1.85);
      puff.growRate = randomRange(2.2, 3.2);
      puff.riseRate = randomRange(0.65, 1.15);
      puff.peakOpacity = randomRange(0.82, 0.94);
      puff.initWarmth = randomRange(0.95, 1.25);
      puff.coolRate = randomRange(2.8, 4.1);
      puff.uDustMix.value = 0.0;
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
    }

    for (let i = 0; i < 14; i++) {
      const puff = allocPuff();
      if (!puff) continue;
      puff.active = true;
      const ang = Math.random() * Math.PI * 2;
      const rad = randomRange(0.18, 0.95);
      puff.pos.set(
        impactPos.x + Math.cos(ang) * rad,
        impactPos.y + randomRange(0.55, 1.45),
        impactPos.z + Math.sin(ang) * rad,
      );
      puff.vel.set(
        Math.cos(ang) * randomRange(0.6, 1.9),
        randomRange(1.8, 4.2),
        Math.sin(ang) * randomRange(0.6, 1.9),
      );
      puff.maxLife = randomRange(2.6, 4.1);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(1.1, 1.75);
      puff.growRate = randomRange(2.5, 3.5);
      puff.riseRate = randomRange(0.55, 0.95);
      puff.peakOpacity = randomRange(0.64, 0.82);
      puff.initWarmth = randomRange(0.22, 0.48);
      puff.coolRate = randomRange(3.2, 4.5);
      puff.uDustMix.value = 0.0;
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
    }

    for (let i = 0; i < 16; i++) {
      const puff = allocPuff();
      if (!puff) continue;
      puff.active = true;
      const ang = (i / 16) * Math.PI * 2 + randomRange(-0.38, 0.38);
      const speed = randomRange(2.4, 5.4);
      const rad = randomRange(0.25, 0.85);
      puff.pos.set(
        impactPos.x + Math.cos(ang) * rad,
        impactPos.y + randomRange(0.1, 0.34),
        impactPos.z + Math.sin(ang) * rad,
      );
      puff.vel.set(Math.cos(ang) * speed, randomRange(0.28, 1.05), Math.sin(ang) * speed);
      puff.maxLife = randomRange(1.25, 2.25);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(0.75, 1.38);
      puff.growRate = randomRange(2.1, 3.1);
      puff.riseRate = 0.24;
      puff.peakOpacity = randomRange(0.46, 0.64);
      puff.initWarmth = randomRange(0.18, 0.42);
      puff.coolRate = 3.8;
      puff.uDustMix.value = 1.0;
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
    }
  };

  const spawnMuzzleSmokePlumes = (
    muzzlePos: THREE.Vector3,
    muzzleDir: THREE.Vector3,
    shockX: number,
    shockY: number,
    shockZ: number,
    showSmoke: boolean,
  ) => {
    for (let i = 0; i < 22; i++) {
      const puff = allocPuff();
      if (!puff) continue;
      puff.active = true;
      const isCrown = i < 8;
      puff.pos
        .copy(muzzlePos)
        .addScaledVector(muzzleDir, isCrown ? randomRange(0.15, 0.95) : randomRange(0.7, 2.4));
      puff.vel
        .copy(muzzleDir)
        .multiplyScalar(isCrown ? randomRange(1.8, 4.6) : randomRange(3.2, 7.6))
        .add(
          new THREE.Vector3(
            randomRange(-2.4, 2.4),
            randomRange(0.25, 1.95),
            randomRange(-2.4, 2.4),
          ),
        );
      puff.maxLife = randomRange(1.55, 2.95);
      puff.life = puff.maxLife;
      puff.baseScale = isCrown ? randomRange(0.85, 1.45) : randomRange(0.78, 1.58);
      puff.growRate = randomRange(2.3, 3.2);
      puff.riseRate = 0.58;
      puff.peakOpacity = isCrown ? 0.82 : 0.64;
      puff.initWarmth = isCrown ? randomRange(0.85, 1.15) : randomRange(0.35, 0.68);
      puff.coolRate = randomRange(3.0, 4.2);
      puff.uDustMix.value = 0.0;
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
    }

    const sideX = -muzzleDir.z;
    const sideZ = muzzleDir.x;
    for (let i = 0; i < 18; i++) {
      const puff = allocPuff();
      if (!puff) continue;
      puff.active = true;
      const lateral = randomRange(-1.15, 1.15);
      const fwd = randomRange(0.2, 1.65);
      puff.pos.set(
        shockX + muzzleDir.x * fwd * 0.5 + sideX * lateral * 0.45,
        shockY + randomRange(0.08, 0.28),
        shockZ + muzzleDir.z * fwd * 0.5 + sideZ * lateral * 0.45,
      );
      const blastSpd = randomRange(2.6, 5.8);
      puff.vel.set(
        (muzzleDir.x * (0.72 + Math.random() * 0.45) + sideX * lateral * 0.92) * blastSpd,
        randomRange(0.24, 0.98),
        (muzzleDir.z * (0.72 + Math.random() * 0.45) + sideZ * lateral * 0.92) * blastSpd,
      );
      puff.maxLife = randomRange(1.15, 2.15);
      puff.life = puff.maxLife;
      puff.baseScale = randomRange(0.75, 1.42);
      puff.growRate = randomRange(2.0, 2.9);
      puff.riseRate = 0.22;
      puff.peakOpacity = randomRange(0.45, 0.62);
      puff.initWarmth = randomRange(0.18, 0.45);
      puff.coolRate = 3.8;
      puff.uDustMix.value = 1.0;
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
    }
  };

  const hideAll = () => {
    for (const puff of smokePuffs) puff.sprite.visible = false;
  };

  const update = (dt: number, blastWind: number, showSmoke: boolean) => {
    for (const puff of smokePuffs) {
      if (!puff.active) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.active = false;
        puff.sprite.visible = false;
        continue;
      }
      const p = 1.0 - puff.life / puff.maxLife;
      puff.vel.multiplyScalar(1 - 1.45 * dt);
      puff.vel.y += puff.riseRate * dt;
      puff.vel.x += (0.32 + blastWind * 0.55) * dt;
      puff.pos.addScaledVector(puff.vel, dt);
      puff.sprite.visible = showSmoke;
      puff.sprite.position.copy(puff.pos);
      const sc = puff.baseScale * (0.62 + p * puff.growRate);
      puff.sprite.scale.set(sc, sc, 1);
      const env = Math.min(1.0, p * 8.5) * (1.0 - p) ** 1.15;
      puff.uOpacity.value = env * puff.peakOpacity;
      puff.uWarmth.value = Math.max(0, puff.initWarmth - p * puff.coolRate);
    }
  };

  return {
    spawnTankShockDust,
    spawnArtilleryPlumes,
    spawnMuzzleSmokePlumes,
    hideAll,
    update,
  };
}

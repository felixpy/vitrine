import type { DisposableBag } from '@engine/core/disposable';
import { createVolumetricMistCloud } from '@engine/three/atmosphere';
import {
  abs,
  clamp,
  float,
  length,
  mix,
  mx_fractal_noise_float,
  pow,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { DRUM_X, DRUM_Z, SIDEWALK_Y } from '../config/constants';
import type { LeopardBattlefieldParams, SceneSharedUniforms } from '../types';

interface FlamePlane {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  scale: number;
}

interface FireSmokeWisp {
  sprite: THREE.Sprite;
  originX: number;
  originY: number;
  originZ: number;
  phase: number;
  uOp: THREE.UniformNode<'float'>;
  uWarm: THREE.UniformNode<'float'>;
}

export interface AmbientFireSmokeHandle {
  setFireVisible: (visible: boolean) => void;
  setSmokeVisible: (visible: boolean) => void;
  update: (
    elapsed: number,
    params: LeopardBattlefieldParams,
    blastWind: number,
    fireVisMul: number,
    drumFlicker: number,
  ) => void;
}

export function createAmbientFireAndSmoke(
  scene: THREE.Scene,
  drumY: number,
  uniforms: SceneSharedUniforms,
  disposables: DisposableBag,
): AmbientFireSmokeHandle {
  const { uTime, uFireStrength, uMuzzlePos, uMuzzleFlash, uExplPos, uExplFlash } = uniforms;

  const flamePlanes: FlamePlane[] = [];
  const createFlameMat = (phaseOffset: number) => {
    const fMat = disposables.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    const vUv = uv();
    const xCentered = vUv.x.sub(0.5).mul(2.0);
    const yNorm = vUv.y;
    const t = uTime.mul(4.8).add(phaseOffset);
    const sway = sin(yNorm.mul(5.5).sub(t)).mul(0.24).mul(yNorm);
    const turb = mx_fractal_noise_float(
      vec3(vUv.x.mul(3.4).add(sway), vUv.y.mul(4.2).sub(uTime.mul(3.6)), float(phaseOffset)),
      3,
      2.1,
      0.5,
    )
      .mul(0.5)
      .add(0.5);

    const taper = mix(float(0.85), float(0.08), pow(yNorm, float(0.85)));
    const shape = smoothstep(taper, float(0.0), abs(xCentered.add(sway)));
    const vertEnv = smoothstep(float(0.0), float(0.18), yNorm).mul(
      smoothstep(float(0.28), float(1.0), yNorm).oneMinus(),
    );
    const intensity = clamp(shape.mul(vertEnv).mul(turb.mul(1.35).add(0.35)), float(0), float(1));

    const coreCol = mix(
      vec3(2.4, 0.42, 0.04),
      vec3(4.2, 2.5, 0.85),
      smoothstep(float(0.42), float(0.92), intensity.mul(float(1.0).sub(yNorm.mul(0.55)))),
    );
    fMat.colorNode = coreCol.mul(uFireStrength);
    fMat.opacityNode = intensity.mul(0.92);
    return fMat;
  };

  const flameGeo = disposables.track(new THREE.PlaneGeometry(0.62, 1.05, 1, 1));
  flameGeo.translate(0, 0.52, 0);
  for (let i = 0; i < 4; i++) {
    const fm = new THREE.Mesh(flameGeo, createFlameMat(i * 1.7 + 0.4));
    fm.position.set(DRUM_X, drumY + 0.72, DRUM_Z);
    fm.rotation.y = (i / 4) * Math.PI;
    fm.scale.setScalar(0.85 + (i % 2) * 0.22);
    fm.renderOrder = 12;
    scene.add(fm);
    flamePlanes.push({
      mesh: fm,
      baseX: DRUM_X,
      baseY: drumY + 0.72,
      baseZ: DRUM_Z,
      phase: i * 1.4,
      scale: 0.92,
    });
  }
  for (let i = 0; i < 3; i++) {
    const fm = new THREE.Mesh(flameGeo, createFlameMat(8.2 + i * 2.1));
    fm.position.set(-3.42, SIDEWALK_Y + 0.12, -3.22);
    fm.rotation.y = (i / 3) * Math.PI + 0.35;
    fm.scale.setScalar(0.82);
    fm.renderOrder = 12;
    scene.add(fm);
    flamePlanes.push({
      mesh: fm,
      baseX: -3.42,
      baseY: SIDEWALK_Y + 0.12,
      baseZ: -3.22,
      phase: 6 + i * 1.9,
      scale: 0.82,
    });
  }

  const fireSmokeCloud = createVolumetricMistCloud(disposables, {
    size: [5.4, 2.3, 4.8],
    layers: 12,
    color: '#232832',
    scatterColor: '#ff7d2e',
    scatterIntensity: 0.58,
    scatterOrigin: [DRUM_X, drumY + 1.1, DRUM_Z],
    scatterRadius: 4.5,
    opacity: 0.15,
    noiseScale: 0.82,
    drift: [0.22, 0.15, 0.08],
  });
  fireSmokeCloud.mesh.position.set(0.15, 1.85, -1.55);
  scene.add(fireSmokeCloud.mesh);

  const fireSmokeWisps: FireSmokeWisp[] = [];
  for (let i = 0; i < 10; i++) {
    const isDrumSmoke = i < 6;
    const uOp = uniform(0.2);
    const uWarm = uniform(0.3);
    const sMat = disposables.track(
      new THREE.SpriteNodeMaterial({
        transparent: true,
        depthWrite: false,
      }),
    );
    const d = length(uv().sub(0.5)).mul(2.0);
    const soft = pow(clamp(float(1.0).sub(d), float(0), float(1)), float(2.1));
    sMat.colorNode = mix(vec3(0.11, 0.12, 0.14), vec3(0.68, 0.28, 0.08), uWarm);
    sMat.opacityNode = soft.mul(uOp);
    const sp = new THREE.Sprite(sMat);
    sp.renderOrder = 10;
    scene.add(sp);
    fireSmokeWisps.push({
      sprite: sp,
      originX: isDrumSmoke ? DRUM_X : -3.42,
      originY: isDrumSmoke ? drumY + 0.92 : SIDEWALK_Y + 0.35,
      originZ: isDrumSmoke ? DRUM_Z : -3.22,
      phase: isDrumSmoke ? i / 6 : (i - 6) / 4,
      uOp,
      uWarm,
    });
  }

  const setFireVisible = (visible: boolean) => {
    for (const fp of flamePlanes) fp.mesh.visible = visible;
  };

  const setSmokeVisible = (visible: boolean) => {
    fireSmokeCloud.mesh.visible = visible;
    for (const sw of fireSmokeWisps) sw.sprite.visible = visible;
  };

  const update = (
    elapsed: number,
    params: LeopardBattlefieldParams,
    blastWind: number,
    fireVisMul: number,
    drumFlicker: number,
  ) => {
    fireSmokeCloud.update(elapsed);
    const activeFlash = Math.max(uMuzzleFlash.value, uExplFlash.value);
    if (activeFlash > 0.04) {
      const flashOrigin =
        uMuzzleFlash.value >= uExplFlash.value ? uMuzzlePos.value : uExplPos.value;
      fireSmokeCloud.setScatterFlash(
        0.58 * params.fireIntensity * fireVisMul + activeFlash * 1.35,
        uMuzzleFlash.value >= uExplFlash.value ? '#ffc472' : '#ff7b2a',
        [flashOrigin.x, flashOrigin.y, flashOrigin.z],
      );
    } else {
      fireSmokeCloud.setScatterFlash(
        (0.54 + drumFlicker * 0.18) * params.fireIntensity * fireVisMul,
        '#ff7d2e',
        [DRUM_X, drumY + 1.1, DRUM_Z],
      );
    }

    for (const fp of flamePlanes) {
      const flick = 0.88 + Math.sin(elapsed * 10.5 + fp.phase) * 0.14 + blastWind * 0.22;
      fp.mesh.scale.set(
        fp.scale * (0.94 + Math.cos(elapsed * 8.2 + fp.phase) * 0.08 + blastWind * 0.18),
        fp.scale * flick,
        1,
      );
      fp.mesh.rotation.z = Math.sin(elapsed * 9.0 + fp.phase) * 0.08 + blastWind * 0.34;
    }

    for (const sw of fireSmokeWisps) {
      const cycle = (elapsed * 0.28 + sw.phase) % 1;
      const lift = cycle * 2.85;
      const driftX = cycle * 1.25 + Math.sin(elapsed * 1.2 + sw.phase * 6.28) * 0.18;
      const driftZ = cycle * 0.42 + Math.cos(elapsed * 1.1 + sw.phase * 5.0) * 0.16;
      sw.sprite.position.set(sw.originX + driftX, sw.originY + lift, sw.originZ + driftZ);
      const sc = 0.48 + cycle * 1.45;
      sw.sprite.scale.set(sc, sc, 1);
      sw.uOp.value = Math.sin(cycle * Math.PI) * 0.26 * (1 - cycle * 0.35);
      sw.uWarm.value = Math.max(0, 1 - cycle * 2.4) * 0.52 * params.fireIntensity;
    }
  };

  return { setFireVisible, setSmokeVisible, update };
}

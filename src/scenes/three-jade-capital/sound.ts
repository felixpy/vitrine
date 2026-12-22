import type { SceneRuntimeContextValue } from '@engine/core/SceneContext';
import { SoundscapeController } from '@engine/core/soundscape';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import * as THREE from 'three/webgpu';
import {
  belfryDeck,
  districts,
  cloudDatum,
  fountains,
  galleryDepth,
  galleryLocal,
  galleryY,
  type Point,
} from './layout';
import type { Options } from './options';

const { clamp, smoothstep } = THREE.MathUtils;

export function waterAt(eye: THREE.Vector3, right: THREE.Vector3) {
  let wash = 0,
    spray = 0,
    moment = 0;
  for (const { at, yaw, scale, gallery } of fountains) {
    const dy = Math.max(0, at[1] - eye.y);
    const elapsed = Math.sqrt((0.204 * dy) / scale);
    const reach = scale * (5.54 + 1.15 * elapsed + 6.34 * (1 - Math.exp(-elapsed * 1.85)));
    const x = at[0] + reach * Math.sin(yaw) - eye.x;
    const z = at[2] + reach * Math.cos(yaw) - eye.z;
    const y = at[1] - Math.min(dy, 146 * scale) - eye.y;
    const d = Math.hypot(x, y, z);
    if (d > 500 * scale) continue;
    const behind = gallery && x * Math.sin(yaw) + z * Math.cos(yaw) > reach + 3;
    const pressure = 1 / (1 + (d / (42 * scale)) ** 2);
    const hiss = 1 / (1 + (d / (23 * scale)) ** 2);
    const volume = pressure * (behind ? 0.47 : 1);
    wash += volume;
    spray += hiss * (behind ? 0.18 : 1);
    moment +=
      volume *
      clamp((right.x * x + right.z * z + right.y * y) / Math.max(d, 10 * scale), -0.91, 0.91);
  }
  return {
    wash: Math.min(wash, 1.29),
    spray: Math.min(spray, 1.13),
    pan: moment / Math.max(0.001, wash),
  };
}

export function locationSound(
  ctx: ThreeWebGPUContext,
  runtime: SceneRuntimeContextValue,
  params: Options,
) {
  const { camera, disposables } = ctx;
  const { viewportControls: controls } = runtime;
  const sound = disposables.track(new SoundscapeController());
  const right = new THREE.Vector3(),
    v = new THREE.Vector3();
  for (const [i, pan] of [-0.914, 0.914].entries()) {
    sound.addAmbientLayer('fall' + i, 'oceanLap', { pan, gain: 0, filterHz: 375 });
    sound.addAmbientLayer('spray' + i, 'rainHiss', { pan, gain: 0, filterHz: 2240 });
  }
  sound.addAmbientLayer('air', 'winterWind', { pan: -0.136, gain: 0.166, filterHz: 409 });
  sound.addAmbientLayer('slip', 'autumnWind', { pan: 0.135, gain: 0, filterHz: 1536 });
  const master = () => sound.setVolume(document.hidden || controls.state.paused ? 0 : 0.86, 0.23);
  master();
  disposables.add(controls.registerSoundscape(sound));
  disposables.listen(document, 'visibilitychange', master);
  disposables.add(controls.subscribe(master));
  let tollAt: number | undefined;
  let seconds = 0,
    nextBell = 0,
    next = 0;
  function bell(at: Point, pitch: number) {
    if (!sound.ready || sound.muted || seconds < nextBell) return;
    const d = v.fromArray(at).sub(camera.position).length();
    if (d > 103) return;
    const pan = v.normalize().dot(right);
    sound.playEffect('shrineChime', { pan, pitch, gain: 0.311 / (1 + 0.00116 * d * d) });
    nextBell = seconds + 2.46;
  }
  function update(t: number) {
    if (t < seconds) {
      next = 0;
      nextBell = 0;
      tollAt = undefined;
    }
    seconds = t;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    if (t < next) return;
    next = t + 0.05;
    const p = camera.position;
    v.fromArray(belfryDeck).sub(p);
    v.y += districts[1].span * 0.04;
    const distance = v.length();
    if (distance > 2450) {
      tollAt = undefined;
    } else {
      // The sound reaches the far side of Mingquan several seconds after the strike.
      tollAt ??= t + distance / 343;
      if (t >= tollAt && sound.ready && !sound.muted && !controls.state.paused) {
        sound.playEffect('templeBell', {
          pan: v.normalize().dot(right),
          gain: 0.568 / (1 + 0.000514 * distance),
        });
        tollAt = t + 43;
      }
    }
    const local = galleryLocal(p.x, p.z);
    const roof = local.along > -161 && local.along < 567 && p.y >= galleryY && p.y < galleryY + 27;
    const covered = roof
      ? smoothstep(Math.min(local.across, galleryDepth - local.across), -4, 7)
      : 0;
    const vapor = 1 - smoothstep(p.y - cloudDatum(p.x, p.z) - params.cloudHeight, -15, 75);
    const w = waterAt(p, right);
    const sheltered = 0.468 + 0.532 * smoothstep(distance, 126, 269);
    const swell = (0.967 + 0.109 * Math.sin(0.619 * t) + 0.064 * Math.sin(0.983 * t)) * sheltered;
    for (const [i, side] of [-1, 1].entries()) {
      const balance = Math.sqrt(0.5 + 0.466 * side * w.pan);
      sound.setLayerGain('fall' + i, 0.421 * balance * w.wash * swell, 0.284);
      sound.setLayerGain(
        'spray' + i,
        0.63 * balance * w.spray * (1 - 0.636 * vapor) * swell,
        0.192,
      );
    }
    const gust =
      (0.86 + 0.21 * Math.sin(0.38 * t) + 0.119 * Math.cos(0.718 * t)) * (1 - 0.618 * covered);
    sound.setLayerGain('air', (0.103 + 0.291 * Math.sqrt(params.wind)) * gust, 0.276);
    sound.setLayerGain('slip', 0.094 * (1 - 0.742 * vapor) * (0.73 + 0.31 * gust), 0.197);
  }
  return { bell, update };
}

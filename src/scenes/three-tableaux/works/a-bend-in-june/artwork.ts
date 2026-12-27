import { texture, uniform } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { SoundscapeController } from '@engine/core/soundscape';
import type { Artwork, ArtworkContext } from '../../stage';
import { loadPigment } from '../../splats/load';
import { Medium, mediumOf } from '../../splats/relief';
import { exposePigments } from '../../splats/exposure';
import { dabMaterial, movingDabs } from '../../splats/dabs';
import { layers, observer, type Layer } from '../../splats/observer';
import { pixelMaterial, projectBrook } from './project';
import { makeWind, motionStep, pressure, windSize } from './wind';
import { school } from './shoal';
import { drift } from './drift';
import { butterflies } from './butterflies';

const descriptions: Record<Layer, string> = {
  Painting: 'Watch the wind cross the brook',
  Original: 'See the original print at rest',
  Depth: 'Relative depth of the banks, stems and stream',
  Normals: 'Painted relief, turning leaves and the slope of the water',
  Motion: 'Movement of the marks, excluding the camera',
  'Point cloud': 'Drag to see the layers from the side',
};
const detail = { x: 522, y: 801, zoom: 3.45 };

export async function mount(ctx: ArtworkContext): Promise<Artwork> {
  const { controls, disposables } = ctx;
  const batch = await loadPigment(ctx, 3);
  ctx.signal.throwIfAborted();
  const field = makeWind();
  const wind = disposables.track(
    new THREE.DataTexture(field.pixels, windSize, windSize * 2, THREE.RGBAFormat, THREE.FloatType),
  );
  const gusts = new Float32Array(16);
  const plate = exposePigments(ctx, batch, 72, ({ frame, lens, scope, turn, impacts }) => {
    const air = texture(wind);
    const fish = uniform(new THREE.Matrix4()),
      later = uniform(new THREE.Matrix4());
    const visitors = butterflies();
    const marks = movingDabs(dabMaterial(pixelMaterial, lens, scope, turn), 6144);
    ctx.scene.add(marks.mesh);
    return {
      material: pixelMaterial,
      project: (data, corner) =>
        projectBrook(
          data,
          corner,
          frame,
          lens,
          scope,
          turn,
          air,
          impacts,
          fish,
          later,
        ) as THREE.Node<'mat4'>,
      prepare(time, view) {
        if (view === 1 && turn.value.x === 0) {
          marks.mesh.visible = false;
          return;
        }
        school(time, impacts.value.elements, fish.value.elements);
        if (view === 4) school(time + motionStep, impacts.value.elements, later.value.elements);
        field.write(time, gusts, view === 4);
        marks.draw(view, (stamp, row) => {
          visitors(time, row, field.pixels, stamp);
          drift(time, row, gusts, stamp);
        });
        wind.needsUpdate = true;
      },
    };
  });

  const sound = disposables.track(new SoundscapeController());
  sound.addAmbientLayer('brook', 'riverLap', { pan: 0.14, gain: 0.23, filterHz: 790 });
  sound.addAmbientLayer('left', 'autumnWind', { pan: -0.67, gain: 0.1, filterHz: 1530 });
  sound.addAmbientLayer('right', 'autumnWind', { pan: 0.65, gain: 0.1, filterHz: 1890 });
  let suspended = true,
    nextGust = 0,
    nextRipple = 0,
    previous = -1;
  const level = () =>
    sound.setVolume(document.hidden || suspended || controls.state.paused ? 0 : 0.57, 0.25);
  level();
  disposables.listen(document, 'visibilitychange', level);
  disposables.add(controls.subscribe(level));
  const touch = (x: number, y: number, hit: boolean, waterOnly?: boolean) => {
    if (suspended || controls.state.paused || x < 0 || y < 0 || x >= 1024 || y >= 1024)
      return false;
    const i =
      Math.floor((y * batch.height) / 1024) * batch.width + Math.floor((x * batch.width) / 1024);
    const kind = mediumOf(batch.regions[i] ?? 0);
    const water = kind === Medium.water || kind === Medium.pad;
    if (!water && kind !== Medium.stroke && kind !== Medium.foliage) return false;
    if (waterOnly !== undefined && waterOnly !== water) return false;
    if (hit) {
      const start = 4 * ((water ? nextRipple++ : nextGust++) % 4);
      const a = water ? plate.impacts.elements : gusts;
      a[start] = x;
      a[start + 1] = y;
      a[start + 2] = plate.frame.w;
      a[start + 3] = water ? 1.2 : 1;
      if (water)
        sound.playEffect('waterPlop', {
          pan: x / 640 - 0.8,
          gain: 0.21,
          pitch: 1.17 - (0.3 * y) / 1024,
        });
    }
    return true;
  };
  const eye = observer(ctx, plate, ctx.status, ctx.travel, touch, detail);
  eye.reset();
  disposables.add(
    controls.registerDirectorActions({
      setView: eye.setView,
      zoomAt: eye.zoomAt,
      frameAt: eye.frameAt,
      gust: (x: number, y: number) => touch(x, y, true, false),
      ripple: (x: number, y: number) => touch(x, y, true, true),
    }),
  );
  function volume(x: number, y: number) {
    return 0.084 + 0.175 * Math.abs(pressure(x, y, plate.frame.w, gusts));
  }
  return {
    hints: {
      controlsHint:
        'Click the grass or water · Drag to look · Z for detail · 1–6 layers · G collection',
      compactControlsHint: 'Tap the grass or stream · Pinch to zoom',
    },
    instructions: [
      'Touch the irises to stir the grass or the brook to disturb the current. Tap the figure to look closer.',
    ],
    soundscape: sound,
    views: layers.map((label) => ({
      label,
      hint: descriptions[label],
      select: () => eye.setView(label),
    })),
    toggleZoom: eye.toggleZoom,
    inspect: () => ({
      count: batch.count,
      submitted: plate.submitted(),
      view: eye.view(),
      time: plate.frame.w,
      zoom: plate.lens.z,
    }),
    suspend(value) {
      suspended = value;
      level();
    },
    update(dt) {
      plate.frame.w += dt;
      eye.update(dt);
      if (dt > 0 && plate.frame.w - previous > 0.082) {
        previous = plate.frame.w;
        sound.setLayerGain('left', volume(193, 760), 0.19);
        sound.setLayerGain('right', volume(819, 452), 0.19);
      }
    },
    reset() {
      eye.reset();
      gusts.fill(0);
      nextGust = nextRipple = 0;
      previous = -1;
    },
    render: plate.expose,
  };
}

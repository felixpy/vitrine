import { SoundscapeController } from '@engine/core/soundscape';
import type { Artwork, ArtworkContext } from '../../stage';
import { loadPigment } from '../../splats/load';
import { Medium, mediumOf } from '../../splats/relief';
import { hang } from './exposure';
import { nearestLeaf } from './little-stage';
import { windAt } from './wind';
import { layers, observer, type Layer } from '../../splats/observer';
import { inverseDistance } from '../../splats/view';
import { gardenTrack } from './observer';

const layerHint: Record<Layer, string> = {
  Painting: 'Play the living painting',
  Original: 'View the still print from the original camera',
  Depth: 'Relative depth. Lighter marks are closer.',
  Normals: 'Surface directions estimated from the relief and brushwork',
  Motion: 'Local movement of the brush marks, excluding camera motion',
  'Point cloud': 'Drag to inspect the relief from the side',
};

const detail = { x: 531, y: 916, zoom: 3.82 };

export async function mount(ctx: ArtworkContext): Promise<Artwork> {
  const { controls, disposables } = ctx;
  const batch = await loadPigment(ctx, 3);
  ctx.signal.throwIfAborted();
  const plate = hang(ctx, batch);
  const sound = disposables.track(new SoundscapeController());
  sound.addAmbientLayer('leaves', 'autumnWind', { pan: -0.48, gain: 0.14, filterHz: 948 });
  sound.addAmbientLayer('pool', 'riverLap', { pan: 0.12, gain: 0.22, filterHz: 570 });
  sound.addAmbientLayer('spring', 'rainHiss', { pan: 0.55, gain: 0.071, filterHz: 1950 });
  let suspended = true,
    impulse = 0,
    previous = -1;
  const level = () =>
    sound.setVolume(document.hidden || suspended || controls.state.paused ? 0 : 0.62, 0.27);
  level();
  disposables.listen(document, 'visibilitychange', level);
  disposables.add(controls.subscribe(level));

  function touch(x: number, y: number, hit: boolean) {
    const shift = inverseDistance(0.293 + (y - 731) * 0.00228) - 0.762;
    x -= plate.lens.x * shift;
    y -= plate.lens.y * shift;
    if (suspended || controls.state.paused || x < 0 || y < 0 || x >= 1024 || y >= 1024)
      return false;
    const i =
      Math.floor((y * batch.height) / 1024) * batch.width + Math.floor((x * batch.width) / 1024);
    const kind = mediumOf(batch.regions[i] ?? 0);
    if (kind !== Medium.water && kind !== Medium.pad) return false;
    if (hit) {
      const data = plate.impacts.elements;
      const k = (impulse++ % 4) * 4;
      data[k] = x;
      data[k + 1] = y;
      data[k + 2] = plate.frame.w;
      data[k + 3] = 3;
      sound.playEffect('waterPlop', {
        pan: x / 640 - 0.8,
        gain: 0.39,
        pitch: 0.79 + (0.25 * (y - 720)) / 210,
      });
    }
    return true;
  }
  const eye = observer(ctx, plate, ctx.status, ctx.travel, touch, detail, gardenTrack);
  eye.reset();
  disposables.add(
    controls.registerDirectorActions({
      setView: eye.setView,
      zoomAt: eye.zoomAt,
      frameAt: eye.frameAt,
      ripple: (x: number, y: number) => touch(x, y, true),
    }),
  );
  return {
    hints: {
      controlsHint: 'Drag to look · Click the water · Z for detail · 1–6 layers · G collection',
      compactControlsHint: 'Tap the water or the figure · Pinch to zoom',
    },
    instructions: [
      'Tap the figure to look closer, or touch the pool to send a ripple across the light.',
      'Choose Point cloud in Layers and drag to see the painting from the side.',
    ],
    soundscape: sound,
    views: layers.map((label) => ({
      label,
      hint: layerHint[label],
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
      const start = plate.frame.w;
      plate.frame.w += dt;
      eye.update(dt);
      if (dt > 0 && eye.view() === 'Painting') {
        const leaf = nearestLeaf(plate.frame.w);
        if (leaf && leaf.at > start)
          sound.playEffect('waterPlop', { pan: leaf.x / 512 - 1, gain: 0.24, pitch: 0.91 });
      }
      if (dt > 0 && plate.frame.w - previous > 0.09) {
        previous = plate.frame.w;
        sound.setLayerGain('leaves', 0.081 + 0.19 * windAt(plate.frame.w, 320, 610));
      }
    },
    reset() {
      eye.reset();
      impulse = 0;
      previous = -1;
    },
    render: plate.expose,
  };
}

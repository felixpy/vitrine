import { withBaseUrl } from '@app/paths';
import type { ControlHints } from '@engine/core/SceneContext';
import { DisposableBag } from '@engine/core/disposable';
import type { SoundscapeLike, ViewportControlStore } from '@engine/core/viewport-controls';
import type { ThreeWebGPUContext, ThreeWebGPUController } from '@engine/three/ThreeWebGPUViewport';
import { disposeObject3D } from '@engine/three/dispose';
import { Scene } from 'three/webgpu';
import { asset, type Painting } from './catalog';

export type Status = { view: string; zoomed: boolean };

interface Signals {
  status: (value: Status) => void;
  travel: (delta: number) => void;
  mounted: (work: Painting, reason?: string) => void;
}

/** The canvas stays mounted. Each selection owns its scene, listeners and unfinished work. */
export interface ArtworkContext extends ThreeWebGPUContext {
  work: Painting;
  controls: ViewportControlStore;
  url: (file: string) => string;
  status: Signals['status'];
  travel: Signals['travel'];
}

export interface Artwork extends ThreeWebGPUController {
  hints?: ControlHints;
  instructions?: readonly string[];
  soundscape?: SoundscapeLike;
  views?: readonly { label: string; hint: string; select: () => void }[];
  toggleZoom?: () => void;
  suspend?: (suspended: boolean) => void;
  inspect?: () => Record<string, unknown>;
}

export type ArtworkModule = { mount: (ctx: ArtworkContext) => Artwork | Promise<Artwork> };

interface Selection {
  work: Painting;
  lifetime: AbortController;
  scene: Scene;
  camera: ThreeWebGPUContext['camera'];
  artwork?: Artwork;
  first: boolean;
}

export function openExhibition(
  ctx: ThreeWebGPUContext,
  controls: ViewportControlStore,
  events: Signals,
) {
  let current: Selection | undefined;
  let paused = false;
  let muted: boolean | undefined;

  function close() {
    if (!current) return;
    const { artwork, lifetime } = current;
    current = undefined;
    if (artwork?.soundscape) muted = artwork.soundscape.muted;
    lifetime.abort();
  }
  ctx.disposables.listen(ctx.signal, 'abort', close);
  ctx.disposables.add(close);
  ctx.disposables.add(
    controls.registerDirectorActions({
      getPainting: () => ({
        ...current?.artwork?.inspect?.(),
        id: current?.work.id,
        ready: !!current?.artwork,
      }),
    }),
  );

  function failed(selection: Selection, error: unknown) {
    if (selection !== current) return;
    close();
    if (import.meta.env.DEV) console.warn('Unable to display artwork', selection.work.id, error);
    events.mounted(selection.work, 'Motion unavailable. Showing the original.');
  }

  async function show(work: Painting) {
    if (ctx.signal.aborted || ctx.disposables.isDisposed) return;
    close();
    const scene = new Scene();
    const camera = ctx.camera.clone();
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const selection: Selection = { work, lifetime, scene, camera, first: true };
    current = selection;
    const disposables = new DisposableBag();
    signal.addEventListener('abort', () => disposables.dispose(), { once: true });
    disposables.add(() => {
      disposeObject3D(scene);
      scene.clear();
      ctx.setTelemetryExtra({});
    });
    events.status({ view: '', zoomed: false });
    try {
      const module = await work.load();
      if (signal.aborted) return;
      const artwork = await module.mount({
        ...ctx,
        scene,
        camera,
        disposables,
        signal,
        work,
        controls,
        url: (file) => new URL(withBaseUrl(asset(work, file)), location.href).href,
        status: (next) => {
          if (!signal.aborted) events.status(next);
        },
        travel: (delta) => {
          if (!signal.aborted && !paused) events.travel(delta);
        },
        setTelemetryExtra: (extra) => {
          if (!signal.aborted) ctx.setTelemetryExtra(extra);
        },
      });
      // DisposableBag also runs late cleanup when a newer selection won the race.
      if (artwork.dispose) disposables.add(() => artwork.dispose?.());
      if (signal.aborted) return;
      if (artwork.soundscape) {
        if (muted !== undefined) await artwork.soundscape.setMuted(muted);
        if (signal.aborted) return;
        disposables.add(controls.registerSoundscape(artwork.soundscape));
      }
      selection.artwork = artwork;
      artwork.suspend?.(paused);
      const { width, height, dpr } = ctx.getSize();
      artwork.resize?.(width, height, dpr);
    } catch (error) {
      failed(selection, error);
    }
  }

  const controller: ThreeWebGPUController = {
    update(dt, time) {
      const selection = current;
      if (!selection?.artwork || paused) return;
      try {
        selection.artwork.update?.(dt, time);
      } catch (error) {
        failed(selection, error);
      }
    },
    render(dt, time) {
      const selection = current;
      if (!selection?.artwork || paused) return;
      try {
        if (selection.artwork.render) selection.artwork.render(dt, time);
        else ctx.renderer.render(selection.scene, selection.camera);
        if (selection.first && selection === current) {
          selection.first = false;
          events.mounted(selection.work);
        }
      } catch (error) {
        failed(selection, error);
      }
    },
    observeFrameTime: (ms) => {
      if (!paused) current?.artwork?.observeFrameTime?.(ms);
    },
    reset: () => current?.artwork?.reset?.(),
    resize(w, h, dpr) {
      if (!current) return;
      current.camera.aspect = w / h;
      current.camera.updateProjectionMatrix();
      current.artwork?.resize?.(w, h, dpr);
    },
  };
  return {
    controller,
    show,
    suspend(value: boolean) {
      paused = value;
      current?.artwork?.suspend?.(value);
    },
    get artwork() {
      return current?.artwork;
    },
  };
}

export type Exhibition = ReturnType<typeof openExhibition>;

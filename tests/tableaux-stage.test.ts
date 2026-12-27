import { DisposableBag } from '@engine/core/disposable';
import { ViewportControlStore, type SoundscapeLike } from '@engine/core/viewport-controls';
import type { ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import type { Painting } from '@scenes/three-tableaux/catalog';
import {
  openExhibition,
  type Artwork,
  type ArtworkContext,
  type ArtworkModule,
} from '@scenes/three-tableaux/stage';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { expect, it, vi } from 'vitest';

function fixture() {
  const events = { status: vi.fn(), travel: vi.fn(), mounted: vi.fn() };
  const render = vi.fn();
  const controls = new ViewportControlStore();
  const lifetime = new AbortController();
  const ctx = {
    disposables: new DisposableBag(),
    renderer: { render },
    camera: new PerspectiveCamera(),
    getSize: () => ({ width: 700, height: 500, dpr: 2 }),
    setTelemetryExtra: vi.fn(),
    signal: lifetime.signal,
  } as unknown as ThreeWebGPUContext;
  const gallery = openExhibition(ctx, controls, events);
  const frame = () => {
    gallery.controller.update?.(0.02, 1);
    gallery.controller.render?.(0.02, 1);
  };
  return { gallery, frame, ctx, events, controls, lifetime, render };
}

function painting(id: string, mount: ArtworkModule['mount']): Painting {
  return {
    id,
    title: id,
    year: 2026,
    alt: id,
    tags: [],
    width: 700,
    height: 500,
    load: async () => ({ mount }),
  };
}

it('can host a plain scene with no splat resources, layers, sound or custom render pass', async () => {
  const { gallery, events, ctx, controls, frame, render } = fixture();
  const artwork = { update: vi.fn(), resize: vi.fn(), suspend: vi.fn(), dispose: vi.fn() };
  const first = painting('plain', ({ camera }) => {
    camera.position.x = 12;
    return artwork;
  });
  gallery.suspend(true);
  await gallery.show(first);
  expect(artwork.resize).toHaveBeenCalledWith(700, 500, 2);
  frame();
  expect(render).not.toHaveBeenCalled();
  expect(events.mounted).not.toHaveBeenCalled();
  gallery.suspend(false);
  frame();
  frame();
  expect(artwork.update).toHaveBeenCalledTimes(2);
  expect(render).toHaveBeenCalledWith(expect.any(Scene), expect.any(PerspectiveCamera));
  expect(ctx.camera.position.x).toBe(0);
  const camera = render.mock.calls[0]![1] as PerspectiveCamera;
  expect(camera.position.x).toBe(12);
  gallery.controller.resize?.(1000, 500, 1);
  expect(camera.aspect).toBe(2);
  expect(events.mounted).toHaveBeenCalledExactlyOnceWith(first);
  expect(controls.getDirectorActions().getPainting!()).toEqual({ id: 'plain', ready: true });
  const custom = vi.fn();
  await gallery.show(painting('custom', () => ({ render: custom })));
  frame();
  expect(custom).toHaveBeenCalledOnce();
  expect(render).toHaveBeenCalledTimes(2);
  expect(artwork.dispose).toHaveBeenCalledOnce();
  ctx.disposables.dispose();
  expect(controls.getDirectorActions()).toEqual({});
});

it('ignores stale imports, disposes late mounts and stops their events when switching', async () => {
  const { gallery, frame, ctx, events, lifetime } = fixture();
  const mount = vi.fn(() => ({}));
  const skipped = gallery.show(painting('skipped', mount));
  let finish!: (a: Artwork) => void;
  const result = new Promise<Artwork>((resolve) => {
    finish = resolve;
  });
  const cleanup = vi.fn(),
    dispose = vi.fn();
  let stale!: ArtworkContext;
  const slow = gallery.show(
    painting('slow', (context) => {
      stale = context;
      stale.disposables.add(cleanup);
      return result;
    }),
  );
  await skipped;
  expect(mount).not.toHaveBeenCalled();
  const last = { render: vi.fn(), dispose: vi.fn() };
  const selected = painting('last', () => last);
  await gallery.show(selected);
  expect(stale.signal.aborted).toBe(true);
  expect(cleanup).toHaveBeenCalledOnce();
  stale.travel(1);
  stale.status({ view: 'obsolete', zoomed: true });
  stale.setTelemetryExtra({ entities: 1 });
  finish({ dispose });
  await slow;
  frame();
  expect(events.travel).not.toHaveBeenCalled();
  expect(events.status).toHaveBeenLastCalledWith({ view: '', zoomed: false });
  expect(ctx.setTelemetryExtra).not.toHaveBeenCalledWith({ entities: 1 });
  expect(dispose).toHaveBeenCalledOnce();
  expect(events.mounted).toHaveBeenCalledExactlyOnceWith(selected);
  lifetime.abort();
  frame();
  ctx.disposables.dispose();
  expect(last.render).toHaveBeenCalledOnce();
  expect(last.dispose).toHaveBeenCalledOnce();
});

it('releases a failed renderer and allows a clean retry', async () => {
  const { gallery, frame, events, ctx } = fixture();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const render = vi.fn().mockImplementationOnce(() => {
      throw Error('Failed pass');
    });
    const dispose = vi.fn();
    const work = painting('retry', () => ({ render, dispose }));
    await gallery.show(work);
    frame();
    frame();
    expect(dispose).toHaveBeenCalledOnce();
    expect(events.mounted).toHaveBeenCalledExactlyOnceWith(
      work,
      expect.stringContaining('unavailable'),
    );
    expect(gallery.artwork).toBeUndefined();
    await gallery.show(work);
    frame();
    expect(events.mounted).toHaveBeenLastCalledWith(work);
  } finally {
    ctx.disposables.dispose();
    warn.mockRestore();
  }
});

it('preserves mute across silent works without holding old soundscapes', async () => {
  const { gallery, ctx, controls } = fixture();
  const sound = (): SoundscapeLike => ({
    muted: false,
    ready: true,
    unlock: vi.fn(),
    toggleMute: vi.fn(),
    setMuted: vi.fn(),
    subscribe: () => vi.fn(),
  });
  const a = { ...sound(), muted: true },
    b = sound();
  await gallery.show(painting('a', () => ({ soundscape: a })));
  expect(controls.getSoundscape()).toBe(a);
  await gallery.show(painting('silent', () => ({})));
  expect(controls.getSoundscape()).toBeNull();
  await gallery.show(painting('b', () => ({ soundscape: b })));
  expect(b.setMuted).toHaveBeenCalledWith(true);
  ctx.disposables.dispose();
  expect(controls.getSoundscape()).toBeNull();
});

import { useEffect, useEffectEvent, useState } from 'react';
import { useSearchParams } from 'react-router';
import { NoToneMapping } from 'three/webgpu';
import { withBaseUrl } from '@app/paths';
import { useSceneRuntime } from '@engine/core/SceneContext';
import { ThreeWebGPUViewport, type ThreeWebGPUContext } from '@engine/three/ThreeWebGPUViewport';
import { asset, collection, type Painting } from './catalog';
import { type Exhibition, type Status, openExhibition } from './stage';
import { Gallery } from './ui/Gallery';
import './tableaux.css';

export default function Tableaux() {
  const runtime = useSceneRuntime();
  const [query, setQuery] = useSearchParams();
  const workId = query.get('work');
  const work = collection.find((p) => p.id === workId) ?? collection[0]!;
  const [state, setState] = useState<Status>({ view: '', zoomed: false });
  const [mounted, setMounted] = useState<{ id: string; reason?: string }>();
  const [open, setOpen] = useState(false);
  const [sequence, setSequence] = useState(collection);
  const [exhibition, setExhibition] = useState<Exhibition>();
  const [staticOnly, setStaticOnly] = useState<boolean>(
    () => typeof navigator !== 'undefined' && !navigator.gpu,
  );
  const mountedWork = mounted?.id === work.id;
  const failure = mountedWork ? mounted?.reason : undefined;
  const fallback = staticOnly || !!failure;
  const active = mountedWork && !fallback;
  const list = sequence.includes(work) ? sequence : collection;
  const index = list.indexOf(work);
  const select = (item: Painting, within: readonly Painting[] = list, replace = false) => {
    setSequence(within);
    setOpen(false);
    if (item === work) return;
    setMounted(undefined);
    setQuery(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('work', item.id);
        return next;
      },
      { replace },
    );
  };
  const travel = (delta: number) => {
    if (list.length > 1 && !open)
      select(list[(index + delta + list.length) % list.length]!, list, true);
  };
  const onTravel = useEffectEvent(travel);

  function setup(ctx: ThreeWebGPUContext) {
    if (!ctx.isWebGPU) {
      setStaticOnly(true);
      return {};
    }
    const gallery = openExhibition(ctx, runtime.viewportControls, {
      status: setState,
      travel: (delta) => onTravel(delta),
      mounted: (p, reason) => setMounted({ id: p.id, reason }),
    });
    setExhibition(gallery);
    return gallery.controller;
  }
  const artwork = active ? exhibition?.artwork : undefined;
  const hints = artwork?.hints;
  useEffect(() => {
    runtime.setControlHints?.(hints);
    return () => runtime.setControlHints?.();
  }, [runtime, hints]);
  useEffect(() => {
    void exhibition?.show(work);
  }, [work, exhibition]);
  useEffect(() => {
    exhibition?.suspend(open);
  }, [open, exhibition]);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches)
      runtime.viewportControls.setPaused(true);
  }, [runtime]);

  return (
    <>
      <main
        className="tableaux-wall"
        aria-label={work.title}
        style={{ '--plate-ratio': work.width / work.height } as React.CSSProperties}
      >
        <div className="tableaux-mount">
          <div className="tableaux-print" data-live={active}>
            <img
              alt={work.alt}
              src={withBaseUrl(asset(work, fallback ? 'painting.png' : 'print.webp'))}
              draggable={false}
            />
            {!staticOnly && (
              <ThreeWebGPUViewport setup={setup} antialias={false} toneMapping={NoToneMapping} />
            )}
          </div>
        </div>
      </main>
      <Gallery
        work={work}
        select={select}
        travel={travel}
        list={list}
        index={index}
        open={open}
        setOpen={setOpen}
        state={state}
        artwork={artwork}
        retry={
          failure && exhibition
            ? () => {
                setMounted(undefined);
                void exhibition.show(work);
              }
            : undefined
        }
        failure={staticOnly ? 'WebGPU unavailable. Showing the original.' : failure}
      />
    </>
  );
}

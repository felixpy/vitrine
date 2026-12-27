import { useContext, useEffect, useState } from 'react';
import { Dialog, DialogTrigger } from '@ui-sdk/react/dialog';
import { Button } from '@ui-sdk/react/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Focus,
  Layers,
  Ellipsis,
  LayoutGrid,
  Link2,
  Minimize,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { copyTextToClipboard } from '@app/clipboard';
import { useMediaQuery } from '@app/use-media-query';
import { SceneHud, SceneHudTarget } from '@engine/core/SceneContext';
import type { Painting } from '../catalog';
import type { Artwork, Status } from '../stage';
import { Collection } from './Collection';

interface Props {
  work: Painting;
  list: readonly Painting[];
  select: (work: Painting, items?: readonly Painting[]) => void;
  travel: (delta: number) => void;
  index: number;
  open: boolean;
  setOpen: (v: boolean) => void;
  state: Status;
  artwork?: Artwork;
  failure?: string;
  retry?: () => void;
}
const key = 'vitrine:tableaux:saved';
function readSaved() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(ids))
      return new Set(ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    /* Storage is optional. */
  }
  return new Set<string>();
}

export function Gallery({
  work,
  list,
  select,
  travel,
  index,
  open,
  setOpen,
  state,
  artwork,
  failure,
  retry,
}: Props) {
  const hud = useContext(SceneHudTarget);
  const compact = useMediaQuery('(max-width: 815px)');
  const narrow = useMediaQuery('(max-width: 351px)');
  const [saved, setSaved] = useState(readSaved);
  const [menu, setMenu] = useState(false);
  const [expanded, setExpanded] = useState(!!document.fullscreenElement);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const views = artwork?.views ?? [];
  const live = !state.view || state.view === views[0]?.label;
  const marked = saved.has(work.id);

  function bookmark() {
    const next = new Set(saved);
    if (marked) next.delete(work.id);
    else next.add(work.id);
    setSaved(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
      setMessage(marked ? 'Removed from saved' : 'Saved on this device');
    } catch {
      setMessage('Saved for this visit only');
    }
  }

  async function share() {
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set('work', work.id);
    const ok = await copyTextToClipboard(url.href);
    setCopied(ok);
    setMessage(ok ? 'Link copied' : 'Copy the address from your browser');
  }
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => {
      setMessage('');
      setCopied(false);
    }, 1850);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    const fullscreenChanged = () => setExpanded(!!document.fullscreenElement);

    const fallback = () => setExpanded((v) => !v);
    const keys = (e: KeyboardEvent) => {
      if (open || menu || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
      if (
        e.target instanceof Element &&
        e.target.closest('input,textarea,[contenteditable], [role=dialog]')
      )
        return;
      const k = e.key.toLowerCase();
      if (
        k === 'f' &&
        !e.repeat &&
        !document.fullscreenElement &&
        (expanded || !document.fullscreenEnabled)
      ) {
        e.preventDefault();
        fallback();
      } else if (k === 'escape' && expanded && !document.fullscreenElement) {
        e.preventDefault();
        setExpanded(false);
      } else if (hud && (k === '/' || k === 'g')) {
        e.preventDefault();
        setOpen(true);
      } else if (k === 'arrowright' || k === 'arrowleft') {
        e.preventDefault();
        travel(k === 'arrowright' ? 1 : -1);
      } else if (k === 'home') select(list[0]!);
      else if (k === 'end') select(list.at(-1)!);
      else if (k === 'b' && !e.repeat) bookmark();
      else if (artwork) {
        if (k === 'z' && !e.repeat) artwork.toggleZoom?.();
        else if (k === 'escape') {
          if (state.zoomed) artwork.toggleZoom?.();
          else views[0]?.select();
        } else if (hud && views.length && k === 'l' && !e.repeat) setMenu(true);
        else if (/^[1-9]$/.test(k)) views[Number(k) - 1]?.select();
      }
    };
    document.addEventListener('fullscreenchange', fullscreenChanged);
    document.addEventListener('fullscreenerror', fallback);
    document.addEventListener('keydown', keys);
    return () => {
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      document.removeEventListener('fullscreenerror', fallback);
      document.removeEventListener('keydown', keys);
    };
  });

  const zoom = state.zoomed ? 'Reset zoom' : 'Zoom in';
  const save = marked ? 'Remove from saved' : 'Save painting';
  const actions = (
    <>
      {narrow && (
        <Button
          className="tab-action"
          aria-label="Browse collection"
          onClick={() => {
            setMenu(false);
            setOpen(true);
          }}
        >
          <LayoutGrid /> Collection
        </Button>
      )}
      {artwork?.toggleZoom && (
        <Button
          className="tab-action"
          aria-label={zoom}
          aria-keyshortcuts="Z"
          title={zoom + ' (Z)'}
          onClick={() => {
            artwork.toggleZoom?.();
            setMenu(false);
          }}
        >
          {state.zoomed ? <ZoomOut /> : <ZoomIn />}
          {compact && zoom}
        </Button>
      )}
      <Button
        className="tab-action"
        onClick={() => {
          bookmark();
          setMenu(false);
        }}
        aria-pressed={marked}
        aria-label={save}
        aria-keyshortcuts="B"
        title={save + ' (B)'}
      >
        <Bookmark fill={marked ? 'currentColor' : 'none'} />
        {compact && save}
      </Button>
      <Button
        className="tab-action"
        onClick={() => {
          void share();
          setMenu(false);
        }}
        title="Copy painting link"
        aria-label="Copy painting link"
      >
        {copied ? <Check /> : <Link2 />}
        {compact && 'Copy painting link'}
      </Button>
      {compact && (
        <Button
          className="tab-action"
          onClick={() => {
            setExpanded(!expanded);
            setMenu(false);
          }}
        >
          {expanded ? <Minimize /> : <Focus />}
          {expanded ? 'Back to the wall' : 'Enlarge painting'}
        </Button>
      )}
    </>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <SceneHud>
          <nav aria-label="Gallery" className="tab-gallery">
            {!narrow && (
              <DialogTrigger
                className="tab-action tab-collection"
                aria-label="Browse collection"
                aria-keyshortcuts="G"
                title="Browse collection (G)"
              >
                <LayoutGrid />
                <span>Collection</span>
              </DialogTrigger>
            )}
            {(views.length > 0 || compact) && (
              <Popover open={menu} onOpenChange={setMenu}>
                <PopoverTrigger
                  className="tab-action tab-layer"
                  title={views.length ? 'View layers (L)' : 'Painting controls'}
                  aria-label={views.length ? 'View layers' : 'Painting controls'}
                  aria-keyshortcuts={views.length ? 'L' : undefined}
                >
                  {views.length ? <Layers /> : <Ellipsis />}
                  <span>{!views.length ? 'More' : live ? 'Layers' : state.view}</span>
                </PopoverTrigger>
                <PopoverContent
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') e.stopPropagation();
                  }}
                  side="bottom"
                  align="end"
                  sideOffset={13}
                  collisionPadding={12}
                  className="tab-popover"
                >
                  <PopoverTitle className="sr-only">Painting controls</PopoverTitle>
                  {compact && <div className="tab-mobile-actions">{actions}</div>}
                  {views.map(({ label, hint, select: activate }, i) => (
                    <Button
                      key={label}
                      title={hint}
                      aria-pressed={state.view === label}
                      aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
                      onClick={() => {
                        activate();
                        setMenu(false);
                      }}
                    >
                      {state.view === label ? <Check /> : <span />}
                      {label}
                      {i < 9 && <kbd>{i + 1}</kbd>}
                    </Button>
                  ))}
                </PopoverContent>
              </Popover>
            )}
            {!compact && (
              <>
                <span className="tab-division" />
                {actions}
              </>
            )}
          </nav>
        </SceneHud>
        <Collection
          work={work}
          select={select}
          open={open}
          saved={saved}
          instructions={artwork?.instructions}
        />
      </Dialog>
      {hud && (
        <div
          className="tableaux-ui"
          data-expanded={expanded}
          style={{ '--plate-ratio': work.width / work.height } as React.CSSProperties}
        >
          {list.length > 1 && (
            <div className="tab-step">
              <Button
                className="tab-action"
                onClick={() => travel(-1)}
                aria-label="Previous painting"
              >
                <ChevronLeft />
              </Button>
              <Button className="tab-action" onClick={() => travel(1)} aria-label="Next painting">
                <ChevronRight />
              </Button>
            </div>
          )}

          <div className="tab-title" aria-live="polite">
            <h1>{work.title}</h1>
            {failure ? (
              <small className="tab-note">
                {failure}
                {retry && (
                  <Button className="tab-retry" onClick={retry}>
                    Retry
                  </Button>
                )}
              </small>
            ) : (
              list.length > 1 && (
                <small>
                  {index + 1} / {list.length}
                </small>
              )
            )}
          </div>

          {message && <output className="tab-feedback">{message}</output>}
          {!failure && !artwork && <output className="sr-only">Preparing painting…</output>}
        </div>
      )}
    </>
  );
}

import { withBaseUrl } from '@app/paths';
import { Button } from '@ui-sdk/react/button';
import { DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog';
import { Input, InputGroup, InputClear } from '@ui-sdk/react/input';
import { Bookmark, Check, Search, X } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  asset,
  collection,
  findPaintings,
  type Order,
  type Painting,
  windowRows,
} from '../catalog';

interface Props {
  work: Painting;
  instructions?: readonly string[];
  saved: ReadonlySet<string>;
  open: boolean;
  select: (p: Painting, items: readonly Painting[]) => void;
}
const orders: readonly Order[] = ['curated', 'title', 'newest'];
const labels: Record<Order, string> = {
  curated: 'Gallery order',
  title: 'Title A–Z',
  newest: 'Newest first',
};
const numbers = new Map(collection.map((p, i) => [p, i + 1]));
const single = collection.length === 1;

function layout(width: number) {
  const columns = single ? 1 : Math.max(2, Math.floor(width / 170));
  const pitch = single ? Math.min(370, width) + 64 : Math.ceil((width + 18) / columns) + 45;
  return { columns, pitch };
}

export function Collection({ work, saved, open, select, instructions }: Props) {
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [order, setOrder] = useState<Order>('curated');
  const [cursor, setCursor] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<number | null>(null);
  const cache = useRef({ offset: 0, item: work.id });
  const [rect, setRect] = useState({ width: 600, height: 640, top: 0 });
  const items = useMemo(
    () => findPaintings(collection, query, order, favorites ? saved : undefined),
    [query, order, favorites, saved],
  );
  const count = items.length;
  const { columns, pitch } = layout(rect.width);
  const segment = windowRows(count, columns, pitch, rect.top, rect.height);
  const visible = items.slice(segment.start, segment.end);
  const current = Math.max(0, items.indexOf(work));
  const choice = cursor ?? current;
  const tabStop =
    choice >= segment.start && choice < segment.end
      ? choice
      : Math.min(count - 1, Math.ceil(rect.top / pitch) * columns);
  const measure = useCallback((node: HTMLDivElement | null) => {
    viewport.current = node;
    if (!node) return;
    const update = () => {
      const width = node.clientWidth,
        height = node.clientHeight;
      setRect({ width, height, top: node.scrollTop });
    };
    const resize = new ResizeObserver(update);
    resize.observe(node);
    update();
    return () => {
      resize.disconnect();
      viewport.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!open || !node) return;
    const savedPosition = cache.current;
    const target =
      savedPosition.item === work.id
        ? savedPosition.offset
        : Math.max(0, (Math.floor(current / columns) - 1) * pitch);
    node.scrollTo({ top: target, behavior: 'instant' });
  }, [open, columns, pitch, work, current]);

  useLayoutEffect(() => {
    const i = pendingFocus.current;
    if (i === null || i < segment.start || i >= segment.end) return;
    viewport.current
      ?.querySelector<HTMLElement>('[data-print="' + i + '"]')
      ?.focus({ preventScroll: true });
    pendingFocus.current = null;
  }, [segment.start, segment.end]);

  const focus = (i: number) => {
    const index = Math.min(count - 1, Math.max(0, i));
    const node = viewport.current;
    if (index < 0 || !node) return;
    const top = Math.floor(index / columns) * pitch;
    const bottom = top + Math.min(node.clientHeight, pitch);
    if (top < node.scrollTop) node.scrollTo({ top, behavior: 'instant' });
    else if (bottom > node.scrollTop + node.clientHeight)
      node.scrollTo({ top: bottom - node.clientHeight, behavior: 'instant' });
    const target = node.querySelector<HTMLElement>('[data-print="' + index + '"]');
    pendingFocus.current = target ? null : index;
    target?.focus({ preventScroll: true });
    setCursor(index);
  };
  const choose = (p: Painting) => {
    cache.current = { item: p.id, offset: viewport.current?.scrollTop ?? 0 };
    setCursor(null);
    select(p, items);
  };
  const rewind = () => {
    cache.current = { item: work.id, offset: 0 };
    setCursor(0);
    viewport.current?.scrollTo({ top: 0, behavior: 'instant' });
  };
  const filter = (q: string) => {
    rewind();
    setQuery(q);
  };
  const navigate = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      if (query) {
        e.preventDefault();
        e.stopPropagation();
        filter('');
        input.current?.focus();
      }
      return;
    }
    e.stopPropagation();
    const searching = e.target === input.current;
    if (e.key === '/' && !searching) {
      e.preventDefault();
      input.current?.focus();
      return;
    }
    if (searching) {
      if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.key === 'Enter') {
          if (items[choice]) choose(items[choice]);
        } else focus(e.key === 'ArrowDown' ? 0 : count - 1);
      }
      return;
    }
    const target =
      e.target instanceof Element ? e.target.closest<HTMLElement>('[data-print]') : null;
    if (!target) return;
    const position = Number(target.dataset.print);
    const skip = columns * Math.max(1, Math.floor(rect.height / pitch));
    const keys: Record<string, number> = {
      ArrowLeft: position - 1,
      ArrowRight: position + 1,
      ArrowUp: position - columns,
      ArrowDown: position + columns,
      PageUp: position - skip,
      PageDown: position + skip,
      Home: 0,
      End: count - 1,
    };
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault();
      focus(keys[e.key]!);
    }
  };

  return (
    <DialogContent
      className="tab-library"
      onKeyDown={navigate}
      initialFocus={
        single || matchMedia('(pointer: coarse)').matches ? 'content' : () => input.current
      }
    >
      <div className="tab-library-heading">
        <DialogTitle>Collection</DialogTitle>
        <DialogClose aria-label="Close collection" className="tab-action">
          <X />
        </DialogClose>
      </div>
      {!single && (
        <div className="tab-tools">
          <InputGroup className="tab-query">
            <Search aria-hidden="true" />
            <Input
              ref={input}
              type="search"
              aria-label="Search paintings"
              placeholder="Title, subject, year or #number"
              value={query}
              onValueChange={filter}
            />
            {query && (
              <InputClear aria-label="Clear search" className="tab-action">
                <X />
              </InputClear>
            )}
          </InputGroup>
          <div>
            <span aria-live="polite">
              {count} {count === 1 ? 'work' : 'works'}
            </span>
            <Button
              className="tab-option"
              aria-pressed={favorites}
              onClick={() => {
                rewind();
                setFavorites(!favorites);
              }}
            >
              <Bookmark fill={favorites ? 'currentColor' : 'none'} />
              Saved
            </Button>
            <Button
              className="tab-option"
              title="Change order"
              onClick={() => {
                rewind();
                setOrder(orders[(orders.indexOf(order) + 1) % orders.length]!);
              }}
            >
              {labels[order]}
            </Button>
          </div>
        </div>
      )}
      <div
        ref={measure}
        className="tab-scroll"
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          cache.current = { item: work.id, offset: top };
          setRect((last) => ({ ...last, top }));
        }}
      >
        {count === 0 ? (
          <div className="tab-empty">
            <p>{favorites && !saved.size ? 'No saved paintings yet.' : 'No matching paintings.'}</p>
            <Button
              onClick={() => {
                filter('');
                setFavorites(false);
              }}
            >
              Show all paintings
            </Button>
          </div>
        ) : (
          <div className="tab-list" data-single={single} style={{ height: segment.height }}>
            <ul
              className="tab-rows"
              aria-label="Paintings"
              style={{
                gridTemplateColumns: 'repeat(' + columns + ',minmax(0,1fr))',
                gridAutoRows: pitch,
                transform: 'translateY(' + segment.offset + 'px)',
              }}
            >
              {visible.map((p, k) => {
                const i = k + segment.start;
                return (
                  <li key={p.id} aria-posinset={i + 1} aria-setsize={count}>
                    <Button
                      data-print={i}
                      aria-current={p === work ? 'true' : undefined}
                      className="tab-tile"
                      onClick={() => choose(p)}
                      tabIndex={tabStop === i ? 0 : -1}
                    >
                      <span className="tab-thumb">
                        <img
                          loading="lazy"
                          decoding="async"
                          src={withBaseUrl(asset(p, 'print.webp'))}
                          alt=""
                        />
                        {p === work && (
                          <span className="tab-check">
                            <Check />
                          </span>
                        )}
                        {saved.has(p.id) && <Bookmark fill="currentColor" className="tab-marked" />}
                      </span>
                      <span className="tab-caption">
                        <span>{p.title}</span>
                        <small>{single ? p.year : '#' + numbers.get(p)}</small>
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {single && (
          <div className="tab-plate-note">
            <p>{work.alt}</p>
            {instructions?.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </div>
    </DialogContent>
  );
}

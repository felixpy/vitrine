import { collection, type Painting } from './works.catalog';

export { collection, type Painting };

export function asset(work: Painting, file: string) {
  return '/assets/three-tableaux/' + work.id + '/' + file;
}

export type Order = 'curated' | 'title' | 'newest';
const normal = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase();

const byTitle = new Intl.Collator(undefined, { numeric: true });
const labels = new WeakMap<Painting, string>();
function labelFor(p: Painting) {
  const existing = labels.get(p);
  if (existing) return existing;
  const label = normal([p.title, p.year, p.id, ...p.tags].join(' '));
  labels.set(p, label);
  return label;
}

export function findPaintings(
  works: readonly Painting[],
  text: string,
  order: Order,
  saved?: ReadonlySet<string>,
) {
  const query = normal(text.trim());
  const terms = query.split(/\s+/);
  const number = /^#\d+$/.test(query) ? Number(query.slice(1)) : undefined;
  const found = works.filter((work, i) => {
    if (saved && !saved.has(work.id)) return false;
    if (!query) return true;
    if (number !== undefined) return i + 1 === number;
    const label = labelFor(work);
    return terms.every((term) => label.includes(term));
  });
  if (order === 'title') found.sort((a, b) => byTitle.compare(a.title, b.title));
  if (order === 'newest') found.sort((a, b) => b.year - a.year);
  return found;
}

export function windowRows(
  count: number,
  columns: number,
  pitch: number,
  top: number,
  height: number,
) {
  const rows = Math.ceil(count / columns);
  const scroll = Math.max(0, Math.min(top, Math.max(0, rows * pitch - height)));
  const start = Math.max(0, Math.floor(scroll / pitch) - 1);
  const end = Math.min(rows, Math.ceil((scroll + height) / pitch) + 2);
  return {
    start: start * columns,
    end: Math.min(count, end * columns),
    offset: start * pitch,
    height: rows * pitch,
  };
}

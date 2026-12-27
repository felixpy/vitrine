import { expect, it } from 'vitest';
import { renderWall } from '../scripts/featured-works.mjs';

function work(id: string, day: number) {
  return {
    id,
    title: id,
    createdAt: `2026-01-${String(day).padStart(2, '0')}`,
    status: 'stable',
    previewPoster: `public/previews/${id}.webp`,
  };
}

it('rotates the newest nine stable works into three equal columns in gallery order', () => {
  const html = renderWall([
    ...Array.from({ length: 8 }, (_, i) => work(`work-${i}`, i + 1)),
    work('b', 9),
    work('a', 9),
    { ...work('draft', 10), status: 'experimental' },
    { ...work('benchmark', 10), status: 'benchmark' },
  ]);
  const links = [...html.matchAll(/href="https:\/\/felixpy\.com\/vitrine\/scenes\/([^"]+)"/g)];
  expect(links.map((match) => match[1])).toEqual([
    'a',
    'b',
    'work-7',
    'work-6',
    'work-5',
    'work-4',
    'work-3',
    'work-2',
    'work-1',
  ]);
  expect(html.match(/<img [^>]*width="32%"/g)).toHaveLength(9);
});

it('links individual works in one gallery without losing their order', () => {
  const html = renderWall(
    ['sunset', 'dawn'].map((workId) => ({
      ...work('sky', 1),
      workId,
      title: workId,
      previewPoster: `docs/previews/sky/${workId}.webp`,
    })),
  );
  expect([...html.matchAll(/scenes\/sky\?work=([^"]+)"/g)].map((match) => match[1])).toEqual([
    'sunset',
    'dawn',
  ]);
  expect(html).toContain('src="docs/previews/sky/dawn.webp"');
});

it('keeps the work title accessible without putting controls or gameplay in the README', () => {
  const html = renderWall([
    { ...work('garden', 1), title: 'Rain & "Sun"', controlsHint: 'Press P' },
  ]);
  expect(html).toContain('alt="Rain &amp; &quot;Sun&quot;"');
  expect(html).toContain('src="public/previews/garden.webp"');
  expect(html).not.toContain('Press P');
});

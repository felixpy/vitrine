import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const block = /<!-- featured-works -->[\s\S]*?<!-- \/featured-works -->/;

function attribute(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function renderWall(works) {
  const covers = works
    .filter((work) => work.status === 'stable' && work.previewPoster)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, 9)
    .map(({ id, workId, title, previewPoster }) => {
      const name = attribute(title);
      const url = new URL(encodeURIComponent(id), 'https://felixpy.com/vitrine/scenes/');
      if (workId) url.searchParams.set('work', workId);
      return `  <a href="${url.href}" title="${name}"><img src="${attribute(previewPoster)}" width="32%" alt="${name}" /></a>`;
    });
  return [
    '<!-- featured-works -->',
    '<p align="center">',
    ...covers,
    '</p>',
    '<!-- /featured-works -->',
  ].join('\n');
}

export async function featuredWorks(root) {
  const dir = join(root, 'src/scenes');
  const folders = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const scenes = await Promise.all(
    folders.map(async ({ name }) => {
      const mod = await import(pathToFileURL(join(dir, name, 'meta.ts')).href);
      const scene = mod.meta ?? mod.default;
      // Individually framed works link straight into their shared gallery.
      const catalog = join(dir, name, 'works.catalog.ts');
      if (existsSync(catalog)) {
        const { collection } = await import(pathToFileURL(catalog).href);
        const prints = collection.flatMap(({ id, title }) => {
          const previewPoster = `docs/previews/${name}/${id}.webp`;
          return existsSync(join(root, previewPoster))
            ? [{ ...scene, workId: id, title, previewPoster }]
            : [];
        });
        if (prints.length) return prints;
      }
      // Preserve animated WebP covers supplied specifically for the README.
      const preview = `docs/previews/${name}.webp`;
      const poster = existsSync(join(root, preview))
        ? preview
        : scene.previewPoster && 'public/' + scene.previewPoster.replace(/^\/+/, '');
      return { ...scene, previewPoster: poster };
    }),
  );
  return renderWall(scenes.flat());
}

export async function updateFeaturedWorks(root) {
  const wall = await featuredWorks(root);
  const changes = ['README.md', 'README.zh-CN.md'].map((name) => {
    const file = join(root, name);
    const source = readFileSync(file, 'utf8');
    if (!block.test(source)) throw new Error(`Missing featured-works markers in ${name}`);
    return { file, source, next: source.replace(block, () => wall) };
  });
  for (const { file, source, next } of changes) {
    if (next !== source) writeFileSync(file, next);
  }
}

if (import.meta.main) await updateFeaturedWorks(process.cwd());

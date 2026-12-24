import { readFileSync, readdirSync } from 'node:fs';
import { preloadScene, sceneHead } from '../scripts/scene-cards';
import { describe, it, expect } from 'vitest';

const shell = readFileSync('index.html', 'utf8');
describe('Static scene sharing cards', () => {
  it('preloads only the selected scene and its static imports, once per chunk', () => {
    const html = '<head><script type="module" src="/vitrine/app.js"></script></head>';
    const chunk = (imports: string[], dynamicImports: string[] = []) => ({
      type: 'chunk' as const,
      imports,
      dynamicImports,
    });
    const bundle = {
      'app.js': chunk([], ['room.js', 'river.js']),
      'room.js': chunk(['app.js', 'camera.js', 'three.js'], ['holiday.js']),
      'camera.js': chunk(['three.js', 'room.js']),
      'three.js': chunk([]),
      'holiday.js': chunk([]),
      'river.js': chunk([]),
    };
    const result = preloadScene(html, '/vitrine/', 'room.js', bundle);
    expect(result.match(/href="[^"]+"/g)).toEqual([
      'href="/vitrine/room.js"',
      'href="/vitrine/camera.js"',
      'href="/vitrine/three.js"',
    ]);
    expect(result).not.toContain('river.js');
    expect(result).not.toContain('holiday.js');
  });

  it('serves one responsive opening shot only on opted-in routes', () => {
    const meta = { id: 'room', title: 'Room', subtitle: 'An opening shot' };
    expect(sceneHead(shell, meta, '/')).not.toContain('<picture>');
    const html = sceneHead(
      shell,
      {
        ...meta,
        openingPoster: { wide: '/previews/wide.webp', tall: '/previews/tall.webp' },
      },
      '/vitrine/',
    );
    expect(html).toContain(
      '<source media="(max-aspect-ratio: 4/3)" srcset="/vitrine/previews/tall.webp"',
    );
    expect(html).toContain('<img data-scene-poster src="/vitrine/previews/wide.webp"');
    expect(html).toContain('fetchpriority="high"');
    expect(html.indexOf('<picture>')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
  });

  it('sets both unfurlers before JS runs and preserves the app bootstrap', () => {
    const meta = { id: 'sample', title: 'Morning & "night" <demo>', subtitle: 'A <scene> & $&' };
    const html = sceneHead(shell, meta, '/vitrine/');
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain('Morning &amp; &quot;night&quot; &lt;demo&gt; — Vitrine');
    expect(html).not.toContain('og-image.png');
    expect(html.match(/A &lt;scene&gt; &amp; \$&amp;/g)).toHaveLength(3);
    expect(
      html.match(/https:\/\/felixpy\.com\/vitrine\/previews\/sample-social\.jpg/g),
    ).toHaveLength(2);
    expect(html).toContain(
      '<link rel="canonical" href="https://felixpy.com/vitrine/scenes/sample"',
    );
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('src="/src/main.tsx"');
    expect(sceneHead(shell, meta, '/')).toContain(
      'content="https://felixpy.com/previews/sample-social.jpg"',
    );
  });
  it('uses a scene’s own site name for the page and both sharing cards', () => {
    const card = sceneHead(
      shell,
      { id: 'test', siteName: 'Felix Yang', title: 'Test Flight', subtitle: 'Explore' },
      '/vitrine/',
    );
    expect(card.match(/Test Flight — Felix Yang/g)).toHaveLength(3);
    expect(card).toContain('property="og:site_name" content="Felix Yang"');
    expect(card).toContain('https://felixpy.com/vitrine/scenes/test');
  });
  it('gives every route a distinct 1200 by 630 JPEG', () => {
    const pictures = new Set<string>();
    for (const dir of readdirSync('src/scenes', { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const bytes = readFileSync('public/previews/' + dir.name + '-social.jpg');
      expect(bytes.readUInt16BE()).toBe(0xffd8);
      const offset = bytes.indexOf(Buffer.from([0xff, 0xc0]));
      expect(offset).toBeGreaterThan(0);
      expect(bytes.readUInt16BE(offset + 5)).toBe(630);
      expect(bytes.readUInt16BE(offset + 7)).toBe(1200);
      const data = bytes.toString('base64');
      expect(pictures.has(data)).toBe(false);
      pictures.add(data);
    }
    expect(pictures.size).toBeGreaterThan(0);
  });
});

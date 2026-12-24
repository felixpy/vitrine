import type { SceneMeta } from './scene-types';

// The static document and the React shell must request the same image, including on proxy hosts.
export function openingPoster(meta: Pick<SceneMeta, 'openingPoster'>, base: string) {
  const poster = meta.openingPoster;
  if (!poster) return;
  return {
    wide: base + poster.wide.replace(/^\//, ''),
    tall: base + poster.tall.replace(/^\//, ''),
    media: '(max-aspect-ratio: 4/3)',
  };
}

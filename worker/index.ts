import { sceneRedirect } from '../src/app/scene-redirect';
import {
  BASE_PREFIX,
  isCrossOriginAssetPath,
  isHashedBuildAssetPath,
  resolveAssetCacheControl,
  stripBasePrefix,
} from './asset-policy';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Canonicalize `/vitrine` (and preview root `/`) to `/vitrine/` so relative URLs and
    // Vite's `/vitrine/` asset base resolve cleanly without broken links.
    if (url.pathname === BASE_PREFIX || url.pathname === '/') {
      const redirectUrl = new URL(url.toString());
      redirectUrl.pathname = `${BASE_PREFIX}/`;
      return Response.redirect(redirectUrl.toString(), 308);
    }

    const strippedPath = stripBasePrefix(url.pathname);
    if (strippedPath === null) {
      return new Response('Not Found', { status: 404 });
    }

    // The asset binding canonicalizes HTML paths relative to its own root,
    // which would drop the public mount point when followed through the proxy.
    const redirect = sceneRedirect(strippedPath);
    if (redirect && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(null, {
        status: 308,
        headers: { Location: BASE_PREFIX + redirect + url.search },
      });
    }

    if (request.method === 'OPTIONS' && isCrossOriginAssetPath(strippedPath)) {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Max-Age': '86400',
          'Cross-Origin-Resource-Policy': 'cross-origin',
        },
      });
    }

    const assetUrl = new URL(url.toString());
    assetUrl.pathname = strippedPath;

    const assetRequest = new Request(assetUrl.toString(), request);
    const response = await env.ASSETS.fetch(assetRequest);

    const cacheControl = resolveAssetCacheControl(strippedPath);
    if (
      (response.ok || response.status === 304) &&
      cacheControl !== null &&
      !(response.headers.get('content-type') ?? '').includes('text/html')
    ) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', cacheControl);
      if (isHashedBuildAssetPath(strippedPath)) {
        // The external rewrite can replay a cached zstd bundle to clients that only accept br/gzip.
        // Leave compression to Cloudflare and keep the browser's immutable cache.
        headers.set('Vercel-CDN-Cache-Control', 'no-store');
        const vary = headers
          .get('Vary')
          ?.split(',')
          .map((field) => field.trim().toLowerCase());
        if (!vary?.includes('*') && !vary?.includes('accept-encoding')) {
          headers.append('Vary', 'Accept-Encoding');
        }
      }
      headers.set('Access-Control-Allow-Origin', '*');
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
      headers.set('Timing-Allow-Origin', '*');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  },
} satisfies ExportedHandler<Env>;

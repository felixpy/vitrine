const BASE_PREFIX = '/vitrine';
const HASHED_BUILD_ASSET_RE = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const REVALIDATED_ASSET_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=86400';

export function stripBasePrefix(pathname: string): string | null {
  if (pathname === `${BASE_PREFIX}/`) {
    return '/';
  }
  if (pathname.startsWith(`${BASE_PREFIX}/`)) {
    return pathname.slice(BASE_PREFIX.length);
  }
  return null;
}

export function isHashedBuildAssetPath(strippedPath: string): boolean {
  return HASHED_BUILD_ASSET_RE.test(strippedPath);
}

export function isCrossOriginAssetPath(strippedPath: string): boolean {
  return strippedPath.startsWith('/assets/') || strippedPath.startsWith('/previews/');
}

export function resolveAssetCacheControl(strippedPath: string): string | null {
  if (isHashedBuildAssetPath(strippedPath)) {
    return IMMUTABLE_CACHE_CONTROL;
  }
  if (isCrossOriginAssetPath(strippedPath)) {
    return REVALIDATED_ASSET_CACHE_CONTROL;
  }
  return null;
}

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

    // Apply differentiated edge cache + CORS headers so `felixpy.com/vitrine` can fetch
    // static 3D assets directly from Cloudflare Edge without a Vercel proxy hop:
    // - Vite content-hashed build assets (`/assets/<name>-<hash>.<ext>`) are cached immutably.
    // - Unhashed scene assets (`/assets/<slug>/...`) and previews (`/previews/...`) use SWR.
    const cacheControl = resolveAssetCacheControl(strippedPath);
    if (
      response.ok &&
      cacheControl !== null &&
      !(response.headers.get('content-type') ?? '').includes('text/html')
    ) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', cacheControl);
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

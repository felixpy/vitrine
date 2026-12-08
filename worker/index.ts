const BASE_PREFIX = '/vitrine';

function stripBasePrefix(pathname: string): string | null {
  if (pathname === `${BASE_PREFIX}/`) {
    return '/';
  }
  if (pathname.startsWith(`${BASE_PREFIX}/`)) {
    return pathname.slice(BASE_PREFIX.length);
  }
  return null;
}

function isImmutableAssetPath(strippedPath: string): boolean {
  return (
    strippedPath.startsWith('/assets/') ||
    strippedPath.startsWith('/draco/') ||
    strippedPath.startsWith('/previews/')
  );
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

    if (request.method === 'OPTIONS' && isImmutableAssetPath(strippedPath)) {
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

    // Apply immutable edge cache + CORS headers for static 3D assets so `felixpy.com/vitrine`
    // can fetch GLB/WebP/Draco directly from Cloudflare Edge without a Vercel proxy hop.
    if (response.ok && isImmutableAssetPath(strippedPath)) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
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

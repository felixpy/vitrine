# Architecture

Most of Vitrine's architecture lives directly in typed code and config (`src/app/scene-registry.ts`, `src/components/SceneShell.tsx`, `src/engine/three/ThreeWebGPUViewport.tsx`, `vite.config.ts`, `wrangler.jsonc`, `worker/index.ts`, and `scripts/verify-repo.mjs`). This file documents only the cross-layer design intent and external deployment topology that cannot be derived from local code alone.

## Layer boundaries (enforced by `pnpm verify`)

- `src/app/` — shell routing, subpath URL helpers (`withBaseUrl`), registries, media hooks, and `ThemeContext`.
- `src/components/` & `src/pages/` — gallery chrome, `SceneShell` + `src/components/shell/` (`?clean=1`, `window.__STAGE__`, top bar, overlays), and `src/components/inspector/` (Studio Inspector).
- `src/engine/` — reusable, scene-agnostic Three.js WebGPU/TSL (`atmosphere/`, `volumetric-water/`, `asset-loader.ts`, `procedural-bump.ts`) and Web Audio (`core/soundscape/`) toolkit; cannot depend on `src/scenes/` or `src/pages/`.
- `src/scenes/<slug>/` — self-contained, code-split 3D works discovered automatically via `import.meta.glob`; cannot cross-import other scenes, and non-`ui/` / non-`index.tsx` modules cannot depend on `./ui/*`.

## Cross-repo deployment topology (`felixpy.com/vitrine`)

The production app is deployed as Cloudflare Workers Static Assets (`wrangler.jsonc` + `worker/index.ts`) on Custom Domain `vitrine.felixpy.com` with `VITE_BASE_PATH=/vitrine/`.

The root portfolio site (`felixpy.com`) lives in a separate Vercel repository whose `vercel.json` proxies `/vitrine` and `/vitrine/:path*` to `https://vitrine.felixpy.com/vitrine/...` while keeping root DNS on Vercel. `worker/index.ts` canonicalizes `/vitrine` (and preview root `/`) to `/vitrine/`, strips the `/vitrine` prefix before serving `env.ASSETS`, and applies differentiated edge cache + CORS headers: `public, max-age=31536000, immutable` for top-level Vite content-hashed build assets (including Vite-bundled Three.js Draco WASM/wrapper assets, with no `public/draco/` directory) and `public, max-age=300, stale-while-revalidate=86400` for unhashed `/assets/<slug>/...` scene bundles/textures and `/previews/...` (skipping `text/html` SPA fallbacks).

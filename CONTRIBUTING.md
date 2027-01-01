# Contributing to Vitrine

[Code of conduct](CODE_OF_CONDUCT.md)

## Report a bug or propose a work

Search [existing issues](https://github.com/felixpy/vitrine/issues) first, then open a [bug report or feature request](https://github.com/felixpy/vitrine/issues/new/choose). English and Simplified Chinese are both welcome.

For rendering or visual bugs, include the scene name or URL, steps to reproduce, expected and actual behavior, browser + GPU + OS details, and a screenshot or short clip.

## Add or modify a 3D work

1. Follow the [local setup instructions](README.md#run-locally), then scaffold a scene with `pnpm new:scene <slug> --engine=three`.
2. Run `node scripts/capture-previews.mjs <slug>` for the hover poster and video, then add `--social` for the 1200 × 630 scene card. Set `PREVIEW_BASE_URL` to use a different local server.
   Poster capture refreshes the nine covers in both READMEs. To refresh them without recording, run `node scripts/featured-works.mjs`. Use `docs/previews/<slug>.webp` for a custom 16:10 cover. For a collection, use `docs/previews/<slug>/<work-id>.webp` to link directly to a work. Frame the artwork to fill the cover without stretching it.
3. Follow [AGENTS.md](AGENTS.md) and Conventional Commits (enforced by Husky + `commitlint` + CI).

## Verify before opening a pull request

```sh
pnpm format:check && pnpm lint && pnpm lint:py && pnpm typecheck && pnpm test && pnpm verify && pnpm build
```

For visual changes, verify live WebGPU rendering in Chrome across Day and Night gallery themes and attach before-and-after screenshots or recordings in the pull request.

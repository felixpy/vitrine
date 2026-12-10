# Contributing to Vitrine

[Code of conduct](CODE_OF_CONDUCT.md)

## Report a bug or propose a work

Search [existing issues](https://github.com/felixpy/vitrine/issues) first, then open a [bug report or feature request](https://github.com/felixpy/vitrine/issues/new/choose). English and Simplified Chinese are both welcome.

For rendering or visual bugs, include the scene name or URL, steps to reproduce, expected and actual behavior, browser + GPU + OS details, and a screenshot or short clip.

## Add or modify a 3D work

1. Use Node.js 22+ and `pnpm` (`pnpm install && pnpm dev`). Scaffold new scenes with `pnpm new:scene <slug> --engine=three`.
2. Re-capture hover previews after visual changes: `node scripts/capture-previews.mjs <slug>`.
3. Follow [AGENTS.md](AGENTS.md) and Conventional Commits (enforced by Husky + `commitlint` + CI).

## Verify before opening a pull request

```sh
pnpm format:check && pnpm lint && pnpm typecheck && pnpm verify && pnpm build
```

For visual changes, verify live WebGPU rendering in Chrome across Day and Night gallery themes and attach before-and-after screenshots or recordings in the pull request.

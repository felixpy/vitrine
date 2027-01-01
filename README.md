<div align="center">

<img src="docs/badges/mark.svg" alt="Vitrine" width="52" height="52" />

# Vitrine

**Real-time worlds, rendered live.**

✨ [Live Gallery](https://felixpy.com/vitrine) · 🪄 [Agent Skills](https://felixpy.com/vitrine/skills)

[![CI](https://github.com/felixpy/vitrine/actions/workflows/ci.yml/badge.svg?event=push)](https://github.com/felixpy/vitrine/actions/workflows/ci.yml)
[![Agent Skills](docs/badges/skills.svg)](https://felixpy.com/vitrine/skills)
[![Three.js WebGPU + TSL](docs/badges/threejs.svg)](https://threejs.org/)
[![License: MIT](docs/badges/license.svg)](LICENSE)
[![X @gofelixpy](docs/badges/x.svg)](https://x.com/gofelixpy)

🇺🇸 **English** · 🇨🇳 [简体中文](README.zh-CN.md)

</div>

**Vitrine** is a gallery of interactive 3D scenes and living paintings built with Three.js, WebGPU and TSL.

## Featured works

<!-- featured-works -->
<p align="center">
  <a href="https://felixpy.com/vitrine/scenes/three-tableaux?work=where-heaven-rests" title="Where Heaven Rests"><img src="docs/previews/three-tableaux/where-heaven-rests.webp" width="32%" alt="Where Heaven Rests" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-tableaux?work=a-bend-in-june" title="A Bend in June"><img src="docs/previews/three-tableaux/a-bend-in-june.webp" width="32%" alt="A Bend in June" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-lights-out" title="Lights Out"><img src="docs/previews/three-lights-out.webp" width="32%" alt="Lights Out" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-jade-capital" title="Jade Capital"><img src="docs/previews/three-jade-capital.webp" width="32%" alt="Jade Capital" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-stormglass" title="Stormglass"><img src="docs/previews/three-stormglass.webp" width="32%" alt="Stormglass" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-cirrus-flight" title="Cirrus SR22T G7 — Real-Earth Flight"><img src="docs/previews/three-cirrus-flight.webp" width="32%" alt="Cirrus SR22T G7 — Real-Earth Flight" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-leopard-battlefield" title="Leopard 2A7V — Urban Combat"><img src="docs/previews/three-leopard-battlefield.webp" width="32%" alt="Leopard 2A7V — Urban Combat" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-impossible-portals" title="Impossible Portal Station"><img src="docs/previews/three-impossible-portals.webp" width="32%" alt="Impossible Portal Station" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-snowy-river" title="Solitary Angler on Snowy River"><img src="docs/previews/three-snowy-river.webp" width="32%" alt="Solitary Angler on Snowy River" /></a>
</p>
<!-- /featured-works -->

<p align="center"><a href="https://felixpy.com/vitrine">View all works →</a></p>

## Open-source Agent Skills

Vitrine includes [five standalone agent skills](skills/README.md) for real-time 3D. Each helps you decide what to build and how to judge the result. The examples adapt to your tools and delivery requirements.

```sh
npx skills add felixpy/vitrine
```

| Skill                                                              | Role         | Summary                                                                            |
| ------------------------------------------------------------------ | ------------ | ---------------------------------------------------------------------------------- |
| [`vitrine-director`](skills/vitrine-director/SKILL.md)             | Direction    | Develop an idea, stage it across views and refine the experience through critique. |
| [`vitrine-blender`](skills/vitrine-blender/SKILL.md)               | Blender      | Build and bake assets, then check scale, surfaces and motion after export.         |
| [`vitrine-threejs-webgpu`](skills/vitrine-threejs-webgpu/SKILL.md) | WebGPU + TSL | Choose how to render light, materials and motion within the available GPU budget.  |
| [`vitrine-soundscape`](skills/vitrine-soundscape/SKILL.md)         | Web Audio    | Design sounds that respond to motion, space and the listener’s point of view.      |
| [`vitrine-visual-qa`](skills/vitrine-visual-qa/SKILL.md)           | QA & Capture | Compare live views, diagnose visual defects and verify the final recording.        |

Browse online at [felixpy.com/vitrine/skills](https://felixpy.com/vitrine/skills) or read [skills/README.md](skills/README.md) for the routing map and bundled audit scripts.

## Run locally

Use `pnpm` and the Node.js version in [`.nvmrc`](.nvmrc) to match CI.

```sh
pnpm install
pnpm dev
```

Open `http://localhost:5173/` in a WebGPU-capable browser (Chrome / Edge / Safari Technology Preview). Some works also support WebGL2 as a fallback.

```sh
pnpm format:check   # Oxfmt formatting check
pnpm lint           # Oxlint static analysis
pnpm typecheck      # TypeScript strict check
pnpm build          # Production build -> dist/
```

## Contribute & License

See [docs/architecture.md](docs/architecture.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [AGENTS.md](AGENTS.md) before opening a pull request. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

Released under the [MIT License](LICENSE) © 2026 [Felix Yang](https://felixpy.com) ([GitHub](https://github.com/felixpy) · [@gofelixpy](https://x.com/gofelixpy)).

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

**Vitrine** is an interactive WebGPU gallery of self-contained 3D scenes, procedural TSL shaders, planar reflections, and GPU particle compute running directly in the browser.

## Featured works

| Preview                                                                                                                                                                                   | Work                                                                                              | Summary                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [<img src="docs/previews/three-cirrus-flight.webp" width="220" alt="Cirrus SR22T G7 — Real-Earth Flight animated preview" />](https://felixpy.com/vitrine/scenes/three-cirrus-flight)     | [**Cirrus SR22T G7 — Real-Earth Flight**](https://felixpy.com/vitrine/scenes/three-cirrus-flight) | 12 km real-Earth 4K satellite Alps, Fjords, SF Bay & 50 ocean islands in a 151k-tri 2024 G7 cockpit with 5 weather regimes (incl. Supercell & IMC Blind) and live cabin radio. |
| [<img src="docs/previews/three-leopard-battlefield.webp" width="220" alt="Leopard 2A7V — Urban Combat animated preview" />](https://felixpy.com/vitrine/scenes/three-leopard-battlefield) | [**Leopard 2A7V — Urban Combat**](https://felixpy.com/vitrine/scenes/three-leopard-battlefield)   | A nocturnal intersection alive with ricochets, 120mm recoil, and sodium glow.                                                                                                  |
| [<img src="docs/previews/three-impossible-portals.webp" width="220" alt="Impossible Portal Station animated preview" />](https://felixpy.com/vitrine/scenes/three-impossible-portals)     | [**Impossible Portal Station**](https://felixpy.com/vitrine/scenes/three-impossible-portals)      | A turning brass doorway bridging midnight Tokyo and sunlit autumn Kyoto.                                                                                                       |
| [<img src="docs/previews/three-snowy-river.webp" width="220" alt="Solitary Angler on Snowy River animated preview" />](https://felixpy.com/vitrine/scenes/three-snowy-river)              | [**Solitary Angler on Snowy River**](https://felixpy.com/vitrine/scenes/three-snowy-river)        | A panda angler adrift on crystal winter water beside a lantern-lit cottage.                                                                                                    |

_More worlds are on the workbench — ★ Star this repo or follow [@gofelixpy](https://x.com/gofelixpy) for upcoming exhibitions._

## Open-source Agent Skills

The craft behind Vitrine is packaged as **5 standalone, repo-agnostic Agent Skills** under [skills/](skills/README.md) — covering clean-room direction, headless Blender 5.x pipelines, Three.js WebGPU + TSL & LookDev, procedural & hybrid Web Audio, and perceptual visual QA with locked 60fps virtual cinematography:

```sh
npx skills add felixpy/vitrine
```

| Skill                                                              | Role         | Summary                                                                                            |
| ------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------------------------------------- |
| [`vitrine-director`](skills/vitrine-director/SKILL.md)             | Orchestrator | Clean-room ideation, capability-boundary honesty, unconstrained sourcing, and adaptive budgets.    |
| [`vitrine-blender`](skills/vitrine-blender/SKILL.md)               | Blender 5.x  | Headless Python modeling, 4-view EEVEE pre-flight, Cycles bakes, Draco GLB export, and mesh QA.    |
| [`vitrine-threejs-webgpu`](skills/vitrine-threejs-webgpu/SKILL.md) | WebGPU + TSL | TSL node materials, calibrated AgX LookDev, optical water, volumetric clouds, NPR, and physics.    |
| [`vitrine-soundscape`](skills/vitrine-soundscape/SKILL.md)         | Web Audio    | Procedural ambience and foley, hybrid live or external audio, IR reverb, and loudness mastering.   |
| [`vitrine-visual-qa`](skills/vitrine-visual-qa/SKILL.md)           | QA & Capture | 0.5-second perceptual QA, ruthless subtraction, CDP audits, lens optics, and 60fps BT.709 capture. |

Browse online at [felixpy.com/vitrine/skills](https://felixpy.com/vitrine/skills) or read [skills/README.md](skills/README.md) for the routing map and bundled audit scripts.

## Run locally

Use Node.js 22+ and `pnpm`.

```sh
pnpm install
pnpm dev
```

Open `http://localhost:5173/` in a WebGPU-capable browser (Chrome / Edge / Safari Technology Preview; WebGL2 fallback is automatic).

```sh
pnpm format:check   # Oxfmt formatting check
pnpm lint           # Oxlint static analysis
pnpm typecheck      # TypeScript strict check
pnpm build          # Production build -> dist/
```

## Contribute & License

See [docs/architecture.md](docs/architecture.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [AGENTS.md](AGENTS.md) before opening a pull request. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

Released under the [MIT License](LICENSE) © 2026 [Felix Yang](https://felixpy.com) ([GitHub](https://github.com/felixpy) · [@gofelixpy](https://x.com/gofelixpy)).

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

| Preview                                                                                                                                                                                   | Work                                                                                              | Summary                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [<img src="docs/previews/three-lights-out.webp" width="220" alt="Naiwa scrolling beside a mechanical alarm clock" />](https://felixpy.com/vitrine/scenes/three-lights-out)                | [**Lights Out**](https://felixpy.com/vitrine/scenes/three-lights-out)                             | Keep tapping to keep Naiwa awake. Stop and the alarm clock tucks him in.                    |
| [<img src="docs/previews/three-jade-capital.webp" width="220" alt="Jade stair above the clouds" />](https://felixpy.com/vitrine/scenes/three-jade-capital)                                | [**Jade Capital**](https://felixpy.com/vitrine/scenes/three-jade-capital)                         | Watch a procession climb through sunlit clouds above five imperial courts.                  |
| [<img src="docs/previews/three-stormglass.webp" width="220" alt="Stormglass lighthouse" />](https://felixpy.com/vitrine/scenes/three-stormglass)                                          | [**Stormglass**](https://felixpy.com/vitrine/scenes/three-stormglass)                             | Walk around the Fresnel lens or fly over moonlit waves breaking against the cliffs.         |
| [<img src="docs/previews/three-cirrus-flight.webp" width="220" alt="Cirrus over the Swiss Alps" />](https://felixpy.com/vitrine/scenes/three-cirrus-flight)                               | [**Cirrus SR22T G7 — Real-Earth Flight**](https://felixpy.com/vitrine/scenes/three-cirrus-flight) | Circle the Jungfrau in a Cirrus SR22T G7 or leave the Swiss Alps behind and fly out to sea. |
| [<img src="docs/previews/three-leopard-battlefield.webp" width="220" alt="Leopard 2A7V — Urban Combat animated preview" />](https://felixpy.com/vitrine/scenes/three-leopard-battlefield) | [**Leopard 2A7V — Urban Combat**](https://felixpy.com/vitrine/scenes/three-leopard-battlefield)   | A nocturnal intersection alive with ricochets, 120mm recoil, and sodium glow.               |
| [<img src="docs/previews/three-impossible-portals.webp" width="220" alt="Impossible Portal Station animated preview" />](https://felixpy.com/vitrine/scenes/three-impossible-portals)     | [**Impossible Portal Station**](https://felixpy.com/vitrine/scenes/three-impossible-portals)      | A turning brass doorway bridging midnight Tokyo and sunlit autumn Kyoto.                    |
| [<img src="docs/previews/three-snowy-river.webp" width="220" alt="Solitary Angler on Snowy River animated preview" />](https://felixpy.com/vitrine/scenes/three-snowy-river)              | [**Solitary Angler on Snowy River**](https://felixpy.com/vitrine/scenes/three-snowy-river)        | A panda angler adrift on crystal winter water beside a lantern-lit cottage.                 |

**Lights Out** loops on its own. Tap anywhere in the scene or press `Enter` for a punch. Keep tapping for a combo. Once the last punch finishes and you have stopped tapping for 0.8 seconds, Naiwa falls back on the pillow. Drag to orbit and scroll or pinch to zoom. Press `1`–`5` for the bedside, diorama, pillow, clock and overhead views. Press `C` to pull back the duvet, show the skeleton, adjust the lighting or mix music, effects and ambience separately. Sound starts after your first interaction. The score keeps its tempo during a flurry. Press `M` to mute or unmute. The alarm clock shows local time from 22:00 through 04:59 and 02:17 during the day. It stays lit through every punch.

The trophy shows total hits and the best combo saved in this browser. Only punches you trigger count. A combo ends when Naiwa lands on the pillow. Three stars circle Naiwa at 5 hits. At 10, Naiwa gets dizzier. At 25, five stars appear. Reach 100 to earn a crown.

Open the trophy and choose **Share** to make a 1080 × 1350 PNG of your best combo. Keep the bedside view or choose **Combo moment** for artwork matching your record. Total hits are optional. Save the image or use **Share image** if your browser supports file sharing.

Christmas, New Year and Lunar New Year decorations appear three days before each holiday and stay through the day itself. Throughout those four days, the third hit of each combo opens a gift, flips the calendar or reveals a red envelope with a holiday greeting. Press `C` and open **Holiday preview** to try it anytime.

**Jade Capital** opens on a marble gallery. Press `R` then `2` to glimpse the Kun in the clouds beside the stair, `3` for cranes at the moon gate or `R` then `0` for the tail sinking into the mist. Hold the left mouse button and drag to look around. Release to hold the view or select the current view to recenter. The first ten views use `1`–`9` and `0` in order. Press `P` to see Taiwei framed by the pine on the terrace. Use `←` / `→`, double-click or swipe to switch views. `T` toggles a ten-second slideshow. Press `C` to adjust cloud drift, whale starlight and translucency independently. See the [studio notes](studio/three-jade-capital/README.md) for assets and bake commands.

**Alpine flight demo.** Start at 12,000 m southeast of the Jungfrau. Follow the seven-waypoint circuit or take control with `A` / `D` or `Q` / `E` (rudder). Tap `A` / `D` for a small correction, hold to bank and release to level the wings. Use `W` / `S` for speed, `P` for autopilot and `1`–`5` for cameras. Press `2` for the cockpit.

AWS Terrain Tiles and Esri World Imagery supply the Swiss landscape. A fictional coast surrounds the only land in this demo. Fly out in any direction for open ocean, or press `R` to return to the starting point. Flight dynamics, instruments and weather are simulated.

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

Open `http://localhost:5173/` in a WebGPU-capable browser (Chrome / Edge / Safari Technology Preview). Jade Capital requires WebGPU. Scenes with a WebGL2 fallback switch automatically.

```sh
pnpm format:check   # Oxfmt formatting check
pnpm lint           # Oxlint static analysis
pnpm typecheck      # TypeScript strict check
pnpm build          # Production build -> dist/
```

## Contribute & License

See [docs/architecture.md](docs/architecture.md), [CONTRIBUTING.md](CONTRIBUTING.md), and [AGENTS.md](AGENTS.md) before opening a pull request. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).

Released under the [MIT License](LICENSE) © 2026 [Felix Yang](https://felixpy.com) ([GitHub](https://github.com/felixpy) · [@gofelixpy](https://x.com/gofelixpy)).

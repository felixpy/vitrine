# 3D Craft Agent Skills

Five open-source agent skills that take any real-time 3D vision — from a quick shader sketch or
stylized world to a first-person architectural interior, embodied vehicle simulation, orbital space
scene, or mastered 60 fps showcase — from a one-sentence idea to a live build or video. They are
engine-agnostic in spirit with deep, verified recipes for Three.js WebGPU + TSL and headless
Blender 5.x.

## Install

```bash
npx skills add felixpy/vitrine
```

The installer copies the `skills/` folders into your agent's skills directory. Each skill is
self-contained and uses progressive disclosure: a focused `SKILL.md` entry point, on-demand
`references/` (read only what matches the current task), executable `scripts/`, and outcome-based
`evals/evals.json` specifications (any paths in `files` such as `qa/hero.webp`,
`exports/showcase.mp4`, or `assets/sample-scene/scene.glb` are synthetic placeholder fixtures for
eval runners, not committed binaries).

## Unhobbled Craft Principles

These five skills encode hard-won real-time 3D invariants without boxing frontier models into
bureaucratic checklists or a single scene archetype:

- **Clean-room ideation:** Brainstorm from first principles (human desire, visceral presence,
  subject-driven camera and scale) before inspecting existing gallery scenes, avoiding accidental
  cloning of miniature dioramas.
- **Unconstrained modality & adaptive budgets:** Combine procedural synthesis, open real-world
  data/streams, and external sculpted assets as the subject demands — bounded by real runtime frame
  pacing, VRAM, and cold-start latency rather than a one-size-fits-all offline limit.
- **Capability-boundary honesty:** State upfront what headless Python `bmesh` excels at
  (hard-surface vehicles, architecture, mechanisms, botanicals, stylized forms) vs. where it breaks
  (photorealistic articulated mammals/humans) and pivot modality instead of shipping plastic
  primitives.
- **Gate #0 — 0.5-second perceptual veto & ruthless subtraction:** Inspect targeted live WebGPU
  screenshots directly beside real reference images; any secondary effect or mode that still looks
  fake is deleted 100% rather than shipped weak at 70%.

## Capability Map

| Skill                                                       | Role                    | Highlights                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`vitrine-director`](vitrine-director/SKILL.md)             | Orchestrator & Ideation | Clean-room first-principles ideation, capability-boundary honesty, unconstrained modality, adaptive `sketch` vs `production` flow, simulation & game-feel UX                                                                                                                                |
| [`vitrine-blender`](vitrine-blender/SKILL.md)               | Blender 5.x             | `bmesh` capability boundaries, photo-anchored 4-view headless EEVEE pre-flight, Cycles high→low bakes, armatures/NLA, WebP/KTX2, Draco/Meshopt GLB export, scale-adaptive budget & mesh QA scripts                                                                                          |
| [`vitrine-threejs-webgpu`](vitrine-threejs-webgpu/SKILL.md) | WebGPU, TSL & LookDev   | `three@0.187.0` WebGPU/TSL invariants, calibrated PBR/AgX LookDev & post-OETF TPDF dither, optical water, multi-scattered volumetric atmosphere, compute particles, NPR/toon, Rapier physics, skeletal animation, strict GPU disposal                                                       |
| [`vitrine-soundscape`](vitrine-soundscape/SKILL.md)         | Web Audio               | Procedural physical ambience and foley plus hybrid live/external audio support, convolution IR reverb, W3C compressor auto-makeup gain compensation, click-free ramps, `OfflineAudioContext` & `ebur128` mastering                                                                          |
| [`vitrine-visual-qa`](vitrine-visual-qa/SKILL.md)           | Visual QA & Capture     | Gate #0 0.5-second reference-anchored perceptual critique, ruthless subtraction, zero-dependency CDP screenshot/perf/remount CLI (`capture_stage.mjs`), pixel/banding/flicker audits, subject-driven lens optics, Stage Protocol (`window.__STAGE__`), locked 60 fps BT.709 video mastering |

## How the Skills Route

```mermaid
flowchart LR
  U["One-sentence idea"] --> D["vitrine-director"]
  D -->|"Assets & baking"| B["vitrine-blender"]
  D -->|"WebGPU, TSL & LookDev"| T["vitrine-threejs-webgpu"]
  D -->|"Audio & foley"| S["vitrine-soundscape"]
  B --> T
  T --> Q["vitrine-visual-qa"]
  S --> Q
  Q -- "perceptual / asset fix" --> B
  Q -- "shader / LookDev / perf fix" --> T
  Q -- "mix / loudness fix" --> S
  Q -- "Gate #0 + audits pass" --> M["Live build & 60fps master"]
```

Every skill also works standalone: ask a TSL shader question and only `vitrine-threejs-webgpu`
loads; ask to audit a live scene or master an MP4 and only `vitrine-visual-qa` runs.

## Bundled Scripts

| Script                                            | Runtime     | Purpose                                                                                                                                                     |
| ------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitrine-blender/scripts/check_glb_budget.py`     | Python 3.9+ | Audit a scene asset folder against scale-adaptive size presets (`diorama` / `hero` / `world`) and flag uncompressed or stray files                          |
| `vitrine-blender/scripts/check_mesh_quality.py`   | Blender 5.x | 6-dimension static `.blend` audit: topology, transforms/scale, UVs, texel-density ratio, vertex-color/AO hygiene, polycount                                 |
| `vitrine-blender/scripts/check_grounding.py`      | Blender 5.x | Raycast visible supports inside Blender to catch floating or deeply interpenetrating meshes                                                                 |
| `vitrine-threejs-webgpu/scripts/check_webgpu.mjs` | Node 22+    | Zero-dependency static audit for deprecated Three.js WebGPU/TSL APIs, `PointLight.castShadow`, inverted WGSL `smoothstep`, `bumpMap()`, and Web Audio traps |
| `vitrine-visual-qa/scripts/capture_stage.mjs`     | Node 22+    | Zero-dependency Chrome CDP CLI: deterministic `window.__STAGE__` screenshots, console/GPU error check, WebGPU/frame p95, and 3× remount disposal probe      |
| `vitrine-visual-qa/scripts/image_audit.py`        | Python 3.9+ | Automated histogram clipping, `#000000` void (`--allow-black-backdrop` for space), smooth-gradient banding, and temporal flicker heatmap                    |
| `vitrine-visual-qa/scripts/contact_sheet.py`      | Python 3.9+ | Timestamped 4×2 visual contact sheet + `ffprobe` mastering spec audit (H.264 High@4.2, `yuv420p`, TV-range BT.709, CFR, `+faststart`)                       |

All scripts print usage with `--help`, support `--json`, and exit non-zero on failure.

## Requirements

- Any agent runtime supporting the Agent Skills format (`SKILL.md` with YAML frontmatter).
- Optional tools used by specific skills: Blender 5.x (`vitrine-blender`), Node 22+ with a
  WebGPU-capable Chrome (`vitrine-visual-qa`), and FFmpeg/`ffprobe` (`vitrine-visual-qa`,
  `vitrine-soundscape`).

## License

MIT, same as the repository.

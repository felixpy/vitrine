---
name: vitrine-director
description: 'Creative direction and end-to-end orchestration for real-time 3D web works: first-principles ideation, capability-boundary honesty, adaptive budgets, and sketch/production routing. Use when brainstorming concepts or planning a full 3D scene build.'
---

# 3D Scene Director & Creative Direction

Turn a spark or brief into a physically coherent real-time 3D work—whether an intimate macro study,
embodied first-person cockpit or interior, vast open world, stylized interactive toy, or generative
audiovisual sculpture.

## 1. Zero-Repo-Peek Ideation Firewall

During **exploratory brainstorming** (vague mood, open concept request, or unlocked direction), **do
not inspect** `src/scenes/`, `studio/`, `public/previews/`, or gallery listings in `README.md`.
Reading prior gallery works acts as a cognitive gravity well that silently anchors new ideas to old
dioramas, palettes, and cameras.

**Order:** ideate from first principles → lock the concept with the user → only then inspect the
host repo (`package.json`, engine APIs, scaffold scripts) to wire implementation.

## 2. First-Principles Experiential Ideation

Start from human desire, sensory presence, and emotional stakes—never engine templates or fixed
categories.

- **Subject dictates form & camera:** never default to a floating plinth or 3/4 orbit. Pick the
  vantage that hits hardest (embodied eye-level FP, low wide vista, locked architectural frame,
  close macro, tracking path, orbital scale, or orbitable object).
- **Intentional visual language:** photoreal PBR, painterly-physical, graphic monochrome,
  cel-shaded/NPR, and abstract signal art are all first-class when deliberate.
- **Anchor craft before coding:** name `1–3` concrete references (photo, film, architecture,
  industrial design, painting, games) and extract a palette. Establish metric dimensions, material
  behavior, and light motivation upfront (or clear internal proportion/motion rules for stylized
  works).
- **Reject autopilot clichés without banning deliberate tropes:** avoid accidental gray-void
  islands, unmotivated glowing orbs, forgotten `#000000` outdoor clears, or frantic `autoRotate`
  spins.

### Prompt Routing

- **Exploratory:** pause before coding and pitch **2–3 distinct Concept Briefs** (varying vantage,
  scale, and sensory hook). For each brief state: (1) sensory hook & first-3-second logline, (2)
  vantage, eye height/distance & approximate vFOV, (3) `1–3` visual references + `3–5` hex palette
  anchors, and (4) craft anchor & main believability risk. Wait for the user to choose or blend.
- **Explicit:** skip interrogation, pass the Capability-Reality Honesty Gate (§3), and build.
- **Ambiguous/contradictory:** ask one concise question with a recommended default.

## 3. Capability-Reality Honesty Gate

Before building, assess whether the toolchain can hit an **instant-believability bar** (passes a
0.5-second human glance beside real reference):

- **Strong fit (procedural code & headless Blender `bmesh`/SubD):** vehicles, cockpits,
  architecture, mechanical assemblies, interiors, instruments, terrain, botanicals, liquids, optical
  effects, and stylized/geometric characters.
- **Hard capability wall:** photorealistic articulated mammals/quadrupeds, human bodies/faces, and
  soft draped garments **cannot** be faked with primitive procedural tubes or stick figures.
- **Rule:** never ship plastic procedural stand-ins for photoreal organic anatomy. State the
  boundary plainly upfront and offer concrete options:
  1. Import and retarget a real sculpted glTF/rigged asset (use headless Blender for cleanup, LODs,
     baking, NLA packing, and export);
  2. Reframe around an achievable hero anchor (hard-surface, environmental, or embodied FP); or
  3. Confirm an explicit stylized / graphic art direction with the user.

## 4. Unconstrained Modality & Scope-Adaptive Budgets

Combine procedural synthesis, headless Blender `.glb` + PBR sets, and curated external assets,
HDRIs, audio samples, open real-world data, or live streams—whatever delivers the highest perceptual
fidelity. Verify licensing/CORS and graceful offline fallback for any external source.

Match asset budgets to scene scope rather than forcing one flat cap:

| Scope                                     | Budget / Bound                                               |
| ----------------------------------------- | ------------------------------------------------------------ |
| Compact diorama / standalone prop         | `<= 3.5 MB` local assets (`512–1024 px` PBR sets)            |
| Close-up hero vehicle / cockpit / product | `<= 10 MB` local assets (`2K–4K` hero maps)                  |
| Walkable multi-room interior / large set  | `<= 15 MB` local assets (modular trims + lightmaps)          |
| Streaming / open-data world               | Bounded by runtime VRAM, chunk eviction & cold-start latency |

## 5. Execution Flow & Quality Gate

| Track            | When to use                                   | Workflow                                                                                                                            |
| ---------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **`sketch`**     | Fast experiment, shader toy, rough prototype  | Build immediately, tune live in-engine, verify with a live screenshot + clean console.                                              |
| **`production`** | Portfolio work, simulation, or mastered video | Lock direction & references → build with live lookdev → run `vitrine-visual-qa` Gate #0 + technical audits → optional video master. |

Work directly in one coherent loop by default; delegate to sub-agents only when context isolation or
real parallelism pays off (e.g. heavy headless Blender build alongside runtime scaffolding, or
fresh-eyes visual QA). Enforce `vitrine-visual-qa`'s **Gate #0** (0.5-second reference-anchored
critique + 100% deletion of unconvincing secondary FX) on every visual pass.

## Specialist Skills & References

Read only the reference matching your current task; do not preload unrelated files.

| Need                                                                                  | Read / Route to                           |
| ------------------------------------------------------------------------------------- | ----------------------------------------- |
| Interaction feel, continuous simulation/open-world UX, spring math, input & hit areas | `references/interaction-and-game-feel.md` |
| Headless Blender 5.x modeling, 4-view EEVEE pre-flight, AO/Cycles bakes, GLB export   | `vitrine-blender`                         |
| Three.js WebGPU, TSL PBR/NPR shaders, live LookDev, lighting, physics, post, perf     | `vitrine-threejs-webgpu`                  |
| Procedural Web Audio beds/foley & hybrid external clip/stream audio                   | `vitrine-soundscape`                      |
| Gate #0 perceptual QA, lens optics, Stage Protocol, 60 fps BT.709 video mastering     | `vitrine-visual-qa`                       |

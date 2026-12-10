---
name: vitrine-director
description: 'Creative direction and end-to-end execution for real-time 3D works — from exploratory first-principles ideation to interactive WebGPU scenes, continuous simulations, and mastered showcase videos. Use when: brainstorming 3D concepts, planning a new 3D work, or orchestrating a full scene build across assets, rendering, audio, and visual QA. Not for: an isolated shader/lookdev fix (use vitrine-threejs-webgpu), standalone Blender scripting (use vitrine-blender), audio-only synthesis (use vitrine-soundscape), or standalone QA/capture (use vitrine-visual-qa).'
---

# 3D Scene Director & Creative Direction

Turn a spark or brief into a memorable, physically coherent real-time 3D work—whether an intimate
macro study, an embodied first-person cockpit or interior, a vast open world, a stylized interactive
toy, or a generative audiovisual sculpture.

## 1. Zero-Repo-Peek Ideation Firewall

During **exploratory brainstorming** (when the user gives a vague mood, asks for concept ideas, or
has not yet locked a direction), **do not inspect** `src/scenes/`, `studio/`, `public/previews/`, or
gallery listings in `README.md`.

- **Why:** reading existing gallery works before ideating acts as a cognitive gravity well—it
  silently anchors new concepts to prior dioramas, palettes, and camera angles.
- **Order of operations:** ideate from first principles first → lock the concept with the user →
  only then inspect the host repository (`package.json`, engine APIs, scaffold scripts) to wire the
  implementation cleanly.

## 2. First-Principles Experiential Ideation

Begin with human desire, sensory presence, and emotional stakes—not engine templates or fixed
categories.

- **Let the subject dictate form and camera:** never default to a floating plinth diorama or an
  elevated 3/4 orbit. Choose the vantage that makes the subject hit hardest—embodied eye-level
  first-person, low wide vista, locked-off architectural frame, close macro study, tracking path,
  orbital scale, or orbitable object.
- **Match visual language to intent:** photoreal physical PBR, painterly-physical, graphic
  monochrome, cel-shaded/NPR, or pure abstract signal art are all first-class when intentional.
- **Anchor craft before coding:** name `1–3` concrete visual references from any medium (photography,
  film, architecture, industrial design, painting, games) and extract a deliberate palette. For
  real-world physical subjects, establish key metric dimensions, material behavior, and light
  motivation up front; for stylized or abstract works, establish clear internal proportion and motion
  rules.
- **Avoid autopilot defaults without banning intentional tropes:** reject accidental clichés
  (blocky gray-void islands, unmotivated glowing orbs, forgotten `#000000` outdoor clears, frantic
  `autoRotate` spins), while embracing any of those motifs when purposefully authored with craft.

### Exploratory vs. Explicit Prompts

- **Exploratory** (vague mood/subject or "give me ideas"): pause before writing code and present
  **2–3 genuinely distinct Concept Briefs** (varying vantage, scale, and sensory hook). For each
  option state:
  - **Sensory hook & logline:** what the viewer feels in the first 3 seconds.
  - **Vantage & lens:** camera model, eye height/distance, and approximate vFOV.
  - **Visual references & palette:** `1–3` references and `3–5` anchor hex tones.
  - **Craft anchor & main risk:** the physical or technical detail that makes or breaks believability.
  - Wait for the user to pick (or blend) before scaffolding files.
- **Explicit** (subject, style, or goal is already clear): skip interrogation, verify capability
  honesty (§3), and start building directly.
- **Ambiguous or contradictory:** ask one concise question with a recommended default.

## 3. Capability-Reality Honesty Gate

Before building, honestly assess whether the available toolchain can execute the hero subject to an
**instant-believability bar** (passes a 0.5-second human glance next to real reference).

- **Strong fit for procedural code & headless Blender (`bmesh`/SubD):** vehicles, cockpits,
  architecture, industrial/mechanical assemblies, interiors, instruments, terrain, botanicals,
  liquids, optical effects, and stylized or geometric characters/forms.
- **Hard capability wall:** photorealistic articulated mammals/quadrupeds, human bodies and faces,
  and soft draped garments **cannot** be faked with primitive procedural tubes or stick figures.
- **Rule:** never ship plastic-looking procedural stand-ins for photoreal organic anatomy. If a
  request hits this wall, state the boundary plainly upfront and offer concrete paths:
  1. Import and retarget a real sculpted glTF/rigged asset (using Blender headless scripts for
     cleanup, LODs, baking, NLA packing, and export);
  2. Reframe around a high-craft achievable anchor (hard-surface, environmental, or embodied
     first-person vantage); or
  3. Get explicit user sign-off on a stylized / graphic art direction.

## 4. Unconstrained Modality & Sourcing

There is no rule requiring every scene to be 100% offline procedural synthesis or zero external
assets. Pick the combination that yields the highest perceptual fidelity for the work:

- Procedural geometry, TSL shaders, and synthesized Web Audio where physics and parametric control
  shine;
- Headless Blender `.glb` + PBR texture sets for intricate hard-surface, architectural, or botanical
  craft;
- Curated external 3D models, HDRIs, audio samples, real-world open data, or live streams when real
  data or authored assets deliver realism procedural synthesis cannot match.

Keep external dependencies clean: verify licensing/CORS, provide graceful fallback or clear offline
handling if a network source is unavailable, and stay within real hardware budgets (frame pacing,
VRAM, and cold-start latency).

## 5. Execution Flow & Resource Signals

Match process weight to the user's goal—two simple tracks, zero ceremony:

| Track            | When to use                                               | Workflow                                                                                                                    |
| ---------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **`sketch`**     | Fast experiment, shader toy, rough visual prototype       | Build immediately, tune live in-engine, verify with a live screenshot + clean console.                                      |
| **`production`** | Interactive portfolio work, simulation, or showcase video | Lock direction & references → build with live lookdev → run live perceptual & technical QA → optional preview/video master. |

### Scope-Adaptive Asset Budgets

Choose the budget tier that matches the scope of the work instead of cramming hero craft into a
single flat cap:

- **Compact diorama / standalone prop:** `<= 3.5 MB` local assets (`512–1024 px` PBR sets).
- **Close-up hero vehicle / cockpit / product:** `<= 10 MB` local assets (`2K–4K` hero maps where
  camera inspects closely).
- **Walkable multi-room interior / large set:** `<= 15 MB` local assets (modular trims + lightmaps).
- **Streaming / open-data world:** bounded by runtime VRAM, tile/chunk eviction, and responsive
  cold-start latency.

### Direct Execution vs. Parallel Delegation

Work directly across build, lookdev, audio, and verification by default—one coherent loop using the
specialist skills below outperforms forced org-chart handoffs. Split work to sub-agents only when
context isolation or real parallelism pays off (for example, authoring a heavy headless Blender
asset pack in parallel with runtime scene scaffolding, or running a fresh-eyes final visual QA
critique).

During Build and QA, apply **0.5-second reference-anchored perceptual self-critique** and **ruthless
subtraction**: compare renders directly against real or stylistic references, and delete any
secondary effect or gimmick 100% if it looks fake rather than toning it down to 70% and leaving it
in frame.

## Specialist Skills & References

Read only the reference matching your current task; do not preload unrelated files.

| Need                                                                                  | Read / Route to                           |
| ------------------------------------------------------------------------------------- | ----------------------------------------- |
| Interaction feel, continuous simulation/open-world UX, spring math, input & hit areas | `references/interaction-and-game-feel.md` |
| Headless Blender 5.x modeling, 4-view EEVEE preflight, AO/Cycles bakes, GLB budgets   | `vitrine-blender`                         |
| Three.js WebGPU, TSL PBR/NPR shaders, live LookDev, lighting, physics, post, perf     | `vitrine-threejs-webgpu`                  |
| Procedural Web Audio beds/foley & hybrid real-audio integration                       | `vitrine-soundscape`                      |
| Live Chrome WebGPU perceptual QA, 0.5-sec critique, lens framing, 60 fps mastering    | `vitrine-visual-qa`                       |

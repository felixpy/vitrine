# 3D Craft Agent Skills

Five independently installable skills for directing, building and evaluating real-time 3D.
The entry points describe decisions and observations. Bundled references contain the technical
derivations, example implementations and delivery profiles.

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

## Choose a skill

- [Direction](vitrine-director/SKILL.md) — develop a concept, frame the experience and revise
  the art direction in response to critique.
- [Blender](vitrine-blender/SKILL.md) — construct the asset, bake surface information, protect
  precision and diagnose export loss.
- [Three.js WebGPU](vitrine-threejs-webgpu/SKILL.md) — choose and implement representations for
  light, material, motion, interaction and rendering cost.
- [Soundscape](vitrine-soundscape/SKILL.md) — connect excitation, propagation, listener and mix.
- [Visual QA](vitrine-visual-qa/SKILL.md) — inspect live results, isolate artifacts, compare
  alternatives and verify delivery.

## Photographic rendering

Follow the observed problem. Each linked reference ships with its owning skill. The studies
are evidence for specific techniques. Choosing a different representation leaves the underlying
visual questions intact.

- [Art direction](vitrine-director/references/photographic-direction.md) and
  [calibration](vitrine-threejs-webgpu/references/lookdev-calibration.md) separate scale,
  composition, fabrication, lighting and lens effects.
- [Hybrid light transport](vitrine-threejs-webgpu/references/hybrid-light-transport.md)
  covers static and changing paths, diffuse bounce, occlusion and view-dependent reflections.
- [Participating media](vitrine-threejs-webgpu/references/participating-media.md)
  covers optical thickness, cached visibility, scattering, motion and temporal sampling.
- [Material filtering](vitrine-threejs-webgpu/references/tsl-surface-and-bump.md) and
  [deformation and contact](vitrine-threejs-webgpu/references/deformation-and-contact.md)
  cover detail across scales, inverse queries, contact forces and marks.
- [Controlled comparisons](vitrine-visual-qa/references/controlled-comparisons.md) covers
  matched baselines, independent reference images, timing, tracked regions and repeat drift.

## When the parts work better than the whole

- **The last fix lost something.** [Revisit the creative decision](vitrine-director/references/creative-iteration.md)
  and [check what changed beyond the edit](vitrine-visual-qa/references/perceptual-qa-and-lenses.md#review-a-revision).
- **A striking still is hard to find in use.** Compare [how the moment is staged](vitrine-director/references/photographic-direction.md#stage-a-discovery)
  with [when a viewer can recognize it](vitrine-visual-qa/references/perceptual-qa-and-lenses.md#test-the-opportunity-to-see).
- **The source looks right but the assembled scene fails.** Inspect [joins and clearance](vitrine-blender/references/terrain-cutaways-and-hard-surface.md#inspect-the-assembled-run)
  and [where the decoded data lands](vitrine-blender/references/pipeline-and-export.md#check-the-decoded-correspondence).
- **The illusion breaks on a turn or cut.** Trace [detail across scales and views](vitrine-threejs-webgpu/references/detail-and-continuity.md),
  [sound in flight](vitrine-soundscape/references/web-audio-profile.md#listen-across-a-cut)
  or [the transition that exposed the fault](vitrine-visual-qa/references/capture-profile.md#turn-a-fix-into-a-regression-test).

## Implementation profiles

The [r187 notes](vitrine-threejs-webgpu/references/three-r187.md),
[Blender 5.x profile](vitrine-blender/references/blender-5-profile.md),
[Web Audio profile](vitrine-soundscape/references/web-audio-profile.md) and
[capture profile](vitrine-visual-qa/references/capture-profile.md) document specific
implementations. Check the actual target and its delivery constraints before reusing settings.

## Bundled Scripts

| Script                                            | Runtime     | Purpose                                                                                                                                                     |
| ------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitrine-blender/scripts/check_glb_budget.py`     | Python 3.9+ | Audit a scene asset folder against scale-adaptive size presets (`diorama` / `hero` / `world`) and flag uncompressed or stray files                          |
| `vitrine-blender/scripts/check_mesh_quality.py`   | Blender 5.x | 6-dimension static `.blend` audit: topology, transforms/scale, UVs, texel-density ratio, vertex-color/AO hygiene, polycount                                 |
| `vitrine-blender/scripts/check_grounding.py`      | Blender 5.x | Raycast visible supports inside Blender to catch floating or deeply interpenetrating meshes                                                                 |
| `vitrine-threejs-webgpu/scripts/check_webgpu.mjs` | Node 22+    | Zero-dependency static audit for deprecated Three.js WebGPU/TSL APIs, `PointLight.castShadow`, inverted WGSL `smoothstep`, `bumpMap()`, and Web Audio traps |
| `vitrine-visual-qa/scripts/capture_stage.mjs`     | Node 22+    | Chrome CDP stills, timed `--compare` A/B/repeat viewer, local photo comparison, GPU checks, frame timing and remount probe                                  |
| `vitrine-visual-qa/scripts/image_audit.py`        | Python 3.9+ | Automated histogram clipping, `#000000` void (`--allow-black-backdrop` for space), smooth-gradient banding, and temporal flicker heatmap                    |
| `vitrine-visual-qa/scripts/contact_sheet.py`      | Python 3.9+ | Timestamped 4×2 visual contact sheet + `ffprobe` mastering spec audit (H.264 High@4.2, `yuv420p`, TV-range BT.709, CFR, `+faststart`)                       |

The scripts above print usage with `--help`, support `--json`, and exit non-zero on failure.

## Requirements

- Any agent runtime supporting the Agent Skills format (`SKILL.md` with YAML frontmatter).
- Optional tools used by specific skills: a compatible Blender build (`vitrine-blender`), Node 22+ with a
  WebGPU-capable Chrome (`vitrine-visual-qa`), and FFmpeg/`ffprobe` (`vitrine-visual-qa`,
  `vitrine-soundscape`).

## License

MIT, same as the repository.

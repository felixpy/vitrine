# 3D Craft Agent Skills

Five independently installable skills for directing, building and evaluating real-time 3D.
Start with the intended experience and the constraints of the target project. Each skill
identifies observable signs of success and failure. Use the relevant references for
derivations, techniques and worked examples. A recipe or preset applies when its assumptions
hold. If a new approach removes a limitation, compare it on the view, action or sound that
exposed the limitation and check what else changed.

## Install

```bash
npx skills add felixpy/vitrine
```

The installer copies the `skills/` folders into your agent's skills directory. Each skill is
self-contained and uses progressive disclosure: a focused `SKILL.md` entry point, on-demand
`references/` for specific problems, optional `scripts/`, and `evals/evals.json` scenarios.
To evaluate a skill, give the agent the prompt and any fixtures, then assess its work
against the assertions. File paths in those scenarios describe fixtures for the evaluator
to supply. Repository checks do not run these model evaluations.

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

## Expressive work

- [Creative iteration](vitrine-director/references/creative-iteration.md) helps distinguish
  what people can see, what they infer and what to leave ambiguous.
- [Stylized rendering](vitrine-threejs-webgpu/references/npr-and-stylized.md) explores
  tonal bands, outlines and hatching. Check whether the marks keep their identity in motion.
- [Listening across a cut](vitrine-soundscape/references/web-audio-profile.md#listen-across-a-cut)
  separates the listener's position from the camera.

## Photographic rendering

Follow the observed problem. Each linked reference ships with its owning skill. The studies
are evidence for specific techniques. Choosing a different representation leaves the underlying
visual questions intact.

- [Art direction](vitrine-director/references/photographic-direction.md) and
  [calibration](vitrine-threejs-webgpu/references/lookdev-calibration.md) separate scale,
  composition, fabrication, lighting and lens effects.
- [Scanned surfaces and HDRIs](vitrine-blender/references/scanned-materials-and-hdris.md)
  covers Poly Haven sourcing, distribution rights, metric texture scale and lighting checks.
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

| Script                                            | Runtime     | Purpose                                                                                                                                  |
| ------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `vitrine-blender/scripts/check_glb_budget.py`     | Python 3.9+ | Count all files in a delivery folder against a preset or custom cap. Inspect manifests and flag authoring files                          |
| `vitrine-blender/scripts/check_mesh_quality.py`   | Blender 5.x | Inspect mesh topology, transforms, UVs, texel density, vertex colors and triangle counts                                                 |
| `vitrine-blender/scripts/check_grounding.py`      | Blender 5.x | Raycast visible supports inside Blender to catch floating or deeply interpenetrating meshes                                              |
| `vitrine-threejs-webgpu/scripts/check_webgpu.mjs` | Node 22+    | Check WGSL and TSL edges and Web Audio targets. Review r187 migration, portability and shadow costs                                      |
| `vitrine-visual-qa/scripts/capture_stage.mjs`     | Node 22+    | Chrome CDP stills, timed `--compare` A/B/repeat viewer, local photo comparison, GPU checks, frame timing and remount probe               |
| `vitrine-visual-qa/scripts/image_audit.py`        | Python 3.9+ | Automated histogram clipping, `#000000` void (`--allow-black-backdrop` for space), smooth-gradient banding, and temporal flicker heatmap |
| `vitrine-visual-qa/scripts/contact_sheet.py`      | Python 3.9+ | Sample frames, inspect showcase MP4 metadata or check decoded presentation times across codecs                                           |

The scripts above print usage with `--help`, support `--json`, and exit non-zero on failure.

## Requirements

- Any agent runtime supporting the Agent Skills format (`SKILL.md` with YAML frontmatter).
- Optional tools used by specific skills: a compatible Blender build (`vitrine-blender`), Node 22+ with a
  WebGPU-capable Chrome (`vitrine-visual-qa`), and FFmpeg/`ffprobe` (`vitrine-visual-qa`,
  `vitrine-soundscape`).

## License

MIT, same as the repository.

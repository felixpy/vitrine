---
name: vitrine-blender
description: 'Headless Blender 5.x asset pipeline for real-time web 3D: bmesh capability gate, 4-view EEVEE pre-flight, metric AO/Cycles bakes, WebP/KTX2 PBR maps, and Draco/Meshopt GLB export. Use when authoring build.py scripts, rigging/baking, or auditing GLBs.'
---

# Blender 5.x Asset Pipeline

Turn one tracked Python script (`studio/<scene>/build.py`) into a reproducible, metric-true,
visually verified asset pack in `public/assets/<scene>/`; keep `.blend` files gitignored as
inspection by-products.

## 0. `bmesh` Capability-Boundary Checklist

Before writing `bmesh` code, apply `vitrine-director`'s Capability-Reality Honesty Gate to Blender:

- **`bmesh` / Catmull-Clark SubD excels at:** hard-surface vehicles, cockpits, precision mechanisms,
  architecture, props, botanicals/foliage, terrain, and intentional stylized/geometric forms.
- **`bmesh` fails on:** photorealistic articulated mammals/quadrupeds, human bodies/faces, and soft
  draped garments. Never approximate photoreal anatomy with lofted tubes or spheres—instead import a
  sculpted/rigged glTF/FBX base mesh (use headless Blender for cleanup, LODs, Cycles baking, NLA
  packing, and `export_apply=False` export), reframe around a hard-surface/environmental hero, or
  get explicit stylized sign-off.

## 1. Invocation, Units & Axis Conjugation

```bash
blender --background --factory-startup --python-exit-code 1 \
  --python studio/<scene>/build.py -- --out public/assets/<scene> --seed 7 --codec draco \
  --renders /tmp/<scene>-preflight
```

- **Determinism:** `--factory-startup` ignores user add-ons; `--python-exit-code 1` fails non-zero
  on uncaught exceptions. Reset via `bpy.ops.wm.read_factory_settings(use_empty=True)`, use
  positional hash noise (not stateful RNG) for scatter, iterate sorted lists, and name objects
  deterministically.
- **Metric scale:** `1 Blender unit = 1 m` (`scene.unit_settings.scale_length = 1.0`). Author true
  dimensions from the start; never rescale finished assemblies.
- **Axis conjugation:** Blender is Z-up; glTF (`export_yup=True`) is Y-up: Blender `(x, y, z)` →
  glTF `(x, z, -y)` (**−Y faces glTF +Z**). Convert full 4×4 matrices by conjugation
  `C @ M @ C.inverted()` (never remap Euler angles). See `references/pipeline-and-export.md` §1–§2.

## 2. 4-View Headless EEVEE Pre-Flight (`--renders`)

Anchor proportions, panel breaks, thickness, and material separation to reference photos/schematics
before coding. Before shipping a hero GLB, render a neutral-lit **4-view EEVEE pre-flight**
(`3/4 hero`, `side/front profile`, `top/plan`, `macro crop`) via `--renders <dir>` and inspect the
PNGs beside your references. Remove temporary preflight cameras, lights, and worlds before saving
`.blend` or exporting GLB. Probe `scene.render.bl_rna.properties['engine'].enum_items` for
`BLENDER_EEVEE_NEXT` vs `BLENDER_EEVEE` (`references/pipeline-and-export.md` §3).

## 3. Mesh Integrity, UVs, Vertex AO & Texture Encoding

- **Integrity gate (before baking):** `remove_doubles(1e-5)`, `dissolve_degenerate(1e-6)`,
  `recalc_face_normals`, and assert zero non-manifold edges, zero-area faces (`< 1e-10`), open
  boundary edges (unless `closed=False` for foliage/terrain skins), or negative signed volume. Never
  swallow duplicate-face `ValueError`s.
- **Shading & forms:** parallel-transport frames for tubes/branches (`r0 + (r1 - r0) * t**0.85`),
  Catmull-Clark SubD with support loops/creases for compound curves, `2–10 mm` bevels on hero edges,
  and `mesh.shade_smooth()` + `mesh.set_sharp_from_angle(angle=math.radians(30))`.
- **UVs:** restrict `box_uv(bm, repeats_per_m)` to tileable secondary surfaces (stone, bark, concrete,
  brushed metal). Hero liveries, cockpits, instruments, and bespoke sculptures require seam-unwrapped
  UVs (`2048–4096 px`) and coherent texel density (`<= 4×` jump between neighbors).
- **Linear Vertex AO (`COLOR_0`):** bake Fibonacci-hemisphere BVH occlusion + vertex curvature into
  a **`float_color`** loop layer (byte color attributes export sRGB and crush midtones) and set it as
  active/render color. Pass a world-space combined `BVHTree` for prop-on-ground contact AO.
- **Textures:** flip bottom-up NumPy arrays (`arr[::-1]`) so UV `V = 0` matches OpenGL `+Y` tangent
  normals. Keep physical albedos in sRGB `~30–240`; dilate RGB into transparent pixels and encode
  cutouts with `cwebp -exact` to prevent mip halos.

| Map           | Content                        | Color space | WebP (`cwebp`)              | KTX2 (`toktx --t2 --genmipmap`)                                   |
| ------------- | ------------------------------ | ----------- | --------------------------- | ----------------------------------------------------------------- |
| `color.webp`  | albedo, no baked light         | sRGB        | `-q 84`                     | `--encode etc1s --clevel 4 --qlevel 192 --assign_oetf srgb`       |
| `normal.webp` | tangent normal, OpenGL `+Y`    | linear      | `-q 86 -sharp_yuv`          | `--encode uastc --uastc_quality 2 --zcmp 18 --assign_oetf linear` |
| `arm.webp`    | R AO, G roughness, B metalness | linear      | `-q 82`                     | `--encode uastc --zcmp 18 --assign_oetf linear`                   |
| RGBA atlas    | cutout foliage / decals        | sRGB        | `-q 88 -alpha_q 100 -exact` | `--encode uastc --assign_oetf srgb`                               |

## 4. Export Invariants, Budgets & Verification

- Save `scene.blend` next to `build.py` (outside `--out` so it never ships). Export **one GLB** with
  **one codec** (Draco **or** Meshopt—never both); probe `bpy.ops.export_scene.gltf.get_rna_type().properties`
  before passing version-specific flags (`references/pipeline-and-export.md` §6).
- **Skinned rigs & shape keys:** `export_apply=False` (apply static modifiers before armature
  parenting) and raise Draco position quantization to `14` (or use Meshopt).
- **Instancing & tight bounds:** link shared meshes (`obj.data = shared_mesh`) under an Empty for
  `EXT_mesh_gpu_instancing` (`export_gpu_instances=True`), and keep per-object transforms separate
  so 12-bit quantization stays millimeter-accurate.

| Preset (`--preset`) | Scope                                      | Total Budget | Hero Maps      | Secondary Maps | PNG/JPG Warn |
| ------------------- | ------------------------------------------ | ------------ | -------------- | -------------- | ------------ |
| `diorama`           | Compact diorama or standalone prop         | `<= 3.5 MB`  | `1024 px`      | `512–1024 px`  | `256 KB`     |
| `hero` _(default)_  | Close-up hero vehicle, cockpit, or product | `<= 10.0 MB` | `2048–4096 px` | `1024 px`      | `1024 KB`    |
| `world`             | Walkable multi-room interior or large set  | `<= 15.0 MB` | `2048 px`      | `1024–2048 px` | `1024 KB`    |

Keep visible triangles `<= 1.5 M` desktop (`<= 500 k` mobile). Gitignore `*.blend*`, `raw-textures/`,
and `__pycache__/`. Print per-file KB and total MB at the end of `build.py` and exit non-zero on
budget overflow, then run the bundled audit scripts:

```bash
python3 skills/vitrine-blender/scripts/check_glb_budget.py public/assets/<scene> --preset hero
blender -b --factory-startup studio/<scene>/scene.blend \
  --python skills/vitrine-blender/scripts/check_mesh_quality.py -- \
  --allow-open "*leaf*,*terrain*,*water*" --tex-size 1024 --max-tris 1500000
blender -b --factory-startup studio/<scene>/scene.blend \
  --python skills/vitrine-blender/scripts/check_grounding.py -- \
  --support Ground,Terrain --tolerance 0.005 --max-penetration 0.05 --allow-embed "*rock*"
```

## References & Scripts

Read only the reference matching your current task; do not preload unrelated files.

| Task                                                                                                           | Read / Run                                        |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| CLI bootstrap, axis conjugation, 4-view EEVEE pre-flight, `integrity`, `box_uv`, BVH AO, PNM/Sobel, GLB export | `references/pipeline-and-export.md`               |
| Trees, branches, bark, alpha foliage atlases, grass, kelp, rocks, moss                                         | `references/organic-and-botanicals.md`            |
| Hard-surface SubD, bevels, architecture, weathering, rubble, opt-in cutaways                                   | `references/terrain-cutaways-and-hard-surface.md` |
| Imported-rig cleanup, Geometry Nodes scatter, Cycles baking, LODs, UV2, NLA glTF                               | `references/characters-fauna-and-animation.md`    |
| Scale-adaptive asset folder budget, stray files, codec audit                                                   | `scripts/check_glb_budget.py --help`              |
| Static 6-dimension mesh topology, UV/texel density, AO & polycount audit                                       | `scripts/check_mesh_quality.py --help`            |
| Floating or sunken props in `.blend`                                                                           | `scripts/check_grounding.py --help`               |

## Hand-offs

Direction: `vitrine-director`. Runtime loading, TSL & LookDev: `vitrine-threejs-webgpu`. Audio:
`vitrine-soundscape`. Perceptual QA & capture: `vitrine-visual-qa`.

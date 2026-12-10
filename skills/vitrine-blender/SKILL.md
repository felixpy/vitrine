---
name: vitrine-blender
description: 'Headless Blender 5.x asset pipeline for real-time web 3D: capability-honest procedural bmesh/SubD and imported-rig workflows, 4-view headless EEVEE visual pre-flight, metric AO/Cycles baking, WebP/KTX2 PBR maps, and Draco/Meshopt GLB export with scale-adaptive budgets. Use when: authoring headless Blender build.py scripts, rigging/baking/optimizing imported meshes, running 4-view preflight renders, generating PBR textures, or auditing GLB budgets, topology, and grounding. Not for: runtime shaders or lighting (use vitrine-threejs-webgpu), scene direction (use vitrine-director), or offline print/film Cycles renders.'
---

# Blender 5.x Asset Pipeline

Turn one tracked Python script (`studio/<scene>/build.py`) into a reproducible, metric-true,
visually verified asset pack in `public/assets/<scene>/`; keep `.blend` files gitignored as
inspection by-products.

## 0. Modality & `bmesh` Capability-Boundary Gate

Assess geometry suitability **before** writing a single line of `bmesh` code:

- **Pure Python `bmesh` / Catmull-Clark SubD excels at:** hard-surface vehicles, cockpits,
  precision mechanisms, architecture, props, botanicals/foliage, terrain, and intentional stylized or
  geometric forms.
- **Pure Python `bmesh` fails catastrophically on:** photorealistic articulated mammals/quadrupeds,
  human bodies and faces, and soft draped cloth/garments.
- **Hard rule:** never approximate photoreal organic anatomy with primitive `bmesh` tubes, spheres,
  or lofted cylinders. If the request demands a photoreal living creature or human, state the
  boundary upfront and propose:
  1. **Import & process a real sculpted/rigged glTF or FBX base mesh** (use headless Blender scripts
     for cleanup, LODs, Cycles baking, NLA clip packing, and `export_apply=False` glTF export);
  2. **Reframe around an achievable hard-surface, environmental, or embodied first-person anchor**; or
  3. **Get explicit user sign-off on a stylized / graphic art direction**.

## 1. Invocation & Determinism

```bash
blender --background --factory-startup --python-exit-code 1 \
  --python studio/<scene>/build.py -- --out public/assets/<scene> --seed 7 --codec draco \
  --renders /tmp/<scene>-preflight
```

- `--factory-startup` ignores user add-ons and preferences so builds stay deterministic across machines.
- `--python-exit-code 1` fails the process on uncaught exceptions instead of silently exiting `0`.

```python
import argparse, random, sys
import bpy, numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True)
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--codec', default='draco')
ap.add_argument('--renders', default=None)
args = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(args.seed)
np_rng = np.random.default_rng(args.seed)
```

Prefer positional hash noise over stateful RNG for scatter placement so adding one prop does not
reshuffle unrelated placements. Iterate sorted lists and name objects deterministically.

## 2. Units & Axis Conjugation

- `1 Blender unit = 1 m`, `scene.unit_settings.scale_length = 1.0`. Author true metric dimensions
  from the start; never rescale finished assemblies to fit.
- Blender is Z-up right-handed; glTF is Y-up. With `export_yup=True`, Blender `(x, y, z)` lands at
  glTF `(x, z, -y)` (Blender **−Y faces glTF +Z**).
- Convert full 4×4 transforms by conjugation (`C @ M @ C⁻¹`); remapping Euler angles breaks on
  compound rotations.

```python
from mathutils import Matrix, Vector
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # runtime Y-up -> Blender Z-up

def to_bl(x, y, z):
    return Vector((x, -z, y))

def mat_to_bl(m_runtime):
    return C @ m_runtime @ C.inverted()
```

## 3. Reference-Photo Anchoring & 4-View Headless EEVEE Pre-Flight (`--renders`)

Before coding hero geometry, anchor silhouette proportions, panel breaks, thickness, and material
separation to reference photography or real schematics.

Before shipping a hero GLB, render a **4-view headless EEVEE pre-flight** (`--renders <dir>`) with
neutral studio light—**3/4 hero**, **side/front profile**, **top/plan**, and **macro detail crop**—
and inspect the PNGs against your references. Catching a pinched fairing, floating seam, or flat
silhouette inside Blender takes seconds; catching it after Three.js wiring wastes whole iterations.

```python
def render_preflight_views(out_dir, views):
    """views: list of (filename, eye_xyz, target_xyz, lens_mm)"""
    from pathlib import Path
    out = Path(out_dir); out.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    engines = {e.identifier for e in scene.render.bl_rna.properties['engine'].enum_items}
    scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in engines else 'BLENDER_EEVEE'
    scene.render.resolution_x, scene.render.resolution_y = 960, 600
    scene.render.image_settings.file_format = 'PNG'
    prev_world, prev_cam = scene.world, scene.camera
    world = bpy.data.worlds.new('PreflightWorld')
    scene.world = world
    if getattr(world, 'node_tree', None) is None:
        world.use_nodes = True  # Blender < 5.x fallback; 5.x worlds already own a node_tree
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.12, 0.14, 0.17, 1.0)
    cam_data = bpy.data.cameras.new('PreflightCam')
    cam = bpy.data.objects.new('PreflightCam', cam_data)
    sun_data = bpy.data.lights.new('PreflightKey', 'SUN'); sun_data.energy = 3.2
    sun = bpy.data.objects.new('PreflightKey', sun_data); sun.rotation_euler = (0.7, 0.2, 0.6)
    bpy.context.collection.objects.link(cam); bpy.context.collection.objects.link(sun)
    scene.camera = cam
    try:
        for name, eye, target, lens in views:
            cam_data.lens = lens
            cam.location = Vector(eye)
            cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
            scene.render.filepath = str(out / name)
            bpy.ops.render.render(write_still=True)
    finally:
        scene.camera = prev_cam
        scene.world = prev_world
        bpy.data.objects.remove(cam, do_unlink=True); bpy.data.cameras.remove(cam_data)
        bpy.data.objects.remove(sun, do_unlink=True); bpy.data.lights.remove(sun_data)
        bpy.data.worlds.remove(world)
```

Remove temporary preflight cameras, lights, and worlds before saving `.blend` and exporting GLB.

## 4. Mesh Construction, SubD & Integrity

Validate before baking so closed solids survive orbits, macro close-ups, shadows, and quantization:

```python
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.normal_update(); bm.verts.index_update()

def integrity(bm, name, closed=True):
    bad = {'non-manifold edges': sum(not e.is_manifold and not e.is_boundary for e in bm.edges),
           'zero-area faces': sum(f.calc_area() < 1e-10 for f in bm.faces),
           'open boundary edges': closed * sum(e.is_boundary for e in bm.edges),
           'inverted shell': int(closed and bm.calc_volume(signed=True) < 0)}
    problems = ['%d %s' % (n, k) for k, n in bad.items() if n]
    if problems: raise RuntimeError('%s: %s' % (name, ', '.join(problems)))
```

- Declare intentional open surfaces (alpha cards, single-sided terrain skins) with `closed=False`.
- Never swallow duplicate-face `ValueError`s—they reveal doubled rings that z-fight in close-ups.
- Use parallel-transport frames for tubes/branches (`r0 + (r1 - r0) * t**0.85`), Catmull-Clark SubD
  with support loops/creases for compound hard-surface curves, and bevels (`2–10 mm`) on hero edges.
- Shading: `mesh.shade_smooth()` + `mesh.set_sharp_from_angle(angle=math.radians(30))`.

## 5. UVs, Vertex AO (`COLOR_0`) & Textures

### UVs — Scope `box_uv` to Tileable Secondary Materials

- Use `box_uv(bm, repeats_per_m)` **only for tileable secondary materials** (stone, concrete, bark,
  ground, brushed metal).
- **Hero liveries, instrument panels, decals, cockpits, and bespoke sculpted surfaces** require
  deliberate seam-unwrapped UVs (`references/characters-fauna-and-animation.md` §4) and dedicated
  high-resolution maps (`2048–4096 px`).

```python
def box_uv(bm, repeats_per_m=0.5):  # tileable secondary materials only
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        ax, ay, az = (abs(c) for c in f.normal)
        for lp in f.loops:
            p = lp.vert.co
            key = (p.x, p.y) if az >= max(ax, ay) else (p.y, p.z) if ax >= ay else (p.x, p.z)
            lp[uv].uv = (key[0] * repeats_per_m, key[1] * repeats_per_m)
```

Keep texel density coherent within a frame (avoid `> 4×` jumps between adjacent surfaces).

### Linear Vertex AO & Cavity (`COLOR_0`)

Bake Fibonacci-hemisphere BVH occlusion + vertex curvature into a **`float_color`** attribute (byte
color attributes export as sRGB and collapse midtones). Set it as the sole active/render color set
so glTF writes `COLOR_0` cleanly:

```python
from mathutils.bvhtree import BVHTree

def bake_ao_cavity(bm, bvh=None, rays=32, max_dist=0.6, bias=0.004, floor=0.3, cavity=0.24):
    bm.normal_update(); bvh = bvh or BVHTree.FromBMesh(bm)
    golden = math.pi * (3.0 - math.sqrt(5.0))
    dirs = [(math.cos(i * golden) * math.sqrt(max(0.0, 1.0 - z * z)),
             math.sin(i * golden) * math.sqrt(max(0.0, 1.0 - z * z)), z)
            for i in range(rays) for z in (0.14 + (i + 0.5) / rays * 0.84,)]
    ao = {}
    for v in bm.verts:
        n = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0, 0, 1))
        t = (Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).cross(n).normalized()
        b = n.cross(t); o = v.co + n * bias; occ = 0.0
        for dx, dy, dz in dirs:
            hit, _, _, d = bvh.ray_cast(o, (t * dx + b * dy + n * dz).normalized(), max_dist)
            if hit is not None: occ += 1.0 - (d / max_dist) * 0.55
        a = max(floor, 1.0 - occ / rays * 0.72)
        if v.link_edges:
            curv = sum((e.other_vert(v).co - v.co).normalized().dot(n) for e in v.link_edges) / len(v.link_edges)
            a -= curv * cavity
        ao[v.index] = min(1.0, max(floor - 0.02, a))
    layer = bm.loops.layers.float_color.new('AO')  # linear float, never sRGB byte
    for f in bm.faces:
        for lp in f.loops:
            c = ao[lp.vert.index]; lp[layer] = (c, c, c, 1.0)

# After bm.to_mesh(mesh):
mesh.color_attributes.active_color = mesh.color_attributes['AO']
mesh.color_attributes.render_color_index = mesh.color_attributes.find('AO')
```

For prop-on-ground contact AO, pass a combined world-space `BVHTree.FromPolygons(verts, polys)`.

### Textures: Tileable NumPy & Dedicated Hero Maps → WebP / KTX2

Use periodic NumPy noise (`np.mod`) for **tileable secondary surfaces** (`512–1024 px`), and
author/bake dedicated **`2048–4096 px`** maps for hero liveries, panels, and close-up props. Write
bottom-up arrays flipped as `arr[::-1]` so Blender UV `V = 0` aligns with OpenGL **+Y-up** tangent
normals.

```python
def write_pnm(arr01, path):  # HxWx3 -> PPM, HxWx4 -> PAM (feed directly to cwebp or toktx)
    a = (np.clip(arr01, 0, 1) * 255 + 0.5).astype(np.uint8); h, w, c = a.shape
    head = (b'P6\n%d %d\n255\n' % (w, h)) if c == 3 else (
        b'P7\nWIDTH %d\nHEIGHT %d\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n' % (w, h))
    with open(path, 'wb') as fh: fh.write(head + a.tobytes())

def height_to_normal(h, strength=4.0):  # wrap-around Sobel, OpenGL +Y-up
    s = lambda dy, dx: np.roll(np.roll(h, dy, 0), dx, 1)
    gx = (s(1, -1) + 2 * s(0, -1) + s(-1, -1)) - (s(1, 1) + 2 * s(0, 1) + s(-1, 1))
    gy = (s(-1, 1) + 2 * s(-1, 0) + s(-1, -1)) - (s(1, 1) + 2 * s(1, 0) + s(1, -1))
    n = np.dstack([-gx * strength, -gy * strength, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5
```

| Map           | Content                        | Color space | WebP (`cwebp`)              | KTX2 (`toktx --t2 --genmipmap`)                                   |
| ------------- | ------------------------------ | ----------- | --------------------------- | ----------------------------------------------------------------- |
| `color.webp`  | albedo, no baked light         | sRGB        | `-q 84`                     | `--encode etc1s --clevel 4 --qlevel 192 --assign_oetf srgb`       |
| `normal.webp` | tangent normal, OpenGL `+Y`    | linear      | `-q 86 -sharp_yuv`          | `--encode uastc --uastc_quality 2 --zcmp 18 --assign_oetf linear` |
| `arm.webp`    | R AO, G roughness, B metalness | linear      | `-q 82`                     | `--encode uastc --zcmp 18 --assign_oetf linear`                   |
| RGBA atlas    | cutout foliage / decals        | sRGB        | `-q 88 -alpha_q 100 -exact` | `--encode uastc --assign_oetf srgb`                               |

- Keep physical albedos in sRGB `~30–240`. Never degrade hero panel/rivet detail by blurring height
  maps or shrinking hero normal maps to `512 px`—instead pack UVs tightly, switch heavy sets to
  KTX2 UASTC, or choose the matching budget tier (§7).
- Always dilate RGB into transparent pixels and encode cutouts with `cwebp -exact` so halos never
  appear in mipmaps (`references/organic-and-botanicals.md`).

## 6. Export: `.blend` Outside `--out`, One GLB, One Codec

```python
from pathlib import Path
out_blend = str(Path(__file__).resolve().with_name('scene.blend'))
bpy.ops.wm.save_as_mainfile(filepath=out_blend)

props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=out_glb, export_format='GLB', export_yup=True,
          export_apply=True,  # MUST be False for skinned armatures or shape keys!
          export_normals=True, export_texcoords=True, export_tangents=False,
          export_vertex_color='ACTIVE', export_all_vertex_colors=False,
          export_materials='EXPORT', export_image_format='NONE', export_gpu_instances=True)
if args.codec == 'draco':
    kw.update(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
              export_draco_position_quantization=12, export_draco_normal_quantization=10,
              export_draco_texcoord_quantization=10, export_draco_color_quantization=8)
elif 'export_meshopt_compression_enable' in props:
    kw.update(export_meshopt_compression_enable=True)
bpy.ops.export_scene.gltf(**kw)
```

- **Skinned rigs & morph targets:** always set `export_apply=False` (apply static modifiers before
  armature parenting) and raise Draco position quantization to `14` or use Meshopt (`references/characters-fauna-and-animation.md` §6).
- **Single codec rule:** use Draco **or** Meshopt—never both on the same GLB. Probe `props` before
  passing version-specific flags.
- **Instancing:** link repeated props (`obj.data = shared_mesh`) under an Empty so
  `export_gpu_instances=True` writes `EXT_mesh_gpu_instancing` (1 draw call).
- **Tight bounds:** export per-object transforms rather than baking distant parts into one huge
  world-space mesh so 12-bit quantization stays millimeter-accurate.

## 7. Scale-Adaptive Asset Budgets & Verification

Choose the budget preset matching the scope of the work instead of squeezing every project into a
single flat cap:

| Preset (`--preset`) | Scope                                      | Total Budget | Hero Maps      | Secondary Maps | PNG/JPG Warn |
| ------------------- | ------------------------------------------ | ------------ | -------------- | -------------- | ------------ |
| `diorama`           | Compact diorama or standalone prop         | `<= 3.5 MB`  | `1024 px`      | `512–1024 px`  | `256 KB`     |
| `hero` _(default)_  | Close-up hero vehicle, cockpit, or product | `<= 10.0 MB` | `2048–4096 px` | `1024 px`      | `1024 KB`    |
| `world`             | Walkable multi-room interior or large set  | `<= 15.0 MB` | `2048 px`      | `1024–2048 px` | `1024 KB`    |

Triangles: visible `<= 1.5 M` desktop (`<= 500 k` mobile). Gitignore `*.blend*`, `raw-textures/`,
and `__pycache__/`. Print per-file KB and total MB at the end of `build.py` and exit nonzero on
overflow.

```bash
python3 skills/vitrine-blender/scripts/check_glb_budget.py public/assets/<scene> --preset hero
blender -b --factory-startup studio/<scene>/scene.blend \
  --python skills/vitrine-blender/scripts/check_mesh_quality.py -- \
  --allow-open "*leaf*,*terrain*,*water*" --tex-size 1024 --max-tris 1500000
blender -b --factory-startup studio/<scene>/scene.blend \
  --python skills/vitrine-blender/scripts/check_grounding.py -- \
  --support Ground,Terrain --tolerance 0.005 --max-penetration 0.05 --allow-embed "*rock*"
```

## References & Verification Scripts

Read only the reference matching your current task; do not preload unrelated files.

| Task                                                                             | Read                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------- |
| Trees, branches, bark, alpha foliage atlases, grass, kelp, rocks, moss           | `references/organic-and-botanicals.md`            |
| Hard-surface SubD, bevels, architecture, weathering, rubble, opt-in cutaways     | `references/terrain-cutaways-and-hard-surface.md` |
| Imported-rig cleanup, Geometry Nodes scatter, Cycles baking, LODs, UV2, NLA glTF | `references/characters-fauna-and-animation.md`    |
| Scale-adaptive asset folder budget, stray files, codec audit                     | `scripts/check_glb_budget.py --help`              |
| Static 6-dimension mesh topology, UV/texel density, AO & polycount audit         | `scripts/check_mesh_quality.py --help`            |
| Floating or sunken props in `.blend`                                             | `scripts/check_grounding.py --help`               |

## Hand-offs

Direction & ideation: `vitrine-director`. Runtime loading, TSL materials & live LookDev:
`vitrine-threejs-webgpu`. Audio: `vitrine-soundscape`. Perceptual QA & capture: `vitrine-visual-qa`.

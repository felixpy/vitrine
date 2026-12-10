# Hard-Surface Detailing & Opt-In Terrain Cutaways

Purpose: Catmull-Clark SubD hard-surface modeling, architectural and mechanical detailing, crisp
hero normal/livery authoring, causal weathering, settled rubble, and—when building a boxed
diorama—opt-in metric section cutaways in headless Blender 5.x.

## Contents

1. Opt-in cutaways: pick the section type first
2. Natural ground: soil horizons and bedrock
3. Engineered ground: pavements, slabs, foundations, utilities
4. Building cutaway section faces (opt-in diorama technique)
5. Architectural detailing and ergonomic dimensions
6. Catmull-Clark SubD & chamfered mechanical assemblies
7. Crisp hero normals & livery authoring
8. Weathering driven by cause
9. Rubble piles and settled contact
10. Smooth outline normals (`_SMOOTHNORMAL`) for NPR inverted-hull outlines

## 1. Opt-in cutaways: pick the section type first

> **Opt-in diorama technique:** sections §1–§4 apply **only** when the concept intentionally calls
> for a boxed cutaway or diorama plinth. For full-bleed landscapes, walkable interiors, vehicles, or
> open worlds, skip plinth section cuts and let the terrain or architecture meet its natural
> horizon or room boundary.

When authoring a cutaway diorama, decide first whether the cut is **natural** (soil formed in place
over rock) or **engineered** (layers placed by people over compacted subgrade). Mixing them is the
most common realism break: asphalt laid straight onto humus, topsoil under a slab, bedrock joints
under a road base.

| Question    | Natural strata                                | Engineered section                                      |
| ----------- | --------------------------------------------- | ------------------------------------------------------- |
| Boundaries  | wavy, gradational (2–10 cm transitions)       | ruler-flat, sharp, parallel to finished surface         |
| Thickness   | varies laterally ±30–50 %                     | constant within ±5 mm (wearing course) to ±20 mm (base) |
| Inclusions  | roots, burrows, clasts increasing with depth  | aggregate graded by layer, pipes, rebar, tape           |
| Edge of cut | crumbly, overhanging roots, talus at the foot | saw-cut or formwork-straight                            |

Only legitimate overlap: an engineered section's subgrade **is** the natural B/C horizon, so it
may appear at the very bottom of a road cut, below the sub-base.

## 2. Natural ground: soil horizons and bedrock

| Horizon               | Typical thickness                | Look                                            | Material cues                        |
| --------------------- | -------------------------------- | ----------------------------------------------- | ------------------------------------ |
| O: litter/humus       | 2–10 cm (forest), ~0 (grassland) | near-black brown, fibrous                       | roughness 0.9–1.0, leaf fragments    |
| A: topsoil            | 10–30 cm                         | dark brown, crumb structure, dense fine roots   | albedo 0.05–0.12 linear              |
| B: subsoil            | 30–100 cm                        | lighter, ochre/red/grey, clay, blocky peds      | fewer, thicker roots; mottling       |
| C: weathered regolith | 0.5–5 m                          | fractured parent rock, angular clasts in matrix | clast size grows with depth          |
| R: bedrock            | below                            | jointed, bedding planes, rarely smooth          | joints 0.3–2 m apart, dip consistent |

- Roots: 80–90 % of root mass in the top 0.3–0.6 m; lateral spread 2–3× crown radius;
  roots taper and fork, and exit the section face as broken ends pointing slightly downhill.
- Strata dip and fold consistently across the whole cut; warp bands with low-frequency noise
  (amplitude 2–8 % of band thickness) and never let two layers cross.
- Angle of repose: dry sand 30–34°, gravel and talus 33–37°, angular scree up to ~40°.
  Slopes steeper than repose must be explained (bedrock, roots, retaining wall, wet cohesion).
- Riverbanks: steep cut bank on the outside of a bend, gentle sand/gravel point bar inside;
  waterline staining band 5–20 cm at the normal water level.

Depth-banded section texture (bottom-up array; V = height on the cap, 1 = surface):

```python
def tile_noise_2d(u, v, px, py, seed=1.0):
    x, y = u * px, v * py
    ix, iy = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = x - ix, y - iy
    ux, uy = fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy)
    x0, y0 = np.mod(ix, px), np.mod(iy, py)
    x1, y1 = np.mod(x0 + 1, px), np.mod(y0 + 1, py)
    h = lambda a, b: np.mod(np.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453, 1.0)
    a, b, c, d = h(x0, y0), h(x1, y0), h(x0, y1), h(x1, y1)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy

def tile_fbm(u, v, px, py, octaves=3, seed=1.0):
    acc, amp, norm = np.zeros_like(u, dtype=np.float32), 0.5, 0.0
    for i in range(octaves):
        acc += tile_noise_2d(u, v, px * (2 ** i), py * (2 ** i), seed + i * 13.7) * amp
        norm += amp; amp *= 0.5
    return acc / norm

def strata_color(u, v, bands, warp_amp=0.04, seed=11.0):
    # bands: [(top_v, (r, g, b)), ...] surface down; first top > 1, e.g. [(1.1, O), (0.96, A), (0.85, B)]
    v_w = v + (tile_fbm(u, v, 4, 2, 3, seed) - 0.5) * warp_amp
    col = np.zeros(u.shape + (3,), dtype=np.float32)
    for (top, c_top), (bottom, _) in zip(bands, bands[1:] + [(-1.0, None)]):
        t = np.clip((top - v_w) / 0.015, 0, 1) * np.clip((v_w - bottom) / 0.015 + 1, 0, 1)
        col += t[..., None] * np.array(c_top, dtype=np.float32)  # ~1.5 % soft transitions
    grit = tile_noise_2d(u, v, 96, 96, seed + 3)[..., None]
    return np.clip(col * (0.85 + 0.3 * grit), 0, 1)
```

### Micro-frequency surface density on exposed banks, cliffs, and riverbeds

Hero boulders alone are not enough — smoothly interpolated terrain between rocks reads like wet
rubber clay in close-ups and drained riverbeds. Break up every exposed natural slope with three
frequency scales:

1. **Macro strata & ledges:** terraced step-cuts or fractured bedrock shelves (not pure smooth sine hills).
2. **Meso scree & cobble scatter:** GPU-instanced gravel/pebble clusters (`3–15 cm`) concentrated in
   concave gullies, boulder skirts, and submerged beds, embedded `20–40%` into the ground.
3. **Micro grit & crevice AO:** high-frequency normal maps (`>= 256 px/m` or triplanar detail) paired
   with deep `float_color` AO darkening (`0.30–0.45`) inside rock seams, overhangs, and gravel pockets.

## 3. Engineered ground: pavements, slabs, foundations, utilities

Flexible pavement (road), top to bottom:

| Layer                            | Thickness  | Material                                           |
| -------------------------------- | ---------- | -------------------------------------------------- |
| Asphalt wearing (surface) course | 30–50 mm   | fine dense asphalt, black-grey, roughness 0.75–0.9 |
| Asphalt binder course            | 50–100 mm  | coarser asphalt, visible aggregate in section      |
| Base course                      | 150–300 mm | crushed stone 20–40 mm, angular, compacted         |
| Sub-base                         | 150–300 mm | coarser granular fill / recycled aggregate         |
| Subgrade                         | —          | compacted native soil (natural B/C horizon)        |

Rigid and building sections:

| Element                                     | Dimensions                                                           |
| ------------------------------------------- | -------------------------------------------------------------------- |
| Concrete road / yard slab                   | 150–300 mm on 100–200 mm granular base                               |
| Lean-concrete blinding under footings/slabs | 50–100 mm                                                            |
| Slab-on-grade (building)                    | 100–150 mm slab, membrane, 100–150 mm compacted gravel               |
| Strip footing                               | 0.6–1.0 m wide × 0.2–0.4 m thick, base below frost depth (0.5–1.5 m) |
| Rebar                                       | Ø10–16 mm at 150–300 mm centres, 40–75 mm concrete cover             |
| Sidewalk                                    | 100 mm concrete on 100 mm aggregate; joints every 1.5–2 m            |
| Curb                                        | 100–150 mm reveal above road, 300–450 mm total depth                 |

Utility trenches (cover depth to top of pipe):

| Service       | Cover                     | Conduit / pipe                        |
| ------------- | ------------------------- | ------------------------------------- |
| Telecom ducts | 0.45–0.6 m                | Ø50–110 mm PVC bundles                |
| Electric (LV) | 0.6–0.9 m                 | Ø50–150 mm, warning tape ~0.3 m above |
| Gas           | 0.6–0.9 m                 | Ø25–200 mm yellow PE                  |
| Water main    | 0.9–1.5 m (below frost)   | Ø100–300 mm blue PE / ductile iron    |
| Storm / sewer | 1.0–3.0 m, sloped 0.5–2 % | Ø300–600 mm concrete or PVC           |

Trench sides are vertical (shored) or battered; pipes sit on 100–150 mm sand bedding with
selected backfill; trench backfill is visibly different in the section from undisturbed ground.

## 4. Building cutaway section faces (opt-in diorama technique)

- Build each layer as its own closed solid, then cut all of them with the same plane and cap
  the hole, so section faces are watertight and share exact boundary edges (no z-fighting):

```python
def section_cut(bm, plane_co, plane_no):
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=plane_co, plane_no=plane_no,
                                 clear_outer=True, dist=1e-6)
    edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    caps = bmesh.ops.holes_fill(bm, edges=edges)['faces']
    caps = bmesh.ops.triangulate(bm, faces=caps)['faces']   # n-gons break on concave outlines
    return caps                                              # assign the section material here
```

- Layers meet on shared boundaries: derive layer N's top surface from layer N-1's bottom height
  function, never two independent noise surfaces that can cross.
- Subdivide caps enough to carry wavy natural boundaries (≥ 1 vertex per 5 cm along the cut).
- UV the cap planar on the section plane with V = depth in meters × repeats, so strata texture
  scale matches across all layers.
- Natural cut edge: crumble with 1–3 cm noise, scatter small clasts and a talus apron at the foot.
  Engineered cut: crisp saw line, 2–5 mm arris bevel on concrete, aggregate visible in section.
- When building an **opt-in cutaway diorama**, frame the section cleanly on a plinth or crisp
  architectural boundary so alternate angles look intentional; in full-bleed worlds, extend terrain
  to the horizon or natural occluders instead of adding a diorama box.

## 5. Architectural detailing and ergonomic dimensions

| Element                | Value                                                               |
| ---------------------- | ------------------------------------------------------------------- |
| Stair riser / tread    | 15–18 cm / 28–30 cm, check `2R + T = 60–65 cm`; nosing 20–30 mm     |
| Door leaf              | 2.0–2.1 m high, 0.8–0.9 m wide (1.2–1.8 m double); frame 40–60 mm   |
| Handrail height        | 0.9–1.0 m; Ø 35–45 mm grip, 40–60 mm wall clearance                 |
| Guardrail              | 1.0–1.1 m; balusters ≤ 100–110 mm clear gap                         |
| Ceiling height         | 2.4–3.0 m residential, 3.0–4.5 m commercial                         |
| Window sill            | 0.8–1.0 m above floor; external sill slope 5–10°, overhang 30–50 mm |
| Table / counter / seat | 0.72–0.76 m / 0.90–0.92 m / 0.43–0.46 m                             |
| Walls                  | interior 0.10–0.15 m, exterior 0.25–0.45 m; floor slab 0.20–0.30 m  |
| Brick                  | 215 × 102.5 × 65 mm, 10 mm joints (regional variants exist)         |

Bevel every hard edge, because real edges catch a highlight and perfect 90° edges render as CG:

| Material                | Bevel / chamfer                             |
| ----------------------- | ------------------------------------------- |
| Machined metal, plastic | 0.5–3 mm, 2–3 segments                      |
| Timber                  | 2–6 mm, rounded (profile 0.5)               |
| Concrete, stone         | 5–10 mm arris; columns 10–20 mm 45° chamfer |
| Cast parts              | 3–10 mm fillets on inner corners too        |

```python
sharp = [e for e in bm.edges if e.calc_face_angle(0.0) > math.radians(40)]
bmesh.ops.bevel(bm, geom=sharp, offset=0.004, segments=2, profile=0.5,
                affect='EDGES', clamp_overlap=True, harden_normals=True)
```

`affect` defaults to `'VERTICES'` and `offset` defaults to `0.0` (no bevel); always pass
`affect='EDGES'` and `offset > 0` (`segments=0` still produces a 1-segment chamfer). Bevel before
box UV and AO baking.
Drip edges: cut a 8–10 mm groove under every sill/coping overhang; streaks start where it is missing.

## 6. Catmull-Clark SubD & chamfered mechanical assemblies

### Compound hard-surface curves with Catmull-Clark SubD

Raw lofted rings look faceted on vehicle fuselages, cowlings, aerodynamic fairings, molded panels,
and turned vessels. Author a clean quad control cage, tighten intentional creases with support
loops or edge crease weights (`edge[crease_layer] = 0.6–0.9`), and evaluate Catmull-Clark
subdivision (`SUBSURF` level 2) before applying UVs and baking AO:

```python
sub = obj.modifiers.new('Subsurf', 'SUBSURF')
sub.subdivision_type = 'CATMULL_CLARK'
sub.levels = 2
sub.render_levels = 2
sub.uv_smooth = 'PRESERVE_CORNERS'
bpy.context.view_layer.objects.active = obj
bpy.ops.object.modifier_apply(modifier=sub.name)
```

Keep quad flow aligned along panel seams and window cutouts so specular reflections glide smoothly
without pinching across poles.

### Fasteners, panel gaps & sheet thickness

| Detail                     | Proportion (d = bolt diameter)                                      |
| -------------------------- | ------------------------------------------------------------------- |
| Hex head                   | across flats ≈ 1.5–1.6 d, height ≈ 0.65 d, 0.5 mm top chamfer       |
| Washer                     | outer Ø ≈ 2–2.2 d, thickness ≈ 0.15–0.2 d                           |
| Thread protrusion          | 2–3 pitches past the nut                                            |
| Bolt pitch / edge distance | ≥ 3 d between bolts, ≥ 1.5 d from plate edges                       |
| Panel gaps                 | 2–5 mm (vehicles 3–5, appliances 1–2), consistent along the seam    |
| Weld bead                  | 6–10 mm wide, 1–3 mm proud, ripple every 2–4 mm, heat tint 10–30 mm |
| Rivet head                 | dome Ø ≈ 1.6–1.8 d, rows evenly pitched                             |
| Sheet metal                | 0.8–3 mm thick with rolled or hemmed edges, never zero-thickness    |

Assemblies must explain how they hold together: every panel has fasteners or a hinge, every
pipe has supports every 1.5–3 m, every hatch has a seal gap. Model primary gaps as real geometry
(offset inset faces) so AO and shadows read them; pair with crisp high-res normal detail for fine
rivets and seams.

## 7. Crisp hero normals & livery authoring

- **Dedicated seam-unwrapped UVs for hero surfaces:** do not box-project vehicle skins, cockpit
  consoles, signage, or liveries—unwrap continuous islands with seams hidden along real panel breaks
  so stripes, lettering, and rivets flow without distortion.
- **Resolution matched to camera distance:** author `2048–4096 px` albedo/normal/ARM maps for
  close-up hero vehicles, cockpits, and instruments (`--preset hero`). Never blur height maps or
  downsample hero normals to `512 px` just to chase a diorama byte cap—keep micro-bevels and panel
  lines razor-sharp, and use WebP `-q 86 -sharp_yuv` or KTX2 UASTC for clean compression.
- **Bake crisp micro-relief from float height or high-poly Cycles:** keep tangent normal baking in
  32-bit float (`float_buffer=True`) until final encode to avoid stair-stepped banding across curved
  painted metal and glass-like clearcoat.

## 8. Weathering driven by cause

| Effect            | Where                                                      | Mask recipe                                                        |
| ----------------- | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| Edge wear         | convex edges reachable by hands, feet, tools               | cavity term < 0 (convex) × height band 0.3–1.8 m                   |
| Grime             | cavities, inside corners, splash zone 0–0.4 m above ground | AO low × (1 − height / 0.4 m)                                      |
| Water streaks     | below sills, ledges, fasteners, roof edges                 | vertical streak noise starting under overhang, fading down 0.3–2 m |
| Rust bleed        | below steel fasteners/edges onto lighter surfaces          | streak length 5–30 × bolt Ø, orange-brown, narrower downward       |
| Sun bleach        | up- and equator-facing faces                               | albedo +5–15 %, saturation −20 % by `n.z` and facing               |
| Biological growth | shaded, damp, pole-facing, near ground                     | see moss rules in the organic reference                            |

```python
def weathering_mask(world_z, n, ao, curvature, ground_z=0.0):
    h = world_z - ground_z
    wear = np.clip(-curvature * 4.0, 0, 1) * ((h > 0.3) & (h < 1.8))
    grime = np.clip((1 - ao) * 1.5, 0, 1) * np.clip(1 - h / 0.4, 0.2, 1)
    return wear, grime
```

Weathering amplitude scales with story: a showroom object gets 0–5 %, a working machine 15–30 %,
an abandoned ruin 40–70 %. Keep albedo in physical range after blending dirt.

## 9. Rubble piles and settled contact

- Size distribution: power law (N ∝ size^-2 to ^-3): a few large blocks, many fist-sized,
  a fine fraction filling gaps. Fragments are angular with fresh-break faces (fracture planes).
- Granular segregation: big pieces roll to the base and periphery; fines stay in the core and top.
  Pile flanks settle at 33–40°.
- Settle deterministically by raycasting each piece onto the ground plus already-placed pieces,
  largest first, then resting on its lowest point:

```python
def settle(piece_bm, xy, support_bvh, rng):
    rot = Matrix.Rotation(rng.uniform(0, math.tau), 4, 'Z') @ Matrix.Rotation(
        rng.uniform(-0.4, 0.4), 4, 'X')
    bmesh.ops.transform(piece_bm, matrix=rot, verts=piece_bm.verts)
    lowest = min(v.co.z for v in piece_bm.verts)
    best_drop = None
    for v in piece_bm.verts:                         # tightest gap under any vertex = contact
        hit = support_bvh.ray_cast(Vector((xy[0] + v.co.x, xy[1] + v.co.y, 50.0)),
                                   Vector((0, 0, -1)), 100.0)[0]
        if hit is not None:
            drop = v.co.z - hit.z
            best_drop = drop if best_drop is None else min(best_drop, drop)
    z = -best_drop if best_drop is not None else -lowest
    sink = 0.15 * (max(v.co.z for v in piece_bm.verts) - lowest)    # bed in 10–30 %
    bmesh.ops.translate(piece_bm, vec=Vector((xy[0], xy[1], z - sink)), verts=piece_bm.verts)
```

- After each placement, rebuild (or append to) the support BVH so later pieces rest on earlier ones.
- For true physical stacks, run a headless rigid-body pass: add `scene.rigidbody_world`, give
  pieces convex-hull shapes, step `scene.frame_set(f)` for ~120 frames at fixed substeps, then
  `bpy.ops.object.visual_transform_apply()`; fixed seeds and steps keep it deterministic.
- Validate with the grounding check, allow-listing rubble for embedding but failing on floaters.

## 10. Smooth outline normals (`_SMOOTHNORMAL`) for NPR inverted-hull outlines

Flat-shaded or sharp-creased meshes split vertices on export, so inverted-hull outline shaders that
extrude along `NORMAL` tear open at hard corners. Bake area-weighted averaged vertex normals into a
custom `FLOAT_VECTOR` attribute prefixed with `_` (verified in Blender 5.3):

```python
from mathutils import Vector

def bake_smooth_outline_normals(bm, mesh, obj=None):
    """Store area-weighted smooth normals in glTF Y-up space on `_SMOOTHNORMAL`.

    Note: Blender's glTF exporter does NOT transform custom FLOAT_VECTOR attributes when applying
    object transforms (`export_apply=True`). Either apply object rotation/scale before baking
    (`bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)`), or pass `obj`
    so each normal is transformed by `obj.matrix_world.to_3x3().inverted_safe().transposed()`.
    """
    bm.normal_update()
    normal_mat = obj.matrix_world.to_3x3().inverted_safe().transposed() if obj is not None else None
    smooth = {}
    for v in bm.verts:
        acc = Vector((0.0, 0.0, 0.0))
        for f in v.link_faces:
            acc += f.normal * f.calc_area()
        n = acc.normalized() if acc.length > 1e-8 else v.normal.normalized()
        if normal_mat is not None:
            n = (normal_mat @ n).normalized()
        smooth[v.index] = n
    attr = mesh.attributes.new(name='_SMOOTHNORMAL', type='FLOAT_VECTOR', domain='POINT')
    for i in range(len(mesh.vertices)):
        n = smooth[i]
        # Blender's glTF exporter does NOT axis-convert custom attributes under export_yup=True:
        # remap Blender Z-up (x, y, z) -> glTF Y-up (x, z, -y) explicitly
        attr.data[i].vector = (n.x, n.z, -n.y)
```

- When exporting with `export_apply=True` on rotated/scaled objects, either apply object transforms
  before baking or pass `obj` to multiply by `obj.matrix_world.to_3x3().inverted_safe().transposed()`
  so `_SMOOTHNORMAL` stays aligned with the exported mesh vertices.
- Pass `export_attributes=True` to `bpy.ops.export_scene.gltf(...)` (probe `'export_attributes' in
  props` first) so `_SMOOTHNORMAL` exports as a `VEC3` primitive attribute.
- In Three.js (`GLTFLoader`), custom attributes are lowercased automatically — read it in TSL via
  `attribute('_smoothnormal', 'vec3')` (`vitrine-threejs-webgpu` → `references/npr-and-stylized.md`).

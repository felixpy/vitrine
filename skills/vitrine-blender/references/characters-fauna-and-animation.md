# Characters, Fauna, Baking, LODs and Animation

Purpose: extend the headless Blender 5.x pipeline beyond static `bmesh` props with Geometry Nodes
instancing, high-to-low Cycles texture baking, automated LODs, seam/lightmap UVs, layered
fur/feather cards and rigged glTF animation export.

## Contents

1. Geometry Nodes scattering and glTF instancing
2. High-to-low Cycles texture baking
3. LOD and Decimate generation
4. Seam-based UVs and lightmap UV2 (TEXCOORD_1)
5. Fauna, characters and fur/hair/feather cards
6. Armatures, skinning, shape keys and NLA glTF export

## 1. Geometry Nodes scattering and glTF instancing

Use a `NODES` modifier (`DistributePointsOnFaces` in `POISSON` mode + `InstanceOnPoints`) for
repeatable surface scattering (pebbles, bolts, tufts) with a fixed `Seed` socket.

Blender's glTF exporter only writes `EXT_mesh_gpu_instancing` for **linked-duplicate child objects
under an Empty** — raw Geometry Nodes instances are skipped on export unless converted or realized.

| Goal                                                                                   | Strategy                                                                                                              | Trade-off                                              |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| One mesh copy, one draw call (`EXT_mesh_gpu_instancing`)                               | Read `depsgraph.object_instances` → linked duplicates under an Empty; remove GN modifier; `export_gpu_instances=True` | Smallest GLB, uniform material per prototype           |
| Merged static mesh (for world-space AO bake or single draw call of varied small parts) | Append `GeometryNodeRealizeInstances` before `NodeGroupOutput`; export with `export_apply=True`                       | Larger GLB; lets every instance carry unique vertex AO |

```python
dg = bpy.context.evaluated_depsgraph_get()
parent = bpy.data.objects.new('Scattered_Instances', None)
bpy.context.collection.objects.link(parent)
for idx, inst in enumerate(i for i in dg.object_instances if i.is_instance and i.object.type == 'MESH'):
    dup = bpy.data.objects.new(f'Inst_{idx:04d}', proto.data)
    dup.matrix_world = inst.matrix_world.copy()
    dup.parent = parent
    bpy.context.collection.objects.link(dup)
surface.modifiers.remove(scatter_mod)
```

Keep single-material meshes on instanced prototypes (multi-material instances may split or omit
attributes under `EXT_mesh_gpu_instancing`).

## 2. High-to-low Cycles texture baking

Bake fine sculpts (bevels, fabric folds, fur relief, bolted armor) onto clean low-poly shells in
headless Cycles CPU so detail stays crisp inside the scene's target asset budget.

| Map                   | Bake type                             | Color space / buffer             | Key settings                                                                      |
| --------------------- | ------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------- |
| Tangent normal        | `NORMAL`                              | `Non-Color`, `float_buffer=True` | `normal_space='TANGENT'`, `+X/+Y/+Z` (OpenGL for glTF)                            |
| Ambient occlusion     | `AO`                                  | `Non-Color`                      | 32–64 Cycles samples; pack into ARM red channel                                   |
| Curvature / edge wear | `EMIT`                                | `Non-Color`                      | High-poly `ShaderNodeNewGeometry.Pointiness` (or `Bevel` dot `Normal`) → Emission |
| Albedo / roughness    | `DIFFUSE` (`{'COLOR'}`) / `ROUGHNESS` | `sRGB` / `Non-Color`             | Disable Direct/Indirect passes when baking albedo                                 |

```python
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 32

img = bpy.data.images.new('Bake_Normal', width=1024, height=1024, alpha=False, float_buffer=True)
img.colorspace_settings.name = 'Non-Color'
node = low_mat.node_tree.nodes.new('ShaderNodeTexImage')
node.image = img
low_mat.node_tree.nodes.active = node  # active image node receives the bake

bpy.ops.object.select_all(action='DESELECT')
high_obj.select_set(True)
low_obj.select_set(True)
bpy.context.view_layer.objects.active = low_obj
bpy.ops.object.bake(
    type='NORMAL', use_selected_to_active=True,
    use_cage=False, cage_extrusion=0.02, max_ray_distance=0.08,
    margin=16, margin_type='EXTEND',
    normal_space='TANGENT', normal_r='POS_X', normal_g='POS_Y', normal_b='POS_Z',
)
```

- Always bake tangent normals into a 32-bit `float_buffer=True` image and quantize only on final
  WebP/KTX2 encode; baking straight to 8-bit causes visible stair-step banding on smooth curves.
- Use a dedicated inflated `cage_object` (`use_cage=True`, identical vertex count/order to `low_obj`)
  on tight corners and fingers where ray extrusion crosses neighbouring parts.
- Set `margin=16` (`margin_type='EXTEND'`) at 1024 px (8 px at 512 px) so mip levels never sample
  black gutter pixels across UV seams.

## 3. LOD and Decimate generation

Generate discrete LODs from the high-detail game mesh using `DECIMATE` (`COLLAPSE`) while locking
UV seams, sharp borders and material boundaries so baked textures never slide.

| Level    | Suffix  | Triangle share | Typical screen-height band | Notes                                            |
| -------- | ------- | -------------- | -------------------------- | ------------------------------------------------ |
| Hero     | `_LOD0` | 100 %          | > 20 % of viewport         | Full bevels, facial loops, silhouette cards      |
| Mid      | `_LOD1` | 35–45 %        | 5–20 % of viewport         | Collapse interior flats, keep silhouette & seams |
| Far      | `_LOD2` | 12–18 %        | 2–5 % of viewport          | Strip small fasteners/trim; optional baked proxy |
| Impostor | `_LOD3` | 2–8 tris       | < 2 % of viewport          | Crossed/billboard cards or oct-impostor atlas    |

```python
def make_lod(src_obj, ratio, suffix, protect_group=None):
    lod = src_obj.copy()
    lod.data = src_obj.data.copy()
    lod.name = f'{src_obj.name}_{suffix}'
    bpy.context.collection.objects.link(lod)
    dm = lod.modifiers.new('Decimate', 'DECIMATE')
    dm.decimate_type = 'COLLAPSE'
    dm.ratio = ratio
    dm.use_collapse_triangulate = True
    dm.delimit = {'UV', 'SHARP', 'MATERIAL'}
    if protect_group and protect_group in lod.vertex_groups:
        dm.vertex_group = protect_group
        dm.invert_vertex_group = True  # weights near 1.0 (eyes, silhouette) resist collapse
    bpy.context.view_layer.objects.active = lod
    bpy.ops.object.modifier_apply(modifier=dm.name)
    return lod
```

Verify `_LOD1` and `_LOD2` on silhouette shots: if a silhouette collapses unevenly, weight-paint
(or script-assign) a `LOD_Protect` vertex group on outer profile loops and facial features.

## 4. Seam-based UVs and lightmap UV2 (TEXCOORD_1)

Box projection works for tileable stone and timber; hero characters, fauna and baked assets need
continuous islands with seams tucked out of camera sight.

- Mark seams (`edge.seam = True`) along sharp edges (`calc_face_angle > 50°`), clothing seams,
  inner limbs, belly centerlines and undersides — never across a forehead or snout.
- Unwrap with `bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.008)` for organic forms (lowest
  angular stretch) or `method='CONFORMAL'` for hard-surface plates. Use `bpy.ops.uv.smart_project`
  (`angle_limit=math.radians(66)`, `island_margin=0.02`) for quick mechanical shells.
- Add a second UV layer for baked lightmaps or unique AO (`TEXCOORD_1` in glTF): strictly
  non-overlapping, zero mirrored islands, inside `[0, 1]`, with ≥ 4 px padding at target resolution
  (`margin = 4 / 512 ≈ 0.008` for 512 px).

```python
uv2 = obj.data.uv_layers.new(name='UVMap_Lightmap')
obj.data.uv_layers.active = uv2
bpy.context.view_layer.objects.active = obj
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02, scale_to_bounds=True)
bpy.ops.object.mode_set(mode='OBJECT')
obj.data.uv_layers.active_index = 0  # restore primary TEXCOORD_0 as active
```

## 5. Fauna, characters and fur/hair/feather cards

> **Capability-boundary rule:** never approximate photorealistic mammals, quadrupeds, human bodies,
> faces, or draped garments from scratch with raw Python `bmesh` tubes or primitives. For photoreal
> organic subjects, **import a real sculpted/rigged glTF or FBX base mesh** and use headless Blender
> scripts for proportion/transform cleanup, weight normalization, LOD generation, Cycles map baking,
> fur/feather card dressing, NLA clip packing, and `export_apply=False` glTF export. Reserve pure
> `bmesh` characters strictly for intentional stylized, geometric, or mechanical forms.

- **Metric proportions and joint topology**: verify real biological dimensions (head-to-body ratio,
  shoulder height, stride) on imported base meshes or stylized rigs. Keep 3 edge loops at every
  bending joint (1 hinge loop plus 2 flanking support loops spaced 1–3 cm apart) so elbows, knees,
  hocks, neck and spine hold volume under 90–130° flexion; push 5-edge poles onto rigid areas away
  from hinges.
- **Layered fur, hair and feather cards**: build on top of a watertight base skin mesh using 3 card
  tiers — dense broad undercoat cards hiding the base mesh, mid directional tuft cards following
  muscle flow, and sparse tapered silhouette cards along spines, ears, tails and wings. Root every
  strand at `V = 0`, bend cards along 3–5 segments so they never vanish edge-on, and follow the
  edge-dilation (`-exact`) and mip-coverage rules in `references/organic-and-botanicals.md`.
- **Custom normal transfer from a smooth proxy hull**: individual fur/feather cards flash harsh
  facets under directional light unless their normals inherit the smooth macro volume of the body.

```python
cards_obj.data.shade_smooth()
dt = cards_obj.modifiers.new('HullNormals', 'DATA_TRANSFER')
dt.object = proxy_hull_obj              # smooth inflated silhouette mesh (not exported)
dt.use_loop_data = True
dt.data_types_loops = {'CUSTOM_NORMAL'}
dt.loop_mapping = 'POLYINTERP_NEAREST'
bpy.context.view_layer.objects.active = cards_obj
bpy.ops.object.modifier_apply(modifier=dt.name)
```

## 6. Armatures, skinning, shape keys and NLA glTF export

| Constraint                 | Web budget / rule                                      | Why                                           |
| -------------------------- | ------------------------------------------------------ | --------------------------------------------- |
| Bone count                 | ≤ 64 hero character/fauna; ≤ 24 background             | Fits mobile/WebGPU uniform skinning buffers   |
| Weights per vertex         | Strictly ≤ 4 (`JOINTS_0` / `WEIGHTS_0`)                | Standard glTF single-set GPU skinning limit   |
| Bind transforms            | Apply rotation & scale `(1, 1, 1)` on armature + mesh  | Non-uniform bind scale shears skinned normals |
| Shape keys (morph targets) | ≤ 8–16 active targets per mesh                         | Morph buffers multiply vertex footprint       |
| Clip organization          | One named NLA track per action (`Idle`, `Walk`, `Run`) | Clean multi-clip `animations[]` array in glTF |

Normalize and clamp skin weights before export:

```python
bpy.context.view_layer.objects.active = skinned_mesh
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
```

Push each animation `Action` onto its own NLA track (`trk = arm.animation_data.nla_tracks.new();
trk.name = act.name; trk.strips.new(act.name, 1, act)`), then clear `arm.animation_data.action =
None` so the active action does not duplicate a strip. Export with:

```python
bpy.ops.export_scene.gltf(
    filepath=out_glb, export_format='GLB', export_yup=True,
    export_apply=False,                         # MUST be False to keep skins & shape keys
    export_skins=True, export_morph=True, export_morph_normal=True,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_nla_strips=True,
    export_force_sampling=True, export_optimize_animation_size=True,
    export_draco_mesh_compression_enable=True,
    export_draco_position_quantization=14,      # 14 bits prevents seam cracks during bending
    export_draco_normal_quantization=10, export_draco_texcoord_quantization=10,
)
```

- **Never set `export_apply=True` on skinned or shape-key meshes**: applying modifiers freezes the
  armature deformation into rest geometry and strips every shape key. Apply non-deforming modifiers
  (Bevel, Mirror, DataTransfer) in Python before parenting to the armature, leaving only `ARMATURE`.
- **Compression caveats**: raise Draco position quantization to `14` on skinned characters/fauna so
  mirrored center seams do not crack during animation, or prefer Meshopt (`EXT_meshopt_compression`)
  when shipping morph targets (Draco skips morph target delta compression and can re-order vertices
  if misused). Keep `export_force_sampling=True` whenever bones use IK or constraints so baked
  world transforms match Blender at 24/30/60 fps in the runtime.
- **Runtime playback, retargeting & IK hand-off**: once exported, wire deterministic
  `AnimationMixer` stepping, `SkeletonUtils.clone()` / `retargetClip()`, locomotion state machines,
  2-bone foot IK, and disposal via sibling skill `vitrine-threejs-webgpu`
  (`character-animation-retargeting.md`).

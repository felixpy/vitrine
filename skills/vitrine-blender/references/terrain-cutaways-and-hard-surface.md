# Hard-Surface Detailing & Opt-In Terrain Cutaways

Catmull-Clark SubD hard-surface modeling, architectural/mechanical detailing, crisp hero
normals/liveries, causal weathering, settled rubble, smooth NPR outline normals, and—when a boxed
diorama is requested—opt-in metric section cutaways in headless Blender 5.x.

## 1. Opt-In Cutaways: Natural vs. Engineered Sections

> **Opt-in diorama technique:** §1–§4 apply **only** when the concept calls for a boxed cutaway or
> diorama plinth. For full-bleed worlds, interiors, or vehicles, extend terrain/architecture to the
> horizon or room boundary instead.

Never mix natural strata with engineered construction (e.g. asphalt straight onto humus):

| Aspect      | Natural strata                            | Engineered section                                   |
| ----------- | ----------------------------------------- | ---------------------------------------------------- |
| Boundaries  | wavy, gradational (2–10 cm transitions)   | ruler-flat, sharp, parallel to finished surface      |
| Thickness   | varies laterally ±30–50 %                 | constant ±5 mm (wearing course) to ±20 mm (base)     |
| Inclusions  | roots, burrows, clasts growing with depth | graded aggregate, pipes, rebar, warning tape         |
| Edge of cut | crumbly, overhanging roots, talus at foot | saw-cut or formwork-straight (2–5 mm concrete arris) |

Only overlap: an engineered subgrade **is** the natural B/C horizon at the base of the cut.

## 2. Natural Ground: Horizons, Micro-Density & Strata Texture

| Horizon               | Typical thickness                | Material & structure cues                                         |
| --------------------- | -------------------------------- | ----------------------------------------------------------------- |
| O: litter/humus       | 2–10 cm (forest), ~0 (grassland) | near-black brown, fibrous, roughness `0.9–1.0`                    |
| A: topsoil            | 10–30 cm                         | dark brown, crumb structure, dense fine roots, albedo `0.05–0.12` |
| B: subsoil            | 30–100 cm                        | ochre/red/grey clay, blocky peds, fewer thick roots               |
| C: weathered regolith | 0.5–5 m                          | fractured parent rock, angular clasts growing with depth          |
| R: bedrock            | below                            | jointed bedding planes (`0.3–2 m` spacing), consistent dip        |

- **Roots & repose:** 80–90% root mass in top `0.3–0.6 m`, lateral spread `2–3×` crown radius. Dry
  sand repose `30–34°`, gravel/talus `33–37°`, angular scree `<= 40°` (steeper requires bedrock,
  roots, retaining wall, or wet cohesion). Riverbanks: steep outer cut bank, gentle inner point bar,
  `5–20 cm` waterline stain.
- **3-scale micro-density on exposed banks/riverbeds:** (1) macro fractured strata ledges (never
  smooth sine hills), (2) meso GPU-instanced `3–15 cm` cobbles embedded `20–40%` in gullies/skirts,
  (3) micro normal detail (`>= 256 px/m` or triplanar) + `float_color` crevice AO (`0.30–0.45`).
- **Strata texture (`V = 1` at surface):** warp `v` with periodic 3-octave value fBm (`warp_amp = 0.04`),
  blend ordered `[(top_v, rgb), ...]` bands over `~1.5%` ramps so layers never cross, then modulate by
  high-freq grit `(0.85 + 0.3 * tile_noise_2d(u, v, 96, 96))`.

## 3. Engineered Ground: Pavements, Slabs & Utility Trenches

| Element / Layer                   | Metric dimensions & cues                                                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asphalt wearing / binder course   | `30–50 mm` fine (`r 0.75–0.9`) / `50–100 mm` visible aggregate                                                                                                                              |
| Base / sub-base / subgrade        | `150–300 mm` `20–40 mm` stone / `150–300 mm` granular / native B/C                                                                                                                          |
| Road slab / blinding / floor slab | `150–300 mm` on `100–200 mm` base / `50–100 mm` / `100–150 mm` slab                                                                                                                         |
| Strip footing & rebar             | `0.6–1.0 m × 0.2–0.4 m` below frost (`0.5–1.5 m`); Ø`10–16 mm` @ `150–300 mm`, `40–75 mm` cover                                                                                             |
| Sidewalk / curb                   | `100 mm` slab (joints `1.5–2 m`) / `100–150 mm` reveal (`300–450 mm` total)                                                                                                                 |
| Utility cover (to pipe top)       | Telecom `0.45–0.6 m` (Ø`50–110`), LV elec `0.6–0.9 m` (tape `0.3 m` above), Gas `0.6–0.9 m` yellow PE, Water `0.9–1.5 m` blue PE/iron, Storm/sewer `1.0–3.0 m` (`0.5–2%` slope, Ø`300–600`) |

Trench pipes sit on `100–150 mm` sand bedding with distinct selected backfill.

## 4. Cutaway Section Faces (Opt-In Diorama)

Build each layer as a closed solid derived from the shared boundary of the layer above (never two
independent noise heights), bisect with the same plane, fill & triangulate caps (n-gons fail on
concave outlines), subdivide caps (`>= 1` vert per `5 cm` for wavy natural cuts), and planar-UV caps
with `V = depth_m * repeats`:

```python
def section_cut(bm, plane_co, plane_no):
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=plane_co, plane_no=plane_no, clear_outer=True, dist=1e-6)
    edges = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    caps = bmesh.ops.holes_fill(bm, edges=edges)['faces']
    return bmesh.ops.triangulate(bm, faces=caps)['faces']
```

## 5. Architectural Proportions & Edge Bevels

| Element                | Metric value                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Stair riser / tread    | `15–18 cm` / `28–30 cm` (`2R + T = 60–65 cm`); nosing `20–30 mm`                                                                      |
| Door / ceiling / sill  | `2.0–2.1 × 0.8–0.9 m` (frame `40–60 mm`) / `2.4–3.0 m` res (`3.0–4.5 m` comm) / sill `0.8–1.0 m` (`5–10°` slope, `30–50 mm` overhang) |
| Handrail / guardrail   | `0.9–1.0 m` (Ø`35–45 mm`, `40–60 mm` clearance) / `1.0–1.1 m` (balusters `<= 100–110 mm` gap)                                         |
| Table / counter / seat | `0.72–0.76 m` / `0.90–0.92 m` / `0.43–0.46 m`                                                                                         |
| Walls / slab / brick   | int `0.10–0.15 m`, ext `0.25–0.45 m` / slab `0.20–0.30 m` / `215 × 102.5 × 65 mm` (`10 mm` joint)                                     |

Bevel every hard edge before UV/AO (`bmesh.ops.bevel` defaults to `affect='VERTICES'` and `offset=0.0`—always
pass `affect='EDGES'`, `offset > 0`, `segments=2`, `profile=0.5`, `clamp_overlap=True`, `harden_normals=True`):
machined metal/plastic `0.5–3 mm`, timber `2–6 mm`, concrete/stone `5–10 mm` (columns `10–20 mm`),
cast parts `3–10 mm` inner fillets. Cut `8–10 mm` drip grooves under overhangs.

## 6. Catmull-Clark SubD & Mechanical Fasteners

For compound hard-surface curves (fuselages, cowlings, fairings), build a quad control cage with
support loops or edge creases (`0.6–0.9`), keep quad flow along seams/cutouts, and apply `SUBSURF`
(`subdivision_type='CATMULL_CLARK'`, `levels=2`, `uv_smooth='PRESERVE_CORNERS'`) before UVs/AO.

| Detail (`d` = bolt Ø) | Proportion                                                                     |
| --------------------- | ------------------------------------------------------------------------------ |
| Hex head / washer     | flats `1.5–1.6 d`, h `0.65 d`, `0.5 mm` chamfer / Ø`2–2.2 d`, t `0.15–0.2 d`   |
| Bolt pitch / thread   | `>= 3 d` pitch, `>= 1.5 d` edge distance; `2–3` pitches past nut               |
| Panel gap / sheet     | `2–5 mm` (vehicles `3–5`, appliances `1–2`) / `0.8–3 mm` thick (hemmed/rolled) |
| Weld bead / rivet     | `6–10 mm` wide, `1–3 mm` proud, `10–30 mm` heat tint / dome Ø`1.6–1.8 d`       |

Model primary gaps as real inset geometry; pair with crisp high-res normal detail for fine rivets.

## 7. Hero Normals, Livery & Causal Weathering

- **Hero UVs & maps:** seam-unwrap hero vehicles/cockpits/liveries along real panel breaks (never
  `box_uv`); author `2048–4096 px` maps (`--preset hero`), bake high-poly/float normals in 32-bit
  `float_buffer=True` to avoid curved-metal stair-stepping, encode WebP `-q 86 -sharp_yuv` or KTX2 UASTC.
- **Causal weathering** (showroom `0–5%`, working `15–30%`, ruin `40–70%`):
  - **Edge wear:** `clip(-curvature * 4, 0, 1)` in reachable height band `0.3–1.8 m`.
  - **Grime:** `clip((1 - ao) * 1.5, 0, 1) * clip(1 - (z - ground_z) / 0.4, 0.2, 1)`.
  - **Water/rust streaks:** vertical streak noise below overhangs (`0.3–2 m`) or steel bolts (`5–30×` bolt Ø).
  - **Sun bleach:** up/equator-facing `+5–15%` albedo, `−20%` saturation.

## 8. Rubble Piles & Settled Contact

Power-law size distribution (`N ∝ size^-2..-3`), angular fracture faces, big blocks at periphery and
fines in core (`33–40°` flank angle). Settle largest-first by rotating randomly, raycasting every
vertex downward against `support_bvh` to find the tightest contact `min(v.co.z - hit.z)`, embedding
`10–30%` of piece height, and appending placed geometry to `support_bvh`. For physical stacks, step
headless `scene.rigidbody_world` (`~120` fixed substeps, convex hulls) then `visual_transform_apply()`.

## 9. Smooth Outline Normals (`_SMOOTHNORMAL`) for NPR Hulls

Hard-edged meshes split vertices on export, tearing inverted-hull outlines at corners. Bake
area-weighted smooth vertex normals into custom `FLOAT_VECTOR` attribute `_SMOOTHNORMAL`:

```python
def bake_smooth_outline_normals(bm, mesh, obj=None):
    bm.normal_update()
    n_mat = obj.matrix_world.to_3x3().inverted_safe().transposed() if obj is not None else None
    smooth = {}
    for v in bm.verts:
        acc = sum((f.normal * f.calc_area() for f in v.link_faces), Vector())
        n = acc.normalized() if acc.length > 1e-8 else v.normal.normalized()
        smooth[v.index] = (n_mat @ n).normalized() if n_mat is not None else n
    attr = mesh.attributes.new(name='_SMOOTHNORMAL', type='FLOAT_VECTOR', domain='POINT')
    for i in range(len(mesh.vertices)):
        n = smooth[i]
        # glTF exporter does NOT axis-convert or apply object transforms to custom attributes:
        attr.data[i].vector = (n.x, n.z, -n.y)  # Blender Z-up -> glTF Y-up
```

Apply rotation/scale before baking (or pass `obj`), export with `export_attributes=True` (probe RNA
props first), and read in Three.js TSL via `attribute('_smoothnormal', 'vec3')` (`GLTFLoader`
lowercases custom attribute names).

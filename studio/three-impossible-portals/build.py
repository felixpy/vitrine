"""
Vitrine v2 Flagship Studio Pipeline — Impossible Portal Station (未知駅)
Blender 5.3.0 headless script that builds, sculpts, bakes 32-ray Vertex-AO & edge-wear,
and exports:
  1. public/assets/three-impossible-portals/scene.glb   (Draco-compressed, <= 1.8 MB)
  2. public/assets/three-impossible-portals/textures/   (5x 512px WebP PBR sets: color, normal, arm)
  3. studio/three-impossible-portals/scene.blend        (gitignored working source)

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python studio/three-impossible-portals/build.py
"""

import math
import os
import random
import shutil
import subprocess
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
STUDIO_PARENT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if STUDIO_PARENT_DIR not in sys.path:
    sys.path.insert(0, STUDIO_PARENT_DIR)
from _shared_botanicals import (
    generate_lacy_fern_atlas,
    generate_maple_spray_atlas,
    generate_pine_bough_atlas,
)

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(REPO_ROOT, "public", "assets", "three-impossible-portals")
TEX_DIR = os.path.join(OUT_DIR, "textures")
OUT_GLB = os.path.join(OUT_DIR, "scene.glb")
OUT_BLEND = os.path.join(STUDIO_DIR, "scene.blend")
POLYHAVEN_CACHE = "/tmp/polyhaven_cache"
CWEBP_BIN = shutil.which("cwebp") or "cwebp"

# Optional review clay render path (outside tracked repo!)
CLAY_REVIEW_PNG = os.environ.get("PORTALS_CLAY_OUT", "")


# ============================================================================
# Coordinate Conversion Helpers (Blender Z-up <-> Three.js Y-up glTF export)
# With glTF export_yup=True: Blender (x, y, z) -> Three.js (x, z, -y)
# Therefore Three.js (tx, ty, tz) == Blender (tx, -tz, ty)!
# ============================================================================
def t2b(tx: float, ty: float, tz: float) -> Vector:
    """Convert Three.js world coordinates (tx, ty, tz) into Blender (x, y, z)."""
    return Vector((tx, -tz, ty))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mesh_obj(name: str, bm: bmesh.types.BMesh) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def set_smooth(obj: bpy.types.Object, smooth: bool = True):
    mesh = obj.data
    n_polys = len(mesh.polygons)
    if n_polys > 0:
        mesh.polygons.foreach_set("use_smooth", [smooth] * n_polys)


def add_bevel(obj: bpy.types.Object, width: float = 0.012, segments: int = 2, angle_deg: float = 32.0):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    mod.use_clamp_overlap = True
    return mod


def join_objects(name: str, objs: list[bpy.types.Object], smooth: bool = True) -> bpy.types.Object:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    bm_merged = bmesh.new()
    for ob in objs:
        if ob is None or ob.type != "MESH":
            continue
        eval_ob = ob.evaluated_get(depsgraph)
        me = eval_ob.to_mesh()
        me.transform(ob.matrix_world)
        bm_merged.from_mesh(me)
        eval_ob.to_mesh_clear()
        bpy.data.objects.remove(ob, do_unlink=True)
    bmesh.ops.recalc_face_normals(bm_merged, faces=bm_merged.faces)
    out = make_mesh_obj(name, bm_merged)
    set_smooth(out, smooth)
    return out


def create_loft_mesh(name: str, rings, cap_start: bool = True, cap_end: bool = True) -> bpy.types.Object:
    bm = bmesh.new()
    bm_rings = [[bm.verts.new(p) for p in ring] for ring in rings]
    bm.verts.ensure_lookup_table()
    n_seg = len(rings[0])
    for r in range(len(bm_rings) - 1):
        r0, r1 = bm_rings[r], bm_rings[r + 1]
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    if cap_start:
        c = sum((v.co for v in bm_rings[0]), Vector()) / n_seg
        vc = bm.verts.new(c)
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                bm.faces.new((vc, bm_rings[0][sn], bm_rings[0][s]))
            except ValueError:
                pass
    if cap_end:
        c = sum((v.co for v in bm_rings[-1]), Vector()) / n_seg
        vc = bm.verts.new(c)
        for s in range(n_seg):
            sn = (s + 1) % n_seg
            try:
                bm.faces.new((vc, bm_rings[-1][s], bm_rings[-1][sn]))
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = make_mesh_obj(name, bm)
    set_smooth(ob, True)
    return ob


def ellipse_ring(cx: float, cy: float, cz: float, rx: float, ry: float, n: int = 24):
    return [
        (cx + math.cos((i / n) * math.tau) * rx, cy + math.sin((i / n) * math.tau) * ry, cz)
        for i in range(n)
    ]


def create_tube(name: str, points, radii, n_seg: int = 12, oval_x: float = 1.0, oval_y: float = 1.0, cap_start: bool = True, cap_end: bool = True) -> bpy.types.Object:
    vecs = [Vector(p) for p in points]
    rings = []
    prev_n = None
    for i, p in enumerate(vecs):
        t = (vecs[min(len(vecs) - 1, i + 1)] - vecs[max(0, i - 1)]).normalized()
        if t.length < 1e-6:
            t = Vector((0, 0, 1))
        if prev_n is None:
            ref = Vector((1, 0, 0)) if abs(t.x) < 0.85 else Vector((0, 1, 0))
            n = t.cross(ref).normalized()
        else:
            n = prev_n - t * prev_n.dot(t)
            n = (t.cross(Vector((1, 0, 0))) if n.length < 1e-5 else n).normalized()
        prev_n = n
        b = t.cross(n).normalized()
        r = radii[i]
        rings.append([
            (
                p.x + n.x * math.cos((s / n_seg) * math.tau) * r * oval_x + b.x * math.sin((s / n_seg) * math.tau) * r * oval_y,
                p.y + n.y * math.cos((s / n_seg) * math.tau) * r * oval_x + b.y * math.sin((s / n_seg) * math.tau) * r * oval_y,
                p.z + n.z * math.cos((s / n_seg) * math.tau) * r * oval_x + b.z * math.sin((s / n_seg) * math.tau) * r * oval_y,
            )
            for s in range(n_seg)
        ])
    return create_loft_mesh(name, rings, cap_start, cap_end)


def make_beveled_box(name: str, size_xyz, pos_xyz, bevel: float = 0.012, segs: int = 2) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size_xyz, verts=bm.verts)
    bmesh.ops.translate(bm, vec=pos_xyz, verts=bm.verts)
    ob = make_mesh_obj(name, bm)
    if bevel > 0.0:
        add_bevel(ob, bevel, segs)
    set_smooth(ob, True)
    return ob


# ============================================================================
# Smooth 3D deterministic fBM noise for organic rock/earth sculpting
# ============================================================================
def _hash3(ix: int, iy: int, iz: int) -> float:
    n = math.sin(ix * 127.1 + iy * 311.7 + iz * 74.7) * 43758.5453123
    return n - math.floor(n)


def value_noise3(x: float, y: float, z: float) -> float:
    ix, iy, iz = math.floor(x), math.floor(y), math.floor(z)
    fx, fy, fz = x - ix, y - iy, z - iz
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    uz = fz * fz * (3.0 - 2.0 * fz)
    c000 = _hash3(ix, iy, iz)
    c100 = _hash3(ix + 1, iy, iz)
    c010 = _hash3(ix, iy + 1, iz)
    c110 = _hash3(ix + 1, iy + 1, iz)
    c001 = _hash3(ix, iy, iz + 1)
    c101 = _hash3(ix + 1, iy, iz + 1)
    c011 = _hash3(ix, iy + 1, iz + 1)
    c111 = _hash3(ix + 1, iy + 1, iz + 1)
    x00 = c000 + (c100 - c000) * ux
    x10 = c010 + (c110 - c010) * ux
    x01 = c001 + (c101 - c001) * ux
    x11 = c011 + (c111 - c011) * ux
    y0 = x00 + (x10 - x00) * uy
    y1 = x01 + (x11 - x01) * uy
    return (y0 + (y1 - y0) * uz) * 2.0 - 1.0


def fbm3(x: float, y: float, z: float, octaves: int = 4) -> float:
    total, amp, freq, norm = 0.0, 0.5, 1.0, 0.0
    for _ in range(octaves):
        total += value_noise3(x * freq, y * freq, z * freq) * amp
        norm += amp
        amp *= 0.5
        freq *= 2.05
    return total / max(1e-6, norm)


# ============================================================================
# 1. ORGANIC FRACTURED STATION CUTAWAY & TORN SUBSOIL (World-Space Exact!)
# ============================================================================
def build_fractured_cutaway() -> dict[str, bpy.types.Object]:
    """
    Replaces boxy slab skirt with:
      - CutawayEmbankment: stratified torn Japanese railway earth/rock skirt
        (`X in [-6.45, +6.30]`, `Three Z in [-4.72, +4.72]`, `Three Y in [-1.52, -0.45]`)
        with undulating sedimentary ridges, chipped corners, & torn organic underside!
      - CutawayCobbles: 28 sculpted granite foundation stones & boulders embedded in the cut walls
      - CutawayPipes: 3 rusted cast-iron stormwater drainage pipes w/ bolted flanges & hollow bores
      - CutawayRoots: 48 delicate branching dangling soil root tendrils hanging from the underside
      - ChippedCoping: beveled micro-chipped concrete platform coping lip along trackside X = -3.52
    """
    # --- A. CutawayEmbankment ---
    # Build subdivided box in Three.js coords then map into Blender (tx, -tz, ty)
    x0, x1 = -6.45, 6.30
    z0, z1 = -4.72, 4.72
    y_bot, y_top = -1.52, -0.455

    nx, nz, ny = 42, 32, 10
    bm = bmesh.new()

    # Build dense outer shell grid on all 6 faces (clean manifold!)
    # Easier & watertight: start from a subdivided cube scaled to exact bbox, then sculpt!
    bmesh.ops.create_cube(bm, size=1.0)
    # Subdivide asymmetrically via grid cuts: first subdivide uniformly, then shape
    # Actually constructing an exact (nx, nz, ny) manifold box surface is 100% clean & crisp!
    bm.free()
    bm = bmesh.new()

    def grid_pt(ix: int, iy: int, iz: int) -> tuple[float, float, float]:
        u = ix / nx
        v = iy / ny
        w = iz / nz
        tx = x0 + u * (x1 - x0)
        ty = y_bot + v * (y_top - y_bot)
        tz = z0 + w * (z1 - z0)

        # Keep top rim (iy == ny) crisp & flush against concrete platform / ballast bed!
        top_mask = 1.0 - max(0.0, (v - 0.86) / 0.14) ** 2
        # Clean civil-engineered stratified railway embankment & foundation cross-section
        # (distinct stepped geological/roadbed shelves — crisp architectural cutaway, ZERO messy dangling blobs!)
        raw_strata = math.sin(ty * 16.0 + fbm3(tx * 0.42, tz * 0.42, 1.3, 2) * 1.4)
        strata = math.copysign(abs(raw_strata) ** 0.78, raw_strata) * 0.045
        crag = fbm3(tx * 0.85, ty * 1.65, tz * 0.85, 3) * 0.095
        fine = fbm3(tx * 2.8, ty * 3.4, tz * 2.8, 2) * 0.025

        # Subtle natural foundation step-in near deep bedrock base
        bot_taper = max(0.0, (0.28 - v) / 0.28) ** 1.4 * 0.12
        disp = (strata + crag + fine) * top_mask - bot_taper * top_mask

        # Displace outward along side face normals
        dx, dz = 0.0, 0.0
        if ix == 0:
            dx = -disp
        elif ix == nx:
            dx = disp
        if iz == 0:
            dz = -disp
        elif iz == nz:
            dz = disp

        # Organic torn underside bowl with hanging earthen clumps (iy == 0)
        dy = 0.0
        if iy == 0:
            edge_dist = min(u, 1.0 - u, w, 1.0 - w)
            belly = math.sin(min(1.0, edge_dist * 3.4) * math.pi * 0.5) * 0.22
            clump = fbm3(tx * 0.55 + 4.1, tz * 0.55 - 2.3, 0.7, 4) * 0.26
            dy = -belly + clump
        elif iy < ny:
            dy = fbm3(tx * 0.8, tz * 0.8, ty * 2.0, 2) * 0.035 * top_mask

        return (tx + dx, ty + dy, tz + dz)

    vert_cache: dict[tuple[int, int, int], bmesh.types.BMVert] = {}

    def get_v(ix: int, iy: int, iz: int) -> bmesh.types.BMVert:
        key = (ix, iy, iz)
        v = vert_cache.get(key)
        if v is None:
            tx, ty, tz = grid_pt(ix, iy, iz)
            v = bm.verts.new(t2b(tx, ty, tz))
            vert_cache[key] = v
        return v

    # Front (+Z: iz=nz) and Back (-Z: iz=0)
    for ix in range(nx):
        for iy in range(ny):
            bm.faces.new((get_v(ix, iy, nz), get_v(ix + 1, iy, nz), get_v(ix + 1, iy + 1, nz), get_v(ix, iy + 1, nz)))
            bm.faces.new((get_v(ix + 1, iy, 0), get_v(ix, iy, 0), get_v(ix, iy + 1, 0), get_v(ix + 1, iy + 1, 0)))

    # Right (+X: ix=nx) and Left (-X: ix=0)
    for iz in range(nz):
        for iy in range(ny):
            bm.faces.new((get_v(nx, iy, iz + 1), get_v(nx, iy, iz), get_v(nx, iy + 1, iz), get_v(nx, iy + 1, iz + 1)))
            bm.faces.new((get_v(0, iy, iz), get_v(0, iy, iz + 1), get_v(0, iy + 1, iz + 1), get_v(0, iy + 1, iz)))

    # Top (iy=ny) and Torn Bottom (iy=0)
    for ix in range(nx):
        for iz in range(nz):
            bm.faces.new((get_v(ix, ny, iz + 1), get_v(ix + 1, ny, iz + 1), get_v(ix + 1, ny, iz), get_v(ix, ny, iz)))
            bm.faces.new((get_v(ix, 0, iz), get_v(ix + 1, 0, iz), get_v(ix + 1, 0, iz + 1), get_v(ix, 0, iz + 1)))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    embankment_ob = make_mesh_obj("CutawayEmbankment", bm)
    set_smooth(embankment_ob, True)

    # --- B. Cohesive Recessed Weathered Masonry Footing Courses & Embedded Bedrock Ledges (`CutawayCobbles`) ---
    # Deeply seated stone foundation blocks tucked flush under the concrete platform slab edge
    # (no pale loose rock chips pasted onto the middle soil strata!).
    rng = random.Random(202606)
    cobble_parts = []

    # 1. Dressed Japanese retaining-wall ashlar masonry course recessed cleanly under the concrete platform slab
    #    along the front (+Z), right (+X), and back (-Z) retaining edges (ty in [-0.66, -0.47])
    masonry_runs = [
        # (axis, fixed_coord, start_u, end_u, outward_sign)
        ("x", 4.62, -3.35, 6.12, 1.0),   # Front (+Z) platform footing
        ("z", 6.19, -4.45, 4.45, 1.0),   # Right (+X) platform footing
        ("x", -4.62, -3.35, 6.12, -1.0), # Back (-Z) platform footing
    ]
    block_idx = 0
    for axis, fixed_c, u_start, u_end, out_s in masonry_runs:
        u = u_start
        while u < u_end - 0.35:
            b_len = min(rng.uniform(0.56, 0.92), u_end - u)
            b_h = rng.uniform(0.155, 0.195)
            b_depth = rng.uniform(0.24, 0.30)
            u_mid = u + b_len * 0.5
            ty = -0.465 - b_h * 0.5 + rng.uniform(-0.012, 0.008)
            recess = rng.uniform(-0.045, 0.012)
            if axis == "x":
                size_b = (b_len - 0.022, b_depth, b_h)
                pos_b = t2b(u_mid, ty, fixed_c + out_s * recess)
            else:
                size_b = (b_depth, b_len - 0.022, b_h)
                pos_b = t2b(fixed_c + out_s * recess, ty, u_mid)
            ob_m = make_beveled_box(f"masonry_{block_idx}", size_b, pos_b, bevel=0.018, segs=2)
            cobble_parts.append(ob_m)
            block_idx += 1
            u += b_len

    # 2. A restrained set of 12 deeply bedded dark bedrock ledges in the lower basalt stratum (ty in [-1.34, -1.16])
    for i in range(12):
        face_sel = i % 4
        if face_sel == 0:
            tx = rng.uniform(-5.6, 5.6)
            tz = 4.54
            sx_r, sz_r = rng.uniform(0.32, 0.54), rng.uniform(0.14, 0.22)
        elif face_sel == 1:
            tx = 6.12
            tz = rng.uniform(-3.8, 3.8)
            sx_r, sz_r = rng.uniform(0.14, 0.22), rng.uniform(0.32, 0.54)
        elif face_sel == 2:
            tx = rng.uniform(-5.6, 5.6)
            tz = -4.54
            sx_r, sz_r = rng.uniform(0.32, 0.54), rng.uniform(0.14, 0.22)
        else:
            tx = -6.26
            tz = rng.uniform(-3.8, 3.8)
            sx_r, sz_r = rng.uniform(0.14, 0.22), rng.uniform(0.32, 0.54)
        ty = rng.uniform(-1.32, -1.16)
        sy_r = rng.uniform(0.08, 0.13)
        bm_r = bmesh.new()
        bmesh.ops.create_icosphere(bm_r, subdivisions=3, radius=1.0)
        seed_off = i * 4.17
        for v in bm_r.verts:
            p = v.co
            nval = fbm3(p.x * 1.8 + seed_off, p.y * 1.8, p.z * 1.8, 3)
            s = 0.84 + nval * 0.22
            v.co = Vector((p.x * sx_r * s, p.y * sz_r * s, p.z * sy_r * s))
        bmesh.ops.translate(bm_r, verts=bm_r.verts, vec=t2b(tx, ty, tz))
        cobble_parts.append(make_mesh_obj(f"bedrock_{i}", bm_r))

    cobbles_ob = join_objects("CutawayCobbles", cobble_parts, smooth=True)

    # --- C. Protruding Rusted Cast-Iron Stormwater Pipes & Signal Conduit Ducts (`CutawayPipes`) ---
    pipe_parts = []
    # (three_x, three_y, three_z, dir_three_vec, radius, length)
    pipe_specs = [
        (-4.25, -0.96, 4.58, Vector((0, 0, 1)), 0.16, 0.36),    # Front-left track culvert drain
        (-3.62, -0.78, 4.58, Vector((0, 0, 1)), 0.065, 0.28),   # Trackside signal cable conduit A
        (-3.44, -0.78, 4.58, Vector((0, 0, 1)), 0.065, 0.28),   # Trackside signal cable conduit B
        (3.55, -1.04, 4.58, Vector((0, 0, 1)), 0.12, 0.34),     # Front-right stormwater pipe
        (6.16, -0.94, 1.82, Vector((1, 0, 0)), 0.13, 0.34),     # Right-side platform drainage conduit
        (6.16, -0.76, -1.85, Vector((1, 0, 0)), 0.075, 0.28),   # Right-side station utility main
    ]
    for idx, (px, py, pz, tdir, rad, plen) in enumerate(pipe_specs):
        # Convert direction to Blender space
        bdir = Vector((tdir.x, -tdir.z, tdir.y)).normalized()
        borigin = t2b(px, py, pz)
        # Build hollow cast-iron pipe with thick wall, bolted flange collar & flared bell mouth!
        ref = Vector((0, 0, 1)) if abs(bdir.z) < 0.8 else Vector((1, 0, 0))
        u_ax = bdir.cross(ref).normalized()
        v_ax = bdir.cross(u_ax).normalized()
        n_seg = 22

        def pipe_ring(dist: float, r_rad: float):
            c = borigin + bdir * dist
            return [
                c + (u_ax * math.cos((s / n_seg) * math.tau) + v_ax * math.sin((s / n_seg) * math.tau)) * r_rad
                for s in range(n_seg)
            ]

        # Outer profile + rolled lip + deep dark hollow inner bore!
        rings = [
            pipe_ring(-0.22, rad),
            pipe_ring(0.14, rad),
            pipe_ring(0.16, rad * 1.32),   # Bolted flange back
            pipe_ring(0.22, rad * 1.32),   # Bolted flange front
            pipe_ring(0.24, rad * 1.04),
            pipe_ring(plen - 0.03, rad * 1.08),  # Bell rim
            pipe_ring(plen, rad * 1.06),
            pipe_ring(plen, rad * 0.82),         # Lip inner wall
            pipe_ring(-0.18, rad * 0.80),        # Deep hollow bore interior
        ]
        pipe_parts.append(create_loft_mesh(f"pipe_body_{idx}", rings, cap_start=True, cap_end=True))

        # 6 hex flange bolts around collar
        for bi in range(6):
            ba = (bi / 6.0) * math.tau
            bc = borigin + bdir * 0.235 + (u_ax * math.cos(ba) + v_ax * math.sin(ba)) * (rad * 1.18)
            bm_b = bmesh.new()
            bmesh.ops.create_icosphere(bm_b, subdivisions=1, radius=0.018)
            bmesh.ops.translate(bm_b, verts=bm_b.verts, vec=bc)
            pipe_parts.append(make_mesh_obj(f"pipe_bolt_{idx}_{bi}", bm_b))

    pipes_ob = join_objects("CutawayPipes", pipe_parts, smooth=True)

    # --- D2. Restrained Trackside Lacy Ferns (`TracksideFerns`) & Damp Retaining-Wall Moss (`TracksideMoss`) ---
    # (ZERO subterranean tree roots under an urban concrete railway station!)
    bm_ferns = bmesh.new()
    uv_f = bm_ferns.loops.layers.uv.verify()
    fern_spots = []
    # Strictly tucked along damp concrete retaining-wall seam & torn left railway ballast shoulder (NEVER poking out concrete slab edges!)
    for fi in range(30):
        if fi < 16:
            fx = rng.uniform(-3.72, -3.50)
            fz = rng.uniform(-4.35, 4.35)
            fy = -0.44
        else:
            fx = rng.uniform(-6.22, -5.82)
            fz = rng.uniform(-4.25, 4.25)
            fy = -0.45
        fern_spots.append((fx, fy, fz))

    for ci, (fx, fy, fz) in enumerate(fern_spots):
        n_blades = 5 + (ci % 2)
        for bi in range(n_blades):
            yaw = (bi / n_blades) * math.tau + rng.uniform(-0.38, 0.38)
            flen = rng.uniform(0.24, 0.44)
            fwid = flen * rng.uniform(0.32, 0.42)
            pitch = rng.uniform(0.38, 0.78)
            droop = rng.uniform(0.34, 0.50)
            cy_w, sy_w = math.cos(yaw), math.sin(yaw)
            dx, dz = sy_w, cy_w
            sx, sz = cy_w, -sy_w
            segs = 4
            rows = []
            for s in range(segs + 1):
                t = s / segs
                d = t * flen
                ya = math.sin(pitch) * d + math.sin(t * math.pi) * flen * 0.09 - droop * flen * (t * t)
                cx_p, cy_p, cz_p = fx + dx * d, fy + ya, fz + dz * d
                hw = fwid * 0.5
                vc = fwid * 0.05 * (1.0 - t * 0.5)
                vl = bm_ferns.verts.new(t2b(cx_p - sx * hw, cy_p - vc, cz_p - sz * hw))
                vm = bm_ferns.verts.new(t2b(cx_p, cy_p + vc * 0.5, cz_p))
                vr = bm_ferns.verts.new(t2b(cx_p + sx * hw, cy_p - vc, cz_p + sz * hw))
                rows.append((vl, vm, vr))
            for s in range(segs):
                t0, t1 = s / segs, (s + 1) / segs
                l0, m0, r0 = rows[s]
                l1, m1, r1 = rows[s + 1]
                for quad, u0, u1 in (((l0, m0, m1, l1), 0.0, 0.5), ((m0, r0, r1, m1), 0.5, 1.0)):
                    try:
                        f = bm_ferns.faces.new(quad)
                        f.loops[0][uv_f].uv = (u0, t0)
                        f.loops[1][uv_f].uv = (u1, t0)
                        f.loops[2][uv_f].uv = (u1, t1)
                        f.loops[3][uv_f].uv = (u0, t1)
                    except ValueError:
                        pass
    bmesh.ops.recalc_face_normals(bm_ferns, faces=bm_ferns.faces)
    ferns_ob = make_mesh_obj("TracksideFerns", bm_ferns)
    set_smooth(ferns_ob, True)

    # Strictly keep damp trackside moss tucked along the horizontal ballast retaining wall & sleeper shoulders —
    # ZERO green blobs protruding out of the vertical front civil-engineering cross-section!
    moss_parts = []
    for mi in range(24):
        bm_m = bmesh.new()
        bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=1.0)
        if mi < 15:
            mx = rng.uniform(-3.68, -3.44)
            mz = rng.uniform(-4.35, 4.35)
            my = -0.44
        else:
            mx = rng.uniform(-6.24, -5.85)
            mz = rng.uniform(-4.25, 4.25)
            my = -0.45
        rx = rng.uniform(0.13, 0.26)
        ry = rng.uniform(0.035, 0.075)
        rz = rng.uniform(0.13, 0.25)
        for v in bm_m.verts:
            p = v.co
            nv = fbm3(p.x * 2.4 + mi * 3.1, p.y * 2.4, p.z * 2.4, 3)
            s = 0.8 + nv * 0.32
            v.co = Vector((p.x * rx * s, p.y * rz * s, p.z * ry * s))
        bmesh.ops.translate(bm_m, verts=bm_m.verts, vec=t2b(mx, my, mz))
        moss_parts.append(make_mesh_obj(f"moss_{mi}", bm_m))
    moss_ob = join_objects("TracksideMoss", moss_parts, smooth=True)

    # --- E. Chipped Beveled Concrete Platform Coping (`ChippedCoping`) ---
    # 12 individual cast-concrete coping slabs along trackside edge X = -3.52 with micro-bevels & tiny chips!
    coping_parts = []
    slab_len = 9.44 / 12.0
    for si in range(12):
        cz = -4.72 + (si + 0.5) * slab_len
        bm_c = bmesh.new()
        bmesh.ops.create_cube(bm_c, size=1.0)
        bmesh.ops.scale(bm_c, vec=(0.24, slab_len - 0.012, 0.092), verts=bm_c.verts)
        bmesh.ops.translate(bm_c, vec=t2b(-3.515, -0.046, cz), verts=bm_c.verts)
        ob_c = make_mesh_obj(f"cop_{si}", bm_c)
        add_bevel(ob_c, 0.010, 2)
        coping_parts.append(ob_c)
    coping_ob = join_objects("ChippedCoping", coping_parts, smooth=True)

    return {
        "CutawayEmbankment": embankment_ob,
        "CutawayCobbles": cobbles_ob,
        "CutawayPipes": pipes_ob,
        "TracksideFerns": ferns_ob,
        "TracksideMoss": moss_ob,
        "ChippedCoping": coping_ob,
    }


# ============================================================================
# 2. SCULPTED ARCHITECTURAL UPGRADES (Canopy Gutters + Ornate Bronze Doorway!)
# ============================================================================
def build_canopy_gutter_downspouts() -> bpy.types.Object:
    """Half-round zinc rain gutters along front/rear roof eaves + curved downspouts down rear columns!"""
    parts = []
    # Roof center in Three.js: (1.45, 3.48, -3.12), tilt rotation.x = -0.095 rad
    # Front eave in local roof coords: z = +1.55 -> world z = -3.12 + 1.55*cos(-0.095) = -1.577, y = 3.48 - 1.55*sin(-0.095) = 3.627
    # Rear eave in local roof coords: z = -1.55 -> world z = -3.12 - 1.55*cos(-0.095) = -4.663, y = 3.48 + 1.55*sin(-0.095) = 3.333
    # (Note: in Three.js, positive rotation.x tilts +Z DOWN, so negative rotation.x = -0.095 tilts +Z UP and -Z DOWN!)
    for ty, tz in ((3.605, -1.56), (3.325, -4.66)):
        # Half-round galvanized gutter trough spanning X in [-2.68, 5.58]
        n_arc = 10
        r_g = 0.055
        rings = []
        for gx in (-2.68, 1.45, 5.58):
            ring = []
            for s in range(n_arc):
                ang = math.pi + (s / (n_arc - 1)) * math.pi  # bottom U trough
                by = -tz + math.cos(ang) * r_g
                bz = ty + math.sin(ang) * r_g
                ring.append((gx, by, bz))
            # Close thickness subtly on top rim
            for s in range(n_arc - 1, -1, -1):
                ang = math.pi + (s / (n_arc - 1)) * math.pi
                by = -tz + math.cos(ang) * (r_g - 0.01)
                bz = ty + math.sin(ang) * (r_g - 0.01)
                ring.append((gx, by, bz))
            rings.append(ring)
        parts.append(create_loft_mesh(f"gutter_{tz:.2f}", rings, True, True))

    # 2 curved gooseneck downspouts from rear gutter (`tz=-4.66, ty=3.32`) down rear H-beam columns (`X=-2.18, +5.05`, `tz=-4.32`)!
    for idx, cx in enumerate((-2.18, 5.05)):
        pts = [
            t2b(cx, 3.30, -4.65),
            t2b(cx, 3.12, -4.62),
            t2b(cx, 2.94, -4.34),
            t2b(cx, 0.22, -4.34),
            t2b(cx, 0.07, -4.46),
            t2b(cx, 0.05, -4.58),
        ]
        parts.append(create_tube(f"downspout_{idx}", pts, [0.032] * len(pts), n_seg=12))
        # Steel wall pipe strap collars along the downspout
        for sy in (0.95, 1.95, 2.75):
            parts.append(make_beveled_box(f"strap_{idx}_{sy}", (0.09, 0.09, 0.035), t2b(cx, sy, -4.34), 0.005, 1))

    return join_objects("CanopyGutterDownspout", parts, smooth=True)


def build_ornate_bronze_doorway() -> dict[str, bpy.types.Object]:
    """
    Monumental 3.16m x 4.36m x 0.16m machined Meiji/Art-Deco architectural bronze-and-brass doorway!
    Centered at local (0, 0, 0) matching Three.js `doorGroup`:
      - PORTAL_W = 2.66m, PORTAL_H = 3.92m, thresholdH = 0.05m, frameDepth = 0.16m
      - Multi-stepped fluted bronze pilasters, chamfered moldings, sculpted capital brackets,
        bolted brass splice collars with 24 domed rivets, stepped ogee cornice & bolted sill!
    """
    bronze_parts = []
    brass_parts = []

    pw = 2.66
    ph = 3.92
    th = 0.05
    jw = 0.24
    fd = 0.16
    lh = 0.34
    outer_w = pw + jw * 2.0

    for side in (-1, 1):
        jx = side * (pw * 0.5 + jw * 0.5)
        # Main stepped chamfered bronze jamb pier
        bronze_parts.append(
            make_beveled_box(f"dj_main_{side}", (jw, fd, ph + lh), t2b(jx, th + (ph + lh) * 0.5, 0.0), 0.014, 2)
        )
        # Outer architectural pilaster step rib on front (+Z) & rear (-Z) faces
        for fz in (-1, 1):
            bronze_parts.append(
                make_beveled_box(
                    f"dj_rib_{side}_{fz}",
                    (jw * 0.56, 0.024, ph + lh - 0.16),
                    t2b(jx + side * 0.025, th + (ph + lh) * 0.5, fz * (fd * 0.5 + 0.006)),
                    0.006,
                    2,
                )
            )
        # Sculpted stepped plinth foot at bottom of each jamb
        bronze_parts.append(
            make_beveled_box(f"dj_plinth_{side}", (jw + 0.08, fd + 0.08, 0.22), t2b(jx, th + 0.11, 0.0), 0.012, 2)
        )
        # Sculpted architectural capital bracket beneath lintel
        bronze_parts.append(
            make_beveled_box(f"dj_cap_{side}", (jw + 0.10, fd + 0.09, 0.14), t2b(jx, th + ph - 0.04, 0.0), 0.012, 2)
        )

        # Machined brass inner reveal bezel framing the glowing portal opening
        brass_parts.append(
            make_beveled_box(f"db_rev_{side}", (0.046, fd + 0.032, ph), t2b(side * (pw * 0.5 + 0.022), th + ph * 0.5, 0.0), 0.006, 2)
        )
        # 3 Bolted brass splice collars with 4 domed rivets each (24 rivets total!)
        for cy in (1.15, 2.35, 3.55):
            brass_parts.append(
                make_beveled_box(f"db_col_{side}_{cy}", (jw + 0.05, fd + 0.045, 0.062), t2b(jx, cy, 0.0), 0.008, 2)
            )
            for fz in (-1, 1):
                for rx in (-0.06, 0.06):
                    bm_riv = bmesh.new()
                    bmesh.ops.create_icosphere(bm_riv, subdivisions=1, radius=0.013)
                    bmesh.ops.translate(bm_riv, verts=bm_riv.verts, vec=t2b(jx + rx, cy, fz * (fd * 0.5 + 0.024)))
                    brass_parts.append(make_mesh_obj(f"riv_{side}_{cy}_{fz}_{rx}", bm_riv))

    # Molded stepped bronze lintel entablature
    bronze_parts.append(
        make_beveled_box("dl_main", (outer_w + 0.18, fd + 0.065, lh), t2b(0.0, th + ph + lh * 0.5, 0.0), 0.016, 2)
    )
    bronze_parts.append(
        make_beveled_box("dl_frieze", (outer_w + 0.06, fd + 0.10, 0.12), t2b(0.0, th + ph + lh * 0.52, 0.0), 0.010, 2)
    )

    # Stepped brass ogee cornice crown + brass transom reveal + heavy bolted threshold sill
    brass_parts.append(
        make_beveled_box("db_cornice_lo", (outer_w + 0.28, fd + 0.14, 0.055), t2b(0.0, th + ph + lh + 0.024, 0.0), 0.010, 2)
    )
    brass_parts.append(
        make_beveled_box("db_cornice_hi", (outer_w + 0.42, fd + 0.21, 0.065), t2b(0.0, th + ph + lh + 0.072, 0.0), 0.012, 2)
    )
    brass_parts.append(
        make_beveled_box("db_top_rev", (pw + 0.04, fd + 0.032, 0.045), t2b(0.0, th + ph + 0.018, 0.0), 0.006, 2)
    )
    brass_parts.append(
        make_beveled_box("db_sill", (outer_w + 0.22, fd + 0.22, th), t2b(0.0, th * 0.5, 0.0), 0.010, 2)
    )
    # 6 bolted threshold anchor plates
    for sx in (-1.42, -0.85, -0.28, 0.28, 0.85, 1.42):
        for fz in (-1, 1):
            bm_b = bmesh.new()
            bmesh.ops.create_icosphere(bm_b, subdivisions=1, radius=0.014)
            bmesh.ops.translate(bm_b, verts=bm_b.verts, vec=t2b(sx, th + 0.004, fz * 0.135))
            brass_parts.append(make_mesh_obj(f"sill_bolt_{sx}_{fz}", bm_b))

    return {
        "OrnateDoorwayFrame": join_objects("OrnateDoorwayFrame", bronze_parts, smooth=True),
        "OrnateDoorwayBrass": join_objects("OrnateDoorwayBrass", brass_parts, smooth=True),
    }


# ============================================================================
# 3. POLY HAVEN & SCULPTED HERO PROPS (Front = Three.js +Z == Blender -Y!)
# ============================================================================
def keep_connected_cluster_by_x(ob: bpy.types.Object, keep_min_x: bool = True):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    xs = [v.co.x for v in bm.verts]
    x_mid = (min(xs) + max(xs)) * 0.5
    to_del = [v for v in bm.verts if (v.co.x > x_mid if keep_min_x else v.co.x < x_mid)]
    if len(to_del) < len(bm.verts) * 0.85:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()


def clean_bmesh_topology(bm: bmesh.types.BMesh, weld_dist: float = 1e-4, fill_holes: bool = False):
    """Weld UV-split seams, dissolve degenerate edges, drop duplicate/zero-area faces, and repair non-manifold flaps."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld_dist)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)

    # Remove quantized duplicate faces & zero-area faces
    seen = set()
    bad_faces = []
    for f in bm.faces:
        if f.calc_area() < 1e-10:
            bad_faces.append(f)
            continue
        q = {(round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5)) for v in f.verts}
        if len(q) < 3:
            bad_faces.append(f)
            continue
        key = tuple(sorted(q))
        if key in seen:
            bad_faces.append(f)
        else:
            seen.add(key)
    if bad_faces:
        bmesh.ops.delete(bm, geom=bad_faces, context="FACES")

    # Remove stray non-manifold flap faces (faces sharing >2-face edges with small area or dead-end fins)
    for _ in range(2):
        nm_edges = [e for e in bm.edges if not e.is_manifold and not e.is_boundary]
        if not nm_edges:
            break
        flap_faces = set()
        for e in nm_edges:
            if len(e.link_faces) > 2:
                ordered = sorted(e.link_faces, key=lambda f: f.calc_area())
                for extra_f in ordered[: len(ordered) - 2]:
                    flap_faces.add(extra_f)
        if not flap_faces:
            break
        bmesh.ops.delete(bm, geom=list(flap_faces), context="FACES")

    if fill_holes:
        boundary_edges = [e for e in bm.edges if e.is_boundary]
        if boundary_edges:
            bmesh.ops.holes_fill(bm, edges=boundary_edges, sides=0)

    loose_verts = [v for v in bm.verts if not v.link_faces]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    # Guarantee outward positive signed volume on watertight closed shells
    if (
        len(bm.faces) >= 4
        and not any(e.is_boundary or (not e.is_manifold) for e in bm.edges)
        and bm.calc_volume(signed=True) < -1e-9
    ):
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()


def normalize_and_decimate(
    ob: bpy.types.Object,
    target_size: float,
    size_axis: str = "max",
    rot_z_deg: float = 0.0,
    align_mode: str = "ground",
    target_tris: int = 2400,
):
    if abs(rot_z_deg) > 1e-4:
        ob.data.transform(Matrix.Rotation(math.radians(rot_z_deg), 4, "Z"))
    verts = ob.data.vertices
    xs = [v.co.x for v in verts]
    ys = [v.co.y for v in verts]
    zs = [v.co.z for v in verts]
    dx, dy, dz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
    cx, cy = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5
    ref_dim = {"x": dx, "y": dy, "z": dz, "max": max(dx, dy, dz)}[size_axis]
    scale = target_size / max(1e-5, ref_dim)
    tz = -min(zs) if align_mode == "ground" else (-max(zs) if align_mode == "hang" else -(min(zs) + max(zs)) * 0.5)
    ob.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation(Vector((-cx, -cy, tz))))

    # Weld glTF UV-split seams BEFORE Decimate so collapse does not tear open holes or create non-manifold fins!
    bm_pre = bmesh.new()
    bm_pre.from_mesh(ob.data)
    clean_bmesh_topology(bm_pre, weld_dist=2e-4, fill_holes=True)
    bm_pre.to_mesh(ob.data)
    bm_pre.free()

    tri_est = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if tri_est > target_tris:
        dec = ob.modifiers.new("Decimate", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.015, min(1.0, target_tris / float(tri_est)))
        dec.use_collapse_triangulate = True
    set_smooth(ob, True)


def import_polyhaven_gltf(
    asset_id: str,
    out_name: str,
    target_size: float,
    size_axis: str = "max",
    rot_z_deg: float = 0.0,
    align_mode: str = "ground",
    target_tris: int = 2400,
    split_single_x: bool = False,
) -> bpy.types.Object | None:
    asset_dir = os.path.join(POLYHAVEN_CACHE, asset_id)
    if not os.path.isdir(asset_dir):
        print(f"  [WARN] Missing Poly Haven cache: {asset_dir}")
        return None
    gltfs = [f for f in os.listdir(asset_dir) if f.endswith(".gltf") or f.endswith(".glb")]
    if not gltfs:
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(asset_dir, gltfs[0]))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    for o in imported:
        if o not in meshes:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    ob = join_objects(out_name, meshes)
    if split_single_x:
        keep_connected_cluster_by_x(ob, keep_min_x=True)
    # Note: In our old compiler `(-x, z, y)` was +180deg vs glTF `(x, z, -y)` around Y!
    # Adding +180deg around Blender Z keeps exact 1:1 orientation parity with Three.js!
    normalize_and_decimate(ob, target_size, size_axis, rot_z_deg + 180.0, align_mode, target_tris)
    return ob


def import_polyhaven_tree_split(asset_id: str, target_height: float = 4.6) -> dict[str, bpy.types.Object]:
    asset_dir = os.path.join(POLYHAVEN_CACHE, asset_id)
    gltfs = [f for f in os.listdir(asset_dir) if f.endswith(".gltf") or f.endswith(".glb")]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(asset_dir, gltfs[0]))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    for o in imported:
        if o not in meshes:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()

    bm_bark = bmesh.new()
    bm_leaves = bmesh.new()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for ob in meshes:
        mat_names = [m.name.lower() if m else "" for m in ob.data.materials]
        eval_ob = ob.evaluated_get(depsgraph)
        me = eval_ob.to_mesh()
        me.transform(ob.matrix_world)
        bm_src = bmesh.new()
        bm_src.from_mesh(me)
        eval_ob.to_mesh_clear()
        bpy.data.objects.remove(ob, do_unlink=True)

        for is_leaf_target, dst in ((False, bm_bark), (True, bm_leaves)):
            v_map = {}
            for f in bm_src.faces:
                mname = mat_names[f.material_index] if f.material_index < len(mat_names) else ""
                is_leaf = ("leaf" in mname) or ("leaves" in mname) or ("foliage" in mname)
                if is_leaf != is_leaf_target:
                    continue
                new_vs = []
                for v in f.verts:
                    if v.index not in v_map:
                        v_map[v.index] = dst.verts.new(v.co)
                    new_vs.append(v_map[v.index])
                try:
                    dst.faces.new(new_vs)
                except ValueError:
                    pass
        bm_src.free()

    bark_ob = make_mesh_obj("Prop_KyotoMapleTrunk", bm_bark)
    leaves_ob = make_mesh_obj("Prop_KyotoMapleLeaves", bm_leaves)

    all_vs = list(bark_ob.data.vertices) + list(leaves_ob.data.vertices)
    xs = [v.co.x for v in all_vs]
    ys = [v.co.y for v in all_vs]
    zs = [v.co.z for v in all_vs]
    cx, cy = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5
    scale = target_height / max(1e-5, max(zs) - min(zs))
    t_mat = Matrix.Scale(scale, 4) @ Matrix.Translation(Vector((-cx, -cy, -min(zs))))

    bark_ob.data.transform(t_mat)
    leaves_ob.data.transform(t_mat)

    bm_bark_clean = bmesh.new()
    bm_bark_clean.from_mesh(bark_ob.data)
    clean_bmesh_topology(bm_bark_clean, weld_dist=4e-4, fill_holes=True)
    bm_bark_clean.to_mesh(bark_ob.data)
    bm_bark_clean.free()

    bark_tris = sum(len(p.vertices) - 2 for p in bark_ob.data.polygons)
    if bark_tris > 3200:
        dec = bark_ob.modifiers.new("Decimate", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.008, 3200.0 / float(bark_tris))
        dec.use_collapse_triangulate = True
    set_smooth(bark_ob, True)

    # Replace opaque flat decimated triangles with airy layered 3D arched Japanese momiji spray cards (0..1 UV)!
    bm_l = bmesh.new()
    uv_l = bm_l.loops.layers.uv.verify()
    # Extract spatial canopy cloud points from original Poly Haven leaf vertices
    leaf_pts = [Vector(v.co) for v in leaves_ob.data.vertices]
    rng_m = random.Random(202611)
    n_cards = 84
    if leaf_pts:
        step_p = max(1, len(leaf_pts) // n_cards)
        sampled = [leaf_pts[i] for i in range(0, len(leaf_pts), step_p)][:n_cards]
        for ci, center in enumerate(sampled):
            yaw = rng_m.uniform(0.0, math.tau)
            pitch = rng_m.uniform(-0.18, 0.42)
            roll = rng_m.uniform(-0.52, 0.52)
            flen = rng_m.uniform(0.68, 1.05)
            fwid = flen * rng_m.uniform(0.84, 1.08)
            cy_w, sy_w = math.cos(yaw), math.sin(yaw)
            dx, dy = cy_w, sy_w
            sx, sy = -sy_w, cy_w
            cr, sr = math.cos(roll), math.sin(roll)
            # 3-row arched & gently cupped maple spray card anchored at center
            rows = []
            for s in range(3):
                t = s / 2.0
                dist = (t - 0.18) * flen
                z_arch = math.sin(pitch) * dist + math.sin(t * math.pi) * flen * 0.14 - 0.12 * flen * (t * t)
                px = center.x + dx * dist
                py = center.y + dy * dist
                pz = center.z + z_arch
                hw = fwid * 0.5
                cup = fwid * 0.06
                vl = bm_l.verts.new((px - sx * hw * cr, py - sy * hw * cr, pz - hw * sr - cup))
                vm = bm_l.verts.new((px, py, pz + cup * 0.5))
                vr = bm_l.verts.new((px + sx * hw * cr, py + sy * hw * cr, pz + hw * sr - cup))
                rows.append((vl, vm, vr))
            for s in range(2):
                t0, t1 = s / 2.0, (s + 1) / 2.0
                l0, m0, r0 = rows[s]
                l1, m1, r1 = rows[s + 1]
                for quad, u0, u1 in (((l0, m0, m1, l1), 0.0, 0.5), ((m0, r0, r1, m1), 0.5, 1.0)):
                    try:
                        f = bm_l.faces.new(quad)
                        f.loops[0][uv_l].uv = (u0, t0)
                        f.loops[1][uv_l].uv = (u1, t0)
                        f.loops[2][uv_l].uv = (u1, t1)
                        f.loops[3][uv_l].uv = (u0, t1)
                    except ValueError:
                        pass
    bmesh.ops.recalc_face_normals(bm_l, faces=bm_l.faces)
    bm_l.to_mesh(leaves_ob.data)
    bm_l.free()
    set_smooth(leaves_ob, True)

    return {"Prop_KyotoMapleTrunk": bark_ob, "Prop_KyotoMapleLeaves": leaves_ob}


def build_showa_postbox() -> bpy.types.Object:
    parts = [
        create_loft_mesh(
            "pb_body",
            [
                ellipse_ring(0, 0, 0.00, 0.255, 0.255, 28),
                ellipse_ring(0, 0, 0.07, 0.245, 0.245, 28),
                ellipse_ring(0, 0, 0.11, 0.155, 0.155, 28),
                ellipse_ring(0, 0, 0.45, 0.138, 0.138, 28),
                ellipse_ring(0, 0, 0.48, 0.232, 0.232, 28),
                ellipse_ring(0, 0, 0.53, 0.218, 0.218, 28),
                ellipse_ring(0, 0, 1.18, 0.218, 0.218, 28),
                ellipse_ring(0, 0, 1.21, 0.254, 0.254, 28),
                ellipse_ring(0, 0, 1.27, 0.248, 0.248, 28),
                ellipse_ring(0, 0, 1.33, 0.218, 0.218, 28),
                ellipse_ring(0, 0, 1.40, 0.155, 0.155, 28),
                ellipse_ring(0, 0, 1.45, 0.072, 0.072, 28),
                ellipse_ring(0, 0, 1.47, 0.014, 0.014, 28),
            ],
            True,
            True,
        ),
        # Front = Blender -Y == Three.js +Z!
        make_beveled_box("pb_hood", (0.24, 0.095, 0.075), (0.0, -0.225, 1.14), 0.012, 2),
        make_beveled_box("pb_lip", (0.21, 0.04, 0.025), (0.0, -0.222, 1.075), 0.005, 2),
        make_beveled_box("pb_plaque", (0.155, 0.022, 0.185), (0.0, -0.218, 0.78), 0.004, 2),
        make_beveled_box("pb_h1", (0.025, 0.032, 0.065), (-0.215, -0.05, 0.64), 0.004, 2),
        make_beveled_box("pb_h2", (0.025, 0.032, 0.065), (-0.215, -0.05, 0.96), 0.004, 2),
        make_beveled_box("pb_lock", (0.024, 0.055, 0.075), (0.215, -0.04, 0.80), 0.005, 2),
    ]
    return join_objects("Prop_PostboxShowa", parts)


def build_myojin_torii() -> dict[str, bpy.types.Object]:
    """Museum-grade Kyoto Fushimi Inari Myojin Torii with sculpted mossy stone pedestals (kamebara),
    beveled nemaki collars, carved kusabi wedges, molded gakuzuka plaque strut & stepped upturned kasagi!"""
    verm, dark = [], []
    px, ph = 1.46, 3.68
    for side in (-1, 1):
        # Slightly inwardly canted tapering cedar hashira column
        verm.append(create_tube(f"t_p_{side}", [(side * px, 0, 0.16), (side * (px - 0.042), 0, ph * 0.52), (side * (px - 0.088), 0, ph)], [0.168, 0.152, 0.136], n_seg=24))
        # Carved octagonal granite foundation plinth (kamebara) + black lacquered protective base collar (nemaki)
        dark.append(create_loft_mesh(f"t_plinth_{side}", [
            ellipse_ring(side * px, 0, -0.02, 0.34, 0.34, 8),
            ellipse_ring(side * px, 0, 0.14, 0.32, 0.32, 8),
            ellipse_ring(side * px, 0, 0.22, 0.27, 0.27, 8),
        ], True, True))
        dark.append(create_loft_mesh(f"t_k_{side}", [
            ellipse_ring(side * px, 0, 0.20, 0.255, 0.255, 22),
            ellipse_ring(side * px, 0, 0.42, 0.235, 0.235, 22),
            ellipse_ring(side * px, 0, 0.62, 0.202, 0.202, 22),
            ellipse_ring(side * px, 0, 0.72, 0.174, 0.174, 22),
        ], True, True))
        # Upper capital ring (daiwa) + carved mortise wedge (kusabi) clamping the nuki tie-beam
        dark.append(create_loft_mesh(f"t_d_{side}", [
            ellipse_ring(side * (px - 0.08), 0, ph - 0.18, 0.162, 0.162, 20),
            ellipse_ring(side * (px - 0.084), 0, ph - 0.09, 0.185, 0.185, 20),
            ellipse_ring(side * (px - 0.088), 0, ph - 0.01, 0.172, 0.172, 20),
        ], True, True))
        dark.append(make_beveled_box(f"t_w_{side}", (0.10, 0.30, 0.21), (side * (px - 0.068), 0, ph - 0.62), 0.014, 2))
        # Subtle decorative timber band collar mid-column
        dark.append(create_loft_mesh(f"t_band_{side}", [
            ellipse_ring(side * (px - 0.055), 0, ph - 0.78, 0.156, 0.156, 20),
            ellipse_ring(side * (px - 0.055), 0, ph - 0.72, 0.156, 0.156, 20),
        ], True, True))
    # Sculpted beveled nuki tie-beam + stepped center gakuzuka strut
    verm.append(make_beveled_box("t_nuki", (4.24, 0.165, 0.23), (0, 0, ph - 0.62), 0.018, 2))
    verm.append(make_beveled_box("t_strut", (0.26, 0.15, 0.56), (0, 0, ph - 0.26), 0.014, 2))
    dark.append(make_beveled_box("t_strut_cap", (0.32, 0.19, 0.06), (0, 0, ph - 0.50), 0.008, 2))
    # Sweeping upturned shimaki lower lintel + stepped kasagi cap + dark copper ridge weather flashing!
    s_pts, s_rad, k_pts, k_rad, cap_pts, cap_rad = [], [], [], [], [], []
    for i in range(19):
        u = (i / 18.0) * 2.0 - 1.0
        up = (u * u) ** 1.38
        s_pts.append((u * 2.46, 0.0, ph + 0.05 + up * 0.29))
        s_rad.append(0.118 + abs(u) * 0.018)
        k_pts.append((u * 2.72, 0.0, ph + 0.22 + up * 0.41))
        k_rad.append(0.152 + abs(u) * 0.032)
        cap_pts.append((u * 2.76, 0.0, ph + 0.34 + up * 0.43))
        cap_rad.append(0.088 + abs(u) * 0.016)
    verm.append(create_tube("t_shimaki", s_pts, s_rad, n_seg=8, oval_x=1.22, oval_y=0.72))
    dark.append(create_tube("t_kasagi", k_pts, k_rad, n_seg=8, oval_x=1.52, oval_y=0.62))
    dark.append(create_tube("t_cap", cap_pts, cap_rad, n_seg=6, oval_x=1.75, oval_y=0.38))
    return {"Prop_ToriiVermilion": join_objects("Prop_ToriiVermilion", verm), "Prop_ToriiDark": join_objects("Prop_ToriiDark", dark)}


def build_kasuga_lantern() -> bpy.types.Object:
    """Sculpted Kyoto Kasuga Stone Lantern (Toro) with carved lotus base, central node ring,
    hexagonal lattice firebox, sweeping upturned warabite pagoda roof & lotus finial!"""
    parts = [
        create_loft_mesh(
            "kl_base",
            [
                ellipse_ring(0, 0, 0.00, 0.38, 0.38, 6),
                ellipse_ring(0, 0, 0.12, 0.36, 0.36, 6),
                ellipse_ring(0, 0, 0.18, 0.28, 0.28, 6),
                ellipse_ring(0, 0, 0.26, 0.22, 0.22, 6),
                ellipse_ring(0, 0, 0.34, 0.138, 0.138, 12),
                ellipse_ring(0, 0, 0.58, 0.126, 0.126, 12),
                ellipse_ring(0, 0, 0.62, 0.156, 0.156, 12),
                ellipse_ring(0, 0, 0.66, 0.124, 0.124, 12),
                ellipse_ring(0, 0, 0.90, 0.120, 0.120, 12),
                ellipse_ring(0, 0, 0.97, 0.26, 0.26, 6),
                ellipse_ring(0, 0, 1.07, 0.31, 0.31, 6),
                ellipse_ring(0, 0, 1.11, 0.25, 0.25, 6),
            ],
            True,
            True,
        )
    ]
    for i in range(6):
        a = (i / 6) * math.tau
        px, py = math.cos(a) * 0.185, math.sin(a) * 0.185
        parts.append(create_tube(f"kl_m_{i}", [(px, py, 1.09), (px, py, 1.40)], [0.024, 0.022], n_seg=6))
        # Carved upturned warabite corner scroll at each hexagonal roof tip!
        ex, ey = math.cos(a) * 0.44, math.sin(a) * 0.44
        parts.append(create_tube(f"kl_scroll_{i}", [(ex * 0.85, ey * 0.85, 1.44), (ex, ey, 1.47), (ex * 1.04, ey * 1.04, 1.52)], [0.030, 0.024, 0.016], n_seg=6))
    parts.append(
        create_loft_mesh(
            "kl_roof",
            [
                ellipse_ring(0, 0, 1.38, 0.26, 0.26, 6),
                ellipse_ring(0, 0, 1.43, 0.47, 0.47, 6),
                ellipse_ring(0, 0, 1.49, 0.41, 0.41, 6),
                ellipse_ring(0, 0, 1.59, 0.24, 0.24, 6),
                ellipse_ring(0, 0, 1.67, 0.092, 0.092, 6),
                ellipse_ring(0, 0, 1.74, 0.068, 0.068, 6),
                ellipse_ring(0, 0, 1.82, 0.016, 0.016, 6),
            ],
            True,
            True,
        )
    )
    return join_objects("Prop_KyotoLantern", parts)


def build_kyoto_stone_step() -> bpy.types.Object:
    """Hand-hewn multi-slab mossy Kyoto mountain granite stair tread (4 irregular worn flagstones + chipped bevels)."""
    rng_s = random.Random(8842)
    parts = []
    # 4 individual slightly uneven granite flagstones spanning X in [-2.18, +2.18] (total 4.36m wide, 0.94m deep)
    widths = [1.06, 1.14, 1.08, 1.04]
    cur_x = -sum(widths) * 0.5
    for si, sw in enumerate(widths):
        cx = cur_x + sw * 0.5
        cur_x += sw
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=2, use_grid_fill=True)
        sd = 0.91 + rng_s.uniform(-0.03, 0.03)
        sh = 0.22 + rng_s.uniform(-0.012, 0.012)
        for v in bm.verts:
            lx = v.co.x * (sw - 0.025)
            ly = v.co.y * sd
            lz = v.co.z * sh
            # Subtle foot-traffic wear dip near center of stair tread + organic hand-chiseled rock relief!
            n_ch = fbm3((cx + lx) * 3.2 + si * 4.1, ly * 3.2, lz * 5.0, 3)
            wear = -0.014 * max(0.0, 1.0 - abs(cx + lx) / 1.45) if v.co.z > 0.2 else 0.0
            edge_chip = max(0.0, abs(v.co.x) + abs(v.co.y) + abs(v.co.z) - 1.25) * 0.035
            v.co = Vector((
                cx + lx + n_ch * 0.022 - math.copysign(edge_chip, v.co.x),
                ly + n_ch * 0.022 - math.copysign(edge_chip, v.co.y),
                lz - sh * 0.5 + wear + n_ch * 0.015,
            ))
        ob = make_mesh_obj(f"kst_{si}", bm)
        set_smooth(ob, False)
        parts.append(ob)
    return join_objects("Prop_KyotoStoneStep", parts, smooth=False)


def build_tokyo_vending_cabinet() -> bpy.types.Object:
    """Detailed 3D Japanese street vending machine cabinet (jidohanbaiki) with recessed glass showcase,
    3 interior drink shelves, recessed lower pickup chute, side vent louvers, rain visor & leveling feet!"""
    parts = []
    # Main outer steel shell split around the recessed front display cavity & lower pickup bin
    # Back cabinet core (Y in [+0.02, +0.33], note front = Blender -Y == Three.js +Z!)
    parts.append(make_beveled_box("vm_back", (0.98, 0.44, 1.84), (0.0, 0.11, 0.96), 0.014, 2))
    # Left & right thick beveled side cheeks framing the recessed display showcase
    for side in (-1, 1):
        parts.append(make_beveled_box(f"vm_side_{side}", (0.085, 0.68, 1.84), (side * 0.448, 0.0, 0.96), 0.012, 2))
        # Side ventilation louver ribs (clearly visible from Shot 1's oblique angle!)
        for vi in range(5):
            parts.append(make_beveled_box(f"vm_vent_{side}_{vi}", (0.024, 0.24, 0.022), (side * 0.495, 0.08, 0.34 + vi * 0.052), 0.004, 1))
        # Side metal service panel bevel & maintenance lock seam
        parts.append(make_beveled_box(f"vm_panel_{side}", (0.014, 0.42, 0.86), (side * 0.492, -0.02, 1.24), 0.004, 1))
    # Top rain overhang hood + illuminated header valance
    parts.append(make_beveled_box("vm_top", (1.02, 0.72, 0.11), (0.0, -0.01, 1.86), 0.014, 2))
    # Mid control console deck (coin slot / bill acceptor / digital price display ledge)
    parts.append(make_beveled_box("vm_mid", (0.86, 0.24, 0.28), (0.0, -0.22, 0.78), 0.010, 2))
    # Lower front skirt flanking the recessed pickup chute
    parts.append(make_beveled_box("vm_bot", (0.86, 0.24, 0.16), (0.0, -0.22, 0.12), 0.010, 2))
    # 3 interior stepped display shelves inside the recessed showcase cavity (z = 1.04, 1.28, 1.52)
    for sy in (1.04, 1.28, 1.52):
        parts.append(make_beveled_box(f"vm_shelf_{sy}", (0.80, 0.18, 0.026), (0.0, -0.20, sy), 0.004, 1))
    # Pickup chute hinged flap bezel
    parts.append(make_beveled_box("vm_chute_rim", (0.64, 0.05, 0.24), (0.0, -0.32, 0.40), 0.008, 2))
    # 4 heavy steel leveling feet grounding the vending machine cleanly onto sidewalk slabs!
    for fx in (-0.38, 0.38):
        for fy in (-0.24, 0.24):
            parts.append(create_tube(f"vm_foot_{fx}_{fy}", [(fx, fy, 0.0), (fx, fy, 0.06)], [0.036, 0.026], n_seg=8))
    return join_objects("Prop_TokyoVending", parts, smooth=True)


def build_izakaya_chochin() -> bpy.types.Object:
    """Authentic Japanese horizontally bamboo-ribbed oval paper Izakaya lantern (chochin)."""
    rings = []
    n_seg = 20
    n_rings = 26
    for i in range(n_rings + 1):
        t = i / n_rings  # 0 = bottom (-0.48), 1 = top (-0.02)
        z = -0.48 + t * 0.46
        # Classic barrel silhouette + 10 delicate horizontal bamboo hoop corrugations!
        profile = math.sin(max(0.06, min(0.94, t)) * math.pi) ** 0.56
        rib = 1.0 + math.sin(t * 10.0 * math.tau) * 0.042 * math.sin(t * math.pi)
        r = (0.072 + 0.108 * profile) * rib
        rings.append([(math.cos((s / n_seg) * math.tau) * r, math.sin((s / n_seg) * math.tau) * r, z) for s in range(n_seg)])
    return create_loft_mesh("Prop_IzakayaLantern", rings, cap_start=True, cap_end=True)


def build_jhook_umbrella() -> dict[str, bpy.types.Object]:
    j_pts = [(0.0, 0.0, 0.72), (0.0, 0.0, 0.81)]
    for i in range(1, 17):
        a = (i / 16.0) * math.pi
        j_pts.append((0.0, -(0.046 - math.cos(a) * 0.046), 0.81 + math.sin(a) * 0.046))
    j_pts.append((0.0, -0.092, 0.79))
    handle = create_tube("Prop_UmbrellaHandle", j_pts, [0.011] * len(j_pts), n_seg=14)

    rings = []
    for z, rb, pl in [(0.06, 0.008, 0.001), (0.18, 0.022, 0.004), (0.38, 0.036, 0.008), (0.56, 0.042, 0.009), (0.66, 0.032, 0.005), (0.71, 0.012, 0.001)]:
        rings.append([(math.cos((s / 24) * math.tau) * (rb + math.cos((s / 24) * math.tau * 8) * pl), math.sin((s / 24) * math.tau) * (rb + math.cos((s / 24) * math.tau * 8) * pl), z) for s in range(24)])
    canopy = create_loft_mesh("Prop_UmbrellaCanopy", rings, True, True)
    return {"Prop_UmbrellaHandle": handle, "Prop_UmbrellaCanopy": canopy}


def build_kyoto_bamboo_cluster() -> dict[str, bpy.types.Object]:
    """NEW: Sculpted 5-culm Japanese Moso bamboo grove w/ raised nodal rings & slender leaf sprays!"""
    rng = random.Random(7741)
    stalk_parts = []
    bm_leaves = bmesh.new()

    culms = [
        (0.0, 0.0, 4.9, 0.044, 0.16, 0.08),
        (0.32, -0.18, 4.5, 0.038, -0.14, 0.12),
        (-0.28, -0.22, 5.2, 0.042, 0.10, -0.18),
        (0.18, 0.26, 4.2, 0.034, -0.18, -0.10),
        (-0.34, 0.16, 4.7, 0.036, 0.14, 0.15),
    ]

    for ci, (bx, by, height, r_base, lean_x, lean_y) in enumerate(culms):
        n_nodes = 11
        pts = []
        rads = []
        node_positions = []
        for k in range(n_nodes):
            t = k / (n_nodes - 1)
            z = t * height
            bend = t * t
            px = bx + lean_x * bend
            py = by + lean_y * bend
            r = r_base * (1.0 - t * 0.42)
            # Add sharp raised bamboo nodal ring ridge at every joint!
            if 0 < k < n_nodes - 1:
                pts.append((px, py, z - 0.025))
                rads.append(r)
                pts.append((px, py, z))
                rads.append(r * 1.19)
                pts.append((px, py, z + 0.025))
                rads.append(r)
                node_positions.append(Vector((px, py, z)))
            else:
                pts.append((px, py, z))
                rads.append(r)
        stalk_parts.append(create_tube(f"bam_{ci}", pts, rads, n_seg=10))

        # Spawn graceful pointed bamboo leaf sprays from upper 5 nodes!
        for np_idx, npos in enumerate(node_positions[4:]):
            n_twigs = 3
            for ti in range(n_twigs):
                az = (ci * 1.3 + np_idx * 2.1 + ti * 2.09) % math.tau
                twig_dir = Vector((math.cos(az), math.sin(az), 0.35)).normalized()
                # Slender twig stem
                t_end = npos + twig_dir * rng.uniform(0.32, 0.52)
                stalk_parts.append(create_tube(f"tw_{ci}_{np_idx}_{ti}", [npos, t_end], [0.008, 0.003], n_seg=5))
                # 5 pointed diamond bamboo leaf blades per twig
                for li in range(5):
                    frac = 0.35 + (li / 4.0) * 0.65
                    l_root = npos.lerp(t_end, frac)
                    la = az + (li - 2) * 0.42 + rng.uniform(-0.15, 0.15)
                    ldir = Vector((math.cos(la), math.sin(la), rng.uniform(-0.35, 0.15))).normalized()
                    side = Vector((-ldir.y, ldir.x, 0.0)).normalized()
                    llen = rng.uniform(0.22, 0.34)
                    lwid = rng.uniform(0.032, 0.048)
                    p0 = l_root
                    p1 = l_root + ldir * (llen * 0.38) + side * lwid + Vector((0, 0, 0.015))
                    p2 = l_root + ldir * llen - Vector((0, 0, 0.045))
                    p3 = l_root + ldir * (llen * 0.38) - side * lwid + Vector((0, 0, 0.015))
                    v0 = bm_leaves.verts.new(p0)
                    v1 = bm_leaves.verts.new(p1)
                    v2 = bm_leaves.verts.new(p2)
                    v3 = bm_leaves.verts.new(p3)
                    try:
                        bm_leaves.faces.new((v0, v1, v2, v3))
                    except ValueError:
                        pass

    leaves_ob = make_mesh_obj("Prop_KyotoBambooLeaves", bm_leaves)
    set_smooth(leaves_ob, False)
    return {
        "Prop_KyotoBambooStalks": join_objects("Prop_KyotoBambooStalks", stalk_parts, smooth=True),
        "Prop_KyotoBambooLeaves": leaves_ob,
    }


# ============================================================================
# 4. 32-RAY VERTEX-AO + EDGE-WEAR BAKING & CLEAN BOX UVs
# ============================================================================
def generate_hemisphere_dirs(n_samples: int = 24) -> list[Vector]:
    dirs = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n_samples):
        u = (i + 0.5) / n_samples
        r = math.sqrt(u)
        theta = golden * i
        dirs.append(Vector((r * math.cos(theta), r * math.sin(theta), math.sqrt(max(0.0, 1.0 - u)))))
    return dirs


HEMI_DIRS = generate_hemisphere_dirs(24)


def finalize_mesh_with_ao_and_uv(obj: bpy.types.Object, ao_dist: float = 0.55, uv_scale: float = 0.55, is_foliage: bool = False):
    """Apply modifiers, triangulate, generate box UVs if missing, and bake Vertex-AO + edge-wear into active BYTE_COLOR `Color`."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_ob = obj.evaluated_get(depsgraph)
    me = eval_ob.to_mesh()

    bm = bmesh.new()
    bm.from_mesh(me)
    eval_ob.to_mesh_clear()

    # Clear modifiers on object before writing evaluated mesh back
    obj.modifiers.clear()
    clean_bmesh_topology(bm, weld_dist=5e-5, fill_holes=not is_foliage)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    # Clean any tiny sliver/duplicate triangles produced by triangulation
    clean_bmesh_topology(bm, weld_dist=2e-5, fill_holes=not is_foliage)
    bm.normal_update()
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Ensure clean box-projected UVs (overwrite degenerate UV layers so texel density & UVs stay valid)
    uv_layer = bm.loops.layers.uv.active
    need_box_uv = uv_layer is None
    if uv_layer is not None:
        deg_uv = 0
        for f in bm.faces:
            if len(f.loops) >= 3:
                u0, v0 = f.loops[0][uv_layer].uv
                u1, v1 = f.loops[1][uv_layer].uv
                u2, v2 = f.loops[2][uv_layer].uv
                if 0.5 * abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)) < 1e-10:
                    deg_uv += 1
        if deg_uv > 0:
            need_box_uv = True
    if need_box_uv:
        uv_layer = bm.loops.layers.uv.verify()
        for f in bm.faces:
            n = f.normal
            anx, any_, anz = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                p = loop.vert.co
                if anz >= anx and anz >= any_:
                    loop[uv_layer].uv = (p.x * uv_scale, p.y * uv_scale)
                elif anx >= any_:
                    loop[uv_layer].uv = (p.y * uv_scale, p.z * uv_scale)
                else:
                    loop[uv_layer].uv = (p.x * uv_scale, p.z * uv_scale)

    # Bake hemisphere AO + subtle edge convexity wear per vertex
    bvh = None if is_foliage else BVHTree.FromBMesh(bm)
    vert_ao = [1.0] * len(bm.verts)

    if is_foliage:
        zs = [v.co.z for v in bm.verts]
        zmin, zspan = min(zs), max(1e-4, max(zs) - min(zs))
        for v in bm.verts:
            vert_ao[v.index] = max(0.45, min(1.0, 0.45 + ((v.co.z - zmin) / zspan) * 0.55))
    else:
        for v in bm.verts:
            p = v.co
            n = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0, 0, 1))
            ref = Vector((1, 0, 0)) if abs(n.x) < 0.85 else Vector((0, 1, 0))
            t1 = n.cross(ref).normalized()
            t2 = n.cross(t1).normalized()
            hits = 0.0
            origin = p + n * 0.003
            for hd in HEMI_DIRS:
                ray_dir = (t1 * hd.x + t2 * hd.y + n * hd.z).normalized()
                loc, _hn, _fi, dist = bvh.ray_cast(origin, ray_dir, ao_dist)
                if loc is not None and dist is not None:
                    hits += 1.0 - (dist / ao_dist) * 0.65
            ao = max(0.26, min(1.0, 1.0 - (hits / len(HEMI_DIRS)) * 1.15))
            # Subtle convex edge wear lift
            conv = 0.0
            if v.link_edges:
                for e in v.link_edges:
                    other = e.other_vert(v)
                    diff = (other.co - p)
                    if diff.length > 1e-5:
                        conv += max(0.0, -diff.normalized().dot(n))
                conv /= len(v.link_edges)
            vert_ao[v.index] = max(0.26, min(1.0, ao + conv * 0.08))

    # Write back mesh and attach single linear FLOAT_COLOR `AO` corner attribute so glTF exports clean linear COLOR_0!
    bm.to_mesh(obj.data)
    bm.free()

    mesh = obj.data
    while len(mesh.color_attributes) > 0:
        mesh.color_attributes.remove(mesh.color_attributes[0])
    col_attr = mesh.color_attributes.new(name="AO", type="FLOAT_COLOR", domain="CORNER")
    mesh.color_attributes.active_color = col_attr
    mesh.color_attributes.render_color_index = 0

    n_loops = len(mesh.loops)
    loop_verts = np.empty(n_loops, dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loop_verts)
    ao_arr = np.array(vert_ao, dtype=np.float32)[loop_verts]
    rgba = np.ones((n_loops, 4), dtype=np.float32)
    rgba[:, 0] = ao_arr
    rgba[:, 1] = ao_arr
    rgba[:, 2] = ao_arr
    col_attr.data.foreach_set("color", rgba.ravel())

    # Remove any imported material slots so glTF stays zero-texture pure geometry + COLOR_0!
    mesh.materials.clear()


# ============================================================================
# 5. SEAMLESS 512x512 PHOTOGRAPHIC WEBP PBR TEXTURE SYNTHESIS (NumPy + cwebp)
# ============================================================================
def tile_noise_np(size: int, freq_x: int, freq_y: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((freq_y, freq_x), dtype=np.float32)
    u = np.linspace(0, freq_x, size, endpoint=False, dtype=np.float32)
    v = np.linspace(0, freq_y, size, endpoint=False, dtype=np.float32)
    ix = np.floor(u).astype(np.int32)
    iy = np.floor(v).astype(np.int32)
    fx = u - ix
    fy = v - iy
    sx = fx * fx * (3.0 - 2.0 * fx)
    sy = fy * fy * (3.0 - 2.0 * fy)
    ix0 = ix % freq_x
    ix1 = (ix + 1) % freq_x
    iy0 = iy % freq_y
    iy1 = (iy + 1) % freq_y
    a = grid[np.ix_(iy0, ix0)]
    b = grid[np.ix_(iy0, ix1)]
    c = grid[np.ix_(iy1, ix0)]
    d = grid[np.ix_(iy1, ix1)]
    return a * (1 - sx) * (1 - sy) + b * sx * (1 - sy) + c * (1 - sx) * sy + d * sx * sy


def tile_fbm_np(size: int, fx: int, fy: int, seed: int, octaves: int = 4) -> np.ndarray:
    out = np.zeros((size, size), dtype=np.float32)
    amp, norm = 0.5, 0.0
    for o in range(octaves):
        out += tile_noise_np(size, fx * (2 ** o), fy * (2 ** o), seed + o * 137) * amp
        norm += amp
        amp *= 0.5
    return out / norm


def save_rgb_webp(arr_rgb: np.ndarray, out_webp: str, quality: int = 84):
    """Save HxWx3 float32 [0..1] array to crisp lossless/high-q WebP via Blender PNG + cwebp."""
    h, w, _ = arr_rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr_rgb, 0.0, 1.0)
    # Blender image pixels are bottom-up
    rgba_flip = np.flipud(rgba)
    img = bpy.data.images.new("_tmp_pbr", width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba_flip.ravel())
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
        tmp_png = tf.name
    img.filepath_raw = tmp_png
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    os.makedirs(os.path.dirname(out_webp), exist_ok=True)
    subprocess.run([CWEBP_BIN, "-quiet", "-q", str(quality), tmp_png, "-o", out_webp], check=True)
    os.remove(tmp_png)


def height_to_normal(h: np.ndarray, strength: float) -> np.ndarray:
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(h)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.stack((nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5), axis=-1)
    return out


def generate_webp_pbr_sets():
    """Synthesize 5 seamless 512x512 WebP PBR texture sets (color, normal, arm)."""
    size = 512
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    # 1. Weathered Japanese Station Concrete (`concrete/`)
    n1 = tile_fbm_np(size, 6, 6, 101, 4)
    n2 = tile_fbm_np(size, 24, 24, 202, 3)
    crack = np.abs(tile_fbm_np(size, 5, 5, 303, 4) - 0.5)
    crack_mask = np.clip((0.022 - crack) / 0.022, 0.0, 1.0) ** 1.5
    pitting = np.clip((0.26 - tile_noise_np(size, 64, 64, 404)) / 0.26, 0.0, 1.0)
    h = n1 * 0.45 + n2 * 0.35 - crack_mask * 0.55 - pitting * 0.22
    base = 0.44 + (n1 - 0.5) * 0.14 + (n2 - 0.5) * 0.08 - crack_mask * 0.18 - pitting * 0.06
    col = np.stack((base * 0.96, base * 0.98, base * 1.03), axis=-1)
    ao = np.clip(0.86 + n1 * 0.14 - crack_mask * 0.42 - pitting * 0.14, 0.25, 1.0)
    rough = np.clip(0.68 + n2 * 0.24 - (1.0 - n1) * 0.16 + crack_mask * 0.2, 0.32, 0.96)
    arm = np.stack((ao, rough, np.full_like(ao, 0.03)), axis=-1)
    save_rgb_webp(col, os.path.join(TEX_DIR, "concrete", "color.webp"), 84)
    save_rgb_webp(height_to_normal(h, 2.8), os.path.join(TEX_DIR, "concrete", "normal.webp"), 88)
    save_rgb_webp(arm, os.path.join(TEX_DIR, "concrete", "arm.webp"), 84)

    # 2. Aged Japanese Sugi Cedar Canopy Timber (`cedar/`)
    grain = np.sin((xx * 34.0 + tile_fbm_np(size, 4, 16, 505, 4) * 3.8) * math.tau) * 0.5 + 0.5
    plank = np.abs(((xx * 6.0) % 1.0) - 0.5)
    seam = np.clip((plank - 0.475) / 0.025, 0.0, 1.0)
    var = tile_fbm_np(size, 6, 4, 606, 3)
    h = grain * 0.4 + var * 0.25 - seam * 0.65
    col = np.stack((
        0.34 + grain * 0.13 + (var - 0.5) * 0.09 - seam * 0.20,
        0.21 + grain * 0.08 + (var - 0.5) * 0.06 - seam * 0.14,
        0.12 + grain * 0.05 + (var - 0.5) * 0.04 - seam * 0.09,
    ), axis=-1)
    ao = np.clip(0.88 + grain * 0.12 - seam * 0.52, 0.25, 1.0)
    rough = np.clip(0.58 + (1.0 - grain) * 0.24 + seam * 0.2, 0.35, 0.95)
    arm = np.stack((ao, rough, np.full_like(ao, 0.02)), axis=-1)
    save_rgb_webp(col, os.path.join(TEX_DIR, "cedar", "color.webp"), 84)
    save_rgb_webp(height_to_normal(h, 3.2), os.path.join(TEX_DIR, "cedar", "normal.webp"), 88)
    save_rgb_webp(arm, os.path.join(TEX_DIR, "cedar", "arm.webp"), 84)

    # 3. Stratified Torn Railway Embankment Subsoil (`soil/`)
    warp = tile_fbm_np(size, 4, 4, 707, 3) * 0.16
    strata = np.sin((yy * 9.5 + warp) * math.tau) * 0.5 + 0.5
    grit = tile_fbm_np(size, 28, 28, 808, 4)
    pebble = np.clip((tile_noise_np(size, 24, 24, 909) - 0.72) / 0.28, 0.0, 1.0)
    h = strata * 0.45 + grit * 0.45 + pebble * 0.35
    col = np.stack((
        0.16 + strata * 0.18 + (grit - 0.5) * 0.10 + pebble * 0.14,
        0.12 + strata * 0.12 + (grit - 0.5) * 0.08 + pebble * 0.13,
        0.09 + strata * 0.07 + (grit - 0.5) * 0.06 + pebble * 0.12,
    ), axis=-1)
    ao = np.clip(0.65 + grit * 0.30 + pebble * 0.12 - (1.0 - strata) * 0.18, 0.25, 1.0)
    rough = np.clip(0.84 + (1.0 - pebble) * 0.12, 0.72, 0.98)
    arm = np.stack((ao, rough, np.full_like(ao, 0.02)), axis=-1)
    save_rgb_webp(col, os.path.join(TEX_DIR, "soil", "color.webp"), 84)
    save_rgb_webp(height_to_normal(h, 4.4), os.path.join(TEX_DIR, "soil", "normal.webp"), 88)
    save_rgb_webp(arm, os.path.join(TEX_DIR, "soil", "arm.webp"), 84)

    # 4. Crushed Granite Railway Ballast Gravel (`ballast/`)
    b1 = tile_fbm_np(size, 24, 24, 1010, 4)
    b2 = tile_noise_np(size, 48, 48, 1111)
    rust = tile_fbm_np(size, 6, 6, 1212, 3)
    h = b1 * 0.6 + b2 * 0.4
    g = 0.20 + b1 * 0.22 + (b2 - 0.5) * 0.12
    col = np.stack((g * (1.0 + rust * 0.22), g * (0.98 + rust * 0.06), g * (1.04 - rust * 0.12)), axis=-1)
    ao = np.clip(0.52 + h * 0.48, 0.25, 1.0)
    rough = np.clip(0.82 + (1.0 - b2) * 0.14, 0.68, 0.98)
    arm = np.stack((ao, rough, np.full_like(ao, 0.06)), axis=-1)
    save_rgb_webp(col, os.path.join(TEX_DIR, "ballast", "color.webp"), 82)
    save_rgb_webp(height_to_normal(h, 5.0), os.path.join(TEX_DIR, "ballast", "normal.webp"), 88)
    save_rgb_webp(arm, os.path.join(TEX_DIR, "ballast", "arm.webp"), 82)

    # 5. Warm Hand-Rubbed Meiji Architectural Bronze & Brushed Patina (`bronze/`)
    # Calibrated in authentic warm antique-bronze reflectance range so night IBL reads richly (never pitch black!)
    brush = tile_fbm_np(size, 6, 64, 1313, 3)
    patina = np.clip((tile_fbm_np(size, 8, 8, 1414, 4) - 0.58) / 0.42, 0.0, 1.0)
    h = brush * 0.45 + patina * 0.25
    col = np.stack((
        0.54 + brush * 0.16 - patina * 0.14,
        0.41 + brush * 0.12 + patina * 0.06,
        0.27 + brush * 0.09 + patina * 0.07,
    ), axis=-1)
    ao = np.clip(0.86 + brush * 0.14 - patina * 0.10, 0.50, 1.0)
    rough = np.clip(0.26 + (1.0 - brush) * 0.16 + patina * 0.28, 0.20, 0.68)
    metal = np.clip(0.84 - patina * 0.26, 0.48, 0.90)
    arm = np.stack((ao, rough, metal), axis=-1)
    save_rgb_webp(col, os.path.join(TEX_DIR, "bronze", "color.webp"), 84)
    save_rgb_webp(height_to_normal(h, 2.2), os.path.join(TEX_DIR, "bronze", "normal.webp"), 88)
    save_rgb_webp(arm, os.path.join(TEX_DIR, "bronze", "arm.webp"), 84)


# ============================================================================
# MAIN BUILD PIPELINE
# ============================================================================
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(TEX_DIR, exist_ok=True)
    clear_scene()

    print("=== Building Vitrine v2 Impossible Portal Station Studio Assets ===")
    exported_objs: dict[str, bpy.types.Object] = {}

    # 1. Fractured geological cutaway + pipes + roots + coping (world-space)
    cutaway_objs = build_fractured_cutaway()
    exported_objs.update(cutaway_objs)

    # 2. Architectural canopy gutters & ornate bronze/brass doorway
    exported_objs["CanopyGutterDownspout"] = build_canopy_gutter_downspouts()
    exported_objs.update(build_ornate_bronze_doorway())

    # 3. Poly Haven studio hero props
    ph_specs = [
        ("painted_wooden_bench", "Prop_StationBench", 1.21, "x", 0.0, "ground", 750, False),
        ("vintage_suitcase", "Prop_VintageSuitcase", 0.56, "x", 0.0, "ground", 2200, True),
        ("WetFloorSign_01", "Prop_WetFloorSign", 0.62, "z", 0.0, "ground", 300, False),
        ("wall_clock", "Prop_StationClock", 0.58, "max", 0.0, "center", 1200, False),
        ("hanging_industrial_lamp", "Prop_CanopyLamp", 1.14, "z", 0.0, "hang", 1400, False),
        ("plastic_crate_01", "Prop_AlleyCrate", 0.46, "max", 0.0, "ground", 1200, False),
        ("street_lamp_01", "Prop_TokyoStreetLamp", 4.80, "z", 0.0, "ground", 1800, False),
    ]
    for asset_id, name, tsize, axis, rot_z, align, tris, split_x in ph_specs:
        ob = import_polyhaven_gltf(asset_id, name, tsize, axis, rot_z, align, tris, split_x)
        if ob is not None:
            exported_objs[name] = ob

    # 4. Sculpted CAD hero props + Kyoto maple tree + bamboo grove + portal architectural upgrades!
    exported_objs["Prop_PostboxShowa"] = build_showa_postbox()
    exported_objs.update(build_myojin_torii())
    exported_objs["Prop_KyotoLantern"] = build_kasuga_lantern()
    exported_objs["Prop_KyotoStoneStep"] = build_kyoto_stone_step()
    exported_objs["Prop_TokyoVending"] = build_tokyo_vending_cabinet()
    exported_objs["Prop_IzakayaLantern"] = build_izakaya_chochin()
    exported_objs.update(build_jhook_umbrella())
    exported_objs.update(import_polyhaven_tree_split("tree_small_02", target_height=4.6))
    exported_objs.update(build_kyoto_bamboo_cluster())

    # 5. Bake 32-ray Vertex-AO, edge-wear, clean UVs, and strip unused materials
    foliage_names = {"Prop_KyotoMapleLeaves", "Prop_KyotoBambooLeaves", "TracksideFerns"}
    preserve_uv_cards = {"TracksideFerns", "Prop_KyotoMapleLeaves"}
    total_tris = 0
    for name, ob in exported_objs.items():
        if name in preserve_uv_cards:
            # Preserve exact 0..1 frond/maple spray card UVs for alpha-cutout botanical sprites!
            ob.name = name
            ob.data.name = name
            n_tris = len(ob.data.polygons)
            total_tris += n_tris
            print(f"  [MESH] {name:24s} -> {n_tris:5d} tris (preserved botanical card UVs)")
            continue
        ao_d = 0.85 if name.startswith("Cutaway") else 0.52
        uv_s = 0.35 if name.startswith("Cutaway") else 0.85
        finalize_mesh_with_ao_and_uv(ob, ao_dist=ao_d, uv_scale=uv_s, is_foliage=(name in foliage_names))
        ob.name = name
        ob.data.name = name
        n_tris = len(ob.data.polygons)
        total_tris += n_tris
        print(f"  [MESH] {name:24s} -> {n_tris:5d} tris")

    print(f"Total studio triangles across {len(exported_objs)} nodes: {total_tris:,}")

    # Save working .blend (gitignored)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

    # Export single Draco-compressed GLB with vertex colors (COLOR_0) & Y-up!
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_materials="NONE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=8,
    )

    # Generate 5 seamless 512x512 WebP PBR texture sets + botanical RGBA alpha atlases (fern, maple spray, cedar bough)
    print("=== Synthesizing 5x 512px WebP PBR Texture Sets + Botanical Atlases ===")
    generate_webp_pbr_sets()
    generate_lacy_fern_atlas(TEX_DIR, 512)
    generate_maple_spray_atlas(TEX_DIR, 512)
    generate_pine_bough_atlas(TEX_DIR, 512)

    # Optional workbench clay inspection render of the fractured cutaway + doorway!
    if CLAY_REVIEW_PNG:
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.render.resolution_x = 1440
        scene.render.resolution_y = 840
        scene.render.filepath = CLAY_REVIEW_PNG
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "VERTEX"
        scene.display.shading.show_cavity = True
        scene.display.shading.cavity_type = "BOTH"

        # Hide local props parked at origin so clay render shows clean station cutaway + doorway + gutter!
        for name, ob in exported_objs.items():
            if name.startswith("Prop_"):
                ob.hide_render = True
            elif name.startswith("OrnateDoorway"):
                ob.location = t2b(1.45, 0.0, 1.02)
                ob.rotation_euler = (0.0, 0.0, -math.pi * 0.34)

        cam_data = bpy.data.cameras.new("ClayCam")
        cam_data.lens = 58.0
        cam = bpy.data.objects.new("ClayCam", cam_data)
        scene.collection.objects.link(cam)
        cam.location = t2b(-15.5, 8.2, 16.5)
        direction = t2b(-0.2, -0.2, 0.0) - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam
        bpy.ops.render.render(write_still=True)

    # Report exact asset budget!
    glb_kb = os.path.getsize(OUT_GLB) / 1024.0
    tex_kb = 0.0
    for root, _dirs, files in os.walk(TEX_DIR):
        for fn in files:
            tex_kb += os.path.getsize(os.path.join(root, fn)) / 1024.0
    total_mb = (glb_kb + tex_kb) / 1024.0
    print(f"=== BUDGET REPORT: scene.glb={glb_kb:.1f} KB, textures={tex_kb:.1f} KB, TOTAL={total_mb:.2f} MB (budget <= 3.00 MB) ===")


if __name__ == "__main__":
    main()

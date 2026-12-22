"""Repair, reshape and retexture the humpback for the cloud passage."""

import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from . import mix, smooth


def read_coords(obj):
    mesh = obj.data
    values = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", values)
    matrix = np.array(obj.matrix_world)
    return values.reshape((-1, 3)) @ matrix[:3, :3].T + matrix[:3, 3]


def faces_of(mesh):
    indices = np.empty(len(mesh.polygons) * 3, np.int32)
    mesh.polygons.foreach_get("vertices", indices)
    return indices.reshape((-1, 3))


def envelope(points, faces):
    # This sculpt is double-walled. Follow only the outside connected surface
    # from the leftmost fin to avoid internal faces in the translucent pass.
    mesh = bpy.data.meshes.new("Humpback")
    mesh.from_pydata(points.tolist(), [], faces.tolist())
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    first = bm.verts[int(points[:, 0].argmin())]
    first.tag = True
    stack = [first]
    while stack:
        v = stack.pop()
        for e in v.link_edges:
            n = e.other_vert(v)
            if not n.tag:
                n.tag = True
                stack.append(n)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.tag], context="VERTS")
    cut = [v for v in bm.verts if (v.co.y + 1.133) ** 2 + (v.co.z - 1.862) ** 2 < 0.079**2]
    bmesh.ops.delete(bm, geom=cut, context="VERTS")
    rim = [e for e in bm.edges if e.is_boundary]
    bmesh.ops.holes_fill(bm, edges=rim, sides=0)
    bmesh.ops.triangulate(bm, faces=[p for p in bm.faces if len(p.verts) > 3])
    if any(not e.is_manifold for e in bm.edges):
        raise ValueError("Tail seam")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj = bpy.data.objects.new("Humpback", mesh)
    return read_coords(obj), faces_of(mesh)


def curve(t, x, y):
    # C1 interpolation keeps adjacent tail sections tangent at each joint.
    y = np.array(y)
    slope = np.gradient(y, x)
    j = np.clip(np.searchsorted(x, t) - 1, 0, len(x) - 2)
    left = np.array(x)[j]
    dx = np.array(x)[j + 1] - left
    u = np.clip((t - left) / dx, 0.0, 1.0)
    return mix(y[j], y[j + 1], u * u * (3.0 - 2.0 * u)) + dx * u * (1.0 - u) * (
        (1.0 - u) * slope[j] - u * slope[j + 1]
    )


def dress(points):
    x, t, h = points.T
    x = x - 4.555714
    w = abs(x)
    # Unwind the tail stock around the rest spine. Preserve the closed lip,
    # the folds under the chin and lateral volume of the paired flukes.
    station = [
        -2.33,
        -1.84,
        -1.65,
        -1.44,
        -1.15,
        -0.86,
        -0.51,
        -0.17,
        0.37,
        1.0,
        1.6,
        1.96,
        2.22,
        2.53,
        2.87,
        3.22,
        3.50,
        3.74,
        3.89,
        3.987,
    ]
    forward = curve(
        t,
        station,
        [
            -0.502,
            -0.424,
            -0.395,
            -0.358,
            -0.305,
            -0.25,
            -0.188,
            -0.128,
            -0.041,
            0.071,
            0.174,
            0.24,
            0.293,
            0.34,
            0.387,
            0.432,
            0.462,
            0.485,
            0.497,
            0.502,
        ],
    )
    line = curve(
        t,
        station,
        [
            1.43,
            1.356,
            1.442,
            1.614,
            1.876,
            2.115,
            2.345,
            2.435,
            2.45,
            2.448,
            2.464,
            2.495,
            2.553,
            2.608,
            2.68,
            2.753,
            2.812,
            2.876,
            2.93,
            2.966,
        ],
    )
    depth = curve(
        t,
        station,
        [
            0.154,
            0.154,
            0.15,
            0.139,
            0.127,
            0.131,
            0.146,
            0.153,
            0.15,
            0.153,
            0.156,
            0.158,
            0.164,
            0.17,
            0.18,
            0.194,
            0.211,
            0.234,
            0.251,
            0.265,
        ],
    )
    height = (h - line) * depth
    # Soften the brow and seat the orbit above the commissure while keeping
    # the return under the lip intact around the whole snout.
    lift = smooth(1.86, 4.19, t)
    height = height * (1.0 - 0.294 * lift) + 0.032 * lift
    height += 0.013 * smooth(1.59, 3.48, t) * smooth(0.0, -0.07, height)
    radius = ((t - 2.19) / 0.184) ** 2 + ((h - 2.646) / 0.111) ** 2
    orbit = np.exp(-radius) * smooth(0.48, 0.627, w)
    height += orbit * (0.002 + 0.055 * (h - 2.646))
    forward += orbit * 0.042 * (t - 2.19)
    forward -= 0.014 * smooth(3.47, 3.98, t) * (w / 0.441) ** 2
    # The long leading edge carries a row of small, uneven tubercles.
    fin = smooth(0.665, 0.935, w) * smooth(0.72, 0.967, t)
    span = np.clip((w - 0.665) / 1.39, 0.0, 1.0)
    reach = fin * span
    leading = smooth(1.53, 2.046, t + span**3 * 0.67)
    forward += fin * leading * (0.0033 * np.sin(42.0 * span + 0.3) + 0.0015 * np.sin(81.0 * span))
    forward -= 0.125 * reach
    forward += 0.016 * smooth(1.39, 2.39, t) * (1.0 - smooth(2.57, 3.89, t))
    height -= 0.02 * reach
    height += 0.019 * np.exp(-(((t + 0.067) / 0.175) ** 2)) * smooth(2.77, 3.08, h)
    width = x * mix(0.153, 0.166, smooth(0.65, 1.6, w))
    # Broaden the tail stock and open the flukes, keeping some sweep at
    # the tips and a shallow scallop between the two lobes.
    width *= 1.0 + 0.226 * smooth(-0.64, -1.64, t)
    reach = np.clip(abs(width) / 0.218, 0.0, 1.0)
    arc = 0.043 + 0.013 * np.cos(6.0 * reach) - 0.071 * reach**5
    forward += arc * smooth(0.245, 0.42, -forward)
    forward += 0.0053 * smooth(0.31, 0.465, -forward) * np.sin(15.0 * reach)
    forward -= (0.502 + forward.min()) * smooth(-0.157, -0.427, forward)
    return np.stack([width, height, forward], 1)


def mantle():
    # A mirrored chart runs from the dorsal ridge to the belly. Generate the
    # skin at rest so the silver stipple and fine striae swim with the torso.
    width, height = 2048, 768
    u, v = np.meshgrid(
        np.linspace(0, 1, width, dtype=np.float32), np.linspace(0, 1, height, dtype=np.float32)
    )
    rng = np.random.default_rng(29)

    def grain(a, b):
        lattice = rng.uniform(-1.0, 1.0, (b + 2, a + 2)).astype("float32")
        x, y = u * a, v * b
        i, j = x.astype("int32"), y.astype("int32")
        q, r = smooth(0, 1, x - i), smooth(0, 1, y - j)
        return mix(
            mix(lattice[j, i], lattice[j, i + 1], q),
            mix(lattice[j + 1, i], lattice[j + 1, i + 1], q),
            r,
        ).astype("float32")

    speck = grain(1271, 488)
    small = grain(517, 211)
    bloom = grain(142, 65) * 0.56 + grain(302, 127) * 0.34 + 0.19 * small
    scroll = 0.61 * grain(34, 14) + grain(61, 25) * 0.25 + 0.32 * bloom
    base = 0.56 * grain(12, 6) + 0.60 * scroll + 0.24 * bloom
    chin = smooth(0.582, 0.922, u)
    silver = smooth(
        0.561,
        0.683,
        v + 0.065 * chin - 0.013 * base + 0.014 * scroll + 0.012 * bloom + 0.009 * small,
    )
    broken = smooth(0.42, 0.862, 0.51 * scroll + 0.66 * bloom + 0.36 * speck)
    undercoat = 153.0 + 14 * base + 10 * scroll + 8 * bloom
    veil = smooth(0.5, 0.7, v) * smooth(0.312, 0.749, u)
    ribs = np.cos(188.0 * v + 1.61 * grain(17, 7) + 13.0 * np.sin(4.0 * u))
    color = mix(59.0 + 10 * base + 4 * bloom, undercoat, silver) + 6 * small + 4 * speck
    color += broken * (24.0 - 18.0 * silver) + veil * ribs * 10.0
    scratches = grain(38, 672)
    color += 23.0 * smooth(0.61, 0.98, scratches) * smooth(0.084, 0.55, bloom + 0.31 * base)
    pixel = np.ones((height, width, 4), dtype="float32")
    pixel[:, :, 0] = color * (0.89 + 0.074 * silver)
    pixel[:, :, 1] = color * 1.013
    pixel[:, :, 2] = color * (1.14 - 0.117 * silver) + 3.0
    pixel[:, :, :3] = np.clip(pixel[:, :, :3] / 255.0, 0.0, 1.0)
    skin = bpy.data.images.new("Dapple", width=width, height=height, alpha=False)
    skin.pixels.foreach_set(pixel.ravel())
    skin.update()
    skin.pack()
    return skin


def texture_coordinates(p, fin):
    x, y, z = p.T
    core = 0.028 * smooth(0.251, 0.505, z)
    theta = np.arctan2(core - y, abs(x)) / np.pi + 0.5
    s = 0.018 + 0.964 * (z + 0.5)
    s = mix(s, 0.617 - 0.81 * abs(x) + 0.38 * z, fin)
    v = mix(theta, 0.421 + 0.7 * (z - 0.125) + 0.145 * abs(x), fin)
    return np.stack([s, 0.017 + 0.966 * v], 1)


def occlusion(points, faces, mesh):
    # Bake the soft sky shadow inside the closed jaw and overlapping throat
    # pleats. No screen-space pass or shadow atlas is needed at runtime.
    rays = []
    for i in range(76):
        z = 1.0 - 2.0 * (i + 0.5) / 76
        r = math.sqrt(1.0 - z * z)
        rays.append(Vector((r * math.cos(2.399963 * i), r * math.sin(2.399963 * i), z)))
    surface = BVHTree.FromPolygons(points, faces, all_triangles=True)
    visibility = []
    for vertex in mesh.vertices:
        n = vertex.normal
        pt = vertex.co + n * 0.00012
        total = 0.0
        shade = 0.0
        for ray in rays:
            weight = n.dot(ray)
            if weight <= 0.0:
                continue
            total += weight
            distance = surface.ray_cast(pt, ray, 0.046)[3]
            if distance is not None:
                shade += weight * (1.0 - distance / 0.046)
        visibility.append(1.0 - shade / max(total, 0.001))
    return np.array(visibility)


def sculpt(path):
    bpy.ops.import_scene.gltf(filepath=str(path / "31793bc.glb"))
    parts = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    coords = [read_coords(obj) for obj in parts]
    offsets = np.cumsum([0] + [len(p) for p in coords[:-1]])
    tris = np.concatenate([faces_of(o.data) + i for o, i in zip(parts, offsets, strict=True)])
    points, index = np.unique(np.concatenate(coords).round(6), axis=0, return_inverse=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    raw, faces = envelope(points, index.ravel()[tris])
    # Transform from the sculpt into the engine's Y-up bind pose with +Z forward.
    pose = dress(raw)
    x, t, h = raw.T
    x = x - 4.555714
    # Identify the anatomical cornea and the flipper roots before reducing.
    eye = ((t - 2.19) / 0.035) ** 2 + ((h - 2.646 - 0.176 * (t - 2.19)) / 0.0148) ** 2
    lens = smooth(1.44, 0.67, eye) * smooth(0.599, 0.627, abs(x))
    fin = smooth(0.658, 0.91, abs(x)) * smooth(0.72, 0.95, t)
    pose[:, 0] = -pose[:, 0]
    pose[:, 0] += np.sign(pose[:, 0]) * 0.0019 * np.maximum(0.0, 1 - eye * 0.817) * lens
    mesh = bpy.data.meshes.new("Kun")
    mesh.from_pydata([(u, -z, y) for u, y, z in pose], [], faces.tolist())
    mesh.update()
    obj = bpy.data.objects.new("Kun", mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj["credit"] = (
        "Humpback Whale by Gerrymax (https://sketchfab.com/3d-models/humpback-whale-31793bc8d52b4f00bc0bad8302152df5), "
        "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). "
        "Resculpted, simplified, retextured and rebound for Jade Capital."
    )
    pigment = mesh.color_attributes.new(name="flight", type="FLOAT_COLOR", domain="POINT")
    values = np.ones((len(pose), 4), dtype="float32")
    values[:, 0] = fin
    values[:, 1] = lens
    pigment.data.foreach_set("color", values.ravel())
    # Relax the filled tail opening, without smoothing the notch or wing tips.
    patch = obj.vertex_groups.new(name="Repair")
    circle = (t + 1.133) ** 2 + (h - 1.862) ** 2
    patch.add(np.where(circle < 0.147**2)[0].tolist(), 1.0, "REPLACE")
    repair = obj.modifiers.new("Fair the tail stock", "SMOOTH")
    repair.factor = 0.54
    repair.iterations = 8
    patch_name = patch.name
    repair.vertex_group = patch_name
    bpy.ops.object.modifier_apply(modifier=repair.name)
    brow = obj.vertex_groups.new(name="Crown")
    brow.add(
        np.where((t > 2.68) & (h > 2.868 + 0.112 * (t - 2.68)) & (t < 3.892))[0].tolist(),
        1.0,
        "REPLACE",
    )
    polish = obj.modifiers.new("Soften tubercles", "SMOOTH")
    polish.factor = 0.49
    polish.iterations = 47
    polish.vertex_group = brow.name
    bpy.ops.object.modifier_apply(modifier=polish.name)
    keep = obj.vertex_groups.new(name="Trunk")
    keep.add(np.where(eye > 8.0)[0].tolist(), 1.0, "REPLACE")
    keep.add(np.where(eye <= 8.0)[0].tolist(), 0.34, "REPLACE")
    reduce = obj.modifiers.new("Keep the eyelids", "DECIMATE")
    reduce.vertex_group = keep.name
    reduce.vertex_group_factor = 1.0
    reduce.ratio = 43100 / len(faces)
    bpy.ops.object.modifier_apply(modifier=reduce.name)
    polish = obj.modifiers.new("Relax the reduced tail patch", "SMOOTH")
    polish.factor = 0.515
    polish.iterations = 4
    polish.vertex_group = patch_name
    bpy.ops.object.modifier_apply(modifier=polish.name)
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.update()
    points = read_coords(obj)
    faces = faces_of(mesh)
    mask = mesh.color_attributes["flight"]
    rgba = np.array([v.color[:] for v in mask.data], dtype=np.float32)
    rgba[:, 2] = occlusion(points, faces, mesh)
    mask.data.foreach_set("color", rgba.ravel())
    bind = np.column_stack([points[:, 0], points[:, 2], -points[:, 1]])
    uv = texture_coordinates(bind, rgba[:, 0])
    mapping = mesh.uv_layers.new(name="Humpback")
    mapping.data.foreach_set("uv", uv[faces].astype("float32").ravel())
    mat = bpy.data.materials.new("Humpback whale")
    if not mat.node_tree:
        mat.use_nodes = True
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = mantle()
    mat.node_tree.links.new(
        node.outputs["Color"], mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
    )
    mesh.materials.append(mat)
    print("Kun", len(mesh.vertices), len(faces))

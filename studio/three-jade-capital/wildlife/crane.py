"""Repose the crane for flight and fit feathers to the wing joints."""

import math

import bmesh
import bpy
import numpy as np

from . import mix, smooth


def read(path):
    bpy.ops.import_scene.gltf(filepath=str(path))
    obj = next(o for o in bpy.context.selected_objects if o.type == "MESH")
    mesh = obj.data
    # Work in the same Y-up frame as the shaders, looking along local +Z.
    points = np.array([(v.co.x, v.co.z, -v.co.y) for v in mesh.vertices])
    faces = [list(f.vertices) for f in mesh.polygons]
    bpy.data.objects.remove(obj, do_unlink=True)
    return points, faces


def build(name, points, faces, colors, budget):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -z, y) for x, y, z in points], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    attr = mesh.color_attributes.new(name="flight", type="FLOAT_COLOR", domain="POINT")
    values = np.ones((len(points), 4), dtype="float32")
    values[:, :3] = colors
    attr.data.foreach_set("color", values.ravel())
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.000018)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.calc_loop_triangles()
    if len(mesh.loop_triangles) > budget:
        reduce = obj.modifiers.new("Projected size", "DECIMATE")
        reduce.ratio = budget / len(mesh.loop_triangles)
        reduce.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=reduce.name)
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.update()
    print(name, len(mesh.vertices), len(mesh.polygons))
    return obj


def flight_feathers():
    points, faces, pigment = [], [], []

    def surface(sections, base):
        first = len(points)
        for i, (x, y, z, dx, dz, h) in enumerate(sections):
            edge = len(points)
            for j, (u, v) in enumerate([(1, 0), (0.14, 1), (-0.81, 0.45), (-1, 0), (-0.14, -1)]):
                points.append((x + u * dx, y + v * h, z + u * dz))
                pigment.append(np.array(base) * (1 - 0.074 * abs(u)))
                if i:
                    a = edge + j
                    b = edge + (j + 1) % 5
                    faces.append([a, b, b - 5, a - 5])
        faces.append([first + j for j in range(5)])
        faces.append([len(points) - j - 1 for j in range(5)])

    def blade(side, root, tip, width, tint, curl):
        x, z = root
        dx = tip[0] - x
        dz = tip[1] - z
        reach = math.hypot(dx, dz)
        sections = []
        for t, w in [
            (0, 0.56),
            (0.43, 1.0),
            (0.69, 0.842),
            (0.89, 0.585),
            (0.976, 0.292),
            (1, 0.04),
        ]:
            span = x + t * dx
            bow = 0.026 * math.sin(t * math.pi)
            height = 0.014 + 0.018 * math.sin(span * 3.1) + 0.014 * z + curl * t * t
            sections.append(
                (
                    side * (span - bow * dz / reach),
                    height,
                    z + t * dz + bow * dx / reach,
                    -side * w * width * dz / reach,
                    w * width * dx / reach,
                    0.0054 * w,
                )
            )
        surface(sections, tint)

    for side in (-1, 1):
        # Humerus, wrist and manus sweep in opposite directions.
        arm = []
        for x, lead, trail, thick in [
            (0.059, 0.249, -0.224, 0.058),
            (0.159, 0.236, -0.204, 0.047),
            (0.315, 0.208, -0.157, 0.038),
            (0.418, 0.222, -0.132, 0.031),
            (0.572, 0.244, -0.094, 0.024),
            (0.701, 0.211, -0.049, 0.018),
            (0.821, 0.156, -0.009, 0.012),
            (0.947, 0.102, 0.062, 0.003),
        ]:
            arm.append(
                (
                    side * x,
                    0.031 + 0.011 * math.sin(3 * x),
                    0.5 * (lead + trail),
                    0,
                    0.5 * (lead - trail),
                    thick,
                )
            )
        surface(arm, [0.949, 0.918, 0.852])
        for i in range(14):
            u = i / 13
            root = (0.124 + 0.506 * u, 0.061 + 0.042 * u)
            tip = (0.038 + 0.654 * u, -0.365 + 0.115 * u - 0.091 * math.sin(math.pi * u))
            ink = 0.034 + 0.018 * math.cos(2.41 * i)
            blade(side, root, tip, 0.051, (ink, ink + 0.007, ink + 0.016), -0.034 + 0.013 * u)
        # Slightly splayed primary remiges. Individual tips remain legible against the disk.
        tips = [
            (0.761, -0.211),
            (0.833, -0.225),
            (0.924, -0.233),
            (1.012, -0.205),
            (1.093, -0.16),
            (1.164, -0.103),
            (1.201, -0.036),
            (1.203, 0.033),
            (1.156, 0.092),
            (1.07, 0.132),
            (0.98, 0.146),
        ]
        for i, tip in enumerate(tips):
            t = i / 10
            white = 0.858 + 0.069 * math.cos(i * 2.257)
            blade(
                side,
                (0.597 + 0.156 * t, 0.058 + 0.087 * t),
                tip,
                0.066 - 0.031 * t,
                (white, white * 0.984, white * 0.924),
                -0.068 + 0.085 * t,
            )
    return build("Primaries", points, faces, pigment, 6000)


def crane(path):
    pts, faces = read(path)
    x, y, z = pts.T
    leg = (y < -0.108) & (z > -0.19)
    faces = [f for f in faces if min(y[f]) > -0.795]
    length = 0.891 * z + 0.454 * (y - 0.102)
    height = 0.891 * (y - 0.102) - 0.454 * z
    width = 0.57 * x
    neck = smooth(0.345, 0.566, y) * smooth(0.04, 0.278, z)
    head = smooth(0.697, 0.82, y) + smooth(0.474, 0.545, z)
    head = np.minimum(head, 1.0)
    spine = np.interp(
        y,
        [0.35, 0.44, 0.56, 0.63, 0.69, 0.752, 0.84],
        [0.307, 0.38, 0.411, 0.394, 0.348, 0.317, 0.321],
    )
    reach = 0.55 + 1.63 * (y - 0.448)
    nape = 0.016 + 0.11 * (y - 0.445) - 0.013 * np.cos((y - 0.55) * 17)
    crown = 0.909 * (y - 0.832) + 0.417 * (z - 0.324)
    height = mix(height, mix(nape - 0.726 * (z - spine), crown + 0.057, head), neck)
    length = mix(length, mix(reach, 1.184 + 0.93 * (z - 0.324) - 0.36 * (y - 0.832), head), neck)
    length[leg] = -0.22 + 1.73 * (y[leg] + 0.112)
    height[leg] = -0.132 - 0.92 * (z[leg] - 0.016) - 0.043 * (y[leg] + 0.109)
    width[leg] *= 0.577
    width[leg] += 0.291 * (width[leg] - 0.03 * np.sign(width[leg]))
    # The trailing tarsi need to retain thickness at a pixel across.
    height[leg] += 0.491 * (height[leg] - np.mean(height[leg]))
    height *= 0.42 + 0.17 * neck
    width *= 1 - 0.20 * neck * (1 - head)
    length *= 0.735
    color = np.zeros((len(x), 3))
    light = np.array([0.87, 0.856, 0.806])
    dark = np.array([0.026, 0.035, 0.052])
    black = np.maximum(
        smooth(0.35, 0.54, y) * (1 - smooth(0.786, 0.846, y)), smooth(-0.48, -0.61, z)
    )
    black = np.where(leg, 1.0, black)
    color[:] = mix(light, dark, black[:, None])
    color[(z > 0.429) & (y > 0.69)] = [0.182, 0.133, 0.067]
    color[(y > 0.894) & (z > 0.322)] = [0.727, 0.024, 0.012]
    color[(y > 0.805) & (y < 0.867) & (z > 0.351) & (z < 0.425)] = dark
    body = np.stack([width, height, length], 1)
    body[leg, 2] -= np.maximum(0.0, z[leg] - 0.036) * 0.3
    bird = build("Crane", body, faces, color, 2800)
    bird["credit"] = (
        "Red-Crowned Crane, Mint (https://mint.gg/free-3d-models/red-crowned-crane), CC0. Reposed and re-feathered."
    )
    wing = flight_feathers()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in (bird, wing):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = bird
    bpy.ops.object.join()

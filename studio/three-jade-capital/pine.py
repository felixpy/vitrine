"""Sculpt and pack the wind-shaped pine in the clouds off the Taiwei terrace. Run in Blender."""

import argparse
import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector, noise

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pine_shape import BOUGHS, PADS

UP = Vector((0, 0, 1))
TAU = math.tau
rng = random.Random(4361)
rand = rng.uniform


class Surface:
    def __init__(self):
        self.points = []
        self.faces = []
        self.uv = []
        self.colors = []

    def add(self, p, color, uv=None):
        self.points.append(tuple(p))
        self.colors.extend((*color, 1))
        if uv is not None:
            self.uv.append(uv)
        return len(self.points) - 1

    def strip(self, a, b, count):
        for k in range(count):
            self.faces.append((a + k, a + k + 1, b + k + 1, b + k))

    def mesh(self, mat, smooth=True):
        mesh = bpy.data.meshes.new(mat.name)
        mesh.from_pydata(self.points, [], self.faces, shade_flat=not smooth)
        mesh.materials.append(mat)
        layer = mesh.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="POINT")
        layer.data.foreach_set("color", np.asarray(self.colors, dtype="f"))
        if self.uv:
            coords = mesh.uv_layers.new(name="Bark")
            idx = np.empty(len(mesh.loops), dtype="i")
            mesh.loops.foreach_get("vertex_index", idx)
            coords.data.foreach_set("uv", np.asarray(self.uv, dtype="f")[idx].ravel())
        mesh.update()
        return mesh


def material(name, roughness=0.88, solid=True):
    m = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True
    m.use_backface_culling = solid
    m.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value = roughness
    return m


def bark(folder):
    mat = material("OldBark")
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes.get("Principled BSDF")

    def channel(suffix):
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(folder / f"pine_bark_{suffix}_1k.jpg"))
        if suffix != "diff":
            tex.image.colorspace_settings.name = "Non-Color"
        return tex

    link(channel("diff").outputs["Color"], shader.inputs["Base Color"])
    normal = nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = 0.94
    link(channel("nor_gl").outputs["Color"], normal.inputs["Color"])
    link(normal.outputs["Normal"], shader.inputs["Normal"])
    pack = nodes.new("ShaderNodeSeparateColor")
    link(channel("arm").outputs["Color"], pack.inputs[0])
    link(pack.outputs["Green"], shader.inputs["Roughness"])
    height = channel("disp").image
    samples = np.empty(len(height.pixels), dtype="f")
    height.pixels.foreach_get(samples)
    return mat, samples.reshape(height.size[1], height.size[0], 4)[:, :, 0]


def item(name, mesh, at=(0, 0, 0)):
    obj = bpy.data.objects.new(name, mesh)
    obj.location = at
    bpy.context.collection.objects.link(obj)
    return obj


def tint(c, gain):
    return tuple(v * gain for v in c)


def orbit(a):
    return Vector((math.cos(a), math.sin(a), 0))


def path(knots, step):
    points = [Vector(k) for k in knots]
    seq = [points[0], *points, points[-1]]
    for i in range(1, len(seq) - 2):
        a, b, c, d = seq[i - 1 : i + 3]
        count = max(1, math.ceil((c - b).length / step))
        for n in range(count):
            u = n / count
            t = 1 - u
            v = (
                b.lerp(c, u * u * (3 - 2 * u))
                + (c - a) * (0.5 * u * t * t)
                - (d - b) * (0.5 * u * u * t)
            )
            yield v.xyz, max(0.005, v.w)
    yield points[-1].xyz, points[-1].w


def timber(surface, height_map, knots, sides, step, depth=1.0):
    profile = list(path(knots, step))
    start = profile[0][1]
    turns = max(1, round(2.5 * start))
    vertical = rand(0, 2)
    phase = rand(-math.pi, math.pi)
    last = profile[0][0]
    side = None
    for i, (p, r) in enumerate(profile):
        tangent = (profile[min(i + 1, len(profile) - 1)][0] - last).normalized()
        # Parallel transport keeps bark fissures continuous through elbows and root flares.
        if side is None:
            side = tangent.orthogonal().normalized()
        binormal = tangent.cross(side).normalized()
        side = binormal.cross(tangent)
        vertical += (p - last).length / max(1.1, min(2.3, 8 * start))
        ring = len(surface.points)
        for j in range(sides + 1):
            u = j / sides
            a = TAU * u
            normal = math.cos(a) * side + math.sin(a) * binormal
            unwrapped = turns * u + 0.061 * math.sin(vertical * 2.6 + phase) + 0.043 * vertical
            ridges = a * 7 + vertical * 1.79 + phase
            bulge = 0.069 * math.cos(3 * a + phase + vertical) + 0.074 * math.sin(ridges)
            bulge += 0.038 * math.cos(2 * ridges + a * 3 + 1.3 * math.sin(vertical * 4))
            light = depth
            if sides >= 9:
                skin = p + normal * r
                relief = (
                    height_map[
                        int(vertical * height_map.shape[0]) % height_map.shape[0],
                        int(unwrapped * height_map.shape[1]) % height_map.shape[1],
                    ]
                    - 0.5
                )
                scar = noise.noise(skin * 3.87)
                bulge += (
                    min(0.36, 0.102 / r) * relief + 0.106 * scar + 0.026 * noise.noise(skin * 8.91)
                )
                light *= (0.88 + 0.28 * scar + 0.28 * relief) * min(1, 0.56 + max(0, p.z) * 0.49)
            light *= 0.82 + 0.148 * normal.z + 0.28 * bulge
            surface.add(
                p + normal * (r * (1 + bulge)),
                tint((0.967, 0.988, 0.946), light),
                (unwrapped, vertical),
            )
        if i:
            surface.strip(ring - sides - 1, ring, sides)
        last = p
    surface.faces.append(tuple(range(ring, ring + sides)))


def growth(wood, relief):
    for i, knots in enumerate(BOUGHS):
        timber(wood, relief, knots, [52, 26, 18][min(2, i)], 0.116 if i == 0 else 0.21)
    for i in range(12):
        a = TAU * i / 12 + rand(-0.123, 0.123)
        reach = rand(1.72, 2.56)
        knots = []
        for j, (u, h, r) in enumerate(
            (
                (0.15, 0.96, 0.297),
                (0.21, 0.28, 0.281),
                (0.33, -0.74, 0.248),
                (0.49, -1.88, 0.184),
                (0.68, -2.8, 0.134),
                (1, -3.72, 0.082),
            )
        ):
            p = orbit(a + 0.143 * math.sin(i * 1.41 + j * 1.732)) * (reach * u)
            p.x += 1.12 * u - 0.41
            knots.append((p.x, p.y, h, r * rand(0.86, 1.19)))
        timber(wood, relief, knots, 12, 0.149, 0.72)


def rosette():
    leaves = Surface()
    for i in range(6):
        direction = orbit(i * 2.4 + rand(-0.25, 0.25))
        extent = rand(0.198, 0.382)
        branch = direction * extent + UP * rand(0.076, 0.175)
        if i == 0:
            branch = UP * 0.241 + direction * 0.063
        side = direction.cross(UP)
        start = leaves.add(-branch * 0.04, (0.045, 0.028, 0.012))
        leaves.add(branch + side * 0.043, (0.051, 0.064, 0.017))
        leaves.add(branch - side * 0.043, (0.047, 0.049, 0.013))
        leaves.faces.append((start, start + 1, start + 2))
        for j in range(16):
            base = branch * rand(0.20, 1.05)
            turning = orbit(j * 2.399 + i * 0.51)
            axis = (
                turning * rand(0.33, 1.02) + direction * 0.417 + UP * rand(0.04, 1.03)
            ).normalized()
            tip = base + axis * rand(0.123, 0.248)
            width = orbit(rand(0, TAU))
            width.z = rand(-0.11, 0.33)
            width = width.cross(axis).normalized() * rand(0.010, 0.022)
            color = rng.choice(
                [
                    (0.062, 0.095, 0.045),
                    (0.071, 0.114, 0.047),
                    (0.09, 0.131, 0.059),
                    (0.097, 0.102, 0.039),
                    (0.035, 0.061, 0.036),
                ]
            )
            a = leaves.add(base - width, tint(color, 0.41))
            leaves.add(base + width, tint(color, 0.72))
            leaves.add(tip, tint(color, rand(1.21, 1.91)))
            leaves.faces.append((a, a + 1, a + 2))
    return leaves.mesh(material("Needle", 0.794, False), False)


def distant_tree(relief):
    shell = Surface()
    for i, knots in enumerate(BOUGHS):
        timber(shell, relief, knots, 8 if i == 0 else 5, 0.82)
    shell.uv.clear()
    tinting = (0.193, 0.109, 0.063, 1)
    for i in range(len(shell.colors)):
        shell.colors[i] *= tinting[i % 4]
    return shell


def cluster(mesh, tip, slope, size, seed):
    # The projecting outline of a branchlet survives longer than individual needles.
    color = (0.052, 0.078, 0.038)
    v = mesh.add(tip - UP * 0.211 * size, tint(color, 0.42))
    for j in range(6):
        direction = orbit(j * TAU / 6 + seed)
        major = 0.811 + 0.142 * math.cos(j * 7.85 + seed)
        direction.x *= major
        direction.y *= 0.668
        direction.z = slope * direction.x + 0.104 + 0.152 * math.sin(7.44 * j + seed)
        mesh.add(tip + direction * size, tint(color, 0.78 + 0.21 * math.sin(j * 2.41 + seed)))
    mesh.add(tip + UP * 0.617 * size, tint(color, 1.437))
    for j in range(6):
        left, right = v + j + 1, v + (j + 1) % 6 + 1
        mesh.faces.extend([(v, right, left), (left, right, v + 7)])


def crown(wood, relief, shell):
    needles = item("Crown", None)
    bud = rosette()
    total = 0
    for limb, k, x, y, h, rx, ry, slope in PADS:
        trunk = Vector(BOUGHS[limb][k][:3])
        falloff = rand(0.19, 0.42) * min(1, ry)
        spin = rand(-0.18, 0.18)
        branches = max(5, round(math.pi * rx * ry * 1.078))
        for i in range(branches):
            t = i * 2.4 + rand(-0.34, 0.34)
            r = math.sqrt((i + 0.5) / branches)
            u, v = rx * math.cos(t) * r, ry * math.sin(t) * r
            end = Vector(
                (
                    x + u,
                    y + v + u * spin,
                    h - falloff * r * r + slope * u + rand(-0.241, 0.229) - 0.36,
                )
            )
            taper = 1 - 0.49 * max(0, min(1, (end.x - 10.15) / 5.18))
            taper *= 1 - 0.14 * r
            cluster(shell, end, slope, taper, i * 2.38 + x)
            direction = end - trunk
            turn = direction.cross(UP).normalized()
            knee = (
                trunk.lerp(end, rand(0.26, 0.57))
                + turn * rand(-0.305, 0.31)
                - UP * rand(0.07, 0.372)
            )
            finger = end.lerp(knee, rand(0.2, 0.45)) + turn * rand(-0.31, 0.23) - UP * 0.128
            thick = min(0.083, 0.016 + 0.011 * direction.length)
            timber(
                wood,
                relief,
                [(*trunk, thick), (*knee, thick * 0.74), (*finger, 0.018), (*end, 0.009)],
                4,
                0.971,
                0.62,
            )
            # Let adjacent sprays overlap in plan while leaving air under the pads.
            for j in range(rng.randrange(5, 10)):
                a = j * 2.399 + rand(-0.31, 0.33)
                d = orbit(a) * rand(0.086, 0.536) * taper
                d.z = rand(-0.111, 0.142) * taper + d.x * slope - 0.127 * d.length
                unit = rand(0.738, 1.16) * taper
                center = end + d
                shoot = item("Spray", bud, center)
                shoot.parent = needles
                shoot.rotation_euler = (
                    rand(-0.28, 0.28),
                    rand(-0.38, 0.38) - slope,
                    a + rand(-0.59, 0.59),
                )
                shoot.scale = (unit, unit, unit * rand(0.624, 1.23))
                total += 1
    print("Sprays", total, "blades and shoots", total * len(bud.polygons))


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("maps", type=Path)
    cli.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "public/assets/three-jade-capital/pine.glb",
    )
    args = cli.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat, relief = bark(args.maps)
    wood = Surface()
    growth(wood, relief)
    shell = distant_tree(relief)
    crown(wood, relief, shell)
    item("Distant", shell.mesh(material("Boughs"), True))
    trunk = item("Leader", wood.mesh(mat))
    trunk["credit"] = (
        "Pine Bark by Dimitrios Savva, Poly Haven (CC0) https://polyhaven.com/a/pine_bark"
    )
    bpy.ops.export_scene.gltf(
        filepath=str(args.out),
        export_format="GLB",
        export_gpu_instances=True,
        export_extras=True,
        export_vertex_color="ACTIVE",
        export_image_format="WEBP",
        export_image_quality=78,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=8,
        export_draco_position_quantization=14,
        export_draco_texcoord_quantization=13,
        export_draco_normal_quantization=9,
    )
    print("Wrote", args.out, args.out.stat().st_size)


if __name__ == "__main__":
    main()

"""Weld the temple's carved spring and bake occlusion into both levels of detail."""

import argparse
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.noise import noise

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def read_carving(path):
    raw = path.read_bytes()
    count, faces = struct.unpack_from("<II", raw)
    pos = np.frombuffer(raw, dtype="<f4", count=count * 3, offset=8).reshape((-1, 3))
    tris = np.frombuffer(raw, dtype="<u4", count=faces * 3, offset=8 + count * 12).reshape((-1, 3))
    data = bpy.data.meshes.new("Spring")
    data.from_pydata(pos.tolist(), [], tris.tolist())
    data.update()
    obj = bpy.data.objects.new("Dragon", data)
    bpy.context.collection.objects.link(obj)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0016)
    bmesh.ops.holes_fill(bm, edges=[edge for edge in bm.edges if edge.is_boundary], sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(data)
    bm.free()
    return obj


def cut_stone(obj, width):
    obj.data.remesh_voxel_size = width
    obj.data.remesh_voxel_adaptivity = 0.0
    bpy.ops.object.voxel_remesh()
    print("Welded", len(obj.data.vertices), flush=True)
    smooth = obj.modifiers.new("Polished coves", "SMOOTH")
    smooth.factor = 0.81
    smooth.iterations = 5
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    # Reading v.normal after a coordinate write invalidates every normal on the mesh.
    vertices = obj.data.vertices
    buf = np.empty(3 * len(vertices), dtype=np.float32)
    vertices.foreach_get("normal", buf)
    pos = np.empty_like(buf)
    vertices.foreach_get("co", pos)
    delta = np.fromiter(
        (
            0.028 * noise(v.co * 0.772, noise_basis="PERLIN_ORIGINAL")
            + 0.015 * noise(v.co * 4.4, noise_basis="PERLIN_ORIGINAL")
            for v in vertices
        ),
        dtype=np.float32,
        count=len(vertices),
    )
    pos += buf * np.repeat(delta, 3)
    x, nz, y = pos.reshape(-1, 3).T
    z = -nz
    # Recess the nares along the grain without folding the surface back on itself.
    hole = ((y - 1.708) / 0.234) ** 2 + ((z - 10.633 + 0.676 * (y - 1.708)) / 0.284) ** 2
    pupil = ((y - 3.031) / 0.081) ** 2 + ((z - 6.801) / 0.072) ** 2
    x -= np.sign(x) * (
        0.468 * np.exp(-(hole**1.91)) * np.clip((np.abs(x) - 1.12) / 0.76, 0.0, 1.0)
        + 0.106 * np.exp(-pupil) * np.clip((np.abs(x) - 2.87) / 0.349, 0.0, 1.0)
    )
    vertices.foreach_set("co", pos)
    obj.data.update()


def simplify(obj, limit):
    bpy.context.view_layer.objects.active = obj
    count = sum(len(face.vertices) - 2 for face in obj.data.polygons)
    dec = obj.modifiers.new("Silhouette", "DECIMATE")
    dec.ratio = min(1.0, limit / count)
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=dec.name)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    groups = []
    for v in bm.verts:
        if v.tag:
            continue
        body = [v]
        v.tag = True
        for node in body:
            for edge in node.link_edges:
                other = edge.other_vert(node)
                if not other.tag:
                    other.tag = True
                    body.append(other)
        groups.append(body)
    groups.sort(key=len, reverse=True)
    loose = [v for body in groups[1:] for v in body]
    if loose:
        print("Detached vertices", len(loose), flush=True)
        if len(loose) > 512:
            raise RuntimeError("Check the carving before removing disconnected shells")
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
        bm.to_mesh(obj.data)
    bm.free()
    obj.data.validate(clean_customdata=False)
    obj.data.polygons.foreach_set("use_smooth", np.ones(len(obj.data.polygons), dtype=bool))
    obj.data.update()
    print(obj.name, len(obj.data.vertices), len(obj.data.polygons), flush=True)


def ambient(obj, samples):
    mesh = obj.data
    tree = BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())
    coords = mesh.color_attributes.new(name="Patina", type="BYTE_COLOR", domain="POINT")
    mesh.color_attributes.active_color = coords
    vectors = []
    for i in range(samples):
        a = i * 2.3999632297
        r = math.sqrt((i + 0.5) / samples)
        vectors.append(Vector((math.cos(a) * r, math.sin(a) * r, math.sqrt(1 - r * r))))
    rgba = np.ones((len(mesh.vertices), 4), dtype=np.float32)
    for v in mesh.vertices:
        n = v.normal.copy()
        origin = v.co + n * 0.014
        basis = n.to_track_quat("Z", "X")
        occ = 0
        for direction in vectors:
            _, _, _, d = tree.ray_cast(origin, basis @ direction, 2.7)
            if d is not None:
                occ += 1 - min(1, d / 2.7) ** 0.57
        ao = max(0.122, 1 - 0.968 * occ / samples) ** 1.675
        vein = noise(origin * 1.631, noise_basis="PERLIN_ORIGINAL")
        tint = 0.896 + 0.066 * vein
        # Inset pearls and the underside of the spout collect oxide and moisture.
        x, z, y = origin
        x = abs(x)
        z = -z
        iris = ((x - 3.223) / 0.141) ** 2 + ((y - 3.031) / 0.091) ** 2 + ((z - 6.801) / 0.077) ** 2
        rim = ((x - 3.291) / 0.243) ** 2 + ((y - 3.038) / 0.355) ** 2 + ((z - 6.787) / 0.317) ** 2
        hollow = (
            ((x - 1.57) / 0.412) ** 2
            + ((y - 1.708) / 0.285) ** 2
            + ((z - 10.633 + 0.676 * (y - 1.708)) / 0.36) ** 2
        )
        throat = (x / 2.04) ** 2 + ((y + 1.061) / 1.58) ** 2 + ((z - 4.95) / 1.91) ** 2
        cavity = min(iris, hollow, throat)
        tint *= 0.16 + 0.84 * min(1.0, max(0.0, (cavity - 0.79) * 2.6))
        tint *= 1 - 0.32 * math.exp(-(((rim - 1.17) / 0.21) ** 2)) if x > 2.433 else 1
        rgba[v.index] = (ao * tint, ao * (tint * 0.91), ao * (tint * 0.797), 1)
    coords.data.foreach_set("color", rgba.ravel())
    mesh.update()
    print("Baked ambient shadows", flush=True)


def main():
    sys.path.insert(0, str(ROOT / "studio"))
    from _shared.export import export_draco_glb

    cli = argparse.ArgumentParser()
    cli.add_argument("input", type=Path)
    cli.add_argument(
        "--out", type=Path, default=ROOT / "public/assets/three-jade-capital/dragon.glb"
    )
    cli.add_argument("--voxel", type=float, default=0.029)
    cli.add_argument("--samples", type=int, default=56)
    args = cli.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = read_carving(args.input)
    cut_stone(obj, args.voxel)
    simplify(obj, 234000)
    ambient(obj, args.samples)
    small = obj.copy()
    small.name = "Distant"
    small.data = obj.data.copy()
    bpy.context.collection.objects.link(small)
    simplify(small, 11000)
    export_draco_glb(
        str(args.out),
        export_texcoords=False,
        export_active_vertex_color_when_no_material=True,
        compression_level=7,
    )
    print("Wrote", args.out, args.out.stat().st_size, flush=True)


if __name__ == "__main__":
    main()

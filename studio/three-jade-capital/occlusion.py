"""Bake short-range hemispherical visibility on reusable parts and tailored clothes."""

import argparse
import gzip
import hashlib
import math
import struct
import sys
from pathlib import Path

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]


def soften_origins(points, index):
    # A ray exactly on a panel boundary can start inside the adjacent panel.
    tris = points[index]
    shift = tris.mean(axis=1, keepdims=True) - tris
    np.clip(shift, -0.312, 0.312, out=shift)
    weight = np.maximum(1, np.bincount(index.ravel(), minlength=len(points)))
    inset = np.zeros_like(points)
    for k in range(3):
        inset[:, k] = (
            np.bincount(index.ravel(), weights=shift[:, :, k].ravel(), minlength=len(points))
            / weight
        )
    return points + inset * 0.27


def bake(raw, vertices, faces, limit, samples):
    xyz = np.frombuffer(raw, dtype="<f4", count=vertices * 3).reshape(-1, 3)
    normals = np.frombuffer(raw, dtype="<f4", count=vertices * 3, offset=12 * vertices).reshape(
        -1, 3
    )
    index = np.frombuffer(raw, dtype="<u4", count=faces * 3, offset=24 * vertices).reshape(-1, 3)
    tree = BVHTree.FromPolygons(xyz.tolist(), index.tolist(), all_triangles=True)
    origins = soften_origins(xyz, index) + normals * (0.002 if limit < 1 else 0.019)
    rays = []
    for i in range(samples):
        azimuth = i * 2.39996322973
        r = math.sqrt((i + 0.5) / samples)
        rays.append(Vector((math.cos(azimuth) * r, math.sin(azimuth) * r, math.sqrt(1 - r * r))))
    colors = bytearray(vertices)
    for i, (origin, normal) in enumerate(zip(origins.tolist(), normals.tolist(), strict=True)):
        if origin[1] < -58:
            colors[i] = 49
            continue
        basis = Vector(normal).to_track_quat("Z", "X")
        blocked = 0.0
        for ray in rays:
            hit = tree.ray_cast(origin, basis @ ray, limit)[3]
            if hit is not None:
                blocked += 1 - (hit / limit) ** 0.61
        colors[i] = round(63 * max(0, 1 - blocked / samples))
    return colors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument(
        "--out", type=Path, default=ROOT / "public/assets/three-jade-capital/shade.bin"
    )
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    if args.cache:
        args.cache.mkdir(exist_ok=True, parents=True)
    packed = bytearray()
    with args.input.open("rb") as src:
        while header := src.read(32):
            tag, vertices, faces = struct.unpack("<24sII", header)
            name = tag.split(b"\0")[0].decode("ascii")
            raw = src.read(24 * vertices + 12 * faces)
            hidden = src.read(vertices)
            if len(hidden) != vertices:
                raise ValueError(f"Missing visibility flags for {name}")
            radius = 1.8 if name.startswith("standard") else 7.24
            if name.startswith("robe-"):
                radius = 0.33
            key = hashlib.sha256(raw + f"c{args.samples}-{radius}".encode()).hexdigest()
            cached = args.cache / key if args.cache else None
            if cached and cached.exists():
                data = cached.read_bytes()
            else:
                data = bake(raw, vertices, faces, radius, args.samples)
                if cached:
                    cached.write_bytes(data)
            packed.extend(header)
            packed.extend(
                np.bitwise_or(
                    np.frombuffer(data, dtype="u1"), np.frombuffer(hidden, dtype="u1")
                ).tobytes()
            )
            print(name, vertices, round(sum(data) / len(data), 2), flush=True)
    args.out.write_bytes(gzip.compress(packed, compresslevel=9, mtime=0))
    print("Wrote", args.out, args.out.stat().st_size, flush=True)


if __name__ == "__main__":
    main()

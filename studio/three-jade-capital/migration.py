"""Pack the Kun and crane into a shared Draco asset."""

import argparse
import sys
from pathlib import Path

import bpy

STUDIO = Path(__file__).resolve().parent
ROOT = STUDIO.parents[1]


def main():
    sys.path.insert(0, str(ROOT / "studio"))
    sys.path.insert(0, str(STUDIO))
    from _shared.export import export_draco_glb
    from wildlife.crane import crane
    from wildlife.humpback import sculpt

    cli = argparse.ArgumentParser()
    cli.add_argument("input", type=Path)
    cli.add_argument(
        "--out", type=Path, default=ROOT / "public/assets/three-jade-capital/migration.glb"
    )
    args = cli.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sculpt(args.input)
    crane(args.input / "red-crowned-crane.glb")
    export_draco_glb(
        str(args.out),
        export_extras=True,
        export_texcoords=True,
        export_image_format="WEBP",
        export_active_vertex_color_when_no_material=True,
        compression_level=7,
    )
    print("Wrote", args.out, args.out.stat().st_size)


if __name__ == "__main__":
    main()

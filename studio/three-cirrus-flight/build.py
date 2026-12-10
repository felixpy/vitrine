"""
Museum-Grade Studio Builder v3 — `2024 Cirrus SR22T G7 Xi Carbon` (`three-cirrus-flight`)

Headless Blender 5.3.0 pipeline that:
1. Generates 4K/2K photoreal WebP PBR texture sets under `public/assets/three-cirrus-flight/`:
   - `fuselage_color.webp` (4096x4096 sRGB): Authentic 2024 Cirrus SR22T G7 Xi Carbon livery
     (gleaming pearl-white clearcoat, satin matte anti-glare nose strip, metallic obsidian-slate
     lower sweep & dorsal tail fin, carbon-graphite geometric apex wedge, vibrant burnt-copper /
     crimson speed ribbons, brushed titanium pinstripes, right-reading SDF vector typography
     `N227SR`, `CIRRUS`, `SR22T G7`, `G7`, `CAPS`, `NO STEP`, `100LL`, flush Dzus fasteners,
     recessed cowling louvers, gull-wing & port baggage door seams, subtle belly exhaust soot).
   - `fuselage_normal.webp` (4096x4096 Linear): Razor-sharp 4K panel seams, flush rivet rows,
     cowling Dzus fasteners, cooling louvers, inspection hatches, and coarse wing-walk grit.
   - `fuselage_arm.webp` (2048x2048 Linear): AO + clearcoat/matte roughness contrast + metallic map.
   - `cockpit_color.webp` / `cockpit_normal.webp` / `cockpit_arm.webp` (2048x2048):
     4-quadrant luxury 2024 G7 Xi interior atlas (cognac-tan diamond-quilted perforated Nappa
     leather, charcoal-obsidian full-grain leather with double burnt-copper French-seam stitch
     ribbon, satin 3K 2x2 twill carbon fiber, bead-blasted dark-gunmetal anodized aluminum).
   - `prop_blur.webp` (1024x1024 RGBA): Silky 3-blade Hartzell scimitar radial motion-blur disk.
2. Builds a 1:1 real-metric Catmull-Clark SubD 2024 Cirrus SR22T G7 (`cirrus-sr22t.glb`):
   - Exact metrics: wingspan 11.68 m, length 7.92 m, height 2.72 m, tire bottoms exact y = -1.180 m.
   - Zero-pinch SubD Level 2 composite fuselage with flush-sill steeply raked panoramic windshield,
     gull-wing door glass, and authentic swept teardrop rear cabin windows + delicate 9 mm flush
     perimeter seals & zero-gap spinner backing bulkhead.
   - Integrated muscular TSIO-550-K nose bowl with sculpted recessed kidney cooling inlets, lower
     asymmetric turbo NACA scoop, chin intercooler grille, recessed side gill louvers, and twin
     hollow heat-blued turbo exhaust stacks (`Mat_ExhaustMetal`).
   - Concave-filleted dorsal fin & swept vertical stabilizer with rudder aerodynamic horn balance,
     streamlined tailcone stinger, low-profile Cirrus G7 `Spectra` composite wingtips with flush
     Halo nav/strobe coves, flush leading-edge LED landing-light bays, smooth Karman wing-root
     fairings, 3x flap-track canoes/wing, raked whip dorsal antenna, GPS dome, pitot/OAT mast,
     static wicks, flush door paddle latches, and streamlined boarding step stirrups.
   - Forward-raked nose strut & bowed airfoil main gear legs with upper/ankle intersection cuffs,
     shark-nosed SubD teardrop wheel pants, crimson Beringer brake calipers, ventilated rotors,
     and 5-groove aviation tires (`Mat_RubberTire`, exact bottom y = -1.180 m).
   - Photoreal 2024 G7 Perspective Touch+ Virtual Cockpit (`Pilot_Eye_Anchor`):
     - High-SubD padded leather A-pillar moldings, sealed forward sidewalls (zero corner light leaks),
       upper canopy arch with twin stowed sun visors, overhead center-bow wet compass, gimbaled
       LED map lights, and recessed red CAPS T-handle.
     - Wrap-around rolled obsidian-leather glareshield with 3D double burnt-copper French-seam
       stitching framing an arch-contoured 3K carbon instrument panel.
     - Center-eyebrow Garmin `GMC 707` Autopilot Mode Controller (12 beveled mode keys, emerald
       status LEDs, ribbed pitch/VS wheel, knurled knobs, and signature Cirrus Blue `LVL` button).
     - Dual 14" Garmin Perspective Touch+ bezels (`Mat_CockpitMetal`, 12 dark tactile softkeys with
       backlit triangular pips, 20-tooth knurled dual-concentric rotary knobs, exact [0,1]x[0,1]
       flat screen UVs), dual-window MD302 standby module, and Wemac eyeball vents with inner vanes.
     - Authentic 2024 G7 Bolster & Slanted Dual-GTC Pedestal (`Cockpit_Pedestal_Bolster_GTC`):
       illuminated push-button `ENGINE START/STOP`, electronic ignition knob, contoured red Master
       BAT/ALT & Avionics rockers, chrome toggle bats with hex nuts, dual angled Garmin GTC
       touchscreen controllers, Vision-Jet-style single-lever Power Quadrant (`Throttle_Lever`) +
       red fluted Mixture lever, airfoil Flap lever, auto-fuel selector, and climate dials.
     - Inward-canted (`28 deg`) sculpted Cirrus side-yokes (`Yoke_L`, `Yoke_R`) with finger grooves,
       double contrast spine stitching, angled oval thumb crown, conical 8-way trim hat, and red
       `AP DISC` thumb button, plus loop-aligned two-tone quilted cognac/obsidian seats.
   - Preserves ALL 21 `AIRCRAFT_NODES` and `[contract-v2]` `AIRCRAFT_MATERIALS` (`Prop_Hub` strictly
     `['Mat_ChromeMetal', 'Mat_PropBlade']`).
3. Renders 4 high-res (1920x1080) Blender EEVEE verification PNGs (`v3_hero_front34.png`,
   `v3_rear34_chase.png`, `v3_cockpit_pov.png`, `v3_cockpit_macro_panel.png`) when `--renders <dir>`
   is passed.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 \
    --python studio/three-cirrus-flight/build.py -- --renders /abs/path/to/render_dir
"""

import argparse
import math
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_ASSETS_DIR = os.path.join(REPO_ROOT, "public", "assets", "three-cirrus-flight")
STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))

CIRRUS_GLB_PATH = os.path.join(OUT_ASSETS_DIR, "cirrus-sr22t.glb")
CIRRUS_BLEND_PATH = os.path.join(STUDIO_DIR, "cirrus_sr22t.blend")

# Runtime Y-up (-Z forward, +X starboard, +Y up) -> Blender Z-up (+Y forward, +X starboard, +Z up)
C_RT_TO_BL = Matrix((
    (1.0, 0.0,  0.0, 0.0),
    (0.0, 0.0, -1.0, 0.0),
    (0.0, 1.0,  0.0, 0.0),
    (0.0, 0.0,  0.0, 1.0),
))
C_BL_TO_RT = C_RT_TO_BL.inverted()


def rt_to_bl(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def bl_to_rt(v: Vector) -> Vector:
    return Vector((v.x, v.z, -v.y))


def mat_rt_to_bl(m_rt: Matrix) -> Matrix:
    return C_RT_TO_BL @ m_rt @ C_BL_TO_RT


def smoothstep(e0, e1, x):
    denom = e1 - e0
    if isinstance(denom, np.ndarray) or isinstance(x, np.ndarray):
        t = np.clip((x - e0) / np.where(np.abs(denom) < 1e-6, 1e-6, denom), 0.0, 1.0)
    else:
        t = max(0.0, min(1.0, (x - e0) / (denom if abs(denom) > 1e-6 else 1e-6)))
    return t * t * (3.0 - 2.0 * t)


# =============================================================================
# PART A — 4K/2K PHOTOREAL WEBP PBR TEXTURE GENERATORS + SDF VECTOR TYPOGRAPHY
# =============================================================================
def save_webp(
    arr_u8: np.ndarray,
    out_path: str,
    quality: int = 90,
    flip_v: bool = True,
    exact: bool = False,
) -> None:
    """Save bottom-up (V=0 at row 0) NumPy RGB/RGBA array as WebP via PPM/PAM -> cwebp."""
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    img = arr_u8[::-1] if flip_v else arr_u8
    img = np.ascontiguousarray(img, dtype=np.uint8)
    h, w, c = img.shape
    assert c in (3, 4)
    suffix = ".ppm" if c == 3 else ".pam"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tf:
        tmp_path = tf.name
        if c == 3:
            header = f"P6\n{w} {h}\n255\n".encode("ascii")
        else:
            header = (
                f"P7\nWIDTH {w}\nHEIGHT {h}\nDEPTH 4\nMAXVAL 255\n"
                f"TUPLTYPE RGB_ALPHA\nENDHDR\n"
            ).encode("ascii")
        tf.write(header)
        tf.write(img.tobytes())
    try:
        cmd = ["cwebp", "-quiet", "-q", str(quality), "-m", "6"]
        if c == 4:
            cmd += ["-alpha_q", "96"]
            if exact:
                cmd += ["-exact"]
        else:
            cmd += ["-sharp_yuv"]
        cmd += [tmp_path, "-o", out_path]
        subprocess.run(cmd, check=True)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


def tileable_fbm(size: int, seed: int, octaves: int = 4, base_freq: int = 4) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for oct_i in range(octaves):
        freq = base_freq * (1 << oct_i)
        grid = rng.random((freq, freq), dtype=np.float32)
        ys = (np.arange(size, dtype=np.float32) / size) * freq
        xs = (np.arange(size, dtype=np.float32) / size) * freq
        y0 = np.floor(ys).astype(np.int32) % freq
        x0 = np.floor(xs).astype(np.int32) % freq
        y1 = (y0 + 1) % freq
        x1 = (x0 + 1) % freq
        ty = ys - np.floor(ys)
        tx = xs - np.floor(xs)
        sy = ty * ty * (3.0 - 2.0 * ty)
        sx = tx * tx * (3.0 - 2.0 * tx)
        c00 = grid[np.ix_(y0, x0)]
        c10 = grid[np.ix_(y0, x1)]
        c01 = grid[np.ix_(y1, x0)]
        c11 = grid[np.ix_(y1, x1)]
        top = c00 * (1.0 - sx[None, :]) + c10 * sx[None, :]
        bot = c01 * (1.0 - sx[None, :]) + c11 * sx[None, :]
        acc += (top * (1.0 - sy[:, None]) + bot * sy[:, None]) * amp
        norm += amp
        amp *= 0.5
    return np.clip(acc / max(norm, 1e-5), 0.0, 1.0)


def downsample_2x(arr: np.ndarray) -> np.ndarray:
    if arr.ndim == 2:
        h, w = arr.shape
        return 0.25 * (arr[0:h:2, 0:w:2] + arr[1:h:2, 0:w:2] + arr[0:h:2, 1:w:2] + arr[1:h:2, 1:w:2])
    h, w, c = arr.shape
    return 0.25 * (
        arr[0:h:2, 0:w:2, :] + arr[1:h:2, 0:w:2, :] + arr[0:h:2, 1:w:2, :] + arr[1:h:2, 1:w:2, :]
    )


def height_to_normal_u8(h: np.ndarray, strength: float = 3.0) -> np.ndarray:
    def s(dy: int, dx: int) -> np.ndarray:
        return np.roll(np.roll(h, dy, axis=0), dx, axis=1)

    gx = (s(1, -1) + 2.0 * s(0, -1) + s(-1, -1)) - (s(1, 1) + 2.0 * s(0, 1) + s(-1, 1))
    gy = (s(-1, 1) + 2.0 * s(-1, 0) + s(-1, -1)) - (s(1, 1) + 2.0 * s(1, 0) + s(1, -1))
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(h)
    inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.stack([
        np.clip(nx * inv_l * 0.5 + 0.5, 0.0, 1.0) * 255.0,
        np.clip(ny * inv_l * 0.5 + 0.5, 0.0, 1.0) * 255.0,
        np.clip(nz * inv_l * 0.5 + 0.5, 0.0, 1.0) * 255.0,
    ], axis=-1)
    return out.astype(np.uint8)


def pack_arm_u8(ao: np.ndarray, rough: np.ndarray, metal: np.ndarray) -> np.ndarray:
    return np.stack([
        np.clip(ao, 0.0, 1.0) * 255.0,
        np.clip(rough, 0.0, 1.0) * 255.0,
        np.clip(metal, 0.0, 1.0) * 255.0,
    ], axis=-1).astype(np.uint8)


# Crisp aviation geometric vector glyph strokes in normalized [0..1] x [0..1] (bottom-up Y)
VECTOR_GLYPHS: dict[str, list[tuple[float, float, float, float]]] = {
    "N": [(0.08, 0.02, 0.08, 0.96), (0.08, 0.96, 0.92, 0.02), (0.92, 0.02, 0.92, 0.96)],
    "2": [
        (0.08, 0.78, 0.24, 0.96), (0.24, 0.96, 0.74, 0.96), (0.74, 0.96, 0.92, 0.78),
        (0.92, 0.78, 0.92, 0.58), (0.92, 0.58, 0.08, 0.04), (0.08, 0.04, 0.94, 0.04),
    ],
    "7": [(0.06, 0.96, 0.94, 0.96), (0.94, 0.96, 0.34, 0.02)],
    "S": [
        (0.90, 0.82, 0.74, 0.96), (0.74, 0.96, 0.26, 0.96), (0.26, 0.96, 0.10, 0.80),
        (0.10, 0.80, 0.10, 0.62), (0.10, 0.62, 0.26, 0.50), (0.26, 0.50, 0.74, 0.46),
        (0.74, 0.46, 0.92, 0.32), (0.92, 0.32, 0.92, 0.14), (0.92, 0.14, 0.74, 0.02),
        (0.74, 0.02, 0.24, 0.02), (0.24, 0.02, 0.08, 0.16),
    ],
    "R": [
        (0.10, 0.02, 0.10, 0.96), (0.10, 0.96, 0.72, 0.96), (0.72, 0.96, 0.90, 0.80),
        (0.90, 0.80, 0.90, 0.60), (0.90, 0.60, 0.72, 0.48), (0.72, 0.48, 0.10, 0.48),
        (0.54, 0.48, 0.92, 0.02),
    ],
    "C": [
        (0.90, 0.80, 0.72, 0.96), (0.72, 0.96, 0.28, 0.96), (0.28, 0.96, 0.10, 0.76),
        (0.10, 0.76, 0.10, 0.22), (0.10, 0.22, 0.28, 0.02), (0.28, 0.02, 0.72, 0.02),
        (0.72, 0.02, 0.90, 0.18),
    ],
    "I": [(0.50, 0.02, 0.50, 0.96), (0.24, 0.96, 0.76, 0.96), (0.24, 0.02, 0.76, 0.02)],
    "U": [
        (0.10, 0.96, 0.10, 0.24), (0.10, 0.24, 0.28, 0.02), (0.28, 0.02, 0.72, 0.02),
        (0.72, 0.02, 0.90, 0.24), (0.90, 0.24, 0.90, 0.96),
    ],
    "T": [(0.06, 0.96, 0.94, 0.96), (0.50, 0.96, 0.50, 0.02)],
    "G": [
        (0.90, 0.80, 0.72, 0.96), (0.72, 0.96, 0.28, 0.96), (0.28, 0.96, 0.10, 0.76),
        (0.10, 0.76, 0.10, 0.22), (0.10, 0.22, 0.28, 0.02), (0.28, 0.02, 0.74, 0.02),
        (0.74, 0.02, 0.90, 0.18), (0.90, 0.18, 0.90, 0.46), (0.52, 0.46, 0.90, 0.46),
    ],
    "A": [(0.08, 0.02, 0.50, 0.96), (0.50, 0.96, 0.92, 0.02), (0.24, 0.34, 0.76, 0.34)],
    "P": [
        (0.10, 0.02, 0.10, 0.96), (0.10, 0.96, 0.72, 0.96), (0.72, 0.96, 0.90, 0.80),
        (0.90, 0.80, 0.90, 0.58), (0.90, 0.58, 0.72, 0.44), (0.72, 0.44, 0.10, 0.44),
    ],
    "O": [
        (0.28, 0.96, 0.72, 0.96), (0.72, 0.96, 0.90, 0.76), (0.90, 0.76, 0.90, 0.22),
        (0.90, 0.22, 0.72, 0.02), (0.72, 0.02, 0.28, 0.02), (0.28, 0.02, 0.10, 0.22),
        (0.10, 0.22, 0.10, 0.76), (0.10, 0.76, 0.28, 0.96),
    ],
    "E": [
        (0.88, 0.96, 0.12, 0.96), (0.12, 0.96, 0.12, 0.02), (0.12, 0.02, 0.88, 0.02),
        (0.12, 0.50, 0.74, 0.50),
    ],
    "D": [
        (0.10, 0.02, 0.10, 0.96), (0.10, 0.96, 0.66, 0.96), (0.66, 0.96, 0.90, 0.74),
        (0.90, 0.74, 0.90, 0.24), (0.90, 0.24, 0.66, 0.02), (0.66, 0.02, 0.10, 0.02),
    ],
    "V": [(0.08, 0.96, 0.50, 0.02), (0.50, 0.02, 0.92, 0.96)],
    "X": [(0.10, 0.02, 0.90, 0.96), (0.10, 0.96, 0.90, 0.02)],
    "1": [(0.26, 0.76, 0.54, 0.96), (0.54, 0.96, 0.54, 0.02), (0.22, 0.02, 0.84, 0.02)],
    "0": [
        (0.28, 0.96, 0.72, 0.96), (0.72, 0.96, 0.90, 0.76), (0.90, 0.76, 0.90, 0.22),
        (0.90, 0.22, 0.72, 0.02), (0.72, 0.02, 0.28, 0.02), (0.28, 0.02, 0.10, 0.22),
        (0.10, 0.22, 0.10, 0.76), (0.10, 0.76, 0.28, 0.96),
    ],
    "L": [(0.14, 0.96, 0.14, 0.02), (0.14, 0.02, 0.88, 0.02)],
    "-": [(0.18, 0.50, 0.82, 0.50)],
    " ": [],
}


def stamp_sdf_text(
    mask: np.ndarray,
    text: str,
    u_start: float,
    v_bottom: float,
    char_w_u: float,
    char_h_v: float,
    stroke_r: float = 0.0014,
    spacing_mul: float = 1.24,
    slant: float = 0.16,
) -> None:
    """Stamp crisp antialiased SDF vector text onto a [H, W] float32 mask in UV space (bottom-up)."""
    h, w = mask.shape
    pad = stroke_r * 3.0
    total_u = len(text) * char_w_u * spacing_mul + char_h_v * abs(slant) + pad * 2.0
    x0 = max(0, int((u_start - pad) * w))
    x1 = min(w, int((u_start + total_u) * w) + 2)
    y0 = max(0, int((v_bottom - pad) * h))
    y1 = min(h, int((v_bottom + char_h_v + pad) * h) + 2)
    if x1 <= x0 or y1 <= y0:
        return

    uu = (np.arange(x0, x1, dtype=np.float32) + 0.5) / w
    vv = (np.arange(y0, y1, dtype=np.float32) + 0.5) / h
    U = uu[None, :]
    V = vv[:, None]
    min_d2 = np.full((y1 - y0, x1 - x0), 1e9, dtype=np.float32)

    cur_u = u_start
    for ch in text:
        strokes = VECTOR_GLYPHS.get(ch.upper(), [])
        for ax, ay, bx, by in strokes:
            p0x = cur_u + ax * char_w_u + ay * char_h_v * slant
            p0y = v_bottom + ay * char_h_v
            p1x = cur_u + bx * char_w_u + by * char_h_v * slant
            p1y = v_bottom + by * char_h_v
            dx = p1x - p0x
            dy = p1y - p0y
            len2 = dx * dx + dy * dy + 1e-12
            t = np.clip(((U - p0x) * dx + (V - p0y) * dy) / len2, 0.0, 1.0)
            qx = p0x + t * dx
            qy = p0y + t * dy
            d2 = (U - qx) ** 2 + (V - qy) ** 2
            min_d2 = np.minimum(min_d2, d2)
        cur_u += char_w_u * (0.55 if ch == " " else spacing_mul)

    dist = np.sqrt(min_d2)
    aa = 1.25 / max(w, h)
    cov = 1.0 - smoothstep(stroke_r - aa, stroke_r + aa, dist)
    mask[y0:y1, x0:x1] = np.maximum(mask[y0:y1, x0:x1], cov)


def generate_all_textures() -> None:
    print("[TEX] Generating 4K/2K 2024 Cirrus SR22T G7 Xi Carbon PBR texture sets...")
    os.makedirs(OUT_ASSETS_DIR, exist_ok=True)

    # -------------------------------------------------------------------------
    # 1. Cirrus SR22T G7 Xi Carbon Livery Atlas (4096x4096 Color & Normal, 2048x2048 ARM)
    #    Non-mirrored UV layout so N227SR, CIRRUS & SR22T G7 read left-to-right on BOTH sides:
    #      Zone 1 (V in [0.675, 0.985]): Port Fuselage + Left Vertical Tail (u: nose->tail)
    #      Zone 2 (V in [0.340, 0.650]): Starboard Fuselage + Right Vertical Tail (u: tail->nose)
    #      Zone 3 (V in [0.008, 0.320]): Wings, Karman Fairing, Spectra Wingtips, H-Tail
    # -------------------------------------------------------------------------
    sz = 4096
    u = np.linspace(0.0, 1.0, sz, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, sz, dtype=np.float32)[:, None]

    micro_lo = tileable_fbm(1024, 701, octaves=4, base_freq=24)
    flake_lo = tileable_fbm(1024, 702, octaves=3, base_freq=112)
    grit_lo = tileable_fbm(1024, 709, octaves=4, base_freq=180)
    micro = np.repeat(np.repeat(micro_lo, 4, axis=0), 4, axis=1)
    flake = np.repeat(np.repeat(flake_lo, 4, axis=0), 4, axis=1)
    grit = np.repeat(np.repeat(grit_lo, 4, axis=0), 4, axis=1)

    pearl_white = np.array([242.0, 245.0, 249.0], dtype=np.float32)
    obsidian_slate = np.array([19.0, 26.0, 38.0], dtype=np.float32)
    carbon_anthracite = np.array([36.0, 42.0, 52.0], dtype=np.float32)
    matte_antiglare = np.array([24.0, 27.0, 33.0], dtype=np.float32)
    burnt_copper = np.array([222.0, 74.0, 26.0], dtype=np.float32)
    titanium_silver = np.array([198.0, 206.0, 216.0], dtype=np.float32)
    reg_charcoal = np.array([24.0, 30.0, 40.0], dtype=np.float32)

    col = np.broadcast_to(pearl_white, (sz, sz, 3)).copy()
    ao = np.ones((sz, sz), dtype=np.float32)
    rough = np.full((sz, sz), 0.135, dtype=np.float32) + (micro - 0.5) * 0.022
    metal = np.full((sz, sz), 0.06, dtype=np.float32)
    height = np.full((sz, sz), 0.5, dtype=np.float32) + (micro - 0.5) * 0.010

    seam = np.zeros((sz, sz), dtype=np.float32)
    fasteners = np.zeros((sz, sz), dtype=np.float32)
    louvers = np.zeros((sz, sz), dtype=np.float32)
    rivets = np.zeros((sz, sz), dtype=np.float32)
    text_dark = np.zeros((sz, sz), dtype=np.float32)
    text_silver = np.zeros((sz, sz), dtype=np.float32)
    text_copper = np.zeros((sz, sz), dtype=np.float32)

    for zone_name, v0_z, v1_z, flip_u in [
        ("port", 0.675, 0.985, False),
        ("stbd", 0.340, 0.650, True),
    ]:
        in_z = ((v >= v0_z - 0.008) & (v <= v1_z + 0.008)).astype(np.float32)
        ul = (1.0 - u) if flip_u else u
        vl = (v - v0_z) / (v1_z - v0_z)

        # 2024 Cirrus SR22T G7 Xi Carbon sweeping lower obsidian-slate + geometric apex wedge + tail sweep
        slate_curve = (
            0.225
            + 0.014 * smoothstep(0.03, 0.18, ul)
            - 0.016 * smoothstep(0.20, 0.48, ul)
            + 0.110 * smoothstep(0.48, 0.74, ul)
            + 0.620 * (smoothstep(0.71, 0.93, ul) ** 1.22)
        )
        slate_mask = (1.0 - smoothstep(slate_curve - 0.0024, slate_curve + 0.0024, vl)) * in_z

        # Authentic G7 geometric forward-pointing apex accent spear (seen on real N20GH & N410AS G7 GTS!)
        wedge_top = slate_curve + 0.048 * smoothstep(0.44, 0.79, ul) * (1.0 - 0.22 * smoothstep(0.86, 0.98, ul))
        wedge_mask = (
            smoothstep(slate_curve - 0.0018, slate_curve + 0.0018, vl)
            * (1.0 - smoothstep(wedge_top - 0.0024, wedge_top + 0.0024, vl))
            * smoothstep(0.42, 0.51, ul)
            * in_z
        )

        # Vibrant burnt-copper / apex-crimson metallic speed ribbon
        cop_c = slate_curve + 0.024 + 0.034 * smoothstep(0.50, 0.92, ul)
        cop_hw = 0.0125 + 0.0095 * smoothstep(0.42, 0.82, ul) * (1.0 - 0.35 * smoothstep(0.88, 0.98, ul))
        cop_mask = (
            (1.0 - smoothstep(cop_hw * 0.72, cop_hw * 1.05, np.abs(vl - cop_c)))
            * smoothstep(0.016, 0.055, ul)
            * in_z
        )

        # Razor-sharp brushed titanium accent pinstripe along obsidian border
        pin_c = slate_curve + 0.0068
        pin_mask = (
            (1.0 - smoothstep(0.0016, 0.0030, np.abs(vl - pin_c)))
            * smoothstep(0.016, 0.055, ul)
            * in_z
        )

        # Satin-matte anti-glare upper cowling crown panel ahead of windshield (ul 0.03..0.175, vl > 0.385)
        ag_border = 0.392 - 0.018 * smoothstep(0.03, 0.175, ul)
        antiglare_mask = (
            smoothstep(ag_border - 0.0025, ag_border + 0.0025, vl)
            * smoothstep(0.024, 0.038, ul)
            * (1.0 - smoothstep(0.170, 0.178, ul))
            * in_z
        )

        col = col * (1.0 - slate_mask[..., None]) + (obsidian_slate + (flake[..., None] - 0.5) * 9.0) * slate_mask[..., None]
        col = col * (1.0 - wedge_mask[..., None]) + (carbon_anthracite + (flake[..., None] - 0.5) * 8.0) * wedge_mask[..., None]
        col = col * (1.0 - cop_mask[..., None]) + (burnt_copper + (flake[..., None] - 0.5) * 13.0) * cop_mask[..., None]
        col = col * (1.0 - pin_mask[..., None]) + titanium_silver * pin_mask[..., None]
        col = col * (1.0 - antiglare_mask[..., None]) + matte_antiglare * antiglare_mask[..., None]

        rough = rough * (1.0 - slate_mask) + 0.20 * slate_mask
        metal = metal * (1.0 - slate_mask) + 0.52 * slate_mask
        rough = rough * (1.0 - wedge_mask) + 0.24 * wedge_mask
        metal = metal * (1.0 - wedge_mask) + 0.42 * wedge_mask
        rough = rough * (1.0 - cop_mask) + 0.17 * cop_mask
        metal = metal * (1.0 - cop_mask) + 0.74 * cop_mask
        metal = np.maximum(metal, pin_mask * 0.86)
        rough = rough * (1.0 - antiglare_mask) + 0.62 * antiglare_mask
        metal = metal * (1.0 - antiglare_mask) + 0.04 * antiglare_mask

        # Subtle realistic turbo exhaust soot plume under lower forward belly
        soot = (
            np.exp(-((ul - 0.160) / 0.052) ** 2)
            * np.exp(-((vl - 0.055) / 0.034) ** 2)
            * (ul > 0.12)
            * in_z
            * (0.48 + 0.52 * micro)
        )
        col = col * (1.0 - soot[..., None] * 0.28)
        rough = np.clip(rough + soot * 0.26, 0.11, 0.92)

        # Crisp 4K aerospace panel lines: firewall (ul=0.174), horizontal cowling split (vl=0.238 — cleanly below CIRRUS!)
        seam = np.maximum(seam, (1.0 - smoothstep(0.0005, 0.0011, np.abs(ul - 0.174))) * (vl < 0.42) * in_z * 0.82)
        seam = np.maximum(seam, (1.0 - smoothstep(0.0007, 0.0015, np.abs(vl - 0.238))) * (ul > 0.016) * (ul < 0.174) * in_z * 0.76)

        # Upper cowling oil filler access door + push-latch dimple
        oil_l = (1.0 - smoothstep(0.0005, 0.0010, np.abs(ul - 0.105))) * (vl > 0.315) * (vl < 0.362)
        oil_r = (1.0 - smoothstep(0.0005, 0.0010, np.abs(ul - 0.138))) * (vl > 0.315) * (vl < 0.362)
        oil_t = (1.0 - smoothstep(0.0007, 0.0015, np.abs(vl - 0.362))) * (ul > 0.105) * (ul < 0.138)
        oil_b = (1.0 - smoothstep(0.0007, 0.0015, np.abs(vl - 0.315))) * (ul > 0.105) * (ul < 0.138)
        seam = np.maximum(seam, np.maximum(np.maximum(oil_l, oil_r), np.maximum(oil_t, oil_b)) * in_z * 0.68)

        # Recessed aft-cowling cooling gill louvers (5 crisp slanted slots on lower cowling cheek!)
        for k_lv in range(5):
            u_lv = 0.125 + k_lv * 0.0074
            lv_slot = (
                (1.0 - smoothstep(0.0012, 0.0024, np.abs((ul - u_lv) + (vl - 0.145) * 0.14)))
                * (vl > 0.118) * (vl < 0.172) * in_z
            )
            louvers = np.maximum(louvers, lv_slot * 0.85)

        # Gull-wing cabin door perimeter seam
        dl = (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.274))) * (vl > 0.165) * (vl < 0.585)
        dr = (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.402))) * (vl > 0.165) * (vl < 0.600)
        db = (1.0 - smoothstep(0.0008, 0.0018, np.abs(vl - 0.165))) * (ul > 0.274) * (ul < 0.402)
        seam = np.maximum(seam, np.maximum(dl, np.maximum(dr, db)) * in_z * 0.82)

        # Port-side baggage compartment door + circular key lock dimple + GPU access hatch
        if zone_name == "port":
            bl = (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.486))) * (vl > 0.185) * (vl < 0.375)
            br = (1.0 - smoothstep(0.0006, 0.0012, np.abs(ul - 0.556))) * (vl > 0.185) * (vl < 0.375)
            bt = (1.0 - smoothstep(0.0008, 0.0017, np.abs(vl - 0.375))) * (ul > 0.486) * (ul < 0.556)
            bb = (1.0 - smoothstep(0.0008, 0.0017, np.abs(vl - 0.185))) * (ul > 0.486) * (ul < 0.556)
            seam = np.maximum(seam, np.maximum(np.maximum(bl, br), np.maximum(bt, bb)) * in_z * 0.76)

        # CAPS parachute composite egress cover seam on upper aft turtledeck
        caps_s = (
            (1.0 - smoothstep(0.0006, 0.0013, np.abs(ul - 0.545))) * (vl > 0.48) * (vl < 0.58)
            + (1.0 - smoothstep(0.0006, 0.0013, np.abs(ul - 0.600))) * (vl > 0.48) * (vl < 0.58)
            + (1.0 - smoothstep(0.0008, 0.0016, np.abs(vl - 0.48))) * (ul > 0.545) * (ul < 0.600)
        )
        seam = np.maximum(seam, np.clip(caps_s, 0.0, 1.0) * in_z * 0.55)

        for u_st in (0.655, 0.765, 0.855):
            seam = np.maximum(seam, (1.0 - smoothstep(0.0005, 0.0011, np.abs(ul - u_st))) * (vl < 0.50) * in_z * 0.34)

        # Flush Dzus / Camloc fasteners along firewall & cowling split + fine tailcone rivet dots
        fy = np.mod(vl * 56.0, 1.0)
        fx = np.mod(ul * 72.0, 1.0)
        f_fw = (
            (1.0 - smoothstep(0.0008, 0.0017, np.abs(ul - 0.170)))
            * (1.0 - smoothstep(0.15, 0.28, np.abs(fy - 0.5)))
            * (vl > 0.08) * (vl < 0.39) * in_z * 0.64
        )
        f_cw = (
            (1.0 - smoothstep(0.0014, 0.0028, np.abs(vl - 0.245)))
            * (1.0 - smoothstep(0.15, 0.28, np.abs(fx - 0.5)))
            * (ul > 0.025) * (ul < 0.168) * in_z * 0.58
        )
        fasteners = np.maximum(fasteners, np.maximum(f_fw, f_cw))

        # Static port metallic ring & center orifice
        sp_d = np.sqrt(((ul - 0.625) * 2.4) ** 2 + ((vl - 0.280) * 1.0) ** 2)
        seam = np.maximum(seam, (1.0 - smoothstep(0.0018, 0.0034, np.abs(sp_d - 0.0080))) * in_z * 0.78)

        # --- CRISP RIGHT-READING SDF TYPOGRAPHY ---
        # 1. Registration `N227SR` on aft pearl-white flank
        reg_v = v0_z + 0.355 * (v1_z - v0_z)
        reg_h = 0.046 * (v1_z - v0_z)
        reg_u = 0.568 if not flip_u else (1.0 - 0.674)
        stamp_sdf_text(text_dark, "N227SR", reg_u, reg_v, char_w_u=0.0126, char_h_v=reg_h, stroke_r=0.00130, spacing_mul=1.22, slant=0.17)

        # 2. `CIRRUS` cleanly ABOVE the cowling split seam & copper stripe on pearl-white upper cheek
        c_v = v0_z + 0.296 * (v1_z - v0_z)
        c_h = 0.028 * (v1_z - v0_z)
        c_u = 0.044 if not flip_u else (1.0 - 0.152)
        stamp_sdf_text(text_dark, "CIRRUS", c_u, c_v, char_w_u=0.0114, char_h_v=c_h, stroke_r=0.00090, spacing_mul=1.38, slant=0.14)

        # 3. `SR22T G7` in brushed titanium-silver inside the metallic obsidian lower cowling band
        s_v = v0_z + 0.164 * (v1_z - v0_z)
        s_h = 0.022 * (v1_z - v0_z)
        s_u = 0.046 if not flip_u else (1.0 - 0.136)
        stamp_sdf_text(text_silver, "SR22T G7", s_u, s_v, char_w_u=0.0082, char_h_v=s_h, stroke_r=0.00072, spacing_mul=1.26, slant=0.15)

        # 4. `G7` emblem inside the dark metallic obsidian vertical stabilizer
        g_v = v0_z + 0.725 * (v1_z - v0_z)
        g_h = 0.072 * (v1_z - v0_z)
        g_u = 0.876 if not flip_u else (1.0 - 0.926)
        stamp_sdf_text(text_silver, "G7", g_u, g_v, char_w_u=0.0165, char_h_v=g_h, stroke_r=0.00160, spacing_mul=1.22, slant=0.18)

        # 5. `CAPS` warning stencil near aft turtledeck rocket egress hatch
        cp_v = v0_z + 0.455 * (v1_z - v0_z)
        cp_h = 0.016 * (v1_z - v0_z)
        cp_u = 0.556 if not flip_u else (1.0 - 0.592)
        stamp_sdf_text(text_copper, "CAPS", cp_u, cp_v, char_w_u=0.0058, char_h_v=cp_h, stroke_r=0.00050, spacing_mul=1.28, slant=0.08)

    col = col * (1.0 - text_dark[..., None]) + reg_charcoal * text_dark[..., None]
    col = col * (1.0 - text_silver[..., None]) + titanium_silver * text_silver[..., None]
    col = col * (1.0 - text_copper[..., None]) + burnt_copper * text_copper[..., None]
    metal = np.maximum(metal, text_silver * 0.84)
    metal = np.maximum(metal, text_copper * 0.68)

    # -------------------------------------------------------------------------
    # Zone 3 (V in [0.00, 0.33]): WINGS, SPECTRA WINGTIPS, H-TAIL
    # -------------------------------------------------------------------------
    in_wing = (v < 0.33).astype(np.float32)
    u_clip = np.clip(u, 0.0, 1.0)
    wt_diag = u_clip - (v - 0.14) * 0.44
    wt_slate = smoothstep(0.845, 0.851, wt_diag) * in_wing
    wt_copper = (1.0 - smoothstep(0.0085, 0.0135, np.abs(wt_diag - 0.822))) * in_wing
    wt_silver = (1.0 - smoothstep(0.0020, 0.0038, np.abs(wt_diag - 0.840))) * in_wing

    # High-grit dark anti-skid Wing-Walk pad strictly on inboard flat wing root (outboard of Karman fillet!)
    wingwalk = (
        smoothstep(0.156, 0.161, u) * (1.0 - smoothstep(0.246, 0.251, u))
        * smoothstep(0.142, 0.148, v) * (1.0 - smoothstep(0.266, 0.272, v))
        * in_wing
    )
    ww_border = np.clip(
        (
            (1.0 - smoothstep(0.0009, 0.0018, np.abs(u - 0.158))) * (v > 0.145) * (v < 0.269)
            + (1.0 - smoothstep(0.0009, 0.0018, np.abs(u - 0.249))) * (v > 0.145) * (v < 0.269)
            + (1.0 - smoothstep(0.0009, 0.0018, np.abs(v - 0.145))) * (u > 0.158) * (u < 0.249)
            + (1.0 - smoothstep(0.0009, 0.0018, np.abs(v - 0.269))) * (u > 0.158) * (u < 0.249)
        )
        * in_wing,
        0.0,
        1.0,
    )

    # Flush chrome fuel filler cap + crimson 100LL AVGAS placard ring at u=0.35, v=0.105
    fuel_d = np.sqrt(((u - 0.35) * 1.0) ** 2 + ((v - 0.105) * 1.5) ** 2)
    fuel_cap = (1.0 - smoothstep(0.010, 0.012, fuel_d)) * in_wing
    fuel_ring = (1.0 - smoothstep(0.0014, 0.0026, np.abs(fuel_d - 0.013))) * in_wing
    fuel_red = (1.0 - smoothstep(0.0016, 0.0030, np.abs(fuel_d - 0.0175))) * in_wing

    nostep_mask = np.zeros((sz, sz), dtype=np.float32)
    stamp_sdf_text(nostep_mask, "NO STEP", 0.262, 0.238, char_w_u=0.0078, char_h_v=0.0105, stroke_r=0.00065, spacing_mul=1.28, slant=0.0)
    stamp_sdf_text(nostep_mask, "100LL", 0.334, 0.072, char_w_u=0.0056, char_h_v=0.0078, stroke_r=0.00050, spacing_mul=1.25, slant=0.0)
    nostep_mask *= in_wing

    col = col * (1.0 - wt_slate[..., None]) + (obsidian_slate + (flake[..., None] - 0.5) * 9.0) * wt_slate[..., None]
    col = col * (1.0 - wt_copper[..., None]) + (burnt_copper + (flake[..., None] - 0.5) * 12.0) * wt_copper[..., None]
    col = col * (1.0 - wt_silver[..., None]) + titanium_silver * wt_silver[..., None]
    col = col * (1.0 - wingwalk[..., None]) + (np.array([26.0, 29.0, 34.0]) + (grit[..., None] - 0.5) * 22.0) * wingwalk[..., None]
    col = col * (1.0 - ww_border[..., None]) + np.array([214.0, 218.0, 224.0]) * ww_border[..., None]
    col = col * (1.0 - fuel_cap[..., None]) + np.array([196.0, 202.0, 210.0]) * fuel_cap[..., None]
    col = col * (1.0 - fuel_red[..., None]) + burnt_copper * fuel_red[..., None]
    col = col * (1.0 - nostep_mask[..., None]) + burnt_copper * nostep_mask[..., None]

    rough = rough * (1.0 - wt_slate) + 0.20 * wt_slate
    metal = metal * (1.0 - wt_slate) + 0.48 * wt_slate
    rough = rough * (1.0 - wt_copper) + 0.17 * wt_copper
    metal = metal * (1.0 - wt_copper) + 0.74 * wt_copper
    metal = np.maximum(metal, wt_silver * 0.84)
    rough = rough * (1.0 - wingwalk) + 0.93 * wingwalk
    metal = metal * (1.0 - wingwalk) + 0.02 * wingwalk
    rough = rough * (1.0 - fuel_cap) + 0.14 * fuel_cap
    metal = metal * (1.0 - fuel_cap) + 0.92 * fuel_cap

    # Wing rib lines, spar seams, oval under-wing inspection plates & flush spar rivet rows
    for u_rib in (0.26, 0.40, 0.54, 0.68, 0.82):
        seam = np.maximum(seam, (1.0 - smoothstep(0.00045, 0.0010, np.abs(u - u_rib))) * in_wing * 0.36)
        rv_v = np.mod(v * 210.0, 1.0)
        rivets = np.maximum(
            rivets,
            (1.0 - smoothstep(0.0008, 0.0016, np.abs(u - (u_rib + 0.0022))))
            * (1.0 - smoothstep(0.16, 0.30, np.abs(rv_v - 0.5)))
            * in_wing * 0.34,
        )
    for v_sp in (0.112, 0.218):
        seam = np.maximum(seam, (1.0 - smoothstep(0.0005, 0.0011, np.abs(v - v_sp))) * in_wing * 0.38)
        rv_u = np.mod(u * 260.0, 1.0)
        rivets = np.maximum(
            rivets,
            (1.0 - smoothstep(0.0008, 0.0016, np.abs(v - (v_sp + 0.0022))))
            * (1.0 - smoothstep(0.16, 0.30, np.abs(rv_u - 0.5)))
            * in_wing * 0.32,
        )
    # Recessed oval wing inspection hatches
    for u_hc in (0.31, 0.47, 0.61, 0.75):
        hd = np.sqrt(((u - u_hc) * 1.2) ** 2 + ((v - 0.168) * 1.9) ** 2)
        seam = np.maximum(seam, (1.0 - smoothstep(0.0012, 0.0024, np.abs(hd - 0.016))) * in_wing * 0.48)
    seam = np.maximum(seam, fuel_ring * 0.82)

    col = np.clip(
        col - seam[..., None] * 30.0 - fasteners[..., None] * 20.0 - louvers[..., None] * 48.0 - rivets[..., None] * 12.0,
        12.0,
        250.0,
    )
    ao = np.clip(ao - seam * 0.28 - fasteners * 0.20 - louvers * 0.42 - rivets * 0.12, 0.38, 1.0)
    height = np.clip(
        height
        - seam * 0.32
        - fasteners * 0.24
        - louvers * 0.45
        - rivets * 0.16
        + wingwalk * (grit - 0.5) * 0.34,
        0.0,
        1.0,
    )

    save_webp(col.astype(np.uint8), os.path.join(OUT_ASSETS_DIR, "fuselage_color.webp"), quality=91)
    # Full 4096x4096 crisp normal map for razor-sharp close-up rivets, fasteners & panel lines!
    save_webp(height_to_normal_u8(height, strength=2.8), os.path.join(OUT_ASSETS_DIR, "fuselage_normal.webp"), quality=88)
    save_webp(
        pack_arm_u8(downsample_2x(ao), downsample_2x(rough), downsample_2x(metal)),
        os.path.join(OUT_ASSETS_DIR, "fuselage_arm.webp"),
        quality=88,
    )

    # -------------------------------------------------------------------------
    # 2. Luxury 2024 Cirrus G7 Xi Cockpit PBR Atlas (4096x4096 Color & Normal, 2048x2048 ARM)
    #      BL (U 0..0.5, V 0..0.5): Saddle-Cognac Diamond-Quilted Perforated Nappa Leather
    #      BR (U 0.5..1, V 0..0.5): Charcoal-Obsidian Full-Grain Nappa Leather
    #                               + V in [0.440..0.484] Double Burnt-Copper French-Seam Stitch Strip!
    #      TL (U 0..0.5, V 0.5..1): Satin Clearcoated 3K 2x2 Twill Carbon Fiber Weave (true 4mm tow!)
    #      TR (U 0.5..1, V 0.5..1): Bead-Blasted & Brushed Dark-Gunmetal Anodized Aluminum
    # -------------------------------------------------------------------------
    csz = 4096
    cu = np.linspace(0.0, 1.0, csz, dtype=np.float32)[None, :]
    cv = np.linspace(0.0, 1.0, csz, dtype=np.float32)[:, None]

    pebble_lo1 = tileable_fbm(1024, 901, octaves=4, base_freq=72)
    pebble_lo2 = tileable_fbm(1024, 902, octaves=3, base_freq=180)
    # Tile 3x3 across 4096 so fine Nappa leather grain is razor-sharp across 1.35 m linear spans!
    idx_tile = (np.arange(csz) * 3 // csz) % 1024
    tile_idx = np.arange(csz, dtype=np.int32) % 1024
    pebble_a = pebble_lo1[np.ix_(tile_idx, tile_idx)]
    pebble_b = pebble_lo2[np.ix_(tile_idx, tile_idx)]
    del idx_tile
    pebble = 0.58 * pebble_a + 0.42 * pebble_b

    q_bl = ((cu < 0.5) & (cv < 0.5)).astype(np.float32)
    q_br = ((cu >= 0.5) & (cv < 0.5)).astype(np.float32)
    q_tl = ((cu < 0.5) & (cv >= 0.5)).astype(np.float32)
    q_tr = ((cu >= 0.5) & (cv >= 0.5)).astype(np.float32)

    # BL: Rich Saddle-Cognac Diamond-Quilted Perforated Nappa Leather (26 diamonds across 0.5 UV = ~4.8 cm real scale!)
    dq_x = (cu * 26.0 + cv * 26.0) % 1.0
    dq_y = (cu * 26.0 - cv * 26.0) % 1.0
    d_min = np.minimum(np.minimum(dq_x, 1.0 - dq_x), np.minimum(dq_y, 1.0 - dq_y))
    quilt_groove = 1.0 - smoothstep(0.015, 0.054, d_min)
    quilt_puff = np.sin(dq_x * math.pi) * np.sin(dq_y * math.pi)
    stitch_dash = (1.0 - smoothstep(0.008, 0.018, d_min)) * (
        np.sin(((cu + cv) * 260.0) * math.pi) > 0.12
    ).astype(np.float32)
    pf_u = (cu * 240.0) % 1.0 - 0.5
    pf_v = (cv * 240.0) % 1.0 - 0.5
    perf = (1.0 - smoothstep(0.13, 0.23, np.sqrt(pf_u * pf_u + pf_v * pf_v))) * (1.0 - quilt_groove)
    tan_base = np.array([176.0, 116.0, 72.0], dtype=np.float32)
    tan_col = tan_base * (0.86 + 0.20 * quilt_puff[..., None] + (pebble[..., None] - 0.5) * 0.14)
    tan_col = tan_col * (1.0 - quilt_groove[..., None] * 0.44 - perf[..., None] * 0.48)
    tan_col = tan_col * (1.0 - stitch_dash[..., None]) + np.array([232.0, 198.0, 158.0]) * stitch_dash[..., None]
    tan_h = 0.52 + quilt_puff * 0.24 - quilt_groove * 0.30 - perf * 0.16 + (pebble - 0.5) * 0.07
    tan_ao = np.clip(0.84 + quilt_puff * 0.16 - quilt_groove * 0.34 - perf * 0.22, 0.40, 1.0)
    tan_rough = np.clip(0.50 + (pebble - 0.5) * 0.11 + quilt_groove * 0.18, 0.35, 0.82)

    # BR: Calibrated Charcoal-Obsidian Nappa Leather + Double Burnt-Copper French-Seam Band at V in [0.440..0.484]
    obs_col = np.array([46.0, 50.0, 58.0], dtype=np.float32) + (pebble[..., None] - 0.5) * 13.0
    obs_h = 0.50 + (pebble - 0.5) * 0.14
    obs_ao = np.clip(0.91 + (pebble - 0.5) * 0.11, 0.68, 1.0)
    obs_rough = np.clip(0.50 + (pebble - 0.5) * 0.11, 0.38, 0.72)

    fs_crease = (1.0 - smoothstep(0.0016, 0.0040, np.abs(cv - 0.462))) * q_br
    fs_dash = (np.sin(cu * 560.0 * math.pi) > 0.05).astype(np.float32)
    fs_row1 = (1.0 - smoothstep(0.0011, 0.0024, np.abs(cv - 0.454))) * fs_dash * q_br
    fs_row2 = (1.0 - smoothstep(0.0011, 0.0024, np.abs(cv - 0.470))) * fs_dash * q_br
    fs_thread = np.clip(fs_row1 + fs_row2, 0.0, 1.0)
    thread_col = np.array([208.0, 108.0, 54.0], dtype=np.float32)
    obs_col = obs_col * (1.0 - fs_crease[..., None] * 0.52)
    obs_col = obs_col * (1.0 - fs_thread[..., None]) + thread_col * fs_thread[..., None]
    obs_h = obs_h - fs_crease * 0.30 + fs_thread * 0.25
    obs_ao = np.clip(obs_ao - fs_crease * 0.34, 0.45, 1.0)
    obs_rough = obs_rough * (1.0 - fs_thread) + 0.34 * fs_thread

    # TL: True-Scale Fine 3K 2x2 Twill Aerospace Carbon Fiber Weave (~310 tows across 0.5 UV = exact 4 mm tow!)
    tw_x = cu * 620.0
    tw_y = cv * 620.0
    ix = np.floor(tw_x).astype(np.int32)
    iy = np.floor(tw_y).astype(np.int32)
    fx = tw_x - ix
    fy = tw_y - iy
    warp_over = (((ix + iy) % 4) < 2).astype(np.float32)
    fiber_u = np.sin(fx * math.pi)
    fiber_v = np.sin(fy * math.pi)
    weave_h = 0.40 + 0.22 * (
        warp_over * fiber_u * (0.72 + 0.28 * fiber_v)
        + (1.0 - warp_over) * 0.86 * fiber_v * (0.72 + 0.28 * fiber_u)
    )
    cf_lum = 27.0 + warp_over * 29.0 * (fiber_u ** 1.2) + (1.0 - warp_over) * 14.0 * (fiber_v ** 1.2)
    cf_col = np.stack([cf_lum * 0.95, cf_lum * 1.00, cf_lum * 1.09], axis=-1)
    cf_ao = 0.77 + 0.23 * weave_h
    cf_rough = 0.24 + (1.0 - weave_h) * 0.15
    cf_metal = 0.24 + warp_over * 0.10

    # TR: Fine Bead-Blasted & Brushed Dark-Gunmetal Anodized Avionics Aluminum
    brush_lo = tileable_fbm(1024, 903, octaves=2, base_freq=160)
    brush_h = np.mean(brush_lo.reshape(1024, 64, 16), axis=2)
    brush_1k = np.repeat(brush_h, 16, axis=1)
    brush_streak = brush_1k[np.ix_(tile_idx, tile_idx)]
    tr_col = np.array([54.0, 60.0, 71.0], dtype=np.float32) + (brush_streak[..., None] - 0.5) * 13.0
    tr_h = 0.50 + (brush_streak - 0.5) * 0.09

    c_col = q_bl[..., None] * tan_col + q_br[..., None] * obs_col + q_tl[..., None] * cf_col + q_tr[..., None] * tr_col
    c_h = q_bl * tan_h + q_br * obs_h + q_tl * weave_h + q_tr * tr_h
    c_ao = q_bl * tan_ao + q_br * obs_ao + q_tl * cf_ao + q_tr * 0.95
    c_rough = q_bl * tan_rough + q_br * obs_rough + q_tl * cf_rough + q_tr * 0.28
    c_metal = q_bl * 0.02 + q_br * 0.03 + q_tl * cf_metal + q_tr * 0.82

    save_webp(
        np.clip(downsample_2x(c_col), 0, 255).astype(np.uint8),
        os.path.join(OUT_ASSETS_DIR, "cockpit_color.webp"),
        quality=86,
    )
    save_webp(
        height_to_normal_u8(downsample_2x(c_h), strength=2.6),
        os.path.join(OUT_ASSETS_DIR, "cockpit_normal.webp"),
        quality=80,
    )
    save_webp(
        pack_arm_u8(downsample_2x(c_ao), downsample_2x(c_rough), downsample_2x(c_metal)),
        os.path.join(OUT_ASSETS_DIR, "cockpit_arm.webp"),
        quality=88,
    )

    # -------------------------------------------------------------------------
    # 3. 1024x1024 Gossamer Hartzell 3-Blade Scimitar Radial Prop Blur Disk (RGBA)
    # -------------------------------------------------------------------------
    sz_p = 1024
    px = np.linspace(-1.0, 1.0, sz_p, dtype=np.float32)[None, :]
    py = np.linspace(-1.0, 1.0, sz_p, dtype=np.float32)[:, None]
    rad = np.sqrt(px * px + py * py)
    ang = np.arctan2(py, px)

    sweep_phase = rad * 0.46 - (rad ** 2) * 0.26
    streak3 = (0.5 + 0.5 * np.cos(3.0 * (ang + sweep_phase))) ** 2.8
    streak6 = (0.5 + 0.5 * np.cos(6.0 * (ang - rad * 0.15))) ** 2.2
    inner_fade = smoothstep(0.20, 0.30, rad)
    outer_fade = 1.0 - smoothstep(0.94, 1.00, rad)
    radial_env = inner_fade * outer_fade

    mid_glint = np.exp(-((rad - 0.54) / 0.19) ** 2) * streak3 * 0.18
    tip_band1 = smoothstep(0.875, 0.888, rad) * (1.0 - smoothstep(0.902, 0.916, rad))
    tip_band2 = smoothstep(0.938, 0.952, rad) * (1.0 - smoothstep(0.972, 0.992, rad))
    tip_silver = np.clip((tip_band1 * 0.72 + tip_band2) * (0.48 + 0.52 * streak3), 0.0, 1.0)

    base_a = radial_env * (0.048 + 0.185 * streak3 + 0.045 * streak6) * (1.0 - 0.28 * rad)
    alpha = np.clip(base_a + tip_silver * 0.14, 0.0, 0.34)

    p_r = (32.0 + mid_glint * 195.0) * (1.0 - tip_silver) + 236.0 * tip_silver
    p_g = (36.0 + mid_glint * 204.0) * (1.0 - tip_silver) + 240.0 * tip_silver
    p_b = (42.0 + mid_glint * 218.0) * (1.0 - tip_silver) + 248.0 * tip_silver

    prop_rgba = np.stack([
        np.clip(p_r, 0, 255),
        np.clip(p_g, 0, 255),
        np.clip(p_b, 0, 255),
        np.clip(alpha * 255.0, 0, 255),
    ], axis=-1).astype(np.uint8)
    save_webp(prop_rgba, os.path.join(OUT_ASSETS_DIR, "prop_blur.webp"), quality=90, exact=True)


# =============================================================================
# PART B — SHARED BMESH / SUBD / MATERIAL / UV / AO UTILITIES
# =============================================================================
def create_pbr_mat(
    name: str,
    base_color=(0.8, 0.8, 0.8, 1.0),
    roughness=0.5,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    alpha=1.0,
    transmission=0.0,
    ior=1.48,
    coat=0.0,
    coat_roughness=0.06,
    double_sided=False,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if "Transmission Weight" in bsdf.inputs and transmission > 0:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = ior
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Coat Roughness" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.999 or transmission > 0:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    mat.use_backface_culling = not double_sided
    return mat


def attach_texture_nodes(
    mat: bpy.types.Material,
    color_path: str,
    normal_path: str | None = None,
    arm_path: str | None = None,
    is_rgba_alpha: bool = False,
    normal_strength: float = 0.72,
) -> None:
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    img_col = bpy.data.images.load(color_path, check_existing=True)
    img_col.colorspace_settings.name = "sRGB"
    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.image = img_col
    nt.links.new(tex_coord.outputs["UV"], tex_col.inputs["Vector"])
    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])
    if is_rgba_alpha and "Alpha" in bsdf.inputs:
        nt.links.new(tex_col.outputs["Alpha"], bsdf.inputs["Alpha"])

    if arm_path and os.path.exists(arm_path):
        img_arm = bpy.data.images.load(arm_path, check_existing=True)
        img_arm.colorspace_settings.name = "Non-Color"
        tex_arm = nt.nodes.new("ShaderNodeTexImage")
        tex_arm.image = img_arm
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex_coord.outputs["UV"], tex_arm.inputs["Vector"])
        nt.links.new(tex_arm.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    if normal_path and os.path.exists(normal_path):
        img_n = bpy.data.images.load(normal_path, check_existing=True)
        img_n.colorspace_settings.name = "Non-Color"
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = img_n
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_coord.outputs["UV"], tex_n.inputs["Vector"])
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])


def set_mesh_smooth(mesh: bpy.types.Mesh, angle_deg: float = 42.0) -> None:
    n = len(mesh.polygons)
    if n:
        mesh.polygons.foreach_set("use_smooth", [True] * n)
    if hasattr(mesh, "set_sharp_from_angle") and angle_deg < 179.0:
        mesh.set_sharp_from_angle(angle=math.radians(angle_deg))


def apply_subsurf_to_bmesh(
    bm_in: bmesh.types.BMesh,
    levels: int = 2,
    boundary_smooth: str = "ALL",
    uv_smooth: str = "PRESERVE_BOUNDARIES",
) -> bmesh.types.BMesh:
    """Apply Blender Catmull-Clark Subdivision Surface modifier cleanly to a BMesh."""
    if levels <= 0:
        return bm_in
    tmp_mesh = bpy.data.meshes.new("_SubdTmpMesh")
    bm_in.to_mesh(tmp_mesh)
    bm_in.free()
    tmp_ob = bpy.data.objects.new("_SubdTmpObj", tmp_mesh)
    bpy.context.scene.collection.objects.link(tmp_ob)

    mod = tmp_ob.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.subdivision_type = "CATMULL_CLARK"
    mod.levels = levels
    mod.render_levels = levels
    if hasattr(mod, "boundary_smooth"):
        mod.boundary_smooth = boundary_smooth
    if hasattr(mod, "uv_smooth"):
        mod.uv_smooth = uv_smooth

    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_ob = tmp_ob.evaluated_get(depsgraph)
    eval_mesh = eval_ob.to_mesh()

    bm_out = bmesh.new()
    bm_out.from_mesh(eval_mesh)

    eval_ob.to_mesh_clear()
    bpy.data.objects.remove(tmp_ob, do_unlink=True)
    bpy.data.meshes.remove(tmp_mesh)
    return bm_out


def merge_bmesh(dst: bmesh.types.BMesh, src: bmesh.types.BMesh) -> None:
    tmp_mesh = bpy.data.meshes.new("_MergeTmp")
    src.to_mesh(tmp_mesh)
    src.free()
    dst.from_mesh(tmp_mesh)
    bpy.data.meshes.remove(tmp_mesh)


def bake_ao_cavity_on_object(
    ob: bpy.types.Object,
    bvh: BVHTree | None = None,
    rays: int = 14,
    max_dist: float = 0.75,
    floor: float = 0.56,
    cavity: float = 0.10,
) -> None:
    mesh = ob.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    bm.verts.index_update()

    local_bvh = bvh or BVHTree.FromBMesh(bm)
    world_mat = ob.matrix_world
    world_rot = world_mat.to_3x3().normalized()
    use_world = bvh is not None

    golden = math.pi * (3.0 - math.sqrt(5.0))
    dirs = []
    for i in range(rays):
        z = 0.18 + (i + 0.5) / rays * 0.80
        r = math.sqrt(max(0.0, 1.0 - z * z))
        dirs.append((math.cos(i * golden) * r, math.sin(i * golden) * r, z))

    ao_vals = {}
    for v in bm.verts:
        n = (world_rot @ v.normal).normalized() if use_world else v.normal.normalized()
        if n.length < 1e-6:
            n = Vector((0.0, 0.0, 1.0))
        ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        t = ref.cross(n).normalized()
        b = n.cross(t)
        co = (world_mat @ v.co) if use_world else v.co
        origin = co + n * 0.004
        occ = 0.0
        for dx, dy, dz in dirs:
            dvec = (t * dx + b * dy + n * dz).normalized()
            hit, _, _, dist = local_bvh.ray_cast(origin, dvec, max_dist)
            if hit is not None:
                occ += 1.0 - (dist / max_dist) * 0.55
        a = max(floor, 1.0 - (occ / rays) * 0.52)
        if v.link_edges:
            curv = 0.0
            for e in v.link_edges:
                dv = e.other_vert(v).co - v.co
                ln = dv.length
                if ln > 1e-6:
                    curv += (dv / ln).dot(v.normal)
            curv /= len(v.link_edges)
            a -= curv * cavity
        ao_vals[v.index] = min(1.0, max(floor, a))

    for cl in list(bm.loops.layers.float_color):
        bm.loops.layers.float_color.remove(cl)
    for cl in list(bm.loops.layers.color):
        bm.loops.layers.color.remove(cl)

    layer = bm.loops.layers.float_color.new("AO")
    for f in bm.faces:
        # Keep interior leather liner faces on Fuselage_Body softly lit (never crushed to dark floor!)
        min_f = 0.78 if (ob.name == "Fuselage_Body" and f.material_index == 3) else floor
        for lp in f.loops:
            c = max(min_f, ao_vals[lp.vert.index])
            lp[layer] = (c, c, c, 1.0)

    bm.to_mesh(mesh)
    bm.free()
    if "AO" in mesh.color_attributes:
        mesh.color_attributes.active_color = mesh.color_attributes["AO"]
        mesh.color_attributes.render_color_index = mesh.color_attributes.find("AO")


def add_box_rt(
    bm: bmesh.types.BMesh,
    cx: float,
    cy: float,
    cz: float,
    sx: float,
    sy: float,
    sz: float,
    mat_idx: int = 0,
    rot_rt: Euler | None = None,
    bevel_w: float = 0.0,
    bevel_segs: int = 2,
) -> list[bmesh.types.BMFace]:
    existing = set(bm.faces)
    m = Matrix.Translation((cx, cy, cz))
    if rot_rt is not None:
        m = m @ rot_rt.to_matrix().to_4x4()
    m = m @ Matrix.Diagonal((sx, sy, sz, 1.0))
    m_bl = C_RT_TO_BL @ m
    bmesh.ops.create_cube(bm, size=1.0, matrix=m_bl)
    new_faces = [f for f in bm.faces if f not in existing]
    if bevel_w > 0.0:
        edges = list({e for f in new_faces for e in f.edges})
        bmesh.ops.bevel(
            bm, geom=edges, offset=bevel_w, segments=bevel_segs, affect="EDGES", clamp_overlap=True
        )
    faces = [f for f in bm.faces if f not in existing and f.is_valid]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_cyl_rt(
    bm: bmesh.types.BMesh,
    p0_rt: Vector,
    p1_rt: Vector,
    r0: float,
    r1: float,
    segs: int = 18,
    mat_idx: int = 0,
    cap: bool = True,
) -> list[bmesh.types.BMFace]:
    a = rt_to_bl(p0_rt.x, p0_rt.y, p0_rt.z)
    b = rt_to_bl(p1_rt.x, p1_rt.y, p1_rt.z)
    axis = b - a
    length = axis.length
    if length < 1e-6:
        return []
    mid = (a + b) * 0.5
    q = Vector((0.0, 0.0, 1.0)).rotation_difference(axis.normalized())
    m = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    existing = set(bm.faces)
    bmesh.ops.create_cone(
        bm,
        cap_ends=cap,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=length,
        matrix=m,
    )
    faces = [f for f in bm.faces if f not in existing and f.is_valid]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_knurled_knob_rt(
    bm: bmesh.types.BMesh,
    p0_rt: Vector,
    p1_rt: Vector,
    radius: float,
    teeth: int = 20,
    flute_depth: float = 0.09,
    mat_idx: int = 2,
) -> list[bmesh.types.BMFace]:
    """Build a CNC-fluted knurled rotary encoder cylinder between p0_rt and p1_rt."""
    axis = p1_rt - p0_rt
    ln = axis.length
    if ln < 1e-6:
        return []
    n_dir = axis.normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(n_dir.y) < 0.9 else Vector((1.0, 0.0, 0.0))
    tx = ref.cross(n_dir).normalized()
    ty = n_dir.cross(tx).normalized()
    n_seg = teeth * 2
    rings = []
    for t_s, r_mul in [(0.0, 0.94), (0.12, 1.00), (0.88, 1.00), (1.0, 0.88)]:
        c = p0_rt + axis * t_s
        ring = []
        for k in range(n_seg):
            ang = 2.0 * math.pi * k / n_seg
            flute = 1.0 - (flute_depth if (k % 2 == 1 and 0.05 < t_s < 0.95) else 0.0)
            rr = radius * r_mul * flute
            ring.append(c + (tx * math.cos(ang) + ty * math.sin(ang)) * rr)
        rings.append(ring)
    return add_loft_rings(bm, rings, mat_idx=mat_idx, cap_start=True, cap_end=True)


def add_loft_rings(
    bm: bmesh.types.BMesh,
    rings_rt: list[list[Vector]],
    mat_idx: int = 0,
    cap_start: bool = True,
    cap_end: bool = True,
    uv_fn=None,
) -> list[bmesh.types.BMFace]:
    uv_layer = bm.loops.layers.uv.verify()
    bm_rings = [[bm.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in ring] for ring in rings_rt]
    n_rings = len(bm_rings)
    n_seg = len(bm_rings[0])
    created = []
    for i in range(n_rings - 1):
        r0 = bm_rings[i]
        r1 = bm_rings[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
                f.material_index = mat_idx
                created.append(f)
            except ValueError:
                pass
    if cap_start and n_seg >= 3:
        c = sum((rt_to_bl(p.x, p.y, p.z) for p in rings_rt[0]), Vector()) / n_seg
        vc = bm.verts.new(c)
        r0 = bm_rings[0]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, r0[jn], r0[j]))
                f.material_index = mat_idx
                created.append(f)
            except ValueError:
                pass
    if cap_end and n_seg >= 3:
        c = sum((rt_to_bl(p.x, p.y, p.z) for p in rings_rt[-1]), Vector()) / n_seg
        vc = bm.verts.new(c)
        r1 = bm_rings[-1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            try:
                f = bm.faces.new((vc, r1[j], r1[jn]))
                f.material_index = mat_idx
                created.append(f)
            except ValueError:
                pass
    if uv_fn is not None:
        for f in created:
            face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
            for lp in f.loops:
                p_rt = bl_to_rt(lp.vert.co)
                lp[uv_layer].uv = uv_fn(p_rt, face_cx)
    return created


def assign_cockpit_quadrant_uv(
    bm: bmesh.types.BMesh,
    faces,
    quadrant: str,
    repeats_per_m: float = 0.72,
    proj: str = "auto",
) -> None:
    """Purely linear, zero-fold metric UV mapping into the 4K cockpit atlas quadrants (ZERO smear streaks!)."""
    uv_layer = bm.loops.layers.uv.verify()
    bounds = {
        "tan_quilt": (0.025, 0.475, 0.025, 0.475),
        "obsidian":  (0.525, 0.975, 0.025, 0.422),
        "carbon":    (0.025, 0.475, 0.525, 0.975),
        "aluminum":  (0.525, 0.975, 0.525, 0.975),
    }[quadrant]
    u0, u1, v0, v1 = bounds
    du = u1 - u0
    dv = v1 - v0
    valid_faces = [f for f in faces if f.is_valid]
    if not valid_faces:
        return

    pts_rt = [bl_to_rt(lp.vert.co) for f in valid_faces for lp in f.loops]
    cx = 0.5 * (min(p.x for p in pts_rt) + max(p.x for p in pts_rt))
    cy = 0.5 * (min(p.y for p in pts_rt) + max(p.y for p in pts_rt))
    cz = 0.5 * (min(p.z for p in pts_rt) + max(p.z for p in pts_rt))
    span_x = max(p.x for p in pts_rt) - min(p.x for p in pts_rt)
    span_y = max(p.y for p in pts_rt) - min(p.y for p in pts_rt)
    span_z = max(p.z for p in pts_rt) - min(p.z for p in pts_rt)

    if proj == "auto":
        if span_z <= min(span_x, span_y) * 1.15:
            mode = "front"
        elif span_y <= min(span_x, span_z) * 1.15:
            mode = "top"
        elif span_x <= min(span_y, span_z) * 1.15:
            mode = "side"
        else:
            mode = "triplanar"
    else:
        mode = proj

    # Scale factor kept <= 1/(max_part_span) so linear coords stay strictly inside [0, 1] without folding!
    max_s = max(span_x, span_y, span_z, 0.12)
    eff_scale = min(0.76, 0.94 / max_s) if max_s > 0.85 else min(1.05, 0.94 / max_s)

    for f in valid_faces:
        f.normal_update()
        n_rt = bl_to_rt(f.normal)
        ax, ay, az = abs(n_rt.x), abs(n_rt.y), abs(n_rt.z)
        f_mode = mode
        if f_mode == "triplanar":
            if az >= ax and az >= ay:
                f_mode = "front"
            elif ay >= ax:
                f_mode = "top"
            else:
                f_mode = "side"

        for lp in f.loops:
            p = bl_to_rt(lp.vert.co)
            if f_mode == "front":
                su = 0.5 + (p.x - cx) * eff_scale
                sv = 0.5 + (p.y - cy) * eff_scale
            elif f_mode == "top":
                su = 0.5 + (p.x - cx) * eff_scale
                sv = 0.5 + (p.z - cz) * eff_scale
            else:
                su = 0.5 + (p.z - cz) * eff_scale
                sv = 0.5 + (p.y - cy) * eff_scale
            su = min(0.995, max(0.005, su))
            sv = min(0.995, max(0.005, sv))
            lp[uv_layer].uv = (u0 + su * du, v0 + sv * dv)


def uv_fuselage_livery(p_rt: Vector, face_cx: float | None = None) -> tuple[float, float]:
    """Non-mirrored 4K fuselage UV: Zone 1 (Port) reads nose->tail, Zone 2 (Stbd) reads tail->nose."""
    cx = p_rt.x if face_cx is None else face_cx
    u_nt = min(0.992, max(0.008, (p_rt.z + 2.86) / 7.72))
    vl = min(1.0, max(0.0, (p_rt.y + 0.54) / 2.15))
    if cx < 0.0:
        return (u_nt, 0.675 + vl * 0.310)
    return (1.0 - u_nt, 0.340 + vl * 0.310)


def uv_wing_livery(abs_x: float, chord_t: float) -> tuple[float, float]:
    u = min(0.992, max(0.008, abs_x / 5.835))
    v = 0.018 + min(1.0, max(0.0, chord_t)) * 0.285
    return (u, v)


def uv_htail_livery(abs_x: float, chord_t: float) -> tuple[float, float]:
    """Clean H-tail UV sampling pearl-white inboard + swept copper/obsidian tip (ZERO fuel cap/wingwalk!)."""
    u = 0.44 + min(1.0, max(0.0, abs_x / 1.99)) * 0.54
    v = 0.018 + min(1.0, max(0.0, chord_t)) * 0.285
    return (u, v)


def uv_pearl_white(_p_rt: Vector, _cx: float = 0.0) -> tuple[float, float]:
    """Clean gleaming pearl-white sample on fuselage atlas."""
    return (0.42, 0.91)


def uv_wheel_pant(p_rt: Vector, cz: float, pant_l: float, axle_y: float, pant_h: float) -> tuple[float, float]:
    """Map wheel pant cleanly onto pearl-white upper + lower obsidian + burnt-copper pinstripe (zero text!)."""
    zf = min(1.0, max(0.0, (p_rt.z - (cz - pant_l * 0.5)) / max(pant_l, 0.1)))
    yf = min(1.0, max(0.0, (p_rt.y - (axle_y - pant_h * 0.42)) / max(pant_h, 0.1)))
    u = 0.36 + zf * 0.10
    v = 0.675 + (0.145 + yf * 0.205) * 0.310
    return (u, v)


# =============================================================================
# PART C — MUSEUM-GRADE SUBD 2024 CIRRUS SR22T G7 BUILDER (21 NODES)
# =============================================================================
def naca_2412_ring(
    chord: float,
    thickness_scale: float = 1.0,
    n_per_side: int = 18,
    start_t: float = 0.0,
    end_t: float = 1.0,
) -> list[tuple[float, float]]:
    m = 0.022
    p = 0.40
    t_max = 0.125 * thickness_scale

    def eval_surface(xc: float):
        xc = max(0.0, min(1.0, xc))
        yt = 5.0 * t_max * (
            0.2969 * math.sqrt(max(xc, 1e-6))
            - 0.1260 * xc
            - 0.3516 * xc * xc
            + 0.2843 * xc ** 3
            - 0.1036 * xc ** 4
        )
        if xc < p:
            yc = (m / (p * p)) * (2.0 * p * xc - xc * xc)
            dyc = (2.0 * m / (p * p)) * (p - xc)
        else:
            yc = (m / ((1.0 - p) ** 2)) * ((1.0 - 2.0 * p) + 2.0 * p * xc - xc * xc)
            dyc = (2.0 * m / ((1.0 - p) ** 2)) * (p - xc)
        th = math.atan(dyc)
        return (xc - yt * math.sin(th), yc + yt * math.cos(th)), (xc + yt * math.sin(th), yc - yt * math.cos(th))

    pts_upper, pts_lower = [], []
    for i in range(n_per_side + 1):
        beta = (i / n_per_side) * math.pi
        xc = start_t + (end_t - start_t) * 0.5 * (1.0 - math.cos(beta))
        up, lo = eval_surface(xc)
        pts_upper.append((up[0] * chord, up[1] * chord))
        pts_lower.append((lo[0] * chord, lo[1] * chord))
    return list(reversed(pts_upper)) + pts_lower[1:-1]


def naca_0010_ring(
    chord: float,
    thickness_scale: float = 1.0,
    n_per_side: int = 14,
    start_t: float = 0.0,
    end_t: float = 1.0,
) -> list[tuple[float, float]]:
    t_max = 0.10 * thickness_scale
    pts_u, pts_l = [], []
    for i in range(n_per_side + 1):
        beta = (i / n_per_side) * math.pi
        xc = start_t + (end_t - start_t) * 0.5 * (1.0 - math.cos(beta))
        yt = 5.0 * t_max * (
            0.2969 * math.sqrt(max(xc, 1e-6))
            - 0.1260 * xc
            - 0.3516 * xc * xc
            + 0.2843 * xc ** 3
            - 0.1036 * xc ** 4
        )
        pts_u.append((xc * chord, yt * chord))
        pts_l.append((xc * chord, -yt * chord))
    return list(reversed(pts_u)) + pts_l[1:-1]


# Official 2025 Cirrus SR22T G7 Fuselage Master Stations (calibrated to AFM Figure 1-1 Three-View):
#   - Spinner tip at z = -3.12 m, rudder TE at z = +4.80 m -> exact 7.92 m overall length
#   - Tire bottom at y = -1.180 m, vertical tail tip at y = +1.530 m -> exact 2.71 m overall height
#   - Windshield base stays at z = -1.52 m so virtual cockpit & Pilot_Eye_Anchor align flush
# Tuple: (z, w_half, y_bot, y_top, y_mid_bias, p_top, p_bot)
FUSE_MASTER = [
    (-2.76, 0.215, -0.195, 0.235,  0.000, 2.02, 2.02),  # Spinner backplate flange (centered y=+0.02)
    (-2.64, 0.455, -0.315, 0.258, -0.010, 2.45, 2.26),  # Muscular G7 nose bowl housing twin kidney inlets
    (-2.42, 0.528, -0.392, 0.282, -0.018, 2.48, 2.34),  # Plump forward cowling cheek & shark-belly sweep
    (-2.10, 0.578, -0.448, 0.308, -0.022, 2.42, 2.44),  # Mid horizontally-opposed TSIO-550-K cowling
    (-1.74, 0.618, -0.470, 0.330, -0.026, 2.38, 2.54),  # Aft engine cowling
    (-1.52, 0.635, -0.478, 0.344, -0.028, 2.36, 2.60),  # Firewall / flush windshield base sill
    (-1.20, 0.658, -0.482, 0.585, -0.026, 2.24, 2.64),  # Mid steeply raked panoramic windshield
    (-0.82, 0.674, -0.480, 0.798, -0.024, 2.18, 2.66),  # Windshield header arch
    (-0.36, 0.680, -0.476, 0.858, -0.022, 2.16, 2.68),  # Cabin crown (2.04 m above ground)
    ( 0.16, 0.672, -0.462, 0.842, -0.020, 2.16, 2.64),  # B-pillar / aft gull-wing door
    ( 0.64, 0.640, -0.436, 0.778, -0.016, 2.14, 2.54),  # Swept teardrop rear cabin window
    ( 1.12, 0.580, -0.392, 0.682, -0.010, 2.10, 2.40),  # Fastback turtledeck shoulder
    ( 1.62, 0.472, -0.334, 0.562, -0.005, 2.06, 2.24),  # Aft cabin taper
    ( 2.22, 0.335, -0.256, 0.458,  0.000, 2.02, 2.12),  # Mid tailcone
    ( 2.86, 0.218, -0.180, 0.422,  0.000, 2.00, 2.06),  # Tailcone saddle ahead of dorsal fin
    ( 3.48, 0.138, -0.120, 0.415,  0.000, 2.00, 2.02),  # H-tail root station
    ( 4.02, 0.076, -0.078, 0.375,  0.000, 2.00, 2.00),  # Aft H-tail fairing
    ( 4.34, 0.024, -0.020, 0.240,  0.000, 2.00, 2.00),  # Rounded tailcone heel tucked cleanly inside rudder
]


def _catmull_rom(p0: float, p1: float, p2: float, p3: float, t: float) -> float:
    t2 = t * t
    t3 = t2 * t
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )


def interp_fuse_station(z: float) -> tuple[float, float, float, float, float, float]:
    if z <= FUSE_MASTER[0][0]:
        return FUSE_MASTER[0][1:]
    if z >= FUSE_MASTER[-1][0]:
        return FUSE_MASTER[-1][1:]
    n = len(FUSE_MASTER)
    for i in range(n - 1):
        z1 = FUSE_MASTER[i][0]
        z2 = FUSE_MASTER[i + 1][0]
        if z1 <= z <= z2:
            t = (z - z1) / max(z2 - z1, 1e-6)
            i0 = max(0, i - 1)
            i3 = min(n - 1, i + 2)
            res = []
            for j in range(1, 7):
                cr = _catmull_rom(FUSE_MASTER[i0][j], FUSE_MASTER[i][j], FUSE_MASTER[i + 1][j], FUSE_MASTER[i3][j], t)
                lin = FUSE_MASTER[i][j] * (1.0 - t) + FUSE_MASTER[i + 1][j] * t
                res.append(0.75 * cr + 0.25 * lin)
            return tuple(res)
    return FUSE_MASTER[-1][1:]


def fuse_surface_pt(z: float, theta: float, inset: float = 0.0) -> Vector:
    w, yb, yt, y_bias, pt, pb = interp_fuse_station(z)
    yc = 0.5 * (yb + yt) + y_bias
    ry_top = max(0.014, (yt - yc) - inset)
    ry_bot = max(0.014, (yc - yb) - inset)
    w_eff = max(0.014, w - inset)

    st = math.sin(theta)
    ct = math.cos(theta)
    p = pt if ct >= 0.0 else pb
    ry = ry_top if ct >= 0.0 else ry_bot
    sgn_x = 1.0 if st >= 0.0 else -1.0
    sgn_y = 1.0 if ct >= 0.0 else -1.0

    # Sculpted front cowling cheek inlets indentation right beside spinner (smooth molded nose bowl)
    cowl_indent = 0.0
    if -2.75 < z < -2.36:
        ax_est = abs(st) * w_eff
        ay_est = yc + ct * ry
        d_inlet = math.sqrt(((ax_est - 0.285) / 0.125) ** 2 + ((ay_est - 0.025) / 0.078) ** 2)
        if d_inlet < 1.25:
            z_env = smoothstep(-2.36, -2.68, z) * (1.0 - 0.15 * smoothstep(-2.73, -2.76, z))
            cowl_indent = (1.0 - smoothstep(0.35, 1.25, d_inlet)) * 0.024 * z_env

    tumble = 1.0 - 0.042 * max(0.0, ct) * smoothstep(-1.4, -0.7, z) * (1.0 - smoothstep(0.9, 1.8, z))
    x = (abs(st) ** (2.0 / p)) * sgn_x * (w_eff - cowl_indent) * tumble
    y = yc + (abs(ct) ** (2.0 / p)) * sgn_y * (ry - cowl_indent * 0.5)
    return Vector((x, y, z))


def build_cirrus_sr22t(enable_preview_textures: bool = False) -> dict[str, bpy.types.Object]:
    """Construct museum-grade 1:1 SubD 2024 Cirrus SR22T G7 with exact 21 AIRCRAFT_NODES & [contract-v2] materials."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    # --- Full [contract-v2] AIRCRAFT_MATERIALS + helper accent materials ---
    mat_paint = create_pbr_mat("Mat_FuselagePaint", (0.94, 0.95, 0.97, 1.0), roughness=0.14, metallic=0.08, coat=0.84, coat_roughness=0.05)
    mat_carbon = create_pbr_mat("Mat_FuselageCarbon", (0.045, 0.050, 0.058, 1.0), roughness=0.42, metallic=0.18, coat=0.12)
    mat_chrome = create_pbr_mat("Mat_ChromeMetal", (0.91, 0.93, 0.96, 1.0), roughness=0.06, metallic=0.98)
    mat_glass = create_pbr_mat("Mat_CanopyGlass", (0.64, 0.78, 0.88, 1.0), roughness=0.03, metallic=0.04, alpha=0.22, transmission=0.86, ior=1.49, coat=1.0, coat_roughness=0.02, double_sided=True)
    mat_prop_blade = create_pbr_mat("Mat_PropBlade", (0.052, 0.057, 0.065, 1.0), roughness=0.28, metallic=0.22, coat=0.20)
    mat_prop_blur = create_pbr_mat("Mat_PropBlur", (0.14, 0.15, 0.17, 1.0), roughness=0.40, metallic=0.04, alpha=0.34, double_sided=True)
    mat_panel = create_pbr_mat("Mat_CockpitPanel", (0.08, 0.088, 0.102, 1.0), roughness=0.32, metallic=0.28, coat=0.22)
    mat_cockpit_metal = create_pbr_mat("Mat_CockpitMetal", (0.18, 0.20, 0.23, 1.0), roughness=0.28, metallic=0.82)
    mat_leather = create_pbr_mat("Mat_CockpitLeather", (0.24, 0.20, 0.17, 1.0), roughness=0.52, metallic=0.02)
    mat_rubber_tire = create_pbr_mat("Mat_RubberTire", (0.040, 0.042, 0.046, 1.0), roughness=0.86, metallic=0.02)
    mat_exhaust = create_pbr_mat("Mat_ExhaustMetal", (0.68, 0.61, 0.54, 1.0), roughness=0.20, metallic=0.96)
    mat_pfd = create_pbr_mat("Mat_CockpitScreenPFD", (0.04, 0.08, 0.14, 1.0), roughness=0.14, metallic=0.04, emission=(0.15, 0.45, 0.78), emission_strength=1.2)
    mat_mfd = create_pbr_mat("Mat_CockpitScreenMFD", (0.04, 0.08, 0.14, 1.0), roughness=0.14, metallic=0.04, emission=(0.12, 0.50, 0.42), emission_strength=1.2)
    mat_backlight = create_pbr_mat("Mat_CockpitBacklight", (0.72, 0.88, 1.0, 1.0), roughness=0.36, metallic=0.06, emission=(0.62, 0.86, 1.0), emission_strength=0.42)
    mat_nav_red = create_pbr_mat("Mat_NavRed", (0.96, 0.07, 0.04, 1.0), roughness=0.10, metallic=0.0, emission=(1.0, 0.08, 0.04), emission_strength=6.5)
    mat_nav_green = create_pbr_mat("Mat_NavGreen", (0.04, 0.96, 0.22, 1.0), roughness=0.10, metallic=0.0, emission=(0.06, 1.0, 0.24), emission_strength=6.5)
    mat_nav_white = create_pbr_mat("Mat_NavWhite", (0.98, 0.98, 1.0, 1.0), roughness=0.10, metallic=0.0, emission=(1.0, 0.98, 0.94), emission_strength=7.0)
    mat_landing = create_pbr_mat("Mat_LandingBeam", (1.0, 0.96, 0.86, 1.0), roughness=0.08, metallic=0.0, emission=(1.0, 0.95, 0.82), emission_strength=8.5)
    mat_accent_red = create_pbr_mat("Mat_AccentRed", (0.76, 0.06, 0.05, 1.0), roughness=0.26, metallic=0.38, coat=0.42)
    mat_accent_blue = create_pbr_mat("Mat_AccentBlue", (0.07, 0.34, 0.86, 1.0), roughness=0.26, metallic=0.48, emission=(0.10, 0.44, 0.98), emission_strength=0.32)
    mat_led_green = create_pbr_mat("Mat_LedGreen", (0.10, 0.88, 0.36, 1.0), roughness=0.22, metallic=0.05, emission=(0.16, 0.98, 0.44), emission_strength=0.85)

    if enable_preview_textures:
        attach_texture_nodes(
            mat_paint,
            os.path.join(OUT_ASSETS_DIR, "fuselage_color.webp"),
            os.path.join(OUT_ASSETS_DIR, "fuselage_normal.webp"),
            os.path.join(OUT_ASSETS_DIR, "fuselage_arm.webp"),
            normal_strength=0.68,
        )
        for cm, ns in ((mat_leather, 0.82), (mat_panel, 0.72), (mat_cockpit_metal, 0.48)):
            attach_texture_nodes(
                cm,
                os.path.join(OUT_ASSETS_DIR, "cockpit_color.webp"),
                os.path.join(OUT_ASSETS_DIR, "cockpit_normal.webp"),
                os.path.join(OUT_ASSETS_DIR, "cockpit_arm.webp"),
                normal_strength=ns,
            )
        attach_texture_nodes(
            mat_prop_blur,
            os.path.join(OUT_ASSETS_DIR, "prop_blur.webp"),
            is_rgba_alpha=True,
        )

    # Fuselage_Body material slots:
    #   0: Mat_FuselagePaint   1: Mat_FuselageCarbon  2: Mat_ChromeMetal
    #   3: Mat_CockpitLeather  4: Mat_RubberTire      5: Mat_ExhaustMetal
    #   6: Mat_AccentRed
    fuse_mats = [mat_paint, mat_carbon, mat_chrome, mat_leather, mat_rubber_tire, mat_exhaust, mat_accent_red]
    nodes: dict[str, bpy.types.Object] = {}

    # =========================================================================
    # 1. PINCH-FREE SUBD LEVEL 2 FUSELAGE HULL + FLUSH-SILL PANORAMIC WINDSHIELD
    #    + GULL-WING DOOR WINDOWS + SWEPT G7 TEARDROP REAR CABIN WINDOWS
    # =========================================================================
    bm_hull = bmesh.new()
    bm_glass = bmesh.new()

    # 36-radial quad cage -> SubD Level 2 yields 144 ultra-silky radial samples!
    # k = min(j, 36-j) in 0..18 (each step = 10 deg):
    #   k in 0..5   (0..50 deg):  Panoramic One-Piece Windshield span (continuous roof crown k=0..3!)
    #   k == 5..6   (50..60 deg): Smoothly raked diagonal A-pillar (ZERO T-junction staircase kink!)
    #   k in 4..8   (40..80 deg): Gull-wing Door Window & Swept Teardrop Rear Window
    N_TH = 36
    base_thetas = [2.0 * math.pi * j / N_TH for j in range(N_TH)]

    axial_spec = [
        (-2.76, "nose", 0.0), (-2.70, "nose", 0.0), (-2.58, "nose", 0.0), (-2.38, "nose", 0.0),
        (-2.12, "nose", 0.0), (-1.86, "nose", 0.0), (-1.64, "nose", 0.0),
        # Panoramic Windshield bay (4 smooth rows: i = 7..10, z = -1.52 -> -0.78)
        (-1.52, "ws", 0.00), (-1.27, "ws", 0.33), (-1.02, "ws", 0.67), (-0.78, "ws", 1.00),
        # Dedicated A-pillar / header transition support ring
        (-0.71, "apil", 0.0),
        # Gull-wing Door Window bay (i = 12..15, z = -0.64 -> +0.16)
        (-0.64, "door", 0.00), (-0.37, "door", 0.33), (-0.10, "door", 0.67), (0.16, "door", 1.00),
        # Swept Teardrop Rear Cabin Window bay (i = 16..19, z = +0.25 -> +1.04)
        (0.25, "rear", 0.00), (0.51, "rear", 0.33), (0.78, "rear", 0.67), (1.04, "rear", 1.00),
        # Fastback turtledeck -> graceful tailcone ending cleanly inside rudder lower heel
        (1.24, "tail", 0.0), (1.58, "tail", 0.0), (2.02, "tail", 0.0), (2.52, "tail", 0.0),
        (3.04, "tail", 0.0), (3.54, "tail", 0.0), (3.98, "tail", 0.0), (4.34, "tail", 0.0),
    ]
    n_z = len(axial_spec)

    def eval_curvilinear_zt(i: int, j: int) -> tuple[float, float]:
        z_nom, tag, zt = axial_spec[i]
        th = base_thetas[j]
        k = j if j <= N_TH // 2 else (N_TH - j)
        side_sgn = 1.0 if j <= N_TH // 2 else -1.0
        z_out = z_nom
        th_out = th

        if tag == "ws":
            # Sweeping wraparound panoramic windshield sill & gracefully arched upper canopy bow
            k_frac = min(1.0, k / 5.0)
            sweep_amp = 0.20 * (1.0 - zt) + 0.075 * zt
            if k <= 5:
                z_out += sweep_amp * (k_frac ** 1.55)
            elif k < 11:
                fade = 1.0 - (k - 5.0) / 6.0
                z_out += sweep_amp * (fade * fade * (3.0 - 2.0 * fade))
            # Gently narrow upper corner k=5 at zt->1 so windshield arch curves naturally without pinching!
            if k == 5:
                th_mag = base_thetas[5] - 0.075 * (zt ** 1.4)
                th_out = th_mag if side_sgn > 0 else (2.0 * math.pi - th_mag)
        elif tag == "nose" and z_nom > -1.72:
            if k <= 5:
                z_out += 0.07 * ((k / 5.0) ** 1.55)
        elif tag == "door" and 3 <= k <= 8:
            # Raked forward A-pillar parallel edge on door window front (zt -> 0)
            raked_shift = -0.075 * (1.0 - zt) * (1.0 - (k - 3.0) / 5.0)
            z_out += raked_shift
        elif tag == "rear" and 3 <= k <= 8:
            # Authentic sleek horizontal teardrop rear passenger window (matches EC-ONS & N433CA!)
            u_win = (k - 3.0) / 5.0
            t_top = base_thetas[3] + 0.36 * (zt ** 1.25)
            t_bot = base_thetas[8] - 0.16 * (zt ** 1.40)
            th_mag = t_top + (t_bot - t_top) * u_win
            th_out = th_mag if side_sgn > 0 else (2.0 * math.pi - th_mag)

        return z_out, th_out

    win_cell = [[False] * N_TH for _ in range(n_z - 1)]
    for i in range(n_z - 1):
        tag_i = axial_spec[i][1]
        tag_n = axial_spec[i + 1][1]
        for j in range(N_TH):
            jn = (j + 1) % N_TH
            k0 = j if j <= N_TH // 2 else (N_TH - j)
            k1 = jn if jn <= N_TH // 2 else (N_TH - jn)
            k_max = max(k0, k1)
            k_min = min(k0, k1)
            if tag_i == "ws" and tag_n == "ws" and k_max <= 5:
                win_cell[i][j] = True
            elif tag_i == "door" and tag_n == "door" and k_min >= 3 and k_max <= 8:
                win_cell[i][j] = True
            elif tag_i == "rear" and tag_n == "rear" and k_min >= 3 and k_max <= 8:
                win_cell[i][j] = True

    cabin_i0 = 6   # z = -1.68 firewall
    cabin_i1 = 20  # z = +1.14 rear cabin bulkhead
    zt_cache = [[eval_curvilinear_zt(i, j) for j in range(N_TH)] for i in range(n_z)]

    outer_grid = [[None] * N_TH for _ in range(n_z)]
    inner_grid = [[None] * N_TH for _ in range(n_z)]
    for i in range(n_z):
        for j in range(N_TH):
            zv, thv = zt_cache[i][j]
            outer_grid[i][j] = bm_hull.verts.new(rt_to_bl(*fuse_surface_pt(zv, thv, 0.0)))
            if cabin_i0 <= i <= cabin_i1:
                inner_grid[i][j] = bm_hull.verts.new(rt_to_bl(*fuse_surface_pt(zv, thv, 0.026)))

    glass_grid = [[None] * N_TH for _ in range(n_z)]
    for i in range(n_z - 1):
        for j in range(N_TH):
            jn = (j + 1) % N_TH
            if not win_cell[i][j]:
                f = bm_hull.faces.new((outer_grid[i][j], outer_grid[i + 1][j], outer_grid[i + 1][jn], outer_grid[i][jn]))
                f.material_index = 0
                if cabin_i0 <= i < cabin_i1:
                    fi = bm_hull.faces.new((inner_grid[i][j], inner_grid[i][jn], inner_grid[i + 1][jn], inner_grid[i + 1][j]))
                    fi.material_index = 3
            else:
                for ii, jj in ((i, j), (i + 1, j), (i + 1, jn), (i, jn)):
                    if glass_grid[ii][jj] is None:
                        zv, thv = zt_cache[ii][jj]
                        glass_grid[ii][jj] = bm_glass.verts.new(rt_to_bl(*fuse_surface_pt(zv, thv, 0.005)))
                fg = bm_glass.faces.new((glass_grid[i][j], glass_grid[i + 1][j], glass_grid[i + 1][jn], glass_grid[i][jn]))
                fg.material_index = 0

                if cabin_i0 <= i < cabin_i1:
                    if i == 0 or not win_cell[i - 1][j]:
                        bm_hull.faces.new((outer_grid[i][j], outer_grid[i][jn], inner_grid[i][jn], inner_grid[i][j])).material_index = 1
                    if i + 1 >= n_z - 1 or not win_cell[i + 1][j]:
                        bm_hull.faces.new((outer_grid[i + 1][jn], outer_grid[i + 1][j], inner_grid[i + 1][j], inner_grid[i + 1][jn])).material_index = 1
                    jp = (j - 1) % N_TH
                    if not win_cell[i][jp]:
                        bm_hull.faces.new((outer_grid[i + 1][j], outer_grid[i][j], inner_grid[i][j], inner_grid[i + 1][j])).material_index = 1
                    if not win_cell[i][jn]:
                        bm_hull.faces.new((outer_grid[i][jn], outer_grid[i + 1][jn], inner_grid[i + 1][jn], inner_grid[i][jn])).material_index = 1

    # Recessed dark metallic spinner backing bulkhead at z = -2.765 -> ZERO blue sky slit behind spinner!
    vc_nose = bm_hull.verts.new(rt_to_bl(0.0, 0.02, -2.765))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new((vc_nose, outer_grid[0][j], outer_grid[0][jn])).material_index = 1
    vc_tail = bm_hull.verts.new(rt_to_bl(0.0, 0.110, 4.36))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new((vc_tail, outer_grid[-1][jn], outer_grid[-1][j])).material_index = 0
    vc_fw = bm_hull.verts.new(rt_to_bl(0.0, -0.04, axial_spec[cabin_i0][0]))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new((vc_fw, inner_grid[cabin_i0][jn], inner_grid[cabin_i0][j])).material_index = 3
    vc_bh = bm_hull.verts.new(rt_to_bl(0.0, 0.12, axial_spec[cabin_i1][0]))
    for j in range(N_TH):
        jn = (j + 1) % N_TH
        bm_hull.faces.new((vc_bh, inner_grid[cabin_i1][j], inner_grid[cabin_i1][jn])).material_index = 3

    bmesh.ops.remove_doubles(bm_hull, verts=bm_hull.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_hull, faces=bm_hull.faces)
    bm_hull = apply_subsurf_to_bmesh(bm_hull, levels=2)

    uv_hull = bm_hull.loops.layers.uv.verify()
    inner_leather_faces = []
    for f in bm_hull.faces:
        if f.material_index == 0:
            face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
            for lp in f.loops:
                lp[uv_hull].uv = uv_fuselage_livery(bl_to_rt(lp.vert.co), face_cx)
        elif f.material_index == 3:
            inner_leather_faces.append(f)
        else:
            for lp in f.loops:
                p_rt = bl_to_rt(lp.vert.co)
                lp[uv_hull].uv = (p_rt.z * 0.6, p_rt.y * 0.6)
    assign_cockpit_quadrant_uv(bm_hull, inner_leather_faces, "obsidian", proj="triplanar")

    bmesh.ops.remove_doubles(bm_glass, verts=bm_glass.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_glass, faces=bm_glass.faces)
    bm_glass = apply_subsurf_to_bmesh(bm_glass, levels=2, boundary_smooth="ALL")

    # Delicate flush-bonded 9 mm perimeter window seal ribbon (matches real composite Cirrus glazing!)
    bm_gasket = bmesh.new()
    bm_glass.edges.ensure_lookup_table()
    bm_glass.verts.ensure_lookup_table()
    bm_glass.normal_update()
    v_in_acc: dict[int, Vector] = {}
    v_norm_acc: dict[int, Vector] = {}
    b_edges = [e for e in bm_glass.edges if e.is_boundary and len(e.link_faces) == 1]
    for e in b_edges:
        f_adj = e.link_faces[0]
        v0, v1 = e.verts[0], e.verts[1]
        edge_dir = (v1.co - v0.co).normalized()
        f_norm = f_adj.normal.normalized()
        in_dir = f_norm.cross(edge_dir).normalized()
        if in_dir.dot(f_adj.calc_center_median() - 0.5 * (v0.co + v1.co)) < 0:
            in_dir = -in_dir
        for v in (v0, v1):
            v_in_acc[v.index] = v_in_acc.get(v.index, Vector()) + in_dir
            v_norm_acc[v.index] = v_norm_acc.get(v.index, Vector()) + f_norm

    g_out_v: dict[int, bmesh.types.BMVert] = {}
    g_in_v: dict[int, bmesh.types.BMVert] = {}
    for vid, acc in v_in_acc.items():
        v = bm_glass.verts[vid]
        in_d = acc.normalized() if acc.length > 1e-6 else Vector((0, 0, 1))
        fn = v_norm_acc[vid].normalized() if v_norm_acc[vid].length > 1e-6 else v.normal
        g_out_v[vid] = bm_gasket.verts.new(v.co - in_d * 0.003 + fn * 0.0012)
        g_in_v[vid] = bm_gasket.verts.new(v.co + in_d * 0.007 + fn * 0.0012)
    for e in b_edges:
        i0, i1 = e.verts[0].index, e.verts[1].index
        try:
            bm_gasket.faces.new((g_out_v[i0], g_out_v[i1], g_in_v[i1], g_in_v[i0])).material_index = 1
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm_gasket, faces=bm_gasket.faces)
    merge_bmesh(bm_hull, bm_gasket)

    uv_glass = bm_glass.loops.layers.uv.verify()
    for f in bm_glass.faces:
        for lp in f.loops:
            p_rt = bl_to_rt(lp.vert.co)
            lp[uv_glass].uv = ((p_rt.z + 1.6) * 0.4, (p_rt.y + 0.1) * 0.8)

    bm_fuse = bm_hull

    # =========================================================================
    # 2. INTEGRATED 2024 CIRRUS SR22T G7 COWLING DETAILS (Matches Real N20GH!):
    #    - Flush Spinner Backing Collar + Sleek Molded Front Oval/Kidney Cooling Inlets
    #    - Lower-Cheek Turbo NACA Scoop + Chin Intercooler Intake + Heat-Blued Exhausts
    #    - Slender Raked Whip Roof Antenna + GPS Teardrop Puck + Flush Door Paddle Latches
    # =========================================================================
    bm_cowl = bmesh.new()
    # Recessed dark spinner backing collar ensuring 0.000 sky gap behind spinner backplate
    add_cyl_rt(bm_cowl, Vector((0.0, 0.02, -2.772)), Vector((0.0, 0.02, -2.745)), 0.212, 0.215, segs=36, mat_idx=1)

    for sx in (-1.0, 1.0):
        # Flush-molded G7 twin oval/kidney cylinder-cooling intakes seamlessly blended into nose bowl
        lip_stations = [
            (-2.722, 0.295, 0.024, 0.112, 0.066),
            (-2.685, 0.318, 0.024, 0.124, 0.072),
            (-2.555, 0.372, 0.022, 0.128, 0.074),
            (-2.350, 0.432, 0.018, 0.088, 0.052),
        ]
        lip_rings = []
        for zs, xc, yc, rx, ry in lip_stations:
            ring = []
            for k in range(20):
                a = 2.0 * math.pi * k / 20
                ca, sa = math.cos(a), math.sin(a)
                kx = ca * rx * (1.14 if ca * sx > 0 else 0.86)
                ky = sa * ry * (1.0 - 0.12 * abs(ca))
                ring.append(Vector((sx * xc + kx, yc + ky, zs)))
            lip_rings.append(ring)
        add_loft_rings(bm_cowl, lip_rings, mat_idx=0, cap_start=False, cap_end=True, uv_fn=uv_fuselage_livery)

        # Deep recessed dark composite intake throat sitting cleanly inside molded nose bowl
        duct_rings = []
        for zs, xc, yc, rx, ry in [
            (-2.728, 0.295, 0.024, 0.102, 0.058),
            (-2.702, 0.304, 0.024, 0.095, 0.053),
            (-2.615, 0.324, 0.022, 0.080, 0.044),
        ]:
            ring = []
            for k in range(20):
                a = 2.0 * math.pi * k / 20
                ca, sa = math.cos(a), math.sin(a)
                kx = ca * rx * (1.14 if ca * sx > 0 else 0.86)
                ky = sa * ry * (1.0 - 0.12 * abs(ca))
                ring.append(Vector((sx * xc + kx, yc + ky, zs)))
            duct_rings.append(ring)
        add_loft_rings(bm_cowl, duct_rings, mat_idx=1, cap_start=False, cap_end=True)
        add_box_rt(bm_cowl, sx * 0.298, 0.024, -2.698, 0.162, 0.086, 0.014, mat_idx=1, bevel_w=0.003)
        for dy_v in (-0.018, 0.0, 0.018):
            add_box_rt(bm_cowl, sx * 0.296, 0.024 + dy_v, -2.710, 0.152, 0.0036, 0.016, mat_idx=2)

        # Lower-front cowling cheek NACA turbo intercooler duct
        add_box_rt(
            bm_cowl, sx * 0.382, -0.175, -2.44, 0.024, 0.040, 0.135, mat_idx=1,
            rot_rt=Euler((0.0, sx * math.radians(18.0), 0.0), "XYZ"), bevel_w=0.006
        )

        # Twin hollow heat-tinted turbo exhaust stacks (`Mat_ExhaustMetal`, mat_idx=5) exiting lower cowl recess
        add_box_rt(bm_cowl, sx * 0.170, -0.435, -1.96, 0.098, 0.032, 0.28, mat_idx=1, bevel_w=0.008)
        ex_p0 = Vector((sx * 0.160, -0.398, -2.08))
        ex_p1 = Vector((sx * 0.184, -0.510, -1.78))
        add_cyl_rt(bm_cowl, ex_p0, ex_p1, 0.033, 0.031, segs=20, mat_idx=5, cap=False)
        ex_in0 = ex_p0.lerp(ex_p1, 0.62)
        add_cyl_rt(bm_cowl, ex_in0, ex_p1 + (ex_p1 - ex_p0).normalized() * 0.002, 0.026, 0.025, segs=16, mat_idx=1, cap=True)

    # Sleek lower chin oil-cooler intake scoop right beneath spinner (matches Front View!)
    chin_rings = []
    for zs, w_c, y_top_c, y_bot_c in [
        (-2.72, 0.105, -0.195, -0.280),
        (-2.62, 0.132, -0.215, -0.330),
        (-2.42, 0.136, -0.260, -0.380),
        (-2.14, 0.105, -0.320, -0.420),
    ]:
        yc_m = 0.5 * (y_top_c + y_bot_c)
        ry_m = 0.5 * (y_top_c - y_bot_c)
        ring = []
        for k in range(18):
            a = 2.0 * math.pi * k / 18
            ca, sa = math.cos(a), math.sin(a)
            ring.append(Vector(((abs(ca) ** 0.76) * (1.0 if ca >= 0 else -1.0) * w_c, yc_m + (abs(sa) ** 0.78) * (1.0 if sa >= 0 else -1.0) * ry_m, zs)))
        chin_rings.append(ring)
    add_loft_rings(bm_cowl, chin_rings, mat_idx=0, cap_start=False, cap_end=True, uv_fn=uv_fuselage_livery)
    add_box_rt(bm_cowl, 0.0, -0.240, -2.695, 0.175, 0.060, 0.042, mat_idx=1, bevel_w=0.005)
    for dy_c in (-0.015, 0.0, 0.015):
        add_box_rt(bm_cowl, 0.0, -0.240 + dy_c, -2.712, 0.158, 0.0036, 0.016, mat_idx=2)

    bm_cowl = apply_subsurf_to_bmesh(bm_cowl, levels=1)
    uv_c = bm_cowl.loops.layers.uv.verify()
    for f in bm_cowl.faces:
        if f.material_index == 0:
            face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
            for lp in f.loops:
                lp[uv_c].uv = uv_fuselage_livery(bl_to_rt(lp.vert.co), face_cx)
    merge_bmesh(bm_fuse, bm_cowl)

    # Authentic Cirrus G7 Roof Antennas (twin GPS shark-fin pucks above cabin + single 45-deg swept VHF whip!)
    for sx_gps in (-0.065, 0.065):
        _, _, yt_g, _, _, _ = interp_fuse_station(-0.46)
        add_box_rt(bm_fuse, sx_gps, yt_g + 0.016, -0.46, 0.022, 0.036, 0.065, mat_idx=0, bevel_w=0.005)
    _, _, yt_w, _, _, _ = interp_fuse_station(0.26)
    add_cyl_rt(bm_fuse, Vector((0.0, yt_w - 0.012, 0.26)), Vector((0.0, yt_w + 0.020, 0.275)), 0.016, 0.010, segs=12, mat_idx=0)
    add_cyl_rt(bm_fuse, Vector((0.0, yt_w + 0.016, 0.274)), Vector((0.0, yt_w + 0.34, 0.274 + 0.30)), 0.0055, 0.0022, segs=8, mat_idx=0)
    # Ventral transponder blade antenna
    add_box_rt(bm_fuse, 0.0, -0.455, 1.02, 0.007, 0.095, 0.056, mat_idx=1, rot_rt=Euler((math.radians(-20.0), 0.0, 0.0), "XYZ"), bevel_w=0.002)

    # Recessed oval flush gull-wing door paddle latches + streamlined boarding step stirrups + wing tie-downs
    for sx in (-1.0, 1.0):
        add_box_rt(bm_fuse, sx * 0.665, 0.165, -0.02, 0.014, 0.036, 0.125, mat_idx=1, bevel_w=0.006)
        add_box_rt(bm_fuse, sx * 0.672, 0.165, -0.015, 0.009, 0.018, 0.092, mat_idx=2, bevel_w=0.003)
        # Boarding step leg + oval non-slip foot stirrup anchored cleanly inside lower aft belly
        add_cyl_rt(bm_fuse, Vector((sx * 0.28, -0.35, 1.04)), Vector((sx * 0.61, -0.64, 1.08)), 0.014, 0.012, segs=12, mat_idx=1)
        add_cyl_rt(bm_fuse, Vector((sx * 0.605, -0.64, 1.08)), Vector((sx * 0.725, -0.64, 1.08)), 0.011, 0.011, segs=12, mat_idx=1)
        add_box_rt(bm_fuse, sx * 0.67, -0.645, 1.08, 0.110, 0.012, 0.054, mat_idx=2, bevel_w=0.003)

    # =========================================================================
    # 3. CONCAVE WING-ROOT KARMAN FILLETS + WATERTIGHT NACA 2412 CUFFED WINGS
    #    + AUTHENTIC LOW-PROFILE 2024 CIRRUS G7 `SPECTRA` WINGTIPS (11.67 m SPAN!)
    # =========================================================================
    dihedral_rad = math.radians(5.5)
    tan_dih = math.tan(dihedral_rad)

    def wing_planform(ax: float) -> tuple[float, float, float, float]:
        # Official AFM Figure 1-1 Top & Front Views:
        #   - Wing root low at belly y = -0.375 m, 5.5 deg dihedral -> tip y = +0.11 m (below H-tail!)
        #   - Nearly straight leading edge (+0.10 m sweep over 4.9 m), crisp stepped Cirrus Wing Cuff at x = 3.16 m
        #   - Forward-sweeping tapered trailing edge (chord 1.53 m root -> 1.15 m mid -> 0.855 m tip)
        y = -0.375 + max(0.0, ax - 0.56) * tan_dih
        t_span = min(1.0, max(0.0, (ax - 0.56) / (5.54 - 0.56)))
        z_le = -0.61 + 0.15 * t_span
        if ax >= 3.22:
            z_le -= 0.072
        elif ax > 3.14:
            k = (ax - 3.14) / 0.08
            z_le -= 0.072 * (k * k * (3.0 - 2.0 * k))
        z_te = 0.92 - 0.56 * t_span
        chord = z_te - z_le
        thick = 1.08 - 0.18 * t_span
        return y, z_le, chord, thick

    # Under-wing tie-down rings, heated chrome Pitot mast & OAT probe anchored directly to `wing_planform`
    for sx in (-1.0, 1.0):
        y_td, zle_td, _, _ = wing_planform(3.08)
        add_cyl_rt(bm_fuse, Vector((sx * 3.08, y_td - 0.042, zle_td + 0.44)), Vector((sx * 3.08, y_td - 0.088, zle_td + 0.44)), 0.0065, 0.0065, segs=10, mat_idx=2)
    y_pt, zle_pt, _, _ = wing_planform(2.68)
    add_cyl_rt(bm_fuse, Vector((-2.68, y_pt - 0.04, zle_pt + 0.24)), Vector((-2.68, y_pt - 0.165, zle_pt + 0.26)), 0.010, 0.008, segs=12, mat_idx=2)
    add_cyl_rt(bm_fuse, Vector((-2.68, y_pt - 0.165, zle_pt + 0.27)), Vector((-2.68, y_pt - 0.165, zle_pt - 0.02)), 0.008, 0.005, segs=12, mat_idx=2)
    add_cyl_rt(bm_fuse, Vector((-0.64, 0.24, -1.32)), Vector((-0.70, 0.24, -1.32)), 0.005, 0.004, segs=10, mat_idx=2)

    bm_wings = bmesh.new()

    def build_wing_half(sx: float):
        # 3A. Taut low-profile Karman Wing-Root Fairing buried deeply into lower fuselage belly (ZERO root gap!)
        # Inboard stations (ax <= 0.46) clamp y <= -0.355 so wing spar stays strictly below cabin floor pan.
        bm_kf = bmesh.new()
        kf_stations = [
            (0.24, -0.095, 0.18, 0.020, 0.012, 0.82),
            (0.42, -0.088, 0.17, 0.036, 0.016, 1.02),
            (0.58, -0.072, 0.14, 0.044, 0.018, 1.06),
            (0.68, -0.044, 0.09, 0.026, 0.010, 1.03),
            (0.79, -0.020, 0.04, 0.012, 0.004, 1.01),
            (0.90, -0.005, 0.01, 0.003, 0.001, 1.00),
            (1.02,  0.000, 0.00, -0.002, -0.001, 0.98),
        ]
        kf_rings = []
        for ax, dz_le, dz_te, yu_fl, yd_fl, thk_m in kf_stations:
            y0, zle, ch, thk = wing_planform(ax)
            ch_k = ch - dz_le + dz_te
            prof = naca_2412_ring(ch_k, thk * thk_m, n_per_side=16)
            ring = []
            for pz, py in prof:
                t_c = pz / max(ch_k, 0.1)
                arch = math.sin(min(1.0, max(0.0, t_c)) * math.pi) ** 0.85
                py_eff = py + (yu_fl * arch if py >= 0 else -yd_fl * arch)
                y_vert = y0 + py_eff
                if ax < 0.48:
                    y_vert = min(y_vert, -0.352)
                ring.append(Vector((sx * ax, y_vert, zle + dz_le + pz)))
            if sx < 0:
                ring.reverse()
            kf_rings.append(ring)
        add_loft_rings(
            bm_kf,
            kf_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=False,
            uv_fn=lambda p, _cx: uv_wing_livery(min(0.84, abs(p.x)), (p.z - wing_planform(abs(p.x))[1]) / max(wing_planform(abs(p.x))[2], 0.2)),
        )
        bm_kf = apply_subsurf_to_bmesh(bm_kf, levels=1)
        uv_kf = bm_kf.loops.layers.uv.verify()
        for f in bm_kf.faces:
            for lp in f.loops:
                p = bl_to_rt(lp.vert.co)
                _, zle_w, ch_w, _ = wing_planform(abs(p.x))
                lp[uv_kf].uv = uv_wing_livery(min(0.84, abs(p.x)), (p.z - zle_w) / max(ch_w, 0.2))
        merge_bmesh(bm_fuse, bm_kf)

        # 3B. Single continuous watertight main wing spar box anchored cleanly inside belly (x = 0.26 -> 5.54)
        wing_xs = [
            0.26, 0.44, 0.60, 0.76, 0.96, 1.32, 1.85, 2.45, 2.98, 3.12,
            3.17, 3.21, 3.25, 3.48, 4.00, 4.60, 5.18, 5.38, 5.54,
        ]
        box_rings = []
        for ax in wing_xs:
            y0, zle, ch, thk = wing_planform(ax)
            profile = naca_2412_ring(ch, thk, n_per_side=18, start_t=0.0, end_t=0.73)
            ring = [
                Vector((sx * ax, min(y0 + py, -0.352) if ax < 0.48 else (y0 + py), zle + pz))
                for (pz, py) in profile
            ]
            if sx < 0:
                ring.reverse()
            box_rings.append(ring)
        add_loft_rings(
            bm_wings,
            box_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=False,
            uv_fn=lambda p, _cx: uv_wing_livery(abs(p.x), (p.z - wing_planform(abs(p.x))[1]) / max(wing_planform(abs(p.x))[2], 0.2)),
        )

        # Fixed trailing-edge root stub (0.24..0.86, buried cleanly into fuselage belly!), mid-wing stub, tip stub
        for xs_stub in ([0.24, 0.44, 0.60, 0.72, 0.86], [3.04, 3.09, 3.14], [5.24, 5.40, 5.54]):
            st_rings = []
            for ax in xs_stub:
                y0, zle, ch, thk = wing_planform(ax)
                prof = naca_2412_ring(ch, thk, n_per_side=12, start_t=0.70, end_t=1.00)
                ring = [
                    Vector((sx * ax, min(y0 + py, -0.352) if ax < 0.48 else (y0 + py), zle + pz))
                    for (pz, py) in prof
                ]
                if sx < 0:
                    ring.reverse()
                st_rings.append(ring)
            add_loft_rings(
                bm_wings,
                st_rings,
                mat_idx=0,
                cap_start=True,
                cap_end=True,
                uv_fn=lambda p, _cx: uv_wing_livery(abs(p.x), (p.z - wing_planform(abs(p.x))[1]) / max(wing_planform(abs(p.x))[2], 0.2)),
            )

        # 3C. Authentic Low-Profile 2024 Cirrus G7 `Spectra` Swept Wingtip (matches real N20GH & N410AS! Exact ±5.84 m = 11.68 m span!)
        y_tip, zle_tip, ch_tip, thk_tip = wing_planform(5.54)
        wl_stations = [
            (0.00, 0.000, 0.00, 1.00,  0.0),
            (0.08, 0.008, 0.05, 0.90,  8.0),
            (0.16, 0.024, 0.13, 0.74, 16.0),
            (0.23, 0.046, 0.23, 0.52, 24.0),
            (0.28, 0.068, 0.34, 0.28, 30.0),
            (0.30, 0.082, 0.43, 0.12, 34.0),
        ]
        wl_rings = []
        for dx, dy, dz, c_scale, cant_deg in wl_stations:
            prof = naca_2412_ring(ch_tip * c_scale, thk_tip * 0.82, n_per_side=16)
            cant = math.radians(cant_deg)
            ring = []
            for pz, py in prof:
                lx = sx * (5.54 + dx) - sx * py * math.sin(cant)
                ly = y_tip + dy + py * math.cos(cant)
                lz = zle_tip + dz + pz
                ring.append(Vector((lx, ly, lz)))
            if sx < 0:
                ring.reverse()
            wl_rings.append(ring)
        add_loft_rings(
            bm_wings,
            wl_rings,
            mat_idx=0,
            cap_start=False,
            cap_end=True,
            uv_fn=lambda p, _cx: uv_wing_livery(min(5.84, abs(p.x) + (p.y - y_tip) * 0.3), (p.z - zle_tip) / max(ch_tip, 0.2)),
        )

        # Flush Whelen `Spectra` Wingtip Halo LED Nav/Strobe Housing & Chrome Reflector Ribbon
        add_box_rt(bm_fuse, sx * 5.69, y_tip + 0.028, zle_tip + 0.145, 0.044, 0.030, 0.220, mat_idx=1, bevel_w=0.008)
        add_box_rt(bm_fuse, sx * 5.70, y_tip + 0.028, zle_tip + 0.145, 0.026, 0.020, 0.190, mat_idx=2, bevel_w=0.004)

        # Flush Leading-Edge Integrated LED Landing/Recognition Reflector Bay (ZERO boxy pod hanging below wing!)
        y_ll, zle_ll, _, _ = wing_planform(5.36)
        add_box_rt(bm_fuse, sx * 5.36, y_ll + 0.006, zle_ll + 0.026, 0.210, 0.036, 0.052, mat_idx=1, bevel_w=0.008)
        add_box_rt(bm_fuse, sx * 5.36, y_ll + 0.006, zle_ll + 0.018, 0.182, 0.026, 0.028, mat_idx=2, bevel_w=0.005)

        # 3x Crisp Aerodynamic Flap-Hinge Brackets / Canoes under each wing (matches N20GH!)
        for ax_ft in (1.22, 2.04, 2.86):
            y_ft, zle_ft, ch_ft, _ = wing_planform(ax_ft)
            z_ft = zle_ft + ch_ft * 0.72
            ft_rings = [
                [Vector((sx * (ax_ft - 0.010), y_ft - 0.015, z_ft - 0.14)), Vector((sx * (ax_ft + 0.010), y_ft - 0.015, z_ft - 0.14)),
                 Vector((sx * (ax_ft + 0.010), y_ft - 0.010, z_ft + 0.08)), Vector((sx * (ax_ft - 0.010), y_ft - 0.010, z_ft + 0.08))],
                [Vector((sx * (ax_ft - 0.006), y_ft - 0.115, z_ft - 0.01)), Vector((sx * (ax_ft + 0.006), y_ft - 0.115, z_ft - 0.01)),
                 Vector((sx * (ax_ft + 0.006), y_ft - 0.115, z_ft + 0.04)), Vector((sx * (ax_ft - 0.006), y_ft - 0.115, z_ft + 0.04))],
            ]
            add_loft_rings(bm_fuse, ft_rings, mat_idx=0, uv_fn=uv_pearl_white)

        # Flush Chrome Fuel Filler Cap on upper wing skin
        y_fc, zle_fc, ch_fc, _ = wing_planform(2.05)
        add_cyl_rt(bm_fuse, Vector((sx * 2.05, y_fc + 0.084, zle_fc + ch_fc * 0.34)), Vector((sx * 2.05, y_fc + 0.098, zle_fc + ch_fc * 0.34)), 0.040, 0.038, segs=20, mat_idx=2)

        # Fine Carbon Static Discharge Wicks on wingtip trailing edge
        for dx_w, dy_w, dz_w in [(0.14, 0.025, 0.12), (0.21, 0.048, 0.22), (0.27, 0.070, 0.33)]:
            add_cyl_rt(
                bm_fuse,
                Vector((sx * (5.54 + dx_w), y_tip + dy_w, zle_tip + ch_tip * 0.72 + dz_w)),
                Vector((sx * (5.54 + dx_w), y_tip + dy_w, zle_tip + ch_tip * 0.72 + dz_w + 0.12)),
                0.0028, 0.0014, segs=6, mat_idx=1,
            )

    build_wing_half(-1.0)
    build_wing_half(1.0)
    merge_bmesh(bm_fuse, bm_wings)

    # =========================================================================
    # 4. CONCAVE DORSAL FIN FILLET + SWEPT VERTICAL STABILIZER + H-TAIL + VOR ANTENNA
    # =========================================================================
    bm_tail = bmesh.new()
    # Official AFM Figure 1-1: graceful concave dorsal fillet flowing into tall swept vertical tail,
    # with explicit (y_s, zle_s, z_hinge, zte_ref, thk_s) so hinge & TE sweep cleanly backward at 15 deg!
    vfin_stations = [
        (0.24, 2.30, 3.92, 4.28, 0.62),
        (0.38, 2.90, 3.96, 4.32, 0.80),
        (0.50, 3.22, 4.00, 4.36, 0.92),
        (0.66, 3.44, 4.05, 4.42, 0.96),
        (0.92, 3.64, 4.13, 4.51, 0.94),
        (1.18, 3.83, 4.20, 4.60, 0.88),
        (1.42, 3.99, 4.27, 4.68, 0.80),
    ]
    vfin_rings = []
    for y_s, zle_s, zhi_s, zte_s, thk_s in vfin_stations:
        ch_full = zte_s - zle_s
        hinge_t = (zhi_s - zle_s) / max(ch_full, 0.2)
        prof = naca_0010_ring(ch_full, thk_s, n_per_side=16, start_t=0.0, end_t=hinge_t)
        vfin_rings.append([Vector((px, y_s, zle_s + pz)) for (pz, px) in prof])
    add_loft_rings(bm_tail, vfin_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_fuselage_livery)

    # Signature horizontal twin-rod chrome VOR dipole antenna on upper vertical stabilizer (matches real SR22T!)
    for sx_v in (-1.0, 1.0):
        add_cyl_rt(bm_tail, Vector((sx_v * 0.032, 1.35, 4.12)), Vector((sx_v * 0.16, 1.35, 4.46)), 0.0045, 0.0022, segs=8, mat_idx=2)

    # Horizontal Stabilizer (exact 3.97 m span, x = +-1.985 m, y = +0.21 m above wingtips)
    for sx in (-1.0, 1.0):
        ht_rings = []
        for ax, zle_h, zhi_h, zte_h, thk_h in [
            (0.04, 3.20, 3.86, 4.20, 1.18),
            (0.24, 3.24, 3.86, 4.18, 1.02),
            (0.80, 3.31, 3.86, 4.14, 0.94),
            (1.42, 3.39, 3.86, 4.09, 0.88),
            (1.92, 3.46, 3.86, 4.04, 0.76),
            (1.985, 3.52, 3.86, 4.00, 0.40),
        ]:
            ch_full = zte_h - zle_h
            ht_t = (zhi_h - zle_h) / max(ch_full, 0.2)
            prof = naca_0010_ring(ch_full, thk_h, n_per_side=14, start_t=0.0, end_t=ht_t)
            ring = [Vector((sx * ax, 0.21 + py, zle_h + pz)) for (pz, py) in prof]
            if sx < 0:
                ring.reverse()
            ht_rings.append(ring)
        add_loft_rings(
            bm_tail,
            ht_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=True,
            uv_fn=lambda p, _cx: uv_htail_livery(abs(p.x), (p.z - 3.20) / 1.02),
        )

    bm_tail = apply_subsurf_to_bmesh(bm_tail, levels=1)
    uv_t = bm_tail.loops.layers.uv.verify()
    for f in bm_tail.faces:
        face_cx = sum(bl_to_rt(lp.vert.co).x for lp in f.loops) / len(f.loops)
        face_ax = abs(face_cx)
        for lp in f.loops:
            p = bl_to_rt(lp.vert.co)
            if face_ax > 0.16:
                lp[uv_t].uv = uv_htail_livery(abs(p.x), (p.z - 3.20) / 1.02)
            else:
                lp[uv_t].uv = uv_fuselage_livery(p, face_cx)
    merge_bmesh(bm_fuse, bm_tail)

    # =========================================================================
    # 5. AUTHENTIC CIRRUS G7 LANDING GEAR + SHARK-NOSED SUBD TEARDROP WHEEL PANTS
    #    + BERINGER BRAKES + 5-GROOVE AVIATION TIRES (EXACT BOTTOM y = -1.180 m!)
    # =========================================================================
    def add_wheel_pant_and_tire(
        cx: float,
        axle_y: float,
        cz: float,
        tire_r: float,
        tire_w: float,
        pant_l: float,
        pant_w: float,
        pant_h: float,
        has_brake: bool = True,
    ):
        bm_t = bmesh.new()
        n_ring_t = 32
        tire_profile = [
            (-0.50, 0.56), (-0.48, 0.82), (-0.42, 0.96), (-0.30, 1.00),
            (-0.23, 1.00), (-0.20, 0.962), (-0.17, 1.00),
            (-0.09, 1.00), (-0.06, 0.962), (-0.03, 1.00),
            ( 0.03, 1.00), ( 0.06, 0.962), ( 0.09, 1.00),
            ( 0.17, 1.00), ( 0.20, 0.962), ( 0.23, 1.00),
            ( 0.30, 1.00), ( 0.42, 0.96), ( 0.48, 0.82), ( 0.50, 0.56),
        ]
        t_rings = []
        for x_frac, r_scale in tire_profile:
            t_rings.append([
                Vector((
                    cx + x_frac * tire_w,
                    axle_y + math.sin(2 * math.pi * k / n_ring_t) * tire_r * r_scale,
                    cz + math.cos(2 * math.pi * k / n_ring_t) * tire_r * r_scale,
                ))
                for k in range(n_ring_t)
            ])
        add_loft_rings(bm_t, t_rings, mat_idx=4, cap_start=True, cap_end=True)

        # Machined Beringer wheel hub & crimson dual-piston brake caliper
        add_cyl_rt(bm_t, Vector((cx - tire_w * 0.52, axle_y, cz)), Vector((cx + tire_w * 0.52, axle_y, cz)), tire_r * 0.54, tire_r * 0.54, segs=24, mat_idx=6 if has_brake else 2)
        add_cyl_rt(bm_t, Vector((cx - tire_w * 0.54, axle_y, cz)), Vector((cx + tire_w * 0.54, axle_y, cz)), tire_r * 0.26, tire_r * 0.26, segs=18, mat_idx=2)
        if has_brake:
            side_in = -1.0 if cx > 0 else 1.0
            bx = cx + side_in * (tire_w * 0.56)
            add_cyl_rt(bm_t, Vector((bx - 0.008, axle_y, cz)), Vector((bx + 0.008, axle_y, cz)), tire_r * 0.68, tire_r * 0.68, segs=24, mat_idx=2)
            add_box_rt(bm_t, bx, axle_y - 0.025, cz + tire_r * 0.44, 0.046, 0.092, 0.072, mat_idx=6, bevel_w=0.009)
        merge_bmesh(bm_fuse, bm_t)

        # Sleek Low-Drag Pointed-Tail Teardrop Wheel Pant hugging tire tightly (only bottom ~20% tire visible!)
        bm_wp = bmesh.new()
        py_center = axle_y + 0.032
        p_stations = [
            (-0.42, 0.05, 0.06, -0.012),  # Rounded aerodynamic nose cap
            (-0.36, 0.56, 0.58, -0.006),
            (-0.22, 0.90, 0.92,  0.000),
            (-0.04, 1.00, 1.00,  0.004),
            ( 0.14, 0.92, 0.94,  0.006),
            ( 0.34, 0.66, 0.68,  0.010),
            ( 0.52, 0.36, 0.38,  0.014),
            ( 0.66, 0.14, 0.16,  0.018),
            ( 0.72, 0.03, 0.04,  0.020),  # Sleek long pointed tailcone fairing!
        ]
        n_wp = 20
        p_rings = []
        for zf, ws, hs, yoff in p_stations:
            ring = []
            cutout_env = max(0.0, 1.0 - (zf / 0.28) ** 2)
            for k in range(n_wp):
                a = 2.0 * math.pi * k / n_wp
                lx = cx + math.sin(a) * (pant_w * 0.5) * ws
                cy_loc = math.cos(a) * (pant_h * 0.5) * hs
                bottom_arch = -pant_h * (0.38 - 0.12 * cutout_env)
                if cy_loc < bottom_arch:
                    cy_loc = bottom_arch + (cy_loc - bottom_arch) * 0.10
                ring.append(Vector((lx, py_center + yoff + cy_loc, cz + zf * pant_l)))
            p_rings.append(ring)

        bm_wp_rings = [[bm_wp.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in ring] for ring in p_rings]
        for i_r in range(len(bm_wp_rings) - 1):
            zf_mid = 0.5 * (p_stations[i_r][0] + p_stations[i_r + 1][0])
            for k in range(n_wp):
                kn = (k + 1) % n_wp
                in_cutout = (-0.25 < zf_mid < 0.22) and (7 <= k <= 12)
                f = bm_wp.faces.new((bm_wp_rings[i_r][k], bm_wp_rings[i_r][kn], bm_wp_rings[i_r + 1][kn], bm_wp_rings[i_r + 1][k]))
                f.material_index = 1 if in_cutout else 0

        vc_f = bm_wp.verts.new(rt_to_bl(cx, py_center - 0.012, cz - 0.43 * pant_l))
        vc_a = bm_wp.verts.new(rt_to_bl(cx, py_center + 0.020, cz + 0.73 * pant_l))
        for k in range(n_wp):
            kn = (k + 1) % n_wp
            bm_wp.faces.new((vc_f, bm_wp_rings[0][kn], bm_wp_rings[0][k])).material_index = 0
            bm_wp.faces.new((vc_a, bm_wp_rings[-1][k], bm_wp_rings[-1][kn])).material_index = 0

        bmesh.ops.remove_doubles(bm_wp, verts=bm_wp.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm_wp, faces=bm_wp.faces)
        bm_wp = apply_subsurf_to_bmesh(bm_wp, levels=1)
        uv_wp = bm_wp.loops.layers.uv.verify()
        for f in bm_wp.faces:
            for lp in f.loops:
                lp[uv_wp].uv = uv_wheel_pant(bl_to_rt(lp.vert.co), cz, pant_l, axle_y, pant_h)
        merge_bmesh(bm_fuse, bm_wp)

    # Nose Gear: Forward-raked (~38 deg, matching AFM Figure 1-1 & EC-ONS!) streamlined strut fairing
    # Exact tire bottom: axle_y (-1.015) - tire_r (0.165) = -1.180 m!
    add_wheel_pant_and_tire(0.0, -1.015, -2.30, tire_r=0.165, tire_w=0.110, pant_l=0.80, pant_w=0.210, pant_h=0.275, has_brake=False)
    bm_ng = bmesh.new()
    ng_rings = []
    for t_n in (0.0, 0.25, 0.60, 1.0):
        ny = -0.37 + (-0.87 - (-0.37)) * t_n
        nz = -1.84 + (-2.26 - (-1.84)) * t_n
        rx_n = 0.044 * (1.0 - 0.24 * t_n)
        rz_n = 0.078 * (1.0 - 0.24 * t_n)
        ng_rings.append([Vector((math.sin(2 * math.pi * k / 18) * rx_n, ny, nz + math.cos(2 * math.pi * k / 18) * rz_n)) for k in range(18)])
    add_loft_rings(bm_ng, ng_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white)
    add_cyl_rt(bm_ng, Vector((0.0, -0.84, -2.24)), Vector((0.0, -0.96, -2.29)), 0.022, 0.020, segs=18, mat_idx=2)
    add_cyl_rt(bm_ng, Vector((0.0, -0.84, -2.24)), Vector((0.0, -0.87, -2.25)), 0.034, 0.032, segs=18, mat_idx=1)
    for sx_f in (-1.0, 1.0):
        add_cyl_rt(bm_ng, Vector((0.0, -0.92, -2.28)), Vector((sx_f * 0.072, -1.01, -2.30)), 0.013, 0.010, segs=12, mat_idx=2)
    merge_bmesh(bm_fuse, bm_ng)

    # Main Landing Gear: Exact 2.80 m track (x = +-1.40 m), z = -0.16 m under wing spar (matches AFM Figure 1-1!)
    # Exact tire bottom: axle_y (-0.990) - tire_r (0.190) = -1.180 m!
    for sx in (-1.0, 1.0):
        add_wheel_pant_and_tire(sx * 1.40, -0.990, -0.16, tire_r=0.190, tire_w=0.140, pant_l=0.90, pant_w=0.242, pant_h=0.305, has_brake=True)

        bm_mlg = bmesh.new()
        leg_rings = []
        for idx_l in range(9):
            t_l = idx_l / 8.0
            bow = math.sin(t_l * math.pi) * 0.028
            lx = sx * (0.94 + (1.37 - 0.94) * t_l + bow)
            ly = -0.30 + (-0.88 - (-0.30)) * t_l
            lz = -0.22 + (-0.17 - (-0.22)) * t_l
            c_leg = 0.138 * (1.0 - 0.24 * t_l)
            w_leg = 0.036 * (1.0 - 0.20 * t_l)
            leg_rings.append([
                Vector((lx + math.sin(2 * math.pi * k / 18) * w_leg, ly, lz + math.cos(2 * math.pi * k / 18) * c_leg))
                for k in range(18)
            ])
        add_loft_rings(bm_mlg, leg_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white)

        # Flush upper wing-belly intersection cuff fairing
        rf_rings = []
        for dz_rf, rx_rf, ry_rf in [(-0.20, 0.016, 0.012), (-0.10, 0.080, 0.052), (0.02, 0.090, 0.058), (0.16, 0.060, 0.040), (0.28, 0.014, 0.010)]:
            rf_rings.append([
                Vector((sx * 0.95 + math.cos(2 * math.pi * k / 16) * rx_rf, -0.35 + math.sin(2 * math.pi * k / 16) * ry_rf, -0.21 + dz_rf))
                for k in range(16)
            ])
        add_loft_rings(bm_mlg, rf_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white)

        # Smooth ankle intersection cuff blending onto top-inboard shoulder of main wheel pant
        ak_rings = []
        for ty_a, rx_a, rz_a in [(0.00, 0.048, 0.140), (0.05, 0.040, 0.120), (0.11, 0.032, 0.098)]:
            ak_rings.append([
                Vector((sx * 1.37 + math.sin(2 * math.pi * k / 16) * rx_a, -0.88 + ty_a, -0.17 + math.cos(2 * math.pi * k / 16) * rz_a))
                for k in range(16)
            ])
        add_loft_rings(bm_mlg, ak_rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=uv_pearl_white)

        bm_mlg = apply_subsurf_to_bmesh(bm_mlg, levels=1)
        uv_ml = bm_mlg.loops.layers.uv.verify()
        for f in bm_mlg.faces:
            for lp in f.loops:
                lp[uv_ml].uv = uv_pearl_white(bl_to_rt(lp.vert.co))
        merge_bmesh(bm_fuse, bm_mlg)

    # Finalize `Fuselage_Body` & `Canopy_Glass`
    bmesh.ops.remove_doubles(bm_fuse, verts=bm_fuse.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_fuse, faces=bm_fuse.faces)
    mesh_fuse = bpy.data.meshes.new("Fuselage_Body")
    for m in fuse_mats:
        mesh_fuse.materials.append(m)
    bm_fuse.to_mesh(mesh_fuse)
    bm_fuse.free()
    set_mesh_smooth(mesh_fuse, 42.0)
    ob_fuse = bpy.data.objects.new("Fuselage_Body", mesh_fuse)
    scene.collection.objects.link(ob_fuse)
    nodes["Fuselage_Body"] = ob_fuse

    bmesh.ops.remove_doubles(bm_glass, verts=bm_glass.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_glass, faces=bm_glass.faces)
    mesh_glass = bpy.data.meshes.new("Canopy_Glass")
    mesh_glass.materials.append(mat_glass)
    bm_glass.to_mesh(mesh_glass)
    bm_glass.free()
    set_mesh_smooth(mesh_glass, 65.0)
    ob_glass = bpy.data.objects.new("Canopy_Glass", mesh_glass)
    scene.collection.objects.link(ob_glass)
    nodes["Canopy_Glass"] = ob_glass

    # =========================================================================
    # 6. PHOTOREAL 2024 CIRRUS SR22T G7 PERSPECTIVE TOUCH+ VIRTUAL COCKPIT
    #    - `Cockpit_Interior`: Sidewalls, Padded A-Pillars, Sun Visors, Compass,
    #      Wrap-Around Stitched Glareshield, Contoured 3K Carbon Panel, GMC 707,
    #      14" Perspective Touch+ Bezels & Knurled Knobs, MD302, Wemac Vents, Seats
    #    - `Cockpit_Pedestal_Bolster_GTC`: 2024 G7 Push-Button Start Bolster,
    #      Master Rockers, Chrome Toggle Switches, Dual GTC Touchscreens & Pedestal
    #      (Matches `scene.ts` `/pedestal|bolster|gtc/i` Cabin Radio click hotspot!)
    # =========================================================================
    cockpit_mats = [
        mat_leather,        # 0: Mat_CockpitLeather
        mat_panel,          # 1: Mat_CockpitPanel
        mat_cockpit_metal,  # 2: Mat_CockpitMetal
        mat_carbon,         # 3: Mat_FuselageCarbon
        mat_chrome,         # 4: Mat_ChromeMetal
        mat_backlight,      # 5: Mat_CockpitBacklight
        mat_accent_red,     # 6: Mat_AccentRed
        mat_accent_blue,    # 7: Mat_AccentBlue (Cirrus Blue LVL button!)
        mat_led_green,      # 8: Mat_LedGreen (GMC 707 active mode indicators!)
    ]
    bm_cockpit = bmesh.new()
    bm_ped = bmesh.new()

    # 6A. Sealed Cabin Floor Pan + Hull-Tapered Firewall Bulkhead (STRICTLY INSIDE lower belly curvature!)
    flr_rings = []
    for z_f, w_top_f, w_bot_f, y_f in [
        (-1.38, 0.56, 0.36, -0.30),
        (-1.05, 0.60, 0.40, -0.32),
        (-0.65, 0.61, 0.42, -0.33),
        ( 0.05, 0.60, 0.41, -0.33),
        ( 0.68, 0.52, 0.34, -0.30),
        ( 0.96, 0.42, 0.26, -0.26),
    ]:
        flr_rings.append([
            Vector((-w_top_f, 0.20, z_f)),
            Vector((-w_bot_f, y_f, z_f)),
            Vector(( w_bot_f, y_f, z_f)),
            Vector(( w_top_f, 0.20, z_f)),
            Vector(( w_top_f + 0.012, 0.20, z_f)),
            Vector(( w_bot_f + 0.010, y_f - 0.015, z_f)),
            Vector((-w_bot_f - 0.010, y_f - 0.015, z_f)),
            Vector((-w_top_f - 0.012, 0.20, z_f)),
        ])
    f_flr = add_loft_rings(bm_cockpit, flr_rings, mat_idx=0, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_flr, "obsidian", proj="top")

    # Hull-conformal tapered forward firewall (STRICTLY behind panel z <= -0.96) + under-bolster footwell closeout (y <= -0.055)
    fw_rings = []
    for z_fw in (-1.04, -0.96):
        fw_rings.append([
            Vector((-0.55,  0.20, z_fw)),
            Vector(( 0.55,  0.20, z_fw)),
            Vector(( 0.51, -0.06, z_fw)),
            Vector(( 0.39, -0.32, z_fw)),
            Vector((-0.39, -0.32, z_fw)),
            Vector((-0.51, -0.06, z_fw)),
        ])
    f_fw_blk = add_loft_rings(bm_cockpit, fw_rings, mat_idx=0, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_fw_blk, "obsidian", proj="front")

    kn_rings = []
    for z_kn in (-0.96, -0.80):
        kn_rings.append([
            Vector((-0.51, -0.055, z_kn)),
            Vector(( 0.51, -0.055, z_kn)),
            Vector(( 0.39, -0.320, z_kn)),
            Vector((-0.39, -0.320, z_kn)),
        ])
    f_kn_blk = add_loft_rings(bm_cockpit, kn_rings, mat_idx=0, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_kn_blk, "obsidian", proj="front")

    # Brushed-metal rudder pedals & toe brakes
    for sx in (-1.0, 1.0):
        for px_off in (-0.105, 0.105):
            px_p = sx * 0.24 + px_off
            add_cyl_rt(bm_cockpit, Vector((px_p, -0.31, -0.98)), Vector((px_p, -0.19, -0.92)), 0.009, 0.008, segs=10, mat_idx=4)
            add_box_rt(bm_cockpit, px_p, -0.21, -0.91, 0.068, 0.140, 0.014, mat_idx=2, rot_rt=Euler((math.radians(-18.0), 0.0, 0.0), "XYZ"), bevel_w=0.004)

    # 6B. Stowed Articulated Sun Visors + Sleek Upper-Bow Wet Magnetic Compass (strictly INSIDE roof arch!)
    for sx in (-1.0, 1.0):
        add_cyl_rt(bm_cockpit, Vector((sx * 0.24, 0.790, -0.68)), Vector((sx * 0.22, 0.774, -0.71)), 0.006, 0.005, segs=10, mat_idx=4)
        f_sv = add_box_rt(
            bm_cockpit, sx * 0.19, 0.774, -0.73, 0.20, 0.005, 0.072, mat_idx=3,
            rot_rt=Euler((math.radians(14.0), sx * math.radians(-8.0), sx * math.radians(-10.0)), "XYZ"),
            bevel_w=0.002,
        )
        assign_cockpit_quadrant_uv(bm_cockpit, f_sv, "obsidian", proj="top")

    # Sleek Streamlined Overhead Wet Magnetic Compass tucked high under center canopy arch
    add_cyl_rt(bm_cockpit, Vector((0.0, 0.812, -0.76)), Vector((0.0, 0.776, -0.79)), 0.007, 0.006, segs=12, mat_idx=2)
    f_cmp = add_box_rt(bm_cockpit, 0.0, 0.762, -0.802, 0.052, 0.030, 0.042, mat_idx=2, bevel_w=0.008, bevel_segs=3)
    assign_cockpit_quadrant_uv(bm_cockpit, f_cmp, "aluminum", proj="front")
    add_box_rt(bm_cockpit, 0.0, 0.761, -0.780, 0.034, 0.013, 0.003, mat_idx=3)
    add_box_rt(bm_cockpit, 0.0, 0.761, -0.778, 0.024, 0.0025, 0.002, mat_idx=5)

    # Overhead Headliner Console + Twin Gimbaled LED Map Lights + Red CAPS Parachute T-Handle
    f_oh = add_box_rt(bm_cockpit, 0.0, 0.812, -0.18, 0.17, 0.038, 0.46, mat_idx=0, bevel_w=0.014)
    assign_cockpit_quadrant_uv(bm_cockpit, f_oh, "obsidian", 2.4)
    add_box_rt(bm_cockpit, 0.0, 0.794, -0.18, 0.105, 0.014, 0.150, mat_idx=3, bevel_w=0.004)
    add_cyl_rt(bm_cockpit, Vector((0.0, 0.792, -0.18)), Vector((0.0, 0.762, -0.18)), 0.008, 0.008, segs=12, mat_idx=4)
    add_box_rt(bm_cockpit, 0.0, 0.758, -0.18, 0.096, 0.018, 0.024, mat_idx=6, bevel_w=0.006)
    for sx in (-1.0, 1.0):
        add_cyl_rt(bm_cockpit, Vector((sx * 0.048, 0.798, -0.34)), Vector((sx * 0.048, 0.786, -0.34)), 0.015, 0.013, segs=16, mat_idx=4)
        add_cyl_rt(bm_cockpit, Vector((sx * 0.048, 0.787, -0.34)), Vector((sx * 0.048, 0.784, -0.34)), 0.009, 0.009, segs=14, mat_idx=5)

    # 6C. WRAP-AROUND STITCHED-LEATHER GLARESHIELD BROW (Matches `cockpit_perspective.jpg`!)
    #     - Sweeps smoothly across the eyebrow (y = 0.362 m) AND curves down around BOTH left & right
    #       outer instrument panel wings (`y -> 0.075 m`) with a 3D double burnt-copper French-seam ribbon!
    #     - Forward deck slopes cleanly down to z = -1.50, y = 0.292 m FLUSH with windshield sill!
    def eval_gs_arch(u_arch: float) -> tuple[float, float, float]:
        """u_arch in [-1.0 .. +1.0]: -1/+1 = lower outer wrap ends (x=±0.595, y=0.078), 0 = top center (x=0, y=0.366)."""
        au = abs(u_arch)
        sgn = 1.0 if u_arch >= 0.0 else -1.0
        if au <= 0.74:
            tn = au / 0.74
            x = sgn * tn * 0.555
            y = 0.366 - 0.036 * (tn ** 2.1)
            z_lip = -0.842 + 0.046 * (tn ** 2.0)
        else:
            tw = (au - 0.74) / 0.26
            ang = tw * (math.pi * 0.48)
            x = sgn * (0.555 + 0.042 * math.sin(ang))
            y = 0.330 - 0.252 * (1.0 - math.cos(ang))
            z_lip = -0.796 + 0.022 * tw
        return x, y, z_lip

    bm_gs = bmesh.new()
    n_gs = 40
    gs_pts = [eval_gs_arch(-1.0 + 2.0 * (k / n_gs)) for k in range(n_gs + 1)]
    gs_rings = []
    stitch_rings = []
    for k, (xg, yg, z_lip) in enumerate(gs_pts):
        p_prv = Vector(gs_pts[max(0, k - 1)])
        p_nxt = Vector(gs_pts[min(n_gs, k + 1)])
        tang = (p_nxt - p_prv).normalized()
        # Outward normal of the brow arch in XY plane (pointing up at top, outward ±X on side drops)
        out_xy = Vector((-tang.y, tang.x, 0.0)).normalized()
        if out_xy.y < -0.2:
            out_xy = -out_xy

        ax_f = min(1.0, abs(xg) / 0.60)
        z_front = -1.50 + 0.26 * (ax_f ** 2.0)
        y_front = min(yg - 0.012, 0.336 - 0.030 * (ax_f ** 2.0))

        p_center = Vector((xg, yg, z_lip))
        ring = [
            p_center - out_xy * 0.034 + Vector((0.0, 0.0, -0.055)),
            p_center - out_xy * 0.024 + Vector((0.0, 0.0,  0.012)),
            p_center - out_xy * 0.008 + Vector((0.0, 0.0,  0.022)),
            p_center + out_xy * 0.010 + Vector((0.0, 0.0,  0.014)),
            p_center + out_xy * 0.016 + Vector((0.0, 0.0, -0.025)),
            Vector((xg * 1.01, 0.5 * (yg + y_front) + 0.004, 0.5 * (z_lip + z_front))),
            Vector((xg * 1.02, y_front, z_front)),
            Vector((xg * 1.01, y_front - 0.036, z_front + 0.03)),
        ]
        gs_rings.append(ring)

        # Dedicated French-Seam Double Burnt-Copper Stitch Ribbon sitting 3mm proud along rolled front brow lip!
        stitch_rings.append([
            p_center - out_xy * 0.011 + Vector((0.0, 0.0, 0.0235)),
            p_center - out_xy * 0.001 + Vector((0.0, 0.0, 0.0265)),
            p_center + out_xy * 0.009 + Vector((0.0, 0.0, 0.0210)),
            p_center + out_xy * 0.002 + Vector((0.0, 0.0, 0.0155)),
        ])

    add_loft_rings(bm_gs, gs_rings, mat_idx=0, cap_start=True, cap_end=True)
    bm_gs = apply_subsurf_to_bmesh(bm_gs, levels=1)
    assign_cockpit_quadrant_uv(bm_gs, bm_gs.faces, "obsidian", proj="top")
    merge_bmesh(bm_cockpit, bm_gs)

    # Map stitch_rings cleanly by exact cross-section vertex index onto V=[0.442..0.482] burnt-copper stitch band!
    bm_st = bmesh.new()
    uv_st = bm_st.loops.layers.uv.verify()
    st_bm_rings = [[bm_st.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in ring] for ring in stitch_rings]
    v_cross = [0.443, 0.456, 0.478, 0.462]
    for i_r in range(len(st_bm_rings) - 1):
        u_a = 0.53 + (i_r / max(1, len(st_bm_rings) - 1)) * 0.44
        u_b = 0.53 + ((i_r + 1) / max(1, len(st_bm_rings) - 1)) * 0.44
        for j_c in range(3):
            f = bm_st.faces.new((
                st_bm_rings[i_r][j_c],
                st_bm_rings[i_r][j_c + 1],
                st_bm_rings[i_r + 1][j_c + 1],
                st_bm_rings[i_r + 1][j_c],
            ))
            f.material_index = 0
            uvs_q = [(u_a, v_cross[j_c]), (u_a, v_cross[j_c + 1]), (u_b, v_cross[j_c + 1]), (u_b, v_cross[j_c])]
            for lp, uv_q in zip(f.loops, uvs_q):
                lp[uv_st].uv = uv_q
    merge_bmesh(bm_cockpit, bm_st)

    # Recessed windshield defroster louver slots on forward glareshield deck
    for sx in (-1.0, 1.0):
        add_box_rt(bm_cockpit, sx * 0.22, 0.346, -1.24, 0.24, 0.008, 0.042, mat_idx=3, rot_rt=Euler((math.radians(4.0), 0.0, 0.0), "XYZ"), bevel_w=0.002)

    # 6D. ARCH-CONTOURED 3K 2x2 TWILL CARBON INSTRUMENT PANEL (purely linear front UV = razor-crisp 3K weave!)
    panel_tilt = math.radians(-8.0)
    panel_rot = Euler((panel_tilt, 0.0, 0.0), "XYZ")
    m_pan_base = Matrix.Translation((0.0, 0.155, -0.922)) @ panel_rot.to_matrix().to_4x4()

    pan_rings = []
    for dz_p in (-0.022, 0.016):
        ring_p = []
        for kx in range(13):
            tx = -1.0 + 2.0 * (kx / 12.0)
            ring_p.append(m_pan_base @ Vector((tx * 0.575, -0.182, dz_p)))
        for kx in range(12, -1, -1):
            tx = -1.0 + 2.0 * (kx / 12.0)
            y_top_loc = 0.192 - 0.058 * (tx * tx)
            ring_p.append(m_pan_base @ Vector((tx * 0.568, y_top_loc, dz_p)))
        pan_rings.append(ring_p)
    f_pan = add_loft_rings(bm_cockpit, pan_rings, mat_idx=1, cap_start=True, cap_end=True)
    assign_cockpit_quadrant_uv(bm_cockpit, f_pan, "carbon", proj="front")

    # Sculpted Wemac Metallic Eyeball Air Vents (knurled gunmetal collar + spherical chrome ball + inner vanes!)
    def add_wemac_eyeball_vent(bm_dst: bmesh.types.BMesh, pos_rt: Vector, r_outer: float = 0.027):
        p_back = pos_rt + Vector((0.0, 0.0, -0.016))
        p_mid = pos_rt + Vector((0.0, 0.0, 0.004))
        p_front = pos_rt + Vector((0.0, 0.0, 0.012))
        add_knurled_knob_rt(bm_dst, p_back, p_mid, r_outer, teeth=24, flute_depth=0.05, mat_idx=2)
        # Spherical brushed chrome rotatable eyeball ring
        ball_rings = []
        for tz, rs in [(-0.004, 0.84), (0.003, 0.80), (0.009, 0.70), (0.013, 0.54)]:
            ball_rings.append([
                pos_rt + Vector((math.cos(2 * math.pi * k / 20) * r_outer * rs, math.sin(2 * math.pi * k / 20) * r_outer * rs, tz))
                for k in range(20)
            ])
        add_loft_rings(bm_dst, ball_rings, mat_idx=4, cap_start=False, cap_end=False)
        # Deep dark open air duct throat + 3 directional airflow louver vanes
        add_cyl_rt(bm_dst, p_back, p_front - Vector((0.0, 0.0, 0.003)), r_outer * 0.53, r_outer * 0.52, segs=18, mat_idx=3)
        for dv in (-0.0065, 0.0, 0.0065):
            add_box_rt(bm_dst, pos_rt.x, pos_rt.y + dv, pos_rt.z + 0.008, r_outer * 0.92, 0.0022, 0.012, mat_idx=2, bevel_w=0.0005)
        add_box_rt(bm_dst, pos_rt.x, pos_rt.y, pos_rt.z + 0.012, 0.004, r_outer * 0.78, 0.008, mat_idx=4, bevel_w=0.0008)

    for sx in (-1.0, 1.0):
        add_wemac_eyeball_vent(bm_cockpit, Vector((sx * 0.505, 0.215, -0.892)), r_outer=0.028)

    # 6E. SIGNATURE CIRRUS G7 EYEBROW `GMC 707` AUTOPILOT MODE CONTROLLER
    #     - Positioned cleanly at (x=-0.05, y=0.304, z=-0.882) under the raised glareshield arch!
    #     - Modeled beveled mode keys, active emerald-green status LEDs, ribbed pitch/VS wheel,
    #       knurled HDG/ALT/CRS encoders, and the iconic Cirrus Blue `LVL` button (`mat_idx=7`)!
    ap_rot = Euler((math.radians(-12.0), 0.0, 0.0), "XYZ")
    m_ap = Matrix.Translation((-0.05, 0.304, -0.884)) @ ap_rot.to_matrix().to_4x4()
    f_ap = add_box_rt(bm_cockpit, -0.05, 0.304, -0.884, 0.495, 0.044, 0.028, mat_idx=2, rot_rt=ap_rot, bevel_w=0.005)
    assign_cockpit_quadrant_uv(bm_cockpit, f_ap, "aluminum", 3.2)
    p_ap_face = m_ap @ Vector((0.0, 0.0, 0.013))
    add_box_rt(bm_cockpit, p_ap_face.x, p_ap_face.y, p_ap_face.z, 0.478, 0.034, 0.004, mat_idx=3, rot_rt=ap_rot)

    # 10 tactile dark mode keys + razor-thin backlit legend slits + active green mode LEDs on AP/NAV/YD/ALT
    active_ap_leds = {1, 3, 4, 6}
    for kb in range(10):
        lx_k = -0.215 + kb * 0.038 + (0.024 if kb >= 5 else 0.0)
        for row_i, ly_k in enumerate((0.0075, -0.0085)):
            if row_i == 1 and kb in (2, 5, 8):
                continue
            pk = m_ap @ Vector((lx_k, ly_k, 0.016))
            add_box_rt(bm_cockpit, pk.x, pk.y, pk.z, 0.018, 0.0095, 0.006, mat_idx=3, rot_rt=ap_rot, bevel_w=0.0012)
            pl = m_ap @ Vector((lx_k, ly_k, 0.0192))
            add_box_rt(bm_cockpit, pl.x, pl.y, pl.z, 0.011, 0.0022, 0.0015, mat_idx=5, rot_rt=ap_rot)
            if row_i == 0 and kb in active_ap_leds:
                pg = m_ap @ Vector((lx_k, ly_k + 0.0068, 0.0165))
                add_box_rt(bm_cockpit, pg.x, pg.y, pg.z, 0.009, 0.0022, 0.002, mat_idx=8, rot_rt=ap_rot)

    # Ribbed Pitch / Vertical-Speed (`NOSE UP / DN`) thumbwheel in center recessed slot
    p_vs_slot = m_ap @ Vector((-0.012, 0.0, 0.015))
    add_box_rt(bm_cockpit, p_vs_slot.x, p_vs_slot.y, p_vs_slot.z, 0.014, 0.028, 0.006, mat_idx=3, rot_rt=ap_rot)
    add_cyl_rt(bm_cockpit, m_ap @ Vector((-0.017, 0.0, 0.014)), m_ap @ Vector((-0.007, 0.0, 0.014)), 0.0125, 0.0125, segs=20, mat_idx=2)
    for wr in range(7):
        ang_w = -0.75 + wr * 0.25
        pw = m_ap @ Vector((-0.012, math.sin(ang_w) * 0.0125, 0.014 + math.cos(ang_w) * 0.0125))
        add_box_rt(bm_cockpit, pw.x, pw.y, pw.z, 0.0095, 0.0016, 0.0025, mat_idx=4, rot_rt=ap_rot)

    # Knurled HDG, CRS & ALT SEL rotary knobs on GMC 707
    for lx_kn in (-0.232, 0.022, 0.175):
        add_knurled_knob_rt(bm_cockpit, m_ap @ Vector((lx_kn, -0.002, 0.014)), m_ap @ Vector((lx_kn, -0.002, 0.030)), 0.0088, teeth=18, mat_idx=2)
        add_cyl_rt(bm_cockpit, m_ap @ Vector((lx_kn, -0.002, 0.029)), m_ap @ Vector((lx_kn, -0.002, 0.035)), 0.0058, 0.0052, segs=14, mat_idx=4)

    # Iconic Cirrus Blue `LVL` (Straight-and-Level) Emergency Recovery Button on right end of GMC 707!
    add_cyl_rt(bm_cockpit, m_ap @ Vector((0.222, 0.0, 0.014)), m_ap @ Vector((0.222, 0.0, 0.021)), 0.0105, 0.0098, segs=18, mat_idx=4)
    add_cyl_rt(bm_cockpit, m_ap @ Vector((0.222, 0.0, 0.017)), m_ap @ Vector((0.222, 0.0, 0.0235)), 0.0076, 0.0072, segs=18, mat_idx=7)

    # 6F. DUAL 14-INCH GARMIN PERSPECTIVE TOUCH+ BEZELS + TACTILE SOFTKEYS + 20-TOOTH KNURLED KNOBS
    SCREEN_W = 0.310
    SCREEN_H = 0.202
    SCREEN_Y = 0.156
    SCREEN_Z = -0.898
    PFD_X = -0.255
    MFD_X = 0.155

    def add_garmin_bezel(cx: float):
        bw = 0.020
        bh = 0.024
        m_panel = Matrix.Translation((cx, SCREEN_Y, SCREEN_Z)) @ panel_rot.to_matrix().to_4x4()

        def local_box(lx, ly, lz, sx_b, sy_b, sz_b, midx, bev=0.003, quad="aluminum"):
            p = m_panel @ Vector((lx, ly, lz))
            fs = add_box_rt(bm_cockpit, p.x, p.y, p.z, sx_b, sy_b, sz_b, mat_idx=midx, rot_rt=panel_rot, bevel_w=bev)
            if midx in (0, 1, 2):
                assign_cockpit_quadrant_uv(bm_cockpit, fs, quad, 3.0)
            return fs

        # Multi-stepped CNC dark-anodized outer frame + dark anti-glare inner shadow rebate
        local_box(0.0, SCREEN_H * 0.5 + bw * 0.5, 0.007, SCREEN_W + bw * 2.1, bw, 0.022, 2, 0.003, "aluminum")
        local_box(0.0, -(SCREEN_H * 0.5 + bh * 0.5), 0.007, SCREEN_W + bw * 2.1, bh, 0.022, 2, 0.003, "aluminum")
        local_box(-(SCREEN_W * 0.5 + bw * 0.52), -0.002, 0.007, bw * 1.05, SCREEN_H + bw + bh, 0.022, 2, 0.003, "aluminum")
        local_box((SCREEN_W * 0.5 + bw * 0.52), -0.002, 0.007, bw * 1.05, SCREEN_H + bw + bh, 0.022, 2, 0.003, "aluminum")
        # Crisp GARMIN top center logo bar & ambient photocell dot
        local_box(0.0, SCREEN_H * 0.5 + bw * 0.5, 0.0185, 0.032, 0.0032, 0.0015, 5, 0.0)
        # Dual SD-card slot recess on right bezel rail
        local_box(SCREEN_W * 0.5 + bw * 0.52, 0.022, 0.017, 0.005, 0.048, 0.004, 3, 0.0008)

        # 12 dark tactile softkeys along bottom bezel rail with razor-sharp backlit legend pips (NOT cyan cubes!)
        for k in range(12):
            kx = -SCREEN_W * 0.455 + k * (SCREEN_W * 0.91 / 11.0)
            local_box(kx, -(SCREEN_H * 0.5 + bh * 0.52), 0.0185, 0.0155, 0.0095, 0.0055, 3, 0.0012)
            local_box(kx, -(SCREEN_H * 0.5 + bh * 0.52) + 0.0022, 0.0215, 0.0085, 0.0020, 0.0012, 5, 0.0)

        # Dual-concentric 20-tooth knurled rotary knobs on outer bezel columns (authentic sizing!)
        for side_x in (-(SCREEN_W * 0.5 + bw * 0.52), (SCREEN_W * 0.5 + bw * 0.52)):
            for ky in (0.072, -0.068):
                p0 = m_panel @ Vector((side_x, ky, 0.014))
                p1 = m_panel @ Vector((side_x, ky, 0.027))
                p2 = m_panel @ Vector((side_x, ky, 0.036))
                add_knurled_knob_rt(bm_cockpit, p0, p1, 0.0082, teeth=20, flute_depth=0.08, mat_idx=3)
                add_knurled_knob_rt(bm_cockpit, p1, p2, 0.0054, teeth=16, flute_depth=0.07, mat_idx=2)
                add_cyl_rt(bm_cockpit, m_panel @ Vector((side_x, ky, 0.0355)), m_panel @ Vector((side_x, ky, 0.0372)), 0.0042, 0.0040, segs=14, mat_idx=4)

    add_garmin_bezel(PFD_X)
    add_garmin_bezel(MFD_X)

    # 6G. MID-CONTINENT `MD302` STANDBY ATTITUDE MODULE (Dual mini-LCD windows + horizon + knurled sync knob)
    m_stby = Matrix.Translation((0.418, 0.165, -0.896)) @ panel_rot.to_matrix().to_4x4()
    f_sb = add_box_rt(bm_cockpit, 0.418, 0.165, -0.896, 0.088, 0.088, 0.020, mat_idx=2, rot_rt=panel_rot, bevel_w=0.004)
    assign_cockpit_quadrant_uv(bm_cockpit, f_sb, "aluminum", 3.0)
    # Upper & lower high-contrast standby LCD windows
    for ly_w in (0.017, -0.016):
        pw = m_stby @ Vector((-0.004, ly_w, 0.010))
        add_box_rt(bm_cockpit, pw.x, pw.y, pw.z, 0.062, 0.026, 0.004, mat_idx=3, rot_rt=panel_rot)
    p_sky = m_stby @ Vector((-0.004, 0.023, 0.0122))
    add_box_rt(bm_cockpit, p_sky.x, p_sky.y, p_sky.z, 0.056, 0.011, 0.0015, mat_idx=7, rot_rt=panel_rot)
    p_hz = m_stby @ Vector((-0.004, 0.017, 0.0128))
    add_box_rt(bm_cockpit, p_hz.x, p_hz.y, p_hz.z, 0.056, 0.0020, 0.0015, mat_idx=5, rot_rt=panel_rot)
    for dy_t in (-0.011, -0.016, -0.021):
        p_tk = m_stby @ Vector((0.008, dy_t, 0.0125))
        add_box_rt(bm_cockpit, p_tk.x, p_tk.y, p_tk.z, 0.026, 0.0018, 0.0015, mat_idx=5, rot_rt=panel_rot)
    add_knurled_knob_rt(bm_cockpit, m_stby @ Vector((0.032, -0.030, 0.010)), m_stby @ Vector((0.032, -0.030, 0.024)), 0.0068, teeth=16, mat_idx=4)

    # 6H. AUTHENTIC 2024 G7 BOLSTER SWITCH PANEL & DUAL-GTC CENTER PEDESTAL (`Cockpit_Pedestal_Bolster_GTC`)
    #     - Molded leather bolster extending full cabin width (-0.61 .. +0.61) with recessed side-yoke sockets!
    #     - Left Pilot Group: Illuminated Push-Button `START/STOP`, Rotary Ignition Knob, Red Split Master
    #       BAT1/BAT2/ALT1/ALT2 + Avionics Rockers, and Chrome Bat-Handle Ice & Light Toggle Switches!
    #     - Center Slanted Pedestal: Dual Garmin `GTC` Touchscreen Controllers + Single-Lever Power Quadrant
    #       Gate + Red Fluted Mixture Lever + Airfoil Flap Lever + Auto-Fuel Selector + Stitched Armrest!
    f_bol = add_box_rt(bm_ped, 0.0, -0.048, -0.84, 1.12, 0.096, 0.16, mat_idx=0, bevel_w=0.018, bevel_segs=3)
    assign_cockpit_quadrant_uv(bm_ped, f_bol, "obsidian", proj="top")

    bol_rot = Euler((math.radians(-22.0), 0.0, 0.0), "XYZ")
    # Left Pilot Switch Sub-Panel
    m_swl = Matrix.Translation((-0.295, -0.010, -0.772)) @ bol_rot.to_matrix().to_4x4()
    f_swl = add_box_rt(bm_ped, -0.295, -0.010, -0.772, 0.340, 0.048, 0.022, mat_idx=2, rot_rt=bol_rot, bevel_w=0.004)
    assign_cockpit_quadrant_uv(bm_ped, f_swl, "aluminum", 3.2)

    # 1. 2024 Cirrus G7 Illuminated Push-Button `ENGINE START / STOP` + Electronic Ignition Selector!
    add_cyl_rt(bm_ped, m_swl @ Vector((-0.142, 0.002, 0.010)), m_swl @ Vector((-0.142, 0.002, 0.017)), 0.0145, 0.0135, segs=22, mat_idx=4)
    add_cyl_rt(bm_ped, m_swl @ Vector((-0.142, 0.002, 0.014)), m_swl @ Vector((-0.142, 0.002, 0.0185)), 0.0110, 0.0108, segs=20, mat_idx=8)  # Illuminated emerald ring!
    add_cyl_rt(bm_ped, m_swl @ Vector((-0.142, 0.002, 0.016)), m_swl @ Vector((-0.142, 0.002, 0.020)), 0.0092, 0.0090, segs=20, mat_idx=3)
    add_knurled_knob_rt(bm_ped, m_swl @ Vector((-0.104, 0.002, 0.010)), m_swl @ Vector((-0.104, 0.002, 0.023)), 0.0085, teeth=16, mat_idx=2)
    p_ig_ptr = m_swl @ Vector((-0.104, 0.005, 0.0235))
    add_box_rt(bm_ped, p_ig_ptr.x, p_ig_ptr.y, p_ig_ptr.z, 0.0025, 0.008, 0.002, mat_idx=5, rot_rt=bol_rot)

    # 2. Recessed Switch Guard + 4 Red Master Rockers (`BAT 2`, `BAT 1`, `ALT 1`, `ALT 2`) + `AVIONICS` Rocker
    p_rg = m_swl @ Vector((-0.026, 0.0, 0.012))
    add_box_rt(bm_ped, p_rg.x, p_rg.y, p_rg.z, 0.108, 0.032, 0.006, mat_idx=3, rot_rt=bol_rot, bevel_w=0.0015)
    rocker_Tilt = Euler((math.radians(-14.0), 0.0, 0.0), "XYZ")
    for idx_rk, lx_rk in enumerate((-0.068, -0.048, -0.028, -0.008, 0.016)):
        prk = m_swl @ Vector((lx_rk, -0.002, 0.0165))
        rk_mat = 6 if idx_rk < 4 else 2  # 4 crimson-red Master rockers + brushed gunmetal Avionics rocker!
        add_box_rt(bm_ped, prk.x, prk.y, prk.z, 0.0145, 0.023, 0.009, mat_idx=rk_mat, rot_rt=rocker_Tilt, bevel_w=0.002)
        plg = m_swl @ Vector((lx_rk, 0.017, 0.0125))
        add_box_rt(bm_ped, plg.x, plg.y, plg.z, 0.012, 0.0024, 0.0015, mat_idx=5, rot_rt=bol_rot)

    # 3. 5 Precision Chrome Bat-Handle Toggle Switches (`ICE`, `PITOT`, `NAV`, `STRB`, `LDG`) with hex nuts!
    for idx_tg in range(5):
        lx_tg = 0.052 + idx_tg * 0.024
        p_nut = m_swl @ Vector((lx_tg, -0.003, 0.011))
        p_col = m_swl @ Vector((lx_tg, -0.003, 0.016))
        p_tip = m_swl @ Vector((lx_tg, 0.006, 0.030))
        add_cyl_rt(bm_ped, p_nut, p_col, 0.0048, 0.0045, segs=6, mat_idx=2)   # Hex mounting nut!
        add_cyl_rt(bm_ped, p_col, p_tip, 0.0020, 0.0034, segs=12, mat_idx=4)  # Tapered chrome toggle bat!
        plg = m_swl @ Vector((lx_tg, 0.016, 0.0125))
        add_box_rt(bm_ped, plg.x, plg.y, plg.z, 0.014, 0.0024, 0.0015, mat_idx=5, rot_rt=bol_rot)

    # Right Bolster ECS Climate Rotary Dials + Guarded ELT + Dual USB-C Ports
    m_swr = Matrix.Translation((0.285, -0.010, -0.772)) @ bol_rot.to_matrix().to_4x4()
    f_swr = add_box_rt(bm_ped, 0.285, -0.010, -0.772, 0.280, 0.048, 0.022, mat_idx=2, rot_rt=bol_rot, bevel_w=0.004)
    assign_cockpit_quadrant_uv(bm_ped, f_swr, "aluminum", 3.2)
    for lx_cl in (-0.095, -0.040, 0.015):
        add_knurled_knob_rt(bm_ped, m_swr @ Vector((lx_cl, -0.001, 0.010)), m_swr @ Vector((lx_cl, -0.001, 0.024)), 0.0115, teeth=18, mat_idx=2)
        p_cl_ptr = m_swr @ Vector((lx_cl, 0.004, 0.0245))
        add_box_rt(bm_ped, p_cl_ptr.x, p_cl_ptr.y, p_cl_ptr.z, 0.0024, 0.009, 0.0018, mat_idx=5, rot_rt=bol_rot)
    # Guarded red ELT switch & dual USB-C ports
    p_elt = m_swr @ Vector((0.072, 0.0, 0.015))
    add_box_rt(bm_ped, p_elt.x, p_elt.y, p_elt.z, 0.018, 0.026, 0.010, mat_idx=6, rot_rt=bol_rot, bevel_w=0.002)
    for dy_u in (-0.007, 0.007):
        pu = m_swr @ Vector((0.112, dy_u, 0.012))
        add_box_rt(bm_ped, pu.x, pu.y, pu.z, 0.012, 0.0045, 0.004, mat_idx=3, rot_rt=bol_rot)

    # Lower Knee Wemac Eyeball Vents flanking the center pedestal (just like `cockpit_perspective.jpg`!)
    for sx_kv in (-0.155, 0.155):
        add_wemac_eyeball_vent(bm_ped, Vector((sx_kv, -0.052, -0.762)), r_outer=0.022)

    # Sculpted SubD Cirrus G7 Center Console Pedestal + Dual GTC Touchscreen Controllers + Power Quadrant
    bm_con = bmesh.new()
    con_rings = []
    for z_c, w_top_c, w_bot_c, y_top_c, y_bot_c in [
        (-0.84, 0.108, 0.132, -0.014, -0.33),
        (-0.68, 0.112, 0.136, -0.036, -0.33),
        (-0.46, 0.106, 0.130, -0.044, -0.33),
        (-0.18, 0.100, 0.124, -0.042, -0.33),
        ( 0.10, 0.094, 0.116, -0.075, -0.33),
    ]:
        con_rings.append([
            Vector((-w_bot_c, y_bot_c, z_c)),
            Vector((-w_top_c, y_top_c - 0.028, z_c)),
            Vector((-w_top_c * 0.80, y_top_c, z_c)),
            Vector(( w_top_c * 0.80, y_top_c, z_c)),
            Vector(( w_top_c, y_top_c - 0.028, z_c)),
            Vector(( w_bot_c, y_bot_c, z_c)),
        ])
    add_loft_rings(bm_con, con_rings, mat_idx=0, cap_start=True, cap_end=True)
    bm_con = apply_subsurf_to_bmesh(bm_con, levels=1)
    assign_cockpit_quadrant_uv(bm_con, bm_con.faces, "obsidian", 2.4)
    merge_bmesh(bm_ped, bm_con)

    # Slanted Upper Pedestal Dual Garmin `GTC` Touchscreen Controllers (signature 2024 G7 feature!)
    gtc_rot = Euler((math.radians(-42.0), 0.0, 0.0), "XYZ")
    m_gtc = Matrix.Translation((-0.02, -0.002, -0.748)) @ gtc_rot.to_matrix().to_4x4()
    f_gb = add_box_rt(bm_ped, -0.02, -0.002, -0.748, 0.195, 0.138, 0.022, mat_idx=2, rot_rt=gtc_rot, bevel_w=0.005)
    assign_cockpit_quadrant_uv(bm_ped, f_gb, "aluminum", 3.0)
    for sx_g in (-0.046, 0.046):
        pg_s = m_gtc @ Vector((sx_g, 0.010, 0.011))
        add_box_rt(bm_ped, pg_s.x, pg_s.y, pg_s.z, 0.078, 0.088, 0.004, mat_idx=3, rot_rt=gtc_rot, bevel_w=0.0015)
        # Subtle backlit GTC touchscreen status icon bar & dual concentric bottom rotary knobs
        pg_b = m_gtc @ Vector((sx_g, 0.044, 0.0135))
        add_box_rt(bm_ped, pg_b.x, pg_b.y, pg_b.z, 0.056, 0.0035, 0.0015, mat_idx=5, rot_rt=gtc_rot)
        pg_h = m_gtc @ Vector((sx_g, -0.022, 0.0135))
        add_box_rt(bm_ped, pg_h.x, pg_h.y, pg_h.z, 0.042, 0.0025, 0.0015, mat_idx=7, rot_rt=gtc_rot)
        for dx_k in (-0.022, 0.022):
            add_knurled_knob_rt(bm_ped, m_gtc @ Vector((sx_g + dx_k, -0.050, 0.011)), m_gtc @ Vector((sx_g + dx_k, -0.050, 0.024)), 0.0068, teeth=16, mat_idx=2)

    # 3K Carbon Quadrant Top Plate + Slotted Power & Mixture Tracks + Friction Collar + Flap & Fuel Controls
    f_cp = add_box_rt(bm_ped, 0.0, -0.040, -0.50, 0.176, 0.012, 0.36, mat_idx=1, bevel_w=0.004)
    assign_cockpit_quadrant_uv(bm_ped, f_cp, "carbon", 2.8)
    f_qg = add_box_rt(bm_ped, -0.006, -0.033, -0.555, 0.086, 0.008, 0.20, mat_idx=2, bevel_w=0.003)
    assign_cockpit_quadrant_uv(bm_ped, f_qg, "aluminum", 3.2)
    # Power track slot (x = -0.024) + Mixture track slot (x = +0.016) + backlit power scale ticks
    add_box_rt(bm_ped, -0.024, -0.030, -0.555, 0.012, 0.007, 0.165, mat_idx=3)
    add_box_rt(bm_ped,  0.016, -0.030, -0.555, 0.010, 0.007, 0.155, mat_idx=3)
    for kt in range(6):
        add_box_rt(bm_ped, -0.038, -0.0285, -0.62 + kt * 0.026, 0.008, 0.0015, 0.0022, mat_idx=5)
    # Knurled friction-lock wheel on right flank of power quadrant
    add_knurled_knob_rt(bm_ped, Vector((0.038, -0.034, -0.55)), Vector((0.048, -0.034, -0.55)), 0.018, teeth=20, mat_idx=2)

    # Companion Red Fluted Mixture Condition Lever (right slot of quadrant, x = +0.016)
    add_cyl_rt(bm_ped, Vector((0.016, -0.045, -0.55)), Vector((0.016, 0.048, -0.58)), 0.0055, 0.0050, segs=14, mat_idx=4)
    add_knurled_knob_rt(bm_ped, Vector((0.002, 0.050, -0.582)), Vector((0.030, 0.050, -0.582)), 0.0135, teeth=14, flute_depth=0.12, mat_idx=6)

    # 3-Position Airfoil-Shaped Flap Selector Lever (`UP / 50% / 100%`) + green UP LED
    add_box_rt(bm_ped, 0.062, -0.033, -0.50, 0.024, 0.006, 0.068, mat_idx=2, bevel_w=0.002)
    add_cyl_rt(bm_ped, Vector((0.062, -0.036, -0.51)), Vector((0.062, 0.004, -0.52)), 0.0045, 0.0040, segs=12, mat_idx=4)
    add_box_rt(bm_ped, 0.062, 0.006, -0.522, 0.034, 0.008, 0.024, mat_idx=4, bevel_w=0.003)
    add_box_rt(bm_ped, 0.078, -0.029, -0.522, 0.004, 0.002, 0.004, mat_idx=8)

    # 2024 G7 Automatic Fuel System Selector Dish & Crimson Guarded Selector Pointer
    add_cyl_rt(bm_ped, Vector((0.0, -0.040, -0.37)), Vector((0.0, -0.028, -0.37)), 0.038, 0.035, segs=24, mat_idx=2)
    add_cyl_rt(bm_ped, Vector((0.0, -0.032, -0.37)), Vector((0.0, -0.026, -0.37)), 0.030, 0.030, segs=22, mat_idx=3)
    add_box_rt(bm_ped, 0.0, -0.021, -0.37, 0.014, 0.014, 0.050, mat_idx=6, bevel_w=0.0035)
    add_box_rt(bm_ped, 0.0, -0.025, -0.398, 0.016, 0.002, 0.003, mat_idx=8)

    # Plush Stitched Saddle-Cognac / Obsidian Center Armrest Pad aft of Fuel Selector
    f_carm = add_box_rt(bm_ped, 0.0, -0.016, -0.11, 0.168, 0.046, 0.36, mat_idx=0, bevel_w=0.016, bevel_segs=3)
    assign_cockpit_quadrant_uv(bm_ped, f_carm, "tan_quilt", 2.6)

    # Sculpted Side Door Armrests + Chrome Grab Handles + Recessed Side-Yoke Accordion Boots
    for sx in (-1.0, 1.0):
        f_arm = add_box_rt(bm_cockpit, sx * 0.575, -0.058, -0.44, 0.110, 0.145, 0.64, mat_idx=0, bevel_w=0.024, bevel_segs=2)
        assign_cockpit_quadrant_uv(bm_cockpit, f_arm, "obsidian", 2.4)
        add_box_rt(bm_cockpit, sx * 0.592, 0.015, -0.34, 0.022, 0.016, 0.16, mat_idx=4, bevel_w=0.004)
        # Machined circular yoke socket bezel + 4-ribbed elastomer accordion boot
        add_cyl_rt(bm_cockpit, Vector((sx * 0.492, 0.038, -0.775)), Vector((sx * 0.492, 0.038, -0.758)), 0.046, 0.043, segs=24, mat_idx=2)
        for b_i in range(4):
            zb = -0.762 + b_i * 0.020
            add_cyl_rt(
                bm_cockpit,
                Vector((sx * 0.492, 0.038, zb)),
                Vector((sx * 0.492, 0.038, zb + 0.020)),
                0.036 - b_i * 0.0042,
                0.031 - b_i * 0.0042,
                segs=20,
                mat_idx=3,
            )

    # 6I. 4 LOOP-ALIGNED TWO-TONE DIAMOND-QUILTED COGNAC & OBSIDIAN LEATHER SEATS
    #     - Inner quad loops (j == 3) tagged `mat_idx=1` temporarily BEFORE SubD so the two-tone
    #       cognac-tan quilted insert vs obsidian bolster seam is 100% razor-clean (zero saw-tooth!)
    def add_luxury_seat(cx_s: float, cz_base: float, scale_w: float = 1.0, recline_deg: float = 15.0):
        bm_s = bmesh.new()
        w_c = 0.212 * scale_w
        cush_rings = []
        for tz, y_dip, h_bol in [
            (-0.23, 0.000, 0.014),
            (-0.16, 0.014, 0.050),
            ( 0.00, 0.004, 0.058),
            ( 0.15, -0.006, 0.046),
            ( 0.22, -0.010, 0.016),
        ]:
            zc = cz_base + tz
            cush_rings.append([
                Vector((cx_s - w_c * 1.02, -0.265, zc)),
                Vector((cx_s - w_c * 1.06, -0.195 + h_bol * 0.6, zc)),
                Vector((cx_s - w_c * 0.76, -0.168 + h_bol, zc)),
                Vector((cx_s - w_c * 0.54, -0.182 + y_dip, zc)),
                Vector((cx_s + w_c * 0.54, -0.182 + y_dip, zc)),
                Vector((cx_s + w_c * 0.76, -0.168 + h_bol, zc)),
                Vector((cx_s + w_c * 1.06, -0.195 + h_bol * 0.6, zc)),
                Vector((cx_s + w_c * 1.02, -0.265, zc)),
            ])
        f_cush = add_loft_rings(bm_s, cush_rings, mat_idx=0, cap_start=True, cap_end=True)

        rec = math.radians(recline_deg)
        m_bk = Matrix.Translation((cx_s, -0.17, cz_base + 0.20)) @ Euler((rec, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
        back_rings = []
        for ty, w_mul, z_cup, z_bol in [
            (0.00, 0.96,  0.000, 0.026),
            (0.14, 1.02, -0.016, 0.072),
            (0.32, 0.98, -0.018, 0.068),
            (0.48, 0.86, -0.010, 0.044),
            (0.56, 0.64,  0.004, 0.018),
        ]:
            wb = w_c * w_mul
            pts_loc = [
                Vector((-wb * 0.96, ty,  0.055)),
                Vector((-wb * 1.04, ty, -0.010 - z_bol * 0.5)),
                Vector((-wb * 0.74, ty, -0.042 - z_bol)),
                Vector((-wb * 0.52, ty, -0.028 - z_cup)),
                Vector(( wb * 0.52, ty, -0.028 - z_cup)),
                Vector(( wb * 0.74, ty, -0.042 - z_bol)),
                Vector(( wb * 1.04, ty, -0.010 - z_bol * 0.5)),
                Vector(( wb * 0.96, ty,  0.055)),
            ]
            back_rings.append([m_bk @ p for p in pts_loc])
        f_back = add_loft_rings(bm_s, back_rings, mat_idx=0, cap_start=True, cap_end=True)

        # Tag exact center quad strip (between vert 3 and vert 4) BEFORE SubD for razor-clean loop seam!
        for fg in (f_cush, f_back):
            for f in fg:
                if len(f.verts) == 4:
                    xs_f = [bl_to_rt(v.co).x - cx_s for v in f.verts]
                    zs_f = [bl_to_rt(v.co).z for v in f.verts]
                    if max(abs(x) for x in xs_f) <= w_c * 0.56:
                        # Front/top facing insert only (exclude underside/rear-back face!)
                        n_rt = bl_to_rt(f.normal)
                        if n_rt.y > 0.25 or n_rt.z < -0.25:
                            f.material_index = 99

        hr_rings = []
        for ty, wh, zh in [(0.58, 0.092, 0.032), (0.63, 0.114, 0.046), (0.70, 0.108, 0.044), (0.75, 0.078, 0.026)]:
            hr_rings.append([
                m_bk @ Vector((math.cos(2 * math.pi * k / 14) * wh, ty, -0.012 + math.sin(2 * math.pi * k / 14) * zh))
                for k in range(14)
            ])
        add_loft_rings(bm_s, hr_rings, mat_idx=0, cap_start=True, cap_end=True)

        bm_s = apply_subsurf_to_bmesh(bm_s, levels=2)
        tan_faces, obs_faces = [], []
        for f in bm_s.faces:
            if f.material_index == 99:
                f.material_index = 0
                tan_faces.append(f)
            else:
                f.material_index = 0
                obs_faces.append(f)
        assign_cockpit_quadrant_uv(bm_s, tan_faces, "tan_quilt", 2.2)
        assign_cockpit_quadrant_uv(bm_s, obs_faces, "obsidian", 2.4)
        merge_bmesh(bm_cockpit, bm_s)

        # Chrome headrest posts & 4-point inertia-reel shoulder harnesses
        for px in (-0.056, 0.056):
            add_cyl_rt(bm_cockpit, m_bk @ Vector((px, 0.52, 0.0)), m_bk @ Vector((px, 0.62, -0.005)), 0.0075, 0.0075, segs=10, mat_idx=4)
            p_st = m_bk @ Vector((px * 1.45, 0.34, -0.044))
            add_box_rt(bm_cockpit, p_st.x, p_st.y, p_st.z, 0.040, 0.38, 0.008, mat_idx=3, rot_rt=Euler((rec, 0.0, 0.0), "XYZ"), bevel_w=0.002)
            p_b = m_bk @ Vector((px * 1.35, 0.18, -0.050))
            add_box_rt(bm_cockpit, p_b.x, p_b.y, p_b.z, 0.046, 0.034, 0.012, mat_idx=4, rot_rt=Euler((rec, 0.0, 0.0), "XYZ"), bevel_w=0.002)

    add_luxury_seat(-0.27, -0.17, scale_w=1.00, recline_deg=15.0)
    add_luxury_seat( 0.27, -0.17, scale_w=1.00, recline_deg=15.0)
    add_luxury_seat(-0.26,  0.54, scale_w=0.94, recline_deg=16.0)
    add_luxury_seat( 0.26,  0.54, scale_w=0.94, recline_deg=16.0)

    # Finalize `Cockpit_Interior` and `Cockpit_Pedestal_Bolster_GTC`
    for c_name, bm_c_part in (("Cockpit_Interior", bm_cockpit), ("Cockpit_Pedestal_Bolster_GTC", bm_ped)):
        bmesh.ops.remove_doubles(bm_c_part, verts=bm_c_part.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm_c_part, faces=bm_c_part.faces)
        mesh_cp = bpy.data.meshes.new(c_name)
        for m in cockpit_mats:
            mesh_cp.materials.append(m)
        bm_c_part.to_mesh(mesh_cp)
        bm_c_part.free()
        set_mesh_smooth(mesh_cp, 42.0)
        ob_cp = bpy.data.objects.new(c_name, mesh_cp)
        scene.collection.objects.link(ob_cp)
        nodes[c_name] = ob_cp

    # --- Dual 14-inch G1000 NXi Display Quads (`MFD_PFD_Screen`, `MFD_Nav_Screen` — EXACT [0,1]x[0,1] UVs!) ---
    def build_g1000_screen(name: str, cx: float, mat: bpy.types.Material) -> bpy.types.Object:
        bm_s = bmesh.new()
        uv_s = bm_s.loops.layers.uv.verify()
        hw = SCREEN_W * 0.5
        hh = SCREEN_H * 0.5
        m_s = Matrix.Translation((cx, SCREEN_Y, SCREEN_Z + 0.002)) @ panel_rot.to_matrix().to_4x4()
        corners_rt = [
            m_s @ Vector((-hw, -hh, 0.0)),
            m_s @ Vector(( hw, -hh, 0.0)),
            m_s @ Vector(( hw,  hh, 0.0)),
            m_s @ Vector((-hw,  hh, 0.0)),
        ]
        uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
        verts = [bm_s.verts.new(rt_to_bl(p.x, p.y, p.z)) for p in corners_rt]
        f = bm_s.faces.new(verts)
        f.material_index = 0
        for lp, uv_pt in zip(f.loops, uvs):
            lp[uv_s].uv = uv_pt
        mesh_s = bpy.data.meshes.new(name)
        mesh_s.materials.append(mat)
        bm_s.to_mesh(mesh_s)
        bm_s.free()
        ob_s = bpy.data.objects.new(name, mesh_s)
        scene.collection.objects.link(ob_s)
        nodes[name] = ob_s
        return ob_s

    build_g1000_screen("MFD_PFD_Screen", PFD_X, mat_pfd)
    build_g1000_screen("MFD_Nav_Screen", MFD_X, mat_mfd)

    # --- Inward-Canted (28 deg) Sculpted Cirrus G7 Side-Yokes (`Yoke_L`, `Yoke_R` — Matches `cockpit_perspective.jpg`!) ---
    def build_side_yoke(name: str, sx: float) -> bpy.types.Object:
        # Materials: 0=Mat_ChromeMetal, 1=Mat_CockpitLeather, 2=Mat_CockpitMetal, 3=Mat_FuselageCarbon, 4=Mat_AccentRed
        bm_y = bmesh.new()
        # Curved polished chrome telescoping yoke shaft emerging cleanly from accordion boot
        shaft_rings = []
        for ts in np.linspace(0.0, 1.0, 8):
            sz_p = -0.075 + ts * 0.215
            sx_p = -sx * 0.042 * (ts ** 1.35)
            sy_p = 0.012 * (ts ** 1.5)
            rr = 0.0145 - 0.0012 * ts
            shaft_rings.append([
                Vector((sx_p + math.cos(2 * math.pi * k / 18) * rr, sy_p + math.sin(2 * math.pi * k / 18) * rr, sz_p))
                for k in range(18)
            ])
        add_loft_rings(bm_y, shaft_rings, mat_idx=0, cap_start=True, cap_end=True)

        # Inward-canted (~25 deg roll toward cabin centerline + -14 deg forward lean) so thumb crown faces UP toward Pilot_Eye_Anchor!
        cant_roll = sx * math.radians(25.0)
        rake_pitch = math.radians(-14.0)
        m_grip = (
            Matrix.Translation((-sx * 0.038, 0.010, 0.142))
            @ Euler((rake_pitch, 0.0, cant_roll), "XYZ").to_matrix().to_4x4()
        )

        bm_grip = bmesh.new()
        grip_stations = [
            (-0.036,  0.006, 0.019, 0.022, 0.022),
            (-0.016,  0.002, 0.017, 0.019, 0.021),
            ( 0.004,  0.000, 0.020, 0.023, 0.025),
            ( 0.024, -0.001, 0.019, 0.020, 0.026),
            ( 0.044,  0.000, 0.022, 0.024, 0.028),
            ( 0.064, -0.001, 0.020, 0.020, 0.027),
            ( 0.084,  0.001, 0.022, 0.024, 0.027),
            ( 0.104,  0.000, 0.020, 0.020, 0.026),
            ( 0.126,  0.004, 0.025, 0.027, 0.030),
            ( 0.146,  0.008, 0.025, 0.025, 0.028),
            ( 0.156,  0.010, 0.017, 0.017, 0.019),
        ]
        grip_rings = []
        for ly, lz_o, rx, rzf, rza in grip_stations:
            ring = []
            for k in range(16):
                a = 2.0 * math.pi * k / 16
                ca, sa = math.cos(a), math.sin(a)
                rz = rza if ca >= 0.0 else rzf
                ring.append(m_grip @ Vector((sa * rx, ly, lz_o + ca * rz)))
            grip_rings.append(ring)
        add_loft_rings(bm_grip, grip_rings, mat_idx=1, cap_start=True, cap_end=True)
        bm_grip = apply_subsurf_to_bmesh(bm_grip, levels=2)
        assign_cockpit_quadrant_uv(bm_grip, bm_grip.faces, "obsidian", proj="front")

        # Map rear spine of grip onto V=[0.444..0.480] burnt-copper double contrast stitch seam!
        uv_gp = bm_grip.loops.layers.uv.verify()
        inv_grip = m_grip.inverted()
        for f in bm_grip.faces:
            fc_loc = inv_grip @ bl_to_rt(f.calc_center_median())
            if abs(fc_loc.x) < 0.0075 and fc_loc.z > 0.012 and -0.030 < fc_loc.y < 0.135:
                for lp in f.loops:
                    pl = inv_grip @ bl_to_rt(lp.vert.co)
                    u_s = 0.56 + min(1.0, max(0.0, (pl.y + 0.04) / 0.18)) * 0.38
                    v_s = 0.462 + max(-1.0, min(1.0, pl.x / 0.014)) * 0.018
                    lp[uv_gp].uv = (u_s, v_s)
        merge_bmesh(bm_y, bm_grip)

        # Sculpted Angled Oval Thumb-Face Bezel Plate aimed directly toward Pilot_Eye_Anchor!
        m_crown = m_grip @ Matrix.Translation((0.0, 0.142, 0.018)) @ Euler((math.radians(-38.0), -sx * math.radians(12.0), 0.0), "XYZ").to_matrix().to_4x4()
        add_cyl_rt(bm_y, m_crown @ Vector((0.0, 0.0, -0.004)), m_crown @ Vector((0.0, 0.0, 0.004)), 0.020, 0.018, segs=20, mat_idx=2)
        # Conical 8-way ribbed Electric Pitch/Roll Trim Coolie-Hat Switch in lower-center of thumb crown
        add_cyl_rt(bm_y, m_crown @ Vector((0.0, -0.006, 0.003)), m_crown @ Vector((0.0, -0.006, 0.010)), 0.0045, 0.0082, segs=16, mat_idx=3)
        add_cyl_rt(bm_y, m_crown @ Vector((0.0, -0.006, 0.010)), m_crown @ Vector((0.0, -0.006, 0.0125)), 0.0082, 0.0055, segs=16, mat_idx=3)
        # Bright Crimson-Red `AP DISC` Circular Thumb Button above trim hat (exact `cockpit_perspective.jpg` layout!)
        add_cyl_rt(bm_y, m_crown @ Vector((-sx * 0.003, 0.009, 0.003)), m_crown @ Vector((-sx * 0.003, 0.009, 0.007)), 0.0058, 0.0054, segs=16, mat_idx=2)
        add_cyl_rt(bm_y, m_crown @ Vector((-sx * 0.003, 0.009, 0.005)), m_crown @ Vector((-sx * 0.003, 0.009, 0.011)), 0.0044, 0.0042, segs=16, mat_idx=4)
        # Forefinger PTT trigger switch on front index hollow
        p_ptt = m_grip @ Vector((0.0, 0.104, -0.022))
        add_box_rt(bm_y, p_ptt.x, p_ptt.y, p_ptt.z, 0.011, 0.018, 0.008, mat_idx=3, bevel_w=0.002)

        bmesh.ops.recalc_face_normals(bm_y, faces=bm_y.faces)
        mesh_y = bpy.data.meshes.new(name)
        for m in (mat_chrome, mat_leather, mat_cockpit_metal, mat_carbon, mat_accent_red):
            mesh_y.materials.append(m)
        bm_y.to_mesh(mesh_y)
        bm_y.free()
        set_mesh_smooth(mesh_y, 40.0)
        ob_y = bpy.data.objects.new(name, mesh_y)
        ob_y.location = rt_to_bl(sx * 0.492, 0.038, -0.665)
        scene.collection.objects.link(ob_y)
        nodes[name] = ob_y
        return ob_y

    build_side_yoke("Yoke_L", -1.0)
    build_side_yoke("Yoke_R",  1.0)

    # --- Vision-Jet-Inspired Sculpted Cirrus G7 Single-Movement Power Lever (`Throttle_Lever`) ---
    bm_th = bmesh.new()
    # Angled brushed-chrome flat/oval stalk + sculpted contoured leather & anodized T-handle + TOGA button
    add_cyl_rt(bm_th, Vector((0.0, 0.0, 0.0)), Vector((0.0, 0.118, -0.024)), 0.0075, 0.0068, segs=16, mat_idx=0)
    bm_th_h = bmesh.new()
    th_rings = []
    for tx_h, rx_y, rx_z, y_arc in [
        (-0.044, 0.013, 0.017, -0.003),
        (-0.032, 0.016, 0.022,  0.000),
        ( 0.000, 0.017, 0.024,  0.002),
        ( 0.032, 0.016, 0.022,  0.000),
        ( 0.044, 0.013, 0.017, -0.003),
    ]:
        th_rings.append([
            Vector((tx_h, 0.124 + y_arc + math.sin(2 * math.pi * k / 16) * rx_y, -0.026 + math.cos(2 * math.pi * k / 16) * rx_z))
            for k in range(16)
        ])
    add_loft_rings(bm_th_h, th_rings, mat_idx=1, cap_start=True, cap_end=True)
    bm_th_h = apply_subsurf_to_bmesh(bm_th_h, levels=1)
    assign_cockpit_quadrant_uv(bm_th_h, bm_th_h.faces, "obsidian", 3.6)
    merge_bmesh(bm_th, bm_th_h)
    # Brushed chrome front accent trim & left-tip TOGA Go-Around thumb button
    add_box_rt(bm_th, 0.0, 0.125, -0.048, 0.068, 0.010, 0.008, mat_idx=0, bevel_w=0.0025)
    add_cyl_rt(bm_th, Vector((-0.042, 0.122, -0.026)), Vector((-0.048, 0.122, -0.026)), 0.0065, 0.0060, segs=14, mat_idx=2)

    bmesh.ops.recalc_face_normals(bm_th, faces=bm_th.faces)
    mesh_th = bpy.data.meshes.new("Throttle_Lever")
    for m in (mat_chrome, mat_leather, mat_cockpit_metal):
        mesh_th.materials.append(m)
    bm_th.to_mesh(mesh_th)
    bm_th.free()
    set_mesh_smooth(mesh_th, 40.0)
    ob_th = bpy.data.objects.new("Throttle_Lever", mesh_th)
    ob_th.location = rt_to_bl(-0.024, -0.052, -0.555)
    scene.collection.objects.link(ob_th)
    nodes["Throttle_Lever"] = ob_th

    # =========================================================================
    # 7. ARTICULATED CONTROL SURFACES (EXACT HINGE PIVOTS + RUDDER HORN BALANCE!)
    # =========================================================================
    def build_wing_control_surface(name: str, sx: float, x0: float, x1: float, c_hinge: float) -> bpy.types.Object:
        x_mid = 0.5 * (x0 + x1)
        ym, zlem, chm, _ = wing_planform(x_mid)
        z_hinge_mid = zlem + chm * c_hinge

        mount_name = f"{name}_Mount"
        ob_mount = bpy.data.objects.new(mount_name, None)
        ob_mount.location = rt_to_bl(sx * x_mid, ym, z_hinge_mid)
        m_rot_rt = Matrix.Rotation(sx * dihedral_rad, 4, "Z")
        ob_mount.rotation_euler = mat_rt_to_bl(m_rot_rt).to_euler("XYZ")
        scene.collection.objects.link(ob_mount)

        bm_cs = bmesh.new()
        inv_mount_rt = Matrix.Rotation(-sx * dihedral_rad, 4, "Z") @ Matrix.Translation((-sx * x_mid, -ym, -z_hinge_mid))
        fwd_mount_rt = Matrix.Translation((sx * x_mid, ym, z_hinge_mid)) @ Matrix.Rotation(sx * dihedral_rad, 4, "Z")
        rings = []
        for ax in np.linspace(x0 + 0.006, x1 - 0.006, 12):
            y0, zle, ch, thk = wing_planform(float(ax))
            prof = naca_2412_ring(ch, thk, n_per_side=12, start_t=c_hinge - 0.008, end_t=1.0)
            ring = [inv_mount_rt @ Vector((sx * float(ax), y0 + py, zle + pz)) for (pz, py) in prof]
            if sx < 0:
                ring.reverse()
            rings.append(ring)

        def cs_uv(p_loc: Vector, _cx: float):
            pw = fwd_mount_rt @ p_loc
            ax_w = abs(pw.x)
            _, zle_w, ch_w, _ = wing_planform(ax_w)
            return uv_wing_livery(ax_w, (pw.z - zle_w) / max(ch_w, 0.2))

        add_loft_rings(bm_cs, rings, mat_idx=0, cap_start=True, cap_end=True, uv_fn=cs_uv)
        bmesh.ops.remove_doubles(bm_cs, verts=bm_cs.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm_cs, faces=bm_cs.faces)
        mesh_cs = bpy.data.meshes.new(name)
        mesh_cs.materials.append(mat_paint)
        bm_cs.to_mesh(mesh_cs)
        bm_cs.free()
        set_mesh_smooth(mesh_cs, 38.0)
        ob_cs = bpy.data.objects.new(name, mesh_cs)
        ob_cs.parent = ob_mount
        scene.collection.objects.link(ob_cs)
        nodes[name] = ob_cs
        return ob_cs

    build_wing_control_surface("Flap_L", -1.0, 0.86, 3.04, 0.72)
    build_wing_control_surface("Flap_R",  1.0, 0.86, 3.04, 0.72)
    build_wing_control_surface("Aileron_L", -1.0, 3.14, 5.24, 0.73)
    build_wing_control_surface("Aileron_R",  1.0, 3.14, 5.24, 0.73)

    # Elevator (exact hinge at y=0.21, z=3.86 matching 3.97 m H-tail + static discharge wicks)
    bm_el = bmesh.new()
    el_hinge_y, el_hinge_z = 0.21, 3.86
    for sx in (-1.0, 1.0):
        el_rings = []
        for ax, zle_h, zhi_h, zte_h, thk_h in [
            (0.08, 3.22, 3.86, 4.18, 1.02),
            (0.75, 3.30, 3.86, 4.14, 0.94),
            (1.38, 3.38, 3.86, 4.09, 0.88),
            (1.94, 3.46, 3.86, 4.04, 0.76),
        ]:
            ch_full = zte_h - zle_h
            ht_t = (zhi_h - zle_h) / max(ch_full, 0.2)
            prof = naca_0010_ring(ch_full, thk_h, n_per_side=12, start_t=ht_t - 0.012, end_t=1.0)
            ring = [Vector((sx * ax, py, zle_h + pz - el_hinge_z)) for (pz, py) in prof]
            if sx < 0:
                ring.reverse()
            el_rings.append(ring)
        add_loft_rings(
            bm_el,
            el_rings,
            mat_idx=0,
            cap_start=True,
            cap_end=True,
            uv_fn=lambda p, _cx: uv_htail_livery(abs(p.x), (p.z + el_hinge_z - 3.20) / 1.02),
        )
        for ax_ew in (1.56, 1.88):
            add_cyl_rt(bm_el, Vector((sx * ax_ew, 0.0, 0.20)), Vector((sx * ax_ew, 0.0, 0.31)), 0.0024, 0.0012, segs=6, mat_idx=0)
    bmesh.ops.remove_doubles(bm_el, verts=bm_el.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_el, faces=bm_el.faces)
    mesh_el = bpy.data.meshes.new("Elevator")
    mesh_el.materials.append(mat_paint)
    bm_el.to_mesh(mesh_el)
    bm_el.free()
    set_mesh_smooth(mesh_el, 38.0)
    ob_el = bpy.data.objects.new("Elevator", mesh_el)
    ob_el.location = rt_to_bl(0.0, el_hinge_y, el_hinge_z)
    scene.collection.objects.link(ob_el)
    nodes["Elevator"] = ob_el

    # Swept Rudder WITH Authentic Cirrus Upper Aerodynamic Balance Horn Cap (y = 0.00 -> 1.555 m, TE = 4.76 m -> exact 7.92 m!)
    rud_y0, rud_z0 = 0.14, 3.89
    rud_y1, rud_z1 = 1.42, 4.27
    rud_sweep_rad = math.atan2(rud_z1 - rud_z0, rud_y1 - rud_y0)
    ob_rud_mount = bpy.data.objects.new("Rudder_Mount", None)
    ob_rud_mount.location = rt_to_bl(0.0, rud_y0, rud_z0)
    ob_rud_mount.rotation_euler = mat_rt_to_bl(Matrix.Rotation(rud_sweep_rad, 4, "X")).to_euler("XYZ")
    scene.collection.objects.link(ob_rud_mount)

    inv_rud_rt = Matrix.Rotation(-rud_sweep_rad, 4, "X") @ Matrix.Translation((0.0, -rud_y0, -rud_z0))
    fwd_rud_rt = Matrix.Translation((0.0, rud_y0, rud_z0)) @ Matrix.Rotation(rud_sweep_rad, 4, "X")
    bm_rud = bmesh.new()
    rud_stations = [
        # Explicit (y_s, zle_ref, z_hinge, z_te, thk_s) -> crisp straight 15-deg swept-back trailing edge!
        (0.00, 3.06, 3.86, 4.18, 0.72),
        (0.14, 3.10, 3.89, 4.25, 0.84),
        (0.38, 3.18, 3.96, 4.33, 0.92),
        (0.66, 3.44, 4.05, 4.43, 0.96),
        (0.92, 3.64, 4.13, 4.52, 0.94),
        (1.18, 3.83, 4.20, 4.60, 0.88),
        (1.415, 3.99, 4.27, 4.68, 0.80),
    ]
    rud_rings = []
    for y_s, zle_s, zhi_s, zte_s, thk_s in rud_stations:
        ch_full = zte_s - zle_s
        st_t = max(0.35, (zhi_s - zle_s) / max(ch_full, 0.2) - 0.015)
        prof = naca_0010_ring(ch_full, thk_s, n_per_side=12, start_t=st_t, end_t=1.0)
        rud_rings.append([inv_rud_rt @ Vector((px, y_s, zle_s + pz)) for (pz, px) in prof])
    add_loft_rings(
        bm_rud,
        rud_rings,
        mat_idx=0,
        cap_start=True,
        cap_end=True,
        uv_fn=lambda p, cx: uv_fuselage_livery(fwd_rud_rt @ p, (fwd_rud_rt @ Vector((cx, 0.0, 0.0))).x),
    )
    # Upper aerodynamic rudder balance horn cap (rounded leading nose + sleek flat top at y = 1.555 m, TE = 4.74 m)
    horn_rings = []
    for y_h, zle_h, zte_h, thk_h in [
        (1.422, 3.995, 4.685, 0.80),
        (1.475, 4.045, 4.712, 0.72),
        (1.525, 4.115, 4.732, 0.50),
        (1.555, 4.205, 4.740, 0.20),
    ]:
        prof = naca_0010_ring(zte_h - zle_h, thk_h, n_per_side=14, start_t=0.0, end_t=1.0)
        horn_rings.append([inv_rud_rt @ Vector((px, y_h, zle_h + pz)) for (pz, px) in prof])
    add_loft_rings(
        bm_rud,
        horn_rings,
        mat_idx=0,
        cap_start=True,
        cap_end=True,
        uv_fn=lambda p, cx: uv_fuselage_livery(fwd_rud_rt @ p, (fwd_rud_rt @ Vector((cx, 0.0, 0.0))).x),
    )

    bmesh.ops.remove_doubles(bm_rud, verts=bm_rud.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_rud, faces=bm_rud.faces)
    mesh_rud = bpy.data.meshes.new("Rudder")
    mesh_rud.materials.append(mat_paint)
    bm_rud.to_mesh(mesh_rud)
    bm_rud.free()
    set_mesh_smooth(mesh_rud, 38.0)
    ob_rud = bpy.data.objects.new("Rudder", mesh_rud)
    ob_rud.parent = ob_rud_mount
    scene.collection.objects.link(ob_rud)
    nodes["Rudder"] = ob_rud

    # =========================================================================
    # 8. HARTZELL 3-BLADE COMPOSITE SCIMITAR PROPELLER (`Prop_Hub` + `Prop_BlurDisk`)
    #    Exact 78" (1.98 m) diameter, spinner tip at z = -3.12 m -> exact 7.92 m overall length!
    # =========================================================================
    PROP_Y = 0.02
    PROP_Z = -2.78

    bm_prop = bmesh.new()
    sp_rings = []
    for k_z in range(22):
        t = k_z / 21.0
        zl = 0.018 - 0.358 * t
        r = max(0.003, 0.214 * math.sqrt(max(0.0, 1.0 - (t ** 1.68))))
        sp_rings.append([Vector((math.cos(2 * math.pi * j / 40) * r, math.sin(2 * math.pi * j / 40) * r, zl)) for j in range(40)])
    add_loft_rings(bm_prop, sp_rings, mat_idx=0, cap_start=True, cap_end=True)
    add_cyl_rt(bm_prop, Vector((0.0, 0.0, 0.014)), Vector((0.0, 0.0, 0.026)), 0.215, 0.213, segs=40, mat_idx=0)
    for b_idx in range(3):
        az = b_idx * (2.0 * math.pi / 3.0) + math.radians(28.0)
        ca, sa = math.cos(az), math.sin(az)
        add_cyl_rt(bm_prop, Vector((ca * 0.14, sa * 0.14, -0.056)), Vector((ca * 0.216, sa * 0.216, -0.056)), 0.045, 0.036, segs=20, mat_idx=0)

    for b_idx in range(3):
        az = b_idx * (2.0 * math.pi / 3.0) + math.radians(28.0)
        ca, sa = math.cos(az), math.sin(az)
        blade_stations = [
            (0.15, 0.068, 0.36, 41.0,  0.000),
            (0.24, 0.122, 0.24, 34.5,  0.014),
            (0.38, 0.162, 0.15, 27.5,  0.032),
            (0.56, 0.160, 0.10, 21.5,  0.028),
            (0.74, 0.136, 0.08, 17.0,  0.006),
            (0.88, 0.104, 0.065, 14.5, -0.024),
            (0.95, 0.072, 0.055, 13.0, -0.042),
            (0.990, 0.030, 0.042, 12.0, -0.054),
        ]
        rings_b = []
        for r_b, ch_b, thk_b, pitch_d, swp in blade_stations:
            prof = naca_0010_ring(ch_b, thk_b / 0.10, n_per_side=14)
            pr = math.radians(pitch_d)
            cp, sp_s = math.cos(pr), math.sin(pr)
            ring = []
            for pz_c, py_c in prof:
                lc = pz_c - ch_b * 0.35
                tang = lc * cp - py_c * sp_s + swp
                axial = -(lc * sp_s + py_c * cp) - 0.056
                ring.append(Vector((r_b * ca - tang * sa, r_b * sa + tang * ca, axial)))
            rings_b.append(ring)
        add_loft_rings(bm_prop, rings_b, mat_idx=1, cap_start=True, cap_end=True)

    bmesh.ops.remove_doubles(bm_prop, verts=bm_prop.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm_prop, faces=bm_prop.faces)
    mesh_prop = bpy.data.meshes.new("Prop_Hub")
    for m in (mat_chrome, mat_prop_blade):
        mesh_prop.materials.append(m)
    bm_prop.to_mesh(mesh_prop)
    bm_prop.free()
    set_mesh_smooth(mesh_prop, 42.0)
    ob_prop = bpy.data.objects.new("Prop_Hub", mesh_prop)
    ob_prop.location = rt_to_bl(0.0, PROP_Y, PROP_Z)
    scene.collection.objects.link(ob_prop)
    nodes["Prop_Hub"] = ob_prop

    bm_bd = bmesh.new()
    uv_bd = bm_bd.loops.layers.uv.verify()
    r_in, r_out, n_bd = 0.18, 0.990, 64
    in_verts, out_verts = [], []
    for j in range(n_bd):
        a = 2.0 * math.pi * j / n_bd
        ca, sa = math.cos(a), math.sin(a)
        in_verts.append(bm_bd.verts.new(rt_to_bl(ca * r_in, sa * r_in, 0.0)))
        out_verts.append(bm_bd.verts.new(rt_to_bl(ca * r_out, sa * r_out, 0.0)))
    for j in range(n_bd):
        jn = (j + 1) % n_bd
        f = bm_bd.faces.new((in_verts[j], out_verts[j], out_verts[jn], in_verts[jn]))
        f.material_index = 0
        for lp in f.loops:
            p_rt = bl_to_rt(lp.vert.co)
            lp[uv_bd].uv = (0.5 + (p_rt.x / r_out) * 0.5, 0.5 + (p_rt.y / r_out) * 0.5)
    bmesh.ops.recalc_face_normals(bm_bd, faces=bm_bd.faces)
    mesh_bd = bpy.data.meshes.new("Prop_BlurDisk")
    mesh_bd.materials.append(mat_prop_blur)
    bm_bd.to_mesh(mesh_bd)
    bm_bd.free()
    set_mesh_smooth(mesh_bd, 60.0)
    ob_bd = bpy.data.objects.new("Prop_BlurDisk", mesh_bd)
    ob_bd.location = rt_to_bl(0.0, PROP_Y, PROP_Z - 0.056)
    scene.collection.objects.link(ob_bd)
    nodes["Prop_BlurDisk"] = ob_bd

    # =========================================================================
    # 9. FLUSH WHELEN `SPECTRA` HALO WINGTIP NAV/STROBE & LEADING-EDGE LANDING LIGHTS
    # =========================================================================
    def build_light_lens(name: str, pos_rt: Vector, sx_l: float, sy_l: float, sz_l: float, mat: bpy.types.Material) -> bpy.types.Object:
        bm_l = bmesh.new()
        ret = bmesh.ops.create_icosphere(bm_l, subdivisions=2, radius=1.0)
        for v in ret["verts"]:
            v.co = rt_to_bl(v.co.x * sx_l, v.co.y * sy_l, v.co.z * sz_l)
        mesh_l = bpy.data.meshes.new(name)
        mesh_l.materials.append(mat)
        bm_l.to_mesh(mesh_l)
        bm_l.free()
        set_mesh_smooth(mesh_l, 60.0)
        ob_l = bpy.data.objects.new(name, mesh_l)
        ob_l.location = rt_to_bl(pos_rt.x, pos_rt.y, pos_rt.z)
        scene.collection.objects.link(ob_l)
        nodes[name] = ob_l
        return ob_l

    y_wt, zle_wt, _, _ = wing_planform(5.54)
    build_light_lens("NavLight_Port", Vector((-5.71, y_wt + 0.028, zle_wt + 0.145)), 0.024, 0.014, 0.090, mat_nav_red)
    build_light_lens("NavLight_Stbd", Vector(( 5.71, y_wt + 0.028, zle_wt + 0.145)), 0.024, 0.014, 0.090, mat_nav_green)
    build_light_lens("NavLight_Tail", Vector((0.0, 0.115, 4.35)), 0.018, 0.018, 0.030, mat_nav_white)

    y_ll, zle_ll, _, _ = wing_planform(5.36)
    build_light_lens("LandingLight_L", Vector((-5.36, y_ll + 0.006, zle_ll + 0.004)), 0.084, 0.015, 0.018, mat_landing)
    build_light_lens("LandingLight_R", Vector(( 5.36, y_ll + 0.006, zle_ll + 0.004)), 0.084, 0.015, 0.018, mat_landing)

    # =========================================================================
    # 10. `Pilot_Eye_Anchor` + CALIBRATED LINEAR VERTEX AO/CAVITY BAKE
    # =========================================================================
    ob_eye = bpy.data.objects.new("Pilot_Eye_Anchor", None)
    ob_eye.empty_display_type = "PLAIN_AXES"
    ob_eye.empty_display_size = 0.12
    # Exact pilot eye origin framing dual 14" Perspective Touch+ screens, GMC 707 eyebrow strip,
    # wrap-around stitched glareshield, inward-canted Cirrus side-yoke, bolster, GTCs & unobstructed windshield!
    ob_eye.location = rt_to_bl(-0.255, 0.466, -0.045)
    scene.collection.objects.link(ob_eye)
    nodes["Pilot_Eye_Anchor"] = ob_eye

    bpy.context.view_layer.update()
    skip_ao = {
        "Canopy_Glass", "Prop_BlurDisk", "MFD_PFD_Screen", "MFD_Nav_Screen",
        "NavLight_Port", "NavLight_Stbd", "NavLight_Tail", "LandingLight_L", "LandingLight_R",
    }
    for name, ob in nodes.items():
        if ob.type == "MESH" and name not in skip_ao:
            is_int = name in ("Cockpit_Interior", "Cockpit_Pedestal_Bolster_GTC", "Yoke_L", "Yoke_R", "Throttle_Lever")
            dist = 0.45 if is_int else 0.80
            flr = 0.68 if is_int else 0.50
            bake_ao_cavity_on_object(ob, rays=14, max_dist=dist, floor=flr, cavity=0.10)

    return nodes


# =============================================================================
# PART D — EXPORT DRACO GLB + 4x 1920x1080 BLENDER EEVEE VERIFICATION RENDERS
# =============================================================================
def export_draco_glb(out_path: str) -> None:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_materials="EXPORT",
        export_image_format="NONE",
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=8,
    )


def create_mock_g1000_preview_webp(kind: str, tmp_dir: str) -> str:
    w, h = 640, 420
    img = np.zeros((h, w, 3), dtype=np.uint8)
    if kind == "pfd":
        img[: h // 2, :] = (22, 102, 208)
        img[h // 2 :, :] = (110, 68, 34)
        img[h // 2 - 2 : h // 2 + 2, :] = (248, 250, 255)
        for dy in (-88, -44, 44, 88):
            img[h // 2 + dy - 1 : h // 2 + dy + 2, w // 2 - 52 : w // 2 + 52] = (238, 244, 255)
        img[h // 2 - 4 : h // 2 + 4, w // 2 - 34 : w // 2 + 34] = (255, 212, 24)
        img[36 : h - 40, 16:104] = (14, 20, 30)
        img[36 : h - 40, w - 104 : w - 16] = (14, 20, 30)
        for ty in range(48, h - 52, 26):
            img[ty : ty + 3, 76:102] = (210, 224, 238)
            img[ty : ty + 3, w - 102 : w - 76] = (210, 224, 238)
        img[h // 2 - 15 : h // 2 + 15, 16:104] = (12, 148, 192)
        img[h // 2 - 15 : h // 2 + 15, w - 104 : w - 16] = (12, 148, 192)
        img[:30, :] = (12, 16, 24)
        img[8:22, 180:460] = (46, 226, 114)
        img[h - 30 :, :] = (12, 16, 24)
        yy, xx = np.ogrid[:h, :w]
        dist = np.sqrt((xx - w // 2) ** 2 + (yy - (h - 96)) ** 2)
        img[(dist <= 58)] = (14, 20, 30)
        img[(dist > 55) & (dist < 60)] = (232, 240, 248)
        img[(np.abs(xx - w // 2) < 2) & (yy > h - 152) & (yy < h - 40)] = (248, 62, 215)
    else:
        img[:, :] = (20, 50, 38)
        yy, xx = np.ogrid[:h, :w]
        elev = np.sin(xx * 0.015) * np.cos(yy * 0.018) + np.sin((xx + yy) * 0.01)
        img[elev > 0.35] = (56, 84, 50)
        img[elev > 0.85] = (134, 112, 82)
        img[elev < -0.45] = (16, 60, 114)
        img[:, :142] = (12, 16, 22)
        for idx_g, gy in enumerate([60, 122, 184, 246, 308]):
            img[gy : gy + 15, 16:124] = (36, 44, 54)
            fill_w = 64 + (idx_g * 13) % 44
            img[gy : gy + 15, 16 : 16 + fill_w] = (42, 224, 118)
        for t in range(380):
            mx = 195 + int(t * 0.92)
            my = h - 42 - int(t * 0.86)
            if 0 <= my < h and 144 <= mx < w:
                img[max(0, my - 2) : min(h, my + 3), max(144, mx - 2) : min(w, mx + 3)] = (248, 66, 220)
        img[:28, :] = (12, 16, 24)
        img[h - 28 :, :] = (12, 16, 24)
        for k in range(8):
            img[h - 20 : h - 8, 152 + k * 58 : 196 + k * 58] = (175, 218, 245)

    out_webp = os.path.join(tmp_dir, f"mock_{kind}.webp")
    save_webp(img, out_webp, quality=92, flip_v=False)
    return out_webp


def setup_eevee_studio_lighting(
    sun_elev_deg: float = 24.0,
    sun_azim_deg: float = 142.0,
    sky_strength: float = 0.28,
    exposure: float = -0.8,
) -> None:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    enum_ids = [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items]
    scene.view_settings.view_transform = "AgX" if "AgX" in enum_ids else "Filmic"
    scene.view_settings.exposure = exposure

    world = bpy.data.worlds.new("SkyWorld")
    scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = sky_strength
    sky = nt.nodes.new("ShaderNodeTexSky")
    if hasattr(sky, "sky_type"):
        sky.sky_type = "MULTIPLE_SCATTERING"
    if hasattr(sky, "sun_elevation"):
        sky.sun_elevation = math.radians(sun_elev_deg)
    if hasattr(sky, "sun_rotation"):
        sky.sun_rotation = math.radians(sun_azim_deg)
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    sun_data = bpy.data.lights.new("SunKey", type="SUN")
    sun_data.energy = 3.8
    sun_data.color = (1.0, 0.95, 0.88)
    sun_ob = bpy.data.objects.new("SunKey", sun_data)
    sun_ob.rotation_euler = (math.radians(90 - sun_elev_deg), 0.0, math.radians(sun_azim_deg))
    scene.collection.objects.link(sun_ob)

    rim_data = bpy.data.lights.new("SkyRim", type="SUN")
    rim_data.energy = 0.85
    rim_data.color = (0.78, 0.89, 1.0)
    rim_ob = bpy.data.objects.new("SkyRim", rim_data)
    rim_ob.rotation_euler = (math.radians(52.0), 0.0, math.radians(sun_azim_deg + 160.0))
    scene.collection.objects.link(rim_ob)


def render_camera(
    out_png: str,
    cam_pos_rt: Vector,
    look_at_rt: Vector,
    lens_mm: float = 44.0,
    vfov_deg: float | None = None,
) -> None:
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("RenderCam")
    cam_data.type = "PERSP"
    if vfov_deg is not None:
        cam_data.sensor_fit = "VERTICAL"
        cam_data.sensor_height = 24.0
        cam_data.angle_y = math.radians(vfov_deg)
    else:
        cam_data.sensor_width = 36.0
        cam_data.lens = lens_mm
    cam_data.clip_start = 0.05
    cam_data.clip_end = 2000.0
    cam_ob = bpy.data.objects.new("RenderCam", cam_data)
    cam_pos_bl = rt_to_bl(cam_pos_rt.x, cam_pos_rt.y, cam_pos_rt.z)
    look_bl = rt_to_bl(look_at_rt.x, look_at_rt.y, look_at_rt.z)
    cam_ob.location = cam_pos_bl
    direction = (look_bl - cam_pos_bl).normalized()
    cam_ob.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_ob)
    scene.camera = cam_ob
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam_ob, do_unlink=True)
    bpy.data.cameras.remove(cam_data)


def render_cirrus_beauty_shots(nodes: dict[str, bpy.types.Object], render_dir: str) -> None:
    os.makedirs(render_dir, exist_ok=True)
    setup_eevee_studio_lighting(sun_elev_deg=25.0, sun_azim_deg=138.0, sky_strength=0.28, exposure=-0.75)

    with tempfile.TemporaryDirectory() as tmp_d:
        pfd_path = create_mock_g1000_preview_webp("pfd", tmp_d)
        mfd_path = create_mock_g1000_preview_webp("mfd", tmp_d)
        for mat_name, img_path in [("Mat_CockpitScreenPFD", pfd_path), ("Mat_CockpitScreenMFD", mfd_path)]:
            mat = bpy.data.materials.get(mat_name)
            if mat and mat.node_tree:
                nt = mat.node_tree
                bsdf = nt.nodes.get("Principled BSDF")
                img = bpy.data.images.load(img_path)
                img.colorspace_settings.name = "sRGB"
                tex = nt.nodes.new("ShaderNodeTexImage")
                tex.image = img
                nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
                nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = 2.2

        # 1. Front-Starboard 3/4 Air-to-Air Hero Shot (`v3_hero_front34.png` — matches Shot 4 & N20GH angle!)
        render_camera(
            os.path.join(render_dir, "v3_hero_front34.png"),
            cam_pos_rt=Vector((5.9, 1.35, -7.0)),
            look_at_rt=Vector((-0.08, -0.06, -0.25)),
            lens_mm=50.0,
        )

        # 2. Rear-Port 3/4 Chase Angle Shot (`v3_rear34_chase.png` — matches Shot 1 Hero Chase!)
        render_camera(
            os.path.join(render_dir, "v3_rear34_chase.png"),
            cam_pos_rt=Vector((-5.8, 2.35, 8.2)),
            look_at_rt=Vector((0.15, 0.02, -0.25)),
            lens_mm=46.0,
        )

        # 3. Exact `Pilot_Eye_Anchor` 1st-Person Cockpit POV (`v3_cockpit_pov.png` — 1:1 with Chrome WebGPU 60 deg vFOV, yaw 3.8 deg, pitch -6.4 deg!)
        eye_rt = bl_to_rt(nodes["Pilot_Eye_Anchor"].location)
        fill_d = bpy.data.lights.new("CabinFill", type="POINT")
        fill_d.energy = 14.0
        fill_d.shadow_soft_size = 0.55
        fill_ob = bpy.data.objects.new("CabinFill", fill_d)
        fill_ob.location = rt_to_bl(0.0, 0.54, -0.26)
        bpy.context.scene.collection.objects.link(fill_ob)

        yaw_r = math.radians(3.8)
        pitch_r = math.radians(-6.4)
        look_dir_rt = Vector((
            math.sin(yaw_r) * math.cos(pitch_r),
            math.sin(pitch_r),
            -math.cos(yaw_r) * math.cos(pitch_r),
        ))
        render_camera(
            os.path.join(render_dir, "v3_cockpit_pov.png"),
            cam_pos_rt=eye_rt,
            look_at_rt=eye_rt + look_dir_rt * 2.0,
            vfov_deg=60.0,
        )

        # 4. Tight Macro Cockpit Panel, GMC 707, Bolster, GTCs, Side-Yoke & Power Quadrant (`v3_cockpit_macro_panel.png`)
        render_camera(
            os.path.join(render_dir, "v3_cockpit_macro_panel.png"),
            cam_pos_rt=Vector((-0.14, 0.30, -0.14)),
            look_at_rt=Vector((-0.08, 0.08, -0.86)),
            lens_mm=34.0,
        )


def print_scene_stats(label: str) -> int:
    total_tris = 0
    for ob in bpy.data.objects:
        if ob.type == "MESH":
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            bmesh.ops.triangulate(bm, faces=bm.faces)
            tris = len(bm.faces)
            bm.free()
            total_tris += tris
            mat_names = [m.name for m in ob.data.materials]
            print(f"  [{label}] {ob.name:30s}: {len(ob.data.vertices):6d} verts, {tris:6d} tris | mats={mat_names}")
    print(f"  [{label} TOTAL] {total_tris} tris | {len(bpy.data.materials)} materials")
    return total_tris


def verify_tire_contact_plane(nodes: dict[str, bpy.types.Object]) -> None:
    fuse_ob = nodes["Fuselage_Body"]
    ys_rt = [bl_to_rt(v.co).y for v in fuse_ob.data.vertices]
    min_y = min(ys_rt)
    max_x = max(abs(bl_to_rt(v.co).x) for v in fuse_ob.data.vertices)
    print(f"  [METRICS] Fuselage+Wings half-span = {max_x:.3f} m (span {max_x * 2.0:.3f} m) | min_y = {min_y:.4f} m (target -1.1800 m)")
    if abs(min_y - (-1.180)) > 0.008:
        print(f"[ERROR] Tire contact plane drifted from y = -1.180 m: got {min_y:.4f} m", file=sys.stderr)
        sys.exit(1)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--renders", default="", help="Directory for 4 high-res (1920x1080) EEVEE verification PNGs")
    ap.add_argument("--skip-textures", action="store_true", help="Skip regenerating textures for fast geometry iteration")
    args = ap.parse_args(argv)

    if not args.skip_textures:
        generate_all_textures()

    print("\n[BUILD] Building 1:1 SubD Museum-Grade 2024 Cirrus SR22T G7 (`cirrus-sr22t.glb`)...")
    cirrus_nodes = build_cirrus_sr22t(enable_preview_textures=bool(args.renders))
    total_tris = print_scene_stats("CIRRUS")
    verify_tire_contact_plane(cirrus_nodes)

    required_nodes = [
        "Fuselage_Body", "Canopy_Glass", "Prop_Hub", "Prop_BlurDisk",
        "Aileron_L", "Aileron_R", "Elevator", "Rudder", "Flap_L", "Flap_R",
        "Yoke_L", "Yoke_R", "Throttle_Lever", "MFD_PFD_Screen", "MFD_Nav_Screen",
        "NavLight_Port", "NavLight_Stbd", "NavLight_Tail", "LandingLight_L", "LandingLight_R",
        "Pilot_Eye_Anchor",
    ]
    missing = [n for n in required_nodes if n not in cirrus_nodes]
    if missing:
        print(f"[ERROR] Missing required AIRCRAFT_NODES: {missing}", file=sys.stderr)
        sys.exit(1)
    prop_mats = [m.name for m in cirrus_nodes["Prop_Hub"].data.materials]
    if prop_mats != ["Mat_ChromeMetal", "Mat_PropBlade"]:
        print(f"[ERROR] Prop_Hub materials must be ['Mat_ChromeMetal', 'Mat_PropBlade'], got {prop_mats}", file=sys.stderr)
        sys.exit(1)

    bpy.ops.wm.save_as_mainfile(filepath=CIRRUS_BLEND_PATH)
    export_draco_glb(CIRRUS_GLB_PATH)
    print(f"[EXPORT] Wrote {CIRRUS_GLB_PATH} ({os.path.getsize(CIRRUS_GLB_PATH) / 1024:.1f} KB)")

    if args.renders:
        print(f"[RENDER] Rendering 4x 1920x1080 Cirrus SR22T G7 v3 verification shots -> {args.renders}")
        render_cirrus_beauty_shots(cirrus_nodes, args.renders)

    total_bytes = 0
    print("\n[ASSET BUDGET] public/assets/three-cirrus-flight/")
    for fn in sorted(os.listdir(OUT_ASSETS_DIR)):
        fp = os.path.join(OUT_ASSETS_DIR, fn)
        if os.path.isfile(fp):
            sz = os.path.getsize(fp)
            total_bytes += sz
            print(f"  {fn:28s}: {sz / 1024.0:8.1f} KB")
    total_mb = total_bytes / (1024.0 * 1024.0)
    print(f"[BUDGET] TOTAL = {total_mb:.2f} MB / 15.00 MB | TRIS = {total_tris}")
    if total_mb > 15.00:
        print("[ERROR] Asset budget exceeded 15.00 MB!", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()

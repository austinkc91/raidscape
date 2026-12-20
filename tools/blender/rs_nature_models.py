#!/usr/bin/env python3
"""
Raidscape home-grown nature models — AAA detail pass.

Builds smooth-shaded, detailed, natural vegetation and rock models from scratch
and exports them as glTF-binary `.glb` files for the Three.js scene. Everything
is authored procedurally: organic trunks with flared root buttresses and bark
fluting, layered pine boughs with needle tufts, leafy oak crowns with individual
leaf blades, sculpted rounded boulders with moss cushions and grass tufts,
faceted crystal shards, fronded ferns, mushroom caps with gills, flowering bushes and
petal cards. Every surface is textured by a shared hand-painted 1024x1024 4x4
atlas plus a matching tangent-space normal map for surface relief
(`assets/models/nature/nature_atlas.png` + `nature_normal.png`).

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_nature_models.py -- [options]

Options:
    --only a,b,c     build only the named models (see MODEL_ORDER)
    --previews DIR   render an EEVEE preview PNG of each built model into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map

Outputs:
    assets/models/nature/nature_atlas.png
    assets/models/nature/nature_normal.png
    assets/models/nature/<model>.glb   (tree_pine, tree_pine2, tree_oak, ...)
    assets/models/nature/manifest.json (bounds, triangles, canopy/meta per model)
"""
import math
import os
import sys
import struct
import zlib
import json
import tempfile

import numpy as np
from mathutils import Vector

TAU = math.tau
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'nature')

# =====================================================================
#  Atlas texture: 4x4 cells of 256 px, each holding a 240 px periodic tile
#  with an 8 px wrap-around border (for mipmaps). UVs stay inside the tile.
#  Albedo + tangent-space normal map share the same cell layout.
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'bark', 'bark_pale', 'pine_dark', 'pine_light',
    'oak_leaf', 'oak_light', 'stone', 'moss',
    'wood', 'petal', 'mushroom', 'reed',
    'grass', 'crystal', 'shore_stone', 'pebble'
]
CELL_INDEX = {name: i for i, name in enumerate(CELL_NAMES)}


def cell_uv(cell, u, v, shift_u=0.0, shift_v=0.0):
    """Local (u, v) on a cell (v=0 top) -> glTF atlas UV (v=0 top).

    UVs are clamped to the single tile (0..1) so interpolation never jumps
    across a seam: the tile is periodic (8 px wrap border), so u=0 and u=1
    sample the same texel and a closed strip stays seamless.  The shift args
    are accepted for compatibility but ignored (shifting would break the
    seam across closed loops and interpolate out of the cell).
    """
    idx = CELL_INDEX[cell] if isinstance(cell, str) else cell
    col = idx % 4
    row = idx // 4
    u = min(max(u, 0.0), 1.0)
    v = min(max(v, 0.0), 1.0)
    return (
        (col * CELL_SIZE + CELL_PAD + u * TILE_SIZE) / ATLAS_SIZE,
        (row * CELL_SIZE + CELL_PAD + v * TILE_SIZE) / ATLAS_SIZE
    )


# ------------------------------------------------------------ periodic noise
def noise_grid(seed, w, h, fx, fy):
    rng = np.random.default_rng(seed)
    fx = max(1, int(fx))
    fy = max(1, int(fy))
    g = rng.random((fy, fx))
    xs = (np.arange(w, dtype=np.float64) + 0.5) / w * fx
    ys = (np.arange(h, dtype=np.float64) + 0.5) / h * fy
    xi = np.floor(xs).astype(int)
    yi = np.floor(ys).astype(int)
    xf = xs - xi
    yf = ys - yi
    xf = xf * xf * (3 - 2 * xf)
    yf = yf * yf * (3 - 2 * yf)
    x0 = xi % fx
    x1 = (xi + 1) % fx
    y0 = yi % fy
    y1 = (yi + 1) % fy
    a = g[y0[:, None], x0[None, :]]
    b = g[y0[:, None], x1[None, :]]
    c = g[y1[:, None], x0[None, :]]
    d = g[y1[:, None], x1[None, :]]
    X = xf[None, :]
    Y = yf[:, None]
    return a * (1 - X) * (1 - Y) + b * X * (1 - Y) + c * (1 - X) * Y + d * X * Y


def pfbm(seed, w, h, fx, fy, octaves=3, gain=0.5):
    out = np.zeros((h, w), dtype=np.float64)
    amp = 1.0
    total = 0.0
    for o in range(octaves):
        f = 2 ** o
        out += amp * noise_grid(seed + o * 31, w, h, fx * f, fy * f)
        total += amp
        amp *= gain
    return out / total


def clump_field(seed, w, h, n, r):
    """Periodic toroidal field of rounded clumps (foliage tufts / moss cushions)."""
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    rng = np.random.default_rng(seed)
    field = np.zeros((h, w), dtype=np.float64)
    for _ in range(n):
        cu = rng.random()
        cv = rng.random()
        rad = r * (0.70 + 0.58 * rng.random())
        du = U - cu
        dv = V - cv
        du = du - np.round(du)
        dv = dv - np.round(dv)
        field += np.exp(-(du * du + dv * dv) / (rad * rad))
    return field


def _clamp01(a):
    return np.clip(a, 0.0, 1.0)


def _ramp(shade, stops):
    s = np.clip(shade, 0.0, 1.0)
    pos = np.array([p for p, _ in stops], dtype=np.float64)
    cols = np.array([c for _, c in stops], dtype=np.float64)
    out = np.empty(s.shape + (3,), dtype=np.float64)
    for ch in range(3):
        out[..., ch] = np.interp(s, pos, cols[:, ch])
    return out


def _mix(col, target, f):
    t = np.array(target, dtype=np.float64)
    fa = np.asarray(f, dtype=np.float64)
    if fa.ndim == 0:
        return col + (t - col) * float(fa)
    return col + (t - col) * fa[..., None]


# --------------------------------------------------------------------- cells
def _cell_bark(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 2, 2)
    n2 = pfbm(seed + 5, w, h, 5, 4, 2)
    plate = pfbm(seed + 9, w, h, 4, 3, 2)
    ridge = 0.5 + 0.5 * np.cos(TAU * 6 * U + 2.0 * n1 + 0.5 * np.sin(TAU * 2 * V))
    ridge2 = 0.5 + 0.5 * np.cos(TAU * 12 * U + 2.4 * n2 + 0.6 * n1)
    shade = _clamp01(0.42 * ridge + 0.20 * ridge2 + 0.24 * plate + 0.14 * n2)
    col = _ramp(shade, [
        (0.0, (0.17, 0.08, 0.03)), (0.30, (0.36, 0.19, 0.08)),
        (0.60, (0.58, 0.37, 0.16)), (0.82, (0.82, 0.56, 0.29)),
        (1.0, (1.0, 0.80, 0.48))
    ])
    lichen = _clamp01((pfbm(seed + 13, w, h, 6, 5, 2) - 0.66) / 0.15)
    col = _mix(col, (0.52, 0.66, 0.32), lichen * 0.34)
    moss = _clamp01((pfbm(seed + 17, w, h, 4, 3, 2) - 0.72) / 0.13)
    col = _mix(col, (0.26, 0.48, 0.18), moss * 0.28)
    contour = pfbm(seed + 21, w, h, 5, 3, 2)
    crack = _clamp01((0.055 - np.abs(contour - 0.5)) / 0.055)
    col = _mix(col, (0.10, 0.05, 0.02), crack * 0.5)
    height = _clamp01(0.60 + 0.28 * ridge + 0.10 * ridge2 - 0.18 * crack)
    return _clamp01(col), height


def _cell_bark_pale(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 2, 2)
    n2 = pfbm(seed + 5, w, h, 5, 4, 2)
    plate = pfbm(seed + 9, w, h, 4, 3, 2)
    ridge = 0.5 + 0.5 * np.cos(TAU * 5 * U + 2.2 * n1 + 0.4 * np.sin(TAU * 3 * V))
    ridge2 = 0.5 + 0.5 * np.cos(TAU * 11 * U + 2.5 * n2 + 0.8 * n1)
    shade = _clamp01(0.42 * ridge + 0.20 * ridge2 + 0.26 * plate + 0.12 * n2)
    col = _ramp(shade, [
        (0.0, (0.30, 0.27, 0.20)), (0.34, (0.54, 0.50, 0.40)),
        (0.66, (0.78, 0.74, 0.60)), (0.86, (0.94, 0.90, 0.76)),
        (1.0, (1.0, 0.98, 0.88))
    ])
    lichen = _clamp01((pfbm(seed + 13, w, h, 6, 5, 2) - 0.64) / 0.16)
    col = _mix(col, (0.60, 0.74, 0.44), lichen * 0.44)
    moss = _clamp01((pfbm(seed + 17, w, h, 4, 4, 2) - 0.70) / 0.14)
    col = _mix(col, (0.34, 0.52, 0.24), moss * 0.30)
    contour = pfbm(seed + 21, w, h, 5, 3, 2)
    crack = _clamp01((0.05 - np.abs(contour - 0.5)) / 0.05)
    col = _mix(col, (0.27, 0.21, 0.12), crack * 0.6)
    height = _clamp01(0.62 + 0.27 * ridge + 0.10 * ridge2 - 0.26 * crack)
    return _clamp01(col), height


def _foliage_cell(seed, pal, strokes=0.0):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 2)
    clump = clump_field(seed + 3, w, h, 14, 0.17)
    clump2 = clump_field(seed + 7, w, h, 44, 0.065)
    fine = pfbm(seed + 11, w, h, 16, 16, 2)
    c1 = _clamp01(clump / 1.30)
    c2 = _clamp01(clump2 / 1.22)
    s = np.zeros_like(n1)
    if strokes > 0.0:
        s1 = 0.5 + 0.5 * np.sin(TAU * (8.0 * U + 5.0 * V) + 3.1 * n1 + 0.8)
        s2 = 0.5 + 0.5 * np.sin(TAU * (14.0 * U + 3.0 * V) - 2.5 * n1 + 2.0)
        s = 0.62 * s1 + 0.38 * s2
        shade = 0.26 * n1 + 0.26 * c1 + 0.17 * c2 + 0.07 * fine + 0.26 * strokes * s
    else:
        shade = 0.34 * n1 + 0.34 * c1 + 0.20 * c2 + 0.12 * fine
    col = _ramp(shade, pal)
    hl = _clamp01((c2 * 0.78 + c1 * 0.50 + s * strokes * 0.25 - 0.98) / 0.13)
    col = _mix(col, pal[-1][1], hl * 0.40)
    dk = _clamp01((0.38 - c1 * 0.42 - n1 * 0.44 - s * strokes * 0.16) / 0.11)
    col = _mix(col, (0.03, 0.11, 0.03), dk * 0.42)
    height = _clamp01(0.38 + 0.34 * c1 + 0.20 * c2 + 0.10 * fine + s * strokes * 0.10)
    return _clamp01(col), height


def _cell_pine_dark(seed):
    pal = [(0.0, (0.02, 0.08, 0.04)), (0.30, (0.06, 0.20, 0.10)),
           (0.62, (0.14, 0.40, 0.20)), (0.84, (0.30, 0.60, 0.28)),
           (1.0, (0.58, 0.86, 0.44))]
    return _foliage_cell(seed, pal, strokes=1.15)


def _cell_pine_light(seed):
    pal = [(0.0, (0.08, 0.22, 0.10)), (0.30, (0.16, 0.42, 0.18)),
           (0.62, (0.32, 0.64, 0.28)), (0.84, (0.56, 0.86, 0.40)),
           (1.0, (0.86, 0.98, 0.62))]
    return _foliage_cell(seed, pal, strokes=1.15)


def _cell_oak_leaf(seed):
    pal = [(0.0, (0.04, 0.14, 0.04)), (0.30, (0.12, 0.36, 0.10)),
           (0.62, (0.26, 0.60, 0.18)), (0.84, (0.48, 0.80, 0.30)),
           (1.0, (0.76, 0.96, 0.48))]
    return _foliage_cell(seed, pal, strokes=0.75)


def _cell_oak_light(seed):
    pal = [(0.0, (0.08, 0.22, 0.06)), (0.30, (0.20, 0.48, 0.12)),
           (0.62, (0.40, 0.72, 0.22)), (0.84, (0.66, 0.90, 0.38)),
           (1.0, (0.92, 1.0, 0.62))]
    return _foliage_cell(seed, pal, strokes=0.75)


def _cell_stone(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 11, w, h, 10, 10, 2)
    n3 = pfbm(seed + 17, w, h, 6, 6, 2)
    strata = 0.5 + 0.5 * np.sin(TAU * 3 * V + 2.6 * n1 + 0.5 * np.sin(TAU * 2 * U))
    shade = _clamp01(0.36 * n1 + 0.26 * n2 + 0.14 * n3 + 0.24 * strata)
    col = _ramp(shade, [
        (0.0, (0.12, 0.11, 0.08)), (0.20, (0.30, 0.28, 0.22)),
        (0.42, (0.52, 0.50, 0.40)), (0.64, (0.74, 0.71, 0.56)),
        (0.82, (0.92, 0.88, 0.72)), (1.0, (1.0, 0.98, 0.84))
    ])
    # directional bedding fractures: straight-ish diagonal joints with gentle wobble
    f1 = np.cos(TAU * (2.0 * V + 0.7 * U) + 0.8 * n1 + 0.4 * n2)
    crack1 = _clamp01((f1 - 0.91) / 0.09)
    f2 = np.cos(TAU * (1.0 * U - 0.9 * V) + 1.2 * n2 + 0.5 * n3)
    mask2 = _clamp01((pfbm(seed + 29, w, h, 4, 4, 2) - 0.50) / 0.18)
    crack2 = _clamp01((f2 - 0.93) / 0.07) * mask2
    f3 = np.cos(TAU * (3.0 * V - 1.2 * U) + 1.0 * n1 + 0.7 * n3)
    mask3 = _clamp01((pfbm(seed + 41, w, h, 6, 5, 2) - 0.60) / 0.16)
    crack3 = _clamp01((f3 - 0.94) / 0.06) * mask3
    crack = np.maximum(np.maximum(crack1, crack2 * 0.9), crack3 * 0.7)
    col = _mix(col, (0.07, 0.05, 0.03), crack * 0.85)
    # warm ochre mineral bands
    ochre = _clamp01((pfbm(seed + 31, w, h, 3, 9, 2) - 0.56) / 0.16)
    col = _mix(col, (0.88, 0.60, 0.24), ochre * 0.34)
    # lichen / moss patches
    lichen = _clamp01((n3 - 0.56) / 0.14)
    col = _mix(col, (0.42, 0.70, 0.26), lichen * 0.58)
    moss = _clamp01((pfbm(seed + 37, w, h, 6, 5, 2) - 0.66) / 0.13)
    col = _mix(col, (0.20, 0.44, 0.12), moss * 0.52)
    fleck = _clamp01((n2 - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.96, 0.82), fleck * 0.55)
    height = _clamp01(0.45 + 0.26 * n1 + 0.20 * n2 + 0.12 * strata - 0.36 * crack + 0.12 * lichen + 0.08 * moss)
    return _clamp01(col), height


def _cell_moss(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 4, 4, 3)
    clump = clump_field(seed + 3, w, h, 14, 0.17)
    clump2 = clump_field(seed + 7, w, h, 36, 0.068)
    fine = pfbm(seed + 11, w, h, 14, 14, 2)
    c1 = _clamp01(clump / 1.35)
    c2 = _clamp01(clump2 / 1.22)
    shade = _clamp01(0.26 * n1 + 0.36 * c1 + 0.22 * c2 + 0.14 * fine)
    col = _ramp(shade, [
        (0.0, (0.04, 0.12, 0.04)), (0.28, (0.12, 0.30, 0.08)),
        (0.58, (0.26, 0.52, 0.13)), (0.80, (0.44, 0.72, 0.24)),
        (1.0, (0.78, 0.94, 0.48))
    ])
    glint = _clamp01((c2 * 0.82 + c1 * 0.45 - 0.94) / 0.13)
    col = _mix(col, (0.88, 0.98, 0.60), glint * 0.36)
    height = _clamp01(0.38 + 0.36 * c1 + 0.20 * c2 + 0.10 * fine)
    return _clamp01(col), height


def _cell_wood(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 2, 2)
    n2 = pfbm(seed + 5, w, h, 5, 3, 1)
    n3 = pfbm(seed + 9, w, h, 5, 5, 2)
    grain = 0.5 + 0.5 * np.cos(TAU * 7 * U + 2.6 * n1 + 0.4 * np.sin(TAU * 2 * V))
    grain2 = 0.5 + 0.5 * np.cos(TAU * 14 * U + 2.2 * n2)
    shade = _clamp01(0.50 * grain + 0.20 * grain2 + 0.30 * n3)
    col = _ramp(shade, [
        (0.0, (0.38, 0.24, 0.10)), (0.34, (0.62, 0.46, 0.22)),
        (0.66, (0.84, 0.68, 0.40)), (1.0, (1.0, 0.92, 0.70))
    ])
    knot = clump_field(seed + 13, w, h, 2, 0.14)
    ring = _clamp01(np.cos(TAU * 4 * np.sqrt(knot * 0.3)))
    col = _mix(col, (0.46, 0.30, 0.12), ring * 0.22)
    cr = _clamp01((np.abs(np.sin(TAU * 2 * V) + 1.5 * n1) - 0.93) / 0.05)
    col = _mix(col, (0.36, 0.22, 0.08), cr * 0.40)
    height = _clamp01(0.55 + 0.24 * grain + 0.10 * grain2 - 0.18 * cr)
    return _clamp01(col), height


def _cell_petal(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 4, 4, 2)
    vein = 0.5 + 0.5 * np.sin(TAU * (6 * U + 2 * V) + 1.8 * n1)
    fine = pfbm(seed + 5, w, h, 11, 11, 2)
    shade = _clamp01(0.34 * n1 + 0.44 * vein + 0.22 * fine)
    col = _ramp(shade, [
        (0.0, (0.66, 0.50, 0.54)), (0.32, (0.86, 0.68, 0.72)),
        (0.64, (0.97, 0.88, 0.88)), (1.0, (1.0, 0.99, 0.96))
    ])
    streak = _clamp01((vein - 0.70) / 0.20)
    col = _mix(col, (1.0, 0.70, 0.76), streak * 0.34)
    height = _clamp01(0.52 + 0.26 * vein + 0.14 * fine)
    return _clamp01(col), height


def _cell_mushroom(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 4, 4, 2)
    clump = clump_field(seed + 3, w, h, 6, 0.22)
    fine = pfbm(seed + 7, w, h, 11, 11, 1)
    c1 = _clamp01(clump / 1.30)
    shade = _clamp01(0.44 * n1 + 0.38 * c1 + 0.18 * fine)
    col = _ramp(shade, [
        (0.0, (0.40, 0.24, 0.10)), (0.34, (0.66, 0.46, 0.20)),
        (0.66, (0.90, 0.70, 0.38)), (1.0, (1.0, 0.92, 0.66))
    ])
    sp = _clamp01((pfbm(seed + 11, w, h, 5, 5, 1) - 0.62) / 0.16)
    col = _mix(col, (1.0, 0.98, 0.90), sp * 0.55)
    height = _clamp01(0.48 + 0.34 * c1 + 0.18 * fine)
    return _clamp01(col), height


def _cell_reed(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 2)
    n2 = pfbm(seed + 5, w, h, 8, 5, 2)
    stripes = 0.5 + 0.5 * np.cos(TAU * 6 * U + 1.6 * n1 + 0.4 * np.sin(TAU * 2 * V))
    shade = _clamp01(0.36 * stripes + 0.42 * n1 + 0.22 * n2)
    col = _ramp(shade, [
        (0.0, (0.12, 0.28, 0.06)), (0.34, (0.30, 0.56, 0.16)),
        (0.66, (0.58, 0.82, 0.30)), (1.0, (0.92, 0.99, 0.58))
    ])
    height = _clamp01(0.48 + 0.34 * stripes + 0.18 * n2)
    return _clamp01(col), height


def _cell_grass(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 2, 4, 2)
    stripes = 0.5 + 0.5 * np.cos(TAU * 8 * U + 1.4 * n1 + 0.3 * np.sin(TAU * 2 * V))
    shade = _clamp01(0.56 * stripes + 0.44 * n1)
    col = _ramp(shade, [
        (0.0, (0.10, 0.28, 0.06)), (0.34, (0.28, 0.56, 0.16)),
        (0.66, (0.56, 0.82, 0.30)), (1.0, (0.88, 0.98, 0.52))
    ])
    height = _clamp01(0.45 + 0.34 * stripes + 0.16 * n1)
    return _clamp01(col), height


def _cell_crystal(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 2)
    n2 = pfbm(seed + 5, w, h, 8, 8, 2)
    facet = 0.5 + 0.5 * np.sin(TAU * (4 * U + 2 * V) + 0.8 * n1)
    band = 0.5 + 0.5 * np.sin(TAU * (6 * V + 1.5 * U) + 1.4 * n2)
    shade = _clamp01(0.40 * facet + 0.28 * band + 0.32 * n2)
    col = _ramp(shade, [
        (0.0, (0.30, 0.30, 0.26)), (0.28, (0.60, 0.58, 0.50)),
        (0.58, (0.86, 0.84, 0.76)), (0.82, (1.0, 0.98, 0.90)), (1.0, (1.0, 1.0, 0.98))
    ])
    edge = _clamp01((0.055 - np.abs(facet - 0.72)) / 0.055)
    col = _mix(col, (1.0, 1.0, 1.0), edge * 0.55)
    seam = _clamp01((0.045 - np.abs(facet - 0.24)) / 0.045)
    col = _mix(col, (0.16, 0.14, 0.10), seam * 0.55)
    gl = _clamp01((n2 * 1.1 + facet * 0.4 - 1.0) / 0.14)
    col = _mix(col, (1.0, 1.0, 1.0), gl * 0.36)
    height = _clamp01(0.48 + 0.28 * facet + 0.16 * band + 0.12 * n2 + 0.22 * edge - 0.24 * seam)
    return _clamp01(col), height


def _cell_shore_stone(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 7, w, h, 10, 10, 2)
    n3 = pfbm(seed + 13, w, h, 7, 7, 2)
    strata = 0.5 + 0.5 * np.sin(TAU * 3 * V + 2.4 * n1 + 0.4 * np.sin(TAU * 2 * U))
    shade = _clamp01(0.34 * n1 + 0.28 * n2 + 0.16 * n3 + 0.26 * strata)
    col = _ramp(shade, [
        (0.0, (0.13, 0.14, 0.10)), (0.24, (0.33, 0.34, 0.26)),
        (0.50, (0.60, 0.59, 0.45)), (0.76, (0.84, 0.81, 0.64)),
        (0.92, (0.98, 0.95, 0.80)), (1.0, (1.0, 1.0, 0.94))
    ])
    f1 = np.cos(TAU * (2.0 * V + 0.6 * U) + 0.7 * n1 + 0.4 * n2)
    crack = _clamp01((f1 - 0.91) / 0.09)
    f2 = np.cos(TAU * (1.2 * U - 1.0 * V) + 1.1 * n2 + 0.5 * n3)
    mask2 = _clamp01((pfbm(seed + 21, w, h, 4, 4, 2) - 0.50) / 0.18)
    crack2 = _clamp01((f2 - 0.93) / 0.07) * mask2
    col = _mix(col, (0.10, 0.09, 0.06), crack * 0.85)
    col = _mix(col, (0.10, 0.09, 0.06), crack2 * 0.72)
    fleck = _clamp01((pfbm(seed + 23, w, h, 8, 8, 1) - 0.66) / 0.14)
    col = _mix(col, (1.0, 0.92, 0.64), fleck * 0.55)
    algae = _clamp01((pfbm(seed + 27, w, h, 5, 5, 2) - 0.62) / 0.16)
    col = _mix(col, (0.32, 0.56, 0.22), algae * 0.62)
    kelp = _clamp01((pfbm(seed + 31, w, h, 6, 6, 2) - 0.74) / 0.12)
    col = _mix(col, (0.26, 0.46, 0.36), kelp * 0.34)
    height = _clamp01(0.48 + 0.24 * n1 + 0.16 * n2 + 0.14 * strata - 0.40 * crack
                      - 0.28 * crack2 + 0.10 * algae)
    return _clamp01(col), height


def _cell_pebble(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 7, w, h, 12, 12, 2)
    n3 = pfbm(seed + 13, w, h, 7, 7, 2)
    shade = _clamp01(0.42 * n1 + 0.34 * n2 + 0.24 * n3)
    col = _ramp(shade, [
        (0.0, (0.16, 0.16, 0.12)), (0.26, (0.36, 0.35, 0.27)),
        (0.52, (0.60, 0.57, 0.44)), (0.78, (0.82, 0.78, 0.62)),
        (1.0, (0.98, 0.94, 0.80))
    ])
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    f = np.cos(TAU * (1.5 * V + 0.8 * U) + 0.9 * n1 + 0.3 * n3)
    crack = _clamp01((f - 0.92) / 0.08)
    pits = _clamp01((pfbm(seed + 23, w, h, 14, 14, 2) - 0.74) / 0.12)
    col = _mix(col, (0.10, 0.09, 0.06), crack * 0.72)
    col = _mix(col, (0.30, 0.27, 0.20), pits * 0.45)
    sp = _clamp01((n2 - 0.66) / 0.14)
    col = _mix(col, (1.0, 0.94, 0.78), sp * 0.50)
    lichen = _clamp01((pfbm(seed + 27, w, h, 5, 5, 2) - 0.68) / 0.14)
    col = _mix(col, (0.60, 0.74, 0.42), lichen * 0.30)
    height = _clamp01(0.50 + 0.26 * n1 + 0.18 * n2 - 0.34 * crack - 0.24 * pits + 0.08 * lichen)
    return _clamp01(col), height


def _height_to_normal(height, strength=16.0):
    h = height
    # gentle smoothing so the normal map reads as sculpted relief, not noise
    hs = (h * 2.0 + np.roll(h, 1, axis=0) + np.roll(h, -1, axis=0)
          + np.roll(h, 1, axis=1) + np.roll(h, -1, axis=1)) / 6.0
    dx = (np.roll(hs, -1, axis=1) - np.roll(hs, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(hs, -1, axis=0) - np.roll(hs, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy
    nz = np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
    return np.clip(0.5 + 0.5 * n, 0.0, 1.0)


def build_atlas():
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    tiles = {
        0: _cell_bark(101),
        1: _cell_bark_pale(111),
        2: _cell_pine_dark(121),
        3: _cell_pine_light(131),
        4: _cell_oak_leaf(141),
        5: _cell_oak_light(151),
        6: _cell_stone(161),
        7: _cell_moss(171),
        8: _cell_wood(181),
        9: _cell_petal(191),
        10: _cell_mushroom(201),
        11: _cell_reed(211),
        12: _cell_grass(221),
        13: _cell_crystal(231),
        14: _cell_shore_stone(241),
        15: _cell_pebble(251),
    }
    idxs = (np.arange(CELL_SIZE) - CELL_PAD) % TILE_SIZE
    for idx, (tile, height) in tiles.items():
        col = tile[idxs][:, idxs]
        h = height[idxs][:, idxs]
        nrm = _height_to_normal(h, strength=22.0)
        cx = (idx % 4) * CELL_SIZE
        cy = (idx // 4) * CELL_SIZE
        albedo[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = col
        normal[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = nrm
    return albedo, normal


def write_png(path, arr):
    arr8 = np.clip(np.round(arr * 255.0), 0, 255).astype(np.uint8)
    h, w = arr8.shape[:2]
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw.extend(arr8[y].tobytes())

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data
                + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))

    ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
    png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr)
           + chunk(b'IDAT', zlib.compress(bytes(raw), 6)) + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(png)


def write_atlas():
    os.makedirs(ASSET_DIR, exist_ok=True)
    albedo, normal = build_atlas()
    path = os.path.join(ASSET_DIR, 'nature_atlas.png')
    npath = os.path.join(ASSET_DIR, 'nature_normal.png')
    write_png(path, albedo)
    write_png(npath, normal)
    print('[atlas] wrote %s + %s (%dx%d)' % (path, npath, ATLAS_SIZE, ATLAS_SIZE))
    return path, npath


# =====================================================================
#  Mesh builder (game coordinates: x right, y up, z forward; y=0 is ground)
# =====================================================================
def hsh(seed, k):
    x = ((int(seed) * 374761393 + int(k) * 668265263) & 0xffffffff)
    x = ((x ^ (x >> 13)) * 1274126177) & 0xffffffff
    x = x ^ (x >> 16)
    return (x & 0xffffff) / 0x1000000


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def lerp3(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def rot_matrix(rx, ry, rz):
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], dtype=np.float64)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], dtype=np.float64)
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]], dtype=np.float64)
    return Ry @ Rz @ Rx


def _vnorm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    if l < 1e-9:
        return (0.0, 1.0, 0.0)
    return (v[0] / l, v[1] / l, v[2] / l)


def _vadd(a, b, s=1.0):
    return (a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s)


def _vsub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _vcross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


class MB:
    def __init__(self):
        self.pos = []
        self.uv = []
        self.col = []
        self.tris = []
        self.flat = []
        self.meta = {}

    def vert(self, x, y, z, uv, col, flat=None):
        self.pos.append((float(x), float(y), float(z)))
        self.uv.append((float(uv[0]), float(uv[1])))
        self.col.append((clamp(col[0]), clamp(col[1]), clamp(col[2])))
        if flat is None:
            self.flat.append(None)
        else:
            n = _vnorm(flat)
            self.flat.append(n)
        return len(self.pos) - 1

    def tri(self, a, b, c):
        P = self.pos
        ax, ay, az = P[a]
        bx, by, bz = P[b]
        cx, cy, cz = P[c]
        ux, uy, uz = bx - ax, by - ay, bz - az
        vx, vy, vz = cx - ax, cy - ay, cz - az
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        if nx * nx + ny * ny + nz * nz < 1e-8:
            return
        self.tris.append((a, b, c))

    def compute_normals(self):
        P = np.array(self.pos, dtype=np.float64)
        acc = {}
        for a, b, c in self.tris:
            pa = P[a]
            pb = P[b]
            pc = P[c]
            n = np.cross(pb - pa, pc - pa)
            for idx in (a, b, c):
                p = P[idx]
                key = (round(float(p[0]), 4), round(float(p[1]), 4), round(float(p[2]), 4))
                if key in acc:
                    acc[key] = acc[key] + n
                else:
                    acc[key] = n
        out = []
        for i, p in enumerate(self.pos):
            f = self.flat[i]
            if f is not None:
                n = np.array(f, dtype=np.float64)
            else:
                key = (round(float(p[0]), 4), round(float(p[1]), 4), round(float(p[2]), 4))
                n = acc.get(key, np.array([0.0, 1.0, 0.0], dtype=np.float64))
            l = float(np.linalg.norm(n))
            if l < 1e-8:
                n = np.array([0.0, 1.0, 0.0], dtype=np.float64)
                l = 1.0
            out.append((float(n[0] / l), float(n[1] / l), float(n[2] / l)))
        return out


# ---- tube / trunk builder ------------------------------------------------
def add_tube(mb, rings, sides=16, cell='bark', ridges=6, ridge_amp=0.07, ridge_phase=0.0, seed=1,
             col_lo=(0.68, 0.70, 0.66), col_hi=(1.0, 1.0, 0.95), uv_shift_u=0.0, uv_shift_v=0.0,
             cap_top=True, cap_bottom=True, noise=0.035, col_fn=None, moss_base=0.0,
             u_scale=2.2, v_scale=4.5):
    n = len(rings)
    if n < 2:
        return
    centers = [np.array(r[:4], dtype=np.float64) for r in rings]
    tang = []
    for k in range(n):
        if k == 0:
            d = centers[1][:3] - centers[0][:3]
        elif k == n - 1:
            d = centers[-1][:3] - centers[-2][:3]
        else:
            d = centers[k + 1][:3] - centers[k - 1][:3]
        l = float(np.linalg.norm(d)) or 1.0
        tang.append(d / l)

    def basis(t):
        if abs(t[0]) < 0.9:
            ref = np.array([1.0, 0.0, 0.0])
        else:
            ref = np.array([0.0, 0.0, 1.0])
        u = ref - t * np.dot(ref, t)
        l = float(np.linalg.norm(u)) or 1.0
        u = u / l
        v = np.cross(t, u)
        return u, v

    arcs = [0.0]
    for k in range(1, n):
        arcs.append(arcs[-1] + float(np.linalg.norm(centers[k][:3] - centers[k - 1][:3])))
    total_arc = arcs[-1] or 1.0
    grid = []
    for k in range(n):
        cx, cy, cz, rad = centers[k]
        tw = rings[k][4] if len(rings[k]) > 4 else 0.0
        u_b, v_b = basis(tang[k])
        t_arc = arcs[k] / total_arc
        row = []
        for j in range(sides + 1):
            ang = tw + (j / sides) * TAU
            if ridges > 0:
                ridge = math.cos(ridges * ang + ridge_phase + k * 0.38 + seed * 0.37)
                ridge2 = math.cos(ridges * 2.0 * ang + ridge_phase * 1.7 + k * 0.25 + seed * 0.19)
                rmix = ridge * 0.70 + ridge2 * 0.30
            else:
                rmix = 0.0
            nr = 1.0 + noise * math.sin(ang * 8.3 + k * 2.1 + seed * 1.7) * math.cos(ang * 4.9 - k * 1.0 + seed * 0.9)
            rr = rad * (1.0 + ridge_amp * rmix) * nr
            ca, sa = math.cos(ang), math.sin(ang)
            px = cx + (u_b[0] * ca + v_b[0] * sa) * rr
            py = cy + (u_b[1] * ca + v_b[1] * sa) * rr
            pz = cz + (u_b[2] * ca + v_b[2] * sa) * rr
            if col_fn is not None:
                col = col_fn(t_arc, rmix, ang, k)
            else:
                grad = lerp3(col_lo, col_hi, clamp(t_arc))
                bright = 0.90 + 0.12 * (0.5 + 0.5 * rmix)
                jit = 0.96 + 0.06 * math.sin(px * 0.29 + pz * 0.23 + py * 0.37 + seed)
                col = (grad[0] * bright * jit, grad[1] * bright * jit, grad[2] * bright * jit)
                if moss_base > 0.0 and t_arc < moss_base:
                    mb_t = clamp(1.0 - t_arc / moss_base)
                    col = lerp3(col, (col[0] * 0.84, col[1] * 1.06, col[2] * 0.80), mb_t * 0.72)
            uu = j / sides
            vv = t_arc
            idx = mb.vert(px, py, pz, cell_uv(cell, uu, vv, uv_shift_u, uv_shift_v), col)
            row.append(idx)
        grid.append(row)
    for k in range(n - 1):
        for j in range(sides):
            a = grid[k][j]
            b = grid[k][j + 1]
            c = grid[k + 1][j]
            d = grid[k + 1][j + 1]
            mb.tri(a, b, c)
            mb.tri(b, d, c)
    if cap_top:
        cx, cy, cz, rad = centers[-1]
        t = tang[-1]
        cc = col_fn(1.0, 0.0, 0.0, n - 1) if col_fn is not None else col_hi
        ci = mb.vert(cx + t[0] * rad * 0.4, cy + t[1] * rad * 0.4, cz + t[2] * rad * 0.4,
                     cell_uv(cell, 0.5, 0.5, uv_shift_u, uv_shift_v), cc)
        for j in range(sides):
            mb.tri(grid[-1][j], grid[-1][j + 1], ci)
    if cap_bottom:
        cx, cy, cz, rad = centers[0]
        t = tang[0]
        cc = col_fn(0.0, 0.0, 0.0, 0) if col_fn is not None else col_lo
        ci = mb.vert(cx - t[0] * rad * 0.4, cy - t[1] * rad * 0.4, cz - t[2] * rad * 0.4,
                     cell_uv(cell, 0.5, 0.5, uv_shift_u, uv_shift_v), cc)
        for j in range(sides):
            mb.tri(grid[0][j + 1], grid[0][j], ci)


# ---- smooth organic blob -------------------------------------------------
def add_blob(mb, cx, cy, cz, rx, ry, rz, cell, seg_w=16, seg_h=9, lump=0.08, seed=1,
             rot_x=0.0, rot_y=0.0, rot_z=0.0, col_lo=(0.62, 0.68, 0.62), col_hi=(1.0, 1.0, 0.94),
             uv_shift_u=0.0, uv_shift_v=0.0, uv_repeat_u=1.0, uv_repeat_v=1.0, crag=0.0,
             uv_fn=None, uv_rot=0.0):
    R = rot_matrix(rot_x, rot_y, rot_z)
    ph1 = hsh(seed, 1) * TAU
    ph2 = hsh(seed, 2) * TAU
    ph3 = hsh(seed, 3) * TAU
    ph4 = hsh(seed, 4) * TAU
    grid = []
    for i in range(seg_h + 1):
        phi = -math.pi / 2 + (i / seg_h) * math.pi
        cph = math.cos(phi)
        sph = math.sin(phi)
        row = []
        for j in range(seg_w + 1):
            theta = (j / seg_w) * TAU
            dx = cph * math.cos(theta)
            dy = sph
            dz = cph * math.sin(theta)
            lf = 1.0 + lump * (
                0.46 * math.sin(2.1 * dx + ph1 + 1.2 * dz)
                + 0.36 * math.sin(1.9 * dy + ph2 - 1.0 * dx)
                + 0.30 * math.sin(2.4 * dz + ph3 + 1.4 * dy)
                + 0.24 * math.sin(2.9 * dx + 2.6 * dy + ph4 - 0.8 * dz)
            )
            if crag > 0.0:
                lf += crag * (
                    0.50 * math.sin(4.3 * dx + ph1 * 1.6) * math.sin(3.8 * dz + ph2 * 1.2)
                    + 0.40 * math.sin(4.7 * dy + ph3 * 1.1) * math.sin(3.1 * dx + ph4 * 1.8)
                    + 0.30 * math.sin(5.5 * dz + ph1 * 2.0) * math.sin(4.6 * dx + ph3 * 1.4)
                )
            lx = dx * rx * lf
            ly = dy * ry * lf
            lz = dz * rz * lf
            p = R @ np.array([lx, ly, lz], dtype=np.float64)
            px = cx + float(p[0])
            py = cy + float(p[1])
            pz = cz + float(p[2])
            t = clamp((dy + 1.0) * 0.5)
            grad = lerp3(col_lo, col_hi, t ** 1.05)
            jit = 0.93 + 0.09 * math.sin(dx * 5.3 + dy * 4.7 + dz * 5.9 + seed * 0.61)
            col = (grad[0] * jit, grad[1] * jit, grad[2] * jit)
            if uv_fn is not None:
                uu, vv = uv_fn(dx, dy, dz, theta, phi)
            else:
                uu = 0.5 if (i == 0 or i == seg_h) else (j / seg_w)
                vv = 1.0 - (i / seg_h)
            uv = cell_uv(cell, uu, vv, uv_shift_u, uv_shift_v)
            idx = mb.vert(px, py, pz, uv, col)
            row.append(idx)
        grid.append(row)
    for i in range(seg_h):
        for j in range(seg_w):
            a = grid[i][j]
            b = grid[i][j + 1]
            c = grid[i + 1][j]
            d = grid[i + 1][j + 1]
            mb.tri(a, c, b)
            mb.tri(c, d, b)


# ---- curved leaf / blade / needle / petal card ---------------------------
def _width_profile(t, shape):
    if shape == 'leaf':
        s = math.sin(math.pi * min(1.0, t * 1.20))
        return (0.22 + 0.78 * (max(0.0, s) ** 0.90)) * (1.0 - t ** 3.0)
    if shape == 'petal':
        s = math.sin(math.pi * min(1.0, t))
        return 0.15 + 0.85 * (max(0.0, s) ** 0.80)
    if shape == 'grass':
        s = math.sin(math.pi * min(1.0, t * 1.8))
        return (1.0 - 0.90 * t ** 1.6) * (0.50 + 0.50 * max(0.0, s))
    if shape == 'needle':
        return 1.0 - 0.55 * t
    if shape == 'frond':
        s = math.sin(math.pi * min(1.0, t * 1.6))
        return (0.25 + 0.75 * max(0.0, s)) * (1.0 - 0.30 * t)
    return 1.0


def add_leaf_card(mb, x, y, z, heading, pitch, length, width, cell, col_base, col_tip, seed=1,
                  segs=4, bend=0.0, shape='leaf', ridge=0.0, uv_repeat_u=1.0, uv_repeat_v=1.0,
                  shift_u=0.0, shift_v=0.0):
    dirX = math.cos(heading) * math.cos(pitch)
    dirY = math.sin(pitch)
    dirZ = math.sin(heading) * math.cos(pitch)
    side = (-math.sin(heading), 0.0, math.cos(heading))
    stations = []
    for i in range(segs + 1):
        t = i / segs
        P = (x + dirX * length * t, y + dirY * length * t - bend * t * t, z + dirZ * length * t)
        T = _vnorm((dirX * length, dirY * length - 2.0 * bend * t, dirZ * length))
        n_up = _vnorm(_vcross(side, T))
        if n_up[1] < 0.18:
            n_up = _vnorm((n_up[0], n_up[1] + 0.85, n_up[2]))
        w = width * _width_profile(t, shape)
        stations.append((P, T, n_up, w, t))
    grid = []
    for P, T, n_up, w, t in stations:
        col = lerp3(col_base, col_tip, clamp(t * 0.9 + 0.05 * hsh(seed, 3)))
        row = []
        if ridge > 0.0:
            for k, off in enumerate((-0.5, 0.0, 0.5)):
                px = P[0] + side[0] * off * w
                py = P[1] + side[1] * off * w + (ridge * w if k == 1 else 0.0)
                pz = P[2] + side[2] * off * w
                if k == 0:
                    nrm = _vnorm((n_up[0] - side[0] * 0.70, n_up[1] + 0.20, n_up[2] - side[2] * 0.70))
                elif k == 2:
                    nrm = _vnorm((n_up[0] + side[0] * 0.70, n_up[1] + 0.20, n_up[2] + side[2] * 0.70))
                else:
                    nrm = n_up
                cc = col if k != 1 else (min(1.0, col[0] * 1.10), min(1.0, col[1] * 1.10), min(1.0, col[2] * 1.10))
                uu = 0.5 + off * 0.95
                vv = t * uv_repeat_v
                idx = mb.vert(px, py, pz, cell_uv(cell, uu, vv, shift_u, shift_v), cc, flat=nrm)
                row.append(idx)
        else:
            for k, off in enumerate((-0.5, 0.5)):
                px = P[0] + side[0] * off * w
                py = P[1] + side[1] * off * w
                pz = P[2] + side[2] * off * w
                uu = 0.5 + off * 0.95
                vv = t * uv_repeat_v
                idx = mb.vert(px, py, pz, cell_uv(cell, uu, vv, shift_u, shift_v), col, flat=n_up)
                row.append(idx)
        grid.append(row)
    for i in range(segs):
        a = grid[i]
        b = grid[i + 1]
        if len(a) == 3:
            mb.tri(a[0], a[1], b[1])
            mb.tri(a[0], b[1], b[0])
            mb.tri(a[1], a[2], b[2])
            mb.tri(a[1], b[2], b[1])
        else:
            mb.tri(a[0], a[1], b[1])
            mb.tri(a[0], b[1], b[0])


def add_grass_blade(mb, x, y, z, heading, pitch, height, width, col_base, col_tip, seed=1,
                    segs=4, bend=0.0, cell='grass'):
    add_leaf_card(mb, x, y, z, heading, pitch, height, width, cell, col_base, col_tip,
                  seed=seed, segs=segs, bend=bend, shape='grass', ridge=0.0,
                  uv_repeat_u=1.0, uv_repeat_v=1.0,
                  shift_u=hsh(seed, 3) * 0.4, shift_v=hsh(seed, 5) * 0.4)


def add_leaf_fan(mb, cx, cy, cz, rx, ry, rz, count, seed, cell, col_base, col_tip,
                 leaf_len=22.0, leaf_width=11.0, segs=3, bend=3.0, ridge=0.13,
                 min_phi=-0.15, max_phi=1.15, lift=0.0, pitch_lo=0.12, pitch_hi=0.80):
    for i in range(count):
        sd = seed + i * 17
        theta = hsh(sd, 3) * TAU
        phi = min_phi + (max_phi - min_phi) * hsh(sd, 5)
        dx = math.cos(phi) * math.cos(theta)
        dy = math.sin(phi)
        dz = math.cos(phi) * math.sin(theta)
        px = cx + dx * rx * 0.94
        py = cy + dy * ry * 0.94 + lift
        pz = cz + dz * rz * 0.94
        heading = theta + (hsh(sd, 7) - 0.5) * 0.55
        pitch = pitch_lo + (pitch_hi - pitch_lo) * hsh(sd, 9)
        ln = leaf_len * (0.80 + 0.45 * hsh(sd, 11))
        w = leaf_width * (0.85 + 0.35 * hsh(sd, 13))
        b = bend * (0.70 + 0.60 * hsh(sd, 15))
        add_leaf_card(mb, px, py, pz, heading, pitch, ln, w, cell, col_base, col_tip,
                      seed=sd, segs=segs, bend=b, shape='leaf', ridge=ridge,
                      uv_repeat_u=1.0, uv_repeat_v=1.0,
                      shift_u=hsh(sd, 21) * 0.5, shift_v=hsh(sd, 23) * 0.5)


def add_needle_tuft(mb, x, y, z, heading, pitch_base, length, width, count, cell, col_base, col_tip,
                    seed, droop=7.0, spread=1.5):
    for i in range(count):
        sd = seed + i * 5
        off = (i - (count - 1) / 2.0)
        hh = heading + off * (spread / max(1, count)) + (hsh(sd, 3) - 0.5) * 0.32
        pitch = pitch_base + (hsh(sd, 5) - 0.5) * 0.42
        ln = length * (0.78 + 0.38 * hsh(sd, 7))
        w = width * (0.86 + 0.30 * hsh(sd, 9))
        b = droop * (0.68 + 0.55 * hsh(sd, 11))
        add_leaf_card(mb, x, y, z, hh, pitch, ln, w, cell, col_base, col_tip,
                      seed=sd, segs=2, bend=b, shape='needle',
                      uv_repeat_u=1.0, uv_repeat_v=1.0,
                      shift_u=hsh(sd, 13) * 0.5, shift_v=hsh(sd, 15) * 0.5)


def add_grass_tuft(mb, x, y, z, count, seed, height_lo, height_hi, width, spread_r=2.0,
                   col_base=(0.46, 0.68, 0.42), col_tip=(0.94, 1.0, 0.70)):
    for i in range(count):
        sd = seed + i * 7
        a = i * TAU / max(1, count) + hsh(sd, 3) * 0.7
        r = spread_r * (0.35 + 0.65 * hsh(sd, 5))
        px = x + math.cos(a) * r
        pz = z + math.sin(a) * r
        hh = height_lo + (height_hi - height_lo) * hsh(sd, 7)
        w = width * (0.75 + 0.45 * hsh(sd, 9))
        add_grass_blade(mb, px, y, pz, a + (hsh(sd, 11) - 0.5) * 0.34,
                        0.88 + hsh(sd, 13) * 0.34, hh, w, col_base, col_tip,
                        seed=sd, segs=4, bend=hh * 0.20)


# ---- limbs, roots and trunk helpers --------------------------------------
def limb_rings(x0, y0, z0, dx, dy, dz, length, r0, r1, steps=4, sag=(0.0, 0.0, 0.0),
               twist_start=0.0, twist_per=0.5, wiggle=(0.0, 0.0, 0.0)):
    dl = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    nx, ny, nz = dx / dl, dy / dl, dz / dl
    rings = []
    for i in range(steps + 1):
        t = i / steps
        sb = math.sin(t * math.pi)
        wb = math.sin(t * TAU)
        rings.append((
            x0 + nx * length * t + sag[0] * sb + wiggle[0] * wb,
            y0 + ny * length * t + sag[1] * sb + wiggle[1] * wb,
            z0 + nz * length * t + sag[2] * sb + wiggle[2] * wb,
            r0 + (r1 - r0) * (t ** 0.9),
            twist_start + twist_per * t
        ))
    return rings


def limb_point(x0, y0, z0, dx, dy, dz, length, t, sag=(0.0, 0.0, 0.0), wiggle=(0.0, 0.0, 0.0)):
    dl = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    sb = math.sin(t * math.pi)
    wb = math.sin(t * TAU)
    return (x0 + dx / dl * length * t + sag[0] * sb + wiggle[0] * wb,
            y0 + dy / dl * length * t + sag[1] * sb + wiggle[1] * wb,
            z0 + dz / dl * length * t + sag[2] * sb + wiggle[2] * wb)


def make_limb(mb, x0, y0, z0, dx, dy, dz, length, r0, r1, steps=4, sides=10, sag=(0.0, 0.0, 0.0),
              cell='bark', ridges=4, ridge_amp=0.07, seed=1, col_lo=(0.68, 0.70, 0.66),
              col_hi=(1.0, 1.0, 0.95), ridge_phase=0.0, twist_start=0.0, twist_per=0.5,
              moss_base=0.0, cap=True, noise=0.03, v_scale=2.2, u_scale=1.5,
              wiggle=(0.0, 0.0, 0.0)):
    rings = limb_rings(x0, y0, z0, dx, dy, dz, length, r0, r1, steps=steps, sag=sag,
                       twist_start=twist_start, twist_per=twist_per, wiggle=wiggle)
    add_tube(mb, rings, sides=sides, cell=cell, ridges=ridges, ridge_amp=ridge_amp,
             ridge_phase=ridge_phase, seed=seed, col_lo=col_lo, col_hi=col_hi,
             uv_shift_u=hsh(seed, 11) * 0.4, uv_shift_v=hsh(seed, 13) * 0.4,
             cap_top=cap, cap_bottom=cap, moss_base=moss_base, noise=noise,
             u_scale=u_scale, v_scale=v_scale)


def trunk_rings(trunk_h, bend_x, bend_z, base_r, top_r, power=1.35, bow=0.35, steps=18, flare=1.42):
    rings = []
    for i in range(steps):
        t = i / (steps - 1)
        y = -2.0 + (trunk_h + 2.0) * t
        flare_t = math.exp(-t * 9.0)
        r = top_r + (base_r - top_r) * ((1.0 - t) ** power) * (1.0 + (flare - 1.0) * flare_t)
        bend = bow * math.sin(t * math.pi) + t * t
        x = bend_x * bend + 1.7 * math.sin(t * 3.1 + 0.3) * (0.25 + 0.75 * t)
        z = bend_z * bend + 1.3 * math.cos(t * 2.7 + 0.8) * (0.25 + 0.75 * t)
        rings.append((x, y, z, r, t * 1.3))
    return rings


def trunk_axis(rings, y):
    for i in range(len(rings) - 1):
        a = rings[i]
        b = rings[i + 1]
        if a[1] <= y <= b[1]:
            t = (y - a[1]) / max(1e-6, b[1] - a[1])
            return (a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t)
    r = rings[-1] if y > rings[-1][1] else rings[0]
    return (r[0], r[2])


def trunk_radius(rings, y):
    for i in range(len(rings) - 1):
        a = rings[i]
        b = rings[i + 1]
        if a[1] <= y <= b[1]:
            t = (y - a[1]) / max(1e-6, b[1] - a[1])
            return a[3] + (b[3] - a[3]) * t
    return rings[0][3]


def add_root_buttress(mb, a, base_r, seed, length=1.0, cell='bark', col_lo=(0.60, 0.64, 0.54),
                      col_hi=(0.98, 0.96, 0.88), sides=10, ridges=4):
    """A thick, rounded, tapering buttress root that flares out from the trunk base."""
    ca, sa = math.cos(a), math.sin(a)
    ln = base_r * (1.55 + 0.5 * length)
    r0 = base_r * 0.48
    r1 = base_r * 0.16
    r_in = base_r * 0.40
    rings = [
        (ca * r_in * 0.6, base_r * 0.86, sa * r_in * 0.6, r0 * 1.02, 0.0),
        (ca * (r_in + ln * 0.30), base_r * 0.60, sa * (r_in + ln * 0.30), r0 * 0.92, 0.4),
        (ca * (r_in + ln * 0.62), base_r * 0.26, sa * (r_in + ln * 0.62), r0 * 0.66, 0.8),
        (ca * (r_in + ln), 0.8, sa * (r_in + ln), r1 * 0.72, 1.2),
    ]
    add_tube(mb, rings, sides=sides, cell=cell, ridges=ridges, ridge_amp=0.08,
             ridge_phase=hsh(seed, 5) * TAU, seed=seed, col_lo=col_lo, col_hi=col_hi,
             cap_top=True, cap_bottom=True, moss_base=0.82, noise=0.03,
             uv_shift_u=hsh(seed, 7) * 0.5, uv_shift_v=hsh(seed, 9) * 0.5, u_scale=1.6, v_scale=1.6)


def add_roots(mb, count, base_r, seed, cell='bark', length=1.0, col_lo=(0.60, 0.64, 0.54),
              col_hi=(0.98, 0.96, 0.88), sides=10, ridges=4):
    for i in range(count):
        a = i * TAU / count + 0.42 + hsh(seed + i, 2) * 0.35
        add_root_buttress(mb, a, base_r, seed + i * 13, length=length * (0.9 + 0.25 * hsh(seed + i, 3)),
                          cell=cell, col_lo=col_lo, col_hi=col_hi, sides=sides, ridges=ridges)


def add_moss_sleeve(mb, x0, y0, z0, dx, dy, dz, length, r0, r1, sag, wiggle, t0, t1, seed,
                    sides=10, wobble=0.07, scale=1.10, col_lo=(0.46, 0.66, 0.40),
                    col_hi=(0.86, 1.0, 0.70)):
    """A lumpy moss sleeve wrapped around a limb between parameters t0 and t1."""
    steps = 4
    rings = []
    for i in range(steps + 1):
        t = t0 + (t1 - t0) * i / steps
        p = limb_point(x0, y0, z0, dx, dy, dz, length, t, sag, wiggle)
        rl = r0 + (r1 - r0) * (t ** 0.9)
        mid = math.sin(math.pi * i / steps)
        rr = rl * (1.0 + wobble * mid) * scale
        rings.append((p[0], p[1], p[2], rr, 0.3 * mid))
    add_tube(mb, rings, sides=sides, cell='moss', ridges=3, ridge_amp=0.06, ridge_phase=0.6,
             seed=seed, col_lo=col_lo, col_hi=col_hi, cap_top=True, cap_bottom=True,
             noise=0.06)


def _choose_pal(cell, dark_lo, dark_hi, light_lo, light_hi, light):
    if light:
        return light_lo, light_hi
    return dark_lo, dark_hi


def add_pine_pad(mb, ex, ey, ez, rx, ry, rz, heading, tilt, nlen, cell, cb, ct, seed,
                 pad_seed, rim=11, top=10, under=6):
    """A lush conifer pad: a rounded dark core covered with layered needle sprays
    that fan out over the rim, comb across the dome and hang below the skirt."""
    add_blob(mb, ex, ey, ez, rx, ry, rz, cell, seg_w=12, seg_h=5, lump=0.08,
             seed=pad_seed, rot_x=(hsh(pad_seed, 17) - 0.5) * 0.12,
             rot_y=-heading, rot_z=tilt,
             col_lo=(cb[0] * 0.72, cb[1] * 0.72, cb[2] * 0.70),
             col_hi=(ct[0] * 0.80, ct[1] * 0.80, ct[2] * 0.74))
    R = rot_matrix(0.0, -heading, tilt)

    def l2w(lx, ly, lz):
        v = R @ np.array([lx * rx, ly * ry, lz * rz], dtype=np.float64)
        return (ex + float(v[0]), ey + float(v[1]), ez + float(v[2]))

    def dir_to_hp(d):
        v = R @ np.array([d[0], d[1], d[2]], dtype=np.float64)
        ln = math.sqrt(float(v[0] ** 2 + v[1] ** 2 + v[2] ** 2)) or 1.0
        dx, dy, dz = float(v[0] / ln), float(v[1] / ln), float(v[2] / ln)
        pitch = math.asin(max(-0.98, min(0.98, dy)))
        heading2 = math.atan2(dz, dx)
        return heading2, pitch

    def emit(i, lx, ly, lz, d, ln, w, droop, sd):
        px, py, pz = l2w(lx, ly, lz)
        hh, pp = dir_to_hp(d)
        jit = 0.80 + 0.46 * hsh(sd, 7)
        add_leaf_card(mb, px, py, pz, hh, pp, ln * jit, w * (0.86 + 0.34 * hsh(sd, 9)),
                      cell, cb, ct, seed=sd, segs=2, bend=droop * (0.72 + 0.58 * hsh(sd, 11)),
                      shape='needle', ridge=0.0)

    sd0 = 1000 + pad_seed * 41
    # rim needles: spread across the outer front rim and droop outward
    for i in range(rim):
        f = (i + 0.5) / rim
        th = (f - 0.5) * 2.15
        ph = 0.22 + 0.16 * math.sin(i * 2.3 + pad_seed * 0.4)
        lx = math.cos(ph) * math.cos(th) * 0.90
        ly = math.sin(ph) * 0.90 + 0.10
        lz = math.cos(ph) * math.sin(th) * 0.90
        d = (math.cos(th) * 1.05, -0.34 - 0.20 * abs(th), math.sin(th) * 0.72)
        emit(i, lx, ly, lz, d, nlen, 4.8, nlen * 0.20, sd0 + i)
    # dome needles: combed over the upper surface so the pad reads as dense foliage
    for i in range(top):
        th = (i / max(1, top) - 0.5) * 2.6 + 0.4 * math.sin(i * 1.7)
        ph = 0.32 + 0.28 * hsh(sd0 + 70 + i, 3)
        lx = math.cos(ph) * math.cos(th) * 0.92
        ly = math.sin(ph) * 0.92
        lz = math.cos(ph) * math.sin(th) * 0.92
        d = (math.cos(th) * 0.95, 0.22 + 0.24 * hsh(sd0 + 70 + i, 5), math.sin(th) * 0.90)
        emit(i, lx, ly, lz, d, nlen * 0.86, 4.6, nlen * 0.16, sd0 + 70 + i)
    # hanging under-skirt needles
    for i in range(under):
        th = (i / max(1, under) - 0.5) * 1.9
        lx = math.cos(th) * 0.88
        ly = -0.26
        lz = math.sin(th) * 0.70
        d = (math.cos(th) * 0.86, -0.72 - 0.2 * hsh(sd0 + 130 + i, 3), math.sin(th) * 0.56)
        emit(i, lx, ly, lz, d, nlen * 0.78, 4.4, nlen * 0.26, sd0 + 130 + i)


# =====================================================================
#  Trees
# =====================================================================
def build_pine(slim=False):
    mb = MB()
    if slim:
        trunk_h = 292.0
        bend_x = 6.4
        bend_z = -3.8
        base_r = 13.0
        top_r = 3.6
        tiers = [
            {'y': 298.0, 'ring': 30.0, 'count': 5, 'rx': 46.0, 'ry': 14.0, 'rz': 26.0, 'tilt': -0.62, 'needle': 30.0},
            {'y': 360.0, 'ring': 28.0, 'count': 5, 'rx': 44.0, 'ry': 13.5, 'rz': 25.0, 'tilt': -0.60, 'needle': 28.0},
            {'y': 422.0, 'ring': 25.0, 'count': 4, 'rx': 40.0, 'ry': 13.0, 'rz': 23.0, 'tilt': -0.56, 'needle': 26.0},
            {'y': 482.0, 'ring': 22.0, 'count': 4, 'rx': 36.0, 'ry': 12.5, 'rz': 21.0, 'tilt': -0.52, 'needle': 24.0},
            {'y': 540.0, 'ring': 19.0, 'count': 3, 'rx': 31.0, 'ry': 12.0, 'rz': 19.0, 'tilt': -0.48, 'needle': 22.0},
            {'y': 594.0, 'ring': 15.0, 'count': 3, 'rx': 27.0, 'ry': 11.0, 'rz': 17.0, 'tilt': -0.42, 'needle': 20.0},
        ]
        crown_top = 640.0
        model_h = 690.0
    else:
        trunk_h = 246.0
        bend_x = 7.2
        bend_z = -4.3
        base_r = 17.0
        top_r = 4.6
        tiers = [
            {'y': 286.0, 'ring': 36.0, 'count': 5, 'rx': 54.0, 'ry': 16.0, 'rz': 30.0, 'tilt': -0.64, 'needle': 32.0},
            {'y': 350.0, 'ring': 33.0, 'count': 5, 'rx': 52.0, 'ry': 15.5, 'rz': 29.0, 'tilt': -0.62, 'needle': 30.0},
            {'y': 414.0, 'ring': 30.0, 'count': 5, 'rx': 48.0, 'ry': 15.0, 'rz': 27.0, 'tilt': -0.58, 'needle': 28.0},
            {'y': 478.0, 'ring': 26.0, 'count': 4, 'rx': 43.0, 'ry': 14.5, 'rz': 24.0, 'tilt': -0.54, 'needle': 26.0},
            {'y': 540.0, 'ring': 22.0, 'count': 4, 'rx': 38.0, 'ry': 14.0, 'rz': 21.0, 'tilt': -0.50, 'needle': 24.0},
            {'y': 598.0, 'ring': 17.0, 'count': 3, 'rx': 32.0, 'ry': 13.0, 'rz': 19.0, 'tilt': -0.44, 'needle': 22.0},
        ]
        crown_top = 646.0
        model_h = 690.0

    trunk = trunk_rings(trunk_h, bend_x, bend_z, base_r, top_r, steps=14, bow=0.36)
    bark_lo = (0.66, 0.62, 0.50)
    bark_hi = (1.0, 0.96, 0.84)
    add_tube(mb, trunk, sides=18, cell='bark', ridges=7, ridge_amp=0.065, ridge_phase=0.6,
             seed=31 if not slim else 41, col_lo=(0.58, 0.56, 0.44), col_hi=bark_hi,
             uv_shift_u=0.14, uv_shift_v=0.10, moss_base=0.14, noise=0.032)
    add_roots(mb, 5 if slim else 6, base_r, seed=37 if not slim else 47, cell='bark',
              length=0.85 if slim else 1.0, col_lo=(0.60, 0.62, 0.48), col_hi=(0.98, 0.96, 0.84),
              sides=9, ridges=4)

    tx, tz = trunk_axis(trunk, trunk_h)
    stem_top = crown_top - 22.0
    stem_rings = []
    for i in range(6):
        t = i / 5.0
        y = trunk_h - 5.0 + (stem_top - trunk_h + 5.0) * t
        r = top_r * 0.94 * (1.0 - 0.55 * t) + 0.8
        stem_rings.append((tx + 1.4 * math.sin(t * 2.4) * 0.6 + t * 1.8, y,
                           tz - 0.8 * math.cos(t * 2.1) * 0.6 - t * 0.9, r, t * 1.6))
    add_tube(mb, stem_rings, sides=12, cell='bark', ridges=5, ridge_amp=0.05, ridge_phase=0.5,
             seed=63, col_lo=(0.62, 0.58, 0.44), col_hi=(0.96, 0.92, 0.78),
             uv_shift_u=0.2, uv_shift_v=0.1, moss_base=0.0, noise=0.025,
             u_scale=1.6, v_scale=(stem_top - trunk_h) / 45.0)

    def crown_axis(y):
        if y <= trunk_h:
            return trunk_axis(trunk, y)
        return trunk_axis(stem_rings, y)

    # exposed bark branch stubs below the crown
    for i in range(2):
        a = 2.0 + i * 2.3 + hsh(i, 3) * 0.35
        y0 = (160.0 if not slim else 190.0) + i * 38.0
        cx0, cz0 = trunk_axis(trunk, y0)
        ln = 46.0 + hsh(i, 5) * 14.0
        make_limb(mb, cx0 + math.cos(a) * 2.5, y0, cz0 + math.sin(a) * 2.5,
                  math.cos(a) * 0.86, 0.46, math.sin(a) * 0.86, ln, 5.2, 1.6,
                  steps=3, sides=8, sag=(0.0, 4.0, 0.0), cell='bark', ridges=3,
                  ridge_amp=0.06, seed=51 + i * 5, col_lo=bark_lo, col_hi=bark_hi,
                  twist_start=0.1, twist_per=0.5, v_scale=1.8, u_scale=1.4)

    if slim:
        dark_lo = (0.62, 0.72, 0.66)
        dark_hi = (0.90, 1.0, 0.90)
        light_lo = (0.76, 0.86, 0.74)
        light_hi = (1.0, 1.0, 0.92)
        dark_cb = (0.68, 0.80, 0.70)
        dark_ct = (0.90, 1.0, 0.84)
        light_cb = (0.76, 0.86, 0.72)
        light_ct = (1.0, 1.0, 0.88)
    else:
        dark_lo = (0.52, 0.62, 0.34)
        dark_hi = (0.88, 0.98, 0.56)
        light_lo = (0.70, 0.80, 0.46)
        light_hi = (1.0, 1.0, 0.70)
        dark_cb = (0.56, 0.70, 0.36)
        dark_ct = (0.94, 1.0, 0.62)
        light_cb = (0.64, 0.76, 0.40)
        light_ct = (1.0, 1.0, 0.68)

    canopy_num = 0.0
    canopy_w = 0.0
    canopy_reach = 0.0

    for ti, tier in enumerate(tiers):
        cy0 = tier['y']
        cx0, cz0 = crown_axis(cy0)
        base_ang = 0.36 + ti * 0.41 + hsh(ti, 2) * 0.5
        bright_tier = ti >= 3
        # a small needle pad hugging the stem fills the very top of the crown
        if ti >= 4:
            r_c = tier['ring'] * 0.88
            add_pine_pad(mb, cx0, cy0 + 1.0, cz0, r_c, tier['ry'] * 0.95, r_c,
                         0.0, 0.0, tier['needle'] * 0.85, 'pine_light', light_cb, light_ct,
                         400 + ti * 7, 400 + ti * 7, rim=7, top=7, under=4)
            w_c = r_c * tier['ry'] * r_c * 0.92
            canopy_num += cy0 * w_c
            canopy_w += w_c

        for l in range(tier['count']):
            a = base_ang + (l / tier['count']) * TAU + (hsh(ti * 17 + l, 4) - 0.5) * 0.16
            j = hsh(ti * 23 + l, 6)
            light = bright_tier or (ti >= 2 and j > 0.40) or j > 0.80
            cell = 'pine_light' if light else 'pine_dark'
            clo, chi = (light_lo, light_hi) if light else (dark_lo, dark_hi)
            cb, ct = (light_cb, light_ct) if light else (dark_cb, dark_ct)

            rx = tier['rx'] * (0.92 + 0.16 * hsh(ti * 29 + l, 8))
            ry = tier['ry'] * (0.94 + 0.14 * hsh(ti * 31 + l, 10))
            rz = tier['rz'] * (0.92 + 0.16 * hsh(ti * 37 + l, 12))
            tilt = tier['tilt'] + (j - 0.5) * 0.10
            pad_seed = 500 + ti * 31 + l * 7
            ey = cy0 + (hsh(pad_seed, 15) - 0.5) * 5.0
            ex = cx0 + math.cos(a) * tier['ring']
            ez = cz0 + math.sin(a) * tier['ring']

            # branch tube reaching out from the stem
            y_base = cy0 - tier['ry'] * 0.40
            bx0, bz0 = crown_axis(y_base)
            exb = ex + math.cos(a) * rx * 0.15
            ezb = ez + math.sin(a) * rz * 0.10
            dx = exb - bx0
            dy = ey - y_base
            dz = ezb - bz0
            ln = math.sqrt(dx * dx + dy * dy + dz * dz)
            br_r0 = 4.0 - ti * 0.2
            make_limb(mb, bx0, y_base, bz0, dx, dy, dz, ln, br_r0, 1.1, steps=2, sides=6,
                      sag=(0.0, -1.5, 0.0), cell='bark', ridges=3, ridge_amp=0.06,
                      seed=560 + ti * 11 + l * 5, col_lo=bark_lo, col_hi=bark_hi,
                      twist_start=0.1, twist_per=0.45, cap=True)

            nlen = tier['needle']
            pad_rim = 10 if rx >= 45 else 8
            pad_top = 9 if rx >= 45 else 7
            pad_under = 6 if rx >= 45 else 5
            add_pine_pad(mb, ex, ey, ez, rx, ry, rz, a, tilt, nlen, cell, cb, ct,
                         pad_seed, pad_seed, rim=pad_rim, top=pad_top, under=pad_under)

            w = rx * ry * rz
            canopy_num += ey * w
            canopy_w += w
            cos_t = math.cos(tilt)
            reach = tier['ring'] + rx * 0.86 * cos_t + nlen * 0.80
            if reach > canopy_reach:
                canopy_reach = reach

    # crown cap and top needle tufts
    cx0, cz0 = crown_axis(stem_top)
    cap_rx = 14.0 if not slim else 11.5
    cap_ry = 18.0 if not slim else 15.0
    cap_rz = 13.0 if not slim else 10.5
    add_pine_pad(mb, cx0, crown_top - 10.0, cz0, cap_rx, cap_ry, cap_rz, 0.3, 0.05,
                 24.0 if not slim else 20.0, 'pine_light', light_cb, light_ct, 181, 181,
                 rim=8, top=8, under=4)
    add_needle_tuft(mb, cx0, crown_top + 4.0, cz0, 0.3, 0.72, 26.0 if not slim else 22.0,
                    2.8, 9, 'pine_light', light_cb, light_ct, seed=1310, droop=4.5, spread=2.2)
    add_needle_tuft(mb, cx0 + 5.0, crown_top - 4.0, cz0 - 3.0, 2.2, 0.42, 21.0,
                    2.7, 7, 'pine_light', light_cb, light_ct, seed=1320, droop=5.0, spread=1.8)
    canopy_num += (crown_top - 10.0) * 500.0
    canopy_w += 500.0
    canopy_reach = max(canopy_reach, 24.0)

    mb.meta = {
        'canopy_y': canopy_num / max(1.0, canopy_w),
        'canopy_r': canopy_reach + 10.0,
        'height': model_h
    }
    return mb


def build_oak():
    mb = MB()
    trunk_h = 252.0
    base_r = 26.0
    top_r = 8.5
    bend_x, bend_z = 8.0, -4.6
    trunk = trunk_rings(trunk_h, bend_x, bend_z, base_r, top_r, steps=16, bow=0.32, power=1.25)
    bark_lo = (0.62, 0.58, 0.46)
    bark_hi = (1.0, 0.96, 0.84)
    add_tube(mb, trunk, sides=20, cell='bark', ridges=7, ridge_amp=0.065, ridge_phase=0.38,
             seed=71, col_lo=(0.56, 0.52, 0.40), col_hi=bark_hi,
             uv_shift_u=0.30, uv_shift_v=0.18, moss_base=0.12, noise=0.032)
    add_roots(mb, 6, base_r, seed=77, cell='bark', length=1.0,
              col_lo=(0.58, 0.56, 0.44), col_hi=(0.98, 0.94, 0.82), sides=9, ridges=4)

    # main limbs sweeping out and up into the crown
    limb_specs = [
        (4.0, 172.0, -2.0, -0.80, 0.56, 0.26, 160.0, 15.5, 5.2, (-10.0, 16.0, 4.0)),
        (6.0, 180.0, -3.0, 0.82, 0.58, -0.24, 156.0, 15.0, 5.0, (10.0, 15.0, -4.0)),
        (5.0, 188.0, -2.0, 0.20, 0.74, -0.70, 152.0, 14.5, 4.8, (4.0, 14.0, -8.0)),
        (5.0, 186.0, -3.0, -0.24, 0.74, 0.72, 150.0, 14.0, 4.6, (-4.0, 14.0, 8.0)),
        (8.0, 198.0, -4.0, 0.10, 0.98, 0.10, 142.0, 13.0, 4.4, (2.0, 12.0, -2.0)),
    ]
    limb_data = []
    for i, L in enumerate(limb_specs):
        x0, y0, z0, dx, dy, dz, ln, r0, r1, sag = L
        ex, ey, ez = limb_point(x0, y0, z0, dx, dy, dz, ln, 1.0, sag)
        limb_data.append((x0, y0, z0, dx, dy, dz, ln, r0, r1, sag, ex, ey, ez))
        make_limb(mb, x0, y0, z0, dx, dy, dz, ln, r0, r1, steps=4, sides=10, sag=sag,
                  cell='bark', ridges=4, ridge_amp=0.07, seed=91 + i * 7, col_lo=bark_lo,
                  col_hi=bark_hi, twist_start=0.15, twist_per=0.6, moss_base=0.0)
        # two forked twigs rising into the crown from each limb
        for k in range(2):
            t_fork = 0.55 + 0.18 * k
            fx, fy, fz = limb_point(x0, y0, z0, dx, dy, dz, ln, t_fork, sag)
            fa = i * 1.57 + 0.6 + k * 1.85
            make_limb(mb, fx, fy, fz, math.cos(fa) * 0.62, 0.76, math.sin(fa) * 0.62,
                      66.0 + (i % 3) * 8.0 + k * 8.0, 5.4, 1.9, steps=2, sides=7,
                      sag=(0.0, 5.0, 0.0), cell='bark', ridges=3, ridge_amp=0.06,
                      seed=131 + i * 5 + k * 3, col_lo=bark_lo, col_hi=bark_hi,
                      twist_start=0.1, twist_per=0.45)

    # lush overlapping crown clusters with sunlit upper pads
    crown = [
        # x, y, z, rx, ry, rz, cell, rot_y, rot_z, rot_x, seed
        (0.0, 352.0, 0.0, 62.0, 44.0, 58.0, 'oak_leaf', 0.6, 0.06, 0.0, 1),
        (-100.0, 350.0, 20.0, 52.0, 42.0, 50.0, 'oak_leaf', 1.9, 0.06, 0.02, 2),
        (100.0, 354.0, -20.0, 52.0, 42.0, 50.0, 'oak_leaf', 0.4, 0.08, -0.02, 3),
        (16.0, 350.0, -98.0, 50.0, 40.0, 48.0, 'oak_leaf', 2.8, 0.05, 0.02, 4),
        (-16.0, 352.0, 98.0, 50.0, 40.0, 48.0, 'oak_leaf', 5.1, 0.06, -0.02, 5),
        (-58.0, 376.0, 28.0, 46.0, 38.0, 44.0, 'oak_leaf', 0.9, 0.07, 0.01, 6),
        (62.0, 374.0, -26.0, 46.0, 38.0, 44.0, 'oak_leaf', 2.2, 0.07, -0.01, 7),
        (2.0, 386.0, 62.0, 46.0, 36.0, 44.0, 'oak_leaf', 3.6, 0.06, 0.02, 8),
        (-4.0, 384.0, -64.0, 44.0, 36.0, 42.0, 'oak_leaf', 4.8, 0.05, -0.02, 9),
        (2.0, 414.0, 0.0, 60.0, 42.0, 56.0, 'oak_light', 0.3, 0.05, 0.0, 10),
        (-82.0, 450.0, 16.0, 44.0, 36.0, 42.0, 'oak_light', 1.5, 0.06, 0.02, 11),
        (82.0, 454.0, -16.0, 44.0, 36.0, 42.0, 'oak_light', 2.6, 0.06, -0.02, 12),
        (8.0, 452.0, 78.0, 40.0, 32.0, 38.0, 'oak_light', 4.2, 0.05, 0.01, 13),
        (-8.0, 448.0, -80.0, 40.0, 32.0, 38.0, 'oak_light', 5.5, 0.04, -0.01, 14),
        (0.0, 492.0, 0.0, 42.0, 34.0, 40.0, 'oak_light', 0.8, 0.04, 0.0, 15),
        (-34.0, 526.0, 12.0, 26.0, 22.0, 24.0, 'oak_light', 2.9, 0.03, 0.01, 16),
        (34.0, 528.0, -12.0, 26.0, 22.0, 24.0, 'oak_light', 5.0, 0.03, -0.01, 17),
        (0.0, 546.0, 2.0, 22.0, 18.0, 20.0, 'oak_light', 0.2, 0.03, 0.0, 18),
    ]
    leaf_lo = (0.38, 0.60, 0.28)
    leaf_hi = (0.84, 0.98, 0.54)
    light_lo = (0.52, 0.74, 0.36)
    light_hi = (0.98, 1.0, 0.68)
    wy = 0.0
    wsum = 0.0
    reach = 0.0
    for i, C in enumerate(crown):
        x, y, z, rx, ry, rz, cell, rot_y, rot_z, rot_x, sd = C
        lo = leaf_lo if cell == 'oak_leaf' else light_lo
        hi = leaf_hi if cell == 'oak_leaf' else light_hi
        ox = x + (hsh(sd, 9) - 0.5) * 6.0
        oy = y + (hsh(sd, 11) - 0.5) * 8.0
        oz = z + (hsh(sd, 13) - 0.5) * 6.0
        ry_e = ry * 0.86
        add_blob(mb, ox, oy, oz, rx, ry_e, rz, cell, seg_w=12, seg_h=5, lump=0.10,
                 seed=200 + sd * 5, rot_x=rot_x, rot_y=rot_y, rot_z=rot_z,
                 col_lo=(lo[0] * 0.60, lo[1] * 0.62, lo[2] * 0.60),
                 col_hi=(hi[0] * 0.68, hi[1] * 0.70, hi[2] * 0.64))
        # dense shingled leaf blades covering each pad and breaking the silhouette
        n_leaves = 26 if rx >= 55 else (22 if rx >= 40 else 18)
        l_cell = 'oak_light' if cell == 'oak_light' else ('oak_leaf' if i % 2 else 'oak_light')
        llo = leaf_lo if l_cell == 'oak_leaf' else light_lo
        lhi = leaf_hi if l_cell == 'oak_leaf' else light_hi
        add_leaf_fan(mb, ox, oy, oz, rx, ry_e, rz, n_leaves, 700 + sd * 29, l_cell,
                     llo, lhi, leaf_len=76.0, leaf_width=30.0, segs=3, bend=14.0,
                     ridge=0.16, min_phi=-0.15, max_phi=1.25, lift=0.6,
                     pitch_lo=0.12, pitch_hi=0.62)
        # a few upright leaves fanning off the pad crown for a fuller silhouette
        add_leaf_fan(mb, ox, oy + ry_e * 0.30, oz, rx * 0.80, ry_e * 0.72, rz * 0.80, 6,
                     900 + sd * 37, l_cell, llo, lhi, leaf_len=64.0, leaf_width=26.0,
                     segs=3, bend=12.0, ridge=0.16, min_phi=0.45, max_phi=1.30, lift=0.4,
                     pitch_lo=0.30, pitch_hi=0.85)
        w = rx * ry * rz
        wy += oy * w
        wsum += w
        ext = math.hypot(ox, oz) + max(rx, rz) * 0.94 + 55.0
        if ext > reach:
            reach = ext

    # feathery leaf sprays arching beyond the crown edges
    spray_specs = [
        (-178.0, 348.0, 20.0, 2.55, 54.0), (178.0, 352.0, -20.0, 0.6, 54.0),
        (14.0, 348.0, -178.0, 4.75, 54.0), (6.0, 350.0, 176.0, 1.25, 54.0),
        (-88.0, 448.0, 16.0, 0.8, 48.0), (88.0, 452.0, -16.0, 3.85, 48.0),
        (-48.0, 520.0, 32.0, 2.9, 40.0), (52.0, 516.0, -34.0, 0.9, 40.0),
        (2.0, 572.0, 4.0, 1.75, 36.0), (-150.0, 392.0, -84.0, 4.35, 46.0),
        (-36.0, 330.0, 112.0, 1.35, 44.0), (36.0, 328.0, -114.0, 4.9, 44.0),
        (-140.0, 350.0, 70.0, 3.55, 46.0), (142.0, 356.0, -64.0, 5.65, 46.0),
        (12.0, 520.0, -128.0, 1.95, 38.0), (-6.0, 518.0, 126.0, 4.15, 38.0),
    ]
    for i, S in enumerate(spray_specs):
        sd = 300 + i
        a = S[3] + (hsh(sd, 3) - 0.5) * 0.25
        add_leaf_card(mb, S[0], S[1], S[2], a, 0.12 + hsh(sd, 7) * 0.16, S[4] * (0.85 + 0.3 * hsh(sd, 5)),
                      23.0, 'oak_light', light_lo, light_hi, seed=sd, segs=3, bend=14.0,
                      shape='leaf', ridge=0.16)
    mb.meta = {'canopy_y': wy / max(1.0, wsum), 'canopy_r': reach, 'height': 566.0}
    return mb


def build_dead_tree(giant=False):
    mb = MB()
    if giant:
        trunk_h = 432.0
        base_r = 60.0
        trunk = [
            (0.0, -3.0, 0.0, base_r * 1.36, 0.0),
            (0.0, 22.0, 0.0, base_r * 1.20, 0.1),
            (1.6, 60.0, 2.0, base_r * 1.06, 0.2),
            (1.0, 100.0, 3.0, base_r * 0.96, 0.34),
            (-4.6, 160.0, -3.4, base_r * 0.84, 0.52),
            (3.6, 226.0, 4.2, base_r * 0.70, 0.75),
            (-2.4, 296.0, -2.6, base_r * 0.54, 1.0),
            (2.2, 360.0, 2.0, base_r * 0.40, 1.25),
            (0.6, trunk_h, 0.8, base_r * 0.22, 1.5),
        ]
        limb_specs = [
            (-18.0, 300.0, 4.0, -0.88, 0.44, 0.14, 250.0, 24.0, 6.5, (16.0, 26.0, 8.0)),
            (24.0, 314.0, -8.0, 0.86, 0.50, -0.14, 238.0, 23.0, 6.2, (-16.0, 24.0, -8.0)),
            (6.0, 326.0, -4.0, 0.20, 0.60, -0.76, 224.0, 21.0, 5.8, (10.0, 25.0, -15.0)),
            (-8.0, 314.0, 6.0, -0.34, 0.55, 0.78, 216.0, 20.0, 5.6, (-10.0, 24.0, 16.0)),
            (4.0, 344.0, 0.0, -0.44, 0.88, 0.18, 206.0, 18.0, 4.8, (-10.0, 18.0, 4.0)),
            (2.0, 350.0, 2.0, 0.42, 0.90, -0.16, 196.0, 17.0, 4.6, (10.0, 16.0, -4.0)),
        ]
        fork_specs = [
            (0, 0.80, -0.60, 0.76, 0.24, 104.0, 11.0, 2.8, (-10.0, 10.0, 5.0)),
            (1, 0.80, 0.60, 0.74, -0.22, 100.0, 11.0, 2.8, (10.0, 10.0, -5.0)),
            (2, 0.80, 0.32, 0.70, -0.56, 92.0, 10.0, 2.6, (5.0, 10.0, -8.0)),
            (3, 0.78, -0.32, 0.68, 0.62, 88.0, 9.6, 2.5, (-5.0, 10.0, 8.0)),
            (4, 0.84, -0.30, 0.90, 0.10, 84.0, 10.0, 2.4, (-5.0, 9.0, 2.0)),
            (5, 0.84, 0.30, 0.92, -0.15, 78.0, 9.4, 2.3, (5.0, 9.0, -2.0)),
        ]
        wig_scale = 1.0
    else:
        trunk_h = 286.0
        base_r = 22.5
        trunk = [
            (0.0, -2.5, 0.0, base_r * 1.34, 0.0),
            (-1.2, 18.0, 1.4, base_r * 1.16, 0.14),
            (2.4, 62.0, 0.8, base_r * 0.98, 0.3),
            (5.4, 114.0, 3.2, base_r * 0.86, 0.48),
            (6.4, 168.0, 4.4, base_r * 0.72, 0.72),
            (3.6, 214.0, 1.4, base_r * 0.56, 0.96),
            (-1.4, 250.0, -2.0, base_r * 0.38, 1.2),
            (1.2, trunk_h, -0.6, base_r * 0.20, 1.45),
        ]
        limb_specs = [
            (-1.0, 214.0, 2.0, -0.86, 0.50, 0.10, 142.0, 10.5, 2.6, (8.0, 12.0, 5.0)),
            (4.0, 232.0, 4.0, 0.84, 0.60, -0.10, 138.0, 9.5, 2.4, (-8.0, 10.0, -4.0)),
            (6.0, 208.0, 2.0, 0.25, 0.78, -0.75, 124.0, 9.0, 2.2, (4.0, 13.0, -8.0)),
            (2.0, 220.0, 0.0, -0.35, 0.72, 0.80, 120.0, 8.8, 2.1, (-5.0, 11.0, 8.0)),
            (2.0, 250.0, 0.0, 0.10, 0.98, 0.14, 118.0, 8.0, 2.0, (5.0, 8.0, -3.0)),
            (4.0, 254.0, -2.0, -0.62, 0.85, -0.30, 108.0, 7.8, 1.9, (-7.0, 9.0, -4.0)),
        ]
        fork_specs = [
            (0, 0.82, -0.56, 0.80, 0.26, 52.0, 3.2, 0.9, (-4.0, 4.0, 3.0)),
            (1, 0.82, 0.56, 0.78, -0.24, 50.0, 3.2, 0.9, (4.0, 4.0, -3.0)),
            (2, 0.80, 0.32, 0.74, -0.58, 44.0, 3.0, 0.8, (2.0, 4.0, -4.0)),
            (3, 0.78, -0.34, 0.72, 0.60, 42.0, 2.9, 0.8, (-2.0, 4.0, 4.0)),
            (4, 0.84, -0.32, 0.92, 0.12, 40.0, 3.0, 0.8, (-2.0, 4.0, 1.0)),
        ]
        wig_scale = 0.5

    bark_lo = (0.60, 0.56, 0.46)
    bark_hi = (0.96, 0.92, 0.80)
    add_tube(mb, trunk, sides=20 if giant else 18, cell='bark_pale', ridges=7, ridge_amp=0.075,
             ridge_phase=1.1, seed=151, col_lo=bark_lo, col_hi=bark_hi,
             uv_shift_u=0.20, uv_shift_v=0.15, moss_base=0.16, noise=0.035,
             u_scale=2.1, v_scale=trunk_h / 70.0)
    add_roots(mb, 5 if giant else 4, base_r, seed=157, cell='bark_pale', length=1.0,
              col_lo=(0.62, 0.60, 0.50), col_hi=(0.98, 0.96, 0.86), sides=9, ridges=4)

    limb_data = []
    for i, L in enumerate(limb_specs):
        x0, y0, z0, dx, dy, dz, ln, r0, r1, sag = L
        wig = ((hsh(171 + i, 3) - 0.5) * 18.0 * wig_scale,
               4.0 * wig_scale, (hsh(171 + i, 5) - 0.5) * 16.0 * wig_scale)
        ex, ey, ez = limb_point(x0, y0, z0, dx, dy, dz, ln, 1.0, sag, wig)
        limb_data.append((x0, y0, z0, dx, dy, dz, ln, r0, r1, sag, wig, ex, ey, ez))
        make_limb(mb, x0, y0, z0, dx, dy, dz, ln, r0, r1, steps=6 if giant else 5,
                  sides=11 if giant else 9, sag=sag, cell='bark_pale', ridges=4, ridge_amp=0.075,
                  seed=171 + i * 7, col_lo=(0.68, 0.66, 0.54) if i % 2 else (0.64, 0.62, 0.52),
                  col_hi=bark_hi, twist_start=0.2, twist_per=0.8, moss_base=0.24,
                  v_scale=2.4 if giant else 1.9, u_scale=1.5, wiggle=wig)
    fork_tips = []
    for i, FS in enumerate(fork_specs):
        from_i, t_fork, dx, dy, dz, ln, r0, r1, sag = FS
        LD = limb_data[from_i]
        fx, fy, fz = limb_point(LD[0], LD[1], LD[2], LD[3], LD[4], LD[5], LD[6], t_fork, LD[9], LD[10])
        wig = ((hsh(201 + i, 3) - 0.5) * 14.0 * wig_scale,
               3.0 * wig_scale, (hsh(201 + i, 5) - 0.5) * 12.0 * wig_scale)
        fork_tips.append((fx, fy, fz, dx, dy, dz, ln, sag, wig))
        make_limb(mb, fx, fy, fz, dx, dy, dz, ln, r0, r1, steps=4, sides=8 if giant else 7,
                  sag=sag, cell='bark_pale', ridges=3, ridge_amp=0.07, seed=201 + i * 5,
                  col_lo=(0.68, 0.66, 0.54), col_hi=bark_hi, twist_start=0.1, twist_per=0.55,
                  moss_base=0.30, v_scale=1.7, u_scale=1.4, wiggle=wig)

    tx, tz = trunk_axis(trunk, trunk_h)
    spire_len = 118.0 if giant else 64.0
    make_limb(mb, tx, trunk_h - 6.0, tz, 0.04, 0.96, 0.05, spire_len, 13.0 if giant else 6.6,
              4.0 if giant else 1.8, steps=4, sides=10 if giant else 8, sag=(4.0, 10.0, -2.0),
              cell='bark_pale', ridges=4, ridge_amp=0.06, seed=291, col_lo=(0.70, 0.68, 0.56),
              col_hi=bark_hi, twist_start=0.3, twist_per=0.7, moss_base=0.30, v_scale=1.9, u_scale=1.5)

    # burls / knots on the trunk
    for k in range(3 if giant else 2):
        ky = (60.0 + k * (100.0 if giant else 62.0))
        kx, kz = trunk_axis(trunk, ky)
        ka = hsh(k, 77) * TAU
        kr = trunk_radius(trunk, ky)
        add_blob(mb, kx + math.cos(ka) * kr * 0.90, ky, kz + math.sin(ka) * kr * 0.90,
                 kr * 0.26, kr * 0.32, kr * 0.24, 'bark_pale', seg_w=10, seg_h=6, lump=0.12,
                 seed=900 + k, col_lo=bark_lo, col_hi=bark_hi,
                 uv_shift_u=hsh(900 + k, 21), uv_shift_v=hsh(900 + k, 23),
                 uv_repeat_u=1.2, uv_repeat_v=1.2)

    moss_lo = (0.50, 0.70, 0.44)
    moss_hi = (0.94, 1.0, 0.76)

    # lumpy moss clumps hugging the limbs, with dangling strands
    strand_i = 0
    for li, LD in enumerate(limb_data):
        for ci, t in enumerate((0.28, 0.60)):
            sd = 300 + li * 13 + ci * 7
            p = limb_point(LD[0], LD[1], LD[2], LD[3], LD[4], LD[5], LD[6], t, LD[9], LD[10])
            rl = LD[7] + (LD[8] - LD[7]) * (t ** 0.9)
            ang = li * 1.9 + ci * 2.7 + 0.4
            off = rl * 0.46
            cx = p[0] + math.cos(ang) * off
            cy = p[1] + (0.36 if ci == 0 else -0.42) * off
            cz = p[2] + math.sin(ang) * off
            add_blob(mb, cx, cy, cz, rl * 1.36, rl * 1.02, rl * 1.34, 'moss',
                     seg_w=12, seg_h=5, lump=0.19, seed=sd,
                     rot_x=(hsh(sd, 3) - 0.5) * 0.35, rot_y=-ang, rot_z=(hsh(sd, 5) - 0.5) * 0.25,
                     col_lo=lerp3(moss_lo, (0.56, 0.76, 0.48), 0.25 + 0.2 * hsh(sd, 7)),
                     col_hi=moss_hi)
            if ci == 1:
                for hs_i in range(2):
                    sa = li * 1.7 + hs_i * 2.4 + 0.5
                    add_leaf_card(mb, cx + math.cos(sa) * rl * 0.72, cy - rl * 0.55,
                                  cz + math.sin(sa) * rl * 0.72, sa, -1.35,
                                  (26.0 + 10.0 * hs_i) * (1.35 if giant else 0.85), 5.6, 'moss',
                                  (0.50, 0.70, 0.42), (0.86, 0.98, 0.68), seed=460 + strand_i * 7,
                                  segs=4, bend=3.5, shape='grass', ridge=0.0)
                    strand_i += 1

    # moss patches on the trunk, sunk into the bark so they bulge out of it
    for i, (y, ang, sf, sh, sd) in enumerate([
        (150.0 if giant else 130.0, 0.4, 0.50, 0.52, 401),
        (56.0, 2.2, 0.55, 0.46, 403),
        (26.0, 3.8, 0.62, 0.40, 405),
    ]):
        kx, kz = trunk_axis(trunk, y)
        kr = trunk_radius(trunk, y)
        px = kx + math.cos(ang) * kr * 0.74
        pz = kz + math.sin(ang) * kr * 0.74
        add_blob(mb, px, y, pz, kr * sf, kr * sh, kr * sf * 0.8, 'moss', seg_w=11, seg_h=5,
                 lump=0.08, seed=sd, rot_y=-ang, rot_z=-0.10,
                 col_lo=moss_lo, col_hi=moss_hi)

    cy_num = 0.0
    cy_cnt = 0.0
    reach = 0.0
    for LD in limb_data:
        ex, ey, ez = LD[11], LD[12], LD[13]
        cy_num += ey
        cy_cnt += 1
        hd = math.hypot(ex, ez)
        if hd > reach:
            reach = hd
    for F in fork_tips:
        ex, ey, ez = limb_point(F[0], F[1], F[2], F[3], F[4], F[5], F[6], 1.0, F[7], F[8])
        cy_num += ey * 1.2
        cy_cnt += 1.2
        hd = math.hypot(ex, ez)
        if hd > reach:
            reach = hd
    mb.meta = {'canopy_y': cy_num / max(1e-6, cy_cnt), 'canopy_r': reach + 20.0,
               'height': 615.5 if giant else 399.6}
    return mb


# =====================================================================
#  Rocks, crystals, logs
# =====================================================================
def add_moss_cushion(mb, x, y, z, rx, ry, rz, seed, col_lo=(0.54, 0.72, 0.46),
                     col_hi=(0.90, 1.0, 0.76), tilt=-0.12, rot_y=0.0):
    add_blob(mb, x, y, z, rx, ry, rz, 'moss', seg_w=12, seg_h=6, lump=0.10, seed=seed,
             rot_y=rot_y, rot_z=tilt, col_lo=col_lo, col_hi=col_hi)


def add_rounded_crystal(mb, base, height, radius, rot_x=0.0, rot_y=0.0, rot_z=0.0, cell='crystal',
                        tint=(1.0, 0.72, 0.28), top_tint=(1.0, 0.96, 0.70), sides=8, rings=5,
                        seed=1):
    """A smooth-shaded prismatic crystal: hexagonal faces with softly rounded shoulders,
    bright crystalline ridges along the prism edges and a pointed tip."""
    R = rot_matrix(rot_x, rot_y, rot_z)
    bx, by, bz = base
    ph = hsh(seed, 2) * TAU
    profile = [(0.0, 0.88), (0.07, 1.0), (0.25, 1.0), (0.55, 0.97), (0.74, 0.84), (0.86, 0.60), (0.94, 0.26)]
    n_verts = 12  # 6 corners + 6 face centres of a hexagonal prism
    cos30 = math.cos(math.pi / 6.0)
    grid = []
    for k, (hfrac, rf) in enumerate(profile):
        rr = radius * rf
        row = []
        for j in range(n_verts + 1):
            ang = ph + (j / n_verts) * TAU
            rad_f = 1.0 if (j % 2 == 0) else cos30
            rw = rr * rad_f * (1.0 + 0.015 * math.sin(ang * 2.0 + k * 1.2 + seed))
            p = (math.cos(ang) * rw, height * hfrac, math.sin(ang) * rw)
            v = R @ np.array(p, dtype=np.float64)
            px, py, pz = bx + float(v[0]), by + float(v[1]), bz + float(v[2])
            base_col = lerp3(tint, top_tint, clamp(hfrac * 0.92 + 0.08 * hsh(seed, 5)))
            if j % 2 == 0:
                col = (min(1.0, base_col[0] * 1.26 + 0.12), min(1.0, base_col[1] * 1.26 + 0.12),
                       min(1.0, base_col[2] * 1.22 + 0.10))
            else:
                col = (base_col[0] * 0.74, base_col[1] * 0.72, base_col[2] * 0.70)
            uu = j / n_verts
            vv = hfrac * 0.95 + 0.05 * (0.5 + 0.5 * math.sin(ang * 3.0 + k))
            idx = mb.vert(px, py, pz, cell_uv(cell, uu, vv), col)
            row.append(idx)
        grid.append(row)
    for k in range(len(profile) - 1):
        for j in range(n_verts):
            a = grid[k][j]
            b = grid[k][j + 1]
            c = grid[k + 1][j]
            d = grid[k + 1][j + 1]
            mb.tri(a, b, c)
            mb.tri(b, d, c)
    tip_p = R @ np.array([0.0, height, 0.0], dtype=np.float64)
    tx, ty, tz = bx + float(tip_p[0]), by + float(tip_p[1]), bz + float(tip_p[2])
    tip_col = (min(1.0, top_tint[0] * 1.04), min(1.0, top_tint[1] * 1.04), min(1.0, top_tint[2] * 1.02))
    ci = mb.vert(tx, ty, tz, cell_uv(cell, 0.5, 0.9), tip_col)
    for j in range(n_verts):
        mb.tri(grid[-1][j], grid[-1][j + 1], ci)
    bi = mb.vert(bx, by, bz, cell_uv(cell, 0.5, 0.1), tint)
    for j in range(n_verts):
        mb.tri(grid[0][j + 1], grid[0][j], bi)


def build_boulder():
    mb = MB()
    stone_lo = (0.50, 0.50, 0.44)
    stone_hi = (0.90, 0.86, 0.74)
    rocks = [
        # x, y, z, rx, ry, rz, rot_y, rot_z, lump, crag, seg_w, seg_h, seed
        (0.0, 78.0, 0.0, 114.0, 84.0, 104.0, 0.30, 0.06, 0.10, 0.16, 20, 12, 311),
        (-84.0, 54.0, 26.0, 70.0, 56.0, 66.0, 0.72, 0.05, 0.11, 0.16, 16, 10, 313),
        (88.0, 52.0, -26.0, 66.0, 50.0, 62.0, 2.10, 0.07, 0.11, 0.15, 16, 10, 317),
        (18.0, 118.0, -16.0, 52.0, 40.0, 48.0, 0.52, 0.14, 0.10, 0.14, 16, 9, 319),
        (-24.0, 34.0, 86.0, 42.0, 30.0, 38.0, 0.85, 0.02, 0.11, 0.14, 14, 9, 321),
        (38.0, 32.0, -84.0, 44.0, 30.0, 38.0, 2.60, 0.04, 0.11, 0.14, 14, 9, 323),
        # smaller shoulder stones breaking the outline
        (-120.0, 26.0, -52.0, 30.0, 22.0, 26.0, 1.4, 0.04, 0.11, 0.14, 13, 8, 325),
        (118.0, 24.0, 44.0, 26.0, 19.0, 24.0, 2.2, 0.03, 0.11, 0.14, 13, 8, 327),
        (8.0, 28.0, 96.0, 20.0, 15.0, 18.0, 0.7, 0.02, 0.12, 0.13, 12, 7, 329),
    ]
    for i, R in enumerate(rocks):
        lo = lerp3(stone_lo, (0.62, 0.56, 0.44), 0.22 + 0.30 * hsh(i, 3))
        hi = lerp3(stone_hi, (0.98, 0.90, 0.72), 0.18 + 0.30 * hsh(i, 5))
        add_blob(mb, R[0], R[1], R[2], R[3], R[4], R[5], 'stone', seg_w=R[10], seg_h=R[11],
                 lump=R[8], seed=R[12], crag=R[9], rot_y=R[6], rot_z=R[7],
                 col_lo=lo, col_hi=hi)
    # mossy cushions sunk into the shoulders so they hug the rock tops
    moss_lo = (0.50, 0.72, 0.42)
    moss_hi = (0.94, 1.0, 0.72)
    cushions = [
        (-14.0, 122.0, 2.0, 70.0, 40.0, 62.0, -0.08, 0.0, 331),
        (-50.0, 86.0, 59.0, 34.0, 18.0, 30.0, -0.14, 0.5, 333),
        (64.0, 84.0, 6.0, 28.0, 16.0, 26.0, -0.16, 1.0, 335),
        (44.0, 142.0, -4.0, 26.0, 18.0, 24.0, -0.12, 1.6, 337),
        (-14.0, 54.0, 100.0, 20.0, 13.0, 18.0, -0.18, 2.2, 339),
        (27.0, 52.0, -100.0, 20.0, 13.0, 18.0, -0.18, 2.6, 341),
    ]
    for i, M in enumerate(cushions):
        add_blob(mb, M[0], M[1], M[2], M[3], M[4], M[5], 'moss', seg_w=12, seg_h=5, lump=0.16,
                 seed=M[8], rot_y=M[7], rot_z=M[6],
                 col_lo=lerp3(moss_lo, (0.56, 0.76, 0.46), 0.2 + 0.25 * hsh(i, 3)), col_hi=moss_hi)
    # grass tufts sprouting from the moss
    for i, T in enumerate([(-6.0, 160.0, 0.0, 32.0), (-26.0, 160.0, 10.0, 30.0),
                           (8.0, 159.0, -6.0, 28.0), (64.0, 99.0, 6.0, 26.0),
                           (72.0, 98.0, 4.0, 24.0), (44.0, 159.0, -4.0, 26.0),
                           (50.0, 158.0, 2.0, 24.0), (-14.0, 66.0, 100.0, 22.0),
                           (27.0, 64.0, -100.0, 22.0)]):
        add_grass_tuft(mb, T[0], T[1], T[2], 4, 351 + i * 9, 20.0, T[3], 5.4, spread_r=3.5,
                       col_base=(0.46, 0.68, 0.40), col_tip=(0.92, 1.0, 0.68))
    mb.meta = {'height': 198.0}
    return mb


def build_cliff_outcrop():
    mb = MB()
    stone_lo = (0.50, 0.50, 0.44)
    stone_hi = (0.90, 0.86, 0.74)
    rocks = [
        # x, y, z, rx, ry, rz, rot_y, rot_z, lump, crag, seg_w, seg_h, seed
        (0.0, 60.0, 0.0, 136.0, 80.0, 104.0, 0.0, 0.0, 0.11, 0.17, 20, 12, 361),
        (-96.0, 68.0, 26.0, 86.0, 68.0, 80.0, 0.9, 0.04, 0.11, 0.17, 16, 10, 363),
        (98.0, 62.0, -30.0, 84.0, 70.0, 78.0, 1.6, 0.06, 0.11, 0.17, 16, 10, 367),
        (0.0, 138.0, 0.0, 104.0, 84.0, 90.0, 0.4, 0.02, 0.10, 0.16, 17, 10, 369),
        (-12.0, 216.0, 2.0, 80.0, 60.0, 72.0, 1.1, 0.03, 0.10, 0.15, 16, 9, 371),
        (86.0, 172.0, -24.0, 50.0, 62.0, 48.0, 2.3, 0.08, 0.10, 0.15, 14, 9, 373),
        (-64.0, 40.0, 64.0, 56.0, 38.0, 48.0, 0.5, 0.03, 0.11, 0.15, 14, 9, 377),
        (52.0, 46.0, -70.0, 58.0, 36.0, 44.0, 1.9, 0.05, 0.11, 0.15, 14, 9, 379),
    ]
    for i, R in enumerate(rocks):
        lo = lerp3(stone_lo, (0.62, 0.56, 0.44), 0.22 + 0.30 * hsh(i, 3))
        hi = lerp3(stone_hi, (0.98, 0.90, 0.72), 0.18 + 0.28 * hsh(i, 5))
        add_blob(mb, R[0], R[1], R[2], R[3], R[4], R[5], 'stone', seg_w=R[10], seg_h=R[11],
                 lump=R[8], seed=R[12], crag=R[9], rot_y=R[6], rot_z=R[7],
                 col_lo=lo, col_hi=hi)
    # loose chips at the base
    chips = [(132.0, 16.0, 36.0, 26.0, 16.0, 22.0, 1.0, 401),
             (-134.0, 14.0, -32.0, 21.0, 13.0, 18.0, 1.2, 403),
             (38.0, 12.0, 84.0, 19.0, 11.0, 16.0, 1.4, 405),
             (-86.0, 10.0, -80.0, 17.0, 10.0, 14.0, 2.2, 407),
             (84.0, 22.0, 104.0, 14.0, 9.0, 12.0, 0.8, 409),
             (-42.0, 18.0, 128.0, 16.0, 10.0, 13.0, 1.7, 411)]
    for i, C in enumerate(chips):
        add_blob(mb, C[0], C[1], C[2], C[3], C[4], C[5], 'stone', seg_w=11, seg_h=6, lump=0.12,
                 crag=0.12, seed=C[7], rot_y=C[6],
                 col_lo=lerp3(stone_lo, (0.64, 0.58, 0.46), 0.4), col_hi=stone_hi)
    # mossy caps sunk into the summit and shoulders so they hug the rock tops
    moss_lo = (0.50, 0.72, 0.42)
    moss_hi = (0.94, 1.0, 0.72)
    cushions = [
        (-10.0, 188.0, 2.0, 60.0, 34.0, 52.0, -0.06, 0.0, 381),
        (-12.0, 260.0, 2.0, 40.0, 22.0, 36.0, -0.10, 1.2, 383),
        (104.0, 220.0, -12.0, 22.0, 15.0, 20.0, -0.14, 2.2, 385),
        (-67.0, 113.0, 68.0, 36.0, 22.0, 32.0, -0.14, 0.9, 387),
        (73.0, 109.0, -72.0, 32.0, 20.0, 28.0, -0.14, 1.6, 389),
    ]
    for i, M in enumerate(cushions):
        add_blob(mb, M[0], M[1], M[2], M[3], M[4], M[5], 'moss', seg_w=12, seg_h=5, lump=0.16,
                 seed=M[8], rot_y=M[7], rot_z=M[6],
                 col_lo=lerp3(moss_lo, (0.56, 0.76, 0.46), 0.2 + 0.25 * hsh(i, 3)), col_hi=moss_hi)
    for i, T in enumerate([(-10.0, 220.0, 2.0, 30.0), (-32.0, 219.0, 8.0, 28.0),
                           (8.0, 219.0, -4.0, 26.0), (-12.0, 280.0, 2.0, 28.0),
                           (-24.0, 279.0, 8.0, 26.0), (104.0, 234.0, -12.0, 24.0),
                           (110.0, 233.0, -8.0, 22.0), (-67.0, 133.0, 68.0, 24.0),
                           (73.0, 128.0, -72.0, 24.0)]):
        add_grass_tuft(mb, T[0], T[1], T[2], 4, 451 + i * 9, 18.0, T[3], 5.0, spread_r=3.0,
                       col_base=(0.46, 0.68, 0.40), col_tip=(0.92, 1.0, 0.68))

    amber = ((0.94, 0.40, 0.06), (1.0, 0.84, 0.28))
    gold = ((1.0, 0.68, 0.10), (1.0, 0.96, 0.48))
    pale = ((1.0, 0.82, 0.34), (1.0, 0.98, 0.74))
    sky = ((0.12, 0.48, 0.95), (0.74, 0.94, 1.0))
    crystals = [
        # rock index, heading, phi, tilt, height, radius, tint, seed
        (4, 0.35, 0.62, 0.58, 118.0, 23.0, amber, 811),
        (4, 2.65, 0.50, 0.52, 96.0, 19.0, gold, 813),
        (4, 3.95, 0.40, 0.50, 76.0, 16.0, sky, 815),
        (3, 0.85, 0.48, 0.58, 96.0, 19.0, gold, 817),
        (3, 3.95, 0.50, 0.56, 88.0, 17.5, amber, 819),
        (3, 5.55, 0.36, 0.52, 64.0, 14.0, pale, 821),
        (5, 0.50, 0.34, 0.64, 74.0, 15.5, amber, 823),
        (5, 2.85, 0.28, 0.60, 60.0, 13.0, sky, 825),
        (2, 0.85, 0.44, 0.60, 78.0, 15.5, sky, 827),
        (2, 2.55, 0.22, 0.76, 54.0, 11.5, gold, 829),
        (1, 3.85, 0.42, 0.60, 74.0, 15.0, amber, 831),
        (1, 0.30, 0.34, 0.70, 52.0, 11.5, pale, 833),
        (0, 1.30, 0.22, 0.78, 56.0, 12.5, gold, 835),
        (0, 4.10, 0.20, 0.80, 48.0, 11.0, amber, 837),
    ]
    for ri, heading, phi, tilt, h, rad, tint_pair, seed in crystals:
        R = rocks[ri]
        bx = R[0] + math.cos(heading) * math.cos(phi) * R[3] * 0.88
        by = R[1] + math.sin(phi) * R[4] * 0.88
        bz = R[2] + math.sin(heading) * math.cos(phi) * R[5] * 0.88
        add_rounded_crystal(mb, (bx, by, bz), h, rad, rot_x=0.0, rot_y=-heading, rot_z=-tilt,
                            cell='crystal', tint=tint_pair[0], top_tint=tint_pair[1],
                            sides=8, rings=5, seed=seed)
    mb.meta = {'height': 298.0}
    return mb


def build_shore_rock():
    mb = MB()
    stone_lo = (0.44, 0.46, 0.40)
    stone_hi = (0.86, 0.80, 0.66)
    rocks = [
        (0.0, 24.0, 0.0, 46.0, 28.0, 40.0, 0.4, 0.0, 0.11, 0.15, 16, 10, 711),
        (-32.0, 17.0, 18.0, 26.0, 18.0, 24.0, 1.3, 0.04, 0.11, 0.15, 13, 8, 713),
        (26.0, 28.0, -14.0, 23.0, 16.0, 21.0, 2.1, 0.06, 0.11, 0.14, 13, 8, 715),
        (7.0, 9.0, 30.0, 18.0, 11.0, 16.0, 0.9, 0.0, 0.11, 0.14, 12, 7, 717),
        (-24.0, 8.0, -32.0, 15.0, 10.0, 14.0, 1.6, 0.05, 0.11, 0.14, 12, 7, 718),
    ]
    for i, R in enumerate(rocks):
        add_blob(mb, R[0], R[1], R[2], R[3], R[4], R[5], 'shore_stone', seg_w=R[10], seg_h=R[11],
                 lump=R[8], seed=R[12], crag=R[9], rot_y=R[6], rot_z=R[7],
                 col_lo=lerp3(stone_lo, (0.54, 0.52, 0.42), 0.25 + 0.30 * hsh(i, 3)),
                 col_hi=lerp3(stone_hi, (0.94, 0.88, 0.70), 0.25))
    # wet shell-sand skirt around the waterline
    add_blob(mb, 0.0, 4.5, 0.0, 52.0, 6.0, 44.0, 'shore_stone', seg_w=16, seg_h=5, lump=0.10,
             seed=719, col_lo=(0.72, 0.62, 0.44), col_hi=(0.96, 0.88, 0.68))
    moss_lo = (0.50, 0.72, 0.42)
    moss_hi = (0.94, 1.0, 0.72)
    add_moss_cushion(mb, 0.0, 43.5, 0.0, 25.0, 9.0, 21.0, 721, tilt=-0.12, col_lo=moss_lo, col_hi=moss_hi)
    add_moss_cushion(mb, -30.0, 29.5, 17.0, 14.0, 7.0, 12.0, 723, tilt=-0.16, col_lo=moss_lo, col_hi=moss_hi)
    add_moss_cushion(mb, 24.0, 31.0, -13.0, 11.0, 6.0, 10.0, 725, tilt=-0.14, col_lo=moss_lo, col_hi=moss_hi)
    for i, T in enumerate([(-6.0, 50.0, 0.0, 20.0), (20.0, 42.0, -10.0, 18.0)]):
        add_grass_tuft(mb, T[0], T[1], T[2], 3, 751 + i * 7, 14.0, T[3], 4.2, spread_r=2.5,
                       col_base=(0.46, 0.68, 0.40), col_tip=(0.92, 1.0, 0.68))
    mb.meta = {'height': 52.0}
    return mb


def build_pebble():
    mb = MB()
    stone_lo = (0.50, 0.50, 0.44)
    stone_hi = (0.86, 0.82, 0.68)
    pebs = [
        (0.0, 8.0, 0.0, 13.5, 8.8, 12.5, 0.0, 0.0, 0.10, 0.14, 14, 8, 701),
        (13.0, 6.0, 6.0, 9.0, 6.2, 8.6, 0.0, 1.4, 0.10, 0.14, 12, 7, 703),
        (-9.0, 5.0, -7.0, 7.4, 5.4, 7.2, 0.0, 2.2, 0.10, 0.14, 12, 7, 705),
        (4.0, 3.6, -11.0, 4.8, 3.6, 4.6, 0.0, 0.8, 0.10, 0.13, 11, 6, 707),
        (-15.0, 3.2, 8.0, 4.0, 3.0, 3.8, 0.0, 1.9, 0.10, 0.13, 11, 6, 709),
    ]
    for i, P in enumerate(pebs):
        add_blob(mb, P[0], P[1], P[2], P[3], P[4], P[5], 'pebble', seg_w=P[10], seg_h=P[11],
                 lump=P[8], seed=P[12], crag=P[9], rot_y=P[7],
                 col_lo=lerp3(stone_lo, (0.70, 0.66, 0.52), 0.3 + 0.25 * hsh(i, 3)),
                 col_hi=lerp3(stone_hi, (0.98, 0.92, 0.76), 0.3))
    mb.meta = {'height': 18.0}
    return mb


def build_fallen_log():
    mb = MB()
    bark_lo = (0.52, 0.48, 0.38)
    bark_hi = (0.94, 0.88, 0.74)
    rings = [
        (-70.0, 15.5, 2.4, 13.0, 0.15),
        (-52.0, 16.5, 1.4, 15.5, 0.4),
        (-30.0, 16.4, 0.4, 17.2, 0.6),
        (-6.0, 16.0, -0.4, 17.6, 0.8),
        (18.0, 15.8, 0.4, 17.0, 1.05),
        (42.0, 15.0, 0.0, 15.4, 1.3),
        (58.0, 13.8, -0.5, 13.2, 1.55),
        (70.0, 12.8, -0.8, 11.2, 1.75),
    ]
    add_tube(mb, rings, sides=20, cell='bark', ridges=7, ridge_amp=0.075, ridge_phase=0.8,
             seed=731, col_lo=bark_lo, col_hi=bark_hi, uv_shift_u=0.18, uv_shift_v=0.22,
             cap_top=True, cap_bottom=True, moss_base=0.0, noise=0.035, u_scale=2.0, v_scale=2.6)
    # pale splintered wood at both broken ends, proud of the bark caps
    _log_end(mb, 70.6, 12.8, -0.8, 1.0, 0.06, -0.02, 11.4, 733)
    _log_end(mb, -70.6, 15.5, 2.4, -1.0, 0.06, 0.0, 13.2, 735)
    # snapped branch stub rising off the log with a pale splinter tip
    stub = [
        (8.0, 26.5, 0.5, 6.0, 0.0),
        (11.5, 34.0, 1.6, 4.6, 0.25),
        (14.5, 42.0, 3.0, 3.4, 0.45),
        (17.0, 49.0, 4.8, 2.2, 0.7),
    ]
    add_tube(mb, stub, sides=10, cell='bark', ridges=4, ridge_amp=0.07, ridge_phase=1.4,
             seed=737, col_lo=(0.56, 0.52, 0.42), col_hi=(0.92, 0.86, 0.72),
             cap_top=True, cap_bottom=False, noise=0.03, u_scale=1.6, v_scale=1.5)
    _log_end(mb, 17.2, 49.2, 4.9, 0.38, 0.85, 0.36, 2.5, 739)
    # moss cushions draped along the top
    moss_lo = (0.40, 0.58, 0.34)
    moss_hi = (0.80, 0.90, 0.56)
    mosses = [
        (-26.0, 28.0, 1.0, 28.0, 10.0, 18.0, 0.25, 741),
        (20.0, 27.4, -0.6, 24.0, 9.4, 15.0, 0.75, 743),
        (-54.0, 26.0, 4.0, 14.0, 7.0, 12.0, 0.1, 745),
    ]
    for i, M in enumerate(mosses):
        add_blob(mb, M[0], M[1], M[2], M[3], M[4], M[5], 'moss', seg_w=12, seg_h=6, lump=0.22,
                 seed=M[7], rot_y=M[6], rot_z=-0.05,
                 col_lo=lerp3(moss_lo, (0.48, 0.68, 0.40), 0.25 + 0.25 * hsh(i, 3)),
                 col_hi=moss_hi)
        # fuzzy moss filaments softening the cushion rim
        for k in range(5):
            fa = M[6] + k * TAU / 5.0 + hsh(M[7] + k * 3, 7) * 0.6
            fr = (0.25 + 0.7 * hsh(M[7] + k * 5, 9)) * min(M[3], M[5]) * 0.72
            add_grass_tuft(mb, M[0] + math.cos(fa) * fr, M[1] + M[4] * 0.72,
                           M[2] + math.sin(fa) * fr, 4, 781 + i * 31 + k * 7,
                           3.0, 8.0, 2.4, spread_r=1.6,
                           col_base=(0.36, 0.56, 0.30), col_tip=(0.74, 0.92, 0.52))
    for i, T in enumerate([(-40.0, 36.0, 1.0, 26.0), (-8.0, 36.0, -1.0, 28.0),
                           (24.0, 36.0, 0.0, 25.0), (-58.0, 32.5, 4.0, 21.0), (44.0, 29.0, 0.5, 20.0)]):
        add_grass_tuft(mb, T[0], T[1], T[2], 3, 761 + i * 7, 16.0, T[3], 4.6, spread_r=2.8,
                       col_base=(0.46, 0.68, 0.40), col_tip=(0.92, 1.0, 0.68))
    # rooty knot and a broken wood chip beside the log
    add_blob(mb, -57.0, 5.2, 13.5, 14.0, 8.0, 12.0, 'bark', seg_w=13, seg_h=7, lump=0.14,
             seed=771, rot_y=0.6, col_lo=(0.56, 0.52, 0.42), col_hi=(0.92, 0.86, 0.72))
    add_blob(mb, 76.0, 4.2, 8.0, 8.0, 4.2, 6.0, 'wood', seg_w=11, seg_h=5, lump=0.12,
             seed=773, rot_y=1.1, col_lo=(0.80, 0.72, 0.54), col_hi=(1.0, 0.94, 0.80))
    mb.meta = {'height': 54.0, 'length': 144.0}
    return mb


def _log_end(mb, cx, cy, cz, nx, ny, nz, r, seed, cell='wood'):
    n = np.array([nx, ny, nz], dtype=np.float64)
    ln = float(np.linalg.norm(n)) or 1.0
    n = n / ln
    ref = np.array([1.0, 0.0, 0.0]) if abs(n[0]) < 0.9 else np.array([0.0, 0.0, 1.0])
    u = ref - n * float(np.dot(ref, n))
    u = u / float(np.linalg.norm(u))
    v = np.cross(n, u)
    lobes = 10
    center = np.array([cx, cy, cz]) + n * 1.1
    hi = (1.0, 0.96, 0.84)
    lo = (0.84, 0.74, 0.56)
    ci = mb.vert(float(center[0]), float(center[1]), float(center[2]),
                 cell_uv(cell, 0.5, 0.5, hsh(seed, 3), hsh(seed, 5)), hi)
    rings = []
    for k in range(2):
        rr = r * (0.55 if k == 0 else 1.0)
        rr2 = rr * (1.0 + (0.0 if k == 0 else 0.0))
        ring = []
        for i in range(lobes):
            a = i * TAU / lobes
            jag = 1.0 + 0.09 * math.sin(a * 3.0 + seed * 0.7) + 0.05 * math.sin(a * 5.0 + seed * 1.3)
            off = 1.0 if k == 0 else 0.0
            p = np.array([cx, cy, cz]) + n * off + u * (math.cos(a) * rr * jag) + v * (math.sin(a) * rr * jag)
            col = lerp3(lo, hi, 0.35 + 0.55 * (0.5 + 0.5 * math.cos(a * 2.0 + seed * 0.4)))
            if k == 0:
                col = (min(1.0, col[0] * 1.06), min(1.0, col[1] * 1.04), min(1.0, col[2] * 0.96))
            uu = 0.5 + 0.48 * math.cos(a) * (rr / r)
            vv = 0.5 + 0.48 * math.sin(a) * (rr / r)
            idx = mb.vert(float(p[0]), float(p[1]), float(p[2]),
                          cell_uv(cell, uu, vv, hsh(seed, 7), hsh(seed, 9)), col)
            ring.append(idx)
        rings.append(ring)
    for i in range(lobes):
        j = (i + 1) % lobes
        mb.tri(ci, rings[0][i], rings[0][j])
        mb.tri(rings[0][i], rings[1][i], rings[1][j])
        mb.tri(rings[0][i], rings[1][j], rings[0][j])
    # a few splinter shards sticking out
    for s in range(3):
        sa = seed * 0.7 + s * 2.1
        sx = cx + math.cos(sa) * r * 0.35
        sz = cz + math.sin(sa) * r * 0.35
        sy = cy + (0.4 + 0.5 * hsh(seed + s, 17)) * 5.0
        add_leaf_card(mb, sx, sy, sz, sa, 1.25, 7.0 + 3.0 * hsh(seed + s, 19), 2.8, cell,
                      (0.86, 0.76, 0.58), (1.0, 0.96, 0.84), seed=seed + s * 5, segs=2,
                      bend=1.5, shape='grass', ridge=0.0)


# =====================================================================
#  Foliage, flowers, grass
# =====================================================================
def _bush_body(mb, seed, flower=False):
    leaf_lo = (0.28, 0.48, 0.22)
    leaf_hi = (0.74, 0.90, 0.44)
    light_lo = (0.42, 0.62, 0.30)
    light_hi = (0.92, 1.0, 0.58)
    lobes = [
        (0.0, 24.0, 0.0, 30.0, 20.0, 28.0, 'oak_leaf', 0.0, 0.16, 0.0, 511),
        (-23.0, 22.0, 10.0, 23.0, 17.5, 21.0, 'oak_leaf', 0.06, 1.2, 0.0, 513),
        (24.0, 21.0, -10.0, 22.0, 17.0, 20.0, 'oak_leaf', 0.0, 2.4, 0.03, 517),
        (2.0, 38.0, 4.0, 20.0, 16.0, 18.0, 'oak_light', 0.03, 0.8, 0.05, 519),
        (-13.0, 36.0, -11.0, 17.0, 14.0, 16.0, 'oak_light', 0.0, 0.4, 0.03, 521),
        (15.0, 34.0, 12.0, 17.0, 13.5, 15.0, 'oak_light', 0.05, 1.8, 0.0, 523),
        (0.0, 46.0, -2.0, 15.0, 12.0, 14.0, 'oak_light', 0.02, 1.1, 0.04, 525),
        (-2.0, 26.0, -24.0, 19.0, 14.0, 16.0, 'oak_leaf', 0.0, 0.6, 0.0, 527),
        (6.0, 25.0, 24.0, 18.0, 13.5, 15.0, 'oak_leaf', 0.04, 1.4, 0.0, 529),
    ]
    for i, L in enumerate(lobes):
        lo = leaf_lo if L[6] == 'oak_leaf' else lerp3(leaf_lo, light_lo, 0.8)
        hi = leaf_hi if L[6] == 'oak_leaf' else light_hi
        add_blob(mb, L[0], L[1], L[2], L[3], L[4], L[5], L[6], seg_w=12, seg_h=5, lump=0.10,
                 seed=L[10], rot_x=L[7], rot_y=L[8], rot_z=L[9],
                 col_lo=(lo[0] * 0.80, lo[1] * 0.80, lo[2] * 0.78),
                 col_hi=(hi[0] * 0.86, hi[1] * 0.86, hi[2] * 0.80))
        add_leaf_fan(mb, L[0], L[1], L[2], L[3], L[4], L[5], 11, 600 + L[10] * 23,
                     'oak_light' if i % 2 else 'oak_leaf',
                     light_lo if i % 2 else leaf_lo, light_hi if i % 2 else leaf_hi,
                     leaf_len=34.0, leaf_width=17.0, segs=2, bend=7.0, ridge=0.14,
                     min_phi=-0.15, max_phi=1.20, lift=0.3, pitch_lo=0.04, pitch_hi=0.45)
    # woody twigs poking out from the leafy mass
    bark_lo = (0.52, 0.48, 0.36)
    bark_hi = (0.90, 0.86, 0.70)
    twigs = [
        (-10.0, 36.0, 6.0, 0.55, 0.75, 0.42, 30.0, 3.0, 1.0, 531),
        (8.0, 44.0, -4.0, 0.4, 0.85, -0.3, 26.0, 2.8, 0.9, 533),
        (18.0, 30.0, 14.0, 0.8, 0.5, 0.4, 24.0, 2.6, 0.9, 535),
    ]
    for i, T in enumerate(twigs):
        make_limb(mb, T[0], T[1], T[2], T[3], T[4], T[5], T[6], T[7], T[8], steps=2, sides=6,
                  sag=(0.0, 2.0, 0.0), cell='bark', ridges=3, ridge_amp=0.05, seed=T[9],
                  col_lo=bark_lo, col_hi=bark_hi, cap=False, v_scale=1.2, u_scale=1.2)
    return lobes


def build_bush():
    mb = MB()
    _bush_body(mb, 511, flower=False)
    mb.meta = {'height': 63.0}
    return mb


def build_flowering_bush():
    mb = MB()
    lobes = _bush_body(mb, 551, flower=True)
    # blossoms nestled onto the lobe shoulders: pink, butter, cream, lavender and rose
    blossoms = [
        (1, -4.0, 6.0, 6.0, (1.0, 0.52, 0.76)),
        (2, -3.0, 8.0, 5.6, (1.0, 0.82, 0.42)),
        (6, 0.0, 1.0, 5.8, (1.0, 0.92, 0.70)),
        (3, -10.0, -12.0, 5.4, (1.0, 0.46, 0.60)),
        (5, -2.0, 5.0, 5.2, (0.84, 0.68, 1.0)),
        (2, -1.0, -10.0, 5.0, (1.0, 0.52, 0.76)),
        (0, 4.0, 9.0, 5.2, (1.0, 0.82, 0.42)),
        (8, 3.0, 6.0, 4.8, (1.0, 0.46, 0.60)),
        (7, -3.0, 2.0, 4.6, (1.0, 0.92, 0.70)),
        (4, 2.0, -3.0, 4.4, (0.84, 0.68, 1.0)),
        (1, -8.0, -4.0, 4.6, (1.0, 0.46, 0.60)),
        (3, -3.0, 12.0, 4.4, (1.0, 0.92, 0.70)),
        (5, -8.0, -6.0, 4.2, (1.0, 0.82, 0.42)),
        (8, -4.0, -8.0, 4.0, (1.0, 0.52, 0.76)),
        (0, 9.0, -6.0, 4.2, (0.84, 0.68, 1.0)),
    ]
    for i, B in enumerate(blossoms):
        li, ox, oz, r, t = B
        L = lobes[li]
        cx, cy, cz, rx, ry, rz = L[0], L[1], L[2], L[3], L[4], L[5]
        k = 1.0 - (ox / rx) ** 2 - (oz / rz) ** 2
        s = math.sqrt(max(0.0, k))
        bx = cx + ox
        bz = cz + oz
        by = cy + ry * s - r * 0.28
        sd = 573 + i
        lo = (t[0] * 0.84, t[1] * 0.84, t[2] * 0.84)
        hi = (min(1.0, t[0] * 1.04), min(1.0, t[1] * 1.04), min(1.0, t[2] * 1.04))
        hr = hsh(i, 571)
        add_blossom_head(mb, bx, by, bz, r, lo, hi, seed=sd + 10,
                         petals=6, tilt=(hr - 0.5) * 0.35, heading=hr * TAU)
        # warm golden bloom centre nestled on the dome
        add_blob(mb, bx, by + r * 0.55, bz, r * 0.42, r * 0.20, r * 0.42,
                 'mushroom', seg_w=9, seg_h=5, lump=0.04, seed=581 + i,
                 col_lo=(0.86, 0.62, 0.28), col_hi=(1.0, 0.92, 0.60))
    mb.meta = {'height': 63.0}
    return mb


def add_blossom_head(mb, x, y, z, r, lo, hi, seed, petals=6, tilt=0.0, heading=0.0):
    """A rounded, domed blossom crown with petal blades fanning out over it."""
    add_blob(mb, x, y, z, r, r * 0.72, r, 'petal', seg_w=10, seg_h=5, lump=0.06,
             seed=seed, rot_x=tilt, rot_y=heading, rot_z=0.0, col_lo=lo, col_hi=hi)
    for p in range(petals):
        a = heading + p * TAU / petals + (hsh(seed + p, 5) - 0.5) * 0.2
        ln = r * (1.15 + 0.35 * hsh(seed + p, 7))
        w = r * 0.62
        add_leaf_card(mb, x, y + r * 0.28, z, a, 0.30 + 0.20 * hsh(seed + p, 9),
                      ln, w, 'petal', lo, hi, seed=seed + p * 3, segs=2,
                      bend=ln * 0.22, shape='petal', ridge=0.15)


def build_fern():
    mb = MB()
    moss_lo = (0.54, 0.72, 0.46)
    moss_hi = (0.90, 1.0, 0.76)
    leaf_lo = (0.44, 0.62, 0.38)
    leaf_hi = (0.88, 0.98, 0.68)
    light_lo = (0.58, 0.76, 0.48)
    light_hi = (0.98, 1.0, 0.78)
    # rounded mossy crown mound hiding the frond roots
    add_blob(mb, 0.0, 3.6, 0.0, 12.5, 5.6, 12.5, 'moss', seg_w=12, seg_h=5, lump=0.08, seed=481,
             col_lo=moss_lo, col_hi=moss_hi)
    frond_count = 7
    y0 = 7.0
    for i in range(frond_count):
        h = i * TAU / frond_count + 0.32 + (hsh(i, 487) - 0.5) * 0.22
        lean = 0.84 + hsh(i, 489) * 0.06
        height = 27.0 * (0.92 + hsh(i, 491) * 0.16)
        bend = 10.0
        dx = math.cos(h)
        dz = math.sin(h)
        sd = 493 + i
        # slender arching stem tube built as a curved tube
        stem_rings = []
        for s in range(6):
            t = s / 5.0
            drift = height * lean * t * t + bend * math.sin(math.pi * t) * t
            yy = y0 + height * t * (1.0 - 0.06 * t)
            stem_rings.append((dx * drift, yy, dz * drift, 1.55 * (1.0 - 0.55 * t), t * 2.0))
        add_tube(mb, stem_rings, sides=6, cell='grass', ridges=1, ridge_amp=0.03,
                 ridge_phase=0.3, seed=sd, col_lo=(0.42, 0.62, 0.36), col_hi=(0.80, 0.94, 0.60),
                 cap_top=True, cap_bottom=False, noise=0.02)
        # paired pinnae leaflets extending to either side of the arching stem
        leaf_ts = [0.14, 0.25, 0.37, 0.48, 0.60, 0.71, 0.81, 0.90]
        for k, t0 in enumerate(leaf_ts):
            drift = height * lean * t0 * t0 + bend * math.sin(math.pi * t0) * t0
            yy = y0 + height * t0 * (1.0 - 0.06 * t0)
            sc = 1.0 - 0.34 * t0
            for side in (-1, 1):
                ln = 11.8 * sc * (0.9 + 0.2 * hsh(sd + k * 3 + side, 501))
                w = 5.8 * sc
                h2 = h + side * 1.10
                cell = 'oak_light' if ((i + k + (1 if side > 0 else 0)) % 2) else 'oak_leaf'
                lo = light_lo if cell == 'oak_light' else leaf_lo
                hi = light_hi if cell == 'oak_light' else leaf_hi
                lsd = 501 + i * 19 + k * 5 + (1 if side > 0 else 0)
                pitch = 0.30 + 0.20 * hsh(lsd, 503)
                add_leaf_card(mb, dx * drift, yy + 0.5, dz * drift, h2, pitch,
                              ln, w, cell, lo, hi, seed=lsd, segs=2, bend=2.4,
                              shape='leaf', ridge=0.10)
        # tip leaflet aligned with the frond tangent
        drift = height * lean
        yy = y0 + height * 0.93
        add_leaf_card(mb, dx * drift, yy + 0.8, dz * drift, h, 0.42, 12.0, 5.0,
                      'oak_light', light_lo, light_hi, seed=601 + i, segs=2, bend=2.8,
                      shape='leaf', ridge=0.10)
    # young upright shoots in the centre
    for i in range(4):
        a = i * TAU / 4 + 0.4
        add_leaf_card(mb, 0.0, 8.0, 0.0, a, 0.85, 15.0 + i * 3.0, 4.8,
                      'oak_light', light_lo, light_hi, seed=611 + i, segs=2, bend=3.6,
                      shape='leaf', ridge=0.10)
    mb.meta = {'height': 40.0}
    return mb


def _add_mushroom_cap(mb, cx, cy, cz, rx, ry, rz, tint, seed, rot_y=0.0, tilt=0.0):
    """A domed mushroom cap with a rolled rim, smooth underside and pale warts."""
    sides = 20
    rings = 8
    ph = hsh(seed, 1) * TAU
    R = rot_matrix(tilt, rot_y, 0.0)
    grid = []
    for i in range(rings + 1):
        phi = -math.pi / 2 + (i / rings) * math.pi
        cph = math.cos(phi)
        sph = math.sin(phi)
        row = []
        for j in range(sides + 1):
            theta = ph + (j / sides) * TAU
            # lumpy organic dome; slightly squashed lower rim
            lf = 1.0 + 0.035 * math.sin(theta * 5.0 + seed * 0.4) * math.cos(phi * 2.0)
            dx = cph * math.cos(theta) * rx * lf
            dy = sph * ry * lf
            dz = cph * math.sin(theta) * rz * lf
            p = R @ np.array([dx, dy, dz], dtype=np.float64)
            px = cx + float(p[0])
            py = cy + float(p[1])
            pz = cz + float(p[2])
            t = clamp((math.sin(phi) + 1.0) * 0.5)
            lo = (tint[0] * 0.82, tint[1] * 0.82, tint[2] * 0.82)
            hi = (min(1.0, tint[0] * 1.08), min(1.0, tint[1] * 1.05), min(1.0, tint[2] * 1.02))
            grad = lerp3(lo, hi, t ** 1.2)
            jit = 0.94 + 0.08 * math.sin(dx * 0.5 + dz * 0.4 + seed)
            col = (grad[0] * jit, grad[1] * jit, grad[2] * jit)
            uu = (j / sides) * 2.0
            vv = (1.0 - (i / rings)) * 1.5
            idx = mb.vert(px, py, pz, cell_uv('mushroom', uu, vv, hsh(seed, 21), hsh(seed, 23)), col)
            row.append(idx)
        grid.append(row)
    for i in range(rings):
        for j in range(sides):
            a = grid[i][j]
            b = grid[i][j + 1]
            c = grid[i + 1][j]
            d = grid[i + 1][j + 1]
            mb.tri(a, c, b)
            mb.tri(c, d, b)
    # pale warts scattered over the dome
    for k in range(4):
        a = k * 1.7 + seed * 0.3
        e = 0.55 + 0.25 * hsh(seed + k, 5)
        wx = cx + math.cos(a) * rx * 0.46 * math.cos(e)
        wy = cy + ry * 0.82 * math.sin(e)
        wz = cz + math.sin(a) * rz * 0.46 * math.cos(e)
        add_blob(mb, wx, wy, wz, rx * 0.16, rx * 0.09, rx * 0.15, 'petal', seg_w=10, seg_h=6,
                 lump=0.04, seed=seed + 70 + k, col_lo=(0.96, 0.94, 0.86),
                 col_hi=(1.0, 1.0, 0.96), uv_repeat_u=1.2, uv_repeat_v=1.2)


def build_mushroom():
    mb = MB()
    # mossy cushion hiding the stem roots
    add_blob(mb, 0.0, 4.0, 0.0, 15.0, 5.4, 15.0, 'moss', seg_w=12, seg_h=5, lump=0.08, seed=651,
             col_lo=(0.54, 0.72, 0.46), col_hi=(0.90, 1.0, 0.76))
    shrooms = [
        # x, z, stem h, cap rx, cap ry, cap tint, seed
        (-10.0, 2.0, 20.0, 11.5, 9.5, (1.0, 0.78, 0.52), 621),
        (7.0, -5.0, 27.0, 12.5, 10.5, (1.0, 0.64, 0.40), 623),
        (1.0, 8.0, 15.0, 9.5, 7.5, (1.0, 0.88, 0.64), 625),
    ]
    for i, S in enumerate(shrooms):
        x, z, h, rx, ry, tint, seed = S
        bendx = 0.9 + 0.2 * hsh(seed, 3)
        bendz = 0.5 + 0.2 * hsh(seed, 5)
        rings = [
            (x, 0.0, z, 4.8, 0.0),
            (x + bendx * 0.30, h * 0.32, z + bendz * 0.30, 3.8, 0.2),
            (x + bendx * 0.62, h * 0.66, z + bendz * 0.62, 3.1, 0.4),
            (x + bendx, h, z + bendz, 2.9, 0.6),
        ]
        add_tube(mb, rings, sides=12, cell='mushroom', ridges=2, ridge_amp=0.04, ridge_phase=0.4,
                 seed=seed, col_lo=(0.86, 0.76, 0.60), col_hi=(1.0, 0.94, 0.78),
                 cap_top=True, cap_bottom=False, noise=0.025, u_scale=1.6, v_scale=1.4,
                 uv_shift_u=hsh(seed, 11) * 0.4, uv_shift_v=hsh(seed, 13) * 0.4)
        cx = x + bendx
        cz = z + bendz
        cap_y = h + ry * 0.30
        _add_mushroom_cap(mb, cx, cap_y, cz, rx, ry * 0.78, rx, tint, seed + 10,
                          rot_y=i * 1.3, tilt=-0.06)
    mb.meta = {'height': 40.0}
    return mb


def build_reed():
    mb = MB()
    # root cushion
    add_blob(mb, 0.0, 2.5, 0.0, 13.0, 4.8, 13.0, 'moss', seg_w=12, seg_h=5, lump=0.08, seed=691,
             col_lo=(0.54, 0.72, 0.46), col_hi=(0.90, 1.0, 0.76))
    stalks = [
        (-9.0, 0.0, 0.10, 0.04, 82.0), (4.0, 3.0, -0.09, 0.07, 96.0),
        (11.0, -3.0, 0.15, -0.05, 76.0), (-2.0, -8.0, -0.07, 0.12, 88.0),
        (7.0, 9.0, 0.05, -0.10, 72.0), (0.0, 2.0, 0.0, 0.0, 100.0),
    ]
    for i, S in enumerate(stalks):
        x, z, sx, sz, ln = S
        tipx = x + ln * sx
        tipz = z + ln * sz
        rings = []
        for k in range(7):
            t = k / 6.0
            r = 2.9 * (1.0 - 0.50 * t)
            rings.append((x + (tipx - x) * t + 0.6 * math.sin(t * 4.0 + i) * t,
                          ln * t,
                          z + (tipz - z) * t + 0.5 * math.cos(t * 3.0 + i) * t,
                          r, t * 2.0))
        add_tube(mb, rings, sides=9, cell='reed', ridges=2, ridge_amp=0.04, ridge_phase=0.2,
                 seed=661 + i, col_lo=(0.44, 0.64, 0.38), col_hi=(0.86, 0.96, 0.66),
                 cap_top=True, cap_bottom=False, noise=0.025, u_scale=1.5, v_scale=2.4,
                 uv_shift_u=hsh(661 + i, 11) * 0.4, uv_shift_v=hsh(661 + i, 13) * 0.4)
        # slender brown cattail head near the tip: a bulging capsule along the stalk
        hx = x + (tipx - x) * 0.88 + 0.3
        hz = z + (tipz - z) * 0.88
        hy = ln * 0.87
        crings = [
            (hx - sx * 3.0, hy - 10.5, hz - sz * 3.0, 2.1, 0.0),
            (hx - sx * 1.2, hy - 5.5, hz - sz * 1.2, 3.4, 0.25),
            (hx + sx * 1.6, hy + 5.0, hz + sz * 1.6, 3.5, 0.55),
            (hx + sx * 3.6, hy + 10.5, hz + sz * 3.6, 2.3, 0.8),
        ]
        add_tube(mb, crings, sides=12, cell='mushroom', ridges=2, ridge_amp=0.05, ridge_phase=0.3,
                 seed=671 + i, col_lo=(0.56, 0.38, 0.20), col_hi=(0.94, 0.76, 0.48),
                 cap_top=True, cap_bottom=True, noise=0.03, u_scale=1.6, v_scale=2.4)
        # thin spike continuing above the cattail
        add_grass_blade(mb, hx, hy + 8.5, hz, i * 1.1, 1.42, 16.0 + i * 2.0, 3.0,
                        (0.46, 0.64, 0.34), (0.84, 0.96, 0.62), seed=675 + i, segs=4,
                        bend=1.2, cell='reed')
    # broad swamp leaves arching out from the roots
    leaves = [
        (0.2, 0.48, 48.0, 10.6), (2.8, 0.50, 44.0, 10.0),
        (4.4, 0.48, 40.0, 9.4), (1.4, 0.54, 36.0, 8.8),
        (3.6, 0.50, 38.0, 9.2), (5.6, 0.52, 34.0, 8.4),
    ]
    for i, L in enumerate(leaves):
        add_leaf_card(mb, 0.0, 6.0, 0.0, L[0], L[1], L[2], L[3], 'grass',
                      (0.42, 0.64, 0.40), (0.88, 1.0, 0.68), seed=681 + i, segs=5,
                      bend=10.0, shape='frond', ridge=0.14,
                      uv_repeat_u=1.0, uv_repeat_v=1.0,
                      shift_u=hsh(i, 3) * 0.4, shift_v=hsh(i, 5) * 0.4)
    mb.meta = {'height': 101.0}
    return mb


def build_grass_tuft():
    mb = MB()
    blades = 14
    for i in range(blades):
        a = i * TAU / blades + (hsh(i, 421) - 0.5) * 0.45
        r = 1.4 + hsh(i, 423) * 3.6
        hr = hsh(i, 425)
        hgt = 22.0 + hsh(i, 427) * 10.0
        col_base = (0.52, 0.72, 0.46) if i % 2 == 0 else (0.60, 0.78, 0.52)
        col_tip = (0.98, 1.0, 0.78) if i % 2 == 0 else (1.0, 1.0, 0.86)
        add_grass_blade(mb, math.cos(a) * r, 0.4, math.sin(a) * r, a + (hr - 0.5) * 0.26,
                        0.92 + hr * 0.32, hgt, 4.6, col_base, col_tip,
                        seed=431 + i, segs=4, bend=hgt * 0.22)
    add_blob(mb, 0.0, 2.4, 0.0, 8.8, 3.6, 8.8, 'moss', seg_w=11, seg_h=5, lump=0.08, seed=441,
             col_lo=(0.52, 0.70, 0.44), col_hi=(0.90, 1.0, 0.76))
    mb.meta = {'height': 32.0}
    return mb


def build_grass_clump():
    mb = MB()
    blades = 22
    for i in range(blades):
        a = i * TAU / blades + (hsh(i, 451) - 0.5) * 0.4
        r = 2.0 + hsh(i, 453) * 5.6
        hr = hsh(i, 455)
        hgt = 32.0 + hsh(i, 457) * 13.0
        col_base = (0.52, 0.72, 0.46) if i % 2 == 0 else (0.58, 0.76, 0.50)
        col_tip = (0.98, 1.0, 0.76) if i % 2 == 0 else (1.0, 1.0, 0.84)
        add_grass_blade(mb, math.cos(a) * r, 0.4, math.sin(a) * r, a + (hr - 0.5) * 0.24,
                        0.92 + hr * 0.32, hgt, 5.8, col_base, col_tip,
                        seed=461 + i, segs=4, bend=hgt * 0.24)
    add_blob(mb, 0.0, 3.0, 0.0, 11.4, 4.4, 11.4, 'moss', seg_w=11, seg_h=5, lump=0.08, seed=471,
             col_lo=(0.52, 0.70, 0.44), col_hi=(0.90, 1.0, 0.76))
    mb.meta = {'height': 46.0}
    return mb


def add_flower_head(mb, x, z, h, petal, core=(1.0, 0.86, 0.45), seed=1, petals=6):
    heading = seed * 1.7 + 0.4
    dx = math.cos(heading)
    dz = math.sin(heading)
    drift = h * 0.14
    headX = x + dx * drift
    headZ = z + dz * drift
    headY = 0.4 + h * 0.94
    rings = []
    for k in range(6):
        t = k / 5.0
        px = x + dx * drift * (t ** 1.5)
        pz = z + dz * drift * (t ** 1.5)
        rings.append((px, 0.4 + (headY - 0.8 - 0.4) * t, pz, 1.5 * (1.0 - 0.58 * t), t * 1.4))
    add_tube(mb, rings, sides=7, cell='grass', ridges=1, ridge_amp=0.04, ridge_phase=0.3,
             seed=seed, col_lo=(0.36, 0.56, 0.32), col_hi=(0.82, 0.94, 0.60),
             cap_top=False, cap_bottom=False, noise=0.02, u_scale=1.0, v_scale=1.6,
             uv_shift_u=hsh(seed, 11) * 0.4, uv_shift_v=hsh(seed, 13) * 0.4)
    lo = (petal[0] * 0.84, petal[1] * 0.84, petal[2] * 0.84)
    hi = (min(1.0, petal[0] * 1.05), min(1.0, petal[1] * 1.05), min(1.0, petal[2] * 1.05))
    # rounded blossom crown with a ring of petal blades
    add_blossom_head(mb, headX, headY + 0.4, headZ, 4.4, lo, hi, seed + 900,
                     petals=petals, tilt=-0.08, heading=heading)
    core_hi = (min(1.0, core[0] * 1.05), min(1.0, core[1] * 1.05), min(1.0, core[2] * 1.05))
    add_blob(mb, headX, headY + 1.2, headZ, 2.2, 1.6, 2.2, 'mushroom', seg_w=10, seg_h=6,
             lump=0.04, seed=930 + seed, col_lo=core, col_hi=core_hi,
             uv_shift_u=0.4, uv_shift_v=0.5, uv_repeat_u=1.2, uv_repeat_v=1.2)
    # sepals curling under the bloom
    for s in range(4):
        sa = s * TAU / 4 + heading + 0.6
        add_leaf_card(mb, headX, headY - 0.5, headZ, sa, 0.20, 7.6, 3.4, 'grass',
                      (0.40, 0.60, 0.36), (0.80, 0.96, 0.60), seed=seed + 700 + s,
                      segs=2, bend=2.0, shape='leaf', ridge=0.0)


def build_flower_sprig():
    mb = MB()
    cream = (1.0, 0.90, 0.68)
    butter = (1.0, 0.80, 0.38)
    pink = (1.0, 0.50, 0.74)
    add_flower_head(mb, -4.0, -2.0, 25.0, cream, seed=1)
    add_flower_head(mb, 6.0, 4.0, 30.0, butter, seed=2)
    add_flower_head(mb, -9.0, 7.0, 20.0, pink, seed=3)
    # a small leaf cushion and a few grass blades around the stems
    add_blob(mb, -1.0, 3.2, 1.0, 10.5, 3.8, 10.0, 'oak_leaf', seg_w=12, seg_h=5, lump=0.10,
             seed=611, col_lo=(0.36, 0.54, 0.28), col_hi=(0.88, 0.98, 0.60))
    for i, B in enumerate([(-1.0, 1.0, 0.4, 1.00, 21.0, 4.6), (2.0, -1.0, 2.2, 0.96, 17.0, 4.2),
                           (8.0, 6.0, 1.2, 1.02, 19.0, 4.4), (3.0, 8.0, -1.2, 0.98, 18.0, 4.0)]):
        add_grass_blade(mb, B[0], 0.4, B[1], B[2], B[3], B[4], B[5],
                        (0.46, 0.68, 0.42), (0.88, 1.0, 0.68), seed=601 + i, segs=4, bend=4.5)
    mb.meta = {'height': 40.0}
    return mb


def build_flower_patch():
    mb = MB()
    cream = (1.0, 0.90, 0.68)
    butter = (1.0, 0.80, 0.38)
    pink = (1.0, 0.50, 0.74)
    lavender = (0.80, 0.64, 0.98)
    sky = (0.54, 0.76, 1.0)
    rose = (1.0, 0.44, 0.58)
    add_flower_head(mb, -11.0, -5.0, 28.0, cream, seed=4)
    add_flower_head(mb, 0.0, 3.0, 38.0, butter, seed=5)
    add_flower_head(mb, 12.0, -4.0, 32.0, pink, seed=6)
    add_flower_head(mb, -4.0, 9.0, 24.0, lavender, seed=7)
    add_flower_head(mb, 9.0, 10.0, 26.0, sky, seed=8)
    add_flower_head(mb, -15.0, 5.0, 20.0, rose, seed=9)
    # clover-like leaves between the blooms
    add_blob(mb, -2.0, 6.0, 0.0, 10.5, 4.0, 10.5, 'oak_leaf', seg_w=12, seg_h=5, lump=0.10,
             seed=611, col_lo=(0.36, 0.54, 0.28), col_hi=(0.88, 0.98, 0.60))
    for i, B in enumerate([(2.0, 4.0, 1.0, 1.04, 24.0, 4.8), (-8.0, 6.0, 2.6, 1.00, 21.0, 4.4),
                           (8.0, -8.0, -0.4, 0.95, 19.0, 4.2), (-12.0, -8.0, 3.4, 0.98, 18.0, 4.0),
                           (15.0, 6.0, 0.2, 1.00, 20.0, 4.4)]):
        add_grass_blade(mb, B[0], 0.4, B[1], B[2], B[3], B[4], B[5],
                        (0.46, 0.68, 0.42), (0.88, 1.0, 0.68), seed=613 + i, segs=4, bend=5.2)
    mb.meta = {'height': 49.0}
    return mb


BUILDERS = {
    'tree_pine': lambda: build_pine(False),
    'tree_pine2': lambda: build_pine(True),
    'tree_oak': build_oak,
    'tree_dead': lambda: build_dead_tree(False),
    'tree_dead_giant': lambda: build_dead_tree(True),
    'boulder': build_boulder,
    'rock_small': build_pebble,
    'shore_rock': build_shore_rock,
    'cliff_outcrop': build_cliff_outcrop,
    'fallen_log': build_fallen_log,
    'bush': build_bush,
    'flower_bush': build_flowering_bush,
    'flower_patch': build_flower_patch,
    'fern': build_fern,
    'mushroom': build_mushroom,
    'reed': build_reed,
    'grass_tuft': build_grass_tuft,
    'grass_clump': build_grass_clump,
    'flower_sprig': build_flower_sprig,
}

MODEL_ORDER = list(BUILDERS.keys())


# =====================================================================
#  Blender export + preview
# =====================================================================
def create_blender_object(bpy, mb, name, mat):
    norms = mb.compute_normals()
    verts_b = [(p[0], -p[2], p[1]) for p in mb.pos]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts_b, [], mb.tris)
    mesh.update(calc_edges=True)
    for p in mesh.polygons:
        p.use_smooth = True
    uv_layer = mesh.uv_layers.new(name='UVMap')
    loops = mesh.loops
    for p in mesh.polygons:
        for li in p.loop_indices:
            vi = loops[li].vertex_index
            uv = mb.uv[vi]
            uv_layer.data[li].uv = (uv[0], 1.0 - uv[1])
    colattr = mesh.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER')
    for p in mesh.polygons:
        for li in p.loop_indices:
            vi = loops[li].vertex_index
            c = mb.col[vi]
            colattr.data[li].color = (c[0], c[1], c[2], 1.0)
    mesh.color_attributes.active_color = colattr
    mesh.color_attributes.render_color_index = 0
    normals_b = [(n[0], -n[2], n[1]) for n in norms]
    mesh.normals_split_custom_set_from_vertices(normals_b)
    mesh.update()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj, mesh


def make_material(bpy, atlas_path, normal_path):
    mat = bpy.data.materials.new('RS_Nature')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.88
    bsdf.inputs['Metallic'].default_value = 0.0
    img = bpy.data.images.load(atlas_path)
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMixRGB')
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1.0
    nt.links.new(tex.outputs['Color'], mul.inputs[1])
    nt.links.new(vc.outputs['Color'], mul.inputs[2])
    nt.links.new(mul.outputs['Color'], bsdf.inputs['Base Color'])
    try:
        nimg = bpy.data.images.load(normal_path)
        nimg.colorspace_settings.name = 'Non-Color'
        ntex = nt.nodes.new('ShaderNodeTexImage')
        ntex.image = nimg
        nmap = nt.nodes.new('ShaderNodeNormalMap')
        nmap.inputs['Strength'].default_value = 1.2
        nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    except Exception as e:
        print('[material] normal map not wired for preview: %s' % e)
    mat.use_backface_culling = False
    return mat


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='nature/nature_atlas.png',
               normal_uri='nature/nature_normal.png'):
    tmp = tempfile.mkdtemp(prefix='rs_nature_')
    gltf_path = os.path.join(tmp, name + '.gltf')
    try:
        bpy.ops.export_scene.gltf(
            filepath=gltf_path,
            export_format='GLTF_SEPARATE',
            export_yup=True,
            export_apply=True,
            export_vertex_color='ACTIVE',
            export_all_vertex_colors=True,
            export_keep_originals=True,
            export_normals=True,
            export_texcoords=True,
            export_materials='EXPORT',
            export_animations=False,
        )
    except Exception as e:
        print('[export] failed for %s: %s' % (name, e))
        return None
    with open(gltf_path, 'r') as f:
        gltf = json.load(f)
    buffers = gltf.get('buffers', [])
    bin_data = b''
    if buffers:
        buf_uri = buffers[0].get('uri', '')
        bin_path = os.path.join(tmp, buf_uri)
        if os.path.exists(bin_path):
            with open(bin_path, 'rb') as f:
                bin_data = f.read()
        buffers[0].pop('uri', None)
    # Route the single material through the shared atlas + normal atlas URIs.
    gltf['images'] = [{'uri': atlas_uri}, {'uri': normal_uri}]
    gltf['textures'] = [{'source': 0, 'sampler': 0}, {'source': 1, 'sampler': 0}]
    gltf['samplers'] = [{'magFilter': 9729, 'minFilter': 9987,
                         'wrapS': 10497, 'wrapT': 10497}]
    mats = gltf.get('materials', [])
    mat0 = mats[0] if mats else {'name': 'RS_Nature'}
    mat0['name'] = 'RS_Nature'
    mat0['doubleSided'] = True
    pbr = mat0.get('pbrMetallicRoughness', {})
    pbr['baseColorFactor'] = [1.0, 1.0, 1.0, 1.0]
    pbr['baseColorTexture'] = {'index': 0, 'texCoord': 0}
    pbr['metallicFactor'] = 0.0
    pbr['roughnessFactor'] = 0.88
    mat0['pbrMetallicRoughness'] = pbr
    mat0.pop('normalTexture', None)
    mat0.pop('occlusionTexture', None)
    mat0.pop('emissiveTexture', None)
    mat0['normalTexture'] = {'index': 1, 'texCoord': 0, 'scale': 1.0}
    gltf['materials'] = [mat0]
    # sanity: only one buffer, JSON chunk + BIN chunk
    gltf['buffers'] = [{'byteLength': len(bin_data)}]
    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '
    bin_padded = bin_data + b'\x00' * ((4 - len(bin_data) % 4) % 4)
    total = 28 + len(json_bytes) + len(bin_padded)
    glb = (struct.pack('<III', 0x46546C67, 2, total)
           + struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes
           + struct.pack('<II', len(bin_padded), 0x004E4942) + bin_padded)
    out_path = os.path.join(out_dir, name + '.glb')
    os.makedirs(out_dir, exist_ok=True)
    with open(out_path, 'wb') as f:
        f.write(glb)
    return out_path, gltf, bin_data


def inspect_glb(path):
    with open(path, 'rb') as f:
        raw = f.read()
    magic, ver, total = struct.unpack_from('<III', raw, 0)
    jlen, jtype = struct.unpack_from('<II', raw, 12)
    gltf = json.loads(raw[20:20 + jlen].decode('utf-8'))
    prims = []
    for m in gltf.get('meshes', []):
        for p in m.get('primitives', []):
            prims.append(p.get('attributes', {}))
    acc = gltf.get('accessors', [])
    pos_acc = acc[prims[0]['POSITION']]
    nv = pos_acc.get('count', 0)
    tri = acc[gltf['meshes'][0]['primitives'][0]['indices']]['count'] // 3 if 'indices' in gltf['meshes'][0]['primitives'][0] else nv // 3
    return gltf, prims, pos_acc, tri


def add_preview_rig(bpy, mb, size):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    try:
        scene.eevee.taa_render_samples = 32
    except Exception:
        pass
    world = bpy.data.worlds.new('RS_PreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.72, 0.86, 0.98, 1.0)
        bg.inputs['Strength'].default_value = 1.10
    scene.world = world

    # ground plane
    gmesh = bpy.data.meshes.new('RS_PreviewGround')
    gs = 3600.0
    gmesh.from_pydata([(-gs, -gs, -0.1), (gs, -gs, -0.1), (gs, gs, -0.1), (-gs, gs, -0.1)],
                      [], [(0, 1, 2, 3)])
    gmesh.update()
    gmat = bpy.data.materials.new('RS_PreviewGroundMat')
    gmat.use_nodes = True
    gb = gmat.node_tree.nodes.get('Principled BSDF')
    gb.inputs['Base Color'].default_value = (0.26, 0.44, 0.15, 1.0)
    gb.inputs['Roughness'].default_value = 0.95
    gmesh.materials.append(gmat)
    ground = bpy.data.objects.new('RS_PreviewGround', gmesh)
    scene.collection.objects.link(ground)

    # lights: warm key sun (with shadow) + cool fill sun (no shadow)
    key_data = bpy.data.lights.new('RS_PreviewKey', 'SUN')
    key_data.energy = 2.7
    key_data.angle = 0.06
    key_data.use_shadow = True
    key = bpy.data.objects.new('RS_PreviewKey', key_data)
    scene.collection.objects.link(key)
    key.rotation_euler = Vector((-0.42, -0.68, 0.72)).normalized().to_track_quat('Z', 'Y').to_euler()
    fill_data = bpy.data.lights.new('RS_PreviewFill', 'SUN')
    fill_data.energy = 0.95
    fill_data.angle = 0.25
    fill_data.use_shadow = False
    fill = bpy.data.objects.new('RS_PreviewFill', fill_data)
    scene.collection.objects.link(fill)
    fill.rotation_euler = Vector((0.72, -0.36, 0.5)).normalized().to_track_quat('Z', 'Y').to_euler()

    # camera framed to the model bounds (Blender coords: x, -z, y)
    xs = [p[0] for p in mb.pos]
    ys = [p[1] for p in mb.pos]
    zs = [p[2] for p in mb.pos]
    minx, maxx = min(xs), max(xs)
    miny, maxy = min(ys), max(ys)
    minz, maxz = min(zs), max(zs)
    W = maxx - minx
    H = maxy - miny
    D = maxz - minz
    bx = (minx + maxx) * 0.5
    by = -(minz + maxz) * 0.5
    bz = (miny + maxy) * 0.5
    R = 0.5 * math.sqrt(W * W + H * H + D * D)
    dist = R / 0.4 * 1.05 + 12.0
    cam_dir = Vector((0.55, -0.85, 0.42)).normalized()
    target = Vector((bx, by, bz + 0.02 * H))
    cam_pos = target + cam_dir * dist
    cam_data = bpy.data.cameras.new('RS_PreviewCam')
    cam_data.lens = 45.0
    cam_data.clip_start = 0.5
    cam_data.clip_end = max(4000.0, dist * 4.0)
    cam = bpy.data.objects.new('RS_PreviewCam', cam_data)
    scene.collection.objects.link(cam)
    cam.location = cam_pos
    cam.rotation_euler = (target - cam_pos).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    return [ground, key, fill, cam], [gmesh, gmat, key_data, fill_data, cam_data]


def render_preview(bpy, mb, name, out_path, size):
    scene = bpy.context.scene
    objs, datas = add_preview_rig(bpy, mb, size)
    scene.render.filepath = out_path
    try:
        bpy.ops.render.render(write_still=True)
        print('[preview] wrote %s' % out_path)
    except Exception as e:
        print('[preview] failed for %s: %s' % (name, e))
    for ob in objs:
        try:
            bpy.data.objects.remove(ob, do_unlink=True)
        except Exception:
            pass
    for dat in datas:
        try:
            if isinstance(dat, bpy.types.Mesh):
                bpy.data.meshes.remove(dat)
            elif isinstance(dat, bpy.types.Material):
                bpy.data.materials.remove(dat)
            elif isinstance(dat, bpy.types.Light):
                bpy.data.lights.remove(dat)
            elif isinstance(dat, bpy.types.Camera):
                bpy.data.cameras.remove(dat)
        except Exception:
            pass
    w = bpy.data.worlds.get('RS_PreviewWorld')
    if w:
        try:
            bpy.data.worlds.remove(w)
        except Exception:
            pass


# =====================================================================
#  Main
# =====================================================================
def parse_args(argv):
    opts = {'only': None, 'previews': None, 'no_export': False, 'size': 640, 'atlas_only': False}
    args = argv
    if '--' in args:
        args = args[args.index('--') + 1:]
    else:
        args = args[1:]
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--only' and i + 1 < len(args):
            opts['only'] = [x.strip() for x in args[i + 1].split(',') if x.strip()]
            i += 1
        elif a == '--previews' and i + 1 < len(args):
            opts['previews'] = args[i + 1]
            i += 1
        elif a == '--no-export':
            opts['no_export'] = True
        elif a == '--atlas-only':
            opts['atlas_only'] = True
        elif a == '--size' and i + 1 < len(args):
            opts['size'] = int(args[i + 1])
            i += 1
        i += 1
    return opts


def main():
    import bpy
    opts = parse_args(sys.argv)
    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas_path, normal_path = write_atlas()
    if opts['atlas_only']:
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = make_material(bpy, atlas_path, normal_path)
    only = opts['only']
    names = [n for n in MODEL_ORDER if not only or n in only]
    previews_dir = opts['previews']
    if previews_dir:
        os.makedirs(previews_dir, exist_ok=True)
    print('=' * 72)
    print('Building %d nature models -> %s' % (len(names), ASSET_DIR))
    report = []
    for name in names:
        builder = BUILDERS[name]
        mb = builder()
        meta = getattr(mb, 'meta', {})
        obj, mesh = create_blender_object(bpy, mb, 'RS_' + name, mat)
        tri_count = len(mb.tris)
        xs = [p[0] for p in mb.pos]
        ys = [p[1] for p in mb.pos]
        zs = [p[2] for p in mb.pos]
        h = max(ys) - min(ys)
        w = max(xs) - min(xs)
        d = max(zs) - min(zs)
        msg = '%-16s verts=%5d tris=%5d  h=%6.1f  w=%6.1f  d=%6.1f  x[%.1f..%.1f] z[%.1f..%.1f]' % (
            name, len(mb.pos), tri_count, h, w, d, min(xs), max(xs), min(zs), max(zs))
        print(msg)
        if meta:
            print('   meta: ' + ', '.join('%s=%s' % (k, round(v, 2) if isinstance(v, float) else v) for k, v in meta.items()))
        if not opts['no_export']:
            res = export_glb(bpy, obj, mesh, name, ASSET_DIR)
            if res:
                out_path, gltf, bin_data = res
                g2, prims, pos_acc, tri2 = inspect_glb(out_path)
                size_kb = os.path.getsize(out_path) / 1024.0
                attrs = ','.join(prims[0].keys())
                mat0 = gltf.get('materials', [{}])[0]
                print('   glb: %s  %.1f KB  attrs=%s  jsonVerts=%d  doubleSided=%s  img=%s' % (
                    os.path.basename(out_path), size_kb, attrs, pos_acc.get('count', 0),
                    mat0.get('doubleSided'), gltf.get('images', [{}])[0].get('uri') if gltf.get('images') else None))
                report.append({
                    'name': 'nature/' + name,
                    'src': 'tools/blender/rs_nature_models.py',
                    'dst': os.path.relpath(out_path, REPO_ROOT).replace(os.sep, '/'),
                    'bytes': os.path.getsize(out_path),
                    'rigged': False,
                    'homegrown': True,
                    'vertices': len(mb.pos),
                    'tris': tri2,
                    'bounds': {
                        'min': [round(v, 1) for v in pos_acc.get('min', [0, 0, 0])],
                        'max': [round(v, 1) for v in pos_acc.get('max', [0, 0, 0])],
                    },
                    'texture': 'assets/models/nature/nature_atlas.png',
                    'normalMap': 'assets/models/nature/nature_normal.png',
                    'meta': meta,
                })
        if previews_dir:
            render_preview(bpy, mb, name, os.path.join(previews_dir, name + '.png'), opts['size'])
        # remove model object + mesh for the next model
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    if report:
        report_path = os.path.join(ASSET_DIR, 'manifest.json')
        doc = {
            'generator': 'tools/blender/rs_nature_models.py',
            'outRoot': 'assets/models/nature',
            'ok': len(report),
            'models': report,
        }
        with open(report_path, 'w') as f:
            json.dump(doc, f, indent=2)
            f.write('\n')
        print('wrote report: %s (%d models)' % (os.path.relpath(report_path, REPO_ROOT), len(report)))
    print('=' * 72)
    print('done.')


if __name__ == '__main__':
    main()

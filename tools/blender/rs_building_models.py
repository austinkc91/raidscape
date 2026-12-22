#!/usr/bin/env python3
"""
Raidscape home-grown buildings, ruins, bridges and town walls.

Builds smooth-shaded, detailed fantasy architecture from scratch and exports
it as glTF-binary `.glb` models for the Three.js scene: cottages (thatch, slate,
red roof and ruined), taverns (saw and fish), a smithy, guardhouse, chapel,
market stalls, town well, tiered fountain, lamppost, bench, watchtower, ruin
walls/pillars/arches, a lookout ruin, a road arch, the river bridge, creek
footbridges and town curtain walls/towers/gates.

Everything is authored procedurally: rounded masonry blocks, coursed walls,
layered shingle/thatch roofs with ridge caps and gables, arched door and
window assemblies with leaded glass, iron straps, lanterns, shields, ivy,
moss, grass tufts, flowers and rubble. Surfaces are textured by a shared
hand-painted 1024x1024 4x4 atlas plus a matching tangent-space normal map
(`assets/models/buildings/buildings_atlas.png` + `buildings_normal.png`).

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_building_models.py -- [options]

Options:
    --only a,b,c     build only the named models (see MODEL_ORDER)
    --previews DIR   render an EEVEE preview PNG of each built model into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map

Outputs:
    assets/models/buildings/buildings_atlas.png
    assets/models/buildings/buildings_normal.png
    assets/models/buildings/<model>.glb
    assets/models/buildings/manifest.json (bounds, triangles, anchors per model)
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
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'buildings')

# =====================================================================
#  Atlas: 4x4 cells of 256 px, each a 240 px periodic tile with 8 px wrap
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'stone', 'stone_pale', 'plaster', 'timber',
    'slate', 'thatch', 'roof_red', 'brick',
    'moss', 'foliage', 'iron', 'gold',
    'glass', 'glass_blue', 'water', 'cloth',
]
CELL_INDEX = {name: i for i, name in enumerate(CELL_NAMES)}


def cell_uv(cell, u, v):
    """Local (u,v) on a cell (v=0 top) -> glTF atlas UV (v=0 top)."""
    idx = CELL_INDEX[cell] if isinstance(cell, str) else cell
    col = idx % 4
    row = idx // 4
    u = min(max(float(u), 0.0), 1.0)
    v = min(max(float(v), 0.0), 1.0)
    return (
        (col * CELL_SIZE + CELL_PAD + u * TILE_SIZE) / ATLAS_SIZE,
        (row * CELL_SIZE + CELL_PAD + v * TILE_SIZE) / ATLAS_SIZE,
    )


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
    return out / max(total, 1e-9)


def _uv():
    u = (np.arange(TILE_SIZE, dtype=np.float64) + 0.5) / TILE_SIZE
    v = (np.arange(TILE_SIZE, dtype=np.float64) + 0.5) / TILE_SIZE
    return u[None, :], v[:, None]


# ------------------------------------------------------------ cells
def _cell_stone(seed, pale=False):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 7, w, h, 12, 12, 2)
    n3 = pfbm(seed + 13, w, h, 7, 7, 2)
    rows, cols = 4, 3
    row_pos = V * rows
    row_idx = np.floor(row_pos)
    off = (row_idx % 2) * 0.5
    col_pos = U * cols + off
    col_idx = np.floor(col_pos)
    fr = row_pos - row_idx
    fc = col_pos - col_idx
    mortar_r = _clamp01((0.050 - np.minimum(fr, 1.0 - fr)) / 0.050)
    mortar_c = _clamp01((0.032 - np.minimum(fc, 1.0 - fc)) / 0.032)
    mortar = np.maximum(mortar_r, mortar_c)
    blk = 0.5 + 0.5 * np.sin(row_idx * 2.31 + col_idx * 4.72 + seed * 0.31 + (row_idx % 2) * 1.13)
    blk2 = 0.5 + 0.5 * np.cos(row_idx * 5.17 + col_idx * 2.93 + seed * 0.77)
    if pale:
        c_lo, c_mid, c_hi, c_sp = (0.50, 0.47, 0.39), (0.78, 0.75, 0.66), (0.92, 0.89, 0.80), (0.99, 0.96, 0.88)
    else:
        c_lo, c_mid, c_hi, c_sp = (0.42, 0.39, 0.31), (0.68, 0.64, 0.54), (0.84, 0.80, 0.69), (0.96, 0.92, 0.80)
    shade = _clamp01(0.36 + 0.28 * n1 + 0.22 * n2 + 0.22 * blk + 0.10 * blk2 + 0.04 * n3)
    col = _ramp(shade, [(0.0, c_lo), (0.40, c_mid), (0.78, c_hi), (1.0, c_sp)])
    edge_low = _clamp01((0.12 - fr) / 0.12)
    col = _mix(col, (0.36, 0.32, 0.24), edge_low * 0.26)
    col = _mix(col, (1.0, 0.96, 0.86), _clamp01((fr - 0.03) / 0.07) * 0.12)
    f1 = np.cos(TAU * (1.6 * V + 0.7 * U) + 0.9 * n1 + 0.4 * n2)
    crack = _clamp01((f1 - 0.93) / 0.07)
    col = _mix(col, (0.28, 0.24, 0.16), crack * 0.6)
    pits = _clamp01((pfbm(seed + 21, w, h, 16, 16, 2) - 0.74) / 0.12)
    col = _mix(col, (0.54, 0.50, 0.40), pits * 0.45)
    lichen = _clamp01((pfbm(seed + 25, w, h, 5, 5, 2) - 0.66) / 0.16)
    col = _mix(col, (0.68, 0.82, 0.44), lichen * 0.30)
    mcol = np.array((0.66, 0.62, 0.53) if pale else (0.56, 0.51, 0.41), dtype=np.float64)
    col = _mix(col, mcol, mortar * 0.9)
    height = _clamp01(0.62 + 0.18 * n1 + 0.14 * n2 + 0.10 * blk + 0.06 * blk2 - 0.30 * mortar
                      - 0.22 * crack - 0.10 * pits)
    return _clamp01(col), height


def _cell_brick(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 7, w, h, 14, 14, 2)
    rows, cols = 8, 4
    row_pos = V * rows
    row_idx = np.floor(row_pos)
    off = (row_idx % 2) * 0.5
    col_pos = U * cols + off
    col_idx = np.floor(col_pos)
    fr = row_pos - row_idx
    fc = col_pos - col_idx
    mortar_r = _clamp01((0.10 - np.minimum(fr, 1.0 - fr)) / 0.10)
    mortar_c = _clamp01((0.055 - np.minimum(fc, 1.0 - fc)) / 0.055)
    mortar = np.maximum(mortar_r, mortar_c)
    blk = 0.5 + 0.5 * np.sin(row_idx * 2.7 + col_idx * 5.1 + seed * 0.4)
    blk2 = 0.5 + 0.5 * np.cos(row_idx * 4.1 + col_idx * 2.6 + seed * 0.8)
    shade = _clamp01(0.34 + 0.28 * blk + 0.20 * blk2 + 0.22 * n1 + 0.16 * n2)
    col = _ramp(shade, [(0.0, (0.52, 0.24, 0.14)), (0.28, (0.80, 0.44, 0.26)),
                        (0.60, (0.93, 0.62, 0.40)), (0.84, (1.0, 0.80, 0.56)), (1.0, (1.0, 0.92, 0.74))])
    lip = _clamp01((fr - 0.75) / 0.20)
    col = _mix(col, (1.0, 0.88, 0.66), lip * 0.25)
    top_sh = _clamp01((0.12 - fr) / 0.12)
    col = _mix(col, (0.46, 0.26, 0.18), top_sh * 0.30)
    col = _mix(col, (0.90, 0.86, 0.76), mortar * 0.9)
    fleck = _clamp01((pfbm(seed + 19, w, h, 18, 18, 1) - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.94, 0.82), fleck * 0.25)
    height = _clamp01(0.60 + 0.20 * blk + 0.12 * n1 + 0.20 * lip - 0.42 * mortar)
    return _clamp01(col), height


def _cell_plaster(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    n3 = pfbm(seed + 9, w, h, 20, 20, 2)
    shade = _clamp01(0.30 + 0.32 * n1 + 0.22 * n2 + 0.16 * n3)
    col = _ramp(shade, [(0.0, (0.74, 0.70, 0.62)), (0.30, (0.90, 0.86, 0.78)),
                        (0.62, (0.98, 0.95, 0.88)), (1.0, (1.0, 0.99, 0.94))])
    stain = _clamp01((pfbm(seed + 15, w, h, 4, 4, 2) - 0.58) / 0.18)
    col = _mix(col, (0.88, 0.82, 0.70), stain * 0.40)
    f1 = np.cos(TAU * (1.2 * V + 0.5 * U) + 1.2 * n1 + 0.6 * n2)
    crack = _clamp01((f1 - 0.94) / 0.06)
    col = _mix(col, (0.46, 0.42, 0.34), crack * 0.6)
    f2 = np.cos(TAU * (2.1 * U - 1.4 * V) + 0.8 * n2 + 0.5 * n3)
    crack2 = _clamp01((f2 - 0.95) / 0.05) * _clamp01((pfbm(seed + 17, w, h, 3, 3, 2) - 0.55) / 0.15)
    col = _mix(col, (0.52, 0.46, 0.36), crack2 * 0.5)
    fleck = _clamp01((pfbm(seed + 21, w, h, 14, 14, 1) - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.95, 0.82), fleck * 0.30)
    height = _clamp01(0.5 + 0.26 * n1 + 0.16 * n2 + 0.12 * n3 - 0.42 * crack - 0.30 * crack2 + 0.06 * stain)
    return _clamp01(col), height


def _cell_timber(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    g1 = pfbm(seed + 5, w, h, 20, 2, 2)
    g2 = pfbm(seed + 9, w, h, 36, 3, 2)
    grain = 0.5 + 0.5 * np.sin(TAU * (U * 7.0 + 1.3 * n1 + 0.6 * g1))
    lines = _clamp01((g1 - 0.60) / 0.22)
    shade = _clamp01(0.34 + 0.26 * g1 + 0.20 * g2 + 0.20 * grain)
    col = _ramp(shade, [(0.0, (0.32, 0.17, 0.07)), (0.26, (0.54, 0.31, 0.14)),
                        (0.52, (0.74, 0.46, 0.21)), (0.76, (0.88, 0.62, 0.32)), (1.0, (0.98, 0.78, 0.48))])
    col = _mix(col, (0.36, 0.19, 0.08), lines * 0.40)
    kx = (U - 0.33) % 1.0
    ky = (V - 0.31) % 1.0
    kd = np.sqrt(kx * kx + ky * ky * 2.2)
    knot = _clamp01((0.085 - kd) / 0.085)
    col = _mix(col, (0.32, 0.16, 0.06), knot * 0.70)
    ring = _clamp01((0.14 - kd) / 0.14) - _clamp01((0.10 - kd) / 0.10)
    col = _mix(col, (0.50, 0.28, 0.12), ring * 0.35)
    kx2 = (U - 0.80) % 1.0
    ky2 = (V - 0.72) % 1.0
    kd2 = np.sqrt(kx2 * kx2 + ky2 * ky2 * 2.2)
    knot2 = _clamp01((0.06 - kd2) / 0.06)
    col = _mix(col, (0.34, 0.18, 0.07), knot2 * 0.65)
    height = _clamp01(0.52 + 0.22 * grain + 0.16 * g1 - 0.28 * lines - 0.24 * knot - 0.16 * knot2)
    return _clamp01(col), height


def _cell_slate(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    rows, cols = 5, 4
    row_pos = V * rows
    row_idx = np.floor(row_pos)
    off = (row_idx % 2) * 0.5
    col_pos = U * cols + off
    ci = np.floor(col_pos)
    fr = row_pos - row_idx
    fc = col_pos - ci
    mortar_r = _clamp01((0.070 - np.minimum(fr, 1.0 - fr)) / 0.070)
    mortar_c = _clamp01((0.045 - np.minimum(fc, 1.0 - fc)) / 0.045)
    joint = np.maximum(mortar_r, mortar_c)
    blk = 0.5 + 0.5 * np.sin(row_idx * 3.1 + ci * 5.3 + seed * 0.4 + (row_idx % 2) * 1.7)
    blk2 = 0.5 + 0.5 * np.cos(row_idx * 4.7 + ci * 2.1 + seed * 0.9)
    shade = _clamp01(0.26 + 0.30 * blk + 0.22 * blk2 + 0.22 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.30, 0.40, 0.52)), (0.30, (0.48, 0.60, 0.74)),
                        (0.62, (0.66, 0.79, 0.93)), (0.84, (0.84, 0.94, 1.0)), (1.0, (0.96, 0.99, 1.0))])
    lip = _clamp01((fr - 0.74) / 0.20)
    col = _mix(col, (1.0, 1.0, 1.0), lip * 0.32)
    top_sh = _clamp01((0.09 - fr) / 0.09)
    col = _mix(col, (0.26, 0.34, 0.46), top_sh * 0.42)
    col = _mix(col, (0.22, 0.28, 0.38), joint * 0.80)
    fleck = _clamp01((pfbm(seed + 15, w, h, 14, 14, 1) - 0.68) / 0.12)
    col = _mix(col, (0.94, 0.98, 1.0), fleck * 0.35)
    lichen = _clamp01((pfbm(seed + 19, w, h, 5, 5, 2) - 0.66) / 0.15)
    col = _mix(col, (0.68, 0.82, 0.56), lichen * 0.18)
    height = _clamp01(0.52 + 0.18 * blk + 0.14 * n1 + 0.24 * lip - 0.36 * joint - 0.16 * top_sh)
    return _clamp01(col), height


def _cell_roof_red(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    rows, cols = 5, 4
    row_pos = V * rows
    row_idx = np.floor(row_pos)
    off = (row_idx % 2) * 0.5
    col_pos = U * cols + off
    ci = np.floor(col_pos)
    fr = row_pos - row_idx
    fc = col_pos - ci
    joint_r = _clamp01((0.09 - np.minimum(fr, 1.0 - fr)) / 0.09)
    joint_c = _clamp01((0.065 - np.minimum(fc, 1.0 - fc)) / 0.065)
    joint = np.maximum(joint_r, joint_c)
    blk = 0.5 + 0.5 * np.sin(row_idx * 3.7 + ci * 4.9 + seed * 0.5 + (row_idx % 2) * 1.3)
    blk2 = 0.5 + 0.5 * np.cos(row_idx * 5.3 + ci * 2.7 + seed * 0.9)
    dome = np.sin(TAU * (fc - 0.5)) * 0.25
    shade = _clamp01(0.30 + 0.28 * blk + 0.22 * blk2 + 0.22 * n1 + 0.14 * n2 + dome)
    col = _ramp(shade, [(0.0, (0.50, 0.20, 0.12)), (0.28, (0.78, 0.38, 0.22)),
                        (0.60, (0.94, 0.58, 0.34)), (0.84, (1.0, 0.78, 0.48)), (1.0, (1.0, 0.94, 0.72))])
    lip = _clamp01((fr - 0.72) / 0.22)
    col = _mix(col, (1.0, 0.92, 0.70), lip * 0.30)
    top_sh = _clamp01((0.11 - fr) / 0.11)
    col = _mix(col, (0.52, 0.26, 0.15), top_sh * 0.32)
    col = _mix(col, (0.52, 0.26, 0.15), joint * 0.72)
    fleck = _clamp01((pfbm(seed + 15, w, h, 14, 14, 1) - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.90, 0.68), fleck * 0.28)
    height = _clamp01(0.52 + 0.20 * blk + 0.14 * n1 + 0.22 * lip - 0.40 * joint + dome * 0.3)
    return _clamp01(col), height


def _cell_thatch(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    strands = pfbm(seed + 5, w, h, 28, 2, 2)
    strands2 = pfbm(seed + 9, w, h, 44, 3, 2)
    bind = pfbm(seed + 13, w, h, 3, 2, 2)
    line = 0.5 + 0.5 * np.sin(TAU * (U * 5.0 + 0.9 * strands + 0.4 * strands2))
    shade = _clamp01(0.30 + 0.24 * strands + 0.20 * strands2 + 0.18 * n1 + 0.14 * line + 0.08 * bind)
    col = _ramp(shade, [(0.0, (0.36, 0.26, 0.08)), (0.26, (0.62, 0.46, 0.16)),
                        (0.52, (0.82, 0.66, 0.30)), (0.76, (0.95, 0.82, 0.48)), (1.0, (1.0, 0.94, 0.66))])
    # binding rows every quarter tile (thatch courses)
    fr = (V * 4.0) % 1.0
    band = _clamp01((0.10 - fr) / 0.10)
    col = _mix(col, (0.50, 0.36, 0.14), band * 0.38)
    lip = _clamp01((fr - 0.80) / 0.18)
    col = _mix(col, (1.0, 0.93, 0.66), lip * 0.30)
    fleck = _clamp01((pfbm(seed + 17, w, h, 22, 4, 1) - 0.68) / 0.12)
    col = _mix(col, (0.72, 0.56, 0.26), fleck * 0.20)
    height = _clamp01(0.52 + 0.20 * strands + 0.14 * strands2 + 0.16 * line + 0.22 * lip - 0.32 * band)
    return _clamp01(col), height


def _cell_moss(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    n3 = pfbm(seed + 9, w, h, 6, 6, 2)
    shade = _clamp01(0.30 + 0.36 * n1 + 0.24 * n2 + 0.20 * n3)
    col = _ramp(shade, [(0.0, (0.14, 0.26, 0.08)), (0.28, (0.26, 0.50, 0.14)),
                        (0.56, (0.48, 0.74, 0.24)), (0.80, (0.70, 0.90, 0.38)), (1.0, (0.92, 0.99, 0.58))])
    fleck = _clamp01((pfbm(seed + 15, w, h, 16, 16, 1) - 0.72) / 0.12)
    col = _mix(col, (0.90, 1.0, 0.66), fleck * 0.30)
    height = _clamp01(0.5 + 0.28 * n1 + 0.22 * n2 + 0.14 * fleck)
    return _clamp01(col), height


def _cell_foliage(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 9, 9, 2)
    n3 = pfbm(seed + 9, w, h, 15, 15, 2)
    leaves = 0.5 + 0.5 * np.sin(TAU * (4.0 * (U + 0.32 * V) + 1.2 * n1))
    leaves2 = 0.5 + 0.5 * np.sin(TAU * (4.0 * (U - 0.26 * V) + 1.5 * n2 + 1.4))
    shape = np.maximum(leaves, leaves2)
    shade = _clamp01(0.28 + 0.30 * shape + 0.24 * n1 + 0.16 * n2 + 0.08 * n3)
    col = _ramp(shade, [(0.0, (0.16, 0.32, 0.08)), (0.28, (0.30, 0.58, 0.16)),
                        (0.56, (0.52, 0.80, 0.26)), (0.82, (0.76, 0.94, 0.40)), (1.0, (0.96, 1.0, 0.66))])
    vein = _clamp01((0.06 - np.abs(leaves - 0.5)) / 0.06) * _clamp01((n2 - 0.45) / 0.2)
    col = _mix(col, (0.36, 0.66, 0.20), vein * 0.25)
    height = _clamp01(0.45 + 0.34 * shape + 0.20 * n1 + 0.10 * n2)
    return _clamp01(col), height


def _cell_iron(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    shade = _clamp01(0.36 + 0.34 * hammer + 0.22 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.26, 0.29, 0.36)), (0.30, (0.40, 0.45, 0.54)),
                        (0.60, (0.58, 0.64, 0.74)), (0.84, (0.76, 0.82, 0.92)), (1.0, (0.94, 0.97, 1.0))])
    # rivet grid (3x3)
    ru = (U * 3.0 + 0.5) % 1.0
    rv = (V * 3.0 + 0.5) % 1.0
    rd = np.sqrt((ru - 0.5) ** 2 + (rv - 0.5) ** 2)
    rivet = _clamp01((0.17 - rd) / 0.17)
    col = _mix(col, (0.80, 0.86, 0.96), rivet * 0.55)
    col = _mix(col, (0.30, 0.34, 0.42), _clamp01((rd - 0.10) / 0.05) * 0.25)
    height = _clamp01(0.44 + 0.24 * hammer + 0.16 * n1 + 0.24 * rivet)
    return _clamp01(col), height


def _cell_gold(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    shade = _clamp01(0.34 + 0.34 * hammer + 0.22 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.64, 0.36, 0.06)), (0.30, (0.86, 0.58, 0.14)),
                        (0.60, (0.98, 0.78, 0.30)), (0.84, (1.0, 0.92, 0.52)), (1.0, (1.0, 0.99, 0.78))])
    scroll = 0.5 + 0.5 * np.sin(TAU * (2.0 * U + 2.0 * V) + 0.8 * n1)
    col = _mix(col, (1.0, 0.95, 0.62), _clamp01((scroll - 0.78) / 0.2) * 0.28)
    height = _clamp01(0.46 + 0.26 * hammer + 0.18 * n1 + 0.10 * scroll)
    return _clamp01(col), height


def _leaded_window(seed, hi, mid, lo, lead, diamond=True):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    if diamond:
        a = (U + V) * 4.0
        b = (U - V) * 4.0
        la = np.abs(a - np.round(a))
        lb = np.abs(b - np.round(b))
        leadm = _clamp01((0.045 - np.minimum(la, lb)) / 0.045)
        pane = np.floor(a) + np.floor(b)
        tint = 0.5 + 0.5 * np.sin(pane * 1.7 + seed * 0.4)
    else:
        row = np.floor(V * 6.0)
        col = np.floor(U * 4.0)
        fr = (V * 6.0) % 1.0
        fc = (U * 4.0) % 1.0
        leadm = np.maximum(_clamp01((0.07 - np.minimum(fr, 1 - fr)) / 0.07),
                           _clamp01((0.05 - np.minimum(fc, 1 - fc)) / 0.05))
        tint = 0.5 + 0.5 * np.sin(row * 2.3 + col * 4.1 + seed * 0.5)
    shade = _clamp01(0.30 + 0.24 * n1 + 0.18 * n2 + 0.34 * tint)
    col = _ramp(shade, [(0.0, lo), (0.35, mid), (0.72, hi), (1.0, (1.0, 1.0, 1.0))])
    glint = _clamp01((pfbm(seed + 13, w, h, 9, 9, 2) - 0.70) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), glint * 0.30)
    col = _mix(col, lead, leadm * 0.92)
    height = _clamp01(0.55 + 0.18 * n1 + 0.10 * n2 + 0.12 * tint - 0.42 * leadm)
    return _clamp01(col), height


def _cell_water(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    ripple = 0.5 + 0.5 * np.sin(TAU * (2.2 * U + 1.8 * V) + 1.1 * n1 + 0.6 * n2)
    shade = _clamp01(0.30 + 0.34 * ripple + 0.24 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.16, 0.56, 0.68)), (0.30, (0.28, 0.74, 0.86)),
                        (0.60, (0.46, 0.90, 0.96)), (0.84, (0.72, 0.97, 1.0)), (1.0, (0.97, 1.0, 1.0))])
    spark = _clamp01((pfbm(seed + 13, w, h, 14, 14, 1) - 0.72) / 0.10)
    col = _mix(col, (1.0, 1.0, 1.0), spark * 0.5)
    height = _clamp01(0.44 + 0.26 * ripple + 0.16 * n1)
    return _clamp01(col), height


def _cell_cloth(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 20, 20, 2)
    weave = 0.5 + 0.5 * np.sin(TAU * (12.0 * U + 0.8 * n1)) * np.sin(TAU * (12.0 * V + 0.6 * n2))
    shade = _clamp01(0.42 + 0.28 * weave + 0.20 * n1 + 0.10 * n2)
    col = _ramp(shade, [(0.0, (0.72, 0.68, 0.60)), (0.35, (0.88, 0.84, 0.76)),
                        (0.68, (0.97, 0.94, 0.88)), (1.0, (1.0, 0.99, 0.95))])
    col = _mix(col, (0.78, 0.74, 0.66), _clamp01((weave - 0.72) / 0.2) * 0.25)
    height = _clamp01(0.5 + 0.24 * weave + 0.18 * n1 + 0.10 * n2)
    return _clamp01(col), height


def build_atlas():
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    tiles = {
        'stone':      (_cell_stone(101), 20.0),
        'stone_pale': (_cell_stone(111, pale=True), 19.0),
        'plaster':    (_cell_plaster(121), 15.0),
        'timber':     (_cell_timber(131), 18.0),
        'slate':      (_cell_slate(141), 22.0),
        'thatch':     (_cell_thatch(151), 20.0),
        'roof_red':   (_cell_roof_red(161), 21.0),
        'brick':      (_cell_brick(171), 20.0),
        'moss':       (_cell_moss(181), 17.0),
        'foliage':    (_cell_foliage(191), 16.0),
        'iron':       (_cell_iron(201), 18.0),
        'gold':       (_cell_gold(211), 17.0),
        'glass':      (_leaded_window(221, (1.0, 0.98, 0.74), (0.98, 0.78, 0.38), (0.72, 0.42, 0.12), (0.42, 0.28, 0.10)), 13.0),
        'glass_blue': (_leaded_window(231, (0.86, 0.98, 1.0), (0.36, 0.72, 0.96), (0.16, 0.42, 0.72), (0.14, 0.22, 0.34)), 13.0),
        'water':      (_cell_water(241), 16.0),
        'cloth':      (_cell_cloth(251), 14.0),
    }
    idxs = (np.arange(CELL_SIZE) - CELL_PAD) % TILE_SIZE
    for idx, name in enumerate(CELL_NAMES):
        (tile, height), strength = tiles[name]
        col = tile[idxs][:, idxs]
        h = height[idxs][:, idxs]
        hs = (h * 2.0 + np.roll(h, 1, axis=0) + np.roll(h, -1, axis=0)
              + np.roll(h, 1, axis=1) + np.roll(h, -1, axis=1)) / 6.0
        dx = (np.roll(hs, -1, axis=1) - np.roll(hs, 1, axis=1)) * 0.5 * strength
        dy = (np.roll(hs, -1, axis=0) - np.roll(hs, 1, axis=0)) * 0.5 * strength
        nx, ny, nz = -dx, dy, np.ones_like(h)
        ln = np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm = np.clip(0.5 + 0.5 * np.stack([nx / ln, ny / ln, nz / ln], axis=-1), 0.0, 1.0)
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
    path = os.path.join(ASSET_DIR, 'buildings_atlas.png')
    npath = os.path.join(ASSET_DIR, 'buildings_normal.png')
    write_png(path, albedo)
    write_png(npath, normal)
    print('[atlas] wrote %s + %s (%dx%d)' % (path, npath, ATLAS_SIZE, ATLAS_SIZE))
    return path, npath


# =====================================================================
#  Mesh builder + primitives (x right, y up, z forward; y=0 is ground)
# =====================================================================
def hsh(seed, k):
    x = ((int(seed) * 374761393 + int(k) * 668265263) & 0xffffffff)
    x = ((x ^ (x >> 13)) * 1274126177) & 0xffffffff
    x = x ^ (x >> 16)
    return (x & 0xffffff) / 0x1000000


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def mul_col(col, s):
    return (clamp(col[0] * s), clamp(col[1] * s), clamp(col[2] * s))


def vary(col, seed, amt=0.05):
    r = hsh(seed, 1)
    g = hsh(seed, 2)
    b = hsh(seed, 3)
    return (clamp(col[0] + (r - 0.5) * amt), clamp(col[1] + (g - 0.5) * amt), clamp(col[2] + (b - 0.5) * amt))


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
            self.flat.append(_vnorm(flat))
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


# ---- tint palette --------------------------------------------------------
STONE_TINT = (0.99, 0.96, 0.91)
STONE_PALE_TINT = (1.0, 0.99, 0.95)
STONE_DARK_TINT = (0.88, 0.85, 0.78)
PLASTER_TINT = (1.0, 0.99, 0.94)
PLASTER_WARM_TINT = (1.0, 0.94, 0.85)
TIMBER_TINT = (0.99, 0.93, 0.85)
TIMBER_DARK_TINT = (0.80, 0.70, 0.58)
TIMBER_LIGHT_TINT = (1.0, 0.96, 0.90)
THATCH_TINT = (1.0, 0.97, 0.9)
SLATE_TINT = (0.97, 0.99, 1.0)
RED_ROOF_TINT = (1.0, 0.95, 0.9)
TEAL_ROOF_TINT = (0.76, 0.92, 0.96)
GOLD_TINT = (1.0, 0.98, 0.9)
IRON_TINT = (0.94, 0.95, 0.99)
GLASS_TINT = (1.0, 0.98, 0.92)
GLASS_BLUE_TINT = (0.88, 0.97, 1.0)
MOSS_TINT = (0.95, 0.98, 0.92)
FOLIAGE_TINT = (0.92, 0.98, 0.88)
WATER_TINT = (0.95, 1.0, 1.0)
CLOTH_TINT = (0.99, 0.97, 0.93)
WOOD_FURN_TINT = (1.0, 0.93, 0.84)


def block_rect(row, col, rows=4, cols=3, margin=0.015):
    return (col / cols + margin, (col + 1) / cols - margin,
            row / rows + margin, (row + 1) / rows - margin)


def _disp(q, seed, amp):
    if amp <= 0.0:
        return q
    s = float(seed)
    dx = math.sin(q[1] * 0.17 + s * 1.7) * math.sin(q[2] * 0.11 + s * 0.6) * 0.6 \
        + math.sin(q[0] * 0.09 + s * 2.3) * 0.4
    dy = math.sin(q[0] * 0.13 + s * 2.1) * math.cos(q[2] * 0.15 + s * 1.1) * 0.5 \
        + math.sin(q[1] * 0.08 + s * 0.4) * 0.5
    dz = math.sin(q[0] * 0.15 + s * 0.7) * math.sin(q[1] * 0.12 + s * 1.9) * 0.6 \
        + math.cos(q[2] * 0.1 + s * 2.7) * 0.4
    return q + amp * np.array([dx, dy, dz], dtype=np.float64)


# ---- rounded box ---------------------------------------------------------
FACE_DEFS = [
    ('front',  (0.0, 0.0, 1.0),  (1, 0, 0),  (0, 1, 0),  0.0,  0.0),
    ('back',   (0.0, 0.0, -1.0), (-1, 0, 0), (0, 1, 0),  0.0,  0.0),
    ('right',  (1.0, 0.0, 0.0),  (0, 0, -1), (0, 1, 0),  0.0,  0.0),
    ('left',   (-1.0, 0.0, 0.0), (0, 0, 1),  (0, 1, 0),  0.0,  0.0),
    ('top',    (0.0, 1.0, 0.0),  (1, 0, 0),  (0, 0, -1), 0.0,  0.0),
    ('bottom', (0.0, -1.0, 0.0), (1, 0, 0),  (0, 0, 1),  0.0,  0.0),
]
FACE_SHADE = {'front': 1.0, 'back': 0.86, 'right': 0.92, 'left': 0.86, 'top': 1.0, 'bottom': 0.72}


def rbox(mb, cx, cy, cz, sx, sy, sz, cell, col, opts=None):
    """Rounded masonry / timber / roof block with beveled edges and optional
    per-vertex surface wobble.  UVs cover the atlas cell (or a sub-rect)."""
    opts = opts or {}
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    roundf = opts.get('round', 0.16)
    r = roundf * min(hx, hy, hz)
    seg = max(1, int(opts.get('seg', 2)))
    rx = opts.get('rx', 0.0)
    ry = opts.get('ry', 0.0)
    rz = opts.get('rz', 0.0)
    uv_rect = opts.get('uv_rect')
    uv_flip = opts.get('uv_flip', False)
    uv_swap = opts.get('uv_swap', False)
    noise_amp = opts.get('noise', 0.0)
    seed = opts.get('seed', 0)
    col_top = opts.get('col_top', col)
    col_bot = opts.get('col_bot', col)
    shade_mul = opts.get('shade', 1.0)
    jit = 1.0
    if seed:
        jit = 0.95 + 0.10 * hsh(seed, 11)
    R = rot_matrix(rx, ry, rz)
    center = np.array([cx, cy, cz], dtype=np.float64)
    for fname, n, ub, vb, _, _ in FACE_DEFS:
        if fname in ('front', 'back'):
            u_ext, v_ext = hx, hy
        elif fname in ('right', 'left'):
            u_ext, v_ext = hz, hy
        else:
            u_ext, v_ext = hx, hz
        ext_n = hx * abs(n[0]) + hy * abs(n[1]) + hz * abs(n[2])
        base = np.array(n, dtype=np.float64) * ext_n
        face_shade = FACE_SHADE[fname] * shade_mul
        idx0 = len(mb.pos)
        stride = seg + 1
        for i in range(seg + 1):
            a = -1.0 + 2.0 * i / seg
            for j in range(seg + 1):
                b = -1.0 + 2.0 * j / seg
                p = base + np.array(ub, dtype=np.float64) * (u_ext * a) \
                    + np.array(vb, dtype=np.float64) * (v_ext * b)
                if r > 0.0:
                    nrm = float(np.linalg.norm(p))
                    if nrm > 1e-9:
                        inner = np.clip(p, [-hx + r, -hy + r, -hz + r], [hx - r, hy - r, hz - r])
                        q = inner + r * p / nrm
                    else:
                        q = p
                else:
                    q = p
                if noise_amp > 0.0:
                    q = _disp(q, seed + 17, noise_amp)
                qw = R @ q + center
                tu = i / seg
                tv = j / seg
                if uv_rect is not None:
                    u0, u1, v0, v1 = uv_rect
                    uu = u0 + (u1 - u0) * tu
                    vv = v0 + (v1 - v0) * tv
                else:
                    uu, vv = tu, tv
                if uv_flip:
                    vv = (uv_rect[2] + uv_rect[3]) - vv if uv_rect is not None else 1.0 - vv
                if uv_swap:
                    uu, vv = vv, uu
                yn = clamp((q[1] + hy) / (2.0 * hy), 0.0, 1.0)
                ct = (col_bot[0] + (col_top[0] - col_bot[0]) * yn,
                      col_bot[1] + (col_top[1] - col_bot[1]) * yn,
                      col_bot[2] + (col_top[2] - col_bot[2]) * yn)
                grad = 0.90 + 0.10 * yn
                sh = face_shade * grad * jit
                cc = (clamp(ct[0] * sh), clamp(ct[1] * sh), clamp(ct[2] * sh))
                mb.vert(qw[0], qw[1], qw[2], cell_uv(cell, uu, vv), cc)
        for i in range(seg):
            for j in range(seg):
                a = idx0 + i * stride + j
                b = idx0 + i * stride + j + 1
                c = idx0 + (i + 1) * stride + j + 1
                d = idx0 + (i + 1) * stride + j
                mb.tri(a, d, c)
                mb.tri(a, c, b)


def rbox6(mb, cx, cy, cz, sx, sy, sz, cell, col, opts=None):
    """Convenience wrapper: seg 1 rounded block (lighter triangle budget)."""
    o = dict(opts or {})
    o.setdefault('seg', 1)
    rbox(mb, cx, cy, cz, sx, sy, sz, cell, col, o)


# ---- swept tube / pole ---------------------------------------------------
def pole(mb, p0, p1, r0, r1, cell, col, opts=None):
    opts = opts or {}
    sides = max(3, int(opts.get('sides', 10)))
    rings = max(1, int(opts.get('rings', 4)))
    caps = opts.get('caps', True)
    uv_rect = opts.get('uv_rect')
    col_a = opts.get('col_a', col)
    col_b = opts.get('col_b', col)
    seed = opts.get('seed', 0)
    twist = opts.get('twist', 0.0)
    bulge = opts.get('bulge', 0.0)
    u0, u1, v0, v1 = uv_rect if uv_rect else (0.0, 1.0, 0.0, 1.0)
    P0 = np.array(p0, dtype=np.float64)
    P1 = np.array(p1, dtype=np.float64)
    d = P1 - P0
    L = float(np.linalg.norm(d))
    if L < 1e-6:
        return
    ax = d / L
    ref = np.array([0.0, 1.0, 0.0]) if abs(float(ax[1])) < 0.9 else np.array([1.0, 0.0, 0.0])
    e1 = np.cross(ax, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(ax, e1)
    base = len(mb.pos)
    for ri in range(rings + 1):
        t = ri / rings
        c = P0 + d * t
        rr = r0 + (r1 - r0) * t
        if bulge > 0.0:
            rr += bulge * math.sin(math.pi * t)
        cc = (col_a[0] + (col_b[0] - col_a[0]) * t,
              col_a[1] + (col_b[1] - col_a[1]) * t,
              col_a[2] + (col_b[2] - col_a[2]) * t)
        for si in range(sides):
            ang = TAU * si / sides + twist * t
            dirv = e1 * math.cos(ang) + e2 * math.sin(ang)
            p = c + dirv * rr
            uu = u0 + (u1 - u0) * (si / sides)
            vv = v0 + (v1 - v0) * t
            c2 = cc
            if seed:
                c2 = mul_col(cc, 0.92 + 0.10 * hsh(seed, ri * 17 + si * 3))
            mb.vert(p[0], p[1], p[2], cell_uv(cell, uu, vv), c2)
    for ri in range(rings):
        for si in range(sides):
            a = base + ri * sides + si
            b = base + ri * sides + (si + 1) % sides
            c = base + (ri + 1) * sides + (si + 1) % sides
            d2 = base + (ri + 1) * sides + si
            mb.tri(a, d2, c)
            mb.tri(a, c, b)
    if caps:
        for end, t, rr, cc, nrm in ((0, 0.0, r0, col_a, -ax), (1, 1.0, r1, col_b, ax)):
            c = P0 + d * t
            ic = mb.vert(c[0], c[1], c[2], cell_uv(cell, 0.5, 0.5), cc, flat=nrm)
            rv = []
            for si in range(sides):
                ang = TAU * si / sides + twist * t
                dirv = e1 * math.cos(ang) + e2 * math.sin(ang)
                p = c + dirv * rr
                rv.append(mb.vert(p[0], p[1], p[2], cell_uv(cell, 0.5 + 0.4 * math.cos(ang), 0.5 + 0.4 * math.sin(ang)), cc, flat=nrm))
            for si in range(sides):
                mb.tri(ic, rv[si], rv[(si + 1) % sides])


# ---- sphere / ellipsoid --------------------------------------------------
def ball(mb, cx, cy, cz, rx, ry=None, rz=None, cell='stone', col=(1.0, 1.0, 1.0), opts=None):
    opts = opts or {}
    sides = max(4, int(opts.get('sides', 10)))
    rings = max(3, int(opts.get('rings', 6)))
    uv_rect = opts.get('uv_rect')
    ry = rx if ry is None else ry
    rz = rx if rz is None else rz
    flat = opts.get('flat', None)
    col_top = opts.get('col_top', col)
    col_bot = opts.get('col_bot', col)
    u0, u1, v0, v1 = uv_rect if uv_rect else (0.0, 1.0, 0.0, 1.0)
    base = len(mb.pos)
    for ri in range(rings + 1):
        v = ri / rings
        phi = -math.pi * 0.5 + math.pi * v
        cp = math.cos(phi)
        sp = math.sin(phi)
        for si in range(sides):
            ang = TAU * si / sides
            x = rx * cp * math.cos(ang)
            z = rz * cp * math.sin(ang)
            y = ry * sp
            cc = (col_bot[0] + (col_top[0] - col_bot[0]) * v,
                  col_bot[1] + (col_top[1] - col_bot[1]) * v,
                  col_bot[2] + (col_top[2] - col_bot[2]) * v)
            colf = 0.90 + 0.12 * v
            mb.vert(cx + x, cy + y, cz + z,
                    cell_uv(cell, u0 + (u1 - u0) * si / sides, v0 + (v1 - v0) * v),
                    mul_col(cc, colf), flat=flat)
    for ri in range(rings):
        for si in range(sides):
            a = base + ri * sides + si
            b = base + ri * sides + (si + 1) % sides
            c = base + (ri + 1) * sides + (si + 1) % sides
            d = base + (ri + 1) * sides + si
            mb.tri(a, d, c)
            mb.tri(a, c, b)


# ---- torus ring ----------------------------------------------------------
def ring(mb, cx, cy, cz, R, r, axis=(0.0, 1.0, 0.0), cell='iron', col=(1.0, 1.0, 1.0), opts=None):
    opts = opts or {}
    segs = max(6, int(opts.get('segs', 16)))
    tubes = max(4, int(opts.get('tubes', 8)))
    ax = np.array(axis, dtype=np.float64)
    ax /= np.linalg.norm(ax)
    ref = np.array([0.0, 0.0, 1.0]) if abs(float(ax[2])) < 0.9 else np.array([1.0, 0.0, 0.0])
    e1 = np.cross(ax, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(ax, e1)
    base = len(mb.pos)
    for i in range(segs + 1):
        ang = TAU * i / segs
        radial = e1 * math.cos(ang) + e2 * math.sin(ang)
        cen = np.array([cx, cy, cz], dtype=np.float64) + radial * R
        for j in range(tubes + 1):
            bang = TAU * j / tubes
            outv = radial * math.cos(bang) + ax * math.sin(bang)
            p = cen + outv * r
            mb.vert(p[0], p[1], p[2], cell_uv(cell, i / segs, j / tubes), col)
    for i in range(segs):
        for j in range(tubes):
            a = base + i * (tubes + 1) + j
            b = base + (i + 1) * (tubes + 1) + j
            c = base + (i + 1) * (tubes + 1) + j + 1
            d = base + i * (tubes + 1) + j + 1
            mb.tri(a, b, c)
            mb.tri(a, c, d)


# ---- lathe: stacked rings around the vertical axis -----------------------
def lathe(mb, cx, cz, rings, segs, cell, col, opts=None):
    """rings: list of (y, radius, col_factor) from bottom to top."""
    opts = opts or {}
    uv_rect = opts.get('uv_rect')
    u0, u1, v0, v1 = uv_rect if uv_rect else (0.0, 1.0, 0.0, 1.0)
    n = len(rings)
    base = len(mb.pos)
    for ri, (y, rr, cf) in enumerate(rings):
        t = ri / max(1, n - 1)
        for si in range(segs):
            ang = TAU * si / segs
            x = cx + rr * math.cos(ang)
            z = cz + rr * math.sin(ang)
            mb.vert(x, y, z,
                    cell_uv(cell, u0 + (u1 - u0) * si / segs, v0 + (v1 - v0) * t),
                    mul_col(col, cf))
    for ri in range(n - 1):
        for si in range(segs):
            a = base + ri * segs + si
            b = base + ri * segs + (si + 1) % segs
            c = base + (ri + 1) * segs + (si + 1) % segs
            d = base + (ri + 1) * segs + si
            mb.tri(a, d, c)
            mb.tri(a, c, b)


def disc(mb, cx, cy, cz, r, cell, col, sides=12, uv_rect=None, normal=(0.0, 1.0, 0.0), inward=False):
    """Flat disc facing +Y (or the supplied normal) with flat normals."""
    nrm = np.array(normal, dtype=np.float64)
    nrm /= np.linalg.norm(nrm)
    ref = np.array([0.0, 0.0, 1.0]) if abs(float(nrm[2])) < 0.9 else np.array([1.0, 0.0, 0.0])
    e1 = np.cross(nrm, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(nrm, e1)
    u0, u1, v0, v1 = uv_rect if uv_rect else (0.0, 1.0, 0.0, 1.0)
    fn = -nrm if inward else nrm
    ic = mb.vert(cx, cy, cz, cell_uv(cell, 0.5 * (u0 + u1), 0.5 * (v0 + v1)), col, flat=fn)
    rv = []
    for si in range(sides):
        ang = TAU * si / sides
        p = np.array([cx, cy, cz]) + e1 * r * math.cos(ang) + e2 * r * math.sin(ang)
        rv.append(mb.vert(p[0], p[1], p[2],
                          cell_uv(cell, u0 + (u1 - u0) * (0.5 + 0.5 * math.cos(ang)),
                                  v0 + (v1 - v0) * (0.5 + 0.5 * math.sin(ang))), col, flat=fn))
    for si in range(sides):
        mb.tri(ic, rv[si], rv[(si + 1) % sides])


# ---- pitched roofs --------------------------------------------------------
def roof_side(mb, cx, ridge_y, eave_y, span, half_len, side, cell, col, courses=4, lift=2.0,
              thick=2.6, seed=0, nx=2, lip=True, cz=0.0):
    """One sloped roof plane (from ridge to eave) with layered tile rows."""
    theta = math.atan2(ridge_y - eave_y, span)
    ct = math.cos(theta)
    st = math.sin(theta)
    n_top = (0.0, ct, side * st)
    n_bot = (0.0, -ct, -side * st)
    nv = max(2, courses * 2)
    stride = nv + 1
    x0, x1 = cx - half_len, cx + half_len
    # top surface: iv=0 at eave, iv=nv at ridge
    idx0 = len(mb.pos)
    for ix in range(nx + 1):
        x = x0 + (x1 - x0) * ix / nx
        for iv in range(nv + 1):
            t = 1.0 - iv / nv
            z = cz + side * span * t
            y = ridge_y + (eave_y - ridge_y) * t + lift
            uu = ix / nx if nx > 1 else 0.5 + 0.5 * math.sin(seed * 0.71)
            vv = t
            colf = 0.95 + 0.06 * math.sin(ix * 2.1 + seed * 0.37 + iv * 0.85)
            colf *= 0.88 + 0.15 * t
            mb.vert(x, y, z, cell_uv(cell, uu, vv), mul_col(col, colf), flat=n_top)
    for ix in range(nx):
        for iv in range(nv):
            a = idx0 + ix * stride + iv
            b = idx0 + (ix + 1) * stride + iv
            c = idx0 + (ix + 1) * stride + iv + 1
            d = idx0 + ix * stride + iv + 1
            mb.tri(a, b, c)
            mb.tri(a, c, d)
    # underside
    idx0 = len(mb.pos)
    for ix in range(nx + 1):
        x = x0 + (x1 - x0) * ix / nx
        for iv in range(nv + 1):
            t = 1.0 - iv / nv
            z = cz + side * span * t
            y = ridge_y + (eave_y - ridge_y) * t + lift - thick
            mb.vert(x, y, z, cell_uv(cell, ix / nx, 1.0 - t), mul_col(col, 0.74), flat=n_bot)
    for ix in range(nx):
        for iv in range(nv):
            a = idx0 + ix * stride + iv
            b = idx0 + (ix + 1) * stride + iv
            c = idx0 + (ix + 1) * stride + iv + 1
            d = idx0 + ix * stride + iv + 1
            mb.tri(a, c, b)
            mb.tri(a, d, c)
    # thin end caps so the slab reads as a solid roof plate
    base_y = eave_y + lift - thick
    apex_y = ridge_y + lift - thick
    for sgn in (-1.0, 1.0):
        ex = x1 if sgn > 0 else x0
        fn = (sgn, 0.0, 0.0)
        ia = mb.vert(ex, base_y, cz + side * span, cell_uv(cell, 0.0, 1.0), mul_col(col, 0.80), flat=fn)
        ib = mb.vert(ex, eave_y + lift, cz + side * span, cell_uv(cell, 0.0, 0.96), mul_col(col, 0.86), flat=fn)
        ic = mb.vert(ex, ridge_y + lift, cz, cell_uv(cell, 0.0, 0.05), mul_col(col, 0.86), flat=fn)
        idv = mb.vert(ex, apex_y, cz, cell_uv(cell, 0.0, 0.01), mul_col(col, 0.72), flat=fn)
        mb.tri(ia, ib, ic)
        mb.tri(ia, ic, idv)
    if lip:
        lip_y = eave_y + lift
        lip_z = cz + side * (span + 1.6)
        rbox(mb, cx, lip_y, lip_z, 2.0 * half_len + 4.0, 4.6, 6.6, cell, mul_col(col, 0.95),
             {'round': 0.45, 'seg': 2, 'uv_rect': (0.0, 1.0, 0.76, 0.98), 'seed': seed + 3})
        # timber drip edge beneath the rolled lip
        rbox(mb, cx, lip_y - 2.9, lip_z, 2.0 * half_len + 2.2, 2.4, 4.0, 'timber', mul_col(TIMBER_DARK_TINT, 0.95),
             {'round': 0.25, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 5})


def gable(mb, xg, base_y, apex_y, half_span, thk, cell, col, seed=0, cz=0.0):
    """Triangular gable wall in the YZ plane with thickness along X."""
    hx = thk * 0.5
    col2 = mul_col(col, 0.96 + 0.04 * hsh(seed + 5, 3))
    for sgn in (-1.0, 1.0):
        fx = xg + sgn * hx
        fn = (sgn, 0.0, 0.0)
        a = mb.vert(fx, base_y, cz - half_span, cell_uv(cell, 0.0, 0.0), col2, flat=fn)
        b = mb.vert(fx, base_y, cz + half_span, cell_uv(cell, 1.0, 0.0), col2, flat=fn)
        c = mb.vert(fx, apex_y, cz, cell_uv(cell, 0.5, 1.0), col2, flat=fn)
        mb.tri(a, b, c)
    # thin cap strip along the ridge and base to round the silhouette
    rbox(mb, xg, apex_y - 1.2, cz, thk + 2.4, 3.2, 8.0, 'timber', mul_col(TIMBER_DARK_TINT, 0.9),
         {'round': 0.3, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 7})
    rbox(mb, xg, base_y + 1.2, cz, thk + 3.0, 2.8, 2.0 * half_span + 2.0, 'timber', mul_col(TIMBER_DARK_TINT, 0.9),
         {'round': 0.3, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 9})


def add_roof(mb, cx, ridge_y, eave_y, span, roof_half, gable_half, cell, col, courses=4,
             sides=(1, -1), lift=2.0, thick=2.6, seed=0, gable_cell=None, gable_col=None,
             gable_base=None, gable_thk=9.0, gable_seed=None, barge=True, nx=2, cz=0.0):
    """Full pitched roof: two sloped planes, ridge cap, gold knobs, gable
    triangles, bargeboards and optional thatch fringe."""
    for side in sides:
        roof_side(mb, cx, ridge_y, eave_y, span, roof_half + 2.0, side, cell, col, courses, lift, thick, seed, nx=nx, cz=cz)
    # ridge cap
    rbox(mb, cx, ridge_y + lift + 2.2, cz, 2.0 * roof_half + 6.0, 7.6, 15.0, cell, mul_col(col, 0.80),
         {'round': 0.4, 'seg': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.22), 'seed': seed + 7, 'shade': 0.95})
    for sgn in (-1.0, 1.0):
        ball(mb, cx + sgn * (roof_half + 3.0), ridge_y + lift + 4.4, cz, 3.6, 3.6, 3.6, 'gold', GOLD_TINT,
             {'sides': 8, 'rings': 4})
    gb = eave_y - 1.5 if gable_base is None else gable_base
    ap = ridge_y - 1.4
    if gable_half is not None:
        for sgn in (-1.0, 1.0):
            gx = cx + sgn * gable_half
            gable(mb, gx, gb, ap, span - 3.0, gable_thk,
                  gable_cell or cell, gable_col or mul_col(col, 0.92), seed=(gable_seed if gable_seed is not None else seed) + int(sgn), cz=cz)
    if barge:
        for sgn in (-1.0, 1.0):
            bx = cx + sgn * (roof_half + 2.6)
            for side in sides:
                pole(mb, (bx, eave_y - 2.0, cz + side * (span * 0.94)), (bx, ridge_y - 2.6, cz),
                     2.5, 1.9, 'timber', TIMBER_DARK_TINT,
                     {'sides': 5, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 13 + int(sgn * side)})
                ball(mb, bx, eave_y - 2.2, cz + side * (span * 0.94), 2.5, 2.5, 2.5, 'timber', TIMBER_LIGHT_TINT,
                     {'sides': 6, 'rings': 3})


def cone_roof(mb, cx, cz, y0, h, r0, tip_r, cell, col, bands=4, segs=18, lip_scale=1.06, seed=0):
    """Stepped tile cone (watchtower / turret roofs) built as stacked lips."""
    rings = []
    for k in range(bands):
        t0 = k / bands
        t1 = (k + 1) / bands
        rk0 = r0 + (tip_r - r0) * t0
        rk1 = r0 + (tip_r - r0) * t1
        y0k = y0 + h * t0
        y1k = y0 + h * t1
        rings.append((y0k, rk0 * lip_scale, 0.95 if k % 2 == 0 else 1.0))
        rings.append((y0k + 1.4, rk0, 0.92))
        rings.append((y1k - 0.6, rk1, 1.0))
    rings.append((y0 + h, tip_r, 0.95))
    lathe(mb, cx, cz, rings, segs, cell, col, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    ball(mb, cx, y0 + h + tip_r * 0.4, cz, tip_r * 1.5, tip_r * 1.5, tip_r * 1.5, 'gold', GOLD_TINT,
         {'sides': 8, 'rings': 4})


def pennant(mb, x, y, z, length, height, col, seed=0, dirx=1.0):
    """Tapered flag banner hanging from a pole."""
    # triangular flag in the XY plane (slight z offset for shading)
    base = len(mb.pos)
    p0 = (x, y, z)
    p1 = (x + dirx * length * 0.55, y + height * 0.5, z)
    p2 = (x + dirx * length, y + height * 0.5, z + 1.4)
    p3 = (x + dirx * length * 0.55, y - height * 0.5, z)
    p4 = (x, y - height, z)
    pts = [p0, p1, p2, p3, p4]
    cols = [mul_col(col, 0.9), mul_col(col, 1.0), mul_col(col, 1.08), mul_col(col, 0.95), mul_col(col, 0.88)]
    ids = []
    for i, p in enumerate(pts):
        ids.append(mb.vert(p[0], p[1], p[2], cell_uv('cloth', i / 4.0, 0.5), cols[i], flat=(0, 0, 1)))
    mb.tri(ids[0], ids[1], ids[2])
    mb.tri(ids[0], ids[2], ids[3])
    mb.tri(ids[0], ids[3], ids[4])
    ids2 = []
    for i, p in enumerate(pts):
        ids2.append(mb.vert(p[0], p[1], p[2] - 0.8, cell_uv('cloth', i / 4.0, 0.5), cols[i], flat=(0, 0, -1)))
    mb.tri(ids2[0], ids2[2], ids2[1])
    mb.tri(ids2[0], ids2[3], ids2[2])
    mb.tri(ids2[0], ids2[4], ids2[3])


# ---- organic rock / foliage dressing ------------------------------------
def rock_blob(mb, cx, cy, cz, rx, ry, rz, col, seed=0, cell='stone', opts=None):
    opts = opts or {}
    sides = int(opts.get('sides', 9))
    rings = int(opts.get('rings', 5))
    flat = opts.get('flat', None)
    ry = ry if ry else rx
    rz = rz if rz else rx
    # lumpy ellipsoid: radial multiplier varies by latitude/longitude
    base = len(mb.pos)
    for ri in range(rings + 1):
        v = ri / rings
        phi = -math.pi * 0.5 + math.pi * v
        cp = math.cos(phi)
        sp = math.sin(phi)
        for si in range(sides):
            ang = TAU * si / sides
            lump = 1.0 + 0.12 * math.sin(ang * 3.0 + seed * 0.7) * math.sin(phi * 4.0 + seed * 1.3) \
                + 0.07 * math.sin(ang * 5.0 + seed * 2.1 + phi * 2.0)
            x = rx * cp * lump * math.cos(ang)
            z = rz * cp * lump * math.sin(ang)
            y = ry * sp * (1.0 + 0.06 * math.sin(ang * 2.0 + seed))
            mb.vert(cx + x, cy + y, cz + z, cell_uv(cell, si / sides, v),
                    mul_col(col, 0.90 + 0.14 * v + 0.04 * math.sin(ang * 2.0 + seed * 3.0)), flat=flat)
    for ri in range(rings):
        for si in range(sides):
            a = base + ri * sides + si
            b = base + ri * sides + (si + 1) % sides
            c = base + (ri + 1) * sides + (si + 1) % sides
            d = base + (ri + 1) * sides + si
            mb.tri(a, d, c)
            mb.tri(a, c, b)


def tuft(mb, cx, cy, cz, h=14.0, col=(0.86, 1.0, 0.74), seed=0, blades=5):
    """Grass tuft: a handful of leaning rounded blades."""
    for b in range(blades):
        a1 = hsh(seed + b, 3) * TAU
        lean = 0.22 + 0.3 * hsh(seed + b, 5)
        dx = math.cos(a1) * lean * h
        dz = math.sin(a1) * lean * h
        hb = h * (0.65 + 0.4 * hsh(seed + b, 7))
        pole(mb, (cx + dx * 0.15, cy, cz + dz * 0.15), (cx + dx, cy + hb, cz + dz),
             1.9, 0.35, 'foliage', mul_col(col, 0.86 + 0.18 * hsh(seed + b, 9)),
             {'sides': 4, 'rings': 2, 'caps': False, 'uv_rect': (0.0, 1.0, 0.1, 0.95)})


def flower(mb, cx, cy, cz, h=11.0, col=(1.0, 0.9, 0.6), seed=0):
    """Small flower: stem with a cluster of petal balls and a golden centre."""
    pole(mb, (cx, cy, cz), (cx + 1.0 * math.sin(seed), cy + h, cz + 0.8 * math.cos(seed)),
         0.9, 0.6, 'foliage', (0.72, 0.95, 0.62), {'sides': 4, 'rings': 1, 'caps': False})
    tx = cx + 1.0 * math.sin(seed)
    ty = cy + h
    tz = cz + 0.8 * math.cos(seed)
    for p in range(5):
        a = TAU * p / 5 + seed * 0.6
        ball(mb, tx + math.cos(a) * 2.9, ty + 1.0, tz + math.sin(a) * 2.9, 2.4, 1.6, 2.4,
             'cloth', col, {'sides': 5, 'rings': 3})
    ball(mb, tx, ty + 1.8, tz, 2.0, 2.0, 2.0, 'gold', (1.0, 0.92, 0.5), {'sides': 5, 'rings': 3})


def ivy_patch(mb, pts, col=(0.62, 0.86, 0.5), seed=0, r=4.2):
    """Climbing ivy: a chain of flattened leaf blobs along a polyline."""
    for i in range(len(pts) - 1):
        ax, ay, az = pts[i]
        bx, by, bz = pts[i + 1]
        steps = 3
        for s in range(steps):
            t = s / steps
            px = ax + (bx - ax) * t
            py = ay + (by - ay) * t
            pz = az + (bz - az) * t
            rr = r * (0.75 + 0.4 * hsh(seed + i * 5 + s, 3))
            ball(mb, px + (hsh(seed + i * 3 + s, 4) - 0.5) * 4.0, py, pz + (hsh(seed + i * 7 + s, 5) - 0.5) * 4.0,
                 rr * 1.25, rr * 0.7, rr, 'foliage', mul_col(col, 0.82 + 0.24 * hsh(seed + i + s, 6)),
                 {'sides': 6, 'rings': 3})


def moss_patch(mb, cx, cy, cz, rx, rz, col=(0.74, 0.9, 0.52), seed=0, n=4):
    for i in range(n):
        ox = (hsh(seed + i * 3, 1) - 0.5) * rx * 0.9
        oz = (hsh(seed + i * 3, 2) - 0.5) * rz * 0.9
        rr = rx * (0.28 + 0.22 * hsh(seed + i * 3, 3))
        ball(mb, cx + ox, cy + rr * 0.3, cz + oz, rr * 1.5, rr * 0.72, rr * 1.3, 'moss',
             mul_col(col, 0.86 + 0.2 * hsh(seed + i, 7)), {'sides': 6, 'rings': 3})


def barrel(mb, cx, cy, cz, r, h, col=(0.95, 0.9, 0.8), seed=0, cell='timber'):
    segs = 10
    lathe(mb, cx, cz, [(cy, r * 0.94, 0.92), (cy + h * 0.14, r * 1.03, 0.98), (cy + h * 0.5, r * 1.05, 1.0),
                       (cy + h * 0.86, r * 1.03, 0.98), (cy + h, r * 0.94, 0.92)], segs, cell, col)
    disc(mb, cx, cy + h * 0.5, cz, r * 1.06, 'iron', IRON_TINT, segs, normal=(0, 1, 0))  # placeholder lid band
    ring(mb, cx, cy + h * 0.2, cz, r * 1.02, 1.3, axis=(0, 1, 0), cell='iron', col=IRON_TINT, opts={'segs': 10, 'tubes': 4})
    ring(mb, cx, cy + h * 0.78, cz, r * 1.03, 1.3, axis=(0, 1, 0), cell='iron', col=IRON_TINT, opts={'segs': 10, 'tubes': 4})
    disc(mb, cx, cy + h, cz, r * 0.92, cell, mul_col(col, 0.88), segs)


def crate(mb, cx, cy, cz, sx, sy, sz, col=(0.95, 0.88, 0.74), seed=0):
    rbox(mb, cx, cy + sy * 0.5, cz, sx, sy, sz, 'timber', col,
         {'round': 0.2, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed, 'col_top': mul_col(col, 1.04)})
    for sx0 in (-1, 1):
        rbox(mb, cx + sx0 * sx * 0.36, cy + sy * 0.5, cz + sz * 0.5 + 0.7, sx * 0.16, sy * 0.82, 1.4, 'timber',
             mul_col(TIMBER_DARK_TINT, 0.9), {'round': 0.2, 'seg': 1, 'seed': seed + sx0})
    rbox(mb, cx, cy + sy * 0.9, cz, sx + 2.4, sy * 0.16, sz + 2.4, 'timber', mul_col(TIMBER_DARK_TINT, 0.86),
         {'round': 0.3, 'seg': 1, 'seed': seed + 3})


# =====================================================================
#  Architectural assemblies: windows, doors, lanterns, shields, chimneys
# =====================================================================
def _rotp(x, y, z, dx, dy, dz, ry):
    cy = math.cos(ry)
    sy = math.sin(ry)
    return (x + dx * cy + dz * sy, y + dy, z - dx * sy + dz * cy)


def _rotn(nx, ny, nz, ry):
    cy = math.cos(ry)
    sy = math.sin(ry)
    return (nx * cy + nz * sy, ny, -nx * sy + nz * cy)


def window_at(mb, x, y, z, w, h, ry, glass_cell, glass_col, frame_col, shutter_col=None,
              shutters=False, seed=0, arch=False, sill=True, lit=True):
    """Detailed window set into a wall whose outward normal is local +Z
    rotated by `ry` around Y (0 = +Z, PI = -Z, PI/2 = +X, -PI/2 = -X)."""
    fcol = frame_col if frame_col else TIMBER_DARK_TINT
    gcol = glass_col if glass_col else GLASS_TINT
    # glowing leaded glass pane (recessed)
    rbox(mb, x, y, z, w - 4.0, h - 4.0, 1.8, glass_cell, gcol, {'round': 0.1, 'seg': 1, 'ry': ry, 'seed': seed,
                                                               'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # mullions (timber cross)
    rbox(mb, *_rotp(x, y, z, 0.0, 0.0, 1.6, ry), 2.4, h - 2.4, 2.0, 'timber', mul_col(fcol, 0.9),
         {'round': 0.25, 'seg': 1, 'ry': ry, 'seed': seed + 1})
    rbox(mb, *_rotp(x, y, z, 0.0, 0.0, 1.6, ry), w - 4.0, 2.2, 2.0, 'timber', mul_col(fcol, 0.9),
         {'round': 0.25, 'seg': 1, 'ry': ry, 'seed': seed + 2})
    # timber frame
    rbox(mb, *_rotp(x, y, z, 0.0, h * 0.5, 2.0, ry), w + 4.0, 5.2, 4.6, 'timber', fcol,
         {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 3})
    rbox(mb, *_rotp(x, y, z, 0.0, -h * 0.5, 2.0, ry), w + 4.0, 4.6, 4.4, 'timber', fcol,
         {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 4})
    for sx in (-1.0, 1.0):
        rbox(mb, *_rotp(x, y, z, sx * (w * 0.5 + 1.2), 0.0, 2.0, ry), 5.2, h + 2.0, 4.6, 'timber', fcol,
             {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 5 + int(sx)})
    if sill:
        rbox(mb, *_rotp(x, y, z, 0.0, -h * 0.5 - 4.0, 2.8, ry), w + 14.0, 5.0, 7.6, 'stone_pale', STONE_PALE_TINT,
             {'round': 0.35, 'seg': 1, 'ry': ry, 'seed': seed + 8})
    # heavy lintel
    rbox(mb, *_rotp(x, y, z, 0.0, h * 0.5 + 5.6, 2.6, ry), w + 18.0, 6.2, 8.4, 'timber', mul_col(fcol, 0.86),
         {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 9})
    # shutters
    if shutters:
        scol = shutter_col if shutter_col else (0.72, 0.86, 0.78)
        for sx in (-1.0, 1.0):
            sw = w * 0.5 + 1.0
            shx = sx * (w * 0.5 + sw * 0.5 + 3.4)
            ryo = ry + sx * 0.30
            px, py, pz = _rotp(x, y, z, shx, 0.0, 4.4, ry)
            rbox(mb, px, py, pz, sw, h + 2.0, 3.8, 'cloth', scol,
                 {'round': 0.35, 'seg': 1, 'ry': ryo, 'seed': seed + 12 + int(sx)})
            for bi in (-1.0, 1.0):
                bx, by, bz = _rotp(x, y, z, shx + sx * 1.6, bi * h * 0.24, 6.4, ry)
                rbox(mb, bx, by, bz, sw - 1.5, 2.4, 1.5, 'timber', mul_col(fcol, 0.86),
                     {'round': 0.25, 'seg': 1, 'ry': ryo, 'seed': seed + 15 + int(sx) + int(bi)})
            # hinge strap
            hx2, hy2, hz2 = _rotp(x, y, z, shx + sx * (sw * 0.38), 0.0, 6.2, ry)
            rbox(mb, hx2, hy2, hz2, 3.0, h * 0.9, 1.2, 'iron', mul_col(IRON_TINT, 0.55),
                 {'round': 0.2, 'seg': 1, 'ry': ryo, 'seed': seed + 19 + int(sx)})
    if arch:
        # semicircular arched head: glass half-disc + stone/timber voussoir ring
        nrm = _rotn(0.0, 0.0, 1.0, ry)
        cxp, cyp, czp = _rotp(x, y, z, 0.0, h * 0.5 + 2.0, 1.0, ry)
        disc(mb, cxp, cyp, czp, w * 0.42, glass_cell, gcol, sides=10, normal=nrm)
        ring(mb, cxp, cyp, czp + 1.0, w * 0.46, 2.6, axis=_rotn(0.0, 0.0, 1.0, ry),
             cell='timber', col=fcol, opts={'segs': 10, 'tubes': 4})
        ball(mb, *_rotp(x, y, z, 0.0, h * 0.5 + 2.0, 3.2, ry), 3.2, 3.2, 3.2, 'gold', GOLD_TINT,
             {'sides': 6, 'rings': 3})


def door_at(mb, x, y, z, w, h, ry, door_col=(0.95, 0.9, 0.82), frame_col=None, strap_col=None,
            handle=True, seed=0, ruined=False):
    """Heavy oak door with plank seams, iron straps, ring handle and jambs."""
    fcol = frame_col if frame_col else TIMBER_DARK_TINT
    scol = strap_col if strap_col else mul_col(IRON_TINT, 0.5)
    # leaf (recessed slightly)
    rbox(mb, x, y, z, w, h, 4.4, 'timber', door_col,
         {'round': 0.28, 'seg': 2, 'ry': ry, 'noise': 0.55, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # plank seams
    npl = 4
    for p in range(1, npl):
        dx = -w * 0.5 + w * p / npl
        px, py, pz = _rotp(x, y, z, dx, 0.0, 2.4, ry)
        rbox(mb, px, py, pz, 1.5, h - 4.0, 1.4, 'timber', mul_col(door_col, 0.72),
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + p + 4})
    # iron straps
    for si, sy in enumerate((-0.30, 0.26)):
        px, py, pz = _rotp(x, y, z, 0.0, h * sy, 2.9, ry)
        rbox(mb, px, py, pz, w - 6.0, 4.4, 1.8, 'iron', scol,
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 9 + si})
        kx, ky, kz = _rotp(x, y, z, -w * 0.5 + 7.0, h * sy, 3.4, ry)
        ball(mb, kx, ky, kz, 2.3, 2.3, 2.3, 'iron', scol, {'sides': 6, 'rings': 3})
    if handle:
        hx2, hy2, hz2 = _rotp(x, y, z, w * 0.32, 0.0, 3.4, ry)
        ring(mb, hx2, hy2, hz2, 4.2, 1.4, axis=_rotn(0.0, 0.0, 1.0, ry), cell='gold', col=GOLD_TINT,
             opts={'segs': 10, 'tubes': 4})
        px, py, pz = _rotp(x, y, z, w * 0.32, 3.4, 3.2, ry)
        ball(mb, px, py, pz, 1.7, 1.7, 1.7, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    # jambs (rounded posts) and lintel
    for sx in (-1.0, 1.0):
        ax, ay, az = _rotp(x, y, z, sx * (w * 0.5 + 4.0), -h * 0.5 - 2.0, 2.6, ry)
        bx, by, bz = _rotp(x, y, z, sx * (w * 0.5 + 4.0), h * 0.5 + 3.0, 2.6, ry)
        pole(mb, (ax, ay, az), (bx, by, bz), 4.4, 3.8, 'timber', fcol,
             {'sides': 6, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 15 + int(sx)})
        kx, ky, kz = _rotp(x, y, z, sx * (w * 0.5 + 4.0), h * 0.5 + 4.2, 2.6, ry)
        ball(mb, kx, ky, kz, 4.6, 4.6, 4.6, 'timber', mul_col(fcol, 1.12), {'sides': 6, 'rings': 3})
    px, py, pz = _rotp(x, y, z, 0.0, h * 0.5 + 6.0, 2.4, ry)
    rbox(mb, px, py, pz, w + 22.0, 7.0, 7.6, 'timber', mul_col(fcol, 0.9),
         {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 21})
    # stone doorstep
    px, py, pz = _rotp(x, y, z, 0.0, -h * 0.5 - 4.0, 4.2, ry)
    rbox(mb, px, py, pz, w + 20.0, 5.0, 11.0, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.35, 'seg': 1, 'ry': ry, 'seed': seed + 23})


def lantern_at(mb, x, y, z, scale=1.0, seed=0, col=None):
    """Wrought-iron hanging lantern with a glowing amber glass core."""
    s = scale
    c_core = col if col else (1.0, 0.86, 0.52)
    # glowing core
    ball(mb, x, y, z, 6.4 * s, 8.2 * s, 6.4 * s, 'glass', c_core, {'sides': 8, 'rings': 5,
                                                                    'col_top': (1.0, 0.96, 0.72)})
    # iron cage posts
    for k in range(4):
        ang = TAU * k / 4 + TAU / 8
        px = x + math.cos(ang) * 6.4 * s
        pz = z + math.sin(ang) * 6.4 * s
        pole(mb, (px, y - 9.0 * s, pz), (px, y + 9.0 * s, pz), 1.5 * s, 1.2 * s, 'iron', mul_col(IRON_TINT, 0.55),
             {'sides': 5, 'rings': 1, 'seed': seed + k})
    ring(mb, x, y - 8.4 * s, z, 6.4 * s, 1.5 * s, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.6),
         opts={'segs': 8, 'tubes': 4})
    ring(mb, x, y + 8.4 * s, z, 6.4 * s, 1.5 * s, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.6),
         opts={'segs': 8, 'tubes': 4})
    # cap cone and finial
    lathe(mb, x, z, [(y + 8.0 * s, 8.4 * s, 0.86), (y + 10.4 * s, 8.8 * s, 1.0), (y + 15.0 * s, 2.4 * s, 0.96),
                     (y + 15.6 * s, 0.6 * s, 0.9)], 10, 'slate', SLATE_TINT)
    ball(mb, x, y + 17.4 * s, z, 3.4 * s, 3.4 * s, 3.4 * s, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    # bottom finial
    lathe(mb, x, z, [(y - 10.0 * s, 5.8 * s, 0.94), (y - 13.0 * s, 2.4 * s, 0.9), (y - 14.2 * s, 0.7 * s, 0.85)], 10,
          'iron', mul_col(IRON_TINT, 0.6))
    ring(mb, x, y + 19.0 * s, z, 3.0 * s, 1.1 * s, axis=(0, 0, 1), cell='iron', col=mul_col(IRON_TINT, 0.6),
         opts={'segs': 8, 'tubes': 4})


def shield_plaque(mb, x, y, z, ry, w=34.0, h=28.0, col=None, seed=0, emblem='cross'):
    """Golden heraldic shield mounted flat on a wall facing local +Z rotated by ry."""
    scol = col if col else GOLD_TINT
    rbox(mb, x, y, z, w, h, 4.2, 'gold', scol,
         {'round': 0.36, 'seg': 2, 'ry': ry, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # iron rim band
    rbox(mb, *_rotp(x, y, z, 0.0, h * 0.36, 1.4, ry), w - 4.0, 2.6, 1.6, 'iron', mul_col(IRON_TINT, 0.6),
         {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 1})
    rbox(mb, *_rotp(x, y, z, 0.0, -h * 0.36, 1.4, ry), w - 4.0, 2.6, 1.6, 'iron', mul_col(IRON_TINT, 0.6),
         {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 2})
    # emblem: dark iron cross bars / boss
    rbox(mb, *_rotp(x, y, z, 0.0, 0.0, 2.0, ry), w * 0.5, 3.4, 1.8, 'iron', mul_col(IRON_TINT, 0.5),
         {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 3})
    rbox(mb, *_rotp(x, y, z, 0.0, 0.0, 2.0, ry), 3.4, h * 0.6, 1.8, 'iron', mul_col(IRON_TINT, 0.5),
         {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 4})
    cx, cy, cz = _rotp(x, y, z, 0.0, 0.0, 2.6, ry)
    ball(mb, cx, cy, cz, 4.2, 4.2, 2.2, 'gold', mul_col(GOLD_TINT, 1.05), {'sides': 8, 'rings': 4})
    for sx in (-1.0, 1.0):
        px, py, pz = _rotp(x, y, z, sx * (w * 0.5 - 5.0), h * 0.28, 2.4, ry)
        ball(mb, px, py, pz, 1.6, 1.6, 1.6, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 6, 'rings': 3})


def chimney(mb, cx, cz, y0, y1, sx, sz, seed=0, col=None):
    """Stone chimney stack with a pale cap and dark flue mouth."""
    c = col if col else STONE_TINT
    rbox(mb, cx, (y0 + y1) * 0.5, cz, sx, y1 - y0, sz, 'stone', c,
         {'round': 0.3, 'seg': 2, 'noise': 0.5, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.78)})
    rbox(mb, cx, y1 + 4.4, cz, sx + 11.0, 8.4, sz + 11.0, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    rbox(mb, cx, y1 + 10.0, cz, sx + 7.0, 4.0, sz + 7.0, 'stone', STONE_DARK_TINT,
         {'round': 0.3, 'seg': 1, 'seed': seed + 4})
    disc(mb, cx, y1 + 12.2, cz, sx * 0.32, 'iron', mul_col(IRON_TINT, 0.22), 8, inward=False)
    ball(mb, cx, y1 + 12.6, cz, sx * 0.28, 2.6, sz * 0.28, 'stone', mul_col(STONE_DARK_TINT, 0.5), {'sides': 8, 'rings': 4})


# =====================================================================
#  Buildings: cottages, taverns, smithy, guardhouse, chapel, stalls,
#  well, fountain, lamppost, bench, watchtower
# =====================================================================
def _base_dressing(mb, x, z, seed, tufts=2, flowers=2, moss=None, ivy=None, y=0.0):
    """Grass tufts, flowers, moss cushions and ivy at a building's base."""
    if moss:
        mx, my, mz, rx, rz = moss
        moss_patch(mb, mx, my, mz, rx, rz, seed=seed + 1, n=4)
    if ivy:
        ivy_patch(mb, ivy, col=(0.62, 0.86, 0.5), seed=seed + 2, r=4.0)
    for i in range(tufts):
        ox = x * (0.75 + 0.2 * hsh(seed + i, 1))
        oz = z * (0.82 + 0.15 * hsh(seed + i, 2))
        tuft(mb, ox, y, oz, h=13.0 + 4.0 * hsh(seed + i, 3), seed=seed + 10 + i, blades=5)
    for i in range(flowers):
        ox = x * (0.7 + 0.22 * hsh(seed + i + 5, 1))
        oz = z * (0.8 + 0.16 * hsh(seed + i + 5, 2))
        col = (1.0, 0.86, 0.58) if i % 2 == 0 else (0.96, 0.82, 1.0)
        flower(mb, ox, y, oz, h=10.0 + 3.0 * hsh(seed + i + 5, 4), col=col, seed=seed + 30 + i)


def build_cottage(mb, style):
    ruined = style == 'ruined'
    slate = style == 'slate'
    red = style == 'red'
    seed = 211 + (1 if ruined else (2 if slate else (3 if red else 4)))
    wall_tint = PLASTER_TINT if slate else PLASTER_WARM_TINT
    if ruined:
        wall_tint = mul_col(PLASTER_WARM_TINT, 0.88)
    roof_cell = 'slate' if slate else ('roof_red' if red else 'thatch')
    roof_col = SLATE_TINT if slate else (RED_ROOF_TINT if red else THATCH_TINT)
    shutter_col = (0.70, 0.86, 0.98) if slate else (0.72, 0.88, 0.70)
    door_col = (0.92, 0.87, 0.78) if not ruined else mul_col((0.92, 0.87, 0.78), 0.62)

    # Foundation plinth, worn rounded blocks and doorstep slabs on the apron.
    rbox(mb, 0, 7, 0, 310, 14, 226, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.65, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 17, 99, 80, 6, 24, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.25, 'seg': 2, 'noise': 0.3, 'seed': seed + 2})
    rbox(mb, 0, 21, 95, 62, 6, 18, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.25, 'seg': 1, 'noise': 0.3, 'seed': seed + 3})

    if not ruined:
        # Stone ground-floor band (slate/red cottages get a masonry base).
        if slate or red:
            rbox(mb, 0, 40, 0, 272, 34, 184, 'stone', STONE_TINT,
                 {'round': 0.22, 'seg': 2, 'noise': 0.4, 'seed': seed + 5, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
            rbox(mb, 0, 93, 0, 270, 72, 180, 'plaster', wall_tint,
                 {'round': 0.24, 'seg': 2, 'noise': 0.45, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        else:
            rbox(mb, 0, 90, 0, 270, 140, 180, 'plaster', wall_tint,
                 {'round': 0.24, 'seg': 2, 'noise': 0.5, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    else:
        # Ruined cottage: three wall sides remain, the right side crumbled low.
        rbox(mb, -132, 88, 0, 14, 130, 180, 'plaster', wall_tint,
             {'round': 0.3, 'seg': 1, 'noise': 0.7, 'seed': seed + 4, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, 0, 88, 84, 270, 130, 14, 'plaster', wall_tint,
             {'round': 0.3, 'seg': 1, 'noise': 0.7, 'seed': seed + 5, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, 0, 88, -84, 270, 130, 14, 'plaster', wall_tint,
             {'round': 0.3, 'seg': 1, 'noise': 0.7, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, 132, 55, 0, 14, 70, 180, 'plaster', mul_col(wall_tint, 0.94),
             {'round': 0.34, 'seg': 1, 'noise': 0.8, 'seed': seed + 7, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        # Broken plaster chunks and fallen masonry.
        rbox(mb, 134, 70, 20, 30, 26, 30, 'plaster', mul_col(wall_tint, 0.9),
             {'round': 0.5, 'seg': 1, 'noise': 0.6, 'seed': seed + 8, 'rx': 0.32, 'ry': 0.2, 'rz': 0.4})
        rbox(mb, 136, 16, -44, 80, 16, 90, 'plaster', mul_col(wall_tint, 0.85),
             {'round': 0.4, 'seg': 1, 'noise': 0.5, 'seed': seed + 9, 'rx': 0.2, 'ry': 0.42, 'rz': 0.1})
        rock_blob(mb, 142, 11, 24, 16, 10, 14, STONE_TINT, seed + 10)
        rock_blob(mb, 146, 8, 44, 12, 7, 10, STONE_TINT, seed + 11)
        rock_blob(mb, 140, 9, -22, 13, 8, 12, STONE_TINT, seed + 12)

    # Timber sill beam and eaves plate.
    rbox(mb, 0, 24, 0, 278, 14, 188, 'timber', TIMBER_DARK_TINT,
         {'round': 0.3, 'seg': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 13})
    rbox(mb, 0, 158, 0, 282, 12, 190, 'timber', TIMBER_DARK_TINT,
         {'round': 0.3, 'seg': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 14})

    # Rounded corner posts (front and back corners) with turned knobs.
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            pole(mb, (sx * 132, 22, sz * 88), (sx * 132, 162, sz * 88), 8.6, 7.8, 'timber', TIMBER_DARK_TINT,
                 {'sides': 8, 'rings': 3, 'bulge': 1.2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 16 + int(sx * 2 + sz)})
            ball(mb, sx * 132, 162, sz * 88, 7.6, 7.6, 7.6, 'timber', TIMBER_LIGHT_TINT, {'sides': 8, 'rings': 4})
    # Slanted front braces framing the door.
    for side in (-1.0, 1.0):
        pole(mb, (side * 36, 148, 91.0), (side * 60, 66, 91.0), 4.4, 4.4, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 26 + int(side)})
    # Side wall timber studs.
    for side in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            pole(mb, (side * 136.6, 26, sz * 46), (side * 136.6, 156, sz * 46), 4.6, 4.0, 'timber', TIMBER_DARK_TINT,
                 {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 30 + int(side + sz)})
        pole(mb, (side * 136.6, 40, 0), (side * 136.6, 152, 0), 4.0, 3.6, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 34 + int(side)})

    # Door (oak leaf, iron straps, golden ring handle, jambs, lintel and step).
    door_at(mb, 0, 76, 90, 52, 96, 0.0, door_col=door_col, frame_col=TIMBER_DARK_TINT, seed=seed + 37, ruined=ruined)

    # Windows: front pair with shutters, side windows and (ruined) one surviving.
    if not ruined:
        for side in (-1.0, 1.0):
            window_at(mb, side * 88, 98, 90, 44, 46, 0.0, 'glass', (1.0, 0.9, 0.62),
                      TIMBER_DARK_TINT, shutter_col=shutter_col, shutters=True, seed=seed + 41 + int(side))
            window_at(mb, side * 135, 96, 0, 44, 44, side * math.pi * 0.5, 'glass', (1.0, 0.9, 0.62),
                      TIMBER_DARK_TINT, seed=seed + 45 + int(side), sill=True)
    else:
        window_at(mb, 88, 98, 90, 44, 46, 0.0, 'glass', (0.72, 0.74, 0.68), TIMBER_DARK_TINT, seed=seed + 41, sill=True)
        window_at(mb, -135, 96, 0, 44, 44, -math.pi * 0.5, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT, seed=seed + 45, sill=True)

    # Pitched roof, ridge cap, gables, bargeboards and chimney.
    if not ruined:
        add_roof(mb, 0, 272, 160, 104, 162, 155, roof_cell, roof_col, courses=4, lift=1.7, thick=3.2,
                 seed=seed + 51, gable_cell='plaster', gable_col=wall_tint, gable_thk=9.0)
        chimney(mb, 0, -58, 200, 322, 34, 34, seed=seed + 71)
    else:
        # The right bay still carries a patch of thatch on the front slope.
        roof_side(mb, 61.5, 272, 160, 104, 91.5, 1.0, 'thatch', roof_col, courses=3, lift=1.6, thick=3.0,
                  seed=seed + 53)
        # Partial surviving patch on the back slope over the right bay.
        roof_side(mb, 110.0, 272, 160, 104, 54.0, -1.0, 'thatch', roof_col, courses=2, lift=1.6, thick=2.6,
                  seed=seed + 55, lip=False)
        # Gable wall at the surviving roof end.
        gable(mb, 150, 158.5, 270.5, 101, 8, 'plaster', mul_col(wall_tint, 0.92), seed=seed + 57)
        # Exposed roof rafters and ridge beam over the open left bay.
        for r in range(4):
            rx = -30 - r * 34
            pole(mb, (rx, 270, 0), (rx, 168, 104), 3.8, 3.2, 'timber', TIMBER_DARK_TINT,
                 {'sides': 6, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 61 + r})
            pole(mb, (rx, 270, 0), (rx, 168, -104), 3.8, 3.2, 'timber', TIMBER_DARK_TINT,
                 {'sides': 6, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 63 + r})
        pole(mb, (-30, 270, 0), (-148, 270, 0), 5.2, 4.6, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 67})
        ball(mb, -148, 270, 0, 5.4, 5.4, 5.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 8, 'rings': 4})

    # Moss, ivy, tufts and flowers.
    if not ruined:
        moss_patch(mb, -120, 14, 96, 22, 12, seed=seed + 80, n=4)
        moss_patch(mb, 120, 14, -98, 20, 10, seed=seed + 81, n=3)
        ivy_patch(mb, [(-140, 30, 90), (-138, 70, 91), (-136, 120, 90)], seed=seed + 82, r=4.0)
        ivy_patch(mb, [(138, 60, -70), (137, 110, -80)], seed=seed + 83, r=3.6)
    _base_dressing(mb, 145, 100, seed + 90, tufts=2, flowers=2, y=14.0)
    _base_dressing(mb, 145, -98, seed + 96, tufts=1, flowers=1, y=14.0)


def build_tavern(mb, variant):
    fish = variant == 'fish'
    seed = 331 if fish else 333
    wall_tint = PLASTER_TINT if fish else PLASTER_WARM_TINT
    roof_cell = 'slate'
    roof_col = TEAL_ROOF_TINT if fish else RED_ROOF_TINT
    shutter_col = (0.68, 0.86, 0.98) if fish else (0.72, 0.88, 0.70)
    accent = (0.8, 0.95, 1.0) if fish else (0.98, 0.86, 0.55)

    # Foundation plinth, second band and doorstep slabs.
    rbox(mb, 0, 8, 0, 320, 16, 248, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.65, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 13, 0, 296, 12, 232, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    rbox(mb, 0, 20, 108, 88, 6, 20, 'stone_pale', STONE_PALE_TINT, {'round': 0.25, 'seg': 2, 'seed': seed + 3})
    rbox(mb, 0, 24, 103, 70, 6, 15, 'stone_pale', STONE_PALE_TINT, {'round': 0.25, 'seg': 1, 'seed': seed + 4})

    # Stone ground-floor band, plaster ground floor, timber sill and jetty ledge.
    rbox(mb, 0, 37, 0, 296, 46, 212, 'stone', STONE_TINT,
         {'round': 0.25, 'seg': 2, 'noise': 0.5, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    rbox(mb, 0, 103, 0, 288, 90, 208, 'plaster', wall_tint,
         {'round': 0.24, 'seg': 2, 'noise': 0.45, 'seed': seed + 7, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 149, 0, 296, 12, 214, 'timber', TIMBER_DARK_TINT,
         {'round': 0.3, 'seg': 2, 'seed': seed + 8, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 157, 0, 302, 10, 220, 'timber', TIMBER_LIGHT_TINT,
         {'round': 0.3, 'seg': 2, 'seed': seed + 9, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 207, 0, 276, 96, 198, 'plaster', wall_tint,
         {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': seed + 10, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 257, 0, 282, 12, 202, 'timber', TIMBER_DARK_TINT,
         {'round': 0.3, 'seg': 2, 'seed': seed + 11, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})

    # Rounded timber corner posts (ground and upper storeys, front and back).
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            pole(mb, (sx * 138, 20, sz * 100), (sx * 138, 160, sz * 100), 8.0, 7.4, 'timber', TIMBER_DARK_TINT,
                 {'sides': 8, 'rings': 3, 'bulge': 1.2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 15 + int(sx + sz)})
            pole(mb, (sx * 130, 158, sz * 100), (sx * 130, 256, sz * 100), 7.4, 6.6, 'timber', TIMBER_DARK_TINT,
                 {'sides': 8, 'rings': 3, 'bulge': 1.0, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 17 + int(sx + sz)})
            ball(mb, sx * 130, 256, sz * 100, 6.4, 6.4, 6.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 8, 'rings': 4})
    # Half-timbered front studs and braces on the upper storey.
    for sx in (-96.0, -38.0, 0.0, 38.0, 96.0):
        pole(mb, (sx, 162, 100.4), (sx, 254, 100.4), 4.6, 4.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 25 + int(sx)})
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 38, 162, 100.4), (sx * 86, 252, 100.4), 4.4, 4.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 27 + int(sx)})
    # Side-wall studs and rails.
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            pole(mb, (sx * 143.0, 28, sz * 48), (sx * 143.0, 152, sz * 48), 4.4, 4.0, 'timber', TIMBER_DARK_TINT,
                 {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 31 + int(sx + sz)})
        pole(mb, (sx * 137.0, 160, 0), (sx * 137.0, 254, 0), 4.4, 4.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 35 + int(sx)})

    # Pitched roof, ridge cap, gables and bargeboards.
    add_roof(mb, 0, 392, 262, 124, 164, 161, roof_cell, roof_col, courses=4, lift=1.8, thick=3.4,
             seed=seed + 37, gable_cell='plaster', gable_col=wall_tint, gable_thk=10.0)
    # Gable attic windows.
    for side in (-1.0, 1.0):
        window_at(mb, side * 163.5, 300, 0, 30, 32, side * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68),
                  TIMBER_DARK_TINT, seed=seed + 83 + int(side), sill=True)
    # Stone chimney on the front roof slope with pale cap and finial.
    chimney(mb, 96, 46, 318, 398, 36, 36, seed=seed + 71)

    # Oak front door and windows.
    door_at(mb, 0, 67, 104, 56, 96, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 39)
    for side in (-1.0, 1.0):
        window_at(mb, side * 88, 94, 104, 46, 48, 0.0, 'glass', (1.0, 0.9, 0.62),
                  TIMBER_DARK_TINT, shutter_col=shutter_col, shutters=True, seed=seed + 41 + int(side))
        window_at(mb, side * 84, 208, 99, 44, 38, 0.0, 'glass', (1.0, 0.92, 0.68),
                  TIMBER_DARK_TINT, seed=seed + 45 + int(side))
        window_at(mb, side * 144, 94, 0, 44, 46, side * math.pi * 0.5, 'glass', (1.0, 0.9, 0.62),
                  TIMBER_DARK_TINT, seed=seed + 51 + int(side))
        window_at(mb, side * 138, 208, 0, 38, 36, side * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68),
                  TIMBER_DARK_TINT, seed=seed + 53 + int(side))

    # Hanging tavern sign: iron bracket, chain and painted board.
    pole(mb, (-66, 150, 104.5), (-66, 163, 118), 3.4, 2.6, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 101})
    ball(mb, -66, 163, 118, 4.0, 4.0, 4.0, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    pole(mb, (-66, 161, 116), (-66, 155, 116), 1.6, 1.5, 'iron', mul_col(IRON_TINT, 0.55),
         {'sides': 5, 'rings': 1, 'seed': seed + 102})
    rbox(mb, -66, 140, 116, 32, 26, 3.6, 'plaster', mul_col(wall_tint, 0.95),
         {'round': 0.3, 'seg': 1, 'seed': seed + 103, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    rbox(mb, -66, 153, 116, 35, 4.4, 4.6, 'timber', TIMBER_DARK_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 104})
    rbox(mb, -66, 127, 116, 35, 4.4, 4.6, 'timber', TIMBER_DARK_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 105})
    if fish:
        ball(mb, -70, 140, 118.4, 8.0, 5.2, 2.2, 'cloth', accent, {'sides': 8, 'rings': 4})
        ball(mb, -79, 140, 118.4, 4.4, 4.0, 1.8, 'cloth', accent, {'sides': 6, 'rings': 3})
        ball(mb, -69, 141.2, 119.6, 1.3, 1.3, 1.3, 'iron', mul_col(IRON_TINT, 0.25), {'sides': 5, 'rings': 3})
    else:
        # saw emblem: golden blade + handle
        rbox(mb, -65, 141, 118.4, 22, 5.4, 2.0, 'gold', GOLD_TINT, {'round': 0.4, 'seg': 1, 'rz': 0.5, 'seed': seed + 106})
        rbox(mb, -74, 137, 118.4, 10, 12, 2.2, 'timber', TIMBER_DARK_TINT, {'round': 0.4, 'seg': 1, 'rz': 0.5, 'seed': seed + 107})

    # Ivy, moss, tufts and flowers.
    moss_patch(mb, -130, 16, 112, 22, 10, seed=seed + 80, n=4)
    moss_patch(mb, 130, 16, -112, 20, 10, seed=seed + 81, n=3)
    ivy_patch(mb, [(-146, 30, 104), (-144, 80, 104), (-140, 140, 104)], seed=seed + 82, r=4.0)
    ivy_patch(mb, [(146, 60, -86), (144, 130, -80)], seed=seed + 83, r=3.6)
    _base_dressing(mb, 150, 114, seed + 90, tufts=2, flowers=2, y=16.0)
    _base_dressing(mb, 150, -112, seed + 96, tufts=1, flowers=1, y=16.0)


def build_smithy(mb):
    seed = 341
    stone_tint = STONE_TINT
    stone_dark = mul_col(STONE_DARK_TINT, 0.9)
    slate_col = SLATE_TINT

    # Foundation plinth (symmetric depth 274 so merging keeps the fire anchor
    # at local (-82, 88)) and worn stone step.
    rbox(mb, 0, 7, 0, 290, 14, 274, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.65, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 15, 0, 270, 10, 240, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    rbox(mb, 62, 16, 118, 88, 6, 28, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.25, 'seg': 1, 'seed': seed + 3})

    # Stone forge hall at the back (z -125..45) with base course.
    rbox(mb, 0, 90, -40, 270, 150, 170, 'stone', stone_tint,
         {'round': 0.3, 'seg': 2, 'noise': 0.55, 'seed': seed + 5, 'uv_rect': (0.0, 1.0, 0.0, 0.94)})
    rbox(mb, 0, 40, -40, 274, 44, 174, 'stone', stone_dark,
         {'round': 0.32, 'seg': 2, 'noise': 0.5, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 0.76)})
    # Rounded corner piers framing the open front bay.
    for side in (-1.0, 1.0):
        rbox(mb, side * 128, 98, 114, 36, 166, 36, 'stone_pale', STONE_PALE_TINT,
             {'round': 0.4, 'seg': 2, 'noise': 0.4, 'seed': seed + 9 + int(side), 'uv_rect': (0.0, 1.0, 0.0, 0.96)})
        rbox(mb, side * 128, 178, 114, 40, 12, 40, 'stone_pale', mul_col(STONE_PALE_TINT, 1.0),
             {'round': 0.35, 'seg': 2, 'noise': 0.3, 'seed': seed + 11 + int(side), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        ball(mb, side * 128, 186, 114, 6.5, 6.5, 6.5, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # Timber front lintel, centre post and lintel beam.
    rbox(mb, 0, 170, 118, 290, 16, 24, 'timber', TIMBER_DARK_TINT,
         {'round': 0.35, 'seg': 2, 'seed': seed + 15, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    pole(mb, (8, 16, 118), (8, 168, 118), 8.4, 7.2, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 3, 'bulge': 1.2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 17})
    ball(mb, 8, 170, 118, 7.0, 7.0, 7.0, 'timber', TIMBER_LIGHT_TINT, {'sides': 8, 'rings': 4})
    pole(mb, (-96, 160, 118), (-96, 90, 118), 5.0, 5.0, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 19})

    # Brick courses on the forge-hall front wall (z = 45): two brick bands.
    rbox(mb, -88, 38, 45.6, 84, 30, 4.4, 'brick', (1.0, 0.9, 0.82),
         {'round': 0.2, 'seg': 1, 'seed': seed + 21, 'uv_rect': (0.0, 1.0, 0.0, 0.52)})
    rbox(mb, 88, 38, 45.6, 84, 30, 4.4, 'brick', (1.0, 0.9, 0.82),
         {'round': 0.2, 'seg': 1, 'seed': seed + 22, 'uv_rect': (0.0, 1.0, 0.0, 0.52)})

    # Forge hearth in the front-left bay: stone base, iron rim, glowing coal bed
    # and embers, with a chimney breast rising to the tall stack.
    rbox(mb, -82, 24, 86, 88, 34, 68, 'stone', mul_col(STONE_DARK_TINT, 0.92),
         {'round': 0.35, 'seg': 2, 'noise': 0.5, 'seed': seed + 24, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, -82, 42, 86, 76, 8, 56, 'iron', mul_col(IRON_TINT, 0.5),
         {'round': 0.35, 'seg': 2, 'seed': seed + 25, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, -82, 46.6, 86, 64, 7, 46, 'glass', (1.0, 0.62, 0.28),
         {'round': 0.4, 'seg': 1, 'seed': seed + 26, 'col_top': (1.0, 0.8, 0.35)})
    rbox(mb, -82, 50.4, 86, 40, 4, 28, 'glass', (1.0, 0.82, 0.4),
         {'round': 0.4, 'seg': 1, 'seed': seed + 27, 'col_top': (1.0, 0.95, 0.62)})
    for k, (ex, ey, ez, er) in enumerate(((-60, 56, 76, 5.2), (-96, 56, 82, 5.2), (-70, 56, 92, 4.6), (-114, 55, 100, 3.6), (-48, 55, 100, 3.6))):
        ball(mb, ex, ey, ez, er, er * 0.7, er, 'glass', (1.0, 0.72, 0.3), {'sides': 6, 'rings': 3})
    chimney(mb, -82, 46, 60, 366, 62, 62, seed=seed + 33)

    # Anvil on a stone pedestal in the open working bay (front-right).
    rbox(mb, 86, 20, 62, 48, 36, 48, 'stone', STONE_TINT,
         {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 41, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, 86, 45, 62, 40, 9, 24, 'iron', mul_col(IRON_TINT, 0.55), {'round': 0.3, 'seg': 1, 'seed': seed + 42})
    rbox(mb, 86, 53, 62, 62, 15, 28, 'iron', mul_col(IRON_TINT, 0.62),
         {'round': 0.36, 'seg': 2, 'seed': seed + 43, 'col_top': mul_col(IRON_TINT, 0.85)})
    rbox(mb, 118, 53, 62, 26, 10, 14, 'iron', mul_col(IRON_TINT, 0.55),
         {'round': 0.35, 'seg': 1, 'rz': -0.22, 'seed': seed + 44})
    rbox(mb, 86, 62, 62, 72, 6, 24, 'iron', mul_col(IRON_TINT, 0.9),
         {'round': 0.3, 'seg': 2, 'seed': seed + 45, 'col_top': mul_col(IRON_TINT, 1.1)})
    rbox(mb, 86, 66, 62, 44, 4, 11, 'glass', (1.0, 0.72, 0.36), {'round': 0.4, 'seg': 1, 'seed': seed + 46, 'col_top': (1.0, 0.9, 0.6)})
    rbox(mb, 86, 68.4, 62, 30, 4, 8, 'glass', (1.0, 0.86, 0.44), {'round': 0.4, 'seg': 1, 'seed': seed + 47, 'col_top': (1.0, 0.97, 0.7)})
    # Hammer and tongs rack on the right pier front.
    pole(mb, (134, 98, 133.4), (144, 134, 133.4), 3.6, 3.2, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 49})
    rbox(mb, 151, 132, 134, 24, 12, 12, 'iron', mul_col(IRON_TINT, 0.6), {'round': 0.3, 'seg': 1, 'rz': 0.42, 'seed': seed + 50})
    for hx in (126, 119):
        pole(mb, (hx, 96, 135), (hx - 5, 132, 135), 2.8, 2.6, 'iron', mul_col(IRON_TINT, 0.45),
             {'sides': 5, 'rings': 1, 'seed': seed + 51 + hx})
    # Emblem plaque on the left pier: golden hammer crest.
    rbox(mb, -128, 132, 134, 60, 38, 4.6, 'timber', TIMBER_LIGHT_TINT,
         {'round': 0.3, 'seg': 1, 'seed': seed + 53, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, -128, 136, 137, 24, 12, 3, 'gold', GOLD_TINT, {'round': 0.35, 'seg': 1, 'seed': seed + 54})
    rbox(mb, -128, 124, 137, 6, 24, 3, 'gold', GOLD_TINT, {'round': 0.35, 'seg': 1, 'seed': seed + 55})
    rbox(mb, -128, 154, 135.6, 64, 5, 4, 'timber', TIMBER_DARK_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 56})
    rbox(mb, -128, 110, 135.6, 64, 5, 4, 'timber', TIMBER_DARK_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 57})

    # Pitched slate roof, ridge cap, stone gables, bargeboards and attic windows.
    add_roof(mb, 0, 300, 190, 130, 156, 152, 'slate', slate_col, courses=4, lift=1.7, thick=3.2,
             seed=seed + 61, gable_cell='stone', gable_col=stone_tint, gable_thk=10.0)
    for side in (-1.0, 1.0):
        window_at(mb, side * 160, 240, 0, 24, 24, side * math.pi * 0.5, 'glass', (1.0, 0.9, 0.62),
                  TIMBER_DARK_TINT, seed=seed + 75 + int(side))
    # Side windows of the forge hall and a back window.
    for side in (-1.0, 1.0):
        window_at(mb, side * 135, 96, -58, 38, 40, side * math.pi * 0.5, 'glass', (1.0, 0.9, 0.62),
                  TIMBER_DARK_TINT, seed=seed + 81 + int(side))
    window_at(mb, 0, 96, -125, 44, 36, math.pi, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT, seed=seed + 83)

    # Moss, ivy, tufts and flowers around the forge doorstep and piers.
    moss_patch(mb, -130, 18, 100, 20, 10, seed=seed + 91, n=4)
    moss_patch(mb, 60, 18, 116, 16, 8, seed=seed + 92, n=3)
    ivy_patch(mb, [(-128, 182, 132), (-128, 130, 132), (-126, 80, 130)], seed=seed + 94, r=3.8)
    _base_dressing(mb, 140, 112, seed + 95, tufts=2, flowers=2, y=14.0)
    _base_dressing(mb, 138, -130, seed + 101, tufts=1, flowers=1, y=10.0)
    _base_dressing(mb, -140, 118, seed + 105, tufts=1, flowers=1, y=14.0)


def build_guardhouse(mb):
    seed = 351
    stone_tint = STONE_TINT
    stone_dark = mul_col(STONE_DARK_TINT, 0.92)

    # Foundation plinth, base band and doorstep slabs.
    rbox(mb, 0, 7, 0, 300, 14, 236, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.6, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 14, 0, 284, 10, 220, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    rbox(mb, 0, 17, 108, 88, 6, 20, 'stone_pale', STONE_PALE_TINT, {'round': 0.25, 'seg': 2, 'seed': seed + 3})
    rbox(mb, 0, 21, 100, 68, 6, 16, 'stone_pale', STONE_PALE_TINT, {'round': 0.25, 'seg': 1, 'seed': seed + 4})

    # Coursed masonry keep with base course, corner quoins, parapet and roof deck.
    rbox(mb, 0, 38, 0, 276, 44, 212, 'stone', stone_dark,
         {'round': 0.32, 'seg': 2, 'noise': 0.5, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 94, 0, 268, 124, 204, 'stone', stone_tint,
         {'round': 0.28, 'seg': 2, 'noise': 0.45, 'seed': seed + 7, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 131, 112, sz * 99, 24, 108, 24, 'stone_pale', STONE_PALE_TINT,
                 {'round': 0.4, 'seg': 2, 'noise': 0.35, 'seed': seed + 9 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
            ball(mb, sx * 131, 168, sz * 99, 8.0, 8.0, 8.0, 'stone_pale', STONE_PALE_TINT, {'sides': 8, 'rings': 4})
    rbox(mb, 0, 172, 0, 284, 22, 220, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.3, 'seg': 2, 'noise': 0.35, 'seed': seed + 15, 'uv_rect': (0.0, 1.0, 0.0, 0.56)})
    rbox(mb, 0, 186, 0, 250, 8, 186, 'stone', stone_dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.4, 'seed': seed + 16, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    # Crenellated merlons along the front and back parapets and the sides.
    for mx in (-104.0, -52.0, 0.0, 52.0, 104.0):
        for sz in (-1.0, 1.0):
            rbox(mb, mx, 198, sz * 104, 32, 28, 24, 'stone', stone_tint,
                 {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 20 + int(mx) + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
            rbox(mb, mx, 213.5, sz * 104, 36, 5.4, 27.5, 'stone_pale', STONE_PALE_TINT,
                 {'round': 0.3, 'seg': 1, 'seed': seed + 24 + int(mx)})
    for sz in (-64.0, 0.0, 64.0):
        for sx in (-1.0, 1.0):
            rbox(mb, sx * 123, 198, sz, 24, 28, 32, 'stone', stone_tint,
                 {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 28 + int(sz) + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
            rbox(mb, sx * 123, 213.5, sz, 27, 5.4, 36, 'stone_pale', STONE_PALE_TINT,
                 {'round': 0.3, 'seg': 1, 'seed': seed + 32 + int(sz)})

    # Round corner turret with bands, cone roof, finial pole and gold pennant.
    tx, tz = 104.0, 66.0
    lathe(mb, tx, tz, [(12, 26.0, 0.9), (26, 24.2, 1.0), (60, 23.4, 0.97), (92, 22.4, 1.0), (120, 21.4, 0.97),
                       (148, 20.6, 1.0), (152, 20.0, 0.92), (156, 22.4, 0.96), (166, 21.6, 1.0), (174, 19.8, 0.95),
                       (180, 18.6, 0.92)], 14, 'stone', stone_tint, {'uv_rect': (0.0, 1.0, 0.0, 0.72)})
    ring(mb, tx, 158, tz, 22.2, 2.6, axis=(0, 1, 0), cell='stone_pale', col=STONE_PALE_TINT, opts={'segs': 14, 'tubes': 5})
    ring(mb, tx, 172, tz, 21.2, 2.4, axis=(0, 1, 0), cell='stone_pale', col=STONE_PALE_TINT, opts={'segs': 14, 'tubes': 5})
    cone_roof(mb, tx, tz, 180, 64, 22.6, 1.8, 'slate', SLATE_TINT, bands=4, segs=16, seed=seed + 40)
    pole(mb, (tx, 247, tz), (tx, 314, tz), 3.8, 1.5, 'iron', mul_col(IRON_TINT, 0.62),
         {'sides': 6, 'rings': 2, 'seed': seed + 44})
    ball(mb, tx, 317, tz, 5.6, 5.6, 5.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pennant(mb, tx + 1.0, 315, tz, 36.0, 22.0, (0.98, 0.9, 0.62), seed=seed + 46)
    # Arrow slit window on the turret front.
    rbox(mb, tx, 132, tz + 22.0, 10.0, 38.0, 3.6, 'glass', (0.85, 0.8, 0.55),
         {'round': 0.3, 'seg': 1, 'seed': seed + 48})
    rbox(mb, tx, 132, tz + 22.6, 14.0, 5.4, 4.2, 'stone_pale', STONE_PALE_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 49})

    # Front door with stone jambs, lintel, shield plaque and door lanterns.
    door_at(mb, 0, 64, 102, 56, 92, 0.0, door_col=(0.88, 0.82, 0.7), frame_col=TIMBER_DARK_TINT, seed=seed + 50)
    shield_plaque(mb, 0, 148, 103.5, 0.0, w=44.0, h=34.0, seed=seed + 53)
    for side in (-1.0, 1.0):
        pole(mb, (side * 60, 132, 102.5), (side * 60, 142, 111), 3.2, 2.6, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 55 + int(side)})
        lantern_at(mb, side * 60, 130, 111, scale=0.82, seed=seed + 57 + int(side))
        ball(mb, side * 60, 142, 111, 3.2, 3.2, 3.2, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})

    # Warm windows: front pair, side windows and back window.
    for side in (-1.0, 1.0):
        window_at(mb, side * 84, 126, 102, 42, 38, 0.0, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT,
                  seed=seed + 61 + int(side), arch=False)
        window_at(mb, side * 134, 96, -30, 36, 40, side * math.pi * 0.5, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT,
                  seed=seed + 65 + int(side))
    window_at(mb, 0, 96, -102, 44, 36, math.pi, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT, seed=seed + 69)

    # Moss, ivy, tufts and flowers.
    moss_patch(mb, -120, 16, 104, 22, 10, seed=seed + 80, n=4)
    moss_patch(mb, 130, 186, 80, 18, 8, seed=seed + 81, n=3)
    ivy_patch(mb, [(-134, 30, 102), (-136, 90, 104), (-133, 150, 102)], seed=seed + 82, r=4.0)
    ivy_patch(mb, [(-134, 40, -98), (-133, 110, -98)], seed=seed + 83, r=3.6)
    _base_dressing(mb, 140, 110, seed + 90, tufts=2, flowers=2, y=14.0)
    _base_dressing(mb, 140, -110, seed + 96, tufts=1, flowers=1, y=14.0)


def build_chapel(mb):
    seed = 371
    stone_tint = STONE_TINT
    stone_dark = mul_col(STONE_DARK_TINT, 0.92)

    # Foundation plinth, base band and doorstep slabs.
    rbox(mb, 0, 7, 0, 292, 14, 272, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.6, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 15, 0, 280, 10, 254, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    rbox(mb, 0, 19, 122, 88, 8, 24, 'stone_pale', STONE_PALE_TINT, {'round': 0.25, 'seg': 2, 'seed': seed + 3})
    rbox(mb, 0, 23, 114, 68, 8, 20, 'stone_pale', STONE_PALE_TINT, {'round': 0.25, 'seg': 1, 'seed': seed + 4})

    # Nave: stone base course, plaster walls and buttresses.
    rbox(mb, 0, 39, 0, 258, 42, 244, 'stone', stone_dark,
         {'round': 0.3, 'seg': 2, 'noise': 0.5, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, 0, 98, 0, 250, 140, 236, 'plaster', PLASTER_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': seed + 7, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 120, 90, sz * 110, 26, 168, 30, 'stone', stone_tint,
                 {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 9 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
            rbox(mb, sx * 120, 176, sz * 110, 30, 12, 34, 'stone_pale', STONE_PALE_TINT,
                 {'round': 0.3, 'seg': 1, 'seed': seed + 12 + int(sx * 3 + sz)})

    # Tall arched front door with heavy stone jambs and lintel.
    door_at(mb, 0, 64, 118, 56, 98, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 15)
    for side in (-1.0, 1.0):
        pole(mb, (side * 38, 14, 120), (side * 38, 120, 120), 7.0, 6.2, 'stone_pale', STONE_PALE_TINT,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 17 + int(side)})
        ball(mb, side * 38, 122, 120, 7.6, 7.6, 7.6, 'stone_pale', STONE_PALE_TINT, {'sides': 8, 'rings': 4})
        # Stained glass windows flanking the door (blue left, amber right).
        gcell = 'glass_blue' if side < 0 else 'glass'
        gcol = (0.9, 0.98, 1.0) if side < 0 else (1.0, 0.94, 0.72)
        window_at(mb, side * 66, 94, 118, 34, 68, 0.0, gcell, gcol, TIMBER_DARK_TINT, seed=seed + 21 + int(side), arch=True)

    # Rose window over the door: stone ring, leaded fan segments, golden boss.
    ring(mb, 0, 164, 119.0, 21.0, 3.6, axis=(0, 0, 1), cell='stone_pale', col=STONE_PALE_TINT, opts={'segs': 14, 'tubes': 5})
    disc(mb, 0, 164, 118.8, 18.2, 'glass_blue', (0.9, 0.98, 1.0), 12, normal=(0, 0, 1))
    for k in range(8):
        ang = TAU * k / 8
        px = math.cos(ang) * 11.0
        py = 164 + math.sin(ang) * 11.0
        ball(mb, px, py, 119.6, 3.4, 3.4, 1.8, 'glass', (1.0, 0.84, 0.5), {'sides': 6, 'rings': 3})
    ball(mb, 0, 164, 120.2, 4.6, 4.6, 2.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})

    # Stained side windows (blue on the left, amber on the right).
    for side in (-1.0, 1.0):
        gcell = 'glass_blue' if side < 0 else 'glass'
        gcol = (0.9, 0.98, 1.0) if side < 0 else (1.0, 0.94, 0.72)
        window_at(mb, side * 125, 96, 0, 30, 68, side * math.pi * 0.5, gcell, gcol, TIMBER_DARK_TINT,
                  seed=seed + 31 + int(side), arch=True)
        window_at(mb, side * 125, 96, -62, 26, 58, side * math.pi * 0.5, gcell, gcol, TIMBER_DARK_TINT,
                  seed=seed + 35 + int(side), arch=True)
    window_at(mb, 0, 100, -118, 44, 56, math.pi, 'glass', (1.0, 0.94, 0.72), TIMBER_DARK_TINT, seed=seed + 39, arch=True)

    # Pitched roof, ridge cap, stone gables, bargeboards and attic windows.
    add_roof(mb, 0, 380, 174, 136, 156, 152, 'slate', SLATE_TINT, courses=4, lift=2.2, thick=3.6,
             seed=seed + 61, gable_cell='stone', gable_col=stone_tint, gable_thk=10.0)
    for side in (-1.0, 1.0):
        window_at(mb, side * 160, 300, 0, 28, 30, side * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68),
                  TIMBER_DARK_TINT, seed=seed + 75 + int(side), arch=True)

    # Bell-cote over the front roof with golden bell, spire, pole and sun finial.
    rbox(mb, 0, 402, 0, 48, 80, 46, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.32, 'seg': 2, 'noise': 0.4, 'seed': seed + 81, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    rbox(mb, 0, 448, 0, 54, 12, 52, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.3, 'seg': 2, 'seed': seed + 82})
    rbox(mb, 0, 462, 0, 50, 8, 48, 'stone', stone_tint, {'round': 0.3, 'seg': 1, 'seed': seed + 83})
    rbox(mb, 0, 432, 21.8, 28, 26, 2.4, 'glass', (0.35, 0.32, 0.26), {'round': 0.3, 'seg': 1, 'seed': seed + 84})
    rbox(mb, 0, 432, -21.8, 28, 26, 2.4, 'glass', (0.35, 0.32, 0.26), {'round': 0.3, 'seg': 1, 'seed': seed + 85})
    ball(mb, 0, 428, 22.6, 8.0, 11.0, 4.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pole(mb, (0, 440, 22.8), (0, 446, 22.8), 1.4, 1.4, 'iron', mul_col(IRON_TINT, 0.5), {'sides': 5, 'rings': 1})
    cone_roof(mb, 0, 0, 466, 76, 33.0, 2.0, 'slate', SLATE_TINT, bands=4, segs=16, seed=seed + 86)
    pole(mb, (0, 544, 0), (0, 566, 0), 2.4, 1.8, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 5, 'rings': 1, 'seed': seed + 87})
    ball(mb, 0, 558, 0, 6.6, 6.6, 6.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # Golden sun disc with rays.
    disc(mb, 0, 566, 0, 12.0, 'gold', GOLD_TINT, 12, normal=(0, 0, 1))
    disc(mb, 0, 566, 0.6, 12.0, 'gold', GOLD_TINT, 12, normal=(0, 0, -1))
    for k in range(8):
        ang = TAU * k / 8
        pole(mb, (math.cos(ang) * 12.0, 566 + math.sin(ang) * 12.0, 0), (math.cos(ang) * 21.0, 566 + math.sin(ang) * 21.0, 0),
             1.8, 0.8, 'gold', GOLD_TINT, {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 90 + k})

    # Moss, ivy, tufts and flowers.
    moss_patch(mb, -112, 17, 112, 20, 10, seed=seed + 91, n=4)
    moss_patch(mb, 112, 17, -112, 20, 10, seed=seed + 92, n=3)
    ivy_patch(mb, [(-128, 40, 116), (-127, 100, 120), (-125, 150, 118)], seed=seed + 93, r=4.0)
    ivy_patch(mb, [(126, 30, -110), (126, 80, -114)], seed=seed + 94, r=3.6)
    _base_dressing(mb, 136, 116, seed + 95, tufts=2, flowers=3, y=14.0)
    _base_dressing(mb, 136, -116, seed + 101, tufts=1, flowers=2, y=14.0)


def build_stall(mb, variant):
    seed = 371
    colA = (0.42, 0.8, 0.42) if variant == 'produce' else ((0.38, 0.72, 0.9) if variant == 'fish' else ((0.88, 0.36, 0.3) if variant == 'cloth' else (0.95, 0.76, 0.42)))
    colB = (0.96, 0.92, 0.8)
    emblem_col = (0.55, 0.9, 0.5) if variant == 'produce' else ((0.75, 0.95, 1.0) if variant == 'fish' else ((0.98, 0.82, 0.45) if variant == 'cloth' else (0.95, 0.72, 0.35)))

    # Stone footing slab.
    rbox(mb, 0, 4, 0, 106, 8, 92, 'stone', STONE_DARK_TINT,
         {'round': 0.26, 'seg': 2, 'noise': 0.4, 'seed': seed + 1, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 10, 0, 98, 4, 84, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.26, 'seg': 1, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})

    # Timber corner posts (taller front posts carry the awning) with rounded finials.
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 48, 4, 38), (sx * 48, 122, 38), 6.4, 5.2, 'timber', TIMBER_DARK_TINT,
             {'sides': 8, 'rings': 3, 'bulge': 1.0, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 3 + int(sx)})
        ball(mb, sx * 48, 125, 38, 4.4, 4.4, 4.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
        pole(mb, (sx * 48, 4, -38), (sx * 48, 104, -38), 5.6, 4.6, 'timber', TIMBER_DARK_TINT,
             {'sides': 8, 'rings': 2, 'bulge': 0.8, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 7 + int(sx)})
        ball(mb, sx * 48, 106.4, -38, 3.8, 3.8, 3.8, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
        pole(mb, (sx * 44, 56, -36), (sx * 46, 104, -8), 3.6, 2.8, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 11 + int(sx)})

    # Counter: front panel, top boards and turned legs.
    rbox(mb, 0, 26, 36, 102, 38, 8, 'timber', TIMBER_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'seed': seed + 15, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 46.5, 20, 106, 7, 34, 'timber', TIMBER_LIGHT_TINT,
         {'round': 0.3, 'seg': 2, 'seed': seed + 16, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 41, 20, 104, 6, 34, 'timber', TIMBER_DARK_TINT,
         {'round': 0.28, 'seg': 1, 'seed': seed + 17, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 46, 4, 20), (sx * 46, 43, 20), 4.6, 3.8, 'timber', TIMBER_DARK_TINT,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 19 + int(sx)})
        pole(mb, (sx * 44, 4, 39), (sx * 39, 26, 45), 3.8, 3.2, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 21 + int(sx)})
    # Back trestle shelf with angled brackets.
    rbox(mb, 0, 86, -34, 100, 8, 22, 'timber', TIMBER_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'seed': seed + 24, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 47, 76, -40), (sx * 47, 88, -30), 3.6, 3.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 25 + int(sx)})

    # Striped cloth awning sloping down toward the back, with a scalloped valance.
    awn_rx = -0.33
    for s in range(5):
        scx = -44 + s * 22
        hexc = colB if s % 2 else colA
        rbox(mb, scx, 114.0, 0.0, 20.4, 3.6, 88.0, 'cloth', hexc,
             {'round': 0.3, 'seg': 1, 'rx': awn_rx, 'seed': seed + 31 + s, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    pole(mb, (-56, 129.5, 43.0), (56, 129.5, 43.0), 3.8, 3.8, 'timber', TIMBER_DARK_TINT,
         {'sides': 7, 'rings': 1, 'seed': seed + 37})
    ball(mb, -57.5, 129.5, 43.0, 4.4, 4.4, 4.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
    ball(mb, 57.5, 129.5, 43.0, 4.4, 4.4, 4.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
    for s in range(5):
        scx = -44 + s * 22
        hexc = colB if s % 2 else colA
        rbox(mb, scx, 121.6, 45.2, 19.0, 10.0, 3.0, 'cloth', hexc,
             {'round': 0.42, 'seg': 1, 'seed': seed + 41 + s, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        ball(mb, scx, 115.8, 45.2, 4.6, 4.0, 2.4, 'cloth', mul_col(hexc, 0.82), {'sides': 6, 'rings': 3})
    pole(mb, (-55, 101.4, -39.5), (55, 101.4, -39.5), 3.4, 3.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 47})
    pole(mb, (-15, 99.8, 41), (15, 99.8, 41), 2.8, 2.8, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 48})

    # Hanging sign board on the front-left post with a painted emblem.
    pole(mb, (-48, 116, 38.4), (-48, 116, 44.6), 2.8, 2.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 51})
    ball(mb, -48, 116, 44.8, 3.0, 3.0, 3.0, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    rbox(mb, -48, 92, 41.4, 34, 24, 4.0, 'plaster', PLASTER_TINT,
         {'round': 0.32, 'seg': 1, 'seed': seed + 52, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    rbox(mb, -48, 104.6, 41.4, 38, 4.4, 4.8, 'timber', TIMBER_DARK_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 53})
    rbox(mb, -48, 79.4, 41.4, 38, 4.4, 4.8, 'timber', TIMBER_DARK_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 54})
    if variant == 'fish':
        ball(mb, -50, 92, 43.6, 9.0, 5.6, 1.8, 'cloth', emblem_col, {'sides': 8, 'rings': 4})
        ball(mb, -58.6, 92, 43.6, 4.8, 4.2, 1.6, 'cloth', emblem_col, {'sides': 6, 'rings': 3})
    elif variant == 'cloth':
        for i in range(3):
            rbox(mb, -55 + i * 6.4, 92, 43.4, 3.6, 14, 1.6, 'cloth', emblem_col if i == 1 else colA,
                 {'round': 0.4, 'seg': 1, 'seed': seed + 57 + i})
    else:
        ball(mb, -48, 92, 43.6, 7.4, 7.0, 1.9, 'cloth', emblem_col, {'sides': 8, 'rings': 4})
        if variant == 'produce':
            ball(mb, -42, 96, 43.6, 3.6, 2.4, 1.4, 'foliage', (0.55, 0.85, 0.4), {'sides': 6, 'rings': 3})

    # Wares displayed on the counter (top board at y 50).
    if variant == 'fish':
        rbox(mb, -26, 53.4, 16, 40, 6.4, 24, 'timber', TIMBER_DARK_TINT,
             {'round': 0.3, 'seg': 1, 'seed': seed + 61, 'col_top': TIMBER_LIGHT_TINT})
        fcols = [(0.55, 0.82, 0.95), (0.72, 0.92, 0.98), (0.42, 0.72, 0.9)]
        for f in range(3):
            fx = -10 + f * 14.0
            fz = 13 + f * 3.6
            ball(mb, fx, 57.4, fz, 7.6, 4.4, 3.0, 'water', fcols[f], {'sides': 8, 'rings': 4, 'col_top': (0.95, 0.99, 1.0)})
            ball(mb, fx - 10.4, 57.0, fz, 4.8, 4.0, 2.4, 'water', fcols[f], {'sides': 6, 'rings': 3})
            ball(mb, fx - 3.0, 58.6, fz + 2.0, 1.4, 1.4, 1.4, 'iron', mul_col(IRON_TINT, 0.2), {'sides': 5, 'rings': 3})
        # Whole fish on the right.
        ball(mb, 32, 57.6, 15, 8.4, 5.6, 3.8, 'water', (0.62, 0.86, 0.96), {'sides': 8, 'rings': 4, 'col_top': (0.95, 0.99, 1.0)})
        ball(mb, 22, 57.4, 15, 4.4, 4.6, 2.6, 'water', (0.62, 0.86, 0.96), {'sides': 6, 'rings': 3})
        ball(mb, 36.4, 58.8, 16.6, 1.4, 1.4, 1.4, 'iron', mul_col(IRON_TINT, 0.2), {'sides': 5, 'rings': 3})
    elif variant == 'cloth':
        ccols = [(0.9, 0.38, 0.32), (0.98, 0.76, 0.38), (0.4, 0.68, 0.86), (0.55, 0.8, 0.92)]
        for i, (cx, cy, cz, sx, sy, sz) in enumerate(((-30, 56.4, 16, 34, 10, 22), (-8, 60.4, 18, 32, 10, 22),
                                                       (14, 56.4, 16, 30, 10, 20), (34, 56.2, 16, 28, 9, 18))):
            rbox(mb, cx, cy, cz, sx, sy, sz, 'cloth', ccols[i],
                 {'round': 0.5, 'seg': 2, 'seed': seed + 73 + i, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        ball(mb, 6, 63.6, 20, 6.6, 4.4, 6.4, 'cloth', (0.95, 0.72, 0.82), {'sides': 8, 'rings': 4})
        ball(mb, -22, 62.4, 22, 5.2, 4.0, 5.2, 'cloth', (0.98, 0.84, 0.52), {'sides': 8, 'rings': 4})
        ball(mb, -22, 62.4, 16, 4.0, 3.6, 4.0, 'cloth', (0.98, 0.84, 0.52), {'sides': 8, 'rings': 4})
    elif variant == 'goods':
        rbox(mb, -26, 56, 16, 38, 12, 26, 'timber', TIMBER_DARK_TINT,
             {'round': 0.3, 'seg': 1, 'seed': seed + 79, 'col_top': TIMBER_LIGHT_TINT})
        ball(mb, -8, 62.4, 16, 7.6, 7.0, 7.6, 'brick', (0.92, 0.62, 0.42), {'sides': 8, 'rings': 4, 'col_top': (1.0, 0.78, 0.58)})
        ball(mb, -8, 68.0, 16, 5.0, 2.6, 5.0, 'brick', (0.85, 0.52, 0.34), {'sides': 8, 'rings': 3})
        ball(mb, 8, 60.4, 22, 6.4, 6.0, 6.4, 'brick', (0.95, 0.74, 0.5), {'sides': 8, 'rings': 4, 'col_top': (1.0, 0.86, 0.66)})
        ball(mb, 24, 58.4, 14, 6.0, 5.4, 6.0, 'cloth', (0.62, 0.5, 0.36), {'sides': 8, 'rings': 4})
        ball(mb, 12, 59.4, 8, 5.2, 4.6, 5.2, 'foliage', (0.55, 0.82, 0.4), {'sides': 8, 'rings': 4})
        ball(mb, -40, 57.4, 14, 5.8, 5.2, 5.8, 'cloth', (0.86, 0.82, 0.68), {'sides': 8, 'rings': 4})
    else:  # produce
        rbox(mb, -30, 55.4, 18, 34, 10, 24, 'timber', TIMBER_DARK_TINT,
             {'round': 0.3, 'seg': 1, 'seed': seed + 89, 'col_top': TIMBER_LIGHT_TINT})
        ball(mb, -12, 60.4, 16, 8.2, 6.6, 8.0, 'brick', (0.95, 0.6, 0.26), {'sides': 9, 'rings': 5, 'col_top': (1.0, 0.78, 0.44)})
        ball(mb, -12, 66.4, 16, 3.4, 2.0, 3.4, 'foliage', (0.52, 0.82, 0.4), {'sides': 6, 'rings': 3})
        ball(mb, 2, 58.6, 22, 7.2, 5.4, 6.8, 'brick', (0.9, 0.28, 0.22), {'sides': 9, 'rings': 5, 'col_top': (1.0, 0.5, 0.4)})
        ball(mb, 16, 58.0, 14, 6.6, 5.0, 6.4, 'brick', (0.94, 0.44, 0.3), {'sides': 9, 'rings': 5, 'col_top': (1.0, 0.62, 0.46)})
        ball(mb, 30, 57.6, 22, 6.2, 4.8, 6.2, 'foliage', (0.52, 0.84, 0.4), {'sides': 9, 'rings': 5, 'col_top': (0.72, 0.95, 0.6)})
        ball(mb, 8, 60.2, 8, 6.0, 4.8, 6.0, 'foliage', (0.46, 0.76, 0.36), {'sides': 9, 'rings': 5, 'col_top': (0.68, 0.92, 0.56)})
        pole(mb, (24, 50, 10), (24, 64, 12), 3.2, 1.6, 'foliage', (0.6, 0.9, 0.5), {'sides': 5, 'rings': 1, 'caps': False})

    # Moss, tufts and flowers at the footing corners.
    moss_patch(mb, -38, 10, -34, 16, 8, seed=seed + 91, n=3)
    _base_dressing(mb, 48, 40, seed + 95, tufts=2, flowers=2, y=8.0)
    _base_dressing(mb, 48, -40, seed + 101, tufts=1, flowers=1, y=8.0)


def build_town_well(mb):
    seed = 411
    stone_tint = STONE_TINT
    pale_tint = STONE_PALE_TINT

    # Octagonal stepped plinth, drum and heavy stone rim.
    lathe(mb, 0, 0, [(0, 43.0, 0.9), (4, 42.2, 1.0), (9, 40.6, 0.98), (10, 40.0, 0.94)], 8, 'stone', STONE_DARK_TINT,
          {'uv_rect': (0.0, 1.0, 0.0, 0.6)})
    lathe(mb, 0, 0, [(9, 39.4, 0.94), (20, 38.4, 1.0), (34, 37.0, 0.96)], 8, 'stone', stone_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    # 8 corner quoins around the drum.
    for i in range(8):
        a = math.pi / 8 + i * TAU / 8
        rbox(mb, math.cos(a) * 37.0, 22, math.sin(a) * 37.0, 20, 24, 9, 'stone_pale', pale_tint,
             {'round': 0.3, 'seg': 1, 'ry': math.pi * 0.5 - a, 'seed': seed + 5 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    # Rim ring and the water basin.
    lathe(mb, 0, 0, [(34, 37.0, 0.94), (35.4, 40.6, 1.0), (44.6, 40.4, 0.98), (47, 38.4, 0.9)], 12, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    disc(mb, 0, 43.2, 0, 35.6, 'water', WATER_TINT, 12)
    disc(mb, 0, 44.4, 0, 20.0, 'water', (1.0, 1.0, 1.0), 10)
    ring(mb, 0, 44.4, 0, 31.0, 1.3, axis=(0, 1, 0), cell='water', col=(1.0, 1.0, 1.0), opts={'segs': 14, 'tubes': 4})

    # Timber posts, braces, crossbeam and gold knobs.
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 36, 37, 0), (sx * 36, 118, 0), 5.4, 4.4, 'timber', TIMBER_DARK_TINT,
             {'sides': 8, 'rings': 3, 'bulge': 0.8, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 13 + int(sx)})
        pole(mb, (sx * 41, 44, 0), (sx * 18, 70, 0), 3.6, 3.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 15 + int(sx)})
    pole(mb, (-47, 118, 0), (47, 118, 0), 4.6, 4.6, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 17})
    for sx in (-1.0, 1.0):
        ball(mb, sx * 47.6, 118, 0, 4.8, 4.8, 4.8, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    # Crank axle, crank arm and handle.
    pole(mb, (0, 98, -20), (0, 98, 20), 3.4, 3.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 1, 'seed': seed + 21})
    pole(mb, (0, 98, 21), (21, 98, 26), 2.6, 2.2, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 22})
    pole(mb, (21, 86, 26), (21, 110, 26), 2.4, 2.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 1, 'seed': seed + 23})
    ball(mb, 21, 110.6, 26, 3.4, 3.4, 3.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})

    # Rope coil, hanging bucket and iron hoops.
    ring(mb, 0, 92, 0, 9.0, 2.2, axis=(0, 1, 0), cell='timber', col=WOOD_FURN_TINT, opts={'segs': 12, 'tubes': 5})
    pole(mb, (0, 92, 9), (0, 84, 9), 1.4, 1.3, 'timber', WOOD_FURN_TINT, {'sides': 5, 'rings': 1, 'seed': seed + 24})
    lathe(mb, 0, 9, [(60, 7.4, 0.92), (66, 8.4, 1.0), (76, 8.8, 1.0), (82, 7.6, 0.94)], 10, 'timber', TIMBER_DARK_TINT,
          {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    ring(mb, 0, 70, 9, 8.7, 1.2, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.55), opts={'segs': 10, 'tubes': 4})
    ring(mb, 0, 78, 9, 8.7, 1.2, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.55), opts={'segs': 10, 'tubes': 4})
    disc(mb, 0, 80.6, 9, 7.2, 'water', WATER_TINT, 10)

    # Pitched roof, ridge cap, plaster gables and bargeboards.
    add_roof(mb, 0, 172, 138, 36, 40, 36, 'thatch', THATCH_TINT, courses=2, lift=1.6, thick=2.6,
             seed=seed + 37, gable_cell='plaster', gable_col=PLASTER_TINT, gable_thk=6.0, nx=1)
    # Stone finial at the ridge.
    ball(mb, 0, 180.6, 0, 4.4, 4.4, 4.4, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    pole(mb, (0, 180, 0), (0, 192, 0), 1.8, 1.2, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 5, 'rings': 1, 'seed': seed + 39})

    # Moss, ivy, tufts and flowers around the plinth.
    moss_patch(mb, -26, 10, 34, 14, 8, seed=seed + 91, n=3)
    ivy_patch(mb, [(36, 40, 12), (37, 80, 6)], seed=seed + 92, r=3.2)
    _base_dressing(mb, 46, 34, seed + 95, tufts=2, flowers=2, y=0.0)
    _base_dressing(mb, 44, -36, seed + 101, tufts=1, flowers=1, y=0.0)


def build_town_fountain(mb):
    seed = 431
    stone_tint = STONE_TINT
    pale_tint = STONE_PALE_TINT

    # Stepped octagonal plinth and basin wall.
    lathe(mb, 0, 0, [(0, 59.0, 0.9), (5, 58.2, 1.0), (9, 56.6, 0.98), (10, 55.4, 0.94)], 8, 'stone', STONE_DARK_TINT,
          {'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    lathe(mb, 0, 0, [(9, 54.2, 0.95), (18, 51.8, 1.0), (34, 49.8, 0.98), (38, 48.2, 0.94), (40, 46.6, 0.9)], 10, 'stone', stone_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.72)})
    # Rim blocks around the basin.
    for i in range(8):
        a = math.pi / 8 + i * TAU / 8
        rbox(mb, math.cos(a) * 48.0, 38.6, math.sin(a) * 48.0, 34, 9, 14, 'stone_pale', pale_tint,
             {'round': 0.35, 'seg': 1, 'ry': math.pi * 0.5 - a, 'seed': seed + 5 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    disc(mb, 0, 39.8, 0, 46.0, 'water', WATER_TINT, 12)
    disc(mb, 0, 41.4, 0, 30.6, 'water', (1.0, 1.0, 1.0), 12)
    ring(mb, 0, 41.6, 0, 36.0, 1.4, axis=(0, 1, 0), cell='water', col=(1.0, 1.0, 1.0), opts={'segs': 14, 'tubes': 4})

    # Pedestal, cap and lower bowl.
    lathe(mb, 0, 0, [(40, 18.0, 0.94), (54, 16.2, 1.0), (72, 14.2, 1.0), (80, 13.4, 0.96)], 12, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    lathe(mb, 0, 0, [(79, 18.6, 1.0), (84, 17.6, 0.96), (87.4, 15.6, 0.9)], 12, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    lathe(mb, 0, 0, [(86, 22.0, 0.92), (89.6, 26.2, 1.0), (93.4, 26.0, 0.98), (95.2, 23.0, 0.9)], 14, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.55)})
    disc(mb, 0, 92.6, 0, 22.8, 'water', WATER_TINT, 12)
    disc(mb, 0, 93.8, 0, 13.6, 'water', (1.0, 1.0, 1.0), 10)

    # Upper pedestal and bowl.
    lathe(mb, 0, 0, [(93, 9.0, 0.94), (105, 7.8, 1.0), (118, 7.2, 0.96)], 10, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    lathe(mb, 0, 0, [(116, 13.4, 0.92), (119.6, 16.2, 1.0), (122.8, 15.8, 0.96), (124.2, 13.6, 0.9)], 12, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.55)})
    disc(mb, 0, 122.8, 0, 13.2, 'water', WATER_TINT, 12)
    disc(mb, 0, 124.0, 0, 7.6, 'water', (1.0, 1.0, 1.0), 10)

    # Golden fish statue on the crown: pedestal, fish body, fins, tail and eye.
    pole(mb, (0, 124, 0), (0, 141, 0), 2.8, 1.8, 'gold', GOLD_TINT, {'sides': 8, 'rings': 2, 'seed': seed + 21})
    ring(mb, 0, 127.6, 0, 4.6, 1.6, axis=(0, 1, 0), cell='gold', col=GOLD_TINT, opts={'segs': 10, 'tubes': 4})
    ball(mb, 0, 148, 0, 8.6, 7.8, 8.6, 'water', (0.6, 0.88, 1.0), {'sides': 12, 'rings': 8,
                                                                   'col_top': (0.92, 0.98, 1.0)})
    ball(mb, 0, 155.4, 0, 3.2, 5.4, 2.0, 'water', (0.55, 0.8, 0.96), {'sides': 8, 'rings': 5})  # dorsal fin
    ball(mb, -13.4, 150.8, 0, 5.4, 4.0, 2.0, 'water', (0.62, 0.88, 1.0), {'sides': 8, 'rings': 5, 'ry': 0.6})
    ball(mb, -19.6, 155.0, 0, 5.0, 3.4, 1.9, 'water', (0.62, 0.88, 1.0), {'sides': 8, 'rings': 5, 'ry': 0.9})
    ball(mb, 4.2, 146.4, 7.4, 1.8, 1.8, 1.8, 'iron', mul_col(IRON_TINT, 0.2), {'sides': 6, 'rings': 3})
    ring(mb, 0, 142.6, 0, 7.6, 1.4, axis=(0, 1, 0), cell='gold', col=GOLD_TINT, opts={'segs': 10, 'tubes': 4})

    # Water spouts arcing from the bowls.
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        ca, sa = math.cos(a), math.sin(a)
        pts = [(ca * 24.6, 94.4, sa * 24.6), (ca * 28.6, 99.0, sa * 28.6), (ca * 31.6, 90.0, sa * 31.6),
               (ca * 32.4, 72.0, sa * 32.4)]
        for pi in range(len(pts) - 1):
            pole(mb, pts[pi], pts[pi + 1], 1.9, 1.6, 'water', (0.9, 0.98, 1.0),
                 {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 30 + k * 4 + pi})
        for d in range(3):
            ball(mb, ca * (32.4 + d * 1.6), 66.0 - d * 6.0, sa * (32.4 + d * 1.6), 1.4, 2.0, 1.4, 'water',
                 (0.94, 0.99, 1.0), {'sides': 5, 'rings': 3})
    for k in range(2):
        a = TAU * k / 2 + math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        pts = [(ca * 15.6, 123.2, sa * 15.6), (ca * 19.4, 128.0, sa * 19.4), (ca * 21.0, 116.0, sa * 21.0)]
        for pi in range(len(pts) - 1):
            pole(mb, pts[pi], pts[pi + 1], 1.3, 1.1, 'water', (0.92, 0.99, 1.0),
                 {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 50 + k * 3 + pi})

    # Moss, ivy, tufts and flowers around the basin.
    moss_patch(mb, -30, 10, 38, 18, 8, seed=seed + 91, n=3)
    moss_patch(mb, 34, 10, -26, 16, 8, seed=seed + 92, n=3)
    ivy_patch(mb, [(48, 18, 12), (49, 48, 8)], seed=seed + 93, r=3.2)
    _base_dressing(mb, 60, 46, seed + 95, tufts=2, flowers=2, y=0.0)
    _base_dressing(mb, 58, -50, seed + 101, tufts=1, flowers=2, y=0.0)


def build_lamppost(mb):
    seed = 441
    # Stone footing with a pale cap.
    rbox(mb, 0, 5, 0, 26, 10, 26, 'stone', STONE_DARK_TINT,
         {'round': 0.32, 'seg': 2, 'noise': 0.4, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    rbox(mb, 0, 12, 0, 18, 6, 18, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.3, 'seg': 2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    # Iron collar.
    lathe(mb, 0, 0, [(15, 6.6, 0.9), (16, 6.8, 0.98), (22, 5.6, 0.92)], 10, 'iron', mul_col(IRON_TINT, 0.58))
    # Tapered timber post.
    pole(mb, (0, 14, 0), (0, 90, 0), 4.8, 3.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 4, 'bulge': 0.7, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 5})
    # Four carved braces at the base.
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        ca, sa = math.cos(a), math.sin(a)
        pole(mb, (ca * 8.6, 17, sa * 8.6), (ca * 2.4, 48, sa * 2.4), 2.2, 1.8, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 7 + k})
        ball(mb, ca * 8.6, 17, sa * 8.6, 3.4, 3.4, 3.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})
    # Iron shelf ring at the post top.
    lathe(mb, 0, 0, [(88, 3.6, 0.9), (90, 8.2, 0.98), (92, 8.2, 0.96), (93, 6.8, 0.88)], 12, 'iron', mul_col(IRON_TINT, 0.6))
    # Lantern cage, glowing amber core and cone cap.
    ball(mb, 0, 100.4, 0, 6.8, 7.6, 6.8, 'glass', (1.0, 0.86, 0.52), {'sides': 10, 'rings': 6,
                                                                      'col_top': (1.0, 0.96, 0.72)})
    for k in range(6):
        a = TAU * k / 6
        pole(mb, (math.cos(a) * 6.4, 93, math.sin(a) * 6.4), (math.cos(a) * 6.4, 108, math.sin(a) * 6.4),
             1.6, 1.3, 'iron', mul_col(IRON_TINT, 0.56), {'sides': 5, 'rings': 1, 'seed': seed + 11 + k})
    ring(mb, 0, 93.2, 0, 6.6, 1.6, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.6), opts={'segs': 10, 'tubes': 4})
    ring(mb, 0, 108, 0, 6.6, 1.6, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.6), opts={'segs': 10, 'tubes': 4})
    lathe(mb, 0, 0, [(107.6, 8.0, 0.86), (110.4, 8.8, 1.0), (119.0, 2.4, 0.96), (119.8, 0.7, 0.9)], 12, 'slate', SLATE_TINT)
    ball(mb, 0, 121.6, 0, 3.4, 3.4, 3.4, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pole(mb, (0, 123, 0), (0, 130, 0), 1.3, 0.9, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 5, 'rings': 1, 'seed': seed + 19})
    ball(mb, 0, 130.6, 0, 1.8, 1.8, 1.8, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})

    # Moss, ivy, tufts and flowers at the footing.
    moss_patch(mb, -7, 10, -7, 8, 6, seed=seed + 91, n=3)
    ivy_patch(mb, [(-4.4, 24, 3.6), (-3.6, 60, 1.6)], seed=seed + 92, r=2.4)
    _base_dressing(mb, 16, 12, seed + 95, tufts=2, flowers=1, y=0.0)


def build_town_bench(mb):
    seed = 451
    # Seat: rounded timber slab, three slats on top and turned feet.
    rbox(mb, 0, 46, 0, 80, 6, 32, 'timber', TIMBER_DARK_TINT,
         {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sz in (-10.0, 0.0, 10.0):
        rbox(mb, 0, 50.4, sz, 76, 2.6, 9.0, 'timber', TIMBER_LIGHT_TINT,
             {'round': 0.35, 'seg': 1, 'seed': seed + 3 + int(sz + 10), 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        # Front legs and feet.
        pole(mb, (sx * 30, 0, 10), (sx * 30, 44, 10), 4.8, 4.2, 'timber', TIMBER_DARK_TINT,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 7 + int(sx)})
        ball(mb, sx * 30, 2.4, 10, 4.6, 2.6, 4.6, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})
        # Back legs / backrest posts rising above the seat.
        pole(mb, (sx * 36, 4, -12), (sx * 36, 84, -12), 5.0, 3.8, 'timber', TIMBER_DARK_TINT,
             {'sides': 7, 'rings': 3, 'bulge': 0.6, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 11 + int(sx)})
        ball(mb, sx * 36, 87.4, -12, 4.4, 4.4, 4.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
        # Armrest rail and front arm support.
        pole(mb, (sx * 37, 56, -13), (sx * 37, 56, 15), 3.0, 3.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 15 + int(sx)})
        pole(mb, (sx * 36, 48, 12), (sx * 36, 56, 12), 3.0, 2.6, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 1, 'seed': seed + 17 + int(sx)})
        ball(mb, sx * 37, 56, 15.6, 3.4, 3.4, 3.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})
        ball(mb, sx * 37, 56, -13.6, 3.4, 3.4, 3.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})
    # Backrest slats and top rail.
    for i, sy in enumerate((60.0, 68.0, 76.0)):
        rbox(mb, 0, sy, -13.4, 70, 6.4, 3.6, 'timber', TIMBER_DARK_TINT,
             {'round': 0.35, 'seg': 1, 'seed': seed + 21 + i, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 83, -13.6, 80, 6.6, 4.6, 'timber', TIMBER_DARK_TINT,
         {'round': 0.35, 'seg': 1, 'seed': seed + 25, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    ball(mb, 0, 85.6, -13.6, 3.2, 2.0, 2.6, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    # Carved end curls / iron scrolls on the armrests.
    for sx in (-1.0, 1.0):
        ring(mb, sx * 37, 50, 15.4, 4.2, 1.3, axis=(0, 0, 1), cell='iron', col=mul_col(IRON_TINT, 0.6),
             opts={'segs': 8, 'tubes': 4})
    # Moss, tufts and flowers around the feet.
    moss_patch(mb, -30, 4, -6, 10, 6, seed=seed + 91, n=2)
    _base_dressing(mb, 47, 12, seed + 95, tufts=1, flowers=1, y=0.0)


def build_watchtower(mb):
    seed = 421
    stone_tint = STONE_TINT
    pale_tint = STONE_PALE_TINT

    # Stepped octagonal plinth and tapered tower shaft with ring courses.
    lathe(mb, 0, 0, [(0, 134.0, 0.88), (6, 132.4, 0.96), (14, 127.0, 1.0), (19, 124.0, 0.96), (20, 120.0, 0.9)], 8, 'stone', STONE_DARK_TINT,
          {'uv_rect': (0.0, 1.0, 0.0, 0.58)})
    lathe(mb, 0, 0, [(19, 114.0, 0.94), (28, 108.0, 1.0), (33, 102.0, 0.98)], 8, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.48)})
    lathe(mb, 0, 0, [(33, 98.0, 0.92), (58, 93.6, 1.0), (90, 88.0, 0.98), (104, 84.6, 0.95), (117, 81.4, 1.0),
                     (150, 78.6, 0.98), (186, 75.4, 1.0), (196, 72.6, 0.95), (206, 69.6, 1.0), (240, 66.4, 0.98),
                     (282, 63.0, 1.0), (295, 60.6, 0.95), (330, 57.4, 1.0), (353, 55.0, 0.96)], 8, 'stone', stone_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    # Stone ring courses around the shaft.
    for ry, rr in ((108.0, 86.0), (198.0, 74.0), (288.0, 62.0)):
        ring(mb, 0, ry, 0, rr, 4.6, axis=(0, 1, 0), cell='stone_pale', col=pale_tint, opts={'segs': 12, 'tubes': 5})
    # Corner buttresses with rounded caps.
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        bx = math.cos(a) * 78.0
        bz = math.sin(a) * 78.0
        rbox(mb, bx, 170, bz, 34, 250, 42, 'stone', stone_tint,
             {'round': 0.34, 'seg': 2, 'noise': 0.4, 'ry': math.pi * 0.5 - a, 'seed': seed + 11 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.92)})
        rbox(mb, bx, 297, bz, 38, 13, 46, 'stone_pale', pale_tint,
             {'round': 0.32, 'seg': 1, 'ry': math.pi * 0.5 - a, 'seed': seed + 16 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        ball(mb, bx, 307, bz, 7.0, 6.0, 7.0, 'stone_pale', pale_tint, {'sides': 8, 'rings': 4})

    # Arched oak doorway at the base with stone jambs, lintel and iron straps.
    door_at(mb, 0, 70, 93.0, 48, 84, 0.0, door_col=(0.88, 0.82, 0.68), frame_col=TIMBER_DARK_TINT, seed=seed + 21)
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 33.8, 16, 96.0), (sx * 33.8, 116, 96.0), 6.8, 6.2, 'stone_pale', pale_tint,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 23 + int(sx)})
        ball(mb, sx * 33.8, 118, 96.0, 7.4, 7.4, 7.4, 'stone_pale', pale_tint, {'sides': 8, 'rings': 4})

    # Arrow slits on the front and sides with stone frames and dark reveals.
    for sx in (-1.0, 1.0):
        rbox(mb, sx * 21, 215, 75.4, 16, 44, 4.4, 'stone_pale', pale_tint,
             {'round': 0.25, 'seg': 1, 'seed': seed + 27 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        rbox(mb, sx * 21, 215, 76.8, 9, 36, 4.0, 'glass', (0.28, 0.25, 0.2), {'round': 0.3, 'seg': 1, 'seed': seed + 29 + int(sx)})
        rbox(mb, sx * 72.6, 215, 0, 4.4, 16, 38, 'stone_pale', pale_tint,
             {'round': 0.25, 'seg': 1, 'ry': sx * math.pi * 0.5, 'seed': seed + 31 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        rbox(mb, sx * 73.6, 215, 0, 4.0, 34, 11, 'glass', (0.28, 0.25, 0.2),
             {'round': 0.3, 'seg': 1, 'ry': sx * math.pi * 0.5, 'seed': seed + 33 + int(sx)})
    rbox(mb, 0, 300, 70.0, 16, 40, 4.4, 'stone_pale', pale_tint, {'round': 0.25, 'seg': 1, 'seed': seed + 35, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    rbox(mb, 0, 300, 71.4, 9, 32, 4.0, 'glass', (0.28, 0.25, 0.2), {'round': 0.3, 'seg': 1, 'seed': seed + 36})

    # Crenellated parapet with merlons.
    lathe(mb, 0, 0, [(353, 55.0, 0.96), (358, 60.4, 1.0), (366, 60.4, 0.96), (368, 57.2, 0.9), (372, 56.4, 1.0),
                     (378, 58.6, 0.96), (378, 54.2, 0.9)], 8, 'stone_pale', pale_tint, {'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    for i in range(8):
        a = i * TAU / 8 + math.pi / 8
        rbox(mb, math.cos(a) * 58.0, 392, math.sin(a) * 58.0, 32, 34, 26, 'stone', stone_tint,
             {'round': 0.34, 'seg': 2, 'ry': math.pi * 0.5 - a, 'seed': seed + 45 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
        rbox(mb, math.cos(a) * 58.0, 411.5, math.sin(a) * 58.0, 36, 7.4, 28, 'stone_pale', pale_tint,
             {'round': 0.34, 'seg': 1, 'ry': math.pi * 0.5 - a, 'seed': seed + 48 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        ball(mb, math.cos(a) * 58.0, 418, math.sin(a) * 58.0, 4.4, 4.4, 4.4, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})

    # Beacon platform: warm stone base, pedestal, stone bowl and glowing ember bed.
    lathe(mb, 0, 0, [(378, 46.0, 0.92), (390, 44.0, 1.0), (408, 39.0, 0.96), (419, 36.0, 0.94)], 10, 'stone', mul_col(stone_tint, 0.9),
          {'uv_rect': (0.0, 1.0, 0.0, 0.6)})
    lathe(mb, 0, 0, [(419, 26.0, 0.95), (438, 23.0, 1.0), (452, 20.0, 1.0)], 10, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    lathe(mb, 0, 0, [(450, 29.0, 0.94), (456, 33.0, 1.0), (461, 31.4, 0.96)], 14, 'stone_pale', pale_tint,
          {'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    disc(mb, 0, 460.4, 0, 26.0, 'glass', (1.0, 0.58, 0.24), 12)
    disc(mb, 0, 461.6, 0, 15.6, 'glass', (1.0, 0.84, 0.38), 10)
    for k in range(8):
        a = TAU * k / 8
        rr = 21.0
        ball(mb, math.cos(a) * rr, 463.0, math.sin(a) * rr, 4.2, 3.2, 4.2, 'glass',
             (1.0, 0.7, 0.28) if k % 2 == 0 else (1.0, 0.85, 0.4), {'sides': 6, 'rings': 3})
    # Golden brazier rim.
    ring(mb, 0, 462.6, 0, 30.0, 2.4, axis=(0, 1, 0), cell='gold', col=GOLD_TINT, opts={'segs': 12, 'tubes': 5})

    # Pennant pole, crimson banner and golden emblem.
    pole(mb, (-60, 418, 0), (-60, 524, 0), 3.6, 2.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 61})
    ball(mb, -60, 528, 0, 4.4, 4.4, 4.4, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    pennant(mb, -60, 522, 0.0, 56.0, 30.0, (0.86, 0.3, 0.24), seed=seed + 63, dirx=-1.0)
    ball(mb, -88, 521, 1.2, 5.6, 5.6, 1.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        ball(mb, -88 + math.cos(a) * 8.6, 521 + math.sin(a) * 8.6, 1.2, 1.8, 1.8, 1.2, 'gold', GOLD_TINT,
             {'sides': 5, 'rings': 3})

    # Moss, ivy, tufts and flowers around the plinth and shaft.
    moss_patch(mb, -78, 20, 72, 24, 12, seed=seed + 71, n=4)
    moss_patch(mb, 70, 28, -68, 20, 10, seed=seed + 72, n=3)
    moss_patch(mb, -40, 368, 48, 12, 8, seed=seed + 73, n=2)
    ivy_patch(mb, [(-62, 50, 70), (-58, 120, 60), (-52, 190, 52), (-46, 240, 44)], seed=seed + 75, r=4.2)
    ivy_patch(mb, [(48, 60, -60), (44, 130, -52), (40, 180, -44)], seed=seed + 76, r=3.8)
    _base_dressing(mb, 100, 84, seed + 95, tufts=2, flowers=2, y=19.0)
    _base_dressing(mb, -100, 90, seed + 101, tufts=1, flowers=1, y=19.0)
    _base_dressing(mb, 96, -92, seed + 105, tufts=1, flowers=1, y=19.0)


# =====================================================================
#  Ruins: walls, pillars, arches, lookout ruin and road arch
# =====================================================================
def _stone_course_block(mb, cx, cy, cz, length, height, depth, row, seed, tint=None, ry=0.0, rx=0.0, rz=0.0, noise=0.55):
    """One masonry course block textured with a single stone-atlas row."""
    v0 = row * 0.25
    v1 = v0 + 0.25
    rbox(mb, cx, cy, cz, length, height, depth, 'stone', tint if tint else STONE_TINT,
         {'round': 0.3, 'seg': 2, 'noise': noise, 'ry': ry, 'rx': rx, 'rz': rz, 'seed': seed,
          'uv_rect': (0.0, 1.0, v0, v1)})


def build_wall_long(mb):
    seed = 501
    dark = STONE_DARK_TINT
    pale = STONE_PALE_TINT
    # Foundation plinth and broken-slab apron.
    rbox(mb, 0, 8, 0, 524, 16, 104, 'stone', dark,
         {'round': 0.3, 'seg': 2, 'noise': 0.8, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, -116, 17, 0, 292, 5, 84, 'stone_pale', pale,
         {'round': 0.26, 'seg': 2, 'noise': 0.4, 'seed': seed + 1, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})

    # End buttresses (symmetrical at +/-246) with pale caps.
    for sx in (-1.0, 1.0):
        bx = sx * 246.0
        rbox(mb, bx, 170, 0, 40, 320, 84, 'stone', mul_col(STONE_TINT, 0.95),
             {'round': 0.36, 'seg': 2, 'noise': 0.5, 'seed': seed + 4 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.98)})
        rbox(mb, bx, 338, 0, 48, 16, 92, 'stone_pale', pale,
             {'round': 0.35, 'seg': 2, 'noise': 0.3, 'seed': seed + 6 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        ball(mb, bx, 350, 0, 7.0, 5.0, 7.0, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
        ivy_patch(mb, [(bx, 40, 36), (bx + sx * 3, 140, 42), (bx + sx * 1, 240, 42)], seed=seed + 8 + int(sx), r=4.2)

    # Intact left stretch (x -250..-10): three masonry courses, coping and merlons.
    for row in range(3):
        cy = 16 + 52 + row * 104
        for bi, bx in enumerate((-212.0, -134.0, -56.0)):
            ln = 78 + 6 * hsh(seed + row * 3 + bi, 3)
            _stone_course_block(mb, bx, cy, 0, ln, 100, 46, row, seed + 10 + row * 5 + bi)
            # protruding relief blocks on the front and back faces
            _stone_course_block(mb, bx + 6 * (hsh(seed + row * 7 + bi, 4) - 0.5), cy, 27, ln * 0.8, 92, 12, row,
                                seed + 40 + row * 5 + bi, tint=pale, noise=0.7)
            _stone_course_block(mb, bx + 6 * (hsh(seed + row * 9 + bi, 5) - 0.5), cy, -27, ln * 0.8, 92, 12, row,
                                seed + 70 + row * 5 + bi, tint=pale, noise=0.7)
    # Coping beam and merlons on the intact stretch.
    rbox(mb, -130, 326, 0, 246, 16, 70, 'stone_pale', pale,
         {'round': 0.32, 'seg': 2, 'noise': 0.35, 'seed': seed + 101, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    for mx in (-232.0, -160.0, -88.0, -16.0):
        rbox(mb, mx, 350, 0, 46, 32, 86, 'stone', STONE_TINT,
             {'round': 0.34, 'seg': 2, 'noise': 0.45, 'seed': seed + 103 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.75)})
        rbox(mb, mx, 368, 0, 48, 7, 88, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'seed': seed + 107 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.35)})
        ball(mb, mx, 372, 0, 4.4, 4.4, 4.4, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    # Recessed niche with golden rune ring on the intact stretch front.
    rbox(mb, -130, 182, 34.4, 34, 62, 4.2, 'glass', (0.4, 0.33, 0.26),
         {'round': 0.3, 'seg': 1, 'seed': seed + 111})
    ring(mb, -130, 182, 36.6, 13.0, 2.2, axis=(0, 0, 1), cell='gold', col=GOLD_TINT, opts={'segs': 10, 'tubes': 4})
    ball(mb, -130, 182, 37.4, 4.2, 4.2, 2.0, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})

    # Broken right stretch: jagged tumbled blocks and a fallen chunk.
    for row in range(2):
        cy = 16 + 52 + row * 104
        for bi, (bx, bh, tilt) in enumerate(((18.0, 104, 0.0), (92.0, 86, 0.08), (164.0, 70, -0.12), (226.0, 44, 0.16))):
            if row == 1 and bi > 1:
                continue
            _stone_course_block(mb, bx, cy - (104 - bh) * 0.5, 0, 64, bh, 46, row, seed + 130 + row * 4 + bi,
                                tint=STONE_TINT if bi % 2 else mul_col(STONE_TINT, 0.95),
                                ry=0.04 * bi, rz=tilt, noise=0.8)
    _stone_course_block(mb, 78.0, 246.0, 0, 52, 44, 40, 1, seed + 151, tint=pale, ry=0.22, rz=0.3, noise=0.9)
    rbox(mb, 212, 26, 16, 50, 30, 44, 'stone', STONE_TINT,
         {'round': 0.4, 'seg': 2, 'noise': 0.7, 'ry': 0.35, 'rx': 0.12, 'rz': 0.1, 'seed': seed + 155, 'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    rbox(mb, 140, 24, -30, 38, 22, 34, 'stone_pale', pale,
         {'round': 0.4, 'seg': 1, 'noise': 0.6, 'ry': -0.3, 'rz': 0.2, 'seed': seed + 157, 'uv_rect': (0.0, 1.0, 0.5, 0.75)})
    # Rubble rocks scattered on the plinth around the break.
    for i, (rx, rz, rr) in enumerate(((60.0, 40.0, 11.0), (118.0, -38.0, 10.0), (176.0, 40.0, 9.0), (236.0, -36.0, 9.0), (36.0, -42.0, 8.0))):
        rock_blob(mb, rx, 16 + rr * 0.25, rz, rr, rr * 0.72, rr, STONE_TINT if i % 2 == 0 else pale, seed + 160 + i)
    # Moss, ivy and grass tufts on the intact stretch and plinth.
    moss_patch(mb, -230, 335, 0, 18, 14, seed=seed + 171, n=4)
    moss_patch(mb, -130, 17, 30, 22, 12, seed=seed + 172, n=4)
    moss_patch(mb, 130, 17, -30, 20, 10, seed=seed + 173, n=3)
    ivy_patch(mb, [(-96, 330, 36), (-92, 260, 37), (-88, 180, 37), (-84, 110, 37)], seed=seed + 175, r=4.4)
    ivy_patch(mb, [(-206, 200, 31), (-202, 120, 31), (-200, 60, 32)], seed=seed + 176, r=4.0)
    for i in range(4):
        tx = -236 + i * 24
        tuft(mb, tx, 16, 44 - (i % 2) * 88, h=13.0 + 3.0 * hsh(seed + i, 3), seed=seed + 180 + i, blades=5)
    for i in range(3):
        flower(mb, -210 + i * 36, 16, 40, h=10.0 + 3.0 * hsh(seed + i, 4), col=(1.0, 0.86, 0.58) if i % 2 == 0 else (0.98, 0.8, 1.0), seed=seed + 190 + i)
    tuft(mb, 246, 16, 38, h=14.0, seed=seed + 193, blades=4)


def build_wall_low(mb):
    seed = 511
    dark = STONE_DARK_TINT
    pale = STONE_PALE_TINT
    # Foundation plinth.
    rbox(mb, 0, 7, 0, 462, 14, 92, 'stone', dark,
         {'round': 0.3, 'seg': 2, 'noise': 0.75, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, -112, 15, 0, 210, 4, 74, 'stone_pale', pale,
         {'round': 0.26, 'seg': 2, 'noise': 0.35, 'seed': seed + 1, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})

    # End buttresses at +/-214 (width 34 -> bounds +/-231) with pale caps.
    for sx in (-1.0, 1.0):
        bx = sx * 214.0
        rbox(mb, bx, 134, 0, 34, 240, 76, 'stone', mul_col(STONE_TINT, 0.96),
             {'round': 0.34, 'seg': 2, 'noise': 0.5, 'seed': seed + 4 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.92)})
        rbox(mb, bx, 260, 0, 40, 12, 82, 'stone_pale', pale,
             {'round': 0.34, 'seg': 2, 'noise': 0.3, 'seed': seed + 6 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.42)})
        ball(mb, bx, 268, 0, 5.6, 4.6, 5.6, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})

    # Intact left stretch (x -226..-6): two courses, coping and two merlons.
    for row in range(2):
        cy = 14 + 50 + row * 100
        for bi, bx in enumerate((-190.0, -118.0, -46.0)):
            ln = 70 + 5 * hsh(seed + row * 3 + bi, 3)
            _stone_course_block(mb, bx, cy, 0, ln, 96, 42, row, seed + 10 + row * 4 + bi)
            _stone_course_block(mb, bx + 4 * (hsh(seed + row * 6 + bi, 4) - 0.5), cy, 24, ln * 0.8, 88, 11, row,
                                seed + 40 + row * 4 + bi, tint=pale, noise=0.7)
            _stone_course_block(mb, bx + 4 * (hsh(seed + row * 8 + bi, 5) - 0.5), cy, -24, ln * 0.8, 88, 11, row,
                                seed + 70 + row * 4 + bi, tint=pale, noise=0.7)
    rbox(mb, -116, 220, 0, 216, 14, 66, 'stone_pale', pale,
         {'round': 0.32, 'seg': 2, 'noise': 0.35, 'seed': seed + 101, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    for mx in (-204.0, -96.0):
        rbox(mb, mx, 240, 0, 44, 28, 80, 'stone', STONE_TINT,
             {'round': 0.34, 'seg': 2, 'noise': 0.45, 'seed': seed + 103 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.75)})
        rbox(mb, mx, 255, 0, 46, 6, 82, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'seed': seed + 107 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.35)})
        ball(mb, mx, 258.6, 0, 3.8, 3.8, 3.8, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    # Rune tablet on the intact stretch front.
    rbox(mb, -150, 118, 26.4, 30, 48, 4.0, 'glass', (0.4, 0.33, 0.26), {'round': 0.3, 'seg': 1, 'seed': seed + 111})
    ring(mb, -150, 118, 28.4, 10.5, 2.0, axis=(0, 0, 1), cell='gold', col=GOLD_TINT, opts={'segs': 10, 'tubes': 4})

    # Broken right stretch: tumbled courses and fallen slabs.
    for bi, (bx, bh, tilt) in enumerate(((14.0, 100, 0.0), (86.0, 78, 0.08), (156.0, 52, -0.1), (204.0, 34, 0.15))):
        _stone_course_block(mb, bx, 14 + bh * 0.5, 0, 54, bh, 42, 0, seed + 130 + bi,
                            tint=STONE_TINT if bi % 2 else mul_col(STONE_TINT, 0.95), ry=0.03 * bi, rz=tilt, noise=0.85)
    _stone_course_block(mb, 52.0, 168.0, 0, 44, 36, 38, 1, seed + 140, tint=pale, ry=0.2, rz=0.28, noise=0.9)
    rbox(mb, 100, 24, 10, 44, 26, 38, 'stone', STONE_TINT,
         {'round': 0.4, 'seg': 2, 'noise': 0.65, 'ry': 0.3, 'rx': 0.1, 'seed': seed + 145, 'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    rbox(mb, 176, 21, -20, 36, 20, 30, 'stone_pale', pale,
         {'round': 0.4, 'seg': 1, 'noise': 0.6, 'ry': -0.25, 'seed': seed + 147, 'uv_rect': (0.0, 1.0, 0.5, 0.75)})
    for i, (rx, rz, rr) in enumerate(((44.0, 36.0, 10.0), (112.0, -32.0, 9.0), (168.0, 34.0, 8.0), (206.0, -32.0, 8.0))):
        rock_blob(mb, rx, 14 + rr * 0.22, rz, rr, rr * 0.7, rr, STONE_TINT if i % 2 == 0 else pale, seed + 150 + i)
    # Moss, ivy and tufts.
    moss_patch(mb, -212, 16, 34, 18, 10, seed=seed + 171, n=4)
    moss_patch(mb, -110, 226, 0, 16, 12, seed=seed + 172, n=3)
    moss_patch(mb, 96, 15, 30, 20, 10, seed=seed + 173, n=3)
    ivy_patch(mb, [(-104, 218, 33), (-100, 160, 33), (-96, 90, 33)], seed=seed + 175, r=4.0)
    ivy_patch(mb, [(-184, 100, 32), (-180, 40, 32)], seed=seed + 176, r=3.6)
    for i in range(3):
        tuft(mb, -228 + i * 34, 14, 38 - (i % 2) * 76, h=12.0 + 3.0 * hsh(seed + i, 3), seed=seed + 180 + i, blades=4)
    for i in range(2):
        flower(mb, -190 + i * 30, 14, 36, h=10.0 + 3.0 * hsh(seed + i, 4), col=(1.0, 0.86, 0.58), seed=seed + 190 + i)


def build_wall_corner(mb):
    """L-shaped ruin corner authored in GEO coordinates (junction at -155, 90);
    bounds x -205..205, z -248..160 (origin offset in JS: [0, -44])."""
    seed = 521
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT

    # L-shaped plinth: wing A along X at z=90, wing B along Z at x=-155.
    rbox(mb, 0, 7, 90, 410, 14, 96, 'stone', dark,
         {'round': 0.3, 'seg': 2, 'noise': 0.75, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, -155, 7, -44, 96, 14, 408, 'stone', dark,
         {'round': 0.3, 'seg': 2, 'noise': 0.75, 'seed': seed + 1, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})

    # Corner pier with cap, merlon, gold finial and carved bands.
    rbox(mb, -155, 179, 90, 100, 330, 100, 'stone', STONE_TINT,
         {'round': 0.36, 'seg': 2, 'noise': 0.55, 'seed': seed + 4, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for yy, ln in ((120.0, 20.0), (250.0, 18.0)):
        rbox(mb, -155, yy, 90, 104, ln, 104, 'stone_pale', pale,
             {'round': 0.4, 'seg': 2, 'noise': 0.35, 'seed': seed + 6 + int(yy), 'uv_rect': (0.0, 1.0, 0.0, 0.36)})
    rbox(mb, -155, 350, 90, 110, 22, 110, 'stone_pale', pale,
         {'round': 0.36, 'seg': 2, 'noise': 0.35, 'seed': seed + 9, 'uv_rect': (0.0, 1.0, 0.0, 0.42)})
    rbox(mb, -155, 383, 90, 54, 34, 54, 'stone', STONE_TINT,
         {'round': 0.34, 'seg': 2, 'noise': 0.45, 'seed': seed + 11, 'uv_rect': (0.0, 1.0, 0.0, 0.75)})
    rbox(mb, -155, 402, 90, 58, 7, 58, 'stone_pale', pale,
         {'round': 0.32, 'seg': 1, 'seed': seed + 12, 'uv_rect': (0.0, 1.0, 0.0, 0.35)})
    ball(mb, -155, 408, 90, 6.0, 5.0, 6.0, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # Shield plaque on the +Z face of the pier and arrow slit on the +X face.
    shield_plaque(mb, -155, 236, 142.6, 0.0, w=40.0, h=32.0, seed=seed + 15)
    rbox(mb, -103.6, 300, 90, 4.4, 40, 16, 'glass', (0.32, 0.28, 0.22),
         {'round': 0.3, 'seg': 1, 'ry': math.pi * 0.5, 'seed': seed + 16})
    rbox(mb, -103.6, 300, 90, 5.4, 46, 20, 'stone_pale', pale,
         {'round': 0.3, 'seg': 1, 'ry': math.pi * 0.5, 'seed': seed + 17, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})

    # Wing A wall (along +X from the pier to x ~196), intact near the corner, broken at the far end.
    for row in range(2):
        cy = 14 + 42 + row * 84
        for bi, bx in enumerate((-56.0, 22.0, 100.0, 170.0)):
            broken = bi >= 2
            bh = 80 if not broken else (62 if bi == 2 else 44)
            _stone_course_block(mb, bx, cy - (80 - bh) * 0.5, 90, 68, bh, 42, row,
                                seed + 20 + row * 4 + bi, tint=STONE_TINT if bi % 2 == 0 else mul_col(STONE_TINT, 0.95),
                                rz=(0.0 if not broken else (0.06 if bi == 2 else 0.12)), noise=(0.55 if not broken else 0.8))
            if not broken:
                _stone_course_block(mb, bx, cy, 113, 54, 74, 10, row, seed + 50 + row * 4 + bi, tint=pale, noise=0.6)
                _stone_course_block(mb, bx, cy, 67, 54, 74, 10, row, seed + 60 + row * 4 + bi, tint=pale, noise=0.6)
    rbox(mb, -44, 182, 90, 120, 13, 62, 'stone_pale', pale,
         {'round': 0.32, 'seg': 2, 'noise': 0.35, 'seed': seed + 70, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    for mx in (-84.0, -4.0):
        rbox(mb, mx, 200, 90, 40, 26, 76, 'stone', STONE_TINT,
             {'round': 0.34, 'seg': 2, 'noise': 0.45, 'seed': seed + 72 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.75)})
        rbox(mb, mx, 215, 90, 42, 6, 78, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'seed': seed + 76 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.35)})
        ball(mb, mx, 218.4, 90, 3.6, 3.6, 3.6, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})

    # Wing B wall (along -Z from the pier to z ~-240), intact near the corner, broken at the far end.
    for row in range(2):
        cy = 14 + 42 + row * 84
        for bi, bz in enumerate((-202.0, -130.0, -58.0, 8.0)):
            broken = bi <= 1
            bh = 80 if not broken else (56 if bi == 1 else 36)
            _stone_course_block(mb, -155, cy - (80 - bh) * 0.5, bz, 42, bh, 68, row,
                                seed + 90 + row * 4 + bi, tint=STONE_TINT if bi % 2 == 0 else mul_col(STONE_TINT, 0.95),
                                rx=(0.0 if not broken else (0.07 if bi == 1 else 0.14)), noise=(0.55 if not broken else 0.85))
            if not broken:
                _stone_course_block(mb, -155, cy, bz, 10, 74, 54, row, seed + 120 + row * 4 + bi, tint=pale, noise=0.6)
                _stone_course_block(mb, -155, cy, bz, 10, 74, 54, row, seed + 130 + row * 4 + bi, tint=pale, noise=0.6)
    rbox(mb, -155, 182, -152, 62, 13, 130, 'stone_pale', pale,
         {'round': 0.32, 'seg': 2, 'noise': 0.35, 'seed': seed + 140, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    for mz in (-104.0, -192.0):
        rbox(mb, -155, 200, mz, 76, 26, 40, 'stone', STONE_TINT,
             {'round': 0.34, 'seg': 2, 'noise': 0.45, 'seed': seed + 142 + int(mz), 'uv_rect': (0.0, 1.0, 0.0, 0.75)})
        rbox(mb, -155, 215, mz, 78, 6, 42, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'seed': seed + 146 + int(mz), 'uv_rect': (0.0, 1.0, 0.0, 0.35)})
        ball(mb, -155, 218.4, mz, 3.6, 3.6, 3.6, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})

    # Fallen chunks and rubble on the plinth near the broken ends.
    rbox(mb, 140, 34, 104, 40, 24, 34, 'stone', STONE_TINT,
         {'round': 0.4, 'seg': 2, 'noise': 0.7, 'ry': 0.4, 'seed': seed + 160, 'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    rbox(mb, -166, 27, -212, 34, 18, 30, 'stone_pale', pale,
         {'round': 0.4, 'seg': 1, 'noise': 0.6, 'rx': 0.3, 'seed': seed + 162, 'uv_rect': (0.0, 1.0, 0.5, 0.75)})
    for i, (rx, ry, rz, rr) in enumerate(((160.0, 20, 70, 10), (176.0, 16, 128, 8), (-176, 16, -226, 9), (-130, 16, -226, 8), (-60, 16, 138, 9), (30, 16, 138, 8))):
        rock_blob(mb, rx, ry, rz, rr, rr * 0.7, rr, STONE_TINT if i % 2 == 0 else pale, seed + 165 + i)

    # Moss, ivy, tufts and flowers.
    moss_patch(mb, -155, 360, 90, 30, 20, seed=seed + 171, n=5)
    moss_patch(mb, -40, 15, 104, 18, 10, seed=seed + 172, n=3)
    moss_patch(mb, -168, 15, -150, 12, 18, seed=seed + 173, n=3)
    ivy_patch(mb, [(-110, 290, 141), (-112, 230, 142), (-116, 170, 142)], seed=seed + 175, r=4.4)
    ivy_patch(mb, [(-206, 240, 114), (-203, 170, 110), (-205, 80, 110)], seed=seed + 176, r=4.0)
    ivy_patch(mb, [(-155, 60, -238), (-155, 140, -236)], seed=seed + 177, r=3.8)
    for i in range(3):
        tuft(mb, -206 + i * 30, 14, 136 - (i % 2) * 84, h=12.0 + 3.0 * hsh(seed + i, 3), seed=seed + 180 + i, blades=4)
        flower(mb, -206 + i * 30, 14, 130, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 190 + i)
    tuft(mb, -196, 14, -244, h=13.0, seed=seed + 193, blades=4)
    flower(mb, -155, 14, -244, h=11.0, col=(0.98, 0.8, 1.0), seed=seed + 194)


def build_pillar_tall(mb):
    seed = 531
    pale = STONE_PALE_TINT
    # Stepped square plinth and drum.
    rbox(mb, 0, 7, 0, 116, 14, 116, 'stone', STONE_DARK_TINT,
         {'round': 0.32, 'seg': 2, 'noise': 0.6, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, 0, 23, 0, 104, 18, 104, 'stone_pale', pale,
         {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.56)})
    lathe(mb, 0, 0, [(30, 38.0, 0.9), (33, 40.6, 1.0), (38, 40.0, 0.97), (44, 38.0, 1.0), (58, 35.4, 1.0), (64, 33.0, 0.95)],
          12, 'stone', STONE_TINT, {'uv_rect': (0.0, 1.0, 0.0, 0.6)})
    # Fluted shaft with two carved ring bands.
    lathe(mb, 0, 0, [(60, 31.8, 0.94), (90, 30.6, 1.0), (160, 28.8, 0.98), (240, 26.4, 1.0), (330, 24.4, 0.98), (370, 23.2, 0.95)],
          12, 'stone', STONE_TINT, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for k in range(12):
        a = TAU * k / 12 + TAU / 24
        rr = 27.6
        pole(mb, (math.cos(a) * rr, 66, math.sin(a) * rr), (math.cos(a) * rr * 0.84, 362, math.sin(a) * rr * 0.84),
             2.6, 1.8, 'stone', mul_col(pale, 0.95), {'sides': 5, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 4 + k})
    for yy, rr, tube in ((190.0, 27.6, 4.8), (294.0, 24.4, 4.2)):
        ring(mb, 0, yy, 0, rr, tube, axis=(0, 1, 0), cell='stone_pale', col=pale, opts={'segs': 12, 'tubes': 5})
    # Capital: stepped rounded slab and abacus.
    lathe(mb, 0, 0, [(364, 23.2, 0.95), (371, 27.0, 1.0), (380, 31.6, 1.0), (388, 35.0, 0.96)], 12, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    rbox(mb, 0, 386, 0, 92, 16, 92, 'stone_pale', pale,
         {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 11, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    rbox(mb, 0, 396, 0, 98, 8, 98, 'stone_pale', mul_col(pale, 1.0),
         {'round': 0.32, 'seg': 1, 'seed': seed + 13, 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
    # Broken crown chunk.
    rbox(mb, 12, 413, 10, 40, 24, 44, 'stone', STONE_TINT,
         {'round': 0.4, 'seg': 2, 'noise': 0.75, 'rx': 0.16, 'ry': 0.2, 'rz': 0.24, 'seed': seed + 15, 'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    ball(mb, -18, 402, -12, 6.0, 4.4, 6.0, 'stone_pale', pale, {'sides': 7, 'rings': 4})
    # Rubble rocks and moss/ivy/tufts.
    for i, (rx, rz, rr) in enumerate(((40.0, 44.0, 12.0), (38.0, -42.0, 11.0), (-44.0, 40.0, 10.0), (-40.0, -42.0, 9.0))):
        rock_blob(mb, rx, 14 + rr * 0.25, rz, rr, rr * 0.72, rr, STONE_TINT if i % 2 == 0 else pale, seed + 161 + i)
    moss_patch(mb, -30, 30, 36, 16, 10, seed=seed + 171, n=3)
    moss_patch(mb, 34, 14, -44, 14, 8, seed=seed + 172, n=2)
    ivy_patch(mb, [(4, 48, 32), (-2, 130, 30), (2, 240, 26), (-1, 340, 25)], seed=seed + 175, r=3.6)
    ivy_patch(mb, [(-30, 200, 20), (-32, 290, 16)], seed=seed + 176, r=3.2)
    for i in range(3):
        tuft(mb, -48 + i * 32, 14, 46 - (i % 2) * 92, h=12.0 + 3.0 * hsh(seed + i, 3), seed=seed + 180 + i, blades=4)
    flower(mb, -40, 14, -40, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 190)
    flower(mb, 30, 14, 46, h=9.0, col=(0.98, 0.8, 1.0), seed=seed + 191)


def build_pillar_short(mb):
    seed = 541
    pale = STONE_PALE_TINT
    rbox(mb, 0, 7, 0, 156, 14, 156, 'stone', STONE_DARK_TINT,
         {'round': 0.32, 'seg': 2, 'noise': 0.6, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, 0, 20, 0, 140, 16, 140, 'stone_pale', pale,
         {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.56)})
    lathe(mb, 0, 0, [(28, 41.0, 0.9), (32, 43.8, 1.0), (38, 43.0, 0.97), (48, 40.4, 1.0), (60, 37.4, 1.0), (66, 35.0, 0.95)],
          12, 'stone', STONE_TINT, {'uv_rect': (0.0, 1.0, 0.0, 0.6)})
    lathe(mb, 0, 0, [(62, 36.0, 0.94), (90, 35.0, 1.0), (160, 33.4, 0.98), (250, 31.2, 1.0), (256, 30.0, 0.95)],
          12, 'stone', STONE_TINT, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for k in range(12):
        a = TAU * k / 12 + TAU / 24
        rr = 32.2
        pole(mb, (math.cos(a) * rr, 66, math.sin(a) * rr), (math.cos(a) * rr * 0.87, 254, math.sin(a) * rr * 0.87),
             2.4, 1.8, 'stone', mul_col(pale, 0.95), {'sides': 5, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 4 + k})
    ring(mb, 0, 158, 0, 34.2, 4.4, axis=(0, 1, 0), cell='stone_pale', col=pale, opts={'segs': 12, 'tubes': 5})
    lathe(mb, 0, 0, [(254, 30.0, 0.95), (260, 34.4, 1.0), (267, 40.0, 1.0), (272, 42.0, 0.96)], 12, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    rbox(mb, 0, 271, 0, 96, 16, 96, 'stone_pale', pale,
         {'round': 0.35, 'seg': 2, 'noise': 0.4, 'seed': seed + 11, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    rbox(mb, 0, 282, 0, 100, 7, 100, 'stone_pale', pale,
         {'round': 0.32, 'seg': 1, 'seed': seed + 13, 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
    rbox(mb, 10, 296, 8, 60, 26, 56, 'stone', STONE_TINT,
         {'round': 0.4, 'seg': 2, 'noise': 0.7, 'rx': 0.18, 'ry': 0.25, 'rz': 0.24, 'seed': seed + 15, 'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    ball(mb, -22, 286, -10, 6.4, 4.8, 6.4, 'stone_pale', pale, {'sides': 7, 'rings': 4})
    for i, (rx, rz, rr) in enumerate(((50.0, 44.0, 11.0), (-48.0, 42.0, 10.0), (44.0, -48.0, 9.0), (-46.0, -44.0, 8.0))):
        rock_blob(mb, rx, 14 + rr * 0.25, rz, rr, rr * 0.72, rr, STONE_TINT if i % 2 == 0 else pale, seed + 161 + i)
    moss_patch(mb, -32, 26, 44, 16, 10, seed=seed + 171, n=3)
    moss_patch(mb, 36, 14, -52, 14, 8, seed=seed + 172, n=2)
    ivy_patch(mb, [(4, 44, 35), (-2, 120, 33), (2, 220, 30)], seed=seed + 175, r=3.6)
    ivy_patch(mb, [(-32, 180, 25), (-34, 240, 22)], seed=seed + 176, r=3.2)
    for i in range(3):
        tuft(mb, -58 + i * 38, 14, 54 - (i % 2) * 104, h=12.0 + 3.0 * hsh(seed + i, 3), seed=seed + 180 + i, blades=4)
    flower(mb, -48, 14, -52, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 190)
    flower(mb, 38, 14, 56, h=9.0, col=(0.98, 0.8, 1.0), seed=seed + 191)


def _arch_wedge(mb, cx, cy, cz, Rc, radial, depth, a, tangential, row, tint, seed, roundf=0.3, noise=0.25):
    """One radial wedge of an arch ring: tangential along local X, radial along Y."""
    v0 = row * 0.25
    rbox(mb, cx + Rc * math.cos(a), cy + Rc * math.sin(a), cz, tangential, radial, depth,
         'stone', tint, {'round': roundf, 'seg': 2, 'rz': a + math.pi * 0.5, 'noise': noise, 'seed': seed,
                         'uv_rect': (0.0, 1.0, v0, v0 + 0.25)})


def build_ruin_arch(mb):
    """Ruined stone gateway arch: one intact pier, one crumbled, broken ring crown."""
    seed = 551
    pale = STONE_PALE_TINT
    pal = [STONE_TINT, mul_col(STONE_TINT, 0.94), pale, mul_col(STONE_TINT, 0.96)]

    for sx in (-1.0, 1.0):
        px = sx * 78.0
        # Plinth, step and masonry courses (4 on the intact left pier, 3 on the broken right pier).
        rbox(mb, px, 6, 0, 64, 12, 68, 'stone', STONE_DARK_TINT,
             {'round': 0.35, 'seg': 2, 'noise': 0.55, 'seed': seed + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
        rbox(mb, px, 13.5, 0, 56, 4, 60, 'stone_pale', pale,
             {'round': 0.3, 'seg': 2, 'noise': 0.3, 'seed': seed + 2 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        courses = 4 if sx < 0 else 3
        for c in range(courses):
            cy = 14 + 18 + c * 38
            _stone_course_block(mb, px, cy, 0, 44, 36, 36, c % 4, seed + 4 + c + (0 if sx < 0 else 9),
                                tint=pal[(c + (0 if sx < 0 else 2)) % 4], noise=0.45)
            # shallow protruding face blocks for depth
            _stone_course_block(mb, px + 3.0 * (hsh(seed + c, 3) - 0.5), cy, 21, 32, 30, 8, c % 4,
                                seed + 40 + c + (0 if sx < 0 else 5), tint=pale, noise=0.4)
            _stone_course_block(mb, px + 3.0 * (hsh(seed + c, 5) - 0.5), cy, -21, 32, 30, 8, c % 4,
                                seed + 60 + c + (0 if sx < 0 else 5), tint=pale, noise=0.4)
        if sx < 0:
            # intact pier cap
            rbox(mb, px, 160, 0, 54, 12, 54, 'stone_pale', pale,
                 {'round': 0.35, 'seg': 2, 'noise': 0.3, 'seed': seed + 11, 'uv_rect': (0.0, 1.0, 0.0, 0.44)})
            ball(mb, px, 168.6, 0, 5.2, 4.4, 5.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
            moss_patch(mb, px - 8, 167, 0, 20, 16, seed=seed + 21, n=4)
        else:
            # broken pier top: tilted cap chunk and a tumbled block
            rbox(mb, px + 4, 132, 0, 40, 22, 44, 'stone', mul_col(pale, 0.96),
                 {'round': 0.4, 'seg': 2, 'noise': 0.65, 'rx': 0.12, 'ry': 0.18, 'rz': -0.2, 'seed': seed + 12,
                  'uv_rect': (0.0, 1.0, 0.25, 0.5)})
            rbox(mb, px + 38, 14, 36, 32, 20, 36, 'stone', pal[1],
                 {'round': 0.4, 'seg': 2, 'noise': 0.65, 'rx': 0.26, 'ry': 0.5, 'rz': 0.24, 'seed': seed + 13,
                  'uv_rect': (0.0, 1.0, 0.5, 0.75)})

    # Semicircular ring of wedge voussoirs, broken near the top-right (wedges 5, 6 fallen away).
    yc = 164.0
    for i in range(9):
        if i == 5 or i == 6:
            continue
        a = (i + 0.5) * math.pi / 9.0
        _arch_wedge(mb, 0.0, yc, 0.0, 78.0, 20.0, 48.0, a, 27.2, i % 4,
                    pal[(i + 1) % 4], seed + 70 + i, roundf=0.34, noise=0.25)
    # Keystone boss at the crown with a golden seal.
    rbox(mb, 0, 246, 0, 32, 26, 56, 'stone_pale', pale,
         {'round': 0.42, 'seg': 2, 'noise': 0.2, 'seed': seed + 90, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    ball(mb, 0, 246, 29.0, 5.6, 5.6, 2.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # Cracked fallen wedge and fallen blocks around the broken side.
    rbox(mb, 96, 196, 22, 26, 18, 42, 'stone', pal[2],
         {'round': 0.35, 'seg': 2, 'noise': 0.6, 'rx': 0.3, 'ry': 0.4, 'rz': 0.5, 'seed': seed + 91,
          'uv_rect': (0.0, 1.0, 0.5, 0.75)})
    rbox(mb, 120, 16, 40, 30, 16, 32, 'stone', pal[1],
         {'round': 0.4, 'seg': 2, 'noise': 0.6, 'rx': 0.22, 'ry': 0.6, 'rz': 0.28, 'seed': seed + 92,
          'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    for i, (rx, ry_, rz, rr) in enumerate(((-116.0, 12, 44, 12.0), (116.0, 10, 34, 10.0), (90.0, 9, 48, 7.0), (-126.0, 10, -38, 9.0), (126.0, 9, -36, 8.0))):
        rock_blob(mb, rx, ry_, rz, rr, rr * 0.68, rr * 0.9, STONE_TINT if i % 2 == 0 else pale, seed + 95 + i)

    # Moss, ivy, grass tufts and flowers.
    moss_patch(mb, -78, 167, 0, 20, 14, seed=seed + 121, n=4)
    moss_patch(mb, -100, 13, 8, 26, 12, seed=seed + 122, n=3)
    moss_patch(mb, -8, 252, 2, 12, 14, seed=seed + 123, n=3)
    ivy_patch(mb, [(-78, 205, 24.8), (-76, 150, 25.6), (-74, 80, 25.8), (-80, 20, 27)], seed=seed + 131, r=4.4)
    ivy_patch(mb, [(-98, 150, 21), (-100, 80, 22)], seed=seed + 132, r=3.8)
    ivy_patch(mb, [(22, 232, 20), (20, 196, 20)], seed=seed + 133, r=3.6)
    tuft(mb, -88, 168, 18, h=14.0, seed=seed + 141, blades=5)
    tuft(mb, -8, 253, 22, h=15.0, seed=seed + 142, blades=5)
    tuft(mb, -116, 14, 60, h=12.0, seed=seed + 143, blades=4)
    flower(mb, -100, 13, -10, h=11.0, col=(1.0, 0.86, 0.58), seed=seed + 151)
    flower(mb, -60, 13, 26, h=10.0, col=(0.98, 0.8, 1.0), seed=seed + 152)
    flower(mb, 118, 12, -14, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 153)


def build_road_arch(mb):
    """Roadside stone arch with tall fluted piers and a deep semicircular span."""
    seed = 561
    pale = STONE_PALE_TINT
    springY = 196.0
    archR = 96.0
    ringT = 10.0
    depth = 36.0

    # Tall piers at +/-104.
    for sx in (-1.0, 1.0):
        px = sx * 104.0
        rbox(mb, px, 20, 0, 42, 40, 46, 'stone', mul_col(STONE_TINT, 0.94),
             {'round': 0.5, 'seg': 2, 'noise': 0.5, 'seed': seed + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
        rbox(mb, px, 43, 0, 32, 8, 38, 'stone_pale', pale,
             {'round': 0.4, 'seg': 2, 'noise': 0.3, 'seed': seed + 2 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.42)})
        # Shaft: tapered lathe with fluted ribs around it.
        lathe(mb, px, 0, [(46, 15.6, 0.92), (48, 15.8, 0.98), (80, 14.6, 1.0), (130, 13.4, 0.98), (170, 12.6, 1.0),
                          (176, 13.2, 0.96)], 10, 'stone', STONE_TINT, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        for k in range(8):
            a = TAU * k / 8 + TAU / 16
            rb = 14.4
            rt = 11.8
            pole(mb, (px + math.cos(a) * rb, 50, math.sin(a) * rb), (px + math.cos(a) * rt, 168, math.sin(a) * rt),
                 2.2, 1.5, 'stone', mul_col(pale, 0.92), {'sides': 5, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 5 + k})
        # Ring band and capital block.
        lathe(mb, px, 0, [(174, 14.0, 0.92), (176, 16.2, 1.0), (184, 16.0, 1.0), (191, 14.8, 0.92)], 10, 'stone_pale', pale,
              {'uv_rect': (0.0, 1.0, 0.0, 0.45)})
        rbox(mb, px, 196, 0, 36, 10, 38, 'stone_pale', pale,
             {'round': 0.4, 'seg': 2, 'noise': 0.3, 'seed': seed + 9 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
        moss_patch(mb, px, 201, 0, 13, 10, seed=seed + 11 + int(sx), n=2)
        ball(mb, px, 204.6, 0, 4.2, 3.4, 4.2, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})

    # Semicircular span: 11 wedge voussoirs between rI 84 and rO 108.
    Rc = archR - ringT * 0.5
    for i in range(11):
        a = (i + 0.5) * math.pi / 11.0
        _arch_wedge(mb, 0.0, springY, 0.0, Rc, ringT, depth, a, Rc * math.pi / 11.0, i % 4,
                    mul_col(pale, 0.97) if i % 3 == 0 else STONE_TINT, seed + 30 + i, roundf=0.35, noise=0.22)
    # Crown keystone projecting proud of the ring.
    rbox(mb, 0, springY + archR + 1, 0, 30, 34, 41, 'stone_pale', pale,
         {'round': 0.45, 'seg': 2, 'noise': 0.2, 'seed': seed + 71, 'uv_rect': (0.0, 1.0, 0.0, 0.52)})
    ball(mb, 0, springY + archR + 1, 20.9, 5.4, 5.4, 2.4, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    moss_patch(mb, 0, springY + archR + 17, 0, 14, 11, seed=seed + 73, n=3)
    tuft(mb, 6, springY + archR + 14, 8, h=13.0, seed=seed + 74, blades=4)
    # Moss cushions on the arch shoulders.
    for w in (3, 7):
        a = (w + 0.5) / 11.0 * math.pi
        mx = math.cos(a) * 106.0
        my = springY + math.sin(a) * 106.0
        moss_patch(mb, mx, my + 1.5, 0, 11, 9, seed=seed + 80 + w, n=2)
        tuft(mb, mx - 2, my + 4, 8, h=12.0, seed=seed + 85 + w, blades=4)
    # Ivy trailing down the pier faces.
    ivy_patch(mb, [(-68, 274, 19.2), (-74, 236, 19.0), (-78, 180, 18.6), (-80, 120, 17.6), (-82, 60, 16.6)], seed=seed + 91, r=4.2)
    ivy_patch(mb, [(70, 271, 19.2), (74, 230, 19.0), (78, 170, 18.4)], seed=seed + 92, r=4.0)
    ivy_patch(mb, [(100, 170, 15.0), (102, 110, 15.6), (104, 60, 17.2)], seed=seed + 93, r=3.6)

    # Rubble around the footings.
    for i, (rx, ry_, rz, rr) in enumerate(((-131.0, 12, 16, 8.6), (131.0, 11, -16, 8.6), (-116.0, 8, -22, 6.0), (118.0, 8, 22, 6.0))):
        rock_blob(mb, rx, ry_, rz, rr, rr * 0.7, rr * 0.86, STONE_TINT if i % 2 == 0 else pale, seed + 101 + i)
    moss_patch(mb, -131, 20, 16, 8, 7, seed=seed + 111, n=2)
    tuft(mb, 128, 19, -20, h=14.0, seed=seed + 113, blades=5)
    flower(mb, -96, 40, 18, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 115)
    flower(mb, 96, 40, -18, h=10.0, col=(0.98, 0.8, 1.0), seed=seed + 116)
    tuft(mb, -122, 4, 24, h=13.0, seed=seed + 117, blades=4)


def build_lookout_ruin(mb):
    """Hilltop lookout ruin: tiered round plinth ringed by broken wall stubs around
    a central ember pedestal and a tall pennant pole (ember bed at y~66)."""
    seed = 571
    pale = STONE_PALE_TINT
    stone_t = STONE_TINT

    # Three stepped circular plinth tiers (lathes with rounded rims).
    lathe(mb, 0, 0, [(0, 108.0, 0.88), (3, 107.4, 0.95), (7, 105.4, 1.0), (9.6, 104.0, 1.0), (10.6, 105.4, 1.02),
                     (12.2, 104.0, 0.95), (12.4, 101.4, 0.9)], 14, 'stone', STONE_DARK_TINT,
          {'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    lathe(mb, 0, 0, [(10, 88.0, 0.92), (11.4, 88.2, 0.97), (14.6, 86.8, 1.0), (16.8, 85.8, 1.0), (17.8, 87.4, 1.02),
                     (19.4, 86.0, 0.95), (19.6, 84.2, 0.9)], 14, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.6)})
    lathe(mb, 0, 0, [(17, 66.0, 0.92), (18.4, 65.9, 0.97), (21, 64.8, 1.0), (23, 63.8, 1.0), (24, 65.2, 1.02),
                     (25.4, 64.0, 0.96), (25.6, 62.4, 0.9)], 14, 'stone', stone_t,
          {'uv_rect': (0.0, 1.0, 0.0, 0.84)})

    # Six broken wall stubs around the rim (a doorway gap faces local -X).
    wall_angles = [0.4, 1.185, 1.97, 4.327, 5.112, 5.898]
    wall_h = [38.0, 62.0, 48.0, 52.0, 70.0, 42.0]
    pal = [STONE_TINT, pale, mul_col(STONE_TINT, 0.95), mul_col(STONE_TINT, 0.9)]
    base_y = 19.6
    for i, (a, hh) in enumerate(zip(wall_angles, wall_h)):
        wx = math.cos(a) * 70.0
        wz = math.sin(a) * 70.0
        ry = -a + math.pi * 0.5
        col = pal[i % len(pal)]
        rbox(mb, wx, base_y + hh * 0.5, wz, 44, hh, 26, 'stone', col,
             {'round': 0.42, 'seg': 2, 'noise': 0.5, 'ry': ry, 'seed': seed + 10 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.92)})
        # protruding outer face blocks
        ox = math.cos(a) * 83.2
        oz = math.sin(a) * 83.2
        for c in range(2):
            cy = base_y + 10 + c * 20 + (hh - 20) * 0.4
            rbox(mb, ox, cy, oz, 36, 16, 5, 'stone_pale', pale,
                 {'round': 0.35, 'seg': 2, 'noise': 0.4, 'ry': ry, 'seed': seed + 20 + i * 2 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.38)})
        # rounded broken cap disc
        rbox(mb, wx, base_y + hh + 1.6, wz, 46, 9, 27, 'stone_pale', pale,
             {'round': 0.45, 'seg': 2, 'noise': 0.5, 'ry': ry, 'seed': seed + 30 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        moss_patch(mb, wx, base_y + hh + 5.4, wz, 13, 9, seed=seed + 40 + i, n=2)
        tuft(mb, wx + math.sin(a) * 8, base_y + hh + 5, wz - math.cos(a) * 8, h=12.0 + i * 1.6, seed=seed + 50 + i, blades=4)
        # moss on the outer wall face
        moss_patch(mb, math.cos(a) * 84.6, base_y + hh * 0.35, math.sin(a) * 84.6, 7, 5, seed=seed + 60 + i, n=2)
        # rubble at the wall foot
        rock_blob(mb, wx + math.cos(a + 1.4) * 9.0, base_y + 2.4, wz + math.sin(a + 1.4) * 9.0, 7.4, 5.6, 6.6,
                  STONE_TINT if i % 2 == 0 else pale, seed + 70 + i)
        # merlon on the taller stubs
        if hh > 50:
            rbox(mb, wx, base_y + hh + 10.0, wz, 15, 16, 24, 'stone', pal[(i + 1) % len(pal)],
                 {'round': 0.4, 'seg': 2, 'noise': 0.4, 'ry': ry, 'seed': seed + 80 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, wx, base_y + hh + 19.0, wz, 17, 4.4, 26, 'stone_pale', pale,
                 {'round': 0.35, 'seg': 1, 'noise': 0.3, 'ry': ry, 'seed': seed + 90 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.35)})
            moss_patch(mb, wx, base_y + hh + 21.6, wz, 8, 6, seed=seed + 95 + i, n=2)

    # Central pedestal with a glowing ember bowl (ember bed ~ y 66, flame anchor 66).
    rbox(mb, 0, 32.2, 0, 38, 14, 38, 'stone', pale,
         {'round': 0.46, 'seg': 2, 'noise': 0.3, 'seed': seed + 101, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    lathe(mb, 0, 0, [(38.5, 13.6, 0.94), (44, 12.8, 1.0), (50, 12.2, 0.98), (56, 12.4, 1.0), (60, 13.4, 0.96)], 10, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    # bowl
    lathe(mb, 0, 0, [(57.0, 16.6, 0.92), (60.0, 22.8, 1.0), (63.6, 24.6, 0.98), (66.0, 24.2, 0.94), (66.6, 23.6, 0.9)], 14, 'stone', stone_t,
          {'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    disc(mb, 0, 66.2, 0, 22.8, 'glass', (1.0, 0.58, 0.24), 14)
    disc(mb, 0, 67.4, 0, 10.6, 'glass', (1.0, 0.86, 0.38), 10)
    for k in range(3):
        ea = k * 2.1 + 0.6
        ball(mb, math.cos(ea) * 12.0, 67.2, math.sin(ea) * 12.0, 3.4, 2.8, 3.4, 'glass',
             (1.0, 0.72, 0.3) if k % 2 == 0 else (1.0, 0.84, 0.4), {'sides': 6, 'rings': 3})
    ring(mb, 0, 66.6, 0, 23.8, 1.9, axis=(0, 1, 0), cell='gold', col=GOLD_TINT, opts={'segs': 12, 'tubes': 5})
    # iron poker resting across the bowl rim
    pole(mb, (-26, 68.8, 9.0), (26, 68.2, -9.0), 2.3, 2.0, 'iron', mul_col(IRON_TINT, 0.5),
         {'sides': 6, 'rings': 2, 'seed': seed + 115})
    ball(mb, -26.8, 68.9, 9.3, 3.0, 3.0, 3.0, 'iron', mul_col(IRON_TINT, 0.45), {'sides': 6, 'rings': 3})
    ball(mb, 26.8, 68.1, -9.3, 2.6, 2.6, 2.6, 'iron', mul_col(IRON_TINT, 0.45), {'sides': 6, 'rings': 3})

    # Tall timber pennant pole with two crimson banners and a golden finial.
    pole(mb, (68, 22, 0), (68, 222, 0), 4.4, 3.0, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 120})
    ball(mb, 68, 23.4, 0, 5.6, 5.6, 5.6, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
    ball(mb, 68, 222.6, 0, 4.2, 4.2, 4.2, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
    pole(mb, (68, 224, 0), (68, 238.4, 0), 2.0, 1.2, 'iron', mul_col(IRON_TINT, 0.8),
         {'sides': 6, 'rings': 2, 'seed': seed + 123})
    ball(mb, 68, 240.8, 0, 4.8, 4.8, 4.8, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pennant(mb, 68, 202, 0.0, 36.0, 16.0, (0.86, 0.34, 0.26), seed=seed + 125, dirx=1.0)
    pennant(mb, 68, 188, 0.0, 28.0, 12.0, (0.76, 0.3, 0.24), seed=seed + 126, dirx=1.0)
    ball(mb, 88.0, 198.0, 2.2, 4.8, 4.8, 1.4, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    ball(mb, 88.0, 198.0, 3.1, 2.2, 2.2, 0.9, 'glass', (1.0, 0.7, 0.5), {'sides': 6, 'rings': 3})

    # Moss cushions and rubble on the tiers.
    moss_patch(mb, -34, 21.6, 38, 12, 9, seed=seed + 130, n=3)
    moss_patch(mb, 36, 21.2, -32, 10, 8, seed=seed + 131, n=3)
    moss_patch(mb, 77, 10.4, 52, 10, 8, seed=seed + 132, n=3)
    moss_patch(mb, -72, 10.4, 56, 9, 7, seed=seed + 133, n=2)
    moss_patch(mb, -80, 17.8, -36, 8, 6, seed=seed + 134, n=2)
    rock_blob(mb, -58, 17.4, -36, 9, 8, 9, STONE_TINT, seed + 135)
    rock_blob(mb, 56, 16.4, 40, 8, 7, 8, pale, seed + 136)
    rock_blob(mb, -88, 11.4, 20, 6, 5.4, 6, pale, seed + 137)
    tuft(mb, -88, 16.8, 22, h=13.0, seed=seed + 138, blades=4)
    tuft(mb, 86, 16.2, -30, h=12.0, seed=seed + 139, blades=4)
    tuft(mb, -44, 24.0, 44, h=12.0, seed=seed + 140, blades=4)
    flower(mb, -36, 20.4, -40, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 141)
    flower(mb, 30, 20.4, 46, h=10.0, col=(0.98, 0.8, 1.0), seed=seed + 142)

    # Wooden ladder leaning against the north-east wall stub (angle 0.4).
    la = 0.4
    ca, sa = math.cos(la), math.sin(la)
    tang = (-sa, ca)
    p0 = (math.cos(la) * 92.0, 12.2, math.sin(la) * 92.0)
    p1 = (math.cos(la) * 82.2, 86.0, math.sin(la) * 82.2)
    def _lpt(base, top, t, side):
        offx = tang[0] * 2.8 * side
        offz = tang[1] * 2.8 * side
        return (base[0] + (top[0] - base[0]) * t + offx, base[1] + (top[1] - base[1]) * t, base[2] + (top[2] - base[2]) * t + offz)
    for side in (-1.0, 1.0):
        a0 = _lpt(p0, p1, 0.0, side)
        a1 = _lpt(p0, p1, 1.0, side)
        pole(mb, a0, a1, 2.6, 2.1, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 150 + int(side)})
        ball(mb, a1[0], a1[1], a1[2], 3.2, 3.2, 3.2, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})
    for t in (0.18, 0.34, 0.5, 0.66, 0.82):
        r0 = _lpt(p0, p1, t, -1.0)
        r1 = _lpt(p0, p1, t, 1.0)
        pole(mb, r0, r1, 1.9, 1.9, 'timber', TIMBER_LIGHT_TINT,
             {'sides': 5, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 160 + int(t * 100)})


# =====================================================================
#  Bridges and town walls
# =====================================================================
def build_bridge_river(mb):
    """Great stone river bridge: shallow segmental arch, cambered stone deck,
    parapets with newel posts, abutment pedestals and sloped ramps.

    Authored in the GEO local frame of `buildBridgeMesh` (origin at the bridge
    deck height h; deck crown at y 4.9, springing at y -30, ramps at x +/-422).
    The lowest piers/rocks reach y ~ -63, so JS places the instance at
    `_bridgeH - baseDepth`."""
    seed = 591
    pale = STONE_PALE_TINT
    halfL = 330.0
    deckHalf = 54.0
    deckBottom = -0.6
    archHalf = 155.0
    rise = 21.0
    springY = -30.0
    crownY = springY + rise
    R = (archHalf * archHalf + rise * rise) / (2.0 * rise)
    cyA = crownY - R
    theta = math.acos((R - rise) / R)
    ringT = 10.0
    a0 = math.pi * 0.5 - theta
    a1 = math.pi * 0.5 + theta
    ring_depth = 112.0
    pal = [mul_col(pale, 0.97), mul_col(pale, 0.92), pale, mul_col(STONE_TINT, 0.96)]

    # --- arch ring (13 voussoirs, protruding slightly beyond the spandrel faces)
    Rc = R - ringT * 0.5
    count = 13
    delta = (a1 - a0) / count
    for w in range(count):
        a = a0 + delta * (w + 0.5)
        _arch_wedge(mb, 0.0, cyA, 0.0, Rc, ringT, ring_depth, a, Rc * delta, w % 4,
                    pal[w % 4], seed + 10 + w, roundf=0.28, noise=0.18)
    # Keystone boss projecting at the crown.
    rbox(mb, 0, crownY - 4.0, 0, 26, 10, 118, 'stone_pale', pale,
         {'round': 0.4, 'seg': 2, 'noise': 0.25, 'seed': seed + 41, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    ball(mb, 0, crownY - 4.0, 58.6, 4.6, 4.6, 1.6, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})

    # --- spandrel faces above the ring, filling up to the deck underside
    spCols = [mul_col(pale, 0.95), mul_col(pale, 0.9), pale, mul_col(STONE_TINT, 0.94)]
    for sign in (-1.0, 1.0):
        for w in range(count):
            a = a0 + delta * (w + 0.5)
            y_ring = cyA + R * math.sin(a)
            h_sp = (deckBottom + 0.4) - y_ring
            if h_sp <= 0.6:
                continue
            radial_c = R + h_sp * 0.5
            _arch_wedge(mb, 0.0, cyA, sign * 52.0, radial_c, h_sp, 4.0, a, radial_c * delta, w % 4,
                        spCols[(w + (0 if sign < 0 else 1)) % 4], seed + 70 + w + (0 if sign < 0 else 30),
                        roundf=0.22, noise=0.2)

    # --- wing walls under the deck beyond the springing
    wingBot = springY - 6.0
    wingTop = deckBottom
    wingH = wingTop - wingBot
    wingMid = (wingTop + wingBot) * 0.5
    for sx in (-1.0, 1.0):
        for sign in (-1.0, 1.0):
            rbox(mb, sx * 242.5, wingMid, sign * 47.0, 173.0, wingH, 14.0, 'stone', spCols[(1 if sx > 0 else 2) + (0 if sign < 0 else 1)],
                 {'round': 0.34, 'seg': 2, 'noise': 0.3, 'seed': seed + 100 + int(sx) + int(sign),
                  'uv_rect': (0.0, 1.0, 0.0, 0.9)})
            # protruding face relief blocks
            for k in range(3):
                bx = sx * (190.0 + k * 55.0)
                rbox(mb, bx, wingMid + (hsh(seed + k, 3) - 0.5) * 6.0, sign * 54.5, 38.0, wingH * 0.44, 3.4,
                     'stone_pale', pale, {'round': 0.28, 'seg': 2, 'noise': 0.35, 'seed': seed + 110 + k + int(sx) * 3 + int(sign),
                                          'uv_rect': (0.0, 1.0, 0.0, 0.38)})
        # end faces closing the wings against the ramps
        rbox(mb, sx * 327.0, wingMid, 0, 6.0, wingH, 108.0, 'stone', mul_col(pale, 0.88),
             {'round': 0.28, 'seg': 1, 'noise': 0.25, 'seed': seed + 130 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
        # stone end cap slabs
        rbox(mb, sx * 324.0, 2.2, 0, 12.0, 6.0, 108.0, 'stone_pale', pale,
             {'round': 0.3, 'seg': 2, 'noise': 0.25, 'seed': seed + 135 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.42)})

    # --- piers below the springing, into the riverbed
    for sx in (-1.0, 1.0):
        rbox(mb, sx * archHalf, springY - 12.0, 0, 26.0, 24.0, 108.0, 'stone', mul_col(pale, 0.86),
             {'round': 0.36, 'seg': 2, 'noise': 0.3, 'seed': seed + 140 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
        rock_blob(mb, sx * archHalf, springY - 23.0, 0, 14.0, 9.0, 30.0, mul_col(STONE_TINT, 0.82), seed + 143 + int(sx))

    # --- cambered stone deck (six paver slabs): crown band + sloped edge bands
    slabN = 6
    slabW = (halfL * 2.0) / slabN
    crownYTop = 4.9
    edgeYTop = 3.8
    slope = math.atan2(crownYTop - edgeYTop, deckHalf - 34.0)
    for i in range(slabN):
        cx = -halfL + i * slabW + slabW * 0.5
        cc = pal[(i + 2) % len(pal)]
        rbox(mb, cx, crownYTop - 1.25, 0, slabW - 1.6, 2.5, 68.0, 'stone', cc,
             {'round': 0.22, 'seg': 1, 'noise': 0.14, 'seed': seed + 150 + i, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
        for sz in (-1.0, 1.0):
            rbox(mb, cx, (crownYTop + edgeYTop) * 0.5, sz * 44.0, slabW - 1.6, 0.9, 20.8, 'stone', pal[(i + 4 if sz < 0 else i + 1) % len(pal)],
                 {'round': 0.18, 'seg': 1, 'noise': 0.1, 'rx': sz * slope, 'seed': seed + 155 + i + int(sz), 'uv_rect': (0.0, 1.0, 0.25, 0.5)})
    # transverse paver seams
    for s in range(1, slabN):
        sx0 = -halfL + s * slabW
        rbox(mb, sx0, crownYTop + 0.05, 0, 1.6, 0.36, 68.0, 'stone', STONE_DARK_TINT,
             {'round': 0.1, 'seg': 1, 'seed': seed + 160 + s, 'uv_rect': (0.0, 1.0, 0.0, 0.2)})
        for sz in (-1.0, 1.0):
            rbox(mb, sx0, (crownYTop + edgeYTop) * 0.5 + 0.06, sz * 44.0, 1.6, 0.9, 20.8, 'stone', STONE_DARK_TINT,
                 {'round': 0.1, 'seg': 1, 'rx': sz * slope, 'seed': seed + 165 + s + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.2)})
    # stone cornice fascia under the deck edges (closes the underside between crown and wing top)
    for sz in (-1.0, 1.0):
        rbox(mb, 0, 1.4, sz * 53.6, 660.0, 5.2, 6.2, 'stone', mul_col(pale, 0.92),
             {'round': 0.26, 'seg': 2, 'noise': 0.18, 'seed': seed + 170 + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.5)})

    # --- parapets: rounded stone walls with newel posts and moss
    for sign in (-1.0, 1.0):
        pz = sign * 59.6
        rbox(mb, 0, 17.5, pz, 636.0, 27.0, 11.0, 'stone_pale', pale,
             {'round': 0.42, 'seg': 2, 'noise': 0.26, 'seed': seed + 180 + int(sign), 'uv_rect': (0.0, 1.0, 0.0, 0.62)})
        # parapet top mossy cap strip
        rbox(mb, 0, 32.4, pz, 630.0, 3.0, 10.0, 'stone_pale', mul_col(pale, 1.0),
             {'round': 0.34, 'seg': 1, 'noise': 0.18, 'seed': seed + 183 + int(sign), 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
        postXs = [-280.0, -168.0, -56.0, 56.0, 168.0, 280.0]
        for pi, px in enumerate(postXs):
            pole(mb, (px, 4.0, pz), (px, 38.0, pz), 7.2, 6.2, 'stone', mul_col(pale, 0.94),
                 {'sides': 8, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 190 + pi + int(sign)})
            rbox(mb, px, 41.0, pz, 20.0, 10.0, 20.0, 'stone_pale', pale,
                 {'round': 0.4, 'seg': 2, 'noise': 0.24, 'seed': seed + 195 + pi + int(sign), 'uv_rect': (0.0, 1.0, 0.0, 0.42)})
            ball(mb, px, 47.4, pz, 4.6, 4.2, 4.6, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
            if pi % 2 == 0:
                moss_patch(mb, px, 15.0, pz, 10.0, 6.0, seed=seed + 200 + pi + int(sign), n=2)
        moss_patch(mb, -120.0, 31.2, pz, 20.0, 5.0, seed=seed + 210 + int(sign), n=4)
        moss_patch(mb, 80.0, 31.2, pz, 16.0, 4.0, seed=seed + 213 + int(sign), n=3)
        tuft(mb, 104.0, 32.6, pz, h=15.0, seed=seed + 216 + int(sign), blades=5)
        tuft(mb, -224.0, 32.6, pz, h=13.0, seed=seed + 219 + int(sign), blades=4)
        flower(mb, -180.0, 32.6, pz, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 222 + int(sign))
        flower(mb, 150.0, 32.6, pz, h=10.0, col=(0.98, 0.8, 1.0), seed=seed + 225 + int(sign))

    # --- rounded stone abutment pedestals / bridge-end wings
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 334.0, 6.0, sz * 68.0, 50.0, 44.0, 28.0, 'stone', mul_col(pale, 0.86),
                 {'round': 0.5, 'seg': 2, 'noise': 0.38, 'seed': seed + 230 + int(sx) + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
            rbox(mb, sx * 334.0, 30.0, sz * 68.0, 54.0, 8.0, 32.0, 'stone_pale', pale,
                 {'round': 0.42, 'seg': 2, 'noise': 0.24, 'seed': seed + 236 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.46)})
            rbox(mb, sx * 334.0, 5.0, sz * 68.0, 44.0, 9.0, 25.0, 'stone', mul_col(STONE_DARK_TINT, 0.94),
                 {'round': 0.4, 'seg': 2, 'noise': 0.3, 'seed': seed + 240 + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.72)})
            moss_patch(mb, sx * 334.0, 35.6, sz * 68.0, 17.0, 11.0, seed=seed + 244 + int(sx) + int(sz), n=4)
            rock_blob(mb, sx * 350.0, 9.0, sz * 82.0, 8.0, 6.0, 7.0, mul_col(pale, 0.9), seed + 250 + int(sx))
            tuft(mb, sx * 346.0, 33.6, sz * 74.0, h=14.0, seed=seed + 253 + int(sz), blades=4)

    # --- sloped stone ramps descending to the road at each end
    rampA = math.atan2(8.7, 90.0)
    ramp_slices = [(345.0, 3.25, mul_col(pale, 0.94)), (375.0, 0.35, mul_col(pale, 0.86)), (405.0, -2.55, mul_col(pale, 0.8))]
    for sx in (-1.0, 1.0):
        for r, (rx_, ry_, rc) in enumerate(ramp_slices):
            rbox(mb, sx * rx_, ry_, 0, 34.0, 4.5, 108.0, 'stone', rc,
                 {'round': 0.24, 'seg': 2, 'noise': 0.24, 'rz': -sx * rampA, 'seed': seed + 260 + r + int(sx),
                  'uv_rect': (0.0, 1.0, 0.0, 0.62)})
            rbox(mb, sx * rx_, ry_ + 0.4, 0, 30.0, 1.2, 44.0, 'stone_pale', pale,
                 {'round': 0.2, 'seg': 1, 'noise': 0.16, 'rz': -sx * rampA, 'seed': seed + 266 + r + int(sx),
                  'uv_rect': (0.0, 1.0, 0.0, 0.36)})
        # side curb runners on the ramp
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 376.0, 1.0, sz * 52.0, 84.0, 6.0, 8.0, 'stone', mul_col(pale, 0.82),
                 {'round': 0.36, 'seg': 2, 'noise': 0.2, 'rz': -sx * rampA, 'seed': seed + 270 + int(sx) + int(sz),
                  'uv_rect': (0.0, 1.0, 0.0, 0.6)})
        tuft(mb, sx * 402.0, 0.6, -44.0, h=15.0, seed=seed + 280 + int(sx), blades=5)
        tuft(mb, sx * 356.0, 4.0, 50.0, h=13.0, seed=seed + 282 + int(sx), blades=4)
        flower(mb, sx * 360.0, 4.6, -50.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 285 + int(sx))
    mb.meta['base_depth'] = None  # filled from bounds in main()


def build_footbridge(mb):
    """Wooden creek footbridge: plank deck on log beams, stone abutments on the
    banks, post-and-rail railings, a hanging amber lantern and sloped plank ramps.

    Authored in the GEO local frame of `buildFootbridgeMeshes` (origin at the
    bridge centre height `baseH`); the lowest beams/ramps reach y ~ -4.5, so JS
    places the instance at `baseH - baseDepth`."""
    seed = 601
    halfL = 75.0
    halfW = 60.0
    deckHalf = 75.0
    deckW = 44.0

    # --- rounded stone abutment blocks flanking each bridge mouth on the banks
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            ax = sx * (halfL + 4.0)
            az = sz * (halfW + 4.0)
            rbox(mb, ax, 11.0, az, 24.0, 30.0, 22.0, 'stone', mul_col(STONE_TINT, 0.9),
                 {'round': 0.48, 'seg': 2, 'noise': 0.36, 'seed': seed + 1 + int(sx) + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
            rbox(mb, ax, 28.0, az, 28.0, 7.0, 26.0, 'stone_pale', STONE_PALE_TINT,
                 {'round': 0.4, 'seg': 2, 'noise': 0.24, 'seed': seed + 5 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.44)})
            rbox(mb, ax, 4.0, az, 23.0, 8.0, 21.0, 'stone', mul_col(STONE_DARK_TINT, 0.92),
                 {'round': 0.36, 'seg': 2, 'noise': 0.28, 'seed': seed + 9 + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            moss_patch(mb, ax, 33.4, az, 10.0, 8.0, seed=seed + 13 + int(sx) + int(sz), n=3)
            rock_blob(mb, ax + sx * 12.0, 6.0, az + sz * 8.0, 7.0, 5.0, 6.0, STONE_PALE_TINT if sx * sz > 0 else mul_col(STONE_TINT, 0.9),
                      seed + 17 + int(sx) + int(sz))
            tuft(mb, ax - sx * 4.0, 31.6, az - sz * 5.0, h=13.0, seed=seed + 21 + int(sz), blades=4)
            flower(mb, ax + sx * 3.0, 31.6, az + sz * 2.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 24 + int(sx))

    # --- longitudinal log beams and cross joists under the deck
    for bz in (-36.0, 0.0, 36.0):
        pole(mb, (-deckHalf - 6.0, -1.0, bz), (deckHalf + 6.0, -1.0, bz), 6.0, 6.0, 'timber', mul_col(TIMBER_DARK_TINT, 0.86),
             {'sides': 8, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.96), 'seed': seed + 30 + int(bz) + 36})
    for j in range(-2, 3):
        rbox(mb, j * 27.0, -2.0, 0, 10.0, 6.0, 102.0, 'timber', mul_col(TIMBER_DARK_TINT, 0.9),
             {'round': 0.4, 'seg': 1, 'noise': 0.2, 'seed': seed + 35 + j, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})

    # --- beveled plank deck rows laid across the bridge width
    plank_cols = [(0.95, 0.82, 0.6), (0.9, 0.76, 0.55), (1.0, 0.86, 0.64), (0.86, 0.72, 0.52), (0.92, 0.78, 0.57), (0.98, 0.84, 0.62)]
    nRows = 12
    rowW = (deckHalf * 2.0) / nRows
    for i in range(nRows):
        cx = -deckHalf + i * rowW + rowW * 0.5
        col = plank_cols[(i * 3 + 2) % len(plank_cols)]
        rbox(mb, cx, 2.7, 0, rowW - 1.1, 5.0, deckW * 2.0, 'timber', col,
             {'round': 0.32, 'seg': 2, 'noise': 0.2, 'seed': seed + 50 + i, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        if i % 3 == 1:
            # iron deck nails / plates
            rbox(mb, cx - 1.0, 5.2, 22.0, rowW - 6.0, 1.4, 7.0, 'iron', mul_col(IRON_TINT, 0.5),
                 {'round': 0.4, 'seg': 1, 'seed': seed + 55 + i})
            rbox(mb, cx - 1.0, 5.2, -22.0, rowW - 6.0, 1.4, 7.0, 'iron', mul_col(IRON_TINT, 0.5),
                 {'round': 0.4, 'seg': 1, 'seed': seed + 56 + i})

    # --- curb logs along both deck edges
    for sz in (-1.0, 1.0):
        cz = sz * deckW
        pole(mb, (-deckHalf - 1.0, 4.4, cz), (deckHalf + 1.0, 4.4, cz), 4.4, 4.4, 'timber', TIMBER_DARK_TINT,
             {'sides': 8, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.92), 'seed': seed + 61 + int(sz)})
        pole(mb, (-deckHalf - 1.0, 9.0, cz), (deckHalf + 1.0, 9.0, cz), 2.4, 2.4, 'timber', TIMBER_LIGHT_TINT,
             {'sides': 6, 'rings': 1, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 64 + int(sz)})

    # --- railings: stout rounded posts with caps, knobs and two log rails per side
    postXs = [-58.0, -20.0, 20.0, 58.0]
    railZ = halfW - 5.0
    for pi, px in enumerate(postXs):
        for sz in (-1.0, 1.0):
            pz = sz * railZ
            pole(mb, (px, 6.0, pz), (px, 72.0, pz), 5.6, 4.6, 'timber', TIMBER_DARK_TINT,
                 {'sides': 8, 'rings': 3, 'uv_rect': (0.0, 1.0, 0.0, 0.98), 'seed': seed + 70 + pi + int(sz)})
            rbox(mb, px, 76.0, pz, 15.0, 6.0, 15.0, 'timber', TIMBER_LIGHT_TINT,
                 {'round': 0.4, 'seg': 2, 'noise': 0.18, 'seed': seed + 75 + pi + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
            ball(mb, px, 81.0, pz, 4.0, 4.0, 4.0, 'timber', (1.0, 0.88, 0.66), {'sides': 7, 'rings': 4})
            if pi % 2 == 0:
                moss_patch(mb, px, 12.0, pz, 8.0, 5.0, seed=seed + 80 + pi + int(sz), n=2)
    for sz in (-1.0, 1.0):
        pz = sz * railZ
        pole(mb, (-66.0, 40.0, pz), (66.0, 40.0, pz), 3.4, 3.4, 'timber', mul_col(TIMBER_DARK_TINT, 1.05),
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.92), 'seed': seed + 90 + int(sz)})
        pole(mb, (-66.0, 58.0, pz), (66.0, 58.0, pz), 3.4, 3.4, 'timber', TIMBER_DARK_TINT,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.92), 'seed': seed + 93 + int(sz)})

    # --- hanging amber lantern on the far rail post (bracket arm + iron cage)
    pole(mb, (77.0, 74.0, 47.0), (77.0, 70.0, 51.5), 1.8, 1.6, 'iron', mul_col(IRON_TINT, 0.45),
         {'sides': 5, 'rings': 1, 'seed': seed + 101})
    pole(mb, (77.0, 70.0, 51.5), (77.0, 64.0, 51.5), 1.4, 1.4, 'iron', mul_col(IRON_TINT, 0.45),
         {'sides': 5, 'rings': 1, 'seed': seed + 102})
    lantern_at(mb, 77.0, 64.0, 49.6, scale=0.72, seed=seed + 105, col=(1.0, 0.84, 0.5))

    # --- sloped plank ramps descending from the deck to the dirt road at each end
    slope = (5.2 - 0.0) / 80.0
    rampAng = math.atan2(slope, 1.0)
    ramp_cols = [(0.95, 0.82, 0.6), (0.9, 0.76, 0.55), (0.86, 0.72, 0.52), (0.82, 0.68, 0.48)]
    rampDs = [85.0, 105.0, 125.0, 145.0]
    for sx in (-1.0, 1.0):
        for r, d in enumerate(rampDs):
            top = 5.2 - (d - 75.0) * slope
            rbox(mb, sx * d, top - 2.0, 0, 22.0, 4.5, 100.0, 'timber', ramp_cols[r],
                 {'round': 0.34, 'seg': 2, 'noise': 0.2, 'rz': -sx * rampAng, 'seed': seed + 110 + r + int(sx),
                  'uv_rect': (0.0, 1.0, 0.0, 1.0)})
            # cross battens on the ramp planks
            for bi in (-1.0, 1.0):
                rbox(mb, sx * d, top - 1.3, bi * 36.0, 19.0, 1.2, 5.0, 'timber', TIMBER_DARK_TINT,
                     {'round': 0.3, 'seg': 1, 'rz': -sx * rampAng, 'seed': seed + 120 + r + int(sx) + int(bi)})
        # rounded log runners along the ramp shoulders
        for sz in (-1.0, 1.0):
            pole(mb, (sx * 76.0, 5.2 - 1.0 * slope - 2.2, sz * 48.0), (sx * 154.0, 5.2 - 79.0 * slope - 2.2, sz * 48.0),
                 4.0, 3.4, 'timber', TIMBER_DARK_TINT,
                 {'sides': 8, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.92), 'seed': seed + 130 + int(sz) + int(sx)})
            ball(mb, sx * 155.2, 5.2 - 80.0 * slope - 2.0, sz * 48.0, 4.2, 4.2, 4.2, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 4})
        tuft(mb, sx * 150.0, 0.2, 44.0, h=14.0, seed=seed + 140 + int(sx), blades=4)
        flower(mb, sx * 146.0, 0.2, -44.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 143 + int(sx))
    mb.meta['base_depth'] = None  # filled from bounds in main()


def _town_wall_block_col(i):
    return [(0.98, 0.95, 0.87), (0.93, 0.9, 0.82), (1.0, 0.97, 0.9), (0.88, 0.86, 0.79),
            (0.99, 0.96, 0.88), (0.94, 0.91, 0.83), (1.03, 1.0, 0.93)][i % 7]


def build_town_wall(mb):
    """Curtain-wall bay, 76 long along local X (front/back symmetric).
    Instanced and stretched along each town wall run; total height ~103.6."""
    seed = 611
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    # wide rounded plinth
    rbox(mb, 0, 6, 0, 76.0, 12.0, 42.0, 'stone', dark,
         {'round': 0.42, 'seg': 2, 'noise': 0.45, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 12.6, 0, 70.0, 2.4, 38.0, 'stone_pale', pale,
         {'round': 0.32, 'seg': 1, 'noise': 0.2, 'seed': seed + 1, 'uv_rect': (0.0, 1.0, 0.0, 0.3)})
    # three staggered courses of rounded stone blocks (row 0: 2 blocks; row 1: 3 staggered blocks; row 2: 2 blocks)
    for r in range(3):
        y = 12.0 + r * 22.0 + 11.0
        if r == 0:
            centers = [(-19.0, 37.4), (19.0, 37.4)]
        elif r == 1:
            centers = [(-28.6, 18.6), (0.0, 37.4), (28.6, 18.6)]
        else:
            centers = [(-19.0, 37.4), (19.0, 37.4)]
        for bi, (bx, bl) in enumerate(centers):
            col = _town_wall_block_col(r * 3 + bi + 1)
            v0 = (r % 4) * 0.25
            rbox(mb, bx, y, 0, bl, 20.0, 36.0, 'stone', col,
                 {'round': 0.4, 'seg': 2, 'noise': 0.3, 'seed': seed + 10 + r * 7 + bi,
                  'uv_rect': (0.0, 1.0, v0, v0 + 0.25)})
            # protruding pale face relief blocks
            for sz in (-1.0, 1.0):
                rbox(mb, bx + (hsh(seed + r * 9 + bi, 3) - 0.5) * 5.0, y, sz * 20.2, bl * 0.72, 16.0, 4.2,
                     'stone_pale', pale, {'round': 0.35, 'seg': 2, 'noise': 0.28, 'seed': seed + 30 + r * 7 + bi + int(sz),
                                          'uv_rect': (0.0, 1.0, 0.0, 0.34)})
    # coping slab and lighter cap
    rbox(mb, 0, 82.0, 0, 76.0, 8.0, 40.0, 'stone_pale', pale,
         {'round': 0.4, 'seg': 2, 'noise': 0.24, 'seed': seed + 60, 'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    rbox(mb, 0, 88.0, 0, 76.0, 4.0, 41.4, 'stone_pale', mul_col(pale, 1.0),
         {'round': 0.34, 'seg': 1, 'noise': 0.18, 'seed': seed + 62, 'uv_rect': (0.0, 1.0, 0.0, 0.3)})
    # battlement merlon centered on the bay
    rbox(mb, 0, 94.0, 0, 26.0, 12.0, 38.0, 'stone', mul_col(pale, 0.96),
         {'round': 0.4, 'seg': 2, 'noise': 0.3, 'seed': seed + 65, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
    rbox(mb, 0, 101.8, 0, 26.0, 3.6, 40.2, 'stone_pale', pale,
         {'round': 0.32, 'seg': 1, 'noise': 0.18, 'seed': seed + 67, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
    ball(mb, 0, 104.6, 0, 3.6, 3.4, 3.6, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    # moss and tufts
    moss_patch(mb, -14.0, 14.4, 14.0, 18.0, 9.0, seed=seed + 71, n=3)
    moss_patch(mb, 16.0, 36.4, -14.0, 14.0, 8.0, seed=seed + 72, n=2)
    moss_patch(mb, 4.0, 84.4, 0, 16.0, 7.0, seed=seed + 73, n=2)
    tuft(mb, -22.0, 14.0, 18.0, h=13.0, seed=seed + 75, blades=4)
    tuft(mb, 24.0, 14.0, -18.0, h=12.0, seed=seed + 76, blades=4)
    flower(mb, -28.0, 12.0, 19.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 78)


def build_town_tower(mb, variant='red'):
    """Round town corner tower with crenellated parapet, slate cone roof, finial
    pole, golden orb and pennant. Authored with plinth base at y -4."""
    seed = 621 if variant == 'red' else 631
    pale = STONE_PALE_TINT
    stone_t = STONE_TINT
    r = 44.0
    roof_cell = 'roof_red' if variant == 'red' else 'slate'
    roof_col = RED_ROOF_TINT if variant == 'red' else TEAL_ROOF_TINT
    accent = (0.96, 0.66, 0.24) if variant == 'red' else (0.4, 0.8, 0.96)
    accent2 = (0.86, 0.36, 0.24) if variant == 'red' else (0.28, 0.62, 0.86)

    # rounded stone plinth, drum, carved bands and parapet drum
    lathe(mb, 0, 0, [(-4, 51.0, 0.9), (0, 54.0, 0.96), (8, 53.4, 1.0), (16, 52.0, 1.0), (20, 50.6, 0.95)], 12, 'stone', mul_col(stone_t, 0.9),
          {'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    lathe(mb, 0, 0, [(18, 48.0, 0.93), (26, 47.8, 0.98), (44, 46.6, 1.0), (72, 45.0, 0.98), (96, 43.8, 1.0), (106, 43.2, 0.95)],
          12, 'stone', stone_t, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for yy, ra, rb, rc_ in ((39.5, 45.0, 47.4, 45.6), (81.5, 45.4, 47.4, 43.6)):
        lathe(mb, 0, 0, [(yy, ra, 0.92), (yy + 1.2, rb, 1.0), (yy + 7.2, rb, 1.0), (yy + 9.0, rc_, 0.92)], 12, 'stone_pale', pale,
              {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    lathe(mb, 0, 0, [(104, 44.2, 0.94), (106, 47.0, 1.0), (112, 47.4, 1.0), (115, 47.2, 0.98), (116, 46.0, 0.92)], 12, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    # arrow slits around the drum
    for k in range(4):
        a = k * TAU / 4 + TAU / 8
        sx_ = math.cos(a) * 46.6
        sz_ = math.sin(a) * 46.6
        ry = math.pi * 0.5 - a
        rbox(mb, sx_, 66.0, sz_, 5.0, 34.0, 3.6, 'glass', (0.3, 0.26, 0.2),
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 2 + k})
        rbox(mb, sx_ * 1.03, 66.0, sz_ * 1.03, 6.4, 38.0, 3.0, 'stone_pale', pale,
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 4 + k, 'uv_rect': (0.0, 1.0, 0.0, 0.36)})
        rbox(mb, sx_ * 1.03, 66.0, sz_ * 1.03, 8.6, 5.0, 3.4, 'stone_pale', pale,
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 6 + k, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})

    # crenellation blocks around the parapet drum
    for c in range(8):
        a = c * TAU / 8 + TAU / 16
        px = math.cos(a) * 45.4
        pz = math.sin(a) * 45.4
        rbox(mb, px, 122.0, pz, 14.0, 13.0, 14.0, 'stone', _town_wall_block_col(c + 2),
             {'round': 0.36, 'seg': 2, 'noise': 0.3, 'ry': -a, 'seed': seed + 10 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
        rbox(mb, px, 129.8, pz, 16.0, 3.8, 16.0, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'noise': 0.18, 'ry': -a, 'seed': seed + 12 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
        ball(mb, px, 131.8, pz, 3.0, 3.0, 3.0, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})

    # slate cone roof with an overhanging rim and golden tip ball
    cone_roof(mb, 0, 0, 125.0, 42.0, 47.4, 6.0, roof_cell, roof_col, bands=4, segs=14, lip_scale=1.05, seed=seed + 20)
    # warm lit window band under the roof
    for k in range(4):
        a = k * TAU / 4
        sx_ = math.cos(a) * 44.2
        sz_ = math.sin(a) * 44.2
        ry = math.pi * 0.5 - a
        rbox(mb, sx_, 100.0, sz_, 9.0, 14.0, 3.2, 'glass', (1.0, 0.9, 0.62),
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 22 + k, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, sx_, 107.8, sz_, 13.0, 3.4, 3.8, 'timber', TIMBER_DARK_TINT,
             {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 25 + k})

    # finial pole, golden orb and pennant
    pole(mb, (0, 165, 0), (0, 193, 0), 3.4, 2.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 30})
    ball(mb, 0, 194.4, 0, 6.4, 6.4, 6.4, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pennant(mb, 1.0, 195.0, 0.0, 38.0, 16.0, accent2, seed=seed + 33, dirx=1.0)
    ball(mb, 21.0, 193.4, 2.2, 4.6, 4.6, 1.3, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    ball(mb, 21.0, 193.4, 3.0, 2.2, 2.2, 0.8, 'glass', accent, {'sides': 6, 'rings': 3})

    # moss on the plinth rim and drum, grass tufts and flowers
    moss_patch(mb, 30.0, 20.5, 22.0, 12.0, 9.0, seed=seed + 41, n=3)
    moss_patch(mb, -24.0, 64.0, 26.0, 8.0, 6.0, seed=seed + 42, n=2)
    tuft(mb, 34.0, 18.0, -10.0, h=15.0, seed=seed + 45, blades=5)
    tuft(mb, -30.0, 17.6, -18.0, h=13.0, seed=seed + 46, blades=4)
    flower(mb, 38.0, 17.6, 6.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 48)
    flower(mb, -34.0, 17.6, 14.0, h=10.0, col=(0.98, 0.8, 1.0), seed=seed + 49)
    mb.meta['base_depth'] = 4.0


def build_gate_pier(mb):
    """Town gate pier with a crown lantern, shield plaques and a glowing lantern cap.
    Authored with base at y 0; width 44, depth 52, total height ~159."""
    seed = 641
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    PW, PD = 36.0, 44.0
    rbox(mb, 0, 6.0, 0, PW + 8, 12.0, PD + 8, 'stone', dark,
         {'round': 0.45, 'seg': 2, 'noise': 0.45, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 12.6, 0, PW + 4, 2.4, PD + 4, 'stone_pale', pale,
         {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': seed + 1, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
    ch = 24.0
    for c in range(4):
        cy = 12.0 + c * ch + ch * 0.5
        col = _town_wall_block_col((c + 2) % 7)
        v0 = (c % 4) * 0.25
        rbox(mb, 0, cy, 0, PW + 4, ch - 2.0, PD + 4, 'stone', col,
             {'round': 0.42, 'seg': 2, 'noise': 0.34, 'seed': seed + 5 + c, 'uv_rect': (0.0, 1.0, v0, v0 + 0.25)})
        # protruding pale face blocks on all four faces
        for sz in (-1.0, 1.0):
            rbox(mb, 0, cy, sz * (PD * 0.5 + 0.6), PW * 0.66, ch * 0.66, 3.0, 'stone_pale', pale,
                 {'round': 0.34, 'seg': 2, 'noise': 0.26, 'seed': seed + 12 + c + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
        for sx in (-1.0, 1.0):
            rbox(mb, sx * (PW * 0.5 + 0.6), cy, 0, 3.0, ch * 0.66, PD * 0.66, 'stone_pale', pale,
                 {'round': 0.34, 'seg': 2, 'noise': 0.26, 'seed': seed + 20 + c + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
    capY = 12.0 + 4 * ch  # 108
    rbox(mb, 0, capY + 4.5, 0, PW + 8, 9.0, PD + 8, 'stone_pale', pale,
         {'round': 0.45, 'seg': 2, 'noise': 0.22, 'seed': seed + 30, 'uv_rect': (0.0, 1.0, 0.0, 0.48)})
    rbox(mb, 0, capY + 11.5, 0, PW - 4, 5.0, PD - 4, 'stone_pale', mul_col(pale, 1.0),
         {'round': 0.36, 'seg': 2, 'noise': 0.18, 'seed': seed + 32, 'uv_rect': (0.0, 1.0, 0.0, 0.3)})
    ball(mb, 0, capY + 12.4, 0, 4.8, 3.8, 4.8, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # carved shield plaques on both gate-facing faces
    shield_plaque(mb, 0, 62.0, 26.6, 0.0, w=22.0, h=30.0, col=GOLD_TINT, seed=seed + 40)
    shield_plaque(mb, 0, 62.0, -26.6, math.pi, w=22.0, h=30.0, col=GOLD_TINT, seed=seed + 44)
    # stone oculus with golden boss on the side faces
    for sx in (-1.0, 1.0):
        ry = sx * math.pi * 0.5
        rbox(mb, sx * 23.6, 76.0, 0, 14.0, 18.0, 3.0, 'glass', (0.4, 0.34, 0.26),
             {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 50 + int(sx)})
        ring(mb, sx * 24.4, 76.0, 0, 8.4, 1.8, axis=_rotn(0, 0, 1, ry), cell='gold', col=GOLD_TINT, opts={'segs': 10, 'tubes': 4})
    # crown lantern on the pier top (cage center at capY + 14.4 = 122.4)
    rbox(mb, 0, capY + 16.0, 0, 20.0, 4.0, 20.0, 'iron', mul_col(IRON_TINT, 0.4),
         {'round': 0.4, 'seg': 1, 'seed': seed + 60})
    lantern_at(mb, 0, capY + 14.4, 0, scale=1.06, seed=seed + 63, col=(1.0, 0.86, 0.5))
    # moss, ivy and tufts at the base
    moss_patch(mb, -16.0, 13.2, 20.0, 12.0, 7.0, seed=seed + 70, n=3)
    moss_patch(mb, 17.0, 48.0, -22.0, 8.0, 6.0, seed=seed + 71, n=2)
    ivy_patch(mb, [(15, 95, 22.4), (17, 60, 24.0), (18, 20, 24.6)], seed=seed + 73, r=3.6)
    tuft(mb, -20.0, 12.0, -22.0, h=13.0, seed=seed + 75, blades=4)
    tuft(mb, 20.0, 12.0, 20.0, h=12.0, seed=seed + 76, blades=4)
    flower(mb, -18.0, 12.0, -16.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 78)


def build_gate_leaf(mb):
    """Timber town gate leaf, authored centered on its own middle with the hinge
    at local x = -27 (top rail, iron straps, hinge plate, golden ring handle).
    Spans y 4..72.2, so JS places it at hinge + dir*27, y = h - 4, rotated by ry."""
    seed = 651
    # plank leaf
    rbox(mb, 0, 38.0, 0, 54.0, 68.0, 5.4, 'timber', mul_col(TIMBER_TINT, 0.86),
         {'round': 0.28, 'seg': 2, 'noise': 0.16, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # vertical plank seams on both faces
    for sx_ in (-17.0, -6.0, 6.0, 17.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx_, 38.0, sz * 2.9, 1.8, 64.0, 1.2, 'timber', mul_col(TIMBER_DARK_TINT, 0.72),
                 {'round': 0.35, 'seg': 1, 'noise': 0.1, 'seed': seed + 3 + int(sx_) + int(sz)})
    # iron straps across the leaf (front and back)
    for yy in (52.0, 22.0):
        for sz in (-1.0, 1.0):
            rbox(mb, 0, yy, sz * 2.8, 46.0, 5.0, 2.2, 'iron', mul_col(IRON_TINT, 0.45),
                 {'round': 0.32, 'seg': 1, 'noise': 0.1, 'seed': seed + 8 + int(yy) + int(sz)})
            for bi in (-1.0, 1.0):
                ball(mb, bi * 19.0, yy, sz * 3.9, 2.2, 2.2, 1.2, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 6, 'rings': 3})
    # top rail
    rbox(mb, 0, 70.0, 0, 42.0, 4.4, 7.2, 'timber', TIMBER_DARK_TINT,
         {'round': 0.36, 'seg': 2, 'noise': 0.12, 'seed': seed + 15, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    # hinge plate at the hinge end (local x -22.5..-27) with knobs
    rbox(mb, -22.5, 38.0, 0, 9.0, 12.0, 8.6, 'iron', mul_col(IRON_TINT, 0.42),
         {'round': 0.4, 'seg': 2, 'noise': 0.1, 'seed': seed + 18})
    ball(mb, -25.5, 44.0, 4.6, 2.2, 2.2, 1.4, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    ball(mb, -25.5, 32.0, 4.6, 2.2, 2.2, 1.4, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    # golden ring handle near the free edge
    ring(mb, 18.0, 44.0, 3.6, 4.2, 1.5, axis=(0, 0, 1), cell='gold', col=GOLD_TINT, opts={'segs': 12, 'tubes': 5})
    ball(mb, 18.0, 44.0, 2.6, 2.4, 2.4, 1.4, 'iron', mul_col(IRON_TINT, 0.45), {'sides': 6, 'rings': 3})
    # hinges
    for yy in (62.0, 38.0, 14.0):
        pole(mb, (-27.0, yy - 4.0, 3.2), (-27.0, yy + 4.0, 3.2), 1.6, 1.6, 'iron', mul_col(IRON_TINT, 0.45),
             {'sides': 6, 'rings': 1, 'caps': True, 'seed': seed + 20 + int(yy)})
    mb.meta['base_depth'] = -4.1
    mb.meta['hinge_local_x'] = -27.0


def build_gate_threshold(mb):
    """Stone gate threshold slab (100 long, 3 high, 48 deep) with seams, inlay
    and moss; authored y 1.9..4.9 to match the GEO cobble-height slab."""
    seed = 661
    pale = STONE_PALE_TINT
    rbox(mb, 0, 3.4, 0, 100.0, 3.0, 48.0, 'stone_pale', pale,
         {'round': 0.32, 'seg': 2, 'noise': 0.18, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.52)})
    for sx_ in (-30.0, -10.0, 10.0, 30.0):
        rbox(mb, sx_, 3.42, 0, 1.6, 2.6, 44.0, 'stone', STONE_DARK_TINT,
             {'round': 0.24, 'seg': 1, 'seed': seed + 2 + int(sx_), 'uv_rect': (0.0, 1.0, 0.0, 0.2)})
    # inlaid darker border bands
    for sz in (-1.0, 1.0):
        rbox(mb, 0, 3.42, sz * 22.0, 96.0, 2.6, 2.4, 'stone', mul_col(STONE_DARK_TINT, 0.92),
             {'round': 0.24, 'seg': 1, 'seed': seed + 10 + int(sz), 'uv_rect': (0.0, 1.0, 0.0, 0.6)})
    # golden rune studs at the corners
    for sx_ in (-44.0, 44.0):
        for sz in (-18.0, 18.0):
            ring(mb, sx_, 4.7, sz, 3.4, 1.1, axis=(0, 1, 0), cell='gold', col=GOLD_TINT, opts={'segs': 10, 'tubes': 4})
    # moss at the edges
    moss_patch(mb, -36.0, 4.9, 16.0, 6.0, 4.0, seed=seed + 20, n=2)
    moss_patch(mb, 38.0, 4.9, -14.0, 5.0, 3.5, seed=seed + 21, n=2)
    mb.meta['base_depth'] = -1.9


# =====================================================================
#  Landmark hubs: Highstone Keep, Port Silverwater, Crossroads Abbey
#  (castle keep/gatehouse, lighthouse, harbor warehouse/pier/quay,
#  docked boat, wizard tower, abbey, cloister arcade, library hall)
# =====================================================================
def roof_z_side(mb, cxr, cz, ridge_y, eave_y, span, half_len, side, cell, col, courses=4, lift=2.0,
                thick=2.6, seed=0, nz=2, lip=True):
    """Sloped roof plane for a ridge running along Z at x = cxr, sloping toward
    cxr + side * span (roof spans Z from cz - half_len to cz + half_len)."""
    theta = math.atan2(ridge_y - eave_y, span)
    ct = math.cos(theta)
    st = math.sin(theta)
    n_top = (side * ct, st, 0.0)
    n_bot = (-side * ct, -st, 0.0)
    nv = max(2, courses * 2)
    stride = nv + 1
    z0, z1 = cz - half_len, cz + half_len
    idx0 = len(mb.pos)
    for iz in range(nz + 1):
        z = z0 + (z1 - z0) * iz / nz
        for iv in range(nv + 1):
            t = 1.0 - iv / nv
            x = cxr + side * span * t
            y = ridge_y + (eave_y - ridge_y) * t + lift
            uu = iz / nz if nz > 1 else 0.5 + 0.5 * math.sin(seed * 0.71)
            vv = t
            colf = 0.95 + 0.06 * math.sin(iz * 2.1 + seed * 0.37 + iv * 0.85)
            colf *= 0.88 + 0.15 * t
            mb.vert(x, y, z, cell_uv(cell, uu, vv), mul_col(col, colf), flat=n_top)
    for iz in range(nz):
        for iv in range(nv):
            a = idx0 + iz * stride + iv
            b = idx0 + (iz + 1) * stride + iv
            c = idx0 + (iz + 1) * stride + iv + 1
            d = idx0 + iz * stride + iv + 1
            mb.tri(a, b, c)
            mb.tri(a, c, d)
    idx0 = len(mb.pos)
    for iz in range(nz + 1):
        z = z0 + (z1 - z0) * iz / nz
        for iv in range(nv + 1):
            t = 1.0 - iv / nv
            x = cxr + side * span * t
            y = ridge_y + (eave_y - ridge_y) * t + lift - thick
            mb.vert(x, y, z, cell_uv(cell, iz / nz, 1.0 - t), mul_col(col, 0.74), flat=n_bot)
    for iz in range(nz):
        for iv in range(nv):
            a = idx0 + iz * stride + iv
            b = idx0 + (iz + 1) * stride + iv
            c = idx0 + (iz + 1) * stride + iv + 1
            d = idx0 + iz * stride + iv + 1
            mb.tri(a, c, b)
            mb.tri(a, d, c)
    base_y = eave_y + lift - thick
    apex_y = ridge_y + lift - thick
    for sgn in (-1.0, 1.0):
        ez = z1 if sgn > 0 else z0
        fn = (0.0, 0.0, sgn)
        ia = mb.vert(cxr + side * span, base_y, ez, cell_uv(cell, 0.0, 1.0), mul_col(col, 0.80), flat=fn)
        ib = mb.vert(cxr + side * span, eave_y + lift, ez, cell_uv(cell, 0.0, 0.96), mul_col(col, 0.86), flat=fn)
        ic = mb.vert(cxr, ridge_y + lift, ez, cell_uv(cell, 0.0, 0.05), mul_col(col, 0.86), flat=fn)
        idv = mb.vert(cxr, apex_y, ez, cell_uv(cell, 0.0, 0.01), mul_col(col, 0.72), flat=fn)
        mb.tri(ia, ib, ic)
        mb.tri(ia, ic, idv)
    if lip:
        lip_y = eave_y + lift
        lip_x = cxr + side * (span + 1.6)
        rbox(mb, lip_x, lip_y, cz, 6.6, 4.6, 2.0 * half_len + 4.0, cell, mul_col(col, 0.95),
             {'round': 0.45, 'seg': 2, 'uv_rect': (0.0, 1.0, 0.76, 0.98), 'seed': seed + 3})
        rbox(mb, lip_x - side * 1.4, lip_y - 2.9, cz, 4.0, 2.4, 2.0 * half_len + 2.2, 'timber', mul_col(TIMBER_DARK_TINT, 0.95),
             {'round': 0.25, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 5})


def gable_z(mb, zg, cxr, base_y, apex_y, half_span, thk, cell, col, seed=0):
    """Triangular gable wall in the XY plane with thickness along Z."""
    hz = thk * 0.5
    col2 = mul_col(col, 0.96 + 0.04 * hsh(seed + 5, 3))
    for sgn in (-1.0, 1.0):
        fz = zg + sgn * hz
        fn = (0.0, 0.0, sgn)
        a = mb.vert(cxr - half_span, base_y, fz, cell_uv(cell, 0.0, 0.0), col2, flat=fn)
        b = mb.vert(cxr + half_span, base_y, fz, cell_uv(cell, 1.0, 0.0), col2, flat=fn)
        c = mb.vert(cxr, apex_y, fz, cell_uv(cell, 0.5, 1.0), col2, flat=fn)
        mb.tri(a, b, c)
    rbox(mb, cxr, apex_y - 1.2, zg, 8.0, 3.2, thk + 2.4, 'timber', mul_col(TIMBER_DARK_TINT, 0.9),
         {'round': 0.3, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 7})
    rbox(mb, cxr, base_y + 1.2, zg, 2.0 * half_span + 2.0, 2.8, thk + 3.0, 'timber', mul_col(TIMBER_DARK_TINT, 0.9),
         {'round': 0.3, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 9})


def add_roof_z(mb, cxr, cz, ridge_y, eave_y, span, half_len, cell, col, courses=4, sides=(1, -1),
               lift=2.0, thick=2.6, seed=0, gable_cell=None, gable_col=None, gable_base=None,
               gable_thk=9.0, gable_seed=None, barge=True, nz=2):
    """Full pitched roof whose ridge runs along Z at x = cxr (cz = ridge mid)."""
    for side in sides:
        roof_z_side(mb, cxr, cz, ridge_y, eave_y, span, half_len + 2.0, side, cell, col, courses, lift, thick, seed, nz=nz)
    rbox(mb, cxr, ridge_y + lift + 2.2, cz, 15.0, 7.6, 2.0 * half_len + 6.0, cell, mul_col(col, 0.80),
         {'round': 0.4, 'seg': 2, 'uv_rect': (0.0, 1.0, 0.0, 0.22), 'seed': seed + 7, 'shade': 0.95})
    for sgn in (-1.0, 1.0):
        ball(mb, cxr, ridge_y + lift + 4.4, cz + sgn * (half_len + 3.0), 3.6, 3.6, 3.6, 'gold', GOLD_TINT,
             {'sides': 8, 'rings': 4})
    gb = eave_y - 1.5 if gable_base is None else gable_base
    ap = ridge_y - 1.4
    for sgn in (-1.0, 1.0):
        zg = cz + sgn * half_len
        gable_z(mb, zg, cxr, gb, ap, span - 3.0, gable_thk,
                gable_cell or cell, gable_col or mul_col(col, 0.92),
                seed=(gable_seed if gable_seed is not None else seed) + int(sgn))
    if barge:
        for sgn in (-1.0, 1.0):
            bz = cz + sgn * (half_len + 2.6)
            for side in sides:
                pole(mb, (cxr + side * (span * 0.94), eave_y - 2.0, bz), (cxr, ridge_y - 2.6, bz),
                     2.5, 1.9, 'timber', TIMBER_DARK_TINT,
                     {'sides': 5, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 13 + int(sgn * side)})
                ball(mb, cxr + side * (span * 0.94), eave_y - 2.2, bz, 2.5, 2.5, 2.5, 'timber', TIMBER_LIGHT_TINT,
                     {'sides': 6, 'rings': 3})


def banner(mb, x, y_top, z, ry, w, h, col, seed=0, emblem='gold'):
    """Cloth banner hung from a timber bar on a wall facing local +Z rotated by ry."""
    fcol = TIMBER_DARK_TINT
    bx, by, bz = _rotp(x, y_top, z, 0.0, 0.0, 1.2, ry)
    rbox(mb, bx, by, bz, w + 6.0, 4.0, 3.0, 'timber', fcol, {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 1})
    for sx in (-1.0, 1.0):
        px, py, pz = _rotp(x, y_top, z, sx * (w * 0.5 + 2.0), 0.0, 2.4, ry)
        ball(mb, px, py, pz, 3.0, 3.0, 3.0, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    cy_mid = y_top - 4.0 - h * 0.5
    cx_, cy_, cz_ = _rotp(x, cy_mid, z, 0.0, 0.0, 1.4, ry)
    rbox(mb, cx_, cy_, cz_, w, h, 2.2, 'cloth', col,
         {'round': 0.18, 'seg': 2, 'ry': ry, 'noise': 0.7, 'seed': seed + 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for k in range(3):
        fx = -w * 0.30 + k * w * 0.30
        px, py, pz = _rotp(x, cy_mid, z, fx, 0.0, 2.7, ry)
        rbox(mb, px, py, pz, 2.0, h * 0.9, 1.4, 'cloth', mul_col(col, 0.84 + 0.08 * k),
             {'round': 0.4, 'seg': 1, 'ry': ry, 'seed': seed + 6 + k})
    px, py, pz = _rotp(x, y_top - 4.0 - h + 4.0, z, 0.0, 0.0, 2.0, ry)
    rbox(mb, px, py, pz, w + 1.0, 5.0, 2.2, 'gold', GOLD_TINT, {'round': 0.35, 'seg': 1, 'ry': ry, 'seed': seed + 9})
    if emblem == 'gold':
        ex, ey, ez = _rotp(x, y_top - 4.0 - h * 0.42, z, 0.0, 0.0, 3.2, ry)
        ball(mb, ex, ey, ez, 5.0, 5.0, 1.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 3})
        ex, ey, ez = _rotp(x, y_top - 4.0 - h * 0.42, z, 0.0, 0.0, 3.8, ry)
        ball(mb, ex, ey, ez, 2.0, 2.0, 1.0, 'glass', (0.6, 0.9, 1.0), {'sides': 6, 'rings': 3})


def arrow_slit(mb, x, y, z, ry, w=10.0, h=34.0, seed=0):
    px, py, pz = _rotp(x, y, z, 0.0, 0.0, 1.6, ry)
    rbox(mb, px, py, pz, w + 10.0, h + 10.0, 2.4, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    px, py, pz = _rotp(x, y, z, 0.0, 0.0, 2.4, ry)
    rbox(mb, px, py, pz, w, h, 2.4, 'glass', (0.26, 0.23, 0.19),
         {'round': 0.3, 'seg': 1, 'ry': ry, 'seed': seed + 1})


def build_castle_keep(mb):
    """Citadel keep for Highstone Keep: crenellated curtain wall, corner drum
    towers, central donjon with a stepped parapet, great tower and spire
    (~440 wide x ~384 deep x ~590 tall)."""
    seed = 1001
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT
    wall_cols = [_town_wall_block_col(k) for k in range(1, 8)]
    RED = (0.84, 0.32, 0.25)
    GOLD = GOLD_TINT

    # Wide stepped plinth and pale apron.
    rbox(mb, 0, 6, 0, 444, 12, 384, 'stone', dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.5, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 13.6, 0, 426, 4.8, 366, 'stone_pale', pale,
         {'round': 0.26, 'seg': 1, 'noise': 0.2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    # Courtyard paving between the front gate and the donjon door.
    rbox(mb, 0, 16.2, 126, 74, 1.2, 62, 'stone_pale', pale,
         {'round': 0.3, 'seg': 1, 'seed': seed + 3, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})

    def wall_seg(cx_, cz_, sx_, sz_, col_, s_, hgt=96.0, yc=68.0, merlons=None, merlon_dz=0.0):
        rbox(mb, cx_, yc - 18, cz_, sx_ + 2.0, 30.0, sz_ + 2.0, 'stone', mul_col(col_, 0.92),
             {'round': 0.3, 'seg': 1, 'noise': 0.3, 'seed': s_, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
        rbox(mb, cx_, yc + 4.0, cz_, sx_, hgt, sz_, 'stone', col_,
             {'round': 0.34, 'seg': 2, 'noise': 0.32, 'seed': s_ + 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, cx_, yc + hgt * 0.5 + 8.0, cz_, sx_ + 1.6, 5.0, sz_ + 2.4, 'stone_pale', pale,
             {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': s_ + 5, 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
        top_y = yc + hgt * 0.5 + 10.4
        if merlons is not None:
            for mi, (mx, mz) in enumerate(merlons):
                rbox(mb, mx, top_y + 6.0, cz_ + merlon_dz + mz, 24.0, 12.0, 20.0, 'stone', wall_cols[(mi + 2) % 7],
                     {'round': 0.4, 'seg': 2, 'noise': 0.25, 'seed': s_ + 20 + mi, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
                rbox(mb, mx, top_y + 12.6, cz_ + merlon_dz + mz, 26.0, 3.6, 22.0, 'stone_pale', pale,
                     {'round': 0.32, 'seg': 1, 'seed': s_ + 30 + mi, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
                ball(mb, mx, top_y + 15.4, cz_ + merlon_dz + mz, 3.0, 3.0, 3.0, 'gold', GOLD, {'sides': 6, 'rings': 3})

    # Front curtain wall (z = +152), split around a 132-px gate.
    wall_seg(-128, 152, 124, 26, wall_cols[0], seed + 101,
             merlons=[(-42, 0), (0, 0), (42, 0)])
    wall_seg(128, 152, 124, 26, wall_cols[2], seed + 131,
             merlons=[(-42, 0), (0, 0), (42, 0)])
    # Back curtain wall (z = -152).
    wall_seg(0, -152, 380, 26, wall_cols[4], seed + 161,
             merlons=[(-165, 0), (-110, 0), (-55, 0), (0, 0), (55, 0), (110, 0), (165, 0)])
    # Side walls (x = ±180).
    wall_seg(-180, 0, 26, 304, wall_cols[1], seed + 201,
             merlons=[(-140, 0), (-93, 0), (-46, 0), (0, 0), (46, 0), (93, 0), (140, 0)])
    wall_seg(180, 0, 26, 304, wall_cols[3], seed + 241,
             merlons=[(-140, 0), (-93, 0), (-46, 0), (0, 0), (46, 0), (93, 0), (140, 0)])

    # Front gate piers, lintel, banner, shield plaque and flanking lanterns.
    for sx in (-1.0, 1.0):
        rbox(mb, sx * 46, 34, 156, 26, 44, 38, 'stone', mul_col(dark, 0.9),
             {'round': 0.36, 'seg': 1, 'noise': 0.3, 'seed': seed + 300 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
        rbox(mb, sx * 46, 92, 156, 22, 90, 34, 'stone_pale', pale,
             {'round': 0.34, 'seg': 2, 'noise': 0.25, 'seed': seed + 305 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.85)})
        rbox(mb, sx * 46, 140, 156, 26, 5.4, 38, 'stone_pale', pale,
             {'round': 0.34, 'seg': 1, 'seed': seed + 309 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        ball(mb, sx * 46, 145, 156, 5.2, 4.6, 5.2, 'gold', GOLD, {'sides': 8, 'rings': 4})
        arrow_slit(mb, sx * 46, 96, 171.5, 0.0, w=7.0, h=26.0, seed=seed + 313 + int(sx))
    rbox(mb, 0, 127, 156, 104, 12, 38, 'stone', mul_col(pale, 0.97),
         {'round': 0.38, 'seg': 2, 'noise': 0.22, 'seed': seed + 320, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, 0, 134.4, 156, 104, 4.6, 40, 'stone_pale', pale,
         {'round': 0.34, 'seg': 1, 'seed': seed + 322, 'uv_rect': (0.0, 1.0, 0.0, 0.36)})
    shield_plaque(mb, 0, 150.0, 173.6, 0.0, w=30.0, h=36.0, col=GOLD, seed=seed + 330)
    banner(mb, -98, 118.0, 166.0, 0.0, 24.0, 62.0, RED, seed=seed + 340)
    banner(mb, 98, 118.0, 166.0, 0.0, 24.0, 62.0, RED, seed=seed + 350)

    # Four corner drum towers.
    tower_spots = [(-180, -152), (180, -152), (-180, 152), (180, 152)]
    for k, (tx, tz) in enumerate(tower_spots):
        r = 30.0
        lathe(mb, tx, tz, [(10, r * 0.9, 0.9), (14, r + 3.0, 0.96), (22, r + 2.6, 1.0), (46, r + 2.2, 0.95)], 10,
              'stone', mul_col(dark, 0.92), {'uv_rect': (0.0, 1.0, 0.0, 0.82)})
        lathe(mb, tx, tz, [(22, r + 1.2, 0.94), (30, r + 0.8, 1.0), (120, r - 1.2, 1.0), (150, r - 2.0, 0.97), (162, r - 2.4, 0.94)], 10,
              'stone', stone_t, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        for yy, rr in ((62.0, r + 1.0), (118.0, r - 1.4)):
            lathe(mb, tx, tz, [(yy, rr, 0.92), (yy + 1.6, rr + 2.6, 1.0), (yy + 6.4, rr + 2.6, 1.0), (yy + 8.0, rr, 0.92)], 10,
                  'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        # parapet drum and merlons
        lathe(mb, tx, tz, [(160, r - 2.4, 0.94), (162, r + 2.0, 1.0), (167, r + 2.2, 1.0), (169, r + 1.0, 0.92)], 10,
              'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        for c in range(6):
            a = c * TAU / 6 + TAU / 12
            px = tx + math.cos(a) * (r + 0.6)
            pz = tz + math.sin(a) * (r + 0.6)
            rbox(mb, px, 176.0, pz, 13.0, 12.0, 13.0, 'stone', wall_cols[(c + k) % 7],
                 {'round': 0.36, 'seg': 2, 'noise': 0.28, 'ry': -a, 'seed': seed + 400 + k * 10 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, px, 183.2, pz, 15.0, 3.4, 15.0, 'stone_pale', pale,
                 {'round': 0.32, 'seg': 1, 'ry': -a, 'seed': seed + 405 + k * 10 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.34)})
            ball(mb, px, 185.6, pz, 2.8, 2.8, 2.8, 'gold', GOLD, {'sides': 6, 'rings': 3})
        cone_roof(mb, tx, tz, 170.0, 46.0, r + 1.0, 4.0, 'slate', SLATE_TINT, bands=4, segs=14, lip_scale=1.05, seed=seed + 450 + k)
        pole(mb, (tx, 214, tz), (tx, 234, tz), 3.0, 2.2, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 2, 'seed': seed + 470 + k})
        ball(mb, tx, 236.2, tz, 5.6, 5.6, 5.6, 'gold', GOLD, {'sides': 8, 'rings': 4})
        pennant(mb, tx + 1.0, 236.0, tz, 30.0, 13.0, (0.9, 0.62, 0.2), seed=seed + 480 + k, dirx=1.0)
        # arrow slits on the outer faces
        a = math.atan2(tz - 0.0, tx - 0.0)
        rx_ = tx + math.cos(a) * (r - 1.8)
        rz_ = tz + math.sin(a) * (r - 1.8)
        arrow_slit(mb, rx_, 104.0, rz_, math.pi * 0.5 - a, w=7.0, h=24.0, seed=seed + 500 + k)

    # Central donjon: dark base course, stone body, quoins and windows.
    rbox(mb, 0, 30, 0, 240, 36, 206, 'stone', dark,
         {'round': 0.32, 'seg': 2, 'noise': 0.4, 'seed': seed + 600, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 121, 0, 230, 154, 196, 'stone', stone_t,
         {'round': 0.3, 'seg': 2, 'noise': 0.36, 'seed': seed + 602, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 112, 122, sz * 95, 26, 156, 30, 'stone_pale', pale,
                 {'round': 0.38, 'seg': 2, 'noise': 0.3, 'seed': seed + 610 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
            rbox(mb, sx * 112, 204, sz * 95, 28, 7.0, 32, 'stone_pale', pale,
                 {'round': 0.34, 'seg': 1, 'seed': seed + 615 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    # parapet coping and merlons on the donjon roof (y ~ 198-214)
    rbox(mb, 0, 200, 0, 238, 7.0, 204, 'stone_pale', pale,
         {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': seed + 620, 'uv_rect': (0.0, 1.0, 0.0, 0.36)})
    for mx in (-84.0, -28.0, 28.0, 84.0):
        for mz in (94.0, -94.0):
            rbox(mb, mx, 212, mz, 24, 13, 16, 'stone', wall_cols[2], {'round': 0.4, 'seg': 2, 'noise': 0.25, 'seed': seed + 630 + int(mx + mz), 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, mx, 219, mz, 26, 3.4, 18, 'stone_pale', pale, {'round': 0.32, 'seg': 1, 'seed': seed + 633 + int(mx + mz), 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
    for mz in (-66.0, 0.0, 66.0):
        for sx in (-1.0, 1.0):
            rbox(mb, sx * 110, 212, mz, 16, 13, 24, 'stone', wall_cols[4], {'round': 0.4, 'seg': 2, 'noise': 0.25, 'seed': seed + 640 + int(mz + sx * 7), 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, sx * 110, 219, mz, 18, 3.4, 26, 'stone_pale', pale, {'round': 0.32, 'seg': 1, 'seed': seed + 643 + int(mz + sx * 7), 'uv_rect': (0.0, 1.0, 0.0, 0.32)})

    # Donjon front door, lanterns, banners and windows.
    door_at(mb, 0, 64, 99.0, 44, 86, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 700)
    for sx in (-1.0, 1.0):
        lantern_at(mb, sx * 42, 92, 104.0, scale=0.82, seed=seed + 705 + int(sx), col=(1.0, 0.86, 0.52))
        window_at(mb, sx * 72, 146, 99.0, 26, 48, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 710 + int(sx), arch=True)
        window_at(mb, sx * 72, 68, 99.0, 22, 40, 0.0, 'glass', (1.0, 0.88, 0.62), TIMBER_DARK_TINT,
                  seed=seed + 714 + int(sx), arch=True)
        banner(mb, sx * 42, 190.0, 100.4, 0.0, 20.0, 44.0, RED, seed=seed + 720 + int(sx))
        for wz in (-44.0, 30.0):
            window_at(mb, sx * 116, 138, wz, 24, 46, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                      seed=seed + 725 + int(sx * 5 + wz), arch=True)
            window_at(mb, sx * 116, 74, wz, 20, 34, sx * math.pi * 0.5, 'glass', (1.0, 0.88, 0.62), TIMBER_DARK_TINT,
                      seed=seed + 729 + int(sx * 5 + wz), arch=True)
    window_at(mb, 0, 140, -99.0, 36, 52, math.pi, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 740, arch=True)

    # Upper hall block above the donjon's rear half.
    rbox(mb, 0, 232, -38, 170, 74, 118, 'stone', stone_t,
         {'round': 0.3, 'seg': 2, 'noise': 0.34, 'seed': seed + 750, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 268.4, -38, 178, 5.6, 126, 'stone_pale', pale,
         {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': seed + 752, 'uv_rect': (0.0, 1.0, 0.0, 0.36)})
    for mx in (-66.0, -20.0, 20.0, 66.0):
        for mz in (20.0, -96.0):
            rbox(mb, mx, 277.0, mz, 22, 12, 16, 'stone', wall_cols[1], {'round': 0.4, 'seg': 2, 'noise': 0.24, 'seed': seed + 760 + int(mx + mz), 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, mx, 283.6, mz, 24, 3.4, 18, 'stone_pale', pale, {'round': 0.32, 'seg': 1, 'seed': seed + 763 + int(mx + mz), 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
    for sx in (-1.0, 1.0):
        window_at(mb, sx * 48, 244, 21.4, 24, 38, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 770 + int(sx), arch=True)
        window_at(mb, sx * 86, 238, -32, 22, 40, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 774 + int(sx), arch=True)
    window_at(mb, 0, 238, -96.0, 30, 36, math.pi, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 780, arch=True)

    # Great central tower rising through the donjon roof to the spire.
    lathe(mb, 0, 0, [(190, 52.0, 0.92), (198, 54.0, 1.0), (206, 53.0, 0.98), (300, 47.4, 1.0),
                     (450, 44.0, 0.97), (458, 44.0, 0.94)], 12, 'stone', stone_t,
          {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for yy, ra, rb in ((296.0, 46.6, 48.6), (402.0, 44.6, 46.4)):
        lathe(mb, 0, 0, [(yy, ra, 0.92), (yy + 1.4, rb, 1.0), (yy + 8.2, rb, 1.0), (yy + 10.2, ra - 0.8, 0.92)], 12,
              'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    # Windows and arrow slits around the great tower (front, sides, back).
    for k in range(4):
        ang = k * TAU / 4  # 0=+Z front, PI/2=+X, PI=+Z back, 3PI/2=-X
        dxs = math.sin(ang); dzs = math.cos(ang)
        ry_ = ang
        for yy, rr, ww, hh, ar in ((242.0, 50.2, 20, 36, True), (340.0, 47.2, 18, 34, True), (424.0, 44.8, 16, 26, True)):
            wx = dxs * (rr + 1.2); wz = dzs * (rr + 1.2)
            window_at(mb, wx, yy, wz, ww, hh, ry_, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                      seed=seed + 800 + k * 9 + int(yy), arch=ar)
        arrow_slit(mb, dxs * 49.6, 272.0, dzs * 49.6, ry_, w=7.0, h=26.0, seed=seed + 820 + k)
    # Parapet drum and merlons.
    lathe(mb, 0, 0, [(450, 44.0, 0.95), (454, 48.6, 1.0), (460, 48.6, 1.0), (462, 45.4, 0.92)], 12, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    for c in range(8):
        a = c * TAU / 8 + TAU / 16
        px = math.cos(a) * 45.0; pz = math.sin(a) * 45.0
        rbox(mb, px, 470.0, pz, 17.0, 13.0, 17.0, 'stone', wall_cols[c % 7],
             {'round': 0.36, 'seg': 2, 'noise': 0.28, 'ry': -a, 'seed': seed + 840 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
        rbox(mb, px, 477.6, pz, 19.0, 3.6, 19.0, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'ry': -a, 'seed': seed + 844 + c, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
        ball(mb, px, 480.2, pz, 3.2, 3.2, 3.2, 'gold', GOLD, {'sides': 6, 'rings': 3})
    # Great spire roof, finial pole, golden orb and pennant (~590 tall).
    cone_roof(mb, 0, 0, 462.0, 84.0, 47.4, 3.6, 'slate', SLATE_TINT, bands=4, segs=16, lip_scale=1.06, seed=seed + 860)
    pole(mb, (0, 546.0, 0), (0, 574.0, 0), 3.6, 2.4, 'timber', TIMBER_DARK_TINT,
         {'sides': 7, 'rings': 2, 'seed': seed + 870})
    ball(mb, 0, 576.2, 0, 7.4, 7.4, 7.4, 'gold', GOLD, {'sides': 8, 'rings': 4})
    pennant(mb, 1.0, 576.0, 0.0, 46.0, 20.0, (0.9, 0.6, 0.2), seed=seed + 874, dirx=1.0)
    # Banners on the great tower below the parapet.
    for k in range(4):
        ang = k * TAU / 4
        dxs = math.sin(ang); dzs = math.cos(ang)
        banner(mb, dxs * 44.0, 444.0, dzs * 44.0 + 0.0, ang, 22.0, 40.0, RED, seed=seed + 880 + k)

    # Moss, ivy, tufts and flowers around the plinth and walls.
    moss_patch(mb, -170.0, 15.6, 120.0, 20.0, 10.0, seed=seed + 900, n=4)
    moss_patch(mb, 175.0, 15.6, -110.0, 18.0, 9.0, seed=seed + 901, n=3)
    moss_patch(mb, 130.0, 30.5, 132.0, 14.0, 8.0, seed=seed + 902, n=3)
    ivy_patch(mb, [(-188, 40, 160), (-186, 80, 164), (-184, 118, 162)], seed=seed + 905, r=3.8)
    ivy_patch(mb, [(186, 34, -156), (185, 74, -160), (184, 108, -158)], seed=seed + 906, r=3.6)
    _base_dressing(mb, 208, 170, seed + 910, tufts=2, flowers=3, y=10.0)
    _base_dressing(mb, 208, -172, seed + 916, tufts=2, flowers=2, y=10.0)
    _base_dressing(mb, 208, 6, seed + 922, tufts=1, flowers=2, y=10.0)


def build_castle_gatehouse(mb):
    """Grand twin-towered gatehouse for Highstone Keep: twin drum towers,
    battlemented bridge lintel with a raised portcullis, grand banners and
    glowing lantern windows (~396 wide x ~104 deep x ~390 tall). Front +Z."""
    seed = 1011
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT
    RED = (0.84, 0.32, 0.25)
    GOLD = GOLD_TINT
    wall_cols = [_town_wall_block_col(k) for k in range(1, 8)]

    rbox(mb, 0, 6, 0, 420, 12, 118, 'stone', dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.5, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 13.4, 0, 404, 4.8, 106, 'stone_pale', pale,
         {'round': 0.26, 'seg': 1, 'noise': 0.2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})

    # Twin drum towers at x = ±145, r 44, rising to cone roofs.
    for sx in (-1.0, 1.0):
        tx = sx * 145.0
        r = 44.0
        lathe(mb, tx, 0, [(12, r * 0.9, 0.9), (16, r + 3.0, 0.96), (24, r + 2.6, 1.0), (56, r + 1.8, 0.94)], 12,
              'stone', mul_col(dark, 0.92), {'uv_rect': (0.0, 1.0, 0.0, 0.82)})
        lathe(mb, tx, 0, [(24, r + 1.2, 0.94), (32, r + 0.6, 1.0), (170, r - 2.4, 1.0), (230, r - 4.0, 0.98), (296, r - 4.8, 0.95)], 12,
              'stone', stone_t, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        for yy, rr in ((92.0, r + 0.2), (212.0, r - 4.4)):
            lathe(mb, tx, 0, [(yy, rr, 0.92), (yy + 1.6, rr + 2.8, 1.0), (yy + 7.0, rr + 2.8, 1.0), (yy + 9.0, rr, 0.92)], 12,
                  'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        # arrow slits and arched windows around the towers
        for k in range(4):
            ang = k * TAU / 4
            dxs = math.sin(ang); dzs = math.cos(ang)
            arrow_slit(mb, tx + dxs * (r - 0.6), 132.0, dzs * (r - 0.6), ang, w=7.0, h=28.0, seed=seed + 10 + int(sx * 5) + k)
            window_at(mb, tx + dxs * (r - 3.4), 252.0, dzs * (r - 3.4), 20, 36, ang, 'glass', (1.0, 0.92, 0.68),
                      TIMBER_DARK_TINT, seed=seed + 30 + int(sx * 5) + k, arch=True)
        # parapet drum, merlons, cone roof and finial
        lathe(mb, tx, 0, [(296, r - 4.8, 0.95), (300, r + 1.0, 1.0), (305, r + 1.2, 1.0), (307, r - 1.4, 0.92)], 12,
              'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        for c in range(8):
            a = c * TAU / 8 + TAU / 16
            px = tx + math.cos(a) * (r - 1.8)
            pz = math.sin(a) * (r - 1.8)
            rbox(mb, px, 317.0, pz, 14.0, 12.0, 14.0, 'stone', wall_cols[(c + 2) % 7],
                 {'round': 0.36, 'seg': 2, 'noise': 0.28, 'ry': -a, 'seed': seed + 60 + int(sx * 3) + c, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, px, 324.2, pz, 16.0, 3.6, 16.0, 'stone_pale', pale,
                 {'round': 0.32, 'seg': 1, 'ry': -a, 'seed': seed + 64 + int(sx * 3) + c, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
            ball(mb, px, 326.8, pz, 2.8, 2.8, 2.8, 'gold', GOLD, {'sides': 6, 'rings': 3})
        cone_roof(mb, tx, 0, 307.0, 52.0, r + 2.0, 4.2, 'slate', SLATE_TINT, bands=4, segs=14, lip_scale=1.05, seed=seed + 70 + int(sx * 3))
        pole(mb, (tx, 359.0, 0), (tx, 379.0, 0), 3.4, 2.4, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 2, 'seed': seed + 74 + int(sx * 3)})
        ball(mb, tx, 381.2, 0, 6.4, 6.4, 6.4, 'gold', GOLD, {'sides': 8, 'rings': 4})
        pennant(mb, tx + 1.0, 381.0, 0.0, 38.0, 16.0, (0.9, 0.62, 0.2), seed=seed + 78 + int(sx * 3), dirx=1.0)
        banner(mb, tx, 206.0, r - 3.0, 0.0, 24.0, 62.0, RED, seed=seed + 80 + int(sx * 3))
        lantern_at(mb, tx, 214.0, r + 1.6, scale=0.74, seed=seed + 84 + int(sx * 3), col=(1.0, 0.86, 0.52))

    # Gate piers at x = ±100 (42 wide, 56 deep), clear passage 158 wide.
    for sx in (-1.0, 1.0):
        px_ = sx * 100.0
        rbox(mb, px_, 34, 0, 46, 40, 60, 'stone', mul_col(dark, 0.9),
             {'round': 0.34, 'seg': 2, 'noise': 0.34, 'seed': seed + 110 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
        rbox(mb, px_, 150, 0, 40, 204, 50, 'stone', stone_t,
             {'round': 0.34, 'seg': 2, 'noise': 0.3, 'seed': seed + 114 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, px_, 88, 0, 43, 8.0, 53, 'stone_pale', pale,
             {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': seed + 118 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        rbox(mb, px_, 242, 0, 44, 8.0, 54, 'stone_pale', pale,
             {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': seed + 121 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        shield_plaque(mb, px_, 180.0, 27.0, 0.0, w=22.0, h=28.0, col=GOLD, seed=seed + 125 + int(sx))
        arrow_slit(mb, px_, 120.0, 26.2, 0.0, w=7.0, h=26.0, seed=seed + 128 + int(sx))
        lantern_at(mb, px_ - sx * 12.0, 166.0, 30.0, scale=0.7, seed=seed + 131 + int(sx), col=(1.0, 0.86, 0.52))

    # Battlemented bridge lintel spanning the passage (underside at y 216).
    rbox(mb, 0, 236, 0, 250, 40, 46, 'stone', stone_t,
         {'round': 0.34, 'seg': 2, 'noise': 0.32, 'seed': seed + 150, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 258.6, 0, 260, 5.4, 50, 'stone_pale', pale,
         {'round': 0.34, 'seg': 1, 'noise': 0.2, 'seed': seed + 153, 'uv_rect': (0.0, 1.0, 0.0, 0.36)})
    for mx in (-114.0, -70.0, -24.0, 24.0, 70.0, 114.0):
        rbox(mb, mx, 269.0, 0, 24, 13, 40, 'stone', wall_cols[(int(mx / 24) + 3) % 7],
             {'round': 0.4, 'seg': 2, 'noise': 0.26, 'seed': seed + 160 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
        rbox(mb, mx, 276.0, 0, 26, 3.6, 42, 'stone_pale', pale,
             {'round': 0.32, 'seg': 1, 'seed': seed + 164 + int(mx), 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
    # Raised iron portcullis bars hanging under the arch (clear above the hero).
    for gx in (-60.0, -40.0, -20.0, 0.0, 20.0, 40.0, 60.0):
        pole(mb, (gx, 214.0, 0.0), (gx, 238.0, 0.0), 2.2, 1.8, 'iron', mul_col(IRON_TINT, 0.42),
             {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 170 + int(gx)})
    rbox(mb, 0, 218.0, 0, 142, 4.2, 4.2, 'iron', mul_col(IRON_TINT, 0.45), {'round': 0.4, 'seg': 1, 'seed': seed + 176})
    for gx in (-60.0, -30.0, 0.0, 30.0, 60.0):
        ball(mb, gx, 238.0, 0, 3.4, 3.4, 3.4, 'gold', GOLD, {'sides': 6, 'rings': 3})
    # Gold keystone and grand banner hung over the gate.
    ball(mb, 0, 230.0, 24.4, 6.0, 6.0, 3.0, 'gold', GOLD, {'sides': 8, 'rings': 4})
    banner(mb, 0, 216.0, 24.6, 0.0, 72.0, 96.0, RED, seed=seed + 180, emblem='gold')
    for sx in (-1.0, 1.0):
        banner(mb, sx * 44.0, 226.0, 23.4, 0.0, 28.0, 66.0, (0.94, 0.74, 0.28), seed=seed + 185 + int(sx), emblem='gold')

    moss_patch(mb, -130.0, 15.8, 30.0, 18.0, 9.0, seed=seed + 200, n=3)
    moss_patch(mb, 130.0, 15.8, -30.0, 16.0, 8.0, seed=seed + 201, n=3)
    ivy_patch(mb, [(134, 40, 43.0), (136, 90, 45.0), (135, 150, 42.0)], seed=seed + 205, r=3.8)
    ivy_patch(mb, [(-136, 36, -42.0), (-135, 86, -45.0)], seed=seed + 206, r=3.6)
    _base_dressing(mb, 152, 48, seed + 210, tufts=2, flowers=3, y=10.0)
    _base_dressing(mb, -152, -50, seed + 216, tufts=2, flowers=2, y=10.0)


def build_lighthouse(mb):
    """Tall round stone harbor lighthouse: stepped plinth, tapered shaft with
    pale bands, iron balcony gallery, glowing lantern room, slate cone roof
    and golden finial (~132 dia x ~424 tall)."""
    seed = 1021
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT

    # Stepped stone plinth.
    lathe(mb, 0, 0, [(0, 72.0, 0.88), (6, 70.0, 0.95), (14, 64.0, 1.0), (20, 60.0, 0.96), (22, 56.0, 0.92)], 16,
          'stone', dark, {'uv_rect': (0.0, 1.0, 0.0, 0.58)})
    lathe(mb, 0, 0, [(20, 54.0, 0.94), (27, 51.0, 1.0), (32, 48.0, 0.96)], 16, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.48)})
    # Tapered shaft.
    lathe(mb, 0, 0, [(30, 46.0, 0.92), (58, 44.0, 1.0), (96, 41.6, 1.0), (120, 40.2, 0.98), (180, 37.0, 1.0),
                     (232, 34.0, 1.0), (250, 33.2, 0.96), (310, 29.6, 1.0)], 16, 'stone', stone_t,
          {'uv_rect': (0.0, 1.0, 0.0, 0.94)})
    # Pale stone ring courses at the base and mid-shaft.
    for yy, ra, rb in ((86.0, 42.0, 44.2), (170.0, 37.6, 39.8), (236.0, 34.6, 36.6)):
        lathe(mb, 0, 0, [(yy, ra, 0.92), (yy + 1.6, rb, 1.0), (yy + 6.4, rb, 1.0), (yy + 8.2, ra, 0.92)], 16,
              'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})

    # Arched front doorway and glowing shaft windows / arrow slits.
    door_at(mb, 0, 52, 45.6, 32, 64, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 20)
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 23.0, 20, 47.0), (sx * 23.0, 86, 47.0), 5.6, 5.0, 'stone_pale', pale,
             {'sides': 7, 'rings': 2, 'seed': seed + 23 + int(sx)})
        ball(mb, sx * 23.0, 87.0, 47.0, 5.8, 5.8, 5.8, 'stone_pale', pale, {'sides': 8, 'rings': 4})
        lantern_at(mb, sx * 34.0, 92.0, 40.0, scale=0.6, seed=seed + 26 + int(sx), col=(1.0, 0.86, 0.52))
    for k in range(4):
        ang = k * TAU / 4 + TAU / 8
        dxs = math.sin(ang); dzs = math.cos(ang)
        for yy, rr, ww, hh in ((122.0, 39.6, 18, 30), (192.0, 35.6, 16, 26)):
            window_at(mb, dxs * (rr + 0.8), yy, dzs * (rr + 0.8), ww, hh, ang, 'glass', (1.0, 0.92, 0.68),
                      TIMBER_DARK_TINT, seed=seed + 40 + k * 7 + int(yy), arch=True)
        arrow_slit(mb, dxs * 40.2, 60.0, dzs * 40.2, ang, w=6.0, h=22.0, seed=seed + 60 + k)
        arrow_slit(mb, dxs * 35.2, 150.0, dzs * 35.2, ang, w=6.0, h=22.0, seed=seed + 64 + k)
        arrow_slit(mb, dxs * 30.2, 268.0, dzs * 30.2, ang, w=6.0, h=20.0, seed=seed + 68 + k)

    # Iron band at the gallery base and the balcony gallery (y 310-336).
    lathe(mb, 0, 0, [(304, 29.8, 0.95), (308, 31.6, 1.0), (313, 31.6, 0.96)], 16, 'iron', mul_col(IRON_TINT, 0.5),
          {'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    lathe(mb, 0, 0, [(312, 34.0, 0.9), (318, 37.0, 1.0), (332, 37.0, 0.98), (336, 36.0, 0.94)], 16, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    ring(mb, 0, 336.0, 0, 36.0, 1.8, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.5), opts={'segs': 16, 'tubes': 4})
    for c in range(12):
        a = c * TAU / 12
        px = math.cos(a) * 35.4; pz = math.sin(a) * 35.4
        pole(mb, (px, 336.0, pz), (px, 348.0, pz), 1.5, 1.3, 'iron', mul_col(IRON_TINT, 0.52),
             {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 90 + c})
        ball(mb, px, 349.4, pz, 1.8, 1.8, 1.8, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    ring(mb, 0, 347.0, 0, 35.4, 1.4, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.52), opts={'segs': 16, 'tubes': 4})
    # Balcony railing stays out of the shaft silhouette.
    lathe(mb, 0, 0, [(336, 30.0, 0.95), (342, 28.0, 1.0)], 16, 'stone', stone_t, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})

    # Lantern room (y 342-382) with glowing glass panes and iron cage posts.
    lathe(mb, 0, 0, [(342, 25.0, 0.92), (346, 26.6, 1.0), (380, 24.4, 0.98), (382, 22.4, 0.92)], 12, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    for k in range(8):
        a = k * TAU / 8 + TAU / 16
        dxs = math.sin(a); dzs = math.cos(a)
        rbox(mb, dxs * 25.8, 362.0, dzs * 25.8, 11.0, 30.0, 3.2, 'glass', (1.0, 0.94, 0.7),
             {'round': 0.3, 'seg': 1, 'ry': a, 'seed': seed + 120 + k, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, dxs * 27.0, 362.0, dzs * 27.0, 15.0, 34.0, 2.0, 'iron', mul_col(IRON_TINT, 0.42),
             {'round': 0.3, 'seg': 1, 'ry': a, 'seed': seed + 124 + k})
    ring(mb, 0, 362.0, 0, 27.2, 1.6, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.46), opts={'segs': 14, 'tubes': 4})
    ring(mb, 0, 380.0, 0, 24.6, 1.8, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.46), opts={'segs': 14, 'tubes': 4})
    ball(mb, 0, 362.0, 0, 9.0, 12.0, 9.0, 'glass', (1.0, 0.96, 0.72), {'sides': 10, 'rings': 6,
                                                                          'col_top': (1.0, 0.99, 0.86)})

    # Slate cone roof, iron finial pole, golden orb and sun disc (~424 tall).
    cone_roof(mb, 0, 0, 382.0, 30.0, 26.8, 3.2, 'slate', SLATE_TINT, bands=3, segs=16, lip_scale=1.05, seed=seed + 150)
    pole(mb, (0, 408.0, 0), (0, 418.0, 0), 2.6, 1.8, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 6, 'rings': 1, 'seed': seed + 153})
    ball(mb, 0, 419.6, 0, 4.6, 4.6, 4.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    for k in range(6):
        ang = TAU * k / 6
        pole(mb, (math.cos(ang) * 5.0, 419.6 + math.sin(ang) * 5.0, 0), (math.cos(ang) * 9.6, 419.6 + math.sin(ang) * 9.6, 0),
             1.4, 0.6, 'gold', GOLD_TINT, {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 156 + k})

    moss_patch(mb, -36.0, 22.4, 30.0, 16.0, 10.0, seed=seed + 170, n=3)
    moss_patch(mb, 38.0, 20.6, -26.0, 14.0, 9.0, seed=seed + 171, n=2)
    ivy_patch(mb, [(-40, 26, 34.0), (-38, 70, 40.0), (-34, 130, 36.0)], seed=seed + 175, r=3.6)
    tuft(mb, -50.0, 20.0, 26.0, h=15.0, seed=seed + 180, blades=5)
    tuft(mb, 48.0, 18.0, -30.0, h=13.0, seed=seed + 181, blades=4)
    flower(mb, -44.0, 19.0, -34.0, h=10.0, col=(1.0, 0.86, 0.58), seed=seed + 184)
    flower(mb, 52.0, 19.0, 30.0, h=10.0, col=(0.98, 0.8, 1.0), seed=seed + 185)


def build_harbor_warehouse(mb):
    """Waterfront warehouse: stone ground storey with arched cargo doors,
    timber loft with hoist boom, pulley and hanging crate, slate roof with
    timber gables, barrels and ivy (~340 wide x ~190 deep x ~250 tall)."""
    seed = 1031
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT

    rbox(mb, 0, 6, 0, 356, 12, 206, 'stone', dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.5, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 13.4, 0, 340, 4.8, 190, 'stone_pale', pale,
         {'round': 0.26, 'seg': 1, 'noise': 0.2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    # Stone ground storey (dark base course + stone walls).
    rbox(mb, 0, 32, 0, 318, 40, 172, 'stone', mul_col(dark, 0.94),
         {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': seed + 4, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    rbox(mb, 0, 80, 0, 310, 96, 164, 'stone', stone_t,
         {'round': 0.28, 'seg': 2, 'noise': 0.32, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 148, 86, sz * 76, 26, 116, 26, 'stone_pale', pale,
                 {'round': 0.36, 'seg': 2, 'noise': 0.26, 'seed': seed + 10 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    # Arched cargo doors on the front (south) face at z = +82.6.
    door_at(mb, -70, 50, 82.6, 56, 72, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 20)
    door_at(mb, 70, 50, 82.6, 56, 72, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 24)
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 100.0, 14, 84.0), (sx * 100.0, 88, 84.0), 6.6, 6.0, 'stone_pale', pale,
             {'sides': 7, 'rings': 2, 'seed': seed + 27 + int(sx)})
        ball(mb, sx * 100.0, 90.0, 84.0, 6.8, 6.8, 6.8, 'stone_pale', pale, {'sides': 8, 'rings': 4})
        window_at(mb, sx * 134.0, 84, 82.6, 22, 40, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 30 + int(sx), arch=True)
        window_at(mb, sx * 164.6, 84, 20, 24, 40, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 34 + int(sx), arch=True)
        window_at(mb, sx * 164.6, 84, -46, 24, 40, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 38 + int(sx), arch=True)
    window_at(mb, 0, 92, -82.6, 30, 36, math.pi, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 42, arch=True)

    # Timber loft storey (y 126-186) with corner posts, beams and rail band.
    rbox(mb, 0, 156, 0, 300, 60, 152, 'timber', TIMBER_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.3, 'seed': seed + 50, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            pole(mb, (sx * 146.0, 128, sz * 72.0), (sx * 146.0, 186, sz * 72.0), 5.6, 4.8, 'timber', TIMBER_DARK_TINT,
                 {'sides': 6, 'rings': 2, 'seed': seed + 55 + int(sx * 3 + sz)})
    rbox(mb, 0, 130.4, 0, 304, 5.0, 156, 'timber', TIMBER_DARK_TINT,
         {'round': 0.32, 'seg': 1, 'noise': 0.16, 'seed': seed + 58})
    rbox(mb, 0, 183.6, 0, 304, 5.0, 156, 'timber', TIMBER_DARK_TINT,
         {'round': 0.32, 'seg': 1, 'noise': 0.16, 'seed': seed + 60})
    # Loft door, balcony ledge and hoist boom with pulley and hanging crate.
    door_at(mb, 0, 150, 76.8, 34, 52, 0.0, door_col=(0.88, 0.82, 0.68), frame_col=TIMBER_DARK_TINT, seed=seed + 70)
    rbox(mb, 0, 128.0, 88.0, 76, 4.4, 16, 'timber', TIMBER_DARK_TINT,
         {'round': 0.3, 'seg': 1, 'seed': seed + 74})
    pole(mb, (0, 186, 82), (0, 214, 128), 5.2, 3.6, 'timber', TIMBER_DARK_TINT,
         {'sides': 7, 'rings': 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 76})
    pole(mb, (0, 214, 128), (0, 198, 140), 3.4, 2.2, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 2, 'seed': seed + 78})
    ring(mb, 0, 205.0, 132.0, 7.0, 1.6, axis=(0, 0, 1), cell='iron', col=mul_col(IRON_TINT, 0.5),
         opts={'segs': 10, 'tubes': 4})
    ball(mb, 0, 214.0, 128.0, 4.6, 4.6, 4.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pole(mb, (0, 205, 132), (0, 156, 132), 1.4, 1.2, 'timber', TIMBER_LIGHT_TINT, {'sides': 5, 'rings': 1, 'caps': False})
    crate(mb, 0, 132, 132, 32, 22, 26, (0.95, 0.88, 0.74), seed=seed + 80)
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 20.0, 156, 132), (sx * 16.0, 206, 132), 1.4, 1.2, 'timber', TIMBER_DARK_TINT,
             {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 82 + int(sx)})
    for sx in (-1.0, 1.0):
        window_at(mb, sx * 96.0, 154, 76.8, 24, 36, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 86 + int(sx), arch=True)
        window_at(mb, sx * 150.6, 154, 20, 24, 34, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 90 + int(sx), arch=True)
        window_at(mb, sx * 150.6, 154, -48, 24, 34, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 94 + int(sx), arch=True)
    window_at(mb, 0, 154, -76.8, 28, 34, math.pi, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 98, arch=True)
    lantern_at(mb, 44.0, 134.0, 90.0, scale=0.72, seed=seed + 100, col=(1.0, 0.86, 0.52))

    # Slate pitched roof (ridge along X at z = 0) with timber gables.
    add_roof(mb, 0, 246, 186, 78, 150, 146, 'slate', SLATE_TINT, courses=4, lift=2.2, thick=3.4,
             seed=seed + 110, gable_cell='timber', gable_col=TIMBER_TINT, gable_thk=10.0)
    chimney(mb, -92.0, -34.0, 216, 262, 30, 30, seed=seed + 118, col=STONE_TINT)
    # Roof dormer over the front slope with glowing window.
    rbox(mb, 96.0, 214, 44, 38, 36, 34, 'timber', TIMBER_TINT,
         {'round': 0.24, 'seg': 1, 'noise': 0.26, 'seed': seed + 120, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    window_at(mb, 96.0, 216, 62.4, 20, 24, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 122, arch=True)
    rbox(mb, 96.0, 234, 44, 44, 4.4, 40, 'slate', SLATE_TINT, {'round': 0.34, 'seg': 1, 'seed': seed + 124})

    # Cargo barrels and crates staged at the front corners and loft ledge.
    barrel(mb, -126, 14, 100, 12, 24, seed=seed + 130)
    barrel(mb, -100, 14, 102, 11, 22, seed=seed + 131)
    crate(mb, 126, 14, 102, 26, 20, 24, seed=seed + 132)
    barrel(mb, 40, 130, 98, 8.5, 17, seed=seed + 133)
    crate(mb, -38, 130, 100, 20, 15, 18, seed=seed + 134)

    moss_patch(mb, -150.0, 15.8, 80.0, 18.0, 9.0, seed=seed + 140, n=3)
    moss_patch(mb, 152.0, 15.8, -70.0, 16.0, 8.0, seed=seed + 141, n=2)
    ivy_patch(mb, [(-148, 40, 80.0), (-147, 90, 82.0), (-146, 124, 80.0)], seed=seed + 145, r=3.8)
    ivy_patch(mb, [(150, 44, -70.0), (149, 80, -72.0)], seed=seed + 146, r=3.4)
    _base_dressing(mb, 168, 96, seed + 150, tufts=2, flowers=2, y=10.0)
    _base_dressing(mb, -168, -100, seed + 156, tufts=2, flowers=2, y=10.0)


def build_docked_boat(mb):
    """Docked wooden sailing boat: lofted plank hull with painted waterline
    stripe, gunwale rails, stern deckhouse, mast and billowed cloth sail,
    bowsprit, rigging, anchor, deck cargo and stern lantern. Authored with
    the waterline at local y 16 (deck y 30-35); JS places it at fixedY -30
    so the waterline sits at the lake surface (-14)."""
    seed = 1041
    hull_col = mul_col(TIMBER_TINT, 0.86)
    hull_dark = mul_col(TIMBER_DARK_TINT, 0.82)
    stripe = (0.42, 0.62, 0.88)
    stripe2 = (0.96, 0.92, 0.84)
    sail_col = (0.98, 0.94, 0.86)

    # Hull stations: (x, half-beam at deck, keel drop, sheer rise at bow/stern).
    stations = [
        (-88.0, 14.0, 16.0, 10.0),   # stern
        (-72.0, 22.0, 18.0, 6.0),
        (-42.0, 30.0, 19.0, 2.0),
        (0.0, 32.0, 19.0, 0.0),
        (44.0, 28.0, 18.0, 2.0),
        (76.0, 18.0, 15.0, 7.0),
        (96.0, 4.0, 10.0, 14.0),    # bow stem
    ]
    # Loft hull sides with 4 bands (keel, bilge, waterline stripe, upper, gunwale).
    def hull_station(x, w, keel_drop, sheer):
        deck_y = 32.0 + sheer
        keel_y = 10.0 - keel_drop * 0.15 + 2.0
        rings = [
            (0.0, keel_y + 2.0),          # keel centre
            (0.36, keel_y + 3.6),         # bilge bottom
            (0.62, 16.0 + sheer * 0.4),   # waterline stripe bottom
            (0.76, 19.5 + sheer * 0.5),   # waterline stripe top
            (0.9, deck_y - 6.0),
            (1.0, deck_y),                # gunwale
        ]
        return x, rings, w, deck_y

    hull_bands = []
    for (x, w, kd, sh) in stations:
        sx_, rings, w_, dy_ = hull_station(x, w, kd, sh)
        hull_bands.append((sx_, rings, w_, dy_))
    # Build each hull side as strips along X with rounded bilge, using
    # lathe-like columns: 4 lengthwise segments between stations, cross-section
    # vertices from keel to gunwale for both port (+Z) and starboard (-Z).
    nSt = len(hull_bands)
    nRing = 6
    for side_z in (1.0, -1.0):
        # hull side shell: points for each station and ring
        base = len(mb.pos)
        for si in range(nSt):
            x, rings, w, dy = hull_bands[si]
            for ri, (f, y) in enumerate(rings):
                zz = side_z * w * f
                # hollow of the hull: near the keel the hull is narrower
                yy = y
                colr = hull_col
                if ri == 2 or ri == 3:
                    colr = stripe if ri == 3 else stripe2
                elif ri == 4:
                    colr = mul_col(hull_col, 0.95)
                mb.vert(x, yy, zz, cell_uv('timber' if ri != 3 else 'cloth', si / (nSt - 1.0), ri / 5.0), colr,
                        flat=None)
        for si in range(nSt - 1):
            for ri in range(nRing - 1):
                a = base + si * nRing + ri
                b = base + (si + 1) * nRing + ri
                c = base + (si + 1) * nRing + ri + 1
                d = base + si * nRing + ri + 1
                if side_z > 0:
                    mb.tri(a, b, c)
                    mb.tri(a, c, d)
                else:
                    mb.tri(a, c, b)
                    mb.tri(a, d, c)
    # Transom (stern) and stem faces closing the hull ends.
    for (idx, xsgn) in ((0, -1.0), (nSt - 1, 1.0)):
        x, rings, w, dy = hull_bands[idx]
        fx = x + xsgn * 0.2
        fn = (xsgn, 0.0, 0.0)
        pts = []
        for side_z in (1.0, -1.0):
            for ri, (f, y) in enumerate(rings):
                zz = side_z * w * f
                pts.append((zz, y))
        # Fill the end face as a fan from the keel centre.
        cxv = mb.vert(fx, rings[0][1], 0.0, cell_uv('timber', 0.5, 0.2), hull_dark, flat=fn)
        rim = []
        for (zz, yy) in pts:
            rim.append(mb.vert(fx, yy, zz, cell_uv('timber', 0.5 + zz / (w * 2.0), yy / 44.0), hull_dark, flat=fn))
        for k in range(len(rim)):
            mb.tri(cxv, rim[k], rim[(k + 1) % len(rim)])

    # Deck planking spanning the hull top (y = 32 + sheer varies, keep flat 33).
    deck_y = 33.0
    for si in range(nSt - 1):
        x0, w0, dy0 = hull_bands[si][0], hull_bands[si][2], hull_bands[si][3]
        x1, w1, dy1 = hull_bands[si + 1][0], hull_bands[si + 1][2], hull_bands[si + 1][3]
        za0, zb0 = -w0 * 0.86, w0 * 0.86
        za1, zb1 = -w1 * 0.86, w1 * 0.86
        y0 = max(deck_y, dy0 - 2.6); y1 = max(deck_y, dy1 - 2.6)
        ia = mb.vert(x0, y0, za0, cell_uv('timber', si * 0.3, 0.1), hull_col, flat=(0, 1, 0))
        ib = mb.vert(x1, y1, za1, cell_uv('timber', (si + 1) * 0.3, 0.1), hull_col, flat=(0, 1, 0))
        ic = mb.vert(x1, y1, zb1, cell_uv('timber', (si + 1) * 0.3, 0.9), hull_col, flat=(0, 1, 0))
        id_ = mb.vert(x0, y0, zb0, cell_uv('timber', si * 0.3, 0.9), hull_col, flat=(0, 1, 0))
        mb.tri(ia, ib, ic)
        mb.tri(ia, ic, id_)
    # Gunwale rails (rounded timber strips) along both sides and around the stern.
    for side_z in (1.0, -1.0):
        for si in range(nSt - 1):
            x0, w0, dy0 = hull_bands[si][0], hull_bands[si][2], hull_bands[si][3]
            x1, w1, dy1 = hull_bands[si + 1][0], hull_bands[si + 1][2], hull_bands[si + 1][3]
            p0 = (x0, dy0 + 1.4, side_z * w0)
            p1 = (x1, dy1 + 1.4, side_z * w1)
            pole(mb, p0, p1, 2.4, 2.2, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2, 'seed': seed + si + int(side_z)})
    pole(mb, (-88.0, 43.0, 14.0), (-88.0, 43.0, -14.0), 2.4, 2.4, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})

    # Stern deckhouse / cabin with rounded roof, window and lantern.
    rbox(mb, -66.0, 48.0, 0, 34, 30, 34, 'timber', TIMBER_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.26, 'seed': seed + 30, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, -66.0, 64.0, 0, 38, 4.4, 38, 'timber', TIMBER_DARK_TINT,
         {'round': 0.34, 'seg': 1, 'seed': seed + 33})
    window_at(mb, -66.0, 50.0, 17.6, 16, 18, 0.0, 'glass', (1.0, 0.9, 0.64), TIMBER_DARK_TINT, seed=seed + 35)
    window_at(mb, -66.0, 50.0, -17.6, 16, 18, math.pi, 'glass', (1.0, 0.9, 0.64), TIMBER_DARK_TINT, seed=seed + 37)
    lantern_at(mb, -84.0, 56.0, 0.0, scale=0.62, seed=seed + 40, col=(1.0, 0.86, 0.52))

    # Mast, yard, billowed sail, bowsprit and rigging.
    pole(mb, (8.0, 30.0, 0), (8.0, 168.0, 0), 4.2, 2.6, 'timber', TIMBER_DARK_TINT,
         {'sides': 8, 'rings': 4, 'bulge': 1.2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 50})
    ball(mb, 8.0, 170.0, 0, 4.6, 4.6, 4.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pole(mb, (-26.0, 124.0, 0), (44.0, 118.0, 0), 2.4, 1.8, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
    # Billowed sail: two curved sheets (front and back) between the yard and the mast foot.
    def sail_sheet(facing, sgn):
        base = len(mb.pos)
        nx, ny = 5, 4
        zbow = 12.0 * facing
        for ix in range(nx + 1):
            for iy in range(ny + 1):
                u = ix / nx; v = iy / ny
                x = -26.0 + u * 68.0 + 6.0 * math.sin(v * math.pi) * 0.2
                y = 124.0 - v * 88.0 + (1.0 - abs(u - 0.5) * 2.0) * 4.0
                bow = math.sin(u * math.pi) * math.sin(v * math.pi) * zbow
                zz = bow + facing * 0.6
                colf = 0.86 + 0.16 * math.sin(u * 3.1 + v * 2.4)
                colr = mul_col(sail_col, colf)
                if abs(v - 0.5) < 0.08:
                    colr = mul_col(stripe, 0.9)
                mb.vert(x, y, zz, cell_uv('cloth', u, v), colr, flat=None)
        stride = ny + 1
        for ix in range(nx):
            for iy in range(ny):
                a = base + ix * stride + iy
                b = base + (ix + 1) * stride + iy
                c = base + (ix + 1) * stride + iy + 1
                d = base + ix * stride + iy + 1
                if facing > 0:
                    mb.tri(a, b, c); mb.tri(a, c, d)
                else:
                    mb.tri(a, c, b); mb.tri(a, d, c)
    sail_sheet(1.0, 1)
    sail_sheet(-1.0, -1)
    # Bowsprit and jib rigging.
    pole(mb, (88.0, 38.0, 0), (132.0, 52.0, 0), 3.2, 1.6, 'timber', TIMBER_DARK_TINT,
         {'sides': 6, 'rings': 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 60})
    ball(mb, 132.0, 52.0, 0, 2.8, 2.8, 2.8, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    pole(mb, (8.0, 160.0, 0), (132.0, 52.0, 0), 1.0, 1.0, 'timber', TIMBER_LIGHT_TINT, {'sides': 4, 'rings': 1, 'caps': False})
    pole(mb, (8.0, 158.0, 0), (-80.0, 44.0, 0), 1.0, 1.0, 'timber', TIMBER_LIGHT_TINT, {'sides': 4, 'rings': 1, 'caps': False})
    for sx in (-1.0, 1.0):
        pole(mb, (8.0, 150.0, 0), (sx * 84.0, 40.0, sx * 12.0), 1.0, 1.0, 'timber', TIMBER_LIGHT_TINT,
             {'sides': 4, 'rings': 1, 'caps': False, 'seed': seed + 64 + int(sx)})
    # Pennant at the mast head and a small flag at the stern.
    pennant(mb, 9.0, 172.0, 0.0, 32.0, 13.0, (0.9, 0.6, 0.22), seed=seed + 66, dirx=1.0)

    # Anchor hanging off the bow, deck cargo (barrels/crates), coiled rope.
    pole(mb, (70.0, 46.0, 0), (70.0, 20.0, 0), 1.6, 1.4, 'iron', mul_col(IRON_TINT, 0.5), {'sides': 5, 'rings': 1})
    ring(mb, 70.0, 19.0, 0, 8.0, 2.0, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.45), opts={'segs': 10, 'tubes': 4})
    rbox(mb, 70.0, 17.4, 0, 4.6, 8.0, 3.0, 'iron', mul_col(IRON_TINT, 0.5), {'round': 0.4, 'seg': 1})
    barrel(mb, -40.0, 34.0, 10.0, 7.4, 14.5, seed=seed + 70)
    barrel(mb, -30.0, 34.0, -12.0, 6.6, 13.0, seed=seed + 71)
    crate(mb, 28.0, 34.0, 6.0, 16, 12, 14, seed=seed + 72)
    ring(mb, -16.0, 35.0, 14.0, 7.6, 1.8, axis=(0, 1, 0), cell='cloth', col=(0.86, 0.74, 0.5), opts={'segs': 8, 'tubes': 4})
    ring(mb, -22.0, 35.6, 6.0, 6.8, 1.6, axis=(0, 1, 0), cell='cloth', col=(0.82, 0.7, 0.46), opts={'segs': 8, 'tubes': 4})


def build_wizard_tower(mb):
    """Tall multi-storey stone wizard tower for Crossroads Abbey's enclave:
    stepped plinth, four tapering storeys with glowing arched windows and
    balconies, floating rune rings, slates cone roof and golden arcane finial
    (~164 dia x ~700 tall)."""
    seed = 1051
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT
    ROBO = (0.36, 0.46, 0.86)
    ROBO2 = (0.88, 0.72, 0.3)
    rune_col = (0.55, 0.9, 1.0)

    # Stepped plinth and base drum.
    lathe(mb, 0, 0, [(0, 84.0, 0.88), (6, 82.0, 0.95), (14, 76.0, 1.0), (20, 72.0, 0.96), (22, 68.0, 0.92)], 16,
          'stone', dark, {'uv_rect': (0.0, 1.0, 0.0, 0.58)})
    lathe(mb, 0, 0, [(20, 66.0, 0.94), (28, 62.0, 1.0), (34, 58.0, 0.96)], 16, 'stone_pale', pale,
          {'uv_rect': (0.0, 1.0, 0.0, 0.48)})

    # Tier 1 (y 32-210): broad shaft.
    lathe(mb, 0, 0, [(32, 56.0, 0.92), (40, 55.4, 1.0), (100, 52.8, 1.0), (160, 50.4, 0.99), (196, 48.0, 1.0), (206, 47.4, 0.96)], 16,
          'stone', stone_t, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # Tier 2 (y 206-378)
    lathe(mb, 0, 0, [(206, 46.0, 0.94), (214, 44.4, 1.0), (280, 41.6, 1.0), (350, 39.0, 0.99), (368, 37.8, 1.0), (378, 37.2, 0.96)], 16,
          'stone', mul_col(stone_t, 0.98), {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # Tier 3 (y 378-520)
    lathe(mb, 0, 0, [(378, 36.0, 0.94), (386, 34.6, 1.0), (440, 32.6, 1.0), (490, 30.8, 0.99), (512, 29.8, 1.0), (520, 29.2, 0.96)], 16,
          'stone', mul_col(stone_t, 0.97), {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # Tier 4 (y 520-580): open-top gallery storey with bigger windows.
    lathe(mb, 0, 0, [(520, 28.0, 0.94), (528, 27.0, 1.0), (570, 25.6, 1.0), (580, 24.6, 0.95)], 16,
          'stone', mul_col(stone_t, 0.96), {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # Pale cornice bands marking each storey.
    for yy, ra, rb in ((196.0, 46.2, 50.6), (368.0, 36.4, 40.2), (512.0, 28.8, 32.2), (570.0, 24.2, 27.6)):
        lathe(mb, 0, 0, [(yy, ra, 0.92), (yy + 1.4, rb, 1.0), (yy + 7.2, rb, 1.0), (yy + 9.0, ra - 0.8, 0.92)], 16,
              'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    # Balcony rings under the tier 2 and tier 3 cornices.
    for yy, rr in ((206.0, 44.0), (378.0, 36.0)):
        ring(mb, 0, yy, 0, rr + 2.6, 2.2, axis=(0, 1, 0), cell='stone_pale', col=pale, opts={'segs': 18, 'tubes': 4})
        for c in range(10):
            a = c * TAU / 10 + TAU / 20
            px = math.cos(a) * (rr + 2.6); pz = math.sin(a) * (rr + 2.6)
            pole(mb, (px, yy, pz), (px, yy + 18.0, pz), 1.8, 1.5, 'timber', TIMBER_DARK_TINT,
                 {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 10 + c})
            ball(mb, px, yy + 19.2, pz, 2.0, 2.0, 2.0, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
        ring(mb, 0, yy + 17.0, 0, rr + 2.6, 1.4, axis=(0, 1, 0), cell='iron', col=mul_col(IRON_TINT, 0.55), opts={'segs': 18, 'tubes': 4})

    # Arched front door with stone jambs and glowing lanterns.
    door_at(mb, 0, 62, 55.0, 38, 70, 0.0, door_col=(0.62, 0.5, 0.9), frame_col=TIMBER_DARK_TINT, strap_col=GOLD_TINT, seed=seed + 40)
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 27.0, 26, 56.6), (sx * 27.0, 100, 56.6), 6.2, 5.6, 'stone_pale', pale,
             {'sides': 7, 'rings': 2, 'seed': seed + 43 + int(sx)})
        ball(mb, sx * 27.0, 101.0, 56.6, 6.4, 6.4, 6.4, 'stone_pale', pale, {'sides': 8, 'rings': 4})
        lantern_at(mb, sx * 36.0, 104.0, 50.0, scale=0.64, seed=seed + 46 + int(sx), col=(0.75, 0.9, 1.0))
    # Glowing arched windows on each storey, 8 around (front, sides, back, diagonals).
    def tower_window(y, rr, w, h, k):
        ang = k * TAU / 8
        dxs = math.sin(ang); dzs = math.cos(ang)
        window_at(mb, dxs * (rr + 1.4), y, dzs * (rr + 1.4), w, h, ang, 'glass_blue', (0.88, 0.96, 1.0), TIMBER_DARK_TINT,
                  seed=seed + 200 + k * 13 + int(y), arch=True)
        rbox(mb, dxs * (rr + 1.6), y + h * 0.5 + 6.0, dzs * (rr + 1.6), w * 0.4, 5.0, 5.4, 'gold', GOLD_TINT,
             {'round': 0.3, 'seg': 1, 'ry': ang, 'seed': seed + 205 + k * 7 + int(y)})
    for k in range(8):
        tower_window(110.0, 52.2, 20, 34, k)
        tower_window(170.0, 49.0, 18, 30, k)
    for k in range(8):
        tower_window(250.0, 43.0, 20, 38, k)
        tower_window(322.0, 40.0, 18, 32, k)
    for k in range(8):
        tower_window(420.0, 34.6, 18, 34, k)
        tower_window(478.0, 31.2, 16, 30, k)
    for k in range(8):
        tower_window(548.0, 26.6, 16, 26, k)

    # Floating rune rings around the tower (y 300 and 450) with rune glyphs.
    for yy, rr, tilt in ((300.0, 54.0, 0.12), (450.0, 42.0, -0.1)):
        ring(mb, 0, yy, 0, rr, 2.0, axis=(math.sin(tilt), 1.0, 0.0), cell='gold', col=ROBO2, opts={'segs': 24, 'tubes': 4})
        for c in range(6):
            a = c * TAU / 6
            px = math.cos(a) * rr; pz = math.sin(a) * rr
            py = yy + math.sin(tilt) * px
            ball(mb, px, py, pz, 4.0, 4.0, 2.2, 'glass_blue', rune_col, {'sides': 8, 'rings': 4,
                                                                          'col_top': (1.0, 0.98, 0.8)})
            pole(mb, (px, py, pz), (px, py + 8.0, pz), 1.0, 0.4, 'gold', GOLD_TINT, {'sides': 4, 'rings': 1, 'caps': False})

    # Arched roof windows (dormers) on the cone roof and a slate spire.
    cone_roof(mb, 0, 0, 580.0, 84.0, 27.6, 3.4, 'slate', SLATE_TINT, bands=4, segs=16, lip_scale=1.06, seed=seed + 300)
    for k in range(4):
        ang = k * TAU / 4 + TAU / 8
        dxs = math.sin(ang); dzs = math.cos(ang)
        window_at(mb, dxs * 20.6, 602.0, dzs * 20.6, 14, 22, ang, 'glass_blue', (0.88, 0.96, 1.0), TIMBER_DARK_TINT,
                  seed=seed + 310 + k, arch=True)
    pole(mb, (0, 664.0, 0), (0, 684.0, 0), 3.0, 2.0, 'iron', mul_col(IRON_TINT, 0.6), {'sides': 6, 'rings': 1, 'seed': seed + 315})
    ball(mb, 0, 686.0, 0, 8.4, 8.4, 8.4, 'glass_blue', (0.85, 0.95, 1.0), {'sides': 10, 'rings': 5, 'col_top': (1.0, 0.98, 0.84)})
    ring(mb, 0, 686.0, 0, 11.0, 1.6, axis=(0, 1, 0), cell='gold', col=GOLD_TINT, opts={'segs': 14, 'tubes': 4})
    for k in range(4):
        ang = TAU * k / 4
        pole(mb, (math.cos(ang) * 12.0, 686 + math.sin(ang) * 6.0, 0), (math.cos(ang) * 20.0, 686 + math.sin(ang) * 12.0, 0),
             1.6, 0.7, 'gold', GOLD_TINT, {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 320 + k})

    # Banners hanging from the upper storeys and the tower's base finials.
    for k in range(4):
        ang = k * TAU / 4
        dxs = math.sin(ang); dzs = math.cos(ang)
        banner(mb, dxs * 26.4, 576.0, dzs * 26.4, ang, 18.0, 34.0, ROBO, seed=seed + 330 + k)
        banner(mb, dxs * 38.0, 300.0, dzs * 38.0, ang, 16.0, 36.0, ROBO, seed=seed + 335 + k)
    # Shield plaque above the door.
    shield_plaque(mb, 0, 124.0, 57.6, 0.0, w=24.0, h=30.0, col=GOLD_TINT, seed=seed + 340)

    moss_patch(mb, -42.0, 23.6, 34.0, 16.0, 10.0, seed=seed + 360, n=3)
    moss_patch(mb, 44.0, 21.6, -30.0, 14.0, 9.0, seed=seed + 361, n=2)
    ivy_patch(mb, [(-48, 30, 40.0), (-45, 80, 48.0), (-40, 140, 42.0)], seed=seed + 365, r=3.6)
    ivy_patch(mb, [(46, 34, -38.0), (44, 74, -44.0)], seed=seed + 366, r=3.4)
    tuft(mb, -60.0, 22.0, 30.0, h=15.0, seed=seed + 370, blades=5)
    tuft(mb, 58.0, 20.0, -30.0, h=13.0, seed=seed + 371, blades=4)
    flower(mb, -50.0, 20.6, -38.0, h=10.0, col=(0.98, 0.86, 1.0), seed=seed + 374)
    flower(mb, 56.0, 20.6, 34.0, h=10.0, col=(1.0, 0.9, 0.6), seed=seed + 375)


def build_abbey(mb):
    """Grand stone abbey: twin front bell towers with cone roofs, tall nave
    with stone base course, buttresses and stained-glass windows, pitched
    slate roof with stone gables, rose window, banners and moss/ivy
    (~340 wide x ~264 deep x ~572 tall). Front faces +Z."""
    seed = 1061
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT
    RED = (0.84, 0.32, 0.25)
    BLUE = (0.36, 0.5, 0.88)

    rbox(mb, 0, 7, 0, 362, 14, 286, 'stone', dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.5, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 14.6, 0, 346, 4.8, 270, 'stone_pale', pale,
         {'round': 0.26, 'seg': 1, 'noise': 0.2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    rbox(mb, 0, 19.6, 122, 100, 8.0, 26, 'stone_pale', pale, {'round': 0.26, 'seg': 2, 'seed': seed + 3})
    rbox(mb, 0, 24.2, 112, 76, 8.0, 22, 'stone_pale', pale, {'round': 0.26, 'seg': 1, 'seed': seed + 4})

    # Nave: stone base course, plaster upper walls and buttresses.
    rbox(mb, 0, 44, 0, 302, 44, 262, 'stone', mul_col(dark, 0.92),
         {'round': 0.3, 'seg': 2, 'noise': 0.48, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
    rbox(mb, 0, 104, 0, 294, 142, 254, 'plaster', PLASTER_TINT,
         {'round': 0.24, 'seg': 2, 'noise': 0.38, 'seed': seed + 7, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 144, 94, sz * 116, 26, 166, 28, 'stone', stone_t,
                 {'round': 0.35, 'seg': 2, 'noise': 0.36, 'seed': seed + 9 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
            rbox(mb, sx * 144, 182, sz * 116, 30, 12, 32, 'stone_pale', pale,
                 {'round': 0.3, 'seg': 1, 'seed': seed + 12 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
        # side buttress fins along the nave
        for bz in (-64.0, 0.0, 64.0):
            rbox(mb, sx * 150, 76, bz, 14, 128, 20, 'stone', stone_t,
                 {'round': 0.34, 'seg': 2, 'noise': 0.3, 'seed': seed + 20 + int(sx * 7 + bz), 'uv_rect': (0.0, 1.0, 0.0, 0.94)})
            rbox(mb, sx * 152, 144, bz, 16, 9, 22, 'stone_pale', pale,
                 {'round': 0.32, 'seg': 1, 'seed': seed + 23 + int(sx * 7 + bz), 'uv_rect': (0.0, 1.0, 0.0, 0.4)})

    # Front door and jambs, stained-glass windows and rose window.
    door_at(mb, 0, 66, 123, 56, 98, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, strap_col=GOLD_TINT, seed=seed + 40)
    for side in (-1.0, 1.0):
        pole(mb, (side * 38, 16, 125), (side * 38, 122, 125), 7.0, 6.2, 'stone_pale', pale,
             {'sides': 7, 'rings': 2, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 44 + int(side)})
        ball(mb, side * 38, 124, 125, 7.6, 7.6, 7.6, 'stone_pale', pale, {'sides': 8, 'rings': 4})
        gcell = 'glass_blue' if side < 0 else 'glass'
        gcol = (0.9, 0.98, 1.0) if side < 0 else (1.0, 0.94, 0.72)
        window_at(mb, side * 62, 104, 123, 34, 66, 0.0, gcell, gcol, TIMBER_DARK_TINT, seed=seed + 48 + int(side), arch=True)
        # side stained windows
        window_at(mb, side * 152, 104, -70, 28, 64, side * math.pi * 0.5, gcell, gcol, TIMBER_DARK_TINT,
                  seed=seed + 54 + int(side), arch=True)
        window_at(mb, side * 152, 104, 0, 28, 64, side * math.pi * 0.5, gcell, gcol, TIMBER_DARK_TINT,
                  seed=seed + 58 + int(side), arch=True)
        window_at(mb, side * 152, 104, 70, 28, 64, side * math.pi * 0.5, gcell, gcol, TIMBER_DARK_TINT,
                  seed=seed + 62 + int(side), arch=True)
    window_at(mb, 0, 110, -128, 44, 56, math.pi, 'glass', (1.0, 0.94, 0.72), TIMBER_DARK_TINT, seed=seed + 66, arch=True)
    # Rose window above the door.
    ring(mb, 0, 186, 127.0, 22.0, 3.6, axis=(0, 0, 1), cell='stone_pale', col=pale, opts={'segs': 14, 'tubes': 5})
    disc(mb, 0, 186, 126.8, 19.2, 'glass_blue', (0.9, 0.98, 1.0), 12, normal=(0, 0, 1))
    for k in range(8):
        ang = TAU * k / 8
        px = math.cos(ang) * 11.6; py = 186 + math.sin(ang) * 11.6
        ball(mb, px, py, 127.6, 3.6, 3.6, 1.8, 'glass', (1.0, 0.84, 0.5), {'sides': 6, 'rings': 3})
    ball(mb, 0, 186, 128.4, 4.8, 4.8, 2.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    banner(mb, -62, 130.0, 128.4, 0.0, 20.0, 48.0, RED, seed=seed + 70)
    banner(mb, 62, 130.0, 128.4, 0.0, 20.0, 48.0, RED, seed=seed + 74)

    # Twin front bell towers at (±110, z = +108), r 30, to cone roofs (~540).
    for sx in (-1.0, 1.0):
        tx = sx * 110.0
        tz = 108.0
        r = 30.0
        lathe(mb, tx, tz, [(12, r * 0.9, 0.9), (16, r + 3.0, 0.96), (22, r + 2.6, 1.0), (40, r + 2.0, 0.94)], 12,
              'stone', mul_col(dark, 0.92), {'uv_rect': (0.0, 1.0, 0.0, 0.82)})
        lathe(mb, tx, tz, [(22, r + 1.2, 0.94), (30, r + 0.8, 1.0), (190, r - 1.4, 1.0), (340, r - 3.0, 0.98), (392, r - 4.0, 0.96)], 12,
              'stone', stone_t, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        for yy, rr in ((120.0, r + 0.4), (300.0, r - 3.4)):
            lathe(mb, tx, tz, [(yy, rr, 0.92), (yy + 1.6, rr + 2.6, 1.0), (yy + 6.8, rr + 2.6, 1.0), (yy + 8.6, rr, 0.92)], 12,
                  'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        # belfry windows and front slit
        for k in range(4):
            ang = k * TAU / 4
            dxs = math.sin(ang); dzs = math.cos(ang)
            window_at(mb, tx + dxs * (r - 2.2), 356.0, tz + dzs * (r - 2.2), 18, 32, ang, 'glass', (1.0, 0.92, 0.68),
                      TIMBER_DARK_TINT, seed=seed + 80 + int(sx * 5) + k, arch=True)
        window_at(mb, tx, 104.0, tz + r + 1.4, 16, 32, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 90 + int(sx), arch=True)
        # parapet drum, merlons and cone roof
        lathe(mb, tx, tz, [(392, r - 4.0, 0.95), (396, r + 1.0, 1.0), (401, r + 1.2, 1.0), (403, r - 1.4, 0.92)], 12,
              'stone_pale', pale, {'uv_rect': (0.0, 1.0, 0.0, 0.44)})
        for c in range(6):
            a = c * TAU / 6 + TAU / 12
            px = tx + math.cos(a) * (r - 1.8); pz = tz + math.sin(a) * (r - 1.8)
            rbox(mb, px, 413.0, pz, 13.0, 12.0, 13.0, 'stone', stone_t,
                 {'round': 0.36, 'seg': 2, 'noise': 0.26, 'ry': -a, 'seed': seed + 100 + int(sx * 3) + c, 'uv_rect': (0.0, 1.0, 0.0, 0.7)})
            rbox(mb, px, 420.2, pz, 15.0, 3.6, 15.0, 'stone_pale', pale,
                 {'round': 0.32, 'seg': 1, 'ry': -a, 'seed': seed + 104 + int(sx * 3) + c, 'uv_rect': (0.0, 1.0, 0.0, 0.32)})
            ball(mb, px, 422.8, pz, 2.8, 2.8, 2.8, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
        cone_roof(mb, tx, tz, 403.0, 96.0, r + 2.0, 3.8, 'slate', SLATE_TINT, bands=4, segs=14, lip_scale=1.05, seed=seed + 110 + int(sx * 3))
        pole(mb, (tx, 499.0, tz), (tx, 520.0, tz), 3.0, 2.0, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2, 'seed': seed + 114 + int(sx * 3)})
        ball(mb, tx, 521.4, tz, 5.4, 5.4, 5.4, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
        pennant(mb, tx + 1.0, 521.0, tz, 34.0, 15.0, BLUE, seed=seed + 118 + int(sx * 3), dirx=1.0)
        # golden bell in the belfry window arch
        ball(mb, tx, 342.0, tz + r + 2.2, 5.2, 7.0, 3.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
        shield_plaque(mb, tx, 240.0, tz + r + 1.4, 0.0, w=20.0, h=26.0, col=GOLD_TINT, seed=seed + 125 + int(sx))
        banner(mb, tx, 300.0, tz + r + 0.6, 0.0, 18.0, 44.0, RED, seed=seed + 130 + int(sx))

    # Pitched slate roof running along Z with stone gables, ridge knobs.
    add_roof_z(mb, 0, 0, 372, 190, 122, 132, 'slate', SLATE_TINT, courses=4, lift=2.2, thick=3.6,
               seed=seed + 150, gable_cell='stone', gable_col=stone_t, gable_thk=10.0)
    # Small roof crest / lantern turret at the rear ridge.
    rbox(mb, 0, 388, -74, 44, 44, 44, 'stone_pale', pale,
         {'round': 0.3, 'seg': 2, 'noise': 0.3, 'seed': seed + 160, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    cone_roof(mb, 0, -74, 410.0, 40.0, 25.0, 2.6, 'slate', SLATE_TINT, bands=3, segs=12, lip_scale=1.04, seed=seed + 163)
    ball(mb, 0, 452.0, -74, 4.0, 4.0, 4.0, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # Attic windows in the roof sides and rear gable.
    for side in (-1.0, 1.0):
        window_at(mb, side * 156, 296, 30, 24, 28, side * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 170 + int(side), arch=True)
    window_at(mb, 0, 300, -138, 26, 26, math.pi, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 174, arch=True)

    moss_patch(mb, -110, 18, 120, 20, 10, seed=seed + 190, n=4)
    moss_patch(mb, 112, 18, -110, 18, 9, seed=seed + 191, n=3)
    moss_patch(mb, 0, 29.4, 70, 22, 8, seed=seed + 192, n=3)
    ivy_patch(mb, [(-150, 40, 116), (-149, 100, 122), (-146, 150, 118)], seed=seed + 195, r=4.0)
    ivy_patch(mb, [(148, 32, -108), (148, 76, -112)], seed=seed + 196, r=3.6)
    _base_dressing(mb, 168, 116, seed + 200, tufts=2, flowers=3, y=14.0)
    _base_dressing(mb, -168, -116, seed + 206, tufts=2, flowers=2, y=14.0)


def build_harbor_pier(mb):
    """Long timber harbor pier: pilings down to the seabed, plank deck, railings,
    lamp posts, mooring posts and crates. Authored with local y 0 at the seabed
    (deck top at local y 60); JS places it at fixedY -39 so the deck sits at
    world y 21 (above the lake surface at -14). 60 wide, 264 long along Z."""
    seed = 1071
    deck_half = 30.0
    deck_half_len = 132.0
    # Deck beams and planking (deck top y = 60).
    rbox(mb, 0, 56.0, 0, 60, 8.0, 264, 'timber', mul_col(TIMBER_DARK_TINT, 0.9),
         {'round': 0.3, 'seg': 2, 'noise': 0.3, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    # Plank rows across the deck.
    rows = 17
    for r in range(rows):
        zc = -deck_half_len + (r + 0.5) * (264.0 / rows)
        rbox(mb, 0, 60.6, zc, 60.4, 1.6, 264.0 / rows - 1.2, 'timber', mul_col(TIMBER_TINT, 0.86 + 0.12 * hsh(seed + r, 3)),
             {'round': 0.25, 'seg': 1, 'seed': seed + 5 + r, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # Pilings: rows of thick round posts driven down below the waterline.
    piling_z = [-120, -90, -60, -30, 0, 30, 60, 90, 120]
    for zi, pz in enumerate(piling_z):
        for sx in (-1.0, 1.0):
            for k in range(2):
                px = sx * (26.0 - k * 12.0)
                pole(mb, (px, 0.0, pz + k * 4.0 - 2.0), (px, 54.0, pz + k * 4.0 - 2.0), 4.2, 3.4, 'timber', mul_col(TIMBER_DARK_TINT, 0.8 + 0.1 * hsh(seed + zi + k, 5)),
                     {'sides': 8, 'rings': 3, 'uv_rect': (0.0, 1.0, 0.0, 1.0), 'seed': seed + 10 + zi * 3 + k + int(sx)})
        # cross braces between pilings
        for sx in (-1.0, 1.0):
            pole(mb, (sx * 28.0, 30.0, pz), (sx * 8.0, 46.0, pz), 2.2, 2.0, 'timber', TIMBER_DARK_TINT,
                 {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 30 + zi + int(sx)})
    # Waterline moss / seaweed bands around the pilings.
    for pz in piling_z[::2]:
        for sx in (-1.0, 1.0):
            ring(mb, sx * 24.0, 30.0, pz, 4.6, 1.8, axis=(0, 1, 0), cell='moss', col=MOSS_TINT, opts={'segs': 8, 'tubes': 4})
    # Railings along both long sides with posts and rounded top rails.
    for sx in (-1.0, 1.0):
        rx_ = sx * (deck_half - 2.6)
        for pz in (-118, -84, -50, -16, 18, 52, 86, 118):
            pole(mb, (rx_, 61.0, pz), (rx_, 82.0, pz), 2.6, 2.2, 'timber', TIMBER_DARK_TINT,
                 {'sides': 6, 'rings': 2, 'seed': seed + 60 + pz + int(sx)})
            ball(mb, rx_, 83.4, pz, 2.6, 2.6, 2.6, 'timber', TIMBER_LIGHT_TINT, {'sides': 6, 'rings': 3})
        pole(mb, (rx_, 80.0, -120), (rx_, 80.0, 120), 2.2, 2.2, 'timber', TIMBER_TINT,
             {'sides': 6, 'rings': 6, 'seed': seed + 70 + int(sx)})
        pole(mb, (rx_, 70.0, -120), (rx_, 70.0, 120), 1.8, 1.8, 'timber', TIMBER_TINT,
             {'sides': 6, 'rings': 6, 'seed': seed + 72 + int(sx)})
    # Mooring posts with iron rings along the outer sides of the deck.
    for sx in (-1.0, 1.0):
        for pz in (-96, -40, 16, 74, 112):
            mx_ = sx * (deck_half + 1.6)
            pole(mb, (mx_, 54.0, pz), (mx_, 76.0, pz), 5.0, 4.2, 'timber', TIMBER_DARK_TINT,
                 {'sides': 8, 'rings': 3, 'bulge': 1.0, 'seed': seed + 80 + pz + int(sx)})
            ball(mb, mx_, 78.4, pz, 4.4, 4.4, 4.4, 'timber', TIMBER_LIGHT_TINT, {'sides': 7, 'rings': 3})
            ring(mb, mx_ + sx * 4.4, 70.0, pz, 3.4, 1.2, axis=(sx, 0, 0), cell='iron', col=mul_col(IRON_TINT, 0.5),
                 opts={'segs': 8, 'tubes': 4})
    # Lamp posts at the deck corners and the outer end, with glowing lanterns.
    lamp_spots = [(-24.0, 126.0), (24.0, 126.0), (-24.0, -126.0), (24.0, -126.0), (-24.0, 0.0), (24.0, 0.0)]
    for k, (lx_, lz_) in enumerate(lamp_spots):
        pole(mb, (lx_, 60.0, lz_), (lx_, 90.0, lz_), 2.6, 2.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 2, 'seed': seed + 100 + k})
        pole(mb, (lx_, 90.0, lz_), (lx_ + (3.0 if lx_ > 0 else -3.0), 93.0, lz_), 1.8, 1.4, 'timber', TIMBER_DARK_TINT,
             {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 104 + k})
        lantern_at(mb, lx_ + (3.0 if lx_ > 0 else -3.0), 84.0, lz_, scale=0.72, seed=seed + 108 + k, col=(1.0, 0.86, 0.52))
    # Deck cargo: crates, barrels and coils of rope.
    crate(mb, -12.0, 61.4, 108.0, 22, 15, 20, seed=seed + 120)
    barrel(mb, 12.0, 61.4, 104.0, 8.4, 16.0, seed=seed + 121)
    crate(mb, 10.0, 61.4, -104.0, 20, 14, 18, seed=seed + 122)
    barrel(mb, -11.0, 61.4, -108.0, 8.0, 15.5, seed=seed + 123)
    ring(mb, 16.0, 62.0, 30.0, 8.4, 2.0, axis=(0, 1, 0), cell='cloth', col=(0.86, 0.74, 0.5), opts={'segs': 8, 'tubes': 4})
    ring(mb, -17.0, 62.0, -40.0, 7.6, 1.8, axis=(0, 1, 0), cell='cloth', col=(0.82, 0.7, 0.46), opts={'segs': 8, 'tubes': 4})
    # Moss on the deck edges and barnacles on the pilings.
    moss_patch(mb, -25.0, 60.2, 60.0, 8.0, 5.0, seed=seed + 130, n=2)
    moss_patch(mb, 25.0, 60.2, -60.0, 8.0, 5.0, seed=seed + 131, n=2)


def build_stone_quay(mb):
    """Stone harbor quay wall with mooring bollards, iron rings, a paved
    walkway and landward steps. Authored at local y 0 = shore ground; the
    sea-facing wall stands on local -Z (face z ~ -44) and the walkway top sits
    at local y 26 (z 0..26), stepping down to the land at z 26..42.
    660 wide x 90 deep x ~62 tall (lantern posts top ~58)."""
    seed = 1081
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT
    wall_cols = [_town_wall_block_col(k) for k in range(1, 8)]

    # Quay wall face (courses of stone blocks from seabed level to walkway).
    rbox(mb, 0, -10, -32, 660, 44, 30, 'stone', mul_col(dark, 0.9),
         {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    # Three courses of rounded stone blocks along the sea face.
    for r in range(3):
        yy = -8 + r * 10.0
        nb = 11
        for bi in range(nb):
            bx = -330 + (bi + 0.5) * (660.0 / nb)
            if r == 1 and bi % 2 == 0:
                bx += 26.0
            col = wall_cols[(bi + r) % 7]
            rbox(mb, bx, yy, -47.6, 660.0 / nb - 4.0, 8.2, 8.0, 'stone', col,
                 {'round': 0.4, 'seg': 1, 'noise': 0.28, 'seed': seed + 10 + r * 15 + bi, 'uv_rect': (0.0, 1.0, 0.0, 0.84)})
    # Wall cap and walkway slab (top y = 26).
    rbox(mb, 0, 22.4, -18, 668, 4.6, 36, 'stone_pale', pale,
         {'round': 0.34, 'seg': 2, 'noise': 0.24, 'seed': seed + 40, 'uv_rect': (0.0, 1.0, 0.0, 0.46)})
    rbox(mb, 0, 24.6, 10, 656, 4.4, 34, 'stone', stone_t,
         {'round': 0.3, 'seg': 2, 'noise': 0.28, 'seed': seed + 42, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    # Paving flagstones across the walkway (segmented panels with seams).
    for k in range(10):
        px = -330 + (k + 0.5) * 66.0
        rbox(mb, px, 26.2, 10.5, 60.0, 1.6, 27.0, 'stone_pale', mul_col(pale, 0.96 + 0.06 * hsh(seed + k, 4)),
             {'round': 0.26, 'seg': 1, 'seed': seed + 50 + k, 'uv_rect': (0.0, 1.0, 0.0, 0.5)})
    # Landward steps descending from the walkway (z 27..44, three tiers).
    for st in range(3):
        yy = 24.0 - st * 7.6
        zz = 27.0 + st * 5.6
        rbox(mb, 0, yy, zz, 644, 4.4, 6.4, 'stone_pale', mul_col(pale, 0.9 + 0.05 * st),
             {'round': 0.28, 'seg': 1, 'seed': seed + 60 + st, 'uv_rect': (0.0, 1.0, 0.0, 0.44)})
    # Mooring bollards along the sea edge (with iron rings and coils of rope).
    for k, bx in enumerate((-300, -225, -150, -75, 0, 75, 150, 225, 300)):
        pole(mb, (bx, 26.0, -12.0), (bx, 40.0, -12.0), 8.0, 6.6, 'stone', mul_col(stone_t, 0.92),
             {'sides': 10, 'rings': 3, 'bulge': 1.6, 'uv_rect': (0.0, 1.0, 0.0, 0.9), 'seed': seed + 70 + k})
        ball(mb, bx, 41.0, -12.0, 6.4, 5.0, 6.4, 'stone_pale', pale, {'sides': 10, 'rings': 4})
        ring(mb, bx, 35.0, -5.0, 5.6, 1.8, axis=(0, 0, 1), cell='iron', col=mul_col(IRON_TINT, 0.5),
             opts={'segs': 10, 'tubes': 4})
        if k % 2 == 1:
            ring(mb, bx + 7.0, 28.2, -14.0, 6.4, 2.0, axis=(0, 1, 0), cell='cloth', col=(0.86, 0.74, 0.5), opts={'segs': 8, 'tubes': 4})
    # Lantern posts along the quay walkway.
    for k, lx_ in enumerate((-290, -145, 0, 145, 290)):
        pole(mb, (lx_, 26.0, 22.0), (lx_, 52.0, 22.0), 2.6, 2.0, 'timber', TIMBER_DARK_TINT,
             {'sides': 6, 'rings': 2, 'seed': seed + 90 + k})
        pole(mb, (lx_, 52.0, 22.0), (lx_, 55.0, 28.0), 1.8, 1.4, 'timber', TIMBER_DARK_TINT,
             {'sides': 5, 'rings': 1, 'caps': False, 'seed': seed + 94 + k})
        lantern_at(mb, lx_, 46.0, 29.0, scale=0.7, seed=seed + 98 + k, col=(1.0, 0.86, 0.52))
    # Cargo crates and barrels staged on the walkway ends.
    crate(mb, -300.0, 26.6, 10.0, 24, 16, 20, seed=seed + 110)
    barrel(mb, 300.0, 26.6, 10.0, 9.2, 17.0, seed=seed + 111)
    crate(mb, 280.0, 26.6, 14.0, 20, 14, 18, seed=seed + 112)
    # Moss on the wall foot and walkway seams.
    moss_patch(mb, -180.0, -2.0, -46.0, 22.0, 8.0, seed=seed + 120, n=3)
    moss_patch(mb, 170.0, -6.0, -46.0, 20.0, 7.0, seed=seed + 121, n=3)
    moss_patch(mb, 60.0, 26.8, -8.0, 12.0, 6.0, seed=seed + 122, n=2)
    tuft(mb, -250.0, 26.4, 22.0, h=11.0, seed=seed + 125, blades=4)
    tuft(mb, 245.0, 26.4, 20.0, h=10.0, seed=seed + 126, blades=4)


def build_cloister_arch(mb):
    """Stone cloister arcade bay for the Abbey courtyard: two carved pillars
    carrying a pointed stone arch with moss, ivy and a timber bench.
    160 wide x 40 deep x ~172 tall."""
    seed = 1091
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT
    # Base slabs and steps.
    rbox(mb, 0, 5, 0, 164, 10, 44, 'stone', dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.4, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 11.4, 0, 152, 3.4, 36, 'stone_pale', pale,
         {'round': 0.26, 'seg': 1, 'noise': 0.2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    # Two carved pillars with capitals.
    for sx in (-1.0, 1.0):
        px = sx * 60.0
        rbox(mb, px, 46, 0, 26, 70, 26, 'stone', stone_t,
             {'round': 0.42, 'seg': 2, 'noise': 0.34, 'seed': seed + 10 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
        rbox(mb, px, 16, 0, 32, 14, 32, 'stone_pale', pale,
             {'round': 0.38, 'seg': 2, 'noise': 0.26, 'seed': seed + 14 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.8)})
        rbox(mb, px, 84, 0, 34, 12, 34, 'stone_pale', pale,
             {'round': 0.4, 'seg': 2, 'noise': 0.24, 'seed': seed + 18 + int(sx), 'uv_rect': (0.0, 1.0, 0.0, 0.6)})
        ball(mb, px, 92.0, 0, 5.2, 5.2, 5.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    # Arched voussoir ring spanning between the pillars (semi-circular arch).
    ring(mb, 0, 104.0, 0, 48.0, 6.2, axis=(0, 0, 1), cell='stone_pale', col=pale, opts={'segs': 18, 'tubes': 6})
    ring(mb, 0, 104.0, 0, 38.0, 2.4, axis=(0, 0, 1), cell='gold', col=GOLD_TINT, opts={'segs': 14, 'tubes': 4})
    disc(mb, 0, 104.0, 0.6, 36.0, 'glass', (1.0, 0.94, 0.72), 12, normal=(0, 0, 1))
    disc(mb, 0, 104.0, -0.6, 36.0, 'glass', (1.0, 0.94, 0.72), 12, normal=(0, 0, -1), inward=False)
    # Tympanum panel and top cross.
    rbox(mb, 0, 116, 0, 96, 26, 10, 'stone', stone_t,
         {'round': 0.34, 'seg': 2, 'noise': 0.3, 'seed': seed + 30, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    rbox(mb, 0, 130, 0, 108, 6, 14, 'stone_pale', pale,
         {'round': 0.34, 'seg': 1, 'seed': seed + 32, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    shield_plaque(mb, 0, 116.0, 5.6, 0.0, w=26.0, h=30.0, col=GOLD_TINT, seed=seed + 34)
    shield_plaque(mb, 0, 116.0, -5.6, math.pi, w=26.0, h=30.0, col=GOLD_TINT, seed=seed + 36)
    # Finial lanterns atop the pillars.
    lantern_at(mb, -60.0, 112.0, 0.0, scale=0.66, seed=seed + 40, col=(1.0, 0.86, 0.52))
    lantern_at(mb, 60.0, 112.0, 0.0, scale=0.66, seed=seed + 42, col=(1.0, 0.86, 0.52))
    # Bench tucked under the arch.
    rbox(mb, 0, 30, -12, 80, 6, 16, 'timber', TIMBER_TINT, {'round': 0.32, 'seg': 1, 'noise': 0.2, 'seed': seed + 50, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    rbox(mb, 0, 38, -19, 80, 12, 4, 'timber', TIMBER_DARK_TINT, {'round': 0.34, 'seg': 1, 'seed': seed + 52})
    for sx in (-1.0, 1.0):
        rbox(mb, sx * 30, 18, -12, 7, 24, 12, 'timber', TIMBER_DARK_TINT, {'round': 0.34, 'seg': 1, 'seed': seed + 54 + int(sx)})
    # Moss, ivy and tufts.
    moss_patch(mb, -68.0, 11.6, 16.0, 12.0, 7.0, seed=seed + 60, n=3)
    moss_patch(mb, 68.0, 11.6, -16.0, 11.0, 6.0, seed=seed + 61, n=2)
    ivy_patch(mb, [(-72, 20, 10), (-68, 50, 11), (-60, 74, 10)], seed=seed + 65, r=3.4)
    ivy_patch(mb, [(72, 18, -9), (68, 46, -11)], seed=seed + 66, r=3.2)
    tuft(mb, -74.0, 10.6, 14.0, h=12.0, seed=seed + 70, blades=4)
    tuft(mb, 72.0, 10.6, 14.0, h=11.0, seed=seed + 71, blades=4)
    flower(mb, -58.0, 10.2, 18.0, h=9.0, col=(1.0, 0.86, 0.58), seed=seed + 74)


def build_library_hall(mb):
    """Stone study hall / library for the Abbey enclave: tall gothic windows,
    chimney, steep slate roof, bookshelf bays, lectern desk and ivy.
    262 wide x 178 deep x ~236 tall."""
    seed = 1101
    pale = STONE_PALE_TINT
    dark = STONE_DARK_TINT
    stone_t = STONE_TINT

    rbox(mb, 0, 6, 0, 276, 12, 192, 'stone', dark,
         {'round': 0.28, 'seg': 2, 'noise': 0.5, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 13.4, 0, 262, 4.8, 178, 'stone_pale', pale,
         {'round': 0.26, 'seg': 1, 'noise': 0.2, 'seed': seed + 2, 'uv_rect': (0.0, 1.0, 0.0, 0.4)})
    rbox(mb, 0, 42, 0, 244, 60, 166, 'stone', mul_col(dark, 0.92),
         {'round': 0.3, 'seg': 2, 'noise': 0.42, 'seed': seed + 4, 'uv_rect': (0.0, 1.0, 0.0, 0.82)})
    rbox(mb, 0, 108, 0, 236, 96, 158, 'stone', stone_t,
         {'round': 0.28, 'seg': 2, 'noise': 0.34, 'seed': seed + 6, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            rbox(mb, sx * 112, 100, sz * 74, 24, 136, 26, 'stone_pale', pale,
                 {'round': 0.36, 'seg': 2, 'noise': 0.26, 'seed': seed + 10 + int(sx * 3 + sz), 'uv_rect': (0.0, 1.0, 0.0, 0.86)})
    # Front arched door, tall gothic windows and glowing side windows.
    door_at(mb, 0, 68, 79.6, 44, 86, 0.0, door_col=(0.9, 0.84, 0.72), frame_col=TIMBER_DARK_TINT, seed=seed + 20)
    for sx in (-1.0, 1.0):
        pole(mb, (sx * 31.0, 20, 81.4), (sx * 31.0, 118, 81.4), 6.4, 5.8, 'stone_pale', pale,
             {'sides': 7, 'rings': 2, 'seed': seed + 23 + int(sx)})
        ball(mb, sx * 31.0, 119.0, 81.4, 6.6, 6.6, 6.6, 'stone_pale', pale, {'sides': 8, 'rings': 4})
        window_at(mb, sx * 76.0, 104, 79.6, 30, 70, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                  seed=seed + 26 + int(sx), arch=True)
        for wz in (-44.0, 30.0):
            window_at(mb, sx * 118.6, 108, wz, 28, 66, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT,
                      seed=seed + 30 + int(sx * 5 + wz), arch=True)
        shield_plaque(mb, sx * 34.0, 138.0, 79.8, 0.0, w=20.0, h=26.0, col=GOLD_TINT, seed=seed + 36 + int(sx))
    window_at(mb, 0, 110, -79.6, 34, 60, math.pi, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 40, arch=True)
    # Sill band and small rose emblem above the door.
    ring(mb, 0, 156, 80.4, 18.0, 3.0, axis=(0, 0, 1), cell='stone_pale', col=pale, opts={'segs': 12, 'tubes': 5})
    disc(mb, 0, 156, 80.0, 15.0, 'glass_blue', (0.9, 0.98, 1.0), 10, normal=(0, 0, 1))
    ball(mb, 0, 156, 81.0, 4.2, 4.2, 2.0, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    lantern_at(mb, 48.0, 96.0, 82.0, scale=0.66, seed=seed + 44, col=(1.0, 0.86, 0.52))

    # Steep slate roof (ridge along X) with stone gables and chimney.
    add_roof(mb, 0, 236, 176, 92, 128, 124, 'slate', SLATE_TINT, courses=4, lift=2.2, thick=3.4,
             seed=seed + 60, gable_cell='stone', gable_col=stone_t, gable_thk=10.0)
    chimney(mb, -84.0, -36.0, 206, 254, 30, 30, seed=seed + 64, col=STONE_TINT)
    chimney(mb, 84.0, -36.0, 206, 250, 26, 26, seed=seed + 66, col=STONE_TINT)
    # Roof dormer with glowing window.
    rbox(mb, 0, 204, 54, 44, 34, 32, 'stone', stone_t,
         {'round': 0.26, 'seg': 1, 'noise': 0.26, 'seed': seed + 70, 'uv_rect': (0.0, 1.0, 0.0, 0.9)})
    window_at(mb, 0, 206, 71.0, 22, 24, 0.0, 'glass', (1.0, 0.92, 0.68), TIMBER_DARK_TINT, seed=seed + 72, arch=True)
    rbox(mb, 0, 224, 54, 50, 4.6, 38, 'slate', SLATE_TINT, {'round': 0.34, 'seg': 1, 'seed': seed + 74})

    # Porch lectern desk with a book and scrolls (study hall front step).
    rbox(mb, 0, 22, 100, 50, 8, 26, 'stone_pale', pale, {'round': 0.28, 'seg': 1, 'seed': seed + 80})
    rbox(mb, 0, 26, 100, 42, 4, 20, 'timber', TIMBER_TINT, {'round': 0.3, 'seg': 1, 'noise': 0.2, 'seed': seed + 82})
    rbox(mb, 0, 30, 100, 26, 2.4, 16, 'cloth', (0.44, 0.36, 0.72), {'round': 0.3, 'seg': 1, 'seed': seed + 84})
    ball(mb, -10.0, 31.4, 100, 4.0, 2.2, 3.0, 'gold', GOLD_TINT, {'sides': 6, 'rings': 3})
    rbox(mb, 16, 29.6, 104, 12, 2.2, 10, 'cloth', (0.96, 0.92, 0.8), {'round': 0.4, 'seg': 1, 'seed': seed + 86})

    moss_patch(mb, -104.0, 15.8, 80.0, 18.0, 9.0, seed=seed + 90, n=3)
    moss_patch(mb, 106.0, 15.8, -70.0, 16.0, 8.0, seed=seed + 91, n=2)
    ivy_patch(mb, [(-118, 34, 76.0), (-117, 80, 80.0), (-116, 124, 78.0)], seed=seed + 95, r=3.8)
    ivy_patch(mb, [(120, 38, -66.0), (119, 78, -70.0)], seed=seed + 96, r=3.4)
    _base_dressing(mb, 134, 86, seed + 100, tufts=2, flowers=3, y=10.0)
    _base_dressing(mb, -134, -90, seed + 106, tufts=2, flowers=2, y=10.0)


# =====================================================================
#  Registry
# =====================================================================


def build_sawmill(mb):
    """Working timber sawmill & log yard: stone foundation plinth, open heavy
    timber mill shed with pitched red-shingle roof, log-carriage deck, iron
    circular sawblade in timber sawbench, stacked log piles & sawn planks,
    timber hoist arm, crates, barrels and lantern (~296 wide x 186 deep x 216 tall)."""
    seed = 1401
    # Stone foundation plinth and raised timber mill deck.
    rbox(mb, 0, 6, 0, 304, 12, 192, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.45, 'seed': seed, 'uv_rect': (0.0, 1.0, 0.0, 0.85)})
    rbox(mb, 0, 14.5, 0, 290, 6.0, 178, 'timber', TIMBER_DARK_TINT,
         {'round': 0.22, 'seg': 1, 'noise': 0.2, 'seed': seed + 2})
    # Planked deck runners.
    for pz in (-68, -34, 0, 34, 68):
        rbox(mb, 0, 18.2, pz, 282, 2.4, 28, 'timber', vary(TIMBER_TINT, seed + pz, 0.06),
             {'round': 0.18, 'seg': 1, 'noise': 0.14, 'seed': seed + 10 + pz})

    # Rear enclosed tool room (north half, z < -18) with plaster + timber framing.
    rbox(mb, -48, 66, -48, 168, 92, 66, 'plaster', PLASTER_WARM_TINT,
         {'round': 0.2, 'seg': 2, 'noise': 0.25, 'seed': seed + 20})
    for sx in (-130, -48, 34):
        pole(mb, (sx, 18, -80), (sx, 118, -80), 6.2, 5.6, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 2, 'seed': seed + 24 + sx})
        pole(mb, (sx, 18, -16), (sx, 118, -16), 6.2, 5.6, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 2, 'seed': seed + 26 + sx})
    door_at(mb, -88, 50, -14.2, 34, 62, 0.0, door_col=TIMBER_TINT, frame_col=TIMBER_DARK_TINT, seed=seed + 30)
    window_at(mb, -12, 72, -14.2, 26, 30, 0.0, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT, seed=seed + 32, arch=False)

    # Heavy open-sided mill posts supporting the high timber roof.
    for px in (-132, -44, 44, 132):
        for pz in (-78, 76):
            pole(mb, (px, 18, pz), (px, 128, pz), 7.2, 6.4, 'timber', TIMBER_DARK_TINT,
                 {'sides': 7, 'rings': 3, 'seed': seed + 40 + px + pz})
            # Knee braces at the eaves.
            bx = px + (20 if px < 0 else -20)
            pole(mb, (px, 102, pz), (bx, 126, pz), 4.2, 3.8, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})
    # Main longitudinal eave beams & cross tie-beams.
    for pz in (-78, 76):
        rbox(mb, 0, 128, pz, 286, 10, 11, 'timber', TIMBER_DARK_TINT, {'round': 0.24, 'seg': 1, 'seed': seed + 50 + pz})
    for px in (-132, -44, 44, 132):
        rbox(mb, px, 126, 0, 10, 9, 166, 'timber', TIMBER_DARK_TINT, {'round': 0.24, 'seg': 1, 'seed': seed + 55 + px})

    # Sawbench & circular iron sawblade right at front-center (z = +24).
    rbox(mb, -10, 38, 28, 136, 36, 38, 'timber', TIMBER_DARK_TINT, {'round': 0.2, 'seg': 1, 'noise': 0.18, 'seed': seed + 60})
    rbox(mb, -10, 57, 28, 146, 5, 44, 'timber', TIMBER_LIGHT_TINT, {'round': 0.18, 'seg': 1, 'seed': seed + 62})
    # Iron sawblade wheel + axle + guard.
    ring(mb, -10, 68, 28, 20.0, 2.2, axis=(0, 0, 1), cell='iron', col=IRON_TINT, opts={'segs': 16, 'tubes': 5})
    disc(mb, -10, 68, 30.2, 19.0, 'iron', IRON_TINT, sides=16, normal=(0, 0, 1))
    disc(mb, -10, 68, 25.8, 19.0, 'iron', IRON_TINT, sides=16, normal=(0, 0, -1))
    pole(mb, (-10, 68, 14), (-10, 68, 42), 3.2, 3.2, 'iron', mul_col(IRON_TINT, 0.65), {'sides': 8, 'rings': 1})
    # Half-sawn timber log resting on the carriage rollers.
    pole(mb, (-78, 66, 28), (54, 66, 28), 9.5, 9.0, 'timber', TIMBER_TINT, {'sides': 10, 'rings': 3, 'seed': seed + 68})

    # Stacked log pile on the right (east) side of the yard.
    for row, (ly, xs) in enumerate([(26, (72, 92, 112)), (41, (82, 102)), (55, (92,))]):
        for lx in xs:
            pole(mb, (lx, ly, -42), (lx, ly, 44), 9.2, 8.6, 'timber', vary(TIMBER_TINT, seed + lx + row * 7, 0.08),
                 {'sides': 9, 'rings': 2, 'seed': seed + 70 + lx})
    # Stacked sawn planks on the left front.
    for idx in range(5):
        rbox(mb, -108, 22 + idx * 5.2, 54, 58, 4.4, 24, 'timber', vary(TIMBER_LIGHT_TINT, seed + 90 + idx, 0.06),
             {'round': 0.16, 'seg': 1, 'seed': seed + 95 + idx})

    # Pitched red-shingle roof + timber gables + chimney on tool room.
    add_roof(mb, 0, 212, 130, 94, 154, 142, 'roof_red', RED_ROOF_TINT, courses=4, lift=2.2, thick=3.6,
             seed=seed + 110, gable_cell='timber', gable_col=TIMBER_TINT, gable_thk=10.0)
    chimney(mb, -96, -54, 174, 224, 24, 24, seed=seed + 118, col=STONE_TINT)
    # Hanging hoist arm & warm lantern at front entrance.
    pole(mb, (44, 126, 76), (44, 142, 106), 4.6, 3.6, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
    lantern_at(mb, 44, 126, 104, scale=0.78, seed=seed + 122, col=(1.0, 0.86, 0.5))
    barrel(mb, -124, 18, 12, 11, 22, seed=seed + 125)
    crate(mb, 118, 18, 66, 24, 18, 22, seed=seed + 128)
    moss_patch(mb, -140, 12.8, 86, 16, 8, seed=seed + 132, n=3)
    _base_dressing(mb, 148, 92, seed + 138, tufts=3, flowers=2, y=10.0)


def build_stables(mb):
    """Cozy roadside timber stables: stone plinth, 3 open timber stall bays with
    cross-braced half-doors, overhanging pitched thatch hayloft roof with dormer,
    hay bales, water trough, hitching rail and warm lantern (~284 wide x 166 deep x 186 tall)."""
    seed = 1451
    # Stone plinth + compacted floor.
    rbox(mb, 0, 5.5, 0, 290, 11, 172, 'stone', STONE_DARK_TINT,
         {'round': 0.28, 'seg': 2, 'noise': 0.42, 'seed': seed})
    rbox(mb, 0, 12.5, 0, 276, 4.5, 158, 'stone_pale', STONE_PALE_TINT,
         {'round': 0.22, 'seg': 1, 'noise': 0.2, 'seed': seed + 2})

    # Rear and side timber-and-stone walls (north, west, east).
    rbox(mb, 0, 54, -70, 268, 84, 14, 'stone', STONE_TINT, {'round': 0.24, 'seg': 2, 'noise': 0.3, 'seed': seed + 5})
    for sx in (-1, 1):
        rbox(mb, sx * 130, 54, -6, 14, 84, 136, 'timber', TIMBER_TINT,
             {'round': 0.22, 'seg': 2, 'noise': 0.24, 'seed': seed + 10 + sx})
        window_at(mb, sx * 138, 66, -12, 22, 26, sx * math.pi * 0.5, 'glass', (1.0, 0.9, 0.62), TIMBER_DARK_TINT, seed=seed + 14 + sx)

    # Four front heavy posts dividing 3 horse stall bays + interior stall dividers.
    post_xs = (-130, -44, 44, 130)
    for px in post_xs:
        pole(mb, (px, 12, 62), (px, 102, 62), 6.8, 6.0, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 2, 'seed': seed + 20 + px})
        pole(mb, (px, 12, -68), (px, 102, -68), 6.8, 6.0, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 2, 'seed': seed + 24 + px})
    for px in (-44, 44):
        rbox(mb, px, 42, -6, 8, 56, 124, 'timber', TIMBER_DARK_TINT, {'round': 0.2, 'seg': 1, 'seed': seed + 30 + px})
    # Cross-braced half-doors on the 3 front stalls.
    for cx in (-87, 0, 87):
        rbox(mb, cx, 36, 60, 74, 44, 6, 'timber', vary(TIMBER_TINT, seed + 40 + cx, 0.06), {'round': 0.18, 'seg': 1, 'seed': seed + 42 + cx})
        pole(mb, (cx - 32, 18, 63), (cx + 32, 54, 63), 2.8, 2.8, 'timber', TIMBER_DARK_TINT, {'sides': 5, 'rings': 1})
        pole(mb, (cx - 32, 54, 63), (cx + 32, 18, 63), 2.8, 2.8, 'timber', TIMBER_DARK_TINT, {'sides': 5, 'rings': 1})
    # Front eave lintel beam + knee braces.
    rbox(mb, 0, 102, 62, 276, 10, 12, 'timber', TIMBER_DARK_TINT, {'round': 0.24, 'seg': 1, 'seed': seed + 50})
    rbox(mb, 0, 102, -68, 276, 10, 12, 'timber', TIMBER_DARK_TINT, {'round': 0.24, 'seg': 1, 'seed': seed + 52})

    # Pitched thatch hayloft roof with front hay-hoist dormer.
    add_roof(mb, 0, 186, 104, 88, 146, 134, 'thatch', THATCH_TINT, courses=4, lift=2.4, thick=4.2,
             seed=seed + 60, gable_cell='timber', gable_col=TIMBER_TINT, gable_thk=10.0)
    rbox(mb, 0, 138, 44, 48, 38, 34, 'timber', TIMBER_TINT, {'round': 0.22, 'seg': 1, 'seed': seed + 66})
    door_at(mb, 0, 134, 62.2, 26, 32, 0.0, door_col=TIMBER_DARK_TINT, frame_col=TIMBER_DARK_TINT, seed=seed + 68)
    rbox(mb, 0, 159, 44, 54, 5, 42, 'thatch', THATCH_TINT, {'round': 0.3, 'seg': 1, 'seed': seed + 70})
    pole(mb, (0, 156, 62), (0, 162, 82), 3.6, 3.0, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})

    # Hay bales, water trough, hitching rail, barrel & lantern out front.
    for hx, hz, hr in ((-108, 24, 0), (-102, 40, 1), (104, 24, 0)):
        rbox(mb, hx, 24 + hr * 14, hz, 26, 16, 20, 'thatch', mul_col(THATCH_TINT, 0.96),
             {'round': 0.32, 'seg': 1, 'noise': 0.3, 'seed': seed + 80 + hx})
    # Water trough on front right.
    rbox(mb, 92, 22, 82, 44, 16, 20, 'timber', TIMBER_DARK_TINT, {'round': 0.22, 'seg': 1, 'seed': seed + 88})
    rbox(mb, 92, 28, 82, 36, 4, 13, 'water', WATER_TINT, {'round': 0.1, 'seg': 1})
    # Hitching rail on front left.
    for hx in (-118, -56):
        pole(mb, (hx, 10, 86), (hx, 44, 86), 3.6, 3.2, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})
    pole(mb, (-122, 40, 86), (-52, 40, 86), 3.2, 3.2, 'timber', TIMBER_TINT, {'sides': 6, 'rings': 1})
    barrel(mb, -138, 12, 74, 10, 20, seed=seed + 92)
    lantern_at(mb, -44, 94, 72, scale=0.76, seed=seed + 96, col=(1.0, 0.86, 0.5))
    lantern_at(mb, 44, 94, 72, scale=0.76, seed=seed + 97, col=(1.0, 0.86, 0.5))
    _base_dressing(mb, 144, 84, seed + 102, tufts=3, flowers=3, y=10.0)


def build_stilt_hut(mb):
    """Waterside & swamp stilt cottage: raised timber deck on 8 cross-braced
    wooden pilings, front wooden stairs, timber-and-plaster cabin with pitched
    teal-slate roof, porch rail, glowing windows, hanging lantern and crates (~208 wide x 186 deep x 236 tall)."""
    seed = 1501
    deck_y = 54.0
    # 8 wooden pilings sunk slightly below y=0 (-12) so they sit cleanly in riverbanks/mud.
    for px in (-86, -28, 28, 86):
        for pz in (-70, 74):
            pole(mb, (px, -12, pz), (px, deck_y + 2, pz), 7.4, 6.2, 'timber', TIMBER_DARK_TINT,
                 {'sides': 7, 'rings': 3, 'seed': seed + px + pz})
    # Diagonal X-bracing between pilings.
    for pz in (-70, 74):
        pole(mb, (-86, 6, pz), (-28, deck_y - 4, pz), 3.2, 3.0, 'timber', TIMBER_DARK_TINT, {'sides': 5, 'rings': 1})
        pole(mb, (28, deck_y - 4, pz), (86, 6, pz), 3.2, 3.0, 'timber', TIMBER_DARK_TINT, {'sides': 5, 'rings': 1})
    for px in (-86, 86):
        pole(mb, (px, 6, -70), (px, deck_y - 4, 74), 3.2, 3.0, 'timber', TIMBER_DARK_TINT, {'sides': 5, 'rings': 1})

    # Raised timber platform + planked deck + front porch.
    rbox(mb, 0, deck_y, 2, 198, 8.5, 166, 'timber', TIMBER_DARK_TINT, {'round': 0.22, 'seg': 1, 'noise': 0.22, 'seed': seed + 10})
    for pz in (-62, -32, -2, 28, 58):
        rbox(mb, 0, deck_y + 5.2, pz, 192, 2.4, 24, 'timber', vary(TIMBER_TINT, seed + 14 + pz, 0.07),
             {'round': 0.16, 'seg': 1, 'seed': seed + 16 + pz})

    # Front wooden stair steps leading up to the porch (z = +85..+118).
    for si in range(5):
        sy = 8.0 + si * 10.5
        sz = 114.0 - si * 7.5
        rbox(mb, 0, sy, sz, 48, 4.2, 10, 'timber', TIMBER_TINT, {'round': 0.18, 'seg': 1, 'seed': seed + 24 + si})
    for sx in (-25, 25):
        pole(mb, (sx, 0, 118), (sx, deck_y + 2, 82), 4.0, 3.6, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})

    # Porch railing along front left & right.
    for sx in (-1, 1):
        for px in (sx * 32, sx * 88):
            pole(mb, (px, deck_y + 4, 80), (px, deck_y + 34, 80), 3.4, 3.0, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})
        pole(mb, (sx * 32, deck_y + 32, 80), (sx * 90, deck_y + 32, 80), 3.0, 3.0, 'timber', TIMBER_TINT, {'sides': 6, 'rings': 1})

    # Cabin walls (sits toward rear of platform, z = -14).
    cy = deck_y + 48
    rbox(mb, 0, cy, -16, 158, 86, 108, 'plaster', PLASTER_TINT, {'round': 0.22, 'seg': 2, 'noise': 0.28, 'seed': seed + 30})
    for sx in (-78, 0, 78):
        for sz in (-68, 36):
            pole(mb, (sx, deck_y + 4, sz), (sx, deck_y + 92, sz), 5.6, 5.0, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
    rbox(mb, 0, deck_y + 90, -16, 166, 7.0, 116, 'timber', TIMBER_DARK_TINT, {'round': 0.24, 'seg': 1})
    door_at(mb, 0, deck_y + 36, 39.2, 34, 62, 0.0, door_col=TIMBER_TINT, frame_col=TIMBER_DARK_TINT, seed=seed + 38)
    for sx in (-1, 1):
        window_at(mb, sx * 48, deck_y + 52, 39.2, 22, 28, 0.0, 'glass', (1.0, 0.92, 0.64), TIMBER_DARK_TINT, seed=seed + 42 + sx, arch=True)
        window_at(mb, sx * 80.2, deck_y + 52, -16, 24, 28, sx * math.pi * 0.5, 'glass', (1.0, 0.92, 0.64), TIMBER_DARK_TINT, seed=seed + 46 + sx, arch=True)
    window_at(mb, 0, deck_y + 54, -71.2, 24, 28, math.pi, 'glass', (1.0, 0.92, 0.64), TIMBER_DARK_TINT, seed=seed + 50, arch=True)

    # Pitched teal-slate roof overhanging the front porch + chimney.
    add_roof(mb, 0, deck_y + 178, deck_y + 92, 78, 94, 82, 'slate', TEAL_ROOF_TINT, courses=4, lift=2.2, thick=3.6,
             seed=seed + 60, gable_cell='timber', gable_col=TIMBER_TINT, gable_thk=9.0, cz=-12.0)
    chimney(mb, -48, -44, deck_y + 140, deck_y + 188, 22, 22, seed=seed + 66, col=STONE_TINT)
    # Porch lantern, fish barrel & crate.
    lantern_at(mb, 34, deck_y + 78, 52, scale=0.76, seed=seed + 70, col=(1.0, 0.88, 0.54))
    barrel(mb, -68, deck_y + 6, 56, 10, 20, seed=seed + 74)
    crate(mb, 66, deck_y + 6, 58, 22, 16, 20, seed=seed + 76)


def build_drying_rack(mb):
    """Waterside fish drying rack & net stand: weathered A-frame timber posts,
    crossbars, hanging silvery fish, draped fishing net cloth, coiled rope and
    wooden fish barrel (~126 wide x 52 deep x 104 tall)."""
    seed = 1551
    # Two weathered A-frame timber supports at x = -50, +50.
    for sx in (-50, 50):
        pole(mb, (sx, 0, -20), (sx, 96, 0), 4.6, 3.8, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2, 'seed': seed + sx})
        pole(mb, (sx, 0, 20), (sx, 96, 0), 4.6, 3.8, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2, 'seed': seed + sx + 2})
        pole(mb, (sx, 36, -13), (sx, 36, 13), 3.2, 3.0, 'timber', TIMBER_TINT, {'sides': 6, 'rings': 1})
    # Top and middle horizontal drying poles.
    pole(mb, (-62, 92, 0), (62, 92, 0), 3.8, 3.6, 'timber', TIMBER_TINT, {'sides': 7, 'rings': 2})
    pole(mb, (-54, 62, 0), (54, 62, 0), 3.0, 3.0, 'timber', TIMBER_TINT, {'sides': 6, 'rings': 2})
    # Hanging dried fish (5 silvery-blue fish bodies + tails).
    for fi, fx in enumerate((-34, -18, -2, 14, 30)):
        fy = 74 - (fi % 2) * 4
        pole(mb, (fx, 92, 0), (fx, fy + 10, 0), 0.9, 0.9, 'cloth', CLOTH_TINT, {'sides': 4, 'rings': 1})
        ball(mb, fx, fy, 0, 4.2, 11.0, 2.4, 'slate', (0.76, 0.86, 0.94), {'sides': 8, 'rings': 5})
        rbox(mb, fx, fy - 12, 0, 6.0, 5.0, 1.4, 'slate', (0.68, 0.78, 0.88), {'round': 0.3, 'seg': 1})
    # Draped fishing net cloth over the lower bar on the right.
    rbox(mb, 28, 46, 3, 34, 28, 3.0, 'cloth', (0.86, 0.82, 0.72), {'round': 0.3, 'seg': 2, 'noise': 0.6, 'seed': seed + 20})
    barrel(mb, -34, 0, 14, 11, 22, seed=seed + 24)
    crate(mb, 36, 0, -12, 22, 16, 18, seed=seed + 26)


def build_minehead(mb):
    """Northern mining camp timber headframe & ore chute: stone shaft collar,
    tall A-frame timber pulley tower, iron sheave wheel, hoisting cable, timber
    ore hopper & chute, ore piles and lanterns (~216 wide x 176 deep x 270 tall)."""
    seed = 1601
    # Stone shaft collar & timber platform.
    rbox(mb, 0, 8, 0, 218, 16, 178, 'stone', STONE_DARK_TINT, {'round': 0.28, 'seg': 2, 'noise': 0.45, 'seed': seed})
    rbox(mb, -18, 18, -10, 110, 8, 102, 'timber', TIMBER_DARK_TINT, {'round': 0.2, 'seg': 1})
    # Dark mine shaft opening framed by heavy timbers.
    rbox(mb, -18, 22.5, -10, 74, 3, 66, 'iron', (0.14, 0.14, 0.16), {'round': 0.1, 'seg': 1})

    # Tall tapered timber headframe tower (4 corner legs converging up to y=245).
    legs = [((-68, 18, -56), (-38, 245, -30)), ((32, 18, -56), (2, 245, -30)),
            ((-68, 18, 36), (-38, 245, 10)), ((32, 18, 36), (2, 245, 10))]
    for idx, (p0, p1) in enumerate(legs):
        pole(mb, p0, p1, 7.6, 5.8, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 4, 'seed': seed + 10 + idx})
    # Diagonal backstay braces anchoring the headframe.
    pole(mb, (2, 220, -30), (92, 16, -64), 6.2, 5.4, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 3})
    pole(mb, (2, 220, 10), (92, 16, 48), 6.2, 5.4, 'timber', TIMBER_DARK_TINT, {'sides': 7, 'rings': 3})
    # Horizontal cross-girts at y=90, 165, 240.
    for gy, w, d in ((92, 92, 82), (168, 72, 62), (242, 54, 50)):
        rbox(mb, -18, gy, -10, w, 8, d, 'timber', TIMBER_TINT, {'round': 0.2, 'seg': 1, 'seed': seed + 20 + gy})

    # Top pulley sheave wheel (iron ring + spokes + hoisting cable + ore bucket).
    ring(mb, -18, 252, -10, 22.0, 3.2, axis=(0, 0, 1), cell='iron', col=IRON_TINT, opts={'segs': 16, 'tubes': 6})
    for ang in (0, math.pi / 3, 2 * math.pi / 3):
        dx, dy = math.cos(ang) * 20, math.sin(ang) * 20
        pole(mb, (-18 - dx, 252 - dy, -10), (-18 + dx, 252 + dy, -10), 2.0, 2.0, 'iron', IRON_TINT, {'sides': 5, 'rings': 1})
    pole(mb, (-18, 232, -10), (-18, 78, -10), 1.8, 1.8, 'iron', mul_col(IRON_TINT, 0.7), {'sides': 5, 'rings': 3})
    # Hanging iron ore bucket.
    rbox(mb, -18, 64, -10, 26, 26, 26, 'iron', mul_col(IRON_TINT, 0.75), {'round': 0.26, 'seg': 1, 'seed': seed + 30})
    rock_blob(mb, -18, 80, -10, 11, 8, 10, (0.62, 0.68, 0.76), seed=seed + 32, cell='stone')

    # Timber ore loading hopper & chute on east side.
    rbox(mb, 68, 62, 0, 56, 48, 64, 'timber', TIMBER_TINT, {'round': 0.22, 'seg': 1, 'seed': seed + 40})
    rbox(mb, 68, 34, 48, 38, 14, 44, 'timber', TIMBER_DARK_TINT, {'round': 0.2, 'seg': 1, 'seed': seed + 42})
    # Piles of raw iron/silver ore boulders & crates.
    for ox, oz, rr in ((72, 72, 16), (92, 58, 14), (-84, 58, 18), (-66, 72, 13)):
        rock_blob(mb, ox, 16 + rr * 0.45, oz, rr, rr * 0.75, rr * 0.9, (0.58, 0.64, 0.72), seed=seed + 50 + ox, cell='stone')
    crate(mb, -88, 16, -42, 24, 20, 22, seed=seed + 60)
    barrel(mb, -88, 16, -12, 11, 22, seed=seed + 62)
    lantern_at(mb, 32, 96, 42, scale=0.82, seed=seed + 68, col=(1.0, 0.86, 0.5))
    lantern_at(mb, -68, 96, 42, scale=0.82, seed=seed + 69, col=(1.0, 0.86, 0.5))


def build_smelter(mb):
    """Stone smelting furnace & chimney stack: coursed stone blast furnace with
    glowing arched firemouth, tapered stone chimney with iron straps, timber
    bellows canopy, coal bin, ingot bench and lantern (~164 wide x 146 deep x 238 tall)."""
    seed = 1651
    # Heavy stone hearth plinth.
    rbox(mb, 0, 8, 0, 168, 16, 150, 'stone', STONE_DARK_TINT, {'round': 0.28, 'seg': 2, 'noise': 0.45, 'seed': seed})
    # Main coursed stone blast furnace body.
    rbox(mb, -14, 62, -12, 96, 94, 92, 'stone', STONE_TINT, {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': seed + 6})
    rbox(mb, -14, 116, -12, 82, 22, 78, 'stone_pale', STONE_PALE_TINT, {'round': 0.28, 'seg': 2, 'noise': 0.3, 'seed': seed + 10})
    # Tapered stone chimney rising to y=236 with iron reinforcement bands.
    rbox(mb, -14, 158, -12, 60, 66, 58, 'stone', STONE_TINT, {'round': 0.26, 'seg': 2, 'noise': 0.32, 'seed': seed + 14})
    rbox(mb, -14, 210, -12, 48, 48, 46, 'stone', STONE_DARK_TINT, {'round': 0.26, 'seg': 2, 'noise': 0.3, 'seed': seed + 18})
    rbox(mb, -14, 235, -12, 56, 8, 54, 'stone_pale', STONE_PALE_TINT, {'round': 0.28, 'seg': 1})
    for by, bw in ((76, 99), (146, 63), (196, 51)):
        rbox(mb, -14, by, -12, bw, 5, bw - 3, 'iron', mul_col(IRON_TINT, 0.55), {'round': 0.16, 'seg': 1})

    # Glowing molten arched firemouth on front (+Z) face of furnace.
    rbox(mb, -14, 42, 34, 42, 42, 8, 'stone_pale', STONE_PALE_TINT, {'round': 0.3, 'seg': 2, 'seed': seed + 24})
    rbox(mb, -14, 38, 37.5, 30, 32, 4, 'gold', (1.0, 0.62, 0.18), {'round': 0.28, 'seg': 1})
    rbox(mb, -14, 34, 39.2, 20, 20, 3, 'glass', (1.0, 0.88, 0.42), {'round': 0.25, 'seg': 1})

    # Timber bellows shed & coal/ore bin on the east (+X) side.
    for px in (36, 76):
        for pz in (-54, 38):
            pole(mb, (px, 16, pz), (px, 98, pz), 5.0, 4.4, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
    rbox(mb, 56, 102, -8, 54, 7, 104, 'slate', SLATE_TINT, {'round': 0.22, 'seg': 1, 'seed': seed + 30})
    # Wooden bellows & coal bin.
    rbox(mb, 54, 38, -22, 32, 22, 34, 'timber', TIMBER_TINT, {'round': 0.24, 'seg': 1})
    rbox(mb, 56, 26, 22, 34, 18, 28, 'timber', TIMBER_DARK_TINT, {'round': 0.2, 'seg': 1})
    rock_blob(mb, 56, 38, 22, 13, 8, 11, (0.28, 0.28, 0.32), seed=seed + 36, cell='iron')
    # Ingot cooling bench & iron ingots out front.
    rbox(mb, -58, 26, 52, 36, 18, 20, 'timber', TIMBER_DARK_TINT, {'round': 0.2, 'seg': 1})
    for ix in (-66, -58, -50):
        rbox(mb, ix, 38, 52, 6, 4.5, 13, 'iron', IRON_TINT, {'round': 0.2, 'seg': 1})
    barrel(mb, 64, 16, 54, 10, 20, seed=seed + 42)
    lantern_at(mb, 36, 86, 44, scale=0.76, seed=seed + 46, col=(1.0, 0.86, 0.5))


def _b_cottage(style):
    def fn(mb):
        build_cottage(mb, style)
    return fn


def _b_tavern(variant):
    def fn(mb):
        build_tavern(mb, variant)
    return fn


def _b_stall(variant):
    def fn(mb):
        build_stall(mb, variant)
    return fn


def _b_tower(variant):
    def fn(mb):
        build_town_tower(mb, variant)
    return fn


BUILDERS = {
    'cottage_thatch': _b_cottage('thatch'),
    'cottage_slate': _b_cottage('slate'),
    'cottage_red': _b_cottage('red'),
    'cottage_ruined': _b_cottage('ruined'),
    'tavern_saw': _b_tavern('saw'),
    'tavern_fish': _b_tavern('fish'),
    'smithy': build_smithy,
    'guardhouse': build_guardhouse,
    'chapel': build_chapel,
    'stall_produce': _b_stall('produce'),
    'stall_fish': _b_stall('fish'),
    'stall_cloth': _b_stall('cloth'),
    'stall_goods': _b_stall('goods'),
    'town_well': build_town_well,
    'town_fountain': build_town_fountain,
    'lamppost': build_lamppost,
    'town_bench': build_town_bench,
    'watchtower': build_watchtower,
    'wall_long': build_wall_long,
    'wall_low': build_wall_low,
    'wall_corner': build_wall_corner,
    'pillar_tall': build_pillar_tall,
    'pillar_short': build_pillar_short,
    'ruin_arch': build_ruin_arch,
    'road_arch': build_road_arch,
    'lookout_ruin': build_lookout_ruin,
    'bridge_river': build_bridge_river,
    'footbridge': build_footbridge,
    'town_wall': build_town_wall,
    'town_tower_red': _b_tower('red'),
    'town_tower_teal': _b_tower('teal'),
    'gate_pier': build_gate_pier,
    'gate_leaf': build_gate_leaf,
    'gate_threshold': build_gate_threshold,
    'castle_keep': build_castle_keep,
    'castle_gatehouse': build_castle_gatehouse,
    'lighthouse': build_lighthouse,
    'harbor_warehouse': build_harbor_warehouse,
    'docked_boat': build_docked_boat,
    'wizard_tower': build_wizard_tower,
    'abbey': build_abbey,
    'harbor_pier': build_harbor_pier,
    'stone_quay': build_stone_quay,
    'cloister_arch': build_cloister_arch,
    'library_hall': build_library_hall,
    'sawmill': build_sawmill,
    'stables': build_stables,
    'stilt_hut': build_stilt_hut,
    'drying_rack': build_drying_rack,
    'minehead': build_minehead,
    'smelter': build_smelter,
}

MODEL_ORDER = list(BUILDERS.keys())

# Authored origin offsets used by JS when mergeModelScene recenters X/Z to the
# bbox centre (authored bbox centre in local X/Z, applied as scale*rotated offset).
MODEL_ORIGINS = {
    'wall_corner': [-2.4, -44.02],
}


# =====================================================================
#  Blender export + preview
# =====================================================================
def _rotn(nx, ny, nz, ry):
    c, s = math.cos(ry), math.sin(ry)
    return (nx * c + nz * s, ny, -nx * s + nz * c)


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
    mat = bpy.data.materials.new('RS_Buildings')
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
        nmap.inputs['Strength'].default_value = 1.15
        nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    except Exception as e:
        print('[material] normal map not wired for preview: %s' % e)
    mat.use_backface_culling = False
    return mat


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='buildings/buildings_atlas.png',
               normal_uri='buildings/buildings_normal.png'):
    tmp = tempfile.mkdtemp(prefix='rs_buildings_')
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
    mat0 = mats[0] if mats else {'name': 'RS_Buildings'}
    mat0['name'] = 'RS_Buildings'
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


def add_preview_rig(bpy, mb, size, sun_only=False):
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
        bg.inputs['Strength'].default_value = 0.58
    scene.world = world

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

    key_data = bpy.data.lights.new('RS_PreviewKey', 'SUN')
    key_data.energy = 1.5
    key_data.angle = 0.06
    key_data.use_shadow = True
    key = bpy.data.objects.new('RS_PreviewKey', key_data)
    scene.collection.objects.link(key)
    key.rotation_euler = Vector((-0.42, -0.68, 0.72)).normalized().to_track_quat('Z', 'Y').to_euler()
    fill_data = bpy.data.lights.new('RS_PreviewFill', 'SUN')
    fill_data.energy = 0.5
    fill_data.angle = 0.25
    fill_data.use_shadow = False
    fill = bpy.data.objects.new('RS_PreviewFill', fill_data)
    scene.collection.objects.link(fill)
    fill.rotation_euler = Vector((0.72, -0.36, 0.5)).normalized().to_track_quat('Z', 'Y').to_euler()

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
    print('Building %d building models -> %s' % (len(names), ASSET_DIR))
    report = []
    for name in names:
        builder = BUILDERS[name]
        mb = MB()
        builder(mb)
        meta = dict(getattr(mb, 'meta', {}))
        obj, mesh = create_blender_object(bpy, mb, 'RS_' + name, mat)
        tri_count = len(mb.tris)
        xs = [p[0] for p in mb.pos]
        ys = [p[1] for p in mb.pos]
        zs = [p[2] for p in mb.pos]
        minx, maxx = min(xs), max(xs)
        miny, maxy = min(ys), max(ys)
        minz, maxz = min(zs), max(zs)
        h = maxy - miny
        w = maxx - minx
        d = maxz - minz
        cx = (minx + maxx) * 0.5
        cz = (minz + maxz) * 0.5
        if 'base_depth' in meta and meta['base_depth'] is None:
            meta['base_depth'] = round(-miny, 2)
        meta['bbox_center'] = [round(cx, 2), round(cz, 2)]
        if 'hinge_local_x' in meta:
            meta['hinge_local_x'] = round(meta['hinge_local_x'] - cx, 2)
        msg = '%-15s verts=%5d tris=%5d  h=%6.1f  w=%6.1f  d=%6.1f  x[%.1f..%.1f] y[%.1f..%.1f] z[%.1f..%.1f]' % (
            name, len(mb.pos), tri_count, h, w, d, minx, maxx, miny, maxy, minz, maxz)
        print(msg)
        if meta:
            print('   meta: ' + ', '.join('%s=%s' % (k, v) for k, v in meta.items()))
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
                    'name': 'buildings/' + name,
                    'file': name + '.glb',
                    'src': 'tools/blender/rs_building_models.py',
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
                    'authored': {
                        'min': [round(minx, 1), round(miny, 1), round(minz, 1)],
                        'max': [round(maxx, 1), round(maxy, 1), round(maxz, 1)],
                    },
                    'origin': MODEL_ORIGINS.get(name),
                    'texture': 'assets/models/buildings/buildings_atlas.png',
                    'normalMap': 'assets/models/buildings/buildings_normal.png',
                    'meta': meta,
                })
        if previews_dir:
            render_preview(bpy, mb, name, os.path.join(previews_dir, name + '.png'), opts['size'])
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    if report:
        report_path = os.path.join(ASSET_DIR, 'manifest.json')
        merged = report
        if only and os.path.exists(report_path):
            with open(report_path, 'r') as f:
                prev = json.load(f)
            by_name = {m['name']: m for m in prev.get('models', [])}
            for m in report:
                by_name[m['name']] = m
            order = ['buildings/' + n for n in MODEL_ORDER]
            merged = [by_name[k] for k in order if k in by_name]
            for k, v in by_name.items():
                if k not in order:
                    merged.append(v)
        doc = {
            'generator': 'tools/blender/rs_building_models.py',
            'outRoot': 'assets/models/buildings',
            'ok': len(merged),
            'models': merged,
            'origins': MODEL_ORIGINS,
        }
        with open(report_path, 'w') as f:
            json.dump(doc, f, indent=2)
            f.write('\n')
        print('wrote report: %s (%d models)' % (os.path.relpath(report_path, REPO_ROOT), len(report)))
    print('=' * 72)
    print('done.')


if __name__ == '__main__':
    main()



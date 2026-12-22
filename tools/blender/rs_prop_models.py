#!/usr/bin/env python3
"""
Raidscape home-grown prop, container and dungeon-entrance models.

Builds smooth-shaded, detailed fantasy props from scratch and exports them as
glTF-binary `.glb` models for the Three.js scene:
  * town / outdoor props: shrine, signal fire, wood fence, signpost, hedge,
    abandoned cart, hay bale, stone trough, fishing dock, campfire, brazier;
  * entrances: cave mouth, crypt facade, mine adit;
  * containers: treasure/locker chest (base, hinged lid, locked-chain overlay),
    barrel, crate, key-cache chest (base, lid, floating key emblem), lore
    journal (lectern base, open tome/candle) and crystal shrine (dais base,
    crystal cluster).
Everything is authored procedurally from rounded timber, stone, metal and
foliage forms with beveled edges, carved details, moss, ivy, grass tufts and
rubble. Surfaces are textured by a shared hand-painted 1024x1024 4x4 atlas
plus a matching tangent-space normal map
(`assets/models/props/props_atlas.png` + `props_normal.png`).

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_prop_models.py -- [options]

Options:
    --only a,b,c     build only the named models (see MODEL_ORDER)
    --previews DIR   render an EEVEE preview PNG of each built model into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map

Outputs:
    assets/models/props/props_atlas.png
    assets/models/props/props_normal.png
    assets/models/props/<model>.glb
    assets/models/props/manifest.json (bounds, triangles, anchors per model)

Container models keep their authored origin (no recentering): hinge pivots sit
at local (0, 0, 0), chests/lecterns sit on local y = 0 and floating pieces
(journal book, crystal cluster) carry their authored world height. Prop models
also keep their authored origin so the placement point (local 0, 0) matches the
hand-built GEO footprint; the fishing dock keeps its timber piles below y = 0.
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
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'props')

# =====================================================================
#  Atlas: 4x4 cells of 256 px, each a 240 px periodic tile with 8 px wrap
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'wood', 'wood_dark', 'wood_pale', 'stone',
    'stone_pale', 'stone_dark', 'moss', 'foliage',
    'iron', 'gold', 'cloth', 'thatch',
    'paint', 'water', 'leather', 'crystal',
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
def _cell_wood(seed, style='wood'):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    g1 = pfbm(seed + 5, w, h, 30, 2, 2)
    g2 = pfbm(seed + 9, w, h, 52, 3, 2)
    grain = 0.5 + 0.5 * np.sin(TAU * (U * 9.0 + 0.9 * g1 + 0.5 * V))
    lines = _clamp01((g2 - 0.58) / 0.26)
    # vertical plank seams (four boards across the tile)
    pu = U * 4.0
    fu = pu - np.floor(pu)
    seam = _clamp01((0.030 - np.minimum(fu, 1.0 - fu)) / 0.030)
    lip = _clamp01((fu - 0.9) / 0.10)
    # knots
    dx1 = U - 0.32
    dy1 = (V - 0.34) * 1.8
    kd1 = np.sqrt(dx1 * dx1 + dy1 * dy1)
    k1 = _clamp01((0.075 - kd1) / 0.075)
    kring = _clamp01((0.11 - kd1) / 0.11) - _clamp01((0.075 - kd1) / 0.075)
    dx2 = U - 0.74
    dy2 = (V - 0.72) * 1.8
    kd2 = np.sqrt(dx2 * dx2 + dy2 * dy2)
    k2 = _clamp01((0.055 - kd2) / 0.055)
    crackf = np.cos(TAU * (1.3 * V + 0.6 * U) + 1.0 * n1 + 0.5 * g1)
    crack = _clamp01((crackf - 0.94) / 0.06)
    if style == 'dark':
        stops = [(0.0, (0.17, 0.09, 0.04)), (0.28, (0.34, 0.20, 0.10)),
                 (0.58, (0.56, 0.34, 0.16)), (0.82, (0.78, 0.52, 0.26)), (1.0, (0.96, 0.74, 0.42))]
        base_shade = 0.30
    elif style == 'pale':
        stops = [(0.0, (0.66, 0.50, 0.30)), (0.28, (0.84, 0.68, 0.44)),
                 (0.56, (0.96, 0.82, 0.58)), (0.82, (1.0, 0.92, 0.72)), (1.0, (1.0, 0.98, 0.86))]
        base_shade = 0.42
    else:
        stops = [(0.0, (0.30, 0.15, 0.06)), (0.26, (0.56, 0.34, 0.14)),
                 (0.52, (0.78, 0.50, 0.22)), (0.76, (0.92, 0.66, 0.34)), (1.0, (0.99, 0.82, 0.52))]
        base_shade = 0.38
    shade = _clamp01(base_shade + 0.20 * g1 + 0.16 * g2 + 0.16 * grain + 0.08 * n1 + 0.10 * lip)
    col = _ramp(shade, stops)
    col = _mix(col, np.array(stops[0][1]) * 0.72, lines * 0.34)
    col = _mix(col, (0.22, 0.11, 0.04), seam * 0.86)
    col = _mix(col, np.array(stops[-1][1]) * 1.01, lip * 0.20)
    col = _mix(col, (0.26, 0.12, 0.05), k1 * 0.70)
    col = _mix(col, np.array(stops[2][1]) * 0.9, kring * 0.45)
    col = _mix(col, (0.24, 0.12, 0.05), k2 * 0.60)
    col = _mix(col, (0.20, 0.10, 0.04), crack * 0.5)
    fleck = _clamp01((pfbm(seed + 17, w, h, 16, 4, 1) - 0.70) / 0.12)
    col = _mix(col, np.array(stops[-1][1]) * 1.04, fleck * 0.22)
    height = _clamp01(0.50 + 0.22 * grain + 0.18 * g1 + 0.10 * g2 - 0.40 * seam
                      - 0.26 * k1 - 0.18 * k2 - 0.16 * crack + 0.14 * lip)
    return _clamp01(col), height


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


def _cell_rock(seed):
    """Rough dark bedrock for cave mouth / mine rocks (no masonry courses)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    n3 = pfbm(seed + 9, w, h, 26, 26, 2)
    shade = _clamp01(0.24 + 0.34 * n1 + 0.24 * n2 + 0.12 * n3)
    col = _ramp(shade, [(0.0, (0.20, 0.19, 0.17)), (0.30, (0.40, 0.37, 0.33)),
                        (0.60, (0.63, 0.58, 0.50)), (0.84, (0.82, 0.77, 0.66)), (1.0, (0.96, 0.92, 0.82))])
    f1 = np.cos(TAU * (1.5 * U + 0.8 * V) + 1.3 * n1 + 0.7 * n2)
    fissure = _clamp01((f1 - 0.93) / 0.07)
    col = _mix(col, (0.17, 0.14, 0.11), fissure * 0.62)
    f2 = np.cos(TAU * (0.6 * U - 2.2 * V) + 0.9 * n1 + 1.1 * n3)
    fissure2 = _clamp01((f2 - 0.95) / 0.05) * _clamp01((pfbm(seed + 15, w, h, 3, 3, 2) - 0.52) / 0.16)
    col = _mix(col, (0.22, 0.18, 0.14), fissure2 * 0.5)
    pits = _clamp01((pfbm(seed + 21, w, h, 18, 18, 2) - 0.70) / 0.14)
    col = _mix(col, (0.34, 0.31, 0.26), pits * 0.4)
    lichen = _clamp01((pfbm(seed + 25, w, h, 5, 5, 2) - 0.68) / 0.16)
    col = _mix(col, (0.62, 0.72, 0.44), lichen * 0.26)
    fleck = _clamp01((pfbm(seed + 31, w, h, 12, 12, 1) - 0.68) / 0.12)
    col = _mix(col, (0.96, 0.92, 0.84), fleck * 0.2)
    height = _clamp01(0.56 + 0.24 * n1 + 0.18 * n2 + 0.10 * n3 - 0.34 * fissure
                      - 0.24 * fissure2 - 0.12 * pits + 0.12 * lichen)
    return _clamp01(col), height


def _cell_moss(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    n3 = pfbm(seed + 9, w, h, 6, 6, 2)
    strand = 0.5 + 0.5 * np.sin(TAU * (7.0 * U + 3.0 * V) + 1.4 * n1 + 0.8 * n2)
    shade = _clamp01(0.28 + 0.34 * n1 + 0.24 * n2 + 0.20 * n3 + 0.10 * strand)
    col = _ramp(shade, [(0.0, (0.10, 0.22, 0.06)), (0.28, (0.24, 0.46, 0.12)),
                        (0.56, (0.46, 0.72, 0.22)), (0.80, (0.68, 0.90, 0.36)), (1.0, (0.92, 0.99, 0.58))])
    fleck = _clamp01((pfbm(seed + 15, w, h, 16, 16, 1) - 0.72) / 0.12)
    col = _mix(col, (0.94, 1.0, 0.68), fleck * 0.34)
    dew = _clamp01((pfbm(seed + 19, w, h, 22, 22, 1) - 0.78) / 0.10)
    col = _mix(col, (1.0, 1.0, 0.92), dew * 0.40)
    col = _mix(col, (0.20, 0.40, 0.10), _clamp01((0.42 - strand) / 0.4) * 0.22)
    height = _clamp01(0.50 + 0.28 * n1 + 0.22 * n2 + 0.14 * fleck + 0.10 * strand)
    return _clamp01(col), height


def _cell_foliage(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    rng = np.random.default_rng(seed)
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    shade = np.zeros((h, w), dtype=np.float64)
    mask = np.zeros((h, w), dtype=np.float64)
    vein = np.zeros((h, w), dtype=np.float64)
    for i in range(11):
        cx = 0.5 + (rng.random() - 0.5) * 0.74
        cy = 0.5 + (rng.random() - 0.5) * 0.74
        rx = 0.12 + rng.random() * 0.09
        ry = 0.17 + rng.random() * 0.10
        ang = rng.random() * TAU
        ca, sa = math.cos(ang), math.sin(ang)
        dx = U - cx
        dy = (V - cy) * 1.15
        lx = dx * ca + dy * sa
        ly = -dx * sa + dy * ca
        d = (lx / rx) ** 2 + (ly / ry) ** 2
        m = np.clip(1.0 - d, 0.0, 1.0)
        val = np.clip(0.25 + 0.75 * m, 0.0, 1.0) * (0.84 + 0.2 * rng.random())
        take = val > shade
        shade = np.where(take, val, shade)
        mask = np.maximum(mask, np.where(take, m, 0.0))
        vline = np.clip(1.0 - np.abs(ly) / (ry * 0.22), 0.0, 1.0) * np.clip(1.0 - (np.abs(lx) / (rx * 0.95)) ** 3, 0.0, 1.0)
        vein = np.maximum(vein, np.where(take, vline, 0.0))
    shade = _clamp01(0.22 + 0.48 * shade + 0.22 * n1 + 0.16 * n2 + 0.14 * mask)
    col = _ramp(shade, [(0.0, (0.14, 0.28, 0.08)), (0.26, (0.26, 0.52, 0.14)),
                        (0.56, (0.48, 0.76, 0.24)), (0.82, (0.72, 0.92, 0.38)), (1.0, (0.96, 1.0, 0.64))])
    col = _mix(col, (0.86, 0.98, 0.62), vein * 0.30)
    gap = _clamp01((0.24 - shade) / 0.24)
    col = _mix(col, (0.12, 0.24, 0.08), gap * 0.5)
    fleck = _clamp01((pfbm(seed + 15, w, h, 16, 16, 1) - 0.72) / 0.12)
    col = _mix(col, (0.92, 1.0, 0.68), fleck * 0.25)
    height = _clamp01(0.42 + 0.34 * mask + 0.20 * shade + 0.10 * n2 - 0.14 * gap)
    return _clamp01(col), height


def _cell_iron(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    scr = 0.5 + 0.5 * np.sin(TAU * (11.0 * U + 4.0 * V) + 1.2 * hammer)
    scrm = _clamp01((scr - 0.90) / 0.10) * _clamp01((pfbm(seed + 11, w, h, 3, 3, 2) - 0.5) / 0.2)
    shade = _clamp01(0.34 + 0.32 * hammer + 0.22 * n1 + 0.14 * n2 + 0.12 * scrm)
    col = _ramp(shade, [(0.0, (0.20, 0.22, 0.27)), (0.30, (0.38, 0.42, 0.50)),
                        (0.60, (0.58, 0.64, 0.72)), (0.84, (0.80, 0.86, 0.94)), (1.0, (0.96, 0.98, 1.0))])
    ru = (U * 3.0 + 0.5) % 1.0
    rv = (V * 3.0 + 0.5) % 1.0
    rd = np.sqrt((ru - 0.5) ** 2 + (rv - 0.5) ** 2)
    rivet = _clamp01((0.17 - rd) / 0.17)
    col = _mix(col, (0.86, 0.90, 0.98), rivet * 0.55)
    col = _mix(col, (0.24, 0.27, 0.34), _clamp01((rd - 0.10) / 0.05) * 0.30)
    rust = _clamp01((pfbm(seed + 17, w, h, 5, 5, 2) - 0.66) / 0.18) * _clamp01((pfbm(seed + 19, w, h, 12, 12, 1) - 0.55) / 0.2)
    col = _mix(col, (0.58, 0.34, 0.16), rust * 0.34)
    col = _mix(col, (0.92, 0.95, 1.0), scrm * 0.35)
    height = _clamp01(0.44 + 0.22 * hammer + 0.16 * n1 + 0.10 * n2 + 0.26 * rivet - 0.10 * rust - 0.08 * scrm)
    return _clamp01(col), height


def _cell_gold(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    shade = _clamp01(0.34 + 0.34 * hammer + 0.22 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.48, 0.26, 0.05)), (0.30, (0.76, 0.48, 0.10)),
                        (0.60, (0.96, 0.74, 0.26)), (0.84, (1.0, 0.90, 0.48)), (1.0, (1.0, 0.99, 0.76))])
    s1 = 0.5 + 0.5 * np.sin(TAU * (2.2 * U + 1.8 * V) + 0.9 * n1 + 0.4 * n2)
    s2 = 0.5 + 0.5 * np.sin(TAU * (3.4 * U - 2.6 * V) + 1.4 * n1 + 0.7 * hammer)
    scroll = np.maximum(s1, s2)
    col = _mix(col, (1.0, 0.96, 0.66), _clamp01((scroll - 0.82) / 0.18) * 0.30)
    col = _mix(col, (0.52, 0.30, 0.06), _clamp01((0.30 - scroll) / 0.30) * 0.20)
    fleck = _clamp01((pfbm(seed + 15, w, h, 18, 18, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.99, 0.80), fleck * 0.26)
    height = _clamp01(0.44 + 0.26 * hammer + 0.18 * n1 + 0.10 * scroll + 0.08 * hammer)
    return _clamp01(col), height


def _cell_cloth(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 20, 20, 2)
    warp = 0.5 + 0.5 * np.sin(TAU * (16.0 * U + 1.2 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (16.0 * V + 0.9 * n1))
    weave = np.maximum(warp, weft)
    thread = 0.5 + 0.5 * np.sin(TAU * (24.0 * U + 2.0 * n1)) * np.sin(TAU * (24.0 * V + 2.2 * n2))
    shade = _clamp01(0.38 + 0.26 * weave + 0.16 * n1 + 0.10 * n2 + 0.10 * thread)
    col = _ramp(shade, [(0.0, (0.44, 0.37, 0.26)), (0.35, (0.68, 0.60, 0.44)),
                        (0.68, (0.88, 0.80, 0.62)), (1.0, (1.0, 0.95, 0.80))])
    stain = _clamp01((pfbm(seed + 13, w, h, 4, 4, 2) - 0.58) / 0.18)
    col = _mix(col, (0.72, 0.64, 0.48), stain * 0.30)
    col = _mix(col, (0.40, 0.33, 0.22), _clamp01((0.42 - weave) / 0.30) * 0.28)
    fleck = _clamp01((pfbm(seed + 17, w, h, 18, 18, 1) - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.98, 0.90), fleck * 0.20)
    height = _clamp01(0.50 + 0.24 * weave + 0.16 * n1 + 0.10 * n2 + 0.10 * thread)
    return _clamp01(col), height


def _cell_thatch(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    strands = pfbm(seed + 5, w, h, 32, 2, 2)
    strands2 = pfbm(seed + 9, w, h, 48, 3, 2)
    bind = pfbm(seed + 13, w, h, 3, 2, 2)
    line = 0.5 + 0.5 * np.sin(TAU * (U * 6.0 + 0.9 * strands + 0.5 * strands2))
    shade = _clamp01(0.30 + 0.24 * strands + 0.20 * strands2 + 0.18 * n1 + 0.14 * line + 0.08 * bind)
    col = _ramp(shade, [(0.0, (0.34, 0.22, 0.06)), (0.26, (0.60, 0.42, 0.12)),
                        (0.52, (0.84, 0.66, 0.26)), (0.76, (0.96, 0.82, 0.44)), (1.0, (1.0, 0.94, 0.64))])
    fr = (V * 4.0) % 1.0
    band = _clamp01((0.10 - fr) / 0.10)
    col = _mix(col, (0.48, 0.34, 0.12), band * 0.40)
    lip = _clamp01((fr - 0.80) / 0.18)
    col = _mix(col, (1.0, 0.93, 0.64), lip * 0.32)
    fleck = _clamp01((pfbm(seed + 17, w, h, 22, 4, 1) - 0.68) / 0.12)
    col = _mix(col, (0.72, 0.56, 0.24), fleck * 0.24)
    straw_dark = _clamp01((strands - 0.62) / 0.2)
    col = _mix(col, (0.34, 0.24, 0.08), straw_dark * 0.30)
    height = _clamp01(0.50 + 0.20 * strands + 0.14 * strands2 + 0.16 * line + 0.20 * lip
                      - 0.32 * band + 0.10 * strands2)
    return _clamp01(col), height


def _cell_paint(seed):
    """Light painterly base: vertex tints supply the hue (embers, runes, wax)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    brush = pfbm(seed + 9, w, h, 20, 3, 2)
    brush2 = pfbm(seed + 13, w, h, 28, 4, 2)
    stroke = 0.5 + 0.5 * np.sin(TAU * (3.0 * U + 2.0 * V) + 1.5 * n1 + 0.6 * brush)
    shade = _clamp01(0.62 + 0.18 * n1 + 0.12 * n2 + 0.14 * stroke + 0.10 * brush2)
    col = _ramp(shade, [(0.0, (0.78, 0.76, 0.72)), (0.35, (0.90, 0.88, 0.84)),
                        (0.68, (0.98, 0.96, 0.92)), (1.0, (1.0, 0.99, 0.96))])
    fleck = _clamp01((pfbm(seed + 17, w, h, 18, 18, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.99, 0.96), fleck * 0.35)
    height = _clamp01(0.48 + 0.20 * stroke + 0.18 * n1 + 0.12 * n2 + 0.10 * brush2)
    return _clamp01(col), height


def _cell_water(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    ripple = 0.5 + 0.5 * np.sin(TAU * (2.4 * U + 1.8 * V) + 1.2 * n1 + 0.7 * n2)
    ripple2 = 0.5 + 0.5 * np.sin(TAU * (3.6 * U - 2.2 * V) + 1.6 * n2 + 0.4 * n1)
    shade = _clamp01(0.28 + 0.24 * ripple + 0.18 * ripple2 + 0.22 * n1 + 0.12 * n2)
    col = _ramp(shade, [(0.0, (0.10, 0.48, 0.64)), (0.30, (0.22, 0.66, 0.82)),
                        (0.60, (0.42, 0.84, 0.94)), (0.84, (0.70, 0.96, 1.0)), (1.0, (0.97, 1.0, 1.0))])
    spark = _clamp01((pfbm(seed + 13, w, h, 16, 16, 1) - 0.72) / 0.10)
    col = _mix(col, (1.0, 1.0, 1.0), spark * 0.55)
    caustic = _clamp01((np.sin(TAU * (5.0 * U + 3.0 * V) + 1.3 * n1) * np.sin(TAU * (4.0 * U - 2.0 * V) + 1.1 * n2) - 0.35) / 0.5)
    col = _mix(col, (0.86, 1.0, 1.0), caustic * 0.25)
    height = _clamp01(0.44 + 0.26 * ripple + 0.14 * ripple2 + 0.16 * n1)
    return _clamp01(col), height


def _cell_leather(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    grain = pfbm(seed + 9, w, h, 26, 26, 2)
    wrinkle = 0.5 + 0.5 * np.sin(TAU * (2.4 * U + 1.6 * V) + 1.2 * n1 + 0.8 * n2)
    shade = _clamp01(0.32 + 0.30 * n1 + 0.22 * n2 + 0.18 * grain + 0.12 * wrinkle)
    col = _ramp(shade, [(0.0, (0.30, 0.16, 0.05)), (0.28, (0.56, 0.36, 0.14)),
                        (0.56, (0.80, 0.60, 0.30)), (0.82, (0.96, 0.80, 0.52)), (1.0, (1.0, 0.94, 0.74))])
    crease = _clamp01((wrinkle - 0.78) / 0.22)
    col = _mix(col, (0.28, 0.16, 0.06), crease * 0.40)
    fleck = _clamp01((pfbm(seed + 15, w, h, 16, 16, 1) - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.92, 0.72), fleck * 0.25)
    height = _clamp01(0.50 + 0.26 * n1 + 0.18 * n2 + 0.14 * grain + 0.12 * wrinkle)
    return _clamp01(col), height


def _cell_crystal(seed):
    """Pale faceted crystal surface (near white so instance tints read strongly)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 9, 9, 2)
    a = np.sin(TAU * (2.0 * U + 1.3 * V) + 0.8 * n1)
    b = np.sin(TAU * (2.6 * U - 1.7 * V) + 1.3 * n2)
    facet = np.abs(np.sin(TAU * (U * 1.5 + V * 2.0) + 0.5 * n1))
    facet_edge = _clamp01((0.14 - facet) / 0.14)
    shade = _clamp01(0.62 + 0.14 * a + 0.12 * b + 0.16 * n1 + 0.10 * n2
                     + 0.10 * np.abs(np.sin(TAU * (U * 3.0 - V * 2.0))))
    col = _ramp(shade, [(0.0, (0.68, 0.72, 0.84)), (0.30, (0.82, 0.86, 0.94)),
                        (0.60, (0.93, 0.95, 1.0)), (0.84, (1.0, 1.0, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    prism = _clamp01((pfbm(seed + 13, w, h, 10, 10, 2) - 0.56) / 0.2)
    col = _mix(col, (0.86, 0.94, 1.0), prism * 0.28)
    col = _mix(col, (1.0, 0.98, 0.90), _clamp01((pfbm(seed + 15, w, h, 18, 18, 1) - 0.68) / 0.12) * 0.20)
    col = _mix(col, (0.56, 0.62, 0.80), facet_edge * 0.42)
    height = _clamp01(0.46 + 0.20 * a + 0.16 * b + 0.16 * n1 + 0.10 * facet_edge)
    return _clamp01(col), height


def build_atlas():
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    tiles = {
        'wood':       (_cell_wood(301, 'wood'), 18.0),
        'wood_dark':  (_cell_wood(311, 'dark'), 18.0),
        'wood_pale':  (_cell_wood(321, 'pale'), 16.0),
        'stone':      (_cell_stone(331), 20.0),
        'stone_pale': (_cell_stone(341, pale=True), 19.0),
        'stone_dark': (_cell_rock(351), 24.0),
        'moss':       (_cell_moss(361), 18.0),
        'foliage':    (_cell_foliage(371), 16.0),
        'iron':       (_cell_iron(381), 18.0),
        'gold':       (_cell_gold(391), 16.0),
        'cloth':      (_cell_cloth(401), 13.0),
        'thatch':     (_cell_thatch(411), 19.0),
        'paint':      (_cell_paint(421), 7.0),
        'water':      (_cell_water(431), 12.0),
        'leather':    (_cell_leather(441), 14.0),
        'crystal':    (_cell_crystal(451), 18.0),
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
    path = os.path.join(ASSET_DIR, 'props_atlas.png')
    npath = os.path.join(ASSET_DIR, 'props_normal.png')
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
WOOD_TINT = (0.98, 0.93, 0.85)
WOOD_DARK_TINT = (0.84, 0.75, 0.64)
WOOD_PALE_TINT = (1.0, 0.96, 0.88)
STONE_TINT = (0.98, 0.96, 0.91)
STONE_PALE_TINT = (1.0, 0.99, 0.95)
STONE_DARK_TINT = (0.90, 0.88, 0.83)
STONE_COOL_TINT = (0.96, 0.96, 1.0)
STONE_COOL_PALE_TINT = (1.0, 0.99, 1.03)
MOSS_TINT = (0.96, 0.98, 0.93)
FOLIAGE_TINT = (0.94, 0.98, 0.90)
IRON_TINT = (0.93, 0.94, 0.98)
IRON_DARK_TINT = (0.72, 0.74, 0.80)
GOLD_TINT = (1.0, 0.98, 0.90)
GOLD_BRIGHT_TINT = (1.0, 1.0, 0.96)
CLOTH_TINT = (0.99, 0.96, 0.90)
THATCH_TINT = (1.0, 0.96, 0.86)
PAINT_TINT = (1.0, 1.0, 1.0)
WATER_TINT = (0.95, 1.0, 1.0)
LEATHER_TINT = (0.99, 0.95, 0.88)
CRYSTAL_TINT = (0.98, 0.98, 1.0)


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
    """Rounded block with beveled edges, optional wobble and top/bottom tint."""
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


def rbox1(mb, cx, cy, cz, sx, sy, sz, cell, col, opts=None):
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


# ---- organic rock / foliage dressing ------------------------------------
def rock_blob(mb, cx, cy, cz, rx, ry, rz, col, seed=0, cell='stone', opts=None):
    opts = opts or {}
    sides = int(opts.get('sides', 9))
    rings = int(opts.get('rings', 5))
    flat = opts.get('flat', None)
    ry = ry if ry else rx
    rz = rz if rz else rx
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
            ball(mb, px + (hsh(seed + i * 3 + s, 4) - 0.5) * 4.0, py,
                 pz + (hsh(seed + i * 7 + s, 5) - 0.5) * 4.0,
                 rr * 1.25, rr * 0.7, rr, 'foliage', mul_col(col, 0.82 + 0.24 * hsh(seed + i + s, 6)),
                 {'sides': 6, 'rings': 3})


def moss_patch(mb, cx, cy, cz, rx, rz, col=(0.74, 0.9, 0.52), seed=0, n=4):
    for i in range(n):
        ox = (hsh(seed + i * 3, 1) - 0.5) * rx * 0.9
        oz = (hsh(seed + i * 3, 2) - 0.5) * rz * 0.9
        rr = rx * (0.28 + 0.22 * hsh(seed + i * 3, 3))
        ball(mb, cx + ox, cy + rr * 0.3, cz + oz, rr * 1.5, rr * 0.72, rr * 1.3, 'moss',
             mul_col(col, 0.86 + 0.2 * hsh(seed + i, 7)), {'sides': 6, 'rings': 3})


def crystal(mb, cx, cy, cz, r, h, col, seed=0, tilt=(0.0, 0.0), sides=6, cell='crystal',
            base_factor=0.42, tip_factor=0.0, opts=None):
    """Tapered faceted crystal prism standing at (cx, cy, cz), leaning by tilt
    (rx, rz) radians.  `col` tints the pale crystal cell (use near-white for
    instance-tinted clusters, saturated for embedded cave crystals)."""
    opts = opts or {}
    rings = opts.get('rings', [(0.0, base_factor, 0.72), (0.16, 0.86, 0.90),
                               (0.48, 1.0, 1.0), (0.80, 0.80, 1.06), (1.0, tip_factor, 1.16)])
    segs = max(3, int(opts.get('sides', sides)))
    twist = opts.get('twist', 0.0)
    rx, rz = tilt
    R = rot_matrix(rx, 0.0, rz)
    up = np.array([0.0, 1.0, 0.0])
    base = len(mb.pos)
    n = len(rings)
    for ri, (t, rr, cf) in enumerate(rings):
        for si in range(segs):
            ang = TAU * si / segs + twist
            v = np.array([math.cos(ang) * rr * r, t * h, math.sin(ang) * rr * r])
            q = R @ v
            if seed:
                q = _disp(q, seed + ri * 13 + si, 0.015 * r)
            mb.vert(cx + q[0], cy + q[1], cz + q[2],
                    cell_uv(cell, si / segs, t), mul_col(col, cf))
    for ri in range(n - 1):
        for si in range(segs):
            a = base + ri * segs + si
            b = base + ri * segs + (si + 1) % segs
            c = base + (ri + 1) * segs + (si + 1) % segs
            d = base + (ri + 1) * segs + si
            mb.tri(a, d, c)
            mb.tri(a, c, b)


def log(mb, p0, p1, r0, r1, col, cell='wood_dark', seed=0, sides=8, rings=3, caps=True):
    """Rounded timber log with grain; optional pale cut-wood ends."""
    pole(mb, p0, p1, r0, r1, cell, col, {'sides': sides, 'rings': rings, 'caps': caps,
                                         'bulge': 0.035 * max(r0, r1), 'seed': seed})
    if caps:
        d = np.array(p1, dtype=np.float64) - np.array(p0, dtype=np.float64)
        L = float(np.linalg.norm(d))
        if L > 1e-6:
            ax = d / L
            for t, rr, colf in ((0.0, r0, 0.9), (1.0, r1, 0.9)):
                c = np.array(p0, dtype=np.float64) + d * t
                if t == 0.0:
                    nrm = -ax
                else:
                    nrm = ax
                disc(mb, c[0] + nrm[0] * 0.35, c[1] + nrm[1] * 0.35, c[2] + nrm[2] * 0.35,
                     rr * 0.82, 'wood_pale', mul_col(WOOD_PALE_TINT, colf), sides=8, normal=nrm)

def studs(mb, pts, r=2.0, cell='iron', col=IRON_TINT, seed=0):
    for i, (x, y, z) in enumerate(pts):
        ball(mb, x, y, z, r, r * 0.72, r, cell, mul_col(col, 0.9 + 0.14 * hsh(seed + i, 3)),
             {'sides': 6, 'rings': 3})


def studs_ring(mb, cx, cy, cz, R, count, r=1.8, cell='iron', col=IRON_TINT, seed=0, axis_y=True):
    for i in range(count):
        a = TAU * i / count + seed * 0.13
        ball(mb, cx + R * math.cos(a), cy, cz + R * math.sin(a), r, r * 0.75, r, cell,
             mul_col(col, 0.88 + 0.2 * hsh(seed + i, 5)), {'sides': 5, 'rings': 3})


def rrect_frame(mb, cx, cy, cz, sx, sz, thick, sy, cell, col, opts=None):
    """Four beams forming a rectangular rim at (cx, cy, cz)."""
    o = dict(opts or {})
    o.setdefault('round', 0.2)
    o.setdefault('seg', 1)
    rbox(mb, cx, cy, cz + sz * 0.5 - thick * 0.5, sx, sy, thick, cell, col, o)
    rbox(mb, cx, cy, cz - sz * 0.5 + thick * 0.5, sx, sy, thick, cell, col, o)
    rbox(mb, cx - sx * 0.5 + thick * 0.5, cy, cz, thick, sy, sz - thick * 2, cell, col, o)
    rbox(mb, cx + sx * 0.5 - thick * 0.5, cy, cz, thick, sy, sz - thick * 2, cell, col, o)


def rnd_rune_glyph(mb, cx, cy, cz, w, h, col, seed, depth=2.2, cell='paint'):
    """A small carved painted rune made of a few rounded bars."""
    parts = [
        (0, h * 0.5, w, h * 0.14),
        (0, -h * 0.5, w, h * 0.14),
        (-w * 0.5 + w * 0.07, 0, w * 0.14, h * 0.72),
        (w * 0.5 - w * 0.07, 0, w * 0.14, h * 0.72),
    ]
    if hsh(seed, 3) > 0.5:
        parts.append((0, 0, w * 0.86, h * 0.14))
    else:
        parts.append((0, h * 0.16, w * 0.66, h * 0.14))
        parts.append((0, -h * 0.16, w * 0.66, h * 0.14))
    for i, (ox, oy, pw, ph) in enumerate(parts):
        rbox(mb, cx + ox, cy + oy, cz, pw, ph, depth, cell, mul_col(col, 0.9 + 0.12 * hsh(seed + i, 7)),
             {'round': 0.28, 'seg': 1})


# =====================================================================
#  OUTDOOR / TOWN PROPS
# =====================================================================
def build_wood_fence():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.95)
    dark = WOOD_DARK_TINT
    for side in (-1, 1):
        px = side * 37
        log(mb, (px, 0.0, 0), (px, 80.0, 0), 7.8, 5.8, wood, 'wood_dark', seed=3 + side, sides=7, rings=6)
        ball(mb, px, 82.6, 0, 7.3, 5.2, 7.3, 'wood', mul_col(WOOD_TINT, 1.02), {'sides': 8, 'rings': 4})
        ring(mb, px, 71.0, 0, 6.1, 1.4, (0, 1, 0), 'wood_dark', dark, {'segs': 10, 'tubes': 5})
        ring(mb, px, 60.0, 0, 6.9, 1.5, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 10, 'tubes': 5})
        ring(mb, px, 36.0, 0, 7.1, 1.5, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 10, 'tubes': 5})
        # carved grain collar
        ring(mb, px, 16.0, 0, 7.1, 1.8, (0, 1, 0), 'wood_dark', dark, {'segs': 10, 'tubes': 5})
        # mossy base collar
        moss_patch(mb, px, 4.2, 0, 9.2, 9.2, (0.80, 0.94, 0.60), 7 + side, n=4)
        rock_blob(mb, px + side * 4.5, 4.6, 10, 6.2, 4.8, 5.6, STONE_TINT, 9 + side, 'stone', {'sides': 7, 'rings': 4})
        rock_blob(mb, px - side * 3.0, 3.4, -10, 4.6, 3.6, 4.4, STONE_TINT, 12 + side, 'stone', {'sides': 6, 'rings': 4})
        tuft(mb, px - side * 4.0, 6.0, -5, 11.0, (0.84, 1.0, 0.72), 11 + side, 5)
    # rails
    for ry, col, sd in ((60, mul_col(WOOD_TINT, 0.96), 15), (36, mul_col(WOOD_TINT, 0.9), 16)):
        pole(mb, (-45, ry, 3), (45, ry, 3), 4.6, 4.2, 'wood', col, {'sides': 8, 'rings': 5, 'bulge': 0.5, 'seed': sd})
        for side in (-1, 1):
            ball(mb, side * 45.5, ry, 3, 4.8, 4.4, 4.8, 'wood_dark', dark, {'sides': 6, 'rings': 3})
            ball(mb, side * 40, ry + 0.6, 6.4, 3.4, 3.4, 2.8, 'wood', mul_col(WOOD_TINT, 1.04), {'sides': 6, 'rings': 3})
    # carved notch marks on the rails
    for rx in (-20, 0, 20):
        rbox(mb, rx, 60, 4.8, 3.0, 1.6, 1.6, 'wood_dark', dark, {'round': 0.3, 'seg': 1})
    # hanging ivy / moss strands
    ivy_patch(mb, [(-34, 54, 4.8), (-30, 42, 5.4), (-25, 35, 4.8)], (0.66, 0.86, 0.48), 31, r=3.3)
    ivy_patch(mb, [(27, 48, 4.8), (32, 40, 5.2), (38, 35, 4.8)], (0.70, 0.88, 0.5), 33, r=3.1)
    moss_patch(mb, 2, 2.6, -7, 10, 7, (0.78, 0.92, 0.56), 35, n=3)
    tuft(mb, 9, 4.0, 11, 8.5, (0.86, 1.0, 0.74), 37, 4)
    flower(mb, -13, 4.0, 13, 9.0, (1.0, 0.92, 0.66), 39)
    return mb


def build_signpost():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.94)
    dark = WOOD_DARK_TINT
    # stone footing
    rbox(mb, 0, 6, 0, 42, 12, 42, 'stone', STONE_TINT, {'round': 0.3, 'seg': 2, 'noise': 1.2, 'seed': 1,
        'col_top': STONE_PALE_TINT, 'col_bot': mul_col(STONE_TINT, 0.8)})
    rbox(mb, 0, 14, 0, 34, 8, 34, 'stone', STONE_PALE_TINT, {'round': 0.3, 'seg': 2, 'noise': 0.8, 'seed': 2})
    # post
    pole(mb, (0, 17, 0), (0, 170, 0), 8.6, 6.4, 'wood', wood, {'sides': 8, 'rings': 8, 'bulge': 0.5, 'seed': 3,
        'col_a': mul_col(WOOD_TINT, 0.86), 'col_b': mul_col(WOOD_TINT, 1.0)})
    ball(mb, 0, 172.2, 0, 7.4, 5.6, 7.4, 'wood', mul_col(WOOD_TINT, 1.02), {'sides': 8, 'rings': 4})
    ring(mb, 0, 166.0, 0, 6.6, 1.5, (0, 1, 0), 'wood_dark', dark, {'segs': 10, 'tubes': 5})
    # iron finial spike and golden finial orb
    pole(mb, (0, 176, 0), (0, 184, 0), 2.4, 2.0, 'iron', mul_col(IRON_DARK_TINT, 0.85), {'sides': 6, 'rings': 2})
    ball(mb, 0, 186.4, 0, 6.8, 7.0, 6.8, 'gold', GOLD_BRIGHT_TINT, {'sides': 10, 'rings': 6})
    ring(mb, 0, 182.4, 0, 4.4, 1.3, (0, 1, 0), 'gold', GOLD_TINT, {'segs': 10, 'tubes': 4})
    # coiled rope around the post
    for i in range(3):
        ry = 79.6 + i * 3.5
        ring(mb, 0, ry, 0, 10.4, 2.7, (0, 1, 0), 'cloth', mul_col(CLOTH_TINT, 0.86 + 0.06 * i),
             {'segs': 14, 'tubes': 6})
    ring(mb, 0, 76.6, 0, 9.2, 1.5, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 12, 'tubes': 4})
    ring(mb, 0, 90.6, 0, 8.8, 1.5, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 12, 'tubes': 4})
    # hanging rope end
    pole(mb, (8.6, 84, 4.6), (12.0, 62, 7.4), 1.7, 1.2, 'cloth', CLOTH_TINT, {'sides': 5, 'rings': 4})
    ball(mb, 12.0, 61.2, 7.4, 2.0, 2.4, 2.0, 'cloth', mul_col(CLOTH_TINT, 0.8), {'sides': 5, 'rings': 3})
    # upper arrow board pointing left
    rbox(mb, -38, 140, 9, 88, 24, 8.6, 'wood', mul_col(WOOD_TINT, 1.02), {'round': 0.3, 'seg': 2, 'noise': 0.7,
        'seed': 21, 'col_top': mul_col(WOOD_TINT, 1.08), 'col_bot': mul_col(WOOD_TINT, 0.88)})
    pole(mb, (-84, 140, 9), (-102, 140, 9), 11.6, 1.3, 'wood', mul_col(WOOD_TINT, 1.0), {'sides': 6, 'rings': 3})
    rbox(mb, -39, 153, 9, 96, 4.2, 9.8, 'wood_dark', dark, {'round': 0.25, 'seg': 1, 'seed': 23})
    rbox(mb, -39, 127, 9, 96, 4.2, 9.8, 'wood_dark', dark, {'round': 0.25, 'seg': 1, 'seed': 24})
    for i, (gx, gy, gw) in enumerate(((-44, 146, 52), (-48, 136, 40), (-55, 131, 26))):
        rbox(mb, gx, gy, 13.6, gw, 3.8, 2.2, 'paint', (0.44, 0.34, 0.22), {'round': 0.3, 'seg': 1, 'seed': 25 + i})
    # lower arrow board pointing right
    rbox(mb, 41, 104, 9, 84, 22, 8.6, 'wood', mul_col(WOOD_TINT, 0.98), {'round': 0.3, 'seg': 2, 'noise': 0.7,
        'seed': 31, 'col_top': mul_col(WOOD_TINT, 1.06), 'col_bot': mul_col(WOOD_TINT, 0.86)})
    pole(mb, (86, 104, 9), (103, 104, 9), 10.8, 1.3, 'wood', mul_col(WOOD_TINT, 0.96), {'sides': 6, 'rings': 3})
    rbox(mb, 42, 116, 9, 94, 4.2, 9.8, 'wood_dark', dark, {'round': 0.25, 'seg': 1, 'seed': 33})
    rbox(mb, 42, 92, 9, 94, 4.2, 9.8, 'wood_dark', dark, {'round': 0.25, 'seg': 1, 'seed': 34})
    for i, (gx, gy, gw) in enumerate(((46, 108, 48), (42, 99, 36), (36, 94, 24))):
        rbox(mb, gx, gy, 13.6, gw, 3.8, 2.2, 'paint', (0.44, 0.34, 0.22), {'round': 0.3, 'seg': 1, 'seed': 35 + i})
    # iron mounting plates with rivets
    for i, (py, pz) in enumerate(((140, 14.2), (104, 14.2))):
        rbox(mb, 0, py, pz, 26, 10, 4.6, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'round': 0.22, 'seg': 1, 'seed': 41 + i})
        for j in range(4):
            rx = -8 if j < 2 else 8
            ry2 = py + (3 if j % 2 == 0 else -3)
            ball(mb, rx, ry2, pz + 2.6, 2.2, 1.6, 2.2, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    # mossy footing and gravel
    moss_patch(mb, -15, 13.5, 15, 11, 8, (0.80, 0.94, 0.6), 51, n=4)
    rock_blob(mb, 20, 8.4, 14, 6.4, 5.6, 6.0, STONE_TINT, 52, 'stone', {'sides': 6, 'rings': 4})
    rock_blob(mb, -19, 6.4, -14, 5.2, 4.4, 5.0, STONE_TINT, 53, 'stone', {'sides': 6, 'rings': 4})
    tuft(mb, 15, 15.5, 10, 12.0, (0.84, 1.0, 0.72), 54, 5)
    tuft(mb, -16, 12.0, 17, 9.0, (0.84, 1.0, 0.72), 55, 4)
    flower(mb, 14, 12, 22, 9.0, (1.0, 0.9, 0.66), 56)
    return mb


def build_hedge():
    mb = MB()
    greens = [(0.68, 0.86, 0.48), (0.76, 0.92, 0.54), (0.62, 0.82, 0.44), (0.82, 0.95, 0.58), (0.72, 0.88, 0.5)]
    tops = [(0.86, 0.98, 0.62), (0.92, 1.0, 0.68), (0.82, 0.96, 0.6)]
    for i in range(7):
        lx = -44 + i * 14.6
        r = 15.5 + ((i * 7) % 5) * 1.5
        y = 22 + ((i * 3) % 4) * 2
        lz = ((i * 5) % 7 - 3) * 2.4
        rock_blob(mb, lx, y, lz, r * 1.06, r * 0.94, r * 0.98, greens[i % len(greens)], 812 + i, 'foliage',
                  {'sides': 10, 'rings': 6})
    for k in range(6):
        lx = -40 + k * 16
        rock_blob(mb, lx, 12, 9 if k % 2 else -9, 11, 9, 10, greens[(k + 2) % len(greens)], 821 + k, 'foliage',
                  {'sides': 8, 'rings': 5})
    # leafy highlights on top
    for i in range(8):
        lx = -40 + i * 11.4
        rock_blob(mb, lx, 34 + (i % 3) * 2, ((i * 3) % 5 - 2) * 3.0, 7.0, 4.4, 6.2,
                  mul_col(tops[i % len(tops)], 0.94 + 0.08 * hsh(910 + i, 3)), 910 + i, 'foliage',
                  {'sides': 7, 'rings': 4})
    # berries and blossoms
    berries = [(-38, 36, 9, (0.96, 0.36, 0.32)), (-22, 39, -6, (0.98, 0.84, 0.34)),
               (-4, 40, 8, (0.96, 0.36, 0.32)), (14, 38, -8, (0.98, 0.84, 0.34)),
               (34, 35, 7, (0.96, 0.36, 0.32)), (-10, 31, 12, (0.98, 0.84, 0.34)),
               (26, 44, 4, (0.98, 0.84, 0.34)), (-32, 26, -13, (0.98, 0.84, 0.34)),
               (8, 29, 13, (0.96, 0.36, 0.32))]
    for k, b in enumerate(berries):
        ball(mb, b[0], b[1], b[2], 3.6, 2.8, 3.6, 'paint', b[3], {'sides': 6, 'rings': 3})
        ball(mb, b[0], b[1] + 1.0, b[2], 1.6, 1.2, 1.6, 'gold', (1.0, 0.95, 0.7), {'sides': 5, 'rings': 3})
    # ivy skirts and tufts along the base
    ivy_patch(mb, [(-46, 16, 8), (-44, 8, 9), (-42, 2, 8)], (0.72, 0.9, 0.5), 951, r=3.2)
    ivy_patch(mb, [(44, 16, -8), (46, 9, -9), (45, 3, -8)], (0.74, 0.9, 0.52), 952, r=3.2)
    for k in range(5):
        tx = -38 + k * 19
        tuft(mb, tx, 2.0, 14 if k % 2 else -14, 7.5, (0.84, 1.0, 0.72), 960 + k, 4)
    flower(mb, -24, 3.0, 16, 9.0, (1.0, 0.9, 0.7), 970)
    flower(mb, 30, 3.0, -16, 8.4, (0.98, 0.86, 0.76), 971)
    return mb


def _wheel(mb, wx, wy, wz, R=17.2, facing=1, rim_col=None, wood_col=None, hub_col=None):
    """A wheel lying in the XY plane at z = wz (rim, wooden tread, hub, spokes)."""
    rim_col = rim_col or mul_col(IRON_DARK_TINT, 0.86)
    wood_col = wood_col or mul_col(WOOD_TINT, 0.9)
    hub_col = hub_col or mul_col(WOOD_TINT, 1.02)
    ring(mb, wx, wy, wz, R, 2.1, (0, 0, 1), 'iron', rim_col, {'segs': 22, 'tubes': 6})
    pole(mb, (wx, wy, wz - 2.4), (wx, wy, wz + 2.4), R - 2.2, R - 2.2, 'wood_dark', mul_col(wood_col, 0.88),
         {'sides': 16, 'rings': 2, 'caps': True})
    # spokes
    for sp in range(4):
        a = sp * math.pi / 4 + 0.4
        ex = wx + math.cos(a) * (R - 2.8)
        ey = wy + math.sin(a) * (R - 2.8)
        pole(mb, (wx, wy, wz + facing * 2.5), (ex, ey, wz + facing * 2.5), 2.2, 1.4, 'wood', hub_col,
             {'sides': 5, 'rings': 2})
    ball(mb, wx, wy, wz + facing * 3.0, 6.0, 6.0, 2.6, 'wood', hub_col, {'sides': 8, 'rings': 4})
    ball(mb, wx, wy, wz + facing * 4.4, 2.6, 2.6, 1.8, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})


def build_abandoned_cart():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.93)
    dark = mul_col(WOOD_DARK_TINT, 0.92)
    tilt = 0.06
    # bed and frame
    rbox(mb, 0, 34, 0, 88, 12, 48, 'wood', wood, {'round': 0.24, 'seg': 2, 'rz': tilt, 'noise': 1.1, 'seed': 1,
        'col_top': mul_col(WOOD_TINT, 1.06), 'col_bot': mul_col(WOOD_TINT, 0.8)})
    rbox(mb, 0, 26.5, 0, 84, 6, 44, 'wood_dark', dark, {'round': 0.28, 'seg': 1, 'rz': tilt, 'seed': 2})
    for sz in (-1, 1):
        rbox(mb, 0, 40, sz * 23, 90, 16, 6.4, 'wood', mul_col(WOOD_TINT, 1.0 if sz > 0 else 0.92),
             {'round': 0.28, 'seg': 2, 'rz': tilt, 'noise': 0.7, 'seed': 3 + sz})
        # plank seams on the rail faces
        for k in range(5):
            rbox(mb, -36 + k * 18, 40, sz * 26.4, 2.4, 13, 1.4, 'wood_dark', dark, {'round': 0.4, 'seg': 1, 'rz': tilt})
    rbox(mb, -44, 40, 0, 8, 44, 46, 'wood', mul_col(WOOD_TINT, 1.0), {'round': 0.32, 'seg': 2, 'rz': tilt, 'seed': 5})
    rbox(mb, 43, 38, 0, 8, 36, 46, 'wood', mul_col(WOOD_TINT, 0.94), {'round': 0.32, 'seg': 2, 'rz': tilt, 'seed': 6})
    # iron corner brackets with rivets
    for sx in (-1, 1):
        for sz in (-1, 1):
            rbox(mb, sx * 42, 46, sz * 22, 9, 7, 8, 'iron', mul_col(IRON_DARK_TINT, 0.84),
                 {'round': 0.25, 'seg': 1, 'rz': tilt, 'seed': 40 + sx * 2 + sz})
    # axles
    for sx in (-1, 1):
        pole(mb, (sx * 24, 24, -26), (sx * 24, 24, 26), 4.1, 4.1, 'wood_dark', dark, {'sides': 8, 'rings': 3, 'bulge': 0.4})
        ball(mb, sx * 24, 24, 26.4, 4.4, 4.4, 3.4, 'wood', wood, {'sides': 7, 'rings': 4})
        ball(mb, sx * 24, 24, -26.4, 4.4, 4.4, 3.4, 'wood', wood, {'sides': 7, 'rings': 4})
    # two wheels on the left axle
    for sz in (-1, 1):
        _wheel(mb, -26, 17, sz * 27, 17.2, facing=sz)
    # fallen wheel lying beside the cart
    axis = _vnorm((0.35, 0.9, 0.3))
    ring(mb, 60, 10.5, 38, 14.6, 2.1, axis, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 20, 'tubes': 6})
    pole(mb, (60 - axis[0] * 2.0, 10.5 - axis[1] * 2.0, 38 - axis[2] * 2.0),
         (60 + axis[0] * 2.0, 10.5 + axis[1] * 2.0, 38 + axis[2] * 2.0), 12.8, 12.8, 'wood_dark',
         mul_col(WOOD_TINT, 0.84), {'sides': 14, 'rings': 2})
    ball(mb, 60 + axis[0] * 3.4, 10.5 + axis[1] * 3.4, 38 + axis[2] * 3.4, 4.8, 4.8, 4.2, 'wood',
         mul_col(WOOD_TINT, 1.0), {'sides': 7, 'rings': 4})
    # draught shafts resting / broken
    for sz in (-1, 1):
        pole(mb, (28, 31, sz * 10), (104, 22, sz * 18), 3.8, 2.5, 'wood', mul_col(WOOD_TINT, 0.92),
             {'sides': 7, 'rings': 4, 'bulge': 0.3})
        ball(mb, 104.4, 22, sz * 18, 2.9, 2.9, 2.9, 'wood', mul_col(WOOD_TINT, 1.0), {'sides': 6, 'rings': 3})
    pole(mb, (90, 8, -12), (108, 11, 12), 3.4, 2.8, 'wood_dark', dark, {'sides': 6, 'rings': 3})
    ball(mb, 90.4, 8, -12, 3.2, 3.2, 3.2, 'wood', wood, {'sides': 6, 'rings': 3})
    ball(mb, 108.4, 11.4, 12, 2.9, 2.9, 2.9, 'wood', wood, {'sides': 6, 'rings': 3})
    # spilled cargo: crates and hay
    rbox(mb, 16, 12, 44, 30, 24, 28, 'wood', mul_col(WOOD_TINT, 1.02), {'round': 0.3, 'seg': 2, 'rx': 0.15,
        'ry': 0.5, 'rz': 0.1, 'noise': 0.8, 'seed': 31})
    rbox(mb, 30, 9, -44, 24, 18, 22, 'wood', mul_col(WOOD_TINT, 0.9), {'round': 0.3, 'seg': 2, 'rx': 0.2,
        'ry': -0.4, 'rz': 0.1, 'noise': 0.6, 'seed': 32})
    rock_blob(mb, -14, 13, 44, 15, 11, 12, mul_col(THATCH_TINT, 0.98), 33, 'thatch', {'sides': 8, 'rings': 5})
    rock_blob(mb, 8, 8, 57, 10, 8, 10, mul_col(THATCH_TINT, 1.04), 34, 'thatch', {'sides': 7, 'rings': 4})
    for i in range(4):
        bx = 22 + i * 8
        bz = 52 - i * 9
        pole(mb, (bx, 4, bz), (bx + 3, 17 + (i % 2) * 4, bz + 3), 4.0, 1.2, 'thatch',
             mul_col(THATCH_TINT, 0.98), {'sides': 5, 'rings': 2})
    # moss, ivy and grass
    moss_patch(mb, -33, 38.5, 14, 12, 10, (0.80, 0.94, 0.6), 41, n=3)
    moss_patch(mb, 18, 43, -21, 10, 8, (0.80, 0.94, 0.6), 42, n=3)
    ivy_patch(mb, [(-40, 46, 26), (-36, 30, 26.5), (-33, 14, 26)], (0.7, 0.9, 0.5), 44, r=3.2)
    tuft(mb, 44, 5, 30, 10.0, (0.84, 1.0, 0.72), 43, 4)
    tuft(mb, -20, 4, 34, 8.0, (0.84, 1.0, 0.72), 45, 4)
    flower(mb, -4, 5, 52, 8.5, (1.0, 0.9, 0.66), 46)
    return mb


def build_hay_bale():
    mb = MB()
    straw = mul_col(THATCH_TINT, 1.02)
    straw_hi = mul_col(THATCH_TINT, 1.12)
    straw_lo = mul_col(THATCH_TINT, 0.84)
    strap = mul_col(WOOD_TINT, 0.72)
    # straw skirt at ground level
    rbox(mb, 0, 2.8, 0, 56, 5.6, 40, 'thatch', straw_lo, {'round': 0.34, 'seg': 2, 'noise': 1.6, 'seed': 1,
        'col_top': straw, 'col_bot': straw_lo})
    # main rounded bale
    rbox(mb, 0, 15.2, 0, 50, 24, 34, 'thatch', straw, {'round': 0.4, 'seg': 3, 'noise': 2.2, 'seed': 2,
        'col_top': straw_hi, 'col_bot': straw_lo})
    rbox(mb, 0, 27.6, 0, 46, 9, 30, 'thatch', straw_hi, {'round': 0.38, 'seg': 3, 'noise': 1.4, 'seed': 3,
        'col_top': straw_hi, 'col_bot': straw})
    # bulging rounded straw ends
    ball(mb, -26.5, 16, 0, 6.6, 11.2, 12.4, 'thatch', straw, {'sides': 10, 'rings': 6})
    ball(mb, 26.5, 16, 0, 6.6, 11.2, 12.4, 'thatch', straw, {'sides': 10, 'rings': 6})
    # binding straps with buckles
    for sx in (-1, 1):
        rbox(mb, sx * 13, 15.6, 0, 5.4, 27, 36.6, 'wood_dark', strap, {'round': 0.25, 'seg': 1, 'seed': 7 + sx,
            'col_top': mul_col(strap, 1.2), 'col_bot': mul_col(strap, 0.8)})
        rbox(mb, sx * 13, 21, 18.2, 5.2, 7, 2.8, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'round': 0.2, 'seg': 1})
        ball(mb, sx * 13, 21, 19.8, 1.5, 1.5, 1.2, 'gold', GOLD_TINT, {'sides': 5, 'rings': 3})
        ball(mb, sx * 13, 29.2, 7.0, 2.8, 2.6, 2.4, 'wood', strap, {'sides': 5, 'rings': 3})
    rbox(mb, 0, 32.6, 0, 52, 3.2, 36, 'thatch', straw_lo, {'round': 0.3, 'seg': 2, 'noise': 1.2, 'seed': 15})
    # straw tufts poking out
    tufts = [(-20, 33, 8, -23.5, 48, 10.5), (8, 35, -6, 11.5, 50, -8.5), (22, 31, 12, 25.5, 44.5, 14),
             (-6, 11, 20, -4.5, 23, 24.5)]
    for i, t in enumerate(tufts):
        pole(mb, (t[0], t[1], t[2]), (t[3], t[4], t[5]), 4.2, 1.2, 'thatch', straw_hi, {'sides': 5, 'rings': 2})
        ball(mb, t[3], t[4], t[5], 1.5, 1.6, 1.5, 'thatch', straw_hi, {'sides': 5, 'rings': 3})
    for i in range(3):
        bx = -12 + i * 14
        pole(mb, (bx, 31, 4), (bx + 2.2, 38 + i * 1.6, 6), 2.2, 0.9, 'thatch', straw_hi, {'sides': 4, 'rings': 2})
    # second smaller bale perched on top
    rbox(mb, 4, 39, -2, 34, 16, 24, 'thatch', straw_hi, {'round': 0.4, 'seg': 2, 'rx': 0.04, 'ry': 0.3, 'rz': 0.16,
        'noise': 1.4, 'seed': 25, 'col_top': mul_col(straw_hi, 1.06), 'col_bot': straw})
    rbox(mb, 4, 39, -2, 4.8, 17, 25, 'wood_dark', strap, {'round': 0.24, 'seg': 1, 'rx': 0.04, 'ry': 0.3,
        'rz': 0.16, 'seed': 26})
    rock_blob(mb, -8, 49.5, 2, 5.4, 4.4, 5.4, straw, 27, 'thatch', {'sides': 6, 'rings': 4})
    ball(mb, 2, 50, -2, 6.0, 3.2, 5.0, 'thatch', straw_hi, {'sides': 7, 'rings': 4})
    # moss and grass around the base
    moss_patch(mb, -10, 5.6, 12, 13, 11, (0.80, 0.94, 0.6), 31, n=3)
    moss_patch(mb, 21, 4.4, -14, 8, 7, (0.80, 0.94, 0.6), 32, n=2)
    tuft(mb, -27, 2.4, 10, 9.0, (0.84, 1.0, 0.72), 33, 4)
    tuft(mb, 29, 2.4, -8, 7.5, (0.84, 1.0, 0.72), 34, 4)
    flower(mb, -6, 2.4, 17, 8.2, (1.0, 0.9, 0.66), 35)
    flower(mb, 14, 2.4, -17, 7.6, (0.98, 0.9, 0.72), 36)
    return mb


def build_trough():
    mb = MB()
    stone = STONE_TINT
    pale = STONE_PALE_TINT
    dark = mul_col(STONE_TINT, 0.8)
    # trough body
    rbox(mb, 0, 10, 0, 80, 20, 34, 'stone', stone, {'round': 0.3, 'seg': 2, 'noise': 1.3, 'seed': 1,
        'col_top': pale, 'col_bot': dark})
    # rim rails capping the basin
    for sz in (-1, 1):
        rbox(mb, 0, 21.8, sz * 16, 86, 6.6, 7.8, 'stone', pale, {'round': 0.3, 'seg': 2, 'noise': 0.8, 'seed': 3 + sz,
            'col_top': pale, 'col_bot': mul_col(pale, 0.84)})
    # carved end piers with rounded caps
    for sx in (-1, 1):
        rbox(mb, sx * 40, 13, 0, 8.4, 26, 40.4, 'stone', mul_col(stone, 0.94), {'round': 0.3, 'seg': 2, 'noise': 0.9,
            'seed': 5 + sx, 'col_top': pale, 'col_bot': dark})
        ball(mb, sx * 40, 26.2, 0, 4.6, 3.2, 5.6, 'stone', pale, {'sides': 8, 'rings': 4})
        ring(mb, sx * 40, 18.0, 0, 3.6, 1.2, (1, 0, 0), 'stone', pale, {'segs': 10, 'tubes': 4})
        rnd_rune_glyph(mb, sx * 40, 14.5, 0, 6.4, 8.2, (0.36, 0.42, 0.3), 31 + sx, depth=1.4, cell='moss')
    # water held between the rails
    ball(mb, 0, 21.6, 0, 33.6, 3.2, 11.4, 'water', mul_col(WATER_TINT, 1.0), {'sides': 16, 'rings': 6})
    ball(mb, -8, 24.3, 1.2, 12.0, 1.2, 4.6, 'water', mul_col(WATER_TINT, 1.06), {'sides': 10, 'rings': 4})
    ball(mb, 15, 24.2, -2.2, 8.2, 1.0, 3.6, 'water', mul_col(WATER_TINT, 1.06), {'sides': 10, 'rings': 4})
    ball(mb, -23, 23.6, -5.0, 6.4, 0.9, 3.0, 'water', mul_col(WATER_TINT, 1.04), {'sides': 8, 'rings': 4})
    # lily pads / floating leaves
    for i, (lx, lz) in enumerate(((-16, 4.0), (10, -3.6), (22, 4.4), (-26, -1.8))):
        ball(mb, lx, 24.6, lz, 3.2, 0.7, 2.8, 'foliage', mul_col(FOLIAGE_TINT, 0.9), {'sides': 6, 'rings': 3})
    # moss patches on rim and body
    moss_patch(mb, -18, 25.0, 14.6, 11, 4.2, (0.8, 0.94, 0.6), 14, n=3)
    moss_patch(mb, 24, 24.8, -14.6, 8, 3.8, (0.8, 0.94, 0.6), 15, n=2)
    moss_patch(mb, -30, 16.8, 17.6, 9, 3, (0.78, 0.92, 0.56), 16, n=2)
    moss_patch(mb, 34, 11.2, 17.6, 6, 3, (0.78, 0.92, 0.56), 17, n=2)
    # moss caps on the pier tops
    moss_patch(mb, 40, 27.6, 0, 4.2, 4.2, (0.8, 0.94, 0.6), 18, n=2)
    moss_patch(mb, -40, 27.6, 0, 4.0, 4.0, (0.8, 0.94, 0.6), 19, n=2)
    # grass and rubble
    tuft(mb, -32, 21.8, 17.8, 9.0, (0.84, 1.0, 0.72), 20, 4)
    tuft(mb, 36, 21.8, -17.8, 8.0, (0.84, 1.0, 0.72), 21, 4)
    rock_blob(mb, -47, 6.4, 19, 7.4, 6.6, 7.0, STONE_TINT, 22, 'stone', {'sides': 7, 'rings': 4})
    rock_blob(mb, 44, 5.6, -19, 6.2, 5.6, 6.0, STONE_PALE_TINT, 23, 'stone', {'sides': 7, 'rings': 4})
    rock_blob(mb, 44, 8.6, 14, 4.8, 4.2, 4.8, STONE_TINT, 24, 'stone', {'sides': 6, 'rings': 4})
    tuft(mb, -50, 10.0, 19, 7.5, (0.84, 1.0, 0.72), 25, 4)
    tuft(mb, 48, 10.0, -19, 9.0, (0.84, 1.0, 0.72), 26, 4)
    tuft(mb, -41, 9.0, -17, 8.0, (0.84, 1.0, 0.72), 27, 4)
    flower(mb, -44, 9.0, 22, 8.6, (1.0, 0.9, 0.66), 28)
    flower(mb, 48, 9.0, -23, 8.2, (0.98, 0.9, 0.72), 29)
    return mb


def build_fishing_dock():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.94)
    dark = mul_col(WOOD_DARK_TINT, 0.9)
    pale = mul_col(WOOD_TINT, 1.06)
    plank_cols = [(0.96, 0.86, 0.68), (0.88, 0.76, 0.6), (1.0, 0.9, 0.72), (0.82, 0.7, 0.55),
                  (0.92, 0.8, 0.62), (0.98, 0.88, 0.7)]
    deckX0, deckX1 = -150.0, -2.0
    deckLen = deckX1 - deckX0
    halfW = 24.0
    # stringers under the deck
    for i, sz in enumerate((-18, 0, 18)):
        pole(mb, (deckX0 - 3, -2.0, sz), (deckX1 + 3, -2.0, sz), 4.8, 4.8, 'wood_dark', dark,
             {'sides': 7, 'rings': 4, 'bulge': 0.3})
        for ex in (deckX0 - 3, deckX1 + 3):
            ball(mb, ex, -2.0, sz, 4.9, 4.9, 4.9, 'wood', mul_col(wood, 0.9), {'sides': 6, 'rings': 3})
    # cross joists
    for i in range(6):
        jx = deckX0 + 12 + i * 24
        pole(mb, (jx, -2.4, -25), (jx, -2.4, 25), 3.8, 3.8, 'wood_dark', dark, {'sides': 6, 'rings': 2})
        for ez in (-25, 25):
            ball(mb, jx, -2.4, ez, 4.0, 4.0, 4.0, 'wood', mul_col(wood, 0.92), {'sides': 6, 'rings': 3})
    # deck planks
    nRows = 14
    rowW = deckLen / nRows
    for i in range(nRows):
        cx = deckX0 + i * rowW + rowW / 2
        col = plank_cols[(i * 5 + 3) % len(plank_cols)]
        rbox(mb, cx, 3.75, 0, rowW - 1.2, 4.5, halfW * 2, 'wood', col, {'round': 0.3, 'seg': 2, 'noise': 0.6,
            'seed': 10 + i, 'col_top': mul_col(col, 1.12), 'col_bot': mul_col(col, 0.8)})
        if i % 3 == 1:
            rbox(mb, cx - 0.5, 6.4, 14 if i % 2 else -14, 5.8, 1.2, 5.8, 'iron', mul_col(IRON_DARK_TINT, 0.9),
                 {'round': 0.3, 'seg': 1, 'seed': 20 + i})
    # curb logs along the edges
    for sz in (-1, 1):
        ez = sz * halfW
        pole(mb, (deckX0, 4.5, ez), (deckX1, 4.5, ez), 4.3, 4.3, 'wood', wood, {'sides': 7, 'rings': 4, 'bulge': 0.4})
        for ex in (deckX0, deckX1):
            ball(mb, ex, 4.5, ez, 4.4, 4.4, 4.4, 'wood', pale, {'sides': 6, 'rings': 3})
    # timber piles driven into the bed, with iron bands and mossy collars
    pileXs = [-142, -110, -78, -46, -16]
    for pi, px in enumerate(pileXs):
        for sz in (-1, 1):
            pz = sz * (halfW - 3)
            pole(mb, (px, -60, pz), (px, 8.2, pz), 7.0, 5.6, 'wood_dark', mul_col(wood, 0.86),
                 {'sides': 8, 'rings': 6, 'bulge': 0.3, 'seed': 40 + pi * 2 + sz})
            ring(mb, px, 4.4, pz, 6.8, 1.9, (0, 1, 0), 'wood', mul_col(wood, 1.04), {'segs': 10, 'tubes': 5})
            ring(mb, px, 6.9, pz, 6.4, 1.7, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 10, 'tubes': 4})
            ball(mb, px, 8.4, pz, 6.6, 3.2, 6.6, 'wood', pale, {'sides': 7, 'rings': 4})
            if pi % 2 == 0:
                moss_patch(mb, px, -7.4, pz, 7.2, 7.2, (0.76, 0.9, 0.56), 70 + pi * 2 + sz, n=3)
                moss_patch(mb, px, 3.6, pz, 6.6, 6.6, (0.8, 0.94, 0.6), 72 + pi * 2 + sz, n=3)
    # rail posts with rounded caps and double rails
    railXs = [-140, -104, -68, -32, -4]
    for ri, px in enumerate(railXs):
        for sz in (-1, 1):
            pz = sz * (halfW - 3)
            pole(mb, (px, 6.5, pz), (px, 32, pz), 4.7, 4.0, 'wood', wood, {'sides': 7, 'rings': 4,
                'seed': 80 + ri * 2 + sz})
            ball(mb, px, 33.4, pz, 4.8, 3.6, 4.8, 'wood', pale, {'sides': 7, 'rings': 4})
            ring(mb, px, 14 + (ri % 2) * 4, pz, 4.3, 1.5, (0, 1, 0), 'cloth', CLOTH_TINT, {'segs': 10, 'tubes': 4})
            moss_patch(mb, px, 20 + (ri % 2) * 4, pz + sz * 2.0, 3.6, 2.6, (0.8, 0.94, 0.6), 95 + ri * 2 + sz, n=2)
    for sz in (-1, 1):
        pz = sz * (halfW - 3)
        for ry, col in ((29.0, pale), (20.0, wood)):
            pole(mb, (-140, ry, pz), (-4, ry, pz), 2.5, 2.5, 'wood', col, {'sides': 6, 'rings': 3})
        # rails lashings
        for lx in (-120, -86, -52, -18):
            rbox(mb, lx, 29.0, pz, 4.0, 4.4, 4.0, 'cloth', CLOTH_TINT, {'round': 0.3, 'seg': 1})
    # dock-head lantern: iron arm, framed glass lantern, warm core
    lx, lz = -146.0, -3.4
    rbox(mb, lx, 8.0, 21.0, 13, 10, 13, 'wood', wood, {'round': 0.3, 'seg': 2, 'seed': 110})
    pole(mb, (lx, 5, 21), (lx, 61.5, 21), 6.0, 4.6, 'wood', wood, {'sides': 8, 'rings': 6, 'bulge': 0.3})
    ball(mb, lx, 61.8, 21, 4.8, 3.6, 4.8, 'wood', pale, {'sides': 7, 'rings': 4})
    pole(mb, (lx, 60.5, 22), (lx, 60.5, lz), 2.6, 2.2, 'iron', mul_col(IRON_DARK_TINT, 0.8), {'sides': 6, 'rings': 2})
    ball(mb, lx, 60.5, 22, 2.7, 2.7, 2.7, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    pole(mb, (lx, 60.5, lz), (lx, 56.2, lz), 1.4, 1.2, 'iron', mul_col(IRON_DARK_TINT, 0.7), {'sides': 5, 'rings': 2})
    rbox(mb, lx, 44.4, lz, 12.8, 2.4, 12.8, 'iron', mul_col(IRON_DARK_TINT, 0.78), {'round': 0.24, 'seg': 1})
    for sx in (-1, 1):
        for sz in (-1, 1):
            pole(mb, (lx + sx * 4.5, 45.2, lz + sz * 4.5), (lx + sx * 4.5, 55.6, lz + sz * 4.5), 1.5, 1.2,
                 'iron', mul_col(IRON_DARK_TINT, 0.78), {'sides': 5, 'rings': 2})
    # glass panes
    for sz in (-1, 1):
        rbox(mb, lx, 50.4, lz + sz * 4.5, 8.6, 9.2, 1.6, 'paint', (0.98, 0.86, 0.58), {'round': 0.3, 'seg': 1,
            'col_top': (1.0, 0.98, 0.8), 'col_bot': (0.9, 0.7, 0.38)})
    for sx in (-1, 1):
        rbox(mb, lx + sx * 4.5, 50.4, lz, 1.6, 9.2, 7.6, 'paint', (0.98, 0.86, 0.58), {'round': 0.3, 'seg': 1})
    ball(mb, lx, 50.4, lz, 4.8, 6.2, 4.8, 'gold', GOLD_BRIGHT_TINT, {'sides': 8, 'rings': 5})
    rbox(mb, lx, 57.4, lz, 15.6, 4.2, 15.6, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.25, 'seg': 1})
    ball(mb, lx, 60.4, lz, 3.2, 3.6, 3.2, 'gold', GOLD_BRIGHT_TINT, {'sides': 7, 'rings': 4})
    # rope coil, banded barrel and water bucket on the deck
    ring(mb, -128, 10.6, 8, 8.2, 2.0, (0, 1, 0), 'cloth', CLOTH_TINT, {'segs': 12, 'tubes': 5})
    ring(mb, -128, 12.8, 8, 5.6, 1.7, (0, 1, 0), 'cloth', mul_col(CLOTH_TINT, 0.84), {'segs': 10, 'tubes': 4})
    pole(mb, (-96, 6.4, -6), (-96, 22.6, -6), 10.4, 11.0, 'wood', mul_col(WOOD_TINT, 0.92), {'sides': 12, 'rings': 4, 'bulge': 1.2})
    ring(mb, -96, 10.6, -6, 10.9, 1.6, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.84), {'segs': 12, 'tubes': 4})
    ring(mb, -96, 21.6, -6, 11.0, 1.6, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.84), {'segs': 12, 'tubes': 4})
    ball(mb, -96, 24.2, -6, 10.6, 2.0, 10.6, 'water', WATER_TINT, {'sides': 14, 'rings': 4})
    ball(mb, -98, 25.0, -7, 4.2, 1.0, 4.2, 'water', mul_col(WATER_TINT, 1.06), {'sides': 8, 'rings': 3})
    # bucket
    pole(mb, (-78, 6.0, 14), (-78, 16.0, 14), 6.2, 7.4, 'wood', mul_col(WOOD_TINT, 0.9), {'sides': 10, 'rings': 3})
    ring(mb, -78, 16.2, 14, 7.3, 1.2, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 12, 'tubes': 4})
    ball(mb, -78, 16.0, 14, 6.6, 1.2, 6.6, 'water', WATER_TINT, {'sides': 10, 'rings': 3})
    ring(mb, -78, 20.4, 14, 6.0, 0.9, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.8), {'segs': 10, 'tubes': 4})
    # shore landing steps descending to the sand
    for si in range(4):
        sx = 7 + si * 9
        top = 6.0 - si * 1.0
        col = plank_cols[1] if si % 2 else plank_cols[0]
        rbox(mb, sx, top - 2.0, 0, 11.5, 4.0, 60, 'wood', col, {'round': 0.3, 'seg': 2, 'noise': 0.5,
            'seed': 140 + si, 'col_top': mul_col(col, 1.1), 'col_bot': mul_col(col, 0.8)})
        for sz in (-1, 1):
            rbox(mb, sx, top - 4.4, sz * 30, 11.5, 6.2, 7, 'wood_dark', dark, {'round': 0.28, 'seg': 2, 'seed': 145 + si})
            ball(mb, sx - 3.2, top - 1.3, sz * 18, 1.6, 1.3, 1.6, 'wood', wood, {'sides': 5, 'rings': 3})
        if si % 2 == 0:
            moss_patch(mb, sx + 2, top + 0.6, 24, 4.6, 4.0, (0.8, 0.94, 0.6), 155 + si, n=2)
    for sz in (-1, 1):
        pz = sz * 34
        pole(mb, (5, -12, pz), (5, 31.5, pz), 6.4, 5.2, 'wood', wood, {'sides': 8, 'rings': 5, 'bulge': 0.3})
        ball(mb, 5, 33, pz, 6.4, 4.0, 6.4, 'wood', pale, {'sides': 7, 'rings': 4})
        moss_patch(mb, 5, 24, pz, 5.8, 5.8, (0.8, 0.94, 0.6), 164 + sz, n=3)
    rock_blob(mb, -6, 4.6, 0, 11, 8.5, 9.5, STONE_TINT, 170, 'stone', {'sides': 8, 'rings': 5})
    moss_patch(mb, -9, 9.4, 3, 6.6, 5, (0.8, 0.94, 0.6), 171, n=2)
    tuft(mb, -12, 8.4, -6, 10.5, (0.84, 1.0, 0.72), 172, 4)
    tuft(mb, 40, 5.6, 20, 8.4, (0.84, 1.0, 0.72), 173, 4)
    flower(mb, 42, 5.4, -22, 8.6, (1.0, 0.9, 0.66), 174)
    return mb


def build_shrine():
    mb = MB()
    stone = mul_col(STONE_TINT, 1.0)
    pale = STONE_PALE_TINT
    dark = mul_col(STONE_TINT, 0.78)
    roof_tint = (1.0, 0.86, 0.52)
    roof_hi = (1.0, 0.94, 0.66)
    roof_lo = (0.86, 0.66, 0.34)
    # stepped dais
    rbox(mb, 0, 4, 0, 380, 8, 250, 'stone', stone, {'round': 0.3, 'seg': 2, 'noise': 1.6, 'seed': 1,
        'col_top': pale, 'col_bot': dark})
    rbox(mb, 0, 12, 0, 350, 8, 220, 'stone', pale, {'round': 0.32, 'seg': 2, 'noise': 1.4, 'seed': 2,
        'col_top': pale, 'col_bot': mul_col(pale, 0.86)})
    rbox(mb, 0, 20, 0, 320, 8, 190, 'stone', mul_col(pale, 1.04), {'round': 0.34, 'seg': 2, 'noise': 1.2, 'seed': 3,
        'col_top': pale, 'col_bot': mul_col(pale, 0.88)})
    rbox(mb, 0, 4, 88, 156, 8, 42, 'stone', pale, {'round': 0.3, 'seg': 2, 'noise': 0.8, 'seed': 4})
    rbox(mb, 0, 12, 70, 132, 8, 38, 'stone', mul_col(stone, 1.04), {'round': 0.3, 'seg': 2, 'noise': 0.8, 'seed': 5})
    # back wall with rune tablet
    rbox(mb, 0, 128, -85, 240, 190, 40, 'stone', stone, {'round': 0.32, 'seg': 2, 'noise': 2.0, 'seed': 7,
        'col_top': pale, 'col_bot': dark})
    rbox(mb, 0, 232, -85, 250, 16, 48, 'stone', pale, {'round': 0.3, 'seg': 2, 'noise': 1.0, 'seed': 8,
        'col_top': pale, 'col_bot': mul_col(pale, 0.85)})
    # masonry courses on the wall face
    for row in range(4):
        for col_i in range(5):
            bx = -96 + col_i * 48 + (row % 2) * 22
            if abs(bx) > 110:
                continue
            rbox(mb, bx, 46 + row * 44, -64.6, 42, 36, 5.0, 'stone', mul_col(stone, 0.94 + 0.04 * ((row + col_i) % 3)),
                 {'round': 0.32, 'seg': 1, 'noise': 0.7, 'seed': 300 + row * 7 + col_i,
                  'col_top': mul_col(pale, 1.02), 'col_bot': mul_col(stone, 0.86)})
    rbox(mb, 0, 130, -63.2, 60, 74, 3.2, 'stone_dark', mul_col(dark, 0.92), {'round': 0.28, 'seg': 1})
    ball(mb, 0, 132, -60.2, 17, 20, 2.8, 'gold', GOLD_TINT, {'sides': 14, 'rings': 5})
    ball(mb, 0, 132, -59.2, 8, 10, 2.2, 'gold', GOLD_BRIGHT_TINT, {'sides': 12, 'rings': 5})
    for i in range(4):
        sy = 104 + i * 16
        for sx in (-1, 1):
            rbox(mb, sx * 18, sy, -61.4, 4, 9, 2.0, 'paint', GOLD_TINT, {'round': 0.3, 'seg': 1})
    # four fluted columns: front pair and back pair
    cols = [(-98, 34), (98, 34), (-98, -64), (98, -64)]
    for i, (cx, cz) in enumerate(cols):
        rbox(mb, cx, 30, cz, 50, 12, 50, 'stone', mul_col(stone, 0.95), {'round': 0.3, 'seg': 2, 'noise': 1.0,
            'seed': 21 + i, 'col_top': pale, 'col_bot': dark})
        ring(mb, cx, 47.0, cz, 22.6, 2.4, (0, 1, 0), 'stone', pale, {'segs': 12, 'tubes': 5})
        # fluted shaft as a lathe
        lathe(mb, cx, cz, [(48, 20.6, 0.9), (70, 19.0, 0.94), (140, 17.6, 0.98), (210, 17.4, 1.0),
                           (240, 16.6, 1.02), (246, 16.0, 1.04)], 12, 'stone', pale, {'uv_rect': (0, 1, 0, 1)})
        # fluting grooves
        for gi in range(6):
            ga = gi * TAU / 6 + 0.3
            gx0 = cx + math.cos(ga) * 20.2
            gz0 = cz + math.sin(ga) * 20.2
            pole(mb, (gx0, 49, gz0), (gx0, 244, gz0), 1.4, 1.1, 'stone_dark', mul_col(stone, 0.78),
                 {'sides': 4, 'rings': 2, 'caps': False})
        ring(mb, cx, 104, cz, 18.4, 2.2, (0, 1, 0), 'stone', mul_col(pale, 0.94), {'segs': 12, 'tubes': 4})
        ring(mb, cx, 200, cz, 18.2, 2.2, (0, 1, 0), 'stone', mul_col(pale, 0.94), {'segs': 12, 'tubes': 4})
        rbox(mb, cx, 250, cz, 48, 16, 48, 'stone', pale, {'round': 0.32, 'seg': 2, 'noise': 0.9, 'seed': 41 + i,
            'col_top': mul_col(pale, 1.06), 'col_bot': mul_col(pale, 0.88)})
        rbox(mb, cx, 263.5, cz, 44, 9, 44, 'stone', mul_col(pale, 0.96), {'round': 0.3, 'seg': 2, 'noise': 0.7, 'seed': 45 + i})
    # architrave beam and cornice fascia
    rbox(mb, 0, 272, -18, 236, 12, 150, 'stone', mul_col(stone, 1.04), {'round': 0.28, 'seg': 2, 'noise': 1.0,
        'seed': 51, 'col_top': pale, 'col_bot': dark})
    rbox(mb, 0, 279, -18, 240, 6, 154, 'stone', pale, {'round': 0.28, 'seg': 2, 'noise': 0.7, 'seed': 52})
    # gabled roof (ridge along Z, slopes down left/right) in warm golden tiles
    slope = math.atan2(96.0, 156.0)
    slope_len = math.sqrt(96.0 * 96.0 + 156.0 * 156.0)
    nz = 0.5244
    ny = 0.8515
    for side in (-1, 1):
        rz = -slope * side
        # underlay roof slab
        mx = side * 78.0
        rbox(mb, mx, 296.0 - 3.0, -24.0, slope_len, 6, 154, 'thatch', mul_col(roof_tint, 0.86),
             {'round': 0.25, 'seg': 2, 'rz': rz, 'seed': 60 + side, 'col_top': roof_lo, 'col_bot': roof_lo})
        for ci in range(3):
            t = (ci + 0.5) / 3.0
            px = side * 156.0 * t
            py = 344.0 - 96.0 * t
            # push along the outward roof normal
            ox = side * nz * 2.2
            oy = ny * 2.2
            col = mul_col(roof_tint, 0.94 + 0.08 * ci)
            rbox(mb, px + ox, py + oy, -24.0, slope_len / 3.0 + 1.5, 6.0, 154, 'thatch', col,
                 {'round': 0.26, 'seg': 2, 'rz': rz, 'noise': 0.6, 'seed': 64 + ci * 3 + side,
                  'col_top': mul_col(roof_hi, 0.96 + 0.03 * ci), 'col_bot': roof_lo})
        # projecting eaves row
        ex = side * 156.0
        rbox(mb, ex, 246.0, -24.0, 10, 8, 154, 'wood_dark', mul_col(WOOD_DARK_TINT, 0.86),
             {'round': 0.28, 'seg': 1, 'seed': 67 + side})
    # ridge beam and ridge tiles
    rbox(mb, 0, 344.0, -24.0, 16, 12, 156, 'wood_dark', mul_col(WOOD_DARK_TINT, 0.9),
         {'round': 0.32, 'seg': 2, 'noise': 0.5, 'seed': 70})
    for ci in range(4):
        zc = -96 + ci * 36 + 18
        rbox(mb, 0, 350.2, zc, 20, 6, 36, 'thatch', roof_hi, {'round': 0.3, 'seg': 2, 'seed': 71 + ci,
            'col_top': mul_col(roof_hi, 1.04), 'col_bot': roof_tint})
    # front pediment: stone gable triangle facing the camera with recessed tympanum
    p0 = mb.vert(-156, 248, 54.2, cell_uv('stone_pale', 0.1, 0.9), mul_col(pale, 0.96), flat=(0, 0, 1))
    p1 = mb.vert(156, 248, 54.2, cell_uv('stone_pale', 0.9, 0.9), mul_col(pale, 0.96), flat=(0, 0, 1))
    p2 = mb.vert(0, 344, 54.2, cell_uv('stone_pale', 0.5, 0.3), mul_col(pale, 1.08), flat=(0, 0, 1))
    mb.tri(p0, p2, p1)
    q0 = mb.vert(-112, 254, 53.0, cell_uv('stone_pale', 0.18, 0.86), mul_col(pale, 1.0), flat=(0, 0, 1))
    q1 = mb.vert(112, 254, 53.0, cell_uv('stone_pale', 0.82, 0.86), mul_col(pale, 1.0), flat=(0, 0, 1))
    q2 = mb.vert(0, 334, 53.0, cell_uv('stone_pale', 0.5, 0.28), mul_col(pale, 1.06), flat=(0, 0, 1))
    mb.tri(q0, q2, q1)
    # back pediment
    b0 = mb.vert(156, 248, -100.2, cell_uv('stone_pale', 0.9, 0.9), mul_col(pale, 0.9), flat=(0, 0, -1))
    b1 = mb.vert(-156, 248, -100.2, cell_uv('stone_pale', 0.1, 0.9), mul_col(pale, 0.9), flat=(0, 0, -1))
    b2 = mb.vert(0, 344, -100.2, cell_uv('stone_pale', 0.5, 0.3), mul_col(pale, 0.95), flat=(0, 0, -1))
    mb.tri(b0, b1, b2)
    # pediment sill cornice
    rbox(mb, 0, 246, 48, 322, 10, 16, 'stone', pale, {'round': 0.28, 'seg': 2, 'noise': 0.6, 'seed': 57,
        'col_top': pale, 'col_bot': mul_col(pale, 0.86)})
    # radiant golden sun emblem on the tympanum
    ball(mb, 0, 291, 56.4, 25, 25, 3.6, 'gold', mul_col(GOLD_TINT, 0.94), {'sides': 16, 'rings': 6})
    ball(mb, 0, 291, 58.2, 17, 17, 3.0, 'gold', GOLD_TINT, {'sides': 14, 'rings': 5})
    ball(mb, 0, 291, 60.0, 9, 9, 2.6, 'gold', GOLD_BRIGHT_TINT, {'sides': 12, 'rings': 5})
    for i in range(8):
        a = i * math.pi / 4
        rx = math.cos(a) * 30
        ry = 291 + math.sin(a) * 30
        pole(mb, (rx, ry, 55.6), (rx + math.cos(a) * 9, ry + math.sin(a) * 9, 55.6), 3.2, 1.0, 'gold',
             mul_col(GOLD_TINT, 0.96), {'sides': 5, 'rings': 2})
    # altar pedestal and glowing bowl at local z = +14 (flame FX sits at y = 122)
    rbox(mb, 0, 26, 14, 76, 12, 76, 'stone', mul_col(stone, 0.96), {'round': 0.3, 'seg': 2, 'noise': 1.0, 'seed': 71,
        'col_top': pale, 'col_bot': dark})
    lathe(mb, 0, 14, [(31, 27, 0.92), (52, 25.2, 0.96), (84, 24.0, 1.0)], 12, 'stone', pale)
    rbox(mb, 0, 88, 14, 54, 8, 54, 'stone', pale, {'round': 0.3, 'seg': 2, 'noise': 0.8, 'seed': 73})
    lathe(mb, 0, 14, [(91, 32, 0.86), (104, 36, 0.92), (117, 42, 0.96)], 14, 'stone', mul_col(stone, 0.9))
    ring(mb, 0, 116.4, 14, 45.5, 3.4, (0, 1, 0), 'gold', GOLD_TINT, {'segs': 18, 'tubes': 6})
    ball(mb, 0, 119.4, 14, 37, 3.9, 37, 'paint', (1.0, 0.62, 0.24), {'sides': 18, 'rings': 6,
        'col_top': (1.0, 0.88, 0.48), 'col_bot': (0.92, 0.38, 0.14)})
    ball(mb, 0, 120.6, 14, 19, 2.8, 19, 'paint', (1.0, 0.9, 0.5), {'sides': 14, 'rings': 5})
    for i in range(5):
        ea = i * TAU / 5 + 0.5
        ball(mb, math.cos(ea) * 27, 120.0 + 1.6, 14 + math.sin(ea) * 27, 5.4, 3.4, 5.4, 'paint', (0.98, 0.6, 0.26),
             {'sides': 6, 'rings': 3})
    # fire grate over the bowl
    for i in range(3):
        ga = i * TAU / 3 + 0.4
        pole(mb, (-math.cos(ga) * 40, 124.4, 14 - math.sin(ga) * 40),
             (math.cos(ga) * 40, 124.8, 14 + math.sin(ga) * 40), 2.2, 1.8, 'iron', mul_col(IRON_DARK_TINT, 0.86),
             {'sides': 5, 'rings': 2})
    # front steps and a carved golden threshold strip
    for sx in (-1, 1):
        rbox(mb, sx * 84, 24, 88, 12, 8, 46, 'stone', mul_col(pale, 0.96), {'round': 0.3, 'seg': 2, 'noise': 0.6,
            'seed': 74 + sx})
    rbox(mb, 0, 24.6, 92.0, 60, 1.5, 5.0, 'gold', GOLD_TINT, {'round': 0.3, 'seg': 1})
    # moss, ivy and tufts
    moss_patch(mb, -128, 24, 40, 26, 20, (0.8, 0.94, 0.6), 81, n=4)
    moss_patch(mb, 98, 269, -64, 18, 15, (0.8, 0.94, 0.6), 82, n=3)
    moss_patch(mb, 124, 23, -60, 20, 16, (0.8, 0.94, 0.6), 83, n=3)
    moss_patch(mb, 0, 352, -24, 16, 26, (0.8, 0.94, 0.6), 84, n=4)
    ivy_patch(mb, [(-104, 238, 50), (-101, 190, 48), (-98, 120, 50), (-100, 60, 48)], (0.66, 0.86, 0.48), 84, r=4.0)
    ivy_patch(mb, [(-108, 230, -30), (-106, 170, -32), (-104, 100, -30)], (0.62, 0.84, 0.46), 85, r=3.8)
    ivy_patch(mb, [(96, 230, 44), (100, 180, 42), (100, 110, 46)], (0.68, 0.88, 0.5), 86, r=3.8)
    ivy_patch(mb, [(80, 300, 30), (110, 270, 32), (140, 252, 34)], (0.7, 0.88, 0.52), 87, r=3.4)
    ivy_patch(mb, [(-80, 300, 30), (-110, 270, 32), (-140, 252, 34)], (0.68, 0.86, 0.5), 88, r=3.4)
    tuft(mb, -112, 22, 34, 11.0, (0.84, 1.0, 0.72), 89, 5)
    tuft(mb, 116, 22, 30, 10.0, (0.84, 1.0, 0.72), 90, 5)
    flower(mb, -130, 22, 62, 9.0, (1.0, 0.9, 0.66), 91)
    flower(mb, 130, 22, 58, 9.0, (0.98, 0.86, 0.76), 92)
    rock_blob(mb, -150, 8, 84, 9.6, 7.2, 8.4, STONE_TINT, 93, 'stone', {'sides': 7, 'rings': 4})
    rock_blob(mb, 154, 8, 80, 8.6, 6.8, 7.8, STONE_TINT, 94, 'stone', {'sides': 7, 'rings': 4})
    return mb


def build_signal_fire():
    mb = MB()
    stone_cols = [(0.98, 0.94, 0.86), (0.88, 0.84, 0.76), (1.0, 0.96, 0.86), (0.92, 0.88, 0.8)]
    # ring of big rounded hearth stones
    for i in range(10):
        a = i * TAU / 10 + 0.3
        sx = math.cos(a) * 88
        sz = math.sin(a) * 88
        rock_blob(mb, sx, 17, sz, 25, 21, 23, stone_cols[i % 4], 3 + i, 'stone', {'sides': 10, 'rings': 6})
        moss_patch(mb, sx, 8 + 12 * (i % 2), sz, 12, 10, (0.78, 0.92, 0.56), 10 + i, n=2)
    # charred inner hearth
    lathe(mb, 0, 0, [(0, 40, 0.74), (6, 36, 0.9), (13, 30, 1.0)], 14, 'stone_dark', mul_col(STONE_DARK_TINT, 0.78))
    disc(mb, 0, 12.6, 0, 29, 'stone_dark', mul_col(STONE_DARK_TINT, 0.7), sides=14)
    # crossed logs
    logs = [((-65, 22, 0), (65, 27, 0), 9, 8, mul_col(WOOD_TINT, 0.82)),
            ((-50, 19, 4), (60, 26, 28), 8, 9, mul_col(WOOD_TINT, 0.9)),
            ((-60, 19, -28), (48, 26, -2), 8, 9, mul_col(WOOD_TINT, 0.74)),
            ((-48, 35, -14), (46, 31, 22), 7, 8, mul_col(WOOD_TINT, 0.86))]
    for i, (p0, p1, r0, r1, col) in enumerate(logs):
        log(mb, p0, p1, r0, r1, col, 'wood_dark', seed=15 + i, sides=8, rings=4)
    # ember bed and glowing embers
    ball(mb, 0, 26, 0, 24, 10, 24, 'paint', (1.0, 0.6, 0.24), {'sides': 16, 'rings': 6,
        'col_top': (1.0, 0.88, 0.46), 'col_bot': (0.92, 0.38, 0.14)})
    for i, (ex, ez, ey) in enumerate(((-24, 10, 34), (15, -7, 37), (6, 20, 39), (-10, -20, 35),
                                      (30, 16, 33), (-30, -12, 33))):
        ball(mb, ex, ey, ez, 6.2 - i * 0.4, 4.4, 6.0 - i * 0.3, 'paint', (0.96, 0.62, 0.28), {'sides': 8, 'rings': 4})
        ball(mb, ex, ey + 2.0, ez, 3.0, 2.2, 3.0, 'paint', (1.0, 0.92, 0.56), {'sides': 6, 'rings': 3})
    # four carved standing stones around the pyre with golden rune bands
    mon = [(-122, 12, 120, 0.35), (122, 14, 136, -0.35), (-48, -96, 104, 0.55), (52, -98, 96, -0.4)]
    for i, (sx, sz, h, ry) in enumerate(mon):
        col = stone_cols[i % 4]
        # plinth
        rbox(mb, sx, 7, sz, 38, 14, 44, 'stone', mul_col(col, 0.96), {'round': 0.3, 'seg': 2, 'ry': ry,
            'noise': 1.0, 'seed': 31 + i, 'col_top': mul_col(col, 1.08), 'col_bot': mul_col(col, 0.76)})
        # tapered monolith
        lathe_rings = [(14, 17.0, 0.94), (14 + (h - 30) * 0.5, 15.2, 1.0), (14 + (h - 30), 12.0, 1.05)]
        lathe(mb, sx, sz, lathe_rings, 8, 'stone', col)
        rbox(mb, sx, 14 + h - 30 + 1, sz, 27, 7, 30, 'stone', mul_col(col, 1.06), {'round': 0.32, 'seg': 2,
            'ry': ry, 'seed': 39 + i, 'col_top': mul_col(col, 1.1), 'col_bot': col})
        # golden rune bands (wrap as rings around the monolith)
        ring(mb, sx, 14 + (h - 30) * 0.72, sz, 16.2, 2.2, (0, 1, 0), 'gold', GOLD_TINT, {'segs': 14, 'tubes': 5})
        ring(mb, sx, 14 + (h - 30) * 0.45, sz, 16.6, 1.6, (0, 1, 0), 'gold', GOLD_BRIGHT_TINT, {'segs': 14, 'tubes': 5})
        moss_patch(mb, sx, 20, sz, 11, 9, (0.8, 0.94, 0.6), 51 + i, n=2)
    # leaning timber tripod over the pyre with a wrapped tinder bundle
    tri = [((-58, 8, 12), (-2, 162, 8), 5.6, 4.4, mul_col(WOOD_TINT, 0.86)),
           ((58, 8, 12), (2, 162, 8), 5.6, 4.4, mul_col(WOOD_TINT, 0.94)),
           ((0, 8, -50), (0, 160, -4), 5.2, 4.0, mul_col(WOOD_TINT, 0.84))]
    for i, (p0, p1, r0, r1, col) in enumerate(tri):
        log(mb, p0, p1, r0, r1, col, 'wood_dark', seed=61 + i, sides=7, rings=5)
        ring(mb, p0[0], 9.0, p0[2], 6.0, 1.6, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 10, 'tubes': 4})
    pole(mb, (-30, 161, 9), (30, 161, 9), 4.4, 4.4, 'wood', mul_col(WOOD_TINT, 0.96), {'sides': 8, 'rings': 3})
    ball(mb, -30.5, 161, 9, 4.8, 4.6, 4.8, 'wood', mul_col(WOOD_TINT, 0.98), {'sides': 6, 'rings': 3})
    ball(mb, 30.5, 161, 9, 4.8, 4.6, 4.8, 'wood', mul_col(WOOD_TINT, 0.98), {'sides': 6, 'rings': 3})
    # wrapped tinder bundle
    rbox(mb, 0, 172, 8, 30, 22, 30, 'cloth', mul_col(CLOTH_TINT, 0.94), {'round': 0.4, 'seg': 3, 'noise': 1.2, 'seed': 67})
    ring(mb, 0, 168.5, 8, 14.8, 1.8, (0, 1, 0), 'cloth', mul_col(CLOTH_TINT, 0.82), {'segs': 12, 'tubes': 4})
    ring(mb, 0, 177.5, 8, 13.2, 1.8, (0, 1, 0), 'cloth', mul_col(CLOTH_TINT, 0.86), {'segs': 12, 'tubes': 4})
    ball(mb, 0, 184.4, 8, 11, 6.4, 11, 'paint', (1.0, 0.68, 0.32), {'sides': 10, 'rings': 5,
        'col_top': (1.0, 0.9, 0.56), 'col_bot': (0.92, 0.42, 0.16)})
    # hanging rope coils from the tripod
    for sx in (-30, 30):
        pole(mb, (sx, 160, 9), (sx + 2, 132, 11), 1.8, 1.4, 'cloth', CLOTH_TINT, {'sides': 5, 'rings': 2})
    # moss and grass around the ring
    for i in range(6):
        a = i * TAU / 6 + 0.7
        tx = math.cos(a) * 128
        tz = math.sin(a) * 128
        tuft(mb, tx, 3, tz, 10.5, (0.84, 1.0, 0.72), 111 + i, 4)
    rock_blob(mb, -84, 8, 78, 10, 8, 9, STONE_TINT, 101, 'stone', {'sides': 7, 'rings': 4})
    rock_blob(mb, 84, 8, -72, 9, 7.4, 8, STONE_TINT, 102, 'stone', {'sides': 7, 'rings': 4})
    moss_patch(mb, -60, 4, 60, 14, 12, (0.8, 0.94, 0.6), 103, n=3)
    moss_patch(mb, 70, 4, -60, 12, 10, (0.8, 0.94, 0.6), 104, n=3)
    return mb


def build_campfire():
    mb = MB()
    stone_cols = [(0.98, 0.94, 0.86), (0.86, 0.82, 0.74), (1.0, 0.96, 0.88), (0.92, 0.88, 0.8)]
    # ring of hearth stones
    for i in range(8):
        a = i * TAU / 8 + 0.22
        sx = math.cos(a) * 88
        sz = math.sin(a) * 88
        rock_blob(mb, sx, 15, sz, 22, 18, 21, stone_cols[i % 4], 3 + i, 'stone', {'sides': 9, 'rings': 5})
        moss_patch(mb, sx, 7.6, sz, 10, 9, (0.8, 0.94, 0.6), 10 + i, n=2)
    # charred inner hearth
    lathe(mb, 0, 0, [(0, 34, 0.74), (6, 30, 0.88), (13, 25, 1.0)], 14, 'stone_dark', mul_col(STONE_DARK_TINT, 0.76))
    disc(mb, 0, 12.8, 0, 24, 'stone_dark', mul_col(STONE_DARK_TINT, 0.68), sides=14)
    # logs
    logs = [((-75, 24, 0), (75, 26, 0), 8, 7, mul_col(WOOD_TINT, 0.8)),
            ((-58, 29, -6), (60, 31, 30), 7, 7, mul_col(WOOD_TINT, 0.88)),
            ((-60, 30, -32), (58, 32, -8), 7, 7, mul_col(WOOD_TINT, 0.76))]
    for i, (p0, p1, r0, r1, col) in enumerate(logs):
        log(mb, p0, p1, r0, r1, col, 'wood_dark', seed=11 + i, sides=7, rings=4)
    # ember bed and glowing embers
    ball(mb, 0, 25.4, 0, 22, 3.2, 22, 'paint', (1.0, 0.62, 0.26), {'sides': 14, 'rings': 5,
        'col_top': (1.0, 0.88, 0.48), 'col_bot': (0.92, 0.38, 0.14)})
    ball(mb, 0, 26.4, 0, 12, 2.6, 12, 'paint', (1.0, 0.9, 0.52), {'sides': 12, 'rings': 5})
    for i in range(6):
        ea = i * TAU / 6 + 0.6
        ex = math.cos(ea) * 28
        ez = math.sin(ea) * 28
        ball(mb, ex, 28 + (i % 3) * 1.6, ez, 4.8, 3.4, 4.8, 'paint', (0.98, 0.6, 0.26), {'sides': 6, 'rings': 3})
        ball(mb, ex, 29.6 + (i % 3) * 1.6, ez, 2.2, 1.6, 2.2, 'paint', (1.0, 0.92, 0.56), {'sides': 5, 'rings': 3})
    # ash bed
    disc(mb, 0, 14.0, 0, 22, 'paint', (0.44, 0.4, 0.36), sides=12)
    # grass and flowers around the ring
    for i in range(6):
        a = i * TAU / 6 + 0.5
        tx = math.cos(a) * 104
        tz = math.sin(a) * 104
        tuft(mb, tx, 2.4, tz, 10.0, (0.84, 1.0, 0.72), 111 + i, 4)
    rock_blob(mb, -70, 6, 72, 8.6, 6.8, 8, STONE_TINT, 101, 'stone', {'sides': 6, 'rings': 4})
    rock_blob(mb, 72, 6, -70, 8, 6.2, 7.4, STONE_TINT, 102, 'stone', {'sides': 6, 'rings': 4})
    flower(mb, -110, 3, 30, 8.8, (1.0, 0.9, 0.66), 103)
    flower(mb, 104, 3, 42, 8.0, (0.98, 0.86, 0.76), 104)
    moss_patch(mb, -84, 4, -34, 10, 8, (0.8, 0.94, 0.6), 105, n=2)
    return mb


def build_brazier():
    mb = MB()
    stone = STONE_TINT
    pale = STONE_PALE_TINT
    dark = mul_col(STONE_TINT, 0.76)
    # stone plinth and tapered pedestal shaft
    rbox(mb, 0, 5, 0, 66, 10, 66, 'stone', mul_col(stone, 0.96), {'round': 0.3, 'seg': 2, 'noise': 1.0, 'seed': 1,
        'col_top': pale, 'col_bot': dark})
    lathe(mb, 0, 0, [(9, 28, 0.92), (42, 25, 0.96), (70, 22, 1.0)], 12, 'stone', pale)
    for gi in range(4):
        ga = gi * TAU / 4 + 0.4
        gx = math.cos(ga) * 25.0
        gz = math.sin(ga) * 25.0
        pole(mb, (gx, 12, gz), (gx * 0.9, 69, gz * 0.9), 1.8, 1.4, 'stone_dark', mul_col(stone, 0.76),
             {'sides': 4, 'rings': 2, 'caps': False})
    ring(mb, 0, 40, 0, 26.2, 2.2, (0, 1, 0), 'stone', mul_col(pale, 0.94), {'segs': 14, 'tubes': 4})
    # flaring stone bowl and rolled rim ring
    lathe(mb, 0, 0, [(70, 36, 0.86), (88, 44, 0.92), (110, 52, 0.98)], 14, 'stone', mul_col(stone, 0.9))
    ring(mb, 0, 106, 0, 54.0, 4.6, (0, 1, 0), 'stone', pale, {'segs': 18, 'tubes': 6})
    ring(mb, 0, 118.0, 0, 55.5, 3.6, (0, 1, 0), 'stone', mul_col(pale, 1.02), {'segs': 18, 'tubes': 6})
    # carved runes on the bowl lip
    for i in range(8):
        a = i * TAU / 8 + 0.3
        ball(mb, math.cos(a) * 55.2, 112.0, math.sin(a) * 55.2, 3.4, 4.4, 3.4, 'stone_dark',
             mul_col(stone, 0.7), {'sides': 6, 'rings': 3})
    # glowing ember bed inside the bowl
    ball(mb, 0, 121.4, 0, 45, 4.8, 45, 'paint', (1.0, 0.62, 0.26), {'sides': 18, 'rings': 6,
        'col_top': (1.0, 0.88, 0.48), 'col_bot': (0.92, 0.38, 0.14)})
    ball(mb, 0, 122.8, 0, 21, 3.4, 21, 'paint', (1.0, 0.9, 0.52), {'sides': 14, 'rings': 5})
    for i in range(4):
        a = i * TAU / 4 + 0.9
        ball(mb, math.cos(a) * 26, 124.2, math.sin(a) * 26, 5.2, 3.2, 5.2, 'paint', (0.98, 0.6, 0.26),
             {'sides': 6, 'rings': 3})
    # iron fire-grate bars resting over the embers
    for i in range(3):
        ga = i * TAU / 3 + 0.3
        pole(mb, (-math.cos(ga) * 44, 128.4, -math.sin(ga) * 44),
             (math.cos(ga) * 44, 130.0, math.sin(ga) * 44), 4.2, 3.6, 'iron', mul_col(IRON_DARK_TINT, 0.84),
             {'sides': 6, 'rings': 3})
        ball(mb, -math.cos(ga) * 44.6, 128.4, -math.sin(ga) * 44.6, 4.6, 3.8, 4.6, 'iron', mul_col(IRON_DARK_TINT, 0.9),
             {'sides': 6, 'rings': 3})
        ball(mb, math.cos(ga) * 44.6, 130.0, math.sin(ga) * 44.6, 4.6, 3.8, 4.6, 'iron', mul_col(IRON_DARK_TINT, 0.9),
             {'sides': 6, 'rings': 3})
    # broken stone fragment and a weathered rock beside the brazier
    rbox(mb, -42, 22, 20, 15, 26, 15, 'stone', mul_col(stone, 0.92), {'round': 0.38, 'seg': 2, 'rx': 0.24,
        'ry': 0.4, 'rz': 0.16, 'noise': 1.4, 'seed': 11, 'col_top': pale, 'col_bot': dark})
    moss_patch(mb, -42, 36, 20, 7.4, 6.2, (0.8, 0.94, 0.6), 12, n=2)
    rock_blob(mb, 42, 8, 18, 9.6, 8.4, 9.0, pale, 13, 'stone', {'sides': 8, 'rings': 5})
    moss_patch(mb, 46, 4, 22, 6, 5, (0.8, 0.94, 0.6), 14, n=2)
    tuft(mb, -52, 2.4, 24, 8.6, (0.84, 1.0, 0.72), 15, 4)
    tuft(mb, 30, 2.4, 24, 7.6, (0.84, 1.0, 0.72), 16, 4)
    flower(mb, 54, 2.6, -8, 8.2, (1.0, 0.9, 0.66), 17)
    return mb


def outcrop_crystal(mb, cx, cy, cz, rx, ry, rz, d, cr, ch, col, seed, embed=0.97, sides=6):
    """A crystal rooted inside a rock blob at ~embed of its radius along the
    outward direction d, leaning so its tip protrudes well past the surface."""
    d = _vnorm(d)
    root = (cx + embed * rx * d[0], cy + embed * ry * d[1], cz + embed * rz * d[2])
    rx_a = math.asin(max(-1.0, min(1.0, d[2])))
    ca = max(0.15, math.cos(rx_a))
    rz_a = -math.asin(max(-1.0, min(1.0, d[0] / ca)))
    crystal(mb, root[0], root[1], root[2], cr, ch, col, seed, tilt=(rx_a, rz_a), sides=sides,
            cell='crystal', base_factor=0.5, opts={'twist': 0.25 + (seed % 3) * 0.2})


def build_cave_mouth():
    mb = MB()
    stone = STONE_TINT
    pale = STONE_PALE_TINT
    dark = mul_col(STONE_TINT, 0.74)
    rock_tint = mul_col(STONE_DARK_TINT, 0.94)
    # deep dark mouth recess
    rbox(mb, 0, 95, -42, 132, 190, 30, 'stone_dark', mul_col(rock_tint, 0.45), {'round': 0.36, 'seg': 2, 'seed': 1,
        'col_top': mul_col(rock_tint, 0.56), 'col_bot': mul_col(rock_tint, 0.26)})
    ball(mb, 0, 178, -44, 60, 50, 34, 'stone_dark', mul_col(rock_tint, 0.4), {'sides': 12, 'rings': 6})
    rbox(mb, 0, 190, -30, 90, 16, 8, 'stone_dark', mul_col(rock_tint, 0.52), {'round': 0.3, 'seg': 2})
    rbox(mb, 0, 170, -26, 10, 52, 6, 'stone_dark', mul_col(rock_tint, 0.5), {'round': 0.3, 'seg': 1})
    # stalactites hanging from the lintel and stalagmites near the mouth
    stal = [(-34, 242, -27, -34, 194, 11, 1.6, pale), (28, 248, -26, 28, 208, 9, 1.4, pale),
            (-48, 4, -26, -48, 56, 11, 1.8, pale), (50, 4, -25, 50, 48, 9.5, 1.6, pale),
            (-14, 246, -22, -12, 202, 8, 1.2, stone), (12, 250, -20, 10, 214, 7, 1.1, stone)]
    for i, (x0, y0, z0, x1, y1, r0, r1, col) in enumerate(stal):
        pole(mb, (x0, y0, z0), (x1, y1, z0), r0, r1, 'stone', col, {'sides': 7, 'rings': 3, 'bulge': 1.2, 'seed': 5 + i})
    # rock jambs rising to a heavy overhanging lintel (lumpy stacked boulders)
    jamb_rocks = [
        (-132, 44, 2, 58, 52, 50, 0.98), (-140, 112, -6, 50, 46, 46, 1.02),
        (-142, 180, -16, 44, 44, 40, 0.92), (-124, 230, -28, 36, 30, 30, 1.0),
        (130, 46, 0, 60, 54, 48, 0.98), (138, 114, -6, 50, 46, 44, 1.0),
        (142, 180, -16, 46, 42, 40, 0.92), (126, 228, -28, 36, 30, 30, 1.0),
        (-128, 76, 8, 30, 24, 22, 1.04), (132, 82, 8, 28, 24, 22, 1.02),
        (-136, 148, 4, 26, 22, 20, 1.05), (136, 150, 4, 26, 22, 20, 1.03),
        (-118, 206, -6, 22, 20, 18, 0.96), (118, 204, -6, 22, 20, 18, 0.96)
    ]
    for i, (x, y, z, rx, ry, rz, cf) in enumerate(jamb_rocks):
        rock_blob(mb, x, y, z, rx, ry, rz, mul_col(rock_tint, cf * (0.94 + 0.1 * hsh(11 + i, 2))), 11 + i, 'stone',
                  {'sides': 10, 'rings': 6})
    # overhanging rock lintel and crown chunks
    rbox(mb, 0, 262, -16, 170, 52, 84, 'stone', mul_col(stone, 0.96), {'round': 0.42, 'seg': 3, 'rx': 0.14, 'rz': -0.06,
        'noise': 2.4, 'seed': 21, 'col_top': pale, 'col_bot': mul_col(stone, 0.72)})
    rock_blob(mb, -82, 254, -10, 33, 30, 30, mul_col(stone, 0.9), 22, 'stone', {'sides': 9, 'rings': 5})
    rock_blob(mb, 84, 250, -8, 31, 29, 28, mul_col(stone, 0.94), 23, 'stone', {'sides': 9, 'rings': 5})
    rbox(mb, 10, 288, -22, 124, 38, 62, 'stone', mul_col(pale, 0.96), {'round': 0.42, 'seg': 3, 'rx': 0.12, 'rz': 0.05,
        'noise': 1.8, 'seed': 24, 'col_top': pale, 'col_bot': mul_col(pale, 0.76)})
    rock_blob(mb, -18, 318, -22, 29, 22, 26, mul_col(pale, 1.0), 25, 'stone', {'sides': 9, 'rings': 5})
    rock_blob(mb, 72, 312, -18, 22, 18, 20, mul_col(pale, 0.96), 26, 'stone', {'sides': 8, 'rings': 4})
    # moss caps and ivy curtains
    moss_patch(mb, 4, 325, -18, 44, 32, (0.8, 0.94, 0.6), 31, n=4)
    moss_patch(mb, -112, 150, 18, 26, 22, (0.8, 0.94, 0.6), 32, n=3)
    moss_patch(mb, 118, 78, 22, 22, 20, (0.8, 0.94, 0.6), 33, n=3)
    moss_patch(mb, -132, 18, 18, 18, 14, (0.8, 0.94, 0.6), 34, n=2)
    moss_patch(mb, 100, 248, -6, 22, 16, (0.8, 0.94, 0.6), 35, n=3)
    ivy_patch(mb, [(-58, 296, -6), (-46, 284, -4), (-38, 252, -4)], (0.64, 0.84, 0.48), 35, r=4.2)
    ivy_patch(mb, [(64, 300, -4), (60, 280, -4), (66, 252, -2)], (0.68, 0.86, 0.5), 37, r=4.0)
    ivy_patch(mb, [(-126, 200, 22), (-130, 160, 24), (-136, 128, 22)], (0.62, 0.82, 0.46), 38, r=3.8)
    ivy_patch(mb, [(128, 200, 20), (134, 160, 22), (138, 124, 20)], (0.66, 0.84, 0.48), 39, r=3.8)
    tuft(mb, 84, 300, 0, 11.0, (0.84, 1.0, 0.72), 38, 5)
    tuft(mb, -90, 290, -2, 9.6, (0.84, 1.0, 0.72), 39, 4)
    # glowing crystal outcrops sprouting from the rock jambs (rooted inside,
    # leaning outward along the rock's outward direction so they protrude)
    outcrops = [(-132, 44, 2, 58, 52, 50, (-0.85, 0.15, 0.5), 13, 36, (0.76, 0.94, 1.0)),
                (-140, 112, -6, 50, 46, 46, (-0.75, 0.4, 0.5), 10, 27, (1.0, 0.9, 0.66)),
                (130, 46, 0, 60, 54, 48, (0.85, 0.2, 0.5), 14, 36, (1.0, 0.86, 0.56)),
                (138, 114, -6, 50, 46, 44, (0.8, 0.45, 0.45), 10.5, 28, (0.76, 0.94, 1.0)),
                (-142, 180, -16, 44, 44, 40, (-0.6, 0.55, 0.6), 11, 28, (0.8, 0.96, 1.0))]
    for i, (cx, cy, cz, rx, ry, rz, d, cr, ch, col) in enumerate(outcrops):
        outcrop_crystal(mb, cx, cy, cz, rx, ry, rz, d, cr, ch, col, 41 + i)
        d2 = (d[0] * 0.75 + 0.35, d[1] * 0.4 + 0.2, d[2] * 0.55 + 0.45)
        outcrop_crystal(mb, cx, cy, cz, rx, ry, rz, d2, cr * 0.6, ch * 0.72, mul_col(col, 0.94), 51 + i,
                        embed=0.95, sides=5)
        ball(mb, cx + rx * 0.5 * _vnorm(d)[0], cy + ry * 0.55, cz + rz * 0.5 * _vnorm(d)[2],
             cr * 0.7, cr * 0.5, cr * 0.7, 'paint', mul_col(col, 0.9), {'sides': 6, 'rings': 3})
    # scattered forecourt rocks and grass
    rock_blob(mb, -98, 10, 74, 21, 13, 17, mul_col(stone, 0.92), 51, 'stone', {'sides': 8, 'rings': 4})
    rock_blob(mb, 108, 9, 80, 16, 11, 14, mul_col(stone, 0.88), 52, 'stone', {'sides': 8, 'rings': 4})
    rock_blob(mb, 42, 7, 64, 9, 7, 8, mul_col(stone, 0.96), 53, 'stone', {'sides': 6, 'rings': 4})
    moss_patch(mb, -98, 17, 74, 12, 10, (0.8, 0.94, 0.6), 54, n=3)
    moss_patch(mb, 108, 15, 80, 9, 8, (0.8, 0.94, 0.6), 55, n=2)
    tuft(mb, -70, 4, 82, 10.0, (0.84, 1.0, 0.72), 56, 4)
    tuft(mb, 72, 4, 84, 9.2, (0.84, 1.0, 0.72), 57, 4)
    flower(mb, -122, 4, 64, 8.8, (1.0, 0.9, 0.66), 58)
    flower(mb, 120, 4, 62, 8.2, (0.98, 0.86, 0.76), 59)
    return mb


def build_crypt_entrance():
    mb = MB()
    stone = STONE_TINT
    pale = STONE_PALE_TINT
    dark = mul_col(STONE_TINT, 0.76)
    lavender = (0.98, 0.98, 1.04)
    lavender_pale = (1.02, 1.02, 1.06)
    lavender_dark = (0.88, 0.88, 0.96)
    # pale stone paving leading up to the doorway
    rbox(mb, 0, 2, 52, 210, 4, 80, 'stone_pale', lavender, {'round': 0.28, 'seg': 2, 'noise': 1.2, 'seed': 1,
        'col_top': lavender_pale, 'col_bot': lavender_dark})
    rbox(mb, 0, 2, 98, 156, 4, 36, 'stone_pale', mul_col(lavender_pale, 1.02), {'round': 0.28, 'seg': 2, 'noise': 0.8, 'seed': 2})
    for i in range(4):
        rbox(mb, 0, 4.2, 28 + i * 17, 118, 1.6, 14, 'stone_pale', mul_col(lavender, 0.96 + 0.04 * (i % 2)),
             {'round': 0.35, 'seg': 1, 'seed': 300 + i})
    # foundation and base plinth
    rbox(mb, 0, 7, -18, 360, 14, 188, 'stone', mul_col(stone, 0.94), {'round': 0.32, 'seg': 2, 'noise': 1.6, 'seed': 3,
        'col_top': pale, 'col_bot': dark})
    rbox(mb, 0, 20, -18, 340, 16, 174, 'stone_pale', lavender, {'round': 0.32, 'seg': 2, 'noise': 1.2, 'seed': 4,
        'col_top': lavender_pale, 'col_bot': lavender_dark})
    # masonry facade walls flanking the doorway
    for side in (-1, 1):
        rbox(mb, side * 100, 136, -30, 120, 216, 60, 'stone', lavender, {'round': 0.32, 'seg': 2, 'noise': 1.8, 'seed': 7 + side,
            'col_top': lavender_pale, 'col_bot': lavender_dark})
        for row in range(4):
            for ci in range(4):
                bx = side * 100 + (-44 + ci * 29) + (row % 2) * 14
                rbox(mb, bx, 44 + row * 50, 1.2, 27, 44, 5.0, 'stone_pale',
                     mul_col(lavender, 0.92 + 0.06 * ((row + ci) % 3)), {'round': 0.32, 'seg': 1, 'noise': 0.7,
                         'seed': 310 + row * 5 + ci + side, 'col_top': lavender_pale, 'col_bot': lavender_dark})
    # dark doorway recess behind a carved stone arch ring
    rbox(mb, 0, 128, -38, 88, 200, 44, 'stone_dark', mul_col(lavender_dark, 0.42), {'round': 0.36, 'seg': 2, 'seed': 31,
        'col_top': mul_col(lavender_dark, 0.54), 'col_bot': mul_col(lavender_dark, 0.26)})
    ball(mb, 0, 208, -40, 44, 26, 22, 'stone_dark', mul_col(lavender_dark, 0.38), {'sides': 12, 'rings': 6})
    rbox(mb, 0, 104, -15.4, 20, 86, 2.8, 'paint', (0.4, 0.34, 0.56), {'round': 0.3, 'seg': 1, 'seed': 33})
    rbox(mb, 0, 110, -14.2, 10, 46, 2.8, 'paint', (0.54, 0.46, 0.78), {'round': 0.3, 'seg': 1, 'seed': 34})
    ball(mb, 0, 130, -13.2, 17, 5, 2.8, 'gold', GOLD_BRIGHT_TINT, {'sides': 10, 'rings': 4})
    # doorway jambs and arch ring blocks (lavender stone)
    for side in (-1, 1):
        jx = side * 62
        rbox(mb, jx, 84, 2, 24, 156, 48, 'stone', mul_col(lavender, 0.94), {'round': 0.3, 'seg': 2, 'noise': 1.2, 'seed': 41 + side,
            'col_top': lavender_pale, 'col_bot': lavender_dark})
        rbox(mb, jx, 168, 2, 34, 14, 54, 'stone_pale', lavender_pale, {'round': 0.3, 'seg': 2, 'seed': 43 + side})
        rbox(mb, jx, 14, 2, 36, 12, 56, 'stone_pale', mul_col(stone, 1.04), {'round': 0.3, 'seg': 2, 'seed': 45 + side})
        rbox(mb, jx - side * 8, 96, 4, 12, 80, 20, 'stone_pale', mul_col(lavender, 0.96), {'round': 0.28, 'seg': 1, 'seed': 47 + side})
        # carved spiral ornament on the jamb faces
        for oi in range(3):
            ball(mb, jx - side * 10, 56 + oi * 38, 27.6, 6.0, 6.4, 2.4, 'stone_dark', mul_col(lavender_dark, 0.82),
                 {'sides': 8, 'rings': 4})
            ring(mb, jx - side * 10, 56 + oi * 38, 29.4, 3.4, 1.2, (0, 0, 1), 'gold', mul_col(GOLD_TINT, 0.9),
                 {'segs': 10, 'tubes': 4})
    # arch ring of voussoirs
    for i in range(9):
        a = math.pi * (i + 0.5) / 9.0
        ax = math.cos(a) * 48.0
        ay = 166.0 + math.sin(a) * 48.0
        col = mul_col(lavender, 0.94 + 0.05 * (i % 3))
        rbox(mb, ax, ay, 4.0, 24, 20, 46, 'stone_pale', col, {'round': 0.32, 'seg': 2, 'rz': a - math.pi / 2, 'seed': 61 + i,
            'col_top': lavender_pale, 'col_bot': lavender_dark})
    # keystone with golden sun seal
    rbox(mb, 0, 240, 4, 28, 24, 48, 'stone_pale', mul_col(GOLD_TINT, 0.96), {'round': 0.32, 'seg': 2, 'seed': 51,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(GOLD_TINT, 0.84)})
    ball(mb, 0, 240, 6.8, 12, 9, 3.4, 'gold', GOLD_BRIGHT_TINT, {'sides': 12, 'rings': 4})
    # entablature with glowing runes
    rbox(mb, 0, 272, -38, 300, 44, 92, 'stone', mul_col(lavender, 0.98), {'round': 0.32, 'seg': 2, 'noise': 1.2, 'seed': 55,
        'col_top': lavender_pale, 'col_bot': lavender_dark})
    rbox(mb, 0, 247, -38, 304, 10, 96, 'stone_pale', mul_col(GOLD_TINT, 0.9), {'round': 0.28, 'seg': 2, 'seed': 56,
        'col_top': GOLD_TINT, 'col_bot': mul_col(GOLD_TINT, 0.8)})
    rbox(mb, 0, 264, 8.6, 140, 24, 2.8, 'stone_dark', mul_col(lavender_dark, 0.72), {'round': 0.28, 'seg': 1, 'seed': 57})
    rbox(mb, 0, 264, 10.2, 120, 12, 4.2, 'paint', mul_col(GOLD_TINT, 0.96), {'round': 0.3, 'seg': 1, 'seed': 58})
    for i in range(5):
        gx = -48 + i * 24
        rbox(mb, gx, 264, 11.6, 10, 8, 3.6, 'gold', mul_col(GOLD_BRIGHT_TINT, 0.9 + 0.04 * (i % 2)),
             {'round': 0.3, 'seg': 1, 'seed': 320 + i})
    for s in (-1, 1):
        rbox(mb, s * 70, 264, 10.4, 58, 8, 4.0, 'paint', mul_col(GOLD_TINT, 0.94), {'round': 0.3, 'seg': 1, 'seed': 59 + s})
    # stepped pediment with a golden sun-eye medallion
    rbox(mb, 0, 308, -40, 210, 34, 72, 'stone', mul_col(lavender, 0.94), {'round': 0.3, 'seg': 2, 'noise': 0.9, 'seed': 61})
    rbox(mb, 0, 338, -40, 150, 30, 64, 'stone_pale', lavender, {'round': 0.3, 'seg': 2, 'seed': 62})
    rbox(mb, 0, 366, -40, 80, 28, 54, 'stone_pale', lavender_pale, {'round': 0.3, 'seg': 2, 'seed': 63})
    ball(mb, 0, 396, -26, 15, 15, 10, 'gold', mul_col(GOLD_TINT, 0.94), {'sides': 12, 'rings': 5})
    ball(mb, 0, 308, -2.6, 22, 22, 4.2, 'gold', mul_col(GOLD_TINT, 0.92), {'sides': 16, 'rings': 6})
    ball(mb, 0, 308, 0.4, 15, 15, 2.6, 'stone_dark', mul_col(lavender_dark, 0.5), {'sides': 12, 'rings': 4})
    ball(mb, 0, 308, 2.2, 7, 7, 2.2, 'gold', GOLD_BRIGHT_TINT, {'sides': 10, 'rings': 4})
    for i in range(6):
        a = i * TAU / 6 + 0.3
        ball(mb, math.cos(a) * 27, 308 + math.sin(a) * 27, -1.0, 4.2, 6.4, 2.4, 'gold', mul_col(GOLD_TINT, 0.96),
             {'sides': 5, 'rings': 3})
    # tall flanking columns
    for side in (-1, 1):
        cx = side * 132
        rbox(mb, cx, 32, -10, 60, 28, 60, 'stone_pale', mul_col(stone, 1.04), {'round': 0.32, 'seg': 2, 'noise': 0.9, 'seed': 71 + side,
            'col_top': pale, 'col_bot': dark})
        lathe(mb, cx, -10, [(46, 26, 0.92), (90, 25, 0.96), (160, 23.6, 1.0), (230, 23, 1.02), (276, 23.2, 1.04)],
              14, 'stone_pale', lavender)
        ring(mb, cx, 114, -10, 26.4, 3.0, (0, 1, 0), 'stone_pale', mul_col(lavender, 0.92), {'segs': 14, 'tubes': 5})
        ring(mb, cx, 210, -10, 25.6, 3.0, (0, 1, 0), 'stone_pale', mul_col(lavender, 0.92), {'segs': 14, 'tubes': 5})
        # fluting grooves
        for gi in range(6):
            ga = gi * TAU / 6 + 0.2
            gx = cx + math.cos(ga) * 25.4
            gz = -10 + math.sin(ga) * 25.4
            pole(mb, (gx, 48, gz), (gx, 274, gz), 1.6, 1.3, 'stone_dark', mul_col(lavender_dark, 0.8),
                 {'sides': 4, 'rings': 2, 'caps': False})
        rbox(mb, cx, 286, -10, 58, 22, 58, 'stone_pale', lavender_pale, {'round': 0.32, 'seg': 2, 'seed': 79 + side})
        rbox(mb, cx, 301, -10, 40, 10, 40, 'stone_pale', lavender, {'round': 0.28, 'seg': 2, 'seed': 81 + side})
        ball(mb, cx, 308, -10, 9, 7, 9, 'gold', mul_col(GOLD_TINT, 0.96), {'sides': 9, 'rings': 4})
        moss_patch(mb, cx, 46, 2, 26, 22, (0.8, 0.94, 0.6), 83 + side, n=3)
        ivy_patch(mb, [(cx + side * 4, 274, 18), (cx + side * 2, 230, 18), (cx + side * 5, 170, 18)],
                  (0.64, 0.84, 0.48), 85 + side, r=3.8)
    # weathered boulders at the base, moss, tufts and flowers
    rock_blob(mb, -172, 12, 44, 21, 16, 18, mul_col(lavender, 0.9), 91, 'stone', {'sides': 8, 'rings': 4})
    rock_blob(mb, 178, 11, 40, 17, 14, 16, mul_col(lavender, 0.88), 92, 'stone', {'sides': 8, 'rings': 4})
    rock_blob(mb, -150, 8, 60, 9, 7, 8, lavender, 95, 'stone', {'sides': 6, 'rings': 4})
    rock_blob(mb, 150, 8, 56, 8, 6, 7, lavender, 96, 'stone', {'sides': 6, 'rings': 4})
    moss_patch(mb, -80, 298, -30, 34, 26, (0.8, 0.94, 0.6), 93, n=3)
    moss_patch(mb, 128, 22, 32, 24, 20, (0.8, 0.94, 0.6), 94, n=3)
    moss_patch(mb, -172, 22, 44, 14, 12, (0.8, 0.94, 0.6), 97, n=2)
    tuft(mb, 104, 20, 44, 10.0, (0.84, 1.0, 0.72), 95, 4)
    tuft(mb, -118, 20, 30, 9.4, (0.84, 1.0, 0.72), 96, 4)
    tuft(mb, -132, 10, 86, 8.4, (0.84, 1.0, 0.72), 98, 4)
    flower(mb, 88, 4, 92, 9.0, (1.0, 0.9, 0.66), 99)
    flower(mb, -88, 4, 88, 8.4, (0.98, 0.86, 0.76), 100)
    ivy_patch(mb, [(-70, 298, 22), (-90, 270, 24), (-110, 250, 22)], (0.66, 0.86, 0.5), 101, r=3.6)
    return mb


def build_mine_entrance():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.92)
    dark = mul_col(WOOD_DARK_TINT, 0.88)
    pale = mul_col(WOOD_TINT, 1.04)
    stone = STONE_TINT
    pale_st = STONE_PALE_TINT
    dark_st = mul_col(STONE_TINT, 0.76)
    rock_tint = mul_col(STONE_DARK_TINT, 0.95)
    # dark adit mouth with rounded roof
    rbox(mb, 0, 75, -22, 122, 150, 34, 'stone_dark', mul_col(rock_tint, 0.42), {'round': 0.38, 'seg': 2, 'seed': 1,
        'col_top': mul_col(rock_tint, 0.52), 'col_bot': mul_col(rock_tint, 0.26)})
    ball(mb, 0, 148, -25, 60, 44, 26, 'stone_dark', mul_col(rock_tint, 0.4), {'sides': 12, 'rings': 6})
    rbox(mb, 0, 196, -8, 80, 14, 8, 'stone_dark', mul_col(rock_tint, 0.5), {'round': 0.3, 'seg': 2})
    # heavy timber posts with grain, iron straps and braces
    for side in (-1, 1):
        px = side * 82
        pole(mb, (px, 2, 6), (px, 184, 6), 15.0, 12.5, 'wood', wood, {'sides': 8, 'rings': 6, 'bulge': 0.5, 'seed': 5 + side,
            'col_a': mul_col(WOOD_TINT, 0.82), 'col_b': mul_col(WOOD_TINT, 0.98)})
        pole(mb, (px + side * 4, 10, 7), (px + side * 4, 180, 7), 6.5, 5.5, 'wood_dark', dark, {'sides': 7, 'rings': 4})
        rbox(mb, px - 4, 90, 21.6, 3.6, 138, 2.2, 'wood_dark', dark, {'round': 0.3, 'seg': 1, 'seed': 9 + side})
        rbox(mb, px + 4, 90, 21.6, 3.6, 130, 2.2, 'wood_dark', dark, {'round': 0.3, 'seg': 1, 'seed': 11 + side})
        # iron strap band near the top
        ring(mb, px, 168.0, 6, 13.4, 2.4, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 12, 'tubes': 5})
        rbox(mb, px, 172, 20.6, 42, 10, 5.2, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.28, 'seg': 1, 'seed': 13 + side})
        studs(mb, [(px - 14, 172, 23.6), (px + 14, 172, 23.6)], 2.8, 'iron', IRON_TINT, 15 + side)
        # carved timber pegs / knots
        for ki in range(3):
            ball(mb, px + side * 2, 44 + ki * 38, 19.4, 4.4, 4.8, 2.6, 'wood', pale, {'sides': 6, 'rings': 3})
        # diagonal brace
        pole(mb, (px + side * 2, 110, 8), (px - side * 48, 188, 8), 7.4, 6.0, 'wood', mul_col(WOOD_TINT, 0.84),
             {'sides': 7, 'rings': 4, 'seed': 19 + side})
        ring(mb, px, 12.0, 6, 14.4, 2.6, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.82), {'segs': 12, 'tubes': 4})
        moss_patch(mb, px, 10.0, 14, 12, 10, (0.8, 0.94, 0.6), 21 + side, n=3)
    # log lintel beam across the posts
    pole(mb, (-108, 192, 6), (108, 192, 6), 15.0, 15.0, 'wood', pale, {'sides': 9, 'rings': 4, 'bulge': 0.4})
    ball(mb, -110, 192, 6, 16.4, 16.4, 16.4, 'wood', pale, {'sides': 8, 'rings': 5})
    ball(mb, 110, 192, 6, 16.4, 16.4, 16.4, 'wood', pale, {'sides': 8, 'rings': 5})
    ring(mb, -104, 192, 6, 15.2, 2.6, (1, 0, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 12, 'tubes': 5})
    ring(mb, 104, 192, 6, 15.2, 2.6, (1, 0, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 12, 'tubes': 5})
    rbox(mb, 0, 202, 6, 196, 10, 34, 'wood', mul_col(WOOD_TINT, 0.86), {'round': 0.3, 'seg': 2, 'noise': 0.7, 'seed': 24,
        'col_top': pale, 'col_bot': dark})
    rbox(mb, 0, 221, -5, 186, 20, 28, 'wood', mul_col(WOOD_TINT, 0.94), {'round': 0.32, 'seg': 2, 'noise': 0.8, 'seed': 25})
    # sloped plank roof over the adit
    rbox(mb, 0, 238, 10, 176, 12, 72, 'wood', mul_col(WOOD_TINT, 0.88), {'round': 0.3, 'seg': 2, 'rx': 0.24, 'noise': 0.8, 'seed': 31})
    rbox(mb, 0, 244.4, 8.4, 176, 7, 72, 'wood', pale, {'round': 0.28, 'seg': 2, 'rx': 0.24, 'noise': 0.5, 'seed': 32})
    for i in range(5):
        rbox(mb, -72 + i * 36, 250.6 - i * 0.6, 4.2 + i * 0.4, 34, 1.6, 70, 'wood_dark', dark,
             {'round': 0.35, 'seg': 1, 'rx': 0.24, 'seed': 330 + i})
    # tall timber A-frame headframe converging above the roof
    for side in (-1, 1):
        pole(mb, (side * 130, 2, -6), (0, 356, -4), 11.0, 6.0, 'wood', mul_col(WOOD_TINT, 0.9), {'sides': 8, 'rings': 6,
            'bulge': 0.4, 'seed': 35 + side, 'col_a': mul_col(WOOD_TINT, 0.8), 'col_b': pale})
        pole(mb, (side * 126, 6, -6), (side * 4, 344, -4), 4.8, 2.8, 'wood', mul_col(WOOD_TINT, 0.84), {'sides': 6, 'rings': 4,
            'seed': 37 + side})
        # lashing bands on the A-frame legs
        ring(mb, side * 98, 88, -6, 10.2, 2.4, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.84), {'segs': 10, 'tubes': 4})
        ring(mb, side * 60, 186, -5, 8.4, 2.2, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.84), {'segs': 10, 'tubes': 4})
    pole(mb, (-56, 224, -4), (56, 224, -4), 6.4, 6.4, 'wood', mul_col(WOOD_TINT, 0.88), {'sides': 8, 'rings': 3})
    pole(mb, (-39, 294, -4), (39, 294, -4), 5.2, 5.2, 'wood', pale, {'sides': 7, 'rings': 3})
    ball(mb, -57.5, 224, -4, 7.4, 7.4, 7.4, 'wood', pale, {'sides': 6, 'rings': 3})
    ball(mb, 57.5, 224, -4, 7.4, 7.4, 7.4, 'wood', pale, {'sides': 6, 'rings': 3})
    rbox(mb, 0, 350, -4, 26, 14, 24, 'wood', pale, {'round': 0.32, 'seg': 2, 'seed': 43})
    rbox(mb, 0, 362, -4, 22, 10, 22, 'wood', mul_col(pale, 1.04), {'round': 0.3, 'seg': 2, 'seed': 44})
    # pulley wheel at the peak with hub, spokes and golden crank handle
    pole(mb, (0, 348, -4), (0, 370, -4), 3.4, 2.8, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'sides': 6, 'rings': 2})
    ring(mb, 0, 376, -4, 22.4, 3.4, (0, 0, 1), 'wood_dark', mul_col(WOOD_TINT, 0.8), {'segs': 22, 'tubes': 6})
    pole(mb, (0, 376, -7.4), (0, 376, -0.6), 21.4, 21.4, 'wood', mul_col(WOOD_TINT, 0.86), {'sides': 16, 'rings': 2})
    for sp in range(3):
        a = sp * math.pi / 3 + 0.4
        pole(mb, (0, 376, 1.8), (math.cos(a) * 19.6, 376 + math.sin(a) * 19.6, 1.8), 3.6, 2.0, 'gold',
             mul_col(GOLD_TINT, 0.94), {'sides': 5, 'rings': 2})
    ball(mb, 0, 376, 2.6, 6.4, 6.4, 4.0, 'wood', pale, {'sides': 8, 'rings': 4})
    ball(mb, 0, 376, 4.2, 3.0, 3.0, 2.4, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    pole(mb, (0, 376, 5.0), (17.5, 376 + 13.0, 5.0), 2.6, 2.2, 'gold', GOLD_TINT, {'sides': 5, 'rings': 2})
    ball(mb, 18.0, 376 + 13.5, 5.0, 3.2, 3.2, 3.0, 'gold', GOLD_BRIGHT_TINT, {'sides': 6, 'rings': 3})
    # ore cart parked beside the adit with a golden ore heap
    rbox(mb, 112, 28, 52, 52, 26, 46, 'wood', mul_col(WOOD_TINT, 0.94), {'round': 0.34, 'seg': 2, 'noise': 1.1, 'seed': 55,
        'col_top': pale, 'col_bot': dark})
    rbox(mb, 112, 45, 52, 56, 6, 50, 'wood', pale, {'round': 0.28, 'seg': 2, 'seed': 56})
    rbox(mb, 112, 47.6, 52, 46, 3.4, 40, 'paint', (0.32, 0.24, 0.16), {'round': 0.3, 'seg': 1, 'seed': 57})
    # iron strap bands on the cart
    ring(mb, 112, 36.6, 52, 25.8, 2.0, (1, 0, 0), 'iron', mul_col(IRON_DARK_TINT, 0.84), {'segs': 10, 'tubes': 4})
    for i, (ox, oy, oz, orad, cf) in enumerate(((102, 54, 52, 9, 1.0), (120, 53, 48, 8, 0.88),
                                                 (116, 55, 60, 7, 0.95), (108, 57, 46, 5.5, 0.86), (124, 56, 58, 5, 0.9))):
        rock_blob(mb, ox, oy, oz, orad, orad * 0.8, orad * 0.75, mul_col(GOLD_TINT, cf), 61 + i, 'paint', {'sides': 6, 'rings': 4})
    for i, (wx, wy, wz) in enumerate(((94, 12, 35), (94, 12, 69), (130, 12, 35), (130, 12, 69))):
        ring(mb, wx, wy, wz, 8.4, 1.9, (0, 0, 1), 'iron', mul_col(IRON_DARK_TINT, 0.8), {'segs': 16, 'tubes': 5})
        pole(mb, (wx, wy, wz - 1.4), (wx, wy, wz + 1.4), 7.2, 7.2, 'wood_dark', dark, {'sides': 12, 'rings': 2})
        ball(mb, wx, wy, wz + 1.8, 3.0, 3.0, 2.2, 'wood', pale, {'sides': 6, 'rings': 3})
    # rail track emerging from the mouth
    for side in (-1, 1):
        rbox(mb, side * 18, 4.5, 12, 5.2, 5.2, 46, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.28, 'seg': 2,
            'noise': 0.4, 'seed': 79 + side, 'col_top': IRON_TINT, 'col_bot': mul_col(IRON_DARK_TINT, 0.7)})
    for i in range(4):
        rbox(mb, 0, 3.2, -2 + i * 12, 48, 4.8, 9, 'wood_dark', dark, {'round': 0.28, 'seg': 1, 'seed': 81 + i})
    # rock buttresses with amber ore crystals
    rocks = [(-168, 44, 0, 50, 0.96), (-186, 104, -20, 38, 1.0), (-152, 152, -34, 30, 0.92),
             (170, 46, 2, 52, 0.96), (190, 108, -18, 36, 1.0), (156, 150, -30, 28, 0.92)]
    for i, (x, y, z, rad, cf) in enumerate(rocks):
        rock_blob(mb, x, y, z, rad * 1.1, rad * 1.28, rad * 0.94, mul_col(rock_tint, cf * (0.94 + 0.08 * hsh(91 + i, 2))),
                  91 + i, 'stone', {'sides': 10, 'rings': 6})
    outcrops = [(-168, 44, 0, 55, 62.9, 46.9, (-0.8, 0.2, 0.55), 15, 38, (1.0, 0.84, 0.5)),
                (-186, 104, -20, 38, 46.2, 34.2, (-0.85, 0.3, 0.4), 11, 28, (1.0, 0.74, 0.44)),
                (170, 46, 2, 52, 58.6, 44.4, (0.82, 0.22, 0.52), 14, 36, (1.0, 0.84, 0.5)),
                (190, 108, -18, 36, 44.5, 32.4, (0.86, 0.3, 0.4), 10.5, 27, (1.0, 0.9, 0.62)),
                (-152, 152, -34, 30, 38.8, 25.2, (-0.6, 0.55, 0.55), 10, 24, (1.0, 0.9, 0.62))]
    for i, (cx, cy, cz, rx, ry, rz, d, cr, ch, col) in enumerate(outcrops):
        outcrop_crystal(mb, cx, cy, cz, rx, ry, rz, d, cr, ch, col, 101 + i)
        d2 = (d[0] * 0.7 + 0.35, d[1] * 0.45 + 0.15, d[2] * 0.6 + 0.3)
        outcrop_crystal(mb, cx, cy, cz, rx, ry, rz, d2, cr * 0.6, ch * 0.72, mul_col(col, 0.93), 111 + i,
                        embed=0.95, sides=5)
        dn = _vnorm(d)
        ball(mb, cx + rx * 0.5 * dn[0], cy + ry * 0.55, cz + rz * 0.5 * dn[2],
             cr * 0.66, cr * 0.48, cr * 0.66, 'paint', mul_col(col, 0.9), {'sides': 6, 'rings': 3})
    # moss, ivy, tufts and rubble
    moss_patch(mb, 172, 86, 20, 30, 26, (0.8, 0.94, 0.6), 111, n=4)
    moss_patch(mb, -164, 42, 20, 24, 20, (0.8, 0.94, 0.6), 112, n=3)
    moss_patch(mb, 0, 250, 18, 34, 28, (0.8, 0.94, 0.6), 116, n=4)
    ivy_patch(mb, [(-62, 180, 20), (-60, 140, 22), (-56, 90, 20)], (0.64, 0.84, 0.48), 113, r=4.0)
    ivy_patch(mb, [(62, 168, 20), (58, 130, 22), (56, 84, 20)], (0.66, 0.86, 0.5), 115, r=4.0)
    ivy_patch(mb, [(-140, 200, 14), (-130, 140, 16), (-120, 70, 14)], (0.62, 0.82, 0.46), 116, r=3.8)
    ivy_patch(mb, [(140, 202, 14), (132, 146, 16), (126, 76, 14)], (0.66, 0.84, 0.48), 117, r=3.8)
    tuft(mb, 46, 248, 20, 11.0, (0.84, 1.0, 0.72), 117, 5)
    tuft(mb, -74, 20, 20, 9.2, (0.84, 1.0, 0.72), 118, 4)
    tuft(mb, 96, 8, 34, 8.6, (0.84, 1.0, 0.72), 119, 4)
    rock_blob(mb, -100, 8, 62, 12, 9, 10, stone, 121, 'stone', {'sides': 7, 'rings': 4})
    rock_blob(mb, 36, 7, 58, 8, 6, 8, pale_st, 122, 'stone', {'sides': 6, 'rings': 4})
    rock_blob(mb, -60, 6, 40, 6.4, 5, 6, stone, 123, 'stone', {'sides': 6, 'rings': 4})
    flower(mb, -104, 4, 70, 8.8, (1.0, 0.9, 0.66), 124)
    flower(mb, 86, 4, 66, 8.2, (0.98, 0.86, 0.76), 125)
    return mb

# =====================================================================
#  CONTAINER MODELS
# =====================================================================
def _chain(mb, p0, p1, z_off, links=7, R=3.1, r=1.2, col=None, cell='iron'):
    """Interlocking chain links laid along p0 -> p1 in the XY plane."""
    col = col or mul_col(IRON_DARK_TINT, 0.9)
    x0, y0 = p0
    x1, y1 = p1
    dx = x1 - x0
    dy = y1 - y0
    L = math.hypot(dx, dy)
    ux = dx / L
    uy = dy / L
    for i in range(links):
        t = (i + 0.5) / links
        cx = x0 + dx * t
        cy = y0 + dy * t
        if i % 2 == 0:
            axis = (0.0, 0.0, 1.0)
        else:
            axis = (-uy, ux, 0.0)
        c = mul_col(col, 0.88 + 0.16 * hsh(301 + i, 4))
        ring(mb, cx, cy, z_off, R, r, axis, cell, c, {'segs': 10, 'tubes': 4})


def build_chest():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.96)
    wood_hi = mul_col(WOOD_TINT, 1.06)
    dark = mul_col(WOOD_DARK_TINT, 0.92)
    # stone plinth under the chest
    rbox(mb, 0, 3, 0, 76, 6, 56, 'stone', mul_col(STONE_TINT, 0.9), {'round': 0.28, 'seg': 2, 'noise': 1.0, 'seed': 1,
        'col_top': mul_col(STONE_TINT, 1.02), 'col_bot': mul_col(STONE_TINT, 0.74)})
    # main body
    rbox(mb, 0, 24, 0, 64, 40, 46, 'wood', wood, {'round': 0.22, 'seg': 2, 'noise': 0.6, 'seed': 2,
        'col_top': wood_hi, 'col_bot': mul_col(wood, 0.8)})
    # front plank panel with slats
    rbox(mb, 0, 24.4, 23.4, 58, 31, 2.4, 'wood', mul_col(wood, 1.04), {'round': 0.2, 'seg': 1, 'seed': 3})
    for i in range(3):
        rbox(mb, 0, 13.6 + i * 10.6, 25.0, 54, 2.6, 1.5, 'wood_dark', dark, {'round': 0.32, 'seg': 1, 'seed': 4 + i})
    # side panels
    for side in (-1, 1):
        rbox(mb, side * 32.4, 24, 0, 2.4, 33, 41, 'wood', mul_col(wood, 1.03), {'round': 0.2, 'seg': 1, 'seed': 8 + side})
        for i in range(3):
            rbox(mb, side * 33.8, 13.6 + i * 10.6, 0, 1.5, 2.6, 38, 'wood_dark', dark, {'round': 0.32, 'seg': 1, 'seed': 10 + i})
    # iron straps on the front and sides
    for sx in (-1, 1):
        rbox(mb, sx * 19, 24, 25.2, 5.0, 39, 2.6, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.24, 'seg': 1, 'seed': 14 + sx})
        studs(mb, [(sx * 19, 38, 26.8), (sx * 19, 22, 26.8), (sx * 19, 10, 26.8)], 1.7, 'iron', IRON_TINT, 16 + sx)
        rbox(mb, sx * 33.4, 24, -6, 2.8, 39, 5.0, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.24, 'seg': 1, 'seed': 18 + sx})
    # golden rim framing the opening
    rrect_frame(mb, 0, 42.4, 0, 70, 50, 4.4, 4.8, 'gold', mul_col(GOLD_TINT, 0.96), {'seed': 20})
    for sx in (-1, 1):
        ball(mb, sx * 31, 44.6, 25.2, 3.2, 3.2, 3.0, 'gold', GOLD_BRIGHT_TINT, {'sides': 7, 'rings': 4})
    # dark interior cavity with a heap of gold
    rbox(mb, 0, 38.2, 0, 60, 1.4, 42, 'wood_dark', (0.26, 0.18, 0.11), {'round': 0.3, 'seg': 1, 'seed': 22})
    rbox(mb, 0, 30, -22.6, 60, 28, 1.4, 'wood_dark', (0.22, 0.15, 0.09), {'round': 0.2, 'seg': 1})
    for sx in (-1, 1):
        rbox(mb, sx * 30, 30, 0, 1.4, 26, 42, 'wood_dark', (0.24, 0.17, 0.1), {'round': 0.2, 'seg': 1})
    golds = [(-10, 40.2, -4, 13, 3.4, 11, 0.98), (9, 40.4, 3, 12, 3.2, 10, 0.9), (0, 41.0, 2, 9, 3.0, 8, 1.06),
             (-16, 40.0, 9, 7, 2.6, 6.5, 0.86), (14, 39.8, -10, 6.5, 2.6, 6, 0.94), (2, 42.0, -8, 4.4, 2.2, 4.2, 1.1)]
    for i, (gx, gy, gz, rx, ry, rz, cf) in enumerate(golds):
        ball(mb, gx, gy, gz, rx, ry, rz, 'gold', mul_col(GOLD_TINT, cf), {'sides': 10, 'rings': 5,
            'col_top': GOLD_BRIGHT_TINT})
    for i in range(4):
        cx = -14 + i * 9
        cz = 6 - i * 3
        ball(mb, cx, 41.8, cz, 3.2, 1.2, 3.2, 'gold', GOLD_BRIGHT_TINT, {'sides': 8, 'rings': 3})
    # gold lock plate with dark keyhole and latch bar
    rbox(mb, 0, 30.6, 25.0, 19, 20, 4.4, 'gold', mul_col(GOLD_TINT, 0.95), {'round': 0.28, 'seg': 2, 'seed': 25,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(GOLD_TINT, 0.76)})
    rbox(mb, 0, 30.6, 27.4, 11, 12, 1.6, 'gold', mul_col(GOLD_TINT, 1.05), {'round': 0.36, 'seg': 1, 'seed': 26})
    ball(mb, 0, 32.0, 28.2, 2.6, 2.6, 1.5, 'wood_dark', (0.16, 0.11, 0.07), {'sides': 7, 'rings': 3})
    rbox(mb, 0, 27.4, 28.2, 1.8, 5.0, 1.5, 'wood_dark', (0.16, 0.11, 0.07), {'round': 0.4, 'seg': 1})
    rbox(mb, 0, 23.6, 26.2, 6.4, 8.4, 2.2, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'round': 0.3, 'seg': 1, 'seed': 27})
    studs(mb, [(-7.6, 36.2, 27.2), (7.6, 36.2, 27.2), (-7.6, 25.2, 27.2), (7.6, 25.2, 27.2)], 1.6, 'gold', GOLD_BRIGHT_TINT, 28)
    # iron corner brackets at the front and back
    for sx in (-1, 1):
        rbox(mb, sx * 28, 8.2, 25.0, 10, 9, 4.6, 'iron', mul_col(IRON_DARK_TINT, 0.84), {'round': 0.26, 'seg': 1, 'seed': 30 + sx})
        rbox(mb, sx * 29, 41.2, 25.0, 8, 8, 4.0, 'iron', mul_col(IRON_DARK_TINT, 0.84), {'round': 0.26, 'seg': 1, 'seed': 32 + sx})
        studs(mb, [(sx * 28, 8.2, 27.4)], 1.6, 'iron', IRON_TINT, 34 + sx)
    # hinge brackets on the back edge (lid hinge is at z = -23, y = 44)
    for sx in (-1, 1):
        rbox(mb, sx * 24, 43.2, -24.6, 11, 7.0, 4.8, 'iron', mul_col(IRON_DARK_TINT, 0.88), {'round': 0.26, 'seg': 1, 'seed': 36 + sx})
        pole(mb, (sx * 24 - 5.6, 43.6, -23.2), (sx * 24 + 5.6, 43.6, -23.2), 2.4, 2.4, 'iron', IRON_TINT, {'sides': 7, 'rings': 2})
    # moss, ivy and grass around the plinth
    moss_patch(mb, -22, 8.6, 22, 12, 9, (0.8, 0.94, 0.6), 41, n=3)
    moss_patch(mb, 24, 8.4, 21, 10, 8, (0.8, 0.94, 0.6), 42, n=3)
    moss_patch(mb, -30, 4.4, -22, 10, 8, (0.78, 0.92, 0.56), 43, n=2)
    ivy_patch(mb, [(33.4, 34, -14), (36.4, 24, -10), (34.0, 12, -8)], (0.66, 0.86, 0.48), 44, r=3.0)
    tuft(mb, -36, 6.4, 24, 8.4, (0.84, 1.0, 0.72), 45, 4)
    tuft(mb, 36, 6.4, -24, 7.8, (0.84, 1.0, 0.72), 46, 4)
    flower(mb, 24, 6.4, 26, 8.2, (1.0, 0.9, 0.66), 47)
    rock_blob(mb, 36, 5.4, 18, 6.0, 4.6, 5.4, STONE_TINT, 48, 'stone', {'sides': 6, 'rings': 4})
    return mb


def build_chest_lid():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.98)
    wood_hi = mul_col(WOOD_TINT, 1.08)
    dark = mul_col(WOOD_DARK_TINT, 0.9)
    # hinge at local origin, lid extends +Z
    rbox(mb, 0, 7.2, 23.0, 66, 14, 46, 'wood', wood, {'round': 0.24, 'seg': 2, 'noise': 0.5, 'seed': 1,
        'col_top': wood_hi, 'col_bot': mul_col(wood, 0.82)})
    rbox(mb, 0, 4.0, 23.0, 68, 4.4, 48, 'gold', mul_col(GOLD_TINT, 0.92), {'round': 0.26, 'seg': 2, 'seed': 2,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(GOLD_TINT, 0.8)})
    rbox(mb, 0, 15.4, 24.0, 60, 5.4, 36, 'wood', wood_hi, {'round': 0.32, 'seg': 2, 'noise': 0.4, 'seed': 3})
    rbox(mb, 0, 18.0, 24.6, 46, 3.0, 26, 'wood_dark', dark, {'round': 0.36, 'seg': 2, 'seed': 4})
    # gold straps running over the lid from hinge to front
    for sx in (-1, 1):
        rbox(mb, sx * 20, 17.4, 23.4, 4.6, 2.6, 44, 'gold', mul_col(GOLD_TINT, 0.96), {'round': 0.3, 'seg': 1, 'seed': 6 + sx})
        studs(mb, [(sx * 20, 18.8, 6), (sx * 20, 18.8, 23), (sx * 20, 18.8, 40)], 1.7, 'gold', GOLD_BRIGHT_TINT, 8 + sx)
        rbox(mb, sx * 28.6, 10.4, 23.4, 3.2, 8.0, 44, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.26, 'seg': 1, 'seed': 10 + sx})
    # front lip trim with a golden sun crest
    rbox(mb, 0, 4.6, 46.6, 68, 5.2, 4.2, 'gold', mul_col(GOLD_TINT, 0.98), {'round': 0.3, 'seg': 2, 'seed': 12,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(GOLD_TINT, 0.8)})
    ball(mb, 0, 19.4, 24.0, 10.0, 2.2, 7.6, 'gold', mul_col(GOLD_TINT, 0.98), {'sides': 12, 'rings': 4})
    ball(mb, 0, 20.4, 24.0, 5.6, 1.6, 4.4, 'gold', GOLD_BRIGHT_TINT, {'sides': 10, 'rings': 4})
    for i in range(4):
        a = i * math.pi / 4 + 0.3
        ball(mb, math.cos(a) * 7.4, 18.6, 24.0 + math.sin(a) * 5.6, 2.6, 1.6, 2.2, 'gold', GOLD_TINT, {'sides': 5, 'rings': 3})
    rbox(mb, 0, 4.0, 47.4, 20, 8.6, 3.0, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'round': 0.28, 'seg': 1, 'seed': 14})
    studs(mb, [(-7.6, 4.2, 48.8), (7.6, 4.2, 48.8)], 1.7, 'gold', GOLD_BRIGHT_TINT, 15)
    # hinge knuckles and pins at z = 0
    for sx in (-1, 1):
        pole(mb, (sx * 24 - 4.6, 0.2, 0.6), (sx * 24 + 4.6, 0.2, 0.6), 3.2, 3.2, 'gold', mul_col(GOLD_TINT, 0.96), {'sides': 7, 'rings': 2})
        ball(mb, sx * 24, 0.2, 0.6, 3.8, 3.6, 3.8, 'gold', GOLD_BRIGHT_TINT, {'sides': 7, 'rings': 3})
        rbox(mb, sx * 24, 1.8, 3.4, 10.6, 4.6, 7.6, 'iron', mul_col(IRON_DARK_TINT, 0.84), {'round': 0.28, 'seg': 1, 'seed': 17 + sx})
    return mb


def build_chest_chain():
    mb = MB()
    iron = mul_col(IRON_DARK_TINT, 0.9)
    gold = mul_col(GOLD_TINT, 0.96)
    # draped chains in chest-base coordinates (front face around z ~ 25.5)
    for side in (-1, 1):
        _chain(mb, (side * 30, 7.6), (side * 2.4, 40.0), 25.6, links=7, R=3.1, r=1.2,
               col=mul_col(iron, 0.94), cell='iron')
        # anchor rings bolted at the lower corners
        ring(mb, side * 29, 8.0, 25.4, 4.2, 1.5, (0, 0, 1), 'iron', iron, {'segs': 10, 'tubes': 4})
        ball(mb, side * 29, 8.0, 26.4, 2.6, 2.6, 1.8, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    # horizontal chain across the top rim, sagging slightly at the middle
    xs = [-18.0, -12.2, -6.4, -0.2, 6.0, 12.4, 18.0]
    ys = [43.4, 42.2, 41.0, 40.4, 41.0, 42.2, 43.4]
    for i in range(6):
        cx = (xs[i] + xs[i + 1]) * 0.5
        cy = (ys[i] + ys[i + 1]) * 0.5
        axis = (0, 0, 1) if i % 2 == 0 else (1, 0, 0)
        ring(mb, cx, cy, 25.6, 3.2, 1.25, axis, 'iron', mul_col(iron, 0.9 + 0.06 * (i % 2)), {'segs': 10, 'tubes': 4})
    # short drop chain from the crossing down to the padlock
    for i, (cy, ax) in enumerate(((39.6, (0, 0, 1)), (37.2, (1, 0, 0)), (35.0, (0, 0, 1)))):
        ring(mb, 0, cy, 26.2, 2.9, 1.2, ax, 'iron', mul_col(iron, 0.94), {'segs': 10, 'tubes': 4})
    # padlock hanging at the front (0, 26, 27.4)
    rbox(mb, 0, 26.0, 27.6, 17, 19.6, 6.6, 'gold', gold, {'round': 0.28, 'seg': 2, 'seed': 21,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(gold, 0.76)})
    rbox(mb, 0, 26.0, 30.8, 11, 13, 1.6, 'gold', mul_col(GOLD_TINT, 1.04), {'round': 0.34, 'seg': 1, 'seed': 22})
    ring(mb, 0, 37.6, 27.8, 5.6, 2.2, (0, 0, 1), 'gold', mul_col(GOLD_TINT, 0.98), {'segs': 16, 'tubes': 6})
    # shackle continues up into the chain
    rbox(mb, 0, 37.6, 26.4, 4.2, 6.4, 2.4, 'gold', mul_col(GOLD_TINT, 0.9), {'round': 0.4, 'seg': 1, 'seed': 23})
    ball(mb, 0, 27.2, 31.6, 2.8, 2.8, 1.6, 'wood_dark', (0.16, 0.11, 0.07), {'sides': 7, 'rings': 3})
    rbox(mb, 0, 23.2, 31.6, 1.9, 5.2, 1.6, 'wood_dark', (0.16, 0.11, 0.07), {'round': 0.4, 'seg': 1})
    studs(mb, [(-6.4, 33.4, 29.6), (6.4, 33.4, 29.6), (-6.4, 18.6, 29.6), (6.4, 18.6, 29.6)], 1.7, 'gold', GOLD_BRIGHT_TINT, 24)
    # ward-rune bars on the padlock face
    for i in range(3):
        rbox(mb, 0, 18.6 + i * 2.2, 30.4, 7.4, 0.9, 1.2, 'paint', (0.42, 0.26, 0.08), {'round': 0.4, 'seg': 1})
    return mb


def build_barrel():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.95)
    dark = mul_col(WOOD_DARK_TINT, 0.88)
    pale = mul_col(WOOD_PALE_TINT, 1.02)
    # staved body bulging at the belly
    lathe(mb, 0, 0, [(0, 21.4, 0.86), (6, 23.0, 0.93), (23, 24.2, 1.0), (40, 23.4, 0.97), (46, 22.0, 0.9)],
          18, 'wood', wood, {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # stave seams as raised ribs around the body
    for si in range(12):
        a = si * TAU / 12 + 0.26
        ca = math.cos(a)
        sa = math.sin(a)
        pole(mb, (ca * 21.6, 1.2, sa * 21.6), (ca * 24.3, 23.0, sa * 24.3), 1.5, 1.5, 'wood_dark', dark, {'sides': 5, 'rings': 2, 'caps': False})
        pole(mb, (ca * 24.3, 23.0, sa * 24.3), (ca * 22.2, 45.4, sa * 22.2), 1.5, 1.5, 'wood_dark', dark, {'sides': 5, 'rings': 2, 'caps': False})
    # iron hoops with rivets
    for hy, R in ((8.6, 23.7), (38.4, 23.6)):
        ring(mb, 0, hy, 0, R, 1.9, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.84), {'segs': 22, 'tubes': 6})
        studs_ring(mb, 0, hy, 0, R + 1.4, 10, 1.5, 'iron', IRON_TINT, 40 + int(hy))
    # brass tap at the front
    pole(mb, (22.4, 24.0, 0), (24.6, 24.0, 0), 3.4, 3.0, 'iron', mul_col(GOLD_TINT, 0.86), {'sides': 7, 'rings': 2})
    ball(mb, 25.4, 24.0, 0, 3.6, 3.6, 3.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
    pole(mb, (25.0, 27.4, 0), (25.0, 30.4, 0), 1.5, 1.3, 'gold', GOLD_TINT, {'sides': 5, 'rings': 2})
    ball(mb, 25.0, 30.8, 0, 2.0, 2.0, 2.0, 'gold', GOLD_BRIGHT_TINT, {'sides': 6, 'rings': 3})
    ring(mb, 22.6, 24.0, 0, 4.6, 1.4, (1, 0, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 10, 'tubes': 4})
    # lid head and rim
    ring(mb, 0, 45.8, 0, 22.2, 2.3, (0, 1, 0), 'wood_dark', mul_col(WOOD_DARK_TINT, 0.94), {'segs': 20, 'tubes': 5})
    disc(mb, 0, 46.4, 0, 21.6, 'wood_pale', pale, sides=20)
    ball(mb, 0, 46.4, 0, 21.5, 2.2, 21.5, 'wood_pale', pale, {'sides': 20, 'rings': 6,
        'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(pale, 0.86)})
    rbox(mb, 0, 47.6, 0, 38, 0.9, 3.2, 'wood_dark', dark, {'round': 0.4, 'seg': 1})
    rbox(mb, 0, 47.4, 0, 3.2, 0.9, 38, 'wood_dark', dark, {'round': 0.4, 'seg': 1})
    ring(mb, 0, 48.6, 0, 13.4, 1.5, (0, 1, 0), 'wood', mul_col(wood, 1.05), {'segs': 14, 'tubes': 4})
    ball(mb, 0, 49.4, 0, 4.2, 2.8, 4.2, 'wood', mul_col(wood, 1.02), {'sides': 8, 'rings': 4})
    # weathered bottom rim and moss at the foot
    ring(mb, 0, 2.2, 0, 22.3, 2.2, (0, 1, 0), 'wood_dark', dark, {'segs': 20, 'tubes': 5})
    moss_patch(mb, -10, 2.8, 16, 8.6, 6.0, (0.8, 0.94, 0.6), 61, n=2)
    moss_patch(mb, 14, 2.4, -12, 7.0, 5.2, (0.78, 0.92, 0.56), 62, n=2)
    return mb


def build_crate():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.95)
    wood_hi = mul_col(WOOD_TINT, 1.04)
    dark = mul_col(WOOD_DARK_TINT, 0.9)
    iron = mul_col(IRON_DARK_TINT, 0.86)
    # box body (0..44)
    rbox(mb, 0, 22, 0, 54, 44, 50, 'wood', wood, {'round': 0.28, 'seg': 2, 'noise': 0.8, 'seed': 1,
        'col_top': wood_hi, 'col_bot': mul_col(wood, 0.8)})
    # plank seams: vertical slats on front and sides
    for sx in (-15.5, 0, 15.5):
        rbox(mb, sx, 22, 25.2, 3.2, 38, 1.4, 'wood_dark', dark, {'round': 0.4, 'seg': 1, 'seed': 3 + int(sx + 20)})
    for side in (-1, 1):
        for sz in (-13.5, 0, 13.5):
            rbox(mb, side * 27.2, 22, sz, 1.4, 38, 3.2, 'wood_dark', dark, {'round': 0.4, 'seg': 1, 'seed': 6 + int(sz + 20)})
        # side handles (iron loops)
        ring(mb, side * 29.4, 31, 0, 6.8, 1.7, (1, 0, 0), 'iron', iron, {'segs': 12, 'tubes': 5})
        ball(mb, side * 28.8, 24, 0, 2.6, 2.6, 2.6, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    # iron corner straps and rivets
    for sx in (-1, 1):
        rbox(mb, sx * 19.6, 21, 25.6, 4.4, 40, 2.4, 'iron', iron, {'round': 0.24, 'seg': 1, 'seed': 11 + sx})
        studs(mb, [(sx * 19.6, 35, 27.2), (sx * 19.6, 22, 27.2), (sx * 19.6, 9, 27.2)], 1.6, 'iron', IRON_TINT, 13 + sx)
    # diagonal iron brace across the front
    pole(mb, (-21, 6, 25.8), (21, 38, 25.8), 3.4, 2.8, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'sides': 6, 'rings': 2})
    ball(mb, -21, 6, 25.8, 3.8, 3.8, 2.6, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    ball(mb, 21, 38, 25.8, 3.8, 3.8, 2.6, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    # lid lip
    rbox(mb, 0, 45.4, 0, 58, 5.2, 54, 'wood', wood_hi, {'round': 0.3, 'seg': 2, 'noise': 0.4, 'seed': 21,
        'col_top': mul_col(wood_hi, 1.05), 'col_bot': mul_col(wood, 0.84)})
    # lid straps running front to back
    for sx in (-19, 19):
        rbox(mb, sx, 47.0, 0, 4.6, 2.6, 51, 'iron', iron, {'round': 0.24, 'seg': 1, 'seed': 23 + sx})
    # iron corner caps on the lid
    for sx in (-1, 1):
        for sz in (-1, 1):
            rbox(mb, sx * 25, 44.8, sz * 24, 8.6, 8.2, 8.6, 'iron', mul_col(IRON_DARK_TINT, 0.8), {'round': 0.32, 'seg': 2, 'seed': 25 + sx * 3 + sz})
            ball(mb, sx * 25, 46.6, sz * 24, 2.6, 2.2, 2.6, 'iron', IRON_TINT, {'sides': 6, 'rings': 3})
    # golden latch plate at the front
    rbox(mb, 0, 41.0, 26.2, 13.0, 11.0, 3.4, 'gold', mul_col(GOLD_TINT, 0.96), {'round': 0.28, 'seg': 2, 'seed': 31,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(GOLD_TINT, 0.76)})
    ball(mb, 0, 41.0, 28.4, 2.2, 2.2, 1.4, 'wood_dark', (0.16, 0.11, 0.07), {'sides': 6, 'rings': 3})
    rbox(mb, 0, 46.0, 27.6, 9.6, 3.0, 2.2, 'gold', mul_col(GOLD_TINT, 1.02), {'round': 0.35, 'seg': 1, 'seed': 32})
    studs(mb, [(-4.4, 37.8, 27.6), (4.4, 37.8, 27.6)], 1.5, 'gold', GOLD_BRIGHT_TINT, 33)
    # weathered stencils painted on the front planks
    for i, (sx, sy, sw) in enumerate(((-9, 16, 10), (9, 16, 10), (0, 30, 13))):
        rbox(mb, sx, sy, 26.4, sw, 1.3, 1.2, 'paint', (0.36, 0.24, 0.14), {'round': 0.4, 'seg': 1, 'seed': 34 + i})
    # moss and grass at the base
    moss_patch(mb, -24, 4.2, 20, 10, 8, (0.8, 0.94, 0.6), 41, n=3)
    moss_patch(mb, 26, 4.0, -18, 8, 6.6, (0.8, 0.94, 0.6), 42, n=2)
    moss_patch(mb, 0, 47.6, -10, 14, 8, (0.8, 0.94, 0.6), 43, n=2)
    tuft(mb, -30, 3, 22, 8.4, (0.84, 1.0, 0.72), 44, 4)
    tuft(mb, 29, 3, -22, 7.6, (0.84, 1.0, 0.72), 45, 4)
    flower(mb, 30, 3, 22, 8.2, (1.0, 0.9, 0.66), 46)
    return mb


def build_keycache_base():
    mb = MB()
    stone = STONE_PALE_TINT
    stone_d = mul_col(STONE_TINT, 0.82)
    gold = mul_col(GOLD_TINT, 0.96)
    wood_gold = (0.94, 0.78, 0.42)
    # stepped round dais
    lathe(mb, 0, 0, [(0, 32.0, 0.84), (3.5, 29.0, 0.92), (8.0, 25.0, 1.0)], 18, 'stone_pale', stone)
    disc(mb, 0, 8.2, 0, 24.8, 'stone_pale', mul_col(stone, 0.92), sides=18)
    ring(mb, 0, 3.4, 0, 29.4, 2.0, (0, 1, 0), 'stone_pale', mul_col(stone, 1.04), {'segs': 18, 'tubes': 5})
    # small golden chest body (spans y 9..33)
    rbox(mb, 0, 21, 0, 40, 24, 28, 'wood', wood_gold, {'round': 0.24, 'seg': 2, 'noise': 0.4, 'seed': 1,
        'col_top': mul_col(wood_gold, 1.1), 'col_bot': mul_col(wood_gold, 0.8)})
    # golden rim frame at the opening
    rrect_frame(mb, 0, 32.0, 0, 42, 30, 3.2, 3.0, 'gold', gold, {'seed': 2})
    # front trim, lock and straps
    rbox(mb, 0, 27.6, 14.2, 37, 3.2, 2.2, 'gold', mul_col(GOLD_TINT, 1.02), {'round': 0.32, 'seg': 1, 'seed': 3,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': gold})
    rbox(mb, 0, 21.0, 14.8, 13, 13, 3.4, 'gold', mul_col(GOLD_TINT, 0.98), {'round': 0.3, 'seg': 2, 'seed': 4})
    ball(mb, 0, 21.6, 17.4, 2.4, 2.4, 1.4, 'wood_dark', (0.18, 0.12, 0.07), {'sides': 6, 'rings': 3})
    rbox(mb, 0, 19.2, 17.4, 1.7, 4.4, 1.4, 'wood_dark', (0.18, 0.12, 0.07), {'round': 0.4, 'seg': 1})
    for sx in (-1, 1):
        rbox(mb, sx * 13.2, 20.6, 14.6, 3.6, 23, 2.2, 'gold', mul_col(GOLD_TINT, 0.9), {'round': 0.26, 'seg': 1, 'seed': 5 + sx})
        studs(mb, [(sx * 13.2, 29.6, 16.2), (sx * 13.2, 22.6, 16.2), (sx * 13.2, 11.8, 16.2)], 1.4, 'gold', GOLD_BRIGHT_TINT, 7 + sx)
        rbox(mb, sx * 20.2, 20.6, -2, 2.2, 23, 4.2, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.24, 'seg': 1, 'seed': 9 + sx})
    # dark interior and gold heap inside
    rbox(mb, 0, 30.2, 0, 35, 1.3, 24, 'wood_dark', (0.28, 0.19, 0.1), {'round': 0.3, 'seg': 1, 'seed': 11})
    rbox(mb, 0, 24.5, -13.2, 35, 13, 1.2, 'wood_dark', (0.23, 0.15, 0.08), {'round': 0.2, 'seg': 1})
    heap = [(-5, 31.4, -1, 8.6, 2.4, 7.2, 1.0), (5, 31.6, 2, 7.8, 2.2, 6.8, 0.94), (0, 32.2, 3, 5.4, 2.0, 4.8, 1.1),
            (-9, 31.2, 6, 4.4, 1.8, 4.0, 0.88)]
    for i, (gx, gy, gz, rx, ry, rz, cf) in enumerate(heap):
        ball(mb, gx, gy, gz, rx, ry, rz, 'gold', mul_col(GOLD_TINT, cf), {'sides': 10, 'rings': 4,
            'col_top': GOLD_BRIGHT_TINT})
    for i in range(5):
        ball(mb, -10 + i * 5, 32.6, 4 - i * 1.6, 2.8, 1.1, 2.8, 'gold', GOLD_BRIGHT_TINT, {'sides': 7, 'rings': 3})
    # hinge brackets at the back edge (hinge at z = -14, y = 32)
    for sx in (-1, 1):
        rbox(mb, sx * 14.6, 31.2, -15.2, 8.6, 5.8, 4.2, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'round': 0.26, 'seg': 1, 'seed': 13 + sx})
        pole(mb, (sx * 14.6 - 3.8, 31.6, -13.9), (sx * 14.6 + 3.8, 31.6, -13.9), 2.0, 2.0, 'gold', mul_col(GOLD_TINT, 0.9), {'sides': 6, 'rings': 2})
    # stone guards flanking the chest and moss on the dais
    rock_blob(mb, -19, 11.4, 10, 5.6, 5.6, 5.4, mul_col(stone, 0.94), 21, 'stone_pale', {'sides': 7, 'rings': 4})
    rock_blob(mb, 20, 10.6, -8, 4.8, 4.8, 4.6, mul_col(stone, 0.92), 22, 'stone_pale', {'sides': 7, 'rings': 4})
    moss_patch(mb, -16, 9.6, -12, 7.4, 6.0, (0.8, 0.94, 0.6), 23, n=2)
    moss_patch(mb, 17, 10.2, 10, 6.0, 5.0, (0.8, 0.94, 0.6), 24, n=2)
    tuft(mb, -23, 5.0, 17, 8.0, (0.84, 1.0, 0.72), 25, 4)
    tuft(mb, 23, 4.6, 14, 7.4, (0.84, 1.0, 0.72), 26, 4)
    flower(mb, 15, 5.2, 19, 7.8, (1.0, 0.9, 0.66), 27)
    return mb


def build_keycache_lid():
    mb = MB()
    wood_gold = (0.96, 0.8, 0.44)
    gold = mul_col(GOLD_TINT, 0.98)
    dark = mul_col(WOOD_DARK_TINT, 0.88)
    # hinge at local origin, lid extends +Z 30
    rbox(mb, 0, 5.2, 15.0, 42, 10.0, 30, 'wood', wood_gold, {'round': 0.26, 'seg': 2, 'noise': 0.3, 'seed': 1,
        'col_top': mul_col(wood_gold, 1.1), 'col_bot': mul_col(wood_gold, 0.8)})
    rbox(mb, 0, 10.4, 15.0, 38, 4.2, 24, 'wood', mul_col(wood_gold, 1.06), {'round': 0.32, 'seg': 2, 'seed': 2})
    rbox(mb, 0, 2.6, 15.0, 44, 3.2, 31, 'gold', gold, {'round': 0.26, 'seg': 2, 'seed': 3,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(gold, 0.8)})
    # golden straps and front crest
    for sx in (-1, 1):
        rbox(mb, sx * 12.4, 12.6, 15.4, 3.2, 2.2, 27, 'gold', mul_col(GOLD_TINT, 0.94), {'round': 0.3, 'seg': 1, 'seed': 5 + sx})
        studs(mb, [(sx * 12.4, 13.8, 4), (sx * 12.4, 13.8, 15), (sx * 12.4, 13.8, 26)], 1.3, 'gold', GOLD_BRIGHT_TINT, 7 + sx)
        rbox(mb, sx * 19.2, 7.4, 15.0, 2.2, 5.6, 28, 'iron', mul_col(IRON_DARK_TINT, 0.86), {'round': 0.26, 'seg': 1, 'seed': 9 + sx})
    rbox(mb, 0, 3.0, 30.6, 44, 3.8, 3.0, 'gold', mul_col(GOLD_TINT, 1.0), {'round': 0.3, 'seg': 2, 'seed': 11,
        'col_top': GOLD_BRIGHT_TINT, 'col_bot': mul_col(gold, 0.8)})
    ball(mb, 0, 13.6, 15.0, 6.8, 1.6, 5.0, 'gold', mul_col(GOLD_TINT, 0.98), {'sides': 12, 'rings': 4})
    ball(mb, 0, 14.4, 15.0, 3.6, 1.2, 2.8, 'gold', GOLD_BRIGHT_TINT, {'sides': 10, 'rings': 4})
    # latch bar at the front
    rbox(mb, 0, 3.2, 30.8, 12, 4.6, 2.4, 'iron', mul_col(IRON_DARK_TINT, 0.9), {'round': 0.3, 'seg': 1, 'seed': 13})
    studs(mb, [(-4.4, 3.4, 32.0), (4.4, 3.4, 32.0)], 1.4, 'gold', GOLD_BRIGHT_TINT, 14)
    # hinge knuckles at z = 0
    for sx in (-1, 1):
        pole(mb, (sx * 15.0 - 3.4, 0.2, 0.5), (sx * 15.0 + 3.4, 0.2, 0.5), 2.4, 2.4, 'gold', gold, {'sides': 6, 'rings': 2})
        ball(mb, sx * 15.0, 0.2, 0.5, 2.9, 2.7, 2.9, 'gold', GOLD_BRIGHT_TINT, {'sides': 6, 'rings': 3})
    return mb


def build_key_emblem():
    mb = MB()
    gold = mul_col(GOLD_TINT, 0.98)
    bright = GOLD_BRIGHT_TINT
    # vertical bow ring in the XY plane (reads as a key, twirls like a coin
    # around the shaft axis)
    ring(mb, 0, 12.0, 0, 8.6, 2.7, (0, 0, 1), 'gold', gold, {'segs': 22, 'tubes': 7})
    ring(mb, 0, 12.0, 1.9, 6.2, 1.1, (0, 0, 1), 'gold', bright, {'segs': 20, 'tubes': 4})
    ball(mb, 0, 21.4, 0, 4.2, 4.6, 4.4, 'gold', bright, {'sides': 10, 'rings': 5})
    # shaft
    pole(mb, (0, -25.0, 0), (0, 5.6, 0), 2.0, 2.9, 'gold', gold, {'sides': 8, 'rings': 5})
    ring(mb, 0, 4.4, 0, 3.6, 1.4, (0, 1, 0), 'gold', bright, {'segs': 12, 'tubes': 4})
    ring(mb, 0, -11.0, 0, 2.9, 1.2, (0, 1, 0), 'gold', bright, {'segs': 12, 'tubes': 4})
    ball(mb, 0, -27.0, 0, 3.2, 4.2, 3.2, 'gold', bright, {'sides': 8, 'rings': 4})
    # teeth projecting from the bit
    pole(mb, (0, -20.6, 0), (10.4, -20.6, 0), 2.8, 2.0, 'gold', gold, {'sides': 6, 'rings': 2})
    ball(mb, 10.8, -20.6, 0, 3.0, 2.8, 2.8, 'gold', bright, {'sides': 6, 'rings': 3})
    pole(mb, (0, -15.4, 0), (8.0, -15.4, 0), 2.5, 1.8, 'gold', gold, {'sides': 6, 'rings': 2})
    ball(mb, 8.4, -15.4, 0, 2.5, 2.4, 2.4, 'gold', bright, {'sides': 6, 'rings': 3})
    return mb


def build_journal_base():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.95)
    wood_hi = mul_col(WOOD_TINT, 1.04)
    dark = mul_col(WOOD_DARK_TINT, 0.9)
    stone = STONE_TINT
    # stone footing and timber plinth
    rbox(mb, 0, 4, 0, 48, 8, 40, 'stone', stone, {'round': 0.28, 'seg': 2, 'noise': 1.0, 'seed': 1,
        'col_top': STONE_PALE_TINT, 'col_bot': mul_col(stone, 0.76)})
    rbox(mb, 0, 11, 0, 42, 6, 34, 'wood', dark, {'round': 0.28, 'seg': 2, 'seed': 2})
    # carved pedestal shaft
    lathe(mb, 0, 0, [(14, 15.5, 0.88), (24, 13.4, 0.94), (42, 12.2, 0.98), (58, 11.6, 1.0)], 12, 'wood', wood)
    for gi in range(4):
        ga = gi * TAU / 4 + 0.4
        gx = math.cos(ga) * 13.6
        gz = math.sin(ga) * 13.6
        pole(mb, (gx, 15, gz), (gx * 0.86, 57, gz * 0.86), 1.5, 1.3, 'wood_dark', dark, {'sides': 4, 'rings': 2, 'caps': False})
    ring(mb, 0, 20.0, 0, 14.4, 1.9, (0, 1, 0), 'gold', GOLD_TINT, {'segs': 14, 'tubes': 5})
    ring(mb, 0, 50.0, 0, 12.4, 1.6, (0, 1, 0), 'gold', mul_col(GOLD_TINT, 0.92), {'segs': 14, 'tubes': 4})
    # rune panel and corner bosses on the pedestal
    rbox(mb, 0, 36.0, 12.6, 14, 18, 2.6, 'stone_dark', (0.4, 0.34, 0.28), {'round': 0.3, 'seg': 1, 'seed': 4})
    for i in range(3):
        rbox(mb, 0, 31.4 + i * 4.6, 14.2, 9.4, 1.5, 1.8, 'gold', mul_col(GOLD_BRIGHT_TINT, 0.92), {'round': 0.35, 'seg': 1, 'seed': 5 + i})
    for sx in (-1, 1):
        ball(mb, sx * 12.2, 30, 12.2, 2.6, 2.6, 2.2, 'gold', mul_col(GOLD_TINT, 0.9), {'sides': 6, 'rings': 3})
    # lectern top desk with rounded lip and book rests
    rbox(mb, 0, 61.0, 0, 44, 6.0, 32, 'wood', wood_hi, {'round': 0.28, 'seg': 2, 'noise': 0.4, 'seed': 8,
        'col_top': mul_col(wood_hi, 1.05), 'col_bot': mul_col(wood, 0.82)})
    rbox(mb, 0, 63.6, 0, 46, 1.6, 33, 'gold', mul_col(GOLD_TINT, 0.92), {'round': 0.3, 'seg': 1, 'seed': 9})
    for sx in (-1, 1):
        rbox(mb, sx * 9.4, 63.4, -9.4, 3.4, 2.4, 3.6, 'wood_dark', dark, {'round': 0.35, 'seg': 1, 'seed': 11 + sx})
    # scroll shelf pegs and a ribbon
    pole(mb, (0, 58, 14), (0, 47, 16), 1.4, 1.1, 'cloth', mul_col(CLOTH_TINT, 0.92), {'sides': 5, 'rings': 2})
    ball(mb, 0, 46.2, 16, 2.0, 2.4, 2.0, 'cloth', mul_col(CLOTH_TINT, 0.8), {'sides': 5, 'rings': 3})
    # moss, ivy, rocks, tufts
    moss_patch(mb, -13, 8.2, 13, 8, 6, (0.8, 0.94, 0.6), 21, n=2)
    moss_patch(mb, 15, 60.8, -9, 9, 6, (0.8, 0.94, 0.6), 22, n=2)
    ivy_patch(mb, [(-14.6, 46, 6), (-14.2, 36, 8), (-13.4, 24, 6)], (0.66, 0.86, 0.48), 23, r=2.8)
    rock_blob(mb, -22, 6.4, 15, 6.2, 5.2, 5.6, stone, 24, 'stone', {'sides': 6, 'rings': 4})
    rock_blob(mb, 20, 6.0, -14, 5.4, 4.6, 5.0, mul_col(stone, 0.94), 25, 'stone', {'sides': 6, 'rings': 4})
    tuft(mb, -25, 2.6, 12, 8.6, (0.84, 1.0, 0.72), 26, 4)
    tuft(mb, 24, 2.6, -10, 7.6, (0.84, 1.0, 0.72), 27, 4)
    flower(mb, 25, 2.6, 14, 8.0, (1.0, 0.9, 0.66), 28)
    flower(mb, -22, 2.6, -15, 7.6, (0.98, 0.86, 0.76), 29)
    return mb


def build_journal_book():
    mb = MB()
    leather = (0.84, 0.4, 0.3)
    leather_hi = (0.92, 0.5, 0.38)
    leather_d = (0.62, 0.26, 0.2)
    cream = (0.98, 0.93, 0.82)
    ink = (0.24, 0.17, 0.11)
    gold = mul_col(GOLD_TINT, 0.96)
    # leather cover (lower board)
    rbox(mb, 0, 64.4, 0, 32, 3.2, 26, 'leather', leather, {'round': 0.32, 'seg': 2, 'noise': 0.4, 'seed': 1,
        'col_top': leather_hi, 'col_bot': leather_d})
    # page block
    rbox(mb, 0, 66.8, 0, 28.6, 4.2, 22.6, 'cloth', cream, {'round': 0.3, 'seg': 2, 'noise': 0.3, 'seed': 2,
        'col_top': mul_col(cream, 1.03), 'col_bot': mul_col(cream, 0.84)})
    # upper cover board
    rbox(mb, 0, 68.4, 0, 31.6, 1.6, 25.6, 'leather', leather, {'round': 0.3, 'seg': 2, 'seed': 3,
        'col_top': leather_hi, 'col_bot': leather_d})
    # page lines of ink on the open pages
    for i in range(5):
        lz = -8.2 + i * 4.0
        w = 17.6 if i % 3 != 2 else 13.4
        rbox(mb, 0, 69.3, lz, w, 0.7, 1.25, 'paint', ink, {'round': 0.4, 'seg': 1, 'seed': 4 + i})
    # spine along X at the back (z ~ -12.4) with raised gold bands
    pole(mb, (-16.2, 66.4, -12.4), (16.2, 66.4, -12.4), 2.9, 2.9, 'leather', leather_d, {'sides': 8, 'rings': 3})
    ball(mb, -16.4, 66.4, -12.4, 2.6, 3.4, 2.6, 'leather', leather, {'sides': 6, 'rings': 3})
    ball(mb, 16.4, 66.4, -12.4, 2.6, 3.4, 2.6, 'leather', leather, {'sides': 6, 'rings': 3})
    for sx in (-9, 0, 9):
        ring(mb, sx, 66.4, -12.4, 3.3, 1.1, (1, 0, 0), 'gold', gold, {'segs': 10, 'tubes': 4})
    # gold corner trim on the cover boards
    for sx in (-1, 1):
        for sz in (-1, 1):
            rbox(mb, sx * 14.4, 68.4, sz * 11.4, 4.2, 1.4, 4.2, 'gold', gold, {'round': 0.34, 'seg': 1, 'seed': 12 + sx * 2 + sz})
    # wax seal and ribbon hanging off the front edge
    pole(mb, (9.6, 64.2, 21.4), (12.0, 58.2, 23.6), 1.8, 1.4, 'cloth', (0.84, 0.26, 0.22), {'sides': 5, 'rings': 3})
    ball(mb, 12.4, 56.6, 24.0, 4.4, 3.8, 2.2, 'paint', (0.86, 0.2, 0.2), {'sides': 10, 'rings': 4,
        'col_top': (0.98, 0.4, 0.34), 'col_bot': (0.62, 0.12, 0.12)})
    ring(mb, 12.4, 56.6, 24.6, 3.4, 1.1, (0, 0, 1), 'gold', gold, {'segs': 10, 'tubes': 4})
    ball(mb, 12.4, 56.6, 25.0, 1.6, 1.8, 1.2, 'gold', GOLD_BRIGHT_TINT, {'sides': 6, 'rings': 3})
    # bookmark ribbon hanging from the back of the pages
    pole(mb, (-13.6, 63.8, -4), (-17.4, 55.6, -5.4), 1.5, 1.1, 'cloth', mul_col(GOLD_TINT, 0.86), {'sides': 5, 'rings': 3})
    ball(mb, -17.6, 55.0, -5.5, 2.0, 2.4, 1.8, 'cloth', mul_col(GOLD_TINT, 0.8), {'sides': 5, 'rings': 3})
    # candle in an iron dish at the corner of the lectern (16, 62.5..69, -8)
    disc(mb, 16, 64.6, -8, 5.4, 'gold', gold, sides=12)
    ring(mb, 16, 65.2, -8, 5.2, 1.4, (0, 1, 0), 'iron', mul_col(IRON_DARK_TINT, 0.86), {'segs': 12, 'tubes': 4})
    pole(mb, (16, 65.4, -8), (16, 70.2, -8), 3.2, 2.8, 'cloth', cream, {'sides': 8, 'rings': 3,
        'col_a': mul_col(cream, 0.88), 'col_b': mul_col(cream, 1.04)})
    ball(mb, 16.3, 70.4, -8, 3.4, 1.6, 3.2, 'cloth', mul_col(cream, 1.02), {'sides': 8, 'rings': 3})
    pole(mb, (17.6, 69.6, -7.2), (18.2, 66.2, -6.8), 1.3, 1.0, 'cloth', mul_col(cream, 1.0), {'sides': 5, 'rings': 2})
    ball(mb, 16.2, 72.2, -8, 3.4, 5.4, 3.4, 'paint', (1.0, 0.72, 0.3), {'sides': 8, 'rings': 5,
        'col_top': (1.0, 0.9, 0.56), 'col_bot': (0.92, 0.5, 0.2)})
    ball(mb, 16.2, 73.0, -8, 2.0, 3.4, 2.0, 'paint', (1.0, 0.95, 0.72), {'sides': 6, 'rings': 4})
    return mb


def build_crystal_shrine_base():
    mb = MB()
    stone = mul_col(STONE_TINT, 1.0)
    pale = STONE_PALE_TINT
    dark = mul_col(STONE_TINT, 0.76)
    # round stepped dais
    lathe(mb, 0, 0, [(0, 43, 0.84), (3.0, 40, 0.92), (8.4, 35.5, 0.98)], 20, 'stone', pale)
    disc(mb, 0, 8.6, 0, 34.6, 'stone_pale', mul_col(pale, 0.94), sides=20)
    ring(mb, 0, 3.0, 0, 40.4, 2.4, (0, 1, 0), 'stone_pale', pale, {'segs': 20, 'tubes': 5})
    # carved pedestal shaft
    lathe(mb, 0, 0, [(10, 14.6, 0.88), (14, 13.4, 0.94), (21, 11.6, 1.0)], 14, 'stone', mul_col(stone, 0.96))
    ring(mb, 0, 17.0, 0, 13.8, 2.0, (0, 1, 0), 'stone', pale, {'segs': 14, 'tubes': 4})
    ring(mb, 0, 25.6, 0, 12.4, 2.2, (0, 1, 0), 'gold', mul_col(GOLD_TINT, 0.95), {'segs': 14, 'tubes': 5})
    # rune bands and fluting grooves on the pedestal
    for gi in range(6):
        ga = gi * TAU / 6 + 0.3
        gx = math.cos(ga) * 12.8
        gz = math.sin(ga) * 12.8
        pole(mb, (gx, 11, gz), (gx * 0.9, 20, gz * 0.9), 1.4, 1.2, 'stone_dark', mul_col(stone, 0.74),
             {'sides': 4, 'rings': 2, 'caps': False})
    for i in range(4):
        ga = i * TAU / 4 + 0.5
        ball(mb, math.cos(ga) * 12.1, 20.4, math.sin(ga) * 12.1, 2.8, 4.2, 2.8, 'paint', mul_col(GOLD_BRIGHT_TINT, 0.92),
             {'sides': 6, 'rings': 3})
    # flaring stone bowl
    lathe(mb, 0, 0, [(26, 13, 0.86), (30, 15.8, 0.93), (35.2, 18.4, 1.0)], 16, 'stone', mul_col(stone, 0.92))
    ring(mb, 0, 35.0, 0, 18.8, 2.6, (0, 1, 0), 'stone_pale', pale, {'segs': 16, 'tubes': 5})
    ring(mb, 0, 38.6, 0, 18.2, 2.2, (0, 1, 0), 'gold', mul_col(GOLD_TINT, 0.96), {'segs': 16, 'tubes': 5})
    disc(mb, 0, 37.2, 0, 15.6, 'stone_dark', mul_col(dark, 0.92), sides=16)
    # glowing basin disc sitting in the bowl (picks up the shrine buff tint)
    ball(mb, 0, 39.4, 0, 9.4, 2.4, 9.4, 'crystal', (1.0, 0.97, 0.9), {'sides': 12, 'rings': 5})
    # small embedded crystal nodes around the bowl lip
    for i in range(4):
        a = i * TAU / 4 + 0.8
        crystal(mb, math.cos(a) * 18.6, 34.4, math.sin(a) * 18.6, 2.2, 8.6, (1.0, 0.96, 0.88), 30 + i,
                tilt=(0.2 * math.sin(a), 0.2 * math.cos(a)), sides=5)
    # carved moss and rock dressing around the dais
    for i in range(5):
        a = i * TAU / 5 + 0.4
        mx = math.cos(a) * 30
        mz = math.sin(a) * 30
        rock_blob(mb, mx, 9.6, mz, 7.4, 6.4, 6.8, mul_col(stone, 0.92 + 0.06 * (i % 2)), 41 + i, 'stone', {'sides': 7, 'rings': 4})
        moss_patch(mb, mx, 6.4 + 5.0 * (i % 2), mz, 8.0, 6.4, (0.8, 0.94, 0.6), 51 + i, n=2)
    for i in range(4):
        a = i * TAU / 4 + 1.0
        tx = math.cos(a) * 45
        tz = math.sin(a) * 45
        tuft(mb, tx, 2.4, tz, 8.4, (0.84, 1.0, 0.72), 61 + i, 4)
    flower(mb, 30, 3.0, 30, 8.2, (1.0, 0.9, 0.66), 65)
    flower(mb, -32, 3.0, -28, 7.8, (0.98, 0.86, 0.76), 66)
    return mb


def build_crystal_cluster():
    mb = MB()
    white = (1.0, 1.0, 1.0)
    # main tall crystal and surrounding blooms rooted in the bowl (local y ~ 30..34)
    main = [(0, 30.0, 0, 11.5, 42, 0.08, 0.06, 7, 1.0),
            (-11.5, 30.6, 4.5, 7.6, 26, 0.2, -0.24, 6, 0.94),
            (10.6, 30.8, -5.0, 8.0, 29, 0.16, 0.28, 6, 0.97),
            (2.4, 30.2, 10.6, 5.8, 19, 0.32, 0.1, 5, 0.92),
            (-3.6, 30.6, -10.2, 6.2, 22, 0.26, -0.14, 5, 0.95),
            (14.6, 30.4, 6.4, 4.6, 15, 0.3, 0.36, 5, 0.9),
            (-15.6, 30.2, -2.6, 4.8, 17, 0.24, -0.38, 5, 0.91),
            (-6.4, 30.4, 12.8, 4.2, 13, 0.38, -0.08, 5, 0.9)]
    for i, (cx, cy, cz, r, h, tx, tz, sides, cf) in enumerate(main):
        crystal(mb, cx, cy, cz, r, h, mul_col(white, cf), 71 + i, tilt=(tx, tz), sides=sides, cell='crystal',
                base_factor=0.48, opts={'twist': 0.3 + i * 0.25})
    # glowing core orb nested at the root
    ball(mb, 0, 32.0, 0, 8.0, 5.2, 8.0, 'crystal', white, {'sides': 12, 'rings': 5})
    # floating shards drifting around the bloom
    shards = [(17.4, 46, 4.0, 2.6, 8.4, 0.3, 0.4), (-18.0, 52, -5.4, 2.4, 7.8, 0.2, -0.5),
              (6.2, 62, 9.4, 2.2, 7.2, 0.36, 0.3), (-7.4, 64, -8.2, 2.0, 6.4, 0.3, -0.36),
              (12.6, 70, -2.4, 1.8, 5.6, 0.26, 0.44)]
    for i, (cx, cy, cz, r, h, tx, tz) in enumerate(shards):
        crystal(mb, cx, cy, cz, r, h, mul_col(white, 0.96 + 0.04 * (i % 2)), 91 + i, tilt=(tx, tz), sides=5,
                cell='crystal', base_factor=0.28, tip_factor=0.12, opts={'twist': 0.6 + i * 0.3})
        ball(mb, cx, cy - 0.6, cz, r * 1.5, 1.6, r * 1.5, 'crystal', mul_col(white, 0.9), {'sides': 7, 'rings': 3})
    return mb


# =====================================================================
#  Model table
# =====================================================================


# =====================================================================
#  AAA Home-Grown Dungeon & World Props (Chests, Portal, Waystone,
#  Gravestone, River-Stone Campfire)
# =====================================================================

def _curved_chest_lid_arch(mb, y_base, half_w, half_d, arch_h, segs, cell, col, col_top, seed=1):
    """Smooth barrel-vaulted curved chest lid (extruded along X, arched across Z)."""
    # Build curved barrel shell: segs quads across Z-arch, with solid curved end-caps.
    pts = []
    for i in range(segs + 1):
        t = i / segs  # 0..1 from back (-half_d) to front (+half_d)
        ang = math.pi * (1.0 - t)  # pi -> 0
        z = math.cos(ang) * (-half_d)
        y = y_base + math.sin(ang) * arch_h
        pts.append((y, z, t))

    # Extruded barrel shell along X in 4 strips for subtle plank shading
    x_steps = 4
    ring_verts = []
    for xi in range(x_steps + 1):
        xf = xi / x_steps
        x = -half_w + xf * (2.0 * half_w)
        row = []
        for i, (y, z, t) in enumerate(pts):
            # Subtle crown tint
            s_top = math.sin(math.pi * t)
            c = tuple(col[k] * (1.0 - 0.55 * s_top) + col_top[k] * (0.55 * s_top) for k in range(3))
            uv = cell_uv(cell, xf, t)
            v = mb.vert(x, y, z, uv, c)
            row.append(v)
        ring_verts.append(row)

    for xi in range(x_steps):
        for i in range(segs):
            a = ring_verts[xi][i]
            b = ring_verts[xi + 1][i]
            c = ring_verts[xi + 1][i + 1]
            d = ring_verts[xi][i + 1]
            mb.tri(a, c, b)
            mb.tri(a, d, c)

    # Solid curved end-caps at x = -half_w and x = +half_w
    for side in (-1, 1):
        x = side * half_w
        n_dir = (float(side), 0.0, 0.0)
        c_uv = cell_uv(cell, 0.5, 0.5)
        c_v = mb.vert(x, y_base, 0.0, c_uv, mul_col(col, 0.88), flat=n_dir)
        edge_vs = []
        for y, z, t in pts:
            uv = cell_uv(cell, t, 0.15 + 0.7 * (1.0 - (y - y_base) / max(arch_h, 1.0)))
            edge_vs.append(mb.vert(x, y, z, uv, mul_col(col, 0.92), flat=n_dir))
        for i in range(segs):
            if side > 0:
                mb.tri(c_v, edge_vs[i], edge_vs[i + 1])
            else:
                mb.tri(c_v, edge_vs[i + 1], edge_vs[i])


def _curved_lid_strap(mb, cx, y_base, half_d, arch_h, width, thick, segs, cell, col, col_top, add_studs=True, stud_cell=None, stud_col=None, seed=1):
    """Curved metal strap hugging a barrel-vaulted lid, with optional rivets."""
    hw = width * 0.5
    inner_r = []
    outer_r = []
    for i in range(segs + 1):
        t = i / segs
        ang = math.pi * (1.0 - t)
        nz = -math.cos(ang)
        ny = math.sin(ang)
        z0 = nz * half_d
        y0 = y_base + ny * arch_h
        z1 = nz * (half_d + thick)
        y1 = y_base + ny * (arch_h + thick)
        inner_r.append((y0, z0, t))
        outer_r.append((y1, z1, t))

    # Build top face + left/right side faces of the curved strap
    for i in range(segs):
        y0a, z0a, ta = inner_r[i]
        y0b, z0b, tb = inner_r[i + 1]
        y1a, z1a, _ = outer_r[i]
        y1b, z1b, _ = outer_r[i + 1]
        s_top = math.sin(math.pi * 0.5 * (ta + tb))
        c = tuple(col[k] * (1.0 - 0.5 * s_top) + col_top[k] * (0.5 * s_top) for k in range(3))
        # Outer curved surface
        v0 = mb.vert(cx - hw, y1a, z1a, cell_uv(cell, 0.1, ta), c)
        v1 = mb.vert(cx + hw, y1a, z1a, cell_uv(cell, 0.9, ta), c)
        v2 = mb.vert(cx + hw, y1b, z1b, cell_uv(cell, 0.9, tb), c)
        v3 = mb.vert(cx - hw, y1b, z1b, cell_uv(cell, 0.1, tb), c)
        mb.tri(v0, v2, v1)
        mb.tri(v0, v3, v2)
        # Side faces
        for sx in (-1, 1):
            x = cx + sx * hw
            n_dir = (float(sx), 0.0, 0.0)
            cs = mul_col(c, 0.82)
            s0 = mb.vert(x, y0a, z0a, cell_uv(cell, 0.2, ta), cs, flat=n_dir)
            s1 = mb.vert(x, y1a, z1a, cell_uv(cell, 0.8, ta), cs, flat=n_dir)
            s2 = mb.vert(x, y1b, z1b, cell_uv(cell, 0.8, tb), cs, flat=n_dir)
            s3 = mb.vert(x, y0b, z0b, cell_uv(cell, 0.2, tb), cs, flat=n_dir)
            if sx > 0:
                mb.tri(s0, s1, s2)
                mb.tri(s0, s2, s3)
            else:
                mb.tri(s0, s2, s1)
                mb.tri(s0, s3, s2)

    if add_studs:
        sc = stud_cell or cell
        scol = stud_col or col_top
        pts = []
        for frac in (0.14, 0.34, 0.5, 0.66, 0.86):
            ang = math.pi * (1.0 - frac)
            sz = -math.cos(ang) * (half_d + thick + 0.9)
            sy = y_base + math.sin(ang) * (arch_h + thick + 0.9)
            pts.append((cx, sy, sz))
        studs(mb, pts, 1.55, sc, scol, seed)


def _gem_inlay(mb, cx, cy, cz, r, h, gem_col, bezel_col=GOLD_BRIGHT_TINT, tilt=(0.0, 0.0)):
    """Faceted gem in a raised gold bezel setting."""
    ball(mb, cx, cy, cz, r * 1.28, r * 0.65, r * 1.28, 'gold', bezel_col, {'sides': 8, 'rings': 3})
    crystal(mb, cx, cy - h * 0.15, cz, r, h, gem_col, seed=7, tilt=tilt, sides=6, cell='crystal',
            base_factor=0.65, tip_factor=0.05)


def build_chest_iron():
    """Curved iron-banded oak chest with ornate brass clasp (zero blocky boxes)."""
    mb = MB()
    oak = mul_col(WOOD_TINT, 0.94)
    oak_hi = mul_col(WOOD_TINT, 1.08)
    oak_dark = mul_col(WOOD_DARK_TINT, 0.86)
    iron = mul_col(IRON_DARK_TINT, 0.86)
    iron_hi = mul_col(IRON_TINT, 0.98)
    brass = mul_col(GOLD_TINT, 0.92)
    brass_hi = GOLD_BRIGHT_TINT

    # Sculpted chamfered cobble plinth + moss
    rbox(mb, 0, 3.0, 0, 76, 6.0, 56, 'stone', mul_col(STONE_TINT, 0.9),
         {'round': 0.34, 'seg': 2, 'noise': 0.9, 'seed': 41,
          'col_top': mul_col(STONE_TINT, 1.04), 'col_bot': mul_col(STONE_TINT, 0.72)})
    moss_patch(mb, -32, 3.2, 22, 8.5, 7.0, (0.76, 0.92, 0.56), 42, n=2)
    moss_patch(mb, 33, 3.2, -21, 8.0, 6.5, (0.76, 0.92, 0.56), 43, n=2)

    # Tapered oak chest body (3 flared horizontal oak courses for organic taper)
    courses = [
        (11.5, 62.0, 12.0, 44.0, mul_col(oak, 0.86)),
        (23.5, 65.0, 13.0, 46.5, oak),
        (35.5, 68.0, 12.5, 49.0, oak_hi),
    ]
    for idx, (cy, sx, sy, sz, col) in enumerate(courses):
        rbox(mb, 0, cy, 0, sx, sy, sz, 'wood', col,
             {'round': 0.24, 'seg': 2, 'noise': 0.45, 'seed': 50 + idx,
              'col_top': mul_col(col, 1.06), 'col_bot': mul_col(col, 0.84)})
    # Recessed dark oak plank seam grooves front/back/sides
    for gy in (17.5, 29.5):
        rbox(mb, 0, gy, 24.4, 58, 1.8, 1.4, 'wood_dark', oak_dark, {'round': 0.35, 'seg': 1})
        rbox(mb, 0, gy, -24.4, 58, 1.8, 1.4, 'wood_dark', oak_dark, {'round': 0.35, 'seg': 1})
        for sx in (-1, 1):
            rbox(mb, sx * 33.4, gy, 0, 1.4, 1.8, 41, 'wood_dark', oak_dark, {'round': 0.35, 'seg': 1})

    # Forged iron vertical corner pilasters & center-side straps with rivets
    for sx in (-1, 1):
        for sz in (-1, 1):
            rbox(mb, sx * 31.8, 24.0, sz * 23.0, 6.8, 37.0, 6.8, 'iron', iron,
                 {'round': 0.32, 'seg': 2, 'seed': 60 + sx * 2 + sz, 'col_top': iron_hi, 'col_bot': mul_col(iron, 0.72)})
            studs(mb, [(sx * 32.0, 10.0, sz * 26.2), (sx * 32.0, 24.0, sz * 26.2), (sx * 32.0, 38.0, sz * 26.2)],
                  1.5, 'iron', iron_hi, 65)
        # Front & back vertical iron bands
        rbox(mb, sx * 19.0, 24.0, 24.8, 5.2, 36.5, 2.8, 'iron', iron, {'round': 0.28, 'seg': 1, 'col_top': iron_hi})
        rbox(mb, sx * 19.0, 24.0, -24.8, 5.2, 36.5, 2.8, 'iron', iron, {'round': 0.28, 'seg': 1, 'col_top': iron_hi})
        studs(mb, [(sx * 19.0, 11.0, 26.5), (sx * 19.0, 24.0, 26.5), (sx * 19.0, 36.5, 26.5)],
              1.6, 'iron', iron_hi, 70 + sx)
        # Forged side carry rings
        rbox(mb, sx * 34.8, 25.0, 0, 3.0, 8.5, 8.5, 'iron', iron_hi, {'round': 0.35, 'seg': 1})
        ring(mb, sx * 36.4, 21.0, 0, 5.4, 1.45, axis=(1.0, 0.0, 0.0), cell='iron', col=iron_hi, opts={'segs': 14, 'tubes': 6})

    # Forged iron rim collar between body and curved lid
    rrect_frame(mb, 0, 41.6, 0, 71.0, 51.5, 4.2, 4.2, 'iron', iron, {'seed': 74})

    # True curved barrel-vaulted oak lid
    _curved_chest_lid_arch(mb, y_base=42.8, half_w=33.5, half_d=24.8, arch_h=17.5, segs=12,
                           cell='wood', col=oak, col_top=oak_hi, seed=76)
    # Curved iron straps wrapping over the barrel-vaulted lid (2 side + 2 inner + center ridge)
    for sx in (-31.0, -19.0, 19.0, 31.0):
        w_strap = 4.6 if abs(sx) > 25 else 5.2
        _curved_lid_strap(mb, sx, y_base=42.8, half_d=24.8, arch_h=17.5, width=w_strap, thick=2.1,
                          segs=12, cell='iron', col=iron, col_top=iron_hi, add_studs=True, seed=80 + int(sx))

    # Ornate brass clasp, heraldic escutcheon & hinged hasp
    rbox(mb, 0, 33.5, 25.6, 17.5, 19.0, 3.8, 'gold', brass,
         {'round': 0.36, 'seg': 2, 'seed': 90, 'col_top': brass_hi, 'col_bot': mul_col(brass, 0.74)})
    rbox(mb, 0, 33.5, 27.6, 10.5, 12.0, 1.8, 'gold', brass_hi, {'round': 0.4, 'seg': 2})
    # Sculpted keyhole
    ball(mb, 0, 35.0, 28.6, 2.3, 2.3, 1.4, 'wood_dark', (0.14, 0.10, 0.07), {'sides': 8, 'rings': 3})
    rbox(mb, 0, 30.8, 28.6, 1.6, 4.6, 1.4, 'wood_dark', (0.14, 0.10, 0.07), {'round': 0.4, 'seg': 1})
    # Curved brass hasp wrapping from lid crest over front lip
    _curved_lid_strap(mb, 0.0, y_base=42.8, half_d=25.0, arch_h=17.5, width=6.4, thick=2.4,
                      segs=10, cell='gold', col=brass, col_top=brass_hi, add_studs=True, seed=92)
    rbox(mb, 0, 41.2, 26.8, 8.8, 9.6, 2.6, 'gold', brass_hi, {'round': 0.36, 'seg': 2})
    studs(mb, [(-6.6, 39.2, 27.6), (6.6, 39.2, 27.6), (-6.6, 27.8, 27.6), (6.6, 27.8, 27.6)],
          1.45, 'gold', brass_hi, 94)

    # Forged rear hinge knuckles
    for sx in (-1, 1):
        pole(mb, (sx * 19.0 - 4.5, 42.6, -25.4), (sx * 19.0 + 4.5, 42.6, -25.4), 2.8, 2.8, 'iron', iron_hi, {'sides': 8, 'rings': 2})
    return mb


def build_chest_legendary():
    """Ornate gilded oak & gold legendary chest with curved lid, brass clasp & gem inlays."""
    mb = MB()
    oak = mul_col(WOOD_DARK_TINT, 0.92)
    oak_hi = mul_col(WOOD_TINT, 0.96)
    gold = mul_col(GOLD_TINT, 0.98)
    gold_hi = GOLD_BRIGHT_TINT
    ruby = (1.0, 0.18, 0.24)
    sapphire = (0.24, 0.56, 1.0)
    emerald = (0.20, 0.94, 0.52)

    # Stepped carved marble-and-gold dais
    rbox(mb, 0, 3.0, 0, 82, 6.0, 60, 'stone_pale', mul_col(STONE_PALE_TINT, 0.94),
         {'round': 0.34, 'seg': 2, 'seed': 101, 'col_top': STONE_PALE_TINT, 'col_bot': mul_col(STONE_TINT, 0.78)})
    rbox(mb, 0, 7.2, 0, 74, 3.4, 53, 'gold', gold, {'round': 0.32, 'seg': 2, 'col_top': gold_hi})
    # Sculpted corner scroll feet
    for sx in (-1, 1):
        for sz in (-1, 1):
            ball(mb, sx * 32.0, 8.8, sz * 23.0, 5.4, 4.6, 5.4, 'gold', gold_hi, {'sides': 10, 'rings': 4})

    # Tapered rich mahogany-oak body
    courses = [
        (15.0, 64.0, 12.0, 45.0, mul_col(oak, 0.88)),
        (27.0, 67.5, 13.0, 48.0, oak),
        (39.0, 71.0, 12.5, 50.5, oak_hi),
    ]
    for idx, (cy, sx, sy, sz, col) in enumerate(courses):
        rbox(mb, 0, cy, 0, sx, sy, sz, 'wood_dark', col,
             {'round': 0.26, 'seg': 2, 'noise': 0.35, 'seed': 110 + idx,
              'col_top': mul_col(col, 1.08), 'col_bot': mul_col(col, 0.84)})

    # Ornate hammered gold corner pilasters & filigree frames
    for sx in (-1, 1):
        for sz in (-1, 1):
            rbox(mb, sx * 33.4, 27.5, sz * 24.0, 7.4, 38.0, 7.4, 'gold', gold,
                 {'round': 0.34, 'seg': 2, 'col_top': gold_hi, 'col_bot': mul_col(gold, 0.76)})
            ball(mb, sx * 34.4, 45.6, sz * 24.8, 3.6, 3.6, 3.6, 'gold', gold_hi, {'sides': 8, 'rings': 4})
        # Front & back ornate gold ribs
        rbox(mb, sx * 19.5, 27.5, 25.8, 5.6, 37.5, 3.0, 'gold', gold, {'round': 0.3, 'seg': 2, 'col_top': gold_hi})
        rbox(mb, sx * 19.5, 27.5, -25.8, 5.6, 37.5, 3.0, 'gold', gold, {'round': 0.3, 'seg': 2, 'col_top': gold_hi})
        # Gilded side lion-ring handles
        ball(mb, sx * 36.2, 28.5, 0, 3.2, 5.2, 5.2, 'gold', gold_hi, {'sides': 10, 'rings': 4})
        ring(mb, sx * 38.0, 23.5, 0, 5.8, 1.65, axis=(1.0, 0.0, 0.0), cell='gold', col=gold_hi, opts={'segs': 16, 'tubes': 7})
        # Side emerald inlays
        _gem_inlay(mb, sx * 35.8, 36.5, 0.0, 3.4, 4.4, emerald, gold_hi, tilt=(0.0, -sx * 1.35))

    # Gilded upper rim collar
    rrect_frame(mb, 0, 45.2, 0, 74.5, 53.5, 4.6, 4.6, 'gold', gold, {'seed': 120})

    # High-crowned curved barrel-vaulted lid
    _curved_chest_lid_arch(mb, y_base=46.4, half_w=35.0, half_d=25.8, arch_h=20.0, segs=14,
                           cell='wood_dark', col=oak, col_top=oak_hi, seed=122)
    # 5 ornate curved gold straps over the vaulted lid
    for sx in (-32.6, -19.5, 0.0, 19.5, 32.6):
        w_s = 6.2 if sx == 0.0 else (4.8 if abs(sx) > 25 else 5.4)
        _curved_lid_strap(mb, sx, y_base=46.4, half_d=25.8, arch_h=20.0, width=w_s, thick=2.4,
                          segs=14, cell='gold', col=gold, col_top=gold_hi, add_studs=True, seed=130 + int(sx))

    # Dorsal golden crown crest along the top ridge of the curved lid
    rbox(mb, 0, 68.0, 0, 52.0, 3.6, 4.4, 'gold', gold_hi, {'round': 0.36, 'seg': 2})
    # Crown gem inlays along the top ridge (central Ruby flanked by Sapphires & Emeralds)
    _gem_inlay(mb, 0.0, 70.2, 0.0, 5.0, 7.5, ruby, gold_hi)
    for sx in (-1, 1):
        _gem_inlay(mb, sx * 19.5, 69.2, 0.0, 3.8, 5.6, sapphire, gold_hi)
        # Front curved-lid sapphire inlays
        _gem_inlay(mb, sx * 19.5, 60.6, 19.2, 3.2, 4.4, sapphire, gold_hi, tilt=(0.72, 0.0))
        # Front body emerald inlays
        _gem_inlay(mb, sx * 26.5, 27.5, 26.4, 3.0, 4.0, emerald, gold_hi, tilt=(1.42, 0.0))

    # Ornate golden sun-crest clasp on the front with central faceted ruby
    ball(mb, 0, 36.5, 26.8, 11.5, 12.2, 3.6, 'gold', gold, {'sides': 14, 'rings': 5, 'col_top': gold_hi})
    ring(mb, 0, 36.5, 28.4, 8.2, 1.5, axis=(0.0, 0.0, 1.0), cell='gold', col=gold_hi, opts={'segs': 16, 'tubes': 6})
    _gem_inlay(mb, 0.0, 36.5, 28.8, 4.6, 5.8, ruby, gold_hi, tilt=(1.57, 0.0))
    # Sun-ray finials around clasp
    for i in range(8):
        a = i * TAU / 8.0
        ball(mb, math.cos(a) * 10.6, 36.5 + math.sin(a) * 11.0, 27.6, 2.0, 2.0, 1.8, 'gold', gold_hi, {'sides': 6, 'rings': 3})
    return mb


def build_portal_extract():
    """Carved runic stone arch with floating obelisk shards and glowing arcane ring.
    Matches archMesh anchors (~200w x 330h, top crystal y=326, side crystals x=+-78 y=240)."""
    mb = MB()
    stone = mul_col(STONE_TINT, 0.96)
    stone_hi = STONE_PALE_TINT
    stone_dk = mul_col(STONE_DARK_TINT, 0.88)
    arcane = (0.48, 0.94, 1.0)
    arcane_hi = (0.86, 1.0, 1.0)
    rune_gold = (1.0, 0.90, 0.56)

    # Stepped octagonal weathered stone threshold dais
    lathe(mb, 0, 0, [(0.0, 128.0, 0.80), (7.0, 124.0, 0.92), (10.5, 114.0, 1.0)], 12, 'stone', stone_dk)
    disc(mb, 0, 10.5, 0, 114.0, 'stone', stone, sides=12)
    rbox(mb, 0, 12.0, 0, 204.0, 5.0, 62.0, 'stone', stone, {'round': 0.25, 'seg': 2, 'noise': 0.9, 'seed': 201})

    # Twin carved fluted stone piers at x = +-78
    for side in (-1, 1):
        px = side * 78.0
        # Stepped moulded pier pedestal
        rbox(mb, px, 18.0, 0, 62.0, 14.0, 66.0, 'stone_dark', stone_dk, {'round': 0.24, 'seg': 2, 'noise': 0.8, 'seed': 204 + side})
        rbox(mb, px, 29.0, 0, 54.0, 10.0, 58.0, 'stone', stone, {'round': 0.24, 'seg': 2, 'seed': 206 + side})
        # Tapered octagonal stone shaft (y = 34..206)
        lathe(mb, px, 0, [
            (34.0, 27.0, 0.86), (62.0, 25.5, 0.94), (118.0, 24.0, 0.98),
            (178.0, 23.0, 1.02), (206.0, 24.5, 1.06)
        ], 8, 'stone', stone)
        # Carved horizontal stone bands
        for by in (78.0, 134.0, 184.0):
            rbox(mb, px, by, 0, 52.0, 9.0, 54.0, 'stone_pale', stone_hi, {'round': 0.28, 'seg': 2, 'seed': 210 + int(by)})
        # Scrolled pier capital (y = 206..228)
        rbox(mb, px, 212.0, 0, 58.0, 13.0, 62.0, 'stone_pale', stone_hi, {'round': 0.26, 'seg': 2, 'seed': 215 + side})
        rbox(mb, px, 223.0, 0, 50.0, 9.0, 54.0, 'stone', stone, {'round': 0.26, 'seg': 2, 'seed': 217 + side})
        # Carved recessed rune tablets & glowing sigils on front & back of piers
        for fz in (-1, 1):
            rbox(mb, px, 120.0, fz * 24.5, 18.0, 118.0, 4.0, 'stone_dark', stone_dk, {'round': 0.24, 'seg': 1})
            for gi, gy in enumerate((76.0, 106.0, 136.0, 166.0)):
                rnd_rune_glyph(mb, px, gy, fz * 27.2, 10.5, 17.0, arcane if gi % 2 == 0 else rune_gold,
                               seed=220 + side * 7 + gi * 3, depth=2.6, cell='paint')
        # Shoulder arcane crystal finial (y = 240)
        crystal(mb, px, 227.0, 0.0, 13.0, 32.0, arcane_hi, seed=230 + side, tilt=(0.06, -side * 0.14), sides=6)
        # Moss & cobbles at pier base
        moss_patch(mb, px - side * 12.0, 14.0, 26.0, 14.0, 11.0, (0.74, 0.92, 0.56), 235 + side, n=3)
        rock_blob(mb, px + side * 24.0, 13.0, -20.0, 11.0, 8.5, 10.0, stone_dk, 238 + side, 'stone', {'sides': 7, 'rings': 4})

    # Sculpted 13-voussoir semicircular stone arch spanning x = -78..+78, center y = 214, R = 80
    n_vous = 13
    for k in range(n_vous):
        a = math.pi * k / (n_vous - 1)
        bx = math.cos(a) * 80.0
        by = 214.0 + math.sin(a) * 80.0
        is_key = (k == n_vous // 2)
        vw = 32.0 if is_key else 25.0
        vh = 34.0 if is_key else 24.0
        vd = 54.0 if is_key else 46.0
        vcol = stone_hi if is_key else (stone if k % 2 == 0 else stone_dk)
        rbox(mb, bx, by, 0.0, vh, vw, vd, 'stone', vcol,
             {'round': 0.22, 'seg': 2, 'rz': a, 'noise': 0.7, 'seed': 240 + k,
              'col_top': stone_hi, 'col_bot': stone_dk})
        if is_key:
            rnd_rune_glyph(mb, 0.0, by, 28.0, 13.0, 18.0, rune_gold, seed=260, depth=2.8, cell='paint')
            rnd_rune_glyph(mb, 0.0, by, -28.0, 13.0, 18.0, rune_gold, seed=261, depth=2.8, cell='paint')

    # Crown arcane crystal perched above keystone (y = 326)
    crystal(mb, 0.0, 308.0, 0.0, 14.0, 38.0, arcane_hi, seed=265, tilt=(0.0, 0.04), sides=6)
    moss_patch(mb, -28.0, 294.0, 12.0, 15.0, 12.0, (0.72, 0.90, 0.54), 268, n=3)

    # Glowing arcane ring hovering inside the archway (centered at y = 160)
    ring(mb, 0.0, 160.0, 0.0, 56.0, 3.8, axis=(0.0, 0.0, 1.0), cell='crystal', col=arcane, opts={'segs': 28, 'tubes': 8})
    ring(mb, 0.0, 160.0, 0.0, 46.0, 2.2, axis=(0.0, 0.0, 1.0), cell='paint', col=arcane_hi, opts={'segs': 24, 'tubes': 6})
    # 12 glowing rune nodes around the arcane ring
    for i in range(12):
        a = i * TAU / 12.0
        rx = math.cos(a) * 51.0
        ry = 160.0 + math.sin(a) * 51.0
        ball(mb, rx, ry, 0.0, 3.2, 3.2, 3.2, 'paint', rune_gold if i % 3 == 0 else arcane_hi, {'sides': 7, 'rings': 3})

    # 6 floating runic obelisk shards hovering around the arch & piers
    shards = [
        (-116.0, 148.0, 12.0, 11.0, 48.0, (0.14, 0.22)),
        (116.0, 156.0, -10.0, 11.0, 46.0, (-0.12, -0.20)),
        (-102.0, 252.0, -14.0, 9.5, 40.0, (0.10, 0.28)),
        (102.0, 258.0, 14.0, 9.5, 42.0, (-0.10, -0.26)),
        (-48.0, 316.0, 10.0, 7.5, 32.0, (0.08, 0.34)),
        (48.0, 318.0, -10.0, 7.5, 32.0, (-0.08, -0.34)),
    ]
    for idx, (sx, sy, sz, sr, sh, tilt) in enumerate(shards):
        crystal(mb, sx, sy, sz, sr, sh, stone_hi, seed=270 + idx, tilt=tilt, sides=5, cell='stone_pale',
                base_factor=0.15, tip_factor=0.05)
        # Glowing crystal tip & arcane collar on each floating shard
        crystal(mb, sx, sy + sh * 0.55, sz, sr * 0.58, sh * 0.42, arcane, seed=280 + idx, tilt=tilt, sides=5,
                cell='crystal', base_factor=0.5, tip_factor=0.0)
    return mb


def build_waystone_shrine():
    """Weathered OSRS standing rune monolith on a stepped stone plinth with glowing carved sigils.
    Matches wardMesh bounds (~80w x 244h, crown crystal y=238)."""
    mb = MB()
    stone = mul_col(STONE_TINT, 0.96)
    stone_hi = STONE_PALE_TINT
    stone_dk = mul_col(STONE_DARK_TINT, 0.86)
    arcane = (0.45, 0.92, 1.0)
    arcane_hi = (0.85, 1.0, 1.0)
    rune_gold = (1.0, 0.88, 0.50)

    # 3-tier octagonal stepped stone plinth
    lathe(mb, 0, 0, [(0.0, 44.0, 0.78), (9.0, 42.0, 0.92), (12.0, 39.0, 1.0)], 8, 'stone_dark', stone_dk)
    disc(mb, 0, 12.0, 0, 39.0, 'stone', stone, sides=8)
    lathe(mb, 0, 0, [(12.0, 34.0, 0.86), (21.0, 32.0, 0.96), (24.0, 29.0, 1.02)], 8, 'stone', stone)
    disc(mb, 0, 24.0, 0, 29.0, 'stone_pale', stone_hi, sides=8)
    lathe(mb, 0, 0, [(24.0, 25.0, 0.90), (31.0, 23.0, 1.0)], 8, 'stone_pale', stone_hi)

    # Weathered standing rune monolith (sculpted hexagonal standing stone with notched shoulders)
    lathe(mb, 0, 0, [
        (31.0, 22.0, 0.88),
        (54.0, 20.5, 0.94),
        (96.0, 18.5, 0.98),
        (134.0, 20.0, 1.02),
        (146.0, 16.5, 0.96),
        (182.0, 15.0, 1.04),
        (206.0, 11.5, 1.08),
        (220.0, 3.5, 1.12),
    ], 6, 'stone', stone)

    # Sculpted stone collar rings & weathered shoulder notches
    ring(mb, 0, 96.0, 0, 19.6, 2.8, axis=(0.0, 1.0, 0.0), cell='stone_pale', col=stone_hi, opts={'segs': 12, 'tubes': 6})
    ring(mb, 0, 146.0, 0, 17.8, 2.6, axis=(0.0, 1.0, 0.0), cell='stone_pale', col=stone_hi, opts={'segs': 12, 'tubes': 6})
    # Glowing arcane rune belt around collar
    ring(mb, 0, 146.0, 0, 18.8, 1.4, axis=(0.0, 1.0, 0.0), cell='paint', col=arcane, opts={'segs': 16, 'tubes': 5})

    # Glowing carved sigils on front, back, left & right faces of the monolith
    for fz in (-1, 1):
        rbox(mb, 0.0, 108.0, fz * 17.2, 16.0, 94.0, 3.4, 'stone_dark', stone_dk, {'round': 0.28, 'seg': 1})
        for gi, gy in enumerate((74.0, 100.0, 126.0, 164.0)):
            w_g = 9.0 if gy < 150 else 7.2
            rnd_rune_glyph(mb, 0.0, gy, fz * (19.6 if gy < 150 else 15.8), w_g, 15.5,
                           arcane_hi if gi % 2 == 0 else rune_gold, seed=310 + fz * 5 + gi * 3, depth=2.4, cell='paint')
    for fx in (-1, 1):
        for gi, gy in enumerate((82.0, 118.0, 166.0)):
            rbox(mb, fx * (18.2 if gy < 150 else 14.8), gy, 0.0, 2.2, 13.0, 5.2, 'paint',
                 arcane if gi % 2 == 0 else rune_gold, {'round': 0.35, 'seg': 1})

    # Hovering faceted crown crystal finial (y = 224..250, center ~238)
    crystal(mb, 0.0, 223.0, 0.0, 12.0, 28.0, arcane_hi, seed=330, tilt=(0.0, 0.0), sides=6)
    # 3 orbiting floating rune shards around upper monolith
    for i in range(3):
        a = i * TAU / 3.0 + 0.4
        ox = math.cos(a) * 29.0
        oz = math.sin(a) * 29.0
        oy = 178.0 + (i % 2) * 14.0
        crystal(mb, ox, oy, oz, 5.2, 22.0, arcane, seed=335 + i, tilt=(0.14 * math.sin(a), -0.14 * math.cos(a)), sides=5)

    # Moss cushions, base cobbles & grass tufts
    moss_patch(mb, -16.0, 13.0, 22.0, 11.0, 9.0, (0.74, 0.92, 0.56), 340, n=3)
    moss_patch(mb, 18.0, 24.5, -14.0, 9.0, 8.0, (0.74, 0.92, 0.56), 341, n=2)
    for i in range(4):
        a = i * TAU / 4.0 + 0.65
        rock_blob(mb, math.cos(a) * 38.0, 7.0, math.sin(a) * 38.0, 9.0, 6.8, 8.5, stone_dk, 345 + i, 'stone', {'sides': 7, 'rings': 4})
        tuft(mb, math.cos(a + 0.45) * 42.0, 2.0, math.sin(a + 0.45) * 42.0, 12.0, (0.82, 0.98, 0.68), 350 + i, 4)
    return mb


def build_gravestone_osrs():
    """Carved mossy medieval tombstone with base plinth and runic plaque."""
    mb = MB()
    stone = mul_col(STONE_COOL_TINT, 0.92)
    stone_hi = STONE_COOL_PALE_TINT
    stone_dk = mul_col(STONE_DARK_TINT, 0.80)
    plaque_col = (0.34, 0.36, 0.40)
    rune_col = (0.78, 0.86, 0.90)
    moss_col = (0.64, 0.86, 0.48)

    # 2-tier weathered stepped base plinth + grassy earth mound
    rbox(mb, 0, 5.0, 0, 66.0, 10.0, 42.0, 'stone_dark', stone_dk,
         {'round': 0.28, 'seg': 2, 'noise': 1.1, 'seed': 401, 'col_top': stone, 'col_bot': mul_col(stone_dk, 0.72)})
    rbox(mb, 0, 13.5, 0, 56.0, 8.5, 33.0, 'stone', stone,
         {'round': 0.26, 'seg': 2, 'noise': 0.8, 'seed': 402, 'col_top': stone_hi, 'col_bot': stone_dk})
    # Subtle earth grave mound in front of tombstone
    ball(mb, 0, 2.5, 30.0, 26.0, 5.5, 16.0, 'moss', (0.48, 0.56, 0.36), {'sides': 12, 'rings': 5})

    # Sculpted medieval headstone slab (slight natural lean, stepped shoulders)
    lean = -0.045
    rbox(mb, 0, 48.0, 0, 44.0, 62.0, 14.0, 'stone', stone,
         {'round': 0.22, 'seg': 2, 'rz': lean, 'noise': 0.75, 'seed': 405,
          'col_top': stone_hi, 'col_bot': stone_dk})
    # Stepped chamfered shoulder blocks
    for sx in (-1, 1):
        rbox(mb, sx * 21.5, 71.0, 0, 8.0, 12.0, 15.5, 'stone_pale', stone_hi,
             {'round': 0.32, 'seg': 2, 'rz': lean, 'seed': 408 + sx})

    # Gothic arched tombstone crown (smooth semicircular arch of carved stone segments)
    for k in range(9):
        a = math.pi * k / 8.0
        ax = math.cos(a) * 19.5
        ay = 76.0 + math.sin(a) * 21.5
        rbox(mb, ax, ay, 0.0, 11.5, 9.5, 15.0, 'stone_pale', stone_hi if k in (3, 4, 5) else stone,
             {'round': 0.3, 'seg': 2, 'rz': a + lean, 'seed': 412 + k})
    # Solid arched tympanum fill inside the Gothic crown
    ball(mb, 0, 77.0, 0, 19.5, 20.0, 6.8, 'stone', stone, {'sides': 14, 'rings': 6})

    # Carved medieval stone cross relief at the upper arch
    rbox(mb, 0, 83.5, 7.6, 4.4, 15.0, 2.6, 'stone_pale', stone_hi, {'round': 0.32, 'seg': 1, 'rz': lean})
    rbox(mb, 0, 86.0, 7.6, 11.5, 4.0, 2.6, 'stone_pale', stone_hi, {'round': 0.32, 'seg': 1, 'rz': lean})

    # Recessed dark-slate runic plaque with carved epitaph lines & corner studs
    rbox(mb, 0, 48.0, 7.2, 31.0, 34.0, 2.8, 'stone_dark', plaque_col, {'round': 0.24, 'seg': 2, 'rz': lean})
    for row_i, ry in enumerate((57.0, 48.0, 39.0)):
        rnd_rune_glyph(mb, -7.2, ry, 8.8, 9.5, 6.2, rune_col, seed=420 + row_i * 3, depth=1.6, cell='paint')
        rnd_rune_glyph(mb, 7.2, ry, 8.8, 9.5, 6.2, rune_col, seed=421 + row_i * 3, depth=1.6, cell='paint')
    studs(mb, [(-13.2, 62.5, 8.6), (13.2, 62.5, 8.6), (-13.2, 33.5, 8.6), (13.2, 33.5, 8.6)],
          1.3, 'iron', IRON_TINT, 430)

    # Lush creeping moss, ivy vine & small vigil candle on plinth corner
    moss_patch(mb, -16.0, 79.0, 4.0, 10.0, 7.5, moss_col, 435, n=3)
    moss_patch(mb, -22.0, 16.5, 10.0, 12.0, 9.5, moss_col, 436, n=3)
    moss_patch(mb, 20.0, 11.0, -12.0, 10.0, 8.5, moss_col, 437, n=2)
    ivy_patch(mb, [(-21.0, 22.0, 7.5), (-19.0, 40.0, 7.8), (-17.5, 58.0, 7.8), (-14.0, 74.0, 7.5)],
              col=(0.56, 0.82, 0.44), seed=438, r=3.8)
    # Small melted vigil candle on right front plinth corner
    pole(mb, (21.0, 17.5, 11.0), (21.0, 26.5, 11.0), 3.0, 2.5, 'paint', (0.96, 0.92, 0.80), {'sides': 8, 'rings': 2})
    ball(mb, 21.0, 27.6, 11.0, 1.4, 2.4, 1.4, 'paint', (1.0, 0.78, 0.30), {'sides': 6, 'rings': 3})
    # Base pebbles, grass tufts & wildflower
    for i in range(4):
        a = i * TAU / 4.0 + 0.5
        tuft(mb, math.cos(a) * 34.0, 2.0, math.sin(a) * 24.0, 11.0, (0.76, 0.94, 0.62), 440 + i, 4)
    flower(mb, -28.0, 3.0, 22.0, 9.0, (0.96, 0.92, 0.72), 445)
    return mb


def build_campfire_stone():
    """Ring of smooth river stones, crossed charred logs, and glowing ember bed.
    Matches campfire fire anchor [0, 26, 0]."""
    mb = MB()
    river_cols = [
        (0.88, 0.84, 0.78),
        (0.76, 0.78, 0.80),
        (0.94, 0.90, 0.82),
        (0.72, 0.70, 0.68),
        (0.84, 0.80, 0.72),
    ]
    # Tight organic ring of 11 smooth water-worn river stones
    n_stones = 11
    for i in range(n_stones):
        a = i * TAU / n_stones + 0.14
        rad = 84.0 + math.sin(i * 2.3) * 5.0
        sx = math.cos(a) * rad
        sz = math.sin(a) * rad
        rx = 19.0 + (i % 3) * 3.2
        ry = 13.5 + ((i + 1) % 3) * 2.4
        rz = 18.0 + ((i + 2) % 3) * 2.8
        rock_blob(mb, sx, ry * 0.82, sz, rx, ry, rz, river_cols[i % len(river_cols)],
                  501 + i, 'stone', {'sides': 10, 'rings': 6})
        if i % 2 == 0:
            moss_patch(mb, sx * 1.12, 4.5, sz * 1.12, 9.0, 8.0, (0.76, 0.92, 0.56), 520 + i, n=2)
    # Small chinking river pebbles tucked between the main stones
    for i in range(n_stones):
        a = (i + 0.5) * TAU / n_stones + 0.14
        px = math.cos(a) * 92.0
        pz = math.sin(a) * 92.0
        rock_blob(mb, px, 6.0, pz, 9.5, 6.8, 8.8, river_cols[(i + 2) % len(river_cols)],
                  535 + i, 'stone_dark', {'sides': 7, 'rings': 4})

    # Scorched ash & charcoal hearth bowl
    lathe(mb, 0, 0, [(0.0, 68.0, 0.62), (6.0, 60.0, 0.72), (12.0, 48.0, 0.80)], 16, 'stone_dark', (0.30, 0.28, 0.26))
    disc(mb, 0, 12.2, 0, 48.0, 'paint', (0.28, 0.26, 0.25), sides=16)

    # Glowing ember bed (layered incandescent coals: crimson outer -> orange mid -> white-hot core)
    ball(mb, 0, 17.5, 0, 38.0, 6.5, 38.0, 'paint', (0.90, 0.26, 0.08),
         {'sides': 16, 'rings': 6, 'col_top': (1.0, 0.52, 0.14), 'col_bot': (0.48, 0.14, 0.06)})
    ball(mb, 0, 21.5, 0, 26.0, 5.2, 26.0, 'paint', (1.0, 0.62, 0.18),
         {'sides': 14, 'rings': 5, 'col_top': (1.0, 0.90, 0.42), 'col_bot': (0.96, 0.36, 0.10)})
    ball(mb, 0, 24.5, 0, 14.0, 3.8, 14.0, 'paint', (1.0, 0.94, 0.60), {'sides': 12, 'rings': 5})
    # Scattered glowing ember chunks
    for i in range(9):
        ea = i * TAU / 9.0 + 0.35
        er = 18.0 + (i % 3) * 9.0
        ex = math.cos(ea) * er
        ez = math.sin(ea) * er
        ey = 19.5 + (i % 3) * 2.2
        ball(mb, ex, ey, ez, 5.2, 3.6, 5.0, 'paint', (1.0, 0.44, 0.12), {'sides': 7, 'rings': 3})
        ball(mb, ex, ey + 1.8, ez, 2.4, 1.8, 2.4, 'paint', (1.0, 0.90, 0.46), {'sides': 6, 'rings': 3})

    # 5 crossed charred firewood logs resting from stone ring into the ember bed
    bark_col = mul_col(WOOD_DARK_TINT, 0.72)
    char_col = (0.24, 0.20, 0.18)
    for i in range(5):
        a = i * TAU / 5.0 + 0.28
        ox = math.cos(a) * 68.0
        oz = math.sin(a) * 68.0
        ix = math.cos(a + 0.35) * 10.0
        iz = math.sin(a + 0.35) * 10.0
        # Outer bark half
        mx = ox * 0.45 + ix * 0.55
        mz = oz * 0.45 + iz * 0.55
        log(mb, (ox, 17.0, oz), (mx, 25.0, mz), 8.2, 7.4, bark_col, 'wood_dark', seed=550 + i, sides=8, rings=4)
        # Inner charred tip over the embers
        log(mb, (mx, 25.0, mz), (ix, 31.5 + (i % 2) * 3.5, iz), 7.2, 5.6, char_col, 'wood_dark', seed=560 + i, sides=7, rings=3)

    # Grass tufts & wildflower outside the river-stone ring
    for i in range(6):
        a = i * TAU / 6.0 + 0.4
        tuft(mb, math.cos(a) * 108.0, 2.0, math.sin(a) * 108.0, 10.5, (0.82, 0.98, 0.68), 575 + i, 4)
    flower(mb, -104.0, 3.0, 44.0, 8.5, (1.0, 0.92, 0.66), 585)
    flower(mb, 98.0, 3.0, -52.0, 8.0, (0.98, 0.86, 0.74), 586)
    return mb


BUILDERS = {
    'wood_fence': build_wood_fence,
    'signpost': build_signpost,
    'hedge': build_hedge,
    'abandoned_cart': build_abandoned_cart,
    'hay_bale': build_hay_bale,
    'trough': build_trough,
    'fishing_dock': build_fishing_dock,
    'shrine': build_shrine,
    'signal_fire': build_signal_fire,
    'campfire': build_campfire,
    'brazier': build_brazier,
    'cave_mouth': build_cave_mouth,
    'crypt_entrance': build_crypt_entrance,
    'mine_entrance': build_mine_entrance,
    'chest': build_chest,
    'chest_lid': build_chest_lid,
    'chest_chain': build_chest_chain,
    'barrel': build_barrel,
    'crate': build_crate,
    'keycache_base': build_keycache_base,
    'keycache_lid': build_keycache_lid,
    'key_emblem': build_key_emblem,
    'journal_base': build_journal_base,
    'journal_book': build_journal_book,
    'crystal_shrine_base': build_crystal_shrine_base,
    'crystal_cluster': build_crystal_cluster,
    'chest_iron': build_chest_iron,
    'chest_legendary': build_chest_legendary,
    'portal_extract': build_portal_extract,
    'waystone_shrine': build_waystone_shrine,
    'gravestone_osrs': build_gravestone_osrs,
    'campfire_stone': build_campfire_stone,
}

MODEL_ORDER = list(BUILDERS.keys())

# Container anchors used by the instancing code (authored local coordinates).
MODEL_META = {
    'wood_fence': {'kind': 'prop', 'footprint': [49.6, 14.0]},
    'signpost': {'kind': 'prop', 'footprint': [52.0, 21.0]},
    'hedge': {'kind': 'prop', 'footprint': [62.0, 25.0]},
    'abandoned_cart': {'kind': 'prop', 'footprint': [109.0, 62.0]},
    'hay_bale': {'kind': 'prop', 'footprint': [32.0, 22.0]},
    'trough': {'kind': 'prop', 'footprint': [50.0, 20.0]},
    'fishing_dock': {'kind': 'prop', 'footprint': [175.0, 30.0], 'base_depth': -60.0},
    'shrine': {'kind': 'prop', 'footprint': [190.0, 125.0], 'fire_anchor': [0.0, 122.0, 14.0]},
    'signal_fire': {'kind': 'prop', 'footprint': [122.0, 108.0], 'fire_anchor': [0.0, 46.0, 0.0]},
    'campfire': {'kind': 'prop', 'footprint': [112.0, 108.0], 'fire_anchor': [0.0, 26.0, 0.0]},
    'brazier': {'kind': 'prop', 'footprint': [66.0, 66.0], 'fire_anchor': [0.0, 128.0, 0.0]},
    'cave_mouth': {'kind': 'entrance', 'footprint': [160.0, 85.0]},
    'crypt_entrance': {'kind': 'entrance', 'footprint': [180.0, 94.0]},
    'mine_entrance': {'kind': 'entrance', 'footprint': [190.0, 90.0]},
    'chest': {'kind': 'container', 'hinge': [0.0, 44.0, -23.0], 'top': 44.9, 'width': 74.0, 'depth': 54.0},
    'chest_lid': {'kind': 'container', 'hinge': [0.0, 0.0, 0.0]},
    'chest_chain': {'kind': 'container', 'overlay': True},
    'barrel': {'kind': 'container', 'top': 50.6},
    'crate': {'kind': 'container', 'top': 48.0},
    'keycache_base': {'kind': 'container', 'hinge': [0.0, 32.0, -14.0], 'top': 33.5},
    'keycache_lid': {'kind': 'container', 'hinge': [0.0, 0.0, 0.0]},
    'key_emblem': {'kind': 'container', 'overlay': True},
    'journal_base': {'kind': 'container', 'desk_top': 64.0},
    'journal_book': {'kind': 'container', 'desk_top': 64.0},
    'crystal_shrine_base': {'kind': 'container', 'bowl_top': 41.0},
    'crystal_cluster': {'kind': 'container', 'overlay': True},
    'chest_iron': {'kind': 'container', 'top': 60.3, 'width': 76.0, 'depth': 56.0},
    'chest_legendary': {'kind': 'container', 'top': 70.2, 'width': 82.0, 'depth': 60.0},
    'portal_extract': {'kind': 'prop', 'footprint': [204.0, 66.0], 'crystal_top': 326.0},
    'waystone_shrine': {'kind': 'prop', 'footprint': [88.0, 88.0], 'crystal_top': 238.0},
    'gravestone_osrs': {'kind': 'prop', 'footprint': [66.0, 46.0]},
    'campfire_stone': {'kind': 'prop', 'footprint': [114.0, 114.0], 'fire_anchor': [0.0, 26.0, 0.0]},
}

# Authored origins are kept for every model (container hinges, floating
# pieces and submerged dock piles depend on them); MODEL_ORIGINS is kept for
# parity with the building generator's manifest format.
MODEL_ORIGINS = {}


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
    mat = bpy.data.materials.new('RS_Props')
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


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='props/props_atlas.png',
               normal_uri='props/props_normal.png'):
    tmp = tempfile.mkdtemp(prefix='rs_props_')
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
    gltf['images'] = [{'uri': atlas_uri}, {'uri': normal_uri}]
    gltf['textures'] = [{'source': 0, 'sampler': 0}, {'source': 1, 'sampler': 0}]
    gltf['samplers'] = [{'magFilter': 9729, 'minFilter': 9987,
                         'wrapS': 10497, 'wrapT': 10497}]
    mats = gltf.get('materials', [])
    mat0 = mats[0] if mats else {'name': 'RS_Props'}
    mat0['name'] = 'RS_Props'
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
    p0 = gltf['meshes'][0]['primitives'][0]
    tri = acc[p0['indices']]['count'] // 3 if 'indices' in p0 else nv // 3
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
    print('Building %d prop models -> %s' % (len(names), ASSET_DIR))
    report = []
    for name in names:
        builder = BUILDERS[name]
        mb = builder()
        meta = dict(MODEL_META.get(name, {}))
        meta.update(getattr(mb, 'meta', {}))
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
        meta['bbox_center'] = [round(cx, 2), round(cz, 2)]
        msg = '%-20s verts=%5d tris=%5d  h=%6.1f  w=%6.1f  d=%6.1f  x[%.1f..%.1f] y[%.1f..%.1f] z[%.1f..%.1f]' % (
            name, len(mb.pos), tri_count, h, w, d, minx, maxx, miny, maxy, minz, maxz)
        print(msg)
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
                    'name': 'props/' + name,
                    'file': name + '.glb',
                    'src': 'tools/blender/rs_prop_models.py',
                    'dst': os.path.relpath(out_path, REPO_ROOT).replace(os.sep, '/'),
                    'bytes': os.path.getsize(out_path),
                    'rigged': False,
                    'homegrown': True,
                    'keepOrigin': True,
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
                    'origin': None,
                    'texture': 'assets/models/props/props_atlas.png',
                    'normalMap': 'assets/models/props/props_normal.png',
                    'meta': meta,
                })
        if previews_dir:
            render_preview(bpy, mb, name, os.path.join(previews_dir, name + '.png'), opts['size'])
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    if report:
        report_path = os.path.join(ASSET_DIR, 'manifest.json')
        merged_models = report
        if only and os.path.exists(report_path):
            try:
                with open(report_path, 'r') as ef:
                    prev = json.load(ef)
                by_name = {m['name']: m for m in prev.get('models', [])}
                for m in report:
                    by_name[m['name']] = m
                order_idx = {'props/' + n: i for i, n in enumerate(MODEL_ORDER)}
                merged_models = sorted(by_name.values(), key=lambda m: order_idx.get(m['name'], 9999))
            except Exception:
                merged_models = report
        doc = {
            'generator': 'tools/blender/rs_prop_models.py',
            'outRoot': 'assets/models/props',
            'ok': len(merged_models),
            'models': merged_models,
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

#!/usr/bin/env python3
"""
Raidscape home-grown hero model generator.

Builds the rigged fantasy adventurer hero from scratch and exports it as a
glTF-binary `.glb` model for the Three.js scene. The hero is authored for
AAA-quality detail: a sculpted head with face features, layered hair, a
mantle cloak with a trailing cape, tailored tunic / jerkin / bracers / boots,
switchable armour and gear overlays for every equipment slot, and a full set
of weapon models (sword, scimitar, axe, mace, wand, orb, staff, tome and
three bows with quivers/arrows). All parts are skinned to a 22-bone rig and
animated with NLA clips (Idle, Walk, Run, Melee, Cast, Bow, Hit, Death).

Surfaces are textured by a shared hand-painted 1024x1024 4x4 atlas plus a
matching tangent-space normal map (`assets/models/hero/hero_atlas.png` +
`hero_normal.png`). The vertex colour attribute carries local shading; gear
materials are pale so the runtime tints them by the equipped loadout.

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_hero_models.py -- [options]

Options:
    --previews DIR   render EEVEE preview PNGs (idle, base, melee, cast, bow,
                     hit, death, back) into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map
"""
import math
import os
import sys
import struct
import zlib
import json
import tempfile

import numpy as np
from mathutils import Vector, Quaternion, Matrix

TAU = math.tau
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'hero')
ATLAS_URI = 'hero/hero_atlas.png'
NORMAL_URI = 'hero/hero_normal.png'

# =====================================================================
#  Atlas: 4x4 cells of 256 px, each a 240 px periodic tile with 8 px wrap
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'skin', 'hair', 'cloth', 'leather',
    'plate', 'gold', 'metal', 'wood',
    'gem', 'fur', 'weave', 'iron',
    'dark_leather', 'brass', 'cloth_dark', 'glow',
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


# =====================================================================
#  Atlas cells
# =====================================================================
def _cell_skin(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 11, 11, 2)
    pore = pfbm(seed + 9, w, h, 38, 38, 2)
    blush = pfbm(seed + 13, w, h, 2, 2, 2)
    shade = _clamp01(0.54 + 0.20 * n1 + 0.12 * n2 + 0.05 * pore + 0.08 * blush)
    col = _ramp(shade, [(0.0, (0.52, 0.29, 0.18)), (0.30, (0.76, 0.50, 0.34)),
                        (0.58, (0.92, 0.68, 0.48)), (0.84, (1.0, 0.82, 0.62)), (1.0, (1.0, 0.92, 0.78))])
    col = _mix(col, (0.98, 0.70, 0.60), _clamp01((blush - 0.62) / 0.20) * 0.16)
    col = _mix(col, (0.70, 0.46, 0.32), _clamp01((0.24 - n1) / 0.24) * 0.10)
    col = _mix(col, (0.86, 0.60, 0.44), _clamp01((pore - 0.68) / 0.16) * 0.10)
    height = _clamp01(0.46 + 0.20 * n1 + 0.12 * n2 + 0.18 * pore)
    return _clamp01(col), height


def _cell_hair(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    strands = pfbm(seed, w, h, 36, 3, 2)
    strands2 = pfbm(seed + 5, w, h, 26, 2, 2)
    waves = 0.5 + 0.5 * np.sin(TAU * (U * 5.0 + 1.6 * strands + 0.8 * strands2))
    strands3 = pfbm(seed + 9, w, h, 60, 2, 1)
    shade = _clamp01(0.34 + 0.28 * strands + 0.20 * strands2 + 0.14 * strands3 + 0.10 * waves)
    col = _ramp(shade, [(0.0, (0.16, 0.07, 0.03)), (0.28, (0.34, 0.18, 0.08)),
                        (0.56, (0.52, 0.28, 0.12)), (0.80, (0.68, 0.39, 0.17)), (1.0, (0.80, 0.52, 0.26))])
    col = _mix(col, (0.20, 0.09, 0.04), _clamp01((waves - 0.80) / 0.20) * 0.26)
    col = _mix(col, (0.97, 0.76, 0.46), _clamp01((strands3 - 0.74) / 0.16) * 0.22)
    height = _clamp01(0.44 + 0.24 * strands + 0.18 * strands2 + 0.12 * strands3 + 0.10 * waves)
    return _clamp01(col), height


def _cell_cloth(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 18, 18, 2)
    warp = 0.5 + 0.5 * np.sin(TAU * (10.0 * U + 0.9 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (10.0 * V + 0.7 * n1))
    weave = np.maximum(warp, weft)
    thread = 0.5 + 0.5 * np.sin(TAU * (28.0 * U + 1.4 * n1)) * np.sin(TAU * (28.0 * V + 1.6 * n2))
    folds = 0.5 + 0.5 * np.sin(TAU * (1.8 * U + 1.2 * V) + 1.0 * n1)
    shade = _clamp01(0.62 + 0.08 * weave + 0.08 * n1 + 0.05 * n2 + 0.05 * thread + 0.04 * folds)
    col = _ramp(shade, [(0.0, (0.50, 0.46, 0.38)), (0.30, (0.68, 0.62, 0.52)),
                        (0.62, (0.84, 0.78, 0.68)), (1.0, (0.96, 0.92, 0.84))])
    stain = _clamp01((pfbm(seed + 13, w, h, 4, 4, 2) - 0.62) / 0.20)
    col = _mix(col, (0.70, 0.64, 0.52), stain * 0.14)
    col = _mix(col, (0.60, 0.54, 0.44), _clamp01((0.36 - folds) / 0.24) * 0.10)
    fleck = _clamp01((pfbm(seed + 17, w, h, 20, 20, 1) - 0.74) / 0.14)
    col = _mix(col, (1.0, 0.97, 0.88), fleck * 0.12)
    height = _clamp01(0.50 + 0.12 * weave + 0.07 * n1 + 0.05 * n2 + 0.07 * thread + 0.05 * folds)
    return _clamp01(col), height


def _cell_leather(seed, dark=False):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    grain = pfbm(seed + 9, w, h, 32, 32, 2)
    cell = pfbm(seed + 19, w, h, 26, 26, 1)
    wrinkle = 0.5 + 0.5 * np.sin(TAU * (5.6 * U + 4.0 * V) + 1.2 * n1 + 0.8 * n2)
    shade = _clamp01(0.60 + 0.11 * n1 + 0.06 * n2 + 0.09 * grain + 0.05 * cell + 0.02 * wrinkle)
    if dark:
        col = _ramp(shade, [(0.0, (0.12, 0.07, 0.03)), (0.30, (0.27, 0.17, 0.09)),
                            (0.60, (0.44, 0.30, 0.17)), (0.84, (0.62, 0.46, 0.28)), (1.0, (0.78, 0.62, 0.42))])
    else:
        col = _ramp(shade, [(0.0, (0.30, 0.16, 0.06)), (0.28, (0.60, 0.38, 0.16)),
                            (0.56, (0.86, 0.64, 0.34)), (0.82, (0.98, 0.82, 0.54)), (1.0, (1.0, 0.95, 0.78))])
    crease = _clamp01((wrinkle - 0.80) / 0.20)
    col = _mix(col, (0.20, 0.11, 0.04) if dark else (0.32, 0.19, 0.08), crease * 0.05)
    # Pebbled grain highlights and pores.
    col = _mix(col, (1.0, 0.94, 0.78), _clamp01((grain - 0.76) / 0.16) * 0.10)
    col = _mix(col, (0.42, 0.29, 0.15), _clamp01((0.32 - grain) / 0.22) * 0.10)
    col = _mix(col, (0.46, 0.32, 0.18), _clamp01((0.30 - cell) / 0.20) * 0.06)
    # Tooled seam line running across the tile with stitched dots.
    seam = np.abs(np.sin(TAU * (V + 0.20)))
    seamd = _clamp01((0.10 - seam) / 0.10)
    col = _mix(col, (0.26, 0.15, 0.06) if dark else (0.42, 0.24, 0.10), seamd * 0.14)
    stx = ((U * 12.0) % 1.0) - 0.5
    dot = _clamp01((0.18 - np.abs(stx)) / 0.18) * _clamp01((0.06 - seam) / 0.06)
    col = _mix(col, (0.98, 0.90, 0.72), dot * 0.18)
    fleck = _clamp01((pfbm(seed + 17, w, h, 18, 18, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.94, 0.76), fleck * 0.08)
    height = _clamp01(0.50 + 0.16 * n1 + 0.07 * grain + 0.04 * cell + 0.07 * wrinkle - 0.18 * seamd + 0.10 * dot)
    return _clamp01(col), height


def _cell_plate(seed):
    """Hammered, brushed steel plate with beveled panel seams (pale so loadout tints read strongly)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    hammer = pfbm(seed + 9, w, h, 8, 8, 2)
    brush = pfbm(seed + 13, w, h, 44, 5, 2)
    shade = _clamp01(0.56 + 0.20 * hammer + 0.12 * n1 + 0.08 * n2 + 0.14 * brush)
    col = _ramp(shade, [(0.0, (0.50, 0.54, 0.62)), (0.26, (0.70, 0.74, 0.82)),
                        (0.55, (0.88, 0.91, 0.97)), (0.82, (0.985, 0.99, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    # Engraved panel seams with a bright beveled lip.
    seam1 = np.abs(np.sin(TAU * (U + 0.15)))
    seam2 = np.abs(np.sin(TAU * (V + 0.25)))
    seam = np.maximum(_clamp01((0.055 - seam1) / 0.055), _clamp01((0.065 - seam2) / 0.065))
    col = _mix(col, (0.46, 0.52, 0.60), seam * 0.42)
    rim = np.maximum(_clamp01((seam1 - 0.93) / 0.07), _clamp01((seam2 - 0.93) / 0.07))
    col = _mix(col, (1.0, 1.0, 1.0), rim * 0.28)
    # Hammered dimples.
    dimple = _clamp01((0.36 - hammer) / 0.16)
    col = _mix(col, (0.60, 0.64, 0.72), dimple * 0.24)
    # Specular wear scratches.
    scratch = _clamp01((pfbm(seed + 21, w, h, 42, 6, 2) - 0.74) / 0.14)
    col = _mix(col, (1.0, 1.0, 1.0), scratch * 0.28)
    fleck = _clamp01((pfbm(seed + 17, w, h, 22, 22, 1) - 0.74) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.16)
    height = _clamp01(0.46 + 0.30 * hammer + 0.12 * n1 + 0.08 * n2 + 0.10 * brush - 0.44 * seam + 0.28 * rim)
    return _clamp01(col), height


def _cell_gold(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    shade = _clamp01(0.36 + 0.30 * hammer + 0.20 * n1 + 0.12 * n2)
    col = _ramp(shade, [(0.0, (0.42, 0.24, 0.04)), (0.28, (0.72, 0.48, 0.10)),
                        (0.56, (0.96, 0.74, 0.26)), (0.82, (1.0, 0.92, 0.56)), (1.0, (1.0, 1.0, 0.86))])
    # Raised filigree swirls.
    s1 = 0.5 + 0.5 * np.sin(TAU * (2.4 * U + 1.8 * V) + 1.1 * n1 + 0.5 * n2)
    s2 = 0.5 + 0.5 * np.sin(TAU * (3.6 * U - 2.8 * V) + 1.6 * n1 + 0.7 * hammer)
    scroll = np.maximum(s1, s2)
    col = _mix(col, (1.0, 0.98, 0.76), _clamp01((scroll - 0.82) / 0.18) * 0.34)
    col = _mix(col, (0.46, 0.27, 0.05), _clamp01((0.26 - scroll) / 0.26) * 0.24)
    # Beaded border rows running across the tile.
    bu = ((U * 8.0 + 0.5) % 1.0) - 0.5
    bv = ((V * 2.0 + 0.5) % 1.0) - 0.5
    bd = np.sqrt(bu ** 2 + (bv * 4.0) ** 2)
    bead = _clamp01((0.22 - bd) / 0.22)
    col = _mix(col, (1.0, 0.98, 0.82), bead * 0.26)
    col = _mix(col, (0.40, 0.24, 0.05), _clamp01((bd - 0.12) / 0.08) * 0.30)
    fleck = _clamp01((pfbm(seed + 15, w, h, 22, 22, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 0.88), fleck * 0.20)
    height = _clamp01(0.44 + 0.22 * hammer + 0.14 * n1 + 0.16 * scroll + 0.22 * bead - 0.16 * _clamp01((bd - 0.12) / 0.08))
    return _clamp01(col), height


def _cell_metal(seed):
    """Pale polished blade steel with damascus ripples, grind streaks and a honed sheen."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    brush = pfbm(seed + 9, w, h, 60, 4, 2)
    wave = 0.5 + 0.5 * np.sin(TAU * (2.0 * U + 1.3 * V) + 1.5 * pfbm(seed + 11, w, h, 5, 5, 2))
    shade = _clamp01(0.60 + 0.14 * n1 + 0.10 * n2 + 0.18 * brush + 0.12 * wave)
    col = _ramp(shade, [(0.0, (0.48, 0.55, 0.68)), (0.28, (0.68, 0.75, 0.87)),
                        (0.56, (0.88, 0.93, 1.0)), (0.82, (0.98, 0.99, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    # Dark wavy bands (damascus pattern).
    band = _clamp01((0.22 - wave) / 0.22)
    col = _mix(col, (0.40, 0.48, 0.62), band * 0.34)
    # Bright grinding streaks.
    streak = _clamp01((pfbm(seed + 15, w, h, 48, 3, 2) - 0.72) / 0.16)
    col = _mix(col, (1.0, 1.0, 1.0), streak * 0.32)
    # Honed edge highlight (diagonal sheen).
    sheen = 0.5 + 0.5 * np.sin(TAU * (1.5 * U - 2.2 * V) + 0.6 * n1)
    col = _mix(col, (1.0, 1.0, 1.0), _clamp01((sheen - 0.88) / 0.12) * 0.24)
    fleck = _clamp01((pfbm(seed + 19, w, h, 24, 24, 1) - 0.76) / 0.10)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.20)
    height = _clamp01(0.48 + 0.16 * n1 + 0.10 * n2 + 0.20 * brush + 0.14 * wave - 0.10 * band)
    return _clamp01(col), height


def _cell_wood(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    grain = pfbm(seed + 9, w, h, 4, 40, 3)
    grain2 = pfbm(seed + 11, w, h, 7, 30, 2)
    rings = 0.5 + 0.5 * np.sin(TAU * (1.4 * U + 2.6 * V) + 1.7 * grain + 0.8 * n1)
    shade = _clamp01(0.34 + 0.28 * grain + 0.16 * grain2 + 0.16 * rings + 0.10 * n1 + 0.06 * n2)
    col = _ramp(shade, [(0.0, (0.30, 0.17, 0.06)), (0.30, (0.58, 0.38, 0.16)),
                        (0.60, (0.84, 0.60, 0.30)), (0.84, (0.98, 0.80, 0.48)), (1.0, (1.0, 0.94, 0.70))])
    col = _mix(col, (0.24, 0.13, 0.04), _clamp01((rings - 0.84) / 0.16) * 0.34)
    # Knot swirls.
    ku = ((U * 2.0 + 0.30) % 1.0) - 0.5
    kv = ((V * 2.0 + 0.70) % 1.0) - 0.5
    knot = _clamp01((0.20 - np.sqrt(ku * ku * 0.9 + kv * kv)) / 0.20)
    col = _mix(col, (0.30, 0.17, 0.06), knot * 0.30)
    fleck = _clamp01((pfbm(seed + 15, w, h, 26, 8, 1) - 0.74) / 0.12)
    col = _mix(col, (1.0, 0.92, 0.68), fleck * 0.18)
    height = _clamp01(0.46 + 0.24 * grain + 0.12 * grain2 + 0.16 * rings + 0.10 * n1 + 0.06 * n2 - 0.28 * knot)
    return _clamp01(col), height


def _cell_gem(seed):
    """Pale faceted crystal with sharp bright edges (near-white so glow tints read strongly)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 9, 9, 2)
    a = np.sin(TAU * (2.0 * U + 1.3 * V) + 0.8 * n1)
    b = np.sin(TAU * (2.6 * U - 1.7 * V) + 1.3 * n2)
    facet = np.abs(np.sin(TAU * (U * 2.0 + V * 2.0) + 0.5 * n1))
    facet_edge = _clamp01((0.16 - facet) / 0.16)
    shard = np.abs(np.sin(TAU * (U * 4.0 - V * 3.0) + 1.1 * n2))
    shade = _clamp01(0.60 + 0.16 * a + 0.14 * b + 0.12 * n1 + 0.10 * n2 + 0.12 * shard)
    col = _ramp(shade, [(0.0, (0.62, 0.68, 0.84)), (0.28, (0.80, 0.85, 0.96)),
                        (0.58, (0.94, 0.96, 1.0)), (0.84, (1.0, 1.0, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    prism = _clamp01((pfbm(seed + 13, w, h, 10, 10, 2) - 0.56) / 0.2)
    col = _mix(col, (0.90, 0.96, 1.0), prism * 0.26)
    col = _mix(col, (0.52, 0.58, 0.80), facet_edge * 0.42)
    # Bright facet highlight glints.
    col = _mix(col, (1.0, 1.0, 1.0), _clamp01((shard - 0.92) / 0.08) * 0.40)
    fleck = _clamp01((pfbm(seed + 15, w, h, 18, 18, 1) - 0.68) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.20)
    height = _clamp01(0.46 + 0.20 * a + 0.16 * b + 0.16 * n1 + 0.16 * facet_edge - 0.14 * shard)
    return _clamp01(col), height


def _cell_fur(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    strands = pfbm(seed, w, h, 34, 5, 2)
    strands2 = pfbm(seed + 5, w, h, 24, 3, 2)
    clump = pfbm(seed + 9, w, h, 5, 5, 2)
    shade = _clamp01(0.36 + 0.28 * strands + 0.20 * strands2 + 0.14 * clump)
    col = _ramp(shade, [(0.0, (0.36, 0.28, 0.20)), (0.30, (0.58, 0.48, 0.36)),
                        (0.60, (0.80, 0.70, 0.56)), (0.84, (0.95, 0.88, 0.76)), (1.0, (1.0, 0.98, 0.90))])
    col = _mix(col, (0.30, 0.22, 0.14), _clamp01((0.30 - strands) / 0.24) * 0.26)
    col = _mix(col, (1.0, 0.96, 0.86), _clamp01((strands2 - 0.76) / 0.16) * 0.24)
    height = _clamp01(0.46 + 0.26 * strands + 0.18 * strands2 + 0.14 * clump)
    return _clamp01(col), height


def _cell_weave(seed):
    """Pale woven cloak cloth with draped fold creases (near-neutral so runtime tints read)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 16, 16, 2)
    warp = 0.5 + 0.5 * np.sin(TAU * (9.0 * U + 1.1 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (9.0 * V + 0.8 * n1))
    weave = np.maximum(warp, weft)
    thread = 0.5 + 0.5 * np.sin(TAU * (21.0 * U + 1.7 * n1)) * np.sin(TAU * (21.0 * V + 2.0 * n2))
    folds = 0.5 + 0.5 * np.sin(TAU * (1.6 * U + 1.0 * V) + 1.0 * n1)
    shade = _clamp01(0.62 + 0.05 * weave + 0.07 * n1 + 0.04 * n2 + 0.02 * thread + 0.06 * folds)
    col = _ramp(shade, [(0.0, (0.50, 0.51, 0.53)), (0.34, (0.68, 0.69, 0.70)),
                        (0.66, (0.86, 0.86, 0.86)), (1.0, (1.0, 0.99, 0.98))])
    # Fold creases and ridges for a draped cloth read.
    crease = _clamp01((0.26 - folds) / 0.26)
    col = _mix(col, (0.58, 0.59, 0.63), crease * 0.18)
    col = _mix(col, (1.0, 1.0, 1.0), _clamp01((folds - 0.84) / 0.16) * 0.16)
    stain = _clamp01((pfbm(seed + 13, w, h, 3, 3, 2) - 0.64) / 0.16)
    col = _mix(col, (0.74, 0.74, 0.72), stain * 0.14)
    fleck = _clamp01((pfbm(seed + 17, w, h, 18, 18, 1) - 0.80) / 0.10)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.06)
    height = _clamp01(0.50 + 0.06 * weave + 0.05 * n1 + 0.04 * n2 + 0.02 * thread + 0.14 * folds - 0.10 * crease)
    return _clamp01(col), height


def _cell_iron(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    scr = 0.5 + 0.5 * np.sin(TAU * (11.0 * U + 4.0 * V) + 1.2 * hammer)
    scrm = _clamp01((scr - 0.90) / 0.10) * _clamp01((pfbm(seed + 11, w, h, 3, 3, 2) - 0.5) / 0.2)
    shade = _clamp01(0.34 + 0.30 * hammer + 0.22 * n1 + 0.14 * n2 + 0.12 * scrm)
    col = _ramp(shade, [(0.0, (0.18, 0.20, 0.24)), (0.30, (0.36, 0.40, 0.48)),
                        (0.60, (0.56, 0.62, 0.70)), (0.84, (0.78, 0.84, 0.92)), (1.0, (0.94, 0.96, 1.0))])
    ru = (U * 3.0 + 0.5) % 1.0
    rv = (V * 3.0 + 0.5) % 1.0
    rd = np.sqrt((ru - 0.5) ** 2 + (rv - 0.5) ** 2)
    rivet = _clamp01((0.17 - rd) / 0.17)
    col = _mix(col, (0.86, 0.90, 0.98), rivet * 0.55)
    col = _mix(col, (0.22, 0.25, 0.32), _clamp01((rd - 0.10) / 0.05) * 0.30)
    rust = _clamp01((pfbm(seed + 17, w, h, 5, 5, 2) - 0.66) / 0.18) * _clamp01((pfbm(seed + 19, w, h, 12, 12, 1) - 0.55) / 0.2)
    col = _mix(col, (0.58, 0.34, 0.16), rust * 0.30)
    col = _mix(col, (0.92, 0.95, 1.0), scrm * 0.35)
    height = _clamp01(0.44 + 0.22 * hammer + 0.16 * n1 + 0.10 * n2 + 0.26 * rivet - 0.10 * rust - 0.08 * scrm)
    return _clamp01(col), height


def _cell_brass(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    hammer = pfbm(seed + 9, w, h, 9, 9, 2)
    brush = pfbm(seed + 13, w, h, 30, 8, 2)
    shade = _clamp01(0.38 + 0.30 * hammer + 0.18 * n1 + 0.10 * n2 + 0.14 * brush)
    col = _ramp(shade, [(0.0, (0.34, 0.24, 0.08)), (0.28, (0.60, 0.46, 0.18)),
                        (0.56, (0.86, 0.68, 0.34)), (0.82, (0.98, 0.86, 0.56)), (1.0, (1.0, 0.96, 0.78))])
    scroll = 0.5 + 0.5 * np.sin(TAU * (2.8 * U + 2.2 * V) + 1.0 * n1 + 0.5 * n2)
    col = _mix(col, (0.40, 0.27, 0.09), _clamp01((scroll - 0.80) / 0.20) * 0.24)
    col = _mix(col, (1.0, 0.94, 0.72), _clamp01((scroll - 0.20) / 0.80) * 0.0)
    fleck = _clamp01((pfbm(seed + 15, w, h, 20, 20, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.97, 0.80), fleck * 0.22)
    height = _clamp01(0.46 + 0.26 * hammer + 0.16 * n1 + 0.12 * brush + 0.10 * scroll)
    return _clamp01(col), height


def _cell_cloth_dark(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 18, 18, 2)
    warp = 0.5 + 0.5 * np.sin(TAU * (14.0 * U + 1.2 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (14.0 * V + 0.9 * n1))
    weave = np.maximum(warp, weft)
    shade = _clamp01(0.46 + 0.14 * weave + 0.16 * n1 + 0.09 * n2)
    col = _ramp(shade, [(0.0, (0.16, 0.18, 0.20)), (0.32, (0.28, 0.30, 0.32)),
                        (0.60, (0.44, 0.46, 0.48)), (0.84, (0.58, 0.60, 0.62)), (1.0, (0.74, 0.75, 0.76))])
    col = _mix(col, (0.20, 0.20, 0.22), _clamp01((0.38 - weave) / 0.26) * 0.20)
    fleck = _clamp01((pfbm(seed + 17, w, h, 18, 18, 1) - 0.72) / 0.12)
    col = _mix(col, (0.80, 0.80, 0.78), fleck * 0.14)
    height = _clamp01(0.50 + 0.24 * weave + 0.16 * n1 + 0.10 * n2)
    return _clamp01(col), height


def _cell_glow(seed):
    """Pale luminous cell (eyes, runes and magical accents)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 9, 9, 2)
    shade = _clamp01(0.62 + 0.18 * n1 + 0.12 * n2 + 0.08 * np.sin(TAU * (3.0 * U + 2.0 * V) + n1))
    col = _ramp(shade, [(0.0, (0.68, 0.72, 0.80)), (0.30, (0.80, 0.84, 0.92)),
                        (0.60, (0.92, 0.94, 1.0)), (0.84, (0.99, 0.99, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    fleck = _clamp01((pfbm(seed + 13, w, h, 22, 22, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.20)
    height = _clamp01(0.46 + 0.20 * n1 + 0.14 * n2)
    return _clamp01(col), height


CELL_PAINTERS = {
    'skin': (_cell_skin, 12.0),
    'hair': (_cell_hair, 18.0),
    'cloth': (_cell_cloth, 8.0),
    'leather': (lambda s: _cell_leather(s, dark=False), 8.0),
    'plate': (_cell_plate, 17.0),
    'gold': (_cell_gold, 16.0),
    'metal': (_cell_metal, 16.0),
    'wood': (_cell_wood, 16.0),
    'gem': (_cell_gem, 17.0),
    'fur': (_cell_fur, 15.0),
    'weave': (_cell_weave, 6.5),
    'iron': (_cell_iron, 18.0),
    'dark_leather': (lambda s: _cell_leather(s, dark=True), 8.0),
    'brass': (_cell_brass, 15.0),
    'cloth_dark': (_cell_cloth_dark, 13.0),
    'glow': (_cell_glow, 9.0),
}


def build_atlas():
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    idxs = (np.arange(CELL_SIZE) - CELL_PAD) % TILE_SIZE
    for idx, name in enumerate(CELL_NAMES):
        fn, strength = CELL_PAINTERS[name]
        tile, height = fn(500 + idx * 10)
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
    path = os.path.join(ASSET_DIR, 'hero_atlas.png')
    npath = os.path.join(ASSET_DIR, 'hero_normal.png')
    write_png(path, albedo)
    write_png(npath, normal)
    print('[atlas] wrote %s + %s (%dx%d)' % (path, npath, ATLAS_SIZE, ATLAS_SIZE))
    return path, npath


# =====================================================================
#  Material registry
# =====================================================================
# (name, atlas cell, preview tint, tintable-at-runtime)
# Runtime tints are applied in js/scene3d.js; the preview tint only affects
# the EEVEE previews (the exported glTF keeps white base colours).
MATERIAL_SPECS = [
    ('Skin', 'skin', None),
    ('Hair', 'hair', None),
    ('Eye', 'glow', None),
    ('Cloth', 'cloth', None),
    ('Leather', 'leather', None),
    ('DarkLeather', 'dark_leather', None),
    ('Fur', 'fur', None),
    ('Iron', 'iron', None),
    ('Brass', 'brass', None),
    ('Gold', 'gold', None),
    ('ClothDark', 'cloth_dark', None),
    ('Glow', 'glow', None),
    ('Cloak', 'weave', '#2c7d55'),
    ('CloakTrim', 'gold', '#e8c86e'),
    ('Armor', 'plate', '#6f8fbe'),
    ('ArmorAccent', 'plate', '#9ab2d6'),
    ('ArmorTrim', 'gold', '#e8c86e'),
    ('ArmorGem', 'gem', '#ffcf6a'),
    ('HelmMetal', 'plate', '#7fa2c8'),
    ('HelmCloth', 'weave', '#4668c4'),
    ('LegsPlate', 'plate', '#6f88b0'),
    ('GlovesPlate', 'plate', '#6f88b0'),
    ('BootsPlate', 'plate', '#6f88b0'),
    ('CapeCloth', 'weave', '#b63f4f'),
    ('CapeTrim', 'gold', '#e8c86e'),
    ('PendantMetal', 'gold', '#e8c86e'),
    ('PendantGem', 'gem', '#9ae8ff'),
    ('RingMetal', 'gold', '#e8c86e'),
    ('RingGem', 'gem', '#ffd166'),
    ('QuiverLeather', 'leather', None),
    ('WeaponMetal', 'metal', '#cdd6e0'),
    ('WeaponWood', 'wood', None),
    ('WeaponAccent', 'gold', '#e8c86e'),
    ('WeaponGem', 'gem', '#9ae8ff'),
    ('BowWood', 'wood', None),
    ('BowString', 'cloth', None),
    ('ShieldPlate', 'plate', '#5f86b8'),
    ('ShieldTrim', 'gold', '#e8c86e'),
    ('ShieldEmblem', 'gem', '#ffd166'),
    ('ArrowMetal', 'metal', '#cdd6e0'),
    ('RobeBody', 'weave', '#7a6fd0'),
    ('RobeBodyAccent', 'cloth', '#a294e4'),
    ('LegsRobe', 'weave', '#6d63c4'),
    ('LegsRobeAccent', 'cloth', '#9083dc'),
    ('GlovesRobe', 'weave', '#6d63c4'),
    ('GlovesRobeAccent', 'cloth', '#9083dc'),
    ('BootsRobe', 'weave', '#6d63c4'),
    ('BootsRobeAccent', 'cloth', '#9083dc'),
    ('LeatherBody', 'leather', '#b98a5a'),
    ('LeatherBodyAccent', 'dark_leather', '#7a5a3a'),
    ('LegsLeather', 'leather', '#ad8052'),
    ('LegsLeatherAccent', 'dark_leather', '#73553a'),
    ('GlovesLeather', 'leather', '#ad8052'),
    ('GlovesLeatherAccent', 'dark_leather', '#73553a'),
    ('BootsLeather', 'leather', '#ad8052'),
    ('BootsLeatherAccent', 'dark_leather', '#73553a'),
    ('CoifLeather', 'leather', '#b08252'),
    ('CoifLeatherAccent', 'dark_leather', '#6e5234'),
]
MAT_INFO = {}
for _i, (_n, _c, _t) in enumerate(MATERIAL_SPECS):
    # Unique roughness + base-colour signature per material so the runtime
    # material cache never collapses distinct hero materials into one.
    rough = 0.78 + 0.01 * (_i % 20)
    fac = [1.0, 1.0, 1.0] if _i < 20 else ([0.99, 0.99, 0.99] if _i < 40 else [0.98, 0.98, 0.98])
    MAT_INFO[_n] = {'cell': _c, 'tint': _t, 'roughness': rough, 'factor': fac}


def clamp(v, lo=0.0, hi=1.0):
    if v < lo:
        return lo
    if v > hi:
        return hi
    return float(v)


def mul_col(col, s):
    return (clamp(col[0] * s), clamp(col[1] * s), clamp(col[2] * s))


def _vnorm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    if l < 1e-9:
        return (0.0, 0.0, 1.0)
    return (v[0] / l, v[1] / l, v[2] / l)


# =====================================================================
#  Mesh builder (MB coords: x = right, y = up, z = forward)
# =====================================================================
class HB:
    def __init__(self, name):
        self.name = name
        self.pos = []
        self.uv = []
        self.col = []
        self.mats = []
        self.weights = []
        self.tris = []

    def vert(self, p, cell, u, v, col, mat, weights):
        idx = len(self.pos)
        self.pos.append((float(p[0]), float(p[1]), float(p[2])))
        self.uv.append(cell_uv(cell, u, v))
        self.col.append((clamp(col[0]), clamp(col[1]), clamp(col[2])))
        self.mats.append(mat)
        if isinstance(weights, dict):
            w = {}
            for k, val in weights.items():
                if val > 0.001:
                    w[k] = float(val)
            if not w:
                w = {'hips': 1.0}
            if len(w) > 4:
                w = dict(sorted(w.items(), key=lambda kv: -kv[1])[:4])
            total = sum(w.values())
            for k in list(w.keys()):
                w[k] = w[k] / total
            self.weights.append(w)
        else:
            self.weights.append({str(weights): 1.0})
        return idx

    def tri(self, a, b, c):
        if a == b or b == c or a == c:
            return
        self.tris.append((a, b, c))


# ---- geometry helpers ----------------------------------------------------
def _frames(pts, ref, closed=False):
    n = len(pts)
    P = [np.array(p, dtype=np.float64) for p in pts]
    T = []
    for i in range(n):
        if closed:
            t = P[(i + 1) % n] - P[(i - 1) % n]
        elif i == 0:
            t = P[1] - P[0]
        elif i == n - 1:
            t = P[n - 1] - P[n - 2]
        else:
            t = P[i + 1] - P[i - 1]
        ln = np.linalg.norm(t)
        if ln < 1e-8:
            t = np.array([0.0, 0.0, 1.0])
        else:
            t = t / ln
        T.append(t)
    refv = np.array(ref, dtype=np.float64)
    rl = np.linalg.norm(refv)
    refv = refv / rl if rl > 1e-8 else np.array([1.0, 0.0, 0.0])
    e1 = refv - np.dot(refv, T[0]) * T[0]
    ln = np.linalg.norm(e1)
    if ln < 1e-6:
        alt = np.array([0.0, 1.0, 0.0]) if abs(float(T[0][1])) < 0.9 else np.array([1.0, 0.0, 0.0])
        e1 = alt - np.dot(alt, T[0]) * T[0]
        ln = np.linalg.norm(e1)
    e1 = e1 / ln
    e1s = [e1]
    for i in range(1, n):
        t = T[i]
        e = e1s[-1] - np.dot(e1s[-1], t) * t
        ln = np.linalg.norm(e)
        if ln < 1e-6:
            e = np.cross(t, e1s[-1])
            ln = np.linalg.norm(e)
            if ln < 1e-6:
                e = np.array([1.0, 0.0, 0.0])
                ln = 1.0
        e1s.append(e / ln)
    frames = []
    for i in range(n):
        t = T[i]
        e1i = e1s[i]
        e2i = np.cross(e1i, t)
        frames.append((t, e1i, e2i))
    return P, frames


def _loft_w(weights, ri):
    if isinstance(weights, (list, tuple)):
        return weights[min(ri, len(weights) - 1)]
    return weights


def loft(hb, rings, segs, mat, cell, col=(1, 1, 1), weights=None,
         cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=1.0, shade=None,
         deform=None):
    """Vertical-axis loft. Rings ordered bottom -> top: {y, cx, cz, rx, rz, rz_b, w, shade}.
    ang=0 at +x, increasing toward +z (front); rz applies for sin>=0, rz_b for sin<0."""
    n = len(rings)
    rows = []
    for ri, r in enumerate(rings):
        cx = r.get('cx', 0.0)
        cz = r.get('cz', 0.0)
        rx = r['rx']
        rz = r.get('rz', rx)
        rz_b = r.get('rz_b', rz)
        w = r.get('w', _loft_w(weights, ri))
        sh = r.get('shade', shade[ri] if shade else 1.0)
        rc = mul_col(col, sh)
        y = r['y']
        row = []
        for j in range(segs + 1):
            ang = TAU * (j % segs) / segs
            ca = math.cos(ang)
            sa = math.sin(ang)
            zr = rz if sa >= 0 else rz_b
            x = cx + rx * ca
            z = cz + zr * sa
            if deform:
                x, y2, z = deform(x, y, z, ang, ri)
                yy = y2
            else:
                yy = y
            u = (j / segs) * uv_u
            v = (ri / max(1, n - 1)) * uv_v
            ww = w(ri, j, segs) if callable(w) else w
            row.append(hb.vert((x, yy, z), cell, u, v, rc, mat, ww))
        rows.append(row)
    for ri in range(n - 1):
        for j in range(segs):
            a = rows[ri][j]
            b = rows[ri][j + 1]
            d = rows[ri + 1][j]
            c = rows[ri + 1][j + 1]
            hb.tri(a, d, c)
            hb.tri(a, c, b)
    if cap_bottom:
        r = rings[0]
        w = r.get('w', _loft_w(weights, 0))
        ww = w(0, 0, segs) if callable(w) else w
        rc = mul_col(col, r.get('shade', shade[0] if shade else 1.0))
        cx = r.get('cx', 0.0)
        cz = r.get('cz', 0.0)
        ci = hb.vert((cx, r['y'], cz), cell, 0.5 * uv_u, 0.0, rc, mat, ww)
        for j in range(segs):
            hb.tri(ci, rows[0][j], rows[0][j + 1])
    if cap_top:
        r = rings[-1]
        w = r.get('w', _loft_w(weights, n - 1))
        ww = w(n - 1, 0, segs) if callable(w) else w
        rc = mul_col(col, r.get('shade', shade[-1] if shade else 1.0))
        cx = r.get('cx', 0.0)
        cz = r.get('cz', 0.0)
        ci = hb.vert((cx, r['y'], cz), cell, 0.5 * uv_u, uv_v, rc, mat, ww)
        for j in range(segs):
            hb.tri(ci, rows[-1][j + 1], rows[-1][j])
    return rows


def partial_loft(hb, rings, segs, phi0, phi1, mat, cell, col=(1, 1, 1),
                 weights=None, uv_u=1.0, uv_v=1.0, shade=None):
    """Partial arc loft around the vertical axis (ang in radians, 0=+x, pi/2=front).
    Rings ordered bottom -> top."""
    n = len(rings)
    rows = []
    for ri, r in enumerate(rings):
        cx = r.get('cx', 0.0)
        cz = r.get('cz', 0.0)
        rx = r['rx']
        rz = r.get('rz', rx)
        rz_b = r.get('rz_b', rz)
        w = r.get('w', weights)
        rc = mul_col(col, r.get('shade', shade[ri] if shade else 1.0))
        y = r['y']
        row = []
        for j in range(segs + 1):
            ang = phi0 + (phi1 - phi0) * (j / segs)
            ca = math.cos(ang)
            sa = math.sin(ang)
            zr = rz if sa >= 0 else rz_b
            x = cx + rx * ca
            z = cz + zr * sa
            u = (j / segs) * uv_u
            v = (ri / max(1, n - 1)) * uv_v
            ww = w(ri, j, segs) if callable(w) else w
            row.append(hb.vert((x, y, z), cell, u, v, rc, mat, ww))
        rows.append(row)
    for ri in range(n - 1):
        for j in range(segs):
            a = rows[ri][j]
            b = rows[ri][j + 1]
            d = rows[ri + 1][j]
            c = rows[ri + 1][j + 1]
            hb.tri(a, d, c)
            hb.tri(a, c, b)
    return rows


def tube(hb, pts, radii, segs, mat, cell, col=(1, 1, 1), weights=None,
         ref=(1, 0, 0), cap_start=True, cap_end=True, uv_u=1.0, uv_v=1.0,
         shade=None):
    """Tube along a polyline. radii: list of scalar or (rx, ry) tuples per point.
    cap_start / cap_end: False (open), True (flat disc), 'round' (domed)."""
    P, frames = _frames(pts, ref)
    n = len(P)
    rows = []
    for i in range(n):
        t, e1, e2 = frames[i]
        rr = radii[i]
        if isinstance(rr, (tuple, list)):
            rx, ry = rr
        else:
            rx = ry = rr
        rc = mul_col(col, shade[i] if shade else 1.0)
        w = weights[i] if isinstance(weights, list) else weights
        row = []
        for j in range(segs + 1):
            ang = TAU * (j % segs) / segs
            p = P[i] + e1 * (rx * math.cos(ang)) + e2 * (ry * math.sin(ang))
            u = (j / segs) * uv_u
            v = (i / max(1, n - 1)) * uv_v
            row.append(hb.vert(p, cell, u, v, rc, mat, w))
        rows.append(row)
    for i in range(n - 1):
        for j in range(segs):
            a = rows[i][j]
            b = rows[i][j + 1]
            d = rows[i + 1][j]
            c = rows[i + 1][j + 1]
            hb.tri(a, d, c)
            hb.tri(a, c, b)

    def cap_ring(ri, sign, mode):
        """Append a rounded dome ring (travel along +sign*t) or flat disc."""
        t, e1, e2 = frames[ri]
        rr = radii[ri]
        rx, ry = (rr[0], rr[1]) if isinstance(rr, (tuple, list)) else (rr, rr)
        w = weights[ri] if isinstance(weights, list) else weights
        rc = mul_col(col, shade[ri] if shade else 1.0)
        base = P[ri]
        rmin = min(rx, ry)
        if mode is True:
            ci = hb.vert(base, cell, 0.5 * uv_u, uv_v if sign > 0 else 0.0, rc, mat, w)
            if sign > 0:
                for j in range(segs):
                    hb.tri(ci, rows[ri][j + 1], rows[ri][j])
            else:
                for j in range(segs):
                    hb.tri(ci, rows[ri][j], rows[ri][j + 1])
            return
        # Domed: two shrink rings plus a pole.
        ring_rows = [rows[ri]]
        offsets = [(0.52, 0.74), (0.84, 0.36)] if sign > 0 else [(0.84, 0.36), (0.52, 0.74)]
        for dist_f, rad_f in offsets:
            new_row = []
            for j in range(segs + 1):
                ang = TAU * (j % segs) / segs
                p = base + t * sign * rmin * dist_f + e1 * (rx * rad_f * math.cos(ang)) + e2 * (ry * rad_f * math.sin(ang))
                u = (j / segs) * uv_u
                new_row.append(hb.vert(p, cell, u, uv_v if sign > 0 else 0.0, rc, mat, w))
            ring_rows.append(new_row)
        if sign > 0:
            # ring_rows ordered base -> ... -> tip
            for k in range(len(ring_rows) - 1):
                r0 = ring_rows[k]
                r1 = ring_rows[k + 1]
                for j in range(segs):
                    hb.tri(r0[j], r1[j], r1[j + 1])
                    hb.tri(r0[j], r1[j + 1], r0[j + 1])
            last = ring_rows[-1]
            ci = hb.vert(base + t * rmin, cell, 0.5 * uv_u, uv_v, rc, mat, w)
            for j in range(segs):
                hb.tri(ci, last[j + 1], last[j])
        else:
            # For the start cap, travel direction is -t; reverse winding so
            # the dome faces outward, then close with the pole at the tip.
            for k in range(len(ring_rows) - 1):
                r0 = ring_rows[k]
                r1 = ring_rows[k + 1]
                for j in range(segs):
                    hb.tri(r0[j], r1[j + 1], r1[j])
                    hb.tri(r0[j], r0[j + 1], r1[j + 1])
            last = ring_rows[-1]
            ci = hb.vert(base - t * rmin, cell, 0.5 * uv_u, 0.0, rc, mat, w)
            for j in range(segs):
                hb.tri(ci, last[j], last[j + 1])

    if cap_end:
        cap_ring(n - 1, 1, cap_end)
    if cap_start:
        cap_ring(0, -1, cap_start)
    return rows


def closed_tube(hb, pts, radii, segs, mat, cell, col=(1, 1, 1), weights=None,
                ref=(0, 1, 0), uv_u=1.0, uv_v=1.0, shade=None):
    P, frames = _frames(pts, ref, closed=True)
    n = len(P)
    ring_frames = frames + [frames[0]]
    ring_pts = list(P) + [P[0]]
    if len(radii) == 1:
        ring_radii = list(radii) * (n + 1)
    else:
        ring_radii = list(radii) + [radii[0]]
    rows = []
    for i in range(n + 1):
        t, e1, e2 = ring_frames[i]
        rr = ring_radii[i]
        rx, ry = (rr[0], rr[1]) if isinstance(rr, (tuple, list)) else (rr, rr)
        sh = shade[i] if shade and i < n else (shade[0] if shade else 1.0)
        rc = mul_col(col, sh)
        w = weights[i] if isinstance(weights, list) and i < n else (weights[0] if isinstance(weights, list) else weights)
        row = []
        for j in range(segs + 1):
            ang = TAU * (j % segs) / segs
            p = ring_pts[i] + e1 * (rx * math.cos(ang)) + e2 * (ry * math.sin(ang))
            u = (j / segs) * uv_u
            v = (i / n) * uv_v
            row.append(hb.vert(p, cell, u, v, rc, mat, w))
        rows.append(row)
    for i in range(n):
        for j in range(segs):
            a = rows[i][j]
            b = rows[i][j + 1]
            d = rows[i + 1][j]
            c = rows[i + 1][j + 1]
            hb.tri(a, d, c)
            hb.tri(a, c, b)


def ellipsoid(hb, center, rx, ry, rz, mat, cell, col=(1, 1, 1), weights=None,
              segs=16, rings=8, rot=None, shade=None):
    """UV ellipsoid. Rings bottom->top along local +Y; lathe-like winding.
    rot: mathutils Quaternion rotating local offsets around center."""
    cx, cy, cz = center
    cvec = Vector((cx, cy, cz))
    rows = []
    # interior rings i = 1 .. rings-1
    for ri in range(1, rings):
        lat = -math.pi / 2 + (ri / rings) * math.pi
        yloc = ry * math.sin(lat)
        rr = math.cos(lat)
        rc = mul_col(col, shade[ri] if shade else 1.0)
        w = weights[ri] if isinstance(weights, list) else weights
        row = []
        for j in range(segs + 1):
            ang = TAU * (j % segs) / segs
            v = Vector((rx * rr * math.cos(ang), yloc, rz * rr * math.sin(ang)))
            if rot is not None:
                v = rot @ v
            p = cvec + v
            u = (j / segs) * 1.0
            vv = (ri / rings)
            row.append(hb.vert((p.x, p.y, p.z), cell, u, vv, rc, mat, w))
        rows.append(row)
    # poles
    bot = Vector((0.0, -ry, 0.0))
    top = Vector((0.0, ry, 0.0))
    if rot is not None:
        bot = rot @ bot
        top = rot @ top
    wb = weights[1] if isinstance(weights, list) else weights
    wt = weights[rings - 1] if isinstance(weights, list) else weights
    rc_b = mul_col(col, shade[1] if shade else 1.0)
    rc_t = mul_col(col, shade[rings - 1] if shade else 1.0)
    pb = cvec + bot
    pt = cvec + top
    bi = hb.vert((pb.x, pb.y, pb.z), cell, 0.5, 0.0, rc_b, mat, wb)
    ti = hb.vert((pt.x, pt.y, pt.z), cell, 0.5, 1.0, rc_t, mat, wt)
    # bottom pole fan: tri(pole, ring_j, ring_{j+1}) (outward -Y)
    for j in range(segs):
        hb.tri(bi, rows[0][j], rows[0][j + 1])
    # between rings
    for ri in range(len(rows) - 1):
        for j in range(segs):
            a = rows[ri][j]
            b = rows[ri][j + 1]
            d = rows[ri + 1][j]
            c = rows[ri + 1][j + 1]
            hb.tri(a, d, c)
            hb.tri(a, c, b)
    # top pole fan: tri(pole, ring_{j+1}, ring_j) (outward +Y)
    for j in range(segs):
        hb.tri(ti, rows[-1][j + 1], rows[-1][j])


def ribbon(hb, p0, p1, w0, w1, thick, mat, cell, col=(1, 1, 1), weights=None,
           normal=(0.0, 0.0, 1.0), nseg=1, shade=None):
    """Flat extruded bar between two points: width across, thickness along normal.
    p0/p1 are MB positions; w0/w1 half-widths; thick half-thickness."""
    A = Vector(p0)
    B = Vector(p1)
    axis = (B - A)
    L = axis.length
    if L < 1e-6:
        return
    ax = axis / L
    nrm = Vector(normal).normalized()
    side = ax.cross(nrm)
    if side.length < 1e-6:
        side = Vector((1.0, 0.0, 0.0))
    side.normalize()
    nrm = side.cross(ax).normalized()
    # Sections along the bar: bottom/top, left/right, front/back at each end.
    def section(center, w, th, s):
        pts = []
        # around the rectangular cross-section: order so winding is outward
        pts.append(center - side * w - nrm * th)
        pts.append(center + side * w - nrm * th)
        pts.append(center + side * w + nrm * th)
        pts.append(center - side * w + nrm * th)
        return pts
    corners0 = section(A, w0, thick, 0)
    corners1 = section(B, w1, thick, 0)
    # 4 side strips
    for k in range(4):
        k2 = (k + 1) % 4
        a0 = corners0[k]
        a1 = corners0[k2]
        b0 = corners1[k]
        b1 = corners1[k2]
        # winding: check outward normal for the strip
        # strips run from A to B; we orient using the cross-section's outward
        # direction (away from the bar axis)
        c0 = hb.vert((a0.x, a0.y, a0.z), cell, k / 4.0, 0.0, col, mat, weights)
        c1 = hb.vert((a1.x, a1.y, a1.z), cell, (k + 1) / 4.0, 0.0, col, mat, weights)
        d0 = hb.vert((b0.x, b0.y, b0.z), cell, k / 4.0, 1.0, col, mat, weights)
        d1 = hb.vert((b1.x, b1.y, b1.z), cell, (k + 1) / 4.0, 1.0, col, mat, weights)
        # outward direction of the strip is roughly the cross-section normal;
        # test with the midpoint vector from the bar axis.
        hb.tri(c0, d0, d1)
        hb.tri(c0, d1, c1)
    # end caps
    cA = A
    ciA = hb.vert((cA.x, cA.y, cA.z), cell, 0.5, 0.0, col, mat, weights)
    ca = [hb.vert((p.x, p.y, p.z), cell, 0.25 + 0.5 * (i % 2), 0.0, col, mat, weights) for i, p in enumerate(corners0)]
    for k in range(4):
        hb.tri(ciA, ca[k], ca[(k + 1) % 4])
    cB = B
    ciB = hb.vert((cB.x, cB.y, cB.z), cell, 0.5, 1.0, col, mat, weights)
    cb = [hb.vert((p.x, p.y, p.z), cell, 0.25 + 0.5 * (i % 2), 1.0, col, mat, weights) for i, p in enumerate(corners1)]
    for k in range(4):
        hb.tri(ciB, cb[(k + 1) % 4], cb[k])


# =====================================================================
#  Skeleton & pose helpers
# =====================================================================
# MB coordinates: +x = character's right, +y = up, +z = forward.
BONES = [
    ('hips', (0, 90, 0), (0, 100, 0), None),
    ('spine', (0, 100, 0), (0, 111, 0), 'hips'),
    ('chest', (0, 111, 0), (0, 131, 0), 'spine'),
    ('neck', (0, 131, 0), (0, 141, 0), 'chest'),
    ('head', (0, 141, 0), (0, 163, 0), 'neck'),
    ('cape', (0, 131, -11), (0, 76, -18), 'chest'),
    ('upperarm_R', (19, 130, 0), (25.8, 101, -1.0), 'chest'),
    ('forearm_R', (25.8, 101, -1.0), (28.2, 76, 1.5), 'upperarm_R'),
    ('hand_R', (28.2, 76, 1.5), (29.2, 68, 2.5), 'forearm_R'),
    ('upperarm_L', (-19, 130, 0), (-25.8, 101, -1.0), 'chest'),
    ('forearm_L', (-25.8, 101, -1.0), (-28.2, 76, 1.5), 'upperarm_L'),
    ('hand_L', (-28.2, 76, 1.5), (-29.2, 68, 2.5), 'forearm_L'),
    ('thigh_R', (9.5, 90, 0), (10.5, 48, 1.2), 'hips'),
    ('shin_R', (10.5, 48, 1.2), (10.0, 10, 0.0), 'thigh_R'),
    ('foot_R', (10.0, 10, 0.0), (10.0, 4, 11.0), 'shin_R'),
    ('thigh_L', (-9.5, 90, 0), (-10.5, 48, 1.2), 'hips'),
    ('shin_L', (-10.5, 48, 1.2), (-10.0, 10, 0.0), 'thigh_L'),
    ('foot_L', (-10.0, 10, 0.0), (-10.0, 4, 11.0), 'shin_L'),
]
BONE_NAMES = [b[0] for b in BONES]

AX_UP = (0.0, 1.0, 0.0)     # MB +y
AX_RIGHT = (1.0, 0.0, 0.0)  # MB +x
AX_FWD = (0.0, 0.0, 1.0)    # MB +z
AX_LEFT = (-1.0, 0.0, 0.0)  # MB -x


def mb_axis(ax):
    """MB axis vector -> Blender axis vector (bx=z, by=-x, bz=y)."""
    return Vector((ax[2], -ax[0], ax[1]))


def mb_point(p):
    """MB point -> Blender point."""
    return Vector((p[2], -p[0], p[1]))


def qrot(axis, ang):
    # MB authoring axes are a mirror image of Blender's frame, so the angle is negated.
    return Quaternion(mb_axis(axis), -ang)


def qrot_deg(axis, deg):
    return qrot(axis, math.radians(deg))


def Q():
    return Quaternion()


class Pose:
    """A pose as world-axis relative rotations (MB axes) per bone."""

    def __init__(self):
        self.rel = {}
        self.loc = (0.0, 0.0, 0.0)  # hips MB delta

    def rot(self, bone, axis, deg):
        self.rel[bone] = qrot_deg(axis, deg) @ self.rel.get(bone, Q())
        return self

    def reset(self, bone):
        self.rel.pop(bone, None)
        return self

    def copy(self):
        p = Pose()
        p.rel = dict(self.rel)
        p.loc = self.loc
        return p

    def blend(self, other, t):
        """Linear blend of two poses (nlerp on relative rotations)."""
        p = Pose()
        for b in BONE_NAMES:
            qa = self.rel.get(b, Q())
            qb = other.rel.get(b, Q())
            q = qa.slerp(qb, t) if (qa != qb) else qa
            p.rel[b] = q
        p.loc = tuple(self.loc[i] + (other.loc[i] - self.loc[i]) * t for i in range(3))
        return p

    def apply(self, arm_obj):
        rest_q = {}
        for name in BONE_NAMES:
            rest_q[name] = arm_obj.data.bones[name].matrix_local.to_quaternion()
        for name in BONE_NAMES:
            pb = arm_obj.pose.bones[name]
            pb.rotation_mode = 'QUATERNION'
            qw = self.rel.get(name, Q())
            rq = rest_q[name]
            pb.rotation_quaternion = rq.inverted() @ qw @ rq
            pb.location = Vector((0, 0, 0))
        pb = arm_obj.pose.bones['hips']
        rq = rest_q['hips']
        d = Vector((self.loc[2], -self.loc[0], self.loc[1]))
        pb.location = rq.inverted() @ d


# =====================================================================
#  Builder helpers
# =====================================================================
def V(x, y, z):
    return (x, y, z)


def lerp(a, b, t):
    return a + (b - a) * t


def clamp01(v):
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else float(v))


def smooth01(t):
    t = clamp01(t)
    return t * t * (3.0 - 2.0 * t)


def ease_in_out(t):
    t = clamp01(t)
    return 0.5 - 0.5 * math.cos(math.pi * t)


def ease_out(t):
    t = clamp01(t)
    return 1.0 - (1.0 - t) * (1.0 - t)


def ease_in(t):
    t = clamp01(t)
    return t * t


def make_loft(hb, rings, segs, mat, cell, col=(1, 1, 1), weights=None,
              cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=1.0, shade=None):
    loft(hb, rings, segs, mat, cell, col, weights, cap_bottom, cap_top, uv_u, uv_v, shade)


def blend_w(a, b, t):
    """Two-bone weight dict."""
    t = clamp01(t)
    if t <= 0.001:
        return {a: 1.0}
    if t >= 0.999:
        return {b: 1.0}
    return {a: 1.0 - t, b: t}


# =====================================================================
#  Body mesh (head, hair, tunic, arms, legs, boots, belt, cloak)
# =====================================================================
def build_body(hb):
    # ---------- torso (tunic) ----------
    torso_rings = [
        {'y': 82.0, 'cz': -0.6, 'rx': 12.2, 'rz': 8.3, 'rz_b': 8.1, 'w': {'hips': 1.0}, 'shade': 0.86},
        {'y': 87.5, 'cz': -0.5, 'rx': 13.6, 'rz': 9.1, 'rz_b': 8.9, 'w': {'hips': 1.0}, 'shade': 0.94},
        {'y': 93.0, 'cz': -0.4, 'rx': 13.0, 'rz': 8.9, 'rz_b': 8.5, 'w': {'hips': 0.7, 'spine': 0.3}, 'shade': 0.92},
        {'y': 98.5, 'cz': -0.3, 'rx': 12.4, 'rz': 8.9, 'rz_b': 8.2, 'w': {'hips': 0.25, 'spine': 0.75}, 'shade': 0.90},
        {'y': 104.5, 'cz': 0.0, 'rx': 12.8, 'rz': 9.2, 'rz_b': 8.4, 'w': {'spine': 1.0}, 'shade': 0.92},
        {'y': 111.0, 'cz': 0.4, 'rx': 14.6, 'rz': 9.9, 'rz_b': 8.9, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 0.96},
        {'y': 118.5, 'cz': 0.7, 'rx': 16.8, 'rz': 10.6, 'rz_b': 9.2, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.5, 'cz': 0.6, 'rx': 17.8, 'rz': 10.1, 'rz_b': 9.2, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 130.5, 'cz': 0.3, 'rx': 17.6, 'rz': 9.0, 'rz_b': 8.7, 'w': {'chest': 1.0}, 'shade': 0.97},
        {'y': 133.5, 'cz': 0.2, 'rx': 13.2, 'rz': 8.0, 'rz_b': 7.8, 'w': {'chest': 1.0}, 'shade': 0.93},
        {'y': 136.0, 'cz': 0.2, 'rx': 8.2, 'rz': 6.2, 'rz_b': 6.0, 'w': {'chest': 0.8, 'neck': 0.2}, 'shade': 0.88},
    ]
    make_loft(hb, torso_rings, 24, 'Cloth', 'cloth', cap_bottom=False, cap_top=False,
              uv_u=1.0, uv_v=1.6)

    # ---------- neck ----------
    tube(hb, [(0, 131.5, 0.4), (0, 136.5, 0.6), (0, 142.0, 0.5)], [6.6, 5.4, 5.0], 18, 'Skin', 'skin',
         weights=[{'chest': 0.7, 'neck': 0.3}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}],
         ref=(1, 0, 0), cap_start=False, cap_end=False, uv_v=0.5)

    # ---------- head ----------
    head_rings = [
        {'y': 139.4, 'cz': 1.6, 'rx': 4.0, 'rz': 4.6, 'rz_b': 4.2, 'w': {'head': 1.0}, 'shade': 0.88},
        {'y': 141.4, 'cz': 1.5, 'rx': 6.4, 'rz': 6.9, 'rz_b': 5.4, 'w': {'head': 1.0}, 'shade': 0.92},
        {'y': 144.2, 'cz': 1.4, 'rx': 8.1, 'rz': 8.4, 'rz_b': 6.2, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': 147.6, 'cz': 1.1, 'rx': 8.8, 'rz': 9.2, 'rz_b': 6.8, 'w': {'head': 1.0}, 'shade': 0.97},
        {'y': 151.2, 'cz': 0.9, 'rx': 9.2, 'rz': 9.6, 'rz_b': 7.2, 'w': {'head': 1.0}, 'shade': 0.99},
        {'y': 154.8, 'cz': 0.6, 'rx': 9.1, 'rz': 9.3, 'rz_b': 7.6, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': 158.0, 'cz': 0.3, 'rx': 8.4, 'rz': 8.4, 'rz_b': 7.4, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': 160.8, 'cz': 0.2, 'rx': 6.9, 'rz': 6.9, 'rz_b': 6.6, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': 162.6, 'cz': 0.2, 'rx': 4.2, 'rz': 4.2, 'rz_b': 4.2, 'w': {'head': 1.0}, 'shade': 0.92},
        {'y': 163.6, 'cz': 0.2, 'rx': 1.6, 'rz': 1.6, 'rz_b': 1.6, 'w': {'head': 1.0}, 'shade': 0.90},
    ]
    make_loft(hb, head_rings, 24, 'Skin', 'skin', cap_bottom=False, cap_top=True, uv_u=1.0, uv_v=0.8)

    # jaw/chin definition: small chin bulge
    ellipsoid(hb, (0, 142.4, 7.3), 3.1, 2.4, 2.1, 'Skin', 'skin', col=(0.96, 0.94, 0.94),
              weights={'head': 1.0}, segs=12, rings=5)

    # nose: bridge + tip + nostril wings
    tube(hb, [(0, 152.6, 8.9), (0, 151.2, 9.7), (0, 149.6, 10.3), (0, 148.6, 10.0)],
         [(0.9, 0.7), (1.0, 0.9), (1.2, 1.1), (1.0, 1.1)], 10, 'Skin', 'skin',
         col=(0.97, 0.92, 0.90), weights={'head': 1.0}, ref=(1, 0, 0),
         cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, (-1.15, 149.0, 9.9), 1.05, 0.9, 1.05, 'Skin', 'skin', col=(0.95, 0.88, 0.86),
              weights={'head': 1.0}, segs=10, rings=5)
    ellipsoid(hb, (1.15, 149.0, 9.9), 1.05, 0.9, 1.05, 'Skin', 'skin', col=(0.95, 0.88, 0.86),
              weights={'head': 1.0}, segs=10, rings=5)

    # brow ridge (subtle skin tubes)
    tube(hb, [(-4.6, 154.5, 8.5), (-2.0, 155.5, 9.0), (2.0, 155.5, 9.0), (4.6, 154.5, 8.5)],
         [1.3, 1.5, 1.5, 1.3], 8, 'Skin', 'skin', col=(0.95, 0.92, 0.90),
         weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)

    # eyes: sclera ellipsoids, iris/pupil discs, upper lids, eyebrow hair tubes
    for sx in (-3.35, 3.35):
        ellipsoid(hb, (sx, 152.1, 8.5), 1.55, 1.25, 0.95, 'Eye', 'glow', col=(0.97, 0.97, 0.98),
                  weights={'head': 1.0}, segs=12, rings=6)
        ellipsoid(hb, (sx, 152.1, 9.15), 0.82, 0.82, 0.42, 'Glow', 'glow', col=(0.42, 0.62, 0.90),
                  weights={'head': 1.0}, segs=12, rings=5)
        ellipsoid(hb, (sx, 152.05, 9.42), 0.44, 0.48, 0.28, 'Glow', 'glow', col=(0.12, 0.14, 0.20),
                  weights={'head': 1.0}, segs=10, rings=4)
        ellipsoid(hb, (sx - 0.22, 152.36, 9.46), 0.16, 0.16, 0.12, 'Eye', 'glow', col=(1.0, 1.0, 1.0),
                  weights={'head': 1.0}, segs=8, rings=3)
        # upper eyelid
        tube(hb, [(sx - 1.7, 152.6, 8.9), (sx - 0.6, 153.15, 9.1), (sx + 0.6, 153.15, 9.1), (sx + 1.7, 152.6, 8.9)],
             [0.5, 0.6, 0.6, 0.5], 8, 'Skin', 'skin', col=(0.90, 0.86, 0.84), weights={'head': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.2)
        # eyebrow
        bx = sx * 0.6
        tube(hb, [(bx - 3.2, 154.35, 8.85), (bx - 1.1, 154.9, 9.15), (bx + 1.5, 154.95, 9.2), (bx + 3.7, 154.5, 8.95)],
             [0.36, 0.52, 0.5, 0.28], 8, 'Hair', 'hair', col=(0.80, 0.74, 0.66), weights={'head': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.35)
        # lower lid subtle
        tube(hb, [(sx - 1.3, 150.9, 8.9), (sx, 150.45, 9.05), (sx + 1.3, 150.9, 8.9)],
             [0.38, 0.44, 0.38], 8, 'Skin', 'skin', col=(0.88, 0.84, 0.82), weights={'head': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.2)

    # cheeks (soft blush highlight), ear ellipsoids
    for sx in (-1.1, 1.1):
        ellipsoid(hb, (sx, 148.6, 8.85), 2.4, 1.8, 1.3, 'Skin', 'skin', col=(0.93, 0.90, 0.90),
                  weights={'head': 1.0}, segs=10, rings=5)
    for sx in (-8.4, 8.4):
        ellipsoid(hb, (sx, 150.6, 1.2), 1.7, 3.4, 2.3, 'Skin', 'skin', col=(0.90, 0.84, 0.82),
                  weights={'head': 1.0}, segs=12, rings=6)
        ellipsoid(hb, (sx, 150.6, 2.0), 1.0, 2.2, 1.2, 'Skin', 'skin', col=(0.72, 0.60, 0.56),
                  weights={'head': 1.0}, segs=10, rings=4)

    # lips (upper lip in 3 lobes, lower lip fuller)
    tube(hb, [(-2.4, 145.4, 8.3), (-1.3, 145.9, 8.75), (0, 145.7, 8.9), (1.3, 145.9, 8.75), (2.4, 145.4, 8.3)],
         [0.7, 0.85, 0.95, 0.85, 0.7], 10, 'Skin', 'skin', col=(0.78, 0.62, 0.58), weights={'head': 1.0},
         ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)
    tube(hb, [(-2.3, 143.6, 8.2), (-1.1, 143.2, 8.75), (0, 143.0, 8.95), (1.1, 143.2, 8.75), (2.3, 143.6, 8.2)],
         [0.75, 0.95, 1.05, 0.95, 0.75], 10, 'Skin', 'skin', col=(0.84, 0.68, 0.62), weights={'head': 1.0},
         ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)
    # mouth line
    tube(hb, [(-2.6, 144.35, 8.5), (-1.2, 144.5, 8.95), (0, 144.55, 9.02), (1.2, 144.5, 8.95), (2.6, 144.35, 8.5)],
         [0.28, 0.3, 0.3, 0.3, 0.28], 8, 'Skin', 'skin', col=(0.52, 0.38, 0.36), weights={'head': 1.0},
         ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.2)

    # ---------- arms: sleeves, skin arms, bracers ----------
    for side, s in (('R', 1), ('L', -1)):
        sh = (s * 19.6, 131.0, 0.4)
        el = (s * 25.8, 101.0, -1.0)
        wr = (s * 28.2, 76.0, 1.5)
        # shoulder cap ellipsoid (sleeve puff)
        ellipsoid(hb, (s * 18.6, 129.2, 0.4), 7.6, 6.6, 7.0, 'Cloth', 'cloth', col=(0.95, 0.95, 0.95),
                  weights={'chest': 0.65, 'upperarm_' + side: 0.35}, segs=14, rings=6)
        # sleeve tube upper arm
        sleeve_pts = [
            (s * 18.2, 132.0, 0.4),
            (s * 20.2, 126.0, 0.0),
            (s * 22.6, 116.0, -0.6),
            (s * 24.6, 107.5, -0.9),
            (s * 25.5, 102.6, -1.0),
        ]
        sleeve_rads = [8.1, 7.4, 6.6, 6.1, 5.9]
        sleeve_w = [{'chest': 0.6, 'upperarm_' + side: 0.4}, {'upperarm_' + side: 1.0}, {'upperarm_' + side: 1.0},
                    {'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}, {'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}]
        tube(hb, sleeve_pts, sleeve_rads, 14, 'Cloth', 'cloth', weights=sleeve_w,
             ref=(1, 0, 0), cap_start=False, cap_end=False, uv_v=0.8)
        # sleeve hem trim ring (rolled cuff)
        closed_tube(hb, [(s * 25.6 + 0.4 * math.cos(TAU * i / 12) * 0, 102.4, -1.0) for i in range(12)],
                    [6.1], 12, 'ClothDark', 'cloth_dark', weights={'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}, uv_v=0.2) if False else None
        # skin arm (elbow to wrist)
        arm_pts = [
            (s * 26.1, 100.2, -0.9),
            (s * 26.9, 93.0, 0.0),
            (s * 27.4, 86.0, 0.7),
            (s * 28.2, 76.6, 1.5),
        ]
        arm_rads = [5.3, 5.0, 4.6, 4.3]
        arm_w = [{'upperarm_' + side: 0.6, 'forearm_' + side: 0.4}, {'forearm_' + side: 1.0},
                 {'forearm_' + side: 1.0}, {'forearm_' + side: 0.6, 'hand_' + side: 0.4}]
        tube(hb, arm_pts, arm_rads, 14, 'Skin', 'skin', col=(0.96, 0.94, 0.93), weights=arm_w,
             ref=(1, 0, 0), cap_start='round', cap_end=False, uv_v=0.6)
        # leather bracer on the forearm (from wrist up toward elbow)
        br_pts = [
            (s * 28.0, 78.0, 1.3),
            (s * 27.3, 85.0, 0.5),
            (s * 26.5, 90.5, -0.2),
        ]
        br_rads = [(4.9, 4.9), (5.2, 5.2), (5.4, 5.4)]
        tube(hb, br_pts, br_rads, 14, 'Leather', 'leather', weights=[{'forearm_' + side: 1.0}, {'forearm_' + side: 1.0},
                                                                      {'forearm_' + side: 0.7, 'upperarm_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.5)
        # brass bracer bands
        for yy, off in ((80.2, 1.0), (87.6, 0.2)):
            rr = 5.25 if yy > 85 else 4.85
            closed_tube(hb, [(s * 27.7 + 0.35 * (1 - off) + 0.35 * math.cos(TAU * i / 12), yy, off + 0.3 * math.sin(TAU * i / 12))
                             for i in range(12)], [(rr + 0.35, rr + 0.35)], 12, 'Brass', 'brass',
                        weights={'forearm_' + side: 1.0}, uv_v=0.25) if False else None

    # ---------- hands ----------
    for side, s in (('R', 1), ('L', -1)):
        wr = (s * 28.2, 76.0, 1.5)
        # palm
        ellipsoid(hb, (s * 28.6, 71.0, 2.2), 2.5, 4.0, 2.3, 'Skin', 'skin', col=(0.95, 0.93, 0.92),
                  weights={'hand_' + side: 1.0}, segs=12, rings=6)
        # fingers (slightly curled)
        fingers = [
            ((-1.6, -2.2), 3.8, 1.05), ((-0.2, -2.6), 4.4, 1.1), ((1.1, -2.6), 4.3, 1.05), ((2.2, -2.0), 3.6, 0.95),
        ]
        for (dx, dz), ln, rad in fingers:
            x0 = s * 28.6 + dx * 0.92
            z0 = 2.2 + dz * 0.55
            pts = [(x0, 68.6, z0 + 0.3), (x0 + dx * 0.05, 68.6 - ln * 0.5, z0 + 0.8), (x0 + dx * 0.1, 68.6 - ln * 0.86, z0 + 1.6)]
            tube(hb, pts, [rad, rad * 0.92, rad * 0.72], 8, 'Skin', 'skin', col=(0.95, 0.92, 0.91),
                 weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.4)
        # thumb
        tube(hb, [(s * 28.8 - s * 1.0, 73.4, 3.4), (s * 28.8 - s * 1.5, 71.4, 4.2), (s * 28.8 - s * 1.7, 69.6, 4.6)],
             [1.25, 1.1, 0.9], 8, 'Skin', 'skin', col=(0.95, 0.92, 0.91), weights={'hand_' + side: 1.0},
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.4)

    # ---------- legs (breeches + boots) ----------
    for side, s in (('R', 1), ('L', -1)):
        hip = (s * 9.5, 91.0, 0.0)
        knee = (s * 10.5, 48.0, 1.2)
        ank = (s * 10.0, 12.0, 0.2)
        # thigh
        th_pts = [(s * 9.2, 93.0, -0.2), (s * 9.9, 82.0, 0.2), (s * 10.2, 68.0, 0.8), (s * 10.5, 56.0, 1.1), (s * 10.5, 49.0, 1.2)]
        th_rads = [(9.2, 9.0), (8.6, 8.4), (7.6, 7.3), (6.9, 6.6), (6.5, 6.3)]
        th_w = [{'hips': 0.7, 'thigh_' + side: 0.3}, {'thigh_' + side: 1.0}, {'thigh_' + side: 1.0},
                {'thigh_' + side: 0.75, 'shin_' + side: 0.25}, {'thigh_' + side: 0.45, 'shin_' + side: 0.55}]
        tube(hb, th_pts, th_rads, 16, 'ClothDark', 'cloth_dark', weights=th_w, ref=(1, 0, 0),
             cap_start=False, cap_end=False, uv_v=0.9)
        # shin
        sh_pts = [(s * 10.5, 50.0, 1.2), (s * 10.4, 40.0, 0.9), (s * 10.2, 26.0, 0.5), (s * 10.0, 16.0, 0.2)]
        sh_rads = [6.3, 5.6, 4.9, 4.6]
        sh_w = [{'thigh_' + side: 0.45, 'shin_' + side: 0.55}, {'shin_' + side: 1.0}, {'shin_' + side: 1.0},
                {'shin_' + side: 0.7, 'foot_' + side: 0.3}]
        tube(hb, sh_pts, sh_rads, 16, 'ClothDark', 'cloth_dark', weights=sh_w, ref=(1, 0, 0),
             cap_start=False, cap_end=False, uv_v=0.8)
        # knee guard patch (leather)
        ellipsoid(hb, (s * 10.6, 49.6, 5.2), 4.2, 3.6, 2.2, 'Leather', 'leather', col=(0.92, 0.88, 0.82),
                  weights={'thigh_' + side: 0.4, 'shin_' + side: 0.6}, segs=12, rings=5)
        # boot shaft
        boot_pts = [(s * 10.0, 5.0, 1.2), (s * 10.0, 9.0, 0.8), (s * 10.0, 16.0, 0.4), (s * 10.0, 22.5, 0.2), (s * 10.0, 25.0, 0.15)]
        boot_rads = [(3.6, 3.9), (3.9, 4.3), (4.2, 4.7), (4.5, 5.0), (4.7, 5.2)]
        boot_w = [{'foot_' + side: 0.6, 'shin_' + side: 0.4}, {'foot_' + side: 0.4, 'shin_' + side: 0.6},
                  {'shin_' + side: 0.8, 'foot_' + side: 0.2}, {'shin_' + side: 0.75, 'foot_' + side: 0.25}, {'shin_' + side: 0.75, 'foot_' + side: 0.25}]
        tube(hb, boot_pts, boot_rads, 16, 'Leather', 'leather', col=(0.94, 0.90, 0.85), weights=boot_w,
             ref=(1, 0, 0), cap_start=False, cap_end=True, uv_v=0.7)
        # boot cuff (rolled leather band with brass trim)
        ellipsoid(hb, (s * 10.0, 24.0, 0.2), 5.4, 2.6, 5.5, 'Leather', 'leather', col=(0.84, 0.80, 0.74),
                  weights={'shin_' + side: 0.6, 'foot_' + side: 0.4}, segs=16, rings=5)
        # brass trim ring on the cuff
        cuff_ring_pts = []
        for i in range(14):
            a = TAU * i / 14
            cuff_ring_pts.append((s * 10.0 + 5.35 * math.cos(a), 24.2, 0.2 + 5.45 * math.sin(a)))
        closed_tube(hb, cuff_ring_pts, [(0.55, 0.55)], 8, 'Brass', 'brass', weights={'shin_' + side: 0.6, 'foot_' + side: 0.4}, uv_v=0.2)
        # boot foot loft (sole flat near y=0.3, toe forward +z)
        foot_rings = [
            {'y': 0.6, 'cx': s * 10.0, 'cz': 2.6, 'rx': 3.7, 'rz': 7.6, 'rz_b': 3.6, 'shade': 0.82},
            {'y': 2.6, 'cx': s * 10.0, 'cz': 2.8, 'rx': 4.1, 'rz': 7.5, 'rz_b': 4.0, 'shade': 0.92},
            {'y': 5.6, 'cx': s * 10.0, 'cz': 2.0, 'rx': 4.3, 'rz': 5.8, 'rz_b': 4.2, 'shade': 0.97},
            {'y': 8.6, 'cx': s * 10.0, 'cz': 0.9, 'rx': 4.3, 'rz': 4.4, 'rz_b': 4.2, 'shade': 1.0},
            {'y': 11.6, 'cx': s * 10.0, 'cz': 0.4, 'rx': 4.0, 'rz': 4.0, 'rz_b': 4.0, 'shade': 0.96},
        ]
        foot_w = [{'foot_' + side: 1.0}, {'foot_' + side: 1.0}, {'foot_' + side: 1.0}, {'foot_' + side: 0.6, 'shin_' + side: 0.4},
                  {'foot_' + side: 0.3, 'shin_' + side: 0.7}]
        loft(hb, foot_rings, 16, 'Leather', 'leather', col=(0.95, 0.90, 0.84), weights=foot_w,
             cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=0.8)
        # toe cap leather reinforcement
        ellipsoid(hb, (s * 10.0, 4.4, 9.2), 3.1, 1.9, 1.8, 'Leather', 'leather', col=(0.80, 0.76, 0.70),
                  weights={'foot_' + side: 1.0}, segs=12, rings=5)

    # ---------- belt with buckle and pouches ----------
    belt_pts = []
    for i in range(30):
        a = TAU * i / 30
        belt_pts.append((13.0 * math.cos(a), 100.5, -0.5 + 9.2 * math.sin(a)))
    closed_tube(hb, belt_pts, [(1.65, 1.15)], 10, 'Leather', 'leather', col=(0.84, 0.80, 0.72),
                weights={'spine': 0.5, 'hips': 0.5}, uv_v=0.35)
    # brass buckle at the front
    ribbon(hb, (0, 97.2, 9.4), (0, 103.8, 9.4), 3.2, 3.2, 0.75, 'Brass', 'brass', col=(1, 1, 1),
           weights={'spine': 0.5, 'hips': 0.5}, normal=(0, 0, 1))
    ribbon(hb, (0, 99.3, 9.9), (0, 101.7, 9.9), 1.8, 1.8, 0.5, 'Gold', 'gold', col=(1, 1, 1),
           weights={'spine': 0.5, 'hips': 0.5}, normal=(0, 0, 1))
    # belt pouches on the hips (leather + brass clasp)
    for sx in (-11.6, 11.6):
        ellipsoid(hb, (sx, 94.6, 2.6), 2.4, 2.9, 2.0, 'Leather', 'leather', col=(0.90, 0.86, 0.80),
                  weights={'hips': 1.0}, segs=12, rings=5)
        ellipsoid(hb, (sx * 1.0, 96.4, 3.6), 0.7, 0.7, 0.6, 'Brass', 'brass', weights={'hips': 1.0}, segs=8, rings=4)
        ribbon(hb, (sx - 2.2, 96.8, 3.0), (sx + 2.2, 96.8, 3.0), 0.5, 0.5, 0.35, 'Leather', 'leather',
               col=(0.72, 0.66, 0.58), weights={'hips': 1.0}, normal=(0, 0, 1))
    # short leather strap over the right shoulder across the chest (baldric for the quiver)
    ribbon(hb, (14.8, 128.5, 6.2), (-6.5, 99.0, 9.4), 1.5, 1.5, 0.7, 'Leather', 'leather',
           col=(0.82, 0.76, 0.68), weights={'chest': 0.75, 'spine': 0.25}, normal=(0, 0, 1))
    # jerkin chest panel (layered leather across the front torso)
    partial_loft(hb, [
        {'y': 97.5, 'cz': 0.6, 'rx': 13.3, 'rz': 9.25, 'w': {'spine': 0.7, 'hips': 0.3}, 'shade': 0.90},
        {'y': 104.0, 'cz': 1.2, 'rx': 13.8, 'rz': 9.55, 'w': {'spine': 0.6, 'chest': 0.4}, 'shade': 0.96},
        {'y': 112.0, 'cz': 1.8, 'rx': 15.4, 'rz': 10.4, 'w': {'chest': 0.9, 'spine': 0.1}, 'shade': 1.0},
        {'y': 119.0, 'cz': 2.0, 'rx': 17.3, 'rz': 10.95, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 126.0, 'cz': 1.8, 'rx': 17.9, 'rz': 10.4, 'w': {'chest': 1.0}, 'shade': 0.96},
        {'y': 131.0, 'cz': 1.2, 'rx': 16.8, 'rz': 9.3, 'w': {'chest': 1.0}, 'shade': 0.90},
    ], 10, math.pi * 0.40, math.pi * 1.60, 'Leather', 'leather', col=(0.92, 0.88, 0.82),
        uv_u=0.5, uv_v=1.0)
    # lacing cords across the jerkin (brass cord tubes)
    for yy, zz, rx, rz in ((104.0, 0.6, 13.8, 9.6), (112.0, 1.8, 15.4, 10.5), (119.0, 2.0, 17.3, 11.0), (125.5, 1.8, 17.9, 10.5)):
        pts = []
        for k in range(-3, 4):
            a = math.pi * 0.5 + k * 0.20
            pts.append((rx * math.cos(a) * 1.005, yy, zz + rz * math.sin(a) * 1.005))
        tube(hb, pts, [0.55] * len(pts), 6, 'Brass', 'brass', col=(0.90, 0.86, 0.80),
             weights={'chest': 0.8, 'spine': 0.2} if yy > 110 else {'spine': 0.7, 'hips': 0.3},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)

    # ---------- cloak: shoulder mantle + hood cowl + back cape ----------
    # shoulder mantle arcs over the upper torso (135 deg to 405 deg, i.e. back to front to back)
    mant_rings = [
        {'y': 128.0, 'cz': 0.3, 'rx': 18.6, 'rz': 10.9, 'rz_b': 9.8, 'shade': 0.90, 'w': {'chest': 1.0}},
        {'y': 132.0, 'cz': 0.3, 'rx': 18.9, 'rz': 10.2, 'rz_b': 9.3, 'shade': 0.96, 'w': {'chest': 1.0}},
        {'y': 135.0, 'cz': 0.4, 'rx': 17.4, 'rz': 9.0, 'rz_b': 8.4, 'shade': 1.0, 'w': {'chest': 1.0}},
        {'y': 136.6, 'cz': 0.4, 'rx': 14.2, 'rz': 7.6, 'rz_b': 7.2, 'shade': 0.95, 'w': {'chest': 1.0}},
    ]
    partial_loft(hb, mant_rings, 18, math.radians(128), math.radians(412), 'Cloak', 'weave', col=(1, 1, 1),
                 uv_u=1.0, uv_v=0.4)
    # mantle rim tubes (rolled hem at the bottom edge of the mantle)
    rim_b = []
    rim_t = []
    for i in range(19):
        a = math.radians(128 + (412 - 128) * i / 18)
        ca = math.cos(a)
        sa = math.sin(a)
        rim_b.append((18.7 * ca, 128.0, 0.3 + (10.95 if sa >= 0 else 9.9) * sa))
        rim_t.append((18.9 * ca, 132.0, 0.3 + (10.2 if sa >= 0 else 9.35) * sa))
    tube(hb, rim_b, [(1.5, 1.5)] * len(rim_b), 8, 'CloakTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
         ref=(0, 0, 1), cap_start=True, cap_end=True, uv_v=0.3)
    tube(hb, rim_t, [(1.3, 1.3)] * len(rim_t), 8, 'Cloak', 'weave', col=(0.90, 0.90, 0.90), weights={'chest': 1.0},
         ref=(0, 0, 1), cap_start=True, cap_end=True, uv_v=0.3)
    # hood cowl bunched behind the neck (bulging ellipsoid + fold tubes)
    ellipsoid(hb, (0, 132.6, -8.4), 11.2, 5.6, 4.6, 'Cloak', 'weave', col=(0.96, 0.96, 0.96),
              weights={'chest': 0.8, 'neck': 0.2}, segs=18, rings=6)
    for sx in (-6.6, -2.4, 2.4, 6.6):
        tube(hb, [(sx, 128.4, -10.4), (sx * 0.92, 130.4, -12.6), (sx * 0.8, 134.4, -12.2)],
             [1.4, 1.6, 1.2], 8, 'Cloak', 'weave', col=(0.88, 0.88, 0.88),
             weights={'chest': 0.7, 'neck': 0.3}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)

    # back cape: partial loft from shoulders down to mid-calf, weighted chest -> cape bone
    cape_rings = []
    ys = [130.5, 123.0, 113.0, 101.0, 88.0, 76.0]
    for k, yy in enumerate(ys):
        t = k / (len(ys) - 1)
        if yy > 120:
            w = {'chest': 1.0}
        elif yy > 108:
            w = {'chest': 0.65, 'cape': 0.35}
        elif yy > 96:
            w = {'cape': 0.75, 'chest': 0.25}
        else:
            w = {'cape': 1.0}
        cape_rings.append({
            'y': yy, 'cz': -9.6 - 4.0 * t, 'rx': 18.2 - 2.0 * t, 'rz': 1.2, 'rz_b': 11.4 + 4.6 * t,
            'shade': 0.98 - 0.06 * t, 'w': w,
        })
    # arc from back-left (around 200 deg) to back-right (340 deg); rings bottom -> top
    partial_loft(hb, list(reversed(cape_rings)), 20, math.radians(196), math.radians(344), 'Cloak', 'weave', col=(1, 1, 1),
                 uv_u=1.0, uv_v=1.2)
    # cape hem trim tube (gold band along the bottom edge)
    hem_pts = []
    hem_pts_in = []
    a0, a1 = math.radians(196), math.radians(344)
    for i in range(21):
        a = a0 + (a1 - a0) * i / 20
        hem_pts.append(((18.2 - 2.0) * math.cos(a), 76.0, -9.6 - 4.0 + (11.4 + 4.6) * math.sin(a)))
    tube(hb, hem_pts, [(1.5, 1.2)] * len(hem_pts), 8, 'CloakTrim', 'gold', col=(1, 1, 1), weights={'cape': 1.0},
         ref=(0, 1, 0), cap_start=True, cap_end=True, uv_v=0.25)
    # cape fold ridges running vertically (subtle cloth folds)
    folds = [205, 228, 250, 270, 290, 312, 335]
    for fi, deg in enumerate(folds):
        a = math.radians(deg)
        pts = []
        rads = []
        for k, yy in enumerate([128.0, 119.0, 108.0, 96.0, 84.0, 77.0]):
            t = k / 5.0
            cz = -9.6 - 4.0 * (1.0 - (yy - 76) / 54.0) - 1.2
            rz_b = 11.4 + 4.6 * (1.0 - (yy - 76) / 54.0) + 0.9
            rx = 18.2 - 2.0 * (1.0 - (yy - 76) / 54.0)
            pts.append((rx * math.cos(a), yy, cz + rz_b * math.sin(a) + 0.9))
            rads.append(0.9 if k > 0 else 1.2)
        w = {'chest': 1.0} if fi == 0 else {'cape': 1.0}
        tube(hb, pts, rads, 7, 'Cloak', 'weave', col=(0.88, 0.88, 0.88), weights=[{'chest': 1.0}, {'chest': 0.6, 'cape': 0.4},
                                                                                  {'cape': 1.0}, {'cape': 1.0}, {'cape': 1.0}, {'cape': 1.0}],
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.8)
    # shoulder brooch clasp at the front-left collar
    ellipsoid(hb, (-8.4, 131.4, 9.2), 2.6, 2.9, 1.3, 'CloakTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
              segs=14, rings=6)
    ellipsoid(hb, (-8.4, 131.4, 10.1), 1.35, 1.55, 0.6, 'PendantGem', 'gem', col=(0.70, 0.90, 1.0), weights={'chest': 1.0},
              segs=12, rings=5)


HAIR_CAP = (0.0, 158.0, 0.6, 10.2, 6.2, 9.4)  # xc, yc, zc, rx, ry, rz


def _hair_cap_front(x, y):
    xc, yc, zc, rx, ry, rz = HAIR_CAP
    q = 1.0 - (x / rx) ** 2 - ((y - yc) / ry) ** 2
    return zc + rz * math.sqrt(max(q, 0.0))


def _hair_cap_back(x, y):
    xc, yc, zc, rx, ry, rz = HAIR_CAP
    q = 1.0 - (x / rx) ** 2 - ((y - yc) / ry) ** 2
    return zc - rz * math.sqrt(max(q, 0.0))


def build_hair(hb):
    xc, yc, zc, rx, ry, rz = HAIR_CAP
    # skull cap: covers the crown, temples and back of the head (hairline emerges at the forehead)
    ellipsoid(hb, (xc, yc, zc), rx, ry, rz, 'Hair', 'hair', col=(0.80, 0.74, 0.66),
              weights={'head': 1.0}, segs=24, rings=10)
    # combed strands sweeping from the hairline over the crown and down the back
    strand_x = [0.0, 1.4, -1.4, 3.0, -3.0, 4.9, -4.9, 6.9, -6.9, 8.8, -8.8]
    front = [(155.9, 1.0, 1.25, 0.58), (157.4, 0.97, 1.55, 0.7), (159.3, 0.90, 1.6, 0.72),
             (161.3, 0.84, 1.5, 0.68), (162.8, 0.68, 1.2, 0.56), (163.7, 0.40, 0.8, 0.4)]
    back = [(163.4, 0.40, 0.9, 0.58), (161.2, 0.36, 1.1, 0.68), (158.2, 0.34, 1.25, 0.75),
            (154.8, 0.30, 1.15, 0.7), (151.6, 0.30, 0.9, 0.55)]
    for x0 in strand_x:
        pts = []
        rads = []
        for yy, fr, w_, t_ in front:
            xx = x0 * fr
            pts.append((xx, yy, _hair_cap_front(xx, yy) + 0.26))
            rads.append((w_, t_))
        pts.append((x0 * 0.06, 164.28, zc + 0.6))
        rads.append((0.75, 0.42))
        for yy, fr, w_, t_ in back:
            xx = x0 * fr if x0 != 0 else 0.0
            pts.append((xx, yy, _hair_cap_back(xx, yy) - 0.28))
            rads.append((w_, t_))
        tube(hb, pts, rads, 10, 'Hair', 'hair', col=(0.95, 0.90, 0.82), weights={'head': 1.0},
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=1.3)
    # short crown tufts
    crown = [
        ([-3.4, 162.4, 2.2], [-2.0, 164.5, 0.4], [0.2, 163.6, -2.8]),
        ([3.4, 162.4, 2.2], [2.0, 164.5, 0.4], [-0.2, 163.6, -2.8]),
    ]
    for pts in crown:
        tube(hb, pts, [(1.5, 0.85), (1.55, 0.85), (1.2, 0.65)], 9, 'Hair', 'hair', col=(0.94, 0.88, 0.80),
             weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    # side locks in front of the ears (combed back)
    locks = [
        ([(-8.6, 154.6, 4.2), (-8.9, 150.8, 4.7), (-8.4, 146.9, 5.0)], [(1.4, 0.75), (1.35, 0.7), (0.85, 0.5)]),
        ([(-8.0, 154.2, 5.4), (-7.1, 150.6, 6.0), (-6.2, 147.2, 6.0)], [(1.3, 0.7), (1.2, 0.6), (0.8, 0.45)]),
        ([(8.6, 154.6, 4.2), (8.9, 150.8, 4.7), (8.4, 146.9, 5.0)], [(1.4, 0.75), (1.35, 0.7), (0.85, 0.5)]),
        ([(8.0, 154.2, 5.4), (7.1, 150.6, 6.0), (6.2, 147.2, 6.0)], [(1.3, 0.7), (1.2, 0.6), (0.8, 0.45)]),
    ]
    for pts, rads in locks:
        tube(hb, pts, rads, 9, 'Hair', 'hair', col=(0.92, 0.88, 0.80), weights={'head': 1.0},
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.6)
    # back mane: overlapping strands falling from the crown to the neck/shoulders
    back_strands = [
        ([(-5.5, 161.5, -6.6), (-6.4, 157.5, -8.7), (-6.0, 151.0, -9.0), (-5.2, 144.5, -8.6)], [2.0, 2.3, 2.2, 1.5]),
        ([(5.5, 161.5, -6.6), (6.4, 157.5, -8.7), (6.0, 151.0, -9.0), (5.2, 144.5, -8.6)], [2.0, 2.3, 2.2, 1.5]),
        ([(-2.2, 162.5, -5.5), (-2.4, 158.0, -8.9), (-2.3, 151.0, -9.4), (-2.2, 144.0, -8.8)], [2.3, 2.6, 2.4, 1.7]),
        ([(2.2, 162.5, -5.5), (2.4, 158.0, -8.9), (2.3, 151.0, -9.4), (2.2, 144.0, -8.8)], [2.3, 2.6, 2.4, 1.7]),
        ([(0.0, 162.0, -6.2), (0.0, 157.6, -9.1), (0.0, 150.5, -9.6), (0.0, 143.8, -9.0)], [2.6, 2.8, 2.5, 1.8]),
    ]
    for pts, rads in back_strands:
        tube(hb, pts, [(r, r * 0.72) for r in rads], 11, 'Hair', 'hair', col=(0.96, 0.92, 0.86),
             weights=[{'head': 1.0}, {'head': 1.0}, {'head': 0.8, 'neck': 0.2}, {'neck': 0.4, 'chest': 0.6}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.9)
    # hair strands behind the ears
    for sx in (-8.6, 8.6):
        tube(hb, [(sx, 154.8, -3.0), (sx * 0.94, 149.5, -4.6), (sx * 0.88, 144.8, -4.6)],
             [(1.8, 1.2), (1.9, 1.3), (1.3, 0.9)], 10, 'Hair', 'hair', col=(0.90, 0.86, 0.80),
             weights=[{'head': 1.0}, {'head': 1.0}, {'head': 0.6, 'neck': 0.4}],
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.5)


def make_hair_hb():
    hb = HB('HeroHair')
    build_hair(hb)
    return hb


def make_body_hb():
    hb = HB('HeroBody')
    build_body(hb)
    return hb


# =====================================================================
#  Gear overlays
# =====================================================================
# Shared sculpting helpers (also used by the weapon and shield builders).
def _gear_stud(hb, p, r, mat, cell, weights, col=(1, 1, 1), ry=None, rz=None, segs=8, rings=3):
    ellipsoid(hb, p, r, r if ry is None else ry, r if rz is None else rz, mat, cell, col=col,
              weights=weights, segs=segs, rings=rings)


def _gear_ring(hb, cx, cy, cz, rx, rz, tube_r, mat, cell, weights, segs=24, tube_segs=8,
               col=(1, 1, 1), uv_v=0.25, rz_b=None):
    """Closed horizontal ring tube around the body / limb axis +y at height cy."""
    pts = []
    for i in range(segs):
        a = TAU * i / segs
        ca, sa = math.cos(a), math.sin(a)
        zr = rz if sa >= 0 else (rz_b if rz_b is not None else rz)
        pts.append((cx + rx * ca, cy, cz + zr * sa))
    tr = tuple(tube_r) if isinstance(tube_r, (tuple, list)) else (tube_r, tube_r)
    closed_tube(hb, pts, [tr] * segs, tube_segs, mat, cell, col=col, weights=weights, ref=(0, 1, 0), uv_v=uv_v)


def _gear_ring_plane(hb, cx, cy, cz, rx, ry, tube_r, mat, cell, weights, segs=20, tube_segs=8,
                     col=(1, 1, 1), uv_v=0.25, ref=(0, 0, 1)):
    """Closed ring tube lying in a vertical (x-y) plane facing the viewer."""
    pts = [(cx + rx * math.cos(TAU * i / segs), cy + ry * math.sin(TAU * i / segs), cz) for i in range(segs)]
    tr = tuple(tube_r) if isinstance(tube_r, (tuple, list)) else (tube_r, tube_r)
    closed_tube(hb, pts, [tr] * segs, tube_segs, mat, cell, col=col, weights=weights, ref=ref, uv_v=uv_v)


def _loft_surf(rings, y, ang_deg, off=0.0):
    """Point on a lofted vertical surface: interpolated ring radii at height y and angle (deg, 90 = front)."""
    r0, r1 = rings[0], rings[-1]
    for i in range(len(rings) - 1):
        a0, a1 = rings[i], rings[i + 1]
        if y <= a1['y']:
            r0, r1 = a0, a1
            break
    t = clamp01((y - r0['y']) / max(1e-6, r1['y'] - r0['y']))
    cz = lerp(r0.get('cz', 0.0), r1.get('cz', 0.0), t)
    rx = lerp(r0['rx'], r1['rx'], t)
    rz = lerp(r0.get('rz', r0['rx']), r1.get('rz', r1['rx']), t)
    rz_b = lerp(r0.get('rz_b', rz), r1.get('rz_b', rz), t)
    ang = math.radians(ang_deg)
    ca, sa = math.cos(ang), math.sin(ang)
    zr = rz if sa >= 0 else rz_b
    return ((rx + off) * ca, y, cz + (zr + off) * sa)


def _front_surf(rings, x, y, off=0.0):
    """Point on the front (+z) of a lofted vertical surface at lateral offset x and height y."""
    r0, r1 = rings[0], rings[-1]
    for i in range(len(rings) - 1):
        a0, a1 = rings[i], rings[i + 1]
        if y <= a1['y']:
            r0, r1 = a0, a1
            break
    t = clamp01((y - r0['y']) / max(1e-6, r1['y'] - r0['y']))
    cz = lerp(r0.get('cz', 0.0), r1.get('cz', 0.0), t)
    rx = lerp(r0['rx'], r1['rx'], t)
    rz = lerp(r0.get('rz', r0['rx']), r1.get('rz', r1['rx']), t)
    sa = math.sqrt(max(0.0, 1.0 - (x / max(rx, 1e-6)) ** 2))
    return (x, y, cz + (rz + off) * sa)


def _arc_pts(rx, rz, cz, y, a0_deg, a1_deg, n, off=0.0, rz_b=None, cx=0.0):
    out = []
    for i in range(n):
        a = math.radians(a0_deg + (a1_deg - a0_deg) * i / max(1, n - 1))
        ca, sa = math.cos(a), math.sin(a)
        zr = rz if sa >= 0 else (rz_b if rz_b is not None else rz)
        out.append((cx + (rx + off) * ca, y, cz + (zr + off) * sa))
    return out


def _helix_wrap(hb, p0, p1, radius, turns, tube_r, mat, cell, col=(1, 1, 1), weights=None,
                segs=7, npts=32, uv_v=0.9):
    """Helical leather strap wrapping a straight shaft from p0 to p1."""
    a = Vector(p0)
    b = Vector(p1)
    axis = b - a
    L = axis.length
    if L < 1e-6:
        return
    t = axis / L
    ref = Vector((0.0, 0.0, 1.0)) if abs(t.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    e1 = (ref - t * ref.dot(t)).normalized()
    e2 = t.cross(e1)
    pts = []
    for i in range(npts + 1):
        s = i / npts
        ang = turns * TAU * s
        p = a + axis * s + e1 * (radius * math.cos(ang)) + e2 * (radius * math.sin(ang))
        pts.append((p.x, p.y, p.z))
    tube(hb, pts, [tube_r] * (npts + 1), segs, mat, cell, col=col, weights=weights, ref=(0, 1, 0),
         cap_start='round', cap_end='round', uv_v=uv_v)


def _axis_ring(hb, centre, axis, radius, tube_r, mat, cell, col=(1, 1, 1), weights=None,
               segs=12, tube_segs=6, uv_v=0.2):
    """Ring tube in the plane perpendicular to `axis` at `centre`."""
    c = Vector(centre)
    t = Vector(axis).normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(t.y) < 0.9 else Vector((0.0, 0.0, 1.0))
    e1 = (ref - t * ref.dot(t)).normalized()
    e2 = t.cross(e1)
    pts = []
    for i in range(segs):
        ang = TAU * i / segs
        p = c + e1 * (radius * math.cos(ang)) + e2 * (radius * math.sin(ang))
        pts.append((p.x, p.y, p.z))
    rr = tuple(tube_r) if isinstance(tube_r, (tuple, list)) else (tube_r, tube_r)
    closed_tube(hb, pts, [rr] * segs, tube_segs, mat, cell, col=col, weights=weights, ref=(0, 1, 0), uv_v=uv_v)


# ---------------------------------------------------------------------
#  Plate cuirass (metal family, body slot)
# ---------------------------------------------------------------------
def build_gear_armor(hb):
    """Sculpted plate cuirass: raised breastplate, gold filigree, gorget collar,
    chest medallion, layered pauldrons and hanging tassets."""
    rings = [
        {'y': 99.8, 'cz': 0.2, 'rx': 14.0, 'rz': 10.0, 'rz_b': 9.0, 'w': {'spine': 0.7, 'hips': 0.3}, 'shade': 0.90},
        {'y': 104.6, 'cz': 0.4, 'rx': 14.8, 'rz': 10.6, 'rz_b': 9.3, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 0.95},
        {'y': 111.5, 'cz': 0.6, 'rx': 16.4, 'rz': 11.25, 'rz_b': 9.85, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 0.99},
        {'y': 119.5, 'cz': 0.7, 'rx': 18.2, 'rz': 11.75, 'rz_b': 10.25, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 126.0, 'cz': 0.6, 'rx': 18.6, 'rz': 11.05, 'rz_b': 9.75, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 130.6, 'cz': 0.3, 'rx': 18.6, 'rz': 10.05, 'rz_b': 9.1, 'w': {'chest': 1.0}, 'shade': 0.94},
        {'y': 133.6, 'cz': 0.2, 'rx': 15.4, 'rz': 8.8, 'rz_b': 8.2, 'w': {'chest': 1.0}, 'shade': 0.88},
    ]
    loft(hb, rings, 28, 'Armor', 'plate', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.6)

    # raised breastplate panel across the front of the cuirass
    bp = [
        {'y': 104.9, 'cz': 0.4, 'rx': 15.1, 'rz': 11.0, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 1.0},
        {'y': 111.5, 'cz': 0.6, 'rx': 16.85, 'rz': 11.72, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 1.0},
        {'y': 119.5, 'cz': 0.7, 'rx': 18.65, 'rz': 12.25, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.5, 'cz': 0.6, 'rx': 18.9, 'rz': 11.4, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 128.6, 'cz': 0.4, 'rx': 18.25, 'rz': 10.28, 'w': {'chest': 1.0}, 'shade': 0.94},
    ]
    partial_loft(hb, bp, 10, math.radians(61), math.radians(119), 'ArmorAccent', 'plate',
                 col=(0.98, 0.98, 0.98), uv_u=0.6, uv_v=1.3)
    bp_w = [{'spine': 0.65, 'hips': 0.35}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0}, {'chest': 1.0}, {'chest': 1.0}]
    for ang in (61.8, 118.2):
        pts = [_loft_surf(bp, yy, ang, 0.05) for yy in (105.0, 111.5, 119.5, 125.5, 128.3)]
        tube(hb, pts, [0.38, 0.46, 0.48, 0.44, 0.32], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=bp_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)

    # raised central keel ridge
    keel = [_loft_surf(bp, yy, 90.0, 0.3) for yy in (105.2, 111.5, 119.5, 125.5, 128.2)]
    tube(hb, keel, [0.72, 0.88, 0.95, 0.82, 0.55], 8, 'ArmorAccent', 'plate', col=(0.99, 0.99, 0.99),
         weights=bp_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)

    # gold filigree scrolls flanking the keel
    ys = [106.0, 109.2, 113.0, 117.0, 121.4, 125.4, 127.6]
    deltas = [4.5, 13.0, 20.5, 24.0, 23.0, 18.0, 9.0]
    sw = [{'spine': 0.6, 'hips': 0.4}, {'spine': 0.6, 'hips': 0.4}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0},
          {'chest': 1.0}, {'chest': 1.0}, {'chest': 1.0}]
    for sgn in (-1, 1):
        pts = [_loft_surf(bp, yy, 90.0 + sgn * d, 0.14) for yy, d in zip(ys, deltas)]
        tube(hb, pts, [0.34, 0.46, 0.52, 0.56, 0.52, 0.44, 0.28], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=sw, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        # curled scroll end near the shoulder
        curl = [_loft_surf(bp, yy, 90.0 + sgn * (d + 6.5), 0.14)
                for yy, d in zip((125.6, 126.6, 127.2, 127.6), (17.0, 15.5, 12.0, 9.0))]
        tube(hb, curl, [0.40, 0.36, 0.28, 0.18], 6, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=[{'chest': 1.0}] * 4, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)

    # rivets on the breastplate
    for xx, yy in ((-7.6, 124.6), (7.6, 124.6), (-6.6, 107.6), (6.6, 107.6)):
        _gear_stud(hb, _front_surf(bp, xx, yy, 0.08), 0.42, 'ArmorTrim', 'gold',
                   {'chest': 1.0} if yy > 110 else {'spine': 0.6, 'hips': 0.4})

    # raised backplate with a spine ridge and gold trim
    bk = [
        {'y': 104.8, 'cz': 0.4, 'rx': 14.9, 'rz': 10.6, 'rz_b': 9.85, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 0.95},
        {'y': 111.5, 'cz': 0.6, 'rx': 16.5, 'rz': 11.25, 'rz_b': 10.4, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 0.98},
        {'y': 119.5, 'cz': 0.7, 'rx': 18.3, 'rz': 11.75, 'rz_b': 10.8, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 126.0, 'cz': 0.6, 'rx': 18.7, 'rz': 11.05, 'rz_b': 10.3, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 130.6, 'cz': 0.3, 'rx': 18.7, 'rz': 10.05, 'rz_b': 9.6, 'w': {'chest': 1.0}, 'shade': 0.93},
    ]
    partial_loft(hb, bk, 10, math.radians(235), math.radians(305), 'ArmorAccent', 'plate',
                 col=(0.94, 0.94, 0.94), uv_u=0.6, uv_v=1.2)
    bk_w = [{'spine': 0.65, 'hips': 0.35}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0}, {'chest': 1.0}, {'chest': 1.0}]
    spine = [_loft_surf(bk, yy, 270.0, 0.28) for yy in (105.0, 111.5, 119.5, 126.0, 130.3)]
    tube(hb, spine, [0.55, 0.72, 0.8, 0.72, 0.45], 8, 'ArmorTrim', 'gold', col=(1, 1, 1),
         weights=bk_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    for ang in (236.5, 303.5):
        pts = [_loft_surf(bk, yy, ang, 0.04) for yy in (105.2, 111.5, 119.5, 126.0, 130.4)]
        tube(hb, pts, [0.34, 0.42, 0.44, 0.4, 0.3], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=bk_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    for yy, ang in ((108.2, 262.0), (108.2, 278.0), (121.0, 258.0), (121.0, 282.0), (127.8, 270.0)):
        _gear_stud(hb, _loft_surf(bk, yy, ang, 0.12), 0.42, 'ArmorTrim', 'gold',
                   {'chest': 1.0} if yy > 110 else {'spine': 0.6, 'hips': 0.4})

    # gorget collar around the neck base
    collar = [
        {'y': 132.6, 'cz': 0.2, 'rx': 14.8, 'rz': 8.9, 'rz_b': 8.3, 'shade': 0.90, 'w': {'chest': 1.0}},
        {'y': 134.6, 'cz': 0.25, 'rx': 11.8, 'rz': 8.0, 'rz_b': 7.4, 'shade': 0.96, 'w': {'chest': 1.0}},
        {'y': 136.6, 'cz': 0.3, 'rx': 9.5, 'rz': 7.1, 'rz_b': 6.8, 'shade': 1.0, 'w': {'chest': 0.8, 'neck': 0.2}},
        {'y': 137.5, 'cz': 0.3, 'rx': 8.9, 'rz': 6.8, 'rz_b': 6.5, 'shade': 0.95, 'w': {'chest': 0.7, 'neck': 0.3}},
    ]
    loft(hb, collar, 24, 'Armor', 'plate', col=(0.97, 0.97, 0.97), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.4)
    _gear_ring(hb, 0.0, 137.3, 0.3, 8.95, 6.85, (0.70, 0.70), 'ArmorTrim', 'gold', {'chest': 0.75, 'neck': 0.25}, segs=24, uv_v=0.25)
    _gear_ring(hb, 0.0, 134.7, 0.25, 11.9, 8.1, (0.72, 0.62), 'ArmorTrim', 'gold', {'chest': 1.0}, segs=24, rz_b=7.5, uv_v=0.25)
    for ang in (35.0, 145.0, 90.0):
        _gear_stud(hb, _loft_surf(collar, 135.4, ang, 0.1), 0.48, 'ArmorTrim', 'gold', {'chest': 1.0}, ry=0.62, rz=0.48)

    # waist band trim with a buckle plate and gem
    _gear_ring(hb, 0.0, 101.2, 0.2, 14.25, 10.25, (1.15, 1.0), 'ArmorTrim', 'gold', {'spine': 0.7, 'hips': 0.3},
               segs=28, rz_b=9.25, uv_v=0.3)
    ellipsoid(hb, (0, 101.6, 10.55), 2.4, 1.75, 0.95, 'ArmorTrim', 'gold', col=(1, 1, 1),
              weights={'spine': 0.7, 'hips': 0.3}, segs=14, rings=4)
    ellipsoid(hb, (0, 101.6, 11.25), 1.05, 0.95, 0.7, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95),
              weights={'spine': 0.7, 'hips': 0.3}, segs=12, rings=4)
    for xx in (-7.0, -4.4, 4.4, 7.0, -9.2):
        zz = 0.2 + 10.3 * math.sqrt(max(0.0, 1 - (xx / 14.4) ** 2)) + 0.4
        _gear_stud(hb, (xx, 101.5, zz), 0.44, 'ArmorTrim', 'gold', {'spine': 0.7, 'hips': 0.3})

    # chest medallion: gold disc, ring, inner boss, gem, studs and flanking wings
    ellipsoid(hb, (0, 119.7, 13.5), 4.5, 4.5, 1.1, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=20, rings=6)
    _gear_ring_plane(hb, 0.0, 119.7, 13.85, 4.25, 4.25, (0.62, 0.62), 'ArmorTrim', 'gold', {'chest': 1.0}, segs=20, tube_segs=7, uv_v=0.25)
    ellipsoid(hb, (0, 119.7, 14.1), 3.05, 3.05, 0.85, 'ArmorTrim', 'gold', col=(0.98, 0.98, 0.98), weights={'chest': 1.0}, segs=18, rings=5)
    ellipsoid(hb, (0, 119.7, 14.75), 2.1, 2.4, 1.0, 'ArmorGem', 'gem', col=(0.97, 0.97, 0.97), weights={'chest': 1.0}, segs=16, rings=5)
    for k in range(10):
        a = TAU * k / 10 + 0.15
        _gear_stud(hb, (3.95 * math.cos(a), 119.7 + 3.95 * math.sin(a), 13.95), 0.44, 'ArmorTrim', 'gold', {'chest': 1.0}, ry=0.44, rz=0.42)
    for sgn in (-1, 1):
        wing = [(sgn * 2.6, 120.9, 13.9), (sgn * 4.9, 122.3, 13.55), (sgn * 7.0, 122.3, 12.85), (sgn * 8.3, 121.0, 12.3)]
        tube(hb, wing, [0.72, 0.58, 0.48, 0.28], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, (0, 115.2, 13.15), 1.25, 1.6, 0.72, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=12, rings=4)
    ellipsoid(hb, (0, 114.4, 13.75), 0.62, 0.78, 0.5, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95), weights={'chest': 1.0}, segs=10, rings=3)

    # layered pauldrons on both shoulders: dome, hanging lame, crest ridge, rim band, boss and studs
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 20.0
        pw = {'chest': 0.55, 'upperarm_' + side: 0.45}
        ellipsoid(hb, (cx, 130.6, 0.3), 8.4, 6.9, 8.3, 'Armor', 'plate', col=(1, 1, 1), weights=pw, segs=18, rings=7)
        ellipsoid(hb, (s * 21.2, 126.4, 0.1), 7.3, 3.4, 7.5, 'ArmorAccent', 'plate', col=(0.95, 0.95, 0.95),
                  weights={'upperarm_' + side: 0.8, 'chest': 0.2}, segs=16, rings=5)
        _gear_ring(hb, cx, 128.8, 0.3, 8.55, 8.45, (0.86, 0.72), 'ArmorTrim', 'gold', pw, segs=22, tube_segs=7, uv_v=0.25)
        crest = [(s * 13.2, 133.0, 0.3), (s * 17.0, 136.8, 0.3), (s * 22.5, 136.4, 0.3), (s * 26.6, 133.4, 0.2), (s * 28.2, 129.8, 0.1)]
        tube(hb, crest, [0.95, 1.25, 1.3, 1.1, 0.72], 8, 'ArmorAccent', 'plate', col=(0.96, 0.96, 0.96),
             weights=pw, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.6)
        crest_trim = [(s * 13.4, 133.6, 0.5), (s * 17.0, 137.4, 0.5), (s * 22.5, 137.0, 0.5), (s * 26.4, 134.0, 0.4), (s * 28.1, 130.4, 0.3)]
        tube(hb, crest_trim, [0.4, 0.56, 0.6, 0.5, 0.32], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=pw, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)
        # outer boss with gem
        ellipsoid(hb, (s * 24.9, 130.5, 0.3), 1.7, 2.3, 2.5, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=pw, segs=14, rings=5)
        ellipsoid(hb, (s * 25.75, 130.5, 0.3), 0.85, 1.25, 1.4, 'ArmorGem', 'gem', col=(0.97, 0.97, 0.97), weights=pw, segs=12, rings=4)
        # studs around the rim band
        for k in range(6):
            a = TAU * k / 6 + 0.5
            _gear_stud(hb, (cx + 8.6 * math.cos(a), 128.7, 0.3 + 8.5 * math.sin(a)), 0.46, 'ArmorTrim', 'gold', pw, ry=0.46, rz=0.44)
        # rivets on the hanging lame
        for k in range(3):
            a = TAU * k / 3 + 0.7
            _gear_stud(hb, (s * 21.2 + 5.4 * math.cos(a), 125.4, 0.1 + 5.6 * math.sin(a)), 0.4, 'ArmorTrim', 'gold',
                       {'upperarm_' + side: 0.8, 'chest': 0.2})

    # hanging tassets over the hips (front-outer arc each side)
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        tw = {'hips': 0.65, 'thigh_' + side: 0.35}
        t_rings = [
            {'y': 91.6, 'cz': 0.2, 'rx': 14.15, 'rz': 10.45, 'rz_b': 9.5, 'w': tw, 'shade': 0.88},
            {'y': 95.4, 'cz': 0.2, 'rx': 14.35, 'rz': 10.55, 'rz_b': 9.6, 'w': tw, 'shade': 0.95},
            {'y': 99.4, 'cz': 0.2, 'rx': 14.3, 'rz': 10.4, 'rz_b': 9.5, 'w': {'hips': 0.9, 'thigh_' + side: 0.1}, 'shade': 1.0},
        ]
        a0, a1 = (8.0, 86.0) if s > 0 else (94.0, 172.0)
        partial_loft(hb, t_rings, 7, math.radians(a0), math.radians(a1), 'ArmorAccent', 'plate',
                     col=(0.94, 0.94, 0.94), uv_u=0.6, uv_v=0.9)
        hem = _arc_pts(14.15, 10.45, 0.2, 91.6, a0 + 2, a1 - 2, 8, off=0.08, rz_b=9.5)
        tube(hb, hem, [0.36] * 8, 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=tw, ref=(1, 0, 0),
             cap_start='round', cap_end='round', uv_v=0.4)
        mid = _arc_pts(14.3, 10.5, 0.2, 95.6, a0 + 4, a1 - 4, 6, off=0.1, rz_b=9.55)
        tube(hb, mid, [0.30] * 6, 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=tw, ref=(1, 0, 0),
             cap_start='round', cap_end='round', uv_v=0.3)
        for i, ang in enumerate((a0 + 8, (a0 + a1) * 0.5, a1 - 8)):
            _gear_stud(hb, _arc_pts(14.15, 10.45, 0.2, 93.2, ang, ang, 1, off=0.12, rz_b=9.5)[0], 0.42, 'ArmorTrim', 'gold', tw)

    # arm harness: plate sleeves down the upper arm, elbow cops and vambraces to the wrist
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        uw = [{'chest': 0.6, 'upperarm_' + side: 0.4}, {'upperarm_' + side: 1.0}, {'upperarm_' + side: 1.0},
              {'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}, {'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}]
        sleeve_pts = [(s * 18.2, 132.0, 0.4), (s * 20.2, 126.0, 0.0), (s * 22.6, 116.0, -0.6),
                      (s * 24.6, 107.5, -0.9), (s * 25.5, 102.6, -1.0)]
        tube(hb, sleeve_pts, [(8.3, 8.1), (7.75, 7.55), (6.95, 6.8), (6.45, 6.3), (6.2, 6.05)], 14, 'Armor', 'plate',
             col=(1, 1, 1), weights=uw, ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.8)
        _gear_ring(hb, s * 24.4, 108.4, -0.9, 6.55, 6.4, (0.46, 0.38), 'ArmorTrim', 'gold',
                   {'upperarm_' + side: 0.75, 'forearm_' + side: 0.25}, segs=14, tube_segs=6, uv_v=0.2)
        ew = {'upperarm_' + side: 0.35, 'forearm_' + side: 0.65}
        ellipsoid(hb, (s * 26.0, 100.4, -0.7), 5.55, 5.2, 5.4, 'ArmorAccent', 'plate', col=(0.97, 0.97, 0.97),
                  weights=ew, segs=16, rings=6)
        _gear_ring(hb, s * 26.0, 100.6, -0.85, 5.65, 5.5, (0.44, 0.36), 'ArmorTrim', 'gold', ew, segs=14, tube_segs=6, uv_v=0.2)
        vw = [{'upperarm_' + side: 0.35, 'forearm_' + side: 0.65}, {'forearm_' + side: 1.0}, {'forearm_' + side: 1.0},
              {'forearm_' + side: 0.7, 'hand_' + side: 0.3}]
        vpts = [(s * 26.1, 99.4, -0.75), (s * 26.9, 92.4, 0.05), (s * 27.5, 85.4, 0.75), (s * 28.1, 78.4, 1.38)]
        tube(hb, vpts, [(5.95, 5.85), (5.8, 5.68), (5.55, 5.45), (4.98, 4.9)], 14, 'Armor', 'plate', col=(1, 1, 1),
             weights=vw, ref=(1, 0, 0), cap_start=False, cap_end=False, uv_v=0.7)
        _gear_ring(hb, s * 28.0, 79.4, 1.35, 4.88, 4.78, (0.42, 0.36), 'ArmorTrim', 'gold',
                   {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, segs=14, tube_segs=6, uv_v=0.2)


# ---------------------------------------------------------------------
#  Robe harness (robe family, body slot)
# ---------------------------------------------------------------------
def build_gear_armor_robe(hb):
    """Woven robe top: draped tunic with overlapping lapel, sash belt, collar cord,
    chest brooch, shoulder cape and hem trim."""
    rings = [
        {'y': 97.6, 'cz': 0.2, 'rx': 13.2, 'rz': 9.7, 'rz_b': 8.8, 'w': {'spine': 0.7, 'hips': 0.3}, 'shade': 0.90},
        {'y': 103.6, 'cz': 0.4, 'rx': 14.2, 'rz': 10.2, 'rz_b': 9.1, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 0.95},
        {'y': 111.0, 'cz': 0.6, 'rx': 16.1, 'rz': 10.9, 'rz_b': 9.7, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 0.99},
        {'y': 119.0, 'cz': 0.7, 'rx': 17.9, 'rz': 11.35, 'rz_b': 10.1, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.5, 'cz': 0.6, 'rx': 18.2, 'rz': 10.65, 'rz_b': 9.5, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 130.4, 'cz': 0.3, 'rx': 18.2, 'rz': 9.75, 'rz_b': 8.9, 'w': {'chest': 1.0}, 'shade': 0.94},
        {'y': 133.4, 'cz': 0.2, 'rx': 15.0, 'rz': 8.55, 'rz_b': 8.0, 'w': {'chest': 1.0}, 'shade': 0.88},
        {'y': 137.2, 'cz': 0.25, 'rx': 10.4, 'rz': 7.4, 'rz_b': 6.9, 'w': {'chest': 0.75, 'neck': 0.25}, 'shade': 0.82},
    ]
    loft(hb, rings, 26, 'RobeBody', 'weave', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=0.4, uv_v=0.45)

    # overlapping front lapel panel
    lp = [
        {'y': 98.4, 'cz': 0.2, 'rx': 13.45, 'rz': 9.95, 'w': {'spine': 0.7, 'hips': 0.3}, 'shade': 1.0},
        {'y': 103.6, 'cz': 0.4, 'rx': 14.5, 'rz': 10.5, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 1.0},
        {'y': 111.0, 'cz': 0.6, 'rx': 16.35, 'rz': 11.18, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 1.0},
        {'y': 119.0, 'cz': 0.7, 'rx': 18.15, 'rz': 11.6, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.5, 'cz': 0.6, 'rx': 18.45, 'rz': 10.9, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 128.2, 'cz': 0.4, 'rx': 17.6, 'rz': 9.85, 'w': {'chest': 1.0}, 'shade': 0.94},
    ]
    partial_loft(hb, lp, 9, math.radians(64), math.radians(116), 'RobeBodyAccent', 'cloth',
                 col=(0.96, 0.96, 0.96), uv_u=0.28, uv_v=0.4)
    lp_w = [{'spine': 0.7, 'hips': 0.3}, {'spine': 0.65, 'hips': 0.35}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0},
            {'chest': 1.0}, {'chest': 1.0}]
    for ang in (64.8, 115.2):
        pts = [_loft_surf(lp, yy, ang, 0.05) for yy in (98.6, 103.6, 111.0, 119.0, 125.5, 128.0)]
        tube(hb, pts, [0.34, 0.42, 0.48, 0.5, 0.46, 0.34], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=lp_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)

    # sash belt with buckle, gem brooch and hanging cord ends
    _gear_ring(hb, 0.0, 99.8, 0.2, 13.85, 9.85, (1.32, 1.05), 'RobeBodyAccent', 'cloth', {'spine': 0.65, 'hips': 0.35},
               segs=28, rz_b=8.95, uv_v=0.3)
    _gear_ring(hb, 0.0, 99.8, 0.2, 13.85, 9.85, (0.72, 0.62), 'ArmorTrim', 'gold', {'spine': 0.65, 'hips': 0.35},
               segs=28, rz_b=8.95, uv_v=0.25)
    ellipsoid(hb, (0, 99.8, 10.85), 2.1, 1.75, 0.85, 'ArmorTrim', 'gold', col=(1, 1, 1),
              weights={'spine': 0.65, 'hips': 0.35}, segs=14, rings=4)
    ellipsoid(hb, (0, 99.8, 11.45), 0.95, 0.95, 0.62, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95),
              weights={'spine': 0.65, 'hips': 0.35}, segs=12, rings=4)
    for sgn in (-1, 1):
        cord = [(sgn * 1.3, 98.6, 10.75), (sgn * 1.7, 94.2, 10.6), (sgn * 2.0, 89.0, 10.2), (sgn * 2.1, 86.4, 9.9)]
        tube(hb, cord, [0.38, 0.36, 0.32, 0.26], 6, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=[{'spine': 0.6, 'hips': 0.4}, {'spine': 0.5, 'hips': 0.5}, {'hips': 0.9, 'spine': 0.1}, {'hips': 1.0}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        ellipsoid(hb, (sgn * 2.1, 85.4, 9.85), 0.62, 0.72, 0.52, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'hips': 1.0}, segs=10, rings=3)

    # collar cord loop around the neck
    collar = [
        {'y': 131.8, 'cz': 0.2, 'rx': 15.2, 'rz': 8.6, 'rz_b': 8.2, 'w': {'chest': 1.0}, 'shade': 0.95},
        {'y': 135.2, 'cz': 0.25, 'rx': 11.2, 'rz': 7.8, 'rz_b': 7.2, 'w': {'chest': 0.8, 'neck': 0.2}, 'shade': 1.0},
        {'y': 137.4, 'cz': 0.28, 'rx': 9.4, 'rz': 7.1, 'rz_b': 6.8, 'w': {'chest': 0.7, 'neck': 0.3}, 'shade': 0.92},
    ]
    loft(hb, collar, 22, 'RobeBodyAccent', 'cloth', col=(0.95, 0.95, 0.95), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.3)
    _gear_ring(hb, 0.0, 137.2, 0.28, 9.45, 7.15, (0.78, 0.68), 'ArmorTrim', 'gold', {'chest': 0.75, 'neck': 0.25}, segs=22, uv_v=0.25)

    # chest brooch (gold oval with gem and two curls)
    ellipsoid(hb, (0, 118.6, 12.75), 3.1, 4.1, 1.0, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=18, rings=5)
    _gear_ring_plane(hb, 0.0, 118.6, 13.05, 2.85, 3.85, (0.55, 0.55), 'ArmorTrim', 'gold', {'chest': 1.0}, segs=18, tube_segs=7, uv_v=0.25)
    ellipsoid(hb, (0, 118.6, 13.5), 1.55, 2.2, 0.85, 'ArmorGem', 'gem', col=(0.97, 0.97, 0.97), weights={'chest': 1.0}, segs=16, rings=5)
    for sgn in (-1, 1):
        curl = [(sgn * 2.8, 118.2, 12.8), (sgn * 4.6, 117.2, 12.3), (sgn * 5.6, 115.4, 11.9), (sgn * 5.2, 114.2, 11.8)]
        tube(hb, curl, [0.5, 0.44, 0.36, 0.2], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)

    # drape folds along the sides and front skirt of the robe top
    for sgn in (-1, 1):
        fold = [_loft_surf(rings, yy, 90.0 + sgn * 36.0, 0.12) for yy in (99.2, 106.0, 114.0, 121.0, 126.0)]
        tube(hb, fold, [0.26, 0.36, 0.42, 0.4, 0.3], 6, 'RobeBodyAccent', 'cloth', col=(0.93, 0.93, 0.93),
             weights=[{'hips': 0.8, 'spine': 0.2}, {'spine': 0.8, 'hips': 0.2}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0}, {'chest': 1.0}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.8)
        back_fold = [_loft_surf(rings, yy, 270.0 + sgn * 28.0, 0.12) for yy in (100.0, 108.0, 116.0, 124.0)]
        tube(hb, back_fold, [0.24, 0.34, 0.38, 0.28], 6, 'RobeBodyAccent', 'cloth', col=(0.9, 0.9, 0.9),
             weights=[{'hips': 0.7, 'spine': 0.3}, {'spine': 0.8, 'hips': 0.2}, {'spine': 0.4, 'chest': 0.6}, {'chest': 1.0}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.7)

    # shoulder cape mantle draped over the shoulders
    mantle = [
        {'y': 123.2, 'cz': 0.6, 'rx': 18.7, 'rz': 11.3, 'rz_b': 10.4, 'w': {'chest': 1.0}, 'shade': 0.90},
        {'y': 127.0, 'cz': 0.45, 'rx': 19.0, 'rz': 10.4, 'rz_b': 9.4, 'w': {'chest': 1.0}, 'shade': 0.97},
        {'y': 130.2, 'cz': 0.3, 'rx': 18.9, 'rz': 9.8, 'rz_b': 8.9, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 132.6, 'cz': 0.2, 'rx': 16.4, 'rz': 9.0, 'rz_b': 8.3, 'w': {'chest': 1.0}, 'shade': 0.92},
    ]
    partial_loft(hb, mantle, 14, math.radians(20), math.radians(340), 'RobeBodyAccent', 'cloth',
                 col=(0.94, 0.94, 0.94), uv_u=1.0, uv_v=0.7)
    hem = _arc_pts(18.75, 11.35, 0.6, 123.3, 21, 339, 16, off=0.06, rz_b=10.4)
    tube(hb, hem, [0.3] * 16, 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, ref=(1, 0, 0),
         cap_start='round', cap_end='round', uv_v=0.5)

    # flowing cloth sleeves down the upper arm and forearm to the cuff
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        uw = [{'chest': 0.6, 'upperarm_' + side: 0.4}, {'upperarm_' + side: 1.0}, {'upperarm_' + side: 1.0},
              {'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}, {'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}]
        sleeve_pts = [(s * 18.2, 132.0, 0.4), (s * 20.2, 126.0, 0.0), (s * 22.6, 116.0, -0.6),
                      (s * 24.6, 107.5, -0.9), (s * 25.5, 102.6, -1.0)]
        tube(hb, sleeve_pts, [(8.35, 8.15), (7.8, 7.6), (7.05, 6.9), (6.6, 6.45), (6.35, 6.2)], 14, 'RobeBody', 'weave',
             col=(1, 1, 1), weights=uw, ref=(1, 0, 0), cap_start=False, cap_end='round', uv_u=0.4, uv_v=0.4)
        # sleeve folds (two soft ridges) and a gold cuff band at the elbow
        arm_dir = Vector((s * 7.3, -29.4, -1.4)).normalized()
        e1 = Vector((arm_dir.y, -arm_dir.x, 0.0)).normalized()
        e2 = arm_dir.cross(e1).normalized()
        for ang in (math.radians(-38), math.radians(218)):
            dirv = e1 * math.cos(ang) + e2 * math.sin(ang)
            fold = [Vector(sleeve_pts[0]) + dirv * 7.25, Vector(sleeve_pts[2]) + dirv * 5.55, Vector(sleeve_pts[4]) + dirv * 5.1]
            tube(hb, fold, [0.26, 0.34, 0.3], 6, 'RobeBodyAccent', 'cloth', col=(0.9, 0.9, 0.9), weights=uw[:3],
                 ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.45)
        _gear_ring(hb, s * 24.5, 108.2, -0.9, 6.75, 6.6, (0.5, 0.4), 'ArmorTrim', 'gold',
                   {'upperarm_' + side: 0.75, 'forearm_' + side: 0.25}, segs=14, tube_segs=6, uv_v=0.2)
        fw = [{'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}, {'forearm_' + side: 1.0}, {'forearm_' + side: 1.0},
              {'forearm_' + side: 0.75, 'hand_' + side: 0.25}]
        fpts = [(s * 25.7, 101.0, -0.95), (s * 26.5, 93.6, -0.05), (s * 27.2, 86.4, 0.68), (s * 27.9, 78.9, 1.32)]
        tube(hb, fpts, [(5.9, 5.8), (5.72, 5.62), (5.48, 5.38), (4.95, 4.87)], 14, 'RobeBody', 'weave', col=(0.97, 0.97, 0.97),
             weights=fw, ref=(1, 0, 0), cap_start=False, cap_end=False, uv_u=0.4, uv_v=0.35)
        _gear_ring(hb, s * 28.0, 80.0, 1.28, 5.02, 4.92, (0.44, 0.36), 'ArmorTrim', 'gold',
                   {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, segs=14, tube_segs=6, uv_v=0.2)


# ---------------------------------------------------------------------
#  Leather jerkin (leather family, body slot)
# ---------------------------------------------------------------------
def build_gear_armor_leather(hb):
    """Leather jerkin: fitted hide torso with raised front panel, stitch seams,
    crossing chest straps with brass buckles, belt and shoulder caps."""
    rings = [
        {'y': 98.6, 'cz': 0.2, 'rx': 13.1, 'rz': 9.55, 'rz_b': 8.6, 'w': {'spine': 0.7, 'hips': 0.3}, 'shade': 0.90},
        {'y': 103.8, 'cz': 0.4, 'rx': 13.9, 'rz': 10.0, 'rz_b': 8.9, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 0.95},
        {'y': 111.0, 'cz': 0.6, 'rx': 15.5, 'rz': 10.6, 'rz_b': 9.4, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 0.99},
        {'y': 119.0, 'cz': 0.7, 'rx': 17.2, 'rz': 11.1, 'rz_b': 9.8, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.5, 'cz': 0.6, 'rx': 17.5, 'rz': 10.35, 'rz_b': 9.3, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 130.4, 'cz': 0.3, 'rx': 17.4, 'rz': 9.45, 'rz_b': 8.6, 'w': {'chest': 1.0}, 'shade': 0.94},
        {'y': 133.6, 'cz': 0.2, 'rx': 14.2, 'rz': 8.4, 'rz_b': 7.8, 'w': {'chest': 1.0}, 'shade': 0.88},
    ]
    loft(hb, rings, 26, 'LeatherBody', 'leather', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.05)

    # raised front panel (dark leather)
    fp = [
        {'y': 101.2, 'cz': 0.4, 'rx': 14.15, 'rz': 10.2, 'w': {'spine': 0.65, 'hips': 0.35}, 'shade': 1.0},
        {'y': 111.0, 'cz': 0.6, 'rx': 15.7, 'rz': 10.82, 'w': {'spine': 0.5, 'chest': 0.5}, 'shade': 1.0},
        {'y': 119.0, 'cz': 0.7, 'rx': 17.4, 'rz': 11.32, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.5, 'cz': 0.6, 'rx': 17.72, 'rz': 10.58, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 128.4, 'cz': 0.4, 'rx': 17.0, 'rz': 9.55, 'w': {'chest': 1.0}, 'shade': 0.94},
    ]
    partial_loft(hb, fp, 9, math.radians(66), math.radians(114), 'LeatherBodyAccent', 'dark_leather',
                 col=(0.96, 0.96, 0.96), uv_u=0.55, uv_v=0.8)
    fp_w = [{'spine': 0.65, 'hips': 0.35}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0}, {'chest': 1.0}, {'chest': 1.0}]
    # raised stitch seams flanking the panel
    for ang in (66.8, 113.2):
        pts = [_loft_surf(fp, yy, ang, 0.04) for yy in (101.4, 111.0, 119.0, 125.5, 128.2)]
        tube(hb, pts, [0.34, 0.4, 0.44, 0.4, 0.3], 6, 'LeatherBodyAccent', 'dark_leather', col=(0.85, 0.85, 0.85),
             weights=fp_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
    # centre seam with studs
    seam = [_loft_surf(fp, yy, 90.0, 0.05) for yy in (101.6, 111.0, 119.0, 125.5, 128.2)]
    tube(hb, seam, [0.28, 0.34, 0.36, 0.32, 0.24], 6, 'LeatherBodyAccent', 'dark_leather', col=(0.82, 0.82, 0.82),
         weights=fp_w, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
    for yy in (104.6, 109.6, 115.6, 121.4, 126.6):
        _gear_stud(hb, _loft_surf(fp, yy, 90.0, 0.18), 0.36, 'ArmorTrim', 'gold',
                   {'spine': 0.6, 'hips': 0.4} if yy < 110 else {'chest': 1.0}, ry=0.36, rz=0.3)

    # crossing chest straps from the shoulders down to a brass buckle at the waist
    strap_a = [_loft_surf(fp, 128.6, 56.0, 0.22), _loft_surf(fp, 123.2, 67.0, 0.24), _loft_surf(fp, 116.0, 78.0, 0.26),
               _loft_surf(fp, 108.6, 86.0, 0.24), _loft_surf(fp, 101.8, 90.0, 0.2)]
    strap_b = [_loft_surf(fp, 128.6, 124.0, 0.22), _loft_surf(fp, 123.2, 113.0, 0.24), _loft_surf(fp, 116.0, 102.0, 0.26),
               _loft_surf(fp, 108.6, 94.0, 0.24), _loft_surf(fp, 101.8, 90.0, 0.2)]
    sw_a = [{'chest': 1.0}, {'chest': 1.0}, {'chest': 0.9, 'spine': 0.1}, {'spine': 0.6, 'chest': 0.4}, {'spine': 0.6, 'hips': 0.4}]
    for pts in (strap_a, strap_b):
        tube(hb, pts, [(1.12, 0.55)] * 5, 7, 'LeatherBodyAccent', 'dark_leather', col=(0.88, 0.88, 0.88),
             weights=sw_a, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.7)
    # brass buckles riding the straps at the crossing and shoulders
    ellipsoid(hb, _loft_surf(fp, 116.2, 90.0, 0.52), 1.35, 1.25, 0.6, 'Brass', 'brass', col=(1, 1, 1),
              weights={'chest': 0.8, 'spine': 0.2}, segs=12, rings=4)
    ellipsoid(hb, _loft_surf(fp, 116.2, 90.0, 0.85), 0.7, 0.62, 0.42, 'Brass', 'brass', col=(0.9, 0.9, 0.9),
              weights={'chest': 0.8, 'spine': 0.2}, segs=10, rings=3)
    for sgn in (-1, 1):
        px = _loft_surf(fp, 124.0, 90.0 + sgn * 22.0, 0.4)
        ellipsoid(hb, px, 0.8, 0.8, 0.45, 'Brass', 'brass', col=(1, 1, 1), weights={'chest': 1.0}, segs=10, rings=3)

    # waist belt with buckle and hip studs
    _gear_ring(hb, 0.0, 100.2, 0.2, 13.7, 9.85, (1.55, 1.12), 'LeatherBodyAccent', 'dark_leather', {'spine': 0.7, 'hips': 0.3},
               segs=28, rz_b=8.9, uv_v=0.35)
    ellipsoid(hb, (0, 100.2, 10.75), 2.3, 1.75, 0.8, 'Brass', 'brass', col=(1, 1, 1), weights={'spine': 0.7, 'hips': 0.3}, segs=14, rings=4)
    ellipsoid(hb, (0, 100.2, 11.3), 1.25, 0.95, 0.6, 'Brass', 'brass', col=(0.92, 0.92, 0.92), weights={'spine': 0.7, 'hips': 0.3}, segs=12, rings=4)
    for xx in (-9.0, -5.5, 5.5, 9.0):
        zz = 0.2 + 9.9 * math.sqrt(max(0.0, 1 - (xx / 13.9) ** 2)) + 0.2
        _gear_stud(hb, (xx, 100.0, zz), 0.42, 'Brass', 'brass', {'spine': 0.7, 'hips': 0.3})

    # leather shoulder caps with brass studs
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        pw = {'chest': 0.5, 'upperarm_' + side: 0.5}
        ellipsoid(hb, (s * 19.6, 130.8, 0.2), 7.2, 5.6, 6.9, 'LeatherBody', 'leather', col=(0.95, 0.95, 0.95), weights=pw, segs=16, rings=6)
        ellipsoid(hb, (s * 20.4, 128.2, 0.2), 6.6, 2.4, 6.7, 'LeatherBodyAccent', 'dark_leather', col=(0.9, 0.9, 0.9),
                  weights={'upperarm_' + side: 0.75, 'chest': 0.25}, segs=14, rings=4)
        _gear_ring(hb, s * 19.6, 129.8, 0.2, 7.35, 7.0, (0.62, 0.55), 'Brass', 'brass', pw, segs=20, tube_segs=6, uv_v=0.25)
        for k in range(4):
            a = TAU * k / 4 + 0.6
            _gear_stud(hb, (s * 19.6 + 7.3 * math.cos(a), 129.9, 0.2 + 6.95 * math.sin(a)), 0.42, 'Brass', 'brass', pw, ry=0.42, rz=0.4)

    # back yoke seam and studs
    yoke = [_loft_surf(rings, yy, 270.0, 0.06) for yy in (101.0, 109.0, 117.0, 124.0, 128.6)]
    tube(hb, yoke, [0.28, 0.34, 0.38, 0.34, 0.26], 6, 'LeatherBodyAccent', 'dark_leather', col=(0.84, 0.84, 0.84),
         weights=[{'spine': 0.7, 'hips': 0.3}, {'spine': 0.6, 'chest': 0.4}, {'chest': 1.0}, {'chest': 1.0}, {'chest': 1.0}],
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
    for yy in (106.0, 114.0, 122.0):
        _gear_stud(hb, _loft_surf(rings, yy, 270.0, 0.16), 0.36, 'Brass', 'brass',
                   {'spine': 0.7, 'hips': 0.3} if yy < 110 else {'chest': 1.0}, ry=0.36, rz=0.3)

    # leather sleeves down the upper arm and forearm, with an elbow patch and brass bands
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        uw = [{'chest': 0.6, 'upperarm_' + side: 0.4}, {'upperarm_' + side: 1.0}, {'upperarm_' + side: 1.0},
              {'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}, {'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}]
        sleeve_pts = [(s * 18.2, 132.0, 0.4), (s * 20.2, 126.0, 0.0), (s * 22.6, 116.0, -0.6),
                      (s * 24.6, 107.5, -0.9), (s * 25.5, 102.6, -1.0)]
        tube(hb, sleeve_pts, [(8.3, 8.1), (7.75, 7.55), (7.0, 6.85), (6.5, 6.35), (6.25, 6.1)], 14, 'LeatherBody', 'leather',
             col=(1, 1, 1), weights=uw, ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.5)
        _gear_ring(hb, s * 24.4, 108.4, -0.9, 6.6, 6.45, (0.44, 0.36), 'Brass', 'brass',
                   {'upperarm_' + side: 0.75, 'forearm_' + side: 0.25}, segs=14, tube_segs=6, uv_v=0.2)
        ew = {'upperarm_' + side: 0.35, 'forearm_' + side: 0.65}
        ellipsoid(hb, (s * 26.0, 100.6, -0.65), 5.3, 4.1, 5.3, 'LeatherBodyAccent', 'dark_leather', col=(0.92, 0.92, 0.92),
                  weights=ew, segs=16, rings=6)
        _gear_ring(hb, s * 26.1, 100.6, -0.8, 5.36, 5.24, (0.42, 0.34), 'Brass', 'brass', ew, segs=14, tube_segs=6, uv_v=0.2)
        vw = [{'upperarm_' + side: 0.35, 'forearm_' + side: 0.65}, {'forearm_' + side: 1.0}, {'forearm_' + side: 1.0},
              {'forearm_' + side: 0.7, 'hand_' + side: 0.3}]
        vpts = [(s * 26.1, 99.4, -0.75), (s * 26.9, 92.4, 0.05), (s * 27.5, 85.4, 0.75), (s * 28.1, 78.4, 1.38)]
        tube(hb, vpts, [(5.9, 5.8), (5.75, 5.65), (5.5, 5.4), (4.92, 4.84)], 14, 'LeatherBody', 'leather', col=(1, 1, 1),
             weights=vw, ref=(1, 0, 0), cap_start=False, cap_end=False, uv_v=0.45)
        _gear_ring(hb, s * 28.0, 79.4, 1.35, 4.84, 4.74, (0.42, 0.36), 'Brass', 'brass',
                   {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, segs=14, tube_segs=6, uv_v=0.2)


# ---------------------------------------------------------------------
#  Plate helm (metal family, head slot)
# ---------------------------------------------------------------------
def build_gear_helm(hb):
    """Open-faced plate helm: dome, rolled brow rim with gold band, raised visor ridge,
    brow gem in a bezel, nasal bar, crest fin, cheek plates and side bosses."""
    ellipsoid(hb, (0, 158.4, -0.6), 11.3, 7.1, 10.8, 'HelmMetal', 'plate', col=(1, 1, 1), weights={'head': 1.0},
              segs=26, rings=10)
    rim_rings = [
        {'y': 153.8, 'cz': -0.4, 'rx': 10.9, 'rz': 11.1, 'rz_b': 10.6, 'shade': 0.88, 'w': {'head': 1.0}},
        {'y': 154.4, 'cz': -0.4, 'rx': 11.55, 'rz': 11.7, 'rz_b': 11.05, 'shade': 1.0, 'w': {'head': 1.0}},
        {'y': 155.9, 'cz': -0.4, 'rx': 11.55, 'rz': 11.55, 'rz_b': 11.0, 'shade': 1.0, 'w': {'head': 1.0}},
        {'y': 156.4, 'cz': -0.4, 'rx': 11.0, 'rz': 11.0, 'rz_b': 10.7, 'shade': 0.94, 'w': {'head': 1.0}},
    ]
    loft(hb, rim_rings, 26, 'HelmMetal', 'plate', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.3)
    # gold brow band
    _gear_ring(hb, 0.0, 155.1, -0.4, 11.72, 11.82, (0.62, 0.52), 'ArmorTrim', 'gold', {'head': 1.0}, segs=26,
               tube_segs=7, rz_b=11.15, uv_v=0.25)
    _gear_ring(hb, 0.0, 153.9, -0.4, 10.95, 11.12, (0.72, 0.55), 'ArmorTrim', 'gold', {'head': 1.0}, segs=26,
               tube_segs=7, rz_b=10.62, uv_v=0.25)
    for k in range(10):
        a = TAU * k / 10 + 0.32
        _gear_stud(hb, (11.72 * math.cos(a), 155.1, -0.4 + (11.82 if math.sin(a) >= 0 else 11.15) * math.sin(a)),
                   0.4, 'ArmorTrim', 'gold', {'head': 1.0}, ry=0.4, rz=0.34)

    # raised visor ridge across the brow and nose guard
    visor = [
        {'y': 155.6, 'cz': -0.2, 'rx': 11.4, 'rz': 10.2, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': 158.2, 'cz': -0.3, 'rx': 11.35, 'rz': 9.6, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': 160.4, 'cz': -0.3, 'rx': 10.5, 'rz': 8.8, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    partial_loft(hb, visor, 8, math.radians(62), math.radians(118), 'HelmMetal', 'plate', col=(0.96, 0.96, 0.96),
                 uv_u=0.4, uv_v=0.5)
    for ang in (62.6, 117.4):
        pts = [_loft_surf(visor, yy, ang, 0.04) for yy in (155.8, 158.2, 160.2)]
        tube(hb, pts, [0.36, 0.42, 0.3], 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    # brow gem in a bezel
    gp = _loft_surf(visor, 158.0, 90.0, 0.3)
    ellipsoid(hb, gp, 1.75, 1.75, 0.8, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0}, segs=14, rings=4)
    ellipsoid(hb, (gp[0], gp[1], gp[2] + 0.48), 0.95, 0.95, 0.62, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95), weights={'head': 1.0},
              segs=12, rings=4)
    # nasal bar from the brow gem down toward the nose
    nasal = [(0.0, 157.4, 10.6), (0.0, 155.6, 11.0), (0.0, 152.8, 10.9), (0.0, 150.6, 10.4)]
    tube(hb, nasal, [0.72, 0.78, 0.72, 0.56], 8, 'HelmMetal', 'plate', col=(0.95, 0.95, 0.95), weights={'head': 1.0},
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    tube(hb, [(0.0, 157.2, 10.95), (0.0, 155.4, 11.3), (0.0, 152.6, 11.2)], [0.3, 0.36, 0.28], 6, 'ArmorTrim', 'gold',
         col=(1, 1, 1), weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)

    # crest fin from the forehead over the crown to the back
    crest_pts = [(0, 164.2, 6.8), (0, 165.9, 3.2), (0, 166.8, -0.4), (0, 166.6, -4.6), (0, 164.6, -8.6), (0, 161.4, -11.0), (0, 157.0, -11.8)]
    tube(hb, crest_pts, [(0.7, 1.5), (0.82, 1.9), (0.9, 2.15), (0.9, 2.1), (0.82, 1.75), (0.7, 1.4), (0.55, 1.1)], 9,
         'HelmMetal', 'plate', col=(0.90, 0.90, 0.90), weights={'head': 1.0}, ref=(1, 0, 0),
         cap_start='round', cap_end='round', uv_v=0.7)
    crest_trim = [(0, 164.6, 7.4), (0, 166.3, 3.6), (0, 167.3, -0.4), (0, 167.1, -4.8), (0, 165.0, -9.0), (0, 161.7, -11.4)]
    tube(hb, crest_trim, [0.42, 0.5, 0.54, 0.52, 0.44, 0.34], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0},
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)
    for yy, zz in ((166.0, 1.6), (165.2, -5.0)):
        _gear_stud(hb, (0, yy + 1.7, zz), 0.42, 'ArmorTrim', 'gold', {'head': 1.0}, ry=0.42, rz=0.36)

    # cheek plates hanging from the rim down the jaw line, edged in gold
    for s_ in (-1, 1):
        ch = [
            {'y': 153.4, 'cx': s_ * 10.7, 'cz': -0.2, 'rx': 2.6, 'rz': 8.7, 'rz_b': 8.2, 'w': {'head': 1.0}, 'shade': 1.0},
            {'y': 149.2, 'cx': s_ * 10.2, 'cz': 0.0, 'rx': 2.45, 'rz': 8.2, 'rz_b': 7.6, 'w': {'head': 1.0}, 'shade': 0.97},
            {'y': 144.8, 'cx': s_ * 9.4, 'cz': 0.2, 'rx': 2.05, 'rz': 7.3, 'rz_b': 6.8, 'w': {'head': 1.0}, 'shade': 0.92},
            {'y': 142.2, 'cx': s_ * 8.9, 'cz': 0.2, 'rx': 1.2, 'rz': 6.4, 'rz_b': 6.1, 'w': {'head': 0.85, 'neck': 0.15}, 'shade': 0.88},
        ]
        if s_ > 0:
            p0, p1 = math.radians(-58), math.radians(128)
        else:
            p0, p1 = math.radians(52), math.radians(238)
        partial_loft(hb, ch, 10, p0, p1, 'HelmMetal', 'plate', col=(0.97, 0.97, 0.97), uv_u=0.6, uv_v=0.6)
        # gold front edge along the cheek plate's leading rim (ang ~ 90 for right, 90 for left front)
        for edge in ((52.0, 128.0) if s_ < 0 else (-58.0, 128.0), (232.0, 238.0) if s_ < 0 else (-58.0, -52.0)):
            pass
        # lower rim trim and front edge trim
        low = [_loft_surf(ch, 142.5, ang, 0.05) for ang in (60.0, 76.0, 90.0, 104.0, 120.0)]
        tube(hb, low, [0.28, 0.34, 0.38, 0.34, 0.28], 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 0.9, 'neck': 0.1},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
        front = [_loft_surf(ch, yy, 90.0, 0.06) for yy in (153.2, 149.2, 144.8, 142.4)]
        tube(hb, front, [0.36, 0.38, 0.34, 0.26], 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
        for yy in (150.4, 146.4):
            _gear_stud(hb, _loft_surf(ch, yy, 78.0, 0.12), 0.34, 'ArmorTrim', 'gold', {'head': 1.0}, ry=0.34, rz=0.3)

    # side bosses over the ears with hinge studs
    for s_ in (-1, 1):
        ellipsoid(hb, (s_ * 11.2, 152.4, -1.2), 1.7, 2.6, 2.6, 'HelmMetal', 'plate', col=(0.9, 0.9, 0.9),
                  weights={'head': 1.0}, segs=14, rings=5)
        ellipsoid(hb, (s_ * 12.0, 152.4, -1.2), 0.62, 0.72, 0.72, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95),
                  weights={'head': 1.0}, segs=10, rings=3)
        _gear_stud(hb, (s_ * 10.95, 148.8, -5.2), 0.44, 'ArmorTrim', 'gold', {'head': 1.0}, ry=0.44, rz=0.4)


# ---------------------------------------------------------------------
#  Leather coif (leather family, head slot)
# ---------------------------------------------------------------------
def build_gear_helm_coif(hb):
    """Leather skullcap coif: fitted hide cap, rolled brow band, ear flaps,
    neck guard with stitches and a gold brow band."""
    ellipsoid(hb, (0, 158.8, -0.5), 10.3, 6.6, 10.0, 'CoifLeather', 'leather', col=(1, 1, 1), weights={'head': 1.0},
              segs=24, rings=9)
    # stitched crown seam
    seam = [(0, 164.6, 8.2), (0, 165.4, 4.0), (0, 165.5, -0.6), (0, 164.3, -5.4), (0, 161.4, -8.8)]
    tube(hb, seam, [0.32, 0.4, 0.42, 0.38, 0.3], 6, 'CoifLeatherAccent', 'dark_leather', col=(0.9, 0.9, 0.9), weights={'head': 1.0},
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
    # rolled brow band
    band = [
        {'y': 153.4, 'cz': -0.4, 'rx': 10.6, 'rz': 10.9, 'rz_b': 10.4, 'w': {'head': 1.0}, 'shade': 0.9},
        {'y': 154.6, 'cz': -0.4, 'rx': 10.75, 'rz': 11.1, 'rz_b': 10.55, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': 156.0, 'cz': -0.4, 'rx': 10.45, 'rz': 10.8, 'rz_b': 10.35, 'w': {'head': 1.0}, 'shade': 0.96},
    ]
    loft(hb, band, 24, 'CoifLeather', 'leather', col=(0.95, 0.95, 0.95), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.3)
    _gear_ring(hb, 0.0, 154.6, -0.4, 10.82, 11.15, (0.58, 0.5), 'ArmorTrim', 'gold', {'head': 1.0}, segs=24, tube_segs=7,
               rz_b=10.58, uv_v=0.25)
    for k in range(8):
        a = TAU * k / 8 + 0.36
        _gear_stud(hb, (10.7 * math.cos(a), 155.0, -0.4 + (11.0 if math.sin(a) >= 0 else 10.5) * math.sin(a)), 0.32, 'CoifLeatherAccent',
                   'dark_leather', {'head': 1.0}, ry=0.32, rz=0.26)

    # ear flaps with brass rivets
    for s_ in (-1, 1):
        ellipsoid(hb, (s_ * 10.5, 150.2, 0.2), 1.5, 3.4, 3.0, 'CoifLeather', 'leather', col=(0.94, 0.94, 0.94),
                  weights={'head': 1.0}, segs=12, rings=5)
        _gear_stud(hb, (s_ * 11.4, 150.2, 0.2), 0.55, 'Brass', 'brass', {'head': 1.0}, ry=0.6, rz=0.55)
        _gear_stud(hb, (s_ * 10.2, 146.4, 1.6), 0.4, 'Brass', 'brass', {'head': 1.0}, ry=0.4, rz=0.4)

    # neck guard drape at the back and sides
    guard = [
        {'y': 135.6, 'cz': -0.2, 'rx': 11.2, 'rz': 9.2, 'rz_b': 9.0, 'w': {'head': 0.4, 'neck': 0.3, 'chest': 0.3}, 'shade': 0.88},
        {'y': 139.6, 'cz': -0.4, 'rx': 11.5, 'rz': 10.1, 'rz_b': 9.9, 'w': {'head': 0.75, 'neck': 0.25}, 'shade': 0.95},
        {'y': 143.8, 'cz': -0.4, 'rx': 11.2, 'rz': 10.7, 'rz_b': 10.5, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': 149.0, 'cz': -0.4, 'rx': 10.7, 'rz': 11.0, 'rz_b': 10.5, 'w': {'head': 1.0}, 'shade': 1.0},
    ]
    partial_loft(hb, guard, 12, math.radians(172), math.radians(368), 'CoifLeather', 'leather', col=(0.95, 0.95, 0.95),
                 uv_u=0.8, uv_v=0.7)
    hem = _arc_pts(11.2, 9.15, -0.2, 135.9, 174, 366, 12, off=0.06, rz_b=8.95)
    tube(hb, hem, [0.42] * 12, 6, 'CoifLeatherAccent', 'dark_leather', col=(0.86, 0.86, 0.86), weights={'head': 0.35, 'neck': 0.3, 'chest': 0.35},
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    # stitches down the back of the neck guard
    for ang in (205.0, 270.0, 335.0):
        pts = [_loft_surf(guard, yy, ang, 0.05) for yy in (136.2, 140.0, 144.4, 148.8)]
        tube(hb, pts, [0.26, 0.3, 0.3, 0.24], 6, 'CoifLeatherAccent', 'dark_leather', col=(0.84, 0.84, 0.84),
             weights=[{'head': 0.35, 'neck': 0.3, 'chest': 0.35}, {'head': 0.75, 'neck': 0.25}, {'head': 1.0}, {'head': 1.0}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.7)


def build_gear_hood(hb):
    """Soft cloth hood/cowl (head slot for mage gear) with a rolled hem framing the face,
    gem brooch on the circlet, crown folds, cowl pleats and hem chain."""
    ellipsoid(hb, (0, 158.0, -0.8), 11.4, 8.2, 10.8, 'HelmCloth', 'weave', col=(1, 1, 1), weights={'head': 1.0},
              segs=26, rings=10)
    # cowl drape down the back of the neck
    ellipsoid(hb, (0, 137.4, -6.6), 10.6, 6.8, 6.4, 'HelmCloth', 'weave', col=(0.96, 0.96, 0.96),
              weights={'head': 0.3, 'neck': 0.35, 'chest': 0.35}, segs=20, rings=6)
    for sx in (-7.4, -2.6, 2.6, 7.4):
        tube(hb, [(sx, 130.6, -7.6), (sx * 0.94, 132.2, -10.2), (sx * 0.84, 136.6, -11.4)],
             [1.5, 1.8, 1.4], 8, 'HelmCloth', 'weave', col=(0.88, 0.88, 0.88),
             weights={'chest': 0.7, 'neck': 0.3}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    # rolled hem framing the face opening (jaw -> cheek -> temple -> brow -> forehead -> mirror)
    hem = [(-4.6, 141.0, 5.6), (-5.8, 143.6, 7.0), (-7.0, 147.4, 7.1), (-8.0, 151.0, 5.95), (-8.3, 154.0, 4.95),
           (-6.6, 155.9, 7.85), (-4.2, 156.7, 9.4), (-1.8, 157.1, 10.1), (0.0, 157.2, 10.25),
           (1.8, 157.1, 10.1), (4.2, 156.7, 9.4), (6.6, 155.9, 7.85), (8.3, 154.0, 4.95), (8.0, 151.0, 5.95),
           (7.0, 147.4, 7.1), (5.8, 143.6, 7.0), (4.6, 141.0, 5.6)]
    tube(hb, hem, [(1.1, 0.95)] * len(hem), 10, 'HelmCloth', 'weave', col=(0.80, 0.80, 0.80),
         weights={'head': 0.9, 'neck': 0.1}, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.6)
    # circlet band around the crown (gold trim)
    circ = [(11.3 * math.cos(TAU * i / 24), 159.6, -0.8 + (10.55 if math.sin(TAU * i / 24) >= 0 else 9.1) * math.sin(TAU * i / 24)) for i in range(24)]
    closed_tube(hb, circ, [(0.9, 0.85)], 8, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0}, uv_v=0.25)
    # gem brooch at the brow of the circlet
    gp = (0.0, 159.7, -0.8 + 10.55)
    ellipsoid(hb, gp, 1.9, 1.95, 0.85, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0}, segs=14, rings=5)
    ellipsoid(hb, (gp[0], gp[1], gp[2] + 0.5), 1.1, 1.2, 0.65, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95), weights={'head': 1.0},
              segs=12, rings=4)
    for k in range(6):
        a = TAU * k / 6 + 0.4
        _gear_stud(hb, (10.95 * math.cos(a), 159.9, -0.8 + (10.25 if math.sin(a) >= 0 else 8.9) * math.sin(a)), 0.34, 'ArmorTrim', 'gold',
                   {'head': 1.0}, ry=0.34, rz=0.28)
    # soft cloth folds running back over the crown
    for sx in (-4.2, 0.4, 4.6):
        tube(hb, [(sx * 0.3, 163.4, 7.2), (sx * 0.5, 165.0, 4.4), (sx * 0.5, 165.2, 0.2), (sx * 0.4, 163.4, -6.0)],
             [(1.2, 0.6), (1.25, 0.62), (1.2, 0.6), (1.1, 0.55)], 8, 'HelmCloth', 'weave', col=(0.90, 0.90, 0.90),
             weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    # pleats at the cowl shoulders
    for sx in (-8.8, -3.6, 3.6, 8.8):
        tube(hb, [(sx, 132.2, -8.2), (sx * 0.96, 134.6, -10.6), (sx * 0.86, 139.6, -11.0)],
             [1.2, 1.45, 1.15], 8, 'HelmCloth', 'weave', col=(0.84, 0.84, 0.84),
             weights={'chest': 0.65, 'neck': 0.35}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    # hem chain beads at the jaw corners
    for sx in (-4.6, 4.6):
        _gear_stud(hb, (sx, 139.4, 5.6), 0.62, 'ArmorTrim', 'gold', {'head': 0.9, 'neck': 0.1}, ry=0.62, rz=0.55)


# ---------------------------------------------------------------------
#  Plate legs (metal family, legs slot)
# ---------------------------------------------------------------------
def build_gear_legs(hb):
    """Plate cuisses (thigh plates with front ridge and edge trims), articulated poleyns
    (knee plates with boss, rim, wing), thigh/knee straps with buckles and hem trim."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.2
        rings = [
            {'y': 49.5, 'cx': cx, 'cz': 1.2, 'rx': 7.0, 'rz': 6.9, 'rz_b': 6.7, 'w': {'thigh_' + side: 0.45, 'shin_' + side: 0.55}, 'shade': 0.88},
            {'y': 56.5, 'cx': cx, 'cz': 1.2, 'rx': 7.5, 'rz': 7.2, 'rz_b': 7.0, 'w': {'thigh_' + side: 0.5, 'shin_' + side: 0.5}, 'shade': 0.90},
            {'y': 66.0, 'cx': cx, 'cz': 1.0, 'rx': 8.0, 'rz': 7.6, 'rz_b': 7.4, 'w': {'thigh_' + side: 1.0}, 'shade': 0.96},
            {'y': 76.0, 'cx': cx, 'cz': 0.5, 'rx': 8.8, 'rz': 8.3, 'rz_b': 8.0, 'w': {'thigh_' + side: 1.0}, 'shade': 1.0},
            {'y': 85.0, 'cx': cx, 'cz': 0.1, 'rx': 9.4, 'rz': 8.8, 'rz_b': 8.5, 'w': {'thigh_' + side: 1.0}, 'shade': 0.96},
            {'y': 91.0, 'cx': cx, 'cz': 0.0, 'rx': 9.2, 'rz': 9.25, 'rz_b': 8.9, 'w': {'hips': 0.6, 'thigh_' + side: 0.4}, 'shade': 0.88},
        ]
        loft(hb, rings, 16, 'LegsPlate', 'plate', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.0)
        tw = {'thigh_' + side: 1.0}
        # raised front ridge (keel) down the cuisse
        ridge = [_loft_surf(rings, yy, 90.0, 0.14, ) for yy in (56.8, 66.0, 76.0, 85.0, 90.8)]
        # _loft_surf doesn't accept cx; shift by cx manually
        ridge = [(_loft_surf(rings, yy, 90.0, 0.0)[0] + cx, yy, _loft_surf(rings, yy, 90.0, 0.14)[2]) for yy in (50.2, 66.0, 76.0, 85.0, 90.8)]
        tube(hb, ridge, [0.5, 0.66, 0.74, 0.62, 0.42], 7, 'LegsPlate', 'plate', col=(0.96, 0.96, 0.96), weights=tw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
        # gold edge trims along the front and outer arcs
        for ang in (88.0, 4.0) if s > 0 else (92.0, 176.0):
            pts = [(_loft_surf(rings, yy, ang, 0.06)[0] + cx, yy, _loft_surf(rings, yy, ang, 0.06)[2]) for yy in (50.3, 66.0, 76.0, 85.0, 90.8)]
            tube(hb, pts, [0.3, 0.42, 0.46, 0.42, 0.3], 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=tw,
                 ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
        # hem trim ring at the bottom of the cuisse
        hem = [(_loft_surf(rings, 57.0, ang, 0.08)[0] + cx, 57.0, _loft_surf(rings, 57.0, ang, 0.08)[2]) for ang in range(20, 170, 10)]
        tube(hb, hem, [0.34] * len(hem), 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'thigh_' + side: 0.55, 'shin_' + side: 0.45},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
        for yy in (70.0, 80.0):
            p = _loft_surf(rings, yy, 90.0 + s * 22.0, 0.1)
            _gear_stud(hb, (p[0] + cx, yy, p[2]), 0.38, 'ArmorTrim', 'gold', tw, ry=0.38, rz=0.3)

        # articulated poleyn (knee plate) with boss, rim, wing and studs
        kw = {'thigh_' + side: 0.4, 'shin_' + side: 0.6}
        ellipsoid(hb, (cx + s * 0.3, 49.6, 6.3), 4.4, 5.6, 2.45, 'LegsPlate', 'plate', col=(1, 1, 1), weights=kw, segs=16, rings=6)
        ellipsoid(hb, (cx + s * 0.3, 49.6, 8.1), 2.75, 2.5, 1.35, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=kw, segs=14, rings=5)
        ellipsoid(hb, (cx + s * 0.3, 49.6, 8.95), 1.35, 1.25, 0.85, 'LegsPlate', 'plate', col=(0.95, 0.95, 0.95), weights=kw, segs=12, rings=4)
        _gear_ring_plane(hb, cx + s * 0.3, 49.6, 8.25, 3.35, 3.1, (0.44, 0.44), 'ArmorTrim', 'gold', kw, segs=16, tube_segs=6, uv_v=0.25)
        # outer knee wing
        wing = [(cx + s * 3.9, 50.4, 5.9), (cx + s * 5.6, 51.6, 4.6), (cx + s * 6.2, 50.6, 3.3), (cx + s * 5.6, 48.8, 2.7)]
        tube(hb, wing, [0.85, 0.72, 0.56, 0.34], 7, 'LegsPlate', 'plate', col=(0.94, 0.94, 0.94), weights=kw,
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.5)
        for k in range(4):
            a = TAU * k / 4 + 0.6
            _gear_stud(hb, (cx + s * 0.3 + 3.5 * math.cos(a), 49.6 + 2.8 * math.sin(a), 7.6), 0.42, 'ArmorTrim', 'gold', kw, ry=0.42, rz=0.34)
        # knee strap (dark leather band with buckle) around the joint
        _gear_ring(hb, cx + s * 0.2, 51.4, 1.2, 7.15, 7.15, (0.85, 0.75), 'DarkLeather', 'dark_leather', kw, segs=16, tube_segs=6, uv_v=0.3)
        ellipsoid(hb, (cx + s * 5.0, 51.4, 4.2), 1.1, 0.8, 0.7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=kw, segs=10, rings=3)
        # thigh strap band with buckle
        _gear_ring(hb, cx, 86.0, 0.2, 9.55, 8.95, (0.88, 0.72), 'DarkLeather', 'dark_leather', {'thigh_' + side: 0.8, 'hips': 0.2},
                   segs=16, tube_segs=6, rz_b=8.65, uv_v=0.3)
        ellipsoid(hb, (cx + s * 6.2, 86.0, 3.6), 1.1, 0.9, 0.75, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'thigh_' + side: 0.8, 'hips': 0.2}, segs=10, rings=3)


# ---------------------------------------------------------------------
#  Robe skirt (robe family, legs slot)
# ---------------------------------------------------------------------
def build_gear_legs_robe(hb):
    """Flowing robe skirt: full-length woven garment from waist to ankles with a
    front overlap panel, hem trim ring, pleat folds and a waist sash with gem clasp."""
    rings = [
        {'y': 38.5, 'cz': 0.2, 'rx': 19.0, 'rz': 13.6, 'rz_b': 11.4, 'w': {'shin_R': 0.45, 'shin_L': 0.45, 'hips': 0.1}, 'shade': 0.84},
        {'y': 48.0, 'cz': 0.2, 'rx': 20.4, 'rz': 13.8, 'rz_b': 11.8, 'w': {'thigh_R': 0.35, 'thigh_L': 0.35, 'shin_R': 0.15, 'shin_L': 0.15}, 'shade': 0.90},
        {'y': 62.0, 'cz': 0.2, 'rx': 21.6, 'rz': 14.0, 'rz_b': 12.0, 'w': {'thigh_R': 0.42, 'thigh_L': 0.42, 'hips': 0.16}, 'shade': 0.95},
        {'y': 76.0, 'cz': 0.2, 'rx': 22.0, 'rz': 14.2, 'rz_b': 12.2, 'w': {'thigh_R': 0.36, 'thigh_L': 0.36, 'hips': 0.28}, 'shade': 0.98},
        {'y': 86.0, 'cz': 0.2, 'rx': 22.2, 'rz': 14.4, 'rz_b': 12.4, 'w': {'hips': 0.75, 'thigh_R': 0.125, 'thigh_L': 0.125}, 'shade': 1.0},
        {'y': 93.0, 'cz': 0.2, 'rx': 21.4, 'rz': 14.0, 'rz_b': 12.2, 'w': {'hips': 1.0}, 'shade': 1.0},
        {'y': 96.6, 'cz': 0.2, 'rx': 17.0, 'rz': 12.0, 'rz_b': 10.6, 'w': {'hips': 0.75, 'spine': 0.25}, 'shade': 0.97},
        {'y': 99.4, 'cz': 0.2, 'rx': 14.1, 'rz': 10.2, 'rz_b': 9.2, 'w': {'hips': 0.6, 'spine': 0.4}, 'shade': 0.94},
    ]
    loft(hb, rings, 26, 'LegsRobe', 'weave', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=0.36, uv_v=0.42)
    # front overlap panel down the skirt
    fp = [
        {'y': 38.8, 'cz': 0.2, 'rx': 19.26, 'rz': 13.86, 'w': {'shin_R': 0.45, 'shin_L': 0.45, 'hips': 0.1}, 'shade': 1.0},
        {'y': 48.0, 'cz': 0.2, 'rx': 20.66, 'rz': 14.06, 'w': {'thigh_R': 0.35, 'thigh_L': 0.35, 'shin_R': 0.15, 'shin_L': 0.15}, 'shade': 1.0},
        {'y': 62.0, 'cz': 0.2, 'rx': 21.86, 'rz': 14.26, 'w': {'thigh_R': 0.42, 'thigh_L': 0.42, 'hips': 0.16}, 'shade': 1.0},
        {'y': 76.0, 'cz': 0.2, 'rx': 22.26, 'rz': 14.46, 'w': {'thigh_R': 0.36, 'thigh_L': 0.36, 'hips': 0.28}, 'shade': 1.0},
        {'y': 86.0, 'cz': 0.2, 'rx': 22.46, 'rz': 14.66, 'w': {'hips': 0.75, 'thigh_R': 0.125, 'thigh_L': 0.125}, 'shade': 1.0},
        {'y': 91.0, 'cz': 0.2, 'rx': 21.86, 'rz': 14.38, 'w': {'hips': 1.0}, 'shade': 1.0},
        {'y': 95.8, 'cz': 0.2, 'rx': 17.72, 'rz': 12.28, 'w': {'hips': 0.8, 'spine': 0.2}, 'shade': 0.97},
    ]
    partial_loft(hb, fp, 8, math.radians(68), math.radians(112), 'LegsRobeAccent', 'cloth', col=(0.96, 0.96, 0.96),
                 uv_u=0.3, uv_v=0.4)
    fp_w = [{'shin_R': 0.45, 'shin_L': 0.45, 'hips': 0.1}, {'thigh_R': 0.35, 'thigh_L': 0.35, 'shin_R': 0.15, 'shin_L': 0.15},
            {'thigh_R': 0.42, 'thigh_L': 0.42, 'hips': 0.16}, {'thigh_R': 0.36, 'thigh_L': 0.36, 'hips': 0.28},
            {'hips': 0.75, 'thigh_R': 0.125, 'thigh_L': 0.125}, {'hips': 1.0}, {'hips': 0.8, 'spine': 0.2}]
    for ang in (68.8, 111.2):
        pts = [_loft_surf(fp, yy, ang, 0.05) for yy in (39.0, 48.0, 62.0, 76.0, 86.0, 91.0, 95.4)]
        tube(hb, pts, [0.36, 0.46, 0.52, 0.52, 0.46, 0.42, 0.34], 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=fp_w,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    # hem trim ring at the bottom
    _gear_ring(hb, 0.0, 39.0, 0.2, 19.12, 13.72, (0.95, 0.8), 'ArmorTrim', 'gold', {'shin_R': 0.5, 'shin_L': 0.5}, segs=28,
               tube_segs=7, rz_b=11.52, uv_v=0.3)
    # hem beads
    for k in range(10):
        a = TAU * k / 10 + 0.3
        _gear_stud(hb, (19.2 * math.cos(a), 40.6, 0.2 + (13.8 if math.sin(a) >= 0 else 11.7) * math.sin(a)), 0.5, 'ArmorTrim', 'gold',
                   {'shin_R': 0.5, 'shin_L': 0.5}, ry=0.5, rz=0.42)
    # waist sash and gem clasp
    _gear_ring(hb, 0.0, 96.4, 0.2, 17.5, 12.15, (1.2, 0.98), 'LegsRobeAccent', 'cloth', {'hips': 0.8, 'spine': 0.2}, segs=26, rz_b=10.75, uv_v=0.3)
    _gear_ring(hb, 0.0, 96.4, 0.2, 17.5, 12.15, (0.68, 0.58), 'ArmorTrim', 'gold', {'hips': 0.8, 'spine': 0.2}, segs=26, rz_b=10.75, uv_v=0.25)
    ellipsoid(hb, (0, 96.4, 13.6), 2.2, 1.8, 0.85, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'hips': 0.8, 'spine': 0.2}, segs=14, rings=4)
    ellipsoid(hb, (0, 96.4, 14.2), 1.0, 1.0, 0.62, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95), weights={'hips': 0.8, 'spine': 0.2}, segs=12, rings=4)
    # pleat folds running down the skirt
    for deg in (52.0, 128.0, 205.0, 270.0, 335.0):
        pts = [_loft_surf(rings, yy, deg, 0.16) for yy in (40.2, 50.0, 64.0, 78.0, 90.0)]
        tube(hb, pts, [0.32, 0.4, 0.46, 0.48, 0.42], 6, 'LegsRobeAccent', 'cloth', col=(0.9, 0.9, 0.9),
             weights=[{'shin_R': 0.45, 'shin_L': 0.45, 'hips': 0.1}, {'thigh_R': 0.4, 'thigh_L': 0.4, 'hips': 0.2},
                      {'thigh_R': 0.44, 'thigh_L': 0.44, 'hips': 0.12}, {'hips': 0.6, 'thigh_R': 0.2, 'thigh_L': 0.2}, {'hips': 0.85, 'thigh_R': 0.075, 'thigh_L': 0.075}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)


# ---------------------------------------------------------------------
#  Leather leggings (leather family, legs slot)
# ---------------------------------------------------------------------
def build_gear_legs_leather(hb):
    """Leather leggings: fitted hide thigh panels, dark knee guards with brass rim,
    thigh and knee straps with brass buckles, and side seams."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.2
        rings = [
            {'y': 45.0, 'cx': cx, 'cz': 1.1, 'rx': 7.35, 'rz': 7.3, 'rz_b': 6.9, 'w': {'thigh_' + side: 0.45, 'shin_' + side: 0.55}, 'shade': 0.86},
            {'y': 56.5, 'cx': cx, 'cz': 1.2, 'rx': 7.5, 'rz': 7.5, 'rz_b': 7.0, 'w': {'thigh_' + side: 0.5, 'shin_' + side: 0.5}, 'shade': 0.90},
            {'y': 66.0, 'cx': cx, 'cz': 1.0, 'rx': 8.0, 'rz': 7.8, 'rz_b': 7.3, 'w': {'thigh_' + side: 1.0}, 'shade': 0.96},
            {'y': 76.0, 'cx': cx, 'cz': 0.6, 'rx': 8.9, 'rz': 8.6, 'rz_b': 7.7, 'w': {'thigh_' + side: 1.0}, 'shade': 1.0},
            {'y': 85.0, 'cx': cx, 'cz': 0.1, 'rx': 9.6, 'rz': 9.1, 'rz_b': 8.5, 'w': {'thigh_' + side: 1.0}, 'shade': 0.96},
            {'y': 91.0, 'cx': cx, 'cz': 0.0, 'rx': 9.3, 'rz': 9.2, 'rz_b': 8.8, 'w': {'hips': 0.6, 'thigh_' + side: 0.4}, 'shade': 0.88},
        ]
        loft(hb, rings, 16, 'LegsLeather', 'leather', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.8)
        tw = {'thigh_' + side: 1.0}
        # raised front panel seam
        front = [(_loft_surf(rings, yy, 90.0, 0.08)[0] + cx, yy, _loft_surf(rings, yy, 90.0, 0.08)[2]) for yy in (45.7, 66.0, 76.0, 85.0, 90.8)]
        tube(hb, front, [0.32, 0.4, 0.44, 0.38, 0.28], 6, 'LegsLeatherAccent', 'dark_leather', col=(0.9, 0.9, 0.9), weights=tw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
        # side seam and studs
        for ang in (8.0, 172.0):
            pts = [(_loft_surf(rings, yy, ang, 0.05)[0] + cx, yy, _loft_surf(rings, yy, ang, 0.05)[2]) for yy in (45.5, 66.0, 76.0, 85.0, 90.6)]
            tube(hb, pts, [0.24, 0.32, 0.36, 0.32, 0.24], 6, 'LegsLeatherAccent', 'dark_leather', col=(0.84, 0.84, 0.84), weights=tw,
                 ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
        for yy in (70.0, 81.0):
            p = _loft_surf(rings, yy, 90.0 + s * 26.0, 0.08)
            _gear_stud(hb, (p[0] + cx, yy, p[2]), 0.36, 'Brass', 'brass', tw, ry=0.36, rz=0.3)

        # dark leather knee guard with brass rim and studs
        kw = {'thigh_' + side: 0.4, 'shin_' + side: 0.6}
        ellipsoid(hb, (cx + s * 0.3, 49.6, 6.3), 4.2, 5.4, 2.4, 'LegsLeatherAccent', 'dark_leather', col=(1, 1, 1), weights=kw, segs=16, rings=6)
        ellipsoid(hb, (cx + s * 0.3, 49.6, 7.9), 2.6, 2.4, 1.3, 'LegsLeather', 'leather', col=(0.95, 0.95, 0.95), weights=kw, segs=14, rings=5)
        _gear_ring_plane(hb, cx + s * 0.3, 49.6, 7.9, 3.35, 3.15, (0.5, 0.5), 'Brass', 'brass', kw, segs=16, tube_segs=6, uv_v=0.25)
        for k in range(4):
            a = TAU * k / 4 + 0.6
            _gear_stud(hb, (cx + s * 0.3 + 3.5 * math.cos(a), 49.6 + 2.8 * math.sin(a), 7.4), 0.4, 'Brass', 'brass', kw, ry=0.4, rz=0.32)
        # knee strap with brass buckle
        _gear_ring(hb, cx + s * 0.2, 51.4, 1.2, 7.05, 7.05, (0.78, 0.7), 'LegsLeatherAccent', 'dark_leather', kw, segs=16, tube_segs=6, uv_v=0.3)
        ellipsoid(hb, (cx + s * 4.9, 51.4, 4.1), 1.05, 0.8, 0.68, 'Brass', 'brass', col=(1, 1, 1), weights=kw, segs=10, rings=3)
        # thigh strap with buckle
        _gear_ring(hb, cx, 86.0, 0.2, 9.35, 8.75, (0.82, 0.68), 'LegsLeatherAccent', 'dark_leather', {'thigh_' + side: 0.8, 'hips': 0.2},
                   segs=16, tube_segs=6, rz_b=8.45, uv_v=0.3)
        ellipsoid(hb, (cx + s * 6.1, 86.0, 3.5), 1.05, 0.86, 0.72, 'Brass', 'brass', col=(1, 1, 1), weights={'thigh_' + side: 0.8, 'hips': 0.2}, segs=10, rings=3)


# ---------------------------------------------------------------------
#  Plate gauntlets (metal family, gloves slot)
# ---------------------------------------------------------------------
def build_gear_gloves(hb):
    """Plate gauntlets: hand back plates with raised knuckle plate, flared wrist cuffs
    with gold rim, knuckle studs and cuff rivets."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 28.7
        hw = {'hand_' + side: 1.0}
        ellipsoid(hb, (cx, 71.4, 2.5), 2.95, 4.5, 2.8, 'GlovesPlate', 'plate', col=(1, 1, 1), weights=hw, segs=16, rings=6)
        ellipsoid(hb, (cx, 69.0, 4.3), 2.25, 1.35, 1.05, 'GlovesPlate', 'plate', col=(0.96, 0.96, 0.96), weights=hw, segs=14, rings=4)
        # raised back-of-hand ridge and knuckle trim
        ridge = [(cx, 75.0, 4.3), (cx, 72.2, 5.0), (cx, 69.4, 5.2)]
        tube(hb, ridge, [(0.8, 0.6), (0.95, 0.7), (0.7, 0.5)], 7, 'GlovesPlate', 'plate', col=(0.95, 0.95, 0.95), weights=hw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        knuckle = [(cx - 1.6, 68.6, 4.6), (cx, 68.1, 4.85), (cx + 1.6, 68.6, 4.6)]
        tube(hb, knuckle, [0.45, 0.52, 0.45], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=hw, ref=(0, 0, 1),
             cap_start='round', cap_end='round', uv_v=0.3)
        # flared wrist cuff (partial loft, open toward the hand)
        cuff = [
            {'y': 76.2, 'cx': s * 28.15, 'cz': 1.5, 'rx': 5.35, 'rz': 5.35, 'rz_b': 5.3, 'w': {'forearm_' + side: 0.55, 'hand_' + side: 0.45}, 'shade': 1.0},
            {'y': 77.6, 'cx': s * 28.0, 'cz': 1.5, 'rx': 5.55, 'rz': 5.55, 'rz_b': 5.5, 'w': {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, 'shade': 1.0},
            {'y': 79.4, 'cx': s * 27.85, 'cz': 1.4, 'rx': 5.35, 'rz': 5.35, 'rz_b': 5.3, 'w': {'forearm_' + side: 0.85, 'hand_' + side: 0.15}, 'shade': 0.94},
        ]
        loft(hb, cuff, 18, 'GlovesPlate', 'plate', col=(1, 1, 1), cap_bottom=True, cap_top=False, uv_u=1.0, uv_v=0.3)
        _gear_ring(hb, s * 28.0, 77.6, 1.5, 5.63, 5.63, (0.62, 0.55), 'ArmorTrim', 'gold', {'forearm_' + side: 0.7, 'hand_' + side: 0.3},
                   segs=18, tube_segs=7, uv_v=0.25)
        for k in range(8):
            a = TAU * k / 8 + 0.35
            _gear_stud(hb, (s * 28.0 + 5.55 * math.cos(a), 77.6, 1.5 + 5.5 * math.sin(a)), 0.36, 'ArmorTrim', 'gold',
                       {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, ry=0.36, rz=0.3)
        # knuckle studs
        for k in range(3):
            _gear_stud(hb, (cx + (k - 1) * 1.2, 68.5, 4.85), 0.34, 'ArmorTrim', 'gold', hw, ry=0.34, rz=0.28)
        # finger-joint plates
        for dx in (-1.4, -0.1, 1.2):
            _gear_stud(hb, (cx + dx, 70.6, 4.6), 0.55, 'GlovesPlate', 'plate', hw, col=(0.94, 0.94, 0.94), ry=0.65, rz=0.4)


# ---------------------------------------------------------------------
#  Robe gloves (robe family, gloves slot)
# ---------------------------------------------------------------------
def build_gear_gloves_robe(hb):
    """Cloth hand-wraps: woven palm wraps with a gold cuff band, knuckle cord and cuff studs."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 28.7
        hw = {'hand_' + side: 1.0}
        ellipsoid(hb, (cx, 71.4, 2.5), 2.85, 4.3, 2.7, 'GlovesRobe', 'weave', col=(1, 1, 1), weights=hw, segs=16, rings=6)
        # knuckle cord
        cord = [(cx - 1.6, 68.9, 4.5), (cx, 68.5, 4.75), (cx + 1.6, 68.9, 4.5)]
        tube(hb, cord, [0.42, 0.5, 0.42], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=hw, ref=(0, 0, 1),
             cap_start='round', cap_end='round', uv_v=0.3)
        # cuff wrap with gold rim
        cuff = [
            {'y': 76.0, 'cx': s * 28.15, 'cz': 1.5, 'rx': 5.15, 'rz': 5.15, 'rz_b': 5.1, 'w': {'forearm_' + side: 0.55, 'hand_' + side: 0.45}, 'shade': 1.0},
            {'y': 77.4, 'cx': s * 28.0, 'cz': 1.5, 'rx': 5.45, 'rz': 5.45, 'rz_b': 5.4, 'w': {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, 'shade': 1.0},
            {'y': 79.0, 'cx': s * 27.85, 'cz': 1.4, 'rx': 5.4, 'rz': 5.4, 'rz_b': 5.35, 'w': {'forearm_' + side: 0.85, 'hand_' + side: 0.15}, 'shade': 0.94},
        ]
        loft(hb, cuff, 18, 'GlovesRobeAccent', 'cloth', col=(0.96, 0.96, 0.96), cap_bottom=True, cap_top=False, uv_u=1.0, uv_v=0.3)
        _gear_ring(hb, s * 28.0, 77.4, 1.5, 5.53, 5.53, (0.58, 0.5), 'ArmorTrim', 'gold', {'forearm_' + side: 0.7, 'hand_' + side: 0.3},
                   segs=18, tube_segs=7, uv_v=0.25)
        for k in range(6):
            a = TAU * k / 6 + 0.5
            _gear_stud(hb, (s * 28.0 + 5.45 * math.cos(a), 77.4, 1.5 + 5.4 * math.sin(a)), 0.32, 'ArmorTrim', 'gold',
                       {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, ry=0.32, rz=0.26)
        # seam fold down the back of the hand
        fold = [(cx, 74.8, 4.5), (cx, 72.0, 5.1), (cx, 69.4, 5.0)]
        tube(hb, fold, [(0.7, 0.5), (0.8, 0.56), (0.6, 0.42)], 7, 'GlovesRobeAccent', 'cloth', col=(0.9, 0.9, 0.9), weights=hw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)


# ---------------------------------------------------------------------
#  Leather gloves (leather family, gloves slot)
# ---------------------------------------------------------------------
def build_gear_gloves_leather(hb):
    """Leather gloves: fitted hide hand backs with a dark leather knuckle guard,
    brass cuff band and rivets."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 28.7
        hw = {'hand_' + side: 1.0}
        ellipsoid(hb, (cx, 71.4, 2.5), 2.85, 4.3, 2.7, 'GlovesLeather', 'leather', col=(1, 1, 1), weights=hw, segs=16, rings=6)
        ellipsoid(hb, (cx, 69.0, 4.35), 2.2, 1.35, 1.0, 'GlovesLeatherAccent', 'dark_leather', col=(1, 1, 1), weights=hw, segs=14, rings=4)
        # cuff with brass rim
        cuff = [
            {'y': 76.0, 'cx': s * 28.15, 'cz': 1.5, 'rx': 5.15, 'rz': 5.15, 'rz_b': 5.1, 'w': {'forearm_' + side: 0.55, 'hand_' + side: 0.45}, 'shade': 1.0},
            {'y': 77.4, 'cx': s * 28.0, 'cz': 1.5, 'rx': 5.4, 'rz': 5.4, 'rz_b': 5.35, 'w': {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, 'shade': 1.0},
            {'y': 79.0, 'cx': s * 27.85, 'cz': 1.4, 'rx': 5.3, 'rz': 5.3, 'rz_b': 5.25, 'w': {'forearm_' + side: 0.85, 'hand_' + side: 0.15}, 'shade': 0.94},
        ]
        loft(hb, cuff, 18, 'GlovesLeatherAccent', 'dark_leather', col=(0.95, 0.95, 0.95), cap_bottom=True, cap_top=False, uv_u=1.0, uv_v=0.3)
        _gear_ring(hb, s * 28.0, 77.4, 1.5, 5.48, 5.48, (0.55, 0.48), 'Brass', 'brass', {'forearm_' + side: 0.7, 'hand_' + side: 0.3},
                   segs=18, tube_segs=7, uv_v=0.25)
        for k in range(6):
            a = TAU * k / 6 + 0.5
            _gear_stud(hb, (s * 28.0 + 5.42 * math.cos(a), 77.4, 1.5 + 5.38 * math.sin(a)), 0.32, 'Brass', 'brass',
                       {'forearm_' + side: 0.7, 'hand_' + side: 0.3}, ry=0.32, rz=0.26)
        # raised seam down the hand back and knuckle rivets
        seam = [(cx, 75.0, 4.35), (cx, 72.2, 4.9), (cx, 69.2, 4.75)]
        tube(hb, seam, [(0.6, 0.44), (0.7, 0.5), (0.52, 0.36)], 7, 'GlovesLeatherAccent', 'dark_leather', col=(0.86, 0.86, 0.86), weights=hw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        for k in range(3):
            _gear_stud(hb, (cx + (k - 1) * 1.2, 68.5, 4.9), 0.32, 'Brass', 'brass', hw, ry=0.32, rz=0.26)


# ---------------------------------------------------------------------
#  Plate boots (metal family, boots slot)
# ---------------------------------------------------------------------
def build_gear_boots(hb):
    """Plate greaves (shin shells with ridge and edge trims), knee strap with buckle,
    ankle band, sabaton toe cap with gold trim, instep ridge and heel plate."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.0
        rings = [
            {'y': 14.0, 'cx': cx, 'cz': 0.2, 'rx': 5.2, 'rz': 5.25, 'rz_b': 5.2, 'w': {'shin_' + side: 0.76, 'foot_' + side: 0.24}, 'shade': 0.90},
            {'y': 21.0, 'cx': cx, 'cz': 0.2, 'rx': 5.75, 'rz': 5.95, 'rz_b': 6.05, 'w': {'shin_' + side: 0.76, 'foot_' + side: 0.24}, 'shade': 0.95},
            {'y': 30.0, 'cx': cx, 'cz': 0.4, 'rx': 6.15, 'rz': 6.3, 'rz_b': 6.4, 'w': {'shin_' + side: 1.0}, 'shade': 1.0},
            {'y': 39.0, 'cx': cx, 'cz': 0.8, 'rx': 6.25, 'rz': 6.2, 'rz_b': 5.95, 'w': {'shin_' + side: 1.0}, 'shade': 0.98},
            {'y': 45.5, 'cx': cx, 'cz': 1.0, 'rx': 6.85, 'rz': 6.8, 'rz_b': 6.55, 'w': {'shin_' + side: 0.7, 'thigh_' + side: 0.3}, 'shade': 0.90},
            {'y': 50.4, 'cx': cx, 'cz': 1.1, 'rx': 7.2, 'rz': 7.25, 'rz_b': 7.0, 'w': {'shin_' + side: 0.55, 'thigh_' + side: 0.45}, 'shade': 0.86},
        ]
        loft(hb, rings, 16, 'BootsPlate', 'plate', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.0)
        sw = {'shin_' + side: 1.0}
        # raised shin ridge
        ridge = [(_loft_surf(rings, yy, 90.0, 0.0)[0] + cx, yy, _loft_surf(rings, yy, 90.0, 0.14)[2]) for yy in (14.6, 21.0, 30.0, 39.0, 45.0, 50.0)]
        tube(hb, ridge, [0.48, 0.6, 0.68, 0.72, 0.62, 0.42], 7, 'BootsPlate', 'plate', col=(0.96, 0.96, 0.96), weights=sw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
        # gold edge trims along the front and outer arcs
        for ang in (86.0, 4.0) if s > 0 else (94.0, 176.0):
            pts = [(_loft_surf(rings, yy, ang, 0.05)[0] + cx, yy, _loft_surf(rings, yy, ang, 0.05)[2]) for yy in (14.3, 21.0, 30.0, 39.0, 45.2, 50.1)]
            tube(hb, pts, [0.28, 0.38, 0.42, 0.42, 0.36, 0.26], 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=sw,
                 ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
        # hem trim at the bottom of the greave
        hem = [(_loft_surf(rings, 14.4, ang, 0.07)[0] + cx, 14.4, _loft_surf(rings, 14.4, ang, 0.07)[2]) for ang in range(15, 180, 12)]
        tube(hb, hem, [0.32] * len(hem), 6, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'shin_' + side: 0.72, 'foot_' + side: 0.28},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
        for yy in (24.0, 35.0):
            p = _loft_surf(rings, yy, 90.0 + s * 24.0, 0.1)
            _gear_stud(hb, (p[0] + cx, yy, p[2]), 0.36, 'ArmorTrim', 'gold', sw, ry=0.36, rz=0.28)
        # knee strap (dark leather) with buckle
        _gear_ring(hb, cx, 45.4, 0.92, 7.0, 6.95, (0.8, 0.68), 'DarkLeather', 'dark_leather', {'shin_' + side: 0.7, 'thigh_' + side: 0.3},
                   segs=20, tube_segs=6, rz_b=6.65, uv_v=0.3)
        ellipsoid(hb, (cx + s * 4.9, 45.4, 5.7), 1.15, 0.85, 0.72, 'ArmorTrim', 'gold', col=(1, 1, 1),
                  weights={'shin_' + side: 0.7, 'thigh_' + side: 0.3}, segs=14, rings=4)
        # ankle band trim
        _gear_ring(hb, cx, 19.4, 0.2, 5.55, 5.45, (0.72, 0.6), 'ArmorTrim', 'gold', {'shin_' + side: 0.76, 'foot_' + side: 0.24},
                   segs=18, tube_segs=7, uv_v=0.25)
        for k in range(6):
            a = TAU * k / 6 + 0.45
            _gear_stud(hb, (cx + 5.55 * math.cos(a), 19.4, 0.2 + 5.45 * math.sin(a)), 0.36, 'ArmorTrim', 'gold',
                       {'shin_' + side: 0.76, 'foot_' + side: 0.24}, ry=0.36, rz=0.3)

        # full foot shell over the ankle and sole so no base boot shows through
        foot_rings = [
            {'y': 0.4, 'cx': cx, 'cz': 2.7, 'rx': 4.0, 'rz': 8.2, 'rz_b': 4.2, 'shade': 0.84},
            {'y': 2.6, 'cx': cx, 'cz': 2.9, 'rx': 4.45, 'rz': 8.5, 'rz_b': 4.6, 'shade': 0.92},
            {'y': 5.6, 'cx': cx, 'cz': 2.6, 'rx': 4.75, 'rz': 8.9, 'rz_b': 5.7, 'shade': 0.97},
            {'y': 8.6, 'cx': cx, 'cz': 0.85, 'rx': 4.65, 'rz': 4.95, 'rz_b': 4.55, 'shade': 1.0},
            {'y': 11.8, 'cx': cx, 'cz': 0.52, 'rx': 4.72, 'rz': 5.2, 'rz_b': 4.6, 'shade': 0.96},
            {'y': 13.9, 'cx': cx, 'cz': 0.42, 'rx': 4.9, 'rz': 5.25, 'rz_b': 4.95, 'shade': 0.90},
        ]
        fw = {'foot_' + side: 1.0}
        foot_w = [{'foot_' + side: 1.0}, {'foot_' + side: 1.0}, {'foot_' + side: 0.6, 'shin_' + side: 0.4},
                  {'foot_' + side: 0.46, 'shin_' + side: 0.54}, {'foot_' + side: 0.34, 'shin_' + side: 0.66},
                  {'foot_' + side: 0.24, 'shin_' + side: 0.76}]
        loft(hb, foot_rings, 16, 'BootsPlate', 'plate', col=(1, 1, 1), weights=foot_w,
             cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=0.8)
        # sabaton: toe cap over the instep, heel plate and instep ridge
        ellipsoid(hb, (cx, 4.9, 9.1), 3.6, 2.5, 2.25, 'BootsPlate', 'plate', col=(1, 1, 1), weights=fw, segs=20, rings=8)
        ellipsoid(hb, (cx, 4.4, 10.9), 2.2, 1.5, 0.85, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=fw, segs=12, rings=4)
        toe_trim = [(cx - 2.9, 3.2, 8.9), (cx - 1.5, 2.2, 10.6), (cx, 2.0, 11.5), (cx + 1.5, 2.2, 10.6), (cx + 2.9, 3.2, 8.9)]
        tube(hb, toe_trim, [0.36, 0.46, 0.52, 0.46, 0.36], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=fw,
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.35)
        # instep ridge from the ankle down to the toe cap
        instep = [(cx, 13.6, 5.7), (cx, 10.6, 7.4), (cx, 7.4, 9.2), (cx, 5.0, 10.6)]
        tube(hb, instep, [(0.62, 0.9), (0.7, 1.05), (0.64, 0.95), (0.46, 0.7)], 7, 'BootsPlate', 'plate', col=(0.96, 0.96, 0.96), weights=fw,
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        # heel plate
        ellipsoid(hb, (cx, 7.4, -2.4), 3.4, 2.7, 1.5, 'BootsPlate', 'plate', col=(0.92, 0.92, 0.92), weights=fw, segs=14, rings=5)
        heel_trim = [(cx - 2.3, 5.2, -2.4), (cx, 4.8, -3.4), (cx + 2.3, 5.2, -2.4)]
        tube(hb, heel_trim, [0.38, 0.5, 0.38], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=fw, ref=(0, 0, 1),
             cap_start='round', cap_end='round', uv_v=0.35)
        # toe-cap rivets
        for k in range(3):
            a = TAU * k / 3 + 0.8
            _gear_stud(hb, (cx + 2.3 * math.cos(a), 4.6, 10.1 + 0.75 * math.sin(a)), 0.32, 'ArmorTrim', 'gold', fw, ry=0.32, rz=0.27)


# ---------------------------------------------------------------------
#  Robe slippers / cloth boots (robe family, boots slot)
# ---------------------------------------------------------------------
def build_gear_boots_robe(hb):
    """Woven ankle wraps and cloth slippers with gold ankle bands, cuff wraps and toe trim."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.0
        rings = [
            {'y': 14.0, 'cx': cx, 'cz': 0.2, 'rx': 5.2, 'rz': 5.25, 'rz_b': 5.2, 'w': {'shin_' + side: 0.76, 'foot_' + side: 0.24}, 'shade': 0.90},
            {'y': 21.0, 'cx': cx, 'cz': 0.2, 'rx': 5.75, 'rz': 5.95, 'rz_b': 6.05, 'w': {'shin_' + side: 0.76, 'foot_' + side: 0.24}, 'shade': 0.96},
            {'y': 29.0, 'cx': cx, 'cz': 0.4, 'rx': 6.15, 'rz': 6.3, 'rz_b': 6.4, 'w': {'shin_' + side: 1.0}, 'shade': 1.0},
            {'y': 37.0, 'cx': cx, 'cz': 0.7, 'rx': 6.25, 'rz': 6.15, 'rz_b': 5.95, 'w': {'shin_' + side: 1.0}, 'shade': 0.96},
            {'y': 44.0, 'cx': cx, 'cz': 0.9, 'rx': 6.5, 'rz': 6.45, 'rz_b': 6.2, 'w': {'shin_' + side: 0.75, 'thigh_' + side: 0.25}, 'shade': 0.94},
            {'y': 48.6, 'cx': cx, 'cz': 1.05, 'rx': 6.75, 'rz': 6.85, 'rz_b': 6.35, 'w': {'shin_' + side: 0.65, 'thigh_' + side: 0.35}, 'shade': 0.90},
            {'y': 50.8, 'cx': cx, 'cz': 1.1, 'rx': 6.9, 'rz': 6.95, 'rz_b': 6.4, 'w': {'shin_' + side: 0.55, 'thigh_' + side: 0.45}, 'shade': 0.86},
        ]
        loft(hb, rings, 20, 'BootsRobe', 'weave', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=0.45, uv_v=0.45)
        sw = {'shin_' + side: 1.0}
        # knee-high rolled cuff at the top with gold rim
        cuff = [
            {'y': 46.6, 'cx': cx, 'cz': 0.95, 'rx': 6.9, 'rz': 7.0, 'rz_b': 6.5, 'w': {'shin_' + side: 0.7, 'thigh_' + side: 0.3}, 'shade': 0.94},
            {'y': 50.4, 'cx': cx, 'cz': 1.1, 'rx': 7.25, 'rz': 7.1, 'rz_b': 6.6, 'w': {'shin_' + side: 0.55, 'thigh_' + side: 0.45}, 'shade': 1.0},
        ]
        loft(hb, cuff, 20, 'BootsRobeAccent', 'cloth', col=(0.96, 0.96, 0.96), cap_bottom=False, cap_top=True, uv_u=1.0, uv_v=0.2)
        _gear_ring(hb, cx, 50.4, 1.1, 7.36, 7.21, (0.62, 0.52), 'ArmorTrim', 'gold', {'shin_' + side: 0.55, 'thigh_' + side: 0.45},
                   segs=20, tube_segs=7, rz_b=6.7, uv_v=0.25)
        # gold ankle band with beads
        _gear_ring(hb, cx, 19.6, 0.2, 5.35, 5.3, (0.68, 0.56), 'ArmorTrim', 'gold', {'shin_' + side: 0.76, 'foot_' + side: 0.24},
                   segs=18, tube_segs=7, uv_v=0.25)
        for k in range(6):
            a = TAU * k / 6 + 0.45
            _gear_stud(hb, (cx + 5.4 * math.cos(a), 19.6, 0.2 + 5.3 * math.sin(a)), 0.34, 'ArmorTrim', 'gold',
                       {'shin_' + side: 0.76, 'foot_' + side: 0.24}, ry=0.34, rz=0.28)
        # pleat fold down the front of the shin wrap
        fold = [(cx, 49.8, 7.8), (cx, 45.0, 7.35), (cx, 37.4, 6.5), (cx, 30.0, 5.9), (cx, 21.6, 5.2), (cx, 15.0, 4.85)]
        tube(hb, fold, [0.38, 0.48, 0.5, 0.48, 0.42, 0.32], 6, 'BootsRobeAccent', 'cloth', col=(0.9, 0.9, 0.9),
             weights=[{'shin_' + side: 0.6, 'thigh_' + side: 0.4}, {'shin_' + side: 0.85, 'thigh_' + side: 0.15}, {'shin_' + side: 1.0}, {'shin_' + side: 1.0},
                      {'shin_' + side: 0.76, 'foot_' + side: 0.24}, {'shin_' + side: 0.74, 'foot_' + side: 0.26}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.8)
        # full foot shell over the ankle and sole so no base boot shows through
        foot_rings = [
            {'y': 0.4, 'cx': cx, 'cz': 2.7, 'rx': 4.0, 'rz': 8.2, 'rz_b': 4.2, 'shade': 0.84},
            {'y': 2.6, 'cx': cx, 'cz': 2.9, 'rx': 4.45, 'rz': 8.5, 'rz_b': 4.6, 'shade': 0.92},
            {'y': 5.6, 'cx': cx, 'cz': 2.6, 'rx': 4.75, 'rz': 8.9, 'rz_b': 5.7, 'shade': 0.97},
            {'y': 8.6, 'cx': cx, 'cz': 0.85, 'rx': 4.65, 'rz': 4.95, 'rz_b': 4.55, 'shade': 1.0},
            {'y': 11.8, 'cx': cx, 'cz': 0.52, 'rx': 4.72, 'rz': 5.2, 'rz_b': 4.6, 'shade': 0.96},
            {'y': 13.9, 'cx': cx, 'cz': 0.42, 'rx': 4.9, 'rz': 5.25, 'rz_b': 4.95, 'shade': 0.90},
        ]
        fw = {'foot_' + side: 1.0}
        foot_w = [{'foot_' + side: 1.0}, {'foot_' + side: 1.0}, {'foot_' + side: 0.6, 'shin_' + side: 0.4},
                  {'foot_' + side: 0.46, 'shin_' + side: 0.54}, {'foot_' + side: 0.34, 'shin_' + side: 0.66},
                  {'foot_' + side: 0.24, 'shin_' + side: 0.76}]
        loft(hb, foot_rings, 16, 'BootsRobe', 'weave', col=(1, 1, 1), weights=foot_w,
             cap_bottom=True, cap_top=True, uv_u=0.5, uv_v=0.4)
        # cloth slipper toe cap with gold trim
        ellipsoid(hb, (cx, 4.9, 9.1), 3.6, 2.5, 2.25, 'BootsRobeAccent', 'cloth', col=(1, 1, 1), weights=fw, segs=20, rings=8)
        ellipsoid(hb, (cx, 4.5, 10.7), 2.1, 1.4, 0.8, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=fw, segs=12, rings=4)
        toe_trim = [(cx - 2.8, 3.2, 8.9), (cx - 1.5, 2.3, 10.5), (cx, 2.1, 11.4), (cx + 1.5, 2.3, 10.5), (cx + 2.8, 3.2, 8.9)]
        tube(hb, toe_trim, [0.34, 0.44, 0.5, 0.44, 0.34], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights=fw,
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.35)


# ---------------------------------------------------------------------
#  Leather boots (leather family, boots slot)
# ---------------------------------------------------------------------
def build_gear_boots_leather(hb):
    """Leather greaves and boots: hide shin wraps with dark seams, brass cuff trim,
    ankle band, toe cap and heel plate."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.0
        rings = [
            {'y': 14.0, 'cx': cx, 'cz': 0.2, 'rx': 5.2, 'rz': 5.25, 'rz_b': 5.2, 'w': {'shin_' + side: 0.76, 'foot_' + side: 0.24}, 'shade': 0.90},
            {'y': 21.0, 'cx': cx, 'cz': 0.2, 'rx': 5.75, 'rz': 5.95, 'rz_b': 6.05, 'w': {'shin_' + side: 0.76, 'foot_' + side: 0.24}, 'shade': 0.96},
            {'y': 30.0, 'cx': cx, 'cz': 0.4, 'rx': 6.15, 'rz': 6.3, 'rz_b': 6.4, 'w': {'shin_' + side: 1.0}, 'shade': 1.0},
            {'y': 39.0, 'cx': cx, 'cz': 0.8, 'rx': 6.25, 'rz': 6.2, 'rz_b': 5.95, 'w': {'shin_' + side: 1.0}, 'shade': 0.96},
            {'y': 44.6, 'cx': cx, 'cz': 1.0, 'rx': 6.5, 'rz': 6.4, 'rz_b': 6.2, 'w': {'shin_' + side: 0.75, 'thigh_' + side: 0.25}, 'shade': 0.94},
            {'y': 48.6, 'cx': cx, 'cz': 1.05, 'rx': 6.75, 'rz': 6.85, 'rz_b': 6.35, 'w': {'shin_' + side: 0.65, 'thigh_' + side: 0.35}, 'shade': 0.90},
            {'y': 50.8, 'cx': cx, 'cz': 1.1, 'rx': 6.9, 'rz': 6.95, 'rz_b': 6.4, 'w': {'shin_' + side: 0.55, 'thigh_' + side: 0.45}, 'shade': 0.86},
        ]
        loft(hb, rings, 20, 'BootsLeather', 'leather', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.65)
        sw = {'shin_' + side: 1.0}
        # knee-high rolled cuff with brass trim
        cuff = [
            {'y': 46.6, 'cx': cx, 'cz': 0.95, 'rx': 6.9, 'rz': 7.0, 'rz_b': 6.5, 'w': {'shin_' + side: 0.7, 'thigh_' + side: 0.3}, 'shade': 0.94},
            {'y': 50.4, 'cx': cx, 'cz': 1.1, 'rx': 7.25, 'rz': 7.1, 'rz_b': 6.6, 'w': {'shin_' + side: 0.55, 'thigh_' + side: 0.45}, 'shade': 1.0},
        ]
        loft(hb, cuff, 20, 'BootsLeatherAccent', 'dark_leather', col=(0.95, 0.95, 0.95), cap_bottom=False, cap_top=True, uv_u=1.0, uv_v=0.2)
        _gear_ring(hb, cx, 50.4, 1.1, 7.36, 7.21, (0.6, 0.5), 'Brass', 'brass', {'shin_' + side: 0.55, 'thigh_' + side: 0.45},
                   segs=20, tube_segs=7, rz_b=6.7, uv_v=0.25)
        # brass ankle band
        _gear_ring(hb, cx, 19.6, 0.2, 5.35, 5.3, (0.65, 0.54), 'Brass', 'brass', {'shin_' + side: 0.76, 'foot_' + side: 0.24},
                   segs=18, tube_segs=7, uv_v=0.25)
        for k in range(6):
            a = TAU * k / 6 + 0.45
            _gear_stud(hb, (cx + 5.38 * math.cos(a), 19.6, 0.2 + 5.33 * math.sin(a)), 0.33, 'Brass', 'brass',
                       {'shin_' + side: 0.76, 'foot_' + side: 0.24}, ry=0.33, rz=0.27)
        # dark seam down the front of the shin
        seam = [(_loft_surf(rings, yy, 90.0, 0.06)[0] + cx, yy, _loft_surf(rings, yy, 90.0, 0.06)[2]) for yy in (14.8, 21.0, 30.0, 39.0, 44.6, 49.8)]
        tube(hb, seam, [0.3, 0.36, 0.4, 0.38, 0.36, 0.26], 6, 'BootsLeatherAccent', 'dark_leather', col=(0.88, 0.88, 0.88),
             weights=[{'shin_' + side: 0.74, 'foot_' + side: 0.26}, {'shin_' + side: 0.76, 'foot_' + side: 0.24}, {'shin_' + side: 1.0},
                      {'shin_' + side: 1.0}, {'shin_' + side: 0.75, 'thigh_' + side: 0.25}, {'shin_' + side: 0.55, 'thigh_' + side: 0.45}],
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.6)
        for yy in (24.0, 34.0):
            p = _loft_surf(rings, yy, 90.0 + s * 25.0, 0.08)
            _gear_stud(hb, (p[0] + cx, yy, p[2]), 0.34, 'Brass', 'brass', sw, ry=0.34, rz=0.27)
        # full foot shell over the ankle and sole so no base boot shows through
        foot_rings = [
            {'y': 0.4, 'cx': cx, 'cz': 2.7, 'rx': 4.0, 'rz': 8.2, 'rz_b': 4.2, 'shade': 0.84},
            {'y': 2.6, 'cx': cx, 'cz': 2.9, 'rx': 4.45, 'rz': 8.5, 'rz_b': 4.6, 'shade': 0.92},
            {'y': 5.6, 'cx': cx, 'cz': 2.6, 'rx': 4.75, 'rz': 8.9, 'rz_b': 5.7, 'shade': 0.97},
            {'y': 8.6, 'cx': cx, 'cz': 0.85, 'rx': 4.65, 'rz': 4.95, 'rz_b': 4.55, 'shade': 1.0},
            {'y': 11.8, 'cx': cx, 'cz': 0.52, 'rx': 4.72, 'rz': 5.2, 'rz_b': 4.6, 'shade': 0.96},
            {'y': 13.9, 'cx': cx, 'cz': 0.42, 'rx': 4.9, 'rz': 5.25, 'rz_b': 4.95, 'shade': 0.90},
        ]
        fw = {'foot_' + side: 1.0}
        foot_w = [{'foot_' + side: 1.0}, {'foot_' + side: 1.0}, {'foot_' + side: 0.6, 'shin_' + side: 0.4},
                  {'foot_' + side: 0.46, 'shin_' + side: 0.54}, {'foot_' + side: 0.34, 'shin_' + side: 0.66},
                  {'foot_' + side: 0.24, 'shin_' + side: 0.76}]
        loft(hb, foot_rings, 16, 'BootsLeather', 'leather', col=(1, 1, 1), weights=foot_w,
             cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=0.6)
        # leather toe cap with brass trim, heel plate and instep seam
        ellipsoid(hb, (cx, 4.9, 9.1), 3.6, 2.5, 2.25, 'BootsLeatherAccent', 'dark_leather', col=(1, 1, 1), weights=fw, segs=20, rings=8)
        ellipsoid(hb, (cx, 4.4, 10.75), 2.1, 1.4, 0.8, 'Brass', 'brass', col=(1, 1, 1), weights=fw, segs=12, rings=4)
        toe_trim = [(cx - 2.8, 3.2, 8.9), (cx - 1.5, 2.3, 10.5), (cx, 2.1, 11.4), (cx + 1.5, 2.3, 10.5), (cx + 2.8, 3.2, 8.9)]
        tube(hb, toe_trim, [0.32, 0.42, 0.46, 0.42, 0.32], 7, 'Brass', 'brass', col=(1, 1, 1), weights=fw,
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.35)
        ellipsoid(hb, (cx, 7.4, -2.4), 3.3, 2.6, 1.45, 'BootsLeatherAccent', 'dark_leather', col=(0.92, 0.92, 0.92), weights=fw, segs=14, rings=5)
        heel_trim = [(cx - 2.2, 5.2, -2.4), (cx, 4.8, -3.4), (cx + 2.2, 5.2, -2.4)]
        tube(hb, heel_trim, [0.34, 0.46, 0.34], 7, 'Brass', 'brass', col=(1, 1, 1), weights=fw, ref=(0, 0, 1),
             cap_start='round', cap_end='round', uv_v=0.35)


# ---------------------------------------------------------------------
#  Cape (cape slot)
# ---------------------------------------------------------------------
def build_gear_cape(hb):
    """Long battle cape: draped cloth sheet hanging from the shoulders down the back,
    curved to wrap the body, with fold pleats, gold hem trim, top trim, clasp medallions
    and hem beads."""
    rows = 12
    cols = 16
    grid = []
    for ri in range(rows):
        t = ri / (rows - 1)
        y = 131.8 - 96.5 * t
        if t < 0.12:
            w = {'chest': 1.0}
        elif t < 0.22:
            w = {'chest': 0.72, 'cape': 0.28}
        elif t < 0.34:
            w = {'cape': 0.72, 'chest': 0.28}
        else:
            w = {'cape': 1.0}
        hw = 19.6 - 2.4 * t
        cz = -10.9 - 4.7 * t
        cur = 3.6 + 0.6 * t
        row = []
        for ci in range(cols + 1):
            s = (ci / cols) * 2.0 - 1.0
            x = hw * s
            # wrap toward the body at the sides, gentle pleat ripples
            z = cz + cur * (s * s) + 0.9 * t * math.sin(7.2 * math.pi * s) * (0.5 + 0.5 * math.sin(math.pi * t))
            z += 0.55 * math.sin(TAU * s * 2.0 + 1.3) * (0.25 + 0.5 * t)
            # shoulder curvature near the top
            z += 1.1 * (1.0 - smooth01(t / 0.16)) * (s * s)
            shade = 1.0 - 0.08 * t - 0.05 * abs(s) * t
            row.append((x, y, z, shade, w))
        grid.append(row)
    # vertex rows with winding so the sheet faces outward (-z)
    vrows = []
    for ri in range(rows):
        vrow = []
        for ci in range(cols + 1):
            x, y, z, shade, w = grid[ri][ci]
            c = (shade, shade, shade)
            vrow.append(hb.vert((x, y, z), 'weave', ci / cols * 1.0, ri / (rows - 1) * 1.6, c, 'CapeCloth', w))
        vrows.append(vrow)
    for ri in range(rows - 1):
        for ci in range(cols):
            a = vrows[ri][ci]
            b = vrows[ri][ci + 1]
            c = vrows[ri + 1][ci + 1]
            d = vrows[ri + 1][ci]
            hb.tri(a, b, d)
            hb.tri(b, c, d)

    # fold pleats running down the back of the cape
    for s in (-0.66, -0.33, 0.0, 0.33, 0.66):
        pts = []
        rads = []
        ws = []
        for ri in range(1, rows):
            t = ri / (rows - 1)
            y = 131.4 - 95.0 * t
            hw = 19.6 - 2.4 * t
            cz = -10.9 - 4.7 * t
            cur = 3.6 + 0.6 * t
            z = cz + cur * (s * s) + 0.9 * t * math.sin(7.2 * math.pi * s) * (0.5 + 0.5 * math.sin(math.pi * t)) \
                + 0.55 * math.sin(TAU * s * 2.0 + 1.3) * (0.25 + 0.5 * t) + 0.55
            pts.append((hw * s, y, z))
            rads.append(0.55 + 0.35 * t)
            if t < 0.12:
                ws.append({'chest': 1.0})
            elif t < 0.25:
                ws.append({'chest': 0.6, 'cape': 0.4})
            else:
                ws.append({'cape': 1.0})
        tube(hb, pts, rads, 7, 'CapeCloth', 'weave', col=(0.86, 0.86, 0.86), weights=ws, ref=(1, 0, 0),
             cap_start='round', cap_end='round', uv_v=1.4)

    # gold hem trim along the bottom edge
    hem = []
    hem_w = []
    for ci in range(cols + 1):
        s = (ci / cols) * 2.0 - 1.0
        hw = 19.6 - 2.4
        cz = -10.9 - 4.7
        cur = 3.6 + 0.6
        z = cz + cur * (s * s) + 0.9 * math.sin(7.2 * math.pi * s) + 0.55 * math.sin(TAU * s * 2.0 + 1.3) + 0.35
        hem.append((hw * s, 34.9, z))
        hem_w.append({'cape': 1.0})
    tube(hb, hem, [(0.95, 0.72)] * len(hem), 8, 'CapeTrim', 'gold', col=(1, 1, 1), weights=hem_w, ref=(0, 0, 1),
         cap_start='round', cap_end='round', uv_v=0.5)
    # hem beads
    for ci in (2, 5, 8, 11, 14):
        s = (ci / cols) * 2.0 - 1.0
        hw = 19.6 - 2.4
        cz = -10.9 - 4.7
        cur = 3.6 + 0.6
        z = cz + cur * (s * s) + 0.9 * math.sin(7.2 * math.pi * s) + 0.55 * math.sin(TAU * s * 2.0 + 1.3) + 0.8
        ellipsoid(hb, (hw * s, 35.4, z), 0.72, 0.9, 0.62, 'CapeTrim', 'gold', col=(1, 1, 1), weights={'cape': 1.0}, segs=10, rings=4)

    # gold top trim along the shoulders
    top = []
    for ci in range(cols + 1):
        s = (ci / cols) * 2.0 - 1.0
        hw = 19.6
        z = -10.9 + 3.6 * (s * s) + 1.1 * (s * s) + 0.45
        top.append((hw * s, 131.6, z))
    tube(hb, top, [(0.82, 0.6)] * len(top), 8, 'CapeTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, ref=(0, 0, 1),
         cap_start='round', cap_end='round', uv_v=0.4)
    # shoulder clasp medallions
    for sgn in (-1, 1):
        cxp = sgn * 17.0
        czp = -10.9 + 3.6 + 1.1 - 0.2
        ellipsoid(hb, (cxp, 131.0, czp), 2.5, 2.9, 0.75, 'CapeTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=16, rings=5)
        _gear_ring_plane(hb, cxp, 131.0, czp - 0.35, 2.1, 2.45, (0.44, 0.44), 'CapeTrim', 'gold', {'chest': 1.0}, segs=16, tube_segs=6,
                         uv_v=0.25, ref=(0, 0, -1))
        ellipsoid(hb, (cxp, 131.0, czp - 0.72), 1.2, 1.35, 0.55, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95), weights={'chest': 1.0},
                  segs=12, rings=4)
        for k in range(6):
            a = TAU * k / 6 + 0.4
            _gear_stud(hb, (cxp + 2.35 * math.cos(a), 131.0 + 2.7 * math.sin(a), czp - 0.45), 0.34, 'CapeTrim', 'gold',
                       {'chest': 1.0}, ry=0.34, rz=0.28)


# ---------------------------------------------------------------------
#  Pendant (neck slot)
# ---------------------------------------------------------------------
def build_gear_pendant(hb):
    """Neck pendant: chain ring with bead links, two chain drops, oval gold frame with
    rim torus, gem, drop gem and flanking scroll wings."""
    chain = []
    for i in range(28):
        a = TAU * i / 28
        chain.append((6.9 * math.cos(a), 133.4 - 1.2 * abs(math.cos(a)) * 0.3, 0.4 + 7.3 * math.sin(a)))
    closed_tube(hb, chain, [(0.55, 0.55)], 7, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, uv_v=0.3)
    # bead links along the chain
    for k in range(12):
        a = TAU * k / 12
        ellipsoid(hb, (6.95 * math.cos(a), 133.4 - 1.2 * abs(math.cos(a)) * 0.3, 0.4 + 7.35 * math.sin(a)), 0.62, 0.62, 0.62,
                  'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=10, rings=4)
    # two chain drops to the pendant bail
    for sgn in (-1, 1):
        drop = [(sgn * 3.6, 132.6, 8.5), (sgn * 1.8, 130.2, 9.9), (sgn * 0.9, 127.6, 10.9), (0, 126.0, 11.4)]
        tube(hb, drop, [0.5, 0.46, 0.42, 0.46], 7, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    # bail loop
    ellipsoid(hb, (0, 125.6, 11.5), 1.15, 1.0, 0.72, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=12, rings=4)
    _gear_ring_plane(hb, 0.0, 125.6, 11.9, 1.15, 1.0, (0.4, 0.4), 'PendantMetal', 'gold', {'chest': 1.0}, segs=12, tube_segs=6, uv_v=0.25)
    # oval gold frame with rim torus and gem
    ellipsoid(hb, (0, 121.2, 11.3), 3.1, 3.8, 1.15, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=20, rings=6)
    _gear_ring_plane(hb, 0.0, 121.2, 11.6, 2.95, 3.65, (0.62, 0.62), 'PendantMetal', 'gold', {'chest': 1.0}, segs=20, tube_segs=7, uv_v=0.25)
    ellipsoid(hb, (0, 121.2, 12.25), 1.8, 2.35, 0.95, 'PendantGem', 'gem', col=(0.95, 0.95, 0.95), weights={'chest': 1.0}, segs=18, rings=5)
    ellipsoid(hb, (0, 121.2, 13.0), 0.85, 1.1, 0.55, 'PendantGem', 'gem', col=(1.0, 1.0, 1.0), weights={'chest': 1.0}, segs=14, rings=4)
    # drop gem below
    ellipsoid(hb, (0, 116.6, 10.9), 1.0, 1.3, 0.72, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, segs=12, rings=4)
    ellipsoid(hb, (0, 116.6, 11.4), 0.55, 0.7, 0.5, 'PendantGem', 'gem', col=(0.95, 0.95, 0.95), weights={'chest': 1.0}, segs=10, rings=3)
    # scroll wings flanking the frame
    for sgn in (-1, 1):
        wing = [(sgn * 2.6, 122.0, 11.5), (sgn * 4.3, 123.6, 11.2), (sgn * 5.6, 123.2, 10.7), (sgn * 5.9, 121.6, 10.4)]
        tube(hb, wing, [0.56, 0.46, 0.38, 0.2], 7, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)
        wing2 = [(sgn * 2.6, 120.2, 11.5), (sgn * 4.0, 118.8, 11.2), (sgn * 5.0, 119.4, 10.7)]
        tube(hb, wing2, [0.5, 0.4, 0.24], 7, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)
        for k in range(3):
            a = TAU * k / 3 + 0.7
            _gear_stud(hb, (sgn * 2.9 + 2.2 * math.cos(a) * 0.4, 121.2 + 2.7 * math.sin(a) * 0.8, 11.95), 0.36, 'PendantMetal', 'gold',
                       {'chest': 1.0}, ry=0.36, rz=0.3)


def build_gear_ring(hb):
    """Gold ring with gem bezel on the left ring finger (ring slot)."""
    cx, cy, cz = -30.6, 68.4, 2.2
    pts = []
    for i in range(16):
        a = TAU * i / 16
        pts.append((cx + 1.5 * math.cos(a), cy, cz + 0.42 * math.sin(a) * 1.15 + 0.3 * math.cos(a)))
    closed_tube(hb, pts, [(0.52, 0.52)], 8, 'RingMetal', 'gold', col=(1, 1, 1), weights={'hand_L': 1.0}, uv_v=0.3)
    # accent beads around the band
    for k in range(6):
        a = TAU * k / 6 + 0.5
        ellipsoid(hb, (cx + 1.52 * math.cos(a), cy, cz + 0.44 * math.sin(a) * 1.15 + 0.32 * math.cos(a)), 0.36, 0.36, 0.36,
                  'RingMetal', 'gold', col=(0.95, 0.95, 0.95), weights={'hand_L': 1.0}, segs=8, rings=3)
    # bezel setting and gem
    ellipsoid(hb, (cx - 1.5, cy, cz + 0.2), 0.95, 0.85, 0.75, 'RingMetal', 'gold', col=(1, 1, 1), weights={'hand_L': 1.0}, segs=12, rings=4)
    _gear_ring_plane(hb, cx - 1.5, cy, cz + 0.55, 0.62, 0.55, (0.2, 0.2), 'RingMetal', 'gold', {'hand_L': 1.0}, segs=10, tube_segs=5, uv_v=0.2)
    ellipsoid(hb, (cx - 1.85, cy, cz + 0.42), 0.44, 0.42, 0.4, 'RingGem', 'gem', col=(1, 1, 1), weights={'hand_L': 1.0}, segs=10, rings=4)
    # side drops on the bezel
    for sgn in (-1, 1):
        ellipsoid(hb, (cx - 1.55, cy + sgn * 1.1, cz + 0.2), 0.32, 0.4, 0.32, 'RingMetal', 'gold', col=(1, 1, 1),
                  weights={'hand_L': 1.0}, segs=8, rings=3)


# ---------------------------------------------------------------------
#  Back quiver (quiver, shown for ranged loadouts)
# ---------------------------------------------------------------------
def build_gear_quiver(hb):
    """Leather back quiver slung over the back with raised bands, brass rim and
    buckle plate, shoulder strap and a stack of feathered arrows."""
    base = Vector((8.5, 92.0, -11.5))
    tip = Vector((-7.0, 129.0, -13.6))
    pts = [tuple(base), (4.0, 101.0, -12.2), (-0.5, 112.0, -12.9), (-4.5, 121.5, -13.3), tuple(tip)]
    rads = [(4.7, 4.3), (4.8, 4.4), (4.9, 4.5), (5.0, 4.6), (5.05, 4.7)]
    ws = [{'hips': 0.6, 'spine': 0.4}, {'spine': 0.6, 'chest': 0.4}, {'chest': 0.8, 'spine': 0.2}, {'chest': 1.0}, {'chest': 1.0}]
    tube(hb, pts, rads, 16, 'QuiverLeather', 'leather', col=(0.94, 0.90, 0.84), weights=ws, ref=(1, 0, 0),
         cap_start='round', cap_end=False, uv_v=0.9)
    axis = (tip - base).normalized()
    # raised leather bands along the body
    for frac, wgt in ((0.16, {'hips': 0.5, 'spine': 0.5}), (0.48, {'spine': 0.4, 'chest': 0.6}), (0.8, {'chest': 1.0})):
        c = base + axis * ((tip - base).length * frac)
        _axis_ring(hb, c, axis, 5.12, (0.85, 0.6), 'QuiverLeather', 'leather', col=(0.88, 0.84, 0.78), weights=wgt,
                   segs=16, tube_segs=6, uv_v=0.3)
    # brass rim at the mouth and brass collar at the base
    _axis_ring(hb, tip, axis, 5.18, (0.95, 0.72), 'Brass', 'brass', col=(1, 1, 1), weights={'chest': 1.0}, segs=16, tube_segs=7, uv_v=0.3)
    _axis_ring(hb, base + axis * 0.6, axis, 5.0, (0.7, 0.56), 'Brass', 'brass', col=(1, 1, 1), weights={'hips': 0.8, 'spine': 0.2},
               segs=16, tube_segs=6, uv_v=0.3)
    # leather shoulder strap with brass buckle plate
    strap = [(8.4, 96.4, -10.6), (5.2, 108.5, -10.4), (0.6, 120.0, -10.9), (-5.6, 129.4, -11.6)]
    tube(hb, strap, [1.05, 1.05, 1.0, 0.95], 8, 'Leather', 'leather', col=(0.80, 0.74, 0.66),
         weights=[{'hips': 0.5, 'spine': 0.5}, {'spine': 0.4, 'chest': 0.6}, {'chest': 1.0}, {'chest': 1.0}],
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, (2.9, 114.2, -9.85), 1.3, 1.9, 0.6, 'Brass', 'brass', col=(1, 1, 1), weights={'chest': 1.0}, segs=12, rings=4)
    ellipsoid(hb, (2.9, 114.2, -9.25), 0.7, 1.1, 0.4, 'Brass', 'brass', col=(0.9, 0.9, 0.9), weights={'chest': 1.0}, segs=10, rings=3)
    for yy in (103.0, 123.6):
        _gear_stud(hb, (2.2, yy, -10.2), 0.4, 'Brass', 'brass', {'chest': 1.0}, ry=0.4, rz=0.4)

    # arrows protruding from the mouth with 3-vane fletching and nock beads
    arrow_dir = Vector((-0.16, 0.95, -0.10)).normalized()
    for k, (ox, oz) in enumerate([(-3.2, 1.4), (-1.0, 2.8), (1.4, 2.6), (3.2, 1.0), (-2.2, 0.4), (0.2, 1.6)]):
        bx = tip.x + ox
        bz = tip.z + oz
        ln = 12.0 + 1.6 * (k % 3)
        ex = bx + arrow_dir.x * ln
        ey = tip.y + arrow_dir.y * ln
        ez = bz + arrow_dir.z * ln
        tube(hb, [(bx, tip.y - 1.5, bz), (ex, ey, ez)], [0.66, 0.62], 7, 'BowWood', 'wood', col=(0.92, 0.88, 0.84),
             weights={'chest': 1.0}, ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.4)
        # nock bead at the tail
        ellipsoid(hb, (ex + arrow_dir.x * 0.4, ey + arrow_dir.y * 0.4, ez + arrow_dir.z * 0.4), 0.52, 0.56, 0.52, 'ArrowMetal', 'metal',
                  col=(0.94, 0.94, 0.94), weights={'chest': 1.0}, segs=10, rings=4)
        # 3-vane fletching (swept feathers near the tail)
        for fi in range(3):
            a = TAU * fi / 3 + 0.5 + 0.4 * k
            offx = 1.35 * math.cos(a) * 0.72
            offz = 1.35 * math.sin(a) * 0.72
            v0 = (ex - arrow_dir.x * 4.4 + offx * 0.25, ey - arrow_dir.y * 4.4 + 0.2, ez - arrow_dir.z * 4.4 + offz * 0.25)
            v1 = (ex - arrow_dir.x * 2.4 + offx, ey - arrow_dir.y * 2.4 + 0.5, ez - arrow_dir.z * 2.4 + offz)
            v2 = (ex - arrow_dir.x * 0.4 + offx * 0.35, ey - arrow_dir.y * 0.4 + 0.3, ez - arrow_dir.z * 0.4 + offz * 0.35)
            tube(hb, [v0, v1, v2], [(0.42, 0.16), (0.5, 0.2), (0.3, 0.14)], 6, 'ArrowMetal', 'metal', col=(0.94, 0.94, 0.94),
                 weights={'chest': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)


# =====================================================================
#  Weapons (each mesh is skinned to hand_R; authored in the rest frame)
# =====================================================================
# Blade / plate sculpting helpers (frame-local: along = +n, up = +u, right = +v).
def _blade(hb, n, u, v, stations, mat='WeaponMetal', cell='metal', col=(1, 1, 1), weights='hand_R',
           uv_v=1.2, tip_ext=0.7):
    """Double-edged blade: diamond/lens cross-section with thickness along u and width along v.
    stations: list of dicts {a, v, w, t, sh, tip}. The last station's ring is capped to an apex."""
    rows = []
    nlev = max(1, len(stations) - 1)
    for si, st in enumerate(stations):
        a = st['a']; vc = st.get('v', 0.0); w = st['w']; t = st['t']; sh = st.get('sh', 1.0)
        ring = [(t, 0.0), (0.55 * t, 0.44 * w), (0.0, w), (-0.55 * t, 0.44 * w),
                (-t, 0.0), (-0.55 * t, -0.44 * w), (0.0, -w), (0.55 * t, -0.44 * w)]
        row = []
        c = mul_col(col, sh)
        for k, (du, dv) in enumerate(ring):
            p = wpos(n, u, v, a, du, vc + dv)
            row.append(hb.vert(p, cell, k / 8.0, si / nlev * uv_v, c, mat, weights))
        rows.append(row)
    for i in range(len(rows) - 1):
        r0 = rows[i]; r1 = rows[i + 1]
        for k in range(8):
            k2 = (k + 1) % 8
            a = r0[k]; b = r0[k2]; d = r1[k]; c = r1[k2]
            hb.tri(a, c, d)
            hb.tri(a, b, c)
    last = stations[-1]
    tip_p = wpos(n, u, v, last['a'] + tip_ext, 0, last.get('v', 0.0))
    ti = hb.vert(tip_p, cell, 0.5, uv_v, mul_col(col, last.get('sh', 1.0)), mat, weights)
    last_row = rows[-1]
    for k in range(8):
        hb.tri(ti, last_row[k], last_row[(k + 1) % 8])


def _signed_area(poly):
    s = 0.0
    for i in range(len(poly)):
        x0, y0 = poly[i]
        x1, y1 = poly[(i + 1) % len(poly)]
        s += x0 * y1 - x1 * y0
    return s * 0.5


def _triangulate_2d(poly):
    """Ear-clipping triangulation of a simple CCW polygon (list of (x, y))."""
    n = len(poly)
    if n < 3:
        return []
    idx = list(range(n))

    def cr(i, j, k):
        ax, ay = poly[i]; bx, by = poly[j]; cx, cy = poly[k]
        return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

    def inside(px, py, i, j, k):
        ax, ay = poly[i]; bx, by = poly[j]; cx, cy = poly[k]
        d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
        d2 = (cx - bx) * (py - by) - (cy - by) * (px - bx)
        d3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx)
        return d1 >= -1e-9 and d2 >= -1e-9 and d3 >= -1e-9

    tris = []
    guard = 0
    while len(idx) > 3 and guard < 20000:
        guard += 1
        found = False
        for i in range(len(idx)):
            i0 = idx[i - 1]; i1 = idx[i]; i2 = idx[(i + 1) % len(idx)]
            if cr(i0, i1, i2) <= 1e-9:
                continue
            ok = True
            for j in idx:
                if j == i0 or j == i1 or j == i2:
                    continue
                if inside(poly[j][0], poly[j][1], i0, i1, i2):
                    ok = False
                    break
            if ok:
                tris.append((i0, i1, i2))
                idx.pop(i)
                found = True
                break
        if not found:
            for k in range(1, len(idx) - 1):
                tris.append((idx[0], idx[k], idx[k + 1]))
            idx = idx[:3]
    if len(idx) == 3:
        tris.append((idx[0], idx[1], idx[2]))
    return tris


def _extrude_plate(hb, n, u, v, outline, thick_fn, mat, cell, col=(1, 1, 1), weights='hand_R',
                   uv_u=1.0, uv_v=1.0, shade=1.0, back_shade=None, rim_col=(1, 1, 1)):
    """Extruded plate lying in the (along, right) plane (n-v plane) with thickness along +-u.
    outline: list of (along, right) points; thickness tapers via thick_fn(along, right) -> half-thickness."""
    poly = list(outline)
    if _signed_area(poly) < 0:
        poly.reverse()
    amin = min(p[0] for p in poly); amax = max(p[0] for p in poly)
    rmin = min(p[1] for p in poly); rmax = max(p[1] for p in poly)
    da = max(1e-6, amax - amin); dr = max(1e-6, rmax - rmin)
    front = []
    back = []
    c_front = mul_col(col, shade)
    c_back = mul_col(col, shade if back_shade is None else back_shade)
    for (aa, rr) in poly:
        th = max(0.05, thick_fn(aa, rr))
        uu = (aa - amin) / da * uv_u
        vv = (rr - rmin) / dr * uv_v
        front.append(hb.vert(wpos(n, u, v, aa, th, rr), cell, uu, vv, c_front, mat, weights))
        back.append(hb.vert(wpos(n, u, v, aa, -th, rr), cell, uu, vv, c_back, mat, weights))
    tris = _triangulate_2d(poly)
    for (i, j, k) in tris:
        hb.tri(front[i], front[k], front[j])
        hb.tri(back[i], back[j], back[k])
    m = len(poly)
    c_rim = mul_col(col, shade * 0.86)
    for i in range(m):
        j = (i + 1) % m
        f_i, f_j = front[i], front[j]
        b_i, b_j = back[i], back[j]
        hb.tri(f_i, b_j, b_i)
        hb.tri(f_i, b_j, f_j)


def _wrap_path(hb, pts, radius, turns, tube_r, mat, cell, col=(1, 1, 1), weights=None, segs=7, npts=36, uv_v=0.9):
    """Helical strap wrapping around a polyline shaft (MB points)."""
    Vpts = [Vector(p) for p in pts]
    lens = [0.0]
    for i in range(len(Vpts) - 1):
        lens.append(lens[-1] + (Vpts[i + 1] - Vpts[i]).length)
    total = lens[-1]
    if total < 1e-6:
        return

    def point_at(s):
        for i in range(len(Vpts) - 1):
            if s <= lens[i + 1]:
                t = (s - lens[i]) / max(1e-6, lens[i + 1] - lens[i])
                return Vpts[i].lerp(Vpts[i + 1], t)
        return Vpts[-1]

    def tangent_at(s):
        for i in range(len(Vpts) - 1):
            if s <= lens[i + 1]:
                d = Vpts[i + 1] - Vpts[i]
                return d.normalized() if d.length > 1e-6 else Vector((0, -1, 0))
        d = Vpts[-1] - Vpts[-2]
        return d.normalized() if d.length > 1e-6 else Vector((0, -1, 0))

    t0 = tangent_at(0)
    ref = Vector((1.0, 0.0, 0.0))
    e1 = ref - t0 * ref.dot(t0)
    if e1.length < 1e-6:
        e1 = Vector((0.0, 0.0, 1.0))
    e1.normalize()
    cur = e1.copy()
    out = []
    for i in range(npts + 1):
        s = total * i / npts
        t = tangent_at(s)
        cur = cur - t * cur.dot(t)
        if cur.length < 1e-6:
            cur = Vector((1.0, 0.0, 0.0))
        cur.normalize()
        e2 = t.cross(cur)
        ang = turns * TAU * i / npts
        p = point_at(s) + cur * (radius * math.cos(ang)) + e2 * (radius * math.sin(ang))
        out.append((p.x, p.y, p.z))
    tube(hb, out, [tube_r] * (npts + 1), segs, mat, cell, col=col, weights=weights, ref=(0, 1, 0),
         cap_start='round', cap_end='round', uv_v=uv_v)


def hand_dir_R():
    h = Vector((28.2, 76.0, 1.5))
    t = Vector((29.2, 68.0, 2.5))
    return (t - h).normalized()


def weapon_frame():
    """Orthogonal MB basis for weapons held in the right hand at rest.
    n: extend direction along the hand bone (down at rest -> forward when posed).
    u: preimage of world 'up' under the arm-raise rotation (forward at rest).
    v: preimage of world 'right' (+x at rest)."""
    n = hand_dir_R()
    for_ = Vector((0.0, 0.0, 1.0))
    u = for_ - n * for_.dot(n)
    u.normalize()
    v = n.cross(u)
    v.normalize()
    return n, u, v


GRIP = Vector((29.0, 69.4, 2.75))  # grip point inside the right palm


def wpos(n, u, v, along, up, right):
    """Position in MB from weapon-frame coordinates (along = extend, up, right)."""
    p = GRIP + n * along + u * up + v * right
    return (p.x, p.y, p.z)


def wvec(n, u, v, along, up, right):
    """Direction vector in MB from weapon-frame coordinates."""
    d = n * along + u * up + v * right
    return (d.x, d.y, d.z)


# ---------------------------------------------------------------------
#  Sword
# ---------------------------------------------------------------------
def build_weapon_sword(hb):
    """Knightly broadsword: tapered lens-section blade with a diamond spine ridge, gold fuller
    inlays, an ornate crescent crossguard with a bezel gem, a leather-wrapped grip and gem pommel."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    stations = [
        {'a': 6.0, 'v': 0.0, 'w': 3.25, 't': 1.22, 'sh': 0.94},
        {'a': 9.4, 'v': 0.0, 'w': 3.85, 't': 1.12, 'sh': 1.0},
        {'a': 17.0, 'v': 0.0, 'w': 4.0, 't': 0.98, 'sh': 1.0},
        {'a': 26.0, 'v': 0.0, 'w': 3.92, 't': 0.84, 'sh': 1.0},
        {'a': 35.0, 'v': 0.0, 'w': 3.55, 't': 0.7, 'sh': 0.98},
        {'a': 44.0, 'v': 0.0, 'w': 2.95, 't': 0.54, 'sh': 0.96},
        {'a': 52.0, 'v': 0.0, 'w': 2.15, 't': 0.38, 'sh': 0.93},
        {'a': 58.2, 'v': 0.0, 'w': 1.3, 't': 0.26, 'sh': 0.9},
        {'a': 62.4, 'v': 0.0, 'w': 0.6, 't': 0.15, 'sh': 0.88},
    ]
    _blade(hb, n, u, v, stations, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, uv_v=1.5, tip_ext=1.5)

    # gold fuller inlays running along the ridge faces of the blade
    for sgn in (-1, 1):
        pts = [wpos(n, u, v, 7.6, sgn * 0.92, 0.0), wpos(n, u, v, 16.5, sgn * 0.76, 0.0),
               wpos(n, u, v, 30.0, sgn * 0.6, 0.0), wpos(n, u, v, 43.5, sgn * 0.42, 0.0)]
        tube(hb, pts, [(0.46, 0.38), (0.44, 0.36), (0.38, 0.3), (0.24, 0.2)], 7, 'WeaponAccent', 'gold',
             col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)

    # crossguard: bar across the blade base with curled quillons sweeping toward the blade
    guard_pts = [wpos(n, u, v, 4.9, 0, -6.1), wpos(n, u, v, 5.25, 0, -3.6), wpos(n, u, v, 5.45, 0, 0.0),
                 wpos(n, u, v, 5.25, 0, 3.6), wpos(n, u, v, 4.9, 0, 6.1)]
    tube(hb, guard_pts, [(1.3, 1.55), (1.7, 1.9), (1.95, 2.05), (1.7, 1.9), (1.3, 1.55)], 10, 'WeaponAccent', 'gold',
         col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.5)
    for sgn in (-1, 1):
        curl = [wpos(n, u, v, 4.9, 0, sgn * 6.0), wpos(n, u, v, 5.8, 0, sgn * 6.65),
                wpos(n, u, v, 6.85, 0, sgn * 6.35), wpos(n, u, v, 7.4, 0, sgn * 5.5)]
        tube(hb, curl, [(1.25, 1.35), (1.05, 1.15), (0.8, 0.9), (0.42, 0.42)], 8, 'WeaponAccent', 'gold',
             col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
        ellipsoid(hb, wpos(n, u, v, 7.55, 0, sgn * 5.35), 0.86, 0.86, 0.86, 'WeaponAccent', 'gold', col=(1, 1, 1),
                  weights=w, segs=10, rings=4)
        ellipsoid(hb, wpos(n, u, v, 7.55, 0.72, sgn * 5.35), 0.46, 0.46, 0.46, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95),
                  weights=w, segs=8, rings=3)
    # guard gem in a bezel on the forward face
    ellipsoid(hb, wpos(n, u, v, 5.7, 1.15, 0.0), 1.85, 1.85, 0.85, 'WeaponAccent', 'gold', col=(0.96, 0.96, 0.96),
              weights=w, segs=14, rings=4)
    ellipsoid(hb, wpos(n, u, v, 5.72, 1.6, 0.0), 1.2, 1.3, 0.8, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96),
              weights=w, segs=14, rings=5)

    # grip: wooden core wrapped in dark leather with brass bands
    grip_pts = [wpos(n, u, v, 4.5, 0, 0), wpos(n, u, v, 0.5, 0, 0), wpos(n, u, v, -3.3, 0, 0)]
    tube(hb, grip_pts, [(1.4, 1.68), (1.52, 1.8), (1.58, 1.86)], 14, 'WeaponWood', 'wood', col=(0.9, 0.86, 0.8),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=0.6)
    _wrap_path(hb, [wpos(n, u, v, 3.7, 0, 0), wpos(n, u, v, 0.5, 0, 0), wpos(n, u, v, -2.4, 0, 0)],
               1.62, 6.5, 0.4, 'DarkLeather', 'dark_leather', col=(0.88, 0.84, 0.78), weights=w, segs=7, npts=40, uv_v=0.9)
    for al in (3.95, -2.55):
        _axis_ring(hb, wpos(n, u, v, al, 0, 0), wvec(n, u, v, 1, 0, 0), 1.78, (0.62, 0.52), 'WeaponAccent', 'gold',
                   col=(1, 1, 1), weights=w, segs=14, tube_segs=7, uv_v=0.3)
    # pommel: crown collar, gold orb and gem
    _axis_ring(hb, wpos(n, u, v, -3.7, 0, 0), wvec(n, u, v, 1, 0, 0), 1.95, (0.7, 0.6), 'WeaponAccent', 'gold',
               col=(1, 1, 1), weights=w, segs=14, tube_segs=7, uv_v=0.3)
    ellipsoid(hb, wpos(n, u, v, -4.4, 0, 0), 1.95, 1.95, 1.95, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=16, rings=6)
    ellipsoid(hb, wpos(n, u, v, -5.5, 0, 0), 0.92, 0.92, 0.92, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=5)
    for k in range(4):
        a = TAU * k / 4 + 0.7
        ellipsoid(hb, wpos(n, u, v, -4.1, 1.35 * math.cos(a), 1.35 * math.sin(a)), 0.42, 0.42, 0.42, 'WeaponAccent', 'gold',
                  col=(0.94, 0.94, 0.94), weights=w, segs=8, rings=3)


# ---------------------------------------------------------------------
#  Scimitar
# ---------------------------------------------------------------------
def build_weapon_scimitar(hb):
    """Curved scimitar: sweeping single-edged blade bowing outward with a gold spine ridge and
    cutting-edge highlight, crescent guard with a gem, curved leather-wrapped grip and gem pommel."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    stations = [
        {'a': 5.6, 'v': 0.25, 'w': 2.5, 't': 1.16, 'sh': 0.94},
        {'a': 13.0, 'v': 0.35, 'w': 3.25, 't': 1.05, 'sh': 1.0},
        {'a': 21.0, 'v': 0.3, 'w': 3.72, 't': 0.95, 'sh': 1.0},
        {'a': 29.5, 'v': -0.45, 'w': 3.65, 't': 0.84, 'sh': 1.0},
        {'a': 37.5, 'v': -1.45, 'w': 3.2, 't': 0.7, 'sh': 0.98},
        {'a': 44.5, 'v': -2.05, 'w': 2.35, 't': 0.56, 'sh': 0.95},
        {'a': 49.5, 'v': -1.95, 'w': 1.4, 't': 0.4, 'sh': 0.92},
        {'a': 52.8, 'v': -1.65, 'w': 0.55, 't': 0.2, 'sh': 0.9},
    ]
    _blade(hb, n, u, v, stations, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, uv_v=1.5, tip_ext=1.4)

    # gold spine ridge along the concave (+v) edge
    spine = [wpos(n, u, v, 6.4, 0.0, 2.6), wpos(n, u, v, 13.2, 0.0, 3.4), wpos(n, u, v, 21.0, 0.0, 4.0),
             wpos(n, u, v, 29.0, 0.0, 3.2), wpos(n, u, v, 36.8, 0.0, 1.75), wpos(n, u, v, 43.5, 0.0, 0.4),
             wpos(n, u, v, 48.2, 0.0, -0.6)]
    tube(hb, spine, [(0.48, 0.5), (0.52, 0.54), (0.54, 0.56), (0.5, 0.52), (0.46, 0.48), (0.4, 0.4), (0.3, 0.3)], 8,
         'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    # cutting edge highlight along the convex (-v) rim
    edge = [wpos(n, u, v, 6.3, 0.0, -2.3), wpos(n, u, v, 13.4, 0.0, -3.1), wpos(n, u, v, 21.2, 0.0, -3.55),
            wpos(n, u, v, 29.6, 0.0, -4.1), wpos(n, u, v, 37.2, 0.0, -4.72), wpos(n, u, v, 44.0, 0.0, -4.2),
            wpos(n, u, v, 48.6, 0.0, -3.2), wpos(n, u, v, 51.9, 0.0, -2.0)]
    tube(hb, edge, [0.34, 0.42, 0.46, 0.48, 0.44, 0.38, 0.3, 0.2], 8, 'WeaponAccent', 'gold', col=(1, 1, 1),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)

    # crescent guard curving toward the blade, with gem
    guard_pts = [wpos(n, u, v, 4.5, 0, -4.9), wpos(n, u, v, 5.2, 0, -2.4), wpos(n, u, v, 5.4, 0, 0.0),
                 wpos(n, u, v, 5.2, 0, 2.4), wpos(n, u, v, 4.5, 0, 4.9)]
    tube(hb, guard_pts, [(1.2, 1.3), (1.6, 1.75), (1.8, 1.95), (1.6, 1.75), (1.2, 1.3)], 10, 'WeaponAccent', 'gold',
         col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.5)
    for sgn in (-1, 1):
        curl = [wpos(n, u, v, 4.5, 0, sgn * 4.9), wpos(n, u, v, 5.2, 0, sgn * 5.5),
                wpos(n, u, v, 6.1, 0, sgn * 5.15), wpos(n, u, v, 6.5, 0, sgn * 4.3)]
        tube(hb, curl, [(1.12, 1.25), (0.92, 1.02), (0.66, 0.76), (0.36, 0.36)], 8, 'WeaponAccent', 'gold',
             col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, wpos(n, u, v, 5.5, 1.05, 0.0), 1.65, 1.65, 0.8, 'WeaponAccent', 'gold', col=(0.96, 0.96, 0.96),
              weights=w, segs=14, rings=4)
    ellipsoid(hb, wpos(n, u, v, 5.52, 1.45, 0.0), 1.05, 1.15, 0.74, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96),
              weights=w, segs=14, rings=5)

    # curved grip (sweeping toward -v) with leather wrap and bands
    grip_pts = [wpos(n, u, v, 4.3, 0, 0.0), wpos(n, u, v, 0.8, 0, -0.75), wpos(n, u, v, -2.5, 0, -1.25),
                wpos(n, u, v, -3.9, 0, -1.65)]
    tube(hb, grip_pts, [(1.4, 1.68), (1.5, 1.78), (1.55, 1.82), (1.5, 1.78)], 14, 'WeaponWood', 'wood', col=(0.9, 0.86, 0.8),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=0.6)
    _wrap_path(hb, [wpos(n, u, v, 3.6, 0, 0.0), wpos(n, u, v, 0.8, 0, -0.8), wpos(n, u, v, -2.8, 0, -1.45)],
               1.6, 6.0, 0.4, 'DarkLeather', 'dark_leather', col=(0.88, 0.84, 0.78), weights=w, segs=7, npts=38, uv_v=0.9)
    _axis_ring(hb, wpos(n, u, v, 3.7, 0, 0.05), wvec(n, u, v, 1, 0, -0.18), 1.76, (0.62, 0.52), 'WeaponAccent', 'gold',
               col=(1, 1, 1), weights=w, segs=14, tube_segs=7, uv_v=0.3)
    _axis_ring(hb, wpos(n, u, v, -2.85, 0, -1.22), wvec(n, u, v, 1, 0, -0.15), 1.78, (0.66, 0.56), 'WeaponAccent', 'gold',
               col=(1, 1, 1), weights=w, segs=14, tube_segs=7, uv_v=0.3)
    # pommel: gold orb with gem and collar beads
    ellipsoid(hb, wpos(n, u, v, -4.75, 0, -2.0), 1.9, 1.9, 1.9, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=16, rings=6)
    ellipsoid(hb, wpos(n, u, v, -5.8, 0, -2.55), 0.9, 0.9, 0.9, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=5)
    for k in range(4):
        a = TAU * k / 4 + 0.7
        ellipsoid(hb, wpos(n, u, v, -4.45, 1.3 * math.cos(a), -2.0 + 1.3 * math.sin(a)), 0.4, 0.4, 0.4, 'WeaponAccent', 'gold',
                  col=(0.94, 0.94, 0.94), weights=w, segs=8, rings=3)


# ---------------------------------------------------------------------
#  Axe
# ---------------------------------------------------------------------
def build_weapon_axe(hb):
    """Double-headed battle axe: wooden haft with brass collars and leather grip, solid
    extruded bearded blades on both sides with gold cutting-edge trim, a crowning spike and gem pommel."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    # haft
    haft = [wpos(n, u, v, 2.6, 0, 0), wpos(n, u, v, 15.0, 0, 0), wpos(n, u, v, 30.0, 0, 0),
            wpos(n, u, v, 42.0, 0, 0), wpos(n, u, v, 52.0, 0, 0)]
    tube(hb, haft, [(1.32, 1.36), (1.46, 1.5), (1.52, 1.56), (1.5, 1.54), (1.38, 1.42)], 12, 'WeaponWood', 'wood',
         col=(0.92, 0.88, 0.82), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=1.2)
    # leather grip wrap on the lower haft
    _wrap_path(hb, [wpos(n, u, v, 2.2, 0, 0), wpos(n, u, v, 15.0, 0, 0)], 1.52, 5.5, 0.42, 'DarkLeather', 'dark_leather',
               col=(0.88, 0.84, 0.78), weights=w, segs=7, npts=36, uv_v=0.9)

    # twin bearded blades (extruded plates in the n-v plane, thickness along u, tapering to the edge)
    def thick_fn(aa, rr):
        r = abs(rr)
        base = 1.1 - 0.62 * clamp01((r - 1.6) / 10.8)
        # thin a little toward the top and the beard tip
        tip_taper = 0.7 * clamp01((aa - 50.0) / 4.0) + 0.55 * clamp01((31.0 - aa) / 2.6)
        return max(0.16, base * (1.0 - 0.45 * tip_taper))

    for sgn in (-1, 1):
        outline = [(sgn * 1.75, 30.6), (sgn * 1.75, 51.6), (sgn * 3.4, 52.5), (sgn * 7.4, 51.7), (sgn * 10.6, 49.3),
                   (sgn * 12.3, 46.2), (sgn * 12.5, 42.7), (sgn * 11.6, 39.1), (sgn * 9.6, 35.8), (sgn * 6.8, 33.3),
                   (sgn * 4.0, 31.0), (sgn * 7.1, 29.6), (sgn * 5.2, 28.2), (sgn * 3.0, 28.8)]
        # outline is (right, along); helper expects (along, right)
        poly = [(aa, rr) for (rr, aa) in outline]
        _extrude_plate(hb, n, u, v, poly, thick_fn, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w,
                       uv_u=0.8, uv_v=0.8, shade=1.0, back_shade=0.9)
        # gold cutting-edge trim along the outer arc
        arc = [(34.2, sgn * 9.3), (38.6, sgn * 11.5), (42.6, sgn * 12.35), (46.4, sgn * 11.9), (49.4, sgn * 10.35),
               (51.6, sgn * 7.5), (52.3, sgn * 3.7)]
        pts = [wpos(n, u, v, aa, 0.0, rr) for (aa, rr) in arc]
        tube(hb, pts, [0.34, 0.44, 0.5, 0.48, 0.44, 0.4, 0.28], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
        # raised central rib across the blade face
        rib = [wpos(n, u, v, 34.6, 0.0, sgn * 2.2), wpos(n, u, v, 39.4, 0.0, sgn * 5.6), wpos(n, u, v, 43.6, 0.0, sgn * 8.4),
               wpos(n, u, v, 47.4, 0.0, sgn * 7.4), wpos(n, u, v, 50.4, 0.0, sgn * 4.2)]
        tube(hb, rib, [(0.62, 0.72), (0.7, 0.82), (0.72, 0.84), (0.66, 0.78), (0.5, 0.58)], 7, 'WeaponMetal', 'metal',
             col=(0.94, 0.94, 0.94), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
        for (aa, rr) in ((36.2, 2.9), (44.4, 5.0)):
            ellipsoid(hb, wpos(n, u, v, aa, 1.15, sgn * rr), 0.42, 0.42, 0.42, 'WeaponAccent', 'gold', col=(1, 1, 1),
                      weights=w, segs=8, rings=3)

    # crowning spike and top collar
    tube(hb, [wpos(n, u, v, 50.4, 0, 0), wpos(n, u, v, 55.4, 0, 0), wpos(n, u, v, 60.6, 0, 0)],
         [(1.25, 1.4), (1.02, 1.12), (0.3, 0.3)], 10, 'WeaponMetal', 'metal', col=(0.95, 0.95, 0.95), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    for al in (29.6, 51.6, 18.0, 4.4):
        _axis_ring(hb, wpos(n, u, v, al, 0, 0), wvec(n, u, v, 1, 0, 0), 1.62 if al < 30 else 1.72, (0.66, 0.56),
                   'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, tube_segs=7, uv_v=0.3)
    # butt cap and gem pommel
    ellipsoid(hb, wpos(n, u, v, 1.0, 0, 0), 1.9, 1.9, 1.9, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=16, rings=6)
    ellipsoid(hb, wpos(n, u, v, -0.4, 0, 0), 0.88, 0.88, 0.88, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=5)
    _axis_ring(hb, wpos(n, u, v, 2.4, 0, 0), wvec(n, u, v, 1, 0, 0), 1.7, (0.62, 0.52), 'WeaponAccent', 'gold',
               col=(1, 1, 1), weights=w, segs=14, tube_segs=7, uv_v=0.3)


# ---------------------------------------------------------------------
#  Mace
# ---------------------------------------------------------------------
def build_weapon_mace(hb):
    """Flanged war mace: wooden haft with leather grip and brass collars, a faceted steel core
    with two tiers of radiating flanged fins and gold tips, a crowning spike and gem pommel."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    haft = [wpos(n, u, v, 2.2, 0, 0), wpos(n, u, v, 12.0, 0, 0), wpos(n, u, v, 24.0, 0, 0),
            wpos(n, u, v, 36.0, 0, 0), wpos(n, u, v, 43.5, 0, 0)]
    tube(hb, haft, [(1.25, 1.3), (1.35, 1.4), (1.38, 1.42), (1.32, 1.36), (1.4, 1.46)], 12, 'WeaponWood', 'wood',
         col=(0.92, 0.88, 0.82), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=1.1)
    _wrap_path(hb, [wpos(n, u, v, 2.0, 0, 0), wpos(n, u, v, 12.5, 0, 0)], 1.44, 4.8, 0.4, 'DarkLeather', 'dark_leather',
               col=(0.88, 0.84, 0.78), weights=w, segs=7, npts=32, uv_v=0.9)

    # mace head: faceted steel core
    ellipsoid(hb, wpos(n, u, v, 48.4, 0, 0), 4.6, 4.7, 4.6, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, segs=18, rings=8)
    # gold equatorial band around the core (ring in the u-v plane at the core centre)
    band = []
    for i in range(20):
        a = TAU * i / 20
        band.append(wpos(n, u, v, 48.4, 5.05 * math.cos(a), 5.05 * math.sin(a)))
    closed_tube(hb, band, [(0.72, 0.62)], 8, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
                ref=wvec(n, u, v, 0, 0, 1), uv_v=0.3)

    # primary fins: 8 tall flanges radiating outward, each an extruded plate along the radial direction
    def fin_thick(aa, rr):
        return max(0.2, 1.35 - 1.05 * clamp01((rr - 3.2) / 6.2))

    for k in range(8):
        ang = TAU * k / 8 + 0.4
        ca, sa = math.cos(ang), math.sin(ang)  # radial direction in u-v plane
        # local frame for the fin: radial axis = ca*u + sa*v, plate plane contains n and radial; thickness along t = -sa*u + ca*v
        r_ax = (u * ca + v * sa)
        t_ax = (u * (-sa) + v * ca)
        # build the fin in MB directly: for each (along, radial) of the fin outline
        outline = [(43.8, 3.0), (43.8, 8.6), (45.2, 9.8), (47.4, 9.9), (49.6, 9.2), (51.6, 7.6),
                   (52.2, 5.8), (51.0, 4.2), (48.6, 3.0)]
        poly = [(aa, rr) for (aa, rr) in outline]
        if _signed_area(poly) < 0:
            poly.reverse()
        amin = min(p[0] for p in poly); amax = max(p[0] for p in poly)
        rmin = min(p[1] for p in poly); rmax = max(p[1] for p in poly)
        da = max(1e-6, amax - amin); dr = max(1e-6, rmax - rmin)
        front = []; back = []
        for (aa, rr) in poly:
            th = fin_thick(aa, rr)
            c0 = GRIP + n * aa + r_ax * rr
            fpos = c0 + t_ax * th
            bpos = c0 - t_ax * th
            uu = (aa - amin) / da * 0.8
            vv = (rr - rmin) / dr * 0.8
            front.append(hb.vert((fpos.x, fpos.y, fpos.z), 'metal', uu, vv, (0.97, 0.97, 0.97), 'WeaponMetal', w))
            back.append(hb.vert((bpos.x, bpos.y, bpos.z), 'metal', uu, vv, (0.88, 0.88, 0.88), 'WeaponMetal', w))
        tris = _triangulate_2d(poly)
        # n x radial = t_ax, so the (along, radial) frame is right-handed: CCW faces the front (+t_ax) sheet.
        for (i, j, k2) in tris:
            hb.tri(front[i], front[j], front[k2])
            hb.tri(back[i], back[k2], back[j])
        m = len(poly)
        for i in range(m):
            j2 = (i + 1) % m
            hb.tri(front[i], back[i], back[j2])
            hb.tri(front[i], back[j2], front[j2])
        # gold tip along the outer rim of the fin
        tip_r = 9.95
        p1 = GRIP + n * 45.2 + r_ax * (tip_r - 0.2) + t_ax * 0.12
        p2 = GRIP + n * 47.6 + r_ax * tip_r + t_ax * 0.1
        p3 = GRIP + n * 49.8 + r_ax * (tip_r - 0.6) + t_ax * 0.1
        tube(hb, [(p1.x, p1.y, p1.z), (p2.x, p2.y, p2.z), (p3.x, p3.y, p3.z)], [(0.45, 0.62), (0.5, 0.7), (0.36, 0.5)], 7,
             'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.3)

    # secondary tier: 8 shorter fins near the top, rotated 22.5 degrees
    for k in range(8):
        ang = TAU * k / 8 + 0.4 + TAU / 16
        ca, sa = math.cos(ang), math.sin(ang)
        r_ax = (u * ca + v * sa)
        t_ax = (u * (-sa) + v * ca)
        outline = [(49.6, 3.0), (50.4, 6.1), (52.2, 7.2), (53.4, 6.2), (53.8, 4.4), (52.2, 3.1)]
        poly = [(aa, rr) for (aa, rr) in outline]
        if _signed_area(poly) < 0:
            poly.reverse()
        amin = min(p[0] for p in poly); amax = max(p[0] for p in poly)
        rmin = min(p[1] for p in poly); rmax = max(p[1] for p in poly)
        da = max(1e-6, amax - amin); dr = max(1e-6, rmax - rmin)
        front = []; back = []
        for (aa, rr) in poly:
            th = max(0.2, 1.0 - 0.8 * clamp01((rr - 3.0) / 4.2))
            c0 = GRIP + n * aa + r_ax * rr
            fpos = c0 + t_ax * th
            bpos = c0 - t_ax * th
            front.append(hb.vert((fpos.x, fpos.y, fpos.z), 'metal', (aa - amin) / da * 0.6, (rr - rmin) / dr * 0.6,
                                 (0.96, 0.96, 0.96), 'WeaponMetal', w))
            back.append(hb.vert((bpos.x, bpos.y, bpos.z), 'metal', (aa - amin) / da * 0.6, (rr - rmin) / dr * 0.6,
                                (0.87, 0.87, 0.87), 'WeaponMetal', w))
        tris = _triangulate_2d(poly)
        for (i, j, k2) in tris:
            hb.tri(front[i], front[j], front[k2])
            hb.tri(back[i], back[k2], back[j])
        m = len(poly)
        for i in range(m):
            j2 = (i + 1) % m
            hb.tri(front[i], back[i], back[j2])
            hb.tri(front[i], back[j2], front[j2])
        p1 = GRIP + n * 50.5 + r_ax * 6.1 + t_ax * 0.1
        p2 = GRIP + n * 52.0 + r_ax * 7.1 + t_ax * 0.1
        tube(hb, [(p1.x, p1.y, p1.z), (p2.x, p2.y, p2.z)], [(0.36, 0.46), (0.28, 0.36)], 7, 'WeaponAccent', 'gold',
             col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.3)

    # crowning spike
    tube(hb, [wpos(n, u, v, 52.4, 0, 0), wpos(n, u, v, 56.2, 0, 0), wpos(n, u, v, 60.4, 0, 0)],
         [(1.45, 1.6), (1.15, 1.25), (0.3, 0.3)], 10, 'WeaponMetal', 'metal', col=(0.96, 0.96, 0.96), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    ellipsoid(hb, wpos(n, u, v, 52.8, 0, 0), 1.15, 1.15, 1.15, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=5)
    # collar bands
    for al in (40.6, 43.2, 16.4, 6.0):
        _axis_ring(hb, wpos(n, u, v, al, 0, 0), wvec(n, u, v, 1, 0, 0), 1.58 if al < 30 else 1.7, (0.64, 0.54),
                   'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, tube_segs=7, uv_v=0.3)
    # pommel
    ellipsoid(hb, wpos(n, u, v, 0.4, 0, 0), 1.92, 1.92, 1.92, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=16, rings=6)
    ellipsoid(hb, wpos(n, u, v, -0.9, 0, 0), 0.9, 0.9, 0.9, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=5)


# ---------------------------------------------------------------------
#  Wands / orbs / staves / tomes
# ---------------------------------------------------------------------
def _wand_handle(hb, w, length, band_al, gem_at, gem_rad):
    """Gnarled wooden wand shaft with brass bands, a crown collar and a faceted gem tip."""
    n, u, v = weapon_frame()
    tube(hb, [wpos(n, u, v, 0.0, 0, 0), wpos(n, u, v, length * 0.33, 0, 0), wpos(n, u, v, length * 0.66, 0, 0),
              wpos(n, u, v, length, 0, 0)], [(1.12, 1.44), (1.24, 1.56), (1.28, 1.6), (1.08, 1.36)], 12,
         'WeaponWood', 'wood', col=(0.9, 0.86, 0.8), weights=w, ref=wvec(n, u, v, 0, 1, 0),
         cap_start=True, cap_end=True, uv_v=0.9)
    # leather grip wrap low on the handle
    _wrap_path(hb, [wpos(n, u, v, 0.6, 0, 0), wpos(n, u, v, min(length * 0.36, 5.2), 0, 0)], 1.46, 2.6, 0.34,
               'DarkLeather', 'dark_leather', col=(0.88, 0.84, 0.78), weights=w, segs=7, npts=22, uv_v=0.9)
    for al in band_al:
        _axis_ring(hb, wpos(n, u, v, al, 0, 0), wvec(n, u, v, 1, 0, 0), 1.66 if al < length * 0.7 else 1.55,
                   (0.56, 0.44), 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, tube_segs=7, uv_v=0.3)
    # crown collar cradling the gem
    c_gem = wpos(n, u, v, gem_at, 0, 0)
    # collar ring at the gem seat
    _axis_ring(hb, wpos(n, u, v, gem_at - 0.5, 0, 0), wvec(n, u, v, 1, 0, 0), gem_rad * 1.28, (0.7, 0.56),
               'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, tube_segs=7, uv_v=0.3)
    # three claw prongs curling around the gem
    for k in range(4):
        a = TAU * k / 4 + 0.55
        ca, sa = math.cos(a), math.sin(a)
        pr = [wpos(n, u, v, gem_at - 0.9, ca * gem_rad * 1.12, sa * gem_rad * 1.12),
              wpos(n, u, v, gem_at + 0.2, ca * gem_rad * 1.5, sa * gem_rad * 1.5),
              wpos(n, u, v, gem_at + 1.3, ca * gem_rad * 1.32, sa * gem_rad * 1.32),
              wpos(n, u, v, gem_at + 2.0, ca * gem_rad * 0.9, sa * gem_rad * 0.9)]
        tube(hb, pr, [0.72, 0.6, 0.48, 0.26], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, c_gem, gem_rad * 1.06, gem_rad * 1.06, gem_rad * 1.06, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96),
              weights=w, segs=18, rings=9)
    ellipsoid(hb, (c_gem[0], c_gem[1] + gem_rad * 0.25, c_gem[2]), gem_rad * 0.66, gem_rad * 0.66, gem_rad * 0.66,
              'WeaponGem', 'gem', col=(1.0, 1.0, 1.0), weights=w, segs=14, rings=6)


def build_weapon_wand(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    _wand_handle(hb, w, 16.0, [2.6, 8.4, 13.6], 17.2, 2.5)
    # crystal halo prongs radiating around the tip gem
    for k in range(6):
        a = TAU * k / 6 + 0.3
        cu, cv = math.cos(a), math.sin(a)
        pr = [wpos(n, u, v, 15.4, cu * 1.9, cv * 1.9), wpos(n, u, v, 19.2, cu * 3.6, cv * 3.6),
              wpos(n, u, v, 22.0, cu * 4.6, cv * 4.6), wpos(n, u, v, 23.6, cu * 4.2, cv * 4.2)]
        tube(hb, pr, [1.05, 0.86, 0.62, 0.28], 8, 'WeaponMetal', 'metal', col=(0.97, 0.97, 0.97), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.5)
        ellipsoid(hb, wpos(n, u, v, 23.5, cu * 4.1, cv * 4.1), 0.5, 0.5, 0.5, 'WeaponGem', 'gem', col=(0.97, 0.97, 0.97),
                  weights=w, segs=8, rings=3)
    ellipsoid(hb, wpos(n, u, v, -1.2, 0, 0), 1.7, 1.7, 1.7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=14, rings=5)
    ellipsoid(hb, wpos(n, u, v, -2.4, 0, 0), 0.78, 0.78, 0.78, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=4)


def build_weapon_orb(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    _wand_handle(hb, w, 11.5, [2.2, 6.4, 10.2], 12.4, 2.2)
    # filigree claw cradle: six gold ribs rising from the shaft and curling around a large crystal orb
    for k in range(6):
        a = TAU * k / 6 + 0.25
        cu, cv = math.cos(a), math.sin(a)
        pr = [wpos(n, u, v, 10.8, cu * 1.4, cv * 1.4), wpos(n, u, v, 14.2, cu * 3.7, cv * 3.7),
              wpos(n, u, v, 18.4, cu * 4.3, cv * 4.3), wpos(n, u, v, 21.8, cu * 3.4, cv * 3.4),
              wpos(n, u, v, 24.4, cu * 1.7, cv * 1.7)]
        tube(hb, pr, [1.1, 0.98, 0.92, 0.78, 0.52], 8, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.5)
        # pearl bead on each claw knee
        ellipsoid(hb, wpos(n, u, v, 19.2, cu * 4.7, cv * 4.7), 0.6, 0.6, 0.6, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96),
                  weights=w, segs=10, rings=4)
    # the orb: large faceted crystal sphere with an inner glow core and a halo ring
    orb_c = wpos(n, u, v, 19.6, 0, 0)
    ellipsoid(hb, orb_c, 5.2, 5.2, 5.2, 'WeaponGem', 'gem', col=(0.94, 0.94, 0.94), weights=w, segs=22, rings=11)
    ellipsoid(hb, (orb_c[0], orb_c[1], orb_c[2] + 2.4), 2.6, 2.6, 2.6, 'WeaponGem', 'gem', col=(1.0, 1.0, 1.0), weights=w,
              segs=16, rings=7)
    halo = []
    for i in range(22):
        a = TAU * i / 22
        halo.append(wpos(n, u, v, 19.6, 6.0 * math.cos(a), 6.0 * math.sin(a)))
    closed_tube(hb, halo, [(0.55, 0.5)], 8, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
                ref=wvec(n, u, v, 0, 0, 1), uv_v=0.3)
    for k in range(4):
        a = TAU * k / 4 + 0.5
        ellipsoid(hb, wpos(n, u, v, 19.6, 6.0 * math.cos(a), 6.0 * math.sin(a)), 0.7, 0.7, 0.7, 'WeaponGem', 'gem',
                  col=(0.97, 0.97, 0.97), weights=w, segs=10, rings=4)


def build_weapon_staff(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    # long wooden shaft with a gentle taper
    shaft = [wpos(n, u, v, -9.5, 0, 0), wpos(n, u, v, 2.0, 0, 0), wpos(n, u, v, 22.0, 0, 0),
             wpos(n, u, v, 44.0, 0, 0), wpos(n, u, v, 60.5, 0, 0)]
    tube(hb, shaft, [(1.32, 1.42), (1.5, 1.6), (1.42, 1.5), (1.34, 1.42), (1.48, 1.58)], 12, 'WeaponWood', 'wood',
         col=(0.92, 0.88, 0.82), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=1.6)
    # leather grip wrap near the middle and brass collars along the shaft
    _wrap_path(hb, [wpos(n, u, v, -4.5, 0, 0), wpos(n, u, v, 6.5, 0, 0)], 1.55, 4.5, 0.4, 'DarkLeather', 'dark_leather',
               col=(0.88, 0.84, 0.78), weights=w, segs=7, npts=34, uv_v=0.9)
    for al in (-7.6, -1.4, 8.2, 20.4, 36.8, 48.6, 56.4):
        _axis_ring(hb, wpos(n, u, v, al, 0, 0), wvec(n, u, v, 1, 0, 0), 1.72 if al < 40 else 1.8, (0.6, 0.5),
                   'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, tube_segs=7, uv_v=0.3)
    # headpiece: carved crescent cradle of four metal prongs rising around the crystal
    for k in range(4):
        a = TAU * k / 4 + 0.45
        cu, cv = math.cos(a), math.sin(a)
        pr = [wpos(n, u, v, 60.2, cu * 1.9, cv * 1.9), wpos(n, u, v, 63.4, cu * 4.0, cv * 4.0),
              wpos(n, u, v, 67.6, cu * 5.4, cv * 5.4), wpos(n, u, v, 71.2, cu * 4.2, cv * 4.2),
              wpos(n, u, v, 73.2, cu * 1.6, cv * 1.6)]
        tube(hb, pr, [1.2, 1.05, 0.92, 0.7, 0.36], 9, 'WeaponMetal', 'metal', col=(0.96, 0.96, 0.96), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
        ellipsoid(hb, wpos(n, u, v, 67.9, cu * 5.1, cv * 5.1), 0.58, 0.58, 0.58, 'WeaponAccent', 'gold', col=(1, 1, 1),
                  weights=w, segs=10, rings=4)
    # crystal cluster cradled in the prongs
    ellipsoid(hb, wpos(n, u, v, 66.6, 0, 0), 4.3, 4.3, 4.3, 'WeaponGem', 'gem', col=(0.94, 0.94, 0.94), weights=w, segs=20, rings=10)
    ellipsoid(hb, wpos(n, u, v, 68.2, 0, 0), 2.4, 2.4, 2.4, 'WeaponGem', 'gem', col=(1.0, 1.0, 1.0), weights=w, segs=16, rings=7)
    # small side crystals orbiting the main one
    for k in range(4):
        a = TAU * k / 4 + 0.8
        cu, cv = math.cos(a), math.sin(a)
        ellipsoid(hb, wpos(n, u, v, 69.4, cu * 3.9, cv * 3.9), 1.05, 1.65, 1.05, 'WeaponGem', 'gem', col=(0.97, 0.97, 0.97),
                  weights=w, segs=12, rings=5)
    ellipsoid(hb, wpos(n, u, v, -11.0, 0, 0), 1.7, 1.7, 1.7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=14, rings=5)
    ellipsoid(hb, wpos(n, u, v, -12.1, 0, 0), 0.8, 0.8, 0.8, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=12, rings=4)


def build_weapon_tome(hb):
    """Grimoire held in the right hand: leather-bound book with brass corner fittings, spine ribs,
    a gem seal and a glowing rune page."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    # Book local frame: width along v (right at rest = upright in hand), thickness along u (front-back at rest).
    # Boards are extruded plates in the (along, right) plane... but the cover faces front (+u) and back (-u).
    # Cover outline: along = thickness offset (small), right = book width (-8.4 .. 8.4), and we lay the board in the (right, along)?
    # Simpler: lay the cover plate in the u-v plane (book face toward the viewer at rest), extruded along +-n.
    def book_plate(outline_uv, thickness, mat, cell, col, uv_u=1.0, uv_v=1.0, shade=1.0):
        """Plate lying in the u-v plane (normal along +-n), outline in (up, right)."""
        poly = list(outline_uv)
        if _signed_area(poly) < 0:
            poly.reverse()
        umin = min(p[0] for p in poly); umax = max(p[0] for p in poly)
        rmin = min(p[1] for p in poly); rmax = max(p[1] for p in poly)
        du = max(1e-6, umax - umin); dr = max(1e-6, rmax - rmin)
        front = []; back = []
        for (uu0, rr0) in poly:
            fu = (uu0 - umin) / du * uv_u
            fv = (rr0 - rmin) / dr * uv_v
            front.append(hb.vert(wpos(n, u, v, thickness, uu0, rr0), cell, fu, fv, mul_col(col, shade), mat, weights=w))
            back.append(hb.vert(wpos(n, u, v, -thickness, uu0, rr0), cell, fu, fv, mul_col(col, shade * 0.9), mat, weights=w))
        tris = _triangulate_2d(poly)
        for (i, j, k2) in tris:
            # CCW in (up, right) has normal u x v = n: front (+n) needs CCW, back reversed
            hb.tri(front[i], front[j], front[k2])
            hb.tri(back[i], back[k2], back[j])
        m = len(poly)
        for i in range(m):
            j2 = (i + 1) % m
            hb.tri(front[i], back[i], back[j2])
            hb.tri(front[i], back[j2], front[j2])

    # cover boards (front and back slabs) shaped like a bound grimoire: rounded corners, spine on the -right side
    def cover_outline(half_w=7.2, half_h=9.2, spine_r=1.4):
        # (up, right): right runs from -half_w to +half_w, up from -half_h to +half_h
        pts = [(-half_h + spine_r, -half_w + 0.0), (-half_h, -half_w + spine_r + 1.2), (-half_h, half_w - 0.9),
               (-half_h + 0.9, half_w), (half_h - 0.9, half_w), (half_h, half_w - 0.9), (half_h, -half_w + spine_r + 1.2),
               (half_h - spine_r, -half_w + 0.0), (half_h - spine_r, -half_w - 0.8), (half_h * 0.5, -half_w - 1.2),
               (0, -half_w - 1.4), (-half_h * 0.5, -half_w - 1.2), (-half_h + spine_r, -half_w - 0.8)]
        return pts

    cover = cover_outline(7.0, 9.0, 1.2)
    book_plate(cover, 1.1, 'QuiverLeather', 'leather', (0.92, 0.88, 0.8), uv_u=1.0, uv_v=1.2, shade=1.0)
    # raised spine tube along the left (right = -7.6) edge
    spine_pts = [wpos(n, u, v, 0.0, -8.6, -7.8), wpos(n, u, v, 0.0, -3.0, -7.8), wpos(n, u, v, 0.0, 0.0, -7.8),
                 wpos(n, u, v, 0.0, 3.0, -7.8), wpos(n, u, v, 0.0, 8.6, -7.8)]
    tube(hb, spine_pts, [(1.5, 1.25)] * 5, 12, 'QuiverLeather', 'leather', col=(0.78, 0.74, 0.68), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.8)
    # spine ribs (gold bands wrapping the spine at intervals)
    for up in (-5.4, 0.0, 5.4):
        band = []
        for i in range(10):
            a = TAU * i / 10
            band.append(wpos(n, u, v, 1.35 * math.cos(a), up, -7.8 + 0.82 * math.sin(a)))
        closed_tube(hb, band, [(0.52, 0.44)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
                    ref=wvec(n, u, v, 0, 0, 1), uv_v=0.25)
    # brass corner fittings on the front cover
    for (uu0, rr0) in ((6.9, 6.1), (6.9, -4.2), (-6.9, 6.1), (-6.9, -4.2)):
        ellipsoid(hb, wpos(n, u, v, 1.45, uu0, rr0), 1.05, 1.15, 0.95, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
                  segs=10, rings=4)
    # brass clasp plates across the cover edges
    for up in (-6.6, 6.6):
        tube(hb, [wpos(n, u, v, 1.4, up, -4.6), wpos(n, u, v, 1.4, up, 0.0), wpos(n, u, v, 1.4, up, 4.6)],
             [(0.45, 0.72), (0.5, 0.8), (0.45, 0.72)], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.3)
    # center seal: gold oval with gem
    ellipsoid(hb, wpos(n, u, v, 1.55, 0.0, 0.6), 3.2, 4.1, 1.1, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=18, rings=5)
    ellipsoid(hb, wpos(n, u, v, 1.9, 0.0, 0.6), 1.85, 2.5, 0.9, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=16, rings=5)
    ellipsoid(hb, wpos(n, u, v, 2.25, 0.0, 0.6), 0.8, 1.1, 0.5, 'WeaponGem', 'gem', col=(1.0, 1.0, 1.0), weights=w,
              segs=12, rings=4)
    # glowing rune page peeking from the top edge (a thin bright ribbon along the right edge)
    ribbon(hb, wpos(n, u, v, 0.6, 7.6, -6.6), wpos(n, u, v, 0.6, 7.6, 6.6), 0.62, 0.62, 0.3, 'WeaponGem', 'gem',
           col=(0.92, 0.92, 0.92), weights=w, normal=wvec(n, u, v, 1, 0, 0))
    # page block (cream paper edges) sandwiched between the boards
    ribbon(hb, wpos(n, u, v, 0.0, 8.2, -5.2), wpos(n, u, v, 0.0, 8.2, 5.2), 1.6, 1.6, 0.55, 'Cloth', 'cloth',
           col=(0.96, 0.93, 0.86), weights=w, normal=wvec(n, u, v, 0, 1, 0))


# ---------------------------------------------------------------------
#  Bows & arrows
# ---------------------------------------------------------------------
def build_weapon_bow(hb, kind):
    """Recurved wooden bow held in the right hand: limb axis is u, the belly bows toward +n and
    the riser thickness lies along v. Horn knocks with gems, carved limb ridges, leather riser wrap,
    gold limb bands and a taut bowstring."""
    n, u, v = weapon_frame()
    w = 'hand_R'

    def bp(a_n, a_u, a_v):
        return wpos(n, u, v, a_n, a_u, a_v)

    if kind == 'short':
        limb_len = 22.0
        belly = 6.6
        thickness = 2.0
    elif kind == 'long':
        limb_len = 32.0
        belly = 8.4
        thickness = 2.2
    else:  # storm
        limb_len = 34.0
        belly = 9.2
        thickness = 2.3

    belly_ref = wvec(n, u, v, 0, 0, 1)  # thickness axis

    def bow_path(side):
        pts = []
        rads = []
        pts.append(bp(0.0, 0.0, 0.0)); rads.append((thickness * 1.55, thickness * 2.0))
        pts.append(bp(belly * 0.22, side * limb_len * 0.10, 0.0)); rads.append((thickness * 1.4, thickness * 1.85))
        pts.append(bp(belly * 0.62, side * limb_len * 0.22, 0.0)); rads.append((thickness * 1.24, thickness * 1.62))
        pts.append(bp(belly * 0.94, side * limb_len * 0.40, 0.0)); rads.append((thickness * 1.08, thickness * 1.38))
        pts.append(bp(belly * 1.08, side * limb_len * 0.58, 0.0)); rads.append((thickness * 0.94, thickness * 1.12))
        pts.append(bp(belly * 1.12, side * limb_len * 0.74, 0.0)); rads.append((thickness * 0.8, thickness * 0.92))
        pts.append(bp(belly * 1.02, side * limb_len * 0.88, 0.0)); rads.append((thickness * 0.66, thickness * 0.74))
        pts.append(bp(belly * 0.78, side * limb_len * 0.98, 0.0)); rads.append((thickness * 0.5, thickness * 0.58))
        pts.append(bp(belly * 0.48, side * limb_len * 1.03, 0.0)); rads.append((thickness * 0.44, thickness * 0.48))
        return pts, rads

    for side in (1, -1):
        pts, rads = bow_path(side)
        tube(hb, pts, rads, 12, 'BowWood', 'wood', col=(0.92, 0.88, 0.82), weights=w, ref=belly_ref,
             cap_start=False, cap_end='round', uv_v=1.2)
        # carved limb band near the mid-limb
        mid = [bp(belly * 0.88, side * limb_len * 0.36, 0.0), bp(belly * 0.98, side * limb_len * 0.44, 0.0),
               bp(belly * 1.06, side * limb_len * 0.52, 0.0)]
        tube(hb, mid, [(thickness * 1.18, thickness * 1.46), (thickness * 1.22, thickness * 1.5),
                       (thickness * 1.14, thickness * 1.42)], 10, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=belly_ref, cap_start='round', cap_end='round', uv_v=0.4)
        # horn knock at the limb tip with a gem
        tip_pt = bp(belly * 0.48, side * limb_len * 1.02, 0.0)
        ellipsoid(hb, tip_pt, 1.28, 1.4, 1.1, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=14, rings=5)
        ellipsoid(hb, bp(belly * 0.48, side * (limb_len + 0.72), 0.0), 0.7, 0.74, 0.66, 'WeaponGem', 'gem',
                  col=(0.95, 0.95, 0.95), weights=w, segs=10, rings=4)
        for frac in (0.2, 0.34, 0.70, 0.84):
            px = bp(belly * (0.18 + 0.9 * frac), side * limb_len * (0.12 + 0.86 * frac), 0.0)
            ellipsoid(hb, px, 0.66, 0.72, 0.62, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=10, rings=4)

    # riser: leather grip wrap and brass bands
    _wrap_path(hb, [bp(0.0, -limb_len * 0.10, 0.0), bp(0.0, limb_len * 0.10, 0.0)], thickness * 1.62, 2.0, 0.34,
               'DarkLeather', 'dark_leather', col=(0.86, 0.8, 0.72), weights=w, segs=7, npts=20, uv_v=0.9)
    for frac in (-0.11, 0.11):
        ring = []
        for i in range(14):
            a = TAU * i / 14
            ring.append(bp(thickness * 0.5 * math.cos(a), frac * limb_len, thickness * 1.9 * math.sin(a)))
        closed_tube(hb, ring, [(0.56, 0.48)], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=belly_ref, uv_v=0.25)

    # bowstring: taut line between the two limb tip knocks on the belly side
    top_tip = bp(belly * 0.48, limb_len * 1.02, 0.0)
    bot_tip = bp(belly * 0.48, -limb_len * 1.02, 0.0)
    mid_pts = [top_tip, bp(belly * 0.48 + 0.5, limb_len * 0.5, 0.0), bp(belly * 0.48 + 0.7, 0.0, 0.0),
               bp(belly * 0.48 + 0.5, -limb_len * 0.5, 0.0), bot_tip]
    tube(hb, mid_pts, [(0.48, 0.48), (0.44, 0.44), (0.52, 0.52), (0.44, 0.44), (0.48, 0.48)], 8, 'BowString', 'cloth',
         col=(0.94, 0.92, 0.88), weights=w, ref=wvec(n, u, v, 1, 0, 0), cap_start=True, cap_end=True, uv_v=0.6)

    if kind == 'storm':
        for side in (1, -1):
            ellipsoid(hb, bp(belly * 0.9, side * limb_len * 0.5, 0.0), 1.32, 1.5, 1.2, 'WeaponGem', 'gem',
                      col=(0.94, 0.94, 0.94), weights=w, segs=14, rings=6)
            # lightning prong curling from the gem
            pr = [bp(belly * 0.9, side * limb_len * 0.56, 0.0), bp(belly * 0.82, side * limb_len * 0.68, 0.0),
                  bp(belly * 0.6, side * limb_len * 0.76, 0.0)]
            tube(hb, pr, [0.7, 0.46, 0.2], 7, 'WeaponMetal', 'metal', col=(0.95, 0.95, 0.95), weights=w,
                 ref=belly_ref, cap_start='round', cap_end='round', uv_v=0.4)
        ellipsoid(hb, bp(0.85, 0.0, 0.0), 1.9, 1.9, 1.6, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w, segs=16, rings=7)
        for k in range(4):
            a = TAU * k / 4 + 0.6
            ellipsoid(hb, bp(0.85 + 2.3 * math.cos(a), 0.0, 2.3 * math.sin(a)), 0.75, 0.75, 0.7, 'WeaponGem', 'gem',
                      col=(0.97, 0.97, 0.97), weights=w, segs=10, rings=4)
    if kind == 'long':
        for side in (1, -1):
            ellipsoid(hb, bp(belly * 0.94, side * limb_len * 0.68, 0.0), 1.25, 1.35, 1.05, 'WeaponAccent', 'gold',
                      col=(1, 1, 1), weights=w, segs=12, rings=5)
            ellipsoid(hb, bp(belly * 0.94, side * limb_len * 0.62, 0.0), 0.68, 0.7, 0.6, 'WeaponGem', 'gem',
                      col=(0.95, 0.95, 0.95), weights=w, segs=10, rings=4)


def build_weapon_bow_arrows(hb):
    """Spare arrows tucked along the bow limb at the grip: fletched shafts with nock beads."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    limb_len = 32.0  # longest bow so arrows stay inside the limb span for every bow kind
    for off in (-1.0, 1.0):
        a_n = 1.5
        a_v = 2.25 * off
        base = wpos(n, u, v, a_n, -limb_len * 0.62, a_v)
        tip = wpos(n, u, v, a_n, limb_len * 0.34, a_v)
        tube(hb, [base, tip], [(0.64, 0.64), (0.58, 0.58)], 8, 'BowWood', 'wood', col=(0.92, 0.88, 0.84), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end='round', uv_v=0.5)
        # arrowhead
        tube(hb, [tip, wpos(n, u, v, a_n, limb_len * 0.38, a_v)], [(0.55, 0.9), (0.04, 0.1)], 8, 'ArrowMetal', 'metal',
             col=(0.96, 0.96, 0.96), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=False, cap_end='round', uv_v=0.3)
        # nock bead at the tail
        ellipsoid(hb, wpos(n, u, v, a_n, -limb_len * 0.60, a_v), 0.5, 0.6, 0.5, 'ArrowMetal', 'metal',
                  col=(0.92, 0.92, 0.92), weights=w, segs=10, rings=4)
        # 3-vane fletching near the tail
        for fi in range(3):
            a = TAU * fi / 3 + 0.5
            cu, cv = math.cos(a), math.sin(a)
            v0 = wpos(n, u, v, a_n + cu * 1.35, -limb_len * 0.66, a_v + cv * 1.35)
            v1 = wpos(n, u, v, a_n + cu * 2.3, -limb_len * 0.52, a_v + cv * 2.3)
            v2 = wpos(n, u, v, a_n + cu * 1.6, -limb_len * 0.40, a_v + cv * 1.6)
            tube(hb, [v0, v1, v2], [(0.36, 0.18), (0.52, 0.22), (0.4, 0.16)], 6, 'ArrowMetal', 'metal', col=(0.9, 0.9, 0.9),
                 weights=w, ref=wvec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)


# =====================================================================
#  Shields (skinned to forearm_L; authored in the left-forearm rest frame)
# =====================================================================
def shield_frame():
    """Basis for a shield strapped to the left forearm.
    n: forearm_L rest direction (outward-down) -> becomes forward when the arm is raised.
    u: preimage of world up (forward at rest); v: preimage of world right (+x)."""
    h = Vector((-25.8, 101.0, -1.0))
    t = Vector((-28.2, 76.0, 1.5))
    n = (t - h).normalized()
    for_ = Vector((0.0, 0.0, 1.0))
    u = for_ - n * for_.dot(for_)
    u.normalize()
    v = n.cross(u)
    v.normalize()
    return n, u, v


SHIELD_CENTER = Vector((-26.4, 78.5, 2.0))


def spos(n, u, v, along, up, right):
    p = SHIELD_CENTER + n * along + u * up + v * right
    return (p.x, p.y, p.z)


def svec(n, u, v, along, up, right):
    d = n * along + u * up + v * right
    return (d.x, d.y, d.z)


def _disc(hb, n, u, v, along, cu, cv, radius, depth, mat, cell, col=(1, 1, 1), weights='forearm_L',
          segs=20, rings=6):
    """Ellipsoid-like disc lying in the (u, v) shield plane, bulging along +n.
    radius spans the plane; depth spans +-n."""
    rows = []
    for ri in range(1, rings):
        lat = -math.pi / 2 + (ri / rings) * math.pi
        an = along + depth * math.sin(lat)
        rr = radius * math.cos(lat)
        row = []
        for j in range(segs + 1):
            a = TAU * (j % segs) / segs
            p = spos(n, u, v, an, cu + rr * math.cos(a), cv + rr * math.sin(a))
            row.append(hb.vert(p, cell, (j / segs) * 1.0, (ri / rings), col, mat, weights))
        rows.append(row)
    bi = hb.vert(spos(n, u, v, along - depth, cu, cv), cell, 0.5, 0.0, col, mat, weights)
    for j in range(segs):
        hb.tri(bi, rows[0][j + 1], rows[0][j])
    for k in range(len(rows) - 1):
        for j in range(segs):
            a = rows[k][j]; b = rows[k][j + 1]; d = rows[k + 1][j]; c = rows[k + 1][j + 1]
            hb.tri(a, c, d)
            hb.tri(a, b, c)
    ti = hb.vert(spos(n, u, v, along + depth, cu, cv), cell, 0.5, 1.0, col, mat, weights)
    last = rows[-1]
    for j in range(segs):
        hb.tri(ti, last[j], last[j + 1])


def _shield_dome(hb, n, u, v, w, R, bulge_scale=1.0, kite=False, segs=28, mat='ShieldPlate', cell='plate'):
    """Domed shield plate with outward-facing smooth shading (rim -> centre rings advancing +n).
    Ring order is +v angular around +n, so the loft winding is flipped for outward normals."""
    rings_data = [(0.985, 0.12), (0.93, 0.85), (0.80, 1.9), (0.60, 2.9), (0.34, 3.5), (0.10, 3.85)]
    rows = []

    def shape(a):
        ca = math.cos(a); sa = math.sin(a)
        if kite:
            # taper toward the bottom (-u): narrow lower half, pointed crown at the top
            lower = max(0.0, -ca)
            wid = 1.0 - 0.34 * lower * abs(ca) * 0.9
            top = max(0.0, ca)
            wid_t = 1.0 + 0.06 * top * top
            wid = wid * wid_t
        else:
            wid = 1.0
        return ca, sa * wid

    for frac, bulge in rings_data:
        row = []
        for j in range(segs):
            a = TAU * j / segs
            ca, sa = shape(a)
            up = frac * R * ca
            rt = frac * R * sa
            # slight crown bulge for kite top
            bg = bulge * bulge_scale
            row.append(hb.vert(spos(n, u, v, bg, up, rt), cell, (j / segs) * 1.2, frac * 1.1, (1.0, 1.0, 1.0), mat, w))
        rows.append(row)
    for k in range(len(rows) - 1):
        for j in range(segs):
            j2 = (j + 1) % segs
            a = rows[k][j]; b = rows[k][j2]; d = rows[k + 1][j]; c = rows[k + 1][j2]
            # outward winding (flipped loft winding)
            hb.tri(a, c, d)
            hb.tri(a, b, c)
    # centre cap facing +n
    ci = hb.vert(spos(n, u, v, 3.95 * bulge_scale, 0, 0), cell, 0.6, 1.1, (0.97, 0.97, 0.97), mat, w)
    last = rows[-1]
    for j in range(segs):
        hb.tri(ci, last[j], last[(j + 1) % segs])

    # outer rim wall (plate thickness) + rolled rim band
    rim_pts = []
    for j in range(segs):
        a = TAU * j / segs
        ca, sa = shape(a)
        rim_pts.append(spos(n, u, v, 0.10, (R + 1.05) * ca, (R + 1.05) * sa))
    closed_tube(hb, rim_pts, [(1.25, 1.0)], 8, mat, cell, col=(0.88, 0.88, 0.88), weights=w, uv_v=0.4)
    # gold rim trim tube around the circumference
    trim_pts = []
    for j in range(segs):
        a = TAU * j / segs
        ca, sa = shape(a)
        trim_pts.append(spos(n, u, v, 0.28, (R + 1.22) * ca, (R + 1.22) * sa))
    closed_tube(hb, trim_pts, [(0.92, 0.78)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w, uv_v=0.35)
    # rim studs
    for j in range(segs):
        a = TAU * j / segs
        ca, sa = shape(a)
        ellipsoid(hb, spos(n, u, v, 0.75, (R + 1.12) * ca, (R + 1.12) * sa), 0.52, 0.52, 0.46, 'ShieldTrim', 'gold',
                  col=(1, 1, 1), weights=w, segs=10, rings=4)

    # boss: layered gold disc (lying in the shield plane, facing +n) with rim ring, gem emblem and studs
    _disc(hb, n, u, v, 4.2 * bulge_scale, 0.0, 0.0, 4.5, 1.35, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
          segs=22, rings=8)
    # boss rim ring (plane perpendicular to +n at the boss centre)
    ring = []
    for j in range(20):
        a = TAU * j / 20
        ring.append(spos(n, u, v, 4.9 * bulge_scale, 4.02 * math.cos(a), 4.02 * math.sin(a)))
    closed_tube(hb, ring, [(0.68, 0.6)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w, uv_v=0.3)
    _disc(hb, n, u, v, 5.35 * bulge_scale, 0.0, 0.0, 2.7, 0.85, 'ShieldTrim', 'gold', col=(0.97, 0.97, 0.97),
          weights=w, segs=20, rings=7)
    _disc(hb, n, u, v, 5.92 * bulge_scale, 0.0, 0.0, 1.8, 0.72, 'ShieldEmblem', 'gem', col=(0.95, 0.95, 0.95),
          weights=w, segs=18, rings=6)
    _disc(hb, n, u, v, 6.35 * bulge_scale, 0.0, 0.0, 0.8, 0.55, 'ShieldEmblem', 'gem', col=(1.0, 1.0, 1.0),
          weights=w, segs=14, rings=5)
    for k in range(10):
        a = TAU * k / 10 + 0.3
        ellipsoid(hb, spos(n, u, v, 4.9 * bulge_scale, 4.05 * math.cos(a), 4.05 * math.sin(a)), 0.46, 0.46, 0.42,
                  'ShieldTrim', 'gold', col=(1, 1, 1), weights=w, segs=10, rings=4)


def build_shield_round(hb):
    """Round plated shield: domed plate with rolled gold rim, rim studs, layered boss with gem emblem
    and four radial gold filigree bands."""
    n, u, v = shield_frame()
    w = 'forearm_L'
    R = 13.2
    _shield_dome(hb, n, u, v, w, R, bulge_scale=1.0, kite=False, segs=28)
    # radial bands from the boss to the rim (four curved ribs hugging the dome)
    for k in range(4):
        a = TAU * k / 4 + 0.78
        ca, sa = math.cos(a), math.sin(a)
        pts = [spos(n, u, v, 5.3, 4.1 * ca, 4.1 * sa), spos(n, u, v, 3.6, 6.4 * ca, 6.4 * sa),
               spos(n, u, v, 2.0, 9.2 * ca, 9.2 * sa), spos(n, u, v, 0.8, 11.9 * ca, 11.9 * sa)]
        tube(hb, pts, [(0.9, 0.62), (0.86, 0.6), (0.76, 0.54), (0.62, 0.46)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1),
             weights=w, ref=svec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        # small gem beads midway along each band
        ellipsoid(hb, spos(n, u, v, 2.9, 7.4 * ca, 7.4 * sa), 0.62, 0.62, 0.5, 'ShieldEmblem', 'gem', col=(0.95, 0.95, 0.95),
                  weights=w, segs=10, rings=4)


def build_shield_kite(hb):
    """Kite shield: tapered domed plate with pointed crown, rolled gold rim, rim studs, layered boss
    with gem emblem, a gold keel ridge running the height and crossed filigree arcs."""
    n, u, v = shield_frame()
    w = 'forearm_L'
    R = 13.8
    _shield_dome(hb, n, u, v, w, R, bulge_scale=1.0, kite=True, segs=28)

    # keel ridge running from the boss up to the crown and down to the point
    keel_up = [spos(n, u, v, 5.1, 3.4, 0.0), spos(n, u, v, 3.3, 6.4, 0.0), spos(n, u, v, 1.7, 9.8, 0.0),
               spos(n, u, v, 0.62, 13.3, 0.0)]
    tube(hb, keel_up, [(0.86, 0.72), (0.8, 0.68), (0.7, 0.6), (0.5, 0.44)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1),
         weights=w, ref=svec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    keel_dn = [spos(n, u, v, 5.1, -3.4, 0.0), spos(n, u, v, 3.3, -6.2, 0.0), spos(n, u, v, 1.9, -9.4, 0.0),
               spos(n, u, v, 0.9, -12.2, 0.0)]
    tube(hb, keel_dn, [(0.86, 0.72), (0.8, 0.68), (0.7, 0.6), (0.52, 0.44)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1),
         weights=w, ref=svec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
    ellipsoid(hb, spos(n, u, v, 1.2, 12.3, 0.0), 0.85, 0.95, 0.7, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=4)
    ellipsoid(hb, spos(n, u, v, 1.4, -11.3, 0.0), 0.85, 0.95, 0.7, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=4)
    # crossed filigree arcs sweeping from the boss to the rim (left/right wings)
    for sgn in (-1, 1):
        arc = [spos(n, u, v, 5.3, 1.4 * sgn, 3.2), spos(n, u, v, 3.8, 3.4 * sgn, 6.6), spos(n, u, v, 2.2, 5.4 * sgn, 9.4),
               spos(n, u, v, 1.0, 8.6 * sgn, 10.4), spos(n, u, v, 0.7, 11.4 * sgn, 6.8)]
        tube(hb, arc, [(0.82, 0.66), (0.8, 0.64), (0.74, 0.6), (0.68, 0.54), (0.6, 0.5)], 8, 'ShieldTrim', 'gold',
             col=(1, 1, 1), weights=w, ref=svec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.5)
        for (al, up, rt) in ((2.9, 4.6 * sgn, 8.0), (0.95, 10.2 * sgn, 8.4)):
            ellipsoid(hb, spos(n, u, v, al, up, rt), 0.64, 0.64, 0.5, 'ShieldEmblem', 'gem', col=(0.95, 0.95, 0.95),
                      weights=w, segs=10, rings=4)



# =====================================================================
#  Animation clips (analytic cycles + keyed one-shots)
# =====================================================================
FPS = 30
CLIP_FRAMES = {
    'Idle': 60, 'Walk': 30, 'Run': 20, 'Melee': 14, 'Cast': 14,
    'Bow': 14, 'Hit': 8, 'Death': 15,
}
CLIP_LOOP = {'Idle': True, 'Walk': True, 'Run': True}


def _stance_legs(p, knee=17.0, thigh=-9.0, foot=-8.0, spread=3.0):
    for s, side in ((1, 'R'), (-1, 'L')):
        p.rot('thigh_' + side, AX_RIGHT, thigh)
        p.rot('thigh_' + side, AX_FWD, s * spread)
        p.rot('shin_' + side, AX_RIGHT, knee)
        p.rot('foot_' + side, AX_RIGHT, foot)


def _arms_guard(p, breathe=0.0, sway=0.0, right_scale=1.0, left_scale=1.0):
    p.rot('upperarm_R', AX_RIGHT, -28 + 2.5 * breathe)
    p.rot('upperarm_R', AX_FWD, 10 + 1.5 * sway)
    p.rot('forearm_R', AX_RIGHT, -62 + 3.0 * breathe)
    p.rot('hand_R', AX_RIGHT, -24 + 2.0 * breathe)
    p.rot('hand_R', AX_FWD, -8)
    p.rot('upperarm_L', AX_RIGHT, -13 + 2.0 * breathe)
    p.rot('upperarm_L', AX_FWD, -10 + 1.0 * sway)
    p.rot('forearm_L', AX_RIGHT, -40 + 2.5 * breathe)
    p.rot('forearm_L', AX_FWD, 4)
    p.rot('hand_L', AX_RIGHT, -6 + 1.5 * breathe)


def pose_idle(u):
    ph = TAU * u
    breathe = math.sin(ph)
    sway = math.sin(ph + 0.6)
    p = Pose()
    _stance_legs(p, knee=17 + 0.5 * breathe, thigh=-9 + 0.6 * breathe, foot=-8, spread=3.0)
    p.rot('hips', AX_RIGHT, 2.0 + 0.8 * breathe)
    p.rot('spine', AX_RIGHT, 3.5 + 1.6 * breathe)
    p.rot('chest', AX_RIGHT, 2.0 + 2.2 * breathe)
    p.rot('chest', AX_UP, 1.5 * sway)
    p.rot('neck', AX_RIGHT, -3.0 - 1.0 * breathe)
    p.rot('head', AX_RIGHT, -5.0 - 1.2 * breathe)
    p.rot('head', AX_UP, -3.0 + 3.0 * sway)
    _arms_guard(p, breathe=breathe, sway=sway)
    p.loc = (0.0, -1.6 + 0.7 * breathe, 0.0)
    return p


def pose_walk(u):
    ph = TAU * u
    s = math.sin(ph)
    c = math.cos(ph)
    p = Pose()
    thR = -28 * s
    thL = 28 * s
    knR = 10 + 32 * clamp01(0.45 - 0.6 * s)
    knL = 10 + 32 * clamp01(0.45 + 0.6 * s)
    foot_R = -0.55 * (thR + knR) + 3.0
    foot_L = -0.55 * (thL + knL) + 3.0
    p.rot('thigh_R', AX_RIGHT, thR)
    p.rot('thigh_R', AX_FWD, 2.5)
    p.rot('shin_R', AX_RIGHT, knR)
    p.rot('foot_R', AX_RIGHT, foot_R)
    p.rot('thigh_L', AX_RIGHT, thL)
    p.rot('thigh_L', AX_FWD, -2.5)
    p.rot('shin_L', AX_RIGHT, knL)
    p.rot('foot_L', AX_RIGHT, foot_L)
    p.rot('hips', AX_RIGHT, 4.0)
    p.rot('hips', AX_UP, -7.0 * s)
    p.rot('hips', AX_FWD, -2.5 * c)
    p.rot('spine', AX_RIGHT, 7.0 + 1.0 * c)
    p.rot('chest', AX_RIGHT, 3.0)
    p.rot('chest', AX_UP, 10.0 * s)
    p.rot('neck', AX_RIGHT, -5.0)
    p.rot('head', AX_RIGHT, -5.0)
    p.rot('head', AX_UP, -5.0 * s)
    # arms swing opposite to legs
    p.rot('upperarm_R', AX_RIGHT, -25 + 12.0 * s)
    p.rot('upperarm_R', AX_FWD, 9 + 1.5 * c)
    p.rot('forearm_R', AX_RIGHT, -78 - 6.0 * s)
    p.rot('hand_R', AX_RIGHT, -8 - 2.0 * s)
    p.rot('hand_R', AX_FWD, -6)
    p.rot('upperarm_L', AX_RIGHT, -16 - 13.0 * s)
    p.rot('upperarm_L', AX_FWD, 7 + 1.0 * c)
    p.rot('forearm_L', AX_RIGHT, -70 + 4.0 * s)
    p.rot('forearm_L', AX_FWD, 6)
    p.rot('hand_L', AX_RIGHT, -6)
    p.loc = (-1.6 * c, -2.2 + 1.8 * c * c * 1.0 - 1.4 * c, 0.0)
    return p


def pose_run(u):
    ph = TAU * u
    s = math.sin(ph)
    c = math.cos(ph)
    p = Pose()
    thR = -44 * s - 10
    thL = 44 * s - 10
    knR = 14 + 58 * clamp01(0.44 - 0.6 * s)
    knL = 14 + 58 * clamp01(0.44 + 0.6 * s)
    foot_R = -0.42 * (thR + knR) + 10.0
    foot_L = -0.42 * (thL + knL) + 10.0
    p.rot('thigh_R', AX_RIGHT, thR)
    p.rot('thigh_R', AX_FWD, 3.5)
    p.rot('shin_R', AX_RIGHT, knR)
    p.rot('foot_R', AX_RIGHT, foot_R)
    p.rot('thigh_L', AX_RIGHT, thL)
    p.rot('thigh_L', AX_FWD, -3.5)
    p.rot('shin_L', AX_RIGHT, knL)
    p.rot('foot_L', AX_RIGHT, foot_L)
    p.rot('hips', AX_RIGHT, 10.0)
    p.rot('hips', AX_UP, -11.0 * s)
    p.rot('hips', AX_FWD, -4.0 * c)
    p.rot('spine', AX_RIGHT, 10.0 + 1.5 * c)
    p.rot('chest', AX_RIGHT, 4.0)
    p.rot('chest', AX_UP, 15.0 * s)
    p.rot('neck', AX_RIGHT, -7.0)
    p.rot('head', AX_RIGHT, -9.0)
    p.rot('head', AX_UP, -7.0 * s)
    p.rot('upperarm_R', AX_RIGHT, -36 + 20.0 * s)
    p.rot('upperarm_R', AX_FWD, 12 + 2.0 * c)
    p.rot('forearm_R', AX_RIGHT, -84 - 9.0 * s)
    p.rot('hand_R', AX_RIGHT, -8 - 3.0 * s)
    p.rot('hand_R', AX_FWD, -6)
    p.rot('upperarm_L', AX_RIGHT, -24 - 24.0 * s)
    p.rot('upperarm_L', AX_FWD, 9 + 2.0 * c)
    p.rot('forearm_L', AX_RIGHT, -70 + 8.0 * s)
    p.rot('forearm_L', AX_FWD, 7)
    p.rot('hand_L', AX_RIGHT, -6)
    p.loc = (-2.2 * c, -3.8 + 3.0 * c * c - 2.2 * c, 0.0)
    return p


class Timeline:
    def __init__(self, keys, duration):
        self.keys = keys
        self.duration = duration

    def sample(self, t):
        t = min(max(t, 0.0), self.duration)
        ks = self.keys
        for i in range(len(ks) - 1):
            t0, p0 = ks[i]
            t1, p1 = ks[i + 1]
            if t <= t1:
                u = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
                u = clamp01(u)
                if i > 0 and u < 0.5:
                    # ease through intermediate keys only when the segment is short
                    u = u
                return p0.blend(p1, u * u * (3 - 2 * u) if (t1 - t0) < self.duration else u)
        return ks[-1][1]


def _melee_keys():
    dur = 14.0 / FPS  # 0.4667 s

    def guard():
        p = Pose()
        _stance_legs(p, knee=17, thigh=-9, foot=-8, spread=3.0)
        p.rot('hips', AX_RIGHT, 2.0)
        p.rot('spine', AX_RIGHT, 3.5)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('head', AX_RIGHT, -4.0)
        _arms_guard(p)
        p.loc = (0.0, -1.6, 0.0)
        return p

    def windup():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -10)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 20)
        p.rot('foot_R', AX_RIGHT, -8)
        p.rot('thigh_L', AX_RIGHT, -8)
        p.rot('thigh_L', AX_FWD, -4)
        p.rot('shin_L', AX_RIGHT, 24)
        p.rot('foot_L', AX_RIGHT, -10)
        p.rot('hips', AX_RIGHT, 3.0)
        p.rot('hips', AX_UP, 9.0)          # torso twists to the right
        p.rot('spine', AX_RIGHT, 4.0)
        p.rot('spine', AX_UP, 8.0)
        p.rot('chest', AX_RIGHT, 0.0)
        p.rot('chest', AX_UP, 8.0)
        p.rot('neck', AX_RIGHT, -3.0)
        p.rot('head', AX_UP, -4.0)
        # right arm raised up and back over the shoulder
        p.rot('upperarm_R', AX_RIGHT, -95)
        p.rot('upperarm_R', AX_FWD, 24)
        p.rot('upperarm_R', AX_UP, -8)
        p.rot('forearm_R', AX_RIGHT, -40)
        p.rot('forearm_R', AX_FWD, -10)
        p.rot('hand_R', AX_RIGHT, -12)
        p.rot('hand_R', AX_FWD, -10)
        # left arm forward for balance
        p.rot('upperarm_L', AX_RIGHT, -36)
        p.rot('upperarm_L', AX_FWD, 14)
        p.rot('forearm_L', AX_RIGHT, -68)
        p.rot('forearm_L', AX_FWD, 6)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (0.0, -2.4, 0.0)
        return p

    def strike():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -24)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 30)
        p.rot('foot_R', AX_RIGHT, -8)
        p.rot('thigh_L', AX_RIGHT, 10)
        p.rot('thigh_L', AX_FWD, -4)
        p.rot('shin_L', AX_RIGHT, 16)
        p.rot('foot_L', AX_RIGHT, -18)
        p.rot('hips', AX_RIGHT, 7.0)
        p.rot('hips', AX_UP, -12.0)        # torso swings to the left
        p.rot('spine', AX_RIGHT, 11.0)
        p.rot('spine', AX_UP, -10.0)
        p.rot('chest', AX_RIGHT, 4.0)
        p.rot('chest', AX_UP, -12.0)
        p.rot('neck', AX_RIGHT, -4.0)
        p.rot('head', AX_UP, 6.0)
        p.rot('head', AX_RIGHT, -4.0)
        # right arm swings down and across the body to the left
        p.rot('upperarm_R', AX_RIGHT, -24)
        p.rot('upperarm_R', AX_FWD, -16)
        p.rot('upperarm_R', AX_UP, 8)
        p.rot('forearm_R', AX_RIGHT, -68)
        p.rot('forearm_R', AX_FWD, -12)
        p.rot('hand_R', AX_RIGHT, -6)
        p.rot('hand_R', AX_FWD, -14)
        p.rot('upperarm_L', AX_RIGHT, -18)
        p.rot('upperarm_L', AX_FWD, -14)
        p.rot('forearm_L', AX_RIGHT, -52)
        p.rot('forearm_L', AX_FWD, 4)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (0.0, -3.6, 4.5)
        return p

    def follow():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -18)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 26)
        p.rot('foot_R', AX_RIGHT, -8)
        p.rot('thigh_L', AX_RIGHT, 4)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 22)
        p.rot('foot_L', AX_RIGHT, -14)
        p.rot('hips', AX_RIGHT, 5.0)
        p.rot('hips', AX_UP, -10.0)
        p.rot('spine', AX_RIGHT, 8.0)
        p.rot('spine', AX_UP, -8.0)
        p.rot('chest', AX_UP, -8.0)
        p.rot('neck', AX_RIGHT, -3.0)
        p.rot('head', AX_UP, 4.0)
        p.rot('upperarm_R', AX_RIGHT, -8)
        p.rot('upperarm_R', AX_FWD, -20)
        p.rot('forearm_R', AX_RIGHT, -50)
        p.rot('forearm_R', AX_FWD, -8)
        p.rot('hand_R', AX_RIGHT, -4)
        p.rot('hand_R', AX_FWD, -10)
        p.rot('upperarm_L', AX_RIGHT, -16)
        p.rot('upperarm_L', AX_FWD, -12)
        p.rot('forearm_L', AX_RIGHT, -48)
        p.rot('forearm_L', AX_FWD, 4)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (0.0, -3.0, 3.2)
        return p

    g = guard()
    return Timeline([(0.0, g), (0.105, windup()), (0.235, strike()), (0.315, follow()), (dur, g)], dur)


def _cast_keys():
    dur = 14.0 / FPS

    def guard():
        p = Pose()
        _stance_legs(p, knee=17, thigh=-9, foot=-8, spread=3.0)
        p.rot('hips', AX_RIGHT, 2.0)
        p.rot('spine', AX_RIGHT, 3.5)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('head', AX_RIGHT, -4.0)
        _arms_guard(p)
        p.loc = (0.0, -1.6, 0.0)
        return p

    def cast_raise():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -8)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 20)
        p.rot('foot_R', AX_RIGHT, -10)
        p.rot('thigh_L', AX_RIGHT, -6)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 18)
        p.rot('foot_L', AX_RIGHT, -9)
        p.rot('hips', AX_RIGHT, 1.0)
        p.rot('spine', AX_RIGHT, 0.0)
        p.rot('spine', AX_UP, -4.0)
        p.rot('chest', AX_RIGHT, -2.0)
        p.rot('neck', AX_RIGHT, -3.0)
        p.rot('head', AX_RIGHT, -2.0)
        # weapon hand rises forward and up, palm-forward incantation
        p.rot('upperarm_R', AX_RIGHT, -52)
        p.rot('upperarm_R', AX_FWD, 20)
        p.rot('forearm_R', AX_RIGHT, -70)
        p.rot('forearm_R', AX_FWD, 10)
        p.rot('hand_R', AX_RIGHT, -8)
        p.rot('hand_R', AX_FWD, -4)
        # shield arm slightly raised and opened
        p.rot('upperarm_L', AX_RIGHT, -24)
        p.rot('upperarm_L', AX_FWD, -14)
        p.rot('forearm_L', AX_RIGHT, -60)
        p.rot('forearm_L', AX_FWD, 4)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (0.0, -1.0, 0.0)
        return p

    def release():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -10)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 22)
        p.rot('foot_R', AX_RIGHT, -9)
        p.rot('thigh_L', AX_RIGHT, -4)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 16)
        p.rot('foot_L', AX_RIGHT, -8)
        p.rot('hips', AX_RIGHT, 3.0)
        p.rot('spine', AX_RIGHT, 8.0)
        p.rot('spine', AX_UP, -6.0)
        p.rot('chest', AX_RIGHT, 4.0)
        p.rot('chest', AX_UP, -4.0)
        p.rot('neck', AX_RIGHT, -4.0)
        p.rot('head', AX_RIGHT, -3.0)
        p.rot('head', AX_UP, 4.0)
        # weapon hand thrust forward
        p.rot('upperarm_R', AX_RIGHT, -68)
        p.rot('upperarm_R', AX_FWD, 20)
        p.rot('forearm_R', AX_RIGHT, -64)
        p.rot('forearm_R', AX_FWD, 8)
        p.rot('hand_R', AX_RIGHT, -4)
        p.rot('hand_R', AX_FWD, -6)
        # shield arm pulls back slightly
        p.rot('upperarm_L', AX_RIGHT, -16)
        p.rot('upperarm_L', AX_FWD, -4)
        p.rot('forearm_L', AX_RIGHT, -66)
        p.rot('forearm_L', AX_FWD, 6)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (0.0, -2.2, 3.5)
        return p

    g = guard()
    return Timeline([(0.0, g), (0.14, cast_raise()), (0.27, release()), (0.38, cast_raise()), (dur, g)], dur)


def _bow_keys():
    dur = 14.0 / FPS

    def guard():
        p = Pose()
        _stance_legs(p, knee=17, thigh=-9, foot=-8, spread=3.0)
        p.rot('hips', AX_RIGHT, 2.0)
        p.rot('spine', AX_RIGHT, 3.5)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('head', AX_RIGHT, -4.0)
        _arms_guard(p)
        p.loc = (0.0, -1.6, 0.0)
        return p

    def draw():
        p = Pose()
        # braced stance, left foot forward
        p.rot('thigh_R', AX_RIGHT, -6)
        p.rot('thigh_R', AX_FWD, 4)
        p.rot('shin_R', AX_RIGHT, 26)
        p.rot('foot_R', AX_RIGHT, -12)
        p.rot('thigh_L', AX_RIGHT, -24)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 32)
        p.rot('foot_L', AX_RIGHT, -8)
        p.rot('hips', AX_RIGHT, 4.0)
        p.rot('hips', AX_UP, -8.0)
        p.rot('spine', AX_RIGHT, 6.0)
        p.rot('spine', AX_UP, -5.0)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('chest', AX_UP, -8.0)
        p.rot('neck', AX_RIGHT, -4.0)
        p.rot('head', AX_UP, 5.0)
        p.rot('head', AX_RIGHT, -2.0)
        # bow arm extended forward
        p.rot('upperarm_R', AX_RIGHT, -86)
        p.rot('upperarm_R', AX_FWD, 12)
        p.rot('upperarm_R', AX_UP, -4)
        p.rot('forearm_R', AX_RIGHT, -10)
        p.rot('forearm_R', AX_FWD, 4)
        p.rot('hand_R', AX_RIGHT, -6)
        p.rot('hand_R', AX_FWD, -8)
        # draw arm pulls the string back to the cheek
        p.rot('upperarm_L', AX_RIGHT, -75)
        p.rot('upperarm_L', AX_UP, 45)
        p.rot('upperarm_L', AX_FWD, -8)
        p.rot('forearm_L', AX_RIGHT, -85)
        p.rot('forearm_L', AX_UP, 8)
        p.rot('hand_L', AX_RIGHT, -8)
        p.loc = (0.0, -2.4, 0.0)
        return p

    def release():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -4)
        p.rot('thigh_R', AX_FWD, 4)
        p.rot('shin_R', AX_RIGHT, 22)
        p.rot('foot_R', AX_RIGHT, -10)
        p.rot('thigh_L', AX_RIGHT, -22)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 28)
        p.rot('foot_L', AX_RIGHT, -8)
        p.rot('hips', AX_RIGHT, 4.0)
        p.rot('hips', AX_UP, -6.0)
        p.rot('spine', AX_RIGHT, 5.0)
        p.rot('spine', AX_UP, -3.0)
        p.rot('chest', AX_UP, -6.0)
        p.rot('neck', AX_RIGHT, -4.0)
        p.rot('head', AX_UP, 4.0)
        p.rot('upperarm_R', AX_RIGHT, -88)
        p.rot('upperarm_R', AX_FWD, 12)
        p.rot('upperarm_R', AX_UP, -4)
        p.rot('forearm_R', AX_RIGHT, -6)
        p.rot('forearm_R', AX_FWD, 4)
        p.rot('hand_R', AX_RIGHT, -4)
        p.rot('hand_R', AX_FWD, -8)
        # draw hand snaps back and out (released string)
        p.rot('upperarm_L', AX_RIGHT, -50)
        p.rot('upperarm_L', AX_UP, 28)
        p.rot('upperarm_L', AX_FWD, -12)
        p.rot('forearm_L', AX_RIGHT, -50)
        p.rot('forearm_L', AX_UP, 4)
        p.rot('hand_L', AX_RIGHT, -8)
        p.loc = (0.0, -1.8, 1.2)
        return p

    g = guard()
    return Timeline([(0.0, g), (0.12, draw()), (0.15, draw()), (0.235, release()), (0.33, draw()), (dur, g)], dur)


def _hit_keys():
    dur = 8.0 / FPS

    def guard():
        p = Pose()
        _stance_legs(p, knee=17, thigh=-9, foot=-8, spread=3.0)
        p.rot('hips', AX_RIGHT, 2.0)
        p.rot('spine', AX_RIGHT, 3.5)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('head', AX_RIGHT, -4.0)
        _arms_guard(p)
        p.loc = (0.0, -1.6, 0.0)
        return p

    def recoil():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -6)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 30)
        p.rot('foot_R', AX_RIGHT, -14)
        p.rot('thigh_L', AX_RIGHT, -2)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 28)
        p.rot('foot_L', AX_RIGHT, -13)
        p.rot('hips', AX_RIGHT, -8.0)
        p.rot('hips', AX_UP, 6.0)
        p.rot('spine', AX_RIGHT, -7.0)
        p.rot('spine', AX_FWD, 6.0)
        p.rot('chest', AX_RIGHT, -5.0)
        p.rot('chest', AX_UP, 6.0)
        p.rot('neck', AX_RIGHT, 4.0)
        p.rot('head', AX_RIGHT, 8.0)
        p.rot('head', AX_UP, -6.0)
        p.rot('upperarm_R', AX_RIGHT, -2)
        p.rot('upperarm_R', AX_FWD, 28)
        p.rot('forearm_R', AX_RIGHT, -64)
        p.rot('hand_R', AX_RIGHT, -6)
        p.rot('upperarm_L', AX_RIGHT, -4)
        p.rot('upperarm_L', AX_FWD, -20)
        p.rot('forearm_L', AX_RIGHT, -66)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (3.5, -4.0, -4.5)
        return p

    def settle():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -8)
        p.rot('thigh_R', AX_FWD, 3)
        p.rot('shin_R', AX_RIGHT, 24)
        p.rot('foot_R', AX_RIGHT, -11)
        p.rot('thigh_L', AX_RIGHT, -5)
        p.rot('thigh_L', AX_FWD, -3)
        p.rot('shin_L', AX_RIGHT, 22)
        p.rot('foot_L', AX_RIGHT, -10)
        p.rot('hips', AX_RIGHT, -1.0)
        p.rot('hips', AX_UP, 2.0)
        p.rot('spine', AX_RIGHT, 1.0)
        p.rot('chest', AX_RIGHT, 1.0)
        p.rot('head', AX_RIGHT, -2.0)
        p.rot('upperarm_R', AX_RIGHT, -14)
        p.rot('upperarm_R', AX_FWD, 16)
        p.rot('forearm_R', AX_RIGHT, -74)
        p.rot('hand_R', AX_RIGHT, -8)
        p.rot('upperarm_L', AX_RIGHT, -12)
        p.rot('upperarm_L', AX_FWD, -2)
        p.rot('forearm_L', AX_RIGHT, -68)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (1.2, -2.2, -1.6)
        return p

    g = guard()
    return Timeline([(0.0, g), (0.075, recoil()), (0.155, settle()), (dur, g)], dur)


def _death_keys():
    dur = 15.0 / FPS  # 0.5 s

    def guard():
        p = Pose()
        _stance_legs(p, knee=17, thigh=-9, foot=-8, spread=3.0)
        p.rot('hips', AX_RIGHT, 2.0)
        p.rot('spine', AX_RIGHT, 3.5)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('head', AX_RIGHT, -4.0)
        _arms_guard(p)
        p.loc = (0.0, -1.6, 0.0)
        return p

    def stagger():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -12)
        p.rot('thigh_R', AX_FWD, 4)
        p.rot('shin_R', AX_RIGHT, 28)
        p.rot('foot_R', AX_RIGHT, -10)
        p.rot('thigh_L', AX_RIGHT, -8)
        p.rot('thigh_L', AX_FWD, -4)
        p.rot('shin_L', AX_RIGHT, 24)
        p.rot('foot_L', AX_RIGHT, -9)
        p.rot('hips', AX_RIGHT, -6.0)
        p.rot('hips', AX_FWD, 5.0)
        p.rot('hips', AX_UP, 8.0)
        p.rot('spine', AX_RIGHT, -4.0)
        p.rot('chest', AX_RIGHT, -3.0)
        p.rot('neck', AX_RIGHT, 6.0)
        p.rot('head', AX_RIGHT, 8.0)
        p.rot('head', AX_UP, 8.0)
        p.rot('upperarm_R', AX_RIGHT, 2)
        p.rot('upperarm_R', AX_FWD, 26)
        p.rot('forearm_R', AX_RIGHT, -48)
        p.rot('hand_R', AX_RIGHT, -8)
        p.rot('upperarm_L', AX_RIGHT, 2)
        p.rot('upperarm_L', AX_FWD, -22)
        p.rot('forearm_L', AX_RIGHT, -50)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (0.8, -2.0, -2.0)
        return p

    def falling():
        p = Pose()
        p.rot('thigh_R', AX_RIGHT, -30)
        p.rot('thigh_R', AX_FWD, 5)
        p.rot('shin_R', AX_RIGHT, 58)
        p.rot('foot_R', AX_RIGHT, -16)
        p.rot('thigh_L', AX_RIGHT, -22)
        p.rot('thigh_L', AX_FWD, -5)
        p.rot('shin_L', AX_RIGHT, 52)
        p.rot('foot_L', AX_RIGHT, -14)
        p.rot('hips', AX_RIGHT, 42.0)
        p.rot('hips', AX_FWD, 9.0)
        p.rot('hips', AX_UP, 10.0)
        p.rot('cape', AX_RIGHT, -18.0)
        p.rot('spine', AX_RIGHT, 8.0)
        p.rot('chest', AX_RIGHT, 4.0)
        p.rot('neck', AX_RIGHT, 6.0)
        p.rot('head', AX_RIGHT, 8.0)
        p.rot('head', AX_UP, 6.0)
        p.rot('upperarm_R', AX_RIGHT, -14)
        p.rot('upperarm_R', AX_FWD, 28)
        p.rot('forearm_R', AX_RIGHT, -36)
        p.rot('hand_R', AX_RIGHT, -6)
        p.rot('upperarm_L', AX_RIGHT, -10)
        p.rot('upperarm_L', AX_FWD, -30)
        p.rot('forearm_L', AX_RIGHT, -38)
        p.rot('hand_L', AX_RIGHT, -6)
        p.loc = (2.4, -32.0, 3.2)
        return p

    def down():
        p = Pose()
        # collapsed prone on the ground: hips dropped, torso lying flat, legs trailing behind
        p.rot('thigh_R', AX_RIGHT, 0)
        p.rot('thigh_R', AX_FWD, 8)
        p.rot('shin_R', AX_RIGHT, 3)
        p.rot('foot_R', AX_RIGHT, -8)
        p.rot('thigh_L', AX_RIGHT, -2)
        p.rot('thigh_L', AX_FWD, -8)
        p.rot('shin_L', AX_RIGHT, 2)
        p.rot('foot_L', AX_RIGHT, -8)
        p.rot('hips', AX_RIGHT, 88.0)
        p.rot('hips', AX_FWD, 6.0)
        p.rot('hips', AX_UP, 8.0)
        p.rot('cape', AX_RIGHT, -14.0)
        p.rot('spine', AX_RIGHT, 4.0)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('neck', AX_RIGHT, 1.0)
        p.rot('head', AX_RIGHT, 2.0)
        p.rot('head', AX_UP, 14.0)
        p.rot('upperarm_R', AX_RIGHT, -12)
        p.rot('upperarm_R', AX_FWD, 30)
        p.rot('forearm_R', AX_RIGHT, 0)
        p.rot('forearm_R', AX_FWD, 4)
        p.rot('hand_R', AX_RIGHT, 2)
        p.rot('upperarm_L', AX_RIGHT, -12)
        p.rot('upperarm_L', AX_FWD, -30)
        p.rot('forearm_L', AX_RIGHT, 0)
        p.rot('forearm_L', AX_FWD, 4)
        p.rot('hand_L', AX_RIGHT, 2)
        p.loc = (3.2, -78.0, 5.0)
        return p

    g = guard()
    return Timeline([(0.0, g), (0.10, stagger()), (0.25, falling()), (0.40, down()), (dur, down())], dur)


CLIP_TIMELINES = {
    'Melee': _melee_keys(),
    'Cast': _cast_keys(),
    'Bow': _bow_keys(),
    'Hit': _hit_keys(),
    'Death': _death_keys(),
}


def clip_pose(name, u):
    """Sample the clip pose at normalized progress u in [0,1]."""
    if name == 'Idle':
        return pose_idle(u)
    if name == 'Walk':
        return pose_walk(u)
    if name == 'Run':
        return pose_run(u)
    tl = CLIP_TIMELINES[name]
    return tl.sample(u * tl.duration)


def create_action(bpy, arm_obj, name, frames):
    scene = bpy.context.scene
    scene.render.fps = FPS
    act = bpy.data.actions.new(name)
    arm_obj.animation_data.action = act
    prev_quats = {}
    prev_loc = None
    for f in range(frames + 1):
        u = f / frames
        pose = clip_pose(name, u)
        pose.apply(arm_obj)
        for bname in BONE_NAMES:
            pb = arm_obj.pose.bones[bname]
            q = pb.rotation_quaternion.copy()
            pq = prev_quats.get(bname)
            if pq is not None and pq.dot(q) < 0:
                q.negate()
                pb.rotation_quaternion = q
            prev_quats[bname] = q
            pb.keyframe_insert('rotation_quaternion', frame=f, group=bname)
        pb = arm_obj.pose.bones['hips']
        loc = pb.location.copy()
        if prev_loc is not None and loc.dot(prev_loc) < 0:
            loc.negate()
            pb.location = loc
        prev_loc = loc
        pb.keyframe_insert('location', frame=f, group='hips')
    arm_obj.animation_data.action = None
    return act


def bake_animations(bpy, arm_obj):
    arm_obj.animation_data_create()
    # clear any existing
    for tr in list(arm_obj.animation_data.nla_tracks):
        arm_obj.animation_data.nla_tracks.remove(tr)
    info = {}
    for name, frames in CLIP_FRAMES.items():
        act = create_action(bpy, arm_obj, name, frames)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, act)
        strip.name = name
        strip.action_frame_start = 0
        strip.action_frame_end = frames
        track.mute = False
        info[name] = {'frames': frames, 'fps': FPS, 'duration': frames / FPS,
                      'loop': bool(CLIP_LOOP.get(name, False))}
    # leave the rig in the rest pose for export/preview
    arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))
    bpy.context.scene.frame_set(0)
    return info


# =====================================================================
#  Blender objects, rig, export
# =====================================================================
def hex_to_rgb(hexstr):
    h = hexstr.lstrip('#')
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def make_materials(bpy, atlas_path, normal_path):
    img_alb = bpy.data.images.load(atlas_path)
    img_nrm = bpy.data.images.load(normal_path)
    img_nrm.colorspace_settings.name = 'Non-Color'
    mats = {}
    for name, info in MAT_INFO.items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        nodes = nt.nodes
        links = nt.links
        bsdf = nodes.get('Principled BSDF')
        bsdf.inputs['Roughness'].default_value = info['roughness']
        bsdf.inputs['Metallic'].default_value = 0.0
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = img_alb
        tex.interpolation = 'Linear'
        ntex = nodes.new('ShaderNodeTexImage')
        ntex.image = img_nrm
        ntex.interpolation = 'Linear'
        nmap = nodes.new('ShaderNodeNormalMap')
        nmap.inputs['Strength'].default_value = 1.0
        links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
        vc = nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        mul = nodes.new('ShaderNodeMixRGB')
        mul.blend_type = 'MULTIPLY'
        mul.inputs[0].default_value = 1.0
        links.new(tex.outputs['Color'], mul.inputs[1])
        links.new(vc.outputs['Color'], mul.inputs[2])
        tint = info['tint']
        if tint is not None:
            mul2 = nodes.new('ShaderNodeMixRGB')
            mul2.blend_type = 'MULTIPLY'
            mul2.inputs[0].default_value = 1.0
            rgb = hex_to_rgb(tint)
            mul2.inputs[2].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
            links.new(mul.outputs['Color'], mul2.inputs[1])
            links.new(mul2.outputs['Color'], bsdf.inputs['Base Color'])
        else:
            links.new(mul.outputs['Color'], bsdf.inputs['Base Color'])
        mat.use_backface_culling = False
        mats[name] = mat
    return mats


def _position_normals(hb):
    acc = {}
    for (a, b, c) in hb.tris:
        pa = Vector(hb.pos[a])
        pb = Vector(hb.pos[b])
        pc = Vector(hb.pos[c])
        n = (pb - pa).cross(pc - pa)
        for i in (a, b, c):
            p = hb.pos[i]
            key = (round(p[0], 3), round(p[1], 3), round(p[2], 3))
            if key in acc:
                acc[key] = acc[key] + n
            else:
                acc[key] = n.copy()
    out = []
    for i in range(len(hb.pos)):
        p = hb.pos[i]
        key = (round(p[0], 3), round(p[1], 3), round(p[2], 3))
        v = acc.get(key)
        if v is None or v.length < 1e-9:
            v = Vector((0, 0, 1))
        else:
            v = v.normalized()
        out.append((v.x, v.y, v.z))
    return out


def hb_to_object(bpy, hb, mats, arm_obj, scene):
    norms = _position_normals(hb)
    # MB -> Blender (x, y, z) = (MB.z, -MB.x, MB.y) is a reflection (det -1),
    # so reverse triangle winding to keep the MB-authored outward faces outward.
    verts_b = [(p[2], -p[0], p[1]) for p in hb.pos]
    tris_b = [(t[0], t[2], t[1]) for t in hb.tris]
    mesh = bpy.data.meshes.new(hb.name + 'Mesh')
    mesh.from_pydata(verts_b, [], tris_b)
    mesh.update(calc_edges=True)
    # materials in order of first use
    mat_names = []
    seen = {}
    for tri in hb.tris:
        mname = hb.mats[tri[0]]
        if mname not in seen:
            seen[mname] = len(mat_names)
            mat_names.append(mname)
    for mname in mat_names:
        mesh.materials.append(mats[mname])
    for pi, p in enumerate(mesh.polygons):
        p.use_smooth = True
        p.material_index = seen[hb.mats[hb.tris[pi][0]]]
    uv_layer = mesh.uv_layers.new(name='UVMap')
    loops = mesh.loops
    for p in mesh.polygons:
        for li in p.loop_indices:
            vi = loops[li].vertex_index
            uv = hb.uv[vi]
            uv_layer.data[li].uv = (uv[0], 1.0 - uv[1])
    colattr = mesh.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER')
    for p in mesh.polygons:
        for li in p.loop_indices:
            vi = loops[li].vertex_index
            c = hb.col[vi]
            colattr.data[li].color = (c[0], c[1], c[2], 1.0)
    mesh.color_attributes.active_color = colattr
    mesh.color_attributes.render_color_index = 0
    normals_b = [(n[2], -n[0], n[1]) for n in norms]
    mesh.normals_split_custom_set_from_vertices(normals_b)
    mesh.update()
    obj = bpy.data.objects.new(hb.name, mesh)
    scene.collection.objects.link(obj)
    # vertex groups by bone
    bone_verts = {}
    for vi, w in enumerate(hb.weights):
        for bname, wv in w.items():
            bone_verts.setdefault(bname, []).append((vi, wv))
    for bname, entries in bone_verts.items():
        vg = obj.vertex_groups.new(name=bname)
        # group by weight for fewer calls: add individually (REPLACE) but if a
        # vertex appears once per bone only; safe to add one at a time.
        for vi, wv in entries:
            vg.add([vi], wv, 'REPLACE')
    obj.parent = arm_obj
    obj.matrix_parent_inverse = Matrix.Identity(4)
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm_obj
    mod.use_vertex_groups = True
    return obj


def create_armature(bpy, scene):
    arm_data = bpy.data.armatures.new('HeroArmature')
    arm_obj = bpy.data.objects.new('HeroRig', arm_data)
    scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    ebs = {}
    for name, head, tail, parent in BONES:
        eb = arm_data.edit_bones.new(name)
        eb.head = Vector((head[2], -head[0], head[1]))
        eb.tail = Vector((tail[2], -tail[0], tail[1]))
        eb.roll = 0.0
        ebs[name] = eb
    for name, head, tail, parent in BONES:
        if parent:
            ebs[name].parent = ebs[parent]
            ebs[name].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    arm_obj.select_set(False)
    return arm_obj


PART_BUILDERS = [
    ('HeroBody', make_body_hb, True),
    ('HeroHair', make_hair_hb, True),
    ('HeroGearArmor', lambda: _hb('HeroGearArmor', build_gear_armor), False),
    ('HeroGearArmorRobe', lambda: _hb('HeroGearArmorRobe', build_gear_armor_robe), False),
    ('HeroGearArmorLeather', lambda: _hb('HeroGearArmorLeather', build_gear_armor_leather), False),
    ('HeroGearHelm', lambda: _hb('HeroGearHelm', build_gear_helm), False),
    ('HeroGearHelmCoif', lambda: _hb('HeroGearHelmCoif', build_gear_helm_coif), False),
    ('HeroGearHood', lambda: _hb('HeroGearHood', build_gear_hood), False),
    ('HeroGearLegs', lambda: _hb('HeroGearLegs', build_gear_legs), False),
    ('HeroGearLegsRobe', lambda: _hb('HeroGearLegsRobe', build_gear_legs_robe), False),
    ('HeroGearLegsLeather', lambda: _hb('HeroGearLegsLeather', build_gear_legs_leather), False),
    ('HeroGearGloves', lambda: _hb('HeroGearGloves', build_gear_gloves), False),
    ('HeroGearGlovesRobe', lambda: _hb('HeroGearGlovesRobe', build_gear_gloves_robe), False),
    ('HeroGearGlovesLeather', lambda: _hb('HeroGearGlovesLeather', build_gear_gloves_leather), False),
    ('HeroGearBoots', lambda: _hb('HeroGearBoots', build_gear_boots), False),
    ('HeroGearBootsRobe', lambda: _hb('HeroGearBootsRobe', build_gear_boots_robe), False),
    ('HeroGearBootsLeather', lambda: _hb('HeroGearBootsLeather', build_gear_boots_leather), False),
    ('HeroGearCape', lambda: _hb('HeroGearCape', build_gear_cape), False),
    ('HeroGearPendant', lambda: _hb('HeroGearPendant', build_gear_pendant), False),
    ('HeroGearRing', lambda: _hb('HeroGearRing', build_gear_ring), False),
    ('HeroGearQuiver', lambda: _hb('HeroGearQuiver', build_gear_quiver), False),
    ('HeroWeaponSword', lambda: _hb('HeroWeaponSword', build_weapon_sword), False),
    ('HeroWeaponScimitar', lambda: _hb('HeroWeaponScimitar', build_weapon_scimitar), False),
    ('HeroWeaponAxe', lambda: _hb('HeroWeaponAxe', build_weapon_axe), False),
    ('HeroWeaponMace', lambda: _hb('HeroWeaponMace', build_weapon_mace), False),
    ('HeroWeaponWand', lambda: _hb('HeroWeaponWand', build_weapon_wand), False),
    ('HeroWeaponOrb', lambda: _hb('HeroWeaponOrb', build_weapon_orb), False),
    ('HeroWeaponStaff', lambda: _hb('HeroWeaponStaff', build_weapon_staff), False),
    ('HeroWeaponTome', lambda: _hb('HeroWeaponTome', build_weapon_tome), False),
    ('HeroWeaponBowShort', lambda: _hb('HeroWeaponBowShort', lambda hb: (build_weapon_bow(hb, 'short'), build_weapon_bow_arrows(hb))), False),
    ('HeroWeaponBowLong', lambda: _hb('HeroWeaponBowLong', lambda hb: (build_weapon_bow(hb, 'long'), build_weapon_bow_arrows(hb))), False),
    ('HeroWeaponBowStorm', lambda: _hb('HeroWeaponBowStorm', lambda hb: (build_weapon_bow(hb, 'storm'), build_weapon_bow_arrows(hb))), False),
    ('HeroShieldRound', lambda: _hb('HeroShieldRound', build_shield_round), False),
    ('HeroShieldKite', lambda: _hb('HeroShieldKite', build_shield_kite), False),
]


def _hb(name, fn):
    hb = HB(name)
    fn(hb)
    return hb


def build_all_objects(bpy, mats, scene):
    arm_obj = create_armature(bpy, scene)
    objs = {}
    for name, fn, visible in PART_BUILDERS:
        hb = fn()
        obj = hb_to_object(bpy, hb, mats, arm_obj, scene)
        objs[name] = obj
        print('[part] %-20s verts=%5d tris=%5d' % (name, len(hb.pos), len(hb.tris)))
    return arm_obj, objs


def rewrite_glb(gltf_path, tmp, out_path, atlas_uri, normal_uri):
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
    gltf['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    gltf.pop('extensionsUsed', None)
    gltf.pop('extensionsRequired', None)
    mats = gltf.get('materials', [])
    for mi, m in enumerate(mats):
        name = m.get('name', '')
        info = MAT_INFO.get(name)
        if info is not None:
            rough = info['roughness']
            fac = info['factor']
        else:
            rough = 0.78 + 0.01 * ((mi + 3) % 20)
            fac = [1.0, 1.0, 1.0]
        m['doubleSided'] = True
        pbr = m.get('pbrMetallicRoughness', {})
        pbr['baseColorFactor'] = [fac[0], fac[1], fac[2], 1.0]
        pbr['baseColorTexture'] = {'index': 0, 'texCoord': 0}
        pbr['metallicFactor'] = 0.0
        pbr['roughnessFactor'] = round(rough, 4)
        m['pbrMetallicRoughness'] = pbr
        m.pop('normalTexture', None)
        m.pop('occlusionTexture', None)
        m.pop('emissiveTexture', None)
        m.pop('emissiveFactor', None)
        m['normalTexture'] = {'index': 1, 'texCoord': 0, 'scale': 1.0}
    gltf['buffers'] = [{'byteLength': len(bin_data)}]
    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '
    bin_padded = bin_data + b'\x00' * ((4 - len(bin_data) % 4) % 4)
    total = 28 + len(json_bytes) + len(bin_padded)
    glb = (struct.pack('<III', 0x46546C67, 2, total)
           + struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes
           + struct.pack('<II', len(bin_padded), 0x004E4942) + bin_padded)
    with open(out_path, 'wb') as f:
        f.write(glb)
    return gltf, len(bin_data), total


def export_hero(bpy, arm_obj, objs, out_dir, atlas_uri=ATLAS_URI, normal_uri=NORMAL_URI):
    tmp = tempfile.mkdtemp(prefix='rs_hero_')
    gltf_path = os.path.join(tmp, 'adventurer.gltf')
    # hide preview objects if any remain
    for ob in list(bpy.context.scene.objects):
        if ob.name.startswith('RS_Preview'):
            ob.hide_render = True
            ob.hide_viewport = True
    # select armature + all hero meshes
    for ob in bpy.context.scene.objects:
        ob.select_set(False)
    arm_obj.select_set(True)
    for ob in objs.values():
        ob.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.export_scene.gltf(
        filepath=gltf_path,
        export_format='GLTF_SEPARATE',
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_force_sampling=True,
        export_skins=True,
        export_def_bones=False,
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
        export_extras=False,
        export_cameras=False,
        export_lights=False,
        export_anim_single_armature=True,
        export_reset_pose_bones=True,
        export_optimize_animation_size=False,
        export_bake_animation=False,
        export_current_frame=False,
        export_keep_originals=True,
    )
    out_path = os.path.join(out_dir, 'adventurer.glb')
    os.makedirs(out_dir, exist_ok=True)
    gltf, bin_len, total = rewrite_glb(gltf_path, tmp, out_path, atlas_uri, normal_uri)
    return out_path, gltf, bin_len, total


# =====================================================================
#  Preview rendering
# =====================================================================
PREVIEW_SETS = {
    'idle': {
        'clip': ('Idle', 0.18), 'cam': (0.55, -0.82, 0.38), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroGearArmor', 'HeroGearHelm', 'HeroGearLegs', 'HeroGearGloves',
                 'HeroGearBoots', 'HeroGearCape', 'HeroGearPendant', 'HeroWeaponSword', 'HeroShieldRound'],
    },
    'base': {
        'clip': ('Idle', 0.30), 'cam': (0.52, -0.84, 0.36), 'dist': 225.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroHair'],
    },
    'melee': {
        'clip': ('Melee', 0.52), 'cam': (0.60, -0.80, 0.40), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroHair', 'HeroGearArmor', 'HeroGearLegs', 'HeroGearBoots', 'HeroGearCape',
                 'HeroWeaponScimitar', 'HeroShieldRound'],
    },
    'cast': {
        'clip': ('Cast', 0.62), 'cam': (0.56, -0.82, 0.40), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroGearArmorRobe', 'HeroGearHood', 'HeroGearLegsRobe', 'HeroGearGlovesRobe',
                 'HeroGearBootsRobe', 'HeroGearCape', 'HeroGearPendant', 'HeroWeaponStaff', 'HeroShieldRound'],
    },
    'bow': {
        'clip': ('Bow', 0.42), 'cam': (0.64, -0.80, 0.40), 'dist': 240.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroHair', 'HeroGearArmorLeather', 'HeroGearHelmCoif', 'HeroGearLegsLeather',
                 'HeroGearGlovesLeather', 'HeroGearBootsLeather', 'HeroGearCape', 'HeroGearQuiver', 'HeroWeaponBowLong'],
    },
    'robe': {
        'clip': ('Idle', 0.30), 'cam': (0.56, -0.82, 0.38), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroGearArmorRobe', 'HeroGearHood', 'HeroGearLegsRobe', 'HeroGearGlovesRobe',
                 'HeroGearBootsRobe', 'HeroGearCape', 'HeroGearPendant', 'HeroWeaponOrb', 'HeroShieldRound'],
    },
    'leather': {
        'clip': ('Idle', 0.42), 'cam': (0.56, -0.82, 0.38), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroHair', 'HeroGearArmorLeather', 'HeroGearHelmCoif', 'HeroGearLegsLeather',
                 'HeroGearGlovesLeather', 'HeroGearBootsLeather', 'HeroGearCape', 'HeroGearQuiver',
                 'HeroWeaponBowLong', 'HeroShieldRound'],
    },
    'coif': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.12), 'dist': 82.0, 'target_z': 150.0,
        'show': ['HeroBody', 'HeroGearHelmCoif', 'HeroGearArmorLeather', 'HeroGearCape', 'HeroGearPendant'],
    },
    'hood': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.12), 'dist': 82.0, 'target_z': 150.0,
        'show': ['HeroBody', 'HeroGearHood', 'HeroGearArmorRobe', 'HeroGearCape', 'HeroGearPendant'],
    },
    'hit': {
        'clip': ('Hit', 0.35), 'cam': (0.56, -0.82, 0.40), 'dist': 235.0, 'target_z': 84.0,
        'show': ['HeroBody', 'HeroGearArmor', 'HeroGearHelm', 'HeroGearLegs', 'HeroGearBoots',
                 'HeroGearCape', 'HeroWeaponAxe', 'HeroShieldKite'],
    },
    'death': {
        'clip': ('Death', 1.0), 'cam': (0.10, -1.0, 0.30), 'dist': 230.0, 'target_z': 20.0,
        'show': ['HeroBody', 'HeroHair', 'HeroGearArmor', 'HeroGearLegs', 'HeroGearBoots', 'HeroGearCape',
                 'HeroWeaponMace', 'HeroShieldRound'],
    },
    'face': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.12), 'dist': 78.0, 'target_z': 151.0,
        'show': ['HeroBody', 'HeroHair'],
    },
    'helm': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.12), 'dist': 82.0, 'target_z': 150.0,
        'show': ['HeroBody', 'HeroGearHelm', 'HeroGearArmor', 'HeroGearCape', 'HeroGearPendant'],
    },
    'weapons': {
        'clip': ('Idle', 0.30), 'cam': (0.60, -0.80, 0.36), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroGearArmor', 'HeroGearLegs', 'HeroGearBoots', 'HeroGearCape', 'HeroWeaponOrb', 'HeroWeaponWand', 'HeroWeaponTome', 'HeroWeaponBowStorm'],
    },
    'back': {
        'clip': ('Idle', 0.42), 'cam': (-0.62, 0.80, 0.40), 'dist': 235.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroHair', 'HeroGearArmor', 'HeroGearLegs', 'HeroGearBoots', 'HeroGearCape',
                 'HeroGearPendant', 'HeroWeaponBowStorm', 'HeroGearQuiver'],
    },
    'legs': {
        'clip': ('Idle', 0.30), 'cam': (0.50, -0.84, 0.30), 'dist': 120.0, 'target_z': 46.0,
        'show': ['HeroBody', 'HeroGearArmor', 'HeroGearLegs', 'HeroGearBoots'],
    },
    'legsrobe': {
        'clip': ('Idle', 0.30), 'cam': (0.50, -0.84, 0.30), 'dist': 120.0, 'target_z': 46.0,
        'show': ['HeroBody', 'HeroGearArmorRobe', 'HeroGearLegsRobe', 'HeroGearBootsRobe'],
    },
    'legsleather': {
        'clip': ('Idle', 0.30), 'cam': (0.50, -0.84, 0.30), 'dist': 120.0, 'target_z': 46.0,
        'show': ['HeroBody', 'HeroGearArmorLeather', 'HeroGearLegsLeather', 'HeroGearBootsLeather'],
    },
    'boots': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.18), 'dist': 62.0, 'target_z': 14.0,
        'show': ['HeroBody', 'HeroGearBoots'],
    },
    'bootsrobe': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.18), 'dist': 62.0, 'target_z': 14.0,
        'show': ['HeroBody', 'HeroGearBootsRobe'],
    },
    'bootsleather': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.18), 'dist': 62.0, 'target_z': 14.0,
        'show': ['HeroBody', 'HeroGearBootsLeather'],
    },
    'hipsrobe': {
        'clip': ('Idle', 0.30), 'cam': (0.46, -0.86, 0.28), 'dist': 72.0, 'target_z': 84.0,
        'show': ['HeroBody', 'HeroGearArmorRobe', 'HeroGearLegsRobe'],
    },
    'diag_robelegs': {
        'clip': ('Idle', 0.30), 'cam': (0.50, -0.84, 0.30), 'dist': 120.0, 'target_z': 60.0,
        'show': ['HeroGearLegsRobe', 'HeroGearBootsRobe'],
    },
    'diag_body': {
        'clip': ('Idle', 0.30), 'cam': (0.50, -0.84, 0.30), 'dist': 120.0, 'target_z': 60.0,
        'show': ['HeroBody'],
    },
    'w_sword': {
        'auto_frame': True, 'clip': ('Melee', 0.60), 'cam': (0.58, -0.80, 0.40), 'dist': 150.0, 'target_z': 98.0,
        'show': ['HeroWeaponSword'],
    },
    'w_scimitar': {
        'auto_frame': True, 'clip': ('Melee', 0.60), 'cam': (0.58, -0.80, 0.40), 'dist': 150.0, 'target_z': 98.0,
        'show': ['HeroWeaponScimitar'],
    },
    'w_axe': {
        'auto_frame': True, 'clip': ('Melee', 0.60), 'cam': (0.58, -0.80, 0.40), 'dist': 150.0, 'target_z': 98.0,
        'show': ['HeroWeaponAxe'],
    },
    'w_mace': {
        'auto_frame': True, 'clip': ('Melee', 0.60), 'cam': (0.58, -0.80, 0.40), 'dist': 150.0, 'target_z': 98.0,
        'show': ['HeroWeaponMace'],
    },
    'w_staff': {
        'auto_frame': True, 'clip': ('Cast', 0.62), 'cam': (0.58, -0.80, 0.40), 'dist': 160.0, 'target_z': 98.0,
        'show': ['HeroWeaponStaff'],
    },
    'w_wand': {
        'auto_frame': True, 'clip': ('Cast', 0.62), 'cam': (0.58, -0.80, 0.40), 'dist': 160.0, 'target_z': 98.0,
        'show': ['HeroWeaponWand'],
    },
    'w_orb': {
        'auto_frame': True, 'clip': ('Cast', 0.62), 'cam': (0.58, -0.80, 0.40), 'dist': 160.0, 'target_z': 98.0,
        'show': ['HeroWeaponOrb'],
    },
    'w_tome': {
        'auto_frame': True, 'clip': ('Cast', 0.62), 'cam': (0.58, -0.80, 0.40), 'dist': 160.0, 'target_z': 98.0,
        'show': ['HeroWeaponTome'],
    },
    'w_bow': {
        'auto_frame': True, 'clip': ('Bow', 0.42), 'cam': (0.64, -0.80, 0.40), 'dist': 160.0, 'target_z': 98.0,
        'show': ['HeroWeaponBowLong'],
    },
    'sh_round': {
        'auto_frame': True, 'clip': ('Idle', 0.30), 'cam': (-0.48, -0.86, 0.32), 'dist': 130.0, 'target_z': 78.0,
        'show': ['HeroShieldRound'],
    },
    'sh_kite': {
        'auto_frame': True, 'clip': ('Idle', 0.30), 'cam': (-0.48, -0.86, 0.32), 'dist': 130.0, 'target_z': 78.0,
        'show': ['HeroShieldKite'],
    },
}


def setup_preview_scene(bpy, size):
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
        bg.inputs['Color'].default_value = (0.90, 0.92, 0.96, 1.0)
        bg.inputs['Strength'].default_value = 0.65
    scene.world = world

    gmesh = bpy.data.meshes.new('RS_PreviewGroundMesh')
    gs = 3000.0
    gmesh.from_pydata([(-gs, -gs, -0.1), (gs, -gs, -0.1), (gs, gs, -0.1), (-gs, gs, -0.1)], [], [(0, 1, 2, 3)])
    gmesh.update()
    gmat = bpy.data.materials.new('RS_PreviewGroundMat')
    gmat.use_nodes = True
    gb = gmat.node_tree.nodes.get('Principled BSDF')
    gb.inputs['Base Color'].default_value = (0.20, 0.34, 0.12, 1.0)
    gb.inputs['Roughness'].default_value = 0.95
    gmesh.materials.append(gmat)
    ground = bpy.data.objects.new('RS_PreviewGround', gmesh)
    scene.collection.objects.link(ground)

    key_data = bpy.data.lights.new('RS_PreviewKey', 'SUN')
    key_data.energy = 1.05
    key_data.angle = 0.05
    key_data.use_shadow = True
    key = bpy.data.objects.new('RS_PreviewKey', key_data)
    scene.collection.objects.link(key)
    key.rotation_euler = Vector((-0.38, -0.72, 0.62)).normalized().to_track_quat('Z', 'Y').to_euler()
    fill_data = bpy.data.lights.new('RS_PreviewFill', 'SUN')
    fill_data.energy = 0.36
    fill_data.angle = 0.25
    fill_data.use_shadow = False
    fill = bpy.data.objects.new('RS_PreviewFill', fill_data)
    scene.collection.objects.link(fill)
    fill.rotation_euler = Vector((0.68, -0.40, 0.45)).normalized().to_track_quat('Z', 'Y').to_euler()
    cam_data = bpy.data.cameras.new('RS_PreviewCamData')
    cam_data.lens = 46.0
    cam_data.clip_start = 1.0
    cam_data.clip_end = 4000.0
    cam = bpy.data.objects.new('RS_PreviewCam', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return ground, key, fill, cam


def render_shot(bpy, arm_obj, objs, shot, out_path, cam):
    scene = bpy.context.scene
    clip, u = shot['clip']
    pose = clip_pose(clip, u)
    pose.apply(arm_obj)
    bpy.context.view_layer.update()
    show = set(shot.get('show', []))
    for name, ob in objs.items():
        ob.hide_render = name not in show
    # camera
    cd = Vector(shot['cam']).normalized()
    dist = shot['dist']
    target = Vector((shot.get('tx', 0.0), shot.get('ty', 0.0), shot['target_z']))
    if shot.get('auto_frame'):
        dg = bpy.context.evaluated_depsgraph_get()
        mn = Vector((1e9, 1e9, 1e9))
        mx = Vector((-1e9, -1e9, -1e9))
        for name, ob in objs.items():
            if name not in show or ob.type != 'MESH':
                continue
            oe = ob.evaluated_get(dg)
            try:
                me = oe.to_mesh()
            except Exception:
                continue
            mw = oe.matrix_world
            for v in me.vertices:
                p = mw @ v.co
                mn = Vector((min(mn.x, p.x), min(mn.y, p.y), min(mn.z, p.z)))
                mx = Vector((max(mx.x, p.x), max(mx.y, p.y), max(mx.z, p.z)))
            oe.to_mesh_clear()
        target = (mn + mx) * 0.5
        rad = (mx - mn).length * 0.5
        dist = rad / math.sin(math.radians(21.4)) * 1.2
    cam.location = target + Vector((cd.x, cd.y, cd.z)) * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = out_path
    try:
        bpy.ops.render.render(write_still=True)
        print('[preview] wrote %s' % out_path)
    except Exception as e:
        print('[preview] failed for %s: %s' % (out_path, e))


def render_previews(bpy, arm_obj, objs, out_dir, size=640, only=None):
    os.makedirs(out_dir, exist_ok=True)
    rig = setup_preview_scene(bpy, size)
    # mute the baked NLA tracks so the manual preview poses are not overridden by the animation system
    ad = arm_obj.animation_data
    if ad is not None:
        for tr in ad.nla_tracks:
            tr.mute = True
    for name, shot in PREVIEW_SETS.items():
        if only and name not in only:
            continue
        render_shot(bpy, arm_obj, objs, shot, os.path.join(out_dir, 'hero_%s.png' % name), rig[3])
    if ad is not None:
        for tr in ad.nla_tracks:
            tr.mute = False
    for ob in rig[:3]:
        try:
            bpy.data.objects.remove(ob, do_unlink=True)
        except Exception:
            pass
    try:
        bpy.data.objects.remove(rig[3], do_unlink=True)
    except Exception:
        pass
    w = bpy.data.worlds.get('RS_PreviewWorld')
    if w:
        try:
            bpy.data.worlds.remove(w)
        except Exception:
            pass


# =====================================================================
#  Manifest
# =====================================================================
def write_manifest(info, gltf, bin_len, glb_path):
    anims = []
    for a in gltf.get('animations', []):
        anims.append({'name': a.get('name'), 'channels': len(a.get('channels', [])),
                      'samplers': len(a.get('samplers', []))})
    nodes = [n.get('name') for n in gltf.get('nodes', [])]
    meshes = []
    for m in gltf.get('meshes', []):
        tri = 0
        for p in m.get('primitives', []):
            acc = gltf.get('accessors', [])
            if 'indices' in p:
                tri += acc[p['indices']]['count'] // 3
            elif 'POSITION' in p.get('attributes', {}):
                tri += acc[p['attributes']['POSITION']]['count'] // 3
        meshes.append({'name': m.get('name'), 'primitives': len(m.get('primitives', [])), 'triangles': tri})
    manifest = {
        'model': 'adventurer.glb',
        'height': 168.0,
        'rig': 'HeroRig',
        'bones': BONE_NAMES,
        'clips': info,
        'animations': anims,
        'meshes': meshes,
        'nodes': nodes,
        'materials': [m.get('name') for m in gltf.get('materials', [])],
        'atlas': 'hero_atlas.png',
        'normal': 'hero_normal.png',
        'triangles': sum(m['triangles'] for m in meshes),
        'bin_bytes': bin_len,
        'parts': {
            'body': 'HeroBody', 'hair': 'HeroHair',
            'gear': ['HeroGearArmor', 'HeroGearArmorRobe', 'HeroGearArmorLeather', 'HeroGearHelm',
                     'HeroGearHelmCoif', 'HeroGearHood', 'HeroGearLegs', 'HeroGearLegsRobe', 'HeroGearLegsLeather',
                     'HeroGearGloves', 'HeroGearGlovesRobe', 'HeroGearGlovesLeather', 'HeroGearBoots',
                     'HeroGearBootsRobe', 'HeroGearBootsLeather', 'HeroGearCape', 'HeroGearPendant',
                     'HeroGearRing', 'HeroGearQuiver'],
            'weapons': {
                'sword': 'HeroWeaponSword', 'scimitar': 'HeroWeaponScimitar', 'axe': 'HeroWeaponAxe',
                'mace': 'HeroWeaponMace', 'wand': 'HeroWeaponWand', 'orb': 'HeroWeaponOrb',
                'staff': 'HeroWeaponStaff', 'tome': 'HeroWeaponTome',
                'shortbow': 'HeroWeaponBowShort', 'longbow': 'HeroWeaponBowLong', 'stormbow': 'HeroWeaponBowStorm',
            },
            'shields': ['HeroShieldRound', 'HeroShieldKite'],
        },
        'materialTints': {
            'Armor': 'armor tier colour (RS.TIERS[tier].color)', 'ArmorAccent': 'lighter armor tone',
            'ArmorTrim': 'gold', 'ArmorGem': 'gem', 'HelmMetal': 'armor tone', 'HelmCloth': 'cloth tone',
            'LegsPlate': 'armor tone', 'GlovesPlate': 'armor tone', 'BootsPlate': 'armor tone',
            'CapeCloth': 'cape tier colour', 'CapeTrim': 'gold', 'PendantMetal': 'gold', 'PendantGem': 'gem',
            'RingMetal': 'gold', 'RingGem': 'gem', 'WeaponMetal': 'weapon tier colour', 'WeaponWood': 'wood',
            'WeaponAccent': 'gold', 'WeaponGem': 'weapon glow', 'BowWood': 'wood', 'BowString': 'string',
            'ShieldPlate': 'shield tier colour', 'ShieldTrim': 'gold', 'ShieldEmblem': 'shield glow',
            'ArrowMetal': 'metal', 'Cloak': 'cloak colour', 'CloakTrim': 'gold',
            'RobeBody': 'robe tier colour (woven cloth)', 'RobeBodyAccent': 'lighter robe cloth tone',
            'LegsRobe': 'legs tier colour (woven cloth)', 'LegsRobeAccent': 'lighter robe cloth tone',
            'GlovesRobe': 'gloves tier colour (woven cloth)', 'GlovesRobeAccent': 'lighter robe cloth tone',
            'BootsRobe': 'boots tier colour (woven cloth)', 'BootsRobeAccent': 'lighter robe cloth tone',
            'LeatherBody': 'leather tier colour', 'LeatherBodyAccent': 'darker leather tone',
            'LegsLeather': 'leather tier colour', 'LegsLeatherAccent': 'darker leather tone',
            'GlovesLeather': 'leather tier colour', 'GlovesLeatherAccent': 'darker leather tone',
            'BootsLeather': 'leather tier colour', 'BootsLeatherAccent': 'darker leather tone',
            'CoifLeather': 'head gear tier colour', 'CoifLeatherAccent': 'darker leather tone',
        },
    }
    mpath = os.path.join(ASSET_DIR, 'manifest.json')
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=2)
    print('[manifest] wrote %s' % mpath)
    return manifest


def parse_args(argv):
    opts = {'previews': None, 'no_export': False, 'size': 640, 'atlas_only': False, 'only': None}
    args = argv
    if '--' in args:
        args = args[args.index('--') + 1:]
    else:
        args = args[1:]
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--previews' and i + 1 < len(args):
            opts['previews'] = args[i + 1]
            i += 1
        elif a == '--no-export':
            opts['no_export'] = True
        elif a == '--atlas-only':
            opts['atlas_only'] = True
        elif a == '--only' and i + 1 < len(args):
            opts['only'] = [x.strip() for x in args[i + 1].split(',') if x.strip()]
            i += 1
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
    scene = bpy.context.scene
    scene.render.fps = FPS
    mats = make_materials(bpy, atlas_path, normal_path)
    arm_obj, objs = build_all_objects(bpy, mats, scene)
    info = bake_animations(bpy, arm_obj)
    # reset rig to rest pose for clean previews/export
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
    if opts['previews']:
        render_previews(bpy, arm_obj, objs, opts['previews'], opts['size'], opts['only'])
    if opts['no_export']:
        print('[hero] previews only (no export)')
        return
    out_path, gltf, bin_len, total = export_hero(bpy, arm_obj, objs, ASSET_DIR)
    write_manifest(info, gltf, bin_len, out_path)
    print('[hero] exported %s (%d bytes, %d materials, %d meshes)' % (
        out_path, total, len(gltf.get('materials', [])), len(gltf.get('meshes', []))))


if __name__ == '__main__':
    main()

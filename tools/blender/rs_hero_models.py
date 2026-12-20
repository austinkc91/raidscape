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
    warp = 0.5 + 0.5 * np.sin(TAU * (12.0 * U + 1.2 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (12.0 * V + 0.9 * n1))
    weave = np.maximum(warp, weft)
    thread = 0.5 + 0.5 * np.sin(TAU * (30.0 * U + 2.0 * n1)) * np.sin(TAU * (30.0 * V + 2.2 * n2))
    shade = _clamp01(0.50 + 0.13 * weave + 0.16 * n1 + 0.09 * n2 + 0.09 * thread)
    col = _ramp(shade, [(0.0, (0.30, 0.24, 0.16)), (0.32, (0.50, 0.42, 0.29)),
                        (0.64, (0.72, 0.62, 0.46)), (1.0, (0.92, 0.84, 0.68))])
    stain = _clamp01((pfbm(seed + 13, w, h, 4, 4, 2) - 0.60) / 0.18)
    col = _mix(col, (0.56, 0.46, 0.30), stain * 0.20)
    col = _mix(col, (0.36, 0.30, 0.20), _clamp01((0.38 - weave) / 0.28) * 0.18)
    fleck = _clamp01((pfbm(seed + 17, w, h, 20, 20, 1) - 0.70) / 0.12)
    col = _mix(col, (1.0, 0.94, 0.76), fleck * 0.18)
    height = _clamp01(0.50 + 0.24 * weave + 0.16 * n1 + 0.10 * n2 + 0.10 * thread)
    return _clamp01(col), height


def _cell_leather(seed, dark=False):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    grain = pfbm(seed + 9, w, h, 28, 28, 2)
    wrinkle = 0.5 + 0.5 * np.sin(TAU * (2.2 * U + 1.5 * V) + 1.2 * n1 + 0.8 * n2)
    shade = _clamp01(0.48 + 0.20 * n1 + 0.09 * n2 + 0.08 * grain + 0.10 * wrinkle)
    if dark:
        col = _ramp(shade, [(0.0, (0.14, 0.08, 0.04)), (0.30, (0.28, 0.18, 0.10)),
                            (0.60, (0.44, 0.30, 0.18)), (0.84, (0.60, 0.44, 0.28)), (1.0, (0.74, 0.58, 0.40))])
    else:
        col = _ramp(shade, [(0.0, (0.32, 0.17, 0.06)), (0.28, (0.60, 0.38, 0.16)),
                            (0.56, (0.84, 0.62, 0.32)), (0.82, (0.98, 0.82, 0.54)), (1.0, (1.0, 0.94, 0.76))])
    crease = _clamp01((wrinkle - 0.80) / 0.20)
    col = _mix(col, (0.22, 0.12, 0.05) if dark else (0.34, 0.20, 0.08), crease * 0.26)
    fleck = _clamp01((pfbm(seed + 15, w, h, 16, 16, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.92, 0.74), fleck * 0.14)
    height = _clamp01(0.50 + 0.24 * n1 + 0.18 * n2 + 0.16 * grain + 0.12 * wrinkle)
    return _clamp01(col), height


def _cell_plate(seed):
    """Pale brushed steel plate (near-white so loadout tints read strongly)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    brush = pfbm(seed + 9, w, h, 40, 6, 2)
    hammer = pfbm(seed + 13, w, h, 9, 9, 2)
    shade = _clamp01(0.60 + 0.18 * hammer + 0.16 * n1 + 0.10 * n2 + 0.12 * brush)
    col = _ramp(shade, [(0.0, (0.66, 0.68, 0.72)), (0.30, (0.78, 0.80, 0.85)),
                        (0.58, (0.90, 0.92, 0.95)), (0.84, (0.98, 0.99, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    # Fine engraved grooves and edge wear.
    g1 = 0.5 + 0.5 * np.sin(TAU * (2.4 * U + 1.1 * V) + 0.8 * n1)
    groove = _clamp01((0.16 - g1) / 0.16)
    col = _mix(col, (0.56, 0.60, 0.68), groove * 0.30)
    fleck = _clamp01((pfbm(seed + 17, w, h, 22, 22, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.22)
    scratch = _clamp01((pfbm(seed + 21, w, h, 36, 5, 2) - 0.72) / 0.14)
    col = _mix(col, (0.84, 0.86, 0.92), scratch * 0.26)
    height = _clamp01(0.50 + 0.20 * hammer + 0.16 * n1 + 0.12 * n2 + 0.12 * brush + 0.16 * groove - 0.12 * scratch)
    return _clamp01(col), height


def _cell_gold(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    shade = _clamp01(0.34 + 0.34 * hammer + 0.22 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.46, 0.26, 0.05)), (0.30, (0.74, 0.50, 0.12)),
                        (0.60, (0.96, 0.76, 0.30)), (0.84, (1.0, 0.92, 0.54)), (1.0, (1.0, 1.0, 0.84))])
    s1 = 0.5 + 0.5 * np.sin(TAU * (2.2 * U + 1.8 * V) + 0.9 * n1 + 0.4 * n2)
    s2 = 0.5 + 0.5 * np.sin(TAU * (3.4 * U - 2.6 * V) + 1.4 * n1 + 0.7 * hammer)
    scroll = np.maximum(s1, s2)
    col = _mix(col, (1.0, 0.97, 0.70), _clamp01((scroll - 0.80) / 0.20) * 0.32)
    col = _mix(col, (0.50, 0.30, 0.06), _clamp01((0.30 - scroll) / 0.30) * 0.20)
    fleck = _clamp01((pfbm(seed + 15, w, h, 20, 20, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 0.86), fleck * 0.24)
    height = _clamp01(0.46 + 0.26 * hammer + 0.18 * n1 + 0.10 * scroll + 0.08 * hammer)
    return _clamp01(col), height


def _cell_metal(seed):
    """Pale polished blade steel (near-white so tier tints read strongly)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    brush = pfbm(seed + 9, w, h, 50, 5, 2)
    edge = pfbm(seed + 13, w, h, 14, 10, 2)
    shade = _clamp01(0.62 + 0.16 * n1 + 0.12 * n2 + 0.18 * brush + 0.10 * edge)
    col = _ramp(shade, [(0.0, (0.64, 0.68, 0.76)), (0.30, (0.78, 0.82, 0.88)),
                        (0.60, (0.92, 0.94, 0.98)), (0.84, (0.99, 0.995, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    ridge = 0.5 + 0.5 * np.sin(TAU * (3.0 * U - 2.0 * V) + 0.7 * n1)
    col = _mix(col, (0.60, 0.66, 0.76), _clamp01((0.22 - ridge) / 0.22) * 0.30)
    fleck = _clamp01((pfbm(seed + 19, w, h, 24, 24, 1) - 0.74) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.26)
    height = _clamp01(0.48 + 0.18 * n1 + 0.14 * n2 + 0.18 * brush + 0.12 * ridge)
    return _clamp01(col), height


def _cell_wood(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 10, 10, 2)
    grain = pfbm(seed + 9, w, h, 4, 32, 3)
    rings = 0.5 + 0.5 * np.sin(TAU * (1.6 * U + 2.8 * V) + 1.6 * grain + 0.9 * n1)
    shade = _clamp01(0.36 + 0.30 * grain + 0.18 * rings + 0.12 * n1 + 0.08 * n2)
    col = _ramp(shade, [(0.0, (0.34, 0.20, 0.08)), (0.30, (0.60, 0.40, 0.18)),
                        (0.60, (0.82, 0.60, 0.32)), (0.84, (0.96, 0.78, 0.48)), (1.0, (1.0, 0.92, 0.68))])
    col = _mix(col, (0.26, 0.15, 0.06), _clamp01((rings - 0.82) / 0.18) * 0.28)
    fleck = _clamp01((pfbm(seed + 15, w, h, 24, 8, 1) - 0.74) / 0.12)
    col = _mix(col, (1.0, 0.90, 0.66), fleck * 0.18)
    height = _clamp01(0.46 + 0.24 * grain + 0.16 * rings + 0.12 * n1 + 0.10 * n2)
    return _clamp01(col), height


def _cell_gem(seed):
    """Pale faceted crystal (near-white so glow tints read strongly)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 9, 9, 2)
    a = np.sin(TAU * (2.0 * U + 1.3 * V) + 0.8 * n1)
    b = np.sin(TAU * (2.6 * U - 1.7 * V) + 1.3 * n2)
    facet = np.abs(np.sin(TAU * (U * 1.5 + V * 2.0) + 0.5 * n1))
    facet_edge = _clamp01((0.14 - facet) / 0.14)
    shade = _clamp01(0.64 + 0.14 * a + 0.12 * b + 0.14 * n1 + 0.10 * n2
                     + 0.10 * np.abs(np.sin(TAU * (U * 3.0 - V * 2.0))))
    col = _ramp(shade, [(0.0, (0.72, 0.76, 0.86)), (0.30, (0.84, 0.88, 0.96)),
                        (0.60, (0.94, 0.96, 1.0)), (0.84, (1.0, 1.0, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    prism = _clamp01((pfbm(seed + 13, w, h, 10, 10, 2) - 0.56) / 0.2)
    col = _mix(col, (0.90, 0.96, 1.0), prism * 0.26)
    col = _mix(col, (0.60, 0.66, 0.84), facet_edge * 0.44)
    fleck = _clamp01((pfbm(seed + 15, w, h, 18, 18, 1) - 0.68) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.20)
    height = _clamp01(0.46 + 0.20 * a + 0.16 * b + 0.16 * n1 + 0.10 * facet_edge)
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
    """Pale woven cloak cloth (near-neutral so runtime cloak tints read)."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 16, 16, 2)
    warp = 0.5 + 0.5 * np.sin(TAU * (10.0 * U + 1.1 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (10.0 * V + 0.8 * n1))
    weave = np.maximum(warp, weft)
    thread = 0.5 + 0.5 * np.sin(TAU * (26.0 * U + 1.7 * n1)) * np.sin(TAU * (26.0 * V + 2.0 * n2))
    shade = _clamp01(0.58 + 0.14 * weave + 0.14 * n1 + 0.09 * n2 + 0.08 * thread)
    col = _ramp(shade, [(0.0, (0.56, 0.56, 0.56)), (0.35, (0.70, 0.70, 0.70)),
                        (0.68, (0.86, 0.86, 0.85)), (1.0, (1.0, 0.99, 0.97))])
    stain = _clamp01((pfbm(seed + 13, w, h, 3, 3, 2) - 0.62) / 0.18)
    col = _mix(col, (0.72, 0.72, 0.70), stain * 0.22)
    col = _mix(col, (0.56, 0.56, 0.58), _clamp01((0.40 - weave) / 0.26) * 0.20)
    fleck = _clamp01((pfbm(seed + 17, w, h, 18, 18, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.16)
    height = _clamp01(0.50 + 0.24 * weave + 0.16 * n1 + 0.10 * n2 + 0.10 * thread)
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
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    shade = _clamp01(0.36 + 0.32 * hammer + 0.22 * n1 + 0.14 * n2)
    col = _ramp(shade, [(0.0, (0.36, 0.24, 0.08)), (0.30, (0.62, 0.46, 0.18)),
                        (0.60, (0.84, 0.66, 0.34)), (0.84, (0.96, 0.82, 0.52)), (1.0, (1.0, 0.94, 0.72))])
    scroll = 0.5 + 0.5 * np.sin(TAU * (3.0 * U + 2.0 * V) + 0.8 * n1 + 0.5 * n2)
    col = _mix(col, (0.42, 0.28, 0.10), _clamp01((scroll - 0.80) / 0.20) * 0.22)
    fleck = _clamp01((pfbm(seed + 15, w, h, 20, 20, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.96, 0.78), fleck * 0.22)
    height = _clamp01(0.48 + 0.26 * hammer + 0.18 * n1 + 0.10 * scroll)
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
    'cloth': (_cell_cloth, 13.0),
    'leather': (lambda s: _cell_leather(s, dark=False), 15.0),
    'plate': (_cell_plate, 17.0),
    'gold': (_cell_gold, 16.0),
    'metal': (_cell_metal, 16.0),
    'wood': (_cell_wood, 16.0),
    'gem': (_cell_gem, 17.0),
    'fur': (_cell_fur, 15.0),
    'weave': (_cell_weave, 12.0),
    'iron': (_cell_iron, 18.0),
    'dark_leather': (lambda s: _cell_leather(s, dark=True), 15.0),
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
        w = r.get('w', weights)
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
        w = r.get('w', weights)
        ww = w(0, 0, segs) if callable(w) else w
        rc = mul_col(col, r.get('shade', shade[0] if shade else 1.0))
        cx = r.get('cx', 0.0)
        cz = r.get('cz', 0.0)
        ci = hb.vert((cx, r['y'], cz), cell, 0.5 * uv_u, 0.0, rc, mat, ww)
        for j in range(segs):
            hb.tri(ci, rows[0][j], rows[0][j + 1])
    if cap_top:
        r = rings[-1]
        w = r.get('w', weights)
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
def build_gear_armor(hb):
    """Cuirass, pauldrons, gorget and chest medallion (tinted by armor tier)."""
    rings = [
        {'y': 101.0, 'cz': 0.2, 'rx': 13.9, 'rz': 9.9, 'rz_b': 8.9, 'w': {'spine': 0.7, 'hips': 0.3}, 'shade': 0.92},
        {'y': 107.5, 'cz': 0.5, 'rx': 14.9, 'rz': 10.6, 'rz_b': 9.3, 'w': {'spine': 0.6, 'chest': 0.4}, 'shade': 0.96},
        {'y': 116.5, 'cz': 0.7, 'rx': 17.4, 'rz': 11.3, 'rz_b': 9.8, 'w': {'chest': 1.0}, 'shade': 1.0},
        {'y': 125.0, 'cz': 0.6, 'rx': 18.8, 'rz': 11.0, 'rz_b': 9.7, 'w': {'chest': 1.0}, 'shade': 0.98},
        {'y': 130.5, 'cz': 0.3, 'rx': 18.9, 'rz': 10.1, 'rz_b': 9.2, 'w': {'chest': 1.0}, 'shade': 0.94},
        {'y': 133.2, 'cz': 0.2, 'rx': 15.6, 'rz': 8.8, 'rz_b': 8.2, 'w': {'chest': 1.0}, 'shade': 0.88},
    ]
    loft(hb, rings, 24, 'Armor', 'plate', col=(1, 1, 1), cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=1.4)
    # raised chest ridges / plate seams (ArmorAccent)
    for deg in (55, 90, 125, 235, 270, 305):
        a = math.radians(deg)
        ca, sa = math.cos(a), math.sin(a)
        pts = []
        rads = []
        for yy, rx, rz, cz, rz_b in ((101.5, 13.9, 9.95, 0.2, 8.95), (107.5, 14.9, 10.65, 0.5, 9.35),
                                     (116.5, 17.4, 11.35, 0.7, 9.85), (125.0, 18.8, 11.05, 0.6, 9.75), (130.5, 18.9, 10.15, 0.3, 9.25)):
            zr = rz if sa >= 0 else rz_b
            pts.append((rx * ca * 1.004, yy, cz + zr * sa * 1.004))
            rads.append(0.72 if yy > 105 else 0.9)
        tube(hb, pts, rads, 7, 'ArmorAccent', 'plate', col=(0.96, 0.96, 0.96),
             weights=[{'spine': 0.7, 'hips': 0.3}, {'spine': 0.5, 'chest': 0.5}, {'chest': 1.0}, {'chest': 1.0}, {'chest': 1.0}],
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.7)
    # gorget collar ring (gold trim) around the neck base
    gorget_pts = []
    for i in range(20):
        a = TAU * i / 20
        gorget_pts.append((8.6 * math.cos(a), 134.6, 0.2 + 6.9 * math.sin(a)))
    closed_tube(hb, gorget_pts, [(1.5, 1.35)], 8, 'ArmorTrim', 'gold', col=(1, 1, 1),
                weights={'chest': 1.0}, uv_v=0.3)
    # waist trim band (gold) around the cuirass bottom
    waist_pts = []
    for i in range(24):
        a = TAU * i / 24
        waist_pts.append((13.95 * math.cos(a), 101.3, 0.2 + (9.95 if math.sin(a) >= 0 else 8.95) * math.sin(a)))
    closed_tube(hb, waist_pts, [(1.55, 1.35)], 8, 'ArmorTrim', 'gold', col=(1, 1, 1),
                weights={'spine': 0.7, 'hips': 0.3}, uv_v=0.3)
    # chest medallion: layered disc + gem in the center of the cuirass
    ellipsoid(hb, (0, 120.6, 11.1), 4.6, 4.6, 1.1, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
              segs=18, rings=6)
    ellipsoid(hb, (0, 120.6, 12.05), 2.7, 2.7, 1.0, 'ArmorGem', 'gem', col=(0.95, 0.95, 0.95), weights={'chest': 1.0},
              segs=16, rings=5)
    for k in range(8):
        a = TAU * k / 8
        ellipsoid(hb, (3.6 * math.cos(a), 120.6 + 3.6 * math.sin(a), 11.95), 0.62, 0.62, 0.5, 'ArmorTrim', 'gold',
                  col=(1, 1, 1), weights={'chest': 1.0}, segs=8, rings=3)
    # pauldrons (layered shoulder plates) on both shoulders
    for s in (-1, 1):
        cx = s * 19.8
        ellipsoid(hb, (cx, 130.6, 0.6), 8.3, 7.0, 8.5, 'Armor', 'plate', col=(1, 1, 1),
                  weights={'chest': 0.55, 'upperarm_' + ('R' if s > 0 else 'L'): 0.45}, segs=16, rings=6)
        ellipsoid(hb, (cx + s * 0.6, 132.4, 0.7), 7.0, 5.4, 7.4, 'ArmorAccent', 'plate', col=(0.95, 0.95, 0.95),
                  weights={'chest': 0.6, 'upperarm_' + ('R' if s > 0 else 'L'): 0.4}, segs=14, rings=5)
        # pauldron rim (gold trim arc)
        rim = []
        for i in range(11):
            a = math.radians(-85 + 170 * i / 10)
            rim.append((cx + s * 1.5 * math.cos(a) * 0.15, 127.8 + 2.6 * math.sin(a), 0.4 + 8.35 * math.cos(a)))
        tube(hb, rim, [(1.25, 1.15)] * len(rim), 8, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights={'chest': 0.55, 'upperarm_' + ('R' if s > 0 else 'L'): 0.45},
             ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.25)
        # pauldron studs
        for k in range(3):
            a = math.radians(-40 + 40 * k)
            ellipsoid(hb, (cx + s * 2.2 * math.cos(a) * 0.3, 131.6 + 2.2 * math.sin(a) * 0.3, 0.6 + 8.1 * math.cos(a * 0.5)),
                      0.65, 0.65, 0.65, 'ArmorTrim', 'gold', col=(1, 1, 1),
                      weights={'chest': 0.55, 'upperarm_' + ('R' if s > 0 else 'L'): 0.45}, segs=8, rings=3)


def build_gear_helm(hb):
    """Open-faced plate helm: dome, thick rolled brow rim, crest ridge and cheek guards."""
    ellipsoid(hb, (0, 158.6, -0.6), 11.4, 7.2, 10.8, 'HelmMetal', 'plate', col=(1, 1, 1), weights={'head': 1.0},
              segs=24, rings=10)
    rim_rings = [
        {'y': 153.8, 'cz': -0.4, 'rx': 10.9, 'rz': 11.1, 'rz_b': 10.6, 'shade': 0.90, 'w': {'head': 1.0}},
        {'y': 154.4, 'cz': -0.4, 'rx': 11.5, 'rz': 11.6, 'rz_b': 11.0, 'shade': 1.0, 'w': {'head': 1.0}},
        {'y': 155.9, 'cz': -0.4, 'rx': 11.5, 'rz': 11.5, 'rz_b': 11.0, 'shade': 1.0, 'w': {'head': 1.0}},
        {'y': 156.4, 'cz': -0.4, 'rx': 11.0, 'rz': 11.0, 'rz_b': 10.7, 'shade': 0.94, 'w': {'head': 1.0}},
    ]
    loft(hb, rim_rings, 24, 'HelmMetal', 'plate', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.3)
    trim_rings = [
        {'y': 154.6, 'cz': -0.4, 'rx': 11.75, 'rz': 11.85, 'rz_b': 11.3, 'shade': 1.0, 'w': {'head': 1.0}},
        {'y': 155.8, 'cz': -0.4, 'rx': 11.75, 'rz': 11.75, 'rz_b': 11.3, 'shade': 1.0, 'w': {'head': 1.0}},
    ]
    loft(hb, trim_rings, 24, 'ArmorTrim', 'gold', col=(1, 1, 1), cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=0.2)
    # crest ridge from the forehead over the crown to the back
    crest_pts = [(0, 164.9, 4.4), (0, 166.2, 1.6), (0, 166.4, -1.8), (0, 164.6, -6.4), (0, 161.2, -9.8), (0, 156.8, -11.5)]
    tube(hb, crest_pts, [(0.85, 1.5), (0.9, 1.75), (0.9, 1.75), (0.85, 1.55), (0.75, 1.25), (0.6, 1.0)], 9, 'HelmMetal', 'plate',
         col=(0.90, 0.90, 0.90), weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.7)
    tube(hb, [(0, 166.2, 3.6), (0, 167.5, 1.4), (0, 167.7, -1.8), (0, 165.8, -6.8), (0, 162.6, -9.9)],
         [0.42, 0.48, 0.48, 0.44, 0.34], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0},
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)
    # cheek guards hanging from the rim down the jaw line
    for s_ in (-1, 1):
        pts = [(s_ * 10.7, 153.9, 4.2), (s_ * 10.0, 149.4, 5.0), (s_ * 9.1, 144.0, 5.8)]
        tube(hb, pts, [(2.3, 0.95), (2.5, 1.0), (1.8, 0.75)], 10, 'HelmMetal', 'plate', col=(0.95, 0.95, 0.95),
             weights={'head': 1.0}, ref=(0, 0, 1), cap_start=False, cap_end='round', uv_v=0.5)
        rim_pts = [(s_ * 10.85, 153.9, 5.2), (s_ * 10.2, 149.4, 6.1), (s_ * 9.25, 144.2, 6.9)]
        tube(hb, rim_pts, [0.66, 0.7, 0.52], 7, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0},
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)
    # side bosses over the ears
    for s_ in (-1, 1):
        ellipsoid(hb, (s_ * 11.0, 152.4, -1.2), 1.7, 2.6, 2.6, 'HelmMetal', 'plate', col=(0.9, 0.9, 0.9),
                  weights={'head': 1.0}, segs=12, rings=5)
        ellipsoid(hb, (s_ * 11.85, 152.4, -1.2), 0.55, 0.7, 0.7, 'ArmorTrim', 'gold', col=(1, 1, 1),
                  weights={'head': 1.0}, segs=8, rings=3)


def build_gear_hood(hb):
    """Soft cloth hood/cowl (head slot for mage gear) with a rolled hem framing the face."""
    ellipsoid(hb, (0, 158.0, -0.8), 11.4, 8.2, 10.8, 'HelmCloth', 'weave', col=(1, 1, 1), weights={'head': 1.0},
              segs=24, rings=10)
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
    circ = []
    for i in range(21):
        a = TAU * i / 20
        circ.append((11.3 * math.cos(a), 159.6, -0.8 + (10.55 if math.sin(a) >= 0 else 9.1) * math.sin(a)))
    closed_tube(hb, circ, [(0.9, 0.85)], 8, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'head': 1.0}, uv_v=0.25)
    # soft cloth folds running back over the crown
    for sx in (-4.2, 0.4, 4.6):
        tube(hb, [(sx * 0.3, 163.4, 7.2), (sx * 0.5, 165.0, 4.4), (sx * 0.5, 165.2, 0.2), (sx * 0.4, 163.4, -6.0)],
             [(1.2, 0.6), (1.25, 0.62), (1.2, 0.6), (1.1, 0.55)], 8, 'HelmCloth', 'weave', col=(0.90, 0.90, 0.90),
             weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)


def build_gear_legs(hb):
    """Plate cuisses (thigh plates), poleyns (knee plates) and knee bands."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.2
        rings = [
            {'y': 56.5, 'cz': 1.2, 'rx': 7.4, 'rz': 7.1, 'rz_b': 6.9, 'w': {'thigh_' + side: 0.5, 'shin_' + side: 0.5}, 'shade': 0.92},
            {'y': 66.0, 'cz': 1.0, 'rx': 7.9, 'rz': 7.5, 'rz_b': 7.4, 'w': {'thigh_' + side: 1.0}, 'shade': 0.97},
            {'y': 76.0, 'cz': 0.5, 'rx': 8.7, 'rz': 8.2, 'rz_b': 8.0, 'w': {'thigh_' + side: 1.0}, 'shade': 1.0},
            {'y': 85.0, 'cz': 0.1, 'rx': 9.3, 'rz': 8.7, 'rz_b': 8.5, 'w': {'thigh_' + side: 1.0}, 'shade': 0.96},
            {'y': 91.0, 'cz': -0.2, 'rx': 9.0, 'rz': 8.5, 'rz_b': 8.4, 'w': {'hips': 0.6, 'thigh_' + side: 0.4}, 'shade': 0.90},
        ]
        # front + outer arc: right leg outer is +x (ang 0), front ang=pi/2; left leg outer is -x (ang pi)
        if s > 0:
            phi0, phi1 = math.radians(-70), math.radians(215)
        else:
            phi0, phi1 = math.radians(-35), math.radians(250)
        partial_loft(hb, rings, 14, phi0, phi1, 'LegsPlate', 'plate', col=(1, 1, 1),
                     weights=None, uv_u=1.0, uv_v=1.0)
        # knee plate (poleyn) + trim rim
        ellipsoid(hb, (cx + s * 0.3, 49.6, 6.4), 4.5, 3.9, 2.2, 'LegsPlate', 'plate', col=(1, 1, 1),
                  weights={'thigh_' + side: 0.45, 'shin_' + side: 0.55}, segs=14, rings=5)
        ellipsoid(hb, (cx + s * 0.3, 49.6, 8.0), 2.5, 2.1, 1.0, 'ArmorTrim', 'gold', col=(1, 1, 1),
                  weights={'thigh_' + side: 0.45, 'shin_' + side: 0.55}, segs=12, rings=4)
        for k in range(4):
            a = TAU * k / 4 + 0.6
            ellipsoid(hb, (cx + s * 0.3 + 3.4 * math.cos(a), 49.6 + 2.6 * math.sin(a), 7.4), 0.42, 0.42, 0.35,
                      'ArmorTrim', 'gold', col=(1, 1, 1), weights={'thigh_' + side: 0.45, 'shin_' + side: 0.55}, segs=7, rings=3)
        # thigh strap band
        band = []
        for i in range(14):
            a = TAU * i / 14
            band.append((cx + 9.5 * math.cos(a), 86.0, 0.2 + (8.9 if math.sin(a) >= 0 else 8.7) * math.sin(a)))
        closed_tube(hb, band, [(0.85, 0.8)], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
                    weights={'thigh_' + side: 0.8, 'hips': 0.2}, uv_v=0.2)


def build_gear_gloves(hb):
    """Plate gauntlets: hand backs, wrist cuffs and brass knuckle trim."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 28.7
        ellipsoid(hb, (cx, 71.6, 2.6), 2.9, 4.4, 2.75, 'GlovesPlate', 'plate', col=(1, 1, 1), weights={'hand_' + side: 1.0},
                  segs=14, rings=6)
        # knuckle plate
        ellipsoid(hb, (cx, 69.2, 4.3), 2.2, 1.3, 1.0, 'GlovesPlate', 'plate', col=(0.94, 0.94, 0.94), weights={'hand_' + side: 1.0},
                  segs=12, rings=4)
        # wrist cuff
        cuff = []
        for i in range(14):
            a = TAU * i / 14
            cuff.append((s * 28.0 + 4.9 * math.cos(a), 77.2, 1.5 + 4.9 * math.sin(a)))
        closed_tube(hb, cuff, [(1.25, 1.25)], 8, 'GlovesPlate', 'plate', col=(1, 1, 1),
                    weights={'forearm_' + side: 0.6, 'hand_' + side: 0.4}, uv_v=0.25)
        trim = []
        for i in range(14):
            a = TAU * i / 14
            trim.append((s * 28.0 + 5.15 * math.cos(a), 75.9, 1.5 + 5.15 * math.sin(a)))
        closed_tube(hb, trim, [(0.62, 0.62)], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
                    weights={'forearm_' + side: 0.7, 'hand_' + side: 0.3}, uv_v=0.2)
        # knuckle studs
        for k in range(3):
            ellipsoid(hb, (cx + (k - 1) * 1.2, 68.9, 4.7), 0.35, 0.35, 0.3, 'ArmorTrim', 'gold', col=(1, 1, 1),
                      weights={'hand_' + side: 1.0}, segs=7, rings=3)


def build_gear_boots(hb):
    """Plate greaves (shin shells), ankle bands and sabaton toe caps."""
    for s in (-1, 1):
        side = 'R' if s > 0 else 'L'
        cx = s * 10.0
        rings = [
            {'y': 14.0, 'cz': 0.2, 'rx': 4.95, 'rz': 4.85, 'rz_b': 4.8, 'w': {'shin_' + side: 0.6, 'foot_' + side: 0.4}, 'shade': 0.92},
            {'y': 21.0, 'cz': 0.2, 'rx': 5.2, 'rz': 5.2, 'rz_b': 5.2, 'w': {'shin_' + side: 0.75, 'foot_' + side: 0.25}, 'shade': 0.96},
            {'y': 30.0, 'cz': 0.4, 'rx': 5.5, 'rz': 5.4, 'rz_b': 5.3, 'w': {'shin_' + side: 1.0}, 'shade': 1.0},
            {'y': 39.0, 'cz': 0.8, 'rx': 6.1, 'rz': 6.0, 'rz_b': 5.8, 'w': {'shin_' + side: 1.0}, 'shade': 0.98},
            {'y': 45.5, 'cz': 1.0, 'rx': 6.4, 'rz': 6.3, 'rz_b': 6.2, 'w': {'shin_' + side: 0.7, 'thigh_' + side: 0.3}, 'shade': 0.92},
        ]
        # front + outer arc
        if s > 0:
            phi0, phi1 = math.radians(-75), math.radians(215)
        else:
            phi0, phi1 = math.radians(-35), math.radians(255)
        partial_loft(hb, rings, 14, phi0, phi1, 'BootsPlate', 'plate', col=(1, 1, 1), uv_u=1.0, uv_v=1.0)
        # ankle band trim
        band = []
        for i in range(14):
            a = TAU * i / 14
            band.append((cx + 5.2 * math.cos(a), 20.4, 0.2 + 5.15 * math.sin(a)))
        closed_tube(hb, band, [(0.82, 0.78)], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
                    weights={'shin_' + side: 0.7, 'foot_' + side: 0.3}, uv_v=0.2)
        # sabaton toe cap
        ellipsoid(hb, (cx, 4.7, 9.3), 3.35, 2.2, 1.95, 'BootsPlate', 'plate', col=(1, 1, 1), weights={'foot_' + side: 1.0},
                  segs=14, rings=5)
        ellipsoid(hb, (cx, 4.7, 10.8), 2.1, 1.4, 0.8, 'ArmorTrim', 'gold', col=(1, 1, 1), weights={'foot_' + side: 1.0},
                  segs=10, rings=4)
        # shin ridge line
        ridge = [(cx, 44.6, 7.1), (cx, 38.5, 6.95), (cx, 29.5, 6.1), (cx, 21.5, 5.9), (cx, 15.0, 5.7)]
        tube(hb, ridge, [0.6, 0.68, 0.72, 0.7, 0.55], 7, 'ArmorTrim', 'gold', col=(1, 1, 1),
             weights=[{'shin_' + side: 0.75, 'thigh_' + side: 0.25}, {'shin_' + side: 1.0}, {'shin_' + side: 1.0},
                      {'shin_' + side: 0.8, 'foot_' + side: 0.2}, {'shin_' + side: 0.6, 'foot_' + side: 0.4}],
             ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)


def build_gear_cape(hb):
    """Long battle cape with gold hem trim and fold ridges (cape slot)."""
    ys = [131.5, 124.0, 114.0, 102.0, 88.0, 74.0, 60.0, 46.0, 34.0]
    rings = []
    for k, yy in enumerate(ys):
        t = k / (len(ys) - 1)
        if yy > 121:
            w = {'chest': 1.0}
        elif yy > 109:
            w = {'chest': 0.6, 'cape': 0.4}
        elif yy > 94:
            w = {'cape': 0.8, 'chest': 0.2}
        else:
            w = {'cape': 1.0}
        rings.append({
            'y': yy, 'cz': -10.2 - 5.2 * t, 'rx': 19.0 - 2.6 * t, 'rz': 1.4, 'rz_b': 12.2 + 6.0 * t,
            'shade': 0.98 - 0.07 * t, 'w': w,
        })
    partial_loft(hb, list(reversed(rings)), 20, math.radians(192), math.radians(348), 'CapeCloth', 'weave', col=(1, 1, 1),
                 uv_u=1.0, uv_v=1.6)
    # hem trim tube
    hem = []
    a0, a1 = math.radians(192), math.radians(348)
    for i in range(21):
        a = a0 + (a1 - a0) * i / 20
        hem.append(((19.0 - 2.6) * math.cos(a), 34.0, -10.2 - 5.2 + (12.2 + 6.0) * math.sin(a)))
    tube(hb, hem, [(1.5, 1.2)] * len(hem), 8, 'CapeTrim', 'gold', col=(1, 1, 1), weights={'cape': 1.0},
         ref=(0, 1, 0), cap_start=True, cap_end=True, uv_v=0.25)
    # shoulder clasp trim across the top
    top = []
    for i in range(13):
        a = math.radians(192 + (348 - 192) * i / 12)
        top.append((19.0 * math.cos(a), 131.4, -10.2 + (1.4 if math.sin(a) >= 0 else 12.2) * math.sin(a)))
    tube(hb, top, [(1.25, 1.1)] * len(top), 8, 'CapeTrim', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
         ref=(0, 1, 0), cap_start=True, cap_end=True, uv_v=0.25)
    # fold ridges
    for deg in (205, 225, 245, 270, 295, 315, 335):
        a = math.radians(deg)
        pts = []
        rads = []
        for k, yy in enumerate([130.0, 120.0, 108.0, 95.0, 81.0, 67.0, 54.0, 43.0, 36.5]):
            t = 1.0 - (yy - 34.0) / 97.5
            cz = -10.2 - 5.2 * t - 1.3
            rz_b = 12.2 + 6.0 * t + 1.0
            rx = 19.0 - 2.6 * t
            pts.append((rx * math.cos(a), yy, cz + rz_b * math.sin(a) + 1.0))
            rads.append(0.95 if yy > 90 else 1.1)
        ws = [{'chest': 1.0}, {'chest': 0.7, 'cape': 0.3}, {'cape': 0.9, 'chest': 0.1}, {'cape': 1.0}, {'cape': 1.0},
              {'cape': 1.0}, {'cape': 1.0}, {'cape': 1.0}, {'cape': 1.0}]
        tube(hb, pts, rads, 7, 'CapeCloth', 'weave', col=(0.86, 0.86, 0.86), weights=ws,
             ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=1.2)


def build_gear_pendant(hb):
    """Neck pendant: chain, gold frame and gem (neck slot)."""
    chain = []
    for i in range(24):
        a = TAU * i / 24
        chain.append((7.0 * math.cos(a), 133.4 - 1.2 * abs(math.cos(a)) * 0.3, 0.4 + 7.4 * math.sin(a)))
    closed_tube(hb, chain, [(0.62, 0.62)], 7, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0}, uv_v=0.25)
    # pendant frame
    ribbon(hb, (0, 124.4, 10.8), (0, 118.4, 11.4), 2.6, 1.4, 0.6, 'PendantMetal', 'gold', col=(1, 1, 1),
           weights={'chest': 1.0}, normal=(0, 0, 1))
    ellipsoid(hb, (0, 121.0, 11.6), 2.9, 3.4, 1.3, 'PendantMetal', 'gold', col=(1, 1, 1), weights={'chest': 1.0},
              segs=16, rings=6)
    ellipsoid(hb, (0, 121.0, 12.7), 1.75, 2.2, 0.9, 'PendantGem', 'gem', col=(0.85, 0.85, 0.85), weights={'chest': 1.0},
              segs=14, rings=5)
    # small gold drops around the pendant
    for k in range(5):
        a = math.radians(-60 + 30 * k)
        ellipsoid(hb, (2.9 * math.sin(a), 121.0 + 3.4 * math.cos(a) * 0.7, 11.9), 0.55, 0.55, 0.45, 'PendantMetal', 'gold',
                  col=(1, 1, 1), weights={'chest': 1.0}, segs=8, rings=3)


def build_gear_ring(hb):
    """Gold ring with gem on the left ring finger (ring slot)."""
    cx, cy, cz = -30.6, 68.4, 2.2
    pts = []
    for i in range(14):
        a = TAU * i / 14
        pts.append((cx + 1.45 * math.cos(a), cy, cz + 0.35 * math.sin(a) * 1.1 + 0.25 * math.cos(a)))
    closed_tube(hb, pts, [(0.42, 0.42)], 8, 'RingMetal', 'gold', col=(1, 1, 1), weights={'hand_L': 1.0}, uv_v=0.25)
    ellipsoid(hb, (cx - 1.55, cy, cz + 0.15), 0.62, 0.55, 0.55, 'RingMetal', 'gold', col=(1, 1, 1), weights={'hand_L': 1.0},
              segs=10, rings=4)
    ellipsoid(hb, (cx - 1.85, cy, cz + 0.25), 0.34, 0.33, 0.33, 'RingGem', 'gem', col=(1, 1, 1), weights={'hand_L': 1.0},
              segs=8, rings=3)


def build_gear_quiver(hb):
    """Leather back quiver with brass trim and a stack of arrows (bow gear)."""
    # quiver tube slung over the back, tilted from the right hip up toward the left shoulder
    base = (8.5, 92.0, -11.5)
    tip = (-7.0, 129.0, -13.6)
    pts = [base, (4.0, 101.0, -12.2), (-0.5, 112.0, -12.9), (-4.5, 121.5, -13.3), tip]
    rads = [(4.6, 4.2), (4.7, 4.3), (4.8, 4.4), (4.9, 4.5), (4.9, 4.5)]
    ws = [{'hips': 0.6, 'spine': 0.4}, {'spine': 0.6, 'chest': 0.4}, {'chest': 0.8, 'spine': 0.2}, {'chest': 1.0}, {'chest': 1.0}]
    tube(hb, pts, rads, 14, 'QuiverLeather', 'leather', col=(0.92, 0.88, 0.82), weights=ws, ref=(1, 0, 0),
         cap_start='round', cap_end=False, uv_v=0.9)
    # brass rim and straps
    rim = []
    for i in range(15):
        a = TAU * i / 15
        rim.append((tip[0] + 4.95 * math.cos(a), tip[1], tip[2] + 4.5 * math.sin(a)))
    closed_tube(hb, rim, [(0.75, 0.72)], 7, 'Brass', 'brass', col=(1, 1, 1), weights={'chest': 1.0}, uv_v=0.25)
    band = []
    for i in range(15):
        a = TAU * i / 15
        band.append((0.6 + 4.85 * math.cos(a), 110.0, -12.9 + 4.4 * math.sin(a)))
    closed_tube(hb, band, [(0.72, 0.68)], 7, 'Brass', 'brass', col=(1, 1, 1), weights={'chest': 0.8, 'spine': 0.2}, uv_v=0.25)
    strap = [(8.4, 96.4, -10.6), (5.2, 108.5, -10.4), (0.6, 120.0, -10.9), (-5.6, 129.4, -11.6)]
    tube(hb, strap, [1.05, 1.05, 1.0, 0.95], 8, 'Leather', 'leather', col=(0.80, 0.74, 0.66),
         weights=[{'hips': 0.5, 'spine': 0.5}, {'spine': 0.4, 'chest': 0.6}, {'chest': 1.0}, {'chest': 1.0}],
         ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)
    # arrows protruding from the quiver
    arrow_dir = (-0.16, 0.95, -0.10)
    for k, (ox, oz) in enumerate([(-3.2, 1.4), (-1.0, 2.8), (1.4, 2.6), (3.2, 1.0), (-2.2, 0.4)]):
        bx = tip[0] + ox
        bz = tip[2] + oz
        ln = 11.0 + 1.5 * (k % 3)
        ex = bx + arrow_dir[0] * ln
        ey = tip[1] + arrow_dir[1] * ln
        ez = bz + arrow_dir[2] * ln
        tube(hb, [(bx, tip[1] - 1.5, bz), (ex, ey, ez)], [0.65, 0.6], 7, 'BowWood', 'wood', col=(0.92, 0.88, 0.84),
             weights={'chest': 1.0}, ref=(1, 0, 0), cap_start=False, cap_end='round', uv_v=0.4)
        # fletching vanes (3 flat fins at the top of the shaft)
        for fi in range(3):
            a = TAU * fi / 3 + 0.5
            offx = 1.1 * math.cos(a) * 0.75
            offz = 1.1 * math.sin(a) * 0.7
            tube(hb, [(ex - arrow_dir[0] * 3.4, ey - arrow_dir[1] * 3.4, ez - arrow_dir[2] * 3.4),
                      (ex + offx - arrow_dir[0] * 0.4, ey + 0.6, ez + offz - arrow_dir[2] * 0.4)],
                 [(0.45, 0.14), (0.22, 0.12)], 6, 'ArrowMetal', 'metal', col=(0.94, 0.94, 0.94),
                 weights={'chest': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)


# =====================================================================
#  Weapons (each mesh is skinned to hand_R; authored in the rest frame)
# =====================================================================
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


def build_weapon_sword(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    # blade: long tapered double-edged blade from guard to tip (along +n)
    blade_pts = [wpos(n, u, v, 6.0, 0, 0), wpos(n, u, v, 28.0, 0, 0), wpos(n, u, v, 46.0, 0, 0),
                 wpos(n, u, v, 56.0, 0, 0), wpos(n, u, v, 61.0, 0, 0)]
    blade_rads = [(0.55, 3.2), (0.5, 3.4), (0.42, 2.8), (0.32, 1.5), (0.12, 0.35)]
    tube(hb, blade_pts, blade_rads, 10, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0),
         cap_start=False, cap_end='round', uv_v=1.2)
    # fuller (central ridge) on both faces
    tube(hb, [wpos(n, u, v, 7.5, 0, 3.1), wpos(n, u, v, 30.0, 0, 3.35), wpos(n, u, v, 48.0, 0, 2.2)],
         [(0.38, 0.7), (0.36, 0.75), (0.24, 0.5)], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    tube(hb, [wpos(n, u, v, 7.5, 0, -3.1), wpos(n, u, v, 30.0, 0, -3.35), wpos(n, u, v, 48.0, 0, -2.2)],
         [(0.38, 0.7), (0.36, 0.75), (0.24, 0.5)], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    # crossguard: bar across the blade base with curled ends and a gem
    guard_pts = [wpos(n, u, v, 4.8, -5.6, 0), wpos(n, u, v, 5.6, -2.0, 0), wpos(n, u, v, 5.8, 0, 0),
                 wpos(n, u, v, 5.6, 2.0, 0), wpos(n, u, v, 4.8, 5.6, 0)]
    tube(hb, guard_pts, [(1.1, 1.5), (1.35, 1.7), (1.5, 1.9), (1.35, 1.7), (1.1, 1.5)], 10, 'WeaponAccent', 'gold',
         col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    for sgn in (-1, 1):
        ellipsoid(hb, wpos(n, u, v, 4.4, sgn * 5.4, 0), 1.1, 1.1, 1.1, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
                  segs=10, rings=4)
    ellipsoid(hb, wpos(n, u, v, 5.8, 0, 0.0), 1.45, 1.45, 0.95, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=12, rings=4)
    # grip (leather-wrapped handle along -n from the guard to the pommel)
    grip_pts = [wpos(n, u, v, 4.2, 0, 0), wpos(n, u, v, 0.8, 0, 0), wpos(n, u, v, -3.4, 0, 0)]
    tube(hb, grip_pts, [(1.15, 1.95), (1.25, 2.05), (1.35, 2.2)], 12, 'WeaponWood', 'wood', col=(0.9, 0.86, 0.8),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=0.5)
    # grip wraps (brass bands)
    for al in (3.2, 1.2, -1.2, -2.9):
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(wpos(n, u, v, al, 2.35 * math.sin(a), 2.0 * math.cos(a)))
        closed_tube(hb, ring, [(0.45, 0.4)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    # pommel
    ellipsoid(hb, wpos(n, u, v, -4.2, 0, 0), 1.85, 1.85, 1.85, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=5)
    ellipsoid(hb, wpos(n, u, v, -5.4, 0, 0), 0.85, 0.85, 0.85, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=10, rings=4)


def build_weapon_scimitar(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    # curved single-edged blade: path bows to the right (+v) then curves up toward the tip
    pts = [wpos(n, u, v, 5.6, 0, 0), wpos(n, u, v, 15.0, 0, 2.2), wpos(n, u, v, 26.0, 0, 5.0),
           wpos(n, u, v, 36.0, 0, 7.6), wpos(n, u, v, 45.0, 0, 9.8), wpos(n, u, v, 51.5, 0, 11.4)]
    rads = [(0.55, 2.9), (0.5, 3.3), (0.42, 3.3), (0.3, 2.7), (0.16, 1.7), (0.05, 0.3)]
    tube(hb, pts, rads, 10, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0),
         cap_start=False, cap_end='round', uv_v=1.2)
    # back ridge (spine) along the blade
    tube(hb, [wpos(n, u, v, 6.5, 0, -2.9), wpos(n, u, v, 15.0, 0, -0.7), wpos(n, u, v, 26.0, 0, 2.1),
              wpos(n, u, v, 35.5, 0, 4.7), wpos(n, u, v, 44.0, 0, 6.7)],
         [(0.34, 0.6), (0.32, 0.6), (0.3, 0.55), (0.26, 0.45), (0.2, 0.4)], 7, 'WeaponAccent', 'gold', col=(1, 1, 1),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    # guard: crescent grip guard across the blade base
    guard_pts = [wpos(n, u, v, 4.8, -4.6, 0), wpos(n, u, v, 5.5, -1.8, 0), wpos(n, u, v, 5.8, 0, 0),
                 wpos(n, u, v, 5.4, 1.8, 0), wpos(n, u, v, 4.6, 4.4, 0)]
    tube(hb, guard_pts, [(1.0, 1.35), (1.25, 1.55), (1.4, 1.8), (1.25, 1.55), (1.0, 1.35)], 10, 'WeaponAccent', 'gold',
         col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, wpos(n, u, v, 5.7, 0, 0), 1.35, 1.35, 0.9, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=12, rings=4)
    # grip (curved handle)
    grip_pts = [wpos(n, u, v, 4.2, 0, 0), wpos(n, u, v, 0.6, 0, -1.4), wpos(n, u, v, -3.2, 0, -3.0)]
    tube(hb, grip_pts, [(1.1, 1.8), (1.2, 1.95), (1.35, 2.1)], 12, 'WeaponWood', 'wood', col=(0.9, 0.86, 0.8),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=0.5)
    for al, rg in ((3.0, 0.8), (1.0, -0.1), (-1.0, -0.75), (-2.6, -1.35)):
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(wpos(n, u, v, al, 2.15 * math.sin(a), rg + 1.95 * math.cos(a)))
        closed_tube(hb, ring, [(0.42, 0.38)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    ellipsoid(hb, wpos(n, u, v, -4.0, 0, -3.6), 1.75, 1.75, 1.75, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=5)
    ellipsoid(hb, wpos(n, u, v, -5.1, 0, -4.4), 0.8, 0.8, 0.8, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=10, rings=4)


def build_weapon_axe(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    # shaft (wooden haft along +n)
    tube(hb, [wpos(n, u, v, 5.0, 0, 0), wpos(n, u, v, 30.0, 0, 0), wpos(n, u, v, 52.0, 0, 0)],
         [(1.25, 1.35), (1.35, 1.45), (1.25, 1.35)], 12, 'WeaponWood', 'wood', col=(0.92, 0.88, 0.82), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=0.9)
    # axe head: two fan-shaped blades either side of the haft near the top
    for sgn in (-1, 1):
        # blade as a flattened curved wedge (loft-like along u)
        blade_pts = [wpos(n, u, v, 38.0, sgn * 2.0, 0), wpos(n, u, v, 41.0, sgn * 7.5, 0),
                     wpos(n, u, v, 44.5, sgn * 10.5, 0), wpos(n, u, v, 48.0, sgn * 8.5, 0), wpos(n, u, v, 47.0, sgn * 2.0, 0)]
        blade_rads = [(1.0, 0.35), (1.5, 0.3), (2.3, 0.25), (1.4, 0.3), (0.9, 0.4)]
        tube(hb, blade_pts, blade_rads, 10, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0),
             cap_start='round', cap_end='round', uv_v=0.8)
        # cutting edge trim on the outer rim
        edge = [wpos(n, u, v, 39.6, sgn * 2.6, 0.0), wpos(n, u, v, 42.2, sgn * 7.9, 0.0),
                wpos(n, u, v, 44.5, sgn * 11.1, 0.0), wpos(n, u, v, 48.5, sgn * 8.8, 0.0), wpos(n, u, v, 48.0, sgn * 2.2, 0.0)]
        tube(hb, edge, [0.75, 0.85, 0.95, 0.8, 0.65], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    # top spike / crowning cap
    tube(hb, [wpos(n, u, v, 49.0, 0, 0), wpos(n, u, v, 56.0, 0, 0)], [1.2, 0.35], 9, 'WeaponMetal', 'metal', col=(1, 1, 1),
         weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end='round', uv_v=0.5)
    # brass collar bands on the haft
    for al in (36.0, 47.5, 8.0, 2.0):
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(wpos(n, u, v, al, 1.75 * math.sin(a), 1.7 * math.cos(a)))
        closed_tube(hb, ring, [(0.5, 0.42)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    ellipsoid(hb, wpos(n, u, v, -1.5, 0, 0), 1.75, 1.75, 1.75, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=5)
    ellipsoid(hb, wpos(n, u, v, -2.6, 0, 0), 0.8, 0.8, 0.8, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=10, rings=4)


def build_weapon_mace(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    # shaft
    tube(hb, [wpos(n, u, v, 3.4, 0, 0), wpos(n, u, v, 22.0, 0, 0), wpos(n, u, v, 42.0, 0, 0)],
         [(1.1, 1.15), (1.15, 1.2), (1.05, 1.1)], 12, 'WeaponWood', 'wood', col=(0.92, 0.88, 0.82), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end=True, uv_v=0.8)
    # flanged mace head: central core + radiating flanges around the top
    core = wpos(n, u, v, 49.0, 0, 0)
    ellipsoid(hb, core, 4.6, 4.6, 4.6, 'WeaponMetal', 'metal', col=(1, 1, 1), weights=w, segs=18, rings=8)
    ellipsoid(hb, wpos(n, u, v, 52.4, 0, 0), 1.6, 1.6, 1.6, 'WeaponMetal', 'metal', col=(0.94, 0.94, 0.94), weights=w,
              segs=12, rings=5)
    for k in range(8):
        a = TAU * k / 8 + 0.35
        ang_u = math.cos(a)
        ang_r = math.sin(a)
        flange_pts = [wpos(n, u, v, 47.0, ang_u * 3.2, ang_r * 3.2), wpos(n, u, v, 49.0, ang_u * 7.6, ang_r * 7.6),
                      wpos(n, u, v, 50.4, ang_u * 6.2, ang_r * 6.2)]
        tube(hb, flange_pts, [(1.6, 0.85), (1.9, 1.15), (1.2, 0.75)], 9, 'WeaponMetal', 'metal', col=(1, 1, 1),
             weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.5)
        tube(hb, [wpos(n, u, v, 50.2, ang_u * 7.3, ang_r * 7.3), wpos(n, u, v, 50.9, ang_u * 7.9, ang_r * 7.9)],
             [0.75, 0.5], 7, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.3)
    # collar bands and pommel
    for al in (39.0, 43.2, 5.0):
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(wpos(n, u, v, al, 1.5 * math.sin(a), 1.45 * math.cos(a)))
        closed_tube(hb, ring, [(0.52, 0.45)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    ellipsoid(hb, wpos(n, u, v, -2.4, 0, 0), 1.85, 1.85, 1.85, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=5)
    ellipsoid(hb, wpos(n, u, v, -3.6, 0, 0), 0.85, 0.85, 0.85, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=10, rings=4)


def _wand_handle(hb, w, length, band_al, gem_at, gem_rad):
    n, u, v = weapon_frame()
    tube(hb, [wpos(n, u, v, 0.0, 0, 0), wpos(n, u, v, length * 0.33, 0, 0), wpos(n, u, v, length * 0.66, 0, 0),
              wpos(n, u, v, length, 0, 0)], [(1.15, 1.5), (1.25, 1.6), (1.3, 1.65), (1.15, 1.45)], 12,
         'WeaponWood', 'wood', col=(0.92, 0.88, 0.82), weights=w, ref=wvec(n, u, v, 0, 1, 0),
         cap_start=True, cap_end=True, uv_v=0.9)
    for al in band_al:
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(wpos(n, u, v, al, 1.72 * math.sin(a), 1.6 * math.cos(a)))
        closed_tube(hb, ring, [(0.5, 0.42)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    gx = wpos(n, u, v, gem_at, 0, 0)
    ellipsoid(hb, gx, gem_rad, gem_rad, gem_rad, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=14, rings=6)
    ellipsoid(hb, wpos(n, u, v, gem_at - 0.2, 0, 0), gem_rad * 1.35, gem_rad * 1.0, gem_rad * 1.35,
              'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, rings=4)


def build_weapon_wand(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    _wand_handle(hb, w, 16.0, [3.0, 8.0, 13.5], 16.5, 2.6)
    # crystal halo prongs around the tip gem
    for k in range(5):
        a = TAU * k / 5 + 0.3
        cu, cv = math.cos(a), math.sin(a)
        tube(hb, [wpos(n, u, v, 15.2, cu * 1.6, cv * 1.6), wpos(n, u, v, 19.6, cu * 3.4, cv * 3.4),
                  wpos(n, u, v, 20.8, cu * 4.4, cv * 4.4)], [1.1, 0.85, 0.45], 8, 'WeaponMetal', 'metal', col=(1, 1, 1),
             weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, wpos(n, u, v, -1.8, 0, 0), 1.4, 1.4, 1.4, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=12, rings=4)


def build_weapon_orb(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    _wand_handle(hb, w, 12.0, [2.4, 6.6, 10.8], 12.6, 2.2)
    # large floating crystal orb cradled above the shaft in a filigree claw
    for k in range(6):
        a = TAU * k / 6 + 0.25
        cu, cv = math.cos(a), math.sin(a)
        tube(hb, [wpos(n, u, v, 12.0, cu * 1.4, cv * 1.4), wpos(n, u, v, 15.0, cu * 3.8, cv * 3.8),
                  wpos(n, u, v, 19.0, cu * 3.6, cv * 3.6), wpos(n, u, v, 22.2, cu * 1.6, cv * 1.6)],
             [1.15, 1.0, 0.95, 0.8], 8, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.4)
    ellipsoid(hb, wpos(n, u, v, 19.4, 0, 0), 5.3, 5.3, 5.3, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w,
              segs=20, rings=10)
    ellipsoid(hb, wpos(n, u, v, 20.0, 0, 0), 2.3, 2.3, 2.3, 'WeaponGem', 'gem', col=(1.0, 1.0, 1.0), weights=w,
              segs=14, rings=6)


def build_weapon_staff(hb):
    n, u, v = weapon_frame()
    w = 'hand_R'
    # long wooden staff
    tube(hb, [wpos(n, u, v, -8.0, 0, 0), wpos(n, u, v, 4.0, 0, 0), wpos(n, u, v, 30.0, 0, 0),
              wpos(n, u, v, 60.0, 0, 0)], [(1.35, 1.45), (1.55, 1.65), (1.45, 1.55), (1.5, 1.6)], 12,
         'WeaponWood', 'wood', col=(0.92, 0.88, 0.82), weights=w, ref=wvec(n, u, v, 0, 1, 0),
         cap_start='round', cap_end='round', uv_v=1.4)
    # carved bands along the shaft
    for al in (-4.5, 2.0, 22.0, 38.0, 52.0):
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(wpos(n, u, v, al, 1.9 * math.sin(a), 1.75 * math.cos(a)))
        closed_tube(hb, ring, [(0.55, 0.46)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    # headpiece: crescent prongs cradling a glowing crystal at the tip
    for k in range(4):
        a = TAU * k / 4 + 0.4
        cu, cv = math.cos(a), math.sin(a)
        tube(hb, [wpos(n, u, v, 59.0, cu * 1.6, cv * 1.6), wpos(n, u, v, 62.0, cu * 4.0, cv * 4.0),
                  wpos(n, u, v, 66.5, cu * 5.0, cv * 5.0), wpos(n, u, v, 69.0, cu * 3.4, cv * 3.4),
                  wpos(n, u, v, 70.2, cu * 1.2, cv * 1.2)], [1.25, 1.1, 1.0, 0.85, 0.55], 9, 'WeaponMetal', 'metal',
             col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.5)
    ellipsoid(hb, wpos(n, u, v, 65.0, 0, 0), 4.4, 4.4, 4.4, 'WeaponGem', 'gem', col=(0.96, 0.96, 0.96), weights=w,
              segs=18, rings=8)
    ellipsoid(hb, wpos(n, u, v, 65.0, 0, 0), 2.0, 2.0, 2.0, 'WeaponGem', 'gem', col=(1.0, 1.0, 1.0), weights=w,
              segs=12, rings=5)


def build_weapon_tome(hb):
    """Grimoire held in the right hand: leather-bound book with brass corners and gem seal."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    # cover boards (front and back, thick leather slabs) in the u-v plane, spine along u (up at rest)
    # local axes: book width along u, thickness along n, height along v
    bdefs = [
        (wpos(n, u, v, 1.5, 0, 0.0), wpos(n, u, v, 1.5, 0, 10.0), 7.0, 7.2, 0.9),
    ]
    for (p0, p1, half_w, half_h, th) in bdefs:
        ribbon(hb, p0, p1, half_h, half_h, th, 'QuiverLeather', 'leather', col=(0.92, 0.88, 0.82), weights=w,
               normal=wvec(n, u, v, 0, 1, 0))
    # raised cover relief: corner brass fittings and center seal
    for sgn in (-1, 1):
        for sv in (-1, 1):
            cx = wpos(n, u, v, 1.5 + 0.85, 0, sv * 9.3)
            ellipsoid(hb, cx, 1.1, 1.1, 0.9, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=10, rings=4)
    ellipsoid(hb, wpos(n, u, v, 2.5, 0, 0), 3.3, 4.2, 1.3, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w,
              segs=16, rings=5)
    ellipsoid(hb, wpos(n, u, v, 2.9, 0, 0), 1.8, 2.5, 0.9, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=14, rings=5)
    # spine (rounded leather tube along v at the binding side u=+x direction -> v axis? v is the right axis, which maps to book height)
    spine_pts = [wpos(n, u, v, 0.2, 0, -7.4), wpos(n, u, v, 0.2, 0, -3.4), wpos(n, u, v, 0.2, 0, 0.0),
                 wpos(n, u, v, 0.2, 0, 3.4), wpos(n, u, v, 0.2, 0, 7.4)]
    tube(hb, spine_pts, [(1.6, 1.3)] * 5, 12, 'QuiverLeather', 'leather', col=(0.80, 0.76, 0.70), weights=w,
         ref=wvec(n, u, v, 0, 1, 0), cap_start='round', cap_end='round', uv_v=0.6)
    for sv in (-5.0, 0.0, 5.0):
        ring = []
        for i in range(10):
            a = TAU * i / 10
            ring.append(wpos(n, u, v, 0.2 + 1.55 * math.cos(a), 0.9 * math.sin(a) + 0.5 * 1.0 * math.cos(a) * 0, sv))
        closed_tube(hb, ring, [(0.5, 0.45)], 6, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, ref=wvec(n, u, v, 0, 0, 1), uv_v=0.2)
    # glowing rune page visible at the top edge (a thin bright band)
    ribbon(hb, wpos(n, u, v, 1.7, 0, -6.6), wpos(n, u, v, 1.7, 0, 6.6), 0.35, 0.35, 0.25, 'WeaponGem', 'gem',
           col=(0.92, 0.92, 0.92), weights=w, normal=wvec(n, u, v, 0, 1, 0))


def build_weapon_bow(hb, kind):
    """Bow held in the right hand. Limb axis is u (vertical when the arm is raised),
    the belly bows toward +n (forward when aiming) and the string runs on the belly side;
    riser thickness lies along v."""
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
        pts.append(bp(0.0, 0.0, 0.0)); rads.append((thickness * 1.35, thickness * 1.9))
        pts.append(bp(belly * 0.34, side * limb_len * 0.12, 0.0)); rads.append((thickness * 1.2, thickness * 1.75))
        pts.append(bp(belly * 0.72, side * limb_len * 0.26, 0.0)); rads.append((thickness * 1.05, thickness * 1.55))
        pts.append(bp(belly * 0.94, side * limb_len * 0.42, 0.0)); rads.append((thickness * 0.92, thickness * 1.3))
        pts.append(bp(belly * 1.02, side * limb_len * 0.60, 0.0)); rads.append((thickness * 0.82, thickness * 1.05))
        pts.append(bp(belly * 1.02, side * limb_len * 0.76, 0.0)); rads.append((thickness * 0.72, thickness * 0.86))
        pts.append(bp(belly * 0.92, side * limb_len * 0.90, 0.0)); rads.append((thickness * 0.62, thickness * 0.72))
        pts.append(bp(belly * 0.70, side * limb_len * 1.0, 0.0)); rads.append((thickness * 0.5, thickness * 0.6))
        return pts, rads

    for side in (1, -1):
        pts, rads = bow_path(side)
        tube(hb, pts, rads, 10, 'BowWood', 'wood', col=(0.92, 0.88, 0.82), weights=w, ref=belly_ref,
             cap_start=False, cap_end='round', uv_v=1.0)
        tip_pt = bp(belly * 0.70, side * limb_len, 0.0)
        ellipsoid(hb, tip_pt, 1.25, 1.25, 1.25, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=12, rings=5)
        ellipsoid(hb, bp(belly * 0.70, side * (limb_len + 0.5), 0.0), 0.72, 0.72, 0.72,
                  'WeaponGem', 'gem', col=(0.95, 0.95, 0.95), weights=w, segs=10, rings=4)
        for frac in (0.22, 0.46, 0.68):
            px = bp(belly * (0.30 + 0.62 * frac), side * limb_len * (0.22 + 0.5 * frac), 0.0)
            ellipsoid(hb, px, 1.35, 1.35, 1.05, 'WeaponAccent', 'gold', col=(1, 1, 1), weights=w, segs=10, rings=4)
    # riser grip wrap (leather) and brass bands
    for frac in (-0.08, 0.0, 0.08):
        ring = []
        for i in range(12):
            a = TAU * i / 12
            ring.append(bp(1.6 * math.cos(a), frac * limb_len, 1.1 * math.sin(a)))
        closed_tube(hb, ring, [(0.75, 0.7)], 7, 'QuiverLeather', 'leather', col=(0.84, 0.80, 0.74), weights=w,
                    ref=wvec(n, u, v, 0, 1, 0), uv_v=0.3)
    # bowstring: taut line between the two limb tips on the belly side
    top_tip = bp(belly * 0.70, limb_len, 0.0)
    bot_tip = bp(belly * 0.70, -limb_len, 0.0)
    mid_pts = [top_tip, bp(belly * 0.70 + 0.4, limb_len * 0.5, 0.0), bp(belly * 0.70 + 0.25, 0.0, 0.0),
               bp(belly * 0.70 + 0.4, -limb_len * 0.5, 0.0), bot_tip]
    tube(hb, mid_pts, [(0.5, 0.5), (0.42, 0.42), (0.5, 0.5), (0.42, 0.42), (0.5, 0.5)], 7, 'BowString', 'cloth',
         col=(0.92, 0.90, 0.86), weights=w, ref=wvec(n, u, v, 1, 0, 0), cap_start=True, cap_end=True, uv_v=0.5)
    if kind == 'storm':
        for side in (1, -1):
            ellipsoid(hb, bp(belly * 0.86, side * limb_len * 0.52, 0.0), 1.45, 1.45, 1.25, 'WeaponGem', 'gem',
                      col=(0.95, 0.95, 0.95), weights=w, segs=12, rings=5)
        ellipsoid(hb, bp(belly * 0.52, 0.0, 0.0), 1.7, 1.7, 1.7, 'WeaponGem', 'gem', col=(0.95, 0.95, 0.95),
                  weights=w, segs=12, rings=5)
    if kind == 'long':
        for side in (1, -1):
            ellipsoid(hb, bp(belly * 0.96, side * limb_len * 0.68, 0.0), 1.5, 1.5, 1.2, 'WeaponAccent', 'gold',
                      col=(1, 1, 1), weights=w, segs=10, rings=4)


def build_weapon_bow_arrows(hb):
    """Spare arrows tucked along the bow limb at the grip (quiver arrows are separate)."""
    n, u, v = weapon_frame()
    w = 'hand_R'
    limb_len = 32.0  # longest bow so arrows stay inside the limb span for every bow kind
    for off in (-1.0, 1.0):
        a_n = 1.35
        a_v = 2.2 * off
        base = wpos(n, u, v, a_n, -limb_len * 0.62, a_v)
        tip = wpos(n, u, v, a_n, limb_len * 0.30, a_v)
        tube(hb, [base, tip], [(0.6, 0.6), (0.52, 0.52)], 7, 'BowWood', 'wood', col=(0.92, 0.88, 0.84), weights=w,
             ref=wvec(n, u, v, 0, 1, 0), cap_start=True, cap_end='round', uv_v=0.4)
        # arrowhead
        tube(hb, [tip, wpos(n, u, v, a_n, limb_len * 0.32, a_v)], [(0.5, 0.85), (0.05, 0.1)], 7, 'ArrowMetal', 'metal',
             col=(0.96, 0.96, 0.96), weights=w, ref=wvec(n, u, v, 0, 1, 0), cap_start=False, cap_end='round', uv_v=0.3)
        # fletching near the tail
        for fi in range(3):
            a = TAU * fi / 3 + 0.4
            tube(hb, [wpos(n, u, v, a_n, -limb_len * 0.60, a_v + 1.0 * math.cos(a)),
                      wpos(n, u, v, a_n, -limb_len * 0.46, a_v + 0.5 * math.cos(a))],
                 [(0.3, 0.55), (0.2, 0.4)], 6, 'ArrowMetal', 'metal', col=(0.90, 0.90, 0.90), weights=w,
                 ref=wvec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.3)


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
    u = for_ - n * for_.dot(n)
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


def build_shield_round(hb):
    """Round wooden/plated shield: dome plate facing along +n, rim, boss and emblem."""
    n, u, v = shield_frame()
    w = 'forearm_L'
    # dome plate: build as a set of concentric rings in the u-v plane, bulging along +n
    R = 13.2
    rings_data = [(0.96, 0.35), (0.86, 1.5), (0.70, 2.6), (0.48, 3.3), (0.24, 3.7), (0.08, 3.9)]
    rows = []
    for frac, bulge in rings_data:
        row = []
        for j in range(25):
            a = TAU * (j % 24) / 24
            row.append(hb.vert(spos(n, u, v, bulge, frac * R * math.cos(a), frac * R * math.sin(a)),
                               'plate', (j / 24) * 1.0, frac * 1.0, (1, 1, 1), 'ShieldPlate', w))
        rows.append(row)
    for k in range(len(rows) - 1):
        for j in range(24):
            a = rows[k][j]; b = rows[k][j + 1]; d = rows[k + 1][j]; c = rows[k + 1][j + 1]
            # rows advance toward +n (outward); winding as loft
            hb.tri(a, d, c); hb.tri(a, c, b)
    # center cap
    ci = hb.vert(spos(n, u, v, 4.0, 0, 0), 'plate', 0.5, 1.0, (0.97, 0.97, 0.97), 'ShieldPlate', w)
    last = rows[-1]
    for j in range(24):
        hb.tri(ci, last[j + 1], last[j])
    # back rim wall (thickness) and rim trim tube around the circumference
    rim = []
    for i in range(25):
        a = TAU * (i % 24) / 24
        rim.append(spos(n, u, v, 0.0, R * math.cos(a), R * math.sin(a)))
    tube(hb, rim, [(1.25, 1.25)] * 25, 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
         ref=svec(n, u, v, 1, 0, 0), cap_start=False, cap_end=False, uv_v=0.3)
    rim2 = []
    for i in range(25):
        a = TAU * (i % 24) / 24
        rim2.append(spos(n, u, v, 0.3, (R + 1.1) * math.cos(a), (R + 1.1) * math.sin(a)))
    tube(hb, rim2, [(0.85, 0.85)] * 25, 7, 'ShieldPlate', 'plate', col=(0.86, 0.86, 0.86), weights=w,
         ref=svec(n, u, v, 1, 0, 0), cap_start=False, cap_end=False, uv_v=0.2)
    # boss and emblem
    ellipsoid(hb, spos(n, u, v, 4.3, 0, 0), 4.3, 4.3, 1.6, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
              segs=18, rings=6)
    ellipsoid(hb, spos(n, u, v, 5.0, 0, 0), 2.5, 2.5, 1.1, 'ShieldEmblem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=16, rings=5)
    for k in range(8):
        a = TAU * k / 8
        ellipsoid(hb, spos(n, u, v, 2.2 + 1.2 * 0.0, 8.8 * math.cos(a), 8.8 * math.sin(a)), 1.15, 1.15, 0.85,
                  'ShieldTrim', 'gold', col=(1, 1, 1), weights=w, segs=10, rings=4)
    # radial bands from the boss to the rim
    for k in range(4):
        a = TAU * k / 4 + 0.6
        ca, sa = math.cos(a), math.sin(a)
        pts = [spos(n, u, v, 4.5, 4.3 * ca, 4.3 * sa), spos(n, u, v, 2.6, 6.6 * ca, 6.6 * sa),
               spos(n, u, v, 0.9, 11.6 * ca, 11.6 * sa)]
        tube(hb, pts, [(0.85, 0.7), (0.9, 0.75), (0.8, 0.7)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
             ref=svec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)


def build_shield_kite(hb):
    """Kite shield: tapered plate with pointed bottom, gold rim, boss and gem emblem."""
    n, u, v = shield_frame()
    w = 'forearm_L'
    R = 13.6
    rings_data = [(0.96, 0.35), (0.86, 1.5), (0.70, 2.6), (0.48, 3.3), (0.24, 3.7), (0.08, 3.9)]
    rows = []
    for frac, bulge in rings_data:
        row = []
        for j in range(25):
            a = TAU * (j % 24) / 24
            # kite shaping: narrower toward the bottom (-u)
            ca = math.cos(a)
            sa = math.sin(a)
            wid = 1.0 - 0.28 * (ca < 0) * abs(ca)
            row.append(hb.vert(spos(n, u, v, bulge, frac * R * ca, frac * R * sa * wid),
                               'plate', (j / 24) * 1.0, frac * 1.0, (1, 1, 1), 'ShieldPlate', w))
        rows.append(row)
    for k in range(len(rows) - 1):
        for j in range(24):
            a = rows[k][j]; b = rows[k][j + 1]; d = rows[k + 1][j]; c = rows[k + 1][j + 1]
            hb.tri(a, d, c); hb.tri(a, c, b)
    ci = hb.vert(spos(n, u, v, 4.0, 0, 0), 'plate', 0.5, 1.0, (0.97, 0.97, 0.97), 'ShieldPlate', w)
    last = rows[-1]
    for j in range(24):
        hb.tri(ci, last[j + 1], last[j])
    rim = []
    for i in range(25):
        a = TAU * (i % 24) / 24
        ca = math.cos(a); sa = math.sin(a)
        wid = 1.0 - 0.28 * (ca < 0) * abs(ca)
        rim.append(spos(n, u, v, 0.0, R * ca, R * sa * wid))
    tube(hb, rim, [(1.25, 1.25)] * 25, 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
         ref=svec(n, u, v, 1, 0, 0), cap_start=False, cap_end=False, uv_v=0.3)
    ellipsoid(hb, spos(n, u, v, 4.3, 0, 0), 4.3, 4.3, 1.6, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
              segs=18, rings=6)
    ellipsoid(hb, spos(n, u, v, 5.0, 0, 0), 2.5, 2.5, 1.1, 'ShieldEmblem', 'gem', col=(0.95, 0.95, 0.95), weights=w,
              segs=16, rings=5)
    # vertical keel ridge along the shield center line (u axis)
    tube(hb, [spos(n, u, v, 3.5, 4.0, 0), spos(n, u, v, 2.2, 7.6, 0), spos(n, u, v, 0.7, 12.8, 0)],
         [0.75, 0.9, 0.75], 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w, ref=svec(n, u, v, 1, 0, 0),
         cap_start='round', cap_end='round', uv_v=0.4)
    tube(hb, [spos(n, u, v, 3.5, -4.0, 0), spos(n, u, v, 2.2, -7.6, 0), spos(n, u, v, 0.7, -12.4, 0)],
         [0.75, 0.9, 0.75], 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w, ref=svec(n, u, v, 1, 0, 0),
         cap_start='round', cap_end='round', uv_v=0.4)
    for k in range(4):
        a = TAU * k / 4 + 0.6
        ca, sa = math.cos(a), math.sin(a)
        wid = 1.0 - 0.28 * (ca < 0) * abs(ca)
        pts = [spos(n, u, v, 4.5, 4.3 * ca, 4.3 * sa * wid), spos(n, u, v, 2.6, 6.6 * ca, 6.6 * sa * wid),
               spos(n, u, v, 0.9, 11.6 * ca, 11.6 * sa * wid)]
        tube(hb, pts, [(0.85, 0.7), (0.9, 0.75), (0.8, 0.7)], 8, 'ShieldTrim', 'gold', col=(1, 1, 1), weights=w,
             ref=svec(n, u, v, 1, 0, 0), cap_start='round', cap_end='round', uv_v=0.4)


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
        mat.use_backface_culling = True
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
    ('HeroGearHelm', lambda: _hb('HeroGearHelm', build_gear_helm), False),
    ('HeroGearHood', lambda: _hb('HeroGearHood', build_gear_hood), False),
    ('HeroGearLegs', lambda: _hb('HeroGearLegs', build_gear_legs), False),
    ('HeroGearGloves', lambda: _hb('HeroGearGloves', build_gear_gloves), False),
    ('HeroGearBoots', lambda: _hb('HeroGearBoots', build_gear_boots), False),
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
        'show': ['HeroBody', 'HeroGearArmor', 'HeroGearHood', 'HeroGearLegs', 'HeroGearBoots',
                 'HeroGearCape', 'HeroGearPendant', 'HeroWeaponStaff', 'HeroShieldRound'],
    },
    'bow': {
        'clip': ('Bow', 0.42), 'cam': (0.64, -0.80, 0.40), 'dist': 240.0, 'target_z': 86.0,
        'show': ['HeroBody', 'HeroHair', 'HeroGearArmor', 'HeroGearLegs', 'HeroGearBoots', 'HeroGearCape',
                 'HeroGearQuiver', 'HeroWeaponBowLong'],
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
    'hood': {
        'clip': ('Idle', 0.30), 'cam': (0.42, -0.86, 0.12), 'dist': 82.0, 'target_z': 150.0,
        'show': ['HeroBody', 'HeroGearHood', 'HeroGearArmor', 'HeroGearCape', 'HeroGearPendant'],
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
    target = Vector((0.0, 0.0, shot['target_z']))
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
            'gear': ['HeroGearArmor', 'HeroGearHelm', 'HeroGearHood', 'HeroGearLegs', 'HeroGearGloves',
                     'HeroGearBoots', 'HeroGearCape', 'HeroGearPendant', 'HeroGearRing', 'HeroGearQuiver'],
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

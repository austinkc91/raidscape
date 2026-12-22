#!/usr/bin/env python3
"""
Raidscape home-grown enemy model generator.

Builds every enemy archetype from scratch -- skeletons, zombies, goblins,
giant spiders, hostile raiders, wraiths, cultists, stone golems, the lich,
Goblin Warlord, Elder Treant and Wolf Matriarch -- and exports them as
rigged glTF-binary `.glb` models for the Three.js scene.

Each model is a smooth-shaded, skin-bound mesh with a hand-painted 4x4 atlas
(shared `enemies/enemy_atlas.png` + tangent-space `enemies/enemy_normal.png`)
and two materials: `EnemyBody` (tinted at runtime by rank / hit flash) and
`EnemyTrim` (near-white brushed metal, tinted at runtime by rank colour so
elites, champions and bosses stand out). Every GLB carries the same 8 clips:
Idle, Walk, Alert, Attack, Cast, Slam, Hit and Death.

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_enemy_models.py -- [options]

Options:
    --previews DIR   render EEVEE preview PNGs into DIR (one sheet per model)
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map
    --only a,b       build only the named models (default: all)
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
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'enemies')
ATLAS_URI = 'enemies/enemy_atlas.png'
NORMAL_URI = 'enemies/enemy_normal.png'

# =====================================================================
#  Atlas: 4x4 cells of 256 px, each a 240 px periodic tile with 8 px wrap
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'bone', 'flesh', 'green_skin', 'skin',
    'crimson', 'shroud', 'dark_cloth', 'leather',
    'metal', 'trim', 'wood', 'leaf',
    'fur', 'stone', 'chitin', 'glow',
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
def _cell_bone(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    pores = pfbm(seed + 9, w, h, 42, 42, 2)
    crack_f = np.abs(pfbm(seed + 13, w, h, 7, 9, 2) - 0.5) * 2.0
    crack = _clamp01((0.17 - crack_f) / 0.17)
    stain = pfbm(seed + 17, w, h, 4, 4, 2)
    shade = _clamp01(0.50 + 0.19 * n1 + 0.10 * n2 + 0.06 * pores + 0.09 * stain)
    col = _ramp(shade, [(0.0, (0.36, 0.28, 0.16)), (0.24, (0.66, 0.56, 0.38)),
                        (0.50, (0.86, 0.80, 0.64)), (0.78, (0.98, 0.95, 0.86)),
                        (1.0, (1.0, 0.99, 0.95))])
    col = _mix(col, (0.46, 0.34, 0.18), _clamp01((stain - 0.58) / 0.20) * 0.30)
    col = _mix(col, (0.22, 0.18, 0.12), crack * 0.55)
    col = _mix(col, (0.92, 0.88, 0.72), _clamp01((pores - 0.70) / 0.15) * 0.12)
    height = _clamp01(0.52 + 0.18 * n1 + 0.10 * n2 + 0.10 * pores - 0.36 * crack)
    return _clamp01(col), height


def _cell_flesh(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 11, 11, 2)
    blotch = pfbm(seed + 9, w, h, 5, 5, 2)
    vein_f = np.abs(pfbm(seed + 13, w, h, 18, 16, 2) - 0.5) * 2.0
    vein = _clamp01((0.13 - vein_f) / 0.13)
    wrinkle = 0.5 + 0.5 * np.sin(TAU * (2.0 * U + 1.2 * V) + 1.1 * n1 + 0.7 * n2)
    shade = _clamp01(0.46 + 0.16 * n1 + 0.10 * n2 + 0.14 * blotch + 0.08 * wrinkle)
    col = _ramp(shade, [(0.0, (0.26, 0.26, 0.18)), (0.25, (0.48, 0.50, 0.36)),
                        (0.50, (0.66, 0.70, 0.50)), (0.75, (0.80, 0.84, 0.64)),
                        (1.0, (0.94, 0.95, 0.82))])
    col = _mix(col, (0.40, 0.30, 0.44), _clamp01((blotch - 0.62) / 0.20) * 0.26)
    col = _mix(col, (0.28, 0.34, 0.18), vein * 0.38)
    col = _mix(col, (0.74, 0.58, 0.42), _clamp01((wrinkle - 0.72) / 0.20) * 0.20)
    height = _clamp01(0.50 + 0.18 * n1 + 0.12 * n2 + 0.12 * wrinkle - 0.30 * vein + 0.10 * blotch)
    return _clamp01(col), height


def _cell_green_skin(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    spots = pfbm(seed + 9, w, h, 22, 22, 2)
    wrinkle = 0.5 + 0.5 * np.sin(TAU * (3.2 * U + 1.8 * V) + 1.4 * n1 + 0.9 * n2)
    shade = _clamp01(0.44 + 0.20 * n1 + 0.11 * n2 + 0.10 * wrinkle + 0.06 * spots)
    col = _ramp(shade, [(0.0, (0.10, 0.22, 0.08)), (0.24, (0.24, 0.46, 0.14)),
                        (0.48, (0.44, 0.72, 0.24)), (0.72, (0.68, 0.88, 0.38)),
                        (1.0, (0.94, 0.98, 0.74))])
    col = _mix(col, (0.14, 0.28, 0.10), _clamp01((spots - 0.66) / 0.16) * 0.28)
    col = _mix(col, (0.84, 0.92, 0.42), _clamp01((wrinkle - 0.78) / 0.20) * 0.20)
    col = _mix(col, (0.50, 0.30, 0.14), _clamp01((0.30 - wrinkle) / 0.24) * 0.16)
    height = _clamp01(0.50 + 0.18 * n1 + 0.11 * n2 + 0.16 * wrinkle + 0.08 * spots)
    return _clamp01(col), height


def _cell_skin(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 11, 11, 2)
    pore = pfbm(seed + 9, w, h, 38, 38, 2)
    blush = pfbm(seed + 13, w, h, 2, 2, 2)
    shade = _clamp01(0.50 + 0.20 * n1 + 0.12 * n2 + 0.05 * pore + 0.08 * blush)
    col = _ramp(shade, [(0.0, (0.44, 0.26, 0.15)), (0.28, (0.68, 0.46, 0.28)),
                        (0.56, (0.86, 0.62, 0.40)), (0.82, (0.98, 0.80, 0.58)),
                        (1.0, (1.0, 0.92, 0.76))])
    col = _mix(col, (0.98, 0.70, 0.60), _clamp01((blush - 0.62) / 0.20) * 0.16)
    col = _mix(col, (0.64, 0.42, 0.26), _clamp01((0.24 - n1) / 0.24) * 0.12)
    col = _mix(col, (0.88, 0.64, 0.44), _clamp01((pore - 0.68) / 0.16) * 0.10)
    height = _clamp01(0.46 + 0.20 * n1 + 0.12 * n2 + 0.18 * pore)
    return _clamp01(col), height


def _cell_cloth_weave(seed, stops, fold_col, fleck_col, thread_col=None, weave_freq=13.0, fold_amp=0.20):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 17, 17, 2)
    folds = pfbm(seed + 11, w, h, 3, 9, 2)
    warp = 0.5 + 0.5 * np.sin(TAU * (weave_freq * U + 1.3 * n2))
    weft = 0.5 + 0.5 * np.sin(TAU * (weave_freq * V + 1.0 * n1))
    weave = np.maximum(warp, weft)
    thread = 0.5 + 0.5 * np.sin(TAU * (weave_freq * 2.2 * U + 2.1 * n1)) * np.sin(TAU * (weave_freq * 2.2 * V + 2.3 * n2))
    shade = _clamp01(0.48 + 0.13 * weave + 0.16 * n1 + 0.09 * n2 + 0.08 * thread + fold_amp * folds)
    col = _ramp(shade, stops)
    crease = _clamp01((folds - 0.62) / 0.18)
    col = _mix(col, fold_col, crease * 0.42)
    fleck = _clamp01((pfbm(seed + 17, w, h, 20, 20, 1) - 0.70) / 0.12)
    col = _mix(col, fleck_col, fleck * 0.20)
    height = _clamp01(0.50 + 0.24 * weave + 0.16 * n1 + 0.10 * n2 + 0.10 * thread + fold_amp * folds * 0.8)
    return _clamp01(col), height


def _cell_crimson(seed):
    stops = [(0.0, (0.28, 0.04, 0.06)), (0.26, (0.50, 0.08, 0.12)), (0.52, (0.74, 0.15, 0.20)),
             (0.78, (0.93, 0.32, 0.32)), (1.0, (1.0, 0.62, 0.54))]
    col, h = _cell_cloth_weave(seed, stops, (0.26, 0.03, 0.05), (0.98, 0.80, 0.44), fold_amp=0.24)
    # woven golden thread motifs (loops across the fabric)
    U, V = _uv()
    motif = 0.5 + 0.5 * np.sin(TAU * (2.2 * U + 1.7 * V)) * np.sin(TAU * (1.4 * U - 2.3 * V) + 0.6)
    col = _mix(col, (0.98, 0.82, 0.44), _clamp01((motif - 0.78) / 0.16) * 0.28)
    return _clamp01(col), h


def _cell_shroud(seed):
    stops = [(0.0, (0.28, 0.30, 0.52)), (0.26, (0.48, 0.50, 0.74)), (0.52, (0.70, 0.72, 0.92)),
             (0.78, (0.90, 0.92, 1.0)), (1.0, (1.0, 1.0, 1.0))]
    col, h = _cell_cloth_weave(seed, stops, (0.20, 0.22, 0.44), (0.84, 0.96, 1.0), fold_amp=0.26)
    U, V = _uv()
    wisp = 0.5 + 0.5 * np.sin(TAU * (1.8 * U + 2.6 * V) + 1.2)
    col = _mix(col, (0.90, 0.94, 1.0), _clamp01((wisp - 0.72) / 0.20) * 0.22)
    return _clamp01(col), h


def _cell_dark_cloth(seed):
    stops = [(0.0, (0.08, 0.09, 0.18)), (0.26, (0.18, 0.21, 0.38)), (0.52, (0.30, 0.34, 0.56)),
             (0.78, (0.50, 0.54, 0.74)), (1.0, (0.76, 0.80, 0.92))]
    col, h = _cell_cloth_weave(seed, stops, (0.05, 0.06, 0.13), (0.72, 0.76, 0.92), fold_amp=0.20)
    return _clamp01(col), h


def _cell_leather(seed, dark=False):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 5, 5, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    grain = pfbm(seed + 9, w, h, 30, 30, 2)
    wrinkle = 0.5 + 0.5 * np.sin(TAU * (2.2 * U + 1.5 * V) + 1.2 * n1 + 0.8 * n2)
    shade = _clamp01(0.50 + 0.20 * n1 + 0.09 * n2 + 0.08 * grain + 0.10 * wrinkle)
    if dark:
        stops = [(0.0, (0.14, 0.08, 0.04)), (0.30, (0.28, 0.18, 0.10)), (0.60, (0.44, 0.30, 0.18)),
                 (0.84, (0.60, 0.44, 0.28)), (1.0, (0.74, 0.58, 0.40))]
    else:
        stops = [(0.0, (0.34, 0.18, 0.06)), (0.28, (0.62, 0.38, 0.16)), (0.56, (0.84, 0.60, 0.30)),
                 (0.82, (0.98, 0.82, 0.52)), (1.0, (1.0, 0.94, 0.76))]
    col = _ramp(shade, stops)
    crease = _clamp01((wrinkle - 0.80) / 0.20)
    col = _mix(col, (0.22, 0.12, 0.05) if dark else (0.34, 0.20, 0.08), crease * 0.26)
    fleck = _clamp01((pfbm(seed + 15, w, h, 16, 16, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 0.92, 0.74), fleck * 0.14)
    height = _clamp01(0.50 + 0.24 * n1 + 0.18 * n2 + 0.16 * grain + 0.12 * wrinkle)
    return _clamp01(col), height


def _cell_metal(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    brush = pfbm(seed + 9, w, h, 40, 6, 2)
    hammer = pfbm(seed + 13, w, h, 9, 9, 2)
    shade = _clamp01(0.46 + 0.18 * hammer + 0.16 * n1 + 0.10 * n2 + 0.12 * brush)
    col = _ramp(shade, [(0.0, (0.26, 0.28, 0.34)), (0.28, (0.48, 0.50, 0.56)),
                        (0.54, (0.70, 0.72, 0.78)), (0.80, (0.88, 0.90, 0.96)),
                        (1.0, (1.0, 1.0, 1.0))])
    # rivet rows
    rivet = 0.5 + 0.5 * np.sin(TAU * 8.0 * U) * np.sin(TAU * 8.0 * V + 1.0)
    col = _mix(col, (0.34, 0.36, 0.44), _clamp01((0.18 - rivet) / 0.18) * 0.30)
    scratch = _clamp01((pfbm(seed + 21, w, h, 36, 5, 2) - 0.72) / 0.14)
    col = _mix(col, (0.96, 0.97, 1.0), scratch * 0.30)
    height = _clamp01(0.50 + 0.20 * hammer + 0.16 * n1 + 0.12 * n2 + 0.12 * brush + 0.24 * rivet - 0.10 * scratch)
    return _clamp01(col), height


def _cell_trim(seed):
    """Pale brushed metal: near-white so runtime rank tints read strongly."""
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    hammer = pfbm(seed + 9, w, h, 10, 10, 2)
    brush = pfbm(seed + 13, w, h, 40, 6, 2)
    shade = _clamp01(0.62 + 0.16 * hammer + 0.14 * n1 + 0.09 * n2 + 0.10 * brush)
    col = _ramp(shade, [(0.0, (0.80, 0.78, 0.72)), (0.30, (0.90, 0.88, 0.84)),
                        (0.60, (0.97, 0.96, 0.94)), (0.84, (1.0, 0.99, 0.98)), (1.0, (1.0, 1.0, 1.0))])
    g1 = 0.5 + 0.5 * np.sin(TAU * (2.4 * U + 1.1 * V) + 0.8 * n1)
    groove = _clamp01((0.16 - g1) / 0.16)
    col = _mix(col, (0.68, 0.66, 0.60), groove * 0.28)
    scroll = 0.5 + 0.5 * np.sin(TAU * (3.2 * U - 2.2 * V) + 1.3 * n1 + 0.5 * hammer)
    col = _mix(col, (1.0, 0.98, 0.92), _clamp01((scroll - 0.80) / 0.20) * 0.30)
    fleck = _clamp01((pfbm(seed + 17, w, h, 22, 22, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.20)
    height = _clamp01(0.52 + 0.18 * hammer + 0.15 * n1 + 0.11 * n2 + 0.10 * brush + 0.22 * groove)
    return _clamp01(col), height


def _cell_wood(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    grain = pfbm(seed, w, h, 14, 3, 3)
    grain2 = pfbm(seed + 5, w, h, 46, 4, 2)
    rings = 0.5 + 0.5 * np.sin(TAU * (4.0 * U + 2.0 * grain + 0.8 * grain2))
    knot = pfbm(seed + 9, w, h, 5, 8, 2)
    crack_f = np.abs(pfbm(seed + 13, w, h, 26, 7, 2) - 0.5) * 2.0
    crack = _clamp01((0.12 - crack_f) / 0.12)
    shade = _clamp01(0.42 + 0.24 * grain + 0.12 * grain2 + 0.10 * rings + 0.12 * knot)
    col = _ramp(shade, [(0.0, (0.20, 0.10, 0.04)), (0.26, (0.44, 0.26, 0.12)),
                        (0.52, (0.66, 0.44, 0.22)), (0.78, (0.86, 0.64, 0.38)),
                        (1.0, (0.98, 0.84, 0.58))])
    col = _mix(col, (0.16, 0.08, 0.03), crack * 0.50)
    col = _mix(col, (0.62, 0.56, 0.30), _clamp01((knot - 0.70) / 0.16) * 0.24)
    height = _clamp01(0.50 + 0.26 * grain + 0.12 * grain2 + 0.14 * rings + 0.10 * knot - 0.40 * crack)
    return _clamp01(col), height


def _cell_leaf(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 14, 14, 2)
    veins = np.abs(np.sin(TAU * (6.0 * U + 1.4 * n1)) * 0.6 + np.sin(TAU * (5.0 * V + 1.1 * n2)) * 0.4)
    vein_line = _clamp01((0.18 - veins) / 0.18)
    shade = _clamp01(0.48 + 0.20 * n1 + 0.12 * n2 + 0.10 * veins)
    col = _ramp(shade, [(0.0, (0.10, 0.28, 0.06)), (0.24, (0.26, 0.50, 0.12)),
                        (0.50, (0.46, 0.74, 0.20)), (0.76, (0.70, 0.90, 0.36)),
                        (1.0, (0.94, 0.98, 0.62))])
    col = _mix(col, (0.16, 0.36, 0.08), vein_line * 0.36)
    fleck = _clamp01((pfbm(seed + 17, w, h, 24, 24, 1) - 0.74) / 0.12)
    col = _mix(col, (0.98, 0.96, 0.50), fleck * 0.22)
    height = _clamp01(0.50 + 0.20 * n1 + 0.12 * n2 + 0.20 * vein_line)
    return _clamp01(col), height


def _cell_fur(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    strands = pfbm(seed, w, h, 30, 4, 2)
    strands2 = pfbm(seed + 5, w, h, 20, 3, 2)
    waves = 0.5 + 0.5 * np.sin(TAU * (4.0 * U + 1.5 * strands + 0.9 * strands2))
    strands3 = pfbm(seed + 9, w, h, 54, 3, 1)
    shade = _clamp01(0.36 + 0.26 * strands + 0.20 * strands2 + 0.12 * strands3 + 0.10 * waves)
    col = _ramp(shade, [(0.0, (0.34, 0.36, 0.44)), (0.26, (0.56, 0.58, 0.68)),
                        (0.52, (0.74, 0.76, 0.84)), (0.76, (0.90, 0.90, 0.94)),
                        (1.0, (1.0, 0.98, 0.90))])
    col = _mix(col, (0.24, 0.26, 0.36), _clamp01((waves - 0.80) / 0.20) * 0.30)
    col = _mix(col, (0.98, 0.94, 0.80), _clamp01((strands3 - 0.74) / 0.16) * 0.24)
    height = _clamp01(0.46 + 0.26 * strands + 0.18 * strands2 + 0.12 * strands3 + 0.10 * waves)
    return _clamp01(col), height


def _cell_stone(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    grain = pfbm(seed + 9, w, h, 34, 34, 2)
    crack_f = np.abs(pfbm(seed + 13, w, h, 6, 8, 2) - 0.5) * 2.0
    crack = _clamp01((0.16 - crack_f) / 0.16)
    lichen = pfbm(seed + 17, w, h, 5, 5, 2)
    shade = _clamp01(0.48 + 0.20 * n1 + 0.10 * n2 + 0.10 * grain)
    col = _ramp(shade, [(0.0, (0.30, 0.30, 0.26)), (0.28, (0.54, 0.54, 0.48)),
                        (0.54, (0.74, 0.74, 0.66)), (0.80, (0.90, 0.88, 0.80)),
                        (1.0, (1.0, 0.98, 0.92))])
    col = _mix(col, (0.22, 0.22, 0.18), crack * 0.46)
    col = _mix(col, (0.48, 0.70, 0.28), _clamp01((lichen - 0.64) / 0.18) * 0.30)
    col = _mix(col, (0.82, 0.76, 0.56), _clamp01((0.34 - n1) / 0.20) * 0.20)
    height = _clamp01(0.52 + 0.22 * n1 + 0.12 * n2 + 0.12 * grain - 0.32 * crack + 0.12 * lichen)
    return _clamp01(col), height


def _cell_chitin(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 12, 12, 2)
    ridges = 0.5 + 0.5 * np.sin(TAU * (5.0 * V + 1.6 * n1) + 1.2 * np.sin(TAU * 2.0 * U))
    gloss = pfbm(seed + 9, w, h, 5, 5, 2)
    shade = _clamp01(0.38 + 0.18 * n1 + 0.10 * n2 + 0.18 * ridges + 0.12 * gloss)
    col = _ramp(shade, [(0.0, (0.12, 0.05, 0.16)), (0.24, (0.30, 0.12, 0.40)),
                        (0.50, (0.50, 0.22, 0.62)), (0.74, (0.72, 0.40, 0.80)),
                        (1.0, (0.96, 0.78, 0.98))])
    col = _mix(col, (0.98, 0.72, 0.28), _clamp01((gloss - 0.68) / 0.18) * 0.26)
    col = _mix(col, (0.18, 0.08, 0.26), _clamp01((ridges - 0.76) / 0.20) * 0.22)
    height = _clamp01(0.50 + 0.20 * n1 + 0.10 * n2 + 0.24 * ridges + 0.10 * gloss)
    return _clamp01(col), height


def _cell_glow(seed):
    w = h = TILE_SIZE
    U, V = _uv()
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 5, w, h, 9, 9, 2)
    shade = _clamp01(0.60 + 0.18 * n1 + 0.12 * n2 + 0.10 * np.sin(TAU * (3.0 * U + 2.0 * V) + n1))
    col = _ramp(shade, [(0.0, (0.72, 0.74, 0.80)), (0.30, (0.84, 0.86, 0.92)),
                        (0.60, (0.94, 0.96, 1.0)), (0.84, (0.99, 0.99, 1.0)), (1.0, (1.0, 1.0, 1.0))])
    fleck = _clamp01((pfbm(seed + 13, w, h, 22, 22, 1) - 0.72) / 0.12)
    col = _mix(col, (1.0, 1.0, 1.0), fleck * 0.20)
    height = _clamp01(0.46 + 0.20 * n1 + 0.14 * n2)
    return _clamp01(col), height


CELL_PAINTERS = {
    'bone': (_cell_bone, 16.0),
    'flesh': (_cell_flesh, 14.0),
    'green_skin': (_cell_green_skin, 13.0),
    'skin': (_cell_skin, 12.0),
    'crimson': (_cell_crimson, 13.0),
    'shroud': (_cell_shroud, 12.0),
    'dark_cloth': (_cell_dark_cloth, 13.0),
    'leather': (lambda s: _cell_leather(s, dark=False), 15.0),
    'metal': (_cell_metal, 17.0),
    'trim': (_cell_trim, 16.0),
    'wood': (_cell_wood, 17.0),
    'leaf': (_cell_leaf, 12.0),
    'fur': (_cell_fur, 15.0),
    'stone': (_cell_stone, 16.0),
    'chitin': (_cell_chitin, 17.0),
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
    path = os.path.join(ASSET_DIR, 'enemy_atlas.png')
    npath = os.path.join(ASSET_DIR, 'enemy_normal.png')
    write_png(path, albedo)
    write_png(npath, normal)
    print('[atlas] wrote %s + %s (%dx%d)' % (path, npath, ATLAS_SIZE, ATLAS_SIZE))
    return path, npath


# =====================================================================
#  Material registry (2 materials per GLB, sharing the atlas)
# =====================================================================
# EnemyBody carries the full painted atlas; EnemyTrim is pale brushed metal
# (the `trim` cell) and is tinted at runtime by the enemy's rank colour.
MATERIAL_SPECS = [
    ('EnemyBody', None, None, 0.86, [1.0, 1.0, 1.0]),
    ('EnemyTrim', 'trim', '#e8c86e', 0.76, [1.0, 1.0, 1.0]),
]
MAT_INFO = {}
for _i, (_n, _c, _t, _r, _f) in enumerate(MATERIAL_SPECS):
    MAT_INFO[_n] = {'cell': _c, 'tint': _t, 'roughness': _r, 'factor': _f}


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
    """Vertical-axis loft. Rings ordered bottom -> top."""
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
    """Tube along a polyline. cap_start/cap_end: False, True, or 'round'."""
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
    for j in range(segs):
        hb.tri(bi, rows[0][j], rows[0][j + 1])
    for ri in range(len(rows) - 1):
        for j in range(segs):
            a = rows[ri][j]
            b = rows[ri][j + 1]
            d = rows[ri + 1][j]
            c = rows[ri + 1][j + 1]
            hb.tri(a, d, c)
            hb.tri(a, c, b)
    for j in range(segs):
        hb.tri(ti, rows[-1][j + 1], rows[-1][j])


def ribbon(hb, p0, p1, w0, w1, thick, mat, cell, col=(1, 1, 1), weights=None,
           normal=(0.0, 0.0, 1.0), nseg=1, shade=None):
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

    def corners(center, w, th):
        return [center - side * w - nrm * th, center + side * w - nrm * th,
                center + side * w + nrm * th, center - side * w + nrm * th]

    corners0 = corners(A, w0, thick)
    corners1 = corners(B, w1, thick)
    for k in range(4):
        k2 = (k + 1) % 4
        a0, a1, b0, b1 = corners0[k], corners0[k2], corners1[k], corners1[k2]
        c0 = hb.vert((a0.x, a0.y, a0.z), cell, k / 4.0, 0.0, col, mat, weights)
        c1 = hb.vert((a1.x, a1.y, a1.z), cell, (k + 1) / 4.0, 0.0, col, mat, weights)
        d0 = hb.vert((b0.x, b0.y, b0.z), cell, k / 4.0, 1.0, col, mat, weights)
        d1 = hb.vert((b1.x, b1.y, b1.z), cell, (k + 1) / 4.0, 1.0, col, mat, weights)
        hb.tri(c0, d0, d1)
        hb.tri(c0, d1, c1)
    ciA = hb.vert((A.x, A.y, A.z), cell, 0.5, 0.0, col, mat, weights)
    ca = [hb.vert((p.x, p.y, p.z), cell, 0.25 + 0.5 * (i % 2), 0.0, col, mat, weights) for i, p in enumerate(corners0)]
    for k in range(4):
        hb.tri(ciA, ca[k], ca[(k + 1) % 4])
    ciB = hb.vert((B.x, B.y, B.z), cell, 0.5, 1.0, col, mat, weights)
    cb = [hb.vert((p.x, p.y, p.z), cell, 0.25 + 0.5 * (i % 2), 1.0, col, mat, weights) for i, p in enumerate(corners1)]
    for k in range(4):
        hb.tri(ciB, cb[(k + 1) % 4], cb[k])


# ---- convenience wrappers ------------------------------------------------
def ball(hb, center, rx, ry, rz, mat, cell, col=(1, 1, 1), weights=None, segs=14, rings=7, rot=None, shade=None):
    ellipsoid(hb, center, rx, ry, rz, mat, cell, col, weights, segs, rings, rot, shade)


def ring(hb, cx, cy, cz, rx, rz, r, mat, cell, col=(1, 1, 1), weights=None, n=16, segs=8, ry=None):
    """Closed torus-like ring around a vertical axis at (cx, cy, cz)."""
    ry = ry if ry is not None else r
    pts = []
    for i in range(n):
        a = TAU * i / n
        pts.append((cx + rx * math.cos(a), cy + ry * math.sin(a), cz + rz * math.sin(a)))
    closed_tube(hb, pts, [(r, r)], segs, mat, cell, col=col, weights=weights, ref=(0, 1, 0), uv_v=0.3)


def spike(hb, base, tip, r0, r1, segs, mat, cell, col=(1, 1, 1), weights=None, ref=(1, 0, 0)):
    """Tapered spike with a rounded tip."""
    tube(hb, [base, tip], [r0, r1], segs, mat, cell, col=col, weights=weights,
         ref=ref, cap_start=True, cap_end='round', uv_v=0.4)


def limb(hb, pts, rads, mat, cell, col, weights, segs=14, cap_start=False, cap_end=False, ref=(1, 0, 0), uv_v=0.8, shade=None):
    tube(hb, pts, rads, segs, mat, cell, col=col, weights=weights, ref=ref,
         cap_start=cap_start, cap_end=cap_end, uv_v=uv_v, shade=shade)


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


def lerp(a, b, t):
    return a + (b - a) * t


# =====================================================================
#  Pose + rig helpers
# =====================================================================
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

    def copy(self):
        p = Pose()
        p.rel = dict(self.rel)
        p.loc = self.loc
        return p

    def blend(self, other, t):
        p = Pose()
        keys = set(self.rel.keys()) | set(other.rel.keys())
        for b in keys:
            qa = self.rel.get(b, Q())
            qb = other.rel.get(b, Q())
            if qa != qb:
                q = qa.slerp(qb, t)
            else:
                q = qa
            p.rel[b] = q
        p.loc = tuple(self.loc[i] + (other.loc[i] - self.loc[i]) * t for i in range(3))
        return p

    def apply(self, arm_obj, bone_names):
        rest_q = {}
        for name in bone_names:
            rest_q[name] = arm_obj.data.bones[name].matrix_local.to_quaternion()
        for name in bone_names:
            pb = arm_obj.pose.bones[name]
            pb.rotation_mode = 'QUATERNION'
            qw = self.rel.get(name, Q())
            rq = rest_q[name]
            pb.rotation_quaternion = rq.inverted() @ qw @ rq
            pb.location = Vector((0, 0, 0))
        loc_name = 'hips' if 'hips' in arm_obj.pose.bones else None
        if loc_name is None:
            for b in arm_obj.data.bones:
                if b.parent is None:
                    loc_name = b.name
                    break
        if loc_name is not None:
            pb = arm_obj.pose.bones[loc_name]
            rq = rest_q[loc_name]
            d = Vector((self.loc[2], -self.loc[0], self.loc[1]))
            pb.location = rq.inverted() @ d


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
                seg = (t1 - t0)
                return p0.blend(p1, u * u * (3 - 2 * u) if seg < 0.30 else u)
        return ks[-1][1]


# =====================================================================
#  Blender objects, materials, rig, export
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
    verts_b = [(p[2], -p[0], p[1]) for p in hb.pos]
    tris_b = [(t[0], t[2], t[1]) for t in hb.tris]
    mesh = bpy.data.meshes.new(hb.name + 'Mesh')
    mesh.from_pydata(verts_b, [], tris_b)
    mesh.update(calc_edges=True)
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
    bone_verts = {}
    for vi, w in enumerate(hb.weights):
        for bname, wv in w.items():
            bone_verts.setdefault(bname, []).append((vi, wv))
    for bname, entries in bone_verts.items():
        vg = obj.vertex_groups.new(name=bname)
        for vi, wv in entries:
            vg.add([vi], wv, 'REPLACE')
    obj.parent = arm_obj
    obj.matrix_parent_inverse = Matrix.Identity(4)
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm_obj
    mod.use_vertex_groups = True
    return obj


def create_armature(bpy, scene, bones, rig_name):
    arm_data = bpy.data.armatures.new(rig_name + 'Armature')
    arm_obj = bpy.data.objects.new(rig_name, arm_data)
    scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    ebs = {}
    for name, head, tail, parent in bones:
        eb = arm_data.edit_bones.new(name)
        eb.head = Vector((head[2], -head[0], head[1]))
        eb.tail = Vector((tail[2], -tail[0], tail[1]))
        eb.roll = 0.0
        ebs[name] = eb
    for name, head, tail, parent in bones:
        if parent:
            ebs[name].parent = ebs[parent]
            ebs[name].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    arm_obj.select_set(False)
    return arm_obj


def create_action(bpy, arm_obj, name, frames, pose_fn, bone_names):
    scene = bpy.context.scene
    scene.render.fps = FPS
    act = bpy.data.actions.new(name)
    arm_obj.animation_data.action = act
    prev_quats = {}
    prev_loc = None
    for f in range(frames + 1):
        u = f / frames
        pose = pose_fn(u)
        pose.apply(arm_obj, bone_names)
        for bname in bone_names:
            pb = arm_obj.pose.bones[bname]
            q = pb.rotation_quaternion.copy()
            pq = prev_quats.get(bname)
            if pq is not None and pq.dot(q) < 0:
                q.negate()
                pb.rotation_quaternion = q
            prev_quats[bname] = q
            pb.keyframe_insert('rotation_quaternion', frame=f, group=bname)
        loc_name = 'hips' if 'hips' in arm_obj.pose.bones else arm_obj.pose.bones[0].name
        pb = arm_obj.pose.bones[loc_name]
        loc = pb.location.copy()
        if prev_loc is not None and loc.dot(prev_loc) < 0:
            loc.negate()
            pb.location = loc
        prev_loc = loc
        pb.keyframe_insert('location', frame=f, group=loc_name)
    arm_obj.animation_data.action = None
    return act


def bake_animations(bpy, arm_obj, bones, clip_fns):
    bone_names = [b[0] for b in bones]
    arm_obj.animation_data_create()
    for tr in list(arm_obj.animation_data.nla_tracks):
        arm_obj.animation_data.nla_tracks.remove(tr)
    info = {}
    for name in CLIP_ORDER:
        fn = clip_fns[name]
        frames = CLIP_FRAMES[name]
        act = create_action(bpy, arm_obj, name, frames, fn, bone_names)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, act)
        strip.name = name
        strip.action_frame_start = 0
        strip.action_frame_end = frames
        track.mute = False
        info[name] = {'frames': frames, 'fps': FPS, 'duration': frames / FPS,
                      'loop': bool(CLIP_LOOP.get(name, False))}
    arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))
    bpy.context.scene.frame_set(0)
    return info


FPS = 30
CLIP_ORDER = ['Idle', 'Walk', 'Alert', 'Attack', 'Cast', 'Slam', 'Hit', 'Death']
CLIP_FRAMES = {
    'Idle': 60, 'Walk': 30, 'Alert': 15, 'Attack': 18, 'Cast': 14,
    'Slam': 36, 'Hit': 8, 'Death': 30,
}
CLIP_LOOP = {'Idle': True, 'Walk': True}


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
            rough = 0.86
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


def export_model(bpy, arm_obj, objs, out_dir, model_id, atlas_uri=ATLAS_URI, normal_uri=NORMAL_URI):
    tmp = tempfile.mkdtemp(prefix='rs_enemy_')
    gltf_path = os.path.join(tmp, model_id + '.gltf')
    for ob in list(bpy.context.scene.objects):
        if ob.name.startswith('RS_Preview'):
            ob.hide_render = True
            ob.hide_viewport = True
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
    out_path = os.path.join(out_dir, model_id + '.glb')
    os.makedirs(out_dir, exist_ok=True)
    gltf, bin_len, total = rewrite_glb(gltf_path, tmp, out_path, atlas_uri, normal_uri)
    return out_path, gltf, bin_len, total


# =====================================================================
#  Preview rendering
# =====================================================================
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
        scene.eevee.taa_render_samples = 24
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


def render_shot(bpy, arm_obj, objs, bones, shot, out_path, cam, model_h):
    scene = bpy.context.scene
    clip, u = shot['clip']
    pose = shot.get('pose_fn')
    if pose is not None:
        p = pose(u)
    else:
        p = clip_fn_for(shot.get('model', ''), clip)(u) if shot.get('model') else None
    if p is None:
        p = Pose()
    p.apply(arm_obj, [b[0] for b in bones])
    bpy.context.view_layer.update()
    show = set(shot.get('show', []))
    if show:
        for name, ob in objs.items():
            ob.hide_render = name not in show
    cd = Vector(shot['cam']).normalized()
    dist = shot['dist']
    target = Vector((0.0, 0.0, model_h * shot.get('tz', 0.52)))
    cam.location = target + Vector((cd.x, cd.y, cd.z)) * dist
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = out_path
    try:
        bpy.ops.render.render(write_still=True)
        print('[preview] wrote %s' % out_path)
    except Exception as e:
        print('[preview] failed for %s: %s' % (out_path, e))


def render_previews(bpy, arm_obj, objs, bones, model_id, shots, out_dir, size=640):
    os.makedirs(out_dir, exist_ok=True)
    rig = setup_preview_scene(bpy, size)
    ad = arm_obj.animation_data
    if ad is not None:
        for tr in ad.nla_tracks:
            tr.mute = True
    for name, shot in shots.items():
        shot = dict(shot)
        shot['model'] = model_id
        render_shot(bpy, arm_obj, objs, bones, shot, os.path.join(out_dir, '%s_%s.png' % (model_id, name)), rig[3],
                    model_h=MODEL_H[model_id])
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


# =====================================================================
#  Model registry: heights, bones, builders, clip poses
# =====================================================================
MODEL_H = {
    'skeleton': 116.0, 'zombie': 107.0, 'goblin': 94.0, 'spider': 48.0,
    'raider': 127.0, 'wraith': 134.0, 'cultist': 122.0, 'golem': 167.0,
    'lich': 149.0, 'goblin_warlord': 198.0, 'elder_treant': 285.0,
    'wolf_matriarch': 124.0,
    'dread_archon': 225.0,
    'obsidian_behemoth': 248.0,
    'abyssal_sovereign': 218.0,
}
MODEL_CLIPS = {}
MODEL_SPECS = {}


def clip_fn_for(model_id, clip):
    return MODEL_CLIPS.get(model_id, {}).get(clip) or (lambda u: Pose())


def _bones_scaled(base, f, y_off=0.0, skip=()):
    out = []
    for (n, h, t, p) in base:
        if n in skip:
            continue
        out.append((n, (h[0] * f, h[1] * f + y_off, h[2] * f),
                    (t[0] * f, t[1] * f + y_off, t[2] * f), p))
    return out


def hu_layout(H, hip=0.500, knee=0.270, ankle=0.055,
              hip_x=0.052, knee_x=0.060, ankle_x=0.058, knee_z=0.010,
              shoulder=0.755, shoulder_x=0.092, elbow_y=0.605, elbow_x=0.104, elbow_z=-0.008,
              wrist_y=0.468, wrist_x=0.112, wrist_z=0.016,
              head_base=0.862, head_top=0.985, neck_top=0.808,
              torso_hip=0.078, torso_waist=0.070, torso_chest=0.100, torso_sh=0.108, torso_depth=0.060):
    L = {}
    L['hipY'] = hip * H
    L['kneeY'] = knee * H
    L['ankleY'] = ankle * H
    L['hipX'] = hip_x * H
    L['kneeX'] = knee_x * H
    L['ankleX'] = ankle_x * H
    L['kneeZ'] = knee_z * H
    L['shoulderY'] = shoulder * H
    L['shoulderX'] = shoulder_x * H
    L['elbowY'] = elbow_y * H
    L['elbowX'] = elbow_x * H
    L['elbowZ'] = elbow_z * H
    L['wristY'] = wrist_y * H
    L['wristX'] = wrist_x * H
    L['wristZ'] = wrist_z * H
    L['headBase'] = head_base * H
    L['headTop'] = head_top * H
    L['neckTop'] = neck_top * H
    L['torsoHip'] = torso_hip * H
    L['torsoWaist'] = torso_waist * H
    L['torsoChest'] = torso_chest * H
    L['torsoSh'] = torso_sh * H
    L['torsoDepth'] = torso_depth * H
    return L


def humanoid_bones(L, H, head_top=None, cape=True):
    ht = head_top if head_top is not None else L['headTop']
    head_base = L['headBase']
    chest_tail = L['shoulderY'] + 0.07 * H
    if chest_tail > head_base - 0.025 * H:
        chest_tail = head_base - 0.03 * H
    b = [
        ('hips', (0, L['hipY'], 0), (0, L['hipY'] + 0.06 * H, 0), None),
        ('spine', (0, L['hipY'] + 0.06 * H, 0), (0, L['hipY'] + 0.18 * H, 0), 'hips'),
        ('chest', (0, L['hipY'] + 0.18 * H, 0), (0, chest_tail, 0), 'spine'),
        ('neck', (0, chest_tail, 0), (0, head_base, 0), 'chest'),
        ('head', (0, head_base, 0), (0, ht, 0), 'neck'),
    ]
    if cape:
        b.append(('cape', (0, L['shoulderY'] + 0.03 * H, -0.05 * H), (0, L['hipY'] - 0.10 * H, -0.09 * H), 'chest'))
    for side, s in (('R', 1), ('L', -1)):
        b.append(('upperarm_' + side, (s * L['shoulderX'], L['shoulderY'], 0),
                  (s * L['elbowX'], L['elbowY'], L['elbowZ']), 'chest'))
        b.append(('forearm_' + side, (s * L['elbowX'], L['elbowY'], L['elbowZ']),
                  (s * L['wristX'], L['wristY'], L['wristZ']), 'upperarm_' + side))
        b.append(('hand_' + side, (s * L['wristX'], L['wristY'], L['wristZ']),
                  (s * L['wristX'] + s * 0.006 * H, L['wristY'] - 0.045 * H, L['wristZ'] + 0.012 * H), 'forearm_' + side))
    for side, s in (('R', 1), ('L', -1)):
        b.append(('thigh_' + side, (s * L['hipX'], L['hipY'], 0),
                  (s * L['kneeX'], L['kneeY'], L['kneeZ']), 'hips'))
        b.append(('shin_' + side, (s * L['kneeX'], L['kneeY'], L['kneeZ']),
                  (s * L['ankleX'], L['ankleY'], 0.004 * H), 'thigh_' + side))
        b.append(('foot_' + side, (s * L['ankleX'], L['ankleY'], 0.004 * H),
                  (s * L['ankleX'], 0.015 * H, 0.06 * H), 'shin_' + side))
    return b


def seg(hb, p0, p1, r0, r1, segs, mat, cell, col, weights, cap_start=False, cap_end=False, ref=(1, 0, 0), uv_v=0.8):
    tube(hb, [p0, p1], [r0, r1], segs, mat, cell, col=col, weights=weights, ref=ref,
         cap_start=cap_start, cap_end=cap_end, uv_v=uv_v)


def limb3(hb, pts, rads, segs, mat, cell, col, weights, cap_start=False, cap_end=False, ref=(1, 0, 0), uv_v=0.8, shade=None):
    tube(hb, pts, rads, segs, mat, cell, col=col, weights=weights, ref=ref,
         cap_start=cap_start, cap_end=cap_end, uv_v=uv_v, shade=shade)


def foot_block(hb, cx, cz, rx, rz, height, mat, cell, col, weights, segs=14, toe=1.0, shade=None):
    """Smooth foot loft from sole y=0 to ankle top, toe extends forward (+z)."""
    rings = [
        {'y': 0.6, 'cx': cx, 'cz': cz + 0.12 * rz, 'rx': rx * 0.96, 'rz': rz * toe, 'rz_b': rz * 0.72, 'shade': 0.82},
        {'y': height * 0.28, 'cx': cx, 'cz': cz + 0.14 * rz, 'rx': rx * 1.05, 'rz': rz * toe, 'rz_b': rz * 0.80, 'shade': 0.92},
        {'y': height * 0.58, 'cx': cx, 'cz': cz + 0.06 * rz, 'rx': rx * 1.08, 'rz': rz * 0.82, 'rz_b': rz * 0.84, 'shade': 0.98},
        {'y': height * 0.86, 'cx': cx, 'cz': cz - 0.02 * rz, 'rx': rx * 1.02, 'rz': rz * 0.62, 'rz_b': rz * 0.82, 'shade': 1.0},
        {'y': height * 1.06, 'cx': cx, 'cz': cz - 0.05 * rz, 'rx': rx * 0.94, 'rz': rz * 0.52, 'rz_b': rz * 0.72, 'shade': 0.96},
    ]
    if shade is not None:
        for i, r in enumerate(rings):
            r['shade'] = shade[i]
    loft(hb, rings, segs, mat, cell, col=col, weights=weights, cap_bottom=True, cap_top=True, uv_u=1.0, uv_v=0.9)


# =====================================================================
#  Shared humanoid limb builder
# =====================================================================
def hu_limbs(hb, L, H, skin_mat, skin_cell, skin_col, arm_r=(0.024, 0.020, 0.017), leg_r=(0.030, 0.022, 0.015),
             foot_rx=0.028, foot_rz=0.050, foot_h=0.058, foot_mat=None, foot_cell=None, foot_col=None,
             hand_col=None, fingers=True, finger_len=1.0, foot_weights_foot=True, hand_scale=1.0,
             elbow_z=None, segs=14, finger_segs=8, shade=None):
    """Two arms (shoulder ball, upper arm, elbow, forearm, wrist, hand) and two
    legs (hip ball, thigh, knee, shin, ankle, foot) for a humanoid rig."""
    elbow_z = L['elbowZ'] if elbow_z is None else elbow_z
    fm = foot_mat or skin_mat
    fc = foot_cell or skin_cell
    fcol = foot_col if foot_col is not None else skin_col
    hcol = hand_col if hand_col is not None else skin_col
    for side, s in (('R', 1), ('L', -1)):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.0)
        el = (s * L['elbowX'], L['elbowY'], elbow_z)
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        ua = {'chest': 0.35, 'upperarm_' + side: 0.65}
        ub = {'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}
        tube(hb, [sh, (s * (L['shoulderX'] + L['elbowX']) * 0.5, (L['shoulderY'] + L['elbowY']) * 0.5, elbow_z * 0.5), el],
             [(arm_r[0] * H, arm_r[0] * H), (arm_r[1] * H, arm_r[1] * H), (arm_r[2] * H, arm_r[2] * H)],
             segs, skin_mat, skin_cell, col=skin_col, weights=[ua, {'upperarm_' + side: 1.0}, ub], uv_v=0.7, shade=shade)
        ball(hb, el, arm_r[2] * H * 1.12, arm_r[2] * H * 1.05, arm_r[2] * H * 1.1, skin_mat, skin_cell, skin_col,
             {'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}, segs=10, rings=5)
        fw0 = {'upperarm_' + side: 0.25, 'forearm_' + side: 0.75}
        fw1 = {'forearm_' + side: 1.0}
        fw2 = {'forearm_' + side: 0.75, 'hand_' + side: 0.25}
        tube(hb, [el, (s * (L['elbowX'] + L['wristX']) * 0.5, (L['elbowY'] + L['wristY']) * 0.5, elbow_z * 0.5 + L['wristZ'] * 0.5), wr],
             [(arm_r[2] * H * 0.98, arm_r[2] * H * 0.98), (arm_r[2] * H * 0.90, arm_r[2] * H * 0.90), (arm_r[2] * H * 0.82, arm_r[2] * H * 0.82)],
             segs, skin_mat, skin_cell, col=skin_col, weights=[fw0, fw1, fw2], uv_v=0.7, shade=shade)
        ball(hb, wr, arm_r[2] * H * 0.98, arm_r[2] * H * 0.92, arm_r[2] * H * 0.96, skin_mat, skin_cell, skin_col,
             {'forearm_' + side: 0.5, 'hand_' + side: 0.5}, segs=10, rings=5)
        pc = (wr[0] + s * 0.004 * H, wr[1] - 0.022 * H, wr[2] + 0.010 * H)
        ball(hb, pc, 0.021 * H * hand_scale, 0.030 * H * hand_scale, 0.021 * H * hand_scale, skin_mat, skin_cell, hcol,
             {'hand_' + side: 1.0}, segs=12, rings=6)
        if fingers:
            base_y = wr[1] - 0.042 * H * hand_scale
            for fi in range(4):
                fx = pc[0] + (fi - 1.5) * 0.009 * H * hand_scale
                fz = pc[2] + 0.012 * H * hand_scale + fi * 0.002 * H
                ln = (0.036 - fi * 0.0025) * H * finger_len * hand_scale
                fp = [(fx, base_y, fz), (fx + s * 0.002 * H, base_y - ln * 0.45, fz + 0.006 * H * finger_len),
                      (fx + s * 0.003 * H, base_y - ln * 0.86, fz + 0.016 * H * finger_len)]
                tube(hb, fp, [0.006 * H * hand_scale, 0.0052 * H * hand_scale, 0.0038 * H * hand_scale],
                     finger_segs, skin_mat, skin_cell, col=hcol, weights={'hand_' + side: 1.0},
                     ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
            tp = [(pc[0] - s * 0.006 * H, pc[1] - 0.006 * H, pc[2] + 0.015 * H),
                  (pc[0] - s * 0.011 * H, pc[1] - 0.020 * H, pc[2] + 0.022 * H),
                  (pc[0] - s * 0.013 * H, pc[1] - 0.034 * H, pc[2] + 0.026 * H)]
            tube(hb, tp, [0.0068 * H * hand_scale, 0.0058 * H * hand_scale, 0.0045 * H * hand_scale],
                 finger_segs, skin_mat, skin_cell, col=hcol, weights={'hand_' + side: 1.0},
                 ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
        # ---- leg ----
        hip = (s * L['hipX'], L['hipY'], 0.0)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        an = (s * L['ankleX'], L['ankleY'], 0.004 * H)
        ball(hb, hip, leg_r[0] * H * 1.05, leg_r[0] * H * 1.05, leg_r[0] * H * 1.05, skin_mat, skin_cell, skin_col,
             {'hips': 0.5, 'thigh_' + side: 0.5}, segs=12, rings=6)
        tube(hb, [hip, (s * (L['hipX'] + L['kneeX']) * 0.5, (L['hipY'] + L['kneeY']) * 0.5, L['kneeZ'] * 0.5), kn],
             [(leg_r[0] * H, leg_r[0] * H), (leg_r[0] * H * 0.84, leg_r[0] * H * 0.84), (leg_r[1] * H, leg_r[1] * H)],
             segs + 2, skin_mat, skin_cell, col=skin_col,
             weights=[{'hips': 0.45, 'thigh_' + side: 0.55}, {'thigh_' + side: 1.0}, {'thigh_' + side: 0.75, 'shin_' + side: 0.25}], uv_v=0.8, shade=shade)
        ball(hb, kn, leg_r[1] * H * 1.10, leg_r[1] * H * 1.05, leg_r[1] * H * 1.10, skin_mat, skin_cell, skin_col,
             {'thigh_' + side: 0.45, 'shin_' + side: 0.55}, segs=12, rings=6)
        tube(hb, [kn, (s * (L['kneeX'] + L['ankleX']) * 0.5, (L['kneeY'] + L['ankleY']) * 0.5, L['kneeZ'] * 0.45 + 0.002 * H), an],
             [(leg_r[1] * H * 0.98, leg_r[1] * H * 0.98), (leg_r[1] * H * 0.82, leg_r[1] * H * 0.82), (leg_r[2] * H, leg_r[2] * H)],
             segs + 2, skin_mat, skin_cell, col=skin_col,
             weights=[{'thigh_' + side: 0.35, 'shin_' + side: 0.65}, {'shin_' + side: 1.0}, {'shin_' + side: 0.72, 'foot_' + side: 0.28}], uv_v=0.8, shade=shade)
        ball(hb, an, leg_r[2] * H * 1.06, leg_r[2] * H * 1.02, leg_r[2] * H * 1.06, skin_mat, skin_cell, skin_col,
             {'shin_' + side: 0.5, 'foot_' + side: 0.5}, segs=12, rings=6)
        foot_block(hb, an[0], an[2] + 0.014 * H, foot_rx * H, foot_rz * H, foot_h * H, fm, fc, fcol,
                   {'foot_' + side: 1.0} if foot_weights_foot else {'foot_' + side: 0.8, 'shin_' + side: 0.2}, segs=16)


def R(H, y, rx, rz, rz_b, w, shade, cx=0.0, cz=0.0):
    return {'y': y * H, 'cx': cx * H, 'cz': cz * H, 'rx': rx * H, 'rz': rz * H, 'rz_b': rz_b * H, 'w': w, 'shade': shade}


# =====================================================================
#  SKELETON (h 116) -- bone warrior with shard staff and tattered cloak
# =====================================================================
def build_skeleton(hb):
    H = 116.0
    L = hu_layout(H)
    mat = 'EnemyBody'
    bone = 'bone'
    bc = (0.96, 0.94, 0.88)
    bc2 = (0.86, 0.82, 0.74)
    hipY = L['hipY']

    def spine_w(y):
        f = y / H
        if f < 0.56:
            return {'hips': 0.7, 'spine': 0.3}
        if f < 0.66:
            return {'spine': 1.0}
        if f < 0.75:
            return {'spine': 0.5, 'chest': 0.5}
        return {'chest': 1.0}

    # ---- pelvis ----
    ball(hb, (0, hipY + 0.004 * H, 0.002 * H), 0.062 * H, 0.028 * H, 0.038 * H, mat, bone, bc,
         {'hips': 1.0}, segs=16, rings=7)
    for s in (1, -1):
        ball(hb, (s * 0.048 * H, hipY - 0.004 * H, 0.006 * H), 0.024 * H, 0.024 * H, 0.028 * H, mat, bone, bc2,
             {'hips': 0.7, 'thigh_R' if s > 0 else 'thigh_L': 0.3}, segs=12, rings=6)

    # ---- spine column ----
    nv = 11
    for i in range(nv):
        f = 0.49 + (0.80 - 0.49) * (i / (nv - 1))
        y = f * H
        cz = (0.010 * math.sin((i / (nv - 1)) * math.pi) - 0.004) * H
        w = spine_w(y)
        ball(hb, (0, y, cz), 0.024 * H, 0.010 * H, 0.021 * H, mat, bone, bc, w, segs=12, rings=5)
        for s in (1, -1):
            spike(hb, (s * 0.012 * H, y + 0.004 * H, cz - 0.008 * H),
                  (s * 0.032 * H, y + 0.007 * H, cz - 0.016 * H), 0.007 * H, 0.0035 * H, 6, mat, bone, bc2, w)
        spike(hb, (0, y + 0.002 * H, cz - 0.010 * H), (0, y - 0.004 * H, cz - 0.030 * H),
              0.0065 * H, 0.003 * H, 6, mat, bone, bc2, w)

    # ---- rib cage ----
    chest_y0, chest_y1 = 0.66 * H, 0.79 * H
    for i in range(6):
        t = i / 5.0
        y0 = chest_y0 + (chest_y1 - chest_y0) * t
        rib_r = 0.0062 * H * (1.0 - 0.10 * t)
        rw = {'chest': 0.85, 'spine': 0.15} if t > 0.3 else {'chest': 0.6, 'spine': 0.4}
        for s in (1, -1):
            pts = [
                (s * 0.018 * H, y0 + 0.006 * H, -0.010 * H),
                (s * 0.052 * H, y0 + 0.002 * H, -0.008 * H),
                (s * 0.070 * H, y0 - 0.012 * H, 0.006 * H),
                (s * 0.058 * H, y0 - 0.024 * H, 0.032 * H),
                (s * 0.032 * H, y0 - 0.030 * H, 0.050 * H),
                (s * 0.014 * H, y0 - 0.034 * H, 0.054 * H),
            ]
            tube(hb, pts, [rib_r, rib_r, rib_r * 0.94, rib_r * 0.86, rib_r * 0.74, rib_r * 0.62], 9,
                 mat, bone, col=bc2, weights=rw, ref=(0, 1, 0), cap_start=True, cap_end='round', uv_v=0.5)
    ball(hb, (0, 0.725 * H, 0.052 * H), 0.014 * H, 0.056 * H, 0.010 * H, mat, bone, bc2, {'chest': 1.0}, segs=12, rings=6)
    for i in range(4):
        yy = 0.700 * H + i * 0.018 * H
        ball(hb, (0, yy, 0.060 * H), 0.010 * H, 0.006 * H, 0.007 * H, mat, bone, bc, {'chest': 1.0}, segs=10, rings=4)
    for s in (1, -1):
        tube(hb, [(0, 0.782 * H, 0.050 * H), (s * 0.040 * H, 0.790 * H, 0.030 * H),
                  (s * L['shoulderX'], 0.788 * H, 0.010 * H)],
             [0.0075 * H, 0.0080 * H, 0.0085 * H], 9, mat, bone, col=bc,
             weights={'chest': 0.8, 'upperarm_R' if s > 0 else 'upperarm_L': 0.2}, ref=(0, 1, 0),
             cap_start=True, cap_end='round', uv_v=0.4)
    for s in (1, -1):
        ribbon(hb, (s * 0.052 * H, 0.770 * H, -0.022 * H), (s * 0.075 * H, 0.680 * H, -0.020 * H),
               0.018 * H, 0.014 * H, 0.006 * H, mat, bone, col=bc2,
               weights={'chest': 0.8, 'upperarm_R' if s > 0 else 'upperarm_L': 0.2}, normal=(0, 0, -1))
    for s, side in ((1, 'R'), (-1, 'L')):
        ball(hb, (s * L['shoulderX'], L['shoulderY'], 0.004 * H), 0.032 * H, 0.027 * H, 0.030 * H,
             mat, bone, bc, {'chest': 0.5, 'upperarm_' + side: 0.5}, segs=12, rings=6)

    # ---- arms ----
    for s, side in ((1, 'R'), (-1, 'L')):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.004 * H)
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        mid = ((sh[0] + el[0]) * 0.5, (sh[1] + el[1]) * 0.5, 0.004 * H)
        tube(hb, [sh, mid, el], [(0.020 * H, 0.018 * H), (0.016 * H, 0.015 * H), (0.018 * H, 0.017 * H)], 12,
             mat, bone, col=bc, weights=[{'chest': 0.25, 'upperarm_' + side: 0.75}, {'upperarm_' + side: 1.0},
                                        {'upperarm_' + side: 0.55, 'forearm_' + side: 0.45}], uv_v=0.6)
        ball(hb, el, 0.020 * H, 0.019 * H, 0.020 * H, mat, bone, bc2,
             {'upperarm_' + side: 0.4, 'forearm_' + side: 0.6}, segs=10, rings=5)
        mid2 = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        tube(hb, [el, mid2, wr], [(0.017 * H, 0.016 * H), (0.014 * H, 0.013 * H), (0.013 * H, 0.012 * H)], 12,
             mat, bone, col=bc, weights=[{'upperarm_' + side: 0.3, 'forearm_' + side: 0.7}, {'forearm_' + side: 1.0},
                                        {'forearm_' + side: 0.7, 'hand_' + side: 0.3}], uv_v=0.6)
        off = s * 0.010 * H
        tube(hb, [(el[0] - off * 0.6, el[1] - 0.002 * H, el[2] - 0.006 * H),
                  (mid2[0] - off * 0.7, mid2[1], mid2[2] - 0.008 * H),
                  (wr[0] - off * 0.8, wr[1] + 0.004 * H, wr[2] - 0.008 * H)],
             [0.0068 * H, 0.0060 * H, 0.0055 * H], 8, mat, bone, col=bc2,
             weights=[{'forearm_' + side: 1.0}, {'forearm_' + side: 1.0}, {'forearm_' + side: 0.7, 'hand_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
        ball(hb, wr, 0.014 * H, 0.013 * H, 0.014 * H, mat, bone, bc,
             {'forearm_' + side: 0.5, 'hand_' + side: 0.5}, segs=10, rings=5)
        pc = (wr[0] + s * 0.004 * H, wr[1] - 0.026 * H, wr[2] + 0.012 * H)
        ball(hb, pc, 0.019 * H, 0.028 * H, 0.019 * H, mat, bone, bc, {'hand_' + side: 1.0}, segs=12, rings=6)
        for fi in range(4):
            fx = pc[0] + (fi - 1.5) * 0.0085 * H
            fz = pc[2] + 0.010 * H + fi * 0.002 * H
            by = pc[1] - 0.016 * H
            ln = (0.034 - fi * 0.002) * H
            if side == 'R':
                fp = [(fx, by, fz), (fx + 0.001 * H, by - ln * 0.34, fz + 0.010 * H),
                      (fx - 0.002 * H, by - ln * 0.72, fz + 0.022 * H)]
            else:
                fp = [(fx, by, fz), (fx + s * 0.002 * H, by - ln * 0.50, fz + 0.007 * H),
                      (fx + s * 0.003 * H, by - ln * 0.92, fz + 0.017 * H)]
            tube(hb, fp, [0.0058 * H, 0.0052 * H, 0.0040 * H], 8, mat, bone, col=bc,
                 weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
            ball(hb, fp[1], 0.0065 * H, 0.0065 * H, 0.0065 * H, mat, bone, bc2, {'hand_' + side: 1.0}, segs=8, rings=4)
        tp = [(pc[0] - s * 0.007 * H, pc[1] - 0.004 * H, pc[2] + 0.014 * H),
              (pc[0] - s * 0.011 * H, pc[1] - 0.018 * H, pc[2] + 0.024 * H),
              (pc[0] - s * 0.013 * H, pc[1] - 0.034 * H, pc[2] + 0.028 * H)]
        tube(hb, tp, [0.0062 * H, 0.0054 * H, 0.0044 * H], 8, mat, bone, col=bc,
             weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)

    # ---- legs ----
    for s, side in ((1, 'R'), (-1, 'L')):
        hip = (s * L['hipX'], L['hipY'], 0.0)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        an = (s * L['ankleX'], L['ankleY'], 0.004 * H)
        ball(hb, hip, 0.027 * H, 0.026 * H, 0.027 * H, mat, bone, bc,
             {'hips': 0.5, 'thigh_' + side: 0.5}, segs=12, rings=6)
        midt = ((hip[0] + kn[0]) * 0.5, (hip[1] + kn[1]) * 0.5, L['kneeZ'] * 0.4)
        tube(hb, [hip, midt, kn], [(0.022 * H, 0.022 * H), (0.020 * H, 0.020 * H), (0.020 * H, 0.021 * H)], 14,
             mat, bone, col=bc, weights=[{'hips': 0.4, 'thigh_' + side: 0.6}, {'thigh_' + side: 1.0},
                                        {'thigh_' + side: 0.55, 'shin_' + side: 0.45}], uv_v=0.7)
        ball(hb, kn, 0.022 * H, 0.021 * H, 0.022 * H, mat, bone, bc2,
             {'thigh_' + side: 0.45, 'shin_' + side: 0.55}, segs=12, rings=6)
        ball(hb, (kn[0], kn[1], kn[2] + 0.014 * H), 0.012 * H, 0.016 * H, 0.010 * H, mat, bone, bc,
             {'thigh_' + side: 0.3, 'shin_' + side: 0.7}, segs=10, rings=5)
        mids = ((kn[0] + an[0]) * 0.5, (kn[1] + an[1]) * 0.5, (kn[2] + an[2]) * 0.5)
        tube(hb, [kn, mids, an], [(0.019 * H, 0.019 * H), (0.015 * H, 0.015 * H), (0.015 * H, 0.015 * H)], 12,
             mat, bone, col=bc, weights=[{'thigh_' + side: 0.4, 'shin_' + side: 0.6}, {'shin_' + side: 1.0},
                                        {'shin_' + side: 0.7, 'foot_' + side: 0.3}], uv_v=0.7)
        tube(hb, [(kn[0] + s * 0.008 * H, kn[1] - 0.004 * H, kn[2] - 0.004 * H),
                  (mids[0] + s * 0.008 * H, mids[1], mids[2] - 0.006 * H),
                  (an[0] + s * 0.008 * H, an[1] + 0.002 * H, an[2] - 0.006 * H)],
             [0.0066 * H, 0.0058 * H, 0.0050 * H], 8, mat, bone, col=bc2,
             weights=[{'shin_' + side: 0.7, 'thigh_' + side: 0.3}, {'shin_' + side: 1.0}, {'shin_' + side: 0.7, 'foot_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
        ball(hb, an, 0.015 * H, 0.014 * H, 0.015 * H, mat, bone, bc,
             {'shin_' + side: 0.5, 'foot_' + side: 0.5}, segs=10, rings=5)
        foot_block(hb, an[0], an[2] + 0.018 * H, 0.025 * H, 0.050 * H, 0.045 * H, mat, bone, bc2,
                   {'foot_' + side: 1.0}, segs=14, toe=1.0)
        for ti in range(3):
            tx = an[0] + (ti - 1) * 0.011 * H
            spike(hb, (tx, 0.004 * H, an[2] + 0.060 * H), (tx, 0.002 * H, an[2] + 0.082 * H),
                  0.0065 * H, 0.003 * H, 8, mat, bone, bc, {'foot_' + side: 1.0}, ref=(1, 0, 0))

    # ---- tattered waistcloth and belt ----
    belt_y = 0.505 * H
    ring(hb, 0, belt_y, 0.002 * H, 0.068 * H, 0.046 * H, 0.008 * H, mat, 'leather', col=(0.82, 0.72, 0.54),
         weights={'hips': 0.8, 'spine': 0.2}, n=26, segs=8)
    flap_specs = [(-0.050, 0.036, 0.040, 0.046), (-0.016, 0.042, 0.034, 0.052), (0.024, 0.040, 0.036, 0.042), (0.058, 0.026, 0.030, 0.034)]
    for fi, (fx, fz, wid, ln) in enumerate(flap_specs):
        rings = [
            R(H, belt_y / H - 0.002, wid * 0.96, 0.006, 0.006, {'hips': 1.0}, 0.84, cx=fx, cz=fz),
            R(H, belt_y / H - ln * 0.40, wid * 0.92, 0.006, 0.006, {'hips': 1.0}, 0.92, cx=fx + (fi - 1.5) * 0.004, cz=fz + 0.004),
            R(H, belt_y / H - ln * 0.72, wid * 0.80, 0.005, 0.005, {'hips': 1.0}, 0.88, cx=fx + (fi - 1.5) * 0.007, cz=fz + 0.006),
            R(H, belt_y / H - ln, wid * 0.62, 0.004, 0.004, {'hips': 1.0}, 0.80, cx=fx + (fi - 1.5) * 0.010, cz=fz + 0.007),
        ]
        loft(hb, rings, 10, mat, 'dark_cloth', col=(0.92, 0.94, 0.98), weights={'hips': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    cape_rings = [
        R(H, 0.26, 0.050, 0.010, 0.010, {'cape': 1.0}, 0.72, cz=-0.068),
        R(H, 0.38, 0.064, 0.012, 0.012, {'cape': 1.0}, 0.82, cz=-0.076),
        R(H, 0.52, 0.076, 0.014, 0.014, {'cape': 0.7, 'chest': 0.3}, 0.88, cz=-0.070),
        R(H, 0.66, 0.088, 0.016, 0.016, {'cape': 0.3, 'chest': 0.7}, 0.94, cz=-0.062),
        R(H, 0.775, 0.080, 0.014, 0.014, {'chest': 1.0}, 0.98, cz=-0.050),
    ]
    loft(hb, cape_rings, 18, mat, 'dark_cloth', col=(0.86, 0.90, 0.98), weights=None, cap_bottom=False, cap_top=True, uv_v=1.4)
    for tx, tl in ((-0.045, 0.10), (0.0, 0.07), (0.048, 0.12)):
        tube(hb, [(tx * H, 0.36 * H, -0.076 * H), (tx * 1.2 * H, (0.36 - tl * 0.5) * H, -0.080 * H),
                  (tx * 1.5 * H, (0.36 - tl) * H, -0.082 * H)], [0.020 * H, 0.016 * H, 0.008 * H], 8,
             mat, 'dark_cloth', col=(0.80, 0.84, 0.94), weights={'cape': 1.0}, ref=(1, 0, 0),
             cap_start=True, cap_end='round', uv_v=0.5)

    # ---- iron pauldrons (EnemyTrim -> rank tinted) ----
    for s, side, big in ((-1, 'L', True), (1, 'R', False)):
        cx = s * (L['shoulderX'] + 0.004 * H)
        cy = L['shoulderY'] + 0.010 * H
        rr = 0.045 * H if big else 0.032 * H
        rr_z = 0.050 * H if big else 0.036 * H
        w = {'chest': 0.35, 'upperarm_' + side: 0.65}
        dome = [
            {'y': cy - rr * 0.7, 'cx': cx, 'cz': 0.008 * H, 'rx': rr * 0.88, 'rz': rr_z * 0.92, 'rz_b': rr_z * 0.85, 'w': w, 'shade': 0.72},
            {'y': cy, 'cx': cx + s * 0.004 * H, 'cz': 0.008 * H, 'rx': rr, 'rz': rr_z, 'rz_b': rr_z * 0.88, 'w': w, 'shade': 0.86},
            {'y': cy + rr * 0.55, 'cx': cx, 'cz': 0.004 * H, 'rx': rr * 0.86, 'rz': rr_z * 0.86, 'rz_b': rr_z * 0.80, 'w': w, 'shade': 0.98},
            {'y': cy + rr * 0.95, 'cx': cx, 'cz': 0.0, 'rx': rr * 0.56, 'rz': rr_z * 0.60, 'rz_b': rr_z * 0.60, 'w': w, 'shade': 1.0},
            {'y': cy + rr * 1.14, 'cx': cx, 'cz': 0.0, 'rx': rr * 0.24, 'rz': rr_z * 0.28, 'rz_b': rr_z * 0.28, 'w': w, 'shade': 0.94},
        ]
        loft(hb, dome, 18, 'EnemyTrim', 'trim', col=(1, 1, 1), weights=w, cap_bottom=True, cap_top=True, uv_v=0.8)
        ring(hb, cx, cy - rr * 0.45, 0.008 * H, rr * 0.94, rr_z * 0.96, 0.010 * H, 'EnemyTrim', 'trim',
             col=(0.92, 0.92, 0.92), weights=w, n=20, segs=8)
        for ang in (-0.5, 0.0, 0.5):
            bx = cx + s * 0.010 * H + math.cos(ang) * rr * 0.36
            bz = 0.008 * H + math.sin(ang) * rr_z * 0.30
            spike(hb, (bx, cy + rr * 0.86, bz), (bx + s * 0.004 * H, cy + rr * 1.70, bz),
                  0.009 * H, 0.002 * H, 7, 'EnemyTrim', 'trim', col=(0.95, 0.95, 0.95), weights=w)

    ribbon(hb, (0.070 * H, 0.795 * H, 0.048 * H), (-0.060 * H, 0.600 * H, 0.050 * H),
           0.012 * H, 0.012 * H, 0.005 * H, mat, 'leather', col=(0.84, 0.72, 0.52),
           weights={'chest': 0.55, 'spine': 0.45}, normal=(0, 0, 1))
    ball(hb, (0.008 * H, 0.700 * H, 0.058 * H), 0.015 * H, 0.015 * H, 0.008 * H, 'EnemyTrim', 'trim',
         col=(0.96, 0.96, 0.96), weights={'chest': 0.6, 'spine': 0.4}, segs=12, rings=5)

    # ---- skull head ----
    hb0 = L['headBase']
    ht0 = L['headTop']
    skull_rings = [
        {'y': hb0 + 0.002 * H, 'cz': 0.012 * H, 'rx': 0.030 * H, 'rz': 0.036 * H, 'rz_b': 0.028 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.030 * H, 'cz': 0.014 * H, 'rx': 0.046 * H, 'rz': 0.054 * H, 'rz_b': 0.038 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.062 * H, 'cz': 0.012 * H, 'rx': 0.058 * H, 'rz': 0.064 * H, 'rz_b': 0.046 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.092 * H, 'cz': 0.008 * H, 'rx': 0.063 * H, 'rz': 0.067 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': hb0 + 0.116 * H, 'cz': 0.004 * H, 'rx': 0.060 * H, 'rz': 0.060 * H, 'rz_b': 0.054 * H, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': ht0 - 0.014 * H, 'cz': 0.002 * H, 'rx': 0.046 * H, 'rz': 0.044 * H, 'rz_b': 0.044 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.004 * H, 'cz': 0.002 * H, 'rx': 0.024 * H, 'rz': 0.024 * H, 'rz_b': 0.024 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, skull_rings, 22, mat, bone, col=bc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.8)
    tube(hb, [(-0.045 * H, hb0 + 0.092 * H, 0.050 * H), (-0.020 * H, hb0 + 0.098 * H, 0.058 * H),
              (0.0, hb0 + 0.097 * H, 0.060 * H), (0.020 * H, hb0 + 0.098 * H, 0.058 * H),
              (0.045 * H, hb0 + 0.092 * H, 0.050 * H)], [0.007 * H, 0.009 * H, 0.009 * H, 0.009 * H, 0.007 * H], 10,
         mat, bone, col=bc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.3)
    for sx in (-0.030, 0.030):
        ball(hb, (sx * H, hb0 + 0.078 * H, 0.054 * H), 0.017 * H, 0.019 * H, 0.012 * H, mat, 'dark_cloth',
             col=(0.42, 0.36, 0.28), weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.078 * H, 0.064 * H), 0.0075 * H, 0.0085 * H, 0.006 * H, mat, 'glow',
             col=(1.0, 0.86, 0.50), weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.079 * H, 0.066 * H), 0.0038 * H, 0.0042 * H, 0.003 * H, mat, 'glow',
             col=(1.0, 0.98, 0.86), weights={'head': 1.0}, segs=8, rings=3)
        tube(hb, [(sx * H - 0.017 * H, hb0 + 0.086 * H, 0.058 * H), (sx * H, hb0 + 0.097 * H, 0.060 * H),
                  (sx * H + 0.017 * H, hb0 + 0.086 * H, 0.058 * H)], [0.004 * H, 0.0045 * H, 0.004 * H], 8,
             mat, bone, col=bc2, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    ball(hb, (0, hb0 + 0.058 * H, 0.066 * H), 0.011 * H, 0.017 * H, 0.008 * H, mat, 'dark_cloth',
         col=(0.40, 0.34, 0.27), weights={'head': 1.0}, segs=10, rings=4, rot=qrot_deg(AX_RIGHT, 12))
    ball(hb, (0, hb0 + 0.060 * H, 0.060 * H), 0.013 * H, 0.008 * H, 0.010 * H, mat, bone, col=bc2,
         weights={'head': 1.0}, segs=10, rings=4)
    for sx in (-0.036, 0.036):
        ball(hb, (sx * H, hb0 + 0.046 * H, 0.046 * H), 0.017 * H, 0.013 * H, 0.014 * H, mat, bone, col=bc,
             weights={'head': 1.0}, segs=12, rings=5)
    tube(hb, [(-0.030 * H, hb0 + 0.040 * H, 0.044 * H), (-0.018 * H, hb0 + 0.026 * H, 0.056 * H),
              (0.0, hb0 + 0.022 * H, 0.060 * H), (0.018 * H, hb0 + 0.026 * H, 0.056 * H),
              (0.030 * H, hb0 + 0.040 * H, 0.044 * H)], [0.010 * H, 0.009 * H, 0.008 * H, 0.009 * H, 0.010 * H], 10,
         mat, bone, col=bc, weights={'head': 1.0}, ref=(0, 1, 0), cap_start='round', cap_end='round', uv_v=0.3)
    for ti in range(7):
        tx = (ti - 3) * 0.0095 * H
        ty = hb0 + 0.023 * H - abs(ti - 3) * 0.0012 * H
        tz = 0.060 * H - abs(ti - 3) * 0.0028 * H
        spike(hb, (tx, ty, tz), (tx, ty - 0.008 * H, tz + 0.002 * H), 0.0042 * H, 0.0022 * H, 8, mat, bone,
              col=(1.0, 0.98, 0.92), weights={'head': 1.0})
    jaw_pts = [(-0.034 * H, hb0 + 0.036 * H, 0.036 * H), (-0.030 * H, hb0 + 0.008 * H, 0.044 * H),
               (-0.016 * H, hb0 - 0.008 * H, 0.054 * H), (0.0, hb0 - 0.012 * H, 0.058 * H),
               (0.016 * H, hb0 - 0.008 * H, 0.054 * H), (0.030 * H, hb0 + 0.008 * H, 0.044 * H),
               (0.034 * H, hb0 + 0.036 * H, 0.036 * H)]
    tube(hb, jaw_pts, [0.008 * H, 0.010 * H, 0.011 * H, 0.012 * H, 0.011 * H, 0.010 * H, 0.008 * H], 10,
         mat, bone, col=bc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)
    ball(hb, (0, hb0 - 0.010 * H, 0.048 * H), 0.016 * H, 0.012 * H, 0.014 * H, mat, bone, col=bc,
         weights={'head': 1.0}, segs=12, rings=5)
    for ti in range(6):
        tx = (ti - 2.5) * 0.009 * H
        ty = hb0 + 0.010 * H - abs(ti - 2.5) * 0.001 * H
        tz = 0.058 * H - abs(ti - 2.5) * 0.0022 * H
        spike(hb, (tx, ty, tz), (tx, ty + 0.008 * H, tz - 0.002 * H), 0.0036 * H, 0.0018 * H, 8, mat, bone,
              col=(1.0, 0.98, 0.92), weights={'head': 1.0})
    for sx in (-0.050, 0.050):
        tube(hb, [(sx * H, hb0 + 0.082 * H, 0.020 * H), (sx * H * 1.03, hb0 + 0.070 * H, 0.040 * H),
                  (sx * H * 0.86, hb0 + 0.048 * H, 0.050 * H)], [0.0055 * H, 0.005 * H, 0.004 * H], 8,
             mat, bone, col=bc2, weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    for sx in (-0.014, 0.014):
        tube(hb, [(sx * H, ht0 - 0.030 * H, 0.026 * H), (sx * H * 0.85, ht0 - 0.016 * H, 0.008 * H),
                  (0, ht0 - 0.008 * H, -0.014 * H)], [0.003 * H, 0.0026 * H, 0.0022 * H], 6,
             mat, 'bone', col=(0.55, 0.48, 0.36), weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')

    # ---- bone staff with shard crystal (right hand) ----
    sx0 = 0.148 * H
    sz0 = 0.036 * H
    tube(hb, [(sx0, 0.16 * H, sz0 + 0.004 * H), (sx0 - 0.004 * H, 0.42 * H, sz0), (sx0 + 0.002 * H, 0.68 * H, sz0),
              (sx0 + 0.003 * H, 0.90 * H, sz0)], [0.016 * H, 0.017 * H, 0.016 * H, 0.017 * H], 12,
         mat, 'wood', col=(0.80, 0.68, 0.48), weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end=True, uv_v=1.2)
    for gy, gr in ((0.20, 0.019), (0.30, 0.020), (0.44, 0.021), (0.58, 0.022), (0.72, 0.021)):
        ring(hb, sx0, gy * H, sz0, gr * H, gr * H, 0.006 * H, mat, 'leather', col=(0.84, 0.70, 0.48),
             weights={'hand_R': 1.0}, n=14, segs=8)
    for ang in (-0.6, 0.0, 0.6, 1.2):
        bx = sx0 + math.cos(ang) * 0.008 * H
        bz = sz0 + math.sin(ang) * 0.008 * H
        tube(hb, [(bx, 0.88 * H, bz), (bx + math.cos(ang) * 0.012 * H, 0.94 * H, bz + math.sin(ang) * 0.012 * H),
                  (bx + math.cos(ang) * 0.018 * H, 1.00 * H, bz + math.sin(ang) * 0.018 * H)],
             [0.008 * H, 0.0065 * H, 0.0035 * H], 8, mat, bone, col=bc2, weights={'hand_R': 1.0},
             ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
    cry_rings = [
        {'y': 0.955 * H, 'cx': sx0, 'cz': sz0, 'rx': 0.006 * H, 'rz': 0.006 * H, 'rz_b': 0.006 * H, 'w': {'hand_R': 1.0}, 'shade': 0.72},
        {'y': 0.975 * H, 'cx': sx0, 'cz': sz0, 'rx': 0.017 * H, 'rz': 0.017 * H, 'rz_b': 0.017 * H, 'w': {'hand_R': 1.0}, 'shade': 0.84},
        {'y': 1.010 * H, 'cx': sx0, 'cz': sz0, 'rx': 0.021 * H, 'rz': 0.021 * H, 'rz_b': 0.021 * H, 'w': {'hand_R': 1.0}, 'shade': 0.96},
        {'y': 1.045 * H, 'cx': sx0, 'cz': sz0, 'rx': 0.014 * H, 'rz': 0.014 * H, 'rz_b': 0.014 * H, 'w': {'hand_R': 1.0}, 'shade': 1.0},
        {'y': 1.085 * H, 'cx': sx0, 'cz': sz0, 'rx': 0.0015 * H, 'rz': 0.0015 * H, 'rz_b': 0.0015 * H, 'w': {'hand_R': 1.0}, 'shade': 0.95},
    ]
    loft(hb, cry_rings, 6, mat, 'glow', col=(0.62, 0.52, 1.0), weights={'hand_R': 1.0}, cap_bottom=True, cap_top=True, uv_v=1.0)
    for sgn, ang in ((-1, 0.9), (1, -0.7)):
        bx = sx0 + sgn * 0.012 * H
        bz = sz0 + 0.004 * H
        spike(hb, (bx, 0.972 * H, bz), (bx + sgn * 0.010 * H, 1.022 * H, bz + 0.004 * H), 0.006 * H, 0.001 * H,
              6, mat, 'glow', col=(0.74, 0.64, 1.0), weights={'hand_R': 1.0})
    ribbon(hb, (sx0 - 0.012 * H, 0.895 * H, sz0 + 0.010 * H), (sx0 - 0.030 * H, 0.845 * H, sz0 + 0.020 * H),
           0.006 * H, 0.003 * H, 0.002 * H, mat, 'dark_cloth', col=(0.82, 0.86, 0.96), weights={'hand_R': 1.0})


def skeleton_bones():
    H = 116.0
    L = hu_layout(H)
    bones = humanoid_bones(L, H, cape=False)
    bones.append(('cape', (0, 0.775 * H, -0.05 * H), (0, 0.33 * H, -0.08 * H), 'chest'))
    return bones


# =====================================================================
#  ZOMBIE (h 107) -- shambling rot-flesh corpse in torn rags
# =====================================================================
def build_zombie(hb):
    H = 107.0
    L = hu_layout(H, hip=0.50, knee=0.28, ankle=0.055, shoulder=0.74, shoulder_x=0.098,
                  head_base=0.860, head_top=0.985, torso_hip=0.082, torso_waist=0.080, torso_chest=0.104, torso_sh=0.112, torso_depth=0.066)
    mat = 'EnemyBody'
    flesh = 'flesh'
    fc = (0.94, 0.94, 0.90)
    fc2 = (0.84, 0.84, 0.78)

    torso = [
        R(H, 0.44, 0.074, 0.054, 0.050, {'hips': 1.0}, 0.84),
        R(H, 0.48, 0.086, 0.062, 0.056, {'hips': 1.0}, 0.92),
        R(H, 0.54, 0.094, 0.072, 0.060, {'hips': 0.6, 'spine': 0.4}, 0.90),
        R(H, 0.60, 0.096, 0.076, 0.060, {'spine': 1.0}, 0.92),
        R(H, 0.66, 0.094, 0.070, 0.058, {'spine': 0.5, 'chest': 0.5}, 0.94),
        R(H, 0.72, 0.098, 0.068, 0.056, {'chest': 1.0}, 0.98),
        R(H, 0.76, 0.092, 0.060, 0.050, {'chest': 1.0}, 0.97),
        R(H, 0.79, 0.070, 0.044, 0.040, {'chest': 0.7, 'neck': 0.3}, 0.92),
        R(H, 0.81, 0.046, 0.034, 0.032, {'neck': 1.0}, 0.88),
    ]
    loft(hb, torso, 24, mat, flesh, col=fc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.6)

    shirt_rings = [
        R(H, 0.60, 0.094, 0.062, 0.055, {'spine': 1.0}, 0.80, cz=-0.008),
        R(H, 0.66, 0.097, 0.060, 0.052, {'spine': 0.5, 'chest': 0.5}, 0.88, cz=-0.004),
        R(H, 0.72, 0.100, 0.058, 0.050, {'chest': 1.0}, 0.94),
        R(H, 0.76, 0.094, 0.052, 0.044, {'chest': 1.0}, 0.92),
        R(H, 0.79, 0.072, 0.040, 0.036, {'chest': 0.7, 'neck': 0.3}, 0.86),
    ]
    loft(hb, shirt_rings, 24, mat, 'dark_cloth', col=(0.90, 0.88, 0.80), weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.2)
    for i in range(4):
        y0 = 0.655 * H + i * 0.026 * H
        pts = [(-0.010 * H, y0, 0.058 * H), (-0.040 * H, y0 - 0.004 * H, 0.052 * H),
               (-0.060 * H, y0 - 0.012 * H, 0.042 * H), (-0.048 * H, y0 - 0.020 * H, 0.034 * H)]
        tube(hb, pts, [0.007 * H, 0.007 * H, 0.006 * H, 0.005 * H], 8, mat, 'bone', col=(0.92, 0.90, 0.82),
             weights={'chest': 0.8, 'spine': 0.2}, ref=(0, 1, 0), cap_start=True, cap_end='round', uv_v=0.4)

    tube(hb, [(0, 0.795 * H, 0.004 * H), (0, 0.825 * H, 0.010 * H), (0, 0.860 * H, 0.014 * H)],
         [0.038 * H, 0.034 * H, 0.032 * H], 16, mat, flesh, col=fc2,
         weights=[{'chest': 0.6, 'neck': 0.4}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}], ref=(1, 0, 0), cap_start=False, cap_end=False)

    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 + 0.004 * H, 'cz': 0.016 * H, 'rx': 0.038 * H, 'rz': 0.050 * H, 'rz_b': 0.034 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.034 * H, 'cz': 0.018 * H, 'rx': 0.054 * H, 'rz': 0.060 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.068 * H, 'cz': 0.014 * H, 'rx': 0.066 * H, 'rz': 0.070 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.098 * H, 'cz': 0.008 * H, 'rx': 0.068 * H, 'rz': 0.072 * H, 'rz_b': 0.054 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.028 * H, 'cz': 0.002 * H, 'rx': 0.060 * H, 'rz': 0.064 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.012 * H, 'cz': 0.0, 'rx': 0.042 * H, 'rz': 0.044 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': ht0 - 0.002 * H, 'cz': 0.0, 'rx': 0.020 * H, 'rz': 0.020 * H, 'rz_b': 0.020 * H, 'w': {'head': 1.0}, 'shade': 0.90},
    ]
    loft(hb, head_rings, 24, mat, flesh, col=fc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    tube(hb, [(-0.046 * H, hb0 + 0.104 * H, 0.050 * H), (-0.020 * H, hb0 + 0.110 * H, 0.060 * H),
              (0, hb0 + 0.108 * H, 0.063 * H), (0.020 * H, hb0 + 0.110 * H, 0.060 * H),
              (0.046 * H, hb0 + 0.104 * H, 0.050 * H)], [0.0065 * H, 0.009 * H, 0.009 * H, 0.009 * H, 0.0065 * H], 10,
         mat, flesh, col=fc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    for sx in (-0.030, 0.030):
        ball(hb, (sx * H, hb0 + 0.086 * H, 0.056 * H), 0.016 * H, 0.018 * H, 0.011 * H, mat, 'flesh',
             col=(0.42, 0.44, 0.36), weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.086 * H, 0.064 * H), 0.008 * H, 0.009 * H, 0.006 * H, mat, 'glow',
             col=(0.94, 0.98, 0.72), weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.086 * H, 0.066 * H), 0.0035 * H, 0.004 * H, 0.0028 * H, mat, 'glow',
             col=(1.0, 1.0, 0.94), weights={'head': 1.0}, segs=8, rings=3)
        tube(hb, [(sx * H - 0.017 * H, hb0 + 0.094 * H, 0.060 * H), (sx * H - 0.004 * H, hb0 + 0.103 * H, 0.064 * H),
                  (sx * H + 0.015 * H, hb0 + 0.096 * H, 0.060 * H)], [0.004 * H, 0.0045 * H, 0.004 * H], 8,
             mat, flesh, col=fc2, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
        tube(hb, [(sx * H - 0.014 * H, hb0 + 0.074 * H, 0.061 * H), (sx * H, hb0 + 0.068 * H, 0.064 * H),
                  (sx * H + 0.014 * H, hb0 + 0.074 * H, 0.061 * H)], [0.003 * H, 0.0035 * H, 0.003 * H], 8,
             mat, flesh, col=(0.70, 0.66, 0.56), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    tube(hb, [(0, hb0 + 0.090 * H, 0.066 * H), (0, hb0 + 0.075 * H, 0.075 * H), (0, hb0 + 0.062 * H, 0.080 * H),
              (0, hb0 + 0.056 * H, 0.076 * H)], [(0.006 * H, 0.005 * H), (0.007 * H, 0.006 * H), (0.009 * H, 0.008 * H), (0.008 * H, 0.008 * H)],
         10, mat, flesh, col=fc2, weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    ball(hb, (-0.009 * H, hb0 + 0.058 * H, 0.076 * H), 0.007 * H, 0.006 * H, 0.007 * H, mat, flesh, col=fc2,
         weights={'head': 1.0}, segs=10, rings=4)
    ball(hb, (0.009 * H, hb0 + 0.058 * H, 0.076 * H), 0.007 * H, 0.006 * H, 0.007 * H, mat, flesh, col=fc2,
         weights={'head': 1.0}, segs=10, rings=4)
    for sx in (-0.034, 0.034):
        ball(hb, (sx * H, hb0 + 0.052 * H, 0.050 * H), 0.019 * H, 0.017 * H, 0.014 * H, mat, flesh, col=fc,
             weights={'head': 1.0}, segs=12, rings=5)
    jaw_rings = [
        {'y': hb0 - 0.006 * H, 'cx': 0.002 * H, 'cz': 0.038 * H, 'rx': 0.026 * H, 'rz': 0.032 * H, 'rz_b': 0.022 * H, 'w': {'head': 1.0}, 'shade': 0.82},
        {'y': hb0 + 0.006 * H, 'cx': 0.002 * H, 'cz': 0.040 * H, 'rx': 0.032 * H, 'rz': 0.036 * H, 'rz_b': 0.028 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.020 * H, 'cx': 0.002 * H, 'cz': 0.036 * H, 'rx': 0.034 * H, 'rz': 0.034 * H, 'rz_b': 0.030 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, jaw_rings, 14, mat, flesh, col=fc2, weights={'head': 1.0}, cap_bottom=True, cap_top=False, uv_v=0.6)
    ball(hb, (0, hb0 + 0.030 * H, 0.060 * H), 0.017 * H, 0.010 * H, 0.008 * H, mat, 'dark_cloth', col=(0.42, 0.34, 0.30),
         weights={'head': 1.0}, segs=12, rings=4)
    for ti in range(6):
        tx = (ti - 2.5) * 0.0085 * H
        ty = hb0 + 0.030 * H - abs(ti - 2.5) * 0.0015 * H
        tz = 0.062 * H - abs(ti - 2.5) * 0.002 * H
        if ti in (1, 4):
            continue
        spike(hb, (tx, ty, tz), (tx, ty - 0.008 * H, tz + 0.001 * H), 0.0036 * H, 0.0018 * H, 7, mat, 'bone',
              col=(0.96, 0.94, 0.86), weights={'head': 1.0})
        spike(hb, (tx, ty - 0.001 * H, tz - 0.004 * H), (tx, ty + 0.007 * H, tz - 0.006 * H), 0.0032 * H, 0.0016 * H, 7, mat, 'bone',
              col=(0.92, 0.90, 0.82), weights={'head': 1.0})
    for i in range(5):
        ang = -0.5 + i * 0.25
        hx = math.sin(ang) * 0.036 * H
        hz = -0.032 * H - 0.010 * H * i
        tube(hb, [(hx, ht0 - 0.020 * H + i * 0.004 * H, hz), (hx * 1.3, ht0 - 0.010 * H, hz - 0.020 * H),
                  (hx * 1.5, ht0 - 0.002 * H, hz - 0.034 * H)], [0.006 * H, 0.0045 * H, 0.002 * H], 7,
             mat, 'dark_cloth', col=(0.50, 0.42, 0.30), weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')

    hu_limbs(hb, L, H, mat, flesh, fc2, arm_r=(0.026, 0.022, 0.018), leg_r=(0.032, 0.024, 0.016),
             foot_rx=0.030, foot_rz=0.054, foot_h=0.052, foot_mat=mat, foot_cell=flesh, foot_col=fc2,
             hand_col=fc2, finger_len=1.05, segs=14)
    for s, side in ((1, 'R'), (-1, 'L')):
        sleeve_pts = [(s * (L['shoulderX'] - 0.004 * H), L['shoulderY'] + 0.014 * H, -0.002 * H),
                      (s * (L['shoulderX'] + 0.010 * H), L['shoulderY'] - 0.010 * H, -0.004 * H),
                      (s * (L['shoulderX'] + 0.014 * H), (L['shoulderY'] + L['elbowY']) * 0.5 + 0.020 * H, -0.010 * H)]
        tube(hb, sleeve_pts, [(0.036 * H, 0.034 * H), (0.035 * H, 0.032 * H), (0.030 * H, 0.028 * H)], 14,
             mat, 'dark_cloth', col=(0.86, 0.84, 0.76), weights=[{'chest': 0.4, 'upperarm_' + side: 0.6}, {'upperarm_' + side: 1.0},
                                                               {'upperarm_' + side: 0.6, 'forearm_' + side: 0.4}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.7)
        ribbon(hb, (s * (L['shoulderX'] + 0.014 * H), (L['shoulderY'] + L['elbowY']) * 0.5 + 0.020 * H, -0.010 * H),
               (s * (L['shoulderX'] + 0.020 * H), (L['shoulderY'] + L['elbowY']) * 0.5 + 0.020 * H - 0.034 * H, -0.014 * H),
               0.012 * H, 0.005 * H, 0.002 * H, mat, 'dark_cloth', col=(0.84, 0.82, 0.74),
               weights={'upperarm_' + side: 1.0}, normal=(1, 0, 0))

    ring(hb, 0, 0.515 * H, 0.004 * H, 0.086 * H, 0.062 * H, 0.009 * H, mat, 'leather', col=(0.82, 0.70, 0.50),
         weights={'hips': 0.8, 'spine': 0.2}, n=26, segs=8)
    ball(hb, (0, 0.512 * H, 0.068 * H), 0.018 * H, 0.015 * H, 0.008 * H, 'EnemyTrim', 'trim', col=(0.95, 0.95, 0.95),
         weights={'hips': 1.0}, segs=12, rings=5)
    for side, s in (('R', 1), ('L', -1)):
        hip = (s * L['hipX'], L['hipY'], 0.0)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        midt = ((hip[0] + kn[0]) * 0.5, (hip[1] + kn[1]) * 0.5, L['kneeZ'] * 0.4)
        tube(hb, [hip, midt, kn], [(0.038 * H, 0.038 * H), (0.034 * H, 0.034 * H), (0.030 * H, 0.030 * H)], 16,
             mat, 'dark_cloth', col=(0.84, 0.82, 0.74), weights=[{'hips': 0.45, 'thigh_' + side: 0.55}, {'thigh_' + side: 1.0},
                                                                {'thigh_' + side: 0.7, 'shin_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=False, cap_end=False, uv_v=0.9)
        for k in range(3):
            ang = (k - 1) * 0.8
            bx = kn[0] + math.cos(ang) * 0.026 * H
            bz = kn[2] + math.sin(ang) * 0.024 * H
            tube(hb, [(bx, kn[1] + 0.004 * H, bz), (bx + s * 0.002 * H, kn[1] - 0.030 * H, bz + 0.004 * H),
                      (bx + s * 0.004 * H, kn[1] - 0.052 * H, bz + 0.006 * H)], [0.012 * H, 0.010 * H, 0.004 * H], 8,
                 mat, 'dark_cloth', col=(0.82, 0.80, 0.72), weights={'thigh_' + side: 0.5, 'shin_' + side: 0.5},
                 ref=(1, 0, 0), cap_start=True, cap_end='round')

    ribbon(hb, (0.072 * H, 0.755 * H, 0.040 * H), (-0.060 * H, 0.575 * H, 0.068 * H), 0.012 * H, 0.012 * H, 0.005 * H,
           mat, 'leather', col=(0.82, 0.70, 0.50), weights={'chest': 0.5, 'spine': 0.5}, normal=(0, 0, 1))
    cx = L['shoulderX'] + 0.006 * H
    cy = L['shoulderY'] + 0.004 * H
    w = {'chest': 0.4, 'upperarm_R': 0.6}
    dome = [
        {'y': cy - 0.030 * H, 'cx': cx, 'cz': 0.004 * H, 'rx': 0.032 * H, 'rz': 0.036 * H, 'rz_b': 0.034 * H, 'w': w, 'shade': 0.72},
        {'y': cy, 'cx': cx + 0.004 * H, 'cz': 0.004 * H, 'rx': 0.036 * H, 'rz': 0.040 * H, 'rz_b': 0.036 * H, 'w': w, 'shade': 0.86},
        {'y': cy + 0.016 * H, 'cx': cx + 0.002 * H, 'cz': 0.0, 'rx': 0.032 * H, 'rz': 0.036 * H, 'rz_b': 0.032 * H, 'w': w, 'shade': 0.97},
        {'y': cy + 0.028 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.020 * H, 'rz': 0.024 * H, 'rz_b': 0.024 * H, 'w': w, 'shade': 1.0},
    ]
    loft(hb, dome, 16, 'EnemyTrim', 'trim', col=(1, 1, 1), weights=w, cap_bottom=True, cap_top=True, uv_v=0.8)
    ring(hb, cx, cy - 0.012 * H, 0.004 * H, 0.035 * H, 0.039 * H, 0.007 * H, 'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94),
         weights=w, n=18, segs=8)


def zombie_bones():
    H = 107.0
    L = hu_layout(H, hip=0.50, knee=0.28, ankle=0.055, shoulder=0.74, shoulder_x=0.098,
                  head_base=0.860, head_top=0.985, torso_hip=0.082, torso_waist=0.080, torso_chest=0.104, torso_sh=0.112, torso_depth=0.066)
    return humanoid_bones(L, H, cape=False)


# =====================================================================
#  GOBLIN (h 94) -- wiry green-skinned scavenger with spiked club
# =====================================================================
def build_goblin(hb):
    H = 94.0
    L = hu_layout(H, hip=0.49, knee=0.27, ankle=0.055, hip_x=0.052, knee_x=0.066, ankle_x=0.060, knee_z=0.014,
                  shoulder=0.73, shoulder_x=0.096, elbow_y=0.585, elbow_x=0.110, elbow_z=-0.006,
                  wrist_y=0.452, wrist_x=0.118, wrist_z=0.014,
                  head_base=0.850, head_top=0.985, neck_top=0.795,
                  torso_hip=0.076, torso_waist=0.068, torso_chest=0.098, torso_sh=0.106, torso_depth=0.058)
    mat = 'EnemyBody'
    skin = 'green_skin'
    gc = (0.96, 0.98, 0.90)
    gc2 = (0.86, 0.90, 0.80)

    torso = [
        R(H, 0.44, 0.072, 0.050, 0.046, {'hips': 1.0}, 0.84),
        R(H, 0.48, 0.080, 0.062, 0.052, {'hips': 1.0}, 0.92),
        R(H, 0.54, 0.088, 0.070, 0.056, {'hips': 0.6, 'spine': 0.4}, 0.92),
        R(H, 0.60, 0.084, 0.068, 0.052, {'spine': 1.0}, 0.94),
        R(H, 0.66, 0.086, 0.064, 0.050, {'spine': 0.5, 'chest': 0.5}, 0.96),
        R(H, 0.71, 0.090, 0.062, 0.048, {'chest': 1.0}, 0.99),
        R(H, 0.74, 0.082, 0.054, 0.044, {'chest': 1.0}, 0.97),
        R(H, 0.77, 0.060, 0.040, 0.036, {'chest': 0.7, 'neck': 0.3}, 0.90),
        R(H, 0.795, 0.040, 0.030, 0.028, {'neck': 1.0}, 0.86),
    ]
    loft(hb, torso, 22, mat, skin, col=gc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.5)

    tube(hb, [(0, 0.775 * H, 0.004 * H), (0, 0.805 * H, 0.010 * H), (0, 0.850 * H, 0.014 * H)],
         [0.034 * H, 0.030 * H, 0.029 * H], 14, mat, skin, col=gc2,
         weights=[{'chest': 0.5, 'neck': 0.5}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}], ref=(1, 0, 0), cap_start=False, cap_end=False)

    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 + 0.002 * H, 'cz': 0.018 * H, 'rx': 0.042 * H, 'rz': 0.048 * H, 'rz_b': 0.036 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.030 * H, 'cz': 0.020 * H, 'rx': 0.060 * H, 'rz': 0.062 * H, 'rz_b': 0.046 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.062 * H, 'cz': 0.018 * H, 'rx': 0.072 * H, 'rz': 0.072 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.092 * H, 'cz': 0.010 * H, 'rx': 0.074 * H, 'rz': 0.070 * H, 'rz_b': 0.056 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.020 * H, 'cz': 0.004 * H, 'rx': 0.066 * H, 'rz': 0.060 * H, 'rz_b': 0.054 * H, 'w': {'head': 1.0}, 'shade': 0.99},
        {'y': ht0 - 0.006 * H, 'cz': 0.0, 'rx': 0.044 * H, 'rz': 0.042 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 + 0.004 * H, 'cz': 0.0, 'rx': 0.020 * H, 'rz': 0.020 * H, 'rz_b': 0.020 * H, 'w': {'head': 1.0}, 'shade': 0.92},
    ]
    loft(hb, head_rings, 24, mat, skin, col=gc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    tube(hb, [(-0.050 * H, hb0 + 0.094 * H, 0.052 * H), (-0.022 * H, hb0 + 0.104 * H, 0.060 * H),
              (0, hb0 + 0.102 * H, 0.063 * H), (0.022 * H, hb0 + 0.104 * H, 0.060 * H),
              (0.050 * H, hb0 + 0.094 * H, 0.052 * H)], [0.007 * H, 0.010 * H, 0.010 * H, 0.010 * H, 0.007 * H], 10,
         mat, skin, col=gc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    for sx in (-0.032, 0.032):
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.056 * H), 0.018 * H, 0.019 * H, 0.011 * H, mat, skin, col=(0.32, 0.34, 0.20),
             weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.065 * H), 0.0095 * H, 0.0105 * H, 0.006 * H, mat, 'glow',
             col=(1.0, 0.82, 0.34), weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.068 * H), 0.0048 * H, 0.0052 * H, 0.003 * H, mat, 'glow',
             col=(0.30, 0.16, 0.04), weights={'head': 1.0}, segs=8, rings=3)
        ball(hb, (sx * H - 0.003 * H, hb0 + 0.083 * H, 0.070 * H), 0.0018 * H, 0.0020 * H, 0.0012 * H, mat, 'glow',
             col=(1.0, 1.0, 0.94), weights={'head': 1.0}, segs=8, rings=3)
    for sx in (-0.035, 0.035):
        tube(hb, [(sx * H - 0.016 * H, hb0 + 0.098 * H, 0.054 * H), (sx * H, hb0 + 0.108 * H, 0.060 * H),
                  (sx * H + 0.016 * H, hb0 + 0.096 * H, 0.052 * H)], [0.0045 * H, 0.0055 * H, 0.0035 * H], 8,
             mat, 'dark_cloth', col=(0.42, 0.36, 0.24), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    tube(hb, [(0, hb0 + 0.088 * H, 0.066 * H), (0, hb0 + 0.070 * H, 0.076 * H), (0.004 * H, hb0 + 0.048 * H, 0.090 * H),
              (0, hb0 + 0.038 * H, 0.086 * H)], [(0.006 * H, 0.005 * H), (0.008 * H, 0.007 * H), (0.011 * H, 0.010 * H), (0.008 * H, 0.008 * H)],
         10, mat, skin, col=gc2, weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    ball(hb, (-0.010 * H, hb0 + 0.040 * H, 0.078 * H), 0.007 * H, 0.006 * H, 0.007 * H, mat, skin, col=gc2,
         weights={'head': 1.0}, segs=10, rings=4)
    ball(hb, (0.010 * H, hb0 + 0.040 * H, 0.078 * H), 0.007 * H, 0.006 * H, 0.007 * H, mat, skin, col=gc2,
         weights={'head': 1.0}, segs=10, rings=4)
    for sx in (-0.036, 0.036):
        ball(hb, (sx * H, hb0 + 0.050 * H, 0.050 * H), 0.020 * H, 0.017 * H, 0.014 * H, mat, skin, col=gc,
             weights={'head': 1.0}, segs=12, rings=5)
    grin_pts = [(-0.040 * H, hb0 + 0.056 * H, 0.050 * H), (-0.030 * H, hb0 + 0.040 * H, 0.066 * H),
                (-0.014 * H, hb0 + 0.030 * H, 0.074 * H), (0, hb0 + 0.027 * H, 0.076 * H),
                (0.014 * H, hb0 + 0.030 * H, 0.074 * H), (0.030 * H, hb0 + 0.040 * H, 0.066 * H),
                (0.040 * H, hb0 + 0.056 * H, 0.050 * H)]
    tube(hb, grin_pts, [0.005 * H, 0.0055 * H, 0.006 * H, 0.006 * H, 0.006 * H, 0.0055 * H, 0.005 * H], 10,
         mat, 'dark_cloth', col=(0.28, 0.14, 0.10), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    for ti in range(7):
        tx = (ti - 3) * 0.0105 * H
        ty = hb0 + 0.034 * H - abs(ti - 3) * 0.0026 * H
        tz = 0.074 * H - abs(ti - 3) * 0.0028 * H
        spike(hb, (tx, ty + 0.003 * H, tz - 0.003 * H), (tx, ty - 0.009 * H, tz + 0.002 * H), 0.0040 * H, 0.0018 * H,
              7, mat, 'bone', col=(0.98, 0.96, 0.88), weights={'head': 1.0})
    ball(hb, (0, hb0 - 0.004 * H, 0.046 * H), 0.030 * H, 0.017 * H, 0.022 * H, mat, skin, col=gc2,
         weights={'head': 1.0}, segs=14, rings=5)
    for s in (-1, 1):
        ear_base = (s * 0.062 * H, hb0 + 0.076 * H, 0.004 * H)
        ear_tip = (s * 0.125 * H, hb0 + 0.108 * H, -0.006 * H)
        pts = [ear_base, (s * 0.085 * H, hb0 + 0.090 * H, 0.002 * H), (s * 0.108 * H, hb0 + 0.104 * H, -0.002 * H), ear_tip]
        tube(hb, pts, [0.015 * H, 0.016 * H, 0.012 * H, 0.003 * H], 10, mat, skin, col=gc,
             weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.5)
        tube(hb, [(s * 0.068 * H, hb0 + 0.076 * H, 0.010 * H), (s * 0.092 * H, hb0 + 0.094 * H, 0.004 * H),
                  (s * 0.112 * H, hb0 + 0.104 * H, 0.002 * H)], [0.008 * H, 0.007 * H, 0.002 * H], 8,
             mat, skin, col=(0.60, 0.72, 0.50), weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')
        ball(hb, (s * 0.094 * H, hb0 + 0.062 * H, 0.004 * H), 0.008 * H, 0.008 * H, 0.004 * H, 'EnemyTrim', 'trim',
             col=(0.94, 0.94, 0.94), weights={'head': 1.0}, segs=8, rings=4)

    hu_limbs(hb, L, H, mat, skin, gc2, arm_r=(0.022, 0.019, 0.016), leg_r=(0.029, 0.021, 0.014),
             foot_rx=0.030, foot_rz=0.052, foot_h=0.050, foot_mat=mat, foot_cell=skin, foot_col=gc2,
             hand_col=gc2, finger_len=1.0, segs=14)

    belt_y = 0.50 * H
    ring(hb, 0, belt_y, 0.003 * H, 0.080 * H, 0.054 * H, 0.010 * H, mat, 'leather', col=(0.84, 0.70, 0.48),
         weights={'hips': 0.8, 'spine': 0.2}, n=24, segs=8)
    ball(hb, (0, belt_y + 0.004 * H, 0.060 * H), 0.017 * H, 0.014 * H, 0.007 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
         weights={'hips': 1.0}, segs=12, rings=5)
    for fx, fz, wid, ln in ((-0.030, 0.050, 0.030, 0.060), (0.020, 0.052, 0.032, 0.070), (0.0, -0.050, 0.044, 0.070)):
        rings = [
            R(H, belt_y / H - 0.002, wid * 0.9, 0.005, 0.005, {'hips': 1.0}, 0.84, cx=fx, cz=fz),
            R(H, belt_y / H - ln * 0.45, wid * 0.86, 0.005, 0.005, {'hips': 1.0}, 0.92, cx=fx, cz=fz + (0.004 if fz > 0 else -0.004)),
            R(H, belt_y / H - ln, wid * 0.68, 0.004, 0.004, {'hips': 1.0}, 0.80, cx=fx, cz=fz + (0.006 if fz > 0 else -0.006)),
        ]
        loft(hb, rings, 10, mat, 'leather', col=(0.88, 0.76, 0.56), weights={'hips': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    ribbon(hb, (0.070 * H, 0.735 * H, 0.044 * H), (-0.060 * H, 0.590 * H, 0.060 * H), 0.011 * H, 0.011 * H, 0.004 * H,
           mat, 'leather', col=(0.82, 0.68, 0.46), weights={'chest': 0.5, 'spine': 0.5}, normal=(0, 0, 1))
    ball(hb, (0.008 * H, 0.670 * H, 0.068 * H), 0.014 * H, 0.014 * H, 0.007 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
         weights={'chest': 0.5, 'spine': 0.5}, segs=12, rings=5)
    cx = -(L['shoulderX'] + 0.004 * H)
    cy = L['shoulderY'] + 0.006 * H
    w = {'chest': 0.4, 'upperarm_L': 0.6}
    dome = [
        {'y': cy - 0.030 * H, 'cx': cx, 'cz': 0.004 * H, 'rx': 0.030 * H, 'rz': 0.036 * H, 'rz_b': 0.032 * H, 'w': w, 'shade': 0.70},
        {'y': cy, 'cx': cx, 'cz': 0.004 * H, 'rx': 0.034 * H, 'rz': 0.040 * H, 'rz_b': 0.034 * H, 'w': w, 'shade': 0.84},
        {'y': cy + 0.018 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.028 * H, 'rz': 0.034 * H, 'rz_b': 0.030 * H, 'w': w, 'shade': 0.96},
        {'y': cy + 0.030 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.016 * H, 'rz': 0.020 * H, 'rz_b': 0.020 * H, 'w': w, 'shade': 0.98},
    ]
    loft(hb, dome, 16, 'EnemyTrim', 'trim', col=(1, 1, 1), weights=w, cap_bottom=True, cap_top=True, uv_v=0.8)
    spike(hb, (cx, cy + 0.030 * H, 0.0), (cx - 0.004 * H, cy + 0.060 * H, -0.002 * H), 0.011 * H, 0.002 * H, 8, 'EnemyTrim', 'trim',
          col=(0.96, 0.96, 0.96), weights=w)

    # ---- spiked wooden club in the right hand ----
    hx = L['wristX'] + 0.004 * H
    hy = L['wristY'] - 0.030 * H
    hz = L['wristZ'] + 0.014 * H
    c0 = (hx, hy - 0.050 * H, hz - 0.010 * H)
    c1 = (hx + 0.004 * H, hy + 0.020 * H, hz + 0.012 * H)
    c2 = (hx + 0.010 * H, hy + 0.130 * H, hz + 0.050 * H)
    tube(hb, [c0, (hx + 0.002 * H, hy - 0.020 * H, hz + 0.002 * H), c1, c2],
         [0.012 * H, 0.014 * H, 0.018 * H, 0.026 * H], 12, mat, 'wood', col=(0.86, 0.72, 0.48),
         weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=1.2)
    ball(hb, (hx + 0.012 * H, hy + 0.118 * H, hz + 0.045 * H), 0.030 * H, 0.036 * H, 0.030 * H, mat, 'wood', col=(0.80, 0.66, 0.42),
         weights={'hand_R': 1.0}, segs=14, rings=7)
    for k, (dx, dy, dz) in enumerate(((-1, 0.3, 0.2), (1, 0.5, -0.2), (0.2, 0.9, -1.0), (-0.3, 0.9, 0.8))):
        bx = hx + 0.012 * H + dx * 0.022 * H
        by = hy + 0.118 * H + dy * 0.018 * H
        bz = hz + 0.045 * H + dz * 0.020 * H
        spike(hb, (bx, by, bz), (bx + dx * 0.022 * H, by + dy * 0.016 * H, bz + dz * 0.022 * H), 0.008 * H, 0.0015 * H,
              7, 'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94), weights={'hand_R': 1.0})
    ring(hb, hx + 0.002 * H, hy - 0.010 * H, hz + 0.002 * H, 0.017 * H, 0.017 * H, 0.005 * H, mat, 'leather', col=(0.80, 0.64, 0.42),
         weights={'hand_R': 1.0}, n=14, segs=8)


def goblin_bones():
    H = 94.0
    L = hu_layout(H, hip=0.49, knee=0.27, ankle=0.055, hip_x=0.052, knee_x=0.066, ankle_x=0.060, knee_z=0.014,
                  shoulder=0.73, shoulder_x=0.096, elbow_y=0.585, elbow_x=0.110, elbow_z=-0.006,
                  wrist_y=0.452, wrist_x=0.118, wrist_z=0.014,
                  head_base=0.850, head_top=0.985, neck_top=0.795,
                  torso_hip=0.076, torso_waist=0.068, torso_chest=0.098, torso_sh=0.106, torso_depth=0.058)
    return humanoid_bones(L, H, cape=False)


# =====================================================================
#  RAIDER (h 127) -- hostile scavenger: fur pelt, iron nasal helm, axe, buckler
# =====================================================================
def build_raider(hb):
    H = 127.0
    L = hu_layout(H, hip=0.500, knee=0.280, ankle=0.055, hip_x=0.050, knee_x=0.058, ankle_x=0.056, knee_z=0.008,
                  shoulder=0.760, shoulder_x=0.098, elbow_y=0.610, elbow_x=0.106, elbow_z=-0.006,
                  wrist_y=0.470, wrist_x=0.112, wrist_z=0.016, head_base=0.868, head_top=0.988, neck_top=0.812,
                  torso_hip=0.070, torso_waist=0.074, torso_chest=0.096, torso_sh=0.104, torso_depth=0.058)
    mat = 'EnemyBody'
    skin = 'skin'
    sc = (0.96, 0.92, 0.86)
    sc2 = (0.88, 0.82, 0.74)

    torso = [
        R(H, 0.44, 0.062, 0.046, 0.042, {'hips': 1.0}, 0.84),
        R(H, 0.49, 0.074, 0.054, 0.048, {'hips': 1.0}, 0.92),
        R(H, 0.56, 0.074, 0.058, 0.048, {'hips': 0.5, 'spine': 0.5}, 0.92),
        R(H, 0.62, 0.078, 0.060, 0.050, {'spine': 1.0}, 0.94),
        R(H, 0.68, 0.088, 0.064, 0.052, {'spine': 0.4, 'chest': 0.6}, 0.96),
        R(H, 0.73, 0.100, 0.066, 0.054, {'chest': 1.0}, 0.99),
        R(H, 0.76, 0.098, 0.060, 0.050, {'chest': 1.0}, 0.97),
        R(H, 0.785, 0.066, 0.042, 0.038, {'chest': 0.7, 'neck': 0.3}, 0.90),
        R(H, 0.812, 0.042, 0.032, 0.030, {'neck': 1.0}, 0.86),
    ]
    loft(hb, torso, 24, mat, skin, col=sc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.6)

    # leather cuirass shell over the torso (slightly thicker, from waist to shoulders)
    cuirass = [
        R(H, 0.575, 0.078, 0.061, 0.051, {'hips': 0.5, 'spine': 0.5}, 0.86),
        R(H, 0.63, 0.081, 0.063, 0.052, {'spine': 1.0}, 0.90),
        R(H, 0.685, 0.091, 0.067, 0.055, {'spine': 0.4, 'chest': 0.6}, 0.94),
        R(H, 0.73, 0.103, 0.069, 0.057, {'chest': 1.0}, 0.97),
        R(H, 0.765, 0.100, 0.062, 0.052, {'chest': 1.0}, 0.94),
    ]
    loft(hb, cuirass, 24, mat, 'leather', col=(0.90, 0.78, 0.58), weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.1)
    # leather torso straps (criss-cross) and trim buckle plates
    ribbon(hb, (0.085 * H, 0.762 * H, 0.060 * H), (-0.075 * H, 0.640 * H, 0.050 * H), 0.013 * H, 0.013 * H, 0.005 * H,
           mat, 'leather', col=(0.72, 0.58, 0.40), weights={'chest': 0.5, 'spine': 0.5}, normal=(0, 0, 1))
    ribbon(hb, (-0.085 * H, 0.762 * H, 0.050 * H), (0.075 * H, 0.630 * H, 0.060 * H), 0.013 * H, 0.013 * H, 0.005 * H,
           mat, 'leather', col=(0.72, 0.58, 0.40), weights={'chest': 0.5, 'spine': 0.5}, normal=(0, 0, 1))
    ball(hb, (0, 0.690 * H, 0.074 * H), 0.018 * H, 0.018 * H, 0.008 * H, 'EnemyTrim', 'trim', col=(0.95, 0.95, 0.95),
         weights={'chest': 0.7, 'spine': 0.3}, segs=12, rings=5)

    # belt with buckle and pouch
    ring(hb, 0, 0.525 * H, 0.002 * H, 0.076 * H, 0.057 * H, 0.011 * H, mat, 'leather', col=(0.72, 0.56, 0.38),
         weights={'hips': 0.7, 'spine': 0.3}, n=26, segs=8)
    ball(hb, (0, 0.527 * H, 0.062 * H), 0.022 * H, 0.017 * H, 0.009 * H, 'EnemyTrim', 'trim', col=(0.95, 0.95, 0.95),
         weights={'hips': 0.8, 'spine': 0.2}, segs=12, rings=5)
    ball(hb, (-0.060 * H, 0.500 * H, 0.030 * H), 0.022 * H, 0.028 * H, 0.018 * H, mat, 'leather', col=(0.84, 0.70, 0.50),
         weights={'hips': 1.0}, segs=12, rings=6)

    # fur pelt mantle over shoulders and back (cape bone)
    mantle = [
        R(H, 0.470, 0.050, 0.010, 0.010, {'cape': 1.0}, 0.74, cz=-0.062),
        R(H, 0.560, 0.072, 0.014, 0.014, {'cape': 1.0}, 0.84, cz=-0.068),
        R(H, 0.660, 0.090, 0.018, 0.018, {'cape': 0.6, 'chest': 0.4}, 0.92, cz=-0.060),
        R(H, 0.750, 0.108, 0.022, 0.022, {'cape': 0.4, 'chest': 0.6}, 0.98, cz=-0.048),
        R(H, 0.800, 0.070, 0.018, 0.018, {'chest': 0.8, 'neck': 0.2}, 0.94, cz=-0.036),
    ]
    loft(hb, mantle, 20, mat, 'fur', col=(0.86, 0.80, 0.70), weights=None, cap_bottom=False, cap_top=True, uv_u=1.2, uv_v=1.5)
    # shaggy fur tufts along the mantle hem
    for k, (fx, fz, fl) in enumerate(((-0.055, -0.060, 0.08), (-0.02, -0.070, 0.11), (0.03, -0.068, 0.09), (0.062, -0.055, 0.07))):
        tube(hb, [(fx * H, 0.52 * H, fz * H), (fx * 1.15 * H, (0.52 - fl * 0.5) * H, (fz - 0.006) * H),
                  (fx * 1.3 * H, (0.52 - fl) * H, (fz - 0.010) * H)], [0.018 * H, 0.014 * H, 0.005 * H], 9,
             mat, 'fur', col=(0.80, 0.74, 0.62), weights={'cape': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')

    # shoulder pelt caps (fur) over the shoulders
    for s, side in ((1, 'R'), (-1, 'L')):
        cx = s * (L['shoulderX'] + 0.003 * H)
        cy = L['shoulderY'] + 0.012 * H
        w = {'chest': 0.4, 'upperarm_' + side: 0.6}
        dome = [
            {'y': cy - 0.024 * H, 'cx': cx, 'cz': 0.004 * H, 'rx': 0.034 * H, 'rz': 0.040 * H, 'rz_b': 0.036 * H, 'w': w, 'shade': 0.76},
            {'y': cy, 'cx': cx + s * 0.003 * H, 'cz': 0.004 * H, 'rx': 0.040 * H, 'rz': 0.046 * H, 'rz_b': 0.040 * H, 'w': w, 'shade': 0.88},
            {'y': cy + 0.020 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.036 * H, 'rz': 0.042 * H, 'rz_b': 0.038 * H, 'w': w, 'shade': 0.96},
            {'y': cy + 0.036 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.020 * H, 'rz': 0.026 * H, 'rz_b': 0.026 * H, 'w': w, 'shade': 0.98},
        ]
        loft(hb, dome, 18, mat, 'fur', col=(0.88, 0.82, 0.70), weights=w, cap_bottom=True, cap_top=True, uv_v=0.8)
        # trim-iron stud on the shoulder cap (rank accent)
        ball(hb, (cx + s * 0.004 * H, cy + 0.014 * H, 0.024 * H), 0.010 * H, 0.010 * H, 0.008 * H, 'EnemyTrim', 'trim',
             col=(0.96, 0.96, 0.96), weights=w, segs=10, rings=4)

    # neck
    tube(hb, [(0, 0.790 * H, 0.004 * H), (0, 0.812 * H, 0.010 * H), (0, 0.868 * H, 0.014 * H)],
         [0.036 * H, 0.034 * H, 0.033 * H], 14, mat, skin, col=sc2,
         weights=[{'chest': 0.5, 'neck': 0.5}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}], ref=(1, 0, 0), cap_start=False, cap_end=False)

    # ---- head ----
    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 + 0.002 * H, 'cz': 0.016 * H, 'rx': 0.038 * H, 'rz': 0.050 * H, 'rz_b': 0.036 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.030 * H, 'cz': 0.018 * H, 'rx': 0.052 * H, 'rz': 0.058 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.060 * H, 'cz': 0.014 * H, 'rx': 0.062 * H, 'rz': 0.066 * H, 'rz_b': 0.048 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.090 * H, 'cz': 0.008 * H, 'rx': 0.064 * H, 'rz': 0.068 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.026 * H, 'cz': 0.002 * H, 'rx': 0.058 * H, 'rz': 0.060 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.010 * H, 'cz': 0.0, 'rx': 0.042 * H, 'rz': 0.042 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.94},
        {'y': ht0 + 0.002 * H, 'cz': 0.0, 'rx': 0.020 * H, 'rz': 0.020 * H, 'rz_b': 0.020 * H, 'w': {'head': 1.0}, 'shade': 0.90},
    ]
    loft(hb, head_rings, 22, mat, skin, col=sc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    # brow + eyes
    for sx in (-0.029, 0.029):
        ball(hb, (sx * H, hb0 + 0.084 * H, 0.055 * H), 0.016 * H, 0.017 * H, 0.010 * H, mat, skin, col=(0.30, 0.26, 0.20),
             weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.084 * H, 0.063 * H), 0.008 * H, 0.0088 * H, 0.006 * H, mat, 'glow',
             col=(1.0, 0.80, 0.40), weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.084 * H, 0.066 * H), 0.0036 * H, 0.004 * H, 0.0028 * H, mat, 'glow',
             col=(1.0, 0.96, 0.80), weights={'head': 1.0}, segs=8, rings=3)
    tube(hb, [(-0.042 * H, hb0 + 0.095 * H, 0.050 * H), (-0.018 * H, hb0 + 0.101 * H, 0.058 * H),
              (0, hb0 + 0.099 * H, 0.060 * H), (0.018 * H, hb0 + 0.101 * H, 0.058 * H),
              (0.042 * H, hb0 + 0.095 * H, 0.050 * H)], [0.006 * H, 0.008 * H, 0.008 * H, 0.008 * H, 0.006 * H], 10,
         mat, skin, col=sc2, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # nose
    tube(hb, [(0, hb0 + 0.086 * H, 0.064 * H), (0, hb0 + 0.066 * H, 0.076 * H), (0, hb0 + 0.048 * H, 0.078 * H)],
         [(0.005 * H, 0.004 * H), (0.007 * H, 0.006 * H), (0.008 * H, 0.007 * H)], 10, mat, skin, col=sc2,
         weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    # cheeks + beard
    for sx in (-0.034, 0.034):
        ball(hb, (sx * H, hb0 + 0.048 * H, 0.046 * H), 0.018 * H, 0.016 * H, 0.013 * H, mat, skin, col=sc,
             weights={'head': 1.0}, segs=12, rings=5)
    beard_rings = [
        {'y': hb0 - 0.006 * H, 'cx': 0.0, 'cz': 0.050 * H, 'rx': 0.030 * H, 'rz': 0.030 * H, 'rz_b': 0.018 * H, 'w': {'head': 1.0}, 'shade': 0.80},
        {'y': hb0 + 0.008 * H, 'cx': 0.0, 'cz': 0.048 * H, 'rx': 0.038 * H, 'rz': 0.036 * H, 'rz_b': 0.024 * H, 'w': {'head': 1.0}, 'shade': 0.88},
        {'y': hb0 + 0.028 * H, 'cx': 0.0, 'cz': 0.044 * H, 'rx': 0.040 * H, 'rz': 0.036 * H, 'rz_b': 0.028 * H, 'w': {'head': 1.0}, 'shade': 0.94},
        {'y': hb0 + 0.044 * H, 'cx': 0.0, 'cz': 0.046 * H, 'rx': 0.032 * H, 'rz': 0.028 * H, 'rz_b': 0.024 * H, 'w': {'head': 1.0}, 'shade': 0.90},
    ]
    loft(hb, beard_rings, 14, mat, 'fur', col=(0.62, 0.48, 0.32), weights={'head': 1.0}, cap_bottom=True, cap_top=False, uv_v=0.8)
    # moustache/beard wisps
    for sx in (-0.030, 0.030):
        tube(hb, [(sx * H, hb0 + 0.040 * H, 0.054 * H), (sx * 0.7 * H, hb0 + 0.012 * H, 0.062 * H),
                  (sx * 0.5 * H, hb0 - 0.010 * H, 0.060 * H)], [0.007 * H, 0.006 * H, 0.003 * H], 8,
             mat, 'fur', col=(0.66, 0.50, 0.34), weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')
    # mouth slit
    tube(hb, [(-0.022 * H, hb0 + 0.030 * H, 0.060 * H), (0, hb0 + 0.026 * H, 0.070 * H),
              (0.022 * H, hb0 + 0.030 * H, 0.060 * H)], [0.004 * H, 0.0048 * H, 0.004 * H], 8,
         mat, 'dark_cloth', col=(0.38, 0.26, 0.22), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')

    # ---- iron nasal helm ----
    helm = [
        {'y': hb0 + 0.058 * H, 'cz': 0.010 * H, 'rx': 0.066 * H, 'rz': 0.072 * H, 'rz_b': 0.056 * H, 'w': {'head': 1.0}, 'shade': 0.72},
        {'y': hb0 + 0.078 * H, 'cz': 0.012 * H, 'rx': 0.070 * H, 'rz': 0.078 * H, 'rz_b': 0.060 * H, 'w': {'head': 1.0}, 'shade': 0.86},
        {'y': hb0 + 0.106 * H, 'cz': 0.008 * H, 'rx': 0.072 * H, 'rz': 0.076 * H, 'rz_b': 0.058 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.010 * H, 'cz': 0.002 * H, 'rx': 0.062 * H, 'rz': 0.060 * H, 'rz_b': 0.056 * H, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': ht0 + 0.004 * H, 'cz': 0.0, 'rx': 0.040 * H, 'rz': 0.038 * H, 'rz_b': 0.040 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 + 0.014 * H, 'cz': 0.0, 'rx': 0.016 * H, 'rz': 0.016 * H, 'rz_b': 0.016 * H, 'w': {'head': 1.0}, 'shade': 0.90},
    ]
    loft(hb, helm, 22, mat, 'metal', col=(0.88, 0.90, 0.92), weights={'head': 1.0}, cap_bottom=True, cap_top=True, uv_v=0.8)
    # helm rim band (trim)
    ring(hb, 0, hb0 + 0.060 * H, 0.010 * H, 0.068 * H, 0.074 * H, 0.009 * H, 'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94),
         weights={'head': 1.0}, n=20, segs=8)
    # nasal bar and brow guard
    tube(hb, [(0, hb0 + 0.060 * H, 0.074 * H), (0, hb0 + 0.040 * H, 0.080 * H), (0, hb0 + 0.028 * H, 0.076 * H)],
         [0.007 * H, 0.007 * H, 0.004 * H], 8, mat, 'metal', col=(0.82, 0.84, 0.86), weights={'head': 1.0},
         ref=(1, 0, 0), cap_start=True, cap_end='round')
    # crest ridge
    tube(hb, [(0, ht0 - 0.010 * H, 0.050 * H), (0, ht0 + 0.004 * H, 0.020 * H), (0, ht0 + 0.006 * H, -0.020 * H),
              (0, ht0 - 0.006 * H, -0.048 * H)], [0.006 * H, 0.008 * H, 0.008 * H, 0.005 * H], 8, 'EnemyTrim', 'trim',
         col=(0.96, 0.96, 0.96), weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    # cheek guards (metal plates hanging from helm rim)
    for s in (-1, 1):
        ribbon(hb, (s * 0.064 * H, hb0 + 0.060 * H, 0.026 * H), (s * 0.052 * H, hb0 + 0.006 * H, 0.040 * H),
               0.014 * H, 0.011 * H, 0.004 * H, mat, 'metal', col=(0.84, 0.86, 0.88), weights={'head': 1.0}, normal=(s, 0, 0))
        # small trim rivet
        ball(hb, (s * 0.062 * H, hb0 + 0.048 * H, 0.036 * H), 0.0055 * H, 0.0055 * H, 0.0055 * H, 'EnemyTrim', 'trim',
             col=(0.96, 0.96, 0.96), weights={'head': 1.0}, segs=8, rings=3)

    # ---- arms and legs (skin; leather bracers, boots, trousers) ----
    hu_limbs(hb, L, H, mat, skin, sc2, arm_r=(0.024, 0.020, 0.017), leg_r=(0.030, 0.022, 0.015),
             foot_rx=0.029, foot_rz=0.054, foot_h=0.054, foot_mat=mat, foot_cell='leather', foot_col=(0.70, 0.56, 0.38),
             hand_col=sc2, finger_len=1.0, segs=14)
    # leather bracers on both forearms
    for s, side in ((1, 'R'), (-1, 'L')):
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        mid = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        tube(hb, [el, mid, (wr[0] - s * 0.001 * H, wr[1] + 0.010 * H, wr[2] - 0.002 * H)],
             [(0.028 * H, 0.027 * H), (0.024 * H, 0.023 * H), (0.021 * H, 0.021 * H)], 14,
             mat, 'leather', col=(0.78, 0.64, 0.44), weights=[{'forearm_' + side: 1.0}, {'forearm_' + side: 1.0},
                                                              {'forearm_' + side: 0.8, 'hand_' + side: 0.2}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
    # leather trousers + boots shafts
    for side, s in (('R', 1), ('L', -1)):
        hip = (s * L['hipX'], L['hipY'], 0.0)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        an = (s * L['ankleX'], L['ankleY'], 0.004 * H)
        midt = ((hip[0] + kn[0]) * 0.5, (hip[1] + kn[1]) * 0.5, L['kneeZ'] * 0.4)
        tube(hb, [hip, midt, kn], [(0.034 * H, 0.034 * H), (0.031 * H, 0.031 * H), (0.027 * H, 0.027 * H)], 16,
             mat, 'dark_cloth', col=(0.72, 0.68, 0.60), weights=[{'hips': 0.45, 'thigh_' + side: 0.55}, {'thigh_' + side: 1.0},
                                                                {'thigh_' + side: 0.7, 'shin_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=False, cap_end=False, uv_v=0.9)
        mids = ((kn[0] + an[0]) * 0.5, (kn[1] + an[1]) * 0.5, (kn[2] + an[2]) * 0.5)
        tube(hb, [(kn[0], kn[1] + 0.008 * H, kn[2]), mids, an], [(0.031 * H, 0.031 * H), (0.026 * H, 0.026 * H), (0.028 * H, 0.028 * H)], 14,
             mat, 'leather', col=(0.76, 0.62, 0.42), weights=[{'thigh_' + side: 0.5, 'shin_' + side: 0.5}, {'shin_' + side: 1.0},
                                                              {'shin_' + side: 0.7, 'foot_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        ball(hb, (s * L['ankleX'], L['ankleY'] + 0.030 * H, 0.004 * H), 0.030 * H, 0.012 * H, 0.030 * H, 'EnemyTrim', 'trim',
             col=(0.94, 0.94, 0.94), weights={'shin_' + side: 0.6, 'foot_' + side: 0.4}, segs=12, rings=4)

    # ---- buckler shield on the left forearm ----
    fx = -(L['elbowX'] + L['wristX']) * 0.5 - 0.018 * H
    fy = (L['elbowY'] + L['wristY']) * 0.5 + 0.012 * H
    fz = 0.045 * H
    sw = {'forearm_L': 1.0}
    ball(hb, (fx, fy, fz), 0.072 * H, 0.088 * H, 0.014 * H, mat, 'wood', col=(0.84, 0.68, 0.46), weights=sw, segs=20, rings=6)
    ring(hb, fx, fy, fz + 0.004 * H, 0.072 * H, 0.088 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.92, 0.92, 0.92), weights=sw, n=22, segs=8)
    ball(hb, (fx, fy, fz + 0.016 * H), 0.022 * H, 0.026 * H, 0.012 * H, mat, 'metal', col=(0.80, 0.82, 0.84), weights=sw, segs=14, rings=5)
    spike(hb, (fx, fy, fz + 0.020 * H), (fx, fy, fz + 0.055 * H), 0.012 * H, 0.002 * H, 8, 'EnemyTrim', 'trim',
          col=(0.96, 0.96, 0.96), weights=sw, ref=(1, 0, 0))
    for k in range(4):
        ang = k * TAU / 4 + 0.4
        ball(hb, (fx + math.cos(ang) * 0.048 * H, fy + math.sin(ang) * 0.060 * H, fz + 0.010 * H),
             0.0065 * H, 0.0065 * H, 0.005 * H, 'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94), weights=sw, segs=8, rings=3)

    # ---- war axe in the right hand ----
    hx = L['wristX'] + 0.002 * H
    hy = L['wristY'] - 0.028 * H
    hz = L['wristZ'] + 0.012 * H
    # haft from below the fist up to the head
    tube(hb, [(hx, hy - 0.070 * H, hz - 0.006 * H), (hx + 0.002 * H, hy, hz), (hx + 0.004 * H, hy + 0.090 * H, hz + 0.010 * H),
              (hx + 0.006 * H, hy + 0.180 * H, hz + 0.018 * H)],
         [0.014 * H, 0.015 * H, 0.016 * H, 0.017 * H], 12, mat, 'wood', col=(0.82, 0.66, 0.42),
         weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end=True, uv_v=1.2)
    ring(hb, hx + 0.002 * H, hy + 0.004 * H, hz, 0.018 * H, 0.018 * H, 0.005 * H, mat, 'leather', col=(0.74, 0.58, 0.36),
         weights={'hand_R': 1.0}, n=14, segs=8)
    ring(hb, hx + 0.004 * H, hy + 0.080 * H, hz + 0.008 * H, 0.018 * H, 0.018 * H, 0.005 * H, mat, 'leather', col=(0.74, 0.58, 0.36),
         weights={'hand_R': 1.0}, n=14, segs=8)
    # axe blade (crescent iron plate on the front side of the haft)
    ax_x = hx + 0.045 * H
    ax_y = hy + 0.170 * H
    ax_z = hz + 0.018 * H
    blade_rings = [
        {'y': ax_y - 0.090 * H, 'cx': ax_x - 0.020 * H, 'cz': ax_z, 'rx': 0.024 * H, 'rz': 0.008 * H, 'rz_b': 0.008 * H, 'w': {'hand_R': 1.0}, 'shade': 0.72},
        {'y': ax_y - 0.060 * H, 'cx': ax_x + 0.004 * H, 'cz': ax_z, 'rx': 0.052 * H, 'rz': 0.009 * H, 'rz_b': 0.009 * H, 'w': {'hand_R': 1.0}, 'shade': 0.86},
        {'y': ax_y - 0.010 * H, 'cx': ax_x + 0.012 * H, 'cz': ax_z, 'rx': 0.070 * H, 'rz': 0.010 * H, 'rz_b': 0.010 * H, 'w': {'hand_R': 1.0}, 'shade': 0.96},
        {'y': ax_y + 0.040 * H, 'cx': ax_x + 0.010 * H, 'cz': ax_z, 'rx': 0.060 * H, 'rz': 0.009 * H, 'rz_b': 0.009 * H, 'w': {'hand_R': 1.0}, 'shade': 1.0},
        {'y': ax_y + 0.075 * H, 'cx': ax_x - 0.010 * H, 'cz': ax_z, 'rx': 0.030 * H, 'rz': 0.008 * H, 'rz_b': 0.008 * H, 'w': {'hand_R': 1.0}, 'shade': 0.94},
    ]
    loft(hb, blade_rings, 12, mat, 'metal', col=(0.88, 0.90, 0.94), weights={'hand_R': 1.0}, cap_bottom=True, cap_top=True, uv_v=0.9)
    # bright trim edge strip along the cutting arc (rank accent)
    ribbon(hb, (ax_x + 0.046 * H, ax_y + 0.050 * H, ax_z + 0.006 * H), (ax_x + 0.060 * H, ax_y - 0.020 * H, ax_z + 0.006 * H),
           0.012 * H, 0.014 * H, 0.004 * H, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98), weights={'hand_R': 1.0}, normal=(0, 0, 1))
    # back spike (beak)
    spike(hb, (ax_x - 0.045 * H, ax_y + 0.010 * H, ax_z), (ax_x - 0.085 * H, ax_y + 0.024 * H, ax_z), 0.014 * H, 0.002 * H,
          8, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={'hand_R': 1.0}, ref=(1, 0, 0))
    # pommel cap
    ball(hb, (hx, hy - 0.070 * H, hz - 0.006 * H), 0.020 * H, 0.016 * H, 0.020 * H, mat, 'metal', col=(0.84, 0.86, 0.88),
         weights={'hand_R': 1.0}, segs=12, rings=5)


def raider_bones():
    H = 127.0
    L = hu_layout(H, hip=0.500, knee=0.280, ankle=0.055, hip_x=0.050, knee_x=0.058, ankle_x=0.056, knee_z=0.008,
                  shoulder=0.760, shoulder_x=0.098, elbow_y=0.610, elbow_x=0.106, elbow_z=-0.006,
                  wrist_y=0.470, wrist_x=0.112, wrist_z=0.016, head_base=0.868, head_top=0.988, neck_top=0.812,
                  torso_hip=0.070, torso_waist=0.074, torso_chest=0.096, torso_sh=0.104, torso_depth=0.058)
    return humanoid_bones(L, H, cape=True)


# =====================================================================
#  CULTIST (h 122) -- hooded crimson robed caster with orb staff
# =====================================================================
def build_cultist(hb):
    H = 122.0
    L = hu_layout(H, hip=0.500, knee=0.280, ankle=0.055, shoulder=0.750, shoulder_x=0.092,
                  elbow_y=0.600, elbow_x=0.104, elbow_z=-0.008, wrist_y=0.462, wrist_x=0.112, wrist_z=0.016,
                  head_base=0.862, head_top=0.985, neck_top=0.808)
    mat = 'EnemyBody'
    skin = 'skin'
    pc = (0.96, 0.90, 0.86)
    pc2 = (0.86, 0.80, 0.76)

    # ---- robe body: slim torso hidden under crimson robes ----
    torso = [
        R(H, 0.44, 0.066, 0.050, 0.046, {'hips': 1.0}, 0.84),
        R(H, 0.50, 0.072, 0.054, 0.048, {'hips': 0.6, 'spine': 0.4}, 0.90),
        R(H, 0.58, 0.070, 0.054, 0.048, {'spine': 1.0}, 0.92),
        R(H, 0.66, 0.078, 0.058, 0.050, {'spine': 0.5, 'chest': 0.5}, 0.95),
        R(H, 0.72, 0.090, 0.060, 0.050, {'chest': 1.0}, 0.98),
        R(H, 0.76, 0.086, 0.054, 0.046, {'chest': 1.0}, 0.96),
        R(H, 0.785, 0.062, 0.040, 0.036, {'chest': 0.7, 'neck': 0.3}, 0.90),
        R(H, 0.808, 0.040, 0.030, 0.028, {'neck': 1.0}, 0.86),
    ]
    loft(hb, torso, 22, mat, 'crimson', col=(0.88, 0.84, 0.86), weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.6)

    # robe skirt: long flowing crimson robe from waist to just above the ground
    skirt = [
        R(H, 0.030, 0.074, 0.060, 0.054, {'hips': 1.0}, 0.72, cz=-0.004),
        R(H, 0.120, 0.080, 0.064, 0.056, {'hips': 1.0}, 0.80, cz=-0.002),
        R(H, 0.260, 0.090, 0.070, 0.060, {'hips': 0.8, 'spine': 0.2}, 0.86, cz=0.0),
        R(H, 0.400, 0.094, 0.070, 0.062, {'hips': 0.6, 'spine': 0.4}, 0.90, cz=0.0),
        R(H, 0.500, 0.090, 0.068, 0.060, {'hips': 0.5, 'spine': 0.5}, 0.92, cz=0.0),
        R(H, 0.580, 0.086, 0.064, 0.056, {'spine': 1.0}, 0.94, cz=0.0),
    ]
    loft(hb, skirt, 24, mat, 'crimson', col=(0.86, 0.80, 0.82), weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=2.0)
    # robe hem trim band (gold-tinted trim -> rank tintable) + hem hemstitch
    ring(hb, 0, 0.050 * H, 0.0, 0.076 * H, 0.064 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.96, 0.94, 0.90), weights={'hips': 1.0}, n=26, segs=8)
    ring(hb, 0, 0.100 * H, 0.0, 0.080 * H, 0.068 * H, 0.006 * H, 'EnemyTrim', 'trim', col=(0.90, 0.86, 0.80), weights={'hips': 1.0}, n=26, segs=8)
    # robe front fold & side drape ridges (to give cloth relief)
    for k in range(5):
        ang = -1.2 + k * 0.6
        # pleats run down the front/side of the robe
        px = math.cos(ang) * 0.080 * H
        pz = math.sin(ang) * 0.062 * H
        tube(hb, [(px, 0.060 * H, pz), (px * 0.86, 0.30 * H, pz * 0.86), (px * 0.80, 0.50 * H, pz * 0.80)],
             [0.006 * H, 0.007 * H, 0.008 * H], 8, mat, 'crimson', col=(0.94, 0.90, 0.92),
             weights={'hips': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)

    # rope belt with trim sigil buckle and hanging tassels
    ring(hb, 0, 0.530 * H, 0.0, 0.076 * H, 0.058 * H, 0.009 * H, mat, 'leather', col=(0.86, 0.72, 0.50),
         weights={'hips': 0.6, 'spine': 0.4}, n=24, segs=8)
    ball(hb, (0, 0.532 * H, 0.064 * H), 0.026 * H, 0.020 * H, 0.009 * H, 'EnemyTrim', 'trim', col=(0.96, 0.94, 0.90),
         weights={'hips': 0.6, 'spine': 0.4}, segs=14, rings=5)
    ball(hb, (0, 0.532 * H, 0.068 * H), 0.010 * H, 0.010 * H, 0.005 * H, mat, 'glow', col=(1.0, 0.40, 0.44),
         weights={'hips': 0.6, 'spine': 0.4}, segs=10, rings=4)
    for s in (-1, 1):
        tube(hb, [(s * 0.045 * H, 0.525 * H, 0.054 * H), (s * 0.050 * H, 0.430 * H, 0.060 * H),
                  (s * 0.052 * H, 0.360 * H, 0.060 * H)], [0.006 * H, 0.005 * H, 0.002 * H], 8,
             mat, 'leather', col=(0.84, 0.70, 0.48), weights={'hips': 0.6, 'spine': 0.4}, ref=(1, 0, 0), cap_start=True, cap_end='round')

    # ---- wide drooping sleeves and cuffs on both arms (crimson cloth with trim cuffs) ----
    for s, side in ((1, 'R'), (-1, 'L')):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.0)
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        mid = ((sh[0] + el[0]) * 0.5, (sh[1] + el[1]) * 0.5, 0.0)
        tube(hb, [sh, mid, el], [(0.044 * H, 0.042 * H), (0.041 * H, 0.038 * H), (0.038 * H, 0.036 * H)], 16,
             mat, 'crimson', col=(0.92, 0.86, 0.88), weights=[{'chest': 0.4, 'upperarm_' + side: 0.6}, {'upperarm_' + side: 1.0},
                                                              {'upperarm_' + side: 0.5, 'forearm_' + side: 0.5}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        mid2 = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        tube(hb, [el, mid2, (wr[0] - s * 0.004 * H, wr[1] + 0.018 * H, wr[2] - 0.004 * H)],
             [(0.040 * H, 0.038 * H), (0.044 * H, 0.042 * H), (0.050 * H, 0.048 * H)], 16,
             mat, 'crimson', col=(0.88, 0.82, 0.84), weights=[{'upperarm_' + side: 0.25, 'forearm_' + side: 0.75}, {'forearm_' + side: 1.0},
                                                              {'forearm_' + side: 0.8, 'hand_' + side: 0.2}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        ring(hb, wr[0] - s * 0.004 * H, wr[1] + 0.020 * H, wr[2] - 0.004 * H, 0.048 * H, 0.046 * H, 0.008 * H, 'EnemyTrim', 'trim',
             col=(0.94, 0.90, 0.84), weights={'forearm_' + side: 0.8, 'hand_' + side: 0.2}, n=18, segs=8)
        # hanging sleeve drape
        ribbon(hb, (el[0], el[1] - 0.005 * H, el[2] - 0.008 * H), (el[0] + s * 0.008 * H, el[1] - 0.080 * H, el[2] - 0.014 * H),
               0.030 * H, 0.010 * H, 0.003 * H, mat, 'crimson', col=(0.84, 0.78, 0.80), weights={'upperarm_' + side: 0.4, 'forearm_' + side: 0.6},
               normal=(s, 0, 0))

    # hands (pale skin, thin fingers) weighted to hand bones
    for s, side in ((1, 'R'), (-1, 'L')):
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        pc = (wr[0] + s * 0.004 * H, wr[1] - 0.020 * H, wr[2] + 0.010 * H)
        ball(hb, pc, 0.020 * H, 0.026 * H, 0.019 * H, mat, skin, col=pc2, weights={'hand_' + side: 1.0}, segs=12, rings=6)
        for fi in range(4):
            fx = pc[0] + (fi - 1.5) * 0.008 * H
            fz = pc[2] + 0.010 * H + fi * 0.002 * H
            by = pc[1] - 0.016 * H
            ln = (0.036 - fi * 0.002) * H
            if side == 'R':
                fp = [(fx, by, fz), (fx + 0.001 * H, by - ln * 0.36, fz + 0.011 * H),
                      (fx - 0.002 * H, by - ln * 0.74, fz + 0.022 * H)]
            else:
                fp = [(fx, by, fz), (fx + s * 0.002 * H, by - ln * 0.50, fz + 0.008 * H),
                      (fx + s * 0.003 * H, by - ln * 0.92, fz + 0.018 * H)]
            tube(hb, fp, [0.0055 * H, 0.005 * H, 0.0038 * H], 8, mat, skin, col=pc,
                 weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
        tp = [(pc[0] - s * 0.007 * H, pc[1] - 0.004 * H, pc[2] + 0.014 * H),
              (pc[0] - s * 0.011 * H, pc[1] - 0.018 * H, pc[2] + 0.024 * H),
              (pc[0] - s * 0.013 * H, pc[1] - 0.034 * H, pc[2] + 0.028 * H)]
        tube(hb, tp, [0.006 * H, 0.0052 * H, 0.0042 * H], 8, mat, skin, col=pc,
             weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)

    # neck and head (pale gaunt face inside a crimson hood)
    tube(hb, [(0, 0.790 * H, 0.004 * H), (0, 0.808 * H, 0.010 * H), (0, 0.862 * H, 0.014 * H)],
         [0.034 * H, 0.032 * H, 0.031 * H], 14, mat, skin, col=pc2,
         weights=[{'chest': 0.5, 'neck': 0.5}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}], ref=(1, 0, 0), cap_start=False, cap_end=False)
    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 + 0.004 * H, 'cz': 0.020 * H, 'rx': 0.032 * H, 'rz': 0.044 * H, 'rz_b': 0.030 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.030 * H, 'cz': 0.022 * H, 'rx': 0.046 * H, 'rz': 0.052 * H, 'rz_b': 0.038 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.060 * H, 'cz': 0.018 * H, 'rx': 0.056 * H, 'rz': 0.060 * H, 'rz_b': 0.044 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.090 * H, 'cz': 0.010 * H, 'rx': 0.058 * H, 'rz': 0.062 * H, 'rz_b': 0.048 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.018 * H, 'cz': 0.004 * H, 'rx': 0.052 * H, 'rz': 0.054 * H, 'rz_b': 0.048 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 - 0.004 * H, 'cz': 0.0, 'rx': 0.030 * H, 'rz': 0.030 * H, 'rz_b': 0.030 * H, 'w': {'head': 1.0}, 'shade': 0.90},
    ]
    loft(hb, head_rings, 22, mat, skin, col=pc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    # gaunt cheeks + nose + mouth
    for sx in (-0.030, 0.030):
        ball(hb, (sx * H, hb0 + 0.050 * H, 0.048 * H), 0.015 * H, 0.020 * H, 0.012 * H, mat, skin, col=pc,
             weights={'head': 1.0}, segs=12, rings=5)
    tube(hb, [(0, hb0 + 0.090 * H, 0.062 * H), (0, hb0 + 0.070 * H, 0.070 * H), (0, hb0 + 0.056 * H, 0.070 * H)],
         [(0.005 * H, 0.004 * H), (0.006 * H, 0.005 * H), (0.007 * H, 0.006 * H)], 10, mat, skin, col=pc2,
         weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    tube(hb, [(-0.018 * H, hb0 + 0.038 * H, 0.056 * H), (0, hb0 + 0.032 * H, 0.064 * H),
              (0.018 * H, hb0 + 0.038 * H, 0.056 * H)], [0.0035 * H, 0.0045 * H, 0.0035 * H], 8,
         mat, 'dark_cloth', col=(0.42, 0.26, 0.30), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    ball(hb, (0, hb0 - 0.002 * H, 0.044 * H), 0.020 * H, 0.012 * H, 0.016 * H, mat, skin, col=pc2,
         weights={'head': 1.0}, segs=12, rings=4)
    # eyes: dark sockets with smouldering crimson glow
    for sx in (-0.028, 0.028):
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.054 * H), 0.016 * H, 0.017 * H, 0.010 * H, mat, skin, col=(0.24, 0.16, 0.18),
             weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.062 * H), 0.0078 * H, 0.0086 * H, 0.0055 * H, mat, 'glow',
             col=(1.0, 0.36, 0.42), weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.0645 * H), 0.0034 * H, 0.0038 * H, 0.0024 * H, mat, 'glow',
             col=(1.0, 0.94, 0.90), weights={'head': 1.0}, segs=8, rings=3)

    # ---- crimson hood wrapped around the head ----
    hood = [
        {'y': hb0 - 0.004 * H, 'cz': -0.006 * H, 'rx': 0.064 * H, 'rz': 0.052 * H, 'rz_b': 0.060 * H, 'w': {'head': 0.5, 'neck': 0.5}, 'shade': 0.78},
        {'y': hb0 + 0.030 * H, 'cz': -0.010 * H, 'rx': 0.074 * H, 'rz': 0.060 * H, 'rz_b': 0.076 * H, 'w': {'head': 1.0}, 'shade': 0.88},
        {'y': hb0 + 0.066 * H, 'cz': -0.006 * H, 'rx': 0.080 * H, 'rz': 0.066 * H, 'rz_b': 0.080 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.100 * H, 'cz': 0.004 * H, 'rx': 0.082 * H, 'rz': 0.074 * H, 'rz_b': 0.076 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.006 * H, 'cz': 0.006 * H, 'rx': 0.070 * H, 'rz': 0.070 * H, 'rz_b': 0.066 * H, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': ht0 + 0.022 * H, 'cz': 0.002 * H, 'rx': 0.046 * H, 'rz': 0.048 * H, 'rz_b': 0.046 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 + 0.050 * H, 'cz': -0.006 * H, 'rx': 0.016 * H, 'rz': 0.016 * H, 'rz_b': 0.020 * H, 'w': {'head': 1.0}, 'shade': 0.86},
    ]
    # hood is open at the front (partial loft around the back/sides) so the face shows
    loft(hb, hood, 24, mat, 'crimson', col=(0.84, 0.80, 0.84), weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=1.2, deform=None)
    # hood brim arching over the forehead
    tube(hb, [(-0.070 * H, hb0 + 0.060 * H, 0.030 * H), (-0.045 * H, hb0 + 0.102 * H, 0.062 * H),
              (0, hb0 + 0.120 * H, 0.070 * H), (0.045 * H, hb0 + 0.102 * H, 0.062 * H),
              (0.070 * H, hb0 + 0.060 * H, 0.030 * H)], [0.012 * H, 0.014 * H, 0.014 * H, 0.014 * H, 0.012 * H], 12,
         mat, 'crimson', col=(0.94, 0.88, 0.90), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    ring(hb, 0, hb0 + 0.040 * H, -0.004 * H, 0.078 * H, 0.070 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.96, 0.92, 0.86),
         weights={'head': 0.7, 'neck': 0.3}, n=22, segs=8)

    # ---- hooded mantle / shoulder cape (cape bone) hanging down the back ----
    cape_rings = [
        R(H, 0.250, 0.060, 0.008, 0.008, {'cape': 1.0}, 0.72, cz=-0.062),
        R(H, 0.380, 0.072, 0.010, 0.010, {'cape': 1.0}, 0.82, cz=-0.070),
        R(H, 0.520, 0.082, 0.012, 0.012, {'cape': 0.7, 'chest': 0.3}, 0.90, cz=-0.064),
        R(H, 0.660, 0.094, 0.014, 0.014, {'cape': 0.3, 'chest': 0.7}, 0.96, cz=-0.056),
        R(H, 0.780, 0.088, 0.016, 0.016, {'chest': 1.0}, 0.98, cz=-0.044),
    ]
    loft(hb, cape_rings, 18, mat, 'crimson', col=(0.80, 0.76, 0.80), weights=None, cap_bottom=False, cap_top=True, uv_v=1.4)
    # ragged hem tails of the cape
    for tx, tl in ((-0.045, 0.10), (0.0, 0.07), (0.048, 0.12)):
        tube(hb, [(tx * H, 0.35 * H, -0.070 * H), (tx * 1.2 * H, (0.35 - tl * 0.5) * H, -0.074 * H),
                  (tx * 1.5 * H, (0.35 - tl) * H, -0.076 * H)], [0.018 * H, 0.014 * H, 0.006 * H], 8,
             mat, 'crimson', col=(0.76, 0.72, 0.76), weights={'cape': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')

    # ---- rune staff with crimson orb (right hand) ----
    sx0 = 0.146 * H
    sz0 = 0.036 * H
    tube(hb, [(sx0, 0.10 * H, sz0 + 0.002 * H), (sx0 - 0.002 * H, 0.46 * H, sz0), (sx0 + 0.002 * H, 0.78 * H, sz0),
              (sx0 + 0.004 * H, 0.98 * H, sz0)], [0.014 * H, 0.015 * H, 0.014 * H, 0.016 * H], 12,
         mat, 'wood', col=(0.66, 0.50, 0.42), weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end=True, uv_v=1.2)
    # trim bands on the staff (rank tint)
    for gy in (0.30, 0.50, 0.70, 0.86):
        ring(hb, sx0, gy * H, sz0, 0.018 * H, 0.018 * H, 0.005 * H, 'EnemyTrim', 'trim', col=(0.96, 0.92, 0.86),
             weights={'hand_R': 1.0}, n=14, segs=8)
    ring(hb, sx0, 0.46 * H, sz0, 0.019 * H, 0.019 * H, 0.007 * H, mat, 'leather', col=(0.72, 0.56, 0.42),
         weights={'hand_R': 1.0}, n=14, segs=8)
    # three curved talons/prongs cradling the orb
    for ang in (-0.7, 0.7, 2.5, 3.8):
        bx = sx0 + math.cos(ang) * 0.014 * H
        bz = sz0 + math.sin(ang) * 0.014 * H
        tube(hb, [(bx, 0.96 * H, bz), (bx + math.cos(ang) * 0.018 * H, 1.00 * H, bz + math.sin(ang) * 0.018 * H),
                  (bx + math.cos(ang) * 0.026 * H, 1.04 * H, bz + math.sin(ang) * 0.026 * H)],
             [0.007 * H, 0.006 * H, 0.0025 * H], 8, mat, 'wood', col=(0.58, 0.44, 0.36), weights={'hand_R': 1.0},
             ref=(1, 0, 0), cap_start=True, cap_end='round')
    # crimson orb (faceted glow sphere)
    ball(hb, (sx0, 1.025 * H, sz0), 0.024 * H, 0.026 * H, 0.024 * H, mat, 'glow', col=(0.92, 0.22, 0.30),
         weights={'hand_R': 1.0}, segs=16, rings=8)
    ball(hb, (sx0 - 0.007 * H, 1.036 * H, sz0 + 0.012 * H), 0.008 * H, 0.008 * H, 0.008 * H, mat, 'glow',
         col=(1.0, 0.72, 0.70), weights={'hand_R': 1.0}, segs=10, rings=4)
    # dangling ribbon charm under the orb
    ribbon(hb, (sx0 - 0.012 * H, 0.975 * H, sz0 + 0.010 * H), (sx0 - 0.030 * H, 0.920 * H, sz0 + 0.020 * H),
           0.006 * H, 0.003 * H, 0.002 * H, mat, 'crimson', col=(0.94, 0.82, 0.86), weights={'hand_R': 1.0})


def cultist_bones():
    H = 122.0
    L = hu_layout(H, hip=0.500, knee=0.280, ankle=0.055, shoulder=0.750, shoulder_x=0.092,
                  elbow_y=0.600, elbow_x=0.104, elbow_z=-0.008, wrist_y=0.462, wrist_x=0.112, wrist_z=0.016,
                  head_base=0.862, head_top=0.985, neck_top=0.808)
    bones = [b for b in humanoid_bones(L, H, cape=True) if not b[0].startswith(('thigh_', 'shin_', 'foot_'))]
    return bones


# =====================================================================
#  GOLEM (h 167) -- hulking stone-and-iron construct with mossy shoulders
# =====================================================================
def build_golem(hb):
    H = 167.0
    L = hu_layout(H, hip=0.46, knee=0.26, ankle=0.055, hip_x=0.066, knee_x=0.076, ankle_x=0.070, knee_z=0.018,
                  shoulder=0.77, shoulder_x=0.118, elbow_y=0.600, elbow_x=0.132, elbow_z=-0.012,
                  wrist_y=0.450, wrist_x=0.138, wrist_z=0.020, head_base=0.840, head_top=0.970, neck_top=0.800,
                  torso_hip=0.100, torso_waist=0.094, torso_chest=0.120, torso_sh=0.130, torso_depth=0.080)
    mat = 'EnemyBody'
    stone = 'stone'
    sc = (0.94, 0.94, 0.92)
    sc2 = (0.84, 0.84, 0.80)

    torso = [
        R(H, 0.36, 0.086, 0.064, 0.056, {'hips': 1.0}, 0.82),
        R(H, 0.42, 0.096, 0.072, 0.062, {'hips': 1.0}, 0.90),
        R(H, 0.49, 0.094, 0.072, 0.060, {'hips': 0.6, 'spine': 0.4}, 0.90),
        R(H, 0.56, 0.096, 0.074, 0.062, {'spine': 1.0}, 0.92),
        R(H, 0.62, 0.104, 0.078, 0.064, {'spine': 0.5, 'chest': 0.5}, 0.94),
        R(H, 0.68, 0.118, 0.082, 0.066, {'chest': 1.0}, 0.97),
        R(H, 0.73, 0.124, 0.082, 0.068, {'chest': 1.0}, 0.99),
        R(H, 0.77, 0.120, 0.074, 0.064, {'chest': 1.0}, 0.96),
        R(H, 0.80, 0.080, 0.050, 0.046, {'chest': 0.6, 'neck': 0.4}, 0.90),
        R(H, 0.83, 0.064, 0.042, 0.040, {'neck': 1.0}, 0.86),
    ]
    loft(hb, torso, 26, mat, stone, col=sc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.2, uv_v=1.8)

    # chest stone plates (boulder-like slabs) + iron trim band harness
    for s in (-1, 1):
        ball(hb, (s * 0.070 * H, 0.705 * H, 0.058 * H), 0.050 * H, 0.054 * H, 0.030 * H, mat, stone, col=sc2,
             weights={'chest': 1.0}, segs=16, rings=6)
    ball(hb, (0, 0.640 * H, 0.066 * H), 0.062 * H, 0.056 * H, 0.030 * H, mat, stone, col=sc,
         weights={'chest': 0.6, 'spine': 0.4}, segs=16, rings=6)
    # trim iron chest band with rune boss
    ribbon(hb, (-0.108 * H, 0.760 * H, 0.062 * H), (0.108 * H, 0.760 * H, 0.062 * H), 0.016 * H, 0.016 * H, 0.006 * H,
           'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={'chest': 1.0}, normal=(0, 0, 1))
    ball(hb, (0, 0.700 * H, 0.086 * H), 0.030 * H, 0.030 * H, 0.012 * H, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98),
         weights={'chest': 1.0}, segs=14, rings=5)
    ball(hb, (0, 0.700 * H, 0.096 * H), 0.012 * H, 0.012 * H, 0.006 * H, mat, 'glow', col=(1.0, 0.78, 0.36),
         weights={'chest': 1.0}, segs=10, rings=4)
    # waist iron band
    ring(hb, 0, 0.500 * H, 0.0, 0.098 * H, 0.074 * H, 0.012 * H, 'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94),
         weights={'hips': 0.6, 'spine': 0.4}, n=24, segs=8)

    # moss cushions on the back and shoulders (leaf cell, moss green tint)
    for k, (mx, my, mz, mr) in enumerate(((-0.070, 0.755, -0.050, 0.040), (0.060, 0.720, -0.052, 0.034), (0.0, 0.680, -0.060, 0.046))):
        ball(hb, (mx * H, my * H, mz * H), mr * H, mr * H * 0.7, mr * H * 0.55, mat, 'leaf', col=(0.62, 0.80, 0.44),
             weights={'chest': 0.7, 'spine': 0.3}, segs=14, rings=5)

    # neck: short thick column
    tube(hb, [(0, 0.805 * H, 0.004 * H), (0, 0.840 * H, 0.012 * H)], [0.052 * H, 0.048 * H], 16, mat, stone, col=sc2,
         weights={'neck': 1.0}, ref=(1, 0, 0), cap_start=False, cap_end=False)

    # ---- head: carved stone block with heavy brow, glowing eyes, iron jaw plate ----
    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 - 0.020 * H, 'cz': 0.014 * H, 'rx': 0.050 * H, 'rz': 0.052 * H, 'rz_b': 0.040 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.010 * H, 'cz': 0.018 * H, 'rx': 0.064 * H, 'rz': 0.066 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.050 * H, 'cz': 0.014 * H, 'rx': 0.070 * H, 'rz': 0.072 * H, 'rz_b': 0.056 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.090 * H, 'cz': 0.008 * H, 'rx': 0.066 * H, 'rz': 0.066 * H, 'rz_b': 0.058 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.010 * H, 'cz': 0.004 * H, 'rx': 0.050 * H, 'rz': 0.050 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 + 0.002 * H, 'cz': 0.002 * H, 'rx': 0.026 * H, 'rz': 0.026 * H, 'rz_b': 0.028 * H, 'w': {'head': 1.0}, 'shade': 0.92},
    ]
    loft(hb, head_rings, 22, mat, stone, col=sc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    # heavy brow slab
    ribbon(hb, (-0.062 * H, hb0 + 0.092 * H, 0.060 * H), (0.062 * H, hb0 + 0.092 * H, 0.060 * H), 0.024 * H, 0.024 * H, 0.008 * H,
           mat, stone, col=sc2, weights={'head': 1.0}, normal=(0, 0, 1))
    # deep-set eye sockets with bright amber eyes
    for sx in (-0.032, 0.032):
        ball(hb, (sx * H, hb0 + 0.070 * H, 0.054 * H), 0.019 * H, 0.020 * H, 0.010 * H, mat, 'dark_cloth', col=(0.24, 0.24, 0.22),
             weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.070 * H, 0.062 * H), 0.010 * H, 0.0105 * H, 0.006 * H, mat, 'glow', col=(1.0, 0.72, 0.28),
             weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.070 * H, 0.065 * H), 0.0045 * H, 0.0048 * H, 0.0028 * H, mat, 'glow', col=(1.0, 0.96, 0.82),
             weights={'head': 1.0}, segs=8, rings=3)
    # iron jaw plate (trim) with rune notches
    jaw_plate = [
        {'y': hb0 - 0.022 * H, 'cz': 0.050 * H, 'rx': 0.044 * H, 'rz': 0.040 * H, 'rz_b': 0.030 * H, 'w': {'head': 1.0}, 'shade': 0.72},
        {'y': hb0 - 0.004 * H, 'cz': 0.052 * H, 'rx': 0.050 * H, 'rz': 0.044 * H, 'rz_b': 0.034 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.016 * H, 'cz': 0.048 * H, 'rx': 0.048 * H, 'rz': 0.042 * H, 'rz_b': 0.036 * H, 'w': {'head': 1.0}, 'shade': 0.92},
        {'y': hb0 + 0.030 * H, 'cz': 0.044 * H, 'rx': 0.040 * H, 'rz': 0.036 * H, 'rz_b': 0.032 * H, 'w': {'head': 1.0}, 'shade': 0.86},
    ]
    loft(hb, jaw_plate, 16, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={'head': 1.0}, cap_bottom=True, cap_top=True, uv_v=0.8)
    # mouth grate slits on the jaw plate (dark)
    for k in range(3):
        ball(hb, ((k - 1) * 0.017 * H, hb0 - 0.004 * H, 0.080 * H), 0.006 * H, 0.011 * H, 0.004 * H, mat, 'dark_cloth',
             col=(0.20, 0.18, 0.16), weights={'head': 1.0}, segs=10, rings=4)
    # forehead rune glyph (glow)
    ball(hb, (0, hb0 + 0.100 * H, 0.070 * H), 0.010 * H, 0.010 * H, 0.004 * H, mat, 'glow', col=(1.0, 0.80, 0.40),
         weights={'head': 1.0}, segs=10, rings=4)
    # cracks/rivets on the brow
    for s in (-1, 1):
        ball(hb, (s * 0.052 * H, hb0 + 0.092 * H, 0.068 * H), 0.006 * H, 0.006 * H, 0.005 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
             weights={'head': 1.0}, segs=8, rings=3)

    # ---- limbs: heavy stone arms and legs ----
    hu_limbs(hb, L, H, mat, stone, sc2, arm_r=(0.036, 0.030, 0.024), leg_r=(0.042, 0.032, 0.026),
             foot_rx=0.040, foot_rz=0.062, foot_h=0.060, foot_mat=mat, foot_cell=stone, foot_col=sc2,
             hand_col=sc2, finger_len=0.9, hand_scale=1.25, segs=16)
    # trim iron bands on forearms and shins (rank accent)
    for s, side in ((1, 'R'), (-1, 'L')):
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        mid2 = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        ring(hb, mid2[0], mid2[1], mid2[2], 0.031 * H, 0.031 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
             weights={'forearm_' + side: 0.8, 'upperarm_' + side: 0.2}, n=16, segs=8)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        an = (s * L['ankleX'], L['ankleY'], 0.004 * H)
        mid3 = ((kn[0] + an[0]) * 0.5, (kn[1] + an[1]) * 0.5, (kn[2] + an[2]) * 0.5)
        ring(hb, mid3[0], mid3[1], mid3[2], 0.032 * H, 0.030 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94),
             weights={'shin_' + side: 1.0}, n=16, segs=8)

    # ---- huge stone fists over the hands (extra knuckle boulders + trim knuckle studs) ----
    for s, side in ((1, 'R'), (-1, 'L')):
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        fc = (wr[0] + s * 0.006 * H, wr[1] - 0.048 * H, wr[2] + 0.022 * H)
        ball(hb, fc, 0.036 * H, 0.044 * H, 0.034 * H, mat, stone, col=sc, weights={'hand_' + side: 1.0}, segs=16, rings=7)
        for k in range(4):
            kx = fc[0] + (k - 1.5) * 0.015 * H
            ball(hb, (kx, fc[1] + 0.004 * H, fc[2] + 0.026 * H), 0.011 * H, 0.014 * H, 0.010 * H, mat, stone, col=sc2,
                 weights={'hand_' + side: 1.0}, segs=10, rings=4)
            ball(hb, (kx, fc[1] + 0.006 * H, fc[2] + 0.032 * H), 0.005 * H, 0.005 * H, 0.004 * H, 'EnemyTrim', 'trim',
                 col=(0.96, 0.96, 0.96), weights={'hand_' + side: 1.0}, segs=8, rings=3)

    # ---- massive shoulder boulders with trim rims and mossy caps ----
    for s, side in ((1, 'R'), (-1, 'L')):
        cx = s * (L['shoulderX'] + 0.004 * H)
        cy = L['shoulderY'] + 0.004 * H
        w = {'chest': 0.4, 'upperarm_' + side: 0.6}
        ball(hb, (cx, cy, 0.004 * H), 0.054 * H, 0.050 * H, 0.052 * H, mat, stone, col=sc, weights=w, segs=18, rings=7)
        # trim iron rim around the shoulder ball
        ring(hb, cx, cy + 0.004 * H, 0.004 * H, 0.054 * H, 0.052 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
             weights=w, n=20, segs=8)
        # moss cap
        ball(hb, (cx - s * 0.010 * H, cy + 0.036 * H, 0.002 * H), 0.038 * H, 0.020 * H, 0.036 * H, mat, 'leaf',
             col=(0.64, 0.82, 0.46), weights=w, segs=14, rings=5)
        # spike stud on the shoulder rim
        spike(hb, (cx + s * 0.040 * H, cy + 0.020 * H, 0.002 * H), (cx + s * 0.074 * H, cy + 0.040 * H, 0.0),
              0.014 * H, 0.002 * H, 8, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights=w, ref=(1, 0, 0))


def golem_bones():
    H = 167.0
    L = hu_layout(H, hip=0.46, knee=0.26, ankle=0.055, hip_x=0.066, knee_x=0.076, ankle_x=0.070, knee_z=0.018,
                  shoulder=0.77, shoulder_x=0.118, elbow_y=0.600, elbow_x=0.132, elbow_z=-0.012,
                  wrist_y=0.450, wrist_x=0.138, wrist_z=0.020, head_base=0.840, head_top=0.970, neck_top=0.800,
                  torso_hip=0.100, torso_waist=0.094, torso_chest=0.120, torso_sh=0.130, torso_depth=0.080)
    return humanoid_bones(L, H, cape=False)


# =====================================================================
#  GOBLIN WARLORD (h 198) -- massive boss goblin in iron armour with a war cleaver
# =====================================================================
def build_goblin_warlord(hb):
    H = 198.0
    L = hu_layout(H, hip=0.470, knee=0.270, ankle=0.055, hip_x=0.060, knee_x=0.072, ankle_x=0.064, knee_z=0.018,
                  shoulder=0.750, shoulder_x=0.115, elbow_y=0.600, elbow_x=0.130, elbow_z=-0.008,
                  wrist_y=0.455, wrist_x=0.136, wrist_z=0.020, head_base=0.840, head_top=0.975, neck_top=0.800,
                  torso_hip=0.086, torso_waist=0.080, torso_chest=0.116, torso_sh=0.124, torso_depth=0.070)
    mat = 'EnemyBody'
    skin = 'green_skin'
    gc = (0.96, 0.98, 0.90)
    gc2 = (0.86, 0.90, 0.80)

    torso = [
        R(H, 0.36, 0.086, 0.070, 0.060, {'hips': 1.0}, 0.82),
        R(H, 0.42, 0.098, 0.084, 0.068, {'hips': 1.0}, 0.90),
        R(H, 0.48, 0.106, 0.096, 0.072, {'hips': 0.6, 'spine': 0.4}, 0.92),
        R(H, 0.55, 0.108, 0.100, 0.074, {'spine': 1.0}, 0.94),
        R(H, 0.62, 0.108, 0.092, 0.072, {'spine': 0.5, 'chest': 0.5}, 0.95),
        R(H, 0.68, 0.112, 0.084, 0.070, {'chest': 1.0}, 0.98),
        R(H, 0.72, 0.110, 0.076, 0.066, {'chest': 1.0}, 0.97),
        R(H, 0.75, 0.098, 0.062, 0.054, {'chest': 1.0}, 0.94),
        R(H, 0.78, 0.070, 0.046, 0.042, {'chest': 0.6, 'neck': 0.4}, 0.90),
        R(H, 0.80, 0.054, 0.040, 0.038, {'neck': 1.0}, 0.86),
    ]
    loft(hb, torso, 26, mat, skin, col=gc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.2, uv_v=1.8)

    # iron cuirass plate over the chest (trim -> rank tinted, boss reads richly)
    cuirass = [
        R(H, 0.560, 0.110, 0.101, 0.075, {'spine': 1.0}, 0.80, cz=0.004),
        R(H, 0.630, 0.110, 0.093, 0.073, {'spine': 0.5, 'chest': 0.5}, 0.88, cz=0.004),
        R(H, 0.690, 0.114, 0.085, 0.071, {'chest': 1.0}, 0.95, cz=0.004),
        R(H, 0.725, 0.112, 0.077, 0.067, {'chest': 1.0}, 0.94, cz=0.004),
    ]
    loft(hb, cuirass, 26, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.0)
    # breastplate rune boss + trim rims
    ball(hb, (0, 0.665 * H, 0.094 * H), 0.036 * H, 0.036 * H, 0.014 * H, mat, 'metal', col=(0.72, 0.72, 0.70),
         weights={'chest': 0.7, 'spine': 0.3}, segs=16, rings=5)
    ball(hb, (0, 0.665 * H, 0.104 * H), 0.016 * H, 0.016 * H, 0.008 * H, mat, 'glow', col=(1.0, 0.86, 0.44),
         weights={'chest': 0.7, 'spine': 0.3}, segs=10, rings=4)
    ribbon(hb, (-0.104 * H, 0.572 * H, 0.082 * H), (0.104 * H, 0.572 * H, 0.082 * H), 0.018 * H, 0.018 * H, 0.006 * H,
           mat, 'metal', col=(0.70, 0.70, 0.68), weights={'spine': 1.0}, normal=(0, 0, 1))
    ribbon(hb, (-0.100 * H, 0.722 * H, 0.076 * H), (0.100 * H, 0.722 * H, 0.076 * H), 0.018 * H, 0.018 * H, 0.006 * H,
           mat, 'metal', col=(0.70, 0.70, 0.68), weights={'chest': 1.0}, normal=(0, 0, 1))

    # belt with skull-like trim buckle and hanging iron tassets
    ring(hb, 0, 0.500 * H, 0.0, 0.108 * H, 0.094 * H, 0.014 * H, mat, 'leather', col=(0.80, 0.68, 0.46),
         weights={'hips': 0.6, 'spine': 0.4}, n=26, segs=8)
    ball(hb, (0, 0.504 * H, 0.096 * H), 0.042 * H, 0.036 * H, 0.014 * H, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98),
         weights={'hips': 0.6, 'spine': 0.4}, segs=16, rings=5)
    for s in (-1, 1):
        ball(hb, (s * 0.016 * H, 0.512 * H, 0.106 * H), 0.007 * H, 0.008 * H, 0.004 * H, mat, 'dark_cloth', col=(0.18, 0.14, 0.12),
             weights={'hips': 0.6, 'spine': 0.4}, segs=8, rings=3)
        ribbon(hb, (s * 0.052 * H, 0.490 * H, 0.088 * H), (s * 0.056 * H, 0.360 * H, 0.082 * H), 0.030 * H, 0.022 * H, 0.005 * H,
               'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94), weights={'hips': 1.0}, normal=(s, 0, 1))

    # tattered crimson cape hanging down the back (cape bone)
    cape_rings = [
        R(H, 0.150, 0.080, 0.010, 0.010, {'cape': 1.0}, 0.70, cz=-0.075),
        R(H, 0.300, 0.100, 0.014, 0.014, {'cape': 1.0}, 0.80, cz=-0.086),
        R(H, 0.460, 0.118, 0.018, 0.018, {'cape': 0.8, 'chest': 0.2}, 0.86, cz=-0.080),
        R(H, 0.620, 0.132, 0.020, 0.020, {'cape': 0.5, 'chest': 0.5}, 0.92, cz=-0.072),
        R(H, 0.740, 0.136, 0.022, 0.022, {'cape': 0.4, 'chest': 0.6}, 0.96, cz=-0.060),
        R(H, 0.795, 0.080, 0.018, 0.018, {'chest': 0.8, 'neck': 0.2}, 0.92, cz=-0.046),
    ]
    loft(hb, cape_rings, 20, mat, 'crimson', col=(0.80, 0.70, 0.74), weights=None, cap_bottom=False, cap_top=True, uv_v=1.6)
    # torn cape tails
    for tx, tl in ((-0.060, 0.12), (-0.020, 0.09), (0.030, 0.14), (0.065, 0.10)):
        tube(hb, [(tx * H, 0.18 * H, -0.078 * H), (tx * 1.15 * H, (0.18 - tl * 0.5) * H, -0.084 * H),
                  (tx * 1.3 * H, (0.18 - tl) * H, -0.086 * H)], [0.022 * H, 0.016 * H, 0.007 * H], 9,
             mat, 'crimson', col=(0.74, 0.64, 0.68), weights={'cape': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')

    # neck
    tube(hb, [(0, 0.775 * H, 0.004 * H), (0, 0.800 * H, 0.010 * H), (0, 0.840 * H, 0.014 * H)],
         [0.048 * H, 0.044 * H, 0.042 * H], 16, mat, skin, col=gc2,
         weights=[{'chest': 0.5, 'neck': 0.5}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}], ref=(1, 0, 0), cap_start=False, cap_end=False)

    # ---- head: big brutal goblin skull, hooked nose, tusked jaw, iron crown-helm ----
    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 + 0.002 * H, 'cz': 0.018 * H, 'rx': 0.048 * H, 'rz': 0.054 * H, 'rz_b': 0.040 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.032 * H, 'cz': 0.020 * H, 'rx': 0.066 * H, 'rz': 0.068 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.064 * H, 'cz': 0.018 * H, 'rx': 0.080 * H, 'rz': 0.080 * H, 'rz_b': 0.058 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.092 * H, 'cz': 0.010 * H, 'rx': 0.082 * H, 'rz': 0.078 * H, 'rz_b': 0.062 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.018 * H, 'cz': 0.004 * H, 'rx': 0.072 * H, 'rz': 0.066 * H, 'rz_b': 0.060 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.004 * H, 'cz': 0.0, 'rx': 0.050 * H, 'rz': 0.048 * H, 'rz_b': 0.048 * H, 'w': {'head': 1.0}, 'shade': 0.94},
        {'y': ht0 + 0.004 * H, 'cz': 0.0, 'rx': 0.024 * H, 'rz': 0.024 * H, 'rz_b': 0.024 * H, 'w': {'head': 1.0}, 'shade': 0.88},
    ]
    loft(hb, head_rings, 26, mat, skin, col=gc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.9)
    # brow ridge
    tube(hb, [(-0.055 * H, hb0 + 0.095 * H, 0.056 * H), (-0.024 * H, hb0 + 0.105 * H, 0.066 * H),
              (0, hb0 + 0.103 * H, 0.070 * H), (0.024 * H, hb0 + 0.105 * H, 0.066 * H),
              (0.055 * H, hb0 + 0.095 * H, 0.056 * H)], [0.008 * H, 0.011 * H, 0.011 * H, 0.011 * H, 0.008 * H], 10,
         mat, skin, col=gc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # eyes: fierce amber-orange glow under heavy brows
    for sx in (-0.035, 0.035):
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.060 * H), 0.020 * H, 0.021 * H, 0.012 * H, mat, skin, col=(0.30, 0.32, 0.18),
             weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.070 * H), 0.0105 * H, 0.0115 * H, 0.006 * H, mat, 'glow', col=(1.0, 0.66, 0.20),
             weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.080 * H, 0.073 * H), 0.005 * H, 0.0055 * H, 0.003 * H, mat, 'glow', col=(1.0, 0.22, 0.08),
             weights={'head': 1.0}, segs=8, rings=3)
        ball(hb, (sx * H - 0.003 * H, hb0 + 0.083 * H, 0.075 * H), 0.002 * H, 0.0022 * H, 0.0014 * H, mat, 'glow', col=(1.0, 0.96, 0.86),
             weights={'head': 1.0}, segs=8, rings=3)
        # eyebrow tufts
        tube(hb, [(sx * H - 0.020 * H, hb0 + 0.100 * H, 0.060 * H), (sx * H + 0.002 * H, hb0 + 0.112 * H, 0.064 * H),
                  (sx * H + 0.022 * H, hb0 + 0.098 * H, 0.056 * H)], [0.005 * H, 0.0065 * H, 0.004 * H], 8,
             mat, 'dark_cloth', col=(0.42, 0.36, 0.24), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # hooked nose
    tube(hb, [(0, hb0 + 0.088 * H, 0.068 * H), (0, hb0 + 0.068 * H, 0.080 * H), (0.006 * H, hb0 + 0.042 * H, 0.098 * H),
              (0, hb0 + 0.032 * H, 0.092 * H)], [(0.007 * H, 0.006 * H), (0.009 * H, 0.008 * H), (0.013 * H, 0.012 * H), (0.009 * H, 0.009 * H)],
         10, mat, skin, col=gc2, weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    ball(hb, (-0.011 * H, hb0 + 0.034 * H, 0.086 * H), 0.008 * H, 0.007 * H, 0.008 * H, mat, skin, col=gc2,
         weights={'head': 1.0}, segs=10, rings=4)
    ball(hb, (0.011 * H, hb0 + 0.034 * H, 0.086 * H), 0.008 * H, 0.007 * H, 0.008 * H, mat, skin, col=gc2,
         weights={'head': 1.0}, segs=10, rings=4)
    # cheeks
    for sx in (-0.040, 0.040):
        ball(hb, (sx * H, hb0 + 0.050 * H, 0.054 * H), 0.022 * H, 0.019 * H, 0.015 * H, mat, skin, col=gc,
             weights={'head': 1.0}, segs=12, rings=5)
    # jaw and tusked mouth
    jaw_rings = [
        {'y': hb0 - 0.010 * H, 'cz': 0.050 * H, 'rx': 0.038 * H, 'rz': 0.044 * H, 'rz_b': 0.030 * H, 'w': {'head': 1.0}, 'shade': 0.82},
        {'y': hb0 + 0.006 * H, 'cz': 0.052 * H, 'rx': 0.048 * H, 'rz': 0.048 * H, 'rz_b': 0.034 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.026 * H, 'cz': 0.046 * H, 'rx': 0.050 * H, 'rz': 0.044 * H, 'rz_b': 0.036 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, jaw_rings, 18, mat, skin, col=gc2, weights={'head': 1.0}, cap_bottom=True, cap_top=False, uv_v=0.7)
    ball(hb, (0, hb0 + 0.030 * H, 0.074 * H), 0.024 * H, 0.010 * H, 0.008 * H, mat, 'dark_cloth', col=(0.30, 0.14, 0.10),
         weights={'head': 1.0}, segs=12, rings=4)
    # teeth + big lower tusks
    for ti in range(8):
        tx = (ti - 3.5) * 0.010 * H
        ty = hb0 + 0.028 * H - abs(ti - 3.5) * 0.0018 * H
        tz = 0.078 * H - abs(ti - 3.5) * 0.0028 * H
        spike(hb, (tx, ty, tz), (tx, ty - 0.010 * H, tz + 0.001 * H), 0.004 * H, 0.0016 * H, 7, mat, 'bone',
              col=(0.98, 0.96, 0.88), weights={'head': 1.0})
    for s in (-1, 1):
        tb = (s * 0.028 * H, hb0 + 0.004 * H, 0.078 * H)
        tt = (s * 0.042 * H, hb0 + 0.034 * H, 0.086 * H)
        tube(hb, [tb, (s * 0.034 * H, hb0 + 0.016 * H, 0.086 * H), tt], [0.009 * H, 0.008 * H, 0.0025 * H], 9,
             mat, 'bone', col=(0.99, 0.96, 0.86), weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')
    # chin
    ball(hb, (0, hb0 - 0.016 * H, 0.050 * H), 0.034 * H, 0.018 * H, 0.024 * H, mat, skin, col=gc2,
         weights={'head': 1.0}, segs=14, rings=5)

    # ears (smaller, cropped, with trim ear-caps)
    for s in (-1, 1):
        pts = [(s * 0.076 * H, hb0 + 0.078 * H, 0.004 * H), (s * 0.104 * H, hb0 + 0.094 * H, 0.002 * H),
               (s * 0.128 * H, hb0 + 0.106 * H, -0.004 * H)]
        tube(hb, pts, [0.016 * H, 0.014 * H, 0.003 * H], 10, mat, skin, col=gc, weights={'head': 1.0},
             ref=(1, 0, 0), cap_start=True, cap_end='round')
        ball(hb, (s * 0.100 * H, hb0 + 0.078 * H, 0.004 * H), 0.011 * H, 0.011 * H, 0.006 * H, 'EnemyTrim', 'trim',
             col=(0.96, 0.96, 0.96), weights={'head': 1.0}, segs=8, rings=4)

    # ---- iron crown-helm: brow band + spiked crest (trim) ----
    crown = [
        {'y': hb0 + 0.060 * H, 'cz': 0.010 * H, 'rx': 0.086 * H, 'rz': 0.086 * H, 'rz_b': 0.066 * H, 'w': {'head': 1.0}, 'shade': 0.72},
        {'y': hb0 + 0.086 * H, 'cz': 0.012 * H, 'rx': 0.086 * H, 'rz': 0.088 * H, 'rz_b': 0.066 * H, 'w': {'head': 1.0}, 'shade': 0.86},
        {'y': hb0 + 0.110 * H, 'cz': 0.006 * H, 'rx': 0.084 * H, 'rz': 0.080 * H, 'rz_b': 0.068 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 - 0.006 * H, 'cz': 0.002 * H, 'rx': 0.066 * H, 'rz': 0.064 * H, 'rz_b': 0.064 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 + 0.006 * H, 'cz': 0.0, 'rx': 0.042 * H, 'rz': 0.040 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, crown, 24, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={'head': 1.0}, cap_bottom=True, cap_top=True, uv_v=0.9)
    ring(hb, 0, hb0 + 0.060 * H, 0.010 * H, 0.088 * H, 0.088 * H, 0.012 * H, mat, 'metal', col=(0.66, 0.66, 0.64),
         weights={'head': 1.0}, n=24, segs=8)
    # crown spikes: centre tall spike + two flanking
    for sx, hgt in ((0.0, 0.075), (-0.048, 0.050), (0.048, 0.050), (-0.070, 0.036), (0.070, 0.036)):
        base = (sx * H, hb0 + 0.104 * H + (0.010 * H if abs(sx) > 0.02 else 0.0), -0.030 * H)
        tip = (sx * 1.08 * H, base[1] + hgt * H, -0.036 * H)
        spike(hb, base, tip, 0.014 * H, 0.002 * H, 8, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98), weights={'head': 1.0}, ref=(1, 0, 0))
    # forehead plate trim rune (glow)
    ball(hb, (0, hb0 + 0.098 * H, 0.078 * H), 0.014 * H, 0.014 * H, 0.006 * H, mat, 'glow', col=(1.0, 0.82, 0.38),
         weights={'head': 1.0}, segs=10, rings=4)

    # ---- limbs: thick goblin arms/legs with leather wraps and iron greaves ----
    hu_limbs(hb, L, H, mat, skin, gc2, arm_r=(0.034, 0.028, 0.022), leg_r=(0.042, 0.030, 0.020),
             foot_rx=0.040, foot_rz=0.062, foot_h=0.056, foot_mat=mat, foot_cell=skin, foot_col=gc2,
             hand_col=gc2, finger_len=1.05, hand_scale=1.15, segs=16)
    # leather wrist wraps and iron greave plates
    for s, side in ((1, 'R'), (-1, 'L')):
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        ring(hb, wr[0], wr[1] + 0.008 * H, wr[2], 0.026 * H, 0.025 * H, 0.008 * H, mat, 'leather', col=(0.78, 0.64, 0.44),
             weights={'hand_' + side: 0.4, 'forearm_' + side: 0.6}, n=16, segs=8)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        an = (s * L['ankleX'], L['ankleY'], 0.004 * H)
        mids = ((kn[0] + an[0]) * 0.5, (kn[1] + an[1]) * 0.5, (kn[2] + an[2]) * 0.5)
        tube(hb, [(kn[0], kn[1] + 0.006 * H, kn[2] + 0.004 * H), mids, an], [(0.034 * H, 0.032 * H), (0.030 * H, 0.029 * H), (0.032 * H, 0.031 * H)], 14,
             'EnemyTrim', 'trim', col=(0.94, 0.94, 0.94), weights=[{'thigh_' + side: 0.4, 'shin_' + side: 0.6}, {'shin_' + side: 1.0},
                                                                  {'shin_' + side: 0.7, 'foot_' + side: 0.3}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        # knee boss stud
        ball(hb, (kn[0], kn[1] + 0.004 * H, kn[2] + 0.036 * H), 0.014 * H, 0.014 * H, 0.008 * H, 'EnemyTrim', 'trim',
             col=(0.96, 0.96, 0.96), weights={'thigh_' + side: 0.5, 'shin_' + side: 0.5}, segs=10, rings=4)

    # ---- huge spiked pauldrons (trim -> rank tinted) ----
    for s, side in ((1, 'R'), (-1, 'L')):
        cx = s * (L['shoulderX'] + 0.006 * H)
        cy = L['shoulderY'] + 0.004 * H
        rr = 0.060 * H
        rr_z = 0.066 * H
        w = {'chest': 0.4, 'upperarm_' + side: 0.6}
        dome = [
            {'y': cy - rr * 0.72, 'cx': cx, 'cz': 0.006 * H, 'rx': rr * 0.88, 'rz': rr_z * 0.90, 'rz_b': rr_z * 0.84, 'w': w, 'shade': 0.72},
            {'y': cy, 'cx': cx + s * 0.004 * H, 'cz': 0.006 * H, 'rx': rr, 'rz': rr_z, 'rz_b': rr_z * 0.88, 'w': w, 'shade': 0.86},
            {'y': cy + rr * 0.55, 'cx': cx, 'cz': 0.004 * H, 'rx': rr * 0.86, 'rz': rr_z * 0.86, 'rz_b': rr_z * 0.80, 'w': w, 'shade': 0.98},
            {'y': cy + rr * 0.98, 'cx': cx, 'cz': 0.0, 'rx': rr * 0.54, 'rz': rr_z * 0.60, 'rz_b': rr_z * 0.60, 'w': w, 'shade': 1.0},
            {'y': cy + rr * 1.18, 'cx': cx, 'cz': 0.0, 'rx': rr * 0.24, 'rz': rr_z * 0.28, 'rz_b': rr_z * 0.28, 'w': w, 'shade': 0.94},
        ]
        loft(hb, dome, 20, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98), weights=w, cap_bottom=True, cap_top=True, uv_v=0.9)
        ring(hb, cx, cy - rr * 0.45, 0.006 * H, rr * 0.94, rr_z * 0.96, 0.012 * H, mat, 'metal', col=(0.68, 0.68, 0.66), weights=w, n=22, segs=8)
        for k, ang in enumerate((-0.6, 0.0, 0.6)):
            bx = cx + s * 0.012 * H + math.cos(ang) * rr * 0.40
            bz = 0.006 * H + math.sin(ang) * rr_z * 0.34
            spike(hb, (bx, cy + rr * 0.84, bz), (bx + s * 0.010 * H, cy + rr * 1.75, bz), 0.013 * H, 0.002 * H, 8,
                  'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98), weights=w, ref=(1, 0, 0))

    # ---- massive war cleaver in the right hand ----
    hx = L['wristX'] + 0.004 * H
    hy = L['wristY'] - 0.034 * H
    hz = L['wristZ'] + 0.016 * H
    tube(hb, [(hx, hy - 0.090 * H, hz - 0.006 * H), (hx + 0.002 * H, hy, hz), (hx + 0.004 * H, hy + 0.120 * H, hz + 0.012 * H),
              (hx + 0.006 * H, hy + 0.250 * H, hz + 0.022 * H)],
         [0.017 * H, 0.018 * H, 0.019 * H, 0.020 * H], 14, mat, 'wood', col=(0.72, 0.52, 0.32),
         weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end=True, uv_v=1.3)
    ring(hb, hx + 0.002 * H, hy + 0.006 * H, hz, 0.021 * H, 0.021 * H, 0.007 * H, mat, 'leather', col=(0.72, 0.56, 0.36),
         weights={'hand_R': 1.0}, n=14, segs=8)
    ring(hb, hx + 0.004 * H, hy + 0.105 * H, hz + 0.010 * H, 0.021 * H, 0.021 * H, 0.007 * H, mat, 'leather', col=(0.72, 0.56, 0.36),
         weights={'hand_R': 1.0}, n=14, segs=8)
    # cleaver blade: broad crescent iron head
    ax_x = hx + 0.070 * H
    ax_y = hy + 0.235 * H
    ax_z = hz + 0.022 * H
    blade_rings = [
        {'y': ax_y - 0.130 * H, 'cx': ax_x - 0.030 * H, 'cz': ax_z, 'rx': 0.034 * H, 'rz': 0.010 * H, 'rz_b': 0.010 * H, 'w': {'hand_R': 1.0}, 'shade': 0.72},
        {'y': ax_y - 0.090 * H, 'cx': ax_x + 0.006 * H, 'cz': ax_z, 'rx': 0.078 * H, 'rz': 0.011 * H, 'rz_b': 0.011 * H, 'w': {'hand_R': 1.0}, 'shade': 0.86},
        {'y': ax_y - 0.020 * H, 'cx': ax_x + 0.020 * H, 'cz': ax_z, 'rx': 0.108 * H, 'rz': 0.012 * H, 'rz_b': 0.012 * H, 'w': {'hand_R': 1.0}, 'shade': 0.96},
        {'y': ax_y + 0.050 * H, 'cx': ax_x + 0.018 * H, 'cz': ax_z, 'rx': 0.096 * H, 'rz': 0.011 * H, 'rz_b': 0.011 * H, 'w': {'hand_R': 1.0}, 'shade': 1.0},
        {'y': ax_y + 0.100 * H, 'cx': ax_x - 0.010 * H, 'cz': ax_z, 'rx': 0.056 * H, 'rz': 0.010 * H, 'rz_b': 0.010 * H, 'w': {'hand_R': 1.0}, 'shade': 0.94},
        {'y': ax_y + 0.135 * H, 'cx': ax_x - 0.036 * H, 'cz': ax_z, 'rx': 0.018 * H, 'rz': 0.008 * H, 'rz_b': 0.008 * H, 'w': {'hand_R': 1.0}, 'shade': 0.86},
    ]
    loft(hb, blade_rings, 14, mat, 'metal', col=(0.82, 0.84, 0.88), weights={'hand_R': 1.0}, cap_bottom=True, cap_top=True, uv_v=1.0)
    # trim cutting edge strip (bright rank accent)
    ribbon(hb, (ax_x + 0.082 * H, ax_y + 0.072 * H, ax_z + 0.007 * H), (ax_x + 0.104 * H, ax_y - 0.015 * H, ax_z + 0.007 * H),
           0.020 * H, 0.024 * H, 0.005 * H, 'EnemyTrim', 'trim', col=(1.0, 1.0, 1.0), weights={'hand_R': 1.0}, normal=(0, 0, 1))
    # back beak spike + pommel
    spike(hb, (ax_x - 0.062 * H, ax_y + 0.020 * H, ax_z), (ax_x - 0.120 * H, ax_y + 0.042 * H, ax_z), 0.020 * H, 0.002 * H,
          9, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98), weights={'hand_R': 1.0}, ref=(1, 0, 0))
    ball(hb, (hx, hy - 0.090 * H, hz - 0.006 * H), 0.026 * H, 0.020 * H, 0.026 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
         weights={'hand_R': 1.0}, segs=12, rings=5)
    ball(hb, (ax_x - 0.010 * H, ax_y + 0.010 * H, ax_z + 0.010 * H), 0.024 * H, 0.024 * H, 0.006 * H, mat, 'glow', col=(1.0, 0.80, 0.30),
         weights={'hand_R': 1.0}, segs=10, rings=4)


def goblin_warlord_bones():
    H = 198.0
    L = hu_layout(H, hip=0.470, knee=0.270, ankle=0.055, hip_x=0.060, knee_x=0.072, ankle_x=0.064, knee_z=0.018,
                  shoulder=0.750, shoulder_x=0.115, elbow_y=0.600, elbow_x=0.130, elbow_z=-0.008,
                  wrist_y=0.455, wrist_x=0.136, wrist_z=0.020, head_base=0.840, head_top=0.975, neck_top=0.800,
                  torso_hip=0.086, torso_waist=0.080, torso_chest=0.116, torso_sh=0.124, torso_depth=0.070)
    bones = humanoid_bones(L, H, cape=False)
    bones.append(('cape', (0, 0.760 * H, -0.050 * H), (0, 0.150 * H, -0.080 * H), 'chest'))
    return bones


# =====================================================================
#  SPIDER (h 48) -- dark carapace stalker with eight jointed legs
# =====================================================================
SPIDER_LEGS = []
for _side, _s in (('L', -1), ('R', 1)):
    for _k in range(4):
        _hip = (_s * 7.2, 25.6, 7.0 - _k * 4.4)
        _knee = (_s * 21.5, 34.0, 8.6 - _k * 4.8)
        _foot = (_s * 34.0, 2.2, 10.2 - _k * 5.4)
        SPIDER_LEGS.append({'side': _side, 'k': _k, 'hip': _hip, 'knee': _knee, 'foot': _foot,
                            'upper': 'leg%s%d' % (_side, _k + 1), 'lower': 'leg%s%d_low' % (_side, _k + 1)})


def build_spider(hb):
    mat = 'EnemyBody'
    chitin = 'chitin'
    cc = (0.90, 0.88, 0.82)
    cc2 = (0.76, 0.72, 0.64)
    wb = {'body': 1.0}

    # cephalothorax (carapace core) with dorsal shield and ventral plate
    ball(hb, (0, 26.5, 2.0), 11.2, 7.6, 13.4, mat, chitin, cc, wb, segs=20, rings=9)
    ball(hb, (0, 30.2, 1.2), 9.2, 4.4, 11.2, mat, chitin, cc2, wb, segs=18, rings=7)
    ball(hb, (0, 20.4, 2.6), 8.0, 3.4, 9.6, mat, chitin, cc2, wb, segs=16, rings=6)
    # dorsal ridge + trim crest stripes on the cephalothorax (rank accent)
    tube(hb, [(0, 31.8, 8.6), (0, 33.0, 1.4), (0, 30.8, -7.0)], [0.006, 1.6, 1.2], 8, mat, chitin, col=cc, weights=wb,
         ref=(1, 0, 0), cap_start='round', cap_end='round')
    for zz in (-2.0, 2.5, 7.0):
        ball(hb, (0, 31.2, zz), 3.8, 0.9, 1.3, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights=wb, segs=10, rings=4)

    # abdomen: big rounded spinner, slightly raised, with markings
    ball(hb, (0, 31.6, -13.0), 13.6, 10.6, 17.0, mat, chitin, cc, wb, segs=22, rings=10)
    ball(hb, (0, 33.4, -14.5), 11.0, 5.2, 14.0, mat, chitin, cc2, wb, segs=18, rings=7)
    # segment bands and glowing spinner spots
    for k, zz in enumerate((-8.0, -14.0, -20.0)):
        ball(hb, (0, 36.6, zz), 7.2 - k * 1.4, 0.8, 1.6, mat, 'dark_cloth', col=(0.30, 0.24, 0.20), weights=wb, segs=12, rings=4)
    for k, (gx, gy, gz) in enumerate(((-5.4, 38.2, -17.0), (5.4, 38.2, -17.0), (0, 38.8, -24.0))):
        ball(hb, (gx, gy, gz), 1.5, 1.1, 1.6, mat, 'glow', col=(1.0, 0.72, 0.34), weights=wb, segs=10, rings=4)
        ball(hb, (gx, gy + 0.3, gz + 0.4), 0.7, 0.6, 0.7, mat, 'glow', col=(1.0, 0.96, 0.82), weights=wb, segs=8, rings=3)
    # trim spines along the abdomen (rank tint)
    for s in (-1, 1):
        for k in range(3):
            zz = -8.0 - k * 5.4
            bx = s * (11.0 - k * 0.8)
            by = 36.0 - k * 0.6
            spike(hb, (bx, by, zz), (bx + s * 4.4, by + 2.0, zz - 1.4), 1.7, 0.4, 7, 'EnemyTrim', 'trim',
                  col=(0.96, 0.96, 0.96), weights=wb, ref=(1, 0, 0))

    # head: front lobe with eye cluster, fangs, pedipalps
    ball(hb, (0, 24.4, 13.8), 6.6, 5.4, 7.4, mat, chitin, cc, wb, segs=18, rings=8)
    ball(hb, (0, 26.6, 15.2), 4.6, 2.6, 5.2, mat, chitin, cc2, wb, segs=14, rings=5)
    for s in (-1, 1):
        # two large central eyes and two smaller side eyes
        ball(hb, (s * 1.9, 26.8, 19.6), 1.55, 1.7, 1.1, mat, 'glow', col=(1.0, 0.74, 0.32), weights=wb, segs=10, rings=4)
        ball(hb, (s * 1.9, 26.8, 20.1), 0.65, 0.7, 0.45, mat, 'glow', col=(1.0, 0.96, 0.84), weights=wb, segs=8, rings=3)
        ball(hb, (s * 4.5, 26.0, 18.2), 1.1, 1.2, 0.8, mat, 'glow', col=(1.0, 0.68, 0.26), weights=wb, segs=10, rings=4)
        ball(hb, (s * 3.1, 28.2, 17.4), 0.8, 0.9, 0.6, mat, 'glow', col=(1.0, 0.68, 0.26), weights=wb, segs=8, rings=3)
        # chelicerae / fangs curving down and forward
        tube(hb, [(s * 2.5, 22.6, 16.6), (s * 2.1, 19.6, 19.8), (s * 1.2, 16.6, 21.6)],
             [(2.5, 2.5), (2.1, 2.1), (0.6, 0.6)], 9, mat, chitin, col=cc2, weights=wb,
             ref=(1, 0, 0), cap_start=True, cap_end='round')
        spike(hb, (s * 1.2, 16.9, 21.3), (s * 0.9, 14.2, 23.4), 1.0, 0.2, 7, 'EnemyTrim', 'trim',
              col=(0.98, 0.98, 0.98), weights=wb, ref=(1, 0, 0))
        # pedipalp feeler
        tube(hb, [(s * 4.6, 22.2, 16.4), (s * 6.8, 20.4, 20.6), (s * 5.2, 17.6, 24.4)],
             [(1.6, 1.6), (1.2, 1.2), (0.3, 0.3)], 8, mat, chitin, col=cc2, weights=wb,
             ref=(1, 0, 0), cap_start=True, cap_end='round')
    # venom glow under the fangs
    ball(hb, (0, 18.2, 20.2), 1.6, 1.0, 1.3, mat, 'glow', col=(0.98, 0.60, 0.80), weights=wb, segs=8, rings=3)

    # legs (4 per side, jointed, with trim knee/ankle bands and claw tips)
    for leg in SPIDER_LEGS:
        s = leg['side']
        hip = leg['hip']
        kn = leg['knee']
        ft = leg['foot']
        u = leg['upper']
        lw = leg['lower']
        # coxa ball at the attachment
        ball(hb, hip, 2.6, 2.6, 2.6, mat, chitin, cc2, {u: 0.6, 'body': 0.4}, segs=10, rings=4)
        mid = ((hip[0] + kn[0]) * 0.5, (hip[1] + kn[1]) * 0.5 + 0.6, (hip[2] + kn[2]) * 0.5)
        tube(hb, [hip, mid, kn], [(2.4, 2.3), (2.1, 2.0), (1.9, 1.8)], 10, mat, chitin, col=cc,
             weights=[{u: 0.6, 'body': 0.4}, {u: 1.0}, {u: 0.5, lw: 0.5}], uv_v=0.7)
        ball(hb, kn, 2.2, 2.1, 2.2, mat, chitin, cc2, {u: 0.4, lw: 0.6}, segs=10, rings=4)
        # knee trim cap (rank tint)
        ball(hb, (kn[0], kn[1] + 0.4, kn[2]), 2.5, 1.2, 2.5, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={u: 0.4, lw: 0.6}, segs=12, rings=4)
        mid2 = ((kn[0] + ft[0]) * 0.5, (kn[1] + ft[1]) * 0.5, (kn[2] + ft[2]) * 0.5)
        tube(hb, [kn, mid2, ft], [(1.9, 1.8), (1.4, 1.3), (0.9, 0.9)], 10, mat, chitin, col=cc2,
             weights=[{u: 0.25, lw: 0.75}, {lw: 1.0}, {lw: 1.0}], uv_v=0.7)
        ball(hb, ft, 1.2, 1.1, 1.2, mat, chitin, cc, {lw: 1.0}, segs=8, rings=4)
        ball(hb, (ft[0] + (ft[0] - kn[0]) * 0.14, ft[1] - 0.4, ft[2] + (ft[2] - kn[2]) * 0.14), 1.5, 0.9, 1.5,
             'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={lw: 1.0}, segs=10, rings=4)


def spider_bones():
    bones = [('body', (0, 24.0, 0.0), (0, 34.0, 0.0), None),
             ('abdomen', (0, 29.0, -2.0), (0, 33.0, -26.0), 'body'),
             ('head', (0, 24.0, 8.0), (0, 24.5, 19.0), 'body')]
    for leg in SPIDER_LEGS:
        bones.append((leg['upper'], leg['hip'], leg['knee'], 'body'))
        bones.append((leg['lower'], leg['knee'], leg['foot'], leg['upper']))
    return bones


# =====================================================================
#  WRAITH (h 134) -- floating hooded spectre trailing shroud wisps
# =====================================================================
def build_wraith(hb):
    H = 134.0
    L = hu_layout(H, hip=0.50, knee=0.28, ankle=0.055, shoulder=0.75, shoulder_x=0.092,
                  elbow_y=0.600, elbow_x=0.104, elbow_z=-0.008, wrist_y=0.462, wrist_x=0.112, wrist_z=0.016,
                  head_base=0.862, head_top=0.985, neck_top=0.808)
    mat = 'EnemyBody'
    shroud = 'shroud'
    sc = (0.88, 0.88, 1.0)
    sc2 = (0.72, 0.72, 0.92)

    # spectral lower body: tapered ragged robe column that fades toward the ground
    robe = [
        R(H, 0.070, 0.046, 0.038, 0.034, {'cape': 0.4, 'hips': 0.6}, 0.62, cz=-0.006),
        R(H, 0.160, 0.060, 0.050, 0.044, {'cape': 0.3, 'hips': 0.7}, 0.70, cz=-0.004),
        R(H, 0.280, 0.078, 0.064, 0.054, {'hips': 0.8, 'spine': 0.2}, 0.80, cz=-0.002),
        R(H, 0.400, 0.088, 0.070, 0.058, {'hips': 0.5, 'spine': 0.5}, 0.86, cz=0.0),
        R(H, 0.500, 0.086, 0.068, 0.058, {'spine': 1.0}, 0.90, cz=0.0),
        R(H, 0.580, 0.080, 0.062, 0.054, {'spine': 0.5, 'chest': 0.5}, 0.92, cz=0.0),
    ]
    loft(hb, robe, 24, mat, shroud, col=sc2, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=2.0)
    # ragged hem wisps trailing from the robe bottom (cape bone)
    for k, (ox, oz, ln) in enumerate(((-0.048, 0.026, 0.10), (-0.018, 0.042, 0.13), (0.018, 0.040, 0.11),
                                     (0.050, 0.024, 0.09), (0.0, -0.048, 0.14))):
        tube(hb, [(ox * H, 0.14 * H, oz * H), (ox * 1.12 * H, (0.14 - ln * 0.35) * H, oz * 1.1 * H),
                  (ox * 1.28 * H + (k - 2) * 0.004 * H, (0.14 - ln * 0.75) * H, oz * 1.16 * H),
                  (ox * 1.44 * H + (k - 2) * 0.008 * H, (0.14 - ln) * H, oz * 1.2 * H)],
             [0.022 * H, 0.017 * H, 0.010 * H, 0.003 * H], 9, mat, shroud, col=sc2, weights={'cape': 0.6, 'hips': 0.4},
             ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.8)

    # upper torso: chest and shoulders
    torso = [
        R(H, 0.540, 0.082, 0.064, 0.056, {'spine': 0.5, 'chest': 0.5}, 0.90),
        R(H, 0.620, 0.090, 0.068, 0.058, {'spine': 0.4, 'chest': 0.6}, 0.94),
        R(H, 0.700, 0.098, 0.068, 0.058, {'chest': 1.0}, 0.98),
        R(H, 0.740, 0.092, 0.060, 0.050, {'chest': 1.0}, 0.96),
        R(H, 0.780, 0.066, 0.044, 0.040, {'chest': 0.6, 'neck': 0.4}, 0.88),
        R(H, 0.805, 0.042, 0.032, 0.030, {'neck': 1.0}, 0.84),
    ]
    loft(hb, torso, 24, mat, shroud, col=sc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.4)

    # shredded chest shawl folds across the front (trim edge -> rank tint)
    ribbon(hb, (-0.090 * H, 0.740 * H, 0.050 * H), (0.010 * H, 0.580 * H, 0.070 * H), 0.020 * H, 0.016 * H, 0.005 * H,
           'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={'chest': 0.6, 'spine': 0.4}, normal=(0, 0, 1))
    ribbon(hb, (0.090 * H, 0.740 * H, 0.050 * H), (-0.010 * H, 0.590 * H, 0.070 * H), 0.018 * H, 0.014 * H, 0.005 * H,
           mat, shroud, col=sc, weights={'chest': 0.6, 'spine': 0.4}, normal=(0, 0, 1))
    ball(hb, (0, 0.700 * H, 0.074 * H), 0.018 * H, 0.018 * H, 0.007 * H, 'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98),
         weights={'chest': 1.0}, segs=12, rings=4)
    ball(hb, (0, 0.700 * H, 0.078 * H), 0.008 * H, 0.008 * H, 0.004 * H, mat, 'glow', col=(0.78, 0.66, 1.0),
         weights={'chest': 1.0}, segs=10, rings=4)

    # hood: large cowl around the head with a deep shadowed face void and glowing eyes
    hood = [
        {'y': 0.820 * H, 'cz': -0.004 * H, 'rx': 0.068 * H, 'rz': 0.054 * H, 'rz_b': 0.064 * H, 'w': {'neck': 0.5, 'head': 0.5}, 'shade': 0.76},
        {'y': 0.850 * H, 'cz': -0.008 * H, 'rx': 0.080 * H, 'rz': 0.062 * H, 'rz_b': 0.078 * H, 'w': {'head': 1.0}, 'shade': 0.86},
        {'y': 0.885 * H, 'cz': -0.004 * H, 'rx': 0.086 * H, 'rz': 0.068 * H, 'rz_b': 0.082 * H, 'w': {'head': 1.0}, 'shade': 0.94},
        {'y': 0.920 * H, 'cz': 0.004 * H, 'rx': 0.088 * H, 'rz': 0.074 * H, 'rz_b': 0.076 * H, 'w': {'head': 1.0}, 'shade': 0.97},
        {'y': 0.955 * H, 'cz': 0.006 * H, 'rx': 0.074 * H, 'rz': 0.070 * H, 'rz_b': 0.066 * H, 'w': {'head': 1.0}, 'shade': 1.0},
        {'y': 0.985 * H, 'cz': 0.002 * H, 'rx': 0.048 * H, 'rz': 0.048 * H, 'rz_b': 0.046 * H, 'w': {'head': 1.0}, 'shade': 0.94},
        {'y': 1.010 * H, 'cz': -0.004 * H, 'rx': 0.016 * H, 'rz': 0.016 * H, 'rz_b': 0.020 * H, 'w': {'head': 1.0}, 'shade': 0.82},
    ]
    loft(hb, hood, 24, mat, shroud, col=(0.84, 0.84, 0.98), weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=1.2)
    # hood brim arch over the face opening
    tube(hb, [(-0.074 * H, 0.862 * H, 0.030 * H), (-0.046 * H, 0.905 * H, 0.064 * H),
              (0, 0.922 * H, 0.072 * H), (0.046 * H, 0.905 * H, 0.064 * H),
              (0.074 * H, 0.862 * H, 0.030 * H)], [0.011 * H, 0.013 * H, 0.013 * H, 0.013 * H, 0.011 * H], 12,
         'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96), weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # shadowed face void
    ball(hb, (0, 0.862 * H, 0.046 * H), 0.050 * H, 0.056 * H, 0.030 * H, mat, 'dark_cloth', col=(0.16, 0.14, 0.26),
         weights={'head': 1.0}, segs=18, rings=6)
    ball(hb, (0, 0.852 * H, 0.060 * H), 0.034 * H, 0.040 * H, 0.018 * H, mat, 'dark_cloth', col=(0.10, 0.09, 0.18),
         weights={'head': 1.0}, segs=16, rings=5)
    # glowing eyes
    for sx in (-0.026, 0.026):
        ball(hb, (sx * H, 0.868 * H, 0.060 * H), 0.0105 * H, 0.0125 * H, 0.007 * H, mat, 'glow', col=(0.72, 0.58, 1.0),
             weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, 0.868 * H, 0.063 * H), 0.005 * H, 0.006 * H, 0.0035 * H, mat, 'glow', col=(0.96, 0.92, 1.0),
             weights={'head': 1.0}, segs=8, rings=3)
    # faint jaw silhouette inside the cowl
    tube(hb, [(-0.020 * H, 0.838 * H, 0.058 * H), (0, 0.830 * H, 0.066 * H), (0.020 * H, 0.838 * H, 0.058 * H)],
         [0.004 * H, 0.005 * H, 0.004 * H], 8, mat, 'dark_cloth', col=(0.10, 0.09, 0.18), weights={'head': 1.0},
         ref=(0, 0, 1), cap_start='round', cap_end='round')

    # sleeves and spectral claw hands
    for s, side in ((1, 'R'), (-1, 'L')):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.0)
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        mid = ((sh[0] + el[0]) * 0.5, (sh[1] + el[1]) * 0.5, 0.0)
        tube(hb, [sh, mid, el], [(0.038 * H, 0.036 * H), (0.036 * H, 0.034 * H), (0.033 * H, 0.032 * H)], 14,
             mat, shroud, col=sc, weights=[{'chest': 0.4, 'upperarm_' + side: 0.6}, {'upperarm_' + side: 1.0},
                                           {'upperarm_' + side: 0.5, 'forearm_' + side: 0.5}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        mid2 = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        tube(hb, [el, mid2, (wr[0] - s * 0.004 * H, wr[1] + 0.018 * H, wr[2] - 0.004 * H)],
             [(0.034 * H, 0.033 * H), (0.038 * H, 0.036 * H), (0.044 * H, 0.042 * H)], 14,
             mat, shroud, col=sc2, weights=[{'upperarm_' + side: 0.25, 'forearm_' + side: 0.75}, {'forearm_' + side: 1.0},
                                            {'forearm_' + side: 0.8, 'hand_' + side: 0.2}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        # ragged cuff edge (trim)
        ribbon(hb, (wr[0] - s * 0.004 * H, wr[1] + 0.020 * H, wr[2] - 0.004 * H),
               (wr[0] - s * 0.004 * H + s * 0.004 * H, wr[1] - 0.020 * H, wr[2] + 0.012 * H),
               0.042 * H, 0.034 * H, 0.003 * H, 'EnemyTrim', 'trim', col=(0.96, 0.96, 0.96),
               weights={'forearm_' + side: 0.7, 'hand_' + side: 0.3}, normal=(s, 0, 1))
        # spectral claw hand
        pc = (wr[0] + s * 0.004 * H, wr[1] - 0.020 * H, wr[2] + 0.012 * H)
        ball(hb, pc, 0.016 * H, 0.020 * H, 0.015 * H, mat, 'bone', col=(0.80, 0.80, 0.94), weights={'hand_' + side: 1.0}, segs=12, rings=5)
        for fi in range(4):
            fx = pc[0] + (fi - 1.5) * 0.008 * H
            fz = pc[2] + 0.010 * H + fi * 0.002 * H
            by = pc[1] - 0.014 * H
            ln = (0.046 - fi * 0.003) * H
            fp = [(fx, by, fz), (fx + s * 0.004 * H, by - ln * 0.40, fz + 0.010 * H),
                  (fx + s * 0.006 * H + (fi - 1.5) * 0.003 * H, by - ln * 0.74, fz + 0.018 * H),
                  (fx + s * 0.005 * H + (fi - 1.5) * 0.005 * H, by - ln, fz + 0.016 * H)]
            tube(hb, fp, [0.0058 * H, 0.0048 * H, 0.0036 * H, 0.0018 * H], 8, mat, 'bone', col=(0.74, 0.74, 0.90),
                 weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
        tp = [(pc[0] - s * 0.006 * H, pc[1] - 0.004 * H, pc[2] + 0.014 * H),
              (pc[0] - s * 0.012 * H, pc[1] - 0.022 * H, pc[2] + 0.026 * H),
              (pc[0] - s * 0.014 * H, pc[1] - 0.040 * H, pc[2] + 0.030 * H)]
        tube(hb, tp, [0.0058 * H, 0.0046 * H, 0.0018 * H], 8, mat, 'bone', col=(0.74, 0.74, 0.90),
             weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)

    # tattered shroud cape flowing down the back (cape bone)
    cape_rings = [
        R(H, 0.120, 0.048, 0.008, 0.008, {'cape': 1.0}, 0.60, cz=-0.070),
        R(H, 0.240, 0.060, 0.010, 0.010, {'cape': 1.0}, 0.70, cz=-0.074),
        R(H, 0.380, 0.074, 0.012, 0.012, {'cape': 1.0}, 0.80, cz=-0.068),
        R(H, 0.520, 0.084, 0.014, 0.014, {'cape': 0.7, 'chest': 0.3}, 0.88, cz=-0.062),
        R(H, 0.660, 0.096, 0.016, 0.016, {'cape': 0.3, 'chest': 0.7}, 0.94, cz=-0.054),
        R(H, 0.760, 0.090, 0.016, 0.016, {'chest': 1.0}, 0.96, cz=-0.044),
    ]
    loft(hb, cape_rings, 18, mat, shroud, col=(0.80, 0.80, 0.98), weights=None, cap_bottom=False, cap_top=True, uv_v=1.4)
    for tx, tl in ((-0.040, 0.11), (0.0, 0.08), (0.044, 0.13)):
        tube(hb, [(tx * H, 0.26 * H, -0.074 * H), (tx * 1.2 * H, (0.26 - tl * 0.5) * H, -0.078 * H),
                  (tx * 1.5 * H, (0.26 - tl) * H, -0.080 * H)], [0.018 * H, 0.013 * H, 0.005 * H], 8,
             mat, shroud, col=(0.72, 0.72, 0.92), weights={'cape': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')


def wraith_bones():
    H = 134.0
    L = hu_layout(H, hip=0.50, knee=0.28, ankle=0.055, shoulder=0.75, shoulder_x=0.092,
                  elbow_y=0.600, elbow_x=0.104, elbow_z=-0.008, wrist_y=0.462, wrist_x=0.112, wrist_z=0.016,
                  head_base=0.862, head_top=0.985, neck_top=0.808)
    bones = [b for b in humanoid_bones(L, H, cape=False) if not b[0].startswith(('thigh_', 'shin_', 'foot_'))]
    bones.append(('cape', (0, 0.740 * H, -0.050 * H), (0, 0.100 * H, -0.080 * H), 'chest'))
    return bones


# =====================================================================
#  LICH (h 149) -- crowned undead sorcerer-king with a violet orb staff
# =====================================================================
def build_lich(hb):
    H = 149.0
    L = hu_layout(H, hip=0.50, knee=0.28, ankle=0.055, shoulder=0.75, shoulder_x=0.094,
                  elbow_y=0.600, elbow_x=0.106, elbow_z=-0.008, wrist_y=0.462, wrist_x=0.114, wrist_z=0.016,
                  head_base=0.862, head_top=0.985, neck_top=0.808)
    mat = 'EnemyBody'
    shroud = 'shroud'
    sv = (0.72, 0.66, 0.88)
    sv2 = (0.58, 0.52, 0.76)
    bone = 'bone'
    bc = (0.95, 0.94, 0.88)

    # flowing dark shroud robe (no legs) with trim hem and folds
    robe = [
        R(H, 0.060, 0.070, 0.056, 0.050, {'hips': 1.0}, 0.68, cz=-0.004),
        R(H, 0.160, 0.080, 0.064, 0.054, {'hips': 1.0}, 0.76, cz=-0.002),
        R(H, 0.300, 0.088, 0.068, 0.056, {'hips': 0.8, 'spine': 0.2}, 0.84, cz=0.0),
        R(H, 0.420, 0.090, 0.068, 0.058, {'hips': 0.6, 'spine': 0.4}, 0.88, cz=0.0),
        R(H, 0.520, 0.086, 0.066, 0.058, {'hips': 0.4, 'spine': 0.6}, 0.90, cz=0.0),
        R(H, 0.590, 0.086, 0.064, 0.056, {'spine': 1.0}, 0.92, cz=0.0),
    ]
    loft(hb, robe, 24, mat, shroud, col=sv, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=2.0)
    ring(hb, 0, 0.085 * H, -0.002 * H, 0.074 * H, 0.060 * H, 0.011 * H, 'EnemyTrim', 'trim', col=(0.98, 0.96, 0.92), weights={'hips': 1.0}, n=26, segs=8)
    ring(hb, 0, 0.150 * H, -0.002 * H, 0.078 * H, 0.064 * H, 0.006 * H, 'EnemyTrim', 'trim', col=(0.88, 0.84, 0.76), weights={'hips': 1.0}, n=26, segs=8)
    # robe folds
    for k in range(6):
        ang = -1.4 + k * 0.56
        px = math.cos(ang) * 0.086 * H
        pz = math.sin(ang) * 0.066 * H
        tube(hb, [(px * 1.12, 0.070 * H, pz * 1.12), (px * 0.92, 0.300 * H, pz * 0.92), (px * 0.86, 0.520 * H, pz * 0.86)],
             [0.006 * H, 0.008 * H, 0.008 * H], 8, mat, shroud, col=(0.80, 0.74, 0.94), weights={'hips': 0.5, 'spine': 0.5},
             ref=(1, 0, 0), cap_start=True, cap_end=True)

    # torso: ribbed skeletal chest wrapped in shroud
    torso = [
        R(H, 0.540, 0.086, 0.066, 0.058, {'spine': 0.5, 'chest': 0.5}, 0.90),
        R(H, 0.620, 0.090, 0.066, 0.058, {'spine': 0.4, 'chest': 0.6}, 0.94),
        R(H, 0.700, 0.098, 0.068, 0.058, {'chest': 1.0}, 0.98),
        R(H, 0.740, 0.092, 0.060, 0.050, {'chest': 1.0}, 0.96),
        R(H, 0.780, 0.066, 0.044, 0.040, {'chest': 0.6, 'neck': 0.4}, 0.88),
        R(H, 0.805, 0.042, 0.032, 0.030, {'neck': 1.0}, 0.84),
    ]
    loft(hb, torso, 24, mat, shroud, col=sv, weights=None, cap_bottom=False, cap_top=False, uv_u=1.0, uv_v=1.4)
    # exposed rib arcs on the chest (bone) and trim collar mantle
    for i in range(5):
        y0 = 0.655 * H + i * 0.021 * H
        for s in (-1, 1):
            pts = [(s * 0.010 * H, y0 + 0.005 * H, 0.056 * H), (s * 0.040 * H, y0 + 0.002 * H, 0.062 * H),
                   (s * 0.066 * H, y0 - 0.006 * H, 0.052 * H), (s * 0.058 * H, y0 - 0.014 * H, 0.036 * H)]
            tube(hb, pts, [0.0065 * H, 0.0065 * H, 0.006 * H, 0.0045 * H], 8, mat, bone, col=bc,
                 weights={'chest': 0.8, 'spine': 0.2}, ref=(0, 1, 0), cap_start=True, cap_end='round', uv_v=0.4)
    # sternum plate
    ball(hb, (0, 0.680 * H, 0.070 * H), 0.010 * H, 0.046 * H, 0.008 * H, mat, bone, col=bc,
         weights={'chest': 0.8, 'spine': 0.2}, segs=12, rings=5)
    # trim mantle collar across the shoulders
    ribbon(hb, (-0.100 * H, 0.752 * H, 0.048 * H), (0.100 * H, 0.752 * H, 0.048 * H), 0.026 * H, 0.026 * H, 0.006 * H,
           'EnemyTrim', 'trim', col=(1.0, 0.98, 0.94), weights={'chest': 1.0}, normal=(0, 0, 1))
    ball(hb, (0, 0.742 * H, 0.070 * H), 0.024 * H, 0.022 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(1.0, 1.0, 1.0),
         weights={'chest': 1.0}, segs=14, rings=5)
    ball(hb, (0, 0.742 * H, 0.078 * H), 0.010 * H, 0.010 * H, 0.005 * H, mat, 'glow', col=(0.74, 0.56, 1.0),
         weights={'chest': 1.0}, segs=10, rings=4)
    # trim shoulder crests
    for s in (-1, 1):
        cx = s * (L['shoulderX'] + 0.004 * H)
        cy = L['shoulderY'] + 0.010 * H
        w = {'chest': 0.4, 'upperarm_R' if s > 0 else 'upperarm_L': 0.6}
        dome = [
            {'y': cy - 0.026 * H, 'cx': cx, 'cz': 0.004 * H, 'rx': 0.030 * H, 'rz': 0.036 * H, 'rz_b': 0.032 * H, 'w': w, 'shade': 0.70},
            {'y': cy, 'cx': cx, 'cz': 0.004 * H, 'rx': 0.034 * H, 'rz': 0.040 * H, 'rz_b': 0.034 * H, 'w': w, 'shade': 0.84},
            {'y': cy + 0.016 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.028 * H, 'rz': 0.034 * H, 'rz_b': 0.030 * H, 'w': w, 'shade': 0.96},
            {'y': cy + 0.028 * H, 'cx': cx, 'cz': 0.0, 'rx': 0.016 * H, 'rz': 0.020 * H, 'rz_b': 0.020 * H, 'w': w, 'shade': 0.98},
        ]
        loft(hb, dome, 16, 'EnemyTrim', 'trim', col=(1.0, 1.0, 1.0), weights=w, cap_bottom=True, cap_top=True, uv_v=0.8)
        spike(hb, (cx, cy + 0.026 * H, 0.0), (cx + s * 0.006 * H, cy + 0.064 * H, -0.004 * H), 0.010 * H, 0.002 * H, 8,
              'EnemyTrim', 'trim', col=(0.98, 0.98, 0.98), weights=w, ref=(1, 0, 0))

    # sleeves and skeletal hands
    for s, side in ((1, 'R'), (-1, 'L')):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.0)
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        mid = ((sh[0] + el[0]) * 0.5, (sh[1] + el[1]) * 0.5, 0.0)
        tube(hb, [sh, mid, el], [(0.036 * H, 0.034 * H), (0.034 * H, 0.032 * H), (0.031 * H, 0.030 * H)], 14,
             mat, shroud, col=sv, weights=[{'chest': 0.4, 'upperarm_' + side: 0.6}, {'upperarm_' + side: 1.0},
                                           {'upperarm_' + side: 0.5, 'forearm_' + side: 0.5}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        mid2 = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        tube(hb, [el, mid2, (wr[0] - s * 0.004 * H, wr[1] + 0.018 * H, wr[2] - 0.004 * H)],
             [(0.031 * H, 0.030 * H), (0.035 * H, 0.033 * H), (0.040 * H, 0.038 * H)], 14,
             mat, shroud, col=sv2, weights=[{'upperarm_' + side: 0.25, 'forearm_' + side: 0.75}, {'forearm_' + side: 1.0},
                                            {'forearm_' + side: 0.8, 'hand_' + side: 0.2}],
             ref=(1, 0, 0), cap_start=True, cap_end=True, uv_v=0.8)
        ring(hb, wr[0] - s * 0.004 * H, wr[1] + 0.020 * H, wr[2] - 0.004 * H, 0.038 * H, 0.036 * H, 0.007 * H,
             'EnemyTrim', 'trim', col=(0.98, 0.96, 0.92), weights={'forearm_' + side: 0.8, 'hand_' + side: 0.2}, n=18, segs=8)
        pc = (wr[0] + s * 0.004 * H, wr[1] - 0.020 * H, wr[2] + 0.012 * H)
        ball(hb, pc, 0.016 * H, 0.020 * H, 0.015 * H, mat, bone, col=bc, weights={'hand_' + side: 1.0}, segs=12, rings=5)
        for fi in range(4):
            fx = pc[0] + (fi - 1.5) * 0.008 * H
            fz = pc[2] + 0.010 * H + fi * 0.002 * H
            by = pc[1] - 0.014 * H
            ln = (0.044 - fi * 0.003) * H
            if side == 'R':
                fp = [(fx, by, fz), (fx + 0.001 * H, by - ln * 0.34, fz + 0.010 * H),
                      (fx - 0.002 * H, by - ln * 0.70, fz + 0.021 * H)]
            else:
                fp = [(fx, by, fz), (fx + s * 0.004 * H, by - ln * 0.48, fz + 0.010 * H),
                      (fx + s * 0.006 * H, by - ln * 0.86, fz + 0.020 * H)]
            tube(hb, fp, [0.0056 * H, 0.0046 * H, 0.0020 * H], 8, mat, bone, col=bc,
                 weights={'hand_' + side: 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)
        tp = [(pc[0] - s * 0.006 * H, pc[1] - 0.004 * H, pc[2] + 0.014 * H),
              (pc[0] - s * 0.011 * H, pc[1] - 0.018 * H, pc[2] + 0.024 * H),
              (pc[0] - s * 0.013 * H, pc[1] - 0.032 * H, pc[2] + 0.028 * H)]
        tube(hb, tp, [0.0056 * H, 0.0044 * H, 0.0018 * H], 8, mat, bone, col=bc, weights={'hand_' + side: 1.0},
             ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.4)

    # neck and skull
    tube(hb, [(0, 0.790 * H, 0.004 * H), (0, 0.808 * H, 0.010 * H), (0, 0.862 * H, 0.014 * H)],
         [0.036 * H, 0.034 * H, 0.032 * H], 14, mat, bone, col=(0.86, 0.84, 0.80),
         weights=[{'chest': 0.5, 'neck': 0.5}, {'neck': 1.0}, {'neck': 0.4, 'head': 0.6}], ref=(1, 0, 0), cap_start=False, cap_end=False)
    hb0 = L['headBase']
    ht0 = L['headTop']
    skull_rings = [
        {'y': hb0 + 0.002 * H, 'cz': 0.014 * H, 'rx': 0.030 * H, 'rz': 0.038 * H, 'rz_b': 0.028 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.030 * H, 'cz': 0.016 * H, 'rx': 0.046 * H, 'rz': 0.054 * H, 'rz_b': 0.038 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.062 * H, 'cz': 0.012 * H, 'rx': 0.058 * H, 'rz': 0.062 * H, 'rz_b': 0.046 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.092 * H, 'cz': 0.006 * H, 'rx': 0.062 * H, 'rz': 0.064 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.020 * H, 'cz': 0.002 * H, 'rx': 0.056 * H, 'rz': 0.056 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.006 * H, 'cz': 0.0, 'rx': 0.034 * H, 'rz': 0.034 * H, 'rz_b': 0.034 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, skull_rings, 22, mat, bone, col=bc, weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=0.8)
    tube(hb, [(-0.044 * H, hb0 + 0.092 * H, 0.050 * H), (-0.018 * H, hb0 + 0.098 * H, 0.058 * H),
              (0, hb0 + 0.097 * H, 0.060 * H), (0.018 * H, hb0 + 0.098 * H, 0.058 * H),
              (0.044 * H, hb0 + 0.092 * H, 0.050 * H)], [0.007 * H, 0.009 * H, 0.009 * H, 0.009 * H, 0.007 * H], 10,
         mat, bone, col=bc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    for sx in (-0.029, 0.029):
        ball(hb, (sx * H, hb0 + 0.078 * H, 0.054 * H), 0.017 * H, 0.019 * H, 0.012 * H, mat, 'dark_cloth',
             col=(0.20, 0.14, 0.32), weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.078 * H, 0.064 * H), 0.0078 * H, 0.009 * H, 0.006 * H, mat, 'glow', col=(0.72, 0.56, 1.0),
             weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.078 * H, 0.0665 * H), 0.0034 * H, 0.004 * H, 0.0026 * H, mat, 'glow', col=(0.96, 0.92, 1.0),
             weights={'head': 1.0}, segs=8, rings=3)
    ball(hb, (0, hb0 + 0.058 * H, 0.066 * H), 0.010 * H, 0.016 * H, 0.008 * H, mat, 'dark_cloth', col=(0.20, 0.14, 0.32),
         weights={'head': 1.0}, segs=10, rings=4, rot=qrot_deg(AX_RIGHT, 12))
    for sx in (-0.036, 0.036):
        ball(hb, (sx * H, hb0 + 0.046 * H, 0.046 * H), 0.017 * H, 0.013 * H, 0.014 * H, mat, bone, col=bc,
             weights={'head': 1.0}, segs=12, rings=5)
    # jaw hanging open + teeth
    jaw_pts = [(-0.032 * H, hb0 + 0.036 * H, 0.036 * H), (-0.028 * H, hb0 + 0.010 * H, 0.046 * H),
               (-0.014 * H, hb0 - 0.010 * H, 0.056 * H), (0.0, hb0 - 0.014 * H, 0.060 * H),
               (0.014 * H, hb0 - 0.010 * H, 0.056 * H), (0.028 * H, hb0 + 0.010 * H, 0.046 * H),
               (0.032 * H, hb0 + 0.036 * H, 0.036 * H)]
    tube(hb, jaw_pts, [0.008 * H, 0.010 * H, 0.011 * H, 0.012 * H, 0.011 * H, 0.010 * H, 0.008 * H], 10,
         mat, bone, col=bc, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.4)
    ball(hb, (0, hb0 - 0.004 * H, 0.064 * H), 0.019 * H, 0.010 * H, 0.008 * H, mat, 'dark_cloth', col=(0.20, 0.14, 0.32),
         weights={'head': 1.0}, segs=12, rings=4)
    for ti in range(6):
        tx = (ti - 2.5) * 0.0095 * H
        ty = hb0 + 0.016 * H - abs(ti - 2.5) * 0.0012 * H
        tz = 0.060 * H - abs(ti - 2.5) * 0.002 * H
        spike(hb, (tx, ty, tz), (tx, ty + 0.009 * H, tz - 0.002 * H), 0.004 * H, 0.0016 * H, 7, mat, bone, col=(0.99, 0.96, 0.86),
              weights={'head': 1.0})
        spike(hb, (tx, ty - 0.002 * H, tz + 0.003 * H), (tx, ty - 0.008 * H, tz + 0.002 * H), 0.0038 * H, 0.0016 * H, 7, mat, bone,
              col=(0.96, 0.94, 0.84), weights={'head': 1.0})

    # glowing crown (trim -> boss tint) with tall spikes and gem
    crown = [
        {'y': hb0 + 0.058 * H, 'cz': 0.008 * H, 'rx': 0.066 * H, 'rz': 0.068 * H, 'rz_b': 0.054 * H, 'w': {'head': 1.0}, 'shade': 0.72},
        {'y': hb0 + 0.080 * H, 'cz': 0.010 * H, 'rx': 0.068 * H, 'rz': 0.070 * H, 'rz_b': 0.056 * H, 'w': {'head': 1.0}, 'shade': 0.86},
        {'y': hb0 + 0.104 * H, 'cz': 0.006 * H, 'rx': 0.066 * H, 'rz': 0.066 * H, 'rz_b': 0.058 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 - 0.004 * H, 'cz': 0.002 * H, 'rx': 0.050 * H, 'rz': 0.050 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 + 0.006 * H, 'cz': 0.0, 'rx': 0.030 * H, 'rz': 0.030 * H, 'rz_b': 0.030 * H, 'w': {'head': 1.0}, 'shade': 0.92},
    ]
    loft(hb, crown, 22, 'EnemyTrim', 'trim', col=(1.0, 0.98, 0.92), weights={'head': 1.0}, cap_bottom=True, cap_top=True, uv_v=0.9)
    ring(hb, 0, hb0 + 0.058 * H, 0.008 * H, 0.068 * H, 0.070 * H, 0.009 * H, mat, 'metal', col=(0.62, 0.56, 0.48),
         weights={'head': 1.0}, n=22, segs=8)
    for sx, hgt in ((0.0, 0.070), (-0.040, 0.048), (0.040, 0.048), (-0.058, 0.032), (0.058, 0.032)):
        base = (sx * H, hb0 + 0.100 * H + (0.008 * H if abs(sx) > 0.02 else 0.0), -0.020 * H)
        tip = (sx * 1.1 * H, base[1] + hgt * H, -0.026 * H)
        spike(hb, base, tip, 0.012 * H, 0.002 * H, 8, 'EnemyTrim', 'trim', col=(1.0, 1.0, 0.96), weights={'head': 1.0}, ref=(1, 0, 0))
    ball(hb, (0, hb0 + 0.098 * H, 0.072 * H), 0.015 * H, 0.015 * H, 0.007 * H, mat, 'glow', col=(0.74, 0.56, 1.0),
         weights={'head': 1.0}, segs=10, rings=4)
    ball(hb, (0, hb0 + 0.098 * H, 0.076 * H), 0.006 * H, 0.006 * H, 0.003 * H, mat, 'glow', col=(0.98, 0.94, 1.0),
         weights={'head': 1.0}, segs=8, rings=3)

    # tattered shroud cape behind the shoulders (cape bone)
    cape_rings = [
        R(H, 0.140, 0.050, 0.008, 0.008, {'cape': 1.0}, 0.60, cz=-0.074),
        R(H, 0.280, 0.062, 0.010, 0.010, {'cape': 1.0}, 0.70, cz=-0.080),
        R(H, 0.420, 0.078, 0.012, 0.012, {'cape': 1.0}, 0.80, cz=-0.074),
        R(H, 0.560, 0.086, 0.014, 0.014, {'cape': 0.7, 'chest': 0.3}, 0.88, cz=-0.068),
        R(H, 0.680, 0.098, 0.016, 0.016, {'cape': 0.3, 'chest': 0.7}, 0.94, cz=-0.060),
        R(H, 0.760, 0.092, 0.016, 0.016, {'chest': 1.0}, 0.96, cz=-0.048),
    ]
    loft(hb, cape_rings, 18, mat, shroud, col=sv2, weights=None, cap_bottom=False, cap_top=True, uv_v=1.4)
    for tx, tl in ((-0.048, 0.11), (0.0, 0.08), (0.050, 0.13)):
        tube(hb, [(tx * H, 0.28 * H, -0.078 * H), (tx * 1.2 * H, (0.28 - tl * 0.5) * H, -0.082 * H),
                  (tx * 1.5 * H, (0.28 - tl) * H, -0.084 * H)], [0.018 * H, 0.013 * H, 0.005 * H], 8,
             mat, shroud, col=sv2, weights={'cape': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')

    # ---- ornate soul staff with violet orb in the right hand ----
    sx0 = 0.148 * H
    sz0 = 0.036 * H
    tube(hb, [(sx0, 0.050 * H, sz0 + 0.002 * H), (sx0 - 0.003 * H, 0.46 * H, sz0), (sx0 + 0.002 * H, 0.80 * H, sz0),
              (sx0 + 0.004 * H, 1.030 * H, sz0)], [0.016 * H, 0.017 * H, 0.016 * H, 0.019 * H], 12,
         mat, 'wood', col=(0.52, 0.40, 0.50), weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end=True, uv_v=1.3)
    for gy, gr in ((0.10, 0.017), (0.26, 0.018), (0.42, 0.019), (0.60, 0.020), (0.76, 0.019)):
        ring(hb, sx0, gy * H, sz0, gr * H, gr * H, 0.006 * H, 'EnemyTrim', 'trim', col=(0.98, 0.96, 0.90),
             weights={'hand_R': 1.0}, n=14, segs=8)
    ring(hb, sx0, 0.46 * H, sz0, 0.021 * H, 0.021 * H, 0.008 * H, mat, 'leather', col=(0.56, 0.44, 0.44),
         weights={'hand_R': 1.0}, n=14, segs=8)
    # bottom finial and top cradle prongs
    ball(hb, (sx0, 0.048 * H, sz0), 0.024 * H, 0.022 * H, 0.024 * H, 'EnemyTrim', 'trim', col=(0.96, 0.92, 0.84),
         weights={'hand_R': 1.0}, segs=12, rings=5)
    for ang in (-0.7, 0.7, 2.4, 3.8):
        bx = sx0 + math.cos(ang) * 0.016 * H
        bz = sz0 + math.sin(ang) * 0.016 * H
        tube(hb, [(bx, 0.99 * H, bz), (bx + math.cos(ang) * 0.020 * H, 1.03 * H, bz + math.sin(ang) * 0.020 * H),
                  (bx + math.cos(ang) * 0.026 * H, 1.09 * H, bz + math.sin(ang) * 0.026 * H)],
             [0.008 * H, 0.0065 * H, 0.0025 * H], 8, 'EnemyTrim', 'trim', col=(0.98, 0.96, 0.90), weights={'hand_R': 1.0},
             ref=(1, 0, 0), cap_start=True, cap_end='round')
    # violet orb + inner highlight + halo ring
    ball(hb, (sx0, 1.055 * H, sz0), 0.030 * H, 0.032 * H, 0.030 * H, mat, 'glow', col=(0.66, 0.48, 1.0),
         weights={'hand_R': 1.0}, segs=18, rings=8)
    ball(hb, (sx0 - 0.008 * H, 1.068 * H, sz0 + 0.014 * H), 0.010 * H, 0.010 * H, 0.010 * H, mat, 'glow',
         col=(0.96, 0.90, 1.0), weights={'hand_R': 1.0}, segs=10, rings=4)
    ring(hb, sx0, 1.055 * H, sz0, 0.036 * H, 0.036 * H, 0.004 * H, 'EnemyTrim', 'trim', col=(0.98, 0.96, 0.92),
         weights={'hand_R': 1.0}, n=18, segs=6)
    # floating shards around the orb
    for k in range(3):
        ang = k * TAU / 3 + 0.6
        bx = sx0 + math.cos(ang) * 0.042 * H
        bz = sz0 + math.sin(ang) * 0.042 * H
        ball(hb, (bx, 1.055 * H + (k - 1) * 0.010 * H, bz), 0.006 * H, 0.008 * H, 0.006 * H, mat, 'glow',
             col=(0.80, 0.70, 1.0), weights={'hand_R': 1.0}, segs=8, rings=3)


def lich_bones():
    H = 149.0
    L = hu_layout(H, hip=0.50, knee=0.28, ankle=0.055, shoulder=0.75, shoulder_x=0.094,
                  elbow_y=0.600, elbow_x=0.106, elbow_z=-0.008, wrist_y=0.462, wrist_x=0.114, wrist_z=0.016,
                  head_base=0.862, head_top=0.985, neck_top=0.808)
    bones = [b for b in humanoid_bones(L, H, cape=False) if not b[0].startswith(('thigh_', 'shin_', 'foot_'))]
    bones.append(('cape', (0, 0.740 * H, -0.050 * H), (0, 0.130 * H, -0.080 * H), 'chest'))
    return bones


# =====================================================================
#  ELDER TREANT (h 285) -- ancient bark-and-leaf forest colossus
# =====================================================================
def build_elder_treant(hb):
    H = 285.0
    L = hu_layout(H, hip=0.44, knee=0.25, ankle=0.050, hip_x=0.075, knee_x=0.088, ankle_x=0.082, knee_z=0.020,
                  shoulder=0.700, shoulder_x=0.130, elbow_y=0.555, elbow_x=0.150, elbow_z=-0.012,
                  wrist_y=0.405, wrist_x=0.155, wrist_z=0.026, head_base=0.800, head_top=0.950, neck_top=0.760,
                  torso_hip=0.100, torso_waist=0.094, torso_chest=0.130, torso_sh=0.140, torso_depth=0.080)
    mat = 'EnemyBody'
    bark = 'wood'
    bc = (0.86, 0.80, 0.68)
    bc2 = (0.74, 0.66, 0.54)
    moss = (0.64, 0.82, 0.48)
    leaf = 'leaf'

    # trunk: broad bark column with flared root base
    trunk = [
        R(H, 0.280, 0.080, 0.066, 0.060, {'hips': 1.0}, 0.80),
        R(H, 0.340, 0.090, 0.074, 0.066, {'hips': 0.8, 'spine': 0.2}, 0.86),
        R(H, 0.420, 0.094, 0.076, 0.066, {'hips': 0.4, 'spine': 0.6}, 0.90),
        R(H, 0.520, 0.094, 0.074, 0.066, {'spine': 1.0}, 0.92),
        R(H, 0.610, 0.098, 0.074, 0.066, {'spine': 0.5, 'chest': 0.5}, 0.95),
        R(H, 0.680, 0.106, 0.074, 0.066, {'chest': 1.0}, 0.98),
        R(H, 0.720, 0.100, 0.066, 0.058, {'chest': 1.0}, 0.96),
        R(H, 0.750, 0.076, 0.052, 0.046, {'chest': 0.6, 'neck': 0.4}, 0.90),
        R(H, 0.780, 0.058, 0.044, 0.040, {'neck': 1.0}, 0.86),
    ]
    loft(hb, trunk, 26, mat, bark, col=bc, weights=None, cap_bottom=False, cap_top=False, uv_u=1.2, uv_v=2.4)
    # bark ridge tubes running up the trunk (deep relief)
    for k in range(7):
        ang = k * TAU / 7 + 0.3
        rx = 0.094 * H
        rz = 0.074 * H
        pts = []
        for fi, fy in enumerate((0.30, 0.40, 0.50, 0.60, 0.70)):
            sc = 0.92 if fy < 0.5 else (1.06 if fy < 0.68 else 0.86)
            pts.append((math.cos(ang + fi * 0.07) * rx * sc, fy * H, math.sin(ang + fi * 0.07) * rz * sc))
        tube(hb, pts, [0.010 * H, 0.012 * H, 0.012 * H, 0.012 * H, 0.010 * H], 8, mat, bark, col=bc2,
             weights={'hips': 0.5, 'spine': 0.5} if k < 3 else {'spine': 0.4, 'chest': 0.6}, ref=(1, 0, 0),
             cap_start=True, cap_end=True, uv_v=1.2)
    # moss cushions on the trunk and back
    for mx, my, mz, mr in ((-0.060, 0.560, -0.060, 0.046), (0.064, 0.440, -0.050, 0.040), (0.0, 0.630, -0.062, 0.050),
                            (-0.050, 0.350, 0.050, 0.034), (0.070, 0.610, 0.040, 0.034)):
        ball(hb, (mx * H, my * H, mz * H), mr * H, mr * H * 0.7, mr * H * 0.55, mat, leaf, col=moss,
             weights={'spine': 0.6, 'chest': 0.4} if my > 0.5 else {'hips': 0.6, 'spine': 0.4}, segs=14, rings=5)
    # trim carved rune medallion on the chest with glow centre (boss rank accent)
    ball(hb, (0, 0.660 * H, 0.072 * H), 0.038 * H, 0.038 * H, 0.014 * H, 'EnemyTrim', 'trim', col=(0.98, 0.94, 0.86),
         weights={'chest': 0.8, 'spine': 0.2}, segs=16, rings=5)
    ball(hb, (0, 0.660 * H, 0.082 * H), 0.017 * H, 0.017 * H, 0.008 * H, mat, 'glow', col=(0.80, 1.0, 0.66),
         weights={'chest': 0.8, 'spine': 0.2}, segs=12, rings=4)
    # trim vine belt around the waist
    ring(hb, 0, 0.450 * H, 0.0, 0.096 * H, 0.076 * H, 0.013 * H, 'EnemyTrim', 'trim', col=(0.96, 0.90, 0.80),
         weights={'hips': 0.6, 'spine': 0.4}, n=26, segs=8)

    # neck and carved wooden head
    tube(hb, [(0, 0.760 * H, 0.004 * H), (0, 0.800 * H, 0.010 * H)], [0.056 * H, 0.052 * H], 16, mat, bark, col=bc2,
         weights={'neck': 1.0}, ref=(1, 0, 0), cap_start=False, cap_end=False)
    hb0 = L['headBase']
    ht0 = L['headTop']
    head_rings = [
        {'y': hb0 - 0.010 * H, 'cz': 0.014 * H, 'rx': 0.050 * H, 'rz': 0.050 * H, 'rz_b': 0.040 * H, 'w': {'head': 1.0}, 'shade': 0.82},
        {'y': hb0 + 0.020 * H, 'cz': 0.016 * H, 'rx': 0.066 * H, 'rz': 0.066 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.90},
        {'y': hb0 + 0.060 * H, 'cz': 0.012 * H, 'rx': 0.078 * H, 'rz': 0.078 * H, 'rz_b': 0.060 * H, 'w': {'head': 1.0}, 'shade': 0.95},
        {'y': hb0 + 0.100 * H, 'cz': 0.006 * H, 'rx': 0.074 * H, 'rz': 0.072 * H, 'rz_b': 0.062 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.020 * H, 'cz': 0.002 * H, 'rx': 0.062 * H, 'rz': 0.060 * H, 'rz_b': 0.058 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': ht0 + 0.006 * H, 'cz': 0.0, 'rx': 0.036 * H, 'rz': 0.036 * H, 'rz_b': 0.036 * H, 'w': {'head': 1.0}, 'shade': 0.88},
    ]
    loft(hb, head_rings, 24, mat, bark, col=(0.92, 0.86, 0.72), weights={'head': 1.0}, cap_bottom=False, cap_top=True, uv_v=1.0)
    # heavy bark brow ridge
    tube(hb, [(-0.062 * H, hb0 + 0.104 * H, 0.050 * H), (-0.026 * H, hb0 + 0.114 * H, 0.062 * H),
              (0, hb0 + 0.112 * H, 0.066 * H), (0.026 * H, hb0 + 0.114 * H, 0.062 * H),
              (0.062 * H, hb0 + 0.104 * H, 0.050 * H)], [0.009 * H, 0.013 * H, 0.013 * H, 0.013 * H, 0.009 * H], 10,
         mat, bark, col=bc2, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # eye sockets + glowing forest-green eyes
    for sx in (-0.036, 0.036):
        ball(hb, (sx * H, hb0 + 0.086 * H, 0.056 * H), 0.020 * H, 0.022 * H, 0.012 * H, mat, bark, col=(0.30, 0.26, 0.20),
             weights={'head': 1.0}, segs=12, rings=5)
        ball(hb, (sx * H, hb0 + 0.086 * H, 0.066 * H), 0.011 * H, 0.012 * H, 0.007 * H, mat, 'glow', col=(0.74, 1.0, 0.62),
             weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (sx * H, hb0 + 0.086 * H, 0.069 * H), 0.005 * H, 0.0055 * H, 0.003 * H, mat, 'glow', col=(0.96, 1.0, 0.88),
             weights={'head': 1.0}, segs=8, rings=3)
        # mossy eyebrow tuft
        ball(hb, (sx * H, hb0 + 0.104 * H, 0.062 * H), 0.022 * H, 0.010 * H, 0.012 * H, mat, leaf, col=moss,
             weights={'head': 1.0}, segs=12, rings=4)
    # carved nose / knot
    tube(hb, [(0, hb0 + 0.092 * H, 0.068 * H), (0, hb0 + 0.066 * H, 0.080 * H), (0.005 * H, hb0 + 0.046 * H, 0.088 * H),
              (0, hb0 + 0.038 * H, 0.084 * H)], [(0.007 * H, 0.006 * H), (0.010 * H, 0.008 * H), (0.013 * H, 0.011 * H), (0.009 * H, 0.009 * H)],
         10, mat, bark, col=bc2, weights={'head': 1.0}, ref=(1, 0, 0), cap_start='round', cap_end='round')
    # mouth hollow and bark lip
    ball(hb, (0, hb0 + 0.028 * H, 0.074 * H), 0.030 * H, 0.014 * H, 0.010 * H, mat, bark, col=(0.24, 0.20, 0.14),
         weights={'head': 1.0}, segs=14, rings=4)
    tube(hb, [(-0.030 * H, hb0 + 0.040 * H, 0.070 * H), (-0.016 * H, hb0 + 0.018 * H, 0.082 * H),
              (0, hb0 + 0.012 * H, 0.086 * H), (0.016 * H, hb0 + 0.018 * H, 0.082 * H),
              (0.030 * H, hb0 + 0.040 * H, 0.070 * H)], [0.007 * H, 0.008 * H, 0.008 * H, 0.008 * H, 0.007 * H], 10,
         mat, bark, col=bc2, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # leaf beard hanging from the jaw
    for k, (bx, by, bz, ln) in enumerate(((-0.030, hb0 / H - 0.004, 0.060, 0.070), (0.0, hb0 / H - 0.008, 0.072, 0.095),
                                         (0.030, hb0 / H - 0.004, 0.060, 0.075))):
        tube(hb, [(bx * H, by * H, bz * H), (bx * 1.1 * H, (by - ln * 0.45) * H, (bz + 0.010) * H),
                  (bx * 1.2 * H, (by - ln) * H, (bz + 0.012) * H)], [0.020 * H, 0.016 * H, 0.006 * H], 10,
             mat, leaf, col=(0.72, 0.92, 0.56), weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')
    ball(hb, (0, hb0 - 0.002 * H, 0.060 * H), 0.032 * H, 0.018 * H, 0.020 * H, mat, leaf, col=(0.68, 0.88, 0.52),
         weights={'head': 1.0}, segs=14, rings=5)

    # ---- canopy: a crown of layered leaf clusters on the head and shoulders ----
    canopy_w = {'head': 0.75, 'neck': 0.25}
    for k, (cx, cy, cz, rx, ry, rz, colr) in enumerate((
            (0.0, 1.000, 0.000, 0.085, 0.070, 0.080, (0.70, 0.90, 0.52)),
            (-0.085, 0.965, 0.010, 0.060, 0.052, 0.062, (0.62, 0.86, 0.48)),
            (0.085, 0.965, 0.010, 0.060, 0.052, 0.062, (0.66, 0.88, 0.50)),
            (-0.040, 0.950, -0.062, 0.055, 0.048, 0.058, (0.58, 0.80, 0.44)),
            (0.045, 0.945, -0.060, 0.052, 0.045, 0.055, (0.62, 0.84, 0.46)),
            (0.0, 0.930, 0.070, 0.050, 0.042, 0.050, (0.74, 0.94, 0.56)))):
        ball(hb, (cx * H, cy * H, cz * H), rx * H, ry * H, rz * H, mat, leaf, col=colr, weights=canopy_w, segs=18, rings=8)
    # twig supports under the canopy and trim crown ring
    for k in range(5):
        ang = k * TAU / 5 + 0.3
        bx = math.cos(ang) * 0.060 * H
        bz = math.sin(ang) * 0.052 * H
        tube(hb, [(bx * 0.6, 0.955 * H, bz * 0.6), (bx, 1.020 * H, bz), (bx * 1.2, 1.050 * H, bz * 1.2)],
             [0.011 * H, 0.008 * H, 0.004 * H], 8, mat, bark, col=bc2, weights=canopy_w, ref=(1, 0, 0),
             cap_start=True, cap_end='round')
    ring(hb, 0, 0.978 * H, 0.0, 0.076 * H, 0.070 * H, 0.010 * H, 'EnemyTrim', 'trim', col=(0.96, 0.92, 0.82),
         weights=canopy_w, n=20, segs=8, ry=0.0)
    # glowing blossoms / spirit lights nestled in the canopy
    for k, (gx, gy, gz) in enumerate(((-0.030, 1.030, 0.020), (0.034, 1.012, -0.020), (0.0, 0.995, -0.045))):
        ball(hb, (gx * H, gy * H, gz * H), 0.012 * H, 0.012 * H, 0.012 * H, mat, 'glow', col=(0.92, 1.0, 0.62),
             weights=canopy_w, segs=10, rings=4)

    # ---- arms: heavy bark boughs with leaf tufts, mossy elbows, twig fingers ----
    for s, side in ((1, 'R'), (-1, 'L')):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.0)
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        sw = {'chest': 0.4, 'upperarm_' + side: 0.6}
        ball(hb, sh, 0.048 * H, 0.044 * H, 0.050 * H, mat, bark, col=bc, weights=sw, segs=16, rings=6)
        ball(hb, (sh[0], sh[1] + 0.026 * H, sh[2] + 0.004 * H), 0.036 * H, 0.022 * H, 0.040 * H, mat, leaf, col=moss,
             weights=sw, segs=14, rings=5)
        mid = ((sh[0] + el[0]) * 0.5, (sh[1] + el[1]) * 0.5, 0.0)
        tube(hb, [sh, mid, el], [(0.042 * H, 0.042 * H), (0.038 * H, 0.038 * H), (0.034 * H, 0.034 * H)], 16, mat, bark, col=bc,
             weights=[{'chest': 0.35, 'upperarm_' + side: 0.65}, {'upperarm_' + side: 1.0},
                      {'upperarm_' + side: 0.55, 'forearm_' + side: 0.45}], ref=(1, 0, 0), uv_v=1.0)
        ball(hb, el, 0.040 * H, 0.038 * H, 0.040 * H, mat, bark, col=bc2,
             weights={'upperarm_' + side: 0.45, 'forearm_' + side: 0.55}, segs=14, rings=5)
        ball(hb, (el[0], el[1], el[2] + 0.024 * H), 0.026 * H, 0.018 * H, 0.022 * H, mat, leaf, col=moss,
             weights={'upperarm_' + side: 0.5, 'forearm_' + side: 0.5}, segs=12, rings=4)
        mid2 = ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5)
        tube(hb, [el, mid2, wr], [(0.036 * H, 0.036 * H), (0.032 * H, 0.032 * H), (0.030 * H, 0.030 * H)], 16, mat, bark, col=bc2,
             weights=[{'upperarm_' + side: 0.2, 'forearm_' + side: 0.8}, {'forearm_' + side: 1.0},
                      {'forearm_' + side: 0.75, 'hand_' + side: 0.25}], ref=(1, 0, 0), uv_v=1.0)
        ball(hb, wr, 0.034 * H, 0.032 * H, 0.034 * H, mat, bark, col=bc,
             weights={'forearm_' + side: 0.5, 'hand_' + side: 0.5}, segs=14, rings=5)
        # trim wrist band (rank accent)
        ring(hb, wr[0], wr[1] + 0.004 * H, wr[2], 0.034 * H, 0.034 * H, 0.008 * H, 'EnemyTrim', 'trim', col=(0.96, 0.92, 0.84),
             weights={'forearm_' + side: 0.6, 'hand_' + side: 0.4}, n=16, segs=8)
        # hand: bark palm + twig fingers
        pc = (wr[0] + s * 0.006 * H, wr[1] - 0.030 * H, wr[2] + 0.016 * H)
        ball(hb, pc, 0.028 * H, 0.036 * H, 0.026 * H, mat, bark, col=bc, weights={'hand_' + side: 1.0}, segs=14, rings=6)
        for fi in range(4):
            fx = pc[0] + (fi - 1.5) * 0.012 * H
            fz = pc[2] + 0.014 * H + fi * 0.003 * H
            by = pc[1] - 0.022 * H
            ln = (0.050 - fi * 0.004) * H
            fp = [(fx, by, fz), (fx + s * 0.003 * H, by - ln * 0.45, fz + 0.012 * H),
                  (fx + s * 0.005 * H, by - ln * 0.84, fz + 0.022 * H)]
            tube(hb, fp, [0.0085 * H, 0.007 * H, 0.0035 * H], 8, mat, bark, col=bc2, weights={'hand_' + side: 1.0},
                 ref=(1, 0, 0), cap_start=True, cap_end='round', uv_v=0.5)
        # leaf tufts along the forearm
        for k, fz in enumerate((0.30, 0.62)):
            px = el[0] + (wr[0] - el[0]) * fz
            py = el[1] + (wr[1] - el[1]) * fz
            pz = el[2] + (wr[2] - el[2]) * fz
            ball(hb, (px + s * 0.010 * H, py + 0.014 * H, pz + 0.012 * H), 0.030 * H, 0.022 * H, 0.028 * H, mat, leaf,
                 col=(0.68, 0.90, 0.52) if k == 0 else (0.60, 0.84, 0.46), weights={'forearm_' + side: 1.0}, segs=14, rings=5)
        # hanging vine from the elbow
        tube(hb, [(el[0] + s * 0.006 * H, el[1] - 0.010 * H, el[2] - 0.008 * H),
                  (el[0] + s * 0.012 * H, el[1] - 0.070 * H, el[2] - 0.014 * H),
                  (el[0] + s * 0.010 * H, el[1] - 0.130 * H, el[2] - 0.018 * H)],
             [0.008 * H, 0.006 * H, 0.0025 * H], 8, mat, leaf, col=(0.58, 0.80, 0.44), weights={'upperarm_' + side: 0.4, 'forearm_' + side: 0.6},
             ref=(1, 0, 0), cap_start=True, cap_end='round')

    # ---- root legs: bark trunks with mossy knees and splayed roots for feet ----
    for side, s in (('R', 1), ('L', -1)):
        hip = (s * L['hipX'], L['hipY'], 0.0)
        kn = (s * L['kneeX'], L['kneeY'], L['kneeZ'])
        an = (s * L['ankleX'], L['ankleY'], 0.004 * H)
        ball(hb, hip, 0.044 * H, 0.042 * H, 0.044 * H, mat, bark, col=bc,
             weights={'hips': 0.55, 'thigh_' + side: 0.45}, segs=16, rings=6)
        midt = ((hip[0] + kn[0]) * 0.5, (hip[1] + kn[1]) * 0.5, L['kneeZ'] * 0.4)
        tube(hb, [hip, midt, kn], [(0.046 * H, 0.046 * H), (0.042 * H, 0.042 * H), (0.038 * H, 0.038 * H)], 18, mat, bark, col=bc,
             weights=[{'hips': 0.4, 'thigh_' + side: 0.6}, {'thigh_' + side: 1.0}, {'thigh_' + side: 0.6, 'shin_' + side: 0.4}],
             uv_v=1.0)
        ball(hb, kn, 0.040 * H, 0.038 * H, 0.040 * H, mat, bark, col=bc2,
             weights={'thigh_' + side: 0.45, 'shin_' + side: 0.55}, segs=14, rings=5)
        ball(hb, (kn[0], kn[1] + 0.004 * H, kn[2] + 0.030 * H), 0.028 * H, 0.018 * H, 0.022 * H, mat, leaf, col=moss,
             weights={'thigh_' + side: 0.3, 'shin_' + side: 0.7}, segs=12, rings=4)
        mids = ((kn[0] + an[0]) * 0.5, (kn[1] + an[1]) * 0.5, (kn[2] + an[2]) * 0.5)
        tube(hb, [kn, mids, an], [(0.040 * H, 0.040 * H), (0.034 * H, 0.034 * H), (0.036 * H, 0.036 * H)], 16, mat, bark, col=bc2,
             weights=[{'thigh_' + side: 0.35, 'shin_' + side: 0.65}, {'shin_' + side: 1.0}, {'shin_' + side: 0.7, 'foot_' + side: 0.3}],
             uv_v=1.0)
        ball(hb, an, 0.036 * H, 0.034 * H, 0.036 * H, mat, bark, col=bc,
             weights={'shin_' + side: 0.5, 'foot_' + side: 0.5}, segs=14, rings=5)
        foot_block(hb, an[0], an[2] + 0.020 * H, 0.042 * H, 0.062 * H, 0.050 * H, mat, bark, bc2, {'foot_' + side: 1.0}, segs=16, toe=1.1)
        # splayed roots
        for ri in range(4):
            ang = (ri - 1.5) * 0.72
            rx = an[0] + math.sin(ang) * 0.036 * H
            rz = an[2] + 0.030 * H + math.cos(ang) * 0.030 * H
            spike(hb, (rx, 0.026 * H, rz), (rx + math.sin(ang) * 0.050 * H, 0.003 * H, rz + math.cos(ang) * 0.044 * H),
                  0.012 * H, 0.003 * H, 8, mat, bark, col=bc2, weights={'foot_' + side: 1.0}, ref=(1, 0, 0))
        ring(hb, mids[0], mids[1], mids[2], 0.036 * H, 0.034 * H, 0.008 * H, 'EnemyTrim', 'trim', col=(0.96, 0.90, 0.80),
             weights={'shin_' + side: 1.0}, n=18, segs=8)


def elder_treant_bones():
    H = 285.0
    L = hu_layout(H, hip=0.44, knee=0.25, ankle=0.050, hip_x=0.075, knee_x=0.088, ankle_x=0.082, knee_z=0.020,
                  shoulder=0.700, shoulder_x=0.130, elbow_y=0.555, elbow_x=0.150, elbow_z=-0.012,
                  wrist_y=0.405, wrist_x=0.155, wrist_z=0.026, head_base=0.800, head_top=0.950, neck_top=0.760,
                  torso_hip=0.100, torso_waist=0.094, torso_chest=0.130, torso_sh=0.140, torso_depth=0.080)
    bones = humanoid_bones(L, H, cape=False)
    bones.append(('canopy', (0, 0.930 * H, 0.0), (0, 1.040 * H, 0.0), 'head'))
    return bones


# =====================================================================
#  WOLF MATRIARCH (h 124) -- giant shaggy pack-leader wolf, four-legged
# =====================================================================
def build_wolf_matriarch(hb):
    H = 124.0
    mat = 'EnemyBody'
    fur = 'fur'
    fc = (0.88, 0.80, 0.70)
    fc2 = (0.70, 0.62, 0.52)
    fc3 = (0.98, 0.94, 0.84)
    fc4 = (0.52, 0.46, 0.40)
    wb = {'hips': 0.55, 'chest': 0.45}
    wc = {'chest': 0.7, 'hips': 0.3}
    wn = {'chest': 0.4, 'neck': 0.6}

    # ---- torso: barrel chest, mid flank, rump ----
    ball(hb, (0, 0.570 * H, 0.075 * H), 0.098 * H, 0.092 * H, 0.125 * H, mat, fur, fc, wc, segs=20, rings=9)
    ball(hb, (0, 0.578 * H, -0.020 * H), 0.094 * H, 0.084 * H, 0.105 * H, mat, fur, fc, wb, segs=20, rings=9)
    ball(hb, (0, 0.568 * H, -0.100 * H), 0.088 * H, 0.080 * H, 0.088 * H, mat, fur, fc, {'hips': 0.8, 'chest': 0.2}, segs=18, rings=8)
    for s in (-1, 1):
        ball(hb, (s * 0.072 * H, 0.625 * H, 0.070 * H), 0.052 * H, 0.058 * H, 0.072 * H, mat, fur, fc2,
             {'chest': 0.7, 'hips': 0.3}, segs=16, rings=7)
        # haunch bulge over the hind leg
        ball(hb, (s * 0.072 * H, 0.535 * H, -0.100 * H), 0.058 * H, 0.072 * H, 0.070 * H, mat, fur, fc,
             {'hips': 0.7, 'chest': 0.3}, segs=16, rings=7)
    # belly fur tufts
    for k, bz in enumerate((0.06, -0.02, -0.09)):
        ball(hb, (0, 0.505 * H, bz * H), 0.058 * H, 0.030 * H, 0.050 * H, mat, fur, fc3,
             {'hips': 0.5, 'chest': 0.5}, segs=14, rings=5)
    # dorsal ridge tube
    tube(hb, [(0, 0.650 * H, 0.105 * H), (0, 0.660 * H, 0.010 * H), (0, 0.642 * H, -0.105 * H)],
         [(0.024 * H, 0.022 * H), (0.026 * H, 0.024 * H), (0.020 * H, 0.018 * H)], 10, mat, fur, fc2,
         weights=[{'chest': 0.7, 'neck': 0.3}, {'chest': 0.5, 'hips': 0.5}, {'hips': 1.0}], ref=(1, 0, 0),
         cap_start='round', cap_end='round')
    # shaggy mane: layered fur tufts along the shoulders and nape
    for k, (mx, my, mz, mr, colr) in enumerate((
            (-0.045, 0.672, 0.150, 0.036, fc3), (0.045, 0.672, 0.150, 0.036, fc3),
            (-0.035, 0.680, 0.095, 0.040, fc3), (0.035, 0.680, 0.095, 0.040, fc3),
            (0.0, 0.690, 0.130, 0.042, fc3), (-0.062, 0.650, 0.040, 0.036, fc2),
            (0.062, 0.650, 0.040, 0.036, fc2), (0.0, 0.665, 0.020, 0.038, fc2))):
        ball(hb, (mx * H, my * H, mz * H), mr * H, mr * H * 1.18, mr * H * 1.05, mat, fur, colr,
             {'chest': 0.75, 'neck': 0.25}, segs=14, rings=6)

    # ---- neck ----
    tube(hb, [(0, 0.618 * H, 0.120 * H), (0, 0.640 * H, 0.170 * H), (0, 0.690 * H, 0.220 * H), (0, 0.715 * H, 0.250 * H)],
         [(0.064 * H, 0.062 * H), (0.060 * H, 0.058 * H), (0.054 * H, 0.052 * H), (0.046 * H, 0.044 * H)], 16,
         mat, fur, fc, weights=[{'chest': 0.6, 'neck': 0.4}, {'neck': 0.8, 'chest': 0.2}, {'neck': 1.0},
                                {'neck': 0.6, 'head': 0.4}], uv_v=0.7)
    # chest ruff (pale fur bib)
    ball(hb, (0, 0.505 * H, 0.135 * H), 0.052 * H, 0.062 * H, 0.052 * H, mat, fur, fc3, {'chest': 0.8, 'neck': 0.2}, segs=16, rings=7)
    for s in (-1, 1):
        ball(hb, (s * 0.045 * H, 0.535 * H, 0.150 * H), 0.034 * H, 0.045 * H, 0.040 * H, mat, fur, fc3,
             {'chest': 0.7, 'neck': 0.3}, segs=14, rings=6)
    # trim collar band and breast plate with an ice-blue gem (boss rank accent)
    ring(hb, 0, 0.636 * H, 0.168 * H, 0.066 * H, 0.075 * H, 0.011 * H, 'EnemyTrim', 'trim', col=(1.0, 0.98, 0.94),
         weights={'chest': 0.5, 'neck': 0.5}, n=20, segs=8)
    ball(hb, (0, 0.580 * H, 0.192 * H), 0.046 * H, 0.052 * H, 0.016 * H, 'EnemyTrim', 'trim', col=(1.0, 1.0, 1.0),
         weights={'chest': 1.0}, segs=16, rings=6)
    ball(hb, (0, 0.580 * H, 0.204 * H), 0.018 * H, 0.018 * H, 0.006 * H, mat, 'glow', col=(0.68, 0.88, 1.0),
         weights={'chest': 1.0}, segs=10, rings=4)
    ball(hb, (0, 0.580 * H, 0.207 * H), 0.007 * H, 0.007 * H, 0.003 * H, mat, 'glow', col=(0.96, 0.99, 1.0),
         weights={'chest': 1.0}, segs=8, rings=3)
    for s in (-1, 1):
        tube(hb, [(s * 0.038 * H, 0.605 * H, 0.182 * H), (s * 0.066 * H, 0.628 * H, 0.150 * H),
                  (s * 0.084 * H, 0.638 * H, 0.098 * H)], [0.010 * H, 0.010 * H, 0.009 * H], 8,
             'EnemyTrim', 'trim', col=(0.98, 0.96, 0.92), weights={'chest': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)

    # ---- tail (two bones, fluffy with pale tip) ----
    tube(hb, [(0, 0.572 * H, -0.132 * H), (0, 0.650 * H, -0.180 * H), (0, 0.740 * H, -0.240 * H),
              (0, 0.830 * H, -0.245 * H), (0, 0.880 * H, -0.225 * H)],
         [(0.036 * H, 0.036 * H), (0.036 * H, 0.036 * H), (0.032 * H, 0.032 * H), (0.024 * H, 0.024 * H), (0.010 * H, 0.010 * H)], 14,
         mat, fur, fc, weights=[{'hips': 1.0}, {'tail1': 1.0}, {'tail1': 0.6, 'tail2': 0.4}, {'tail2': 1.0}, {'tail2': 1.0}],
         uv_v=0.6)
    for k, (tx, ty, tz, tr, colr, wgt) in enumerate((
            (0, 0.610, -0.155, 0.040, fc3, {'tail1': 1.0}), (0, 0.690, -0.195, 0.042, fc3, {'tail1': 0.8, 'tail2': 0.2}),
            (0, 0.770, -0.245, 0.040, fc2, {'tail2': 1.0}), (0, 0.855, -0.240, 0.034, fc3, {'tail2': 1.0}),
            (0, 0.895, -0.225, 0.022, fc4, {'tail2': 1.0}))):
        ball(hb, (tx * H, ty * H, tz * H), tr * H, tr * H, tr * H * 1.1, mat, fur, colr, wgt, segs=14, rings=6)

    # ---- legs: front ----
    for side, s in (('R', 1), ('L', -1)):
        sh = (s * 0.105 * H, 0.545 * H, 0.100 * H)
        kn = (s * 0.115 * H, 0.315 * H, 0.150 * H)
        paw = (s * 0.115 * H, 0.085 * H, 0.115 * H)
        wu = {'chest': 0.3, 'fthigh_' + side: 0.7}
        ball(hb, sh, 0.052 * H, 0.058 * H, 0.062 * H, mat, fur, fc, wu, segs=16, rings=7)
        tube(hb, [sh, (s * 0.110 * H, 0.430 * H, 0.128 * H), kn],
             [(0.046 * H, 0.044 * H), (0.040 * H, 0.038 * H), (0.034 * H, 0.032 * H)], 14, mat, fur, fc2,
             weights=[wu, {'fthigh_' + side: 1.0}, {'fthigh_' + side: 0.6, 'fshin_' + side: 0.4}], uv_v=0.6)
        ball(hb, kn, 0.038 * H, 0.036 * H, 0.038 * H, mat, fur, fc, {'fthigh_' + side: 0.45, 'fshin_' + side: 0.55}, segs=14, rings=6)
        # pale feathering behind the elbow
        ball(hb, (kn[0] - s * 0.010 * H, kn[1] + 0.004 * H, kn[2] - 0.034 * H), 0.030 * H, 0.042 * H, 0.034 * H,
             mat, fur, fc3, {'fthigh_' + side: 0.4, 'fshin_' + side: 0.6}, segs=14, rings=6)
        tube(hb, [kn, (s * 0.115 * H, 0.200 * H, 0.132 * H), paw],
             [(0.032 * H, 0.032 * H), (0.026 * H, 0.026 * H), (0.024 * H, 0.024 * H)], 12, mat, fur, fc2,
             weights=[{'fthigh_' + side: 0.3, 'fshin_' + side: 0.7}, {'fshin_' + side: 1.0}, {'fshin_' + side: 0.65, 'ffoot_' + side: 0.35}],
             uv_v=0.6)
        ball(hb, paw, 0.026 * H, 0.024 * H, 0.026 * H, mat, fur, fc, {'fshin_' + side: 0.5, 'ffoot_' + side: 0.5}, segs=12, rings=5)
        # paw pad + toes + trim claws
        pw = {'ffoot_' + side: 1.0}
        ball(hb, (paw[0], 0.062 * H, paw[2] + 0.036 * H), 0.042 * H, 0.034 * H, 0.052 * H, mat, fur, fc, pw, segs=16, rings=6)
        for ti in range(4):
            tx = paw[0] + (ti - 1.5) * 0.020 * H
            tz = paw[2] + 0.074 * H - abs(ti - 1.5) * 0.010 * H
            ball(hb, (tx, 0.046 * H, tz), 0.013 * H, 0.012 * H, 0.016 * H, mat, fur, fc2, pw, segs=10, rings=4)
            spike(hb, (tx, 0.042 * H, tz + 0.012 * H), (tx, 0.022 * H, tz + 0.032 * H), 0.0065 * H, 0.0016 * H, 7,
                  'EnemyTrim', 'trim', col=(1.0, 0.98, 0.92), weights=pw, ref=(1, 0, 0))

    # ---- legs: hind ----
    for side, s in (('R', 1), ('L', -1)):
        hip = (s * 0.105 * H, 0.545 * H, -0.050 * H)
        kn = (s * 0.115 * H, 0.355 * H, -0.140 * H)
        hock = (s * 0.105 * H, 0.145 * H, -0.060 * H)
        paw = (s * 0.105 * H, 0.050 * H, 0.010 * H)
        wh = {'hips': 0.5, 'hthigh_' + side: 0.5}
        ball(hb, hip, 0.054 * H, 0.060 * H, 0.064 * H, mat, fur, fc, wh, segs=16, rings=7)
        tube(hb, [hip, (s * 0.112 * H, 0.440 * H, -0.100 * H), kn],
             [(0.048 * H, 0.046 * H), (0.042 * H, 0.040 * H), (0.034 * H, 0.032 * H)], 14, mat, fur, fc2,
             weights=[wh, {'hthigh_' + side: 1.0}, {'hthigh_' + side: 0.6, 'hshin_' + side: 0.4}], uv_v=0.6)
        ball(hb, kn, 0.038 * H, 0.036 * H, 0.038 * H, mat, fur, fc, {'hthigh_' + side: 0.45, 'hshin_' + side: 0.55}, segs=14, rings=6)
        tube(hb, [kn, (s * 0.110 * H, 0.245 * H, -0.095 * H), hock],
             [(0.032 * H, 0.032 * H), (0.025 * H, 0.025 * H), (0.022 * H, 0.022 * H)], 12, mat, fur, fc2,
             weights=[{'hthigh_' + side: 0.3, 'hshin_' + side: 0.7}, {'hshin_' + side: 1.0}, {'hshin_' + side: 0.6, 'hfoot_' + side: 0.4}],
             uv_v=0.6)
        ball(hb, hock, 0.024 * H, 0.023 * H, 0.024 * H, mat, fur, fc, {'hshin_' + side: 0.5, 'hfoot_' + side: 0.5}, segs=12, rings=5)
        tube(hb, [hock, (s * 0.105 * H, 0.050 * H, 0.010 * H)], [(0.022 * H, 0.022 * H), (0.028 * H, 0.028 * H)], 12,
             mat, fur, fc, weights=[{'hfoot_' + side: 1.0}, {'hfoot_' + side: 1.0}], uv_v=0.6)
        pw = {'hfoot_' + side: 1.0}
        ball(hb, (paw[0], 0.046 * H, paw[2] + 0.038 * H), 0.040 * H, 0.032 * H, 0.050 * H, mat, fur, fc, pw, segs=16, rings=6)
        for ti in range(4):
            tx = paw[0] + (ti - 1.5) * 0.019 * H
            tz = paw[2] + 0.072 * H - abs(ti - 1.5) * 0.010 * H
            ball(hb, (tx, 0.040 * H, tz), 0.012 * H, 0.011 * H, 0.015 * H, mat, fur, fc2, pw, segs=10, rings=4)
            spike(hb, (tx, 0.036 * H, tz + 0.011 * H), (tx, 0.018 * H, tz + 0.030 * H), 0.006 * H, 0.0016 * H, 7,
                  'EnemyTrim', 'trim', col=(1.0, 0.98, 0.92), weights=pw, ref=(1, 0, 0))
        # pale feathering on the back of the haunch
        ball(hb, (kn[0] - s * 0.006 * H, kn[1] + 0.040 * H, kn[2] - 0.050 * H), 0.032 * H, 0.050 * H, 0.040 * H,
             mat, fur, fc3, {'hthigh_' + side: 0.6, 'hips': 0.4}, segs=14, rings=6)

    # ---- head ----
    wh = {'neck': 0.35, 'head': 0.65}
    ball(hb, (0, 0.745 * H, 0.295 * H), 0.078 * H, 0.075 * H, 0.092 * H, mat, fur, fc, wh, segs=20, rings=9)
    ball(hb, (0, 0.775 * H, 0.300 * H), 0.070 * H, 0.040 * H, 0.080 * H, mat, fur, fc2, {'head': 1.0}, segs=16, rings=6)
    # cheeks and brow
    for s in (-1, 1):
        ball(hb, (s * 0.060 * H, 0.725 * H, 0.300 * H), 0.034 * H, 0.044 * H, 0.050 * H, mat, fur, fc3, {'head': 1.0}, segs=14, rings=6)
        tube(hb, [(s * 0.068 * H, 0.788 * H, 0.286 * H), (s * 0.038 * H, 0.806 * H, 0.342 * H),
                  (s * 0.006 * H, 0.804 * H, 0.368 * H)], [0.012 * H, 0.014 * H, 0.010 * H], 8,
             mat, fur, fc2, weights={'head': 1.0}, ref=(0, 0, 1), cap_start='round', cap_end='round')
    # ears
    for s in (-1, 1):
        base = (s * 0.060 * H, 0.785 * H, 0.285 * H)
        tip = (s * 0.080 * H, 0.905 * H, 0.255 * H)
        tube(hb, [base, (s * 0.070 * H, 0.850 * H, 0.270 * H), tip], [(0.030 * H, 0.024 * H), (0.022 * H, 0.018 * H), (0.004 * H, 0.004 * H)],
             10, mat, fur, fc, weights={'head': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end='round')
        ball(hb, (s * 0.072 * H, 0.845 * H, 0.278 * H), 0.012 * H, 0.032 * H, 0.010 * H, mat, fur, fc4,
             {'head': 1.0}, segs=10, rings=4)
        ball(hb, (s * 0.070 * H, 0.802 * H, 0.285 * H), 0.020 * H, 0.008 * H, 0.022 * H, 'EnemyTrim', 'trim', col=(1.0, 0.98, 0.92),
             weights={'head': 1.0}, segs=12, rings=4)
    # eyes (glowing ice-blue)
    for s in (-1, 1):
        ball(hb, (s * 0.046 * H, 0.772 * H, 0.340 * H), 0.020 * H, 0.017 * H, 0.016 * H, mat, fur, fc4, {'head': 1.0}, segs=12, rings=5)
        ball(hb, (s * 0.048 * H, 0.774 * H, 0.352 * H), 0.0105 * H, 0.011 * H, 0.008 * H, mat, 'glow', col=(0.72, 0.92, 1.0),
             weights={'head': 1.0}, segs=10, rings=4)
        ball(hb, (s * 0.048 * H, 0.774 * H, 0.356 * H), 0.0045 * H, 0.0048 * H, 0.0035 * H, mat, 'glow', col=(0.96, 0.99, 1.0),
             weights={'head': 1.0}, segs=8, rings=3)
    # muzzle / snout
    tube(hb, [(0, 0.742 * H, 0.345 * H), (0, 0.735 * H, 0.390 * H), (0, 0.722 * H, 0.440 * H)],
         [(0.052 * H, 0.044 * H), (0.042 * H, 0.036 * H), (0.034 * H, 0.028 * H)], 14, mat, fur, fc, weights={'head': 1.0},
         cap_start=False, cap_end=True, uv_v=0.5)
    tube(hb, [(0, 0.758 * H, 0.350 * H), (0, 0.750 * H, 0.395 * H), (0, 0.742 * H, 0.438 * H)],
         [(0.016 * H, 0.014 * H), (0.016 * H, 0.014 * H), (0.012 * H, 0.010 * H)], 8, mat, fur, fc2, weights={'head': 1.0},
         ref=(0, 0, 1), cap_start='round', cap_end='round')
    ball(hb, (0, 0.720 * H, 0.448 * H), 0.028 * H, 0.022 * H, 0.024 * H, mat, fur, fc4, {'head': 1.0}, segs=12, rings=5)
    ball(hb, (0, 0.726 * H, 0.454 * H), 0.010 * H, 0.009 * H, 0.008 * H, mat, fur, fc3, {'head': 1.0}, segs=8, rings=4)
    # mouth cavity + upper teeth
    ball(hb, (0, 0.700 * H, 0.405 * H), 0.030 * H, 0.017 * H, 0.034 * H, mat, fur, (0.36, 0.20, 0.20), {'head': 1.0}, segs=14, rings=5)
    for ti in range(5):
        tx = (ti - 2) * 0.010 * H
        spike(hb, (tx, 0.712 * H, 0.418 * H - abs(ti - 2) * 0.002 * H), (tx, 0.700 * H, 0.428 * H - abs(ti - 2) * 0.002 * H),
              0.0045 * H, 0.0014 * H, 7, mat, 'bone', col=(0.98, 0.96, 0.88), weights={'head': 1.0})
    for s in (-1, 1):
        spike(hb, (s * 0.032 * H, 0.724 * H, 0.408 * H), (s * 0.034 * H, 0.686 * H, 0.426 * H), 0.007 * H, 0.0016 * H, 7,
              'EnemyTrim', 'trim', col=(1.0, 0.98, 0.92), weights={'head': 1.0})
    # hanging jaw (jaw bone) with lower teeth and trim fangs
    wj = {'jaw': 1.0, 'head': 0.15}
    jaw_pts = [(-0.042 * H, 0.706 * H, 0.315 * H), (-0.036 * H, 0.682 * H, 0.360 * H), (-0.018 * H, 0.668 * H, 0.402 * H),
               (0, 0.664 * H, 0.420 * H), (0.018 * H, 0.668 * H, 0.402 * H), (0.036 * H, 0.682 * H, 0.360 * H),
               (0.042 * H, 0.706 * H, 0.315 * H)]
    tube(hb, jaw_pts, [0.014 * H, 0.016 * H, 0.017 * H, 0.018 * H, 0.017 * H, 0.016 * H, 0.014 * H], 10,
         mat, fur, fc3, weights=wj, ref=(0, 0, 1), cap_start='round', cap_end='round', uv_v=0.5)
    ball(hb, (0, 0.655 * H, 0.432 * H), 0.022 * H, 0.016 * H, 0.016 * H, mat, fur, fc3, wj, segs=12, rings=5)
    for ti in range(4):
        tx = (ti - 1.5) * 0.011 * H
        spike(hb, (tx, 0.672 * H, 0.398 * H - abs(ti - 1.5) * 0.002 * H), (tx, 0.688 * H, 0.404 * H - abs(ti - 1.5) * 0.002 * H),
              0.0045 * H, 0.0014 * H, 7, mat, 'bone', col=(0.98, 0.96, 0.88), weights=wj)
    for s in (-1, 1):
        spike(hb, (s * 0.028 * H, 0.672 * H, 0.388 * H), (s * 0.030 * H, 0.712 * H, 0.400 * H), 0.0068 * H, 0.0016 * H, 7,
              'EnemyTrim', 'trim', col=(1.0, 0.98, 0.92), weights=wj)
    # shaggy cheek ruff behind the jaw
    for s in (-1, 1):
        ball(hb, (s * 0.076 * H, 0.725 * H, 0.275 * H), 0.030 * H, 0.045 * H, 0.042 * H, mat, fur, fc3, {'head': 0.8, 'neck': 0.2}, segs=14, rings=6)


def wolf_matriarch_bones():
    H = 124.0
    bones = [
        ('hips', (0, 0.565 * H, -0.070 * H), (0, 0.625 * H, 0.020 * H), None),
        ('chest', (0, 0.615 * H, 0.020 * H), (0, 0.630 * H, 0.140 * H), 'hips'),
        ('neck', (0, 0.630 * H, 0.140 * H), (0, 0.715 * H, 0.245 * H), 'chest'),
        ('head', (0, 0.715 * H, 0.245 * H), (0, 0.760 * H, 0.390 * H), 'neck'),
        ('jaw', (0, 0.700 * H, 0.290 * H), (0, 0.660 * H, 0.410 * H), 'head'),
        ('tail1', (0, 0.570 * H, -0.125 * H), (0, 0.740 * H, -0.245 * H), 'hips'),
        ('tail2', (0, 0.740 * H, -0.245 * H), (0, 0.860 * H, -0.235 * H), 'tail1'),
    ]
    for side, s in (('R', 1), ('L', -1)):
        bones.append(('fthigh_' + side, (s * 0.105 * H, 0.545 * H, 0.100 * H), (s * 0.115 * H, 0.315 * H, 0.150 * H), 'chest'))
        bones.append(('fshin_' + side, (s * 0.115 * H, 0.315 * H, 0.150 * H), (s * 0.115 * H, 0.085 * H, 0.115 * H), 'fthigh_' + side))
        bones.append(('ffoot_' + side, (s * 0.115 * H, 0.085 * H, 0.115 * H), (s * 0.115 * H, 0.020 * H, 0.170 * H), 'fshin_' + side))
        bones.append(('hthigh_' + side, (s * 0.105 * H, 0.545 * H, -0.050 * H), (s * 0.115 * H, 0.355 * H, -0.140 * H), 'hips'))
        bones.append(('hshin_' + side, (s * 0.115 * H, 0.355 * H, -0.140 * H), (s * 0.105 * H, 0.145 * H, -0.060 * H), 'hthigh_' + side))
        bones.append(('hfoot_' + side, (s * 0.105 * H, 0.145 * H, -0.060 * H), (s * 0.105 * H, 0.020 * H, 0.030 * H), 'hshin_' + side))
    return bones


# =====================================================================
#  Animation clips -- humanoid / robed / boss rigs
# =====================================================================
CLIP_DUR = {
    'Idle': 60.0 / 30.0, 'Walk': 30.0 / 30.0, 'Alert': 15.0 / 30.0, 'Attack': 18.0 / 30.0,
    'Cast': 14.0 / 30.0, 'Slam': 36.0 / 30.0, 'Hit': 8.0 / 30.0, 'Death': 30.0 / 30.0,
}



# =====================================================================
#  MALAKOR, DREAD ARCHON (h 225) -- armored horned dread overlord with
#  runic greatsword, spiked mantle and flowing tattered cape
# =====================================================================
def _dread_archon_layout(H):
    return hu_layout(
        H, hip=0.465, knee=0.260, ankle=0.052,
        hip_x=0.062, knee_x=0.070, ankle_x=0.066, knee_z=0.016,
        shoulder=0.755, shoulder_x=0.126,
        elbow_y=0.590, elbow_x=0.144, elbow_z=-0.012,
        wrist_y=0.448, wrist_x=0.148, wrist_z=0.022,
        head_base=0.832, head_top=0.955, neck_top=0.796,
        torso_hip=0.092, torso_waist=0.082, torso_chest=0.130, torso_sh=0.140, torso_depth=0.078,
    )


def build_dread_archon(hb):
    H = 225.0
    L = _dread_archon_layout(H)
    mat = 'EnemyBody'
    trim = 'EnemyTrim'
    # Crisp dark dread steel + royal plum-violet mantle + magenta runic glow
    steel = (0.38, 0.36, 0.48)
    steel_hi = (0.56, 0.54, 0.68)
    steel_dk = (0.25, 0.23, 0.34)
    mantle_c = (0.46, 0.22, 0.54)
    mantle_dk = (0.32, 0.14, 0.40)
    trim_c = (1.0, 0.96, 1.0)
    glow_c = (1.0, 0.38, 0.90)

    # ---- heavy armored limbs & grounded sabatons (y=0) ----
    hu_limbs(
        hb, L, H, mat, 'metal', steel,
        arm_r=(0.038, 0.032, 0.028), leg_r=(0.044, 0.036, 0.028),
        foot_rx=0.044, foot_rz=0.070, foot_h=0.060,
        foot_mat=mat, foot_cell='metal', foot_col=steel_dk,
        hand_col=steel_hi, fingers=True, finger_len=1.05, hand_scale=1.24,
        segs=10, finger_segs=5,
    )
    # flared knee poleyns, armored greave ridges & vambrace fins
    for side, s in (('R', 1), ('L', -1)):
        kx, ky, kz = s * L['kneeX'], L['kneeY'], L['kneeZ'] + 0.036 * H
        ball(hb, (kx, ky, kz), 0.035 * H, 0.038 * H, 0.026 * H, mat, 'metal', col=steel_hi,
             weights={'thigh_' + side: 0.4, 'shin_' + side: 0.6}, segs=10, rings=4)
        spike(hb, (kx, ky + 0.018 * H, kz + 0.014 * H), (kx + s * 0.008 * H, ky + 0.062 * H, kz + 0.028 * H),
              0.014 * H, 0.002 * H, 6, trim, 'trim', col=trim_c,
              weights={'thigh_' + side: 0.4, 'shin_' + side: 0.6})
        spike(hb, (s * L['ankleX'], 0.024 * H, 0.056 * H), (s * L['ankleX'], 0.020 * H, 0.094 * H),
              0.018 * H, 0.004 * H, 6, trim, 'trim', col=trim_c,
              weights={'foot_' + side: 1.0}, ref=(0, 1, 0))
        ex, ey, ez = s * L['elbowX'], L['elbowY'], L['elbowZ']
        wx, wy, wz = s * L['wristX'], L['wristY'], L['wristZ']
        mx, my, mz = (ex + wx) * 0.5, (ey + wy) * 0.5, (ez + wz) * 0.5
        ring(hb, wx, wy + 0.018 * H, wz, 0.034 * H, 0.034 * H, 0.008 * H, trim, 'trim', col=trim_c,
             weights={'forearm_' + side: 0.7, 'hand_' + side: 0.3}, n=12, segs=5)
        spike(hb, (mx + s * 0.020 * H, my, mz - 0.006 * H), (mx + s * 0.056 * H, my + 0.040 * H, mz - 0.028 * H),
              0.014 * H, 0.002 * H, 6, mat, 'metal', col=steel_hi,
              weights={'forearm_' + side: 1.0})

    # ---- broad sculpted dread breastplate ----
    torso = [
        R(H, 0.405, 0.092, 0.068, 0.060, {'hips': 1.0}, 0.80),
        R(H, 0.475, 0.096, 0.072, 0.064, {'hips': 0.8, 'spine': 0.2}, 0.88),
        R(H, 0.550, 0.088, 0.068, 0.060, {'spine': 1.0}, 0.90),
        R(H, 0.625, 0.112, 0.080, 0.068, {'spine': 0.4, 'chest': 0.6}, 0.95),
        R(H, 0.700, 0.132, 0.088, 0.074, {'chest': 1.0}, 1.00),
        R(H, 0.755, 0.134, 0.084, 0.072, {'chest': 1.0}, 0.98),
        R(H, 0.796, 0.082, 0.056, 0.050, {'chest': 0.5, 'neck': 0.5}, 0.90),
        R(H, 0.832, 0.056, 0.044, 0.042, {'neck': 1.0}, 0.86),
    ]
    loft(hb, torso, 18, mat, 'metal', col=steel, cap_bottom=True, cap_top=True, uv_u=1.2, uv_v=1.8)

    # beveled pectoral plates + glowing runic chest chevron
    for s in (-1, 1):
        ball(hb, (s * 0.060 * H, 0.695 * H, 0.068 * H), 0.054 * H, 0.048 * H, 0.028 * H, mat, 'metal', col=steel_hi,
             weights={'chest': 1.0}, segs=10, rings=4)
        ribbon(hb, (0.0, 0.620 * H, 0.088 * H), (s * 0.084 * H, 0.738 * H, 0.082 * H),
               0.012 * H, 0.015 * H, 0.005 * H, trim, 'trim', col=trim_c,
               weights={'chest': 1.0}, normal=(0, 0, 1))
    ball(hb, (0.0, 0.685 * H, 0.092 * H), 0.024 * H, 0.030 * H, 0.011 * H, trim, 'trim', col=trim_c,
         weights={'chest': 1.0}, segs=10, rings=4)
    ball(hb, (0.0, 0.685 * H, 0.100 * H), 0.013 * H, 0.018 * H, 0.006 * H, mat, 'glow', col=glow_c,
         weights={'chest': 1.0}, segs=8, rings=3)

    # armored belt + 4 flared tasset plates + front runic tabard
    ring(hb, 0, 0.490 * H, 0.0, 0.100 * H, 0.076 * H, 0.015 * H, trim, 'trim', col=trim_c,
         weights={'hips': 0.7, 'spine': 0.3}, n=18, segs=6)
    for s in (-1, 1):
        for off_z, ang_x in ((0.036, 0.072), (-0.018, 0.086)):
            ribbon(hb, (s * ang_x * H, 0.480 * H, off_z * H), (s * (ang_x + 0.020) * H, 0.325 * H, (off_z + 0.012) * H),
                   0.038 * H, 0.028 * H, 0.008 * H, mat, 'metal', col=steel_dk,
                   weights={'hips': 0.6, 'thigh_' + ('R' if s > 0 else 'L'): 0.4}, normal=(s * 0.6, 0, 0.8))
    ribbon(hb, (0, 0.485 * H, 0.076 * H), (0, 0.210 * H, 0.088 * H),
           0.048 * H, 0.034 * H, 0.006 * H, mat, 'dark_cloth', col=mantle_c,
           weights={'hips': 1.0}, normal=(0, 0, 1))
    ribbon(hb, (0, 0.475 * H, 0.082 * H), (0, 0.230 * H, 0.094 * H),
           0.011 * H, 0.008 * H, 0.003 * H, trim, 'trim', col=trim_c,
           weights={'hips': 1.0}, normal=(0, 0, 1))

    # ---- high collared dread mantle + wide sweeping cape (rigged to 'cape') ----
    collar_pts = []
    for k in range(9):
        a = -math.pi * 0.78 + k * (math.pi * 1.56 / 8.0)
        collar_pts.append((math.sin(a) * 0.106 * H, 0.830 * H - 0.024 * H * math.cos(a), -math.cos(a) * 0.080 * H - 0.020 * H))
    tube(hb, collar_pts, [0.018 * H] * len(collar_pts), 8, trim, 'trim', col=trim_c,
         weights={'chest': 1.0}, ref=(0, 1, 0), cap_start=True, cap_end=True)
    for s, w_top, w_bot, z_off in ((-1, 0.064, 0.088, -0.008), (0, 0.084, 0.108, -0.014), (1, 0.064, 0.088, -0.008)):
        ribbon(hb, (s * 0.060 * H, 0.768 * H, -0.072 * H + z_off * H),
               (s * 0.090 * H, 0.135 * H, -0.132 * H + z_off * H),
               w_top * H, w_bot * H, 0.006 * H, mat, 'dark_cloth', col=mantle_c if s == 0 else mantle_dk,
               weights={'chest': 0.25, 'cape': 0.75}, normal=(0, 0.2, -1))
    ribbon(hb, (-0.128 * H, 0.160 * H, -0.136 * H), (0.128 * H, 0.160 * H, -0.136 * H),
           0.015 * H, 0.015 * H, 0.004 * H, trim, 'trim', col=trim_c,
           weights={'cape': 1.0}, normal=(0, 0, -1))

    # ---- massive tiered spiked archon pauldrons ----
    for side, s in (('R', 1), ('L', -1)):
        cx = s * (L['shoulderX'] + 0.018 * H)
        cy = L['shoulderY'] + 0.012 * H
        rr = 0.074 * H
        w = {'chest': 0.45, 'upperarm_' + side: 0.55}
        dome = [
            {'y': cy - rr * 0.65, 'cx': cx, 'cz': 0.004 * H, 'rx': rr * 0.94, 'rz': rr * 0.94, 'rz_b': rr * 0.88, 'w': w, 'shade': 0.74},
            {'y': cy + rr * 0.05, 'cx': cx + s * 0.008 * H, 'cz': 0.004 * H, 'rx': rr * 1.10, 'rz': rr * 1.04, 'rz_b': rr * 0.96, 'w': w, 'shade': 0.92},
            {'y': cy + rr * 0.62, 'cx': cx + s * 0.004 * H, 'cz': 0.0, 'rx': rr * 0.88, 'rz': rr * 0.84, 'rz_b': rr * 0.80, 'w': w, 'shade': 1.00},
            {'y': cy + rr * 0.96, 'cx': cx, 'cz': 0.0, 'rx': rr * 0.44, 'rz': rr * 0.42, 'rz_b': rr * 0.42, 'w': w, 'shade': 0.95},
        ]
        loft(hb, dome, 14, mat, 'metal', col=steel_hi, weights=w, cap_bottom=True, cap_top=True, uv_v=0.9)
        ring(hb, cx, cy - rr * 0.45, 0.004 * H, rr * 1.00, rr * 0.98, 0.012 * H, trim, 'trim', col=trim_c, weights=w, n=14, segs=5)
        spike(hb, (cx + s * 0.038 * H, cy + 0.038 * H, 0.0), (cx + s * 0.122 * H, cy + 0.128 * H, -0.014 * H),
              0.020 * H, 0.002 * H, 7, trim, 'trim', col=trim_c, weights=w)
        spike(hb, (cx + s * 0.022 * H, cy + 0.052 * H, -0.024 * H), (cx + s * 0.072 * H, cy + 0.142 * H, -0.048 * H),
              0.015 * H, 0.002 * H, 6, mat, 'metal', col=steel_hi, weights=w)

    # ---- sculpted horned dread helm with horizontal visor slit & blazing eyes ----
    hb0, ht0 = L['headBase'], L['headTop']
    helm = [
        {'y': hb0 - 0.014 * H, 'cz': 0.008 * H, 'rx': 0.048 * H, 'rz': 0.052 * H, 'rz_b': 0.046 * H, 'w': {'head': 1.0}, 'shade': 0.80},
        {'y': hb0 + 0.028 * H, 'cz': 0.016 * H, 'rx': 0.056 * H, 'rz': 0.064 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 0.92},
        {'y': hb0 + 0.074 * H, 'cz': 0.012 * H, 'rx': 0.060 * H, 'rz': 0.066 * H, 'rz_b': 0.058 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0 - 0.006 * H, 'cz': 0.004 * H, 'rx': 0.048 * H, 'rz': 0.052 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 1.00},
        {'y': ht0 + 0.026 * H, 'cz': -0.004 * H, 'rx': 0.020 * H, 'rz': 0.024 * H, 'rz_b': 0.026 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, helm, 16, mat, 'metal', col=steel_hi, weights={'head': 1.0}, cap_bottom=True, cap_top=True)
    # horizontal dark visor recess + glowing magenta eyes + nasal ridge
    ribbon(hb, (-0.044 * H, hb0 + 0.060 * H, 0.060 * H), (0.044 * H, hb0 + 0.060 * H, 0.060 * H),
           0.012 * H, 0.012 * H, 0.005 * H, mat, 'dark_cloth', col=(0.10, 0.08, 0.14),
           weights={'head': 1.0}, normal=(0, 0, 1))
    for sx in (-0.022, 0.022):
        ball(hb, (sx * H, hb0 + 0.060 * H, 0.066 * H), 0.014 * H, 0.007 * H, 0.006 * H, mat, 'glow', col=glow_c,
             weights={'head': 1.0}, segs=8, rings=3)
    ring(hb, 0, hb0 + 0.088 * H, 0.006 * H, 0.060 * H, 0.064 * H, 0.010 * H, trim, 'trim', col=trim_c,
         weights={'head': 1.0}, n=16, segs=5)
    # sweeping curved archon horns
    for s in (-1, 1):
        horn_pts = [
            (s * 0.046 * H, hb0 + 0.092 * H, 0.006 * H),
            (s * 0.104 * H, hb0 + 0.124 * H, -0.006 * H),
            (s * 0.136 * H, hb0 + 0.182 * H, 0.010 * H),
            (s * 0.118 * H, hb0 + 0.246 * H, 0.040 * H),
            (s * 0.086 * H, hb0 + 0.292 * H, 0.062 * H),
        ]
        horn_r = [0.022 * H, 0.017 * H, 0.013 * H, 0.008 * H, 0.002 * H]
        tube(hb, horn_pts, horn_r, 8, mat, 'bone', col=(0.30, 0.26, 0.38),
             weights={'head': 1.0}, ref=(0, 0, 1), cap_start=True, cap_end=True)
        ring(hb, s * 0.076 * H, hb0 + 0.108 * H, 0.0, 0.022 * H, 0.022 * H, 0.006 * H, trim, 'trim', col=trim_c,
             weights={'head': 1.0}, n=10, segs=4)
    spike(hb, (0, ht0 + 0.018 * H, 0.012 * H), (0, ht0 + 0.110 * H, 0.020 * H),
          0.014 * H, 0.002 * H, 6, trim, 'trim', col=trim_c, weights={'head': 1.0})

    # ---- massive Runic Greatsword held FORWARD (+Z) in right hand (hand_R) ----
    # In bind pose hand_R hangs down (-Y); when elbow bends -54 deg in idle/attack,
    # a +Z blade rises forward & upward at a dramatic heroic angle!
    hx, hy, hz = L['wristX'] + 0.006 * H, L['wristY'] - 0.032 * H, L['wristZ'] + 0.012 * H
    # grip along Z with spiked pommel at rear (-Z)
    tube(hb, [(hx, hy + 0.008 * H, hz - 0.105 * H), (hx, hy - 0.006 * H, hz + 0.072 * H)],
         [0.014 * H, 0.015 * H], 8, mat, 'leather', col=(0.34, 0.22, 0.38),
         weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)
    ball(hb, (hx, hy + 0.010 * H, hz - 0.114 * H), 0.024 * H, 0.024 * H, 0.024 * H, trim, 'trim', col=trim_c,
         weights={'hand_R': 1.0}, segs=8, rings=4)
    # horned runic crossguard (vertical X-Y sweep at hz + 0.072*H)
    for s in (-1, 1):
        tube(hb, [(hx, hy - 0.006 * H, hz + 0.072 * H),
                  (hx, hy - 0.006 * H + s * 0.068 * H, hz + 0.084 * H),
                  (hx, hy - 0.006 * H + s * 0.104 * H, hz + 0.120 * H)],
             [0.017 * H, 0.013 * H, 0.004 * H], 7, trim, 'trim', col=trim_c,
             weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)
    # beveled broad greatsword blade extending forward (+Z)
    bpts = [
        (hx, hy - 0.006 * H, hz + 0.078 * H),
        (hx, hy - 0.012 * H, hz + 0.210 * H),
        (hx, hy - 0.018 * H, hz + 0.370 * H),
        (hx, hy - 0.022 * H, hz + 0.495 * H),
        (hx, hy - 0.025 * H, hz + 0.575 * H),
    ]
    brads = [
        (0.013 * H, 0.038 * H),
        (0.014 * H, 0.048 * H),
        (0.013 * H, 0.044 * H),
        (0.010 * H, 0.026 * H),
        (0.003 * H, 0.004 * H),
    ]
    tube(hb, bpts, brads, 8, mat, 'metal', col=(0.76, 0.74, 0.88),
         weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)
    # glowing runic fuller strips on both blade faces (+X / -X)
    for fx in (0.014, -0.014):
        ribbon(hb, (hx + fx * H, hy - 0.008 * H, hz + 0.105 * H),
               (hx + fx * H, hy - 0.022 * H, hz + 0.480 * H),
               0.014 * H, 0.006 * H, 0.003 * H, trim, 'trim', col=trim_c,
               weights={'hand_R': 1.0}, normal=(1 if fx > 0 else -1, 0, 0))

    # ---- hovering void-rune focus orb in left hand (hand_L) ----
    lx, ly, lz = -L['wristX'] - 0.010 * H, L['wristY'] - 0.016 * H, L['wristZ'] + 0.044 * H
    ball(hb, (lx, ly, lz), 0.026 * H, 0.026 * H, 0.026 * H, mat, 'glow', col=glow_c,
         weights={'hand_L': 1.0}, segs=10, rings=5)
    ring(hb, lx, ly, lz, 0.042 * H, 0.042 * H, 0.006 * H, trim, 'trim', col=trim_c,
         weights={'hand_L': 1.0}, n=14, segs=4)


def dread_archon_bones():
    H = 225.0
    L = _dread_archon_layout(H)
    bones = humanoid_bones(L, H, cape=False)
    bones.append(('cape', (0, 0.765 * H, -0.064 * H), (0, 0.135 * H, -0.118 * H), 'chest'))
    return bones


# =====================================================================
#  VULKATH, OBSIDIAN BEHEMOTH (h 248) -- colossal cracked-magma obsidian
#  golem titan with volcanic shoulder monoliths & glowing furnace core
# =====================================================================
def _obsidian_behemoth_layout(H):
    return hu_layout(
        H, hip=0.435, knee=0.245, ankle=0.052,
        hip_x=0.084, knee_x=0.098, ankle_x=0.090, knee_z=0.022,
        shoulder=0.770, shoulder_x=0.162,
        elbow_y=0.575, elbow_x=0.184, elbow_z=-0.016,
        wrist_y=0.405, wrist_x=0.186, wrist_z=0.026,
        head_base=0.822, head_top=0.950, neck_top=0.790,
        torso_hip=0.132, torso_waist=0.122, torso_chest=0.172, torso_sh=0.186, torso_depth=0.108,
    )


def build_obsidian_behemoth(hb):
    H = 248.0
    L = _obsidian_behemoth_layout(H)
    mat = 'EnemyBody'
    trim = 'EnemyTrim'
    # Deep volcanic basalt obsidian with crisp sunlit bevel contrast + molten orange core
    obs = (0.26, 0.25, 0.30)
    obs_hi = (0.40, 0.39, 0.46)
    obs_dk = (0.18, 0.17, 0.22)
    magma_c = (1.0, 0.94, 0.86)
    glow_c = (1.0, 0.52, 0.12)

    # ---- massive hulking obsidian limbs & grounded pillar feet (y=0) ----
    hu_limbs(
        hb, L, H, mat, 'stone', obs,
        arm_r=(0.062, 0.056, 0.052), leg_r=(0.062, 0.052, 0.044),
        foot_rx=0.062, foot_rz=0.088, foot_h=0.068,
        foot_mat=mat, foot_cell='stone', foot_col=obs_dk,
        hand_col=obs_hi, fingers=True, finger_len=0.95, hand_scale=1.55,
        segs=10, finger_segs=4,
    )

    # ---- colossal barrel obsidian torso ----
    torso = [
        R(H, 0.345, 0.124, 0.092, 0.082, {'hips': 1.0}, 0.80),
        R(H, 0.425, 0.136, 0.102, 0.088, {'hips': 1.0}, 0.88),
        R(H, 0.505, 0.130, 0.098, 0.086, {'hips': 0.5, 'spine': 0.5}, 0.90),
        R(H, 0.595, 0.150, 0.110, 0.094, {'spine': 0.4, 'chest': 0.6}, 0.95),
        R(H, 0.690, 0.178, 0.120, 0.102, {'chest': 1.0}, 1.00),
        R(H, 0.770, 0.174, 0.112, 0.096, {'chest': 1.0}, 0.96),
        R(H, 0.815, 0.114, 0.078, 0.070, {'chest': 0.6, 'neck': 0.4}, 0.88),
    ]
    loft(hb, torso, 16, mat, 'stone', col=obs, cap_bottom=True, cap_top=True, uv_u=1.4, uv_v=1.8)

    # massive cracked obsidian chest slabs flanking blazing magma furnace core
    for s in (-1, 1):
        ball(hb, (s * 0.094 * H, 0.700 * H, 0.088 * H), 0.068 * H, 0.070 * H, 0.044 * H, mat, 'stone', col=obs_hi,
             weights={'chest': 1.0}, segs=10, rings=4)
        ball(hb, (s * 0.070 * H, 0.575 * H, 0.086 * H), 0.052 * H, 0.054 * H, 0.034 * H, mat, 'stone', col=obs,
             weights={'spine': 0.6, 'chest': 0.4}, segs=9, rings=4)
    # central furnace core + radiating molten fissures
    ball(hb, (0.0, 0.665 * H, 0.114 * H), 0.044 * H, 0.048 * H, 0.018 * H, trim, 'trim', col=magma_c,
         weights={'chest': 1.0}, segs=10, rings=4)
    ball(hb, (0.0, 0.665 * H, 0.128 * H), 0.026 * H, 0.030 * H, 0.010 * H, mat, 'glow', col=glow_c,
         weights={'chest': 1.0}, segs=8, rings=3)
    for s in (-1, 1):
        ribbon(hb, (s * 0.026 * H, 0.690 * H, 0.116 * H), (s * 0.148 * H, 0.768 * H, 0.092 * H),
               0.013 * H, 0.008 * H, 0.006 * H, trim, 'trim', col=magma_c,
               weights={'chest': 1.0}, normal=(0, 0, 1))
        ribbon(hb, (s * 0.020 * H, 0.625 * H, 0.114 * H), (s * 0.104 * H, 0.505 * H, 0.096 * H),
               0.012 * H, 0.007 * H, 0.006 * H, trim, 'trim', col=magma_c,
               weights={'chest': 0.5, 'spine': 0.5}, normal=(0, 0, 1))
    ring(hb, 0, 0.478 * H, 0.0, 0.138 * H, 0.104 * H, 0.015 * H, trim, 'trim', col=magma_c,
         weights={'hips': 0.6, 'spine': 0.4}, n=16, segs=5)

    # jagged volcanic obsidian dorsal spires rising from upper back
    for sx, sy, sz, tx, ty, tz, r0 in (
        (0.0, 0.765, -0.090, 0.0, 0.960, -0.165, 0.038),
        (-0.088, 0.745, -0.082, -0.152, 0.915, -0.140, 0.032),
        (0.088, 0.745, -0.082, 0.152, 0.915, -0.140, 0.032),
        (-0.056, 0.630, -0.090, -0.100, 0.720, -0.162, 0.024),
        (0.056, 0.630, -0.090, 0.100, 0.720, -0.162, 0.024),
    ):
        spike(hb, (sx * H, sy * H, sz * H), (tx * H, ty * H, tz * H), r0 * H, 0.005 * H, 6,
              mat, 'stone', col=obs_hi, weights={'chest': 1.0})
        spike(hb, (sx * H, (sy - 0.010) * H, (sz - 0.008) * H),
              ((sx + tx) * 0.5 * H, (sy + ty) * 0.5 * H, (sz + tz) * 0.5 * H),
              r0 * 0.56 * H, 0.003 * H, 5, trim, 'trim', col=magma_c, weights={'chest': 1.0})

    # ---- towering volcanic shoulder monoliths & colossal magma gauntlets ----
    for side, s in (('R', 1), ('L', -1)):
        w = {'chest': 0.45, 'upperarm_' + side: 0.55}
        sx, sy = s * (L['shoulderX'] + 0.016 * H), L['shoulderY'] + 0.024 * H
        ball(hb, (sx, sy, 0.0), 0.090 * H, 0.094 * H, 0.086 * H, mat, 'stone', col=obs_hi,
             weights=w, segs=10, rings=5)
        spike(hb, (sx + s * 0.026 * H, sy + 0.054 * H, 0.0), (sx + s * 0.078 * H, sy + 0.184 * H, -0.020 * H),
              0.036 * H, 0.006 * H, 6, mat, 'stone', col=obs_hi, weights=w)
        spike(hb, (sx - s * 0.012 * H, sy + 0.058 * H, 0.028 * H), (sx + s * 0.022 * H, sy + 0.145 * H, 0.048 * H),
              0.024 * H, 0.004 * H, 6, trim, 'trim', col=magma_c, weights=w)
        ring(hb, sx, sy - 0.012 * H, 0.0, 0.092 * H, 0.088 * H, 0.012 * H, trim, 'trim', col=magma_c,
             weights=w, n=12, segs=4)

        wx, wy, wz = s * L['wristX'], L['wristY'], L['wristZ']
        ring(hb, wx, wy + 0.036 * H, wz, 0.058 * H, 0.058 * H, 0.014 * H, trim, 'trim', col=magma_c,
             weights={'forearm_' + side: 0.7, 'hand_' + side: 0.3}, n=12, segs=5)
        ball(hb, (wx, wy - 0.040 * H, wz + 0.016 * H), 0.062 * H, 0.066 * H, 0.064 * H, mat, 'stone', col=obs_hi,
             weights={'hand_' + side: 1.0}, segs=10, rings=4)
        for kn in (-0.030, 0.0, 0.030):
            ball(hb, (wx + s * 0.052 * H, wy - 0.046 * H, wz + (0.016 + kn) * H),
                 0.015 * H, 0.015 * H, 0.015 * H, trim, 'trim', col=magma_c,
                 weights={'hand_' + side: 1.0}, segs=6, rings=3)
        kx, ky, kz = s * L['kneeX'], L['kneeY'], L['kneeZ'] + 0.044 * H
        ball(hb, (kx, ky, kz), 0.046 * H, 0.048 * H, 0.032 * H, mat, 'stone', col=obs_hi,
             weights={'thigh_' + side: 0.4, 'shin_' + side: 0.6}, segs=9, rings=4)
        ring(hb, s * L['ankleX'], 0.058 * H, 0.012 * H, 0.054 * H, 0.058 * H, 0.010 * H, trim, 'trim', col=magma_c,
             weights={'shin_' + side: 0.5, 'foot_' + side: 0.5}, n=12, segs=4)

    # ---- recessed obsidian titan head with sculpted brow ridge & blazing molten eyes ----
    hb0, ht0 = L['headBase'], L['headTop']
    head_rings = [
        {'y': hb0 - 0.016 * H, 'cz': 0.024 * H, 'rx': 0.060 * H, 'rz': 0.062 * H, 'rz_b': 0.050 * H, 'w': {'head': 1.0}, 'shade': 0.82},
        {'y': hb0 + 0.028 * H, 'cz': 0.028 * H, 'rx': 0.074 * H, 'rz': 0.078 * H, 'rz_b': 0.062 * H, 'w': {'head': 1.0}, 'shade': 0.92},
        {'y': hb0 + 0.078 * H, 'cz': 0.022 * H, 'rx': 0.078 * H, 'rz': 0.080 * H, 'rz_b': 0.066 * H, 'w': {'head': 1.0}, 'shade': 0.98},
        {'y': ht0,             'cz': 0.008 * H, 'rx': 0.056 * H, 'rz': 0.056 * H, 'rz_b': 0.056 * H, 'w': {'head': 1.0}, 'shade': 0.95},
    ]
    loft(hb, head_rings, 14, mat, 'stone', col=obs_hi, weights={'head': 1.0}, cap_bottom=True, cap_top=True)
    # sculpted curved stone brow arch (no boxy sunglasses!)
    tube(hb, [(-0.062 * H, hb0 + 0.078 * H, 0.076 * H), (0.0, hb0 + 0.070 * H, 0.088 * H), (0.062 * H, hb0 + 0.078 * H, 0.076 * H)],
         [0.014 * H, 0.017 * H, 0.014 * H], 8, mat, 'stone', col=obs_dk, weights={'head': 1.0}, ref=(0, 1, 0), cap_start=True, cap_end=True)
    for sx in (-0.030, 0.030):
        ball(hb, (sx * H, hb0 + 0.056 * H, 0.084 * H), 0.017 * H, 0.011 * H, 0.008 * H, mat, 'glow', col=glow_c,
             weights={'head': 1.0}, segs=8, rings=3)
    tube(hb, [(-0.038 * H, hb0 + 0.018 * H, 0.076 * H), (0.0, hb0 + 0.014 * H, 0.082 * H), (0.038 * H, hb0 + 0.018 * H, 0.076 * H)],
         [0.008 * H, 0.010 * H, 0.008 * H], 6, trim, 'trim', col=magma_c, weights={'head': 1.0}, ref=(0, 1, 0), cap_start=True, cap_end=True)
    for s in (-1, 1):
        spike(hb, (s * 0.048 * H, ht0 - 0.010 * H, 0.008 * H), (s * 0.106 * H, ht0 + 0.104 * H, -0.028 * H),
              0.025 * H, 0.004 * H, 6, mat, 'stone', col=obs_hi, weights={'head': 1.0})


def obsidian_behemoth_bones():
    H = 248.0
    L = _obsidian_behemoth_layout(H)
    return humanoid_bones(L, H, cape=False)


# =====================================================================
#  XAL'THERIS, ABYSSAL SOVEREIGN (h 218) -- floating void-crowned sovereign
#  with double arcane halo ring, orbiting rune shards & sinuous tendrils
# =====================================================================
def _abyssal_sovereign_layout(H):
    return hu_layout(
        H, hip=0.490, knee=0.280, ankle=0.055,
        shoulder=0.750, shoulder_x=0.112,
        elbow_y=0.595, elbow_x=0.128, elbow_z=-0.008,
        wrist_y=0.460, wrist_x=0.136, wrist_z=0.022,
        head_base=0.835, head_top=0.955, neck_top=0.805,
        torso_hip=0.088, torso_waist=0.072, torso_chest=0.112, torso_sh=0.122, torso_depth=0.068,
    )


def build_abyssal_sovereign(hb):
    H = 218.0
    L = _abyssal_sovereign_layout(H)
    mat = 'EnemyBody'
    trim = 'EnemyTrim'
    # Luminous abyssal teal-indigo robes + astral silver mask + emerald-jade arcane trim
    robe_c = (0.24, 0.42, 0.56)
    robe_dk = (0.16, 0.28, 0.42)
    silver = (0.78, 0.86, 0.90)
    trim_c = (0.94, 1.0, 0.96)
    glow_c = (0.38, 1.0, 0.72)

    # ---- flared regal astral robes & sculpted sovereign torso (seamless into neck!) ----
    robe = [
        R(H, 0.215, 0.112, 0.088, 0.080, {'hips': 1.0}, 0.70, cz=-0.008),
        R(H, 0.310, 0.098, 0.078, 0.070, {'hips': 0.9, 'spine': 0.1}, 0.80, cz=-0.004),
        R(H, 0.425, 0.084, 0.066, 0.060, {'hips': 0.6, 'spine': 0.4}, 0.88),
        R(H, 0.530, 0.072, 0.058, 0.052, {'spine': 1.0}, 0.92),
        R(H, 0.635, 0.098, 0.070, 0.062, {'spine': 0.4, 'chest': 0.6}, 0.96),
        R(H, 0.740, 0.116, 0.076, 0.066, {'chest': 1.0}, 1.00),
        R(H, 0.798, 0.072, 0.052, 0.048, {'chest': 0.5, 'neck': 0.5}, 0.92),
        R(H, 0.850, 0.044, 0.038, 0.036, {'neck': 0.6, 'head': 0.4}, 0.88),
    ]
    loft(hb, robe, 20, mat, 'shroud', col=robe_c, cap_bottom=True, cap_top=True, uv_u=1.2, uv_v=2.0)
    # high sovereign mantle collar framing the neck
    collar_pts = []
    for k in range(9):
        a = -math.pi * 0.74 + k * (math.pi * 1.48 / 8.0)
        collar_pts.append((math.sin(a) * 0.086 * H, 0.838 * H - 0.022 * H * math.cos(a), -math.cos(a) * 0.068 * H - 0.012 * H))
    tube(hb, collar_pts, [0.015 * H] * len(collar_pts), 8, trim, 'trim', col=trim_c,
         weights={'chest': 1.0}, ref=(0, 1, 0), cap_start=True, cap_end=True)

    # arcane waist sash, flared hem trim & chest filigree
    ring(hb, 0, 0.490 * H, 0.0, 0.084 * H, 0.066 * H, 0.012 * H, trim, 'trim', col=trim_c,
         weights={'hips': 0.5, 'spine': 0.5}, n=18, segs=5)
    ring(hb, 0, 0.232 * H, -0.006 * H, 0.114 * H, 0.090 * H, 0.010 * H, trim, 'trim', col=trim_c,
         weights={'hips': 1.0}, n=20, segs=5)
    ball(hb, (0.0, 0.680 * H, 0.080 * H), 0.024 * H, 0.036 * H, 0.011 * H, trim, 'trim', col=trim_c,
         weights={'chest': 1.0}, segs=10, rings=4)
    ball(hb, (0.0, 0.680 * H, 0.088 * H), 0.012 * H, 0.020 * H, 0.006 * H, mat, 'glow', col=glow_c,
         weights={'chest': 1.0}, segs=8, rings=3)
    for s in (-1, 1):
        ribbon(hb, (0.0, 0.620 * H, 0.076 * H), (s * 0.090 * H, 0.755 * H, 0.066 * H),
               0.011 * H, 0.014 * H, 0.004 * H, trim, 'trim', col=trim_c,
               weights={'chest': 1.0}, normal=(0, 0, 1))

    # ---- 6 smooth sinuous writhing abyssal tendrils trailing beneath the flared robe ----
    for k in range(6):
        ang = k * (math.tau / 6.0) + 0.30
        ca, sa = math.cos(ang), math.sin(ang)
        is_back = sa < -0.15
        w_top = {'hips': 0.7, 'cape': 0.3} if is_back else {'hips': 1.0}
        w_mid = {'hips': 0.45, 'cape': 0.55} if is_back else {'hips': 0.85, 'cape': 0.15}
        w_bot = {'hips': 0.20, 'cape': 0.80} if is_back else {'hips': 0.70, 'cape': 0.30}
        r0 = 0.086 * H
        pts = [
            (ca * r0 * 0.88, 0.255 * H, sa * r0 * 0.76),
            (ca * r0 * 1.05 + sa * 0.016 * H, 0.205 * H, sa * r0 * 0.90 - ca * 0.014 * H - 0.012 * H),
            (ca * r0 * 1.22 + sa * 0.022 * H, 0.150 * H, sa * r0 * 1.04 - ca * 0.018 * H - 0.028 * H),
            (ca * r0 * 1.18 - sa * 0.010 * H, 0.095 * H, sa * r0 * 1.00 + ca * 0.010 * H - 0.044 * H),
            (ca * r0 * 1.32 - sa * 0.018 * H, 0.048 * H, sa * r0 * 1.12 + ca * 0.014 * H - 0.060 * H),
            (ca * r0 * 1.44, 0.018 * H, sa * r0 * 1.22 - 0.072 * H),
        ]
        rads = [0.022 * H, 0.018 * H, 0.014 * H, 0.010 * H, 0.006 * H, 0.002 * H]
        tube(hb, pts, rads, 8, mat, 'shroud', col=robe_dk if k % 2 else robe_c,
             weights=[w_top, w_top, w_mid, w_mid, w_bot, w_bot], ref=(0, 0, 1), cap_start=True, cap_end=True)
        ball(hb, pts[-1], 0.009 * H, 0.009 * H, 0.009 * H, trim, 'trim', col=trim_c,
             weights=w_bot, segs=6, rings=3)

    # ---- graceful armored arms (no legs) ----
    for side, s in (('R', 1), ('L', -1)):
        sh = (s * L['shoulderX'], L['shoulderY'], 0.0)
        el = (s * L['elbowX'], L['elbowY'], L['elbowZ'])
        wr = (s * L['wristX'], L['wristY'], L['wristZ'])
        ua = {'chest': 0.35, 'upperarm_' + side: 0.65}
        ub = {'upperarm_' + side: 0.7, 'forearm_' + side: 0.3}
        tube(hb, [sh, ((sh[0] + el[0]) * 0.5, (sh[1] + el[1]) * 0.5, el[2] * 0.5), el],
             [0.030 * H, 0.025 * H, 0.022 * H], 10, mat, 'shroud', col=robe_c,
             weights=[ua, {'upperarm_' + side: 1.0}, ub])
        tube(hb, [el, ((el[0] + wr[0]) * 0.5, (el[1] + wr[1]) * 0.5, (el[2] + wr[2]) * 0.5), wr],
             [0.024 * H, 0.027 * H, 0.030 * H], 10, mat, 'shroud', col=robe_dk,
             weights=[ub, {'forearm_' + side: 1.0}, {'forearm_' + side: 0.6, 'hand_' + side: 0.4}])
        ball(hb, (sh[0] + s * 0.012 * H, sh[1] + 0.014 * H, 0.0), 0.050 * H, 0.042 * H, 0.048 * H, mat, 'metal', col=silver,
             weights=ua, segs=10, rings=4)
        spike(hb, (sh[0] + s * 0.030 * H, sh[1] + 0.028 * H, 0.0), (sh[0] + s * 0.096 * H, sh[1] + 0.090 * H, -0.012 * H),
              0.016 * H, 0.002 * H, 6, trim, 'trim', col=trim_c, weights=ua)
        ring(hb, wr[0], wr[1] + 0.010 * H, wr[2], 0.032 * H, 0.032 * H, 0.008 * H, trim, 'trim', col=trim_c,
             weights={'forearm_' + side: 0.5, 'hand_' + side: 0.5}, n=12, segs=5)
        ball(hb, (wr[0], wr[1] - 0.018 * H, wr[2] + 0.006 * H), 0.022 * H, 0.024 * H, 0.022 * H, mat, 'metal', col=silver,
             weights={'hand_' + side: 1.0}, segs=8, rings=4)

    # ---- grand floating double Arcane Halo Ring + 6 orbiting rune shards behind shoulders ----
    halo_y = 0.825 * H
    halo_z = -0.094 * H
    halo_r = 0.178 * H
    outer_pts = []
    inner_pts = []
    for k in range(24):
        a = k * (math.tau / 24.0)
        outer_pts.append((math.cos(a) * halo_r, halo_y + math.sin(a) * halo_r, halo_z))
        inner_pts.append((math.cos(a) * halo_r * 0.78, halo_y + math.sin(a) * halo_r * 0.78, halo_z + 0.008 * H))
    closed_tube(hb, outer_pts, [0.011 * H] * 24, 6, trim, 'trim', col=trim_c, weights={'chest': 1.0}, ref=(0, 0, 1))
    closed_tube(hb, inner_pts, [0.006 * H] * 24, 5, mat, 'metal', col=silver, weights={'chest': 1.0}, ref=(0, 0, 1))
    for k in range(6):
        a = k * (math.tau / 6.0) + math.pi / 6.0
        ca, sa = math.cos(a), math.sin(a)
        bx, by = ca * (halo_r * 1.06), halo_y + sa * (halo_r * 1.06)
        tx, ty = ca * (halo_r * 1.46), halo_y + sa * (halo_r * 1.46)
        spike(hb, (bx, by, halo_z), (tx, ty, halo_z - 0.010 * H), 0.016 * H, 0.002 * H, 5,
              trim, 'trim', col=trim_c, weights={'chest': 1.0})
        ball(hb, (ca * halo_r, halo_y + sa * halo_r, halo_z + 0.006 * H),
             0.013 * H, 0.013 * H, 0.013 * H, mat, 'glow', col=glow_c,
             weights={'chest': 1.0}, segs=6, rings=3)

    # ---- enigmatic astral sovereign mask & 5-spire Void Crown ----
    hb0, ht0 = L['headBase'], L['headTop']
    head_rings = [
        {'y': hb0 - 0.010 * H, 'cz': 0.010 * H, 'rx': 0.040 * H, 'rz': 0.048 * H, 'rz_b': 0.042 * H, 'w': {'head': 1.0}, 'shade': 0.84},
        {'y': hb0 + 0.036 * H, 'cz': 0.016 * H, 'rx': 0.048 * H, 'rz': 0.058 * H, 'rz_b': 0.048 * H, 'w': {'head': 1.0}, 'shade': 0.96},
        {'y': hb0 + 0.082 * H, 'cz': 0.010 * H, 'rx': 0.052 * H, 'rz': 0.058 * H, 'rz_b': 0.052 * H, 'w': {'head': 1.0}, 'shade': 1.00},
        {'y': ht0 + 0.010 * H, 'cz': 0.002 * H, 'rx': 0.038 * H, 'rz': 0.044 * H, 'rz_b': 0.044 * H, 'w': {'head': 1.0}, 'shade': 0.94},
    ]
    loft(hb, head_rings, 14, mat, 'metal', col=silver, weights={'head': 1.0}, cap_bottom=True, cap_top=True)
    for sx in (-0.020, 0.020):
        ball(hb, (sx * H, hb0 + 0.058 * H, 0.060 * H), 0.014 * H, 0.007 * H, 0.006 * H, mat, 'glow', col=glow_c,
             weights={'head': 1.0}, segs=8, rings=3)
    ring(hb, 0, hb0 + 0.086 * H, 0.006 * H, 0.056 * H, 0.060 * H, 0.010 * H, trim, 'trim', col=trim_c,
         weights={'head': 1.0}, n=16, segs=5)
    for a_deg, h_add, r_out in ((-64, 0.105, 0.096), (-32, 0.138, 0.072), (0, 0.158, 0.010), (32, 0.138, 0.072), (64, 0.105, 0.096)):
        rad = math.radians(a_deg)
        bx, bz = math.sin(rad) * 0.052 * H, math.cos(rad) * 0.052 * H
        tx, tz = math.sin(rad) * (0.052 + r_out * 0.5) * H, math.cos(rad) * 0.044 * H - 0.012 * H
        spike(hb, (bx, hb0 + 0.090 * H, bz), (tx, ht0 + h_add * H, tz), 0.012 * H, 0.002 * H, 5,
              trim if a_deg != 0 else mat, 'trim' if a_deg != 0 else 'metal',
              col=trim_c if a_deg != 0 else silver, weights={'head': 1.0})
    ball(hb, (0, ht0 + 0.074 * H, 0.014 * H), 0.016 * H, 0.030 * H, 0.016 * H, mat, 'glow', col=glow_c,
         weights={'head': 1.0}, segs=6, rings=3)

    # ---- Abyssal Sovereign Blade held FORWARD (+Z) in right hand (hand_R) ----
    hx, hy, hz = L['wristX'] + 0.006 * H, L['wristY'] - 0.024 * H, L['wristZ'] + 0.012 * H
    tube(hb, [(hx, hy + 0.006 * H, hz - 0.082 * H), (hx, hy - 0.004 * H, hz + 0.068 * H)],
         [0.012 * H, 0.013 * H], 8, mat, 'metal', col=silver,
         weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)
    # crescent arcane crossguard
    ring(hb, hx, hy - 0.004 * H, hz + 0.072 * H, 0.014 * H, 0.044 * H, 0.007 * H, trim, 'trim', col=trim_c,
         weights={'hand_R': 1.0}, n=12, segs=4)
    # curved astral sovereign blade sweeping forward (+Z)
    bpts = [
        (hx, hy - 0.004 * H, hz + 0.076 * H),
        (hx, hy - 0.022 * H, hz + 0.195 * H),
        (hx, hy - 0.052 * H, hz + 0.320 * H),
        (hx, hy - 0.092 * H, hz + 0.435 * H),
    ]
    tube(hb, bpts, [(0.008 * H, 0.024 * H), (0.009 * H, 0.032 * H), (0.007 * H, 0.022 * H), (0.002 * H, 0.004 * H)],
         8, mat, 'metal', col=silver, weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)
    # glowing emerald cutting edge along forward curve
    tube(hb, [(p[0], p[1] - 0.014 * H, p[2] + 0.008 * H) for p in bpts],
         [0.006 * H, 0.007 * H, 0.006 * H, 0.002 * H],
         6, trim, 'trim', col=trim_c, weights={'hand_R': 1.0}, ref=(1, 0, 0), cap_start=True, cap_end=True)

    # ---- hovering emerald void-orb & arcane ring in left hand (hand_L) ----
    lx, ly, lz = -L['wristX'] - 0.012 * H, L['wristY'] - 0.012 * H, L['wristZ'] + 0.044 * H
    ball(hb, (lx, ly, lz), 0.026 * H, 0.026 * H, 0.026 * H, mat, 'glow', col=glow_c,
         weights={'hand_L': 1.0}, segs=10, rings=5)
    ring(hb, lx, ly, lz, 0.044 * H, 0.044 * H, 0.006 * H, trim, 'trim', col=trim_c,
         weights={'hand_L': 1.0}, n=14, segs=4)


def abyssal_sovereign_bones():
    H = 218.0
    L = _abyssal_sovereign_layout(H)
    bones = [b for b in humanoid_bones(L, H, cape=False) if not b[0].startswith(('thigh_', 'shin_', 'foot_'))]
    bones.append(('cape', (0, 0.270 * H, -0.050 * H), (0, 0.020 * H, -0.115 * H), 'hips'))
    return bones

def _hu_base(S, lean_add=0.0, twist=0.0, hip_fwd=0.0, hip_drop=0.0, legR_fwd=0.0, legL_fwd=0.0,
             head_rx=0.0, head_ry=0.0, roll=0.0):
    H = S['H']
    st = S['st']
    th, kn, ft, sp = st
    p = Pose()
    for s, side in ((1, 'R'), (-1, 'L')):
        extra = legR_fwd if side == 'R' else legL_fwd
        p.rot('thigh_' + side, AX_RIGHT, th + extra)
        p.rot('thigh_' + side, AX_FWD, s * sp)
        p.rot('shin_' + side, AX_RIGHT, kn + 0.5 * extra)
        p.rot('foot_' + side, AX_RIGHT, ft - 0.3 * extra)
    lean = S['lean'] + lean_add
    p.rot('hips', AX_RIGHT, lean * 0.36)
    p.rot('hips', AX_UP, twist * 0.32)
    p.rot('hips', AX_FWD, roll * 0.3)
    p.rot('spine', AX_RIGHT, lean * 0.46)
    p.rot('spine', AX_UP, twist * 0.4)
    p.rot('spine', AX_FWD, roll * 0.4)
    p.rot('chest', AX_RIGHT, lean * 0.26)
    p.rot('chest', AX_UP, twist * 0.28)
    p.rot('chest', AX_FWD, roll * 0.3)
    p.rot('neck', AX_RIGHT, -3.5)
    p.rot('head', AX_RIGHT, -4.5 + head_rx)
    p.rot('head', AX_UP, -twist * 0.35 + head_ry)
    drop = (-0.010 * H if not S['float'] else 0.0) + hip_drop * H
    p.loc = (0.0, drop, hip_fwd * H)
    return p


def _hu_guard_arms(p, S):
    ar, al = S['ar'], S['al']
    p.rot('upperarm_R', AX_RIGHT, ar[0]); p.rot('upperarm_R', AX_FWD, ar[1])
    p.rot('forearm_R', AX_RIGHT, ar[2]); p.rot('forearm_R', AX_FWD, ar[3])
    p.rot('hand_R', AX_RIGHT, ar[4]); p.rot('hand_R', AX_FWD, ar[5])
    p.rot('upperarm_L', AX_RIGHT, al[0]); p.rot('upperarm_L', AX_FWD, al[1])
    p.rot('forearm_L', AX_RIGHT, al[2]); p.rot('forearm_L', AX_FWD, al[3])
    p.rot('hand_L', AX_RIGHT, al[4]); p.rot('hand_L', AX_FWD, al[5])


def _hu_idle(S, u):
    H = S['H']
    ph = TAU * u
    b = math.sin(ph)
    sw = math.sin(ph + 0.6)
    p = Pose()
    th, kn, ft, sp = S['st']
    for s, side in ((1, 'R'), (-1, 'L')):
        p.rot('thigh_' + side, AX_RIGHT, th + 0.6 * b)
        p.rot('thigh_' + side, AX_FWD, s * sp)
        p.rot('shin_' + side, AX_RIGHT, kn + 0.5 * b)
        p.rot('foot_' + side, AX_RIGHT, ft)
    p.rot('hips', AX_RIGHT, S['lean'] * 0.35 + 0.8 * b)
    p.rot('hips', AX_FWD, 0.6 * sw)
    p.rot('spine', AX_RIGHT, S['lean'] * 0.45 + 1.5 * b)
    p.rot('chest', AX_RIGHT, S['lean'] * 0.2 + 2.0 * b)
    p.rot('chest', AX_UP, 1.3 * sw)
    p.rot('neck', AX_RIGHT, -3.0 - 1.0 * b)
    p.rot('head', AX_RIGHT, -4.0 - 1.2 * b)
    p.rot('head', AX_UP, -2.5 + 2.8 * sw)
    ar, al = S['ar'], S['al']
    p.rot('upperarm_R', AX_RIGHT, ar[0] + 2.4 * b)
    p.rot('upperarm_R', AX_FWD, ar[1] + 1.2 * sw)
    p.rot('forearm_R', AX_RIGHT, ar[2] + 2.8 * b)
    p.rot('forearm_R', AX_FWD, ar[3])
    p.rot('hand_R', AX_RIGHT, ar[4] + 1.5 * b)
    p.rot('hand_R', AX_FWD, ar[5])
    p.rot('upperarm_L', AX_RIGHT, al[0] + 2.0 * b)
    p.rot('upperarm_L', AX_FWD, al[1] - 1.0 * sw)
    p.rot('forearm_L', AX_RIGHT, al[2] + 2.4 * b)
    p.rot('forearm_L', AX_FWD, al[3])
    p.rot('hand_L', AX_RIGHT, al[4] + 1.2 * b)
    p.rot('hand_L', AX_FWD, al[5])
    p.rot('cape', AX_RIGHT, 4.0 + 2.5 * math.sin(ph + 0.9))
    p.rot('cape', AX_FWD, 2.2 * sw)
    p.rot('canopy', AX_RIGHT, 2.5 * math.sin(ph + 0.4))
    p.rot('canopy', AX_UP, 2.0 * sw)
    if S['float']:
        p.loc = (0.008 * H * sw * 0.4, S['float_amp'] * H * b, 0.0)
    else:
        p.loc = (0.0, -0.010 * H + S['bob'] * H * b, 0.0)
    return p


def _hu_walk(S, u):
    H = S['H']
    ph = TAU * u
    s = math.sin(ph)
    c = math.cos(ph)
    th, kn, ft, sp = S['st']
    stp = S['stride']
    p = Pose()
    if S['float']:
        # robed/floating glide: hips sway and bob, torso counter-twists
        p.rot('hips', AX_RIGHT, S['lean'] * 0.5 + 3.0 + 1.0 * c)
        p.rot('hips', AX_UP, -5.0 * s)
        p.rot('hips', AX_FWD, -2.0 * c)
        p.rot('spine', AX_RIGHT, S['lean'] * 0.6 + 3.5)
        p.rot('spine', AX_UP, 4.0 * s)
        p.rot('chest', AX_RIGHT, 1.5)
        p.rot('chest', AX_UP, 5.5 * s)
        p.rot('neck', AX_RIGHT, -3.5)
        p.rot('head', AX_RIGHT, -4.0)
        p.rot('head', AX_UP, -4.5 * s)
        ar, al = S['ar'], S['al']
        p.rot('upperarm_R', AX_RIGHT, ar[0] + 6.0 * s)
        p.rot('upperarm_R', AX_FWD, ar[1] + 1.0 * c)
        p.rot('forearm_R', AX_RIGHT, ar[2] - 3.0 * s)
        p.rot('forearm_R', AX_FWD, ar[3])
        p.rot('hand_R', AX_RIGHT, ar[4] - 1.5 * s)
        p.rot('hand_R', AX_FWD, ar[5])
        p.rot('upperarm_L', AX_RIGHT, al[0] - 5.0 * s)
        p.rot('upperarm_L', AX_FWD, al[1] - 1.0 * c)
        p.rot('forearm_L', AX_RIGHT, al[2] + 3.0 * s)
        p.rot('forearm_L', AX_FWD, al[3])
        p.rot('hand_L', AX_RIGHT, al[4] + 1.5 * s)
        p.rot('hand_L', AX_FWD, al[5])
        p.rot('cape', AX_RIGHT, 8.0 + 5.0 * s)
        p.rot('cape', AX_FWD, 3.0 * c)
        p.loc = (-0.008 * H * c, S['float_amp'] * H * (0.3 + 0.6 * math.sin(ph + 1.2)), 0.0)
        return p
    thR = -stp * s
    thL = stp * s
    knR = kn + 30.0 * clamp01(0.45 - 0.6 * s)
    knL = kn + 30.0 * clamp01(0.45 + 0.6 * s)
    fR = -0.5 * (thR + knR) + 3.0
    fL = -0.5 * (thL + knL) + 3.0
    p.rot('thigh_R', AX_RIGHT, thR); p.rot('thigh_R', AX_FWD, sp)
    p.rot('shin_R', AX_RIGHT, knR); p.rot('foot_R', AX_RIGHT, fR)
    p.rot('thigh_L', AX_RIGHT, thL); p.rot('thigh_L', AX_FWD, -sp)
    p.rot('shin_L', AX_RIGHT, knL); p.rot('foot_L', AX_RIGHT, fL)
    p.rot('hips', AX_RIGHT, S['lean'] * 0.5 + 3.5)
    p.rot('hips', AX_UP, -6.5 * s)
    p.rot('hips', AX_FWD, -2.2 * c)
    p.rot('spine', AX_RIGHT, S['lean'] * 0.7 + 4.0 + 0.8 * c)
    p.rot('chest', AX_RIGHT, S['lean'] * 0.3 + 2.0)
    p.rot('chest', AX_UP, 8.5 * s)
    p.rot('neck', AX_RIGHT, -4.0)
    p.rot('head', AX_RIGHT, -4.0)
    p.rot('head', AX_UP, -5.0 * s)
    ar, al = S['ar'], S['al']
    swing = S.get('armswing', 11.0)
    p.rot('upperarm_R', AX_RIGHT, ar[0] + swing * s)
    p.rot('upperarm_R', AX_FWD, ar[1] + 1.2 * c)
    p.rot('forearm_R', AX_RIGHT, ar[2] - 4.0 * s)
    p.rot('forearm_R', AX_FWD, ar[3])
    p.rot('hand_R', AX_RIGHT, ar[4] - 1.5 * s)
    p.rot('hand_R', AX_FWD, ar[5])
    p.rot('upperarm_L', AX_RIGHT, al[0] - swing * 1.1 * s)
    p.rot('upperarm_L', AX_FWD, al[1] - 1.0 * c)
    p.rot('forearm_L', AX_RIGHT, al[2] + 3.5 * s)
    p.rot('forearm_L', AX_FWD, al[3])
    p.rot('hand_L', AX_RIGHT, al[4] + 1.5 * s)
    p.rot('hand_L', AX_FWD, al[5])
    p.rot('cape', AX_RIGHT, 6.0 + 4.5 * s)
    p.rot('cape', AX_FWD, 3.0 * c)
    p.rot('canopy', AX_RIGHT, 4.0 * s)
    p.loc = (-0.006 * H * c, -0.012 * H + 0.009 * H * c * c, 0.0)
    return p


def _hu_alert(S, u, dur=None):
    dur = dur or CLIP_DUR['Alert']
    t = u * dur
    H = S['H']
    st = S['st']
    ar, al = S['ar'], S['al']
    lean = S['lean']

    def mk(up, shake=0.0):
        th, kn, ft, sp = st
        p = Pose()
        for s, side in ((1, 'R'), (-1, 'L')):
            p.rot('thigh_' + side, AX_RIGHT, th - 1.5 * up)
            p.rot('thigh_' + side, AX_FWD, s * (sp + 1.2 * up))
            p.rot('shin_' + side, AX_RIGHT, kn - 4.0 * up)
            p.rot('foot_' + side, AX_RIGHT, ft + 2.0 * up)
        p.rot('hips', AX_RIGHT, lean * 0.4 - 7.0 * up)
        p.rot('hips', AX_UP, -5.0 * up)
        p.rot('spine', AX_RIGHT, lean * 0.5 - 4.0 * up)
        p.rot('chest', AX_RIGHT, lean * 0.3 - 5.0 * up)
        p.rot('chest', AX_UP, 3.0 * up)
        p.rot('neck', AX_RIGHT, -3.0 - 4.0 * up)
        p.rot('head', AX_RIGHT, -4.0 - 8.0 * up)
        p.rot('head', AX_UP, 6.0 * up)
        p.rot('upperarm_R', AX_RIGHT, ar[0] - 40.0 * up - 6.0 * shake)
        p.rot('upperarm_R', AX_FWD, ar[1] + 12.0 * up)
        p.rot('forearm_R', AX_RIGHT, ar[2] - 12.0 * up)
        p.rot('forearm_R', AX_FWD, ar[3] - 4.0 * up)
        p.rot('hand_R', AX_RIGHT, ar[4] - 6.0 * up)
        p.rot('hand_R', AX_FWD, ar[5])
        p.rot('upperarm_L', AX_RIGHT, al[0] - 26.0 * up + 5.0 * shake)
        p.rot('upperarm_L', AX_FWD, al[1] - 14.0 * up)
        p.rot('forearm_L', AX_RIGHT, al[2] - 10.0 * up)
        p.rot('forearm_L', AX_FWD, al[3] + 4.0 * up)
        p.rot('hand_L', AX_RIGHT, al[4] - 4.0 * up)
        p.rot('hand_L', AX_FWD, al[5])
        p.rot('cape', AX_RIGHT, 4.0 - 9.0 * up + 2.5 * shake)
        p.rot('canopy', AX_RIGHT, -6.0 * up + 2.0 * shake)
        drop = (0.0 if S['float'] else -0.010 * H) + 0.014 * H * up
        p.loc = (0.0, drop, 0.0)
        return p

    keys = [(0.0, mk(0.0)), (0.12, mk(1.0)), (0.26, mk(1.06, 0.55)), (dur, mk(0.72, 0.1))]
    return Timeline(keys, dur).sample(t)


def _hu_attack(S, u, dur=None):
    dur = dur or CLIP_DUR['Attack']
    t = u * dur
    H = S['H']
    st = S['st']
    ar, al = S['ar'], S['al']
    lean = S['lean']
    swing = S.get('attack_swing', 1.0)

    def mk(lean_add, twist, hip_fwd, hip_drop, legR, legL, ua_off, fa_off, l_ua_off, l_fa_off, head_ry=0.0):
        p = _hu_base(S, lean_add=lean_add, twist=twist, hip_fwd=hip_fwd, hip_drop=hip_drop,
                     legR_fwd=legR, legL_fwd=legL, head_ry=head_ry)
        p.rot('upperarm_R', AX_RIGHT, ar[0] + ua_off * swing)
        p.rot('upperarm_R', AX_FWD, ar[1])
        p.rot('forearm_R', AX_RIGHT, ar[2] + fa_off * swing)
        p.rot('forearm_R', AX_FWD, ar[3])
        p.rot('hand_R', AX_RIGHT, ar[4] + fa_off * 0.3 * swing)
        p.rot('hand_R', AX_FWD, ar[5])
        p.rot('upperarm_L', AX_RIGHT, al[0] + l_ua_off * swing)
        p.rot('upperarm_L', AX_FWD, al[1])
        p.rot('forearm_L', AX_RIGHT, al[2] + l_fa_off * swing)
        p.rot('forearm_L', AX_FWD, al[3])
        p.rot('hand_L', AX_RIGHT, al[4])
        p.rot('hand_L', AX_FWD, al[5])
        return p

    g = mk(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    g.rot('cape', AX_RIGHT, 4.0)
    # windup: twist right, weapon arm raised up
    wu = mk(-4.0, 22.0, 0.0, -0.004, 8.0, -8.0, -62.0, -26.0, -8.0, -8.0, -8.0)
    wu.rot('cape', AX_RIGHT, 9.0)
    # strike: twist left, arm sweeps forward-down
    st_p = mk(14.0, -24.0, 0.016, -0.010, 10.0, -16.0, -30.0, 40.0, 22.0, 12.0, 6.0)
    st_p.rot('cape', AX_RIGHT, -3.0)
    # follow-through
    ft = mk(9.0, -16.0, 0.010, -0.008, 9.0, -12.0, -10.0, 16.0, 12.0, 6.0, 3.0)
    ft.rot('cape', AX_RIGHT, 1.0)
    keys = [(0.0, g), (0.17, wu), (0.31, st_p), (0.44, ft), (dur, g)]
    return Timeline(keys, dur).sample(t)


def _hu_cast(S, u, dur=None):
    dur = dur or CLIP_DUR['Cast']
    t = u * dur
    H = S['H']
    st = S['st']
    ar, al = S['ar'], S['al']
    lean = S['lean']
    thrust = S.get('cast_thrust', 1.0)

    def mk(lean_add, twist, hip_fwd, hip_drop, r_ua, r_fwd, r_fa, r_h, l_ua, l_fwd, l_fa, l_h):
        p = _hu_base(S, lean_add=lean_add, twist=twist, hip_fwd=hip_fwd, hip_drop=hip_drop)
        p.rot('upperarm_R', AX_RIGHT, r_ua)
        p.rot('upperarm_R', AX_FWD, r_fwd)
        p.rot('forearm_R', AX_RIGHT, r_fa)
        p.rot('forearm_R', AX_FWD, 0.0)
        p.rot('hand_R', AX_RIGHT, r_h)
        p.rot('hand_R', AX_FWD, 0.0)
        p.rot('upperarm_L', AX_RIGHT, l_ua)
        p.rot('upperarm_L', AX_FWD, l_fwd)
        p.rot('forearm_L', AX_RIGHT, l_fa)
        p.rot('forearm_L', AX_FWD, 0.0)
        p.rot('hand_L', AX_RIGHT, l_h)
        p.rot('hand_L', AX_FWD, 0.0)
        return p

    g = mk(0.0, 0.0, 0.0, 0.0, ar[0], ar[1], ar[2], ar[4], al[0], al[1], al[2], al[4])
    g.rot('cape', AX_RIGHT, 4.0)
    # raise: casting arm lifts high, off-hand rises to chest
    ra = mk(-4.0, 8.0, 0.0, -0.002, ar[0] - 52.0, ar[1] + 4.0, ar[2] - 16.0, ar[4] - 8.0,
            al[0] - 12.0, al[1] + 4.0, al[2] - 12.0, al[4] - 4.0)
    ra.rot('cape', AX_RIGHT, 10.0)
    # thrust: arm extends forward, torso twists in, leans in
    th = mk(8.0, -12.0, 0.012, -0.005, ar[0] - 48.0, ar[1] - 4.0, ar[2] + 44.0, ar[4] + 12.0,
            al[0] + 14.0, al[1] + 4.0, al[2] + 18.0, al[4])
    th.rot('cape', AX_RIGHT, -4.0)
    # recoil
    rc = mk(4.0, -6.0, 0.006, -0.002, ar[0] - 30.0, ar[1], ar[2] + 14.0, ar[4] + 4.0,
            al[0] + 6.0, al[1], al[2] + 8.0, al[4])
    rc.rot('cape', AX_RIGHT, 1.0)
    keys = [(0.0, g), (0.12, ra), (0.26, th), (0.36, rc), (dur, g)]
    return Timeline(keys, dur).sample(t)


def _hu_slam(S, u, dur=None):
    dur = dur or CLIP_DUR['Slam']
    t = u * dur
    H = S['H']
    st = S['st']
    ar, al = S['ar'], S['al']
    lean = S['lean']
    up_deg = S.get('slam_up', 118.0)
    down_deg = S.get('slam_down', 58.0)

    def mk(lean_add, twist, hip_drop, hip_fwd, knee_add, arm_up, arm_down, l_arm_up, l_arm_down, head_rx=0.0):
        p = Pose()
        th, kn, ft, sp = st
        for s, side in ((1, 'R'), (-1, 'L')):
            p.rot('thigh_' + side, AX_RIGHT, th - knee_add * 0.35)
            p.rot('thigh_' + side, AX_FWD, s * (sp + 0.25 * knee_add))
            p.rot('shin_' + side, AX_RIGHT, kn + knee_add)
            p.rot('foot_' + side, AX_RIGHT, ft - knee_add * 0.35)
        p.rot('hips', AX_RIGHT, (lean + lean_add) * 0.5)
        p.rot('hips', AX_UP, twist * 0.3)
        p.rot('spine', AX_RIGHT, (lean + lean_add) * 0.6)
        p.rot('spine', AX_UP, twist * 0.3)
        p.rot('chest', AX_RIGHT, (lean + lean_add) * 0.35)
        p.rot('chest', AX_UP, twist * 0.2)
        p.rot('neck', AX_RIGHT, -4.0 + head_rx * 0.4)
        p.rot('head', AX_RIGHT, -5.0 + head_rx)
        p.rot('head', AX_UP, -twist * 0.3)
        drop = (0.0 if S['float'] else -0.010 * H) + hip_drop * H
        p.loc = (0.0, drop, hip_fwd * H)
        p.rot('upperarm_R', AX_RIGHT, ar[0] - arm_up + arm_down)
        p.rot('upperarm_R', AX_FWD, ar[1] + 0.4 * arm_up)
        p.rot('forearm_R', AX_RIGHT, ar[2] - 0.28 * arm_up + 0.15 * arm_down)
        p.rot('forearm_R', AX_FWD, ar[3])
        p.rot('hand_R', AX_RIGHT, ar[4] - 0.1 * arm_up)
        p.rot('hand_R', AX_FWD, ar[5])
        p.rot('upperarm_L', AX_RIGHT, al[0] - l_arm_up + l_arm_down)
        p.rot('upperarm_L', AX_FWD, al[1] - 0.35 * l_arm_up)
        p.rot('forearm_L', AX_RIGHT, al[2] - 0.28 * l_arm_up + 0.12 * l_arm_down)
        p.rot('forearm_L', AX_FWD, al[3])
        p.rot('hand_L', AX_RIGHT, al[4] - 0.1 * l_arm_up)
        p.rot('hand_L', AX_FWD, al[5])
        return p

    g = mk(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    g.rot('cape', AX_RIGHT, 4.0)
    # windup: arms rise overhead, lean back, crouch, brace wide
    w1 = mk(-8.0, 0.0, -0.006, 0.0, 12.0, up_deg * 0.72, 0.0, up_deg * 0.66, 0.0, -6.0)
    w1.rot('cape', AX_RIGHT, 13.0)
    w2 = mk(-14.0, 0.0, -0.010, 0.0, 18.0, up_deg, 0.0, up_deg * 0.92, 0.0, -10.0)
    w2.rot('cape', AX_RIGHT, 17.0)
    # slam down: arms sweep forward-down, lean forward, deep crouch
    d1 = mk(30.0, -4.0, -0.045, 0.014, 36.0, 0.0, down_deg, 0.0, down_deg * 0.9, 14.0)
    d1.rot('cape', AX_RIGHT, -8.0)
    d2 = mk(32.0, -4.0, -0.048, 0.016, 38.0, 0.0, down_deg * 1.08, 0.0, down_deg * 0.98, 15.0)
    d2.rot('cape', AX_RIGHT, -9.0)
    r1 = mk(10.0, -2.0, -0.018, 0.006, 16.0, up_deg * 0.24, down_deg * 0.24, up_deg * 0.22, down_deg * 0.22, 4.0)
    r1.rot('cape', AX_RIGHT, 2.0)
    keys = [(0.0, g), (0.34, w1), (0.58, w2), (0.72, w2), (0.90, d1), (1.02, d2), (dur, r1)]
    return Timeline(keys, dur).sample(t)


def _hu_hit(S, u, dur=None):
    dur = dur or CLIP_DUR['Hit']
    t = u * dur
    H = S['H']
    st = S['st']
    ar, al = S['ar'], S['al']
    lean = S['lean']

    def mk(recoil, hip_drop, hip_back, twist, roll, knee_add, arm_up, head_rx, head_ry):
        th, kn, ft, sp = st
        p = Pose()
        for s, side in ((1, 'R'), (-1, 'L')):
            p.rot('thigh_' + side, AX_RIGHT, th + recoil * 1.4 - knee_add * 0.4)
            p.rot('thigh_' + side, AX_FWD, s * (sp + 0.5 * recoil))
            p.rot('shin_' + side, AX_RIGHT, kn + knee_add)
            p.rot('foot_' + side, AX_RIGHT, ft - recoil * 1.0 - knee_add * 0.3)
        p.rot('hips', AX_RIGHT, (lean - 14.0 * recoil) * 0.4)
        p.rot('hips', AX_UP, twist * 0.3)
        p.rot('hips', AX_FWD, roll * 0.35)
        p.rot('spine', AX_RIGHT, (lean - 16.0 * recoil) * 0.45)
        p.rot('spine', AX_UP, twist * 0.4)
        p.rot('spine', AX_FWD, roll * 0.4)
        p.rot('chest', AX_RIGHT, (lean - 10.0 * recoil) * 0.3)
        p.rot('chest', AX_UP, twist * 0.3)
        p.rot('chest', AX_FWD, roll * 0.25)
        p.rot('neck', AX_RIGHT, -3.5 - 6.0 * recoil)
        p.rot('head', AX_RIGHT, -4.5 - 9.0 * recoil + head_rx)
        p.rot('head', AX_UP, head_ry)
        drop = (0.0 if S['float'] else -0.010 * H) + hip_drop * H
        p.loc = (0.0, drop, -hip_back * H)
        p.rot('upperarm_R', AX_RIGHT, ar[0] - 36.0 * arm_up - 8.0 * recoil)
        p.rot('upperarm_R', AX_FWD, ar[1] + 8.0 * arm_up)
        p.rot('forearm_R', AX_RIGHT, ar[2] + 20.0 * arm_up)
        p.rot('forearm_R', AX_FWD, ar[3])
        p.rot('hand_R', AX_RIGHT, ar[4] + 6.0 * arm_up)
        p.rot('hand_R', AX_FWD, ar[5])
        p.rot('upperarm_L', AX_RIGHT, al[0] - 26.0 * arm_up - 6.0 * recoil)
        p.rot('upperarm_L', AX_FWD, al[1] - 10.0 * arm_up)
        p.rot('forearm_L', AX_RIGHT, al[2] + 14.0 * arm_up)
        p.rot('forearm_L', AX_FWD, al[3])
        p.rot('hand_L', AX_RIGHT, al[4] + 4.0 * arm_up)
        p.rot('hand_L', AX_FWD, al[5])
        return p

    g = mk(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    g.rot('cape', AX_RIGHT, 4.0)
    hitp = mk(1.0, -0.010, 0.010, 12.0, 5.0, 12.0, 1.0, 4.0, 7.0)
    hitp.rot('cape', AX_RIGHT, 13.0)
    reb = mk(0.35, -0.004, 0.004, -4.0, -2.0, 5.0, 0.45, -1.0, -2.0)
    reb.rot('cape', AX_RIGHT, 6.0)
    keys = [(0.0, g), (0.065, hitp), (0.15, reb), (dur, g)]
    return Timeline(keys, dur).sample(t)


def _hu_death(S, u, dur=None):
    dur = dur or CLIP_DUR['Death']
    t = u * dur
    H = S['H']
    st = S['st']
    ar, al = S['ar'], S['al']
    lean = S['lean']
    dropF = S.get('death_drop', 0.42)
    back = S.get('death_back', True)
    pitch = -76.0 if back else 76.0
    spread = S.get('death_spread', 1.0)

    def mk(stag, drop_frac, pitch_frac, twist, roll, knee_add, arm_r, arm_l, head_rx, head_ry, head_roll):
        th, kn, ft, sp = st
        p = Pose()
        for s, side in ((1, 'R'), (-1, 'L')):
            p.rot('thigh_' + side, AX_RIGHT, th + stag * 6.0 - pitch_frac * 30.0 * 0.6 + knee_add * 0.5)
            p.rot('thigh_' + side, AX_FWD, s * (sp + 0.8 * stag + 0.9 * pitch_frac * spread))
            p.rot('shin_' + side, AX_RIGHT, kn + stag * 14.0 + knee_add)
            p.rot('foot_' + side, AX_RIGHT, ft - 6.0 * stag - 0.3 * knee_add)
        p.rot('hips', AX_RIGHT, lean * 0.3 + pitch * pitch_frac + 10.0 * stag)
        p.rot('hips', AX_UP, twist * 0.3)
        p.rot('hips', AX_FWD, roll * 0.4)
        p.rot('spine', AX_RIGHT, lean * 0.4 + pitch * pitch_frac * 0.4 + 8.0 * stag)
        p.rot('spine', AX_UP, twist * 0.25)
        p.rot('spine', AX_FWD, roll * 0.35)
        p.rot('chest', AX_RIGHT, lean * 0.2 + pitch * pitch_frac * 0.2 + 4.0 * stag)
        p.rot('chest', AX_UP, twist * 0.15)
        p.rot('chest', AX_FWD, roll * 0.2)
        p.rot('neck', AX_RIGHT, -3.0 - 10.0 * stag - 6.0 * pitch_frac)
        p.rot('head', AX_RIGHT, -4.0 + head_rx * stag - 4.0 * pitch_frac)
        p.rot('head', AX_UP, head_ry * stag)
        p.rot('head', AX_FWD, head_roll * pitch_frac)
        drop = (0.0 if S['float'] else -0.010 * H) - dropF * H * drop_frac
        p.loc = (0.0, drop, -0.008 * H * stag)
        p.rot('upperarm_R', AX_RIGHT, ar[0] + arm_r[0])
        p.rot('upperarm_R', AX_FWD, ar[1] + arm_r[1])
        p.rot('forearm_R', AX_RIGHT, ar[2] + arm_r[2])
        p.rot('forearm_R', AX_FWD, ar[3] + arm_r[3])
        p.rot('hand_R', AX_RIGHT, ar[4] + arm_r[4])
        p.rot('hand_R', AX_FWD, ar[5])
        p.rot('upperarm_L', AX_RIGHT, al[0] + arm_l[0])
        p.rot('upperarm_L', AX_FWD, al[1] + arm_l[1])
        p.rot('forearm_L', AX_RIGHT, al[2] + arm_l[2])
        p.rot('forearm_L', AX_FWD, al[3] + arm_l[3])
        p.rot('hand_L', AX_RIGHT, al[4] + arm_l[4])
        p.rot('hand_L', AX_FWD, al[5])
        return p

    g = mk(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, (0, 0, 0, 0, 0), (0, 0, 0, 0, 0), 0.0, 0.0, 0.0)
    g.rot('cape', AX_RIGHT, 4.0)
    # stagger: arms thrown up, body arches back
    st1 = mk(1.0, 0.05, 0.0, 14.0, 5.0, 14.0, (-34.0, 10.0, 14.0, 2.0, 6.0), (-26.0, -9.0, 10.0, 0.0, 4.0), -3.0, 8.0, 0.0)
    st1.rot('cape', AX_RIGHT, 15.0)
    # buckle: knees fold, torso pitches forward/backward
    bk = mk(0.7, 0.5, 0.4, 8.0, 3.0, 36.0, (-14.0, 4.0, -8.0, 0.0, 0.0), (-10.0, -5.0, -6.0, 0.0, 0.0), -2.0, 4.0, 2.0)
    bk.rot('cape', AX_RIGHT, 8.0)
    # collapse: torso flat, arms sprawled
    cl = mk(0.35, 1.0, 1.0, 2.0, 1.0, 52.0, (-30.0 * spread, 26.0 * spread, -4.0, 4.0, 0.0), (-24.0 * spread, -30.0 * spread, -4.0, -4.0, 0.0), 0.0, -6.0, 8.0 * spread)
    cl.rot('cape', AX_RIGHT, 1.0)
    st2 = mk(0.3, 1.05, 1.04, 1.0, 0.5, 54.0, (-31.0 * spread, 27.0 * spread, -4.0, 4.0, 0.0), (-25.0 * spread, -31.0 * spread, -4.0, -4.0, 0.0), 0.0, -6.0, 9.0 * spread)
    st2.rot('cape', AX_RIGHT, 0.0)
    keys = [(0.0, g), (0.10, st1), (0.34, bk), (0.62, cl), (0.86, st2), (dur, st2)]
    return Timeline(keys, dur).sample(t)


def hu_clips(S):
    return {
        'Idle': lambda u: _hu_idle(S, u),
        'Walk': lambda u: _hu_walk(S, u),
        'Alert': lambda u: _hu_alert(S, u),
        'Attack': S.get('attack_fn') or (lambda u: _hu_attack(S, u)),
        'Cast': S.get('cast_fn') or (lambda u: _hu_cast(S, u)),
        'Slam': S.get('slam_fn') or (lambda u: _hu_slam(S, u)),
        'Hit': lambda u: _hu_hit(S, u),
        'Death': lambda u: _hu_death(S, u),
    }


# ---- zombie custom attack: shamble-windup grab lunge ----
def _zombie_attack(S, u):
    dur = CLIP_DUR['Attack']
    t = u * dur
    H = S['H']
    st = S['st']

    def mk(lean_add, twist, hip_fwd, hip_drop, r_ua, r_fwd, r_fa, l_ua, l_fwd, l_fa, head_rx):
        p = _hu_base(S, lean_add=lean_add, twist=twist, hip_fwd=hip_fwd, hip_drop=hip_drop, head_rx=head_rx)
        p.rot('upperarm_R', AX_RIGHT, r_ua); p.rot('upperarm_R', AX_FWD, r_fwd)
        p.rot('forearm_R', AX_RIGHT, r_fa); p.rot('hand_R', AX_RIGHT, -6.0)
        p.rot('upperarm_L', AX_RIGHT, l_ua); p.rot('upperarm_L', AX_FWD, l_fwd)
        p.rot('forearm_L', AX_RIGHT, l_fa); p.rot('hand_L', AX_RIGHT, -6.0)
        return p

    g = mk(0.0, 0.0, 0.0, 0.0, -62.0, 4.0, -24.0, -58.0, -4.0, -28.0, 0.0)
    g.rot('cape', AX_RIGHT, 4.0)
    wu = mk(-6.0, 10.0, -0.004, -0.006, -96.0, 8.0, -34.0, -90.0, -6.0, -38.0, -5.0)
    wu.rot('cape', AX_RIGHT, 9.0)
    stp = mk(14.0, -8.0, 0.020, -0.010, -70.0, -6.0, -10.0, -68.0, -6.0, -12.0, 7.0)
    stp.rot('cape', AX_RIGHT, -5.0)
    ft = mk(9.0, -5.0, 0.012, -0.008, -64.0, -3.0, -16.0, -62.0, -3.0, -18.0, 4.0)
    ft.rot('cape', AX_RIGHT, 0.0)
    keys = [(0.0, g), (0.17, wu), (0.30, stp), (0.42, ft), (dur, g)]
    return Timeline(keys, dur).sample(t)


# ---- spider custom clips ----
SPIDER_LEG_PHASE = [0.0, 1.6, 3.2, 4.8]


def _spider_set_legs(p, lift=0.0, swing=0.0, front_swing=0.0, curl=0.0, off=0.0, lift_ph=0.0, swing_ph=0.0, dead_curl=0.0):
    """Apply rotations to the eight spider legs. lift>0 raises knees, swing>0
    swings legs forward, curl>0 folds the lower legs under."""
    for li, leg in enumerate(SPIDER_LEGS):
        sgn = 1.0 if leg['side'] == 'R' else -1.0
        u = leg['upper']
        lo = leg['lower']
        ph = off + SPIDER_LEG_PHASE[leg['k']]
        lf = lift * sgn
        sw = swing * math.sin(ph) + front_swing
        # upper leg: raise knee (AX_FWD * sgn), swing fore/aft (AX_RIGHT)
        p.rot(u, AX_FWD, lf)
        p.rot(u, AX_RIGHT, sw)
        # lower leg: fold (AX_FWD * sgn * curl) + counter-swing
        p.rot(lo, AX_FWD, (curl - dead_curl) * sgn)
        p.rot(lo, AX_RIGHT, -sw * 0.75)


def spider_clips():
    H = 48.0

    def idle(u):
        ph = TAU * u
        b = math.sin(ph)
        sw = math.sin(ph + 0.5)
        p = Pose()
        p.rot('body', AX_RIGHT, 2.0 + 1.6 * b)
        p.rot('body', AX_FWD, 1.6 * sw)
        p.rot('abdomen', AX_RIGHT, 2.5 + 2.0 * math.sin(ph + 0.8))
        p.rot('abdomen', AX_UP, 2.0 * sw)
        p.rot('head', AX_RIGHT, -2.5 + 1.2 * math.sin(ph + 0.4))
        p.rot('head', AX_UP, 3.0 * sw)
        for li, leg in enumerate(SPIDER_LEGS):
            sgn = 1.0 if leg['side'] == 'R' else -1.0
            tw = 2.0 * math.sin(ph + li * 0.8)
            p.rot(leg['upper'], AX_FWD, sgn * (1.6 + 1.4 * tw))
            p.rot(leg['upper'], AX_RIGHT, 0.6 * tw)
            p.rot(leg['lower'], AX_FWD, -sgn * (1.2 + 1.0 * math.sin(ph + li * 0.8 + 1.0)))
        return p

    def walk(u):
        ph = TAU * u
        s = math.sin(ph)
        c = math.cos(ph)
        p = Pose()
        p.rot('body', AX_RIGHT, 2.5 + 1.6 * math.sin(ph * 2))
        p.rot('body', AX_FWD, 2.4 * s)
        p.rot('abdomen', AX_RIGHT, 2.5 * math.sin(ph + 0.6) + 1.5)
        p.rot('abdomen', AX_UP, 4.0 * s)
        p.rot('head', AX_RIGHT, -2.0 + 1.5 * math.sin(ph * 2 + 0.4))
        p.rot('head', AX_UP, 4.0 * math.sin(ph + 0.5))
        for li, leg in enumerate(SPIDER_LEGS):
            sgn = 1.0 if leg['side'] == 'R' else -1.0
            off = SPIDER_LEG_PHASE[leg['k']] + (math.pi if leg['side'] == 'L' else 0.0)
            phl = ph + off
            lift = max(0.0, math.sin(phl + 0.9)) * 15.0
            swing = 11.0 * math.cos(phl)
            p.rot(leg['upper'], AX_FWD, sgn * lift)
            p.rot(leg['upper'], AX_RIGHT, swing)
            p.rot(leg['lower'], AX_FWD, sgn * (-lift * 0.55 - 3.0))
            p.rot(leg['lower'], AX_RIGHT, -swing * 0.5 - 3.0 * math.sin(phl + 0.3))
        return p

    def alert(u, dur=CLIP_DUR['Alert']):
        t = u * dur

        def mk(up, shake=0.0):
            p = Pose()
            p.rot('body', AX_RIGHT, -16.0 * up + 1.5 * shake)
            p.rot('body', AX_UP, -4.0 * up)
            p.rot('abdomen', AX_RIGHT, -12.0 * up + 2.0 * shake)
            p.rot('head', AX_RIGHT, -10.0 * up)
            p.rot('head', AX_UP, 5.0 * up)
            for li, leg in enumerate(SPIDER_LEGS):
                sgn = 1.0 if leg['side'] == 'R' else -1.0
                front = li < 4
                if front:
                    p.rot(leg['upper'], AX_FWD, sgn * (20.0 * up + 2.0 * shake))
                    p.rot(leg['upper'], AX_RIGHT, -8.0 * up)
                    p.rot(leg['lower'], AX_FWD, -sgn * (12.0 * up))
                    p.rot(leg['lower'], AX_RIGHT, 10.0 * up)
                else:
                    p.rot(leg['upper'], AX_FWD, -sgn * (7.0 * up))
                    p.rot(leg['upper'], AX_RIGHT, 4.0 * up)
                    p.rot(leg['lower'], AX_FWD, sgn * (4.0 * up))
            return p

        keys = [(0.0, mk(0.0)), (0.12, mk(1.0)), (0.26, mk(1.06, 0.5)), (dur, mk(0.68, 0.08))]
        return Timeline(keys, dur).sample(t)

    def attack(u, dur=CLIP_DUR['Attack']):
        t = u * dur

        def mk(pitch, hip_lift, front_lift, front_swing, curl, twist=0.0, head_rx=0.0, head_ry=0.0):
            p = Pose()
            p.rot('body', AX_RIGHT, pitch)
            p.rot('body', AX_UP, twist)
            p.rot('abdomen', AX_RIGHT, pitch * 0.55 + 2.0)
            p.rot('head', AX_RIGHT, head_rx)
            p.rot('head', AX_UP, head_ry)
            for li, leg in enumerate(SPIDER_LEGS):
                sgn = 1.0 if leg['side'] == 'R' else -1.0
                front = li < 4
                if front:
                    p.rot(leg['upper'], AX_FWD, sgn * front_lift)
                    p.rot(leg['upper'], AX_RIGHT, front_swing)
                    p.rot(leg['lower'], AX_FWD, -sgn * curl)
                    p.rot(leg['lower'], AX_RIGHT, -front_swing * 0.6)
                else:
                    p.rot(leg['upper'], AX_FWD, -sgn * hip_lift)
                    p.rot(leg['upper'], AX_RIGHT, -hip_lift * 0.4)
                    p.rot(leg['lower'], AX_FWD, sgn * hip_lift * 0.4)
            return p

        g = mk(2.0, 0.0, 1.5, 0.0, 0.0)
        wu = mk(-22.0, -10.0, 24.0, -6.0, 8.0, twist=6.0, head_rx=-8.0)
        stp = mk(20.0, 12.0, -6.0, 18.0, -6.0, twist=-6.0, head_rx=10.0, head_ry=-5.0)
        ft = mk(14.0, 8.0, 2.0, 10.0, 0.0, twist=-4.0, head_rx=7.0)
        keys = [(0.0, g), (0.17, wu), (0.30, stp), (0.42, ft), (dur, g)]
        return Timeline(keys, dur).sample(t)

    def cast(u, dur=CLIP_DUR['Cast']):
        t = u * dur

        def mk(pitch, head_rx, front_lift, front_swing, curl, abdomen_rx=0.0):
            p = Pose()
            p.rot('body', AX_RIGHT, pitch)
            p.rot('abdomen', AX_RIGHT, abdomen_rx)
            p.rot('head', AX_RIGHT, head_rx)
            for li, leg in enumerate(SPIDER_LEGS):
                sgn = 1.0 if leg['side'] == 'R' else -1.0
                front = li < 4
                if front:
                    p.rot(leg['upper'], AX_FWD, sgn * front_lift)
                    p.rot(leg['upper'], AX_RIGHT, front_swing)
                    p.rot(leg['lower'], AX_FWD, -sgn * curl)
                    p.rot(leg['lower'], AX_RIGHT, -front_swing * 0.5)
                else:
                    p.rot(leg['upper'], AX_FWD, -sgn * 4.0)
            return p

        g = mk(2.0, 0.0, 1.5, 0.0, 0.0)
        ra = mk(-14.0, -12.0, 20.0, -4.0, 7.0, -6.0)
        th = mk(9.0, 8.0, 6.0, 12.0, -4.0, 5.0)
        rc = mk(4.0, 3.0, 4.0, 4.0, 0.0, 2.0)
        keys = [(0.0, g), (0.11, ra), (0.25, th), (0.35, rc), (dur, g)]
        return Timeline(keys, dur).sample(t)

    def slam(u, dur=CLIP_DUR['Slam']):
        t = u * dur

        def mk(pitch, front_lift, front_swing, curl, abdomen_rx, head_rx=0.0):
            p = Pose()
            p.rot('body', AX_RIGHT, pitch)
            p.rot('abdomen', AX_RIGHT, abdomen_rx)
            p.rot('head', AX_RIGHT, head_rx)
            for li, leg in enumerate(SPIDER_LEGS):
                sgn = 1.0 if leg['side'] == 'R' else -1.0
                front = li < 4
                if front:
                    p.rot(leg['upper'], AX_FWD, sgn * front_lift)
                    p.rot(leg['upper'], AX_RIGHT, front_swing)
                    p.rot(leg['lower'], AX_FWD, -sgn * curl)
                    p.rot(leg['lower'], AX_RIGHT, -front_swing * 0.7)
                else:
                    p.rot(leg['upper'], AX_FWD, -sgn * (front_lift * 0.4))
                    p.rot(leg['lower'], AX_FWD, sgn * (curl * 0.5))
            return p

        g = mk(2.0, 1.5, 0.0, 0.0, 2.0)
        w1 = mk(-22.0, 26.0, -4.0, 10.0, -14.0, -8.0)
        w2 = mk(-28.0, 32.0, -6.0, 12.0, -18.0, -10.0)
        d1 = mk(25.0, 4.0, 18.0, 4.0, 6.0, 12.0)
        d2 = mk(27.0, 5.0, 20.0, 5.0, 7.0, 13.0)
        r1 = mk(10.0, 10.0, 8.0, 2.0, 3.0, 5.0)
        keys = [(0.0, g), (0.34, w1), (0.58, w2), (0.72, w2), (0.90, d1), (1.02, d2), (dur, r1)]
        return Timeline(keys, dur).sample(t)

    def hit(u, dur=CLIP_DUR['Hit']):
        t = u * dur

        def mk(pitch, twist, roll, abd, head_rx, leg_lift, leg_sw):
            p = Pose()
            p.rot('body', AX_RIGHT, pitch)
            p.rot('body', AX_UP, twist)
            p.rot('body', AX_FWD, roll)
            p.rot('abdomen', AX_RIGHT, abd)
            p.rot('abdomen', AX_UP, twist * 0.5)
            p.rot('head', AX_RIGHT, head_rx)
            for li, leg in enumerate(SPIDER_LEGS):
                sgn = 1.0 if leg['side'] == 'R' else -1.0
                p.rot(leg['upper'], AX_FWD, sgn * leg_lift)
                p.rot(leg['upper'], AX_RIGHT, leg_sw)
                p.rot(leg['lower'], AX_FWD, -sgn * leg_lift * 0.6)
            return p

        g = mk(2.0, 0.0, 0.0, 2.0, 0.0, 1.5, 0.0)
        hp = mk(7.0, 10.0, -5.0, -11.0, 8.0, 11.0, 8.0)
        rb = mk(-2.0, -4.0, 2.0, 1.0, -2.0, 3.0, 2.0)
        keys = [(0.0, g), (0.065, hp), (0.15, rb), (dur, g)]
        return Timeline(keys, dur).sample(t)

    def death(u, dur=CLIP_DUR['Death']):
        t = u * dur

        def mk(pitch, roll, abd, head_rx, up_lift, curl, swing, y_rot=0.0):
            p = Pose()
            p.rot('body', AX_RIGHT, pitch)
            p.rot('body', AX_FWD, roll)
            p.rot('body', AX_UP, y_rot)
            p.rot('abdomen', AX_RIGHT, abd)
            p.rot('head', AX_RIGHT, head_rx)
            for li, leg in enumerate(SPIDER_LEGS):
                sgn = 1.0 if leg['side'] == 'R' else -1.0
                p.rot(leg['upper'], AX_FWD, sgn * up_lift)
                p.rot(leg['upper'], AX_RIGHT, swing + sgn * 6.0 * (li - 3.5) * 0.2)
                p.rot(leg['lower'], AX_FWD, -sgn * curl)
                p.rot(leg['lower'], AX_RIGHT, swing * 0.6)
            return p

        g = mk(2.0, 0.0, 2.0, 0.0, 1.5, 0.0, 0.0)
        st1 = mk(-10.0, 0.0, -8.0, -8.0, 14.0, 4.0, 4.0, 4.0)
        fl = mk(-18.0, 112.0, -14.0, 4.0, 62.0, 46.0, 16.0, 8.0)
        st2 = mk(-14.0, 148.0, -10.0, 0.0, 74.0, 56.0, 12.0, 10.0)
        keys = [(0.0, g), (0.10, st1), (0.42, fl), (0.66, st2), (dur, st2)]
        return Timeline(keys, dur).sample(t)

    return {'Idle': idle, 'Walk': walk, 'Alert': alert, 'Attack': attack, 'Cast': cast,
            'Slam': slam, 'Hit': hit, 'Death': death}


# ---- wolf matriarch clips ----
def wolf_clips():
    H = 124.0

    def _quad(p, front_r, front_l, hind_r, hind_l, lift_r=0.0, lift_l=0.0):
        """front_*/hind_*: (swing, lift, knee) for the R/L legs."""
        for side, sgn, ft in (('R', 1.0, front_r), ('L', -1.0, front_l)):
            sw, lf, kn = ft
            p.rot('fthigh_' + side, AX_RIGHT, sw)
            p.rot('fthigh_' + side, AX_FWD, sgn * lf)
            p.rot('fshin_' + side, AX_RIGHT, kn)
            p.rot('ffoot_' + side, AX_RIGHT, -0.4 * sw + 4.0)
        for side, sgn, ht in (('R', 1.0, hind_r), ('L', -1.0, hind_l)):
            sw, lf, kn = ht
            p.rot('hthigh_' + side, AX_RIGHT, sw)
            p.rot('hthigh_' + side, AX_FWD, sgn * lf)
            p.rot('hshin_' + side, AX_RIGHT, kn)
            p.rot('hfoot_' + side, AX_RIGHT, -0.4 * sw + 4.0)

    def idle(u):
        ph = TAU * u
        b = math.sin(ph)
        sw = math.sin(ph + 0.7)
        p = Pose()
        p.rot('chest', AX_RIGHT, 1.6 * b)
        p.rot('neck', AX_RIGHT, -4.0 + 1.6 * b)
        p.rot('head', AX_RIGHT, -5.0 + 1.2 * math.sin(ph + 0.5))
        p.rot('head', AX_UP, 5.0 * math.sin(ph + 1.2))
        p.rot('jaw', AX_RIGHT, 1.5 + 1.2 * math.sin(ph + 0.9))
        p.rot('tail1', AX_UP, 7.0 * math.sin(ph + 0.3))
        p.rot('tail1', AX_RIGHT, 3.0 + 3.0 * math.sin(ph + 1.5))
        p.rot('tail2', AX_UP, 9.0 * math.sin(ph + 0.9))
        for side, sgn in (('R', 1.0), ('L', -1.0)):
            p.rot('fthigh_' + side, AX_FWD, sgn * (1.0 + 1.2 * b))
            p.rot('hthigh_' + side, AX_FWD, sgn * (1.0 + 1.2 * b))
        p.loc = (0.0, 0.003 * H * b, 0.0)
        return p

    def walk(u):
        ph = TAU * u
        s = math.sin(ph)
        c = math.cos(ph)
        p = Pose()
        legs = {}
        for side, sgn, off in (('R', 1.0, 0.0), ('L', -1.0, math.pi)):
            phf = ph + off
            sf = math.sin(phf)
            lift = max(0.0, math.sin(phf + 1.1)) * 14.0
            swing = -13.0 * sf
            knee = -0.6 * swing + 8.0 + 12.0 * (1.0 - lift / 14.0) * (0.5 + 0.5 * sf)
            legs['f' + side] = (swing, lift, knee)
        for side, sgn, off in (('R', 1.0, math.pi), ('L', -1.0, 0.0)):
            phf = ph + off
            sf = math.sin(phf)
            lift = max(0.0, math.sin(phf + 1.1)) * 12.0
            swing = 12.0 * sf
            knee = 0.5 * swing + 6.0 - 8.0 * math.sin(phf + 0.3)
            legs['h' + side] = (swing, lift * 0.7, knee)
        _quad(p, legs['fR'], legs['fL'], legs['hR'], legs['hL'])
        p.rot('hips', AX_RIGHT, 2.2 * math.sin(2 * ph) + 1.0)
        p.rot('hips', AX_FWD, 2.6 * s)
        p.rot('hips', AX_UP, -3.5 * s)
        p.rot('chest', AX_RIGHT, 2.0)
        p.rot('chest', AX_UP, 5.0 * s)
        p.rot('neck', AX_RIGHT, -5.0 + 2.0 * math.sin(2 * ph))
        p.rot('head', AX_RIGHT, -5.0)
        p.rot('head', AX_UP, -4.0 * s)
        p.rot('jaw', AX_RIGHT, 1.0 + 1.5 * math.sin(ph + 0.5))
        p.rot('tail1', AX_RIGHT, 4.0 + 4.0 * math.sin(ph + 0.4))
        p.rot('tail1', AX_UP, 9.0 * math.sin(ph + 1.0))
        p.rot('tail2', AX_UP, 11.0 * math.sin(ph + 1.6))
        p.loc = (0.0, 0.007 * H * c * c, 0.0)
        return p

    def alert(u, dur=CLIP_DUR['Alert']):
        t = u * dur

        def mk(up, shake=0.0, hip=0.0):
            p = Pose()
            p.rot('hips', AX_RIGHT, -10.0 * up + 1.0 * shake)
            p.rot('hips', AX_FWD, 2.0 * shake)
            p.rot('chest', AX_RIGHT, -6.0 * up)
            p.rot('neck', AX_RIGHT, -14.0 * up - 2.0 * shake)
            p.rot('head', AX_RIGHT, -18.0 * up - 2.0 * shake)
            p.rot('head', AX_UP, 5.0 * up)
            p.rot('jaw', AX_RIGHT, 26.0 * up + 2.0 * shake)
            p.rot('tail1', AX_RIGHT, 12.0 * up + 3.0 * shake)
            p.rot('tail1', AX_UP, 5.0 * shake)
            for side, sgn in (('R', 1.0), ('L', -1.0)):
                p.rot('fthigh_' + side, AX_RIGHT, -12.0 * up)
                p.rot('fthigh_' + side, AX_FWD, sgn * (7.0 * up))
                p.rot('fshin_' + side, AX_RIGHT, -10.0 * up + 12.0 * up * 0.5)
                p.rot('hthigh_' + side, AX_RIGHT, 4.0 * up)
                p.rot('hshin_' + side, AX_RIGHT, 6.0 * up)
            p.loc = (0.0, 0.008 * H * up + hip, 0.0)
            return p

        keys = [(0.0, mk(0.0)), (0.12, mk(1.0)), (0.26, mk(1.06, 0.45)), (dur, mk(0.66, 0.08))]
        return Timeline(keys, dur).sample(t)

    def attack(u, dur=CLIP_DUR['Attack']):
        t = u * dur

        def mk(chest_p, hip_fwd, jaw, head_p, front_sw, front_lift, front_knee, hind_sw, hind_knee):
            p = Pose()
            p.rot('hips', AX_RIGHT, chest_p * 0.4)
            p.rot('hips', AX_FWD, 0.5 * chest_p)
            p.rot('chest', AX_RIGHT, chest_p * 0.6)
            p.rot('neck', AX_RIGHT, -6.0 + head_p * 0.6)
            p.rot('head', AX_RIGHT, head_p)
            p.rot('jaw', AX_RIGHT, jaw)
            p.rot('tail1', AX_RIGHT, 8.0 - 6.0 * chest_p)
            p.rot('tail1', AX_UP, 5.0 * chest_p)
            _quad(p,
                  (front_sw, front_lift, front_knee),
                  (front_sw, front_lift, front_knee),
                  (hind_sw, -front_lift * 0.3, hind_knee),
                  (hind_sw, -front_lift * 0.3, hind_knee))
            p.loc = (0.0, -0.006 * H * abs(chest_p) * 0.25, hip_fwd * H)
            return p

        g = mk(0.0, 0.0, 2.0, -5.0, 0.0, 0.0, 0.0, 0.0, 0.0)
        wu = mk(-14.0, -0.006, 4.0, -12.0, -8.0, 9.0, 12.0, 6.0, 10.0)
        stp = mk(14.0, 0.022, 20.0, 8.0, 12.0, -4.0, -6.0, -10.0, 2.0)
        ft = mk(10.0, 0.014, 8.0, 5.0, 6.0, 0.0, 0.0, -6.0, 0.0)
        keys = [(0.0, g), (0.17, wu), (0.30, stp), (0.42, ft), (dur, g)]
        return Timeline(keys, dur).sample(t)

    def cast(u, dur=CLIP_DUR['Cast']):
        t = u * dur

        def mk(chest_p, jaw, head_p, hip_fwd, hind_p, tail):
            p = Pose()
            p.rot('hips', AX_RIGHT, chest_p * 0.3 - 5.0 * hind_p)
            p.rot('hips', AX_FWD, 0.4 * chest_p)
            p.rot('chest', AX_RIGHT, chest_p * 0.5 - 6.0 * hind_p)
            p.rot('neck', AX_RIGHT, -10.0 - 8.0 * hind_p + head_p * 0.5)
            p.rot('head', AX_RIGHT, -12.0 - 10.0 * hind_p + head_p)
            p.rot('jaw', AX_RIGHT, jaw)
            p.rot('tail1', AX_RIGHT, 10.0 * hind_p + tail * 0.6)
            p.rot('tail2', AX_RIGHT, tail)
            for side, sgn in (('R', 1.0), ('L', -1.0)):
                p.rot('fthigh_' + side, AX_RIGHT, -14.0 * hind_p)
                p.rot('fshin_' + side, AX_RIGHT, 10.0 * hind_p)
                p.rot('hthigh_' + side, AX_RIGHT, 10.0 * hind_p)
                p.rot('hshin_' + side, AX_RIGHT, -10.0 * hind_p)
            p.loc = (0.0, 0.006 * H * hind_p, hip_fwd * H)
            return p

        g = mk(0.0, 2.0, -5.0, 0.0, 0.0, 0.0)
        ra = mk(-10.0, 14.0, -12.0, -0.003, 0.4, 4.0)
        th = mk(8.0, 24.0, 6.0, 0.012, -0.2, -4.0)
        rc = mk(4.0, 12.0, 2.0, 0.006, 0.0, 0.0)
        keys = [(0.0, g), (0.12, ra), (0.26, th), (0.36, rc), (dur, g)]
        return Timeline(keys, dur).sample(t)

    def slam(u, dur=CLIP_DUR['Slam']):
        t = u * dur

        def mk(rear, chest_p, jaw, head_p, hip_drop, front_lift, front_knee, hind_lift, hind_knee, tail):
            p = Pose()
            p.rot('hips', AX_RIGHT, chest_p * 0.3 - 22.0 * rear)
            p.rot('hips', AX_FWD, 0.4 * chest_p)
            p.rot('chest', AX_RIGHT, chest_p * 0.5 - 14.0 * rear)
            p.rot('neck', AX_RIGHT, -6.0 + head_p * 0.5)
            p.rot('head', AX_RIGHT, -5.0 + head_p)
            p.rot('jaw', AX_RIGHT, jaw)
            p.rot('tail1', AX_RIGHT, 8.0 * rear + tail * 0.6)
            p.rot('tail2', AX_RIGHT, tail)
            _quad(p,
                  (-14.0 * rear, front_lift, front_knee),
                  (-14.0 * rear, front_lift, front_knee),
                  (10.0 * rear, hind_lift, hind_knee),
                  (10.0 * rear, hind_lift, hind_knee))
            p.loc = (0.0, hip_drop * H, 0.0)
            return p

        g = mk(0.0, 0.0, 2.0, -5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
        w1 = mk(0.7, -8.0, 12.0, -8.0, 0.004, 14.0, 14.0, 4.0, 4.0, 6.0)
        w2 = mk(1.0, -12.0, 20.0, -10.0, 0.008, 22.0, 18.0, 6.0, 6.0, 8.0)
        d1 = mk(0.0, 22.0, 26.0, 10.0, -0.010, -6.0, -6.0, 0.0, 0.0, 2.0)
        d2 = mk(0.0, 25.0, 24.0, 12.0, -0.012, -7.0, -7.0, 0.0, 0.0, 2.0)
        r1 = mk(0.0, 9.0, 8.0, 4.0, -0.004, 0.0, 0.0, 0.0, 0.0, 0.0)
        keys = [(0.0, g), (0.34, w1), (0.58, w2), (0.72, w2), (0.90, d1), (1.02, d2), (dur, r1)]
        return Timeline(keys, dur).sample(t)

    def hit(u, dur=CLIP_DUR['Hit']):
        t = u * dur

        def mk(recoil, chest_p, twist, roll, head_p, jaw, front_lift, hind_lift, tail):
            p = Pose()
            p.rot('hips', AX_RIGHT, chest_p * 0.4 - 12.0 * recoil)
            p.rot('hips', AX_FWD, roll * 0.3)
            p.rot('hips', AX_UP, twist * 0.3)
            p.rot('chest', AX_RIGHT, chest_p * 0.5 - 10.0 * recoil)
            p.rot('chest', AX_UP, twist * 0.3)
            p.rot('neck', AX_RIGHT, -8.0 * recoil + head_p * 0.6)
            p.rot('head', AX_RIGHT, -6.0 * recoil + head_p)
            p.rot('head', AX_UP, twist * 0.4)
            p.rot('jaw', AX_RIGHT, jaw)
            p.rot('tail1', AX_RIGHT, 8.0 * recoil + tail)
            p.rot('tail1', AX_UP, twist * 0.5)
            _quad(p,
                  (-8.0 * recoil, front_lift, 4.0), (-8.0 * recoil, front_lift, 4.0),
                  (6.0 * recoil, hind_lift, 2.0), (6.0 * recoil, hind_lift, 2.0))
            p.loc = (0.0, -0.004 * H * recoil, -0.010 * H * recoil)
            return p

        g = mk(0.0, 0.0, 0.0, 0.0, -5.0, 2.0, 0.0, 0.0, 0.0)
        hp = mk(1.0, 4.0, 10.0, 5.0, 7.0, 14.0, 10.0, 6.0, 8.0)
        rb = mk(0.35, 1.0, -4.0, -2.0, 2.0, 6.0, 3.0, 2.0, 3.0)
        keys = [(0.0, g), (0.065, hp), (0.15, rb), (dur, g)]
        return Timeline(keys, dur).sample(t)

    def death(u, dur=CLIP_DUR['Death']):
        t = u * dur

        def mk(stag, drop, pitch, roll, twist, head_p, jaw, front_fold, hind_fold, tail_p, tail2_p):
            p = Pose()
            p.rot('hips', AX_RIGHT, pitch + 8.0 * stag)
            p.rot('hips', AX_FWD, roll)
            p.rot('hips', AX_UP, twist * 0.4)
            p.rot('chest', AX_RIGHT, pitch * 0.35)
            p.rot('neck', AX_RIGHT, -4.0 - 10.0 * stag + head_p * 0.5)
            p.rot('head', AX_RIGHT, -5.0 - 12.0 * stag + head_p)
            p.rot('jaw', AX_RIGHT, jaw)
            p.rot('tail1', AX_RIGHT, 4.0 + tail_p)
            p.rot('tail2', AX_RIGHT, tail2_p)
            _quad(p,
                  (front_fold, 8.0 * stag, 20.0 * stag + front_fold * 0.5),
                  (front_fold, 8.0 * stag, 20.0 * stag + front_fold * 0.5),
                  (hind_fold, -6.0 * stag, 14.0 * stag + hind_fold * 0.4),
                  (hind_fold, -6.0 * stag, 14.0 * stag + hind_fold * 0.4))
            p.loc = (0.0, -drop * H, -0.006 * H * stag)
            return p

        g = mk(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0)
        st1 = mk(1.0, 0.0, -10.0, 4.0, 12.0, -8.0, 14.0, -12.0, 6.0, 10.0, 8.0)
        bk = mk(0.7, 0.25, 16.0, 18.0, 6.0, -4.0, 10.0, -22.0, 18.0, 8.0, 4.0)
        cl = mk(0.3, 0.40, 24.0, 78.0, 2.0, 0.0, 6.0, -30.0, 26.0, 4.0, 2.0)
        st2 = mk(0.25, 0.415, 26.0, 84.0, 1.0, 0.0, 4.0, -32.0, 28.0, 3.0, 1.0)
        keys = [(0.0, g), (0.10, st1), (0.34, bk), (0.62, cl), (0.86, st2), (dur, st2)]
        return Timeline(keys, dur).sample(t)

    return {'Idle': idle, 'Walk': walk, 'Alert': alert, 'Attack': attack, 'Cast': cast,
            'Slam': slam, 'Hit': hit, 'Death': death}


# =====================================================================
#  Model registry: builder + bones + clips for every enemy kind
# =====================================================================
def _hu_style(H, st, ar, al, lean=4.0, bob=1.2, stride=20.0, float_amp=0.0, float=False,
              armswing=11.0, death_drop=0.42, death_back=True, death_spread=1.0, **extra):
    S = {'H': H, 'st': st, 'ar': tuple(ar) + ((0.0,) * (6 - len(ar))), 'al': tuple(al) + ((0.0,) * (6 - len(al))),
         'lean': lean, 'bob': bob, 'stride': stride, 'float_amp': float_amp, 'float': float,
         'armswing': armswing, 'death_drop': death_drop, 'death_back': death_back, 'death_spread': death_spread}
    S.update(extra)
    return S


BUILDERS = {
    'skeleton': build_skeleton, 'zombie': build_zombie, 'goblin': build_goblin,
    'spider': build_spider, 'raider': build_raider, 'wraith': build_wraith,
    'cultist': build_cultist, 'golem': build_golem, 'lich': build_lich,
    'goblin_warlord': build_goblin_warlord, 'elder_treant': build_elder_treant,
    'wolf_matriarch': build_wolf_matriarch,
    'dread_archon': build_dread_archon,
    'obsidian_behemoth': build_obsidian_behemoth,
    'abyssal_sovereign': build_abyssal_sovereign,
}
BONE_FUNCS = {
    'skeleton': skeleton_bones, 'zombie': zombie_bones, 'goblin': goblin_bones,
    'spider': spider_bones, 'raider': raider_bones, 'wraith': wraith_bones,
    'cultist': cultist_bones, 'golem': golem_bones, 'lich': lich_bones,
    'goblin_warlord': goblin_warlord_bones, 'elder_treant': elder_treant_bones,
    'wolf_matriarch': wolf_matriarch_bones,
    'dread_archon': dread_archon_bones,
    'obsidian_behemoth': obsidian_behemoth_bones,
    'abyssal_sovereign': abyssal_sovereign_bones,
}

SKELETON_STYLE = _hu_style(116.0, (-8, 15, -7, 3.0), (-26, 8, -56, 0, -12, 0), (-18, -8, -40, 4, -6, 0),
                           lean=4.0, bob=0.015, stride=22.0, death_drop=0.40)
ZOMBIE_STYLE = _hu_style(107.0, (-12, 20, -8, 4.0), (-62, 4, -24, 2, -8, 0), (-58, -4, -28, 0, -6, 0),
                          lean=8.0, bob=0.018, stride=13.0, armswing=6.0, death_drop=0.40, attack_fn=lambda u: _zombie_attack(ZOMBIE_STYLE, u))
GOBLIN_STYLE = _hu_style(94.0, (-12, 22, -10, 5.0), (-22, 8, -48, 0, -10, 0), (-30, -6, -52, 4, -8, 0),
                          lean=10.0, bob=0.015, stride=24.0, death_drop=0.40)
RAIDER_STYLE = _hu_style(127.0, (-8, 14, -6, 3.5), (-26, 6, -52, 0, -10, 0), (-20, -8, -46, 4, -6, 0),
                          lean=7.0, bob=0.014, stride=20.0, death_drop=0.40)
WRAITH_STYLE = _hu_style(134.0, (-6, 12, -5, 2.5), (-26, 8, -46, 0, -10, 0), (-34, -8, -56, 4, -8, 0),
                          lean=3.0, float=True, float_amp=0.024, armswing=7.0, death_drop=0.24)
CULTIST_STYLE = _hu_style(122.0, (-6, 12, -5, 2.5), (-24, 8, -50, 0, -10, 0), (-30, -8, -60, 6, -6, 0),
                           lean=4.0, float=True, float_amp=0.018, armswing=7.0, death_drop=0.38)
GOLEM_STYLE = _hu_style(167.0, (-10, 18, -8, 4.0), (-22, 4, -46, 2, -10, 0), (-20, -4, -44, 0, -8, 0),
                         lean=5.0, bob=0.014, stride=18.0, death_drop=0.42, death_spread=1.15)
LICH_STYLE = _hu_style(149.0, (-6, 12, -5, 2.5), (-28, 8, -52, 0, -10, 0), (-32, -8, -62, 6, -6, 0),
                        lean=2.0, float=True, float_amp=0.020, armswing=7.0, death_drop=0.40)
WARLORD_STYLE = _hu_style(198.0, (-10, 16, -6, 4.0), (-26, 6, -54, 0, -10, 0), (-18, -6, -42, 4, -6, 0),
                           lean=8.0, bob=0.014, stride=22.0, death_drop=0.42, death_spread=1.1)
TREANT_STYLE = _hu_style(285.0, (-10, 12, -6, 5.0), (-16, 6, -36, 0, -8, 0), (-14, -6, -36, 2, -6, 0),
                          lean=5.0, bob=0.010, stride=20.0, armswing=12.0, death_drop=0.36, death_spread=1.15,
                          slam_up=124.0, slam_down=62.0)
DREAD_ARCHON_STYLE = _hu_style(225.0, (-8, 14, -6, 3.5), (-26, 8, -54, 0, -10, 0), (-24, -8, -50, 4, -8, 0),
                               lean=5.0, bob=0.012, stride=20.0, death_drop=0.42, death_spread=1.1,
                               slam_up=128.0, slam_down=66.0)
OBSIDIAN_BEHEMOTH_STYLE = _hu_style(248.0, (-12, 20, -8, 4.5), (-20, 4, -44, 2, -10, 0), (-18, -4, -42, 0, -8, 0),
                                    lean=6.0, bob=0.015, stride=16.0, death_drop=0.42, death_spread=1.2,
                                    slam_up=132.0, slam_down=68.0)
ABYSSAL_SOVEREIGN_STYLE = _hu_style(218.0, (-6, 12, -5, 2.5), (-28, 8, -54, 0, -10, 0), (-32, -8, -60, 6, -6, 0),
                                    lean=2.0, float=True, float_amp=0.026, armswing=8.0, death_drop=0.38)

MODEL_CLIPS = {
    'skeleton': hu_clips(SKELETON_STYLE),
    'zombie': hu_clips(ZOMBIE_STYLE),
    'goblin': hu_clips(GOBLIN_STYLE),
    'spider': spider_clips(),
    'raider': hu_clips(RAIDER_STYLE),
    'wraith': hu_clips(WRAITH_STYLE),
    'cultist': hu_clips(CULTIST_STYLE),
    'golem': hu_clips(GOLEM_STYLE),
    'lich': hu_clips(LICH_STYLE),
    'goblin_warlord': hu_clips(WARLORD_STYLE),
    'elder_treant': hu_clips(TREANT_STYLE),
    'wolf_matriarch': wolf_clips(),
    'dread_archon': hu_clips(DREAD_ARCHON_STYLE),
    'obsidian_behemoth': hu_clips(OBSIDIAN_BEHEMOTH_STYLE),
    'abyssal_sovereign': hu_clips(ABYSSAL_SOVEREIGN_STYLE),
}

MODEL_SPECS = {
    'skeleton': {'label': 'Skeleton Shard-Caster', 'rig': 'EnemyRig_skeleton'},
    'zombie': {'label': 'Shambling Zombie', 'rig': 'EnemyRig_zombie'},
    'goblin': {'label': 'Goblin Clubber', 'rig': 'EnemyRig_goblin'},
    'spider': {'label': 'Cave Stalker Spider', 'rig': 'EnemyRig_spider'},
    'raider': {'label': 'Hostile Raider', 'rig': 'EnemyRig_raider'},
    'wraith': {'label': 'Shroud Wraith', 'rig': 'EnemyRig_wraith'},
    'cultist': {'label': 'Rune Cultist', 'rig': 'EnemyRig_cultist'},
    'golem': {'label': 'Stone Golem', 'rig': 'EnemyRig_golem'},
    'lich': {'label': 'Lich Lord', 'rig': 'EnemyRig_lich'},
    'goblin_warlord': {'label': 'Goblin Warlord', 'rig': 'EnemyRig_goblin_warlord'},
    'elder_treant': {'label': 'Elder Treant', 'rig': 'EnemyRig_elder_treant'},
    'wolf_matriarch': {'label': 'Wolf Matriarch', 'rig': 'EnemyRig_wolf_matriarch'},
    'dread_archon': {'label': 'Malakor, Dread Archon', 'rig': 'EnemyRig_dread_archon'},
    'obsidian_behemoth': {'label': 'Vulkath, Obsidian Behemoth', 'rig': 'EnemyRig_obsidian_behemoth'},
    'abyssal_sovereign': {'label': "Xal'theris, Abyssal Sovereign", 'rig': 'EnemyRig_abyssal_sovereign'},
}

PREVIEW_SETS = {
    'idle': {'clip': ('Idle', 0.18)},
    'alert': {'clip': ('Alert', 0.30)},
    'attack': {'clip': ('Attack', 0.52)},
    'cast': {'clip': ('Cast', 0.56)},
    'slam': {'clip': ('Slam', 0.90)},
    'death': {'clip': ('Death', 0.80)},
}


def preview_shots(model_id):
    H = MODEL_H[model_id]
    d = max(240.0, H * 1.55)
    tz = 0.52
    cam = (0.58, -0.80, 0.34)
    return {
        'idle': {'clip': ('Idle', 0.18), 'cam': cam, 'dist': d, 'tz': tz},
        'attack': {'clip': ('Attack', 0.52), 'cam': cam, 'dist': d, 'tz': tz},
        'cast': {'clip': ('Cast', 0.56), 'cam': cam, 'dist': d, 'tz': tz},
        'slam': {'clip': ('Slam', 0.86), 'cam': cam, 'dist': d * 1.08, 'tz': tz},
        'death': {'clip': ('Death', 0.82), 'cam': cam, 'dist': d, 'tz': tz},
    }


def build_model(bpy, mats, scene, model_id):
    """Build one enemy: armature + single joined skinned HB object."""
    bones = BONE_FUNCS[model_id]()
    rig_name = MODEL_SPECS[model_id]['rig']
    arm_obj = create_armature(bpy, scene, bones, rig_name)
    hb = HB(model_id)
    BUILDERS[model_id](hb)
    obj = hb_to_object(bpy, hb, mats, arm_obj, scene)
    print('[model] %-16s verts=%6d tris=%6d bones=%2d' % (model_id, len(hb.pos), len(hb.tris), len(bones)))
    return arm_obj, obj, bones, hb


def write_manifest(entries):
    manifest = {
        'model': 'enemies/*.glb',
        'atlas': 'enemy_atlas.png',
        'normal': 'enemy_normal.png',
        'cellNames': CELL_NAMES,
        'materials': [m[0] for m in MATERIAL_SPECS],
        'clips': {name: {'frames': CLIP_FRAMES[name], 'fps': FPS, 'duration': CLIP_FRAMES[name] / FPS,
                         'loop': bool(CLIP_LOOP.get(name, False))} for name in CLIP_ORDER},
        'models': entries,
    }
    mpath = os.path.join(ASSET_DIR, 'manifest.json')
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=2)
    print('[manifest] wrote %s' % mpath)


def main():
    import bpy
    opts = parse_args(sys.argv)
    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas_path, normal_path = write_atlas()
    if opts['atlas_only']:
        return
    only = opts['only']
    ids = [m for m in MODEL_H if not only or m in only]
    entries = {}
    mpath = os.path.join(ASSET_DIR, 'manifest.json')
    if only and os.path.exists(mpath):
        try:
            with open(mpath) as f:
                entries = json.load(f).get('models', {})
        except Exception:
            entries = {}
    for model_id in ids:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.fps = FPS
        mats = make_materials(bpy, atlas_path, normal_path)
        arm_obj, obj, bones, hb = build_model(bpy, mats, scene, model_id)
        clips = MODEL_CLIPS[model_id]
        info = bake_animations(bpy, arm_obj, bones, clips)
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
            pb.location = Vector((0, 0, 0))
        if opts['previews']:
            render_previews(bpy, arm_obj, {'mesh': obj}, bones, model_id, preview_shots(model_id),
                            opts['previews'], opts['size'])
        if opts['no_export']:
            print('[enemy] %s previews only (no export)' % model_id)
            continue
        out_path, gltf, bin_len, total = export_model(bpy, arm_obj, {'mesh': obj}, ASSET_DIR, model_id)
        meshes = []
        tris = 0
        acc = gltf.get('accessors', [])
        for m in gltf.get('meshes', []):
            mt = 0
            for p in m.get('primitives', []):
                if 'indices' in p:
                    mt += acc[p['indices']]['count'] // 3
                elif 'POSITION' in p.get('attributes', {}):
                    mt += acc[p['attributes']['POSITION']]['count'] // 3
            tris += mt
            meshes.append({'name': m.get('name'), 'primitives': len(m.get('primitives', [])), 'triangles': mt})
        entries[model_id] = {
            'file': model_id + '.glb',
            'label': MODEL_SPECS[model_id]['label'],
            'rig': MODEL_SPECS[model_id]['rig'],
            'height': MODEL_H[model_id],
            'bones': [b[0] for b in bones],
            'clips': info,
            'animations': [{'name': a.get('name'), 'channels': len(a.get('channels', [])),
                            'samplers': len(a.get('samplers', []))} for a in gltf.get('animations', [])],
            'meshes': meshes,
            'materials': [m.get('name') for m in gltf.get('materials', [])],
            'triangles': tris,
            'bin_bytes': bin_len,
            'glb_bytes': total,
        }
        print('[enemy] exported %s (%d bytes, %d tris, %d clips)' % (out_path, total, tris, len(gltf.get('animations', []))))
    if not opts['no_export']:
        write_manifest(entries)


if __name__ == '__main__':
    main()

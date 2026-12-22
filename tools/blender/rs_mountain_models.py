#!/usr/bin/env python3
"""
Raidscape home-grown mountain models — AAA detail pass.

Builds smooth-shaded, detailed mountain, cliff, rock and mountain-pass models
from scratch and exports them as glTF-binary `.glb` files for the Three.js
scene.  Everything is authored procedurally: tiered craggy massifs with mossy
ledges and grass tufts, snow-dusted peaks with cornices and ice crystals,
stratified cliff walls with buttress ribs, ore-vein ledges, terraced grassy
plateau rims, rune-carved pass arches and banner-topped fire cairns.  Every
surface is textured by a shared hand-painted 1024x1024 4x4 atlas plus a
matching tangent-space normal map for surface relief
(`assets/models/mountains/mountain_atlas.png` + `mountain_normal.png`).

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_mountain_models.py -- [options]

Options:
    --only a,b,c     build only the named models (see MODEL_ORDER)
    --previews DIR   render an EEVEE preview PNG of each built model into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map

Outputs:
    assets/models/mountains/mountain_atlas.png
    assets/models/mountains/mountain_normal.png
    assets/models/mountains/<model>.glb
    assets/models/mountains/manifest.json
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
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'mountains')

# =====================================================================
#  Atlas texture: 4x4 cells of 256 px, each holding a 240 px periodic tile
#  with an 8 px wrap-around border (for mipmaps). UVs stay inside the tile.
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'rock', 'rock_dark', 'rock_pale', 'strata',
    'shale', 'snow', 'ice', 'moss',
    'turf', 'ore', 'crystal', 'lichen',
    'wood', 'cloth', 'iron', 'gold'
]
CELL_INDEX = {name: i for i, name in enumerate(CELL_NAMES)}


def cell_uv(cell, u, v, shift_u=0.0, shift_v=0.0):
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
def _cell_rock(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 11, w, h, 9, 9, 2)
    grain = pfbm(seed + 17, w, h, 28, 28, 2)
    n3 = pfbm(seed + 23, w, h, 5, 5, 2)
    # wandering fissures, broken into irregular stretches
    f1 = np.cos(TAU * (2.0 * V + 1.0 * U) + 0.9 * n1 + 0.5 * n2)
    m1 = _clamp01((pfbm(seed + 29, w, h, 3, 3, 2) - 0.38) / 0.18)
    crack1 = _clamp01((f1 - 0.955) / 0.045) * m1
    f2 = np.cos(TAU * (1.0 * U - 2.0 * V) + 1.3 * n2 + 0.6 * n3)
    m2 = _clamp01((pfbm(seed + 31, w, h, 4, 4, 2) - 0.42) / 0.18)
    crack2 = _clamp01((f2 - 0.965) / 0.035) * m2
    crack = np.maximum(crack1, crack2)
    shade = _clamp01(0.34 * n1 + 0.26 * n2 + 0.22 * grain + 0.12 * n3)
    col = _ramp(shade, [
        (0.0, (0.20, 0.17, 0.14)), (0.24, (0.36, 0.33, 0.27)),
        (0.50, (0.52, 0.49, 0.41)), (0.74, (0.68, 0.64, 0.54)),
        (0.90, (0.84, 0.80, 0.70)), (1.0, (0.95, 0.92, 0.84))
    ])
    col = _mix(col, (0.10, 0.08, 0.06), crack * 0.80)
    fleck = _clamp01((grain - 0.68) / 0.10)
    col = _mix(col, (1.0, 0.98, 0.88), fleck * 0.34)
    lichen = _clamp01((pfbm(seed + 37, w, h, 6, 6, 2) - 0.64) / 0.14)
    col = _mix(col, (0.60, 0.72, 0.42), lichen * 0.30)
    mossy = _clamp01((pfbm(seed + 41, w, h, 4, 7, 2) - 0.68) / 0.12)
    col = _mix(col, (0.44, 0.60, 0.30), mossy * 0.22)
    height = _clamp01(0.44 + 0.26 * n1 + 0.18 * n2 + 0.16 * grain - 0.34 * crack + 0.06 * lichen)
    return _clamp01(col), height


def _cell_rock_dark(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 11, w, h, 8, 8, 2)
    grain = pfbm(seed + 17, w, h, 26, 26, 2)
    n3 = pfbm(seed + 23, w, h, 5, 5, 2)
    f1 = np.cos(TAU * (2.0 * V - 1.0 * U) + 1.0 * n1 + 0.5 * n2)
    m1 = _clamp01((pfbm(seed + 29, w, h, 3, 3, 2) - 0.40) / 0.18)
    crack1 = _clamp01((f1 - 0.955) / 0.045) * m1
    f2 = np.cos(TAU * (1.0 * U + 2.0 * V) + 1.4 * n2 + 0.5 * n3)
    m2 = _clamp01((pfbm(seed + 31, w, h, 4, 4, 2) - 0.44) / 0.18)
    crack2 = _clamp01((f2 - 0.965) / 0.035) * m2
    crack = np.maximum(crack1, crack2)
    shade = _clamp01(0.32 * n1 + 0.26 * n2 + 0.24 * grain + 0.12 * n3)
    col = _ramp(shade, [
        (0.0, (0.12, 0.14, 0.18)), (0.24, (0.24, 0.26, 0.31)),
        (0.48, (0.40, 0.42, 0.46)), (0.72, (0.60, 0.60, 0.60)),
        (0.88, (0.80, 0.79, 0.76)), (1.0, (0.96, 0.95, 0.90))
    ])
    col = _mix(col, (0.06, 0.06, 0.08), crack * 0.84)
    streak = _clamp01((pfbm(seed + 33, w, h, 2, 9, 2) - 0.60) / 0.15)
    col = _mix(col, (0.90, 0.90, 0.86), streak * 0.24)
    lichen = _clamp01((pfbm(seed + 37, w, h, 6, 6, 2) - 0.66) / 0.14)
    col = _mix(col, (0.56, 0.68, 0.48), lichen * 0.34)
    fleck = _clamp01((grain - 0.70) / 0.10)
    col = _mix(col, (0.94, 0.98, 1.0), fleck * 0.30)
    height = _clamp01(0.44 + 0.26 * n1 + 0.18 * n2 + 0.16 * grain - 0.32 * crack + 0.06 * lichen)
    return _clamp01(col), height


def _cell_rock_pale(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 11, w, h, 9, 9, 2)
    grain = pfbm(seed + 17, w, h, 27, 27, 2)
    n3 = pfbm(seed + 23, w, h, 5, 5, 2)
    f1 = np.cos(TAU * (2.0 * V + 1.0 * U) + 0.8 * n1 + 0.6 * n2)
    m1 = _clamp01((pfbm(seed + 29, w, h, 3, 3, 2) - 0.40) / 0.18)
    crack1 = _clamp01((f1 - 0.955) / 0.045) * m1
    f2 = np.cos(TAU * (1.0 * U - 2.0 * V) + 1.2 * n2 + 0.5 * n3)
    m2 = _clamp01((pfbm(seed + 31, w, h, 4, 4, 2) - 0.44) / 0.18)
    crack2 = _clamp01((f2 - 0.965) / 0.035) * m2
    crack = np.maximum(crack1, crack2)
    shade = _clamp01(0.30 * n1 + 0.26 * n2 + 0.22 * grain + 0.12 * n3)
    col = _ramp(shade, [
        (0.0, (0.38, 0.35, 0.29)), (0.24, (0.56, 0.52, 0.44)),
        (0.50, (0.70, 0.66, 0.56)), (0.74, (0.82, 0.78, 0.66)),
        (0.90, (0.92, 0.88, 0.78)), (1.0, (0.98, 0.96, 0.88))
    ])
    col = _mix(col, (0.30, 0.26, 0.19), crack * 0.70)
    fleck = _clamp01((grain - 0.68) / 0.11)
    col = _mix(col, (1.0, 1.0, 0.94), fleck * 0.38)
    ochre = _clamp01((pfbm(seed + 33, w, h, 4, 7, 2) - 0.62) / 0.14)
    col = _mix(col, (0.90, 0.72, 0.44), ochre * 0.26)
    moss = _clamp01((pfbm(seed + 37, w, h, 5, 5, 2) - 0.68) / 0.12)
    col = _mix(col, (0.56, 0.70, 0.40), moss * 0.30)
    height = _clamp01(0.46 + 0.24 * n1 + 0.20 * n2 + 0.16 * grain - 0.30 * crack + 0.08 * moss)
    return _clamp01(col), height


def _cell_strata(seed):
    """Layered cliff rock: wavy beds of pale sandstone and darker granite with
    broken seams, grain and lichen — subtle banding rather than zebra stripes."""
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 3)
    n2 = pfbm(seed + 7, w, h, 8, 8, 2)
    grain = pfbm(seed + 13, w, h, 26, 26, 2)
    n3 = pfbm(seed + 19, w, h, 5, 6, 2)
    warp = 1.4 * n1 + 0.5 * np.sin(TAU * 2.0 * U + 1.1 * n2)
    band = 0.5 + 0.5 * np.sin(TAU * 4 * V + warp)
    band2 = 0.5 + 0.5 * np.sin(TAU * 7 * V + 0.7 * n2 + 1.2 * n1)
    # bedding fractures along the contact planes, broken up by noise
    seam_m = _clamp01((pfbm(seed + 29, w, h, 4, 4, 2) - 0.38) / 0.18)
    seam = _clamp01((0.055 - np.abs(band - 0.06)) / 0.055) * seam_m
    seam2_m = _clamp01((pfbm(seed + 31, w, h, 5, 5, 2) - 0.46) / 0.16)
    seam2 = _clamp01((0.040 - np.abs(band2 - 0.05)) / 0.040) * seam2_m
    shade = _clamp01(0.30 * n1 + 0.22 * band + 0.12 * band2 + 0.24 * grain + 0.12 * n3)
    col = _ramp(shade, [
        (0.0, (0.24, 0.20, 0.15)), (0.24, (0.42, 0.36, 0.28)),
        (0.50, (0.60, 0.53, 0.41)), (0.72, (0.76, 0.69, 0.54)),
        (0.88, (0.90, 0.84, 0.70)), (1.0, (0.97, 0.93, 0.82))
    ])
    col = _mix(col, (0.14, 0.11, 0.08), np.maximum(seam, seam2 * 0.8) * 0.72)
    glint = _clamp01((grain * 0.9 + band * 0.4 - 0.98) / 0.12)
    col = _mix(col, (1.0, 0.98, 0.86), glint * 0.28)
    lime = _clamp01((pfbm(seed + 41, w, h, 5, 6, 2) - 0.70) / 0.13)
    col = _mix(col, (0.60, 0.72, 0.42), lime * 0.28)
    height = _clamp01(0.46 + 0.22 * band + 0.14 * band2 + 0.22 * grain - 0.26 * np.maximum(seam, seam2))
    return _clamp01(col), height


def _cell_shale(seed):
    """Dark laminated shale: fine irregular layers with cracks and glinting flecks."""
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 2)
    n2 = pfbm(seed + 7, w, h, 9, 7, 2)
    grain = pfbm(seed + 13, w, h, 24, 24, 2)
    lam = 0.5 + 0.5 * np.sin(TAU * 9 * V + 2.0 * n1 + 0.5 * np.sin(TAU * 2 * U + 1.3 * n2))
    lam2 = 0.5 + 0.5 * np.sin(TAU * 4 * V + 1.1 * n1 + TAU * 1.0 * U)
    shade = _clamp01(0.36 * lam + 0.24 * lam2 + 0.22 * grain + 0.18 * n2)
    col = _ramp(shade, [
        (0.0, (0.16, 0.13, 0.10)), (0.26, (0.30, 0.26, 0.21)),
        (0.50, (0.46, 0.40, 0.32)), (0.72, (0.60, 0.52, 0.40)),
        (0.88, (0.74, 0.66, 0.52)), (1.0, (0.92, 0.86, 0.70))
    ])
    crev_m = _clamp01((pfbm(seed + 29, w, h, 4, 4, 2) - 0.42) / 0.18)
    crev = _clamp01((0.05 - np.abs(lam - 0.05)) / 0.05) * crev_m
    col = _mix(col, (0.10, 0.08, 0.06), crev * 0.66)
    fleck = _clamp01((grain - 0.66) / 0.11)
    col = _mix(col, (1.0, 0.96, 0.82), fleck * 0.34)
    ochre = _clamp01((pfbm(seed + 37, w, h, 4, 5, 2) - 0.62) / 0.15)
    col = _mix(col, (0.90, 0.68, 0.34), ochre * 0.24)
    lichen = _clamp01((pfbm(seed + 41, w, h, 6, 6, 2) - 0.72) / 0.12)
    col = _mix(col, (0.54, 0.66, 0.46), lichen * 0.24)
    height = _clamp01(0.44 + 0.28 * lam + 0.16 * lam2 + 0.16 * grain - 0.26 * crev)
    return _clamp01(col), height


def _cell_snow(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 5, w, h, 2, 2, 2)
    fine = pfbm(seed + 9, w, h, 12, 12, 2)
    drift = 0.5 + 0.5 * np.sin(TAU * 2.5 * n1 + 6.0 * n2)
    shade = _clamp01(0.46 * n1 + 0.26 * drift + 0.28 * fine)
    col = _ramp(shade, [
        (0.0, (0.56, 0.68, 0.90)), (0.30, (0.76, 0.84, 0.96)),
        (0.62, (0.92, 0.96, 1.0)), (0.84, (1.0, 1.0, 1.0)), (1.0, (1.0, 1.0, 1.0))
    ])
    sp = _clamp01((pfbm(seed + 13, w, h, 9, 9, 1) - 0.68) / 0.10)
    col = _mix(col, (1.0, 1.0, 1.0), sp * 0.50)
    hollow = _clamp01((pfbm(seed + 17, w, h, 3, 3, 2) - 0.62) / 0.14)
    col = _mix(col, (0.54, 0.66, 0.88), hollow * 0.50)
    height = _clamp01(0.50 + 0.34 * drift + 0.18 * fine)
    return _clamp01(col), height


def _cell_ice(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 3, 2)
    n2 = pfbm(seed + 5, w, h, 8, 8, 2)
    facet = 0.5 + 0.5 * np.sin(TAU * (3 * U + 2 * V) + 1.0 * n1)
    band = 0.5 + 0.5 * np.sin(TAU * (5 * V + 2.0 * U) + 1.4 * n2)
    shade = _clamp01(0.40 * facet + 0.28 * band + 0.32 * n2)
    col = _ramp(shade, [
        (0.0, (0.08, 0.30, 0.70)), (0.28, (0.16, 0.52, 0.86)),
        (0.56, (0.44, 0.80, 0.96)), (0.80, (0.76, 0.94, 1.0)), (1.0, (0.98, 1.0, 1.0))
    ])
    edge = _clamp01((0.055 - np.abs(facet - 0.72)) / 0.055)
    col = _mix(col, (1.0, 1.0, 1.0), edge * 0.55)
    seam = _clamp01((0.045 - np.abs(facet - 0.24)) / 0.045)
    col = _mix(col, (0.06, 0.18, 0.42), seam * 0.55)
    gl = _clamp01((n2 * 1.1 + facet * 0.4 - 1.0) / 0.14)
    col = _mix(col, (1.0, 1.0, 1.0), gl * 0.36)
    height = _clamp01(0.48 + 0.28 * facet + 0.16 * band + 0.12 * n2 + 0.22 * edge - 0.24 * seam)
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


def _cell_turf(seed):
    """Lush alpine turf: soft clumps of grass blades with sunlit tips and gaps."""
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 3, 3, 2)
    clump = clump_field(seed + 3, w, h, 18, 0.105)
    clump2 = clump_field(seed + 7, w, h, 46, 0.042)
    fine = pfbm(seed + 11, w, h, 24, 24, 2)
    c1 = _clamp01(clump / 1.35)
    c2 = _clamp01(clump2 / 1.25)
    shade = _clamp01(0.22 * n1 + 0.32 * c1 + 0.26 * c2 + 0.18 * fine)
    col = _ramp(shade, [
        (0.0, (0.09, 0.24, 0.05)), (0.26, (0.20, 0.44, 0.10)),
        (0.54, (0.38, 0.66, 0.17)), (0.80, (0.62, 0.86, 0.28)),
        (1.0, (0.88, 0.98, 0.52))
    ])
    glint = _clamp01((c2 * 0.85 + c1 * 0.4 - 0.92) / 0.12)
    col = _mix(col, (0.94, 1.0, 0.64), glint * 0.40)
    fleck = _clamp01((fine - 0.68) / 0.11)
    col = _mix(col, (0.90, 0.98, 0.56), fleck * 0.28)
    height = _clamp01(0.38 + 0.34 * c1 + 0.20 * c2 + 0.12 * fine)
    return _clamp01(col), height


def _cell_ore(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 4, 4, 2)
    n2 = pfbm(seed + 7, w, h, 9, 9, 2)
    clump = clump_field(seed + 11, w, h, 9, 0.13)
    nug = _clamp01((clump - 0.52) / 0.55)
    vein = 0.5 + 0.5 * np.sin(TAU * (3.0 * U + 2.0 * V) + 2.4 * n1 + 0.7 * np.sin(TAU * 2 * V))
    vcore = _clamp01((vein - 0.80) / 0.14)
    shade = _clamp01(0.38 * n1 + 0.32 * n2 + 0.30 * (1.0 - vcore))
    col = _ramp(shade, [
        (0.0, (0.08, 0.07, 0.06)), (0.30, (0.20, 0.17, 0.12)),
        (0.62, (0.36, 0.31, 0.22)), (1.0, (0.54, 0.48, 0.38))
    ])
    col = _mix(col, (1.0, 0.72, 0.20), vcore * 0.82)
    col = _mix(col, (1.0, 0.94, 0.62), nug * 0.70)
    col = _mix(col, (1.0, 0.98, 0.80), _clamp01((nug * 1.3 + vcore * 0.4 - 1.0) / 0.3) * 0.6)
    height = _clamp01(0.44 + 0.24 * n1 + 0.16 * n2 + 0.26 * vcore + 0.18 * nug)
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
    band = 0.5 + 0.5 * np.sin(TAU * (6 * V + 2.0 * U) + 1.4 * n2)
    shade = _clamp01(0.40 * facet + 0.28 * band + 0.32 * n2)
    col = _ramp(shade, [
        (0.0, (0.52, 0.22, 0.02)), (0.26, (0.80, 0.44, 0.06)),
        (0.54, (0.96, 0.66, 0.14)), (0.78, (1.0, 0.84, 0.36)),
        (0.92, (1.0, 0.96, 0.68)), (1.0, (1.0, 1.0, 0.88))
    ])
    edge = _clamp01((0.055 - np.abs(facet - 0.72)) / 0.055)
    col = _mix(col, (1.0, 0.98, 0.80), edge * 0.55)
    seam = _clamp01((0.045 - np.abs(facet - 0.24)) / 0.045)
    col = _mix(col, (0.44, 0.16, 0.02), seam * 0.55)
    gl = _clamp01((n2 * 1.1 + facet * 0.4 - 1.0) / 0.14)
    col = _mix(col, (1.0, 1.0, 0.94), gl * 0.40)
    height = _clamp01(0.48 + 0.28 * facet + 0.16 * band + 0.12 * n2 + 0.22 * edge - 0.24 * seam)
    return _clamp01(col), height


def _cell_lichen(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 4, 4, 3)
    n2 = pfbm(seed + 7, w, h, 9, 9, 2)
    clump = clump_field(seed + 11, w, h, 11, 0.12)
    l1 = _clamp01((clump - 0.45) / 0.50)
    l2 = _clamp01((pfbm(seed + 15, w, h, 6, 6, 2) - 0.60) / 0.16)
    shade = _clamp01(0.40 * n1 + 0.28 * n2 + 0.32 * l1)
    col = _ramp(shade, [
        (0.0, (0.30, 0.28, 0.22)), (0.30, (0.54, 0.52, 0.44)),
        (0.60, (0.74, 0.72, 0.62)), (0.84, (0.90, 0.88, 0.76)), (1.0, (1.0, 0.98, 0.86))
    ])
    col = _mix(col, (0.56, 0.72, 0.34), l1 * 0.62)
    col = _mix(col, (0.92, 0.82, 0.36), l2 * 0.48)
    col = _mix(col, (0.80, 0.86, 0.88), _clamp01((n2 - 0.72) / 0.12) * 0.34)
    height = _clamp01(0.44 + 0.24 * n1 + 0.16 * n2 + 0.26 * l1)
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
    cr = _clamp01((np.abs(np.sin(TAU * 2 * V) + 1.5 * n1) - 0.93) / 0.05)
    col = _mix(col, (0.36, 0.22, 0.08), cr * 0.40)
    height = _clamp01(0.55 + 0.24 * grain + 0.10 * grain2 - 0.18 * cr)
    return _clamp01(col), height


def _cell_cloth(seed):
    w = h = TILE_SIZE
    u = (np.arange(w, dtype=np.float64) + 0.5) / w
    v = (np.arange(h, dtype=np.float64) + 0.5) / h
    U = u[None, :]
    V = v[:, None]
    n1 = pfbm(seed, w, h, 3, 2, 2)
    weave = pfbm(seed + 9, w, h, 14, 10, 2)
    fold = 0.5 + 0.5 * np.sin(TAU * 2.0 * U + 0.9 * np.sin(TAU * 1.0 * V) + 0.6 * n1)
    stripes = 0.5 + 0.5 * np.cos(TAU * 5.0 * U + 0.5 * n1)
    col = _ramp(fold, [
        (0.0, (0.32, 0.06, 0.06)), (0.30, (0.60, 0.12, 0.10)),
        (0.62, (0.84, 0.22, 0.16)), (0.85, (0.96, 0.42, 0.24)), (1.0, (1.0, 0.66, 0.42))
    ])
    gold = _clamp01((stripes - 0.74) / 0.12)
    col = _mix(col, (1.0, 0.80, 0.34), gold * 0.82)
    col = col * (0.80 + 0.20 * fold - 0.16 * weave)[..., None]
    height = _clamp01(0.46 + 0.30 * fold + 0.12 * weave + 0.10 * gold)
    return _clamp01(col), height


def _cell_iron(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 4, 4, 2)
    dimp = clump_field(seed + 5, w, h, 12, 0.10)
    riv = clump_field(seed + 9, w, h, 5, 0.055)
    fine = pfbm(seed + 13, w, h, 12, 12, 1)
    d = _clamp01(dimp / 1.2)
    r = _clamp01(riv / 1.35)
    shade = _clamp01(0.34 * n1 + 0.32 * d + 0.16 * r + 0.18 * fine)
    col = _ramp(shade, [
        (0.0, (0.16, 0.18, 0.22)), (0.26, (0.34, 0.36, 0.40)),
        (0.52, (0.54, 0.56, 0.60)), (0.78, (0.76, 0.78, 0.80)),
        (1.0, (0.96, 0.97, 1.0))
    ])
    col = _mix(col, (0.98, 0.98, 1.0), r * 0.70)
    col = _mix(col, (0.92, 0.80, 0.46), _clamp01((pfbm(seed + 21, w, h, 4, 4, 1) - 0.72) / 0.1) * 0.34)
    height = _clamp01(0.44 + 0.22 * n1 + 0.24 * d + 0.30 * r + 0.10 * fine)
    return _clamp01(col), height


def _cell_gold(seed):
    w = h = TILE_SIZE
    n1 = pfbm(seed, w, h, 4, 4, 2)
    dimp = clump_field(seed + 5, w, h, 12, 0.10)
    riv = clump_field(seed + 9, w, h, 5, 0.055)
    fine = pfbm(seed + 13, w, h, 12, 12, 1)
    d = _clamp01(dimp / 1.2)
    r = _clamp01(riv / 1.35)
    shade = _clamp01(0.34 * n1 + 0.32 * d + 0.18 * r + 0.16 * fine)
    col = _ramp(shade, [
        (0.0, (0.48, 0.26, 0.04)), (0.26, (0.74, 0.46, 0.08)),
        (0.52, (0.92, 0.66, 0.16)), (0.78, (1.0, 0.84, 0.34)),
        (1.0, (1.0, 0.98, 0.72))
    ])
    col = _mix(col, (1.0, 1.0, 0.86), r * 0.60)
    col = _mix(col, (1.0, 1.0, 0.92), _clamp01((fine - 0.70) / 0.1) * 0.44)
    height = _clamp01(0.44 + 0.22 * n1 + 0.24 * d + 0.30 * r + 0.10 * fine)
    return _clamp01(col), height


def _height_to_normal(height, strength=16.0):
    h = height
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
        0: _cell_rock(301),
        1: _cell_rock_dark(311),
        2: _cell_rock_pale(321),
        3: _cell_strata(331),
        4: _cell_shale(341),
        5: _cell_snow(351),
        6: _cell_ice(361),
        7: _cell_moss(371),
        8: _cell_turf(381),
        9: _cell_ore(391),
        10: _cell_crystal(401),
        11: _cell_lichen(411),
        12: _cell_wood(421),
        13: _cell_cloth(431),
        14: _cell_iron(441),
        15: _cell_gold(451),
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
    path = os.path.join(ASSET_DIR, 'mountain_atlas.png')
    npath = os.path.join(ASSET_DIR, 'mountain_normal.png')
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
            key = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
            n = acc.get(key)
            if self.flat[i] is not None:
                n = np.array(self.flat[i], dtype=np.float64) * 6.0
            elif n is None or float(np.linalg.norm(n)) < 1e-9:
                n = np.array([0.0, 1.0, 0.0])
            ln = float(np.linalg.norm(n))
            n = n / ln if ln > 1e-9 else np.array([0.0, 1.0, 0.0])
            out.append((float(n[0]), float(n[1]), float(n[2])))
        return out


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


def add_tube(mb, rings, sides=10, cell='wood', ridges=4, ridge_amp=0.06, ridge_phase=0.0, seed=1,
             col_lo=(0.70, 0.68, 0.60), col_hi=(1.0, 1.0, 0.94), cap_top=True, cap_bottom=True,
             noise=0.03):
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
            grad = lerp3(col_lo, col_hi, clamp(t_arc))
            bright = 0.90 + 0.12 * (0.5 + 0.5 * rmix)
            jit = 0.96 + 0.06 * math.sin(px * 0.29 + pz * 0.23 + py * 0.37 + seed)
            col = (grad[0] * bright * jit, grad[1] * bright * jit, grad[2] * bright * jit)
            idx = mb.vert(px, py, pz, cell_uv(cell, j / sides, t_arc), col)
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
        ci = mb.vert(cx + t[0] * rad * 0.4, cy + t[1] * rad * 0.4, cz + t[2] * rad * 0.4,
                     cell_uv(cell, 0.5, 0.5), col_hi)
        for j in range(sides):
            mb.tri(grid[-1][j], grid[-1][j + 1], ci)
    if cap_bottom:
        cx, cy, cz, rad = centers[0]
        t = tang[0]
        ci = mb.vert(cx - t[0] * rad * 0.4, cy - t[1] * rad * 0.4, cz - t[2] * rad * 0.4,
                     cell_uv(cell, 0.5, 0.5), col_lo)
        for j in range(sides):
            mb.tri(grid[0][j + 1], grid[0][j], ci)


def add_grass_blade(mb, x, y, z, heading, pitch, height, width, col_base, col_tip, seed=1,
                    segs=4, bend=0.0, cell='turf'):
    dirX = math.cos(heading) * math.cos(pitch)
    dirY = math.sin(pitch)
    dirZ = math.sin(heading) * math.cos(pitch)
    side = (-math.sin(heading), 0.0, math.cos(heading))
    stations = []
    for i in range(segs + 1):
        t = i / segs
        P = (x + dirX * height * t, y + dirY * height * t - bend * t * t, z + dirZ * height * t)
        T = _vnorm((dirX * height, dirY * height - 2.0 * bend * t, dirZ * height))
        n_up = _vnorm(_vcross(side, T))
        if n_up[1] < 0.18:
            n_up = _vnorm((n_up[0], n_up[1] + 0.85, n_up[2]))
        s = math.sin(math.pi * min(1.0, t * 1.20))
        w = width * (0.30 + 0.70 * (max(0.0, s) ** 0.90)) * (1.0 - t ** 3.0)
        stations.append((P, T, n_up, w, t))
    grid = []
    for P, T, n_up, w, t in stations:
        col = lerp3(col_base, col_tip, clamp(t * 0.9 + 0.05 * hsh(seed, 3)))
        row = []
        for off in (-0.5, 0.5):
            px = P[0] + side[0] * off * w
            py = P[1] + side[1] * off * w
            pz = P[2] + side[2] * off * w
            uu = 0.5 + off * 0.95
            vv = t
            idx = mb.vert(px, py, pz, cell_uv(cell, uu, vv), col, flat=n_up)
            row.append(idx)
        grid.append(row)
    for i in range(segs):
        a = grid[i]
        b = grid[i + 1]
        mb.tri(a[0], a[1], b[1])
        mb.tri(a[0], b[1], b[0])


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


def add_rounded_crystal(mb, base, height, radius, rot_x=0.0, rot_y=0.0, rot_z=0.0, cell='crystal',
                        tint=(1.0, 0.72, 0.28), top_tint=(1.0, 0.96, 0.70), sides=8, rings=5,
                        seed=1):
    """A smooth-shaded prismatic crystal: hexagonal faces with softly rounded shoulders,
    bright crystalline ridges along the prism edges and a pointed tip."""
    R = rot_matrix(rot_x, rot_y, rot_z)
    bx, by, bz = base
    ph = hsh(seed, 2) * TAU
    profile = [(0.0, 0.88), (0.07, 1.0), (0.25, 1.0), (0.55, 0.97), (0.74, 0.84), (0.86, 0.60), (0.94, 0.26)]
    n_verts = 12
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


def add_banner(mb, x, y, z, heading, pitch, length, width, seed, col_base=(0.80, 0.52, 0.48),
               col_tip=(1.0, 0.98, 0.90), segs=4):
    dirX = math.cos(heading) * math.cos(pitch)
    dirY = math.sin(pitch)
    dirZ = math.sin(heading) * math.cos(pitch)
    side = (-math.sin(heading), 0.0, math.cos(heading))
    grid = []
    for i in range(segs + 1):
        t = i / segs
        P = (x + dirX * length * t, y + dirY * length * t, z + dirZ * length * t)
        col = lerp3(col_base, col_tip, clamp(t * 0.9 + 0.05 * hsh(seed, 3)))
        row = []
        for off in (-0.5, 0.5):
            px = P[0] + side[0] * off * width
            py = P[1]
            pz = P[2] + side[2] * off * width
            idx = mb.vert(px, py, pz, cell_uv('cloth', 0.5 + off * 0.95, t * 0.9), col,
                          flat=(0.0, 1.0, 0.0) if heading < 1.0 else (1.0, 0.0, 0.0))
            row.append(idx)
        grid.append(row)
    for i in range(segs):
        a = grid[i]
        b = grid[i + 1]
        mb.tri(a[0], a[1], b[1])
        mb.tri(a[0], b[1], b[0])


def add_rune_disc(mb, x, y, z, rx, ry, rz, cell, seed, col_lo=(0.84, 0.76, 0.60),
                  col_hi=(1.0, 0.96, 0.80), studs=3):
    add_blob(mb, x, y, z, rx, ry, rz, cell, seg_w=10, seg_h=6, lump=0.03, seed=seed,
             col_lo=col_lo, col_hi=col_hi)
    for k in range(studs):
        a = k * TAU / studs + 0.7
        add_blob(mb, x + rx * 0.55, y + math.sin(a) * ry * 0.62, z + math.cos(a) * rz * 0.62,
                 rx * 0.5, ry * 0.16, rz * 0.22, 'iron', seg_w=7, seg_h=4, lump=0.02,
                 seed=seed + 5 + k, col_lo=(0.60, 0.60, 0.62), col_hi=(0.96, 0.96, 1.0))


def _rock_tint(i, lo=(0.84, 0.80, 0.74), hi=(1.0, 0.97, 0.90), vary=0.10):
    return (lerp3(lo, (0.94, 0.90, 0.84), vary * hsh(i, 3)),
            lerp3(hi, (1.0, 0.97, 0.90), vary * hsh(i, 5)))


ROCK_LO = (0.84, 0.80, 0.74)
ROCK_HI = (1.0, 0.97, 0.90)
PALE_LO = (0.88, 0.85, 0.78)
PALE_HI = (1.0, 0.98, 0.92)
COOL_LO = (0.80, 0.84, 0.88)
COOL_HI = (1.0, 1.0, 1.0)
DARK_LO = (0.78, 0.80, 0.84)
DARK_HI = (0.98, 0.99, 1.0)
SNOW_LO = (0.90, 0.94, 1.0)
SNOW_HI = (1.0, 1.0, 1.0)
MOSS_LO = (0.70, 0.80, 0.62)
MOSS_HI = (0.98, 1.0, 0.80)
TURF_LO = (0.72, 0.86, 0.56)
TURF_HI = (0.96, 1.0, 0.78)
ORE_LO = (0.86, 0.84, 0.76)
ORE_HI = (1.0, 0.98, 0.90)


def add_moss_cushion(mb, x, y, z, rx, ry, rz, seed, col_lo=MOSS_LO, col_hi=MOSS_HI,
                     tilt=-0.12, rot_y=0.0, seg_w=12, seg_h=6):
    add_blob(mb, x, y, z, rx, ry, rz, 'moss', seg_w=seg_w, seg_h=seg_h, lump=0.12, seed=seed,
             rot_y=rot_y, rot_z=tilt,
             col_lo=lerp3(col_lo, (0.56, 0.76, 0.46), 0.2 + 0.25 * hsh(seed, 3)), col_hi=col_hi)


def add_snow_cap(mb, x, y, z, rx, ry, rz, seed, tilt=-0.10, rot_y=0.0, seg_w=12, seg_h=6):
    add_blob(mb, x, y, z, rx, ry, rz, 'snow', seg_w=seg_w, seg_h=seg_h, lump=0.12, seed=seed,
             rot_y=rot_y, rot_z=tilt, col_lo=SNOW_LO, col_hi=SNOW_HI)


def add_ore_nuggets(mb, spots, seed):
    for i, S in enumerate(spots):
        x, y, z, rx, ry, rz = S[:6]
        add_blob(mb, x, y, z, rx, ry, rz, 'ore', seg_w=9, seg_h=6, lump=0.14, crag=0.10,
                 seed=seed + i * 5, col_lo=ORE_LO, col_hi=ORE_HI)


def add_crystals(mb, spots, seed, cell='crystal'):
    """spots: (x, y, z, height, radius, tilt_x, rot_y, tint_lo, tint_hi)"""
    for i, C in enumerate(spots):
        add_rounded_crystal(mb, (C[0], C[1], C[2]), C[3], C[4],
                            rot_x=C[5], rot_y=C[6], rot_z=C[7] if len(C) > 7 else 0.0,
                            cell=cell, tint=C[8] if len(C) > 8 else (1.0, 0.72, 0.30),
                            top_tint=C[9] if len(C) > 9 else (1.0, 0.96, 0.70),
                            sides=8, rings=5, seed=seed + i * 11)


AMBER = ((0.96, 0.44, 0.06), (1.0, 0.88, 0.32))
GOLD = ((1.0, 0.72, 0.12), (1.0, 0.97, 0.52))
PALE_CRY = ((1.0, 0.84, 0.38), (1.0, 0.98, 0.78))
SKY = ((0.10, 0.46, 0.94), (0.72, 0.94, 1.0))
ICE_BLUE = ((0.22, 0.58, 0.98), (0.88, 0.98, 1.0))


# =====================================================================
#  Mountain models
# =====================================================================
# Terraced heightfield massifs: jagged outlines, sheer cliff tiers, rock
# benches, talus toes and buried skirts. Peaks are polar heightfields, ridges
# and cliff walls are strips whose foot ring sits flush on the flat terrain
# plateau and whose skirts plunge below the surrounding slopes.
def _sstep(t):
    t = clamp(t)
    return t * t * (3.0 - 2.0 * t)


# Cross-section profiles (normalized distance from crest t -> height fraction).
# Steep segments (slope >= 2.2) interpolate linearly and read as sheer cliff
# tiers; gentler benches smoothstep into rock ledges, talus toes and buried
# skirts. A flat talus apron (v = 0) is the foot ring that rests flush on the
# terrain plateau, and the skirt below plunges underground.
PEAK_PROFILE = [
    (0.000, 1.000), (0.050, 0.975), (0.095, 0.930), (0.130, 0.900),
    (0.145, 0.720), (0.205, 0.695), (0.220, 0.520), (0.290, 0.490),
    (0.310, 0.300), (0.400, 0.265), (0.425, 0.105), (0.520, 0.075),
    (0.545, 0.000), (0.700, 0.000), (0.830, 0.000), (0.915, -0.060),
    (1.000, -0.600),
]

RIDGE_PROFILE = [
    # Wide crest cap, broad sheer rock faces with narrow grassy ledges, then a
    # talus foot skirt.  The steep tiers carry most of the radial width so the
    # flank reads as a craggy rock ridge rather than a stack of flat shelves.
    (0.000, 1.000), (0.070, 0.985), (0.100, 0.955), (0.160, 0.740),
    (0.190, 0.720), (0.270, 0.460), (0.305, 0.440), (0.405, 0.180),
    (0.450, 0.160), (0.540, 0.000), (0.700, 0.000), (0.840, 0.000),
    (0.920, -0.060), (1.000, -0.580),
]

LEDGE_PROFILE = [
    (0.000, 1.000), (0.340, 1.000), (0.365, 0.700), (0.440, 0.670),
    (0.460, 0.480), (0.550, 0.450), (0.570, 0.260), (0.650, 0.230),
    (0.675, 0.080), (0.760, 0.050), (0.850, 0.000), (0.930, -0.060),
    (1.000, -0.560),
]

# Cliff wall: t runs from the road-facing skirt (0) to the uphill skirt (1);
# sheer front face, broad crest ledge, steep back slope.
WALL_PROFILE = [
    (0.000, -0.520), (0.060, -0.060), (0.115, 0.000), (0.165, 0.230),
    (0.230, 0.570), (0.270, 0.700), (0.305, 0.860), (0.340, 0.970),
    (0.410, 1.000), (0.520, 0.995), (0.600, 0.950), (0.680, 0.840),
    (0.770, 0.600), (0.855, 0.280), (0.920, 0.020), (0.955, -0.050),
    (1.000, -0.500),
]

PEAK_T_FOOT = 0.83
RIDGE_T_FOOT = 0.84
LEDGE_T_FOOT = 0.85
WALL_T_FOOT = 0.115


def _sample_profile(ctrl, t):
    if t <= ctrl[0][0]:
        return ctrl[0][1]
    for i in range(len(ctrl) - 1):
        t0, v0 = ctrl[i]
        t1, v1 = ctrl[i + 1]
        if t <= t1:
            f = (t - t0) / (t1 - t0)
            slope = abs((v1 - v0) / (t1 - t0))
            if slope < 1.5:
                f = f * f * (3.0 - 2.0 * f)
            return v0 + (v1 - v0) * f
    return ctrl[-1][1]


def _ring_ts(ctrl, steep_sub=3, bench_sub=2):
    ts = []
    for i in range(len(ctrl) - 1):
        t0, v0 = ctrl[i]
        t1, v1 = ctrl[i + 1]
        slope = abs((v1 - v0) / (t1 - t0))
        n = steep_sub if slope > 1.5 else bench_sub
        for k in range(n + 1):
            t = t0 + (t1 - t0) * (k / n)
            if ts and abs(t - ts[-1]) < 1e-6:
                continue
            ts.append(t)
    return ts


def _tier_info(ctrl, t):
    for i in range(len(ctrl) - 1):
        t0, v0 = ctrl[i]
        t1, v1 = ctrl[i + 1]
        if t <= t1 + 1e-9:
            slope = abs((v1 - v0) / (t1 - t0))
            return i, slope
    return len(ctrl) - 2, 0.0


def _tier_index_start(ctrl, t):
    """Index of the profile tier that starts at t (interior points belong to
    the tier containing them; boundary points belong to the following tier)."""
    n = len(ctrl) - 1
    for i in range(n):
        t1 = ctrl[i + 1][0]
        if t < t1 - 1e-9:
            return i
    return n - 1


def _tier_cell(ctrl, i, v, snow=False, snow_line=0.72, seed=0, sec=0):
    """Pick the atlas cell for one profile tier: snow at the summit, craggy
    granite on sheer cliff tiers (with occasional weathered strata seams),
    mossy alpine ledges or pale granite on rock benches, dark talus at the
    foot and buried skirt. `sec` varies the cell per strip section so ledges
    and rock tones break up along the length instead of forming long stripes."""
    if snow and v >= snow_line:
        return 'snow'
    if v < -0.02:
        return 'rock_dark'
    t0, v0 = ctrl[i]
    t1, v1 = ctrl[i + 1]
    slope = abs((v1 - v0) / (t1 - t0))
    if slope >= 2.2:
        h = hsh(seed * 17 + i * 11 + sec * 37 + 5, 5)
        if h > 0.86:
            return 'strata'
        return 'rock_dark' if h > 0.46 else 'rock'
    if slope >= 1.0:
        return 'rock'
    if v <= 0.03:
        h = hsh(seed * 19 + i * 7 + sec * 23 + 2, 9)
        if h > 0.72:
            return 'shale'
        if h > 0.36:
            return 'rock_pale'
        return 'rock_dark'
    # rock benches / ledges: lush turf and moss break up the pale granite rims
    h = hsh(seed * 13 + i * 5 + 3 + sec * 41, 7)
    if h > 0.74:
        return 'turf'
    if h > 0.52:
        return 'moss'
    if h > 0.26:
        return 'rock_pale'
    return 'rock'


def _cell_for_ring(ctrl, t, v, snow=False, snow_line=0.72, seed=0, sec=0):
    """Cell at a ring station (the tier ending at a boundary station)."""
    i, _slope = _tier_info(ctrl, t)
    return _tier_cell(ctrl, i, v, snow, snow_line, seed, sec)


def _fract(x):
    return x - math.floor(x)


def _arc_at(ctrl, t, sz, sy):
    """Profile arc length (world px) from the crest (t = 0) to t, where the
    horizontal scale is sz px per unit t and the vertical scale is sy px per v."""
    s = 0.0
    if t <= 0.0:
        return 0.0
    for i in range(len(ctrl) - 1):
        t0, v0 = ctrl[i]
        t1, v1 = ctrl[i + 1]
        if t <= t0:
            break
        tt = min(t, t1)
        f = (tt - t0) / (t1 - t0)
        s += math.hypot((tt - t0) * sz, (v1 - v0) * sy * f)
        if t <= t1:
            break
    return s


def _t_at_arc(ctrl, s, sz, sy):
    if s <= 0.0:
        return 0.0
    acc = 0.0
    for i in range(len(ctrl) - 1):
        t0, v0 = ctrl[i]
        t1, v1 = ctrl[i + 1]
        seg = math.hypot((t1 - t0) * sz, (v1 - v0) * sy)
        if acc + seg >= s - 1e-9:
            f = (s - acc) / seg if seg > 1e-9 else 0.0
            return t0 + (t1 - t0) * f
        acc += seg
    return ctrl[-1][0]


def _profile_rows(ctrl, sz, sy, tile=240.0, snow=False, snow_line=0.72,
                  seed=0, sec=0, steep_sub=3, bench_sub=2):
    """Ordered (t, v, uv, cell) rows along a profile from the crest/road skirt
    (arc 0) to the far foot.  Two kinds of duplicate rows are emitted so UVs
    never interpolate across atlas cells or across a tile wrap:

      * every tier boundary yields two rows at the same t — the closing row
        with the previous tier's cell and the opening row with the next
        tier's cell (the quad between them is degenerate and skipped);
      * each tile-wrap arc yields a (uv = 1.0) row and a (uv = 0.0) row at the
        same t (coincident with a tier boundary when the two happen together).
    """
    total = _arc_at(ctrl, 1.0, sz, sy)
    wraps = []
    k = 1
    while k * tile < total - 1e-3:
        wraps.append(k * tile)
        k += 1
    base = []  # (t, v, arc, cell) in arc order
    for i in range(len(ctrl) - 1):
        t0, v0 = ctrl[i]
        t1, v1 = ctrl[i + 1]
        slope = abs((v1 - v0) / (t1 - t0))
        sub = steep_sub if slope > 1.5 else bench_sub
        cell = _tier_cell(ctrl, i, (v0 + v1) * 0.5, snow, snow_line, seed, sec)
        for s in range(sub + 1):
            t = t0 + (t1 - t0) * (s / sub)
            v = _sample_profile(ctrl, t)
            arc = _arc_at(ctrl, t, sz, sy)
            # a station sitting on the tier boundary belongs to this tier only
            # when it closes it; the opening duplicate of the next tier is
            # emitted by the following segment.
            base.append((t, v, arc, cell))
    # Sort by arc, stable so tier-boundary pairs keep prev/next order.
    base.sort(key=lambda r: r[2])
    out = []
    wi = 0
    i = 0
    n = len(base)
    while i < n:
        t, v, arc, cell = base[i]
        while wi < len(wraps) and wraps[wi] < arc - 1e-6:
            w = wraps[wi]
            t_w = _t_at_arc(ctrl, w, sz, sy)
            v_w = _sample_profile(ctrl, t_w)
            ci = _tier_index_start(ctrl, t_w)
            cell_w = _tier_cell(ctrl, ci, v_w, snow, snow_line, seed, sec)
            out.append((t_w, v_w, 1.0, cell_w))
            out.append((t_w, v_w, 0.0, cell_w))
            wi += 1
        group = []
        while i < n and abs(base[i][0] - t) < 1e-9:
            group.append(base[i])
            i += 1
        wrap_here = wi < len(wraps) and abs(wraps[wi] - arc) < 1e-6
        if wrap_here:
            if len(group) == 1:
                g = group[0]
                out.append((g[0], g[1], 1.0, g[3]))
                out.append((g[0], g[1], 0.0, g[3]))
            else:
                for gi, g in enumerate(group):
                    out.append((g[0], g[1], 1.0 if gi == 0 else 0.0, g[3]))
            wi += 1
        else:
            uv = _fract(arc / tile) if arc > 1e-4 else 0.0
            for g in group:
                out.append((g[0], g[1], uv, g[3]))
    while wi < len(wraps):
        w = wraps[wi]
        t_w = _t_at_arc(ctrl, w, sz, sy)
        v_w = _sample_profile(ctrl, t_w)
        ci = _tier_index_start(ctrl, t_w)
        cell_w = _tier_cell(ctrl, ci, v_w, snow, snow_line, seed, sec)
        out.append((t_w, v_w, 1.0, cell_w))
        out.append((t_w, v_w, 0.0, cell_w))
        wi += 1
    return out


def _radial_jag(seed, jag, theta, t):
    """Jagged angular radius modulation (normalised so the max stays `jag`)."""
    if jag <= 0.0:
        return 0.0
    return jag * (math.sin(9.0 * theta + 4.2 * t + seed * 0.37)
                  + 0.55 * math.sin(15.0 * theta + 7.3 * t + seed * 0.71)
                  + 0.30 * math.sin(23.0 * theta + 3.1 * t + seed * 0.53)) / 1.85


def _outline_fn(seed, amp, crag):
    ph = [hsh(seed, k) * TAU for k in range(1, 9)]

    def fn(theta):
        s = (0.50 * math.sin(2.0 * theta + ph[0]) + 0.34 * math.sin(3.0 * theta + ph[1])
             + 0.22 * math.sin(5.0 * theta + ph[2]) + 0.12 * math.sin(7.0 * theta + ph[3])
             + 0.08 * math.sin(11.0 * theta + ph[4]))
        c = (0.60 * math.sin(8.0 * theta + ph[5]) * math.sin(5.0 * theta + ph[6] + 0.7)
             + 0.45 * math.sin(6.0 * theta + ph[7]) * math.sin(9.0 * theta + ph[0] + 0.4)
             + 0.30 * math.sin(12.0 * theta + ph[2]) * math.sin(7.0 * theta + ph[4] + 0.2))
        return 1.0 + amp * (s / 1.26) + crag * (c / 1.35)
    return fn


def _outline_max(amp, crag, jag=0.0):
    return 1.0 + amp + crag + jag


ROCK_TINT_LO = (0.76, 0.74, 0.70)
ROCK_TINT_HI = (1.0, 0.98, 0.93)
SNOW_TINT_LO = (0.94, 0.97, 1.0)


def _ring_wobble(v, wob, theta, ri, wp1, wp2):
    """Per-ring, per-angle vertical wobble that breaks flat pancake tiers into
    crag steps and pinnacles. Fades out near the apex (so the apex fan stays
    clean) and at the foot (so the foot ring rests flush at y = 0)."""
    if v <= 0.0 or wob <= 0.0:
        return 0.0
    env = _sstep((0.97 - v) / 0.26) * clamp(v * 6.0)
    return wob * env * (0.68 * math.sin(2.0 * theta + wp1 + 0.85 * ri)
                        + 0.42 * math.sin(5.0 * theta + wp2 - 0.70 * ri))


# ---- polar massif (peaks, crags, ore ledges, flat-topped plateaus) --------
def _polar_massif(mb, seed, R, H, profile, seg_w=72, rep=4, amp=0.17, crag=0.10,
                  tilt=(0.0, 0.0), jag=0.05, snow=False, snow_line=0.72,
                  flat_top=0.0, tint_lo=ROCK_TINT_LO, tint_hi=ROCK_TINT_HI,
                  wob=24.0, tile=240.0):
    ts = _ring_ts(profile, 3, 2)
    outline = _outline_fn(seed, amp, crag)
    tx, tz = tilt
    seg_sec = seg_w // rep
    rows = _profile_rows(profile, R, H, tile, snow, snow_line, seed)
    if flat_top > 0.0:
        rows = [r for r in rows if r[0] >= flat_top - 1e-6]
    else:
        rows = rows[1:]

    wp1 = hsh(seed, 17) * TAU
    wp2 = hsh(seed, 19) * TAU

    rings = []
    for ri, (t, v, uv, cell) in enumerate(rows):
        ri_t = min(range(len(ts)), key=lambda i: abs(ts[i] - t))
        secs = []
        for k in range(rep):
            row = []
            for j in range(seg_sec + 1):
                theta = k * TAU / rep + (j / seg_sec) * (TAU / rep)
                u = j / seg_sec
                r = R * t * outline(theta) * (1.0 + _radial_jag(seed, jag, theta, t))
                y = H * v + _ring_wobble(v, wob, theta, ri_t, wp1, wp2)
                px = r * math.cos(theta) + tx * y
                pz = r * math.sin(theta) + tz * y
                n = 0.5 + 0.5 * math.sin(3.1 * theta + 1.7 * ri_t + seed * 0.2)
                f = clamp(v)
                if cell == 'snow':
                    col = lerp3(SNOW_TINT_LO, (1.0, 1.0, 1.0), clamp(0.28 + 0.62 * f + 0.16 * (n - 0.5)))
                elif cell in ('rock_dark', 'strata', 'shale'):
                    col = lerp3(tint_lo, tint_hi, clamp(0.08 + 0.82 * f + 0.16 * (n - 0.5)))
                elif cell in ('moss', 'turf'):
                    col = lerp3(tint_lo, (0.94, 0.98, 0.72), clamp(0.20 + 0.70 * f + 0.14 * (n - 0.5)))
                else:
                    col = lerp3(tint_lo, tint_hi, clamp(0.14 + 0.80 * f + 0.18 * (n - 0.5)))
                idx = mb.vert(px, y, pz, cell_uv(cell, u, uv), col)
                row.append(idx)
            secs.append(row)
        rings.append(secs)

    for ri in range(len(rings) - 1):
        top = rings[ri]
        bot = rings[ri + 1]
        for k in range(rep):
            for j in range(seg_sec):
                a = top[k][j]
                b = top[k][j + 1]
                c = bot[k][j]
                d = bot[k][j + 1]
                mb.tri(a, b, c)
                mb.tri(b, d, c)

    top_ring = rings[0]
    t0, v0, uv0, cell0 = rows[0]
    if cell0 == 'snow':
        apex_col = (0.98, 0.99, 1.0)
    elif cell0 in ('moss', 'turf'):
        apex_col = (0.76, 0.90, 0.50)
    else:
        apex_col = lerp3(tint_lo, tint_hi, 0.88)
    ax = tx * H * v0
    az = tz * H * v0
    ai = mb.vert(ax, H * v0, az, cell_uv(cell0, 0.5, 0.0), apex_col)
    for k in range(rep):
        for j in range(seg_sec):
            mb.tri(ai, top_ring[k][j + 1], top_ring[k][j])


def _surface_point(seed, R, H, profile, amp, crag, tilt, t, theta, jag=0.0, wob=24.0):
    outline = _outline_fn(seed, amp, crag)
    ts = _ring_ts(profile, 3, 2)
    ri_t = min(range(len(ts)), key=lambda i: abs(ts[i] - t)) if ts else 0
    v = _sample_profile(profile, t)
    r = R * t * outline(theta) * (1.0 + _radial_jag(seed, jag, theta, t))
    y = H * v + _ring_wobble(v, wob, theta, ri_t, hsh(seed, 17) * TAU, hsh(seed, 19) * TAU)
    return (r * math.cos(theta) + tilt[0] * y, y, r * math.sin(theta) + tilt[1] * y)


def _peak_footprint(R, amp, crag, jag):
    return PEAK_T_FOOT * R * _outline_max(amp, crag, jag)


# =====================================================================
#  V2 Sculpted Triplanar Rock Formations (broad, grounded, terraced)
# =====================================================================

PEAK_PROFILE_V2 = [
    (0.000, 1.000), (0.100, 0.960), (0.195, 0.885),
    (0.265, 0.715), (0.345, 0.670),
    (0.425, 0.480), (0.520, 0.435),
    (0.610, 0.255), (0.710, 0.205),
    (0.800, 0.095), (0.895, 0.000),
    (0.950, -0.080), (1.000, -0.480),
]

CRAG_PROFILE_V2 = [
    (0.000, 1.000), (0.145, 0.970), (0.275, 0.900),
    (0.355, 0.675), (0.455, 0.630),
    (0.545, 0.380), (0.660, 0.330),
    (0.765, 0.155), (0.895, 0.000),
    (0.950, -0.080), (1.000, -0.460),
]

ORE_PROFILE_V2 = [
    (0.000, 1.000), (0.190, 0.985), (0.320, 0.935),
    (0.395, 0.665), (0.505, 0.620),
    (0.595, 0.345), (0.710, 0.290),
    (0.805, 0.125), (0.900, 0.000),
    (0.950, -0.075), (1.000, -0.460),
]

RIDGE_PROFILE_V2 = [
    (0.000, 1.000), (0.105, 0.970), (0.180, 0.915),
    (0.270, 0.695), (0.350, 0.650),
    (0.460, 0.420), (0.555, 0.375),
    (0.675, 0.195), (0.780, 0.120),
    (0.900, 0.000), (0.952, -0.085), (1.000, -0.480),
]

WALL_PROFILE_V2 = [
    (0.000, -0.460), (0.045, -0.075), (0.090, 0.000),
    (0.185, 0.180), (0.240, 0.220),
    (0.300, 0.560), (0.350, 0.605),
    (0.405, 0.945), (0.455, 0.995),
    (0.575, 1.000), (0.680, 0.960),
    (0.755, 0.720), (0.815, 0.560),
    (0.885, 0.210), (0.935, 0.000),
    (0.968, -0.075), (1.000, -0.460),
]


def _rock_cell_v2(x, y, z, nx, ny, nz, H, snow=False, snow_line=0.52, seed=0):
    """Cohesive slope- and elevation-driven atlas cell picker.
    Warm granite mountains stay in the warm granite family (rock, rock_pale,
    strata, shale) with AO shading; alpine snow mountains pair cool rock_dark
    cliffs with snowdrifts."""
    v = y / max(H, 1.0)
    w = (0.5 + 0.5 * math.sin(x * 0.007 + z * 0.009 + seed * 0.13)
         * math.cos(x * 0.006 - z * 0.007 + seed * 0.29))
    if snow:
        if v >= snow_line + 0.18:
            return 'snow'
        if v >= snow_line - 0.04 and ny > 0.34:
            return 'snow'
        if v >= snow_line - 0.12 and ny > 0.58:
            return 'snow'
        if y < -8.0:
            return 'rock_dark'
        if v <= 0.14 and ny > 0.42:
            return 'shale'
        if ny < 0.45 and 0.22 < v < 0.55 and w > 0.45:
            return 'rock_dark'
        return 'rock'
    if y < -8.0:
        return 'shale'
    # Horizontal ledges & benches: natural turf/moss pockets
    if ny > 0.76 and 0.10 < v < 0.94:
        if w > 0.58:
            return 'turf'
        if w > 0.38:
            return 'moss'
        return 'rock_pale'
    # Sloped talus apron near ground
    if v <= 0.14 and ny > 0.40:
        return 'shale' if w > 0.50 else 'rock_pale'
    # Broad horizontal weathered strata bands on sheer rock walls
    if ny < 0.46 and (0.26 < v < 0.37 or 0.62 < v < 0.72):
        return 'strata'
    if ny > 0.56 and v > 0.48:
        return 'rock_pale'
    return 'rock'


def _rock_col_v2(x, y, z, nx, ny, nz, H, cell, tint_lo, tint_hi, seed=0):
    """Warm sunlit OSRS vertex-color shading with grounded base AO & crevice depth."""
    v = clamp(y / max(H, 1.0))
    ao = clamp(0.46 + 0.54 * clamp((y + 18.0) / (H * 0.30 + 18.0)))
    up = clamp(0.5 + 0.5 * ny)
    crevice = 0.84 if ny < 0.22 else 1.0
    n = 0.5 + 0.5 * math.sin(x * 0.015 + y * 0.021 + z * 0.013 + seed * 0.21)
    if cell == 'snow':
        f = clamp(0.48 + 0.44 * up + 0.12 * (n - 0.5))
        return lerp3(SNOW_TINT_LO, (1.0, 1.0, 1.0), f)
    if cell in ('moss', 'turf'):
        f = clamp((0.30 + 0.50 * up + 0.14 * (n - 0.5)) * ao)
        return lerp3((0.66, 0.74, 0.52), (0.94, 0.98, 0.74), f)
    if cell in ('rock_dark', 'strata', 'shale'):
        f = clamp((0.20 + 0.44 * v + 0.28 * up + 0.14 * (n - 0.5)) * ao * crevice)
        return lerp3(tint_lo, tint_hi, f)
    f = clamp((0.24 + 0.44 * v + 0.28 * up + 0.16 * (n - 0.5)) * ao * crevice)
    return lerp3(tint_lo, tint_hi, f)


def _emit_triplanar_faces(mb, pts, faces, H, snow=False, snow_line=0.52,
                          tile=210.0, tint_lo=ROCK_TINT_LO, tint_hi=ROCK_TINT_HI,
                          seed=0, cell_override=None):
    """Emit a mesh of quads (4-tuples) and/or tris (3-tuples) with box/triplanar
    world-space UV projection. Choosing the atlas cell and projection axis per
    quad eliminates diagonal sawtooth seams along strata bands and snowlines."""
    cache = {}

    def get_v(pi, axis, cell, lu, lv, nx, ny, nz):
        key = (pi, axis, cell, int(round(lu * 500)), int(round(lv * 500)))
        idx = cache.get(key)
        if idx is not None:
            return idx
        px, py, pz = pts[pi]
        col = _rock_col_v2(px, py, pz, nx, ny, nz, H, cell, tint_lo, tint_hi, seed)
        idx = mb.vert(px, py, pz, cell_uv(cell, clamp(lu, 0.002, 0.998), clamp(lv, 0.002, 0.998)), col)
        cache[key] = idx
        return idx

    inv_tile = 1.0 / max(tile, 1.0)
    for face in faces:
        fp = [pts[i] for i in face]
        p0, p1, p2 = fp[0], fp[1], fp[2]
        ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        vx, vy, vz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        if len(face) == 4:
            p3 = fp[3]
            ux2, uy2, uz2 = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
            vx2, vy2, vz2 = p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]
            nx += uy2 * vz2 - uz2 * vy2
            ny += uz2 * vx2 - ux2 * vz2
            nz += ux2 * vy2 - uy2 * vx2
        ln = math.sqrt(nx * nx + ny * ny + nz * nz)
        if ln < 1e-6:
            continue
        nx /= ln
        ny /= ln
        nz /= ln
        inv_n = 1.0 / len(face)
        cx = sum(p[0] for p in fp) * inv_n
        cy = sum(p[1] for p in fp) * inv_n
        cz = sum(p[2] for p in fp) * inv_n
        cell = cell_override if cell_override else _rock_cell_v2(
            cx, cy, cz, nx, ny, nz, H, snow=snow, snow_line=snow_line, seed=seed)
        ax, ay, az = abs(nx), abs(ny), abs(nz)
        if ay >= ax and ay >= az:
            axis = 1
            raw = [(p[0] * inv_tile, p[2] * inv_tile) for p in fp]
        elif ax >= az:
            axis = 0
            raw = [(p[2] * inv_tile, p[1] * inv_tile) for p in fp]
        else:
            axis = 2
            raw = [(p[0] * inv_tile, p[1] * inv_tile) for p in fp]
        us = [r[0] for r in raw]
        vs = [r[1] for r in raw]
        min_u, max_u = min(us), max(us)
        min_v, max_v = min(vs), max(vs)
        bu = math.floor(min_u)
        bv = math.floor(min_v)
        off_u = (max_u - 1.0) if (max_u - bu > 1.0) else bu
        off_v = (max_v - 1.0) if (max_v - bv > 1.0) else bv
        span_u = max_u - min_u
        span_v = max_v - min_v
        su = (0.98 / span_u) if span_u > 0.98 else 1.0
        sv = (0.98 / span_v) if span_v > 0.98 else 1.0
        if su < 1.0:
            off_u = min_u
        if sv < 1.0:
            off_v = min_v
        vids = [get_v(face[k], axis, cell, (us[k] - off_u) * su, (vs[k] - off_v) * sv, nx, ny, nz)
                for k in range(len(face))]
        if len(vids) == 3:
            mb.tri(vids[0], vids[1], vids[2])
        else:
            mb.tri(vids[0], vids[1], vids[2])
            mb.tri(vids[0], vids[2], vids[3])


def _add_triplanar_boulder(mb, cx, cy, cz, rx, ry, rz, seed, H_ref=400.0,
                           snow=False, snow_line=0.52, seg_w=14, seg_h=7,
                           rot_y=0.0, flat_bottom=True, terraced=False,
                           tint_lo=ROCK_TINT_LO, tint_hi=ROCK_TINT_HI, tile=190.0):
    """Chunky, angular-faceted rock boulder or shoulder buttress with clean
    per-quad triplanar rock UVs."""
    pts = []
    faces = []
    cy_r, sy_r = math.cos(rot_y), math.sin(rot_y)
    ph1 = hsh(seed, 1) * TAU
    ph2 = hsh(seed, 2) * TAU
    ph3 = hsh(seed, 3) * TAU
    rings = []
    for ih in range(seg_h + 1):
        phi = -0.5 * math.pi + math.pi * (ih / seg_h)
        sp = math.sin(phi)
        cp = math.cos(phi)
        # Terraced crag shoulders taper broader at the base and flatten slightly on top
        base_flare = (1.16 - 0.28 * max(0.0, sp)) if terraced else 1.0
        row = []
        for iw in range(seg_w):
            th = TAU * (iw / seg_w)
            ct, st = math.cos(th), math.sin(th)
            n = (0.12 * math.sin(3.0 * th + ph1) * cp
                 + 0.08 * math.cos(5.0 * th - 2.0 * phi + ph2) * cp
                 + 0.05 * math.sin(2.0 * phi + 4.0 * th + ph3))
            s = (1.0 + n) * base_flare
            lx = rx * cp * ct * s
            ly = ry * sp * (1.0 + 0.06 * n)
            lz = rz * cp * st * s
            if terraced and ly > ry * 0.72:
                ly = ry * 0.72 + (ly - ry * 0.72) * 0.45
            if flat_bottom and ly < -ry * 0.35:
                ly = -ry * 0.35 + (ly + ry * 0.35) * 0.25
            wx = cx + lx * cy_r - lz * sy_r
            wy = cy + ly
            wz = cz + lx * sy_r + lz * cy_r
            row.append(len(pts))
            pts.append((wx, wy, wz))
        rings.append(row)
    for ih in range(seg_h):
        ra = rings[ih]
        rb = rings[ih + 1]
        for iw in range(seg_w):
            iw2 = (iw + 1) % seg_w
            a, b, c, d = ra[iw], ra[iw2], rb[iw], rb[iw2]
            if ih == 0:
                faces.append((a, d, c))
            elif ih == seg_h - 1:
                faces.append((a, b, d))
            else:
                faces.append((a, b, d, c))
    _emit_triplanar_faces(mb, pts, faces, H_ref, snow=snow, snow_line=snow_line,
                          tile=tile, tint_lo=tint_lo, tint_hi=tint_hi, seed=seed)


def _sculpt_polar_massif_v2(mb, seed, R, H, profile, seg_w=56, amp=0.17, crag=0.09,
                            jag=0.045, tilt=(0.0, 0.0), snow=False, snow_line=0.52,
                            wob=16.0, tile=210.0, buttresses=3,
                            tint_lo=ROCK_TINT_LO, tint_hi=ROCK_TINT_HI):
    """Build a broad, grounded, terraced rock massif with directional ridge
    spurs and per-quad triplanar UVs."""
    ts = _ring_ts(profile, steep_sub=2, bench_sub=2)
    outline = _outline_fn(seed, amp, crag)
    tx, tz = tilt
    wp1 = hsh(seed, 17) * TAU
    wp2 = hsh(seed, 19) * TAU
    bp = hsh(seed, 23) * TAU

    pts = []
    faces = []
    v_top = _sample_profile(profile, 0.0)
    apex_idx = 0
    pts.append((tx * H * v_top, H * v_top, tz * H * v_top))

    rings = []
    for ri, t in enumerate(ts[1:]):
        v = _sample_profile(profile, t)
        row = []
        for j in range(seg_w):
            theta = TAU * (j / seg_w)
            spur_env = _sstep((t - 0.05) / 0.32) * _sstep((0.96 - t) / 0.12)
            spur = 0.13 * spur_env * (0.65 * math.cos(buttresses * theta + bp)
                                      + 0.35 * math.cos((buttresses + 2) * theta - bp * 0.7))
            r = R * t * (outline(theta) + spur) * (1.0 + _radial_jag(seed, jag, theta, t))
            y = H * v + _ring_wobble(v, wob, theta, ri, wp1, wp2)
            px = r * math.cos(theta) + tx * y
            pz = r * math.sin(theta) + tz * y
            row.append(len(pts))
            pts.append((px, y, pz))
        rings.append(row)

    r0 = rings[0]
    for j in range(seg_w):
        j2 = (j + 1) % seg_w
        faces.append((apex_idx, r0[j2], r0[j]))

    for ri in range(len(rings) - 1):
        ra = rings[ri]
        rb = rings[ri + 1]
        for j in range(seg_w):
            j2 = (j + 1) % seg_w
            faces.append((ra[j], ra[j2], rb[j2], rb[j]))

    _emit_triplanar_faces(mb, pts, faces, H, snow=snow, snow_line=snow_line,
                          tile=tile, tint_lo=tint_lo, tint_hi=tint_hi, seed=seed)


def _surface_point_v2(seed, R, H, profile, amp, crag, tilt, t, theta,
                      jag=0.045, wob=16.0, buttresses=3):
    outline = _outline_fn(seed, amp, crag)
    ts = _ring_ts(profile, 2, 2)
    ri = min(range(len(ts)), key=lambda i: abs(ts[i] - t)) if ts else 0
    v = _sample_profile(profile, t)
    bp = hsh(seed, 23) * TAU
    spur_env = _sstep((t - 0.05) / 0.32) * _sstep((0.96 - t) / 0.12)
    spur = 0.13 * spur_env * (0.65 * math.cos(buttresses * theta + bp)
                              + 0.35 * math.cos((buttresses + 2) * theta - bp * 0.7))
    r = R * t * (outline(theta) + spur) * (1.0 + _radial_jag(seed, jag, theta, t))
    y = H * v + _ring_wobble(v, wob, theta, ri, hsh(seed, 17) * TAU, hsh(seed, 19) * TAU)
    return (r * math.cos(theta) + tilt[0] * y, y, r * math.sin(theta) + tilt[1] * y)


def _sculpt_ridge_v2(mb, seed, L, Zhalf, H, nx=56, nose=155.0, amp_w=0.14,
                     tilt_amp=16.0, jag_w=15.0, snow=False, snow_line=0.52,
                     tile=220.0, tint_lo=ROCK_TINT_LO, tint_hi=ROCK_TINT_HI):
    """Build a broad, undulating, multi-summit rock ridge along +X (0..L)
    with full-width terraced flanks, talus slopes and per-quad triplanar UVs."""
    ts = _ring_ts(RIDGE_PROFILE_V2, steep_sub=2, bench_sub=2)
    xsec = []
    for t in reversed(ts[1:]):
        xsec.append((-1.0, t, _sample_profile(RIDGE_PROFILE_V2, t)))
    xsec.append((0.0, 0.0, _sample_profile(RIDGE_PROFILE_V2, 0.0)))
    for t in ts[1:]:
        xsec.append((1.0, t, _sample_profile(RIDGE_PROFILE_V2, t)))

    pts = []
    faces = []
    cols = []
    for j in range(nx + 1):
        xf = j / nx
        x = xf * L
        taper = _sstep(x / nose) * _sstep((L - x) / nose)
        crest_h = (0.86 + 0.15 * math.sin(xf * math.pi * 3.0 - 0.35)
                   + 0.06 * math.sin(xf * math.pi * 5.0 + 1.2 + seed * 0.1))
        wscale = 0.68 + 0.32 * taper
        zc = tilt_amp * math.sin(xf * TAU + 0.7 + seed * 0.01) * taper
        row = []
        for (zsign, t, prof) in xsec:
            jag_z = (0.58 * math.sin(x * 0.028 + 2.4 * t + seed * 0.3)
                     + 0.42 * math.sin(x * 0.017 + 0.8 * zsign + 3.1 * t + seed * 0.7))
            jag_y = 9.0 * math.sin(x * 0.024 + 3.6 * t + seed * 0.5) * clamp(prof * 3.0)
            y = H * taper * crest_h * prof + jag_y * taper
            if prof < -0.02:
                y = min(y, H * prof * (0.45 + 0.55 * taper))
            w_mod = 1.0 + amp_w * math.sin(x * 0.013 + 2.1 + seed * 0.1 + 0.9 * zsign) * min(1.0, t * 2.5)
            z = zc + zsign * Zhalf * t * wscale * w_mod + jag_w * jag_z * taper * min(1.0, t * 3.0)
            row.append(len(pts))
            pts.append((x, y, z))
        cols.append(row)

    nrows = len(xsec)
    for j in range(nx):
        ca = cols[j]
        cb = cols[j + 1]
        for i in range(nrows - 1):
            faces.append((ca[i], ca[i + 1], cb[i + 1], cb[i]))

    _emit_triplanar_faces(mb, pts, faces, H, snow=snow, snow_line=snow_line,
                          tile=tile, tint_lo=tint_lo, tint_hi=tint_hi, seed=seed)


def _wall_crest_h(xf):
    """Gentle undulating cliff plateau height factor (no deep U-saddle)."""
    return 0.95 + 0.045 * math.sin(xf * math.pi * 2.0 + 0.5) + 0.025 * math.sin(xf * math.pi * 5.0 + 1.2)


def _wall_crest_y(xf, L, H, nose):
    x = xf * L
    taper = _sstep(x / nose) * _sstep((L - x) / nose)
    return H * taper * _wall_crest_h(xf)


def _sculpt_wall_v2(mb, seed, L, Zhalf, H, nx=42, nose=100.0, amp_w=0.08,
                    crest_tilt=9.0, jag_w=12.0, tile=200.0,
                    tint_lo=ROCK_TINT_LO, tint_hi=ROCK_TINT_HI):
    """Build a thick, broad-crested cliff wall along +X (0..L) with its
    sheer terraced face on -Z, talus toe, broad plateau top, and per-quad
    triplanar UVs."""
    ts = _ring_ts(WALL_PROFILE_V2, steep_sub=2, bench_sub=2)
    xsec = [(t, _sample_profile(WALL_PROFILE_V2, t)) for t in ts]

    pts = []
    faces = []
    cols = []
    for j in range(nx + 1):
        xf = j / nx
        x = xf * L
        taper = _sstep(x / nose) * _sstep((L - x) / nose)
        wscale = 0.74 + 0.26 * taper
        zc = crest_tilt * math.sin(xf * TAU + 0.5 + seed * 0.01) * taper
        crest_h = _wall_crest_h(xf)
        row = []
        for (t, prof) in xsec:
            zbase = -Zhalf + 2.0 * Zhalf * t
            jag_z = (0.58 * math.sin(x * 0.033 + 2.6 * t + seed * 0.3)
                     + 0.42 * math.sin(x * 0.020 + 3.8 * t + seed * 0.7))
            jag_y = 7.0 * math.sin(x * 0.026 + 3.1 * t + seed * 0.4) * clamp(prof * 3.0)
            y = H * taper * crest_h * prof + jag_y * taper
            if prof < -0.02:
                y = min(y, H * prof * (0.45 + 0.55 * taper))
            z = (zc + zbase * wscale * (1.0 + amp_w * math.sin(x * 0.015 + 1.7 + seed))
                 + jag_w * jag_z * taper)
            row.append(len(pts))
            pts.append((x, y, z))
        cols.append(row)

    nrows = len(xsec)
    for j in range(nx):
        ca = cols[j]
        cb = cols[j + 1]
        for i in range(nrows - 1):
            faces.append((ca[i], ca[i + 1], cb[i + 1], cb[i]))

    _emit_triplanar_faces(mb, pts, faces, H, snow=False, tile=tile,
                          tint_lo=tint_lo, tint_hi=tint_hi, seed=seed)


# ---- peak with broad shoulders, terraced strata & talus --------------------
def build_mountain_peak():
    mb = MB()
    seed = 3011
    R, H = 315.0, 465.0
    amp, crag, jag = 0.16, 0.09, 0.045
    tilt = (0.05, -0.03)
    _sculpt_polar_massif_v2(mb, seed, R, H, PEAK_PROFILE_V2, seg_w=56,
                            amp=amp, crag=crag, jag=jag, tilt=tilt,
                            snow=False, wob=15.0, tile=210.0, buttresses=3)

    # Integrated terraced rocky shoulder buttresses fused into the massif
    shoulders = [
        (0.46, 0.45, 138.0, 215.0, 128.0, 3021),
        (0.48, 2.55, 130.0, 190.0, 122.0, 3023),
        (0.45, 4.50, 134.0, 205.0, 124.0, 3025),
    ]
    for (tf, th, rx, ry, rz, sd) in shoulders:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.40, cz, rx, ry, rz, sd, H_ref=H,
                               seg_w=14, seg_h=7, rot_y=th, terraced=True)

    # Grounded talus boulders around the base toe
    talus = [
        (0.84, 0.15, 58.0, 36.0, 48.0, 3031), (0.86, 1.25, 52.0, 32.0, 44.0, 3033),
        (0.82, 2.10, 62.0, 40.0, 52.0, 3035), (0.85, 3.30, 54.0, 34.0, 46.0, 3037),
        (0.83, 4.15, 60.0, 38.0, 50.0, 3039), (0.86, 5.35, 50.0, 30.0, 42.0, 3041),
    ]
    for (tf, th, rx, ry, rz, sd) in talus:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.28, cz, rx, ry, rz, sd, H_ref=H,
                               seg_w=10, seg_h=5, rot_y=th + 0.4)

    def sp(t, th):
        return _surface_point_v2(seed, R, H, PEAK_PROFILE_V2, amp, crag, tilt, t, th, jag, 15.0, 3)

    for i, (t, th) in enumerate([(0.48, 0.9), (0.49, 3.1), (0.68, 1.8), (0.69, 5.0)]):
        px, y, pz = sp(t, th)
        add_grass_tuft(mb, px, y + 1.0, pz, 4, 3051 + i * 9, 14.0, 22.0, 4.2, spread_r=3.5,
                       col_base=(0.44, 0.68, 0.38), col_tip=(0.90, 0.98, 0.64))

    spots = []
    for (t, th, rx, ry, rz) in [(0.56, 1.1, 24.0, 16.0, 14.0), (0.58, 3.6, 22.0, 15.0, 13.0),
                                (0.72, 5.6, 22.0, 14.0, 13.0)]:
        px, y, pz = sp(t, th)
        spots.append((px, y + ry * 0.14, pz, rx, ry, rz))
    add_ore_nuggets(mb, spots, 3061)

    foot = 0.895 * R * _outline_max(amp, crag, jag)
    mb.meta = {'height': round(H, 1), 'footprint_r': round(foot, 1), 'foot_r': round(foot, 1)}
    return mb


# ---- snow-capped alpine peak ----------------------------------------------
def build_mountain_peak_snow():
    mb = MB()
    seed = 3111
    R, H = 325.0, 490.0
    amp, crag, jag = 0.16, 0.09, 0.045
    tilt = (-0.05, 0.03)
    t_lo, t_hi = (0.74, 0.78, 0.84), (0.96, 0.98, 1.0)
    _sculpt_polar_massif_v2(mb, seed, R, H, PEAK_PROFILE_V2, seg_w=56,
                            amp=amp, crag=crag, jag=jag, tilt=tilt,
                            snow=True, snow_line=0.48, wob=16.0, tile=210.0,
                            buttresses=3, tint_lo=t_lo, tint_hi=t_hi)

    shoulders = [
        (0.46, 0.75, 142.0, 230.0, 130.0, 3121),
        (0.48, 2.85, 134.0, 205.0, 124.0, 3123),
        (0.45, 4.85, 136.0, 215.0, 126.0, 3125),
    ]
    for (tf, th, rx, ry, rz, sd) in shoulders:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.40, cz, rx, ry, rz, sd, H_ref=H,
                               snow=True, snow_line=0.48, seg_w=14, seg_h=7, rot_y=th,
                               terraced=True, tint_lo=t_lo, tint_hi=t_hi)

    talus = [
        (0.84, 0.25, 60.0, 38.0, 50.0, 3131), (0.86, 1.55, 54.0, 34.0, 46.0, 3133),
        (0.83, 2.40, 62.0, 40.0, 52.0, 3135), (0.85, 3.70, 56.0, 35.0, 48.0, 3137),
        (0.83, 4.55, 60.0, 38.0, 50.0, 3139), (0.86, 5.75, 52.0, 32.0, 44.0, 3141),
    ]
    for (tf, th, rx, ry, rz, sd) in talus:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.28, cz, rx, ry, rz, sd, H_ref=H,
                               snow=True, snow_line=0.48, seg_w=10, seg_h=5, rot_y=th + 0.5,
                               tint_lo=t_lo, tint_hi=t_hi)

    def sp(t, th):
        return _surface_point_v2(seed, R, H, PEAK_PROFILE_V2, amp, crag, tilt, t, th, jag, 16.0, 3)

    cs = []
    for (t, th, hh, rr, rz_, lo, hi) in [
        (0.46, 1.2, 34.0, 8.0, -0.25, *ICE_BLUE),
        (0.48, 3.8, 30.0, 7.5, -0.22, *SKY),
    ]:
        px, y, pz = sp(t, th)
        cs.append((px, y - 3.0, pz, hh, rr, 0.0, -th, rz_, lo, hi))
    add_crystals(mb, cs, 3151, cell='ice')

    foot = 0.895 * R * _outline_max(amp, crag, jag)
    mb.meta = {'height': round(H, 1), 'footprint_r': round(foot, 1), 'foot_r': round(foot, 1), 'snow': True}
    return mb


# ---- mountain ridge (broad terraced range segment along +X 0..960) --------
def build_mountain_ridge():
    mb = MB()
    seed = 3311
    L, Zhalf, H = 960.0, 230.0, 355.0
    amp_w = 0.14
    _sculpt_ridge_v2(mb, seed, L, Zhalf, H, nx=56, nose=155.0, amp_w=amp_w,
                     tilt_amp=16.0, jag_w=15.0, snow=False, tile=220.0)

    buttresses = [
        (0.22, -130.0, 102.0, 152.0, 88.0, 3321),
        (0.48,  134.0, 110.0, 162.0, 92.0, 3323),
        (0.68, -132.0, 104.0, 148.0, 88.0, 3325),
        (0.80,  124.0, 94.0, 136.0, 82.0, 3327),
    ]
    for (xf, zc, rx, ry, rz, sd) in buttresses:
        _add_triplanar_boulder(mb, L * xf, ry * 0.36, zc, rx, ry, rz, sd, H_ref=H,
                               seg_w=12, seg_h=6, rot_y=0.3 * (sd % 5), terraced=True)

    talus = [
        (0.12, -168.0, 48.0, 28.0, 40.0, 3331), (0.34, -188.0, 56.0, 34.0, 46.0, 3333),
        (0.58, -185.0, 52.0, 32.0, 44.0, 3335), (0.86, -158.0, 46.0, 28.0, 38.0, 3337),
        (0.18,  175.0, 50.0, 30.0, 42.0, 3339), (0.38,  190.0, 54.0, 32.0, 46.0, 3341),
        (0.66,  186.0, 52.0, 32.0, 44.0, 3343), (0.88,  160.0, 46.0, 26.0, 38.0, 3345),
    ]
    for (xf, zc, rx, ry, rz, sd) in talus:
        _add_triplanar_boulder(mb, L * xf, ry * 0.25, zc, rx, ry, rz, sd, H_ref=H,
                               seg_w=10, seg_h=5, rot_y=0.6 * (sd % 7))

    foot = 0.900 * Zhalf * (1.0 + amp_w)
    mb.meta = {'length': round(L, 1), 'height': round(H, 1), 'width': round(2 * Zhalf, 1),
               'footprint_r': round(foot, 1), 'foot_r': round(foot, 1)}
    return mb


# ---- snow-capped mountain ridge -------------------------------------------
def build_mountain_ridge_snow():
    mb = MB()
    seed = 3411
    L, Zhalf, H = 960.0, 230.0, 375.0
    amp_w = 0.14
    t_lo, t_hi = (0.74, 0.78, 0.84), (0.96, 0.98, 1.0)
    _sculpt_ridge_v2(mb, seed, L, Zhalf, H, nx=56, nose=155.0, amp_w=amp_w,
                     tilt_amp=16.0, jag_w=15.0, snow=True, snow_line=0.50,
                     tile=220.0, tint_lo=t_lo, tint_hi=t_hi)

    buttresses = [
        (0.24, -132.0, 102.0, 158.0, 88.0, 3421),
        (0.50,  136.0, 112.0, 168.0, 94.0, 3423),
        (0.70, -130.0, 104.0, 154.0, 88.0, 3425),
        (0.82,  122.0, 94.0, 140.0, 82.0, 3427),
    ]
    for (xf, zc, rx, ry, rz, sd) in buttresses:
        _add_triplanar_boulder(mb, L * xf, ry * 0.36, zc, rx, ry, rz, sd, H_ref=H,
                               snow=True, snow_line=0.50, seg_w=12, seg_h=6,
                               rot_y=0.3 * (sd % 5), terraced=True, tint_lo=t_lo, tint_hi=t_hi)

    talus = [
        (0.14, -170.0, 48.0, 28.0, 40.0, 3431), (0.36, -188.0, 56.0, 34.0, 46.0, 3433),
        (0.60, -184.0, 52.0, 32.0, 44.0, 3435), (0.86, -158.0, 46.0, 28.0, 38.0, 3437),
        (0.20,  176.0, 50.0, 30.0, 42.0, 3439), (0.40,  190.0, 54.0, 32.0, 46.0, 3441),
        (0.66,  186.0, 52.0, 32.0, 44.0, 3443), (0.88,  160.0, 46.0, 26.0, 38.0, 3445),
    ]
    for (xf, zc, rx, ry, rz, sd) in talus:
        _add_triplanar_boulder(mb, L * xf, ry * 0.25, zc, rx, ry, rz, sd, H_ref=H,
                               snow=True, snow_line=0.50, seg_w=10, seg_h=5,
                               rot_y=0.6 * (sd % 7), tint_lo=t_lo, tint_hi=t_hi)

    foot = 0.900 * Zhalf * (1.0 + amp_w)
    mb.meta = {'length': round(L, 1), 'height': round(H, 1), 'width': round(2 * Zhalf, 1),
               'footprint_r': round(foot, 1), 'foot_r': round(foot, 1), 'snow': True}
    return mb


# ---- cliff wall (thick, terraced rock massif along +X 0..480) -------------
def build_cliff_wall():
    mb = MB()
    seed = 3611
    L, Zhalf, H, nose = 480.0, 145.0, 385.0, 100.0
    _sculpt_wall_v2(mb, seed, L, Zhalf, H, nx=42, nose=nose, amp_w=0.08,
                    crest_tilt=8.0, jag_w=12.0, tile=200.0)

    boulders = [
        (0.08, -76.0, 62.0, 66.0, 56.0, 3621),
        (0.92, -72.0, 62.0, 64.0, 56.0, 3623),
        (0.28, -114.0, 52.0, 34.0, 44.0, 3625),
        (0.54, -118.0, 58.0, 38.0, 48.0, 3627),
        (0.76, -110.0, 50.0, 32.0, 42.0, 3629),
    ]
    for (xf, zc, rx, ry, rz, sd) in boulders:
        _add_triplanar_boulder(mb, L * xf, ry * 0.30, zc, rx, ry, rz, sd, H_ref=H,
                               seg_w=10, seg_h=5, rot_y=0.5 * (sd % 6))

    # Grass tufts planted directly on the crest plateau surface
    for i, (xf, zt) in enumerate([(0.30, 0.08), (0.48, 0.12), (0.66, 0.10)]):
        cy = _wall_crest_y(xf, L, H, nose)
        add_grass_tuft(mb, L * xf, cy - 2.0, zt * Zhalf, 4, 3641 + i * 9, 14.0, 22.0, 4.2,
                       spread_r=3.5, col_base=(0.44, 0.68, 0.38), col_tip=(0.90, 0.98, 0.64))

    spots = [
        (L * 0.32, H * 0.56, -Zhalf * 0.32, 22.0, 15.0, 13.0),
        (L * 0.62, H * 0.54, -Zhalf * 0.34, 22.0, 15.0, 13.0),
    ]
    add_ore_nuggets(mb, spots, 3651)

    foot = abs(-Zhalf + 2.0 * Zhalf * 0.090)
    mb.meta = {'length': round(L, 1), 'height': round(H, 1), 'width': round(2 * Zhalf, 1),
               'footprint_r': round(Zhalf, 1), 'foot_r': round(foot, 1), 'depth': round(2 * Zhalf, 1)}
    return mb


# ---- tall cliff wall (along +X 0..540) ------------------------------------
def build_cliff_wall_tall():
    mb = MB()
    seed = 3711
    L, Zhalf, H, nose = 540.0, 170.0, 505.0, 112.0
    _sculpt_wall_v2(mb, seed, L, Zhalf, H, nx=44, nose=nose, amp_w=0.08,
                    crest_tilt=10.0, jag_w=14.0, tile=210.0)

    boulders = [
        (0.08, -86.0, 72.0, 82.0, 64.0, 3721),
        (0.92, -82.0, 72.0, 78.0, 64.0, 3723),
        (0.26, -134.0, 58.0, 40.0, 50.0, 3725),
        (0.52, -140.0, 66.0, 44.0, 54.0, 3727),
        (0.76, -130.0, 56.0, 38.0, 48.0, 3729),
    ]
    for (xf, zc, rx, ry, rz, sd) in boulders:
        _add_triplanar_boulder(mb, L * xf, ry * 0.30, zc, rx, ry, rz, sd, H_ref=H,
                               seg_w=10, seg_h=5, rot_y=0.5 * (sd % 6))

    for i, (xf, zt) in enumerate([(0.30, 0.08), (0.48, 0.12), (0.66, 0.10)]):
        cy = _wall_crest_y(xf, L, H, nose)
        add_grass_tuft(mb, L * xf, cy - 2.0, zt * Zhalf, 4, 3741 + i * 9, 15.0, 24.0, 4.4,
                       spread_r=3.5, col_base=(0.44, 0.68, 0.38), col_tip=(0.90, 0.98, 0.64))

    spots = [
        (L * 0.30, H * 0.56, -Zhalf * 0.32, 24.0, 17.0, 14.0),
        (L * 0.60, H * 0.54, -Zhalf * 0.34, 24.0, 17.0, 14.0),
    ]
    add_ore_nuggets(mb, spots, 3751)

    foot = abs(-Zhalf + 2.0 * Zhalf * 0.090)
    mb.meta = {'length': round(L, 1), 'height': round(H, 1), 'width': round(2 * Zhalf, 1),
               'footprint_r': round(Zhalf, 1), 'foot_r': round(foot, 1), 'depth': round(2 * Zhalf, 1)}
    return mb


# ---- craggy rock face (broad asymmetric granite outcrop) ------------------
def build_rock_face():
    mb = MB()
    seed = 3811
    R, H = 175.0, 232.0
    amp, crag, jag = 0.16, 0.09, 0.045
    tilt = (0.08, 0.04)
    _sculpt_polar_massif_v2(mb, seed, R, H, CRAG_PROFILE_V2, seg_w=48,
                            amp=amp, crag=crag, jag=jag, tilt=tilt,
                            snow=False, wob=11.0, tile=185.0, buttresses=3)

    shoulders = [
        (0.48, 0.55, 82.0, 114.0, 74.0, 3821),
        (0.50, 3.45, 76.0, 102.0, 70.0, 3823),
    ]
    for (tf, th, rx, ry, rz, sd) in shoulders:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.38, cz, rx, ry, rz, sd, H_ref=H,
                               seg_w=12, seg_h=6, rot_y=th, terraced=True)

    talus = [
        (0.84, 1.55, 38.0, 24.0, 32.0, 3831),
        (0.85, 2.75, 42.0, 26.0, 36.0, 3833),
        (0.84, 4.70, 40.0, 25.0, 34.0, 3835),
        (0.86, 5.85, 36.0, 22.0, 30.0, 3837),
    ]
    for (tf, th, rx, ry, rz, sd) in talus:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.28, cz, rx, ry, rz, sd, H_ref=H,
                               seg_w=10, seg_h=5, rot_y=th + 0.4)

    def sp(t, th):
        return _surface_point_v2(seed, R, H, CRAG_PROFILE_V2, amp, crag, tilt, t, th, jag, 11.0, 3)

    for i, (t, th) in enumerate([(0.42, 1.4), (0.64, 2.9), (0.64, 5.1)]):
        px, y, pz = sp(t, th)
        add_grass_tuft(mb, px, y + 1.0, pz, 3, 3841 + i * 9, 12.0, 19.0, 3.8, spread_r=2.8,
                       col_base=(0.44, 0.68, 0.38), col_tip=(0.90, 0.98, 0.64))

    spots = []
    for (t, th, rx, ry, rz) in [(0.52, 0.9, 18.0, 13.0, 11.0), (0.54, 4.1, 18.0, 13.0, 11.0)]:
        px, y, pz = sp(t, th)
        spots.append((px, y + ry * 0.14, pz, rx, ry, rz))
    add_ore_nuggets(mb, spots, 3851)

    foot = 0.895 * R * _outline_max(amp, crag, jag)
    mb.meta = {'height': round(H, 1), 'footprint_r': round(foot, 1), 'foot_r': round(foot, 1)}
    return mb


# ---- ore ledge (broad terraced mining outcrop with veins & crystals) ------
def build_ore_ledge():
    mb = MB()
    seed = 3911
    R, H = 128.0, 152.0
    amp, crag, jag = 0.15, 0.08, 0.04
    tilt = (0.04, -0.02)
    _sculpt_polar_massif_v2(mb, seed, R, H, ORE_PROFILE_V2, seg_w=44,
                            amp=amp, crag=crag, jag=jag, tilt=tilt,
                            snow=False, wob=7.0, tile=165.0, buttresses=3)

    boulders = [
        (0.58, 1.15, 50.0, 58.0, 44.0, 3921),
        (0.60, 4.10, 48.0, 54.0, 42.0, 3923),
        (0.86, 0.25, 32.0, 20.0, 28.0, 3925),
        (0.86, 2.45, 34.0, 22.0, 28.0, 3927),
        (0.85, 5.20, 30.0, 19.0, 26.0, 3929),
    ]
    for (tf, th, rx, ry, rz, sd) in boulders:
        cx = R * tf * math.cos(th)
        cz = R * tf * math.sin(th)
        _add_triplanar_boulder(mb, cx, ry * 0.30, cz, rx, ry, rz, sd, H_ref=H,
                               seg_w=10, seg_h=5, rot_y=th + 0.3)

    def sp(t, th):
        return _surface_point_v2(seed, R, H, ORE_PROFILE_V2, amp, crag, tilt, t, th, jag, 7.0, 3)

    ore = [
        (0.47, 0.55, 19.0, 14.0, 11.0), (0.49, 2.25, 18.0, 13.0, 10.0),
        (0.49, 3.85, 18.0, 13.0, 10.0), (0.65, 1.45, 17.0, 12.0, 10.0),
        (0.67, 4.95, 17.0, 12.0, 10.0),
    ]
    spots = []
    for (t, th, rx, ry, rz) in ore:
        px, y, pz = sp(t, th)
        spots.append((px, y + ry * 0.16, pz, rx, ry, rz))
    add_ore_nuggets(mb, spots, 3931)

    cry = [
        (0.46, 0.90, 30.0, 6.5, -0.32, *AMBER),
        (0.48, 2.75, 28.0, 6.0, -0.30, *GOLD),
        (0.64, 4.45, 25.0, 5.5, -0.28, *PALE_CRY),
        (0.28, 5.50, 26.0, 5.8, -0.24, *AMBER),
    ]
    cs = []
    for (t, th, hh, rr, rz_, lo, hi) in cry:
        px, y, pz = sp(t, th)
        cs.append((px, y - 3.0, pz, hh, rr, 0.0, -th, rz_, lo, hi))
    add_crystals(mb, cs, 3941)

    for i, (t, th) in enumerate([(0.24, 1.8), (0.49, 5.3), (0.68, 3.1)]):
        px, y, pz = sp(t, th)
        add_grass_tuft(mb, px, y + 1.0, pz, 3, 3951 + i * 9, 11.0, 17.0, 3.4, spread_r=2.5,
                       col_base=(0.44, 0.68, 0.38), col_tip=(0.90, 0.98, 0.64))

    foot = 0.900 * R * _outline_max(amp, crag, jag)
    mb.meta = {'height': round(H, 1), 'footprint_r': round(foot, 1), 'foot_r': round(foot, 1)}
    return mb


# ---- plateau ledge (flat turf-capped mesa with a sheer rock rim) ----------
def build_plateau_ledge():
    mb = MB()
    seed = 4011
    R, H = 132.0, 118.0
    amp, crag, jag = 0.15, 0.09, 0.05
    tilt = (0.0, 0.0)
    flat_top = 0.34
    _polar_massif(mb, seed, R, H, LEDGE_PROFILE, seg_w=56, rep=4, amp=amp, crag=crag,
                  tilt=tilt, jag=jag, snow=False, flat_top=flat_top, wob=8.0)

    def sp(t, th):
        return _surface_point(seed, R, H, LEDGE_PROFILE, amp, crag, tilt, t, th, jag, 8.0)

    # turf cap blanket over the flat plateau top
    add_blob(mb, 0.0, H + 1.0, 0.0, R * flat_top * 1.05, 9.0, R * flat_top * 1.03, 'turf',
             seg_w=15, seg_h=5, lump=0.06, seed=4021, col_lo=TURF_LO, col_hi=TURF_HI)
    # moss cushions around the rim lip and the talus toe
    rim = [(0.380, 0.5, 26.0, 9.0, 16.0, -0.40, 4031), (0.380, 2.1, 24.0, 8.0, 15.0, -0.40, 4033),
           (0.380, 3.8, 26.0, 8.0, 16.0, -0.40, 4035), (0.380, 5.4, 22.0, 8.0, 14.0, -0.40, 4037),
           (0.490, 1.0, 28.0, 8.0, 19.0, -0.30, 4041), (0.490, 3.1, 26.0, 7.0, 18.0, -0.30, 4043),
           (0.490, 5.1, 24.0, 7.0, 17.0, -0.30, 4045)]
    for (t, th, rx, ry, rz, tl, sd) in rim:
        px, y, pz = sp(t, th)
        add_moss_cushion(mb, px, y + ry * 0.24, pz, rx, ry, rz, sd, rot_y=-th, tilt=tl, seg_w=11, seg_h=5)
    # grass tufts on the turf plateau top
    for i, (rr, th) in enumerate([(0.16, 0.4), (0.22, 1.6), (0.10, 2.9), (0.24, 4.0), (0.14, 5.2), (0.05, 1.0)]):
        px = rr * R * math.cos(th)
        pz = rr * R * math.sin(th)
        add_grass_tuft(mb, px, H + 7.0, pz, 4, 4051 + i * 9, 13.0, 22.0, 4.0, spread_r=2.8,
                       col_base=(0.44, 0.70, 0.36), col_tip=(0.94, 1.0, 0.66))
    tufts = [(0.490, 0.4), (0.490, 2.5), (0.490, 4.6)]
    for i, (t, th) in enumerate(tufts):
        px, y, pz = sp(t, th)
        add_grass_tuft(mb, px, y + 2.0, pz, 3, 4061 + i * 9, 12.0, 19.0, 3.8, spread_r=2.6,
                       col_base=(0.44, 0.70, 0.36), col_tip=(0.94, 1.0, 0.66))
    cry = [(0.390, 0.9, 42.0, 8.0, -0.34, 0.30, *AMBER),
           (0.395, 2.8, 38.0, 7.0, -0.34, 2.40, *GOLD),
           (0.430, 4.6, 34.0, 7.0, -0.30, 4.20, *PALE_CRY)]
    cs = []
    for (t, th, hh, rr, rz_, ry_, lo, hi) in cry:
        px, y, pz = sp(t, th)
        cs.append((px, y - 3.0, pz, hh, rr, 0.0, -th, rz_, lo, hi))
    add_crystals(mb, cs, 4071)

    foot = LEDGE_T_FOOT * R * _outline_max(amp, crag, jag)
    mb.meta = {'height': round(H, 1), 'footprint_r': round(foot, 1), 'foot_r': round(foot, 1),
               'plat_r': round(R * flat_top, 1)}
    return mb


def build_pass_arch():
    mb = MB()
    # piers flanking the road at local z = +-170 (opening 216 wide, 228 tall)
    pier_z = 170.0
    for side in (-1, 1):
        z = side * pier_z
        tiers = [
            (56.0, 70.0, 56.0, 64.0, 'rock_dark', 12, 7),
            (138.0, 60.0, 62.0, 56.0, 'strata', 11, 7),
            (212.0, 54.0, 60.0, 50.0, 'rock', 10, 6),
        ]
        for ri, (y, rx, ry, rz, cell, sw, sh) in enumerate(tiers):
            lo, hi = _rock_tint(ri + (0 if side < 0 else 3), ROCK_LO if ri > 0 else DARK_LO, ROCK_HI, 0.24)
            add_blob(mb, 0.0, y, z, rx, ry, rz, cell, seg_w=sw, seg_h=sh,
                     lump=0.10, crag=0.17, seed=1601 + ri * 3 + (0 if side < 0 else 17),
                     rot_y=0.2 * ri + 0.3 * side, rot_z=0.03 * side, col_lo=lo, col_hi=hi)
        # talus stones at the pier foot
        for k, (ox, oz, r) in enumerate(((-46.0, 0.0, 34.0), (44.0, 8.0 * side, 30.0), (0.0, -44.0, 30.0))):
            lo, hi = _rock_tint(k + 10, DARK_LO, DARK_HI, 0.2)
            add_blob(mb, ox, 26.0, z + oz, r, 26.0, r, 'rock_dark', seg_w=10, seg_h=6,
                     lump=0.12, crag=0.12, seed=1621 + k * 3 + (0 if side < 0 else 31),
                     rot_y=0.6 * k, col_lo=lo, col_hi=hi)
        # pier rune medallions (gold disc + iron studs + amber gem)
        for k, (y, r) in enumerate(((150.0, 27.0), (232.0, 21.0))):
            sx = 49.0 if side < 0 else -49.0
            add_rune_disc(mb, sx, y, z, 9.0, r, r, 'gold', 1631 + k * 5 + (0 if side < 0 else 11),
                          col_lo=(0.86, 0.72, 0.42), col_hi=(1.0, 0.96, 0.74), studs=3)
            add_rounded_crystal(mb, (sx + (3.0 if side < 0 else -3.0), y, z), 22.0, 8.0,
                                rot_x=0.0, rot_y=0.0, rot_z=(1.35 if side < 0 else -1.35),
                                cell='crystal', tint=AMBER[0], top_tint=AMBER[1], sides=8, rings=4,
                                seed=1641 + k)
        # moss cushion on the pier shoulder
        add_moss_cushion(mb, 0.0, 258.0, z, 44.0, 14.0, 38.0, 1651 + (0 if side < 0 else 13),
                         rot_y=0.2 * side, tilt=-0.08, seg_w=11, seg_h=5)
        for k, T in enumerate(((-18.0, 268.0, 2.0, 24.0), (14.0, 268.0, -4.0, 22.0))):
            add_grass_tuft(mb, T[0], T[1], z + T[2], 3, 1661 + k * 7 + (0 if side < 0 else 19),
                           16.0, T[3], 4.8, spread_r=2.6,
                           col_base=(0.44, 0.68, 0.38), col_tip=(0.92, 1.0, 0.66))
    # lintel chain spanning the opening (bottom at y ~ 228, top ~ 288)
    lintel = [
        (0.0, 258.0, -165.0, 42.0, 30.0, 105.0, 0.3, 0.04, 1671),
        (0.0, 258.0, 165.0, 42.0, 30.0, 105.0, 1.2, -0.04, 1673),
        (0.0, 258.0, 0.0, 44.0, 31.0, 92.0, 2.0, 0.03, 1675),
        (0.0, 258.0, -82.0, 36.0, 27.0, 62.0, 2.9, 0.02, 1677),
        (0.0, 258.0, 82.0, 36.0, 27.0, 62.0, 3.8, -0.02, 1679),
    ]
    for i, L in enumerate(lintel):
        lo, hi = _rock_tint(i + 6, PALE_LO, PALE_HI, 0.18)
        add_blob(mb, L[0], L[1], L[2], L[3], L[4], L[5], 'rock_pale', seg_w=12, seg_h=7,
                 lump=0.10, crag=0.17, seed=L[8], rot_y=L[6], rot_z=L[7], col_lo=lo, col_hi=hi)
    # keystone crown + rune disc on both faces of the lintel
    add_blob(mb, 0.0, 292.0, 0.0, 46.0, 30.0, 60.0, 'rock_pale', seg_w=12, seg_h=7,
             lump=0.09, crag=0.16, seed=1681, col_lo=PALE_LO, col_hi=PALE_HI)
    for sx in (-41.0, 41.0):
        add_rune_disc(mb, sx, 260.0, 0.0, 9.0, 30.0, 30.0, 'gold',
                      1691 + (0 if sx < 0 else 7), col_lo=(0.86, 0.72, 0.42),
                      col_hi=(1.0, 0.96, 0.74), studs=3)
        add_rounded_crystal(mb, (sx + (3.0 if sx < 0 else -3.0), 260.0, 0.0), 24.0, 8.5,
                            rot_y=0.0, rot_z=(1.35 if sx < 0 else -1.35), cell='crystal',
                            tint=GOLD[0], top_tint=GOLD[1], sides=8, rings=4,
                            seed=1697 + (0 if sx < 0 else 3))
    # crown gem disc on top of the keystone
    add_rune_disc(mb, 0.0, 320.0, 0.0, 26.0, 12.0, 34.0, 'gold', 1701,
                  col_lo=(0.86, 0.72, 0.42), col_hi=(1.0, 0.96, 0.74), studs=3)
    # moss on the keystone + lintel tops
    for k, M in enumerate(((0.0, 336.0, 0.0, 34.0, 12.0, 40.0), (0.0, 284.0, -150.0, 38.0, 12.0, 30.0),
                           (0.0, 284.0, 150.0, 38.0, 12.0, 30.0))):
        add_moss_cushion(mb, M[0], M[1], M[2], M[3], M[4], M[5], 1711 + k * 7, tilt=-0.06,
                         seg_w=11, seg_h=5)
    for k, T in enumerate(((0.0, 346.0, 0.0, 26.0), (-22.0, 346.0, 4.0, 24.0),
                           (22.0, 346.0, -4.0, 24.0), (0.0, 294.0, -152.0, 22.0),
                           (0.0, 294.0, 152.0, 22.0))):
        add_grass_tuft(mb, T[0], T[1], T[2], 3, 1721 + k * 7, 16.0, T[3], 4.8, spread_r=2.6,
                       col_base=(0.44, 0.68, 0.38), col_tip=(0.92, 1.0, 0.66))
    # banner pole + crossbar + two banners on top of the keystone
    add_tube(mb, [(0.0, 326.0, 0.0, 5.0), (0.0, 356.0, 0.0, 4.6), (0.0, 388.0, 0.0, 4.2)],
             sides=8, cell='wood', ridges=4, ridge_amp=0.05, seed=1731, col_lo=(0.66, 0.58, 0.44),
             col_hi=(1.0, 0.94, 0.76), cap_bottom=False)
    add_tube(mb, [(-36.0, 386.0, 0.0, 3.4), (-12.0, 386.0, 0.0, 3.3), (12.0, 386.0, 0.0, 3.2),
                  (36.0, 386.0, 0.0, 2.8)], sides=7, cell='wood', ridges=3, ridge_amp=0.05,
             seed=1735, col_lo=(0.66, 0.58, 0.44), col_hi=(1.0, 0.94, 0.76))
    add_banner(mb, -20.0, 386.0, 0.0, 0.0, -1.48, 54.0, 22.0, 1741)
    add_banner(mb, 20.0, 386.0, 0.0, 0.0, -1.48, 54.0, 22.0, 1743)
    # ore seams on the pier faces
    add_ore_nuggets(mb, [
        (-52.0, 108.0, -132.0, 22.0, 18.0, 12.0),
        (-48.0, 170.0, 138.0, 20.0, 16.0, 11.0),
        (52.0, 110.0, 132.0, 22.0, 18.0, 12.0),
        (48.0, 168.0, -138.0, 20.0, 16.0, 11.0),
    ], 1751)
    # crystals on the lintel shoulders
    add_crystals(mb, [
        (-28.0, 280.0, -140.0, 54.0, 10.0, 0.30, 0.5, 0.24, *AMBER),
        (-26.0, 280.0, 140.0, 48.0, 9.0, 0.28, 2.4, 0.30, *GOLD),
        (30.0, 278.0, 128.0, 44.0, 9.0, 0.26, 3.6, 0.34, *PALE_CRY),
        (28.0, 278.0, -128.0, 46.0, 9.0, 0.26, 1.2, 0.36, *AMBER),
    ], 1761)
    mb.meta = {'opening_w': 216.0, 'opening_h': 228.0, 'pier_z': pier_z, 'pier_r': 62.0,
               'height': 444.0, 'width': 84.0, 'depth': 520.0, 'footprint_r': 232.0}
    return mb


def build_pass_cairn():
    mb = MB()
    # tier 1 ring of 5 stones
    for i in range(5):
        a = i * TAU / 5.0 + 0.3
        x = math.cos(a) * 46.0
        z = math.sin(a) * 46.0
        lo, hi = _rock_tint(i, DARK_LO, DARK_HI, 0.22)
        add_blob(mb, x, 24.0, z, 36.0, 24.0, 34.0, 'rock' if i % 2 == 0 else 'strata',
                 seg_w=10, seg_h=6, lump=0.11, crag=0.15, seed=1801 + i * 3,
                 rot_y=a, col_lo=lo, col_hi=hi)
    # tier 2 ring of 4 stones
    for i in range(4):
        a = i * TAU / 4.0 + 0.6
        x = math.cos(a) * 30.0
        z = math.sin(a) * 30.0
        lo, hi = _rock_tint(i + 5, ROCK_LO, ROCK_HI, 0.22)
        add_blob(mb, x, 62.0, z, 32.0, 24.0, 30.0, 'rock' if i % 2 == 0 else 'shale',
                 seg_w=10, seg_h=6, lump=0.11, crag=0.15, seed=1821 + i * 3,
                 rot_y=a + 0.4, col_lo=lo, col_hi=hi)
    # tier 3 ring of 3 stones
    for i in range(3):
        a = i * TAU / 3.0 + 1.0
        x = math.cos(a) * 18.0
        z = math.sin(a) * 18.0
        lo, hi = _rock_tint(i + 9, PALE_LO, PALE_HI, 0.18)
        add_blob(mb, x, 98.0, z, 26.0, 24.0, 24.0, 'rock_pale', seg_w=9, seg_h=6,
                 lump=0.10, crag=0.16, seed=1841 + i * 3, rot_y=a, col_lo=lo, col_hi=hi)
    # capstone
    add_blob(mb, 0.0, 132.0, 0.0, 34.0, 26.0, 32.0, 'rock_pale', seg_w=11, seg_h=6,
             lump=0.09, crag=0.16, seed=1851, col_lo=PALE_LO, col_hi=PALE_HI)
    # leaning rune slab at the front (+z, facing the road) with gold disc
    add_blob(mb, 0.0, 72.0, 70.0, 31.0, 46.0, 13.0, 'rock_pale', seg_w=12, seg_h=7,
             lump=0.06, crag=0.08, seed=1861, rot_x=-0.14, col_lo=PALE_LO, col_hi=PALE_HI)
    add_rune_disc(mb, 0.0, 80.0, 80.0, 5.0, 19.0, 19.0, 'gold', 1865,
                  col_lo=(0.86, 0.72, 0.42), col_hi=(1.0, 0.96, 0.74), studs=3)
    add_rounded_crystal(mb, (0.0, 80.0, 84.0), 17.0, 6.5, rot_x=0.0, rot_y=0.0, rot_z=0.0,
                        cell='crystal', tint=AMBER[0], top_tint=AMBER[1], sides=8, rings=4,
                        seed=1869)
    # iron fire bowl on the capstone (embers + rim)
    add_blob(mb, 0.0, 161.0, 0.0, 26.0, 9.0, 26.0, 'iron', seg_w=12, seg_h=5,
             lump=0.03, seed=1871, col_lo=(0.60, 0.60, 0.62), col_hi=(0.96, 0.96, 1.0))
    add_blob(mb, 0.0, 167.0, 0.0, 15.0, 6.0, 15.0, 'gold', seg_w=10, seg_h=4,
             lump=0.04, seed=1873, col_lo=(0.90, 0.60, 0.16), col_hi=(1.0, 0.94, 0.62))
    # moss cushions + grass tufts around the base and tiers
    cushions = [(46.0, 50.0, 0.0, 26.0, 10.0, 24.0, -0.10, 0.2, 1881),
                (-46.0, 50.0, 0.0, 24.0, 9.0, 22.0, -0.10, 2.2, 1883),
                (0.0, 50.0, -46.0, 24.0, 9.0, 22.0, -0.10, 4.2, 1885),
                (0.0, 120.0, 0.0, 30.0, 10.0, 28.0, -0.06, 1.2, 1887)]
    for i, M in enumerate(cushions):
        add_moss_cushion(mb, M[0], M[1], M[2], M[3], M[4], M[5], M[8], rot_y=M[7], tilt=M[6],
                         seg_w=10, seg_h=5)
    tufts = [(46.0, 60.0, 0.0, 24.0), (-46.0, 60.0, 0.0, 24.0), (0.0, 60.0, -46.0, 22.0),
             (0.0, 130.0, 0.0, 22.0), (-24.0, 130.0, 4.0, 20.0)]
    for i, T in enumerate(tufts):
        add_grass_tuft(mb, T[0], T[1], T[2], 3, 1891 + i * 7, 15.0, T[3], 4.6, spread_r=2.6,
                       col_base=(0.44, 0.68, 0.38), col_tip=(0.92, 1.0, 0.66))
    # banner pole at the back-left with crossbar and one banner
    add_tube(mb, [(28.0, 148.0, -12.0, 4.4), (30.0, 190.0, -14.0, 3.8), (31.0, 232.0, -15.0, 3.4)],
             sides=7, cell='wood', ridges=4, ridge_amp=0.05, seed=1901, col_lo=(0.66, 0.58, 0.44),
             col_hi=(1.0, 0.94, 0.76), cap_bottom=False)
    add_tube(mb, [(31.0, 229.0, -33.0, 3.0), (31.0, 229.0, -15.0, 3.0), (31.0, 229.0, 3.0, 3.0)],
             sides=6, cell='wood', ridges=3, ridge_amp=0.05, seed=1903, col_lo=(0.66, 0.58, 0.44),
             col_hi=(1.0, 0.94, 0.76))
    add_banner(mb, 31.0, 229.0, -27.0, math.pi / 2, -1.46, 44.0, 20.0, 1907)
    # amber crystals at the base
    add_crystals(mb, [
        (38.0, 34.0, 38.0, 50.0, 10.0, 0.30, 0.6, 0.24, *AMBER),
        (-40.0, 34.0, 34.0, 44.0, 9.0, 0.26, 2.4, 0.30, *GOLD),
        (6.0, 44.0, -52.0, 40.0, 8.0, 0.30, 3.6, 0.34, *AMBER),
    ], 1911)
    mb.meta = {'height': 234.0, 'footprint_r': 86.0, 'fire_anchor': [0.0, 168.0, 0.0]}
    return mb


MODEL_ORDER = [
    'mountain_peak', 'mountain_peak_snow', 'mountain_ridge', 'mountain_ridge_snow',
    'cliff_wall', 'cliff_wall_tall', 'rock_face', 'pass_arch', 'pass_cairn',
    'ore_ledge', 'plateau_ledge'
]

BUILDERS = {
    'mountain_peak': build_mountain_peak,
    'mountain_peak_snow': build_mountain_peak_snow,
    'mountain_ridge': build_mountain_ridge,
    'mountain_ridge_snow': build_mountain_ridge_snow,
    'cliff_wall': build_cliff_wall,
    'cliff_wall_tall': build_cliff_wall_tall,
    'rock_face': build_rock_face,
    'pass_arch': build_pass_arch,
    'pass_cairn': build_pass_cairn,
    'ore_ledge': build_ore_ledge,
    'plateau_ledge': build_plateau_ledge,
}


# =====================================================================
#  Blender / glTF export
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
    mat = bpy.data.materials.new('RS_Mountain')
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


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='mountains/mountain_atlas.png',
               normal_uri='mountains/mountain_normal.png'):
    tmp = tempfile.mkdtemp(prefix='rs_mountain_')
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
    mat0 = mats[0] if mats else {'name': 'RS_Mountain'}
    mat0['name'] = 'RS_Mountain'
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
    print('Building %d mountain models -> %s' % (len(names), ASSET_DIR))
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
        msg = '%-18s verts=%5d tris=%5d  h=%6.1f  w=%6.1f  d=%6.1f  y[%.1f..%.1f]' % (
            name, len(mb.pos), tri_count, h, w, d, min(ys), max(ys))
        print(msg)
        if meta:
            print('   meta: ' + ', '.join('%s=%s' % (k, round(v, 2) if isinstance(v, float) else v)
                                         for k, v in meta.items()))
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
                    mat0.get('doubleSided'),
                    gltf.get('images', [{}])[0].get('uri') if gltf.get('images') else None))
                report.append({
                    'name': 'mountains/' + name,
                    'src': 'tools/blender/rs_mountain_models.py',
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
                    'texture': 'assets/models/mountains/mountain_atlas.png',
                    'normalMap': 'assets/models/mountains/mountain_normal.png',
                    'meta': meta,
                })
        if previews_dir:
            render_preview(bpy, mb, name, os.path.join(previews_dir, name + '.png'), opts['size'])
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    if report:
        report_path = os.path.join(ASSET_DIR, 'manifest.json')
        doc = {
            'generator': 'tools/blender/rs_mountain_models.py',
            'outRoot': 'assets/models/mountains',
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

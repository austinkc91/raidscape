#!/usr/bin/env python3
"""
Raidscape home-grown nature models.

Builds detailed, natural vegetation and rock models from scratch and exports
them as glTF-binary `.glb` files for the Three.js scene. Everything is authored
procedurally (smooth lumpy foliage, ridged bark tubes, ribbons for blades and
needles, faceted crystals) and textured by a shared hand-painted 4x4 atlas
(`assets/models/nature/nature_atlas.png`). The GLBs reference that atlas as an
external image URI (`nature/nature_atlas.png`), so each model stays small and
the texture is loaded once.

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_nature_models.py -- [options]

Options:
    --only a,b,c     build only the named models (see MODEL_LIST)
    --previews DIR   render an EEVEE preview PNG of each built model into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)

Outputs:
    assets/models/nature/nature_atlas.png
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
#  Atlas texture: 4x4 cells of 128 px, each holding a 120 px periodic tile
#  with a 4 px wrap-around border (for mipmaps). UVs stay inside the tile.
# =====================================================================
ATLAS_SIZE = 512
CELL_SIZE = 128
TILE_SIZE = 120
CELL_PAD = 4

CELL_NAMES = [
    'bark', 'bark_pale', 'pine_dark', 'pine_light',
    'oak_leaf', 'oak_light', 'stone', 'moss',
    'wood', 'petal', 'mushroom', 'reed',
    'grass', 'crystal', 'shore_stone', 'pebble'
]
CELL_INDEX = {name: i for i, name in enumerate(CELL_NAMES)}


def cell_uv(cell, u, v, shift_u=0.0, shift_v=0.0):
    """Local (u, v) on a cell (v=0 top) -> glTF atlas UV (v=0 top)."""
    idx = CELL_INDEX[cell] if isinstance(cell, str) else cell
    col = idx % 4
    row = idx // 4
    u = (u + shift_u) % 1.0
    v = (v + shift_v) % 1.0
    return (
        (col * CELL_SIZE + CELL_PAD + u * TILE_SIZE) / ATLAS_SIZE,
        (row * CELL_SIZE + CELL_PAD + v * TILE_SIZE) / ATLAS_SIZE
    )


def _noise2d(w, h, cx, cy, rng):
    g = rng.random((cy, cx))
    xs = np.arange(w, dtype=np.float64) * cx / w
    ys = np.arange(h, dtype=np.float64) * cy / h
    xi = np.floor(xs).astype(int)
    xf = xs - xi
    yi = np.floor(ys).astype(int)
    yf = ys - yi
    x0 = xi % cx
    x1 = (xi + 1) % cx
    y0 = yi % cy
    y1 = (yi + 1) % cy
    xf = xf * xf * (3 - 2 * xf)
    yf = yf * yf * (3 - 2 * yf)
    a = g[y0[:, None], x0[None, :]]
    b = g[y0[:, None], x1[None, :]]
    c = g[y1[:, None], x0[None, :]]
    d = g[y1[:, None], x1[None, :]]
    X = xf[None, :]
    Y = yf[:, None]
    return a * (1 - X) * (1 - Y) + b * X * (1 - Y) + c * (1 - X) * Y + d * X * Y


def _fbm(seed, w, h, cx, cy, octaves=2, gain=0.5):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w))
    amp = 1.0
    total = 0.0
    f = 1
    for _ in range(octaves):
        out += amp * _noise2d(w, h, cx * f, cy * f, rng)
        total += amp
        amp *= gain
        f *= 2
    return out / total


def _uv_grid(w, h):
    xs = (np.arange(w) + 0.5) / w
    ys = (np.arange(h) + 0.5) / h
    return xs[None, :], ys[:, None]


def _ramp(shade, stops):
    out = np.zeros(shade.shape + (3,))
    for i in range(len(stops) - 1):
        p0, c0 = stops[i]
        p1, c1 = stops[i + 1]
        t = np.clip((shade - p0) / max(1e-6, p1 - p0), 0, 1)
        c0 = np.array(c0, dtype=np.float64)
        c1 = np.array(c1, dtype=np.float64)
        col = c0[None, None, :] + (c1 - c0)[None, None, :] * t[..., None]
        mask = shade <= p1
        if i > 0:
            mask &= shade > p0
        out[mask] = col[mask]
    return out


def _lerp_col(col, target, f):
    t = np.asarray(target, dtype=np.float64)[None, None, :]
    return col * (1 - f[..., None]) + t * f[..., None]


def _clamp01(a):
    return np.clip(a, 0, 1)


def _cell_bark(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 3, 2, 2)
    n2 = _fbm(seed + 1, w, h, 7, 4, 2)
    ridge = 0.5 + 0.5 * np.cos(TAU * 6 * u + 2.2 * n1 + 0.35 * np.sin(TAU * 2 * v))
    ridge2 = 0.5 + 0.5 * np.cos(TAU * 12 * u + 2.4 * n2)
    shade = _clamp01(0.48 * ridge + 0.22 * ridge2 + 0.30 * n2)
    col = _ramp(shade, [
        (0.0, (0.28, 0.16, 0.08)), (0.38, (0.48, 0.30, 0.15)),
        (0.68, (0.68, 0.45, 0.24)), (1.0, (0.90, 0.68, 0.42))
    ])
    lichen = _clamp01((_fbm(seed + 2, w, h, 5, 5, 2) - 0.66) / 0.17)
    col = _lerp_col(col, (0.60, 0.74, 0.36), lichen * 0.55)
    high = _clamp01((_fbm(seed + 3, w, h, 4, 6, 2) - 0.74) / 0.12)
    col += high[..., None] * np.array([0.10, 0.08, 0.04])[None, None, :]
    return _clamp01(col)


def _cell_bark_pale(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 3, 2, 2)
    n2 = _fbm(seed + 1, w, h, 7, 4, 2)
    ridge = 0.5 + 0.5 * np.cos(TAU * 5 * u + 2.0 * n1 + 0.3 * np.sin(TAU * 3 * v))
    ridge2 = 0.5 + 0.5 * np.cos(TAU * 10 * u + 2.3 * n2)
    shade = _clamp01(0.48 * ridge + 0.22 * ridge2 + 0.30 * n2)
    col = _ramp(shade, [
        (0.0, (0.40, 0.37, 0.30)), (0.40, (0.62, 0.57, 0.46)),
        (0.72, (0.82, 0.77, 0.62)), (1.0, (0.96, 0.92, 0.80))
    ])
    lichen = _clamp01((_fbm(seed + 2, w, h, 5, 5, 2) - 0.64) / 0.16)
    col = _lerp_col(col, (0.72, 0.80, 0.56), lichen * 0.5)
    crack = _clamp01((_fbm(seed + 3, w, h, 6, 7, 2) - 0.77) / 0.10)
    col = _lerp_col(col, (0.46, 0.40, 0.28), crack * 0.45)
    return _clamp01(col)


def _clump_field(seed, w, h, n, r):
    """Periodic toroidal field of rounded clumps (foliage tufts / moss cushions)."""
    u, v = _uv_grid(w, h)
    rng = np.random.RandomState(seed)
    field = np.zeros((w, h))
    for k in range(n):
        cu = rng.uniform(0.0, 1.0)
        cv = rng.uniform(0.0, 1.0)
        rad = r * (0.72 + 0.5 * rng.rand())
        du = u - cu
        dv = v - cv
        du = du - np.round(du)
        dv = dv - np.round(dv)
        field += np.exp(-(du * du + dv * dv) / (rad * rad))
    return field


def _needle_cell(seed, pal):
    w = h = TILE_SIZE
    n1 = _fbm(seed, w, h, 3, 3, 2)
    clump = _clump_field(seed + 1, w, h, 11, 0.19)
    clump2 = _clump_field(seed + 2, w, h, 15, 0.065)
    c1 = np.clip(clump, 0.0, 1.25) / 1.25
    c2 = np.clip(clump2, 0.0, 1.2) / 1.2
    shade = _clamp01(0.52 * n1 + 0.30 * c1 + 0.18 * c2)
    col = _ramp(shade, pal)
    glint = _clamp01((c2 * 0.8 + c1 * 0.45 - 1.02) / 0.16)
    col = _lerp_col(col, pal[-1][1], glint * 0.30)
    return _clamp01(col)


def _leaf_cell(seed, pal):
    w = h = TILE_SIZE
    n1 = _fbm(seed, w, h, 3, 3, 2)
    clump = _clump_field(seed + 1, w, h, 9, 0.21)
    clump2 = _clump_field(seed + 2, w, h, 14, 0.08)
    c1 = np.clip(clump, 0.0, 1.25) / 1.25
    c2 = np.clip(clump2, 0.0, 1.2) / 1.2
    shade = _clamp01(0.52 * n1 + 0.30 * c1 + 0.18 * c2)
    col = _ramp(shade, pal)
    hl = _clamp01((c2 * 0.8 + c1 * 0.5 - 1.0) / 0.15)
    col = _lerp_col(col, pal[-1][1], hl * 0.32)
    return _clamp01(col)


def _cell_stone(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 4, 4, 3)
    n2 = _fbm(seed + 1, w, h, 10, 10, 2)
    n3 = _fbm(seed + 2, w, h, 7, 7, 2)
    shade = _clamp01(0.50 * n1 + 0.30 * n2 + 0.20 * n3)
    col = _ramp(shade, [
        (0.0, (0.20, 0.20, 0.17)), (0.30, (0.36, 0.35, 0.30)),
        (0.60, (0.56, 0.54, 0.46)), (0.86, (0.78, 0.76, 0.66)),
        (1.0, (0.94, 0.91, 0.8))
    ])
    contour = _fbm(seed + 3, w, h, 5, 4, 2)
    crack = _clamp01((0.042 - np.abs(contour - 0.5)) / 0.042)
    col = _lerp_col(col, (0.34, 0.32, 0.26), crack * 0.62)
    lichen = _clamp01((n3 - 0.68) / 0.16)
    col = _lerp_col(col, (0.52, 0.68, 0.38), lichen * 0.42)
    fleck = _clamp01((n2 - 0.74) / 0.12)
    col = _lerp_col(col, (0.94, 0.92, 0.8), fleck * 0.45)
    return _clamp01(col)


def _cell_moss(seed):
    w = h = TILE_SIZE
    n1 = _fbm(seed, w, h, 4, 4, 3)
    clump = _clump_field(seed + 1, w, h, 10, 0.18)
    fine = _fbm(seed + 2, w, h, 10, 10, 1)
    c1 = np.clip(clump, 0.0, 1.25) / 1.25
    shade = _clamp01(0.36 * n1 + 0.44 * c1 + 0.20 * fine)
    col = _ramp(shade, [
        (0.0, (0.06, 0.15, 0.05)), (0.40, (0.16, 0.30, 0.10)),
        (0.72, (0.27, 0.44, 0.15)), (1.0, (0.41, 0.60, 0.24))
    ])
    glint = _clamp01((c1 * 0.8 + fine * 0.4 - 0.94) / 0.14)
    col = _lerp_col(col, (0.60, 0.76, 0.38), glint * 0.25)
    return _clamp01(col)


def _cell_wood(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 3, 2, 2)
    grain = 0.5 + 0.5 * np.cos(TAU * 7 * u + 2.6 * n1 + 0.4 * np.sin(TAU * 2 * v))
    grain2 = 0.5 + 0.5 * np.cos(TAU * 14 * u + 2.2 * _fbm(seed + 1, w, h, 5, 3, 1))
    shade = _clamp01(0.52 * grain + 0.20 * grain2 + 0.28 * _fbm(seed + 2, w, h, 5, 5, 2))
    col = _ramp(shade, [
        (0.0, (0.46, 0.33, 0.16)), (0.36, (0.66, 0.52, 0.29)),
        (0.68, (0.84, 0.70, 0.46)), (1.0, (1.0, 0.92, 0.72))
    ])
    cr = _clamp01((np.abs(np.sin(TAU * 2 * v) + 1.5 * n1) - 0.93) / 0.05)
    col = _lerp_col(col, (0.48, 0.33, 0.15), cr * 0.35)
    return _clamp01(col)


def _cell_petal(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 4, 4, 2)
    vein = 0.5 + 0.5 * np.sin(TAU * (5 * u + 2 * v) + 1.8 * n1)
    shade = _clamp01(0.40 * n1 + 0.44 * vein + 0.16 * _fbm(seed + 1, w, h, 10, 10, 2))
    col = _ramp(shade, [
        (0.0, (0.60, 0.42, 0.46)), (0.36, (0.80, 0.62, 0.66)),
        (0.68, (0.93, 0.84, 0.82)), (1.0, (1.0, 0.98, 0.94))
    ])
    # soft rosy vein streaks so pale petals keep colour under bright sun
    streak = _clamp01((vein - 0.72) / 0.2)
    col = _lerp_col(col, (1.0, 0.72, 0.76), streak * 0.35)
    return _clamp01(col)


def _cell_mushroom(seed):
    # soft mottled cap: warm brown blotches with pale warts/spots
    w = h = TILE_SIZE
    n1 = _fbm(seed, w, h, 4, 4, 2)
    clump = _clump_field(seed + 1, w, h, 6, 0.24)
    c1 = np.clip(clump, 0.0, 1.3) / 1.3
    shade = _clamp01(0.48 * n1 + 0.36 * c1 + 0.16 * _fbm(seed + 2, w, h, 11, 11, 1))
    col = _ramp(shade, [
        (0.0, (0.42, 0.28, 0.12)), (0.36, (0.66, 0.48, 0.24)),
        (0.68, (0.86, 0.70, 0.42)), (1.0, (0.98, 0.90, 0.68))
    ])
    sp = _clamp01((_fbm(seed + 3, w, h, 6, 6, 1) - 0.62) / 0.16)
    col = _lerp_col(col, (1.0, 0.96, 0.86), sp * 0.5)
    return _clamp01(col)


def _cell_reed(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 3, 3, 2)
    n2 = _fbm(seed + 1, w, h, 9, 6, 2)
    stripes = 0.5 + 0.5 * np.cos(TAU * 5 * u + 1.6 * n1)
    shade = _clamp01(0.36 * stripes + 0.42 * n1 + 0.22 * n2)
    col = _ramp(shade, [
        (0.0, (0.14, 0.30, 0.08)), (0.36, (0.34, 0.56, 0.19)),
        (0.68, (0.60, 0.80, 0.33)), (1.0, (0.86, 0.95, 0.54))
    ])
    return _clamp01(col)


def _cell_grass(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 2, 4, 2)
    stripes = 0.5 + 0.5 * np.cos(TAU * 7 * u + 1.4 * n1)
    shade = _clamp01(0.58 * stripes + 0.42 * n1)
    col = _ramp(shade, [
        (0.0, (0.14, 0.32, 0.09)), (0.38, (0.34, 0.56, 0.19)),
        (0.70, (0.58, 0.78, 0.32)), (1.0, (0.82, 0.92, 0.50))
    ])
    return _clamp01(col)


def _cell_crystal(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 3, 3, 2)
    n2 = _fbm(seed + 1, w, h, 8, 8, 1)
    band = 0.5 + 0.5 * np.sin(TAU * (3 * u + 3 * v) + 0.9 * np.sin(TAU * (u + 2 * v)) + 1.6 * n1)
    facet = 0.5 + 0.5 * np.sin(TAU * (2 * u + 5 * v) + 1.2 * n1)
    shade = _clamp01(0.42 * band + 0.24 * facet + 0.34 * n2)
    col = _ramp(shade, [
        (0.0, (0.66, 0.62, 0.48)), (0.34, (0.82, 0.80, 0.66)),
        (0.66, (0.94, 0.92, 0.84)), (1.0, (1.0, 1.0, 0.98))
    ])
    gl = _clamp01((n2 * 1.1 + facet * 0.4 - 1.0) / 0.14)
    col = _lerp_col(col, (1.0, 1.0, 1.0), gl * 0.4)
    return _clamp01(col)


def _cell_shore_stone(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 4, 4, 3)
    n2 = _fbm(seed + 1, w, h, 10, 10, 2)
    shade = _clamp01(0.54 * n1 + 0.32 * n2 + 0.14 * _fbm(seed + 2, w, h, 6, 6, 2))
    col = _ramp(shade, [
        (0.0, (0.34, 0.35, 0.30)), (0.34, (0.56, 0.56, 0.48)),
        (0.66, (0.80, 0.78, 0.68)), (1.0, (0.97, 0.94, 0.84))
    ])
    contour = _fbm(seed + 3, w, h, 6, 5, 2)
    crack = _clamp01((0.04 - np.abs(contour - 0.5)) / 0.04)
    col = _lerp_col(col, (0.40, 0.38, 0.30), crack * 0.5)
    fleck = _clamp01((_fbm(seed + 4, w, h, 8, 8, 1) - 0.68) / 0.14)
    col = _lerp_col(col, (0.98, 0.90, 0.68), fleck * 0.5)
    return _clamp01(col)


def _cell_pebble(seed):
    w = h = TILE_SIZE
    u, v = _uv_grid(w, h)
    n1 = _fbm(seed, w, h, 5, 5, 3)
    n2 = _fbm(seed + 1, w, h, 12, 12, 2)
    shade = _clamp01(0.56 * n1 + 0.36 * n2 + 0.08 * _fbm(seed + 2, w, h, 7, 7, 1))
    col = _ramp(shade, [
        (0.0, (0.28, 0.28, 0.24)), (0.36, (0.48, 0.48, 0.42)),
        (0.70, (0.72, 0.70, 0.62)), (1.0, (0.94, 0.91, 0.80))
    ])
    sp = _clamp01((n2 - 0.68) / 0.14)
    col = _lerp_col(col, (0.98, 0.94, 0.82), sp * 0.4)
    return _clamp01(col)


def build_atlas():
    atlas = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    pine_dark_pal = [(0.0, (0.04, 0.12, 0.08)), (0.36, (0.10, 0.30, 0.18)),
                     (0.68, (0.20, 0.52, 0.30)), (1.0, (0.48, 0.80, 0.54))]
    pine_light_pal = [(0.0, (0.11, 0.27, 0.17)), (0.36, (0.25, 0.54, 0.30)),
                      (0.68, (0.46, 0.80, 0.48)), (1.0, (0.82, 0.98, 0.70))]
    oak_pal = [(0.0, (0.05, 0.22, 0.07)), (0.36, (0.14, 0.42, 0.12)),
               (0.68, (0.34, 0.66, 0.20)), (1.0, (0.78, 0.94, 0.50))]
    oak_light_pal = [(0.0, (0.11, 0.34, 0.11)), (0.36, (0.26, 0.58, 0.20)),
                     (0.68, (0.56, 0.84, 0.36)), (1.0, (0.92, 0.99, 0.70))]

    tiles = {
        0: _cell_bark(101),
        1: _cell_bark_pale(111),
        2: _needle_cell(121, pine_dark_pal),
        3: _needle_cell(131, pine_light_pal),
        4: _leaf_cell(141, oak_pal),
        5: _leaf_cell(151, oak_light_pal),
        6: _cell_stone(161),
        7: _cell_moss(171),
        8: _cell_wood(181),
        9: _cell_petal(191),
        10: _cell_mushroom(201),
        11: _cell_reed(211),
        12: _cell_grass(221),
        13: _cell_crystal(231),
        14: _cell_shore_stone(241),
        15: _cell_pebble(251)
    }
    for idx, tile in tiles.items():
        col = idx % 4
        row = idx // 4
        x0 = col * CELL_SIZE
        y0 = row * CELL_SIZE
        cell = np.zeros((CELL_SIZE, CELL_SIZE, 3))
        for dy in range(CELL_SIZE):
            ty = (dy - CELL_PAD) % TILE_SIZE
            for dx in range(CELL_SIZE):
                tx = (dx - CELL_PAD) % TILE_SIZE
                cell[dy, dx] = tile[ty, tx]
        atlas[y0:y0 + CELL_SIZE, x0:x0 + CELL_SIZE] = cell
    return atlas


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
           + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(png)


def write_atlas():
    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas = build_atlas()
    path = os.path.join(ASSET_DIR, 'nature_atlas.png')
    write_png(path, atlas)
    print('[atlas] wrote %s (%dx%d)' % (path, ATLAS_SIZE, ATLAS_SIZE))
    return path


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


class MB:
    def __init__(self):
        self.pos = []
        self.uv = []
        self.col = []
        self.tris = []
        self.flat = []

    def vert(self, x, y, z, uv, col, flat=None):
        self.pos.append((float(x), float(y), float(z)))
        self.uv.append((float(uv[0]), float(uv[1])))
        self.col.append((clamp(col[0]), clamp(col[1]), clamp(col[2])))
        self.flat.append(None if flat is None else (float(flat[0]), float(flat[1]), float(flat[2])))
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
            n = np.cross(P[b] - P[a], P[c] - P[a])
            for idx in (a, b, c):
                if self.flat[idx] is None:
                    key = tuple(np.round(P[idx], 5))
                    acc[key] = acc.get(key, np.zeros(3)) + n
        out = []
        for i in range(len(self.pos)):
            f = self.flat[i]
            if f is not None:
                n = np.array(f, dtype=np.float64)
            else:
                key = tuple(np.round(P[i], 5))
                n = acc.get(key, np.zeros(3))
            l = np.linalg.norm(n) or 1.0
            out.append((float(n[0] / l), float(n[1] / l), float(n[2] / l)))
        return out


# ---- tube / trunk builder ------------------------------------------------
def add_tube(mb, rings, sides=7, cell='bark', ridges=5, ridge_amp=0.12, ridge_phase=0.0, seed=1,
             col_lo=(0.68, 0.70, 0.66), col_hi=(1.0, 1.0, 0.95), uv_shift_u=0.0, uv_shift_v=0.0,
             cap_top=True, cap_bottom=True, noise=0.045, col_fn=None, moss_base=0.0,
             u_scale=1.0, v_scale=1.0):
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
        l = np.linalg.norm(d) or 1.0
        tang.append(d / l)

    def basis(t):
        if abs(t[0]) < 0.9:
            ref = np.array([1.0, 0.0, 0.0])
        else:
            ref = np.array([0.0, 0.0, 1.0])
        u = ref - t * np.dot(ref, t)
        l = np.linalg.norm(u) or 1.0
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
                ridge = math.cos(ridges * ang + ridge_phase + k * 0.52 + seed * 0.37)
                ridge2 = math.cos(ridges * 2.0 * ang + ridge_phase * 1.7 + k * 0.31 + seed * 0.19)
                rmix = ridge * 0.72 + ridge2 * 0.28
            else:
                rmix = 0.0
            nr = 1.0 + noise * math.sin(ang * 9.1 + k * 2.3 + seed * 1.7) * math.cos(ang * 5.3 - k * 1.1 + seed * 0.9)
            rr = rad * (1.0 + ridge_amp * rmix) * nr
            ca, sa = math.cos(ang), math.sin(ang)
            px = cx + (u_b[0] * ca + v_b[0] * sa) * rr
            py = cy + (u_b[1] * ca + v_b[1] * sa) * rr
            pz = cz + (u_b[2] * ca + v_b[2] * sa) * rr
            if col_fn is not None:
                col = col_fn(t_arc, rmix, ang, k)
            else:
                grad = lerp3(col_lo, col_hi, clamp(t_arc))
                bright = 0.86 + 0.14 * (0.5 + 0.5 * rmix)
                jit = 0.96 + 0.08 * math.sin(px * 0.37 + pz * 0.29 + py * 0.41 + seed)
                col = (grad[0] * bright * jit, grad[1] * bright * jit, grad[2] * bright * jit)
                if moss_base > 0.0:
                    mb_t = clamp(1.0 - t_arc / moss_base)
                    col = lerp3(col, (col[0] * 0.84, col[1] * 1.07, col[2] * 0.78), mb_t * 0.7)
            uu = (j / sides) * u_scale
            vv = t_arc * v_scale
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
        if col_fn is not None:
            cc = col_fn(1.0, 0.0, 0.0, n - 1)
        else:
            cc = col_hi
        ci = mb.vert(cx + t[0] * 0.5, cy + t[1] * 0.5, cz + t[2] * 0.5,
                     cell_uv(cell, 0.5, 0.5, uv_shift_u, uv_shift_v), cc)
        for j in range(sides):
            mb.tri(grid[-1][j], grid[-1][j + 1], ci)
    if cap_bottom:
        cx, cy, cz, rad = centers[0]
        t = tang[0]
        cc = col_fn(0.0, 0.0, 0.0, 0) if col_fn is not None else col_lo
        ci = mb.vert(cx - t[0] * 0.5, cy - t[1] * 0.5, cz - t[2] * 0.5,
                     cell_uv(cell, 0.5, 0.5, uv_shift_u, uv_shift_v), cc)
        for j in range(sides):
            mb.tri(grid[0][j + 1], grid[0][j], ci)


# ---- lumpy blob builder --------------------------------------------------
def add_blob(mb, cx, cy, cz, rx, ry, rz, cell, seg_w=6, seg_h=3, lump=0.18, seed=1,
             rot_x=0.0, rot_y=0.0, rot_z=0.0, col_lo=(0.62, 0.68, 0.62), col_hi=(1.0, 1.0, 0.94),
             tint=None, uv_shift_u=0.0, uv_shift_v=0.0, flip_v=False, uv_rot=0.0, uv_fn=None,
             crag=0.0, uv_repeat_u=1.0, uv_repeat_v=1.0):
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
                0.50 * math.sin(2.9 * dx + ph1 + 1.3 * dz)
                + 0.38 * math.sin(2.3 * dy + ph2 - 1.1 * dx)
                + 0.32 * math.sin(3.1 * dz + ph3 + 1.7 * dy)
                + 0.28 * math.sin(2.6 * dx + 2.4 * dy + ph4 - 0.9 * dz)
            )
            if crag > 0.0:
                lf += crag * (
                    0.52 * math.sin(5.7 * dx + ph1 * 1.7) * math.sin(4.9 * dz + ph2 * 1.3)
                    + 0.42 * math.sin(6.3 * dy + ph3 * 1.1) * math.sin(3.7 * dx + ph4 * 1.9)
                    + 0.32 * math.sin(8.1 * dz + ph1 * 2.1) * math.sin(6.7 * dx + ph3 * 1.5)
                )
            lx = dx * rx * lf
            ly = dy * ry * lf
            lz = dz * rz * lf
            p = R @ np.array([lx, ly, lz])
            px = cx + p[0]
            py = cy + p[1]
            pz = cz + p[2]
            t = clamp((dy + 1.0) * 0.5)
            if tint is not None:
                col = tint(dx, dy, dz, t, seed)
            else:
                grad = lerp3(col_lo, col_hi, t ** 1.1)
                jit = 0.94 + 0.10 * math.sin(dx * 6.7 + dy * 5.3 + dz * 7.1 + seed * 0.61)
                col = (grad[0] * jit, grad[1] * jit, grad[2] * jit)
            if uv_fn is not None:
                uu, vv = uv_fn(dx, dy, dz, theta, phi)
            else:
                uu = (0.5 if (i == 0 or i == seg_h) else (j / seg_w)) * uv_repeat_u
                vv = (1.0 - (i / seg_h)) * uv_repeat_v
                if flip_v:
                    vv = 1.0 - vv
                if uv_rot != 0.0:
                    du = uu - 0.5
                    dv = vv - 0.5
                    uu = 0.5 + du * math.cos(uv_rot) - dv * math.sin(uv_rot)
                    vv = 0.5 + du * math.sin(uv_rot) + dv * math.cos(uv_rot)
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


# ---- curved ribbon builder (grass blades, needles, fronds, stems) -------
def add_ribbon(mb, x, y, z, heading, lean, height, width, cell='grass', segs=2, bend=4.0,
               col_base=(0.55, 0.7, 0.5), col_tip=(1.0, 1.0, 0.8), seed=1, hang=False,
               u_range=(0.0, 1.0), v_range=(0.0, 1.0), shift_u=0.0, shift_v=0.0, taper_pow=None,
               width_mid=0.72, width_grow=0.5):
    dirX = math.cos(heading)
    dirZ = math.sin(heading)
    sideX = -dirZ
    sideZ = dirX
    stations = []
    for i in range(segs + 1):
        t = i / segs
        drift = height * lean * t * t + bend * math.sin(t * math.pi) * t
        if hang:
            yy = y - height * t * (0.92 + 0.08 * math.sin(t * math.pi))
        else:
            yy = y + height * t * (1 - 0.06 * t)
        cx = x + dirX * drift
        cz = z + dirZ * drift
        tp = taper_pow if taper_pow is not None else (1.05 if hang else 0.85)
        taper = (1 - t) ** tp
        w = width * taper * (width_mid + width_grow * math.sin(min(1.0, t * 1.7) * math.pi * 0.5))
        col = lerp3(col_base, col_tip, clamp(t * 0.95 + 0.05 * hsh(seed, i)))
        stations.append((cx, yy, cz, w, col, t))
    grid = []
    for st in stations:
        cx, yy, cz, w, col, t = st
        row = []
        vv = v_range[0] + (v_range[1] - v_range[0]) * t
        for side in (0, 1):
            sgn = -1.0 if side == 0 else 1.0
            px = cx + sgn * sideX * w * 0.5
            pz = cz + sgn * sideZ * w * 0.5
            uu = u_range[0] + (u_range[1] - u_range[0]) * side
            uv = cell_uv(cell, uu, vv, shift_u, shift_v)
            idx = mb.vert(px, yy, pz, uv, col)
            row.append(idx)
        grid.append(row)
    for i in range(segs):
        al, ar = grid[i]
        bl, br = grid[i + 1]
        mb.tri(al, ar, br)
        mb.tri(al, br, bl)


# ---- faceted crystal ------------------------------------------------------
def add_crystal(mb, base, height, radius, rot_x=0.0, rot_y=0.0, rot_z=0.0, cell='crystal',
                tint=(1.0, 0.84, 0.5), top_tint=(1.0, 0.98, 0.82), facets=6, girdle=0.42,
                low_r=0.62, seed=1):
    R = rot_matrix(rot_x, rot_y, rot_z)
    bx, by, bz = base
    hs = hsh(seed, 1)
    ring_ang = TAU / facets
    rot_off = hsh(seed, 2) * TAU
    # local points
    def xf(p):
        v = R @ np.array(p, dtype=np.float64)
        return (bx + v[0], by + v[1], bz + v[2])
    bot = xf([0, -height * 0.12, 0])
    low = [xf([math.cos(rot_off + i * ring_ang) * radius * low_r,
               height * girdle * 0.42, math.sin(rot_off + i * ring_ang) * radius * low_r]) for i in range(facets)]
    high = [xf([math.cos(rot_off + i * ring_ang) * radius,
                height * girdle, math.sin(rot_off + i * ring_ang) * radius]) for i in range(facets)]
    top = xf([0, height, 0])

    def shade_face(points, boost=1.0, grad_top=None, grad_bottom=None):
        # compute face normal in game coords for flat shading
        p0 = np.array(points[0])
        p1 = np.array(points[1])
        p2 = np.array(points[2])
        n = np.cross(p1 - p0, p2 - p0)
        l = np.linalg.norm(n) or 1.0
        n = n / l
        nup = max(0.0, n[1])
        # brightness from upward-facing normal
        bright = (0.80 + 0.30 * nup) * boost
        c0 = grad_bottom if grad_bottom is not None else tint
        c1 = grad_top if grad_top is not None else top_tint
        cols = []
        for i, p in enumerate(points):
            # vertical gradient across the face
            yfrac = clamp((p[1] - by) / max(1e-3, height))
            c = lerp3(c0, c1, clamp(yfrac * 0.9))
            cols.append((c[0] * bright, c[1] * bright, c[2] * bright))
        # planar uv for the face using local coordinates projected
        us = []
        vs = []
        for i, p in enumerate(points):
            uu = (math.atan2(p[2] - bz, p[0] - bx) / TAU) * 0.7 + 0.35 + hsh(seed + i, 4) * 0.1
            vv = clamp(1.0 - (p[1] - by) / max(1e-3, height))
            us.append(uu)
            vs.append(vv)
        return n, cols, us, vs

    def emit_face(points, boost=1.0, grad_top=None, grad_bottom=None):
        n, cols, us, vs = shade_face(points, boost, grad_top, grad_bottom)
        idx = []
        for i, p in enumerate(points):
            uv = cell_uv(cell, us[i], vs[i], hsh(seed + i, 5), hsh(seed + i, 6))
            idx.append(mb.vert(p[0], p[1], p[2], uv, cols[i], flat=n))
        mb.tri(idx[0], idx[1], idx[2])

    # bottom faces (bottom apex -> low ring), outward
    for i in range(facets):
        j = (i + 1) % facets
        emit_face([bot, low[i], low[j]], boost=0.72, grad_top=tint, grad_bottom=tint)
    # lower girdle band (two triangles per quad, outward winding)
    g0 = lerp3(tint, top_tint, 0.30)
    for i in range(facets):
        j = (i + 1) % facets
        emit_face([low[i], high[j], low[j]], boost=0.88, grad_top=g0, grad_bottom=tint)
        emit_face([low[i], high[i], high[j]], boost=0.88, grad_top=g0, grad_bottom=tint)
    # upper girdle band to the top apex
    g1 = lerp3(tint, top_tint, 0.42)
    for i in range(facets):
        j = (i + 1) % facets
        emit_face([high[i], top, high[j]], boost=1.0, grad_top=top_tint, grad_bottom=g1)


# ---- helper limb / root --------------------------------------------------
# ---- helper limb / root --------------------------------------------------
def limb_rings(x0, y0, z0, dx, dy, dz, length, r0, r1, steps=3, sag=(0.0, 0.0, 0.0),
               twist_start=0.0, twist_per=0.5, wiggle=(0.0, 0.0, 0.0)):
    dl = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    dxn, dyn, dzn = dx / dl, dy / dl, dz / dl
    rings = []
    for i in range(steps + 1):
        t = i / steps
        sb = math.sin(t * math.pi)
        wb = math.sin(t * TAU)
        rings.append((
            x0 + dxn * length * t + sag[0] * sb + wiggle[0] * wb,
            y0 + dyn * length * t + sag[1] * sb + wiggle[1] * wb,
            z0 + dzn * length * t + sag[2] * sb + wiggle[2] * wb,
            r0 + (r1 - r0) * (t ** 0.85),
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


def limb_normal(dx, dy, dz):
    """Unit vector: the upward perpendicular to a limb direction."""
    l = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    ux, uy, uz = dx / l, dy / l, dz / l
    nx, ny, nz = -ux * uy, 1.0 - uy * uy, -uz * uy
    ln = math.sqrt(nx * nx + ny * ny + nz * nz)
    if ln < 1e-4:
        return (0.0, 0.0, 0.0)
    return (nx / ln, ny / ln, nz / ln)


def euler_yzx(R):
    """Decompose R = Ry @ Rz @ Rx into (rx, ry, rz)."""
    cz = math.hypot(R[1][1], R[1][2])
    if cz > 1e-5:
        sz = R[1][0]
        cx = R[1][1] / cz
        sx = -R[1][2] / cz
        cy = R[0][0] / cz
        sy = -R[2][0] / cz
        return (math.atan2(sx, cx), math.atan2(sy, cy), math.atan2(sz, cz))
    cx = math.hypot(R[1][1], R[1][2])
    sx = -R[1][2] / cx if cx > 1e-5 else 0.0
    return (math.atan2(sx, cx if cx > 1e-5 else 1.0), math.atan2(R[2][0], R[0][0]), 0.0)


def cushion_rot(dx, dy, dz):
    """Euler (rx, ry, rz): local X along the limb, local Y = upward perpendicular
    (so a squashed blob drapes over the limb), local Z across it."""
    l = math.sqrt(dx * dx + dy * dy + dz * dz) or 1.0
    ux, uy, uz = dx / l, dy / l, dz / l
    nx, ny, nz = limb_normal(dx, dy, dz)
    if nx == 0.0 and ny == 0.0 and nz == 0.0:
        return (0.0, 0.0, 0.0)
    zx = uy * nz - uz * ny
    zy = uz * nx - ux * nz
    zz = ux * ny - uy * nx
    R = np.array([[ux, nx, zx], [uy, ny, zy], [uz, nz, zz]], dtype=np.float64)
    return euler_yzx(R)


def make_limb(mb, x0, y0, z0, dx, dy, dz, length, r0, r1, steps=3, sides=5, sag=(0.0, 0.0, 0.0),
              cell='bark', ridges=4, ridge_amp=0.15, seed=1, col_lo=(0.68, 0.70, 0.66),
              col_hi=(1.0, 1.0, 0.95), ridge_phase=0.0, twist_start=0.0, twist_per=0.5,
              moss_base=0.0, cap=True, noise=0.045, v_scale=2.4, u_scale=1.0,
              wiggle=(0.0, 0.0, 0.0)):
    rings = limb_rings(x0, y0, z0, dx, dy, dz, length, r0, r1, steps=steps, sag=sag,
                       twist_start=twist_start, twist_per=twist_per, wiggle=wiggle)
    add_tube(mb, rings, sides=sides, cell=cell, ridges=ridges, ridge_amp=ridge_amp,
             ridge_phase=ridge_phase, seed=seed, col_lo=col_lo, col_hi=col_hi,
             uv_shift_u=hsh(seed, 11) * 0.4, uv_shift_v=hsh(seed, 13) * 0.4,
             cap_top=cap, cap_bottom=cap, moss_base=moss_base, noise=noise,
             u_scale=u_scale, v_scale=v_scale)


def add_roots(mb, count, base_r, seed, cell='bark', length=32, start_y=16, r_frac=0.38,
              col_lo=(0.62, 0.65, 0.60), col_hi=(0.96, 0.96, 0.9), ridges=4, ridge_amp=0.18,
              sides=5, moss_base=0.6, v_scale=1.6):
    for i in range(count):
        a = i * TAU / count + 0.42 + hsh(seed + i, 2) * 0.45
        ca, sa = math.cos(a), math.sin(a)
        ln = length * (0.85 + hsh(seed + i, 3) * 0.4)
        r0 = base_r * r_frac
        r_in = base_r * 0.30
        rings = [
            (ca * r_in, start_y, sa * r_in, r0 * 1.08, 0.0),
            (ca * (r_in + ln * 0.34), start_y * 0.62, sa * (r_in + ln * 0.34), r0 * 0.88, 0.35),
            (ca * (r_in + ln * 0.72), start_y * 0.30, sa * (r_in + ln * 0.72), r0 * 0.58, 0.7),
            (ca * (r_in + ln), 0.8, sa * (r_in + ln), r0 * 0.20, 1.05),
        ]
        add_tube(mb, rings, sides=sides, cell=cell, ridges=ridges, ridge_amp=ridge_amp,
                 ridge_phase=hsh(seed + i, 5) * TAU, seed=seed + i * 3,
                 col_lo=col_lo, col_hi=col_hi, cap_top=True, cap_bottom=True,
                 uv_shift_u=hsh(seed + i, 7) * 0.5, uv_shift_v=hsh(seed + i, 9) * 0.5,
                 moss_base=moss_base, u_scale=1.0, v_scale=v_scale)


def trunk_center(rings, y):
    """Interpolate trunk x,z at height y from a list of (x,y,z,r[,twist]) rings."""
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


def add_lobe(mb, cx, cy, cz, a, ring_r, rx, ry, rz, tilt, cell, seed, col_lo, col_hi,
             seg_w=6, seg_h=3, lump=0.13, extra_rot_x=0.0, uv_shift=None,
             uv_repeat_u=2.0, uv_repeat_v=2.0):
    px = cx + math.cos(a) * ring_r
    py = cy
    pz = cz + math.sin(a) * ring_r
    su = hsh(seed, 7) if uv_shift is None else uv_shift[0]
    sv = hsh(seed, 9) if uv_shift is None else uv_shift[1]
    add_blob(mb, px, py, pz, rx, ry, rz, cell, seg_w=seg_w, seg_h=seg_h, lump=lump, seed=seed,
             rot_x=extra_rot_x, rot_y=-a, rot_z=tilt, col_lo=col_lo, col_hi=col_hi,
             uv_shift_u=su, uv_shift_v=sv, uv_repeat_u=uv_repeat_u, uv_repeat_v=uv_repeat_v)


def pine_branch(mb, cx, cz, y_start, a, ring_r, y_end, r0, r1, seed, col_lo, col_hi, trunk_r_at_y):
    sx = cx + math.cos(a) * trunk_r_at_y * 0.7
    sz = cz + math.sin(a) * trunk_r_at_y * 0.7
    ex = cx + math.cos(a) * ring_r
    ez = cz + math.sin(a) * ring_r
    dx = ex - sx
    dy = y_end - y_start
    dz = ez - sz
    ln = math.sqrt(dx * dx + dy * dy + dz * dz)
    make_limb(mb, sx, y_start, sz, dx, dy, dz, ln, r0, r1, steps=1, sides=3,
              sag=(0.0, 4.0, 0.0), cell='bark', ridges=2, ridge_amp=0.12, seed=seed,
              col_lo=col_lo, col_hi=col_hi, twist_start=0.0, twist_per=0.4, cap=True,
              v_scale=2.2)


def needle_spray(mb, x, y, z, a, length, cell, col_base, col_tip, seed, hang=True, lean=0.25, bend=5.0,
                 width=6.5, segs=2, heading_off=0.0):
    add_ribbon(mb, x, y, z, a + heading_off, lean, length, width, cell, segs=segs, bend=bend,
               col_base=col_base, col_tip=col_tip, seed=seed, hang=hang,
               u_range=(0.05, 0.95), v_range=(0.0, 1.0), shift_u=hsh(seed, 3), shift_v=hsh(seed, 5))


def _tree_trunk_rings(trunk_h, bend_x, bend_z, base_r, top_r, power=1.3, bow=0.45):
    rings = [(0.0, -4.0, 0.0, base_r * 1.28, 0.0)]
    ts = [0.014, 0.06, 0.11, 0.17, 0.24, 0.32, 0.41, 0.51, 0.62, 0.74, 0.86, 0.95, 1.0]
    for t in ts:
        bend = bow * math.sin(t * math.pi) + t * t
        rings.append((bend_x * bend, t * trunk_h, bend_z * bend,
                      top_r + (base_r - top_r) * ((1.0 - t) ** power), t * 1.5))
    return rings


# =====================================================================
#  Trees
# =====================================================================
def build_pine(slim=False):
    mb = MB()
    if slim:
        trunk_h = 300.0
        bend_x = 7.0
        bend_z = -4.0
        base_r = 14.0
        top_r = 3.6
        tiers = [
            {'y': 392.0, 'ring': 40.0, 'rx': 40.0, 'ry': 34.0, 'rz': 36.0, 'count': 4, 'tilt': -0.72, 'drop': 8.0},
            {'y': 452.0, 'ring': 34.0, 'rx': 35.0, 'ry': 31.0, 'rz': 31.0, 'count': 4, 'tilt': -0.66, 'drop': 7.0},
            {'y': 510.0, 'ring': 28.0, 'rx': 30.0, 'ry': 29.0, 'rz': 27.0, 'count': 3, 'tilt': -0.60, 'drop': 6.0},
            {'y': 566.0, 'ring': 22.0, 'rx': 25.0, 'ry': 26.0, 'rz': 22.0, 'count': 3, 'tilt': -0.54, 'drop': 4.0},
            {'y': 620.0, 'ring': 15.0, 'rx': 19.0, 'ry': 26.0, 'rz': 17.0, 'count': 2, 'tilt': -0.46, 'drop': 4.0},
            {'y': 668.0, 'ring': 8.0, 'rx': 15.0, 'ry': 19.0, 'rz': 13.0, 'count': 2, 'tilt': -0.32, 'drop': 2.0},
        ]
        skirt_lobe = (33.0, 29.0, 30.0)
        cap_y = 680.0
        cap_r = (12.5, 15.0, 11.5)
        tufts_y = 690.0
        tuft_r = (7.6, 10.2, 7.6)
    else:
        trunk_h = 260.0
        bend_x = 7.2
        bend_z = -4.2
        base_r = 18.0
        top_r = 4.6
        tiers = [
            {'y': 316.0, 'ring': 46.0, 'rx': 56.0, 'ry': 40.0, 'rz': 52.0, 'count': 4, 'tilt': -0.74, 'drop': 10.0},
            {'y': 372.0, 'ring': 39.0, 'rx': 48.0, 'ry': 37.0, 'rz': 44.0, 'count': 4, 'tilt': -0.68, 'drop': 9.0},
            {'y': 428.0, 'ring': 32.0, 'rx': 40.0, 'ry': 34.0, 'rz': 36.0, 'count': 4, 'tilt': -0.62, 'drop': 8.0},
            {'y': 484.0, 'ring': 25.0, 'rx': 32.0, 'ry': 31.0, 'rz': 28.0, 'count': 4, 'tilt': -0.56, 'drop': 7.0},
            {'y': 540.0, 'ring': 17.0, 'rx': 23.0, 'ry': 29.0, 'rz': 21.0, 'count': 3, 'tilt': -0.48, 'drop': 4.0},
            {'y': 594.0, 'ring': 8.0, 'rx': 17.0, 'ry': 24.0, 'rz': 15.0, 'count': 2, 'tilt': -0.34, 'drop': 2.0},
        ]
        skirt_lobe = (43.0, 36.0, 40.0)
        cap_y = 606.0
        cap_r = (14.0, 17.0, 13.0)
        tufts_y = 620.0
        tuft_r = (9.0, 12.0, 9.0)

    trunk_rings = _tree_trunk_rings(trunk_h, bend_x, bend_z, base_r, top_r)
    bark_lo = (0.62, 0.62, 0.55)
    bark_hi = (1.0, 0.98, 0.9)
    add_tube(mb, trunk_rings, sides=8, cell='bark', ridges=5, ridge_amp=0.13, ridge_phase=0.7,
             seed=31 if not slim else 41, col_lo=(0.58, 0.60, 0.54), col_hi=(1.0, 0.98, 0.9),
             uv_shift_u=0.12, uv_shift_v=0.08, moss_base=0.12, noise=0.05,
             u_scale=1.0, v_scale=7.0)
    add_roots(mb, 5 if slim else 6, base_r, seed=37 if not slim else 47,
              cell='bark', length=34 if slim else 40, start_y=16, r_frac=0.44,
              col_lo=(0.58, 0.62, 0.55), col_hi=(0.95, 0.95, 0.88), ridges=4, ridge_amp=0.19,
              sides=4, moss_base=0.85, v_scale=1.6)

    # central stem continuing the trunk up through the crown
    tx, tz = trunk_center(trunk_rings, trunk_h)
    stem_top = tiers[-1]['y'] - 6.0
    stem_rings = [
        (tx, trunk_h - 2.0, tz, 5.2, 1.3),
        (tx + 1.8, trunk_h + (stem_top - trunk_h) * 0.3, tz - 0.8, 4.4, 1.8),
        (tx + 2.6, trunk_h + (stem_top - trunk_h) * 0.62, tz - 0.4, 3.4, 2.4),
        (tx + 1.4, stem_top, tz + 0.6, 2.2, 3.0),
    ]
    add_tube(mb, stem_rings, sides=6, cell='bark', ridges=4, ridge_amp=0.10, ridge_phase=0.4,
             seed=63, col_lo=(0.60, 0.60, 0.52), col_hi=(0.96, 0.94, 0.86),
             uv_shift_u=0.2, uv_shift_v=0.1, moss_base=0.0, noise=0.04,
             u_scale=1.0, v_scale=3.2)

    def crown_axis(y):
        if y <= trunk_h:
            return trunk_center(trunk_rings, y)
        return trunk_center(stem_rings, y)

    # exposed bark branch stubs below the crown
    for i in range(2):
        a = (2.0 + i * 2.35 + hsh(i, 3) * 0.4)
        y0 = 186.0 + i * 34.0
        cx0, cz0 = trunk_center(trunk_rings, y0)
        ln = 42.0 + hsh(i, 5) * 14.0
        dx = math.cos(a) * 0.84
        dy = 0.5
        dz = math.sin(a) * 0.84
        make_limb(mb, cx0 + math.cos(a) * 2.5, y0, cz0 + math.sin(a) * 2.5, dx, dy, dz, ln,
                  5.6, 2.0, steps=1, sides=4, sag=(0.0, 4.0, 0.0), cell='bark', ridges=3,
                  ridge_amp=0.13, seed=51 + i * 5, col_lo=bark_lo, col_hi=bark_hi,
                  twist_start=0.1, twist_per=0.5, v_scale=1.8)

    # needle + tint palettes
    if slim:
        dark_clo = (0.84, 0.92, 0.90)
        dark_chi = (1.0, 1.0, 0.98)
        light_clo = (0.92, 0.98, 0.96)
        light_chi = (1.0, 1.0, 1.0)
        dark_col_base = (0.82, 0.92, 0.88)
        dark_col_tip = (0.98, 1.0, 0.94)
        light_col_base = (0.88, 0.95, 0.91)
        light_col_tip = (1.0, 1.0, 0.96)
    else:
        dark_clo = (0.86, 0.88, 0.44)
        dark_chi = (1.0, 0.96, 0.50)
        light_clo = (0.95, 0.94, 0.62)
        light_chi = (1.0, 1.0, 0.72)
        dark_col_base = (0.8, 0.9, 0.44)
        dark_col_tip = (1.0, 0.98, 0.58)
        light_col_base = (0.85, 0.92, 0.46)
        light_col_tip = (1.0, 1.0, 0.62)

    canopy_num = 0.0
    canopy_cnt = 0
    canopy_reach = 0.0
    for ti, tier in enumerate(tiers):
        cy0 = tier['y'] - tier['drop']
        cx0, cz0 = crown_axis(cy0)
        base_ang = hsh(ti, 2) * TAU * 0.8 + (0.5 if slim else 0.3)
        bright_tier = ti >= 3
        for l in range(tier['count']):
            a = base_ang + (l / tier['count']) * TAU + (hsh(ti * 11 + l, 4) - 0.5) * 0.28
            j = hsh(ti * 17 + l, 6)
            cell = 'pine_light' if (bright_tier or (ti >= 2 and j > 0.45) or (ti >= 1 and j > 0.78) or j > 0.92) else 'pine_dark'
            if cell == 'pine_light':
                clo = light_clo
                chi = light_chi
            else:
                clo = dark_clo
                chi = dark_chi
            rx = tier['rx'] * (0.92 + 0.14 * hsh(ti * 23 + l, 8))
            ry = tier['ry'] * (0.94 + 0.12 * hsh(ti * 29 + l, 10))
            rz = tier['rz'] * (0.92 + 0.14 * hsh(ti * 31 + l, 12))
            tilt = tier['tilt'] + (j - 0.5) * 0.12
            lobe_seed = 100 + ti * 31 + l * 7
            lobe_y = cy0 + (hsh(lobe_seed, 15) - 0.5) * 8.0
            lobe_x = cx0 + math.cos(a) * tier['ring']
            lobe_z = cz0 + math.sin(a) * tier['ring']
            add_blob(mb, lobe_x, lobe_y, lobe_z, rx, ry, rz, cell, seg_w=10, seg_h=4, lump=0.09,
                     seed=lobe_seed, rot_x=(hsh(lobe_seed, 17) - 0.5) * 0.2, rot_y=-a, rot_z=tilt,
                     col_lo=clo, col_hi=chi, uv_shift_u=hsh(lobe_seed, 7), uv_shift_v=hsh(lobe_seed, 9),
                     uv_repeat_u=2.0, uv_repeat_v=2.0)
            canopy_num += lobe_y
            canopy_cnt += 1
            reach = tier['ring'] + rx * 1.12 + 12.0
            if reach > canopy_reach:
                canopy_reach = reach
            # branch tube from the central stem into the lowest tiers
            if ti < 2:
                y_base = cy0 - ry * 0.62
                bx0, bz0 = crown_axis(y_base)
                pine_branch(mb, bx0, bz0, y_base, a, tier['ring'], lobe_y - ry * 0.55,
                            4.6 - ti * 0.7, 1.8, 160 + ti * 21 + l * 3, bark_lo, bark_hi,
                            trunk_radius(trunk_rings, trunk_h) * 0.8 if ti > 0 else trunk_radius(trunk_rings, trunk_h))
            # drooping needle sprays on the outer-lower shoulders
            sh_r = tier['ring'] + rx * 0.8
            tip_x = cx0 + math.cos(a) * sh_r
            tip_y = lobe_y - ry * 0.12
            tip_z = cz0 + math.sin(a) * sh_r
            spray_len = 27.0 - ti * 1.2 + hsh(lobe_seed, 19) * 9.0
            nb = light_col_base if cell == 'pine_light' else dark_col_base
            nt = light_col_tip if cell == 'pine_light' else dark_col_tip
            needle_spray(mb, tip_x, tip_y, tip_z, a, spray_len, cell, nb, nt,
                         220 + ti * 13 + l * 5, hang=True, lean=0.16, bend=6.5, width=10.5, segs=2)
            if l % 2 == 0 or ti >= 3:
                needle_spray(mb, tip_x - math.cos(a) * 8.0, tip_y + 6.0, tip_z - math.sin(a) * 8.0,
                             a, spray_len * 0.7, cell, nb, nt, 260 + ti * 13 + l * 5,
                             hang=False, lean=0.56, bend=8.0, width=9.0, segs=2, heading_off=0.62)

    # skirt lobes hugging the lowest tier
    cx0, cz0 = crown_axis(tiers[0]['y'] - tiers[0]['drop'] - 20.0)
    for s in range(2):
        a = (1.42 if s == 0 else 4.55) + hsh(s, 5) * 0.45
        add_lobe(mb, cx0, tiers[0]['y'] - tiers[0]['drop'] - 22.0, cz0, a, tiers[0]['ring'] + 10.0,
                 skirt_lobe[0], skirt_lobe[1], skirt_lobe[2], -0.86, 'pine_dark', 171 + s,
                 dark_clo, dark_chi, seg_w=10, seg_h=4, lump=0.09)
        needle_spray(mb, cx0 + math.cos(a) * (tiers[0]['ring'] + skirt_lobe[0] * 0.75),
                     tiers[0]['y'] - tiers[0]['drop'] - 22.0 + skirt_lobe[1] * 0.3,
                     cz0 + math.sin(a) * (tiers[0]['ring'] + skirt_lobe[0] * 0.75),
                     a, 29.0, 'pine_dark', dark_col_base, dark_col_tip, 520 + s, hang=True,
                     lean=0.16, bend=6.5, width=10.2, segs=2)

    # ---- sunlit crown cap and top needle tufts ----
    cx0, cz0 = crown_axis(stem_top)
    add_blob(mb, cx0, cap_y, cz0, cap_r[0] * 1.3, cap_r[1] * 1.45, cap_r[2] * 1.3, 'pine_light',
             seg_w=8, seg_h=4, lump=0.06, seed=181, rot_z=-0.08, col_lo=light_clo, col_hi=light_chi,
             uv_shift_u=0.22, uv_shift_v=0.35, uv_repeat_u=2.0, uv_repeat_v=2.0)
    tuft_offs = [(8.5, 0.0, -3.0, -0.42), (-6.5, -3.5, 6.0, 0.34), (2.0, -5.0, -7.5, 0.2)]
    for i in range(3 if not slim else 2):
        tx2 = cx0 + tuft_offs[i][0]
        ty2 = tufts_y + tuft_offs[i][1]
        tz2 = cz0 + tuft_offs[i][2]
        add_blob(mb, tx2, ty2, tz2, tuft_r[0], tuft_r[1], tuft_r[2], 'pine_light', seg_w=7, seg_h=3,
                 lump=0.07, seed=185 + i * 4, rot_z=tuft_offs[i][3], col_lo=light_clo, col_hi=light_chi,
                 uv_shift_u=0.15 + i * 0.2, uv_shift_v=0.3, uv_repeat_u=2.0, uv_repeat_v=2.0)
        needle_spray(mb, tx2, ty2 + tuft_r[1] * 0.35, tz2, i * 2.1 + 0.4, 22.0, 'pine_light',
                      light_col_base, light_col_tip, 310 + i * 7, hang=False, lean=0.42, bend=6.5,
                      width=9.0, segs=2)
    mb.meta = {'canopy_y': canopy_num / max(1, canopy_cnt), 'canopy_r': canopy_reach,
               'height': 714.0 if slim else 648.0}
    return mb


def build_oak():
    mb = MB()
    trunk_h = 252.0
    base_r = 26.0
    bend_x, bend_z = 9.0, -5.2
    trunk_rings = _tree_trunk_rings(trunk_h, bend_x, bend_z, base_r, 8.6, power=1.2, bow=0.35)
    bark_lo = (0.60, 0.60, 0.52)
    bark_hi = (1.0, 0.97, 0.88)
    add_tube(mb, trunk_rings, sides=9, cell='bark', ridges=6, ridge_amp=0.17, ridge_phase=0.35,
             seed=71, col_lo=bark_lo, col_hi=bark_hi, uv_shift_u=0.32, uv_shift_v=0.2,
             moss_base=0.1, noise=0.05, u_scale=1.0, v_scale=6.5)
    add_roots(mb, 6, base_r, seed=77, cell='bark', length=46, start_y=20, r_frac=0.40,
              col_lo=(0.56, 0.58, 0.5), col_hi=(0.94, 0.92, 0.84), ridges=5, ridge_amp=0.18,
              sides=4, moss_base=0.9, v_scale=1.6)

    # main limbs sweeping out and up into the crown
    limb_specs = [
        (4.0, 178.0, -2.0, -0.80, 0.56, 0.26, 166.0, 15.5, 5.5, (-12.0, 16.0, 5.0)),
        (6.0, 186.0, -3.0, 0.82, 0.58, -0.24, 162.0, 15.0, 5.4, (12.0, 16.0, -5.0)),
        (5.0, 192.0, -2.0, 0.20, 0.74, -0.70, 158.0, 14.5, 5.2, (5.0, 14.0, -9.0)),
        (5.0, 190.0, -3.0, -0.24, 0.74, 0.72, 154.0, 14.0, 5.0, (-5.0, 14.0, 9.0)),
        (8.0, 204.0, -4.0, 0.10, 0.98, 0.10, 146.0, 13.0, 4.6, (2.0, 12.0, -2.0)),
    ]
    limb_data = []
    for i, L in enumerate(limb_specs):
        x0, y0, z0, dx, dy, dz, ln, r0, r1, sag = L
        ex, ey, ez = limb_point(x0, y0, z0, dx, dy, dz, ln, 1.0, sag)
        limb_data.append((x0, y0, z0, dx, dy, dz, ln, r0, r1, sag, ex, ey, ez))
        make_limb(mb, x0, y0, z0, dx, dy, dz, ln, r0, r1, steps=3, sides=6, sag=sag,
                  cell='bark', ridges=4, ridge_amp=0.16, seed=91 + i * 7, col_lo=bark_lo,
                  col_hi=bark_hi, twist_start=0.2, twist_per=0.6, moss_base=0.0, v_scale=2.8)
        t_fork = 0.62
        fx, fy, fz = limb_point(x0, y0, z0, dx, dy, dz, ln, t_fork, sag)
        fa = i * 1.57 + 0.6
        make_limb(mb, fx, fy, fz, math.cos(fa) * 0.5, 0.84, math.sin(fa) * 0.5, 74.0 + (i % 3) * 8.0,
                  6.2, 2.2, steps=2, sides=4, sag=(0.0, 5.0, 0.0), cell='bark', ridges=3,
                  ridge_amp=0.12, seed=131 + i * 5, col_lo=bark_lo, col_hi=bark_hi,
                  twist_start=0.1, twist_per=0.4, v_scale=2.0)

    # lush overlapping crown clusters on the limbs and in the gaps
    crown = [
        # x, y, z, rx, ry, rz, cell, rot_y, rot_z, rot_x, seed
        (0.0, 398.0, 0.0, 100.0, 74.0, 92.0, 'oak_leaf', 0.6, 0.10, 0.0, 1),
        (-132.0, 348.0, 30.0, 80.0, 64.0, 74.0, 'oak_leaf', 1.9, 0.08, 0.05, 2),
        (132.0, 358.0, -30.0, 78.0, 62.0, 72.0, 'oak_leaf', 0.4, 0.12, -0.04, 3),
        (26.0, 348.0, -128.0, 74.0, 58.0, 68.0, 'oak_leaf', 2.8, 0.06, 0.06, 4),
        (-32.0, 354.0, 124.0, 72.0, 56.0, 66.0, 'oak_leaf', 5.1, 0.09, -0.06, 5),
        (-68.0, 316.0, -8.0, 66.0, 52.0, 60.0, 'oak_leaf', 0.9, 0.14, 0.02, 6),
        (76.0, 316.0, 10.0, 64.0, 50.0, 58.0, 'oak_leaf', 2.2, 0.11, -0.02, 7),
        (-10.0, 334.0, 70.0, 62.0, 48.0, 58.0, 'oak_leaf', 3.6, 0.10, 0.03, 8),
        (12.0, 334.0, -72.0, 60.0, 46.0, 56.0, 'oak_leaf', 4.8, 0.08, -0.03, 9),
        (4.0, 472.0, 2.0, 72.0, 60.0, 68.0, 'oak_light', 0.3, 0.08, 0.0, 10),
        (-98.0, 454.0, 22.0, 60.0, 52.0, 56.0, 'oak_light', 1.5, 0.10, 0.05, 11),
        (98.0, 464.0, -20.0, 60.0, 52.0, 56.0, 'oak_light', 2.6, 0.09, -0.05, 12),
        (22.0, 450.0, 84.0, 56.0, 48.0, 52.0, 'oak_light', 4.2, 0.08, 0.04, 13),
        (-26.0, 446.0, -84.0, 54.0, 46.0, 50.0, 'oak_light', 5.5, 0.07, -0.04, 14),
        (0.0, 528.0, 2.0, 44.0, 38.0, 40.0, 'oak_light', 0.8, 0.06, 0.0, 15),
        (28.0, 518.0, -18.0, 31.0, 27.0, 28.0, 'oak_light', 2.9, 0.05, 0.02, 16),
        (-28.0, 514.0, 16.0, 29.0, 25.0, 26.0, 'oak_light', 5.0, 0.05, -0.02, 17),
    ]
    leaf_lo = (0.64, 0.74, 0.56)
    leaf_hi = (1.0, 1.0, 0.9)
    light_lo = (0.78, 0.86, 0.66)
    light_hi = (1.0, 1.0, 0.95)
    wy = 0.0
    wsum = 0.0
    reach = 0.0
    for i, C in enumerate(crown):
        x, y, z, rx, ry, rz, cell, rot_y, rot_z, rot_x, sd = C
        lo = leaf_lo if cell == 'oak_leaf' else light_lo
        hi = leaf_hi if cell == 'oak_leaf' else light_hi
        ox = x + (hsh(sd, 9) - 0.5) * 6.0
        oy = y + (hsh(sd, 11) - 0.5) * 6.0
        oz = z + (hsh(sd, 13) - 0.5) * 6.0
        add_blob(mb, ox, oy, oz, rx, ry, rz, cell, seg_w=10, seg_h=4, lump=0.09, seed=200 + sd * 5,
                 rot_x=rot_x, rot_y=rot_y, rot_z=rot_z, col_lo=lo, col_hi=hi,
                 uv_shift_u=hsh(sd, 15), uv_shift_v=hsh(sd, 17),
                 uv_repeat_u=2.0, uv_repeat_v=2.0)
        w = rx * ry * rz
        wy += oy * w
        wsum += w
        ext = math.hypot(ox, oz) + max(rx, rz) * 0.85 + 12.0
        if ext > reach:
            reach = ext
    # feathery leaf sprays breaking the crown silhouette
    spray_specs = [
        (-180.0, 348.0, 20.0, 2.55, 30.0), (176.0, 356.0, -22.0, 0.6, 30.0),
        (8.0, 350.0, -172.0, 4.75, 30.0), (6.0, 354.0, 166.0, 1.25, 30.0),
        (-88.0, 458.0, 66.0, 0.8, 26.0), (90.0, 462.0, -60.0, 3.85, 26.0),
        (-64.0, 524.0, -30.0, 2.9, 24.0), (68.0, 520.0, 30.0, 0.9, 24.0),
        (2.0, 560.0, 4.0, 1.75, 22.0), (-156.0, 388.0, -86.0, 4.35, 26.0),
        (-46.0, 326.0, 108.0, 1.35, 24.0), (44.0, 324.0, -108.0, 4.9, 24.0),
    ]
    for i, S in enumerate(spray_specs):
        a = S[3] + (hsh(i, 3) - 0.5) * 0.3
        add_ribbon(mb, S[0], S[1], S[2], a, 0.48, S[4], 11.0, 'oak_light',
                   segs=2, bend=7.5, col_base=(0.8, 0.88, 0.64), col_tip=(1.0, 1.0, 0.86),
                   seed=300 + i, hang=False, u_range=(0.05, 0.95), shift_u=hsh(i, 3), shift_v=hsh(i, 5))
    mb.meta = {'canopy_y': wy / max(1.0, wsum), 'canopy_r': reach, 'height': 566.0}
    return mb


def build_dead_tree(giant=False):
    mb = MB()
    if giant:
        trunk_h = 432.0
        base_r = 60.0
        trunk_rings = [
            (0.0, -6.0, 0.0, base_r * 1.24, 0.0),
            (1.6, 36.0, 2.0, base_r * 1.10, 0.18),
            (1.0, 86.0, 3.0, base_r * 0.98, 0.34),
            (-4.6, 150.0, -3.4, base_r * 0.86, 0.55),
            (3.6, 224.0, 4.2, base_r * 0.72, 0.8),
            (-2.4, 300.0, -2.6, base_r * 0.56, 1.05),
            (2.2, 368.0, 2.0, base_r * 0.39, 1.3),
            (0.6, trunk_h, 0.8, base_r * 0.20, 1.55),
        ]
    else:
        trunk_h = 286.0
        base_r = 22.5
        trunk_rings = [
            (0.0, -4.0, 0.0, base_r * 1.20, 0.0),
            (-1.2, 20.0, 1.4, base_r * 1.08, 0.18),
            (2.4, 64.0, 0.8, base_r * 0.96, 0.35),
            (5.4, 116.0, 3.2, base_r * 0.84, 0.55),
            (6.4, 170.0, 4.4, base_r * 0.70, 0.8),
            (3.6, 216.0, 1.4, base_r * 0.54, 1.05),
            (-1.4, 252.0, -2.0, base_r * 0.36, 1.3),
            (1.2, trunk_h, -0.6, base_r * 0.18, 1.55),
        ]
    bark_lo = (0.70, 0.68, 0.60)
    bark_hi = (1.0, 0.98, 0.90)
    add_tube(mb, trunk_rings, sides=7, cell='bark_pale', ridges=7, ridge_amp=0.20, ridge_phase=1.1,
             seed=151, col_lo=bark_lo, col_hi=bark_hi, uv_shift_u=0.2, uv_shift_v=0.15,
             moss_base=0.14, noise=0.05, u_scale=1.0, v_scale=6.0 if giant else 5.0)
    add_roots(mb, 5 if giant else 4, base_r, seed=157, cell='bark_pale',
              length=64.0 if giant else 38.0, start_y=22.0 if giant else 16.0, r_frac=0.38,
              col_lo=(0.66, 0.64, 0.56), col_hi=(0.98, 0.96, 0.88), ridges=4, ridge_amp=0.2,
              sides=4, moss_base=0.9, v_scale=1.7)

    # gnarled limbs reaching out in every direction
    if giant:
        limb_specs = [
            (-18.0, 300.0, 4.0, -0.88, 0.44, 0.14, 250.0, 24.0, 7.0, (16.0, 26.0, 8.0)),
            (24.0, 314.0, -8.0, 0.86, 0.50, -0.14, 238.0, 23.0, 6.8, (-16.0, 24.0, -8.0)),
            (6.0, 326.0, -4.0, 0.20, 0.60, -0.76, 224.0, 21.0, 6.0, (10.0, 25.0, -15.0)),
            (-8.0, 314.0, 6.0, -0.34, 0.55, 0.78, 216.0, 20.0, 6.0, (-10.0, 24.0, 16.0)),
            (4.0, 344.0, 0.0, -0.44, 0.88, 0.18, 206.0, 18.0, 5.0, (-10.0, 18.0, 4.0)),
            (2.0, 350.0, 2.0, 0.42, 0.90, -0.16, 196.0, 17.0, 5.0, (10.0, 16.0, -4.0)),
        ]
        fork_specs = [
            (0, 0.80, -0.60, 0.76, 0.24, 104.0, 11.0, 3.0, (-10.0, 10.0, 5.0)),
            (1, 0.80, 0.60, 0.74, -0.22, 100.0, 11.0, 3.0, (10.0, 10.0, -5.0)),
            (2, 0.80, 0.32, 0.70, -0.56, 92.0, 10.0, 2.9, (5.0, 10.0, -8.0)),
            (3, 0.78, -0.32, 0.68, 0.62, 88.0, 9.6, 2.8, (-5.0, 10.0, 8.0)),
            (4, 0.84, -0.30, 0.90, 0.10, 84.0, 10.0, 2.7, (-5.0, 9.0, 2.0)),
            (5, 0.84, 0.30, 0.92, -0.15, 78.0, 9.4, 2.6, (5.0, 9.0, -2.0)),
        ]
    else:
        limb_specs = [
            (-1.0, 214.0, 2.0, -0.86, 0.50, 0.10, 142.0, 10.5, 2.4, (8.0, 12.0, 5.0)),
            (4.0, 232.0, 4.0, 0.84, 0.60, -0.10, 138.0, 9.5, 2.3, (-8.0, 10.0, -4.0)),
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
    if giant:
        limb_wig = [(10.0, 7.0, 9.0), (-10.0, 7.0, -9.0), (8.0, 6.0, -10.0),
                    (-8.0, 6.0, 10.0), (9.0, 7.0, 5.0), (-9.0, 7.0, -5.0)]
        fork_wig = [(7.0, 5.0, 5.0), (-7.0, 5.0, -5.0), (6.0, 4.0, -5.0),
                    (-6.0, 4.0, 5.0), (6.0, 5.0, 4.0), (-6.0, 5.0, -4.0)]
    else:
        limb_wig = [(6.0, 4.0, 5.0), (-6.0, 4.0, -5.0), (5.0, 4.0, -6.0),
                    (-5.0, 4.0, 6.0), (5.0, 4.0, 3.0), (-5.0, 4.0, -3.0)]
        fork_wig = [(4.0, 3.0, 3.0), (-4.0, 3.0, -3.0), (3.0, 2.0, -3.0),
                    (-3.0, 2.0, 3.0), (3.0, 3.0, 2.0)]
    limb_data = []
    for i, L in enumerate(limb_specs):
        x0, y0, z0, dx, dy, dz, ln, r0, r1, sag = L
        wig = limb_wig[i]
        ex, ey, ez = limb_point(x0, y0, z0, dx, dy, dz, ln, 1.0, sag, wig)
        limb_data.append((x0, y0, z0, dx, dy, dz, ln, r0, r1, sag, wig, ex, ey, ez))
        make_limb(mb, x0, y0, z0, dx, dy, dz, ln, r0, r1, steps=4, sides=6 if giant else 5,
                  sag=sag, cell='bark_pale', ridges=4, ridge_amp=0.18, seed=171 + i * 7,
                  col_lo=(0.72, 0.70, 0.62) if i % 2 else (0.68, 0.66, 0.58),
                  col_hi=bark_hi, twist_start=0.2, twist_per=0.9, moss_base=0.22,
                  v_scale=2.8 if giant else 2.2, wiggle=wig)
    # secondary spires / forks sweeping up off the limbs
    fork_tips = []
    for i, FS in enumerate(fork_specs):
        from_i, t_fork, dx, dy, dz, ln, r0, r1, sag = FS
        x0, y0, z0, ldx, ldy, ldz, lln, lr0, lr1, lsag, lwig, ex, ey, ez = limb_data[from_i]
        fx, fy, fz = limb_point(x0, y0, z0, ldx, ldy, ldz, lln, t_fork, lsag, lwig)
        fwig = fork_wig[i]
        fork_tips.append((fx, fy, fz, dx, dy, dz, ln, sag, fwig))
        make_limb(mb, fx, fy, fz, dx, dy, dz, ln, r0, r1, steps=3, sides=4 if giant else 3,
                  sag=sag, cell='bark_pale', ridges=3, ridge_amp=0.16, seed=201 + i * 5,
                  col_lo=(0.72, 0.70, 0.62), col_hi=bark_hi, twist_start=0.1, twist_per=0.6,
                  moss_base=0.30, v_scale=1.9, wiggle=fwig)
    # crown spire rising from the trunk top
    tx, tz = trunk_center(trunk_rings, trunk_h)
    spire_len = 126.0 if giant else 68.0
    make_limb(mb, tx, trunk_h - 6.0, tz, 0.04, 0.96, 0.05, spire_len, 14.0 if giant else 6.8,
              4.2 if giant else 1.8, steps=2, sides=5 if giant else 4, sag=(4.0, 10.0, -2.0),
              cell='bark_pale', ridges=4, ridge_amp=0.16, seed=291, col_lo=(0.72, 0.70, 0.62),
              col_hi=bark_hi, twist_start=0.3, twist_per=0.7, moss_base=0.32, v_scale=2.0)

    moss_lo = (0.74, 0.80, 0.64)
    moss_hi = (0.96, 1.0, 0.86)

    def add_cushion(x0, y0, z0, dx, dy, dz, length, r0, r1, t, sag, wig, seed,
                    scale=1.0, thick_frac=0.85, lift_frac=0.28):
        p = limb_point(x0, y0, z0, dx, dy, dz, length, t, sag, wig)
        n = limb_normal(dx, dy, dz)
        r = cushion_rot(dx, dy, dz)
        rl = r0 + (r1 - r0) * (t ** 0.85)
        along = rl * 2.3 * scale
        across = rl * 1.9 * scale
        thick = rl * thick_frac
        lift = rl * lift_frac
        add_blob(mb, p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift,
                 along, thick, across, 'moss', seg_w=8, seg_h=3, lump=0.10, seed=seed,
                 rot_x=r[0], rot_y=r[1], rot_z=r[2], col_lo=moss_lo, col_hi=moss_hi,
                 uv_shift_u=hsh(seed, 21), uv_shift_v=hsh(seed, 23),
                 uv_repeat_u=2.0, uv_repeat_v=2.0)

    def add_trunk_patch(y, ang, seed, sr_frac=0.36, sr_h=0.62, protrude=0.86, tilt=-0.25):
        cx, cz = trunk_center(trunk_rings, y)
        tr = trunk_radius(trunk_rings, y)
        px = cx + math.cos(ang) * tr * protrude
        pz = cz + math.sin(ang) * tr * protrude
        add_blob(mb, px, y, pz, tr * sr_frac, tr * sr_h, tr * sr_frac, 'moss',
                 seg_w=8, seg_h=4, lump=0.08, seed=seed, rot_y=-ang, rot_z=tilt,
                 col_lo=moss_lo, col_hi=moss_hi, uv_repeat_u=2.0, uv_repeat_v=2.0)

    # moss sleeves hugging the limbs, trunk patches and root flare
    cush_giant = [
        (0, 0.30, 1.0), (0, 0.62, 0.92), (0, 0.84, 0.72),
        (1, 0.26, 1.0), (1, 0.58, 0.94), (1, 0.82, 0.7),
        (2, 0.32, 0.95), (2, 0.64, 0.88),
        (3, 0.30, 0.92), (3, 0.66, 0.8),
        (4, 0.42, 0.85), (4, 0.72, 0.62),
        (5, 0.4, 0.82), (5, 0.74, 0.6),
    ]
    cush_small = [
        (0, 0.34, 1.0), (0, 0.68, 0.85),
        (1, 0.32, 1.0), (1, 0.66, 0.85),
        (2, 0.4, 0.9), (2, 0.68, 0.76),
        (3, 0.42, 0.88), (3, 0.7, 0.74),
        (4, 0.44, 0.86), (4, 0.72, 0.7),
        (5, 0.42, 0.84), (5, 0.72, 0.68),
    ]
    cush = cush_giant if giant else cush_small
    for i, (li, t, sc) in enumerate(cush):
        LD = limb_data[li]
        add_cushion(LD[0], LD[1], LD[2], LD[3], LD[4], LD[5], LD[6], LD[7], LD[8],
                    t, LD[9], LD[10], 300 + i * 7, scale=sc)
    # moss collars near fork tips
    for i, FS in enumerate(fork_specs):
        from_i, t_fork, fdx, fdy, fdz, fln, fr0, fr1, fsag = FS
        add_cushion(fork_tips[i][0], fork_tips[i][1], fork_tips[i][2], fdx, fdy, fdz,
                    fln, fr0, fr1, 0.6, fsag, fork_tips[i][8], 360 + i * 7, scale=0.85)
    # trunk patches and root flare
    if giant:
        add_trunk_patch(168.0, 0.7, 401, sr_frac=0.34, sr_h=0.62, protrude=0.84)
        add_trunk_patch(74.0, 2.4, 403, sr_frac=0.42, sr_h=0.5, protrude=0.8)
        add_trunk_patch(258.0, 1.9, 405, sr_frac=0.38, sr_h=0.7, protrude=0.82)
        add_trunk_patch(24.0, 3.6, 407, sr_frac=0.5, sr_h=0.44, protrude=0.72, tilt=-0.4)
        strand_defs = [(0, 0.7, 62.0, 6.0), (1, 0.72, 58.0, 5.6), (2, 0.7, 56.0, 5.6),
                       (3, 0.68, 52.0, 5.2), (4, 0.64, 46.0, 5.0), (5, 0.66, 42.0, 4.8)]
    else:
        add_trunk_patch(142.0, 0.4, 401, sr_frac=0.44, sr_h=0.7, protrude=0.84)
        add_trunk_patch(56.0, 2.2, 403, sr_frac=0.48, sr_h=0.62, protrude=0.8)
        add_trunk_patch(24.0, 3.8, 405, sr_frac=0.6, sr_h=0.55, protrude=0.68, tilt=-0.4)
        strand_defs = [(1, 0.86, 38.0, 4.6), (2, 0.84, 36.0, 4.4), (3, 0.8, 34.0, 4.2),
                       (4, 0.74, 30.0, 4.0), (0, 0.66, 28.0, 3.8)]
    for i, SD in enumerate(strand_defs):
        LD = limb_data[SD[0]]
        sx, sy, sz = limb_point(LD[0], LD[1], LD[2], LD[3], LD[4], LD[5], LD[6], SD[1], LD[9], LD[10])
        add_ribbon(mb, sx, sy - 2.0, sz, i * 1.1 + 0.6, 0.10, SD[2], SD[3], 'moss', segs=3, bend=3.0,
                   col_base=(0.7, 0.8, 0.56), col_tip=(0.94, 1.0, 0.78), seed=460 + i, hang=True,
                   u_range=(0.0, 1.0), v_range=(0.0, 1.0), shift_u=hsh(i, 3), shift_v=hsh(i, 5))

    # canopy descriptor metadata: crown centroid and reach
    cy_num = 0.0
    cy_cnt = 0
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
        cy_num += ey * 1.3
        cy_cnt += 1
        hd = math.hypot(ex, ez)
        if hd > reach:
            reach = hd
    mb.meta = {'canopy_y': cy_num / max(1, cy_cnt), 'canopy_r': reach + 20.0,
               'height': 615.5 if giant else 399.6}
    return mb


# ---- flat end discs (broken wood ends, splinter caps) --------------------
def add_end_disc(mb, cx, cy, cz, nx, ny, nz, r, cell, tint, tint_hi=None, seed=1, lobes=8,
                 bulge=0.6, jag=0.16):
    n = np.array([nx, ny, nz], dtype=np.float64)
    ln = np.linalg.norm(n) or 1.0
    n = n / ln
    if abs(n[0]) < 0.9:
        ref = np.array([1.0, 0.0, 0.0])
    else:
        ref = np.array([0.0, 0.0, 1.0])
    u = ref - n * np.dot(ref, n)
    ul = np.linalg.norm(u) or 1.0
    u = u / ul
    v = np.cross(n, u)
    hi = tint_hi if tint_hi is not None else tint
    center = np.array([cx, cy, cz]) + n * bulge
    ci = mb.vert(center[0], center[1], center[2],
                 cell_uv(cell, 0.5, 0.5, hsh(seed, 3), hsh(seed, 5)), hi, flat=(n[0], n[1], n[2]))
    ring = []
    for i in range(lobes):
        a = i * TAU / lobes
        rr = r * (1.0 + jag * math.sin(a * 3.0 + seed * 0.7) + jag * 0.6 * math.sin(a * 5.0 + seed * 1.3))
        p = np.array([cx, cy, cz]) + u * (math.cos(a) * rr) + v * (math.sin(a) * rr)
        uu = 0.5 + 0.45 * math.cos(a) * (rr / r)
        vv = 0.5 + 0.45 * math.sin(a) * (rr / r)
        col = lerp3(tint, hi, 0.45 + 0.25 * math.sin(a + seed * 0.3))
        ring.append(mb.vert(p[0], p[1], p[2], cell_uv(cell, uu, vv, hsh(seed, 7), hsh(seed, 9)),
                            col, flat=(n[0], n[1], n[2])))
    for i in range(lobes):
        mb.tri(ci, ring[i], ring[(i + 1) % lobes])


# ---- rocks ---------------------------------------------------------------
# ---- rocks ---------------------------------------------------------------
def rock_shoulder(cx, cy, cz, rx, ry, rz, heading, phi, sink=0.84):
    """Point on a rock ellipsoid's shoulder, sunk inward along the radius so
    crystals and moss caps root into the stone rather than float."""
    return (cx + math.cos(heading) * math.cos(phi) * rx * sink,
            cy + math.sin(phi) * ry * sink,
            cz + math.sin(heading) * math.cos(phi) * rz * sink)


def add_shoulder_crystal(mb, rock, heading, phi, tilt, height, radius, tint, top_tint,
                         facets=6, seed=1, sink=0.90):
    cx, cy, cz, rx, ry, rz = rock
    bx, by, bz = rock_shoulder(cx, cy, cz, rx, ry, rz, heading, phi, sink)
    add_crystal(mb, (bx, by, bz), height, radius, rot_x=0.0, rot_y=-heading, rot_z=-tilt,
                cell='crystal', tint=tint, top_tint=top_tint, facets=facets, girdle=0.44,
                low_r=0.56, seed=seed)


def add_moss_cap(mb, rock, heading, phi, rx, ry, rz, seed, col_lo=(0.70, 0.80, 0.62),
                 col_hi=(1.0, 1.0, 0.86), sink=0.88, lump=0.10):
    """Mossy cushion draped over a rock shoulder, oriented to hug the stone."""
    cx, cy, cz, brx, bry, brz = rock
    bx, by, bz = rock_shoulder(cx, cy, cz, brx, bry, brz, heading, phi, sink)
    # surface normal of the ellipsoid at that shoulder (in world/game coords)
    d = (math.cos(phi) * math.cos(heading), math.sin(phi), math.cos(phi) * math.sin(heading))
    nx, ny, nz = d[0] / brx, d[1] / bry, d[2] / brz
    ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
    nx, ny, nz = nx / ln, ny / ln, nz / ln
    tilt = math.acos(clamp(ny, -1.0, 1.0))
    hn = math.atan2(nz, nx)
    add_blob(mb, bx, by, bz, rx, ry, rz, 'moss', seg_w=8, seg_h=3, lump=lump, seed=seed,
             rot_x=0.0, rot_y=-hn, rot_z=-tilt, col_lo=col_lo, col_hi=col_hi,
             uv_shift_u=hsh(seed, 21), uv_shift_v=hsh(seed, 23), uv_repeat_u=1.6, uv_repeat_v=1.6)


def build_boulder():
    mb = MB()
    # The hand-built GEO is scaled 1.4x so a 0.2-0.3 prop scale lands at a
    # chunky knee-to-waist height; keep the same footprint and height here.
    S = 1.4
    stone_lo = (0.62, 0.65, 0.62)
    stone_hi = (1.0, 0.97, 0.88)
    rock_specs = [
        # x, y, z, rx, ry, rz, rot_x, rot_y, rot_z, lump, seg_w, seg_h, crag, seed
        (0.0, 60.0, 0.0, 102.0, 70.0, 94.0, 0.0, 0.42, 0.10, 0.20, 10, 5, 0.12, 311),
        (-82.0, 46.0, 22.0, 64.0, 52.0, 60.0, 0.12, 0.7, 0.05, 0.22, 9, 4, 0.12, 313),
        (84.0, 42.0, -22.0, 58.0, 46.0, 54.0, 0.0, 2.1, 0.08, 0.22, 9, 4, 0.12, 317),
        (14.0, 98.0, -20.0, 48.0, 36.0, 46.0, 0.0, 0.5, 0.20, 0.20, 8, 4, 0.11, 319),
        (-20.0, 34.0, 80.0, 40.0, 30.0, 36.0, 0.06, 0.8, 0.02, 0.20, 8, 4, 0.11, 321),
        (36.0, 30.0, -82.0, 42.0, 30.0, 36.0, 0.05, 2.6, 0.04, 0.20, 8, 4, 0.11, 323),
    ]
    for i, R in enumerate(rock_specs):
        lo = lerp3(stone_lo, (0.68, 0.64, 0.56), 0.20 + 0.30 * hsh(i, 3))
        hi = lerp3(stone_hi, (1.0, 0.93, 0.8), 0.20 + 0.30 * hsh(i, 5))
        add_blob(mb, R[0] * S, R[1] * S, R[2] * S, R[3] * S, R[4] * S, R[5] * S, 'stone',
                 seg_w=R[10], seg_h=R[11], lump=R[9], seed=R[13], crag=R[12],
                 rot_x=R[6], rot_y=R[7], rot_z=R[8], col_lo=lo, col_hi=hi,
                 uv_shift_u=hsh(R[13], 21), uv_shift_v=hsh(R[13], 23),
                 uv_repeat_u=1.5, uv_repeat_v=1.5)
    moss_lo = (0.70, 0.80, 0.62)
    moss_hi = (1.0, 1.0, 0.86)
    moss_specs = [
        (-18.0, 118.0, 4.0, 64.0, 15.0, 56.0, 0.10, 0.0, 0.30, 331),
        (64.0, 104.0, 12.0, 38.0, 12.0, 34.0, 0.0, 0.5, 0.08, 333),
        (-66.0, 92.0, -30.0, 28.0, 10.0, 25.0, 0.0, 2.0, 0.06, 337),
        (24.0, 130.0, -18.0, 36.0, 11.0, 32.0, 0.04, 0.9, 0.12, 339),
    ]
    for i, M in enumerate(moss_specs):
        add_blob(mb, M[0] * S, M[1] * S, M[2] * S, M[3] * S, M[4] * S, M[5] * S, 'moss',
                 seg_w=8, seg_h=3, lump=0.10, seed=M[9], rot_x=M[6], rot_y=M[7], rot_z=M[8],
                 col_lo=lerp3(moss_lo, (0.68, 0.78, 0.6), 0.25 + 0.2 * hsh(i, 3)),
                 col_hi=moss_hi, uv_shift_u=hsh(M[9], 21), uv_shift_v=hsh(M[9], 23),
                 uv_repeat_u=1.6, uv_repeat_v=1.6)
    # grass blades sprouting from the moss caps
    tufts = [(26.0, 134.0, 4.0, 0.35, 27.0), (-10.0, 131.0, 24.0, 1.9, 25.0),
             (40.0, 122.0, -18.0, -0.9, 23.0), (-24.0, 128.0, -14.0, 2.6, 22.0)]
    for i, T in enumerate(tufts):
        for b in range(3):
            hh = hsh(i * 3 + b, 341)
            add_ribbon(mb, T[0] * S + (hh - 0.5) * 8.4, (T[1] - 2.0) * S,
                       T[2] * S + (hsh(i * 3 + b, 343) - 0.5) * 8.4,
                       T[3] + (b - 1) * 0.55, 0.34, T[4] * (0.82 + hsh(i * 3 + b, 347) * 0.3),
                       6.2, 'grass', segs=2, bend=4.0, col_base=(0.58, 0.76, 0.52),
                       col_tip=(1.0, 1.0, 0.82), seed=351 + i * 5 + b,
                       u_range=(0.05, 0.95), shift_u=hsh(i * 3 + b, 9), shift_v=hsh(i * 3 + b, 11))
    mb.meta = {'height': 198.0}
    return mb


def build_cliff_outcrop():
    mb = MB()
    stone_lo = (0.62, 0.64, 0.6)
    stone_hi = (1.0, 0.98, 0.9)
    rocks = [
        # x, y, z, rx, ry, rz, rot_y, rot_z, lump, seg_w, seg_h, crag, seed
        (0.0, 54.0, 0.0, 132.0, 76.0, 100.0, 0.0, 0.0, 0.24, 11, 5, 0.14, 361),
        (-96.0, 64.0, 26.0, 84.0, 66.0, 78.0, 0.9, 0.04, 0.26, 10, 4, 0.14, 363),
        (98.0, 58.0, -30.0, 82.0, 68.0, 76.0, 1.6, 0.06, 0.26, 10, 4, 0.14, 367),
        (0.0, 132.0, 0.0, 104.0, 84.0, 90.0, 0.4, 0.02, 0.22, 10, 5, 0.13, 369),
        (-12.0, 212.0, 2.0, 80.0, 60.0, 72.0, 1.1, 0.03, 0.20, 10, 4, 0.12, 371),
        (86.0, 168.0, -24.0, 48.0, 62.0, 46.0, 2.3, 0.08, 0.22, 9, 4, 0.11, 373),
        (86.0, 230.0, -24.0, 32.0, 24.0, 30.0, 0.0, 0.1, 0.20, 8, 3, 0.11, 375),
        (-64.0, 40.0, 64.0, 56.0, 38.0, 48.0, 0.5, 0.03, 0.22, 9, 4, 0.12, 377),
        (52.0, 46.0, -70.0, 58.0, 36.0, 44.0, 1.9, 0.05, 0.22, 9, 4, 0.12, 379),
    ]
    for i, R in enumerate(rocks):
        lo = lerp3(stone_lo, (0.70, 0.66, 0.56), 0.25 + 0.3 * hsh(i, 3))
        hi = lerp3(stone_hi, (1.0, 0.94, 0.8), 0.15 + 0.25 * hsh(i, 5))
        add_blob(mb, R[0], R[1], R[2], R[3], R[4], R[5], 'stone',
                 seg_w=R[9], seg_h=R[10], lump=R[8], seed=R[12], crag=R[11],
                 rot_y=R[6], rot_z=R[7], col_lo=lo, col_hi=hi,
                 uv_shift_u=hsh(R[12], 21), uv_shift_v=hsh(R[12], 23),
                 uv_repeat_u=1.4, uv_repeat_v=1.4)
    # loose chips at the base
    chips = [(128.0, 16.0, 34.0, 24.0, 15.0, 21.0, 1.0, 401),
             (-130.0, 14.0, -30.0, 20.0, 13.0, 18.0, 1.2, 403),
             (36.0, 12.0, 82.0, 18.0, 11.0, 16.0, 1.4, 405),
             (-84.0, 10.0, -78.0, 16.0, 10.0, 14.0, 2.2, 407)]
    for i, C in enumerate(chips):
        add_blob(mb, C[0], C[1], C[2], C[3], C[4], C[5], 'stone', seg_w=8, seg_h=3, lump=0.22,
                 crag=0.12, seed=C[7], rot_y=C[6],
                 col_lo=lerp3(stone_lo, (0.72, 0.68, 0.58), 0.4), col_hi=stone_hi,
                 uv_shift_u=hsh(C[7], 21), uv_shift_v=hsh(C[7], 23), uv_repeat_u=1.4, uv_repeat_v=1.4)
    moss_lo = (0.70, 0.80, 0.62)
    moss_hi = (1.0, 1.0, 0.86)
    # summit and cap-rock moss caps (horizontal cushions sitting on the tops)
    top_caps = [
        (-12.0, 267.0, 2.0, 60.0, 13.0, 52.0, 381),
        (86.0, 249.0, -24.0, 26.0, 8.0, 24.0, 383),
    ]
    for i, M in enumerate(top_caps):
        add_blob(mb, M[0], M[1], M[2], M[3], M[4], M[5], 'moss', seg_w=8, seg_h=3, lump=0.10,
                 seed=M[6], col_lo=lerp3(moss_lo, (0.68, 0.78, 0.6), 0.25 + 0.25 * hsh(i, 3)),
                 col_hi=moss_hi, uv_shift_u=hsh(M[6], 21), uv_shift_v=hsh(M[6], 23),
                 uv_repeat_u=1.6, uv_repeat_v=1.6)
    # mossy cushions draped over the exposed shoulders of the rock masses
    shoulder_moss = [
        # rock index, heading, elevation phi, rx, ry, rz, seed
        (1, 2.60, 0.72, 34.0, 10.0, 30.0, 385),
        (2, 1.00, 0.60, 30.0, 10.0, 27.0, 387),
        (0, 1.40, 0.50, 36.0, 11.0, 30.0, 389),
        (3, 0.80, 0.42, 32.0, 10.0, 28.0, 391),
        (5, 2.50, 0.30, 26.0, 9.0, 22.0, 393),
    ]
    for i, S in enumerate(shoulder_moss):
        R = rocks[S[0]]
        add_moss_cap(mb, (R[0], R[1], R[2], R[3], R[4], R[5]), S[1], S[2], S[3], S[4], S[5],
                     S[6], col_lo=lerp3(moss_lo, (0.68, 0.78, 0.6), 0.25 + 0.25 * hsh(i, 3)),
                     col_hi=moss_hi, sink=0.97)

    amber = ((1.0, 0.66, 0.18), (1.0, 0.9, 0.55))
    gold = ((1.0, 0.82, 0.26), (1.0, 0.97, 0.68))
    pale = ((1.0, 0.88, 0.42), (1.0, 1.0, 0.8))
    sky = ((0.45, 0.74, 1.0), (0.88, 0.96, 1.0))
    # (rock index, heading, elevation phi, tilt, height, radius, tint pair, facets, seed)
    crystals = [
        (0, 0.35, 0.50, 0.55, 88.0, 20.0, amber, 6, 811),
        (0, 2.55, 0.45, 0.52, 76.0, 18.0, gold, 6, 813),
        (1, 3.85, 0.44, 0.58, 74.0, 17.0, amber, 6, 815),
        (2, 0.85, 0.46, 0.55, 76.0, 17.5, sky, 6, 817),
        (3, 0.55, 0.60, 0.62, 60.0, 15.0, pale, 6, 819),
        (3, 3.90, 0.50, 0.56, 58.0, 14.5, gold, 6, 821),
        (4, 0.25, 0.70, 0.48, 56.0, 13.5, sky, 5, 823),
        (4, 3.10, 0.65, 0.44, 48.0, 12.0, pale, 5, 825),
        (5, 0.50, 0.38, 0.62, 56.0, 13.5, amber, 6, 827),
        (5, 2.90, 0.32, 0.60, 44.0, 11.0, gold, 5, 829),
        (6, 1.20, 0.50, 0.50, 34.0, 9.0, sky, 5, 831),
        (6, 0.30, 0.35, 0.66, 30.0, 8.5, amber, 5, 833),
        (0, 1.30, 0.14, 0.78, 36.0, 8.5, sky, 5, 835),
        (2, 2.50, 0.16, 0.80, 32.0, 8.0, gold, 5, 837),
    ]
    for C in crystals:
        ri, heading, phi, tilt, h, rad, tint_pair, facets, seed = C
        R = rocks[ri]
        add_shoulder_crystal(mb, (R[0], R[1], R[2], R[3], R[4], R[5]),
                             heading, phi, tilt, h, rad, tint_pair[0], tint_pair[1],
                             facets=facets, seed=seed, sink=0.90)
    mb.meta = {'height': 298.0}
    return mb


def build_shore_rock():
    mb = MB()
    stone_lo = (0.50, 0.52, 0.48)
    stone_hi = (0.94, 0.92, 0.82)
    rocks = [
        (0.0, 22.0, 0.0, 40.0, 26.0, 34.0, 0.4, 0.0, 0.22, 10, 4, 0.11, 711),
        (-30.0, 16.0, 18.0, 24.0, 17.0, 23.0, 1.3, 0.04, 0.22, 9, 3, 0.11, 713),
        (24.0, 28.0, -14.0, 21.0, 15.0, 20.0, 2.1, 0.06, 0.20, 9, 3, 0.10, 715),
        (6.0, 8.0, 30.0, 17.0, 10.0, 16.0, 0.9, 0.0, 0.20, 8, 3, 0.10, 717),
    ]
    for i, R in enumerate(rocks):
        add_blob(mb, R[0], R[1], R[2], R[3], R[4], R[5], 'shore_stone',
                 seg_w=R[9], seg_h=R[10], lump=R[8], seed=R[12], crag=R[11],
                 rot_y=R[6], rot_z=R[7],
                 col_lo=lerp3(stone_lo, (0.56, 0.58, 0.52), 0.3 + 0.3 * hsh(i, 3)),
                 col_hi=lerp3(stone_hi, (0.90, 0.88, 0.76), 0.3), uv_shift_u=hsh(R[11], 21),
                 uv_shift_v=hsh(R[11], 23), uv_repeat_u=1.6, uv_repeat_v=1.6)
    # wet shell-sand skirt around the waterline
    add_blob(mb, 0.0, 3.5, 0.0, 47.0, 5.0, 41.0, 'shore_stone', seg_w=10, seg_h=3, lump=0.09,
             seed=719, col_lo=(0.80, 0.72, 0.56), col_hi=(1.0, 0.94, 0.76),
             uv_shift_u=0.3, uv_shift_v=0.4, uv_repeat_u=1.8, uv_repeat_v=1.8)
    moss_lo = (0.64, 0.78, 0.56)
    moss_hi = (1.0, 1.0, 0.82)
    mosses = [
        (0.0, 42.0, 1.0, 22.0, 7.5, 18.0, 721),
        (-28.0, 29.0, 17.0, 13.0, 5.5, 11.0, 723),
    ]
    for i, M in enumerate(mosses):
        add_blob(mb, M[0], M[1], M[2], M[3], M[4], M[5], 'moss', seg_w=9, seg_h=3, lump=0.08,
                 seed=M[6], col_lo=moss_lo, col_hi=moss_hi, uv_shift_u=0.2 + i * 0.3,
                 uv_shift_v=0.3, uv_repeat_u=1.6, uv_repeat_v=1.6)
    mb.meta = {'height': 46.0}
    return mb


def build_pebble():
    mb = MB()
    stone_lo = (0.66, 0.68, 0.66)
    stone_hi = (0.96, 0.94, 0.86)
    pebs = [
        (0.0, 8.0, 0.0, 13.0, 8.6, 12.0, 0.0, 0.0, 0.22, 7, 3, 0.10, 701),
        (13.0, 6.0, 6.0, 8.6, 6.0, 8.4, 0.0, 1.4, 0.22, 6, 3, 0.10, 703),
        (-9.0, 5.0, -7.0, 7.2, 5.2, 7.0, 0.0, 2.2, 0.20, 6, 3, 0.10, 705),
        (4.0, 3.6, -11.0, 4.6, 3.4, 4.4, 0.0, 0.8, 0.18, 5, 2, 0.08, 707),
    ]
    for i, P in enumerate(pebs):
        add_blob(mb, P[0], P[1], P[2], P[3], P[4], P[5], 'pebble',
                 seg_w=P[9], seg_h=P[10], lump=P[8], seed=P[12], crag=P[11], rot_y=P[7],
                 col_lo=lerp3(stone_lo, (0.76, 0.72, 0.62), 0.3 + 0.25 * hsh(i, 3)),
                 col_hi=lerp3(stone_hi, (1.0, 0.94, 0.84), 0.3), uv_shift_u=hsh(P[12], 21),
                 uv_shift_v=hsh(P[12], 23), uv_repeat_u=1.4, uv_repeat_v=1.4)
    mb.meta = {'height': 17.0}
    return mb


def build_fallen_log():
    mb = MB()
    bark_lo = (0.66, 0.64, 0.56)
    bark_hi = (1.0, 0.98, 0.9)
    rings = [
        (-66.0, 14.5, 2.0, 13.0, 0.2),
        (-44.0, 16.5, 1.0, 16.0, 0.5),
        (-16.0, 16.0, -0.5, 17.0, 0.8),
        (14.0, 15.8, 0.5, 16.8, 1.1),
        (42.0, 15.0, 0.0, 15.2, 1.4),
        (64.0, 13.6, -0.6, 12.4, 1.7),
    ]
    add_tube(mb, rings, sides=8, cell='bark', ridges=6, ridge_amp=0.17, ridge_phase=0.8,
             seed=731, col_lo=bark_lo, col_hi=bark_hi, uv_shift_u=0.18, uv_shift_v=0.22,
             cap_top=True, cap_bottom=True, moss_base=0.0, noise=0.05)
    # pale splintered wood at both broken ends, slightly proud of the bark caps
    add_end_disc(mb, 65.0, 13.6, -0.6, 1.0, 0.08, 0.02, 12.6, 'wood',
                 (0.82, 0.74, 0.56), (1.0, 0.95, 0.8), seed=733, lobes=8, bulge=1.2, jag=0.22)
    add_end_disc(mb, -67.4, 14.5, 2.0, -1.0, 0.06, 0.0, 12.8, 'wood',
                 (0.78, 0.70, 0.52), (0.99, 0.93, 0.76), seed=735, lobes=7, bulge=1.0, jag=0.24)
    # snapped branch stub rising off the log with a pale splinter tip
    stub = [
        (8.0, 26.0, 0.5, 5.8, 0.0),
        (12.5, 36.0, 2.2, 4.2, 0.3),
        (15.5, 46.5, 4.6, 2.3, 0.6),
    ]
    add_tube(mb, stub, sides=5, cell='bark', ridges=4, ridge_amp=0.16, ridge_phase=1.4,
             seed=737, col_lo=(0.64, 0.62, 0.54), col_hi=(0.98, 0.96, 0.86),
             cap_top=True, cap_bottom=False, noise=0.04)
    add_end_disc(mb, 15.7, 46.6, 4.7, 0.38, 0.85, 0.36, 2.4, 'wood',
                 (0.84, 0.76, 0.58), (1.0, 0.96, 0.82), seed=739, lobes=5, bulge=0.5, jag=0.2)
    # moss cushions draped along the top
    moss_lo = (0.58, 0.74, 0.54)
    moss_hi = (1.0, 1.0, 0.84)
    mosses = [
        (-27.0, 29.5, 1.0, 25.0, 7.5, 18.0, 0.3, 741),
        (19.0, 29.5, -1.0, 21.0, 7.0, 15.0, 0.8, 743),
        (-53.0, 24.5, 4.5, 13.0, 6.0, 12.0, 0.1, 745),
    ]
    for i, M in enumerate(mosses):
        add_blob(mb, M[0], M[1], M[2], M[3], M[4], M[5], 'moss', seg_w=8, seg_h=4, lump=0.09,
                 seed=M[7], rot_y=M[6], col_lo=lerp3(moss_lo, (0.62, 0.76, 0.56), 0.25 + 0.25 * hsh(i, 3)),
                 col_hi=moss_hi, uv_shift_u=hsh(M[7], 21), uv_shift_v=hsh(M[7], 23),
                 uv_repeat_u=1.6, uv_repeat_v=1.6)
    # grass blades sprouting from the moss
    for i in range(5):
        gx = -42.0 + i * 20.0 + (hsh(i, 751) - 0.5) * 8.0
        add_ribbon(mb, gx, 33.0, 0.0 + (hsh(i, 753) - 0.5) * 10.0, hsh(i, 757) * TAU,
                   0.4, 20.0 + hsh(i, 759) * 8.0, 4.4, 'grass', segs=3, bend=4.5,
                   col_base=(0.46, 0.66, 0.42), col_tip=(0.86, 1.0, 0.68), seed=761 + i,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 11), shift_v=hsh(i, 13))
    # rooty knot and broken wood chips beside the log
    add_blob(mb, -55.0, 5.0, 13.0, 15.0, 8.5, 12.5, 'bark', seg_w=5, seg_h=2, lump=0.24, seed=771,
             rot_y=0.6, col_lo=(0.64, 0.6, 0.5), col_hi=(1.0, 0.96, 0.86),
             uv_shift_u=0.3, uv_shift_v=0.4)
    add_blob(mb, 74.0, 4.0, 7.0, 8.0, 4.2, 6.0, 'wood', seg_w=4, seg_h=2, lump=0.2, seed=773,
             rot_y=1.1, col_lo=(0.82, 0.74, 0.56), col_hi=(1.0, 0.95, 0.82),
             uv_shift_u=0.2, uv_shift_v=0.3)
    mb.meta = {'height': 49.0, 'length': 136.0}
    return mb


# ---- foliage, flowers, grass ---------------------------------------------
def build_bush():
    mb = MB()
    leaf_lo = (0.52, 0.68, 0.52)
    leaf_hi = (1.0, 1.0, 0.92)
    light_lo = (0.68, 0.84, 0.66)
    light_hi = (1.0, 1.0, 0.96)
    lobes = [
        (0.0, 27.0, 0.0, 33.0, 24.0, 31.0, 'oak_leaf', 0.0, 0.2, 0.0, 511),
        (-26.0, 25.0, 12.0, 25.0, 21.0, 23.0, 'oak_leaf', 0.10, 1.2, 0.0, 513),
        (27.0, 24.0, -12.0, 24.0, 20.0, 22.0, 'oak_leaf', 0.0, 2.4, 0.05, 517),
        (3.0, 43.0, 5.0, 22.0, 18.0, 20.0, 'oak_light', 0.05, 0.8, 0.08, 519),
        (-14.0, 41.0, -12.0, 18.0, 15.0, 17.0, 'oak_light', 0.0, 0.4, 0.04, 521),
        (16.0, 37.0, 14.0, 18.0, 15.0, 16.0, 'oak_light', 0.08, 1.8, 0.0, 523),
        (0.0, 50.0, -2.0, 16.0, 13.0, 15.0, 'oak_light', 0.03, 1.1, 0.06, 525),
    ]
    for i, L in enumerate(lobes):
        lo = leaf_lo if L[6] == 'oak_leaf' else lerp3(leaf_lo, light_lo, 0.8)
        hi = leaf_hi if L[6] == 'oak_leaf' else light_hi
        add_blob(mb, L[0], L[1], L[2], L[3], L[4], L[5], L[6], seg_w=12, seg_h=4, lump=0.065,
                 seed=L[10], rot_x=L[7], rot_y=L[8], rot_z=L[9], col_lo=lo, col_hi=hi,
                 uv_shift_u=hsh(L[10], 21), uv_shift_v=hsh(L[10], 23),
                 uv_repeat_u=2.0, uv_repeat_v=2.0)
    # woody twigs poking out from the leafy mass
    bark_lo = (0.62, 0.6, 0.5)
    bark_hi = (0.96, 0.92, 0.8)
    twigs = [
        (-10.0, 36.0, 6.0, 0.55, 0.75, 0.42, 30.0, 3.2, 1.1, 531),
        (8.0, 44.0, -4.0, 0.4, 0.85, -0.3, 26.0, 3.0, 1.0, 533),
        (18.0, 30.0, 14.0, 0.8, 0.5, 0.4, 24.0, 2.8, 1.0, 535),
    ]
    for i, T in enumerate(twigs):
        make_limb(mb, T[0], T[1], T[2], T[3], T[4], T[5], T[6], T[7], T[8], steps=1, sides=3,
                  sag=(0.0, 2.0, 0.0), cell='bark', ridges=3, ridge_amp=0.1, seed=T[9],
                  col_lo=bark_lo, col_hi=bark_hi, cap=False)
    # feathery leaf sprays arching out past the lobe silhouette
    for i in range(5):
        a = i * TAU / 5 + 0.55
        cell = 'oak_light' if i % 2 == 0 else 'oak_leaf'
        add_ribbon(mb, math.cos(a) * 21.0, 25.0, math.sin(a) * 21.0, a, 0.84,
                   27.0 + (i % 3) * 3.0, 7.8, cell, segs=3, bend=9.0,
                   col_base=(0.44, 0.62, 0.42) if cell == 'oak_light' else (0.38, 0.56, 0.36),
                   col_tip=(0.88, 1.0, 0.72) if cell == 'oak_light' else (0.8, 0.96, 0.68),
                   seed=541 + i, hang=False,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 3), shift_v=hsh(i, 5))
    mb.meta = {'height': 63.0}
    return mb


def build_flowering_bush():
    mb = MB()
    leaf_lo = (0.52, 0.68, 0.52)
    leaf_hi = (1.0, 1.0, 0.92)
    light_lo = (0.68, 0.84, 0.66)
    light_hi = (1.0, 1.0, 0.96)
    lobes = [
        (0.0, 26.0, 0.0, 30.0, 23.0, 30.0, 'oak_leaf', 0.0, 0.2, 0.0, 551),
        (-24.0, 26.0, 11.0, 22.0, 19.0, 22.0, 'oak_leaf', 0.1, 1.1, 0.0, 553),
        (25.0, 25.0, -11.0, 22.0, 19.0, 21.0, 'oak_leaf', 0.0, 2.3, 0.05, 557),
        (2.0, 44.0, 4.0, 19.0, 15.0, 18.0, 'oak_light', 0.05, 0.7, 0.0, 559),
        (-12.0, 42.0, -10.0, 17.0, 14.0, 16.0, 'oak_light', 0.0, 0.4, 0.0, 561),
        (21.0, 38.0, 17.0, 15.0, 12.0, 15.0, 'oak_light', 0.06, 1.6, 0.0, 561),
    ]
    for i, L in enumerate(lobes):
        lo = leaf_lo if L[6] == 'oak_leaf' else lerp3(leaf_lo, light_lo, 0.85)
        hi = leaf_hi if L[6] == 'oak_leaf' else light_hi
        add_blob(mb, L[0], L[1], L[2], L[3], L[4], L[5], L[6], seg_w=12, seg_h=4, lump=0.065,
                 seed=L[10], rot_x=L[7], rot_y=L[8], rot_z=L[9], col_lo=lo, col_hi=hi,
                 uv_shift_u=hsh(L[10], 21), uv_shift_v=hsh(L[10], 23),
                 uv_repeat_u=2.0, uv_repeat_v=2.0)
    bark_lo = (0.62, 0.6, 0.5)
    bark_hi = (0.96, 0.92, 0.8)
    twigs = [
        (-12.0, 34.0, 8.0, 0.6, 0.7, 0.35, 28.0, 3.0, 1.0, 563),
        (10.0, 44.0, -4.0, 0.35, 0.85, -0.35, 25.0, 2.8, 1.0, 565),
        (20.0, 28.0, 14.0, 0.85, 0.45, 0.3, 22.0, 2.6, 0.9, 567),
    ]
    for i, T in enumerate(twigs):
        make_limb(mb, T[0], T[1], T[2], T[3], T[4], T[5], T[6], T[7], T[8], steps=1, sides=3,
                  sag=(0.0, 2.0, 0.0), cell='bark', ridges=3, ridge_amp=0.1, seed=T[9],
                  col_lo=bark_lo, col_hi=bark_hi, cap=False)
    # rounded blossoms clustered over the foliage: pink, butter, cream, lavender and rose
    blossoms = [
        (-25.0, 44.0, 16.0, 6.2, (1.0, 0.52, 0.76)),
        (18.0, 52.0, 10.0, 5.8, (1.0, 0.82, 0.42)),
        (0.0, 56.0, -8.0, 5.4, (1.0, 0.92, 0.70)),
        (-10.0, 38.0, -24.0, 5.2, (1.0, 0.46, 0.60)),
        (34.0, 40.0, 16.0, 5.0, (0.84, 0.68, 1.0)),
        (12.0, 38.0, 32.0, 4.9, (1.0, 0.52, 0.76)),
        (-34.0, 30.0, -6.0, 4.8, (1.0, 0.82, 0.42)),
        (30.0, 28.0, -24.0, 4.4, (1.0, 0.46, 0.60)),
        (-4.0, 60.0, 2.0, 4.2, (1.0, 0.92, 0.70)),
        (22.0, 48.0, -18.0, 4.0, (0.84, 0.68, 1.0)),
        (-28.0, 36.0, 22.0, 3.8, (1.0, 0.52, 0.76)),
        (6.0, 32.0, 24.0, 3.6, (1.0, 0.82, 0.42)),
        (-8.0, 44.0, 10.0, 3.4, (1.0, 0.92, 0.70)),
        (28.0, 36.0, -8.0, 3.2, (0.84, 0.68, 1.0)),
    ]
    for i, B in enumerate(blossoms):
        hr = hsh(i, 571)
        t = B[4]
        lo = (t[0] * 0.84, t[1] * 0.84, t[2] * 0.84)
        hi = (min(1.0, t[0] * 1.04), min(1.0, t[1] * 1.04), min(1.0, t[2] * 1.04))
        add_blob(mb, B[0], B[1], B[2], B[3], B[3] * 0.72, B[3], 'petal', seg_w=8, seg_h=3,
                 rot_x=(hr - 0.5) * 0.4, rot_y=hr * 3.1, rot_z=(hr - 0.5) * 0.24, lump=0.05,
                 seed=573 + i, col_lo=lo, col_hi=hi, uv_shift_u=hsh(i, 9), uv_shift_v=hsh(i, 11),
                 uv_repeat_u=1.6, uv_repeat_v=1.6)
        # warm golden bloom centre nestled on the dome
        add_blob(mb, B[0], B[1] + B[3] * 0.62, B[2], B[3] * 0.42, B[3] * 0.20, B[3] * 0.42,
                 'mushroom', seg_w=5, seg_h=2, lump=0.04, seed=581 + i,
                 col_lo=(0.86, 0.62, 0.28), col_hi=(1.0, 0.92, 0.60),
                 uv_shift_u=0.3, uv_shift_v=0.4, uv_repeat_u=1.2, uv_repeat_v=1.2)
    for i in range(4):
        a = i * TAU / 4 + 0.9
        add_ribbon(mb, math.cos(a) * 21.0, 26.0, math.sin(a) * 21.0, a, 0.84,
                   25.0 + (i % 2) * 4.0, 7.4, 'oak_light', segs=3, bend=8.5,
                   col_base=(0.44, 0.62, 0.42), col_tip=(0.88, 1.0, 0.72),
                   seed=591 + i, hang=False,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 3), shift_v=hsh(i, 5))
    mb.meta = {'height': 63.0}
    return mb


def build_fern():
    mb = MB()
    moss_lo = (0.56, 0.72, 0.52)
    moss_hi = (1.0, 1.0, 0.84)
    leaf_lo = (0.5, 0.68, 0.48)
    leaf_hi = (1.0, 1.0, 0.84)
    light_lo = (0.64, 0.8, 0.58)
    light_hi = (1.0, 1.0, 0.92)
    # rounded mossy crown mound hiding the frond roots
    add_blob(mb, 0.0, 4.0, 0.0, 13.0, 6.4, 13.0, 'moss', seg_w=10, seg_h=4, lump=0.09, seed=481,
             col_lo=moss_lo, col_hi=moss_hi, uv_shift_u=0.2, uv_shift_v=0.3,
             uv_repeat_u=1.6, uv_repeat_v=1.6)
    # arching fronds: a slender stem ribbon carrying paired pinnae along its length
    frond_count = 6
    leaf_t = [0.24, 0.50, 0.74]
    y0 = 7.0
    for i in range(frond_count):
        h = i * TAU / frond_count + 0.35 + (hsh(i, 487) - 0.5) * 0.2
        lean = 0.84 + hsh(i, 489) * 0.06
        height = 27.0 * (0.94 + hsh(i, 491) * 0.14)
        bend = 10.0
        dx = math.cos(h)
        dz = math.sin(h)
        add_ribbon(mb, 0.0, y0, 0.0, h, lean, height, 2.8, 'grass', segs=3, bend=bend,
                   col_base=(0.44, 0.64, 0.40), col_tip=(0.80, 0.96, 0.66), seed=493 + i,
                   hang=False, u_range=(0.05, 0.95), shift_u=hsh(i, 5), shift_v=hsh(i, 7),
                   width_mid=0.85, width_grow=0.2)
        # paired pinnae extending to either side of the arching stem
        for k, t0 in enumerate(leaf_t):
            for side in (-1, 1):
                t = min(0.95, t0 + (0.03 if side > 0 else 0.0))
                drift = height * lean * t * t + bend * math.sin(math.pi * t) * t
                yy = y0 + height * t * (1.0 - 0.06 * t)
                h2 = h + side * math.pi / 2
                sc = 1.0 - 0.20 * t
                rx = 6.6 * sc
                ry = 1.8 * sc
                rz = 4.2 * sc
                px = dx * drift + math.cos(h2) * rx * 0.72
                pz = dz * drift + math.sin(h2) * rx * 0.72
                cell = 'oak_light' if ((i + k + (1 if side > 0 else 0)) % 2) else 'oak_leaf'
                lo = light_lo if cell == 'oak_light' else leaf_lo
                hi = light_hi if cell == 'oak_light' else leaf_hi
                droop = 0.10 + 0.08 * hsh(i * 7 + k, 503)
                sd = 501 + i * 8 + k * 2 + (1 if side > 0 else 0)
                add_blob(mb, px, yy + 0.5, pz, rx, ry, rz, cell, seg_w=5, seg_h=3, lump=0.07,
                         seed=sd, rot_y=-h2, rot_z=-droop,
                         col_lo=lo, col_hi=hi, uv_shift_u=hsh(sd, 21),
                         uv_shift_v=hsh(sd, 23), uv_repeat_u=2.0, uv_repeat_v=1.6)
        # tip pinna aligned with the frond tangent
        drift = height * lean
        yy = y0 + height * 0.94
        ddrift = 2.0 * height * lean
        dydt = height * 0.88
        tilt = math.atan2(dydt, max(0.05, ddrift))
        add_blob(mb, dx * drift + dx * 2.4, yy + 0.6 + 1.2, dz * drift + dz * 2.4, 4.6, 1.5, 3.4,
                 'oak_light', seg_w=5, seg_h=3, lump=0.07, seed=601 + i, rot_y=-h, rot_z=tilt,
                 col_lo=light_lo, col_hi=light_hi, uv_shift_u=hsh(601 + i, 21),
                 uv_shift_v=hsh(601 + i, 23), uv_repeat_u=2.0, uv_repeat_v=1.4)
    # young upright shoots in the centre
    for i in range(3):
        a = i * TAU / 3 + 0.4
        add_ribbon(mb, 0.0, 7.0, 0.0, a, 0.28, 16.0 + i * 3.0, 3.2, 'oak_light', segs=2,
                   bend=4.0, col_base=(0.46, 0.66, 0.42), col_tip=(0.88, 1.0, 0.72), seed=611 + i,
                   hang=False, u_range=(0.05, 0.95), shift_u=hsh(i, 9), shift_v=hsh(i, 11))
    mb.meta = {'height': 39.0}
    return mb


def build_mushroom():
    mb = MB()
    # mossy cushion hiding the stem roots
    add_blob(mb, 0.0, 3.0, 0.0, 14.0, 4.8, 14.0, 'moss', seg_w=10, seg_h=4, lump=0.09, seed=651,
             col_lo=(0.56, 0.72, 0.5), col_hi=(1.0, 1.0, 0.82), uv_shift_u=0.2, uv_shift_v=0.4,
             uv_repeat_u=1.6, uv_repeat_v=1.6)
    shrooms = [
        # x, z, stem h, cap rx, cap ry, cap tint, seed
        (-9.0, 2.0, 20.0, 11.5, 9.5, (1.0, 0.78, 0.52), 621),
        (6.0, -5.0, 27.0, 12.5, 10.5, (1.0, 0.64, 0.4), 623),
        (1.0, 8.0, 15.0, 9.5, 7.5, (1.0, 0.88, 0.64), 625),
    ]
    for i, S in enumerate(shrooms):
        x, z, h, rx, ry, tint, seed = S
        bendx = 0.8 + 0.2 * hsh(seed, 3)
        bendz = 0.5 + 0.2 * hsh(seed, 5)
        rings = [
            (x, 0.0, z, 4.4, 0.0),
            (x + bendx * 0.45, h * 0.5, z + bendz * 0.45, 3.4, 0.2),
            (x + bendx, h, z + bendz, 2.7, 0.4),
        ]
        add_tube(mb, rings, sides=6, cell='mushroom', ridges=2, ridge_amp=0.04, ridge_phase=0.4,
                 seed=seed, col_lo=(0.86, 0.76, 0.60), col_hi=(1.0, 0.94, 0.78),
                 cap_top=True, cap_bottom=False, noise=0.03, v_scale=1.4)
        cx = x + bendx
        cz = z + bendz
        cap_y = h + ry * 0.30
        cap_lo = tint
        cap_hi = (min(1.0, tint[0] * 1.04), min(1.0, tint[1] * 1.04), min(1.0, tint[2] * 1.04))
        add_blob(mb, cx, cap_y, cz, rx, ry * 0.78, rx, 'mushroom', seg_w=10, seg_h=4, lump=0.08,
                 seed=seed + 10, rot_y=i * 1.3, col_lo=cap_lo, col_hi=cap_hi,
                 uv_shift_u=hsh(seed, 11), uv_shift_v=hsh(seed, 13),
                 uv_repeat_u=1.6, uv_repeat_v=1.6)
        # pale spots dotted around the dome
        for k in range(3):
            a = k * 2.2 + i + 0.4
            sx = cx + math.cos(a) * rx * 0.5
            sz = cz + math.sin(a) * rx * 0.5
            sy = cap_y + ry * 0.68
            add_blob(mb, sx, sy, sz, rx * 0.24, rx * 0.12, rx * 0.24, 'petal', seg_w=4, seg_h=2,
                     lump=0.08, seed=641 + i * 3 + k, col_lo=(0.96, 0.94, 0.86),
                     col_hi=(1.0, 1.0, 0.97), uv_shift_u=0.2 + k * 0.2, uv_shift_v=0.3)
    mb.meta = {'height': 40.0}
    return mb


def build_reed():
    mb = MB()
    # root cushion
    add_blob(mb, 0.0, 2.0, 0.0, 12.0, 4.2, 12.0, 'moss', seg_w=10, seg_h=4, lump=0.09, seed=691,
             col_lo=(0.56, 0.72, 0.5), col_hi=(1.0, 1.0, 0.82), uv_shift_u=0.2, uv_shift_v=0.4,
             uv_repeat_u=1.6, uv_repeat_v=1.6)
    stalks = [
        (-8.0, 0.0, 0.10, 0.04, 82.0), (4.0, 3.0, -0.09, 0.07, 96.0),
        (11.0, -3.0, 0.15, -0.05, 76.0), (-2.0, -8.0, -0.07, 0.12, 88.0),
        (7.0, 9.0, 0.05, -0.10, 72.0), (0.0, 2.0, 0.0, 0.0, 100.0),
    ]
    for i, S in enumerate(stalks):
        x, z, sx, sz, ln = S
        tipx = x + ln * sx
        tipz = z + ln * sz
        rings = [
            (x, 0.0, z, 2.6, 0.0),
            (x + (tipx - x) * 0.48, ln * 0.5, z + (tipz - z) * 0.48, 2.0, 0.2),
            (tipx, ln, tipz, 1.25, 0.5),
        ]
        add_tube(mb, rings, sides=5, cell='reed', ridges=2, ridge_amp=0.05, ridge_phase=0.2,
                 seed=661 + i, col_lo=(0.44, 0.64, 0.38), col_hi=(0.84, 0.94, 0.64),
                 cap_top=True, cap_bottom=False, noise=0.03, v_scale=2.4)
        # slender brown cattail head near the tip
        hx = x + (tipx - x) * 0.88
        hz = z + (tipz - z) * 0.88
        hy = ln * 0.87
        add_blob(mb, hx, hy, hz, 3.2, 10.8, 3.2, 'mushroom', seg_w=8, seg_h=4, lump=0.06,
                 seed=671 + i, rot_z=-sx * 0.6, rot_x=sz * 0.6,
                 col_lo=(0.62, 0.44, 0.24), col_hi=(0.94, 0.80, 0.54),
                 uv_shift_u=hsh(i, 3), uv_shift_v=hsh(i, 5),
                 uv_repeat_u=1.2, uv_repeat_v=2.2)
    # broad swamp leaves arching out from the roots
    leaves = [
        (0.2, 0.48, 48.0, 10.6), (2.8, 0.5, 44.0, 10.0),
        (4.4, 0.48, 40.0, 9.4), (1.4, 0.54, 36.0, 8.8),
        (3.6, 0.5, 38.0, 9.2),
    ]
    for i, L in enumerate(leaves):
        add_ribbon(mb, 0.0, 6.0, 0.0, L[0], L[1], L[2], L[3], 'grass', segs=5, bend=10.0,
                   col_base=(0.42, 0.64, 0.40), col_tip=(0.86, 1.0, 0.68), seed=681 + i, hang=False,
                   u_range=(0.08, 0.92), shift_u=hsh(i, 3), shift_v=hsh(i, 5))
    mb.meta = {'height': 101.0}
    return mb


def build_grass_tuft():
    mb = MB()
    blades = 10
    for i in range(blades):
        a = i * TAU / blades + (hsh(i, 421) - 0.5) * 0.45
        r = 1.6 + hsh(i, 423) * 3.4
        hr = hsh(i, 425)
        hgt = 22.0 + hsh(i, 427) * 9.0
        col_base = (0.56, 0.74, 0.52) if i % 2 == 0 else (0.62, 0.78, 0.56)
        col_tip = (1.0, 1.0, 0.8) if i % 2 == 0 else (1.0, 1.0, 0.86)
        add_ribbon(mb, math.cos(a) * r, 0.4, math.sin(a) * r, a + (hr - 0.5) * 0.24,
                   0.24 + hr * 0.12, hgt, 5.0, 'grass', segs=2, bend=3.8,
                   col_base=col_base, col_tip=col_tip, seed=431 + i, hang=False,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 11), shift_v=hsh(i, 13))
    add_blob(mb, 0.0, 2.2, 0.0, 8.4, 3.4, 8.4, 'moss', seg_w=8, seg_h=3, lump=0.09, seed=441,
             col_lo=(0.54, 0.72, 0.5), col_hi=(1.0, 1.0, 0.8), uv_shift_u=0.2, uv_shift_v=0.3,
             uv_repeat_u=1.6, uv_repeat_v=1.6)
    mb.meta = {'height': 31.0}
    return mb


def build_grass_clump():
    mb = MB()
    blades = 15
    for i in range(blades):
        a = i * TAU / blades + (hsh(i, 451) - 0.5) * 0.4
        r = 2.4 + hsh(i, 453) * 5.4
        hr = hsh(i, 455)
        hgt = 32.0 + hsh(i, 457) * 12.0
        col_base = (0.54, 0.73, 0.5) if i % 2 == 0 else (0.6, 0.78, 0.54)
        col_tip = (1.0, 1.0, 0.78) if i % 2 == 0 else (1.0, 1.0, 0.86)
        add_ribbon(mb, math.cos(a) * r, 0.4, math.sin(a) * r, a + (hr - 0.5) * 0.22,
                   0.24 + hr * 0.14, hgt, 6.2, 'grass', segs=2, bend=4.6,
                   col_base=col_base, col_tip=col_tip, seed=461 + i, hang=False,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 11), shift_v=hsh(i, 13))
    add_blob(mb, 0.0, 3.0, 0.0, 11.2, 4.2, 11.2, 'moss', seg_w=10, seg_h=4, lump=0.09, seed=471,
             col_lo=(0.54, 0.72, 0.5), col_hi=(1.0, 1.0, 0.8), uv_shift_u=0.2, uv_shift_v=0.3,
             uv_repeat_u=1.6, uv_repeat_v=1.6)
    mb.meta = {'height': 46.0}
    return mb


def add_flower_head(mb, x, z, h, petal, core=(1.0, 0.86, 0.45), seed=1, petals=5):
    heading = seed * 1.7 + 0.4
    dx = math.cos(heading)
    dz = math.sin(heading)
    # slender curved stem tube rising from the leaf cushion to the bloom
    drift = h * 0.14
    headX = x + dx * drift
    headZ = z + dz * drift
    headY = 0.4 + h * 0.94
    rings = [
        (x, 0.4, z, 1.9, 0.0),
        (x + dx * drift * 0.18, 0.4 + h * 0.40, z + dz * drift * 0.18, 1.55, 0.15),
        (x + dx * drift * 0.60, 0.4 + h * 0.72, z + dz * drift * 0.60, 1.22, 0.30),
        (headX, headY - 0.8, headZ, 1.0, 0.45),
    ]
    add_tube(mb, rings, sides=4, cell='grass', ridges=1, ridge_amp=0.05, ridge_phase=0.3,
             seed=seed, col_lo=(0.40, 0.60, 0.36), col_hi=(0.84, 0.96, 0.64),
             cap_top=False, cap_bottom=False, noise=0.03, v_scale=1.8)
    lo = (petal[0] * 0.82, petal[1] * 0.82, petal[2] * 0.82)
    hi = (min(1.0, petal[0] * 1.06), min(1.0, petal[1] * 1.06), min(1.0, petal[2] * 1.06))
    for p in range(petals):
        a = p * TAU / petals + seed * 0.6
        pr = 4.0 + 1.3 * hsh(seed + p, 5)
        tilt = 0.34 + 0.25 * (hsh(seed + p, 7) - 0.5)
        px = headX + math.cos(a) * 2.3
        pz = headZ + math.sin(a) * 2.3
        add_blob(mb, px, headY + 0.8, pz, pr, pr * 0.44, pr * 0.86, 'petal', seg_w=8, seg_h=3,
                 lump=0.06, seed=900 + seed + p, rot_y=-a, rot_z=tilt,
                 col_lo=lo, col_hi=hi, uv_shift_u=hsh(seed + p, 11), uv_shift_v=hsh(seed + p, 13),
                 uv_repeat_u=1.6, uv_repeat_v=1.6)
    core_hi = (min(1.0, core[0] * 1.05), min(1.0, core[1] * 1.05), min(1.0, core[2] * 1.05))
    add_blob(mb, headX, headY + 1.5, headZ, 2.3, 1.7, 2.3, 'mushroom', seg_w=5, seg_h=3,
             lump=0.06, seed=930 + seed, col_lo=core, col_hi=core_hi,
             uv_shift_u=0.4, uv_shift_v=0.5, uv_repeat_u=1.2, uv_repeat_v=1.2)


def build_flower_sprig():
    mb = MB()
    cream = (1.0, 0.90, 0.68)
    butter = (1.0, 0.80, 0.38)
    pink = (1.0, 0.50, 0.74)
    add_flower_head(mb, -4.0, -2.0, 25.0, cream, seed=1)
    add_flower_head(mb, 6.0, 4.0, 30.0, butter, seed=2)
    add_flower_head(mb, -9.0, 7.0, 20.0, pink, seed=3)
    # a small leaf cushion and a few grass blades around the stems
    add_blob(mb, -1.0, 4.0, 1.0, 10.0, 5.2, 9.6, 'oak_leaf', seg_w=9, seg_h=3, lump=0.07,
             seed=611, col_lo=(0.50, 0.68, 0.46), col_hi=(0.96, 1.0, 0.84),
             uv_shift_u=0.3, uv_shift_v=0.4, uv_repeat_u=2.0, uv_repeat_v=2.0)
    blades = [(-1.0, 1.0, 0.4, 0.52, 21.0, 4.0, 601),
              (2.0, -1.0, 2.2, 0.46, 17.0, 3.8, 603),
              (8.0, 6.0, 1.2, 0.50, 19.0, 3.8, 605)]
    for i, B in enumerate(blades):
        add_ribbon(mb, B[0], 0.4, B[1], B[2], B[3], B[4], B[5], 'grass', segs=3, bend=5.0,
                   col_base=(0.48, 0.68, 0.44), col_tip=(0.86, 1.0, 0.68), seed=B[6], hang=False,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 11), shift_v=hsh(i, 13))
    mb.meta = {'height': 39.0}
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
    add_blob(mb, -2.0, 9.0, 0.0, 10.0, 6.0, 10.0, 'oak_leaf', seg_w=9, seg_h=3, lump=0.07,
             seed=611, col_lo=(0.50, 0.68, 0.46), col_hi=(0.96, 1.0, 0.84),
             uv_shift_u=0.3, uv_shift_v=0.4, uv_repeat_u=2.0, uv_repeat_v=2.0)
    blades = [(2.0, 4.0, 1.0, 0.55, 24.0, 4.4, 613),
              (-8.0, 6.0, 2.6, 0.52, 21.0, 4.2, 615),
              (8.0, -8.0, -0.4, 0.48, 19.0, 4.0, 617)]
    for i, B in enumerate(blades):
        add_ribbon(mb, B[0], 0.4, B[1], B[2], B[3], B[4], B[5], 'grass', segs=3, bend=5.5,
                   col_base=(0.48, 0.68, 0.44), col_tip=(0.86, 1.0, 0.68), seed=B[6], hang=False,
                   u_range=(0.05, 0.95), shift_u=hsh(i, 11), shift_v=hsh(i, 13))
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


def make_material(bpy, atlas_path):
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
    mat.use_backface_culling = False
    return mat


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='nature/nature_atlas.png'):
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
    for img in gltf.get('images', []):
        img['uri'] = atlas_uri
        img.pop('bufferView', None)
        img.pop('mimeType', None)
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
        scene.eevee.taa_render_samples = 16
    except Exception:
        pass
    world = bpy.data.worlds.new('RS_PreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.72, 0.86, 0.98, 1.0)
        bg.inputs['Strength'].default_value = 1.15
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
    gb.inputs['Base Color'].default_value = (0.24, 0.38, 0.13, 1.0)
    gb.inputs['Roughness'].default_value = 0.95
    gmesh.materials.append(gmat)
    ground = bpy.data.objects.new('RS_PreviewGround', gmesh)
    scene.collection.objects.link(ground)

    # lights: warm key sun (with shadow) + cool fill sun (no shadow)
    key_data = bpy.data.lights.new('RS_PreviewKey', 'SUN')
    key_data.energy = 4.0
    key_data.angle = 0.06
    key_data.use_shadow = True
    key = bpy.data.objects.new('RS_PreviewKey', key_data)
    scene.collection.objects.link(key)
    key.rotation_euler = Vector((-0.42, -0.68, 0.72)).normalized().to_track_quat('Z', 'Y').to_euler()
    fill_data = bpy.data.lights.new('RS_PreviewFill', 'SUN')
    fill_data.energy = 1.2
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
    atlas_path = write_atlas()
    if opts['atlas_only']:
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    mat = make_material(bpy, atlas_path)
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

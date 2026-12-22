#!/usr/bin/env python3
"""
Raidscape home-grown landmark models — AAA detail pass (10f5).

Builds 10 handcrafted landmark models in headless Blender 5.2.2 LTS:
  windmill, standing_stones, toll_gate, graveyard_headstone, iron_fence,
  waterfall_ledge, signpost_dir, scarecrow, milestone, roadside_shrine

Shared 1024x1024 4x4 hand-painted PBR atlas + tangent-space normal map:
  assets/models/landmarks/landmark_atlas.png
  assets/models/landmarks/landmark_normal.png
  assets/models/landmarks/<name>.glb
  assets/models/landmarks/manifest.json
"""
import math
import os
import sys
import struct
import json
import tempfile

import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'landmarks')

if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import rs_mountain_models as mm

TAU = math.tau
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'stone', 'stone_dark', 'granite', 'slate',
    'wood', 'wood_dark', 'shingle', 'thatch',
    'iron', 'canvas', 'cloth', 'moss',
    'water', 'foam', 'ember', 'gold',
]
CELL_IDX = {name: i for i, name in enumerate(CELL_NAMES)}


def cell_uv(cell, u, v, shift_u=0.0, shift_v=0.0):
    idx = CELL_IDX[cell] if isinstance(cell, str) else cell
    col = idx % 4
    row = idx // 4
    uu = ((u + shift_u) % 1.0) * (TILE_SIZE / ATLAS_SIZE)
    vv = ((v + shift_v) % 1.0) * (TILE_SIZE / ATLAS_SIZE)
    return (col * CELL_SIZE + CELL_PAD) / ATLAS_SIZE + uu, (row * CELL_SIZE + CELL_PAD) / ATLAS_SIZE + vv


def _cell_stone_masonry(seed, dark=False):
    n = TILE_SIZE
    y_i, x_i = np.mgrid[0:n, 0:n]
    rows = 8
    row_h = n / rows
    r_idx = (y_i // row_h).astype(np.int32)
    off = (r_idx % 2) * (n // 8)
    col_w = n / 4
    gx = ((x_i + off) % col_w) / col_w
    gy = (y_i % row_h) / row_h
    mortar = ((gx < 0.055) | (gx > 0.945) | (gy < 0.085) | (gy > 0.915)).astype(np.float32)
    fbm = mm.pfbm(seed, n, n, 6, 6, octaves=3)
    fine = mm.noise_grid(seed + 19, n, n, 18, 18)
    block_var = (((r_idx * 37 + ((x_i + off) // col_w).astype(np.int32) * 17) % 11) / 11.0 - 0.5) * 0.16
    shade = mm._clamp01(0.46 + 0.34 * fbm + 0.12 * fine + block_var - 0.32 * mortar)
    if dark:
        stops = [(0.0, (0.20, 0.21, 0.23)), (0.5, (0.34, 0.35, 0.37)), (1.0, (0.48, 0.49, 0.51))]
    else:
        stops = [(0.0, (0.34, 0.32, 0.29)), (0.5, (0.54, 0.51, 0.46)), (1.0, (0.72, 0.69, 0.62))]
    col = mm._ramp(shade, stops)
    h = mm._clamp01(0.68 + 0.22 * fbm + 0.08 * fine - 0.52 * mortar)
    return col, h


def _cell_shingle(seed):
    n = TILE_SIZE
    y_i, x_i = np.mgrid[0:n, 0:n]
    rows = 10
    row_h = n / rows
    r_idx = (y_i // row_h).astype(np.int32)
    off = (r_idx % 2) * (n // 12)
    col_w = n / 6
    gx = ((x_i + off) % col_w) / col_w
    gy = (y_i % row_h) / row_h
    seam = ((gx < 0.06) | (gy < 0.10)).astype(np.float32)
    fbm = mm.pfbm(seed, n, n, 6, 6, octaves=3)
    shade = mm._clamp01(0.32 + 0.36 * gy + 0.22 * fbm - 0.26 * seam)
    stops = [(0.0, (0.18, 0.20, 0.24)), (0.5, (0.30, 0.33, 0.39)), (1.0, (0.45, 0.49, 0.54))]
    col = mm._ramp(shade, stops)
    h = mm._clamp01(0.35 + 0.45 * gy + 0.12 * fbm - 0.40 * seam)
    return col, h


def _cell_thatch(seed):
    n = TILE_SIZE
    st = mm.noise_grid(seed, n, n, 24, 4)
    st2 = mm.noise_grid(seed + 7, n, n, 40, 8)
    fbm = mm.pfbm(seed + 13, n, n, 4, 4, octaves=3)
    shade = mm._clamp01(0.35 + 0.35 * st + 0.18 * st2 + 0.18 * fbm)
    stops = [(0.0, (0.45, 0.34, 0.16)), (0.5, (0.72, 0.57, 0.28)), (1.0, (0.89, 0.76, 0.44))]
    return mm._ramp(shade, stops), mm._clamp01(0.4 + 0.45 * st + 0.15 * st2)


def _cell_canvas(seed):
    n = TILE_SIZE
    y_i, x_i = np.mgrid[0:n, 0:n]
    weave = 0.5 + 0.25 * np.sin(x_i * 0.65) + 0.25 * np.sin(y_i * 0.65)
    fbm = mm.pfbm(seed, n, n, 4, 4, octaves=3)
    shade = mm._clamp01(0.68 + 0.18 * fbm + 0.10 * weave)
    stops = [(0.0, (0.64, 0.58, 0.46)), (0.5, (0.82, 0.77, 0.65)), (1.0, (0.94, 0.90, 0.80))]
    return mm._ramp(shade, stops), mm._clamp01(0.45 + 0.25 * weave + 0.15 * fbm)


def _cell_water(seed):
    n = TILE_SIZE
    st = mm.noise_grid(seed, n, n, 6, 18)
    fbm = mm.pfbm(seed + 5, n, n, 4, 10, octaves=3)
    shade = mm._clamp01(0.28 + 0.42 * st + 0.30 * fbm)
    stops = [(0.0, (0.14, 0.42, 0.58)), (0.55, (0.28, 0.64, 0.78)), (1.0, (0.72, 0.90, 0.96))]
    return mm._ramp(shade, stops), mm._clamp01(0.35 + 0.45 * st + 0.20 * fbm)


def _cell_foam(seed):
    n = TILE_SIZE
    fbm = mm.pfbm(seed, n, n, 8, 8, octaves=3)
    fine = mm.noise_grid(seed + 11, n, n, 22, 22)
    shade = mm._clamp01(0.55 + 0.28 * fbm + 0.17 * fine)
    stops = [(0.0, (0.60, 0.80, 0.88)), (0.5, (0.84, 0.93, 0.97)), (1.0, (0.98, 0.99, 1.00))]
    return mm._ramp(shade, stops), mm._clamp01(0.5 + 0.35 * fbm + 0.15 * fine)


def _cell_ember(seed):
    n = TILE_SIZE
    fbm = mm.pfbm(seed, n, n, 5, 5, octaves=3)
    shade = mm._clamp01(0.45 + 0.55 * fbm)
    stops = [(0.0, (0.80, 0.38, 0.08)), (0.5, (0.98, 0.72, 0.20)), (1.0, (1.00, 0.94, 0.62))]
    return mm._ramp(shade, stops), mm._clamp01(0.5 + 0.3 * fbm)


def build_atlas():
    atlas = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float32)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float32)
    wood_col, wood_h = mm._cell_wood(501)
    wood_dark_col = np.clip(wood_col * 0.62, 0.0, 1.0)
    builders = {
        'stone': lambda: _cell_stone_masonry(101, dark=False),
        'stone_dark': lambda: _cell_stone_masonry(102, dark=True),
        'granite': lambda: mm._cell_rock_pale(103),
        'slate': lambda: mm._cell_rock_dark(104),
        'wood': lambda: (wood_col, wood_h),
        'wood_dark': lambda: (wood_dark_col, wood_h),
        'shingle': lambda: _cell_shingle(107),
        'thatch': lambda: _cell_thatch(108),
        'iron': lambda: mm._cell_iron(109),
        'canvas': lambda: _cell_canvas(110),
        'cloth': lambda: mm._cell_cloth(111),
        'moss': lambda: mm._cell_moss(112),
        'water': lambda: _cell_water(113),
        'foam': lambda: _cell_foam(114),
        'ember': lambda: _cell_ember(115),
        'gold': lambda: mm._cell_gold(116),
    }
    for idx, name in enumerate(CELL_NAMES):
        col, h = builders[name]()
        nrm = mm._height_to_normal(h, strength=14.0)
        pad_col = np.pad(col, ((CELL_PAD, CELL_PAD), (CELL_PAD, CELL_PAD), (0, 0)), mode='wrap')
        pad_nrm = np.pad(nrm, ((CELL_PAD, CELL_PAD), (CELL_PAD, CELL_PAD), (0, 0)), mode='wrap')
        r, c = idx // 4, idx % 4
        y0, x0 = r * CELL_SIZE, c * CELL_SIZE
        atlas[y0:y0 + CELL_SIZE, x0:x0 + CELL_SIZE] = pad_col
        normal[y0:y0 + CELL_SIZE, x0:x0 + CELL_SIZE] = pad_nrm
    return atlas, normal


def write_atlas():
    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas, normal = build_atlas()
    ap = os.path.join(ASSET_DIR, 'landmark_atlas.png')
    np_path = os.path.join(ASSET_DIR, 'landmark_normal.png')
    mm.write_png(ap, atlas)
    mm.write_png(np_path, normal)
    return ap, np_path


# =====================================================================
#  Geometry helpers (smooth bevelled boxes, cylinders, cones, arches)
# =====================================================================

class LMB(mm.MB):
    def v(self, x, y, z, u, v, col):
        return self.vert(x, y, z, (u, v), col)
    def quad(self, a, b, c, d):
        self.tri(a, b, c)
        self.tri(a, c, d)

def _rot_pt(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    if rx:
        c, s = math.cos(rx), math.sin(rx)
        y, z = y * c - z * s, y * s + z * c
    if ry:
        c, s = math.cos(ry), math.sin(ry)
        x, z = x * c + z * s, -x * s + z * c
    if rz:
        c, s = math.cos(rz), math.sin(rz)
        x, y = x * c - y * s, x * s + y * c
    return x, y, z


def add_box(mb, cx, cy, cz, sx, sy, sz, cell, rx=0.0, ry=0.0, rz=0.0,
            col=(0.95, 0.95, 0.95), col_top=None, uv_scale=1.0):
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    c_bot = col
    c_top = col_top if col_top else col
    faces = [
        # +Z, -Z, +X, -X, +Y, -Y
        [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)],
        [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)],
        [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)],
        [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)],
        [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)],
        [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)],
    ]
    uvs = [(0.05, 0.05), (0.95 * uv_scale, 0.05), (0.95 * uv_scale, 0.95 * uv_scale), (0.05, 0.95 * uv_scale)]
    for fi, quad in enumerate(faces):
        idxs = []
        for qi, (lx, ly, lz) in enumerate(quad):
            px, py, pz = _rot_pt(lx, ly, lz, rx, ry, rz)
            u, v = cell_uv(cell, uvs[qi][0], uvs[qi][1])
            vc = c_top if ly > 0 else c_bot
            idxs.append(mb.v(cx + px, cy + py, cz + pz, u, v, vc))
        mb.quad(idxs[0], idxs[1], idxs[2], idxs[3])


def add_cyl(mb, cx, y0, cz, r0, r1, h, segs, cell, col_bot=(0.88, 0.88, 0.88),
            col_top=(0.98, 0.98, 0.98), cap_top=True, cap_bot=False, lump=0.0, seed=1,
            rx=0.0, ry=0.0, rz=0.0, rings=4):
    ring_ids = []
    for ri in range(rings + 1):
        t = ri / rings
        r = r0 + (r1 - r0) * t
        ly = h * t
        vc = mm.lerp3(col_bot, col_top, t)
        row = []
        for si in range(segs + 1):
            a = (si / segs) * TAU
            wob = 1.0 + lump * math.sin(a * 3.0 + seed + t * 5.0) * math.cos(a * 2.0 - seed)
            lx = math.cos(a) * r * wob
            lz = math.sin(a) * r * wob
            px, py, pz = _rot_pt(lx, ly, lz, rx, ry, rz)
            u, v = cell_uv(cell, (si / segs) * 0.98, t * 0.95)
            row.append(mb.v(cx + px, y0 + py, cz + pz, u, v, vc))
        ring_ids.append(row)
    for ri in range(rings):
        for si in range(segs):
            mb.quad(ring_ids[ri][si], ring_ids[ri][si + 1],
                    ring_ids[ri + 1][si + 1], ring_ids[ri + 1][si])
    if cap_top and r1 > 0.01:
        px, py, pz = _rot_pt(0, h, 0, rx, ry, rz)
        u, v = cell_uv(cell, 0.5, 0.5)
        tc = mb.v(cx + px, y0 + py, cz + pz, u, v, col_top)
        top_row = ring_ids[-1]
        for si in range(segs):
            mb.tri(top_row[si], top_row[si + 1], tc)
    if cap_bot and r0 > 0.01:
        px, py, pz = _rot_pt(0, 0, 0, rx, ry, rz)
        u, v = cell_uv(cell, 0.5, 0.5)
        bc = mb.v(cx + px, y0 + py, cz + pz, u, v, col_bot)
        bot_row = ring_ids[0]
        for si in range(segs):
            mb.tri(bot_row[si + 1], bot_row[si], bc)


def add_rock_blob(mb, cx, cy, cz, rx, ry, rz, cell, seed=1, seg_w=12, seg_h=7,
                  lump=0.14, col_lo=(0.76, 0.74, 0.70), col_hi=(0.98, 0.96, 0.92)):
    rings = []
    for ih in range(seg_h + 1):
        v = ih / seg_h
        phi = (v - 0.5) * math.pi
        cp, sp = math.cos(phi), math.sin(phi)
        vc = mm.lerp3(col_lo, col_hi, v)
        row = []
        for iw in range(seg_w + 1):
            u = iw / seg_w
            th = u * TAU
            d = 1.0 + lump * (
                0.55 * math.sin(th * 3.0 + seed * 1.7 + phi * 2.0)
                + 0.45 * math.cos(th * 5.0 - seed * 2.3 + phi * 3.0)
            )
            px = cx + rx * cp * math.cos(th) * d
            py = cy + ry * sp * d
            pz = cz + rz * cp * math.sin(th) * d
            cu, cv = cell_uv(cell, u * 0.96, v * 0.96)
            row.append(mb.v(px, py, pz, cu, cv, vc))
        rings.append(row)
    for ih in range(seg_h):
        for iw in range(seg_w):
            mb.quad(rings[ih][iw], rings[ih][iw + 1], rings[ih + 1][iw + 1], rings[ih + 1][iw])


def add_tuft(mb, x, y, z, count=7, seed=1, h_lo=12, h_hi=24, w=4.5, cell='moss'):
    for i in range(count):
        a = (i / count) * TAU + mm.hsh(seed, i * 3) * 0.8
        r = 2.0 + mm.hsh(seed, i * 3 + 1) * 7.0
        h = h_lo + mm.hsh(seed, i * 3 + 2) * (h_hi - h_lo)
        bx, bz = x + math.cos(a) * r, z + math.sin(a) * r
        px, pz = -math.sin(a) * w * 0.5, math.cos(a) * w * 0.5
        lean = 0.28 + mm.hsh(seed + 7, i) * 0.35
        tx, ty, tz = bx + math.cos(a) * h * lean, y + h, bz + math.sin(a) * h * lean
        u0, v0 = cell_uv(cell, 0.2, 0.1)
        u1, v1 = cell_uv(cell, 0.8, 0.1)
        u2, v2 = cell_uv(cell, 0.5, 0.9)
        i0 = mb.v(bx - px, y - 1, bz - pz, u0, v0, (0.58, 0.72, 0.42))
        i1 = mb.v(bx + px, y - 1, bz + pz, u1, v1, (0.58, 0.72, 0.42))
        i2 = mb.v(tx, ty, tz, u2, v2, (0.85, 0.96, 0.64))
        mb.tri(i0, i1, i2)


# =====================================================================
#  1. WINDMILL — classic OSRS Lumbridge-style stone windmill
# =====================================================================
def build_windmill():
    mb = LMB()
    # Ground skirt plinth
    add_cyl(mb, 0, -18, 0, 96, 90, 34, 20, 'stone_dark', (0.70, 0.68, 0.64), (0.88, 0.86, 0.82), rings=2)
    # Main tapered stone tower
    add_cyl(mb, 0, 14, 0, 84, 58, 250, 20, 'stone', (0.82, 0.79, 0.74), (0.98, 0.96, 0.92), lump=0.015, seed=3, rings=6)
    # 6 stone base buttresses
    for i in range(6):
        a = (i / 6.0) * TAU + 0.25
        bx, bz = math.cos(a) * 82, math.sin(a) * 82
        add_box(mb, bx, 38, bz, 22, 86, 26, 'stone_dark', ry=-a, col=(0.74, 0.72, 0.68), col_top=(0.90, 0.88, 0.84))
    # Stone doorway arch & oak door on +Z
    add_box(mb, 0, 40, 80, 44, 78, 22, 'stone_dark', col=(0.78, 0.75, 0.70))
    add_box(mb, 0, 36, 86, 30, 66, 12, 'wood_dark', col=(0.80, 0.72, 0.62))
    add_box(mb, 0, 6, 94, 48, 12, 24, 'granite', col=(0.86, 0.84, 0.80))
    # 3 recessed windows around tower
    for wa, wy in [(0.9, 120), (2.4, 155), (4.5, 190)]:
        r = 84 - (wy / 250.0) * 26
        wx, wz = math.cos(wa) * r, math.sin(wa) * r
        add_box(mb, wx, wy, wz, 22, 28, 14, 'wood_dark', ry=-wa, col=(0.72, 0.65, 0.58))
        add_box(mb, wx * 1.03, wy, wz * 1.03, 14, 20, 12, 'ember', ry=-wa, col=(0.92, 0.82, 0.62))
    # Corbelled timber upper gallery
    add_cyl(mb, 0, 256, 0, 60, 74, 16, 20, 'wood_dark', (0.76, 0.70, 0.62), (0.88, 0.82, 0.74), rings=2)
    add_cyl(mb, 0, 272, 0, 72, 68, 14, 20, 'wood', (0.84, 0.78, 0.70), (0.94, 0.90, 0.82), rings=1)
    # Gallery railing posts
    for i in range(12):
        a = (i / 12.0) * TAU
        add_box(mb, math.cos(a) * 69, 294, math.sin(a) * 69, 5, 28, 5, 'wood_dark')
    # Upper timber drum under conical cap
    add_cyl(mb, 0, 274, 0, 56, 54, 42, 18, 'wood', (0.84, 0.78, 0.70), (0.95, 0.90, 0.84), rings=2)
    # Conical shingled roof cap
    add_cyl(mb, 0, 310, 0, 74, 4, 130, 20, 'shingle', (0.76, 0.78, 0.82), (0.96, 0.96, 0.98), rings=5)
    # Iron roof finial
    add_cyl(mb, 0, 436, 0, 4, 1.5, 36, 8, 'iron', (0.78, 0.80, 0.84), (0.95, 0.96, 0.98), rings=2)
    # Windshaft hub & 4 lattice canvas sails facing +Z
    hub_y, hub_z = 294.0, 68.0
    add_cyl(mb, 0, hub_y, hub_z - 18, 12, 14, 34, 12, 'wood_dark', rx=math.pi * 0.5, rings=2)
    add_box(mb, 0, hub_y, hub_z + 10, 18, 18, 16, 'iron', col=(0.82, 0.84, 0.88))
    for si in range(4):
        ang = si * (math.pi * 0.5) + 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        # Main timber spar
        for seg in range(5):
            dist = 24 + seg * 32
            sx, sy = ca * dist, hub_y + sa * dist
            add_box(mb, sx, sy, hub_z + 12, 34, 7, 7, 'wood_dark', rz=ang)
        # Lattice canvas sail panel offset beside spar
        nx, ny = -sa, ca
        for panel in range(4):
            dist = 48 + panel * 34
            px = ca * dist + nx * 18
            py = hub_y + sa * dist + ny * 18
            add_box(mb, px, py, hub_z + 15, 30, 30, 2.5, 'canvas', rz=ang, col=(0.94, 0.90, 0.80))
            # Crossbar rib
            add_box(mb, px, py, hub_z + 13, 4, 34, 4, 'wood', rz=ang)
    # Leaning stone millstone beside door
    add_cyl(mb, 64, 18, 66, 22, 22, 9, 14, 'granite', rx=1.25, ry=0.4, rings=1)
    # Moss cushions & tufts around base
    add_rock_blob(mb, -76, 6, 52, 20, 10, 16, 'moss', seed=11)
    add_tuft(mb, -64, 0, 68, count=6, seed=12)
    add_tuft(mb, 72, 0, -52, count=6, seed=13)
    return mb, {'footprint_r': 98}


# =====================================================================
#  2. STANDING STONES — ancient mossy rune monolith circle
# =====================================================================
def build_standing_stones():
    mb = LMB()
    # Central mossy altar stone
    add_rock_blob(mb, 0, 12, 0, 36, 16, 26, 'stone_dark', seed=21, lump=0.09)
    add_box(mb, 0, 24, 0, 56, 10, 38, 'granite', ry=0.2, col=(0.86, 0.84, 0.80))
    add_rock_blob(mb, -14, 28, 8, 12, 5, 10, 'moss', seed=22)
    # 5 towering carved monoliths around the circle
    specs = [
        (0.0, 96, 195, 28, 18, 0.06),
        (1.22, 104, 168, 25, 17, -0.08),
        (2.48, 92, 212, 30, 20, 0.04),
        (3.75, 100, 152, 24, 16, -0.10),
        (5.05, 94, 182, 27, 18, 0.05),
    ]
    for idx, (ang, rad, h, rx, rz, tilt) in enumerate(specs):
        mx, mz = math.cos(ang) * rad, math.sin(ang) * rad
        # Tapered irregular monolith
        add_cyl(mb, mx, -14, mz, (rx + rz) * 0.56, (rx + rz) * 0.36, h, 8,
                'granite' if idx % 2 == 0 else 'stone',
                (0.68, 0.70, 0.68), (0.94, 0.96, 0.92), lump=0.14, seed=30 + idx,
                rx=tilt, ry=-ang, rings=5)
        # Carved pale rune inlay on inner face
        ix, iz = mx - math.cos(ang) * (rx * 0.55), mz - math.sin(ang) * (rz * 0.55)
        add_box(mb, ix, h * 0.52, iz, 8, 34, 6, 'foam', ry=-ang, col=(0.76, 0.90, 0.96))
        # Base rubble & moss
        add_rock_blob(mb, mx + math.cos(ang) * 14, 4, mz + math.sin(ang) * 14, 18, 9, 15, 'moss', seed=40 + idx)
        add_tuft(mb, mx - math.cos(ang) * 18, 0, mz - math.sin(ang) * 18, count=6, seed=50 + idx)
    # One fallen broken monolith
    add_cyl(mb, 54, 12, 82, 16, 12, 74, 8, 'stone_dark', rx=1.48, ry=0.6, lump=0.12, seed=60, rings=3)
    return mb, {'footprint_r': 125}


# =====================================================================
#  3. TOLL GATE — medieval stone-and-timber road gatehouse (200px clear center)
# =====================================================================
def build_toll_gate():
    mb = LMB()
    # Twin fortified stone gate piers at x = -126 and x = +126 (wide open center for road)
    for side in (-1, 1):
        px = side * 126.0
        add_box(mb, px, -4, 0, 62, 24, 64, 'stone_dark', col=(0.72, 0.70, 0.66))
        add_box(mb, px, 76, 0, 52, 152, 54, 'stone', col=(0.82, 0.80, 0.76), col_top=(0.96, 0.94, 0.90))
        # Stone corner quoins / cap cornice
        add_box(mb, px, 154, 0, 60, 14, 62, 'granite', col=(0.88, 0.86, 0.82))
        # Hanging iron lantern on inner pier face
        lx = px - side * 32.0
        add_box(mb, lx, 118, 18, 18, 4, 4, 'iron')
        add_box(mb, lx - side * 6, 106, 18, 11, 16, 11, 'ember', col=(1.0, 0.86, 0.45))
        add_box(mb, lx - side * 6, 116, 18, 14, 5, 14, 'iron')
        # Moss & tufts at outer base
        add_rock_blob(mb, px + side * 26, 4, 18, 14, 8, 12, 'moss', seed=70 + side)
    # Small timber toll booth attached to +X pier outer side
    add_box(mb, 174, 48, 0, 48, 96, 52, 'wood', col=(0.84, 0.78, 0.70))
    add_box(mb, 174, 106, 0, 58, 22, 62, 'shingle', col=(0.80, 0.82, 0.86))
    add_box(mb, 174, 58, 26, 22, 22, 6, 'ember', col=(0.96, 0.82, 0.50))
    # Overhead timber-framed gatehouse bridge spanning -148..+148 at y=160..208
    add_box(mb, 0, 162, 0, 310, 16, 52, 'wood_dark', col=(0.76, 0.68, 0.58))
    add_box(mb, 0, 190, 0, 296, 42, 46, 'wood', col=(0.86, 0.80, 0.70))
    # Diagonal timber braces under arch
    for side in (-1, 1):
        add_box(mb, side * 90, 142, 0, 46, 10, 14, 'wood_dark', rz=side * 0.65)
    # Pitched shingled roof over gatehouse
    for side in (-1, 1):
        add_box(mb, 0, 226, side * 18, 326, 10, 44, 'shingle', rx=-side * 0.52, col=(0.78, 0.80, 0.85))
    add_box(mb, 0, 239, 0, 330, 10, 10, 'wood_dark')
    # Raised iron portcullis teeth under the arch (high enough at y=144..158 to look menacing)
    for gx in range(-84, 85, 24):
        add_box(mb, gx, 149, 0, 5, 18, 5, 'iron', col=(0.78, 0.80, 0.84))
    add_box(mb, 0, 152, 0, 184, 5, 6, 'iron')
    return mb, {'pier_half_x': 126, 'clear_w': 200}


# =====================================================================
#  4. GRAVEYARD HEADSTONE — carved tombstone + leaning cross + lantern
# =====================================================================
def build_graveyard_headstone():
    mb = LMB()
    # Mossy earth grave mound
    add_rock_blob(mb, 0, 4, 24, 26, 9, 44, 'moss', seed=81, lump=0.10, col_lo=(0.45, 0.52, 0.36), col_hi=(0.64, 0.72, 0.48))
    # Primary arched granite headstone
    add_box(mb, 0, 4, -18, 44, 14, 22, 'stone_dark', col=(0.70, 0.70, 0.72))
    add_box(mb, 0, 42, -18, 34, 68, 13, 'granite', col=(0.78, 0.80, 0.82), col_top=(0.94, 0.96, 0.98))
    add_cyl(mb, 0, 76, -18, 17, 17, 13, 12, 'granite', rx=math.pi * 0.5, rings=1)
    # Recessed dark epitaph tablet
    add_box(mb, 0, 44, -11, 22, 34, 3, 'slate', col=(0.55, 0.58, 0.62))
    # Leaning stone cross slab beside it
    add_box(mb, 34, 28, -8, 10, 56, 8, 'stone', rz=-0.16, ry=0.25, col=(0.76, 0.78, 0.80))
    add_box(mb, 37, 42, -8, 30, 9, 8, 'stone', rz=-0.16, ry=0.25, col=(0.82, 0.84, 0.86))
    # Wrought-iron grave lantern stake
    add_cyl(mb, -30, 0, 8, 2.2, 2.0, 46, 6, 'iron', rings=2)
    add_box(mb, -26, 44, 8, 12, 3, 3, 'iron')
    add_box(mb, -22, 36, 8, 8, 12, 8, 'ember', col=(0.96, 0.78, 0.36))
    add_tuft(mb, -22, 0, -24, count=5, seed=82)
    return mb, {'footprint_r': 48}


# =====================================================================
#  5. IRON FENCE — ornate wrought-iron graveyard fence section (width 140)
# =====================================================================
def build_iron_fence():
    mb = LMB()
    # Low stone curb wall
    add_box(mb, 0, 8, 0, 140, 22, 14, 'stone_dark', col=(0.74, 0.74, 0.76))
    # Twin stone end pillars with pyramidal caps
    for side in (-1, 1):
        px = side * 66.0
        add_box(mb, px, 42, 0, 18, 84, 18, 'granite', col=(0.80, 0.82, 0.84))
        add_cyl(mb, px, 84, 0, 13, 2, 14, 4, 'stone_dark', ry=math.pi * 0.25, rings=1)
    # Horizontal iron rails
    add_box(mb, 0, 30, 0, 120, 4, 4, 'iron')
    add_box(mb, 0, 74, 0, 120, 4, 4, 'iron')
    # 9 vertical spear-tip iron pickets
    for i in range(9):
        px = -48.0 + i * 12.0
        add_cyl(mb, px, 18, 0, 2.1, 2.1, 64, 6, 'iron', rings=2)
        add_cyl(mb, px, 82, 0, 3.6, 0.6, 12, 4, 'iron', rings=1)
    return mb, {'len': 140}


# =====================================================================
#  6. WATERFALL LEDGE — multi-tiered mossy rock cliff + foaming cascade
# =====================================================================
def build_waterfall_ledge():
    mb = LMB()
    # Flanking mossy cliff ledges (left and right of central water chute)
    for side in (-1, 1):
        sx = side * 84.0
        add_rock_blob(mb, sx, 48, -22, 68, 72, 62, 'slate', seed=90 + side, lump=0.16,
                      col_lo=(0.56, 0.58, 0.60), col_hi=(0.84, 0.86, 0.88))
        add_rock_blob(mb, sx * 0.85, 108, -32, 48, 28, 44, 'moss', seed=94 + side, lump=0.14)
        add_rock_blob(mb, sx * 1.15, 20, 34, 44, 28, 38, 'stone_dark', seed=98 + side, lump=0.18)
        add_tuft(mb, sx * 0.85, 126, -24, count=8, seed=102 + side, h_lo=16, h_hi=28)
        add_tuft(mb, sx * 1.10, 42, 40, count=7, seed=106 + side, h_lo=14, h_hi=24)
    # Central stepped rock spillway back wall
    add_rock_blob(mb, 0, 56, -46, 62, 68, 36, 'slate', seed=110, lump=0.12)
    # Upper water lip pool
    add_box(mb, 0, 114, -26, 86, 8, 52, 'water', col=(0.85, 0.96, 1.0))
    # Curved cascading water curtain dropping down +Z face
    segs_y, segs_x = 8, 6
    grid = []
    for iy in range(segs_y + 1):
        t = iy / segs_y
        y = 114.0 * (1.0 - t) + 4.0 * t
        z = -2.0 + 46.0 * (t ** 0.72)
        w = 40.0 + 12.0 * t
        row = []
        for ix in range(segs_x + 1):
            u = ix / segs_x
            x = (u - 0.5) * 2.0 * w
            rib = math.sin(u * math.pi * 4.0 + t * 5.0) * 3.0
            cell = 'foam' if (t < 0.16 or t > 0.82 or abs(u - 0.5) > 0.38) else 'water'
            cu, cv = cell_uv(cell, u * 0.9, t * 0.9)
            vc = (0.95, 0.99, 1.0) if cell == 'foam' else (0.78, 0.94, 1.0)
            row.append(mb.v(x, y, z + rib, cu, cv, vc))
        grid.append(row)
    for iy in range(segs_y):
        for ix in range(segs_x):
            mb.quad(grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix])
    # Plunge pool foaming billows at the bottom
    for fx, fz, fr in [(-34, 48, 22), (0, 56, 28), (34, 48, 22), (-18, 64, 18), (20, 64, 18)]:
        add_rock_blob(mb, fx, 6, fz, fr, 9, fr * 0.85, 'foam', seed=120 + int(fx), lump=0.18,
                      col_lo=(0.82, 0.94, 0.98), col_hi=(1.0, 1.0, 1.0))
    return mb, {'footprint_r': 135}


# =====================================================================
#  7. SIGNPOST_DIR — handcrafted directional wooden signpost at road forks
# =====================================================================
def build_signpost_dir():
    mb = LMB()
    # Mossy cobble base collar
    add_rock_blob(mb, 0, 5, 0, 18, 9, 18, 'stone_dark', seed=131, lump=0.16)
    add_tuft(mb, 10, 0, 10, count=5, seed=132, h_lo=10, h_hi=18)
    # Chamfered oak post
    add_cyl(mb, 0, -6, 0, 7.5, 6.2, 138, 8, 'wood_dark', (0.76, 0.68, 0.58), (0.92, 0.86, 0.76), rings=3)
    # Iron post bands & cap
    add_cyl(mb, 0, 72, 0, 7.8, 7.8, 5, 8, 'iron', rings=1)
    add_cyl(mb, 0, 132, 0, 8.2, 3.0, 10, 8, 'iron', rings=1)
    # 3 directional wooden pointer boards at staggered heights & angles
    boards = [
        (114, 0.0, 54, 14),
        (96, 2.15, 50, 13),
        (78, -1.65, 48, 13),
    ]
    for by, ang, blen, bh in boards:
        ca, sa = math.cos(ang), math.sin(ang)
        cx, cz = ca * (blen * 0.45), sa * (blen * 0.45)
        add_box(mb, cx, by, cz, blen, bh, 4.5, 'wood', ry=-ang, col=(0.88, 0.80, 0.66), col_top=(0.98, 0.92, 0.80))
        # Pointed arrow tip
        tx, tz = ca * (blen * 0.95), sa * (blen * 0.95)
        add_cyl(mb, tx, by, tz, bh * 0.48, 0.8, 14, 4, 'wood', rz=-math.pi * 0.5, ry=-ang, rings=1)
        # Iron mounting strap
        add_box(mb, ca * 6, by, sa * 6, 6, bh + 2, 6, 'iron', ry=-ang)
    return mb, {'footprint_r': 24}


# =====================================================================
#  8. SCARECROW — OSRS farmland scarecrow
# =====================================================================
def build_scarecrow():
    mb = LMB()
    add_rock_blob(mb, 0, 4, 0, 13, 6, 13, 'moss', seed=141)
    # Main vertical & tilted crossbar oak posts
    add_cyl(mb, 0, -6, 0, 4.5, 3.6, 106, 8, 'wood_dark', rings=2)
    add_box(mb, 0, 74, 0, 74, 5.5, 5.5, 'wood_dark', rz=0.06)
    # Tattered tunic torso
    add_cyl(mb, 0, 42, 0, 17, 13, 40, 10, 'cloth', (0.72, 0.56, 0.42), (0.90, 0.74, 0.56), lump=0.08, seed=142, rings=3)
    # Sleeves & straw cuffs
    for side in (-1, 1):
        add_box(mb, side * 22, 74 + side * 1.2, 0, 24, 10, 10, 'cloth', rz=0.06, col=(0.82, 0.66, 0.48))
        add_cyl(mb, side * 36, 75 + side * 2.0, 0, 6, 9, 10, 8, 'thatch', rz=-side * math.pi * 0.5, rings=1)
    # Burlap / pumpkin head
    add_rock_blob(mb, 0, 94, 0, 12, 13, 12, 'thatch', seed=143, lump=0.07, col_lo=(0.84, 0.66, 0.36), col_hi=(0.98, 0.84, 0.52))
    # Wide-brimmed pointed straw hat
    add_cyl(mb, 0, 104, 0, 26, 22, 4, 14, 'thatch', rx=-0.12, rz=0.10, rings=1)
    add_cyl(mb, 0, 107, -1, 13, 2, 24, 12, 'thatch', rx=-0.14, rz=0.14, rings=2)
    return mb, {'footprint_r': 22}


# =====================================================================
#  9. MILESTONE — carved roadside stone milestone
# =====================================================================
def build_milestone():
    mb = LMB()
    add_rock_blob(mb, 0, 4, 0, 22, 8, 18, 'stone_dark', seed=151, lump=0.14)
    add_box(mb, 0, 28, 0, 30, 50, 18, 'granite', col=(0.78, 0.80, 0.82), col_top=(0.96, 0.96, 0.98))
    add_cyl(mb, 0, 53, 0, 15, 15, 18, 12, 'granite', rx=math.pi * 0.5, rings=1)
    add_box(mb, 0, 34, 9.5, 18, 22, 2, 'slate', col=(0.56, 0.58, 0.62))
    add_rock_blob(mb, -12, 8, 8, 8, 5, 7, 'moss', seed=152)
    add_tuft(mb, 14, 0, 10, count=5, seed=153, h_lo=8, h_hi=15)
    return mb, {'footprint_r': 22}


# =====================================================================
#  10. ROADSIDE SHRINE — moss-draped stone wayfarer shrine alcove
# =====================================================================
def build_roadside_shrine():
    mb = LMB()
    # Two-step octagonal stone plinth
    add_cyl(mb, 0, -10, 0, 48, 46, 18, 8, 'stone_dark', rings=1)
    add_cyl(mb, 0, 8, 0, 38, 36, 12, 8, 'stone', rings=1)
    # Stone pedestal & alcove back wall + twin side columns
    add_box(mb, 0, 40, 0, 44, 42, 36, 'stone', col=(0.82, 0.80, 0.76))
    add_box(mb, 0, 86, -12, 42, 54, 12, 'granite', col=(0.86, 0.86, 0.84))
    for side in (-1, 1):
        add_cyl(mb, side * 18, 60, 12, 5.5, 4.8, 52, 8, 'granite', rings=2)
    # Offering bowl & warm amber votive crystal in alcove
    add_cyl(mb, 0, 62, 4, 10, 13, 8, 10, 'gold', rings=1)
    add_rock_blob(mb, 0, 76, 4, 7, 11, 7, 'ember', seed=161, lump=0.10, col_lo=(0.95, 0.65, 0.18), col_hi=(1.0, 0.96, 0.72))
    # Steep pitched mossy slate roof & stone finial
    add_cyl(mb, 0, 110, 0, 42, 4, 42, 4, 'shingle', ry=math.pi * 0.25, rings=2)
    add_cyl(mb, 0, 150, 0, 4, 2, 16, 6, 'granite', rings=1)
    add_rock_blob(mb, -22, 114, 14, 12, 6, 10, 'moss', seed=162)
    add_tuft(mb, 34, 0, 22, count=6, seed=163)
    return mb, {'footprint_r': 50}


MODEL_BUILDERS = [
    ('windmill', build_windmill),
    ('standing_stones', build_standing_stones),
    ('toll_gate', build_toll_gate),
    ('graveyard_headstone', build_graveyard_headstone),
    ('iron_fence', build_iron_fence),
    ('waterfall_ledge', build_waterfall_ledge),
    ('signpost_dir', build_signpost_dir),
    ('scarecrow', build_scarecrow),
    ('milestone', build_milestone),
    ('roadside_shrine', build_roadside_shrine),
]


def main():
    import bpy
    atlas_path, normal_path = write_atlas()
    print('[landmarks] wrote atlas & normal map:', atlas_path)
    report = []
    for name, fn in MODEL_BUILDERS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mat = mm.make_material(bpy, atlas_path, normal_path)
        mat.name = 'RS_Landmark'
        mb, meta = fn()
        obj, mesh = mm.create_blender_object(bpy, mb, name, mat)
        res = mm.export_glb(
            bpy, obj, mesh, name, ASSET_DIR,
            atlas_uri='landmarks/landmark_atlas.png',
            normal_uri='landmarks/landmark_normal.png',
        )
        if not res:
            raise RuntimeError('Failed to export ' + name)
        out_path, gltf, _ = res
        _, _, pos_acc, tri2 = mm.inspect_glb(out_path)
        size_kb = os.path.getsize(out_path) / 1024.0
        print('  %-20s verts=%5d tris=%5d %.1f KB' % (name, len(mb.pos), tri2, size_kb))
        report.append({
            'name': 'landmarks/' + name,
            'src': 'tools/blender/rs_landmark_models.py',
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
            'texture': 'assets/models/landmarks/landmark_atlas.png',
            'normalMap': 'assets/models/landmarks/landmark_normal.png',
            'meta': meta,
        })
    man_path = os.path.join(ASSET_DIR, 'manifest.json')
    with open(man_path, 'w') as f:
        json.dump({'models': report}, f, indent=2)
    print('[landmarks] wrote', man_path, 'with', len(report), 'models')


if __name__ == '__main__':
    main()


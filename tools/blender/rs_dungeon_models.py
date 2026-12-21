"""Raidscape home-grown dungeon interior model generator (Blender 5.x, headless).

Paints a 1024x1024 4x4 dungeon material atlas (256 px cells, 240 px tile +
8 px wrap border) plus tangent-space normal and roughness maps, and builds a
fleet of smooth-shaded, original Raidscape dungeon models used inside the cave,
crypt and mine interiors:

    walls     wall_cave / wall_crypt / wall_mine            (tall bays)
              wall_low_cave / wall_low_crypt / wall_low_mine
              wall_parapet_cave / wall_parapet_crypt / wall_parapet_mine
              corner_cave / corner_crypt / corner_mine
    pillars   pillar_cave / pillar_crypt / pillar_mine
    doorways  arch_doorway_cave / arch_doorway_crypt / arch_doorway_mine
              arch_exit_cave / arch_exit_crypt / arch_exit_mine
    dressing  brazier_dungeon, campfire_dungeon, mine_rail, mine_cart,
              crystal_cluster, crypt_tomb, ore_heap, rune_ring, rune_sigil,
              moss_clump, puddle, pebble_cluster
    traps     trap_plate, trap_spikes

Atlas cells (row-major, matching the dungeon floor shader in js/scene3d.js):
    0 flagstone  1 marble     2 stone       3 stone_pale
    4 stone_dark 5 moss       6 foliage     7 wood
    8 wood_dark  9 iron      10 gold       11 cloth
   12 paint     13 water     14 crystal    15 ember

Run:
    blender --background --python tools/blender/rs_dungeon_models.py -- \
        [--only a,b] [--previews DIR] [--size N] [--no-export] [--atlas-only]
"""
import json
import math
import os
import struct
import sys
import tempfile
import zlib

import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'dungeons')

import rs_prop_models as pm
import rs_ground_assets as ga

TAU = math.tau
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

DUNGEON_CELLS = [
    'flagstone', 'marble', 'stone', 'stone_pale',
    'stone_dark', 'moss', 'foliage', 'wood',
    'wood_dark', 'iron', 'gold', 'cloth',
    'paint', 'water', 'crystal', 'ember',
]
CELL_INDEX = {name: i for i, name in enumerate(DUNGEON_CELLS)}
CELL_ALIAS = {'wood_pale': 'wood', 'thatch': 'wood', 'leather': 'cloth'}


def cell_uv(cell, u, v):
    """Local (u,v) on a cell (v=0 top) -> glTF atlas UV (v=0 top)."""
    if isinstance(cell, str):
        cell = CELL_ALIAS.get(cell, cell)
        idx = CELL_INDEX.get(cell, 0)
    else:
        idx = int(cell)
    col = idx % 4
    row = idx // 4
    u = min(max(float(u), 0.0), 1.0)
    v = min(max(float(v), 0.0), 1.0)
    return (
        (col * CELL_SIZE + CELL_PAD + u * TILE_SIZE) / ATLAS_SIZE,
        (row * CELL_SIZE + CELL_PAD + v * TILE_SIZE) / ATLAS_SIZE,
    )


# Monkey-patch the shared primitives so they sample the dungeon atlas.
pm.cell_uv = cell_uv
pm.CELL_INDEX = dict(CELL_INDEX, wood_pale=7, thatch=7, leather=11)
pm.CELL_NAMES = list(DUNGEON_CELLS)

MB = pm.MB
rbox = pm.rbox
rbox1 = pm.rbox1
pole = pm.pole
ball = pm.ball
ring = pm.ring
lathe = pm.lathe
disc = pm.disc
rock_blob = pm.rock_blob
tuft = pm.tuft
flower = pm.flower
ivy_patch = pm.ivy_patch
moss_patch = pm.moss_patch
crystal = pm.crystal
log = pm.log
studs = pm.studs
studs_ring = pm.studs_ring
rrect_frame = pm.rrect_frame
rnd_rune_glyph = pm.rnd_rune_glyph
block_rect = pm.block_rect
hsh = pm.hsh
clamp = pm.clamp
mul_col = pm.mul_col
vary = pm.vary

WOOD_TINT = pm.WOOD_TINT
WOOD_DARK_TINT = pm.WOOD_DARK_TINT
WOOD_PALE_TINT = pm.WOOD_PALE_TINT
STONE_TINT = pm.STONE_TINT
STONE_PALE_TINT = pm.STONE_PALE_TINT
STONE_DARK_TINT = pm.STONE_DARK_TINT
STONE_COOL_TINT = pm.STONE_COOL_TINT
STONE_COOL_PALE_TINT = pm.STONE_COOL_PALE_TINT
MOSS_TINT = pm.MOSS_TINT
FOLIAGE_TINT = pm.FOLIAGE_TINT
IRON_TINT = pm.IRON_TINT
IRON_DARK_TINT = pm.IRON_DARK_TINT
GOLD_TINT = pm.GOLD_TINT
GOLD_BRIGHT_TINT = pm.GOLD_BRIGHT_TINT
CLOTH_TINT = pm.CLOTH_TINT
PAINT_TINT = pm.PAINT_TINT
WATER_TINT = pm.WATER_TINT
CRYSTAL_TINT = pm.CRYSTAL_TINT


# =====================================================================
#  ATLAS
# =====================================================================
def tile_marble(W):
    """Pale veined marble slabs with thin gold-inlaid joints (periodic)."""
    U, V = np.meshgrid(np.linspace(0.0, 1.0, W, endpoint=False),
                       np.linspace(0.0, 1.0, W, endpoint=False))
    n1 = ga.pfbm(401, W, W, 4, 4, 3, 0.55)
    n2 = ga.pfbm(403, W, W, 9, 9, 2, 0.5)
    grain = ga.pfbm(407, W, W, 30, 30, 2, 0.5)
    vein = ga.ss(0.56, 0.80, ga.pfbm(409, W, W, 3, 3, 3, 0.62))
    vein2 = ga.ss(0.64, 0.88, ga.pfbm(411, W, W, 7, 7, 2, 0.55))
    vein3 = ga.ss(0.70, 0.92, ga.pfbm(413, W, W, 13, 5, 2, 0.5))

    # 2x2 slabs; joint distance to the nearest grid line at U/V = 0 or 0.5
    mu = (U + 0.25) % 0.5 - 0.25          # -0.25 .. 0.25, 0 at joints
    mv = (V + 0.25) % 0.5 - 0.25
    du = np.abs(mu)
    dv = np.abs(mv)
    ju = ga.ss(0.030, 0.006, du)
    jv = ga.ss(0.030, 0.006, dv)
    joint = np.maximum(ju, jv)
    bevel = np.maximum(ga.ss(0.070, 0.032, du), ga.ss(0.070, 0.032, dv)) * (1.0 - joint)

    row = np.floor(V * 2.0)
    col = np.floor(U * 2.0)
    slab_off = np.sin(row * 2.1 + col * 4.4 + 1.3)
    slab_off2 = np.cos(row * 3.7 + col * 1.9)

    # warm cream marble, cool lavender shadow, dark violet veins
    base = np.empty((W, W, 3))
    base[:, :, 0] = 0.92 + 0.035 * slab_off + 0.05 * (n1 - 0.5) + 0.02 * (grain - 0.5)
    base[:, :, 1] = 0.90 + 0.020 * slab_off + 0.04 * (n1 - 0.5) + 0.02 * (grain - 0.5)
    base[:, :, 2] = 0.93 - 0.030 * slab_off2 + 0.04 * (n1 - 0.5) + 0.02 * (grain - 0.5)

    # veins
    vein_mask = ga.clamp01(vein * 0.85 + vein2 * 0.5 + vein3 * 0.35)
    vein_col = np.array([0.52, 0.50, 0.66])
    for c in range(3):
        base[:, :, c] = base[:, :, c] * (1.0 - vein_mask * 0.55) + vein_col[c] * vein_mask * 0.55

    # polished bevel highlight next to joints
    for c, hi in enumerate((1.0, 0.985, 0.97)):
        base[:, :, c] = base[:, :, c] + bevel * (hi - base[:, :, c]) * 0.30

    # soft amber-gold inlay on joints
    gold_col = np.array([0.90, 0.74, 0.42])
    for c in range(3):
        base[:, :, c] = base[:, :, c] * (1.0 - joint) + gold_col[c] * joint

    # edge darkening at joints
    edge = np.maximum(ga.ss(0.040, 0.004, du), ga.ss(0.040, 0.004, dv))
    base *= (1.0 - 0.10 * edge)[:, :, None]

    h = 0.62 + 0.10 * n1 + 0.04 * grain - 0.14 * vein_mask + 0.05 * bevel - 0.38 * joint
    h = ga.clamp01(h)
    rough = 0.60 + 0.26 * joint + 0.08 * (n1 - 0.5) - 0.05 * bevel
    rough = ga.clamp01(rough)
    return ga.clamp01(base), h, rough


def tile_ember(W):
    """Glowing coal bed: dark charcoal with hot orange embers and ash."""
    U, V = np.meshgrid(np.linspace(0.0, 1.0, W, endpoint=False),
                       np.linspace(0.0, 1.0, W, endpoint=False))
    coal = ga.clamp01(ga.clump_field(431, W, W, 22, 0.10, 0.8, 1.5))
    coal2 = ga.clamp01(ga.clump_field(433, W, W, 9, 0.14, 0.8, 1.4))
    n = ga.pfbm(437, W, W, 5, 5, 3, 0.55)
    grain = ga.pfbm(439, W, W, 24, 24, 2, 0.5)
    fleck = ga.pfbm(443, W, W, 16, 16, 2, 0.45)

    heat = ga.clamp01(coal * 0.55 + coal2 * 0.60 + 0.22 * (n - 0.5))
    hot = ga.ss(0.42, 0.80, heat)
    white = ga.ss(0.74, 0.94, heat) * ga.ss(0.55, 0.85, fleck + 0.25 * (grain - 0.5))

    ash_col = np.array([0.34, 0.31, 0.27])
    dark_col = np.array([0.14, 0.11, 0.09])
    ember_col = np.array([0.86, 0.36, 0.08])
    glow_col = np.array([1.0, 0.78, 0.30])
    white_col = np.array([1.0, 0.97, 0.80])

    col = np.empty((W, W, 3))
    for c in range(3):
        v = ash_col[c] + (dark_col[c] - ash_col[c]) * (1.0 - coal * 0.8)
        v = v + (ember_col[c] - v) * hot * 0.85
        v = v + (glow_col[c] - v) * ga.ss(0.62, 0.92, heat) * 0.75
        v = v + (white_col[c] - v) * white * 0.55
        v += 0.04 * (grain - 0.5)
        col[:, :, c] = v

    h = 0.32 + 0.36 * coal + 0.26 * coal2 + 0.12 * (n - 0.5) + 0.08 * (grain - 0.5)
    h = ga.clamp01(h)
    rough = 0.82 + 0.05 * (n - 0.5) - 0.08 * hot
    rough = ga.clamp01(rough)
    return ga.clamp01(col), h, rough


CELL_META = {
    # name: (strength, roughness base)
    'flagstone': (2.6, 0.84),
    'marble': (2.2, 0.62),
    'stone': (2.8, 0.84),
    'stone_pale': (2.6, 0.80),
    'stone_dark': (3.1, 0.88),
    'moss': (2.2, 0.90),
    'foliage': (1.5, 0.90),
    'wood': (2.4, 0.78),
    'wood_dark': (2.4, 0.80),
    'iron': (1.6, 0.62),
    'gold': (1.4, 0.48),
    'cloth': (1.2, 0.90),
    'paint': (1.0, 0.80),
    'water': (1.8, 0.38),
    'crystal': (2.2, 0.46),
    'ember': (2.4, 0.80),
}


def cell_paint(name):
    if name == 'flagstone':
        return ga.tile_stone(TILE_SIZE)
    if name == 'marble':
        return tile_marble(TILE_SIZE)
    if name == 'stone':
        c, h = pm._cell_stone(211)
        return c, h, None
    if name == 'stone_pale':
        c, h = pm._cell_stone(223, pale=True)
        return c, h, None
    if name == 'stone_dark':
        c, h = pm._cell_rock(233)
        return c, h, None
    if name == 'moss':
        return ga.tile_moss(TILE_SIZE)
    if name == 'foliage':
        c, h = pm._cell_foliage(251)
        return c, h, None
    if name == 'wood':
        c, h = pm._cell_wood(263, 'wood')
        return c, h, None
    if name == 'wood_dark':
        c, h = pm._cell_wood(271, 'dark')
        return c, h, None
    if name == 'iron':
        c, h = pm._cell_iron(283)
        return c, h, None
    if name == 'gold':
        c, h = pm._cell_gold(293)
        return c, h, None
    if name == 'cloth':
        c, h = pm._cell_cloth(307)
        return c, h, None
    if name == 'paint':
        c, h = pm._cell_paint(313)
        return c, h, None
    if name == 'water':
        c, h = pm._cell_water(317)
        return c, h, None
    if name == 'crystal':
        c, h = pm._cell_crystal(331)
        return c, h, None
    if name == 'ember':
        return tile_ember(TILE_SIZE)
    raise ValueError('unknown cell %s' % name)


def build_atlas(only=None):
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    rough = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    wrap_idx = (np.arange(CELL_SIZE) - CELL_PAD) % TILE_SIZE
    for name in DUNGEON_CELLS:
        if only is not None and name not in only:
            continue
        idx = CELL_INDEX[name]
        col, h, r = cell_paint(name)
        strength, rough_base = CELL_META[name]
        if r is None:
            r = ga.clamp01(rough_base + 0.16 * (0.5 - h))
        nrm = ga.height_to_normal(h, strength)
        col_p = ga.clamp01(col)[wrap_idx][:, wrap_idx]
        nrm_p = nrm[wrap_idx][:, wrap_idx]
        r_p = ga.clamp01(r)[wrap_idx][:, wrap_idx]
        cx = (idx % 4) * CELL_SIZE
        cy = (idx // 4) * CELL_SIZE
        albedo[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = col_p
        normal[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = nrm_p
        rough[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = r_p[:, :, None]
        print('[cell] %-10s ok' % name)
    return albedo, normal, rough


def write_atlas(only=None):
    os.makedirs(ASSET_DIR, exist_ok=True)
    albedo, normal, rough = build_atlas(only)
    apath = os.path.join(ASSET_DIR, 'dungeon_atlas.png')
    npath = os.path.join(ASSET_DIR, 'dungeon_normal.png')
    rpath = os.path.join(ASSET_DIR, 'dungeon_rough.png')
    ga.write_png(apath, albedo)
    ga.write_png(npath, normal)
    ga.write_png(rpath, rough)
    print('[atlas] wrote %s + %s + %s' % (apath, npath, rpath))
    manifest = {
        'generator': 'tools/blender/rs_dungeon_models.py',
        'atlas': 'dungeons/dungeon_atlas.png',
        'normal': 'dungeons/dungeon_normal.png',
        'roughness': 'dungeons/dungeon_rough.png',
        'size': ATLAS_SIZE,
        'cell': CELL_SIZE,
        'tile': TILE_SIZE,
        'pad': CELL_PAD,
        'cells': DUNGEON_CELLS,
    }
    with open(os.path.join(ASSET_DIR, 'atlas.json'), 'w') as f:
        json.dump(manifest, f, indent=2)
    return apath, npath, rpath


# =====================================================================
#  COLOR PALETTE + SHARED HELPERS
# =====================================================================
CAVE_STONE = (0.86, 0.96, 0.86)
CAVE_STONE_DARK = (0.70, 0.82, 0.72)
CAVE_STONE_PALE = (0.94, 1.0, 0.9)
CAVE_MOSS = (0.88, 1.0, 0.82)
CAVE_IVY = (0.56, 0.86, 0.44)
CAVE_CRYSTAL = (0.62, 1.0, 0.82)

CRYPT_STONE = (1.0, 0.99, 1.04)
CRYPT_STONE_DARK = (0.88, 0.87, 0.97)
CRYPT_STONE_PALE = (1.02, 1.0, 1.06)
CRYPT_CLOTH = (0.80, 0.68, 1.02)
CRYPT_GOLD = (1.0, 0.96, 0.88)
CRYPT_RUNE = (0.80, 0.72, 1.14)
CRYPT_CRYSTAL = (0.76, 0.68, 1.0)

MINE_STONE = (1.0, 0.92, 0.80)
MINE_STONE_DARK = (0.86, 0.76, 0.62)
MINE_STONE_PALE = (1.02, 0.96, 0.86)
MINE_TIMBER = (0.94, 0.86, 0.72)
MINE_EMBER_CRYSTAL = (1.0, 0.84, 0.48)

KIND_ID = {'cave': 1, 'crypt': 2, 'mine': 3}


def block_grid(mb, x0, x1, y0, y1, rows, z, depth, cell, col_top, col_bot,
               seed=0, roundf=0.22, gap=2.4, noise=0.0, cols=4,
               uv_rows=4, uv_cols=3, seg=1):
    """Irregular masonry courses filling x0..x1 / y0..y1 with mortar gaps."""
    W = x1 - x0
    rh = (y1 - y0) / rows
    for r in range(rows):
        ws = [0.8 + 0.5 * hsh(seed + r * 13, i + 1) for i in range(cols)]
        s = sum(ws)
        cx = x0
        for i in range(cols):
            bw = W * ws[i] / s
            bx = cx + bw * 0.5
            cx += bw
            by = y0 + r * rh + rh * 0.5
            bd = depth + (hsh(seed + r * 17 + i * 5, 7) - 0.5) * 3.4
            bz = z + (hsh(seed + r * 17 + i * 5, 9) - 0.5) * 1.6
            ct = vary(col_top, seed + r * 11 + i * 7, 0.07)
            cb = vary(col_bot, seed + r * 11 + i * 7, 0.07)
            rbox(mb, bx, by, bz, bw - gap, rh - gap, bd, cell, ct, {
                'round': roundf, 'seg': seg, 'noise': noise,
                'seed': seed + r * 7 + i * 3, 'col_top': ct, 'col_bot': cb,
                'uv_rect': block_rect(r % uv_rows, i % uv_cols, uv_rows, uv_cols)})


def leaf_cluster(mb, cx, cy, cz, rx, ry, rz, col, seed=0, n=3, cell='foliage'):
    """A clump of flattened foliage balls sitting on a wall face (X-Y plane)."""
    for i in range(n):
        ox = (hsh(seed + i * 5, 1) - 0.5) * rx * 1.4
        oy = (hsh(seed + i * 5, 2) - 0.5) * ry * 1.4
        rr = 0.36 + 0.26 * hsh(seed + i * 5, 3)
        ball(mb, cx + ox, cy + oy, cz, rx * rr, ry * rr * 1.05, rz * rr, cell,
             mul_col(col, 0.84 + 0.22 * hsh(seed + i * 3, 6)), {'sides': 6, 'rings': 3})


def hanging_vine(mb, x, y_top, y_bot, z, col=CAVE_IVY, seed=0, r=4.0, wiggle=3.0):
    steps = 4
    for s in range(steps + 1):
        t = s / steps
        y = y_top + (y_bot - y_top) * t
        ox = (hsh(seed + s * 3, 4) - 0.5) * wiggle * 2.0
        rr = r * (0.72 + 0.52 * hsh(seed + s * 5, 6)) * (1.0 - 0.22 * t)
        ball(mb, x + ox, y, z, rr * 1.15, rr * 1.05, rr * 0.82, 'foliage',
             mul_col(col, 0.84 + 0.24 * hsh(seed + s * 9, 3)), {'sides': 6, 'rings': 3})


def arc_tube(mb, y_s, R, z, tube_r, cell, col, a0=0.0, a1=math.pi, segs=20, sides=6):
    """Smooth swept tube along a semicircular arch on the X-Y plane."""
    base = len(mb.pos)
    for i in range(segs + 1):
        th = a0 + (a1 - a0) * i / segs
        cx = R * math.cos(th)
        cy = y_s + R * math.sin(th)
        rx, ry = math.cos(th), math.sin(th)
        for j in range(sides):
            ang = TAU * j / sides
            px = cx + rx * tube_r * math.cos(ang)
            py = cy + ry * tube_r * math.cos(ang)
            pz = z + tube_r * math.sin(ang)
            mb.vert(px, py, pz, cell_uv(cell, i / segs, j / sides), col)
    for i in range(segs):
        for j in range(sides):
            a = base + i * sides + j
            b = base + (i + 1) * sides + j
            c = base + (i + 1) * sides + (j + 1) % sides
            d = base + i * sides + (j + 1) % sides
            mb.tri(a, b, c)
            mb.tri(a, c, d)


def arch_blocks(mb, y_s, R, z, cell, col, seed=0, w=34.0, h=27.0, depth=26.0,
                roundf=0.26, noise=0.0, n=10, skip_center=False):
    """Voussoir blocks along a semicircular arch centered on x=0 (θ 0..π)."""
    for i in range(n):
        th = (i + 0.5) * math.pi / n
        if skip_center and abs(th - math.pi * 0.5) < 0.08:
            continue
        bx = R * math.cos(th)
        by = y_s + R * math.sin(th)
        rz = th + math.pi * 0.5
        cc = vary(col, seed + i * 7, 0.06)
        rbox(mb, bx, by, z, w, h, depth, cell, cc, {
            'round': roundf, 'seg': 1, 'rz': rz, 'noise': noise, 'seed': seed + i,
            'col_top': mul_col(cc, 1.05), 'col_bot': mul_col(cc, 0.94),
            'uv_rect': block_rect((i + 1) % 3, i % 4, 3, 4)})


def keystone(mb, y_s, R, z, cell, col, w=40.0, h=40.0, depth=32.0, roundf=0.24, noise=0.0):
    rbox(mb, 0, y_s + R + 1.5, z, w, h, depth, cell, col, {
        'round': roundf, 'seg': 1, 'rz': math.pi * 0.5, 'noise': noise, 'seed': 77,
        'col_top': mul_col(col, 1.08), 'col_bot': mul_col(col, 0.92),
        'uv_rect': block_rect(0, 2)})


def tuft_line(mb, pts, h=12.0, col=(0.84, 1.0, 0.72), seed=0):
    for i, (x, y, z) in enumerate(pts):
        tuft(mb, x, y, z, h=h, col=col, seed=seed + i * 7, blades=4)


def step_plinth(mb, rx, ry, rz, cell, col, seed=0, noise=0.0):
    """Stepped rounded plinth slab centered at origin."""
    rbox(mb, 0, ry, 0, rx * 2, ry * 2, rz * 2, cell, col, {
        'round': 0.32, 'seg': 1, 'noise': noise, 'seed': seed,
        'col_top': mul_col(col, 1.04), 'col_bot': mul_col(col, 0.86),
        'uv_rect': block_rect(0, 0)})


def lathe_column(mb, base_r, shaft_r, top_r, y0, y1, y2, cell, col, segs=16,
                 uv_rect=None):
    """Lathe shaft from y0 to y2 (rounded base -> slightly tapering shaft)."""
    rings = [(y0, base_r, 0.92), (y0 + 3.0, base_r * 0.98, 0.96),
             (y0 + 8.0, base_r * 0.88, 1.0), (y0 + 12.0, shaft_r, 0.98)]
    mid = (y0 + 12.0 + y1) * 0.5
    rings += [(mid, shaft_r * 1.02, 1.0), (y1 - 4.0, shaft_r, 1.0),
              (y1, top_r, 1.0)]
    lathe(mb, 0, 0, rings, segs, cell, col, {'uv_rect': uv_rect})


# =====================================================================
#  TALL WALL BAYS (270 x 264 x 60, facade on +Z)
# =====================================================================
def build_wall_cave():
    mb = MB()
    # bedrock backing slab (z -30 .. +18)
    back_col = mul_col(CAVE_STONE_DARK, 0.62)
    rbox(mb, 0, 122, -6, 270, 246, 48, 'stone_dark', back_col, {
        'round': 0.10, 'seg': 2, 'noise': 2.4, 'seed': 101,
        'col_top': mul_col(back_col, 1.08), 'col_bot': mul_col(back_col, 0.88)})
    # irregular rock facade (front face ~+28)
    block_grid(mb, -134, 134, 2, 236, 4, 20.5, 15.0, 'stone', CAVE_STONE,
               mul_col(CAVE_STONE_DARK, 0.94), seed=211, roundf=0.34, gap=3.6,
               noise=2.0, cols=4, uv_rows=4, uv_cols=3, seg=2)
    # jagged top crest
    rbox(mb, 0, 248, -2, 272, 16, 56, 'stone_dark', mul_col(CAVE_STONE, 0.96), {
        'round': 0.22, 'seg': 2, 'noise': 1.8, 'seed': 301,
        'col_top': mul_col(CAVE_STONE_PALE, 0.98), 'col_bot': mul_col(CAVE_STONE_DARK, 0.92)})
    crests = [(-118, 256, -4, 19, 13, 15, 311), (-52, 261, 0, 23, 14, 16, 313),
              (16, 262, -2, 25, 15, 16, 317), (84, 259, 0, 21, 13, 15, 319),
              (122, 254, -3, 17, 11, 13, 323)]
    for (cx, cy, cz, rx, ry, rz, sd) in crests:
        rock_blob(mb, cx, cy, cz, rx, ry, rz, mul_col(CAVE_STONE, 0.94), seed=sd,
                  cell='stone_dark', opts={'sides': 9, 'rings': 5})
    # mossy cushion on the crest top
    for i, mx in enumerate((-96, -30, 34, 104)):
        moss_patch(mb, mx, 268, 0, 30, 18, CAVE_MOSS, seed=331 + i * 7, n=3)
    tuft_line(mb, [(-72, 264, 2), (0, 266, -2), (74, 263, 2), (-124, 252, 6),
                   (124, 250, 6)], h=13, col=(0.84, 1.0, 0.72), seed=341)
    # moss & ivy on the facade
    leaf_cluster(mb, -104, 30, 27.0, 28, 20, 3.6, CAVE_MOSS, seed=351, n=4)
    leaf_cluster(mb, 100, 46, 27.0, 24, 22, 3.4, CAVE_MOSS, seed=353, n=3)
    leaf_cluster(mb, 6, 226, 26.8, 34, 14, 3.2, CAVE_MOSS, seed=355, n=3)
    hanging_vine(mb, -98, 232, 156, 27.5, CAVE_IVY, seed=361, r=4.4, wiggle=3.4)
    hanging_vine(mb, 78, 232, 164, 27.5, CAVE_IVY, seed=363, r=4.0, wiggle=3.0)
    hanging_vine(mb, -22, 232, 184, 27.5, CAVE_IVY, seed=365, r=3.6, wiggle=2.6)
    # embedded crystals (tilt kept small so bbox stays symmetric)
    crystal(mb, -110, 196, 24.5, 7.2, 32, CAVE_CRYSTAL, seed=371, tilt=(0.16, 0.26))
    crystal(mb, -96, 184, 25.5, 5.0, 24, CAVE_CRYSTAL, seed=373, tilt=(0.18, 0.55))
    crystal(mb, 108, 186, 24.5, 6.4, 30, CAVE_CRYSTAL, seed=375, tilt=(0.16, -0.24))
    crystal(mb, 97, 172, 25.5, 4.6, 22, CAVE_CRYSTAL, seed=377, tilt=(0.18, -0.5))
    crystal(mb, 44, 238, 24.5, 4.2, 20, CAVE_CRYSTAL, seed=379, tilt=(0.12, 0.2))
    # base rubble + tufts
    rock_blob(mb, -128, 10, 25.5, 12, 10, 6, mul_col(CAVE_STONE_DARK, 0.96), seed=381, cell='stone_dark')
    rock_blob(mb, 129, 9, 25.5, 12, 9, 6, mul_col(CAVE_STONE_DARK, 1.0), seed=383, cell='stone_dark')
    tuft_line(mb, [(-118, 1, 28), (-46, 1, 28), (52, 1, 28), (118, 1, 28)], h=14, seed=391)
    mb.meta.update({'front_z': 30.0, 'half_depth': 30.0, 'half_width': 135.0,
                    'height': 274.0, 'kind': 'cave'})
    return mb


def build_wall_crypt():
    mb = MB()
    back_col = mul_col(CRYPT_STONE_DARK, 0.74)
    rbox(mb, 0, 118, -6, 270, 240, 48, 'stone_pale', back_col, {
        'round': 0.08, 'seg': 2, 'noise': 1.0, 'seed': 401,
        'col_top': mul_col(back_col, 1.05), 'col_bot': mul_col(back_col, 0.9)})
    block_grid(mb, -134, 134, 2, 230, 4, 20.5, 15.0, 'stone_pale', CRYPT_STONE,
               mul_col(CRYPT_STONE_DARK, 0.95), seed=411, roundf=0.22, gap=2.4,
               noise=0.0, cols=4, uv_rows=4, uv_cols=3, seg=1)
    # pilasters at ±108
    for sx in (-108, 108):
        rbox(mb, sx, 116, 20.0, 24, 232, 18, 'stone_pale', mul_col(CRYPT_STONE, 0.96), {
            'round': 0.22, 'seg': 1, 'uv_rect': block_rect(1, 2)})
        rbox(mb, sx, 148, 20.5, 27, 10, 19, 'gold', CRYPT_GOLD, {'round': 0.26, 'seg': 1})
        rbox(mb, sx, 234, 20.5, 31, 12, 20, 'stone_pale', CRYPT_STONE_PALE, {'round': 0.22, 'seg': 1})
        rbox(mb, sx, 241, 20.5, 33, 5, 21, 'gold', mul_col(CRYPT_GOLD, 0.95), {'round': 0.3, 'seg': 1})
    # central recessed plaque with gold frame + carved runes
    rbox(mb, 0, 99, 18.5, 124, 96, 10, 'stone', mul_col(CRYPT_STONE_DARK, 0.94), {
        'round': 0.16, 'seg': 1, 'uv_rect': block_rect(1, 1)})
    fy = 99.0
    rbox(mb, 0, fy + 51, 21.0, 134, 6, 9, 'gold', CRYPT_GOLD, {'round': 0.22, 'seg': 1})
    rbox(mb, 0, fy - 51, 21.0, 134, 6, 9, 'gold', CRYPT_GOLD, {'round': 0.22, 'seg': 1})
    rbox(mb, -64, fy, 21.0, 6, 102, 9, 'gold', CRYPT_GOLD, {'round': 0.22, 'seg': 1})
    rbox(mb, 64, fy, 21.0, 6, 102, 9, 'gold', CRYPT_GOLD, {'round': 0.22, 'seg': 1})
    for i, (gx, gy, sd) in enumerate([(-36, 120, 5), (0, 120, 9), (36, 120, 13),
                                      (-36, 80, 17), (0, 80, 21), (36, 80, 25)]):
        rnd_rune_glyph(mb, gx, gy, 24.6, 20, 26, CRYPT_RUNE, sd, depth=2.2, cell='paint')
        studs(mb, [(gx - 12, gy, 25.4), (gx + 12, gy, 25.4)], r=1.6, cell='gold',
              col=CRYPT_GOLD, seed=sd + 3)
    # banner hanging above the plaque from a gold rod
    rbox(mb, 0, 232, 23.5, 62, 6, 8, 'gold', CRYPT_GOLD, {'round': 0.24, 'seg': 1})
    rbox(mb, 0, 194, 24.0, 46, 72, 5, 'cloth', CRYPT_CLOTH, {
        'round': 0.16, 'seg': 1, 'uv_rect': block_rect(1, 0),
        'col_top': mul_col(CRYPT_CLOTH, 1.06), 'col_bot': mul_col(CRYPT_CLOTH, 0.84)})
    rbox(mb, -13, 192, 26.4, 5, 64, 3, 'cloth', mul_col(CRYPT_CLOTH, 0.84), {'round': 0.25, 'seg': 1})
    rbox(mb, 13, 192, 26.4, 5, 64, 3, 'cloth', mul_col(CRYPT_CLOTH, 0.84), {'round': 0.25, 'seg': 1})
    rbox(mb, 0, 156, 25.2, 46, 5, 6, 'gold', CRYPT_GOLD, {'round': 0.28, 'seg': 1})
    ball(mb, 0, 200, 27.2, 8.6, 8.6, 3.4, 'gold', CRYPT_GOLD, {'sides': 9, 'rings': 5})
    ball(mb, 0, 200, 28.6, 3.0, 3.0, 1.8, 'crystal', CRYPT_CRYSTAL, {'sides': 6, 'rings': 3})
    studs(mb, [(-16, 214, 26.6), (16, 214, 26.6), (-16, 178, 26.6), (16, 178, 26.6)],
          r=2.0, cell='gold', col=CRYPT_GOLD, seed=501)
    for sx in (-19, 19):
        pole(mb, (sx, 153, 25.0), (sx + (1.0 if sx > 0 else -1.0), 141, 25.6), 2.4, 0.8,
             'gold', CRYPT_GOLD, {'sides': 6, 'rings': 2})
    # cornice + dentils + capstone
    rbox(mb, 0, 243, 2, 270, 14, 44, 'stone_pale', CRYPT_STONE, {
        'round': 0.18, 'seg': 1, 'uv_rect': block_rect(2, 0)})
    rbox(mb, 0, 250, 8, 272, 6, 34, 'gold', CRYPT_GOLD, {'round': 0.24, 'seg': 1})
    for i in range(9):
        dx = -112 + i * 28
        rbox(mb, dx, 247, 23.5, 12, 10, 10, 'gold', mul_col(CRYPT_GOLD, 0.94 + 0.1 * hsh(511 + i, 2)), {
            'round': 0.28, 'seg': 1})
    rbox(mb, 0, 257, 0, 274, 10, 54, 'stone_pale', CRYPT_STONE_PALE, {
        'round': 0.2, 'seg': 1, 'col_top': mul_col(CRYPT_STONE_PALE, 1.05),
        'col_bot': mul_col(CRYPT_STONE_DARK, 0.95)})
    # base plinth band + moss
    rbox(mb, 0, 5, 4, 274, 10, 56, 'stone_pale', mul_col(CRYPT_STONE_DARK, 0.92), {
        'round': 0.2, 'seg': 1, 'col_top': mul_col(CRYPT_STONE, 0.96),
        'col_bot': mul_col(CRYPT_STONE_DARK, 0.8)})
    rbox(mb, 0, 6.5, 27, 262, 3, 4, 'gold', mul_col(CRYPT_GOLD, 0.9), {'round': 0.4, 'seg': 1})
    leaf_cluster(mb, -124, 18, 26.8, 20, 16, 3.2, CAVE_MOSS, seed=521, n=3)
    leaf_cluster(mb, 122, 22, 26.8, 18, 16, 3.0, CAVE_MOSS, seed=523, n=3)
    hanging_vine(mb, -123, 232, 170, 26.6, CAVE_IVY, seed=531, r=3.4, wiggle=2.2)
    hanging_vine(mb, 122, 232, 180, 26.6, CAVE_IVY, seed=533, r=3.2, wiggle=2.0)
    # violet crystals near pilaster bases
    crystal(mb, -100, 56, 24.5, 5.0, 26, CRYPT_CRYSTAL, seed=541, tilt=(0.14, 0.32))
    crystal(mb, 100, 62, 24.5, 5.4, 28, CRYPT_CRYSTAL, seed=543, tilt=(0.14, -0.28))
    mb.meta.update({'front_z': 30.0, 'half_depth': 30.0, 'half_width': 135.0,
                    'height': 262.0, 'kind': 'crypt'})
    return mb


def build_wall_mine():
    mb = MB()
    back_col = mul_col(MINE_STONE_DARK, 0.68)
    rbox(mb, 0, 120, -6, 270, 240, 48, 'stone', back_col, {
        'round': 0.10, 'seg': 2, 'noise': 1.2, 'seed': 601,
        'col_top': mul_col(back_col, 1.05), 'col_bot': mul_col(back_col, 0.88)})
    block_grid(mb, -134, 134, 0, 236, 4, 20.5, 15.0, 'stone', MINE_STONE,
               mul_col(MINE_STONE_DARK, 0.94), seed=611, roundf=0.25, gap=2.4,
               noise=0.8, cols=4, uv_rows=4, uv_cols=3, seg=1)
    # timber shoring posts
    for sx in (-106, 106):
        rbox(mb, sx, 119, 20.0, 22, 238, 18, 'wood', MINE_TIMBER, {
            'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 0),
            'col_top': mul_col(MINE_TIMBER, 1.05), 'col_bot': mul_col(MINE_TIMBER, 0.82)})
        for sy in (62, 152, 222):
            rbox(mb, sx, sy, 20.5, 25, 9, 19, 'iron', IRON_DARK_TINT, {'round': 0.28, 'seg': 1})
            studs(mb, [(sx - 7, sy, 30.4), (sx + 7, sy, 30.4)], r=2.1, cell='iron',
                  col=IRON_TINT, seed=621 + sy)
    # cross beam across the posts
    rbox(mb, 0, 118, 22.5, 220, 16, 12, 'wood', mul_col(MINE_TIMBER, 0.96), {
        'round': 0.22, 'seg': 1, 'uv_rect': block_rect(2, 1)})
    for sx in (-102, 102):
        rbox(mb, sx, 118, 23.0, 22, 22, 14, 'iron', IRON_DARK_TINT, {'round': 0.26, 'seg': 1})
        studs(mb, [(sx, 118, 30.6)], r=2.4, cell='iron', col=IRON_TINT, seed=631 + sx)
    # heavy timber lintel
    rbox(mb, 0, 250, 2, 276, 20, 48, 'wood', mul_col(MINE_TIMBER, 0.92), {
        'round': 0.2, 'seg': 1, 'uv_rect': block_rect(1, 1),
        'col_top': mul_col(MINE_TIMBER, 1.02), 'col_bot': mul_col(MINE_TIMBER, 0.8)})
    for sx in (-130, 130):
        rbox(mb, sx, 250, 24.5, 20, 24, 12, 'iron', IRON_TINT, {'round': 0.3, 'seg': 1})
        studs(mb, [(sx, 250, 31)], r=2.6, cell='iron', col=IRON_TINT, seed=641 + sx)
    rbox(mb, 0, 260, -2, 240, 6, 40, 'wood', mul_col(MINE_TIMBER, 1.04), {
        'round': 0.3, 'seg': 1, 'uv_rect': block_rect(0, 1)})
    # ore seam on the left
    rock_blob(mb, -46, 74, 23.5, 32, 26, 8, mul_col(MINE_STONE, 0.9), seed=651,
              cell='stone_dark', opts={'sides': 10, 'rings': 5})
    rock_blob(mb, -36, 104, 24, 20, 17, 6, mul_col(MINE_STONE, 0.96), seed=653,
              cell='stone_dark', opts={'sides': 9, 'rings': 4})
    crystal(mb, -62, 82, 24.5, 6.6, 28, MINE_EMBER_CRYSTAL, seed=661, tilt=(0.15, 0.34))
    crystal(mb, -48, 100, 25.0, 5.6, 24, MINE_EMBER_CRYSTAL, seed=663, tilt=(0.16, 0.5))
    crystal(mb, -34, 68, 25.0, 5.2, 22, MINE_EMBER_CRYSTAL, seed=665, tilt=(0.16, 0.72))
    for i, (gx, gy, gr) in enumerate([(-66, 92, 3.4), (-54, 114, 3.0), (-42, 58, 2.8), (-30, 82, 2.6)]):
        ball(mb, gx, gy, 27.4, gr, gr * 0.8, gr * 0.7, 'gold', GOLD_TINT,
             {'sides': 7, 'rings': 4})
    # ore seam on the right upper wall
    rock_blob(mb, 50, 156, 24, 24, 22, 7, mul_col(MINE_STONE, 0.92), seed=671,
              cell='stone_dark', opts={'sides': 9, 'rings': 4})
    crystal(mb, 42, 166, 25, 5.0, 22, MINE_EMBER_CRYSTAL, seed=673, tilt=(0.16, -0.36))
    crystal(mb, 57, 152, 25, 4.4, 19, MINE_EMBER_CRYSTAL, seed=675, tilt=(0.16, -0.6))
    ball(mb, 48, 140, 27, 3.2, 2.6, 2.4, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    # hanging iron lantern on the right, lit with amber glass
    pole(mb, (76, 240, 27.5), (76, 206, 27.5), 1.5, 1.5, 'iron', IRON_DARK_TINT,
         {'sides': 6, 'rings': 2, 'caps': True})
    rbox(mb, 76, 202, 24.0, 16, 7, 11, 'iron', IRON_DARK_TINT, {'round': 0.25, 'seg': 1})
    rbox(mb, 76, 188, 24.0, 18, 22, 14, 'iron', mul_col(IRON_TINT, 0.86), {
        'round': 0.22, 'seg': 1, 'uv_rect': block_rect(2, 2)})
    ball(mb, 76, 188, 25.6, 8.0, 10.0, 4.6, 'gold', (1.0, 0.84, 0.4), {'sides': 8, 'rings': 4})
    ball(mb, 76, 188, 28.2, 2.4, 2.4, 1.6, 'gold', (1.0, 0.95, 0.7), {'sides': 6, 'rings': 3})
    rbox(mb, 76, 176, 24.0, 20, 6, 12, 'iron', IRON_DARK_TINT, {'round': 0.3, 'seg': 1})
    pole(mb, (76, 173, 24.0), (76, 168, 24.0), 2.2, 1.2, 'iron', IRON_DARK_TINT, {'sides': 6, 'rings': 2})
    # base rubble, ore chunks, tufts
    rock_blob(mb, -124, 10, 24.5, 13, 10, 6, mul_col(MINE_STONE_DARK, 0.96), seed=681,
              cell='stone_dark')
    rock_blob(mb, 122, 9, 24.5, 13, 9, 6, mul_col(MINE_STONE_DARK, 1.0), seed=683,
              cell='stone_dark')
    tuft_line(mb, [(-116, 1, 27), (-30, 1, 27), (36, 1, 27), (116, 1, 27)], h=13, seed=691)
    mb.meta.update({'front_z': 30.0, 'half_depth': 30.0, 'half_width': 135.0,
                    'height': 264.0, 'kind': 'mine'})
    return mb


# =====================================================================
#  LOW DIVIDER WALLS (150 x ~92 x 46, detailed front + back)
# =====================================================================
def build_wall_low(kind):
    mb = MB()
    W = 150.0
    if kind == 'cave':
        stone = CAVE_STONE
        stone_d = CAVE_STONE_DARK
        back_col = mul_col(CAVE_STONE_DARK, 0.66)
        rbox(mb, 0, 46, 0, W, 84, 36, 'stone_dark', back_col, {
            'round': 0.12, 'seg': 2, 'noise': 2.2, 'seed': 701, 'col_top': mul_col(back_col, 1.08),
            'col_bot': mul_col(back_col, 0.9)})
        rbox(mb, 0, 84, 0, W + 2, 10, 38, 'stone_dark',
             mul_col(CAVE_STONE, 0.94), {'round': 0.24, 'seg': 2, 'noise': 1.6, 'seed': 721})
        for i, mx in enumerate((-52, 0, 52)):
            moss_patch(mb, mx, 89, 0, 26, 10, CAVE_MOSS, seed=731 + i, n=2)
        tuft_line(mb, [(-58, 90, 2), (8, 91, 0), (60, 89, 2)], h=11, seed=741)
        for face in (1, -1):
            zf = face * 18.0
            block_grid(mb, -72, 72, 2, 76, 2, zf, 12.0, 'stone', stone,
                       mul_col(stone_d, 0.96), seed=711 + (10 if face < 0 else 0),
                       roundf=0.34, gap=3.2, noise=2.0, cols=3, uv_rows=4, uv_cols=3, seg=2)
            # mossy clumps + a couple of crystals on each face
            leaf_cluster(mb, -58, 34, face * 24.0, 22, 18, 3.2, CAVE_MOSS,
                         seed=751 + face, n=3)
            leaf_cluster(mb, 56, 24, face * 24.0, 18, 16, 3.0, CAVE_MOSS,
                         seed=753 + face, n=3)
            crystal(mb, 40 + (8 if face > 0 else -8), 60, face * 22.0, 4.6, 21,
                    CAVE_CRYSTAL, seed=761 + face, tilt=(0.14 * face, 0.36 * face))
            crystal(mb, -38 + (8 if face > 0 else -8), 62, face * 22.0, 3.8, 17,
                    CAVE_CRYSTAL, seed=763 + face, tilt=(0.14 * face, -0.3 * face))
            hanging_vine(mb, 24, 82, 44, face * 25.0, CAVE_IVY, seed=771 + face, r=3.4)
    elif kind == 'crypt':
        stone = CRYPT_STONE
        stone_d = CRYPT_STONE_DARK
        back_col = mul_col(CRYPT_STONE_DARK, 0.74)
        rbox(mb, 0, 46, 0, W, 84, 36, 'stone_pale', back_col, {
            'round': 0.1, 'seg': 2, 'seed': 801, 'col_top': mul_col(back_col, 1.06),
            'col_bot': mul_col(back_col, 0.9)})
        rbox(mb, 0, 85, 0, W + 2, 9, 38, 'stone_pale', CRYPT_STONE_PALE, {
            'round': 0.2, 'seg': 1, 'seed': 821,
            'col_top': mul_col(CRYPT_STONE_PALE, 1.04), 'col_bot': mul_col(stone_d, 0.95)})
        for face in (1, -1):
            zf = face * 18.0
            block_grid(mb, -72, 72, 2, 76, 2, zf, 12.0, 'stone_pale', stone,
                       mul_col(stone_d, 0.96), seed=811 + (10 if face < 0 else 0),
                       roundf=0.22, gap=2.2, cols=3, uv_rows=4, uv_cols=3, seg=1)
            rbox(mb, 0, 89.5, face * 18.5, W - 8, 4, 6, 'gold', CRYPT_GOLD, {'round': 0.3, 'seg': 1})
            for sx in (-62, 62):
                rbox(mb, sx, 46, face * 20.5, 20, 78, 12, 'stone_pale',
                     mul_col(CRYPT_STONE, 0.96), {'round': 0.22, 'seg': 1,
                                                   'uv_rect': block_rect(1, 2)})
                rbox(mb, sx, 46, face * 21.5, 22, 8, 12, 'gold', CRYPT_GOLD, {'round': 0.26, 'seg': 1})
            # rune tablet at the center of each face
            rbox(mb, 0, 46, face * 21.5, 52, 46, 8, 'stone', mul_col(CRYPT_STONE_DARK, 0.94), {
                'round': 0.18, 'seg': 1, 'uv_rect': block_rect(1, 1)})
            for i, gx in enumerate((-14, 14)):
                rnd_rune_glyph(mb, gx, 50, face * 25.0, 16, 22, CRYPT_RUNE, 831 + i + face,
                               depth=1.8, cell='paint')
                rnd_rune_glyph(mb, gx, 34, face * 25.0, 14, 18, CRYPT_RUNE, 835 + i + face,
                               depth=1.8, cell='paint')
            studs(mb, [(-46, 68, face * 26), (46, 68, face * 26), (0, 22, face * 26),
                       (-30, 46, face * 24.5), (30, 46, face * 24.5)],
                  r=2.0, cell='gold', col=CRYPT_GOLD, seed=841 + face)
            crystal(mb, -42, 60, face * 21.0, 3.4, 18, CRYPT_CRYSTAL, seed=851 + face,
                    tilt=(0.12 * face, 0.3 * face))
            leaf_cluster(mb, 60, 18, face * 22.0, 16, 13, 3.0, CAVE_MOSS, seed=861 + face, n=2)
    else:
        stone = MINE_STONE
        stone_d = MINE_STONE_DARK
        back_col = mul_col(MINE_STONE_DARK, 0.68)
        rbox(mb, 0, 46, 0, W, 84, 36, 'stone', back_col, {
            'round': 0.1, 'seg': 2, 'noise': 0.8, 'seed': 901, 'col_top': mul_col(back_col, 1.05),
            'col_bot': mul_col(back_col, 0.9)})
        rbox(mb, 0, 85, 0, W + 2, 9, 38, 'wood', mul_col(MINE_TIMBER, 0.9), {
            'round': 0.2, 'seg': 1, 'seed': 921, 'uv_rect': block_rect(1, 1),
            'col_top': mul_col(MINE_TIMBER, 1.04), 'col_bot': mul_col(MINE_TIMBER, 0.8)})
        for face in (1, -1):
            zf = face * 18.0
            block_grid(mb, -72, 72, 2, 76, 2, zf, 12.0, 'stone', stone,
                       mul_col(stone_d, 0.95), seed=911 + (10 if face < 0 else 0),
                       roundf=0.25, gap=2.2, cols=3, uv_rows=4, uv_cols=3, seg=1)
            for sx in (-62, 62):
                rbox(mb, sx, 45, face * 20.5, 20, 80, 12, 'wood', MINE_TIMBER, {
                    'round': 0.22, 'seg': 1, 'uv_rect': block_rect(1, 0)})
                rbox(mb, sx, 80, face * 21.0, 23, 8, 13, 'iron', IRON_DARK_TINT, {'round': 0.26, 'seg': 1})
                studs(mb, [(sx, 80, face * 28)], r=2.2, cell='iron', col=IRON_TINT, seed=931 + face)
            rbox(mb, 0, 48, face * 22.0, 50, 14, 8, 'iron', IRON_DARK_TINT, {'round': 0.22, 'seg': 1})
            rbox(mb, 0, 40, face * 22.5, 34, 4, 6, 'wood', mul_col(MINE_TIMBER, 0.92), {'round': 0.3, 'seg': 1})
            studs(mb, [(-20, 48, face * 27), (20, 48, face * 27)], r=2.2, cell='iron',
                  col=IRON_TINT, seed=941 + face)
            rock_blob(mb, -6, 20, face * 22.0, 16, 10, 5, mul_col(MINE_STONE, 0.9),
                      seed=951 + face, cell='stone_dark')
            crystal(mb, -26, 22, face * 23.0, 4.2, 22, MINE_EMBER_CRYSTAL, seed=961 + face,
                    tilt=(0.14 * face, 0.38 * face))
            crystal(mb, 34, 56, face * 22.0, 3.6, 18, MINE_EMBER_CRYSTAL, seed=963 + face,
                    tilt=(0.14 * face, -0.34 * face))
            ball(mb, 8, 24, face * 26.5, 2.8, 2.2, 2.0, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
        tuft_line(mb, [(-64, 91, 3), (-12, 92, 1), (40, 90, 3), (64, 88, 1)],
                  h=10, seed=971)
    mb.meta.update({'front_z': 26.0, 'half_depth': 23.0, 'half_width': 75.0,
                    'height': 94.0, 'kind': kind, 'detail_both_sides': True})
    return mb


# =====================================================================
#  PARAPET WALLS (170 x ~84 x 46, crenellated, detailed front + back)
# =====================================================================
def build_wall_parapet(kind):
    mb = MB()
    W = 170.0
    if kind == 'cave':
        stone = CAVE_STONE
        stone_d = CAVE_STONE_DARK
        back_col = mul_col(CAVE_STONE_DARK, 0.66)
    elif kind == 'crypt':
        stone = CRYPT_STONE
        stone_d = CRYPT_STONE_DARK
        back_col = mul_col(CRYPT_STONE_DARK, 0.74)
    else:
        stone = MINE_STONE
        stone_d = MINE_STONE_DARK
        back_col = mul_col(MINE_STONE_DARK, 0.68)
    cell = 'stone_dark' if kind == 'cave' else ('stone_pale' if kind == 'crypt' else 'stone')
    base_cell = 'stone_pale' if kind == 'crypt' else 'stone'
    rbox(mb, 0, 34, 0, W, 62, 34, cell, back_col, {
        'round': 0.12, 'seg': 2, 'noise': 1.6 if kind == 'cave' else 0.6,
        'seed': 1001 + KIND_ID[kind] * 11, 'col_top': mul_col(back_col, 1.08),
        'col_bot': mul_col(back_col, 0.9)})
    # top sill + merlons (single, shared between faces)
    rbox(mb, 0, 64, 0, W + 2, 9, 38, base_cell, mul_col(stone, 0.96), {
        'round': 0.18, 'seg': 1, 'seed': 1021 + KIND_ID[kind],
        'col_top': mul_col(stone, 1.03), 'col_bot': mul_col(stone_d, 0.95)})
    for i, mx in enumerate((-66, -22, 22, 66)):
        mh = 16 + 4 * hsh(1031 + i, 2)
        rbox(mb, mx, 68.5 + mh * 0.5, 0, 26, mh, 38, base_cell, vary(stone, 1041 + i, 0.04), {
            'round': 0.2, 'seg': 1, 'col_top': mul_col(stone, 1.04),
            'col_bot': mul_col(stone_d, 0.96)})
        if kind == 'crypt':
            for face in (1, -1):
                rbox(mb, mx, 68.5 + mh - 2.5, face * 16.5, 28, 5, 12, 'gold', CRYPT_GOLD, {
                    'round': 0.28, 'seg': 1})
        elif kind == 'mine':
            for face in (1, -1):
                rbox(mb, mx, 68.5 + mh - 2, face * 16.5, 28, 4, 14, 'iron', IRON_DARK_TINT, {
                    'round': 0.28, 'seg': 1})
        else:
            moss_patch(mb, mx, 68.5 + mh, 0, 20, 12, CAVE_MOSS, seed=1051 + i, n=2)
            tuft(mb, mx + 4, 68.5 + mh, 0, h=9, seed=1055 + i, blades=3)
    for face in (1, -1):
        zf = face * 17.0
        block_grid(mb, -82, 82, 2, 60, 2, zf, 11.0, base_cell, stone,
                   mul_col(stone_d, 0.95), seed=1011 + (20 if face < 0 else 0),
                   roundf=0.28 if kind == 'cave' else 0.22, gap=2.6,
                   noise=1.4 if kind == 'cave' else 0.0, cols=3, uv_rows=4, uv_cols=3, seg=2)
        # decoration on both faces
        if kind == 'cave':
            for i, mx in enumerate((-60, 0, 60)):
                leaf_cluster(mb, mx, 26, face * 22.5, 20, 16, 3.0, CAVE_MOSS,
                             seed=1061 + i + face, n=3)
            tuft_line(mb, [(-58, 62, face * 20), (-6, 62, face * 20), (56, 62, face * 20)],
                      h=10, seed=1071 + face)
            hanging_vine(mb, -44, 62, 34, face * 24.0, CAVE_IVY, seed=1081 + face, r=3.0)
            crystal(mb, 44, 52, face * 20.5, 3.4, 18, CAVE_CRYSTAL, seed=1091 + face, tilt=(0.12, 0.32))
        elif kind == 'crypt':
            rbox(mb, 0, 32, face * 22.0, 64, 28, 7, 'stone', mul_col(CRYPT_STONE_DARK, 0.94), {
                'round': 0.16, 'seg': 1, 'uv_rect': block_rect(1, 1)})
            rnd_rune_glyph(mb, -14, 35, face * 24.5, 14, 19, CRYPT_RUNE, 1101 + face, depth=1.8, cell='paint')
            rnd_rune_glyph(mb, 14, 35, face * 24.5, 14, 19, CRYPT_RUNE, 1103 + face, depth=1.8, cell='paint')
            studs(mb, [(-30, 46, face * 26), (30, 46, face * 26)], r=2.0, cell='gold',
                  col=CRYPT_GOLD, seed=1105 + face)
            rbox(mb, 0, 48, face * 21.0, 84, 4, 10, 'gold', mul_col(CRYPT_GOLD, 0.94), {'round': 0.3, 'seg': 1})
            leaf_cluster(mb, -68, 16, face * 21.0, 14, 12, 2.6, CAVE_MOSS, seed=1111 + face, n=2)
        else:
            for sx in (-52, 52):
                rbox(mb, sx, 30, face * 22.0, 16, 44, 10, 'wood', MINE_TIMBER, {
                    'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 0)})
                rbox(mb, sx, 44, face * 22.5, 19, 7, 11, 'iron', IRON_DARK_TINT, {'round': 0.28, 'seg': 1})
                studs(mb, [(sx, 44, face * 29)], r=2.1, cell='iron', col=IRON_TINT, seed=1121 + face + sx)
            rock_blob(mb, 0, 26, face * 21.5, 18, 13, 5, mul_col(MINE_STONE, 0.9), seed=1131 + face, cell='stone_dark')
            crystal(mb, -4, 24, face * 23.0, 4.0, 21, MINE_EMBER_CRYSTAL, seed=1133 + face, tilt=(0.14, 0.34))
            ball(mb, 12, 34, face * 25.0, 2.6, 2.2, 1.8, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
            tuft_line(mb, [(-70, 66, 0), (0, 67, 0), (70, 65, 0)], h=9, seed=1141 + face)
    mb.meta.update({'front_z': 28.0, 'half_depth': 23.0, 'half_width': 85.0,
                    'height': 92.0, 'kind': kind, 'detail_both_sides': True})
    return mb


# =====================================================================
#  CORNER BUTTRESSES (100 x ~290 x 64)
# =====================================================================
def build_corner(kind):
    mb = MB()
    if kind == 'cave':
        stone = CAVE_STONE
        stone_d = CAVE_STONE_DARK
        pale = CAVE_STONE_PALE
        base_col = mul_col(CAVE_STONE_DARK, 0.9)
    elif kind == 'crypt':
        stone = CRYPT_STONE
        stone_d = CRYPT_STONE_DARK
        pale = CRYPT_STONE_PALE
        base_col = CRYPT_STONE
    else:
        stone = MINE_STONE
        stone_d = MINE_STONE_DARK
        pale = MINE_STONE_PALE
        base_col = MINE_STONE

    # stepped base plinth (z ±32, x ±50)
    rbox(mb, 0, 9, 0, 100, 18, 64, 'stone_pale' if kind == 'crypt' else 'stone',
         mul_col(base_col, 0.95), {'round': 0.3, 'seg': 1, 'noise': 1.0 if kind == 'cave' else 0.3,
                                    'seed': 1201 + KIND_ID[kind] * 13,
                                    'col_top': mul_col(base_col, 1.04), 'col_bot': mul_col(base_col, 0.82)})
    rbox(mb, 0, 22, 0, 88, 10, 58, 'stone_pale' if kind == 'crypt' else 'stone',
         mul_col(stone, 0.96), {'round': 0.24, 'seg': 1, 'seed': 1203,
                                 'col_top': mul_col(stone, 1.02), 'col_bot': mul_col(stone_d, 0.94)})

    # stacked square pier blocks from y=27 to 226
    cell = 'stone_pale' if kind == 'crypt' else ('stone_dark' if kind == 'cave' else 'stone')
    rows = [(27, 72, 84, 54, 0.98), (72, 130, 82, 52, 0.99), (130, 182, 82, 52, 1.0), (182, 226, 84, 54, 1.0)]
    for i, (y0, y1, bw, bd, tint) in enumerate(rows):
        cc = mul_col(stone, tint)
        rbox(mb, 0, (y0 + y1) * 0.5, 0, bw, y1 - y0 - 2.0, bd, cell, cc, {
            'round': 0.26, 'seg': 1,
            'noise': 1.6 if kind == 'cave' else 0.2, 'seed': 1211 + i,
            'col_top': mul_col(cc, 1.05), 'col_bot': mul_col(cc, 0.92),
            'uv_rect': block_rect(i, (i + 1) % 3, 4, 3)})
    # capital + cornice
    rbox(mb, 0, 234, 0, 88, 12, 60, 'stone_pale' if kind == 'crypt' else 'stone',
         mul_col(pale, 0.98), {'round': 0.24, 'seg': 1, 'seed': 1231,
                                'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(stone, 0.94)})
    rbox(mb, 0, 242, 0, 92, 8, 62, 'stone_pale' if kind == 'crypt' else 'stone',
         mul_col(stone, 1.0), {'round': 0.24, 'seg': 1, 'seed': 1233,
                                'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(stone_d, 0.96)})
    if kind == 'crypt':
        rbox(mb, 0, 236, 0, 90, 4, 60, 'gold', CRYPT_GOLD, {'round': 0.3, 'seg': 1})
    elif kind == 'mine':
        rbox(mb, 0, 232, 0, 88, 6, 60, 'wood', mul_col(MINE_TIMBER, 0.9), {'round': 0.24, 'seg': 1,
                                                                          'uv_rect': block_rect(1, 1)})

    # ---- front-face (z ~ +26..+31) and top ornament per kind ----
    if kind == 'cave':
        # rocky front: rock lumps + moss + ivy + crystals on top
        rock_blob(mb, 0, 42, 27, 32, 14, 6, mul_col(CAVE_STONE, 0.92), seed=1241, cell='stone_dark')
        rock_blob(mb, -22, 112, 27, 16, 20, 6, mul_col(CAVE_STONE, 0.96), seed=1243, cell='stone_dark')
        rock_blob(mb, 26, 168, 27, 16, 18, 6, mul_col(CAVE_STONE, 0.94), seed=1245, cell='stone_dark')
        leaf_cluster(mb, -10, 26, 28.5, 26, 18, 3.6, CAVE_MOSS, seed=1251, n=4)
        leaf_cluster(mb, 22, 92, 27.5, 20, 16, 3.2, CAVE_MOSS, seed=1253, n=3)
        leaf_cluster(mb, -20, 198, 27.5, 22, 14, 3.0, CAVE_MOSS, seed=1255, n=3)
        hanging_vine(mb, 18, 238, 178, 29.0, CAVE_IVY, seed=1261, r=4.0, wiggle=3.0)
        hanging_vine(mb, -24, 236, 190, 29.0, CAVE_IVY, seed=1263, r=3.6, wiggle=2.6)
        crystal(mb, -30, 180, 24.5, 6.4, 32, CAVE_CRYSTAL, seed=1271, tilt=(0.16, 0.32))
        crystal(mb, 24, 160, 24.5, 5.2, 26, CAVE_CRYSTAL, seed=1273, tilt=(0.16, -0.3))
        crystal(mb, 6, 220, 24.5, 4.2, 22, CAVE_CRYSTAL, seed=1275, tilt=(0.14, 0.2))
        # jagged crest rocks + moss
        for i, (mx, my, mz, rx, ry, rz, sd) in enumerate([
                (-30, 252, 0, 20, 14, 18, 1281), (2, 260, 2, 24, 18, 20, 1283),
                (32, 250, -2, 18, 13, 17, 1285), (0, 276, 0, 14, 12, 14, 1287)]):
            rock_blob(mb, mx, my, mz, rx, ry, rz, mul_col(CAVE_STONE, 0.94), seed=sd,
                      cell='stone_dark', opts={'sides': 9, 'rings': 5})
        for i, mx in enumerate((-28, 4, 32)):
            moss_patch(mb, mx, 272, 0, 18, 12, CAVE_MOSS, seed=1291 + i, n=3)
        tuft_line(mb, [(-36, 270, 2), (0, 288, 0), (36, 266, 2)], h=12, seed=1295)
        rock_blob(mb, -40, 12, 27, 9, 8, 5, mul_col(CAVE_STONE_DARK, 0.96), seed=1297, cell='stone_dark')
        rock_blob(mb, 38, 10, 27, 9, 7, 5, mul_col(CAVE_STONE_DARK, 1.0), seed=1299, cell='stone_dark')
        tuft_line(mb, [(-42, 1, 30), (42, 1, 30)], h=13, seed=1301)
    elif kind == 'crypt':
        # pilaster strips + gold bands + rune tablet + banner
        for sx in (-34, 34):
            rbox(mb, sx, 128, 27.5, 16, 204, 12, 'stone_pale', mul_col(CRYPT_STONE, 0.97), {
                'round': 0.22, 'seg': 1, 'uv_rect': block_rect(1, 2)})
            for sy in (62, 186):
                rbox(mb, sx, sy, 28.0, 19, 7, 13, 'gold', CRYPT_GOLD, {'round': 0.28, 'seg': 1})
        # rune tablet
        rbox(mb, 0, 128, 26.5, 38, 86, 8, 'stone', mul_col(CRYPT_STONE_DARK, 0.94), {
            'round': 0.16, 'seg': 1, 'uv_rect': block_rect(1, 1)})
        for i, gy in enumerate((146, 110)):
            rnd_rune_glyph(mb, 0, gy, 29.5, 20, 26, CRYPT_RUNE, 1311 + i, depth=2.0, cell='paint')
        studs(mb, [(-21, 128, 30), (21, 128, 30), (-21, 170, 30), (21, 170, 30)], r=2.0,
              cell='gold', col=CRYPT_GOLD, seed=1315)
        # hanging violet banner
        rbox(mb, 0, 218, 28.0, 44, 5, 8, 'gold', CRYPT_GOLD, {'round': 0.24, 'seg': 1})
        rbox(mb, 0, 190, 28.0, 32, 54, 4, 'cloth', CRYPT_CLOTH, {
            'round': 0.18, 'seg': 1, 'uv_rect': block_rect(1, 0),
            'col_top': mul_col(CRYPT_CLOTH, 1.06), 'col_bot': mul_col(CRYPT_CLOTH, 0.84)})
        rbox(mb, 0, 164, 30.4, 32, 4, 5, 'gold', CRYPT_GOLD, {'round': 0.3, 'seg': 1})
        ball(mb, 0, 192, 30.8, 5.6, 5.6, 2.4, 'gold', CRYPT_GOLD, {'sides': 8, 'rings': 4})
        pole(mb, (-12, 162, 29.0), (-14, 152, 29.5), 1.8, 0.7, 'gold', CRYPT_GOLD, {'sides': 5, 'rings': 2})
        pole(mb, (12, 162, 29.0), (14, 152, 29.5), 1.8, 0.7, 'gold', CRYPT_GOLD, {'sides': 5, 'rings': 2})
        # top urn / finial with violet crystal
        lathe(mb, 0, 0, [(250, 14, 0.95), (256, 10, 1.0), (262, 12, 1.0), (268, 15, 0.96), (274, 12, 0.9)],
              12, 'gold', CRYPT_GOLD)
        crystal(mb, 0, 270, 0, 5.6, 26, CRYPT_CRYSTAL, seed=1321, tilt=(0.0, 0.0))
        crystal(mb, -24, 100, 24.5, 4.4, 22, CRYPT_CRYSTAL, seed=1323, tilt=(0.14, 0.36))
        crystal(mb, 24, 74, 24.5, 4.2, 20, CRYPT_CRYSTAL, seed=1325, tilt=(0.14, -0.32))
        leaf_cluster(mb, -40, 18, 27.5, 15, 12, 2.8, CAVE_MOSS, seed=1327, n=2)
        leaf_cluster(mb, 40, 20, 27.5, 14, 11, 2.6, CAVE_MOSS, seed=1329, n=2)
    else:
        # timber collars + iron bands + ore crystals + lantern-ish bracket + timber cap
        for sx in (-36, 36):
            rbox(mb, sx, 120, 27.5, 14, 196, 10, 'wood', MINE_TIMBER, {
                'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 0)})
            for sy in (56, 180):
                rbox(mb, sx, sy, 28.0, 17, 7, 11, 'iron', IRON_DARK_TINT, {'round': 0.28, 'seg': 1})
                studs(mb, [(sx, sy, 32)], r=2.0, cell='iron', col=IRON_TINT, seed=1341 + sy + sx)
        rbox(mb, 0, 128, 26.5, 38, 86, 8, 'stone', mul_col(MINE_STONE_DARK, 0.94), {
            'round': 0.16, 'seg': 1, 'uv_rect': block_rect(1, 1)})
        rock_blob(mb, 0, 128, 26.0, 17, 20, 6, mul_col(MINE_STONE, 0.9), seed=1351, cell='stone_dark')
        crystal(mb, -8, 134, 26.5, 5.4, 28, MINE_EMBER_CRYSTAL, seed=1353, tilt=(0.16, 0.36))
        crystal(mb, 9, 118, 26.5, 4.6, 24, MINE_EMBER_CRYSTAL, seed=1355, tilt=(0.16, -0.4))
        for i, (gx, gy) in enumerate([(-12, 148), (10, 142), (0, 108), (-12, 112)]):
            ball(mb, gx, gy, 29.5, 2.8, 2.2, 2.0, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
        # heavy timber cap + iron finial
        rbox(mb, 0, 250, 0, 86, 14, 58, 'wood', mul_col(MINE_TIMBER, 0.9), {
            'round': 0.22, 'seg': 1, 'uv_rect': block_rect(1, 1)})
        rbox(mb, 0, 258, 0, 90, 6, 60, 'wood', mul_col(MINE_TIMBER, 1.0), {'round': 0.3, 'seg': 1})
        rbox(mb, -34, 252, 0, 12, 16, 60, 'iron', IRON_DARK_TINT, {'round': 0.3, 'seg': 1})
        rbox(mb, 34, 252, 0, 12, 16, 60, 'iron', IRON_DARK_TINT, {'round': 0.3, 'seg': 1})
        pole(mb, (0, 261, 0), (0, 282, 0), 4.4, 1.6, 'iron', IRON_DARK_TINT, {'sides': 8, 'rings': 2})
        ball(mb, 0, 284, 0, 5.6, 5.6, 5.6, 'gold', (1.0, 0.86, 0.42), {'sides': 8, 'rings': 4})
        crystal(mb, -22, 34, 25.0, 4.2, 22, MINE_EMBER_CRYSTAL, seed=1361, tilt=(0.16, 0.34))
        rock_blob(mb, -40, 10, 27, 9, 8, 5, mul_col(MINE_STONE_DARK, 0.96), seed=1363, cell='stone_dark')
        rock_blob(mb, 39, 9, 27, 9, 7, 5, mul_col(MINE_STONE_DARK, 1.0), seed=1365, cell='stone_dark')
        tuft_line(mb, [(-42, 1, 30), (42, 1, 30)], h=12, seed=1367)
    mb.meta.update({'front_z': 31.0, 'half_depth': 32.0, 'half_width': 50.0,
                    'height': 290.0, 'kind': kind})
    return mb


# =====================================================================
#  FREE-STANDING PILLARS (footprint radius ~40, height ~315-335)
# =====================================================================
def build_pillar(kind):
    mb = MB()
    if kind == 'cave':
        # rough rock plinth + stone shaft with moss, ivy and green crystals
        lathe(mb, 0, 0, [(0, 37, 0.9), (6, 39, 0.96), (12, 38, 1.0), (18, 30, 1.0)],
              12, 'stone_dark', mul_col(CAVE_STONE_DARK, 0.95))
        lathe(mb, 0, 0, [(18, 28, 0.98), (58, 28, 1.0), (150, 26, 1.0), (238, 27, 0.98), (272, 28, 1.0)],
              12, 'stone', CAVE_STONE, {'uv_rect': block_rect(0, 1)})
        for (lx, ly, lz, rx, ry, rz, sd) in [
                (-16, 34, 13, 11, 9, 9, 2001), (16, 64, -11, 10, 12, 9, 2003),
                (0, 128, 22, 10, 13, 6, 2005), (-10, 208, 14, 9, 11, 8, 2007),
                (12, 244, -12, 9, 10, 8, 2009)]:
            rock_blob(mb, lx, ly, lz, rx, ry, rz, mul_col(CAVE_STONE, 0.94), seed=sd,
                      cell='stone_dark', opts={'sides': 8, 'rings': 4})
        leaf_cluster(mb, -13, 44, 24.5, 20, 16, 3.2, CAVE_MOSS, seed=2011, n=3)
        leaf_cluster(mb, 12, 162, 23.5, 19, 16, 3.0, CAVE_MOSS, seed=2013, n=3)
        leaf_cluster(mb, -4, 252, 23.5, 20, 13, 2.8, CAVE_MOSS, seed=2015, n=3)
        hanging_vine(mb, -10, 270, 208, 24.0, CAVE_IVY, seed=2021, r=4.2, wiggle=3.0)
        hanging_vine(mb, 12, 262, 214, 23.8, CAVE_IVY, seed=2023, r=3.8, wiggle=2.6)
        crystal(mb, 17, 104, 20.0, 5.6, 26, CAVE_CRYSTAL, seed=2031, tilt=(0.18, 0.36))
        crystal(mb, -17, 188, 19.5, 4.8, 22, CAVE_CRYSTAL, seed=2033, tilt=(0.18, -0.34))
        crystal(mb, 3, 270, 19.5, 4.0, 18, CAVE_CRYSTAL, seed=2035, tilt=(0.14, 0.24))
        # capital + crest
        lathe(mb, 0, 0, [(272, 29, 1.0), (282, 35, 1.0), (292, 38, 0.96), (300, 36, 1.0)],
              12, 'stone_dark', CAVE_STONE_PALE)
        rock_blob(mb, 0, 302, 0, 33, 12, 30, mul_col(CAVE_STONE, 0.94), seed=2041,
                  cell='stone_dark', opts={'sides': 9, 'rings': 5})
        rock_blob(mb, 18, 306, 10, 12, 9, 10, mul_col(CAVE_STONE, 0.96), seed=2043, cell='stone_dark')
        rock_blob(mb, -20, 305, -8, 11, 8, 9, mul_col(CAVE_STONE, 0.9), seed=2045, cell='stone_dark')
        moss_patch(mb, 0, 313, 0, 30, 22, CAVE_MOSS, seed=2051, n=4)
        tuft_line(mb, [(-24, 310, 8), (4, 316, 0), (24, 310, 8)], h=11, seed=2053)
        crystal(mb, 6, 308, 0, 4.8, 20, CAVE_CRYSTAL, seed=2055, tilt=(0.1, 0.2))
        for sx, sz in ((-24, 22), (26, 18)):
            tuft(mb, sx, 0, sz, h=13, col=(0.84, 1.0, 0.72), seed=2061 + sx, blades=4)
    elif kind == 'crypt':
        lathe(mb, 0, 0, [(0, 39, 0.9), (4, 40, 0.96), (10, 38, 1.0), (16, 36, 1.0), (22, 30, 0.98)],
              16, 'stone_pale', CRYPT_STONE_DARK)
        lathe(mb, 0, 0, [(22, 30, 0.98), (40, 29, 1.0), (120, 27, 1.0), (220, 27, 1.0), (262, 29, 1.0)],
              16, 'stone_pale', CRYPT_STONE, {'uv_rect': block_rect(0, 1)})
        # fluted ribs around the shaft
        for i in range(8):
            ang = TAU * i / 8
            rx, rz = math.cos(ang) * 28.9, math.sin(ang) * 28.9
            pole(mb, (rx, 26, rz), (rx, 258, rz), 1.8, 1.8, 'stone_pale', CRYPT_STONE_DARK,
                 {'sides': 5, 'rings': 2, 'caps': False})
        ring(mb, 0, 14, 0, 37.0, 2.4, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 20, 'tubes': 6})
        for gy in (44, 96, 224):
            ring(mb, 0, gy, 0, 30.4, 2.4, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 20, 'tubes': 6})
        lathe(mb, 0, 0, [(262, 31, 1.0), (270, 36, 1.0), (282, 39, 0.97), (292, 38, 1.0), (300, 36, 0.98)],
              16, 'stone_pale', CRYPT_STONE_PALE)
        for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
            ball(mb, 28 * math.cos(ang), 288, 28 * math.sin(ang), 5.2, 5.2, 4.0,
                 'gold', CRYPT_GOLD, {'sides': 8, 'rings': 4})
        ball(mb, 0, 164, 27.4, 4.6, 4.6, 2.2, 'gold', CRYPT_GOLD, {'sides': 8, 'rings': 4})
        crystal(mb, 14, 128, 22.5, 4.8, 22, CRYPT_CRYSTAL, seed=2111, tilt=(0.18, 0.38))
        crystal(mb, -16, 192, 21.0, 4.2, 19, CRYPT_CRYSTAL, seed=2113, tilt=(0.18, -0.36))
        lathe(mb, 0, 0, [(298, 12, 0.96), (305, 9, 1.0), (313, 12, 0.98), (318, 15, 0.94)],
              12, 'gold', CRYPT_GOLD)
        crystal(mb, 0, 316, 0, 5.0, 16, CRYPT_CRYSTAL, seed=2121, tilt=(0.0, 0.0))
        leaf_cluster(mb, -30, 14, 22.0, 14, 12, 2.8, CAVE_MOSS, seed=2131, n=2)
        leaf_cluster(mb, 30, 12, 22.0, 14, 12, 2.6, CAVE_MOSS, seed=2133, n=2)
    else:
        lathe(mb, 0, 0, [(0, 38, 0.92), (5, 40, 0.96), (11, 38, 1.0), (17, 30, 0.98)],
              14, 'stone_dark', MINE_STONE_DARK)
        lathe(mb, 0, 0, [(17, 28, 0.98), (60, 28, 1.0), (150, 26, 1.0), (240, 27, 0.98), (272, 28, 1.0)],
              14, 'stone', MINE_STONE, {'uv_rect': block_rect(0, 1)})
        for gy in (36, 96, 218, 264):
            ring(mb, 0, gy, 0, 29.4, 2.4, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 18, 'tubes': 6})
        studs_ring(mb, 0, 36, 0, 31.2, 6, r=2.2, cell='iron', col=IRON_TINT, seed=2201)
        studs_ring(mb, 0, 96, 0, 31.2, 6, r=2.2, cell='iron', col=IRON_TINT, seed=2203)
        # timber collar frames on the front
        for cy in (90, 238):
            rbox(mb, 0, cy, 27.0, 62, 12, 12, 'wood', MINE_TIMBER, {
                'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 0)})
            for sx in (-25, 25):
                rbox(mb, sx, cy, 28.0, 11, 15, 13, 'iron', IRON_DARK_TINT, {'round': 0.28, 'seg': 1})
                studs(mb, [(sx, cy, 34.5)], r=2.0, cell='iron', col=IRON_TINT, seed=2211 + cy + sx)
        crystal(mb, 16, 128, 20.5, 5.4, 26, MINE_EMBER_CRYSTAL, seed=2221, tilt=(0.18, 0.36))
        crystal(mb, -16, 182, 20.0, 4.6, 22, MINE_EMBER_CRYSTAL, seed=2223, tilt=(0.18, -0.34))
        crystal(mb, 4, 252, 19.0, 4.0, 18, MINE_EMBER_CRYSTAL, seed=2225, tilt=(0.14, 0.24))
        for (gx, gy) in ((10, 160), (-10, 210), (0, 70)):
            ball(mb, gx, gy, 26.6, 3.0, 2.4, 2.2, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
        lathe(mb, 0, 0, [(272, 29, 1.0), (280, 34, 1.0), (290, 38, 0.96), (300, 36, 1.0)],
              14, 'stone', MINE_STONE_PALE)
        rbox(mb, 0, 306, 0, 76, 10, 54, 'wood', MINE_TIMBER, {
            'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 1)})
        for sx in (-31, 31):
            rbox(mb, sx, 306, 0, 12, 12, 56, 'iron', IRON_DARK_TINT, {'round': 0.3, 'seg': 1})
        pole(mb, (0, 311, 0), (0, 322, 0), 3.4, 1.4, 'iron', IRON_DARK_TINT, {'sides': 8, 'rings': 2})
        ball(mb, 0, 323, 0, 6.2, 6.2, 6.2, 'gold', (1.0, 0.86, 0.42), {'sides': 9, 'rings': 5})
        rock_blob(mb, -24, 10, 20, 9, 7, 5, mul_col(MINE_STONE_DARK, 0.96), seed=2241, cell='stone_dark')
        rock_blob(mb, 24, 9, 20, 9, 7, 5, mul_col(MINE_STONE_DARK, 1.0), seed=2243, cell='stone_dark')
        tuft_line(mb, [(-26, 0, 24), (26, 0, 22)], h=12, seed=2251)
    mb.meta.update({'footprint_r': 40.0, 'height': 335.0 if kind == 'cave' else (330.0 if kind == 'mine' else 334.0),
                    'kind': kind})
    return mb


# =====================================================================
#  DOORWAY ARCHES (pillars at x=±120, semicircular arch R=110, spring y=155)
# =====================================================================
def build_arch_doorway(kind):
    mb = MB()
    y_s = 155.0
    R = 110.0
    if kind == 'cave':
        stone = CAVE_STONE
        stone_d = CAVE_STONE_DARK
        pale = CAVE_STONE_PALE
        for sx in (-120, 120):
            rbox(mb, sx, 6, 0, 58, 12, 50, 'stone_dark', mul_col(stone_d, 0.98), {
                'round': 0.32, 'seg': 2, 'noise': 1.3, 'seed': 2301 + sx,
                'col_top': mul_col(stone, 0.98), 'col_bot': mul_col(stone_d, 0.82)})
            lathe(mb, sx, 0, [(10, 24, 0.96), (40, 24, 1.0), (110, 22, 1.0), (138, 24, 1.0), (148, 25, 1.0)],
                  12, 'stone', stone, {'uv_rect': block_rect(0, 1)})
            for (ox, oy, oz, rx, ry, rz, sd) in [
                    (-9, 30, 10, 8, 7, 6, 2311), (8, 66, -9, 7, 9, 6, 2313),
                    (-7, 116, 9, 6, 8, 5, 2315)]:
                rock_blob(mb, sx + ox, oy, oz, rx, ry, rz, mul_col(stone, 0.94),
                          seed=sd + sx, cell='stone_dark', opts={'sides': 8, 'rings': 4})
            leaf_cluster(mb, sx - 6, 28, 22.0, 17, 14, 2.8, CAVE_MOSS, seed=2321 + sx, n=3)
            leaf_cluster(mb, sx + 6, 110, 21.0, 16, 14, 2.6, CAVE_MOSS, seed=2323 + sx, n=2)
            hanging_vine(mb, sx + 4, 147, 104, 22.2, CAVE_IVY, seed=2331 + sx, r=3.6, wiggle=2.6)
            crystal(mb, sx + 10, 84, 17.0, 4.4, 20, CAVE_CRYSTAL, seed=2341 + sx,
                    tilt=(0.18, 0.3 if sx > 0 else -0.3))
            crystal(mb, sx - 10, 128, 16.5, 3.6, 16, CAVE_CRYSTAL, seed=2343 + sx,
                    tilt=(0.16, 0.24 if sx < 0 else -0.24))
            lathe(mb, sx, 0, [(148, 26, 0.98), (152, 31, 1.0), (160, 30, 0.96), (166, 27, 1.0)],
                  12, 'stone_dark', pale)
            moss_patch(mb, sx, 163, 0, 22, 16, CAVE_MOSS, seed=2351 + sx, n=3)
            tuft_line(mb, [(sx - 18, 166, 4), (sx + 16, 165, 2)], h=9, seed=2353 + sx)
        arch_blocks(mb, y_s, R, 0, 'stone', stone, seed=2401, w=34, h=27, depth=26,
                    roundf=0.34, noise=1.4, n=10)
        keystone(mb, y_s, R, 0, 'stone_dark', pale, w=42, h=40, depth=30, roundf=0.32, noise=1.4)
        # mossy cushions + ivy + crystals along the arch
        arch_pts = [(100.5, 155.0 + 110 * 0.4226, 212.4), (64.3, 155.0 + 110 * 0.824, 248.4),
                    (0.0, 155.0 + 110 + 19.0, 285.4), (-64.3, 248.4, 248.4), (-100.5, 212.4, 212.4)]
        for i, (mx, my, mz) in enumerate([(63, 251, 6), (-63, 251, 6), (0, 280, 6),
                                          (100, 213, 6), (-100, 213, 6)]):
            leaf_cluster(mb, mx, my, mz, 24, 16, 4.0, CAVE_MOSS, seed=2411 + i, n=3)
        tuft_line(mb, [(-92, 216, 4), (-52, 260, 4), (0, 290, 2), (52, 260, 4), (92, 216, 4)],
                  h=10, seed=2421)
        hanging_vine(mb, -44, 280, 214, 14.5, CAVE_IVY, seed=2431, r=3.8, wiggle=2.6)
        hanging_vine(mb, 42, 280, 222, 14.5, CAVE_IVY, seed=2433, r=3.6, wiggle=2.4)
        crystal(mb, 77, 234, 13.0, 4.8, 22, CAVE_CRYSTAL, seed=2441, tilt=(0.2, 0.4))
        crystal(mb, -77, 234, 13.0, 4.8, 22, CAVE_CRYSTAL, seed=2443, tilt=(0.2, -0.4))
        crystal(mb, 0, 288, 0, 5.4, 22, CAVE_CRYSTAL, seed=2445, tilt=(0.08, 0.0))
    elif kind == 'crypt':
        stone = CRYPT_STONE
        stone_d = CRYPT_STONE_DARK
        pale = CRYPT_STONE_PALE
        for sx in (-120, 120):
            lathe(mb, sx, 0, [(0, 29, 0.9), (3, 29, 0.96), (9, 27, 1.0), (15, 24, 0.98)],
                  16, 'stone_pale', stone_d)
            lathe(mb, sx, 0, [(14, 24, 0.98), (30, 24, 1.0), (110, 22, 1.0), (136, 24, 1.0), (147, 25, 1.0)],
                  16, 'stone_pale', stone, {'uv_rect': block_rect(0, 1)})
            ring(mb, sx, 34, 0, 25.4, 2.0, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 16, 'tubes': 5})
            ring(mb, sx, 104, 0, 25.4, 2.0, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 16, 'tubes': 5})
            # small rune tablet on the front of each pillar
            rbox(mb, sx, 92, 21.0, 20, 38, 5, 'stone', mul_col(stone_d, 0.94), {
                'round': 0.2, 'seg': 1, 'uv_rect': block_rect(1, 1)})
            rnd_rune_glyph(mb, sx, 96, 24.0, 12, 20, CRYPT_RUNE, 2501 + sx, depth=1.6, cell='paint')
            studs(mb, [(sx - 6, 116, 24.4), (sx + 6, 116, 24.4), (sx - 6, 70, 24.4), (sx + 6, 70, 24.4)],
                  r=1.8, cell='gold', col=CRYPT_GOLD, seed=2503 + sx)
            crystal(mb, sx + 10, 118, 18.0, 4.0, 18, CRYPT_CRYSTAL, seed=2511 + sx,
                    tilt=(0.16, 0.28 if sx > 0 else -0.28))
            lathe(mb, sx, 0, [(147, 26, 0.98), (152, 31, 1.0), (161, 30, 0.96), (168, 25, 1.0)],
                  16, 'stone_pale', pale)
            ring(mb, sx, 156, 0, 29.0, 2.0, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 16, 'tubes': 5})
            for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
                ball(mb, sx + 23 * math.cos(ang), 158, 23 * math.sin(ang), 3.6, 3.6, 3.2,
                     'gold', CRYPT_GOLD, {'sides': 7, 'rings': 3})
            leaf_cluster(mb, sx - 20, 16, 21.5, 14, 12, 2.8, CAVE_MOSS, seed=2521 + sx, n=2)
        arch_blocks(mb, y_s, R, 0, 'stone_pale', stone, seed=2601, w=34, h=27, depth=26,
                    roundf=0.22, noise=0.0, n=10)
        keystone(mb, y_s, R, 0, 'stone_pale', pale, w=42, h=40, depth=30, roundf=0.24, noise=0.0)
        rnd_rune_glyph(mb, 0, 268, 15.6, 22, 28, CRYPT_RUNE, 2611, depth=2.2, cell='paint')
        studs(mb, [(-15, 278, 15.8), (15, 278, 15.8), (-15, 254, 15.8), (15, 254, 15.8)],
              r=2.2, cell='gold', col=CRYPT_GOLD, seed=2613)
        arc_tube(mb, y_s, R, 15.0, 2.2, 'gold', CRYPT_GOLD, segs=24, sides=6)
        arc_tube(mb, y_s, R, -15.0, 2.2, 'gold', CRYPT_GOLD, segs=24, sides=6)
        for i, (ox, oy) in enumerate([(76, 233), (-76, 233), (40, 266), (-40, 266)]):
            crystal(mb, ox, oy, 13.0, 3.6, 16, CRYPT_CRYSTAL, seed=2621 + i,
                    tilt=(0.12, 0.3 if ox > 0 else -0.3))
        leaf_cluster(mb, -96, 214, 10.0, 20, 14, 3.2, CAVE_MOSS, seed=2631, n=2)
        leaf_cluster(mb, 96, 214, 10.0, 20, 14, 3.2, CAVE_MOSS, seed=2633, n=2)
    else:
        stone = MINE_STONE
        stone_d = MINE_STONE_DARK
        pale = MINE_STONE_PALE
        for sx in (-120, 120):
            rbox(mb, sx, 6, 0, 56, 12, 48, 'stone', mul_col(stone_d, 0.98), {
                'round': 0.28, 'seg': 1, 'seed': 2701 + sx, 'uv_rect': block_rect(2, 1),
                'col_top': mul_col(stone, 0.98), 'col_bot': mul_col(stone_d, 0.82)})
            lathe(mb, sx, 0, [(10, 24, 0.96), (40, 24, 1.0), (110, 22, 1.0), (136, 24, 1.0), (146, 25, 1.0)],
                  14, 'stone', stone, {'uv_rect': block_rect(0, 1)})
            ring(mb, sx, 36, 0, 25.6, 2.2, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 16, 'tubes': 5})
            ring(mb, sx, 98, 0, 25.6, 2.2, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 16, 'tubes': 5})
            rbox(mb, sx, 120, 20.5, 44, 11, 10, 'wood', MINE_TIMBER, {
                'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 0)})
            for ex in (-17, 17):
                rbox(mb, sx + ex, 120, 21.0, 9, 13, 11, 'iron', IRON_DARK_TINT, {'round': 0.28, 'seg': 1})
                studs(mb, [(sx + ex, 120, 28)], r=1.9, cell='iron', col=IRON_TINT, seed=2711 + sx + ex)
            crystal(mb, sx + 9, 82, 17.5, 4.6, 21, MINE_EMBER_CRYSTAL, seed=2721 + sx,
                    tilt=(0.18, 0.3 if sx > 0 else -0.3))
            crystal(mb, sx - 9, 122, 17.0, 3.8, 17, MINE_EMBER_CRYSTAL, seed=2723 + sx,
                    tilt=(0.16, 0.24 if sx < 0 else -0.24))
            ball(mb, sx + 12, 56, 23.0, 2.6, 2.2, 2.0, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
            lathe(mb, sx, 0, [(146, 26, 0.98), (151, 31, 1.0), (159, 30, 0.96), (165, 26, 1.0)],
                  14, 'stone', pale)
            rbox(mb, sx, 162, 0, 52, 10, 44, 'wood', MINE_TIMBER, {
                'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 1)})
            rock_blob(mb, sx - 26, 8, 18, 8, 6, 5, mul_col(stone_d, 0.96), seed=2731 + sx, cell='stone_dark')
            tuft_line(mb, [(sx - 14, 0, 22), (sx + 16, 0, 18)], h=10, seed=2733 + sx)
        arch_blocks(mb, y_s, R, 0, 'stone', stone, seed=2801, w=34, h=27, depth=26,
                    roundf=0.26, noise=0.8, n=10)
        keystone(mb, y_s, R, 0, 'stone', pale, w=42, h=40, depth=30, roundf=0.26, noise=0.6)
        arc_tube(mb, y_s, R, 15.0, 2.2, 'iron', IRON_DARK_TINT, segs=24, sides=6)
        arc_tube(mb, y_s, R, -15.0, 2.2, 'iron', IRON_DARK_TINT, segs=24, sides=6)
        for i, (ox, oy, tx, tz) in enumerate([(77, 233, 0.2, 0.36), (-77, 233, 0.2, -0.36),
                                              (40, 266, 0.16, 0.24), (-40, 266, 0.16, -0.24)]):
            crystal(mb, ox, oy, 12.5, 4.2, 20, MINE_EMBER_CRYSTAL, seed=2811 + i, tilt=(tx, tz))
        crystal(mb, 0, 288, 0, 5.0, 22, MINE_EMBER_CRYSTAL, seed=2821, tilt=(0.1, 0.0))
        for i, (gx, gy) in enumerate([(-15, 278), (15, 278), (0, 262)]):
            ball(mb, gx, gy, 15.8, 2.4, 2.0, 1.8, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
        leaf_cluster(mb, 96, 214, 10.5, 18, 12, 3.0, CAVE_MOSS, seed=2831, n=2)
    mb.meta.update({'pillar_x': 120.0, 'half_width': 149.0, 'half_depth': 20.0,
                    'arch_top': 286.5, 'height': 310.0 if kind == 'cave' else (286.5 if kind == 'crypt' else 310.0),
                    'kind': kind})
    return mb


# =====================================================================
#  EXIT GATE ARCH (twin posts at x=±160 + low threshold sill, no crown)
# =====================================================================
def build_arch_exit(kind):
    mb = MB()
    if kind == 'cave':
        stone = CAVE_STONE
        stone_d = CAVE_STONE_DARK
        pale = CAVE_STONE_PALE
    elif kind == 'crypt':
        stone = CRYPT_STONE
        stone_d = CRYPT_STONE_DARK
        pale = CRYPT_STONE_PALE
    else:
        stone = MINE_STONE
        stone_d = MINE_STONE_DARK
        pale = MINE_STONE_PALE

    # low threshold sill across the gap (8 high, no collider in world)
    sill_cell = 'stone_pale' if kind == 'crypt' else 'stone'
    rbox(mb, 0, 4, 0, 296, 8, 40, sill_cell, mul_col(stone, 0.94), {
        'round': 0.28, 'seg': 1, 'seed': 2901 + KIND_ID[kind] * 7,
        'col_top': mul_col(stone, 1.02), 'col_bot': mul_col(stone_d, 0.9)})
    if kind == 'crypt':
        rbox(mb, 0, 8.2, 12, 240, 2.4, 6, 'gold', CRYPT_GOLD, {'round': 0.4, 'seg': 1})
    elif kind == 'mine':
        rbox(mb, 0, 8.2, 12, 240, 2.4, 6, 'iron', IRON_DARK_TINT, {'round': 0.4, 'seg': 1})
    else:
        for i, mx in enumerate((-112, -56, 56, 112)):
            moss_patch(mb, mx, 8, 8, 18, 10, CAVE_MOSS, seed=2911 + i, n=2)

    for sx in (-160, 160):
        side = 1 if sx > 0 else -1
        # outer buttress wing (merges visually into the parapet ends)
        rbox(mb, sx + side * 24, 30, 0, 26, 60, 42, 'stone_dark' if kind == 'cave' else sill_cell,
             mul_col(stone, 0.94), {'round': 0.28, 'seg': 1,
                                    'noise': 1.2 if kind == 'cave' else 0.2, 'seed': 2921 + sx,
                                    'col_top': mul_col(stone, 1.02), 'col_bot': mul_col(stone_d, 0.9)})
        rbox(mb, sx + side * 24, 63, 0, 30, 8, 44, 'stone_dark' if kind == 'cave' else sill_cell,
             mul_col(pale, 0.98), {'round': 0.26, 'seg': 1, 'seed': 2923 + sx,
                                   'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(stone, 0.95)})
        # post plinth
        rbox(mb, sx, 7, 0, 56, 14, 48, 'stone_pale' if kind == 'crypt' else 'stone',
             mul_col(stone_d, 0.94) if kind != 'crypt' else stone_d, {
             'round': 0.3, 'seg': 1, 'noise': 1.0 if kind == 'cave' else 0.2, 'seed': 2931 + sx,
             'col_top': mul_col(stone, 1.0), 'col_bot': mul_col(stone_d, 0.8)})
        # shaft
        lathe(mb, sx, 0, [(13, 24, 0.96), (30, 25, 1.0), (80, 23, 1.0), (142, 23, 1.0), (156, 25, 1.0)],
              12 if kind != 'crypt' else 16,
              'stone_pale' if kind == 'crypt' else 'stone', stone, {'uv_rect': block_rect(0, 1)})
        # capital
        lathe(mb, sx, 0, [(156, 27, 0.98), (161, 31, 1.0), (169, 30, 0.96), (176, 26, 1.0)],
              12 if kind != 'crypt' else 16,
              'stone_pale' if kind == 'crypt' else 'stone', pale)

        if kind == 'cave':
            rock_blob(mb, sx - 9, 34, 11, 9, 8, 7, mul_col(stone, 0.94), seed=2941 + sx, cell='stone_dark')
            rock_blob(mb, sx + 9, 96, 10, 8, 10, 6, mul_col(stone, 0.94), seed=2943 + sx, cell='stone_dark')
            leaf_cluster(mb, sx - 7, 26, 22.0, 18, 15, 3.0, CAVE_MOSS, seed=2951 + sx, n=3)
            leaf_cluster(mb, sx + 6, 116, 21.0, 17, 14, 2.8, CAVE_MOSS, seed=2953 + sx, n=2)
            hanging_vine(mb, sx + 4, 154, 108, 22.0, CAVE_IVY, seed=2961 + sx, r=3.6, wiggle=2.6)
            crystal(mb, sx + 8, 76, 17.5, 4.4, 20, CAVE_CRYSTAL, seed=2971 + sx, tilt=(0.18, 0.3 * side))
            crystal(mb, sx - 8, 128, 17.0, 3.6, 16, CAVE_CRYSTAL, seed=2973 + sx, tilt=(0.16, -0.24 * side))
            moss_patch(mb, sx, 173, 0, 22, 16, CAVE_MOSS, seed=2981 + sx, n=3)
            rock_blob(mb, sx, 180, 0, 26, 12, 24, mul_col(stone, 0.96), seed=2983 + sx, cell='stone_dark')
            crystal(mb, sx, 184, 0, 5.0, 26, CAVE_CRYSTAL, seed=2985 + sx, tilt=(0.1, 0.0))
            tuft_line(mb, [(sx - 18, 176, 6), (sx + 16, 174, 4)], h=10, seed=2987 + sx)
            rock_blob(mb, sx + side * 24, 60, 14, 10, 8, 6, mul_col(stone, 0.92), seed=2991 + sx, cell='stone_dark')
            tuft_line(mb, [(sx + side * 24, 60, 16), (sx + side * 30, 66, 6)], h=10, seed=2993 + sx)
        elif kind == 'crypt':
            ring(mb, sx, 34, 0, 26.4, 2.2, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 16, 'tubes': 5})
            ring(mb, sx, 108, 0, 26.4, 2.2, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 16, 'tubes': 5})
            rbox(mb, sx, 86, 21.5, 22, 44, 6, 'stone', mul_col(stone_d, 0.94), {
                'round': 0.18, 'seg': 1, 'uv_rect': block_rect(1, 1)})
            rnd_rune_glyph(mb, sx, 90, 24.6, 14, 24, CRYPT_RUNE, 3001 + sx, depth=1.8, cell='paint')
            rnd_rune_glyph(mb, sx, 72, 24.6, 12, 16, CRYPT_RUNE, 3003 + sx, depth=1.8, cell='paint')
            studs(mb, [(sx - 7, 106, 25), (sx + 7, 106, 25), (sx - 7, 60, 25), (sx + 7, 60, 25)],
                  r=1.8, cell='gold', col=CRYPT_GOLD, seed=3005 + sx)
            crystal(mb, sx + 9, 132, 18.0, 4.0, 18, CRYPT_CRYSTAL, seed=3011 + sx, tilt=(0.16, 0.28 * side))
            ring(mb, sx, 162, 0, 28.6, 2.0, (0, 1, 0), 'gold', CRYPT_GOLD, {'segs': 16, 'tubes': 5})
            for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
                ball(mb, sx + 23 * math.cos(ang), 164, 23 * math.sin(ang), 3.6, 3.6, 3.2,
                     'gold', CRYPT_GOLD, {'sides': 7, 'rings': 3})
            lathe(mb, sx, 0, [(174, 13, 0.96), (181, 9, 1.0), (189, 12, 0.98), (194, 15, 0.94)],
                  12, 'gold', CRYPT_GOLD)
            crystal(mb, sx, 192, 0, 5.2, 18, CRYPT_CRYSTAL, seed=3021 + sx, tilt=(0.06, 0.0))
            rbox(mb, sx + side * 24, 66, 18, 22, 4, 8, 'gold', CRYPT_GOLD, {'round': 0.32, 'seg': 1})
            rnd_rune_glyph(mb, sx + side * 24, 38, 22.5, 12, 16, CRYPT_RUNE, 3031 + sx, depth=1.8, cell='paint')
            leaf_cluster(mb, sx - 20, 16, 21.5, 14, 12, 2.6, CAVE_MOSS, seed=3033 + sx, n=2)
        else:
            ring(mb, sx, 36, 0, 26.6, 2.2, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 16, 'tubes': 5})
            ring(mb, sx, 102, 0, 26.6, 2.2, (0, 1, 0), 'iron', IRON_DARK_TINT, {'segs': 16, 'tubes': 5})
            rbox(mb, sx, 124, 20.5, 42, 11, 10, 'wood', MINE_TIMBER, {
                'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 0)})
            for ex in (-16, 16):
                rbox(mb, sx + ex, 124, 21.0, 9, 13, 11, 'iron', IRON_DARK_TINT, {'round': 0.28, 'seg': 1})
                studs(mb, [(sx + ex, 124, 28)], r=1.9, cell='iron', col=IRON_TINT, seed=3041 + sx + ex)
            crystal(mb, sx + 9, 80, 17.5, 4.6, 21, MINE_EMBER_CRYSTAL, seed=3051 + sx, tilt=(0.18, 0.3 * side))
            crystal(mb, sx - 8, 126, 17.0, 3.8, 17, MINE_EMBER_CRYSTAL, seed=3053 + sx, tilt=(0.16, -0.24 * side))
            ball(mb, sx + 12, 58, 23.0, 2.6, 2.2, 2.0, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
            rbox(mb, sx, 168, 0, 52, 10, 44, 'wood', MINE_TIMBER, {
                'round': 0.24, 'seg': 1, 'uv_rect': block_rect(1, 1)})
            pole(mb, (sx, 172, 0), (sx, 186, 0), 3.2, 1.4, 'iron', IRON_DARK_TINT, {'sides': 8, 'rings': 2})
            ball(mb, sx, 187, 0, 5.6, 5.6, 5.6, 'gold', (1.0, 0.86, 0.42), {'sides': 8, 'rings': 4})
            rbox(mb, sx + side * 24, 60, 18, 24, 4, 9, 'iron', IRON_DARK_TINT, {'round': 0.32, 'seg': 1})
            rock_blob(mb, sx + side * 24, 8, 20, 8, 6, 5, mul_col(stone_d, 0.96), seed=3061 + sx, cell='stone_dark')
            tuft_line(mb, [(sx - 14, 0, 22), (sx + 16, 0, 18), (sx + side * 24, 20, 20)], h=10, seed=3063 + sx)
    mb.meta.update({'post_x': 160.0, 'half_width': 197.0, 'half_depth': 26.0,
                    'height': 212.0, 'kind': kind})
    return mb


# =====================================================================
#  BRAZIER + CAMPFIRE (shared; instance tinted per dungeon kind)
# =====================================================================
def build_brazier_dungeon():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.98)
    stone_d = mul_col(STONE_DARK_TINT, 0.94)
    # stepped base
    lathe(mb, 0, 0, [(0, 33, 0.92), (5, 34, 0.97), (10, 30, 1.0), (14, 22, 1.0), (18, 17, 0.98)],
          14, 'stone', stone_d)
    studs_ring(mb, 0, 10, 0, 26, 6, r=2.0, cell='iron', col=IRON_DARK_TINT, seed=3101)
    # stem
    lathe(mb, 0, 0, [(18, 12, 0.98), (24, 9, 1.0), (52, 8, 1.0), (76, 9.5, 1.0), (84, 13, 1.0),
                      (88, 18, 1.0), (96, 24, 1.0), (104, 28, 0.98)],
          12, 'iron', mul_col(IRON_TINT, 0.9))
    for gy in (25, 46, 76):
        ring(mb, 0, gy, 0, 11.2, 2.0, (0, 1, 0), 'gold', GOLD_TINT, {'segs': 16, 'tubes': 5})
    ball(mb, 0, 46, 0, 13.5, 8.0, 13.5, 'iron', mul_col(IRON_TINT, 0.85), {'sides': 12, 'rings': 5})
    # bowl
    lathe(mb, 0, 0, [(98, 20, 0.95), (104, 27, 1.0), (112, 33, 0.98), (118, 35, 0.94),
                      (123, 33, 0.98), (126, 28, 0.92), (127, 24, 0.82)],
          18, 'iron', mul_col(IRON_TINT, 0.78), {'uv_rect': block_rect(1, 1)})
    ring(mb, 0, 122, 0, 32.6, 2.6, (0, 1, 0), 'gold', mul_col(GOLD_TINT, 0.86), {'segs': 20, 'tubes': 6})
    for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        ring(mb, 32.5 * math.cos(ang), 122, 32.5 * math.sin(ang), 3.2, 2.2, (0, 1, 0),
             'iron', IRON_DARK_TINT, {'segs': 8, 'tubes': 4})
    # glowing ember bed + charred logs
    disc(mb, 0, 125.4, 0, 26, 'ember', (1.0, 0.86, 0.6), sides=16)
    for i, (ex, ez, er, sd) in enumerate([(-10, 8, 6, 3111), (9, -6, 6.5, 3113), (2, 11, 5, 3115),
                                          (-14, -4, 5.5, 3117), (12, 8, 4.6, 3119)]):
        ball(mb, ex, 126.5 + er * 0.25, ez, er, er * 0.6, er, 'ember',
             mul_col((1.0, 0.8, 0.5), 0.92 + 0.12 * hsh(sd, 2)), {'sides': 7, 'rings': 4})
    for i, (a, b) in enumerate([((-17, 125.8, -8), (15, 128.2, 6)), ((16, 125.8, -9), (-13, 128.0, 7))]):
        log(mb, a, b, 3.4, 3.0, WOOD_DARK_TINT, cell='wood_dark', seed=3121 + i, sides=6, rings=3, caps=True)
    ball(mb, 1, 130, -1, 5.4, 5.4, 5.4, 'gold', (1.0, 0.9, 0.62), {'sides': 8, 'rings': 4})
    mb.meta.update({'footprint_r': 37.0, 'height': 134.0, 'fire_anchor': [0.0, 128.0, 0.0]})
    return mb


def build_campfire_dungeon():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.96)
    stone_d = mul_col(STONE_DARK_TINT, 0.95)
    # outer ring of rounded stones (radius ~44)
    for i in range(9):
        ang = TAU * i / 9
        cx = math.cos(ang) * 43.0
        cz = math.sin(ang) * 43.0
        rbox(mb, cx, 7.0 + 2.0 * hsh(3201 + i, 2), cz, 17, 12 + 4 * hsh(3203 + i, 3), 15,
             'stone', vary(stone, 3211 + i, 0.08), {
                 'round': 0.4, 'seg': 1, 'ry': ang, 'noise': 0.9, 'seed': 3215 + i,
                 'col_top': mul_col(stone, 1.03), 'col_bot': mul_col(stone_d, 0.86)})
    # inner ring of smaller stones (radius ~30)
    for i in range(6):
        ang = TAU * i / 6 + 0.4
        cx = math.cos(ang) * 30.0
        cz = math.sin(ang) * 30.0
        rbox(mb, cx, 5.6, cz, 12, 9, 12, 'stone', vary(stone_d, 3221 + i, 0.08), {
            'round': 0.4, 'seg': 1, 'ry': ang, 'noise': 0.7, 'seed': 3223 + i})
    # ash bed
    disc(mb, 0, 2.0, 0, 32, 'stone_dark', (0.5, 0.48, 0.44), sides=12)
    disc(mb, 0, 4.0, 0, 26, 'ember', (0.92, 0.72, 0.45), sides=14)
    # logs
    log(mb, (-28, 10, -8), (30, 22, 6), 6.4, 5.2, WOOD_DARK_TINT, cell='wood_dark', seed=3231, sides=8, rings=4)
    log(mb, (26, 10, -10), (-30, 21, 8), 6.0, 5.0, WOOD_DARK_TINT, cell='wood_dark', seed=3233, sides=8, rings=4)
    log(mb, (-8, 10, 26), (6, 20, -28), 5.4, 4.6, WOOD_DARK_TINT, cell='wood_dark', seed=3235, sides=8, rings=4)
    # ember lumps
    for i, (ex, ey, ez, er) in enumerate([(-12, 14, 10, 5.4), (10, 15, -9, 5.0), (2, 19, 2, 5.6),
                                          (-16, 12, -12, 4.6), (16, 12, 10, 4.8), (0, 12, -16, 4.2)]):
        ball(mb, ex, ey, ez, er, er * 0.7, er, 'ember',
             mul_col((1.0, 0.82, 0.5), 0.9 + 0.14 * hsh(3241 + i, 2)), {'sides': 7, 'rings': 4})
    ball(mb, 0, 22, 0, 4.8, 4.2, 4.8, 'gold', (1.0, 0.92, 0.7), {'sides': 8, 'rings': 4})
    # moss + tufts around the ring
    for i, (mx, mz) in enumerate([(-44, 16), (36, 34), (-28, -38), (24, -42)]):
        moss_patch(mb, mx, 5, mz, 14, 12, CAVE_MOSS, seed=3251 + i, n=2)
    tuft_line(mb, [(-46, 2, 14), (-34, 2, -26), (40, 2, 24), (30, 2, -30), (0, 2, 47)], h=11, seed=3261)
    flower(mb, 44, 2, -16, h=10, col=(1.0, 0.86, 0.5), seed=3271)
    mb.meta.update({'footprint_r': 53.0, 'height': 44.0, 'fire_anchor': [0.0, 26.0, 0.0]})
    return mb


# =====================================================================
#  MINE RAIL + MINE CART
# =====================================================================
def build_mine_rail():
    mb = MB()
    L = 215.0
    ballast = mul_col(STONE_TINT, 0.74)
    rbox(mb, 0, 4, 0, 76, 8, L, 'stone_dark', ballast, {
        'round': 0.3, 'seg': 2, 'noise': 1.2, 'seed': 3301, 'uv_rect': block_rect(2, 1),
        'col_top': mul_col(ballast, 1.08), 'col_bot': mul_col(ballast, 0.86)})
    for i in range(7):
        z = -97.5 + i * 32.5
        rbox(mb, 0, 12, z, 72, 8, 18, 'wood_dark', WOOD_DARK_TINT, {
            'round': 0.24, 'seg': 1, 'seed': 3311 + i, 'uv_rect': block_rect(i % 3, i % 4, 3, 4)})
        for sx in (-30, 30):
            studs(mb, [(sx, 20.4, z + 5), (sx, 20.4, z - 5)], r=2.1, cell='iron',
                  col=IRON_DARK_TINT, seed=3321 + i * 7 + sx)
    for sx in (-30, 30):
        rbox(mb, sx, 24, 0, 10, 8, L, 'iron', mul_col(IRON_TINT, 0.94), {
            'round': 0.34, 'seg': 1, 'seed': 3331 + sx, 'uv_rect': block_rect(0, 0)})
        rbox(mb, sx, 20.5, 0, 8, 3, L, 'iron', mul_col(IRON_TINT, 0.86), {'round': 0.3, 'seg': 1})
    # ballast stones along the bed edges
    for i, (sx, sz, rr, sd) in enumerate([(-34, -84, 5.0, 3341), (34, -64, 4.6, 3343), (-33, -20, 4.8, 3345),
                                          (33, 4, 5.2, 3347), (-34, 48, 4.6, 3349), (33, 76, 5.0, 3351),
                                          (-35, 92, 4.2, 3353)]):
        rock_blob(mb, sx, 7.0 + rr * 0.4, sz, rr, rr * 0.75, rr * 1.4, mul_col(ballast, 0.96),
                  seed=sd, cell='stone_dark', opts={'sides': 7, 'rings': 4})
    mb.meta.update({'rail_x': 30.0, 'length': L, 'height': 28.0,
                    'rails': [[-30.0, 24.0], [30.0, 24.0]]})
    return mb


def build_mine_cart():
    mb = MB()
    wood = mul_col(WOOD_TINT, 0.96)
    wood_d = WOOD_DARK_TINT
    iron = mul_col(IRON_TINT, 0.92)
    iron_d = IRON_DARK_TINT
    # undercarriage + axles
    for sx in (-19, 19):
        rbox(mb, sx, 10, 0, 8, 8, 80, 'iron', iron_d, {'round': 0.25, 'seg': 1, 'seed': 3401 + sx})
    for z in (-22, 22):
        pole(mb, (-39, 12, z), (39, 12, z), 3.0, 3.0, 'iron', iron_d,
             {'sides': 8, 'rings': 2, 'caps': True})
        for sx in (-39, 39):
            ball(mb, sx, 12, z, 3.0, 10.2, 10.2, 'iron', iron_d, {'sides': 12, 'rings': 5})
            ball(mb, sx * 1.04, 12, z, 2.2, 4.4, 4.4, 'gold', GOLD_TINT, {'sides': 8, 'rings': 4})
            ball(mb, sx * 1.08, 12, z, 1.4, 1.8, 1.8, 'iron', iron, {'sides': 6, 'rings': 3})
    # tub body (long axis along Z)
    rbox(mb, 0, 30, 0, 54, 32, 64, 'wood', wood, {
        'round': 0.28, 'seg': 1, 'seed': 3411, 'uv_rect': block_rect(1, 1),
        'col_top': mul_col(wood, 1.04), 'col_bot': mul_col(wood, 0.86)})
    rbox(mb, 0, 44, 0, 58, 6, 68, 'wood_dark', wood_d, {
        'round': 0.26, 'seg': 1, 'seed': 3413, 'uv_rect': block_rect(2, 2),
        'col_top': mul_col(wood, 0.98), 'col_bot': mul_col(wood_d, 0.9)})
    # iron straps around the tub
    for z in (-18, 0, 18):
        rbox(mb, 0, 30, z, 57, 34, 5, 'iron', iron_d, {'round': 0.2, 'seg': 1})
        studs(mb, [(-26, 22, z), (-26, 38, z), (26, 22, z), (26, 38, z)], r=2.2,
              cell='iron', col=iron, seed=3421 + z)
    # iron corner braces / rim bolts on the rim
    studs(mb, [(-27, 42, -30), (27, 42, -30), (-27, 42, 30), (27, 42, 30), (-27, 42, 0), (27, 42, 0)],
          r=2.4, cell='iron', col=iron, seed=3423)
    # ore pile in the tub
    for i, (ox, oy, oz, rx, ry, rz, sd) in enumerate([
            (-8, 48, -8, 12, 8, 11, 3431), (9, 50, 6, 13, 9, 12, 3433),
            (-12, 46, 14, 9, 7, 9, 3435), (11, 46, -16, 10, 7, 9, 3437),
            (0, 56, 0, 10, 8, 10, 3439)]):
        rock_blob(mb, ox, oy, oz, rx, ry, rz, mul_col(STONE_TINT, 0.8), seed=sd, cell='stone_dark',
                  opts={'sides': 9, 'rings': 5})
    crystal(mb, -4, 52, 2, 5.4, 22, MINE_EMBER_CRYSTAL, seed=3441, tilt=(0.15, 0.4))
    crystal(mb, 10, 50, -6, 4.4, 18, MINE_EMBER_CRYSTAL, seed=3443, tilt=(0.18, -0.3))
    crystal(mb, -10, 50, -12, 4.0, 16, MINE_EMBER_CRYSTAL, seed=3445, tilt=(0.14, 0.25))
    for i, (gx, gy, gz, gr) in enumerate([(-7, 56, 10, 3.2), (8, 56, -4, 2.8), (-2, 60, -2, 2.6),
                                          (12, 54, 12, 2.4)]):
        ball(mb, gx, gy, gz, gr, gr * 0.8, gr * 0.75, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    mb.meta.update({'half_width': 41.0, 'half_depth': 45.0, 'height': 66.0,
                    'wheel_z': [-22.0, 22.0]})
    return mb


# =====================================================================
#  CORNER DRESSING: CRYSTAL CLUSTER / CRYPT TOMB / ORE HEAP
# =====================================================================
def build_crystal_cluster():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.9)
    stone_d = mul_col(STONE_DARK_TINT, 0.92)
    # mossy rock base
    for i, (x, y, z, rx, ry, rz, sd) in enumerate([
            (-20, 16, 4, 26, 22, 18, 3501), (15, 14, -6, 22, 18, 16, 3503),
            (4, 26, 8, 17, 15, 13, 3505), (-8, 8, 12, 17, 13, 11, 3507)]):
        rock_blob(mb, x, y, z, rx, ry, rz, mul_col(stone, 0.9 + 0.1 * hsh(sd, 2)),
                  seed=sd, cell='stone_dark', opts={'sides': 10, 'rings': 5})
    # moss cushions (kept small so the crystal cluster stays the focus) + tufts
    moss_patch(mb, -24, 26, 4, 13, 10, CAVE_MOSS, seed=3511, n=3)
    moss_patch(mb, 22, 20, -4, 12, 9, CAVE_MOSS, seed=3513, n=2)
    tuft_line(mb, [(-34, 2, 14), (32, 2, 8), (-10, 6, 28), (22, 4, 24), (0, 22, -2)], h=13, seed=3515)
    flower(mb, -28, 3, -10, h=10, col=(1.0, 0.9, 0.62), seed=3517)
    # faceted green crystal cluster
    crystal(mb, 0, 32, 2, 8.6, 46, CAVE_CRYSTAL, seed=3521, tilt=(0.1, 0.16))
    crystal(mb, -14, 30, -2, 6.4, 36, CAVE_CRYSTAL, seed=3523, tilt=(0.12, -0.42))
    crystal(mb, 12, 28, -6, 6.2, 34, CAVE_CRYSTAL, seed=3525, tilt=(0.16, 0.5))
    crystal(mb, 8, 32, 8, 5.0, 28, CAVE_CRYSTAL, seed=3527, tilt=(0.18, -0.2))
    crystal(mb, -7, 28, 10, 4.4, 24, CAVE_CRYSTAL, seed=3529, tilt=(0.2, 0.3))
    crystal(mb, 16, 20, -12, 3.8, 17, CAVE_CRYSTAL, seed=3531, tilt=(0.1, 0.6))
    crystal(mb, -20, 20, 12, 3.4, 15, CAVE_CRYSTAL, seed=3533, tilt=(0.14, -0.5))
    mb.meta.update({'footprint_r': 45.0, 'height': 78.0})
    return mb


def build_crypt_tomb():
    mb = MB()
    pale = mul_col(CRYPT_STONE_PALE, 0.98)
    stone = CRYPT_STONE
    stone_d = CRYPT_STONE_DARK
    # stepped plinth
    rbox(mb, 0, 5, 0, 84, 10, 64, 'stone_pale', stone_d, {
        'round': 0.28, 'seg': 1, 'seed': 3601, 'col_top': mul_col(stone, 0.98),
        'col_bot': mul_col(stone_d, 0.84)})
    rbox(mb, 0, 11, 0, 74, 8, 54, 'stone_pale', stone, {
        'round': 0.26, 'seg': 1, 'seed': 3603, 'col_top': pale, 'col_bot': stone_d})
    rbox(mb, 0, 16, 0, 66, 6, 46, 'stone_pale', stone, {'round': 0.24, 'seg': 1, 'seed': 3605})
    # sarcophagus body
    rbox(mb, 0, 28, 0, 58, 22, 40, 'stone_pale', pale, {
        'round': 0.3, 'seg': 2, 'seed': 3611, 'uv_rect': block_rect(1, 1),
        'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(stone, 0.92)})
    rbox(mb, 0, 42, 0, 62, 8, 44, 'stone_pale', stone, {
        'round': 0.26, 'seg': 1, 'seed': 3613, 'col_top': mul_col(pale, 1.03), 'col_bot': mul_col(stone_d, 0.94)})
    # gilded lid trim + runes + crest
    rbox(mb, 0, 47, 0, 64, 4, 46, 'gold', CRYPT_GOLD, {'round': 0.3, 'seg': 1})
    rbox(mb, 0, 42, 18.5, 50, 3, 4, 'gold', CRYPT_GOLD, {'round': 0.35, 'seg': 1})
    for i, gx in enumerate((-16, 0, 16)):
        rnd_rune_glyph(mb, gx, 30, 21.2, 12, 16, CRYPT_RUNE, 3621 + i, depth=1.6, cell='paint')
    studs(mb, [(-26, 39, 22), (26, 39, 22), (-13, 18, 21), (13, 18, 21)], r=2.0, cell='gold',
          col=CRYPT_GOLD, seed=3625)
    # urn + violet crystal finial on top
    lathe(mb, 0, 0, [(49, 9, 0.96), (55, 7, 1.0), (61, 10, 1.0), (67, 13, 0.96), (72, 10, 0.9)],
          12, 'gold', CRYPT_GOLD)
    crystal(mb, 0, 70, 0, 4.6, 22, CRYPT_CRYSTAL, seed=3631, tilt=(0.08, 0.0))
    crystal(mb, -22, 38, 18, 3.8, 22, CRYPT_CRYSTAL, seed=3633, tilt=(0.18, 0.4))
    crystal(mb, 23, 40, 17, 3.6, 20, CRYPT_CRYSTAL, seed=3635, tilt=(0.18, -0.38))
    # ivy + moss
    leaf_cluster(mb, -32, 18, 21.0, 16, 14, 2.8, CAVE_MOSS, seed=3641, n=2)
    leaf_cluster(mb, 30, 20, 20.0, 14, 12, 2.6, CAVE_MOSS, seed=3643, n=2)
    hanging_vine(mb, 28, 46, 22, 22.5, CAVE_IVY, seed=3651, r=3.2, wiggle=2.0)
    mb.meta.update({'footprint_r': 48.0, 'height': 84.0})
    return mb


def build_ore_heap():
    mb = MB()
    stone = mul_col(MINE_STONE, 0.88)
    stone_d = mul_col(MINE_STONE_DARK, 0.9)
    # rock pile
    for i, (x, y, z, rx, ry, rz, sd) in enumerate([
            (-22, 16, 4, 26, 22, 20, 3701), (14, 18, -4, 24, 20, 18, 3703),
            (-4, 26, 2, 22, 17, 17, 3705), (22, 10, 12, 16, 12, 13, 3707),
            (-26, 10, -12, 16, 12, 12, 3709)]):
        rock_blob(mb, x, y, z, rx, ry, rz, mul_col(stone, 0.88 + 0.12 * hsh(sd, 2)),
                  seed=sd, cell='stone_dark', opts={'sides': 10, 'rings': 5})
    # timber boards leaning on the heap
    rbox(mb, -8, 26, 14, 50, 6, 12, 'wood', MINE_TIMBER, {
        'round': 0.24, 'seg': 1, 'rz': 0.3, 'seed': 3711, 'uv_rect': block_rect(1, 0)})
    rbox(mb, 16, 18, -16, 44, 5, 11, 'wood', mul_col(MINE_TIMBER, 0.92), {
        'round': 0.24, 'seg': 1, 'rz': -0.4, 'seed': 3713, 'uv_rect': block_rect(2, 1)})
    # ore crystals + nuggets
    crystal(mb, -6, 24, 2, 7.2, 34, MINE_EMBER_CRYSTAL, seed=3721, tilt=(0.1, 0.3))
    crystal(mb, 8, 22, -6, 6.0, 28, MINE_EMBER_CRYSTAL, seed=3723, tilt=(0.14, -0.42))
    crystal(mb, -18, 20, -8, 5.0, 23, MINE_EMBER_CRYSTAL, seed=3725, tilt=(0.12, 0.34))
    crystal(mb, 20, 16, 6, 4.6, 21, MINE_EMBER_CRYSTAL, seed=3727, tilt=(0.16, 0.4))
    crystal(mb, -24, 14, 10, 4.0, 18, MINE_EMBER_CRYSTAL, seed=3729, tilt=(0.15, -0.36))
    for i, (gx, gy, gz, gr) in enumerate([(-10, 32, 10, 3.6), (6, 34, -2, 3.2), (18, 26, -8, 2.8),
                                          (-20, 26, 2, 3.0), (2, 20, 16, 2.6), (24, 12, 12, 2.4)]):
        ball(mb, gx, gy, gz, gr, gr * 0.8, gr * 0.75, 'gold', GOLD_TINT, {'sides': 7, 'rings': 4})
    tuft_line(mb, [(-36, 2, 8), (34, 2, 2), (10, 4, -28), (-14, 3, 26)], h=12, seed=3731)
    moss_patch(mb, -14, 6, 16, 18, 12, CAVE_MOSS, seed=3733, n=2)
    mb.meta.update({'footprint_r': 46.0, 'height': 66.0})
    return mb


# =====================================================================
#  CRYPT RUNE RINGS + SIGIL (carved stone ring with glowing lavender channel)
# =====================================================================
RUNE_RING_R = 124.0


def build_rune_ring():
    mb = MB()
    stone = mul_col(CRYPT_STONE, 0.98)
    stone_d = mul_col(CRYPT_STONE_DARK, 0.9)
    pale = CRYPT_STONE_PALE
    # outer and inner stone rim rings (low domed bands)
    for (R, r, y, cell, col) in [(124.0, 4.6, 2.8, 'stone', stone_d),
                                  (102.0, 3.4, 2.2, 'stone_pale', pale)]:
        segs = 48
        tubes = 6
        base = len(mb.pos)
        for i in range(segs + 1):
            ang = TAU * i / segs
            for j in range(tubes + 1):
                bang = TAU * j / tubes
                rr = R + r * math.cos(bang)
                yv = y + r * math.sin(bang) * 0.75
                mb.vert(rr * math.cos(ang), yv, rr * math.sin(ang), cell_uv(cell, i / segs, j / tubes),
                        mul_col(col, 0.9 + 0.12 * math.sin(j * 1.3 + i)))
        for i in range(segs):
            for j in range(tubes):
                a = base + i * (tubes + 1) + j
                b = base + (i + 1) * (tubes + 1) + j
                c = base + (i + 1) * (tubes + 1) + j + 1
                d = base + i * (tubes + 1) + j + 1
                mb.tri(a, b, c)
                mb.tri(a, c, d)
    # 12 rune tablets seated on the ring (alternating outer/inner)
    for i in range(12):
        ang = TAU * i / 12 + 0.26
        rr = 112.5
        cx, cz = rr * math.cos(ang), rr * math.sin(ang)
        rbox(mb, cx, 4.4, cz, 26, 6.2, 15, 'stone_pale', vary(pale, 3801 + i, 0.04), {
            'round': 0.28, 'seg': 1, 'ry': ang, 'seed': 3803 + i,
            'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(stone_d, 0.94)})
        # rune glyph laid flat on the tablet top (bars in local X/Z plane)
        for j, (ox, oy, pw, ph) in enumerate([(0, 0, 15, 2.4), (0, 0, 2.4, 10.5), (-4.8, 2.8, 2.2, 5.0),
                                               (4.8, -2.8, 2.2, 5.0), (0, 0, 8, 1.8)]):
            rbox(mb, cx + ox * math.cos(ang) + oy * math.sin(ang), 7.9,
                 cz - ox * math.sin(ang) + oy * math.cos(ang), pw, 1.4, ph,
                 'paint', CRYPT_RUNE, {'round': 0.4, 'seg': 1, 'ry': ang})
    # glowing lavender channel torus (sits in the recessed groove at radius 118)
    ring(mb, 0, 3.4, 0, 118.0, 1.8, (0, 1, 0), 'paint', (0.86, 0.78, 1.12),
         {'segs': 44, 'tubes': 6})
    # radial ticks on the ring
    for i in range(12):
        ang = TAU * i / 12 + 0.26 + TAU / 24
        rr = 111.0
        rbox(mb, rr * math.cos(ang), 3.2, rr * math.sin(ang), 15, 2.0, 4.4,
             'gold', mul_col(CRYPT_GOLD, 0.9), {'round': 0.3, 'seg': 1, 'ry': ang})
    mb.meta.update({'ring_r': RUNE_RING_R, 'height': 8.0, 'rune_radius': 112.5})
    return mb


def build_rune_sigil():
    mb = MB()
    pale = mul_col(CRYPT_STONE_PALE, 0.96)
    stone_d = CRYPT_STONE_DARK
    # low octagonal stone boss
    lathe(mb, 0, 0, [(0, 40, 0.92), (2, 40, 0.98), (4, 36, 1.0), (5, 32, 0.96)], 8, 'stone_pale', pale)
    # concentric glow rings
    ring(mb, 0, 5.0, 0, 24.0, 1.6, (0, 1, 0), 'paint', (0.88, 0.8, 1.14), {'segs': 32, 'tubes': 6})
    ring(mb, 0, 4.8, 0, 15.0, 1.3, (0, 1, 0), 'paint', (0.96, 0.9, 1.2), {'segs': 24, 'tubes': 5})
    # central crystal
    crystal(mb, 0, 4, 0, 5.4, 20, CRYPT_CRYSTAL, seed=3901, tilt=(0.06, 0.0))
    crystal(mb, 12, 4, 4, 3.4, 14, CRYPT_CRYSTAL, seed=3903, tilt=(0.2, 0.3))
    crystal(mb, -12, 4, -3, 3.2, 13, CRYPT_CRYSTAL, seed=3905, tilt=(0.2, -0.3))
    crystal(mb, -2, 4, 14, 3.0, 12, CRYPT_CRYSTAL, seed=3907, tilt=(0.2, 0.1))
    crystal(mb, 3, 4, -14, 3.0, 12, CRYPT_CRYSTAL, seed=3909, tilt=(0.2, 0.1))
    for i in range(8):
        ang = TAU * i / 8 + 0.2
        ball(mb, 30 * math.cos(ang), 5.0, 30 * math.sin(ang), 2.4, 1.4, 2.4, 'gold',
             CRYPT_GOLD, {'sides': 6, 'rings': 3})
    mb.meta.update({'sigil_r': 40.0, 'height': 24.0})
    return mb


# =====================================================================
#  CAVE DRESSING: MOSS CLUMP, PUDDLE, PEBBLE CLUSTER
# =====================================================================
def build_moss_clump():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.92)
    # four mossy rock blobs
    for i, (x, y, z, rx, ry, rz, sd) in enumerate([
            (-16, 8, 4, 16, 11, 12, 4001), (14, 7, -8, 15, 10, 12, 4003),
            (2, 11, 12, 12, 9, 10, 4005), (8, 6, -14, 12, 8, 10, 4007)]):
        rock_blob(mb, x, y, z, rx, ry, rz, mul_col(stone, 0.9 + 0.1 * hsh(sd, 2)),
                  seed=sd, cell='stone_dark', opts={'sides': 9, 'rings': 5})
    moss_patch(mb, -12, 18, 4, 24, 18, CAVE_MOSS, seed=4011, n=4)
    moss_patch(mb, 14, 15, -6, 22, 16, CAVE_MOSS, seed=4013, n=4)
    moss_patch(mb, 2, 8, 14, 20, 12, CAVE_MOSS, seed=4015, n=3)
    tuft_line(mb, [(-32, 2, 10), (30, 2, -4), (-8, 4, 28), (20, 6, 24), (10, 4, -28)],
              h=15, seed=4021)
    tuft_line(mb, [(-20, 12, 0), (16, 12, -2)], h=11, seed=4023)
    flower(mb, -24, 4, -8, h=10, col=(1.0, 0.9, 0.64), seed=4031)
    flower(mb, 22, 4, 14, h=9, col=(0.96, 0.86, 1.0), seed=4033)
    for i, (px, pz, pr) in enumerate([(-10, -18, 4.4), (16, -2, 3.8), (-24, 10, 3.4)]):
        ball(mb, px, pr * 0.5, pz, pr, pr * 0.7, pr, 'stone', mul_col(STONE_TINT, 0.86),
             {'sides': 7, 'rings': 4})
    mb.meta.update({'footprint_r': 44.0, 'height': 34.0})
    return mb


def build_puddle():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.88)
    stone_d = mul_col(STONE_DARK_TINT, 0.92)
    # shallow basin: broad disc bed + stone rim blocks
    disc(mb, 0, 1.6, 0, 37, 'stone_dark', mul_col(stone_d, 0.9), sides=16)
    disc(mb, 0, 4.0, 0, 29, 'water', (0.72, 0.94, 1.0), sides=16)
    disc(mb, 0, 4.7, 0, 21, 'water', (0.84, 0.98, 1.04), sides=14)
    # ripples as thin rings
    ring(mb, 0, 4.9, 0, 15.0, 0.7, (0, 1, 0), 'water', (0.9, 0.98, 1.06), {'segs': 20, 'tubes': 5})
    ring(mb, 0, 4.9, 0, 7.0, 0.6, (0, 1, 0), 'water', (0.94, 1.0, 1.08), {'segs': 14, 'tubes': 4})
    # rim stones
    for i in range(10):
        ang = TAU * i / 10 + 0.3
        rr = 40.0 + 1.8 * hsh(4101 + i, 2)
        rbox(mb, rr * math.cos(ang), 5.0 + 1.5 * hsh(4103 + i, 3), rr * math.sin(ang),
             15 + 3 * hsh(4105 + i, 4), 8 + 3 * hsh(4107 + i, 5), 12,
             'stone', vary(stone, 4111 + i, 0.06), {
                 'round': 0.42, 'seg': 1, 'ry': ang, 'noise': 0.7, 'seed': 4115 + i,
                 'col_top': mul_col(stone, 1.03), 'col_bot': mul_col(stone_d, 0.86)})
    # moss + tufts + lily-ish flowers around the rim
    for i, (mx, mz) in enumerate([(-36, -18), (30, 24), (38, -12)]):
        moss_patch(mb, mx, 6, mz, 14, 11, CAVE_MOSS, seed=4121 + i, n=2)
    tuft_line(mb, [(-42, 2, -6), (24, 2, 38), (40, 2, 8), (-18, 2, 42)], h=13, seed=4131)
    flower(mb, 36, 2, 26, h=10, col=(1.0, 0.9, 0.6), seed=4141)
    flower(mb, -38, 2, 14, h=9, col=(0.9, 0.84, 1.0), seed=4143)
    mb.meta.update({'footprint_r': 46.0, 'height': 10.0})
    return mb


def build_pebble_cluster():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.9)
    # mossy pebbles
    for i, (px, py, pz, rx, ry, rz, sd) in enumerate([
            (-12, 4, 6, 8, 6, 7, 4201), (10, 4, -4, 9, 6, 7, 4203),
            (-2, 7, -10, 6, 5, 5, 4205), (16, 3, 10, 5, 4, 5, 4207),
            (-20, 3, -8, 5, 4, 4, 4209), (2, 4, 16, 5, 4, 4, 4211)]):
        rock_blob(mb, px, py, pz, rx, ry, rz, mul_col(stone, 0.9 + 0.1 * hsh(sd, 2)),
                  seed=sd, cell='stone', opts={'sides': 8, 'rings': 4})
    moss_patch(mb, -8, 8, 2, 20, 14, CAVE_MOSS, seed=4221, n=3)
    moss_patch(mb, 12, 6, -2, 16, 12, CAVE_MOSS, seed=4223, n=2)
    tuft_line(mb, [(-28, 1, 8), (26, 1, 2), (6, 2, -22), (-4, 2, 20)], h=12, seed=4231)
    mb.meta.update({'footprint_r': 34.0, 'height': 14.0})
    return mb


# =====================================================================
#  TRAPS: CARVED PLATE + SPIKE RING
# =====================================================================
def build_trap_plate():
    mb = MB()
    stone = mul_col(STONE_TINT, 0.88)
    stone_d = mul_col(STONE_DARK_TINT, 0.94)
    pale = mul_col(STONE_PALE_TINT, 0.96)
    # carved stone disc with recessed pit (base y=0, top rim ~4.4)
    disc(mb, 0, 0.4, 0, 58.0, 'stone_dark', mul_col(stone_d, 0.88), sides=20)
    ring(mb, 0, 2.4, 0, 54.0, 3.4, (0, 1, 0), 'stone', stone, {'segs': 28, 'tubes': 6})
    ring(mb, 0, 3.0, 0, 44.0, 2.2, (0, 1, 0), 'stone_pale', pale, {'segs': 26, 'tubes': 5})
    disc(mb, 0, 1.8, 0, 41.0, 'stone_dark', mul_col(stone_d, 0.78), sides=20)
    # recessed pit floor with ember/paint ring glow
    disc(mb, 0, 1.2, 0, 32.0, 'stone_dark', mul_col(stone_d, 0.6), sides=18)
    ring(mb, 0, 1.5, 0, 28.0, 1.6, (0, 1, 0), 'paint', (0.84, 0.8, 1.04), {'segs': 24, 'tubes': 5})
    # radial grooves / spikes-like ridges radiating from pit
    for i in range(8):
        ang = TAU * i / 8 + 0.2
        rr = 20.0
        rbox(mb, rr * math.cos(ang), 2.6, rr * math.sin(ang), 20, 2.2, 4.4, 'stone_dark',
             mul_col(stone_d, 0.82), {'round': 0.35, 'seg': 1, 'ry': ang, 'rz': 0})
    # rune tablets around the rim + corner studs
    for i in range(8):
        ang = TAU * i / 8 + 0.2 + TAU / 16
        rr = 48.5
        rbox(mb, rr * math.cos(ang), 3.6, rr * math.sin(ang), 12, 1.8, 7, 'stone_pale',
             vary(pale, 4301 + i, 0.04), {'round': 0.3, 'seg': 1, 'ry': ang,
                                          'col_top': mul_col(pale, 1.04), 'col_bot': mul_col(stone_d, 0.94)})
        for j, (ox, oy, pw, ph) in enumerate([(0, 0, 7, 1.2), (0, 0, 1.2, 5.5)]):
            rbox(mb, rr * math.cos(ang) + ox * math.cos(ang) + oy * math.sin(ang), 4.9,
                 rr * math.sin(ang) - ox * math.sin(ang) + oy * math.cos(ang), pw, 1.0, ph,
                 'paint', (0.84, 0.78, 1.02), {'round': 0.4, 'seg': 1, 'ry': ang})
    for i in range(6):
        ang = TAU * i / 6
        ball(mb, 56.0 * math.cos(ang), 3.6, 56.0 * math.sin(ang), 3.6, 2.4, 3.6, 'gold',
             CRYPT_GOLD, {'sides': 7, 'rings': 4})
    mb.meta.update({'plate_r': 58.0, 'height': 4.4})
    return mb


def build_trap_spikes():
    mb = MB()
    iron = mul_col(IRON_TINT, 0.9)
    iron_d = IRON_DARK_TINT
    stone_d = mul_col(STONE_DARK_TINT, 0.86)
    # base disc (sits just above the plate pit; scaled up from y=4.0)
    disc(mb, 0, 0.8, 0, 38.0, 'iron', iron_d, sides=16)
    disc(mb, 0, 1.3, 0, 34.0, 'stone_dark', stone_d, sides=16)
    ring(mb, 0, 1.6, 0, 32.0, 1.6, (0, 1, 0), 'iron', iron, {'segs': 20, 'tubes': 5})
    # 8 outer spikes (sharp cones) + taller centre spike
    spike_rings = [(0.0, 0.66, 0.9), (0.22, 1.0, 1.0), (0.68, 0.74, 1.06), (0.93, 0.28, 1.14), (1.0, 0.0, 1.22)]
    for i in range(8):
        ang = TAU * i / 8 + 0.18
        rr = 23.0
        cx = rr * math.cos(ang)
        cz = rr * math.sin(ang)
        h = 24.0 + 4.0 * hsh(4401 + i, 2)
        crystal(mb, cx, 1.4, cz, 3.6, h, (0.94, 0.95, 1.02), seed=4411 + i,
                tilt=(0.0, 0.0), sides=6, cell='iron', opts={'rings': spike_rings})
    crystal(mb, 0, 1.4, 0, 4.2, 34.0, (0.96, 0.96, 1.02), seed=4421, tilt=(0.0, 0.0),
            sides=6, cell='iron', opts={'rings': spike_rings})
    mb.meta.update({'base_r': 38.0, 'height': 35.0, 'spike_count': 9})
    return mb


# =====================================================================
#  REGISTRY
# =====================================================================
MODELS = [
    ('wall_cave', build_wall_cave),
    ('wall_crypt', build_wall_crypt),
    ('wall_mine', build_wall_mine),
    ('wall_low_cave', lambda: build_wall_low('cave')),
    ('wall_low_crypt', lambda: build_wall_low('crypt')),
    ('wall_low_mine', lambda: build_wall_low('mine')),
    ('wall_parapet_cave', lambda: build_wall_parapet('cave')),
    ('wall_parapet_crypt', lambda: build_wall_parapet('crypt')),
    ('wall_parapet_mine', lambda: build_wall_parapet('mine')),
    ('corner_cave', lambda: build_corner('cave')),
    ('corner_crypt', lambda: build_corner('crypt')),
    ('corner_mine', lambda: build_corner('mine')),
    ('pillar_cave', lambda: build_pillar('cave')),
    ('pillar_crypt', lambda: build_pillar('crypt')),
    ('pillar_mine', lambda: build_pillar('mine')),
    ('arch_doorway_cave', lambda: build_arch_doorway('cave')),
    ('arch_doorway_crypt', lambda: build_arch_doorway('crypt')),
    ('arch_doorway_mine', lambda: build_arch_doorway('mine')),
    ('arch_exit_cave', lambda: build_arch_exit('cave')),
    ('arch_exit_crypt', lambda: build_arch_exit('crypt')),
    ('arch_exit_mine', lambda: build_arch_exit('mine')),
    ('brazier_dungeon', build_brazier_dungeon),
    ('campfire_dungeon', build_campfire_dungeon),
    ('mine_rail', build_mine_rail),
    ('mine_cart', build_mine_cart),
    ('crystal_cluster', build_crystal_cluster),
    ('crypt_tomb', build_crypt_tomb),
    ('ore_heap', build_ore_heap),
    ('rune_ring', build_rune_ring),
    ('rune_sigil', build_rune_sigil),
    ('moss_clump', build_moss_clump),
    ('puddle', build_puddle),
    ('pebble_cluster', build_pebble_cluster),
    ('trap_plate', build_trap_plate),
    ('trap_spikes', build_trap_spikes),
]
MODEL_NAMES = [m[0] for m in MODELS]
MODEL_MAP = dict(MODELS)


# =====================================================================
#  BLENDER EXPORT + PREVIEW
# =====================================================================
def _bpy():
    import bpy
    return bpy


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
    mat = bpy.data.materials.new('RS_Dungeon')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.86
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
        nmap.inputs['Strength'].default_value = 1.1
        nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    except Exception as e:
        print('[material] normal map not wired for preview: %s' % e)
    mat.use_backface_culling = False
    return mat


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='dungeons/dungeon_atlas.png',
               normal_uri='dungeons/dungeon_normal.png'):
    tmp = tempfile.mkdtemp(prefix='rs_dungeon_')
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
    mat0 = mats[0] if mats else {'name': 'RS_Dungeon'}
    mat0['name'] = 'RS_Dungeon'
    mat0['doubleSided'] = True
    pbr = mat0.get('pbrMetallicRoughness', {})
    pbr['baseColorFactor'] = [1.0, 1.0, 1.0, 1.0]
    pbr['baseColorTexture'] = {'index': 0, 'texCoord': 0}
    pbr['metallicFactor'] = 0.0
    pbr['roughnessFactor'] = 0.86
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
    acc = gltf.get('accessors', [])
    tri = 0
    for m in gltf.get('meshes', []):
        for p in m.get('primitives', []):
            if 'indices' in p:
                tri += acc[p['indices']].get('count', 0) // 3
            else:
                tri += acc[p['attributes']['POSITION']].get('count', 0) // 3
    pos_acc = acc[gltf['meshes'][0]['primitives'][0]['attributes']['POSITION']]
    return gltf, pos_acc, tri


def _preview_rig(bpy, mb, size):
    from mathutils import Vector
    scene = bpy.context.scene
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            scene.render.engine = eng
            break
        except Exception:
            pass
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
    world = bpy.data.worlds.new('RS_DungeonPreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.32, 0.27, 0.21, 1.0)
        bg.inputs['Strength'].default_value = 0.7
    scene.world = world

    gmesh = bpy.data.meshes.new('RS_DungeonPreviewGround')
    gs = 3600.0
    gmesh.from_pydata([(-gs, -gs, -0.1), (gs, -gs, -0.1), (gs, gs, -0.1), (-gs, gs, -0.1)],
                      [], [(0, 1, 2, 3)])
    gmesh.update()
    gmat = bpy.data.materials.new('RS_DungeonPreviewGroundMat')
    gmat.use_nodes = True
    gb = gmat.node_tree.nodes.get('Principled BSDF')
    gb.inputs['Base Color'].default_value = (0.42, 0.37, 0.30, 1.0)
    gb.inputs['Roughness'].default_value = 0.92
    gmesh.materials.append(gmat)
    ground = bpy.data.objects.new('RS_DungeonPreviewGround', gmesh)
    scene.collection.objects.link(ground)

    key_data = bpy.data.lights.new('RS_DungeonPreviewKey', 'SUN')
    key_data.energy = 2.0
    key_data.angle = 0.08
    key_data.color = (1.0, 0.95, 0.84)
    key_data.use_shadow = True
    key = bpy.data.objects.new('RS_DungeonPreviewKey', key_data)
    scene.collection.objects.link(key)
    key.rotation_euler = Vector((-0.42, -0.68, 0.72)).normalized().to_track_quat('Z', 'Y').to_euler()
    fill_data = bpy.data.lights.new('RS_DungeonPreviewFill', 'SUN')
    fill_data.energy = 0.8
    fill_data.angle = 0.3
    fill_data.color = (1.0, 0.9, 0.75)
    fill_data.use_shadow = False
    fill = bpy.data.objects.new('RS_DungeonPreviewFill', fill_data)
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
    dist = R / 0.36 * 1.05 + 16.0
    cam_dir = Vector((0.48, -0.86, 0.40)).normalized()
    target = Vector((bx, by, bz + 0.04 * H))
    cam_pos = target + cam_dir * dist
    cam_data = bpy.data.cameras.new('RS_DungeonPreviewCam')
    cam_data.lens = 42.0
    cam_data.clip_start = 0.5
    cam_data.clip_end = max(6000.0, dist * 5.0)
    cam = bpy.data.objects.new('RS_DungeonPreviewCam', cam_data)
    scene.collection.objects.link(cam)
    cam.location = cam_pos
    cam.rotation_euler = (target - cam_pos).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    return [ground, key, fill, cam], [gmesh, gmat, key_data, fill_data, cam_data]


def render_preview(bpy, mb, name, out_path, size):
    scene = bpy.context.scene
    objs, datas = _preview_rig(bpy, mb, size)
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
    w = bpy.data.worlds.get('RS_DungeonPreviewWorld')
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
            opts['only'] = [s.strip() for s in args[i + 1].split(',') if s.strip()]
            i += 2
        elif a == '--previews' and i + 1 < len(args):
            opts['previews'] = args[i + 1]
            i += 2
        elif a == '--size' and i + 1 < len(args):
            opts['size'] = int(args[i + 1])
            i += 2
        elif a == '--no-export':
            opts['no_export'] = True
            i += 1
        elif a == '--atlas-only':
            opts['atlas_only'] = True
            i += 1
        else:
            i += 1
    return opts


def main():
    opts = parse_args(sys.argv)
    apath, npath, rpath = write_atlas()
    if opts['atlas_only']:
        return
    bpy = _bpy()
    # fresh scene
    for ob in list(bpy.data.objects):
        try:
            bpy.data.objects.remove(ob, do_unlink=True)
        except Exception:
            pass
    mat = make_material(bpy, apath, npath)
    only = opts['only']
    if opts['previews']:
        os.makedirs(opts['previews'], exist_ok=True)
    report = {
        'generator': 'tools/blender/rs_dungeon_models.py',
        'atlas': 'dungeons/dungeon_atlas.png',
        'normal': 'dungeons/dungeon_normal.png',
        'roughness': 'dungeons/dungeon_rough.png',
        'atlasSize': ATLAS_SIZE,
        'cell': CELL_SIZE,
        'tile': TILE_SIZE,
        'pad': CELL_PAD,
        'cells': DUNGEON_CELLS,
        'models': {},
    }
    out_dir = ASSET_DIR
    if not opts['no_export']:
        os.makedirs(out_dir, exist_ok=True)
    for name, fn in MODELS:
        if only is not None and name not in only:
            continue
        print('[model] %s ...' % name)
        mb = fn()
        if len(mb.tris) == 0:
            print('[warn] %s has no triangles' % name)
            continue
        xs = [p[0] for p in mb.pos]
        ys = [p[1] for p in mb.pos]
        zs = [p[2] for p in mb.pos]
        bounds = {'min': [round(min(xs), 2), round(min(ys), 2), round(min(zs), 2)],
                  'max': [round(max(xs), 2), round(max(ys), 2), round(max(zs), 2)]}
        tri = len(mb.tris)
        entry = {
            'bounds': bounds,
            'triangles': tri,
            'vertices': len(mb.pos),
            'meta': mb.meta,
            'file': 'dungeons/%s.glb' % name,
        }
        obj = mesh = None
        if opts['previews'] or not opts['no_export']:
            obj, mesh = create_blender_object(bpy, mb, name, mat)
        if opts['previews']:
            preview_path = os.path.join(opts['previews'], name + '.png')
            render_preview(bpy, mb, name, preview_path, opts['size'])
        if not opts['no_export']:
            res = export_glb(bpy, obj, mesh, name, out_dir)
            if res is None:
                print('[error] export failed for %s' % name)
            else:
                gltf, pos_acc, tri_glb = inspect_glb(res[0])
                entry['triangles_glb'] = tri_glb
                print('[export] %-20s %5d tris  bounds y %.1f..%.1f  x %.1f..%.1f  z %.1f..%.1f'
                      % (name, tri, bounds['min'][1], bounds['max'][1],
                         bounds['min'][0], bounds['max'][0], bounds['min'][2], bounds['max'][2]))
        # clean up scene object for the next model
        if obj is not None:
            try:
                bpy.data.objects.remove(obj, do_unlink=True)
                bpy.data.meshes.remove(mesh)
            except Exception:
                pass
        report['models'][name] = entry
        print('[model] %s ok (%d tris)' % (name, tri))
    if not opts['no_export']:
        report['modelCount'] = len(report['models'])
        with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
            json.dump(report, f, indent=2)
        print('[manifest] wrote %s' % os.path.join(out_dir, 'manifest.json'))


if __name__ == '__main__':
    main()


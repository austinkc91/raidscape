#!/usr/bin/env python3
"""
Raidscape home-grown loot, gathering-node and combat-FX models.

Builds smooth-shaded, detailed models from scratch and exports them as
glTF-binary `.glb` models for the Three.js scene:
  * loot pile base and readable item silhouettes (coins, gems, potions,
    runes, scrolls, weapons, armour, materials, ammo) that sit on ground
    loot drops beside the rarity beams and labels;
  * organic gathering nodes (ore outcrop, scrap heap, timber stump, herb
    patch, fish creel) that replace the hand-built icosahedron stand-ins;
  * combat FX meshes: melee slash crescent, spell comet, arrow, sparks,
    glints, impact starburst, flames, meteor rock, debris shard and ambient
    motes/fireflies.
Surfaces share a hand-painted 1024x1024 4x4 atlas plus a matching
tangent-space normal map (`assets/models/fx/fx_atlas.png` + `fx_normal.png`).
Additive FX meshes (slash, comet, spark, glint, burst, flame, mote) are
authored with vertex-colour gradients that the scene renders with an additive
MeshBasicMaterial; matte FX meshes (arrow, meteor, debris) use the atlas.

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_fx_models.py -- [options]

Options:
    --only a,b,c     build only the named models (see MODEL_ORDER)
    --previews DIR   render an EEVEE preview PNG of each built model into DIR
    --no-export      build/preview only; don't write GLB files
    --size N         preview resolution (default 640)
    --atlas-only     only paint the atlas + normal map

Outputs:
    assets/models/fx/fx_atlas.png
    assets/models/fx/fx_normal.png
    assets/models/fx/<model>.glb
    assets/models/fx/manifest.json (bounds, triangles, meta per model)

Every model is authored at its own placement origin (loot pile ground y=0;
item silhouettes ground y=0 centred in XZ; FX meshes pivoted at origin, flame
base y=0) so `mergeModelScene(scene, true)` keeps the authored origin.
"""
import math
import os
import sys
import struct
import zlib
import json
import tempfile

import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
import rs_prop_models as base

REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'fx')
TAU = math.tau

# =====================================================================
#  FX atlas: 16 cells of 256 px (240 px tile + 8 px wrap), same layout
#  helpers as the prop atlas but with a dedicated parchment cell.
# =====================================================================
ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

FX_CELL_NAMES = [
    'wood', 'wood_dark', 'wood_pale', 'stone',
    'stone_pale', 'stone_dark', 'moss', 'foliage',
    'iron', 'gold', 'cloth', 'parchment',
    'paint', 'water', 'leather', 'crystal',
]
FX_CELL_INDEX = {name: i for i, name in enumerate(FX_CELL_NAMES)}
base.CELL_NAMES = FX_CELL_NAMES
base.CELL_INDEX = FX_CELL_INDEX


def cell_uv(cell, u, v):
    idx = FX_CELL_INDEX[cell] if isinstance(cell, str) else cell
    col = idx % 4
    row = idx // 4
    u = min(max(float(u), 0.0), 1.0)
    v = min(max(float(v), 0.0), 1.0)
    return (
        (col * CELL_SIZE + CELL_PAD + u * TILE_SIZE) / ATLAS_SIZE,
        (row * CELL_SIZE + CELL_PAD + v * TILE_SIZE) / ATLAS_SIZE,
    )


def _cell_parchment(seed):
    w = h = TILE_SIZE
    U, V = base._uv()
    n1 = base.pfbm(seed, w, h, 4, 4, 3)
    fiber = base.pfbm(seed + 5, w, h, 36, 3, 2)
    fiber2 = base.pfbm(seed + 9, w, h, 12, 28, 2)
    stain = base.pfbm(seed + 13, w, h, 5, 5, 2)
    lines = 0.5 + 0.5 * np.sin(TAU * (V * 14.0 + 1.4 * fiber + 0.5 * U))
    shade = base._clamp01(0.46 + 0.20 * n1 + 0.12 * fiber + 0.10 * fiber2 + 0.10 * stain)
    col = base._ramp(shade, [(0.0, (0.58, 0.48, 0.30)), (0.30, (0.80, 0.70, 0.48)),
                             (0.62, (0.94, 0.86, 0.66)), (0.84, (1.0, 0.95, 0.80)), (1.0, (1.0, 0.98, 0.88))])
    col = base._mix(col, (0.60, 0.50, 0.34), base._clamp01((lines - 0.80) / 0.20) * 0.24)
    edge = (base._clamp01((0.10 - np.minimum(U, 1.0 - U)) / 0.10)
            + base._clamp01((0.10 - np.minimum(V, 1.0 - V)) / 0.10))
    col = base._mix(col, (0.70, 0.56, 0.34), np.clip(edge, 0.0, 1.0) * 0.20)
    fleck = base._clamp01((base.pfbm(seed + 17, w, h, 20, 20, 1) - 0.72) / 0.10)
    col = base._mix(col, (1.0, 0.99, 0.92), fleck * 0.20)
    height = base._clamp01(0.48 + 0.20 * fiber + 0.14 * n1 + 0.10 * stain + 0.10 * lines)
    return base._clamp01(col), height


def build_fx_atlas():
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    tiles = {
        'wood':       (base._cell_wood(903, 'wood'), 18.0),
        'wood_dark':  (base._cell_wood(913, 'dark'), 18.0),
        'wood_pale':  (base._cell_wood(923, 'pale'), 16.0),
        'stone':      (base._cell_stone(931), 20.0),
        'stone_pale': (base._cell_stone(941, pale=True), 19.0),
        'stone_dark': (base._cell_rock(951), 24.0),
        'moss':       (base._cell_moss(961), 18.0),
        'foliage':    (base._cell_foliage(971), 16.0),
        'iron':       (base._cell_iron(981), 18.0),
        'gold':       (base._cell_gold(991), 16.0),
        'cloth':      (base._cell_cloth(1001), 13.0),
        'parchment':  (_cell_parchment(1011), 14.0),
        'paint':      (base._cell_paint(1021), 7.0),
        'water':      (base._cell_water(1031), 12.0),
        'leather':    (base._cell_leather(1041), 14.0),
        'crystal':    (base._cell_crystal(1051), 18.0),
    }
    idxs = (np.arange(CELL_SIZE) - CELL_PAD) % TILE_SIZE
    for idx, name in enumerate(FX_CELL_NAMES):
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


def write_atlas():
    os.makedirs(ASSET_DIR, exist_ok=True)
    albedo, normal = build_fx_atlas()
    path = os.path.join(ASSET_DIR, 'fx_atlas.png')
    npath = os.path.join(ASSET_DIR, 'fx_normal.png')
    base.write_png(path, albedo)
    base.write_png(npath, normal)
    print('[atlas] wrote %s + %s (%dx%d)' % (path, npath, ATLAS_SIZE, ATLAS_SIZE))
    return path, npath


# =====================================================================
#  Tints + helpers
# =====================================================================
WOOD = base.WOOD_TINT
WOOD_D = base.WOOD_DARK_TINT
WOOD_P = base.WOOD_PALE_TINT
STONE = base.STONE_TINT
STONE_P = base.STONE_PALE_TINT
STONE_D = base.STONE_DARK_TINT
MOSS = base.MOSS_TINT
FOLIAGE = base.FOLIAGE_TINT
IRON = base.IRON_TINT
IRON_D = base.IRON_DARK_TINT
GOLD = base.GOLD_TINT
GOLD_B = base.GOLD_BRIGHT_TINT
CLOTH = base.CLOTH_TINT
LEATHER = base.LEATHER_TINT
CRYSTAL = base.CRYSTAL_TINT
PAINT = base.PAINT_TINT
WATER = base.WATER_TINT


def xform(mb, start, rx=0.0, ry=0.0, rz=0.0, ox=0.0, oy=0.0, oz=0.0, pivot=(0.0, 0.0, 0.0)):
    """Rotate/translate the sub-mesh added since `start` (in-place)."""
    R = base.rot_matrix(rx, ry, rz)
    pv = np.array(pivot, dtype=np.float64)
    t = np.array([ox, oy, oz], dtype=np.float64)
    for i in range(start, len(mb.pos)):
        p = np.array(mb.pos[i], dtype=np.float64) - pv
        q = R @ p + pv + t
        mb.pos[i] = (float(q[0]), float(q[1]), float(q[2]))
        f = mb.flat[i]
        if f is not None:
            n = R @ np.array(f, dtype=np.float64)
            l = float(np.linalg.norm(n))
            if l > 1e-9:
                mb.flat[i] = (float(n[0] / l), float(n[1] / l), float(n[2] / l))


def lerp_col(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def _uv_of(uv_rect, u, v):
    u0, u1, v0, v1 = uv_rect if uv_rect else (0.0, 1.0, 0.0, 1.0)
    return (u0 + (u1 - u0) * u, v0 + (v1 - v0) * v)


# ---- vertical loft (rings around Y) ------------------------------------
def loft_y(mb, rings, segs, cell, col_fn, uv_rect=None):
    """rings: [(y, cx, cz, rx, rz), ...] bottom to top."""
    n = len(rings)
    start = len(mb.pos)
    for ri, (y, cx, cz, rx, rz) in enumerate(rings):
        t = ri / max(1, n - 1)
        for si in range(segs):
            ang = TAU * si / segs
            x = cx + rx * math.cos(ang)
            z = cz + rz * math.sin(ang)
            c = col_fn(ri, si, t, ang)
            mb.vert(x, y, z, cell_uv(cell, *_uv_of(uv_rect, si / segs, t)), c)
    for ri in range(n - 1):
        for si in range(segs):
            a = start + ri * segs + si
            b = start + ri * segs + (si + 1) % segs
            c = start + (ri + 1) * segs + (si + 1) % segs
            d = start + (ri + 1) * segs + si
            mb.tri(a, d, c)
            mb.tri(a, c, b)


# ---- loft along X (rings in YZ plane) ----------------------------------
def loft_x(mb, rings, segs, cell, col_fn, uv_rect=None):
    """rings: [(x, cy, cz, ry, rz), ...] back to front."""
    n = len(rings)
    start = len(mb.pos)
    for ri, (x, cy, cz, ry, rz) in enumerate(rings):
        t = ri / max(1, n - 1)
        for si in range(segs):
            ang = TAU * si / segs
            y = cy + ry * math.cos(ang)
            z = cz + rz * math.sin(ang)
            c = col_fn(ri, si, t, ang)
            mb.vert(x, y, z, cell_uv(cell, *_uv_of(uv_rect, si / segs, t)), c)
    for ri in range(n - 1):
        for si in range(segs):
            a = start + ri * segs + si
            b = start + ri * segs + (si + 1) % segs
            c = start + (ri + 1) * segs + (si + 1) % segs
            d = start + (ri + 1) * segs + si
            mb.tri(a, c, d)
            mb.tri(a, b, c)


# ---- planar loft along a polyline (blades, bows, ribbons, feathers) ----
def _tangents(pts, closed=False):
    n = len(pts)
    out = []
    for i in range(n):
        if closed:
            p0 = pts[i - 1]
            p1 = pts[(i + 1) % n]
        elif i == 0:
            p0 = pts[0]
            p1 = pts[1]
        elif i == n - 1:
            p0 = pts[n - 2]
            p1 = pts[n - 1]
        else:
            p0 = pts[i - 1]
            p1 = pts[i + 1]
        t = np.array(p1, dtype=np.float64) - np.array(p0, dtype=np.float64)
        l = float(np.linalg.norm(t))
        if l < 1e-9:
            t = np.array([1.0, 0.0, 0.0])
        else:
            t = t / l
        out.append(t)
    return out


def loft_planar(mb, pts, widths, thick, cell, col_fn, plane='xz', sides=6, uv_rect=None, closed=False):
    """Sweep a cross-section along a planar polyline.
    widths/thick: per-sample half-width (in-plane) and half-thickness
    (out of plane). plane 'xz' lays the ribbon flat (thickness in Y) with
    width perpendicular to the spine in the XZ plane; 'xy' stands it
    upright (width along Y, thickness along Z)."""
    if plane == 'xz':
        pn = np.array([0.0, 1.0, 0.0])
    elif plane == 'xy':
        pn = np.array([0.0, 0.0, 1.0])
    elif plane == 'yz':
        pn = np.array([1.0, 0.0, 0.0])
    else:
        raise ValueError('unknown loft plane %r' % (plane,))
    n = len(pts)
    tang = _tangents(pts, closed)
    start = len(mb.pos)
    for i in range(n):
        P = np.array(pts[i], dtype=np.float64)
        T = tang[i]
        W = np.cross(pn, T)
        l = float(np.linalg.norm(W))
        W = W / l if l > 1e-9 else np.array([1.0, 0.0, 0.0])
        H = pn
        w = widths[i] if isinstance(widths, (list, tuple)) else widths
        th = thick[i] if isinstance(thick, (list, tuple)) else thick
        t = i / max(1, n - 1)
        for si in range(sides):
            ang = TAU * si / sides
            off = W * (math.cos(ang) * w) + H * (math.sin(ang) * th)
            q = P + off
            c = col_fn(i, si, t, ang)
            mb.vert(q[0], q[1], q[2], cell_uv(cell, *_uv_of(uv_rect, si / sides, t)), c)
    rmax = n if closed else n - 1
    for i in range(rmax):
        i2 = (i + 1) % n
        for si in range(sides):
            s2 = (si + 1) % sides
            a = start + i * sides + si
            b = start + i * sides + s2
            c = start + i2 * sides + s2
            d = start + i2 * sides + si
            mb.tri(a, c, d)
            mb.tri(a, b, c)


def blade(mb, pts, widths, thick, cell, col_fn, plane='xz', uv_rect=None):
    """Flat tapered blade: diamond cross-section (edges + ridge)."""
    loft_planar(mb, pts, widths, thick, cell, col_fn, plane=plane, sides=4, uv_rect=uv_rect)


def ribbon(mb, pts, widths, thick, cell, col_fn, plane='xy', uv_rect=None):
    """Thin flat ribbon: diamond cross-section, used for feathers and slash arcs."""
    loft_planar(mb, pts, widths, thick, cell, col_fn, plane=plane, sides=4, uv_rect=uv_rect)


# ---- arc ribbon in the XZ plane, ring centre at origin -----------------
def arc_ribbon(mb, r_out, r_in_fn, a0, a1, steps, col_fn, thick=0.02):
    """Crescent ring segment around +X (angles a0..a1 rad measured from +X
    towards +Z), lying flat with a slight lens thickness in Y."""
    # Two rails: outer edge (hot) and inner edge (cooler), each with a top
    # ridge and a bottom ridge so it reads as a solid sweeping ribbon.
    base_idx = len(mb.pos)
    for i in range(steps + 1):
        t = i / steps
        ang = a0 + (a1 - a0) * t
        r_in = r_in_fn(t)
        ca, sa = math.cos(ang), math.sin(ang)
        # outer rail top / outer rail bottom (thin lip), inner rail top / bottom
        th_out = thick * (0.45 + 0.55 * math.sin(math.pi * min(1.0, t * 1.15)))
        for k, (rr, yy, edge) in enumerate([
            (r_out, th_out, 0.0),          # outer lip top
            (r_out, -th_out, 0.0),         # outer lip bottom
            (r_out - 0.045, th_out * 1.25, 0.12),
            (r_in, th_out * 1.55, 0.5),    # mid ridge
            (r_in + 0.03, 0.0, 0.85),      # inner edge
            (r_in, -th_out * 1.35, 0.5),
        ]):
            c = col_fn(t, k)
            mb.vert(rr * ca, yy, rr * sa, cell_uv('paint', t, edge), c)
    # stitch bands: outer lip, body top, body bottom, inner lip
    # index layout per sample: 0 outer top, 1 outer bot, 2 ridge top, 3 mid top, 4 inner edge, 5 mid bot
    def tri_q(a, b, c, d):
        mb.tri(a, c, d)
        mb.tri(a, b, c)
    stride = 6
    for i in range(steps):
        o = base_idx + i * stride
        n = base_idx + (i + 1) * stride
        # outer lip outer face (0,1 top/bot) + top face (0->2->3)
        tri_q(o + 0, n + 0, n + 2, o + 2)
        tri_q(o + 2, n + 2, n + 3, o + 3)
        tri_q(o + 3, n + 3, n + 4, o + 4)
        tri_q(o + 4, n + 4, n + 5, o + 5)
        tri_q(o + 5, n + 5, n + 1, o + 1)
        tri_q(o + 1, n + 1, n + 0, o + 0)


# =====================================================================
#  LOOT PILE + ITEM SILHOUETTES
# =====================================================================
def build_loot_pile():
    mb = base.MB()
    # broad mossy stone/earth mound that the loot rests on
    base.rock_blob(mb, 0, 5.6, 0, 30, 5.2, 29, (0.96, 0.9, 0.78), seed=31, cell='stone',
                   opts={'sides': 13, 'rings': 7})
    # rim stones tucked around the mound
    for i in range(8):
        a = TAU * i / 8 + 0.25
        rr = 27.0 + 1.6 * math.sin(i * 1.7)
        sx, sz = math.cos(a) * rr, math.sin(a) * rr
        r = 5.0 + 1.9 * base.hsh(40 + i, 3)
        base.rock_blob(mb, sx, r * 0.74, sz, r * 1.32, r * 0.68, r * 1.14,
                       (0.88 + 0.06 * base.hsh(41 + i, 1), 0.84, 0.74), seed=50 + i,
                       cell='stone', opts={'sides': 8, 'rings': 4})
    # moss cushions draped over the mound
    for i, (mx, mz) in enumerate([(-16, 9), (13, -12), (2, 17), (-20, -8), (17, 11), (0, -5)]):
        base.ball(mb, mx, 6.2 + 1.2 * base.hsh(60 + i, 2), mz,
                  6.2 + 2.2 * base.hsh(61 + i, 3), 2.1 + 0.9 * base.hsh(62 + i, 1), 5.4,
                  'moss', base.vary(MOSS, 70 + i, 0.06), {'sides': 8, 'rings': 5})
    # rumpled cloth drape at the top (the drop spill)
    base.ball(mb, -4.0, 7.6, -3.0, 14.5, 2.5, 12.5, 'cloth', (0.86, 0.78, 0.62), {'sides': 10, 'rings': 6})
    base.ball(mb, 5.0, 8.0, 4.0, 12.0, 2.1, 11.0, 'cloth', (0.9, 0.82, 0.66), {'sides': 10, 'rings': 5})
    base.ball(mb, -12.0, 7.0, 7.0, 8.0, 1.5, 7.0, 'cloth', (0.78, 0.7, 0.54), {'sides': 8, 'rings': 4})
    for i in range(4):
        a = TAU * i / 4 + 0.4
        base.ball(mb, math.cos(a) * 11, 8.6, math.sin(a) * 9, 3.4, 1.4, 2.6, 'cloth',
                  (0.95, 0.88, 0.74), {'sides': 7, 'rings': 4})
    # grass tufts and pebbles around the rim
    for i in range(4):
        a = TAU * i / 4 + 0.9
        base.tuft(mb, math.cos(a) * 24.0, 1.6, math.sin(a) * 24.0,
                  9.0 + 2.2 * base.hsh(80 + i, 4), (0.84, 1.0, 0.72), seed=90 + i, blades=4)
    for i in range(5):
        a = TAU * i / 5 + 0.2
        rr = 21 + 2 * base.hsh(100 + i, 2)
        base.ball(mb, math.cos(a) * rr, 2.0, math.sin(a) * rr, 2.2 + base.hsh(101 + i, 1), 1.2, 1.9,
                  'stone_pale', (0.9, 0.88, 0.82), {'sides': 6, 'rings': 3})
    return mb


def _coin_face(mb, cx, cy, cz, r, col):
    base.disc(mb, cx, cy, cz, r, 'gold', col, sides=12)


def build_item_coins():
    mb = base.MB()
    # leather pouch lying on its side behind the spill
    base.ball(mb, -7.5, 5.0, 3.0, 6.6, 4.8, 4.8, 'leather', (0.82, 0.72, 0.56), {'sides': 9, 'rings': 5})
    base.ring(mb, -7.5, 8.2, 3.0, 4.6, 0.85, axis=(0.28, 0.9, 0.2), cell='leather',
              col=(0.68, 0.56, 0.4), opts={'segs': 12, 'tubes': 5})
    base.ring(mb, -7.5, 8.7, 3.0, 4.2, 0.5, axis=(0.28, 0.9, 0.2), cell='cloth',
              col=(0.78, 0.32, 0.28), opts={'segs': 12, 'tubes': 4})
    # stacks of stamped gold pieces
    stacks = [(1.5, 1.5, 5, 0.4), (-1.5, -5.5, 4, 1.9), (8.5, -2.0, 3, 2.6)]
    for si, (sx, sz, cnt, rot) in enumerate(stacks):
        for k in range(cnt):
            y = 0.5 + k * 0.86
            ang = rot + k * 0.14 + si * 0.5
            ox = math.cos(ang) * 0.14
            oz = math.sin(ang) * 0.14
            base.ring(mb, sx + ox, y, sz + oz, 3.25, 0.42, axis=(0, 1, 0), cell='gold',
                      col=(0.95 + 0.03 * (k % 2), 0.92, 0.84), opts={'segs': 12, 'tubes': 6})
            _coin_face(mb, sx + ox, y + 0.17, sz + oz, 2.6,
                       base.vary((1.0, 0.95, 0.8), 200 + si * 9 + k, 0.08))
    # loose coins strewn flat around the stacks
    loose = [(6.5, 4.2, 0.10, 0.4), (-3.5, -2.6, 0.12, 0.9), (2.8, -7.2, 0.14, 1.3),
             (9.4, 1.2, 0.16, 2.2), (-6.0, 7.0, 0.08, 2.8)]
    for k, (lx, lz, tilt, ry) in enumerate(loose):
        start = len(mb.pos)
        base.ring(mb, 0, 0.5, 0, 3.2, 0.42, axis=(0, 1, 0), cell='gold', col=(0.98, 0.94, 0.82),
                  opts={'segs': 12, 'tubes': 6})
        _coin_face(mb, 0, 0.67, 0, 2.6, base.vary((1.0, 0.96, 0.82), 240 + k, 0.08))
        xform(mb, start, rx=tilt, ry=ry, ox=lx, oy=0.32 + 3.2 * tilt, oz=lz)
    return mb


def build_item_gem():
    mb = base.MB()
    rings = [
        (0.0, 0, 0, 0.5, 0.5),
        (3.0, 0, 0, 6.2, 6.2),
        (5.5, 0, 0, 8.0, 8.0),
        (7.2, 0, 0, 8.3, 8.3),
        (11.0, 0, 0, 6.9, 6.9),
        (14.6, 0, 0, 4.4, 4.4),
        (16.2, 0, 0, 2.6, 2.6),
        (16.7, 0, 0, 0.5, 0.5),
    ]
    def col_gem(ri, si, t, ang):
        facet = 0.78 + 0.2 * math.sin(si * 1.9 + ri * 0.7)
        k = 0.55 + 0.5 * t
        return (min(1.0, 0.9 * facet * k + 0.14), min(1.0, 0.95 * facet * k + 0.12),
                min(1.0, 1.0 * facet * k + 0.1))
    loft_y(mb, rings, 8, 'crystal', col_gem, uv_rect=(0.0, 1.0, 0.0, 1.0))
    # ornate metal collar at the girdle
    base.ring(mb, 0, 7.3, 0, 8.5, 0.62, axis=(0, 1, 0), cell='gold', col=(0.92, 0.88, 0.76),
              opts={'segs': 18, 'tubes': 6})
    base.ring(mb, 0, 6.5, 0, 8.35, 0.45, axis=(0, 1, 0), cell='iron', col=(0.8, 0.86, 0.96),
              opts={'segs': 18, 'tubes': 5})
    # claw prongs holding the stone (four small gold beads)
    for k in range(4):
        a = TAU * k / 4 + 0.4
        base.ball(mb, math.cos(a) * 7.9, 6.8, math.sin(a) * 7.9, 1.1, 1.1, 1.1, 'gold',
                  (0.98, 0.92, 0.72), {'sides': 6, 'rings': 3})
    return mb


def build_item_potion():
    mb = base.MB()
    # glass flask: rounded belly narrowing to a stoppered neck
    rings = [
        (0.0, 0, 0, 4.6, 4.6),
        (0.9, 0, 0, 6.2, 6.2),
        (3.8, 0, 0, 7.0, 7.0),
        (6.8, 0, 0, 6.8, 6.8),
        (9.0, 0, 0, 5.4, 5.4),
        (10.2, 0, 0, 3.2, 3.2),
        (11.4, 0, 0, 2.1, 2.1),
        (15.0, 0, 0, 1.9, 1.9),
        (15.9, 0, 0, 2.35, 2.35),
    ]
    def col_flask(ri, si, t, ang):
        # glowing amber potion in the belly, pale glass neck and lip
        if ri <= 5:
            g = 0.72 + 0.26 * math.sin(ang * 2.0 + ri * 0.4)
            return (min(1.0, 1.0 * g), min(1.0, 0.72 * g + 0.1), min(1.0, 0.44 * g + 0.06))
        if ri == 8:
            return (0.88, 0.9, 0.94)
        return (0.82, 0.9, 0.98)
    loft_y(mb, rings, 10, 'crystal', col_flask, uv_rect=(0.0, 1.0, 0.0, 1.0))
    # cork stopper
    base.pole(mb, (0, 15.4, 0), (0, 19.0, 0), 1.8, 1.5, 'wood_pale', (0.9, 0.82, 0.64),
              {'sides': 9, 'rings': 4, 'caps': True, 'bulge': 0.12})
    # leather strap tied around the neck
    base.ring(mb, 0, 11.8, 0, 2.3, 0.72, axis=(0, 1, 0), cell='leather', col=(0.76, 0.6, 0.4),
              opts={'segs': 12, 'tubes': 5})
    base.ring(mb, 0, 12.5, 0, 2.45, 0.42, axis=(0, 1, 0), cell='cloth', col=(0.8, 0.34, 0.28),
              opts={'segs': 12, 'tubes': 4})
    # wax seal tag hanging from the strap
    base.ring(mb, 2.8, 10.6, 3.4, 1.9, 0.5, axis=(0.1, 0.9, 0.35), cell='gold',
              col=(0.9, 0.84, 0.68), opts={'segs': 10, 'tubes': 4})
    # small bright highlight bead on the belly front (liquid gleam)
    base.ball(mb, 1.6, 5.6, 5.6, 1.3, 1.9, 1.0, 'crystal', (0.95, 0.98, 1.0), {'sides': 6, 'rings': 3})
    return mb


def build_item_rune():
    mb = base.MB()
    # rounded stone tablet leaning slightly, with carved ward glyph
    start = len(mb.pos)
    base.rbox(mb, 0, 10.0, 0, 15.0, 19.4, 6.4, 'stone_pale', (0.93, 0.9, 0.83),
              {'round': 0.5, 'seg': 4, 'noise': 0.5, 'seed': 12, 'col_top': (1.0, 0.97, 0.9),
               'col_bot': (0.84, 0.8, 0.72)})
    # raised border frame on the upright face (XY plane, depth in Z)
    for (bx, by, bw, bh) in [(0.0, 10.0 + 6.4, 10.6, 1.25), (0.0, 10.0 - 6.4, 10.6, 1.25),
                             (-5.3, 10.0, 1.25, 10.6), (5.3, 10.0, 1.25, 10.6)]:
        base.rbox(mb, bx, by, 3.0, bw, bh, 1.3, 'stone_pale', (0.84, 0.8, 0.72),
                  {'round': 0.4, 'seg': 2})
    # carved rune glyph in glowing paint
    base.rnd_rune_glyph(mb, 0, 10.0, 3.15, 7.2, 10.2, (1.0, 0.9, 0.62), seed=7, depth=2.0, cell='paint')
    # corner studs
    for sx in (-1, 1):
        for sy in (-1, 1):
            base.ball(mb, sx * 5.6, 10.0 + sy * 7.6, 3.4, 1.1, 1.1, 0.8, 'iron',
                      (0.82, 0.86, 0.95), {'sides': 6, 'rings': 3})
    xform(mb, start, rx=-0.16, rz=0.07, ry=0.3, ox=0.5, oy=0.6, oz=0.0, pivot=(0.0, 10.0, 0.0))
    # mossy base pebbles + grass tuft
    base.ball(mb, -6.4, 2.2, 3.6, 3.2, 2.0, 2.8, 'stone', (0.88, 0.84, 0.74), {'sides': 7, 'rings': 4})
    base.ball(mb, 5.8, 1.9, 4.4, 2.4, 1.5, 2.2, 'moss', base.vary(MOSS, 24, 0.06), {'sides': 7, 'rings': 3})
    base.tuft(mb, 6.8, 1.4, 2.2, 7.0, (0.84, 1.0, 0.72), seed=33, blades=3)
    return mb


def build_item_scroll():
    mb = base.MB()
    sy = 5.2
    # rolled parchment lying along X, coiled ends visible
    base.pole(mb, (-13.5, sy, 0), (13.5, sy, 0), 4.1, 4.1, 'parchment', (0.98, 0.94, 0.82),
              {'sides': 12, 'rings': 6, 'caps': True, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # inner coiled paper discs on both ends
    for sx in (-1, 1):
        base.disc(mb, sx * 14.2, sy, 0, 3.9, 'parchment', (0.86, 0.8, 0.66), sides=12, normal=(sx, 0, 0))
        base.ring(mb, sx * 14.4, sy, 0, 2.9, 0.5, axis=(sx, 0, 0), cell='parchment',
                  col=(0.72, 0.64, 0.48), opts={'segs': 10, 'tubes': 4})
        base.ring(mb, sx * 14.5, sy, 0, 1.5, 0.4, axis=(sx, 0, 0), cell='parchment',
                  col=(0.68, 0.6, 0.45), opts={'segs': 8, 'tubes': 4})
    # wooden dowel end caps
    for sx in (-1, 1):
        base.pole(mb, (sx * 13.2, sy, 0), (sx * 16.4, sy, 0), 1.5, 1.1, 'wood_pale', (0.86, 0.76, 0.56),
                  {'sides': 8, 'rings': 3, 'caps': True})
    # crimson ribbon tied around the middle (radius clears the roll, tube rests near the ground)
    base.ring(mb, 0.5, sy, 0, 4.15, 0.85, axis=(1, 0, 0), cell='cloth', col=(0.82, 0.3, 0.24),
              opts={'segs': 14, 'tubes': 5})
    base.ring(mb, 3.2, sy, 0, 4.15, 0.7, axis=(1, 0, 0), cell='cloth', col=(0.7, 0.24, 0.2),
              opts={'segs': 14, 'tubes': 5})
    # ribbon tails curling on the ground
    tail_pts = [(2.0, 3.0, 4.8), (3.8, 1.9, 8.2), (6.6, 1.2, 9.8), (9.2, 1.0, 8.0)]
    ribbon(mb, tail_pts, [1.2, 1.4, 1.2, 0.7], [0.35, 0.4, 0.35, 0.25], 'cloth',
           lambda i, si, t, ang: (0.86, 0.32, 0.26), plane='xz')
    # wax seal medallion pressed onto the ribbon
    base.ring(mb, 0.5, 9.1, 0, 1.9, 0.55, axis=(0, 1, 0), cell='gold', col=(0.9, 0.82, 0.62),
              opts={'segs': 10, 'tubes': 4})
    base.disc(mb, 0.5, 9.6, 0, 1.55, 'gold', (1.0, 0.9, 0.6), sides=10)
    return mb


def _sword_hilt(mb, x_guard, y, z, style='straight'):
    """Crossguard, grip and pommel for a flat-lying sword along +X."""
    # crossguard: curved bar across Z (slightly bent toward the blade)
    if style == 'straight':
        base.rbox(mb, x_guard, y, 0, 2.6, 2.2, 13.0, 'iron', (0.9, 0.92, 0.98),
                  {'round': 0.5, 'seg': 2, 'col_top': (1.0, 0.98, 0.95), 'col_bot': (0.78, 0.8, 0.86)})
        for sz in (-1, 1):
            base.ball(mb, x_guard, y, sz * 6.2, 1.7, 1.5, 1.7, 'gold', (0.98, 0.9, 0.7), {'sides': 6, 'rings': 3})
    else:
        for sz in (-1, 1):
            base.ball(mb, x_guard + 0.4, y, sz * 4.6, 2.6, 2.0, 4.4, 'gold', (0.96, 0.86, 0.62),
                      {'sides': 7, 'rings': 4})
        base.ball(mb, x_guard, y, 0, 2.4, 1.9, 2.6, 'iron', (0.86, 0.9, 0.96), {'sides': 6, 'rings': 3})
    # grip along X, leather-wrapped
    gx0 = x_guard - 1.4
    base.pole(mb, (gx0, y, 0), (gx0 - 10.4, y, 0), 1.55, 1.4, 'leather', (0.72, 0.56, 0.38),
              {'sides': 8, 'rings': 4, 'caps': True, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    for k in range(4):
        base.ring(mb, gx0 - 2.2 - k * 2.4, y, 0, 1.58, 0.42, axis=(1, 0, 0), cell='leather',
                  col=(0.62, 0.46, 0.3), opts={'segs': 8, 'tubes': 4})
    # pommel
    base.ball(mb, gx0 - 11.6, y, 0, 2.5, 1.7, 2.5, 'gold', (0.96, 0.88, 0.66), {'sides': 7, 'rings': 4})
    base.ring(mb, gx0 - 10.4, y, 0, 1.55, 0.42, axis=(1, 0, 0), cell='iron', col=(0.82, 0.86, 0.94),
              opts={'segs': 8, 'tubes': 4})


def build_item_sword():
    mb = base.MB()
    y = 1.98
    # straight double-edged blade lying flat along +X, tapered tip
    spine = [(-10.0, y, 0.0), (-4.0, y, 0.0), (2.0, y, 0.0), (8.0, y, 0.0),
             (14.0, y, 0.0), (19.0, y, 0.0), (24.0, y, 0.0), (28.0, y, 0.0)]
    widths = [3.3, 3.3, 3.2, 3.0, 2.7, 2.2, 1.5, 0.05]
    thick = [1.3, 1.3, 1.25, 1.2, 1.1, 0.9, 0.6, 0.05]
    def col_blade(i, si, t, ang):
        edge = 0.92 + 0.1 * (1 if si in (0, 2) else 0)
        return (min(1.0, 0.97 * edge), min(1.0, 0.98 * edge), min(1.0, 1.0 * edge))
    blade(mb, spine, widths, thick, 'iron', col_blade, plane='xz')
    # fuller ridge highlight strip along the blade centre
    base.pole(mb, (-9.4, y + 1.15, 0), (18.5, y + 0.95, 0), 0.7, 0.45, 'iron', (0.72, 0.76, 0.86),
              {'sides': 6, 'rings': 3, 'caps': True})
    _sword_hilt(mb, -12.2, y, 0, 'straight')
    return mb


def build_item_scimitar():
    mb = base.MB()
    y = 1.98
    # curved blade sweeping forward and up in the XZ plane, hooked tip
    spine = []
    for i in range(10):
        t = i / 9.0
        x = -9.0 + 40.0 * t
        z = 1.2 + 10.5 * math.sin(t * 2.3) - 4.0 * t
        spine.append((x, y, z))
    widths = [2.9, 3.4, 3.9, 4.3, 4.6, 4.6, 4.1, 3.1, 1.8, 0.08]
    thick = [1.25, 1.3, 1.35, 1.35, 1.35, 1.3, 1.2, 1.0, 0.7, 0.05]
    blade(mb, spine, widths, thick, 'iron', lambda i, si, t, ang: (0.97, 0.98, 1.0) if si in (0, 2) else (0.84, 0.86, 0.92), plane='xz')
    # curved guard (gold crescent)
    base.ball(mb, -9.0, y, 0.6, 2.6, 1.8, 2.7, 'iron', (0.9, 0.93, 0.99), {'sides': 7, 'rings': 4})
    for sz in (-1, 1):
        base.ball(mb, -9.2, y, sz * 4.4 + 1.1, 2.1, 1.7, 3.4, 'gold', (0.97, 0.87, 0.63), {'sides': 7, 'rings': 4})
    # grip and pommel
    gx = -11.2
    base.pole(mb, (gx, y, 0.9), (gx - 10.0, y, 1.6), 1.5, 1.35, 'leather', (0.72, 0.56, 0.38),
              {'sides': 8, 'rings': 4, 'caps': True})
    for k in range(3):
        base.ring(mb, gx - 1.8 - k * 2.4, y, 0.9 + k * 0.17, 1.56, 0.4, axis=(1, 0.0, 0.07),
                  cell='leather', col=(0.62, 0.46, 0.3), opts={'segs': 8, 'tubes': 4})
    base.ball(mb, gx - 11.6, y, 1.7, 2.3, 1.6, 2.3, 'gold', (0.97, 0.88, 0.64), {'sides': 7, 'rings': 4})
    return mb


def build_item_axe():
    mb = base.MB()
    y = 2.6
    by = 2.6
    # wooden haft lying along +X
    base.pole(mb, (-23.0, y, 0.0), (14.0, y, 0.0), 1.8, 1.65, 'wood_dark', (0.88, 0.78, 0.62),
              {'sides': 9, 'rings': 6, 'caps': True, 'bulge': 0.1, 'seed': 14})
    base.pole(mb, (-23.0, y, 0.0), (-15.0, y, 0.0), 1.9, 1.85, 'leather', (0.7, 0.55, 0.38),
              {'sides': 9, 'rings': 3, 'caps': False})
    for k in range(3):
        base.ring(mb, -21.2 + k * 2.2, y, 0.0, 1.92, 0.44, axis=(1, 0, 0), cell='leather',
                  col=(0.6, 0.44, 0.28), opts={'segs': 9, 'tubes': 4})
    # iron ferrule cap at the butt
    base.ball(mb, -23.9, y, 0.0, 2.1, 2.0, 2.1, 'iron', (0.86, 0.9, 0.96), {'sides': 7, 'rings': 4})
    # curved crescent bit: broad blade flaring from the haft toward +Z
    spine = [(10.5, by, 1.2), (14.0, by, 6.2), (19.5, by, 8.4), (24.6, by, 5.0), (26.0, by, -1.6),
             (22.0, by, -5.6), (16.5, by, -4.4), (13.0, by, -2.0)]
    widths = [2.6, 4.6, 6.4, 6.2, 4.6, 3.6, 2.8, 1.5]
    thick = [1.7, 2.0, 2.1, 1.9, 1.6, 1.3, 1.1, 0.8]
    blade(mb, spine, widths, thick, 'iron', lambda i, si, t, ang: (1.0, 0.98, 0.94) if si in (0, 2) else (0.8, 0.83, 0.9), plane='xz')
    # bronze inset + collar where the bit meets the haft
    base.ring(mb, 11.8, y, 0.6, 1.95, 0.6, axis=(1, 0, 0), cell='gold', col=(0.9, 0.8, 0.58),
              opts={'segs': 10, 'tubes': 5})
    base.ball(mb, 15.2, by, 2.6, 2.2, 1.8, 2.2, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3})
    return mb


def build_item_mace():
    mb = base.MB()
    hy = 5.5
    # wooden haft leaning up from the ground to the resting head
    base.pole(mb, (-22.0, 2.1, 0.0), (12.6, hy - 0.6, 0.0), 1.9, 1.95, 'wood_dark', (0.9, 0.8, 0.64),
              {'sides': 9, 'rings': 5, 'caps': True, 'bulge': 0.1})
    base.pole(mb, (-22.0, 2.1, 0.0), (-14.0, 2.4, 0.0), 2.0, 2.0, 'leather', (0.72, 0.56, 0.38),
              {'sides': 9, 'rings': 3, 'caps': False})
    base.ball(mb, -22.8, 2.05, 0.0, 2.0, 1.8, 2.0, 'gold', (0.94, 0.85, 0.62), {'sides': 7, 'rings': 4})
    # flanged mace head: heavy iron ball resting on the ground with six flanges
    base.ball(mb, 16.0, hy, 0.0, 7.4, 5.4, 7.4, 'iron', (0.92, 0.93, 0.98),
              {'sides': 12, 'rings': 8, 'col_top': (1.0, 0.98, 0.9), 'col_bot': (0.78, 0.8, 0.86)})
    for k in range(6):
        a = TAU * k / 6 + 0.35
        fx = math.cos(a) * 5.9
        fz = math.sin(a) * 5.9
        fy = hy + 0.6 * math.sin(k * 2.1)
        base.ball(mb, 16.0 + fx, fy, fz, 2.2, 3.2, 2.2, 'iron',
                  (0.98, 0.95, 0.86), {'sides': 6, 'rings': 4})
        base.ball(mb, 16.0 + fx * 1.15, fy, fz * 1.15, 1.2, 1.4, 1.2, 'gold',
                  (0.98, 0.9, 0.66), {'sides': 6, 'rings': 3})
    base.ball(mb, 21.8, hy, 0.0, 2.4, 2.4, 2.4, 'gold', (0.97, 0.88, 0.62), {'sides': 7, 'rings': 4})
    # collar ring joining haft and head
    base.ring(mb, 11.6, hy - 1.4, 0.0, 2.5, 1.15, axis=(1, 0.08, 0.0), cell='gold', col=(0.92, 0.82, 0.6),
              opts={'segs': 10, 'tubes': 5})
    return mb


def build_item_staff():
    mb = base.MB()
    y = 2.5
    fy = 4.15
    # gnarled wooden staff lying along +X with an ornate crystal finial
    spine = [(-30.0, y, 0.4), (-16.0, y, 0.0), (0.0, y, 0.4), (14.0, y, 0.1), (25.0, y, 0.5)]
    base.pole(mb, spine[0], spine[4], 1.55, 1.35, 'wood_dark', (0.88, 0.76, 0.58),
              {'sides': 9, 'rings': 7, 'caps': True, 'bulge': 0.12, 'seed': 5})
    # twisted vine wrapped around the shaft
    for k in range(5):
        x = -24 + k * 9.5
        base.ring(mb, x, y + 0.2 * math.sin(k), 0.2, 1.55, 0.55, axis=(1, 0.1 * math.cos(k), 0.0),
                  cell='leather', col=(0.72, 0.56, 0.36), opts={'segs': 9, 'tubes': 4})
    # butt ferrule
    base.pole(mb, (-30.0, y, 0.4), (-32.8, y, 0.4), 1.65, 1.1, 'iron', (0.82, 0.86, 0.94),
              {'sides': 8, 'rings': 3, 'caps': True})
    # ornate gold collar cradling the crystal
    for k in range(4):
        a = TAU * k / 4 + 0.4
        base.pole(mb, (25.0, y, 0.5), (28.6 + math.cos(a) * 1.2, fy + 0.3 * math.sin(a), 0.5 + math.sin(a) * 3.4),
                  1.3, 0.7, 'gold', (0.96, 0.86, 0.62), {'sides': 7, 'rings': 3, 'caps': True})
    base.ring(mb, 25.0, y, 0.5, 1.75, 0.6, axis=(1, 0, 0), cell='gold', col=(0.94, 0.84, 0.6),
              opts={'segs': 10, 'tubes': 5})
    # faceted crystal finial resting on the ground at the staff tip
    start = len(mb.pos)
    base.crystal(mb, 0, 0, 0, 3.6, 14.0, (0.86, 0.94, 1.0), seed=3, sides=6, cell='crystal',
                 opts={'rings': [(0.0, 0.5, 0.72), (0.2, 0.95, 0.92), (0.6, 1.0, 1.0), (0.9, 0.6, 1.08), (1.0, 0.0, 1.1)]})
    xform(mb, start, rx=0.0, ry=0.0, rz=-math.pi * 0.5, ox=25.4, oy=fy, oz=0.5)
    # small orbiting beads of light around the finial
    for k in range(3):
        a = TAU * k / 3 + 0.7
        base.ball(mb, 30.8 + math.cos(a) * 0.8, fy + 1.4 + math.sin(a) * 2.4, 0.5 + math.sin(a) * 1.6,
                  0.9, 0.9, 0.9, 'crystal', (0.95, 0.98, 1.0), {'sides': 6, 'rings': 3})
    return mb


def build_item_wand():
    mb = base.MB()
    y = 2.3
    ty = 3.7
    # slender twisted wand lying along +X with an ember-gem tip
    base.pole(mb, (-16.0, y, 0.0), (8.0, y, 0.0), 1.5, 1.0, 'wood', (0.86, 0.74, 0.56),
              {'sides': 9, 'rings': 6, 'caps': True, 'bulge': 0.14, 'seed': 4})
    # twisted vine bands along the wand
    for k in range(4):
        x = -12 + k * 4.6
        base.ring(mb, x, y + 0.1 * math.sin(k * 2.0), 0.15 * math.cos(k * 1.4), 1.3, 0.5,
                  axis=(1, 0.3 * math.sin(k * 2.0), 0.0), cell='leather', col=(0.72, 0.56, 0.36),
                  opts={'segs': 9, 'tubes': 4})
    # gold ferrule cuff near the tip
    base.ring(mb, 8.4, y, 0.0, 1.4, 0.85, axis=(1, 0, 0), cell='gold', col=(0.95, 0.86, 0.62),
              opts={'segs': 10, 'tubes': 5})
    # curved gold prongs cradling the ember crystal
    for sz in (-1, 1):
        pts = [(8.8, y + 0.3, sz * 1.4), (11.6, ty, sz * 2.4), (15.0, ty, sz * 1.0)]
        base.pole(mb, pts[0], pts[1], 1.0, 0.8, 'gold', (0.96, 0.86, 0.62), {'sides': 7, 'rings': 3, 'caps': True})
        base.pole(mb, pts[1], pts[2], 0.8, 0.5, 'gold', (0.9, 0.8, 0.58), {'sides': 7, 'rings': 2, 'caps': True})
    # ember crystal at the tip (prism lying along +X)
    start = len(mb.pos)
    base.crystal(mb, 0, 0, 0, 3.0, 11.0, (1.0, 0.7, 0.42), seed=2, sides=6, cell='crystal',
                 opts={'rings': [(0.0, 0.45, 0.74), (0.2, 0.92, 0.92), (0.55, 1.0, 1.0), (0.9, 0.55, 1.08), (1.0, 0.0, 1.12)]})
    xform(mb, start, rx=0.0, ry=0.0, rz=math.pi * 0.5, ox=14.4, oy=ty, oz=0.0)
    return mb


def build_item_orb():
    mb = base.MB()
    # faceted crystal orb cradled on a small ornate brass stand
    base.lathe(mb, 0, 0, [(0.0, 5.4, 0.86), (1.4, 4.8, 0.96), (2.4, 4.2, 0.92)], 10, 'iron',
               (0.84, 0.86, 0.92), {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    base.ring(mb, 0, 1.6, 0, 4.9, 0.9, axis=(0, 1, 0), cell='gold', col=(0.94, 0.84, 0.6),
              opts={'segs': 14, 'tubes': 5})
    # claw prongs holding the orb
    for k in range(4):
        a = TAU * k / 4 + 0.5
        px, pz = math.cos(a) * 4.4, math.sin(a) * 4.4
        base.pole(mb, (px, 2.2, pz), (px * 0.82, 6.4, pz * 0.82), 1.1, 0.7, 'gold',
                  (0.96, 0.86, 0.62), {'sides': 7, 'rings': 3, 'caps': True})
    # glowing orb (slightly squashed, ridged rings)
    rings = []
    for k in range(11):
        phi = -math.pi * 0.5 + math.pi * k / 10
        rr = math.cos(phi) * 6.4
        y = 11.2 + math.sin(phi) * 6.2
        rings.append((y, 0, 0, max(0.2, rr), max(0.2, rr)))
    def col_orb(ri, si, t, ang):
        core = 0.86 + 0.16 * math.sin(ang * 3.0 + ri * 0.9)
        return (min(1.0, 0.72 * core + 0.2), min(1.0, 0.9 * core + 0.1), min(1.0, 1.0 * core))
    loft_y(mb, rings, 12, 'crystal', col_orb, uv_rect=(0.0, 1.0, 0.0, 1.0))
    # orbiting sparkle beads
    for k in range(3):
        a = TAU * k / 3 + 0.2
        base.ball(mb, math.cos(a) * 7.8, 11.2 + 2.4 * math.sin(k * 2.2), math.sin(a) * 7.8,
                  1.0, 1.0, 1.0, 'crystal', (0.98, 0.99, 1.0), {'sides': 6, 'rings': 3})
    return mb


def build_item_tome():
    mb = base.MB()
    # thick leather-bound grimoire lying flat, spine along X
    start = len(mb.pos)
    # cover slabs (top & bottom)
    base.rbox(mb, 0, 3.0, 0, 22.0, 1.5, 16.0, 'leather', (0.72, 0.48, 0.28),
              {'round': 0.4, 'seg': 2, 'noise': 0.3, 'seed': 7, 'col_top': (0.86, 0.62, 0.38),
               'col_bot': (0.62, 0.4, 0.22)})
    # inner leather cover top (raised panel)
    base.rbox(mb, 0, 4.5, 0, 21.0, 1.0, 15.0, 'leather', (0.82, 0.6, 0.36),
              {'round': 0.35, 'seg': 2, 'noise': 0.25, 'seed': 9})
    # gold frame on the cover
    base.rrect_frame(mb, 0, 4.9, 0, 16.5, 11.0, 1.3, 1.0, 'gold', (0.94, 0.84, 0.6),
                     {'round': 0.4, 'seg': 2})
    # spine along -X with raised bands
    base.pole(mb, (-11.0, 3.8, -8.0), (-11.0, 3.8, 8.0), 2.2, 2.2, 'leather', (0.58, 0.38, 0.2),
              {'sides': 9, 'rings': 5, 'caps': True})
    for k in range(4):
        base.ring(mb, -11.0, 3.8, -6.0 + k * 4.0, 2.3, 0.55, axis=(0, 0, 1), cell='gold',
                  col=(0.9, 0.8, 0.56), opts={'segs': 10, 'tubes': 4})
    # brass corner clasps
    for sx in (-1, 1):
        for sz in (-1, 1):
            base.rbox(mb, sx * 9.0, 4.9, sz * 6.2, 3.2, 1.2, 3.2, 'iron', (0.86, 0.88, 0.94),
                      {'round': 0.5, 'seg': 2})
            base.ball(mb, sx * 9.0, 5.5, sz * 6.2, 1.0, 0.8, 1.0, 'gold', (0.96, 0.86, 0.62),
                      {'sides': 6, 'rings': 3})
    # clasp strap across the pages on +X
    base.rbox(mb, 9.6, 4.6, 0, 2.4, 1.3, 10.4, 'gold', (0.92, 0.8, 0.56),
              {'round': 0.5, 'seg': 2})
    # pages showing along the +X fore-edge (gilded parchment sheets)
    for k in range(4):
        base.rbox(mb, 10.2 + k * 0.28, 4.1 - k * 0.1, 0, 0.5, 2.0, 12.0, 'parchment',
                  (0.96, 0.92, 0.82), {'round': 0.3, 'seg': 1, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # embossed rune medallion on the cover (glyph built upright then laid flat)
    base.disc(mb, -1.0, 5.16, 0, 3.2, 'gold', (0.95, 0.84, 0.6), sides=10)
    gstart = len(mb.pos)
    base.rnd_rune_glyph(mb, 0, 0, 0, 4.0, 4.6, (0.86, 0.7, 0.42), seed=5, depth=0.9, cell='paint')
    xform(mb, gstart, rx=math.pi * 0.5, ox=-1.0, oy=5.22, oz=0.0)
    # ribbon bookmark trailing out from the pages
    ribbon(mb, [(10.5, 2.9, 4.4), (12.4, 1.4, 6.2), (15.0, 0.9, 5.2), (16.2, 0.6, 2.8)],
           [0.9, 1.0, 0.9, 0.6], [0.3, 0.32, 0.28, 0.2], 'cloth', lambda i, si, t, ang: (0.84, 0.3, 0.26), plane='xz')
    return mb


def build_item_bow():
    mb = base.MB()
    yb = 2.25
    # recurve bow lying flat in the XZ plane: arc limbs on the -X side, string on the +X side
    # Limb polyline from top nock (z+) curving out toward -X and back to bottom nock
    limb_top = [(-2.2, yb, 10.0), (-7.5, yb, 12.2), (-13.0, yb, 10.6), (-16.6, yb, 5.2), (-15.2, yb, 0.0)]
    limb_bot = [(-16.6, yb, -5.2), (-13.0, yb, -10.6), (-7.5, yb, -12.2), (-2.2, yb, -10.0)]
    def col_wood(i, si, t, ang):
        return (0.9 + 0.08 * math.sin(i * 1.1), 0.8, 0.62)
    loft_planar(mb, limb_top, [1.5, 2.1, 2.4, 2.2, 1.7], [1.3, 1.7, 1.8, 1.6, 1.2], 'wood_dark', col_wood, plane='xz', sides=8)
    loft_planar(mb, limb_bot, [1.7, 2.2, 2.4, 2.1], [1.2, 1.6, 1.8, 1.4], 'wood_dark', col_wood, plane='xz', sides=8)
    # grip wrapping in the middle (leather + gold bands)
    base.pole(mb, (-15.6, yb, -2.4), (-15.6, yb, 2.4), 1.75, 1.75, 'leather', (0.72, 0.56, 0.36),
              {'sides': 9, 'rings': 4, 'caps': True})
    for k in (-1, 1):
        base.ring(mb, -15.6, yb, k * 1.9, 1.8, 0.42, axis=(0, 0, 1), cell='gold',
                  col=(0.94, 0.84, 0.6), opts={'segs': 10, 'tubes': 4})
    # horn tips / nock caps at both limb ends
    for sz in (1, -1):
        base.ball(mb, -2.2, yb, sz * 10.0, 1.5, 1.4, 1.9, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3})
        base.ring(mb, -3.4, yb, sz * 10.4, 1.4, 0.5, axis=(1, 0, 0), cell='iron',
                  col=(0.84, 0.88, 0.96), opts={'segs': 8, 'tubes': 4})
    # bow string stretched between the nocks along +X
    base.pole(mb, (-2.0, yb, 9.6), (-2.0, yb, -9.6), 0.85, 0.85, 'cloth', (0.9, 0.88, 0.8),
              {'sides': 6, 'rings': 4, 'caps': True})
    # cloth binding wrap around the grip
    base.ring(mb, -15.6, yb, 0.0, 1.82, 0.4, axis=(0, 0, 1), cell='cloth', col=(0.8, 0.36, 0.3),
              opts={'segs': 12, 'tubes': 4})
    return mb


def build_item_shield():
    mb = base.MB()
    # round shield lying flat (slightly tilted for silhouette), domed boss, iron rim
    start = len(mb.pos)
    # wooden plank disc body (top rim and dome)
    base.lathe(mb, 0, 0, [(0.0, 15.0, 0.78), (1.6, 15.0, 0.86), (3.4, 13.8, 0.92), (5.2, 11.0, 0.96), (6.6, 7.2, 1.0)], 20, 'wood_dark',
               (0.9, 0.78, 0.6), {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # plank seams across the face (6 planks, slightly raised ribs)
    for k in range(6):
        off = -12.5 + k * 5.0
        base.rbox(mb, 0, 3.8 + 1.8 * (1 - abs(off) / 15.0), off, 22.0 * math.sqrt(max(0.1, 1 - (off / 15.0) ** 2)), 0.9, 0.7, 'wood',
                  (0.78, 0.66, 0.48), {'round': 0.4, 'seg': 1})
    # iron rim ring
    base.ring(mb, 0, 2.2, 0, 15.1, 1.6, axis=(0, 1, 0), cell='iron', col=(0.86, 0.9, 0.98),
              opts={'segs': 26, 'tubes': 6})
    # gold studs on the rim
    for k in range(8):
        a = TAU * k / 8 + 0.3
        base.ball(mb, math.cos(a) * 15.2, 3.3, math.sin(a) * 15.2, 1.7, 1.3, 1.7, 'gold',
                  (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3})
    # central iron boss dome
    base.lathe(mb, 0, 0, [(6.2, 5.2, 0.9), (8.2, 4.2, 0.96), (9.4, 2.4, 1.0), (10.0, 0.6, 1.0)], 12, 'iron',
               (0.92, 0.9, 0.86), {'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    base.ball(mb, 0, 9.6, 0, 1.3, 1.2, 1.3, 'gold', (0.98, 0.9, 0.68), {'sides': 6, 'rings': 3})
    # leather straps curling behind (for the silhouette)
    for k in (-1, 1):
        pts = [(-1.0 + k * 2.4, 1.2, -14.0), (-1.0 + k * 2.6, 0.8, -18.4), (1.4 + k * 2.2, 0.7, -20.4)]
        ribbon(mb, pts, [1.3, 1.5, 0.9], [0.45, 0.5, 0.35], 'leather',
               lambda i, si, t, ang: (0.68, 0.52, 0.34), plane='xz')
    xform(mb, start, rx=0.0, rz=0.0, ry=0.0, ox=0, oy=0.0, oz=0)
    return mb


def build_item_helm():
    mb = base.MB()
    # steel helm: rounded dome with crest ridge, brow band, nasal guard and cheek plates
    rings = [
        (0.0, 0, 0, 6.6, 6.8),
        (1.2, 0, 0, 8.2, 8.4),
        (3.6, 0, 0, 8.8, 8.9),
        (6.4, 0, 0, 8.4, 8.2),
        (9.2, 0, 0, 7.0, 6.8),
        (11.6, 0, 0, 4.8, 4.6),
        (13.4, 0, 0, 2.4, 2.2),
        (14.4, 0, 0, 0.5, 0.5),
    ]
    loft_y(mb, rings, 12, 'iron', lambda ri, si, t, ang: (0.92 + 0.1 * math.sin(ang * 2.0 + ri * 0.5), 0.93, 0.99), uv_rect=(0.0, 1.0, 0.0, 1.0))
    # brow band
    base.ring(mb, 0, 3.2, 0, 8.8, 1.1, axis=(0, 1, 0), cell='iron', col=(0.98, 0.94, 0.86),
              opts={'segs': 18, 'tubes': 5})
    # gold crest ridge running front-to-back over the dome
    spine = [(0.0, 8.8, -8.2), (0.0, 12.6, -5.6), (0.0, 15.2, 0.0), (0.0, 13.2, 5.4), (0.0, 9.2, 8.4)]
    loft_planar(mb, spine, [1.3, 2.0, 2.4, 2.0, 1.2], [1.6, 2.2, 2.6, 2.2, 1.4], 'iron',
                lambda i, si, t, ang: (1.0, 0.94, 0.82), plane='yz', sides=6)
    # gold edging along the crest
    for sx in (-1, 1):
        base.pole(mb, (sx * 0.9, 8.9, -8.0), (sx * 0.9, 13.2, -5.4), 0.8, 0.7, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3, 'caps': True})
        base.pole(mb, (sx * 0.9, 13.6, -3.6), (sx * 0.9, 15.0, 0.0), 0.8, 0.6, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3, 'caps': True})
    # nasal guard & cheek guards framing the face opening (front is +Z)
    base.rbox(mb, 0, 5.6, 8.9, 2.2, 8.4, 1.3, 'iron', (0.86, 0.88, 0.95), {'round': 0.5, 'seg': 2})
    base.rbox(mb, 0, 10.4, 8.4, 9.6, 1.4, 1.3, 'iron', (0.96, 0.94, 0.88), {'round': 0.5, 'seg': 2})
    for sx in (-1, 1):
        base.rbox(mb, sx * 6.9, 4.4, 6.4, 2.6, 8.8, 1.2, 'iron', (0.86, 0.88, 0.95), {'round': 0.5, 'seg': 2, 'ry': sx * -0.28})
        base.ball(mb, sx * 6.9, 1.55, 7.0, 1.5, 1.3, 1.5, 'gold', (0.95, 0.85, 0.6), {'sides': 6, 'rings': 3})
    # cheek guard rivets
    for sx in (-1, 1):
        for k in range(2):
            base.ball(mb, sx * 6.8, 3.4 + k * 3.2, 8.5, 0.8, 0.8, 0.8, 'iron', (0.7, 0.74, 0.84), {'sides': 5, 'rings': 3})
    return mb


def build_item_cuirass():
    mb = base.MB()
    # steel breastplate standing upright: sculpted chest plate, pauldrons and straps
    # torso shell: broad chest tapering to waist, front +Z bulging
    rings = [
        (0.0, 0, 0, 6.4, 5.2),
        (2.2, 0, 0.6, 7.6, 6.2),
        (6.4, 0, 1.1, 8.8, 6.8),
        (11.2, 0, 0.8, 9.4, 6.4),
        (15.0, 0, 0.2, 8.6, 5.6),
        (17.6, 0, 0, 7.2, 4.6),
        (18.4, 0, 0, 6.4, 4.2),
    ]
    loft_y(mb, rings, 14, 'iron', lambda ri, si, t, ang: (0.9 + 0.08 * math.sin(ang * 2.0 + ri * 0.7), 0.92 + 0.06 * math.sin(ang * 1.0), 1.0), uv_rect=(0.0, 1.0, 0.0, 1.0))
    # raised central chest ridge
    spine = [(0.0, 3.4, 6.8), (0.0, 7.8, 8.2), (0.0, 12.6, 7.6), (0.0, 16.0, 5.8)]
    loft_planar(mb, spine, [1.1, 1.5, 1.6, 1.2], [1.0, 1.4, 1.5, 1.1], 'iron',
                lambda i, si, t, ang: (0.99, 0.96, 0.9), plane='yz', sides=6)
    # embossed gold sigil disc on the chest
    base.disc(mb, 0, 11.6, 9.6, 2.9, 'gold', (0.96, 0.84, 0.56), sides=10, normal=(0, 0.55, 0.84))
    # pauldrons: layered rounded shoulder plates
    for sx in (-1, 1):
        base.ball(mb, sx * 9.2, 15.6, 0.4, 4.8, 4.0, 4.6, 'iron', (0.94, 0.92, 0.84), {'sides': 9, 'rings': 5})
        base.ball(mb, sx * 10.4, 13.4, 0.4, 3.6, 2.6, 4.2, 'iron', (0.86, 0.86, 0.8), {'sides': 8, 'rings': 4})
        base.ball(mb, sx * 10.6, 17.2, 0.4, 2.2, 1.6, 2.6, 'gold', (0.95, 0.84, 0.6), {'sides': 7, 'rings': 3})
    # leather shoulder straps
    for sx in (-1, 1):
        pts = [(sx * 7.2, 17.4, 4.0), (sx * 4.8, 16.8, 5.4), (sx * 2.4, 15.8, 6.0)]
        ribbon(mb, pts, [1.2, 1.2, 1.1], [0.5, 0.55, 0.5], 'leather', lambda i, si, t, ang: (0.68, 0.52, 0.34), plane='xy')
    # waist belt with gold buckle
    base.ring(mb, 0, 4.4, 0.6, 7.8, 1.3, axis=(0.05, 1, 0), cell='leather', col=(0.66, 0.5, 0.32),
              opts={'segs': 16, 'tubes': 5})
    base.ring(mb, 0, 4.8, 7.0, 1.8, 0.7, axis=(0, 0, 1), cell='gold', col=(0.96, 0.86, 0.62),
              opts={'segs': 10, 'tubes': 4})
    return mb


def build_item_greaves():
    mb = base.MB()
    # pair of steel greaves standing side by side, knee caps forward (+Z)
    for sx in (-5.6, 5.6):
        rings = [
            (0.0, sx, 0.6, 3.1, 3.6),
            (2.4, sx, 0.9, 3.4, 4.2),
            (7.4, sx, 1.2, 3.6, 4.3),
            (10.4, sx, 1.4, 4.3, 4.7),
            (14.4, sx, 1.0, 4.0, 4.2),
            (17.2, sx, 0.6, 3.2, 3.4),
            (18.0, sx, 0.4, 2.2, 2.2),
        ]
        loft_y(mb, rings, 12, 'iron', lambda ri, si, t, ang: (0.9 + 0.08 * math.sin(ang * 2.0 + ri * 0.7), 0.92, 1.0), uv_rect=(0.0, 1.0, 0.0, 1.0))
        # knee cap boss
        base.ball(mb, sx, 12.2, 5.0, 3.2, 2.7, 2.1, 'iron', (0.98, 0.94, 0.86), {'sides': 8, 'rings': 5})
        base.ball(mb, sx, 12.2, 6.4, 1.4, 1.2, 1.0, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3})
        # vertical ridge
        base.pole(mb, (sx, 1.2, 4.2), (sx, 10.4, 4.4), 0.9, 0.7, 'iron', (0.8, 0.82, 0.88), {'sides': 6, 'rings': 3, 'caps': True})
        # leather straps at the top
        base.ring(mb, sx, 16.2, 0.6, 3.5, 0.65, axis=(0, 1, 0), cell='leather', col=(0.68, 0.52, 0.34),
                  opts={'segs': 12, 'tubes': 4})
    # connecting hip belt
    base.ring(mb, 0, 17.8, 0.5, 8.0, 1.2, axis=(0.0, 1, 0), cell='leather', col=(0.64, 0.48, 0.3),
              opts={'segs': 18, 'tubes': 5})
    return mb


def build_item_boots():
    mb = base.MB()
    # pair of sturdy leather boots standing side by side, toes forward (+Z)
    for sx in (-5.2, 5.2):
        # foot: rounded toe extending forward
        base.ball(mb, sx, 2.1, 3.4, 3.4, 2.1, 5.4, 'leather', (0.78, 0.6, 0.4), {'sides': 10, 'rings': 6})
        # ankle shaft
        rings = [
            (0.8, sx, -0.2, 3.2, 3.3),
            (4.2, sx, -0.3, 3.3, 3.3),
            (8.2, sx, -0.2, 3.5, 3.4),
            (10.4, sx, 0.0, 3.7, 3.5),
        ]
        loft_y(mb, rings, 10, 'leather', lambda ri, si, t, ang: (0.84 + 0.1 * math.sin(ang * 2.0 + ri), 0.68, 0.46), uv_rect=(0.0, 1.0, 0.0, 1.0))
        # folded cuff at the top (cloth trim)
        base.ring(mb, sx, 10.4, 0.0, 3.8, 1.1, axis=(0, 1, 0), cell='leather', col=(0.86, 0.72, 0.54),
                  opts={'segs': 12, 'tubes': 5})
        base.ring(mb, sx, 9.6, 0.0, 3.85, 0.45, axis=(0, 1, 0), cell='gold', col=(0.92, 0.82, 0.58),
                  opts={'segs': 12, 'tubes': 4})
        # sole rim
        base.ring(mb, sx, 0.85, 0.4, 3.6, 0.7, axis=(0, 1, 0), cell='wood_dark', col=(0.64, 0.54, 0.4),
                  opts={'segs': 14, 'tubes': 4})
        # toe cap stitching band
        base.ring(mb, sx, 3.0, 5.8, 1.8, 0.5, axis=(0, 1, 0), cell='gold', col=(0.9, 0.8, 0.58),
                  opts={'segs': 10, 'tubes': 4})
        # gold buckle on the ankle
        base.ball(mb, sx + (1.5 if sx > 0 else -1.5), 6.0, 2.8, 1.3, 1.3, 1.0, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3})
    return mb


def build_item_gloves():
    mb = base.MB()
    # pair of steel gauntlets lying palm-up, fingers splayed forward (+X)
    for sx in (-6.4, 6.4):
        sy = 4.2
        # palm plate
        base.rbox(mb, sx - 2.0, sy, 0, 9.4, 2.0, 8.0, 'iron', (0.9, 0.9, 0.84),
                  {'round': 0.6, 'seg': 3, 'col_top': (0.98, 0.95, 0.88), 'col_bot': (0.72, 0.74, 0.8)})
        # knuckle guard dome
        base.ball(mb, sx + 2.4, sy + 0.4, 0, 3.4, 1.6, 6.4, 'iron', (0.94, 0.93, 0.86), {'sides': 9, 'rings': 5})
        for k in range(4):
            z = -3.0 + k * 2.0
            base.ball(mb, sx + 4.2, sy + 0.5, z, 1.1, 0.9, 1.1, 'gold', (0.96, 0.86, 0.62), {'sides': 6, 'rings': 3})
            # finger plates
            base.pole(mb, (sx + 4.4, sy + 0.2, z), (sx + 7.6 + 0.5 * math.sin(k), sy + 0.2, z + (k - 1.5) * 0.7),
                      1.2, 0.9, 'iron', (0.86, 0.88, 0.94), {'sides': 6, 'rings': 3, 'caps': True})
            base.ball(mb, sx + 7.9 + 0.5 * math.sin(k), sy + 0.2, z + (k - 1.5) * 0.7, 1.1, 1.0, 1.1, 'iron',
                      (0.94, 0.92, 0.86), {'sides': 6, 'rings': 3})
        # thumb
        base.pole(mb, (sx + 0.2, sy + 0.2, 3.4), (sx + 3.4, sy + 0.4, 5.6), 1.3, 0.9, 'iron', (0.88, 0.9, 0.96),
                  {'sides': 6, 'rings': 3, 'caps': True})
        # leather cuff strap
        base.ring(mb, sx - 5.2, sy, 0, 3.2, 0.9, axis=(1, 0, 0), cell='leather', col=(0.68, 0.52, 0.34),
                  opts={'segs': 10, 'tubes': 4})
        base.rbox(mb, sx - 7.8, sy + 0.4, 0, 4.4, 2.0, 7.2, 'leather', (0.74, 0.58, 0.38),
                  {'round': 0.5, 'seg': 2, 'col_top': (0.84, 0.68, 0.46), 'col_bot': (0.62, 0.46, 0.28)})
    return mb


def build_item_ring():
    mb = base.MB()
    # heavy gold ring standing upright with a sapphire setting, resting on the band
    # band: torus in the XY plane (upright), centred at y=6.2
    base.ring(mb, 0, 6.6, 0, 4.7, 1.35, axis=(0, 0, 1), cell='gold', col=(0.96, 0.9, 0.72),
              opts={'segs': 22, 'tubes': 8})
    # inner bevel band
    base.ring(mb, 0, 6.6, 0, 4.7, 0.8, axis=(0, 0, 1), cell='gold', col=(0.82, 0.7, 0.46),
              opts={'segs': 22, 'tubes': 6})
    # gem setting: raised gold bezel with a faceted crystal on top
    base.ball(mb, 0, 12.4, 0.6, 2.9, 2.1, 2.5, 'gold', (0.98, 0.88, 0.64), {'sides': 8, 'rings': 4})
    rings = [
        (0.0, 0, 0.6, 0.3, 0.3),
        (2.0, 0, 0.6, 2.1, 2.1),
        (3.4, 0, 0.6, 2.5, 2.5),
        (5.2, 0, 0.6, 1.9, 1.9),
        (6.4, 0, 0.6, 0.9, 0.9),
        (6.9, 0, 0.6, 0.2, 0.2),
    ]
    loft_y(mb, rings, 6, 'crystal', lambda ri, si, t, ang: (0.85 + 0.12 * math.sin(si * 1.7 + ri), 0.94 + 0.06 * math.sin(ang), 1.0), uv_rect=(0.0, 1.0, 0.0, 1.0))
    # tiny gold bead accents on the band
    for k in range(4):
        a = TAU * k / 4 + 0.6
        base.ball(mb, math.cos(a) * 4.7, 6.6 + math.sin(a) * 4.7, 0, 0.9, 0.9, 0.9, 'gold', (1.0, 0.93, 0.72), {'sides': 6, 'rings': 3})
    # ribbon tail under the ring for silhouette
    ribbon(mb, [(-2.8, 0.5, 3.8), (-1.0, 0.8, 6.8), (2.2, 0.7, 7.4)], [1.2, 1.3, 0.7], [0.35, 0.4, 0.25], 'cloth',
           lambda i, si, t, ang: (0.78, 0.32, 0.28), plane='xz')
    return mb


def build_item_amulet():
    mb = base.MB()
    # pendant necklace: gold chain loop with an ornate gem amulet lying on the pile
    # chain loop (tilted ring lying on the ground)
    base.ring(mb, 0, 6.6, 0, 10.4, 0.85, axis=(0.45, 0.85, 0.25), cell='gold', col=(0.94, 0.86, 0.66),
              opts={'segs': 24, 'tubes': 5})
    # small chain links along the loop
    for k in range(8):
        a = TAU * k / 8 + 0.2
        base.ball(mb, math.cos(a) * 10.4, 7.4 + 0.9 * math.sin(a), math.sin(a) * 6.6, 1.1, 1.0, 1.1, 'gold',
                  (1.0, 0.92, 0.7), {'sides': 6, 'rings': 3})
    # medallion: layered gold frame with a crystal heart
    base.ring(mb, 0, 8.0, 4.4, 4.3, 1.3, axis=(0.3, 0.7, 0.55), cell='gold', col=(0.96, 0.88, 0.66),
              opts={'segs': 18, 'tubes': 6})
    base.ball(mb, 0, 8.4, 5.0, 3.1, 2.6, 1.7, 'gold', (0.92, 0.8, 0.54), {'sides': 9, 'rings': 4})
    rings = [
        (0.0, 0, 0, 0.2, 0.2),
        (1.4, 0, 0, 1.6, 1.6),
        (2.4, 0, 0, 2.0, 2.0),
        (3.6, 0, 0, 1.5, 1.5),
        (4.5, 0, 0, 0.7, 0.7),
        (4.9, 0, 0, 0.15, 0.15),
    ]
    start = len(mb.pos)
    loft_y(mb, rings, 6, 'crystal', lambda ri, si, t, ang: (0.82 + 0.12 * math.sin(si * 1.9 + ri), 0.9, 1.0), uv_rect=(0.0, 1.0, 0.0, 1.0))
    xform(mb, start, rx=0.62, ry=0.0, rz=0.0, ox=0.0, oy=9.6, oz=5.8, pivot=(0.0, 0.0, 0.0))
    # dangling tassel ribbon
    ribbon(mb, [(2.6, 3.8, 8.4), (4.4, 1.8, 10.2), (6.8, 1.0, 9.6), (8.6, 0.7, 7.6)], [1.1, 1.3, 1.1, 0.6],
           [0.35, 0.4, 0.35, 0.25], 'cloth', lambda i, si, t, ang: (0.8, 0.34, 0.28), plane='xz')
    return mb


def build_item_cape():
    mb = base.MB()
    # folded cloth cloak bundle with leather collar and gold clasp
    base.ball(mb, 0, 4.6, 0, 12.5, 4.2, 10.0, 'cloth', (0.72, 0.6, 0.44), {'sides': 12, 'rings': 6})
    base.ball(mb, -4.5, 6.2, 2.2, 8.0, 2.6, 6.4, 'cloth', (0.8, 0.68, 0.5), {'sides': 10, 'rings': 5})
    base.ball(mb, 5.5, 5.6, -2.4, 7.0, 2.2, 5.6, 'cloth', (0.68, 0.56, 0.4), {'sides': 10, 'rings': 5})
    # drape folds curling out
    for k, (fx, fz, rx2, rz2) in enumerate([(-13.5, 4.5, 6.0, 4.0), (11.5, 5.5, 5.2, 4.4), (-6.0, -9.0, 6.4, 3.6)]):
        base.ball(mb, fx, 2.0 + 0.5 * k, fz, rx2, 1.4, rz2, 'cloth', (0.76, 0.64, 0.46), {'sides': 8, 'rings': 4})
    # leather collar with gold trim
    base.ring(mb, 0.4, 8.8, 1.2, 5.6, 1.0, axis=(0.35, 0.8, 0.4), cell='leather', col=(0.68, 0.52, 0.34),
              opts={'segs': 16, 'tubes': 5})
    base.ring(mb, 0.4, 9.2, 1.2, 5.9, 0.55, axis=(0.35, 0.8, 0.4), cell='gold', col=(0.96, 0.86, 0.62),
              opts={'segs': 16, 'tubes': 4})
    # clasp medallion
    base.ball(mb, 1.6, 11.0, 2.6, 1.7, 1.5, 1.7, 'gold', (0.97, 0.88, 0.64), {'sides': 7, 'rings': 4})
    # cloth hem trim ribbon trailing out
    ribbon(mb, [(3.0, 1.4, 8.6), (5.8, 1.0, 11.6), (9.6, 0.9, 11.2)], [1.2, 1.4, 0.8], [0.35, 0.4, 0.25], 'cloth',
           lambda i, si, t, ang: (0.9, 0.82, 0.66), plane='xz')
    return mb


def build_item_ingot():
    mb = base.MB()
    # two stacked smithed metal bars with stamped rune mark
    def bar(cx, cy, cz, ry, col):
        start = len(mb.pos)
        base.rbox(mb, 0, 0, 0, 26.0, 4.4, 10.4, 'iron', col,
                  {'round': 0.7, 'seg': 3, 'col_top': (min(1.0, col[0] * 1.14), min(1.0, col[1] * 1.14), min(1.0, col[2] * 1.14)),
                   'col_bot': (col[0] * 0.72, col[1] * 0.72, col[2] * 0.72), 'noise': 0.2, 'seed': 3})
        xform(mb, start, ry=ry, ox=cx, oy=cy, oz=cz)
    bar(-1.5, 2.4, -1.5, 0.35, (0.86, 0.88, 0.94))
    bar(2.0, 6.2, 2.2, -0.3, (0.92, 0.88, 0.76))
    # stamped gold rune seal on the top bar
    base.disc(mb, 1.6, 8.48, 2.0, 2.6, 'gold', (0.96, 0.86, 0.62), sides=9)
    base.rnd_rune_glyph(mb, 1.6, 8.66, 2.0, 2.4, 2.8, (0.72, 0.58, 0.36), seed=4, depth=0.5, cell='paint')
    # small chipped metal offcuts beside the stack
    for k, (lx, lz, rr) in enumerate([(-12.5, 4.5, 2.4), (11.0, -4.8, 2.0), (-6.0, -6.2, 1.7)]):
        base.rock_blob(mb, lx, rr * 0.66 + 0.2, lz, rr, rr * 0.66, rr * 1.2, (0.82, 0.84, 0.9), seed=30 + k,
                       cell='iron', opts={'sides': 6, 'rings': 3})
    return mb


def build_item_logs():
    mb = base.MB()
    # bundle of three pine logs lying together with pale cut ends and bark ridges
    logs = [(-11.0, 3.9, -2.8, 0.1), (0.5, 4.2, 0.4, -0.12), (10.0, 3.8, 3.2, 0.24)]
    for k, (lx, ly, lz, rot) in enumerate(logs):
        start = len(mb.pos)
        base.pole(mb, (-15.0, 0.0, 0.0), (13.5, 0.0, 0.0), 3.6, 3.3, 'wood_dark',
                  (0.9 + 0.06 * (k - 1), 0.8, 0.64), {'sides': 11, 'rings': 5, 'caps': False, 'bulge': 0.12, 'seed': 11 + k})
        # bark ridges running along the upper surface of the log
        for j in range(3):
            a = 0.28 + j * 0.52 + k * 0.12
            pts = [(-14.4, 3.55 * math.cos(a), 3.55 * math.sin(a)), (-0.2, 3.7 * math.cos(a), 3.7 * math.sin(a)),
                   (13.2, 3.25 * math.cos(a), 3.25 * math.sin(a))]
            loft_planar(mb, pts, [1.2, 1.5, 1.0], [0.85, 1.0, 0.75], 'wood_dark',
                        lambda i, si, t, ang, kk=k: (0.8 + 0.1 * math.sin(i + kk), 0.7, 0.54), plane='xz', sides=6)
        # pale cut ends
        base.disc(mb, -15.2, 0.0, 0.0, 3.3, 'wood_pale', (0.98, 0.92, 0.78), sides=11, normal=(-1, 0, 0))
        base.disc(mb, 13.8, 0.0, 0.0, 3.05, 'wood_pale', (0.94, 0.88, 0.74), sides=11, normal=(1, 0, 0))
        base.ring(mb, 12.0, 0.0, 0.0, 3.3, 0.5, axis=(1, 0, 0), cell='wood_pale', col=(0.9, 0.82, 0.68),
                  opts={'segs': 10, 'tubes': 4})
        xform(mb, start, ry=rot, ox=lx, oy=ly + 0.3 * k, oz=lz, pivot=(0, 0, 0))
    # rope straps draped over the top of the bundle
    for sx, sz, col in [(-2.6, 0.2, (0.8, 0.72, 0.58)), (6.4, 1.4, (0.76, 0.68, 0.54))]:
        strap = [(sx, 2.2, sz - 6.2), (sx, 5.8, sz - 4.4), (sx, 7.2, sz - 1.4),
                 (sx, 7.2, sz + 1.8), (sx, 5.8, sz + 4.8), (sx, 2.2, sz + 6.4)]
        ribbon(mb, strap, [0.9, 1.1, 1.15, 1.15, 1.1, 0.9], [0.4, 0.5, 0.55, 0.55, 0.5, 0.4], 'cloth',
               lambda i, si, t, ang, cc=col: cc, plane='yz')
    # moss at the base
    base.ball(mb, -14.0, 1.9, 4.4, 4.2, 1.6, 3.2, 'moss', base.vary(MOSS, 12, 0.06), {'sides': 7, 'rings': 4})
    return mb


def build_item_herb():
    mb = base.MB()
    # bundle of swamp herbs tied with twine: leafy stalks with blossoms and berries
    base.ball(mb, 0, 2.4, 0, 7.6, 2.0, 5.6, 'cloth', (0.72, 0.6, 0.44), {'sides': 8, 'rings': 4})
    # stems radiating up and outward
    stems = [(-3.5, 1.5, 0.8, 10.0, 13.5, 1.8), (0.2, 1.6, -1.2, 9.2, 16.0, -0.8),
             (3.8, 1.4, 1.4, 9.8, 12.0, 2.6), (-1.2, 1.4, -3.2, 8.6, 12.5, -2.2)]
    for k, (sx, sy, sz, ex, ey, ez) in enumerate(stems):
        base.pole(mb, (sx * 0.4, sy, sz * 0.4), (ex, ey, ez), 1.3, 0.5, 'foliage', (0.6, 0.9, 0.5),
                  {'sides': 6, 'rings': 4, 'caps': False, 'bulge': 0.2, 'seed': 5 + k})
        # leaves along the stem
        for j in range(3):
            t = 0.3 + j * 0.22
            px = (sx * 0.4) + (ex - sx * 0.4) * t
            py = sy + (ey - sy) * t
            pz = (sz * 0.4) + (ez - sz * 0.4) * t
            a = TAU * j / 3 + k * 0.8
            base.ball(mb, px + math.cos(a) * 3.2, py + 0.6, pz + math.sin(a) * 2.8, 2.6, 1.2, 1.7,
                      'foliage', base.vary((0.72, 0.96, 0.56), 20 + k * 3 + j, 0.08), {'sides': 6, 'rings': 3})
        # flower cluster at the tip
        for j in range(3):
            a = TAU * j / 3 + k * 0.9
            base.ball(mb, ex + math.cos(a) * 2.0, ey + 0.8 + 0.6 * j, ez + math.sin(a) * 2.0, 2.0, 1.4, 2.0,
                      'cloth', (0.95, 0.62, 0.72), {'sides': 6, 'rings': 3})
        base.ball(mb, ex, ey + 1.4, ez, 1.6, 1.5, 1.6, 'gold', (1.0, 0.92, 0.6), {'sides': 6, 'rings': 3})
        base.ball(mb, ex + 1.2, ey - 1.0, ez + 1.0, 1.3, 1.3, 1.3, 'cloth', (0.96, 0.42, 0.4), {'sides': 6, 'rings': 3})
    # twine binding the stalks together
    base.ring(mb, 0, 5.4, 0, 4.9, 0.85, axis=(0.1, 0.9, 0.25), cell='cloth', col=(0.82, 0.72, 0.56),
              opts={'segs': 12, 'tubes': 4})
    base.ring(mb, 0, 6.3, 0, 4.7, 0.7, axis=(0.1, 0.9, 0.25), cell='cloth', col=(0.74, 0.64, 0.5),
              opts={'segs': 12, 'tubes': 4})
    # trailing twine tails
    ribbon(mb, [(4.4, 3.4, 2.8), (6.6, 1.8, 4.6), (8.8, 0.9, 3.4)], [1.0, 1.2, 0.7], [0.3, 0.35, 0.25], 'cloth',
           lambda i, si, t, ang: (0.8, 0.7, 0.56), plane='xz')
    # small leaves at the base
    for k in range(3):
        a = TAU * k / 3 + 0.5
        base.ball(mb, math.cos(a) * 6.4, 1.4, math.sin(a) * 4.6, 2.4, 1.2, 1.8, 'foliage',
                  base.vary((0.7, 0.94, 0.54), 40 + k, 0.08), {'sides': 6, 'rings': 3})
    return mb


def build_item_fish():
    mb = base.MB()
    # silverwater fish lying on its side (spine along X, tail fin +X)
    y = 2.5
    rings = [
        (-14.0, y, 0.0, 0.16, 0.3),
        (-10.5, y, 0.0, 1.3, 3.4),
        (-5.0, y + 0.2, 0.0, 2.0, 5.4),
        (1.5, y + 0.3, 0.0, 2.2, 6.0),
        (7.2, y + 0.2, 0.0, 1.9, 5.0),
        (11.2, y, 0.0, 1.2, 3.2),
        (13.4, y, 0.0, 0.4, 0.7),
    ]
    loft_x(mb, rings, 12, 'crystal', lambda ri, si, t, ang: (0.78 + 0.18 * math.sin(ang * 2.0 + ri * 0.8), 0.88 + 0.1 * math.cos(ang), 1.0), uv_rect=(0.0, 1.0, 0.0, 1.0))
    # tail fin: fan of ribbons in the XZ plane (lying flat, flaring out to +X)
    for k in range(5):
        a = -0.85 + 0.425 * k
        pts = [(12.2, y, 0.0), (16.0 + math.cos(a) * 3.0, y, math.sin(a) * 4.6), (20.6 + math.cos(a) * 3.2, y, math.sin(a) * 6.2)]
        ribbon(mb, pts, [1.2, 2.2, 0.9], [0.55, 0.75, 0.35], 'cloth',
               lambda i, si, t, ang, kk=k: (0.8 + 0.06 * math.sin(kk), 0.88, 1.0), plane='xz')
    # dorsal fin lying flat along the back (+Z side of the profile)
    for k in range(4):
        x = -4.0 + k * 4.0
        pts = [(x, y + 0.9, 3.2), (x + 1.4, y + 1.1, 6.0), (x + 3.6, y + 1.0, 3.6)]
        ribbon(mb, pts, [1.1, 1.8, 0.7], [0.38, 0.5, 0.25], 'cloth', lambda i, si, t, ang: (0.86, 0.92, 1.0), plane='xz')
    # side pectoral fin
    ribbon(mb, [(4.0, y + 0.4, 1.5), (7.6, y + 0.2, 4.6), (9.8, y, 3.0)], [1.1, 1.7, 0.7], [0.4, 0.6, 0.3], 'cloth',
           lambda i, si, t, ang: (0.88, 0.94, 1.0), plane='xz')
    # eye (amber bead) with dark pupil
    base.ball(mb, 9.4, y + 0.5, 1.5, 1.1, 1.1, 1.0, 'gold', (1.0, 0.92, 0.6), {'sides': 7, 'rings': 4})
    base.ball(mb, 9.7, y + 0.5, 2.0, 0.6, 0.6, 0.5, 'iron', (0.3, 0.32, 0.4), {'sides': 6, 'rings': 3})
    # gill arcs / scale ridges: raised bands across the upper flank
    for k in range(3):
        x = -1.0 + k * 2.4
        base.ball(mb, x, y + 2.5, 0.4, 0.7, 0.85, 2.4 - k * 0.2, 'crystal',
                  (0.92, 0.94, 0.98), {'sides': 7, 'rings': 4})
    # mouth rim at the head tip (-X)
    base.ring(mb, -12.4, y, 0.0, 1.2, 0.45, axis=(1, 0, 0), cell='cloth', col=(0.8, 0.56, 0.5),
              opts={'segs': 8, 'tubes': 4})
    return mb


def build_item_key():
    mb = base.MB()
    # ornate iron key lying flat along +X: ring bow, flared collar, shaft, wards
    y = 2.2
    # bow ring at the -X end, upright in the XY plane
    base.ring(mb, -10.0, y + 4.0, 0, 4.6, 1.5, axis=(0, 0, 1), cell='iron', col=(0.94, 0.93, 0.86),
              opts={'segs': 20, 'tubes': 8})
    base.ring(mb, -10.0, y + 4.0, 0, 2.6, 0.9, axis=(0, 0, 1), cell='gold', col=(0.96, 0.86, 0.62),
              opts={'segs': 16, 'tubes': 5})
    base.ball(mb, -10.0, y + 4.0, 0, 1.3, 1.3, 1.0, 'gold', (0.98, 0.9, 0.68), {'sides': 6, 'rings': 3})
    # shaft along +X
    base.pole(mb, (-8.2, y, 0.0), (11.5, y, 0.0), 1.9, 1.5, 'iron', (0.92, 0.92, 0.86),
              {'sides': 9, 'rings': 4, 'caps': True, 'bulge': 0.08})
    # collar rings
    for x in (-6.4, -3.6, 9.0):
        base.ring(mb, x, y, 0.0, 1.65, 0.48, axis=(1, 0, 0), cell='gold', col=(0.96, 0.86, 0.62),
                  opts={'segs': 9, 'tubes': 4})
    # toothed wards at the +X end (flat in XZ plane)
    base.rbox(mb, 11.8, y, 4.2, 2.2, 1.3, 6.2, 'iron', (0.94, 0.92, 0.86), {'round': 0.4, 'seg': 2})
    base.rbox(mb, 12.2, y, 6.6, 1.2, 1.1, 1.8, 'iron', (0.94, 0.92, 0.86), {'round': 0.3, 'seg': 1})
    base.rbox(mb, 10.4, y, -4.4, 1.6, 1.1, 5.0, 'iron', (0.9, 0.88, 0.82), {'round': 0.4, 'seg': 2, 'ry': 0.35})
    base.ball(mb, 13.2, y, 0.0, 1.5, 1.4, 1.5, 'gold', (0.97, 0.88, 0.64), {'sides': 7, 'rings': 4})
    # leather tassel hanging from the bow
    ribbon(mb, [(-12.6, y + 1.2, 2.6), (-14.4, 1.2, 5.0), (-16.8, 0.8, 4.2)], [1.1, 1.3, 0.7], [0.35, 0.4, 0.25], 'cloth',
           lambda i, si, t, ang: (0.78, 0.34, 0.3), plane='xz')
    return mb


def build_item_arrows():
    mb = base.MB()
    # bundle of three arrows tied together, lying parallel along +X
    for k in range(3):
        z = -4.2 + k * 4.2
        y = 2.2 + (0.6 if k == 1 else 0.0)
        # shaft
        base.pole(mb, (-22.0, y, z), (24.0, y, z), 1.15, 1.05, 'wood_pale', (0.88, 0.8, 0.64),
                  {'sides': 8, 'rings': 4, 'caps': True})
        # broadhead spear tip (flat in XZ plane)
        pts = [(24.0, y, z), (26.4, y, z), (30.0, y, z), (32.4, y, z), (37.0, y, z), (39.6, y, z)]
        blade(mb, pts, [2.4, 4.0, 4.6, 3.6, 1.8, 0.08], [0.95, 1.3, 1.5, 1.2, 0.7, 0.05], 'iron',
              lambda i, si, t, ang: (0.98, 0.97, 0.92) if si in (0, 2) else (0.8, 0.83, 0.9), plane='xz')
        # binding collar behind the head
        base.ring(mb, 23.2, y, z, 1.4, 0.55, axis=(1, 0, 0), cell='cloth', col=(0.8, 0.34, 0.28),
                  opts={'segs': 8, 'tubes': 4})
        # fletching feathers at the tail: three vanes fanning upward around the shaft
        for v in range(3):
            a = -0.85 + v * 0.85 + k * 0.14
            fstart = len(mb.pos)
            fpts = [(-11.0, y, z), (-14.0, y + 1.6, z), (-19.0, y + 2.6, z), (-25.6, y + 1.4, z)]
            ribbon(mb, fpts, [0.6, 1.4, 1.5, 0.6], [0.28, 0.42, 0.42, 0.22], 'cloth',
                   lambda i, si, t, ang: (0.92, 0.88, 0.78), plane='xy')
            xform(mb, fstart, rx=a, pivot=(-15.0, y, z))
        # nock notch
        base.ball(mb, -22.4, y, z, 1.3, 1.1, 1.3, 'wood_dark', (0.72, 0.6, 0.44), {'sides': 6, 'rings': 3})
    # twine binding: bands on each shaft plus straps running over the bundle
    for k in range(3):
        z = -4.2 + k * 4.2
        yy = 2.2 + (0.6 if k == 1 else 0.0)
        for x in (-6.5, -3.8):
            base.ring(mb, x, yy, z, 1.3, 0.4, axis=(1, 0, 0), cell='cloth', col=(0.82, 0.72, 0.56),
                      opts={'segs': 9, 'tubes': 4})
    for x in (-6.5, -3.8):
        strap = [(x, 2.4, -5.6), (x, 3.5, -4.6), (x, 4.25, -2.2), (x, 4.25, 2.2),
                 (x, 3.5, 4.6), (x, 2.4, 5.6)]
        ribbon(mb, strap, [0.8, 0.95, 1.0, 1.0, 0.95, 0.8], [0.4, 0.48, 0.5, 0.5, 0.48, 0.4], 'cloth',
               lambda i, si, t, ang: (0.8, 0.7, 0.54), plane='yz')
    # loose arrow leaning beside
    base.pole(mb, (-18.0, 1.35, -9.4), (28.0, 1.35, -8.2), 1.1, 1.0, 'wood_pale', (0.86, 0.78, 0.62),
              {'sides': 8, 'rings': 4, 'caps': True})
    blade(mb, [(28.0, 1.35, -8.2), (31.4, 1.35, -8.04), (37.4, 1.35, -7.84)],
          [2.4, 4.2, 0.08], [0.95, 1.4, 0.05], 'iron',
          lambda i, si, t, ang: (0.98, 0.97, 0.92) if si in (0, 2) else (0.8, 0.83, 0.9), plane='xz')
    return mb


def build_item_ore():
    mb = base.MB()
    # rough rune-ore chunk: layered rock with embedded crystal shards and glowing veins
    base.rock_blob(mb, 0, 9.1, 0, 11.4, 7.4, 10.6, (0.88, 0.86, 0.82), seed=44, cell='stone_dark',
                   opts={'sides': 11, 'rings': 6})
    base.rock_blob(mb, -5.0, 5.1, 4.6, 5.2, 4.3, 4.6, (0.8, 0.78, 0.72), seed=45, cell='stone', opts={'sides': 8, 'rings': 4})
    base.rock_blob(mb, 6.4, 4.3, -3.4, 4.6, 3.6, 4.2, (0.76, 0.74, 0.68), seed=46, cell='stone', opts={'sides': 8, 'rings': 4})
    # exposed ore vein band wrapping the chunk (golden nuggets)
    for k in range(6):
        a = TAU * k / 6 + 0.4
        px = math.cos(a) * 9.6
        pz = math.sin(a) * 9.0
        py = 7.2 + 2.6 * math.sin(k * 1.8)
        base.ball(mb, px, py, pz, 2.2 + 0.8 * base.hsh(70 + k, 1), 1.6, 2.2, 'gold',
                  base.vary((1.0, 0.9, 0.66), 72 + k, 0.08), {'sides': 6, 'rings': 3})
    # faceted crystal shards bursting from the seam
    for k, (cx, cy, cz, r, h, tx, tz, col) in enumerate([
        (1.5, 8.8, 1.0, 2.6, 13.0, 0.12, 0.18, (0.95, 0.72, 0.42)),
        (-4.2, 7.6, 2.8, 1.9, 9.2, -0.2, 0.26, (0.9, 0.7, 0.38)),
        (5.2, 7.0, -2.2, 1.7, 8.2, 0.24, -0.16, (0.98, 0.8, 0.5)),
        (-2.2, 10.6, -2.6, 1.5, 7.0, 0.1, -0.32, (0.86, 0.64, 0.34)),
        (0.4, 13.6, -1.4, 1.2, 5.6, 0.3, 0.1, (1.0, 0.86, 0.56)),
    ]):
        base.crystal(mb, cx, cy, cz, r, h, col, seed=5 + k, tilt=(tx, tz), sides=6, cell='crystal')
    # moss and grass at the base
    base.ball(mb, -7.4, 2.05, -4.6, 4.4, 1.8, 3.6, 'moss', base.vary(MOSS, 14, 0.06), {'sides': 7, 'rings': 4})
    base.tuft(mb, 6.4, 1.45, 5.6, 7.6, (0.84, 1.0, 0.72), seed=17, blades=3)
    return mb


# =====================================================================
#  ORGANIC GATHERING NODES
# =====================================================================
def build_node_ore():
    mb = base.MB()
    # wide craggy outcrop with a rich ore seam
    base.rock_blob(mb, 0, 12.8, 0, 36.0, 12.0, 32.0, (0.9, 0.88, 0.82), seed=61, cell='stone',
                   opts={'sides': 14, 'rings': 8})
    # stacked stratified rock plates around the outcrop
    for k in range(7):
        a = TAU * k / 7 + 0.35
        rr = 27.0 + 3.0 * math.sin(k * 1.9)
        px = math.cos(a) * rr
        pz = math.sin(a) * rr
        hgt = 10.0 + 7.5 * base.hsh(65 + k, 2)
        base.rock_blob(mb, px, hgt * 0.5 + 2.0, pz, 8.4 + 2.0 * base.hsh(66 + k, 1), hgt * 0.48,
                       7.6 + 1.6 * base.hsh(67 + k, 3), (0.8 + 0.08 * base.hsh(68 + k, 1), 0.78, 0.7),
                       seed=70 + k, cell='stone', opts={'sides': 8, 'rings': 5})
    # exposed golden ore vein nuggets embedded across the face
    for k in range(10):
        a = TAU * k / 10 + 0.6
        px = math.cos(a) * 20.0
        pz = math.sin(a) * 17.5
        py = 17.0 + 8.0 * math.sin(k * 1.3 + 0.4)
        base.ball(mb, px, py, pz, 3.2 + 1.2 * base.hsh(80 + k, 1), 2.4, 3.0, 'gold',
                  base.vary((1.0, 0.88, 0.6), 82 + k, 0.1), {'sides': 7, 'rings': 4})
    # main crystal seam bursting from the crown (clusters of faceted prisms)
    seam = [
        (-5.0, 17.0, 2.0, 3.2, 22.0, 0.08, 0.14, (0.98, 0.72, 0.4)),
        (4.6, 17.6, -1.0, 3.8, 27.0, 0.1, -0.16, (0.96, 0.8, 0.5)),
        (-12.0, 15.4, -8.4, 2.5, 15.0, -0.2, -0.2, (0.9, 0.68, 0.36)),
        (11.0, 14.8, 7.4, 2.7, 16.0, 0.24, 0.22, (0.95, 0.74, 0.44)),
        (0.0, 19.4, -8.6, 2.0, 12.0, 0.1, -0.38, (0.86, 0.64, 0.34)),
        (-4.0, 13.0, 14.6, 1.8, 10.0, -0.1, 0.4, (0.9, 0.66, 0.38)),
        (8.0, 12.6, -13.2, 1.6, 9.0, 0.28, -0.26, (0.84, 0.6, 0.32)),
    ]
    for k, (cx, cy, cz, r, h, tx, tz, col) in enumerate(seam):
        base.crystal(mb, cx, cy, cz, r, h, col, seed=20 + k, tilt=(tx, tz), sides=6, cell='crystal')
    # moss blankets + grass tufts around the base
    for k, (mx, mz) in enumerate([(-22, 12), (20, -14), (-6, -22), (18, 16), (-28, -6)]):
        base.ball(mb, mx, 5.2 + 1.2 * base.hsh(90 + k, 1), mz, 8.0 + 2.4 * base.hsh(91 + k, 2),
                  3.0, 6.6, 'moss', base.vary(MOSS, 92 + k, 0.06), {'sides': 8, 'rings': 5})
    for k in range(5):
        a = TAU * k / 5 + 0.5
        base.tuft(mb, math.cos(a) * 30.0, 1.0, math.sin(a) * 27.0, 10.0 + 2.0 * base.hsh(96 + k, 3),
                  (0.84, 1.0, 0.72), seed=100 + k, blades=4)
    return mb


def build_node_scrap():
    mb = base.MB()
    # heap of salvaged ruin scrap: broken stone blocks, bent iron plates, gears, chains and a blade
    # base rubble mound
    base.rock_blob(mb, 0, 8.4, 0, 30.0, 7.6, 26.0, (0.84, 0.8, 0.72), seed=71, cell='stone',
                   opts={'sides': 12, 'rings': 6})
    # stone blocks tumbled on the heap
    blocks = [(-12, 10.0, 2, 14.0, 9.0, 10.0, 0.3, 0.25, 0.2), (8, 13.0, -4, 12.0, 8.0, 9.0, -0.25, 0.4, 0.1),
              (0, 22.0, 2, 10.0, 7.0, 8.0, 0.2, 0.15, -0.3), (-16, 6.0, -9, 9.0, 6.0, 7.0, 0.1, -0.3, 0.4)]
    for k, (cx, cy, cz, sx, sy, sz, rx, ry, rz) in enumerate(blocks):
        start = len(mb.pos)
        base.rbox(mb, 0, 0, 0, sx, sy, sz, 'stone', base.vary((0.88, 0.84, 0.76), 76 + k, 0.06),
                  {'round': 0.6, 'seg': 3, 'noise': 0.9, 'seed': 12 + k, 'col_top': (1.0, 0.96, 0.88),
                   'col_bot': (0.76, 0.72, 0.64)})
        xform(mb, start, rx=rx, ry=ry, rz=rz, ox=cx, oy=cy, oz=cz)
    # bent iron plates leaning out of the pile
    plates = [(-4, 18.0, 8.0, 15.0, 2.4, 11.0, -0.25, 0.5, 0.55), (10, 16.0, 5.0, 13.0, 2.2, 10.0, 0.1, -0.4, -0.5),
              (5, 26.0, -6, 12.0, 2.0, 9.0, 0.35, 0.3, 0.35)]
    for k, (cx, cy, cz, sx, sy, sz, rx, ry, rz) in enumerate(plates):
        start = len(mb.pos)
        base.rbox(mb, 0, 0, 0, sx, sy, sz, 'iron', (0.9, 0.9, 0.86),
                  {'round': 0.5, 'seg': 3, 'noise': 0.6, 'seed': 22 + k, 'col_top': (0.98, 0.96, 0.9),
                   'col_bot': (0.74, 0.76, 0.82)})
        # rivets on the plate
        for ri in range(3):
            for rj in range(2):
                base.ball(mb, (ri - 1) * sx * 0.3, sy * 0.5 + 0.4, (rj - 0.5) * sz * 0.5, 1.2, 0.9, 1.2,
                          'iron', (0.98, 0.96, 0.9), {'sides': 5, 'rings': 3})
        xform(mb, start, rx=rx, ry=ry, rz=rz, ox=cx, oy=cy, oz=cz)
    # gears (toothed iron wheels leaning in the heap)
    for k, (gx, gy, gz, R, rx, rz) in enumerate([(20.0, 16.0, 4.0, 7.4, 0.55, 0.25), (-18.0, 18.0, 6.0, 6.0, 0.35, -0.45), (12.0, 21.0, -3.0, 5.2, 0.75, 0.1)]):
        start = len(mb.pos)
        base.ring(mb, 0, 0, 0, R, 1.7, axis=(0, 0, 1), cell='iron', col=(0.86, 0.88, 0.94),
                  opts={'segs': 16, 'tubes': 6})
        base.disc(mb, 0, 0, 0, R * 0.36, 'iron', (0.76, 0.78, 0.84), sides=10)
        base.ring(mb, 0, 0, 0, R * 0.62, 0.9, axis=(0, 0, 1), cell='iron', col=(0.92, 0.94, 1.0),
                  opts={'segs': 12, 'tubes': 5})
        for j in range(8):
            a = TAU * j / 8
            base.ball(mb, math.cos(a) * (R + 1.0), math.sin(a) * (R + 1.0), 0, 2.4, 1.8, 1.6, 'iron',
                      (0.84, 0.86, 0.92), {'sides': 6, 'rings': 3})
        xform(mb, start, rx=rx, ry=0.4 + k * 0.6, rz=rz, ox=gx, oy=gy, oz=gz)
    # broken blade sticking out of the heap
    start = len(mb.pos)
    pts = [(-6.0, 22.0, -12.0), (3.0, 30.0, -9.0), (14.0, 38.0, -5.6), (24.0, 44.0, -1.4), (30.0, 47.0, 2.0)]
    blade(mb, pts, [2.0, 3.4, 3.6, 2.8, 0.3], [1.4, 2.0, 2.0, 1.5, 0.2], 'iron',
          lambda i, si, t, ang: (0.98, 0.96, 0.9) if si in (0, 2) else (0.74, 0.77, 0.86), plane='xz')
    base.ball(mb, -7.4, 20.4, -12.6, 2.6, 2.4, 2.8, 'gold', (0.96, 0.86, 0.62), {'sides': 7, 'rings': 4})
    xform(mb, start, rx=-0.25, ry=0.35, ox=0, oy=0, oz=0)
    # chain links draped down the heap
    chain_pts = [(16.0, 12.0, 10.0), (19.0, 20.0, 13.0), (15.0, 28.0, 15.0), (8.0, 33.0, 14.0)]
    for k in range(len(chain_pts) - 1):
        a = chain_pts[k]; b = chain_pts[k + 1]
        mid = ((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5)
        base.ring(mb, mid[0], mid[1], mid[2], 2.6, 1.0, axis=(0.35, 0.8, 0.4), cell='iron',
                  col=(0.9, 0.88, 0.8), opts={'segs': 9, 'tubes': 4})
    # moss and grass tufts at the base
    for k, (mx, mz) in enumerate([(-24, 8), (22, -8), (-8, -22), (6, 20)]):
        base.ball(mb, mx, 3.2, mz, 6.0, 2.4, 4.8, 'moss', base.vary(MOSS, 120 + k, 0.06), {'sides': 7, 'rings': 4})
    for k in range(4):
        a = TAU * k / 4 + 0.9
        base.tuft(mb, math.cos(a) * 25.0, 1.2, math.sin(a) * 22.0, 8.6 + 2.0 * base.hsh(130 + k, 1),
                  (0.84, 1.0, 0.72), seed=135 + k, blades=3)
    return mb


def build_node_wood():
    mb = base.MB()
    # big mossy stump with a hollow, flanked by stacked logs and mushrooms
    # stump trunk: flared base tapering upward, hollow notch
    rings = [
        (0.0, 0, 0, 22.0, 20.0),
        (2.4, 0, 0, 20.4, 18.6),
        (8.0, 0, 0, 17.8, 16.2),
        (16.0, 0, 0, 16.4, 15.2),
        (26.0, 0, 0, 16.8, 15.6),
        (36.0, 0, 0, 15.4, 14.4),
        (40.0, 0, 0, 13.4, 12.6),
    ]
    loft_y(mb, rings, 16, 'wood_dark', lambda ri, si, t, ang: (0.88 + 0.1 * math.sin(ang * 2.0 + ri * 0.8) + 0.06 * math.sin(ang * 5.0), 0.78 + 0.06 * math.sin(ang * 3.0 + ri), 0.62), uv_rect=(0.0, 1.0, 0.0, 1.0))
    # bark ridges: root flares at the base
    for k in range(5):
        a = TAU * k / 5 + 0.4
        px = math.cos(a) * 15.0
        pz = math.sin(a) * 14.0
        base.pole(mb, (px, 15.0, pz), (px * 1.95, 2.1, pz * 1.95), 4.2, 1.8, 'wood_dark',
                  (0.86, 0.76, 0.6), {'sides': 8, 'rings': 4, 'caps': True, 'bulge': 0.1, 'seed': 3 + k})
    # pale cut face / hollow rim on the top of the stump
    base.disc(mb, 0, 40.4, 0, 12.0, 'wood_pale', (0.96, 0.9, 0.76), sides=16)
    base.ring(mb, 0, 40.6, 0, 12.6, 1.5, axis=(0, 1, 0), cell='wood_dark', col=(0.7, 0.6, 0.46),
              opts={'segs': 18, 'tubes': 5})
    # hollow cavity in the stump top (dark recessed ring with inner rings)
    base.disc(mb, 0, 39.4, 0, 8.4, 'wood_dark', (0.56, 0.46, 0.34), sides=14)
    for rr in (3.2, 5.6, 7.6):
        base.ring(mb, 0, 39.7, 0, rr, 0.5, axis=(0, 1, 0), cell='wood_pale', col=(0.78, 0.7, 0.56),
                  opts={'segs': 12, 'tubes': 4})
    # split logs leaning against the stump
    for k, (lx, lz, ex, ey, ez, r0, r1) in enumerate([
        (14.0, 8.0, 8.4, 7.4, 20.0, 4.4, 3.6), (17.0, -6.0, 7.0, 8.2, -18.0, 4.0, 3.2),
        (-14.0, 10.0, 26.0, 9.4, 5.0, 4.1, 3.3),
    ]):
        # log resting on the ground, tip leaning up against the stump
        sy0 = r0 * 1.02
        base.pole(mb, (lx, sy0, lz), (ex, ey, ez), r0, r1, 'wood', (0.9, 0.78, 0.6),
                  {'sides': 11, 'rings': 5, 'caps': False, 'bulge': 0.12, 'seed': 12 + k})
        # pale cut ends
        d = np.array([ex - lx, ey - sy0, ez - lz])
        ln = float(np.linalg.norm(d))
        if ln > 1e-6:
            ux, uy, uz = d / ln
            base.disc(mb, lx - ux * 0.3, sy0 - uy * 0.3, lz - uz * 0.3, r0 * 0.92, 'wood_pale', (0.98, 0.92, 0.78),
                      sides=11, normal=(-ux, -uy, -uz))
            base.disc(mb, ex + ux * 0.3, ey + uy * 0.3, ez + uz * 0.3, r1 * 0.92, 'wood_pale', (0.94, 0.88, 0.74),
                      sides=10, normal=(ux, uy, uz))
    # split stump: a chunk leaning on the opposite side
    base.rock_blob(mb, -19.0, 5.4, -8.0, 8.4, 5.0, 6.8, (0.88, 0.78, 0.62), seed=14, cell='wood_dark',
                   opts={'sides': 9, 'rings': 5})
    base.disc(mb, -19.0, 10.2, -8.0, 5.8, 'wood_pale', (0.96, 0.9, 0.76), sides=12)
    # moss carpets + grass + mushrooms
    base.ball(mb, -9.0, 4.4, 12.0, 9.0, 3.2, 7.0, 'moss', base.vary(MOSS, 30, 0.06), {'sides': 8, 'rings': 5})
    base.ball(mb, 6.0, 2.6, -16.0, 7.0, 2.4, 5.6, 'moss', base.vary(MOSS, 31, 0.06), {'sides': 8, 'rings': 4})
    for k, (mx, my, mz, r, col) in enumerate([(18.0, 1.6, 12.0, 2.8, (0.86, 0.62, 0.5)), (-15.0, 1.4, 5.0, 2.2, (0.9, 0.7, 0.56))]):
        base.pole(mb, (mx, my, mz), (mx + 0.6, my + 3.2, mz), 1.5, 1.1, 'wood_pale', (0.94, 0.86, 0.72), {'sides': 7, 'rings': 2, 'caps': True})
        base.ball(mb, mx + 0.6, my + 3.8, mz, r * 1.25, r * 0.7, r * 1.25, 'cloth', col, {'sides': 7, 'rings': 4})
    for k in range(4):
        a = TAU * k / 4 + 0.6
        base.tuft(mb, math.cos(a) * 22.0, 1.0, math.sin(a) * 20.0, 8.0 + 2.0 * base.hsh(140 + k, 2),
                  (0.84, 1.0, 0.72), seed=145 + k, blades=3)
    return mb


def build_node_herb():
    mb = base.MB()
    # lush herb patch: mossy soil mound with tall flowering stalks and broad leaves
    base.rock_blob(mb, 0, 7.6, 0, 22.0, 7.0, 20.0, (0.72, 0.68, 0.54), seed=81, cell='stone',
                   opts={'sides': 11, 'rings': 5})
    base.ball(mb, 0, 8.2, 0, 19.0, 3.6, 17.0, 'moss', base.vary(MOSS, 34, 0.06), {'sides': 11, 'rings': 5})
    # broad basal leaves fanning out
    for k in range(7):
        a = TAU * k / 7 + 0.3
        rr = 12.0 + 2.0 * math.sin(k * 1.7)
        px, pz = math.cos(a) * rr, math.sin(a) * rr
        base.ball(mb, px, 6.6 + 1.6 * math.cos(a), pz, 6.2, 1.7, 4.6, 'foliage',
                  base.vary((0.72, 0.96, 0.56), 40 + k, 0.08), {'sides': 8, 'rings': 4})
    # tall flowering stalks
    stalks = [
        (-6.0, 2.0, -1.0, 40.0, 3.0),
        (2.0, -1.0, 4.0, 48.0, 0.0),
        (8.0, 1.5, 11.5, 38.0, 3.5),
        (-2.0, -8.0, 1.0, 42.0, -6.0),
        (11.0, 5.0, 15.0, 32.0, 7.0),
        (-10.0, -4.0, -7.0, 35.0, -2.0),
    ]
    for k, (sx, sz, ex, ey, ez) in enumerate(stalks):
        h = ey - 5.4
        # stem curving upward
        pts = [(sx, 5.4, sz), (sx + (ex - sx) * 0.3, 5.4 + h * 0.38, sz + (ez - sz) * 0.3),
               (sx + (ex - sx) * 0.72, 5.4 + h * 0.76, sz + (ez - sz) * 0.72), (ex, ey, ez)]
        for i in range(len(pts) - 1):
            base.pole(mb, pts[i], pts[i + 1], 1.5 - 0.3 * i, 1.3 - 0.3 * i, 'foliage', (0.66, 0.92, 0.5),
                      {'sides': 7, 'rings': 3, 'caps': False, 'bulge': 0.15, 'seed': 6 + k})
        # leaves branching from the stem
        for j in range(4):
            t = 0.32 + j * 0.17
            px = sx + (ex - sx) * t
            py = 5.4 + h * t
            pz = sz + (ez - sz) * t
            a = TAU * j / 4 + k * 0.9 + 0.3
            base.ball(mb, px + math.cos(a) * 4.4, py + 0.8, pz + math.sin(a) * 3.6, 3.6, 1.5, 2.4, 'foliage',
                      base.vary((0.7, 0.96, 0.56), 50 + k * 4 + j, 0.1), {'sides': 7, 'rings': 4})
        # flower head: ring of petals with a glowing golden heart
        for j in range(5):
            a = TAU * j / 5 + k * 0.7
            base.ball(mb, ex + math.cos(a) * 2.7, ey + 1.2 + 0.5 * math.sin(j * 2.0), ez + math.sin(a) * 2.7,
                      2.6, 1.8, 2.6, 'cloth', base.vary((0.98, 0.72, 0.84) if k % 2 == 0 else (0.96, 0.86, 0.52), 60 + k * 5 + j, 0.08),
                      {'sides': 7, 'rings': 4})
        base.ball(mb, ex, ey + 2.2, ez, 2.1, 2.0, 2.1, 'gold', (1.0, 0.93, 0.64), {'sides': 7, 'rings': 4})
        # berries dangling
        for j in range(2):
            a = TAU * j / 2 + k
            base.ball(mb, ex + math.cos(a) * 2.2, ey - 2.6 - j * 1.4, ez + math.sin(a) * 2.2, 1.5, 1.5, 1.5,
                      'cloth', (0.94, 0.4, 0.4), {'sides': 6, 'rings': 3})
    # small herb sprigs at the rim
    for k in range(4):
        a = TAU * k / 4 + 0.5
        base.tuft(mb, math.cos(a) * 16.0, 3.4, math.sin(a) * 15.0, 9.0 + 2.0 * base.hsh(150 + k, 2),
                  (0.82, 1.0, 0.7), seed=155 + k, blades=4)
    return mb


def build_node_fish():
    mb = base.MB()
    # fishing weir / woven creel basket half-in the shallows with fish, reeds and a lantern post
    # wooden stakes driven into the water bed
    for k, (sx, sz, hgt) in enumerate([(-16.0, 3.0, 36.0), (14.0, 4.0, 34.0), (-2.0, -13.0, 30.0), (4.0, 12.0, 32.0)]):
        base.pole(mb, (sx, 0.0, sz), (sx + 0.8 * math.sin(k * 2.0), hgt, sz + 0.5 * math.cos(k * 1.5)), 2.4, 1.8, 'wood_dark',
                  (0.86, 0.76, 0.6), {'sides': 9, 'rings': 4, 'caps': True, 'bulge': 0.1, 'seed': 9 + k})
    # horizontal cross beams lashed to the stakes
    base.pole(mb, (-17.6, 24.0, 3.4), (15.2, 23.0, 4.4), 1.6, 1.5, 'wood', (0.9, 0.8, 0.64),
              {'sides': 8, 'rings': 3, 'caps': True})
    base.pole(mb, (-17.4, 13.0, 3.6), (15.4, 12.6, 4.6), 1.5, 1.4, 'wood', (0.88, 0.78, 0.62),
              {'sides': 8, 'rings': 3, 'caps': True})
    # rope lashings
    for (lx, ly, lz) in [(-16.4, 24.2, 3.6), (14.2, 23.4, 4.4), (-4.0, 13.0, 3.8), (6.0, 12.8, 4.4)]:
        base.ring(mb, lx, ly, lz, 2.1, 0.75, axis=(0.2, 1.0, 0.2), cell='cloth', col=(0.8, 0.72, 0.56),
                  opts={'segs': 10, 'tubes': 4})
    # woven reed creel basket resting in the water (center front)
    rings = [
        (0.0, 0, 9.0, 6.4, 5.2),
        (2.0, 0, 9.0, 8.6, 6.6),
        (7.4, 0, 9.0, 10.2, 7.6),
        (11.4, 0, 9.0, 9.8, 7.4),
        (12.6, 0, 9.0, 10.6, 8.0),
    ]
    loft_y(mb, rings, 14, 'wood_pale', lambda ri, si, t, ang: (0.84 + 0.1 * math.sin(ang * 6.0 + ri), 0.8 + 0.06 * math.sin(ang * 4.0), 0.66), uv_rect=(0.0, 1.0, 0.0, 1.0))
    # basket weave bands
    for k in range(4):
        y = 2.6 + k * 2.8
        base.ring(mb, 0, y, 9.0, 8.4 + k * 0.5, 0.8, axis=(0, 1, 0), cell='wood', col=(0.76, 0.64, 0.48),
                  opts={'segs': 16, 'tubes': 5})
    # fish inside the creel: two silver fish (spine along X) peeking over the rim
    for k, (fx, fy, fz, ry) in enumerate([(-2.0, 11.4, 7.6, 0.5), (4.2, 11.2, 8.8, -0.35)]):
        start = len(mb.pos)
        fish_rings = [
            (-9.0, 1.4, 0.0, 0.2, 0.1),
            (-6.4, 1.6, 0.0, 2.6, 1.1),
            (-1.6, 1.8, 0.0, 4.0, 1.6),
            (3.4, 1.8, 0.0, 3.6, 1.4),
            (7.4, 1.6, 0.0, 2.2, 0.9),
            (9.0, 1.4, 0.0, 0.4, 0.2),
        ]
        loft_x(mb, fish_rings, 10, 'crystal', lambda ri, si, t, ang: (0.8 + 0.16 * math.sin(ang * 2.0 + ri * 0.8), 0.9 + 0.08 * math.cos(ang), 1.0), uv_rect=(0.0, 1.0, 0.0, 1.0))
        # tail fan
        for v in range(3):
            a = -0.5 + 0.5 * v
            ribbon(mb, [(8.0, 1.6, 0.0), (11.2, 1.6, math.sin(a) * 2.4), (13.6, 1.6, math.sin(a) * 4.4)],
                   [0.8, 1.5, 0.6], [0.4, 0.5, 0.25], 'cloth', lambda i, si, t, ang: (0.86, 0.92, 1.0), plane='xz')
        base.ball(mb, 5.6, 2.3, 1.2, 0.8, 0.8, 0.7, 'gold', (1.0, 0.92, 0.6), {'sides': 5, 'rings': 3})
        xform(mb, start, rx=0.25, ry=ry, ox=fx, oy=fy, oz=fz)
    # reeds growing around the weir
    for k in range(6):
        a = TAU * k / 6 + 0.5
        rx2 = math.cos(a) * (20 + 2 * math.sin(k * 1.3))
        rz2 = math.sin(a) * 17
        for j in range(3):
            base.pole(mb, (rx2 + j * 1.6, 1.15, rz2 + j * 0.8), (rx2 + j * 1.8 + 1.2 * math.sin(k + j), 24.0 + j * 4.0, rz2 + j * 0.8),
                      1.1, 0.4, 'foliage', (0.76, 0.94, 0.62), {'sides': 5, 'rings': 3, 'caps': False})
        base.ball(mb, rx2 + 2.6, 24.0, rz2 + 0.8, 2.2, 3.8, 1.6, 'cloth', (0.8, 0.66, 0.44), {'sides': 6, 'rings': 4})
    # water ripple base ring + floating lily pads
    for k in range(4):
        a = TAU * k / 4 + 0.3
        base.ball(mb, math.cos(a) * 16.0, 0.9, math.sin(a) * 14.0, 5.2, 0.9, 3.8, 'foliage', (0.56, 0.9, 0.56), {'sides': 7, 'rings': 3})
    base.ball(mb, 9.0, 2.4, 16.0, 1.8, 1.2, 1.8, 'cloth', (0.95, 0.72, 0.8), {'sides': 6, 'rings': 3})
    return mb


# =====================================================================
#  COMBAT FX MESHES
# =====================================================================
def build_fx_slash():
    mb = base.MB()
    # Crescent sweep: ring centre at origin, spanning -0.78..0.78 rad around
    # +X, lying flat in the XZ plane. Widest at the swing front, tapering to
    # sharp tips. Vertex colour runs from a white-hot outer edge to warm amber
    # along the inner edge and dims toward the tips.
    A = 0.80
    steps = 26
    thick = 0.03
    start = len(mb.pos)
    for i in range(steps + 1):
        t = i / steps
        ang = -A + 2.0 * A * t
        mid = 1.0 - 0.5 * (2.0 * t - 1.0) ** 2  # 0 at ends, 1 at middle
        r_out = 1.0 - 0.12 * (1.0 - mid) ** 2
        r_in = 0.62 + 0.30 * (1.0 - mid) ** 1.4
        ca, sa = math.cos(ang), math.sin(ang)
        # sweep weight: hot at the leading edge (near mid, drifting forward),
        # fading to the tail
        hot = 0.55 + 0.45 * mid
        col_out = (1.0, min(1.0, 0.86 + 0.1 * hot), min(1.0, 0.72 + 0.2 * hot))
        col_mid = (1.0, min(1.0, 0.74 * hot + 0.1), min(1.0, 0.5 * hot + 0.06))
        col_in = (0.88 * hot, 0.46 * hot, 0.26 * hot)
        # 5 rails per sample: outer lip (top/bottom), top ridge, bottom ridge, inner edge
        th = thick * (0.6 + 0.4 * math.sin(math.pi * min(1.0, t * 1.12)))
        rows = [
            (r_out, 0.0, col_out),
            (r_out - 0.035, th, col_out),
            (r_in + (r_out - r_in) * 0.56, th * 1.6, col_mid),
            (r_in, 0.0, col_in),
            (r_in + (r_out - r_in) * 0.56, -th * 1.6, col_mid),
            (r_out - 0.035, -th, col_out),
        ]
        for k, (rr, yy, c) in enumerate(rows):
            mb.vert(rr * ca, yy, rr * sa, cell_uv('paint', t, k / 6.0), c)
    stride = 6
    for i in range(steps):
        o = start + i * stride
        n = start + (i + 1) * stride
        for k in range(stride):
            k2 = (k + 1) % stride
            a = o + k; b = o + k2; c = n + k2; d = n + k
            mb.tri(a, c, d)
            mb.tri(a, b, c)
    # small ember beads trailing off the inner curve
    for k in range(3):
        t = 0.18 + 0.22 * k
        ang = -A + 2.0 * A * t
        rr = 0.84
        base.ball(mb, math.cos(ang) * rr, 0.02, math.sin(ang) * rr, 0.07, 0.03, 0.07, 'paint',
                  (1.0, 0.72, 0.4), {'sides': 5, 'rings': 3})
    return mb


def build_fx_comet():
    mb = base.MB()
    # Spell comet head travelling along local +X: rounded fiery head at the
    # front (+X) with a long tapering tail streaming back (-X). Vertex colour
    # is a white-hot core at the head fading to deep amber/red at the tail.
    rings = [
        (-1.30, 0.0, 0.0, 0.03, 0.03),
        (-1.02, 0.0, 0.0, 0.10, 0.10),
        (-0.74, 0.0, 0.0, 0.19, 0.19),
        (-0.46, 0.0, 0.0, 0.28, 0.28),
        (-0.16, 0.0, 0.0, 0.34, 0.34),
        (0.12, 0.0, 0.0, 0.37, 0.37),
        (0.34, 0.0, 0.0, 0.33, 0.33),
        (0.50, 0.0, 0.0, 0.22, 0.22),
        (0.60, 0.0, 0.0, 0.11, 0.11),
        (0.66, 0.0, 0.0, 0.03, 0.03),
    ]
    def col_comet(ri, si, t, ang):
        # radial gradient hot at centre of head; tail cools by ring
        x = rings[ri][0]
        if x >= 0.0:
            fade = 1.0 - 0.25 * (x / 0.66) ** 2
            rim = 0.82 + 0.18 * math.sin(ang * 3.0 + x * 2.0)
            return (min(1.0, fade * rim + 0.1), min(1.0, 0.9 * fade * rim + 0.06), min(1.0, 0.68 * fade * rim))
        tail_t = (x + 1.30) / 1.30  # 0 tail tip .. 1 at head
        k = 0.35 + 0.65 * tail_t
        rim = 0.86 + 0.14 * math.sin(ang * 2.5 + x * 3.0)
        return (min(1.0, 0.96 * k * rim + 0.08), min(1.0, 0.62 * k * rim + 0.04), min(1.0, 0.32 * k * rim))
    loft_x(mb, rings, 12, 'paint', col_comet, uv_rect=(0.0, 1.0, 0.0, 1.0))
    # hot inner core bead at the head centre
    base.ball(mb, 0.05, 0.0, 0.0, 0.20, 0.20, 0.20, 'paint', (1.0, 0.98, 0.9), {'sides': 8, 'rings': 5})
    # small trailing embers behind the head
    for k, (ex, er) in enumerate([(-0.55, 0.09), (-0.86, 0.06), (-1.2, 0.04)]):
        base.ball(mb, ex, 0.02 * math.sin(k * 1.7), 0.04 * math.cos(k * 1.3), er, er, er, 'paint',
                  (1.0, 0.66, 0.32), {'sides': 6, 'rings': 3})
    return mb


def build_fx_arrow():
    mb = base.MB()
    # Detailed bow arrow along local +X, centred near origin (span -27..+40):
    # pale shaft, forged broadhead leaf blade in the XY plane, crimson fletching
    # vanes and iron nock cap. Matte GLB material (atlas + normal map).
    base.pole(mb, (-27.0, 0.0, 0.0), (25.0, 0.0, 0.0), 1.18, 1.02, 'wood_pale', (0.9, 0.82, 0.64),
              {'sides': 9, 'rings': 5, 'caps': True, 'uv_rect': (0.0, 1.0, 0.0, 1.0)})
    # iron collar behind the head
    base.ring(mb, 24.4, 0.0, 0.0, 1.38, 0.62, axis=(1, 0, 0), cell='iron', col=(0.9, 0.9, 0.86),
              opts={'segs': 10, 'tubes': 5})
    base.ring(mb, 22.8, 0.0, 0.0, 1.24, 0.42, axis=(1, 0, 0), cell='cloth', col=(0.84, 0.34, 0.28),
              opts={'segs': 10, 'tubes': 4})
    # broadhead leaf blade standing upright in the XY plane, ridge along Z
    pts = [(25.0, 0.0, 0.0), (27.4, 0.0, 0.0), (31.0, 0.0, 0.0), (35.6, 0.0, 0.0), (38.4, 0.0, 0.0), (40.2, 0.0, 0.0)]
    blade(mb, pts, [2.4, 4.6, 5.2, 3.4, 1.6, 0.06], [1.2, 2.0, 2.2, 1.7, 0.9, 0.04], 'iron',
          lambda i, si, t, ang: (0.99, 0.96, 0.9) if si in (0, 2) else (0.76, 0.8, 0.9), plane='xy')
    # fletching: three feathers swept back around the tail (plane angled around X)
    for v in range(3):
        a = TAU * v / 3 + 0.75
        nx, ny, nz = math.cos(a), math.sin(a), 0.0
        # feather is flat in the plane spanned by X and radial (nx,ny); thickness in Z
        fpts = [(-11.6, 0.0, 0.0), (-14.6, 1.5 * nx, 1.5 * ny), (-19.4, 2.6 * nx, 2.6 * ny), (-25.4, 1.6 * nx, 1.6 * ny), (-26.4, 0.2 * nx, 0.2 * ny)]
        widths = [1.5, 2.5, 2.9, 1.6, 0.4]
        # build in XY then rotate around X so each feather sits at its own angle
        start = len(mb.pos)
        ribbon(mb, fpts, widths, [0.6, 0.75, 0.75, 0.6, 0.3], 'cloth',
               lambda i, si, t, ang: (0.9, 0.86, 0.78), plane='xy')
        xform(mb, start, rx=a - math.pi * 0.5, ox=0.0, oy=0.0, oz=0.0)
    # iron nock cap
    base.ball(mb, -27.6, 0.0, 0.0, 1.7, 1.5, 1.5, 'iron', (0.86, 0.86, 0.8), {'sides': 7, 'rings': 4})
    base.ring(mb, -25.8, 0.0, 0.0, 1.25, 0.6, axis=(1, 0, 0), cell='iron', col=(0.82, 0.84, 0.9),
              opts={'segs': 9, 'tubes': 4})
    return mb


def _star_rays(mb, rays, col_core, col_tip, core_r=0.24, z_axis=(0.0, 0.0, 1.0)):
    """Planar sparkle star in the XY plane: tapered rays radiating from origin
    with a hot core disc, vertex colours fading from the core to the tips."""
    for k, (ang, length, half_w) in enumerate(rays):
        ca, sa = math.cos(ang), math.sin(ang)
        px, py = -sa, ca  # perpendicular
        start = len(mb.pos)
        # centre core quad (2 points across) then tip point
        pts = [(ca * 0.10, sa * 0.10, 0.0), (ca * 0.30, sa * 0.30, 0.0), (ca * length * 0.62, sa * length * 0.62, 0.0), (ca * length, sa * length, 0.0)]
        ws = [half_w * 0.3, half_w, half_w * 0.82, 0.0]
        for i, (p, w) in enumerate(zip(pts, ws)):
            t = i / 3.0
            c = lerp_col(col_core, col_tip, min(1.0, t * 1.3))
            mb.vert(p[0], p[1], 0.0, cell_uv('paint', t, 0.5), c)
            mb.vert(p[0] + px * w, p[1] + py * w, 0.0, cell_uv('paint', t, 0.9), c)
        for i in range(3):
            a = start + i * 2
            b = a + 1
            c2 = start + (i + 1) * 2
            d = c2 + 1
            mb.tri(a, d, c2)
            mb.tri(a, c2, b)
    # central hot disc
    base.disc(mb, 0.0, 0.0, 0.0, core_r, 'paint', col_core, sides=10, normal=(0.0, 0.0, 1.0))
    # dark-ish halo ring fading out (keeps the additive falloff smooth)
    for k in range(8):
        a = TAU * k / 8
        base.ball(mb, math.cos(a) * core_r * 0.7, math.sin(a) * core_r * 0.7, 0.01, core_r * 0.4, core_r * 0.4, 0.02, 'paint',
                  lerp_col(col_core, col_tip, 0.75), {'sides': 5, 'rings': 3})


def build_fx_spark():
    mb = base.MB()
    # Crisp 8-ray sparkle for billboarded spark particles (XY plane, radius 1).
    rays = [(0.0, 1.0, 0.13), (math.pi, 1.0, 0.13), (math.pi * 0.5, 0.86, 0.12), (math.pi * 1.5, 0.86, 0.12),
            (math.pi * 0.25, 0.6, 0.085), (math.pi * 0.75, 0.6, 0.085),
            (math.pi * 1.25, 0.6, 0.085), (math.pi * 1.75, 0.6, 0.085)]
    _star_rays(mb, rays, (1.0, 0.96, 0.82), (1.0, 0.62, 0.26), core_r=0.20)
    return mb


def build_fx_glint():
    mb = base.MB()
    # 3D twinkle star: two intersecting 4-ray stars (XY plane + YZ plane) so
    # it reads from any camera angle as the glint rotates.
    rays_xy = [(0.0, 1.0, 0.09), (math.pi, 1.0, 0.09), (math.pi * 0.5, 1.0, 0.09), (math.pi * 1.5, 1.0, 0.09),
               (math.pi * 0.25, 0.45, 0.05), (math.pi * 0.75, 0.45, 0.05), (math.pi * 1.25, 0.45, 0.05), (math.pi * 1.75, 0.45, 0.05)]
    start = len(mb.pos)
    _star_rays(mb, rays_xy, (1.0, 0.97, 0.86), (1.0, 0.7, 0.36), core_r=0.14)
    # copy the XY star into the YZ plane (rotate 90 degrees around Y)
    n0 = len(mb.pos)
    for i in range(start, n0):
        x, y, z = mb.pos[i]
        mb.vert(z, y, -x, mb.uv[i], mb.col[i], mb.flat[i])
    n1 = len(mb.pos)
    for i in range(n0, n1):
        x, y, z = mb.pos[i]
        mb.vert(z, y, -x, mb.uv[i], mb.col[i], mb.flat[i])
    # repeat the triangles for the two copies
    base_tris = [t for t in mb.tris if t[0] >= start and t[0] < n0]
    for t in base_tris:
        mb.tri(t[0] + (n0 - start), t[1] + (n0 - start), t[2] + (n0 - start))
        mb.tri(t[0] + (n1 - start), t[1] + (n1 - start), t[2] + (n1 - start))
    # small core sphere
    base.ball(mb, 0, 0, 0, 0.14, 0.14, 0.14, 'paint', (1.0, 0.97, 0.86), {'sides': 7, 'rings': 4})
    return mb


def build_fx_burst():
    mb = base.MB()
    # Camera-facing spell-impact starburst in the XY plane (radius 1): a hot
    # core, twelve radial spikes of alternating reach, and a soft outer halo
    # ring. Vertex colours run white-hot at the centre to saturated amber at
    # the tips.
    rays = []
    for k in range(12):
        a = TAU * k / 12 + 0.18
        length = 1.0 if k % 2 == 0 else 0.7
        rays.append((a, length, 0.10 if k % 2 == 0 else 0.075))
    _star_rays(mb, rays, (1.0, 0.98, 0.88), (1.0, 0.68, 0.32), core_r=0.26)
    # faint outer ring to give the burst a round shock silhouette
    base.ring(mb, 0, 0, 0.0, 0.92, 0.07, axis=(0, 0, 1), cell='paint', col=(1.0, 0.78, 0.46),
              opts={'segs': 24, 'tubes': 4})
    return mb


def build_fx_flame():
    mb = base.MB()
    # Flame cluster standing on y=0 (authored 86 tall like the hand-built
    # cones, scaled by the fire instance). Three teardrop lobes: tall central
    # tongue, two smaller side tongues, and a bright base ember tongue.
    # Vertex colours: white-hot at the base fading through amber to orange-red
    # tips.
    def lobe(cx, cz, height, base_r, lean_x, lean_z, segs=10, rings_n=12, bright=1.0):
        rings = []
        for k in range(rings_n + 1):
            t = k / rings_n
            y = t * height
            # teardrop profile: bulbous belly, pinching to a pointed tip
            prof = math.sin(math.pi * (0.14 + 0.86 * t) ** 0.72) * (1.0 - 0.25 * t)
            if t < 0.12:
                prof = 0.68 + 1.5 * t
            rr = base_r * prof
            if k == rings_n:
                rr = 0.05
            ox = lean_x * (t * t)
            oz = lean_z * (t * t)
            rings.append((y, cx + ox, cz + oz, rr, rr))
        def col_fl(ri, si, t, ang):
            # base hot, tip cools
            k0 = (1.0 - t) ** 1.25
            swirl = 0.9 + 0.1 * math.sin(ang * 3.0 + ri * 0.6)
            r = min(1.0, (0.78 + 0.3 * k0) * bright * swirl + 0.1)
            g = min(1.0, (0.34 + 0.72 * k0) * bright * swirl + 0.05)
            b = min(1.0, (0.10 + 0.6 * k0 * k0) * bright * swirl)
            return (r, g, b)
        loft_y(mb, rings, segs, 'paint', col_fl, uv_rect=(0.0, 1.0, 0.0, 1.0))
    lobe(0.0, 0.0, 84.0, 14.5, 1.5, 1.0, segs=11, rings_n=14, bright=1.0)
    lobe(-5.2, 2.6, 56.0, 8.6, -4.0, 2.0, segs=9, rings_n=10, bright=0.92)
    lobe(5.0, -2.4, 48.0, 7.4, 4.4, -1.6, segs=9, rings_n=10, bright=0.88)
    lobe(0.4, 1.0, 26.0, 10.5, 0.6, 0.4, segs=9, rings_n=6, bright=1.05)
    return mb


def build_fx_meteor():
    mb = base.MB()
    # Lumpy ember-veined meteor rock, centred at origin, radius ~1. Matte GLB
    # material; the scene tints instances warm orange on the falling streak.
    base.rock_blob(mb, 0, 0, 0, 0.94, 0.86, 0.9, (0.86, 0.8, 0.72), seed=71, cell='stone_dark',
                   opts={'sides': 11, 'rings': 7})
    base.rock_blob(mb, 0.5, 0.36, 0.42, 0.4, 0.34, 0.38, (0.9, 0.84, 0.74), seed=72, cell='stone_dark',
                   opts={'sides': 7, 'rings': 4})
    base.rock_blob(mb, -0.36, -0.4, -0.3, 0.34, 0.3, 0.36, (0.82, 0.76, 0.68), seed=73, cell='stone_dark',
                   opts={'sides': 7, 'rings': 4})
    # glowing fissures: small ember crystals wedged in cracks
    for k, (fx, fy, fz, r, h, tx, tz) in enumerate([
        (0.0, 0.36, 0.36, 0.16, 0.6, 0.3, 0.4), (0.5, -0.22, 0.4, 0.12, 0.4, 0.5, 0.3),
        (-0.5, 0.1, 0.34, 0.12, 0.36, -0.4, 0.3),
    ]):
        base.crystal(mb, fx, fy, fz, r, h, (1.0, 0.6, 0.3), seed=80 + k, tilt=(tx, tz), sides=5, cell='paint')
    return mb


def build_fx_debris():
    mb = base.MB()
    # Angular chipped shard, centred at origin, radius ~1. Matte GLB material
    # tinted per-particle by the debris colour (wood chips, stone shards).
    base.rock_blob(mb, 0, 0, 0, 0.92, 0.8, 0.72, (0.94, 0.92, 0.88), seed=91, cell='stone_pale',
                   opts={'sides': 7, 'rings': 4})
    # sharp chip facets
    for k, (cx, cy, cz, r) in enumerate([(0.45, 0.3, 0.25, 0.34), (-0.5, -0.2, 0.2, 0.3), (0.2, -0.44, -0.3, 0.28)]):
        base.rock_blob(mb, cx, cy, cz, r, r * 0.8, r * 0.9, (0.88, 0.86, 0.8), seed=95 + k, cell='stone_pale',
                       opts={'sides': 5, 'rings': 3})
    return mb


def build_fx_mote():
    mb = base.MB()
    # Tiny ambient mote / firefly billboard (XY plane, radius 1): a soft warm
    # dot with four faint rays so it twinkles under the additive material.
    rays = [(0.0, 1.0, 0.14), (math.pi, 1.0, 0.14), (math.pi * 0.5, 1.0, 0.14), (math.pi * 1.5, 1.0, 0.14),
            (math.pi * 0.25, 0.4, 0.07), (math.pi * 0.75, 0.4, 0.07), (math.pi * 1.25, 0.4, 0.07), (math.pi * 1.75, 0.4, 0.07)]
    _star_rays(mb, rays, (1.0, 0.9, 0.6), (0.5, 0.36, 0.18), core_r=0.34)
    # soft outer glow beads around the core (additive falloff)
    for k in range(8):
        a = TAU * k / 8
        base.ball(mb, math.cos(a) * 0.34, math.sin(a) * 0.34, 0.0, 0.24, 0.24, 0.02, 'paint', (0.62, 0.46, 0.24),
                  {'sides': 6, 'rings': 3})
    return mb


# =====================================================================
#  Registry
# =====================================================================
BUILDERS = {
    'loot_pile': build_loot_pile,
    'item_coins': build_item_coins,
    'item_gem': build_item_gem,
    'item_potion': build_item_potion,
    'item_rune': build_item_rune,
    'item_scroll': build_item_scroll,
    'item_sword': build_item_sword,
    'item_scimitar': build_item_scimitar,
    'item_axe': build_item_axe,
    'item_mace': build_item_mace,
    'item_staff': build_item_staff,
    'item_wand': build_item_wand,
    'item_orb': build_item_orb,
    'item_tome': build_item_tome,
    'item_bow': build_item_bow,
    'item_shield': build_item_shield,
    'item_helm': build_item_helm,
    'item_cuirass': build_item_cuirass,
    'item_greaves': build_item_greaves,
    'item_boots': build_item_boots,
    'item_gloves': build_item_gloves,
    'item_ring': build_item_ring,
    'item_amulet': build_item_amulet,
    'item_cape': build_item_cape,
    'item_ingot': build_item_ingot,
    'item_logs': build_item_logs,
    'item_herb': build_item_herb,
    'item_fish': build_item_fish,
    'item_key': build_item_key,
    'item_arrows': build_item_arrows,
    'item_ore': build_item_ore,
    'node_ore': build_node_ore,
    'node_scrap': build_node_scrap,
    'node_wood': build_node_wood,
    'node_herb': build_node_herb,
    'node_fish': build_node_fish,
    'slash': build_fx_slash,
    'comet': build_fx_comet,
    'arrow': build_fx_arrow,
    'spark': build_fx_spark,
    'glint': build_fx_glint,
    'burst': build_fx_burst,
    'flame': build_fx_flame,
    'meteor': build_fx_meteor,
    'debris': build_fx_debris,
    'mote': build_fx_mote,
}

MODEL_ORDER = list(BUILDERS.keys())

ADDITIVE_MODELS = {'slash', 'comet', 'spark', 'glint', 'burst', 'flame', 'mote'}

MODEL_META = {
    'loot_pile': {'kind': 'loot', 'width': 62.0},
    'item_coins': {'kind': 'loot_item', 'key': 'coins'},
    'item_gem': {'kind': 'loot_item', 'key': 'gem'},
    'item_potion': {'kind': 'loot_item', 'key': 'potion'},
    'item_rune': {'kind': 'loot_item', 'key': 'rune'},
    'item_scroll': {'kind': 'loot_item', 'key': 'scroll'},
    'item_sword': {'kind': 'loot_item', 'key': 'sword'},
    'item_scimitar': {'kind': 'loot_item', 'key': 'scimitar'},
    'item_axe': {'kind': 'loot_item', 'key': 'axe'},
    'item_mace': {'kind': 'loot_item', 'key': 'mace'},
    'item_staff': {'kind': 'loot_item', 'key': 'staff'},
    'item_wand': {'kind': 'loot_item', 'key': 'wand'},
    'item_orb': {'kind': 'loot_item', 'key': 'orb'},
    'item_tome': {'kind': 'loot_item', 'key': 'tome'},
    'item_bow': {'kind': 'loot_item', 'key': 'bow'},
    'item_shield': {'kind': 'loot_item', 'key': 'shield'},
    'item_helm': {'kind': 'loot_item', 'key': 'helm'},
    'item_cuirass': {'kind': 'loot_item', 'key': 'cuirass'},
    'item_greaves': {'kind': 'loot_item', 'key': 'greaves'},
    'item_boots': {'kind': 'loot_item', 'key': 'boots'},
    'item_gloves': {'kind': 'loot_item', 'key': 'gloves'},
    'item_ring': {'kind': 'loot_item', 'key': 'ring'},
    'item_amulet': {'kind': 'loot_item', 'key': 'amulet'},
    'item_cape': {'kind': 'loot_item', 'key': 'cape'},
    'item_ingot': {'kind': 'loot_item', 'key': 'ingot'},
    'item_logs': {'kind': 'loot_item', 'key': 'logs'},
    'item_herb': {'kind': 'loot_item', 'key': 'herb'},
    'item_fish': {'kind': 'loot_item', 'key': 'fish'},
    'item_key': {'kind': 'loot_item', 'key': 'key'},
    'item_arrows': {'kind': 'loot_item', 'key': 'arrows'},
    'item_ore': {'kind': 'loot_item', 'key': 'ore'},
    'node_ore': {'kind': 'node', 'node': 'ore'},
    'node_scrap': {'kind': 'node', 'node': 'scrap'},
    'node_wood': {'kind': 'node', 'node': 'wood'},
    'node_herb': {'kind': 'node', 'node': 'herb'},
    'node_fish': {'kind': 'node', 'node': 'fish'},
    'slash': {'kind': 'fx', 'additive': True},
    'comet': {'kind': 'fx', 'additive': True},
    'arrow': {'kind': 'fx', 'additive': False},
    'spark': {'kind': 'fx', 'additive': True},
    'glint': {'kind': 'fx', 'additive': True},
    'burst': {'kind': 'fx', 'additive': True},
    'flame': {'kind': 'fx', 'additive': True},
    'meteor': {'kind': 'fx', 'additive': False},
    'debris': {'kind': 'fx', 'additive': False},
    'mote': {'kind': 'fx', 'additive': True},
}


# =====================================================================
#  Blender export + preview
# =====================================================================
def make_matte_material(bpy, atlas_path, normal_path):
    mat = bpy.data.materials.new('RS_FX')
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


def make_additive_preview_material(bpy):
    """Emission material driven by the vertex colours so additive FX previews
    show their gradient on a dark backdrop (the game renders them with an
    additive MeshBasicMaterial)."""
    mat = bpy.data.materials.new('RS_FX_Glow')
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type == 'BSDF_PRINCIPLED':
            nt.nodes.remove(n)
    out = nt.nodes.get('Material Output')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.4
    nt.links.new(vc.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    mat.use_backface_culling = False
    return mat


def export_glb(bpy, obj, mesh, name, out_dir, atlas_uri='fx/fx_atlas.png', normal_uri='fx/fx_normal.png'):
    tmp = tempfile.mkdtemp(prefix='rs_fx_')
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
    mat0 = mats[0] if mats else {'name': 'RS_FX'}
    mat0['name'] = 'RS_FX'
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


def render_preview_fx(bpy, mb, name, out_path, size, additive):
    """EEVEE preview: sunlit green ground for matte models; dark backdrop for
    additive FX so the vertex-colour gradient reads."""
    from mathutils import Vector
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
        if additive:
            bg.inputs['Color'].default_value = (0.03, 0.035, 0.05, 1.0)
            bg.inputs['Strength'].default_value = 1.0
        else:
            bg.inputs['Color'].default_value = (0.72, 0.86, 0.98, 1.0)
            bg.inputs['Strength'].default_value = 0.58
    scene.world = world
    if not additive:
        gmesh = bpy.data.meshes.new('RS_PreviewGround')
        gs = 3600.0
        gmesh.from_pydata([(-gs, -gs, -0.1), (gs, -gs, -0.1), (gs, gs, -0.1), (-gs, gs, -0.1)], [], [(0, 1, 2, 3)])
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
    cam_data.clip_start = 0.05
    cam_data.clip_end = max(4000.0, dist * 4.0)
    cam = bpy.data.objects.new('RS_PreviewCam', cam_data)
    scene.collection.objects.link(cam)
    cam.location = cam_pos
    cam.rotation_euler = (target - cam_pos).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.filepath = out_path
    try:
        bpy.ops.render.render(write_still=True)
        print('[preview] wrote %s' % out_path)
    except Exception as e:
        print('[preview] failed for %s: %s' % (name, e))
    # cleanup preview-only objects and data (keep the model + its mesh/mat)
    preview_objs = [cam]
    if not additive:
        preview_objs += [ground, key, fill]
    for ob in preview_objs:
        try:
            bpy.data.objects.remove(ob, do_unlink=True)
        except Exception:
            pass
    for name_ in ('RS_PreviewWorld', 'RS_PreviewGroundMat', 'RS_PreviewKey', 'RS_PreviewFill', 'RS_PreviewCam', 'RS_PreviewGround'):
        try:
            if name_ in bpy.data.materials:
                bpy.data.materials.remove(bpy.data.materials[name_])
        except Exception:
            pass
    try:
        if scene.world is not None:
            bpy.data.worlds.remove(scene.world)
            scene.world = None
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
    from mathutils import Vector
    opts = parse_args(sys.argv)
    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas_path, normal_path = write_atlas()
    if opts['atlas_only']:
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    matte_mat = make_matte_material(bpy, atlas_path, normal_path)
    glow_mat = make_additive_preview_material(bpy)
    only = opts['only']
    names = [n for n in MODEL_ORDER if not only or n in only]
    previews_dir = opts['previews']
    if previews_dir:
        os.makedirs(previews_dir, exist_ok=True)
    print('=' * 72)
    print('Building %d FX/loot/node models -> %s' % (len(names), ASSET_DIR))
    report = []
    for name in names:
        builder = BUILDERS[name]
        mb = builder()
        meta = dict(MODEL_META.get(name, {}))
        meta.update(getattr(mb, 'meta', {}))
        additive = name in ADDITIVE_MODELS
        obj, mesh = base.create_blender_object(bpy, mb, 'RS_' + name, glow_mat if additive else matte_mat)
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
        msg = '%-16s verts=%5d tris=%5d  h=%6.1f  w=%6.1f  d=%6.1f  x[%.1f..%.1f] y[%.1f..%.1f] z[%.1f..%.1f]' % (
            name, len(mb.pos), tri_count, h, w, d, minx, maxx, miny, maxy, minz, maxz)
        print(msg)
        if not opts['no_export']:
            res = export_glb(bpy, obj, mesh, name, ASSET_DIR)
            if res:
                out_path, gltf, bin_data = res
                g2, prims, pos_acc, tri2 = base.inspect_glb(out_path)
                size_kb = os.path.getsize(out_path) / 1024.0
                attrs = ','.join(prims[0].keys())
                mat0 = gltf.get('materials', [{}])[0]
                print('   glb: %s  %.1f KB  attrs=%s  jsonVerts=%d  doubleSided=%s  img=%s' % (
                    os.path.basename(out_path), size_kb, attrs, pos_acc.get('count', 0),
                    mat0.get('doubleSided'), gltf.get('images', [{}])[0].get('uri') if gltf.get('images') else None))
                report.append({
                    'name': 'fx/' + name,
                    'file': name + '.glb',
                    'src': 'tools/blender/rs_fx_models.py',
                    'dst': os.path.relpath(out_path, REPO_ROOT).replace(os.sep, '/'),
                    'bytes': os.path.getsize(out_path),
                    'rigged': False,
                    'homegrown': True,
                    'keepOrigin': True,
                    'additive': additive,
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
                    'texture': 'assets/models/fx/fx_atlas.png',
                    'normalMap': 'assets/models/fx/fx_normal.png',
                    'meta': meta,
                })
        if previews_dir:
            render_preview_fx(bpy, mb, name, os.path.join(previews_dir, name + '.png'), opts['size'], additive)
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    if report:
        report_path = os.path.join(ASSET_DIR, 'manifest.json')
        doc = {
            'generator': 'tools/blender/rs_fx_models.py',
            'outRoot': 'assets/models/fx',
            'atlas': 'assets/models/fx/fx_atlas.png',
            'normalMap': 'assets/models/fx/fx_normal.png',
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

"""Raidscape home-grown ground surface atlas.

Paints a seamless 4x4 ground material atlas (1024x1024, 256 px cells with a
204 px periodic tile wrapped in a 26 px padded border) plus matching tangent-
space normal and roughness maps:

    assets/models/ground/ground_atlas.png    albedo multiplier map
    assets/models/ground/ground_normal.png   tangent-space normal map
    assets/models/ground/ground_rough.png    roughness map

Cells (row-major, matching TILE in js/scene3d.js):
    0 grass   1 dirt    2 cobble   3 bark
    4 timber  5 plaster 6 thatch  7 slate
    8 stone   9 metal   10 moss   11 foliage
    12 mud    13 cloth  14 paint  15 sand

The albedo is authored as a *detail multiplier* (pale near-neutral tints with
strong tonal / hue variation) because the terrain shader multiplies it with the
biome vertex palette.  Normal and roughness are linear data maps.  Everything
is painted procedurally from scratch with numpy inside Blender's bundled
Python — no external assets or texture packs.

Run:
    blender --background --python tools/blender/rs_ground_assets.py -- \
        [--only grass,dirt,...] [--previews DIR] [--atlas-only]
"""
import json
import math
import os
import struct
import sys
import zlib

import numpy as np

TAU = math.tau
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'ground')

ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 204
CELL_PAD = (CELL_SIZE - TILE_SIZE) // 2

CELL_NAMES = [
    'grass', 'dirt', 'cobble', 'bark',
    'timber', 'plaster', 'thatch', 'slate',
    'stone', 'metal', 'moss', 'foliage',
    'mud', 'cloth', 'paint', 'sand'
]
CELL_INDEX = {name: i for i, name in enumerate(CELL_NAMES)}


# --------------------------------------------------------------------------
#  PNG writer (RGB8, zlib)
# --------------------------------------------------------------------------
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
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(png)


# --------------------------------------------------------------------------
#  Procedural painting helpers
# --------------------------------------------------------------------------
def clamp01(a):
    return np.clip(a, 0.0, 1.0)


def ss(lo, hi, a):
    """Smoothstep from lo to hi (works for lo > hi too)."""
    t = np.clip((a - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def noise_grid(seed, w, h, fx, fy):
    """Periodic value noise in [0, 1]."""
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


def torus_voronoi(seed, w, h, nx, ny, jitter=0.32):
    """Periodic jittered-grid Voronoi.

    Returns (d1, d2, edge, idx, ids) with distances in grid-cell units
    (each cell is 1x1 in grid space).
    """
    rng = np.random.default_rng(seed)
    pts = []
    for gy in range(ny):
        for gx in range(nx):
            px = (gx + 0.5 + (rng.random() - 0.5) * jitter) / nx
            py = (gy + 0.5 + (rng.random() - 0.5) * jitter) / ny
            pts.append((px, py, rng.random(), rng.random()))
    U = (np.arange(w, dtype=np.float64) + 0.5) / w
    V = (np.arange(h, dtype=np.float64) + 0.5) / h
    dstack = np.empty((len(pts), h, w), dtype=np.float64)
    for k, (px, py, _, _) in enumerate(pts):
        du = np.abs(U[None, :] - px)
        du = np.minimum(du, 1.0 - du) * nx
        dv = np.abs(V[:, None] - py)
        dv = np.minimum(dv, 1.0 - dv) * ny
        dstack[k] = np.sqrt(du * du + dv * dv)
    part = np.partition(dstack, 1, axis=0)
    d1 = part[0]
    d2 = part[1]
    idx = np.argmin(dstack, axis=0)
    rn = np.array([p[2] for p in pts])[idx]
    rn2 = np.array([p[3] for p in pts])[idx]
    return d1, d2, d2 - d1, idx, rn, rn2


def clump_field(seed, w, h, n, r, rmin=0.7, rmax=1.5):
    """Periodic field of soft rounded clumps (moss cushions / pebbles)."""
    rng = np.random.default_rng(seed)
    field = np.zeros((h, w), dtype=np.float64)
    for _ in range(n):
        cu = rng.random()
        cv = rng.random()
        rad = r * (rmin + (rmax - rmin) * rng.random())
        du = np.arange(w, dtype=np.float64) / w - cu
        dv = np.arange(h, dtype=np.float64) / h - cv
        du = du - np.round(du)
        dv = dv - np.round(dv)
        field += np.exp(-(du[None, :] ** 2 + dv[:, None] ** 2) / (rad * rad))
    return field


def add_stroke(field, pts, width, weight, mode='max'):
    """Rasterise a soft anti-aliased polyline (wrapping around the tile)."""
    h, w = field.shape
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    pad = width * 2.4 + 1.0
    x0 = int(math.floor(min(xs) - pad))
    x1 = int(math.ceil(max(xs) + pad))
    y0 = int(math.floor(min(ys) - pad))
    y1 = int(math.ceil(max(ys) + pad))
    ixs = np.arange(x0, x1 + 1, dtype=np.float64)
    iys = np.arange(y0, y1 + 1, dtype=np.float64)
    X = ixs[None, :]
    Y = iys[:, None]
    dmin = np.full((len(iys), len(ixs)), 1e9)
    for k in range(len(pts) - 1):
        ax, ay = pts[k]
        bx, by = pts[k + 1]
        vx = bx - ax
        vy = by - ay
        l2 = vx * vx + vy * vy
        if l2 < 1e-9:
            continue
        t = np.clip(((X - ax) * vx + (Y - ay) * vy) / l2, 0.0, 1.0)
        ex = ax + vx * t - X
        ey = ay + vy * t - Y
        dmin = np.minimum(dmin, np.sqrt(ex * ex + ey * ey))
    vals = np.exp(-(dmin / width) ** 2) * weight
    jx = (ixs.astype(int)) % w
    jy = (iys.astype(int)) % h
    # np.ix_ style index on wrapped rows / columns
    sel_y = jy
    sel_x = jx
    sub = field[sel_y[:, None], sel_x[None, :]]
    if mode == 'max':
        out = np.maximum(sub, vals)
    elif mode == 'add':
        out = np.minimum(sub + vals, 1.0)
    else:
        out = vals
    field[sel_y[:, None], sel_x[None, :]] = out


def add_disc(field, cx, cy, rx, ry, rot, weight, mode='max', hardness=0.55):
    """Soft elliptical dot / leaf / pebble (wrapping around the tile)."""
    h, w = field.shape
    rmax = max(rx, ry) + 2
    x0 = int(math.floor(cx - rmax))
    x1 = int(math.ceil(cx + rmax))
    y0 = int(math.floor(cy - rmax))
    y1 = int(math.ceil(cy + rmax))
    ixs = np.arange(x0, x1 + 1, dtype=np.float64)
    iys = np.arange(y0, y1 + 1, dtype=np.float64)
    dx = ixs[None, :] - cx
    dy = iys[:, None] - cy
    cs = math.cos(rot)
    sn = math.sin(rot)
    lx = dx * cs + dy * sn
    ly = -dx * sn + dy * cs
    d = np.sqrt((lx / rx) ** 2 + (ly / ry) ** 2)
    vals = ss(1.0, hardness, d) * weight
    jx = (ixs.astype(int)) % w
    jy = (iys.astype(int)) % h
    sub = field[jy[:, None], jx[None, :]]
    if mode == 'max':
        out = np.maximum(sub, vals)
    elif mode == 'add':
        out = np.minimum(sub + vals, 1.0)
    else:
        out = vals
    field[jy[:, None], jx[None, :]] = out


def height_to_normal(h, strength):
    """Tangent-space normal map (RGBA-ish RGB) from a periodic height field."""
    hs = h
    hs = (hs + np.roll(hs, 1, axis=0) + np.roll(hs, -1, axis=0)
          + np.roll(hs, 1, axis=1) + np.roll(hs, -1, axis=1)) / 5.0
    dx = (np.roll(hs, -1, axis=1) - np.roll(hs, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(hs, -1, axis=0) - np.roll(hs, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy
    nz = np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
    return clamp01(0.5 + 0.5 * n)


# --------------------------------------------------------------------------
#  Tile painters — each returns (albedo RGB, height, roughness)
# --------------------------------------------------------------------------
def tile_grass(W):
    rng = np.random.default_rng(1001)
    U = (np.arange(W, dtype=np.float64) + 0.5) / W
    V = (np.arange(W, dtype=np.float64) + 0.5) / W
    X = U[None, :]
    Y = V[:, None]

    broad = pfbm(11, W, W, 2, 2, 3, 0.55)
    turf = pfbm(17, W, W, 5, 5, 3, 0.55)
    grain = pfbm(23, W, W, 22, 22, 2, 0.5)

    # Blade strokes: sunlit blades raised above darker undergrowth.
    bright = np.zeros((W, W))
    dark = np.zeros((W, W))
    n_hi = 95
    n_lo = 70
    for i in range(n_hi):
        x0 = rng.random() * W
        y0 = rng.random() * W
        ang = (rng.random() - 0.5) * 0.95 + rng.choice([-1, 1]) * 0.12
        length = 6.0 + rng.random() * 11.0
        dx = math.sin(ang) * length
        dy = -math.cos(ang) * length
        bend = (rng.random() - 0.5) * 3.0
        pts = [
            (x0, y0),
            (x0 + dx * 0.44 + bend * 0.5, y0 + dy * 0.44),
            (x0 + dx, y0 + dy)
        ]
        add_stroke(bright, pts, 1.05 + rng.random() * 0.55, 0.72 + rng.random() * 0.28, 'add')
    for i in range(n_lo):
        x0 = rng.random() * W
        y0 = rng.random() * W
        ang = (rng.random() - 0.5) * 1.15
        length = 4.0 + rng.random() * 8.0
        dx = math.sin(ang) * length
        dy = -math.cos(ang) * length
        bend = (rng.random() - 0.5) * 2.0
        pts = [
            (x0, y0),
            (x0 + dx * 0.5 + bend, y0 + dy * 0.5),
            (x0 + dx, y0 + dy)
        ]
        add_stroke(dark, pts, 1.35 + rng.random() * 0.65, 0.6 + rng.random() * 0.4, 'add')

    # Small clover / leaf clusters and tiny wildflowers.
    clover = np.zeros((W, W))
    leaf_hi = np.zeros((W, W))
    for i in range(7):
        cx = rng.random() * W
        cy = rng.random() * W
        for k in range(3 + int(rng.random() * 2)):
            a = rng.random() * TAU
            ox = cx + math.cos(a) * 3.0
            oy = cy + math.sin(a) * 3.0
            add_disc(clover, ox, oy, 2.6 + rng.random() * 1.6, 1.9 + rng.random(), a + 0.7,
                     0.7 + rng.random() * 0.3, 'max', 0.35)
        add_disc(leaf_hi, cx, cy, 1.6, 1.6, 0.0, 0.8, 'max', 0.2)
    flowers = np.zeros((W, W))
    for i in range(9):
        cx = rng.random() * W
        cy = rng.random() * W
        r = 0.8 + rng.random() * 0.9
        add_disc(flowers, cx, cy, r, r, 0.0, 0.95, 'max', 0.15)
        for k in range(3):
            a = rng.random() * TAU
            add_disc(flowers, cx + math.cos(a) * r * 1.5, cy + math.sin(a) * r * 1.5, r * 0.7, r * 0.7, 0.0, 0.6, 'max', 0.3)

    # Height: soft turf swells, tufts, raised blades and leaf clusters.
    h = 0.36 + 0.20 * turf + 0.16 * broad + 0.04 * grain
    h = h + 0.34 * bright + 0.22 * dark + 0.26 * clover + 0.30 * leaf_hi + 0.08 * flowers
    h = clamp01(h)

    # Albedo detail multipliers (pale sunlit turf tint).
    base = np.array([0.94, 0.995, 0.80])
    m = 0.80 + 0.28 * (broad - 0.5) + 0.16 * (turf - 0.5) + 0.05 * (grain - 0.5)
    col = base[None, None, :] * m[:, :, None]
    col[:, :, 0] += 0.045 * (broad - 0.5)
    col[:, :, 1] += 0.02 * (turf - 0.5)
    col[:, :, 2] -= 0.03 * (turf - 0.5)

    # Sunlit blade highlights (warm yellow-green) and shaded blade depth.
    col[:, :, 0] += bright * 0.19 + bright * bright * 0.10
    col[:, :, 1] += bright * 0.10 + bright * bright * 0.06
    col[:, :, 2] += bright * 0.03
    col[:, :, 0] -= dark * 0.30
    col[:, :, 1] -= dark * 0.19
    col[:, :, 2] -= dark * 0.18
    # Clover clusters read as fresh bright leaves; dark gaps between blades.
    col[:, :, 0] += clover * 0.05
    col[:, :, 1] += clover * 0.11
    col[:, :, 2] += clover * 0.01
    col[:, :, 0] += leaf_hi * 0.14
    col[:, :, 1] += leaf_hi * 0.10
    col[:, :, 2] += leaf_hi * 0.04
    # Tiny cream / buttercup flecks.
    col[:, :, 0] += flowers * 0.28
    col[:, :, 1] += flowers * 0.20
    col[:, :, 2] += flowers * 0.02
    col = clamp01(col)

    rough = 0.84 + 0.07 * (broad - 0.5) - 0.05 * bright + 0.05 * (turf - 0.5) + 0.02 * grain
    rough = clamp01(rough)
    return col, h, rough


def tile_dirt(W):
    rng = np.random.default_rng(1002)
    broad = pfbm(41, W, W, 2, 2, 3, 0.55)
    mottle = pfbm(47, W, W, 5, 5, 3, 0.5)
    grain = pfbm(53, W, W, 26, 26, 2, 0.45)
    pebbles = np.zeros((W, W))
    peb_hi = np.zeros((W, W))
    peb_lo = np.zeros((W, W))
    for i in range(38):
        cx = rng.random() * W
        cy = rng.random() * W
        rx = 1.4 + rng.random() * 3.4
        ry = 1.1 + rng.random() * 2.4
        rot = rng.random() * TAU
        add_disc(pebbles, cx, cy, rx, ry, rot, 0.72 + rng.random() * 0.28, 'max', 0.5)
        # rim / shadow highlight on the sun-facing side
        add_disc(peb_hi, cx - 0.4, cy - 0.5, rx * 0.7, ry * 0.6, rot, 0.6, 'max', 0.3)
        add_disc(peb_lo, cx + 0.5, cy + 0.7, rx * 0.85, ry * 0.75, rot, 0.6, 'max', 0.4)
    # Packed-earth worn bands / trampled tracks (soft, low-contrast so the
    # lane reads as walked soil rather than a striped pattern).
    ruts = np.zeros((W, W))
    for i in range(4):
        y0 = rng.random() * W
        x0 = rng.random() * W
        pts = [(x0, y0)]
        for k in range(4):
            pts.append((pts[-1][0] + 12 + rng.random() * 8, pts[-1][1] + (rng.random() - 0.5) * 4.5))
        add_stroke(ruts, pts, 3.4 + rng.random() * 2.0, 0.5 + rng.random() * 0.22, 'max')
    # Tiny scattered grit flecks and dry straw bits.
    grit = np.zeros((W, W))
    for i in range(130):
        cx = rng.random() * W
        cy = rng.random() * W
        r = 0.6 + rng.random() * 1.0
        add_disc(grit, cx, cy, r, r, rng.random() * TAU, 0.6 + rng.random() * 0.4, 'max', 0.2)

    h = 0.34 + 0.24 * mottle + 0.16 * broad + 0.06 * grain + 0.26 * pebbles + 0.16 * peb_hi
    h = h - 0.14 * ruts + 0.10 * grit
    h = clamp01(h)

    base = np.array([0.88, 0.82, 0.70])
    m = 0.80 + 0.36 * (broad - 0.5) + 0.24 * (mottle - 0.5) + 0.08 * (grain - 0.5)
    col = base[None, None, :] * m[:, :, None]
    # Damp dark soil patches and pale dry earth.
    damp = ss(0.56, 0.86, pfbm(61, W, W, 3, 3, 2, 0.6))
    col[:, :, 0] -= damp * 0.12
    col[:, :, 1] -= damp * 0.14
    col[:, :, 2] -= damp * 0.13
    col[:, :, 0] -= ruts * 0.10
    col[:, :, 1] -= ruts * 0.10
    col[:, :, 2] -= ruts * 0.09
    col[:, :, 0] += pebbles * 0.16 - peb_lo * 0.26
    col[:, :, 1] += pebbles * 0.13 - peb_lo * 0.23
    col[:, :, 2] += pebbles * 0.07 - peb_lo * 0.20
    col[:, :, 0] += peb_hi * 0.22
    col[:, :, 1] += peb_hi * 0.18
    col[:, :, 2] += peb_hi * 0.12
    col[:, :, 0] += grit * 0.10
    col[:, :, 1] += grit * 0.09
    col[:, :, 2] += grit * 0.06
    col = clamp01(col)

    rough = 0.86 + 0.05 * (mottle - 0.5) - 0.07 * damp + 0.05 * pebbles - 0.06 * peb_hi
    rough = clamp01(rough)
    return col, h, rough


def tile_cobble(W):
    d1, d2, edge, idx, rn, rn2 = torus_voronoi(91, W, W, 5, 5, jitter=0.34)
    # Mortar gap near cell borders, rounded stone domes.
    mortar = ss(0.10, 0.015, edge)
    dome = ss(0.78, 0.10, d1)
    # slightly irregular stone tops: small pits and chips
    pit = pfbm(97, W, W, 9, 9, 2, 0.5)
    grain = pfbm(103, W, W, 30, 30, 2, 0.5)
    crack = ss(0.72, 0.86, pfbm(109, W, W, 4, 4, 2, 0.55)) * dome * 0.5
    mossy = ss(0.62, 0.88, pfbm(113, W, W, 3, 3, 2, 0.5)) * mortar
    # soft moss / grit tucked into mortar joints
    mossGrit = ss(0.66, 0.92, pfbm(117, W, W, 7, 7, 2, 0.5))

    h = 0.18 + 0.60 * dome * (1.0 - mortar * 0.92) + 0.07 * pit + 0.04 * grain - 0.10 * crack
    h = clamp01(h)

    base_lo = np.array([0.83, 0.80, 0.72])
    base_hi = np.array([1.00, 0.97, 0.88])
    # per-stone warm / cool tint variation
    warm = (rn - 0.5)
    tintR = 0.97 + 0.10 * warm
    tintG = 0.955 + 0.02 * warm
    tintB = 0.88 - 0.10 * warm
    col = np.empty((W, W, 3))
    # mortar / dirt joint
    mort_col = np.array([0.46, 0.43, 0.36])
    stone_col = (base_lo[None, None, :] * (0.88 + 0.22 * (rn[:, :, None] - 0.35)) +
                 base_hi[None, None, :] * (0.2 * dome[:, :, None]))
    stone_col[:, :, 0] *= tintR
    stone_col[:, :, 1] *= tintG
    stone_col[:, :, 2] *= tintB
    stone_col[:, :, 0] += 0.06 * (pit - 0.5) + 0.04 * (grain - 0.5)
    stone_col[:, :, 1] += 0.05 * (pit - 0.5) + 0.04 * (grain - 0.5)
    stone_col[:, :, 2] += 0.04 * (pit - 0.5) + 0.03 * (grain - 0.5)
    # edge occlusion darkening where stone meets mortar
    occ = 1.0 - 0.30 * ss(0.30, 0.05, edge)
    stone_col *= occ[:, :, None]
    stone_col[:, :, 0] -= crack * 0.24
    stone_col[:, :, 1] -= crack * 0.23
    stone_col[:, :, 2] -= crack * 0.20
    mort = mort_col[None, None, :] + mossGrit[:, :, None] * np.array([-0.08, 0.16, -0.12])[None, None, :]
    mort[:, :, 0] -= 0.08 * (pit - 0.5)
    mort[:, :, 1] -= 0.07 * (pit - 0.5)
    mort[:, :, 2] -= 0.05 * (pit - 0.5)
    col = stone_col * (1.0 - mortar[:, :, None]) + mort * mortar[:, :, None]
    # moss smudges clinging to joints
    col[:, :, 1] += mossy * 0.10
    col[:, :, 2] -= mossy * 0.04
    col = clamp01(col)

    rough = 0.72 + 0.09 * (pit - 0.5) + 0.16 * mortar - 0.10 * dome * 0.5 + 0.04 * grain
    rough = clamp01(rough)
    return col, h, rough


def tile_stone(W):
    # Irregular weathered flagstone slabs (larger Voronoi cells) with mossy
    # joints, lichen, pits and weathered stains.
    d1, d2, edge, idx, rn, rn2 = torus_voronoi(131, W, W, 3, 3, jitter=0.44)
    mortar = ss(0.115, 0.02, edge)
    dome = ss(0.86, 0.16, d1)
    f = pfbm(137, W, W, 5, 5, 3, 0.55)
    grain = pfbm(141, W, W, 28, 28, 2, 0.5)
    lichen = ss(0.60, 0.86, pfbm(143, W, W, 4, 4, 2, 0.55))
    weather = ss(0.58, 0.84, pfbm(149, W, W, 3, 3, 2, 0.5))
    pit = pfbm(151, W, W, 11, 11, 2, 0.5)
    crackN = pfbm(157, W, W, 4, 4, 3, 0.6)
    crack = ss(0.74, 0.88, crackN) * dome
    # chiselled / weathered grooves inside slabs
    groove = ss(0.60, 0.80, pfbm(163, W, W, 6, 2, 2, 0.5)) * dome * 0.5
    mossy = ss(0.62, 0.9, pfbm(167, W, W, 3, 3, 2, 0.5)) * mortar
    moss_edge = ss(0.64, 0.9, pfbm(169, W, W, 5, 5, 2, 0.5)) * ss(0.38, 0.10, edge) * (1 - mortar)

    h = 0.18 + 0.56 * dome * (1.0 - mortar * 0.92) + 0.08 * (f - 0.5) + 0.05 * grain
    h += 0.06 * (pit - 0.5) - 0.12 * crack - 0.08 * groove + 0.04 * lichen
    h = clamp01(h)

    # per-slab tint: warm pale sandstone to cool grey
    warm = rn - 0.5
    slab = np.empty((W, W, 3))
    slab[:, :, 0] = 0.90 + 0.12 * warm + 0.10 * (f - 0.5) + 0.05 * (grain - 0.5)
    slab[:, :, 1] = 0.88 + 0.04 * warm + 0.09 * (f - 0.5) + 0.05 * (grain - 0.5)
    slab[:, :, 2] = 0.79 - 0.10 * warm + 0.08 * (f - 0.5) + 0.04 * (grain - 0.5)
    slab[:, :, 0] += 0.04 * (rn2 - 0.5)
    slab[:, :, 1] += 0.03 * (rn2 - 0.5)
    # lichen pale green/cream smudges
    slab[:, :, 0] += lichen * 0.06 - lichen * 0.07
    slab[:, :, 1] += lichen * 0.12
    slab[:, :, 2] -= lichen * 0.10
    # weather stains / cracks
    slab[:, :, 0] -= weather * 0.12
    slab[:, :, 1] -= weather * 0.12
    slab[:, :, 2] -= weather * 0.10
    slab[:, :, 0] -= crack * 0.25
    slab[:, :, 1] -= crack * 0.25
    slab[:, :, 2] -= crack * 0.22
    slab[:, :, 0] -= groove * 0.10
    slab[:, :, 1] -= groove * 0.10
    slab[:, :, 2] -= groove * 0.08
    slab[:, :, 0] += pit * 0.04
    slab[:, :, 1] += pit * 0.04
    slab[:, :, 2] += pit * 0.04
    # edge occlusion
    slab *= (1.0 - 0.26 * ss(0.30, 0.06, edge))[:, :, None]

    # mortar + mossy joints
    mort_col = np.array([0.50, 0.48, 0.38])
    mort = mort_col[None, None, :] + mossy[:, :, None] * np.array([-0.10, 0.14, -0.10])[None, None, :]
    mort[:, :, 0] += 0.04 * (grain - 0.5)
    mort[:, :, 1] += 0.04 * (grain - 0.5)
    mort[:, :, 2] += 0.03 * (grain - 0.5)
    col = slab * (1.0 - mortar[:, :, None]) + mort * mortar[:, :, None]
    col[:, :, 0] -= moss_edge * 0.10
    col[:, :, 1] += moss_edge * 0.10
    col[:, :, 2] -= moss_edge * 0.10
    col = clamp01(col)

    rough = 0.80 + 0.06 * (f - 0.5) + 0.10 * mortar - 0.10 * lichen + 0.04 * grain
    rough = clamp01(rough)
    return col, h, rough


def tile_moss(W):
    clumps = clump_field(201, W, W, 30, 0.075, 0.75, 1.6)
    clumps2 = clump_field(203, W, W, 16, 0.11, 0.8, 1.5)
    f = pfbm(207, W, W, 4, 4, 3, 0.55)
    grain = pfbm(211, W, W, 24, 24, 2, 0.5)
    tiny = pfbm(213, W, W, 34, 34, 2, 0.45)
    leaf = pfbm(217, W, W, 8, 8, 2, 0.5)
    # tiny moss spore heads / dew drops
    rng = np.random.default_rng(219)
    dew = np.zeros((W, W))
    for i in range(22):
        cx = rng.random() * W
        cy = rng.random() * W
        r = 0.8 + rng.random() * 1.2
        add_disc(dew, cx, cy, r, r, 0.0, 0.85, 'max', 0.3)

    h = 0.34 + 0.46 * clamp01(clumps) + 0.18 * clamp01(clumps2) + 0.16 * f + 0.07 * grain
    h += 0.10 * (tiny - 0.5) - 0.06 * ss(0.55, 0.82, leaf) + 0.12 * dew
    h = clamp01(h)

    base = np.array([0.82, 0.985, 0.72])
    m = 0.84 + 0.22 * (f - 0.5) + 0.10 * (grain - 0.5)
    col = base[None, None, :] * m[:, :, None]
    col[:, :, 0] += 0.07 * clamp01(clumps - 0.4)
    col[:, :, 1] += 0.06 * clamp01(clumps - 0.3)
    col[:, :, 2] -= 0.05 * clamp01(clumps - 0.4)
    col[:, :, 1] -= 0.10 * ss(0.55, 0.82, leaf)
    col[:, :, 0] -= 0.10 * ss(0.55, 0.82, leaf)
    col[:, :, 0] -= 0.12 * (tiny - 0.5)
    col[:, :, 1] -= 0.08 * (tiny - 0.5)
    col[:, :, 0] += dew * 0.15
    col[:, :, 1] += dew * 0.12
    col[:, :, 2] += dew * 0.18
    col = clamp01(col)

    rough = 0.90 + 0.05 * (f - 0.5) - 0.06 * clamp01(clumps) + 0.03 * grain
    rough = clamp01(rough)
    return col, h, rough


def tile_mud(W):
    U = (np.arange(W, dtype=np.float64) + 0.5) / W
    V = (np.arange(W, dtype=np.float64) + 0.5) / W
    broad = pfbm(301, W, W, 2, 2, 3, 0.55)
    lumps = pfbm(307, W, W, 5, 5, 3, 0.5)
    flow = pfbm(311, W, W, 3, 1, 3, 0.6)
    grain = pfbm(313, W, W, 22, 22, 2, 0.45)
    wet = ss(0.52, 0.80, pfbm(317, W, W, 3, 2, 3, 0.6))
    wet2 = ss(0.58, 0.86, pfbm(319, W, W, 6, 4, 2, 0.5))
    puddle = ss(0.72, 0.90, pfbm(323, W, W, 2, 2, 2, 0.5))
    bubbles = np.zeros((W, W))
    rng = np.random.default_rng(329)
    for i in range(14):
        cx = rng.random() * W
        cy = rng.random() * W
        r = 1.0 + rng.random() * 2.4
        add_disc(bubbles, cx, cy, r, r * 0.85, rng.random() * TAU, 0.7 + rng.random() * 0.3, 'max', 0.45)

    h = 0.30 + 0.26 * lumps + 0.20 * broad + 0.10 * flow + 0.05 * grain
    h = h - 0.14 * wet - 0.10 * wet2 + 0.10 * bubbles
    h = clamp01(h)

    base = np.array([0.92, 0.845, 0.72])
    m = 0.82 + 0.26 * (broad - 0.5) + 0.16 * (lumps - 0.5) + 0.08 * (flow - 0.5) + 0.04 * (grain - 0.5)
    col = base[None, None, :] * m[:, :, None]
    # Wet bog mud darkens and cools; dry lumps lift pale.
    col[:, :, 0] -= wet * 0.20 + wet2 * 0.12
    col[:, :, 1] -= wet * 0.19 + wet2 * 0.10
    col[:, :, 2] -= wet * 0.16 + wet2 * 0.06
    col[:, :, 0] += 0.05 * (lumps - 0.5) - 0.07 * puddle
    col[:, :, 1] += 0.04 * (lumps - 0.5) - 0.06 * puddle
    col[:, :, 2] -= 0.02 * (lumps - 0.5) - 0.03 * puddle
    # glossy wet sheen highlights on the puddle rims
    sheen = ss(0.58, 0.82, flow) * wet * 0.6
    col[:, :, 0] += sheen * 0.10
    col[:, :, 1] += sheen * 0.10
    col[:, :, 2] += sheen * 0.09
    col[:, :, 0] += bubbles * 0.14
    col[:, :, 1] += bubbles * 0.10
    col[:, :, 2] += bubbles * 0.04
    col = clamp01(col)

    # Wet mud is glossier: low roughness where wet.
    rough = 0.88 - 0.38 * wet - 0.26 * wet2 - 0.20 * puddle + 0.05 * (lumps - 0.5) + 0.04 * grain
    rough = clamp01(rough)
    return col, h, rough


def tile_sand(W):
    broad = pfbm(401, W, W, 2, 2, 3, 0.55)
    ripples = pfbm(407, W, W, 3, 2, 3, 0.6)
    # elongated ripple ridges (two crossed wave fields)
    warp = pfbm(409, W, W, 2, 2, 2, 0.5)
    vv = (np.arange(W, dtype=np.float64)[:, None] + 0.5) / W
    uu = (np.arange(W, dtype=np.float64)[None, :] + 0.5) / W
    ridge1 = 0.5 + 0.5 * np.sin(TAU * (vv * 7.0 + uu * 1.5 + warp * 1.8))
    ridge2 = 0.5 + 0.5 * np.sin(TAU * (vv * 11.0 - uu * 2.0 + pfbm(413, W, W, 3, 2, 2, 0.5) * 1.6 + 1.7))
    ripple = ss(0.52, 0.88, 0.6 * ridge1 + 0.4 * ridge2)
    grain = pfbm(419, W, W, 30, 30, 2, 0.45)
    speck = pfbm(421, W, W, 16, 16, 2, 0.5)
    shells = np.zeros((W, W))
    rng = np.random.default_rng(425)
    for i in range(10):
        cx = rng.random() * W
        cy = rng.random() * W
        r = 1.0 + rng.random() * 1.8
        add_disc(shells, cx, cy, r, r * 0.8, rng.random() * TAU, 0.7, 'max', 0.3)
        add_disc(shells, cx, cy, r * 0.55, r * 0.5, rng.random() * TAU, 0.4, 'max', 0.2)
    pebbles = np.zeros((W, W))
    for i in range(20):
        cx = rng.random() * W
        cy = rng.random() * W
        r = 0.8 + rng.random() * 1.6
        add_disc(pebbles, cx, cy, r, r * 0.8, rng.random() * TAU, 0.65, 'max', 0.25)

    h = 0.32 + 0.34 * ripple + 0.16 * broad + 0.06 * grain + 0.06 * (ripples - 0.5)
    h += 0.22 * pebbles + 0.28 * shells
    h = clamp01(h)

    base = np.array([0.995, 0.955, 0.82])
    m = 0.86 + 0.22 * (broad - 0.5) + 0.12 * (ripples - 0.5) + 0.05 * (grain - 0.5)
    col = base[None, None, :] * m[:, :, None]
    # wind-ripple shadows and sunlit crests
    col[:, :, 0] += ripple * 0.10
    col[:, :, 1] += ripple * 0.08
    col[:, :, 2] += ripple * 0.04
    col[:, :, 0] -= 0.10 * (ripples - 0.5)
    col[:, :, 1] -= 0.08 * (ripples - 0.5)
    col[:, :, 2] -= 0.06 * (ripples - 0.5)
    col[:, :, 0] -= 0.12 * (speck - 0.5)
    col[:, :, 1] -= 0.11 * (speck - 0.5)
    col[:, :, 2] -= 0.09 * (speck - 0.5)
    col[:, :, 0] += pebbles * 0.08 - pebbles * 0.05
    col[:, :, 1] += pebbles * 0.04
    col[:, :, 2] -= pebbles * 0.07
    col[:, :, 0] += shells * 0.16
    col[:, :, 1] += shells * 0.14
    col[:, :, 2] += shells * 0.10
    col = clamp01(col)

    rough = 0.88 + 0.04 * (broad - 0.5) - 0.05 * ripple + 0.03 * grain
    rough = clamp01(rough)
    return col, h, rough


def tile_bark(W):
    f = pfbm(501, W, W, 3, 2, 2, 0.55)
    r1 = pfbm(503, W, W, 9, 1, 3, 0.55)
    r2 = pfbm(507, W, W, 5, 1, 3, 0.6)
    ridge = ss(0.50, 0.80, r1 + 0.25 * r2)
    groove = ss(0.42, 0.12, r1 + 0.15 * r2)
    grain = pfbm(511, W, W, 24, 20, 2, 0.5)
    knots = np.zeros((W, W))
    rng = np.random.default_rng(513)
    for i in range(4):
        add_disc(knots, rng.random() * W, rng.random() * W, 4 + rng.random() * 2.5, 3 + rng.random() * 2, rng.random() * TAU, 0.9, 'max', 0.5)

    h = 0.26 + 0.52 * ridge - 0.26 * groove + 0.12 * f + 0.06 * grain + 0.10 * knots
    h = clamp01(h)
    lum = 0.72 + 0.22 * (f - 0.5) + 0.28 * ridge - 0.28 * groove + 0.06 * grain
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 1.02 + ridge * 0.08
    col[:, :, 1] = lum * 0.92 + ridge * 0.04
    col[:, :, 2] = lum * 0.80
    col -= knots[:, :, None] * 0.16
    col = clamp01(col)
    rough = 0.86 + 0.04 * (f - 0.5) - 0.06 * ridge
    return col, h, clamp01(rough)


def tile_timber(W):
    f = pfbm(601, W, W, 2, 1, 2, 0.55)
    g1 = pfbm(603, W, W, 1, 12, 2, 0.55)
    g2 = pfbm(607, W, W, 2, 6, 2, 0.55)
    knot = pfbm(611, W, W, 4, 3, 2, 0.5)
    grain = pfbm(613, W, W, 20, 24, 2, 0.5)
    h = 0.26 + 0.36 * g1 + 0.20 * g2 + 0.10 * f + 0.05 * grain + 0.14 * ss(0.7, 0.9, knot)
    h = clamp01(h)
    lum = 0.80 + 0.16 * (f - 0.5) + 0.12 * (g1 - 0.5) - 0.08 * (g2 - 0.5) + 0.06 * (grain - 0.5) + 0.12 * ss(0.72, 0.92, knot)
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 1.00
    col[:, :, 1] = lum * 0.92
    col[:, :, 2] = lum * 0.80
    col[:, :, 0] += 0.04 * (f - 0.5)
    col = clamp01(col)
    rough = 0.80 + 0.04 * (g1 - 0.5) + 0.03 * grain
    return col, h, clamp01(rough)


def tile_plaster(W):
    f = pfbm(701, W, W, 2, 2, 2, 0.5)
    s1 = pfbm(703, W, W, 3, 2, 2, 0.5)
    s2 = pfbm(707, W, W, 7, 5, 2, 0.5)
    stain = ss(0.70, 0.92, pfbm(711, W, W, 2, 2, 2, 0.5)) * 0.7
    streak = ss(0.80, 0.95, pfbm(713, W, W, 4, 9, 2, 0.5)) * 0.6
    grain = pfbm(717, W, W, 28, 28, 2, 0.45)
    h = 0.40 + 0.22 * (s1 - 0.5) + 0.18 * (s2 - 0.5) + 0.10 * (f - 0.5) - 0.10 * streak + 0.05 * grain
    h = clamp01(h)
    lum = 0.88 + 0.10 * (f - 0.5) + 0.07 * (s1 - 0.5) - 0.06 * (s2 - 0.5) - 0.12 * stain - 0.10 * streak + 0.04 * (grain - 0.5)
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 1.01
    col[:, :, 1] = lum * 0.99
    col[:, :, 2] = lum * 0.94
    col[:, :, 0] -= stain * 0.04
    col[:, :, 1] -= stain * 0.05
    col[:, :, 2] -= stain * 0.06
    col = clamp01(col)
    rough = 0.76 + 0.05 * (s1 - 0.5) + 0.03 * grain
    return col, h, clamp01(rough)


def tile_thatch(W):
    f = pfbm(801, W, W, 2, 2, 2, 0.55)
    strand = pfbm(803, W, W, 1, 16, 2, 0.55)
    strand2 = pfbm(807, W, W, 3, 10, 2, 0.5)
    grain = pfbm(811, W, W, 24, 24, 2, 0.45)
    band = (np.arange(W, dtype=np.float64)[:, None] + 0.5) / W * 4.0
    bf = band - np.floor(band)
    seam = ss(0.0, 0.13, np.minimum(bf, 1 - bf))
    lip = ss(0.14, 0.42, np.minimum(bf, 1 - bf))
    h = 0.32 + 0.42 * strand + 0.18 * strand2 + 0.10 * (f - 0.5) - 0.22 * (1 - seam) + 0.16 * lip + 0.04 * grain
    h = clamp01(h)
    lum = 0.78 + 0.16 * (f - 0.5) + 0.18 * (strand - 0.5) + 0.08 * (strand2 - 0.5) - 0.20 * (1 - seam) + 0.05 * lip
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 1.00
    col[:, :, 1] = lum * 0.93
    col[:, :, 2] = lum * 0.74
    col = clamp01(col)
    rough = 0.92 + 0.03 * (f - 0.5)
    return col, h, clamp01(rough)


def tile_slate(W):
    f = pfbm(901, W, W, 3, 3, 2, 0.5)
    grain = pfbm(903, W, W, 24, 24, 2, 0.45)
    row_f = (np.arange(W, dtype=np.float64)[:, None] + 0.5) / W * 4.0
    rowIdx = np.floor(row_f).astype(int)
    lv = row_f - np.floor(row_f)
    uu = (np.arange(W, dtype=np.float64)[None, :] + 0.5) / W * 3.0 + np.where(rowIdx % 2 == 0, 0.0, 0.5)
    ci = np.floor(uu).astype(int)
    lu = uu - np.floor(uu)
    gapU = ss(0.01, 0.09, lu)
    gapV = ss(0.01, 0.12, lv)
    lip = gapU * gapV
    shade = ss(0.78, 1.0, lv) * 0.32 + ss(0.88, 1.0, lu) * 0.10
    idv = noise_grid(905, W, W, 3, 4)
    h = 0.24 + 0.52 * lip + 0.08 * (f - 0.5) - 0.18 * shade * lip + 0.04 * grain
    h = clamp01(h)
    lum = (0.84 + 0.10 * (idv - 0.5) + 0.08 * (f - 0.5) + 0.03 * grain) * (0.44 + 0.56 * lip) - shade * lip * 0.32
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 0.95
    col[:, :, 1] = lum * 0.96
    col[:, :, 2] = lum * 1.02
    col = clamp01(col)
    rough = 0.62 + 0.08 * (f - 0.5) + 0.18 * (1 - lip)
    return col, h, clamp01(rough)


def tile_metal(W):
    f = pfbm(1001, W, W, 2, 2, 2, 0.5)
    br1 = pfbm(1003, W, W, 9, 1, 2, 0.55)
    br2 = pfbm(1007, W, W, 3, 2, 2, 0.5)
    scratch = ss(0.78, 0.94, pfbm(1011, W, W, 2, 5, 2, 0.5))
    grain = pfbm(1013, W, W, 28, 28, 2, 0.45)
    h = 0.36 + 0.24 * br1 + 0.10 * br2 + 0.08 * (f - 0.5) + 0.16 * scratch + 0.04 * grain
    h = clamp01(h)
    lum = 0.80 + 0.14 * (br1 - 0.5) + 0.06 * (f - 0.5) - 0.12 * scratch + 0.06 * (grain - 0.5)
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 0.98
    col[:, :, 1] = lum * 0.995
    col[:, :, 2] = lum * 1.02
    col = clamp01(col)
    rough = 0.44 + 0.10 * (br1 - 0.5) + 0.08 * scratch + 0.04 * grain
    return col, h, clamp01(rough)


def tile_foliage(W):
    clumps = clump_field(1101, W, W, 24, 0.08, 0.8, 1.6)
    f = pfbm(1103, W, W, 2, 2, 3, 0.55)
    leafN = pfbm(1107, W, W, 7, 7, 2, 0.5)
    leafN2 = pfbm(1111, W, W, 4, 4, 2, 0.5)
    hi = ss(0.60, 0.88, leafN)
    lo = ss(0.42, 0.12, leafN)
    grain = pfbm(1113, W, W, 24, 24, 2, 0.45)
    h = 0.32 + 0.46 * clamp01(clumps) + 0.20 * hi - 0.14 * lo + 0.12 * (f - 0.5) + 0.05 * grain
    h = clamp01(h)
    lum = 0.80 + 0.16 * (f - 0.5) + 0.22 * hi - 0.20 * lo + 0.07 * (leafN2 - 0.5) + 0.05 * (grain - 0.5)
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 0.94 + hi * 0.03
    col[:, :, 1] = lum * 1.01 + hi * 0.03
    col[:, :, 2] = lum * 0.80
    col[:, :, 1] += clamp01(clumps - 0.5) * 0.06
    col = clamp01(col)
    rough = 0.82 + 0.04 * (f - 0.5) + 0.03 * grain
    return col, h, clamp01(rough)


def tile_cloth(W):
    f = pfbm(1201, W, W, 2, 2, 2, 0.5)
    uu = (np.arange(W, dtype=np.float64)[None, :] + 0.5) / W
    vv = (np.arange(W, dtype=np.float64)[:, None] + 0.5) / W
    weave = np.sin(uu * TAU * 16) * np.sin(vv * TAU * 16)
    weave2 = np.sin(uu * TAU * 8 + 0.5) * np.sin(vv * TAU * 8 + 0.5)
    fold = pfbm(1203, W, W, 2, 4, 2, 0.5)
    grain = pfbm(1207, W, W, 28, 28, 2, 0.45)
    h = 0.34 + 0.20 * weave + 0.22 * weave2 + 0.14 * (f - 0.5) + 0.06 * grain
    h = clamp01(h)
    lum = 0.86 + 0.10 * (f - 0.5) + 0.05 * weave + 0.04 * weave2 - 0.10 * ss(0.55, 0.9, fold) + 0.03 * (grain - 0.5)
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 0.99
    col[:, :, 1] = lum * 0.99
    col[:, :, 2] = lum * 0.96
    col = clamp01(col)
    rough = 0.82 + 0.04 * (f - 0.5) + 0.03 * weave2
    return col, h, clamp01(rough)


def tile_paint(W):
    f = pfbm(1301, W, W, 2, 2, 2, 0.5)
    brush = pfbm(1303, W, W, 3, 6, 2, 0.5)
    brush2 = pfbm(1307, W, W, 8, 3, 2, 0.5)
    grain = pfbm(1311, W, W, 26, 26, 2, 0.45)
    h = 0.42 + 0.20 * (brush - 0.5) + 0.16 * (brush2 - 0.5) + 0.10 * (f - 0.5) + 0.05 * grain
    h = clamp01(h)
    lum = 0.90 + 0.10 * (f - 0.5) + 0.07 * (brush - 0.5) - 0.06 * (brush2 - 0.5) + 0.04 * (grain - 0.5)
    col = np.empty((W, W, 3))
    col[:, :, 0] = lum * 1.00
    col[:, :, 1] = lum * 0.98
    col[:, :, 2] = lum * 0.92
    col = clamp01(col)
    rough = 0.64 + 0.06 * (f - 0.5) + 0.04 * (brush - 0.5)
    return col, h, clamp01(rough)


TILES = {
    0: ('grass', tile_grass, 9.0),
    1: ('dirt', tile_dirt, 8.0),
    2: ('cobble', tile_cobble, 11.0),
    3: ('bark', tile_bark, 10.0),
    4: ('timber', tile_timber, 8.0),
    5: ('plaster', tile_plaster, 6.0),
    6: ('thatch', tile_thatch, 9.0),
    7: ('slate', tile_slate, 8.0),
    8: ('stone', tile_stone, 11.0),
    9: ('metal', tile_metal, 8.0),
    10: ('moss', tile_moss, 9.0),
    11: ('foliage', tile_foliage, 9.0),
    12: ('mud', tile_mud, 9.0),
    13: ('cloth', tile_cloth, 6.0),
    14: ('paint', tile_paint, 5.0),
    15: ('sand', tile_sand, 8.0),
}


def build_atlas(only=None):
    albedo = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    rough = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float64)
    cell_idxs = (np.arange(CELL_SIZE) - CELL_PAD) % TILE_SIZE
    for idx in range(16):
        name, fn, strength = TILES[idx]
        if only is not None and name not in only:
            continue
        col, h, r = fn(TILE_SIZE)
        nrm = height_to_normal(h, strength)
        col_p = col[cell_idxs][:, cell_idxs]
        nrm_p = nrm[cell_idxs][:, cell_idxs]
        r_p = r[cell_idxs][:, cell_idxs]
        cx = (idx % 4) * CELL_SIZE
        cy = (idx // 4) * CELL_SIZE
        albedo[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = col_p
        normal[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = nrm_p
        rough[cy:cy + CELL_SIZE, cx:cx + CELL_SIZE] = r_p[:, :, None]
        print('[tile] %-8s ok' % name)
    return albedo, normal, rough


def write_atlas(only=None):
    os.makedirs(ASSET_DIR, exist_ok=True)
    albedo, normal, rough = build_atlas(only)
    apath = os.path.join(ASSET_DIR, 'ground_atlas.png')
    npath = os.path.join(ASSET_DIR, 'ground_normal.png')
    rpath = os.path.join(ASSET_DIR, 'ground_rough.png')
    write_png(apath, albedo)
    write_png(npath, normal)
    write_png(rpath, rough)
    print('[atlas] wrote %s + %s + %s (%dx%d)' % (apath, npath, rpath, ATLAS_SIZE, ATLAS_SIZE))
    manifest = {
        'generator': 'tools/blender/rs_ground_assets.py',
        'atlas': 'ground/ground_atlas.png',
        'normal': 'ground/ground_normal.png',
        'roughness': 'ground/ground_rough.png',
        'size': ATLAS_SIZE,
        'cell': CELL_SIZE,
        'tile': TILE_SIZE,
        'pad': CELL_PAD,
        'cells': CELL_NAMES
    }
    with open(os.path.join(ASSET_DIR, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=2)
    return apath, npath, rpath


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = {'only': None, 'previews': None, 'atlas_only': False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--only' and i + 1 < len(argv):
            opts['only'] = set(argv[i + 1].split(','))
            i += 2
        elif a == '--previews' and i + 1 < len(argv):
            opts['previews'] = argv[i + 1]
            i += 2
        elif a == '--atlas-only':
            opts['atlas_only'] = True
            i += 1
        else:
            i += 1
    write_atlas(opts['only'])


if __name__ == '__main__':
    main()

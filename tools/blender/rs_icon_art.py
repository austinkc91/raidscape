#!/usr/bin/env python3
"""Home-grown AAA icon atlas generator for Raidscape.

Paints every UI / item / skill / ability / discovery / contract icon from
scratch as a richly shaded, outlined, glowing 128x128 RGBA cell and packs
them into assets/models/icons/icon_atlas.png (2048x1024, 16x8 grid).

Run with Blender's bundled Python (has numpy):
    blender --background --python tools/blender/rs_icon_art.py -- [--only a,b] [--out PATH] [--size N] [--manifest PATH] [--preview DIR]

No external asset packs, no PIL, no fonts: only numpy and the stdlib PNG writer.
"""
import os
import sys
import json
import math
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rs_icon_engine import Canvas, write_png_rgba, hexrgb, rotpt, rotpts, catmull, INK, INK2  # noqa: E402

COLS = 16
ROWS = 8
CELL = 128
SUPER = 2
ATLAS_W = COLS * CELL
ATLAS_H = ROWS * CELL
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(ROOT, 'assets', 'models', 'icons')

# --------------------------------------------------------------------------- palettes
STEEL = ('#fbfdff', '#d6e2f1', '#9fb2cc', '#667a99', '#3d4c66')
STEEL_D = ('#c8d5e8', '#93a6c2', '#667a99', '#465a77', '#2b3648')
GOLD = ('#fff9c4', '#ffe27a', '#f4b63f', '#c1831f', '#845012')
GOLD_D = ('#f5d986', '#e0b055', '#b7812c', '#8d5a1a', '#5d3810')
WOOD = ('#f4cf95', '#dfab6c', '#b17a42', '#845326', '#573318')
WOOD_D = ('#c99a63', '#a4733f', '#7c5028', '#5c381a', '#3e2410')
LEATHER = ('#e6b988', '#cf9a63', '#a2713f', '#7c5030', '#51311d')
STONE = ('#ebe4cd', '#d2c9ae', '#aaa085', '#847a62', '#5a5142')
BONE = ('#fffbee', '#ece1c4', '#cbb995', '#a08a68', '#726046')
RED = ('#ffd9c6', '#ff8a5f', '#f15d33', '#bd3a1f', '#87260e')
CRIMSON = ('#ffb9ae', '#ff6a5c', '#e43636', '#a8202a', '#6f1420')
GREEN = ('#efffc6', '#cbf07d', '#90cb58', '#5cab3c', '#3c7d27')
BLUE = ('#e2f8ff', '#9fd9f6', '#5ca8de', '#3576b8', '#244e86')
VIOLET = ('#f3e9ff', '#d4b4f8', '#a47ce0', '#704ab8', '#472c7c')
CYAN = ('#f2ffff', '#baf4ff', '#6be0f6', '#2db2d2', '#187e9c')
ORANGE = ('#fff3c9', '#ffd27d', '#ff9d40', '#f06829', '#b74017')
COPPER = ('#ffe6c2', '#ffb87a', '#e08545', '#b55a27', '#7f3c16')
SILVER = ('#ffffff', '#eef4fb', '#c3cfdf', '#94a2b8', '#687486')
CLOTH = ('#fff6d8', '#f2e1b4', '#d9c08e', '#b99a69', '#8d7347')
TEAL = ('#f0fffb', '#b6f5ea', '#5cd8c8', '#2aa9a0', '#1a706c')
BARK = ('#e2b07a', '#c0884e', '#8d5a30', '#6a4120', '#4a2b12')

def backdrop(p, cx=12.0, cy=12.3, r=12.0, a=0.52, col='#140c05'):
    p.over(p.soft(cx, cy, r, 1.5), col, a)


def ground_shadow(p, cx=12.0, cy=21.2, rx=7.6, ry=1.5, a=0.52):
    p.over(p.soft_ellipse(cx, cy, rx, ry, 1.3), '#070402', a)


def ball(p, cx, cy, r, pal, ink_w=0.48, ink_col=INK, ink_a=0.93, hl=None, hl_a=0.62, hl_r=0.5, sh_a=0.3, stops=None):
    """Shaded sphere with ink outline, specular highlight and soft bottom shade."""
    p.ink_disc(cx, cy, r, ink_w, ink_col, ink_a)
    if stops is None:
        stops = [(0.0, pal[0]), (0.32, pal[1]), (0.62, pal[2]), (0.86, pal[3]), (1.0, pal[4])]
    p.over(p.disc(cx, cy, r), p.rgrad(cx, cy, r * 1.55, stops, fx=cx - r * 0.38, fy=cy - r * 0.42))
    if hl is not None:
        hx, hy = hl
    else:
        hx, hy = cx - r * 0.34, cy - r * 0.40
    p.hl(p.disc(cx, cy, r), hx, hy, r * hl_r, '#ffffff', hl_a, 1.5, ry=r * hl_r * 0.72)
    p.sh(p.disc(cx, cy, r), cx + r * 0.22, cy + r * 0.80, r * 0.9, '#000000', sh_a, 1.4, ry=r * 0.55)
    # rim bounce on the lower-right
    p.over(p.disc(cx, cy, r) * p.soft_ellipse(cx + r * 0.55, cy + r * 0.62, r * 0.72, r * 0.38, 1.5), '#ffffff', 0.16)


def metal(p, pts, pal, p0, p1, ink_w=0.5, ink_a=0.93, hl=None, hl_a=0.55, hl_r=2.0, edge=None, holes=None):
    """Shaded polygon with ink outline; optional top-edge sheen."""
    p.ink_poly(pts, ink_w, INK, ink_a)
    m = p.poly(pts, holes)
    stops = [(0.0, pal[0]), (0.28, pal[1]), (0.6, pal[2]), (0.86, pal[3]), (1.0, pal[4])]
    p.over(m, p.grad(stops, p0, p1))
    if hl is not None:
        p.hl(m, hl[0], hl[1], hl_r, '#ffffff', hl_a, 1.6, ry=hl_r * 0.55)
    if edge:
        p.stroke(edge, 0.3, '#ffffff', 0.62)
    return m


def gem(p, cx, cy, r, pal, facets=6, ang=0.35, ink_w=0.46, glint=True, alpha_f=0.22):
    """Faceted jewel: radial body + alternate light/dark triangular facets + table + glint."""
    p.glow(cx, cy, r * 2.1, pal[1], 0.42, 1.7)
    p.ink_disc(cx, cy, r, ink_w)
    body = p.disc(cx, cy, r)
    p.over(body, p.rgrad(cx, cy, r * 1.5, [(0.0, pal[0]), (0.4, pal[1]), (0.72, pal[2]), (1.0, pal[4])], fx=cx - r * 0.3, fy=cy - r * 0.35))
    for i in range(facets):
        a0 = ang + i * 2 * math.pi / facets
        a1 = ang + (i + 1) * 2 * math.pi / facets
        rim = [(cx + r * 1.25 * math.cos(a0), cy + r * 1.25 * math.sin(a0)),
               (cx + r * 1.25 * math.cos(a1), cy + r * 1.25 * math.sin(a1))]
        wedge = p.poly([(cx, cy), rim[0], rim[1]]) * body
        if i % 2 == 0:
            p.over(wedge, '#ffffff', alpha_f)
        else:
            p.over(wedge, '#120620', alpha_f * 0.8)
    # bright table facet
    tbl = [(cx + r * 0.48 * math.cos(ang + i * 2 * math.pi / facets), cy + r * 0.48 * math.sin(ang + i * 2 * math.pi / facets)) for i in range(facets)]
    tm = p.poly(tbl) * body
    p.over(tm, p.grad([(0, pal[0]), (0.5, pal[1]), (1, pal[2])], (cx - r * 0.4, cy - r * 0.4), (cx + r * 0.4, cy + r * 0.4)), 0.9)
    p.ink_poly(tbl, 0.32, INK, 0.6)
    if glint:
        sparkle(p, cx - r * 0.42, cy - r * 0.5, r * 0.52, '#ffffff', 0.9)
        p.over(p.disc(cx + r * 0.3, cy + r * 0.38, r * 0.14), '#ffffff', 0.35)


def sparkle(p, cx, cy, r, col='#ffffff', alpha=0.9, glow=True):
    if glow:
        p.add(p.soft(cx, cy, r * 2.1, 1.8), col, alpha * 0.38)
    star = []
    for i in range(8):
        a = i * math.pi / 4
        rr = r if i % 2 == 0 else r * 0.24
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.over(p.poly(star), col, alpha)
    p.over(p.disc(cx, cy, r * 0.28), '#ffffff', min(1.0, alpha * 1.0))


def neon(p, pts, w, col, core='#ffffff', glow=None, alpha=0.95, closed=False):
    """Glowing tube stroke (coloured halo + bright body + white-hot core)."""
    if glow:
        p.add(p.soft(pts[len(pts) // 2][0], pts[len(pts) // 2][1], w * 5.0, 1.5), glow, 0.16)
        p.stroke(pts, w * 2.4, glow, 0.42, closed)
    p.stroke(pts, w * 1.35, col, 0.92, closed)
    p.stroke(pts, w * 0.62, core, alpha, closed)


def wire_tube(p, pts, r, pal=COPPER, ink_w=0.56, closed=False, hl=0.6):
    """Rounded cable / rod with ink outline, tube shading and upper-left sheen."""
    p.stroke(pts, r * 2 + ink_w, INK, 0.93, closed)
    p.stroke(pts, r * 2, pal[2], 1.0, closed)
    p.stroke(pts, r * 1.35, pal[1], 0.9, closed)
    sh = [(x - r * 0.34, y - r * 0.38) for x, y in pts]
    p.stroke(sh, r * 0.62, pal[0], hl, closed)


def tube(p, x0, y0, x1, y1, r, pal, ink_w=0.46, hl_a=0.6):
    """Straight rounded cylinder along a segment with cylindrical gradient."""
    dx, dy = x1 - x0, y1 - y0
    L = math.hypot(dx, dy) or 1.0
    nx, ny = -dy / L, dx / L
    if nx + ny < 0:  # keep the light side facing up-left
        nx, ny = -nx, -ny
    mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    p.ink_capsule(x0, y0, x1, y1, r, ink_w)
    m = p.capsule(x0, y0, x1, y1, r, r)
    stops = [(0.0, pal[0]), (0.2, pal[1]), (0.48, pal[2]), (0.78, pal[3]), (1.0, pal[4])]
    p.over(m, p.grad(stops, (mx - nx * r, my - ny * r), (mx + nx * r, my + ny * r)))
    p.over(m * p.soft(mx - nx * r * 0.45 - dx * 0.18, my - ny * r * 0.45 - dy * 0.18, r * 1.15, 1.4), '#ffffff', hl_a * 0.5)
    return m


def leaf(p, x, y, ang, L, W, pal, ink_w=0.42, rib=True, vein=True):
    """Organic leaf: ink outline, gradient fill, midrib and vein strokes."""
    ca, sa = math.cos(ang), math.sin(ang)

    def w_at(t):
        return W * (math.sin(math.pi * min(1.0, t * 1.03)) ** 0.85) * (1.0 - 0.24 * t)

    def pt(t, sgn):
        u = L * t
        v = sgn * w_at(t)
        return (x + u * ca - v * sa, y + u * sa + v * ca)

    n = 14
    pts = [pt(i / n, 1) for i in range(n + 1)] + [pt(i / n, -1) for i in range(n, -1, -1)]
    p.ink_poly(pts, ink_w, INK, 0.93)
    m = p.poly(pts)
    tipx, tipy = x + L * ca, y + L * sa
    p.over(m, p.grad([(0.0, pal[1]), (0.35, pal[2]), (0.72, pal[3]), (1.0, pal[4])], (x - 0.2 * sa, y + 0.2 * ca), (x + L * ca, y + L * sa)))
    # light side sheen
    p.over(m * p.soft_ellipse(x + L * 0.36 * ca - W * 0.34 * sa, y + L * 0.36 * sa + W * 0.34 * ca, L * 0.42, W * 0.6, 1.4), pal[0], 0.5)
    p.over(m * p.soft_ellipse(x + L * 0.7 * ca + W * 0.2 * sa, y + L * 0.7 * sa - W * 0.2 * ca, L * 0.35, W * 0.7, 1.4), '#081a04', 0.22)
    if rib:
        mid = [(x + 0.06 * L * ca, y + 0.06 * L * sa), (tipx - 0.04 * L * ca, tipy - 0.04 * L * sa)]
        p.stroke(mid, 0.34, pal[4], 0.6)
        p.stroke([(mid[0][0] - 0.16 * sa, mid[0][1] + 0.16 * ca), (mid[1][0] - 0.16 * sa, mid[1][1] + 0.16 * ca)], 0.26, pal[0], 0.5)
    if vein:
        for t in (0.28, 0.48, 0.66):
            bx = x + L * t * ca
            by = y + L * t * sa
            vlen = w_at(t) * 0.8
            for sgn in (1, -1):
                ex = bx + vlen * (-sa * sgn) + L * 0.12 * ca
                ey = by + vlen * (ca * sgn) + L * 0.12 * sa
                p.stroke([(bx, by), (ex, ey)], 0.24, pal[4], 0.42)
    return m


# =========================================================================== icons: resources
# ------------------------------------------------------------------------------------
def stroke_mask(p, pts, w, closed=False):
    mask = None
    n = len(pts)
    r = w * 0.5
    steps = range(n) if closed else range(n - 1)
    for i in steps:
        a = pts[i]
        b = pts[(i + 1) % n]
        m = p.capsule(a[0], a[1], b[0], b[1], r, r)
        mask = m if mask is None else np.maximum(mask, m)
    return mask


def ell_mask(p, cx, cy, rx, ry, ang=0.0):
    c, s = math.cos(ang), math.sin(ang)
    dx = p.XX - cx
    dy = p.YY - cy
    lx = dx * c + dy * s
    ly = -dx * s + dy * c
    u = lx / rx
    v = ly / ry
    q = np.sqrt(u * u + v * v)
    gx = lx / (rx * rx)
    gy = ly / (ry * ry)
    gm = np.sqrt(gx * gx + gy * gy) / np.maximum(q, 1e-4)
    d = (q - 1.0) / np.maximum(gm, 1e-4)
    return np.clip(0.5 - d * p.scale, 0.0, 1.0)


def ering(p, cx, cy, rx, ry, w, ang=0.0):
    outer = ell_mask(p, cx, cy, rx + w * 0.5, ry + w * 0.5, ang)
    inner = ell_mask(p, cx, cy, rx - w * 0.5, ry - w * 0.5, ang)
    return np.clip(outer - inner, 0.0, 1.0)


def band_ring(p, cx, cy, rx, ry, w, ang=0.0, pal=GOLD, ink_w=0.44, hl_a=0.7):
    """Metal hoop around a sphere: ink outline, gradient fill, upper-left sheen."""
    p.over(ering(p, cx, cy, rx, ry, w + ink_w * 2, ang), INK, 0.94)
    m = ering(p, cx, cy, rx, ry, w, ang)
    p.over(m, p.grad([(0.0, pal[0]), (0.28, pal[1]), (0.58, pal[3]), (0.82, pal[4]), (1.0, pal[4])], (cx - rx, cy - ry * 0.5), (cx + rx, cy + ry * 0.5)))
    p.over(m * p.soft(cx - rx * 0.4, cy - ry * 0.5, rx * 0.75, 1.4), '#ffffff', hl_a * 0.6)
    return m


def bottle(p, pal, glow_col, level=15.5, bulb_r=4.9, bulb_cy=15.2, neck_w=4.4, neck_top=6.7, neck_bot=11.5,
           cork_pal=WOOD, collar_pal=GOLD, wave_amp=0.42, wave_freq=1.35, cork_w=4.1, cork_h=2.8, cork_cy=5.35):
    """Glass potion flask: ink outline, glass gradients, wavy liquid, meniscus, cork and lip collar."""
    cx = 12.0
    neck_h = neck_bot - neck_top
    neck_cy = (neck_top + neck_bot) * 0.5
    p.glow(cx, bulb_cy + 0.6, 8.9, glow_col, 0.30, 1.8)
    p.ink_rrect(cx, neck_cy, neck_w, neck_h, 0.45, ow=0.5)
    p.ink_disc(cx, bulb_cy, bulb_r, 0.5)
    neck = p.rrect(cx, neck_cy, neck_w, neck_h, 0.45)
    bulb = p.disc(cx, bulb_cy, bulb_r)
    g = np.maximum(neck, bulb)
    # glass fills
    p.over(neck, p.grad([(0.0, '#f8fcff'), (0.35, '#d9e7f2'), (0.7, '#b4c7d8'), (1.0, '#8fa5ba')], (cx - neck_w * 0.4, neck_top), (cx + neck_w * 0.4, neck_bot)))
    p.over(bulb, p.rgrad(cx, bulb_cy, bulb_r * 1.7, [(0.0, '#eff7fd'), (0.35, '#c4d6e6'), (0.72, '#8ea7bd'), (1.0, '#5f7891')], fx=cx - bulb_r * 0.34, fy=bulb_cy - bulb_r * 0.42))
    # liquid below the wavy surface
    wave = lambda x: level + wave_amp * np.sin((x - cx) * wave_freq) + 0.14 * np.sin((x - cx) * wave_freq * 2.4 + 1.2)
    surf = wave(p.XX)
    liquid = g * np.clip((p.YY - surf) * 14.0 + 0.5, 0.0, 1.0)
    p.over(liquid, p.rgrad(cx, bulb_cy + 0.6, bulb_r * 1.9, [(0.0, pal[1]), (0.2, pal[2]), (0.5, pal[3]), (0.8, pal[4]), (1.0, pal[4])], fx=cx - bulb_r * 0.34, fy=bulb_cy - bulb_r * 0.25))
    p.over(liquid * p.soft(cx - 1.2, bulb_cy - 0.4, bulb_r * 0.9, 1.5), pal[0], 0.16)
    p.over(liquid * p.soft(cx + 2.4, bulb_cy + 3.4, 3.3, 1.5), '#041018', 0.28)
    # glowing heart inside the liquid
    p.add(liquid * p.soft(cx, bulb_cy + 2.1, bulb_r * 1.05, 1.5), glow_col, 0.22)
    # meniscus
    xs = np.arange(6.6, 17.41, 0.35)
    wp = [(float(x), float(wave(np.float32(x)))) for x in xs]
    men = stroke_mask(p, wp, 0.5) * liquid
    p.over(men, pal[0], 0.85)
    p.over(stroke_mask(p, wp, 0.2) * liquid, '#ffffff', 0.8)
    # glass reflections
    p.over(ell_mask(p, 9.82, 13.15, 0.92, 2.35, 0.14) * g, '#ffffff', 0.58)
    p.over(p.disc(9.5, 11.35, 0.4) * g, '#ffffff', 0.55)
    p.over(stroke_mask(p, [(10.42, neck_top + 0.9), (10.42, neck_bot - 0.5)], 0.4) * neck, '#ffffff', 0.55)
    p.over(ell_mask(p, 14.85, 18.4, 1.45, 0.55, -0.28) * bulb, '#d6f2ff', 0.38)
    # reflection arc on the glass above the liquid
    arc = catmull([(8.95, 14.1), (9.7, 12.3), (11.0, 11.25), (12.75, 10.95)], 6)
    p.over(stroke_mask(p, arc, 0.34) * bulb * (1.0 - liquid), '#ffffff', 0.42)
    # lip collar
    lip_y = neck_top + 1.2
    p.ink_rrect(cx, lip_y, neck_w + 0.55, 1.3, 0.55, ow=0.4)
    lip = p.rrect(cx, lip_y, neck_w + 0.55, 1.3, 0.55)
    p.over(lip, p.grad([(0.0, collar_pal[0]), (0.3, collar_pal[1]), (0.7, collar_pal[3]), (1.0, collar_pal[4])], (cx - neck_w * 0.5, lip_y - 0.6), (cx + neck_w * 0.5, lip_y + 0.6)))
    p.over(p.rrect(cx - 1.1, lip_y - 0.2, 1.6, 0.4, 0.2), '#ffffff', 0.62)
    # cork
    p.ink_rrect(cx, cork_cy, cork_w, cork_h, 0.85, ow=0.46)
    cork = p.rrect(cx, cork_cy, cork_w, cork_h, 0.85)
    p.over(cork, p.grad([(0.0, cork_pal[0]), (0.32, cork_pal[1]), (0.68, cork_pal[3]), (1.0, cork_pal[4])], (cx - cork_w * 0.5, cork_cy - cork_h * 0.5), (cx + cork_w * 0.5, cork_cy + cork_h * 0.5)))
    p.over(ell_mask(p, cx, cork_cy - cork_h * 0.24, cork_w * 0.42, cork_h * 0.2, 0.0) * cork, '#ffffff', 0.32)
    p.over(p.rrect(cx - cork_w * 0.28, cork_cy - cork_h * 0.18, 1.2, 0.5, 0.25), '#ffffff', 0.5)
    p.over(p.rrect(cx, cork_cy + cork_h * 0.42, cork_w * 0.8, 0.28, 0.14), '#000000', 0.3)
    # cork grain speckles
    for gx, gy in ((cx - 0.8, cork_cy + 0.5), (cx + 0.9, cork_cy - 0.2), (cx + 0.3, cork_cy + 0.9)):
        p.over(p.disc(gx, gy, 0.16), '#3a2110', 0.4)
    sparkle(p, 10.2, 14.9, 0.5, '#ffffff', 0.7, glow=False)
    return bulb, liquid, g


def snowflake(p, cx, cy, r, col='#ffffff', alpha=0.9, w=0.42, glow_col='#7ff3ff', glow_a=0.35):
    for i in range(6):
        a = i * math.pi / 3
        p.stroke([(cx, cy), (cx + r * math.cos(a), cy + r * math.sin(a))], w, glow_col, glow_a)
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 6
        bx = cx + r * 0.62 * math.cos(a)
        by = cy + r * 0.62 * math.sin(a)
        for s in (-1, 1):
            ba = a + s * math.pi / 3
            p.stroke([(bx, by), (bx + r * 0.42 * math.cos(ba), by + r * 0.42 * math.sin(ba))], w * 0.7, glow_col, glow_a)
    for i in range(6):
        a = i * math.pi / 3
        p.stroke([(cx, cy), (cx + r * math.cos(a), cy + r * math.sin(a))], w, col, alpha)
        bx = cx + r * 0.6 * math.cos(a)
        by = cy + r * 0.6 * math.sin(a)
        for s in (-1, 1):
            ba = a + s * math.pi / 3
            p.stroke([(bx, by), (bx + r * 0.4 * math.cos(ba), by + r * 0.4 * math.sin(ba))], w * 0.68, col, alpha)
    p.over(p.disc(cx, cy, r * 0.16), '#ffffff', 0.95)


def ic_scrap_metal(p):
    backdrop(p, 12, 12.4, 11.8)
    ground_shadow(p, 11.8, 20.6, 7.4, 1.5)
    A, B, C, D = (4.3, 11.0), (13.6, 6.2), (19.7, 9.1), (10.4, 13.9)
    A2, D2, C2 = (4.3, 15.8), (10.4, 18.9), (19.7, 14.1)
    top = [A, B, C, D]
    front = [D, C, C2, D2]
    left = [A, D, D2, A2]
    p.ink_poly(top, 0.64)
    p.ink_poly(front, 0.64)
    p.ink_poly(left, 0.64)
    mt = p.poly(top)
    mf = p.poly(front)
    ml = p.poly(left)
    p.over(mt, p.grad([(0.0, '#ffffff'), (0.3, '#dfe9f5'), (0.62, '#b3c2d6'), (0.86, '#8595ac'), (1.0, '#62718a')], (6.2, 6.6), (17.6, 13.4)))
    p.over(mf, p.grad([(0.0, '#a3b3c8'), (0.3, '#8193ab'), (0.62, '#5a6b84'), (0.86, '#3d4c61'), (1.0, '#273240')], (10.6, 12.8), (18.8, 19.2)))
    p.over(ml, p.grad([(0.0, '#6f8094'), (0.4, '#566779'), (0.75, '#3c4b5b'), (1.0, '#232f3c')], (4.4, 11.8), (10.0, 19.0)))
    p.over(mf * p.soft(15.6, 18.2, 3.4, 1.6), '#ffb478', 0.18)
    p.stroke([A, B], 0.44, '#ffffff', 0.75)
    p.stroke([B, C], 0.38, '#eef5fc', 0.62)
    p.stroke([A, D], 0.36, '#e4edf7', 0.45)
    p.hl(mt, 9.2, 8.9, 3.9, '#ffffff', 0.55, 1.7, ry=1.5)
    sx, sy = 12.4, 10.1
    p.over(p.ring(sx, sy, 1.5, 0.36), '#3d4b5c', 0.75)
    p.over(p.disc(sx, sy, 0.52), '#3d4b5c', 0.75)
    p.over(p.disc(sx - 0.14, sy - 0.14, 0.24), '#c7e0fa', 0.85)
    for a in (0.0, math.pi / 3, 2 * math.pi / 3, math.pi, 4 * math.pi / 3, 5 * math.pi / 3):
        p.over(p.capsule(sx + 1.3 * math.cos(a), sy + 1.3 * math.sin(a), sx + 2.4 * math.cos(a), sy + 2.4 * math.sin(a), 0.12, 0.14), '#3d4b5c', 0.6)
    p.over(p.poly([(16.2, 8.4), (18.1, 9.0), (17.2, 10.4)]) * mt, '#7e8fa3', 0.55)
    p.over(stroke_mask(p, [(16.4, 8.6), (17.1, 10.2)], 0.34) * mt, '#2c3643', 0.75)
    for rx, ry in ((11.2, 15.4), (13.8, 17.0)):
        p.ink_disc(rx, ry, 0.92, 0.44, INK, 0.85)
        p.over(p.disc(rx, ry, 0.92), p.rgrad(rx, ry, 1.5, [(0, '#f4f9fd'), (0.35, '#c3d1e2'), (0.72, '#8b9db5'), (1, '#4e5e76')], fx=rx - 0.3, fy=ry - 0.32))
        p.over(p.disc(rx - 0.26, ry - 0.28, 0.28), '#ffffff', 0.8)
    shard = [(18.3, 18.7), (21.0, 16.2), (22.0, 18.4), (19.6, 20.6)]
    p.ink_poly(shard, 0.5)
    ms = p.poly(shard)
    p.over(ms, p.grad([(0, '#c6d4e6'), (0.5, '#7b8ca3'), (1, '#3f4d60')], (19.6, 17.2), (21.2, 20.2)))
    p.stroke([(18.8, 18.6), (20.9, 16.5)], 0.3, '#ffffff', 0.5)
    sparkle(p, 15.9, 7.4, 0.95, '#ffffff', 0.75, glow=True)


def ic_wiring(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 20.6, 7.8, 1.5)
    p.glow(11.4, 13.6, 12.0, '#ffb36a', 0.28, 1.8)
    wire_tube(p, catmull([(13.4, 6.0), (16.2, 3.0), (19.8, 2.6), (22.0, 4.4)], 6), 0.85, COPPER, 0.6)
    wire_tube(p, catmull([(7.6, 19.0), (4.8, 21.0), (2.4, 20.2)], 6), 0.85, COPPER, 0.6)
    cx, cy = 11.3, 14.1
    rx, ry = 7.7, 6.0
    hx, hy = 3.05, 2.0
    p.ink_ellipse(cx, cy, rx, ry, 0.72)
    outer = p.ellipse(cx, cy, rx, ry)
    p.ink_ellipse(cx, cy - 0.2, hx, hy, 0.6)
    hole = p.ellipse(cx, cy - 0.2, hx, hy)
    tube = outer * (1.0 - hole)
    p.over(hole, p.grad([(0, '#7a3e18'), (0.42, '#51280e'), (1, '#2a1206')], (cx - 1.0, cy - 1.4), (cx + 1.2, cy + 2.0)))
    p.over(hole * p.soft(cx + 1.0, cy + 2.6, 3.6, 1.5), '#c97b3a', 0.35)
    p.over(tube, p.grad([(0.0, '#fff0d4'), (0.2, '#ffc58c'), (0.45, '#ea9350'), (0.72, '#b65d27'), (1.0, '#743c15')], (cx - 4.2, cy - 5.8), (cx + 4.2, cy + 5.8)))
    p.over(tube * p.soft_ellipse(cx - 1.6, cy - 4.7, 6.4, 2.6, 1.5), '#fff4de', 0.55)
    p.over(tube * p.soft_ellipse(cx + 2.4, cy + 5.0, 7.4, 2.8, 1.4), '#40190b', 0.4)
    for i in range(24):
        t = i * 2 * math.pi / 24 + 0.04
        ox = cx + (rx - 0.28) * math.cos(t)
        oy = cy + (ry - 0.28) * math.sin(t)
        ix = cx + (hx + 0.22) * math.cos(t)
        iy = cy - 0.2 + (hy + 0.22) * math.sin(t)
        lm = p.capsule(ix, iy, ox, oy, 0.16, 0.42) * tube
        p.over(lm, '#59280f', 0.58)
        hm = p.capsule(ix - 0.34, iy - 0.38, ox - 0.36, oy - 0.42, 0.12, 0.24) * tube
        p.over(hm, '#ffe1b4', 0.34)
    rimc = catmull([(cx - 2.6, cy - 1.0), (cx - 1.4, cy + 1.4), (cx + 0.4, cy + 1.8), (cx + 2.4, cy + 1.2)], 6)
    p.over(stroke_mask(p, rimc, 0.44) * (1 - hole) * outer, '#ffd59a', 0.55)
    sparkle(p, 7.6, 9.2, 1.0, '#ffffff', 0.8)
    sparkle(p, 15.4, 8.3, 0.8, '#ffffff', 0.7)
    p.over(p.disc(19.9, 4.0, 0.5), '#fff0d0', 0.6)


def ic_ore(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.3, 7.9, 1.5)
    p.glow(12, 13.6, 11.4, '#ff9a3c', 0.34, 1.8)
    rock = [(4.9, 12.9), (6.3, 7.5), (10.5, 4.5), (15.8, 5.3), (18.8, 8.5), (19.4, 13.1), (17.4, 17.3), (13.5, 19.3), (8.7, 18.3), (5.7, 16.1)]
    p.ink_poly(rock, 0.66)
    mr = p.poly(rock)
    p.over(mr, p.grad([(0.0, '#f7f2e2'), (0.3, '#dfd8bf'), (0.62, '#aea590'), (0.86, '#807765'), (1.0, '#5d5546')], (5.6, 6.0), (17.6, 18.6)))
    facets = [
        ([(6.3, 7.5), (10.5, 4.5), (11.4, 8.9), (7.4, 10.7)], '#fffdf0', 0.52),
        ([(10.5, 4.5), (15.8, 5.3), (14.3, 9.7), (11.4, 8.9)], '#f0ead6', 0.42),
        ([(16.4, 8.7), (18.8, 8.5), (19.4, 13.1), (16.3, 12.5), (15.2, 10.1)], '#7c7360', 0.36),
        ([(7.4, 10.7), (11.4, 8.9), (16.3, 12.5), (14.7, 16.5), (9.7, 17.7), (5.7, 16.1), (4.9, 12.9)], '#d3ccb5', 0.34),
        ([(13.7, 14.5), (18.7, 13.5), (17.4, 17.3), (13.5, 19.3), (11.5, 17.7)], '#5c5444', 0.38),
    ]
    for f, col, a in facets:
        p.over(p.poly(f) * mr, col, a)
    ridge = stroke_mask(p, [(6.3, 7.5), (11.4, 8.9), (16.3, 12.5), (19.4, 13.1)], 0.42)
    p.over(ridge * mr, '#3c352d', 0.6)
    ridge2 = stroke_mask(p, [(11.4, 8.9), (14.7, 16.5)], 0.38)
    p.over(ridge2 * mr, '#3c352d', 0.48)
    ridge3 = stroke_mask(p, [(4.9, 12.9), (7.4, 10.7)], 0.32)
    p.over(ridge3 * mr, '#3c352d', 0.4)
    p.hl(mr, 8.2, 8.0, 3.2, '#ffffff', 0.45, 1.6, ry=1.6)
    vein = stroke_mask(p, [(7.0, 12.8), (10.2, 13.9), (13.4, 13.2)], 0.55) * mr
    p.add(vein, '#ffb347', 0.6)
    p.over(vein, '#ffe07c', 0.85)
    vein2 = stroke_mask(p, [(14.8, 11.2), (16.9, 10.2)], 0.4) * mr
    p.add(vein2, '#ffb347', 0.6)
    p.over(vein2, '#ffe07c', 0.8)
    nug = [(8.1, 13.9, 1.62), (11.6, 10.6, 1.36), (15.1, 14.4, 1.66), (12.4, 16.8, 1.26), (17.1, 11.0, 0.98), (9.9, 17.0, 0.86)]
    for (nx, ny, r) in nug:
        p.over(p.disc(nx + 0.24, ny + 0.28, r + 0.3), '#1d160c', 0.42)
        gem(p, nx, ny, r, ORANGE, facets=5, ang=0.4 + nx * 0.2, ink_w=0.42, alpha_f=0.24)
    sparkle(p, 7.0, 13.0, 0.7, '#fff8d0', 0.75)


def ic_circuit(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.2, 1.5)
    cx, cy = 12.0, 12.0
    p.glow(cx, cy, 12.4, '#3fd2ff', 0.30, 1.8)
    p.ink_disc(cx, cy, 6.95, 0.52, INK, 0.95)
    glass = p.disc(cx, cy, 6.95)
    p.over(glass, p.rgrad(cx, cy, 8.6, [(0.0, '#2d688e'), (0.32, '#1d4a68'), (0.68, '#12314c'), (1.0, '#081a2c')], fx=cx - 2.2, fy=cy - 2.6))
    p.ink_ring(cx, cy, 8.5, 2.65, 0.46)
    ring = p.ring(cx, cy, 8.5, 2.65)
    p.over(ring, p.grad([(0.0, '#fff4bf'), (0.22, '#ffd260'), (0.48, '#e5a235'), (0.74, '#9c6517'), (1.0, '#5c3709')], (cx - 6.5, cy - 7.2), (cx + 6.5, cy + 7.2)))
    p.over(ring * p.soft(cx - 3.2, cy - 4.6, 6.4, 1.4), '#ffffff', 0.42)
    p.over(ring * p.soft(cx + 3.8, cy + 5.2, 6.2, 1.4), '#3a1f04', 0.35)
    for a in range(8):
        ang = a * math.pi / 4 + math.pi / 8
        gm = p.capsule(cx + 7.58 * math.cos(ang), cy + 7.58 * math.sin(ang), cx + 9.42 * math.cos(ang), cy + 9.42 * math.sin(ang), 0.1, 0.13) * ring
        p.over(gm, '#5a3408', 0.5)
    for a in range(4):
        ang = a * math.pi / 2 - math.pi / 2
        sx, sy = cx + 8.5 * math.cos(ang), cy + 8.5 * math.sin(ang)
        p.ink_disc(sx, sy, 0.9, 0.42, INK, 0.9)
        p.over(p.disc(sx, sy, 0.9), p.rgrad(sx, sy, 1.5, [(0, '#fff8c8'), (0.4, '#ffd565'), (0.8, '#c98a25'), (1, '#7c4c0e')], fx=sx - 0.32, fy=sy - 0.32))
        p.over(p.disc(sx - 0.25, sy - 0.26, 0.26), '#ffffff', 0.75)
    p.add(glass * p.soft(cx, cy + 0.4, 5.8, 1.5), '#37c2f5', 0.26)
    under = [
        [(8.9, 12.6), (8.9, 9.4), (9.7, 8.6)], [(15.1, 12.6), (15.1, 9.4), (14.3, 8.6)],
        [(9.9, 16.3), (8.8, 16.3), (8.3, 15.5)], [(14.1, 16.3), (15.2, 16.3), (15.7, 15.5)],
        [(9.2, 10.6), (9.6, 10.2)], [(14.8, 10.6), (14.4, 10.2)],
    ]
    for tr in under:
        p.over(stroke_mask(p, tr, 0.44) * glass, '#05162a', 0.62)
        p.over(stroke_mask(p, tr, 0.18) * glass, '#5bb6d8', 0.35)
    traces = [
        [(12.0, 10.5), (12.0, 8.2), (12.35, 7.5)], [(13.6, 12.0), (15.3, 12.0), (15.7, 10.2), (16.3, 9.4)],
        [(10.4, 12.0), (8.7, 12.0), (8.3, 14.0), (7.6, 14.8)], [(12.0, 13.6), (12.0, 15.5), (13.2, 16.1), (14.1, 16.7)],
    ]
    for tr in traces:
        sm = stroke_mask(p, tr, 0.75) * glass
        p.add(sm, '#33d9ff', 0.5)
        p.over(stroke_mask(p, tr, 0.44) * glass, '#6cecff', 0.95)
        p.over(stroke_mask(p, tr, 0.2) * glass, '#ffffff', 0.92)
    nodes = [(12.35, 7.1), (16.7, 8.6), (7.1, 15.2), (14.5, 17.1), (9.3, 9.6), (14.7, 9.6)]
    for (nx, ny) in nodes:
        p.add(p.disc(nx, ny, 1.4) * glass, '#3ce0ff', 0.45)
        p.over(p.disc(nx, ny, 0.6) * glass, '#b9f7ff', 0.95)
        p.over(p.disc(nx, ny, 0.3) * glass, '#ffffff', 0.95)
    # central chip
    p.ink_rrect(cx, cy + 0.2, 3.7, 3.7, 1.0, ow=0.48)
    chip = p.rrect(cx, cy + 0.2, 3.7, 3.7, 1.0)
    p.over(chip, p.grad([(0, '#2c8ca6'), (0.35, '#165d78'), (0.75, '#0b3850'), (1, '#062432')], (cx - 1.6, cy - 1.8), (cx + 1.8, cy + 2.2)))
    p.over(chip * p.soft(cx, cy + 0.2, 2.6, 1.5), '#5ff0ff', 0.35)
    p.over(p.rrect(cx - 1.2, cy - 0.55, 1.3, 0.5, 0.2), '#ffffff', 0.4)
    # pins on the chip edges
    for px in (cx - 1.25, cx, cx + 1.25):
        p.over(p.rrect(px, cy - 1.75, 0.5, 0.52, 0.18), '#ffd970', 0.95)
        p.over(p.rrect(px, cy + 2.15, 0.5, 0.52, 0.18), '#ffd970', 0.95)
    # glowing rune diamond on the chip
    dm = p.poly([(cx, cy - 0.55), (cx + 1.05, cy + 0.3), (cx, cy + 1.05), (cx - 1.05, cy + 0.2)]) * chip
    p.add(p.soft(cx, cy + 0.2, 2.0, 1.5) * chip, '#4ce8ff', 0.6)
    p.over(dm, '#8ff4ff', 0.95)
    p.over(p.poly([(cx, cy - 0.25), (cx + 0.62, cy + 0.32), (cx, cy + 0.8), (cx - 0.6, cy + 0.24)]) * chip, '#ffffff', 0.9)
    sparkle(p, 8.6, 6.9, 0.85, '#ffffff', 0.8)
    sparkle(p, 17.1, 15.6, 0.62, '#d6fbff', 0.65)


def ic_coolant(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.3, 7.4, 1.4)
    p.glow(12, 15.8, 10.6, '#57e4ff', 0.24, 1.7)
    pal = ('#e8ffff', '#b2f2ff', '#5ddbf5', '#2ba9c9', '#17677e')
    bulb, liquid, g = bottle(p, pal, '#63e9ff', level=15.2, cork_pal=('e9f8ff', 'c5e6f5', '9cc6dc', '6f96ad', '4c6b84'), collar_pal=SILVER, wave_amp=0.36, cork_w=4.1, cork_h=2.9)
    cx, cy = 11.9, 15.6
    snowflake(p, cx, cy, 2.65, '#ffffff', 0.95, w=0.34, glow_col='#8ff5ff', glow_a=0.5)
    # frost rime and wisps around the flask
    for (ix, iy, r) in ((6.4, 8.0, 1.25), (5.0, 6.6, 0.75), (17.9, 8.2, 1.2), (19.4, 7.2, 0.7), (6.2, 19.6, 0.9), (17.9, 19.8, 0.95)):
        shard = [(ix, iy - r * 1.15), (ix + r * 0.92, iy + r * 0.1), (ix + r * 0.36, iy + r * 1.3), (ix - r * 0.36, iy + r * 1.3), (ix - r * 0.92, iy + r * 0.1)]
        p.ink_poly(shard, 0.44)
        m = p.poly(shard)
        p.over(m, p.grad([(0, '#ffffff'), (0.4, '#b8efff'), (0.75, '#5ec4e8'), (1, '#2b87b2')], (ix - r * 0.5, iy - r), (ix + r * 0.4, iy + r * 1.2)))
        p.over(stroke_mask(p, [(ix - r * 0.4, iy - r * 0.3), (ix + r * 0.1, iy + r * 0.5)], 0.34) * m, '#ffffff', 0.6)
    sparkle(p, 7.6, 17.9, 0.85, '#d8faff', 0.75)
    sparkle(p, 16.4, 12.0, 0.6, '#ffffff', 0.7)


def ic_rare_core(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.4, 1.4)
    cx, cy = 12.0, 12.0
    p.glow(cx, cy, 12.6, '#ffb640', 0.4, 1.8)
    p.glow(cx, cy, 8.8, '#fff2a8', 0.35, 1.6)
    p.ink_disc(cx, cy, 5.9, 0.5, INK, 0.95)
    orb = p.disc(cx, cy, 5.9)
    p.over(orb, p.rgrad(cx, cy, 8.0, [(0.0, '#fffef4'), (0.14, '#fff7b4'), (0.34, '#ffdb66'), (0.56, '#ffa636'), (0.78, '#de6a1b'), (1.0, '#8f3a0d')], fx=cx, fy=cy))
    # hot white core
    p.over(orb * p.soft(cx, cy, 3.4, 1.4), '#ffffff', 0.85)
    p.add(orb * p.soft(cx, cy, 4.4, 1.4), '#ffe89a', 0.5)
    # inner ember swirl
    for i in range(3):
        a0 = i * 2.2
        pts = [(cx + (1.4 + 1.2 * i) * math.cos(a0 + j * 0.7), cy + (1.4 + 1.2 * i) * math.sin(a0 + j * 0.7)) for j in range(7)]
        p.over(stroke_mask(p, pts, 0.46) * orb, '#ffe9a8', 0.55 - i * 0.1)
    # armillary gold cage
    band_ring(p, cx, cy, 6.9, 2.05, 1.05, ang=0.52, pal=GOLD, ink_w=0.46)
    band_ring(p, cx, cy, 6.9, 2.05, 1.0, ang=-0.62, pal=GOLD, ink_w=0.44)
    band_ring(p, cx, cy, 2.1, 6.95, 0.9, ang=0.0, pal=GOLD, ink_w=0.44, hl_a=0.5)
    # orb glints
    p.hl(orb, 9.4, 8.9, 2.3, '#ffffff', 0.7, 1.5, ry=1.3)
    sparkle(p, 15.6, 15.4, 1.05, '#fffbe8', 0.85)
    sparkle(p, 8.0, 16.4, 0.6, '#ffffff', 0.6)
    p.over(p.disc(16.4, 8.2, 0.55), '#fff8d8', 0.7)


def ic_void_core(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.4, 1.4)
    cx, cy = 12.0, 12.0
    p.glow(cx, cy, 12.8, '#8a5cff', 0.44, 1.8)
    p.glow(cx, cy, 8.4, '#4fc8ff', 0.28, 1.6)
    # outer dark-silver cage ring
    p.ink_ring(cx, cy, 8.1, 1.4, 0.5)
    ring = p.ring(cx, cy, 8.1, 1.4)
    p.over(ring, p.grad([(0.0, '#e6eaf5'), (0.25, '#9aa6c4'), (0.5, '#5c6a92'), (0.75, '#333c60'), (1.0, '#181d33')], (cx - 6.5, cy - 6.8), (cx + 6.5, cy + 6.8)))
    p.over(ring * p.soft(cx - 3.0, cy - 4.4, 5.8, 1.4), '#ffffff', 0.35)
    p.over(ring * p.soft(cx + 3.6, cy + 4.9, 5.6, 1.4), '#0a0d1c', 0.45)
    # violet-vortex orb
    p.ink_disc(cx, cy, 5.9, 0.52, INK, 0.95)
    orb = p.disc(cx, cy, 5.9)
    p.over(orb, p.rgrad(cx, cy, 8.2, [(0.0, '#e8dcff'), (0.18, '#c6a8ff'), (0.42, '#8e62e8'), (0.66, '#5831a6'), (0.86, '#331a6b'), (1.0, '#15082f')], fx=cx, fy=cy))
    # bright turquoise singularity eye at the heart
    eye = p.soft(cx, cy, 4.3, 1.6) * orb
    p.add(eye, '#4fd8ff', 0.55)
    p.over(p.soft(cx, cy, 2.7, 1.5) * orb, '#b7f4ff', 0.85)
    p.over(p.soft(cx, cy, 1.35, 1.5) * orb, '#ffffff', 0.95)
    # swirling vortex arcs
    for i in range(4):
        a0 = i * 1.57 + 0.4
        rad = 2.1 + i * 0.85
        pts = [(cx + rad * math.cos(a0 + j * 0.36), cy + rad * math.sin(a0 + j * 0.36)) for j in range(10)]
        p.over(stroke_mask(p, pts, 0.72) * orb, '#170a3a', 0.42)
        p.over(stroke_mask(p, pts, 0.38) * orb, '#b08aff', 0.5)
    # crystal spikes around the orb
    for i in range(6):
        a = i * math.pi / 3 + 0.52
        bx = cx + 5.5 * math.cos(a)
        by = cy + 5.5 * math.sin(a)
        tx = cx + 8.0 * math.cos(a)
        ty = cy + 8.0 * math.sin(a)
        p.ink_poly([(bx - 0.6 * math.sin(a), by + 0.6 * math.cos(a)), (tx, ty), (bx + 0.6 * math.sin(a), by - 0.6 * math.cos(a))], 0.5)
        m = p.poly([(bx - 0.62 * math.sin(a), by + 0.62 * math.cos(a)), (tx, ty), (bx + 0.62 * math.sin(a), by - 0.62 * math.cos(a))])
        p.over(m, p.grad([(0.0, '#d5f6ff'), (0.4, '#5aa8e8'), (0.7, '#4b3fbf'), (1.0, '#2a1a66')], (bx - 0.7 * math.cos(a), by - 0.7 * math.sin(a)), (tx, ty)))
        p.over(stroke_mask(p, [(bx - 0.2 * math.sin(a), by + 0.2 * math.cos(a)), (tx, ty)], 0.3) * m, '#ffffff', 0.55)
    p.hl(orb, 9.6, 9.0, 2.0, '#ffffff', 0.6, 1.5, ry=1.2)
    sparkle(p, 16.0, 15.6, 1.0, '#c9f6ff', 0.8)
    sparkle(p, 7.6, 15.6, 0.65, '#e0d0ff', 0.65)


def ic_biogel(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.4, 1.4)
    cx, cy = 12.0, 13.2
    p.glow(cx, cy, 12.4, '#7ff2a8', 0.36, 1.8)
    # glass vial collar
    p.ink_rrect(cx, 8.2, 5.6, 2.2, 1.1, ow=0.46)
    cap = p.rrect(cx, 8.2, 5.6, 2.2, 1.1)
    p.over(cap, p.grad([(0, '#e6fff0'), (0.3, '#b2ecc8'), (0.7, '#6fbf93'), (1, '#3d8259')], (cx - 2.6, 7.2), (cx + 2.6, 9.2)))
    p.over(p.rrect(cx - 1.4, 7.9, 1.6, 0.4, 0.2), '#ffffff', 0.6)
    # gel blob in a rounded globe
    p.ink_disc(cx, cy, 6.5, 0.52, INK, 0.95)
    orb = p.disc(cx, cy, 6.5)
    p.over(orb, p.rgrad(cx, cy, 9.4, [(0.0, '#f4ffb8'), (0.2, '#b8f77a'), (0.42, '#6ed94f'), (0.66, '#3da336'), (0.86, '#226b28'), (1.0, '#0e3f19')], fx=cx - 1.8, fy=cy - 2.0))
    # gooey inner lobes (bioluminescent cells)
    for (bx, by, r, col) in ((9.5, 13.4, 2.4, '#d9ff8a'), (14.1, 14.4, 2.0, '#b0f26a'), (11.8, 15.9, 1.7, '#8fe34e'), (13.9, 11.4, 1.35, '#c8fb80'), (10.2, 16.9, 1.15, '#74cc44')):
        m = p.disc(bx, by, r) * orb
        p.over(m, p.rgrad(bx, by, r * 1.4, [(0, col), (0.5, col), (1, '#2c8a3a')], fx=bx - r * 0.25, fy=by - r * 0.3), 0.72)
        p.over(m * p.soft(bx - r * 0.3, by - r * 0.32, r * 0.5, 1.4), '#ffffff', 0.45)
    # bubbling cellular cores
    for (bx, by, r) in ((9.6, 13.6, 0.95), (14.2, 14.4, 0.72), (11.7, 16.0, 0.6), (13.8, 11.5, 0.5)):
        p.over(p.disc(bx, by, r) * orb, '#f2ffb0', 0.6)
        p.over(p.disc(bx - r * 0.25, by - r * 0.25, r * 0.42) * orb, '#ffffff', 0.85)
        p.over(p.ring(bx, by, r + 0.22, 0.2) * orb, '#e9ff9c', 0.4)
    # glossy glass speculars
    p.over(ell_mask(p, 8.85, 10.4, 1.1, 2.5, 0.5) * orb, '#ffffff', 0.72)
    p.over(p.disc(8.3, 8.8, 0.45) * orb, '#ffffff', 0.6)
    p.over(ell_mask(p, 14.9, 17.4, 1.7, 0.6, -0.5) * orb, '#e2ffc0', 0.4)
    # drip strands
    p.stroke([(11.2, 19.6), (11.4, 21.0)], 0.66, '#4cc84a', 0.85)
    p.stroke([(13.2, 19.7), (13.2, 21.6)], 0.52, '#3ea83e', 0.8)
    sparkle(p, 15.2, 9.8, 0.95, '#f4ffe0', 0.8)
    sparkle(p, 7.4, 15.8, 0.7, '#d8ffb0', 0.6)


def ic_logs(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 20.9, 8.2, 1.6)
    # back log (partly hidden)
    tube(p, 7.6, 16.2, 19.0, 16.2, 2.6, WOOD, 0.56)
    # top log
    m2 = tube(p, 5.2, 10.4, 19.4, 10.4, 2.55, WOOD, 0.56)
    # bark grain on the top log
    for i, (yy, a) in enumerate(((9.0, 0.5), (10.2, 0.62), (11.3, 0.45))):
        p.over(stroke_mask(p, [(6.4, yy), (11.0, yy + 0.12), (16.0, yy)], 0.34) * m2, '#6b421f', a * 0.8)
    p.over(stroke_mask(p, [(7.2, 8.8), (13.0, 8.6), (17.8, 8.8)], 0.34) * m2, '#ffe2b4', 0.6)
    # cut end of the top log
    p.ink_ellipse(19.4, 10.4, 1.45, 2.55, 0.5)
    ce = p.ellipse(19.4, 10.4, 1.45, 2.55)
    p.over(ce, p.grad([(0, '#fbe6b6'), (0.45, '#e8c284'), (0.8, '#c6965a'), (1, '#9c6c3b')], (18.6, 9.0), (20.4, 12.2)))
    for r in (1.05, 0.62, 0.28):
        p.over(p.ellipse(19.38 - (r - 0.6) * 0.12, 10.42, r * 0.72, r * 1.32) * ce, '#7f4f26', 0.72)
    p.over(p.ellipse(19.6, 10.0, 0.5, 0.85) * ce, '#fff3d0', 0.55)
    p.over(p.disc(19.5, 10.4, 0.22), '#8f5d30', 0.75)
    # bottom log
    m1 = tube(p, 3.8, 16.6, 18.4, 16.6, 2.7, WOOD, 0.56)
    for yy, a in ((15.3, 0.52), (16.6, 0.6), (17.8, 0.48)):
        p.over(stroke_mask(p, [(5.2, yy), (10.6, yy + 0.16), (16.8, yy)], 0.36) * m1, '#683f1c', a * 0.8)
    p.over(stroke_mask(p, [(4.8, 15.0), (10.4, 14.8), (16.0, 15.0)], 0.36) * m1, '#ffe3b6', 0.62)
    # cut end of the bottom log
    p.ink_ellipse(18.4, 16.6, 1.52, 2.7, 0.52)
    cb = p.ellipse(18.4, 16.6, 1.52, 2.7)
    p.over(cb, p.grad([(0, '#fbe8bb'), (0.45, '#e8c284'), (0.8, '#c4965c'), (1, '#99683a')], (17.6, 15.0), (19.6, 18.4)))
    for r in (1.12, 0.66, 0.3):
        p.over(p.ellipse(18.38 - (r - 0.6) * 0.12, 16.62, r * 0.74, r * 1.4) * cb, '#7f4f26', 0.72)
    p.over(p.ellipse(18.6, 16.1, 0.52, 0.9) * cb, '#fff3d0', 0.55)
    p.over(p.disc(18.5, 16.6, 0.24), '#8f5d30', 0.75)
    # knot + sprouting leaf on the top log
    p.ink_ellipse(9.0, 10.6, 1.1, 0.86, 0.42)
    kn = p.ellipse(9.0, 10.6, 1.1, 0.86)
    p.over(kn, p.rgrad(9.0, 10.6, 1.8, [(0, '#8a5829'), (0.45, '#5e3716'), (1, '#331c08')], fx=8.7, fy=10.3))
    p.over(p.ellipse(9.0, 10.6, 0.62, 0.48) * kn, '#3c220d', 0.6)
    p.over(p.ellipse(8.84, 10.46, 0.4, 0.3) * kn, '#c29058', 0.45)
    leaf(p, 5.6, 11.4, -2.62, 4.6, 1.85, GREEN, ink_w=0.42)
    leaf(p, 5.2, 10.6, -1.62, 3.4, 1.4, ('#d9f7a0', '#a9e05a', '#6dbd3a', '#45912c', '#2c641c'), ink_w=0.38)
    # twine wrapped around the stack
    tw = catmull([(6.3, 8.1), (6.2, 10.4), (6.3, 12.7)], 8)
    wire_tube(p, tw, 0.34, ('#fff3d2', '#ecd6ac', '#c9a878', '#8d6c44', '#5f4528'), 0.44, hl=0.4)
    sparkle(p, 17.6, 7.0, 0.7, '#fff6c8', 0.65)


def ic_herb(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.0, 1.4)
    p.glow(12, 12.4, 11.4, '#a2f07a', 0.30, 1.8)
    # stems rising from the base
    stem1 = catmull([(12.2, 20.8), (12.0, 17.6), (11.8, 14.8), (11.9, 12.2)], 6)
    stem2 = catmull([(12.1, 19.6), (10.8, 16.4), (9.0, 13.8), (7.2, 11.8)], 6)
    stem3 = catmull([(12.3, 19.4), (13.8, 16.6), (15.6, 14.2), (17.4, 12.4)], 6)
    wire_tube(p, stem1, 0.56, GREEN, 0.5, hl=0.4)
    wire_tube(p, stem2, 0.5, GREEN, 0.5, hl=0.4)
    wire_tube(p, stem3, 0.5, GREEN, 0.5, hl=0.4)
    # leaves
    leaf(p, 9.2, 10.4, -2.35, 5.6, 2.25, ('#e8ffbe', '#c2f07a', '#8ed15a', '#57a83c', '#397a28'), ink_w=0.44)
    leaf(p, 14.8, 10.6, -0.62, 5.5, 2.2, ('#e0fbb8', '#b6ec70', '#84cc52', '#52a038', '#357624'), ink_w=0.44)
    leaf(p, 12.4, 8.6, -1.35, 5.9, 2.5, ('#f2ffca', '#d0f78a', '#9bdd62', '#62b043', '#3f802c'), ink_w=0.46)
    leaf(p, 10.2, 14.0, -2.72, 4.6, 1.7, ('#d6f7a6', '#abdf62', '#78c244', '#4b9630', '#2f6a20'), ink_w=0.4)
    leaf(p, 14.2, 14.2, -0.42, 4.5, 1.65, ('#d6f7a6', '#abdf62', '#78c244', '#4b9630', '#2f6a20'), ink_w=0.4)
    leaf(p, 12.6, 15.6, -2.1, 3.9, 1.35, ('#c9f093', '#9ad65a', '#6ebf3f', '#448a2b', '#2b641c'), ink_w=0.38)
    leaf(p, 11.6, 17.0, -1.1, 4.4, 1.5, ('#c9f093', '#9ad65a', '#6ebf3f', '#448a2b', '#2b641c'), ink_w=0.38)
    # little blossoms
    for (bx, by, r) in ((7.5, 9.0, 1.05), (16.4, 9.4, 1.0), (12.1, 5.9, 1.1)):
        p.glow(bx, by, r * 2.6, '#ffd0e6', 0.36, 1.6)
        for i in range(5):
            a = i * 2 * math.pi / 5 + 0.3
            px, py = bx + r * 0.62 * math.cos(a), by + r * 0.62 * math.sin(a)
            p.ink_disc(px, py, r * 0.48, 0.34, INK, 0.85)
            p.over(p.disc(px, py, r * 0.48), p.rgrad(px, py, r * 0.72, [(0, '#fff8fc'), (0.4, '#ffd8ec'), (0.8, '#f4a8d0'), (1, '#c46a9c')], fx=px - 0.2, fy=py - 0.22))
            p.over(p.disc(px - 0.15, py - 0.17, 0.19), '#ffffff', 0.8)
        p.ink_disc(bx, by, r * 0.26, 0.3, INK, 0.8)
        p.over(p.disc(bx, by, r * 0.26), '#ffe07a', 1.0)
    # dew drops
    sparkle(p, 9.3, 8.0, 0.85, '#ffffff', 0.85)
    sparkle(p, 16.9, 7.2, 0.7, '#eaffd0', 0.7)
    p.over(p.disc(14.2, 6.7, 0.42), '#ffffff', 0.7)


def ic_fish(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12, 12.2, 12.2, '#4fd2ff', 0.24, 1.8)
    # tail fin (behind body)
    tail = [(16.0, 12.2), (21.8, 7.4), (21.4, 11.6), (22.4, 12.2), (21.4, 12.8), (21.8, 17.0)]
    p.ink_poly(tail, 0.56)
    mt = p.poly(tail)
    p.over(mt, p.grad([(0.0, '#fff3c0'), (0.3, '#ffd27a'), (0.62, '#f59a4c'), (0.86, '#cf6a2e'), (1.0, '#8e4118')], (16.2, 9.2), (21.6, 15.4)))
    for f in (((16.8, 12.4), (21.4, 8.4)), ((16.8, 12.2), (21.6, 12.2)), ((16.8, 12.0), (21.2, 15.6))):
        p.over(stroke_mask(p, [f[0], f[1]], 0.34) * mt, '#8c4a1c', 0.55)
    # dorsal fin
    dors = [(10.6, 7.0), (12.4, 4.2), (14.6, 5.0), (15.6, 7.6)]
    p.ink_poly(dors, 0.5)
    md = p.poly(dors)
    p.over(md, p.grad([(0.0, '#fff0b8'), (0.4, '#ffc86e'), (0.75, '#ef8c40'), (1.0, '#c15a24')], (10.8, 6.6), (15.2, 4.6)))
    # belly fin
    bell = [(10.8, 16.8), (12.6, 19.6), (14.8, 18.8), (15.6, 16.4)]
    p.ink_poly(bell, 0.5)
    mb = p.poly(bell)
    p.over(mb, p.grad([(0.0, '#ffdf9a'), (0.4, '#ffa856'), (0.75, '#d9722e'), (1.0, '#9c4a1a')], (10.8, 16.8), (15.4, 18.8)))
    # body
    body = [(2.4, 12.0), (4.6, 7.8), (8.6, 5.6), (12.8, 5.8), (16.4, 8.4), (17.4, 12.2), (16.4, 15.8), (12.8, 18.4), (8.6, 18.4), (4.8, 16.2)]
    p.ink_poly(body, 0.62)
    mb2 = p.poly(body)
    p.over(mb2, p.grad([(0.0, '#d9f9ff'), (0.3, '#8fd8f4'), (0.6, '#3d9fd4'), (0.84, '#23699e'), (1.0, '#153f66')], (5.4, 7.2), (16.8, 17.8)))
    # belly sheen
    p.over(mb2 * p.soft_ellipse(10.6, 15.6, 5.0, 2.4, 1.5), '#e4fbff', 0.6)
    p.over(mb2 * p.soft_ellipse(10.6, 8.2, 4.4, 2.2, 1.5), '#5fb6e0', 0.45)
    p.over(mb2 * p.soft_ellipse(14.4, 16.8, 3.6, 1.8, 1.5), '#0d2e4c', 0.38)
    # scales
    for row in range(3):
        for col in range(3 - (row % 2)):
            sx = 6.4 + col * 2.3 + row * 1.05
            sy = 9.4 + row * 2.35
            sm = stroke_mask(p, [(sx - 0.95, sy - 0.85), (sx + 0.95, sy), (sx - 0.95, sy + 0.85)], 0.36) * mb2
            p.over(sm, '#1b5680', 0.4)
            p.over(stroke_mask(p, [(sx - 1.0, sy - 1.05), (sx + 0.72, sy - 0.18)], 0.26) * mb2, '#e0f8ff', 0.5)
    # gill arc and stripes
    gill = stroke_mask(p, catmull([(6.8, 8.4), (5.6, 11.6), (7.0, 14.8)], 6), 0.5) * mb2
    p.over(gill, '#123a5e', 0.8)
    p.over(stroke_mask(p, catmull([(7.2, 8.6), (6.0, 11.6), (7.4, 14.6)], 6), 0.2) * mb2, '#9fe2ff', 0.6)
    stripe = stroke_mask(p, catmull([(9.2, 7.4), (8.2, 12.0), (9.6, 16.8)], 6), 0.62) * mb2
    p.over(stripe, '#ffb347', 0.85)
    p.over(stroke_mask(p, catmull([(9.2, 7.4), (8.2, 12.0), (9.6, 16.8)], 6), 0.26) * mb2, '#ffe8a4', 0.8)
    stripe2 = stroke_mask(p, catmull([(12.0, 7.0), (11.2, 12.0), (12.4, 17.0)], 6), 0.56) * mb2
    p.over(stripe2, '#f6a13c', 0.72)
    # eye
    ex, ey = 4.85, 10.5
    p.ink_disc(ex, ey, 1.42, 0.44, INK, 0.92)
    p.over(p.disc(ex, ey, 1.42), p.rgrad(ex, ey, 2.2, [(0, '#ffffff'), (0.5, '#d9e9f4'), (0.85, '#9fb6c8'), (1, '#5c7185')], fx=ex - 0.4, fy=ey - 0.4))
    p.ink_disc(ex + 0.16, ey + 0.1, 0.82, 0.28, '#0c1b26', 0.9)
    p.over(p.disc(ex + 0.16, ey + 0.1, 0.82), p.rgrad(ex + 0.2, ey + 0.1, 1.3, [(0, '#6ad9ff'), (0.5, '#1d86bd'), (0.85, '#0e4d75'), (1, '#062b46')], fx=ex - 0.12, fy=ey - 0.18))
    p.over(p.disc(ex - 0.24, ey - 0.4, 0.38), '#ffffff', 0.92)
    p.over(p.disc(ex + 0.44, ey + 0.4, 0.16), '#b9ecff', 0.75)
    # lip + bubbles
    p.ink_ellipse(3.0, 12.3, 0.5, 1.15, 0.4)
    lip = p.ellipse(3.0, 12.3, 0.5, 1.15)
    p.over(lip, p.grad([(0, '#ffd6b8'), (0.5, '#e88a58'), (1, '#a64e24')], (2.6, 11.4), (3.6, 13.4)))
    p.over(p.disc(4.6, 11.4, 0.55) * mb2, '#cdefff', 0.4)
    for (bx, by, r) in ((19.6, 19.0, 0.55), (21.2, 17.6, 0.36), (17.9, 20.4, 0.32)):
        p.ink_disc(bx, by, r, 0.3, INK, 0.7)
        p.over(p.disc(bx, by, r), p.rgrad(bx, by, r * 1.6, [(0, '#ffffff'), (0.5, '#c2effc'), (1, '#5bb9d8')], fx=bx - r * 0.3, fy=by - r * 0.3), 0.92)
    sparkle(p, 12.6, 8.9, 0.9, '#ffffff', 0.8)
    sparkle(p, 18.6, 11.9, 0.6, '#ffe6b8', 0.7)


def ic_ether(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.4, 1.4)
    p.glow(12, 13.8, 12.4, '#b6f0ff', 0.34, 1.8)
    pal = ('#ffffff', '#e6f6ff', '#b8d9f5', '#7ea8d6', '#4b6fa0')
    bulb, liquid, g = bottle(p, pal, '#d9f8ff', level=14.6, cork_pal=('eef4fb', 'cbd8ea', '9aabcf', '6477a6', '3d4f7a'), collar_pal=SILVER, wave_amp=0.5, cork_w=4.1, cork_h=2.9)
    cx, cy = 11.9, 15.9
    # crescent moon emblem + star
    p.over(p.disc(cx + 0.35, cy + 0.1, 1.85) * liquid, '#ffffff', 0.95)
    p.over(p.disc(cx - 0.3, cy - 0.25, 1.62) * liquid, '#6db2e8', 0.72)
    p.over(p.disc(cx - 0.44, cy - 0.4, 1.2) * liquid, '#b9e6ff', 0.5)
    star = []
    for i in range(8):
        a = i * math.pi / 4 + 0.3
        rr = 0.95 if i % 2 == 0 else 0.22
        star.append((cx + 2.9 + rr * math.cos(a), cy - 1.25 + rr * math.sin(a)))
    p.over(p.poly(star) * liquid, '#ffffff', 0.92)
    # ethereal mist wisps around the flask
    for (wx, wy, w, a) in ((6.2, 11.6, 2.6, 0.5), (5.4, 14.4, 2.0, 0.4), (17.8, 11.0, 2.6, 0.5), (18.4, 13.9, 1.9, 0.42), (7.0, 20.2, 2.2, 0.4), (17.0, 20.6, 2.0, 0.36)):
        sm = p.soft_ellipse(wx, wy, w, w * 0.48, 1.4)
        p.add(sm, '#c4f4ff', a * 0.5)
        p.over(sm, '#ffffff', a * 0.32)
    sparkle(p, 7.2, 8.6, 1.1, '#ffffff', 0.9)
    sparkle(p, 17.2, 17.8, 0.9, '#e4fbff', 0.8)
    sparkle(p, 16.6, 5.8, 0.7, '#ffffff', 0.75)
    for (sx, sy, r) in ((8.2, 18.6, 0.36), (15.8, 17.2, 0.42), (7.8, 15.6, 0.3), (16.6, 10.2, 0.3)):
        p.over(p.disc(sx, sy, r), '#ffffff', 0.82)


def ic_alloy_plate(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.6, 1.5)
    p.glow(12, 12.4, 11.8, '#c0a6ff', 0.3, 1.8)
    # tall beveled ingot with a raised arcane crest
    base = [(12.0, 4.6), (15.2, 8.4), (15.2, 16.4), (12.0, 19.6), (8.8, 16.4), (8.8, 8.4)]
    p.ink_poly(base, 0.6)
    m = p.poly(base)
    p.over(m, p.grad([(0.0, '#f5f8ff'), (0.25, '#b9c6e8'), (0.5, '#7d8ec2'), (0.72, '#5463a2'), (1.0, '#333e78')], (8.6, 7.6), (15.4, 18.6)))
    # left bevel facet
    left = p.poly([(12.0, 4.6), (8.8, 8.4), (8.8, 16.4), (12.0, 19.6)]) * m
    p.over(left, '#e9f0ff', 0.3)
    # top facet
    top = p.poly([(12.0, 4.6), (15.2, 8.4), (12.0, 11.4), (8.8, 8.4)]) * m
    p.over(top, '#fbfdff', 0.45)
    p.over(p.poly([(12.0, 11.4), (15.2, 8.4), (15.2, 16.4), (12.0, 19.6)]) * m, '#3a468a', 0.3)
    # edge sheen lines
    p.over(stroke_mask(p, [(9.2, 8.6), (9.2, 15.6)], 0.44) * m, '#ffffff', 0.6)
    p.over(stroke_mask(p, [(12.0, 5.0), (14.8, 8.4)], 0.4) * m, '#ffffff', 0.55)
    p.over(stroke_mask(p, [(12.0, 11.6), (12.0, 18.9)], 0.44) * m, '#8fa2e4', 0.5)
    p.over(stroke_mask(p, [(15.0, 8.8), (15.0, 16.0)], 0.36) * m, '#1e2758', 0.55)
    # raised crest: interlocking diamond + wing chevrons, in pale silver with violet glow
    crest = p.poly([(12.0, 9.4), (14.2, 12.2), (12.0, 15.0), (9.8, 12.2)]) * m
    p.add(p.soft(12.0, 12.2, 3.2, 1.5) * m, '#c0a6ff', 0.5)
    p.over(crest, p.grad([(0, '#ffffff'), (0.4, '#e6e2ff'), (0.75, '#a58ae0'), (1, '#6b4bb8')], (10.2, 10.2), (13.9, 14.2)))
    p.ink_poly([(12.0, 9.4), (14.2, 12.2), (12.0, 15.0), (9.8, 12.2)], 0.36, INK, 0.8)
    p.over(p.poly([(12.0, 10.6), (13.0, 12.2), (12.0, 13.8), (11.0, 12.2)]) * m, '#5f44ad', 0.6)
    for s in (-1, 1):
        wg = [(12.0 + s * 1.2, 10.6), (12.0 + s * 2.6, 11.6), (12.0 + s * 1.2, 12.4)]
        p.ink_poly(wg, 0.34, INK, 0.8)
        p.over(p.poly(wg) * m, '#e8e4ff', 0.88)
    # rivets on the shoulders
    for (rx, ry) in ((10.9, 16.4), (13.1, 16.4)):
        p.ink_disc(rx, ry, 0.62, 0.32, INK, 0.8)
        p.over(p.disc(rx, ry, 0.62), p.rgrad(rx, ry, 1.1, [(0, '#ffffff'), (0.5, '#b9c6e8'), (1, '#4e5c9c')], fx=rx - 0.25, fy=ry - 0.25))
        p.over(p.disc(rx - 0.17, ry - 0.18, 0.18), '#ffffff', 0.8)
    sparkle(p, 14.3, 7.4, 1.0, '#ffffff', 0.85)
    sparkle(p, 9.2, 17.6, 0.6, '#e4e0ff', 0.6)


def ic_soul_gem(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.2, 1.4)
    cx, cy = 12.0, 12.4
    p.glow(cx, cy, 12.8, '#ff5ac8', 0.38, 1.8)
    p.glow(cx, cy, 8.2, '#b06cff', 0.3, 1.6)
    # gold claw prongs cradling the gem
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        bx = cx + 5.2 * math.cos(a)
        by = cy + 5.2 * math.sin(a)
        tx = cx + 8.0 * math.cos(a)
        ty = cy + 8.0 * math.sin(a)
        pr = [(bx - 1.0 * math.sin(a), by + 1.0 * math.cos(a)), (tx - 0.3 * math.sin(a), ty + 0.3 * math.cos(a)), (tx + 0.35 * math.cos(a) * 0.0, ty), (tx + 0.3 * math.sin(a), ty - 0.3 * math.cos(a)), (bx + 1.0 * math.sin(a), by - 1.0 * math.cos(a))]
        p.ink_poly(pr, 0.44)
        mp = p.poly(pr)
        p.over(mp, p.grad([(0, '#fff3b4'), (0.3, '#ffd060'), (0.62, '#d99028'), (0.85, '#9a5d16'), (1, '#5e3408')], (bx - 1.0 * math.cos(a), by - 1.0 * math.sin(a)), (tx, ty)))
    # gem body
    gem(p, cx, cy, 5.9, VIOLET, facets=8, ang=0.42, ink_w=0.52, glint=False)
    # fiery magenta-violet core
    orb = p.disc(cx, cy, 5.9)
    p.over(orb, p.rgrad(cx, cy, 7.2, [(0.0, '#fff0ff'), (0.16, '#ffb0e8'), (0.36, '#f462cc'), (0.56, '#c0308e'), (0.8, '#7a1a56'), (1.0, '#3a0a28')], fx=cx, fy=cy), 0.9)
    # inner table
    tbl = [(cx + 2.7 * math.cos(0.42 + i * math.pi / 4), cy + 2.7 * math.sin(0.42 + i * math.pi / 4)) for i in range(8)]
    tm = p.poly(tbl) * orb
    p.over(tm, p.grad([(0, '#fff6ff'), (0.35, '#ffc2ee'), (0.7, '#ee6fcb'), (1, '#9c2e86')], (cx - 1.8, cy - 1.8), (cx + 1.8, cy + 2.0)), 0.9)
    p.ink_poly(tbl, 0.36, INK, 0.6)
    # soul flame sigil in the center
    flame = [(cx, cy - 2.1), (cx + 1.1, cy - 0.3), (cx + 1.5, cy + 0.9), (cx + 0.8, cy + 1.9), (cx, cy + 2.3), (cx - 0.8, cy + 1.9), (cx - 1.5, cy + 0.9), (cx - 1.1, cy - 0.3)]
    fm = p.poly(flame) * orb
    p.add(p.soft(cx, cy + 0.4, 2.8, 1.5) * orb, '#ff8ce6', 0.55)
    p.over(fm, p.grad([(0, '#ffffff'), (0.35, '#ffe0ff'), (0.75, '#ff8cd8'), (1, '#d02090')], (cx, cy - 2.2), (cx, cy + 2.4)), 0.95)
    p.over(p.poly([(cx, cy - 0.4), (cx + 0.62, cy + 0.7), (cx + 0.3, cy + 1.5), (cx, cy + 1.7), (cx - 0.3, cy + 1.5), (cx - 0.62, cy + 0.7)]) * orb, '#ffffff', 0.85)
    # facet glints
    p.hl(orb, 9.4, 9.2, 2.4, '#ffffff', 0.6, 1.5, ry=1.4)
    sparkle(p, 15.4, 16.0, 1.05, '#fff0ff', 0.85)
    sparkle(p, 7.6, 15.4, 0.65, '#ffc8f4', 0.65)
    # gold claws over the gem
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4 + 0.38
        bx = cx + 5.0 * math.cos(a)
        by = cy + 5.0 * math.sin(a)
        p.ink_poly([(bx - 0.72 * math.sin(a), by + 0.72 * math.cos(a)), (bx - 0.25 * math.cos(a), by - 0.25 * math.sin(a)), (bx + 0.72 * math.sin(a), by - 0.72 * math.cos(a))], 0.34, INK, 0.85)
        p.over(p.poly([(bx - 0.66 * math.sin(a), by + 0.66 * math.cos(a)), (bx - 0.2 * math.cos(a), by - 0.2 * math.sin(a)), (bx + 0.66 * math.sin(a), by - 0.66 * math.cos(a))]), p.grad([(0, '#fff2a8'), (0.5, '#e8a83a'), (1, '#8a5212')], (bx - 0.6, by - 0.6), (bx + 0.6, by + 0.6)))


def rune_slab(p, glow_col, glow_a=0.62):
    """Tilted stone rune tablet with a recessed dark panel; returns (R, panel, slab)."""
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.7, 6.4, 1.35)
    p.glow(12.0, 12.0, 12.8, glow_col, glow_a * 0.62, 1.8)
    ang = 0.11
    p.ink_rrect(12.0, 12.0, 10.9, 15.5, 1.6, ang, ow=0.56)
    slab = p.rrect(12.0, 12.0, 10.9, 15.5, 1.6, ang)
    p.over(slab, p.grad([(0.0, '#ece3cb'), (0.26, '#cfc4a8'), (0.55, '#a79b80'), (0.82, '#7f735a'), (1.0, '#5d5240')], (6.6, 5.2), (17.6, 19.4)))
    p.over(stroke_mask(p, [(7.2, 6.6), (9.0, 4.9), (12.4, 4.6), (15.4, 5.0), (16.9, 6.0)], 0.7) * slab, '#ffffff', 0.5)
    p.over(stroke_mask(p, [(5.2, 12.0), (5.2, 16.6), (6.0, 18.2)], 0.6) * slab, '#f7efda', 0.4)
    for (x, y, r) in ((7.4, 17.8, 0.5), (15.6, 7.4, 0.45), (16.8, 15.4, 0.42), (9.0, 6.4, 0.36)):
        p.over(p.disc(x, y, r) * slab, '#3b3124', 0.36)
        p.over(p.disc(x - 0.14, y - 0.14, r * 0.45) * slab, '#f2ead6', 0.4)
    p.over(stroke_mask(p, [(16.8, 13.6), (16.0, 14.6), (16.2, 15.6)], 0.34) * slab, '#3a3022', 0.7)
    p.over(stroke_mask(p, [(6.0, 16.0), (6.9, 16.9), (6.8, 18.0)], 0.32) * slab, '#3a3022', 0.65)
    moss = p.ellipse(15.6, 18.5, 2.0, 1.2) * slab
    p.over(moss, '#6f9f3a', 0.85)
    p.over(moss * p.soft_ellipse(15.0, 18.1, 1.4, 0.8, 1.4), '#a9d45a', 0.6)
    p.over(stroke_mask(p, [(13.6, 18.6), (14.6, 19.2), (15.6, 19.0)], 0.3) * moss, '#3a5a1c', 0.6)
    p.over(p.rrect(12.0, 12.1, 8.4, 11.1, 1.2, ang) * slab, '#2e2417', 0.9)
    panel = p.rrect(12.0, 12.1, 7.8, 10.5, 0.9, ang)
    p.over(panel, p.grad([(0.0, '#332519'), (0.45, '#483522'), (0.8, '#5f4930'), (1.0, '#4a3826')], (8.2, 6.8), (15.8, 17.2)))
    p.over(panel * p.soft_ellipse(10.2, 8.2, 4.6, 3.0, 1.4), '#120a04', 0.5)
    p.over(stroke_mask(p, [(8.4, 17.6), (12.0, 17.9), (15.6, 17.5)], 0.34) * panel, '#9b8459', 0.5)
    for (u, v) in ((-4.3, -5.6), (4.3, -5.6), (-4.3, 5.6), (4.3, 5.6)):
        sx, sy = rotpt(12.0, 12.0, ang, u, v)
        p.ink_disc(sx, sy, 0.6, 0.36, INK, 0.88)
        p.over(p.disc(sx, sy, 0.6), p.rgrad(sx, sy, 1.0, [(0, '#fff7da'), (0.4, '#d9c39c'), (0.8, '#8c7b58'), (1, '#4c412c')], fx=sx - 0.2, fy=sy - 0.2))
    p.add(panel * p.soft(12.0, 12.1, 5.6, 1.5), glow_col, 0.28)

    def R(u, v):
        return rotpt(12.0, 12.1, ang, u, v)
    return R, panel, slab


def rstroke(p, R, pts, w, col, core='#ffffff', glow=None, alpha=0.95, closed=False):
    wp = [R(u, v) for (u, v) in pts]
    if glow:
        mx = sum(pt[0] for pt in wp) / len(wp)
        my = sum(pt[1] for pt in wp) / len(wp)
        p.add(p.soft(mx, my, w * 4.8, 1.5), glow, 0.22)
        p.stroke(wp, w * 2.3, glow, 0.42, closed)
    p.stroke(wp, w * 1.4, col, 0.95, closed)
    p.stroke(wp, w * 0.62, core, alpha, closed)


def rfill(p, R, pts, stops, p0, p1, glow_col, glow_a=0.6, ink_col=None):
    wp = [R(u, v) for (u, v) in pts]
    cu = sum(u for u, v in pts) / len(pts)
    cv = sum(v for u, v in pts) / len(pts)
    gx, gy = R(cu, cv)
    p.add(p.soft(gx, gy, 5.6, 1.6), glow_col, glow_a * 0.62)
    m = p.poly(wp)
    p.over(m, p.grad(stops, R(*p0), R(*p1)))
    if ink_col:
        p.stroke(wp, 0.7, ink_col, 0.75, True)
    p.stroke(wp, 0.44, glow_col, 0.85, True)
    p.stroke(wp, 0.24, '#ffffff', 0.85, True)
    return m


def ic_rune_fire(p):
    glow = '#ff9428'
    R, panel, slab = rune_slab(p, glow, 0.78)
    flame = [(0.0, -4.3), (0.72, -2.6), (1.55, -0.9), (1.98, 0.5), (1.8, 1.8), (1.0, 2.85), (0.0, 3.35), (-1.0, 2.85), (-1.8, 1.8), (-1.95, 0.6), (-1.55, -0.5), (-0.82, -1.3), (-0.62, -2.2), (-0.28, -1.3), (0.0, -2.5)]
    p.add(panel * p.soft(R(0, 0.3)[0], R(0, 0.3)[1], 5.4, 1.6), glow, 0.45)
    fm = rfill(p, R, flame, [(0.0, '#ffe9a4'), (0.3, '#ffb444'), (0.6, '#ff7a22'), (0.85, '#e94e14'), (1.0, '#b2330b')], (0, -4.3), (0, 3.35), glow, 0.5)
    core = [(0.0, -1.55), (0.62, -0.4), (0.92, 0.7), (0.68, 1.75), (0.0, 2.4), (-0.68, 1.75), (-0.92, 0.7), (-0.55, -0.5), (-0.2, 0.2)]
    cm = p.poly([R(u, v) for (u, v) in core])
    p.over(cm, p.grad([(0, '#ffffff'), (0.4, '#fff3b0'), (0.75, '#ffd85a'), (1, '#ff9c2a')], R(0, -1.55), R(0, 2.4)), 0.96)
    p.stroke([R(u, v) for (u, v) in core], 0.28, '#fffbe0', 0.8, True)
    p.over(p.disc(*R(0, 1.3), 0.3), '#ffffff', 0.9)
    for (u, v, r) in ((2.6, -3.2, 0.34), (-2.7, -2.6, 0.28), (2.8, 2.6, 0.3), (-2.8, 2.8, 0.26), (2.4, -1.1, 0.2), (-2.4, 0.8, 0.22)):
        px, py = R(u, v)
        p.add(p.soft(px, py, r * 3.2, 1.5), glow, 0.55)
        p.over(p.disc(px, py, r), '#ffe9a8', 0.95)
        p.over(p.disc(px, py, r * 0.5), '#ffffff', 0.95)
    sparkle(p, R(2.9, -2.9)[0], R(2.9, -2.9)[1], 0.7, '#fff3c8', 0.8)
    sparkle(p, R(-2.9, 2.9)[0], R(-2.9, 2.9)[1], 0.6, '#ffe0a0', 0.7)


def ic_rune_frost(p):
    glow = '#6fe8ff'
    R, panel, slab = rune_slab(p, glow, 0.74)
    p.add(panel * p.soft(R(0, 0)[0], R(0, 0)[1], 5.6, 1.6), glow, 0.44)
    # outer hex ring
    hexpts = [(3.1 * math.cos(i * math.pi / 3 + 0.52), 3.1 * math.sin(i * math.pi / 3 + 0.52)) for i in range(6)]
    rstroke(p, R, hexpts, 0.4, '#63d9f4', '#ffffff', glow, 0.9, closed=True)
    # six-spoke snowflake
    for i in range(6):
        a = i * math.pi / 3
        rstroke(p, R, [(0.0, 0.0), (2.35 * math.cos(a), 2.35 * math.sin(a))], 0.6, '#8aefff', '#ffffff', glow, 0.96)
        bx, by = 1.42 * math.cos(a), 1.42 * math.sin(a)
        for s in (-1, 1):
            ba = a + s * math.pi / 3
            rstroke(p, R, [(bx, by), (bx + 0.86 * math.cos(ba), by + 0.86 * math.sin(ba))], 0.44, '#8aefff', '#ffffff', glow, 0.94)
        # icy diamond at each tip
        tx, ty = 2.62 * math.cos(a), 2.62 * math.sin(a)
        dm = p.poly([R(tx, ty - 0.5), R(tx + 0.42 * math.cos(a + math.pi / 2), ty + 0.42 * math.sin(a + math.pi / 2)), R(tx, ty + 0.5), R(tx - 0.42 * math.cos(a + math.pi / 2), ty - 0.42 * math.sin(a + math.pi / 2))])
        p.over(dm, p.grad([(0, '#ffffff'), (0.45, '#a8f2ff'), (0.85, '#3fa8d8'), (1, '#1c5a9c')], R(tx - 0.4, ty - 0.4), R(tx + 0.4, ty + 0.4)))
        p.over(dm, '#7ff2ff', 0.35)
    cxx, cyy = R(0.0, 0.0)
    p.add(p.soft(cxx, cyy, 1.9, 1.5), '#b6fbff', 0.6)
    p.over(p.disc(cxx, cyy, 0.72), '#e8fdff', 0.95)
    p.over(p.disc(cxx - 0.16, cyy - 0.18, 0.36), '#ffffff', 0.95)
    for (u, v, r) in ((2.75, -3.25, 0.26), (-2.75, -3.05, 0.24), (2.7, 3.25, 0.26), (-2.7, 3.3, 0.22)):
        px, py = R(u, v)
        p.add(p.soft(px, py, r * 3.0, 1.5), glow, 0.5)
        p.over(p.disc(px, py, r), '#d6fcff', 0.95)
    sparkle(p, R(2.6, -2.6)[0], R(2.6, -2.6)[1], 0.66, '#ffffff', 0.85)
    sparkle(p, R(-2.6, 2.7)[0], R(-2.6, 2.7)[1], 0.56, '#d6f8ff', 0.75)


def ic_rune_storm(p):
    glow = '#57c8ff'
    R, panel, slab = rune_slab(p, glow, 0.76)
    p.add(panel * p.soft(R(0, 0)[0], R(0, 0)[1], 5.6, 1.6), glow, 0.44)
    bolt = [(0.75, -4.05), (-1.55, -0.1), (-0.32, -0.1), (-1.05, 1.75), (0.12, 1.75), (-0.55, 4.05), (1.62, 0.45), (0.38, 0.45), (1.12, -1.35), (0.1, -1.35)]
    bm = rfill(p, R, bolt, [(0.0, '#ffffff'), (0.28, '#baf6ff'), (0.58, '#54c8f2'), (0.82, '#2a7fd8'), (1.0, '#1748a6')], (0.6, -4.0), (-0.4, 4.0), glow, 0.7, ink_col=None)
    # white hot core streak in the bolt
    p.over(stroke_mask(p, [R(0.35, -2.8), R(-0.45, -0.5)], 0.5) * bm, '#ffffff', 0.7)
    # side arc sparks
    for arc in ([(-2.75, -2.5), (-2.1, -1.6), (-2.65, -0.9)], [(2.7, 0.4), (2.15, 1.15), (2.65, 1.95)], [(-2.4, 2.2), (-2.0, 2.9), (-2.5, 3.4)]):
        rstroke(p, R, arc, 0.44, '#62dcff', '#ffffff', glow, 0.9)
    # tiny sparks
    for (u, v, r) in ((2.6, -3.3, 0.26), (-2.8, 0.4, 0.24), (2.3, 3.5, 0.26), (-1.6, 4.3, 0.22), (1.9, -2.3, 0.18)):
        px, py = R(u, v)
        p.add(p.soft(px, py, r * 3.2, 1.5), glow, 0.5)
        p.over(p.disc(px, py, r), '#d8f6ff', 0.95)
    sparkle(p, R(2.75, -2.75)[0], R(2.75, -2.75)[1], 0.72, '#ffffff', 0.85)
    sparkle(p, R(-2.7, 3.1)[0], R(-2.7, 3.1)[1], 0.6, '#bfeeff', 0.72)


def ic_rune_void(p):
    glow = '#a45cff'
    R, panel, slab = rune_slab(p, glow, 0.76)
    p.add(panel * p.soft(R(0, 0)[0], R(0, 0)[1], 5.6, 1.6), glow, 0.46)
    # broken outer ring
    arc1 = [(3.0 * math.cos(t), 3.0 * math.sin(t)) for t in np.linspace(-0.25, 2.35, 14)]
    arc2 = [(3.0 * math.cos(t), 3.0 * math.sin(t)) for t in np.linspace(2.75, 5.05, 14)]
    rstroke(p, R, arc1, 0.44, '#b48aff', '#ffffff', glow, 0.92)
    rstroke(p, R, arc2, 0.44, '#b48aff', '#ffffff', glow, 0.92)
    # inward spiral
    spiral = []
    for t in np.linspace(0.0, 4.35, 30):
        rr = 0.32 + 0.55 * t
        spiral.append((rr * math.cos(t + 1.3), rr * math.sin(t + 1.3)))
    rstroke(p, R, spiral, 0.5, '#c79aff', '#ffffff', glow, 0.95)
    # violet singularity eye
    cxx, cyy = R(0.0, 0.0)
    p.add(p.soft(cxx, cyy, 2.2, 1.6), '#c79aff', 0.6)
    p.over(p.disc(cxx, cyy, 0.85), '#6b2cc0', 0.95)
    p.over(p.disc(cxx - 0.1, cyy - 0.12, 0.5), '#d9b8ff', 0.95)
    p.over(p.disc(cxx - 0.18, cyy - 0.22, 0.24), '#ffffff', 0.95)
    # dark core dot with a bright rim
    p.over(p.ring(cxx, cyy, 0.42, 0.2), '#3a1a6e', 0.6)
    for (u, v, r) in ((2.35, -2.55, 0.2), (-2.3, -2.75, 0.17), (2.65, 1.65, 0.18), (-1.45, 3.55, 0.16)):
        px, py = R(u, v)
        p.add(p.soft(px, py, r * 3.2, 1.5), glow, 0.55)
        p.over(p.disc(px, py, r), '#e2ccff', 0.95)
    sparkle(p, R(-2.75, -2.75)[0], R(-2.75, -2.75)[1], 0.72, '#ffffff', 0.85)
    sparkle(p, R(2.6, 2.85)[0], R(2.6, 2.85)[1], 0.6, '#d6b8ff', 0.72)


def ic_bandage(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.6, 6.8, 1.4)
    p.glow(12, 12.6, 11.6, '#ffe9c0', 0.2, 1.7)
    strip = [(5.2, 18.4), (4.2, 20.3), (2.8, 21.5), (1.4, 21.3), (1.7, 20.1), (3.1, 19.7), (4.2, 17.8)]
    p.ink_poly(strip, 0.52)
    ms = p.poly(strip)
    p.over(ms, p.grad([(0, '#fff7dc'), (0.35, '#eedfb2'), (0.7, '#cfb582'), (1, '#a48857')], (2.0, 18.4), (4.4, 21.6)))
    p.over(stroke_mask(p, [(3.9, 19.3), (2.3, 20.3)], 0.32) * ms, '#b39460', 0.62)
    p.over(stroke_mask(p, [(4.6, 18.2), (3.6, 19.9)], 0.3) * ms, '#fff8e4', 0.6)
    # rolled bandage cylinder
    x0, y0, x1, y1 = 5.6, 17.9, 15.7, 8.9
    roll = tube(p, x0, y0, x1, y1, 3.3, CLOTH, 0.58)
    # cloth weave folds
    ang = 0.844
    dx, dy = x1 - x0, y1 - y0
    for t, a in ((0.16, 0.5), (0.42, 0.62), (0.68, 0.5)):
        px, py = x0 + t * dx, y0 + t * dy
        wm = ering(p, px, py, 3.36, 0.5, 0.46, ang)
        p.over(wm * roll, '#b39460', a)
        hm = ering(p, px + 0.26, py - 0.28, 3.2, 0.34, 0.34, ang)
        p.over(hm * roll, '#fffbe8', 0.5)
    # longitudinal cloth seam lines
    nx, ny = -dy / math.hypot(dx, dy), dx / math.hypot(dx, dy)
    seam = stroke_mask(p, [(x0 + nx * 1.4 - 2.5, y0 + ny * 1.4 + 2.2), (x1 + nx * 1.4 + 2.2, y1 + ny * 1.4 - 1.6)], 0.38) * roll
    p.over(seam, '#c4a772', 0.45)
    seam2 = stroke_mask(p, [(x0 - nx * 1.6 - 2.4, y0 - ny * 1.6 + 2.0), (x1 - nx * 1.6 + 2.4, y1 - ny * 1.6 - 1.8)], 0.4) * roll
    p.over(seam2, '#8a6e42', 0.42)
    # cut end cap
    ex, ey = 15.95, 8.68
    p.over(ell_mask(p, ex, ey, 3.5, 1.82, ang), INK, 0.93)
    cap = ell_mask(p, ex, ey, 3.3, 1.62, ang)
    p.over(cap, p.grad([(0, '#fff9e4'), (0.35, '#f1e3b9'), (0.7, '#ceb584'), (1, '#9f8454')], (ex - 2.0, ey - 2.2), (ex + 2.2, ey + 2.4)))
    for k, rr in enumerate((2.72, 2.0, 1.3, 0.68)):
        p.over(ering(p, ex - k * 0.09, ey - k * 0.1, rr, rr * 0.52, 0.3, ang), '#8a6e42', 0.62)
    p.over(p.disc(ex - 0.05, ey - 0.06, 0.34), '#6f5632', 0.7)
    p.over(ell_mask(p, ex - 1.0, ey - 1.35, 1.0, 0.42, ang) * cap, '#ffffff', 0.6)
    # crimson healer's seal on the roll
    sx, sy = 10.1, 13.0
    p.ink_disc(sx, sy, 2.0, 0.5, INK, 0.92)
    seal = p.disc(sx, sy, 2.0)
    p.over(seal, p.grad([(0, '#fffbe9'), (0.5, '#f2dfb8'), (1, '#c9ab74')], (sx - 1.4, sy - 1.5), (sx + 1.5, sy + 1.6)))
    p.over(p.ring(sx, sy, 1.68, 0.24) * seal, '#c0402c', 0.85)
    p.over(p.ring(sx, sy, 1.68, 0.12) * seal, '#ff8a70', 0.55)
    # red cross
    cw = 1.32
    p.stroke([(sx, sy - cw), (sx, sy + cw)], cw, '#9c2416', 0.9)
    p.stroke([(sx - cw, sy), (sx + cw, sy)], cw, '#9c2416', 0.9)
    p.stroke([(sx, sy - cw), (sx, sy + cw)], cw * 0.74, '#e8362c', 1.0)
    p.stroke([(sx - cw, sy), (sx + cw, sy)], cw * 0.74, '#e8362c', 1.0)
    p.stroke([(sx - 0.12, sy - cw + 0.12), (sx - 0.12, sy - 0.1)], cw * 0.2, '#ff9488', 0.85)
    p.stroke([(sx - cw + 0.12, sy - 0.16), (sx - 0.2, sy - 0.16)], cw * 0.2, '#ff9488', 0.85)
    p.over(p.disc(sx, sy, 0.22), '#ffb9ac', 0.7)
    sparkle(p, 18.0, 6.0, 0.72, '#ffffff', 0.78)
    sparkle(p, 4.6, 7.8, 0.6, '#fff5d4', 0.65)
    p.over(p.disc(7.3, 5.6, 0.42), '#ffffff', 0.55)


def ic_medkit(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.4, 1.4)
    pal = ('#ffd9cc', '#ff9a86', '#f45a4a', '#c13030', '#7f1824')
    bulb, liquid, g = bottle(p, pal, '#ff6a5a', level=15.3, cork_pal=WOOD, collar_pal=GOLD, wave_amp=0.44)
    sx, sy = 11.95, 15.65
    # glowing red ruby rim ring
    p.over(p.ring(sx, sy, 2.75, 0.34) * liquid, '#ffe0d6', 0.5)
    p.add(p.soft(sx, sy, 3.6, 1.6) * liquid, '#ffd0c4', 0.4)
    cw = 1.28
    for (pts, w) in (([(sx, sy - cw), (sx, sy + cw)], cw), ([(sx - cw, sy), (sx + cw, sy)], cw)):
        p.stroke([(pts[0][0] + 0.14, pts[0][1] + 0.2), (pts[1][0] + 0.14, pts[1][1] + 0.2)], w, '#4a0c14', 0.5)
    for pts in ([(sx, sy - cw), (sx, sy + cw)], [(sx - cw, sy), (sx + cw, sy)]):
        p.stroke(pts, cw * 0.86, '#ffd9cc', 0.92)
    for pts in ([(sx - 0.14, sy - cw + 0.1), (sx - 0.14, sy - 0.2)], [(sx - cw + 0.1, sy - 0.2), (sx - 0.3, sy - 0.2)]):
        p.stroke(pts, cw * 0.34, '#ffffff', 0.9)
    p.over(p.disc(sx - 0.2, sy - 0.26, 0.2), '#ffffff', 0.7)
    sparkle(p, 7.4, 17.6, 0.8, '#fff2e0', 0.8)
    sparkle(p, 16.6, 9.6, 0.66, '#ffffff', 0.72)
    p.glow(12.0, 17.4, 5.2, '#ff8a6a', 0.22, 1.6)


def ic_stim(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.6, 1.4)
    pal = ('#fffbe0', '#ffef9c', '#ffc648', '#e58a20', '#9e4e10')
    bulb, liquid, g = bottle(p, pal, '#ffd85a', level=15.3, bulb_r=4.35, bulb_cy=15.7, neck_w=3.8, neck_top=7.3, neck_bot=12.0,
                             cork_pal=COPPER, collar_pal=GOLD, wave_amp=0.4, cork_w=3.7, cork_h=2.6, cork_cy=5.85)
    # speed wings: amber streaks behind the vial
    for (pts, w, a) in (([(1.0, 10.2), (4.6, 10.2)], 0.6, 0.7), ([(0.7, 13.4), (4.2, 13.4)], 0.5, 0.6), ([(1.2, 16.6), (4.4, 16.6)], 0.45, 0.5),
                        ([(19.4, 9.0), (23.0, 9.0)], 0.55, 0.7), ([(19.7, 12.3), (23.2, 12.3)], 0.5, 0.6), ([(19.3, 15.5), (22.6, 15.5)], 0.46, 0.5)):
        sm = stroke_mask(p, pts, w)
        p.add(sm, '#ffe89a', 0.4)
        p.over(sm, '#fff6c8', a)
    sx, sy = 12.0, 16.1
    bolt = [(0.62, -2.5), (-0.85, -0.2), (-0.16, -0.2), (-0.62, 1.15), (0.08, 1.15), (-0.32, 2.55), (1.03, 0.32), (0.28, 0.32), (0.72, -0.9), (0.1, -0.9)]
    bpts = [(sx + u, sy + v) for (u, v) in bolt]
    p.stroke(bpts, 1.1, '#5a2a08', 0.45, True)
    p.stroke(bpts, 0.78, '#fff3a8', 0.95, True)
    p.stroke(bpts, 0.46, '#ffffff', 0.95, True)
    p.add(p.soft(sx, sy, 3.2, 1.5) * liquid, '#fff2b0', 0.5)
    sparkle(p, 6.4, 7.2, 0.86, '#ffffff', 0.85)
    sparkle(p, 17.8, 18.6, 0.8, '#fff3c8', 0.78)
    sparkle(p, 7.2, 20.0, 0.6, '#ffe8a0', 0.66)


def ic_mana_potion(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.4, 1.4)
    pal = ('#e6f8ff', '#a8ddff', '#58a8f2', '#3367d2', '#1f3f92')
    bulb, liquid, g = bottle(p, pal, '#5aa6ff', level=15.4, cork_pal=WOOD, collar_pal=SILVER, wave_amp=0.42)
    sx, sy = 11.95, 15.75
    # glowing mana vortex spiral
    swirl = []
    for t in np.linspace(0.0, 4.5, 30):
        rr = 0.3 + 0.52 * t
        swirl.append((sx + rr * math.cos(t + 1.55), sy + rr * math.sin(t + 1.55)))
    p.add(p.soft(sx, sy, 3.6, 1.5) * liquid, '#8fd8ff', 0.5)
    p.stroke(swirl, 1.5, '#c8f4ff', 0.9)
    p.stroke(swirl, 0.8, '#ffffff', 0.95)
    # mana droplet eye at the swirl's centre
    p.over(p.disc(sx, sy, 0.95) * liquid, '#c8f4ff', 0.85)
    p.over(p.disc(sx, sy, 0.62) * liquid, '#ffffff', 0.95)
    p.over(p.disc(sx - 0.16, sy - 0.16, 0.28) * liquid, '#ffffff', 0.9)
    sparkle(p, 7.4, 17.4, 0.82, '#ffffff', 0.82)
    sparkle(p, 16.6, 9.8, 0.68, '#e0f8ff', 0.72)
    sparkle(p, 16.0, 19.0, 0.6, '#c8f0ff', 0.6)


def ic_greater_mana(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.6, 1.5)
    p.glow(12.0, 13.6, 12.2, '#b08cff', 0.32, 1.8)
    pal = ('#f2e8ff', '#d0b4ff', '#9a7cf4', '#6746cf', '#3c239c')
    bulb, liquid, g = bottle(p, pal, '#a586ff', level=15.4, cork_pal=WOOD, collar_pal=GOLD, wave_amp=0.46)
    # ornate golden filigree band on the neck and shoulders
    lip = p.rrect(12.0, 9.6, 4.95, 1.6, 0.7)
    p.ink_rrect(12.0, 9.6, 4.95, 1.6, 0.7, ow=0.5)
    lipm = p.rrect(12.0, 9.6, 4.95, 1.6, 0.7)
    p.over(lipm, p.grad([(0, '#fff8c4'), (0.3, '#ffd970'), (0.65, '#d9932a'), (0.9, '#9a5e14'), (1, '#6b3d0a')], (9.6, 8.8), (14.4, 10.4)))
    p.over(p.rrect(10.9, 9.35, 1.5, 0.45, 0.22), '#ffffff', 0.6)
    for gx in (9.85, 14.15):
        p.ink_disc(gx, 9.6, 0.48, 0.3, INK, 0.85)
        p.over(p.disc(gx, 9.6, 0.48), p.rgrad(gx, 9.6, 0.9, [(0, '#fff6cc'), (0.5, '#ffcf60'), (1, '#8a5412')], fx=gx - 0.16, fy=9.4))
    # glowing violet star emblem on the bulb
    sx, sy = 12.0, 15.85
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 2.25 if i % 2 == 0 else 0.62
        star.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
    p.add(p.soft(sx, sy, 3.6, 1.5) * liquid, '#e6d2ff', 0.5)
    sm = p.poly(star) * liquid
    p.over(sm, p.grad([(0, '#ffffff'), (0.35, '#efe2ff'), (0.7, '#c09cff'), (1, '#8a5ae0')], (sx - 1.8, sy - 1.8), (sx + 1.8, sy + 1.9)))
    p.stroke(star, 0.6, '#d6bcff', 0.75, True)
    p.over(p.disc(sx - 0.1, sy - 0.1, 0.62), '#ffffff', 0.85)
    # gold laurel flourishes at the bulb's sides
    for s in (-1, 1):
        bx = 12.0 + s * 4.2
        for k in range(3):
            px = bx + s * 0.15 * k
            py = 13.2 + k * 1.55
            p.ink_disc(px, py, 0.62, 0.34, INK, 0.85)
            p.over(p.disc(px, py, 0.62), p.rgrad(px, py, 1.05, [(0, '#fff8c4'), (0.4, '#ffd56a'), (0.85, '#b8781c'), (1, '#6b3d0a')], fx=px - s * 0.18, fy=py - 0.2))
            p.over(p.disc(px - s * 0.1, py - 0.16, 0.18), '#ffffff', 0.7)
    sparkle(p, 7.6, 17.9, 0.86, '#ffffff', 0.85)
    sparkle(p, 16.4, 10.0, 0.7, '#f0e4ff', 0.75)
    sparkle(p, 16.2, 18.6, 0.6, '#e0ccff', 0.62)


def rrect_ring(p, cx, cy, w, h, r, t, ang=0.0):
    outer = p.rrect(cx, cy, w, h, r, ang)
    inner = p.rrect(cx, cy, w - 2 * t, h - 2 * t, max(r - t, 0.25), ang)
    return np.clip(outer - inner, 0.0, 1.0)


def gold_bar(p, x0, y0, x1, y1, r, pal=GOLD, ink_w=0.52):
    """Rounded gold rod/guard segment."""
    wire_tube(p, [(x0, y0), (x1, y1)], r, pal, ink_w, hl=0.6)


def ic_wand(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 20.6, 6.8, 1.4)
    ang = -0.72
    bx, by = 4.4, 20.2
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    tipx, tipy = T(11.0, 0.0)
    p.glow(tipx, tipy, 10.4, '#6fd2ff', 0.36, 1.8)
    # shaft: tapered wood with leather grip
    wire_tube(p, [T(0.0, 0), T(10.9, 0)], 0.92, WOOD, 0.58, hl=0.6)
    g0, g1 = T(0.3, 0), T(3.6, 0)
    wire_tube(p, [g0, g1], 1.1, LEATHER, 0.56, hl=0.55)
    perp = rotpt(0, 0, ang, 0, 1)
    for u in (1.2, 2.1, 3.0):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.85, ay - perp[1] * 0.85), (ax + perp[0] * 0.85, ay + perp[1] * 0.85)], 0.28), '#59391d', 0.62)
        p.over(stroke_mask(p, [(ax - 0.24, ay - 0.26), (ax + 0.2, ay + 0.16)], 0.2), '#f4d6a4', 0.5)
    # brass ferrule
    fx, fy = T(10.2, 0)
    p.ink_disc(fx, fy, 1.1, 0.46, INK, 0.92)
    p.over(p.disc(fx, fy, 1.1), p.rgrad(fx, fy, 1.8, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=fx - 0.36, fy=fy - 0.42))
    p.over(p.disc(fx - 0.3, fy - 0.34, 0.32), '#ffffff', 0.72)
    # crystal head: faceted star-crystal
    hx, hy = T(12.1, 0)
    p.ink_disc(hx, hy, 2.55, 0.56, INK, 0.94)
    orb = p.disc(hx, hy, 2.55)
    p.over(orb, p.rgrad(hx, hy, 4.0, [(0.0, '#ffffff'), (0.2, '#d4f7ff'), (0.44, '#7ce0ff'), (0.7, '#3ba8e8'), (0.9, '#2568b8'), (1.0, '#123f7a')], fx=hx - 0.7, fy=hy - 0.7))
    # crystal facets: triangular wedges
    for i in range(5):
        a0 = i * 2 * math.pi / 5 + 0.5
        a1 = a0 + 2 * math.pi / 5
        wedge = p.poly([(hx, hy), (hx + 4.2 * math.cos(a0), hy + 4.2 * math.sin(a0)), (hx + 4.2 * math.cos(a1), hy + 4.2 * math.sin(a1))]) * orb
        if i % 2 == 0:
            p.over(wedge, '#ffffff', 0.24)
        else:
            p.over(wedge, '#103a6e', 0.2)
    # inner star + hot core
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 1.5 if i % 2 == 0 else 0.44
        star.append((hx + rr * math.cos(a), hy + rr * math.sin(a)))
    sm = p.poly(star) * orb
    p.over(sm, p.grad([(0, '#ffffff'), (0.5, '#e8fbff'), (1, '#9fe8ff')], (hx - 1.2, hy - 1.3), (hx + 1.2, hy + 1.3)), 0.92)
    p.add(p.soft(hx, hy, 2.0, 1.5) * orb, '#bff5ff', 0.5)
    p.over(p.disc(hx - 0.5, hy - 0.6, 0.42), '#ffffff', 0.85)
    # gold claws hugging the crystal base
    for s in (-1, 1):
        cx1, cy1 = T(10.3, s * 1.2)
        cx2, cy2 = T(11.2, s * 1.05)
        wire_tube(p, [(cx1, cy1), (cx2, cy2)], 0.42, GOLD, 0.46, hl=0.6)
    sparkle(p, T(13.2, -1.7)[0], T(13.2, -1.7)[1], 1.05, '#ffffff', 0.9)
    sparkle(p, T(9.4, -2.5)[0], T(9.4, -2.5)[1], 0.7, '#c8f6ff', 0.7)
    sparkle(p, T(13.4, 2.2)[0], T(13.4, 2.2)[1], 0.6, '#a8ecff', 0.62)


def ic_orb(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.2, 1.4)
    cx, cy = 12.0, 11.3
    p.glow(cx, cy, 12.6, '#4fc8ff', 0.42, 1.8)
    # carved gold cradle cup hugging the orb's underside
    cup_out = [(cx + 6.9 * math.cos(a), 12.6 + 6.9 * math.sin(a)) for a in np.linspace(0.14 * math.pi, 0.86 * math.pi, 24)]
    cup_in = [(cx + 5.1 * math.cos(a), 12.6 + 5.1 * math.sin(a)) for a in np.linspace(0.86 * math.pi, 0.14 * math.pi, 24)]
    cup = cup_out + cup_in
    p.stroke(cup, 1.0, INK, 0.94, True)
    mc = p.poly(cup)
    p.over(mc, p.grad([(0.0, '#fff9cc'), (0.25, '#ffd86a'), (0.5, '#e9a336'), (0.78, '#a2681b'), (1.0, '#5c3608')], (5.4, 14.0), (18.8, 19.8)))
    p.over(stroke_mask(p, [(cx + 6.2 * math.cos(a), 12.6 + 6.2 * math.sin(a)) for a in np.linspace(0.2 * math.pi, 0.66 * math.pi, 10)], 0.62) * mc, '#ffffff', 0.55)
    p.over(stroke_mask(p, [(cx + 5.85 * math.cos(a), 12.6 + 5.85 * math.sin(a)) for a in np.linspace(0.72 * math.pi, 0.95 * math.pi, 8)], 0.5) * mc, '#4a2a06', 0.5)
    for s in (-1, 1):
        ex, ey = cx + s * 6.55, 15.15
        p.ink_disc(ex, ey, 1.24, 0.48, INK, 0.94)
        p.over(p.disc(ex, ey, 1.24), p.rgrad(ex, ey, 2.0, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=ex - 0.4, fy=ey - 0.44))
        p.over(p.disc(ex - 0.38, ey - 0.42, 0.36), '#ffffff', 0.72)
    # floating orb
    r = 5.7
    p.ink_disc(cx, cy, r, 0.56, INK, 0.95)
    orb = p.disc(cx, cy, r)
    p.over(orb, p.rgrad(cx, cy, r * 1.75, [(0.0, '#f2fdff'), (0.2, '#b6f0ff'), (0.42, '#5cc6f2'), (0.64, '#2e8fd8'), (0.84, '#1f56a6'), (1.0, '#102a5c')], fx=cx - r * 0.36, fy=cy - r * 0.42))
    # glowing heart
    p.add(orb * p.soft(cx - 0.4, cy + 0.6, r * 0.9, 1.5), '#6fd8ff', 0.36)
    p.over(orb * p.soft(cx - 0.5, cy + 0.8, 2.2, 1.5), '#e8fbff', 0.75)
    # inner vortex swirls
    for i in range(3):
        pts = []
        for t in np.linspace(0.0, 2.6, 12):
            rr = 0.4 + 1.5 * t / 2.6 + i * 0.95
            pts.append((cx - 0.3 + rr * math.cos(t + i * 2.1), cy + 0.6 + rr * math.sin(t + i * 2.1)))
        sm = stroke_mask(p, pts, 0.56) * orb
        p.over(sm, '#d2f7ff', 0.5 - i * 0.06)
        p.over(stroke_mask(p, pts, 0.22) * orb, '#ffffff', 0.62)
    # crescent glass highlight
    hlpts = [(cx - 3.9, cy - 1.2), (cx - 3.1, cy - 3.2), (cx - 1.4, cy - 4.5), (cx + 0.6, cy - 4.9)]
    hm = stroke_mask(p, catmull(hlpts, 5), 1.05) * orb
    p.over(hm, '#ffffff', 0.72)
    p.over(p.disc(cx - 4.2, cy - 2.8, 0.45) * orb, '#ffffff', 0.75)
    # rim bounce bottom-right
    p.over(ell_mask(p, cx + 2.8, cy + 3.9, 1.9, 0.72, -0.6) * orb, '#bff4ff', 0.42)
    # sparkles orbiting the orb
    sparkle(p, cx + 8.3, cy - 7.4, 0.95, '#ffffff', 0.88)
    sparkle(p, cx - 8.6, cy - 5.2, 0.75, '#d0f4ff', 0.75)
    sparkle(p, cx + 7.6, cy + 1.8, 0.66, '#e4fbff', 0.7)
    sparkle(p, cx - 7.8, cy + 2.2, 0.6, '#ffffff', 0.62)


def ic_staff(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.6, 5.8, 1.4)
    ang = -0.72
    bx, by = 5.4, 21.3
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    hx, hy = T(13.2, 0)
    p.glow(hx, hy, 10.4, '#6fd2ff', 0.36, 1.8)
    wire_tube(p, [T(0.0, 0), T(11.8, 0)], 0.92, WOOD, 0.58, hl=0.6)
    wire_tube(p, [T(0.3, 0), T(3.9, 0)], 1.08, LEATHER, 0.56, hl=0.55)
    perp = rotpt(0, 0, ang, 0, 1)
    for u in (1.2, 2.1, 3.0, 3.8):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.86, ay - perp[1] * 0.86), (ax + perp[0] * 0.86, ay + perp[1] * 0.86)], 0.28), '#59391d', 0.62)
    # brass collar near the head
    fx, fy = T(11.0, 0)
    p.ink_disc(fx, fy, 1.1, 0.46, INK, 0.92)
    p.over(p.disc(fx, fy, 1.1), p.rgrad(fx, fy, 1.8, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=fx - 0.36, fy=fy - 0.42))
    p.over(p.disc(fx - 0.3, fy - 0.34, 0.32), '#ffffff', 0.72)
    # golden ring head with crystal
    p.ink_ring(hx, hy, 2.75, 1.2, 0.5)
    ring = p.ring(hx, hy, 2.75, 1.2)
    p.over(ring, p.grad([(0.0, '#fff9cc'), (0.25, '#ffd86a'), (0.5, '#e9a336'), (0.78, '#a2681b'), (1.0, '#633a0a')], (hx - 3.8, hy - 3.8), (hx + 3.8, hy + 3.8)))
    p.over(ring * p.soft(hx - 1.4, hy - 2.0, 3.4, 1.4), '#ffffff', 0.5)
    p.over(ring * p.soft(hx + 1.6, hy + 2.2, 3.2, 1.4), '#3f2106', 0.4)
    # prongs from ring down to the collar
    for s in (-1, 1):
        p1 = (hx + s * 1.4, hy + 2.7)
        p2 = (fx + s * 0.65, fy + 0.55)
        wire_tube(p, [p1, p2], 0.36, GOLD, 0.44, hl=0.6)
    # gem in the ring's heart
    gem(p, hx, hy, 1.6, CYAN, facets=6, ang=0.3, ink_w=0.46, glint=False)
    p.over(p.disc(hx - 0.34, hy - 0.42, 0.38), '#ffffff', 0.9)
    sparkle(p, hx + 3.6, hy - 3.2, 1.0, '#ffffff', 0.88)
    sparkle(p, hx - 3.4, hy + 3.0, 0.7, '#c8f4ff', 0.7)
    p.over(p.disc(hx + 1.2, hy - 1.6, 0.3), '#ffffff', 0.6)


def ic_tome(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.6, 1.4)
    p.glow(11.0, 11.6, 11.6, '#5fc8ff', 0.26, 1.8)
    # bookmark ribbon hanging out the bottom
    rib = [(13.4, 18.6), (15.2, 18.6), (15.5, 22.7), (14.45, 22.0), (13.4, 22.9)]
    p.ink_poly(rib, 0.5)
    mr = p.poly(rib)
    p.over(mr, p.grad([(0, '#ffb6a4'), (0.4, '#f05a4c'), (0.8, '#c22c2c'), (1, '#8a1822')], (13.4, 18.8), (15.4, 22.6)))
    p.over(stroke_mask(p, [(13.9, 19.4), (14.4, 21.8)], 0.3) * mr, '#ffcdc0', 0.6)
    # page block
    p.ink_rrect(14.1, 12.6, 15.8, 15.0, 1.8, ow=0.56)
    pages = p.rrect(14.1, 12.6, 15.8, 15.0, 1.8)
    p.over(pages, p.grad([(0, '#fff8e4'), (0.3, '#f2e3bf'), (0.65, '#d9c290'), (0.88, '#b79a66'), (1, '#8f7446')], (10.4, 7.0), (20.4, 19.4)))
    for k in range(4):
        yy = 8.0 + k * 2.95
        p.over(stroke_mask(p, [(16.9, yy), (18.3, yy + 0.7), (19.2, yy + 0.8)], 0.38) * pages, '#8b7347', 0.62)
        p.over(stroke_mask(p, [(16.9, yy + 0.5), (18.2, yy + 1.15), (19.0, yy + 1.25)], 0.3) * pages, '#fff8e4', 0.55)
    p.over(stroke_mask(p, [(18.4, 6.4), (19.6, 7.4), (19.7, 17.6)], 0.44) * pages, '#9b8354', 0.6)
    # spine binding on the left
    spine = p.rrect(4.2, 11.6, 2.9, 15.4, 1.3)
    p.ink_rrect(4.2, 11.6, 2.9, 15.4, 1.3, ow=0.52)
    p.over(spine, p.grad([(0, '#8e4032'), (0.4, '#6c2c24'), (0.8, '#4b1b18'), (1, '#33110f')], (3.0, 5.2), (5.4, 18.0)))
    p.over(p.rrect(4.2, 11.6, 1.0, 13.4, 0.45), '#ffffff', 0.2)
    for yy in (7.6, 11.6, 15.6):
        p.over(p.rrect(4.2, yy, 2.4, 0.66, 0.3), p.grad([(0, '#fff3b6'), (0.4, '#ffcf5e'), (0.8, '#c98a25'), (1, '#8a5512')], (3.0, yy - 0.3), (5.4, yy + 0.3)), 0.95)
    # leather front cover
    p.ink_rrect(10.8, 11.5, 15.2, 14.6, 1.7, ow=0.56)
    cover = p.rrect(10.8, 11.5, 15.2, 14.6, 1.7)
    p.over(cover, p.grad([(0.0, '#d1604e'), (0.26, '#b0443a'), (0.55, '#86302c'), (0.8, '#5e1f20'), (1.0, '#3e1316')], (5.6, 5.0), (16.6, 17.6)))
    p.over(cover * p.soft_ellipse(8.0, 7.4, 5.0, 3.4, 1.4), '#ffb8a0', 0.24)
    # leather grain and corner shading
    for (gx, gy, gr) in ((6.6, 16.8, 0.5), (9.0, 6.6, 0.42), (15.2, 16.2, 0.44), (7.4, 12.2, 0.34), (13.2, 7.2, 0.36)):
        p.over(p.disc(gx, gy, gr) * cover, '#2a0c0c', 0.3)
    # gold trim
    trim = rrect_ring(p, 10.8, 11.5, 13.4, 12.8, 1.2, 0.42) * cover
    p.over(trim, p.grad([(0, '#fff6b8'), (0.28, '#ffd15c'), (0.6, '#e29a2c'), (0.84, '#a86a1c'), (1, '#6b3f0b')], (4.6, 5.2), (17.4, 18.2)))
    p.over(trim * p.soft(7.6, 6.8, 5.4, 1.4), '#ffffff', 0.32)
    # gold corner clasps
    for s in (-1, 1):
        for t in (-1, 1):
            ex, ey = 10.8 + s * 5.85, 11.5 + t * 5.45
            p.ink_disc(ex, ey, 0.86, 0.42, INK, 0.9)
            p.over(p.disc(ex, ey, 0.86), p.rgrad(ex, ey, 1.4, [(0, '#fff8c8'), (0.4, '#ffd565'), (0.8, '#c98a25'), (1, '#7c4c0e')], fx=ex - 0.28, fy=ey - 0.3))
            p.over(p.disc(ex - 0.26, ey - 0.28, 0.24), '#ffffff', 0.72)
    # glowing arcane rune circle on the cover
    rx, ry = 10.9, 11.4
    p.add(cover * p.soft(rx, ry, 4.9, 1.6), '#4fc8ff', 0.34)
    p.over(p.ring(rx, ry, 3.35, 0.66) * cover, '#183a6e', 0.6)
    p.over(p.ring(rx, ry, 3.35, 0.42) * cover, '#6fe0ff', 0.92)
    p.over(p.ring(rx, ry, 3.35, 0.18) * cover, '#ffffff', 0.9)
    # runes on the ring (8 dots)
    for i in range(8):
        a = i * math.pi / 4 + 0.38
        dx1, dy1 = rx + 3.35 * math.cos(a), ry + 3.35 * math.sin(a)
        p.add(p.soft(dx1, dy1, 1.1, 1.5) * cover, '#7fe8ff', 0.5)
        p.over(p.disc(dx1, dy1, 0.34) * cover, '#e8fdff', 0.95)
    # star sigil in the circle
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 2.15 if i % 2 == 0 else 0.62
        star.append((rx + rr * math.cos(a), ry + rr * math.sin(a)))
    sm = p.poly(star) * cover
    p.add(cover * p.soft(rx, ry, 2.6, 1.5), '#8ae9ff', 0.5)
    p.over(sm, p.grad([(0, '#ffffff'), (0.35, '#d8f7ff'), (0.7, '#8ae4ff'), (1, '#3fa2e8')], (rx - 1.8, ry - 1.8), (rx + 1.8, ry + 1.9)))
    p.over(p.disc(rx - 0.1, ry - 0.1, 0.62) * cover, '#ffffff', 0.9)
    sparkle(p, 17.4, 6.4, 0.95, '#ffffff', 0.85)
    sparkle(p, 6.4, 19.2, 0.7, '#ffe8c8', 0.66)
    sparkle(p, 17.0, 19.0, 0.62, '#c8f4ff', 0.66)


def ic_staff_inferno(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.6, 5.8, 1.4)
    ang = -0.72
    bx, by = 5.4, 21.3
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    fx, fy = T(11.2, 0)
    p.glow(15.2, 6.4, 12.4, '#ff8a2a', 0.48, 1.8)
    p.glow(15.2, 6.4, 8.2, '#ffe07a', 0.36, 1.6)
    wire_tube(p, [T(0.0, 0), T(10.6, 0)], 0.92, WOOD, 0.58, hl=0.6)
    wire_tube(p, [T(0.3, 0), T(3.9, 0)], 1.08, LEATHER, 0.56, hl=0.55)
    perp = rotpt(0, 0, ang, 0, 1)
    for u in (1.2, 2.1, 3.0, 3.8):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.86, ay - perp[1] * 0.86), (ax + perp[0] * 0.86, ay + perp[1] * 0.86)], 0.28), '#59391d', 0.62)
    # brass collar and cup at the shaft top
    fx, fy = T(9.8, 0)
    p.ink_disc(fx, fy, 1.1, 0.46, INK, 0.92)
    p.over(p.disc(fx, fy, 1.1), p.rgrad(fx, fy, 1.8, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=fx - 0.36, fy=fy - 0.42))
    p.over(p.disc(fx - 0.3, fy - 0.34, 0.32), '#ffffff', 0.72)
    # claw cup holding the flame
    cup = [(fx - 1.5, fy + 0.6), (fx - 1.2, fy + 2.4), (fx + 0.2, fy + 3.2), (fx + 1.5, fy + 2.5), (fx + 1.7, fy + 0.8), (fx + 0.8, fy + 1.6), (fx - 0.6, fy + 1.4)]
    p.ink_poly(cup, 0.5)
    mc = p.poly(cup)
    p.over(mc, p.grad([(0, '#fff4b8'), (0.4, '#ffcf62'), (0.75, '#d78e26'), (1, '#8a5212')], (fx - 1.4, fy + 0.4), (fx + 1.4, fy + 2.8)))
    p.over(stroke_mask(p, [(fx - 1.2, fy + 0.8), (fx - 1.0, fy + 2.0)], 0.34) * mc, '#ffffff', 0.6)
    # roaring flame
    flame = [(15.4, 1.3), (16.3, 2.9), (17.4, 4.4), (17.95, 6.1), (17.75, 7.8), (16.85, 9.05), (15.4, 9.85), (14.0, 9.45), (13.0, 8.55), (12.55, 7.2), (12.85, 5.9), (13.35, 4.9), (13.3, 6.05), (13.9, 5.95), (14.25, 4.5), (14.55, 3.2)]
    p.stroke(flame, 1.35, INK, 0.9, True)
    fm = p.poly(flame)
    p.over(fm, p.grad([(0.0, '#fff8c4'), (0.24, '#ffd874'), (0.5, '#ffa838'), (0.74, '#f46522'), (1.0, '#b9320e')], (15.4, 1.3), (15.4, 9.85)))
    p.over(fm * p.soft_ellipse(14.6, 6.4, 2.4, 2.8, 1.4), '#ffe9a8', 0.42)
    core = [(15.5, 4.1), (16.25, 5.4), (16.35, 6.9), (15.85, 8.2), (15.2, 8.95), (14.55, 8.4), (14.1, 7.4), (14.1, 6.2), (14.55, 5.3)]
    cm = p.poly(core)
    p.over(cm, p.grad([(0, '#ffffff'), (0.4, '#fffbe0'), (0.75, '#ffe27a'), (1, '#ffb73a')], (15.5, 4.1), (15.0, 8.9)), 0.95)
    p.over(p.disc(15.2, 7.0, 0.42), '#ffffff', 0.85)
    for (ex, ey, r) in ((11.2, 3.4, 0.34), (19.6, 3.2, 0.32), (20.2, 8.0, 0.3), (10.4, 7.6, 0.28), (19.2, 10.2, 0.26), (12.2, 10.6, 0.22), (16.8, 1.2, 0.26)):
        p.add(p.soft(ex, ey, r * 3.6, 1.5), '#ffd070', 0.6)
        p.over(p.disc(ex, ey, r), '#fff2b4', 0.95)
        p.over(p.disc(ex, ey, r * 0.5), '#ffffff', 0.9)
    sparkle(p, 19.8, 4.4, 0.95, '#fff6d0', 0.88)
    sparkle(p, 11.4, 9.0, 0.72, '#ffe8b0', 0.75)


def ic_staff_void(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.6, 5.8, 1.4)
    ang = -0.72
    bx, by = 5.4, 21.3
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    hx, hy = 15.2, 5.6
    p.glow(hx, hy, 12.6, '#9a5cff', 0.46, 1.8)
    p.glow(hx, hy, 8.0, '#5fc8ff', 0.3, 1.6)
    wire_tube(p, [T(0.0, 0), T(10.2, 0)], 0.92, WOOD, 0.58, hl=0.6)
    wire_tube(p, [T(0.3, 0), T(3.9, 0)], 1.08, LEATHER, 0.56, hl=0.55)
    perp = rotpt(0, 0, ang, 0, 1)
    for u in (1.2, 2.1, 3.0, 3.8):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.86, ay - perp[1] * 0.86), (ax + perp[0] * 0.86, ay + perp[1] * 0.86)], 0.28), '#59391d', 0.62)
    # silver collar
    fx, fy = T(9.6, 0)
    p.ink_disc(fx, fy, 1.1, 0.46, INK, 0.92)
    p.over(p.disc(fx, fy, 1.1), p.rgrad(fx, fy, 1.8, [(0, '#ffffff'), (0.38, '#d8dff2'), (0.75, '#8f9cb8'), (1, '#454f72')], fx=fx - 0.36, fy=fy - 0.42))
    p.over(p.disc(fx - 0.3, fy - 0.34, 0.32), '#ffffff', 0.72)
    # silver prongs rising from the collar to cradle the floating crystal
    for s in (-1, 1):
        pts = catmull([(fx + s * 0.2, fy + 0.3), (fx + s * 1.5, fy + 1.8), (fx + s * 1.85, fy + 3.6), (fx + s * 2.35, fy + 4.4)], 6)
        wire_tube(p, pts, 0.42, SILVER, 0.46, hl=0.6)
    # floating octahedral void crystal
    crystal = [(hx, hy - 4.4), (hx + 2.1, hy - 2.2), (hx + 3.0, hy + 0.3), (hx + 1.9, hy + 2.8), (hx, hy + 4.3), (hx - 1.9, hy + 2.8), (hx - 3.0, hy + 0.3), (hx - 2.1, hy - 2.2)]
    p.stroke(crystal, 1.05, INK, 0.93, True)
    mc = p.poly(crystal)
    p.over(mc, p.rgrad(hx, hy, 5.2, [(0.0, '#e6dcff'), (0.2, '#bca4ff'), (0.42, '#8e62ea'), (0.62, '#5c38b8'), (0.82, '#38207e'), (1.0, '#1a0d42')], fx=hx - 0.6, fy=hy - 1.0))
    # facets
    facs = [
        ([(hx, hy - 4.4), (hx - 2.1, hy - 2.2), (hx - 1.1, hy - 0.3), (hx, hy - 0.6)], '#e2d2ff', 0.42),
        ([(hx, hy - 4.4), (hx + 2.1, hy - 2.2), (hx + 1.1, hy - 0.3), (hx, hy - 0.6)], '#b89cf8', 0.34),
        ([(hx + 1.1, hy - 0.3), (hx + 3.0, hy + 0.3), (hx + 1.9, hy + 2.8), (hx, hy + 4.3)], '#4a2c9c', 0.4),
        ([(hx - 1.1, hy - 0.3), (hx, hy - 0.6), (hx, hy + 4.3), (hx - 1.9, hy + 2.8), (hx - 3.0, hy + 0.3)], '#3b2090', 0.36),
        ([(hx - 1.1, hy - 0.3), (hx + 1.1, hy - 0.3), (hx, hy - 0.6)], '#5a3cba', 0.5),
    ]
    for f, col, a in facs:
        p.over(p.poly(f) * mc, col, a)
    p.stroke([(hx, hy - 4.4), (hx, hy + 4.3)], 0.34, '#e9d9ff', 0.7)
    p.stroke([(hx - 3.0, hy + 0.3), (hx + 3.0, hy + 0.3)], 0.34, '#d9c4ff', 0.6)
    # glowing singularity eye
    p.add(mc * p.soft(hx, hy + 0.4, 2.9, 1.6), '#4fd8ff', 0.62)
    p.over(mc * p.soft(hx, hy + 0.4, 1.45, 1.5), '#c8f6ff', 0.85)
    p.over(p.disc(hx, hy + 0.4, 0.72), '#ffffff', 0.96)
    p.over(p.disc(hx - 0.2, hy + 0.1, 0.24), '#ffffff', 0.95)
    # orbiting void sparks and wisps
    for (ex, ey, r) in ((hx - 4.8, hy - 3.2, 0.32), (hx + 4.9, hy - 2.6, 0.28), (hx + 4.6, hy + 3.8, 0.26), (hx - 4.4, hy + 4.2, 0.3), (hx + 0.6, hy - 6.0, 0.2)):
        p.add(p.soft(ex, ey, r * 3.6, 1.5), '#b48aff', 0.6)
        p.over(p.disc(ex, ey, r), '#e6d2ff', 0.95)
        p.over(p.disc(ex, ey, r * 0.48), '#ffffff', 0.92)
    sparkle(p, hx + 4.0, hy - 4.4, 0.95, '#ffffff', 0.88)
    sparkle(p, hx - 3.8, hy - 3.6, 0.72, '#d0b8ff', 0.75)


def ic_wand_glacial(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 20.6, 6.6, 1.4)
    ang = -0.74
    bx, by = 4.3, 20.3
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    hx, hy = 16.4, 7.6
    p.glow(hx, hy, 12.6, '#6fe8ff', 0.48, 1.8)
    # frosted crystal shaft
    wire_tube(p, [T(0.0, 0), T(11.4, 0)], 0.88, SILVER, 0.56, hl=0.7)
    p.over(stroke_mask(p, [T(4.4, 0.55), T(9.2, 0.55)], 0.42), '#b6dcf8', 0.5)
    wire_tube(p, [T(0.25, 0), T(3.2, 0)], 1.06, LEATHER, 0.56, hl=0.55)
    perp = rotpt(0, 0, ang, 0, 1)
    for u in (1.1, 1.9, 2.7):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.86, ay - perp[1] * 0.86), (ax + perp[0] * 0.86, ay + perp[1] * 0.86)], 0.28), '#59391d', 0.62)
    # silver ferrule
    fx, fy = T(10.6, 0)
    p.ink_disc(fx, fy, 1.05, 0.46, INK, 0.92)
    p.over(p.disc(fx, fy, 1.05), p.rgrad(fx, fy, 1.8, [(0, '#ffffff'), (0.38, '#d8e6f8'), (0.72, '#8fa6c8'), (1, '#40558a')], fx=fx - 0.34, fy=fy - 0.4))
    p.over(p.disc(fx - 0.28, fy - 0.32, 0.3), '#ffffff', 0.72)
    # frost arc linking ferrule to the snowflake crystal
    wire_tube(p, catmull([T(11.2, 0), T(12.2, 0.4), T(13.0, 0.3)], 4), 0.36, SILVER, 0.44, hl=0.6)
    # snowflake crystal head
    p.add(p.soft(hx, hy, 6.2, 1.5), '#7fe8ff', 0.5)
    p.ink_disc(hx, hy, 1.65, 0.5, INK, 0.94)
    p.over(p.disc(hx, hy, 1.65), p.rgrad(hx, hy, 2.7, [(0, '#ffffff'), (0.35, '#c8f7ff'), (0.7, '#5fc4ee'), (0.9, '#2a7cc0'), (1, '#17448a')], fx=hx - 0.4, fy=hy - 0.44))
    for i in range(6):
        a = i * math.pi / 3 - 0.35
        # arm
        ex, ey = hx + 3.55 * math.cos(a), hy + 3.55 * math.sin(a)
        p.stroke([(hx + 0.6 * math.cos(a), hy + 0.6 * math.sin(a)), (ex, ey)], 1.0, '#b8f4ff', 0.95)
        p.stroke([(hx + 0.9 * math.cos(a), hy + 0.9 * math.sin(a)), (ex, ey)], 0.52, '#ffffff', 0.95)
        # branch pair
        bxm, bym = hx + 2.1 * math.cos(a), hy + 2.1 * math.sin(a)
        for s in (-1, 1):
            ba = a + s * math.pi / 3
            tx, ty = bxm + 1.2 * math.cos(ba), bym + 1.2 * math.sin(ba)
            p.stroke([(bxm, bym), (tx, ty)], 0.8, '#b8f4ff', 0.92)
            p.stroke([(bxm, bym), (tx, ty)], 0.42, '#ffffff', 0.9)
            dm = p.poly([(tx, ty - 0.44), (tx + 0.32 * math.cos(ba + math.pi / 2), ty + 0.32 * math.sin(ba + math.pi / 2)), (tx, ty + 0.44), (tx - 0.32 * math.cos(ba + math.pi / 2), ty - 0.32 * math.sin(ba + math.pi / 2))])
            p.over(dm, p.grad([(0, '#ffffff'), (0.45, '#a8f2ff'), (0.85, '#3fa8d8'), (1, '#1c5a9c')], (tx - 0.4, ty - 0.4), (tx + 0.4, ty + 0.4)))
        # tip diamond
        dm2 = p.poly([(ex, ey - 0.66), (ex + 0.44 * math.cos(a + math.pi / 2), ey + 0.44 * math.sin(a + math.pi / 2)), (ex, ey + 0.66), (ex - 0.44 * math.cos(a + math.pi / 2), ey - 0.44 * math.sin(a + math.pi / 2))])
        p.stroke(dm2, 0.9, INK, 0.9, True)
        p.over(dm2, p.grad([(0, '#ffffff'), (0.4, '#b8f6ff'), (0.8, '#3fb2e0'), (1, '#1a60a4')], (ex - 0.4, ey - 0.45), (ex + 0.4, ey + 0.45)))
    p.over(p.disc(hx - 0.32, hy - 0.38, 0.5), '#ffffff', 0.9)
    # floating ice shards
    for (sx, sy, r) in ((hx + 6.4, hy - 3.6, 0.9), (hx - 5.8, hy + 3.2, 0.8), (hx + 5.0, hy + 4.8, 0.7), (hx - 6.0, hy - 4.4, 0.66)):
        sh = [(sx, sy - r), (sx + r * 0.74, sy + r * 0.16), (sx + r * 0.3, sy + r * 1.16), (sx - r * 0.3, sy + r * 1.16), (sx - r * 0.74, sy + r * 0.16)]
        p.ink_poly(sh, 0.44)
        m = p.poly(sh)
        p.over(m, p.grad([(0, '#ffffff'), (0.4, '#b8f2ff'), (0.75, '#5ec6ee'), (1, '#2a87bc')], (sx - r * 0.5, sy - r), (sx + r * 0.4, sy + r * 1.1)))
        p.over(stroke_mask(p, [(sx - r * 0.36, sy - r * 0.3), (sx + r * 0.1, sy + r * 0.5)], 0.32) * m, '#ffffff', 0.6)
    sparkle(p, hx - 5.6, hy - 5.4, 0.9, '#ffffff', 0.85)
    sparkle(p, hx + 6.2, hy + 2.6, 0.75, '#d0f8ff', 0.75)
    sparkle(p, 7.6, 8.6, 0.7, '#ffffff', 0.7)


def ic_sword(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.2, 1.4)
    ang = -0.79
    gx, gy = 6.9, 16.9
    def T(u, v):
        return rotpt(gx, gy, ang, u, v)
    p.glow(14.6, 10.2, 11.6, '#9cc8ff', 0.2, 1.8)
    # pommel
    px, py = T(-6.3, 0)
    # grip
    wire_tube(p, [T(-0.7, 0), T(-5.4, 0)], 1.02, LEATHER, 0.6, hl=0.55)
    perp = rotpt(0.0, 0.0, ang, 0.0, 1.0)
    for u in (-1.7, -2.6, -3.5, -4.4):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.9, ay - perp[1] * 0.9), (ax + perp[0] * 0.9, ay + perp[1] * 0.9)], 0.3), '#59391d', 0.6)
        p.over(stroke_mask(p, [(ax - 0.26, ay - 0.28), (ax + 0.22, ay + 0.18)], 0.22), '#f0cfa0', 0.5)
    # pommel gold ball with ruby
    p.ink_disc(px, py, 1.6, 0.5, INK, 0.94)
    p.over(p.disc(px, py, 1.6), p.rgrad(px, py, 2.6, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=px - 0.55, fy=py - 0.58))
    gem(p, px, py, 0.78, CRIMSON, facets=5, ang=0.3, ink_w=0.3, glint=False)
    p.over(p.disc(px - 0.18, py - 0.2, 0.22), '#ffffff', 0.85)
    # blade
    blade = [T(1.5, -1.62), T(1.5, 1.62), T(15.6, 1.14), T(18.9, 0.0), T(15.6, -1.14)]
    p.stroke(blade, 1.0, INK, 0.94, True)
    mb = p.poly(blade)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.22, '#eaf2fc'), (0.5, '#b8c9e2'), (0.76, '#8499bd'), (1.0, '#4c648a')], T(8.6, -1.62), T(8.6, 1.62)))
    # bevel sheen on the light edge
    p.over(stroke_mask(p, [T(1.9, -1.4), T(15.3, -1.0), T(18.3, -0.06)], 0.6) * mb, '#ffffff', 0.7)
    # dark bevel on the shade edge
    p.over(stroke_mask(p, [T(1.9, 1.48), T(15.3, 1.06)], 0.56) * mb, '#31486c', 0.62)
    # center ridge + fuller groove
    ridge = stroke_mask(p, [T(2.0, 0.0), T(17.6, 0.0)], 0.46) * mb
    p.over(ridge, '#ffffff', 0.75)
    groove = stroke_mask(p, [T(2.7, 0.0), T(12.6, 0.0)], 0.62) * mb
    p.over(groove, '#4f6789', 0.6)
    p.over(stroke_mask(p, [T(2.8, -0.2), T(12.6, -0.2)], 0.26) * mb, '#f4f9ff', 0.6)
    p.over(stroke_mask(p, [T(2.8, 0.2), T(12.6, 0.2)], 0.26) * mb, '#2f4466', 0.5)
    # guard: curved gold crossguard
    wire_tube(p, [T(0.0, -3.3), T(0.0, 3.3)], 1.0, GOLD, 0.56, hl=0.6)
    for s in (-1, 1):
        qx, qy = T(0.0, s * 3.45)
        p.ink_disc(qx, qy, 1.32, 0.48, INK, 0.94)
        p.over(p.disc(qx, qy, 1.32), p.rgrad(qx, qy, 2.1, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=qx - 0.42, fy=qy - 0.46))
        p.over(p.disc(qx - 0.38, qy - 0.42, 0.36), '#ffffff', 0.72)
    # collar where blade meets guard
    cx1, cy1 = T(1.35, 0)
    p.ink_disc(cx1, cy1, 1.25, 0.46, INK, 0.94)
    p.over(p.disc(cx1, cy1, 1.25), p.rgrad(cx1, cy1, 2.0, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=cx1 - 0.4, fy=cy1 - 0.42))
    p.over(p.disc(cx1 - 0.36, cy1 - 0.4, 0.34), '#ffffff', 0.7)
    sparkle(p, T(16.4, 0.9)[0], T(16.4, 0.9)[1], 1.0, '#ffffff', 0.9)
    sparkle(p, T(11.6, -1.9)[0], T(11.6, -1.9)[1], 0.75, '#e0f4ff', 0.75)
    sparkle(p, T(7.0, 2.6)[0], T(7.0, 2.6)[1], 0.62, '#fff6d0', 0.7)


def ic_scimitar(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.2, 1.4)
    p.glow(13.6, 11.6, 11.4, '#ffcf8a', 0.2, 1.8)
    ang = -0.82
    gx, gy = 7.6, 17.2
    def T(u, v):
        return rotpt(gx, gy, ang, u, v)
    perp = rotpt(0.0, 0.0, ang, 0.0, 1.0)
    # pommel
    px, py = T(-6.6, 0)
    # curved grip: sweeps slightly backward
    grip_pts = catmull([T(-0.6, 0.0), T(-2.8, 0.5), T(-5.0, 0.9), T(-6.4, 0.5)], 5)
    wire_tube(p, grip_pts, 0.98, LEATHER, 0.6, hl=0.55)
    for u in (-1.7, -2.9, -4.1, -5.3):
        ax, ay = T(u, 0.25 + 0.12 * (-u) * 0.22)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.9, ay - perp[1] * 0.9), (ax + perp[0] * 0.9, ay + perp[1] * 0.9)], 0.3), '#59391d', 0.6)
    # pommel ring
    p.ink_disc(px, py, 1.55, 0.5, INK, 0.94)
    p.over(p.disc(px, py, 1.55), p.rgrad(px, py, 2.5, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=px - 0.5, fy=py - 0.54))
    p.over(p.disc(px, py, 0.72), '#3a1608', 0.5)
    p.over(p.disc(px - 0.14, py - 0.16, 0.42), '#ffb86a', 0.9)
    p.over(p.disc(px - 0.26, py - 0.3, 0.2), '#ffffff', 0.8)
    # curved blade: spine sweeps up-right and broadens near the hooked tip
    spine = catmull([T(1.2, -1.35), T(5.4, -1.85), T(9.6, -2.5), T(13.2, -3.75), T(15.8, -5.4), T(17.4, -7.2)], 5)
    edge = catmull([T(17.4, -7.2), T(15.0, -4.6), T(11.4, -2.7), T(7.4, -1.35), T(3.4, -0.45), T(1.2, 1.35)], 5)
    blade = spine + edge
    p.stroke(blade, 1.05, INK, 0.94, True)
    mb = p.poly(blade)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.22, '#ecf3fc'), (0.48, '#b6c8e4'), (0.74, '#7f96c2'), (1.0, '#42588a')], T(8.2, -2.8), T(8.6, 0.6)))
    # bright bevel along the cutting edge
    edge2 = catmull([T(17.0, -6.8), T(14.6, -4.4), T(11.1, -2.5), T(7.2, -1.18), T(3.3, -0.35)], 5)
    p.over(stroke_mask(p, edge2, 0.78) * mb, '#ffffff', 0.72)
    p.over(stroke_mask(p, catmull([T(2.2, -1.15), T(6.2, -1.75), T(10.6, -2.9), T(14.2, -4.8)], 5), 0.62) * mb, '#364c76', 0.6)
    # curved ridge
    ridge = catmull([T(1.8, -0.85), T(6.0, -1.62), T(10.6, -2.62), T(14.2, -4.5), T(16.4, -6.6)], 5)
    p.over(stroke_mask(p, ridge, 0.48) * mb, '#ffffff', 0.62)
    p.over(stroke_mask(p, [(x + 0.2, y + 0.28) for (x, y) in ridge], 0.36) * mb, '#466088', 0.5)
    # gold guard: swept curved bar
    guard = catmull([T(0.0, -2.1), T(0.15, 0.0), T(0.35, 2.1)], 5)
    wire_tube(p, guard, 1.02, GOLD, 0.56, hl=0.6)
    for (u, v, r) in ((0.0, -2.55, 1.28), (0.35, 2.55, 1.32)):
        qx, qy = T(u, v)
        p.ink_disc(qx, qy, r, 0.48, INK, 0.94)
        p.over(p.disc(qx, qy, r), p.rgrad(qx, qy, 2.1, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=qx - 0.42, fy=qy - 0.46))
        p.over(p.disc(qx - 0.38, qy - 0.42, 0.36), '#ffffff', 0.72)
    cx1, cy1 = T(1.2, 0.3)
    p.ink_disc(cx1, cy1, 1.2, 0.46, INK, 0.94)
    p.over(p.disc(cx1, cy1, 1.2), p.rgrad(cx1, cy1, 1.95, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=cx1 - 0.4, fy=cy1 - 0.42))
    p.over(p.disc(cx1 - 0.36, cy1 - 0.4, 0.34), '#ffffff', 0.7)
    sparkle(p, T(16.9, -5.6)[0], T(16.9, -5.6)[1], 1.0, '#ffffff', 0.9)
    sparkle(p, T(11.4, -3.4)[0], T(11.4, -3.4)[1], 0.75, '#e0f4ff', 0.72)
    sparkle(p, T(6.2, 1.8)[0], T(6.2, 1.8)[1], 0.62, '#fff6d0', 0.68)


def ic_axe(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.2, 1.4)
    p.glow(16.6, 6.6, 11.2, '#bfe0ff', 0.2, 1.8)
    ang = -0.72
    bx, by = 4.4, 20.2
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    perp = rotpt(0.0, 0.0, ang, 0.0, 1.0)
    # wooden haft
    wire_tube(p, [T(0.0, 0), T(11.6, 0)], 1.0, WOOD, 0.58, hl=0.6)
    # leather grip wrap near the bottom
    wire_tube(p, [T(0.25, 0), T(4.2, 0)], 1.1, LEATHER, 0.56, hl=0.55)
    for u in (1.2, 2.1, 3.0, 3.9):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.86, ay - perp[1] * 0.86), (ax + perp[0] * 0.86, ay + perp[1] * 0.86)], 0.28), '#59391d', 0.62)
    # steel axe head: broad bearded blade sweeping right, with a spike back
    blade = [(14.6, 3.1), (16.6, 1.5), (19.6, 0.6), (22.9, 1.4), (23.0, 5.2), (21.9, 8.2), (19.4, 10.6), (17.2, 9.5), (15.8, 7.8), (15.4, 5.6)]
    # back spike
    spike = [(15.4, 5.6), (13.0, 4.4), (12.2, 3.0), (14.2, 3.0)]
    p.stroke(spike, 0.95, INK, 0.93, True)
    ms = p.poly(spike)
    p.over(ms, p.grad([(0.0, '#c8d8f0'), (0.4, '#8ba1c4'), (0.75, '#54688f'), (1.0, '#2f3e5c')], (12.6, 2.9), (15.0, 5.2)))
    p.stroke(blade, 1.05, INK, 0.94, True)
    mb = p.poly(blade)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.2, '#e4eefb'), (0.46, '#b2c6e4'), (0.72, '#7b93bc'), (1.0, '#40547c')], (15.6, 2.6), (22.2, 8.6)))
    # bevel bright cutting edge along the outer arc
    outer = [(21.9, 8.2), (22.85, 5.1), (22.75, 1.8), (19.7, 1.0)]
    p.over(stroke_mask(p, outer, 0.82) * mb, '#ffffff', 0.75)
    # dark inner cheek
    cheek = [(15.0, 4.9), (15.9, 6.6), (17.3, 8.1), (19.2, 9.3), (19.7, 7.6), (19.2, 5.6), (18.3, 3.8), (17.0, 2.8)]
    p.over(p.poly(cheek) * mb, '#3b4f76', 0.42)
    p.stroke(cheek, 0.56, '#2c3c5c', 0.7, True)
    p.over(stroke_mask(p, [(16.0, 4.6), (17.8, 3.2)], 0.42) * mb, '#ffffff', 0.55)
    # gold binding where head meets haft
    fx, fy = T(11.3, 0)
    p.ink_disc(fx, fy, 1.3, 0.48, INK, 0.93)
    p.over(p.disc(fx, fy, 1.3), p.rgrad(fx, fy, 2.1, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=fx - 0.42, fy=fy - 0.46))
    p.over(p.disc(fx - 0.38, fy - 0.42, 0.36), '#ffffff', 0.7)
    for s in (-1, 1):
        bx2, by2 = T(10.5, s * 0.85)
        p.ink_disc(bx2, by2, 0.58, 0.32, INK, 0.85)
        p.over(p.disc(bx2, by2, 0.58), p.rgrad(bx2, by2, 0.95, [(0, '#ffffff'), (0.4, '#ffd970'), (1, '#8a5412')], fx=bx2 - 0.18, fy=by2 - 0.2))
    # rivets on the blade face
    for (rx, ry) in ((17.4, 5.4), (18.8, 6.8)):
        p.ink_disc(rx, ry, 0.56, 0.32, INK, 0.85)
        p.over(p.disc(rx, ry, 0.56), p.rgrad(rx, ry, 0.95, [(0, '#ffffff'), (0.4, '#b9c8e4'), (1, '#45587c')], fx=rx - 0.18, fy=ry - 0.2))
        p.over(p.disc(rx - 0.14, ry - 0.16, 0.18), '#ffffff', 0.75)
    sparkle(p, 21.2, 3.4, 1.0, '#ffffff', 0.9)
    sparkle(p, 17.6, 2.4, 0.75, '#e0f4ff', 0.72)
    sparkle(p, 12.8, 7.2, 0.6, '#fff6d0', 0.64)


def ic_mace(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.4, 1.4)
    ang = -0.76
    bx, by = 4.0, 20.6
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    perp = rotpt(0.0, 0.0, ang, 0.0, 1.0)
    hx, hy = T(11.6, 0.0)
    p.glow(hx, hy, 12.4, '#ffd27a', 0.32, 1.8)
    # shaft
    wire_tube(p, [T(0.0, 0), T(10.4, 0)], 0.9, STEEL_D, 0.56, hl=0.6)
    wire_tube(p, [T(0.25, 0), T(4.0, 0)], 1.02, LEATHER, 0.56, hl=0.55)
    for u in (1.1, 1.9, 2.7, 3.5):
        ax, ay = T(u, 0)
        p.over(stroke_mask(p, [(ax - perp[0] * 0.84, ay - perp[1] * 0.84), (ax + perp[0] * 0.84, ay + perp[1] * 0.84)], 0.28), '#59391d', 0.62)
    # pommel ring
    px, py = T(-0.9, 0)
    p.ink_disc(px, py, 1.5, 0.5, INK, 0.94)
    p.over(p.disc(px, py, 1.5), p.rgrad(px, py, 2.4, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=px - 0.48, fy=py - 0.52))
    p.over(p.disc(px - 0.34, py - 0.38, 0.34), '#ffffff', 0.72)
    # gold collar below the head
    fx, fy = T(10.1, 0)
    p.ink_disc(fx, fy, 1.18, 0.46, INK, 0.93)
    p.over(p.disc(fx, fy, 1.18), p.rgrad(fx, fy, 2.0, [(0, '#fff8c8'), (0.36, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=fx - 0.4, fy=fy - 0.42))
    p.over(p.disc(fx - 0.34, fy - 0.4, 0.34), '#ffffff', 0.7)
    # flanged mace head: gold core with steel flanges radiating out
    r_head = 4.4
    flanges = []
    for i in range(6):
        a = i * math.pi / 3 + 0.52
        flanges.append(a)
    for a in flanges:
        bx1, by1 = hx + 2.4 * math.cos(a), hy + 2.4 * math.sin(a)
        tx, ty = hx + 7.2 * math.cos(a), hy + 7.2 * math.sin(a)
        w = 1.15
        nx, ny = -math.sin(a), math.cos(a)
        # flange silhouette: broad base narrowing to a rounded tip
        fl = [(bx1 - nx * w, by1 - ny * w), (bx1 + nx * w, by1 + ny * w), (tx - nx * 0.72 + 0.35 * math.cos(a), ty - ny * 0.72 + 0.35 * math.sin(a)), (tx + nx * 0.0 + 0.2 * math.cos(a), ty + 0.2 * math.sin(a)), (tx - nx * 0.72 - 0.35 * math.cos(a), ty - ny * 0.72 - 0.35 * math.sin(a))]
        # use simpler rounded diamond tip
        fl = [(bx1 - nx * w, by1 - ny * w), (bx1 + nx * w, by1 + ny * w), (tx + 0.4 * math.cos(a), ty + 0.4 * math.sin(a)), (tx + nx * 0.62, ty + ny * 0.62), (tx - 0.4 * math.cos(a), ty - 0.4 * math.sin(a)), (tx - nx * 0.62, ty - ny * 0.62)]
        p.stroke(fl, 0.92, INK, 0.93, True)
        mf = p.poly(fl)
        p.over(mf, p.grad([(0.0, '#ffffff'), (0.22, '#e8f0fb'), (0.5, '#b6c8e2'), (0.76, '#8196b8'), (1.0, '#48608a')], (bx1 - nx * 0.4 - 0.5 * math.cos(a), by1 - ny * 0.4 - 0.5 * math.sin(a)), (tx + 0.3 * math.cos(a), ty + 0.3 * math.sin(a))))
        p.over(stroke_mask(p, [(bx1 - nx * 0.6, by1 - ny * 0.6), (tx + 0.16 * math.cos(a), ty + 0.16 * math.sin(a))], 0.44) * mf, '#ffffff', 0.6)
        p.over(stroke_mask(p, [(bx1 + nx * 0.72, by1 + ny * 0.72), (tx + 0.24 * math.sin(a), ty - 0.24 * math.cos(a))], 0.4) * mf, '#354868', 0.55)
    # central boss ball
    ball(p, hx, hy, r_head, GOLD, ink_w=0.56, hl_r=0.44)
    # inner engraved ring + gem
    p.over(p.ring(hx, hy, 3.05, 0.46), '#8a5512', 0.6)
    p.over(p.ring(hx, hy, 3.05, 0.24), '#fff2b4', 0.55)
    gem(p, hx, hy, 1.6, CRIMSON, facets=6, ang=0.4, ink_w=0.44, glint=False)
    p.over(p.disc(hx - 0.36, hy - 0.44, 0.42), '#ffffff', 0.88)
    # crown spikes on the head
    for a in (0.3, 1.8, 3.4, 4.9):
        sx1, sy1 = hx + 3.9 * math.cos(a), hy + 3.9 * math.sin(a)
        sx2, sy2 = hx + 5.2 * math.cos(a), hy + 5.2 * math.sin(a)
        wire_tube(p, [(sx1, sy1), (sx2, sy2)], 0.34, GOLD, 0.44, hl=0.6)
    sparkle(p, 21.6, 4.2, 0.95, '#ffffff', 0.88)
    sparkle(p, 20.0, 16.6, 0.7, '#ffe8b0', 0.72)
    sparkle(p, 8.2, 7.0, 0.7, '#ffffff', 0.72)


def bow(p, limb_a, limb_b, limb_w, bow_x, arrow_tip, arrow_len, arrow_w, pal_wood, arrow_pal, glow_col=None, lightning=False):
    """Bow with limbs bulging right from bow_x, string, and a glowing nocked arrow."""
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.6, 6.2, 1.4)
    top = limb_a
    bot = limb_b
    midx = bow_x + limb_w
    my = 12.0
    if glow_col:
        p.glow(midx + 2.0, 12.0, 11.6, glow_col, 0.36, 1.8)
    # limbs as tapered curved tubes
    limb_pts = catmull([top, (bow_x + limb_w * 0.5, 4.4), (midx, my), (bow_x + limb_w * 0.5, 19.6), bot], 8)
    p.stroke(limb_pts, 3.0, INK, 0.94)
    p.stroke(limb_pts, 2.15, pal_wood[2], 1.0)
    p.stroke([(x - 0.36, y - 0.32) for (x, y) in limb_pts], 1.05, pal_wood[1], 0.9)
    p.stroke([(x - 0.46, y - 0.44) for (x, y) in limb_pts], 0.5, pal_wood[0], 0.75)
    # gold bands near the grip
    for (gx, gy) in ((bow_x + limb_w * 0.62, 7.2), (bow_x + limb_w * 0.62, 16.8)):
        p.over(p.capsule(gx, gy - 0.8, gx, gy + 0.8, 0.9), INK, 0.9)
        p.over(p.capsule(gx - 0.04, gy - 0.68, gx - 0.04, gy + 0.68, 0.68), p.grad([(0, '#fff8c8'), (0.4, '#ffd564'), (0.75, '#c98a25'), (1, '#75480d')], (gx - 0.9, gy - 0.6), (gx + 0.8, gy + 0.6)))
    # leather grip wrap at the centre
    for gy in (10.6, 11.4, 12.2, 13.0, 13.8):
        p.over(p.capsule(midx - 1.2, gy, midx + 1.2, gy, 0.9), '#59391d', 0.55)
    # bowstring from tip to tip (behind the arrow)
    string_pts = catmull([(bow_x - 0.6, top[1]), (bow_x - 0.25, 8.4), (bow_x - 0.2, 12.0), (bow_x - 0.25, 15.6), (bow_x - 0.6, bot[1])], 6)
    p.stroke(string_pts, 1.0, INK, 0.9)
    p.stroke(string_pts, 0.5, '#f2f7fd', 0.95)
    p.stroke(string_pts, 0.24, '#ffffff', 0.9)
    # arrow shaft
    ay = 12.0
    ax0 = bow_x + 1.4
    tipx = arrow_tip
    p.ink_capsule(ax0, ay, tipx - 1.2, ay, arrow_w, 0.86)
    m_arrow = p.capsule(ax0, ay, tipx - 1.2, ay, arrow_w, arrow_w)
    p.over(m_arrow, p.grad([(0.0, '#f2f7fd'), (0.3, '#cbd9ea'), (0.6, '#8fa2be'), (0.85, '#5c7093'), (1.0, '#33425e')], (ax0, ay - arrow_w), (ax0, ay + arrow_w)))
    p.over(stroke_mask(p, [(ax0 + 0.4, ay - arrow_w * 0.5), (tipx - 1.6, ay - arrow_w * 0.5)], 0.36) * m_arrow, '#ffffff', 0.6)
    # arrowhead
    head = [(tipx, ay), (tipx - 2.0, ay - arrow_w * 1.25), (tipx - 1.55, ay - arrow_w * 0.2), (tipx - 1.7, ay), (tipx - 1.55, ay + arrow_w * 0.2), (tipx - 2.0, ay + arrow_w * 1.25)]
    p.stroke(head, 0.8, INK, 0.93, True)
    mh = p.poly(head)
    p.over(mh, p.grad([(0.0, '#ffffff'), (0.25, '#e4eefb'), (0.5, '#b4c6e4'), (0.75, '#7b93bc'), (1.0, '#40547c')], (tipx - 1.8, ay - arrow_w * 1.1), (tipx - 1.2, ay + arrow_w * 1.1)))
    p.over(stroke_mask(p, [(tipx - 0.25, ay), (tipx - 1.6, ay - arrow_w * 0.9)], 0.4) * mh, '#ffffff', 0.65)
    # fletching feathers at the tail
    f1 = [(ax0, ay - 0.2), (ax0 - 2.1, ay - arrow_w * 1.6), (ax0 + 0.4, ay - arrow_w * 1.55), (ax0 + 1.7, ay - 0.24)]
    f2 = [(ax0, ay + 0.2), (ax0 - 2.1, ay + arrow_w * 1.6), (ax0 + 0.4, ay + arrow_w * 1.55), (ax0 + 1.7, ay + 0.24)]
    for f in (f1, f2):
        p.stroke(f, 0.72, INK, 0.9, True)
        fm = p.poly(f)
        p.over(fm, p.grad([(0, '#fff0d0'), (0.3, '#ffc878'), (0.6, '#e8624a'), (0.85, '#b8382c'), (1, '#7c1e1c')], (ax0 - 1.4, ay - 1.0), (ax0 + 0.8, ay + 1.0)))
        p.over(stroke_mask(p, [(ax0 + 0.3, ay - arrow_w * 0.35), (ax0 + 1.4, ay - arrow_w * 1.2)], 0.26) * fm, '#ffe0a8', 0.55)
    # glow burst at the arrow tip
    if lightning:
        for (lx, ly) in ((tipx + 1.6, ay - 2.6), (tipx + 2.0, ay + 1.2), (tipx + 1.2, ay + 3.2)):
            pass
    sparkle(p, tipx + 1.4, ay - 2.0, 0.95, '#ffffff' if not lightning else '#e0fbff', 0.9)
    sparkle(p, tipx + 2.2, ay + 2.6, 0.7, '#ffe9b0' if not lightning else '#a6e8ff', 0.72)
    sparkle(p, bow_x - 1.4, 5.4, 0.6, '#ffffff', 0.65)


def ic_shortbow(p):
    bow(p, limb_a=(6.6, 3.8), limb_b=(6.6, 20.2), limb_w=3.6, bow_x=6.6, arrow_tip=21.2, arrow_len=0, arrow_w=0.92,
        pal_wood=WOOD, arrow_pal=STEEL, glow_col=None)


def ic_longbow(p):
    bow(p, limb_a=(4.9, 1.8), limb_b=(4.9, 22.2), limb_w=2.7, bow_x=4.9, arrow_tip=22.4, arrow_len=0, arrow_w=0.86,
        pal_wood=BARK, arrow_pal=STEEL, glow_col=None)


def ic_stormbow(p):
    bow(p, limb_a=(5.2, 2.4), limb_b=(5.2, 21.6), limb_w=4.5, bow_x=5.2, arrow_tip=21.8, arrow_len=0, arrow_w=0.92,
        pal_wood=('#e8f4ff', '#9cc6e8', '#5a86c8', '#3a5a9a', '#24386a'), arrow_pal=STEEL, glow_col='#4fc8ff', lightning=True)
    # lightning bolt spark at the tip
    bolt = [(21.0, 3.2), (18.4, 8.2), (20.2, 8.2), (19.0, 12.4), (23.0, 6.2), (21.2, 6.2), (22.0, 4.0)]
    p.stroke(bolt, 1.0, '#2a6cd0', 0.75, True)
    p.stroke(bolt, 0.6, '#8fe6ff', 0.95, True)
    p.stroke(bolt, 0.3, '#ffffff', 0.95, True)
    p.add(p.soft(21.4, 7.6, 5.6, 1.6), '#5fd8ff', 0.42)
    sparkle(p, 17.2, 17.4, 0.8, '#b8f4ff', 0.82)
    sparkle(p, 8.4, 21.8, 0.7, '#ffffff', 0.68)


def ic_vest(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.4, 1.4)
    torso = [(4.9, 6.4), (7.2, 4.5), (9.4, 4.3), (10.1, 6.9), (12.0, 8.3), (13.9, 6.9), (14.6, 4.3), (16.8, 4.5), (19.1, 6.4), (19.6, 11.4), (18.3, 15.2), (17.9, 18.4), (18.0, 21.4), (6.0, 21.4), (6.1, 18.4), (5.7, 15.2), (4.4, 11.4)]
    p.stroke(torso, 1.0, INK, 0.94, True)
    mt = p.poly(torso)
    p.over(mt, p.grad([(0.0, '#e9bc8a'), (0.24, '#cf9763'), (0.52, '#a47242'), (0.78, '#7d5232'), (1.0, '#52321d')], (5.6, 5.2), (17.6, 20.2)))
    # armhole shading
    p.over(mt * p.soft_ellipse(5.5, 8.2, 2.5, 2.6, 1.4), '#3a1f0c', 0.3)
    p.over(mt * p.soft_ellipse(18.5, 8.2, 2.5, 2.6, 1.4), '#3a1f0c', 0.3)
    # cream shirt in the V-neck opening
    neck = [(8.6, 3.9), (10.1, 6.9), (12.0, 8.6), (13.9, 6.9), (15.4, 3.9)]
    p.ink_poly(neck, 0.44)
    mn = p.poly(neck)
    p.over(mn, p.grad([(0, '#fff8e8'), (0.4, '#efe0c0'), (0.8, '#cfb688'), (1, '#a68d5e')], (8.8, 4.2), (15.2, 8.6)))
    p.over(stroke_mask(p, [(10.0, 5.6), (12.0, 7.6), (14.0, 5.6)], 0.3) * mn, '#a98e60', 0.5)
    # lapel trim along the V
    for pts in ([(9.8, 4.3), (10.1, 6.9), (12.0, 8.6)], [(14.2, 4.3), (13.9, 6.9), (12.0, 8.6)]):
        p.stroke(pts, 1.1, INK, 0.7)
        p.stroke(pts, 0.7, '#f0caa0', 0.85)
        p.stroke([(x - 0.2, y - 0.16) for (x, y) in pts], 0.26, '#fff3d8', 0.62)
    # shoulder seams
    p.over(stroke_mask(p, [(5.6, 6.0), (8.6, 5.0), (9.3, 4.6)], 0.42) * mt, '#5a351b', 0.65)
    p.over(stroke_mask(p, [(18.4, 6.0), (15.4, 5.0), (14.7, 4.6)], 0.42) * mt, '#5a351b', 0.65)
    # centre placket seam
    p.over(stroke_mask(p, [(12.0, 9.0), (12.0, 19.2)], 0.36) * mt, '#4c2c14', 0.55)
    p.over(stroke_mask(p, [(11.72, 9.2), (11.72, 18.8)], 0.2) * mt, '#f6d7ae', 0.6)
    # pockets
    for s in (-1, 1):
        px = 12.0 + s * 3.8
        p.ink_rrect(px, 15.4, 4.3, 4.4, 0.9, ow=0.42)
        pk = p.rrect(px, 15.4, 4.3, 4.4, 0.9)
        p.over(pk, p.grad([(0, '#e3b780'), (0.4, '#c48e59'), (0.8, '#9a693b'), (1, '#6f4526')], (px - 2.2, 13.2), (px + 2.2, 17.6)))
        p.over(stroke_mask(p, [(px - 1.8, 14.1), (px + 1.8, 14.1)], 0.34) * pk, '#5a351b', 0.7)
        p.over(stroke_mask(p, [(px - 1.8, 14.4), (px + 1.8, 14.4)], 0.22) * pk, '#f6d7ae', 0.6)
        p.over(p.disc(px, 15.4, 0.44) * pk, '#5a351b', 0.6)
        p.over(p.disc(px - 0.1, 15.2, 0.3), '#ffe6a8', 0.85)
    # brass buttons
    for by in (10.6, 12.9, 15.2, 17.5):
        p.ink_disc(12.0, by, 0.66, 0.32, INK, 0.9)
        p.over(p.disc(12.0, by, 0.66), p.rgrad(12.0, by, 1.05, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=11.8, fy=by - 0.22))
        p.over(p.disc(11.8, by - 0.2, 0.24), '#ffffff', 0.85)
    # belt with gold buckle
    p.ink_rrect(12.0, 19.9, 12.1, 2.3, 0.9, ow=0.44)
    belt = p.rrect(12.0, 19.9, 12.1, 2.3, 0.9)
    p.over(belt, p.grad([(0, '#7c5028'), (0.4, '#5d381a'), (0.8, '#3e2410'), (1, '#2a1608')], (6.4, 18.8), (17.6, 21.0)))
    p.over(stroke_mask(p, [(6.6, 19.0), (16.8, 19.0)], 0.28) * belt, '#c99a63', 0.5)
    p.ink_disc(12.0, 19.9, 1.12, 0.4, INK, 0.92)
    p.over(p.disc(12.0, 19.9, 1.12), p.rgrad(12.0, 19.9, 1.8, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.6, fy=19.5))
    p.over(p.disc(11.7, 19.6, 0.32), '#ffffff', 0.8)
    # sheen and sparkle
    p.over(mt * p.soft_ellipse(8.4, 8.8, 3.2, 4.2, 1.5), '#fff2cf', 0.3)
    sparkle(p, 18.6, 5.8, 0.8, '#fff6d8', 0.8)
    sparkle(p, 16.2, 13.2, 0.6, '#ffe9c8', 0.68)


def ic_rig(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.4, 1.4)
    torso = [(4.9, 6.4), (7.2, 4.5), (9.6, 4.2), (12.0, 5.5), (14.4, 4.2), (16.8, 4.5), (19.1, 6.4), (19.6, 11.4), (18.3, 15.2), (17.9, 18.4), (18.0, 21.4), (6.0, 21.4), (6.1, 18.4), (5.7, 15.2), (4.4, 11.4)]
    p.stroke(torso, 1.0, INK, 0.94, True)
    mt = p.poly(torso)
    p.over(mt, p.grad([(0.0, '#e2d0a0'), (0.24, '#bda472'), (0.52, '#8d7443'), (0.78, '#66501f'), (1.0, '#41300c')], (5.6, 4.8), (17.6, 20.4)))
    # high collar band
    collar = [(9.6, 4.1), (12.0, 5.7), (14.4, 4.1), (15.6, 4.6), (14.9, 6.0), (12.0, 7.2), (9.1, 6.0), (8.4, 4.6)]
    p.ink_poly(collar, 0.44)
    mc0 = p.poly(collar)
    p.over(mc0, p.grad([(0, '#f4e8c4'), (0.4, '#cfba86'), (0.8, '#9a8350'), (1, '#6a562c')], (8.6, 4.2), (15.4, 7.0)))
    p.over(stroke_mask(p, [(10.2, 4.6), (12.0, 5.9), (13.8, 4.6)], 0.32) * mc0, '#6a562c', 0.6)
    # diagonal harness straps (X)
    def strap(a, b):
        mx1, my1 = (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy)
        nx, ny = -dy / L, dx / L
        pts = catmull([a, (mx1 + nx * 0.3, my1 + ny * 0.3), b], 6)
        wire_tube(p, pts, 0.95, LEATHER, 0.56, hl=0.55)
        for k in range(1, 7):
            t = k / 8.0
            sx, sy = a[0] + dx * t, a[1] + dy * t
            p.over(stroke_mask(p, [(sx - nx * 0.5, sy - ny * 0.5), (sx + nx * 0.5, sy + ny * 0.5)], 0.26), '#4b2c14', 0.62)
            p.over(stroke_mask(p, [(sx - nx * 0.48 - 0.2, sy - ny * 0.48 - 0.2), (sx + nx * 0.48 - 0.2, sy + ny * 0.48 - 0.2)], 0.18), '#fff0cc', 0.5)
    strap((17.6, 5.4), (6.5, 17.9))
    strap((6.4, 5.4), (17.5, 17.9))
    # brass buckle at the crossing
    p.ink_rrect(12.0, 11.65, 2.2, 2.2, 0.55, ang=0.72, ow=0.44)
    bk = p.rrect(12.0, 11.65, 2.2, 2.2, 0.55, ang=0.72)
    p.over(bk, p.grad([(0, '#fff8c8'), (0.3, '#ffd564'), (0.62, '#d08c28'), (0.85, '#9a641c'), (1, '#5f3b0c')], (10.4, 10.2), (13.6, 13.2)))
    p.over(p.rrect(12.0, 11.65, 0.86, 0.86, 0.24, ang=0.72) * bk, '#4b2c14', 0.6)
    p.over(p.disc(11.45, 11.1, 0.24), '#ffffff', 0.8)
    # shoulder pads
    for s in (-1, 1):
        sx = 12.0 + s * 5.55
        p.ink_disc(sx, 6.6, 1.9, 0.46, INK, 0.93)
        p.over(p.disc(sx, 6.6, 1.9), p.rgrad(sx, 6.6, 2.9, [(0, '#f4e3bd'), (0.36, '#c7ad7a'), (0.7, '#8a6e40'), (0.9, '#604a22'), (1, '#3f2f10')], fx=sx - 0.5, fy=5.9))
        p.over(p.ring(sx, 6.6, 1.45, 0.32), '#5a4420', 0.6)
        p.over(p.ring(sx, 6.6, 1.45, 0.18), '#f8e9c2', 0.55)
        p.over(p.disc(sx - 0.4, 6.2, 0.36), '#ffffff', 0.72)
        p.ink_disc(sx, 6.6, 0.42, 0.24, INK, 0.85)
        p.over(p.disc(sx, 6.6, 0.42), '#ffe39a', 0.9)
    # belt
    p.ink_rrect(12.0, 20.0, 12.2, 2.5, 0.9, ow=0.46)
    belt = p.rrect(12.0, 20.0, 12.2, 2.5, 0.9)
    p.over(belt, p.grad([(0, '#8a6436'), (0.4, '#664824'), (0.8, '#433012'), (1, '#2c1d08')], (6.2, 18.8), (17.8, 21.2)))
    p.over(stroke_mask(p, [(6.4, 19.15), (17.0, 19.15)], 0.28) * belt, '#e2c896', 0.52)
    for bx in (6.6, 17.4):
        p.ink_disc(bx, 20.0, 0.62, 0.26, INK, 0.9)
        p.over(p.disc(bx, 20.0, 0.62), p.rgrad(bx, 20.0, 1.0, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=bx - 0.18, fy=19.8))
    # belt buckle
    p.ink_rrect(12.0, 20.0, 2.5, 2.9, 0.5, ow=0.44)
    bkl = p.rrect(12.0, 20.0, 2.5, 2.9, 0.5)
    p.over(bkl, p.grad([(0, '#fff8c8'), (0.3, '#ffd564'), (0.62, '#d08c28'), (0.85, '#9a641c'), (1, '#5f3b0c')], (10.5, 18.6), (13.5, 21.4)))
    p.over(p.rrect(12.0, 20.0, 1.1, 1.4, 0.28) * bkl, '#4b2c14', 0.55)
    p.over(p.disc(11.3, 19.4, 0.26), '#ffffff', 0.8)
    # side pouches hanging on the belt
    for s in (-1, 1):
        px = 12.0 + s * 4.3
        p.ink_rrect(px, 18.4, 3.4, 4.1, 1.1, ow=0.44)
        pk = p.rrect(px, 18.4, 3.4, 4.1, 1.1)
        p.over(pk, p.grad([(0, '#d3b57e'), (0.35, '#a98a52'), (0.7, '#7b6030'), (1, '#4e3a16')], (px - 1.8, 16.4), (px + 1.8, 20.4)))
        p.over(stroke_mask(p, [(px - 1.4, 17.2), (px + 1.4, 17.2)], 0.36) * pk, '#4e3a16', 0.7)
        p.over(stroke_mask(p, [(px - 1.4, 17.55), (px + 1.4, 17.55)], 0.2) * pk, '#f2dfb4', 0.55)
        p.ink_disc(px, 18.2, 0.44, 0.26, INK, 0.85)
        p.over(p.disc(px, 18.2, 0.44), p.rgrad(px, 18.2, 0.8, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=px - 0.14, fy=18.04))
        p.over(p.disc(px - 0.14, 18.06, 0.16), '#ffffff', 0.8)
    p.over(mt * p.soft_ellipse(8.4, 8.8, 3.2, 4.0, 1.5), '#fff3cc', 0.26)
    sparkle(p, 17.4, 6.0, 0.8, '#fff3cc', 0.8)
    sparkle(p, 7.2, 13.8, 0.62, '#ffe9c8', 0.7)


def ic_plates(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.6, 1.4)
    p.glow(12.0, 12.4, 12.0, '#9cc8ff', 0.2, 1.8)
    torso = [(5.0, 6.6), (7.4, 4.6), (9.4, 4.5), (10.0, 6.9), (12.0, 8.4), (14.0, 6.9), (14.6, 4.5), (16.6, 4.6), (19.0, 6.6), (19.6, 11.4), (18.2, 15.2), (17.8, 18.4), (18.0, 21.4), (6.0, 21.4), (6.2, 18.4), (5.8, 15.2), (4.4, 11.4)]
    p.stroke(torso, 1.0, INK, 0.94, True)
    mt = p.poly(torso)
    p.over(mt, p.grad([(0.0, '#ffffff'), (0.2, '#e3ecf8'), (0.44, '#b4c6df'), (0.7, '#8296b9'), (0.88, '#586c92'), (1.0, '#394c70')], (6.2, 5.0), (17.4, 20.4)))
    # breastplate panel
    chest = [(5.6, 8.4), (9.4, 7.3), (12.0, 9.3), (14.6, 7.3), (18.4, 8.4), (18.8, 12.6), (16.8, 14.2), (12.0, 15.2), (7.2, 14.2), (5.2, 12.6)]
    p.stroke(chest, 0.9, '#33455f', 0.9, True)
    mc = p.poly(chest)
    p.over(mc, p.grad([(0.0, '#ffffff'), (0.3, '#eaf2fc'), (0.6, '#c3d3ea'), (0.85, '#8ea4c8'), (1.0, '#647ba6')], (7.0, 7.4), (16.4, 14.8)))
    p.over(mc * p.soft_ellipse(8.8, 9.4, 3.2, 2.6, 1.5), '#ffffff', 0.45)
    # chest ridge
    ridge = catmull([(12.0, 9.4), (12.0, 12.0), (12.0, 15.0)], 6)
    p.over(stroke_mask(p, ridge, 0.8) * mc, '#ffffff', 0.72)
    p.over(stroke_mask(p, [(x + 0.36, y + 0.06) for (x, y) in ridge], 0.62) * mc, '#3f567a', 0.55)
    # gold neck trim
    wire_tube(p, catmull([(9.6, 4.5), (10.0, 6.9), (12.0, 8.4), (14.0, 6.9), (14.4, 4.5)], 7), 0.5, GOLD, 0.52)
    # abdomen lames
    for (yy, col, a) in ((16.9, '#31455f', 0.5), (18.5, '#31455f', 0.5), (20.2, '#31455f', 0.5)):
        pts = catmull([(7.4, yy - 0.45), (12.0, yy + 0.5), (16.6, yy - 0.45)], 7)
        p.over(stroke_mask(p, pts, 0.9) * mt, col, a)
        p.over(stroke_mask(p, [(x, y - 0.72) for (x, y) in pts], 0.46) * mt, '#ffffff', 0.6)
    # gold belt with buckle
    p.ink_rrect(12.0, 19.9, 12.3, 2.4, 0.9, ow=0.46)
    belt = p.rrect(12.0, 19.9, 12.3, 2.4, 0.9)
    p.over(belt, p.grad([(0.0, '#fff9c4'), (0.25, '#ffd96a'), (0.5, '#e8a435'), (0.75, '#a96d1c'), (1.0, '#633a0c')], (6.0, 18.6), (18.0, 21.2)))
    p.over(stroke_mask(p, [(6.5, 19.15), (17.3, 19.15)], 0.3) * belt, '#ffffff', 0.52)
    p.ink_disc(12.0, 19.9, 1.2, 0.42, INK, 0.92)
    p.over(p.disc(12.0, 19.9, 1.2), p.rgrad(12.0, 19.9, 1.9, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.6, fy=19.5))
    p.over(p.disc(12.0, 19.9, 0.62), '#3b2410', 0.6)
    p.over(p.disc(11.74, 19.62, 0.4), '#ffe7a8', 0.9)
    p.over(p.disc(11.5, 19.4, 0.2), '#ffffff', 0.85)
    # pauldrons
    for s in (-1, 1):
        px = 12.0 + s * 6.85
        p.ink_disc(px, 7.7, 3.1, 0.52, INK, 0.94)
        pd = p.disc(px, 7.7, 3.1)
        p.over(pd, p.rgrad(px, 7.7, 4.6, [(0.0, '#ffffff'), (0.2, '#e4eefb'), (0.42, '#b4c7e3'), (0.68, '#7f94bb'), (0.86, '#52668f'), (1.0, '#333f62')], fx=px - 0.85, fy=7.7 - 0.9))
        rim = p.ring(px, 7.7, 2.45, 0.62)
        p.over(rim, p.grad([(0, '#fff9c4'), (0.3, '#ffd86a'), (0.6, '#d99a2e'), (0.85, '#9a641c'), (1, '#5f3b0c')], (px - 2.6, 5.4), (px + 2.6, 10.0)))
        p.over(rim * p.soft(px - 0.8, 6.2, 1.8, 1.5), '#ffffff', 0.6)
        for k in range(4):
            a = k * math.pi / 2 + 0.6
            rx2, ry2 = px + 1.72 * math.cos(a), 7.7 + 1.72 * math.sin(a)
            p.ink_disc(rx2, ry2, 0.42, 0.24, INK, 0.85)
            p.over(p.disc(rx2, ry2, 0.42), p.rgrad(rx2, ry2, 0.75, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx2 - 0.12, fy=ry2 - 0.14))
            p.over(p.disc(rx2 - 0.12, ry2 - 0.13, 0.14), '#ffffff', 0.8)
        p.over(p.disc(px - 1.2, 6.6, 0.6), '#ffffff', 0.72)
    # rivets along the chest panel edges
    for (rx, ry) in ((7.2, 10.2), (9.0, 8.6), (15.0, 8.6), (16.8, 10.2), (7.6, 13.0), (16.4, 13.0), (12.0, 13.9)):
        p.ink_disc(rx, ry, 0.46, 0.24, INK, 0.85)
        p.over(p.disc(rx, ry, 0.46), p.rgrad(rx, ry, 0.8, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx - 0.14, fy=ry - 0.16))
        p.over(p.disc(rx - 0.14, ry - 0.15, 0.16), '#ffffff', 0.8)
    sparkle(p, 17.6, 5.4, 0.9, '#ffffff', 0.88)
    sparkle(p, 7.4, 15.6, 0.66, '#e8f4ff', 0.7)
    sparkle(p, 14.6, 16.0, 0.6, '#fff6d0', 0.65)


def ic_exo(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.6, 1.4)
    p.glow(12.0, 12.4, 12.4, '#4fd8ff', 0.4, 1.8)
    torso = [(4.6, 6.4), (7.2, 4.4), (9.2, 4.6), (9.8, 7.0), (12.0, 8.6), (14.2, 7.0), (14.8, 4.6), (16.8, 4.4), (19.4, 6.4), (19.9, 11.4), (18.5, 15.2), (18.0, 18.6), (18.2, 21.4), (5.8, 21.4), (6.0, 18.6), (5.5, 15.2), (4.1, 11.4)]
    p.stroke(torso, 1.0, INK, 0.94, True)
    mt = p.poly(torso)
    p.over(mt, p.grad([(0.0, '#f0faff'), (0.2, '#b9d8f4'), (0.44, '#7498d2'), (0.68, '#4866ae'), (0.86, '#2c4286'), (1.0, '#1a2860')], (6.0, 4.8), (17.4, 20.4)))
    # shoulder pauldrons with glowing cyan rims
    for s in (-1, 1):
        px = 12.0 + s * 6.7
        p.ink_disc(px, 7.6, 2.9, 0.52, INK, 0.94)
        pd = p.disc(px, 7.6, 2.9)
        p.over(pd, p.rgrad(px, 7.6, 4.4, [(0.0, '#eefaff'), (0.2, '#b9d8f4'), (0.42, '#7498d2'), (0.68, '#4866ae'), (0.86, '#2c4286'), (1.0, '#182252')], fx=px - 0.8, fy=7.6 - 0.9))
        p.add(pd * p.ring(px, 7.6, 2.25, 0.56), '#5fe0ff', 0.55)
        rim = p.ring(px, 7.6, 2.25, 0.5)
        p.over(rim, p.grad([(0, '#ffffff'), (0.3, '#8ff0ff'), (0.62, '#35b8e8'), (0.85, '#1c7ac4'), (1, '#123c78')], (px - 2.4, 5.3), (px + 2.4, 9.9)))
        p.over(rim * p.soft(px - 0.8, 6.1, 1.7, 1.5), '#ffffff', 0.6)
        p.ink_disc(px, 7.6, 0.72, 0.28, INK, 0.9)
        p.over(p.disc(px, 7.6, 0.72), p.rgrad(px, 7.6, 1.1, [(0, '#ffffff'), (0.4, '#a8f2ff'), (0.8, '#3bb8e8'), (1, '#1b64b4')], fx=px - 0.22, fy=7.6 - 0.24))
        p.over(p.disc(px - 0.24, 7.36, 0.24), '#ffffff', 0.9)
    # collar with cyan trim
    wire_tube(p, catmull([(9.6, 4.4), (10.0, 6.8), (12.0, 8.4), (14.0, 6.8), (14.4, 4.4)], 7), 0.5, SILVER, 0.52)
    p.stroke(catmull([(9.9, 4.8), (10.3, 6.8), (12.0, 8.2), (13.7, 6.8), (14.1, 4.8)], 6), 0.36, '#5fe0ff', 0.9)
    # chest plate seams and energy conduits
    chest = [(5.6, 8.6), (9.6, 7.5), (12.0, 9.5), (14.4, 7.5), (18.4, 8.6), (18.8, 12.6), (16.8, 14.4), (12.0, 15.4), (7.2, 14.4), (5.2, 12.6)]
    p.stroke(chest, 0.9, '#1c2f60', 0.88, True)
    mc = p.poly(chest)
    p.over(mc, p.grad([(0.0, '#f4fbff'), (0.26, '#cfe4f8'), (0.55, '#93b2e2'), (0.82, '#5874ba'), (1.0, '#35488e')], (6.8, 7.6), (17.0, 14.8)))
    p.over(mc * p.soft_ellipse(8.6, 9.4, 3.0, 2.4, 1.5), '#ffffff', 0.4)
    for pts in ([(7.0, 12.4), (9.2, 12.2), (9.6, 10.4)], [(17.0, 12.4), (14.8, 12.2), (14.4, 10.4)], [(7.0, 15.8), (10.2, 16.8), (12.0, 15.4)], [(17.0, 15.8), (13.8, 16.8), (12.0, 15.4)]):
        neon(p, catmull(pts, 5), 0.4, '#7fe8ff', '#ffffff', glow='#4fd8ff', alpha=0.9)
    # abdomen plates with cyan seams
    for (yy, col) in ((17.6, '#1c3060'), (19.4, '#1c3060'), (21.0, '#1c3060')):
        pts = catmull([(7.6, yy - 0.4), (12.0, yy + 0.5), (16.4, yy - 0.4)], 6)
        p.over(stroke_mask(p, pts, 0.86) * mt, col, 0.6)
        p.over(stroke_mask(p, [(x, y - 0.6) for (x, y) in pts], 0.4) * mt, '#9fe8ff', 0.55)
    # glowing reactor core in the chest
    cx1, cy1 = 12.0, 12.0
    p.add(p.soft(cx1, cy1, 6.4, 1.6), '#5fe0ff', 0.5)
    p.ink_disc(cx1, cy1, 2.15, 0.5, INK, 0.94)
    p.over(p.disc(cx1, cy1, 2.15), p.rgrad(cx1, cy1, 3.4, [(0, '#ffffff'), (0.3, '#fff3c0'), (0.55, '#ffd05a'), (0.8, '#e08a22'), (1.0, '#8a4a0a')], fx=cx1 - 0.5, fy=cy1 - 0.55))
    p.over(p.disc(cx1, cy1, 1.72), '#1c3060', 0.82)
    p.add(p.disc(cx1, cy1, 1.6), '#5fe0ff', 0.9)
    p.over(p.disc(cx1, cy1, 1.5), p.rgrad(cx1, cy1, 2.3, [(0, '#ffffff'), (0.22, '#d6fbff'), (0.48, '#7ce8ff'), (0.74, '#2fa8e8'), (1.0, '#1550b0')], fx=cx1 - 0.3, fy=cy1 - 0.34))
    p.over(p.disc(cx1 - 0.06, cy1 - 0.06, 0.84), '#ffffff', 0.9)
    for k in range(6):
        a = k * math.pi / 3 + 0.3
        ex, ey = cx1 + 1.98 * math.cos(a), cy1 + 1.98 * math.sin(a)
        p.over(p.disc(ex, ey, 0.3), '#c8f8ff', 0.92)
        p.add(p.soft(ex, ey, 0.85, 1.5), '#6fe8ff', 0.55)
    # belt with cyan strip and buckle
    p.ink_rrect(12.0, 19.9, 12.2, 2.3, 0.9, ow=0.46)
    belt = p.rrect(12.0, 19.9, 12.2, 2.3, 0.9)
    p.over(belt, p.grad([(0.0, '#d8e8fa'), (0.25, '#9eb6da'), (0.55, '#5c74a8'), (0.8, '#36467e'), (1.0, '#1d2752')], (6.0, 18.7), (18.0, 21.1)))
    p.stroke([(6.6, 19.35), (17.4, 19.35)], 0.26, '#7fe8ff', 0.85)
    p.ink_disc(12.0, 19.9, 1.18, 0.4, INK, 0.92)
    p.over(p.disc(12.0, 19.9, 1.18), p.rgrad(12.0, 19.9, 1.85, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.6, fy=19.5))
    p.over(p.disc(12.0, 19.9, 0.66), '#123a78', 0.6)
    p.add(p.disc(12.0, 19.9, 0.52), '#4fd8ff', 0.85)
    p.over(p.disc(11.8, 19.72, 0.36), '#ffffff', 0.85)
    sparkle(p, 17.4, 5.4, 0.92, '#ffffff', 0.9)
    sparkle(p, 7.6, 16.4, 0.66, '#b8f4ff', 0.75)
    sparkle(p, 15.6, 17.0, 0.6, '#e0fbff', 0.7)


def ic_titan(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.6, 8.2, 1.5)
    p.glow(12.0, 12.6, 12.6, '#ff9a4a', 0.32, 1.8)
    torso = [(3.8, 6.8), (6.4, 4.2), (9.4, 4.3), (10.0, 6.8), (12.0, 8.4), (14.0, 6.8), (14.6, 4.3), (17.6, 4.2), (20.2, 6.8), (20.6, 11.6), (19.0, 15.4), (18.4, 18.6), (18.6, 21.6), (5.4, 21.6), (5.6, 18.6), (5.0, 15.4), (3.4, 11.6)]
    p.stroke(torso, 1.0, INK, 0.94, True)
    mt = p.poly(torso)
    p.over(mt, p.grad([(0.0, '#e9f0fb'), (0.2, '#bccbe2'), (0.44, '#8899b8'), (0.68, '#5c6e94'), (0.86, '#3b4a6e'), (1.0, '#242f4c')], (5.2, 4.6), (18.4, 21.0)))
    # shoulder crest fins (gold)
    for s in (-1, 1):
        fx2 = 12.0 + s * 8.5
        fin = [(fx2 - s * 1.0, 4.6), (fx2 + s * 1.7, 1.8), (fx2 + s * 2.4, 3.6), (fx2 + s * 1.4, 6.2)]
        p.stroke(fin, 0.9, INK, 0.93, True)
        mf = p.poly(fin)
        p.over(mf, p.grad([(0, '#fff8c8'), (0.3, '#ffd564'), (0.62, '#d08c28'), (0.85, '#9a641c'), (1, '#5f3b0c')], (fx2 - 1.4, 2.0), (fx2 + 1.6, 6.0)))
        p.over(stroke_mask(p, [(fx2 - s * 0.5, 5.2), (fx2 + s * 1.6, 2.4)], 0.44) * mf, '#ffffff', 0.6)
    # massive gold-trimmed pauldrons
    for s in (-1, 1):
        px = 12.0 + s * 7.35
        p.ink_disc(px, 8.1, 3.5, 0.54, INK, 0.94)
        pd = p.disc(px, 8.1, 3.5)
        p.over(pd, p.rgrad(px, 8.1, 5.2, [(0.0, '#e2ebf8'), (0.2, '#b4c2dc'), (0.42, '#8192b2'), (0.68, '#54648a'), (0.86, '#364268'), (1.0, '#222c48')], fx=px - 0.95, fy=8.1 - 1.0))
        rim = p.ring(px, 8.1, 2.72, 0.85)
        p.over(rim, p.grad([(0, '#fff9c4'), (0.28, '#ffd96a'), (0.52, '#e8a435'), (0.78, '#a96d1c'), (1, '#633a0c')], (px - 3.0, 5.2), (px + 3.0, 10.8)))
        p.over(rim * p.soft(px - 0.9, 6.3, 2.2, 1.5), '#ffffff', 0.6)
        # crimson gem set into each pauldron
        gem(p, px, 8.1, 1.1, CRIMSON, facets=5, ang=0.4, ink_w=0.36, glint=False)
        p.over(p.disc(px - 0.34, 7.76, 0.32), '#ffffff', 0.88)
        p.add(p.soft(px, 8.1, 1.9, 1.5), '#ff5a3c', 0.4)
    # gold neck trim
    wire_tube(p, catmull([(9.6, 4.3), (10.0, 6.8), (12.0, 8.4), (14.0, 6.8), (14.4, 4.3)], 7), 0.62, GOLD, 0.54)
    # chest plate panels with gold seams
    chest = [(5.6, 8.8), (9.6, 7.6), (12.0, 9.6), (14.4, 7.6), (18.4, 8.8), (18.8, 12.8), (16.8, 14.6), (12.0, 15.6), (7.2, 14.6), (5.2, 12.8)]
    p.stroke(chest, 0.86, '#1f2c48', 0.9, True)
    mc = p.poly(chest)
    p.over(mc, p.grad([(0.0, '#e8f0fb'), (0.28, '#bccae2'), (0.56, '#8596b6'), (0.82, '#586a90'), (1.0, '#34416a')], (6.8, 7.8), (17.0, 15.0)))
    p.over(mc * p.soft_ellipse(8.4, 9.4, 3.0, 2.4, 1.5), '#ffffff', 0.35)
    # gold trim edging on the chest panel
    p.stroke(catmull([(7.2, 14.4), (9.6, 13.6), (12.0, 15.4), (14.4, 13.6), (16.8, 14.4)], 6), 0.44, '#ffe27a', 0.88)
    # glowing crimson chest heart with gold bezel
    hx, hy = 12.0, 12.1
    p.add(p.soft(hx, hy, 5.6, 1.6), '#ff7a3a', 0.48)
    p.ink_disc(hx, hy, 2.5, 0.5, INK, 0.94)
    bez = p.disc(hx, hy, 2.5)
    p.over(bez, p.rgrad(hx, hy, 4.0, [(0, '#fff9c4'), (0.28, '#ffd96a'), (0.52, '#e8a435'), (0.78, '#a96d1c'), (1, '#633a0c')], fx=hx - 0.6, fy=hy - 0.65))
    p.over(bez * p.ring(hx, hy, 2.16, 0.34), '#3a2408', 0.6)
    p.over(p.disc(hx, hy, 1.9), '#2a1006', 0.9)
    p.add(p.disc(hx, hy, 1.86), '#ff5a2c', 0.9)
    p.over(p.disc(hx, hy, 1.72), p.rgrad(hx, hy, 2.5, [(0.0, '#ffe9c8'), (0.18, '#ffc8a0'), (0.38, '#ff8a5f'), (0.62, '#f15d33'), (0.82, '#bd3a1f'), (1.0, '#7a1c0e')], fx=hx - 0.4, fy=hy - 0.45))
    p.over(p.disc(hx - 0.14, hy - 0.14, 0.9), '#fff6e8', 0.72)
    p.over(p.disc(hx - 0.5, hy - 0.56, 0.46), '#ffffff', 0.88)
    # abdomen plates with gold seam accents
    for (yy, col) in ((17.4, '#1c2946'), (19.2, '#1c2946'), (21.0, '#1c2946')):
        pts = catmull([(7.4, yy - 0.4), (12.0, yy + 0.5), (16.6, yy - 0.4)], 6)
        p.over(stroke_mask(p, pts, 0.9) * mt, col, 0.72)
        p.over(stroke_mask(p, [(x, y - 0.66) for (x, y) in pts], 0.4) * mt, '#ffd870', 0.62)
    # gold belt with crimson buckle gem
    p.ink_rrect(12.0, 19.95, 12.6, 2.5, 0.9, ow=0.5)
    belt = p.rrect(12.0, 19.95, 12.6, 2.5, 0.9)
    p.over(belt, p.grad([(0.0, '#fff9c4'), (0.25, '#ffd96a'), (0.5, '#e8a435'), (0.75, '#a96d1c'), (1.0, '#633a0c')], (5.8, 18.5), (18.2, 21.3)))
    p.over(stroke_mask(p, [(6.4, 19.2), (17.4, 19.2)], 0.34) * belt, '#ffffff', 0.55)
    p.ink_disc(12.0, 19.95, 1.35, 0.44, INK, 0.94)
    p.over(p.disc(12.0, 19.95, 1.35), p.rgrad(12.0, 19.95, 2.1, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.6, fy=19.55))
    gem(p, 12.0, 19.95, 0.86, CRIMSON, facets=5, ang=0.4, ink_w=0.34, glint=False)
    p.over(p.disc(11.78, 19.72, 0.26), '#ffffff', 0.85)
    # rivets
    for (rx, ry) in ((7.4, 10.4), (9.2, 8.8), (14.8, 8.8), (16.6, 10.4), (7.8, 13.2), (16.2, 13.2)):
        p.ink_disc(rx, ry, 0.44, 0.24, INK, 0.85)
        p.over(p.disc(rx, ry, 0.44), p.rgrad(rx, ry, 0.78, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=rx - 0.12, fy=ry - 0.14))
        p.over(p.disc(rx - 0.12, ry - 0.13, 0.16), '#ffffff', 0.85)
    sparkle(p, 16.6, 4.6, 0.92, '#fff6d0', 0.9)
    sparkle(p, 6.0, 12.6, 0.68, '#ffe9b0', 0.75)
    sparkle(p, 15.2, 17.6, 0.62, '#ffffff', 0.72)


def ic_helm(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.4, 1.4)
    p.glow(12.0, 10.0, 11.2, '#9cc8ff', 0.22, 1.8)
    # crimson plume sweeping up-right
    plume = [(12.0, 3.4), (13.0, 2.2), (14.8, 1.2), (17.2, 0.9), (18.8, 1.9), (17.6, 2.5), (15.9, 2.9), (14.6, 3.9), (13.6, 4.3)]
    p.stroke(plume, 0.86, INK, 0.93, True)
    mp = p.poly(plume)
    p.over(mp, p.grad([(0.0, '#ffd2c4'), (0.24, '#ff9a82'), (0.5, '#f15a4c'), (0.74, '#c8322c'), (1.0, '#8a1f24')], (13.4, 1.2), (17.8, 3.9)))
    for pts in ([(13.2, 2.6), (15.6, 1.5), (17.6, 1.4)], [(13.8, 3.3), (15.4, 2.4), (17.0, 2.2)]):
        p.over(stroke_mask(p, pts, 0.4) * mp, '#7a1418', 0.6)
        p.over(stroke_mask(p, [(x - 0.2, y - 0.18) for (x, y) in pts], 0.26) * mp, '#ffb0a0', 0.7)
    p.over(mp * p.soft_ellipse(14.6, 1.8, 1.8, 0.9, 1.4), '#fff0e4', 0.45)
    # helm dome with cheek plates
    helm = [(12.0, 3.1), (15.6, 4.0), (18.3, 6.7), (19.2, 10.6), (18.6, 15.2), (17.4, 19.8), (16.2, 20.8), (14.7, 20.5), (14.5, 15.4), (9.5, 15.4), (9.3, 20.5), (7.8, 20.8), (6.6, 19.8), (5.4, 15.2), (4.8, 10.6), (5.7, 6.7), (8.4, 4.0)]
    p.stroke(helm, 1.0, INK, 0.94, True)
    mh = p.poly(helm)
    p.over(mh, p.grad([(0.0, '#ffffff'), (0.2, '#e3ecf8'), (0.44, '#b4c6df'), (0.7, '#8296b9'), (0.88, '#586c92'), (1.0, '#394c70')], (6.2, 4.2), (17.6, 20.4)))
    # cheek plates darker
    p.over(mh * p.soft_ellipse(7.8, 18.4, 2.4, 3.2, 1.4), '#2e3e5c', 0.36)
    p.over(mh * p.soft_ellipse(16.2, 18.4, 2.4, 3.2, 1.4), '#2e3e5c', 0.36)
    p.over(stroke_mask(p, [(8.4, 15.9), (8.4, 20.3)], 0.4) * mh, '#33455f', 0.6)
    p.over(stroke_mask(p, [(15.6, 15.9), (15.6, 20.3)], 0.4) * mh, '#33455f', 0.6)
    p.over(stroke_mask(p, [(5.8, 10.4), (6.4, 14.6), (7.6, 18.8)], 0.46) * mh, '#ffffff', 0.55)
    # crown gem
    gem(p, 12.0, 5.1, 1.02, CYAN, facets=6, ang=0.3, ink_w=0.38, glint=False)
    p.over(p.disc(11.78, 4.86, 0.3), '#ffffff', 0.9)
    # gold ridge and brow band
    wire_tube(p, [(12.0, 3.4), (12.0, 8.4)], 0.46, GOLD, 0.5)
    wire_tube(p, catmull([(5.5, 10.3), (8.4, 8.9), (12.0, 9.7), (15.6, 8.9), (18.5, 10.3)], 8), 0.54, GOLD, 0.5)
    p.over(stroke_mask(p, catmull([(7.6, 9.7), (9.4, 9.2), (10.4, 9.4)], 5), 0.3), '#ffffff', 0.6)
    # visor slit
    p.ink_rrect(12.0, 12.5, 8.2, 1.9, 0.94, ow=0.44)
    visor = p.rrect(12.0, 12.5, 8.2, 1.9, 0.94)
    p.over(visor, p.grad([(0, '#26344f'), (0.4, '#131d30'), (0.8, '#0a0f1c'), (1, '#05080f')], (8.0, 11.6), (16.0, 13.4)))
    for ex in (9.9, 14.1):
        p.add(p.soft(ex, 12.5, 1.5, 1.5), '#5fd0ff', 0.5)
        p.over(p.disc(ex, 12.5, 0.46), '#c8f4ff', 0.96)
        p.over(p.disc(ex - 0.1, 12.4, 0.22), '#ffffff', 0.95)
    p.over(stroke_mask(p, [(8.4, 11.75), (15.6, 11.75)], 0.22) * visor, '#8fa8cc', 0.6)
    # gold rim trim along the cheek bottoms
    for pts in ([(17.4, 19.7), (16.2, 20.7), (14.9, 20.4)], [(6.6, 19.7), (7.8, 20.7), (9.1, 20.4)]):
        wire_tube(p, pts, 0.42, GOLD, 0.48)
    # rivets on brow
    for (rx, ry) in ((7.4, 9.6), (16.6, 9.6), (10.2, 9.1), (13.8, 9.1)):
        p.ink_disc(rx, ry, 0.4, 0.22, INK, 0.82)
        p.over(p.disc(rx, ry, 0.4), p.rgrad(rx, ry, 0.72, [(0, '#ffffff'), (0.45, '#ffd970'), (1, '#8a5412')], fx=rx - 0.12, fy=ry - 0.14))
        p.over(p.disc(rx - 0.12, ry - 0.13, 0.14), '#ffffff', 0.85)
    # dome sheen and sparkles
    p.over(mh * p.soft_ellipse(9.2, 6.6, 2.6, 2.6, 1.5), '#ffffff', 0.5)
    sparkle(p, 8.6, 5.6, 0.86, '#ffffff', 0.88)
    sparkle(p, 17.6, 7.4, 0.66, '#e0f4ff', 0.72)
    sparkle(p, 6.2, 15.6, 0.6, '#fff6d0', 0.66)


def ic_hood(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.6, 1.4)
    p.glow(12.0, 10.0, 11.4, '#b07cf0', 0.26, 1.8)
    hood = [(5.4, 21.2), (4.4, 17.2), (4.8, 12.4), (5.8, 7.6), (8.4, 3.4), (12.6, 1.2), (15.8, 2.8), (17.8, 6.0), (18.6, 10.2), (19.2, 14.6), (19.0, 21.2)]
    p.stroke(hood, 1.0, INK, 0.94, True)
    mh = p.poly(hood)
    p.over(mh, p.grad([(0.0, '#f2e6ff'), (0.22, '#cfb2f4'), (0.48, '#a584de'), (0.72, '#7c5abb'), (0.88, '#573c8c'), (1.0, '#38265f')], (7.0, 2.8), (17.4, 20.4)))
    # cloth folds on the hood
    for pts, col, a in (
        ([(6.6, 20.6), (5.8, 16.2), (6.2, 11.4), (7.4, 7.0), (9.2, 4.0)], '#3a2560', 0.5),
        ([(7.0, 20.4), (6.4, 16.4), (6.8, 11.8), (7.8, 7.6)], '#f0e0ff', 0.5),
        ([(17.6, 20.6), (18.4, 16.2), (17.8, 11.2), (16.6, 6.8), (14.8, 3.6)], '#2c1c50', 0.42),
        ([(12.8, 1.8), (13.0, 4.6), (12.9, 6.8)], '#3a2560', 0.45),
        ([(11.2, 1.8), (10.6, 4.4), (10.2, 6.0)], '#f4e8ff', 0.5),
    ):
        p.over(stroke_mask(p, pts, 0.66) * mh, col, a)
    # face opening: dark oval interior with a cloth rim
    fx1, fy1 = 12.2, 12.3
    p.ink_ellipse(fx1, fy1, 4.5, 5.4, 0.5, INK, 0.94)
    op = ell_mask(p, fx1, fy1, 4.5, 5.4, 0.0)
    p.over(op, p.rgrad(fx1, fy1, 5.8, [(0, '#3a2a60'), (0.3, '#221540'), (0.62, '#130c28'), (0.85, '#0a0618'), (1.0, '#050310')], fx=fx1 - 0.5, fy=fy1 - 0.8), 0.97)
    # inner rim of the hood opening
    rim = ering(p, fx1, fy1, 5.2, 6.1, 0.9, 0.0) * mh
    p.over(rim, p.grad([(0, '#f0dcff'), (0.35, '#c9aef2'), (0.7, '#8e6fcb'), (0.92, '#5e449e'), (1, '#3c2a6c')], (fx1 - 5.6, fy1 - 5.4), (fx1 + 4.6, fy1 + 6.4)))
    p.over(ering(p, fx1, fy1, 5.2, 6.1, 0.86, 0.0) * p.soft(fx1 - 1.6, fy1 - 2.6, 3.4, 1.4) * mh, '#ffffff', 0.5)
    # glowing eyes in the shadow
    for ex in (10.35, 14.05):
        p.add(p.soft(ex, 12.1, 1.5, 1.5), '#5fd8ff', 0.5)
        p.over(ell_mask(p, ex, 12.1, 0.62, 0.44, -0.2), '#c8f6ff', 0.95)
        p.over(p.disc(ex - 0.12, 12.0, 0.2), '#ffffff', 0.95)
    # shoulder drape mantle at the bottom
    drape = [(4.4, 19.2), (7.6, 18.2), (12.0, 18.8), (16.4, 18.2), (19.6, 19.2), (19.0, 21.6), (5.0, 21.6)]
    p.stroke(drape, 0.9, INK, 0.93, True)
    md = p.poly(drape)
    p.over(md, p.grad([(0.0, '#d9c0f8'), (0.3, '#b094e4'), (0.62, '#8462c2'), (0.85, '#5e429c'), (1.0, '#3f2c74')], (7.0, 17.8), (17.0, 21.6)))
    p.over(stroke_mask(p, [(6.4, 19.4), (6.2, 20.6)], 0.42) * md, '#3c2a6c', 0.5)
    p.over(stroke_mask(p, [(17.6, 19.4), (17.8, 20.6)], 0.42) * md, '#3c2a6c', 0.5)
    p.stroke(catmull([(4.9, 21.0), (8.0, 20.1), (12.0, 20.5), (16.0, 20.1), (19.1, 21.0)], 7), 0.44, '#ffe27a', 0.9)
    # gold collar clasp
    p.ink_disc(12.0, 20.2, 1.16, 0.4, INK, 0.93)
    p.over(p.disc(12.0, 20.2, 1.16), p.rgrad(12.0, 20.2, 1.85, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.6, fy=19.8))
    gem(p, 12.0, 20.2, 0.62, CYAN, facets=5, ang=0.3, ink_w=0.28, glint=False)
    p.over(p.disc(11.84, 20.02, 0.2), '#ffffff', 0.9)
    sparkle(p, 16.6, 3.6, 0.86, '#ffffff', 0.86)
    sparkle(p, 6.4, 6.0, 0.66, '#f0dcff', 0.72)
    sparkle(p, 17.4, 12.2, 0.6, '#ffe9b0', 0.68)


def ic_robe(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.8, 8.6, 1.5)
    p.glow(12.0, 12.4, 11.8, '#8a6ae8', 0.24, 1.8)
    robe = [(8.4, 4.4), (10.0, 4.1), (12.0, 5.7), (14.0, 4.1), (15.6, 4.4), (17.2, 5.6), (19.4, 8.6), (21.4, 13.8), (21.6, 18.2), (21.2, 21.8), (2.8, 21.8), (2.4, 18.2), (2.6, 13.8), (4.6, 8.6), (6.8, 5.6)]
    p.stroke(robe, 1.0, INK, 0.94, True)
    mr = p.poly(robe)
    p.over(mr, p.grad([(0.0, '#ece0ff'), (0.2, '#c2a4ee'), (0.44, '#9473d4'), (0.68, '#6b4bb2'), (0.86, '#483086'), (1.0, '#2e1f5c')], (6.4, 4.2), (17.6, 21.6)))
    # robe folds
    for pts, col, a in (
        ([(8.6, 6.2), (7.2, 12.4), (5.8, 17.2), (5.2, 21.4)], '#2e1f5c', 0.46),
        ([(8.6, 6.2), (7.2, 12.4), (5.8, 17.2), (5.2, 21.4)], '#f0e2ff', 0.4),
        ([(15.4, 6.2), (16.8, 12.4), (18.2, 17.2), (18.8, 21.4)], '#261750', 0.42),
        ([(12.0, 8.6), (12.2, 14.0), (11.8, 18.0), (12.0, 21.4)], '#2e1f5c', 0.42),
        ([(9.6, 8.8), (9.0, 13.0), (8.6, 17.4), (8.8, 21.4)], '#2e1f5c', 0.32),
    ):
        p.over(stroke_mask(p, pts, 0.68) * mr, col, a)
        if col == '#2e1f5c':
            p.over(stroke_mask(p, [(x - 0.36, y - 0.2) for (x, y) in pts], 0.4) * mr, '#d4b8f8', 0.34)
    # sleeves: darker underside shading
    p.over(mr * p.soft_ellipse(4.4, 16.6, 2.6, 4.4, 1.4), '#1f1444', 0.34)
    p.over(mr * p.soft_ellipse(19.6, 16.6, 2.6, 4.4, 1.4), '#1f1444', 0.34)
    # hem trim at the bottom
    hem = [(3.0, 20.2), (7.4, 19.7), (12.0, 20.1), (16.6, 19.7), (21.0, 20.2), (21.2, 21.8), (2.8, 21.8)]
    p.stroke(hem, 0.8, INK, 0.9, True)
    mhem = p.poly(hem)
    p.over(mhem, p.grad([(0.0, '#fff3b0'), (0.28, '#ffd45c'), (0.6, '#e59a2c'), (0.84, '#a9681c'), (1.0, '#66400c')], (6.0, 19.4), (18.0, 21.8)))
    p.over(stroke_mask(p, [(4.2, 20.6), (19.8, 20.6)], 0.36) * mhem, '#ffffff', 0.46)
    for k in range(7):
        gx = 4.8 + k * 2.4
        p.over(p.disc(gx, 20.95, 0.34) * mhem, '#7a4a10', 0.72)
    # collar V trim
    collar = [(8.6, 4.0), (10.0, 4.1), (12.0, 6.3), (14.0, 4.1), (15.4, 4.0), (15.0, 5.8), (12.0, 8.6), (9.0, 5.8)]
    p.stroke(collar, 0.86, INK, 0.9, True)
    mc0 = p.poly(collar)
    p.over(mc0, p.grad([(0.0, '#fff3b0'), (0.28, '#ffd45c'), (0.6, '#e59a2c'), (0.84, '#a9681c'), (1.0, '#66400c')], (8.6, 4.0), (15.4, 8.2)))
    p.over(stroke_mask(p, [(9.6, 4.4), (12.0, 7.4)], 0.36) * mc0, '#ffffff', 0.5)
    # star embroidery on the chest
    for (sx, sy, rr) in ((9.6, 12.0, 1.5), (14.5, 13.4, 1.25)):
        star = []
        for i in range(10):
            a = i * math.pi / 5 - math.pi / 2
            r2 = rr if i % 2 == 0 else rr * 0.42
            star.append((sx + r2 * math.cos(a), sy + r2 * math.sin(a)))
        p.stroke(star, 0.66, INK, 0.84, True)
        p.over(p.poly(star), p.grad([(0, '#ffffff'), (0.4, '#fff0b8'), (0.7, '#ffcf5a'), (1, '#e08a22')], (sx - rr, sy - rr), (sx + rr, sy + rr)), 0.96)
        p.add(p.soft(sx, sy, rr * 1.8, 1.5), '#ffe08a', 0.35)
    # gold rope belt sash
    wire_tube(p, catmull([(5.4, 15.2), (8.4, 16.0), (12.0, 16.3), (15.6, 16.0), (18.6, 15.2)], 8), 0.66, GOLD, 0.56)
    # sash knot hanging down
    knot = [(12.6, 16.4), (14.4, 16.4), (14.9, 19.2), (14.1, 21.2), (13.2, 20.6), (12.2, 21.4), (11.6, 19.4)]
    p.stroke(knot, 0.72, INK, 0.9, True)
    mk = p.poly(knot)
    p.over(mk, p.grad([(0.0, '#fff9c4'), (0.3, '#ffd96a'), (0.6, '#e8a435'), (0.84, '#a96d1c'), (1.0, '#633a0c')], (12.0, 16.4), (14.8, 21.2)))
    p.over(stroke_mask(p, [(12.9, 17.0), (13.0, 20.4)], 0.4) * mk, '#7a4a10', 0.6)
    p.over(stroke_mask(p, [(13.4, 16.8), (13.5, 20.0)], 0.26) * mk, '#ffffff', 0.62)
    p.ink_disc(13.0, 16.2, 1.1, 0.4, INK, 0.92)
    p.over(p.disc(13.0, 16.2, 1.1), p.rgrad(13.0, 16.2, 1.75, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=12.6, fy=15.8))
    p.over(p.disc(12.7, 15.9, 0.3), '#ffffff', 0.8)
    sparkle(p, 17.6, 6.4, 0.9, '#ffffff', 0.86)
    sparkle(p, 6.4, 10.2, 0.7, '#e0c8ff', 0.74)
    sparkle(p, 17.2, 17.2, 0.62, '#fff6d0', 0.68)


def ic_cape(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.8, 8.0, 1.4)
    p.glow(12.0, 12.4, 11.6, '#ff8a6a', 0.22, 1.8)
    cape = [(7.6, 4.4), (12.0, 5.6), (16.4, 4.4), (18.6, 5.6), (20.0, 8.4), (21.4, 13.0), (22.0, 17.4), (21.4, 20.2), (20.2, 22.4), (17.0, 21.6), (15.0, 22.4), (12.0, 21.8), (9.0, 22.4), (7.0, 21.6), (3.8, 22.4), (2.6, 20.2), (2.0, 17.4), (2.6, 13.0), (4.0, 8.4), (5.4, 5.6)]
    p.stroke(cape, 1.0, INK, 0.94, True)
    mc = p.poly(cape)
    p.over(mc, p.grad([(0.0, '#ffd2c4'), (0.2, '#ff9a82'), (0.44, '#f15a4c'), (0.68, '#c8322c'), (0.86, '#8e1e28'), (1.0, '#5e1220')], (6.6, 4.2), (17.4, 22.0)))
    # flowing folds
    for pts, col, a in (
        ([(8.6, 5.6), (7.6, 10.0), (6.2, 15.6), (5.6, 21.8)], '#5e1220', 0.46),
        ([(15.4, 5.6), (16.4, 10.0), (17.8, 15.6), (18.4, 21.8)], '#4e0e1a', 0.44),
        ([(12.0, 7.0), (11.6, 12.0), (12.0, 17.4), (11.6, 22.0)], '#5e1220', 0.4),
        ([(10.0, 7.4), (9.2, 12.2), (8.6, 17.0), (8.8, 22.0)], '#4e0e1a', 0.28),
    ):
        p.over(stroke_mask(p, pts, 0.8) * mc, col, a)
        p.over(stroke_mask(p, [(x - 0.4, y - 0.2) for (x, y) in pts], 0.44) * mc, '#ffb49c', 0.34)
    # collar band with gold clasp chain
    collar = [(7.4, 4.2), (12.0, 5.6), (16.6, 4.2), (17.0, 5.8), (12.0, 7.4), (7.0, 5.8)]
    p.stroke(collar, 0.86, INK, 0.92, True)
    mco = p.poly(collar)
    p.over(mco, p.grad([(0.0, '#fff3b0'), (0.28, '#ffd45c'), (0.6, '#e59a2c'), (0.84, '#a9681c'), (1.0, '#66400c')], (7.4, 4.2), (16.6, 7.2)))
    p.over(stroke_mask(p, [(8.4, 4.9), (12.0, 6.2), (15.6, 4.9)], 0.34) * mco, '#ffffff', 0.5)
    # gold clasps at the collar ends
    for cx2 in (7.4, 16.6):
        p.ink_disc(cx2, 5.2, 1.06, 0.38, INK, 0.92)
        p.over(p.disc(cx2, 5.2, 1.06), p.rgrad(cx2, 5.2, 1.7, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=cx2 - 0.36, fy=4.86))
        p.over(p.disc(cx2 - 0.34, 4.9, 0.3), '#ffffff', 0.78)
    # hem trim along the wavy bottom edge
    hem = [(3.9, 22.2), (7.0, 21.4), (9.0, 22.2), (12.0, 21.6), (15.0, 22.2), (17.0, 21.4), (20.1, 22.2), (20.6, 21.2), (17.0, 20.6), (15.0, 21.4), (12.0, 20.8), (9.0, 21.4), (7.0, 20.6), (3.4, 21.2)]
    p.over(p.poly(hem), p.grad([(0.0, '#fff3b0'), (0.28, '#ffd45c'), (0.6, '#e59a2c'), (0.84, '#a9681c'), (1.0, '#66400c')], (6.0, 20.4), (18.0, 22.4)), 0.9)
    p.over(stroke_mask(p, [(4.4, 21.7), (7.0, 21.0), (9.0, 21.8), (12.0, 21.2), (15.0, 21.8), (17.0, 21.0), (19.6, 21.7)], 0.32), '#ffffff', 0.5)
    sparkle(p, 17.8, 7.8, 0.9, '#ffffff', 0.86)
    sparkle(p, 6.2, 11.4, 0.7, '#ffd8c8', 0.74)
    sparkle(p, 16.8, 18.4, 0.62, '#fff6d0', 0.68)


def ic_amulet(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.6, 1.4)
    cx, cy = 12.0, 15.4
    p.glow(cx, cy, 12.2, '#6fd8ff', 0.4, 1.8)
    # chain: two curved strands meeting at the bail
    for s in (-1, 1):
        chain = catmull([(12.0 + s * 7.4, 3.4), (12.0 + s * 6.9, 6.6), (12.0 + s * 4.6, 10.4), (12.0 + s * 1.6, 13.0)], 7)
        wire_tube(p, chain, 0.72, GOLD, 0.5, hl=0.6)
        # chain link beads along the strand
        for t in np.linspace(0.08, 0.92, 6):
            idx = t * (len(chain) - 1)
            i0 = int(idx)
            fr = idx - i0
            nx2 = chain[i0][0] + (chain[min(i0 + 1, len(chain) - 1)][0] - chain[i0][0]) * fr
            ny2 = chain[i0][1] + (chain[min(i0 + 1, len(chain) - 1)][1] - chain[i0][1]) * fr
            p.ink_disc(nx2, ny2, 0.7, 0.28, INK, 0.85)
            p.over(p.disc(nx2, ny2, 0.7), p.rgrad(nx2, ny2, 1.05, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=nx2 - 0.2, fy=ny2 - 0.24))
            p.over(p.disc(nx2 - 0.2, ny2 - 0.22, 0.22), '#ffffff', 0.8)
    # bail ring
    p.ink_ring(12.0, 13.2, 1.25, 0.56, ow=0.4)
    ringm = p.ring(12.0, 13.2, 1.25, 0.56)
    p.over(ringm, p.grad([(0, '#fff9cc'), (0.3, '#ffd86a'), (0.62, '#e9a336'), (0.85, '#a2681b'), (1, '#633a0a')], (10.4, 11.6), (13.6, 14.8)))
    p.over(ringm * p.soft(11.4, 12.4, 1.1, 1.4), '#ffffff', 0.6)
    # pendant bezel with glowing gem
    p.add(p.soft(cx, cy, 6.4, 1.6), '#5fd8ff', 0.5)
    p.ink_disc(cx, cy, 3.9, 0.6, INK, 0.94)
    bez = p.disc(cx, cy, 3.9)
    p.over(bez, p.rgrad(cx, cy, 6.2, [(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], fx=cx - 0.9, fy=cy - 1.0))
    p.over(bez * p.ring(cx, cy, 3.5, 0.3), '#5c3808', 0.5)
    p.over(bez * p.soft_ellipse(cx - 1.6, cy - 1.8, 2.2, 1.6, 1.5), '#ffffff', 0.5)
    # small gold beads around the bezel
    for k in range(8):
        a = k * math.pi / 4 + 0.39
        bx2, by2 = cx + 3.28 * math.cos(a), cy + 3.28 * math.sin(a)
        p.over(p.disc(bx2, by2, 0.42) * bez, '#fff3b4', 0.95)
        p.over(p.disc(bx2 - 0.1, by2 - 0.12, 0.2) * bez, '#ffffff', 0.8)
    # gemstone in the pendant
    p.over(p.disc(cx, cy, 2.72), '#123a78', 0.92)
    gem(p, cx, cy, 2.72, CYAN, facets=6, ang=0.35, ink_w=0.0, glint=False)
    p.add(p.soft(cx, cy, 3.4, 1.5), '#7fe8ff', 0.45)
    p.over(p.disc(cx - 0.95, cy - 1.0, 0.62), '#ffffff', 0.86)
    p.over(p.disc(cx - 1.4, cy - 1.4, 0.28), '#ffffff', 0.9)
    sparkle(p, 19.6, 7.2, 0.92, '#ffffff', 0.88)
    sparkle(p, 4.4, 7.4, 0.74, '#ffe9b0', 0.76)
    sparkle(p, 19.0, 18.0, 0.7, '#d0f4ff', 0.72)


def ic_ring(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 19.8, 6.6, 1.4)
    p.glow(12.0, 11.0, 11.8, '#ffe08a', 0.32, 1.8)
    # gold band loop
    cx, cy = 12.0, 14.2
    band = band_ring(p, cx, cy, 6.1, 4.75, 1.95, ang=-0.08, pal=GOLD, ink_w=0.5, hl_a=0.72)
    p.over(stroke_mask(p, [(cx + 1.4, cy + 3.3), (cx + 4.2, cy + 2.3)], 0.5) * band, '#6a3f08', 0.5)
    p.over(stroke_mask(p, [(cx + 1.8, cy + 3.0), (cx + 4.0, cy + 2.1)], 0.26) * band, '#fff0b8', 0.6)
    # inner rim of the band
    p.over(ering(p, cx, cy, 4.72, 3.52, 0.7, -0.08), '#7c4c0e', 0.5)
    p.over(ering(p, cx, cy, 4.72, 3.52, 0.34, -0.08), '#ffd970', 0.7)
    # gold bezel set on the top of the band
    gx, gy = 12.0, 8.9
    p.add(p.soft(gx, gy, 5.2, 1.6), '#ffd27a', 0.46)
    p.ink_disc(gx, gy, 3.0, 0.54, INK, 0.94)
    bez = p.disc(gx, gy, 3.0)
    p.over(bez, p.rgrad(gx, gy, 4.8, [(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], fx=gx - 0.7, fy=gy - 0.8))
    p.over(bez * p.ring(gx, gy, 2.62, 0.32), '#5c3808', 0.6)
    p.over(bez * p.soft_ellipse(gx - 1.3, gy - 1.4, 1.7, 1.2, 1.5), '#ffffff', 0.6)
    for k in range(8):
        a = k * math.pi / 4 + 0.39
        bx2, by2 = gx + 2.42 * math.cos(a), gy + 2.42 * math.sin(a)
        p.over(p.disc(bx2, by2, 0.4) * bez, '#fff3b4', 0.95)
        p.over(p.disc(bx2 - 0.1, by2 - 0.12, 0.19) * bez, '#ffffff', 0.8)
    # crimson gem
    p.over(p.disc(gx, gy, 1.98), '#2a0c0c', 0.9)
    gem(p, gx, gy, 1.98, CRIMSON, facets=6, ang=0.36, ink_w=0.0, glint=False)
    p.add(p.soft(gx, gy, 2.8, 1.5), '#ff6a5c', 0.42)
    p.over(p.disc(gx - 0.68, gy - 0.72, 0.44), '#ffffff', 0.88)
    p.over(p.disc(gx - 1.0, gy - 1.02, 0.2), '#ffffff', 0.9)
    # small prongs flanking the gem
    for s in (-1, 1):
        wire_tube(p, [(gx + s * 2.55, gy + 1.0), (gx + s * 2.05, gy + 2.6)], 0.4, GOLD, 0.46, hl=0.62)
    sparkle(p, 19.8, 12.6, 0.9, '#ffffff', 0.86)
    sparkle(p, 4.0, 10.4, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 18.2, 18.2, 0.64, '#fff6d0', 0.68)
    sparkle(p, 9.2, 17.6, 0.56, '#ffffff', 0.66)


def ic_legs(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.8, 7.4, 1.4)
    p.glow(12.0, 12.6, 11.4, '#9cc8ff', 0.16, 1.8)
    # waistband
    waist = p.rrect(12.0, 5.4, 13.0, 3.6, 1.2)
    p.ink_rrect(12.0, 5.4, 13.0, 3.6, 1.2, ow=0.52)
    p.over(waist, p.grad([(0.0, '#ffffff'), (0.22, '#e2ecf8'), (0.5, '#b4c6df'), (0.76, '#8196b9'), (1.0, '#4e6288')], (5.4, 3.8), (18.6, 7.0)))
    p.over(stroke_mask(p, [(6.6, 4.6), (10.4, 4.2)], 0.46) * waist, '#ffffff', 0.65)
    # gold belt
    p.ink_rrect(12.0, 5.2, 12.2, 1.7, 0.75, ow=0.44)
    belt = p.rrect(12.0, 5.2, 12.2, 1.7, 0.75)
    p.over(belt, p.grad([(0.0, '#fff9c4'), (0.25, '#ffd96a'), (0.5, '#e8a435'), (0.75, '#a96d1c'), (1.0, '#633a0c')], (6.0, 4.4), (18.0, 6.1)))
    p.ink_disc(12.0, 5.2, 0.95, 0.34, INK, 0.9)
    p.over(p.disc(12.0, 5.2, 0.95), p.rgrad(12.0, 5.2, 1.5, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.7, fy=4.9))
    p.over(p.disc(11.72, 4.94, 0.28), '#ffffff', 0.8)
    # hips / upper thigh block
    hips = [(5.4, 6.6), (18.6, 6.6), (18.9, 9.6), (18.6, 11.0), (15.6, 11.4), (12.0, 10.4), (8.4, 11.4), (5.4, 11.0), (5.1, 9.6)]
    p.stroke(hips, 0.94, INK, 0.94, True)
    mh = p.poly(hips)
    p.over(mh, p.grad([(0.0, '#ffffff'), (0.22, '#e2ecf8'), (0.5, '#b4c6df'), (0.76, '#8196b9'), (1.0, '#4e6288')], (5.8, 6.4), (18.4, 11.2)))
    p.over(stroke_mask(p, [(9.2, 6.8), (9.0, 10.8)], 0.5) * mh, '#33455f', 0.66)
    p.over(stroke_mask(p, [(9.6, 6.8), (9.4, 10.6)], 0.3) * mh, '#ffffff', 0.5)
    p.over(stroke_mask(p, [(14.8, 6.8), (15.0, 10.8)], 0.5) * mh, '#33455f', 0.66)
    # legs
    for s in (-1, 1):
        lx = 12.0 + s * 3.55
        leg = [(lx - 2.55, 9.0), (lx + 2.55, 9.0), (lx + 2.85, 13.0), (lx + 2.35, 15.4), (lx + 2.7, 19.4), (lx + 2.1, 21.6), (lx - 2.1, 21.6), (lx - 2.7, 19.4), (lx - 2.35, 15.4), (lx - 2.85, 13.0)]
        p.stroke(leg, 1.0, INK, 0.94, True)
        ml = p.poly(leg)
        p.over(ml, p.grad([(0.0, '#ffffff'), (0.22, '#e4eefb'), (0.48, '#b7c9e2'), (0.72, '#859abc'), (0.88, '#5a6e93'), (1.0, '#3c4d72')], (lx - 2.6, 9.0), (lx + 2.2, 21.6)))
        # knee guard plate
        kx, ky = lx, 15.2
        p.ink_disc(kx, ky, 2.15, 0.46, INK, 0.92)
        kn = p.disc(kx, ky, 2.15)
        p.over(kn, p.rgrad(kx, ky, 3.3, [(0.0, '#ffffff'), (0.2, '#e6f0fb'), (0.44, '#b9cbe6'), (0.7, '#869dc0'), (0.88, '#576c94'), (1.0, '#36476c')], fx=kx - 0.6, fy=ky - 0.62))
        rim = p.ring(kx, ky, 1.66, 0.44)
        p.over(rim, p.grad([(0, '#fff9c4'), (0.3, '#ffd86a'), (0.62, '#e9a336'), (0.85, '#a2681b'), (1, '#633a0a')], (kx - 2.0, ky - 2.0), (kx + 2.0, ky + 2.0)))
        p.over(rim * p.soft(kx - 0.5, ky - 0.6, 1.2, 1.4), '#ffffff', 0.6)
        p.over(p.disc(kx, ky, 0.62), '#f2f7fd', 0.75)
        p.over(p.disc(kx - 0.26, ky - 0.28, 0.4), '#ffffff', 0.85)
        # shin plate ridge and rivets
        p.over(stroke_mask(p, [(lx, 17.4), (lx, 21.0)], 0.5) * ml, '#3d5278', 0.62)
        p.over(stroke_mask(p, [(lx - 0.34, 17.6), (lx - 0.34, 20.8)], 0.26) * ml, '#ffffff', 0.6)
        p.over(stroke_mask(p, [(lx - 1.7, 17.8), (lx + 1.7, 17.8)], 0.36) * ml, '#33455f', 0.6)
        p.over(stroke_mask(p, [(lx - 1.6, 19.5), (lx + 1.6, 19.5)], 0.32) * ml, '#33455f', 0.52)
        for (rx, ry) in ((lx - 1.7, 10.2), (lx + 1.7, 10.2), (lx + 1.85, 19.0), (lx - 1.85, 19.0)):
            p.ink_disc(rx, ry, 0.42, 0.22, INK, 0.82)
            p.over(p.disc(rx, ry, 0.42), p.rgrad(rx, ry, 0.74, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx - 0.12, fy=ry - 0.14))
        # gold cuff trim at the ankle
        cuff = p.rrect(lx, 20.9, 4.7, 0.9, 0.4)
        p.over(cuff, p.grad([(0, '#fff9c4'), (0.3, '#ffd86a'), (0.62, '#e9a336'), (0.85, '#a2681b'), (1, '#633a0a')], (lx - 2.4, 20.4), (lx + 2.4, 21.4)), 0.95)
    # waist sheen
    p.over(waist * p.soft_ellipse(8.4, 4.6, 2.8, 1.4, 1.4), '#ffffff', 0.55)
    sparkle(p, 17.6, 4.4, 0.9, '#ffffff', 0.86)
    sparkle(p, 6.2, 8.4, 0.7, '#e0f4ff', 0.74)
    sparkle(p, 15.0, 16.6, 0.6, '#fff6d0', 0.66)


def ic_gloves(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.4, 1.4)
    p.glow(11.2, 10.4, 11.4, '#9cc8ff', 0.22, 1.8)
    ang = -0.2
    gx, gy = 10.6, 12.6
    def T(u, v):
        return rotpt(gx, gy, ang, u, v)
    # cuff (leather with gold rim)
    p.ink_rrect(gx + 0.05, gy + 6.7, 10.4, 3.8, 1.3, ang=ang, ow=0.56)
    cuffm = p.rrect(gx + 0.05, gy + 6.7, 10.4, 3.8, 1.3, ang=ang)
    p.over(cuffm, p.grad([(0, '#e6b988'), (0.25, '#cf9a63'), (0.52, '#a2713f'), (0.76, '#7c5030'), (1, '#51311d')], T(-4.2, 4.2), T(5.4, 9.2)))
    rim = rrect_ring(p, gx + 0.05, gy + 6.7, 9.6, 3.0, 1.0, 0.46, ang=ang) * cuffm
    p.over(rim, p.grad([(0, '#fff9c4'), (0.3, '#ffd86a'), (0.62, '#e9a336'), (0.85, '#a2681b'), (1, '#633a0a')], T(-4.2, 4.0), T(4.4, 9.4)))
    p.over(stroke_mask(p, [T(-3.6, 6.0), T(3.6, 6.0)], 0.44) * cuffm, '#51311d', 0.55)
    p.over(stroke_mask(p, [T(-3.4, 5.6), T(3.4, 5.6)], 0.26) * cuffm, '#fff0cc', 0.55)
    # fingers: four tapered steel capsules fanning up
    fingers = [
        (T(-3.6, -3.0), T(-4.6, -8.3), 1.12, 0.86),
        (T(-1.3, -3.5), T(-1.6, -9.3), 1.18, 0.9),
        (T(1.0, -3.5), T(1.6, -9.0), 1.18, 0.9),
        (T(3.2, -2.8), T(4.8, -7.2), 1.05, 0.8),
    ]
    for (a, b, r0, r1) in fingers:
        p.over(p.capsule(a[0], a[1], b[0], b[1], r0 + 0.52, r1 + 0.52), INK, 0.94)
        m = p.capsule(a[0], a[1], b[0], b[1], r0, r1)
        p.over(m, p.grad([(0.0, '#ffffff'), (0.22, '#e3edf9'), (0.48, '#b5c7e2'), (0.72, '#8398bc'), (0.88, '#586d94'), (1.0, '#3b4c72')], (a[0] - r0 * 0.4, a[1]), (a[0] + r0 * 0.4, a[1] + 2)))
        p.over(m * p.soft(a[0] - r0 * 0.45, a[1] - r0 * 0.1, r0 * 1.1, 1.4), '#ffffff', 0.5)
        # finger joint plates
        for t in (0.36, 0.7):
            jx = a[0] + (b[0] - a[0]) * t
            jy = a[1] + (b[1] - a[1]) * t
            dx2 = (b[0] - a[0]) / max(1.0, math.hypot(b[0] - a[0], b[1] - a[1]))
            dy2 = (b[1] - a[1]) / max(1.0, math.hypot(b[0] - a[0], b[1] - a[1]))
            nx2, ny2 = -dy2, dx2
            p.over(stroke_mask(p, [(jx - nx2 * (r0 * 0.8), jy - ny2 * (r0 * 0.8)), (jx + nx2 * (r0 * 0.8), jy + ny2 * (r0 * 0.8))], 0.36) * m, '#3d5278', 0.6)
            p.over(stroke_mask(p, [(jx - nx2 * (r0 * 0.8) - 0.2, jy - ny2 * (r0 * 0.8) - 0.16), (jx + nx2 * (r0 * 0.8) - 0.2, jy + ny2 * (r0 * 0.8) - 0.16)], 0.2) * m, '#ffffff', 0.55)
    # thumb: shorter capsule on the right side
    ta, tb = T(3.6, -0.6), T(6.6, -2.4)
    p.over(p.capsule(ta[0], ta[1], tb[0], tb[1], 1.8, 1.52), INK, 0.94)
    tm = p.capsule(ta[0], ta[1], tb[0], tb[1], 1.28, 1.0)
    p.over(tm, p.grad([(0.0, '#ffffff'), (0.22, '#e3edf9'), (0.48, '#b5c7e2'), (0.72, '#8398bc'), (0.88, '#586d94'), (1.0, '#3b4c72')], (ta[0] - 0.6, ta[1] - 0.4), (ta[0] + 0.6, ta[1] + 1.0)))
    p.over(tm * p.soft(ta[0] - 0.4, ta[1] - 0.4, 1.4, 1.4), '#ffffff', 0.55)
    # palm plate (back of the gauntlet)
    palm = p.rrect(gx - 0.2, gy + 1.6, 8.7, 7.6, 2.6, ang=ang)
    p.ink_rrect(gx - 0.2, gy + 1.6, 8.7, 7.6, 2.6, ang=ang, ow=0.56)
    pm = p.rrect(gx - 0.2, gy + 1.6, 8.7, 7.6, 2.6, ang=ang)
    p.over(pm, p.grad([(0.0, '#ffffff'), (0.2, '#e8f2fc'), (0.46, '#bccfe8'), (0.72, '#889ec0'), (0.88, '#5b7198'), (1.0, '#3d5076')], T(-3.8, -1.6), T(4.2, 5.4)))
    p.over(pm * p.soft_ellipse(gx - 2.2, gy + 0.6, 2.8, 2.4, 1.5), '#ffffff', 0.42)
    # knuckle guard ridge across the palm
    knuck = catmull([T(-3.3, -1.4), T(-1.0, -2.2), T(1.2, -2.2), T(3.4, -1.2)], 6)
    wire_tube(p, knuck, 0.56, GOLD, 0.5, hl=0.62)
    for (u, v) in ((-2.2, -1.6), (-0.2, -2.0), (1.9, -1.8), (2.9, -1.1)):
        bx2, by2 = T(u, v - 2.2)
        p.ink_disc(bx2, by2, 0.44, 0.24, INK, 0.84)
        p.over(p.disc(bx2, by2, 0.44), p.rgrad(bx2, by2, 0.76, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=bx2 - 0.12, fy=by2 - 0.14))
        p.over(p.disc(bx2 - 0.12, by2 - 0.13, 0.15), '#ffffff', 0.85)
    # emblem disc on the back of the hand
    ex, ey = T(0.0, 1.4)
    p.ink_disc(ex, ey, 1.52, 0.4, INK, 0.9)
    p.over(p.disc(ex, ey, 1.52), p.rgrad(ex, ey, 2.3, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=ex - 0.4, fy=ey - 0.44))
    p.over(p.ring(ex, ey, 1.0, 0.34), '#5c3808', 0.62)
    p.over(p.disc(ex - 0.44, ey - 0.48, 0.38), '#ffffff', 0.8)
    p.over(p.disc(ex, ey, 0.34), '#3b2410', 0.6)
    sparkle(p, 19.4, 4.6, 0.9, '#ffffff', 0.86)
    sparkle(p, 5.4, 9.8, 0.72, '#e0f4ff', 0.74)
    sparkle(p, 16.4, 17.6, 0.62, '#fff6d0', 0.68)


def ic_boots(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.4, 1.4)
    p.glow(13.4, 16.2, 11.0, '#ffe0a8', 0.18, 1.8)
    # boot shaft + foot silhouette
    boot = [(6.4, 4.4), (13.0, 4.4), (13.2, 8.6), (13.0, 12.2), (13.6, 14.2), (17.2, 15.0), (20.2, 16.4), (21.8, 18.6), (21.2, 20.8), (17.6, 21.6), (9.6, 21.6), (8.0, 20.8), (7.2, 18.2), (6.8, 15.6), (7.4, 12.8), (6.8, 9.4)]
    p.stroke(boot, 1.0, INK, 0.94, True)
    mb = p.poly(boot)
    p.over(mb, p.grad([(0.0, '#f0c894'), (0.22, '#d59d65'), (0.46, '#aa7542'), (0.7, '#7f5230'), (0.86, '#59351c'), (1.0, '#3c2110')], (7.4, 4.6), (20.4, 21.2)))
    # ankle shading
    p.over(mb * p.soft_ellipse(9.4, 17.6, 2.2, 2.6, 1.4), '#2e1908', 0.34)
    p.over(mb * p.soft_ellipse(15.4, 18.4, 2.4, 2.0, 1.4), '#2e1908', 0.3)
    # folded cuff at the top
    cuff = [(6.2, 4.2), (13.2, 4.2), (13.6, 7.0), (12.8, 8.0), (7.0, 8.0), (6.0, 7.0)]
    p.stroke(cuff, 0.9, INK, 0.93, True)
    mc = p.poly(cuff)
    p.over(mc, p.grad([(0.0, '#fbe3b8'), (0.26, '#e4bc84'), (0.54, '#b88a55'), (0.8, '#8b5f33'), (1.0, '#643e1c')], (6.4, 4.0), (13.0, 8.2)))
    p.over(stroke_mask(p, [(7.4, 4.9), (12.4, 4.9)], 0.56) * mc, '#ffffff', 0.52)
    p.over(stroke_mask(p, [(6.8, 7.1), (12.9, 7.1)], 0.46) * mc, '#4e2e12', 0.62)
    for k in range(4):
        sx = 7.5 + k * 1.6
        p.over(stroke_mask(p, [(sx, 4.6), (sx + 0.3, 7.5)], 0.24) * mc, '#4e2e12', 0.42)
    # boot sole
    sole = [(7.0, 20.4), (9.8, 21.0), (17.6, 21.0), (21.0, 20.4), (20.6, 22.0), (9.2, 22.0), (7.6, 21.4)]
    p.over(p.poly(sole), '#1c0f06', 0.9)
    p.stroke([(7.4, 21.7), (20.4, 21.7)], 0.42, '#5c3a1c', 0.75)
    p.stroke([(7.8, 21.2), (19.8, 21.2)], 0.3, '#8a6238', 0.6)
    # toe cap plate
    toe = [(15.6, 15.0), (19.8, 15.8), (22.0, 18.0), (21.7, 20.2), (18.0, 20.6), (15.2, 19.4), (14.4, 17.2)]
    p.stroke(toe, 0.84, INK, 0.92, True)
    mt2 = p.poly(toe)
    p.over(mt2, p.grad([(0.0, '#fff3cc'), (0.25, '#f0cb8c'), (0.52, '#c6925a'), (0.78, '#946433'), (1.0, '#643e1c')], (15.6, 15.4), (21.6, 20.0)))
    p.over(stroke_mask(p, [(16.2, 15.8), (19.6, 16.6), (21.2, 18.4)], 0.6) * mt2, '#ffffff', 0.6)
    p.over(stroke_mask(p, [(16.0, 18.8), (18.2, 19.9), (20.6, 19.6)], 0.44) * mt2, '#4e2e12', 0.5)
    # stitch seam around the toe cap
    p.over(stroke_mask(p, catmull([(14.6, 17.4), (15.4, 15.2), (16.4, 14.0)], 4), 0.42) * mb, '#3c2110', 0.55)
    # heel counter
    p.over(stroke_mask(p, [(7.8, 16.4), (8.0, 19.4), (8.8, 20.4)], 0.52) * mb, '#4e2e12', 0.62)
    p.over(stroke_mask(p, [(8.4, 16.6), (8.5, 19.2)], 0.26) * mb, '#f0c894', 0.55)
    # instep stitching line
    p.over(stroke_mask(p, [(9.4, 9.2), (9.8, 13.6), (11.4, 15.4), (13.8, 15.2)], 0.44) * mb, '#4e2e12', 0.56)
    p.over(stroke_mask(p, [(9.9, 9.2), (10.3, 13.4), (11.6, 14.9)], 0.24) * mb, '#fbe3b8', 0.5)
    # ankle strap with brass buckle
    strap = p.rrect(10.0, 12.6, 6.6, 1.5, 0.6, ang=-0.06)
    p.over(strap, '#3c2110', 0.5)
    strap2 = p.rrect(10.0, 12.45, 6.6, 1.25, 0.55, ang=-0.06)
    p.over(strap2, p.grad([(0, '#7c5028'), (0.4, '#5d381a'), (0.8, '#3e2410'), (1, '#2a1608')], (6.8, 12.0), (13.2, 13.1)))
    p.over(stroke_mask(p, [(7.0, 12.2), (12.6, 12.1)], 0.24), '#c99a63', 0.55)
    bx2, by2 = 9.8, 12.4
    p.ink_rrect(bx2, by2, 2.2, 2.2, 0.6, ang=-0.06, ow=0.4)
    bk = p.rrect(bx2, by2, 2.2, 2.2, 0.6, ang=-0.06)
    p.over(bk, p.grad([(0, '#fff8c8'), (0.3, '#ffd564'), (0.62, '#d08c28'), (0.85, '#9a641c'), (1, '#5f3b0c')], (8.6, 11.4), (11.0, 13.4)))
    p.over(p.rrect(bx2, by2, 0.8, 0.8, 0.24, ang=-0.06) * bk, '#4b2c14', 0.6)
    p.over(p.disc(9.5, 11.9, 0.22), '#ffffff', 0.8)
    # rivets along the shaft
    for (rx, ry) in ((8.2, 9.4), (8.4, 11.2), (8.0, 13.6), (7.8, 15.4)):
        p.ink_disc(rx, ry, 0.4, 0.22, INK, 0.8)
        p.over(p.disc(rx, ry, 0.4), p.rgrad(rx, ry, 0.72, [(0, '#fff8c8'), (0.45, '#ffd970'), (1, '#8a5412')], fx=rx - 0.12, fy=ry - 0.14))
        p.over(p.disc(rx - 0.12, ry - 0.13, 0.14), '#ffffff', 0.85)
    # sheen
    p.over(mb * p.soft_ellipse(10.6, 7.4, 2.2, 1.6, 1.5), '#ffffff', 0.34)
    sparkle(p, 18.6, 6.2, 0.9, '#fff6d0', 0.86)
    sparkle(p, 5.4, 16.0, 0.7, '#ffe9b0', 0.72)
    sparkle(p, 15.8, 20.0, 0.6, '#ffffff', 0.68)


def ic_arrow(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.2, 1.3)
    ang = -0.74
    bx, by = 4.0, 19.6
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    tx, ty = T(22.6, 0.0)
    p.glow(tx, ty, 9.6, '#bfe0ff', 0.36, 1.8)
    # shaft
    wire_tube(p, [T(0.8, 0), T(18.0, 0)], 0.72, WOOD, 0.56, hl=0.6)
    # nock cap
    wire_tube(p, [T(-0.4, 0), T(0.7, 0)], 0.86, GOLD, 0.46, hl=0.62)
    # fletching feathers
    for s in (-1, 1):
        f = [T(1.1, s * 0.25), T(2.2, s * 2.7), T(4.9, s * 2.5), T(4.5, s * 0.75), T(3.3, s * 0.3)]
        p.stroke(f, 0.84, INK, 0.94, True)
        mf = p.poly(f)
        p.over(mf, p.grad([(0.0, '#ffd9c6'), (0.25, '#ff9a7a'), (0.5, '#f05a48'), (0.75, '#b8342c'), (1.0, '#7a1c20')], T(1.2, s * 0.4), T(4.8, s * 2.6)))
        p.over(stroke_mask(p, [T(1.8, s * 0.7), T(3.6, s * 2.1)], 0.44) * mf, '#7a1c20', 0.55)
        p.over(stroke_mask(p, [T(1.7, s * 0.5), T(3.4, s * 1.9)], 0.26) * mf, '#ffe8d8', 0.6)
    # steel broadhead
    head = [T(17.2, 1.0), T(17.9, 2.95), T(22.4, 0.0), T(17.9, -2.95), T(17.2, -1.0), T(17.8, 0.0)]
    p.stroke(head, 1.0, INK, 0.94, True)
    mh = p.poly(head)
    p.over(mh, p.grad([(0.0, '#ffffff'), (0.22, '#e4eefb'), (0.5, '#b4c6e4'), (0.76, '#7b93bc'), (1.0, '#40547c')], T(19.0, -2.4), T(19.0, 2.4)))
    p.over(stroke_mask(p, [T(17.6, 2.0), T(20.8, 0.35)], 0.6) * mh, '#ffffff', 0.72)
    p.over(stroke_mask(p, [T(17.6, -2.0), T(19.6, -1.2)], 0.4) * mh, '#31486c', 0.6)
    p.over(stroke_mask(p, [T(17.6, 0.0), T(21.8, 0.0)], 0.46) * mh, '#f4f9ff', 0.62)
    sparkle(p, tx + 0.6, ty - 1.4, 0.95, '#ffffff', 0.9)
    sparkle(p, T(13.0, -2.4)[0], T(13.0, -2.4)[1], 0.68, '#e0f4ff', 0.72)


def ic_coin(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.2, 6.4, 1.3)
    p.glow(12.0, 12.0, 11.8, '#ffd86a', 0.44, 1.8)
    # coin body
    p.ink_disc(12.0, 12.0, 8.7, 0.62, INK, 0.95)
    disc = p.disc(12.0, 12.0, 8.7)
    p.over(disc, p.rgrad(12.0, 12.0, 11.2, [(0.0, '#fffbd4'), (0.18, '#ffe890'), (0.4, '#ffc94e'), (0.62, '#e9a02e'), (0.82, '#b2711a'), (1.0, '#6f450c')], fx=8.4, fy=7.8))
    # raised rim
    rim = p.ring(12.0, 12.0, 8.0, 1.25)
    p.over(rim, p.grad([(0.0, '#fff6b0'), (0.28, '#ffdf72'), (0.55, '#eaa838'), (0.8, '#b2711a'), (1.0, '#70460c')], (5.0, 4.2), (19.4, 19.8)))
    p.over(rim * p.soft(8.2, 6.8, 4.6, 1.4), '#ffffff', 0.55)
    p.over(rim * p.soft(16.4, 17.0, 4.4, 1.4), '#3f2608', 0.5)
    # inner face
    face = p.disc(12.0, 12.0, 6.55)
    p.over(face, p.rgrad(12.0, 12.0, 8.4, [(0.0, '#fffbe0'), (0.25, '#ffe28a'), (0.5, '#ffc045'), (0.75, '#e29526'), (0.92, '#a9681a'), (1.0, '#74450c')], fx=9.6, fy=9.2))
    p.over(face * p.ring(12.0, 12.0, 5.55, 0.36), '#8a5512', 0.5)
    p.over(face * p.ring(12.0, 12.0, 5.55, 0.18), '#fff6c0', 0.6)
    # embossed diamond emblem
    diamond = [(12.0, 7.5), (16.3, 12.0), (12.0, 16.5), (7.7, 12.0)]
    p.stroke(diamond, 0.92, '#7a4a10', 0.88, True)
    md = p.poly(diamond)
    p.over(md, p.grad([(0.0, '#ffffff'), (0.3, '#fff5c0'), (0.62, '#ffd05a'), (0.85, '#e08a22'), (1.0, '#9a5a10')], (8.0, 8.0), (16.0, 16.0)))
    p.over(stroke_mask(p, [(8.6, 11.2), (12.0, 8.0), (13.6, 9.4)], 0.66) * md, '#ffffff', 0.8)
    inner = [(12.0, 9.8), (14.1, 12.0), (12.0, 14.2), (9.9, 12.0)]
    p.stroke(inner, 0.56, '#8a5512', 0.8, True)
    p.over(p.poly(inner), p.grad([(0, '#fff8c8'), (0.5, '#ffd564'), (1, '#a8621a')], (10.2, 10.2), (13.8, 13.8)))
    p.over(p.disc(11.0, 10.9, 0.34), '#ffffff', 0.9)
    # tiny beads around the rim
    for k in range(10):
        a = k * math.pi / 5 + 0.31
        bx2, by2 = 12.0 + 7.05 * math.cos(a), 12.0 + 7.05 * math.sin(a)
        p.over(p.disc(bx2, by2, 0.3) * face, '#fff3b0', 0.9)
        p.over(p.disc(bx2 - 0.1, by2 - 0.12, 0.16) * face, '#ffffff', 0.85)
    # glint
    sparkle(p, 17.6, 6.0, 1.05, '#ffffff', 0.92)
    sparkle(p, 6.0, 17.0, 0.7, '#ffe9b0', 0.72)
    sparkle(p, 12.8, 15.6, 0.56, '#ffffff', 0.7)


def ic_weight(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.2, 1.4)
    p.glow(12.0, 12.0, 11.6, '#ffd27a', 0.36, 1.8)
    # handle ring
    wire_tube(p, [(10.4, 8.8), (10.4, 6.2), (11.1, 4.6), (12.0, 4.2), (12.9, 4.6), (13.6, 6.2), (13.6, 8.8)], 1.02, GOLD, 0.56, hl=0.62)
    # body bell
    body = [(7.4, 8.4), (16.6, 8.4), (19.6, 18.8), (18.4, 21.0), (5.6, 21.0), (4.4, 18.8)]
    p.stroke(body, 1.0, INK, 0.94, True)
    mb = p.poly(body)
    p.over(mb, p.grad([(0.0, '#fff8d0'), (0.2, '#ffe278'), (0.42, '#f2b741'), (0.66, '#c88926'), (0.84, '#945d18'), (1.0, '#5a350c')], (7.2, 8.2), (17.4, 21.0)))
    # top collar band
    collar = p.rrect(12.0, 9.6, 9.6, 1.9, 0.8)
    p.over(collar, p.grad([(0, '#fff9cc'), (0.35, '#ffd86a'), (0.7, '#d9962a'), (1, '#8a5512')], (7.0, 8.4), (17.0, 10.8)), 0.92)
    p.over(stroke_mask(p, [(7.6, 9.0), (16.4, 9.0)], 0.34), '#ffffff', 0.6)
    # recessed face panel
    face = [(8.2, 11.4), (15.8, 11.4), (17.6, 18.4), (16.2, 19.8), (7.8, 19.8), (6.4, 18.4)]
    p.stroke(face, 0.8, '#7a4a10', 0.85, True)
    mf = p.poly(face)
    p.over(mf, p.grad([(0.0, '#fff9c8'), (0.3, '#ffe07a'), (0.6, '#e9a83c'), (0.85, '#ad6c1c'), (1.0, '#73440c')], (8.0, 11.2), (17.2, 19.8)))
    p.over(mf * p.soft_ellipse(10.0, 12.6, 2.6, 1.6, 1.5), '#ffffff', 0.45)
    # embossed emblem: 4-point star
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 3.4 if i % 2 == 0 else 0.72
        star.append((12.0 + rr * math.cos(a), 14.9 + rr * math.sin(a)))
    p.stroke(star, 0.66, '#7a4a10', 0.85, True)
    p.over(p.poly(star), p.grad([(0, '#ffffff'), (0.4, '#fff2b8'), (0.72, '#ffcb4e'), (1, '#c47f20')], (9.6, 12.4), (14.4, 17.4)))
    p.over(p.disc(11.4, 14.3, 0.42), '#ffffff', 0.85)
    # rivets on the top corners
    for (rx, ry) in ((8.0, 10.4), (16.0, 10.4)):
        p.ink_disc(rx, ry, 0.56, 0.28, INK, 0.86)
        p.over(p.disc(rx, ry, 0.56), p.rgrad(rx, ry, 0.9, [(0, '#ffffff'), (0.42, '#ffd970'), (1, '#8a5412')], fx=rx - 0.16, fy=ry - 0.18))
        p.over(p.disc(rx - 0.16, ry - 0.17, 0.2), '#ffffff', 0.85)
    # base plate highlight
    p.over(stroke_mask(p, [(6.4, 19.0), (10.4, 20.4)], 0.56) * mb, '#ffffff', 0.6)
    p.over(stroke_mask(p, [(6.6, 20.2), (17.4, 20.2)], 0.5) * mb, '#4a2b08', 0.55)
    sparkle(p, 18.4, 5.6, 0.9, '#fff6d0', 0.86)
    sparkle(p, 5.2, 13.0, 0.66, '#ffe9b0', 0.72)


def ic_pack(p):
    backdrop(p, 12, 12.4, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.4, 1.4)
    p.glow(12.0, 13.0, 11.0, '#ffd29a', 0.2, 1.8)
    # handle loop
    wire_tube(p, [(9.4, 6.2), (9.4, 4.4), (10.4, 3.2), (12.0, 2.9), (13.6, 3.2), (14.6, 4.4), (14.6, 6.2)], 0.72, LEATHER, 0.5, hl=0.55)
    # shoulder straps peeking behind
    for s in (-1, 1):
        strap = [(12.0 + s * 4.6, 5.2), (12.0 + s * 6.0, 8.2), (12.0 + s * 6.6, 12.6)]
        wire_tube(p, catmull(strap, 5), 0.6, LEATHER, 0.48, hl=0.55)
    # main satchel body
    body = p.rrect(12.0, 15.0, 15.2, 12.6, 4.4)
    p.ink_rrect(12.0, 15.0, 15.2, 12.6, 4.4, ow=0.6)
    mb = p.rrect(12.0, 15.0, 15.2, 12.6, 4.4)
    p.over(mb, p.grad([(0.0, '#ecc28c'), (0.2, '#d6a067'), (0.44, '#ac7440'), (0.68, '#82542d'), (0.86, '#5d381c'), (1.0, '#3e2410')], (5.0, 9.0), (19.0, 21.2)))
    p.over(mb * p.soft_ellipse(8.6, 18.4, 3.6, 3.6, 1.4), '#2e1908', 0.32)
    # front pocket
    pocket = p.rrect(12.0, 17.8, 9.6, 4.8, 1.6)
    p.ink_rrect(12.0, 17.8, 9.6, 4.8, 1.6, ow=0.44)
    mp = p.rrect(12.0, 17.8, 9.6, 4.8, 1.6)
    p.over(mp, p.grad([(0.0, '#f2cfa0'), (0.35, '#d4a271'), (0.7, '#a4703f'), (1.0, '#6e4426')], (8.4, 16.0), (15.8, 19.8)))
    p.over(stroke_mask(p, catmull([(8.0, 17.0), (10.0, 16.4), (12.0, 16.2), (14.0, 16.4), (16.0, 17.0)], 6), 0.36) * mp, '#54331a', 0.62)
    p.over(stroke_mask(p, catmull([(8.0, 16.4), (10.0, 15.8), (12.0, 15.6), (14.0, 15.8), (16.0, 16.4)], 6), 0.24) * mp, '#f8e0b8', 0.62)
    # flap over the top
    flap = [(5.8, 8.6), (7.0, 6.4), (10.0, 5.6), (12.0, 5.4), (14.0, 5.6), (17.0, 6.4), (18.2, 8.6), (17.6, 10.9), (15.4, 11.9), (12.0, 12.2), (8.6, 11.9), (6.4, 10.9)]
    p.stroke(flap, 1.0, INK, 0.94, True)
    mf = p.poly(flap)
    p.over(mf, p.grad([(0.0, '#f6d2a0'), (0.24, '#dcab72'), (0.52, '#b17a47'), (0.78, '#88572f'), (1.0, '#603a1c')], (6.4, 5.4), (17.8, 12.0)))
    p.over(mf * p.soft_ellipse(9.2, 7.4, 3.4, 2.2, 1.4), '#ffffff', 0.4)
    # stitched flap edge
    stitch = catmull([(7.2, 10.2), (9.4, 10.9), (12.0, 11.1), (14.6, 10.9), (16.8, 10.2)], 6)
    for k in range(9):
        t = k / 8.0
        i0 = min(int(t * (len(stitch) - 1)), len(stitch) - 2)
        sx1 = stitch[i0][0] + (stitch[i0 + 1][0] - stitch[i0][0]) * 0.2
        sy1 = stitch[i0][1] + (stitch[i0 + 1][1] - stitch[i0][1]) * 0.2
        sx2 = stitch[i0][0] + (stitch[i0 + 1][0] - stitch[i0][0]) * 0.5
        sy2 = stitch[i0][1] + (stitch[i0 + 1][1] - stitch[i0][1]) * 0.5
        p.stroke([(sx1, sy1), (sx2, sy2)], 0.36, '#4e2e14', 0.75)
    # brass buckle on the flap
    p.ink_disc(12.0, 9.0, 1.3, 0.42, INK, 0.93)
    p.over(p.disc(12.0, 9.0, 1.3), p.rgrad(12.0, 9.0, 2.05, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=11.55, fy=8.6))
    p.over(p.ring(12.0, 9.0, 0.82, 0.34), '#3b2410', 0.6)
    p.over(p.disc(11.6, 8.6, 0.42), '#ffffff', 0.82)
    # side buckles on the straps
    for s in (-1, 1):
        bx2, by2 = 12.0 + s * 6.35, 12.9
        p.ink_rrect(bx2, by2, 1.7, 1.7, 0.5, ow=0.34)
        p.over(p.rrect(bx2, by2, 1.7, 1.7, 0.5), p.rgrad(bx2, by2, 1.2, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=bx2 - 0.3, fy=by2 - 0.32))
        p.over(p.disc(bx2, by2, 0.36), '#3b2410', 0.6)
    sparkle(p, 18.6, 5.4, 0.9, '#fff6d8', 0.86)
    sparkle(p, 5.6, 11.0, 0.68, '#ffe9c8', 0.72)
    sparkle(p, 16.6, 18.0, 0.62, '#fff6d0', 0.68)


def ic_search(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.6, 21.4, 6.2, 1.3)
    cx, cy = 10.0, 10.0
    p.glow(cx, cy, 11.2, '#8fd8ff', 0.34, 1.8)
    # lens interior
    p.ink_disc(cx, cy, 6.6, 0.6, INK, 0.95)
    lens = p.disc(cx, cy, 6.6)
    p.over(lens, p.rgrad(cx, cy, 8.4, [(0.0, '#ffffff'), (0.2, '#c8f4ff'), (0.45, '#7cc8f2'), (0.68, '#3c88cc'), (0.86, '#2258a0'), (1.0, '#123672')], fx=cx - 1.4, fy=cy - 1.6))
    # glass reflection crescent
    hlpts = [(cx - 4.4, cy - 1.4), (cx - 3.5, cy - 3.8), (cx - 1.4, cy - 5.2), (cx + 1.2, cy - 5.5)]
    hm = stroke_mask(p, catmull(hlpts, 5), 1.05) * lens
    p.over(hm, '#ffffff', 0.62)
    p.over(p.disc(cx - 4.3, cy - 3.4, 0.52) * lens, '#ffffff', 0.72)
    # brass rim
    rim = p.ring(cx, cy, 6.6, 1.5)
    p.over(rim, p.grad([(0.0, '#fff9c4'), (0.26, '#ffdc74'), (0.5, '#e9a436'), (0.74, '#b2761f'), (0.88, '#74460e'), (1.0, '#452808')], (4.0, 3.0), (16.0, 17.0)))
    p.over(rim * p.soft(cx - 2.6, cy - 3.2, 4.0, 1.4), '#ffffff', 0.6)
    p.over(rim * p.soft(cx + 2.6, cy + 3.0, 4.2, 1.4), '#3a2206', 0.55)
    p.over(p.ring(cx, cy, 7.2, 0.42), '#3a2206', 0.55)
    # handle
    hx0, hy0 = cx + 4.9, cy + 4.9
    hx1, hy1 = 21.2, 21.2
    wire_tube(p, [(hx0, hy0), (hx1, hy1)], 1.2, LEATHER, 0.6, hl=0.6)
    p.over(stroke_mask(p, [(hx0 + 1.0, hy0 + 1.6), (hx1 - 0.6, hy1 - 0.2)], 0.36), '#7a5028', 0.55)
    p.over(stroke_mask(p, [(hx0 + 0.6, hy0 + 1.4), (hx1 - 2.2, hy1 - 0.4)], 0.22), '#f2cfa0', 0.6)
    # brass collar joining the handle
    p.ink_disc(hx0 + 0.4, hy0 + 0.4, 1.4, 0.48, INK, 0.93)
    p.over(p.disc(hx0 + 0.4, hy0 + 0.4, 1.4), p.rgrad(hx0 + 0.4, hy0 + 0.4, 2.2, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=hx0, fy=hy0))
    p.over(p.disc(hx0, hy0, 0.4), '#ffffff', 0.78)
    sparkle(p, 5.6, 3.8, 1.0, '#ffffff', 0.9)
    sparkle(p, 15.4, 14.4, 0.66, '#c8f4ff', 0.72)


def ic_close(p):
    backdrop(p, 12, 12.3, 12.0)
    p.glow(12.0, 12.0, 10.6, '#ff6a5c', 0.38, 1.8)
    for (a, b) in (((5.2, 5.2), (18.8, 18.8)), ((18.8, 5.2), (5.2, 18.8))):
        p.over(p.capsule(a[0], a[1], b[0], b[1], 2.2, 2.2), INK, 0.95)
        m = p.capsule(a[0], a[1], b[0], b[1], 1.66, 1.66)
        p.over(m, p.grad([(0.0, '#ffb9ae'), (0.24, '#ff6a5c'), (0.52, '#e43636'), (0.76, '#a8202a'), (1.0, '#6f1420')], (a[0] - 1.4, a[1] - 1.4), (b[0] + 1.4, b[1] + 1.4)))
        p.over(stroke_mask(p, [(a[0] - 0.55, a[1] - 0.6), (b[0] - 0.55, b[1] - 0.6)], 0.62) * m, '#ffd4c8', 0.62)
        p.over(stroke_mask(p, [(a[0] + 0.5, a[1] + 0.6), (b[0] + 0.5, b[1] + 0.6)], 0.5) * m, '#4a0c12', 0.5)
        p.over(p.disc(a[0], a[1], 0.86) * m, '#ffffff', 0.5)
    sparkle(p, 19.2, 5.2, 0.9, '#ffffff', 0.86)
    sparkle(p, 5.2, 18.6, 0.7, '#ffd4c8', 0.74)


def ic_trash(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.6, 6.4, 1.4)
    p.glow(12.0, 12.8, 11.2, '#9cc8ff', 0.2, 1.8)
    # lid handle arc
    wire_tube(p, [(9.4, 5.4), (9.6, 3.8), (10.6, 3.0), (12.0, 2.8), (13.4, 3.0), (14.4, 3.8), (14.6, 5.4)], 0.72, SILVER, 0.5, hl=0.62)
    # body
    body = [(6.6, 7.6), (17.4, 7.6), (16.5, 20.4), (14.6, 21.8), (9.4, 21.8), (7.5, 20.4)]
    p.stroke(body, 1.0, INK, 0.94, True)
    mb = p.poly(body)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.22, '#e4eefb'), (0.46, '#b7c9e2'), (0.7, '#859abc'), (0.86, '#586d94'), (1.0, '#3c4d72')], (6.6, 7.6), (17.2, 21.8)))
    # lid rim
    p.ink_rrect(12.0, 6.2, 13.8, 2.6, 1.2, ow=0.56)
    lid = p.rrect(12.0, 6.2, 13.8, 2.6, 1.2)
    p.over(lid, p.grad([(0.0, '#ffffff'), (0.24, '#e6f0fb'), (0.5, '#b9cbe6'), (0.76, '#869dc0'), (1.0, '#4e6288')], (5.0, 4.8), (19.0, 7.6)))
    p.over(stroke_mask(p, [(5.6, 5.3), (11.0, 4.9)], 0.44) * lid, '#ffffff', 0.72)
    # ribs on the bin
    for rx in (9.4, 12.0, 14.6):
        p.over(stroke_mask(p, [(rx - 0.3, 8.6), (rx + 0.3, 20.6)], 0.5) * mb, '#34465f', 0.6)
        p.over(stroke_mask(p, [(rx - 0.74, 8.8), (rx - 0.14, 20.4)], 0.3) * mb, '#ffffff', 0.55)
    # dark interior under the lid
    p.over(stroke_mask(p, [(6.9, 8.2), (17.1, 8.2)], 0.62) * mb, '#243350', 0.7)
    p.over(stroke_mask(p, [(7.4, 8.5), (16.6, 8.5)], 0.28) * mb, '#9bb4d6', 0.6)
    # base band
    base = [(7.6, 19.6), (16.4, 19.6), (15.2, 21.6), (8.8, 21.6)]
    p.over(p.poly(base) * mb, '#2c3c58', 0.72)
    p.over(stroke_mask(p, [(8.4, 20.6), (15.6, 20.6)], 0.42) * mb, '#c6d6ec', 0.5)
    # rivets on the lid
    for rx in (6.8, 17.2):
        p.ink_disc(rx, 6.2, 0.44, 0.22, INK, 0.84)
        p.over(p.disc(rx, 6.2, 0.44), p.rgrad(rx, 6.2, 0.78, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx - 0.12, fy=6.04))
        p.over(p.disc(rx - 0.12, 6.06, 0.16), '#ffffff', 0.85)
    sparkle(p, 17.4, 4.4, 0.9, '#ffffff', 0.86)
    sparkle(p, 6.0, 12.4, 0.7, '#e0f4ff', 0.74)
    sparkle(p, 16.4, 16.4, 0.6, '#fff6d0', 0.68)


def ic_drop(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.2, 1.3)
    p.glow(12.0, 12.0, 11.2, '#ffc46a', 0.32, 1.8)
    # tray
    tray = catmull([(5.0, 17.6), (5.0, 19.4), (6.6, 20.9), (9.4, 21.5), (14.6, 21.5), (17.4, 20.9), (19.0, 19.4), (19.0, 17.6)], 6)
    wire_tube(p, tray, 0.92, SILVER, 0.56, hl=0.62)
    # arrow shaft
    p.ink_capsule(12.0, 3.2, 12.0, 11.4, 1.44, w=0.6)
    sh = p.capsule(12.0, 3.2, 12.0, 11.4, 1.44, 1.44)
    p.over(sh, p.grad([(0.0, '#fff9c4'), (0.28, '#ffd96a'), (0.55, '#f0a836'), (0.8, '#b2711c'), (1.0, '#75480e')], (10.4, 3.2), (13.6, 11.6)))
    p.over(stroke_mask(p, [(10.7, 3.8), (10.7, 10.8)], 0.6) * sh, '#ffffff', 0.66)
    # arrow head
    head = [(17.6, 10.4), (12.0, 17.8), (6.4, 10.4), (9.8, 10.8), (12.0, 8.8), (14.2, 10.8)]
    p.stroke(head, 1.04, INK, 0.94, True)
    mh = p.poly(head)
    p.over(mh, p.grad([(0.0, '#fff9c4'), (0.26, '#ffdc74'), (0.5, '#f0a836'), (0.74, '#c98622'), (0.9, '#8a5512'), (1.0, '#5a350c')], (9.4, 9.4), (15.4, 17.6)))
    p.over(stroke_mask(p, [(9.2, 10.2), (11.0, 9.4), (12.0, 9.2)], 0.7) * mh, '#ffffff', 0.68)
    p.over(stroke_mask(p, [(12.0, 9.0), (12.0, 17.0)], 0.46) * mh, '#ffe8a8', 0.6)
    p.over(stroke_mask(p, [(9.4, 16.4), (14.6, 16.4)], 0.38) * mh, '#8a5512', 0.46)
    p.over(stroke_mask(p, [(7.2, 12.2), (11.4, 12.2)], 0.44) * mh, '#4a2a08', 0.52)
    p.over(stroke_mask(p, [(12.6, 12.2), (16.8, 12.2)], 0.44) * mh, '#4a2a08', 0.52)
    # glow pulse at the tip
    p.add(p.soft(12.0, 16.4, 2.6, 1.5), '#ffe07a', 0.5)
    sparkle(p, 17.0, 16.4, 0.92, '#ffffff', 0.86)
    sparkle(p, 6.6, 16.8, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 12.6, 5.0, 0.6, '#ffffff', 0.68)


def ic_plus(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12.0, 12.0, 10.8, '#5cd85a', 0.34, 1.8)
    for (a, b) in (((5.0, 12.0), (19.0, 12.0)), ((12.0, 5.0), (12.0, 19.0))):
        p.over(p.capsule(a[0], a[1], b[0], b[1], 2.24, 2.24), INK, 0.95)
        m = p.capsule(a[0], a[1], b[0], b[1], 1.7, 1.7)
        p.over(m, p.grad([(0.0, '#f0ffd0'), (0.26, '#cbf07d'), (0.5, '#90cb58'), (0.76, '#5cab3c'), (1.0, '#3c7d27')], (a[0] - 1.4, a[1] - 1.4), (b[0] + 1.4, b[1] + 1.4)))
        p.over(stroke_mask(p, [(a[0] - 0.6, a[1] - 0.62), (b[0] - 0.6, b[1] - 0.62)], 0.66) * m, '#f8ffd8', 0.68)
        p.over(stroke_mask(p, [(a[0] + 0.5, a[1] + 0.6), (b[0] + 0.5, b[1] + 0.6)], 0.5) * m, '#2a5c1c', 0.5)
        p.over(p.disc(a[0], a[1], 0.84) * m, '#ffffff', 0.52)
    sparkle(p, 19.4, 5.4, 0.9, '#ffffff', 0.86)
    sparkle(p, 4.8, 19.4, 0.66, '#f0ffd0', 0.74)


def ic_minus(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12.0, 12.0, 10.8, '#ff8a5f', 0.34, 1.8)
    a, b = (5.0, 12.0), (19.0, 12.0)
    p.over(p.capsule(a[0], a[1], b[0], b[1], 2.26, 2.26), INK, 0.95)
    m = p.capsule(a[0], a[1], b[0], b[1], 1.7, 1.7)
    p.over(m, p.grad([(0.0, '#ffd9c6'), (0.24, '#ff8a5f'), (0.52, '#f15d33'), (0.76, '#bd3a1f'), (1.0, '#87260e')], (a[0] - 1.4, a[1] - 1.4), (b[0] + 1.4, b[1] + 1.4)))
    p.over(stroke_mask(p, [(a[0] - 0.2, a[1] - 0.68), (b[0] - 0.2, b[1] - 0.68)], 0.66) * m, '#ffe6d8', 0.68)
    p.over(stroke_mask(p, [(a[0] + 0.2, a[1] + 0.62), (b[0] + 0.2, b[1] + 0.62)], 0.5) * m, '#5a140a', 0.5)
    p.over(p.disc(a[0], a[1], 0.82) * m, '#ffffff', 0.52)
    sparkle(p, 19.4, 5.4, 0.9, '#ffffff', 0.86)
    sparkle(p, 4.8, 19.4, 0.66, '#ffe6d8', 0.74)


def ic_heal(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12.0, 12.0, 11.8, '#5cd85a', 0.4, 1.8)
    cross = np.maximum(p.capsule(7.0, 12.0, 17.0, 12.0, 3.05, 3.05), p.capsule(12.0, 7.0, 12.0, 17.0, 3.05, 3.05))
    p.over(np.maximum(p.capsule(7.0, 12.0, 17.0, 12.0, 3.65, 3.65), p.capsule(12.0, 7.0, 12.0, 17.0, 3.65, 3.65)), INK, 0.95)
    p.over(cross, p.grad([(0.0, '#f4ffd8'), (0.22, '#d2f48a'), (0.48, '#94d05c'), (0.74, '#5cab3c'), (1.0, '#357424')], (6.0, 5.6), (18.0, 18.4)))
    p.over(cross * p.soft_ellipse(9.6, 9.0, 3.4, 3.2, 1.5), '#ffffff', 0.5)
    p.over(cross * p.soft_ellipse(15.0, 15.4, 3.8, 3.4, 1.4), '#245218', 0.4)
    p.over(cross * p.ring(12.0, 12.0, 4.6, 0.46), '#ffffff', 0.5)
    p.over(cross * p.ring(12.0, 12.0, 4.6, 0.24), '#f4ffd8', 0.8)
    # bright heart-light core
    p.add(cross * p.soft(12.0, 12.0, 3.2, 1.5), '#fff6b0', 0.55)
    p.over(p.disc(12.0, 12.0, 1.15), '#ffffff', 0.92)
    sparkle(p, 19.4, 5.2, 0.9, '#ffffff', 0.86)
    sparkle(p, 4.8, 19.2, 0.68, '#e8ffd0', 0.74)


def ic_check(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12.0, 12.0, 11.4, '#5cd85a', 0.36, 1.8)
    pts = [(4.8, 12.8), (9.5, 17.3), (19.6, 5.4)]
    p.stroke(pts, 4.9, INK, 0.95, True)
    p.stroke(pts, 3.5, '#3bb84f', 1.0, True)
    p.stroke(pts, 2.4, '#6fd868', 0.95, True)
    p.stroke([(x - 0.28, y - 0.3) for (x, y) in pts], 1.1, '#dcffb0', 0.8, True)
    for (px, py) in pts:
        p.over(p.disc(px, py, 1.25), '#e8ffc8', 0.36)
    p.add(p.soft(13.6, 11.4, 5.6, 1.5), '#b8f080', 0.45)
    sparkle(p, 20.0, 4.4, 0.95, '#ffffff', 0.88)
    sparkle(p, 4.8, 19.0, 0.66, '#e8ffd0', 0.72)


def ic_arrowR(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12.6, 12.0, 11.2, '#ffd27a', 0.36, 1.8)
    # shaft
    p.ink_capsule(4.4, 12.0, 14.6, 12.0, 1.46, w=0.6)
    sh = p.capsule(4.4, 12.0, 14.6, 12.0, 1.46, 1.46)
    p.over(sh, p.grad([(0.0, '#fff9c4'), (0.28, '#ffd96a'), (0.55, '#f0a836'), (0.8, '#b2711c'), (1.0, '#75480e')], (4.4, 10.4), (14.6, 13.6)))
    p.over(stroke_mask(p, [(4.8, 11.3), (14.2, 11.3)], 0.6) * sh, '#ffffff', 0.68)
    # head
    head = [(12.6, 5.8), (13.3, 5.5), (21.0, 11.1), (21.6, 12.0), (21.0, 12.9), (13.3, 18.5), (12.6, 18.2), (13.6, 12.0)]
    p.stroke(head, 1.06, INK, 0.94, True)
    mh = p.poly(head)
    p.over(mh, p.grad([(0.0, '#fff9c4'), (0.24, '#ffdc74'), (0.48, '#f0a836'), (0.72, '#c98622'), (0.9, '#8a5512'), (1.0, '#5a350c')], (13.0, 5.4), (21.0, 18.6)))
    p.over(stroke_mask(p, [(13.2, 6.6), (19.6, 11.4)], 0.8) * mh, '#ffffff', 0.7)
    p.over(stroke_mask(p, [(13.2, 17.4), (19.6, 12.6)], 0.6) * mh, '#3f2608', 0.5)
    p.over(stroke_mask(p, [(13.8, 12.0), (20.4, 12.0)], 0.5) * mh, '#ffe8a8', 0.6)
    sparkle(p, 20.4, 6.2, 0.92, '#ffffff', 0.86)
    sparkle(p, 20.4, 17.8, 0.7, '#ffe9b0', 0.74)
    sparkle(p, 5.4, 12.0, 0.56, '#ffffff', 0.68)


def ic_home(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.8, 7.6, 1.4)
    p.glow(12.0, 11.0, 11.4, '#ffcf8a', 0.26, 1.8)
    # chimney
    p.ink_rrect(16.8, 6.8, 2.6, 4.8, 0.4, ow=0.5)
    chim = p.rrect(16.8, 6.8, 2.6, 4.8, 0.4)
    p.over(chim, p.grad([(0, '#f2c2a0'), (0.4, '#c98766'), (0.8, '#8a5a44'), (1, '#5a3630')], (15.6, 4.6), (18.2, 9.2)))
    p.over(stroke_mask(p, [(15.6, 7.6), (18.0, 7.6)], 0.36) * chim, '#6b4030', 0.7)
    p.over(stroke_mask(p, [(15.6, 8.9), (18.0, 8.9)], 0.36) * chim, '#6b4030', 0.7)
    p.ink_rrect(16.8, 4.9, 3.2, 1.2, 0.4, ow=0.44)
    cap = p.rrect(16.8, 4.9, 3.2, 1.2, 0.4)
    p.over(cap, p.grad([(0, '#e8c4a4'), (0.5, '#b88466'), (1, '#74503c')], (15.4, 4.2), (18.2, 5.6)))
    # walls
    wall = p.rrect(12.0, 15.2, 13.4, 9.6, 1.1)
    p.ink_rrect(12.0, 15.2, 13.4, 9.6, 1.1, ow=0.6)
    mw = p.rrect(12.0, 15.2, 13.4, 9.6, 1.1)
    p.over(mw, p.grad([(0.0, '#fff4dc'), (0.25, '#f2dcb4'), (0.5, '#cfb286'), (0.76, '#a48a5e'), (1.0, '#77603c')], (5.6, 10.6), (18.4, 20.2)))
    p.over(mw * p.soft_ellipse(14.6, 17.4, 3.2, 2.6, 1.4), '#6a5230', 0.34)
    # door
    p.ink_rrect(12.0, 18.4, 4.0, 5.8, 1.8, ow=0.52)
    door = p.rrect(12.0, 18.4, 4.0, 5.8, 1.8)
    p.over(door, p.grad([(0.0, '#c08c58'), (0.3, '#9a663a'), (0.62, '#744a24'), (0.86, '#4e3114'), (1.0, '#33200a')], (10.0, 15.6), (14.0, 21.4)))
    p.over(stroke_mask(p, [(10.6, 16.6), (10.6, 21.0)], 0.36) * door, '#3f2410', 0.6)
    p.over(stroke_mask(p, [(10.9, 16.6), (10.9, 20.8)], 0.2) * door, '#e2b884', 0.5)
    p.over(p.ring(12.0, 18.4, 1.0, 0.3), '#3f2410', 0.6)
    p.ink_disc(13.4, 18.6, 0.5, 0.26, INK, 0.9)
    p.over(p.disc(13.4, 18.6, 0.5), p.rgrad(13.4, 18.6, 0.8, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=13.26, fy=18.44))
    p.over(p.disc(13.26, 18.44, 0.18), '#ffffff', 0.85)
    # glowing windows
    for wx in (7.5, 16.5):
        p.ink_rrect(wx, 13.6, 2.5, 2.9, 0.5, ow=0.38)
        wm = p.rrect(wx, 13.6, 2.5, 2.9, 0.5)
        p.add(wm, '#ffd070', 0.6)
        p.over(wm, p.rgrad(wx, 13.6, 2.0, [(0, '#ffffff'), (0.3, '#fff2b0'), (0.6, '#ffc95a'), (0.85, '#e08a22'), (1, '#8a5210')], fx=wx - 0.3, fy=13.2))
        p.stroke([(wx, 12.2), (wx, 15.0)], 0.3, '#7a4a10', 0.6)
        p.stroke([(wx - 1.05, 13.6), (wx + 1.05, 13.6)], 0.3, '#7a4a10', 0.6)
    # roof
    roof = [(2.6, 11.2), (12.0, 2.0), (21.4, 11.2), (20.2, 13.4), (12.0, 7.2), (3.8, 13.4)]
    p.stroke(roof, 1.0, INK, 0.94, True)
    mr = p.poly(roof)
    p.over(mr, p.grad([(0.0, '#ffe0b0'), (0.24, '#ffb070'), (0.5, '#ee7a4a'), (0.74, '#c45234'), (0.9, '#933822'), (1.0, '#6b2416')], (6.6, 2.6), (17.6, 13.4)))
    p.over(stroke_mask(p, [(4.2, 10.6), (12.0, 3.4), (16.4, 7.2)], 0.66) * mr, '#fff2cc', 0.55)
    p.over(stroke_mask(p, [(13.4, 8.4), (19.6, 11.4), (20.0, 12.4)], 0.6) * mr, '#5a1a10', 0.5)
    # tile rows on the roof
    for t in (0.32, 0.56, 0.78):
        yy = 2.2 + t * 9.2
        wdt = t * 9.4
        p.over(stroke_mask(p, catmull([(12.0 - wdt, yy + 0.9), (12.0, yy + 1.35), (12.0 + wdt, yy + 0.9)], 5), 0.34) * mr, '#8a2e1c', 0.55)
    # ridge highlight
    p.over(stroke_mask(p, [(12.0, 2.4), (12.0, 5.4)], 0.6) * mr, '#ffe8b0', 0.66)
    p.over(p.disc(12.0, 3.6, 0.5) * mr, '#fff8d8', 0.7)
    sparkle(p, 19.6, 6.6, 0.9, '#ffffff', 0.86)
    sparkle(p, 5.0, 9.4, 0.68, '#ffe9b0', 0.74)
    sparkle(p, 19.6, 19.0, 0.62, '#fff6d0', 0.68)


def ic_crate(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.2, 1.4)
    p.glow(12.0, 12.0, 11.0, '#ffd29a', 0.24, 1.8)
    # lid
    lid = p.rrect(12.0, 7.6, 15.4, 3.6, 1.3)
    p.ink_rrect(12.0, 7.6, 15.4, 3.6, 1.3, ow=0.6)
    ml = p.rrect(12.0, 7.6, 15.4, 3.6, 1.3)
    p.over(ml, p.grad([(0.0, '#f6d4a2'), (0.26, '#ddb079'), (0.52, '#b48650'), (0.78, '#855b30'), (1.0, '#5b3a1a')], (5.0, 5.4), (19.0, 9.8)))
    p.over(stroke_mask(p, [(5.4, 6.7), (12.4, 6.3), (18.6, 6.7)], 0.7) * ml, '#fff3d0', 0.62)
    p.over(stroke_mask(p, [(6.0, 8.8), (18.0, 8.8)], 0.42) * ml, '#4e2e14', 0.55)
    # body
    body = p.rrect(12.0, 15.0, 15.0, 11.8, 1.4)
    p.ink_rrect(12.0, 15.0, 15.0, 11.8, 1.4, ow=0.6)
    mb = p.rrect(12.0, 15.0, 15.0, 11.8, 1.4)
    p.over(mb, p.grad([(0.0, '#e8c088'), (0.22, '#cc9858'), (0.48, '#a0733c'), (0.72, '#775029'), (0.88, '#543516'), (1.0, '#38220c')], (5.2, 9.4), (18.8, 20.8)))
    # plank seams
    for yy in (11.6, 18.4):
        p.over(stroke_mask(p, [(6.0, yy), (18.0, yy)], 0.42) * mb, '#3f2510', 0.65)
        p.over(stroke_mask(p, [(6.2, yy - 0.42), (17.8, yy - 0.42)], 0.24) * mb, '#f6dcae', 0.5)
    # iron band across the middle
    band = p.rrect(12.0, 15.0, 15.3, 2.2, 0.9)
    p.ink_rrect(12.0, 15.0, 15.3, 2.2, 0.9, ow=0.5)
    mband = p.rrect(12.0, 15.0, 15.3, 2.2, 0.9)
    p.over(mband, p.grad([(0.0, '#ffffff'), (0.24, '#dce8f6'), (0.5, '#9fb2cc'), (0.76, '#667a99'), (1.0, '#3d4c66')], (5.0, 13.6), (19.0, 16.4)))
    p.over(stroke_mask(p, [(5.8, 14.1), (18.2, 14.1)], 0.46) * mband, '#ffffff', 0.66)
    for rx in (6.6, 17.4):
        p.ink_disc(rx, 15.0, 0.56, 0.26, INK, 0.86)
        p.over(p.disc(rx, 15.0, 0.56), p.rgrad(rx, 15.0, 0.9, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx - 0.16, fy=14.82))
        p.over(p.disc(rx - 0.16, 14.84, 0.2), '#ffffff', 0.85)
    # gold lock plate with keyhole
    p.ink_disc(12.0, 15.0, 1.8, 0.44, INK, 0.93)
    lockp = p.disc(12.0, 15.0, 1.8)
    p.over(lockp, p.rgrad(12.0, 15.0, 2.8, [(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], fx=11.2, fy=14.2))
    p.over(lockp * p.ring(12.0, 15.0, 1.24, 0.44), '#3b2408', 0.6)
    p.over(lockp * p.soft_ellipse(11.2, 14.2, 1.1, 0.8, 1.4), '#ffffff', 0.5)
    p.ink_disc(12.0, 14.6, 0.56, 0.24, INK, 0.9)
    p.over(p.disc(12.0, 14.6, 0.56), '#2a1608', 0.85)
    p.over(p.rrect(12.0, 15.7, 0.62, 1.4, 0.28), '#2a1608', 0.85)
    p.add(p.soft(12.0, 15.2, 1.3, 1.5), '#ffd27a', 0.4)
    sparkle(p, 18.8, 5.6, 0.9, '#ffffff', 0.86)
    sparkle(p, 5.2, 11.4, 0.68, '#ffe9c8', 0.72)
    sparkle(p, 16.6, 18.8, 0.6, '#fff6d0', 0.68)


def ic_locker(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.6, 6.8, 1.4)
    p.glow(12.0, 12.0, 11.4, '#9cc8ff', 0.26, 1.8)
    # cabinet body
    body = p.rrect(12.0, 12.2, 11.8, 17.6, 1.6)
    p.ink_rrect(12.0, 12.2, 11.8, 17.6, 1.6, ow=0.6)
    mb = p.rrect(12.0, 12.2, 11.8, 17.6, 1.6)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.2, '#e0eaf7'), (0.44, '#a8bcd8'), (0.68, '#7286a9'), (0.86, '#4e6088'), (1.0, '#333f5c')], (5.4, 2.6), (18.6, 21.8)))
    # recessed door panel
    door = p.rrect(12.0, 12.6, 9.4, 15.0, 1.0)
    p.ink_rrect(12.0, 12.6, 9.4, 15.0, 1.0, ow=0.44)
    md = p.rrect(12.0, 12.6, 9.4, 15.0, 1.0)
    p.over(md, p.grad([(0.0, '#eef5fd'), (0.3, '#c6d6ea'), (0.6, '#8fa3c0'), (0.85, '#5f7398'), (1.0, '#3d4d70')], (8.6, 4.6), (15.4, 20.4)))
    p.over(md * p.soft_ellipse(9.8, 6.4, 2.8, 1.8, 1.5), '#ffffff', 0.42)
    # vent slits at the top
    for yy in (5.6, 6.8):
        p.over(p.rrect(12.0, yy, 6.2, 0.8, 0.4) * md, '#26344e', 0.82)
        p.over(stroke_mask(p, [(9.2, yy - 0.1), (14.8, yy - 0.1)], 0.2) * md, '#a8bcd8', 0.6)
    # gold dial and handle
    dialx, dialy = 12.0, 12.2
    p.ink_disc(dialx, dialy, 2.55, 0.46, INK, 0.94)
    dial = p.disc(dialx, dialy, 2.55)
    p.over(dial, p.rgrad(dialx, dialy, 4.0, [(0.0, '#fff9c4'), (0.24, '#ffdc74'), (0.48, '#e9a436'), (0.7, '#b2761f'), (0.88, '#74460e'), (1.0, '#452808')], fx=dialx - 0.6, fy=dialy - 0.7))
    p.over(dial * p.ring(dialx, dialy, 1.9, 0.4), '#5c3808', 0.62)
    p.over(dial * p.soft_ellipse(dialx - 0.9, dialy - 0.9, 1.4, 1.0, 1.4), '#ffffff', 0.6)
    p.ink_disc(dialx, dialy, 0.92, 0.32, INK, 0.9)
    p.over(p.disc(dialx, dialy, 0.92), p.rgrad(dialx, dialy, 1.5, [(0, '#6a8fb8'), (0.4, '#3c5c8a'), (1, '#1c2c50')], fx=dialx - 0.24, fy=dialy - 0.26))
    p.over(p.disc(dialx - 0.2, dialy - 0.22, 0.36), '#ffffff', 0.78)
    for k in range(4):
        a = k * math.pi / 2 + 0.78
        bx2, by2 = dialx + 1.9 * math.cos(a), dialy + 1.9 * math.sin(a)
        p.over(p.disc(bx2, by2, 0.34) * dial, '#fff3b4', 0.92)
        p.over(p.disc(bx2 - 0.1, by2 - 0.1, 0.18) * dial, '#ffffff', 0.85)
    # handle lever bar
    p.over(p.capsule(9.0, 17.8, 15.0, 17.8, 1.6, 1.6), INK, 0.92)
    lever = p.capsule(9.0, 17.8, 15.0, 17.8, 1.05, 1.05)
    p.over(lever, p.grad([(0.0, '#fff9c4'), (0.26, '#ffdc74'), (0.5, '#e9a436'), (0.74, '#b2761f'), (0.9, '#74460e'), (1.0, '#452808')], (9.0, 16.8), (15.0, 18.8)))
    p.over(stroke_mask(p, [(9.6, 17.3), (14.4, 17.3)], 0.44) * lever, '#ffffff', 0.66)
    # rivets on cabinet corners
    for (rx, ry) in ((7.2, 4.4), (16.8, 4.4), (7.2, 20.0), (16.8, 20.0)):
        p.ink_disc(rx, ry, 0.5, 0.24, INK, 0.84)
        p.over(p.disc(rx, ry, 0.5), p.rgrad(rx, ry, 0.84, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx - 0.14, fy=ry - 0.16))
        p.over(p.disc(rx - 0.14, ry - 0.15, 0.18), '#ffffff', 0.85)
    sparkle(p, 18.6, 4.8, 0.92, '#ffffff', 0.88)
    sparkle(p, 5.2, 13.2, 0.7, '#e0f4ff', 0.74)
    sparkle(p, 16.6, 15.2, 0.62, '#fff6d0', 0.68)


def ic_wreckIco(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.2, 7.2, 1.4)
    p.glow(12.0, 11.4, 11.6, '#5fd8ff', 0.4, 1.8)
    # stone mound base
    mound = [(3.8, 20.8), (5.2, 17.8), (8.8, 16.0), (12.0, 15.2), (15.2, 16.0), (18.8, 17.8), (20.2, 20.8), (18.6, 21.8), (5.4, 21.8)]
    p.stroke(mound, 1.0, INK, 0.94, True)
    mm = p.poly(mound)
    p.over(mm, p.grad([(0.0, '#efe8cf'), (0.24, '#cfc4a8'), (0.5, '#a99f84'), (0.76, '#80765e'), (1.0, '#544a38')], (7.0, 15.6), (17.4, 21.8)))
    # cracks and moss on the mound
    for pts, col, a in (
        ([(7.4, 21.0), (8.2, 18.6), (7.4, 17.2)], '#3f3828', 0.62),
        ([(15.2, 21.2), (15.8, 18.8), (16.8, 17.6)], '#3f3828', 0.58),
        ([(4.2, 20.6), (5.6, 18.0), (8.6, 16.4)], '#9ed47a', 0.66),
        ([(19.4, 20.4), (18.4, 18.2), (16.0, 16.6)], '#8ac464', 0.6),
    ):
        p.over(stroke_mask(p, pts, 0.9) * mm, col, a)
    p.over(stroke_mask(p, [(9.0, 16.8), (10.2, 18.0), (10.4, 20.8)], 0.5) * mm, '#5a5040', 0.5)
    p.over(stroke_mask(p, [(13.4, 16.4), (12.8, 18.2), (12.9, 20.6)], 0.4) * mm, '#5a5040', 0.48)
    # broken crystals leaning out
    def shard(pts, p0, p1, stops):
        p.stroke(pts, 0.94, INK, 0.94, True)
        m = p.poly(pts)
        p.over(m, p.grad(stops, p0, p1))
        return m
    shard_a = shard([(8.4, 17.4), (6.4, 9.2), (8.8, 3.6), (10.7, 8.6), (10.6, 17.0)], (6.8, 4.4), (10.0, 16.6), [(0.0, '#ffffff'), (0.2, '#d4f8ff'), (0.44, '#7ce0ff'), (0.7, '#3ba8e8'), (0.88, '#2568b8'), (1.0, '#123f7a')])
    p.over(p.poly([(8.8, 3.6), (6.4, 9.2), (8.0, 9.6), (8.9, 6.4)]) * shard_a, '#ffffff', 0.3)
    p.over(stroke_mask(p, [(8.8, 4.0), (8.4, 16.4)], 0.56) * shard_a, '#e8fcff', 0.7)
    p.over(stroke_mask(p, [(8.4, 9.0), (9.9, 8.6)], 0.36) * shard_a, '#1c5a9c', 0.5)
    shard_b = shard([(13.2, 17.2), (13.8, 10.4), (16.4, 6.4), (18.4, 10.6), (16.9, 17.2)], (14.4, 6.8), (16.2, 17.0), [(0.0, '#e8fcff'), (0.2, '#b0f0ff'), (0.44, '#5cc6f2'), (0.68, '#2e8fd8'), (0.86, '#1f56a6'), (1.0, '#102a5c')])
    p.over(p.poly([(16.4, 6.4), (18.4, 10.6), (17.2, 10.2), (16.2, 8.0)]) * shard_b, '#ffffff', 0.3)
    p.over(stroke_mask(p, [(16.4, 6.8), (15.4, 16.8)], 0.56) * shard_b, '#e8fcff', 0.68)
    # small broken fragments at the base
    shard_c = shard([(10.6, 20.4), (11.4, 17.2), (12.4, 15.8), (13.4, 17.4), (13.6, 20.4)], (11.6, 16.0), (12.6, 20.4), [(0.0, '#ffffff'), (0.3, '#c8f6ff'), (0.6, '#6fd2f6'), (0.85, '#2e8fd8'), (1.0, '#16448a')])
    p.over(stroke_mask(p, [(12.4, 15.8), (12.2, 20.2)], 0.46) * shard_c, '#ffffff', 0.72)
    for (sx, sy, rr, ang2) in ((5.4, 19.2, 1.1, 0.4), (18.6, 19.4, 1.0, -0.4), (15.4, 19.8, 0.9, 0.3)):
        frag = [(sx + rr * math.cos(a), sy + rr * 1.3 * math.sin(a)) for a in (ang2 + 0.2, ang2 + 2.0, ang2 + 3.1, ang2 + 4.4)]
        p.stroke(frag, 0.56, INK, 0.9, True)
        mfr = p.poly(frag)
        p.over(mfr, p.grad([(0, '#ffffff'), (0.3, '#c8f6ff'), (0.65, '#6fd2f6'), (0.9, '#2a7cc0'), (1, '#16448a')], (sx - rr, sy - rr), (sx + rr, sy + rr)))
        p.over(p.disc(sx - rr * 0.3, sy - rr * 0.3, rr * 0.28), '#ffffff', 0.8)
    # glow shimmer
    p.add(p.soft(12.0, 10.6, 6.4, 1.6), '#7fe8ff', 0.42)
    sparkle(p, 19.2, 5.4, 0.98, '#ffffff', 0.9)
    sparkle(p, 5.6, 7.4, 0.76, '#c8f4ff', 0.78)
    sparkle(p, 13.0, 12.2, 0.7, '#ffffff', 0.72)


def ic_pile(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.8, 1.4)
    p.glow(12.0, 12.8, 12.2, '#ffd86a', 0.42, 1.8)
    # heap silhouette of coins
    heap = [(3.6, 19.6), (4.4, 15.6), (6.8, 12.4), (9.8, 10.0), (12.0, 9.0), (14.6, 9.8), (17.4, 11.8), (19.8, 14.6), (20.8, 18.0), (20.2, 20.4), (17.6, 21.8), (6.4, 21.8), (4.2, 21.0)]
    p.stroke(heap, 1.0, INK, 0.94, True)
    mh = p.poly(heap)
    p.over(mh, p.grad([(0.0, '#fffbd4'), (0.2, '#ffe890'), (0.42, '#ffc94e'), (0.64, '#e9a02e'), (0.82, '#b2711a'), (1.0, '#6f450c')], (7.4, 8.6), (17.6, 22.0)))
    # coin ridges on the heap
    for pts, col, a in (
        ([(5.4, 19.0), (7.6, 16.6), (10.8, 15.4), (14.0, 15.6)], '#8a5512', 0.6),
        ([(5.0, 16.2), (7.2, 13.2), (10.4, 11.4), (13.6, 11.2)], '#8a5512', 0.55),
        ([(15.0, 11.4), (17.4, 13.0), (19.0, 15.6)], '#8a5512', 0.55),
        ([(12.0, 18.8), (16.0, 18.0), (19.4, 19.0)], '#7a4a10', 0.52),
        ([(5.8, 20.4), (9.0, 19.2), (12.6, 19.4)], '#7a4a10', 0.5),
    ):
        p.over(stroke_mask(p, pts, 0.62) * mh, col, a)
    for pts in ([(6.2, 17.2), (8.2, 15.2), (10.6, 13.8)], [(14.4, 13.2), (16.6, 14.6), (18.0, 16.4)], [(8.0, 18.2), (11.0, 17.2), (14.0, 17.4)]):
        p.over(stroke_mask(p, pts, 0.32) * mh, '#fff6b0', 0.55)
    # coin discs on the front of the heap
    for (cx2, cy2, rr) in ((9.6, 18.4, 2.0), (15.4, 18.0, 2.1), (12.4, 16.6, 1.7)):
        p.ink_disc(cx2, cy2, rr, 0.46, INK, 0.94)
        c2 = p.disc(cx2, cy2, rr)
        p.over(c2, p.rgrad(cx2, cy2, rr * 1.7, [(0, '#fffbd4'), (0.24, '#ffe17e'), (0.5, '#ffb93e'), (0.76, '#d98a24'), (0.92, '#9a5a10'), (1, '#6f450c')], fx=cx2 - rr * 0.3, fy=cy2 - rr * 0.32))
        p.over(c2 * p.ring(cx2, cy2, rr * 0.74, rr * 0.24), '#8a5512', 0.58)
        p.over(c2 * p.ring(cx2, cy2, rr * 0.74, rr * 0.12), '#fff6c0', 0.7)
        p.over(c2 * p.ring(cx2, cy2, rr * 0.42, rr * 0.16), '#8a5512', 0.55)
        p.over(p.disc(cx2 - rr * 0.34, cy2 - rr * 0.36, rr * 0.26) * c2, '#ffffff', 0.85)
    # gemstones in the heap
    gem(p, 12.0, 11.6, 2.3, CYAN, facets=6, ang=0.36, ink_w=0.48, glint=False)
    p.add(p.soft(12.0, 11.6, 3.4, 1.5), '#6fe0ff', 0.45)
    p.over(p.disc(11.4, 11.0, 0.46), '#ffffff', 0.86)
    gem(p, 16.8, 13.8, 1.55, CRIMSON, facets=5, ang=0.4, ink_w=0.4, glint=False)
    p.over(p.disc(16.3, 13.3, 0.3), '#ffffff', 0.84)
    gem(p, 7.0, 14.2, 1.5, GREEN, facets=5, ang=0.3, ink_w=0.4, glint=False)
    p.over(p.disc(6.5, 13.7, 0.3), '#ffffff', 0.84)
    sparkle(p, 18.8, 6.6, 1.0, '#ffffff', 0.9)
    sparkle(p, 5.0, 9.6, 0.76, '#ffe9b0', 0.76)
    sparkle(p, 20.0, 16.8, 0.66, '#fff6d0', 0.72)


def ic_lock(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.6, 1.4)
    p.glow(12.0, 14.6, 11.6, '#ffd27a', 0.36, 1.8)
    # shackle
    shackle = catmull([(8.2, 11.4), (8.2, 7.6), (9.4, 5.2), (11.2, 4.0), (12.8, 4.0), (14.6, 5.2), (15.8, 7.6), (15.8, 11.4)], 8)
    wire_tube(p, shackle, 1.05, SILVER, 0.56, hl=0.64)
    p.over(stroke_mask(p, [(9.0, 5.0), (9.6, 4.4)], 0.5), '#ffffff', 0.6)
    # lock body
    body = p.rrect(12.0, 15.6, 12.6, 10.4, 2.5)
    p.ink_rrect(12.0, 15.6, 12.6, 10.4, 2.5, ow=0.62)
    mb = p.rrect(12.0, 15.6, 12.6, 10.4, 2.5)
    p.over(mb, p.grad([(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], (5.6, 10.4), (18.4, 20.8)))
    p.over(mb * p.soft_ellipse(8.6, 11.4, 4.0, 2.2, 1.4), '#ffffff', 0.42)
    p.over(mb * p.soft_ellipse(16.4, 19.0, 3.6, 2.6, 1.4), '#3a2206', 0.42)
    # beveled rim
    rim = rrect_ring(p, 12.0, 15.6, 10.8, 8.6, 1.8, 0.62) * mb
    p.over(rim, p.grad([(0.0, '#fff9c4'), (0.3, '#ffd86a'), (0.6, '#d9962a'), (0.85, '#945a16'), (1.0, '#5c3808')], (7.0, 12.4), (17.0, 18.8)))
    p.over(rim * p.soft_ellipse(8.8, 12.2, 3.6, 1.4, 1.4), '#ffffff', 0.6)
    # keyhole with amber glow
    p.add(mb * p.soft(12.0, 15.2, 4.2, 1.6), '#ffe07a', 0.42)
    p.ink_disc(12.0, 15.0, 1.7, 0.44, INK, 0.94)
    kh = p.disc(12.0, 15.0, 1.7)
    p.over(kh, p.rgrad(12.0, 15.0, 2.6, [(0, '#3a4a66'), (0.4, '#1c2538'), (0.75, '#0c101c'), (1.0, '#05070c')], fx=11.4, fy=14.4))
    p.over(stroke_mask(p, [(11.1, 14.4), (12.4, 13.9)], 0.32) * kh, '#9fb2cc', 0.55)
    p.over(p.rrect(12.0, 16.2, 0.98, 2.2, 0.46), '#101828', 0.92)
    p.over(p.rrect(11.6, 16.0, 0.4, 1.4, 0.2), '#5c7398', 0.5)
    p.over(p.disc(12.0, 15.0, 0.62), '#ffe6a8', 0.72)
    p.add(p.soft(12.0, 15.0, 2.0, 1.5), '#ffd06a', 0.45)
    # rivets
    for (rx, ry) in ((7.4, 12.2), (16.6, 12.2), (7.4, 19.0), (16.6, 19.0)):
        p.ink_disc(rx, ry, 0.56, 0.26, INK, 0.84)
        p.over(p.disc(rx, ry, 0.56), p.rgrad(rx, ry, 0.9, [(0, '#ffffff'), (0.45, '#ffd970'), (1, '#8a5412')], fx=rx - 0.16, fy=ry - 0.18))
        p.over(p.disc(rx - 0.16, ry - 0.17, 0.2), '#ffffff', 0.85)
    sparkle(p, 19.4, 6.0, 0.94, '#ffffff', 0.88)
    sparkle(p, 4.8, 13.4, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 17.4, 19.6, 0.6, '#fff6d0', 0.68)


def ic_barrel(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.4, 1.4)
    p.glow(12.0, 12.0, 11.0, '#ffd29a', 0.24, 1.8)
    # barrel staves
    barrel = [(6.4, 4.8), (9.0, 4.0), (15.0, 4.0), (17.6, 4.8), (18.6, 12.0), (17.6, 19.2), (15.0, 20.0), (9.0, 20.0), (6.4, 19.2), (5.4, 12.0)]
    p.stroke(barrel, 1.0, INK, 0.94, True)
    mb = p.poly(barrel)
    p.over(mb, p.grad([(0.0, '#f4d09c'), (0.24, '#ddb078'), (0.5, '#b2844c'), (0.74, '#845a2c'), (0.88, '#5c3b1c'), (1.0, '#3c2410')], (5.4, 4.0), (18.6, 20.2)))
    # stave seams
    for sx in (8.4, 10.4, 12.0, 13.6, 15.6):
        pts = catmull([(sx - 0.5, 4.6), (sx - 0.7, 12.0), (sx - 0.5, 19.4)], 5)
        p.over(stroke_mask(p, pts, 0.34) * mb, '#3f2510', 0.62)
        p.over(stroke_mask(p, [(x + 0.36, y) for (x, y) in pts], 0.2) * mb, '#f8e0b8', 0.46)
    # lid top ellipse
    p.over(p.rrect(12.0, 4.8, 6.4, 1.5, 0.72) * mb, '#2c1c0c', 0.72)
    p.over(p.rrect(12.0, 4.85, 5.2, 0.7, 0.35) * mb, '#c49a62', 0.5)
    # iron hoops
    for yy, bulge in ((7.6, 0.7), (16.0, 0.7)):
        hoop = catmull([(5.9, yy - bulge), (8.6, yy + 0.3), (12.0, yy + 0.85), (15.4, yy + 0.3), (18.1, yy - bulge)], 8)
        p.stroke(hoop, 2.6, INK, 0.93, True)
        p.stroke(hoop, 1.72, '#a9b9cf', 1.0, True)
        p.stroke([(x - 0.3, y - 0.36) for (x, y) in hoop], 0.76, '#f4f9ff', 0.82, True)
        p.stroke([(x + 0.36, y + 0.5) for (x, y) in hoop], 0.7, '#3d4c66', 0.6, True)
        for k in range(3):
            t = 0.22 + k * 0.28
            i0 = int(t * (len(hoop) - 1))
            rx2, ry2 = hoop[i0][0], hoop[i0][1]
            p.ink_disc(rx2, ry2, 0.52, 0.24, INK, 0.86)
            p.over(p.disc(rx2, ry2, 0.52), p.rgrad(rx2, ry2, 0.86, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx2 - 0.14, fy=ry2 - 0.16))
            p.over(p.disc(rx2 - 0.14, ry2 - 0.15, 0.18), '#ffffff', 0.85)
    # brass tap on the front
    p.ink_disc(12.0, 12.0, 1.66, 0.44, INK, 0.93)
    tap = p.disc(12.0, 12.0, 1.66)
    p.over(tap, p.rgrad(12.0, 12.0, 2.6, [(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], fx=11.3, fy=11.2))
    p.over(tap * p.ring(12.0, 12.0, 1.16, 0.38), '#5c3808', 0.62)
    p.over(tap * p.soft_ellipse(11.3, 11.2, 1.0, 0.7, 1.4), '#ffffff', 0.6)
    p.over(p.disc(12.0, 12.0, 0.56), '#2a1608', 0.86)
    p.over(p.disc(11.7, 11.7, 0.28), '#ffe6a8', 0.85)
    p.over(p.capsule(12.0, 13.8, 12.0, 15.4, 0.52, 0.52), '#3a2206', 0.85)
    p.over(p.capsule(12.0, 13.8, 12.0, 15.2, 0.3, 0.3), '#ffd970', 0.9)
    sparkle(p, 18.6, 5.6, 0.92, '#fff6d8', 0.86)
    sparkle(p, 5.4, 9.8, 0.68, '#ffe9c8', 0.72)
    sparkle(p, 17.4, 19.4, 0.6, '#fff6d0', 0.68)


def ic_woodcrate(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.8, 1.4)
    p.glow(12.0, 12.0, 11.0, '#ffd29a', 0.24, 1.8)
    # lid
    lid = p.rrect(12.0, 6.8, 14.4, 3.0, 1.2)
    p.ink_rrect(12.0, 6.8, 14.4, 3.0, 1.2, ow=0.58)
    ml = p.rrect(12.0, 6.8, 14.4, 3.0, 1.2)
    p.over(ml, p.grad([(0.0, '#f6d4a2'), (0.26, '#ddb079'), (0.52, '#b48650'), (0.78, '#855b30'), (1.0, '#5b3a1a')], (5.2, 4.8), (18.8, 8.8)))
    p.over(stroke_mask(p, [(5.8, 5.9), (12.0, 5.5), (18.2, 5.9)], 0.62) * ml, '#fff3d0', 0.62)
    p.over(stroke_mask(p, [(6.0, 7.8), (18.0, 7.8)], 0.4) * ml, '#4e2e14', 0.56)
    # main box
    box = p.rrect(12.0, 14.8, 14.2, 11.4, 1.2)
    p.ink_rrect(12.0, 14.8, 14.2, 11.4, 1.2, ow=0.6)
    mbx = p.rrect(12.0, 14.8, 14.2, 11.4, 1.2)
    p.over(mbx, p.grad([(0.0, '#f0ca92'), (0.22, '#d8a468'), (0.48, '#ac7c46'), (0.72, '#80582c'), (0.88, '#5c3a1a'), (1.0, '#3e260e')], (5.2, 9.4), (18.8, 20.4)))
    # plank seams
    for yy in (10.4, 19.2):
        p.over(stroke_mask(p, [(6.2, yy), (17.8, yy)], 0.4) * mbx, '#3f2510', 0.68)
        p.over(stroke_mask(p, [(6.4, yy - 0.4), (17.6, yy - 0.4)], 0.24) * mbx, '#f6dcae', 0.5)
    # cross braces
    for (a, b) in (((6.0, 10.9), (18.0, 19.0)), ((18.0, 10.9), (6.0, 19.0))):
        p.stroke([a, b], 1.9, '#3f2510', 0.9)
        p.stroke([a, b], 1.28, '#d9aa70', 1.0)
        p.stroke([(a[0] - 0.3, a[1] - 0.3), (b[0] - 0.3, b[1] - 0.3)], 0.5, '#fff0d0', 0.75)
    # iron corner nails
    for (rx, ry) in ((6.4, 10.2), (17.6, 10.2), (6.4, 19.6), (17.6, 19.6)):
        p.ink_disc(rx, ry, 0.62, 0.28, INK, 0.9)
        p.over(p.disc(rx, ry, 0.62), p.rgrad(rx, ry, 0.98, [(0, '#ffffff'), (0.45, '#b9c8e4'), (1, '#45587c')], fx=rx - 0.18, fy=ry - 0.2))
        p.over(p.disc(rx - 0.18, ry - 0.2, 0.22), '#ffffff', 0.8)
    sparkle(p, 18.8, 5.4, 0.9, '#ffffff', 0.86)
    sparkle(p, 5.2, 11.0, 0.68, '#ffe9c8', 0.72)
    sparkle(p, 17.0, 19.0, 0.6, '#fff6d0', 0.68)


def ic_key(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.2, 1.4)
    p.glow(12.4, 12.4, 11.2, '#ffe08a', 0.36, 1.8)
    ang = -0.78
    bx, by = 7.4, 8.2
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    tipx, tipy = T(16.6, 0.0)
    # shaft
    wire_tube(p, [T(1.8, 0), T(16.6, 0)], 1.0, GOLD, 0.58, hl=0.62)
    # teeth
    for (u, L) in ((11.4, 2.4), (13.8, 2.1), (15.9, 1.8)):
        t0 = T(u, 0)
        t1 = T(u + 0.5, L)
        wire_tube(p, [t0, t1], 0.72, GOLD, 0.52, hl=0.6)
        p.over(p.disc(t1[0], t1[1], 0.72), p.rgrad(t1[0], t1[1], 1.2, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=t1[0] - 0.24, fy=t1[1] - 0.26))
        p.over(p.disc(t1[0] - 0.22, t1[1] - 0.24, 0.24), '#ffffff', 0.8)
    # bow ring
    bxr, byr = bx, by
    p.ink_disc(bxr, byr, 4.1, 0.6, INK, 0.95)
    bowm = p.disc(bxr, byr, 4.1)
    p.over(bowm, p.rgrad(bxr, byr, 6.4, [(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], fx=bxr - 1.0, fy=byr - 1.1))
    p.over(bowm * p.soft_ellipse(bxr - 1.4, byr - 1.6, 2.2, 1.6, 1.5), '#ffffff', 0.5)
    # hole in the bow
    p.ink_disc(bxr, byr, 2.4, 0.48, INK, 0.93)
    hole = p.disc(bxr, byr, 2.4)
    p.over(hole, p.rgrad(bxr, byr, 3.4, [(0, '#3a4c72'), (0.4, '#1a2742'), (0.75, '#0b1224'), (1.0, '#050814')], fx=bxr - 0.6, fy=byr - 0.7))
    p.over(hole * p.soft_ellipse(bxr - 1.0, byr - 1.2, 1.2, 0.9, 1.4), '#8fa8cc', 0.38)
    # ornate inner ring beads
    for k in range(6):
        a = k * math.pi / 3 + 0.42
        rx2, ry2 = bxr + 3.1 * math.cos(a), byr + 3.1 * math.sin(a)
        p.over(p.disc(rx2, ry2, 0.46) * bowm, '#fff3b4', 0.92)
        p.over(p.disc(rx2 - 0.12, ry2 - 0.14, 0.24) * bowm, '#ffffff', 0.85)
    # collar where shaft meets bow
    c0 = T(2.4, 0)
    p.ink_disc(c0[0], c0[1], 1.42, 0.44, INK, 0.93)
    p.over(p.disc(c0[0], c0[1], 1.42), p.rgrad(c0[0], c0[1], 2.2, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=c0[0] - 0.4, fy=c0[1] - 0.44))
    p.over(p.disc(c0[0] - 0.4, c0[1] - 0.44, 0.36), '#ffffff', 0.78)
    sparkle(p, tipx + 0.4, tipy - 0.2, 0.96, '#ffffff', 0.9)
    sparkle(p, 17.6, 6.4, 0.74, '#ffe9b0', 0.76)
    sparkle(p, 3.4, 15.8, 0.66, '#fff6d0', 0.7)


def ic_flame(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 5.8, 1.3)
    p.glow(12.0, 11.6, 12.6, '#ff8a2a', 0.48, 1.8)
    p.glow(12.0, 12.4, 8.2, '#ffe07a', 0.38, 1.6)
    # ember base glow
    p.add(p.soft(12.0, 19.0, 5.6, 1.5), '#ff7a2a', 0.52)
    flame = [(12.0, 1.8), (13.6, 4.4), (15.6, 6.8), (16.5, 9.4), (16.2, 12.6), (15.0, 15.4), (13.6, 18.2), (12.0, 19.6), (10.2, 18.4), (8.6, 15.8), (7.6, 12.8), (7.7, 9.8), (8.9, 7.4), (9.6, 9.4), (10.6, 8.4), (10.4, 6.2), (11.2, 4.0)]
    p.stroke(flame, 1.16, INK, 0.94, True)
    mf = p.poly(flame)
    p.over(mf, p.grad([(0.0, '#fff8c4'), (0.2, '#ffd874'), (0.44, '#ffa838'), (0.68, '#f46522'), (0.86, '#c0390f'), (1.0, '#8a2408')], (12.0, 1.8), (12.0, 19.6)))
    p.over(mf * p.soft_ellipse(11.6, 12.4, 3.0, 4.2, 1.4), '#ffe9a8', 0.42)
    core = [(12.0, 6.6), (13.3, 8.6), (13.9, 11.4), (13.6, 14.2), (12.8, 16.6), (12.0, 17.8), (11.1, 16.6), (10.3, 14.2), (10.0, 11.4), (10.6, 8.6)]
    cm = p.poly(core)
    p.over(cm, p.grad([(0, '#ffffff'), (0.35, '#fffbe0'), (0.68, '#ffe27a'), (0.9, '#ffb73a'), (1, '#f08a20')], (12.0, 6.6), (12.0, 17.8)), 0.95)
    p.over(p.disc(12.0, 12.6, 0.66), '#ffffff', 0.88)
    p.over(p.disc(11.7, 11.4, 1.3), '#ffffff', 0.4)
    # embers flying off
    for (ex, ey, r) in ((18.4, 5.4, 0.36), (20.0, 9.4, 0.32), (18.8, 14.0, 0.3), (5.4, 6.2, 0.32), (3.8, 11.2, 0.28), (5.0, 16.4, 0.26), (15.6, 2.2, 0.26), (20.4, 17.8, 0.22)):
        p.add(p.soft(ex, ey, r * 3.6, 1.5), '#ffd070', 0.62)
        p.over(p.disc(ex, ey, r), '#fff2b4', 0.96)
        p.over(p.disc(ex, ey, r * 0.5), '#ffffff', 0.9)
    sparkle(p, 19.0, 4.2, 0.94, '#fff6d0', 0.88)
    sparkle(p, 4.6, 12.4, 0.7, '#ffe8b0', 0.74)


def ic_journal(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 7.4, 1.4)
    p.glow(12.0, 12.0, 10.8, '#ffe0a0', 0.24, 1.8)
    # ribbon bookmark
    rib = [(14.6, 18.8), (16.2, 18.8), (16.5, 22.6), (15.5, 21.9), (14.6, 22.8)]
    p.ink_poly(rib, 0.48)
    mr2 = p.poly(rib)
    p.over(mr2, p.grad([(0, '#9fe0ff'), (0.4, '#3fa8e8'), (0.8, '#1c66b8'), (1, '#12448a')], (14.6, 18.8), (16.4, 22.6)))
    p.over(stroke_mask(p, [(15.0, 19.4), (15.5, 21.8)], 0.3) * mr2, '#d0f4ff', 0.6)
    # left page
    lp = [(4.2, 5.6), (12.0, 6.8), (12.0, 20.4), (4.4, 19.2)]
    p.stroke(lp, 0.9, INK, 0.93, True)
    mlp = p.poly(lp)
    p.over(mlp, p.grad([(0.0, '#ffffff'), (0.3, '#f6ecd4'), (0.6, '#e2cc9e'), (0.82, '#c2a878'), (1.0, '#96804e')], (4.2, 5.4), (12.0, 20.4)))
    # right page
    rp = [(12.0, 6.8), (19.8, 5.6), (19.6, 19.2), (12.0, 20.4)]
    p.stroke(rp, 0.9, INK, 0.93, True)
    mrp = p.poly(rp)
    p.over(mrp, p.grad([(0.0, '#fff8e0'), (0.3, '#f2e2bc'), (0.6, '#dcc494'), (0.82, '#b9a070'), (1.0, '#8f7846')], (12.0, 6.6), (19.8, 20.4)))
    # leather cover edges (peeking behind the pages)
    p.stroke([(3.6, 5.2), (12.0, 6.4), (20.4, 5.2), (20.2, 19.8), (12.0, 21.0), (3.8, 19.8)], 0.0, INK, 0.0)
    cover = p.poly([(3.6, 4.4), (12.0, 5.6), (20.4, 4.4), (20.4, 5.2), (12.0, 6.4), (3.6, 5.2)])
    p.over(cover, p.grad([(0, '#d1604e'), (0.4, '#9c3a30'), (0.8, '#661e1e'), (1, '#421214')], (4.0, 4.4), (20.0, 6.2)), 0.96)
    # spine shading and page gutter
    p.over(stroke_mask(p, [(12.0, 7.2), (12.0, 20.0)], 1.1) * np.maximum(mlp, mrp), '#6a4a1e', 0.5)
    p.over(stroke_mask(p, [(12.0, 7.4), (12.0, 19.8)], 0.5) * np.maximum(mlp, mrp), '#3a2508', 0.55)
    # handwriting lines
    for k in range(4):
        yy = 9.6 + k * 2.4
        p.over(stroke_mask(p, [(5.4, yy), (10.6, yy + 0.9)], 0.38) * mlp, '#6b5230', 0.62)
        p.over(stroke_mask(p, [(5.4, yy + 0.36), (10.2, yy + 1.2)], 0.22) * mlp, '#b9a070', 0.55)
        p.over(stroke_mask(p, [(13.6, yy + 0.9), (18.4, yy)], 0.38) * mrp, '#6b5230', 0.62)
        p.over(stroke_mask(p, [(13.8, yy + 1.16), (18.2, yy + 0.32)], 0.22) * mrp, '#b9a070', 0.55)
    # glowing rune sigil on the left page
    sx, sy = 7.4, 15.2
    p.add(p.soft(sx, sy, 3.8, 1.5), '#5fc8ff', 0.42)
    p.over(p.ring(sx, sy, 2.15, 0.48) * mlp, '#1c3a70', 0.62)
    p.over(p.ring(sx, sy, 2.15, 0.3) * mlp, '#6fe0ff', 0.9)
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 1.36 if i % 2 == 0 else 0.42
        star.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
    p.over(p.poly(star) * mlp, p.grad([(0, '#ffffff'), (0.45, '#d4f8ff'), (1, '#4fb0e8')], (sx - 1.4, sy - 1.4), (sx + 1.4, sy + 1.4)))
    p.over(p.disc(sx - 0.1, sy - 0.1, 0.34) * mlp, '#ffffff', 0.92)
    # page corners curling
    p.over(stroke_mask(p, [(4.6, 19.4), (6.0, 17.2), (6.8, 19.8)], 0.4) * mlp, '#7a6338', 0.5)
    p.over(stroke_mask(p, [(17.6, 19.6), (16.4, 17.6), (15.6, 19.9)], 0.36) * mrp, '#7a6338', 0.5)
    sparkle(p, 19.8, 3.8, 0.9, '#ffffff', 0.86)
    sparkle(p, 4.0, 8.0, 0.68, '#ffe9c8', 0.72)
    sparkle(p, 17.4, 8.0, 0.6, '#d0f4ff', 0.68)


def ic_shield(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.6, 6.4, 1.4)
    p.glow(12.0, 11.6, 11.4, '#9cc8ff', 0.24, 1.8)
    # shield body
    sh = [(12.0, 2.4), (19.2, 5.0), (19.6, 8.4), (19.2, 12.2), (17.8, 15.6), (15.4, 18.6), (12.0, 21.2), (8.6, 18.6), (6.2, 15.6), (4.8, 12.2), (4.4, 8.4), (4.8, 5.0)]
    p.stroke(sh, 1.05, INK, 0.94, True)
    ms = p.poly(sh)
    p.over(ms, p.grad([(0.0, '#ffffff'), (0.18, '#e6effb'), (0.42, '#b3c5e0'), (0.66, '#8096ba'), (0.84, '#566a92'), (1.0, '#36466c')], (6.0, 3.6), (18.2, 20.6)))
    # gold rim border
    rim = np.clip(p.poly([(12.0, 3.5), (18.1, 5.7), (18.5, 8.6), (18.1, 12.0), (16.8, 15.0), (14.8, 17.6), (12.0, 19.8), (9.2, 17.6), (7.2, 15.0), (5.9, 12.0), (5.5, 8.6), (5.9, 5.7)]) - p.poly([(12.0, 5.4), (16.6, 7.1), (16.9, 8.8), (16.6, 11.6), (15.5, 14.2), (13.8, 16.5), (12.0, 18.2), (10.2, 16.5), (8.5, 14.2), (7.4, 11.6), (7.1, 8.8), (7.4, 7.1)]), 0.0, 1.0)
    p.over(rim, p.grad([(0.0, '#fff9c4'), (0.24, '#ffdc74'), (0.48, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], (6.0, 3.6), (18.4, 20.4)))
    p.over(rim * p.soft(8.6, 4.8, 5.0, 1.4), '#ffffff', 0.62)
    p.over(rim * p.soft(16.6, 17.6, 5.0, 1.4), '#3a2206', 0.52)
    # inner shield face
    inner = [(12.0, 5.4), (16.6, 7.1), (16.9, 8.8), (16.6, 11.6), (15.5, 14.2), (13.8, 16.5), (12.0, 18.2), (10.2, 16.5), (8.5, 14.2), (7.4, 11.6), (7.1, 8.8), (7.4, 7.1)]
    p.stroke(inner, 0.76, '#5c3808', 0.86, True)
    mi = p.poly(inner)
    p.over(mi, p.grad([(0.0, '#fbfdff'), (0.24, '#d8e6f6'), (0.5, '#a3b8d6'), (0.76, '#7088ac'), (1.0, '#465a80')], (7.4, 5.4), (16.6, 18.0)))
    p.over(mi * p.soft_ellipse(9.4, 8.2, 3.0, 2.6, 1.5), '#ffffff', 0.55)
    p.over(mi * p.soft_ellipse(14.6, 14.8, 3.4, 3.6, 1.4), '#2c3c5c', 0.4)
    # embossed chevron emblem
    chev = [(12.0, 7.0), (16.0, 11.0), (16.0, 13.6), (12.0, 9.6), (8.0, 13.6), (8.0, 11.0)]
    p.stroke(chev, 0.86, '#3c5276', 0.86, True)
    mc = p.poly(chev)
    p.over(mc, p.grad([(0.0, '#ffffff'), (0.25, '#e8f2fc'), (0.5, '#b9cbe4'), (0.75, '#7e95b8'), (1.0, '#4e6288')], (8.0, 7.0), (16.0, 13.6)))
    p.over(stroke_mask(p, [(8.4, 11.2), (12.0, 7.6)], 0.64) * mc, '#ffffff', 0.8)
    # gold boss gem at the shield heart
    gem(p, 12.0, 14.6, 1.65, CRIMSON, facets=5, ang=0.4, ink_w=0.44, glint=False)
    p.over(p.disc(11.72, 14.3, 0.44), '#ffffff', 0.86)
    p.add(p.soft(12.0, 14.6, 2.6, 1.5), '#ff6a5c', 0.36)
    # rivets on the rim
    for (rx, ry) in ((12.0, 3.8), (18.3, 5.7), (17.9, 12.2), (15.4, 17.4), (12.0, 20.6), (8.6, 17.4), (6.1, 12.2), (5.7, 5.7)):
        p.ink_disc(rx, ry, 0.5, 0.24, INK, 0.86)
        p.over(p.disc(rx, ry, 0.5), p.rgrad(rx, ry, 0.84, [(0, '#fff8c8'), (0.42, '#ffd564'), (0.85, '#c98a25'), (1, '#75480d')], fx=rx - 0.14, fy=ry - 0.16))
        p.over(p.disc(rx - 0.14, ry - 0.15, 0.18), '#ffffff', 0.85)
    sparkle(p, 17.6, 4.4, 0.94, '#ffffff', 0.88)
    sparkle(p, 6.4, 8.0, 0.72, '#e0f4ff', 0.74)
    sparkle(p, 16.4, 16.6, 0.6, '#fff6d0', 0.68)


def ic_bolt(p):
    backdrop(p, 12, 12.3, 12.0)
    p.glow(12.0, 12.0, 12.6, '#ffe04a', 0.52, 1.8)
    p.glow(12.0, 12.0, 8.0, '#fff6b0', 0.44, 1.6)
    bolt = [(14.6, 1.8), (6.0, 13.0), (11.1, 13.0), (8.2, 22.2), (18.0, 10.2), (12.9, 10.2), (15.8, 1.8)]
    p.stroke(bolt, 1.16, INK, 0.94, True)
    mb = p.poly(bolt)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.2, '#fff6c0'), (0.42, '#ffdf58'), (0.64, '#ffb92a'), (0.84, '#e08a12'), (1.0, '#9a5a0a')], (7.4, 2.2), (16.4, 21.6)))
    p.over(mb * p.soft_ellipse(9.4, 8.2, 2.6, 3.0, 1.4), '#ffffff', 0.6)
    p.over(mb * p.soft_ellipse(14.4, 17.0, 2.8, 3.2, 1.4), '#8a4e08', 0.4)
    p.over(stroke_mask(p, [(11.4, 12.2), (10.0, 15.2), (10.6, 15.6)], 0.5) * mb, '#ffffff', 0.7)
    p.over(stroke_mask(p, [(8.4, 20.4), (16.0, 12.2)], 0.44) * mb, '#ffe8a0', 0.5)
    p.over(p.disc(13.4, 3.4, 0.5) * mb, '#ffffff', 0.8)
    sparkle(p, 19.4, 4.8, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.8, 10.2, 0.72, '#fff2b4', 0.76)
    sparkle(p, 18.4, 19.6, 0.62, '#ffe9b0', 0.68)


def ic_mana(p):
    backdrop(p, 12, 12.3, 12.0)
    ground_shadow(p, 12.0, 21.4, 5.8, 1.3)
    p.glow(12.0, 12.4, 12.4, '#4fb8ff', 0.5, 1.8)
    p.glow(12.0, 13.0, 8.2, '#9fe4ff', 0.36, 1.6)
    drop = [(12.0, 2.0), (13.6, 4.8), (15.8, 7.6), (17.2, 10.4), (17.4, 13.4), (16.4, 16.4), (14.4, 18.8), (12.0, 20.4), (9.6, 18.8), (7.6, 16.4), (6.6, 13.4), (6.8, 10.4), (8.2, 7.6), (10.4, 4.8)]
    p.stroke(drop, 1.14, INK, 0.94, True)
    md = p.poly(drop)
    p.over(md, p.grad([(0.0, '#ffffff'), (0.2, '#d4f8ff'), (0.44, '#7ce0ff'), (0.68, '#3ba8e8'), (0.86, '#2568b8'), (1.0, '#123f7a')], (12.0, 2.2), (12.0, 20.2)))
    p.over(md * p.soft_ellipse(10.4, 9.6, 2.8, 3.2, 1.4), '#ffffff', 0.4)
    # bright heart
    p.add(md * p.soft(12.4, 14.0, 3.6, 1.5), '#c8f6ff', 0.6)
    p.over(md * p.soft_ellipse(12.2, 15.0, 2.4, 2.8, 1.5), '#e8fcff', 0.55)
    # crescent reflection
    hlpts = [(9.0, 10.4), (9.6, 8.2), (10.8, 6.2), (11.9, 5.0)]
    hm = stroke_mask(p, catmull(hlpts, 5), 1.0) * md
    p.over(hm, '#ffffff', 0.8)
    p.over(p.disc(9.0, 8.6, 0.66) * md, '#ffffff', 0.88)
    # swirl inside the drop
    pts = []
    for t in np.linspace(0.0, 2.6, 14):
        rr = 0.4 + 2.1 * t / 2.6
        pts.append((12.3 + rr * math.cos(t + 0.4), 14.6 + rr * 0.85 * math.sin(t + 0.4)))
    sm = stroke_mask(p, pts, 0.62) * md
    p.over(sm, '#d4f8ff', 0.62)
    p.over(stroke_mask(p, pts, 0.26) * md, '#ffffff', 0.72)
    # orbiting sparkles
    sparkle(p, 19.2, 5.0, 0.96, '#ffffff', 0.9)
    sparkle(p, 4.6, 9.2, 0.76, '#c8f4ff', 0.78)
    sparkle(p, 19.4, 16.0, 0.7, '#e0fbff', 0.72)
    sparkle(p, 5.4, 17.4, 0.62, '#ffffff', 0.7)
    p.over(p.disc(16.2, 18.2, 0.4), '#ffe6a8', 0.9)


def ability_well(p, glow_col, well_stops, glow_a=0.55):
    p.glow(12.0, 12.0, 13.4, glow_col, glow_a, 1.8)
    p.ink_disc(12.0, 12.0, 10.9, 0.62, INK, 0.95)
    base = p.disc(12.0, 12.0, 10.9)
    p.over(base, p.grad([(0.0, '#fff8d0'), (0.22, '#ffe278'), (0.46, '#f2b741'), (0.68, '#c88926'), (0.86, '#945d18'), (1.0, '#5a350c')], (6.0, 4.6), (18.6, 20.0)))
    rim = p.ring(12.0, 12.0, 9.5, 1.25)
    p.over(rim, p.grad([(0.0, '#fffbe0'), (0.3, '#ffe078'), (0.6, '#dc9c30'), (0.85, '#9a6118'), (1.0, '#603c0c')], (5.0, 4.0), (19.4, 20.2)))
    p.over(rim * p.soft(8.0, 6.0, 5.0, 1.4), '#ffffff', 0.6)
    p.over(rim * p.soft(16.4, 17.4, 5.0, 1.4), '#3a2206', 0.5)
    well = p.disc(12.0, 12.0, 8.6)
    p.over(well, p.rgrad(12.0, 12.0, 11.4, well_stops, fx=10.2, fy=9.8))
    p.over(well * p.ring(12.0, 12.0, 7.9, 0.55), '#000000', 0.26)
    return well


def ic_ability_blink(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#8a5cff', [(0.0, '#4a3a86'), (0.35, '#2f2462'), (0.7, '#1c1846'), (1.0, '#0c0a26')], 0.6)
    cx, cy, rx, ry = 12.0, 11.6, 5.2, 7.5
    p.add(well * p.soft(cx, cy, 8.6, 1.5), '#7fe0ff', 0.34)
    # portal ring
    outer = p.ellipse(cx, cy, rx + 0.6, ry + 0.6)
    inner = p.ellipse(cx, cy, rx - 0.62, ry - 0.62)
    p.over(np.clip(outer - inner, 0, 1), INK, 0.94)
    ringm = np.clip(p.ellipse(cx, cy, rx, ry) - p.ellipse(cx, cy, rx - 1.2, ry - 1.2), 0, 1)
    p.over(ringm, p.grad([(0.0, '#ffffff'), (0.18, '#d4f8ff'), (0.42, '#7ce0ff'), (0.6, '#4f9cff'), (0.8, '#7a5cf0'), (1.0, '#3a2a9a')], (cx - 4.6, cy - 6.6), (cx + 4.6, cy + 6.6)))
    p.over(ringm * p.soft(cx - 2.0, cy - 3.2, 4.0, 1.4), '#ffffff', 0.62)
    p.over(ringm * p.soft(cx + 2.2, cy + 3.4, 4.0, 1.4), '#241a6a', 0.5)
    # swirling vortex inside the oval
    voidm = p.ellipse(cx, cy, rx - 1.2, ry - 1.2)
    p.over(voidm, p.rgrad(cx, cy, 8.4, [(0.0, '#c8b4ff'), (0.18, '#7a5cf0'), (0.42, '#3a2ac0'), (0.68, '#221874'), (0.88, '#140f40'), (1.0, '#08061c')], fx=cx - 0.6, fy=cy - 1.2))
    for s in (-1, 1):
        pts = []
        for t in np.linspace(0.0, 2.3, 14):
            rr = 0.5 + (rx - 1.6) * t / 2.3
            pts.append((cx + s * rr * math.cos(t + 0.5), cy + rr * 0.86 * math.sin(t + 0.5)))
        sm = stroke_mask(p, pts, 0.72) * voidm
        p.over(sm, '#b8a0ff', 0.55)
        p.over(stroke_mask(p, pts, 0.3) * voidm, '#ffffff', 0.72)
    # white-hot star at the portal heart
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 2.6 if i % 2 == 0 else 0.6
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.stroke(star, 0.74, INK, 0.82, True)
    ms = p.poly(star)
    p.over(ms, p.grad([(0, '#ffffff'), (0.4, '#e8fcff'), (0.7, '#a8f0ff'), (1, '#5cc8ff')], (cx - 1.6, cy - 1.6), (cx + 1.6, cy + 1.6)))
    p.over(p.disc(cx, cy, 0.9), '#ffffff', 0.95)
    p.add(p.soft(cx, cy, 4.0, 1.5), '#8ce8ff', 0.42)
    # trailing teleport streaks
    for (a, b, w) in (((2.0, 14.6), (3.8, 14.2), 0.44), ((2.4, 10.2), (4.0, 10.0), 0.38), ((20.0, 13.6), (21.8, 13.2), 0.4), ((19.8, 8.8), (21.2, 8.6), 0.34)):
        p.stroke([a, b], w + 0.24, '#7a5cf0', 0.55)
        p.stroke([a, b], w, '#e0f6ff', 0.9)
    sparkle(p, 20.4, 4.4, 0.9, '#ffffff', 0.88)
    sparkle(p, 4.2, 16.6, 0.7, '#c8b4ff', 0.76)
    sparkle(p, 17.8, 18.6, 0.62, '#8ce8ff', 0.68)


def ic_ability_frost_nova(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#6fd8ff', [(0.0, '#3f6aa6'), (0.35, '#254878'), (0.7, '#163058'), (1.0, '#0a1c38')], 0.6)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, cy, 8.4, 1.5), '#7fe8ff', 0.4)
    # crystal spikes bursting out over the rim
    for k in range(8):
        a = k * math.pi / 4 + 0.39
        tx, ty = cx + 11.5 * math.cos(a), cy + 11.5 * math.sin(a)
        bx1, by1 = cx + 6.9 * math.cos(a - 0.2), cy + 6.9 * math.sin(a - 0.2)
        bx2, by2 = cx + 6.9 * math.cos(a + 0.2), cy + 6.9 * math.sin(a + 0.2)
        poly = [(bx1, by1), (cx + 8.4 * math.cos(a - 0.07), cy + 8.4 * math.sin(a - 0.07)), (tx, ty), (cx + 8.4 * math.cos(a + 0.07), cy + 8.4 * math.sin(a + 0.07)), (bx2, by2)]
        p.stroke(poly, 0.7, INK, 0.93, True)
        m = p.poly(poly)
        p.over(m, p.grad([(0.0, '#ffffff'), (0.3, '#d4f8ff'), (0.62, '#7ce0ff'), (0.86, '#3ba8e8'), (1.0, '#123f7a')], (bx1 - 1.2, by1 - 1.2), (tx + 1.2, ty + 1.2)))
        p.over(stroke_mask(p, [(cx + 7.4 * math.cos(a - 0.05), cy + 7.4 * math.sin(a - 0.05)), (tx - 0.8 * math.cos(a), ty - 0.8 * math.sin(a))], 0.6) * m, '#ffffff', 0.72)
    # inner thin ring
    p.over(well * p.ring(cx, cy, 4.6, 0.46), '#7ce0ff', 0.6)
    p.over(well * p.ring(cx, cy, 4.6, 0.22), '#ffffff', 0.75)
    # snowflake arms with branches
    for k in range(8):
        a = k * math.pi / 4
        ex, ey = cx + 5.6 * math.cos(a), cy + 5.6 * math.sin(a)
        neon(p, [(cx + 0.5 * math.cos(a), cy + 0.5 * math.sin(a)), (cx + 3.2 * math.cos(a), cy + 3.2 * math.sin(a)), (ex, ey)], 0.82, '#bfe8ff', core='#ffffff', glow='#4fc8ff', alpha=0.95)
        for br in (0.72, 1.34):
            bx3, by3 = cx + br * math.cos(a), cy + br * math.sin(a)
            for s in (-1, 1):
                ox, oy = bx3 + 1.5 * math.cos(a + s * 1.02), by3 + 1.5 * math.sin(a + s * 1.02)
                neon(p, [(bx3, by3), (ox, oy)], 0.62, '#bfe8ff', core='#ffffff', glow='#4fc8ff', alpha=0.92)
    # bright core crystal
    gem(p, cx, cy, 2.0, CYAN, facets=6, ang=0.5, ink_w=0.4, glint=False)
    p.over(p.disc(cx - 0.5, cy - 0.55, 0.5), '#ffffff', 0.9)
    p.add(p.soft(cx, cy, 3.2, 1.5), '#a8f0ff', 0.44)
    sparkle(p, 19.6, 4.4, 0.92, '#ffffff', 0.88)
    sparkle(p, 4.4, 18.6, 0.7, '#d4f8ff', 0.76)
    sparkle(p, 17.6, 19.0, 0.6, '#ffffff', 0.68)


def ic_ability_meteor(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ff8a2a', [(0.0, '#7a4220'), (0.35, '#552a14'), (0.7, '#34160c'), (1.0, '#180a06')], 0.65)
    ang = -0.72
    bx, by = 13.6, 14.0
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    # fiery tail behind the rock
    tail = [T(10.4, 0.0), T(8.0, -1.2), T(6.6, -0.7), T(6.2, -2.3), T(4.6, -1.2), T(4.0, -2.8), T(2.8, -1.6), T(2.2, -3.0), T(1.2, -1.8), T(0.6, 0.0), T(1.2, 1.8), T(2.2, 3.0), T(2.8, 1.6), T(4.0, 2.8), T(4.6, 1.2), T(6.2, 2.3), T(6.6, 0.7), T(8.0, 1.2)]
    p.add(well * p.soft(T(5.6, 0.0)[0], T(5.6, 0.0)[1], 6.4, 1.5), '#ff9c3a', 0.5)
    p.stroke(tail, 0.98, INK, 0.93, True)
    mt = p.poly(tail)
    p.over(mt, p.grad([(0.0, '#fff8c4'), (0.2, '#ffd874'), (0.42, '#ffa838'), (0.66, '#f46522'), (0.84, '#c0390f'), (1.0, '#8a2408')], T(10.0, 0.0), T(1.0, 0.0)))
    # inner tail flame core
    core = [T(9.4, 0.0), T(6.8, -0.5), T(5.4, 0.1), T(4.0, -1.0), T(2.6, 0.0), T(4.0, 1.0), T(5.4, -0.1), T(6.8, 0.5)]
    mc = p.poly(core)
    p.over(mc, p.grad([(0.0, '#ffffff'), (0.3, '#fffbe0'), (0.62, '#ffe27a'), (0.88, '#ffb73a'), (1.0, '#f08a20')], T(9.2, 0.0), T(2.6, 0.0)), 0.94)
    # meteor rock
    rx, ry, rr = 13.6, 14.2, 5.2
    p.ink_disc(rx, ry, rr, 0.62, INK, 0.95)
    rock = p.disc(rx, ry, rr)
    p.over(rock, p.rgrad(rx, ry, rr * 1.7, [(0.0, '#c8a488'), (0.22, '#8f6f58'), (0.48, '#644a3a'), (0.72, '#40302a'), (0.9, '#221814'), (1.0, '#0c0806')], fx=rx - 1.4, fy=ry - 1.6))
    # molten rim glow on the top-right of the rock
    p.over(rock * p.ring(rx, ry, 4.25, 0.85) * p.soft(16.8, 11.2, 4.6, 1.5), '#ffb84a', 0.82)
    p.over(rock * p.ring(rx, ry, 3.85, 0.5) * p.soft(16.8, 11.2, 4.6, 1.5), '#fff0b8', 0.8)
    p.over(rock * p.ring(rx, ry, 4.55, 0.7) * p.soft(10.6, 17.2, 4.4, 1.5), '#140a06', 0.6)
    # glowing cracks
    cracks = [
        [(rx - 2.6, ry - 2.2), (rx - 1.0, ry - 0.6), (rx - 1.4, ry + 0.8), (rx - 0.2, ry + 2.0)],
        [(rx - 1.0, ry - 0.6), (rx + 0.8, ry - 1.2), (rx + 2.2, ry - 0.2)],
        [(rx + 0.4, ry + 1.2), (rx + 1.8, ry + 2.2), (rx + 2.9, ry + 1.8)],
    ]
    for pts in cracks:
        p.add(rock * stroke_mask(p, pts, 2.2), '#ff8a2a', 0.5)
        p.over(stroke_mask(p, pts, 1.1) * rock, '#c84a16', 0.9)
        p.over(stroke_mask(p, pts, 0.6) * rock, '#ffe07a', 0.95)
        p.over(stroke_mask(p, pts, 0.24) * rock, '#ffffff', 0.9)
    for (cx2, cy2, r2) in ((rx + 1.4, ry - 2.9, 0.85), (rx - 2.9, ry + 1.6, 0.7), (rx + 0.2, ry - 1.0, 0.42)):
        p.over(rock * p.disc(cx2, cy2, r2 * 1.9), '#ff9c3a', 0.4)
        p.over(p.disc(cx2, cy2, r2), p.rgrad(cx2, cy2, r2 * 1.8, [(0, '#fff8c4'), (0.35, '#ffd05a'), (0.7, '#f06520'), (1, '#8a2408')], fx=cx2 - r2 * 0.25, fy=cy2 - r2 * 0.3))
        p.over(p.disc(cx2 - r2 * 0.2, cy2 - r2 * 0.25, r2 * 0.42), '#ffffff', 0.88)
    # trailing rock chips
    for (ux, uy, sz, rot) in ((8.2, -1.6, 0.9, 0.4), (6.4, 1.6, 0.7, -0.3), (9.6, 0.6, 0.55, 0.7)):
        px, py = T(ux, uy)
        chip = [(px + sz * math.cos(rot + a2), py + sz * 0.85 * math.sin(rot + a2)) for a2 in (0.2, 1.9, 3.3, 4.6)]
        p.stroke(chip, 0.46, INK, 0.9, True)
        mchip = p.poly(chip)
        p.over(mchip, p.grad([(0, '#ffe0a0'), (0.35, '#c08050'), (0.72, '#6a4832'), (1, '#3a2418')], (px - sz, py - sz), (px + sz, py + sz)))
        p.over(p.disc(px - sz * 0.3, py - sz * 0.3, sz * 0.24), '#ffd884', 0.75)
    p.add(well * p.soft(rx + 1.0, ry - 1.6, 6.6, 1.5), '#ffc85c', 0.32)
    sparkle(p, 21.0, 3.4, 0.94, '#fff8d0', 0.9)
    sparkle(p, 4.2, 8.0, 0.7, '#ffe9b0', 0.76)
    sparkle(p, 19.4, 19.2, 0.62, '#fff6d0', 0.68)


def ic_ability_chain_lightning(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ffe04a', [(0.0, '#4a4a8a'), (0.35, '#2f346a'), (0.7, '#1b2050'), (1.0, '#0c1028')], 0.62)
    p.add(well * p.soft(12.0, 12.0, 9.0, 1.5), '#ffe04a', 0.42)
    # electric arcs curling around the rim
    for k in range(4):
        a0 = k * math.pi / 2 + 0.5
        pts = []
        for t in np.linspace(0.0, 0.9, 6):
            rr = 6.4 + 1.8 * math.sin(t * 3.4 + k * 1.3) * 0.7
            pts.append((12.0 + rr * math.cos(a0 + t), 12.0 + rr * math.sin(a0 + t)))
        p.stroke(pts, 1.6, '#2c3a8a', 0.55)
        p.stroke(pts, 0.9, '#8ce8ff', 0.9)
        p.stroke(pts, 0.36, '#ffffff', 0.92)
    # side bolts
    side_l = [(9.4, 4.4), (4.6, 10.2), (7.4, 10.2), (4.2, 16.8), (10.0, 10.8), (7.4, 10.8), (11.6, 4.4)]
    p.stroke(side_l, 0.92, INK, 0.92, True)
    msl = p.poly(side_l)
    p.over(msl, p.grad([(0.0, '#ffffff'), (0.22, '#fff6c0'), (0.44, '#ffe058'), (0.68, '#ffc22a'), (0.86, '#e88a12'), (1.0, '#9a5a0a')], (5.4, 4.4), (9.8, 16.8)))
    p.over(stroke_mask(p, [(9.0, 5.0), (5.8, 10.2)], 0.56) * msl, '#ffffff', 0.8)
    side_r = [(18.2, 10.4), (14.8, 15.0), (17.2, 15.0), (14.6, 20.0), (19.4, 15.4), (17.2, 15.4), (20.2, 10.4)]
    p.stroke(side_r, 0.92, INK, 0.92, True)
    msr = p.poly(side_r)
    p.over(msr, p.grad([(0.0, '#ffffff'), (0.22, '#fff6c0'), (0.44, '#ffe058'), (0.68, '#ffc22a'), (0.86, '#e88a12'), (1.0, '#9a5a0a')], (15.4, 10.4), (19.0, 20.0)))
    p.over(stroke_mask(p, [(18.0, 11.0), (15.8, 15.0)], 0.56) * msr, '#ffffff', 0.8)
    # main bolt
    bolt = [(16.2, 1.6), (8.6, 10.4), (12.4, 10.4), (7.2, 21.8), (16.4, 11.4), (12.6, 11.4), (19.6, 1.6)]
    p.add(well * p.soft(12.6, 11.4, 7.4, 1.5), '#ffe45c', 0.5)
    p.stroke(bolt, 1.16, INK, 0.94, True)
    mb = p.poly(bolt)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.2, '#fffbe0'), (0.4, '#ffe478'), (0.62, '#ffc22a'), (0.84, '#e88a12'), (1.0, '#9a5a0a')], (16.4, 2.0), (11.2, 21.2)))
    p.over(mb * p.soft_ellipse(15.0, 6.4, 2.4, 2.8, 1.4), '#ffffff', 0.7)
    p.over(stroke_mask(p, [(15.4, 2.4), (10.4, 9.6)], 0.9) * mb, '#ffffff', 0.8)
    p.over(stroke_mask(p, [(11.2, 12.0), (8.8, 19.6)], 0.8) * mb, '#ffe9a0', 0.65)
    p.over(stroke_mask(p, [(17.0, 4.4), (14.6, 8.4)], 0.36) * mb, '#ff8a2a', 0.6)
    p.over(stroke_mask(p, [(9.4, 12.6), (9.2, 15.0)], 0.4) * mb, '#c8660e', 0.55)
    # crackling tips
    p.over(p.disc(16.2, 2.4, 0.62), '#ffffff', 0.92)
    p.over(p.disc(7.8, 20.8, 0.5), '#fff6c0', 0.88)
    p.add(well * p.soft(12.6, 11.0, 4.6, 1.6), '#fff8c0', 0.38)
    sparkle(p, 21.0, 3.6, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.2, 19.0, 0.72, '#fff2b4', 0.76)
    sparkle(p, 20.0, 18.4, 0.62, '#ffe9b0', 0.68)


def heart_pts(cx=12.0, cy=12.0, s=1.0, n=42):
    pts = []
    for k in range(n):
        t = 2.0 * math.pi * k / n
        hx = 16.0 * math.sin(t) ** 3
        hy = 13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((cx + hx * s * 0.36, cy - hy * s * 0.36 - 0.6 * s))
    return pts


def compact_sword(p, bx, by, ang, blade_len=10.4, blade_half=1.3, grip_len=3.2, guard_half=2.0):
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    # grip
    wire_tube(p, [T(-grip_len, 0), T(-0.7, 0)], 0.92, LEATHER, 0.5, hl=0.55)
    # pommel ball
    px, py = T(-grip_len - 0.6, 0)
    p.ink_disc(px, py, 1.05, 0.42, INK, 0.94)
    p.over(p.disc(px, py, 1.05), p.rgrad(px, py, 1.7, [(0, '#fff9c4'), (0.35, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=px - 0.28, fy=py - 0.3))
    p.over(p.disc(px - 0.28, py - 0.3, 0.3), '#ffffff', 0.8)
    # guard bar
    ga = T(-0.32, -guard_half)
    gb = T(-0.32, guard_half)
    wire_tube(p, [ga, gb], 0.68, GOLD, 0.48, hl=0.62)
    for (gx, gy) in (T(-0.32, -guard_half - 0.25), T(-0.32, guard_half + 0.25)):
        p.ink_disc(gx, gy, 0.74, 0.34, INK, 0.92)
        p.over(p.disc(gx, gy, 0.74), p.rgrad(gx, gy, 1.2, [(0, '#fff9c4'), (0.35, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=gx - 0.2, fy=gy - 0.22))
        p.over(p.disc(gx - 0.2, gy - 0.22, 0.24), '#ffffff', 0.8)
    # blade
    bl = [T(0.4, -blade_half), T(blade_len * 0.78, -blade_half * 0.9), T(blade_len, 0.0), T(blade_len * 0.78, blade_half * 0.9), T(0.4, blade_half)]
    p.stroke(bl, 0.9, INK, 0.94, True)
    mb = p.poly(bl)
    p.over(mb, p.grad([(0, '#ffffff'), (0.22, '#e6f0fb'), (0.48, '#b8cbe6'), (0.72, '#859dc0'), (0.88, '#5a7098'), (1, '#3a4c74')], T(3.0, -blade_half), T(3.0, blade_half)))
    p.over(stroke_mask(p, [T(0.8, -blade_half * 0.55), T(blade_len * 0.86, -blade_half * 0.4)], 0.7) * mb, '#ffffff', 0.72)
    p.over(stroke_mask(p, [T(0.8, blade_half * 0.55), T(blade_len * 0.78, blade_half * 0.42)], 0.56) * mb, '#31486c', 0.6)
    p.over(stroke_mask(p, [T(0.8, 0), T(blade_len * 0.96, 0)], 0.42) * mb, '#f4f9ff', 0.62)
    p.over(stroke_mask(p, [T(0.8, 0), T(blade_len * 0.96, 0)], 0.2) * mb, '#2b3d60', 0.5)
    return T(blade_len * 0.96, 0.0)


def ic_skill_magic(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#a88cff', [(0.0, '#5c4aa0'), (0.35, '#3f3078'), (0.7, '#281f52'), (1.0, '#14102c')], 0.62)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, cy, 8.6, 1.5), '#b49cff', 0.46)
    # arcane ring
    ringm = p.ring(cx, cy, 5.6, 1.3) * well
    p.over(ringm, p.rgrad(cx, cy, 8.0, [(0.0, '#ffffff'), (0.3, '#e2d4ff'), (0.58, '#b89cff'), (0.82, '#7354e0'), (1.0, '#3a2c94')], fx=cx - 1.2, fy=cy - 1.4))
    p.over(ringm * p.soft(cx - 2.0, cy - 2.6, 4.0, 1.4), '#ffffff', 0.6)
    p.over(np.clip(p.ring(cx, cy, 6.25, 0.3) - p.ring(cx, cy, 6.15, 0.12), 0, 1) * well, '#1a1244', 0.6)
    # cardinal beads on the ring
    for k in range(4):
        a = k * math.pi / 2 + 0.78
        bx2, by2 = cx + 5.6 * math.cos(a), cy + 5.6 * math.sin(a)
        p.ink_disc(bx2, by2, 0.82, 0.36, INK, 0.9)
        p.over(p.disc(bx2, by2, 0.82), p.rgrad(bx2, by2, 1.3, [(0, '#ffffff'), (0.4, '#ffe9a0'), (0.75, '#e8b040'), (1, '#8a5a14')], fx=bx2 - 0.22, fy=by2 - 0.24))
        p.over(p.disc(bx2 - 0.22, by2 - 0.24, 0.26), '#ffffff', 0.86)
    # swirling arcane wisps
    for s in (-1, 1):
        pts = []
        for t in np.linspace(0.0, 1.5, 10):
            rr = 1.2 + 3.2 * t / 1.5
            pts.append((cx + s * rr * math.cos(t * 1.1 + 0.4), cy + rr * 0.82 * math.sin(t * 1.1 + 0.4)))
        sm = stroke_mask(p, pts, 0.6) * well
        p.over(sm, '#9c7cff', 0.5)
        p.over(stroke_mask(p, pts, 0.26) * well, '#ffffff', 0.72)
    # 8-point arcane star
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 4.5 if i % 2 == 0 else 1.5
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.stroke(star, 0.66, INK, 0.9, True)
    ms = p.poly(star)
    p.over(ms, p.grad([(0, '#ffffff'), (0.3, '#f0e8ff'), (0.55, '#c0a8ff'), (0.78, '#7c60e8'), (1.0, '#3c2aa0')], (cx - 3.6, cy - 3.6), (cx + 3.6, cy + 3.6)))
    p.over(stroke_mask(p, [(cx - 1.0, cy - 3.0), (cx - 0.5, cy - 1.0), (cx, cy)], 0.56) * ms, '#ffffff', 0.82)
    p.over(stroke_mask(p, [(cx + 1.2, cy + 3.2), (cx + 0.8, cy + 1.4)], 0.4) * ms, '#3a2aa0', 0.6)
    # core orb
    p.ink_disc(cx, cy, 1.55, 0.4, INK, 0.92)
    orb = p.disc(cx, cy, 1.55)
    p.over(orb, p.rgrad(cx, cy, 2.6, [(0, '#ffffff'), (0.3, '#d4f8ff'), (0.62, '#6fe0ff'), (0.85, '#3c7ce8'), (1, '#1c3ca8')], fx=cx - 0.4, fy=cy - 0.5))
    p.over(p.disc(cx - 0.42, cy - 0.48, 0.5), '#ffffff', 0.9)
    p.add(p.soft(cx, cy, 3.4, 1.5), '#8ce8ff', 0.5)
    sparkle(p, 19.4, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 18.6, 0.72, '#d4c4ff', 0.76)
    sparkle(p, 17.8, 18.8, 0.62, '#c8f4ff', 0.68)
    sparkle(p, 5.2, 6.4, 0.58, '#ffffff', 0.66)


def ic_skill_melee(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ff6a4a', [(0.0, '#7a3030'), (0.35, '#562222'), (0.7, '#341616'), (1.0, '#1c0a0a')], 0.66)
    # crimson slash arc behind
    arc = catmull([(4.2, 11.4), (6.0, 6.4), (9.8, 3.4), (14.2, 2.8), (18.2, 4.4), (20.2, 6.2)], 9)
    p.add(well * p.soft(11.6, 6.6, 7.4, 1.5), '#ff6a3a', 0.46)
    p.stroke(arc, 2.6, '#6a1e10', 0.55)
    p.stroke(arc, 1.5, '#ff7a4c', 0.95)
    p.stroke([(x - 0.2, y - 0.3) for (x, y) in arc], 0.7, '#ffe8c8', 0.9)
    p.stroke([(x + 0.3, y + 0.5) for (x, y) in arc], 0.5, '#c8361e', 0.7)
    # sword
    tx, ty = compact_sword(p, 6.6, 17.6, -0.8, blade_len=10.9, blade_half=1.24, grip_len=3.4, guard_half=2.0)
    p.add(well * p.soft(tx, ty, 3.2, 1.5), '#ffe0a0', 0.44)
    p.over(p.disc(tx, ty, 0.7), '#ffffff', 0.55)
    sparkle(p, tx + 1.0, ty - 1.2, 0.95, '#ffffff', 0.92)
    sparkle(p, 19.6, 4.4, 0.8, '#ffe9b0', 0.8)
    sparkle(p, 4.2, 18.4, 0.7, '#ffd4b8', 0.72)


def ic_skill_ranged(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#6fe3c1', [(0.0, '#2f7060'), (0.35, '#204c44'), (0.7, '#143434'), (1.0, '#0a1c1c')], 0.62)
    bow_x, limb_w = 6.8, 4.4
    midx = bow_x + limb_w
    top = (8.2, 4.6)
    bot = (8.2, 19.4)
    limb_pts = catmull([top, (bow_x + limb_w * 0.5, 4.4), (midx, 12.0), (bow_x + limb_w * 0.5, 19.6), bot], 8)
    p.add(well * p.soft(midx + 1.6, 12.0, 8.0, 1.5), '#6fe3c1', 0.44)
    # limbs
    p.stroke(limb_pts, 2.7, INK, 0.94)
    p.stroke(limb_pts, 1.85, '#c4894a', 1.0)
    p.stroke([(x - 0.34, y - 0.3) for (x, y) in limb_pts], 0.9, '#ecc28c', 0.92)
    p.stroke([(x - 0.46, y - 0.44) for (x, y) in limb_pts], 0.42, '#fff3d0', 0.75)
    for (gx, gy) in ((bow_x + limb_w * 0.62, 7.2), (bow_x + limb_w * 0.62, 16.8)):
        p.over(p.capsule(gx, gy - 0.82, gx, gy + 0.82, 0.98), INK, 0.92)
        p.over(p.capsule(gx - 0.04, gy - 0.68, gx - 0.04, gy + 0.68, 0.68), p.grad([(0, '#fff8c8'), (0.4, '#ffd564'), (0.75, '#c98a25'), (1, '#75480d')], (gx - 0.9, gy - 0.6), (gx + 0.8, gy + 0.6)))
    # leather grip wrap
    for gy in (10.4, 11.2, 12.0, 12.8, 13.6):
        p.over(p.capsule(midx - 1.1, gy, midx + 1.1, gy, 0.85), '#59391d', 0.62)
    # bowstring
    string_pts = catmull([(bow_x - 0.4, top[1]), (bow_x - 0.1, 8.4), (bow_x - 0.05, 12.0), (bow_x - 0.1, 15.6), (bow_x - 0.4, bot[1])], 6)
    p.stroke(string_pts, 0.95, INK, 0.9)
    p.stroke(string_pts, 0.52, '#f2f7fd', 0.95)
    p.stroke(string_pts, 0.24, '#ffffff', 0.9)
    # arrow
    ay = 12.0
    ax0 = bow_x + 1.3
    tipx = 20.4
    aw = 0.76
    p.ink_capsule(ax0, ay, tipx - 1.4, ay, aw + 0.36, w=0.0)
    m_arrow = p.capsule(ax0, ay, tipx - 1.4, ay, aw, aw)
    p.over(m_arrow, p.grad([(0.0, '#f2f7fd'), (0.3, '#cbd9ea'), (0.6, '#8fa2be'), (0.85, '#5c7093'), (1.0, '#33425e')], (ax0, ay - aw), (ax0, ay + aw)))
    p.over(stroke_mask(p, [(ax0 + 0.4, ay - aw * 0.5), (tipx - 1.8, ay - aw * 0.5)], 0.36) * m_arrow, '#ffffff', 0.62)
    head = [(tipx, ay), (tipx - 2.1, ay - aw * 1.32), (tipx - 1.62, ay - aw * 0.2), (tipx - 1.82, ay), (tipx - 1.62, ay + aw * 0.2), (tipx - 2.1, ay + aw * 1.32)]
    p.stroke(head, 0.8, INK, 0.94, True)
    mh = p.poly(head)
    p.over(mh, p.grad([(0.0, '#ffffff'), (0.25, '#e4eefb'), (0.5, '#b4c6e4'), (0.75, '#7b93bc'), (1.0, '#40547c')], (tipx - 1.9, ay - aw * 1.1), (tipx - 1.1, ay + aw * 1.1)))
    p.over(stroke_mask(p, [(tipx - 0.28, ay), (tipx - 1.7, ay - aw * 0.9)], 0.44) * mh, '#ffffff', 0.68)
    f1 = [(ax0, ay - 0.2), (ax0 - 2.1, ay - aw * 1.75), (ax0 + 0.5, ay - aw * 1.6), (ax0 + 1.8, ay - 0.24)]
    f2 = [(ax0, ay + 0.2), (ax0 - 2.1, ay + aw * 1.75), (ax0 + 0.5, ay + aw * 1.6), (ax0 + 1.8, ay + 0.24)]
    for f in (f1, f2):
        p.stroke(f, 0.72, INK, 0.92, True)
        fm = p.poly(f)
        p.over(fm, p.grad([(0, '#fff0d0'), (0.3, '#ffc878'), (0.6, '#e8624a'), (0.85, '#b8382c'), (1, '#7c1e1c')], (ax0 - 1.4, ay - 1.0), (ax0 + 0.8, ay + 1.0)))
        p.over(stroke_mask(p, [(ax0 + 0.3, ay - aw * 0.35), (ax0 + 1.5, ay - aw * 1.2)], 0.26) * fm, '#ffe0a8', 0.55)
    p.add(well * p.soft(tipx - 0.6, ay, 3.4, 1.5), '#b8fff0', 0.4)
    sparkle(p, tipx + 1.2, ay - 2.2, 0.96, '#ffffff', 0.92)
    sparkle(p, tipx + 2.0, ay + 2.4, 0.72, '#e0ffd8', 0.76)
    sparkle(p, 5.2, 4.6, 0.76, '#ffffff', 0.8)


def ic_skill_scavenging(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ffd166', [(0.0, '#7a642a'), (0.35, '#58471e'), (0.7, '#382c12'), (1.0, '#1e1608')], 0.66)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#ffd86a', 0.44)
    coins = [
        (15.2, 9.8, 2.9, 2.7, 0.2),
        (9.4, 14.4, 3.6, 3.2, -0.24),
        (14.2, 16.4, 2.9, 2.5, 0.12),
    ]
    for (cx2, cy2, rx, ry, ang) in coins:
        outer = ell_mask(p, cx2, cy2, rx + 0.5, ry + 0.5, ang)
        p.over(outer, INK, 0.94)
        disc = ell_mask(p, cx2, cy2, rx, ry, ang)
        p.over(disc, p.rgrad(cx2 - 0.6, cy2 - 0.8, rx * 2.3, [(0.0, '#fffbd4'), (0.2, '#ffe890'), (0.42, '#ffc94e'), (0.64, '#e9a02e'), (0.82, '#b2711a'), (1.0, '#6f450c')], fx=cx2 - rx * 0.34, fy=cy2 - ry * 0.36))
        rim = ering(p, cx2, cy2, rx - 0.42, ry - 0.42, 0.86, ang)
        p.over(rim, p.grad([(0.0, '#fff6b0'), (0.28, '#ffdf72'), (0.55, '#eaa838'), (0.8, '#b2711a'), (1.0, '#70460c')], (cx2 - rx * 0.7, cy2 - ry * 0.7), (cx2 + rx * 0.7, cy2 + ry * 0.7)))
        p.over(rim * p.soft(cx2 - rx * 0.5, cy2 - ry * 0.6, 1.8, 1.4), '#ffffff', 0.6)
        p.over(rim * p.soft(cx2 + rx * 0.6, cy2 + ry * 0.6, 1.8, 1.4), '#3f2608', 0.5)
        # embossed diamond emblem
        dpts = [rotpt(cx2, cy2, ang, 0.0, -1.55), rotpt(cx2, cy2, ang, 1.45, 0.0), rotpt(cx2, cy2, ang, 0.0, 1.55), rotpt(cx2, cy2, ang, -1.45, 0.0)]
        p.stroke(dpts, 0.64, '#7a4a10', 0.86, True)
        md = p.poly(dpts)
        p.over(md, p.grad([(0, '#ffffff'), (0.34, '#fff5c0'), (0.66, '#ffd05a'), (0.88, '#e08a22'), (1, '#9a5a10')], (cx2 - 1.4, cy2 - 1.4), (cx2 + 1.4, cy2 + 1.4)))
        p.over(p.disc(cx2 - 0.55, cy2 - 0.7, 0.3) * md, '#ffffff', 0.85)
    sparkle(p, 19.8, 4.4, 0.98, '#ffffff', 0.92)
    sparkle(p, 5.0, 6.2, 0.8, '#fff2b4', 0.82)
    sparkle(p, 4.6, 17.4, 0.66, '#ffe9b0', 0.74)
    sparkle(p, 18.6, 18.4, 0.66, '#fff6d0', 0.72)


def ic_skill_salvaging(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#8fe4b0', [(0.0, '#33703f'), (0.35, '#234e30'), (0.7, '#163324'), (1.0, '#0a1c14')], 0.62)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#8fe4b0', 0.4)
    # ore rock
    rock = [(13.0, 20.4), (12.4, 18.0), (14.0, 16.4), (16.6, 16.2), (18.9, 17.5), (19.6, 19.6), (18.2, 21.0), (14.8, 21.0)]
    p.stroke(rock, 0.9, INK, 0.94, True)
    mr = p.poly(rock)
    p.over(mr, p.grad([(0.0, '#f0ead6'), (0.26, '#cec4a8'), (0.52, '#a89e84'), (0.76, '#80765e'), (1.0, '#544a38')], (13.4, 16.2), (18.8, 21.0)))
    p.over(stroke_mask(p, [(14.2, 17.4), (15.6, 17.0), (17.0, 17.2)], 0.5) * mr, '#ffffff', 0.56)
    p.over(stroke_mask(p, [(14.6, 20.8), (16.6, 18.8), (18.4, 18.6)], 0.44) * mr, '#3f3828', 0.6)
    # crystals on the rock
    for (pts, stops, p0, p1) in (
        ([(15.2, 17.2), (15.5, 14.6), (16.5, 13.4), (17.3, 14.8), (17.1, 17.2)], [(0, '#ffffff'), (0.28, '#d4f8ff'), (0.58, '#7ce0ff'), (0.84, '#3ba8e8'), (1, '#16448a')], (15.6, 13.6), (16.6, 17.0)),
        ([(17.2, 17.4), (17.6, 15.4), (18.6, 14.8), (19.4, 16.2), (19.1, 17.8)], [(0, '#ffffff'), (0.3, '#fff2b4'), (0.62, '#ffd05a'), (0.86, '#e08a22'), (1, '#8a5210')], (17.8, 15.0), (18.9, 17.8)),
    ):
        p.stroke(pts, 0.6, INK, 0.92, True)
        mc = p.poly(pts)
        p.over(mc, p.grad(stops, p0, p1))
        p.over(stroke_mask(p, [(pts[2][0] - 0.2, pts[2][1] + 0.2), (pts[1][0] + 0.3, pts[1][1] - 0.1)], 0.4) * mc, '#ffffff', 0.7)
    p.add(well * p.soft(16.8, 15.6, 3.6, 1.5), '#7fe8ff', 0.36)
    # pickaxe: handle from bottom-left to head
    A = (4.4, 20.4)
    H = (15.2, 7.6)
    d = (H[0] - A[0], H[1] - A[1])
    dl = math.hypot(d[0], d[1])
    d = (d[0] / dl, d[1] / dl)
    perp = (-d[1], d[0])  # (0.764, 0.645)
    tip_a = (H[0] + perp[0] * 5.5, H[1] + perp[1] * 5.5)
    tip_b = (H[0] - perp[0] * 4.9, H[1] - perp[1] * 4.9)
    # arms ink then fill
    for (tx, ty, ln) in ((tip_a[0], tip_a[1], 5.5), (tip_b[0], tip_b[1], 4.9)):
        p.over(p.capsule(H[0], H[1], tx, ty, 1.78, 0.9), INK, 0.94)
    for (tx, ty) in (tip_a, tip_b):
        m = p.capsule(H[0], H[1], tx, ty, 1.26, 0.36)
        p.over(m, p.grad([(0.0, '#ffffff'), (0.26, '#e4eefb'), (0.52, '#b4c6e4'), (0.76, '#7b93bc'), (0.88, '#5a7098'), (1.0, '#33425e')], (H[0] - 2.4, H[1] - 2.0), (H[0] + 2.4, H[1] + 2.0)))
        p.over(stroke_mask(p, [(H[0] - 0.6, H[1] - 1.0), (tx - 0.8 * perp[0] if tx > H[0] else tx + 0.8 * perp[0], ty - 0.8 * perp[1] if ty < H[1] else ty + 0.4)], 0.36) * m, '#ffffff', 0.7)
    # handle
    wire_tube(p, [A, H], 0.92, WOOD, 0.56, hl=0.62)
    wire_tube(p, [(4.4, 20.4), (6.7, 17.7)], 1.05, LEATHER, 0.5, hl=0.55)
    # head boss collar
    p.ink_disc(H[0], H[1], 1.36, 0.44, INK, 0.93)
    boss = p.disc(H[0], H[1], 1.36)
    p.over(boss, p.rgrad(H[0], H[1], 2.2, [(0, '#fff9c4'), (0.35, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=H[0] - 0.38, fy=H[1] - 0.42))
    p.over(boss * p.ring(H[0], H[1], 0.86, 0.32), '#3b2408', 0.56)
    p.over(p.disc(H[0] - 0.42, H[1] - 0.46, 0.36), '#ffffff', 0.86)
    sparkle(p, 19.9, 10.8, 0.92, '#ffffff', 0.9)
    sparkle(p, 4.6, 7.4, 0.72, '#d4f8ff', 0.76)
    sparkle(p, 20.2, 17.6, 0.62, '#fff6d0', 0.68)


def ic_skill_runecrafting(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#8c6cff', [(0.0, '#5a4a9a'), (0.35, '#3e3078'), (0.7, '#261f52'), (1.0, '#14102c')], 0.62)
    ang = 0.08
    def R(u, v):
        return rotpt(12.0, 11.9, ang, u, v)
    # stone slab
    slab = p.rrect(12.0, 11.9, 7.8, 10.9, 1.25, ang)
    p.over(np.clip(p.rrect(12.0, 11.9, 9.0, 12.1, 1.6, ang), 0.0, 1.0), INK, 0.94)
    p.over(slab, p.grad([(0.0, '#ece3cb'), (0.26, '#cfc4a8'), (0.55, '#a79b80'), (0.82, '#7f735a'), (1.0, '#5d5240')], R(-3.4, -5.0), R(3.4, 5.0)))
    p.over(stroke_mask(p, [R(-2.8, -4.2), R(-1.2, -5.2), R(1.8, -5.3)], 0.6) * slab, '#ffffff', 0.52)
    p.over(stroke_mask(p, [R(-3.4, 0.0), R(-3.4, 4.2), R(-2.8, 5.0)], 0.5) * slab, '#f7efda', 0.4)
    p.over(stroke_mask(p, [R(3.2, 3.6), R(2.6, 4.6), R(2.8, 5.3)], 0.4) * slab, '#3a3022', 0.65)
    # dark recessed panel
    p.over(p.rrect(12.0, 11.9, 6.2, 8.9, 0.95, ang) * slab, '#231a10', 0.92)
    panel = p.rrect(12.0, 11.9, 5.7, 8.3, 0.8, ang)
    p.over(panel, p.grad([(0.0, '#332519'), (0.42, '#483522'), (0.78, '#5f4930'), (1.0, '#4a3826')], R(-2.6, -4.0), R(2.6, 4.0)))
    p.over(panel * p.soft_ellipse(*R(-1.4, -2.0), 3.2, 2.0, 1.4), '#120a04', 0.46)
    p.add(panel * p.soft(*R(0.0, 0.0), 4.8, 1.5), '#8c6cff', 0.44)
    # glowing rune glyph
    glyph = [
        [(0.3, -3.3), (0.1, 3.6)],
        [(0.25, -2.3), (2.2, -1.5)],
        [(0.18, 0.4), (2.1, 1.3)],
        [(0.1, 2.9), (1.5, 3.9)],
        [(-0.2, -3.4), (-2.1, -2.2)],
        [(-0.2, -0.6), (-1.8, 0.2)],
    ]
    for g in glyph:
        rstroke(p, R, g, 0.74, '#bfa8ff', core='#ffffff', glow='#7c5cff', alpha=0.96)
    # rune diamond at the bottom
    dia = [R(0.05, 1.6), R(0.85, 2.1), R(0.05, 2.6), R(-0.75, 2.1)]
    m_dia = rfill(p, R, dia, [(0, '#ffffff'), (0.35, '#e8dcff'), (0.7, '#a88cff'), (1, '#5a3cda')], (0.05, 1.5), (0.05, 2.7), '#9c7cff', 0.85, ink_col='#241a54')
    p.over(p.disc(*R(0.0, 2.1), 0.34), '#ffffff', 0.9)
    # slab corner studs
    for (u, v) in ((-3.6, -5.1), (3.6, -5.1), (-3.6, 5.1), (3.6, 5.1)):
        sx, sy = R(u, v)
        p.ink_disc(sx, sy, 0.56, 0.28, INK, 0.88)
        p.over(p.disc(sx, sy, 0.56) * slab, p.rgrad(sx, sy, 1.0, [(0, '#fff7da'), (0.4, '#d9c39c'), (0.8, '#8c7b58'), (1, '#4c412c')], fx=sx - 0.18, fy=sy - 0.18))
        p.over(p.disc(sx - 0.18, sy - 0.18, 0.2) * slab, '#ffffff', 0.78)
    p.add(well * p.soft(12.0, 12.0, 6.4, 1.5), '#9c7cff', 0.3)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.2, 17.6, 0.72, '#d4c4ff', 0.76)
    sparkle(p, 17.6, 19.0, 0.62, '#ffffff', 0.68)


def ic_skill_endurance(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#b8f070', [(0.0, '#3f703a'), (0.35, '#2a4e2a'), (0.7, '#18341c'), (1.0, '#0c1c10')], 0.62)
    cx, cy = 12.0, 11.2
    p.add(well * p.soft(cx, cy, 8.6, 1.5), '#b8f070', 0.44)
    hp = heart_pts(cx, cy, 1.42)
    p.stroke(hp, 0.96, INK, 0.94, True)
    mh = p.poly(hp)
    p.over(mh, p.rgrad(cx, cy - 1.2, 10.6, [(0.0, '#fff6c8'), (0.22, '#ffe478'), (0.44, '#d8e858'), (0.64, '#a6d24a'), (0.84, '#6ca238'), (1.0, '#3c6a26')], fx=cx - 1.6, fy=cy - 2.2))
    p.over(mh * p.soft_ellipse(cx - 2.2, cy - 2.0, 2.6, 2.0, 1.4), '#ffffff', 0.6)
    p.over(mh * p.soft_ellipse(cx + 2.4, cy + 2.6, 2.8, 2.6, 1.4), '#2c4a1a', 0.44)
    p.over(mh * p.ring(cx, cy, 4.2, 0.5), '#ffffff', 0.44)
    p.over(mh * p.ring(cx, cy, 4.2, 0.24), '#e8ffc0', 0.7)
    # lightning bolt across the heart
    bolt = [(cx + 1.6, cy - 4.6), (cx - 2.4, cy + 0.4), (cx - 0.2, cy + 0.4), (cx - 2.2, cy + 4.8), (cx + 2.9, cy - 0.6), (cx + 0.6, cy - 0.6), (cx + 2.4, cy - 4.6)]
    p.add(mh * p.soft(cx, cy, 4.4, 1.5), '#fff8c0', 0.46)
    p.stroke(bolt, 1.06, INK, 0.92, True)
    mb = p.poly(bolt)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.26, '#fffbe0'), (0.48, '#ffe478'), (0.72, '#ffc22a'), (0.9, '#e88a12'), (1.0, '#9a5a0a')], (cx + 1.4, cy - 4.4), (cx - 1.4, cy + 4.4)))
    p.over(stroke_mask(p, [(cx + 1.2, cy - 3.6), (cx - 1.2, cy - 0.6)], 0.66) * mb, '#ffffff', 0.8)
    p.over(stroke_mask(p, [(cx - 1.4, cy + 1.2), (cx - 1.8, cy + 3.6)], 0.6) * mb, '#ffe9a0', 0.6)
    p.add(mh * p.soft(cx, cy, 3.0, 1.5), '#ffffff', 0.36)
    sparkle(p, 19.6, 4.6, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 18.6, 0.72, '#e8ffc0', 0.76)
    sparkle(p, 17.8, 18.8, 0.62, '#fff6d0', 0.68)


def ic_skill_attack(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ff6a5a', [(0.0, '#7a2c24'), (0.35, '#58201c'), (0.7, '#361412'), (1.0, '#1c0a08')], 0.68)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, cy, 8.8, 1.5), '#ff7a5c', 0.5)
    # impact starburst behind the crossed blades
    for k in range(10):
        a = k * math.pi / 5 + 0.3
        rr = 6.2 + (0.9 if k % 2 == 0 else 0.0)
        sx, sy = cx + rr * math.cos(a), cy + rr * math.sin(a)
        p.stroke([(cx + 2.6 * math.cos(a), cy + 2.6 * math.sin(a)), (sx, sy)], 0.85, '#ff9c5c', 0.8)
        p.stroke([(cx + 2.6 * math.cos(a), cy + 2.6 * math.sin(a)), (sx, sy)], 0.36, '#fff8c8', 0.9)
    p.add(p.soft(cx, cy, 5.4, 1.5), '#ffe07a', 0.5)
    # crossed swords
    t1 = compact_sword(p, 6.2, 17.8, -0.82, blade_len=11.0, blade_half=1.22, grip_len=3.0, guard_half=1.9)
    t2 = compact_sword(p, 17.8, 17.8, -2.32, blade_len=11.0, blade_half=1.22, grip_len=3.0, guard_half=1.9)
    p.add(p.soft(cx, cy - 0.4, 3.6, 1.5), '#ff5a3a', 0.36)
    p.over(p.disc(cx, cy - 0.6, 0.78), '#fff6c8', 0.5)
    sparkle(p, t1[0] + 0.4, t1[1] - 1.0, 0.92, '#ffffff', 0.92)
    sparkle(p, t2[0] - 0.4, t2[1] - 1.0, 0.84, '#ffe9b0', 0.86)
    sparkle(p, 4.2, 5.6, 0.72, '#ffffff', 0.76)
    sparkle(p, 19.8, 5.0, 0.66, '#ffe9c8', 0.7)


def ic_skill_strength(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ff9c4a', [(0.0, '#7a4a24'), (0.35, '#58351c'), (0.7, '#382012'), (1.0, '#1e0e08')], 0.68)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, 10.6, 8.6, 1.5), '#ffb060', 0.5)
    # power burst rays
    for k in range(6):
        a = 0.35 + k * math.pi / 3
        rr = 4.0 + (k % 2) * 0.7
        sx, sy = cx + rr * math.cos(a), cy - 1.2 + rr * math.sin(a)
        p.stroke([(cx + 1.6 * math.cos(a), cy - 1.2 + 1.6 * math.sin(a)), (sx, sy)], 0.85, '#ff8a3c', 0.7)
        p.stroke([(cx + 1.6 * math.cos(a), cy - 1.2 + 1.6 * math.sin(a)), (sx, sy)], 0.32, '#fff2b4', 0.9)
    # fingers (knuckles) behind the palm
    for fx in (8.1, 10.7, 13.3, 15.9):
        p.over(p.capsule(fx, 7.2, fx, 11.8, 1.86, 1.86), INK, 0.94)
        mf = p.capsule(fx, 7.2, fx, 11.8, 1.3, 1.3)
        p.over(mf, p.grad([(0.0, '#ffffff'), (0.22, '#e4eefb'), (0.46, '#b7c9e2'), (0.7, '#859abc'), (0.86, '#586d94'), (1.0, '#3c4d72')], (fx - 1.3, 6.4), (fx + 1.3, 11.6)))
        p.over(stroke_mask(p, [(fx - 0.7, 7.5), (fx - 0.7, 10.4)], 0.36) * mf, '#ffffff', 0.66)
        p.over(stroke_mask(p, [(fx + 0.7, 7.8), (fx + 0.7, 11.2)], 0.4) * mf, '#31425c', 0.55)
        p.over(stroke_mask(p, [(fx - 1.0, 8.9), (fx + 1.0, 8.9)], 0.36) * mf, '#3d4e6a', 0.6)
        p.over(p.disc(fx, 8.0, 0.6) * mf, '#ffffff', 0.6)
    # palm body
    palm = p.rrect(12.0, 15.8, 10.8, 8.8, 2.9)
    p.ink_rrect(12.0, 15.8, 10.8, 8.8, 2.9, ow=0.6)
    mp = p.rrect(12.0, 15.8, 10.8, 8.8, 2.9)
    p.over(mp, p.grad([(0.0, '#ffffff'), (0.2, '#e0eaf7'), (0.44, '#a8bcd8'), (0.68, '#7286a9'), (0.86, '#4e6088'), (1.0, '#333f5c')], (6.6, 11.6), (17.4, 20.4)))
    p.over(mp * p.soft_ellipse(9.4, 13.4, 3.4, 2.6, 1.5), '#ffffff', 0.52)
    p.over(mp * p.soft_ellipse(15.4, 18.4, 3.4, 2.8, 1.4), '#263654', 0.44)
    # palm creases
    for pts in ([(7.6, 13.4), (9.4, 12.9), (11.2, 13.0)], [(12.8, 13.0), (14.6, 12.9), (16.4, 13.4)], [(8.8, 16.4), (12.0, 17.2), (15.2, 16.4)]):
        p.over(stroke_mask(p, pts, 0.52) * mp, '#31425c', 0.66)
        p.over(stroke_mask(p, [(x + 0.1, y + 0.48) for (x, y) in pts], 0.26) * mp, '#c8d8ec', 0.5)
    # thumb on the left
    p.over(p.capsule(5.7, 14.9, 8.9, 12.3, 2.0, 1.85), INK, 0.94)
    mt = p.capsule(5.7, 14.9, 8.9, 12.3, 1.44, 1.3)
    p.over(mt, p.grad([(0.0, '#ffffff'), (0.24, '#dde8f6'), (0.5, '#a6bad6'), (0.76, '#7288ac'), (1.0, '#3d4f70')], (5.0, 13.2), (9.4, 15.4)))
    p.over(stroke_mask(p, [(6.4, 14.2), (8.4, 12.6)], 0.6) * mt, '#ffffff', 0.72)
    p.over(stroke_mask(p, [(6.2, 14.9), (8.6, 12.9)], 0.36) * mt, '#31425c', 0.6)
    # rivets and gold wrist cuff
    for (rx, ry) in ((8.2, 16.6), (12.0, 17.8), (15.8, 16.6)):
        p.ink_disc(rx, ry, 0.62, 0.28, INK, 0.9)
        p.over(p.disc(rx, ry, 0.62) * mp, p.rgrad(rx, ry, 1.0, [(0, '#ffffff'), (0.4, '#ffd970'), (0.8, '#c98a25'), (1, '#75480d')], fx=rx - 0.18, fy=ry - 0.2))
        p.over(p.disc(rx - 0.18, ry - 0.2, 0.24) * mp, '#ffffff', 0.86)
    cuff = p.rrect(12.0, 19.7, 9.8, 2.2, 1.0)
    p.ink_rrect(12.0, 19.7, 9.8, 2.2, 1.0, ow=0.56)
    mc = p.rrect(12.0, 19.7, 9.8, 2.2, 1.0)
    p.over(mc, p.grad([(0.0, '#fff8c8'), (0.35, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], (7.0, 18.6), (17.0, 20.8)))
    p.over(stroke_mask(p, [(7.6, 18.9), (16.4, 18.9)], 0.42) * mc, '#ffffff', 0.68)
    for rx in (8.6, 15.4):
        p.ink_disc(rx, 19.7, 0.56, 0.26, INK, 0.86)
        p.over(p.disc(rx, 19.7, 0.56) * mc, p.rgrad(rx, 19.7, 0.9, [(0, '#ffffff'), (0.45, '#ffd970'), (1, '#8a5412')], fx=rx - 0.14, fy=19.52))
        p.over(p.disc(rx - 0.14, 19.54, 0.2) * mc, '#ffffff', 0.85)
    p.add(p.soft(16.8, 6.4, 2.4, 1.5), '#ffe07a', 0.42)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.2, 10.4, 0.74, '#ffe9b0', 0.76)
    sparkle(p, 19.4, 13.6, 0.64, '#fff6d0', 0.68)


def ic_skill_defence(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#8ab8e6', [(0.0, '#3f5c8c'), (0.35, '#2a446a'), (0.7, '#1a2e4a'), (1.0, '#0c1626')], 0.62)
    p.add(well * p.soft(12.0, 11.6, 8.8, 1.5), '#9cc8ff', 0.42)
    outer = [(12.0, 3.6), (17.6, 5.6), (18.0, 8.4), (17.6, 11.6), (16.3, 14.4), (14.5, 17.0), (12.0, 19.6), (9.5, 17.0), (7.7, 14.4), (6.4, 11.6), (6.0, 8.4), (6.4, 5.6)]
    inner = [(12.0, 5.4), (16.2, 6.9), (16.5, 8.8), (16.2, 11.4), (15.1, 13.9), (13.6, 16.2), (12.0, 18.4), (10.4, 16.2), (8.9, 13.9), (7.8, 11.4), (7.5, 8.8), (7.8, 6.9)]
    p.stroke(outer, 0.96, INK, 0.94, True)
    mo = p.poly(outer)
    p.over(mo, p.grad([(0.0, '#ffffff'), (0.18, '#e6effb'), (0.42, '#b3c5e0'), (0.66, '#8096ba'), (0.84, '#566a92'), (1.0, '#36466c')], (6.0, 3.8), (18.0, 19.4)))
    rim = np.clip(mo - p.poly(inner), 0.0, 1.0)
    p.over(rim, p.grad([(0.0, '#fff9c4'), (0.24, '#ffdc74'), (0.48, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], (6.4, 3.8), (17.8, 19.4)))
    p.over(rim * p.soft(8.6, 5.0, 5.0, 1.4), '#ffffff', 0.62)
    p.over(rim * p.soft(16.4, 17.6, 5.0, 1.4), '#3a2206', 0.52)
    p.stroke(inner, 0.72, '#5c3808', 0.86, True)
    mi = p.poly(inner)
    p.over(mi, p.grad([(0.0, '#fbfdff'), (0.24, '#d8e6f6'), (0.5, '#a3b8d6'), (0.76, '#7088ac'), (1.0, '#465a80')], (7.6, 5.4), (16.4, 18.2)))
    p.over(mi * p.soft_ellipse(9.4, 8.2, 2.8, 2.4, 1.5), '#ffffff', 0.55)
    p.over(mi * p.soft_ellipse(14.6, 15.0, 3.2, 3.4, 1.4), '#2c3c5c', 0.42)
    chev = [(12.0, 7.4), (15.4, 10.6), (15.4, 12.6), (12.0, 9.4), (8.6, 12.6), (8.6, 10.6)]
    p.stroke(chev, 0.76, '#3c5276', 0.86, True)
    mc = p.poly(chev)
    p.over(mc, p.grad([(0.0, '#ffffff'), (0.25, '#e8f2fc'), (0.5, '#b9cbe4'), (0.75, '#7e95b8'), (1.0, '#4e6288')], (8.6, 7.4), (15.4, 12.6)))
    p.over(stroke_mask(p, [(8.9, 10.8), (12.0, 8.0)], 0.58) * mc, '#ffffff', 0.8)
    # boss gem
    gem(p, 12.0, 14.6, 1.5, CRIMSON, facets=5, ang=0.4, ink_w=0.4, glint=False)
    p.over(p.disc(11.76, 14.32, 0.4), '#ffffff', 0.86)
    p.add(p.soft(12.0, 14.6, 2.4, 1.5), '#ff6a5c', 0.34)
    # rivets on the rim
    for (rx, ry) in ((12.0, 4.7), (16.8, 6.2), (17.1, 11.5), (14.6, 16.4), (12.0, 18.9), (9.4, 16.4), (6.9, 11.5), (7.2, 6.2)):
        p.ink_disc(rx, ry, 0.5, 0.24, INK, 0.86)
        p.over(p.disc(rx, ry, 0.5) * mo, p.rgrad(rx, ry, 0.84, [(0, '#fff8c8'), (0.42, '#ffd564'), (0.85, '#c98a25'), (1, '#75480d')], fx=rx - 0.14, fy=ry - 0.16))
        p.over(p.disc(rx - 0.14, ry - 0.15, 0.18) * mo, '#ffffff', 0.85)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 6.4, 0.72, '#e0f4ff', 0.76)
    sparkle(p, 19.2, 17.8, 0.62, '#fff6d0', 0.68)


def ic_skill_hitpoints(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ff6b6b', [(0.0, '#7a2c34'), (0.35, '#58202a'), (0.7, '#36141c'), (1.0, '#1c0a0c')], 0.68)
    cx, cy = 12.0, 12.2
    p.add(well * p.soft(cx, cy - 0.4, 8.8, 1.5), '#ff7a6a', 0.52)
    hp = heart_pts(cx, cy, 1.55)
    p.stroke(hp, 1.02, INK, 0.94, True)
    mh = p.poly(hp)
    p.over(mh, p.rgrad(cx, cy - 1.4, 11.4, [(0.0, '#fff0e4'), (0.18, '#ffb4a0'), (0.42, '#ff6a5c'), (0.66, '#e43a3c'), (0.84, '#a8202c'), (1.0, '#6f1420')], fx=cx - 1.8, fy=cy - 2.4))
    p.over(mh * p.soft_ellipse(cx - 2.4, cy - 2.4, 2.8, 2.2, 1.5), '#ffffff', 0.62)
    p.over(mh * p.soft_ellipse(cx + 2.6, cy + 2.8, 3.0, 2.8, 1.4), '#4a0c14', 0.44)
    p.over(mh * p.ring(cx, cy, 4.6, 0.55), '#ffffff', 0.42)
    p.over(mh * p.ring(cx, cy, 4.6, 0.26), '#ffe6d8', 0.72)
    # glowing pulse trace
    pulse = [(cx - 4.9, cy + 0.6), (cx - 2.6, cy + 0.6), (cx - 1.4, cy - 2.6), (cx + 0.6, cy + 2.8), (cx + 1.8, cy - 0.6), (cx + 2.8, cy + 0.6), (cx + 4.9, cy + 0.6)]
    p.add(mh * p.soft(cx, cy, 4.6, 1.5), '#fff6c8', 0.46)
    p.stroke(pulse, 1.42, '#6a1c12', 0.7)
    p.stroke(pulse, 0.9, '#ffe9a0', 0.95)
    p.stroke(pulse, 0.44, '#ffffff', 0.96)
    p.over(p.disc(pulse[4][0], pulse[4][1], 0.68), '#ffffff', 0.85)
    p.add(mh * p.soft(pulse[4][0], pulse[4][1], 2.6, 1.5), '#fff8c0', 0.42)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 6.6, 0.74, '#ffd4c8', 0.76)
    sparkle(p, 18.8, 18.4, 0.64, '#fff6d0', 0.68)


def ic_skill_crafting(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#c9a4ff', [(0.0, '#5a4a8c'), (0.35, '#3e3070'), (0.7, '#261f4a'), (1.0, '#141028')], 0.62)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(11.2, 13.6, 8.4, 1.5), '#d4b4ff', 0.44)
    # potion flask: round body with a glowing elixir, tilted neck
    ang = 0.1
    bx, by = 12.4, 15.2
    def T(u, v):
        return rotpt(bx, by, ang, u, v)
    # cork/neck
    neck = [(T(-1.9, -7.6), T(-1.9, -5.0), T(-0.2, -3.6), T(1.9, -3.6), T(1.9, -5.0), T(1.9, -7.6))]
    neck = [T(-1.5, -6.8), T(-1.9, -4.9), T(-0.3, -3.6), T(0.3, -3.6), T(1.9, -4.9), T(1.5, -6.8)]
    p.stroke(neck, 0.9, INK, 0.94, True)
    mn = p.poly(neck)
    p.over(mn, p.grad([(0.0, '#ffffff'), (0.25, '#e4f0fc'), (0.5, '#a8c4e6'), (0.76, '#6c8cb8'), (1.0, '#34507a')], T(-1.9, -4.0), T(1.9, -4.0)))
    # lip rim
    lip = [T(-1.9, -5.4), T(1.9, -5.4), T(1.7, -6.0), T(-1.7, -6.0)]
    p.stroke(lip, 0.5, INK, 0.9, True)
    p.over(p.poly(lip), p.grad([(0, '#fff8e0'), (0.4, '#e8d8b4'), (0.8, '#b09c74'), (1, '#7a6848')], T(-1.8, -6.0), T(1.8, -5.4)))
    # cork
    cork = [T(-1.15, -6.4), T(-1.4, -8.3), T(-0.5, -8.8), T(0.5, -8.8), T(1.4, -8.3), T(1.15, -6.4)]
    p.stroke(cork, 0.5, INK, 0.92, True)
    mcork = p.poly(cork)
    p.over(mcork, p.grad([(0, '#f6d8a8'), (0.4, '#cf9c5c'), (0.8, '#8a5a2c'), (1, '#5a3614')], T(-1.2, -8.6), T(1.2, -6.4)))
    p.over(stroke_mask(p, [T(-0.9, -8.4), T(-0.2, -8.6)], 0.36) * mcork, '#ffffff', 0.56)
    # glass bulb
    body = p.disc(T(0, 1.3)[0], T(0, 1.3)[1], 4.9)
    p.over(p.disc(T(0, 1.3)[0], T(0, 1.3)[1], 5.5), INK, 0.94)
    p.over(body, p.rgrad(T(0, 1.3)[0], T(0, 1.3)[1], 7.4, [(0.0, '#ffffff'), (0.2, '#d8f0ff'), (0.44, '#8ac8f2'), (0.7, '#4c88c8'), (0.88, '#2c5698'), (1.0, '#142c5c')], fx=T(-0.8, 0.3)[0], fy=T(-0.8, 0.3)[1]))
    # glowing elixir filling the lower two-thirds
    liq_pts = [T(-4.9, 1.6), T(-4.2, 3.4), T(-2.6, 5.0), T(0.0, 6.2), T(2.6, 5.0), T(4.2, 3.4), T(4.9, 1.6), T(4.2, 0.6), T(2.4, 0.2), T(0.0, 0.0), T(-2.4, 0.2), T(-4.2, 0.6)]
    ml = p.poly(liq_pts) * body
    p.add(ml * p.soft(*T(0, 2.2), 4.8, 1.5), '#ff7ad8', 0.4)
    p.over(ml, p.grad([(0.0, '#ffe0f4'), (0.22, '#f08ce0'), (0.48, '#c85ce0'), (0.72, '#8c38c8'), (0.9, '#5a1e90'), (1.0, '#32105a')], T(-3.4, 0.4), T(3.4, 5.8)))
    p.over(ml * p.soft_ellipse(*T(-1.8, 1.6), 2.0, 1.8, 1.5), '#ffffff', 0.56)
    # liquid surface line highlight
    surf = [T(-4.2, 1.0), T(-2.0, 0.6), T(0.0, 0.5), T(2.0, 0.6), T(4.2, 1.0)]
    p.over(stroke_mask(p, surf, 0.7) * ml, '#ffe8fa', 0.85)
    p.over(stroke_mask(p, [(x, y + 0.42) for (x, y) in surf], 0.36) * ml, '#ffffff', 0.8)
    # glass shine crescent
    hlpts = [T(-3.6, 0.2), T(-3.8, -0.6), T(-3.2, -1.8), T(-2.2, -2.6)]
    hm = stroke_mask(p, catmull(hlpts, 5), 0.85) * body
    p.over(hm, '#ffffff', 0.72)
    p.over(p.disc(*T(-3.4, -2.4), 0.56) * body, '#ffffff', 0.85)
    # bubbles rising in the elixir
    for (bu, bv, br) in ((-1.8, 2.4, 0.62), (1.4, 3.4, 0.52), (-0.4, 4.2, 0.42), (2.2, 1.6, 0.38)):
        bxx, byy = T(bu, bv)
        p.over(p.disc(bxx, byy, br) * ml, '#ffd0f4', 0.85)
        p.over(p.disc(bxx, byy, br) * ml, '#ffffff', 0.28)
        p.over(p.disc(bxx - br * 0.3, byy - br * 0.34, br * 0.4) * ml, '#ffffff', 0.9)
    # tiny sparkle glints on the glass rim
    p.add(p.soft(*T(3.2, -1.8), 2.0, 1.5), '#ffffff', 0.4)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 9.4, 0.72, '#f0d0ff', 0.76)
    sparkle(p, 19.2, 17.8, 0.62, '#ffe6ff', 0.68)
    sparkle(p, 5.4, 18.2, 0.56, '#ffffff', 0.64)


def ic_skill_smithing(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ffc27a', [(0.0, '#6a5a3f'), (0.35, '#4a3e2c'), (0.7, '#2e2618'), (1.0, '#18120c')], 0.66)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#ffc27a', 0.42)
    # anvil silhouette
    anvil = [(4.6, 10.8), (6.0, 9.6), (9.4, 9.4), (17.6, 9.4), (18.8, 10.0), (18.4, 11.4), (17.4, 12.2), (14.4, 12.4), (14.2, 14.2), (17.4, 15.2), (17.8, 17.0), (16.0, 17.6), (7.8, 17.6), (6.6, 17.0), (6.8, 15.4), (9.6, 14.2), (9.4, 12.2), (7.8, 12.0), (5.2, 11.8)]
    p.stroke(anvil, 1.0, INK, 0.94, True)
    ma = p.poly(anvil)
    p.over(ma, p.grad([(0.0, '#ffffff'), (0.2, '#e6eef8'), (0.42, '#b9c8de'), (0.64, '#8898b8'), (0.84, '#56668c'), (1.0, '#2e3c5e')], (5.0, 9.4), (18.0, 17.8)))
    p.over(stroke_mask(p, [(6.2, 10.2), (10.2, 10.0), (16.8, 10.0)], 0.8) * ma, '#ffffff', 0.72)
    p.over(stroke_mask(p, [(9.8, 14.4), (9.8, 15.4), (14.4, 15.4)], 0.5) * ma, '#33425c', 0.6)
    p.over(stroke_mask(p, [(8.4, 16.8), (15.6, 16.8)], 0.44) * ma, '#2a364e', 0.62)
    p.over(stroke_mask(p, [(15.2, 12.6), (17.4, 13.4)], 0.42) * ma, '#31425c', 0.5)
    # forge glow on the anvil top
    p.add(ma * p.soft(11.8, 9.6, 4.0, 1.5), '#ffb84a', 0.42)
    # hammer: handle up-right, head resting on the anvil top
    hx, hy = 12.0, 8.4
    ang = -0.62
    def T(u, v):
        return rotpt(hx, hy, ang, u, v)
    # handle
    wire_tube(p, [T(0.2, 0.0), T(7.4, 0.0)], 0.72, WOOD, 0.5, hl=0.62)
    wire_tube(p, [T(6.0, 0.0), T(7.4, 0.0)], 0.82, LEATHER, 0.44, hl=0.55)
    # hammer head block
    hb = [T(-1.9, -1.45), T(0.9, -1.65), T(1.1, 1.65), T(-1.9, 1.45)]
    p.stroke(hb, 0.9, INK, 0.94, True)
    mhb = p.poly(hb)
    p.over(mhb, p.grad([(0.0, '#ffffff'), (0.22, '#e8f1fb'), (0.46, '#b9cae2'), (0.7, '#8598ba'), (0.86, '#56698c'), (1.0, '#33425e')], T(-1.8, -1.6), T(-1.8, 1.6)))
    p.over(stroke_mask(p, [T(-1.6, -1.1), T(0.7, -1.25)], 0.6) * mhb, '#ffffff', 0.72)
    p.over(stroke_mask(p, [T(-1.6, 1.05), T(0.8, 1.25)], 0.5) * mhb, '#31425c', 0.6)
    # gold band on the hammer head
    band = [T(-0.4, -1.62), T(0.5, -1.72), T(0.5, 1.72), T(-0.4, 1.62)]
    p.over(p.poly(band) * mhb, p.grad([(0, '#fff8c8'), (0.35, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], T(0.6, -1.7), T(0.6, 1.7)), 0.95)
    p.over(stroke_mask(p, [T(0.4, -1.4), T(0.4, 1.4)], 0.3) * mhb, '#ffffff', 0.6)
    # strike sparks flying off the impact
    ix, iy = T(-1.0, 1.5)
    p.add(p.soft(ix, iy, 3.2, 1.5), '#ffe07a', 0.62)
    p.over(p.disc(ix, iy, 0.62), '#ffffff', 0.92)
    for k in range(5):
        a = 0.4 + k * 0.72
        rr = 1.9 + (k % 2) * 0.7
        sx2, sy2 = ix + rr * math.cos(a) - 0.8, iy + rr * math.sin(a) + 0.5
        p.stroke([(ix + 0.5 * math.cos(a), iy + 0.5 * math.sin(a)), (sx2, sy2)], 0.7, '#ff9a2a', 0.85)
        p.stroke([(ix + 0.5 * math.cos(a), iy + 0.5 * math.sin(a)), (sx2, sy2)], 0.3, '#fff6c0', 0.95)
        p.over(p.disc(sx2, sy2, 0.24), '#fff2b4', 0.92)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 6.8, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 19.2, 18.2, 0.6, '#fff6d0', 0.68)


def ic_skill_agility(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#7fc8ff', [(0.0, '#2f5a8a'), (0.35, '#214668'), (0.7, '#143048'), (1.0, '#0a1826')], 0.62)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#7fc8ff', 0.42)
    # speed streaks behind the boot
    for (a, b, w) in (((3.6, 12.8), (7.2, 12.8), 0.6), ((4.2, 15.6), (6.4, 15.6), 0.5), ((3.9, 10.2), (6.2, 10.2), 0.45), ((5.0, 18.4), (6.6, 18.4), 0.36)):
        p.stroke([a, b], w + 0.3, '#2a5ca8', 0.6)
        p.stroke([a, b], w, '#e8f8ff', 0.9)
    # wing feathers sweeping up from the heel
    wing = [
        [(8.4, 13.4), (7.2, 9.4), (4.2, 5.6), (6.2, 8.8), (8.8, 12.0)],
        [(9.0, 14.2), (8.4, 10.4), (5.4, 7.4), (7.6, 10.2), (9.6, 12.6)],
        [(9.6, 15.2), (9.6, 12.0), (7.6, 9.8), (9.2, 12.4), (10.0, 14.8)],
    ]
    for i, f in enumerate(wing):
        p.stroke(f, 0.74, INK, 0.9, True)
        mf = p.poly(f)
        stops = [(0, '#ffffff'), (0.3, '#e8f6ff'), (0.6, '#b8e0ff'), (0.85, '#6cb8ec'), (1, '#2c78c8')] if i == 0 else [(0, '#ffffff'), (0.3, '#e0f4ff'), (0.6, '#a8d8f8'), (0.85, '#5fa8e0'), (1, '#2868b8')]
        p.over(mf, p.grad(stops, f[2], f[1]))
        p.over(stroke_mask(p, [f[2], f[1]], 0.36) * mf, '#ffffff', 0.6)
    # boot leather upper
    boot = [(10.2, 5.8), (13.4, 5.8), (13.8, 10.4), (15.4, 12.6), (19.6, 12.6), (21.0, 14.2), (20.4, 16.4), (18.6, 17.2), (10.8, 17.2), (9.2, 16.0), (9.0, 14.2), (9.6, 10.6)]
    p.stroke(boot, 1.0, INK, 0.94, True)
    mb = p.poly(boot)
    p.over(mb, p.grad([(0.0, '#f2cf9c'), (0.22, '#d6a46c'), (0.46, '#a87342'), (0.7, '#80522c'), (0.86, '#5d3818'), (1.0, '#3e240c')], (9.0, 5.6), (20.6, 17.4)))
    p.over(stroke_mask(p, [(10.0, 7.4), (11.0, 6.4), (12.6, 6.4)], 0.66) * mb, '#fff3d0', 0.6)
    p.over(mb * p.soft_ellipse(16.8, 14.2, 3.4, 2.2, 1.5), '#ffffff', 0.32)
    p.over(stroke_mask(p, [(9.6, 10.2), (13.4, 10.6)], 0.6) * mb, '#4e2e14', 0.7)
    p.over(stroke_mask(p, [(9.8, 9.6), (13.2, 10.0)], 0.3) * mb, '#f6dcae', 0.55)
    # toe cap plate
    toe = [(16.4, 12.6), (19.6, 12.6), (21.0, 14.2), (20.4, 16.4), (18.6, 17.2), (16.8, 17.2), (16.4, 15.2), (15.6, 13.6)]
    p.stroke(toe, 0.72, INK, 0.9, True)
    mtoe = p.poly(toe)
    p.over(mtoe, p.grad([(0.0, '#ffffff'), (0.22, '#e4eefb'), (0.48, '#b4c6e4'), (0.72, '#7b93bc'), (0.9, '#52668e'), (1.0, '#33425e')], (16.4, 12.6), (20.4, 17.2)))
    p.over(stroke_mask(p, [(17.4, 13.2), (19.6, 13.4), (20.2, 14.2)], 0.56) * mtoe, '#ffffff', 0.72)
    p.over(stroke_mask(p, [(16.9, 13.6), (17.8, 15.6), (18.4, 17.0)], 0.46) * mtoe, '#31486c', 0.6)
    # cuff fold
    cuff = [(9.4, 5.2), (13.9, 5.2), (14.1, 7.0), (13.4, 7.8), (9.4, 7.6), (9.0, 6.6)]
    p.stroke(cuff, 0.72, INK, 0.9, True)
    mcuf = p.poly(cuff)
    p.over(mcuf, p.grad([(0.0, '#fff0d4'), (0.3, '#e4b880'), (0.62, '#bd8652'), (0.85, '#8a5c30'), (1.0, '#5c3816')], (9.0, 5.2), (14.1, 7.8)))
    p.over(stroke_mask(p, [(9.8, 5.9), (12.4, 5.8)], 0.6) * mcuf, '#ffffff', 0.6)
    # lace/strap across the ankle
    p.stroke([(10.2, 10.6), (13.6, 10.8)], 0.9, '#3f2410', 0.85)
    p.stroke([(10.2, 10.6), (13.6, 10.8)], 0.44, '#e8c490', 0.9)
    p.ink_disc(13.9, 10.9, 0.9, 0.4, INK, 0.92)
    p.over(p.disc(13.9, 10.9, 0.9), p.rgrad(13.9, 10.9, 1.4, [(0, '#fff8c8'), (0.38, '#ffd564'), (0.75, '#cf8b28'), (1, '#7e4b0e')], fx=13.6, fy=10.6))
    p.over(p.disc(13.6, 10.62, 0.26), '#ffffff', 0.82)
    # sole band
    sole = [(9.2, 16.0), (10.8, 17.2), (18.6, 17.2), (20.4, 16.4), (20.6, 17.8), (18.6, 19.2), (10.6, 19.2), (8.8, 17.8)]
    p.stroke(sole, 0.8, INK, 0.94, True)
    msole = p.poly(sole)
    p.over(msole, p.grad([(0.0, '#5a4030'), (0.35, '#40281a'), (0.7, '#28160c'), (1.0, '#140a04')], (9.0, 16.0), (20.4, 19.2)))
    p.over(stroke_mask(p, [(9.8, 17.6), (18.6, 17.6)], 0.4) * msole, '#8a6a48', 0.6)
    p.over(stroke_mask(p, [(10.6, 18.6), (18.4, 18.6)], 0.34) * msole, '#0a0502', 0.6)
    # glowing swirl at the wing root
    p.add(well * p.soft(8.8, 12.6, 3.4, 1.5), '#a8f0ff', 0.42)
    p.over(p.disc(8.8, 12.4, 0.52), '#ffffff', 0.85)
    sparkle(p, 19.8, 4.6, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.6, 8.0, 0.72, '#c8f4ff', 0.76)
    sparkle(p, 19.4, 19.2, 0.62, '#fff6d0', 0.68)
    sparkle(p, 14.6, 3.6, 0.56, '#ffffff', 0.64)


def ic_prayer(p):
    backdrop(p, 12, 12.2, 12.0)
    well = ability_well(p, '#ffe6a0', [(0.0, '#7a5c30'), (0.35, '#584020'), (0.7, '#382814'), (1.0, '#1e1408')], 0.68)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, cy, 9.0, 1.5), '#ffe8a0', 0.56)
    # halo ring
    halo = p.ring(cx, cy, 5.8, 1.35) * well
    p.over(halo, p.rgrad(cx, cy, 8.2, [(0.0, '#ffffff'), (0.3, '#fff8d0'), (0.58, '#ffe078'), (0.82, '#e8a838'), (1.0, '#9a6418')], fx=cx - 1.4, fy=cy - 1.6))
    p.over(halo * p.soft(cx - 2.2, cy - 2.8, 4.4, 1.4), '#ffffff', 0.68)
    p.over(halo * p.soft(cx + 2.4, cy + 3.0, 4.4, 1.4), '#5a3808', 0.5)
    # radiant rays beyond the halo
    for k in range(12):
        a = k * math.pi / 6 + 0.26
        inner_r = 6.9
        outer_r = 9.4 if k % 2 == 0 else 8.2
        ix, iy = cx + inner_r * math.cos(a), cy + inner_r * math.sin(a)
        ox, oy = cx + outer_r * math.cos(a), cy + outer_r * math.sin(a)
        p.stroke([(ix, iy), (ox, oy)], 0.92, '#ffd05a', 0.85)
        p.stroke([(ix, iy), (ox, oy)], 0.4, '#ffffff', 0.92)
        p.over(p.disc(ox, oy, 0.34), '#fff8d0', 0.95)
        p.add(p.soft(ox, oy, 1.6, 1.5), '#ffe8a0', 0.5)
    # 8-point holy star
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 5.0 if i % 2 == 0 else 1.6
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.stroke(star, 0.7, '#6a4408', 0.88, True)
    ms = p.poly(star)
    p.over(ms, p.grad([(0.0, '#ffffff'), (0.26, '#fff8d0'), (0.5, '#ffdc6a'), (0.74, '#e8a232'), (0.9, '#b2721a'), (1.0, '#70460c')], (cx - 3.8, cy - 4.0), (cx + 3.8, cy + 4.0)))
    p.over(stroke_mask(p, [(cx - 1.0, cy - 3.6), (cx - 0.6, cy - 1.2), (cx, cy - 0.2)], 0.64) * ms, '#ffffff', 0.84)
    p.over(stroke_mask(p, [(cx + 1.2, cy + 3.8), (cx + 0.8, cy + 1.6)], 0.46) * ms, '#70460c', 0.55)
    # bright heart-orb at the center
    p.ink_disc(cx, cy, 1.6, 0.4, '#6a4408', 0.9)
    orb = p.disc(cx, cy, 1.6)
    p.over(orb, p.rgrad(cx, cy, 2.7, [(0.0, '#ffffff'), (0.3, '#fff6d8'), (0.58, '#ffe278'), (0.82, '#e89c2c'), (1.0, '#8a5210')], fx=cx - 0.5, fy=cy - 0.5))
    p.over(p.disc(cx - 0.5, cy - 0.5, 0.56), '#ffffff', 0.94)
    p.add(p.soft(cx, cy, 3.8, 1.5), '#fff8d8', 0.56)
    sparkle(p, 19.8, 4.4, 0.96, '#ffffff', 0.92)
    sparkle(p, 4.2, 8.0, 0.76, '#fff2b4', 0.8)
    sparkle(p, 19.0, 18.6, 0.66, '#fff6d0', 0.72)
    sparkle(p, 5.4, 17.6, 0.6, '#ffffff', 0.68)


def disc_small_well(p, glow_col, stops, glow_a=0.62):
    p.glow(12.0, 12.0, 13.2, glow_col, glow_a, 1.8)
    p.ink_disc(12.0, 12.0, 10.7, 0.6, INK, 0.95)
    base = p.disc(12.0, 12.0, 10.7)
    p.over(base, p.grad([(0.0, '#fff8d0'), (0.22, '#ffe278'), (0.46, '#f2b741'), (0.68, '#c88926'), (0.86, '#945d18'), (1.0, '#5a350c')], (6.0, 4.6), (18.6, 20.0)))
    rim = p.ring(12.0, 12.0, 9.45, 1.1)
    p.over(rim, p.grad([(0.0, '#fffbe0'), (0.3, '#ffe078'), (0.6, '#dc9c30'), (0.85, '#9a6118'), (1.0, '#603c0c')], (5.0, 4.0), (19.4, 20.2)))
    p.over(rim * p.soft(8.0, 6.0, 5.0, 1.4), '#ffffff', 0.6)
    p.over(rim * p.soft(16.4, 17.4, 5.0, 1.4), '#3a2206', 0.5)
    well = p.disc(12.0, 12.0, 8.4)
    p.over(well, p.rgrad(12.0, 12.0, 11.2, stops, fx=10.2, fy=9.8))
    p.over(well * p.ring(12.0, 12.0, 7.75, 0.5), '#000000', 0.26)
    return well


def ic_disc_biome(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#9fdc8a', [(0.0, '#4a8a58'), (0.35, '#2f6040'), (0.7, '#1d3e2a'), (1.0, '#0c2014')], 0.64)
    p.add(well * p.soft(12.0, 12.0, 8.6, 1.5), '#b8f0a0', 0.44)
    leaf = [(5.4, 18.2), (5.2, 13.2), (6.8, 9.2), (9.8, 6.4), (13.8, 5.2), (17.6, 4.8), (19.0, 5.2), (19.0, 8.6), (17.8, 12.2), (15.2, 15.4), (11.4, 17.8), (7.6, 18.6)]
    p.stroke(leaf, 1.0, INK, 0.94, True)
    ml = p.poly(leaf)
    p.over(ml, p.grad([(0.0, '#e8ffc0'), (0.2, '#b8ee7c'), (0.44, '#7cd04a'), (0.68, '#4fa832'), (0.86, '#2f7a24'), (1.0, '#1a4c16')], (5.4, 18.2), (18.8, 5.2)))
    p.over(ml * p.soft_ellipse(9.4, 9.0, 3.4, 2.6, 1.5), '#ffffff', 0.5)
    p.over(ml * p.soft_ellipse(15.0, 14.6, 3.4, 3.2, 1.4), '#1e5a16', 0.4)
    # stem and veins
    stem = [(6.4, 20.4), (7.8, 17.6), (9.8, 13.2), (12.8, 9.2), (16.8, 6.4)]
    p.stroke(stem, 1.6, INK, 0.9)
    p.stroke(stem, 0.8, '#e8ffc0', 0.92)
    p.stroke([(x - 0.16, y - 0.2) for (x, y) in stem], 0.32, '#ffffff', 0.85)
    for (a, b) in (((9.4, 14.4), (7.4, 12.4)), ((11.4, 11.6), (9.2, 10.6)), ((13.8, 9.4), (12.0, 8.0)), ((8.4, 16.2), (9.0, 15.4))):
        p.stroke([a, b], 1.2, '#1e5a16', 0.7)
        p.stroke([a, b], 0.5, '#a8e878', 0.85)
    sparkle(p, 19.6, 4.4, 0.92, '#ffffff', 0.9)
    sparkle(p, 4.4, 16.4, 0.7, '#d4ffb0', 0.76)
    sparkle(p, 17.4, 18.4, 0.6, '#fff6d0', 0.68)


def ic_disc_landmark(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#ffcf6b', [(0.0, '#8a6a30'), (0.35, '#64491c'), (0.7, '#402c12'), (1.0, '#221606')], 0.66)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#ffdc88', 0.44)
    # hill base
    base = p.ellipse(12.0, 19.0, 6.2, 1.6)
    p.over(base * well, '#3a2a10', 0.5)
    # tower body
    body = [(8.6, 19.4), (9.4, 9.6), (10.6, 8.4), (13.4, 8.4), (14.6, 9.6), (15.4, 19.4)]
    p.stroke(body, 0.92, INK, 0.94, True)
    mb = p.poly(body)
    p.over(mb, p.grad([(0.0, '#ffffff'), (0.2, '#e6eef8'), (0.42, '#b9c8de'), (0.64, '#8898b8'), (0.84, '#56668c'), (1.0, '#2e3c5e')], (8.4, 8.6), (15.4, 19.6)))
    p.over(stroke_mask(p, [(9.4, 10.0), (10.6, 9.0), (12.0, 8.8)], 0.56) * mb, '#ffffff', 0.7)
    p.over(stroke_mask(p, [(10.0, 12.0), (10.4, 19.0)], 0.5) * mb, '#33425c', 0.6)
    p.over(stroke_mask(p, [(14.4, 10.0), (14.0, 19.0)], 0.6) * mb, '#2a364e', 0.5)
    # battlement rim
    rim = p.rrect(12.0, 8.6, 8.0, 1.5, 0.5)
    p.ink_rrect(12.0, 8.6, 8.0, 1.5, 0.5, ow=0.46)
    p.over(rim, p.grad([(0.0, '#ffffff'), (0.3, '#d8e4f4'), (0.6, '#a0b2cc'), (0.85, '#6a7fa0'), (1.0, '#404f70')], (8.0, 7.6), (16.0, 9.6)))
    p.over(stroke_mask(p, [(8.6, 8.1), (15.4, 8.1)], 0.36) * rim, '#ffffff', 0.66)
    for mx in (8.6, 15.4):
        m = p.rrect(mx, 7.0, 1.9, 2.2, 0.4)
        p.ink_rrect(mx, 7.0, 1.9, 2.2, 0.4, ow=0.44)
        p.over(m, p.grad([(0.0, '#ffffff'), (0.28, '#d8e4f4'), (0.58, '#a0b2cc'), (0.84, '#6a7fa0'), (1.0, '#404f70')], (mx - 1.0, 5.8), (mx + 1.0, 8.2)))
    # windows glowing warm
    for wy in (12.6, 16.6):
        win = p.rrect(12.0, wy, 1.7, 2.5, 0.75)
        p.ink_rrect(12.0, wy, 1.7, 2.5, 0.75, ow=0.38)
        p.add(win, '#ffb84a', 0.4)
        p.over(win, p.rgrad(12.0, wy, 2.4, [(0, '#ffffff'), (0.3, '#fff2b0'), (0.6, '#ffc95a'), (0.85, '#e08a22'), (1, '#8a5210')], fx=11.7, fy=wy - 0.4))
    # beacon flame
    flame = [(12.0, 2.2), (12.8, 4.0), (13.8, 5.4), (14.2, 7.0), (13.4, 8.3), (12.0, 8.9), (10.6, 8.3), (9.8, 7.0), (10.2, 5.4), (11.2, 4.0)]
    p.add(well * p.soft(12.0, 5.6, 4.4, 1.5), '#ffb84a', 0.56)
    p.stroke(flame, 0.86, INK, 0.93, True)
    mf = p.poly(flame)
    p.over(mf, p.grad([(0.0, '#fff8c4'), (0.22, '#ffd874'), (0.46, '#ffa838'), (0.68, '#f46522'), (0.86, '#c0390f'), (1.0, '#8a2408')], (12.0, 2.4), (12.0, 8.8)))
    core = [(12.0, 5.2), (12.6, 6.3), (12.8, 7.3), (12.0, 8.3), (11.2, 7.3), (11.4, 6.3)]
    p.over(p.poly(core), p.grad([(0, '#ffffff'), (0.4, '#fffbe0'), (0.75, '#ffe27a'), (1, '#ffb73a')], (12.0, 5.2), (12.0, 8.3)), 0.95)
    for (ex, ey, r) in ((16.6, 4.2, 0.3), (19.0, 6.8, 0.26), (5.8, 4.8, 0.28), (17.4, 8.2, 0.22)):
        p.add(p.soft(ex, ey, r * 3.4, 1.5), '#ffd070', 0.6)
        p.over(p.disc(ex, ey, r), '#fff2b4', 0.96)
    sparkle(p, 20.0, 4.2, 0.94, '#ffffff', 0.92)
    sparkle(p, 4.2, 10.6, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 18.8, 18.4, 0.6, '#fff6d0', 0.68)


def ic_disc_village(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#ffd166', [(0.0, '#8a6a30'), (0.35, '#64491c'), (0.7, '#402c12'), (1.0, '#221606')], 0.64)
    p.add(well * p.soft(12.0, 12.0, 8.6, 1.5), '#ffdc88', 0.42)
    # chimney
    p.ink_rrect(16.2, 7.2, 2.0, 3.8, 0.35, ow=0.4)
    chim = p.rrect(16.2, 7.2, 2.0, 3.8, 0.35)
    p.over(chim, p.grad([(0, '#f2c2a0'), (0.4, '#c98766'), (0.8, '#8a5a44'), (1, '#5a3630')], (15.2, 5.2), (17.2, 9.0)))
    p.over(stroke_mask(p, [(15.4, 7.9), (17.0, 7.9)], 0.3) * chim, '#6b4030', 0.7)
    p.ink_rrect(16.2, 5.4, 2.4, 1.0, 0.35, ow=0.38)
    cap = p.rrect(16.2, 5.4, 2.4, 1.0, 0.35)
    p.over(cap, p.grad([(0, '#e8c4a4'), (0.5, '#b88466'), (1, '#74503c')], (15.0, 4.8), (17.4, 6.0)))
    # walls
    wall = p.rrect(12.0, 14.7, 10.2, 8.9, 1.0)
    p.ink_rrect(12.0, 14.7, 10.2, 8.9, 1.0, ow=0.56)
    mw = p.rrect(12.0, 14.7, 10.2, 8.9, 1.0)
    p.over(mw, p.grad([(0.0, '#fff4dc'), (0.25, '#f2dcb4'), (0.5, '#cfb286'), (0.76, '#a48a5e'), (1.0, '#77603c')], (6.2, 10.4), (17.8, 19.2)))
    p.over(mw * p.soft_ellipse(14.6, 17.2, 3.0, 2.4, 1.4), '#6a5230', 0.36)
    # door
    door = p.rrect(12.0, 17.9, 3.6, 5.2, 1.6)
    p.ink_rrect(12.0, 17.9, 3.6, 5.2, 1.6, ow=0.48)
    p.over(door, p.grad([(0.0, '#c08c58'), (0.3, '#9a663a'), (0.62, '#744a24'), (0.86, '#4e3114'), (1.0, '#33200a')], (10.4, 15.4), (13.6, 20.6)))
    p.over(stroke_mask(p, [(10.8, 16.2), (10.8, 20.4)], 0.34) * door, '#3f2410', 0.62)
    p.over(stroke_mask(p, [(11.1, 16.2), (11.1, 20.2)], 0.18) * door, '#e2b884', 0.5)
    p.ink_disc(13.2, 18.1, 0.46, 0.22, INK, 0.9)
    p.over(p.disc(13.2, 18.1, 0.46), p.rgrad(13.2, 18.1, 0.78, [(0, '#fff8c8'), (0.4, '#ffd564'), (0.8, '#c98a25'), (1, '#75480d')], fx=13.08, fy=17.96))
    p.over(p.disc(13.08, 17.96, 0.16), '#ffffff', 0.85)
    # glowing windows
    for wx in (7.9, 16.1):
        win = p.rrect(wx, 13.7, 2.3, 2.6, 0.45)
        p.ink_rrect(wx, 13.7, 2.3, 2.6, 0.45, ow=0.36)
        p.add(win, '#ffd070', 0.6)
        p.over(win, p.rgrad(wx, 13.7, 1.9, [(0, '#ffffff'), (0.3, '#fff2b0'), (0.6, '#ffc95a'), (0.85, '#e08a22'), (1, '#8a5210')], fx=wx - 0.3, fy=13.3))
        p.stroke([(wx, 12.4), (wx, 15.0)], 0.26, '#7a4a10', 0.62)
        p.stroke([(wx - 0.95, 13.7), (wx + 0.95, 13.7)], 0.26, '#7a4a10', 0.62)
    # roof
    roof = [(3.8, 10.8), (12.0, 3.4), (20.2, 10.8), (19.2, 12.9), (12.0, 7.2), (4.8, 12.9)]
    p.stroke(roof, 0.96, INK, 0.94, True)
    mr = p.poly(roof)
    p.over(mr, p.grad([(0.0, '#ffe0b0'), (0.24, '#ffb070'), (0.5, '#ee7a4a'), (0.74, '#c45234'), (0.9, '#933822'), (1.0, '#6b2416')], (7.0, 3.8), (17.0, 12.9)))
    p.over(stroke_mask(p, [(5.2, 10.4), (12.0, 4.4), (16.0, 7.4)], 0.62) * mr, '#fff2cc', 0.56)
    p.over(stroke_mask(p, [(13.4, 8.4), (18.8, 10.9)], 0.52) * mr, '#5a1a10', 0.5)
    for t in (0.3, 0.56, 0.8):
        yy = 2.9 + t * 8.3
        wdt = t * 8.0
        p.over(stroke_mask(p, catmull([(12.0 - wdt, yy + 0.85), (12.0, yy + 1.28), (12.0 + wdt, yy + 0.85)], 5), 0.32) * mr, '#8a2e1c', 0.55)
    p.over(stroke_mask(p, [(12.0, 3.8), (12.0, 6.2)], 0.5) * mr, '#ffe8b0', 0.64)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 8.8, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 18.6, 18.4, 0.6, '#fff6d0', 0.68)


def ic_disc_lair(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#ff8a5c', [(0.0, '#8a3028'), (0.35, '#62211c'), (0.7, '#3e1412'), (1.0, '#200a08')], 0.68)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#ffb070', 0.46)
    # crown body
    crown = [(6.4, 17.2), (5.9, 9.2), (9.0, 11.9), (12.0, 6.9), (15.0, 11.9), (18.1, 9.2), (17.6, 17.2)]
    p.stroke(crown, 0.98, INK, 0.94, True)
    mc = p.poly(crown)
    p.over(mc, p.grad([(0.0, '#fff9c4'), (0.2, '#ffe278'), (0.44, '#f2b741'), (0.66, '#c88926'), (0.84, '#945d18'), (1.0, '#5a350c')], (6.0, 7.0), (18.0, 17.6)))
    p.over(stroke_mask(p, [(6.9, 9.8), (7.6, 9.2), (7.9, 12.2), (7.2, 12.8)], 0.62) * mc, '#ffffff', 0.66)
    p.over(stroke_mask(p, [(12.0, 7.6), (11.6, 11.2)], 0.52) * mc, '#ffe8a8', 0.6)
    p.over(stroke_mask(p, [(8.4, 16.8), (9.4, 13.2)], 0.44) * mc, '#3a2206', 0.46)
    # base band
    band = p.rrect(12.0, 18.0, 11.4, 2.6, 1.0)
    p.ink_rrect(12.0, 18.0, 11.4, 2.6, 1.0, ow=0.56)
    mb = p.rrect(12.0, 18.0, 11.4, 2.6, 1.0)
    p.over(mb, p.grad([(0.0, '#fffbe0'), (0.3, '#ffe078'), (0.6, '#dc9c30'), (0.85, '#9a6118'), (1.0, '#603c0c')], (6.2, 16.8), (17.8, 19.4)))
    p.over(stroke_mask(p, [(7.2, 17.1), (16.8, 17.1)], 0.44) * mb, '#ffffff', 0.68)
    p.over(stroke_mask(p, [(7.6, 19.0), (16.4, 19.0)], 0.4) * mb, '#4a2c08', 0.5)
    # gems: ruby centre, emerald sides
    p.ink_disc(12.0, 18.0, 1.24, 0.42, INK, 0.93)
    gem(p, 12.0, 18.0, 1.24, CRIMSON, facets=5, ang=0.4, ink_w=0.34, glint=False)
    p.over(p.disc(11.7, 17.68, 0.34), '#ffffff', 0.88)
    for (gx, gy, pal) in ((8.0, 18.0, GREEN), (16.0, 18.0, CYAN)):
        p.ink_disc(gx, gy, 0.72, 0.3, INK, 0.9)
        gem(p, gx, gy, 0.72, pal, facets=4, ang=0.4, ink_w=0.2, glint=False)
        p.over(p.disc(gx - 0.22, gy - 0.24, 0.22), '#ffffff', 0.85)
    # tip jewels
    for (gx, gy, rr) in ((5.9, 8.6, 0.98), (12.0, 6.4, 1.08), (18.1, 8.6, 0.98)):
        p.ink_disc(gx, gy, rr, 0.36, INK, 0.92)
        gem(p, gx, gy, rr, CRIMSON, facets=5, ang=0.4, ink_w=0.3, glint=False)
        p.over(p.disc(gx - 0.32, gy - 0.36, 0.3), '#ffffff', 0.88)
        p.add(p.soft(gx, gy, rr * 1.7, 1.5), '#ff8a5c', 0.3)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 5.6, 0.72, '#ffd4b8', 0.76)
    sparkle(p, 19.2, 13.8, 0.62, '#fff6d0', 0.68)


def ic_disc_cave(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#b9a0ff', [(0.0, '#4a3a6c'), (0.35, '#332a52'), (0.7, '#1e1a38'), (1.0, '#0c0a1e')], 0.64)
    p.add(well * p.soft(12.0, 12.0, 8.6, 1.5), '#c8b4ff', 0.4)
    arch = [(4.6, 19.4), (4.6, 11.6), (6.4, 7.4), (9.2, 5.2), (12.0, 4.4), (14.8, 5.2), (17.6, 7.4), (19.4, 11.6), (19.4, 19.4)]
    p.stroke(arch, 0.98, INK, 0.94, True)
    ma = p.poly(arch)
    p.over(ma, p.grad([(0.0, '#f0ead6'), (0.24, '#cec4a8'), (0.5, '#a89e84'), (0.76, '#80765e'), (1.0, '#544a38')], (5.0, 5.0), (19.2, 19.4)))
    p.over(stroke_mask(p, [(5.6, 12.2), (6.8, 8.4), (9.4, 6.0), (12.0, 5.2)], 0.7) * ma, '#ffffff', 0.6)
    p.over(stroke_mask(p, [(6.4, 9.0), (7.4, 7.0), (9.6, 5.6)], 0.5) * ma, '#9ed47a', 0.6)
    p.over(stroke_mask(p, [(17.0, 7.6), (18.4, 11.4), (18.4, 18.8)], 0.5) * ma, '#3f3828', 0.52)
    p.over(stroke_mask(p, [(8.2, 8.2), (9.4, 9.4), (9.2, 11.2)], 0.36) * ma, '#5a5040', 0.6)
    # inner opening
    hole = [(7.5, 19.2), (7.5, 12.4), (8.9, 9.4), (12.0, 8.1), (15.1, 9.4), (16.5, 12.4), (16.5, 19.2)]
    p.stroke(hole, 0.8, INK, 0.94, True)
    mh = p.poly(hole)
    p.over(mh, p.rgrad(12.0, 14.8, 8.6, [(0.0, '#5c4a8c'), (0.28, '#3e3068'), (0.56, '#241c48'), (0.8, '#120e28'), (1.0, '#060414')], fx=12.0, fy=12.2))
    p.over(mh * p.soft_ellipse(12.0, 12.2, 3.2, 3.6, 1.4), '#c8b4ff', 0.34)
    # glowing rune glints deep in the mouth
    for (cx2, cy2, r2) in ((11.4, 13.2, 0.52), (13.2, 14.8, 0.4), (10.4, 16.4, 0.44), (12.6, 17.2, 0.3)):
        p.add(mh * p.soft(cx2, cy2, r2 * 3.6, 1.5), '#b9a0ff', 0.62)
        p.over(p.disc(cx2, cy2, r2) * mh, '#e8dcff', 0.92)
        p.over(p.disc(cx2 - r2 * 0.25, cy2 - r2 * 0.25, r2 * 0.5) * mh, '#ffffff', 0.88)
    # stalactite teeth at the lip
    for (sx2, sw, sh) in ((9.4, 1.0, 1.5), (11.2, 0.8, 1.1), (13.6, 0.9, 1.3)):
        tip = [(sx2 - sw * 0.5, 8.7), (sx2 + sw * 0.5, 8.9), (sx2, 8.9 + sh)]
        p.stroke(tip, 0.36, INK, 0.88, True)
        p.over(p.poly(tip), p.grad([(0, '#b9a88c'), (0.5, '#8a7a60'), (1, '#544a38')], (sx2, 8.7), (sx2, 8.9 + sh)))
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.2, 8.0, 0.72, '#d4c4ff', 0.76)
    sparkle(p, 18.8, 18.4, 0.6, '#fff6d0', 0.68)


def ic_disc_extraction(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#8fe4a0', [(0.0, '#2f7060'), (0.35, '#1f4e3c'), (0.7, '#143228'), (1.0, '#081c14')], 0.66)
    cx, cy = 12.0, 11.9
    p.add(well * p.soft(cx, cy, 8.6, 1.5), '#8fe4a0', 0.46)
    # emerald portal oval
    rx, ry = 4.9, 7.2
    outer = p.ellipse(cx, cy, rx + 0.55, ry + 0.55)
    inner = p.ellipse(cx, cy, rx - 0.6, ry - 0.6)
    p.over(np.clip(outer - inner, 0, 1), INK, 0.94)
    ringm = np.clip(p.ellipse(cx, cy, rx, ry) - p.ellipse(cx, cy, rx - 1.16, ry - 1.16), 0, 1)
    p.over(ringm, p.grad([(0.0, '#ffffff'), (0.2, '#d8ffc8'), (0.44, '#8ef078'), (0.62, '#4fd060'), (0.8, '#28a050'), (1.0, '#14602e')], (cx - 4.4, cy - 6.2), (cx + 4.4, cy + 6.2)))
    p.over(ringm * p.soft(cx - 2.0, cy - 3.0, 4.0, 1.4), '#ffffff', 0.64)
    p.over(ringm * p.soft(cx + 2.2, cy + 3.2, 4.0, 1.4), '#144c24', 0.5)
    voidm = p.ellipse(cx, cy, rx - 1.16, ry - 1.16)
    p.over(voidm, p.rgrad(cx, cy, 8.4, [(0.0, '#c8ffc0'), (0.2, '#5cd878'), (0.44, '#28964e'), (0.68, '#146c38'), (0.88, '#0a4426'), (1.0, '#04200e')], fx=cx - 0.6, fy=cy - 1.2))
    # swirl wisps
    for s in (-1, 1):
        pts = []
        for t in np.linspace(0.0, 2.2, 12):
            rr = 0.5 + (rx - 1.7) * t / 2.2
            pts.append((cx + s * rr * math.cos(t + 0.5), cy + rr * 0.86 * math.sin(t + 0.5)))
        p.over(stroke_mask(p, pts, 0.7) * voidm, '#c8ffd0', 0.55)
        p.over(stroke_mask(p, pts, 0.28) * voidm, '#ffffff', 0.75)
    # star core
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 2.5 if i % 2 == 0 else 0.56
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.stroke(star, 0.68, INK, 0.82, True)
    ms = p.poly(star)
    p.over(ms, p.grad([(0, '#ffffff'), (0.4, '#f0fff0'), (0.7, '#c0fcd0'), (1, '#60e090')], (cx - 1.6, cy - 1.6), (cx + 1.6, cy + 1.6)))
    p.over(p.disc(cx, cy, 0.86), '#ffffff', 0.95)
    p.add(p.soft(cx, cy, 4.0, 1.5), '#b8ffc0', 0.44)
    sparkle(p, 19.8, 4.4, 0.94, '#ffffff', 0.92)
    sparkle(p, 4.2, 17.6, 0.72, '#e8ffd0', 0.76)
    sparkle(p, 18.6, 18.4, 0.62, '#fff6d0', 0.68)


def ic_disc_spawn(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#9fdc8a', [(0.0, '#3a7a4a'), (0.35, '#285a36'), (0.7, '#183c24'), (1.0, '#0a2012')], 0.64)
    p.add(well * p.soft(12.0, 12.0, 8.6, 1.5), '#b8f0a0', 0.42)
    # flag pole
    wire_tube(p, [(7.4, 20.4), (7.4, 4.4)], 0.86, WOOD, 0.52, hl=0.6)
    p.ink_disc(7.4, 4.0, 1.12, 0.4, INK, 0.92)
    fin = p.disc(7.4, 4.0, 1.12)
    p.over(fin, p.rgrad(7.4, 4.0, 1.8, [(0, '#fff9c4'), (0.35, '#ffd564'), (0.72, '#c98a25'), (1, '#75480d')], fx=7.1, fy=3.7))
    p.over(p.disc(7.1, 3.7, 0.32), '#ffffff', 0.82)
    # pennant flag
    flag = [(7.9, 5.6), (12.0, 5.0), (15.8, 4.6), (18.2, 5.2), (19.6, 6.6), (18.2, 8.0), (19.4, 9.8), (17.6, 11.2), (15.0, 11.6), (12.0, 11.0), (7.9, 10.6)]
    p.stroke(flag, 0.98, INK, 0.94, True)
    mf = p.poly(flag)
    p.over(mf, p.grad([(0.0, '#f0ffc8'), (0.18, '#c0f080'), (0.4, '#84d850'), (0.6, '#54b83c'), (0.8, '#2f8a30'), (1.0, '#1a5a20')], (7.6, 4.6), (19.2, 11.8)))
    p.over(stroke_mask(p, catmull([(8.2, 6.2), (11.0, 5.7), (15.0, 5.4), (18.2, 5.9)], 6), 0.62) * mf, '#ffffff', 0.66)
    p.over(stroke_mask(p, catmull([(8.2, 10.2), (11.0, 10.7), (15.0, 11.0), (18.0, 10.4)], 6), 0.6) * mf, '#14481c', 0.5)
    for (fx2, fy2) in ((10.2, 6.9), (13.4, 7.2), (15.8, 7.0)):
        p.over(stroke_mask(p, catmull([(fx2, fy2 - 1.4), (fx2 + 0.5, fy2), (fx2, fy2 + 1.5)], 4), 0.4) * mf, '#1c5a20', 0.5)
    # star emblem on the flag
    stx, sty = 11.6, 8.2
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 1.7 if i % 2 == 0 else 0.4
        star.append((stx + rr * math.cos(a), sty + rr * math.sin(a)))
    p.over(p.poly(star) * mf, p.grad([(0, '#ffffff'), (0.5, '#fff6b0'), (1, '#ffc94a')], (stx - 1.4, sty - 1.4), (stx + 1.4, sty + 1.4)))
    p.over(p.disc(stx, sty, 0.4) * mf, '#ffffff', 0.92)
    # ground base glow
    p.over(p.ellipse(12.0, 20.4, 5.4, 1.2) * well, '#1c4a14', 0.6)
    sparkle(p, 19.8, 4.4, 0.94, '#ffffff', 0.92)
    sparkle(p, 4.4, 8.2, 0.72, '#e8ffc8', 0.76)
    sparkle(p, 18.4, 16.4, 0.62, '#fff6d0', 0.68)


def ic_disc_hot(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#ff8a5c', [(0.0, '#8a3020'), (0.35, '#622016'), (0.7, '#3e140c'), (1.0, '#200a06')], 0.68)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, cy, 8.8, 1.5), '#ff9c50', 0.52)
    flame = [(12.0, 3.4), (12.9, 5.4), (13.9, 7.2), (14.5, 9.2), (14.3, 11.8), (13.4, 14.2), (12.6, 16.6), (12.0, 18.2), (11.2, 17.0), (10.2, 14.6), (9.4, 11.8), (9.5, 9.0), (10.3, 7.0), (10.8, 8.8), (11.5, 8.0), (11.3, 5.8)]
    p.stroke(flame, 1.06, INK, 0.94, True)
    mf = p.poly(flame)
    p.over(mf, p.grad([(0.0, '#fff8c4'), (0.2, '#ffd874'), (0.44, '#ffa838'), (0.68, '#f46522'), (0.86, '#c0390f'), (1.0, '#8a2408')], (cx, 3.4), (cx, 18.2)))
    core = [(12.0, 8.0), (12.8, 9.6), (13.2, 11.8), (12.9, 14.0), (12.3, 15.8), (12.0, 16.8), (11.5, 15.6), (10.9, 13.8), (10.7, 11.8), (11.1, 9.6)]
    p.over(p.poly(core), p.grad([(0, '#ffffff'), (0.35, '#fffbe0'), (0.68, '#ffe27a'), (0.9, '#ffb73a'), (1, '#f08a20')], (cx, 8.0), (cx, 16.8)), 0.95)
    p.over(p.disc(11.7, 11.6, 1.2), '#ffffff', 0.42)
    p.add(mf * p.soft(cx, 11.6, 3.4, 1.5), '#ffe8a0', 0.42)
    for (ex, ey, r) in ((18.2, 5.4, 0.34), (19.6, 9.0, 0.3), (5.4, 6.6, 0.3), (4.4, 11.0, 0.26), (17.4, 13.6, 0.24), (6.6, 16.0, 0.22)):
        p.add(p.soft(ex, ey, r * 3.4, 1.5), '#ffd070', 0.6)
        p.over(p.disc(ex, ey, r), '#fff2b4', 0.96)
        p.over(p.disc(ex, ey, r * 0.5), '#ffffff', 0.9)
    sparkle(p, 19.8, 4.2, 0.94, '#ffffff', 0.92)
    sparkle(p, 4.4, 17.8, 0.7, '#ffe9b0', 0.76)


def ic_disc_map(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#ffd166', [(0.0, '#7a5c2c'), (0.35, '#58401c'), (0.7, '#38280f'), (1.0, '#1e1406')], 0.66)
    cx, cy = 12.0, 12.0
    p.add(well * p.soft(cx, cy, 8.8, 1.5), '#ffe088', 0.46)
    # compass ring
    ringm = p.ring(cx, cy, 6.2, 1.0) * well
    p.over(ringm, p.rgrad(cx, cy, 8.4, [(0.0, '#ffffff'), (0.28, '#fff8d0'), (0.56, '#ffe078'), (0.82, '#e8a838'), (1.0, '#9a6418')], fx=cx - 1.4, fy=cy - 1.6))
    p.over(ringm * p.soft(cx - 2.2, cy - 2.8, 4.4, 1.4), '#ffffff', 0.68)
    p.over(ringm * p.soft(cx + 2.4, cy + 3.0, 4.4, 1.4), '#5a3808', 0.5)
    # compass ticks
    for k in range(8):
        a = k * math.pi / 4
        if k % 2 == 0:
            inner_r, outer_r, w = 5.6, 6.8, 0.7
        else:
            inner_r, outer_r, w = 5.75, 6.55, 0.46
        p.over(stroke_mask(p, [(cx + inner_r * math.cos(a), cy + inner_r * math.sin(a)), (cx + outer_r * math.cos(a), cy + outer_r * math.sin(a))], w) * well, '#6a4408', 0.7)
        p.over(stroke_mask(p, [(cx + inner_r * math.cos(a), cy + inner_r * math.sin(a)), (cx + outer_r * math.cos(a), cy + outer_r * math.sin(a))], w * 0.42) * well, '#fff8d0', 0.9)
    # 8-point compass rose
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 5.0 if i % 2 == 0 else 1.55
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.stroke(star, 0.66, '#6a4408', 0.86, True)
    ms = p.poly(star)
    p.over(ms, p.grad([(0.0, '#ffffff'), (0.26, '#fff8d0'), (0.5, '#ffdc6a'), (0.74, '#e8a232'), (0.9, '#b2721a'), (1.0, '#70460c')], (cx - 3.6, cy - 3.8), (cx + 3.6, cy + 3.8)))
    p.over(stroke_mask(p, [(cx - 1.0, cy - 3.6), (cx - 0.6, cy - 1.2), (cx, cy - 0.2)], 0.6) * ms, '#ffffff', 0.84)
    p.over(stroke_mask(p, [(cx + 1.2, cy + 3.8), (cx + 0.8, cy + 1.6)], 0.44) * ms, '#70460c', 0.55)
    # centre gem
    p.ink_disc(cx, cy, 1.36, 0.38, INK, 0.92)
    gem(p, cx, cy, 1.36, CRIMSON, facets=5, ang=0.4, ink_w=0.3, glint=False)
    p.over(p.disc(cx - 0.38, cy - 0.4, 0.36), '#ffffff', 0.88)
    p.add(p.soft(cx, cy, 2.6, 1.5), '#ff6a5c', 0.3)
    sparkle(p, 19.8, 4.4, 0.96, '#ffffff', 0.92)
    sparkle(p, 4.2, 8.0, 0.76, '#fff2b4', 0.8)
    sparkle(p, 19.0, 18.6, 0.66, '#fff6d0', 0.72)


def ic_scroll(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.8, 1.4)
    p.glow(12.0, 12.0, 11.6, '#ffe0a0', 0.44, 1.8)
    ang = -0.05
    def T(u, v):
        return rotpt(12.0, 12.0, ang, u, v)
    # parchment sheet
    sheet = p.rrect(12.0, 12.1, 10.2, 12.6, 1.1, ang)
    p.over(np.clip(p.rrect(12.0, 12.1, 11.4, 13.8, 1.6, ang), 0, 1), INK, 0.94)
    p.over(sheet, p.grad([(0.0, '#fffdf0'), (0.2, '#f6e8c4'), (0.46, '#e2ca96'), (0.72, '#c0a470'), (0.9, '#96804c'), (1.0, '#6e5a30')], T(-5.2, -6.6), T(5.2, 6.6)))
    p.over(sheet * p.soft_ellipse(*T(-1.8, -3.0), 3.6, 2.6, 1.5), '#ffffff', 0.56)
    p.over(sheet * p.soft_ellipse(*T(2.2, 4.2), 3.4, 2.8, 1.4), '#6a5428', 0.36)
    # rolled top edge
    top = p.rrect(*T(0.0, -6.3), 12.2, 2.7, 1.3, ang)
    p.over(p.rrect(*T(0.0, -6.3), 13.4, 3.9, 1.9, ang), INK, 0.94)
    p.over(top, p.grad([(0.0, '#ffffff'), (0.22, '#f2e4bc'), (0.48, '#cdb27c'), (0.74, '#9a8250'), (1.0, '#66522a')], T(-5.6, -7.4), T(5.6, -5.2)))
    p.over(stroke_mask(p, [T(-5.2, -6.6), T(0.0, -6.9), T(5.2, -6.6)], 0.5) * top, '#ffffff', 0.72)
    # rolled bottom edge
    bot = p.rrect(*T(0.0, 6.3), 12.2, 2.7, 1.3, ang)
    p.over(p.rrect(*T(0.0, 6.3), 13.4, 3.9, 1.9, ang), INK, 0.94)
    p.over(bot, p.grad([(0.0, '#fffdf0'), (0.24, '#ecdcb0'), (0.5, '#c4a872'), (0.76, '#927a48'), (1.0, '#5c4824')], T(-5.6, 5.2), T(5.6, 7.4)))
    p.over(stroke_mask(p, [T(-5.2, 6.6), T(0.0, 6.9), T(5.2, 6.6)], 0.5) * bot, '#ffffff', 0.66)
    p.over(stroke_mask(p, [T(-5.2, 7.5), T(0.0, 7.8), T(5.2, 7.5)], 0.44) * bot, '#3f2c10', 0.6)
    # curl spirals on the rolled ends
    for (u, v, rr) in ((-4.9, -6.3, 0.84), (4.9, -6.3, 0.84), (-4.9, 6.3, 0.84), (4.9, 6.3, 0.84)):
        cx2, cy2 = T(u, v)
        p.ink_disc(cx2, cy2, rr, 0.36, INK, 0.9)
        c2 = p.disc(cx2, cy2, rr)
        p.over(c2, p.rgrad(cx2, cy2, rr * 1.8, [(0, '#fff8e0'), (0.4, '#e2c896'), (0.75, '#a88c58'), (1, '#6a5326')], fx=cx2 - 0.3, fy=cy2 - 0.35))
        p.over(c2 * p.ring(cx2, cy2, rr * 0.52, 0.42), '#5c4824', 0.7)
        p.over(p.disc(cx2 - 0.3, cy2 - 0.32, rr * 0.3) * c2, '#ffffff', 0.8)
    # handwriting lines
    for k, yy in enumerate((-3.4, -1.4, 0.6, 2.6, 4.4)):
        length = 3.6 if k != 4 else 2.2
        p.over(stroke_mask(p, [T(-length, yy), T(length * 0.8, yy + 0.2)], 0.56) * sheet, '#6b5230', 0.68)
        p.over(stroke_mask(p, [T(-length + 0.4, yy + 0.46), T(length * 0.7, yy + 0.64)], 0.28) * sheet, '#c4aa7c', 0.6)
    # glowing rune seal medallion at the bottom-right
    sx, sy = T(3.2, 4.8)
    p.add(sheet * p.soft(sx, sy, 4.4, 1.5), '#ffb84a', 0.4)
    # ribbon tails
    for (dx, dy, w2) in ((-1.3, 4.6, 1.05), (1.3, 4.6, 1.05)):
        rib = [T(3.2 + dx, 4.6), T(3.4 + dx * 1.2, 6.9), T(3.9 + dx * 1.3, 6.5), T(4.4 + dx * 1.5, 8.2), T(5.0 + dx * 1.1, 5.2)]
        rib = [T(3.2 + dx, 4.4), T(3.3 + dx * 1.4, 6.6), T(3.6 + dx * 1.6, 6.3), T(4.0 + dx * 1.9, 8.0), T(4.5 + dx * 1.3, 5.6)]
        p.stroke(rib, 0.74, INK, 0.9, True)
        mr = p.poly(rib)
        p.over(mr, p.grad([(0, '#ffb8a8'), (0.3, '#f05a48'), (0.66, '#b8342c'), (0.9, '#7a1c20'), (1, '#4c0e14')], T(3.2 + dx, 4.4), T(4.4 + dx * 1.6, 8.0)))
        p.over(stroke_mask(p, [T(3.4 + dx * 1.0, 5.0), T(3.8 + dx * 1.5, 7.2)], 0.3) * mr, '#ffd8c8', 0.6)
    p.ink_disc(sx, sy, 2.1, 0.56, INK, 0.94)
    seal = p.disc(sx, sy, 2.1)
    p.over(seal, p.rgrad(sx, sy, 3.3, [(0.0, '#fff6c8'), (0.24, '#ffe078'), (0.48, '#f0a836'), (0.72, '#b8741e'), (0.88, '#7a4a0e'), (1.0, '#422608')], fx=sx - 0.5, fy=sy - 0.6))
    p.over(seal * p.ring(sx, sy, 1.5, 0.4), '#5c3808', 0.6)
    p.over(seal * p.soft_ellipse(sx - 0.8, sy - 0.8, 1.3, 0.9, 1.4), '#ffffff', 0.6)
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 1.0 if i % 2 == 0 else 0.3
        star.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
    p.over(p.poly(star) * seal, p.grad([(0, '#ffffff'), (0.5, '#fff2b8'), (1, '#e8a830')], (sx - 1.0, sy - 1.0), (sx + 1.0, sy + 1.0)))
    p.over(p.disc(sx, sy, 0.3) * seal, '#ffffff', 0.9)
    sparkle(p, 19.6, 4.6, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.4, 9.6, 0.72, '#ffe9b0', 0.76)
    sparkle(p, 19.4, 19.0, 0.62, '#fff6d0', 0.68)


def ic_contract_boss(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#8fe4a0', [(0.0, '#3a6a4a'), (0.35, '#26503a'), (0.7, '#18382a'), (1.0, '#0a2018')], 0.66)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#a8f0b8', 0.44)
    # horns sweeping up-out
    for s in (-1, 1):
        h0 = (12.0 + s * 3.9, 10.2)
        h1 = (12.0 + s * 7.0, 5.4)
        p.over(p.capsule(h0[0], h0[1], h1[0], h1[1], 2.5, 1.35), INK, 0.94)
        mh2 = p.capsule(h0[0], h0[1], h1[0], h1[1], 1.75, 0.72)
        p.over(mh2, p.grad([(0.0, '#fff8d4'), (0.26, '#ffe078'), (0.5, '#dca230'), (0.74, '#a8701c'), (0.9, '#74480c'), (1.0, '#3c2406')], (h0[0] - 2.4, h0[1] - 2.4), (h1[0] + 2.4, h1[1] + 2.4)))
        p.over(stroke_mask(p, [(h0[0] - 0.6, h0[1] - 1.0), (h1[0] - 0.9, h1[1] + 0.8)], 0.5) * mh2, '#ffffff', 0.7)
        p.over(stroke_mask(p, [(h0[0] + 0.8, h0[1] + 0.6), (h1[0] + 0.4, h1[1] + 0.4)], 0.6) * mh2, '#4a2c06', 0.5)
        p.over(p.disc(h1[0], h1[1], 0.52), '#fff6c8', 0.55)
    # helm dome
    dome = [(7.2, 15.2), (7.2, 12.2), (8.0, 9.6), (10.0, 8.0), (12.0, 7.4), (14.0, 8.0), (16.0, 9.6), (16.8, 12.2), (16.8, 15.2), (15.4, 16.4), (8.6, 16.4)]
    p.stroke(dome, 0.96, INK, 0.94, True)
    md = p.poly(dome)
    p.over(md, p.grad([(0.0, '#ffffff'), (0.2, '#e6eef8'), (0.42, '#b9c8de'), (0.64, '#8898b8'), (0.84, '#56668c'), (1.0, '#2e3c5e')], (7.2, 7.4), (16.8, 16.6)))
    p.over(stroke_mask(p, [(8.4, 9.6), (10.0, 8.4), (12.0, 8.0), (14.0, 8.4)], 0.66) * md, '#ffffff', 0.72)
    # gold brow band
    brow = p.rrect(12.0, 10.2, 8.8, 1.7, 0.8)
    p.ink_rrect(12.0, 10.2, 8.8, 1.7, 0.8, ow=0.44)
    mbrow = p.rrect(12.0, 10.2, 8.8, 1.7, 0.8)
    p.over(mbrow, p.grad([(0.0, '#fffbe0'), (0.3, '#ffe078'), (0.6, '#dc9c30'), (0.85, '#9a6118'), (1.0, '#603c0c')], (7.6, 9.4), (16.4, 11.2)))
    p.over(stroke_mask(p, [(8.0, 9.7), (16.0, 9.7)], 0.36) * mbrow, '#ffffff', 0.68)
    # dark visor with glowing amber eyes
    visor = p.rrect(12.0, 13.6, 7.0, 2.9, 1.25)
    p.ink_rrect(12.0, 13.6, 7.0, 2.9, 1.25, ow=0.44)
    mv = p.rrect(12.0, 13.6, 7.0, 2.9, 1.25)
    p.over(mv, p.grad([(0.0, '#3a4a6a'), (0.4, '#1c2538'), (0.75, '#0c101c'), (1.0, '#05070c')], (8.4, 12.2), (15.6, 15.0)))
    p.over(stroke_mask(p, [(9.0, 12.5), (14.4, 12.5)], 0.32) * mv, '#8fa8cc', 0.5)
    for ex in (9.8, 14.2):
        p.add(mv * p.soft(ex, 13.6, 2.6, 1.5), '#ffb84a', 0.62)
        em = p.ellipse(ex, 13.6, 1.05, 0.72)
        p.over(em, p.rgrad(ex, 13.6, 1.7, [(0, '#ffffff'), (0.3, '#fff2b0'), (0.6, '#ffc95a'), (0.85, '#e08a22'), (1, '#8a5210')], fx=ex - 0.2, fy=13.4))
        p.over(p.disc(ex - 0.18, 13.48, 0.26), '#ffffff', 0.92)
    # nose ridge and cheek rivets
    p.over(stroke_mask(p, [(12.0, 10.9), (12.0, 15.0)], 0.6) * md, '#f4f9ff', 0.66)
    p.over(stroke_mask(p, [(12.4, 11.0), (12.4, 15.0)], 0.34) * md, '#31425c', 0.6)
    for (rx, ry) in ((8.0, 14.8), (16.0, 14.8)):
        p.ink_disc(rx, ry, 0.54, 0.26, INK, 0.86)
        p.over(p.disc(rx, ry, 0.54), p.rgrad(rx, ry, 0.9, [(0, '#ffffff'), (0.45, '#ffd970'), (1, '#8a5412')], fx=rx - 0.14, fy=ry - 0.16))
        p.over(p.disc(rx - 0.14, ry - 0.16, 0.18), '#ffffff', 0.85)
    # emerald gem on the brow
    gem(p, 12.0, 10.2, 0.86, GREEN, facets=5, ang=0.4, ink_w=0.24, glint=False)
    p.over(p.disc(11.8, 10.0, 0.24), '#ffffff', 0.88)
    # chin guard
    chin = p.rrect(12.0, 16.8, 7.4, 1.8, 0.8)
    p.ink_rrect(12.0, 16.8, 7.4, 1.8, 0.8, ow=0.44)
    mchin = p.rrect(12.0, 16.8, 7.4, 1.8, 0.8)
    p.over(mchin, p.grad([(0.0, '#ffffff'), (0.26, '#e0eaf7'), (0.52, '#a8bcd8'), (0.76, '#7286a9'), (1.0, '#4e6088')], (8.2, 16.0), (15.8, 17.6)))
    p.over(stroke_mask(p, [(8.6, 16.3), (15.4, 16.3)], 0.34) * mchin, '#ffffff', 0.62)
    p.add(well * p.soft(12.0, 12.4, 4.2, 1.5), '#8fe4a0', 0.28)
    sparkle(p, 19.6, 4.4, 0.94, '#ffffff', 0.9)
    sparkle(p, 4.2, 8.2, 0.72, '#d0ffd8', 0.76)
    sparkle(p, 19.0, 18.2, 0.62, '#fff6d0', 0.68)


def ic_contract_harvest(p):
    backdrop(p, 12, 12.2, 12.0)
    well = disc_small_well(p, '#ffb066', [(0.0, '#7a5a2c'), (0.35, '#58401e'), (0.7, '#382812'), (1.0, '#1e1408')], 0.66)
    p.add(well * p.soft(12.0, 12.0, 8.8, 1.5), '#ffc27a', 0.44)
    # ore rock base
    rock = [(3.8, 20.4), (4.6, 17.6), (7.2, 15.8), (9.4, 15.0), (12.0, 14.8), (14.6, 15.0), (17.0, 15.8), (19.4, 17.6), (20.2, 20.4), (18.4, 21.2), (5.6, 21.2)]
    p.stroke(rock, 0.96, INK, 0.94, True)
    mr = p.poly(rock)
    p.over(mr, p.grad([(0.0, '#f2ecd8'), (0.24, '#d0c6aa'), (0.5, '#aa9f85'), (0.76, '#827860'), (1.0, '#564c3a')], (6.0, 15.0), (17.6, 21.4)))
    p.over(stroke_mask(p, [(5.4, 17.4), (7.6, 16.0), (10.0, 15.4)], 0.56) * mr, '#ffffff', 0.56)
    p.over(stroke_mask(p, [(8.0, 20.6), (9.6, 18.2), (11.4, 17.2)], 0.44) * mr, '#3f3828', 0.6)
    p.over(stroke_mask(p, [(14.4, 16.4), (15.4, 17.8), (15.6, 20.4)], 0.42) * mr, '#3f3828', 0.55)
    # amber rune-ore crystals growing out of the rock
    crystals = [
        ([(10.6, 16.2), (9.4, 9.6), (11.4, 4.2), (13.0, 9.0), (13.0, 16.2)], [(0.0, '#fff8d0'), (0.24, '#ffe690'), (0.5, '#ffb840'), (0.74, '#e0801c'), (0.9, '#a8540c'), (1.0, '#6a3004')], (10.6, 5.0), (12.6, 16.0)),
        ([(14.6, 16.2), (15.0, 10.6), (16.8, 6.6), (18.2, 10.4), (17.6, 16.0)], [(0.0, '#ffffff'), (0.26, '#fff2b4'), (0.52, '#ffcc4a'), (0.76, '#dc8a20'), (0.9, '#a05610'), (1.0, '#643004')], (15.2, 6.8), (17.6, 15.8)),
        ([(6.4, 18.0), (6.0, 12.8), (7.2, 9.0), (8.8, 12.4), (9.0, 17.0)], [(0.0, '#ffffff'), (0.24, '#ffe8a0'), (0.5, '#ffb840'), (0.74, '#e0801c'), (0.88, '#a8540c'), (1.0, '#6a3004')], (6.6, 9.4), (8.4, 17.2)),
    ]
    for pts, stops, p0, p1 in crystals:
        p.stroke(pts, 0.82, INK, 0.94, True)
        mc = p.poly(pts)
        p.over(mc, p.grad(stops, p0, p1))
        p.over(stroke_mask(p, [(pts[2][0] - 0.25, pts[2][1] + 0.3), (pts[0][0] + 0.4, pts[0][1] - 0.4)], 0.6) * mc, '#ffffff', 0.72)
        p.over(stroke_mask(p, [(pts[2][0], pts[2][1] + 0.2), (pts[1][0] + 0.3, pts[1][1] - 0.2)], 0.34) * mc, '#fffbe0', 0.62)
        p.over(stroke_mask(p, [(pts[2][0] + 0.35, pts[2][1] + 0.4), (pts[3][0] + 0.2, pts[3][1] - 0.2)], 0.5) * mc, '#7a3806', 0.48)
    p.add(well * p.soft(12.0, 9.8, 4.6, 1.5), '#ffd070', 0.36)
    # little ore nuggets on the rock
    for (nx, ny, rr) in ((12.4, 18.0, 1.0), (15.4, 18.6, 0.8), (9.2, 19.0, 0.7)):
        p.ink_disc(nx, ny, rr, 0.32, INK, 0.9)
        m2 = p.disc(nx, ny, rr)
        p.over(m2, p.rgrad(nx, ny, rr * 1.7, [(0, '#fff8d0'), (0.3, '#ffe690'), (0.6, '#ffb840'), (0.84, '#e0801c'), (1, '#8a4a0c')], fx=nx - 0.25, fy=ny - 0.28))
        p.over(p.disc(nx - 0.28, ny - 0.3, rr * 0.3) * m2, '#ffffff', 0.85)
    sparkle(p, 19.8, 4.4, 0.96, '#ffffff', 0.92)
    sparkle(p, 4.4, 7.4, 0.74, '#ffe9b0', 0.78)
    sparkle(p, 18.8, 17.4, 0.64, '#fff6d0', 0.7)


def ic_contract_camp(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.6, 7.4, 1.4)
    p.glow(12.0, 12.4, 11.8, '#ffd166', 0.44, 1.8)
    # tent silhouette
    tent = [(3.2, 20.6), (12.0, 3.6), (20.8, 20.6)]
    p.stroke(tent, 1.0, INK, 0.94, True)
    mt = p.poly(tent)
    p.over(mt, p.grad([(0.0, '#fff0c8'), (0.2, '#f2cf8a'), (0.44, '#d2a058'), (0.68, '#a4742c'), (0.86, '#754a14'), (1.0, '#4c2c08')], (6.4, 4.2), (17.8, 20.6)))
    p.over(mt * p.soft_ellipse(9.8, 8.4, 3.0, 3.6, 1.5), '#ffffff', 0.5)
    p.over(mt * p.soft_ellipse(16.0, 18.4, 3.6, 3.2, 1.4), '#4c2c08', 0.36)
    # canvas seams / stripes
    for (a, b) in (((8.6, 20.6), (11.2, 5.4)), ((15.4, 20.6), (12.8, 5.4)), ((10.4, 20.6), (11.8, 8.0)), ((13.6, 20.6), (12.2, 8.0))):
        p.over(stroke_mask(p, [a, b], 0.42) * mt, '#6a440e', 0.5)
        p.over(stroke_mask(p, [(a[0] - 0.36, a[1]), (b[0] - 0.24, b[1] + 0.3)], 0.24) * mt, '#ffe8b8', 0.5)
    # ridge pole and gold pennant
    p.over(stroke_mask(p, [(12.0, 3.8), (12.0, 6.2)], 0.5) * mt, '#5a3808', 0.7)
    pen = [(12.1, 3.6), (15.4, 4.6), (13.4, 5.8), (12.1, 6.4)]
    p.stroke(pen, 0.56, INK, 0.92, True)
    mp = p.poly(pen)
    p.over(mp, p.grad([(0, '#fff8c8'), (0.3, '#ffdc74'), (0.62, '#e89c2c'), (0.86, '#a05a10'), (1, '#6a3606')], (12.1, 3.6), (15.2, 6.4)))
    # glowing tent doorway
    doorway = [(12.0, 10.4), (15.3, 20.6), (8.7, 20.6)]
    p.stroke(doorway, 0.82, INK, 0.94, True)
    md = p.poly(doorway)
    p.add(md * p.soft(12.0, 16.4, 4.6, 1.5), '#ffd070', 0.6)
    p.over(md, p.grad([(0.0, '#ffe8a8'), (0.3, '#ffc46a'), (0.6, '#e88a2c'), (0.85, '#a85a18'), (1.0, '#6a3410')], (12.0, 10.4), (12.0, 20.6)))
    p.over(md * p.soft_ellipse(12.0, 15.2, 2.6, 3.4, 1.5), '#fff8d0', 0.5)
    # warm lantern ember inside
    p.over(p.disc(12.0, 16.2, 1.25) * md, '#ffffff', 0.4)
    p.over(p.disc(12.0, 16.2, 0.62) * md, '#fffbe0', 0.95)
    # campfire beside the tent
    fx, fy = 18.4, 19.4
    p.add(p.soft(fx, fy - 1.6, 5.2, 1.5), '#ff9c3a', 0.6)
    p.over(p.ellipse(fx, fy + 1.0, 2.4, 0.9), INK, 0.88)
    fl = [(fx, 14.4), (fx + 0.8, 16.0), (fx + 1.4, 17.4), (fx + 1.3, 19.2), (fx + 0.6, 20.3), (fx, 20.8), (fx - 0.8, 20.2), (fx - 1.5, 18.8), (fx - 1.4, 17.2), (fx - 0.9, 16.2), (fx - 0.6, 17.4), (fx - 0.2, 16.4)]
    p.stroke(fl, 0.86, INK, 0.93, True)
    mfl = p.poly(fl)
    p.over(mfl, p.grad([(0.0, '#fff8c4'), (0.22, '#ffd874'), (0.46, '#ffa838'), (0.68, '#f46522'), (0.86, '#c0390f'), (1.0, '#8a2408')], (fx, 14.4), (fx, 20.8)))
    p.over(p.poly([(fx, 16.4), (fx + 0.5, 17.8), (fx + 0.4, 19.2), (fx, 20.0), (fx - 0.5, 19.2), (fx - 0.5, 17.8)]), p.grad([(0, '#ffffff'), (0.4, '#fffbe0'), (0.75, '#ffe27a'), (1, '#ffb73a')], (fx, 16.4), (fx, 20.0)), 0.95)
    # tent ropes and pegs
    for (a, b) in (((5.4, 20.2), (1.6, 21.2)), ((18.6, 20.2), (22.4, 21.2))):
        p.stroke([a, b], 1.0, INK, 0.8)
        p.stroke([a, b], 0.4, '#e8d0a0', 0.9)
    p.add(p.soft(fx, fy, 3.0, 1.5), '#ffe07a', 0.4)
    sparkle(p, 19.8, 4.4, 0.96, '#ffffff', 0.92)
    sparkle(p, 4.4, 9.6, 0.74, '#ffe9b0', 0.78)
    sparkle(p, 20.2, 11.6, 0.64, '#fff6d0', 0.7)


def ic_contract_unlock(p):
    backdrop(p, 12, 12.2, 12.0)
    ground_shadow(p, 12.0, 21.4, 6.4, 1.4)
    p.glow(12.0, 12.0, 12.0, '#ffd27a', 0.5, 1.8)
    # burst rays behind the opened lock
    for k in range(10):
        a = 0.3 + k * math.pi / 5
        rr = 8.2 + (k % 2) * 0.8
        sx, sy = 12.0 + rr * math.cos(a), 12.0 + rr * math.sin(a)
        p.stroke([(12.0 + 4.6 * math.cos(a), 12.0 + 4.6 * math.sin(a)), (sx, sy)], 0.95, '#ffd05a', 0.7)
        p.stroke([(12.0 + 4.6 * math.cos(a), 12.0 + 4.6 * math.sin(a)), (sx, sy)], 0.38, '#fff8d0', 0.9)
    # open shackle: hook rising from the left and curling up-right
    hook = catmull([(8.2, 12.0), (8.2, 8.4), (9.4, 5.6), (11.4, 4.2), (13.8, 4.2), (15.8, 5.8), (16.6, 8.0)], 8)
    wire_tube(p, hook, 1.08, SILVER, 0.56, hl=0.66)
    p.over(p.disc(16.6, 8.0, 0.78), p.rgrad(16.6, 8.0, 1.3, [(0, '#ffffff'), (0.4, '#dbe7f6'), (0.8, '#8fa6c8'), (1, '#4c6088')], fx=16.3, fy=7.6))
    p.over(p.disc(16.3, 7.6, 0.28), '#ffffff', 0.9)
    # light pulse at the gap
    p.add(p.soft(16.4, 9.8, 3.2, 1.5), '#fff2b4', 0.66)
    # lock body
    body = p.rrect(12.0, 15.8, 12.6, 10.4, 2.5)
    p.ink_rrect(12.0, 15.8, 12.6, 10.4, 2.5, ow=0.62)
    mb = p.rrect(12.0, 15.8, 12.6, 10.4, 2.5)
    p.over(mb, p.grad([(0.0, '#fff9c4'), (0.22, '#ffdc74'), (0.45, '#e9a436'), (0.68, '#b2761f'), (0.86, '#74460e'), (1.0, '#452808')], (5.6, 10.6), (18.4, 21.0)))
    p.over(mb * p.soft_ellipse(8.6, 11.6, 4.0, 2.2, 1.4), '#ffffff', 0.44)
    p.over(mb * p.soft_ellipse(16.4, 19.2, 3.6, 2.6, 1.4), '#3a2206', 0.44)
    rim = rrect_ring(p, 12.0, 15.8, 10.8, 8.6, 1.8, 0.62) * mb
    p.over(rim, p.grad([(0.0, '#fff9c4'), (0.3, '#ffd86a'), (0.6, '#d9962a'), (0.85, '#945a16'), (1.0, '#5c3808')], (7.0, 12.6), (17.0, 19.0)))
    p.over(rim * p.soft_ellipse(8.8, 12.4, 3.6, 1.4, 1.4), '#ffffff', 0.6)
    # keyhole with bright cyan-white glow (unlocked)
    p.add(mb * p.soft(12.0, 15.4, 4.4, 1.6), '#ffe8a0', 0.56)
    p.ink_disc(12.0, 15.2, 1.72, 0.44, INK, 0.94)
    kh = p.disc(12.0, 15.2, 1.72)
    p.over(kh, p.rgrad(12.0, 15.2, 2.6, [(0, '#e8fcff'), (0.3, '#8ce8ff'), (0.6, '#3c9ce8'), (0.82, '#2456b8'), (1.0, '#10265a')], fx=11.6, fy=14.7))
    p.over(stroke_mask(p, [(11.2, 14.6), (12.4, 14.1)], 0.34) * kh, '#ffffff', 0.7)
    p.over(p.rrect(12.0, 16.3, 0.98, 2.2, 0.46), '#1c3c8a', 0.9)
    p.over(p.rrect(12.0, 16.2, 0.44, 1.5, 0.22), '#e8fcff', 0.85)
    p.over(p.disc(12.0, 15.2, 0.62), '#ffffff', 0.82)
    p.add(p.soft(12.0, 15.2, 2.6, 1.5), '#bfefff', 0.52)
    # rivets
    for (rx, ry) in ((7.4, 12.4), (16.6, 12.4), (7.4, 19.2), (16.6, 19.2)):
        p.ink_disc(rx, ry, 0.56, 0.26, INK, 0.84)
        p.over(p.disc(rx, ry, 0.56), p.rgrad(rx, ry, 0.9, [(0, '#ffffff'), (0.45, '#ffd970'), (1, '#8a5412')], fx=rx - 0.16, fy=ry - 0.18))
        p.over(p.disc(rx - 0.16, ry - 0.17, 0.2), '#ffffff', 0.85)
    sparkle(p, 19.4, 4.4, 0.96, '#ffffff', 0.92)
    sparkle(p, 4.2, 9.0, 0.76, '#ffe9b0', 0.78)
    sparkle(p, 20.2, 12.2, 0.68, '#fff6d0', 0.72)
    sparkle(p, 4.4, 18.2, 0.62, '#e0f6ff', 0.68)


def ic_contract_dungeon(p):
    backdrop(p, 12, 12.2, 12.0)
    p.glow(12.0, 12.2, 12.4, '#a88cff', 0.5, 1.8)
    ground_shadow(p, 12.0, 21.6, 6.8, 1.4)
    # stone arch frame
    frame = p.rrect(12.0, 12.6, 12.0, 15.6, 5.0)
    p.ink_rrect(12.0, 12.6, 12.0, 15.6, 5.0, ow=0.6)
    mf = p.rrect(12.0, 12.6, 12.0, 15.6, 5.0)
    p.over(mf, p.grad([(0.0, '#efe8d2'), (0.24, '#cfc4a8'), (0.5, '#a99f84'), (0.76, '#80765e'), (1.0, '#544a38')], (6.2, 4.8), (17.8, 20.4)))
    p.over(stroke_mask(p, [(7.2, 8.6), (8.6, 5.6), (11.2, 4.4), (14.2, 4.6)], 0.72) * mf, '#ffffff', 0.62)
    p.over(stroke_mask(p, [(16.8, 8.6), (17.4, 12.0), (17.4, 18.6)], 0.6) * mf, '#3a3022', 0.56)
    # stone joints on the frame
    for (a, b) in (((3.2, 10.6), (6.8, 10.6)), ((17.2, 10.6), (20.8, 10.6)), ((3.2, 15.4), (6.8, 15.4)), ((17.2, 15.4), (20.8, 15.4))):
        p.over(stroke_mask(p, [a, b], 0.48) * mf, '#3a3022', 0.62)
        p.over(stroke_mask(p, [(a[0], a[1] - 0.4), (b[0], b[1] - 0.4)], 0.26) * mf, '#f4ecd8', 0.55)
    # moss on the frame
    for (mx, my, rx, ry) in ((5.4, 18.2, 1.8, 1.2), (18.6, 5.8, 1.6, 1.0)):
        moss = p.ellipse(mx, my, rx, ry) * mf
        p.over(moss, '#6f9f3a', 0.85)
        p.over(moss * p.soft_ellipse(mx - 0.5, my - 0.4, 1.2, 0.7, 1.4), '#a9d45a', 0.62)
    # recessed doorway opening
    p.over(p.rrect(12.0, 13.6, 8.8, 11.8, 4.0) * mf, '#1a1230', 0.94)
    opening = p.rrect(12.0, 13.6, 8.0, 11.0, 3.6)
    p.over(opening, p.rgrad(12.0, 14.6, 8.8, [(0.0, '#6c5aa8'), (0.26, '#463878'), (0.54, '#281e52'), (0.8, '#140e2c'), (1.0, '#060414')], fx=12.0, fy=11.0))
    p.add(opening * p.soft(12.0, 12.4, 5.2, 1.5), '#a88cff', 0.4)
    # glowing rune sigil inside the doorway
    cx, cy = 12.0, 12.2
    p.over(opening * p.ring(cx, cy, 3.4, 0.7), '#2c2060', 0.8)
    p.over(opening * p.ring(cx, cy, 3.4, 0.32), '#c8b4ff', 0.92)
    p.over(opening * p.ring(cx, cy, 3.4, 0.14), '#ffffff', 0.9)
    star = []
    for i in range(8):
        a = i * math.pi / 4 - math.pi / 2
        rr = 2.6 if i % 2 == 0 else 0.85
        star.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    p.stroke(star, 0.5, '#241a54', 0.85, True)
    ms = p.poly(star) * opening
    p.over(ms, p.grad([(0.0, '#ffffff'), (0.3, '#f0e8ff'), (0.6, '#c0a8ff'), (0.84, '#8c6cff'), (1.0, '#4a2cbc')], (cx - 2.4, cy - 2.4), (cx + 2.4, cy + 2.4)))
    p.over(p.disc(cx, cy, 0.72) * opening, '#ffffff', 0.94)
    p.add(opening * p.soft(cx, cy, 3.0, 1.5), '#d0b8ff', 0.5)
    # keystone gem at the top of the arch
    gem(p, 12.0, 5.6, 1.3, VIOLET, facets=5, ang=0.4, ink_w=0.4, glint=False)
    p.over(p.disc(11.72, 5.3, 0.36), '#ffffff', 0.88)
    # threshold steps at the bottom of the doorway
    for (yy, ww) in ((18.4, 6.4), (20.0, 8.2)):
        step = p.rrect(12.0, yy, ww, 1.15, 0.34)
        p.ink_rrect(12.0, yy, ww, 1.15, 0.34, ow=0.34)
        p.over(step, p.grad([(0.0, '#f4eedc'), (0.3, '#cfc4a8'), (0.6, '#a99f84'), (0.85, '#7c7258'), (1.0, '#514836')], (12.0 - ww / 2, yy - 0.5), (12.0 + ww / 2, yy + 0.6)))
        p.over(stroke_mask(p, [(12.0 - ww / 2 + 0.5, yy - 0.4), (12.0 + ww / 2 - 0.5, yy - 0.4)], 0.3) * step, '#ffffff', 0.6)
    # arch post rivets
    for (rx, ry) in ((8.4, 17.6), (15.6, 17.6)):
        p.ink_disc(rx, ry, 0.44, 0.22, INK, 0.86)
        p.over(p.disc(rx, ry, 0.44) * mf, p.rgrad(rx, ry, 0.76, [(0, '#ffffff'), (0.45, '#dbe7f6'), (1, '#7a8fb2')], fx=rx - 0.12, fy=ry - 0.14))
        p.over(p.disc(rx - 0.12, ry - 0.14, 0.16) * mf, '#ffffff', 0.85)
    sparkle(p, 19.8, 4.2, 0.96, '#ffffff', 0.92)
    sparkle(p, 4.2, 8.6, 0.74, '#d4c4ff', 0.78)
    sparkle(p, 19.4, 18.6, 0.64, '#fff6d0', 0.7)
    sparkle(p, 5.0, 19.8, 0.56, '#ffffff', 0.66)


# --- ICONS APPEND POINT ---

ORDER = [
    'scrap_metal', 'wiring', 'ore', 'circuit', 'coolant', 'rare_core', 'void_core', 'biogel',
    'logs', 'herb', 'fish', 'ether', 'alloy_plate', 'soul_gem',
    'rune_fire', 'rune_frost', 'rune_storm', 'rune_void',
    'bandage', 'medkit', 'stim', 'mana_potion', 'greater_mana',
    'wand', 'orb', 'staff', 'tome', 'staff_inferno', 'staff_void', 'wand_glacial',
    'sword', 'scimitar', 'axe', 'mace', 'shortbow', 'longbow', 'stormbow',
    'vest', 'rig', 'plates', 'exo', 'titan', 'helm', 'hood', 'robe', 'cape',
    'amulet', 'ring', 'legs', 'gloves', 'boots', 'arrow', 'coin',
    'weight', 'pack', 'search', 'close', 'trash', 'drop', 'plus', 'minus', 'heal',
    'check', 'arrowR', 'home', 'crate', 'locker', 'wreckIco', 'pile', 'lock',
    'barrel', 'woodcrate', 'key', 'flame', 'journal', 'shield', 'bolt', 'mana',
    'ability_blink', 'ability_frost_nova', 'ability_meteor', 'ability_chain_lightning',
    'skill_magic', 'skill_melee', 'skill_ranged', 'skill_scavenging', 'skill_salvaging',
    'skill_runecrafting', 'skill_endurance', 'skill_attack', 'skill_strength', 'skill_defence',
    'skill_hitpoints', 'skill_crafting', 'skill_smithing', 'skill_agility', 'prayer',
    'disc_biome', 'disc_landmark', 'disc_village', 'disc_lair', 'disc_cave', 'disc_extraction',
    'disc_spawn', 'disc_hot', 'disc_map', 'scroll',
    'contract_boss', 'contract_harvest', 'contract_camp', 'contract_unlock', 'contract_dungeon',
]

ICON_FUNCS = {}
for _name, _fn in list(globals().items()):
    if _name.startswith('ic_'):
        ICON_FUNCS[_name[3:]] = _fn


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = {
        'only': None,
        'out': os.path.join(OUT_DIR, 'icon_atlas.png'),
        'manifest': os.path.join(OUT_DIR, 'manifest.json'),
        'cell': CELL, 'cols': COLS, 'rows': ROWS, 'sheet': None, 'preview': None,
    }
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--only' and i + 1 < len(argv):
            opts['only'] = argv[i + 1].split(','); i += 2
        elif a == '--out' and i + 1 < len(argv):
            opts['out'] = argv[i + 1]; i += 2
        elif a == '--manifest' and i + 1 < len(argv):
            opts['manifest'] = argv[i + 1]; i += 2
        elif a == '--cell' and i + 1 < len(argv):
            opts['cell'] = int(argv[i + 1]); i += 2
        elif a == '--cols' and i + 1 < len(argv):
            opts['cols'] = int(argv[i + 1]); i += 2
        elif a == '--rows' and i + 1 < len(argv):
            opts['rows'] = int(argv[i + 1]); i += 2
        elif a == '--sheet' and i + 1 < len(argv):
            opts['sheet'] = argv[i + 1]; i += 2
        elif a == '--preview' and i + 1 < len(argv):
            opts['preview'] = argv[i + 1]; i += 2
        else:
            i += 1
    return opts


def build_sheet(atlas, cols, rows, cell, pad=10, bg='#2a1d12'):
    """Contact sheet on an OSRS-brown panel for visual review."""
    W = cols * (cell + pad) + pad
    H = rows * (cell + pad) + pad
    sheet = np.zeros((H, W, 4), np.float32)
    sheet[:, :, :3] = hexrgb(bg) * 255.0
    sheet[:, :, 3] = 255.0
    for r in range(rows):
        for c in range(cols):
            img = atlas[r * cell:(r + 1) * cell, c * cell:(c + 1) * cell]
            y0 = pad + r * (cell + pad)
            x0 = pad + c * (cell + pad)
            tile = sheet[y0:y0 + cell, x0:x0 + cell, :3]
            a = img[:, :, 3] / 255.0
            for ch in range(3):
                tile[:, :, ch] = img[:, :, ch] * a + tile[:, :, ch] * (1.0 - a)
    return sheet.astype(np.uint8)


def main():
    import time
    opts = parse_args()
    names = opts['only'] or ORDER
    unknown = [n for n in names if n not in ICON_FUNCS]
    if unknown:
        print('WARN unknown icon names: ' + ', '.join(unknown))
    names = [n for n in names if n in ICON_FUNCS]
    missing = [n for n in ORDER if n not in ICON_FUNCS]
    if missing and opts['only'] is None:
        print('NOTE icons not yet implemented: ' + ', '.join(missing))
    cols, cell = opts['cols'], opts['cell']
    rows = opts['rows']
    need_rows = max(1, (len(names) + cols - 1) // cols)
    if opts['only'] is not None or rows < need_rows:
        rows = need_rows
    atlas = np.zeros((rows * cell, cols * cell, 4), np.float32)
    cells = {}
    t0 = time.time()
    for i, name in enumerate(names):
        col = i % cols
        row = i // cols
        if row >= rows:
            print('WARN: atlas too small; increase --rows')
            break
        c = Canvas(cell * SUPER, 24.0)
        ICON_FUNCS[name](c)
        img = c.finish(cell, SUPER)
        atlas[row * cell:(row + 1) * cell, col * cell:(col + 1) * cell] = img
        cells[name] = [col, row]
        if opts['preview']:
            os.makedirs(opts['preview'], exist_ok=True)
            write_png_rgba(os.path.join(opts['preview'], name + '.png'), img)
    out = opts['out']
    os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
    write_png_rgba(out, atlas.astype(np.uint8))
    os.makedirs(os.path.dirname(opts['manifest']) or '.', exist_ok=True)
    manifest = {
        'atlas': os.path.basename(out),
        'generator': 'tools/blender/rs_icon_art.py',
        'cell': cell, 'cols': cols, 'rows': rows,
        'width': cols * cell, 'height': rows * cell,
        'count': len(cells), 'cells': cells,
    }
    with open(opts['manifest'], 'w') as f:
        json.dump(manifest, f, indent=2)
    print('wrote %s (%dx%d, %d icons, %.1fs)' % (out, cols * cell, rows * cell, len(cells), time.time() - t0))
    if opts['sheet']:
        sheet = build_sheet(atlas, cols, rows, cell)
        write_png_rgba(opts['sheet'], sheet)
        print('wrote sheet %s' % opts['sheet'])


if __name__ == '__main__':
    main()

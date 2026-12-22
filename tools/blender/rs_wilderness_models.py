#!/usr/bin/env python3
"""
Raidscape home-grown AAA OSRS Wilderness ruin & prop models.

Builds 5 smooth-shaded, detailed Wilderness models from scratch in headless
Blender 5.2.2 LTS and exports them as glTF-binary .glb models into
assets/models/props/ using the shared props atlas + normal map:
  1. wild_ruin_tower.glb    - crumbling blackened stone watchtower w/ broken battlements & rubble
  2. wild_bone_altar.glb    - dark OSRS Chaos Temple-style bone altar w/ skulls & crimson braziers
  3. wild_obelisk.glb       - obsidian Wilderness teleport obelisk on a cracked rune platform
  4. wild_dead_tree.glb     - gnarled twisted charred dead tree w/ jagged branches
  5. wild_border_pillar.glb - weathered skull-carved Wilderness warning boundary marker

Usage:
    blender --background --python tools/blender/rs_wilderness_models.py -- [--only a,b]
"""
import json
import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import rs_prop_models as pm

TAU = math.tau
ASSET_DIR = pm.ASSET_DIR

# Wilderness dark-fantasy palette (multiplies props_atlas cells)
COL_BASALT      = (0.28, 0.27, 0.30)
COL_BASALT_DARK = (0.18, 0.17, 0.20)
COL_BASALT_EDGE = (0.40, 0.38, 0.42)
COL_OBSIDIAN    = (0.14, 0.13, 0.19)
COL_OBSIDIAN_HI = (0.26, 0.23, 0.36)
COL_CHARRED     = (0.17, 0.15, 0.15)
COL_CHARRED_HI  = (0.29, 0.25, 0.23)
COL_IRON        = (0.24, 0.25, 0.28)
COL_IRON_RUST   = (0.38, 0.24, 0.19)
COL_BONE        = (0.86, 0.82, 0.72)
COL_BONE_AGED   = (0.72, 0.67, 0.56)
COL_SOCKET      = (0.08, 0.06, 0.07)
COL_CLOTH_DARK  = (0.48, 0.10, 0.12)
COL_CRIMSON     = (1.00, 0.22, 0.14)
COL_EMBER       = (1.00, 0.52, 0.16)
COL_FLAME_CORE  = (1.00, 0.78, 0.28)
COL_RUNE_CYAN   = (0.42, 0.86, 1.00)
COL_RUNE_VIOLET = (0.72, 0.42, 1.00)


def add_skull(mb, cx, cy, cz, scale=1.0, yaw=0.0, pitch=0.0, col=COL_BONE, seed=1):
    """Sculpted OSRS-style skull oriented facing +Z (rotated by yaw/pitch)."""
    c = pm.vary(col, seed, 0.06)
    c_dark = pm.mul_col(c, 0.82)
    R = pm.rot_matrix(pitch, yaw, 0.0)

    def pt(lx, ly, lz):
        v = R @ (pm.np.array([lx * scale, ly * scale, lz * scale], dtype=pm.np.float64))
        return (cx + float(v[0]), cy + float(v[1]), cz + float(v[2]))

    # Cranium
    p = pt(0, 2.5, -0.8)
    pm.ball(mb, p[0], p[1], p[2], 7.4 * scale, 7.6 * scale, 8.2 * scale,
            'stone_pale', c, {'sides': 10, 'rings': 6, 'col_bot': c_dark})
    # Brow ridge
    p = pt(0, 3.6, 5.8)
    pm.rbox(mb, p[0], p[1], p[2], 11.2 * scale, 3.2 * scale, 3.4 * scale,
            'stone_pale', c, {'round': 0.35, 'seg': 1, 'ry': yaw, 'rx': pitch})
    # Cheekbones
    for sx in (-1, 1):
        p = pt(sx * 4.8, -1.2, 5.4)
        pm.ball(mb, p[0], p[1], p[2], 2.8 * scale, 2.4 * scale, 2.6 * scale,
                'stone_pale', c_dark, {'sides': 7, 'rings': 4})
    # Recessed eye sockets
    for sx in (-1, 1):
        p = pt(sx * 3.1, 1.3, 6.7)
        pm.ball(mb, p[0], p[1], p[2], 2.3 * scale, 2.1 * scale, 1.5 * scale,
                'stone_dark', COL_SOCKET, {'sides': 7, 'rings': 4})
    # Nasal cavity
    p = pt(0, -1.4, 7.1)
    pm.ball(mb, p[0], p[1], p[2], 1.4 * scale, 1.9 * scale, 1.3 * scale,
            'stone_dark', COL_SOCKET, {'sides': 6, 'rings': 3})
    # Upper jaw + teeth ridge
    p = pt(0, -4.4, 4.4)
    pm.rbox(mb, p[0], p[1], p[2], 7.8 * scale, 3.4 * scale, 5.0 * scale,
            'stone_pale', c_dark, {'round': 0.25, 'seg': 1, 'ry': yaw, 'rx': pitch})
    for ti in (-2, -1, 0, 1, 2):
        p = pt(ti * 1.4, -6.2, 6.2)
        pm.rbox(mb, p[0], p[1], p[2], 1.05 * scale, 1.8 * scale, 1.1 * scale,
                'stone_pale', c, {'round': 0.2, 'seg': 1, 'ry': yaw, 'rx': pitch})


def add_bone(mb, p0, p1, r=2.0, col=COL_BONE_AGED, seed=1):
    """Weathered femur/long bone with knobbed ends."""
    c = pm.vary(col, seed, 0.06)
    pm.pole(mb, p0, p1, r, r * 0.92, 'stone_pale', c, {'sides': 7, 'rings': 3})
    pm.ball(mb, p0[0], p0[1], p0[2], r * 1.65, r * 1.35, r * 1.5, 'stone_pale', c, {'sides': 6, 'rings': 4})
    pm.ball(mb, p1[0], p1[1], p1[2], r * 1.6, r * 1.3, r * 1.45, 'stone_pale', c, {'sides': 6, 'rings': 4})


# =====================================================================
#  1. wild_ruin_tower.glb
#  Crumbling blackened stone watchtower with broken battlements & rubble
# =====================================================================
def build_wild_ruin_tower():
    mb = pm.MB()

    # Splayed battered octagonal stone plinth (y = 0..42)
    pm.lathe(mb, 0, 0, [
        (-4,  106, 0.65),
        (0,   104, 0.72),
        (16,  98,  0.84),
        (36,  88,  0.94),
        (44,  84,  1.00),
    ], 8, 'stone_dark', COL_BASALT, {})

    # Plinth cap ledge blocks around octagon
    for i in range(8):
        ang = TAU * i / 8.0 + math.pi / 8.0
        bx = math.cos(ang) * 86.0
        bz = math.sin(ang) * 86.0
        pm.rbox(mb, bx, 43, bz, 68, 12, 20, 'stone_dark',
                pm.vary(COL_BASALT_EDGE, 100 + i, 0.07),
                {'ry': -ang + math.pi * 0.5, 'round': 0.16, 'noise': 1.4, 'seed': 100 + i})

    # Main cylindrical/octagonal tower core (sheared diagonally at top)
    # Build 10 courses of blackened ashlar blocks around the perimeter;
    # doorway gap on +Z (front) for courses 0..3, collapsed gap on -X/+Z upper courses.
    courses = 10
    course_h = 26.0
    base_y = 46.0
    ring_blocks = 12
    for ci in range(courses):
        cy = base_y + ci * course_h + course_h * 0.5
        t = ci / float(courses)
        rad = 78.0 - t * 8.5
        offset = (ci % 2) * (TAU / (ring_blocks * 2.0))
        for bi in range(ring_blocks):
            ang = TAU * bi / ring_blocks + offset
            # Front doorway opening (+Z => ang near pi/2)
            da_door = abs(((ang - math.pi * 0.5 + math.pi) % TAU) - math.pi)
            if ci <= 3 and da_door < 0.36:
                continue
            # Arrow slit gaps on courses 5..6
            if ci in (5, 6) and (bi % 3 == 0) and ci == 5:
                pass
            # Diagonal sheared collapse on upper courses (angles near -X / +Z collapse earlier)
            collapse_h = 6.3 + 3.4 * math.cos(ang - 2.35) + 0.9 * (pm.hsh(ci * 31 + bi, 7) - 0.5)
            if ci > collapse_h:
                continue
            bx = math.cos(ang) * rad
            bz = math.sin(ang) * rad
            bw = (TAU * rad / ring_blocks) * 0.97
            bd = 22.0
            bh = course_h * (0.94 if ci < collapse_h - 0.6 else 0.78)
            col = pm.vary(COL_BASALT if (ci + bi) % 3 else COL_BASALT_DARK, 200 + ci * 20 + bi, 0.08)
            if ci >= collapse_h - 1.0:
                col = pm.mul_col(col, 0.85)
            pm.rbox(mb, bx, cy, bz, bw, bh, bd, 'stone_dark', col,
                    {'ry': -ang + math.pi * 0.5,
                     'rz': (pm.hsh(ci * 17 + bi, 3) - 0.5) * (0.06 if ci > 6 else 0.015),
                     'round': 0.14, 'seg': 1, 'noise': 1.5, 'seed': 200 + ci * 20 + bi})

    # Dark interior shadow cylinder so doorways/cracks look deep
    pm.lathe(mb, 0, 0, [
        (42, 60, 0.35),
        (170, 56, 0.30),
        (235, 52, 0.28),
    ], 10, 'stone_dark', COL_SOCKET, {})

    # 4 heavy corner buttresses around the lower half
    for bi in range(4):
        ang = math.pi * 0.25 + bi * math.pi * 0.5
        for tier in range(3):
            ty = 48 + tier * 50
            tr = 86 - tier * 5
            tw = 28 - tier * 3
            td = 34 - tier * 6
            pm.rbox(mb, math.cos(ang) * tr, ty, math.sin(ang) * tr, tw, 52, td,
                    'stone_dark', pm.vary(COL_BASALT_DARK, 300 + bi * 5 + tier, 0.06),
                    {'ry': -ang + math.pi * 0.5, 'round': 0.15, 'noise': 1.2, 'seed': 300 + bi * 5 + tier})

    # Gothic arched doorway surround on +Z
    for sx in (-1, 1):
        pm.rbox(mb, sx * 24, 96, 79, 14, 102, 22, 'stone_dark', COL_BASALT_EDGE,
                {'round': 0.16, 'noise': 1.0, 'seed': 400 + sx})
    pm.rbox(mb, 0, 152, 80, 64, 18, 24, 'stone_dark', COL_BASALT_EDGE,
            {'round': 0.18, 'noise': 1.2, 'seed': 405})
    # Broken rusted iron portcullis teeth hanging from lintel
    for ti in range(-2, 3):
        glen = 18 + 14 * pm.hsh(420 + ti, 2)
        pm.pole(mb, (ti * 8.5, 145, 76), (ti * 8.5, 145 - glen, 76), 2.1, 1.0,
                'iron', COL_IRON_RUST, {'sides': 6, 'rings': 2})

    # Upper corbel ring & surviving broken battlements on the tall side (ang ~ 1.8..3.4)
    corbel_y = 304.0
    for i in range(14):
        ang = TAU * i / 14.0
        # Only on the surviving tall arc (near ang = 2.35 rad)
        da = abs(((ang - 2.35 + math.pi) % TAU) - math.pi)
        if da > 1.75:
            continue
        cx, cz = math.cos(ang) * 74.0, math.sin(ang) * 74.0
        pm.rbox(mb, cx, corbel_y, cz, 24, 16, 26, 'stone_dark', COL_BASALT_EDGE,
                {'ry': -ang + math.pi * 0.5, 'round': 0.14, 'noise': 1.2, 'seed': 500 + i})
        # Jagged merlons on alternating corbels
        if i % 2 == 0:
            mh = 36.0 + 18.0 * pm.hsh(520 + i, 5)
            pm.rbox(mb, math.cos(ang) * 76.0, corbel_y + 10 + mh * 0.5, math.sin(ang) * 76.0,
                    22, mh, 18, 'stone_dark', pm.vary(COL_BASALT, 540 + i, 0.08),
                    {'ry': -ang + math.pi * 0.5, 'rz': (pm.hsh(550 + i, 1) - 0.5) * 0.12,
                     'round': 0.14, 'noise': 1.8, 'seed': 540 + i})

    # Charred broken timber floor joists sticking out of the ruined upper interior
    joist_specs = [
        ((-55, 222, -25), (38, 218, -28), 5.5),
        ((-58, 224, 14),  (12, 226, 22),  5.0),
        ((-18, 272, -55), (26, 268, 12),  5.2),
        ((-42, 162, 52),  (15, 166, 62),  4.5),
    ]
    for ji, (p0, p1, r) in enumerate(joist_specs):
        pm.log(mb, p0, p1, r, r * 0.72, pm.vary(COL_CHARRED, 600 + ji, 0.06), 'wood_dark', 600 + ji, sides=7, rings=4)

    # Sprawling rubble base: fallen ashlar blocks, boulders & charred debris
    for ri in range(18):
        ang = TAU * ri / 18.0 + pm.hsh(700 + ri, 1) * 0.25
        dist = 90.0 + pm.hsh(700 + ri, 2) * 32.0
        rx, rz = math.cos(ang) * dist, math.sin(ang) * dist
        if ri % 3 == 0:
            # Fallen cut ashlar block
            s = 14.0 + pm.hsh(700 + ri, 3) * 14.0
            pm.rbox(mb, rx, s * 0.42, rz, s * 1.35, s * 0.85, s,
                    'stone_dark', pm.vary(COL_BASALT, 700 + ri, 0.09),
                    {'rx': (pm.hsh(700 + ri, 4) - 0.5) * 0.5,
                     'ry': pm.hsh(700 + ri, 5) * TAU,
                     'rz': (pm.hsh(700 + ri, 6) - 0.5) * 0.4,
                     'round': 0.16, 'noise': 1.5, 'seed': 700 + ri})
        else:
            rr = 12.0 + pm.hsh(700 + ri, 7) * 14.0
            pm.rock_blob(mb, rx, rr * 0.42, rz, rr * 1.2, rr * 0.72, rr * 1.05,
                         pm.vary(COL_BASALT_DARK, 730 + ri, 0.08), 730 + ri, 'stone_dark')

    # Fallen splintered roof beam in front rubble
    pm.log(mb, (-88, 7, 74), (-32, 16, 108), 5.5, 3.8, COL_CHARRED, 'wood_dark', 790, sides=7, rings=4)
    return mb


# =====================================================================
#  2. wild_bone_altar.glb
#  Dark OSRS Chaos Temple-style stone altar w/ skulls & crimson braziers
# =====================================================================
def build_wild_bone_altar():
    mb = pm.MB()

    # Stepped cracked basalt dais (tier 1 & tier 2)
    pm.rbox(mb, 0, 8, 0, 326, 18, 212, 'stone_dark', COL_BASALT_DARK,
            {'round': 0.10, 'seg': 2, 'noise': 2.2, 'seed': 10})
    pm.rbox(mb, 0, 23, -4, 268, 16, 168, 'stone_dark', COL_BASALT,
            {'round': 0.10, 'seg': 2, 'noise': 1.8, 'seed': 20})

    # Front approach steps
    pm.rbox(mb, 0, 7, 106, 112, 14, 26, 'stone_dark', COL_BASALT_EDGE,
            {'round': 0.14, 'noise': 1.2, 'seed': 25})
    pm.rbox(mb, 0, 19, 88, 96, 12, 22, 'stone_dark', COL_BASALT,
            {'round': 0.14, 'noise': 1.0, 'seed': 26})

    # Central Chaos Altar table (y = 31..104)
    # Four heavy carved pillar legs
    for sx in (-1, 1):
        for sz in (-1, 1):
            pm.rbox(mb, sx * 54, 62, sz * 28 + 8, 24, 62, 24, 'stone_dark', COL_BASALT_DARK,
                    {'round': 0.14, 'noise': 1.1, 'seed': 40 + sx * 3 + sz})
            # Corner skull capitals under the slab
            add_skull(mb, sx * 54, 86, sz * 28 + 8 + (12 if sz > 0 else -12),
                      scale=1.05, yaw=(0.0 if sz > 0 else math.pi) + sx * 0.35, seed=50 + sx * 3 + sz)
    # Central recessed altar core
    pm.rbox(mb, 0, 62, 8, 92, 54, 52, 'stone_dark', COL_OBSIDIAN,
            {'round': 0.10, 'noise': 1.0, 'seed': 60})
    # Heavy beveled obsidian-stone altar slab
    pm.rbox(mb, 0, 98, 8, 154, 18, 90, 'stone_dark', COL_BASALT_EDGE,
            {'round': 0.16, 'seg': 2, 'noise': 1.5, 'seed': 65})
    # Crimson-black tattered altar cloth runner draped over front & back
    pm.rbox(mb, 0, 108, 8, 48, 3, 94, 'cloth', COL_CLOTH_DARK, {'round': 0.18, 'seg': 1})
    pm.rbox(mb, 0, 74, 54, 46, 62, 4, 'cloth', COL_CLOTH_DARK, {'round': 0.16, 'noise': 0.8, 'seed': 68})
    # Glowing crimson chaos sigil embossed on the front altar cloth
    pm.ring(mb, 0, 76, 56.5, 13.5, 2.2, (0, 0, 1), 'crystal', COL_CRIMSON, {'sides': 8, 'segs': 14})
    for a in range(4):
        ang = a * math.pi * 0.25
        pm.pole(mb, (math.cos(ang) * -17, 76 + math.sin(ang) * -17, 56.5),
                (math.cos(ang) * 17, 76 + math.sin(ang) * 17, 56.5),
                1.5, 1.5, 'crystal', COL_EMBER, {'sides': 5, 'rings': 1})

    # Bone & skull offerings piled atop the altar slab (y = 108..126)
    add_skull(mb, 0, 118, 12, scale=1.35, yaw=0.08, pitch=-0.12, col=COL_BONE, seed=80)
    add_skull(mb, -28, 114, 4, scale=0.95, yaw=-0.55, pitch=0.1, col=COL_BONE_AGED, seed=81)
    add_skull(mb, 30, 114, 16, scale=1.0, yaw=0.62, pitch=0.08, col=COL_BONE, seed=82)
    add_bone(mb, (-52, 110, 26), (-18, 111, -12), r=2.4, seed=83)
    add_bone(mb, (18, 110, -14), (54, 111, 22), r=2.3, seed=84)
    add_bone(mb, (-44, 111, -18), (38, 110, -8), r=2.1, seed=85)

    # Towering broken Gothic Chaos reredos arch behind the altar (z = -56, y = 30..242)
    for sx in (-1, 1):
        # Main vertical pillar
        pm.rbox(mb, sx * 76, 124, -56, 34, 188, 34, 'stone_dark', COL_BASALT,
                {'round': 0.14, 'seg': 2, 'noise': 1.8, 'seed': 110 + sx})
        # Pillar base & cap collars
        pm.rbox(mb, sx * 76, 40, -56, 44, 20, 44, 'stone_dark', COL_BASALT_EDGE, {'round': 0.14})
        pm.rbox(mb, sx * 76, 212, -56, 42, 16, 42, 'stone_dark', COL_BASALT_EDGE, {'round': 0.14})
        # Horned obsidian spires atop each pillar
        pm.crystal(mb, sx * 76, 218, -56, 14, 44, COL_OBSIDIAN_HI, 120 + sx,
                   tilt=(sx * 0.22, 0.06), sides=6, cell='stone_dark')
        # Flanking skull niches on the pillars
        add_skull(mb, sx * 76, 146, -38, scale=1.25, yaw=-sx * 0.15, seed=130 + sx)
    # Broken upper arch lintel & centerpiece giant carved skull keystone
    pm.rbox(mb, -34, 206, -56, 62, 26, 28, 'stone_dark', COL_BASALT_DARK,
            {'rz': 0.18, 'round': 0.14, 'noise': 1.6, 'seed': 140})
    pm.rbox(mb, 34, 206, -56, 62, 26, 28, 'stone_dark', COL_BASALT_DARK,
            {'rz': -0.18, 'round': 0.14, 'noise': 1.6, 'seed': 141})
    pm.rbox(mb, 0, 218, -56, 42, 34, 34, 'stone_dark', COL_BASALT_EDGE,
            {'round': 0.16, 'noise': 1.2, 'seed': 142})
    add_skull(mb, 0, 218, -36, scale=2.15, yaw=0.0, pitch=0.05, col=COL_BONE, seed=145)

    # Twin flanking iron-caged GLOWING CRIMSON BRAZIERS (x = ±118, z = 44)
    for bi, sx in enumerate((-1, 1)):
        bx, bz = sx * 118.0, 44.0
        # Stepped stone pedestal
        pm.rbox(mb, bx, 28, bz, 48, 22, 48, 'stone_dark', COL_BASALT_DARK, {'round': 0.14})
        pm.rbox(mb, bx, 46, bz, 36, 16, 36, 'stone_dark', COL_BASALT_EDGE, {'round': 0.14})
        # Wrought-iron tripod legs & basket bowl
        for li in range(4):
            ang = TAU * li / 4.0 + math.pi * 0.25
            pm.pole(mb, (bx + math.cos(ang) * 16, 52, bz + math.sin(ang) * 16),
                    (bx + math.cos(ang) * 24, 118, bz + math.sin(ang) * 24),
                    3.2, 2.6, 'iron', COL_IRON, {'sides': 6, 'rings': 3})
        # Lathed iron fire bowl
        pm.lathe(mb, bx, bz, [
            (92, 14, 0.72),
            (102, 24, 0.88),
            (116, 28, 1.00),
            (122, 29, 0.92),
            (118, 24, 0.60),
        ], 10, 'iron', COL_IRON, {})
        pm.ring(mb, bx, 118, bz, 28.5, 3.0, (0, 1, 0), 'iron', COL_IRON_RUST, {'sides': 7, 'segs': 14})
        pm.studs_ring(mb, bx, 118, bz, 30.5, 8, 2.4, 'iron', COL_IRON_RUST, 180 + bi)
        # Glowing crimson coal mound
        pm.ball(mb, bx, 119, bz, 23, 12, 23, 'crystal', COL_CRIMSON,
                {'sides': 10, 'rings': 5, 'col_top': COL_EMBER, 'col_bot': COL_CRIMSON})
        # Sculpted crimson-orange flame tongues rising from the brazier
        pm.crystal(mb, bx, 124, bz, 12, 46, COL_CRIMSON, 190 + bi, tilt=(0.04, -0.05), sides=6, cell='crystal')
        pm.crystal(mb, bx, 126, bz, 7.5, 36, COL_FLAME_CORE, 195 + bi, tilt=(-0.06, 0.04), sides=5, cell='crystal')
        for fi in range(4):
            fang = TAU * fi / 4.0 + bi * 0.4
            pm.crystal(mb, bx + math.cos(fang) * 10, 122, bz + math.sin(fang) * 10,
                       6.0, 26 + 8 * pm.hsh(200 + fi, bi), COL_EMBER, 200 + bi * 10 + fi,
                       tilt=(math.cos(fang) * 0.18, math.sin(fang) * 0.18), sides=5, cell='crystal')

    # Scattered skulls, bones & dark rubble around the dais
    scatter_skulls = [
        (-95, 22, 82, 0.95, 0.6), (86, 22, 92, 0.9, -0.8),
        (-136, 10, -28, 1.0, 1.4), (140, 10, -14, 0.92, -1.2),
    ]
    for si, (sx, sy, sz, sc, yaw) in enumerate(scatter_skulls):
        add_skull(mb, sx, sy, sz, scale=sc, yaw=yaw, pitch=0.18, col=COL_BONE_AGED, seed=250 + si)
    for ri in range(8):
        ang = TAU * ri / 8.0 + 0.3
        pm.rock_blob(mb, math.cos(ang) * 158, 7, math.sin(ang) * 108,
                     16, 9, 14, COL_BASALT_DARK, 280 + ri, 'stone_dark')

    return mb


# =====================================================================
#  3. wild_obelisk.glb
#  Obsidian Wilderness teleport obelisk on a cracked rune platform
# =====================================================================
def build_wild_obelisk():
    mb = pm.MB()

    # Cracked octagonal stepped rune platform (8 radial wedge slabs with gaps)
    for i in range(8):
        ang = TAU * i / 8.0
        tilt = (pm.hsh(300 + i, 1) - 0.5) * 0.06
        dist = 56.0 + (pm.hsh(300 + i, 2) - 0.5) * 4.0
        pm.rbox(mb, math.cos(ang) * dist, 10, math.sin(ang) * dist,
                52, 20, 44, 'stone_dark', pm.vary(COL_BASALT, 300 + i, 0.08),
                {'ry': -ang, 'rx': tilt, 'round': 0.14, 'noise': 1.8, 'seed': 300 + i})

    # Upper inner octagonal dais + glowing teleport rune ring
    pm.lathe(mb, 0, 0, [
        (0, 88, 0.65),
        (16, 84, 0.80),
        (28, 68, 0.92),
        (34, 62, 1.00),
    ], 8, 'stone_dark', COL_BASALT_DARK, {})
    pm.ring(mb, 0, 34.5, 0, 52.0, 3.2, (0, 1, 0), 'crystal', COL_RUNE_VIOLET, {'sides': 6, 'segs': 24})
    pm.ring(mb, 0, 35.0, 0, 39.0, 2.0, (0, 1, 0), 'crystal', COL_RUNE_CYAN, {'sides': 6, 'segs': 20})

    # 4 corner angled rune anchor pylons on the platform
    for ci in range(4):
        ang = math.pi * 0.25 + ci * math.pi * 0.5
        px, pz = math.cos(ang) * 76.0, math.sin(ang) * 76.0
        pm.rbox(mb, px, 38, pz, 20, 54, 20, 'stone_dark', COL_OBSIDIAN_HI,
                {'ry': -ang, 'rz': 0.12, 'round': 0.15, 'noise': 1.0, 'seed': 340 + ci})
        # Glowing crystal tip on each corner pylon
        pm.crystal(mb, px * 0.96, 62, pz * 0.96, 7.5, 22, COL_RUNE_CYAN, 350 + ci,
                   tilt=(-math.cos(ang) * 0.14, -math.sin(ang) * 0.14), sides=5, cell='crystal')

    # Heavy obsidian plinth under the monolith (y = 32..68)
    pm.rbox(mb, 0, 50, 0, 68, 36, 68, 'stone_dark', COL_OBSIDIAN,
            {'round': 0.14, 'seg': 2, 'noise': 1.2, 'seed': 360})
    pm.rbox(mb, 0, 72, 0, 56, 14, 56, 'stone_dark', COL_OBSIDIAN_HI,
            {'round': 0.16, 'seg': 1})

    # Towering 4-sided faceted obsidian monolith shaft (y = 76..350) + pyramidion tip (350..418)
    pm.lathe(mb, 0, 0, [
        (74,  38.0, 0.85),
        (130, 34.5, 0.92),
        (200, 30.0, 0.98),
        (275, 25.0, 1.05),
        (344, 20.5, 1.12),
        (354, 21.5, 1.18),
        (418, 0.6,  1.30),
    ], 4, 'stone_dark', COL_OBSIDIAN, {})

    # Vertical obsidian corner buttress fins along the 4 edges of the monolith
    for fi in range(4):
        ang = TAU * fi / 4.0
        pm.pole(mb, (math.cos(ang) * 38, 76, math.sin(ang) * 38),
                (math.cos(ang) * 20, 348, math.sin(ang) * 20),
                6.2, 3.2, 'stone_dark', COL_OBSIDIAN_HI, {'sides': 4, 'rings': 6})

    # Glowing arcane rune bands wrapping the monolith at 3 heights
    for bi, (ry_h, rad, rcol) in enumerate([(136, 31.5, COL_RUNE_VIOLET), (218, 26.8, COL_RUNE_CYAN), (298, 22.0, COL_RUNE_VIOLET)]):
        pm.rbox(mb, 0, ry_h, 0, rad * 1.54, 8.5, rad * 1.54, 'crystal', rcol,
                {'ry': math.pi * 0.25, 'round': 0.12, 'seg': 1})

    # Vertical chiseled glowing rune glyphs on all 4 faces
    for fi in range(4):
        ang = TAU * fi / 4.0 + math.pi * 0.25
        nx, nz = math.cos(ang), math.sin(ang)
        for gi, gy in enumerate((106, 176, 256, 326)):
            rad = 27.5 - gi * 3.4
            col = COL_RUNE_CYAN if (gi + fi) % 2 == 0 else COL_RUNE_VIOLET
            pm.rbox(mb, nx * rad, gy, nz * rad, 5.5, 22.0, 5.5, 'crystal', col,
                    {'ry': -ang, 'round': 0.2, 'seg': 1})

    # 6 floating fractured obsidian shards orbiting mid-shaft (y = 148..308)
    for si in range(6):
        ang = TAU * si / 6.0 + 0.35
        dist = 52.0 + (si % 2) * 14.0
        sy = 148.0 + si * 30.0
        sx, sz = math.cos(ang) * dist, math.sin(ang) * dist
        pm.crystal(mb, sx, sy, sz, 7.5 + (si % 3) * 1.8, 34 + (si % 2) * 14,
                   COL_OBSIDIAN_HI, 400 + si,
                   tilt=(math.cos(ang) * 0.22, math.sin(ang) * 0.22), sides=5, cell='stone_dark')
        # Small glowing arcane core gem under each floating shard
        pm.ball(mb, sx, sy - 4, sz, 4.2, 5.5, 4.2, 'crystal',
                COL_RUNE_CYAN if si % 2 == 0 else COL_RUNE_VIOLET, {'sides': 6, 'rings': 4})

    return mb


# =====================================================================
#  4. wild_dead_tree.glb
#  Gnarled twisted charred dead tree with jagged branches
# =====================================================================
def build_wild_dead_tree():
    mb = pm.MB()

    def sweep_branch(pts, radii, col0=COL_CHARRED, col1=COL_CHARRED_HI, sides=8):
        for i in range(len(pts) - 1):
            t0 = i / max(1, len(pts) - 1)
            t1 = (i + 1) / max(1, len(pts) - 1)
            c0 = (col0[0] + (col1[0] - col0[0]) * t0,
                  col0[1] + (col1[1] - col0[1]) * t0,
                  col0[2] + (col1[2] - col0[2]) * t0)
            c1 = (col0[0] + (col1[0] - col0[0]) * t1,
                  col0[1] + (col1[1] - col0[1]) * t1,
                  col0[2] + (col1[2] - col0[2]) * t1)
            pm.pole(mb, pts[i], pts[i + 1], radii[i], radii[i + 1], 'wood_dark', c0,
                    {'sides': sides, 'rings': 2, 'col_a': c0, 'col_b': c1, 'twist': 0.35})

    # 6 gnarled buttress roots gripping below y=0 down to -14
    for ri in range(6):
        ang = TAU * ri / 6.0 + pm.hsh(500 + ri, 1) * 0.35
        ca, sa = math.cos(ang), math.sin(ang)
        r_len = 52.0 + pm.hsh(500 + ri, 2) * 26.0
        sweep_branch([
            (ca * 14, 48, sa * 14),
            (ca * (r_len * 0.52), 18, sa * (r_len * 0.52)),
            (ca * (r_len * 0.85), 2,  sa * (r_len * 0.85)),
            (ca * r_len, -14, sa * r_len),
        ], [14.0, 10.5, 6.2, 2.8], COL_CHARRED, COL_CHARRED_HI, sides=7)

    # Heavily twisted, lightning-scarred charred main trunk (y = -8..230)
    trunk_pts = [
        (0, -8, 0),
        (6, 38, -4),
        (-10, 92, 8),
        (12, 148, -6),
        (-6, 198, 10),
        (4, 236, 2),
    ]
    trunk_rad = [28.0, 23.0, 19.5, 16.5, 13.5, 9.0]
    sweep_branch(trunk_pts, trunk_rad, COL_CHARRED, COL_CHARRED_HI, sides=9)

    # Secondary twisted bark rib wrapping the trunk + faint smoldering lightning scar
    rib_pts = [
        (18, 10, 10),
        (-14, 68, 18),
        (-18, 126, -10),
        (14, 178, -14),
        (8, 224, 8),
    ]
    sweep_branch(rib_pts, [9.0, 7.5, 6.5, 5.0, 3.0], COL_CHARRED_HI, COL_CHARRED, sides=6)
    # Subtle scorched ember cleft along the lightning split
    pm.pole(mb, (-12, 62, 14), (6, 138, -4), 3.4, 1.8, 'crystal', COL_EMBER, {'sides': 5, 'rings': 3})

    # 6 jagged primary limbs forking into crooked claw-like secondary & tertiary dead twigs
    limb_specs = [
        # (start_pt, ang, pitch_up, len1, r0)
        ((-8, 128, 6),   0.35, 0.45, 76, 10.5),
        ((10, 152, -5),  1.45, 0.55, 82, 10.0),
        ((6,  174, 4),   2.55, 0.48, 78, 9.5),
        ((-5, 192, 9),   3.70, 0.58, 84, 9.2),
        ((4,  214, 2),   4.80, 0.65, 74, 8.2),
        ((3,  232, 2),   5.65, 0.85, 88, 7.8),
    ]
    for li, (p0, ang, up, ln, r0) in enumerate(limb_specs):
        ca, sa = math.cos(ang), math.sin(ang)
        # Jagged knee bend
        ang2 = ang + (0.48 if li % 2 == 0 else -0.52)
        p1 = (p0[0] + ca * ln * 0.52, p0[1] + up * ln * 0.55, p0[2] + sa * ln * 0.52)
        p2 = (p1[0] + math.cos(ang2) * ln * 0.54, p1[1] + (up + 0.18) * ln * 0.48, p1[2] + math.sin(ang2) * ln * 0.54)
        p3 = (p2[0] + math.cos(ang2 - 0.35) * ln * 0.36, p2[1] + (up + 0.25) * ln * 0.34, p2[2] + math.sin(ang2 - 0.35) * ln * 0.36)
        sweep_branch([p0, p1, p2, p3], [r0, r0 * 0.68, r0 * 0.38, 1.3], COL_CHARRED, COL_CHARRED_HI, sides=6)

        # Forking crooked sub-branches off p1 and p2
        for fi, (fp, fang, flen, fr) in enumerate([
            (p1, ang - 0.72, ln * 0.58, r0 * 0.55),
            (p2, ang2 + 0.68, ln * 0.46, r0 * 0.36),
        ]):
            q1 = (fp[0] + math.cos(fang) * flen * 0.55, fp[1] + flen * 0.48, fp[2] + math.sin(fang) * flen * 0.55)
            q2 = (q1[0] + math.cos(fang + 0.4) * flen * 0.48, q1[1] + flen * 0.38, q1[2] + math.sin(fang + 0.4) * flen * 0.48)
            sweep_branch([fp, q1, q2], [fr, fr * 0.55, 1.0], COL_CHARRED_HI, COL_CHARRED, sides=5)

    # A couple of charred stones wedged between roots
    for si in range(4):
        ang = TAU * si / 4.0 + 0.6
        pm.rock_blob(mb, math.cos(ang) * 34, 6, math.sin(ang) * 34,
                     13, 8, 11, COL_BASALT_DARK, 580 + si, 'stone_dark')

    return mb


# =====================================================================
#  5. wild_border_pillar.glb
#  Weathered skull-carved Wilderness warning boundary marker
# =====================================================================
def build_wild_border_pillar():
    mb = pm.MB()

    # Cracked dark-granite rubble plinth (y = 0..34)
    pm.rbox(mb, 0, 10, 0, 86, 22, 86, 'stone_dark', COL_BASALT_DARK,
            {'round': 0.14, 'seg': 2, 'noise': 1.8, 'seed': 610})
    pm.rbox(mb, 0, 28, 0, 68, 16, 68, 'stone_dark', COL_BASALT,
            {'round': 0.14, 'seg': 1, 'noise': 1.4, 'seed': 612})

    # Tapered chamfered warning boundary stele (y = 34..212)
    pm.lathe(mb, 0, 0, [
        (34,  34.0, 0.78),
        (78,  30.0, 0.88),
        (134, 26.5, 0.96),
        (188, 24.0, 1.02),
        (206, 26.5, 1.06),
        (216, 18.0, 0.92),
    ], 4, 'stone_dark', COL_BASALT, {})

    # 4 corner iron reinforcement brackets & heavy rusted iron collar band
    pm.rbox(mb, 0, 108, 0, 46, 12, 46, 'iron', COL_IRON, {'round': 0.15, 'seg': 1})
    pm.studs_ring(mb, 0, 108, 0, 25.5, 8, 2.3, 'iron', COL_IRON_RUST, 620)
    # Hanging rusted warning chain loops on left & right sides
    for sx in (-1, 1):
        for ci in range(3):
            pm.ring(mb, sx * (27 + ci * 2.5), 98 - ci * 12, 0, 6.2, 1.8,
                    (0, 0, 1) if ci % 2 == 0 else (1, 0, 0), 'iron', COL_IRON_RUST, {'sides': 6, 'segs': 10})

    # Prominent carved relief SKULL & crossed bones on the front face (+Z)
    pm.rbox(mb, 0, 154, 20, 34, 42, 8, 'stone_dark', COL_BASALT_EDGE,
            {'round': 0.18, 'noise': 0.8, 'seed': 630})
    add_skull(mb, 0, 158, 26, scale=1.85, yaw=0.0, pitch=0.06, col=COL_BONE, seed=635)
    # Crossed carved warning bones behind the skull
    add_bone(mb, (-20, 134, 24), (20, 174, 24), r=2.3, col=COL_BONE_AGED, seed=636)
    add_bone(mb, (20, 134, 24), (-20, 174, 24), r=2.3, col=COL_BONE_AGED, seed=637)

    # Glowing crimson warning rune slash carved into the lower shaft (+Z)
    pm.pole(mb, (-10, 64, 23), (10, 88, 22), 2.2, 2.2, 'crystal', COL_CRIMSON, {'sides': 5, 'rings': 2})
    pm.pole(mb, (10, 64, 23), (-10, 88, 22), 2.2, 2.2, 'crystal', COL_EMBER, {'sides': 5, 'rings': 2})

    # 3 forged iron warning spikes crowning the weathered capstone (y = 212..242)
    pm.crystal(mb, 0, 212, 0, 6.5, 32, COL_IRON_RUST, 640, tilt=(0.0, 0.0), sides=4, cell='iron')
    for sx in (-1, 1):
        pm.crystal(mb, sx * 12, 210, 0, 4.8, 22, COL_IRON, 642 + sx, tilt=(sx * 0.22, 0.0), sides=4, cell='iron')

    # Warning cairn of weathered rocks & 2 skulls at the base
    for ri in range(6):
        ang = TAU * ri / 6.0 + 0.4
        pm.rock_blob(mb, math.cos(ang) * 44, 7, math.sin(ang) * 44,
                     13, 8, 12, pm.vary(COL_BASALT_DARK, 650 + ri, 0.08), 650 + ri, 'stone_dark')
    add_skull(mb, -28, 14, 38, scale=0.95, yaw=0.45, pitch=0.12, col=COL_BONE_AGED, seed=660)
    add_skull(mb, 32, 13, 34, scale=0.90, yaw=-0.52, pitch=0.15, col=COL_BONE, seed=661)

    return mb


BUILDERS = {
    'wild_ruin_tower':    build_wild_ruin_tower,
    'wild_bone_altar':    build_wild_bone_altar,
    'wild_obelisk':       build_wild_obelisk,
    'wild_dead_tree':     build_wild_dead_tree,
    'wild_border_pillar': build_wild_border_pillar,
}


def main():
    import bpy
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    only = None
    for i, a in enumerate(argv):
        if a == '--only' and i + 1 < len(argv):
            only = set(argv[i + 1].split(','))

    atlas_path = os.path.join(ASSET_DIR, 'props_atlas.png')
    normal_path = os.path.join(ASSET_DIR, 'props_normal.png')
    if not (os.path.exists(atlas_path) and os.path.exists(normal_path)):
        pm.write_atlas()

    report = {}
    for name, fn in BUILDERS.items():
        if only and name not in only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mat = pm.make_material(bpy, atlas_path, normal_path)
        mb = fn()
        obj, mesh = pm.create_blender_object(bpy, mb, name, mat)
        res = pm.export_glb(bpy, obj, mesh, name, ASSET_DIR)
        if not res:
            raise RuntimeError('export_glb failed for ' + name)
        out_path, gltf, _ = res
        _, prims, pos_acc, tri_count = pm.inspect_glb(out_path)
        size_bytes = os.path.getsize(out_path)
        bmin = [round(v, 1) for v in pos_acc.get('min', [0, 0, 0])]
        bmax = [round(v, 1) for v in pos_acc.get('max', [0, 0, 0])]
        report[name] = {
            'name': 'props/' + name,
            'file': name + '.glb',
            'src': 'tools/blender/rs_wilderness_models.py',
            'dst': 'assets/models/props/' + name + '.glb',
            'bytes': size_bytes,
            'rigged': False,
            'homegrown': True,
            'keepOrigin': True,
            'vertices': len(mb.pos),
            'tris': tri_count,
            'bounds': {'min': bmin, 'max': bmax},
        }
        print(f"[wild] {name}: verts={len(mb.pos)} tris={tri_count} bytes={size_bytes} min={bmin} max={bmax}")

    print("REPORT_JSON:" + json.dumps(report))


if __name__ == '__main__':
    main()

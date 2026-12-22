#!/usr/bin/env python3
"""
Raidscape home-grown AAA sunlit OSRS fantasy 3D world landmark models.

Builds 5 iconic landmarks reusing the shared buildings atlas + normal map
(assets/models/buildings/buildings_atlas.png + buildings_normal.png):
  1. landmark_windmill      - OSRS Lumbridge-style stone-and-timber flour windmill with angled lattice sails
  2. landmark_stone_bridge  - Arched medieval cobblestone bridge with crenellated parapets and lantern posts
  3. landmark_abbey_ruin    - Weathered Gothic stone abbey archway with broken rose-window tracery & moss
  4. landmark_lighthouse    - Striped coastal stone lighthouse with iron lantern gallery & glowing beacon
  5. landmark_fountain      - Tiered carved stone city plaza fountain with clear water basin

Usage (headless Blender 5.2.2 LTS):
    blender --background --python tools/blender/rs_world_landmarks.py -- [--previews DIR] [--only a,b]
"""
import math
import os
import sys
import json

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import rs_building_models as bm
from rs_building_models import (
    MB, TAU, ASSET_DIR, REPO_ROOT,
    rbox, rbox6, pole, ball, ring, lathe, disc, cone_roof,
    rock_blob, tuft, flower, ivy_patch, moss_patch, barrel, crate,
    window_at, door_at, lantern_at, _base_dressing,
    mul_col, vary, clamp, hsh,
    STONE_TINT, STONE_PALE_TINT, STONE_DARK_TINT,
    PLASTER_TINT, PLASTER_WARM_TINT,
    TIMBER_TINT, TIMBER_DARK_TINT, TIMBER_LIGHT_TINT,
    SLATE_TINT, RED_ROOF_TINT, TEAL_ROOF_TINT,
    GOLD_TINT, IRON_TINT, GLASS_TINT, GLASS_BLUE_TINT,
    MOSS_TINT, FOLIAGE_TINT, WATER_TINT, CLOTH_TINT,
    create_blender_object, make_material, export_glb, inspect_glb,
    render_preview, write_atlas,
)


def _oct_ring_blocks(mb, y, r, h, thk, n, cell, col, seed=0, roundf=0.14):
    """Build a ring of n masonry blocks around a circle/octagon."""
    seg_w = 2.0 * r * math.tan(math.pi / n) + thk * 0.32
    for i in range(n):
        ang = (i + 0.5) * (TAU / n)
        cx = math.sin(ang) * r
        cz = math.cos(ang) * r
        c = vary(col, seed + i * 17, 0.055)
        rbox(mb, cx, y, cz, seg_w, h, thk, cell, c, {
            'ry': ang, 'round': roundf, 'seg': 1, 'seed': seed + i * 13,
        })


def _pointed_arch_voussoirs(mb, cx, spring_y, cz, half_span, apex_rise, depth,
                            thick, count_per_side, cell, col, seed=0):
    """Build a Gothic pointed arch from individual beveled stone voussoirs."""
    # Two circular arcs centered at (cx +/- offset, spring_y) meeting at apex.
    # For a pointed arch of half_span S and rise H:
    # (S + d)^2 = d^2 + H^2  =>  d = (H^2 - S^2) / (2 * S)
    S = half_span
    H = apex_rise
    d = max(0.0, (H * H - S * S) / (2.0 * S))
    R = S + d
    theta_max = math.atan2(H, d) if d > 1e-3 else (math.pi * 0.5)
    for side in (-1, 1):
        arc_cx = cx - side * d
        for k in range(count_per_side):
            t0 = (k + 0.5) / count_per_side
            ang = t0 * theta_max
            px = arc_cx + side * R * math.cos(ang)
            py = spring_y + R * math.sin(ang)
            # tangent angle in XY plane
            rz = side * (ang - math.pi * 0.5)
            arc_len = (R * theta_max / count_per_side) * 1.08
            c = vary(col, seed + side * 31 + k * 19, 0.06)
            rbox(mb, px, py, cz, arc_len, thick, depth, cell, c, {
                'rz': rz, 'round': 0.16, 'seg': 1, 'seed': seed + k * 7,
            })
    # Carved keystone at apex
    rbox(mb, cx, spring_y + H + 3.0, cz, thick * 0.95, thick * 1.35, depth * 1.12,
         cell, mul_col(col, 1.06), {'round': 0.16, 'seg': 1, 'seed': seed + 99})


# =====================================================================
#  1. landmark_windmill  (OSRS Lumbridge-style flour windmill)
# =====================================================================
def build_landmark_windmill(mb):
    seed = 7101
    # Broad stepped octagonal stone foundation plinth
    lathe(mb, 0.0, 0.0, [
        (0.0,   122.0, 0.84),
        (10.0,  118.0, 0.92),
        (16.0,  112.0, 0.96),
        (18.0,  106.0, 1.00),
    ], 8, 'stone', STONE_TINT, {'seed': seed + 1})

    # Battered lower stone mill tower (y=16..158)
    lathe(mb, 0.0, 0.0, [
        (16.0,  105.0, 0.90),
        (56.0,   99.0, 0.96),
        (104.0,  93.0, 1.00),
        (152.0,  88.0, 1.03),
        (158.0,  92.0, 1.06),  # corbelled stone belt course
    ], 16, 'stone', STONE_TINT, {'seed': seed + 2})

    # 8 carved stone corner buttresses / quoins around the lower mill base
    for i in range(8):
        ang = i * (TAU / 8.0) + math.pi / 8.0
        bx = math.sin(ang) * 97.0
        bz = math.cos(ang) * 97.0
        rbox(mb, bx, 74.0, bz, 18.0, 118.0, 20.0, 'stone_pale',
             vary(STONE_PALE_TINT, seed + i * 11, 0.04),
             {'ry': ang, 'round': 0.16, 'seg': 1, 'seed': seed + i * 7})

    # Half-timbered plaster middle flour-mill stage (y=158..296)
    lathe(mb, 0.0, 0.0, [
        (158.0, 86.0, 0.95),
        (206.0, 82.0, 1.00),
        (254.0, 78.0, 1.02),
        (296.0, 74.0, 1.04),
    ], 16, 'plaster', PLASTER_WARM_TINT, {'seed': seed + 3})

    # Dark-oak vertical timber frame posts + diagonal braces on middle stage
    for i in range(8):
        ang = i * (TAU / 8.0)
        p0 = (math.sin(ang) * 86.5, 158.0, math.cos(ang) * 86.5)
        p1 = (math.sin(ang) * 74.5, 296.0, math.cos(ang) * 74.5)
        pole(mb, p0, p1, 5.2, 4.6, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
        # Diagonal brace between bays
        ang2 = (i + 1) * (TAU / 8.0)
        m0 = (math.sin(ang) * 84.0, 166.0, math.cos(ang) * 84.0)
        m1 = (math.sin(ang2) * 80.5, 226.0, math.cos(ang2) * 80.5)
        pole(mb, m0, m1, 3.6, 3.6, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})

    # Timber ring beams at y=160, 228, 294
    for ry_h, rad in ((160.0, 88.0), (228.0, 81.5), (294.0, 76.5)):
        ring(mb, 0.0, ry_h, 0.0, rad, 4.8, (0.0, 1.0, 0.0), 'timber', TIMBER_DARK_TINT,
             {'segs': 16, 'tubes': 6})

    # Wrap-around wooden miller's gallery balcony at y=158
    lathe(mb, 0.0, 0.0, [
        (154.0, 108.0, 0.86),
        (160.0, 110.0, 0.96),
        (163.0, 108.0, 1.00),
    ], 16, 'timber', TIMBER_TINT, {'seed': seed + 19})
    # Gallery railing & posts + angled corbel brackets
    ring(mb, 0.0, 184.0, 0.0, 107.0, 3.0, (0.0, 1.0, 0.0), 'timber', TIMBER_DARK_TINT, {'segs': 16, 'tubes': 6})
    ring(mb, 0.0, 172.0, 0.0, 107.0, 2.0, (0.0, 1.0, 0.0), 'timber', TIMBER_TINT, {'segs': 16, 'tubes': 5})
    for i in range(16):
        ang = i * (TAU / 16.0)
        sx, sz = math.sin(ang), math.cos(ang)
        pole(mb, (sx * 107.0, 160.0, sz * 107.0), (sx * 107.0, 186.0, sz * 107.0),
             2.6, 2.6, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})
        if i % 2 == 0:
            pole(mb, (sx * 88.0, 134.0, sz * 88.0), (sx * 106.0, 157.0, sz * 106.0),
                 3.8, 3.4, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 1})

    # Rotating conical red-shingle mill cap (y=294..414)
    cone_roof(mb, 0.0, 0.0, 294.0, 118.0, 84.0, 8.0, 'roof_red', RED_ROOF_TINT,
              bands=5, segs=18, lip_scale=1.07, seed=seed + 25)
    # Golden finial & weathervane spire on top
    pole(mb, (0.0, 408.0, 0.0), (0.0, 448.0, 0.0), 4.0, 2.0, 'iron', IRON_TINT, {'sides': 8, 'rings': 2})
    ball(mb, 0.0, 416.0, 0.0, 9.5, 9.5, 9.5, 'gold', GOLD_TINT, {'sides': 10, 'rings': 6})
    rbox(mb, 14.0, 438.0, 0.0, 28.0, 8.0, 2.2, 'gold', GOLD_TINT, {'round': 0.15, 'seg': 1})

    # Rear tailpole steering beam extending out the back (-Z)
    pole(mb, (0.0, 312.0, -68.0), (0.0, 56.0, -158.0), 5.0, 4.2, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
    for sgn in (-1, 1):
        pole(mb, (sgn * 34.0, 302.0, -64.0), (0.0, 198.0, -108.0), 3.2, 3.0, 'timber', TIMBER_TINT, {'sides': 6, 'rings': 1})

    # Front arched oak miller's door + stone steps + portico + lantern (+Z)
    door_at(mb, 0.0, 52.0, 99.5, 40.0, 68.0, 0.0, door_col=TIMBER_TINT,
            frame_col=TIMBER_DARK_TINT, seed=seed + 30)
    rbox(mb, 0.0, 8.0, 114.0, 58.0, 16.0, 24.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.15, 'seg': 1})
    rbox(mb, 0.0, 3.0, 126.0, 62.0, 8.0, 14.0, 'stone', STONE_TINT, {'round': 0.15, 'seg': 1})
    # Small timber porch hood above door
    rbox(mb, 0.0, 94.0, 108.0, 54.0, 10.0, 26.0, 'roof_red', RED_ROOF_TINT, {'rx': 0.28, 'round': 0.14, 'seg': 1})
    lantern_at(mb, 32.0, 80.0, 110.0, scale=1.15, seed=seed + 33)

    # Leaded windows on stone & half-timbered stages
    for ang, wy in ((math.pi * 0.5, 86.0), (-math.pi * 0.5, 86.0), (math.pi, 90.0)):
        r_w = 94.0
        window_at(mb, math.sin(ang) * r_w, wy, math.cos(ang) * r_w,
                  26.0, 34.0, ang, 'glass', GLASS_TINT, TIMBER_DARK_TINT,
                  shutters=True, shutter_col=TIMBER_TINT, arch=True, seed=seed + int(wy))
    for ang in (0.0, math.pi * 0.5, math.pi, -math.pi * 0.5):
        r_w = 80.5
        window_at(mb, math.sin(ang) * r_w, 250.0, math.cos(ang) * r_w,
                  24.0, 30.0, ang, 'glass', GLASS_TINT, TIMBER_DARK_TINT,
                  shutters=False, arch=False, seed=seed + 50)

    # ---- Windshaft hub & 4 grand angled wooden lattice sails (+Z face) ----
    hub_y = 320.0
    hub_z = 86.0
    # Dormer housing protruding from cap for the windshaft
    rbox(mb, 0.0, hub_y + 4.0, 62.0, 44.0, 42.0, 48.0, 'timber', TIMBER_DARK_TINT, {'round': 0.12, 'seg': 1})
    rbox(mb, 0.0, hub_y + 26.0, 62.0, 48.0, 12.0, 52.0, 'roof_red', RED_ROOF_TINT, {'round': 0.14, 'seg': 1})
    # Heavy oak windshaft & iron hub collar
    pole(mb, (0.0, hub_y, 58.0), (0.0, hub_y, hub_z + 18.0), 11.0, 9.5, 'timber', TIMBER_DARK_TINT, {'sides': 10, 'rings': 2})
    ring(mb, 0.0, hub_y, hub_z + 8.0, 12.0, 3.6, (0.0, 0.0, 1.0), 'iron', IRON_TINT, {'segs': 12, 'tubes': 6})
    ball(mb, 0.0, hub_y, hub_z + 18.0, 10.5, 10.5, 7.5, 'iron', IRON_TINT, {'sides': 10, 'rings': 6})

    sail_z = hub_z + 10.0
    sail_len = 186.0
    sail_w = 42.0
    for k in range(4):
        ang = math.radians(45.0 + k * 90.0)
        ux, uy = math.cos(ang), math.sin(ang)
        # Perpendicular in XY plane (sail vane direction)
        px, py = -uy, ux
        # Main oak stock spar
        p_end = (ux * sail_len, hub_y + uy * sail_len, sail_z)
        pole(mb, (0.0, hub_y, sail_z), p_end, 5.2, 3.2, 'timber', TIMBER_DARK_TINT, {'sides': 6, 'rings': 2})
        # Outer longitudinal wooden frame bars (leading & trailing edges of lattice)
        for off_s, r_bar in ((sail_w * 0.85, 2.0), (-sail_w * 0.18, 2.0)):
            b0 = (ux * 36.0 + px * off_s, hub_y + uy * 36.0 + py * off_s, sail_z + off_s * 0.16)
            b1 = (ux * (sail_len - 4.0) + px * off_s, hub_y + uy * (sail_len - 4.0) + py * off_s, sail_z + off_s * 0.16)
            pole(mb, b0, b1, r_bar, r_bar * 0.85, 'timber', TIMBER_TINT, {'sides': 5, 'rings': 1})
        # 9 lattice cross-rungs along the sail
        for j in range(9):
            dist = 38.0 + j * ((sail_len - 44.0) / 8.0)
            r0 = (ux * dist - px * sail_w * 0.18, hub_y + uy * dist - py * sail_w * 0.18, sail_z - 2.2)
            r1 = (ux * dist + px * sail_w * 0.85, hub_y + uy * dist + py * sail_w * 0.85, sail_z + 6.0)
            pole(mb, r0, r1, 1.8, 1.8, 'timber', TIMBER_TINT, {'sides': 5, 'rings': 1})
        # Sunlit cream linen sailcloth panel laced across the lattice
        mid_d = 38.0 + (sail_len - 44.0) * 0.5
        mid_w = sail_w * 0.36
        cx_s = ux * mid_d + px * mid_w
        cy_s = hub_y + uy * mid_d + py * mid_w
        rbox(mb, cx_s, cy_s, sail_z + 2.8, sail_len - 50.0, sail_w * 0.88, 2.6,
             'cloth', vary(CLOTH_TINT, seed + k * 23, 0.03),
             {'rz': ang, 'rx': 0.16, 'round': 0.08, 'seg': 1, 'seed': seed + k * 19})

    # Miller's flour barrels, grain crates & sacks around the doorway
    barrel(mb, -58.0, 0.0, 96.0, 14.0, 32.0, seed=seed + 61)
    barrel(mb, -80.0, 0.0, 82.0, 13.0, 30.0, seed=seed + 62)
    crate(mb, 64.0, 13.0, 92.0, 26.0, 26.0, 26.0, seed=seed + 63)
    crate(mb, 78.0, 11.0, 68.0, 22.0, 22.0, 22.0, seed=seed + 64)
    # Plump linen flour sacks leaning by the steps
    ball(mb, -38.0, 14.0, 112.0, 13.0, 15.0, 11.0, 'cloth', CLOTH_TINT, {'sides': 8, 'rings': 6})
    ball(mb, -52.0, 12.0, 116.0, 11.0, 13.0, 10.0, 'cloth', mul_col(CLOTH_TINT, 0.95), {'sides': 8, 'rings': 6})

    # Sunlit meadow dressing around base
    for i in range(6):
        ang = i * (TAU / 6.0) + 0.35
        _base_dressing(mb, math.sin(ang) * 124.0, math.cos(ang) * 124.0,
                       seed + 80 + i * 7, tufts=2, flowers=2,
                       moss=(math.sin(ang) * 116.0, 2.0, math.cos(ang) * 116.0, 14.0, 10.0))


# =====================================================================
#  2. landmark_stone_bridge  (Arched medieval cobblestone bridge)
# =====================================================================
def build_landmark_stone_bridge(mb):
    seed = 7201
    mb.meta['base_depth'] = 62.5
    deck_half_w = 68.0
    parapet_z = 75.0
    bridge_half_l = 355.0

    # 4 heavy cutwater river piers extending down to y=-62.5
    pier_xs = (-310.0, -104.0, 104.0, 310.0)
    for pi, px in enumerate(pier_xs):
        w_pier = 44.0 if abs(px) < 200 else 56.0
        # Main pier body
        rbox(mb, px, -32.0, 0.0, w_pier, 64.0, 158.0, 'stone',
             vary(STONE_TINT, seed + pi * 17, 0.05), {'round': 0.10, 'seg': 1, 'seed': seed + pi})
        # Mossy waterline collar
        rbox(mb, px, -48.0, 0.0, w_pier + 8.0, 28.0, 166.0, 'moss',
             mul_col(MOSS_TINT, 0.9), {'round': 0.12, 'seg': 1})
        # Pointed triangular cutwater noses upstream & downstream (+/-Z)
        for sz in (-1, 1):
            rbox(mb, px, -30.0, sz * 82.0, 26.0, 62.0, 26.0, 'stone_pale',
                 vary(STONE_PALE_TINT, seed + pi * 19 + sz, 0.04),
                 {'ry': math.pi * 0.25, 'round': 0.14, 'seg': 1})
            # Cutwater cap stone
            rbox(mb, px, 2.0, sz * 82.0, 28.0, 8.0, 28.0, 'stone_pale', STONE_PALE_TINT,
                 {'ry': math.pi * 0.25, 'round': 0.16, 'seg': 1})

    # 3 graceful arched stone spans between piers (centers -207, 0, +207)
    arch_centers = (-207.0, 0.0, 207.0)
    for ai, acx in enumerate(arch_centers):
        arch_half = 86.0
        arch_rise = 28.0
        spring_y = -42.0
        R = (arch_half * arch_half + arch_rise * arch_rise) / (2.0 * arch_rise)
        cy_a = spring_y + arch_rise - R
        th_max = math.asin(clamp(arch_half / R, -0.99, 0.99))
        segs = 11
        for k in range(segs):
            th = -th_max + (k + 0.5) * (2.0 * th_max / segs)
            vx = acx + R * math.sin(th)
            vy = cy_a + R * math.cos(th)
            seg_len = (2.0 * th_max * R / segs) * 1.10
            # Vault underside barrel
            rbox(mb, vx, vy - 5.0, 0.0, seg_len, 12.0, 146.0, 'stone',
                 vary(STONE_DARK_TINT, seed + ai * 40 + k * 7, 0.05),
                 {'rz': -th, 'round': 0.08, 'seg': 1})
            # Prominent chamfered voussoir arch rings on both facades (+/-Z)
            for sz in (-1, 1):
                rbox(mb, vx, vy - 3.0, sz * 76.0, seg_len * 0.95, 16.0, 10.0, 'stone_pale',
                     vary(STONE_PALE_TINT, seed + ai * 53 + k * 11, 0.05),
                     {'rz': -th, 'round': 0.16, 'seg': 1})
        # Spandrel side walls filling between arch curve and deck
        for side_x in (-1, 1):
            rbox(mb, acx + side_x * 64.0, -14.0, 0.0, 56.0, 26.0, 148.0, 'stone',
                 vary(STONE_TINT, seed + ai * 29 + side_x, 0.04), {'round': 0.08, 'seg': 1})
        # Carved keystone at crown of each arch
        for sz in (-1, 1):
            rbox(mb, acx, spring_y + arch_rise - 1.0, sz * 78.0, 18.0, 22.0, 12.0,
                 'stone_pale', mul_col(STONE_PALE_TINT, 1.05), {'round': 0.16, 'seg': 1})

    # Gently crowned cobblestone roadway deck (top at y ≈ 0..3)
    deck_segs = 14
    for i in range(deck_segs):
        t0 = -1.0 + 2.0 * (i + 0.5) / deck_segs
        dx = t0 * bridge_half_l
        seg_l = (2.0 * bridge_half_l / deck_segs) + 4.0
        crown = 2.8 * (1.0 - t0 * t0)
        rbox(mb, dx, -6.0 + crown, 0.0, seg_l, 12.0, deck_half_w * 2.0, 'stone',
             vary(STONE_TINT, seed + 120 + i * 9, 0.045), {'round': 0.06, 'seg': 1})
        # Cobblestone curb strips along both edges of roadway
        for sz in (-1, 1):
            rbox(mb, dx, 2.5 + crown, sz * (deck_half_w - 5.0), seg_l, 5.5, 11.0,
                 'stone_pale', STONE_PALE_TINT, {'round': 0.14, 'seg': 1})

    # Sloped stone approach ramps at both ends (+/-X, 355..422)
    for sx in (-1, 1):
        rbox(mb, sx * 384.0, -8.0, 0.0, 78.0, 12.0, deck_half_w * 2.0, 'stone',
             STONE_TINT, {'rz': -sx * 0.11, 'round': 0.08, 'seg': 1})
        # Flared stone abutment wing-walls at bridge ends
        for sz in (-1, 1):
            rbox(mb, sx * 372.0, 10.0, sz * 80.0, 56.0, 44.0, 26.0, 'stone_pale',
                 vary(STONE_PALE_TINT, seed + 200 + sx * 7 + sz * 3, 0.04),
                 {'ry': -sx * sz * 0.14, 'round': 0.14, 'seg': 1})
            rbox(mb, sx * 372.0, 34.0, sz * 80.0, 62.0, 8.0, 30.0, 'stone_pale',
                 mul_col(STONE_PALE_TINT, 1.04), {'ry': -sx * sz * 0.14, 'round': 0.16, 'seg': 1})

    # Crenellated medieval stone parapet walls along both sides (+/-Z)
    for sz in (-1, 1):
        # Continuous lower parapet wall
        rbox(mb, 0.0, 14.0, sz * parapet_z, bridge_half_l * 2.0 - 16.0, 24.0, 16.0,
             'stone', STONE_TINT, {'round': 0.10, 'seg': 1})
        # Bevelled coping ledge
        rbox(mb, 0.0, 26.5, sz * parapet_z, bridge_half_l * 2.0 - 12.0, 5.0, 20.0,
             'stone_pale', STONE_PALE_TINT, {'round': 0.16, 'seg': 1})
        # Crenellated merlons along the parapet
        merlon_n = 15
        for mi in range(merlon_n):
            mx = -315.0 + mi * (630.0 / (merlon_n - 1))
            # Skip exact lantern post spots (handled by taller stone pedestals)
            if any(abs(mx - lx) < 22.0 for lx in (-208.0, 0.0, 208.0)):
                continue
            rbox(mb, mx, 34.0, sz * parapet_z, 26.0, 13.0, 16.0, 'stone',
                 vary(STONE_TINT, seed + 300 + mi * 13 + sz, 0.05), {'round': 0.14, 'seg': 1})
            rbox(mb, mx, 41.5, sz * parapet_z, 30.0, 4.5, 19.0, 'stone_pale',
                 STONE_PALE_TINT, {'round': 0.16, 'seg': 1})

    # 6 Wrought-iron medieval lantern posts (3 per side at x=-208, 0, +208)
    for lx in (-208.0, 0.0, 208.0):
        for sz in (-1, 1):
            pz = sz * (parapet_z + 1.0)
            # Carved stone pedestal on the parapet
            rbox(mb, lx, 24.0, pz, 28.0, 42.0, 24.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.14, 'seg': 1})
            rbox(mb, lx, 46.5, pz, 32.0, 6.0, 28.0, 'stone_pale', mul_col(STONE_PALE_TINT, 1.05), {'round': 0.16, 'seg': 1})
            # Wrought-iron post rising to y=96 with inward-curving bracket arm
            pole(mb, (lx, 49.0, pz), (lx, 96.0, pz), 3.6, 2.4, 'iron', IRON_TINT, {'sides': 8, 'rings': 2})
            ball(mb, lx, 98.0, pz, 4.2, 5.0, 4.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 5})
            inward_z = pz - sz * 16.0
            pole(mb, (lx, 91.0, pz), (lx, 94.0, inward_z), 2.0, 1.8, 'iron', IRON_TINT, {'sides': 6, 'rings': 1})
            pole(mb, (lx, 78.0, pz), (lx, 91.0, pz - sz * 10.0), 1.6, 1.6, 'iron', IRON_TINT, {'sides': 6, 'rings': 1})
            lantern_at(mb, lx, 84.0, inward_z, scale=1.18, seed=seed + int(abs(lx)) + sz)

    # Moss cushions along the stone abutment bases
    for sx in (-1, 1):
        for sz in (-1, 1):
            moss_patch(mb, sx * 350.0, -4.0, sz * 88.0, 18.0, 12.0, seed=seed + 410 + sx * 5 + sz, n=3)


# =====================================================================
#  3. landmark_abbey_ruin  (Weathered Gothic stone abbey archway + broken rose window)
# =====================================================================
def build_landmark_abbey_ruin(mb):
    seed = 7301
    # Weathered stepped flagstone plinth (broken corners for ruined look)
    rbox(mb, 0.0, 5.0, 0.0, 310.0, 10.0, 190.0, 'stone', STONE_DARK_TINT, {'round': 0.08, 'seg': 1})
    rbox(mb, -4.0, 12.0, 2.0, 276.0, 8.0, 152.0, 'stone', STONE_TINT, {'round': 0.10, 'seg': 1})

    # Twin buttressed Gothic main pier towers (x = -102, +102)
    pier_specs = [
        (-102.0, 326.0, 1.0),   # taller surviving left tower
        ( 102.0, 292.0, -1.0),  # more broken right tower
    ]
    for pi, (px, ph, side) in enumerate(pier_specs):
        # Coursed ashlar masonry shaft (4 horizontal tiers so stone UV stays crisp)
        tiers = 4
        th = ph / tiers
        for ti in range(tiers):
            ty = 14.0 + (ti + 0.5) * th
            rbox(mb, px, ty, 0.0, 62.0, th + 1.5, 64.0, 'stone',
                 vary(STONE_TINT, seed + pi * 23 + ti * 13, 0.05), {'round': 0.09, 'seg': 1, 'seed': seed + pi + ti})
        # Moulded plinth base & mid stringcourse
        rbox(mb, px, 28.0, 0.0, 72.0, 26.0, 74.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.14, 'seg': 1})
        rbox(mb, px, 148.0, 0.0, 70.0, 12.0, 72.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.16, 'seg': 1})
        rbox(mb, px, 242.0, 0.0, 68.0, 10.0, 70.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.16, 'seg': 1})
        # Stepped Gothic exterior buttresses (front, back, outer side)
        for bz in (-42.0, 42.0):
            rbox(mb, px, 50.0, bz, 28.0, 72.0, 24.0, 'stone', STONE_TINT, {'round': 0.12, 'seg': 1})
            rbox(mb, px, 118.0, bz, 28.0, 70.0, 24.0, 'stone', vary(STONE_TINT, seed + pi * 11, 0.05), {'round': 0.12, 'seg': 1})
            rbox(mb, px, 190.0, bz * 0.85, 24.0, 92.0, 18.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.14, 'seg': 1})
        rbox(mb, px - side * 42.0, 76.0, 0.0, 26.0, 124.0, 32.0, 'stone', STONE_TINT, {'round': 0.12, 'seg': 1})
        # Jagged broken masonry blocks at top of tower
        for bi in range(4):
            bx = px + (-18.0 + bi * 12.0)
            bh = 16.0 + 22.0 * hsh(seed + pi * 37, bi)
            rbox(mb, bx, 14.0 + ph + bh * 0.4, (bi % 2 - 0.5) * 20.0,
                 22.0, bh, 26.0, 'stone', vary(STONE_TINT, seed + bi * 19, 0.07), {'round': 0.16, 'seg': 1})
        # Narrow lancet window recess on front face
        rbox(mb, px, 194.0, 32.5, 16.0, 56.0, 6.0, 'slate', mul_col(SLATE_TINT, 0.48), {'round': 0.12, 'seg': 1})

    # Grand pointed Gothic central archway (span 142, spring y=132, apex y=226)
    _pointed_arch_voussoirs(mb, 0.0, 132.0, 0.0, 71.0, 94.0, 58.0, 18.0, 8,
                            'stone_pale', STONE_PALE_TINT, seed=seed + 40)
    # Recessed inner moulded arch ring
    _pointed_arch_voussoirs(mb, 0.0, 130.0, 0.0, 60.0, 84.0, 42.0, 11.0, 7,
                            'stone', STONE_DARK_TINT, seed=seed + 55)

    # Spandrel masonry above the pointed arch supporting the rose window
    for sx in (-1, 1):
        rbox(mb, sx * 56.0, 214.0, 0.0, 46.0, 56.0, 46.0, 'stone', STONE_TINT, {'round': 0.10, 'seg': 1})
    rbox(mb, 0.0, 240.0, 0.0, 148.0, 20.0, 48.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.12, 'seg': 1})

    # ---- Broken Gothic Rose-Window Tracery (centered at 0, 294, 0, R=44) ----
    rw_y = 294.0
    rw_R = 44.0
    # Partial stone outer wheel rim (missing shattered upper-right arc ~20°..115°)
    rim_segs = 18
    for k in range(rim_segs):
        ang = k * (TAU / rim_segs)
        deg = math.degrees(ang)
        if 18.0 <= deg <= 112.0:
            continue  # broken gap!
        rx = rw_R * math.cos(ang)
        ry = rw_y + rw_R * math.sin(ang)
        rbox(mb, rx, ry, 0.0, 16.5, 13.0, 32.0, 'stone_pale',
             vary(STONE_PALE_TINT, seed + 160 + k * 7, 0.05),
             {'rz': ang + math.pi * 0.5, 'round': 0.16, 'seg': 1})
    # Central carved rose hub ring
    ring(mb, 0.0, rw_y, 0.0, 10.5, 4.2, (0.0, 0.0, 1.0), 'stone_pale', STONE_PALE_TINT, {'segs': 12, 'tubes': 6})
    # Surviving radial Gothic stone tracery spokes (skipping broken quadrant)
    for k in range(10):
        ang = k * (TAU / 10.0)
        deg = math.degrees(ang)
        if 22.0 <= deg <= 108.0:
            # Short snapped stub
            p0 = (math.cos(ang) * 10.0, rw_y + math.sin(ang) * 10.0, 0.0)
            p1 = (math.cos(ang) * 20.0, rw_y + math.sin(ang) * 20.0, 0.0)
            pole(mb, p0, p1, 3.2, 2.4, 'stone_pale', STONE_PALE_TINT, {'sides': 6, 'rings': 1})
            continue
        p0 = (math.cos(ang) * 10.0, rw_y + math.sin(ang) * 10.0, 0.0)
        p1 = (math.cos(ang) * (rw_R - 3.0), rw_y + math.sin(ang) * (rw_R - 3.0), 0.0)
        pole(mb, p0, p1, 3.2, 3.0, 'stone_pale', STONE_PALE_TINT, {'sides': 6, 'rings': 1})
        # Small trefoil stone bead near outer rim
        ball(mb, math.cos(ang) * (rw_R - 11.0), rw_y + math.sin(ang) * (rw_R - 11.0), 0.0,
             4.6, 4.6, 6.0, 'stone_pale', STONE_PALE_TINT, {'sides': 7, 'rings': 5})

    # Ruined jagged gable masonry flanking the left side of the rose window
    rbox(mb, -58.0, 294.0, 0.0, 38.0, 88.0, 42.0, 'stone', STONE_TINT, {'round': 0.12, 'seg': 1})
    rbox(mb, -32.0, 344.0, 0.0, 44.0, 32.0, 38.0, 'stone', STONE_TINT, {'rz': 0.22, 'round': 0.14, 'seg': 1})
    rbox(mb, 58.0, 272.0, 0.0, 36.0, 44.0, 42.0, 'stone', STONE_TINT, {'round': 0.12, 'seg': 1})

    # Flanking broken cloister wing walls + weathered nave altar
    rbox(mb, -148.0, 62.0, -28.0, 42.0, 96.0, 32.0, 'stone', STONE_TINT, {'round': 0.12, 'seg': 1})
    rbox(mb, 144.0, 46.0, 26.0, 36.0, 64.0, 30.0, 'stone', STONE_DARK_TINT, {'round': 0.12, 'seg': 1})
    # Cracked stone abbey altar in the archway
    rbox(mb, 0.0, 26.0, -48.0, 62.0, 24.0, 34.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.12, 'seg': 1})
    rbox(mb, 0.0, 40.0, -48.0, 70.0, 7.0, 40.0, 'stone_pale', mul_col(STONE_PALE_TINT, 1.04), {'round': 0.14, 'seg': 1})

    # Fallen masonry rubble, broken column drum & moss/ivy blankets
    rubble_spots = [
        (46.0, 18.0, 56.0, 20.0, 14.0, 18.0, 0.35),
        (78.0, 16.0, 68.0, 16.0, 12.0, 15.0, -0.45),
        (-54.0, 16.0, -64.0, 22.0, 14.0, 18.0, 0.25),
        (134.0, 14.0, -48.0, 19.0, 13.0, 16.0, 0.6),
    ]
    for ri, (rx, ry, rz, sx, sy, sz, rot) in enumerate(rubble_spots):
        rock_blob(mb, rx, ry, rz, sx, sy, sz, vary(STONE_TINT, seed + 240 + ri * 11, 0.08),
                  seed=seed + 250 + ri, cell='stone')
    # Fallen fluted column drum
    pole(mb, (58.0, 22.0, -56.0), (104.0, 20.0, -42.0), 13.0, 13.0, 'stone_pale', STONE_PALE_TINT, {'sides': 10, 'rings': 2})

    # Lush emerald moss cushions on ledges, plinth & broken tops
    moss_spots = [
        (-102.0, 155.0, 32.0, 28.0, 14.0),
        (102.0, 155.0, 32.0, 24.0, 14.0),
        (-102.0, 340.0, 4.0, 26.0, 22.0),
        (102.0, 306.0, 0.0, 24.0, 20.0),
        (-58.0, 340.0, 2.0, 18.0, 16.0),
        (0.0, 45.0, -48.0, 24.0, 14.0),
        (-148.0, 112.0, -28.0, 20.0, 14.0),
    ]
    for mi, (mx, my, mz, rx, rz) in enumerate(moss_spots):
        moss_patch(mb, mx, my, mz, rx, rz, seed=seed + 310 + mi * 9, n=4)

    # Climbing ivy tendrils up both Gothic piers
    ivy_patch(mb, [(-132.0, 18.0, 34.0), (-128.0, 76.0, 36.0), (-116.0, 138.0, 35.0),
                   (-108.0, 198.0, 34.0), (-92.0, 248.0, 32.0)], seed=seed + 350, r=6.2)
    ivy_patch(mb, [(130.0, 18.0, -34.0), (124.0, 72.0, -35.0), (114.0, 134.0, -34.0),
                   (106.0, 194.0, -33.0)], seed=seed + 360, r=5.8)

    # Meadow grass tufts & flowers around the ruin perimeter
    for i in range(6):
        ang = i * (TAU / 6.0) + 0.4
        _base_dressing(mb, math.sin(ang) * 158.0, math.cos(ang) * 102.0,
                       seed + 400 + i * 7, tufts=2, flowers=2)


# =====================================================================
#  4. landmark_lighthouse  (Striped coastal stone lighthouse + iron gallery + beacon)
# =====================================================================
def build_landmark_lighthouse(mb):
    seed = 7401
    # Rugged octagonal sea-stone foundation & stepped plinth (y=0..48)
    lathe(mb, 0.0, 0.0, [
        (0.0,   92.0, 0.80),
        (16.0,  88.0, 0.88),
        (34.0,  80.0, 0.94),
        (46.0,  72.0, 1.00),
        (50.0,  75.0, 1.04),
    ], 12, 'stone', STONE_DARK_TINT, {'seed': seed + 1})

    # Coastal boulders tucked around the sea-stone base
    for i in range(7):
        ang = i * (TAU / 7.0) + 0.55
        if abs(math.sin(ang)) < 0.35 and math.cos(ang) > 0.6:
            continue  # leave doorway clear
        r_b = 86.0 + 6.0 * hsh(seed + 10, i)
        rock_blob(mb, math.sin(ang) * r_b, 15.0, math.cos(ang) * r_b,
                  20.0 + 6.0 * hsh(seed + 11, i), 14.0 + 5.0 * hsh(seed + 12, i),
                  18.0 + 5.0 * hsh(seed + 13, i),
                  vary(STONE_DARK_TINT, seed + i * 17, 0.07), seed=seed + 20 + i, cell='stone')

    # Tapering striped stone lighthouse shaft (y=48..366, 6 alternating white & red bands!)
    y_bot, y_top = 48.0, 366.0
    r_bot, r_top = 68.0, 44.0
    bands = 6
    band_h = (y_top - y_bot) / bands
    for b in range(bands):
        y0 = y_bot + b * band_h
        y1 = y0 + band_h + 0.8
        t0 = (y0 - y_bot) / (y_top - y_bot)
        t1 = (y1 - y_bot) / (y_top - y_bot)
        r0 = r_bot + (r_top - r_bot) * t0
        r1 = r_bot + (r_top - r_bot) * t1
        is_red = (b % 2 == 1)
        cell = 'roof_red' if is_red else 'stone_pale'
        col = (1.0, 0.86, 0.82) if is_red else STONE_PALE_TINT
        lathe(mb, 0.0, 0.0, [
            (y0, r0, 0.94),
            ((y0 + y1) * 0.5, (r0 + r1) * 0.5, 1.00),
            (y1, r1, 1.03),
        ], 20, cell, col, {'seed': seed + 30 + b})
        # Subtle stone ring trim between stripes
        if b > 0:
            ring(mb, 0.0, y0, 0.0, r0 + 1.2, 2.0, (0.0, 1.0, 0.0), 'stone_pale', STONE_PALE_TINT,
                 {'segs': 20, 'tubes': 5})

    # Keeper's arched oak door + stone steps at front (+Z)
    door_at(mb, 0.0, 54.0, 74.0, 30.0, 56.0, 0.0, door_col=TIMBER_TINT,
            frame_col=TIMBER_DARK_TINT, seed=seed + 45)
    rbox(mb, 0.0, 14.0, 86.0, 44.0, 24.0, 22.0, 'stone_pale', STONE_PALE_TINT, {'round': 0.14, 'seg': 1})
    rbox(mb, 0.0, 5.0, 99.0, 48.0, 10.0, 14.0, 'stone', STONE_TINT, {'round': 0.14, 'seg': 1})
    lantern_at(mb, 24.0, 72.0, 78.0, scale=1.05, seed=seed + 48)

    # Maritime windows spiraling up the striped shaft
    win_specs = [
        (0.0, 134.0, 61.0),
        (math.pi * 0.5, 198.0, 56.0),
        (math.pi, 260.0, 51.0),
        (-math.pi * 0.5, 316.0, 47.0),
    ]
    for wi, (ang, wy, wr) in enumerate(win_specs):
        window_at(mb, math.sin(ang) * wr, wy, math.cos(ang) * wr,
                  18.0, 26.0, ang, 'glass', GLASS_TINT, TIMBER_DARK_TINT,
                  shutters=False, arch=True, seed=seed + 60 + wi)

    # Corbelled stone watch gallery deck (y=364..376, r=62)
    lathe(mb, 0.0, 0.0, [
        (356.0, 45.0, 0.90),
        (366.0, 60.0, 0.98),
        (376.0, 62.0, 1.04),
        (378.0, 58.0, 1.00),
    ], 16, 'stone_pale', STONE_PALE_TINT, {'seed': seed + 70})
    # 12 carved stone corbel brackets under the gallery deck
    for i in range(12):
        ang = i * (TAU / 12.0)
        sx, sz = math.sin(ang), math.cos(ang)
        rbox(mb, sx * 51.0, 358.0, sz * 51.0, 7.5, 18.0, 16.0, 'stone_pale', STONE_PALE_TINT,
             {'ry': ang, 'rx': -0.25, 'round': 0.14, 'seg': 1})

    # Wrought-iron lantern gallery railing (y=376..404, r=59)
    ring(mb, 0.0, 404.0, 0.0, 59.0, 2.6, (0.0, 1.0, 0.0), 'iron', IRON_TINT, {'segs': 16, 'tubes': 6})
    ring(mb, 0.0, 391.0, 0.0, 59.0, 1.8, (0.0, 1.0, 0.0), 'iron', IRON_TINT, {'segs': 16, 'tubes': 5})
    for i in range(16):
        ang = i * (TAU / 16.0)
        sx, sz = math.sin(ang), math.cos(ang)
        pole(mb, (sx * 59.0, 376.0, sz * 59.0), (sx * 59.0, 406.0, sz * 59.0),
             2.2, 2.0, 'iron', IRON_TINT, {'sides': 6, 'rings': 1})

    # Octagonal glass lantern room (y=376..436, r=36)
    # Iron base drum
    lathe(mb, 0.0, 0.0, [
        (376.0, 39.0, 0.92),
        (392.0, 38.0, 1.00),
    ], 12, 'iron', IRON_TINT, {'seed': seed + 80})
    # Translucent-look sunlit blue-gold glass lantern cylinder
    lathe(mb, 0.0, 0.0, [
        (392.0, 34.0, 1.00),
        (434.0, 34.0, 1.04),
    ], 8, 'glass_blue', GLASS_BLUE_TINT, {'seed': seed + 81})
    # 8 dark-iron vertical lantern mullions + horizontal transom ring
    for i in range(8):
        ang = i * (TAU / 8.0)
        sx, sz = math.sin(ang), math.cos(ang)
        pole(mb, (sx * 36.5, 390.0, sz * 36.5), (sx * 36.5, 438.0, sz * 36.5),
             2.6, 2.6, 'iron', IRON_TINT, {'sides': 6, 'rings': 1})
    ring(mb, 0.0, 414.0, 0.0, 36.5, 2.0, (0.0, 1.0, 0.0), 'iron', IRON_TINT, {'segs': 16, 'tubes': 5})

    # Glowing golden Fresnel beacon core inside the lantern room
    ball(mb, 0.0, 414.0, 0.0, 18.0, 20.0, 18.0, 'glass', (1.0, 0.92, 0.56), {'sides': 12, 'rings': 8})
    ring(mb, 0.0, 414.0, 0.0, 21.0, 2.6, (0.0, 1.0, 0.0), 'gold', GOLD_TINT, {'segs': 14, 'tubes': 6})

    # Ribbed cupola dome + golden finial orb + lightning spire (y=436..498)
    lathe(mb, 0.0, 0.0, [
        (434.0, 42.0, 0.90),
        (440.0, 40.0, 0.98),
        (454.0, 32.0, 1.02),
        (468.0, 18.0, 1.04),
        (476.0,  6.0, 1.06),
    ], 16, 'slate', TEAL_ROOF_TINT, {'seed': seed + 90})
    ball(mb, 0.0, 480.0, 0.0, 7.5, 7.5, 7.5, 'gold', GOLD_TINT, {'sides': 10, 'rings': 6})
    pole(mb, (0.0, 486.0, 0.0), (0.0, 502.0, 0.0), 2.2, 0.9, 'gold', GOLD_TINT, {'sides': 6, 'rings': 1})

    # Timber mooring bollards & coastal grass tufts
    for bx, bz in ((-58.0, 82.0), (58.0, 82.0)):
        pole(mb, (bx, 0.0, bz), (bx, 22.0, bz), 6.2, 5.6, 'timber', TIMBER_DARK_TINT, {'sides': 8, 'rings': 1})
        ball(mb, bx, 23.0, bz, 6.6, 3.8, 6.6, 'timber', TIMBER_TINT, {'sides': 8, 'rings': 4})
    for i in range(5):
        ang = i * (TAU / 5.0) + 1.1
        _base_dressing(mb, math.sin(ang) * 98.0, math.cos(ang) * 98.0,
                       seed + 110 + i * 7, tufts=2, flowers=1)


# =====================================================================
#  5. landmark_fountain  (Tiered carved stone city plaza fountain + clear water)
# =====================================================================
def build_landmark_fountain(mb):
    seed = 7501
    # 2-tier stepped octagonal carved pale-stone plaza plinth (y=0..16)
    lathe(mb, 0.0, 0.0, [
        (0.0,  86.0, 0.88),
        (8.0,  85.0, 0.96),
        (8.5,  79.0, 0.98),
        (16.0, 78.0, 1.02),
    ], 8, 'stone_pale', STONE_PALE_TINT, {'seed': seed + 1})

    # Sculpted octagonal outer basin walls (y=16..54, r=70)
    _oct_ring_blocks(mb, 34.0, 68.0, 34.0, 12.0, 8, 'stone_pale', STONE_PALE_TINT, seed=seed + 10, roundf=0.14)
    # Wide moulded stone coping rim around the main basin
    _oct_ring_blocks(mb, 53.0, 69.0, 7.5, 18.0, 8, 'stone_pale', mul_col(STONE_PALE_TINT, 1.04),
                     seed=seed + 25, roundf=0.18)

    # 8 carved corner pilasters with gold medallions around the octagonal basin
    for i in range(8):
        ang = i * (TAU / 8.0)
        sx, sz = math.sin(ang), math.cos(ang)
        rbox(mb, sx * 73.0, 35.0, sz * 73.0, 13.0, 38.0, 13.0, 'stone',
             vary(STONE_TINT, seed + 40 + i * 9, 0.04), {'ry': ang, 'round': 0.16, 'seg': 1})
        ball(mb, sx * 73.0, 58.0, sz * 73.0, 5.2, 5.2, 5.2, 'gold', GOLD_TINT, {'sides': 8, 'rings': 5})
        # Gold lion-head/rosette medallion on outer panel face
        ang_m = (i + 0.5) * (TAU / 8.0)
        ball(mb, math.sin(ang_m) * 74.5, 36.0, math.cos(ang_m) * 74.5,
             4.2, 4.2, 2.6, 'gold', GOLD_TINT, {'sides': 8, 'rings': 5})

    # Clear turquoise-blue main basin water surface (y=46) + shimmer ripple rings
    disc(mb, 0.0, 46.0, 0.0, 65.0, 'water', WATER_TINT, sides=16)
    for rr in (26.0, 44.0, 56.0):
        ring(mb, 0.0, 46.8, 0.0, rr, 1.1, (0.0, 1.0, 0.0), 'water', (1.0, 1.0, 1.0), {'segs': 20, 'tubes': 5})

    # Fluted central carved stone pedestal rising from the water (y=42..108)
    lathe(mb, 0.0, 0.0, [
        (42.0,  25.0, 0.88),
        (54.0,  21.0, 0.96),
        (68.0,  15.0, 1.00),
        (92.0,  14.0, 1.02),
        (104.0, 20.0, 1.04),
    ], 12, 'stone_pale', STONE_PALE_TINT, {'seed': seed + 60})
    ring(mb, 0.0, 80.0, 0.0, 15.8, 2.4, (0.0, 1.0, 0.0), 'gold', GOLD_TINT, {'segs': 14, 'tubes': 6})

    # Scalloped mid-tier stone bowl (y=102..124, r=40) + brimming clear water
    lathe(mb, 0.0, 0.0, [
        (102.0, 18.0, 0.90),
        (110.0, 34.0, 0.98),
        (118.0, 40.0, 1.04),
        (123.0, 41.0, 1.06),
        (124.0, 36.0, 0.96),
    ], 16, 'stone_pale', STONE_PALE_TINT, {'seed': seed + 70})
    disc(mb, 0.0, 121.0, 0.0, 36.0, 'water', WATER_TINT, sides=16)

    # Upper carved pedestal (y=120..164) + top lotus bowl (r=20)
    lathe(mb, 0.0, 0.0, [
        (120.0, 13.0, 0.92),
        (136.0,  9.5, 1.00),
        (152.0, 10.5, 1.02),
        (160.0, 18.0, 1.05),
        (166.0, 20.0, 1.06),
        (167.0, 16.5, 0.96),
    ], 14, 'stone_pale', STONE_PALE_TINT, {'seed': seed + 80})
    disc(mb, 0.0, 165.0, 0.0, 16.5, 'water', WATER_TINT, sides=12)

    # Gilded sunlit crown & water-spout finial (y=165..202)
    lathe(mb, 0.0, 0.0, [
        (164.0, 8.0, 0.95),
        (178.0, 5.5, 1.02),
        (188.0, 9.0, 1.06),
        (196.0, 4.0, 1.04),
        (202.0, 1.5, 1.00),
    ], 10, 'gold', GOLD_TINT, {'seed': seed + 90})
    ball(mb, 0.0, 188.0, 0.0, 7.5, 7.5, 7.5, 'gold', GOLD_TINT, {'sides': 10, 'rings': 6})

    # Graceful arching clear water-jet streams falling from top->mid and mid->main basins
    for tier_n, r_start, y_start, r_end, y_end, r_jet in (
        (4, 5.0, 188.0, 14.0, 165.0, 1.6),
        (4, 15.0, 163.0, 29.0, 121.0, 2.0),
        (8, 37.0, 120.0, 52.0, 46.5, 2.2),
    ):
        for k in range(tier_n):
            ang = k * (TAU / tier_n) + (0.4 if tier_n == 4 else 0.0)
            sx, sz = math.sin(ang), math.cos(ang)
            steps = 5
            pts = []
            for s in range(steps + 1):
                t = s / steps
                rr = r_start + (r_end - r_start) * t
                yy = y_start + (y_end - y_start) * (t * t) + 7.0 * t * (1.0 - t)
                pts.append((sx * rr, yy, sz * rr))
            for s in range(steps):
                pole(mb, pts[s], pts[s + 1], r_jet, r_jet * 0.92, 'water', (0.92, 1.0, 1.0),
                     {'sides': 6, 'rings': 1, 'caps': False})


LANDMARK_ORDER = [
    'landmark_windmill',
    'landmark_stone_bridge',
    'landmark_abbey_ruin',
    'landmark_lighthouse',
    'landmark_fountain',
]

LANDMARK_BUILDERS = {
    'landmark_windmill': build_landmark_windmill,
    'landmark_stone_bridge': build_landmark_stone_bridge,
    'landmark_abbey_ruin': build_landmark_abbey_ruin,
    'landmark_lighthouse': build_landmark_lighthouse,
    'landmark_fountain': build_landmark_fountain,
}


def parse_args(argv):
    opts = {'only': None, 'previews': None, 'no_export': False, 'size': 640}
    args = argv[argv.index('--') + 1:] if '--' in argv else argv[1:]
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
        elif a == '--size' and i + 1 < len(args):
            opts['size'] = int(args[i + 1])
            i += 1
        i += 1
    return opts


def main():
    import bpy
    opts = parse_args(sys.argv)
    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas_path = os.path.join(ASSET_DIR, 'buildings_atlas.png')
    normal_path = os.path.join(ASSET_DIR, 'buildings_normal.png')
    if not (os.path.exists(atlas_path) and os.path.exists(normal_path)):
        atlas_path, normal_path = write_atlas()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = make_material(bpy, atlas_path, normal_path)
    only = opts['only']
    names = [n for n in LANDMARK_ORDER if not only or n in only]
    previews_dir = opts['previews']
    if previews_dir:
        os.makedirs(previews_dir, exist_ok=True)

    print('=' * 72)
    print('Building %d landmark models -> %s' % (len(names), ASSET_DIR))
    report = []
    for name in names:
        mb = MB()
        LANDMARK_BUILDERS[name](mb)
        meta = dict(getattr(mb, 'meta', {}))
        obj, mesh = create_blender_object(bpy, mb, 'RS_' + name, mat)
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
        print('%-22s verts=%5d tris=%5d  w=%6.1f h=%6.1f d=%6.1f  y[%.1f..%.1f]' % (
            name, len(mb.pos), tri_count, w, h, d, miny, maxy))
        if not opts['no_export']:
            res = export_glb(bpy, obj, mesh, name, ASSET_DIR)
            if res:
                out_path, gltf, bin_data = res
                g2, prims, pos_acc, tri2 = inspect_glb(out_path)
                size_kb = os.path.getsize(out_path) / 1024.0
                print('   glb: %s  %.1f KB  tris=%d' % (os.path.basename(out_path), size_kb, tri2))
                report.append({
                    'name': 'buildings/' + name,
                    'file': name + '.glb',
                    'src': 'tools/blender/rs_world_landmarks.py',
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
                    'authored': {
                        'min': [round(minx, 1), round(miny, 1), round(minz, 1)],
                        'max': [round(maxx, 1), round(maxy, 1), round(maxz, 1)],
                    },
                    'origin': None,
                    'texture': 'assets/models/buildings/buildings_atlas.png',
                    'normalMap': 'assets/models/buildings/buildings_normal.png',
                    'meta': meta,
                })
        if previews_dir:
            render_preview(bpy, mb, name, os.path.join(previews_dir, name + '.png'), opts['size'])
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)

    if report:
        # Merge into assets/models/buildings/manifest.json
        b_manifest_path = os.path.join(ASSET_DIR, 'manifest.json')
        if os.path.exists(b_manifest_path):
            with open(b_manifest_path, 'r') as f:
                bdoc = json.load(f)
        else:
            bdoc = {'generator': 'tools/blender/rs_building_models.py', 'outRoot': 'assets/models/buildings', 'models': [], 'origins': {}}
        by_name = {m['name']: m for m in bdoc.get('models', [])}
        order = [m['name'] for m in bdoc.get('models', [])]
        for entry in report:
            by_name[entry['name']] = entry
            if entry['name'] not in order:
                order.append(entry['name'])
        merged = [by_name[k] for k in order if k in by_name]
        bdoc['models'] = merged
        bdoc['ok'] = len(merged)
        with open(b_manifest_path, 'w') as f:
            json.dump(bdoc, f, indent=2)
            f.write('\n')

        # Also merge into top-level assets/models/manifest.json -> buildings.models
        top_manifest_path = os.path.join(REPO_ROOT, 'assets', 'models', 'manifest.json')
        if os.path.exists(top_manifest_path):
            with open(top_manifest_path, 'r') as f:
                tdoc = json.load(f)
            tb = tdoc.setdefault('buildings', {})
            t_models = tb.get('models', [])
            t_by = {m['name']: m for m in t_models}
            t_order = [m['name'] for m in t_models]
            for entry in report:
                t_by[entry['name']] = entry
                if entry['name'] not in t_order:
                    t_order.append(entry['name'])
            tb['models'] = [t_by[k] for k in t_order if k in t_by]
            tb['ok'] = len(tb['models'])
            with open(top_manifest_path, 'w') as f:
                json.dump(tdoc, f, indent=2)
                f.write('\n')
        print('Updated manifests with %d landmark models.' % len(report))

    print('=' * 72)
    print('done.')


if __name__ == '__main__':
    main()


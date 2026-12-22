#!/usr/bin/env python3
"""
Raidscape home-grown AAA 3D Blender Haven Crossing Hub Town props.

Builds 6 sunlit OSRS fantasy hub-town prop .glb models using the shared
props_atlas.png + props_normal.png PBR pipeline from rs_prop_models.py:
  1. haven_bank_booth.glb   - ornate oak & iron OSRS bank counter w/ barred teller window & gold coin chest
  2. haven_market_stall.glb - striped cloth canopy medieval merchant stall w/ crates, potion bottles & rune trays
  3. haven_smithy_forge.glb - stone chimney forge w/ glowing coal bed, bellows, iron anvil & weapon rack
  4. haven_slayer_post.glb  - carved timber slayer board w/ monster skull trophies & crossed blades
  5. haven_quest_board.glb  - roofed timber notice board w/ pinned parchment scrolls & wax seals
  6. haven_fountain.glb     - carved sandstone town plaza fountain w/ tiered stone basins & shimmering water

Every model is authored grounded cleanly at y = 0 in Three.js / glTF space
(z = 0 in Blender space) with keepOrigin = True.
"""
import math
import os
import sys
import json

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import rs_prop_models as rpm
from rs_prop_models import (
    MB, rbox, rbox1, pole, ball, ring, lathe, disc, rock_blob, tuft,
    mul_col, vary, create_blender_object, make_material, export_glb, inspect_glb,
    REPO_ROOT, ASSET_DIR,
)

TAU = math.tau

# Warm sunlit OSRS palette tints (multiplied against props_atlas.png tiles)
OAK        = (0.98, 0.84, 0.64)
OAK_DARK   = (0.72, 0.56, 0.40)
OAK_PALE   = (1.00, 0.92, 0.76)
STONE_WARM = (1.00, 0.95, 0.84)
SANDSTONE  = (1.00, 0.91, 0.72)
SAND_DARK  = (0.86, 0.74, 0.56)
STONE_COOL = (0.86, 0.88, 0.92)
STONE_DARK = (0.58, 0.60, 0.64)
IRON_DARK  = (0.52, 0.56, 0.62)
IRON_BRIGHT = (0.78, 0.82, 0.88)
STEEL      = (0.88, 0.92, 0.98)
GOLD       = (1.00, 0.88, 0.36)
BRASS      = (0.96, 0.78, 0.34)
CRIMSON    = (0.94, 0.24, 0.22)
CREAM      = (1.00, 0.96, 0.86)
PARCHMENT  = (1.00, 0.93, 0.76)
WAX_RED    = (0.92, 0.16, 0.18)
WAX_GOLD   = (0.98, 0.78, 0.22)
WATER_COL  = (0.48, 0.88, 1.00)
WATER_FOAM = (0.88, 0.98, 1.00)
EMBER_HOT  = (1.00, 0.46, 0.12)
EMBER_CORE = (1.00, 0.86, 0.28)
SLATE_ROOF = (0.48, 0.56, 0.68)
LEATHER    = (0.78, 0.52, 0.32)
BONE       = (0.98, 0.94, 0.84)
BONE_DARK  = (0.78, 0.70, 0.58)
MOSS_COL   = (0.68, 0.90, 0.52)


def _clamp_ground(mb):
    """Ensure model sits cleanly grounded at y = 0 (z = 0 in Blender)."""
    miny = min(p[1] for p in mb.pos)
    if miny < 0.0:
        mb.pos = [(p[0], p[1] - miny, p[2]) for p in mb.pos]


# =====================================================================
#  1. haven_bank_booth.glb
# =====================================================================
def build_haven_bank_booth():
    mb = MB()
    # Stepped ashlar stone plinth (y = 0..8)
    rbox(mb, 0, 4.0, 0, 176, 8.0, 108, 'stone_pale', STONE_WARM, {'round': 0.12, 'seed': 101})
    for sx in (-80, 80):
        for sz in (-46, 46):
            rbox(mb, sx, 4.5, sz, 18, 9.0, 18, 'stone', SAND_DARK, {'round': 0.15, 'seed': 102 + sx + sz})

    # Main ornate oak bank counter body (y = 8..52)
    rbox(mb, -8, 30.0, 6, 138, 44.0, 56, 'wood', OAK, {'round': 0.08, 'seed': 110})
    # Front recessed oak wainscoting panels + brass trim
    for i, px in enumerate((-52, -22, 8, 38)):
        rbox(mb, px, 30.0, 34.5, 24, 30.0, 3.0, 'wood_dark', OAK_DARK, {'round': 0.12, 'seed': 120 + i})
        rbox(mb, px, 30.0, 36.2, 18, 22.0, 2.0, 'wood', OAK_PALE, {'round': 0.14, 'seed': 130 + i})
        # Brass rosette stud in center of each panel
        ball(mb, px, 30.0, 37.6, 2.6, 2.6, 1.4, 'gold', GOLD, {'sides': 8, 'rings': 4})

    # Molded overhanging walnut counter top (y = 52..58)
    rbox(mb, -8, 55.0, 8, 146, 6.0, 66, 'wood_dark', OAK_DARK, {'round': 0.18, 'seed': 140})
    # Brass counter edge rail & pass-through coin tray
    rbox(mb, -8, 58.6, 36.0, 136, 1.8, 3.0, 'gold', BRASS, {'round': 0.2})
    rbox(mb, -8, 58.8, 22.0, 34, 1.6, 16.0, 'gold', GOLD, {'round': 0.18})

    # Four stout turned oak posts supporting the teller cage & awning (y = 8..116)
    for px, pz in ((-74, 32), (58, 32), (-74, -36), (58, -36)):
        rbox(mb, px, 13.0, pz, 14, 10.0, 14, 'iron', IRON_DARK, {'round': 0.16})
        pole(mb, (px, 16.0, pz), (px, 114.0, pz), 5.8, 5.2, 'wood_dark', OAK_DARK, {'sides': 10, 'rings': 6})
        ring(mb, px, 58.0, pz, 6.4, 1.6, (0, 1, 0), 'gold', BRASS, {'segs': 12, 'tubes': 6})
        rbox(mb, px, 114.0, pz, 14, 6.0, 14, 'wood', OAK, {'round': 0.18})

    # Back oak security wall behind teller (y = 8..112)
    rbox(mb, -8, 60.0, -36, 134, 104.0, 10.0, 'wood', OAK_DARK, {'round': 0.06, 'seed': 150})
    # Vault safe door embossed on back wall
    rbox(mb, -8, 56.0, -29.5, 48, 56.0, 4.0, 'iron', IRON_DARK, {'round': 0.10})
    ring(mb, -8, 58.0, -26.5, 11.0, 2.2, (0, 0, 1), 'gold', GOLD, {'segs': 14, 'tubes': 6})
    for a in range(4):
        ang = a * math.pi * 0.5
        pole(mb, (-8, 58.0, -26.5), (-8 + math.cos(ang) * 10.5, 58.0 + math.sin(ang) * 10.5, -26.5),
             1.4, 1.4, 'gold', BRASS, {'sides': 6, 'rings': 1})

    # Ornate wrought-iron barred teller window (y = 58..110, front z = 30)
    rbox(mb, -8, 108.0, 30.0, 128, 5.5, 5.5, 'iron', IRON_DARK, {'round': 0.18})
    rbox(mb, -8, 72.0, 30.0, 128, 3.2, 3.6, 'iron', IRON_DARK, {'round': 0.18})
    for i in range(9):
        bx = -60.0 + i * 13.0
        # Leave central pass-through slot open at bottom (y = 58..72) for middle 3 bars
        y0 = 72.0 if abs(bx + 8.0) < 18.0 else 58.0
        pole(mb, (bx, y0, 30.0), (bx, 108.0, 30.0), 1.8, 1.8, 'iron', IRON_BRIGHT, {'sides': 8, 'rings': 2})
        ball(mb, bx, 90.0, 30.0, 2.5, 2.5, 2.5, 'gold', BRASS, {'sides': 6, 'rings': 4})

    # Gilded OSRS Bank crest medallion at center top of teller window
    disc(mb, -8, 109.0, 34.0, 12.0, 'gold', GOLD, sides=14, normal=(0, 0, 1))
    ring(mb, -8, 109.0, 34.2, 12.0, 2.0, (0, 0, 1), 'gold', BRASS, {'segs': 14, 'tubes': 6})
    rbox(mb, -8, 109.0, 35.6, 5.0, 13.0, 2.0, 'wood_dark', OAK_DARK, {'round': 0.15})

    # Pitched timber & slate canopy roof over bank booth (y = 116..148)
    rbox(mb, -8, 129.0, 19.0, 162, 7.0, 52.0, 'stone_dark', SLATE_ROOF, {'round': 0.10, 'rx': 0.36, 'seed': 160})
    rbox(mb, -8, 129.0, -21.0, 162, 7.0, 52.0, 'stone_dark', SLATE_ROOF, {'round': 0.10, 'rx': -0.36, 'seed': 161})
    # Roof ridge beam & gilded finials
    rbox(mb, -8, 141.0, -1.0, 166, 7.5, 8.5, 'wood_dark', OAK_DARK, {'round': 0.2})
    for fx in (-88, 72):
        ball(mb, fx, 144.0, -1.0, 4.5, 6.5, 4.5, 'gold', GOLD, {'sides': 8, 'rings': 5})
    # Gable pediment boards
    for gx in (-78, 62):
        rbox(mb, gx, 126.0, -1.0, 6.0, 18.0, 68.0, 'wood', OAK, {'round': 0.12})

    # Open leather ledger book & brass inkwell on left counter
    rbox(mb, -48, 60.0, 18.0, 20, 3.0, 15.0, 'leather', LEATHER, {'round': 0.15, 'ry': 0.14})
    rbox(mb, -48, 61.8, 18.0, 17, 1.8, 12.5, 'paint', PARCHMENT, {'round': 0.10, 'ry': 0.14})
    lathe(mb, -31, 14.0, [(58.0, 3.0, 0.8), (62.0, 3.2, 1.0), (65.0, 1.8, 1.0), (67.0, 2.2, 0.9)], 10, 'gold', BRASS)

    # Open iron-banded oak gold coin chest on right plinth (x = 72, z = 14)
    cx, cz = 72.0, 12.0
    rbox(mb, cx, 19.0, cz, 34, 22.0, 26, 'wood', OAK, {'round': 0.10, 'seed': 170})
    for bx in (-13, 0, 13):
        rbox(mb, cx + bx, 19.0, cz, 3.2, 23.0, 27.2, 'iron', IRON_DARK, {'round': 0.15})
    rbox(mb, cx, 23.0, cz + 13.8, 7.0, 8.0, 2.6, 'gold', GOLD, {'round': 0.2})
    # Open curved lid tilted back
    rbox(mb, cx, 35.5, cz - 14.5, 34, 8.0, 24, 'wood_dark', OAK_DARK, {'round': 0.22, 'rx': -1.05, 'seed': 171})
    # Overflowing mound of gleaming gold coins & bullion bars inside chest
    for i in range(14):
        ang = i * 2.399
        rad = 3.0 + (i % 4) * 3.2
        gx = cx + math.cos(ang) * rad * 0.95
        gz = cz + math.sin(ang) * rad * 0.72
        gy = 30.0 + (3 - (i % 4)) * 1.4
        ball(mb, gx, gy, gz, 4.2, 2.8, 4.2, 'gold', GOLD, {'sides': 8, 'rings': 4})
    # Neat gold coin stacks on counter beside tray
    for sx, sz, h in ((22, 16, 8.0), (29, 20, 11.0), (35, 14, 6.5)):
        pole(mb, (sx, 58.0, sz), (sx, 58.0 + h, sz), 3.2, 3.1, 'gold', GOLD, {'sides': 10, 'rings': 2})

    _clamp_ground(mb)
    return mb


# =====================================================================
#  2. haven_market_stall.glb
# =====================================================================
def build_haven_market_stall():
    mb = MB()
    # Four stone corner footings (y = 0..7)
    posts = [(-70, 38), (70, 38), (-70, -40), (70, -40)]
    for i, (px, pz) in enumerate(posts):
        rbox(mb, px, 3.5, pz, 14, 7.0, 14, 'stone', STONE_WARM, {'round': 0.18, 'seed': 200 + i})

    # Four stout chamfered oak posts (front taller than back for sloped canopy)
    for px, pz, h in ((-70, 38, 128), (70, 38, 128), (-70, -40, 108), (70, -40, 108)):
        rbox(mb, px, h * 0.5 + 4.0, pz, 8.5, h, 8.5, 'wood_dark', OAK_DARK, {'round': 0.16})
        # Diagonal knee braces
        dirx = 1 if px < 0 else -1
        pole(mb, (px, h - 18.0, pz), (px + dirx * 20.0, h + 2.0, pz), 3.0, 3.0, 'wood', OAK, {'sides': 6, 'rings': 1})

    # Roof purlins & frame
    rbox(mb, 0, 130.0, 38.0, 152, 6.5, 6.5, 'wood_dark', OAK_DARK, {'round': 0.16})
    rbox(mb, 0, 110.0, -40.0, 152, 6.5, 6.5, 'wood_dark', OAK_DARK, {'round': 0.16})
    for px in (-70, 0, 70):
        pole(mb, (px, 110.0, -44.0), (px, 131.0, 44.0), 3.4, 3.4, 'wood', OAK, {'sides': 8, 'rings': 1})

    # Striped crimson & cream medieval cloth canopy (7 alternating stripes with rippled drape)
    n_stripes = 7
    stripe_w = 158.0 / n_stripes
    for i in range(n_stripes):
        sx = -79.0 + (i + 0.5) * stripe_w
        col = CRIMSON if i % 2 == 0 else CREAM
        # Sloped roof panel
        rbox(mb, sx, 124.5, 0.0, stripe_w + 0.6, 4.8, 96.0, 'cloth', col, {'round': 0.22, 'rx': -0.24, 'seed': 210 + i})
        # Scalloped front hanging valance flap
        rbox(mb, sx, 125.0, 47.0, stripe_w - 1.2, 16.0, 3.2, 'cloth', col, {'round': 0.28, 'rx': 0.08, 'seed': 220 + i})
        # Scalloped back flap
        rbox(mb, sx, 105.0, -47.0, stripe_w - 1.2, 11.0, 3.0, 'cloth', col, {'round': 0.25, 'rx': -0.06})

    # Planked merchant display counter (y = 0..50)
    rbox(mb, 0, 24.0, 14.0, 138, 46.0, 48.0, 'wood', OAK, {'round': 0.08, 'seed': 230})
    # Front decorative vertical slats
    for i in range(8):
        sx = -56.0 + i * 16.0
        rbox(mb, sx, 24.0, 38.5, 11.0, 40.0, 2.5, 'wood_pale', OAK_PALE, {'round': 0.14, 'seed': 235 + i})
    # Counter top planks
    rbox(mb, 0, 49.0, 14.0, 146, 5.5, 56.0, 'wood_dark', OAK_DARK, {'round': 0.14, 'seed': 240})

    # Slatted wooden cargo crates on the ground beside stall
    for cx, cy, cz, sz, ry in ((-50, 15.0, 54.0, 28.0, 0.18), (52, 14.0, 52.0, 26.0, -0.24)):
        rbox(mb, cx, cy, cz, sz, sz, sz, 'wood', OAK, {'round': 0.10, 'ry': ry, 'seed': 250 + int(cx)})
        rbox(mb, cx, cy, cz, sz + 1.5, 4.0, sz + 1.5, 'wood_dark', OAK_DARK, {'round': 0.12, 'ry': ry})
    # Fruit / apples heaped in left crate
    for i in range(7):
        ang = i * 0.9
        rad = 5.5 if i > 0 else 0.0
        ball(mb, -50 + math.cos(ang) * rad, 30.0 + (1.5 if i == 0 else 0.0), 54.0 + math.sin(ang) * rad,
             4.2, 4.0, 4.2, 'paint', CRIMSON if i % 2 == 0 else (0.95, 0.72, 0.20), {'sides': 7, 'rings': 4})

    # Row of 7 lathed glass potion bottles on left half of counter (y = 52..72)
    potions = [
        (-52, 16, (0.96, 0.18, 0.24), 1.05),
        (-40, 22, (0.20, 0.56, 1.00), 0.95),
        (-28, 15, (0.20, 0.88, 0.42), 1.10),
        (-17, 24, (0.98, 0.72, 0.16), 0.90),
        (-46, 4,  (0.76, 0.28, 0.96), 1.00),
        (-33, 3,  (0.24, 0.90, 0.92), 0.92),
        (-21, 5,  (0.96, 0.26, 0.28), 0.88),
    ]
    for bx, bz, pcol, sc in potions:
        lathe(mb, bx, bz, [
            (51.8, 4.2 * sc, 0.85),
            (55.5, 5.2 * sc, 1.00),
            (61.0, 4.4 * sc, 1.00),
            (64.5, 2.1 * sc, 0.95),
            (68.0, 2.4 * sc, 1.00),
        ], 10, 'crystal', pcol)
        # Cork stopper
        pole(mb, (bx, 67.5, bz), (bx, 71.0, bz), 1.7 * sc, 2.0 * sc, 'wood_pale', OAK_PALE, {'sides': 8, 'rings': 1})

    # Angled velvet-lined oak rune tray on right half of counter
    tx, tz = 32.0, 16.0
    rbox(mb, tx, 56.5, tz, 54.0, 5.0, 32.0, 'wood_dark', OAK_DARK, {'round': 0.14, 'rx': 0.22})
    rbox(mb, tx, 58.6, tz + 0.5, 48.0, 2.2, 26.0, 'cloth', (0.48, 0.16, 0.58), {'round': 0.12, 'rx': 0.22})
    # 6 carved rune stones with glowing sigils on tray
    rune_cols = [(0.35, 0.85, 1.0), (1.0, 0.42, 0.18), (0.35, 0.96, 0.52),
                 (1.0, 0.86, 0.28), (0.82, 0.46, 1.0), (0.95, 0.95, 1.0)]
    for idx in range(6):
        col_i = idx % 3
        row_i = idx // 3
        rx_p = tx - 14.0 + col_i * 14.0
        rz_p = tz - 6.0 + row_i * 12.0
        ry_p = 61.5 - row_i * 2.5
        ball(mb, rx_p, ry_p, rz_p, 4.8, 2.2, 4.4, 'stone_pale', STONE_COOL, {'sides': 8, 'rings': 4})
        ball(mb, rx_p, ry_p + 1.8, rz_p, 2.4, 1.0, 2.2, 'crystal', rune_cols[idx], {'sides': 6, 'rings': 3})

    # Brass merchant balance scale at center counter
    pole(mb, (0, 51.8, 2.0), (0, 74.0, 2.0), 1.6, 1.2, 'gold', BRASS, {'sides': 8, 'rings': 2})
    disc(mb, 0, 52.2, 2.0, 5.5, 'gold', BRASS, sides=10)
    pole(mb, (-10.0, 72.5, 2.0), (10.0, 72.5, 2.0), 1.0, 1.0, 'gold', GOLD, {'sides': 6, 'rings': 1})
    for sx in (-9.5, 9.5):
        pole(mb, (sx, 72.5, 2.0), (sx, 62.0, 2.0), 0.5, 0.5, 'iron', IRON_BRIGHT, {'sides': 5, 'rings': 1})
        disc(mb, sx, 61.5, 2.0, 4.8, 'gold', GOLD, sides=10)

    # Hanging iron lantern from front-right post
    pole(mb, (70, 114, 38), (82, 114, 38), 1.4, 1.4, 'iron', IRON_DARK, {'sides': 6, 'rings': 1})
    rbox(mb, 82, 104, 38, 9.0, 12.0, 9.0, 'crystal', EMBER_CORE, {'round': 0.25})
    rbox(mb, 82, 111, 38, 11.0, 3.0, 11.0, 'iron', IRON_DARK, {'round': 0.2})

    _clamp_ground(mb)
    return mb


# =====================================================================
#  3. haven_smithy_forge.glb
# =====================================================================
def build_haven_smithy_forge():
    mb = MB()
    # Stepped ashlar stone hearth base (y = 0..48, centered at x=-14, z=-18)
    hx, hz = -14.0, -18.0
    rbox(mb, hx, 6.0, hz, 102, 12.0, 82, 'stone_dark', STONE_DARK, {'round': 0.10, 'seed': 301})
    rbox(mb, hx, 28.0, hz, 90, 34.0, 72, 'stone', STONE_COOL, {'round': 0.10, 'seed': 302})
    # Hearth stone mantel ledge
    rbox(mb, hx, 47.0, hz + 2.0, 98, 7.0, 78, 'stone_pale', STONE_WARM, {'round': 0.14, 'seed': 303})

    # Firebox stone cheek walls & arched hood (y = 50..96)
    rbox(mb, hx - 34, 70.0, hz - 6, 20, 42.0, 56, 'stone', STONE_COOL, {'round': 0.12, 'seed': 304})
    rbox(mb, hx + 34, 70.0, hz - 6, 20, 42.0, 56, 'stone', STONE_COOL, {'round': 0.12, 'seed': 305})
    rbox(mb, hx, 72.0, hz - 28, 84, 46.0, 16, 'stone_dark', STONE_DARK, {'round': 0.10, 'seed': 306})
    # Sloped stone chimney hood + tapered chimney stack (y = 90..190)
    rbox(mb, hx, 100.0, hz - 12, 82, 24.0, 52, 'stone', STONE_COOL, {'round': 0.14, 'seed': 307})
    rbox(mb, hx, 134.0, hz - 18, 56, 52.0, 44, 'stone', STONE_COOL, {'round': 0.12, 'seed': 308})
    rbox(mb, hx, 170.0, hz - 18, 44, 32.0, 36, 'stone_dark', STONE_DARK, {'round': 0.12, 'seed': 309})
    # Corbelled stone chimney crown cap
    rbox(mb, hx, 187.5, hz - 18, 54, 7.5, 44, 'stone_pale', STONE_WARM, {'round': 0.16, 'seed': 310})
    # Forged iron tension bands around chimney
    for by, bw, bd in ((118, 60, 48), (150, 58, 46), (174, 47, 39)):
        rbox(mb, hx, by, hz - 18, bw, 3.6, bd, 'iron', IRON_DARK, {'round': 0.15})

    # Glowing molten ember & coal bed inside firebox (y = 50..64)
    rbox(mb, hx, 52.0, hz + 6.0, 50, 5.0, 38, 'stone_dark', (0.22, 0.18, 0.18), {'round': 0.2})
    for i in range(16):
        ang = i * 2.399
        rad = 4.0 + (i % 4) * 5.2
        cx = hx + math.cos(ang) * rad * 1.15
        cz = hz + 6.0 + math.sin(ang) * rad * 0.72
        cy = 55.5 + (3 - (i % 4)) * 2.2
        col = EMBER_CORE if i < 5 else EMBER_HOT if i < 11 else (0.55, 0.16, 0.10)
        cell = 'crystal' if i < 11 else 'stone_dark'
        ball(mb, cx, cy, cz, 5.5, 3.8, 5.2, cell, col, {'sides': 7, 'rings': 4})
    # Iron hearth grate bars across front
    for gx in range(-20, 21, 8):
        pole(mb, (hx + gx, 50.5, hz + 24.0), (hx + gx, 62.0, hz + 20.0), 1.3, 1.3, 'iron', IRON_DARK, {'sides': 6, 'rings': 1})

    # Hinged wood-and-leather accordion bellows on left stand (x = -76, z = -4)
    bx, bz = -74.0, -4.0
    # Timber A-frame stand
    for dz in (-14, 14):
        pole(mb, (bx - 12, 0.0, bz + dz), (bx, 42.0, bz + dz * 0.6), 3.4, 3.0, 'wood_dark', OAK_DARK, {'sides': 6, 'rings': 1})
        pole(mb, (bx + 12, 0.0, bz + dz), (bx, 42.0, bz + dz * 0.6), 3.4, 3.0, 'wood_dark', OAK_DARK, {'sides': 6, 'rings': 1})
    rbox(mb, bx, 43.0, bz, 26, 4.5, 24, 'wood', OAK, {'round': 0.15})
    # Bellows boards & leather pleats
    rbox(mb, bx, 47.0, bz, 30, 3.5, 22, 'wood_dark', OAK_DARK, {'round': 0.18})
    rbox(mb, bx - 2, 55.0, bz, 26, 11.0, 19, 'leather', LEATHER, {'round': 0.28, 'rz': 0.18})
    rbox(mb, bx - 2, 62.0, bz, 32, 3.5, 22, 'wood', OAK, {'round': 0.18, 'rz': 0.26})
    # Iron nozzle aimed into hearth
    pole(mb, (bx + 14, 49.0, bz), (hx - 40, 52.0, hz + 4), 4.2, 2.2, 'iron', IRON_BRIGHT, {'sides': 8, 'rings': 2})

    # Heavy horned cast-iron blacksmith anvil on iron-hooped oak stump (x = 28, z = 42)
    ax, az = 28.0, 42.0
    lathe(mb, ax, az, [
        (0.0, 19.5, 0.85), (4.0, 18.0, 0.92), (34.0, 17.5, 1.0), (36.5, 18.2, 0.95)
    ], 12, 'wood', OAK)
    ring(mb, ax, 10.0, az, 18.2, 1.6, (0, 1, 0), 'iron', IRON_DARK, {'segs': 14, 'tubes': 6})
    ring(mb, ax, 28.0, az, 17.8, 1.6, (0, 1, 0), 'iron', IRON_DARK, {'segs': 14, 'tubes': 6})
    # Anvil base, waist, face, and tapered horn
    rbox(mb, ax, 39.5, az, 30, 6.0, 18, 'iron', IRON_DARK, {'round': 0.18})
    rbox(mb, ax, 47.0, az, 18, 12.0, 13, 'iron', IRON_DARK, {'round': 0.16})
    rbox(mb, ax, 56.5, az, 38, 9.0, 16, 'iron', IRON_BRIGHT, {'round': 0.14})
    pole(mb, (ax + 16, 56.5, az), (ax + 34, 58.0, az), 6.2, 1.4, 'iron', STEEL, {'sides': 10, 'rings': 3})
    # Forging hammer resting on anvil
    pole(mb, (ax - 12, 62.5, az + 6), (ax + 8, 62.5, az - 5), 1.5, 1.4, 'wood_pale', OAK_PALE, {'sides': 6, 'rings': 1})
    rbox(mb, ax + 5, 63.0, az - 3, 7.0, 6.0, 11.0, 'iron', IRON_DARK, {'round': 0.18, 'ry': 0.5})

    # Banded oak quenching barrel with water (x = 74, z = 24)
    qx, qz = 74.0, 24.0
    lathe(mb, qx, qz, [
        (0.0, 14.5, 0.85), (18.0, 17.5, 1.0), (38.0, 15.5, 0.95)
    ], 12, 'wood_dark', OAK_DARK)
    ring(mb, qx, 9.0, qz, 16.5, 1.4, (0, 1, 0), 'iron', IRON_DARK, {'segs': 14, 'tubes': 6})
    ring(mb, qx, 29.0, qz, 16.8, 1.4, (0, 1, 0), 'iron', IRON_DARK, {'segs': 14, 'tubes': 6})
    disc(mb, qx, 34.5, qz, 14.2, 'water', WATER_COL, sides=12)

    # Timber weapon rack with forged swords & battleaxe (x = 72, z = -26)
    wx, wz = 72.0, -26.0
    for dx in (-22, 22):
        rbox(mb, wx + dx, 4.0, wz, 10, 8.0, 24, 'wood_dark', OAK_DARK, {'round': 0.16})
        rbox(mb, wx + dx, 40.0, wz, 6.5, 72.0, 7.5, 'wood', OAK, {'round': 0.14})
    rbox(mb, wx, 26.0, wz, 52, 5.5, 6.0, 'wood_dark', OAK_DARK, {'round': 0.15})
    rbox(mb, wx, 64.0, wz, 52, 5.5, 6.0, 'wood_dark', OAK_DARK, {'round': 0.15})
    # Two forged steel swords & one bearded battleaxe leaning on rack
    for sx in (-12, 0):
        pole(mb, (wx + sx, 16.0, wz + 5.0), (wx + sx, 68.0, wz + 2.0), 2.4, 1.2, 'iron', STEEL, {'sides': 6, 'rings': 2})
        rbox(mb, wx + sx, 68.0, wz + 2.0, 12.0, 2.4, 3.0, 'gold', BRASS, {'round': 0.2})
        pole(mb, (wx + sx, 68.0, wz + 2.0), (wx + sx, 80.0, wz + 1.5), 1.4, 1.4, 'leather', LEATHER, {'sides': 6, 'rings': 1})
        ball(mb, wx + sx, 81.0, wz + 1.5, 2.4, 2.4, 2.4, 'gold', GOLD, {'sides': 6, 'rings': 4})
    # Battleaxe
    pole(mb, (wx + 13, 14.0, wz + 5.0), (wx + 13, 82.0, wz + 1.5), 1.8, 1.8, 'wood_dark', OAK_DARK, {'sides': 6, 'rings': 1})
    rbox(mb, wx + 13, 72.0, wz + 2.5, 16.0, 12.0, 3.2, 'iron', STEEL, {'round': 0.25})

    _clamp_ground(mb)
    return mb


# =====================================================================
#  4. haven_slayer_post.glb
# =====================================================================
def build_haven_slayer_post():
    mb = MB()
    # Moss-accented beveled stone plinth (y = 0..10)
    rbox(mb, 0, 5.0, 0, 118, 10.0, 56, 'stone_dark', STONE_DARK, {'round': 0.16, 'seed': 401})
    for rx, rz, rad in ((-52, 22, 7.5), (54, 18, 8.0), (-44, -22, 6.5)):
        rock_blob(mb, rx, 4.5, rz, rad, rad * 0.65, rad * 0.85, STONE_COOL, seed=405 + int(rx))
    tuft(mb, -48, 9.5, 16, h=12.0, col=MOSS_COL, seed=410)
    tuft(mb, 46, 9.5, 14, h=11.0, col=MOSS_COL, seed=411)

    # Twin notched dark-oak vertical posts (x = +-46, y = 10..154)
    for px in (-46, 46):
        rbox(mb, px, 15.0, 0, 14, 10.0, 14, 'iron', IRON_DARK, {'round': 0.18})
        rbox(mb, px, 82.0, 0, 10.5, 138.0, 10.5, 'wood_dark', OAK_DARK, {'round': 0.16, 'seed': 415 + px})
        # Carved iron collars & pointed finials
        rbox(mb, px, 46.0, 0, 12.2, 4.0, 12.2, 'iron', IRON_BRIGHT, {'round': 0.18})
        rbox(mb, px, 136.0, 0, 12.2, 4.0, 12.2, 'iron', IRON_BRIGHT, {'round': 0.18})
        pole(mb, (px, 150.0, 0), (px, 164.0, 0), 5.5, 1.2, 'wood', OAK, {'sides': 8, 'rings': 2})

    # Sloped dark-timber protective hood (y = 148..172)
    rbox(mb, 0, 159.0, 10.0, 118, 6.0, 30.0, 'wood_dark', OAK_DARK, {'round': 0.14, 'rx': 0.42, 'seed': 420})
    rbox(mb, 0, 159.0, -10.0, 118, 6.0, 30.0, 'wood_dark', OAK_DARK, {'round': 0.14, 'rx': -0.42, 'seed': 421})
    rbox(mb, 0, 167.0, 0.0, 122, 6.5, 7.5, 'iron', IRON_DARK, {'round': 0.2})

    # Heavy planked bounty board (y = 44..136)
    rbox(mb, 0, 90.0, 0.0, 86, 90.0, 8.0, 'wood', OAK, {'round': 0.08, 'seed': 425})
    rbox(mb, 0, 136.0, 0.0, 98, 6.5, 12.0, 'wood_dark', OAK_DARK, {'round': 0.14})
    rbox(mb, 0, 44.0, 0.0, 98, 6.5, 12.0, 'wood_dark', OAK_DARK, {'round': 0.14})

    # Pinned monster-hide banner & parchment slayer contracts
    rbox(mb, 0, 74.0, 5.2, 66, 48.0, 2.0, 'leather', LEATHER, {'round': 0.18, 'seed': 430})
    for px, py, pw, ph, rz in (
        (-19, 86, 20, 24, 0.06), (17, 84, 22, 26, -0.08),
        (-14, 58, 22, 18, -0.05), (18, 59, 18, 20, 0.07)
    ):
        rbox(mb, px, py, 6.8, pw, ph, 1.4, 'paint', PARCHMENT, {'round': 0.08, 'rz': rz})
        ball(mb, px, py + ph * 0.36, 7.8, 2.2, 2.2, 1.2, 'paint', WAX_RED, {'sides': 7, 'rings': 3})

    # Twin crossed steel broadswords bolted behind/below skull trophy
    for side in (-1, 1):
        ang = side * 0.68
        # Blade from bottom-opposite up to top-side
        p0 = (-side * 34.0, 86.0, 8.5)
        p1 = (side * 36.0, 140.0, 8.5)
        pole(mb, p0, p1, 3.2, 1.4, 'iron', STEEL, {'sides': 6, 'rings': 2})
        # Crossguard & leather hilt at bottom end
        gx, gy = -side * 31.0, 88.5
        rbox(mb, gx, gy, 9.0, 15.0, 2.8, 3.4, 'gold', BRASS, {'round': 0.2, 'rz': -ang})
        pole(mb, (gx, gy, 9.0), (gx - side * 11.0, gy - 8.5, 9.0), 1.7, 1.6, 'leather', LEATHER, {'sides': 6, 'rings': 1})
        ball(mb, gx - side * 12.0, gy - 9.2, 9.0, 2.8, 2.8, 2.8, 'gold', GOLD, {'sides': 6, 'rings': 4})

    # Sculpted horned monster skull trophy at the crest (y = 114..148, z = 14)
    # Cranium & snout
    ball(mb, 0, 128.0, 14.0, 14.5, 13.0, 12.0, 'stone_pale', BONE, {'sides': 12, 'rings': 7})
    rbox(mb, 0, 118.0, 19.0, 13.0, 11.0, 12.0, 'stone_pale', BONE, {'round': 0.28})
    # Fierce brow ridge
    rbox(mb, 0, 133.5, 22.5, 22.0, 4.2, 5.5, 'stone_pale', BONE_DARK, {'round': 0.25})
    # Glowing crimson eye sockets
    for ex in (-5.6, 5.6):
        ball(mb, ex, 127.5, 23.8, 3.4, 2.8, 2.2, 'crystal', CRIMSON, {'sides': 8, 'rings': 4})
    # Twin sweeping curved monster horns
    for side in (-1, 1):
        pole(mb, (side * 10.0, 134.0, 14.0), (side * 26.0, 144.0, 18.0), 4.6, 3.2, 'stone', BONE_DARK, {'sides': 8, 'rings': 2})
        pole(mb, (side * 26.0, 144.0, 18.0), (side * 34.0, 158.0, 26.0), 3.2, 1.0, 'stone_dark', (0.36, 0.30, 0.26), {'sides': 8, 'rings': 2})

    # Hanging wrought-iron lantern on right post arm
    pole(mb, (46, 122, 0), (62, 122, 0), 1.6, 1.6, 'iron', IRON_DARK, {'sides': 6, 'rings': 1})
    pole(mb, (60, 122, 0), (60, 113, 0), 0.9, 0.9, 'iron', IRON_DARK, {'sides': 6, 'rings': 1})
    rbox(mb, 60, 105, 0, 9.0, 12.0, 9.0, 'crystal', EMBER_HOT, {'round': 0.24})
    rbox(mb, 60, 112, 0, 11.5, 3.0, 11.5, 'iron', IRON_DARK, {'round': 0.2})
    rbox(mb, 60, 98, 0, 10.5, 2.5, 10.5, 'iron', IRON_DARK, {'round': 0.2})

    _clamp_ground(mb)
    return mb


# =====================================================================
#  5. haven_quest_board.glb
# =====================================================================
def build_haven_quest_board():
    mb = MB()
    # Stepped sandstone & cobble curb plinth (y = 0..9)
    rbox(mb, 0, 4.5, 0, 136, 9.0, 62, 'stone_pale', SANDSTONE, {'round': 0.16, 'seed': 501})
    rbox(mb, 0, 9.5, 0, 122, 3.5, 48, 'stone', STONE_WARM, {'round': 0.16, 'seed': 502})

    # Chamfered warm-oak twin posts (x = +-54, y = 10..136) + curved knee braces
    for px in (-54, 54):
        rbox(mb, px, 73.0, 0, 10.5, 126.0, 10.5, 'wood', OAK, {'round': 0.16, 'seed': 505 + px})
        rbox(mb, px, 15.0, 0, 14.0, 9.0, 14.0, 'wood_dark', OAK_DARK, {'round': 0.18})
        dirx = 1 if px < 0 else -1
        pole(mb, (px, 114.0, 0), (px + dirx * 18.0, 134.0, 0), 3.0, 3.0, 'wood_dark', OAK_DARK, {'sides': 6, 'rings': 1})

    # Deep-framed walnut notice board (y = 44..128)
    rbox(mb, 0, 86.0, 0.0, 102, 82.0, 7.0, 'wood_dark', OAK_DARK, {'round': 0.08, 'seed': 510})
    # Inner warm cork/oak backing board (front & back)
    rbox(mb, 0, 86.0, 0.0, 92, 72.0, 8.6, 'wood', OAK_PALE, {'round': 0.06, 'seed': 511})
    # Top & bottom molded frame rails
    rbox(mb, 0, 128.0, 0.0, 114, 7.0, 12.5, 'wood_dark', OAK_DARK, {'round': 0.16})
    rbox(mb, 0, 44.0, 0.0, 114, 7.0, 12.5, 'wood_dark', OAK_DARK, {'round': 0.16})

    # 8 overlapping pinned parchment scrolls, maps & crimson/gold wax seals (front side z > 0)
    notices = [
        (-30, 104, 22, 24,  0.05, WAX_RED),
        (-4,  106, 24, 22, -0.04, WAX_GOLD),
        (26,  102, 22, 26,  0.07, WAX_RED),
        (-28,  72, 24, 22, -0.06, WAX_GOLD),
        (0,    76, 20, 24,  0.03, WAX_RED),
        (27,   70, 22, 20, -0.08, WAX_RED),
        (-12,  58, 16, 14,  0.09, WAX_GOLD),
        (14,   90, 15, 16, -0.05, WAX_RED),
    ]
    for i, (nx, ny, nw, nh, rz, seal_col) in enumerate(notices):
        zoff = 4.9 + (i % 3) * 0.45
        pcol = vary(PARCHMENT, 520 + i, 0.06)
        rbox(mb, nx, ny, zoff, nw, nh, 1.3, 'paint', pcol, {'round': 0.08, 'rz': rz})
        # Curled bottom scroll lip
        pole(mb, (nx - nw * 0.42, ny - nh * 0.46, zoff + 0.9),
             (nx + nw * 0.42, ny - nh * 0.46, zoff + 0.9), 1.1, 1.1, 'paint', pcol, {'sides': 6, 'rings': 1})
        # Bright crimson or gold wax seal
        ball(mb, nx + nw * 0.18, ny - nh * 0.22, zoff + 1.2, 2.8, 2.8, 1.2, 'paint', seal_col, {'sides': 8, 'rings': 3})
        # Iron tack pin at top
        ball(mb, nx, ny + nh * 0.40, zoff + 1.1, 1.3, 1.3, 1.0, 'iron', IRON_BRIGHT, {'sides': 6, 'rings': 3})

    # Also pin 3 scrolls on the back face so it reads nicely from any camera angle
    for i, (nx, ny, nw, nh, rz) in enumerate(((-22, 96, 22, 24, -0.05), (14, 92, 24, 26, 0.06), (-4, 66, 22, 20, 0.04))):
        rbox(mb, nx, ny, -5.1, nw, nh, 1.3, 'paint', PARCHMENT, {'round': 0.08, 'rz': rz})
        ball(mb, nx, ny - nh * 0.2, -6.1, 2.6, 2.6, 1.1, 'paint', WAX_RED if i % 2 == 0 else WAX_GOLD, {'sides': 7, 'rings': 3})

    # Front ledge shelf with brass inkpot, quill & rolled scrolls (y = 42, z = 12)
    rbox(mb, 0, 42.0, 12.0, 96, 4.0, 14.0, 'wood', OAK, {'round': 0.14})
    lathe(mb, -30, 13.0, [(44.0, 2.8, 0.85), (48.0, 3.0, 1.0), (51.0, 1.6, 1.0)], 8, 'gold', BRASS)
    pole(mb, (-30, 50.0, 13.0), (-24, 62.0, 15.0), 0.7, 1.4, 'paint', CREAM, {'sides': 5, 'rings': 1})
    for rz_s, sy in ((11.0, 46.0), (14.5, 46.0), (12.8, 49.0)):
        pole(mb, (18.0, sy, rz_s), (36.0, sy, rz_s), 2.1, 2.1, 'paint', PARCHMENT, {'sides': 8, 'rings': 1})

    # Pitched gabled roof with shingled courses & brass crest finial (y = 132..168)
    rbox(mb, 0, 146.0, 18.0, 142, 6.5, 46.0, 'stone_dark', SLATE_ROOF, {'round': 0.10, 'rx': 0.48, 'seed': 540})
    rbox(mb, 0, 146.0, -18.0, 142, 6.5, 46.0, 'stone_dark', SLATE_ROOF, {'round': 0.10, 'rx': -0.48, 'seed': 541})
    # Ridge beam & brass quest star finial
    rbox(mb, 0, 158.0, 0.0, 146, 6.5, 7.5, 'wood_dark', OAK_DARK, {'round': 0.2})
    pole(mb, (0, 160.0, 0), (0, 170.0, 0), 2.2, 1.4, 'gold', BRASS, {'sides': 8, 'rings': 1})
    ball(mb, 0, 171.0, 0, 4.8, 4.8, 4.8, 'gold', GOLD, {'sides': 8, 'rings': 5})

    _clamp_ground(mb)
    return mb


# =====================================================================
#  6. haven_fountain.glb
# =====================================================================
def build_haven_fountain():
    mb = MB()
    # Broad octagonal stepped sunlit-sandstone plinth (y = 0..14, R = 86..78)
    lathe(mb, 0, 0, [
        (0.0,  86.0, 0.86),
        (6.5,  85.0, 0.96),
        (7.5,  79.0, 0.94),
        (13.5, 78.0, 1.00),
    ], 8, 'stone_pale', SANDSTONE)

    # Sculpted outer sandstone catch-basin wall (y = 13.5..42, R ~ 72)
    lathe(mb, 0, 0, [
        (13.5, 73.0, 0.90),
        (18.0, 71.0, 0.96),
        (35.0, 71.5, 1.00),
        (38.0, 76.5, 1.04),
        (42.5, 76.0, 1.02),
        (43.0, 64.0, 0.96),
        (33.0, 63.0, 0.86),
    ], 8, 'stone_pale', SANDSTONE)

    # 8 carved corner coping piers around the outer basin rim
    for i in range(8):
        ang = i * (TAU / 8.0) + (TAU / 16.0)
        px = math.cos(ang) * 71.5
        pz = math.sin(ang) * 71.5
        rbox(mb, px, 29.0, pz, 13.0, 29.0, 13.0, 'stone', SAND_DARK, {'round': 0.18, 'ry': -ang, 'seed': 600 + i})
        ball(mb, px, 45.0, pz, 5.2, 4.2, 5.2, 'stone_pale', SANDSTONE, {'sides': 8, 'rings': 4})

    # Shimmering turquoise-blue lower water pool (y = 35.5) + concentric foam ripples
    disc(mb, 0, 35.5, 0, 65.0, 'water', WATER_COL, sides=16)
    ring(mb, 0, 36.2, 0, 24.0, 1.2, (0, 1, 0), 'water', WATER_FOAM, {'segs': 20, 'tubes': 5})
    ring(mb, 0, 36.0, 0, 44.0, 1.0, (0, 1, 0), 'water', WATER_FOAM, {'segs': 24, 'tubes': 5})

    # Fluted sandstone central pedestal (y = 14..102)
    lathe(mb, 0, 0, [
        (14.0, 25.0, 0.85),
        (24.0, 22.0, 0.92),
        (38.0, 17.5, 0.98),
        (42.0, 20.0, 1.02),
        (46.0, 15.0, 0.96),
        (82.0, 13.5, 1.00),
        (88.0, 17.0, 1.02),
        (93.0, 14.5, 0.98),
    ], 12, 'stone_pale', SANDSTONE)

    # Scalloped mid-tier stone catch basin (y = 92..114, R ~ 40)
    lathe(mb, 0, 0, [
        (92.0,  15.0, 0.88),
        (98.0,  28.0, 0.95),
        (106.0, 39.5, 1.02),
        (112.0, 42.0, 1.05),
        (113.5, 36.0, 0.96),
        (106.0, 34.0, 0.88),
    ], 16, 'stone_pale', SANDSTONE)
    disc(mb, 0, 109.5, 0, 36.5, 'water', WATER_COL, sides=16)

    # Upper pedestal & lotus bowl (y = 110..154)
    lathe(mb, 0, 0, [
        (108.0, 12.0, 0.92),
        (126.0, 9.0,  0.98),
        (136.0, 12.0, 1.02),
        (143.0, 21.0, 1.04),
        (149.0, 22.5, 1.05),
        (150.0, 18.0, 0.96),
    ], 12, 'stone_pale', SANDSTONE)
    disc(mb, 0, 147.2, 0, 18.5, 'water', WATER_COL, sides=12)

    # Carved sandstone finial spire & sparkling water crown (y = 148..178)
    lathe(mb, 0, 0, [
        (147.0, 7.5, 0.95),
        (156.0, 8.8, 1.02),
        (166.0, 5.5, 1.00),
        (174.0, 2.0, 1.04),
        (177.0, 0.5, 1.05),
    ], 10, 'stone_pale', SANDSTONE)
    ball(mb, 0, 179.0, 0, 3.8, 5.5, 3.8, 'water', WATER_FOAM, {'sides': 8, 'rings': 5})

    # Four bronze lion-head spouts + graceful curving water arcs into lower pool
    for i in range(4):
        ang = i * (TAU / 4.0)
        ca, sa = math.cos(ang), math.sin(ang)
        # Bronze spout protruding from mid-tier rim
        pole(mb, (ca * 36.0, 106.0, sa * 36.0), (ca * 44.5, 104.0, sa * 44.5), 3.0, 2.0, 'gold', BRASS, {'sides': 8, 'rings': 1})
        ball(mb, ca * 39.5, 107.0, sa * 39.5, 3.8, 3.8, 3.8, 'gold', BRASS, {'sides': 7, 'rings': 4})
        # Parabolic water arc from spout (r=44.5, y=104) down to pool (r=54, y=36)
        arc_pts = [
            (ca * 44.5, 104.0, sa * 44.5),
            (ca * 49.5,  92.0, sa * 49.5),
            (ca * 53.0,  72.0, sa * 53.0),
            (ca * 54.5,  52.0, sa * 54.5),
            (ca * 55.0,  36.0, sa * 55.0),
        ]
        for k in range(len(arc_pts) - 1):
            pole(mb, arc_pts[k], arc_pts[k + 1], 1.7, 2.1, 'water', WATER_FOAM, {'sides': 6, 'rings': 1})
        # Splash foam ring where stream hits water
        ring(mb, ca * 55.0, 36.4, sa * 55.0, 5.5, 1.3, (0, 1, 0), 'water', WATER_FOAM, {'segs': 10, 'tubes': 4})

    # Subtle moss tufts tucked at plinth seams
    for i in range(4):
        ang = i * (TAU / 4.0) + 0.4
        tuft(mb, math.cos(ang) * 82.0, 0.5, math.sin(ang) * 82.0, h=11.0, col=MOSS_COL, seed=640 + i)

    _clamp_ground(mb)
    return mb


BUILDERS = [
    ('haven_bank_booth',   build_haven_bank_booth),
    ('haven_market_stall', build_haven_market_stall),
    ('haven_smithy_forge', build_haven_smithy_forge),
    ('haven_slayer_post',  build_haven_slayer_post),
    ('haven_quest_board',  build_haven_quest_board),
    ('haven_fountain',     build_haven_fountain),
]


def update_manifests(entries):
    # 1. Update assets/models/props/manifest.json
    props_mf_path = os.path.join(ASSET_DIR, 'manifest.json')
    if os.path.exists(props_mf_path):
        with open(props_mf_path, 'r') as f:
            pmf = json.load(f)
    else:
        pmf = {'models': []}
    new_names = {e['name'] for e in entries}
    if isinstance(pmf, dict) and 'models' in pmf:
        pmf['models'] = [m for m in pmf['models'] if m.get('name') not in new_names] + entries
        if 'ok' in pmf:
            pmf['ok'] = len(pmf['models'])
    elif isinstance(pmf, list):
        pmf = [m for m in pmf if m.get('name') not in new_names] + entries
    with open(props_mf_path, 'w') as f:
        json.dump(pmf, f, indent=2)
        f.write('\n')

    # 2. Update assets/models/manifest.json
    root_mf_path = os.path.join(REPO_ROOT, 'assets', 'models', 'manifest.json')
    with open(root_mf_path, 'r') as f:
        rmf = json.load(f)
    props_sec = rmf.get('props', {})
    models_list = props_sec.get('models', [])
    models_list = [m for m in models_list if m.get('name') not in new_names] + entries
    props_sec['models'] = models_list
    props_sec['ok'] = len(models_list)
    rmf['props'] = props_sec
    with open(root_mf_path, 'w') as f:
        json.dump(rmf, f, indent=2)
        f.write('\n')
    print('Updated manifests: props.ok =', props_sec['ok'])


def main():
    import bpy
    atlas_path = os.path.join(ASSET_DIR, 'props_atlas.png')
    normal_path = os.path.join(ASSET_DIR, 'props_normal.png')
    if not (os.path.exists(atlas_path) and os.path.exists(normal_path)):
        rpm.write_atlas()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = make_material(bpy, atlas_path, normal_path)
    entries = []
    print('=' * 72)
    print('Building 6 Haven Crossing Hub Town props -> %s' % ASSET_DIR)
    for name, fn in BUILDERS:
        # Clear scene objects between exports so each GLB contains only its model
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        for m in list(bpy.data.meshes):
            bpy.data.meshes.remove(m)

        mb = fn()
        obj, mesh = create_blender_object(bpy, mb, 'RS_' + name, mat)
        xs = [p[0] for p in mb.pos]
        ys = [p[1] for p in mb.pos]
        zs = [p[2] for p in mb.pos]
        minx, maxx = min(xs), max(xs)
        miny, maxy = min(ys), max(ys)
        minz, maxz = min(zs), max(zs)
        cx = (minx + maxx) * 0.5
        cz = (minz + maxz) * 0.5
        res = export_glb(bpy, obj, mesh, name, ASSET_DIR)
        if not res:
            raise RuntimeError('Failed to export ' + name)
        out_path, gltf, bin_data = res
        g2, prims, pos_acc, tri2 = inspect_glb(out_path)
        size_kb = os.path.getsize(out_path) / 1024.0
        print('%-22s verts=%5d tris=%5d  w=%5.1f h=%5.1f d=%5.1f  minY=%4.1f  %.1f KB' % (
            name, len(mb.pos), tri2, maxx - minx, maxy - miny, maxz - minz,
            pos_acc.get('min', [0, 0, 0])[1], size_kb))
        entries.append({
            'name': 'props/' + name,
            'file': name + '.glb',
            'src': 'tools/blender/rs_haven_props.py',
            'dst': os.path.relpath(out_path, REPO_ROOT).replace(os.sep, '/'),
            'bytes': os.path.getsize(out_path),
            'rigged': False,
            'homegrown': True,
            'keepOrigin': True,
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
            'texture': 'assets/models/props/props_atlas.png',
            'normalMap': 'assets/models/props/props_normal.png',
            'meta': {
                'kind': 'haven_hub_prop',
                'bbox_center': [round(cx, 2), round(cz, 2)],
            },
        })
    update_manifests(entries)
    print('=' * 72)


if __name__ == '__main__':
    main()


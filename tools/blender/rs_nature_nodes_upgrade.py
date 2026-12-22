#!/usr/bin/env python3
"""
Raidscape 3D Nature & Gathering Node Upgrade (Blender 5.2.2 LTS).

Builds upgraded & new sunlit OSRS fantasy .glb models in assets/models/nature/:
  Trees:
    - tree_oak.glb       (upgraded: deep gnarled roots, spreading limbs, rich sunlit crown)
    - tree_pine.glb      (upgraded: rugged fluted trunk, 7 sweeping asymmetric needle tiers)
    - tree_willow.glb    (new: weeping shoreline willow with cascading sunlit frond curtains)
    - tree_yew.glb       (new: ancient twisted mahogany-bark yew with dense dark-emerald boughs)
    - tree_magic.glb     (new: twisted silver-ivory arcane tree with glowing blue-gold runic leaves)
  Mineral Ore Veins:
    - ore_iron.glb       (new: jagged granite boulder with gleaming rust-iron/bronze ore seams)
    - ore_mithril.glb    (new: highland slate crag with gleaming royal-cobalt mithril crystals)
    - ore_runite.glb     (new: dark basalt spire rock with glowing cyan-teal runite crystal seams)
  Gathering Props:
    - herb_patch.glb     (new: mossy terracotta mound with sculpted OSRS herb fronds & glowing buds)
    - fishing_pier.glb   (new: weathered sunlit timber pier with pilings, bollards, lantern & tackle)
    - fishing_spot.glb   (new: swirling sunlit water ripples, leaping silver fish, bobber & reeds)

Usage:
    /Users/a.cypert/.local/bin/blender --background --python tools/blender/rs_nature_nodes_upgrade.py
"""
import json
import math
import os
import struct
import sys
import tempfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import numpy as np
import rs_nature_models as rn

TAU = math.tau
REPO_ROOT = rn.REPO_ROOT
ASSET_DIR = rn.ASSET_DIR
ATLAS_PATH = os.path.join(ASSET_DIR, 'nature_atlas.png')
NORMAL_PATH = os.path.join(ASSET_DIR, 'nature_normal.png')

clamp = rn.clamp
lerp = lambda a, b, t: a + (b - a) * t
lerp3 = rn.lerp3
MB = rn.MB
MB.add_v = lambda self, x, y, z, u, v, col: self.vert(x, y, z, (u, v), col)
MB.add_tri = lambda self, a, b, c: self.tri(a, b, c)
def _mb_quad(self, a, b, c, d):
    self.tri(a, b, c)
    self.tri(a, c, d)
MB.add_quad = _mb_quad


def add_blob_w(mb, center, radii, seg_u=12, seg_v=7, cell='stone', seed=1,
               amp=0.14, freq=3.0, col_lo=(0.6, 0.6, 0.6), col_hi=(0.95, 0.95, 0.95),
               flatten_bottom=0.0):
    cx, cy, cz = center
    rx, ry, rz = radii
    crag = max(0.0, (amp - 0.16) * 0.9)
    rn.add_blob(mb, cx, cy, cz, rx, ry, rz, cell, seg_w=seg_u, seg_h=seg_v,
                lump=min(0.24, amp), seed=seed, col_lo=col_lo, col_hi=col_hi, crag=crag)

def add_leaf_w(mb, origin, direction, length=30.0, width=14.0, droop=0.25,
               cell='oak_leaf', col_base=(0.4, 0.65, 0.3), col_tip=(0.8, 0.95, 0.5), seed=1):
    x, y, z = origin
    dx, dy, dz = direction
    horiz = math.hypot(dx, dz) or 1e-6
    heading = math.atan2(dz, dx)
    pitch = math.atan2(dy, horiz)
    rn.add_leaf_card(mb, x, y, z, heading, pitch, length, width, cell, col_base, col_tip,
                     seed=seed, segs=3, bend=droop * length * 0.45, shape='leaf', ridge=0.12)

def add_pine_pad_w(mb, ex, ey, ez, rx, ry, rz, heading, tilt, nlen, cell, cb, ct, seed, tufts=5):
    rn.add_pine_pad(mb, ex, ey, ez, rx, ry, rz, heading, tilt, nlen, cell, cb, ct,
                    seed=seed, pad_seed=seed + 7, rim=9, top=8, under=5)

def make_limb_ret(mb, x0, y0, z0, dx, dy, dz, length, r0, r1, steps=4, sides=8,
                  sag=(0.0, 0.0, 0.0), wiggle=(0.0, 0.0, 0.0), seed=1, cell="bark",
                  col_lo=(0.62, 0.56, 0.44), col_hi=(0.94, 0.88, 0.74)):
    rings = rn.limb_rings(x0, y0, z0, dx, dy, dz, length, r0, r1, steps=steps, sag=sag, wiggle=wiggle)
    rn.add_tube(mb, rings, sides=sides, cell=cell, ridges=4, ridge_amp=0.055, seed=seed,
                col_lo=col_lo, col_hi=col_hi, u_scale=1.6, v_scale=max(1.5, length / 45.0))
    return rings



# =====================================================================
#  Geometry helpers
# =====================================================================
def add_faceted_ore_seam(mb, cx, cy, cz, rx, ry, rz, yaw, pitch, col_lo, col_hi, seed=1, cell='crystal'):
    """Angular metallic/crystal ore nugget protruding cleanly from a rock face."""
    rng = np.random.default_rng(seed)
    cyaw, syaw = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)

    def xform(lx, ly, lz):
        # pitch around X, then yaw around Y
        y1 = ly * cp - lz * sp
        z1 = ly * sp + lz * cp
        x2 = lx * cyaw + z1 * syaw
        z2 = -lx * syaw + z1 * cyaw
        return (cx + x2, cy + y1, cz + z2)

    sides = 6
    rings = [
        (0.0, 0.85, 0.15),
        (0.45, 1.05, 0.55),
        (0.82, 0.62, 0.85),
    ]
    base_v = []
    ring_vs = []
    for t_h, r_mul, c_t in rings:
        row = []
        for j in range(sides):
            a = (j / sides) * TAU + (0.28 if t_h > 0.3 else 0.0)
            jit = 0.86 + 0.28 * float(rng.random())
            lx = math.cos(a) * rx * r_mul * jit
            lz = math.sin(a) * rz * r_mul * jit
            ly = t_h * ry * (0.92 + 0.16 * float(rng.random()))
            px, py, pz = xform(lx, ly, lz)
            col = lerp3(col_lo, col_hi, clamp(c_t + 0.12 * math.cos(a)))
            u, v = rn.cell_uv(cell, j / sides, t_h)
            row.append(mb.add_v(px, py, pz, u, v, col))
        ring_vs.append(row)

    # Tip vertex
    tx, ty, tz = xform(0.0, ry * 1.12, 0.0)
    tu, tv = rn.cell_uv(cell, 0.5, 0.98)
    tip = mb.add_v(tx, ty, tz, tu, tv, col_hi)

    for r_i in range(len(ring_vs) - 1):
        r0, r1 = ring_vs[r_i], ring_vs[r_i + 1]
        for j in range(sides):
            jn = (j + 1) % sides
            mb.add_quad(r0[j], r0[jn], r1[jn], r1[j])
    top_r = ring_vs[-1]
    for j in range(sides):
        jn = (j + 1) % sides
        mb.add_tri(top_r[j], top_r[jn], tip)


def add_leaf_cluster_spray(mb, cx, cy, cz, rx, ry, rz, seed, cell='oak_leaf',
                           col_lo=(0.45, 0.68, 0.30), col_hi=(0.88, 1.0, 0.58),
                           blade_count=10, blade_len=36.0, blade_w=17.0):
    """Organic sculpted foliage cluster: soft displaced core + radiating leaf blades."""
    add_blob_w(
        mb, (cx, cy, cz), (rx, ry, rz),
        seg_u=11, seg_v=7, cell=cell, seed=seed,
        amp=0.22, freq=2.8,
        col_lo=col_lo, col_hi=col_hi,
        flatten_bottom=0.22
    )
    rng = np.random.default_rng(seed + 101)
    for k in range(blade_count):
        ang = (k / blade_count) * TAU + float(rng.uniform(-0.28, 0.28))
        elev = float(rng.uniform(-0.20, 0.58))
        rr = float(rng.uniform(0.55, 0.92))
        bx = cx + math.cos(ang) * rx * rr
        bz = cz + math.sin(ang) * rz * rr
        by = cy + elev * ry * 0.85
        dx = math.cos(ang) * math.cos(elev)
        dz = math.sin(ang) * math.cos(elev)
        dy = math.sin(elev) * 0.65 - 0.12
        t_c = clamp(0.45 + 0.55 * (elev + 0.2))
        add_leaf_w(
            mb, (bx, by, bz), (dx, dy, dz),
            length=blade_len * float(rng.uniform(0.82, 1.18)),
            width=blade_w * float(rng.uniform(0.82, 1.18)),
            droop=0.26, cell=cell,
            col_base=lerp3(col_lo, col_hi, t_c * 0.6),
            col_tip=lerp3(col_lo, col_hi, clamp(t_c + 0.32)),
            seed=seed + k * 13
        )


def add_box_plank(mb, cx, cy, cz, sx, sy, sz, yaw=0.0, pitch=0.0, cell='wood',
                  col_lo=(0.68, 0.54, 0.38), col_hi=(0.94, 0.80, 0.60)):
    """Clean slightly beveled timber plank or beam with proper UVs & shading."""
    cyaw, syaw = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5

    def xf(lx, ly, lz):
        y1 = ly * cp - lz * sp
        z1 = ly * sp + lz * cp
        x2 = lx * cyaw + z1 * syaw
        z2 = -lx * syaw + z1 * cyaw
        return (cx + x2, cy + y1, cz + z2)

    corners = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz),
        (-hx,  hy, -hz), (hx,  hy, -hz), (hx,  hy, hz), (-hx,  hy, hz),
    ]
    pts = [xf(*c) for c in corners]
    faces = [
        ((4, 5, 6, 7), col_hi, (0, 1, 0)),      # top
        ((0, 3, 2, 1), col_lo, (0, -1, 0)),     # bottom
        ((0, 1, 5, 4), lerp3(col_lo, col_hi, 0.55), (0, 0, -1)),
        ((2, 3, 7, 6), lerp3(col_lo, col_hi, 0.55), (0, 0, 1)),
        ((1, 2, 6, 5), lerp3(col_lo, col_hi, 0.45), (1, 0, 0)),
        ((3, 0, 4, 7), lerp3(col_lo, col_hi, 0.45), (-1, 0, 0)),
    ]
    uvs = [(0.05, 0.05), (0.95, 0.05), (0.95, 0.95), (0.05, 0.95)]
    for idx4, col, _n in faces:
        vs = []
        for k, ci in enumerate(idx4):
            u, v = rn.cell_uv(cell, uvs[k][0], uvs[k][1])
            vs.append(mb.add_v(pts[ci][0], pts[ci][1], pts[ci][2], u, v, col))
        mb.add_quad(vs[0], vs[1], vs[2], vs[3])


def add_curved_fish(mb, cx, cy, cz, yaw, length=24.0, height=9.0, arch=10.0,
                    col_belly=(0.86, 0.92, 0.96), col_back=(0.36, 0.62, 0.78),
                    col_fin=(0.56, 0.78, 0.88)):
    """Sculpted leaping trout/salmon silhouette curving out of the water."""
    cyaw, syaw = math.cos(yaw), math.sin(yaw)

    def xf(lx, ly, lz):
        return (cx + lx * cyaw + lz * syaw, cy + ly, cz - lx * syaw + lz * cyaw)

    steps = 7
    sides = 8
    grid = []
    for i in range(steps):
        t = i / (steps - 1)
        lx = (t - 0.5) * length
        ly = math.sin(t * math.pi) * arch
        # tapered fusiform fish profile
        prof = math.sin(t * math.pi) ** 0.72
        if t > 0.78:
            prof = max(prof, (t - 0.78) * 2.2)  # tail flare
        ry = max(1.2, height * 0.55 * prof)
        rz = max(0.8, height * 0.28 * (math.sin(t * math.pi) ** 0.85))
        row = []
        for j in range(sides):
            a = (j / sides) * TAU
            px, py, pz = xf(lx, ly + math.sin(a) * ry, math.cos(a) * rz)
            ct = 0.5 + 0.5 * math.sin(a)
            col = lerp3(col_belly, col_back, ct)
            u, v = rn.cell_uv('crystal', t, j / sides)
            row.append(mb.add_v(px, py, pz, u, v, col))
        grid.append(row)

    for i in range(steps - 1):
        for j in range(sides):
            jn = (j + 1) % sides
            mb.add_quad(grid[i][j], grid[i][jn], grid[i + 1][jn], grid[i + 1][j])

    # Dorsal fin
    f0 = xf(-length * 0.08, arch * 0.92 + height * 0.35, 0.0)
    f1 = xf(length * 0.14, arch * 0.88 + height * 0.25, 0.0)
    f2 = xf(length * 0.06, arch * 1.15 + height * 0.72, 0.0)
    u0, v0 = rn.cell_uv('crystal', 0.2, 0.2)
    u1, v1 = rn.cell_uv('crystal', 0.8, 0.2)
    u2, v2 = rn.cell_uv('crystal', 0.5, 0.9)
    v_a = mb.add_v(*f0, u0, v0, col_fin)
    v_b = mb.add_v(*f1, u1, v1, col_fin)
    v_c = mb.add_v(*f2, u2, v2, col_fin)
    mb.add_tri(v_a, v_b, v_c)
    mb.add_tri(v_c, v_b, v_a)


# =====================================================================
#  1. Upgraded Tree Models (Oak, Pine, Willow, Yew, Magic)
# =====================================================================
def build_tree_oak_upgraded():
    """AAA sunlit OSRS Oak: gnarled roots, forked crooked limbs, layered lush crown."""
    mb = MB()
    trunk_h = 265.0
    base_r = 34.0
    top_r = 16.5
    trunk = rn.trunk_rings(trunk_h, 14.0, -9.0, base_r, top_r, power=1.28, bow=0.42, steps=14, flare=1.48)
    rn.add_tube(
        mb, trunk, sides=16, cell='bark', ridges=7, ridge_amp=0.085, ridge_phase=0.5,
        seed=101, col_lo=(0.56, 0.50, 0.38), col_hi=(0.94, 0.86, 0.72),
        moss_base=0.22, noise=0.042
    )
    rn.add_roots(
        mb, 7, base_r, seed=107, cell='bark', length=1.28,
        col_lo=(0.54, 0.56, 0.40), col_hi=(0.90, 0.84, 0.68), sides=8, ridges=4
    )
    # Moss cushions nestled between roots
    for k in range(4):
        a = k * (TAU / 4.0) + 0.45
        rn.add_moss_cushion(
            mb, math.cos(a) * base_r * 1.15, 7.0, math.sin(a) * base_r * 1.15,
            18.0, 9.0, 15.0, seed=120 + k,
            col_lo=(0.44, 0.66, 0.32), col_hi=(0.74, 0.92, 0.48)
        )

    tx, tz = rn.trunk_axis(trunk, trunk_h * 0.82)
    topx, topz = rn.trunk_axis(trunk, trunk_h)

    # 6 major spreading boughs + secondary forks
    limb_specs = [
        (0.25, 0.64, 155.0, 14.0, 5.0, 215.0),
        (1.30, 0.58, 165.0, 14.5, 5.2, 232.0),
        (2.38, 0.68, 148.0, 13.5, 4.8, 224.0),
        (3.48, 0.54, 170.0, 14.8, 5.2, 238.0),
        (4.55, 0.62, 158.0, 13.8, 4.8, 228.0),
        (5.52, 0.72, 142.0, 12.8, 4.4, 246.0),
    ]
    canopy_centers = []
    for idx, (ang, elev, length, r0, r1, y_start) in enumerate(limb_specs):
        ax, az = rn.trunk_axis(trunk, y_start)
        dx = math.cos(ang) * math.cos(elev)
        dz = math.sin(ang) * math.cos(elev)
        dy = math.sin(elev)
        rings = make_limb_ret(
            mb, ax, y_start, az, dx, dy, dz, length, r0, r1,
            steps=5, sides=9, sag=(0.0, -14.0, 0.0), wiggle=(8.0, 3.2, -4.8),
            seed=140 + idx * 7, cell='bark',
            col_lo=(0.62, 0.56, 0.44), col_hi=(0.94, 0.88, 0.74)
        )
        ex, ey, ez = rings[-1][0], rings[-1][1], rings[-1][2]
        canopy_centers.append((ex, ey + 18.0, ez, 96.0, 68.0, 92.0))
        # Secondary fork off each bough
        mid = rings[2]
        fa = ang + (0.48 if idx % 2 == 0 else -0.48)
        fdx = math.cos(fa) * 0.82
        fdz = math.sin(fa) * 0.82
        frings = make_limb_ret(
            mb, mid[0], mid[1], mid[2], fdx, 0.56, fdz, length * 0.58, r0 * 0.58, r1 * 0.7,
            steps=4, sides=7, sag=(0.0, -8.0, 0.0), wiggle=(5.0, 2.0, -3.0),
            seed=200 + idx * 11, cell='bark',
            col_lo=(0.64, 0.58, 0.45), col_hi=(0.92, 0.86, 0.72)
        )
        canopy_centers.append((frings[-1][0], frings[-1][1] + 12.0, frings[-1][2], 78.0, 56.0, 74.0))

    # Central sunlit crown dome clusters
    canopy_centers.extend([
        (topx, trunk_h + 150.0, topz, 128.0, 88.0, 124.0),
        (topx + 48.0, trunk_h + 215.0, topz - 32.0, 108.0, 78.0, 102.0),
        (topx - 52.0, trunk_h + 205.0, topz + 36.0, 104.0, 74.0, 100.0),
        (topx + 8.0,  trunk_h + 265.0, topz + 6.0,  92.0,  68.0, 88.0),
    ])

    for i, (cx, cy, cz, rx, ry, rz) in enumerate(canopy_centers):
        is_top = cy > 430.0
        cell = 'oak_light' if is_top or (i % 3 == 0) else 'oak_leaf'
        col_lo = (0.40, 0.64, 0.25) if not is_top else (0.52, 0.76, 0.30)
        col_hi = (0.86, 0.98, 0.50) if is_top else (0.76, 0.92, 0.44)
        add_leaf_cluster_spray(
            mb, cx, cy, cz, rx, ry, rz,
            seed=300 + i * 19, cell=cell, col_lo=col_lo, col_hi=col_hi,
            blade_count=8, blade_len=40.0, blade_w=19.0
        )

    return mb, None, {'canopy_y': 396.0, 'canopy_r': 218.0, 'height': 595.0}


def build_tree_pine_upgraded():
    """AAA sunlit OSRS Pine: fluted trunk, sprawling roots, 7 asymmetric sweeping bough tiers."""
    mb = MB()
    trunk_h = 250.0
    base_r = 19.0
    top_r = 4.8
    trunk = rn.trunk_rings(trunk_h, 8.5, -5.0, base_r, top_r, power=1.32, bow=0.38, steps=14, flare=1.45)
    rn.add_tube(
        mb, trunk, sides=15, cell='bark', ridges=7, ridge_amp=0.075, ridge_phase=0.4,
        seed=51, col_lo=(0.54, 0.48, 0.38), col_hi=(0.94, 0.88, 0.74),
        moss_base=0.18, noise=0.035
    )
    rn.add_roots(
        mb, 6, base_r, seed=59, cell='bark', length=1.12,
        col_lo=(0.54, 0.54, 0.40), col_hi=(0.92, 0.86, 0.72), sides=8, ridges=4
    )

    tx, tz = rn.trunk_axis(trunk, trunk_h)
    crown_top = 664.0
    stem_top = crown_top - 18.0
    stem_rings = []
    for i in range(7):
        t = i / 6.0
        y = trunk_h - 6.0 + (stem_top - trunk_h + 6.0) * t
        r = top_r * 0.96 * (1.0 - 0.62 * t) + 0.9
        stem_rings.append((tx + 2.2 * math.sin(t * 2.8) + t * 2.2, y,
                           tz - 1.4 * math.cos(t * 2.4) - t * 1.1, r, t * 1.8))
    rn.add_tube(
        mb, stem_rings, sides=10, cell='bark', ridges=5, ridge_amp=0.05,
        seed=67, col_lo=(0.58, 0.52, 0.40), col_hi=(0.90, 0.84, 0.70),
        u_scale=1.5, v_scale=8.0
    )

    def axis_at(y):
        return rn.trunk_axis(trunk, y) if y <= trunk_h else rn.trunk_axis(stem_rings, y)

    # Lower weathered branch stubs for authentic silhouette
    for i in range(3):
        a = 1.1 + i * 2.15
        sy = 165.0 + i * 32.0
        ax, az = axis_at(sy)
        make_limb_ret(
            mb, ax, sy, az, math.cos(a), -0.18, math.sin(a),
            34.0 + i * 4.0, 4.2, 1.4, steps=3, sides=6,
            sag=(0.0, -5.0, 0.0), wiggle=(2.5, 1.0, -1.5), seed=80 + i, cell='bark',
            col_lo=(0.56, 0.50, 0.38), col_hi=(0.86, 0.80, 0.66)
        )

    # 7 lush asymmetric bough tiers (sweeping outer droop, sunlit upper tufts)
    tiers = [
        {'y': 268.0, 'ring': 42.0, 'count': 6, 'rx': 64.0, 'ry': 17.5, 'rz': 34.0, 'tilt': -0.62, 'needle': 34.0},
        {'y': 328.0, 'ring': 38.0, 'count': 5, 'rx': 58.0, 'ry': 16.5, 'rz': 31.0, 'tilt': -0.58, 'needle': 32.0},
        {'y': 388.0, 'ring': 34.0, 'count': 5, 'rx': 52.0, 'ry': 15.5, 'rz': 29.0, 'tilt': -0.54, 'needle': 30.0},
        {'y': 446.0, 'ring': 30.0, 'count': 5, 'rx': 46.0, 'ry': 15.0, 'rz': 26.0, 'tilt': -0.50, 'needle': 28.0},
        {'y': 504.0, 'ring': 25.0, 'count': 4, 'rx': 40.0, 'ry': 14.0, 'rz': 23.0, 'tilt': -0.46, 'needle': 25.0},
        {'y': 560.0, 'ring': 20.0, 'count': 4, 'rx': 34.0, 'ry': 13.0, 'rz': 20.0, 'tilt': -0.40, 'needle': 22.0},
        {'y': 612.0, 'ring': 14.0, 'count': 3, 'rx': 26.0, 'ry': 12.0, 'rz': 16.0, 'tilt': -0.32, 'needle': 19.0},
    ]
    for ti, td in enumerate(tiers):
        ax, az = axis_at(td['y'])
        phase = ti * 0.78 + 0.3
        for bi in range(td['count']):
            ang = phase + (bi / td['count']) * TAU + 0.18 * math.sin(ti * 3.1 + bi * 1.9)
            r_j = td['ring'] * (0.90 + 0.22 * math.sin(bi * 2.3 + ti))
            ex = ax + math.cos(ang) * r_j
            ez = az + math.sin(ang) * r_j
            ey = td['y'] + 6.0 * math.cos(bi * 1.7 + ti)
            light = (ti >= 4) or (bi % 2 == 0 and ti >= 2)
            cell = 'pine_light' if light else 'pine_dark'
            cb = (0.34, 0.56, 0.30) if not light else (0.44, 0.68, 0.36)
            ct = (0.64, 0.84, 0.48) if not light else (0.76, 0.94, 0.56)
            add_pine_pad_w(
                mb, ex, ey, ez, td['rx'], td['ry'], td['rz'],
                heading=ang, tilt=td['tilt'], nlen=td['needle'],
                cell=cell, cb=cb, ct=ct, seed=500 + ti * 41 + bi * 11,
                tufts=5
            )

    # Crown spire tuft
    sx, sz = axis_at(stem_top)
    add_blob_w(
        mb, (sx, crown_top - 8.0, sz), (24.0, 34.0, 24.0),
        seg_u=9, seg_v=6, cell='pine_light', seed=888,
        amp=0.22, freq=3.2, col_lo=(0.42, 0.66, 0.34), col_hi=(0.78, 0.96, 0.58)
    )
    return mb, None, {'canopy_y': 396.0, 'canopy_r': 118.0, 'height': 690.0}


def build_tree_willow():
    """New OSRS Weeping Willow: leaning gnarled trunk, spreading roots, cascading sunlit fronds."""
    mb = MB()
    trunk_h = 235.0
    base_r = 30.0
    top_r = 14.0
    # Graceful waterside lean
    trunk = rn.trunk_rings(trunk_h, 28.0, -14.0, base_r, top_r, power=1.22, bow=0.52, steps=14, flare=1.52)
    rn.add_tube(
        mb, trunk, sides=15, cell='bark_pale', ridges=8, ridge_amp=0.08, ridge_phase=0.3,
        seed=211, col_lo=(0.56, 0.55, 0.44), col_hi=(0.88, 0.86, 0.72),
        moss_base=0.28, noise=0.04
    )
    rn.add_roots(
        mb, 6, base_r, seed=219, cell='bark_pale', length=1.35,
        col_lo=(0.50, 0.58, 0.40), col_hi=(0.84, 0.82, 0.68), sides=8, ridges=4
    )

    topx, topz = rn.trunk_axis(trunk, trunk_h)
    rng = np.random.default_rng(233)

    # 7 arching umbrella limbs
    canopy_anchors = []
    for i in range(7):
        ang = (i / 7.0) * TAU + 0.25
        y0 = 185.0 + (i % 3) * 18.0
        ax, az = rn.trunk_axis(trunk, y0)
        length = 142.0 + 22.0 * math.sin(i * 1.9)
        rings = make_limb_ret(
            mb, ax, y0, az, math.cos(ang) * 0.82, 0.56, math.sin(ang) * 0.82,
            length, 11.5, 3.8, steps=5, sides=8,
            sag=(0.0, -28.0, 0.0), wiggle=(6.0, 2.4, -3.6), seed=240 + i * 7,
            cell='bark_pale', col_lo=(0.60, 0.58, 0.46), col_hi=(0.88, 0.86, 0.72)
        )
        canopy_anchors.append((rings[-1][0], rings[-1][1], rings[-1][2], ang))
        canopy_anchors.append((rings[3][0], rings[3][1] + 18.0, rings[3][2], ang + 0.3))

    # Sunlit upper willow dome
    dome_pts = [
        (topx, trunk_h + 125.0, topz, 128.0, 74.0, 124.0),
        (topx + 56.0, trunk_h + 102.0, topz - 34.0, 102.0, 62.0, 96.0),
        (topx - 54.0, trunk_h + 98.0,  topz + 40.0, 100.0, 60.0, 94.0),
        (topx + 12.0, trunk_h + 172.0, topz + 8.0,  94.0,  58.0, 90.0),
    ]
    for i, (cx, cy, cz, rx, ry, rz) in enumerate(dome_pts):
        add_blob_w(
            mb, (cx, cy, cz), (rx, ry, rz),
            seg_u=11, seg_v=7, cell='oak_light' if i % 2 == 0 else 'oak_leaf',
            seed=280 + i * 17, amp=0.20, freq=2.6,
            col_lo=(0.48, 0.72, 0.34), col_hi=(0.84, 0.98, 0.54),
            flatten_bottom=0.28
        )

    # Cascading weeping willow frond curtains hanging around the entire umbrella rim!
    curtain_count = 24
    for ci in range(curtain_count):
        ang = (ci / curtain_count) * TAU + float(rng.uniform(-0.08, 0.08))
        rad = float(rng.uniform(118.0, 182.0))
        hx = topx + math.cos(ang) * rad
        hz = topz + math.sin(ang) * rad
        hy = trunk_h + float(rng.uniform(62.0, 125.0))
        drop_len = float(rng.uniform(148.0, 228.0))
        # Keep fronds clear of ground (y >= 26)
        drop_len = min(drop_len, hy - 26.0)
        # Build a curved drooping ribbon-tube of willow foliage
        f_rings = []
        steps = 6
        for s in range(steps):
            t = s / (steps - 1)
            out = math.sin(t * math.pi * 0.65) * 18.0
            sway = math.sin(t * 4.2 + ci) * 5.0
            px = hx + math.cos(ang) * out - math.sin(ang) * sway
            pz = hz + math.sin(ang) * out + math.cos(ang) * sway
            py = hy - drop_len * (t ** 1.08)
            r = lerp(16.0, 4.5, t) * (0.85 + 0.3 * math.sin(t * math.pi))
            f_rings.append((px, py, pz, r, t * 1.2))
        rn.add_tube(
            mb, f_rings, sides=6, cell='oak_light' if ci % 2 == 0 else 'oak_leaf',
            ridges=3, ridge_amp=0.14, seed=350 + ci * 9,
            col_lo=(0.72, 0.92, 0.44), col_hi=(0.48, 0.74, 0.32),
            cap_top=True, cap_bottom=True, noise=0.06, u_scale=1.2, v_scale=3.0
        )

    return mb, None, {'canopy_y': 315.0, 'canopy_r': 205.0, 'height': 505.0}


def build_tree_yew():
    """New OSRS Ancient Yew: massive fluted twisted mahogany trunk, tiered deep-emerald boughs."""
    mb = MB()
    trunk_h = 278.0
    base_r = 42.0
    top_r = 18.5
    trunk = rn.trunk_rings(trunk_h, -10.0, 11.0, base_r, top_r, power=1.35, bow=0.32, steps=15, flare=1.55)
    # Twist the ancient yew trunk strongly
    twisted = [(r[0], r[1], r[2], r[3], (i / 14.0) * 1.85) for i, r in enumerate(trunk)]
    rn.add_tube(
        mb, twisted, sides=16, cell='bark', ridges=9, ridge_amp=0.11, ridge_phase=0.8,
        seed=401, col_lo=(0.46, 0.34, 0.28), col_hi=(0.78, 0.58, 0.46),
        moss_base=0.20, noise=0.045
    )
    rn.add_roots(
        mb, 8, base_r, seed=409, cell='bark', length=1.32,
        col_lo=(0.42, 0.34, 0.26), col_hi=(0.74, 0.56, 0.44), sides=8, ridges=5
    )

    topx, topz = rn.trunk_axis(twisted, trunk_h)
    # Broad horizontal-sweeping ancient yew limbs in two tiers
    clusters = []
    for tier_i, (y_base, elev, count, l_len, r0) in enumerate([
        (218.0, 0.38, 6, 168.0, 15.0),
        (270.0, 0.58, 5, 142.0, 12.5),
    ]):
        for bi in range(count):
            ang = tier_i * 0.62 + (bi / count) * TAU + 0.15 * math.sin(bi * 2.1)
            ax, az = rn.trunk_axis(twisted, y_base)
            rings = make_limb_ret(
                mb, ax, y_base, az, math.cos(ang) * math.cos(elev), math.sin(elev), math.sin(ang) * math.cos(elev),
                l_len, r0, 4.5, steps=5, sides=8,
                sag=(0.0, -16.0, 0.0), wiggle=(7.0, 2.8, -4.2), seed=440 + tier_i * 31 + bi * 7,
                cell='bark', col_lo=(0.48, 0.36, 0.28), col_hi=(0.76, 0.58, 0.46)
            )
            ex, ey, ez = rings[-1][0], rings[-1][1], rings[-1][2]
            clusters.append((ex, ey + 14.0, ez, 96.0 - tier_i * 10.0, 46.0, 92.0 - tier_i * 10.0, tier_i))
            mid = rings[2]
            clusters.append((mid[0], mid[1] + 22.0, mid[2], 74.0, 40.0, 72.0, tier_i))

    # Rich tiered evergreen crown cap
    clusters.extend([
        (topx, trunk_h + 150.0, topz, 134.0, 68.0, 130.0, 1),
        (topx + 42.0, trunk_h + 210.0, topz - 28.0, 108.0, 56.0, 104.0, 2),
        (topx - 44.0, trunk_h + 205.0, topz + 32.0, 104.0, 54.0, 100.0, 2),
        (topx, trunk_h + 265.0, topz, 86.0, 52.0, 84.0, 2),
    ])

    for idx, (cx, cy, cz, rx, ry, rz, t_lvl) in enumerate(clusters):
        cell = 'pine_light' if t_lvl >= 2 else 'pine_dark'
        col_lo = (0.20, 0.44, 0.28) if t_lvl == 0 else (0.26, 0.54, 0.32)
        col_hi = (0.48, 0.78, 0.46) if t_lvl < 2 else (0.60, 0.88, 0.52)
        add_leaf_cluster_spray(
            mb, cx, cy, cz, rx, ry, rz,
            seed=520 + idx * 13, cell=cell, col_lo=col_lo, col_hi=col_hi,
            blade_count=7, blade_len=36.0, blade_w=17.0
        )

    return mb, None, {'canopy_y': 392.0, 'canopy_r': 222.0, 'height': 605.0}


def build_tree_magic():
    """New OSRS Magic Tree: twisted silver-ivory trunk, cerulean foliage & glowing blue-gold runic leaves."""
    mb = MB()
    mb_glow = MB()

    trunk_h = 272.0
    base_r = 33.0
    top_r = 15.0
    trunk = rn.trunk_rings(trunk_h, 16.0, 10.0, base_r, top_r, power=1.26, bow=0.48, steps=15, flare=1.48)
    twisted = [(r[0], r[1], r[2], r[3], (i / 14.0) * 2.3) for i, r in enumerate(trunk)]
    rn.add_tube(
        mb, twisted, sides=16, cell='bark_pale', ridges=8, ridge_amp=0.095, ridge_phase=0.6,
        seed=601, col_lo=(0.64, 0.70, 0.80), col_hi=(0.96, 0.98, 1.00),
        moss_base=0.0, noise=0.038
    )
    rn.add_roots(
        mb, 7, base_r, seed=609, cell='bark_pale', length=1.30,
        col_lo=(0.58, 0.66, 0.78), col_hi=(0.94, 0.96, 1.00), sides=8, ridges=4
    )

    # Glowing cyan-gold rune veins spiralling up the trunk
    for vi in range(3):
        v_rings = []
        for s in range(9):
            t = s / 8.0
            y = 24.0 + t * (trunk_h - 40.0)
            ax, az = rn.trunk_axis(twisted, y)
            tr = rn.trunk_radius(twisted, y) + 1.8
            a = vi * (TAU / 3.0) + t * 3.4
            v_rings.append((ax + math.cos(a) * tr, y, az + math.sin(a) * tr, lerp(3.4, 1.8, t), 0.0))
        rn.add_tube(
            mb_glow, v_rings, sides=5, cell='crystal', ridges=0,
            seed=620 + vi, col_lo=(0.35, 0.78, 1.0), col_hi=(1.0, 0.90, 0.45),
            cap_top=True, cap_bottom=True, noise=0.0
        )

    topx, topz = rn.trunk_axis(twisted, trunk_h)
    canopy_pts = []
    for bi in range(6):
        ang = (bi / 6.0) * TAU + 0.35
        y0 = 212.0 + (bi % 2) * 24.0
        ax, az = rn.trunk_axis(twisted, y0)
        rings = make_limb_ret(
            mb, ax, y0, az, math.cos(ang) * 0.78, 0.62, math.sin(ang) * 0.78,
            152.0, 13.0, 4.4, steps=5, sides=8,
            sag=(0.0, -10.0, 0.0), wiggle=(9.0, 3.6, -5.4), seed=640 + bi * 7,
            cell='bark_pale', col_lo=(0.68, 0.74, 0.84), col_hi=(0.96, 0.98, 1.0)
        )
        canopy_pts.append((rings[-1][0], rings[-1][1] + 18.0, rings[-1][2], 94.0, 64.0, 90.0))

    canopy_pts.extend([
        (topx, trunk_h + 150.0, topz, 126.0, 82.0, 122.0),
        (topx + 48.0, trunk_h + 215.0, topz - 30.0, 102.0, 70.0, 98.0),
        (topx - 46.0, trunk_h + 208.0, topz + 34.0, 98.0, 68.0, 96.0),
        (topx, trunk_h + 268.0, topz, 86.0, 62.0, 84.0),
    ])

    # Luminous cerulean-sapphire foliage clusters
    for idx, (cx, cy, cz, rx, ry, rz) in enumerate(canopy_pts):
        add_leaf_cluster_spray(
            mb, cx, cy, cz, rx, ry, rz,
            seed=680 + idx * 17, cell='oak_light',
            col_lo=(0.24, 0.56, 0.86), col_hi=(0.56, 0.88, 1.0),
            blade_count=7, blade_len=38.0, blade_w=18.0
        )

    # Glowing blue-gold runic leaves & floating arcane motes on the emissive slot!
    rng = np.random.default_rng(711)
    for k in range(32):
        ang = (k / 32.0) * TAU + float(rng.uniform(-0.18, 0.18))
        elev = float(rng.uniform(-0.15, 0.82))
        rad = float(rng.uniform(105.0, 215.0)) * (1.0 - 0.35 * max(0.0, elev))
        lx = topx + math.cos(ang) * rad
        lz = topz + math.sin(ang) * rad
        ly = trunk_h + 95.0 + elev * 215.0
        is_gold = (k % 3 == 0)
        cb = (0.98, 0.80, 0.28) if is_gold else (0.38, 0.86, 1.0)
        ct = (1.00, 0.96, 0.68) if is_gold else (0.76, 0.98, 1.0)
        add_leaf_w(
            mb_glow, (lx, ly, lz),
            (math.cos(ang), 0.35, math.sin(ang)),
            length=float(rng.uniform(26.0, 42.0)),
            width=float(rng.uniform(13.0, 20.0)),
            droop=0.14, cell='crystal', col_base=cb, col_tip=ct, seed=720 + k
        )

    # 10 floating golden-cyan arcane star motes around crown
    for m in range(10):
        a = (m / 10.0) * TAU + 0.2
        r = 175.0 + 45.0 * (m % 2)
        y = 310.0 + (m % 4) * 65.0
        add_faceted_ore_seam(
            mb_glow, topx + math.cos(a) * r, y, topz + math.sin(a) * r,
            6.5, 11.0, 6.5, a, 0.2,
            (0.45, 0.88, 1.0) if m % 2 else (1.0, 0.84, 0.32),
            (1.0, 0.98, 0.82), seed=790 + m
        )

    return mb, mb_glow, {'canopy_y': 396.0, 'canopy_r': 224.0, 'height': 602.0}


# =====================================================================
#  2. Mineral Ore Veins (Iron, Mithril, Runite)
# =====================================================================
def _build_ore_vein(rock_lo, rock_hi, ore_lo, ore_hi, seed, rock_scale=1.0, spire=False):
    """Jagged rock base with chiseled strata & gleaming embedded metallic/crystal ore seams."""
    mb = MB()
    mb_glow = MB()
    rng = np.random.default_rng(seed)

    # Main central jagged rock mass
    add_blob_w(
        mb, (0.0, 19.0 * rock_scale, 0.0), (29.0 * rock_scale, 24.0 * rock_scale, 26.0 * rock_scale),
        seg_u=11, seg_v=8, cell='stone', seed=seed,
        amp=0.26, freq=3.4, col_lo=rock_lo, col_hi=rock_hi,
        flatten_bottom=0.58
    )
    # Secondary flanking rock crags
    crags = [
        (-16.0, 12.0, 12.0, 17.0, 16.0, 15.0),
        (17.0,  13.0, -10.0, 18.0, 18.0, 16.0),
        (4.0,   11.0, 17.0, 15.0, 14.0, 14.0),
        (-12.0, 10.0, -16.0, 14.0, 13.0, 14.0),
    ]
    if spire:
        crags.append((2.0, 29.0, -2.0, 14.0, 22.0, 13.0))

    for i, (x, y, z, rx, ry, rz) in enumerate(crags):
        add_blob_w(
            mb, (x * rock_scale, y * rock_scale, z * rock_scale),
            (rx * rock_scale, ry * rock_scale, rz * rock_scale),
            seg_u=9, seg_v=6, cell='stone', seed=seed + 17 + i * 11,
            amp=0.28, freq=3.6, col_lo=rock_lo, col_hi=rock_hi,
            flatten_bottom=0.62
        )

    # Scattered base rubble pebbles
    for p in range(6):
        a = (p / 6.0) * TAU + float(rng.uniform(-0.2, 0.2))
        d = float(rng.uniform(26.0, 35.0)) * rock_scale
        add_blob_w(
            mb, (math.cos(a) * d, 3.5, math.sin(a) * d),
            (6.5, 4.2, 5.8), seg_u=7, seg_v=5, cell='pebble',
            seed=seed + 90 + p, amp=0.22, freq=3.0,
            col_lo=rock_lo, col_hi=rock_hi, flatten_bottom=0.55
        )

    # Embedded gleaming ore seams & crystal/metallic clusters on every side + crown
    seam_specs = [
        (0.0,   32.0,  2.0,  9.5, 18.0, 8.5, 0.3,  0.14),
        (14.0,  24.0,  11.0, 8.0, 15.0, 7.5, 0.9,  0.52),
        (-15.0, 23.0,  10.0, 8.2, 14.5, 7.4, -1.1, 0.50),
        (13.0,  21.0, -13.0, 7.8, 14.0, 7.2, 2.3,  0.54),
        (-13.0, 22.0, -12.0, 7.5, 13.5, 7.0, -2.2, 0.48),
        (22.0,  14.0,  2.0,  6.5, 11.5, 6.2, 1.5,  0.72),
        (-21.0, 15.0, -3.0,  6.8, 11.5, 6.0, -1.6, 0.70),
        (2.0,   16.0,  22.0, 6.8, 11.0, 6.2, 0.1,  0.74),
        (-3.0,  15.0, -21.0, 6.5, 11.0, 6.0, 3.0,  0.72),
    ]
    for si, (sx, sy, sz, rx, ry, rz, yaw, pitch) in enumerate(seam_specs):
        add_faceted_ore_seam(
            mb_glow, sx * rock_scale, sy * rock_scale, sz * rock_scale,
            rx * rock_scale, ry * rock_scale, rz * rock_scale,
            yaw, pitch, ore_lo, ore_hi, seed=seed + 200 + si * 13, cell='crystal'
        )

    return mb, mb_glow, {'kind': 'node', 'node': 'ore'}


def build_ore_iron():
    return _build_ore_vein(
        rock_lo=(0.48, 0.46, 0.44), rock_hi=(0.76, 0.74, 0.70),
        ore_lo=(0.64, 0.34, 0.18), ore_hi=(0.96, 0.68, 0.42),
        seed=801, rock_scale=1.0, spire=False
    )


def build_ore_mithril():
    return _build_ore_vein(
        rock_lo=(0.42, 0.46, 0.52), rock_hi=(0.70, 0.75, 0.82),
        ore_lo=(0.24, 0.42, 0.86), ore_hi=(0.56, 0.80, 1.00),
        seed=821, rock_scale=1.05, spire=False
    )


def build_ore_runite():
    return _build_ore_vein(
        rock_lo=(0.30, 0.36, 0.40), rock_hi=(0.54, 0.62, 0.68),
        ore_lo=(0.14, 0.76, 0.78), ore_hi=(0.54, 1.00, 0.98),
        seed=841, rock_scale=1.10, spire=True
    )


# =====================================================================
#  3. Gathering Props (Herb Patch, Fishing Pier, Fishing Spot)
# =====================================================================
def build_herb_patch():
    """Lush OSRS Herb Patch: terracotta/mossy earth mound, sculpted leafy herbs & glowing buds."""
    mb = MB()
    mb_glow = MB()
    rng = np.random.default_rng(901)

    # Terracotta earth mound
    add_blob_w(
        mb, (0.0, 5.5, 0.0), (26.0, 8.5, 25.0),
        seg_u=14, seg_v=7, cell='bark', seed=901,
        amp=0.14, freq=3.0,
        col_lo=(0.52, 0.34, 0.22), col_hi=(0.76, 0.52, 0.34),
        flatten_bottom=0.68
    )
    # Lush mossy collar & rim stones
    for m in range(6):
        a = (m / 6.0) * TAU + 0.3
        rn.add_moss_cushion(
            mb, math.cos(a) * 19.5, 5.0, math.sin(a) * 18.5,
            10.5, 5.5, 9.0, seed=910 + m,
            col_lo=(0.36, 0.62, 0.28), col_hi=(0.68, 0.90, 0.44)
        )
    for p in range(8):
        a = (p / 8.0) * TAU + 0.1
        add_blob_w(
            mb, (math.cos(a) * 25.5, 3.0, math.sin(a) * 24.5),
            (5.5, 3.6, 5.0), seg_u=7, seg_v=5, cell='pebble',
            seed=930 + p, amp=0.2, freq=2.8,
            col_lo=(0.56, 0.54, 0.50), col_hi=(0.82, 0.80, 0.74), flatten_bottom=0.55
        )

    # 3 rings of sculpted arching herb fronds (broad emerald & chartreuse OSRS herb leaves)
    frond_rings = [
        (9, 13.0, 10.0, 30.0, 12.0, 0.45),
        (7,  7.0, 13.0, 34.0, 13.5, 0.72),
        (5,  2.5, 16.0, 32.0, 11.5, 1.05),
    ]
    for ri, (cnt, rad, y0, flen, fw, elev) in enumerate(frond_rings):
        for k in range(cnt):
            a = ri * 0.55 + (k / cnt) * TAU + float(rng.uniform(-0.14, 0.14))
            bx = math.cos(a) * rad
            bz = math.sin(a) * rad
            dx = math.cos(a) * math.cos(elev)
            dz = math.sin(a) * math.cos(elev)
            dy = math.sin(elev)
            add_leaf_w(
                mb, (bx, y0, bz), (dx, dy, dz),
                length=flen * float(rng.uniform(0.88, 1.15)),
                width=fw * float(rng.uniform(0.88, 1.14)),
                droop=0.42 - ri * 0.08,
                cell='oak_light' if ri > 0 else 'oak_leaf',
                col_base=(0.24, 0.58, 0.24),
                col_tip=(0.66, 0.96, 0.42) if ri > 0 else (0.50, 0.86, 0.36),
                seed=950 + ri * 31 + k * 7
            )

    # Curving flower stems + glowing golden-emerald herb buds on emissive slot
    for b in range(7):
        a = (b / 7.0) * TAU + 0.2
        r = 6.0 + (b % 3) * 4.5
        h = 34.0 + (b % 3) * 7.0
        sx, sz = math.cos(a) * r, math.sin(a) * r
        s_rings = [
            (sx * 0.6, 10.0, sz * 0.6, 1.8, 0.0),
            (sx * 0.9, h * 0.55, sz * 0.9, 1.4, 0.0),
            (sx * 1.15, h, sz * 1.15, 1.1, 0.0),
        ]
        rn.add_tube(
            mb, s_rings, sides=5, cell='grass', ridges=0, seed=980 + b,
            col_lo=(0.30, 0.66, 0.26), col_hi=(0.64, 0.92, 0.42)
        )
        add_faceted_ore_seam(
            mb_glow, sx * 1.15, h - 1.0, sz * 1.15,
            4.2, 6.8, 4.2, a, 0.15,
            (0.45, 0.96, 0.52) if b % 2 == 0 else (0.98, 0.88, 0.34),
            (0.96, 1.00, 0.78), seed=990 + b
        )

    return mb, mb_glow, {'kind': 'node', 'node': 'herb'}


def build_fishing_pier():
    """Sunlit OSRS Fishing Pier: weathered planks, pilings, rope bollards, glowing lantern & tackle."""
    mb = MB()
    mb_glow = MB()

    deck_y = 28.0
    pier_len = 160.0
    pier_w = 58.0

    # Two sturdy longitudinal stringer beams under the deck
    for sz in (-19.0, 19.0):
        add_box_plank(
            mb, 0.0, deck_y - 4.5, sz, pier_len - 4.0, 6.5, 6.5,
            cell='wood', col_lo=(0.48, 0.36, 0.24), col_hi=(0.72, 0.56, 0.38)
        )

    # 15 individual slightly varied weathered timber deck planks
    plank_count = 15
    step_x = pier_len / plank_count
    for i in range(plank_count):
        px = -pier_len * 0.5 + (i + 0.5) * step_x
        jit_y = 0.45 * math.sin(i * 2.1)
        jit_w = pier_w + 2.4 * math.cos(i * 1.7)
        tone = 0.88 + 0.14 * math.sin(i * 1.3)
        add_box_plank(
            mb, px, deck_y + jit_y, 0.0, step_x - 1.6, 3.8, jit_w,
            yaw=0.015 * math.sin(i * 2.7), cell='wood',
            col_lo=(0.56 * tone, 0.44 * tone, 0.30 * tone),
            col_hi=(0.86 * tone, 0.72 * tone, 0.52 * tone)
        )

    # 8 round timber pilings grounded at y=0 (extending above deck as mooring bollards)
    piling_xs = (-70.0, -24.0, 22.0, 68.0)
    for pi, px in enumerate(piling_xs):
        for side_i, pz in enumerate((-25.0, 25.0)):
            top_h = deck_y + (18.0 if pi in (0, 3) else 4.0)
            p_rings = [
                (px, 0.0, pz, 5.4, 0.0),
                (px, deck_y * 0.5, pz, 5.0, 0.2),
                (px, top_h, pz, 4.6, 0.4),
            ]
            rn.add_tube(
                mb, p_rings, sides=9, cell='bark', ridges=4, ridge_amp=0.04,
                seed=1020 + pi * 7 + side_i,
                col_lo=(0.44, 0.34, 0.24), col_hi=(0.76, 0.62, 0.44)
            )
            # Coiled rope wrap on outer bollards
            if pi == 3:
                for rw in range(3):
                    ry = deck_y + 7.0 + rw * 2.6
                    add_blob_w(
                        mb, (px, ry, pz), (5.8, 1.4, 5.8),
                        seg_u=10, seg_v=4, cell='reed', seed=1050 + side_i * 5 + rw,
                        amp=0.05, freq=2.0,
                        col_lo=(0.76, 0.66, 0.44), col_hi=(0.94, 0.86, 0.62)
                    )

    # Lantern post on front-right corner piling (px=68, pz=-25)
    lx, lz = 68.0, -25.0
    post_rings = [
        (lx, deck_y + 14.0, lz, 3.6, 0.0),
        (lx, deck_y + 52.0, lz, 2.8, 0.0),
        (lx, deck_y + 74.0, lz, 2.4, 0.0),
    ]
    rn.add_tube(
        mb, post_rings, sides=8, cell='wood', ridges=0, seed=1070,
        col_lo=(0.46, 0.36, 0.26), col_hi=(0.74, 0.60, 0.42)
    )
    # Crossbar arm
    add_box_plank(
        mb, lx - 8.0, deck_y + 70.0, lz, 20.0, 3.2, 3.2,
        cell='wood', col_lo=(0.46, 0.36, 0.26), col_hi=(0.72, 0.58, 0.40)
    )
    # Lantern cap + glowing amber pane core
    add_box_plank(
        mb, lx - 15.0, deck_y + 66.0, lz, 9.5, 2.5, 9.5,
        cell='stone', col_lo=(0.28, 0.28, 0.30), col_hi=(0.44, 0.44, 0.48)
    )
    add_box_plank(
        mb_glow, lx - 15.0, deck_y + 59.5, lz, 7.2, 10.0, 7.2,
        cell='crystal', col_lo=(1.0, 0.78, 0.32), col_hi=(1.0, 0.96, 0.68)
    )

    # Wicker tackle basket & fishing rod resting on the pier
    add_blob_w(
        mb, (44.0, deck_y + 8.0, 13.0), (9.5, 7.5, 8.5),
        seg_u=10, seg_v=6, cell='reed', seed=1085,
        amp=0.08, freq=3.0, col_lo=(0.66, 0.52, 0.30), col_hi=(0.90, 0.76, 0.48),
        flatten_bottom=0.55
    )
    rod_rings = [
        (36.0, deck_y + 4.0, 18.0, 1.4, 0.0),
        (56.0, deck_y + 18.0, 22.0, 1.0, 0.0),
        (78.0, deck_y + 32.0, 26.0, 0.6, 0.0),
    ]
    rn.add_tube(
        mb, rod_rings, sides=6, cell='wood', ridges=0, seed=1090,
        col_lo=(0.56, 0.42, 0.24), col_hi=(0.82, 0.66, 0.40)
    )

    return mb, mb_glow, {'kind': 'prop', 'footprint': [160, 58]}


def build_fishing_spot():
    """Sunlit OSRS Fishing Spot: concentric water ripples, leaping silver fish, bobber & reeds."""
    mb = MB()
    mb_glow = MB()

    # Concentric sculpted water ripple rings grounded at y=0.5..4.5
    for ri, (rad, tube_r, y_h, col_lo, col_hi) in enumerate([
        (26.0, 2.2, 2.2, (0.28, 0.72, 0.86), (0.78, 0.96, 1.00)),
        (16.5, 2.4, 3.0, (0.36, 0.80, 0.92), (0.88, 0.98, 1.00)),
        (8.0,  2.2, 3.6, (0.50, 0.88, 0.96), (0.94, 1.00, 1.00)),
    ]):
        seg = 22
        r_pts = []
        for s in range(seg + 1):
            a = (s / seg) * TAU
            wob = 1.0 + 0.07 * math.sin(a * 4.0 + ri * 1.4)
            r_pts.append((math.cos(a) * rad * wob, y_h + 0.6 * math.sin(a * 3.0), math.sin(a) * rad * wob, tube_r, 0.0))
        rn.add_tube(
            mb_glow if ri == 2 else mb, r_pts, sides=6, cell='crystal', ridges=0,
            seed=1100 + ri, col_lo=col_lo, col_hi=col_hi,
            cap_top=False, cap_bottom=False, noise=0.04
        )

    # 3 leaping sculpted silver-blue fish arcing around the splash
    fish_specs = [
        (0.0,   12.0,  3.0,  0.4,  25.0, 9.5, 13.0),
        (-10.0,  9.5, -9.0,  2.5,  21.0, 8.2, 10.5),
        (11.0,   8.5, -7.0, -1.8,  19.0, 7.6,  9.5),
    ]
    for fx, fy, fz, fyaw, flen, fh, farch in fish_specs:
        add_curved_fish(mb, fx, fy, fz, fyaw, length=flen, height=fh, arch=farch)

    # Painted red-and-ivory wooden bobber float + tip
    add_blob_w(
        mb, (-3.0, 6.5, 14.0), (4.6, 5.2, 4.6),
        seg_u=10, seg_v=7, cell='petal', seed=1140,
        amp=0.04, freq=2.0, col_lo=(0.94, 0.94, 0.90), col_hi=(0.94, 0.24, 0.20)
    )
    bob_stem = [(-3.0, 10.5, 14.0, 1.0, 0.0), (-3.0, 18.0, 14.0, 0.7, 0.0)]
    rn.add_tube(mb, bob_stem, sides=6, cell='wood', ridges=0, seed=1145,
                col_lo=(0.92, 0.90, 0.84), col_hi=(0.98, 0.30, 0.22))

    # Splash droplets (luminous sunlit water beads)
    for d in range(8):
        a = (d / 8.0) * TAU + 0.3
        r = 6.0 + (d % 3) * 5.0
        y = 11.0 + (d % 3) * 6.5
        add_blob_w(
            mb_glow, (math.cos(a) * r, y, math.sin(a) * r),
            (2.2, 3.0, 2.2), seg_u=6, seg_v=4, cell='crystal',
            seed=1160 + d, amp=0.1, freq=2.0,
            col_lo=(0.66, 0.94, 1.0), col_hi=(0.96, 1.0, 1.0)
        )

    # Small shoreline reed cluster on one edge
    for k in range(4):
        a = 2.3 + k * 0.22
        rx, rz = math.cos(a) * 24.0, math.sin(a) * 24.0
        rh = 22.0 + (k % 2) * 8.0
        reed_r = [
            (rx, 0.0, rz, 1.5, 0.0),
            (rx + math.cos(a) * 2.5, rh * 0.55, rz + math.sin(a) * 2.5, 1.1, 0.0),
            (rx + math.cos(a) * 5.0, rh, rz + math.sin(a) * 5.0, 0.7, 0.0),
        ]
        rn.add_tube(mb, reed_r, sides=5, cell='reed', ridges=0, seed=1180 + k,
                    col_lo=(0.30, 0.58, 0.26), col_hi=(0.64, 0.88, 0.42))

    return mb, mb_glow, {'kind': 'node', 'node': 'fish'}


# =====================================================================
#  Multi-material Blender object creation & GLB export
# =====================================================================
def ground_mb_pair(mb, mb_glow):
    """Ensure combined geometry is grounded cleanly at y = 0 (glTF Y-up / Blender Z=0)."""
    min_y = min(p[1] for p in mb.pos)
    if mb_glow and mb_glow.pos:
        min_y = min(min_y, min(p[1] for p in mb_glow.pos))
    if abs(min_y) > 0.05:
        dy = -min_y
        mb.pos = [(p[0], p[1] + dy, p[2]) for p in mb.pos]
        if mb_glow and mb_glow.pos:
            mb_glow.pos = [(p[0], p[1] + dy, p[2]) for p in mb_glow.pos]


def build_blender_mesh(bpy, mb, mb_glow, name, mat_base, mat_glow):
    ground_mb_pair(mb, mb_glow)
    objs = []
    meshes = []

    obj0, mesh0 = rn.create_blender_object(bpy, mb, name, mat_base)
    objs.append(obj0)
    meshes.append(mesh0)

    if mb_glow and mb_glow.tris:
        obj1, mesh1 = rn.create_blender_object(bpy, mb_glow, name + '_glow', mat_glow)
        objs.append(obj1)
        meshes.append(mesh1)

    return objs, meshes


def make_glow_material(bpy, atlas_path):
    mat = bpy.data.materials.new('RS_Nature_Glow')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.78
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
    if 'Emission Color' in bsdf.inputs:
        nt.links.new(mul.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 0.45
    mat.use_backface_culling = False
    return mat


def export_multi_glb(bpy, name, out_dir, has_glow=False, emissive_rgb=(0.24, 0.24, 0.24)):
    tmp = tempfile.mkdtemp(prefix='rs_nat_upg_')
    gltf_path = os.path.join(tmp, name + '.gltf')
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

    gltf['images'] = [{'uri': 'nature/nature_atlas.png'}, {'uri': 'nature/nature_normal.png'}]
    gltf['textures'] = [{'source': 0, 'sampler': 0}, {'source': 1, 'sampler': 0}]
    gltf['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]

    out_mats = []
    for m in gltf.get('materials', []):
        mname = m.get('name', 'RS_Nature')
        is_glow = 'Glow' in mname
        nm = {
            'name': 'RS_Nature_Glow' if is_glow else 'RS_Nature',
            'doubleSided': True,
            'pbrMetallicRoughness': {
                'baseColorFactor': [1.0, 1.0, 1.0, 1.0],
                'baseColorTexture': {'index': 0, 'texCoord': 0},
                'metallicFactor': 0.0,
                'roughnessFactor': 0.78 if is_glow else 0.88,
            },
            'normalTexture': {'index': 1, 'texCoord': 0, 'scale': 0.8 if is_glow else 1.0},
        }
        if is_glow:
            nm['emissiveFactor'] = list(emissive_rgb)
        out_mats.append(nm)
    if not out_mats:
        out_mats.append({
            'name': 'RS_Nature',
            'doubleSided': True,
            'pbrMetallicRoughness': {
                'baseColorFactor': [1.0, 1.0, 1.0, 1.0],
                'baseColorTexture': {'index': 0, 'texCoord': 0},
                'metallicFactor': 0.0,
                'roughnessFactor': 0.88,
            },
            'normalTexture': {'index': 1, 'texCoord': 0, 'scale': 1.0},
        })
    gltf['materials'] = out_mats
    gltf['buffers'] = [{'byteLength': len(bin_data)}]

    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '
    bin_padded = bin_data + b'\x00' * ((4 - len(bin_data) % 4) % 4)
    total = 28 + len(json_bytes) + len(bin_padded)
    glb = (
        struct.pack('<III', 0x46546C67, 2, total)
        + struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes
        + struct.pack('<II', len(bin_padded), 0x004E4942) + bin_padded
    )
    out_path = os.path.join(out_dir, name + '.glb')
    with open(out_path, 'wb') as f:
        f.write(glb)

    # Compute combined bounds, verts, tris
    bmin = [1e9, 1e9, 1e9]
    bmax = [-1e9, -1e9, -1e9]
    verts_total = 0
    tris_total = 0
    accs = gltf.get('accessors', [])
    for mesh_j in gltf.get('meshes', []):
        for prim in mesh_j.get('primitives', []):
            pa = accs[prim['attributes']['POSITION']]
            verts_total += pa.get('count', 0)
            if 'min' in pa and 'max' in pa:
                for k in range(3):
                    bmin[k] = min(bmin[k], pa['min'][k])
                    bmax[k] = max(bmax[k], pa['max'][k])
            if 'indices' in prim:
                tris_total += accs[prim['indices']].get('count', 0) // 3
            else:
                tris_total += pa.get('count', 0) // 3

    return {
        'bytes': len(glb),
        'vertices': verts_total,
        'tris': tris_total,
        'bounds': {
            'min': [round(v, 1) for v in bmin],
            'max': [round(v, 1) for v in bmax],
        },
    }


MODELS = [
    ('tree_oak',     build_tree_oak_upgraded,  (0.0, 0.0, 0.0)),
    ('tree_pine',    build_tree_pine_upgraded, (0.0, 0.0, 0.0)),
    ('tree_willow',  build_tree_willow,        (0.0, 0.0, 0.0)),
    ('tree_yew',     build_tree_yew,           (0.0, 0.0, 0.0)),
    ('tree_magic',   build_tree_magic,         (0.28, 0.42, 0.52)),
    ('ore_iron',     build_ore_iron,           (0.28, 0.16, 0.08)),
    ('ore_mithril',  build_ore_mithril,        (0.14, 0.24, 0.52)),
    ('ore_runite',   build_ore_runite,         (0.12, 0.46, 0.48)),
    ('herb_patch',   build_herb_patch,         (0.24, 0.42, 0.20)),
    ('fishing_pier', build_fishing_pier,       (0.55, 0.38, 0.12)),
    ('fishing_spot', build_fishing_spot,       (0.22, 0.40, 0.48)),
]


def update_manifests(entries):
    # 1. Update assets/models/nature/manifest.json
    nat_manifest_path = os.path.join(ASSET_DIR, 'manifest.json')
    with open(nat_manifest_path, 'r') as f:
        nat_doc = json.load(f)
    by_name = {m['name']: m for m in nat_doc.get('models', [])}
    order = [m['name'] for m in nat_doc.get('models', [])]
    for e in entries:
        if e['name'] not in by_name:
            order.append(e['name'])
        by_name[e['name']] = e
    nat_doc['models'] = [by_name[n] for n in order]
    nat_doc['ok'] = len(nat_doc['models'])
    with open(nat_manifest_path, 'w') as f:
        json.dump(nat_doc, f, indent=2)
        f.write('\n')

    # 2. Update assets/models/manifest.json (homegrown.models)
    root_manifest_path = os.path.join(REPO_ROOT, 'assets', 'models', 'manifest.json')
    with open(root_manifest_path, 'r') as f:
        root_doc = json.load(f)
    if 'homegrown' in root_doc and isinstance(root_doc['homegrown'], dict):
        root_doc['homegrown']['models'] = nat_doc['models']
        root_doc['homegrown']['ok'] = len(nat_doc['models'])
    with open(root_manifest_path, 'w') as f:
        json.dump(root_doc, f, indent=2)
        f.write('\n')
    print(f'Updated manifests: {len(nat_doc["models"])} nature models total.')


def main():
    import bpy
    # Clear default scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat_base = rn.make_material(bpy, ATLAS_PATH, NORMAL_PATH)
    mat_glow = make_glow_material(bpy, ATLAS_PATH)

    entries = []
    for name, fn, emissive in MODELS:
        mb, mb_glow, meta = fn()
        objs, meshes = build_blender_mesh(bpy, mb, mb_glow, name, mat_base, mat_glow)
        info = export_multi_glb(bpy, name, ASSET_DIR, has_glow=(mb_glow is not None), emissive_rgb=emissive)
        entry = {
            'name': f'nature/{name}',
            'src': 'tools/blender/rs_nature_nodes_upgrade.py',
            'dst': f'assets/models/nature/{name}.glb',
            'bytes': info['bytes'],
            'rigged': False,
            'homegrown': True,
            'vertices': info['vertices'],
            'tris': info['tris'],
            'bounds': info['bounds'],
            'texture': 'assets/models/nature/nature_atlas.png',
            'normalMap': 'assets/models/nature/nature_normal.png',
            'meta': meta,
        }
        entries.append(entry)
        print(f"  [OK] nature/{name}.glb  tris={info['tris']}  verts={info['vertices']}  bytes={info['bytes']}  bounds={info['bounds']}")
        for obj in objs:
            bpy.data.objects.remove(obj, do_unlink=True)
        for mesh in meshes:
            bpy.data.meshes.remove(mesh)

    update_manifests(entries)


if __name__ == '__main__':
    main()


#!/usr/bin/env python3
"""
Raidscape home-grown AAA 3D mounts & fast-travel landmarks.

Builds smooth-shaded, sunlit OSRS-fantasy 3D models from scratch in headless
Blender 5.2.2 LTS and exports compact glTF-binary (.glb) files sharing a
hand-painted 1024x1024 4x4 atlas + tangent-space normal map:
  - assets/models/mounts/mounts_atlas.png
  - assets/models/mounts/mounts_normal.png
  - assets/models/mounts/mount_horse.glb
  - assets/models/mounts/mount_dire_wolf.glb
  - assets/models/mounts/mount_spider.glb
  - assets/models/mounts/mount_elk.glb
  - assets/models/mounts/spirit_tree.glb
  - assets/models/mounts/canoe_station.glb
  - assets/models/mounts/manifest.json

Coordinate convention:
  Authored in Three.js Y-up space (+X forward, +Y up, +Z right, Y=0 ground),
  converted to Blender Z-up on mesh creation so glTF export_yup=True outputs
  exact Three.js Y-up coordinates with origin preserved.

Usage:
  blender --background --python tools/blender/rs_mount_models.py -- [--previews DIR] [--only a,b]
"""
import json
import math
import os
import struct
import sys
import tempfile
import zlib

import numpy as np

TAU = math.tau
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
ASSET_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'mounts')

ATLAS_SIZE = 1024
CELL_SIZE = 256
TILE_SIZE = 240
CELL_PAD = 8

CELL_NAMES = [
    'horse_coat', 'wolf_fur', 'spider_chitin', 'elk_coat',
    'leather', 'steel_barding', 'gold_trim', 'cloth_royal',
    'antler_bone', 'mane_hair', 'spirit_bark', 'spirit_leaf',
    'spirit_glow', 'jetty_wood', 'canoe_wood', 'hemp_rope',
]
CELL_INDEX = {name: i for i, name in enumerate(CELL_NAMES)}


def cell_uv(cell, u, v):
    idx = CELL_INDEX[cell] if isinstance(cell, str) else int(cell)
    col = idx % 4
    row = idx // 4
    u = min(max(float(u), 0.0), 1.0)
    v = min(max(float(v), 0.0), 1.0)
    x = col * CELL_SIZE + CELL_PAD + u * (TILE_SIZE - 1)
    y = row * CELL_SIZE + CELL_PAD + v * (TILE_SIZE - 1)
    return (x / ATLAS_SIZE, y / ATLAS_SIZE)


# =====================================================================
#  Procedural periodic 2D value noise & PNG writer (pure numpy + zlib)
# =====================================================================
def _periodic_noise(size, freq, seed):
    rng = np.random.default_rng(seed)
    grid = rng.random((freq, freq), dtype=np.float32)
    coords = np.linspace(0.0, float(freq), size, endpoint=False, dtype=np.float32)
    x0 = np.floor(coords).astype(np.int32) % freq
    x1 = (x0 + 1) % freq
    fx = coords - np.floor(coords)
    sx = fx * fx * (3.0 - 2.0 * fx)
    g00 = grid[x0[:, None], x0[None, :]]
    g10 = grid[x0[:, None], x1[None, :]]
    g01 = grid[x1[:, None], x0[None, :]]
    g11 = grid[x1[:, None], x1[None, :]]
    nx0 = g00 * (1.0 - sx[None, :]) + g10 * sx[None, :]
    nx1 = g01 * (1.0 - sx[None, :]) + g11 * sx[None, :]
    return nx0 * (1.0 - sx[:, None]) + nx1 * sx[:, None]


def _fbm(size, freqs, weights, seed):
    out = np.zeros((size, size), dtype=np.float32)
    wsum = 0.0
    for i, (f, w) in enumerate(zip(freqs, weights)):
        out += w * _periodic_noise(size, f, seed + i * 137)
        wsum += w
    return out / max(wsum, 1e-6)


def _write_png(path, rgb_u8):
    h, w, c = rgb_u8.shape
    assert c == 3
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw.extend(rgb_u8[y].tobytes())
    comp = zlib.compress(bytes(raw), level=6)

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', crc)

    ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', comp) + chunk(b'IEND', b'')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(png)


def _height_to_normal(height_tile, strength=2.6):
    dx = (np.roll(height_tile, -1, axis=1) - np.roll(height_tile, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height_tile, -1, axis=0) - np.roll(height_tile, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx *= inv
    ny *= inv
    nz *= inv
    out = np.stack([(nx * 0.5 + 0.5), (ny * 0.5 + 0.5), (nz * 0.5 + 0.5)], axis=-1)
    return np.clip(out * 255.0, 0, 255).astype(np.uint8)


def _paint_tile(name):
    n = TILE_SIZE
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / float(n)
    f1 = _fbm(n, [4, 8, 16, 32], [0.45, 0.3, 0.17, 0.08], abs(hash(name)) % 9000 + 11)
    f2 = _fbm(n, [6, 12, 24], [0.5, 0.32, 0.18], abs(hash(name + '_b')) % 9000 + 97)
    streak_h = 0.5 + 0.5 * np.sin((y * 24.0 + f1 * 2.4) * TAU)

    def mix(c0, c1, t):
        t = np.clip(t, 0.0, 1.0)[..., None]
        return np.array(c0, dtype=np.float32) * (1.0 - t) + np.array(c1, dtype=np.float32) * t

    if name == 'horse_coat':
        fine = _fbm(n, [12, 24, 48], [0.45, 0.35, 0.20], 101)
        grain = 0.72 * f1 + 0.28 * fine
        rgb = mix((118, 64, 34), (188, 116, 64), grain)
        rgb = mix(rgb, (218, 154, 98), np.clip((f2 - 0.56) * 2.0, 0, 1) * 0.42)
        h = 0.6 * f1 + 0.4 * fine * 0.35
    elif name == 'wolf_fur':
        tufts = _fbm(n, [10, 22, 44], [0.45, 0.35, 0.20], 202)
        t = 0.55 * f1 + 0.45 * tufts
        rgb = mix((78, 92, 108), (170, 188, 208), t)
        rgb = mix(rgb, (224, 232, 242), np.clip((tufts - 0.62) * 2.4, 0, 1) * 0.48)
        h = 0.45 * f1 + 0.55 * tufts * 0.55
    elif name == 'spider_chitin':
        dimples = _fbm(n, [8, 16, 32], [0.4, 0.35, 0.25], 404)
        rgb = mix((26, 54, 44), (66, 138, 96), f1 * 0.75 + dimples * 0.25)
        rgb = mix(rgb, (110, 212, 148), np.clip((f2 - 0.62) * 2.6, 0, 1) * 0.55)
        h = 0.35 * f1 + 0.65 * dimples * 0.5
    elif name == 'elk_coat':
        fine = _fbm(n, [12, 24, 48], [0.45, 0.35, 0.20], 303)
        grain = 0.70 * f1 + 0.30 * fine
        rgb = mix((136, 88, 46), (210, 154, 88), grain)
        rgb = mix(rgb, (240, 212, 160), np.clip((f2 - 0.58) * 2.0, 0, 1) * 0.42)
        h = 0.6 * f1 + 0.4 * fine * 0.35
    elif name == 'leather':
        crease = np.abs(f2 - 0.5) * 2.0
        rgb = mix((68, 38, 24), (124, 74, 44), f1 * 0.7 + crease * 0.3)
        h = 0.45 * f1 + 0.55 * crease
    elif name == 'steel_barding':
        hammer = _fbm(n, [10, 20, 40], [0.45, 0.35, 0.2], 707)
        rgb = mix((102, 114, 130), (192, 204, 218), hammer * 0.75 + f1 * 0.25)
        h = 0.5 * hammer + 0.5 * f2 * 0.4
    elif name == 'gold_trim':
        sheen = 0.6 * f1 + 0.4 * f2
        rgb = mix((166, 118, 36), (246, 208, 102), sheen)
        rgb = mix(rgb, (255, 240, 178), np.clip((sheen - 0.68) * 2.8, 0, 1) * 0.55)
        h = 0.5 * f1 + 0.5 * f2 * 0.35
    elif name == 'cloth_royal':
        weave = 0.5 + 0.25 * np.sin(x * 48.0 * TAU) + 0.25 * np.sin(y * 48.0 * TAU)
        rgb = mix((116, 28, 34), (186, 54, 52), f1 * 0.65 + weave * 0.35)
        h = 0.35 * f1 + 0.65 * weave * 0.45
    elif name == 'antler_bone':
        flute = 0.5 + 0.5 * np.sin((x * 16.0 + f1 * 1.4) * TAU)
        rgb = mix((172, 152, 114), (242, 232, 204), 0.55 * f1 + 0.45 * flute)
        h = 0.4 * f1 + 0.6 * flute
    elif name == 'mane_hair':
        strands = 0.5 + 0.5 * np.sin((x * 28.0 + f1 * 2.0) * TAU)
        rgb = mix((36, 24, 18), (88, 60, 42), 0.5 * f1 + 0.5 * strands)
        h = 0.35 * f1 + 0.65 * strands
    elif name == 'spirit_bark':
        furrow = np.power(0.5 + 0.5 * np.sin((x * 14.0 + f1 * 3.0) * TAU), 1.6)
        rgb = mix((64, 56, 48), (138, 124, 106), 0.45 * f2 + 0.55 * furrow)
        rgb = mix(rgb, (88, 126, 98), np.clip((f1 - 0.62) * 2.4, 0, 1) * 0.45)
        h = 0.35 * f2 + 0.65 * furrow
    elif name == 'spirit_leaf':
        dabs = _fbm(n, [6, 14, 28], [0.4, 0.35, 0.25], 1212)
        rgb = mix((36, 118, 72), (126, 234, 162), dabs * 0.7 + f1 * 0.3)
        rgb = mix(rgb, (192, 252, 214), np.clip((dabs - 0.65) * 2.8, 0, 1) * 0.5)
        h = 0.45 * dabs + 0.55 * f2
    elif name == 'spirit_glow':
        rgb = mix((102, 240, 186), (222, 255, 242), 0.5 * f1 + 0.5 * f2)
        h = 0.5 * f1 + 0.5 * f2 * 0.2
    elif name == 'jetty_wood':
        plank_seam = np.where((np.abs((y * 6.0) % 1.0 - 0.03) < 0.03), 0.15, 1.0)
        grain = 0.5 + 0.5 * np.sin((y * 36.0 + f1 * 2.5) * TAU)
        rgb = mix((96, 72, 48), (168, 132, 90), (0.55 * f1 + 0.45 * grain) * plank_seam)
        h = (0.4 * f1 + 0.6 * grain * 0.45) * plank_seam
    elif name == 'canoe_wood':
        grain = 0.5 + 0.5 * np.sin((y * 28.0 + f1 * 2.0) * TAU)
        rgb = mix((116, 66, 36), (192, 126, 70), 0.5 * f1 + 0.5 * grain)
        h = 0.45 * f1 + 0.55 * grain * 0.4
    elif name == 'hemp_rope':
        braid = 0.5 + 0.5 * np.sin(((x * 16.0 + y * 16.0) + f1 * 0.8) * TAU)
        rgb = mix((136, 114, 76), (212, 188, 138), 0.4 * f1 + 0.6 * braid)
        h = 0.3 * f1 + 0.7 * braid
    else:
        rgb = mix((140, 140, 140), (200, 200, 200), f1)
        h = f1

    rgb_u8 = np.clip(rgb, 0, 255).astype(np.uint8)
    nrm_u8 = _height_to_normal(h, strength=1.5)
    return rgb_u8, nrm_u8


def generate_atlas(out_dir):
    atlas = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.uint8)
    normal = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.uint8)
    for idx, name in enumerate(CELL_NAMES):
        col = idx % 4
        row = idx // 4
        rgb, nrm = _paint_tile(name)
        rgb_pad = np.pad(rgb, ((CELL_PAD, CELL_PAD), (CELL_PAD, CELL_PAD), (0, 0)), mode='wrap')
        nrm_pad = np.pad(nrm, ((CELL_PAD, CELL_PAD), (CELL_PAD, CELL_PAD), (0, 0)), mode='wrap')
        y0 = row * CELL_SIZE
        x0 = col * CELL_SIZE
        atlas[y0:y0 + CELL_SIZE, x0:x0 + CELL_SIZE] = rgb_pad
        normal[y0:y0 + CELL_SIZE, x0:x0 + CELL_SIZE] = nrm_pad
    atlas_path = os.path.join(out_dir, 'mounts_atlas.png')
    normal_path = os.path.join(out_dir, 'mounts_normal.png')
    _write_png(atlas_path, atlas)
    _write_png(normal_path, normal)
    print(f'[atlas] wrote {atlas_path} & {normal_path}')
    return atlas_path, normal_path


# =====================================================================
#  Vector & MeshBuilder helpers (Three.js Y-up: +X forward, +Y up, +Z right)
# =====================================================================
def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def v_dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])
def v_len(a): return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
def v_norm(a):
    l = v_len(a)
    return (a[0] / l, a[1] / l, a[2] / l) if l > 1e-8 else (0.0, 1.0, 0.0)


def _rot_xyz(v, rx, ry, rz):
    x, y, z = v
    if rx:
        c, s = math.cos(rx), math.sin(rx)
        y, z = y * c - z * s, y * s + z * c
    if ry:
        c, s = math.cos(ry), math.sin(ry)
        x, z = x * c + z * s, -x * s + z * c
    if rz:
        c, s = math.cos(rz), math.sin(rz)
        x, y = x * c - y * s, x * s + y * c
    return (x, y, z)


class MeshBuilder:
    """Procedural smooth-shaded mesh builder in Three.js Y-up coordinates.
    Supports 2 material slots: 0 = sunlit matte atlas, 1 = glowing emissive."""
    def __init__(self):
        self.pos = []
        self.uv = []
        self.col = []
        self.tris = []
        self.tri_mat = []

    def add_vert(self, p, uv, col=(1.0, 1.0, 1.0)):
        idx = len(self.pos)
        self.pos.append((float(p[0]), float(p[1]), float(p[2])))
        self.uv.append((float(uv[0]), float(uv[1])))
        self.col.append((
            min(max(float(col[0]), 0.0), 1.0),
            min(max(float(col[1]), 0.0), 1.0),
            min(max(float(col[2]), 0.0), 1.0),
        ))
        return idx

    def add_tri(self, a, b, c, mat=0):
        if a != b and b != c and c != a:
            self.tris.append((a, b, c))
            self.tri_mat.append(mat)

    def add_quad(self, a, b, c, d, mat=0):
        self.add_tri(a, b, c, mat)
        self.add_tri(a, c, d, mat)

    def _shade(self, base_col, y, ny=0.0, y_ref=160.0):
        h_ao = 0.78 + 0.22 * min(max(y / max(y_ref, 1.0), 0.0), 1.0)
        sun = 0.90 + 0.14 * ny
        k = min(max(h_ao * sun, 0.55), 1.0)
        return (base_col[0] * k, base_col[1] * k, base_col[2] * k)

    def add_tube(self, pts, radii, cell, segs=12, col=(1.0, 1.0, 1.0),
                 cap_start=True, cap_end=True, mat=0, y_ref=180.0, uv_v_scale=1.0):
        """Loft a smooth organic tube along 3D polyline pts.
        radii elements may be float r or tuple (r_side, r_up)."""
        n = len(pts)
        assert n >= 2 and len(radii) == n
        tangents = []
        for i in range(n):
            if i == 0:
                t = v_norm(v_sub(pts[1], pts[0]))
            elif i == n - 1:
                t = v_norm(v_sub(pts[-1], pts[-2]))
            else:
                t = v_norm(v_sub(pts[i + 1], pts[i - 1]))
            tangents.append(t)

        t0 = tangents[0]
        ref = (0.0, 1.0, 0.0) if abs(t0[1]) < 0.92 else (1.0, 0.0, 0.0)
        side = v_norm(v_cross(t0, ref))
        up = v_norm(v_cross(side, t0))
        frames = [(side, up)]
        for i in range(1, n):
            t_prev = tangents[i - 1]
            t_curr = tangents[i]
            dot_t = max(-1.0, min(1.0, v_dot(t_prev, t_curr)))
            if dot_t < 0.99999:
                axis = v_cross(t_prev, t_curr)
                al = v_len(axis)
                if al > 1e-6:
                    axis = v_mul(axis, 1.0 / al)
                    ang = math.acos(dot_t)
                    ca, sa = math.cos(ang), math.sin(ang)
                    def rot_ax(v):
                        ad = v_dot(axis, v)
                        cr = v_cross(axis, v)
                        return (
                            v[0] * ca + cr[0] * sa + axis[0] * ad * (1.0 - ca),
                            v[1] * ca + cr[1] * sa + axis[1] * ad * (1.0 - ca),
                            v[2] * ca + cr[2] * sa + axis[2] * ad * (1.0 - ca),
                        )
                    side = v_norm(rot_ax(side))
                    up = v_norm(v_cross(side, t_curr))
            frames.append((side, up))

        rings = []
        for i in range(n):
            p = pts[i]
            r = radii[i]
            rs, ru = (r[0], r[1]) if isinstance(r, (tuple, list)) else (r, r)
            s_vec, u_vec = frames[i]
            vv = (i / float(n - 1)) * uv_v_scale
            vv = vv - math.floor(vv) if vv > 1.0 else vv
            ring = []
            for j in range(segs + 1):
                ang = (j / float(segs)) * TAU
                ca, sa = math.cos(ang), math.sin(ang)
                off = v_add(v_mul(s_vec, ca * rs), v_mul(u_vec, sa * ru))
                pos = v_add(p, off)
                nrm = v_norm(off) if (rs > 1e-5 or ru > 1e-5) else (0.0, 1.0, 0.0)
                c = self._shade(col, pos[1], nrm[1], y_ref) if mat == 0 else col
                ring.append(self.add_vert(pos, cell_uv(cell, j / float(segs), vv), c))
            rings.append(ring)

        for i in range(n - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(segs):
                self.add_quad(r0[j], r1[j], r1[j + 1], r0[j + 1], mat)

        if cap_start:
            c0 = self.add_vert(pts[0], cell_uv(cell, 0.5, 0.05),
                               self._shade(col, pts[0][1], -tangents[0][1], y_ref) if mat == 0 else col)
            for j in range(segs):
                self.add_tri(c0, rings[0][j + 1], rings[0][j], mat)
        if cap_end:
            c1 = self.add_vert(pts[-1], cell_uv(cell, 0.5, 0.95),
                               self._shade(col, pts[-1][1], tangents[-1][1], y_ref) if mat == 0 else col)
            for j in range(segs):
                self.add_tri(c1, rings[-1][j], rings[-1][j + 1], mat)

    def add_ellipsoid(self, center, radii, cell, segs=12, rings=8, rot=(0.0, 0.0, 0.0),
                      col=(1.0, 1.0, 1.0), mat=0, y_ref=180.0, ruffle=0.0, seed=0):
        rx, ry, rz = radii
        grid = []
        for i in range(rings + 1):
            v = i / float(rings)
            phi = v * math.pi
            sp, cp = math.sin(phi), math.cos(phi)
            row = []
            for j in range(segs + 1):
                u = j / float(segs)
                th = u * TAU
                lx = sp * math.cos(th)
                ly = cp
                lz = sp * math.sin(th)
                k = 1.0
                if ruffle > 0.0:
                    k += ruffle * math.sin(th * 3.0 + seed) * math.sin(phi * 2.0 + seed * 0.7)
                    k += ruffle * 0.5 * math.cos(th * 5.0 - phi * 3.0 + seed)
                p = _rot_xyz((lx * rx * k, ly * ry * k, lz * rz * k), *rot)
                pos = v_add(center, p)
                nrm = v_norm(_rot_xyz((lx, ly, lz), *rot))
                c = self._shade(col, pos[1], nrm[1], y_ref) if mat == 0 else col
                row.append(self.add_vert(pos, cell_uv(cell, u, v), c))
            grid.append(row)
        for i in range(rings):
            for j in range(segs):
                self.add_quad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], mat)

    def add_box(self, center, size, cell, rot=(0.0, 0.0, 0.0), col=(1.0, 1.0, 1.0),
                mat=0, y_ref=180.0):
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        faces = [
            ((1, 0, 0), [(hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz), (hx, -hy, hz)]),
            ((-1, 0, 0), [(-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz), (-hx, -hy, -hz)]),
            ((0, 1, 0), [(-hx, hy, -hz), (-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz)]),
            ((0, -1, 0), [(-hx, -hy, hz), (-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz)]),
            ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]),
            ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)]),
        ]
        uvs = [(0.05, 0.05), (0.95, 0.05), (0.95, 0.95), (0.05, 0.95)]
        for nrm, corners in faces:
            rn = v_norm(_rot_xyz(nrm, *rot))
            idxs = []
            for corner, uv in zip(corners, uvs):
                pos = v_add(center, _rot_xyz(corner, *rot))
                c = self._shade(col, pos[1], rn[1], y_ref) if mat == 0 else col
                idxs.append(self.add_vert(pos, cell_uv(cell, uv[0], uv[1]), c))
            self.add_quad(idxs[0], idxs[1], idxs[2], idxs[3], mat)

    def add_cone(self, p0, p1, r0, r1, cell, segs=8, col=(1.0, 1.0, 1.0), mat=0, y_ref=180.0):
        self.add_tube([p0, p1], [r0, r1], cell, segs=segs, col=col,
                      cap_start=(r0 > 0.2), cap_end=(r1 > 0.2), mat=mat, y_ref=y_ref)

    def compute_normals(self):
        n = len(self.pos)
        acc = [[0.0, 0.0, 0.0] for _ in range(n)]
        for a, b, c in self.tris:
            pa, pb, pc = self.pos[a], self.pos[b], self.pos[c]
            e1 = v_sub(pb, pa)
            e2 = v_sub(pc, pa)
            fn = v_cross(e1, e2)
            for idx in (a, b, c):
                acc[idx][0] += fn[0]
                acc[idx][1] += fn[1]
                acc[idx][2] += fn[2]
        out = []
        for nx, ny, nz in acc:
            l = math.sqrt(nx * nx + ny * ny + nz * nz)
            if l > 1e-8:
                out.append((nx / l, ny / l, nz / l))
            else:
                out.append((0.0, 1.0, 0.0))
        return out


# =====================================================================
#  1. Armored Borderland Horse (mount_horse.glb)
# =====================================================================
def build_mount_horse():
    mb = MeshBuilder()
    coat = (1.0, 0.96, 0.92)
    coat_dark = (0.78, 0.70, 0.64)
    steel = (0.95, 0.97, 1.0)
    leather = (0.92, 0.86, 0.80)
    cloth = (1.0, 0.95, 0.92)
    gold = (1.0, 0.96, 0.86)
    mane = (0.86, 0.82, 0.78)

    torso_pts = [
        (-74, 102, 0), (-58, 110, 0), (-34, 112, 0), (-8, 106, 0),
        (18, 109, 0), (44, 115, 0), (66, 111, 0), (78, 104, 0)
    ]
    torso_r = [
        (14, 16), (26, 28), (30, 31), (28, 30),
        (29, 31), (31, 34), (27, 30), (16, 19)
    ]
    mb.add_tube(torso_pts, torso_r, 'horse_coat', segs=16, col=coat)
    mb.add_ellipsoid((60, 105, 0), (26, 28, 28), 'horse_coat', segs=14, rings=10, col=coat)
    mb.add_ellipsoid((-54, 106, 0), (28, 28, 29), 'horse_coat', segs=14, rings=10, col=coat)

    neck_pts = [
        (54, 116, 0), (68, 134, 0), (80, 152, 0), (92, 164, 0), (100, 167, 0)
    ]
    neck_r = [(22, 26), (19, 24), (16, 21), (14, 17), (12, 14)]
    mb.add_tube(neck_pts, neck_r, 'horse_coat', segs=14, col=coat)

    head_pts = [
        (94, 166, 0), (106, 161, 0), (120, 150, 0), (130, 140, 0), (135, 134, 0)
    ]
    head_r = [(14, 16), (13, 15), (10.5, 12), (8.5, 10), (7.0, 8.0)]
    mb.add_tube(head_pts, head_r, 'horse_coat', segs=12, col=coat)
    mb.add_ellipsoid((98, 161, 0), (13, 13, 13.5), 'horse_coat', segs=10, rings=8, col=coat)
    mb.add_ellipsoid((132, 136, 0), (6.5, 7.2, 7.5), 'horse_coat', segs=10, rings=6, col=coat_dark)
    for s in (-1, 1):
        mb.add_cone((96, 175, s * 7.5), (101, 192, s * 11.5), 4.6, 1.2, 'horse_coat', segs=8, col=coat)
        mb.add_ellipsoid((109, 162, s * 11.0), (3.0, 3.0, 2.2), 'mane_hair', segs=8, rings=6, col=(0.25, 0.25, 0.25))

    for i in range(9):
        t = i / 8.0
        mx = 54 + t * 44
        my = 132 + t * 44 - (t * t) * 4
        mb.add_cone((mx, my, 0), (mx - 14 - t * 4, my - 9, 5.5 if i % 2 == 0 else -5.5),
                    6.8, 1.5, 'mane_hair', segs=7, col=mane)

    tail_pts = [
        (-74, 106, 0), (-88, 98, 0), (-99, 80, 0), (-106, 56, 0), (-113, 30, 0), (-118, 14, 0)
    ]
    tail_r = [7.0, 9.5, 11.0, 10.0, 7.5, 2.5]
    mb.add_tube(tail_pts, tail_r, 'mane_hair', segs=10, col=mane)

    leg_specs = [
        ([(56, 98, -20), (62, 66, -21), (68, 38, -20), (72, 14, -20), (74, 3, -20)], [13.5, 9.5, 7.0, 6.2, 7.8]),
        ([(54, 98, 20), (52, 66, 21), (48, 38, 20), (46, 14, 20), (47, 3, 20)], [13.5, 9.5, 7.0, 6.2, 7.8]),
        ([(-56, 96, -21), (-68, 66, -22), (-74, 40, -21), (-68, 14, -21), (-66, 3, -21)], [15.5, 10.8, 7.4, 6.4, 8.0]),
        ([(-54, 96, 21), (-60, 66, 22), (-62, 40, 21), (-52, 14, 21), (-49, 3, 21)], [15.5, 10.8, 7.4, 6.4, 8.0]),
    ]
    for pts, rads in leg_specs:
        mb.add_tube(pts[:-1], rads[:-1], 'horse_coat', segs=10, col=coat)
        hx, hy, hz = pts[-1]
        mb.add_cone((pts[-2][0], 12, hz), (hx, 0.0, hz), 6.2, 8.6, 'mane_hair', segs=10, col=(0.35, 0.32, 0.30))
        mb.add_cone((hx, 4.0, hz), (hx, 0.0, hz), 8.2, 8.8, 'steel_barding', segs=10, col=(0.65, 0.68, 0.72))

    # Medieval Steel Barding & Royal Saddle
    chamf_pts = [(97, 173, 0), (110, 165, 0), (124, 152, 0), (131, 143, 0)]
    mb.add_tube(chamf_pts, [(11, 6), (10.5, 5.5), (8.5, 5.0), (6.0, 4.0)], 'steel_barding', segs=10, col=steel)
    mb.add_cone((113, 169, 0), (120, 180, 0), 3.6, 0.6, 'gold_trim', segs=8, col=gold)

    mb.add_ellipsoid((66, 103, 0), (24, 25, 31), 'steel_barding', segs=14, rings=10, col=steel)
    mb.add_box((74, 104, 0), (18, 6, 62), 'gold_trim', rot=(0, 0, -0.15), col=gold)

    mb.add_ellipsoid((-6, 110, 0), (42, 26, 33), 'cloth_royal', segs=14, rings=10, col=cloth)
    for s in (-1, 1):
        mb.add_box((-8, 92, s * 30.5), (68, 26, 4.5), 'cloth_royal', rot=(s * 0.14, 0, 0), col=cloth)
        mb.add_box((-8, 80, s * 31.8), (70, 4.5, 5.0), 'gold_trim', rot=(s * 0.14, 0, 0), col=gold)

    mb.add_box((-4, 134, 0), (34, 8, 34), 'leather', col=leather)
    mb.add_ellipsoid((15, 139, 0), (5.5, 9.5, 16), 'leather', segs=10, rings=8, col=leather)
    mb.add_ellipsoid((-23, 141, 0), (6.0, 11.5, 18), 'leather', segs=10, rings=8, col=leather)
    mb.add_box((16, 148, 0), (6, 5, 28), 'gold_trim', col=gold)
    mb.add_box((-24, 152, 0), (6, 5, 32), 'gold_trim', col=gold)

    mb.add_tube([(0, 132, -31), (0, 80, -30), (0, 74, 0), (0, 80, 30), (0, 132, 31)],
                [3.6] * 5, 'leather', segs=8, col=leather)
    for s in (-1, 1):
        mb.add_box((-2, 92, s * 32), (4.5, 32, 3.0), 'leather', col=leather)
        mb.add_box((-2, 74, s * 33), (10, 9, 5), 'steel_barding', col=steel)
        mb.add_ellipsoid((-36, 118, s * 30), (14, 13, 9), 'leather', segs=10, rings=8, col=leather)
        mb.add_box((-36, 121, s * 38.5), (6, 6, 2.5), 'gold_trim', col=gold)

    for s in (-1, 1):
        mb.add_tube([(126, 140, s * 9), (104, 158, s * 13), (78, 142, s * 20), (18, 142, s * 16)],
                    [2.0, 2.0, 1.8, 1.8], 'leather', segs=6, col=leather)
        mb.add_ellipsoid((126, 140, s * 9.5), (3.0, 3.0, 2.5), 'gold_trim', segs=8, rings=6, col=gold)

    return mb, {'seat_y': 84.0, 'seat_x': -4.0, 'mount_id': 'horse'}


# =====================================================================
#  2. Muscular Timber Dire Wolf (mount_dire_wolf.glb)
# =====================================================================
def build_mount_dire_wolf():
    mb = MeshBuilder()
    fur = (0.98, 1.0, 1.0)
    fur_light = (1.0, 1.0, 1.0)
    fur_dark = (0.72, 0.76, 0.82)
    leather = (0.90, 0.82, 0.76)
    bronze = (0.95, 0.82, 0.56)

    body_pts = [
        (-78, 86, 0), (-58, 92, 0), (-30, 88, 0), (-4, 88, 0),
        (26, 95, 0), (54, 98, 0), (72, 96, 0)
    ]
    body_r = [
        (16, 17), (26, 27), (24, 24), (25, 25),
        (32, 33), (34, 35), (24, 25)
    ]
    mb.add_tube(body_pts, body_r, 'wolf_fur', segs=16, col=fur)

    mb.add_ellipsoid((48, 102, 0), (32, 34, 36), 'wolf_fur', segs=14, rings=10, col=fur_light, ruffle=0.08, seed=3)
    for i in range(12):
        ang = (i / 12.0) * TAU
        ry = math.cos(ang)
        rz = math.sin(ang)
        p0 = (56 + ry * 6, 102 + ry * 26, rz * 28)
        p1 = (24 + ry * 4, 108 + ry * 34, rz * 38)
        mb.add_cone(p0, p1, 10.0, 2.0, 'wolf_fur', segs=7, col=fur_light if ry > -0.2 else fur_dark)

    mb.add_tube([(62, 102, 0), (80, 112, 0), (96, 116, 0)], [(24, 25), (21, 22), (18, 18)],
                'wolf_fur', segs=14, col=fur)
    mb.add_ellipsoid((100, 114, 0), (20, 17, 19), 'wolf_fur', segs=12, rings=8, col=fur)
    mb.add_tube([(108, 113, 0), (124, 110, 0), (138, 107, 0)], [(13, 11), (10, 8.5), (6.5, 6.0)],
                'wolf_fur', segs=10, col=fur_dark)
    mb.add_tube([(106, 104, 0), (122, 100, 0), (133, 99, 0)], [(9.5, 6.5), (7.5, 5.5), (5.0, 4.0)],
                'wolf_fur', segs=8, col=fur_dark)
    mb.add_ellipsoid((140, 108, 0), (4.8, 4.0, 5.2), 'mane_hair', segs=8, rings=6, col=(0.18, 0.18, 0.20))
    for s in (-1, 1):
        mb.add_cone((128, 106, s * 5.5), (130, 96, s * 5.5), 2.2, 0.4, 'antler_bone', segs=6, col=(1.0, 0.98, 0.92))
        mb.add_ellipsoid((111, 118, s * 12.5), (3.8, 3.2, 2.5), 'gold_trim', segs=8, rings=6, col=(1.0, 0.85, 0.25), mat=1)
        mb.add_cone((94, 126, s * 12), (90, 150, s * 18), 7.5, 1.5, 'wolf_fur', segs=8, col=fur_dark)

    tail_pts = [(-76, 90, 0), (-96, 86, 0), (-116, 76, 0), (-132, 62, 0), (-142, 48, 0)]
    tail_r = [11.0, 15.0, 16.5, 13.0, 4.0]
    mb.add_tube(tail_pts, tail_r, 'wolf_fur', segs=10, col=fur_dark)

    leg_specs = [
        ([(48, 86, -24), (58, 56, -26), (62, 28, -25), (68, 8, -25)], [16, 11.5, 8.8, 9.5]),
        ([(46, 86, 24), (42, 56, 26), (40, 28, 25), (46, 8, 25)], [16, 11.5, 8.8, 9.5]),
        ([(-56, 84, -24), (-72, 58, -26), (-76, 30, -25), (-66, 8, -25)], [17, 12.5, 9.0, 9.5]),
        ([(-54, 84, 24), (-64, 58, 26), (-62, 30, 25), (-50, 8, 25)], [17, 12.5, 9.0, 9.5]),
    ]
    for pts, rads in leg_specs:
        mb.add_tube(pts, rads, 'wolf_fur', segs=10, col=fur)
        px, py, pz = pts[-1]
        mb.add_ellipsoid((px + 4, 5.5, pz), (12.0, 6.0, 10.0), 'wolf_fur', segs=10, rings=6, col=fur_dark)
        for ci in (-1, 0, 1):
            mb.add_cone((px + 12, 4.5, pz + ci * 4.5), (px + 20, 1.0, pz + ci * 5.2),
                        2.0, 0.3, 'antler_bone', segs=5, col=(0.95, 0.92, 0.85))

    mb.add_tube([(66, 94, 0), (54, 72, -26), (12, 74, -28), (-6, 112, -24)], [4.8] * 4, 'leather', segs=8, col=leather)
    mb.add_tube([(66, 94, 0), (54, 72, 26), (12, 74, 28), (-6, 112, 24)], [4.8] * 4, 'leather', segs=8, col=leather)
    mb.add_ellipsoid((70, 94, 0), (6.5, 8.5, 8.5), 'gold_trim', segs=10, rings=6, col=bronze)
    mb.add_box((-8, 114, 0), (38, 8, 36), 'leather', col=leather)
    mb.add_ellipsoid((14, 120, 0), (8, 11, 18), 'leather', segs=10, rings=6, col=leather)
    mb.add_ellipsoid((-30, 124, 0), (10, 14, 20), 'leather', segs=10, rings=6, col=leather)
    mb.add_tube([(-42, 118, -20), (-42, 118, 20)], [9.0, 9.0], 'cloth_royal', segs=10, col=(0.82, 0.68, 0.45))
    for s in (-1, 1):
        mb.add_box((-8, 96, s * 27), (26, 20, 6), 'leather', col=leather)
        mb.add_ellipsoid((-8, 96, s * 30.5), (4.0, 4.0, 2.0), 'gold_trim', segs=8, rings=6, col=bronze)

    return mb, {'seat_y': 68.0, 'seat_x': -8.0, 'mount_id': 'dire_wolf'}


# =====================================================================
#  3. Broodmother Spider (mount_spider.glb)
# =====================================================================
def build_mount_spider():
    mb = MeshBuilder()
    chitin = (0.95, 1.0, 0.96)
    chitin_dark = (0.58, 0.66, 0.62)
    bone = (0.98, 0.95, 0.88)
    leather = (0.85, 0.78, 0.72)
    glow = (0.55, 1.0, 0.72)

    mb.add_ellipsoid((36, 68, 0), (42, 26, 36), 'spider_chitin', segs=16, rings=10, col=chitin)
    mb.add_ellipsoid((44, 80, 0), (30, 14, 26), 'spider_chitin', segs=14, rings=8, col=chitin_dark)
    mb.add_ellipsoid((-8, 66, 0), (14, 12, 14), 'spider_chitin', segs=10, rings=6, col=chitin_dark)
    mb.add_ellipsoid((-68, 86, 0), (64, 44, 52), 'spider_chitin', segs=18, rings=12, rot=(0, 0, -0.18), col=chitin)
    for i in range(4):
        rx = -34 - i * 24
        ry = 122 + (1 if i == 1 else -i * 4)
        mb.add_ellipsoid((rx, ry, 0), (14, 8, 36 - i * 5), 'spider_chitin', segs=12, rings=6, col=chitin_dark)
        mb.add_ellipsoid((rx - 4, ry + 5, 0), (6.5, 4.0, 12 - i * 2), 'spirit_glow', segs=8, rings=6, col=glow, mat=1)

    eye_specs = [
        (74, 76, -10, 5.2), (74, 76, 10, 5.2),
        (70, 82, -19, 3.6), (70, 82, 19, 3.6),
        (76, 70, -18, 2.8), (76, 70, 18, 2.8),
    ]
    for ex, ey, ez, er in eye_specs:
        mb.add_ellipsoid((ex, ey, ez), (er, er, er), 'spirit_glow', segs=8, rings=6, col=glow, mat=1)
    for s in (-1, 1):
        mb.add_tube([(70, 62, s * 11), (86, 54, s * 13), (94, 40, s * 8), (92, 28, s * 4)],
                    [7.5, 6.0, 4.0, 1.0], 'spider_chitin', segs=8, col=chitin_dark)
        mb.add_tube([(66, 62, s * 22), (88, 66, s * 34), (104, 52, s * 30), (110, 34, s * 24)],
                    [5.5, 4.5, 3.6, 1.6], 'spider_chitin', segs=8, col=chitin)

    leg_defs = [
        (54, 92, 118, 72, 118, 108),
        (36, 48, 126, 86, 54, 130),
        (16, -2, 124, 90, -14, 132),
        (-2, -52, 118, 82, -84, 118),
    ]
    for s in (-1, 1):
        for ax, kx, ky, kz, fx, fz in leg_defs:
            p0 = (ax, 66, s * 26)
            p1 = ((ax + kx) * 0.5, 96, s * (26 + kz * 0.45))
            p2 = (kx, ky, s * kz)
            p3 = ((kx + fx) * 0.55, ky * 0.52, s * ((kz + fz) * 0.55))
            p4 = (fx, 10, s * fz)
            p5 = (fx + (4 if fx >= 0 else -4), 0.0, s * (fz + 4))
            mb.add_tube([p0, p1, p2, p3, p4, p5], [9.0, 7.6, 6.8, 5.4, 3.8, 1.6],
                        'spider_chitin', segs=8, col=chitin)
            mb.add_ellipsoid(p2, (8.0, 8.0, 8.0), 'spider_chitin', segs=8, rings=6, col=chitin_dark)
            mb.add_cone(p2, (kx, ky + 14, s * (kz + 6)), 4.2, 0.8, 'antler_bone', segs=6, col=bone)

    mb.add_box((14, 96, 0), (36, 8, 34), 'leather', col=leather)
    mb.add_ellipsoid((34, 104, 0), (8, 12, 18), 'antler_bone', segs=10, rings=6, col=bone)
    mb.add_ellipsoid((-10, 112, 0), (10, 18, 22), 'antler_bone', segs=10, rings=8, col=bone)
    for s in (-1, 1):
        mb.add_tube([(-6, 106, s * 18), (6, 116, s * 24), (22, 110, s * 22)],
                    [3.5, 4.2, 3.0], 'antler_bone', segs=7, col=bone)
        mb.add_tube([(14, 94, s * 18), (14, 52, s * 32), (14, 42, 0)],
                    [3.4, 3.4, 3.4], 'leather', segs=6, col=leather)

    return mb, {'seat_y': 66.0, 'seat_x': 12.0, 'mount_id': 'giant_spider'}


# =====================================================================
#  4. Warhorn Highland Elk (mount_elk.glb)
# =====================================================================
def build_mount_elk():
    mb = MeshBuilder()
    coat = (1.0, 0.96, 0.90)
    cream = (1.0, 0.98, 0.92)
    antler = (1.0, 0.97, 0.90)
    gold = (1.0, 0.96, 0.84)
    cloth = (1.0, 0.94, 0.90)
    leather = (0.90, 0.82, 0.76)

    torso_pts = [
        (-74, 112, 0), (-54, 118, 0), (-26, 118, 0), (0, 114, 0),
        (28, 118, 0), (56, 125, 0), (74, 120, 0)
    ]
    torso_r = [
        (14, 16), (25, 27), (28, 29), (26, 28),
        (28, 31), (32, 36), (22, 26)
    ]
    mb.add_tube(torso_pts, torso_r, 'elk_coat', segs=16, col=coat)

    mb.add_ellipsoid((58, 126, 0), (30, 36, 33), 'antler_bone', segs=14, rings=10, col=(0.90, 0.82, 0.70), ruffle=0.07, seed=7)
    for i in range(8):
        ang = -0.8 + (i / 7.0) * 1.6
        p0 = (70, 124 - abs(ang) * 12, math.sin(ang) * 24)
        p1 = (80, 96 - abs(ang) * 8, math.sin(ang) * 30)
        mb.add_cone(p0, p1, 8.5, 1.8, 'antler_bone', segs=7, col=(0.88, 0.78, 0.64))

    neck_pts = [(56, 130, 0), (70, 152, 0), (84, 174, 0), (96, 188, 0), (104, 192, 0)]
    neck_r = [(22, 26), (18, 22), (15, 18), (13, 15), (11, 13)]
    mb.add_tube(neck_pts, neck_r, 'elk_coat', segs=14, col=coat)

    head_pts = [(98, 192, 0), (114, 188, 0), (130, 180, 0), (142, 172, 0)]
    head_r = [(13, 14), (11, 12), (8.5, 9.5), (6.5, 7.2)]
    mb.add_tube(head_pts, head_r, 'elk_coat', segs=12, col=coat)
    mb.add_ellipsoid((144, 172, 0), (5.0, 5.2, 5.8), 'mane_hair', segs=8, rings=6, col=(0.24, 0.20, 0.18))
    for s in (-1, 1):
        mb.add_cone((98, 198, s * 10), (92, 218, s * 22), 5.2, 1.2, 'elk_coat', segs=7, col=coat)
        mb.add_ellipsoid((114, 190, s * 10.5), (3.0, 3.0, 2.2), 'mane_hair', segs=8, rings=6, col=(0.22, 0.20, 0.18))

    mb.add_cone((-74, 114, 0), (-92, 102, 0), 8.5, 3.0, 'antler_bone', segs=8, col=cream)

    # Grand branching highland antlers
    for s in (-1, 1):
        main_beam = [
            (102, 200, s * 8),
            (98, 216, s * 24),
            (84, 234, s * 48),
            (64, 252, s * 72),
            (46, 266, s * 88),
            (32, 278, s * 96),
        ]
        mb.add_tube(main_beam, [5.6, 5.0, 4.4, 3.8, 2.8, 1.0], 'antler_bone', segs=8, col=antler)
        tines = [
            [(99, 212, s * 18), (118, 224, s * 26), (130, 238, s * 28)],
            [(92, 224, s * 36), (108, 244, s * 46), (116, 260, s * 50)],
            [(76, 242, s * 58), (88, 264, s * 68), (94, 278, s * 72)],
            [(58, 256, s * 78), (64, 276, s * 86)],
            [(46, 266, s * 88), (22, 274, s * 102)],
        ]
        for tp in tines:
            rads = [3.6 - (i / max(len(tp) - 1, 1)) * 2.7 for i in range(len(tp))]
            mb.add_tube(tp, rads, 'antler_bone', segs=7, col=antler)
        mb.add_ellipsoid((98, 216, s * 24), (6.5, 6.5, 6.5), 'gold_trim', segs=8, rings=6, col=gold)

    leg_specs = [
        ([(56, 108, -19), (62, 72, -20), (66, 40, -19), (70, 12, -19), (71, 3, -19)], [13.0, 8.8, 6.2, 5.4, 6.8]),
        ([(54, 108, 19), (50, 72, 20), (46, 40, 19), (44, 12, 19), (45, 3, 19)], [13.0, 8.8, 6.2, 5.4, 6.8]),
        ([(-54, 106, -20), (-68, 72, -21), (-74, 42, -20), (-66, 12, -20), (-64, 3, -20)], [14.5, 9.8, 6.6, 5.6, 7.0]),
        ([(-52, 106, 20), (-60, 72, 21), (-60, 42, 20), (-48, 12, 20), (-46, 3, 20)], [14.5, 9.8, 6.6, 5.6, 7.0]),
    ]
    for pts, rads in leg_specs:
        mb.add_tube(pts[:-1], rads[:-1], 'elk_coat', segs=10, col=coat)
        hx, hy, hz = pts[-1]
        mb.add_cone((hx, 8.0, hz), (hx, 0.0, hz), 5.6, 7.2, 'mane_hair', segs=8, col=(0.28, 0.24, 0.22))

    # Gilded Royal Saddle, Browband & Slung Warhorn
    mb.add_ellipsoid((-6, 118, 0), (40, 24, 31), 'cloth_royal', segs=14, rings=10, col=cloth)
    for s in (-1, 1):
        mb.add_box((-8, 102, s * 29.5), (64, 24, 4.5), 'cloth_royal', rot=(s * 0.12, 0, 0), col=cloth)
        mb.add_box((-8, 90, s * 30.8), (66, 5.0, 5.2), 'gold_trim', rot=(s * 0.12, 0, 0), col=gold)
    mb.add_box((-6, 142, 0), (34, 8, 34), 'leather', col=leather)
    mb.add_ellipsoid((13, 147, 0), (5.5, 9.5, 16), 'gold_trim', segs=10, rings=8, col=gold)
    mb.add_ellipsoid((-25, 149, 0), (6.0, 11.5, 18), 'gold_trim', segs=10, rings=8, col=gold)
    mb.add_box((74, 116, 0), (16, 14, 46), 'gold_trim', rot=(0, 0, -0.25), col=gold)
    mb.add_box((112, 194, 0), (12, 5, 22), 'gold_trim', col=gold)
    horn_pts = [(-18, 134, 32), (-26, 120, 36), (-36, 106, 38), (-48, 98, 36), (-56, 98, 32)]
    mb.add_tube(horn_pts, [2.6, 4.2, 6.2, 8.8, 11.5], 'antler_bone', segs=10, col=cream)
    mb.add_ellipsoid((-56, 98, 32), (4.0, 12.2, 12.2), 'gold_trim', segs=10, rings=6, col=gold)
    mb.add_ellipsoid((-36, 106, 38), (4.5, 7.2, 7.2), 'gold_trim', segs=8, rings=6, col=gold)

    return mb, {'seat_y': 92.0, 'seat_x': -6.0, 'mount_id': 'warhorn_elk'}


# =====================================================================
#  5. Ancient Gnarled OSRS Spirit Tree (spirit_tree.glb)
# =====================================================================
def build_spirit_tree():
    mb = MeshBuilder()
    bark = (0.98, 0.96, 0.92)
    bark_dark = (0.72, 0.68, 0.64)
    leaf_a = (0.96, 1.0, 0.96)
    leaf_b = (0.82, 0.96, 0.88)
    glow = (0.68, 1.0, 0.84)

    trunk_pts = [
        (0, -18, 0), (4, 48, 3), (-6, 120, -4), (6, 195, 5),
        (-4, 275, -3), (2, 345, 2), (0, 390, 0)
    ]
    trunk_r = [76, 66, 56, 50, 44, 32, 16]
    mb.add_tube(trunk_pts, trunk_r, 'spirit_bark', segs=16, col=bark, y_ref=480.0, uv_v_scale=3.0)

    for i in range(7):
        ang = (i / 7.0) * TAU + 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        swirl = 0.38 if i % 2 == 0 else -0.32
        pts = [
            (ca * 32, 82 + (i % 3) * 14, sa * 32),
            (ca * 68 - sa * 16 * swirl, 42, sa * 68 + ca * 16 * swirl),
            (ca * 116 - sa * 38 * swirl, 16, sa * 116 + ca * 38 * swirl),
            (ca * 162 - sa * 52 * swirl, 4, sa * 162 + ca * 52 * swirl),
            (ca * 190 - sa * 56 * swirl, -16, sa * 190 + ca * 56 * swirl),
        ]
        mb.add_tube(pts, [26, 20, 14, 9, 4], 'spirit_bark', segs=9, col=bark, y_ref=480.0)

    # Carved glowing OSRS Spirit Face on +X front of trunk
    mb.add_tube([(44, 232, -32), (56, 240, -14), (60, 234, 0), (56, 240, 14), (44, 232, 32)],
                [9, 13, 12, 13, 9], 'spirit_bark', segs=8, col=bark_dark, y_ref=480.0)
    for s in (-1, 1):
        mb.add_ellipsoid((50, 214, s * 18), (9, 11, 12), 'spirit_bark', segs=10, rings=6, col=(0.35, 0.32, 0.28), y_ref=480.0)
        mb.add_ellipsoid((56, 214, s * 18), (6.5, 7.5, 9.0), 'spirit_glow', segs=10, rings=8, col=glow, mat=1)
        mb.add_ellipsoid((48, 194, s * 26), (11, 12, 13), 'spirit_bark', segs=8, rings=6, col=bark, y_ref=480.0)

    mb.add_tube([(52, 224, 0), (66, 202, 0), (68, 188, 0)], [9, 11, 8], 'spirit_bark', segs=8, col=bark, y_ref=480.0)

    for s in (-1, 1):
        mb.add_tube([(58, 182, s * 4), (60, 178, s * 18), (54, 166, s * 32), (44, 150, s * 38)],
                    [7.5, 8.5, 7.0, 3.5], 'spirit_bark', segs=7, col=bark, y_ref=480.0)
    for bi in range(-2, 3):
        bz = bi * 11
        bx = 58 - abs(bi) * 3.5
        mb.add_tube([(bx, 156, bz), (bx + 4, 128, bz * 1.15), (bx - 2, 98, bz * 0.9), (bx - 8, 72, bz * 0.5)],
                    [8.5, 7.5, 5.5, 2.5], 'spirit_bark', segs=7, col=bark, y_ref=480.0)
    mb.add_ellipsoid((54, 168, 0), (7, 9, 14), 'spirit_glow', segs=10, rings=6, col=glow, mat=1)

    bough_tips = []
    for i in range(5):
        ang = (i / 5.0) * TAU + 0.4
        ca, sa = math.cos(ang), math.sin(ang)
        h0 = 285 + (i % 2) * 35
        pts = [
            (ca * 22, h0, sa * 22),
            (ca * 78, h0 + 55, sa * 78),
            (ca * 138, h0 + 95, sa * 138),
            (ca * 176, h0 + 115, sa * 176),
        ]
        mb.add_tube(pts, [24, 17, 11, 5], 'spirit_bark', segs=9, col=bark, y_ref=480.0)
        bough_tips.append(pts[2])
        bough_tips.append(pts[3])

    canopy_blobs = [
        ((0, 468, 0), (132, 76, 132), leaf_a, 1),
        ((0, 506, 0), (92, 54, 92), leaf_a, 2),
    ]
    for idx, tip in enumerate(bough_tips):
        tx, ty, tz = tip
        r_h = 84 if idx % 2 == 1 else 68
        r_v = 56 if idx % 2 == 1 else 48
        canopy_blobs.append(((tx, ty + 28, tz), (r_h, r_v, r_h), leaf_a if idx % 2 == 0 else leaf_b, idx + 5))
    for i in range(8):
        ang = (i / 8.0) * TAU + 0.18
        ca, sa = math.cos(ang), math.sin(ang)
        canopy_blobs.append(((ca * 145, 345 + (i % 3) * 28, sa * 145), (68, 44, 68),
                             leaf_b if i % 2 == 0 else leaf_a, 20 + i))

    for center, rad, col, seed in canopy_blobs:
        mb.add_ellipsoid(center, rad, 'spirit_leaf', segs=12, rings=8, col=col,
                         y_ref=520.0, ruffle=0.14, seed=seed)

    for i in range(10):
        ang = (i / 10.0) * TAU + 0.35
        r_orb = 115 + (i % 3) * 42
        y_orb = 110 + (i % 5) * 68
        mb.add_ellipsoid((math.cos(ang) * r_orb, y_orb, math.sin(ang) * r_orb),
                         (8.5, 8.5, 8.5), 'spirit_glow', segs=8, rings=6, col=glow, mat=1)

    return mb, {'landmark': 'spirit_tree', 'height': 540.0}


# =====================================================================
#  6. Wooden River Jetty with Carved Dugout Canoe & Paddle Rack (canoe_station.glb)
# =====================================================================
def build_canoe_station():
    mb = MeshBuilder()
    jetty = (0.98, 0.95, 0.90)
    jetty_dark = (0.76, 0.72, 0.66)
    canoe_col = (1.0, 0.96, 0.90)
    trim_col = (0.45, 0.85, 0.95)
    rope = (0.96, 0.92, 0.84)
    iron = (0.65, 0.68, 0.74)
    lantern_glow = (1.0, 0.88, 0.45)

    piling_xs = [-108, -42, 24, 84]
    piling_zs = [-62, 28]
    for px in piling_xs:
        for pz in piling_zs:
            top_y = 62 if (px in (-108, 84)) else 40
            mb.add_cone((px, -45, pz), (px, top_y, pz), 10.5, 9.2, 'jetty_wood', segs=10, col=jetty_dark)
            if top_y > 50:
                mb.add_ellipsoid((px, 48, pz), (11.5, 6.0, 11.5), 'hemp_rope', segs=10, rings=6, col=rope)

    for pz in (-56, -17, 22):
        mb.add_box((-12, 24, pz), (218, 12, 11), 'jetty_wood', col=jetty_dark)
    for px in piling_xs:
        mb.add_box((px, 18, -17), (12, 12, 102), 'jetty_wood', col=jetty_dark)

    for i in range(15):
        px = -114 + i * 14.5
        dy = (i % 3 - 1) * 0.4
        shade = 0.94 + (i % 4) * 0.02
        mb.add_box((px, 33.5 + dy, -17), (12.8, 5.5, 104), 'jetty_wood',
                   col=(jetty[0] * shade, jetty[1] * shade, jetty[2] * shade))

    mb.add_box((-12, 40, -64), (206, 7, 8), 'jetty_wood', col=jetty)

    # Carved wooden dugout canoe moored alongside jetty
    cz = 76.0
    for sx in (-62, 54):
        mb.add_box((sx, 3, cz - 8), (10, 6, 78), 'jetty_wood', col=jetty_dark)

    stations = [
        (-128, 36, 0.0, 0.0),
        (-102, 26, 13.0, 18.0),
        (-66,  22, 23.0, 22.0),
        (-22,  21, 27.0, 23.0),
        (22,   21, 27.0, 23.0),
        (66,   22, 23.0, 22.0),
        (102,  26, 13.0, 18.0),
        (128,  36, 0.0, 0.0),
    ]
    outer_rings = []
    inner_rings = []
    prof_n = 8
    for si, (sx, rim_y, hw, depth) in enumerate(stations):
        u_s = si / float(len(stations) - 1)
        o_ring = []
        i_ring = []
        for pi in range(prof_n + 1):
            t = pi / float(prof_n)
            ang = t * math.pi
            dz = -math.cos(ang) * hw
            dy = -math.sin(ang) * depth
            op = (sx, rim_y + dy, cz + dz)
            o_ring.append(mb.add_vert(op, cell_uv('canoe_wood', u_s, t),
                                      mb._shade(canoe_col, op[1], -math.sin(ang) * 0.4, 160.0)))
            ihw = max(hw - 4.2, 0.0)
            idep = max(depth - 4.5, 0.0)
            ip = (sx, rim_y + 1.0 - math.sin(ang) * idep, cz - math.cos(ang) * ihw)
            i_ring.append(mb.add_vert(ip, cell_uv('canoe_wood', u_s, t),
                                      mb._shade((0.76, 0.70, 0.64), ip[1], 0.3, 160.0)))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)

    for si in range(len(stations) - 1):
        for pi in range(prof_n):
            mb.add_quad(outer_rings[si][pi], outer_rings[si + 1][pi],
                        outer_rings[si + 1][pi + 1], outer_rings[si][pi + 1], 0)
            mb.add_quad(inner_rings[si][pi], inner_rings[si][pi + 1],
                        inner_rings[si + 1][pi + 1], inner_rings[si + 1][pi], 0)
        mb.add_quad(outer_rings[si][0], inner_rings[si][0],
                    inner_rings[si + 1][0], outer_rings[si + 1][0], 0)
        mb.add_quad(outer_rings[si][prof_n], outer_rings[si + 1][prof_n],
                    inner_rings[si + 1][prof_n], inner_rings[si][prof_n], 0)

    for bx, bw in [(-56, 42), (0, 50), (56, 42)]:
        mb.add_box((bx, 18, cz), (14, 4.2, bw), 'jetty_wood', col=jetty)
    for s in (-1, 1):
        mb.add_tube([(-98, 25, cz + s * 13), (-50, 21, cz + s * 25), (0, 20, cz + s * 28),
                     (50, 21, cz + s * 25), (98, 25, cz + s * 13)],
                    [2.4] * 5, 'cloth_royal', segs=6, col=trim_col)

    mb.add_tube([(84, 48, 28), (94, 34, 48), (108, 28, 66), (122, 34, cz)],
                [2.6, 2.4, 2.4, 2.6], 'hemp_rope', segs=7, col=rope)

    # Standing Timber A-Frame Paddle Rack with 3 Carved Paddles
    rx, rz = -56, -42
    for s in (-1, 1):
        mb.add_cone((rx + s * 32, 36, rz - 12), (rx + s * 26, 118, rz), 4.5, 3.8, 'jetty_wood', segs=7, col=jetty_dark)
        mb.add_cone((rx + s * 32, 36, rz + 12), (rx + s * 26, 118, rz), 4.5, 3.8, 'jetty_wood', segs=7, col=jetty_dark)
    mb.add_box((rx, 114, rz), (66, 6, 7), 'jetty_wood', col=jetty)
    mb.add_box((rx, 66, rz), (68, 5.5, 6.5), 'jetty_wood', col=jetty)

    for pi, px_off in enumerate((-18, 0, 18)):
        px = rx + px_off
        tilt = -0.18 + pi * 0.03
        mb.add_tube([(px, 42, rz + 9), (px, 84, rz + 4), (px, 128, rz - 2)],
                    [2.2, 2.2, 2.1], 'canoe_wood', segs=7, col=canoe_col)
        mb.add_box((px, 129, rz - 2), (12, 3.5, 3.5), 'canoe_wood', col=canoe_col)
        mb.add_ellipsoid((px, 54, rz + 8), (7.5, 18.0, 2.2), 'canoe_wood', segs=10, rings=6,
                         rot=(tilt, 0, 0), col=canoe_col)
        mb.add_box((px, 76, rz + 5), (5.0, 8.0, 5.0), 'hemp_rope', col=rope)

    mb.add_box((16, 48, -42), (26, 24, 24), 'jetty_wood', rot=(0, 0.18, 0), col=jetty)
    mb.add_ellipsoid((48, 40, -34), (13, 6, 13), 'hemp_rope', segs=10, rings=6, col=rope)
    mb.add_ellipsoid((48, 45, -34), (10, 5, 10), 'hemp_rope', segs=10, rings=6, col=rope)

    # Tall River Lantern Post with Warm Glowing Lantern
    lx, lz = 76, -54
    mb.add_cone((lx, 34, lz), (lx, 174, lz), 7.5, 5.5, 'jetty_wood', segs=8, col=jetty_dark)
    mb.add_box((lx - 14, 166, lz), (36, 5.5, 5.5), 'jetty_wood', col=jetty)
    mb.add_cone((lx - 2, 144, lz), (lx - 18, 165, lz), 3.0, 3.0, 'jetty_wood', segs=6, col=jetty_dark)
    lan_x = lx - 28
    mb.add_cone((lan_x, 165, lz), (lan_x, 152, lz), 1.4, 1.4, 'steel_barding', segs=6, col=iron)
    mb.add_cone((lan_x, 152, lz), (lan_x, 145, lz), 3.0, 11.0, 'steel_barding', segs=8, col=iron)
    mb.add_ellipsoid((lan_x, 136, lz), (7.5, 9.5, 7.5), 'gold_trim', segs=10, rings=6, col=lantern_glow, mat=1)
    mb.add_cone((lan_x, 126, lz), (lan_x, 122, lz), 9.0, 4.0, 'steel_barding', segs=8, col=iron)

    return mb, {'landmark': 'canoe_station', 'height': 175.0}


MODELS = [
    ('mount_horse', build_mount_horse),
    ('mount_dire_wolf', build_mount_dire_wolf),
    ('mount_spider', build_mount_spider),
    ('mount_elk', build_mount_elk),
    ('spirit_tree', build_spirit_tree),
    ('canoe_station', build_canoe_station),
]


# =====================================================================
#  Blender mesh creation, glTF/GLB export, and EEVEE preview
# =====================================================================
def clear_scene(bpy):
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_materials(bpy, atlas_path, normal_path):
    mat0 = bpy.data.materials.new('RS_Mounts')
    mat0.use_nodes = True
    nt = mat0.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.85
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
    nimg = bpy.data.images.load(normal_path)
    nimg.colorspace_settings.name = 'Non-Color'
    ntex = nt.nodes.new('ShaderNodeTexImage')
    ntex.image = nimg
    nmap = nt.nodes.new('ShaderNodeNormalMap')
    nmap.inputs['Strength'].default_value = 1.15
    nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    mat0.use_backface_culling = False

    mat1 = bpy.data.materials.new('RS_MountsGlow')
    mat1.use_nodes = True
    nt1 = mat1.node_tree
    bsdf1 = nt1.nodes.get('Principled BSDF')
    bsdf1.inputs['Roughness'].default_value = 0.35
    bsdf1.inputs['Metallic'].default_value = 0.0
    vc1 = nt1.nodes.new('ShaderNodeVertexColor')
    vc1.layer_name = 'Col'
    nt1.links.new(vc1.outputs['Color'], bsdf1.inputs['Base Color'])
    if 'Emission Color' in bsdf1.inputs:
        nt1.links.new(vc1.outputs['Color'], bsdf1.inputs['Emission Color'])
        bsdf1.inputs['Emission Strength'].default_value = 1.8
    mat1.use_backface_culling = False
    return mat0, mat1


def mb_to_blender(bpy, mb, name, mat0, mat1):
    verts_b = [(p[0], -p[2], p[1]) for p in mb.pos]
    norms = mb.compute_normals()
    norms_b = [(n[0], -n[2], n[1]) for n in norms]

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts_b, [], mb.tris)
    has_glow = any(m == 1 for m in mb.tri_mat)
    mesh.materials.append(mat0)
    if has_glow:
        mesh.materials.append(mat1)

    uv_layer = mesh.uv_layers.new(name='UVMap')
    colattr = mesh.color_attributes.new(name='Col', type='BYTE_COLOR', domain='CORNER')
    loops = mesh.loops
    for pi, poly in enumerate(mesh.polygons):
        poly.use_smooth = True
        poly.material_index = mb.tri_mat[pi] if has_glow else 0
        for li in poly.loop_indices:
            vi = loops[li].vertex_index
            u, v = mb.uv[vi]
            uv_layer.data[li].uv = (u, 1.0 - v)
            c = mb.col[vi]
            colattr.data[li].color = (c[0], c[1], c[2], 1.0)
    mesh.color_attributes.active_color = colattr
    mesh.color_attributes.render_color_index = 0
    mesh.normals_split_custom_set_from_vertices(norms_b)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj, mesh, has_glow


def export_glb(bpy, name, out_dir, has_glow):
    tmp = tempfile.mkdtemp(prefix='rs_mounts_')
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

    gltf['images'] = [{'uri': 'mounts/mounts_atlas.png'}, {'uri': 'mounts/mounts_normal.png'}]
    gltf['textures'] = [{'source': 0, 'sampler': 0}, {'source': 1, 'sampler': 0}]
    gltf['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]

    mat0 = {
        'name': 'RS_Mounts',
        'doubleSided': True,
        'pbrMetallicRoughness': {
            'baseColorFactor': [1.0, 1.0, 1.0, 1.0],
            'baseColorTexture': {'index': 0, 'texCoord': 0},
            'metallicFactor': 0.0,
            'roughnessFactor': 0.85,
        },
        'normalTexture': {'index': 1, 'texCoord': 0, 'scale': 1.0},
    }
    if has_glow:
        mat1 = {
            'name': 'RS_MountsGlow',
            'doubleSided': True,
            'pbrMetallicRoughness': {
                'baseColorFactor': [1.0, 1.0, 1.0, 1.0],
                'metallicFactor': 0.0,
                'roughnessFactor': 0.35,
            },
            'emissiveFactor': [0.55, 0.92, 0.72] if name != 'canoe_station' else [1.0, 0.82, 0.38],
        }
        gltf['materials'] = [mat0, mat1]
    else:
        gltf['materials'] = [mat0]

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
    os.makedirs(out_dir, exist_ok=True)
    with open(out_path, 'wb') as f:
        f.write(glb)
    return out_path


def render_preview(bpy, mb, out_png, size=512):
    from mathutils import Vector
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.image_settings.file_format = 'PNG'
    world = bpy.data.worlds.new('RS_PrevWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.14, 0.18, 0.22, 1.0)
        bg.inputs[1].default_value = 0.9
    scene.world = world

    xs = [p[0] for p in mb.pos]
    ys = [-p[2] for p in mb.pos]
    zs = [p[1] for p in mb.pos]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    cz = 0.5 * (min(zs) + max(zs))
    span = max(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs), 100.0)

    cam_data = bpy.data.cameras.new('PrevCam')
    cam_data.lens = 42.0
    cam_data.clip_end = span * 20.0
    cam = bpy.data.objects.new('PrevCam', cam_data)
    scene.collection.objects.link(cam)
    cam.location = (cx + span * 1.15, cy - span * 1.25, cz + span * 0.62)
    direction = Vector((cx, cy, cz)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam

    sun_data = bpy.data.lights.new('Sun', type='SUN')
    sun_data.energy = 3.2
    sun = bpy.data.objects.new('Sun', sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(48), math.radians(15), math.radians(-35))

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def main():
    import bpy
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    only = None
    previews_dir = None
    i = 0
    while i < len(argv):
        if argv[i] == '--only' and i + 1 < len(argv):
            only = set(argv[i + 1].split(','))
            i += 2
        elif argv[i] == '--previews' and i + 1 < len(argv):
            previews_dir = argv[i + 1]
            i += 2
        else:
            i += 1

    os.makedirs(ASSET_DIR, exist_ok=True)
    atlas_path, normal_path = generate_atlas(ASSET_DIR)

    manifest_models = []
    for name, fn in MODELS:
        if only and name not in only:
            continue
        clear_scene(bpy)
        mat0, mat1 = make_materials(bpy, atlas_path, normal_path)
        mb, meta = fn()
        obj, mesh, has_glow = mb_to_blender(bpy, mb, name, mat0, mat1)
        out_path = export_glb(bpy, name, ASSET_DIR, has_glow)
        size_bytes = os.path.getsize(out_path)

        xs = [p[0] for p in mb.pos]
        ys = [p[1] for p in mb.pos]
        zs = [p[2] for p in mb.pos]
        bounds = {
            'min': [round(min(xs), 1), round(min(ys), 1), round(min(zs), 1)],
            'max': [round(max(xs), 1), round(max(ys), 1), round(max(zs), 1)],
        }
        entry = {
            'name': f'mounts/{name}',
            'src': 'tools/blender/rs_mount_models.py',
            'dst': f'assets/models/mounts/{name}.glb',
            'bytes': size_bytes,
            'rigged': False,
            'homegrown': True,
            'vertices': len(mb.pos),
            'tris': len(mb.tris),
            'bounds': bounds,
            'texture': 'assets/models/mounts/mounts_atlas.png',
            'normalMap': 'assets/models/mounts/mounts_normal.png',
            'meta': meta,
        }
        manifest_models.append(entry)
        print(f'[ok] {name}.glb: {size_bytes:,} B | {len(mb.pos)} verts | {len(mb.tris)} tris | bounds={bounds}')

        if previews_dir:
            render_preview(bpy, mb, os.path.join(previews_dir, f'{name}.png'), size=512)

    if not only:
        sub_manifest = {
            'generator': 'tools/blender/rs_mount_models.py',
            'atlas': 'assets/models/mounts/mounts_atlas.png',
            'normalMap': 'assets/models/mounts/mounts_normal.png',
            'ok': len(manifest_models),
            'models': manifest_models,
        }
        sub_path = os.path.join(ASSET_DIR, 'manifest.json')
        with open(sub_path, 'w') as f:
            json.dump(sub_manifest, f, indent=2)
            f.write('\n')
        print(f'[manifest] wrote {sub_path}')

        top_path = os.path.join(REPO_ROOT, 'assets', 'models', 'manifest.json')
        with open(top_path, 'r') as f:
            top = json.load(f)
        top['mounts'] = sub_manifest
        with open(top_path, 'w') as f:
            json.dump(top, f, indent=2)
            f.write('\n')
        print(f'[manifest] updated {top_path}')


if __name__ == '__main__':
    main()


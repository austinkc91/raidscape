#!/usr/bin/env python3
"""
Raidscape Home-Grown AAA Sunlit OSRS 3D Monster Pack Generator (Blender 5.2.2 LTS).

Builds 8 sculpted, organic, mobile-friendly (~1.8k-3.8k tris), fully rigged .glb
monsters with sunlit OSRS PBR vertex-colored materials and 8 combat animation clips
(Idle, Walk, Alert, Attack, Cast, Slam, Hit, Death):

  1. mob_goblin.glb      - Goblin Marauder (hunched, horned helm, scimitar & buckler)
  2. mob_skeleton.glb    - Crypt Skeleton (sculpted skull, ribcage, pauldrons, broadsword & shield)
  3. mob_bandit.glb      - Highway Bandit (hooded rogue, cloak, twin curved cutlasses)
  4. mob_wolf.glb        - Dire Timber Wolf (quadruped, fur ruff, spine ridges, fangs)
  5. mob_troll.glb       - Mountain Troll (hulking moss-backed brute, tusks, gnarled club)
  6. mob_frost_giant.glb - Frost Giant (horned frost helm, beard, ice crests, greataxe)
  7. mob_wraith.glb      - Hollow Wraith (spectral cowl, tattered cloak ribbons, scythe)
  8. mob_dark_knight.glb - Dark Knight (fluted black plate, horned greathelm, greatsword)
"""
import bpy
import bmesh
import math
import os
import json
import struct
from mathutils import Vector, Matrix, Euler, Quaternion

TAU = math.tau
FPS = 30
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
OUT_DIR = os.path.join(REPO_ROOT, 'assets', 'models', 'enemies')

def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4

def hex_col(h, mul=1.0):
    h = h.lstrip('#')
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (
        min(1.0, max(0.0, srgb_to_linear(r) * mul)),
        min(1.0, max(0.0, srgb_to_linear(g) * mul)),
        min(1.0, max(0.0, srgb_to_linear(b) * mul)),
        1.0,
    )

def mix_col(a, b, t):
    t = min(1.0, max(0.0, t))
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        1.0,
    )

def hash_noise(x, y, z):
    v = math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453
    return v - math.floor(v)

def _ortho_frame(tangent, ref=Vector((1.0, 0.0, 0.0))):
    t = tangent.normalized()
    if abs(t.dot(ref)) > 0.92:
        ref = Vector((0.0, 1.0, 0.0))
    n = t.cross(ref).normalized()
    b = t.cross(n).normalized()
    return n, b

class SculptBuilder:
    """Builds smooth-shaded organic geometry with per-vertex bone weights & vertex colors."""

    def __init__(self, bone_names):
        self.bone_names = list(bone_names)
        self.bone_idx = {n: i for i, n in enumerate(self.bone_names)}
        self.bm = bmesh.new()
        self.color_layer = self.bm.loops.layers.color.new('Color')
        self.deform_layer = self.bm.verts.layers.deform.new()

    def _assign_weights(self, vert, weights):
        d = vert[self.deform_layer]
        total = 0.0
        pairs = []
        for bname, w in weights.items():
            if w > 0.001 and bname in self.bone_idx:
                pairs.append((self.bone_idx[bname], float(w)))
                total += float(w)
        if total <= 0.0:
            d[0] = 1.0
            return
        for bi, w in pairs:
            d[bi] = w / total

    def _paint_face(self, face, base_col, mat_idx=0, ao_z=0.0, grad_top=None, z_min=0.0, z_max=2.0):
        face.material_index = mat_idx
        face.smooth = True
        for loop in face.loops:
            co = loop.vert.co
            col = base_col
            if grad_top is not None:
                t = (co.z - z_min) / max(0.001, z_max - z_min)
                col = mix_col(base_col, grad_top, t)
            n_var = (hash_noise(co.x * 7.1, co.y * 7.1, co.z * 7.1) - 0.5) * 0.08
            sun = 0.88 + 0.18 * max(0.0, min(1.0, (co.z - ao_z) * 0.55)) + n_var
            loop[self.color_layer] = (
                min(1.0, max(0.0, col[0] * sun)),
                min(1.0, max(0.0, col[1] * sun)),
                min(1.0, max(0.0, col[2] * sun)),
                1.0,
            )

    def add_loft(self, rings, segs, col, weights, mat_idx=0, cap_start=True, cap_end=True,
                 profile_fn=None, grad_top=None, noise_amp=0.0):
        ring_verts = []
        zs = [r[0][2] for r in rings]
        z_min, z_max = min(zs), max(zs)
        for ri, rspec in enumerate(rings):
            c = Vector(rspec[0])
            rx, ry = float(rspec[1]), float(rspec[2])
            rot = rspec[3] if len(rspec) > 3 and rspec[3] is not None else (0.0, 0.0, 0.0)
            rw = rspec[4] if len(rspec) > 4 and rspec[4] is not None else weights
            if isinstance(rot, (int, float)):
                rmat = Euler((0.0, float(rot), 0.0), 'XYZ').to_matrix()
            else:
                rmat = Euler(rot, 'XYZ').to_matrix()
            verts = []
            for s in range(segs):
                ang = TAU * s / segs
                px = math.cos(ang) * rx
                py = math.sin(ang) * ry
                if profile_fn is not None:
                    px, py = profile_fn(ang, px, py, ri, len(rings))
                p = c + (rmat @ Vector((px, py, 0.0)))
                if noise_amp > 0.0:
                    nv = (hash_noise(p.x * 11.3, p.y * 11.3, p.z * 11.3) - 0.5) * 2.0 * noise_amp
                    p += (rmat @ Vector((math.cos(ang), math.sin(ang), 0.0))) * nv
                v = self.bm.verts.new(p)
                self._assign_weights(v, rw)
                verts.append(v)
            ring_verts.append(verts)
        faces = []
        for ri in range(len(ring_verts) - 1):
            r0, r1 = ring_verts[ri], ring_verts[ri + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((r0[s], r0[sn], r1[sn], r1[s])))
                except ValueError:
                    pass
        if cap_start and len(ring_verts) > 0:
            vc = self.bm.verts.new(Vector(rings[0][0]))
            rw0 = rings[0][4] if len(rings[0]) > 4 and rings[0][4] is not None else weights
            self._assign_weights(vc, rw0)
            r0 = ring_verts[0]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((vc, r0[sn], r0[s])))
                except ValueError:
                    pass
        if cap_end and len(ring_verts) > 0:
            vc = self.bm.verts.new(Vector(rings[-1][0]))
            rwe = rings[-1][4] if len(rings[-1]) > 4 and rings[-1][4] is not None else weights
            self._assign_weights(vc, rwe)
            re = ring_verts[-1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((vc, re[s], re[sn])))
                except ValueError:
                    pass
        for f in faces:
            self._paint_face(f, col, mat_idx=mat_idx, ao_z=z_min, grad_top=grad_top, z_min=z_min, z_max=z_max)

    def add_tube(self, pts, radii, segs, col, weights_list, mat_idx=0, cap_start=True, cap_end=True,
                 flatten_y=1.0, grad_top=None, noise_amp=0.0):
        npts = len(pts)
        vpts = [Vector(p) for p in pts]
        zs = [p.z for p in vpts]
        z_min, z_max = min(zs), max(zs)
        wlist = [weights_list] * npts if isinstance(weights_list, dict) else weights_list
        ring_verts = []
        prev_n = None
        for i in range(npts):
            if i == 0:
                tang = vpts[1] - vpts[0]
            elif i == npts - 1:
                tang = vpts[-1] - vpts[-2]
            else:
                tang = vpts[i + 1] - vpts[i - 1]
            if tang.length < 1e-6:
                tang = Vector((0.0, 0.0, 1.0))
            tang.normalize()
            if prev_n is None:
                n, b = _ortho_frame(tang)
            else:
                n = prev_n - tang * prev_n.dot(tang)
                if n.length < 1e-5:
                    n, b = _ortho_frame(tang)
                else:
                    n.normalize()
                    b = tang.cross(n).normalized()
            prev_n = n
            rad = radii[i]
            r1, r2 = (float(rad[0]), float(rad[1])) if isinstance(rad, (tuple, list)) else (float(rad), float(rad) * flatten_y)
            verts = []
            for s in range(segs):
                ang = TAU * s / segs
                offset = n * (math.cos(ang) * r1) + b * (math.sin(ang) * r2)
                p = vpts[i] + offset
                if noise_amp > 0.0 and offset.length > 1e-5:
                    nv = (hash_noise(p.x * 13.7, p.y * 13.7, p.z * 13.7) - 0.5) * 2.0 * noise_amp
                    p += offset.normalized() * nv
                v = self.bm.verts.new(p)
                self._assign_weights(v, wlist[i])
                verts.append(v)
            ring_verts.append(verts)
        faces = []
        for i in range(npts - 1):
            r0, r1 = ring_verts[i], ring_verts[i + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((r0[s], r0[sn], r1[sn], r1[s])))
                except ValueError:
                    pass
        if cap_start:
            vc = self.bm.verts.new(vpts[0])
            self._assign_weights(vc, wlist[0])
            r0 = ring_verts[0]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((vc, r0[sn], r0[s])))
                except ValueError:
                    pass
        if cap_end:
            vc = self.bm.verts.new(vpts[-1])
            self._assign_weights(vc, wlist[-1])
            re = ring_verts[-1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((vc, re[s], re[sn])))
                except ValueError:
                    pass
        for f in faces:
            self._paint_face(f, col, mat_idx=mat_idx, ao_z=z_min, grad_top=grad_top, z_min=z_min, z_max=z_max)

    def add_sculpt_ellipsoid(self, center, rx, ry, rz, col, weights, segs=16, rings=9,
                             mat_idx=0, rot=(0, 0, 0), deform_fn=None, grad_top=None):
        c = Vector(center)
        rmat = Euler(rot, 'XYZ').to_matrix()
        grid = []
        z_min, z_max = c.z - rz, c.z + rz
        def make_v(ux, uy, uz):
            px, py, pz = ux * rx, uy * ry, uz * rz
            if deform_fn is not None:
                px, py, pz = deform_fn(ux, uy, uz, px, py, pz)
            p = c + (rmat @ Vector((px, py, pz)))
            v = self.bm.verts.new(p)
            self._assign_weights(v, weights)
            return v
        v_bot = make_v(0.0, 0.0, -1.0)
        v_top = make_v(0.0, 0.0, 1.0)
        for ri in range(1, rings):
            phi = -math.pi * 0.5 + math.pi * ri / rings
            cp, sp = math.cos(phi), math.sin(phi)
            row = []
            for s in range(segs):
                th = TAU * s / segs
                row.append(make_v(cp * math.cos(th), cp * math.sin(th), sp))
            grid.append(row)
        faces = []
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                faces.append(self.bm.faces.new((v_bot, grid[0][sn], grid[0][s])))
            except ValueError:
                pass
        for ri in range(len(grid) - 1):
            r0, r1 = grid[ri], grid[ri + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    faces.append(self.bm.faces.new((r0[s], r0[sn], r1[sn], r1[s])))
                except ValueError:
                    pass
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                faces.append(self.bm.faces.new((v_top, grid[-1][s], grid[-1][sn])))
            except ValueError:
                pass
        for f in faces:
            self._paint_face(f, col, mat_idx=mat_idx, ao_z=z_min, grad_top=grad_top, z_min=z_min, z_max=z_max)

    def add_horn(self, base, dir1, dir2, tip, r_base, segs, col, weights, mat_idx=0, grad_top=None):
        p0, p1, p2, p3 = Vector(base), Vector(dir1), Vector(dir2), Vector(tip)
        pts, rads = [], []
        steps = 9
        for i in range(steps + 1):
            t = i / steps
            mt = 1.0 - t
            p = (mt**3) * p0 + 3 * (mt**2) * t * p1 + 3 * mt * (t**2) * p2 + (t**3) * p3
            pts.append(p)
            rads.append(max(0.004, r_base * ((1.0 - t) ** 1.15)))
        self.add_tube(pts, rads, segs, col, weights, mat_idx=mat_idx, cap_start=True, cap_end=True, grad_top=grad_top)

    def add_blade(self, origin, direction, length, width, thickness, col, weights,
                  mat_idx=1, curve=0.0, rot_twist=0.0):
        o = Vector(origin)
        d = Vector(direction).normalized()
        n, b = _ortho_frame(d, Vector((0, 0, 1)))
        if rot_twist != 0.0:
            q = Quaternion(d, rot_twist)
            n = q @ n
            b = q @ b
        steps = 9
        rings = []
        for i in range(steps + 1):
            t = i / steps
            w = width * (1.0 - 0.12 * t if t < 0.78 else max(0.02, (1.0 - t) / 0.22))
            th = thickness * (1.0 - 0.65 * t)
            off = curve * (t * t) * n
            c = o + d * (length * t) + off
            v0 = self.bm.verts.new(c + n * w)
            v1 = self.bm.verts.new(c + b * th)
            v2 = self.bm.verts.new(c - n * (w * 0.75))
            v3 = self.bm.verts.new(c - b * th)
            for v in (v0, v1, v2, v3):
                self._assign_weights(v, weights)
            rings.append((v0, v1, v2, v3))
        faces = []
        for i in range(steps):
            r0, r1 = rings[i], rings[i + 1]
            for k in range(4):
                kn = (k + 1) % 4
                try:
                    faces.append(self.bm.faces.new((r0[k], r0[kn], r1[kn], r1[k])))
                except ValueError:
                    pass
        tip = self.bm.verts.new(o + d * (length * 1.08) + n * (curve * 1.15))
        self._assign_weights(tip, weights)
        re = rings[-1]
        for k in range(4):
            kn = (k + 1) % 4
            try:
                faces.append(self.bm.faces.new((re[k], re[kn], tip)))
            except ValueError:
                pass
        for f in faces:
            self._paint_face(f, col, mat_idx=mat_idx)

    def add_shield(self, center, normal_dir, up_dir, rx, rz, depth, col_face, col_rim, weights):
        c = Vector(center)
        fwd = Vector(normal_dir).normalized()
        up = Vector(up_dir).normalized()
        side = up.cross(fwd).normalized()
        up = fwd.cross(side).normalized()
        segs = 16
        inner, outer = [], []
        back_c = self.bm.verts.new(c - fwd * (depth * 0.5))
        front_c = self.bm.verts.new(c + fwd * (depth * 1.35))
        self._assign_weights(back_c, weights)
        self._assign_weights(front_c, weights)
        for s in range(segs):
            ang = TAU * s / segs
            sx = math.cos(ang) * rx
            sz = math.sin(ang) * rz
            if sz < 0:
                sx *= (1.0 + sz / max(0.01, rz) * 0.35)
            bow = fwd * (depth * 0.65 * (1.0 - (sx / max(0.01, rx)) ** 2))
            p_in = c + side * (sx * 0.82) + up * (sz * 0.82) + bow
            p_out = c + side * sx + up * sz + bow * 0.45
            vi = self.bm.verts.new(p_in)
            vo = self.bm.verts.new(p_out)
            self._assign_weights(vi, weights)
            self._assign_weights(vo, weights)
            inner.append(vi)
            outer.append(vo)
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                f1 = self.bm.faces.new((front_c, inner[s], inner[sn]))
                self._paint_face(f1, col_face, mat_idx=0)
                f2 = self.bm.faces.new((inner[s], outer[s], outer[sn], inner[sn]))
                self._paint_face(f2, col_rim, mat_idx=1)
                f3 = self.bm.faces.new((back_c, outer[sn], outer[s]))
                self._paint_face(f3, col_face, mat_idx=0)
            except ValueError:
                pass

    def add_fur_tuft(self, base, tip, width, col, weights, mat_idx=0):
        b, t = Vector(base), Vector(tip)
        d = t - b
        if d.length < 1e-4:
            return
        n, bi = _ortho_frame(d)
        v0 = self.bm.verts.new(b + n * width)
        v1 = self.bm.verts.new(b + bi * (width * 0.6))
        v2 = self.bm.verts.new(b - n * width)
        v3 = self.bm.verts.new(b - bi * (width * 0.6))
        vt = self.bm.verts.new(t)
        for v in (v0, v1, v2, v3, vt):
            self._assign_weights(v, weights)
        ring = (v0, v1, v2, v3)
        for k in range(4):
            kn = (k + 1) % 4
            try:
                f = self.bm.faces.new((ring[k], ring[kn], vt))
                self._paint_face(f, col, mat_idx=mat_idx)
            except ValueError:
                pass

    def finalize_object(self, name, mats, arm_obj, ground_z=True):
        if ground_z and len(self.bm.verts) > 0:
            min_z = min(v.co.z for v in self.bm.verts)
            if abs(min_z) > 1e-5:
                for v in self.bm.verts:
                    v.co.z -= min_z
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(name + '_Mesh')
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        for m in mats:
            mesh.materials.append(m)
        for bn in self.bone_names:
            obj.vertex_groups.new(name=bn)
        if mesh.color_attributes:
            mesh.color_attributes.active_color_index = 0
        obj.parent = arm_obj
        mod = obj.modifiers.new(name='Armature', type='ARMATURE')
        mod.object = arm_obj
        return obj

def make_materials():
    mats = []
    for mname, rough, metal in (('EnemyBody', 0.84, 0.0), ('EnemyTrim', 0.62, 0.0)):
        mat = bpy.data.materials.new(name=mname)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        vcol = nt.nodes.new('ShaderNodeVertexColor')
        vcol.layer_name = 'Color'
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = metal
        nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
        nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
        mats.append(mat)
    return mats

def create_armature(rig_name, bone_defs):
    arm_data = bpy.data.armatures.new(rig_name)
    arm_obj = bpy.data.objects.new(rig_name, arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    ebones = {}
    for name, parent, head, tail in bone_defs:
        eb = arm_data.edit_bones.new(name)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        if parent and parent in ebones:
            eb.parent = ebones[parent]
        ebones[name] = eb
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return arm_obj

def _q(axis, deg):
    ax = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]
    return Quaternion(ax, math.radians(deg))

CLIP_FRAMES = {
    'Idle': 60, 'Walk': 30, 'Alert': 15, 'Attack': 18,
    'Cast': 14, 'Slam': 24, 'Hit': 10, 'Death': 24,
}

def biped_pose(clip, t):
    p = {}
    s, c = math.sin(t * TAU), math.cos(t * TAU)
    if clip == 'Idle':
        p['Pelvis'] = ((0, 0, 0.018 * s), _q('Y', 2.0 * s))
        p['Spine'] = (None, _q('Y', 3.0 * s))
        p['Chest'] = (None, _q('Y', 2.5 * c))
        p['Head'] = (None, _q('Z', 4.0 * s) @ _q('Y', -2.0 * c))
        p['UpperArmL'] = (None, _q('Y', 6.0 * s) @ _q('X', 4.0))
        p['UpperArmR'] = (None, _q('Y', -6.0 * s) @ _q('X', -4.0))
        p['ForearmL'] = (None, _q('Y', -10.0 + 4.0 * c))
        p['ForearmR'] = (None, _q('Y', -14.0 - 4.0 * c))
    elif clip == 'Walk':
        p['Pelvis'] = ((0, 0, abs(s) * 0.04), _q('Z', 6.0 * s) @ _q('Y', 5.0))
        p['Spine'] = (None, _q('Z', -7.0 * s) @ _q('Y', 4.0))
        p['Chest'] = (None, _q('Z', -5.0 * s))
        p['Head'] = (None, _q('Z', 4.0 * s) @ _q('Y', -5.0))
        p['ThighL'] = (None, _q('Y', 28.0 * s))
        p['ShinL'] = (None, _q('Y', max(0.0, -30.0 * c)))
        p['ThighR'] = (None, _q('Y', -28.0 * s))
        p['ShinR'] = (None, _q('Y', max(0.0, 30.0 * c)))
        p['UpperArmL'] = (None, _q('Y', -24.0 * s))
        p['ForearmL'] = (None, _q('Y', -18.0 - 8.0 * s))
        p['UpperArmR'] = (None, _q('Y', 24.0 * s))
        p['ForearmR'] = (None, _q('Y', -18.0 + 8.0 * s))
    elif clip == 'Alert':
        hop = math.sin(t * math.pi)
        p['Pelvis'] = ((0, 0, 0.10 * hop), _q('Y', -8.0 * hop))
        p['Chest'] = (None, _q('Y', -10.0 * hop))
        p['Head'] = (None, _q('Y', -12.0 * hop))
        p['UpperArmL'] = (None, _q('Y', -35.0 * hop) @ _q('X', 25.0 * hop))
        p['UpperArmR'] = (None, _q('Y', -35.0 * hop) @ _q('X', -25.0 * hop))
    elif clip == 'Attack':
        if t < 0.38:
            k = t / 0.38
            p['Spine'] = (None, _q('Z', -22.0 * k) @ _q('Y', -10.0 * k))
            p['UpperArmR'] = (None, _q('Y', -85.0 * k) @ _q('Z', -20.0 * k))
            p['ForearmR'] = (None, _q('Y', -30.0 * k))
            p['UpperArmL'] = (None, _q('Y', 18.0 * k))
        elif t < 0.65:
            k = (t - 0.38) / 0.27
            p['Spine'] = (None, _q('Z', -22.0 + 52.0 * k) @ _q('Y', -10.0 + 28.0 * k))
            p['UpperArmR'] = (None, _q('Y', -85.0 + 140.0 * k) @ _q('Z', -20.0 + 48.0 * k))
            p['ForearmR'] = (None, _q('Y', -30.0 + 25.0 * k))
            p['UpperArmL'] = (None, _q('Y', 18.0 - 30.0 * k))
        else:
            k = 1.0 - (t - 0.65) / 0.35
            p['Spine'] = (None, _q('Z', 30.0 * k) @ _q('Y', 18.0 * k))
            p['UpperArmR'] = (None, _q('Y', 55.0 * k) @ _q('Z', 28.0 * k))
            p['UpperArmL'] = (None, _q('Y', -12.0 * k))
    elif clip == 'Cast':
        k = math.sin(t * math.pi)
        p['Spine'] = (None, _q('Y', -10.0 * k))
        p['UpperArmL'] = (None, _q('Y', -65.0 * k) @ _q('X', 20.0 * k))
        p['UpperArmR'] = (None, _q('Y', -65.0 * k) @ _q('X', -20.0 * k))
        p['ForearmL'] = (None, _q('Y', -20.0 * k))
        p['ForearmR'] = (None, _q('Y', -20.0 * k))
    elif clip == 'Slam':
        if t < 0.52:
            k = t / 0.52
            p['Pelvis'] = ((0, 0, 0.08 * k), _q('Y', -14.0 * k))
            p['Spine'] = (None, _q('Y', -18.0 * k))
            p['UpperArmL'] = (None, _q('Y', -115.0 * k) @ _q('X', 15.0 * k))
            p['UpperArmR'] = (None, _q('Y', -115.0 * k) @ _q('X', -15.0 * k))
        elif t < 0.72:
            k = (t - 0.52) / 0.20
            p['Pelvis'] = ((0, 0, 0.08 - 0.14 * k), _q('Y', -14.0 + 36.0 * k))
            p['Spine'] = (None, _q('Y', -18.0 + 48.0 * k))
            p['UpperArmL'] = (None, _q('Y', -115.0 + 165.0 * k))
            p['UpperArmR'] = (None, _q('Y', -115.0 + 165.0 * k))
        else:
            k = 1.0 - (t - 0.72) / 0.28
            p['Pelvis'] = ((0, 0, -0.06 * k), _q('Y', 22.0 * k))
            p['Spine'] = (None, _q('Y', 30.0 * k))
            p['UpperArmL'] = (None, _q('Y', 50.0 * k))
            p['UpperArmR'] = (None, _q('Y', 50.0 * k))
    elif clip == 'Hit':
        k = math.sin(t * math.pi)
        p['Spine'] = (None, _q('Y', -22.0 * k) @ _q('Z', 10.0 * k))
        p['Head'] = (None, _q('Y', -18.0 * k))
        p['UpperArmL'] = (None, _q('Y', -25.0 * k))
        p['UpperArmR'] = (None, _q('Y', -20.0 * k))
    elif clip == 'Death':
        k = min(1.0, t * 1.15)
        k2 = k * k
        p['Pelvis'] = ((-0.35 * k2, 0, -0.62 * k2), _q('Y', -85.0 * k2))
        p['Spine'] = (None, _q('Y', -14.0 * k2))
        p['Head'] = (None, _q('Y', -18.0 * k2))
        p['UpperArmL'] = (None, _q('X', 55.0 * k2) @ _q('Y', -20.0 * k2))
        p['UpperArmR'] = (None, _q('X', -55.0 * k2) @ _q('Y', -20.0 * k2))
        p['ThighL'] = (None, _q('Y', 18.0 * k2))
        p['ThighR'] = (None, _q('Y', -10.0 * k2))
    return p

def quadruped_pose(clip, t):
    p = {}
    s, c = math.sin(t * TAU), math.cos(t * TAU)
    if clip == 'Idle':
        p['Pelvis'] = ((0, 0, 0.015 * s), _q('Y', 1.5 * s))
        p['Head'] = (None, _q('Z', 6.0 * s) @ _q('Y', 3.0 * c))
        p['Tail1'] = (None, _q('Z', 14.0 * s) @ _q('Y', 6.0 * c))
        p['Tail2'] = (None, _q('Z', 18.0 * c))
    elif clip == 'Walk':
        p['Pelvis'] = ((0, 0, abs(s) * 0.04), _q('Y', 6.0 * s))
        p['Spine'] = (None, _q('Y', -8.0 * s))
        p['Head'] = (None, _q('Y', 5.0 * c))
        p['FrontL'] = (None, _q('Y', 34.0 * s))
        p['FrontR'] = (None, _q('Y', -34.0 * s))
        p['BackL'] = (None, _q('Y', -32.0 * s))
        p['BackR'] = (None, _q('Y', 32.0 * s))
        p['Tail1'] = (None, _q('Y', 10.0 * s) @ _q('Z', 10.0 * c))
    elif clip == 'Alert':
        k = math.sin(t * math.pi)
        p['Pelvis'] = ((0, 0, 0.06 * k), _q('Y', -10.0 * k))
        p['Neck'] = (None, _q('Y', -18.0 * k))
        p['Head'] = (None, _q('Y', -22.0 * k))
        p['Tail1'] = (None, _q('Y', -20.0 * k))
    elif clip in ('Attack', 'Slam'):
        k = math.sin(t * math.pi)
        p['Pelvis'] = ((0.18 * k, 0, 0.14 * k), _q('Y', -16.0 * k if t < 0.45 else 18.0 * k))
        p['Neck'] = (None, _q('Y', 24.0 * k))
        p['Head'] = (None, _q('Y', 16.0 * k))
        p['FrontL'] = (None, _q('Y', -45.0 * k))
        p['FrontR'] = (None, _q('Y', -45.0 * k))
        p['BackL'] = (None, _q('Y', 35.0 * k))
        p['BackR'] = (None, _q('Y', 35.0 * k))
    elif clip == 'Cast':
        k = math.sin(t * math.pi)
        p['Neck'] = (None, _q('Y', -30.0 * k))
        p['Head'] = (None, _q('Y', -35.0 * k))
    elif clip == 'Hit':
        k = math.sin(t * math.pi)
        p['Spine'] = (None, _q('Y', -16.0 * k))
        p['Head'] = (None, _q('Z', 18.0 * k))
    elif clip == 'Death':
        k = min(1.0, t * 1.15)
        k2 = k * k
        p['Pelvis'] = ((0, 0, -0.38 * k2), _q('X', 82.0 * k2))
        p['Neck'] = (None, _q('Y', 15.0 * k2))
        p['Tail1'] = (None, _q('Y', 20.0 * k2))
    return p

def wraith_pose(clip, t):
    p = {}
    s, c = math.sin(t * TAU), math.cos(t * TAU)
    if clip == 'Idle':
        p['Pelvis'] = ((0, 0, 0.05 * s), _q('Y', 4.0 * s))
        p['CloakL'] = (None, _q('X', 8.0 * s) @ _q('Y', 6.0 * c))
        p['CloakR'] = (None, _q('X', -8.0 * s) @ _q('Y', 6.0 * c))
        p['CloakBack'] = (None, _q('Y', 10.0 * s))
        p['UpperArmL'] = (None, _q('Y', -12.0 + 8.0 * s))
        p['UpperArmR'] = (None, _q('Y', -18.0 - 8.0 * s))
    elif clip == 'Walk':
        p['Pelvis'] = ((0, 0, 0.05 * s), _q('Y', 14.0))
        p['Spine'] = (None, _q('Y', 8.0))
        p['CloakBack'] = (None, _q('Y', 26.0 + 10.0 * s))
        p['CloakL'] = (None, _q('Y', 18.0 + 8.0 * c))
        p['CloakR'] = (None, _q('Y', 18.0 - 8.0 * c))
        p['UpperArmL'] = (None, _q('Y', -24.0 + 10.0 * s))
        p['UpperArmR'] = (None, _q('Y', -24.0 - 10.0 * s))
    elif clip == 'Alert':
        k = math.sin(t * math.pi)
        p['Pelvis'] = ((0, 0, 0.14 * k), _q('Y', -10.0 * k))
        p['UpperArmL'] = (None, _q('Y', -55.0 * k) @ _q('X', 25.0 * k))
        p['UpperArmR'] = (None, _q('Y', -55.0 * k) @ _q('X', -25.0 * k))
    elif clip in ('Attack', 'Slam'):
        k = math.sin(t * math.pi)
        p['Spine'] = (None, _q('Z', 32.0 * k) @ _q('Y', 16.0 * k))
        p['UpperArmR'] = (None, _q('Y', -75.0 * (1 - t) + 60.0 * t))
        p['UpperArmL'] = (None, _q('Y', -35.0 * k))
    elif clip == 'Cast':
        k = math.sin(t * math.pi)
        p['Pelvis'] = ((0, 0, 0.12 * k), _q('Y', -8.0 * k))
        p['UpperArmL'] = (None, _q('Y', -75.0 * k) @ _q('X', 18.0 * k))
        p['UpperArmR'] = (None, _q('Y', -75.0 * k) @ _q('X', -18.0 * k))
    elif clip == 'Hit':
        k = math.sin(t * math.pi)
        p['Spine'] = (None, _q('Y', -24.0 * k))
    elif clip == 'Death':
        k = min(1.0, t * 1.15)
        k2 = k * k
        p['Pelvis'] = ((0, 0, -0.78 * k2), _q('Y', 55.0 * k2))
        p['UpperArmL'] = (None, _q('X', 65.0 * k2))
        p['UpperArmR'] = (None, _q('X', -65.0 * k2))
        p['CloakBack'] = (None, _q('Y', -35.0 * k2))
    return p

def bake_nla_clips(arm_obj, pose_fn):
    arm_obj.animation_data_create()
    for clip_name, nframes in CLIP_FRAMES.items():
        action = bpy.data.actions.new(name=clip_name)
        arm_obj.animation_data.action = action
        sample_frames = list(range(0, nframes + 1, 3))
        if sample_frames[-1] != nframes:
            sample_frames.append(nframes)
        for f in sample_frames:
            t = f / float(nframes)
            poses = pose_fn(clip_name, t)
            for pb in arm_obj.pose.bones:
                if pb.name in poses:
                    loc, rot = poses[pb.name]
                    pb.location = Vector(loc) if loc is not None else Vector((0, 0, 0))
                    pb.rotation_quaternion = rot
                else:
                    pb.location = Vector((0, 0, 0))
                    pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
                pb.keyframe_insert(data_path='rotation_quaternion', frame=f)
                if pb.name in poses and poses[pb.name][0] is not None:
                    pb.keyframe_insert(data_path='location', frame=f)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 0, action)
        strip.action_frame_start = 0
        strip.action_frame_end = nframes
        arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.location = Vector((0, 0, 0))
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))

def make_biped_bones(h=1.80, shoulder_w=0.26, hip_w=0.13, hunch=0.04):
    pelv_z = h * 0.48
    spine_z = h * 0.62
    chest_z = h * 0.77
    neck_z = h * 0.84
    head_z = h * 0.98
    sh_z = h * 0.76
    elb_z = h * 0.56
    hand_z = h * 0.38
    knee_z = h * 0.25
    return [
        ('Root',      None,        (0, 0, 0),                               (0, 0, pelv_z * 0.5)),
        ('Pelvis',    'Root',      (0, 0, pelv_z),                          (hunch * 0.3, 0, spine_z)),
        ('Spine',     'Pelvis',    (hunch * 0.3, 0, spine_z),               (hunch, 0, chest_z)),
        ('Chest',     'Spine',     (hunch, 0, chest_z),                     (hunch * 1.15, 0, neck_z)),
        ('Neck',      'Chest',     (hunch * 1.15, 0, neck_z),               (hunch * 1.25, 0, neck_z + h * 0.05)),
        ('Head',      'Neck',      (hunch * 1.25, 0, neck_z + h * 0.05),    (hunch * 1.25, 0, head_z)),
        ('ShoulderL', 'Chest',     (hunch, hip_w * 0.6, sh_z),              (hunch, shoulder_w, sh_z)),
        ('UpperArmL', 'ShoulderL', (hunch, shoulder_w, sh_z),               (hunch + 0.03, shoulder_w + 0.04, elb_z)),
        ('ForearmL',  'UpperArmL', (hunch + 0.03, shoulder_w + 0.04, elb_z),(hunch + 0.14, shoulder_w + 0.02, hand_z)),
        ('ShoulderR', 'Chest',     (hunch, -hip_w * 0.6, sh_z),             (hunch, -shoulder_w, sh_z)),
        ('UpperArmR', 'ShoulderR', (hunch, -shoulder_w, sh_z),              (hunch + 0.03, -shoulder_w - 0.04, elb_z)),
        ('ForearmR',  'UpperArmR', (hunch + 0.03, -shoulder_w - 0.04, elb_z),(hunch + 0.16, -shoulder_w - 0.02, hand_z)),
        ('ThighL',    'Pelvis',    (0, hip_w, pelv_z),                      (0.03, hip_w + 0.01, knee_z)),
        ('ShinL',     'ThighL',    (0.03, hip_w + 0.01, knee_z),            (0.01, hip_w + 0.01, 0.04)),
        ('ThighR',    'Pelvis',    (0, -hip_w, pelv_z),                     (0.03, -hip_w - 0.01, knee_z)),
        ('ShinR',     'ThighR',    (0.03, -hip_w - 0.01, knee_z),           (0.01, -hip_w - 0.01, 0.04)),
    ]

def build_mob_goblin():
    bones = make_biped_bones(h=1.18, shoulder_w=0.21, hip_w=0.10, hunch=0.09)
    arm = create_armature('EnemyRig_mob_goblin', bones)
    sb = SculptBuilder([b[0] for b in bones])
    skin, skin_hi = hex_col('#588c3c'), hex_col('#78b44c')
    leather, leather_hi = hex_col('#5a3b24'), hex_col('#7d5232')
    iron, bone_c, eye_c = hex_col('#6e757e'), hex_col('#dfd3b8'), hex_col('#ffd84d')
    sb.add_loft([
        ((0.00, 0, 0.50), 0.12, 0.14, 0.08, {'Pelvis': 1.0}),
        ((0.03, 0, 0.62), 0.14, 0.15, 0.14, {'Pelvis': 0.3, 'Spine': 0.7}),
        ((0.07, 0, 0.76), 0.16, 0.19, 0.20, {'Spine': 0.3, 'Chest': 0.7}),
        ((0.10, 0, 0.88), 0.13, 0.17, 0.18, {'Chest': 1.0}),
        ((0.11, 0, 0.94), 0.08, 0.10, 0.10, {'Chest': 0.5, 'Neck': 0.5}),
    ], segs=15, col=leather, weights={'Spine': 1.0}, grad_top=leather_hi, noise_amp=0.005)
    sb.add_loft([
        ((0.01, 0, 0.45), 0.14, 0.16, 0.05, {'Pelvis': 1.0}),
        ((0.02, 0, 0.54), 0.145, 0.165, 0.06, {'Pelvis': 1.0}),
        ((0.03, 0, 0.60), 0.135, 0.155, 0.08, {'Pelvis': 0.7, 'Spine': 0.3}),
    ], segs=15, col=hex_col('#3c2616'), weights={'Pelvis': 1.0}, mat_idx=1)
    def goblin_head_deform(ux, uy, uz, px, py, pz):
        if ux > 0.25 and abs(uy) < 0.35 and -0.15 < uz < 0.25:
            px += 0.065 * max(0.0, ux - 0.2) * (1.0 - abs(uy) * 2.5)
            pz -= 0.025 * max(0.0, ux - 0.3)
        if uz > 0.25 and ux > 0.1:
            px += 0.022
        if uz < -0.35 and ux > 0.1:
            px += 0.025
        return px, py, pz
    sb.add_sculpt_ellipsoid((0.15, 0, 1.04), 0.13, 0.12, 0.13, skin, {'Head': 1.0}, segs=16, rings=10, deform_fn=goblin_head_deform, grad_top=skin_hi)
    for side in (1, -1):
        sb.add_horn((0.12, side * 0.10, 1.05), (0.06, side * 0.22, 1.09), (-0.02, side * 0.30, 1.13), (-0.09, side * 0.34, 1.15), 0.032, 9, skin, {'Head': 1.0}, grad_top=skin_hi)
        sb.add_sculpt_ellipsoid((0.25, side * 0.048, 1.06), 0.018, 0.018, 0.015, eye_c, {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
        sb.add_horn((0.23, side * 0.035, 0.96), (0.26, side * 0.038, 0.97), (0.27, side * 0.035, 0.99), (0.27, side * 0.032, 1.01), 0.009, 7, bone_c, {'Head': 1.0})
    sb.add_sculpt_ellipsoid((0.13, 0, 1.11), 0.135, 0.128, 0.095, iron, {'Head': 1.0}, segs=14, rings=8, mat_idx=1)
    for side in (1, -1):
        sb.add_horn((0.14, side * 0.10, 1.15), (0.16, side * 0.18, 1.22), (0.19, side * 0.21, 1.29), (0.22, side * 0.18, 1.35), 0.024, 9, bone_c, {'Head': 1.0})
    sb.add_sculpt_ellipsoid((0.09, 0.21, 0.89), 0.095, 0.085, 0.075, iron, {'ShoulderL': 0.5, 'UpperArmL': 0.5}, segs=12, rings=7, mat_idx=1)
    sb.add_horn((0.09, 0.25, 0.94), (0.09, 0.30, 0.99), (0.08, 0.32, 1.04), (0.07, 0.33, 1.09), 0.018, 7, bone_c, {'UpperArmL': 1.0})
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.08, side * 0.20, 0.87), (0.10, side * 0.24, 0.72), (0.13, side * 0.25, 0.62), (0.22, side * 0.23, 0.50), (0.27, side * 0.21, 0.44)], [0.048, 0.042, 0.038, 0.036, 0.042], 10, skin, [{s_u: 1.0}, {s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}, {s_f: 1.0}], grad_top=skin_hi)
    for side, s_t, s_s in ((1, 'ThighL', 'ShinL'), (-1, 'ThighR', 'ShinR')):
        sb.add_tube([(0.00, side * 0.10, 0.52), (0.04, side * 0.11, 0.34), (0.03, side * 0.11, 0.24), (0.01, side * 0.11, 0.08), (0.05, side * 0.11, 0.03)], [0.062, 0.052, 0.044, 0.042, 0.052], 10, skin, [{s_t: 1.0}, {s_t: 1.0}, {s_t: 0.5, s_s: 0.5}, {s_s: 1.0}, {s_s: 1.0}])
        sb.add_sculpt_ellipsoid((0.06, side * 0.11, 0.05), 0.085, 0.052, 0.048, leather, {s_s: 1.0}, segs=12, rings=6)
    sb.add_tube([(0.24, -0.21, 0.38), (0.31, -0.21, 0.49)], [0.018, 0.020], 9, leather, {'ForearmR': 1.0})
    sb.add_blade((0.31, -0.21, 0.49), (0.85, 0.05, 0.52), 0.52, 0.052, 0.014, hex_col('#a6b0bc'), {'ForearmR': 1.0}, mat_idx=1, curve=0.075)
    sb.add_shield((0.25, 0.26, 0.52), (0.35, 0.92, 0.10), (0, 0, 1), 0.18, 0.18, 0.045, hex_col('#6b4423'), iron, {'ForearmL': 1.0})
    obj = sb.finalize_object('mob_goblin', make_materials(), arm)
    bake_nla_clips(arm, biped_pose)
    return arm, obj, 'Goblin Marauder'

def build_mob_skeleton():
    bones = make_biped_bones(h=1.74, shoulder_w=0.25, hip_w=0.12, hunch=0.03)
    arm = create_armature('EnemyRig_mob_skeleton', bones)
    sb = SculptBuilder([b[0] for b in bones])
    bone, bone_hi = hex_col('#d8ceb4'), hex_col('#eee5ce')
    rust, steel, cloth, glow = hex_col('#5c463b'), hex_col('#858e98'), hex_col('#3f2f38'), hex_col('#78e8ff')
    sb.add_tube([(0.00, 0, 0.84), (0.01, 0, 1.00), (0.03, 0, 1.18), (0.04, 0, 1.36), (0.04, 0, 1.48)], [0.055, 0.042, 0.044, 0.042, 0.036], 10, bone, [{'Pelvis': 1.0}, {'Spine': 1.0}, {'Spine': 0.4, 'Chest': 0.6}, {'Chest': 1.0}, {'Neck': 1.0}], grad_top=bone_hi)
    sb.add_loft([((0.00, 0, 0.74), 0.11, 0.16, 0.0, {'Pelvis': 1.0}), ((0.01, 0, 0.84), 0.13, 0.18, 0.0, {'Pelvis': 1.0}), ((0.01, 0, 0.91), 0.10, 0.14, 0.0, {'Pelvis': 1.0})], segs=15, col=bone, weights={'Pelvis': 1.0}, grad_top=bone_hi)
    sb.add_loft([((0.00, 0, 0.50), 0.14, 0.19, 0.0, {'Pelvis': 1.0}), ((0.00, 0, 0.78), 0.13, 0.18, 0.0, {'Pelvis': 1.0})], segs=12, col=cloth, weights={'Pelvis': 1.0}, cap_start=False, cap_end=False)
    for ri, rz in enumerate((1.10, 1.18, 1.26, 1.34)):
        w_scale = 0.82 + 0.18 * math.sin((ri + 0.5) / 4.0 * math.pi)
        w_rib = {'Chest': 1.0} if ri >= 1 else {'Spine': 0.5, 'Chest': 0.5}
        for side in (1, -1):
            sb.add_tube([(0.02, side * 0.03, rz + 0.02), (0.05, side * 0.15 * w_scale, rz + 0.01), (0.14, side * 0.14 * w_scale, rz - 0.02), (0.16, side * 0.03, rz - 0.03)], [0.018, 0.020, 0.018, 0.016], 9, bone, w_rib, grad_top=bone_hi)
    sb.add_tube([(0.16, 0, 1.12), (0.16, 0, 1.34)], [0.026, 0.032], 9, bone_hi, {'Chest': 1.0})
    def skull_deform(ux, uy, uz, px, py, pz):
        if uz < -0.25 and ux > 0.0:
            py *= 0.68
            px *= 1.12
        if ux > 0.35 and abs(uy) > 0.25 and -0.1 < uz < 0.2:
            px += 0.022
        return px, py, pz
    sb.add_sculpt_ellipsoid((0.06, 0, 1.59), 0.115, 0.098, 0.125, bone, {'Head': 1.0}, segs=16, rings=10, deform_fn=skull_deform, grad_top=bone_hi)
    sb.add_sculpt_ellipsoid((0.095, 0, 1.48), 0.078, 0.068, 0.048, bone, {'Head': 1.0}, segs=12, rings=6)
    for side in (1, -1):
        sb.add_sculpt_ellipsoid((0.155, side * 0.038, 1.59), 0.018, 0.018, 0.016, glow, {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
    for side, sb_n in ((1, 'ShoulderL'), (-1, 'ShoulderR')):
        sb.add_sculpt_ellipsoid((0.04, side * 0.24, 1.36), 0.11, 0.095, 0.085, rust, {sb_n: 0.6, 'Chest': 0.4}, segs=12, rings=7, mat_idx=1)
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.04, side * 0.25, 1.33), (0.06, side * 0.28, 1.01), (0.15, side * 0.26, 0.76), (0.20, side * 0.24, 0.68)], [0.034, 0.028, 0.026, 0.034], 9, bone, [{s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}, {s_f: 1.0}], grad_top=bone_hi)
        sb.add_sculpt_ellipsoid((0.06, side * 0.28, 1.01), 0.038, 0.038, 0.038, bone_hi, {s_u: 0.5, s_f: 0.5}, segs=9, rings=6)
    for side, s_t, s_s in ((1, 'ThighL', 'ShinL'), (-1, 'ThighR', 'ShinR')):
        sb.add_tube([(0.00, side * 0.12, 0.82), (0.03, side * 0.13, 0.45), (0.01, side * 0.13, 0.07), (0.07, side * 0.13, 0.03)], [0.042, 0.034, 0.032, 0.044], 9, bone, [{s_t: 1.0}, {s_t: 0.5, s_s: 0.5}, {s_s: 1.0}, {s_s: 1.0}])
        sb.add_loft([((0.02, side * 0.13, 0.08), 0.050, 0.048, 0.0, {s_s: 1.0}), ((0.03, side * 0.13, 0.42), 0.056, 0.052, 0.0, {s_s: 1.0})], segs=11, col=rust, weights={s_s: 1.0}, mat_idx=1)
    sb.add_tube([(0.16, -0.24, 0.60), (0.24, -0.24, 0.76)], [0.018, 0.018], 9, rust, {'ForearmR': 1.0})
    sb.add_sculpt_ellipsoid((0.24, -0.24, 0.76), 0.03, 0.095, 0.022, rust, {'ForearmR': 1.0}, segs=9, rings=6, mat_idx=1)
    sb.add_blade((0.24, -0.24, 0.76), (0.78, 0.04, 0.62), 0.78, 0.055, 0.015, steel, {'ForearmR': 1.0}, mat_idx=1)
    sb.add_shield((0.22, 0.29, 0.80), (0.45, 0.88, 0.08), (0, 0, 1), 0.23, 0.30, 0.05, rust, steel, {'ForearmL': 1.0})
    obj = sb.finalize_object('mob_skeleton', make_materials(), arm)
    bake_nla_clips(arm, biped_pose)
    return arm, obj, 'Crypt Skeleton'

def build_mob_bandit():
    bones = make_biped_bones(h=1.78, shoulder_w=0.26, hip_w=0.13, hunch=0.05)
    arm = create_armature('EnemyRig_mob_bandit', bones)
    sb = SculptBuilder([b[0] for b in bones])
    cloak, cloak_hi = hex_col('#3b3230'), hex_col('#584a45')
    crimson, leather, leather_hi = hex_col('#8f2b2b'), hex_col('#5e3d25'), hex_col('#825736')
    skin, steel = hex_col('#d4a57c'), hex_col('#a0aab6')
    sb.add_loft([((0.00, 0, 0.82), 0.13, 0.16, 0.04, {'Pelvis': 1.0}), ((0.02, 0, 1.02), 0.14, 0.17, 0.06, {'Spine': 1.0}), ((0.05, 0, 1.24), 0.16, 0.22, 0.08, {'Chest': 1.0}), ((0.06, 0, 1.40), 0.15, 0.20, 0.06, {'Chest': 1.0}), ((0.06, 0, 1.48), 0.09, 0.11, 0.04, {'Neck': 1.0})], segs=15, col=leather, weights={'Spine': 1.0}, grad_top=leather_hi)
    sb.add_loft([((-0.02, 0, 0.54), 0.19, 0.23, 0.02, {'Pelvis': 1.0}), ((0.00, 0, 0.82), 0.15, 0.18, 0.04, {'Pelvis': 1.0})], segs=15, col=cloak, weights={'Pelvis': 1.0}, cap_start=False, grad_top=cloak_hi)
    sb.add_loft([((0.00, 0, 0.82), 0.155, 0.185, 0.04, {'Pelvis': 1.0}), ((0.01, 0, 0.90), 0.155, 0.185, 0.04, {'Pelvis': 0.7, 'Spine': 0.3})], segs=15, col=crimson, weights={'Pelvis': 1.0}, mat_idx=1)
    sb.add_tube([(0.02, 0, 1.44), (-0.10, 0, 1.18), (-0.17, 0, 0.86), (-0.22, 0, 0.52)], [(0.04, 0.22), (0.04, 0.26), (0.04, 0.29), (0.03, 0.31)], 12, cloak, [{'Chest': 1.0}, {'Chest': 0.6, 'Spine': 0.4}, {'Spine': 0.5, 'Pelvis': 0.5}, {'Pelvis': 1.0}], grad_top=cloak_hi)
    sb.add_sculpt_ellipsoid((0.07, 0, 1.60), 0.105, 0.095, 0.115, skin, {'Head': 1.0}, segs=14, rings=9)
    sb.add_sculpt_ellipsoid((0.095, 0, 1.56), 0.10, 0.098, 0.062, crimson, {'Head': 1.0}, segs=12, rings=6, mat_idx=1)
    sb.add_loft([((0.04, 0, 1.46), 0.13, 0.14, 0.05, {'Head': 0.6, 'Neck': 0.4}), ((0.04, 0, 1.61), 0.145, 0.135, 0.05, {'Head': 1.0}), ((0.01, 0, 1.74), 0.125, 0.115, -0.15, {'Head': 1.0}), ((-0.11, 0, 1.76), 0.065, 0.060, -0.45, {'Head': 1.0}), ((-0.20, 0, 1.70), 0.020, 0.020, -0.65, {'Head': 1.0})], segs=15, col=cloak, weights={'Head': 1.0}, grad_top=cloak_hi)
    sb.add_sculpt_ellipsoid((0.05, 0.25, 1.38), 0.105, 0.095, 0.085, leather_hi, {'ShoulderL': 0.6, 'UpperArmL': 0.4}, segs=12, rings=7, mat_idx=1)
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.05, side * 0.25, 1.36), (0.08, side * 0.29, 1.04), (0.18, side * 0.27, 0.78), (0.23, side * 0.25, 0.70)], [0.062, 0.052, 0.046, 0.048], 10, cloak_hi, [{s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}, {s_f: 1.0}])
    for side, s_t, s_s in ((1, 'ThighL', 'ShinL'), (-1, 'ThighR', 'ShinR')):
        sb.add_tube([(0.00, side * 0.13, 0.84), (0.03, side * 0.14, 0.46), (0.01, side * 0.14, 0.08), (0.08, side * 0.14, 0.04)], [0.078, 0.064, 0.056, 0.062], 10, leather, [{s_t: 1.0}, {s_t: 0.5, s_s: 0.5}, {s_s: 1.0}, {s_s: 1.0}])
    sb.add_blade((0.24, -0.25, 0.71), (0.85, 0.08, 0.52), 0.68, 0.052, 0.014, steel, {'ForearmR': 1.0}, mat_idx=1, curve=0.09)
    sb.add_blade((0.23, 0.25, 0.71), (0.88, -0.10, 0.35), 0.54, 0.044, 0.012, steel, {'ForearmL': 1.0}, mat_idx=1, curve=-0.06)
    obj = sb.finalize_object('mob_bandit', make_materials(), arm)
    bake_nla_clips(arm, biped_pose)
    return arm, obj, 'Highway Bandit'

def build_mob_wolf():
    bones = [
        ('Root',      None,       (0, 0, 0),            (0, 0, 0.40)),
        ('Pelvis',    'Root',     (-0.42, 0, 0.64),     (-0.10, 0, 0.68)),
        ('Spine',     'Pelvis',   (-0.10, 0, 0.68),     (0.24, 0, 0.74)),
        ('Chest',     'Spine',    (0.24, 0, 0.74),      (0.52, 0, 0.78)),
        ('Neck',      'Chest',    (0.52, 0, 0.78),      (0.68, 0, 0.90)),
        ('Head',      'Neck',     (0.68, 0, 0.90),      (0.96, 0, 0.88)),
        ('Tail1',     'Pelvis',   (-0.52, 0, 0.66),     (-0.82, 0, 0.58)),
        ('Tail2',     'Tail1',    (-0.82, 0, 0.58),     (-1.08, 0, 0.46)),
        ('FrontL',    'Chest',    (0.38, 0.16, 0.68),   (0.40, 0.16, 0.34)),
        ('FrontPawL', 'FrontL',   (0.40, 0.16, 0.34),   (0.42, 0.16, 0.04)),
        ('FrontR',    'Chest',    (0.38, -0.16, 0.68),  (0.40, -0.16, 0.34)),
        ('FrontPawR', 'FrontR',   (0.40, -0.16, 0.34),  (0.42, -0.16, 0.04)),
        ('BackL',     'Pelvis',   (-0.38, 0.15, 0.62),  (-0.46, 0.15, 0.32)),
        ('BackPawL',  'BackL',    (-0.46, 0.15, 0.32),  (-0.38, 0.15, 0.04)),
        ('BackR',     'Pelvis',   (-0.38, -0.15, 0.62), (-0.46, -0.15, 0.32)),
        ('BackPawR',  'BackR',    (-0.46, -0.15, 0.32), (-0.38, -0.15, 0.04)),
    ]
    arm = create_armature('EnemyRig_mob_wolf', bones)
    sb = SculptBuilder([b[0] for b in bones])
    fur_dark, fur_mid, fur_light = hex_col('#4a4f58'), hex_col('#6e7580'), hex_col('#b8bcc4')
    eye_c, fang_c, nose_c = hex_col('#ffbe3b'), hex_col('#f0eadc'), hex_col('#1c1c20')
    sb.add_tube([(-0.56, 0, 0.65), (-0.34, 0, 0.66), (-0.08, 0, 0.67), (0.18, 0, 0.72), (0.44, 0, 0.76), (0.62, 0, 0.85)], [(0.14, 0.14), (0.19, 0.17), (0.16, 0.14), (0.22, 0.19), (0.25, 0.22), (0.17, 0.15)], 15, fur_mid, [{'Pelvis': 1.0}, {'Pelvis': 0.8, 'Spine': 0.2}, {'Spine': 1.0}, {'Spine': 0.4, 'Chest': 0.6}, {'Chest': 1.0}, {'Neck': 1.0}], grad_top=fur_light, noise_amp=0.008)
    for i in range(8):
        ang = TAU * i / 8.0
        by, bz = math.sin(ang) * 0.18, 0.80 + math.cos(ang) * 0.17
        sb.add_fur_tuft((0.52, by, bz), (0.34, by * 1.45, bz + 0.08), 0.075, fur_dark, {'Chest': 0.6, 'Neck': 0.4}, mat_idx=1)
    for rx, rz, w_sp in ((0.30, 0.96, {'Chest': 1.0}), (0.14, 0.92, {'Spine': 1.0}), (-0.06, 0.84, {'Spine': 1.0}), (-0.26, 0.82, {'Pelvis': 1.0})):
        sb.add_fur_tuft((rx, 0, rz), (rx - 0.16, 0, rz + 0.09), 0.065, fur_dark, w_sp)
    sb.add_sculpt_ellipsoid((0.72, 0, 0.92), 0.16, 0.14, 0.13, fur_mid, {'Head': 1.0}, segs=14, rings=9, grad_top=fur_light)
    sb.add_tube([(0.76, 0, 0.91), (0.94, 0, 0.89), (1.03, 0, 0.88)], [(0.085, 0.095), (0.062, 0.068), (0.040, 0.044)], 12, fur_light, {'Head': 1.0})
    sb.add_tube([(0.75, 0, 0.84), (0.96, 0, 0.81)], [(0.055, 0.068), (0.032, 0.038)], 10, fur_dark, {'Head': 1.0})
    sb.add_sculpt_ellipsoid((1.05, 0, 0.89), 0.032, 0.035, 0.028, nose_c, {'Head': 1.0}, segs=9, rings=6)
    for side in (1, -1):
        sb.add_horn((0.68, side * 0.09, 1.00), (0.67, side * 0.12, 1.08), (0.66, side * 0.13, 1.15), (0.65, side * 0.12, 1.21), 0.044, 9, fur_dark, {'Head': 1.0})
        sb.add_sculpt_ellipsoid((0.83, side * 0.078, 0.95), 0.022, 0.020, 0.018, eye_c, {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
        sb.add_horn((0.94, side * 0.042, 0.87), (0.95, side * 0.044, 0.84), (0.95, side * 0.042, 0.81), (0.94, side * 0.040, 0.78), 0.012, 7, fang_c, {'Head': 1.0})
    sb.add_tube([(-0.54, 0, 0.66), (-0.74, 0, 0.61), (-0.94, 0, 0.52), (-1.14, 0, 0.44)], [0.075, 0.105, 0.095, 0.032], 12, fur_dark, [{'Pelvis': 0.5, 'Tail1': 0.5}, {'Tail1': 1.0}, {'Tail1': 0.4, 'Tail2': 0.6}, {'Tail2': 1.0}], grad_top=fur_light)
    for x0, y0, z0, xm, zm, xb, bu, bl in ((0.38, 0.16, 0.66, 0.40, 0.34, 0.43, 'FrontL', 'FrontPawL'), (0.38, -0.16, 0.66, 0.40, 0.34, 0.43, 'FrontR', 'FrontPawR'), (-0.38, 0.15, 0.62, -0.47, 0.32, -0.37, 'BackL', 'BackPawL'), (-0.38, -0.15, 0.62, -0.47, 0.32, -0.37, 'BackR', 'BackPawR')):
        sb.add_tube([(x0, y0, z0), (xm, y0, zm), (xb, y0, 0.08), (xb + 0.06, y0, 0.04)], [0.088, 0.056, 0.046, 0.058], 10, fur_mid, [{bu: 1.0}, {bu: 0.5, bl: 0.5}, {bl: 1.0}, {bl: 1.0}], grad_top=fur_light)
    obj = sb.finalize_object('mob_wolf', make_materials(), arm)
    bake_nla_clips(arm, quadruped_pose)
    return arm, obj, 'Dire Timber Wolf'

def build_mob_troll():
    bones = make_biped_bones(h=2.42, shoulder_w=0.48, hip_w=0.22, hunch=0.18)
    arm = create_armature('EnemyRig_mob_troll', bones)
    sb = SculptBuilder([b[0] for b in bones])
    skin, skin_hi, moss = hex_col('#5d745a'), hex_col('#7e9674'), hex_col('#476b37')
    hide, wood, wood_hi = hex_col('#5d4027'), hex_col('#5a3d22'), hex_col('#7a5634')
    tusk, rock = hex_col('#e6dcc2'), hex_col('#707478')
    sb.add_loft([((0.00, 0, 1.04), 0.28, 0.32, 0.08, {'Pelvis': 1.0}), ((0.08, 0, 1.28), 0.35, 0.36, 0.16, {'Pelvis': 0.3, 'Spine': 0.7}), ((0.15, 0, 1.56), 0.36, 0.44, 0.24, {'Spine': 0.3, 'Chest': 0.7}), ((0.20, 0, 1.84), 0.32, 0.46, 0.28, {'Chest': 1.0}), ((0.22, 0, 2.02), 0.20, 0.26, 0.20, {'Chest': 0.6, 'Neck': 0.4})], segs=15, col=skin, weights={'Spine': 1.0}, grad_top=skin_hi, noise_amp=0.015)
    for ox, oy, oz, r in ((-0.08, 0.0, 1.94, 0.16), (-0.12, 0.22, 1.84, 0.13), (-0.12, -0.22, 1.84, 0.13), (-0.16, 0.0, 1.66, 0.14)):
        sb.add_sculpt_ellipsoid((ox, oy, oz), r * 1.1, r, r * 0.9, rock, {'Chest': 1.0}, segs=11, rings=7, mat_idx=1, grad_top=moss)
    sb.add_loft([((0.02, 0, 0.76), 0.31, 0.35, 0.05, {'Pelvis': 1.0}), ((0.04, 0, 1.12), 0.32, 0.36, 0.08, {'Pelvis': 1.0})], segs=15, col=hide, weights={'Pelvis': 1.0}, cap_start=False)
    def troll_head(ux, uy, uz, px, py, pz):
        if uz > 0.25 and ux > 0.1:
            px += 0.045
        if ux > 0.4 and abs(uy) < 0.3 and -0.1 < uz < 0.25:
            px += 0.055
            pz -= 0.03
        if uz < -0.3 and ux > 0.1:
            px += 0.04
            py *= 1.15
        return px, py, pz
    sb.add_sculpt_ellipsoid((0.30, 0, 2.10), 0.21, 0.19, 0.20, skin, {'Head': 1.0}, segs=16, rings=9, deform_fn=troll_head, grad_top=skin_hi)
    for side in (1, -1):
        sb.add_horn((0.44, side * 0.08, 1.98), (0.50, side * 0.10, 2.02), (0.52, side * 0.11, 2.09), (0.50, side * 0.10, 2.16), 0.026, 9, tusk, {'Head': 1.0})
        sb.add_horn((0.26, side * 0.17, 2.10), (0.20, side * 0.28, 2.08), (0.14, side * 0.35, 2.04), (0.10, side * 0.38, 2.00), 0.040, 8, skin, {'Head': 1.0})
        sb.add_sculpt_ellipsoid((0.47, side * 0.068, 2.14), 0.024, 0.022, 0.018, hex_col('#ffaa33'), {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.18, side * 0.44, 1.84), (0.22, side * 0.54, 1.38), (0.32, side * 0.52, 0.96), (0.38, side * 0.48, 0.80)], [0.14, 0.12, 0.125, 0.135], 12, skin, [{s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}, {s_f: 1.0}], grad_top=skin_hi, noise_amp=0.01)
    for side, s_t, s_s in ((1, 'ThighL', 'ShinL'), (-1, 'ThighR', 'ShinR')):
        sb.add_tube([(0.00, side * 0.22, 1.08), (0.05, side * 0.24, 0.58), (0.02, side * 0.24, 0.12), (0.12, side * 0.24, 0.06)], [0.15, 0.125, 0.115, 0.14], 12, skin, [{s_t: 1.0}, {s_t: 0.5, s_s: 0.5}, {s_s: 1.0}, {s_s: 1.0}], grad_top=skin_hi)
    sb.add_tube([(0.32, -0.48, 0.65), (0.55, -0.48, 0.95), (0.84, -0.46, 1.34), (1.06, -0.44, 1.62)], [0.052, 0.075, 0.145, 0.175], 12, wood, {'ForearmR': 1.0}, grad_top=wood_hi, noise_amp=0.015)
    for sp_off in ((0.14, 0.12, 0.06), (-0.12, -0.14, 0.04), (0.04, 0.15, -0.08)):
        base = Vector((0.94, -0.45, 1.48)) + Vector(sp_off) * 0.7
        tip = base + Vector(sp_off) * 1.1
        sb.add_horn(base, base.lerp(tip, 0.4), base.lerp(tip, 0.7), tip, 0.032, 8, rock, {'ForearmR': 1.0}, mat_idx=1)
    obj = sb.finalize_object('mob_troll', make_materials(), arm)
    bake_nla_clips(arm, biped_pose)
    return arm, obj, 'Mountain Troll'

def build_mob_frost_giant():
    bones = make_biped_bones(h=2.76, shoulder_w=0.46, hip_w=0.22, hunch=0.06)
    arm = create_armature('EnemyRig_mob_frost_giant', bones)
    sb = SculptBuilder([b[0] for b in bones])
    skin, skin_hi, ice = hex_col('#6b98b8'), hex_col('#9bc8e4'), hex_col('#8ee8ff')
    fur, iron, beard = hex_col('#dce6ee'), hex_col('#495c70'), hex_col('#c4d4e0')
    sb.add_loft([((0.00, 0, 1.24), 0.24, 0.28, 0.02, {'Pelvis': 1.0}), ((0.03, 0, 1.56), 0.28, 0.34, 0.04, {'Spine': 1.0}), ((0.06, 0, 1.92), 0.32, 0.46, 0.06, {'Chest': 1.0}), ((0.08, 0, 2.18), 0.28, 0.42, 0.04, {'Chest': 1.0}), ((0.08, 0, 2.30), 0.16, 0.19, 0.02, {'Neck': 1.0})], segs=15, col=skin, weights={'Spine': 1.0}, grad_top=skin_hi)
    sb.add_loft([((0.00, 0, 0.88), 0.31, 0.35, 0.0, {'Pelvis': 1.0}), ((0.01, 0, 1.28), 0.27, 0.32, 0.0, {'Pelvis': 1.0})], segs=15, col=fur, weights={'Pelvis': 1.0}, cap_start=False)
    sb.add_loft([((0.01, 0, 1.24), 0.29, 0.34, 0.0, {'Pelvis': 1.0}), ((0.02, 0, 1.38), 0.29, 0.34, 0.0, {'Pelvis': 0.7, 'Spine': 0.3})], segs=15, col=iron, weights={'Pelvis': 1.0}, mat_idx=1)
    sb.add_sculpt_ellipsoid((0.10, 0, 2.48), 0.18, 0.16, 0.20, skin, {'Head': 1.0}, segs=14, rings=9, grad_top=skin_hi)
    sb.add_tube([(0.22, 0, 2.38), (0.28, 0, 2.18), (0.27, 0, 1.96), (0.23, 0, 1.80)], [(0.08, 0.13), (0.07, 0.11), (0.055, 0.08), (0.025, 0.035)], 10, beard, {'Head': 0.7, 'Chest': 0.3})
    sb.add_sculpt_ellipsoid((0.09, 0, 2.58), 0.195, 0.18, 0.14, iron, {'Head': 1.0}, segs=14, rings=8, mat_idx=1)
    for side in (1, -1):
        sb.add_horn((0.10, side * 0.15, 2.62), (0.14, side * 0.30, 2.74), (0.18, side * 0.38, 2.90), (0.22, side * 0.32, 3.06), 0.045, 9, ice, {'Head': 1.0}, mat_idx=1)
        sb.add_sculpt_ellipsoid((0.26, side * 0.062, 2.50), 0.024, 0.022, 0.018, ice, {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
    for side, s_sh in ((1, 'ShoulderL'), (-1, 'ShoulderR')):
        sb.add_sculpt_ellipsoid((0.07, side * 0.45, 2.12), 0.17, 0.16, 0.14, iron, {s_sh: 0.6, 'Chest': 0.4}, segs=12, rings=7, mat_idx=1)
        sb.add_horn((0.07, side * 0.48, 2.22), (0.06, side * 0.56, 2.38), (0.05, side * 0.62, 2.52), (0.04, side * 0.66, 2.65), 0.048, 8, ice, {s_sh: 1.0}, mat_idx=1)
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.07, side * 0.45, 2.08), (0.10, side * 0.52, 1.56), (0.24, side * 0.50, 1.14), (0.32, side * 0.47, 1.00)], [0.125, 0.108, 0.10, 0.11], 12, skin, [{s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}, {s_f: 1.0}], grad_top=skin_hi)
    for side, s_t, s_s in ((1, 'ThighL', 'ShinL'), (-1, 'ThighR', 'ShinR')):
        sb.add_tube([(0.00, side * 0.22, 1.28), (0.04, side * 0.23, 0.68), (0.02, side * 0.23, 0.12), (0.12, side * 0.23, 0.06)], [0.135, 0.112, 0.105, 0.125], 12, skin, [{s_t: 1.0}, {s_t: 0.5, s_s: 0.5}, {s_s: 1.0}, {s_s: 1.0}])
        sb.add_loft([((0.03, side * 0.23, 0.10), 0.125, 0.120, 0.0, {s_s: 1.0}), ((0.04, side * 0.23, 0.55), 0.135, 0.128, 0.0, {s_s: 1.0})], segs=12, col=fur, weights={s_s: 1.0})
    sb.add_tube([(0.24, -0.47, 0.58), (0.58, -0.47, 1.88)], [0.038, 0.042], 10, iron, {'ForearmR': 1.0})
    sb.add_blade((0.52, -0.47, 1.66), (0.94, 0.0, 0.34), 0.44, 0.22, 0.032, ice, {'ForearmR': 1.0}, mat_idx=1)
    sb.add_blade((0.52, -0.47, 1.66), (-0.88, 0.0, -0.25), 0.30, 0.14, 0.025, ice, {'ForearmR': 1.0}, mat_idx=1)
    obj = sb.finalize_object('mob_frost_giant', make_materials(), arm)
    bake_nla_clips(arm, biped_pose)
    return arm, obj, 'Frost Giant'

def build_mob_wraith():
    bones = [
        ('Root',      None,       (0, 0, 0),            (0, 0, 0.50)),
        ('Pelvis',    'Root',     (0, 0, 0.85),         (0, 0, 1.15)),
        ('Spine',     'Pelvis',   (0, 0, 1.15),         (0.04, 0, 1.42)),
        ('Chest',     'Spine',    (0.04, 0, 1.42),      (0.06, 0, 1.62)),
        ('Head',      'Chest',    (0.06, 0, 1.62),      (0.08, 0, 1.94)),
        ('CloakL',    'Pelvis',   (0, 0.18, 0.88),      (-0.08, 0.26, 0.18)),
        ('CloakR',    'Pelvis',   (0, -0.18, 0.88),     (-0.08, -0.26, 0.18)),
        ('CloakBack', 'Pelvis',   (-0.14, 0, 0.90),     (-0.30, 0, 0.16)),
        ('ShoulderL', 'Chest',    (0.04, 0.14, 1.54),   (0.04, 0.28, 1.54)),
        ('UpperArmL', 'ShoulderL',(0.04, 0.28, 1.54),   (0.10, 0.34, 1.24)),
        ('ForearmL',  'UpperArmL',(0.10, 0.34, 1.24),   (0.28, 0.30, 1.06)),
        ('ShoulderR', 'Chest',    (0.04, -0.14, 1.54),  (0.04, -0.28, 1.54)),
        ('UpperArmR', 'ShoulderR',(0.04, -0.28, 1.54),  (0.10, -0.34, 1.24)),
        ('ForearmR',  'UpperArmR',(0.10, -0.34, 1.24),  (0.28, -0.30, 1.06)),
    ]
    arm = create_armature('EnemyRig_mob_wraith', bones)
    sb = SculptBuilder([b[0] for b in bones])
    shroud, shroud_hi = hex_col('#2b223d'), hex_col('#4d3b6e')
    ectoplasm, eye_glow = hex_col('#9a7dff'), hex_col('#d4b8ff')
    def robe_profile(ang, px, py, ri, nr):
        fold = 1.0 + 0.14 * math.sin(ang * 5.0 + ri * 0.4)
        return px * fold, py * fold
    sb.add_loft([((-0.08, 0, 0.18), 0.28, 0.32, 0.0, {'Pelvis': 0.5, 'CloakBack': 0.5}), ((-0.04, 0, 0.55), 0.22, 0.26, 0.0, {'Pelvis': 1.0}), ((0.00, 0, 0.92), 0.16, 0.20, 0.04, {'Pelvis': 0.4, 'Spine': 0.6}), ((0.03, 0, 1.28), 0.17, 0.24, 0.08, {'Spine': 0.3, 'Chest': 0.7}), ((0.05, 0, 1.56), 0.18, 0.28, 0.10, {'Chest': 1.0})], segs=18, col=shroud, weights={'Pelvis': 1.0}, cap_start=False, profile_fn=robe_profile, grad_top=shroud_hi)
    sb.add_tube([(-0.08, 0.20, 0.92), (-0.14, 0.27, 0.52), (-0.22, 0.32, 0.12)], [(0.04, 0.09), (0.035, 0.075), (0.015, 0.025)], 9, shroud_hi, {'CloakL': 1.0}, grad_top=ectoplasm)
    sb.add_tube([(-0.08, -0.20, 0.92), (-0.14, -0.27, 0.52), (-0.22, -0.32, 0.12)], [(0.04, 0.09), (0.035, 0.075), (0.015, 0.025)], 9, shroud_hi, {'CloakR': 1.0}, grad_top=ectoplasm)
    sb.add_tube([(-0.14, 0.0, 1.10), (-0.26, 0.0, 0.60), (-0.40, 0.0, 0.06)], [(0.05, 0.16), (0.04, 0.13), (0.015, 0.04)], 10, shroud, {'CloakBack': 1.0}, grad_top=ectoplasm)
    sb.add_loft([((0.04, 0, 1.56), 0.16, 0.18, 0.08, {'Chest': 0.4, 'Head': 0.6}), ((0.07, 0, 1.74), 0.18, 0.17, 0.10, {'Head': 1.0}), ((0.03, 0, 1.92), 0.14, 0.13, -0.18, {'Head': 1.0}), ((-0.14, 0, 1.96), 0.07, 0.065, -0.50, {'Head': 1.0}), ((-0.28, 0, 1.88), 0.02, 0.02, -0.75, {'Head': 1.0})], segs=15, col=shroud, weights={'Head': 1.0}, grad_top=shroud_hi)
    for side in (1, -1):
        sb.add_sculpt_ellipsoid((0.20, side * 0.048, 1.74), 0.022, 0.020, 0.016, eye_glow, {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.05, side * 0.27, 1.54), (0.11, side * 0.34, 1.24), (0.27, side * 0.30, 1.06)], [0.085, 0.072, 0.055], 10, shroud_hi, [{s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}])
        for fi in (-1, 0, 1):
            sb.add_horn((0.27, side * 0.30 + fi * 0.025, 1.06), (0.35, side * 0.30 + fi * 0.032, 1.04), (0.41, side * 0.30 + fi * 0.036, 1.00), (0.45, side * 0.30 + fi * 0.038, 0.96), 0.014, 7, ectoplasm, {s_f: 1.0}, mat_idx=1)
    sb.add_tube([(0.16, -0.30, 0.42), (0.30, -0.30, 1.10), (0.48, -0.28, 1.88)], [0.022, 0.024, 0.026], 9, shroud_hi, {'ForearmR': 1.0})
    sb.add_blade((0.48, -0.28, 1.88), (0.85, 0.12, -0.45), 0.72, 0.095, 0.016, ectoplasm, {'ForearmR': 1.0}, mat_idx=1, curve=0.18)
    obj = sb.finalize_object('mob_wraith', make_materials(), arm)
    bake_nla_clips(arm, wraith_pose)
    return arm, obj, 'Hollow Wraith'

def build_mob_dark_knight():
    bones = make_biped_bones(h=2.02, shoulder_w=0.33, hip_w=0.15, hunch=0.03)
    arm = create_armature('EnemyRig_mob_dark_knight', bones)
    sb = SculptBuilder([b[0] for b in bones])
    plate, plate_hi = hex_col('#2c3038'), hex_col('#4a5160')
    trim, steel, crimson, eye_glow = hex_col('#b83838'), hex_col('#8f98a6'), hex_col('#8e1f28'), hex_col('#ff4a4a')
    sb.add_loft([((0.00, 0, 0.92), 0.16, 0.20, 0.02, {'Pelvis': 1.0}), ((0.02, 0, 1.16), 0.17, 0.21, 0.03, {'Spine': 1.0}), ((0.05, 0, 1.44), 0.21, 0.29, 0.05, {'Chest': 1.0}), ((0.06, 0, 1.62), 0.19, 0.26, 0.03, {'Chest': 1.0}), ((0.06, 0, 1.72), 0.11, 0.13, 0.02, {'Neck': 1.0})], segs=15, col=plate, weights={'Spine': 1.0}, grad_top=plate_hi)
    sb.add_loft([((0.00, 0, 0.62), 0.21, 0.25, 0.0, {'Pelvis': 1.0}), ((0.00, 0, 0.96), 0.18, 0.22, 0.0, {'Pelvis': 1.0})], segs=15, col=crimson, weights={'Pelvis': 1.0}, cap_start=False)
    sb.add_tube([(0.00, 0, 1.64), (-0.14, 0, 1.28), (-0.24, 0, 0.84), (-0.32, 0, 0.34)], [(0.035, 0.28), (0.035, 0.34), (0.035, 0.38), (0.025, 0.42)], 12, crimson, [{'Chest': 1.0}, {'Chest': 0.5, 'Spine': 0.5}, {'Spine': 0.4, 'Pelvis': 0.6}, {'Pelvis': 1.0}])
    sb.add_loft([((0.06, 0, 1.72), 0.13, 0.125, 0.02, {'Head': 1.0}), ((0.07, 0, 1.88), 0.145, 0.135, 0.02, {'Head': 1.0}), ((0.06, 0, 2.02), 0.125, 0.115, 0.0, {'Head': 1.0}), ((0.05, 0, 2.07), 0.06, 0.055, 0.0, {'Head': 1.0})], segs=15, col=plate, weights={'Head': 1.0}, grad_top=plate_hi)
    sb.add_sculpt_ellipsoid((0.19, 0, 1.87), 0.022, 0.078, 0.015, eye_glow, {'Head': 1.0}, segs=9, rings=6, mat_idx=1)
    for side in (1, -1):
        sb.add_horn((0.07, side * 0.11, 1.94), (0.10, side * 0.23, 2.02), (0.14, side * 0.30, 2.14), (0.17, side * 0.26, 2.26), 0.034, 9, trim, {'Head': 1.0}, mat_idx=1)
    for side, s_sh in ((1, 'ShoulderL'), (-1, 'ShoulderR')):
        sb.add_sculpt_ellipsoid((0.06, side * 0.32, 1.56), 0.145, 0.135, 0.12, plate_hi, {s_sh: 0.6, 'Chest': 0.4}, segs=12, rings=7)
        sb.add_horn((0.06, side * 0.35, 1.64), (0.05, side * 0.42, 1.72), (0.04, side * 0.46, 1.80), (0.03, side * 0.48, 1.86), 0.028, 8, trim, {s_sh: 1.0}, mat_idx=1)
    for side, s_u, s_f in ((1, 'UpperArmL', 'ForearmL'), (-1, 'UpperArmR', 'ForearmR')):
        sb.add_tube([(0.06, side * 0.32, 1.52), (0.09, side * 0.37, 1.15), (0.20, side * 0.35, 0.86), (0.27, side * 0.32, 0.78)], [0.082, 0.072, 0.068, 0.074], 10, plate, [{s_u: 1.0}, {s_u: 0.5, s_f: 0.5}, {s_f: 1.0}, {s_f: 1.0}], grad_top=plate_hi)
    for side, s_t, s_s in ((1, 'ThighL', 'ShinL'), (-1, 'ThighR', 'ShinR')):
        sb.add_tube([(0.00, side * 0.15, 0.94), (0.04, side * 0.16, 0.50), (0.02, side * 0.16, 0.09), (0.10, side * 0.16, 0.05)], [0.098, 0.082, 0.076, 0.092], 10, plate, [{s_t: 1.0}, {s_t: 0.5, s_s: 0.5}, {s_s: 1.0}, {s_s: 1.0}], grad_top=plate_hi)
    sb.add_tube([(0.20, -0.32, 0.62), (0.31, -0.32, 0.84)], [0.022, 0.024], 9, plate_hi, {'ForearmR': 1.0})
    sb.add_sculpt_ellipsoid((0.31, -0.32, 0.84), 0.036, 0.14, 0.028, trim, {'ForearmR': 1.0}, segs=9, rings=6, mat_idx=1)
    sb.add_blade((0.31, -0.32, 0.84), (0.76, 0.03, 0.65), 1.15, 0.078, 0.020, steel, {'ForearmR': 1.0}, mat_idx=1)
    sb.add_shield((0.26, 0.36, 0.90), (0.45, 0.88, 0.06), (0, 0, 1), 0.28, 0.40, 0.06, plate_hi, trim, {'ForearmL': 1.0})
    obj = sb.finalize_object('mob_dark_knight', make_materials(), arm)
    bake_nla_clips(arm, biped_pose)
    return arm, obj, 'Dark Knight'

MONSTERS = [
    ('mob_goblin',      build_mob_goblin,      60),
    ('mob_skeleton',    build_mob_skeleton,    70),
    ('mob_bandit',      build_mob_bandit,      76),
    ('mob_wolf',        build_mob_wolf,        58),
    ('mob_troll',       build_mob_troll,       96),
    ('mob_frost_giant', build_mob_frost_giant, 112),
    ('mob_wraith',      build_mob_wraith,      80),
    ('mob_dark_knight', build_mob_dark_knight, 84),
]

def inspect_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF', f'Not a GLB: {path}'
    jlen, jtype = struct.unpack_from('<II', data, 12)
    gltf = json.loads(data[20:20 + jlen].decode('utf-8'))
    acc = gltf.get('accessors', [])
    tris, verts = 0, 0
    bmin, bmax = [1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]
    has_color = False
    has_skin = bool(gltf.get('skins'))
    for m in gltf.get('meshes', []):
        for p in m.get('primitives', []):
            attrs = p.get('attributes', {})
            if 'COLOR_0' in attrs:
                has_color = True
            if 'indices' in p:
                tris += acc[p['indices']]['count'] // 3
            pos_i = attrs.get('POSITION')
            if pos_i is not None:
                a = acc[pos_i]
                verts += a['count']
                if 'min' in a and 'max' in a:
                    for k in range(3):
                        bmin[k] = min(bmin[k], a['min'][k])
                        bmax[k] = max(bmax[k], a['max'][k])
    anims = [a.get('name') for a in gltf.get('animations', [])]
    return {
        'bytes': len(data), 'tris': tris, 'verts': verts,
        'anims': anims, 'has_color': has_color, 'has_skin': has_skin,
        'bounds': {'min': [round(x, 3) for x in bmin], 'max': [round(x, 3) for x in bmax]},
    }

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    results = []
    for mid, builder, target_h in MONSTERS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.render.fps = FPS
        arm, obj, label = builder()
        bpy.ops.object.select_all(action='DESELECT')
        arm.select_set(True)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = arm
        out_path = os.path.join(OUT_DIR, mid + '.glb')
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format='GLB',
            use_selection=True,
            export_yup=True,
            export_apply=False,
            export_texcoords=False,
            export_normals=True,
            export_attributes=True,
            export_materials='EXPORT',
            export_skins=True,
            export_all_influences=False,
            export_def_bones=True,
            export_animations=True,
            export_animation_mode='NLA_TRACKS',
            export_nla_strips=True,
            export_optimize_animation_size=True,
            export_bake_animation=False,
        )
        info = inspect_glb(out_path)
        info['id'] = mid
        info['label'] = label
        info['height'] = target_h
        results.append(info)
        print(f"[monster-pack] {mid}.glb -> {info['bytes']}B, {info['tris']} tris, {info['verts']} verts, color={info['has_color']}, skin={info['has_skin']}, clips={len(info['anims'])} {info['anims']}, Y=[{info['bounds']['min'][1]}, {info['bounds']['max'][1]}]")
    summary_path = os.path.join(OUT_DIR, 'mob_pack_summary.json')
    with open(summary_path, 'w') as f:
        json.dump(results, f, indent=2)
    print(f"[monster-pack] Done! Wrote {len(results)} GLBs to {OUT_DIR}")

if __name__ == '__main__':
    main()
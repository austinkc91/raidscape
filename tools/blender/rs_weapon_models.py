#!/usr/bin/env python3
"""Home-grown AAA OSRS fantasy 3D weapon & shield generator for Raidscape.

Builds 7 sculpted, beveled, high-craft glTF binary (.glb) models in headless
Blender 5.2.2 LTS:
  - assets/models/weapons/sword_long.glb
  - assets/models/weapons/scimitar.glb
  - assets/models/weapons/battleaxe.glb
  - assets/models/weapons/warhammer.glb
  - assets/models/weapons/staff_arcane.glb
  - assets/models/weapons/bow_long.glb
  - assets/models/weapons/shield_kite.glb

Coordinate convention (glTF Y-up, hero scale = 168 world px):
  - Weapons: grip center at (0, 0, 0), weapon extends along +Y, pommel/butt
    along -Y, cutting edge / bow belly / striking face along +X, thickness/guard
    width along Z.
  - Shield: center at (0, 0, 0), domed front faces +Z, crown at +Y, point at -Y,
    width along +-X.

Named materials for runtime tier/metal tinting in js/scene3d.js:
  - WeaponMetal   : primary blade / head / metal fittings (tinted by tier)
  - WeaponAccent  : gold/brass trim, fuller inlays, collars, rivets
  - WeaponWood    : hardwood hafts / gnarled staff shaft
  - WeaponLeather : ribbed grip wraps & shield straps
  - WeaponGem     : runic crystals, pommel jewels, glowing cores
  - BowWood       : recurve bow limbs
  - BowString     : taut bowstring
  - ShieldPlate   : domed heraldic kiteshield plate (tinted by tier)
  - ShieldTrim    : rolled rim, keel ribs, boss flange, rivets
  - ShieldEmblem  : central crest gem & filigree accents
"""

import json
import math
import os
import sys
import time

import bpy
import bmesh
from mathutils import Matrix, Vector

TAU = math.tau

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "assets", "models", "weapons")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, roughness=0.45, metallic=0.12, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    # Multiply Base Color by vertex Color attribute for baked AO / sculpting depth
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    mix.inputs[6].default_value = (*base_color, 1.0)
    nt.links.new(vcol.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_material_bank():
    return {
        "WeaponMetal": make_material("WeaponMetal", (0.86, 0.90, 0.95), roughness=0.38, metallic=0.16),
        "WeaponAccent": make_material("WeaponAccent", (0.93, 0.78, 0.38), roughness=0.34, metallic=0.18),
        "WeaponWood": make_material("WeaponWood", (0.48, 0.31, 0.17), roughness=0.72, metallic=0.02),
        "WeaponLeather": make_material("WeaponLeather", (0.34, 0.21, 0.13), roughness=0.76, metallic=0.02),
        "WeaponGem": make_material("WeaponGem", (0.58, 0.88, 1.0), roughness=0.22, metallic=0.05,
                                   emission=(0.45, 0.82, 1.0), emission_strength=0.65),
        "BowWood": make_material("BowWood", (0.62, 0.42, 0.22), roughness=0.62, metallic=0.02),
        "BowString": make_material("BowString", (0.90, 0.87, 0.78), roughness=0.80, metallic=0.0),
        "ShieldPlate": make_material("ShieldPlate", (0.84, 0.88, 0.94), roughness=0.40, metallic=0.15),
        "ShieldTrim": make_material("ShieldTrim", (0.92, 0.76, 0.36), roughness=0.34, metallic=0.18),
        "ShieldEmblem": make_material("ShieldEmblem", (0.98, 0.82, 0.36), roughness=0.26, metallic=0.10,
                                      emission=(0.95, 0.76, 0.28), emission_strength=0.35),
    }


class MeshBuilder:
    """High-craft procedural bmesh builder with multi-material support & vertex-color AO."""

    def __init__(self, name, mats):
        self.name = name
        self.mats = mats
        self.mat_order = []
        self.mat_index = {}
        self.bm = bmesh.new()
        self.color_layer = self.bm.loops.layers.color.new("Color")

    def _get_mat_idx(self, mat_name):
        if mat_name not in self.mat_index:
            self.mat_index[mat_name] = len(self.mat_order)
            self.mat_order.append(mat_name)
        return self.mat_index[mat_name]

    def _paint_face(self, face, mat_idx, col, smooth=True):
        face.material_index = mat_idx
        face.smooth = smooth
        rgba = (col[0], col[1], col[2], 1.0)
        for loop in face.loops:
            loop[self.color_layer] = rgba

    def add_loft(self, rings, mat_name, ring_colors=None, closed_u=True, cap_start=True, cap_end=True, smooth=True):
        """Loft a sequence of 3D point rings [(x,y,z), ...] with per-ring shading colors."""
        mi = self._get_mat_idx(mat_name)
        n_rings = len(rings)
        if n_rings < 2:
            return []
        n_pts = len(rings[0])
        v_rings = []
        for r in rings:
            v_rings.append([self.bm.verts.new(p) for p in r])
        faces = []
        for ri in range(n_rings - 1):
            c0 = ring_colors[ri] if ring_colors else (1.0, 1.0, 1.0)
            c1 = ring_colors[ri + 1] if ring_colors else c0
            c_mid = tuple(0.5 * (c0[k] + c1[k]) for k in range(3))
            r0 = v_rings[ri]
            r1 = v_rings[ri + 1]
            count = n_pts if closed_u else n_pts - 1
            for i in range(count):
                j = (i + 1) % n_pts
                try:
                    f = self.bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                    self._paint_face(f, mi, c_mid, smooth=smooth)
                    faces.append(f)
                except ValueError:
                    pass
        if cap_start and closed_u:
            c = ring_colors[0] if ring_colors else (0.92, 0.92, 0.92)
            center = sum((Vector(p) for p in rings[0]), Vector()) / n_pts
            cv = self.bm.verts.new(center)
            for i in range(n_pts):
                j = (i + 1) % n_pts
                try:
                    f = self.bm.faces.new((cv, v_rings[0][j], v_rings[0][i]))
                    self._paint_face(f, mi, c, smooth=False)
                    faces.append(f)
                except ValueError:
                    pass
        if cap_end and closed_u:
            c = ring_colors[-1] if ring_colors else (0.92, 0.92, 0.92)
            center = sum((Vector(p) for p in rings[-1]), Vector()) / n_pts
            cv = self.bm.verts.new(center)
            for i in range(n_pts):
                j = (i + 1) % n_pts
                try:
                    f = self.bm.faces.new((cv, v_rings[-1][i], v_rings[-1][j]))
                    self._paint_face(f, mi, c, smooth=False)
                    faces.append(f)
                except ValueError:
                    pass
        return faces

    def add_tube(self, pts, radii, segs, mat_name, colors=None, cap_start=True, cap_end=True, smooth=True, twist=0.0):
        """Sweep a circular or elliptical cross-section along a 3D polyline."""
        n = len(pts)
        vecs = [Vector(p) for p in pts]
        rings = []
        # Parallel transport frame
        t0 = (vecs[1] - vecs[0]).normalized()
        ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
        u = (ref - t0 * ref.dot(t0)).normalized()
        v = t0.cross(u).normalized()
        for i in range(n):
            if i == 0:
                t = (vecs[1] - vecs[0]).normalized()
            elif i == n - 1:
                t = (vecs[-1] - vecs[-2]).normalized()
            else:
                t = (vecs[i + 1] - vecs[i - 1]).normalized()
            u = u - t * u.dot(t)
            if u.length < 1e-6:
                u = Vector((1, 0, 0))
            u.normalize()
            v = t.cross(u).normalized()
            rad = radii[i]
            rx, ry = rad if isinstance(rad, (tuple, list)) else (rad, rad)
            ang_off = twist * (i / max(1, n - 1))
            ring = []
            for s in range(segs):
                a = TAU * s / segs + ang_off
                p = vecs[i] + u * (rx * math.cos(a)) + v * (ry * math.sin(a))
                ring.append(p)
            rings.append(ring)
        return self.add_loft(rings, mat_name, ring_colors=colors, closed_u=True,
                             cap_start=cap_start, cap_end=cap_end, smooth=smooth)

    def add_lathe(self, profile, segs, mat_name, axis="Y", center=(0, 0, 0), colors=None, smooth=True, scale_xz=(1.0, 1.0)):
        """Revolve a 2D (along, radius) profile around an axis."""
        cx, cy, cz = center
        sx, sz = scale_xz
        rings = []
        rcols = []
        for idx, (al, rad) in enumerate(profile):
            r_eff = max(0.02, rad)
            ring = []
            for s in range(segs):
                a = TAU * s / segs
                ca, sa = math.cos(a), math.sin(a)
                if axis == "Y":
                    ring.append((cx + r_eff * sx * ca, cy + al, cz + r_eff * sz * sa))
                elif axis == "Z":
                    ring.append((cx + r_eff * sx * ca, cy + r_eff * sz * sa, cz + al))
                else:
                    ring.append((cx + al, cy + r_eff * sx * ca, cz + r_eff * sz * sa))
            rings.append(ring)
            rcols.append(colors[idx] if colors else (1.0, 1.0, 1.0))
        return self.add_loft(rings, mat_name, ring_colors=rcols, closed_u=True, cap_start=True, cap_end=True, smooth=smooth)

    def add_ellipsoid(self, center, rx, ry, rz, mat_name, col=(1.0, 1.0, 1.0), segs=14, rings_n=8, smooth=True):
        cx, cy, cz = center
        rings = []
        rcols = []
        for ri in range(1, rings_n):
            lat = -math.pi * 0.5 + math.pi * ri / rings_n
            cl = math.cos(lat)
            sl = math.sin(lat)
            shade = 0.84 + 0.16 * (0.5 + 0.5 * sl)
            rcols.append((col[0] * shade, col[1] * shade, col[2] * shade))
            ring = []
            for s in range(segs):
                a = TAU * s / segs
                ring.append((cx + rx * cl * math.cos(a), cy + ry * sl, cz + rz * cl * math.sin(a)))
            rings.append(ring)
        return self.add_loft(rings, mat_name, ring_colors=rcols, closed_u=True, cap_start=True, cap_end=True, smooth=smooth)

    def add_gem(self, center, rx, ry, rz, mat_name="WeaponGem", col=(1.0, 1.0, 1.0), facets=6):
        """Faceted emerald/diamond-cut fantasy crystal gem."""
        cx, cy, cz = center
        mi = self._get_mat_idx(mat_name)
        top = self.bm.verts.new((cx, cy + ry, cz))
        bot = self.bm.verts.new((cx, cy - ry, cz))
        upper = [
            self.bm.verts.new((cx + rx * 0.72 * math.cos(TAU * i / facets),
                               cy + ry * 0.42,
                               cz + rz * 0.72 * math.sin(TAU * i / facets)))
            for i in range(facets)
        ]
        lower = [
            self.bm.verts.new((cx + rx * math.cos(TAU * (i + 0.5) / facets),
                               cy - ry * 0.15,
                               cz + rz * math.sin(TAU * (i + 0.5) / facets)))
            for i in range(facets)
        ]
        for i in range(facets):
            j = (i + 1) % facets
            for verts, sh in (
                ((top, upper[i], upper[j]), 1.0),
                ((upper[i], lower[i], upper[j]), 0.94),
                ((upper[j], lower[i], lower[j]), 0.88),
                ((bot, lower[j], lower[i]), 0.80),
            ):
                try:
                    f = self.bm.faces.new(verts)
                    self._paint_face(f, mi, (col[0] * sh, col[1] * sh, col[2] * sh), smooth=False)
                except ValueError:
                    pass

    def add_rivet(self, pos, normal, radius, mat_name="WeaponAccent", col=(0.95, 0.92, 0.85)):
        """Small domed rivet stud oriented along normal."""
        n = Vector(normal).normalized()
        ref = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((1, 0, 0))
        u = (ref - n * ref.dot(n)).normalized()
        v = n.cross(u).normalized()
        p0 = Vector(pos)
        segs = 8
        rings = []
        for h, r in ((0.0, radius), (radius * 0.45, radius * 0.78), (radius * 0.72, radius * 0.30)):
            ring = [p0 + n * h + u * (r * math.cos(TAU * i / segs)) + v * (r * math.sin(TAU * i / segs))
                    for i in range(segs)]
            rings.append(ring)
        self.add_loft(rings, mat_name, ring_colors=[
            (col[0] * 0.82, col[1] * 0.82, col[2] * 0.82),
            (col[0] * 0.96, col[1] * 0.96, col[2] * 0.96),
            col,
        ], closed_u=True, cap_start=False, cap_end=True, smooth=True)

    def finalize_and_export(self, filepath):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(self.name + "Mesh")
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mn in self.mat_order:
            mesh.materials.append(self.mats[mn])
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)

        # Compute stats before export
        tris = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        xs = [v.co.x for v in mesh.vertices]
        ys = [v.co.y for v in mesh.vertices]
        zs = [v.co.z for v in mesh.vertices]
        bounds = {
            "min": [round(min(xs), 2), round(min(ys), 2), round(min(zs), 2)],
            "max": [round(max(xs), 2), round(max(ys), 2), round(max(zs), 2)],
            "size": [round(max(xs) - min(xs), 2), round(max(ys) - min(ys), 2), round(max(zs) - min(zs), 2)],
        }

        # Blender is Z-up; our builder authored directly in glTF Y-up coordinates
        # (X=right/edge, Y=up/along, Z=front/thickness). Rotate +90 deg X before
        # export_yup=True so glTF output matches our authored Y-up coordinates 1:1.
        obj.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

        bpy.ops.export_scene.gltf(
            filepath=filepath,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_normals=True,
            export_materials="EXPORT",
            export_vertex_color="ACTIVE",
        )
        size_bytes = os.path.getsize(filepath)
        return {"name": self.name, "tris": tris, "bytes": size_bytes, "bounds": bounds, "materials": list(self.mat_order)}


def _add_leather_grip(mb, y_start, y_end, rx=1.75, rz=1.35, ribs=7, mat_name="WeaponLeather"):
    """Sculpted ribbed leather-wrapped grip with organic palm swell."""
    profile = []
    cols = []
    steps = ribs * 4
    for i in range(steps + 1):
        t = i / steps
        y = y_start + (y_end - y_start) * t
        swell = 1.0 + 0.14 * math.sin(math.pi * t)
        rib = 1.0 + 0.09 * math.sin(t * ribs * TAU)
        sh = 0.80 + 0.20 * (0.5 + 0.5 * math.sin(t * ribs * TAU))
        profile.append((y, rx * swell * rib))
        cols.append((sh, sh * 0.96, sh * 0.92))
    mb.add_lathe(profile, 14, mat_name, axis="Y", colors=cols, smooth=True, scale_xz=(1.0, rz / rx))


# =========================================================================
# 1. sword_long.glb — Knightly OSRS Longsword
# =========================================================================
def build_sword_long(mats):
    mb = MeshBuilder("SwordLong", mats)

    # Leather-wrapped grip (-9.5 to +6.5)
    _add_leather_grip(mb, -9.5, 6.5, rx=1.72, rz=1.35, ribs=7)

    # Gold grip collars at top & bottom of grip
    mb.add_lathe([(-10.4, 2.0), (-9.8, 2.25), (-9.2, 2.0)], 14, "WeaponAccent",
                 colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.86, 0.82, 0.78)], scale_xz=(1.0, 0.82))
    mb.add_lathe([(6.0, 2.15), (6.8, 2.45), (7.5, 2.20)], 14, "WeaponAccent",
                 colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.90, 0.88, 0.84)], scale_xz=(1.0, 0.82))

    # Sculpted faceted octagonal pommel (-10.4 to -16.8)
    mb.add_lathe([
        (-10.4, 1.55), (-11.6, 2.65), (-13.4, 3.45), (-15.0, 2.85), (-16.2, 1.45), (-16.8, 0.25)
    ], 8, "WeaponAccent", colors=[
        (0.84, 0.80, 0.75), (0.96, 0.94, 0.88), (1.0, 1.0, 0.98),
        (0.92, 0.88, 0.82), (0.84, 0.80, 0.74), (0.78, 0.74, 0.68)
    ], smooth=False, scale_xz=(1.05, 0.78))
    mb.add_gem((0.0, -13.5, 2.55), 1.35, 1.35, 0.75, "WeaponGem")
    mb.add_gem((0.0, -13.5, -2.55), 1.35, 1.35, 0.75, "WeaponGem")

    # Swept winged crossguard (along +-X, curving slightly forward toward +Y)
    for sgn in (-1, 1):
        pts = [
            (0.0, 8.6, 0.0),
            (sgn * 3.8, 8.7, 0.0),
            (sgn * 7.8, 9.2, 0.0),
            (sgn * 10.8, 10.4, 0.0),
            (sgn * 12.6, 11.8, 0.0),
        ]
        rads = [(2.1, 1.75), (1.75, 1.45), (1.45, 1.2), (1.25, 1.05), (1.55, 1.3)]
        cols = [(0.92, 0.90, 0.86), (0.96, 0.95, 0.92), (1.0, 0.98, 0.95), (0.96, 0.94, 0.90), (1.0, 1.0, 0.98)]
        mb.add_tube(pts, rads, 10, "WeaponAccent", colors=cols, smooth=True)
        # Curled quillon finial sphere
        mb.add_ellipsoid((sgn * 12.8, 12.0, 0.0), 1.6, 1.6, 1.35, "WeaponAccent", col=(1.0, 0.98, 0.92), segs=10, rings_n=6)

    # Central rain-guard shield & bezel gem
    mb.add_ellipsoid((0.0, 9.4, 0.0), 3.3, 2.7, 2.1, "WeaponAccent", col=(0.98, 0.95, 0.90), segs=10, rings_n=6, smooth=False)
    mb.add_gem((0.0, 9.5, 2.05), 1.55, 1.85, 0.75, "WeaponGem")
    mb.add_gem((0.0, 9.5, -2.05), 1.55, 1.85, 0.75, "WeaponGem")

    # Sculpted fullered double-edged blade (+10.5 to +68.0)
    # Cross-section has 8 points: edge(+X), bevel_f, fuller_rim_f, fuller_center_f,
    # edge(-X), fuller_center_b, fuller_rim_b, bevel_b — creating a genuine recessed fuller!
    blade_stations = [
        # (y, half_w, spine_z, fuller_depth, shade)
        (10.5, 3.85, 1.38, 0.10, 0.88),
        (14.5, 4.15, 1.30, 0.42, 0.95),
        (22.0, 4.05, 1.18, 0.46, 0.98),
        (32.0, 3.80, 1.04, 0.42, 1.00),
        (42.0, 3.40, 0.90, 0.34, 1.00),
        (51.0, 2.80, 0.74, 0.16, 0.98),
        (58.5, 1.95, 0.54, 0.00, 0.96),
        (64.2, 0.95, 0.30, 0.00, 0.94),
        (68.2, 0.06, 0.05, 0.00, 1.00),
    ]
    rings = []
    cols = []
    for y, hw, sz, fd, sh in blade_stations:
        fz = max(0.12, sz - fd)
        fw = hw * 0.32
        ring = [
            (hw, y, 0.0),          # +X cutting edge
            (fw, y, sz),           # +X front ridge
            (0.0, y, fz),          # front fuller trough
            (-fw, y, sz),          # -X front ridge
            (-hw, y, 0.0),         # -X cutting edge
            (-fw, y, -sz),         # -X back ridge
            (0.0, y, -fz),         # back fuller trough
            (fw, y, -sz),          # +X back ridge
        ]
        rings.append(ring)
        cols.append((sh, sh, sh))
    mb.add_loft(rings, "WeaponMetal", ring_colors=cols, closed_u=True, cap_start=True, cap_end=True, smooth=False)

    # Subtle gold fuller inlay strips on both faces
    for z_sgn in (-1, 1):
        mb.add_tube(
            [(0.0, 13.0, z_sgn * 0.92), (0.0, 25.0, z_sgn * 0.76),
             (0.0, 38.0, z_sgn * 0.62), (0.0, 48.0, z_sgn * 0.52)],
            [0.36, 0.34, 0.28, 0.16], 6, "WeaponAccent",
            colors=[(0.96, 0.94, 0.88)] * 4, smooth=True
        )

    return mb.finalize_and_export(os.path.join(OUT_DIR, "sword_long.glb"))


# =========================================================================
# 2. scimitar.glb — Iconic OSRS Curved Scimitar
# =========================================================================
def build_scimitar(mats):
    mb = MeshBuilder("Scimitar", mats)

    # Slightly ergonomic curved leather grip (-9.5 to +6.0)
    _add_leather_grip(mb, -9.5, 6.0, rx=1.68, rz=1.32, ribs=6)

    # Hooked scimitar pommel curving toward +X (protecting the hand)
    pom_pts = [(0.0, -9.5, 0.0), (0.8, -11.8, 0.0), (2.6, -13.4, 0.0), (5.0, -13.0, 0.0)]
    mb.add_tube(pom_pts, [(1.95, 1.55), (2.15, 1.7), (1.85, 1.45), (1.15, 0.95)], 10, "WeaponAccent",
                colors=[(0.88, 0.85, 0.80), (0.98, 0.95, 0.90), (1.0, 0.98, 0.92), (0.95, 0.92, 0.86)])

    # Swept knuckle-guard (iconic OSRS D-guard arcing from quillon to pommel on +X side)
    knuckle_pts = [
        (-5.4, 7.6, 0.0),
        (0.0, 7.4, 0.0),
        (6.4, 7.8, 0.0),
        (9.2, 4.4, 0.0),
        (9.0, -1.8, 0.0),
        (7.4, -8.0, 0.0),
        (4.8, -12.6, 0.0),
    ]
    mb.add_tube(knuckle_pts,
                [(1.25, 1.0), (1.95, 1.6), (1.55, 1.25), (1.15, 0.95), (1.08, 0.90), (1.05, 0.88), (1.0, 0.85)],
                10, "WeaponAccent",
                colors=[(0.96, 0.94, 0.88), (1.0, 0.98, 0.92), (0.98, 0.96, 0.90),
                        (0.95, 0.92, 0.86), (0.95, 0.92, 0.86), (0.92, 0.88, 0.82), (0.90, 0.86, 0.80)])
    mb.add_ellipsoid((-5.8, 7.9, 0.0), 1.45, 1.45, 1.2, "WeaponAccent", col=(1.0, 0.98, 0.92), segs=10, rings_n=6)
    mb.add_gem((0.6, 7.6, 1.65), 1.35, 1.35, 0.65, "WeaponGem")
    mb.add_gem((0.6, 7.6, -1.65), 1.35, 1.35, 0.65, "WeaponGem")

    # Iconic OSRS curved scimitar blade: single-edged, widening toward a dramatic flared clip-point!
    # Stations: (cx, cy, back_w, edge_w, thick_z, fuller_d, shade)
    scim_stations = [
        (0.0,  8.0, 2.2, 2.6, 1.25, 0.15, 0.88),
        (0.5, 15.0, 2.1, 3.0, 1.22, 0.36, 0.94),
        (1.6, 23.0, 2.0, 3.5, 1.18, 0.40, 0.97),
        (3.4, 31.5, 1.9, 4.1, 1.12, 0.38, 1.00),
        (5.9, 39.5, 1.8, 4.9, 1.05, 0.34, 1.00),
        (9.1, 47.0, 1.8, 5.7, 0.95, 0.25, 1.00),   # classic broad flared belly!
        (12.2, 53.5, 1.6, 5.2, 0.82, 0.10, 0.98),  # clip-back begins
        (14.5, 58.8, 1.0, 3.1, 0.56, 0.00, 0.96),
        (15.6, 63.2, 0.25, 0.45, 0.18, 0.00, 1.00),
        (15.9, 64.5, 0.04, 0.04, 0.04, 0.00, 1.00),
    ]
    rings = []
    cols = []
    for i, (cx, cy, bw, ew, tz, fd, sh) in enumerate(scim_stations):
        # Local tangent along blade curve
        if i == 0:
            dx = scim_stations[1][0] - cx
            dy = scim_stations[1][1] - cy
        elif i == len(scim_stations) - 1:
            dx = cx - scim_stations[i - 1][0]
            dy = cy - scim_stations[i - 1][1]
        else:
            dx = scim_stations[i + 1][0] - scim_stations[i - 1][0]
            dy = scim_stations[i + 1][1] - scim_stations[i - 1][1]
        t_len = max(1e-5, math.hypot(dx, dy))
        # Normal pointing toward +X cutting edge (perpendicular to tangent in XY)
        nx, ny = dy / t_len, -dx / t_len
        fz = max(0.14, tz - fd)
        ring = [
            (cx + nx * ew, cy + ny * ew, 0.0),                         # razor cutting edge (+X)
            (cx + nx * (ew * 0.35), cy + ny * (ew * 0.35), tz * 0.86), # front bevel ridge
            (cx - nx * (bw * 0.25), cy - ny * (bw * 0.25), fz),        # front fuller groove
            (cx - nx * bw, cy - ny * bw, tz * 0.72),                   # thick spine front
            (cx - nx * bw, cy - ny * bw, -tz * 0.72),                  # thick spine back
            (cx - nx * (bw * 0.25), cy - ny * (bw * 0.25), -fz),       # back fuller groove
            (cx + nx * (ew * 0.35), cy + ny * (ew * 0.35), -tz * 0.86),# back bevel ridge
        ]
        rings.append(ring)
        cols.append((sh, sh, sh))
    mb.add_loft(rings, "WeaponMetal", ring_colors=cols, closed_u=True, cap_start=True, cap_end=True, smooth=False)

    return mb.finalize_and_export(os.path.join(OUT_DIR, "scimitar.glb"))


# =========================================================================
# 3. battleaxe.glb — Double-Bit Bearded Battleaxe
# =========================================================================
def build_battleaxe(mats):
    mb = MeshBuilder("Battleaxe", mats)

    # Tapered hardwood haft (-18 to +53) with subtle oval cross-section
    haft_pts = [(0.0, -18.0, 0.0), (0.0, -4.0, 0.0), (0.0, 14.0, 0.0), (0.0, 34.0, 0.0), (0.0, 52.5, 0.0)]
    haft_rads = [(1.75, 1.50), (1.85, 1.58), (1.92, 1.62), (2.10, 1.78), (2.35, 1.98)]
    mb.add_tube(haft_pts, haft_rads, 14, "WeaponWood",
                colors=[(0.82, 0.80, 0.76), (0.92, 0.90, 0.86), (0.96, 0.94, 0.90), (0.94, 0.92, 0.88), (0.88, 0.86, 0.82)])

    # Leather grip wrap (-9.0 to +7.0)
    _add_leather_grip(mb, -9.0, 7.0, rx=2.05, rz=1.78, ribs=7)

    # Brass ferrules & flanged spiked butt-cap
    for yc in (-9.6, 7.6, 36.0):
        mb.add_lathe([(yc - 0.9, 2.25), (yc, 2.52), (yc + 0.9, 2.25)], 14, "WeaponAccent",
                     colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.88, 0.85, 0.80)], scale_xz=(1.0, 0.86))
    mb.add_lathe([(-18.0, 2.15), (-19.5, 2.65), (-21.2, 1.80), (-23.4, 0.15)], 10, "WeaponAccent",
                 colors=[(0.90, 0.88, 0.82), (1.0, 0.98, 0.92), (0.92, 0.88, 0.82), (0.84, 0.80, 0.76)], smooth=False)

    # Riveted metal langets (reinforcing straps) along the upper haft
    for z_sgn in (-1, 1):
        mb.add_tube([(0.0, 26.0, z_sgn * 1.95), (0.0, 39.0, z_sgn * 2.12)],
                    [(0.85, 0.35), (0.95, 0.40)], 8, "WeaponAccent",
                    colors=[(0.92, 0.90, 0.86), (0.98, 0.96, 0.92)])
        for yr in (28.0, 32.5, 37.0):
            mb.add_rivet((0.0, yr, z_sgn * 2.35), (0.0, 0.0, z_sgn), 0.52, "WeaponAccent")

    # Heavy central axe eye socket housing (+40 to +53)
    mb.add_lathe([
        (39.0, 2.6), (41.0, 3.6), (46.5, 3.95), (52.0, 3.6), (53.8, 2.8)
    ], 12, "WeaponAccent", colors=[
        (0.86, 0.84, 0.80), (0.96, 0.94, 0.90), (1.0, 0.98, 0.94), (0.96, 0.94, 0.90), (0.88, 0.86, 0.82)
    ], smooth=False, scale_xz=(1.05, 0.92))
    mb.add_gem((0.0, 46.5, 3.65), 1.8, 2.3, 0.85, "WeaponGem")
    mb.add_gem((0.0, 46.5, -3.65), 1.8, 2.3, 0.85, "WeaponGem")

    # Top spear-spike finial (+53.5 to +65.0)
    mb.add_lathe([(53.5, 2.15), (55.5, 1.85), (59.5, 1.15), (65.0, 0.08)], 4, "WeaponMetal",
                 colors=[(0.90, 0.90, 0.90), (0.96, 0.96, 0.96), (1.0, 1.0, 1.0), (1.0, 1.0, 1.0)], smooth=False)

    # Double-bit bearded axe blades sweeping symmetrically in +X and -X
    # Each blade lofts radially from the eye socket out to a wide curved crescent cutting edge!
    for sgn in (-1, 1):
        # 5 radial stations from x=2.8 to x=18.8, with vertical span widening into a bearded crescent
        radial = [
            # (x_dist, y_top, y_bot, thick_mid, thick_edge, shade)
            (2.8,  51.0, 42.0, 2.55, 1.95, 0.86),
            (6.8,  53.2, 39.2, 2.15, 1.55, 0.93),
            (11.6, 56.2, 35.0, 1.65, 1.05, 0.97),
            (15.6, 58.6, 31.8, 0.98, 0.45, 1.00),
            (18.6, 59.8, 30.2, 0.08, 0.05, 1.00),  # razor bearded crescent edge!
        ]
        # Sample 7 vertical profile points along each radial slice to create a smooth curved crescent
        rings = []
        cols = []
        n_v = 7
        for xd, yt, yb, tm, te, sh in radial:
            # Front face top->bot, then back face bot->top
            front = []
            back = []
            for vi in range(n_v):
                u = vi / (n_v - 1)  # 0=top, 1=bottom
                y = yt * (1.0 - u) + yb * u
                # Crescent forward curve: center bows slightly further out than tips
                bow = math.sin(math.pi * u) * (1.8 if xd > 10 else 0.5)
                x = sgn * (xd + bow)
                # Thickness swells in the middle, bevels toward top/bottom edges
                th = tm * math.sin(math.pi * (0.15 + 0.70 * u)) + te * 0.25
                if xd >= 18.0:
                    th = 0.05
                front.append((x, y, th))
                back.append((x, y, -th))
            ring = front + list(reversed(back))
            rings.append(ring)
            cols.append((sh, sh, sh))
        mb.add_loft(rings, "WeaponMetal", ring_colors=cols, closed_u=True, cap_start=False, cap_end=True, smooth=False)

        # Raised gold cheek-trim rib & rivets on both faces
        for z_sgn in (-1, 1):
            mb.add_tube(
                [(sgn * 3.5, 46.5, z_sgn * 2.55), (sgn * 8.5, 46.5, z_sgn * 2.05), (sgn * 13.0, 46.5, z_sgn * 1.40)],
                [0.65, 0.55, 0.35], 6, "WeaponAccent",
                colors=[(0.95, 0.92, 0.86), (1.0, 0.98, 0.92), (0.94, 0.90, 0.84)]
            )
            mb.add_rivet((sgn * 6.2, 49.5, z_sgn * 2.15), (0.0, 0.0, z_sgn), 0.55, "WeaponAccent")
            mb.add_rivet((sgn * 6.2, 43.2, z_sgn * 2.15), (0.0, 0.0, z_sgn), 0.55, "WeaponAccent")

    return mb.finalize_and_export(os.path.join(OUT_DIR, "battleaxe.glb"))


# =========================================================================
# 4. warhammer.glb — Heavy Runic War Maul
# =========================================================================
def build_warhammer(mats):
    mb = MeshBuilder("Warhammer", mats)

    # Heavy reinforced hardwood haft (-18 to +51)
    haft_pts = [(0.0, -18.0, 0.0), (0.0, 0.0, 0.0), (0.0, 22.0, 0.0), (0.0, 42.0, 0.0), (0.0, 51.0, 0.0)]
    haft_rads = [(1.85, 1.65), (1.95, 1.72), (2.05, 1.80), (2.25, 1.98), (2.45, 2.15)]
    mb.add_tube(haft_pts, haft_rads, 14, "WeaponWood",
                colors=[(0.82, 0.80, 0.76), (0.92, 0.90, 0.86), (0.95, 0.93, 0.90), (0.92, 0.90, 0.86), (0.86, 0.84, 0.80)])

    # Leather grip wrap (-9.5 to +7.5)
    _add_leather_grip(mb, -9.5, 7.5, rx=2.18, rz=1.92, ribs=7)

    # Heavy flanged pommel & collars
    for yc in (-10.2, 8.2, 34.5):
        mb.add_lathe([(yc - 1.0, 2.35), (yc, 2.75), (yc + 1.0, 2.35)], 12, "WeaponAccent",
                     colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.88, 0.85, 0.80)])
    mb.add_lathe([(-18.0, 2.2), (-20.0, 3.1), (-22.0, 2.8), (-23.5, 1.2), (-24.2, 0.2)], 8, "WeaponAccent",
                 colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.96, 0.94, 0.88), (0.88, 0.85, 0.80), (0.82, 0.78, 0.74)],
                 smooth=False)

    # Riveted iron langets
    for sgn in (-1, 1):
        mb.add_tube([(sgn * 2.15, 22.0, 0.0), (sgn * 2.35, 38.0, 0.0)],
                    [(0.42, 0.95), (0.45, 1.05)], 8, "WeaponAccent",
                    colors=[(0.90, 0.88, 0.84), (0.98, 0.96, 0.92)])
        for yr in (24.5, 29.5, 34.5):
            mb.add_rivet((sgn * 2.65, yr, 0.0), (sgn, 0.0, 0.0), 0.55, "WeaponAccent")

    # Massive octagonal-beveled runic warhammer head centered at Y=45.5
    # Swept along X from -14.5 (armor-piercing back spike) through central block to +15.8 (wide chamfered maul face)
    head_profile = [
        # (x, ry, rz, shade)
        (-16.2, 0.15, 0.15, 1.00),  # crow's-beak back spike tip
        (-12.5, 2.10, 1.85, 0.96),
        (-8.0,  4.10, 3.55, 0.92),
        (-5.5,  5.60, 4.95, 0.88),  # central neck waist
        (-2.0,  6.50, 5.85, 0.95),  # central core
        (2.0,   6.50, 5.85, 0.95),
        (5.5,   5.80, 5.15, 0.90),  # waist before striking head
        (8.8,   7.40, 6.60, 0.98),  # heavy beveled striking head
        (13.8,  7.60, 6.80, 1.00),
        (15.6,  6.50, 5.80, 0.96),  # chamfered striking face
        (16.0,  5.40, 4.80, 0.92),
    ]
    rings = []
    cols = []
    segs = 8
    for x, ry, rz, sh in head_profile:
        ring = []
        for s in range(segs):
            a = TAU * (s + 0.5) / segs  # flat-topped octagon
            ring.append((x, 45.5 + ry * math.cos(a), rz * math.sin(a)))
        rings.append(ring)
        cols.append((sh, sh, sh))
    mb.add_loft(rings, "WeaponMetal", ring_colors=cols, closed_u=True, cap_start=True, cap_end=True, smooth=False)

    # Raised gold flange bands wrapping the maul head
    for bx in (-4.8, 4.8, 10.2):
        r_ring = 6.2 if abs(bx) < 6 else 7.85
        rz_ring = 5.5 if abs(bx) < 6 else 7.05
        mb.add_lathe([(bx - 0.7, r_ring * 0.96), (bx, r_ring * 1.03), (bx + 0.7, r_ring * 0.96)],
                     8, "WeaponAccent", axis="X", center=(0.0, 45.5, 0.0),
                     colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.88, 0.85, 0.80)],
                     smooth=False, scale_xz=(1.0, rz_ring / r_ring))

    # Top crown finial spike (+51.8 to +59.5)
    mb.add_lathe([(51.5, 2.8), (53.2, 2.2), (56.5, 1.25), (59.8, 0.12)], 8, "WeaponAccent",
                 colors=[(0.90, 0.88, 0.84), (0.98, 0.96, 0.90), (1.0, 0.98, 0.92), (1.0, 1.0, 0.98)], smooth=False)

    # Glowing runic diamond crystals inlaid on both cheeks of the maul head
    for z_sgn in (-1, 1):
        mb.add_gem((0.0, 45.5, z_sgn * 5.95), 2.35, 3.05, 0.95, "WeaponGem")
        mb.add_gem((11.5, 45.5, z_sgn * 6.85), 1.65, 2.20, 0.75, "WeaponGem")

    # Raised impact studs on the striking face (+X)
    for dy in (-3.2, 3.2):
        for dz in (-2.8, 2.8):
            mb.add_rivet((15.9, 45.5 + dy, dz), (1.0, 0.0, 0.0), 0.95, "WeaponAccent")

    return mb.finalize_and_export(os.path.join(OUT_DIR, "warhammer.glb"))


# =========================================================================
# 5. staff_arcane.glb — Gnarled Arcane Runic Staff
# =========================================================================
def build_staff_arcane(mats):
    mb = MeshBuilder("StaffArcane", mats)

    # Gnarled, organically curving hardwood staff shaft (-42 to +51)
    pts = []
    rads = []
    cols = []
    steps = 22
    for i in range(steps + 1):
        t = i / steps
        y = -42.0 + 93.0 * t
        # Subtle organic gnarl curve, straightest through the grip (-8..+8)
        grip_damp = min(1.0, abs(y) / 14.0)
        x = (1.6 * math.sin(t * 2.6 * math.pi) + 0.55 * math.cos(t * 5.2 * math.pi)) * grip_damp
        z = (0.95 * math.cos(t * 2.1 * math.pi)) * grip_damp
        # Slight organic knot swellings along the wood
        knot = 1.0 + 0.12 * math.sin(t * 9.0 * math.pi) ** 2
        base_r = (1.45 + 0.55 * t) * knot
        pts.append((x, y, z))
        rads.append((base_r, base_r * 0.94))
        sh = 0.80 + 0.18 * (0.5 + 0.5 * math.sin(t * 9.0 * math.pi))
        cols.append((sh, sh * 0.96, sh * 0.92))
    mb.add_tube(pts, rads, 12, "WeaponWood", colors=cols, twist=1.4, smooth=True)

    # Leather grip wrap around (0, -7..+7, 0)
    _add_leather_grip(mb, -7.5, 7.5, rx=2.05, rz=1.95, ribs=6)

    # Ornate metal/gold bands & bottom ferrule
    mb.add_lathe([(-42.0, 1.65), (-44.0, 1.85), (-46.5, 1.05), (-48.5, 0.15)], 10, "WeaponAccent",
                 center=(pts[0][0], 0.0, pts[0][2]),
                 colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.92, 0.88, 0.82), (0.84, 0.80, 0.74)])
    for yc in (-8.2, 8.2):
        mb.add_lathe([(yc - 0.8, 2.2), (yc, 2.55), (yc + 0.8, 2.2)], 12, "WeaponAccent",
                     colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.88, 0.85, 0.80)])

    # Finial head center at top of shaft
    top_x, top_y, top_z = pts[-1]
    orb_c = Vector((top_x, top_y + 9.2, top_z))

    # Sculpted lotus/crown collar at the base of the finial
    mb.add_lathe([
        (top_y - 2.0, 2.3), (top_y, 3.6), (top_y + 1.8, 4.4), (top_y + 3.2, 3.2)
    ], 12, "WeaponMetal", center=(top_x, 0.0, top_z),
        colors=[(0.86, 0.86, 0.86), (0.96, 0.96, 0.96), (1.0, 1.0, 1.0), (0.92, 0.92, 0.92)], smooth=False)

    # 4 sweeping sculpted claw/petal prongs cradling the glowing crystal orb
    for i in range(4):
        ang = TAU * i / 4.0 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        prong = [
            (top_x + ca * 2.8, top_y + 1.6, top_z + sa * 2.8),
            (top_x + ca * 6.4, top_y + 5.2, top_z + sa * 6.4),
            (top_x + ca * 7.6, top_y + 10.2, top_z + sa * 7.6),
            (top_x + ca * 5.6, top_y + 15.2, top_z + sa * 5.6),
            (top_x + ca * 3.0, top_y + 17.6, top_z + sa * 3.0),
        ]
        mb.add_tube(prong, [1.25, 1.15, 0.95, 0.68, 0.22], 8, "WeaponMetal",
                    colors=[(0.88, 0.88, 0.88), (0.95, 0.95, 0.95), (1.0, 1.0, 1.0), (0.98, 0.98, 0.98), (1.0, 1.0, 1.0)])

    # Tilted orbiting gold runic halo ring around the crystal orb
    halo_pts = []
    halo_n = 24
    for i in range(halo_n + 1):
        a = TAU * i / halo_n
        rx = 7.4 * math.cos(a)
        rz = 7.4 * math.sin(a)
        ry = 2.4 * math.sin(a)  # tilted 18 degrees
        halo_pts.append((orb_c.x + rx, orb_c.y + ry, orb_c.z + rz))
    mb.add_tube(halo_pts, [0.55] * (halo_n + 1), 6, "WeaponAccent",
                colors=[(1.0, 0.98, 0.90)] * (halo_n + 1), cap_start=False, cap_end=False)

    # Faceted glowing runic crystal orb floating inside the cradle
    mb.add_gem((orb_c.x, orb_c.y, orb_c.z), 4.6, 5.4, 4.6, "WeaponGem", facets=8)
    # Two smaller orbiting crystal shards
    mb.add_gem((orb_c.x + 6.4, orb_c.y + 5.8, orb_c.z), 1.1, 1.8, 1.1, "WeaponGem", facets=6)
    mb.add_gem((orb_c.x - 6.4, orb_c.y - 4.2, orb_c.z), 1.0, 1.6, 1.0, "WeaponGem", facets=6)

    return mb.finalize_and_export(os.path.join(OUT_DIR, "staff_arcane.glb"))


# =========================================================================
# 6. bow_long.glb — Recurve Fantasy Longbow
# =========================================================================
def build_bow_long(mats):
    mb = MeshBuilder("BowLong", mats)

    # Contoured leather riser grip at (0, -5..+5, 0)
    _add_leather_grip(mb, -4.8, 4.8, rx=1.75, rz=1.50, ribs=5)
    # Decorative arrow-rest shelf & riser collars
    for yc in (-5.4, 5.4):
        mb.add_lathe([(yc - 0.7, 1.95), (yc, 2.35), (yc + 0.7, 1.95)], 12, "WeaponAccent",
                     colors=[(0.88, 0.85, 0.80), (1.0, 0.98, 0.92), (0.88, 0.85, 0.80)])
    mb.add_gem((1.75, 0.0, 0.0), 0.75, 1.65, 1.15, "WeaponGem")

    # Sculpted symmetric recurve limbs along +Y and -Y, belly forward (+X), tips recurving forward!
    nock_tips = []
    for sgn in (-1, 1):
        limb_pts = []
        limb_rads = []
        limb_cols = []
        segs_n = 14
        for i in range(segs_n + 1):
            t = i / segs_n
            y = sgn * (4.8 + 33.2 * t)
            # Graceful fantasy recurve curve: sweeps back (-X) through mid-limb, then recurves forward (+X) at nock!
            x = -12.8 * (t ** 1.65) + 4.2 * (max(0.0, t - 0.62) / 0.38) ** 2.1 * 1.4
            # Slight forward bow at grip
            x += 1.4 * (1.0 - t)
            w_x = 1.65 * (1.0 - 0.56 * t)
            w_z = 1.95 * (1.0 - 0.60 * t)
            limb_pts.append((x, y, 0.0))
            limb_rads.append((w_x, w_z))
            sh = 0.86 + 0.14 * (1.0 - 0.4 * t)
            limb_cols.append((sh, sh * 0.96, sh * 0.92))
        mb.add_tube(limb_pts, limb_rads, 10, "BowWood", colors=limb_cols, smooth=True)

        # Metal reinforcement bands mid-limb and at horn nock tip
        mid_p = limb_pts[7]
        mb.add_ellipsoid(mid_p, 1.45, 1.65, 1.55, "WeaponMetal", col=(0.98, 0.98, 0.98), segs=10, rings_n=6)
        tip_p = limb_pts[-1]
        nock_p = (tip_p[0] + 1.4, tip_p[1] + sgn * 2.0, 0.0)
        mb.add_tube([limb_pts[-2], tip_p, nock_p], [(0.92, 0.95), (1.05, 1.05), (0.35, 0.35)], 8, "WeaponMetal",
                    colors=[(0.94, 0.94, 0.94), (1.0, 1.0, 1.0), (0.98, 0.98, 0.98)])
        mb.add_gem((tip_p[0] + 0.6, tip_p[1], 0.0), 0.85, 0.95, 0.85, "WeaponGem")
        nock_tips.append(tip_p)

    # Taut bowstring connecting lower and upper nock tips
    mb.add_tube([nock_tips[0], (nock_tips[0][0], 0.0, 0.0), nock_tips[1]],
                [0.26, 0.28, 0.26], 6, "BowString",
                colors=[(0.96, 0.95, 0.90)] * 3, smooth=True)

    return mb.finalize_and_export(os.path.join(OUT_DIR, "bow_long.glb"))


# =========================================================================
# 7. shield_kite.glb — Curved Heraldic OSRS Kiteshield
# =========================================================================
def _kite_outline(t):
    """Parametric heraldic OSRS kiteshield silhouette (t in [0, 1]).
    Returns (x, y) in shield plane: arched crown at +Y=18.5, wide shoulders +-14.8, pointed bottom -Y=22.5."""
    ang = TAU * t
    # Map angle to classic heater/kite shield shape
    sx = math.sin(ang)
    cy = math.cos(ang)
    if cy >= 0.35:
        # Gently arched crown
        u = sx / max(0.01, math.sqrt(max(1e-5, 1.0 - 0.35 * 0.35)))
        u = max(-1.0, min(1.0, sx / 0.9367))
        x = 14.6 * u
        y = 16.5 + 2.4 * (1.0 - u * u)
    else:
        # Tapered sides curving to a crisp heraldic point at (0, -22.5)
        # s goes from 0 at shoulder (cy=0.35) to 1 at bottom point (cy=-1)
        s = (0.35 - cy) / 1.35
        side = 1.0 if sx >= 0 else -1.0
        w = 14.6 * ((1.0 - s) ** 0.72)
        x = side * w
        y = 16.5 - 39.0 * (s ** 1.08)
    return x, y


def _kite_z(x, y):
    """Double-curved convex dome height Z(x, y) for the kiteshield plate."""
    nx = x / 15.0
    ny = (y + 2.0) / 21.0
    r2 = nx * nx + 0.55 * ny * ny
    return 4.4 * max(0.0, 1.0 - 0.68 * r2)


def build_shield_kite(mats):
    mb = MeshBuilder("ShieldKite", mats)

    # Build double-curved heraldic kiteshield plate from concentric rings (front & back shells)
    segs = 32
    outline = [_kite_outline(i / segs) for i in range(segs)]
    scales = [0.06, 0.30, 0.58, 0.82, 0.96, 1.00]
    front_rings = []
    front_cols = []
    for si, sc in enumerate(scales):
        ring = []
        sh = 0.90 + 0.10 * (1.0 - abs(sc - 0.45))
        for x0, y0 in outline:
            x, y = x0 * sc, (y0 + 1.5) * sc - 1.5
            z = _kite_z(x, y) + (0.6 if si < len(scales) - 1 else 0.0)
            ring.append((x, y, z))
        front_rings.append(ring)
        front_cols.append((sh, sh, sh))
    mb.add_loft(front_rings, "ShieldPlate", ring_colors=front_cols, closed_u=True, cap_start=True, cap_end=False, smooth=True)

    # Back face of the curved shield plate (shifted -1.6 in Z)
    back_rings = []
    back_cols = []
    for sc in reversed(scales):
        ring = []
        for x0, y0 in outline:
            x, y = x0 * sc, (y0 + 1.5) * sc - 1.5
            z = _kite_z(x, y) - 1.55
            ring.append((x, y, z))
        back_rings.append(ring)
        back_cols.append((0.72, 0.72, 0.74))
    # Stitch front outer edge to back outer edge
    mb.add_loft([front_rings[-1], back_rings[0]], "ShieldTrim",
                ring_colors=[(0.96, 0.94, 0.90), (0.84, 0.82, 0.78)],
                closed_u=True, cap_start=False, cap_end=False, smooth=True)
    mb.add_loft(back_rings, "ShieldPlate", ring_colors=back_cols, closed_u=True, cap_start=False, cap_end=True, smooth=True)

    # Rolled & beveled outer metal rim following the curved kite perimeter
    rim_pts = [(x, y, _kite_z(x, y) + 0.15) for (x, y) in outline] + [(outline[0][0], outline[0][1], _kite_z(outline[0][0], outline[0][1]) + 0.15)]
    mb.add_tube(rim_pts, [1.28] * len(rim_pts), 8, "ShieldTrim",
                colors=[(0.98, 0.96, 0.90)] * len(rim_pts), cap_start=False, cap_end=False, smooth=True)

    # Raised rivets around the heraldic rim
    for i in range(0, segs, 2):
        rx, ry = outline[i]
        rx *= 0.92
        ry = (ry + 1.5) * 0.92 - 1.5
        rz = _kite_z(rx, ry) + 0.65
        mb.add_rivet((rx, ry, rz), (rx * 0.04, ry * 0.02, 1.0), 0.68, "ShieldTrim")

    # Raised vertical heraldic keel rib & horizontal cross-bar rib
    keel_v = [(0.0, y, _kite_z(0.0, y) + 0.95) for y in (-20.0, -12.0, -4.0, 4.0, 11.0, 17.6)]
    mb.add_tube(keel_v, [0.55, 0.92, 1.15, 1.15, 0.95, 0.62], 8, "ShieldTrim",
                colors=[(0.95, 0.92, 0.86), (0.98, 0.96, 0.90), (1.0, 0.98, 0.94),
                        (1.0, 0.98, 0.94), (0.98, 0.96, 0.90), (0.95, 0.92, 0.86)])
    keel_h = [(x, 3.2, _kite_z(x, 3.2) + 0.95) for x in (-13.0, -7.5, 0.0, 7.5, 13.0)]
    mb.add_tube(keel_h, [0.60, 0.95, 1.15, 0.95, 0.60], 8, "ShieldTrim",
                colors=[(0.94, 0.90, 0.84), (0.98, 0.96, 0.90), (1.0, 0.98, 0.94),
                        (0.98, 0.96, 0.90), (0.94, 0.90, 0.84)])

    # Layered domed central boss + glowing heraldic crest gem
    boss_z = _kite_z(0.0, 3.2) + 0.85
    mb.add_lathe([
        (boss_z - 0.3, 5.4), (boss_z + 0.9, 4.8), (boss_z + 2.2, 3.6), (boss_z + 3.1, 2.0), (boss_z + 3.5, 0.4)
    ], 16, "ShieldTrim", axis="Z", center=(0.0, 3.2, 0.0),
        colors=[(0.88, 0.84, 0.78), (0.96, 0.94, 0.88), (1.0, 0.98, 0.94), (1.0, 1.0, 0.98), (1.0, 1.0, 1.0)])
    mb.add_gem((0.0, 3.2, boss_z + 3.1), 2.3, 2.8, 1.4, "ShieldEmblem", facets=8)

    # Backside leather forearm strap & grip bar so back/sling angles look finished
    for sy in (-4.5, 7.5):
        strap = [
            (-5.5, sy, _kite_z(-5.5, sy) - 1.5),
            (-3.2, sy, _kite_z(-3.2, sy) - 4.4),
            (3.2, sy, _kite_z(3.2, sy) - 4.4),
            (5.5, sy, _kite_z(5.5, sy) - 1.5),
        ]
        mb.add_tube(strap, [(0.65, 1.35)] * 4, 8, "WeaponLeather",
                    colors=[(0.78, 0.74, 0.70), (0.90, 0.86, 0.82), (0.90, 0.86, 0.82), (0.78, 0.74, 0.70)])

    return mb.finalize_and_export(os.path.join(OUT_DIR, "shield_kite.glb"))


BUILDERS = [
    ("sword_long", build_sword_long),
    ("scimitar", build_scimitar),
    ("battleaxe", build_battleaxe),
    ("warhammer", build_warhammer),
    ("staff_arcane", build_staff_arcane),
    ("bow_long", build_bow_long),
    ("shield_kite", build_shield_kite),
]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    t0 = time.time()
    results = []
    for key, fn in BUILDERS:
        reset_scene()
        mats = create_material_bank()
        info = fn(mats)
        info["id"] = f"weapons/{key}"
        info["dst"] = f"assets/models/weapons/{key}.glb"
        results.append(info)
        print(f"[weapons] built {info['dst']} ({info['tris']} tris, {info['bytes']} bytes, size={info['bounds']['size']})")
    elapsed = round(time.time() - t0, 2)
    report = {
        "generator": "tools/blender/rs_weapon_models.py",
        "elapsed_s": elapsed,
        "ok": len(results),
        "models": results,
    }
    report_path = os.path.join(OUT_DIR, "manifest.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print(f"[weapons] done {len(results)} models in {elapsed}s -> {report_path}")


if __name__ == "__main__":
    main()
